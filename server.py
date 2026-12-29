from __future__ import annotations

import asyncio
import copy
import os
import random
import socket
import string
import time
from pathlib import Path
from typing import Dict, List, Optional, Set

import uvicorn
import logging
from fastapi import Request
from fastapi.responses import JSONResponse
import accounts
import arena
import ai_lab
from engine.ai_player import observe
from arcade import Arcade, background
from records import Recorder
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from engine.relay import RelayLobby, record_leg, relay_awards
from engine.ai_player import choose_ai_action, compute_thinking_time
from engine.blackjack_engine import (
    SPECIAL_POWERS,
    accept_skip,
    apply_wrong_card_penalty,
    call_knocking,
    can_play_cards,
    can_win_in_one_turn,
    card_label,
    choose_ace_suit,
    draw_card,
    get_playable_first_card_ids,
    is_wrong_finishing_ace_order,
    play_cards,
    sort_hand_by_rank,
    sort_hand_by_suit,
    next_player_index,
    start_new_match,
    start_next_round,
    timeout_turn,
    use_special_power,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
BOT_NAMES = ["Rosa", "Grace", "Jude", "Casey", "Morgan", "Sam", "Avery", "Kai", "Mia", "Theo", "Jade", "Ash"]
MAX_SEATS = 12
HOST_GRACE = 30
ALLOWED_REACTIONS = {"😱", "🔥", "😂", "💀", "👏", "👀"}

app = FastAPI(title="Blackjack Multiplayer")


@app.middleware("http")
async def add_no_cache_headers(request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class Room:
    def __init__(self, code: str, host_id: str, host_name: str):
        self.lab=None
        arena.setup(self)
        self.arcade=Arcade(self)
        self.code = code
        self.host_id = host_id
        self.visual = None
        self.relay = RelayLobby()
        self.team_notes = {}
        self.watchers = {}
        self.tokens = {}
        self.accounts = {}
        self.blocked = set()
        self.host_task = None
        self.config = {
            "relayOrder": "random",
            "teamSize": 2,
            "deckCount": 0,
            "sharedHands": False,
            "suggestions": False,
            "openHands": False,
            "matchFormat": "QUICK_GAME",
            "targetPoints": 3,
            "noAssist": False,
            "teamMode": False,
            "specialPowers": False,
            "turnTimerSeconds": 0,  # 0 = OFF, else 5..120 seconds
            "aiDifficulty": "MEDIUM",
            "gameSpeed": "SLOW",
        }
        self.seats: List[dict] = [
            {"id": host_id, "name": host_name, "isAi": False, "connected": True}
        ]
        self.sockets: Dict[str, WebSocket] = {}
        self.game_state: Optional[dict] = None
        self.thinking_bot_id: Optional[str] = None
        self.thinking_cue: Optional[str] = None
        self.ai_task: Optional[asyncio.Task] = None
        self.timer_task: Optional[asyncio.Task] = None
        self.voice_task = None
        self.xray_task: Optional[asyncio.Task] = None
        self.turn_deadline_ms: Optional[int] = None
        self.turn_started_ms: float = time.time() * 1000.0
        self.reacted_this_round: Set[str] = set()
        self.leaderboard: Dict[str, int] = {}
        self.match_awards: List[dict] = []
        self.match_recorded: bool = False
        self._reset_match_metrics()

    def _reset_match_metrics(self):
        self.memory={}
        self.decisions=[]
        self.recorder = Recorder()
        self.biggest_stack: Dict[str, int] = {}
        self.red_jack_cancels: Dict[str, int] = {}
        self.mistakes: Dict[str, int] = {}
        self.peak_hand: Dict[str, int] = {}
        self.turn_times: Dict[str, List[float]] = {}
        self.match_awards = []
        self.match_recorded = False

    def cancel_ai(self):
        self.visual = None
        if self.ai_task and self.ai_task is not asyncio.current_task() and not self.ai_task.done():
            self.ai_task.cancel()
        self.ai_task = None
        self.thinking_bot_id = None
        self.thinking_cue = None

    def cancel_timer(self):
        if self.voice_task and self.voice_task is not asyncio.current_task():self.voice_task.cancel()
        self.voice_task=None
        if self.timer_task and self.timer_task is not asyncio.current_task() and not self.timer_task.done():
            self.timer_task.cancel()
        self.timer_task = None
        self.turn_deadline_ms = None

    def cancel_xray(self):
        if self.xray_task and not self.xray_task.done():
            self.xray_task.cancel()
        self.xray_task = None
        if self.game_state:
            self.game_state["xrayViewerId"] = None
            self.game_state["xrayExpiresMs"] = None

    def record_turn_metrics(self, prev_state: Optional[dict], new_state: dict, timeout=False):
        if not new_state:
            return
        if prev_state and new_state is not prev_state and new_state["config"]["matchFormat"] == "RELAY":
            record_leg(prev_state, new_state)
        # Keep a common start time even when a viewer reconnects mid-effect.
        if prev_state is None or new_state is not prev_state:
            now = int(time.time() * 1000)
            if prev_state is None:
                self.tv_used.clear()
                self.ready.clear()
                self.tv["pulse"]=None
                new_state["scene"] = dict(kind="deal", start=now, end=now+4500)
            elif (prev_state["awaitingSuitChoice"] and not new_state["awaitingSuitChoice"]
                  and (new_state.get("lastEvent") or {}).get("type") == "SUIT_CHANGE"):
                new_state["scene"] = dict(kind="ace", start=now, end=now+1770)
            elif new_state["phase"] == "MATCH_OVER" and prev_state["phase"] == "PLAYING":
                # Bots may have shown intermediate frames. Use the authoritative piles.
                before = prev_state["discardPile"]
                cards = new_state["discardPile"][len(before):]
                new_state["scene"] = dict(kind="win", start=now, end=now+6500,
                                          cards=cards, prior=before[-1] if before else None) if cards else None
            else:
                new_state["scene"] = None
            new_state["playedCards"] = (new_state["discardPile"][len(prev_state["discardPile"]):]
                                        if prev_state and new_state.get("lastActionKind") == "PLAY" else [])
        observe(self.memory,prev_state,new_state)
        self.recorder.update(self,prev_state,new_state,timeout)
        self.voice.turn(prev_state,new_state,timeout)
        # Track peak hand size for Comeback Kid award
        for p in new_state["players"]:
            name = p["name"]
            self.peak_hand[name] = max(self.peak_hand.get(name, 0), len(p["hand"]))

        ev = new_state.get("lastEvent")
        actor_id = new_state.get("lastActorId")
        actor = next((p for p in new_state["players"] if p["id"] == actor_id), None)
        # Unlock the next player's reaction once play rotates back to their turn
        if (
            prev_state
            and new_state.get("phase") == "PLAYING"
            and new_state.get("turnNumber", 0) > prev_state.get("turnNumber", 0)
        ):
            cur_p = new_state["players"][new_state["currentPlayerIndex"]]
            self.tv_used.discard(cur_p["id"])
            self.reacted_this_round.discard(cur_p["id"])
            # Also refresh spectators (out/safe in Knockout) once per table rotation
            if new_state["turnNumber"] % max(1, len(new_state["players"])) == 0:
                for sp in new_state["players"]:
                    if sp.get("isEliminated") or sp.get("isSafeThisRound"):
                        self.reacted_this_round.discard(sp["id"])

        if actor and prev_state and new_state.get("eventCounter", 0) > prev_state.get("eventCounter", 0):
            aname = actor["name"]
            elapsed = max(0.3, (time.time() * 1000.0 - self.turn_started_ms) / 1000.0)
            if not actor["isAi"] and elapsed < 120.0:
                self.turn_times.setdefault(aname, []).append(elapsed)
            etype = ev.get("effect",ev.get("type")) if ev else ""
            if etype == "PICK_UP_STACK" and new_state.get("pendingDrawCount", 0) > 0:
                self.biggest_stack[aname] = max(self.biggest_stack.get(aname, 0), new_state["pendingDrawCount"])
            elif etype == "CANCELLED":
                self.red_jack_cancels[aname] = self.red_jack_cancels.get(aname, 0) + 1
            elif etype in ("KNOCKING_PENALTY", "WRONG_CARD_PENALTY"):
                self.mistakes[aname] = self.mistakes.get(aname, 0) + 1

        if new_state["phase"] == "MATCH_OVER" and not self.match_recorded:
            self.match_recorded = True
            self.tv_matches+=1
            self.tv_cards+=sum(m.get("played",0) for m in self.recorder.metrics.values())
            self.tv_highlights=arena.reel(self.recorder.events)
            win_team = new_state.get("matchWinnerTeamId")
            if win_team is not None:
                for p in new_state["players"]:
                    if p.get("teamId") == win_team:
                        self.leaderboard[p["name"]] = self.leaderboard.get(p["name"], 0) + 1
            else:
                winner = next((p for p in new_state["players"] if p["id"] == new_state.get("matchWinnerId")), None)
                if winner:
                    self.leaderboard[winner["name"]] = self.leaderboard.get(winner["name"], 0) + 1

            awards: List[dict] = []
            if self.biggest_stack:
                top_s = max(self.biggest_stack.items(), key=lambda x: x[1])
                if top_s[1] >= 4:
                    awards.append({"icon": "💣", "title": "Stack Menace", "player": top_s[0], "detail": f"+{top_s[1]} stack"})
            if self.red_jack_cancels:
                top_c = max(self.red_jack_cancels.items(), key=lambda x: x[1])
                awards.append({"icon": "🛡", "title": "Stack Slayer", "player": top_c[0], "detail": f"{top_c[1]} cancel(s)"})
            winner = next((p for p in new_state["players"] if p["id"] == new_state.get("matchWinnerId")), None)
            if winner and self.peak_hand.get(winner["name"], 0) >= 9:
                awards.append({"icon": "👑", "title": "Comeback Kid", "player": winner["name"], "detail": f"Won after {self.peak_hand[winner['name']]} cards"})
            if self.turn_times:
                avgs = [(n, sum(ts) / len(ts)) for n, ts in self.turn_times.items() if len(ts) >= 2]
                if avgs:
                    fastest = min(avgs, key=lambda x: x[1])
                    awards.append({"icon": "⚡", "title": "Speed Demon", "player": fastest[0], "detail": f"{fastest[1]:.1f}s avg"})
            if self.mistakes:
                top_m = max(self.mistakes.items(), key=lambda x: x[1])
                awards.append({"icon": "😅", "title": "Caught Out", "player": top_m[0], "detail": f"{top_m[1]} mistake(s)"})
            self.match_awards = relay_awards(new_state) if new_state["config"]["matchFormat"] == "RELAY" else awards[:3]

    def to_lobby_payload(self, viewer_id: str) -> dict:
        lb = sorted(
            [{"name": n, "wins": w} for n, w in self.leaderboard.items()],
            key=lambda x: x["wins"],
            reverse=True,
        )
        return {
            "type": "room_state",
            "lab": self.lab.view(viewer_id==self.host_id) if self.lab else None,
            "aiReview": self.decisions if viewer_id==self.host_id and self.game_state and self.game_state["phase"]=="MATCH_OVER" else None,
            "tv":arena.status(self,viewer_id),
            "arcade":self.arcade.snapshot(viewer_id) if not self.game_state else None,
            "relay": self.relay.view(self, viewer_id) if self.config["matchFormat"] == "RELAY" and not self.game_state else None,
            "roomCode": self.code,
            "hostId": self.host_id,
            "watching": viewer_id in self.watchers,
            "watchers": list(self.watchers.values()),
            "viewerId": viewer_id,
            "config": self.config,
            "seats": self.seats,
            "inGame": self.game_state is not None,
            "thinkingBotId": self.thinking_bot_id,
            "thinkingCue": self.thinking_cue,
            "turnDeadlineMs": self.turn_deadline_ms,
            "serverNowMs": int(time.time() * 1000),
            "hasReactedThisRound": viewer_id in self.reacted_this_round,
            "leaderboard": lb,
            "matchAwards": self.match_awards,
            "gameState": self.project_game_state(viewer_id) if self.game_state else None,
        }

    def team_view(self, viewer_id):
        st = self.game_state
        if not st or not (st["config"]["sharedHands"] or st["config"]["matchFormat"] == "RELAY") or st["phase"] != "PLAYING":
            return {}
        actor = st["players"][st["currentPlayerIndex"]]
        members = {p["id"]: p["name"] for p in st["players"] if p["teamId"] == actor["teamId"]}
        if viewer_id not in members or actor["isAi"] or st["awaitingSuitChoice"]:
            return {}
        hints = []
        selected = []
        for pid, (turn, ids) in self.team_notes.items():
            if turn != (st["turnNumber"], st["eventCounter"], actor["id"]) or pid not in members:
                continue
            if pid == actor["id"]:
                selected = ids
            elif ids and st["config"]["suggestions"] and pid in self.sockets:
                hints.append(dict(playerId=pid, name=members[pid], cardId=ids[0]))
        return {"suggestions": hints, "selection": selected}

    async def update_team_view(self, idx, msg):
        st = self.game_state
        seat = st["players"][idx]
        actor = st["players"][st["currentPlayerIndex"]]
        if not self.team_view(seat["id"]) or msg.get("turn") != st["turnNumber"]:
            return
        choosing = seat is actor
        if choosing != (msg["type"] == "preview_cards"):
            return
        if not choosing and not st["config"]["suggestions"]:
            return
        ids = msg.get("cardIds")
        allowed = {c["id"] for c in actor["hand"]}
        if not isinstance(ids, list) or len(ids) > (len(allowed) if choosing else 1):
            return
        if any(not isinstance(cid, str) or cid not in allowed for cid in ids) or len(set(ids)) != len(ids):
            return
        turn = (st["turnNumber"], st["eventCounter"], actor["id"])
        self.team_notes[seat["id"]] = (turn, ids)
        for member in st["players"]:
            if member["teamId"] != actor["teamId"] or (choosing and member is actor):
                continue
            pid = member["id"]
            sock = self.sockets.get(pid)
            if sock and self.game_state is st:
                try:
                    await sock.send_json({"type":"team_view", "turn":st["turnNumber"],
                                          "event":st["eventCounter"], "view":self.team_view(pid)})
                except Exception:
                    continue

    def project_game_state(self, viewer_id: str) -> dict:
        assert self.game_state is not None
        st = self.visual or self.game_state
        reveal_all = (self.config["openHands"] if viewer_id in self.watchers
                      else st["phase"] in ("ROUND_OVER", "MATCH_OVER"))
        viewer_idx = next((i for i, p in enumerate(st["players"]) if p["id"] == viewer_id), -1)
        is_spectator = (
            viewer_idx >= 0
            and (st["players"][viewer_idx]["isEliminated"] or st["players"][viewer_idx]["isSafeThisRound"])
        )
        is_xray_viewer = bool(st.get("xrayViewerId") == viewer_id and st["phase"] == "PLAYING")

        projected_players = []
        for idx, p in enumerate(st["players"]):
            is_viewer = idx == viewer_idx
            runner_visible = (viewer_idx >= 0 and p.get("relayStatus") == "active"
                              and p["teamId"] == st["players"][viewer_idx]["teamId"])
            seat_meta = next((s for s in self.seats if s["id"] == p["id"]), None)
            sp_id = p.get("secretPower")
            projected_players.append(
                {
                    "id": p["id"],
                    "name": p["name"],
                    "isAi": p["isAi"],
                    "teamId": p.get("teamId"),
                    "connected": True if p["isAi"] else bool(seat_meta and seat_meta.get("connected", True)),
                    "cardCount": len(p["hand"]),
                    **{key:p[key] for key in ("leg","relayStatus","turns","pickups") if key in p},
                    "hand": p["hand"] if (is_viewer or runner_visible or reveal_all or is_spectator or is_xray_viewer) else [],
                    "points": p["points"],
                    "isEliminated": p["isEliminated"],
                    "isSafeThisRound": p["isSafeThisRound"],
                    "hasKnocked": p["hasKnocked"],
                    "hasSecretPower": bool(sp_id),
                    "secretPower": SPECIAL_POWERS[sp_id] if (is_viewer and sp_id in SPECIAL_POWERS) else None,
                    "shieldActive": bool(p.get("shieldActive", False)),
                    "frozenTurns": int(p.get("frozenTurns", 0)),
                    "extraTurns": int(p.get("extraTurns", 0)),
                }
            )

        playable_first_ids: List[str] = []
        can_knock_now = False
        if viewer_idx >= 0:
            vp = st["players"][viewer_idx]
            if not st["config"].get("noAssist", False):
                playable_first_ids = get_playable_first_card_ids(st, viewer_idx)
            can_knock_now = (
                st["phase"] == "PLAYING"
                and ((not st["config"]["sharedHands"] and not vp.get("relayStatus")) or viewer_idx == st["currentPlayerIndex"])
                and not vp["isEliminated"]
                and not vp["isSafeThisRound"]
                and not vp["hasKnocked"]
                and can_win_in_one_turn(vp["hand"])
            )

        return {
            "config": st["config"],
            "turnNumber": st["turnNumber"],
            "teamView": self.team_view(viewer_id),
            "players": projected_players,
            "drawPileCount": len(st["drawPile"]),
            "scene": st.get("scene"),
            "discardTop": st["discardPile"][-1] if st["discardPile"] else None,
            "discardPrev": st["discardPile"][-2] if len(st["discardPile"]) >= 2 else None,
            "discardCount": len(st["discardPile"]),
            "analysis": self.recorder.reviews.get(viewer_id) if st["phase"]=="MATCH_OVER" else None,
            "playedCards": st.get("playedCards", []),
            "lastFiveCards": st["discardPile"][-5:],
            "activeSuit": st["activeSuit"],
            "nextPlayerIndex": next_player_index(st),
            "currentPlayerIndex": st["currentPlayerIndex"],
            "direction": st["direction"],
            "pendingDrawCount": st["pendingDrawCount"],
            "pendingSkipCount": st["pendingSkipCount"],
            "mustCoverKingSuit": st["mustCoverKingSuit"],
            "awaitingSuitChoice": st["awaitingSuitChoice"],
            "phase": st["phase"],
            "roundNumber": st["roundNumber"],
            "eliminatedThisRoundId": st["eliminatedThisRoundId"],
            "matchWinnerId": st["matchWinnerId"],
            "matchWinnerTeamId": st.get("matchWinnerTeamId"),
            "lastEvent": st["lastEvent"],
            "lastActorId": st["lastActorId"],
            "lastActionKind": st["lastActionKind"],
            "lastPlayCount": st.get("lastPlayCount", 0),
            "lastPowerDrop": st.get("lastPowerDrop"),
            "xrayViewerId": st.get("xrayViewerId"),
            "xrayExpiresMs": st.get("xrayExpiresMs"),
            "isXrayActive": is_xray_viewer,
            "seatBubble": st["seatBubble"],
            "recentMoves": st["recentMoves"],
            "eventCounter": st["eventCounter"],
            "playableFirstCardIds": playable_first_ids,
            "canKnockNow": can_knock_now,
            "canSpectateCards": is_spectator,
        }


rooms: Dict[str, Room] = {}


def generate_room_code() -> str:
    for _ in range(100):
        code = "".join(random.choice(CODE_ALPHABET) for _ in range(4))
        if code not in rooms:
            return code
    return "".join(random.choice(CODE_ALPHABET) for _ in range(5))


async def start_after_arcade(room):
    await asyncio.sleep(max(0,room.arcade.countdown/1000-time.time()))
    room.arcade.clear()
    lineup=room.relay.lineup(room) if room.config["matchFormat"]=="RELAY" else room.seats
    if room.game_state or not lineup or len(lineup)<2 or not room.sockets:
        await broadcast_room(room)
        return
    await deal_blackjack(room,lineup)

async def deal_blackjack(room,lineup):
    room.arcade.clear()
    room.cancel_ai()
    room.cancel_timer()
    room._reset_match_metrics()
    room.team_notes.clear()
    room.reacted_this_round.clear()
    room.game_state = start_new_match(lineup, room.config)
    room.record_turn_metrics(None, room.game_state)
    schedule_turn_handlers(room, extra_buffer=0.9)
    await broadcast_room(room)


async def broadcast_room(room: Room):
    room.voice.lobby()
    dead: List[tuple[str, WebSocket]] = []
    for pid, ws in list(room.sockets.items()):
        try:
            await ws.send_json(room.to_lobby_payload(pid))
        except Exception:
            dead.append((pid, ws))
    for pid, ws in dead:
        # Only remove if this exact socket is still the active one for pid!
        if room.sockets.get(pid) is ws:
            disconnect(room, pid)


def elect_host(room):
    # Tokens retain join order even when teams are shuffled.
    eligible = {s["id"] for s in room.seats if not s["isAi"] and s["connected"]}
    room.host_id = next((pid for pid in room.tokens if pid in eligible), None)


async def migrate_later(room, pid):
    await asyncio.sleep(HOST_GRACE)
    if room.host_id == pid and pid not in room.sockets:
        elect_host(room)
        await broadcast_room(room)


def disconnect(room, pid):
    room.arcade.disconnected(pid)
    room.sockets.pop(pid, None)
    if room.lab and not room.sockets:
        room.lab.cancel()
        room.lab=None
    room.team_notes.pop(pid, None)
    if room.watchers.pop(pid, None):
        return
    for seat in room.seats:
        if seat["id"] == pid:
            seat["connected"] = False
    if room.host_id == pid:
        if room.host_task:
            room.host_task.cancel()
        room.host_task = asyncio.create_task(migrate_later(room, pid))


async def remove_member(room, pid, kicked=False):
    room.ready.discard(pid)
    if pid in room.tokens:room.stream=arena.secrets.token_urlsafe(24)
    seat = next((s for s in room.seats if s["id"] == pid), None)
    if not seat and pid not in room.watchers:
        return
    if kicked and pid == room.host_id:
        return
    room.arcade.leave(pid)
    sock = room.sockets.pop(pid, None)
    room.watchers.pop(pid, None)
    if room.lab and not room.sockets:
        room.lab.cancel()
        room.lab=None
    if kicked and not (seat and seat["isAi"]):
        room.blocked.add(pid)
    if seat:
        st = room.game_state
        if st is None:
            room.seats.remove(seat)
        elif not seat["isAi"]:
            # Keep the seat, hand, team and score. Never expose it as a joinable seat.
            bot = "bot_" + os.urandom(8).hex()
            idx = next(i for i,p in enumerate(st["players"]) if p["id"] == pid)
            seat.update(id=bot, name="Bot · " + seat["name"][:10], isAi=True, connected=True, replacement=True)
            st["players"][idx].update(id=bot, name=seat["name"], isAi=True)
            for key in ("lastActorId","lastAttackActorId","matchWinnerId","eliminatedThisRoundId"):
                if st.get(key) == pid:
                    st[key] = bot
            st["roundWinnerIds"] = [bot if v == pid else v for v in st["roundWinnerIds"]]
            if st.get("seatBubble", {}) and st["seatBubble"].get("playerId") == pid:
                st["seatBubble"] = None
            if st.get("xrayViewerId") == pid:
                st["xrayViewerId"] = None
            if idx == st["currentPlayerIndex"] or st["players"][st["currentPlayerIndex"]]["isAi"]:
                schedule_turn_handlers(room)
    if room.host_id == pid:
        elect_host(room)
    if sock:
        try:
            await sock.send_json({"type": "removed", "kicked": kicked})
            await sock.close()
        except Exception:
            pass
    await broadcast_room(room)


def schedule_turn_handlers(room: Room, extra_buffer: float = 0.45):
    room.cancel_ai()
    room.cancel_timer()
    if room.tv["pause"]:return
    room.turn_started_ms = time.time() * 1000.0
    st = room.game_state
    if not st or st["phase"] != "PLAYING":
        return
    cur = st["players"][st["currentPlayerIndex"]]
    hold = max(0, (st.get("scene") or {}).get("end", 0) - int(time.time()*1000))
    room.turn_started_ms += hold
    if cur["isAi"]:
        extra_buffer = max(extra_buffer, hold / 1000)
        room.ai_task = asyncio.create_task(_run_ai_turn(room, extra_buffer))
    else:
        timer_sec = int(st["config"].get("turnTimerSeconds", 0) or 0)
        if timer_sec==0 or timer_sec>=30:
            room.voice_task=asyncio.create_task(quiet_turn(room,st['turnNumber'],hold))
        if timer_sec >= 5:
            room.turn_deadline_ms = int(time.time() * 1000) + hold + timer_sec * 1000
            if timer_sec>=20 and random.random()<.2:
                background(voice_warning(room,st["turnNumber"],room.turn_deadline_ms))
            room.timer_task = asyncio.create_task(_run_turn_timer(room, st["turnNumber"], st["eventCounter"], timer_sec + hold/1000))


async def quiet_turn(room,turn,hold):
    # Only one prompt on a long turn, even if the player goes away.
    await asyncio.sleep(20+hold/1000)
    g=room.game_state
    if not g or g['phase']!='PLAYING' or g['turnNumber']!=turn or room.tv['pause']:return
    if room.turn_deadline_ms and room.turn_deadline_ms-arena.now()<4500:return
    if arena.now()-room.voice.last<20000:return
    seq=room.voice.seq
    room.voice.say([(0,'anytime here mortgage')])
    if room.voice.seq!=seq:await broadcast_room(room)

async def voice_warning(room,turn,deadline):
    delay=random.choice([5,10])
    await asyncio.sleep(max(0,deadline/1000-time.time()-delay))
    g=room.game_state
    if not g or g["turnNumber"]!=turn or deadline!=room.turn_deadline_ms or room.tv["pause"]:return
    prev=room.voice.seq
    room.voice.say([(0,"five tick" if delay==5 else "ten here anytime mortgage")])
    if room.voice.seq!=prev:await broadcast_room(room)

async def _run_turn_timer(room: Room, expected_turn: int, expected_event: int, seconds: float):
    try:
        await asyncio.sleep(seconds)
        st = room.game_state
        if not st or st["phase"] != "PLAYING":
            return
        if st["turnNumber"] != expected_turn or (st["eventCounter"] != expected_event and st["lastActionKind"] != "KNOCK"):
            return
        prev = st
        room.game_state = timeout_turn(st)
        room.record_turn_metrics(prev, room.game_state,timeout=True)
        schedule_turn_handlers(room, extra_buffer=0.55)
        await broadcast_room(room)
    except asyncio.CancelledError:
        return


def schedule_ai_if_needed(room: Room, extra_buffer: float = 0.45):
    schedule_turn_handlers(room, extra_buffer)


def start_xray_timer(room: Room, viewer_id: str):
    room.cancel_xray()
    st = room.game_state
    if not st:
        return
    st["xrayViewerId"] = viewer_id
    st["xrayExpiresMs"] = int(time.time() * 1000) + 5000

    async def _expire():
        try:
            await asyncio.sleep(5.0)
            if room.game_state and room.game_state.get("xrayViewerId") == viewer_id:
                room.game_state["xrayViewerId"] = None
                room.game_state["xrayExpiresMs"] = None
                await broadcast_room(room)
        except asyncio.CancelledError:
            return

    room.xray_task = asyncio.create_task(_expire())


async def _run_ai_turn(room: Room, extra_buffer: float):
    try:
        if extra_buffer > 0:
            await asyncio.sleep(extra_buffer)
        st = room.game_state
        if not st or st["phase"] != "PLAYING":
            return
        cur = st["players"][st["currentPlayerIndex"]]
        if not cur["isAi"]:
            return

        reasoning={}
        action = choose_ai_action(st,memory=room.memory,report=reasoning)
        reasoning["round"]=st["roundNumber"]
        think_sec, cue = compute_thinking_time(st, action)
        room.thinking_bot_id = cur["id"]
        room.thinking_cue = cue
        await broadcast_room(room)

        await asyncio.sleep(think_sec)

        st = room.game_state
        if not st or st["phase"] != "PLAYING":
            return
        cur = st["players"][st["currentPlayerIndex"]]
        if not cur["isAi"]:
            return

        room.thinking_bot_id = None
        room.thinking_cue = None

        if action["type"] == "PLAY":
            final_state = play_cards(st, action["cards"], action.get("declareKnocking", False))
            if len(action["cards"]) > 1 and final_state is not st:
                step_sec = {"SLOW": 0.46, "NORMAL": 0.35, "FAST": 0.22}.get(
                    st["config"].get("gameSpeed", "SLOW"), 0.46
                )
                visual = copy.deepcopy(st)
                bot_idx = st["currentPlayerIndex"]
                bot_id = cur["id"]
                for card in action["cards"][:-1]:
                    b_hand = visual["players"][bot_idx]["hand"]
                    for i, hc in enumerate(b_hand):
                        if hc["id"] == card["id"]:
                            b_hand.pop(i)
                            break
                    visual["discardPile"].append(card)
                    visual["activeSuit"] = card["suit"]
                    visual["lastActorId"] = bot_id
                    visual["lastActionKind"] = "PLAY"
                    visual["seatBubble"] = {
                        "playerId": bot_id,
                        "text": f"Played {card_label(card)}",
                        "eventId": visual["eventCounter"],
                    }
                    if room.game_state is not st: return
                    room.visual = visual
                    await broadcast_room(room)
                    await asyncio.sleep(step_sec)
            if room.game_state is not st: return
            room.visual = None
            room.game_state = final_state
        elif action["type"] == "USE_POWER":
            room.game_state = use_special_power(
                st,
                st["currentPlayerIndex"],
                target_player_id=action.get("targetPlayerId"),
                card_id=action.get("cardId"),
                suit=action.get("suit"),
            )
            if room.game_state.get("xrayViewerId") == cur["id"]:
                start_xray_timer(room, cur["id"])
        elif action["type"] == "CHOOSE_SUIT":
            room.game_state = choose_ace_suit(st, action["suit"])
        elif action["type"] == "SKIP":
            room.game_state = accept_skip(st)
        else:
            room.game_state = draw_card(st)

        if room.game_state is not st:
            room.decisions.append(reasoning)
            if len(room.decisions)>3500:del room.decisions[:500]
        room.record_turn_metrics(st, room.game_state)
        ev = room.game_state.get("lastEvent") if room.game_state else None
        is_power = bool(ev and ev.get("type") != "INFO")
        schedule_turn_handlers(room, extra_buffer=0.65 if is_power else 0.15)
        await broadcast_room(room)
    except asyncio.CancelledError:
        return


@app.get("/")
async def index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/manifest.json")
async def manifest():
    return FileResponse(str(STATIC_DIR / "manifest.json"))



def same_origin(req):
    origin=req.headers.get("origin","")
    return origin in ("https://"+req.headers["host"],"http://"+req.headers["host"]) and (
        origin.startswith("https://") or req.url.hostname in ("localhost","127.0.0.1"))

arena_command=arena.register(app,rooms,same_origin,STATIC_DIR,broadcast_room,schedule_turn_handlers,_run_turn_timer)

@app.post("/api/account")
async def account_api(request:Request):
    if not same_origin(request) or request.headers.get("content-type","").split(";")[0]!="application/json":
        return JSONResponse({"error":"Use the game website."},status_code=403)
    try:
        raw=await request.body()
        if len(raw)>4096:
            raise ValueError()
        data=await request.json()
        if not isinstance(data,dict):
            raise ValueError()
    except ValueError:
        return JSONResponse({"error":"Invalid request."},status_code=400)
    try:
        result=await asyncio.to_thread(accounts.account,data,request.cookies,request.client.host if request.client else "unknown")
    except Exception as exc:
        logging.error("Account service error (%s)",type(exc).__name__)
        return JSONResponse({"error":"Profiles temporarily unavailable. Please retry."},status_code=503)
    revoke=result.pop("_revoke",None)
    kill=result.pop("_kill",None)
    if revoke or kill:
        for room in list(rooms.values()):
            for pid,sock in list(room.sockets.items()):
                if (revoke and room.accounts.get(pid)==revoke) or (kill and sock.cookies.get(accounts.COOKIE)==kill):
                    await remove_member(room,pid)
                    await broadcast_room(room)
    tokens=result.pop("_cookies",None)
    response=JSONResponse(result,headers={"Cache-Control":"no-store"})
    if tokens:
        opts=dict(httponly=True,secure=request.url.hostname not in ("localhost","127.0.0.1"),samesite="lax")
        response.set_cookie(accounts.COOKIE,tokens[0],max_age=30*accounts.DAY if data.get("remember") else None,**opts)
        response.set_cookie(accounts.DEVICE,tokens[1],max_age=90*accounts.DAY,**opts)
    elif result.get("clear") or result.get("expired"):
        response.delete_cookie(accounts.COOKIE)
        if not result.get("keepDevice") and not result.get("expired"):
            response.delete_cookie(accounts.DEVICE)
    return response


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    if not same_origin(ws):
        await ws.close(code=1008)
        return
    await ws.accept()
    current_room: Optional[Room] = None
    player_id: Optional[str] = None

    try:
        while True:
            msg = await ws.receive_json()
            mtype = msg.get("type")

            if current_room and current_room.sockets.get(player_id) is not ws:
                return
            if mtype == "ping":
                await ws.send_json({"type": "pong"})
                continue
            if mtype in ("create_room", "join_room"):
                token = str(msg.get("token") or "")[:96]
                pid = str(msg.get("playerId") or "")[:36]
                if current_room or not pid.startswith("p_") or not pid.replace("_", "").isalnum() or len(token) < 24:
                    await ws.send_json({"type":"error","message":"Refresh the page to join."})
                    continue

                name = str(msg.get("name") or "Player").strip()[:14] or "Player"
                account_id=""
                if accounts.READY:
                    try:
                        account_id,name=await asyncio.to_thread(accounts.identity,ws.cookies.get(accounts.COOKIE),name)
                    except Exception:
                        await ws.send_json({"type":"error","message":"Profile check failed. Try again."})
                        continue
                    if account_id is None:
                        await ws.send_json({"type":"error","message":name})
                        continue
                    if account_id:
                        pid="u_"+account_id
                        token=accounts.mac("seat:"+account_id)
                    else:
                        name="· "+name[:12]
                elif name.lower()=="eman":
                    await ws.send_json({"type":"error","message":"Owner name reserved."})
                    continue
            if mtype == "create_room":
                if not pid:
                    await ws.send_json({"type": "error", "message": "Missing player ID"})
                    continue
                code = generate_room_code()
                room = Room(code, pid, name)
                room.sockets[pid] = ws
                if account_id: room.accounts[pid]=account_id
                room.tokens[pid] = token
                rooms[code] = room
                current_room = room
                player_id = pid
                await broadcast_room(room)

            elif mtype == "join_room":
                code = str(msg.get("roomCode") or "").strip().upper()
                room = rooms.get(code)
                if not room:
                    await ws.send_json({"type": "error", "message": f"Room '{code}' not found."})
                    continue

                if pid in room.blocked or room.tokens.get(pid, token) != token:
                    await ws.send_json({"type":"removed","kicked":True})
                    continue
                prior=room.sockets.get(pid)
                if prior and prior is not ws:
                    room.sockets[pid]=ws
                    await prior.send_json({"type":"removed","kicked":False})
                    await prior.close(code=1000)
                existing = next((s for s in room.seats if s["id"] == pid), None)
                if existing:
                    existing["connected"] = True
                    if room.game_state is None:
                        existing["name"] = name
                elif msg.get("watch"):
                    room.watchers[pid] = {"id":pid, "name":name}
                elif room.game_state or len(room.seats) >= MAX_SEATS:
                    await ws.send_json({"type":"error","message":"Table full or already playing. Choose Watch Game."})
                    continue
                else:
                    room.watchers.pop(pid, None)
                    room.seats.append({"id":pid, "name":name, "connected":True, "isAi":False})
                if account_id: room.accounts[pid]=account_id
                room.tokens[pid] = token
                room.sockets[pid] = ws
                if room.host_id == pid and room.host_task:
                    room.host_task.cancel()
                if not room.host_id:
                    elect_host(room)
                current_room = room
                player_id = pid
                await broadcast_room(room)

            elif current_room and player_id:
                room = current_room
                if mtype == "leave":
                    await remove_member(room, player_id)
                    return
                if mtype=="tv":
                    await arena_command(room,player_id,msg)
                    continue
                if mtype=="exhibition":
                    await ai_lab.command(room,player_id,msg,broadcast_room)
                    continue
                if room.lab and mtype!="kick":continue
                if room.tv["pause"] and mtype!="kick":continue
                if mtype=="arcade":
                    await room.arcade.receive(player_id,msg)
                    continue
                if room.arcade.countdown:
                    continue
                if player_id in room.watchers:
                    if mtype == "take_seat" and not room.game_state and len(room.seats) < MAX_SEATS:
                        person = room.watchers.pop(player_id)
                        room.seats.append(dict(person, isAi=False, connected=True))
                        if not room.host_id:
                            elect_host(room)
                        await broadcast_room(room)
                    continue
                if mtype == "kick" and player_id == room.host_id:
                    await remove_member(room, str(msg.get("targetId")), True)
                    continue
                if mtype == "relay_order" and not room.game_state and room.config["matchFormat"] == "RELAY":
                    room.relay.change(room, player_id, msg)
                    await broadcast_room(room)
                    continue
                if mtype == "update_config" and player_id == room.host_id and room.game_state is None:
                    cfg = msg.get("config") or {}
                    for key in ("sharedHands", "suggestions"):
                        if isinstance(cfg.get(key), bool):
                            room.config[key] = cfg[key]
                    if type(cfg.get("deckCount")) is int and cfg["deckCount"] in (0,1,2,3):
                        room.config["deckCount"] = cfg["deckCount"]
                    if type(cfg.get("teamSize")) is int and cfg["teamSize"] in (2,3,4,5,6):
                        room.config["teamSize"] = cfg["teamSize"]
                    if isinstance(cfg.get("openHands"), bool):
                        room.config["openHands"] = cfg["openHands"]
                    if cfg.get("relayOrder") in ("random", "manual", "team"):
                        room.config["relayOrder"] = cfg["relayOrder"]
                    if cfg.get("matchFormat") in ("QUICK_GAME", "FIRST_TO_X", "KNOCKOUT", "RELAY"):
                        if room.config["matchFormat"] != cfg["matchFormat"]:
                            room.relay = RelayLobby()
                        room.config["matchFormat"] = cfg["matchFormat"]
                    if isinstance(cfg.get("targetPoints"), int):
                        room.config["targetPoints"] = max(2, min(10, cfg["targetPoints"]))
                    if isinstance(cfg.get("noAssist"), bool):
                        room.config["noAssist"] = cfg["noAssist"]
                    if isinstance(cfg.get("teamMode"), bool):
                        room.config["teamMode"] = cfg["teamMode"]
                    if isinstance(cfg.get("specialPowers"), bool):
                        room.config["specialPowers"] = cfg["specialPowers"]
                    if isinstance(cfg.get("turnTimerSeconds"), int):
                        tval = cfg["turnTimerSeconds"]
                        room.config["turnTimerSeconds"] = 0 if tval <= 0 else max(5, min(120, tval))
                    if room.config["matchFormat"] == "RELAY":
                        room.config.update(teamMode=True, sharedHands=False, specialPowers=False)
                    if room.config["matchFormat"] == "KNOCKOUT":
                        room.config["teamMode"] = False
                    if cfg.get("aiDifficulty") in ("EASY", "MEDIUM", "HARD"):
                        room.config["aiDifficulty"] = cfg["aiDifficulty"]
                    if cfg.get("gameSpeed") in ("SLOW", "NORMAL", "FAST"):
                        room.config["gameSpeed"] = cfg["gameSpeed"]
                    await broadcast_room(room)

                elif mtype == "add_bot" and player_id == room.host_id and room.game_state is None:
                    if len(room.seats) < MAX_SEATS:
                        used = {s["name"] for s in room.seats}
                        bname = next((n for n in BOT_NAMES if n not in used), f"Bot {len(room.seats)}")
                        bot_id = f"bot_{len(room.seats)}_{random.randint(100,999)}"
                        room.seats.append({"id": bot_id, "name": bname, "isAi": True, "connected": True})
                        await broadcast_room(room)

                elif mtype == "remove_bot" and player_id == room.host_id and room.game_state is None:
                    bot_idx = next((i for i in range(len(room.seats) - 1, -1, -1) if room.seats[i]["isAi"]), -1)
                    if bot_idx >= 0:
                        room.seats.pop(bot_idx)
                        await broadcast_room(room)

                elif mtype == "shuffle_teams" and player_id == room.host_id and room.game_state is None:
                    random.shuffle(room.seats)
                    await broadcast_room(room)

                elif mtype == "start_game" and player_id == room.host_id:
                    if room.config["teamMode"] and len(room.seats) not in (4,6,8,9,10,12):
                        await ws.send_json(dict(type="error",message="Equal teams need 4, 6, 8, 9, 10 or 12 players."))
                        continue
                    if room.game_state and room.game_state["phase"] != "MATCH_OVER":
                        continue
                    lineup = room.seats
                    if room.config["matchFormat"] == "RELAY":
                        lineup = room.relay.lineup(room)
                        if room.game_state or not lineup:
                            await ws.send_json({"type":"error","message":"Return to the lobby and confirm all relay orders with 4, 6, 8, 9, 10 or 12 players."})
                            continue
                    if len(room.seats) < 2:
                        await ws.send_json({"type": "error", "message": "Need at least 2 players (or add an AI Bot)!"})
                        continue
                    if room.arcade.tables:
                        room.arcade.countdown=int(time.time()*1000)+5000
                        background(start_after_arcade(room))
                        await room.arcade.push()
                    else:
                        await deal_blackjack(room,lineup)

                elif mtype == "next_round" and player_id == room.host_id and room.game_state:
                    if room.game_state["phase"] == "ROUND_OVER":
                        room.cancel_ai()
                        room.cancel_timer()
                        room.team_notes.clear()
                        room.reacted_this_round.clear()
                        room.game_state = start_next_round(room.game_state)
                        room.record_turn_metrics(None, room.game_state)
                        schedule_turn_handlers(room, extra_buffer=0.9)
                        await broadcast_room(room)

                elif mtype == "return_to_lobby" and player_id == room.host_id:
                    room.cancel_ai()
                    room.cancel_timer()
                    room.team_notes.clear()
                    room.reacted_this_round.clear()
                    room.game_state = None
                    room.voice.silence()
                    room.tv["pulse"]=None
                    room.relay = RelayLobby()
                    room.seats = [s for s in room.seats if not s.get("replacement")]
                    await broadcast_room(room)

                elif mtype == "send_reaction" and room.game_state is not None:
                    emoji = str(msg.get("emoji") or "")
                    if emoji in ALLOWED_REACTIONS and player_id not in room.reacted_this_round:
                        room.reacted_this_round.add(player_id)
                        for pid_k, sock_k in list(room.sockets.items()):
                            try:
                                await sock_k.send_json({"type": "reaction", "playerId": player_id, "emoji": emoji})
                            except Exception:
                                pass
                        await ws.send_json(room.to_lobby_payload(player_id))

                elif room.game_state is not None:
                    st = room.game_state
                    p_idx = next((i for i, p in enumerate(st["players"]) if p["id"] == player_id), -1)
                    if p_idx < 0:
                        continue

                    if (st.get("scene") or {}).get("end", 0) > time.time()*1000:
                        await ws.send_json(room.to_lobby_payload(player_id))
                        continue
                    shared = st["config"]["sharedHands"]
                    if mtype in ("suggest_card", "preview_cards"):
                        await room.update_team_view(p_idx, msg)
                        continue
                    if st["config"]["matchFormat"] == "RELAY":
                        if mtype not in ("sort_hand","reorder_hand") and p_idx != st["currentPlayerIndex"]:
                            continue
                        if st["phase"] != "PLAYING" or mtype == "use_power":
                            continue
                    if shared and (st["phase"] != "PLAYING" or p_idx != st["currentPlayerIndex"]):
                        continue
                    if mtype == "play_cards":
                        if p_idx != st["currentPlayerIndex"] or st["phase"] != "PLAYING" or st["awaitingSuitChoice"]:
                            continue
                        card_ids = msg.get("cardIds") or []
                        declare_knock = bool(msg.get("declareKnocking", False))
                        hand_map = {c["id"]: c for c in st["players"][p_idx]["hand"]}
                        cards = [hand_map[cid] for cid in card_ids if cid in hand_map]
                        if not cards or len(cards) != len(card_ids) or len(set(card_ids)) != len(cards):
                            continue
                        if can_play_cards(st, p_idx, cards):
                            room.game_state = play_cards(st, cards, declare_knock)
                            room.record_turn_metrics(st, room.game_state)
                            ev = room.game_state.get("lastEvent")
                            is_power = bool(ev and ev.get("type") != "INFO")
                            schedule_turn_handlers(room, extra_buffer=0.65 if is_power else 0.45)
                            await broadcast_room(room)
                        else:
                            penalise=st["config"].get("noAssist", False) or is_wrong_finishing_ace_order(st, p_idx, cards)
                            await ws.send_json({"type":"rejected","cards":cards,"penalty":penalise})
                            if not penalise or room.game_state is not st:
                                continue
                            room.game_state = apply_wrong_card_penalty(st, cards)
                            room.record_turn_metrics(st, room.game_state)
                            schedule_turn_handlers(room, extra_buffer=0.65)
                            await broadcast_room(room)

                    elif mtype == "choose_suit":
                        if p_idx == st["currentPlayerIndex"] and st["awaitingSuitChoice"]:
                            room.game_state = choose_ace_suit(st, str(msg.get("suit") or ""))
                            room.record_turn_metrics(st, room.game_state)
                            schedule_turn_handlers(room, extra_buffer=0.55)
                            await broadcast_room(room)

                    elif mtype == "draw_card":
                        if p_idx == st["currentPlayerIndex"]:
                            room.game_state = draw_card(st)
                            room.record_turn_metrics(st, room.game_state)
                            schedule_turn_handlers(room, extra_buffer=0.45)
                            await broadcast_room(room)

                    elif mtype == "accept_skip":
                        if p_idx == st["currentPlayerIndex"] and st["pendingSkipCount"] > 0:
                            room.game_state = accept_skip(st)
                            room.record_turn_metrics(st, room.game_state)
                            schedule_turn_handlers(room, extra_buffer=0.45)
                            await broadcast_room(room)

                    elif mtype == "call_knocking":
                        room.game_state = call_knocking(st, p_idx)
                        if room.game_state is not st:
                            room.recorder.update(room,st,room.game_state)
                        await broadcast_room(room)

                    elif mtype == "use_power":
                        if p_idx == st["currentPlayerIndex"] and st["phase"] == "PLAYING" and not st["awaitingSuitChoice"]:
                            updated = use_special_power(
                                st,
                                p_idx,
                                target_player_id=msg.get("targetPlayerId"),
                                card_id=msg.get("cardId"),
                                suit=msg.get("suit"),
                            )
                            if updated is not st:
                                room.game_state = updated
                                if updated.get("xrayViewerId") == player_id:
                                    start_xray_timer(room, player_id)
                                room.record_turn_metrics(st, room.game_state)
                                schedule_turn_handlers(room, extra_buffer=0.65)
                                await broadcast_room(room)

                    elif mtype == "reorder_hand":
                        fi = msg.get("fromIndex")
                        ti = msg.get("toIndex")
                        hand = st["players"][p_idx]["hand"]
                        if isinstance(fi, int) and isinstance(ti, int) and 0 <= fi < len(hand) and 0 <= ti < len(hand) and fi != ti:
                            moved = hand.pop(fi)
                            hand.insert(ti, moved)
                            if shared or st["players"][p_idx].get("relayStatus") == "active":
                                await broadcast_room(room)
                            else:
                                await ws.send_json(room.to_lobby_payload(player_id))

                    elif mtype == "sort_hand":
                        by_suit = bool(msg.get("bySuit", False))
                        hand = st["players"][p_idx]["hand"]
                        hand[:] = sort_hand_by_suit(hand) if by_suit else sort_hand_by_rank(hand)
                        if shared or st["players"][p_idx].get("relayStatus") == "active":
                            await broadcast_room(room)
                        else:
                            await ws.send_json(room.to_lobby_payload(player_id))

    except WebSocketDisconnect:
        pass
    finally:
        if current_room and current_room.sockets.get(player_id) is ws:
            disconnect(current_room, player_id)
            await broadcast_room(current_room)


def _get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    lan_ip = _get_lan_ip()
    print(f"\n  Blackjack Multiplayer Web App running!")
    print(f"  Local:   http://localhost:{port}")
    print(f"  Wi-Fi:   http://{lan_ip}:{port}  (share this on your home Wi-Fi!)\n")
    uvicorn.run(app, host="0.0.0.0", port=port)

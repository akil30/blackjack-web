from __future__ import annotations

import asyncio
import copy
import os
import random
import socket
import string
from pathlib import Path
from typing import Dict, List, Optional

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from engine.ai_player import choose_ai_action, compute_thinking_time
from engine.blackjack_engine import (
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
    start_new_match,
    start_next_round,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
BOT_NAMES = ["Rosa", "Grace", "Jude", "Casey", "Morgan"]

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
        self.code = code
        self.host_id = host_id
        self.config = {
            "matchFormat": "QUICK_GAME",
            "targetPoints": 3,
            "noAssist": False,
            "teamMode": False,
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

    def cancel_ai(self):
        if self.ai_task and not self.ai_task.done():
            self.ai_task.cancel()
        self.ai_task = None
        self.thinking_bot_id = None
        self.thinking_cue = None

    def to_lobby_payload(self, viewer_id: str) -> dict:
        return {
            "type": "room_state",
            "roomCode": self.code,
            "hostId": self.host_id,
            "viewerId": viewer_id,
            "config": self.config,
            "seats": self.seats,
            "inGame": self.game_state is not None,
            "thinkingBotId": self.thinking_bot_id,
            "thinkingCue": self.thinking_cue,
            "gameState": self.project_game_state(viewer_id) if self.game_state else None,
        }

    def project_game_state(self, viewer_id: str) -> dict:
        assert self.game_state is not None
        st = self.game_state
        reveal_all = st["phase"] in ("ROUND_OVER", "MATCH_OVER")
        viewer_idx = next((i for i, p in enumerate(st["players"]) if p["id"] == viewer_id), -1)
        is_spectator = (
            viewer_idx >= 0
            and (st["players"][viewer_idx]["isEliminated"] or st["players"][viewer_idx]["isSafeThisRound"])
        )

        projected_players = []
        for idx, p in enumerate(st["players"]):
            is_viewer = idx == viewer_idx
            seat_meta = next((s for s in self.seats if s["id"] == p["id"]), None)
            projected_players.append(
                {
                    "id": p["id"],
                    "name": p["name"],
                    "isAi": p["isAi"],
                    "teamId": p.get("teamId"),
                    "connected": True if p["isAi"] else bool(seat_meta and seat_meta.get("connected", True)),
                    "cardCount": len(p["hand"]),
                    "hand": p["hand"] if (is_viewer or reveal_all or is_spectator) else [],
                    "points": p["points"],
                    "isEliminated": p["isEliminated"],
                    "isSafeThisRound": p["isSafeThisRound"],
                    "hasKnocked": p["hasKnocked"],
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
                and not vp["isEliminated"]
                and not vp["isSafeThisRound"]
                and not vp["hasKnocked"]
                and can_win_in_one_turn(vp["hand"])
            )

        return {
            "config": st["config"],
            "players": projected_players,
            "drawPileCount": len(st["drawPile"]),
            "discardTop": st["discardPile"][-1] if st["discardPile"] else None,
            "discardPrev": st["discardPile"][-2] if len(st["discardPile"]) >= 2 else None,
            "discardCount": len(st["discardPile"]),
            "lastFiveCards": st["discardPile"][-5:],
            "activeSuit": st["activeSuit"],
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


async def broadcast_room(room: Room):
    dead: List[tuple[str, WebSocket]] = []
    for pid, ws in list(room.sockets.items()):
        try:
            await ws.send_json(room.to_lobby_payload(pid))
        except Exception:
            dead.append((pid, ws))
    for pid, ws in dead:
        # Only remove if this exact socket is still the active one for pid!
        if room.sockets.get(pid) is ws:
            room.sockets.pop(pid, None)
            for s in room.seats:
                if s["id"] == pid:
                    s["connected"] = False


def schedule_ai_if_needed(room: Room, extra_buffer: float = 0.45):
    room.cancel_ai()
    st = room.game_state
    if not st or st["phase"] != "PLAYING":
        return
    cur = st["players"][st["currentPlayerIndex"]]
    if not cur["isAi"]:
        return
    room.ai_task = asyncio.create_task(_run_ai_turn(room, extra_buffer))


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

        action = choose_ai_action(st)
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
                    room.game_state = visual
                    await broadcast_room(room)
                    await asyncio.sleep(step_sec)
            room.game_state = final_state
        elif action["type"] == "CHOOSE_SUIT":
            room.game_state = choose_ace_suit(st, action["suit"])
        elif action["type"] == "SKIP":
            room.game_state = accept_skip(st)
        else:
            room.game_state = draw_card(st)

        await broadcast_room(room)
        ev = room.game_state.get("lastEvent") if room.game_state else None
        is_power = bool(ev and ev.get("type") != "INFO")
        schedule_ai_if_needed(room, extra_buffer=0.65 if is_power else 0.15)
    except asyncio.CancelledError:
        return


@app.get("/")
async def index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/manifest.json")
async def manifest():
    return FileResponse(str(STATIC_DIR / "manifest.json"))


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    current_room: Optional[Room] = None
    player_id: Optional[str] = None

    try:
        while True:
            msg = await ws.receive_json()
            mtype = msg.get("type")

            if mtype == "ping":
                if current_room and player_id and current_room.sockets.get(player_id) is not ws:
                    current_room.sockets[player_id] = ws
                    for s in current_room.seats:
                        if s["id"] == player_id:
                            s["connected"] = True
                await ws.send_json({"type": "pong"})
                continue

            if mtype == "create_room":
                pid = str(msg.get("playerId") or "").strip()[:36]
                name = str(msg.get("name") or "Player 1").strip()[:14] or "Player 1"
                if not pid:
                    await ws.send_json({"type": "error", "message": "Missing player ID"})
                    continue
                code = generate_room_code()
                room = Room(code, pid, name)
                room.sockets[pid] = ws
                rooms[code] = room
                current_room = room
                player_id = pid
                await broadcast_room(room)

            elif mtype == "join_room":
                code = str(msg.get("roomCode") or "").strip().upper()
                pid = str(msg.get("playerId") or "").strip()[:36]
                name = str(msg.get("name") or "Player").strip()[:14] or "Player"
                room = rooms.get(code)
                if not room:
                    await ws.send_json({"type": "error", "message": f"Room '{code}' not found."})
                    continue

                existing = next((s for s in room.seats if s["id"] == pid), None)
                if existing:
                    existing["connected"] = True
                    if room.game_state is None and name:
                        existing["name"] = name
                else:
                    if room.game_state is not None:
                        await ws.send_json({"type": "error", "message": "Game already in progress in that room."})
                        continue
                    if len(room.seats) >= 6:
                        await ws.send_json({"type": "error", "message": "Room is full (max 6 players)."})
                        continue
                    room.seats.append({"id": pid, "name": name, "isAi": False, "connected": True})

                room.sockets[pid] = ws
                current_room = room
                player_id = pid
                await broadcast_room(room)

            elif current_room and player_id:
                room = current_room
                # Self-heal: guarantee this live socket is always registered for broadcasts
                if room.sockets.get(player_id) is not ws:
                    room.sockets[player_id] = ws
                    for s in room.seats:
                        if s["id"] == player_id:
                            s["connected"] = True
                if mtype == "update_config" and player_id == room.host_id and room.game_state is None:
                    cfg = msg.get("config") or {}
                    if cfg.get("matchFormat") in ("QUICK_GAME", "FIRST_TO_X", "KNOCKOUT"):
                        room.config["matchFormat"] = cfg["matchFormat"]
                    if isinstance(cfg.get("targetPoints"), int):
                        room.config["targetPoints"] = max(2, min(10, cfg["targetPoints"]))
                    if isinstance(cfg.get("noAssist"), bool):
                        room.config["noAssist"] = cfg["noAssist"]
                    if isinstance(cfg.get("teamMode"), bool):
                        room.config["teamMode"] = cfg["teamMode"]
                    if room.config["matchFormat"] == "KNOCKOUT":
                        room.config["teamMode"] = False
                    if cfg.get("aiDifficulty") in ("EASY", "MEDIUM", "HARD"):
                        room.config["aiDifficulty"] = cfg["aiDifficulty"]
                    if cfg.get("gameSpeed") in ("SLOW", "NORMAL", "FAST"):
                        room.config["gameSpeed"] = cfg["gameSpeed"]
                    await broadcast_room(room)

                elif mtype == "add_bot" and player_id == room.host_id and room.game_state is None:
                    if len(room.seats) < 6:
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
                    if len(room.seats) < 2:
                        await ws.send_json({"type": "error", "message": "Need at least 2 players (or add an AI Bot)!"})
                        continue
                    room.cancel_ai()
                    room.game_state = start_new_match(room.seats, room.config)
                    await broadcast_room(room)
                    schedule_ai_if_needed(room, extra_buffer=0.9)

                elif mtype == "next_round" and player_id == room.host_id and room.game_state:
                    if room.game_state["phase"] == "ROUND_OVER":
                        room.cancel_ai()
                        room.game_state = start_next_round(room.game_state)
                        await broadcast_room(room)
                        schedule_ai_if_needed(room, extra_buffer=0.9)

                elif mtype == "return_to_lobby" and player_id == room.host_id:
                    room.cancel_ai()
                    room.game_state = None
                    await broadcast_room(room)

                elif room.game_state is not None:
                    st = room.game_state
                    p_idx = next((i for i, p in enumerate(st["players"]) if p["id"] == player_id), -1)
                    if p_idx < 0:
                        continue

                    if mtype == "play_cards":
                        if p_idx != st["currentPlayerIndex"] or st["phase"] != "PLAYING" or st["awaitingSuitChoice"]:
                            continue
                        card_ids = msg.get("cardIds") or []
                        declare_knock = bool(msg.get("declareKnocking", False))
                        hand_map = {c["id"]: c for c in st["players"][p_idx]["hand"]}
                        cards = [hand_map[cid] for cid in card_ids if cid in hand_map]
                        if not cards:
                            continue
                        if can_play_cards(st, p_idx, cards):
                            room.game_state = play_cards(st, cards, declare_knock)
                            await broadcast_room(room)
                            ev = room.game_state.get("lastEvent")
                            is_power = bool(ev and ev.get("type") != "INFO")
                            schedule_ai_if_needed(room, extra_buffer=0.65 if is_power else 0.45)
                        elif st["config"].get("noAssist", False) or is_wrong_finishing_ace_order(st, p_idx, cards):
                            room.game_state = apply_wrong_card_penalty(st, cards)
                            await broadcast_room(room)
                            schedule_ai_if_needed(room, extra_buffer=0.65)

                    elif mtype == "choose_suit":
                        if p_idx == st["currentPlayerIndex"] and st["awaitingSuitChoice"]:
                            room.game_state = choose_ace_suit(st, str(msg.get("suit") or ""))
                            await broadcast_room(room)
                            schedule_ai_if_needed(room, extra_buffer=0.55)

                    elif mtype == "draw_card":
                        if p_idx == st["currentPlayerIndex"]:
                            room.game_state = draw_card(st)
                            await broadcast_room(room)
                            schedule_ai_if_needed(room, extra_buffer=0.45)

                    elif mtype == "accept_skip":
                        if p_idx == st["currentPlayerIndex"] and st["pendingSkipCount"] > 0:
                            room.game_state = accept_skip(st)
                            await broadcast_room(room)
                            schedule_ai_if_needed(room, extra_buffer=0.45)

                    elif mtype == "call_knocking":
                        room.game_state = call_knocking(st, p_idx)
                        await broadcast_room(room)

                    elif mtype == "reorder_hand":
                        fi = msg.get("fromIndex")
                        ti = msg.get("toIndex")
                        hand = st["players"][p_idx]["hand"]
                        if isinstance(fi, int) and isinstance(ti, int) and 0 <= fi < len(hand) and 0 <= ti < len(hand) and fi != ti:
                            moved = hand.pop(fi)
                            hand.insert(ti, moved)
                            await ws.send_json(room.to_lobby_payload(player_id))

                    elif mtype == "sort_hand":
                        by_suit = bool(msg.get("bySuit", False))
                        hand = st["players"][p_idx]["hand"]
                        st["players"][p_idx]["hand"] = sort_hand_by_suit(hand) if by_suit else sort_hand_by_rank(hand)
                        await ws.send_json(room.to_lobby_payload(player_id))

    except WebSocketDisconnect:
        if current_room and player_id:
            # Guard against an older background socket closing AFTER a newer reconnect socket replaced it!
            if current_room.sockets.get(player_id) is ws:
                current_room.sockets.pop(player_id, None)
                for s in current_room.seats:
                    if s["id"] == player_id:
                        s["connected"] = False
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

from __future__ import annotations

import random
from typing import Dict, List, Optional, Set, Tuple

from .blackjack_engine import (
    SUITS,
    active_players_in_round, next_player_index,
    can_play_cards,
    can_win_in_one_turn,
    is_black_jack,
    is_pick_up_penalty_card,
    is_red_jack,
)


def _find_next_active_player(state: dict) -> Optional[dict]:
    if state["config"]["matchFormat"] == "RELAY":
        return state["players"][next_player_index(state)]
    total = len(state["players"])
    idx = state["currentPlayerIndex"]
    for _ in range(total):
        idx = (idx + state["direction"] + total) % total
        cand = state["players"][idx]
        if not cand["isEliminated"] and not cand["isSafeThisRound"] and idx != state["currentPlayerIndex"]:
            return cand
    return None


def _fresh_suits(state: dict, suit_map: Optional[Dict[str, int]]) -> Set[str]:
    if not suit_map:
        return set()
    active_cnt = max(2, len(active_players_in_round(state)))
    fresh_win = active_cnt * 2
    return {s for s, t in suit_map.items() if 0 <= state["turnNumber"] - t <= fresh_win}


def _fading_suits(state: dict, suit_map: Optional[Dict[str, int]]) -> Set[str]:
    if not suit_map:
        return set()
    active_cnt = max(2, len(active_players_in_round(state)))
    fresh_win = active_cnt * 2
    max_win = active_cnt * 3
    return {s for s, t in suit_map.items() if fresh_win < state["turnNumber"] - t <= max_win}


def compute_thinking_time(state: dict, action: dict, rng: Optional[random.Random] = None) -> Tuple[float, str]:
    rng = rng or random.Random()
    speed_scale = {"SLOW": 1.0, "NORMAL": 0.72, "FAST": 0.45}.get(state["config"].get("gameSpeed", "SLOW"), 1.0)
    player = state["players"][state["currentPlayerIndex"]]
    someone_knocking = any(
        p["id"] != player["id"] and not p["isEliminated"] and not p["isSafeThisRound"] and p["hasKnocked"]
        for p in state["players"]
    )
    if state["awaitingSuitChoice"]:
        lo, hi, cue = 1.35, 1.75, "Choosing suit…"
    elif state["mustCoverKingSuit"] is not None:
        lo, hi, cue = 1.1, 1.55, "Covering King…"
    elif action["type"] == "SKIP":
        lo, hi, cue = 1.15, 1.55, "Thinking…"
    elif state["pendingDrawCount"] >= 4:
        lo, hi, cue = 2.6, 3.6, "Hmm…"
    elif action["type"] == "DRAW" and state["pendingDrawCount"] == 0:
        lo, hi, cue = 1.2, 1.65, "Thinking…"
    elif someone_knocking or len(player["hand"]) >= 8:
        lo, hi, cue = 2.4, 3.4, "Hmm…"
    elif state["pendingDrawCount"] > 0:
        lo, hi, cue = 2.0, 2.8, "Hmm…"
    else:
        lo, hi, cue = 1.7, 2.45, "Thinking…"
    return max(0.55, rng.uniform(lo, hi) * speed_scale), cue


def choose_ai_action(state: dict, rng: Optional[random.Random] = None) -> dict:
    rng = rng or random.Random()
    p_idx = state["currentPlayerIndex"]
    player = state["players"][p_idx]
    diff = state["config"].get("aiDifficulty", "MEDIUM")
    hand = player["hand"]

    if state["awaitingSuitChoice"]:
        return {"type": "CHOOSE_SUIT", "suit": _choose_best_suit(state, hand, diff, rng)}

    # Smart AI Special Power usage (humans & bots can both use secret powers!)
    power_act = _choose_ai_power_action(state, p_idx, diff, rng)
    if power_act is not None:
        return power_act

    if state["pendingSkipCount"] > 0:
        eights = [c for c in hand if c["rank"] == "8"]
        if not eights:
            return {"type": "SKIP"}
        to_play = [eights[0]] if diff == "EASY" else eights
        return _make_play(hand, to_play, diff, rng)

    if state["pendingDrawCount"] > 0:
        twos = [c for c in hand if c["rank"] == "2"]
        bjs = [c for c in hand if is_black_jack(c)]
        rjs = [c for c in hand if is_red_jack(c)]
        all_pick = twos + bjs
        cands = []
        if twos:
            cands.append([twos[0]] if diff == "EASY" else twos)
        if bjs:
            cands.append([bjs[0]] if diff == "EASY" else bjs)
        if diff != "EASY" and twos and bjs:
            cands.append(all_pick)
        if rjs:
            cands.append([rjs[0]])
        if not cands:
            return {"type": "DRAW"}
        if diff == "EASY":
            chosen = rng.choice(cands)
        elif diff == "MEDIUM":
            chosen = [rjs[0]] if (rjs and state["pendingDrawCount"] >= 5 and rng.random() < 0.45) else rng.choice(cands)
        else:
            if len(all_pick) == len(hand) and player["hasKnocked"]:
                chosen = all_pick
            elif bjs:
                chosen = bjs
            elif twos:
                chosen = twos
            else:
                chosen = [rjs[0]]
        return _make_play(hand, chosen, diff, rng)

    candidates = _build_candidates(state, p_idx, diff, rng)
    if not candidates:
        return {"type": "DRAW"}

    if diff == "EASY":
        chosen = rng.choice(candidates)
    else:
        chosen = _score_candidates(state, player, candidates, hard_mode=(diff == "HARD"), rng=rng)

    if diff == "HARD" and _should_tactical_draw(state, player, chosen, rng):
        return {"type": "DRAW"}

    return _make_play(hand, chosen, diff, rng)


def _should_tactical_draw(state: dict, player: dict, best_play: List[dict], rng: random.Random) -> bool:
    if state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0 or state["mustCoverKingSuit"] is not None:
        return False
    if len(player["hand"]) <= 2 or player["hasKnocked"]:
        return False
    rem_ids = {c["id"] for c in best_play}
    if len(rem_ids) >= len(player["hand"]):
        return False
    nxt_p = _find_next_active_player(state)
    if not nxt_p:
        return False
    # Never suit-lock trap our own teammate!
    if player.get("teamId") is not None and nxt_p.get("teamId") == player.get("teamId"):
        return False
    active_suit = state["activeSuit"]
    next_missed = active_suit in _fresh_suits(state, state["missedSuitsByPlayer"].get(nxt_p["id"]))
    next_low = nxt_p["hasKnocked"] or len(nxt_p["hand"]) <= 2
    opps_missed = sum(
        1
        for p in active_players_in_round(state)
        if p["id"] != player["id"] and active_suit in _fresh_suits(state, state["missedSuitsByPlayer"].get(p["id"]))
    )
    if not (next_low and next_missed) and opps_missed < 2:
        return False
    last_c = best_play[-1]
    if (next_low and next_missed) and (is_pick_up_penalty_card(last_c) or last_c["rank"] == "8" or (last_c["rank"] == "Q" and len(active_players_in_round(state)) >= 3)):
        return False
    changes_suit = last_c["suit"] != active_suit or last_c["rank"] == "A"
    chance = 0.55 if (next_low and next_missed and changes_suit) else (0.35 if (next_low and next_missed) else 0.32)
    return rng.random() < chance


def _build_candidates(state: dict, p_idx: int, diff: str, rng: random.Random) -> List[List[dict]]:
    hand = state["players"][p_idx]["hand"]
    by_rank: Dict[str, List[dict]] = {}
    for c in hand:
        by_rank.setdefault(c["rank"], []).append(c)

    results: List[List[dict]] = []
    for rank, cards in by_rank.items():
        for starter in cards:
            if can_play_cards(state, p_idx, [starter]):
                results.append([starter])
            if len(cards) > 1:
                others = [c for c in cards if c["id"] != starter["id"]]
                if rank == "J":
                    others.sort(key=lambda c: 1 if is_black_jack(c) else 0)
                multi = [starter] + others
                if can_play_cards(state, p_idx, multi):
                    results.append(multi)

    if diff != "EASY":
        picks = [c for c in hand if is_pick_up_penalty_card(c)]
        if any(c["rank"] == "2" for c in picks) and any(is_black_jack(c) for c in picks):
            for starter in picks:
                combo = [starter] + [c for c in picks if c["id"] != starter["id"]]
                if can_play_cards(state, p_idx, combo):
                    results.append(combo)

    if diff == "EASY" and rng.random() < 0.70:
        singles = [r for r in results if len(r) == 1]
        if singles:
            return singles
    return results


def _score_candidates(
    state: dict,
    player: dict,
    candidates: List[List[dict]],
    hard_mode: bool,
    rng: random.Random,
) -> List[dict]:
    nxt_p = _find_next_active_player(state)
    next_is_teammate = (
        nxt_p is not None and player.get("teamId") is not None and nxt_p.get("teamId") == player.get("teamId")
    )
    next_threat = nxt_p is not None and not next_is_teammate and (nxt_p["hasKnocked"] or len(nxt_p["hand"]) <= 2)
    teammate_close = nxt_p is not None and next_is_teammate and (nxt_p["hasKnocked"] or len(nxt_p["hand"]) <= 2)
    fresh_missed = _fresh_suits(state, state["missedSuitsByPlayer"].get(nxt_p["id"])) if nxt_p else set()
    fading_missed = _fading_suits(state, state["missedSuitsByPlayer"].get(nxt_p["id"])) if nxt_p else set()
    fresh_fav = _fresh_suits(state, state["favoredSuitsByPlayer"].get(nxt_p["id"])) if nxt_p else set()
    use_mem = hard_mode or ((fresh_missed or fading_missed or fresh_fav) and rng.random() < 0.50)

    scored = []
    for cards in candidates:
        c_ids = {c["id"] for c in cards}
        rem = [c for c in player["hand"] if c["id"] not in c_ids]
        rank = cards[0]["rank"]
        end_suit = cards[-1]["suit"]

        if not rem and rank != "K" and player["hasKnocked"]:
            return cards

        score = len(cards) * 28
        if not rem and rank == "K":
            score -= 500
        if hard_mode and len(rem) == 1:
            if rem[0]["rank"] == "K":
                score -= 120
            if rem[0]["rank"] == "A" and rem[0]["suit"] != end_suit:
                score -= 65
        red_idxs = [i for i, c in enumerate(cards) if is_red_jack(c)]
        if red_idxs and any(is_pick_up_penalty_card(c) for c in cards[: max(red_idxs)]):
            score -= 400
        if can_win_in_one_turn(rem):
            score += 130 if hard_mode else 95
        if rank == "K":
            score += 30 if any(c["suit"] == end_suit or c["rank"] == "A" for c in rem) else -180
        if next_threat:
            boost = 1.0 if hard_mode else 0.72
            if any(is_black_jack(c) for c in cards):
                score += int(150 * boost)
            if rank == "2":
                score += int(120 * boost)
            if rank == "8":
                score += int(105 * boost)
            if rank == "Q" and (len(active_players_in_round(state)) == 2 or (hard_mode and len(cards) % 2 == 1)):
                score += 110
        elif hard_mode:
            if any(is_red_jack(c) for c in cards):
                score -= 32
            if rank == "A":
                score -= 44

        if use_mem:
            if next_is_teammate:
                # Help our teammate: feed their favored suit & avoid suits they drew on!
                if end_suit in fresh_fav:
                    score += 80 if teammate_close else 35
                if end_suit in fresh_missed:
                    score -= 65 if teammate_close else 25
            else:
                if end_suit in fresh_missed:
                    score += 145 if (hard_mode and next_threat) else (40 if hard_mode else 25)
                elif end_suit in fading_missed:
                    score += 35 if (hard_mode and next_threat) else 12
                if end_suit in fresh_fav:
                    score -= 60 if (hard_mode and next_threat) else 18

        score += sum(1 for c in rem if c["suit"] == end_suit) * (12 if hard_mode else 6)
        score += rng.randint(-12, 12) if hard_mode else rng.randint(-34, 34)
        scored.append((score, cards))

    scored.sort(key=lambda x: x[0], reverse=True)
    if not hard_mode and len(scored) >= 2 and scored[0][0] < 5000 and rng.random() < 0.22:
        return scored[1][1]
    return scored[0][1]


def _make_play(hand: List[dict], cards: List[dict], diff: str, rng: random.Random) -> dict:
    c_ids = {c["id"] for c in cards}
    rem = [c for c in hand if c["id"] not in c_ids]
    knock_chance = {"EASY": 0.62, "MEDIUM": 0.85, "HARD": 0.98}.get(diff, 0.85)
    return {
        "type": "PLAY",
        "cards": cards,
        "declareKnocking": can_win_in_one_turn(rem) and rng.random() < knock_chance,
    }


def _choose_best_suit(state: dict, hand: List[dict], diff: str, rng: random.Random) -> str:
    if not hand:
        return rng.choice(SUITS)
    if diff == "EASY":
        return rng.choice(hand)["suit"]
    nxt_p = _find_next_active_player(state)
    next_threat = nxt_p is not None and (nxt_p["hasKnocked"] or len(nxt_p["hand"]) <= 2)
    fresh = _fresh_suits(state, state["missedSuitsByPlayer"].get(nxt_p["id"])) if nxt_p else set()
    fav = _fresh_suits(state, state["favoredSuitsByPlayer"].get(nxt_p["id"])) if nxt_p else set()
    use_mem = diff == "HARD" or ((fresh or fav) and rng.random() < 0.50)
    counts = {s: sum(1 for c in hand if c["suit"] == s) for s in SUITS}
    return max(
        SUITS,
        key=lambda s: counts[s] * 2
        + (30 if (use_mem and s in fresh and diff == "HARD" and next_threat) else (8 if (use_mem and s in fresh) else 0))
        - (14 if (use_mem and s in fav and diff == "HARD" and next_threat) else (5 if (use_mem and s in fav) else 0)),
    )


def _choose_ai_power_action(state: dict, p_idx: int, diff: str, rng: random.Random) -> Optional[dict]:
    player = state["players"][p_idx]
    power = player.get("secretPower")
    if not power:
        return None
    hand = player["hand"]
    opps = [
        p for p in state["players"]
        if p["id"] != player["id"] and not p["isEliminated"] and not p["isSafeThisRound"]
    ]
    if not opps:
        return None

    # Sort opponents by threat (knocking / fewest cards first), avoiding teammates
    my_team = player.get("teamId")
    enemy_opps = [p for p in opps if my_team is None or p.get("teamId") != my_team] or opps
    threat = min(enemy_opps, key=lambda p: (0 if p["hasKnocked"] else 1, len(p["hand"])))

    if power == "MIRROR_BOUNCE":
        if state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0:
            return {"type": "USE_POWER"}
        return None

    if power == "SHIELD":
        if state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0:
            return {"type": "USE_POWER"}
        if rng.random() < 0.55:
            return {"type": "USE_POWER"}
        return None

    if state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0:
        if power == "STACK_BOOST" and state["pendingDrawCount"] > 0:
            return {"type": "USE_POWER"}
        return None

    if power == "XRAY":
        if rng.random() < 0.7:
            return {"type": "USE_POWER"}
        return None

    if power == "SUIT_MAGNET":
        best_suit = _choose_best_suit(state, hand, diff, rng)
        if best_suit != state["activeSuit"] and rng.random() < 0.75:
            return {"type": "USE_POWER", "suit": best_suit}
        return None

    if power == "DOUBLE_TURN":
        if len(hand) <= 4 or rng.random() < 0.6:
            return {"type": "USE_POWER"}
        return None

    if power == "STACK_BOOST":
        if threat["hasKnocked"] or len(threat["hand"]) <= 3 or rng.random() < 0.5:
            return {"type": "USE_POWER"}
        return None

    if power == "ICE_FREEZE":
        if threat["hasKnocked"] or len(threat["hand"]) <= 3 or rng.random() < 0.65:
            return {"type": "USE_POWER", "targetPlayerId": threat["id"]}
        return None

    if power == "HAND_SCRAMBLE":
        if threat["hasKnocked"] or len(threat["hand"]) <= 3 or rng.random() < 0.55:
            return {"type": "USE_POWER", "targetPlayerId": threat["id"]}
        return None

    if power == "CARD_SWAP" and hand and threat["hand"]:
        if threat["hasKnocked"] or len(threat["hand"]) <= 2 or rng.random() < 0.45:
            non_power = [c for c in hand if c["rank"] not in ("2", "J", "A", "8")]
            pick = rng.choice(non_power or hand)
            return {"type": "USE_POWER", "targetPlayerId": threat["id"], "cardId": pick["id"]}
        return None

    if power == "FORCED_GIFT" and len(hand) >= 2:
        if threat["hasKnocked"] or len(threat["hand"]) <= 3 or rng.random() < 0.6:
            non_power = [c for c in hand if c["rank"] not in ("2", "J", "A", "8")]
            pick = rng.choice(non_power or hand)
            return {"type": "USE_POWER", "targetPlayerId": threat["id"], "cardId": pick["id"]}
        return None

    return None

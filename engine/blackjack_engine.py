from __future__ import annotations

import copy
import random
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

SUITS = ("SPADES", "CLUBS", "HEARTS", "DIAMONDS")
SUIT_SYMBOLS = {
    "SPADES": "♠",
    "CLUBS": "♣",
    "HEARTS": "♥",
    "DIAMONDS": "♦",
}
SUIT_NAMES = {
    "SPADES": "Spades",
    "CLUBS": "Clubs",
    "HEARTS": "Hearts",
    "DIAMONDS": "Diamonds",
}
RED_SUITS = {"HEARTS", "DIAMONDS"}
BLACK_SUITS = {"SPADES", "CLUBS"}

RANKS = ("2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A")
RANK_ORDER = {r: i + 2 for i, r in enumerate(RANKS)}
STARTING_HAND_SIZE = 7


def make_card(suit: str, rank: str) -> dict:
    return {"id": f"{rank}_{suit}", "suit": suit, "rank": rank}


def card_label(card: dict) -> str:
    return f"{card['rank']}{SUIT_SYMBOLS[card['suit']]}"


def is_black_jack(card: dict) -> bool:
    return card["rank"] == "J" and card["suit"] in BLACK_SUITS


def is_red_jack(card: dict) -> bool:
    return card["rank"] == "J" and card["suit"] in RED_SUITS


def is_pick_up_penalty_card(card: dict) -> bool:
    return card["rank"] == "2" or is_black_jack(card)


def is_two_or_jack(card: dict) -> bool:
    return card["rank"] == "2" or card["rank"] == "J"


def draw_penalty(card: dict) -> int:
    if card["rank"] == "2":
        return 2
    if is_black_jack(card):
        return 5
    return 0


def standard_deck() -> List[dict]:
    return [make_card(s, r) for s in SUITS for r in RANKS]


def sort_hand_by_rank(hand: List[dict]) -> List[dict]:
    return sorted(hand, key=lambda c: (RANK_ORDER[c["rank"]], SUITS.index(c["suit"])))


def sort_hand_by_suit(hand: List[dict]) -> List[dict]:
    return sorted(hand, key=lambda c: (SUITS.index(c["suit"]), RANK_ORDER[c["rank"]]))


def can_win_in_one_turn(hand: List[dict]) -> bool:
    if not hand:
        return False
    if all(is_two_or_jack(c) for c in hand):
        return True
    distinct_ranks = {c["rank"] for c in hand}
    if len(distinct_ranks) == 1:
        return next(iter(distinct_ranks)) != "K"
    kings = [c for c in hand if c["rank"] == "K"]
    non_kings = [c for c in hand if c["rank"] != "K"]
    if kings and non_kings:
        king_suits = {c["suit"] for c in kings}
        non_kings_one_group = len({c["rank"] for c in non_kings}) == 1 or all(
            is_two_or_jack(c) for c in non_kings
        )
        if non_kings_one_group:
            return any(c["suit"] in king_suits for c in non_kings)
    return False


def split_into_play_groups(cards: List[dict]) -> Optional[List[List[dict]]]:
    if not cards:
        return None
    groups: List[List[dict]] = [[cards[0]]]
    for i in range(1, len(cards)):
        card = cards[i]
        prev = cards[i - 1]
        both_two_or_jack = is_two_or_jack(card) and is_two_or_jack(prev)
        same_rank = card["rank"] == prev["rank"]
        if both_two_or_jack or same_rank:
            groups[-1].append(card)
        elif prev["rank"] == "K" and (card["suit"] == prev["suit"] or card["rank"] == "A"):
            groups.append([card])
        else:
            return None
    return groups


def active_players_in_round(state: dict) -> List[dict]:
    return [p for p in state["players"] if not p["isEliminated"] and not p["isSafeThisRound"] and p.get("relayStatus", "active") == "active"]


def surviving_players(state: dict) -> List[dict]:
    return [p for p in state["players"] if not p["isEliminated"]]


def _append_move(moves: List[str], entry: str) -> List[str]:
    return (moves + [entry])[-4:]


def _numbered_deck(number):
    cards = standard_deck()
    if number > 1:
        for c in cards:
            c["id"] += f"_{number}"
    return cards


def _draw_from_pile(
    draw_pile: List[dict],
    discard_pile: List[dict],
    count: int,
    rng: random.Random,
    config: dict,
) -> Tuple[List[dict], List[dict], List[dict]]:
    d_pile = list(draw_pile)
    disc = list(discard_pile)
    drawn: List[dict] = []
    for _ in range(count):
        if not d_pile:
            if len(disc) > 1:
                d_pile, disc = disc[:-1], disc[-1:]
            else:
                # Only grow this match after exhausting the stock and all recyclable cards.
                config["deckCount"] += 1
                d_pile = _numbered_deck(config["deckCount"])
            rng.shuffle(d_pile)
        if d_pile:
            drawn.append(d_pile.pop(0))
    return drawn, d_pile, disc


def _next_surviving_starter(players: List[dict], prev_starter_index: int) -> int:
    total = len(players)
    for step in range(1, total + 1):
        cand = (prev_starter_index + step) % total
        if not players[cand]["isEliminated"]:
            return cand
    for i, p in enumerate(players):
        if not p["isEliminated"]:
            return i
    return 0


TEAM_NAMES = {0: "Team Blue", 1: "Team Red", 2: "Team Green", 3: "Team Yellow", 4: "Team Purple", 5: "Team Orange"}

SPECIAL_POWERS: Dict[str, dict] = {
    "XRAY": {
        "id": "XRAY",
        "icon": "👁",
        "name": "X-Ray Vision",
        "desc": "Peek at everyone's cards for 5 seconds! Only you can see them.",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": False,
    },
    "CARD_SWAP": {
        "id": "CARD_SWAP",
        "icon": "🔄",
        "name": "Card Swap",
        "desc": "Pick an opponent and 1 of your cards to swap with a random card from their hand.",
        "needsTargetPlayer": True,
        "needsCard": True,
        "needsSuit": False,
    },
    "SHIELD": {
        "id": "SHIELD",
        "icon": "🛡",
        "name": "Shield",
        "desc": "Activate a glowing shield around your seat to block the next +2, +5, or 8 Skip aimed at you!",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": False,
    },
    "SUIT_MAGNET": {
        "id": "SUIT_MAGNET",
        "icon": "🧲",
        "name": "Suit Magnet",
        "desc": "Change the active suit to any suit right now — no Ace needed!",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": True,
    },
    "DOUBLE_TURN": {
        "id": "DOUBLE_TURN",
        "icon": "⚡",
        "name": "Double Turn",
        "desc": "Take an extra turn immediately after your current turn finishes!",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": False,
    },
    "STACK_BOOST": {
        "id": "STACK_BOOST",
        "icon": "🔥",
        "name": "Stack Booster",
        "desc": "Slap +2 onto the active stack (or start a +2 stack right now) and pass the turn!",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": False,
    },
    "HAND_SCRAMBLE": {
        "id": "HAND_SCRAMBLE",
        "icon": "🌪",
        "name": "Hand Scramble",
        "desc": "Pick an opponent to shuffle up to 2 of their cards back into the deck and draw fresh ones.",
        "needsTargetPlayer": True,
        "needsCard": False,
        "needsSuit": False,
    },
    "MIRROR_BOUNCE": {
        "id": "MIRROR_BOUNCE",
        "icon": "🪞",
        "name": "Mirror Bounce",
        "desc": "When a +2, +5, or 8 Skip is aimed at you, bounce the entire attack straight back at the sender!",
        "needsTargetPlayer": False,
        "needsCard": False,
        "needsSuit": False,
    },
    "FORCED_GIFT": {
        "id": "FORCED_GIFT",
        "icon": "🎁",
        "name": "Forced Gift",
        "desc": "Pick 1 card from your hand and force an opponent to take it (can't use on your last card).",
        "needsTargetPlayer": True,
        "needsCard": True,
        "needsSuit": False,
    },
    "ICE_FREEZE": {
        "id": "ICE_FREEZE",
        "icon": "🧊",
        "name": "Ice Freeze",
        "desc": "Pick any opponent to freeze in ice — they automatically miss their next turn!",
        "needsTargetPlayer": True,
        "needsCard": False,
        "needsSuit": False,
    },
}
POWER_IDS = tuple(SPECIAL_POWERS.keys())


def _team_count_for(player_count: int, config: dict) -> int:
    if not config.get("teamMode", False):
        return 0
    if config.get("matchFormat") == "KNOCKOUT":
        return 0
    sizes = team_sizes(player_count)
    if not sizes:
        return 0
    size = config.get("teamSize")
    return player_count // (size if size in sizes else sizes[0])


def team_sizes(count):
    return [size for size in range(2, 7) if count % size == 0 and 2 <= count // size <= 6]


def start_new_match(
    players_meta: List[dict],
    config: dict,
    rng: Optional[random.Random] = None,
) -> dict:
    rng = rng or random.Random()
    relay = config.get("matchFormat") == "RELAY"
    if relay:
        if not team_sizes(len(players_meta)):
            raise ValueError("Relay requires 4, 6, 8, 9, 10 or 12 players")
        config = dict(config, teamMode=True, sharedHands=False, specialPowers=False)
    t_count = _team_count_for(len(players_meta), config)
    if t_count:
        config = dict(config,teamSize=len(players_meta)//t_count)
    players = [
        {
            "id": p["id"],
            "name": p["name"],
            "isAi": bool(p.get("isAi", False)),
            "teamId": (idx % t_count) if t_count > 0 else None,
            "hand": [],
            "points": 0,
            "isEliminated": False,
            "isSafeThisRound": False,
            "hasKnocked": False,
            "secretPower": None,
            "shieldActive": False,
            "frozenTurns": 0,
            "extraTurns": 0,
        }
        for idx, p in enumerate(players_meta)
    ]
    if relay:
        for i, seat in enumerate(players):
            seat.update(leg=i // t_count + 1, relayStatus="active" if i < t_count else "waiting",
                        turns=0, pickups=0, blocks=0, stack=0)
    starter = rng.randrange(t_count if relay else len(players))
    return _deal_round(config, players, round_number=1, starter_index=starter, rng=rng)


def start_next_round(state: dict, rng: Optional[random.Random] = None) -> dict:
    rng = rng or random.Random()
    reset_players = [
        {**p, "hand": [], "isSafeThisRound": False, "hasKnocked": False}
        for p in state["players"]
    ]
    next_starter = _next_surviving_starter(reset_players, state["roundStarterIndex"])
    return _deal_round(
        state["config"],
        reset_players,
        round_number=state["roundNumber"] + 1,
        starter_index=next_starter,
        rng=rng,
    )


def _set_hand_field(state, owner, field, value):
    # deepcopy preserves references to each team's single list of cards.
    for seat in state["players"]:
        if seat["hand"] is owner["hand"]:
            seat[field] = value


def _deal_round(
    config: dict,
    players: List[dict],
    round_number: int,
    starter_index: int,
    rng: random.Random,
) -> dict:
    shared = bool(config.get("sharedHands") and _team_count_for(len(players), config))
    config = dict(config, sharedHands=shared,
                  suggestions=bool((shared or config.get("matchFormat") == "RELAY") and config.get("suggestions")))
    team_hands = {}
    hand_count = _team_count_for(len(players), config) if shared else len(players)
    minimum = (STARTING_HAND_SIZE * hand_count + 52) // 52
    default = 2 if len(players) >= 7 else 1
    config["deckCount"] = max(minimum, config.get("deckCount") or default)
    deck = [c for number in range(1, config["deckCount"]+1) for c in _numbered_deck(number)]
    rng.shuffle(deck)
    dealt = []
    for p in players:
        base_reset = {
            **p,
            "isSafeThisRound": False,
            "hasKnocked": False,
            "secretPower": None,
            "shieldActive": False,
            "frozenTurns": 0,
            "extraTurns": 0,
        }
        if p["isEliminated"]:
            dealt.append({**base_reset, "hand": []})
        else:
            team = p["teamId"]
            if shared and team in team_hands:
                hand = team_hands[team]
            else:
                hand = sort_hand_by_rank([deck.pop(0) for _ in range(STARTING_HAND_SIZE)])
                if shared:
                    team_hands[team] = hand
            dealt.append({**base_reset, "hand": hand})
    starter_card = deck.pop(0)
    if not (0 <= starter_index < len(dealt)) or dealt[starter_index]["isEliminated"]:
        starter_index = next((i for i, p in enumerate(dealt) if not p["isEliminated"]), 0)
    starter_player = dealt[starter_index]
    return {
        "config": copy.deepcopy(config),
        "players": dealt,
        "drawPile": deck,
        "discardPile": [starter_card],
        "activeSuit": starter_card["suit"],
        "currentPlayerIndex": starter_index,
        "roundStarterIndex": starter_index,
        "direction": 1,
        "pendingDrawCount": 0,
        "pendingSkipCount": 0,
        "mustCoverKingSuit": None,
        "awaitingSuitChoice": False,
        "phase": "PLAYING",
        "roundNumber": round_number,
        "roundWinnerIds": [],
        "eliminatedThisRoundId": None,
        "matchWinnerId": None,
        "matchWinnerTeamId": None,
        "lastEvent": {
            "id": 1,
            "title": f"{starter_player['name'].upper()} GOES FIRST!",
            "subtitle": f"Round {round_number}",
            "type": "INFO",
        },
        "lastActorId": None,
        "lastActionKind": "NONE",
        "lastPlayCount": 0,
        "lastAttackActorId": None,
        "seatBubble": None,
        "recentMoves": [],
        "missedSuitsByPlayer": {},
        "favoredSuitsByPlayer": {},
        "redJacksSpentByPlayer": {},
        "eventCounter": 1,
        "turnNumber": 1,
        "nextPowerDropTurn": 1 + rng.randint(5, 9),
        "powerDropRecipients": [],
        "lastPowerDrop": None,
        "xrayViewerId": None,
        "xrayExpiresMs": None,
    }


def can_play_cards(state: dict, player_index: int, cards: List[dict]) -> bool:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"]:
        return False
    if player_index != state["currentPlayerIndex"] or not cards:
        return False
    player = state["players"][player_index]
    if player["isEliminated"] or player["isSafeThisRound"]:
        return False

    hand_ids = [c["id"] for c in player["hand"]]
    for c in cards:
        if c["id"] not in hand_ids:
            return False
        hand_ids.remove(c["id"])

    groups = split_into_play_groups(cards)
    if not groups:
        return False
    first_group = groups[0]
    last_group = groups[-1]
    first_rank = first_group[0]["rank"]

    if state["pendingSkipCount"] > 0:
        return len(groups) == 1 and first_rank == "8"

    if state["pendingDrawCount"] > 0:
        return len(groups) == 1 and all(is_two_or_jack(c) for c in first_group)

    king_suit = state["mustCoverKingSuit"]
    if king_suit is not None:
        first = first_group[0]
        is_finishing = len(cards) == len(player["hand"])
        if first["rank"] == "A":
            return (first["suit"] == king_suit) if is_finishing else True
        if first["suit"] != king_suit:
            return False
        if len(groups) > 1 and last_group[0]["rank"] == "A" and is_finishing:
            preceding_king = groups[-2][-1]
            return last_group[0]["suit"] == preceding_king["suit"]
        return True

    first = first_group[0]
    top = state["discardPile"][-1]
    is_finishing = len(cards) == len(player["hand"])

    if len(groups) == 1 and first_rank == "A":
        if is_finishing:
            return first["suit"] == state["activeSuit"] or top["rank"] == "A"
        return True

    if len(groups) > 1 and last_group[0]["rank"] == "A" and is_finishing:
        preceding_king = groups[-2][-1]
        if last_group[0]["suit"] != preceding_king["suit"]:
            return False

    return (
        first["suit"] == state["activeSuit"]
        or first["rank"] == top["rank"]
        or (is_two_or_jack(top) and is_two_or_jack(first))
    )


def is_wrong_finishing_ace_order(state: dict, player_index: int, cards: List[dict]) -> bool:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"] or player_index != state["currentPlayerIndex"]:
        return False
    if state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0:
        return False
    player = state["players"][player_index]
    if not cards or len(cards) != len(player["hand"]):
        return False
    if not all(c["rank"] == "A" for c in cards):
        return False
    return not can_play_cards(state, player_index, cards)


def get_playable_first_card_ids(state: dict, player_index: int) -> List[str]:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"] or player_index != state["currentPlayerIndex"]:
        return []
    player = state["players"][player_index]
    return [c["id"] for c in player["hand"] if can_play_cards(state, player_index, [c])]


def call_knocking(state: dict, player_index: int) -> dict:
    if state["phase"] != "PLAYING":
        return state
    if (state["config"].get("sharedHands") or state["config"].get("matchFormat") == "RELAY") and player_index != state["currentPlayerIndex"]:
        return state
    if not (0 <= player_index < len(state["players"])):
        return state
    player = state["players"][player_index]
    if player["isEliminated"] or player["isSafeThisRound"] or player["hasKnocked"]:
        return state
    if not can_win_in_one_turn(player["hand"]):
        return state

    nxt = copy.deepcopy(state)
    _set_hand_field(nxt, nxt["players"][player_index], "hasKnocked", True)
    ev_id = nxt["eventCounter"] + 1
    nxt["eventCounter"] = ev_id
    nxt["lastActorId"] = player["id"]
    nxt["lastActionKind"] = "KNOCK"
    nxt["seatBubble"] = {"playerId": player["id"], "text": "Knocking!", "eventId": ev_id}
    nxt["lastEvent"] = {
        "id": ev_id,
        "title": "KNOCKING!",
        "subtitle": f"{player['name']} is one turn away!",
        "type": "KNOCKING",
    }
    return nxt


def apply_wrong_card_penalty(
    state: dict,
    attempted_cards: List[dict],
    rng: Optional[random.Random] = None,
) -> dict:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"]:
        return state
    rng = rng or random.Random()
    nxt = copy.deepcopy(state)
    p_idx = nxt["currentPlayerIndex"]
    player = nxt["players"][p_idx]
    draw_count = nxt["pendingDrawCount"] + 1 if nxt["pendingDrawCount"] > 0 else 1
    drawn, rem_draw, rem_disc = _draw_from_pile(nxt["drawPile"], nxt["discardPile"], draw_count, rng, nxt["config"])
    player["hand"][:] = player["hand"] + drawn
    if not can_win_in_one_turn(player["hand"]):
        _set_hand_field(nxt, player, "hasKnocked", False)

    ev_id = nxt["eventCounter"] + 1
    attempted_text = " ".join(card_label(c) for c in attempted_cards)
    nxt["drawPile"] = rem_draw
    nxt["discardPile"] = rem_disc
    nxt["pendingDrawCount"] = 0
    nxt["pendingSkipCount"] = max(0, nxt["pendingSkipCount"] - 1) if nxt["pendingSkipCount"] > 0 else 0
    nxt["mustCoverKingSuit"] = None
    nxt["lastActorId"] = player["id"]
    nxt["lastActionKind"] = "DRAW"
    nxt["seatBubble"] = {"playerId": player["id"], "text": f"Wrong card! +{draw_count}", "eventId": ev_id}
    nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} wrong card (+{draw_count})")
    nxt["eventCounter"] = ev_id
    nxt["lastEvent"] = {
        "id": ev_id,
        "title": "WRONG CARD!",
        "subtitle": f"{player['name']} played {attempted_text} — +{draw_count} & turn lost",
        "type": "WRONG_CARD_PENALTY",
    }
    return _advance_turn(nxt)


def play_cards(
    state: dict,
    cards: List[dict],
    declare_knocking: bool = False,
    rng: Optional[random.Random] = None,
) -> dict:
    p_idx = state["currentPlayerIndex"]
    if not can_play_cards(state, p_idx, cards):
        return state
    rng = rng or random.Random()
    nxt = copy.deepcopy(state)
    player = nxt["players"][p_idx]
    orig_hand = list(player["hand"])

    remaining_hand = list(player["hand"])
    for c in cards:
        for idx, hc in enumerate(remaining_hand):
            if hc["id"] == c["id"]:
                remaining_hand.pop(idx)
                break

    groups = split_into_play_groups(cards)
    assert groups is not None
    effect_group = groups[-1]
    last_card = effect_group[-1]
    rank = last_card["rank"]
    ev_id = nxt["eventCounter"] + 1
    cards_text = " ".join(card_label(c) for c in cards)

    # Check emptying hand
    if not remaining_hand:
        # Cannot win on a King -> King stays on pile, draws 1 card
        if rank == "K":
            new_disc = nxt["discardPile"] + cards
            drawn, rem_draw, rem_disc = _draw_from_pile(nxt["drawPile"], new_disc, 1, rng, nxt["config"])
            player["hand"][:] = drawn
            _set_hand_field(nxt, player, "hasKnocked", False)
            nxt["drawPile"] = rem_draw
            nxt["discardPile"] = rem_disc
            nxt["activeSuit"] = last_card["suit"]
            nxt["mustCoverKingSuit"] = None
            nxt["pendingDrawCount"] = 0
            nxt["pendingSkipCount"] = 0
            nxt["lastActorId"] = player["id"]
            nxt["lastActionKind"] = "DRAW"
            nxt["seatBubble"] = {"playerId": player["id"], "text": "Can't end on K! +1", "eventId": ev_id}
            nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} ended on King (+1)")
            nxt["eventCounter"] = ev_id
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": "CAN'T END ON KING!",
                "subtitle": f"{player['name']} picks up 1 card",
                "type": "COVER_KING",
            }
            return _advance_turn(nxt)

        # Forgot to Knock -> gets attempted cards BACK + draws 1 penalty card!
        if not player["hasKnocked"]:
            drawn, rem_draw, rem_disc = _draw_from_pile(nxt["drawPile"], nxt["discardPile"], 1, rng, nxt["config"])
            player["hand"][:] = orig_hand + drawn
            _set_hand_field(nxt, player, "hasKnocked", False)
            nxt["drawPile"] = rem_draw
            nxt["discardPile"] = rem_disc
            nxt["mustCoverKingSuit"] = None
            nxt["pendingDrawCount"] = 0
            nxt["pendingSkipCount"] = 0
            nxt["lastActorId"] = player["id"]
            nxt["lastActionKind"] = "DRAW"
            nxt["seatBubble"] = {"playerId": player["id"], "text": "Forgot to knock! +1", "eventId": ev_id}
            nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} forgot to knock (+1)")
            nxt["eventCounter"] = ev_id
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": "FORGOT TO KNOCK!",
                "subtitle": f"{player['name']} takes cards back & draws +1",
                "type": "KNOCKING_PENALTY",
            }
            return _advance_turn(nxt)

        # Valid Win!
        player["hand"][:] = []
        _set_hand_field(nxt, player, "hasKnocked", False)
        nxt["discardPile"] = nxt["discardPile"] + cards
        nxt["activeSuit"] = last_card["suit"]
        nxt["mustCoverKingSuit"] = None
        nxt["pendingDrawCount"] = 0
        nxt["pendingSkipCount"] = 0
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "PLAY"
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} played {cards_text}")
        nxt["eventCounter"] = ev_id
        return _handle_player_emptied_hand(nxt, p_idx, state, cards, effect_group, rng)

    # Player still has cards left
    knocked_after = (player["hasKnocked"] or declare_knocking) if can_win_in_one_turn(remaining_hand) else False
    player["hand"][:] = remaining_hand
    _set_hand_field(nxt, player, "hasKnocked", knocked_after)

    # Update card-reading public tables
    pid = player["id"]
    missed = nxt["missedSuitsByPlayer"]
    favored = nxt["favoredSuitsByPlayer"]
    spent_red = nxt["redJacksSpentByPlayer"]

    played_non_ace_suits = {c["suit"] for c in cards if c["rank"] != "A"}
    if played_non_ace_suits and pid in missed:
        for s in played_non_ace_suits:
            missed[pid].pop(s, None)
        if not missed[pid]:
            missed.pop(pid, None)

    if state["pendingDrawCount"] == 0 and state["pendingSkipCount"] == 0:
        prior_suit = state["mustCoverKingSuit"] or state["activeSuit"]
        first_c = cards[0]
        escaped_ace = first_c["rank"] == "A" and first_c["suit"] != prior_suit
        escaped_king_ace = (
            len(groups) > 1 and last_card["rank"] == "A" and last_card["suit"] != groups[-2][-1]["suit"]
        )
        escaped_off_suit = first_c["rank"] != "A" and first_c["suit"] != prior_suit

        if escaped_ace or escaped_off_suit:
            missed.setdefault(pid, {})[prior_suit] = state["turnNumber"]
        elif escaped_king_ace:
            missed.setdefault(pid, {})[groups[-2][-1]["suit"]] = state["turnNumber"]

        if last_card["rank"] != "A" and (len(cards) >= 2 or escaped_off_suit):
            favored.setdefault(pid, {})[last_card["suit"]] = state["turnNumber"]

        red_used = sum(1 for c in cards if is_red_jack(c))
        if red_used > 0:
            spent_red[pid] = spent_red.get(pid, 0) + red_used

    nxt["discardPile"] = nxt["discardPile"] + cards
    nxt["activeSuit"] = last_card["suit"]
    nxt["mustCoverKingSuit"] = None
    nxt["lastActorId"] = pid
    nxt["lastActionKind"] = "PLAY"
    nxt["seatBubble"] = {
        "playerId": pid,
        "text": f"Knocking! {cards_text}" if (declare_knocking and knocked_after) else f"Played {cards_text}",
        "eventId": ev_id,
    }
    nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} played {cards_text}")
    nxt["eventCounter"] = ev_id

    return _resolve_play(state, nxt, player, cards, effect_group, rng, declare_knocking and knocked_after)


def _resolve_play(state, nxt, player, cards, effect_group, rng, announced=False):
    """Use the same card effects for a normal play and a non-final Relay handover."""
    last_card = cards[-1]
    rank = last_card["rank"]
    cards_text = " ".join(card_label(c) for c in cards)
    ev_id = nxt["eventCounter"]
    # Universal Red Jack cancel rule
    if any(is_red_jack(c) for c in effect_group):
        last_red_idx = max(i for i, c in enumerate(effect_group) if is_red_jack(c))
        had_prior = state["pendingDrawCount"] > 0 or any(
            is_pick_up_penalty_card(c) for c in effect_group[:last_red_idx]
        )
        after_red = [c for c in effect_group[last_red_idx + 1 :] if is_pick_up_penalty_card(c)]
        if after_red:
            fresh = sum(draw_penalty(c) for c in after_red)
            nxt["pendingDrawCount"] = fresh
            nxt["lastAttackActorId"] = player["id"]
            nxt["lastPlayCount"] = len(cards)
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": f"CANCELLED & +{fresh}!" if state["pendingDrawCount"] > 0 else f"+{fresh} STACK!",
                "subtitle": f"{player['name']} played {cards_text}",
                "type": "PICK_UP_STACK",
            }
            return _advance_turn(nxt, rng)
        if had_prior:
            cancelled_amt = state["pendingDrawCount"] + sum(
                draw_penalty(c) for c in effect_group[:last_red_idx]
            )
            nxt["pendingDrawCount"] = 0
            nxt["lastAttackActorId"] = None
            nxt["lastPlayCount"] = len(cards)
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": "CANCELLED!",
                "subtitle": f"{player['name']} cancelled +{cancelled_amt} with {card_label(last_card)}",
                "type": "CANCELLED",
            }
            return _advance_turn(nxt, rng)

    # 2s and Black Jacks
    added_penalty = sum(draw_penalty(c) for c in effect_group)
    if added_penalty > 0:
        new_total = state["pendingDrawCount"] + added_penalty
        label = (
            f"+{new_total} STACK!"
            if state["pendingDrawCount"] > 0
            else (f"+{new_total} BLACK JACK!" if any(is_black_jack(c) for c in effect_group) else f"+{new_total} PICK UP!")
        )
        nxt["pendingDrawCount"] = new_total
        nxt["lastAttackActorId"] = player["id"]
        nxt["lastPlayCount"] = len(cards)
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": label,
            "subtitle": f"{player['name']} played {cards_text}",
            "type": "PICK_UP_STACK",
        }
        return _advance_turn(nxt, rng)

    # 8s (Miss a Go)
    if rank == "8":
        active_cnt = len(active_players_in_round(nxt))
        new_skips = 1 if active_cnt == 2 else len(effect_group)
        nxt["pendingSkipCount"] = new_skips
        nxt["lastAttackActorId"] = player["id"]
        nxt["lastPlayCount"] = len(cards)
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": f"MISS {new_skips} GOES!" if new_skips > 1 else "MISS A GO!",
            "subtitle": f"{player['name']} played {cards_text}",
            "type": "MISS_A_GO",
        }
        return _advance_turn(nxt, rng)

    # Queens (Reverse; in 1v1 always back to you)
    if rank == "Q":
        active_cnt = len(active_players_in_round(nxt))
        if active_cnt == 2:
            nxt["turnNumber"] += 1
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": "REVERSE — YOUR GO!",
                "subtitle": f"{player['name']} goes again!",
                "type": "REVERSE",
            }
            return nxt
        flips = len(effect_group) % 2 == 1
        if flips:
            nxt["direction"] = -nxt["direction"]
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "REVERSE!" if flips else "DOUBLE REVERSE!",
            "subtitle": f"{player['name']} played {cards_text}",
            "type": "REVERSE",
        }
        return _advance_turn(nxt)

    # Kings (Cover)
    if rank == "K":
        nxt["mustCoverKingSuit"] = last_card["suit"]
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "COVER THE KING!",
            "subtitle": f"{player['name']} must follow with {SUIT_NAMES[last_card['suit']]} {SUIT_SYMBOLS[last_card['suit']]}",
            "type": "COVER_KING",
        }
        return nxt

    # Aces (Choose Suit)
    if rank == "A":
        nxt["awaitingSuitChoice"] = True
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "ACE PLAYED!",
            "subtitle": f"{player['name']} is choosing the suit…",
            "type": "SUIT_CHANGE",
        }
        return nxt

    # Normal play
    nxt["lastPlayCount"] = len(cards)
    if announced:
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "KNOCKING!",
            "subtitle": f"{player['name']} is one turn away!",
            "type": "KNOCKING",
        }
    else:
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": cards_text,
            "subtitle": f"{player['name']} played {cards_text}",
            "type": "INFO",
        }
    return _advance_turn(nxt, rng)


def choose_ace_suit(state: dict, suit: str) -> dict:
    if not state["awaitingSuitChoice"] or state["phase"] != "PLAYING" or suit not in SUITS:
        return state
    nxt = copy.deepcopy(state)
    player = nxt["players"][nxt["currentPlayerIndex"]]
    pid = player["id"]
    ev_id = nxt["eventCounter"] + 1

    nxt["favoredSuitsByPlayer"].setdefault(pid, {})[suit] = state["turnNumber"]
    if pid in nxt["missedSuitsByPlayer"]:
        nxt["missedSuitsByPlayer"][pid].pop(suit, None)
        if not nxt["missedSuitsByPlayer"][pid]:
            nxt["missedSuitsByPlayer"].pop(pid, None)

    nxt["activeSuit"] = suit
    nxt["awaitingSuitChoice"] = False
    nxt["lastActorId"] = pid
    nxt["lastActionKind"] = "PLAY"
    nxt["seatBubble"] = {"playerId": pid, "text": f"Suit → {SUIT_SYMBOLS[suit]}", "eventId": ev_id}
    nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} chose {SUIT_NAMES[suit]} {SUIT_SYMBOLS[suit]}")
    nxt["eventCounter"] = ev_id
    nxt["lastEvent"] = {
        "id": ev_id,
        "title": f"SUIT → {SUIT_NAMES[suit].upper()} {SUIT_SYMBOLS[suit]}",
        "subtitle": f"{player['name']} changed the suit",
        "type": "SUIT_CHANGE",
    }
    return _advance_turn(nxt)


def draw_card(state: dict, rng: Optional[random.Random] = None) -> dict:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"]:
        return state
    if state["pendingSkipCount"] > 0:
        return accept_skip(state)
    rng = rng or random.Random()
    nxt = copy.deepcopy(state)
    p_idx = nxt["currentPlayerIndex"]
    player = nxt["players"][p_idx]
    pid = player["id"]
    draw_cnt = nxt["pendingDrawCount"] if nxt["pendingDrawCount"] > 0 else 1

    drawn, rem_draw, rem_disc = _draw_from_pile(nxt["drawPile"], nxt["discardPile"], draw_cnt, rng, nxt["config"])
    player["hand"][:] = player["hand"] + drawn
    if not can_win_in_one_turn(player["hand"]):
        _set_hand_field(nxt, player, "hasKnocked", False)

    if state["pendingDrawCount"] == 0:
        missed_suit = state["mustCoverKingSuit"] or state["activeSuit"]
        nxt["missedSuitsByPlayer"].setdefault(pid, {})[missed_suit] = state["turnNumber"]
        if pid in nxt["favoredSuitsByPlayer"]:
            nxt["favoredSuitsByPlayer"][pid].pop(missed_suit, None)
            if not nxt["favoredSuitsByPlayer"][pid]:
                nxt["favoredSuitsByPlayer"].pop(pid, None)

    ev_id = nxt["eventCounter"] + 1
    nxt["drawPile"] = rem_draw
    nxt["discardPile"] = rem_disc
    nxt["pendingDrawCount"] = 0
    nxt["mustCoverKingSuit"] = None
    nxt["lastActorId"] = pid
    nxt["lastActionKind"] = "DRAW"
    nxt["seatBubble"] = {
        "playerId": pid,
        "text": f"Took +{draw_cnt}" if state["pendingDrawCount"] > 0 else "Drew 1",
        "eventId": ev_id,
    }
    nxt["recentMoves"] = _append_move(
        nxt["recentMoves"],
        f"{player['name']} picked up +{draw_cnt}" if state["pendingDrawCount"] > 0 else f"{player['name']} drew 1",
    )
    nxt["eventCounter"] = ev_id
    if state["pendingDrawCount"] > 0:
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": f"PICKED UP {draw_cnt}!",
            "subtitle": f"{player['name']} took the stack",
            "type": "PICK_UP_STACK",
        }
    elif state["mustCoverKingSuit"] is not None:
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": f"NO {SUIT_NAMES[state['mustCoverKingSuit']].upper()}!",
            "subtitle": f"{player['name']} couldn't cover the King (+1)",
            "type": "COVER_KING",
        }
    else:
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "DRAW 1",
            "subtitle": f"{player['name']} picked up a card",
            "type": "INFO",
        }
    return _advance_turn(nxt)


def accept_skip(state: dict) -> dict:
    if state["phase"] != "PLAYING" or state["pendingSkipCount"] <= 0:
        return state
    nxt = copy.deepcopy(state)
    player = nxt["players"][nxt["currentPlayerIndex"]]
    ev_id = nxt["eventCounter"] + 1
    nxt["pendingSkipCount"] = max(0, nxt["pendingSkipCount"] - 1)
    nxt["lastActorId"] = player["id"]
    nxt["lastActionKind"] = "SKIP"
    nxt["seatBubble"] = {"playerId": player["id"], "text": "Missed a go!", "eventId": ev_id}
    nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} missed a go")
    nxt["eventCounter"] = ev_id
    nxt["lastEvent"] = {
        "id": ev_id,
        "title": "MISSED A GO!",
        "subtitle": f"{player['name']} was skipped",
        "type": "MISS_A_GO",
    }
    return _advance_turn(nxt)


def timeout_turn(state: dict, rng: Optional[random.Random] = None) -> dict:
    """
    Called when a player's custom turn timer expires:
    - Normal turn (or King cover): player misses their go with NO card pickup!
    - Ace suit choice: keeps the Ace's own suit and advances turn.
    - Active +2/+5 stack: player takes the stack (so nobody can dodge +5 by timing out).
    - Active Miss-a-Go (8): accepts the skip.
    """
    if state["phase"] != "PLAYING":
        return state
    if state["awaitingSuitChoice"]:
        top_suit = state["discardPile"][-1]["suit"]
        return choose_ace_suit(state, top_suit)
    if state["pendingDrawCount"] > 0:
        return draw_card(state, rng)
    if state["pendingSkipCount"] > 0:
        return accept_skip(state)

    nxt = copy.deepcopy(state)
    player = nxt["players"][nxt["currentPlayerIndex"]]
    ev_id = nxt["eventCounter"] + 1
    nxt["mustCoverKingSuit"] = None
    nxt["lastActorId"] = player["id"]
    nxt["lastActionKind"] = "SKIP"
    nxt["seatBubble"] = {"playerId": player["id"], "text": "Time's up!", "eventId": ev_id}
    nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} timed out (missed a go)")
    nxt["eventCounter"] = ev_id
    nxt["lastEvent"] = {
        "id": ev_id,
        "title": "TIME'S UP!",
        "subtitle": f"{player['name']} missed a go",
        "type": "MISS_A_GO",
    }
    return _advance_turn(nxt)


def _handle_player_emptied_hand(state, winner_idx, previous, cards, effect_group, rng):
    winner = state["players"][winner_idx]
    ev_id = state["eventCounter"] + 1
    state["eventCounter"] = ev_id
    fmt = state["config"]["matchFormat"]

    if fmt == "RELAY":
        winner["relayStatus"] = "finished"
        state["roundWinnerIds"].append(winner["id"])
        team = [p for p in state["players"] if p["teamId"] == winner["teamId"]]
        incoming = next((p for p in team if p["relayStatus"] == "waiting"), None)
        name = TEAM_NAMES[winner["teamId"]]
        if incoming is None:
            for p in team:
                p["points"] += 1
            state.update(phase="MATCH_OVER", matchWinnerId=winner["id"], matchWinnerTeamId=winner["teamId"])
            state["lastEvent"] = dict(id=ev_id, type="WIN", title=name.upper()+" WINS!",
                                      subtitle=winner["name"]+" finished the final leg")
            return state
        incoming["relayStatus"] = "active"
        message = f"{winner['name']} → {incoming['name']} · {name} · {winner['leg']}/{len(team)} finished"
        # Resolve from the new active runner's seat. An Ace leaves that runner
        # choosing the suit. A two-team Queen leaves them holding the turn.
        state["currentPlayerIndex"] = state["players"].index(incoming)
        state["lastPlayCount"] = len(cards)
        state = _resolve_play(previous, state, winner, cards, effect_group, rng)
        effect = state["lastEvent"]
        if state["awaitingSuitChoice"]:
            message += f" · {incoming['name']} chooses the suit"
        elif state["pendingDrawCount"]:
            target = state["players"][state["currentPlayerIndex"]]
            message += f" · {target['name']} faces +{state['pendingDrawCount']}"
        elif effect["type"] in ("CANCELLED", "MISS_A_GO", "REVERSE"):
            message += " · " + effect["title"]
        state["lastEvent"] = dict(id=ev_id, type="BATON", title="BATON PASSED!", subtitle=message,
                                  incomingId=incoming["id"], effect=effect["type"])
        return state

    if fmt == "QUICK_GAME":
        win_team = winner.get("teamId")
        if win_team is not None:
            mates = [p for p in state["players"] if p.get("teamId") == win_team]
            for m in mates:
                m["points"] += 1
            tname = TEAM_NAMES.get(win_team, f"Team {win_team + 1}")
            mate_names = " & ".join(m["name"] for m in mates)
            state["phase"] = "MATCH_OVER"
            state["roundWinnerIds"].append(winner["id"])
            state["matchWinnerId"] = winner["id"]
            state["matchWinnerTeamId"] = win_team
            state["lastEvent"] = {
                "id": ev_id,
                "title": f"{tname.upper()} WINS!",
                "subtitle": f"{winner['name']} went out first ({mate_names})",
                "type": "WIN",
            }
            return state

        winner["points"] += 1
        state["phase"] = "MATCH_OVER"
        state["roundWinnerIds"].append(winner["id"])
        state["matchWinnerId"] = winner["id"]
        state["lastEvent"] = {
            "id": ev_id,
            "title": f"{winner['name'].upper()} WINS!",
            "subtitle": "First to 0 cards!",
            "type": "WIN",
        }
        return state

    if fmt == "FIRST_TO_X":
        target = state["config"].get("targetPoints", 3)
        win_team = winner.get("teamId")
        if win_team is not None:
            mates = [p for p in state["players"] if p.get("teamId") == win_team]
            for m in mates:
                m["points"] += 1
            team_pts = winner["points"]
            won_match = team_pts >= target
            tname = TEAM_NAMES.get(win_team, f"Team {win_team + 1}")
            mate_names = " & ".join(m["name"] for m in mates)
            state["phase"] = "MATCH_OVER" if won_match else "ROUND_OVER"
            state["roundWinnerIds"].append(winner["id"])
            state["matchWinnerId"] = winner["id"] if won_match else None
            state["matchWinnerTeamId"] = win_team if won_match else None
            state["lastEvent"] = {
                "id": ev_id,
                "title": f"{tname.upper()} WINS THE MATCH!" if won_match else f"{tname.upper()} WINS ROUND {state['roundNumber']}!",
                "subtitle": f"{mate_names} • {team_pts} / {target} pts",
                "type": "WIN",
            }
            return state

        winner["points"] += 1
        won_match = winner["points"] >= target
        state["phase"] = "MATCH_OVER" if won_match else "ROUND_OVER"
        state["roundWinnerIds"].append(winner["id"])
        state["matchWinnerId"] = winner["id"] if won_match else None
        state["lastEvent"] = {
            "id": ev_id,
            "title": f"{winner['name'].upper()} WINS THE MATCH!" if won_match else f"{winner['name'].upper()} WINS ROUND {state['roundNumber']}!",
            "subtitle": f"{winner['points']} / {target} points",
            "type": "WIN",
        }
        return state

    # KNOCKOUT
    winner["isSafeThisRound"] = True
    state["roundWinnerIds"].append(winner["id"])
    rem_active = active_players_in_round(state)
    if len(rem_active) <= 1:
        loser = rem_active[0] if rem_active else None
        if loser:
            loser["isEliminated"] = True
            state["eliminatedThisRoundId"] = loser["id"]
        surv = surviving_players(state)
        match_over = len(surv) <= 1
        champ = surv[0] if (match_over and surv) else None
        state["phase"] = "MATCH_OVER" if match_over else "ROUND_OVER"
        state["matchWinnerId"] = champ["id"] if champ else None
        state["lastEvent"] = {
            "id": ev_id,
            "title": f"{champ['name'].upper()} IS CHAMPION!" if champ else f"{loser['name'].upper() if loser else 'PLAYER'} KNOCKED OUT!",
            "subtitle": "Last player standing!" if match_over else f"{len(surv)} players left for Round {state['roundNumber'] + 1}",
            "type": "WIN",
        }
        return state

    state["lastEvent"] = {
        "id": ev_id,
        "title": f"{winner['name'].upper()} IS SAFE!",
        "subtitle": f"{len(rem_active)} players still fighting!",
        "type": "SAFE",
    }
    return _advance_turn(state)


def _maybe_drop_mystery_power(state: dict, rng: Optional[random.Random] = None) -> dict:
    if not state["config"].get("specialPowers", False) or state["phase"] != "PLAYING":
        return state
    if state["turnNumber"] < state.get("nextPowerDropTurn", 999999):
        return state
    rng = rng or random.Random()
    eligible = [
        p for p in active_players_in_round(state)
        if not p.get("secretPower")
    ]
    if not eligible:
        state["nextPowerDropTurn"] = state["turnNumber"] + rng.randint(5, 9)
        return state
    prior = set(state.get("powerDropRecipients") or [])
    fresh = [p for p in eligible if p["id"] not in prior]
    pool = fresh if fresh else eligible
    if not fresh:
        state["powerDropRecipients"] = []
    recipient = rng.choice(pool)
    power_id = rng.choice(POWER_IDS)
    _set_hand_field(state, recipient, "secretPower", power_id)
    state.setdefault("powerDropRecipients", []).extend(
        p["id"] for p in state["players"] if p["hand"] is recipient["hand"]
    )
    state["nextPowerDropTurn"] = state["turnNumber"] + rng.randint(5, 9)
    drop_id = state["eventCounter"] + 1
    state["eventCounter"] = drop_id
    state["lastPowerDrop"] = {
        "id": drop_id,
        "playerId": recipient["id"],
        "playerName": recipient["name"],
    }
    return state


def use_special_power(
    state: dict,
    player_index: int,
    target_player_id: Optional[str] = None,
    card_id: Optional[str] = None,
    suit: Optional[str] = None,
    rng: Optional[random.Random] = None,
) -> dict:
    if state["phase"] != "PLAYING" or state["awaitingSuitChoice"]:
        return state
    if player_index != state["currentPlayerIndex"]:
        return state
    rng = rng or random.Random()
    nxt = copy.deepcopy(state)
    player = nxt["players"][player_index]
    power_id = player.get("secretPower")
    if not power_id or power_id not in SPECIAL_POWERS:
        return state

    ev_id = nxt["eventCounter"] + 1
    active_opps = [
        p for p in nxt["players"]
        if p["hand"] is not player["hand"] and not p["isEliminated"] and not p["isSafeThisRound"]
    ]
    target = next((p for p in active_opps if p["id"] == target_player_id), None)

    if power_id == "XRAY":
        _set_hand_field(nxt, player, "secretPower", None)
        nxt["xrayViewerId"] = player["id"]
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": "👁 X-Ray Vision!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} used 👁 X-Ray Vision!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "👁 X-RAY VISION!",
            "subtitle": f"{player['name']} is peeking at everyone's cards for 5s!",
            "type": "POWER_XRAY",
        }
        return nxt

    if power_id == "SHIELD":
        _set_hand_field(nxt, player, "secretPower", None)
        if nxt["pendingDrawCount"] > 0 or nxt["pendingSkipCount"] > 0:
            nxt["pendingDrawCount"] = 0
            nxt["pendingSkipCount"] = 0
            nxt["lastAttackActorId"] = None
            nxt["lastActorId"] = player["id"]
            nxt["lastActionKind"] = "POWER"
            nxt["seatBubble"] = {"playerId": player["id"], "text": "🛡 Shield Blocked!", "eventId": ev_id}
            nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} blocked with 🛡 Shield!")
            nxt["eventCounter"] = ev_id
            nxt["lastEvent"] = {
                "id": ev_id,
                "title": "🛡 SHIELD BLOCKED!",
                "subtitle": f"{player['name']} shattered the attack!",
                "type": "SHIELD_BLOCK",
            }
            return nxt
        _set_hand_field(nxt, player, "shieldActive", True)
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": "🛡 Shield Up!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} raised a 🛡 Shield!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🛡 SHIELD ACTIVE!",
            "subtitle": f"{player['name']} is protected from the next attack",
            "type": "POWER_SHIELD",
        }
        return nxt

    if power_id == "SUIT_MAGNET":
        if suit not in SUITS:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        nxt["activeSuit"] = suit
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🧲 Suit → {SUIT_SYMBOLS[suit]}", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} magnetized suit to {SUIT_NAMES[suit]}")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": f"🧲 SUIT → {SUIT_NAMES[suit].upper()} {SUIT_SYMBOLS[suit]}",
            "subtitle": f"{player['name']} used Suit Magnet!",
            "type": "SUIT_CHANGE",
        }
        return nxt

    if power_id == "DOUBLE_TURN":
        _set_hand_field(nxt, player, "secretPower", None)
        player["extraTurns"] = player.get("extraTurns", 0) + 1
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": "⚡ Double Turn!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} activated ⚡ Double Turn!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "⚡ DOUBLE TURN!",
            "subtitle": f"{player['name']} gets 2 turns in a row!",
            "type": "POWER_USED",
        }
        return nxt

    if power_id == "STACK_BOOST":
        _set_hand_field(nxt, player, "secretPower", None)
        nxt["pendingDrawCount"] = nxt["pendingDrawCount"] + 2
        nxt["lastAttackActorId"] = player["id"]
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🔥 Boost +{nxt['pendingDrawCount']}!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} used 🔥 Stack Booster (+{nxt['pendingDrawCount']})")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": f"🔥 +{nxt['pendingDrawCount']} STACK BOOST!",
            "subtitle": f"{player['name']} slapped +2 onto the stack!",
            "type": "PICK_UP_STACK",
        }
        return _advance_turn(nxt, rng)

    if power_id == "MIRROR_BOUNCE":
        if nxt["pendingDrawCount"] <= 0 and nxt["pendingSkipCount"] <= 0:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        attacker_id = nxt.get("lastAttackActorId")
        attacker_idx = next(
            (i for i, p in enumerate(nxt["players"]) if p["id"] == attacker_id and not p["isEliminated"] and not p["isSafeThisRound"] and i != player_index),
            None,
        )
        if attacker_idx is None:
            total = len(nxt["players"])
            idx = player_index
            for _ in range(total):
                idx = (idx - nxt["direction"] + total) % total
                cand = nxt["players"][idx]
                if idx != player_index and not cand["isEliminated"] and not cand["isSafeThisRound"]:
                    attacker_idx = idx
                    break
        if attacker_idx is None:
            return state
        nxt["currentPlayerIndex"] = attacker_idx
        nxt["turnNumber"] += 1
        nxt["lastAttackActorId"] = player["id"]
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        target_name = nxt["players"][attacker_idx]["name"]
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🪞 Bounced to {target_name}!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} 🪞 bounced attack back to {target_name}!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🪞 MIRROR BOUNCE!",
            "subtitle": f"{player['name']} reflected the attack right back at {target_name}!",
            "type": "MIRROR_BOUNCE",
        }
        return _maybe_drop_mystery_power(nxt, rng)

    if power_id == "CARD_SWAP":
        if not target or not target["hand"] or not player["hand"]:
            return state
        my_card_idx = next((i for i, c in enumerate(player["hand"]) if c["id"] == card_id), -1)
        if my_card_idx < 0:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        my_card = player["hand"].pop(my_card_idx)
        opp_idx = rng.randrange(len(target["hand"]))
        opp_card = target["hand"].pop(opp_idx)
        player["hand"].append(opp_card)
        target["hand"].append(my_card)
        if not can_win_in_one_turn(player["hand"]):
            _set_hand_field(nxt, player, "hasKnocked", False)
        if not can_win_in_one_turn(target["hand"]):
            _set_hand_field(nxt, target, "hasKnocked", False)
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🔄 Swapped with {target['name']}", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} 🔄 swapped a card with {target['name']}")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🔄 CARD SWAP!",
            "subtitle": f"{player['name']} swapped 1 card with {target['name']}",
            "type": "POWER_USED",
        }
        return nxt

    if power_id == "FORCED_GIFT":
        if not target or len(player["hand"]) < 2:
            return state
        my_card_idx = next((i for i, c in enumerate(player["hand"]) if c["id"] == card_id), -1)
        if my_card_idx < 0:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        gifted = player["hand"].pop(my_card_idx)
        target["hand"].append(gifted)
        if not can_win_in_one_turn(target["hand"]):
            _set_hand_field(nxt, target, "hasKnocked", False)
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🎁 Gifted to {target['name']}", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} 🎁 gifted a card to {target['name']}")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🎁 FORCED GIFT!",
            "subtitle": f"{player['name']} handed a card to {target['name']}!",
            "type": "POWER_USED",
        }
        return nxt

    if power_id == "HAND_SCRAMBLE":
        if not target or not target["hand"]:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        count = min(2, len(target["hand"]))
        rng.shuffle(target["hand"])
        returned = [target["hand"].pop() for _ in range(count)]
        nxt["drawPile"].extend(returned)
        rng.shuffle(nxt["drawPile"])
        drawn, rem_draw, rem_disc = _draw_from_pile(nxt["drawPile"], nxt["discardPile"], count, rng, nxt["config"])
        target["hand"].extend(drawn)
        nxt["drawPile"] = rem_draw
        nxt["discardPile"] = rem_disc
        if not can_win_in_one_turn(target["hand"]):
            _set_hand_field(nxt, target, "hasKnocked", False)
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": player["id"], "text": f"🌪 Scrambled {target['name']}", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} 🌪 scrambled {target['name']}'s hand!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🌪 HAND SCRAMBLE!",
            "subtitle": f"{target['name']} swapped {count} cards with the deck!",
            "type": "POWER_USED",
        }
        return nxt

    if power_id == "ICE_FREEZE":
        if not target:
            return state
        _set_hand_field(nxt, player, "secretPower", None)
        target["frozenTurns"] = target.get("frozenTurns", 0) + 1
        nxt["lastActorId"] = player["id"]
        nxt["lastActionKind"] = "POWER"
        nxt["seatBubble"] = {"playerId": target["id"], "text": "🧊 Frozen!", "eventId": ev_id}
        nxt["recentMoves"] = _append_move(nxt["recentMoves"], f"{player['name']} 🧊 froze {target['name']}!")
        nxt["eventCounter"] = ev_id
        nxt["lastEvent"] = {
            "id": ev_id,
            "title": "🧊 ICE FREEZE!",
            "subtitle": f"{target['name']} is frozen and will miss their next turn!",
            "type": "POWER_FREEZE",
        }
        return nxt

    return state


def next_player_index(state: dict) -> Optional[int]:
    """Next decision if the current action ends normally, including responses to skips."""
    if state["phase"] != "PLAYING":
        return None
    players = state["players"]
    idx = state["currentPlayerIndex"]
    cur = players[idx]
    if state["config"]["matchFormat"] == "RELAY":
        runners = {p["teamId"]: i for i,p in enumerate(players) if p["relayStatus"] == "active"}
        return runners[(cur["teamId"] + state["direction"]) % len(runners)]
    if cur.get("extraTurns", 0) and not cur["isEliminated"] and not cur["isSafeThisRound"]:
        return idx
    frozen = [p.get("frozenTurns", 0) for p in players]
    for _ in range(len(players) * 2):
        idx = (idx + state["direction"]) % len(players)
        if players[idx]["isEliminated"] or players[idx]["isSafeThisRound"]:
            continue
        if frozen[idx]:
            frozen[idx] -= 1
            continue
        return idx
    return None


def _advance_turn(state: dict, rng: Optional[random.Random] = None) -> dict:
    if state["config"]["matchFormat"] == "RELAY":
        state["currentPlayerIndex"] = next_player_index(state)
        state["turnNumber"] += 1
        return state
    if not active_players_in_round(state):
        return state
    cur = state["players"][state["currentPlayerIndex"]]
    if cur.get("extraTurns", 0) > 0 and not cur["isEliminated"] and not cur["isSafeThisRound"]:
        cur["extraTurns"] -= 1
        state["turnNumber"] += 1
        return _maybe_drop_mystery_power(state, rng)

    total = len(state["players"])
    idx = state["currentPlayerIndex"]
    for _ in range(total * 2):
        idx = (idx + state["direction"] + total) % total
        p = state["players"][idx]
        if p["isEliminated"] or p["isSafeThisRound"]:
            continue
        if p.get("frozenTurns", 0) > 0:
            p["frozenTurns"] -= 1
            ev_id = state["eventCounter"] + 1
            state["eventCounter"] = ev_id
            state["seatBubble"] = {"playerId": p["id"], "text": "🧊 Frozen! Skipped", "eventId": ev_id}
            state["recentMoves"] = _append_move(state["recentMoves"], f"{p['name']} was frozen (skipped!)")
            continue
        state["currentPlayerIndex"] = idx
        state["turnNumber"] += 1
        if p.get("shieldActive") and (state["pendingDrawCount"] > 0 or state["pendingSkipCount"] > 0):
            _set_hand_field(state, p, "shieldActive", False)
            state["pendingDrawCount"] = 0
            state["pendingSkipCount"] = 0
            state["lastAttackActorId"] = None
            ev_id = state["eventCounter"] + 1
            state["eventCounter"] = ev_id
            state["seatBubble"] = {"playerId": p["id"], "text": "🛡 Shield Blocked!", "eventId": ev_id}
            state["recentMoves"] = _append_move(state["recentMoves"], f"{p['name']}'s 🛡 Shield blocked the attack!")
            state["lastEvent"] = {
                "id": ev_id,
                "title": "🛡 SHIELD BLOCKED!",
                "subtitle": f"{p['name']}'s shield shattered the attack!",
                "type": "SHIELD_BLOCK",
            }
        return _maybe_drop_mystery_power(state, rng)
    return state

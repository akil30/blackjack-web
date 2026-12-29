from __future__ import annotations

import random
from collections import Counter, defaultdict
from typing import Dict, List, Optional, Set, Tuple

from .blackjack_engine import (
    SUITS, card_label, draw_penalty, split_into_play_groups,
    active_players_in_round, next_player_index,
    can_play_cards,
    can_win_in_one_turn,
    is_black_jack, is_two_or_jack,
    is_pick_up_penalty_card,
    is_red_jack,
)


def _fresh_suits(state: dict, suit_map: Optional[Dict[str, int]]) -> Set[str]:
    if not suit_map:
        return set()
    active_cnt = max(2, len(active_players_in_round(state)))
    fresh_win = active_cnt * 2
    return {s for s, t in suit_map.items() if 0 <= state["turnNumber"] - t <= fresh_win}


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
    if action["type"]=="SKIP" or (action["type"]=="DRAW" and len(player["hand"])<=2):lo,hi=.65,1.05
    elif len(action.get("cards",[]))>=3 or action["type"]=="USE_POWER":lo,hi=2.3,3.2
    return max(0.55, rng.uniform(lo, hi) * speed_scale), cue


def _make_play(hand: List[dict], cards: List[dict], diff: str, rng: random.Random) -> dict:
    c_ids = {c["id"] for c in cards}
    rem = [c for c in hand if c["id"] not in c_ids]
    knock_chance = {"EASY": 0.62, "MEDIUM": 0.85, "HARD": 0.99}.get(diff, 0.85)
    return {
        "type": "PLAY",
        "cards": cards,
        "declareKnocking": can_win_in_one_turn(rem) and rng.random() < knock_chance,
    }




def observe(memory, old, new):
    """Aggregate public behaviour for this match only, across rounds."""
    if not old or old is new or old["eventCounter"] == new["eventCounter"]:
        return
    actor = new.get("lastActorId")
    m = memory.setdefault(actor, Counter())
    stack = old["pendingDrawCount"]
    kind = new["lastActionKind"]
    if kind == "DRAW":
        m["absorbed" if stack else "draws"] += 1
    if kind == "PLAY" and new["pendingDrawCount"] > stack:
        m["attacks"] += 1
        if stack:
            m["returns"] += 1
        target = new["players"][new["currentPlayerIndex"]]["id"]
        m["target:" + target] += 1
    if (new.get("lastEvent") or {}).get("type") == "CANCELLED":
        m["cancels"] += 1
    if old["awaitingSuitChoice"] and not new["awaitingSuitChoice"]:
        m[new["activeSuit"]] += 1


def _group(c):
    return "attack" if is_two_or_jack(c) else c["rank"]


def _options(st, hand, easy):
    """Bounded subsets, with legal starters, alternative endings and King covers."""
    idx = st["currentPlayerIndex"]
    groups = defaultdict(list)
    for c in hand:
        groups[_group(c)].append(c)
    seen = set()
    def offer(cards):
        key = tuple(c["id"] for c in cards)
        if key not in seen and can_play_cards(st, idx, cards):
            seen.add(key)
            yield cards

    for rank, group in groups.items():
        if st["pendingSkipCount"] and rank != "8": continue
        if st["pendingDrawCount"] and rank != "attack": continue
        starters = {(c["suit"],c["rank"]):c for c in group}.values()
        for first in starters:
            if not can_play_cards(st, idx, [first]): continue
            others = [c for c in group if c != first]
            others.sort(key=lambda c: (is_red_jack(c),is_black_jack(c)))
            yield from offer([first])
            for n in range(1,len(others)+1):
                if easy and n<len(others): continue
                yield from offer([first]+others[:n])
            if rank == "attack" and not easy:
                for last in others:
                    yield from offer([first,last])

            endings = {(c["suit"],c["rank"]):c for c in others}.values()
            for last in endings:
                yield from offer([first]+[c for c in others if c!=last]+[last])
            if rank != "K" or easy: continue
            for last in [first]+list(endings):
                prefix = [first] if last == first else [first]+[c for c in others if c!=last]+[last]
                for k,cover in groups.items():
                    if k == "K": continue
                    for start in cover:
                        if start["suit"]!=last["suit"] and k!="A": continue
                        yield from offer(prefix+[start])
                        rest = [c for c in cover if c!=start]
                        rest.sort(key=lambda c: not is_red_jack(c))
                        yield from offer(prefix+[start]+rest)


def _ally(a,b):
    return a["id"]==b["id"] or (a.get("teamId") is not None and a["teamId"]==b["teamId"])


def _route(st):
    # Follow the engine's public turn order, including frozen seats and extra turns.
    temp = dict(st, players=[dict(p) for p in st["players"]])
    out = []
    for _ in range(1+len(st["players"])):
        i = temp["currentPlayerIndex"]
        j = next_player_index(temp)
        if j is None: break
        if i==j:
            temp["players"][i]["extraTurns"]=max(0,temp["players"][i].get("extraTurns",0)-1)
        elif st["config"]["matchFormat"]!="RELAY":
            while True:
                i=(i+st["direction"])%len(temp["players"])
                if i==j:break
                p=temp["players"][i]
                if p.get("frozenTurns"):p["frozenTurns"]-=1
        temp["currentPlayerIndex"]=j
        out.append(st["players"][j])
    return out or [st["players"][st["currentPlayerIndex"]]]


def choose_ai_action(state, rng=None, memory=None, report=None, difficulty=None):
    rng = rng or random.Random()
    diff = difficulty or state["config"].get("aiDifficulty","MEDIUM")
    hard, easy = diff=="HARD", diff=="EASY"
    i = state["currentPlayerIndex"]
    me = state["players"][i]
    hand = me["hand"]
    route = _route(state)
    nxt = route[0]
    active = active_players_in_round(state)
    enemies = [p for p in active if not _ally(me,p)]
    friend = _ally(me,nxt)
    threat = not friend and nxt["hasKnocked"]
    close = not friend and len(nxt["hand"])<=2
    behind = bool(enemies and len(hand)>=max(9,min(len(p["hand"]) for p in enemies)+6))
    stack = state["pendingDrawCount"]
    skipping = state["pendingSkipCount"]
    habits = (memory or {}).get(nxt["id"],Counter()) if hard else Counter()
    misses = _fresh_suits(state,state["missedSuitsByPlayer"].get(nxt["id"])) if not easy else set()
    fav = _fresh_suits(state,state["favoredSuitsByPlayer"].get(nxt["id"])) if not easy else set()
    # Only an active X-Ray entitles the bot to this information.
    if state.get("xrayViewerId")==me["id"] and not friend:
        visible={c["suit"] for c in nxt["hand"]}
        misses=set(SUITS)-visible
        fav=visible
    def suit_value(s):
        benefit = (34 if s in misses else 0)-(19 if s in fav else 0)-min(22,habits[s]*7)
        return -benefit if friend else benefit

    def done(action, label, reason, alternatives=(), flags=()):
        if report is not None:
            report.update(turn=state["turnNumber"],name=me["name"],choice=label,why=reason,
                          options=list(alternatives)[:2],flags=list(flags))
        return action

    if state["awaitingSuitChoice"]:
        suit = max(SUITS,key=lambda s:sum(c["suit"]==s for c in hand)*30+suit_value(s)+rng.random())
        return done(dict(type="CHOOSE_SUIT",suit=suit),suit.title(),"Weighed suit coverage and the next player's recent choices.")

    moves = list(_options(state,hand,easy and not me["hasKnocked"]))
    for cards in moves:
        if len(cards)==len(hand) and cards[-1]["rank"]!="K" and me["hasKnocked"]:
            return done(_make_play(hand,cards,diff,rng)," ".join(map(card_label,cards)),"Finish immediately with a legal combination.",flags=["finish"])

    # Only count the current discard and our own cards. A recycle naturally resets the count.
    public = state["discardPile"]
    recalled = [c for c in public[:-1] if rng.random()<(.975 if hard else .50 if not easy else 0)]
    known = hand+recalled+public[-1:]
    decks = 2 if len(state["players"])>=7 else 1
    unseen = max(1,52*decks-len(known))
    counters = max(0,8*decks-sum(is_two_or_jack(c) for c in known))
    reds = max(0,2*decks-sum(is_red_jack(c) for c in known))
    unplayed_eights = max(0,4*decks-sum(c["rank"]=="8" for c in known))
    exposed = sum(len(p["hand"]) for p in enemies)/(2 if state["config"].get("sharedHands") else 1)
    risk = min(1,1-(1-counters/unseen)**exposed + min(.22,habits["returns"]*.07+habits["target:"+me["id"]]*.04))
    # Estimate a return from each direction without looking at the other hands.
    if hard and not friend:
        risk=min(1,risk+.025*min(4,habits["attacks"]+habits["absorbed"]))
    power = _choose_ai_power_action(state,i,diff,rng)
    if power:
        pid = me["secretPower"]
        return done(power,pid.replace("_"," ").title(),POWER_WHY[pid])

    if not moves:
        if skipping:return done({"type":"SKIP"},"Miss a go","No 8 available.")
        return done({"type":"DRAW"},"Pick up","No legal card to play.")
    if easy and rng.random()<.78:
        choice = rng.choice([m for m in moves if len(m)==1] or moves)
        return done(_make_play(hand,choice,diff,rng)," ".join(map(card_label,choice)),"Chose a simple legal play.")

    guards = sum(is_two_or_jack(c) for c in hand)
    sets = defaultdict(set)
    for c in hand:sets[_group(c)].add(c["suit"])
    ranked=[]
    for cards in moves:
        ids = {c["id"] for c in cards}
        rem = [c for c in hand if c["id"] not in ids]
        group = split_into_play_groups(cards)[-1]
        rank = group[-1]["rank"]
        end = cards[-1]["suit"]
        can_finish = can_win_in_one_turn(rem)
        left = sum(is_two_or_jack(c) for c in rem)
        reasons=[]
        flags=[]
        score = len(cards)*(20 if behind else 10)
        def add(value,reason):
            nonlocal score
            score+=value
            reasons.append((value,reason))
        if not rem and rank!="K":add(-600,"Going out before knocking incurs a penalty.")
        if can_finish:
            add(158,"Set up a hand that can finish in one move.")
            if hard:
                # Count distinct entry suits for the last group. A King must
                # connect to the cover and the final Ace must match.
                kings=[c for c in rem if c["rank"]=="K"]
                starts={c["suit"] for c in kings or rem}
                if kings:
                    covers={c["suit"] for c in rem if c["rank"]!="K"}
                    starts={k["suit"] for k in kings if k["suit"] in covers or any(
                        last!=k and last["suit"] in covers for last in kings)}
                score+=26*(len(starts)-1)
                if len(starts)>=3:
                    reasons.append((164,f"Keep a finish available through {len(starts)} suits."))
                if end in starts or rank=="A":score+=17
                if rank=="8" and len(group)==len(active)-1 and end in starts:
                    add(52,"Aim to regain the turn with a matching finish.")
            if rem[0]["rank"]=="A" and all(c["suit"]!=end for c in rem):score-=53
        if rank=="K":add(-175,"A King needs a cover.")
        if cards[0]["rank"]=="K" and rank!="K":add(30,"Cover the King in the same play.")
        if len(rem)==1 and rem[0]["rank"]=="K":score-=125
        remain_suits = {c["suit"] for c in rem}
        score+=len(remain_suits)*5+sum(c["suit"]==end for c in rem)*8
        score-=len({_group(c) for c in rem})*8
        if not behind and not can_finish:
            for key,suits in sets.items():
                if key not in ("attack","K","8") and len(suits)>=3:
                    kept = len({c["suit"] for c in rem if _group(c)==key})
                    if kept==len(suits):add(47 if kept==3 else 68,f"Keep the {key}s playable across {kept} suits.")
        if suit_value(end)>0:add(suit_value(end),"Use recent suit choices and missed suits to steer the next turn.")
        else:score+=suit_value(end)
        if rank=="A":
            score-=24
            reasons.append((6,"Change suit to set up the remaining hand."))
        if hard and not can_finish and 1<len(rem)<=10 and rank!="K":
            # Compare continuations if the suit holds or an opponent changes it.
            # Use the real matching rules and only the bot's remaining hand.
            future=dict(state,players=list(state["players"]),pendingDrawCount=0,
                        pendingSkipCount=0,discardPile=[cards[-1]],mustCoverKingSuit=None)
            future["players"][i]=dict(me,hand=rem)
            future["activeSuit"]=end
            next_groups={_group(c) for c in rem if can_play_cards(future,i,[c])}
            if next_groups and len({_group(c) for c in rem})==2:
                add(14,"Leave two groups and a follow-up if the suit holds.")
            elif not next_groups and rank not in ("A","2","J"):
                score-=15
            elif len(next_groups)>1:
                score+=6
            if len({c["suit"] for c in rem})>=3:score+=5
        if rank=="Q":
            if len(active)==2 and len(group)>1 and hard:score-=45*(len(group)-1)
            rev = next_player_index(dict(state,direction=-state["direction"])) if len(active)>2 and len(group)%2 else None
            if len(active)==2 or rev is not None:
                dest = state["players"][rev] if rev is not None else me
                if threat and not dest["hasKnocked"]:add(175,"Reverse away from a knocking opponent.")
                elif _ally(me,dest):add(42,"Return control to our side.")
                elif dest["hasKnocked"]:score-=140
        if rank=="8":
            skips = 1 if len(active)==2 else len(group)
            dest = route[skips%len(route)]
            passed = route[:skips]
            score-=len(group)*(30 if len(active)==2 else 14)
            if len(active)==2 and len(group)>1:score-=190
            if _ally(me,dest):
                chance=(1-unplayed_eights/unseen)**min(unseen,sum(len(p["hand"]) for p in passed))
                add(51+20*chance if len(active)>2 else 13,"Bring the turn back to our side unless someone counters.")
            elif not any(_ally(me,x) for x in passed):
                reasons.append((5,"Pass the skip to the next player."))
            if any(_ally(me,x) for x in passed):score-=80
            if any(x["hasKnocked"] and not _ally(me,x) for x in passed):
                add(185,"Skip a knocking opponent if the 8s stand.")
            elif dest["hasKnocked"] and not _ally(me,dest):score-=120
            if not skipping and not threat and not close and len(active)==2:score-=28
        if is_two_or_jack(group[-1]):
            red = [n for n,c in enumerate(group) if is_red_jack(c)]
            attack = sum(draw_penalty(c) for c in group[(red[-1]+1 if red else 0):])
            if red:
                score-=len(red)*44
                if stack:add(35+min(115,stack*8),"Cancel the incoming pickup with a red Jack.")
                if red[-1]>0:score-=60
            if attack:
                if friend:score-=180
                if threat:add(165,"Put pressure on the next player before they can finish.")
                elif close:score+=28
                if behind:add(20+attack*4,"Take a bigger risk to close the gap.")
                if not reds and hard:add(attack*5,"No unseen red Jacks left in the estimated count.")
                if stack:score+=12
                if not behind and not threat:score-=attack*3+min(16,len(nxt["hand"]))*1.3
                if hard and attack==2 and left and any(is_red_jack(c) for c in rem):
                    add(19+min(16,habits["cancels"]*6+habits["returns"]*5),"Test a small stack while keeping a red Jack.")
                if not left and counters:
                    score-=(35+75*risk)*(0.4 if behind or threat or can_finish else 1)
                    flags.append("exposed")
            if left:
                add(26,"Keep a pickup defence in reserve.")
                flags.append("reserve")
                if left>1 and not behind and not threat:score+=12
                if habits["absorbed"]>=2 and not behind:score+=4
            if len(group)>1 and not behind:score-=15*(len(group)-1)
        if guards and guards==left and not behind:score+=15
        if hard and not threat and not behind and not can_finish:
            # Use an isolated ordinary card before breaking flexible sets.
            if len(cards)==1 and rank not in ("J","2","8","Q","A","K") and len(sets[rank])==1:
                add(12,"Clear an isolated card and keep combinations intact.")
        if rank=="8" and len(group)==1 and sum(c["rank"]=="8" for c in hand)>1:
            add(16,"Spend one 8 and save the rest for another turn.")
        if cards[0]["rank"]=="K" and rank!="K":flags.append("cover")
        if len(cards)>1 and len(group)==len(cards) and rank not in ("8","2","J"):
            reasons.append((8,f"Shed {len(cards)} matching cards and leave {end.lower()} active."))
        if any(c["suit"]==end for c in rem):
            reasons.append((7,f"Keep another {end.lower()} play available."))
        if guards and guards==left:
            reasons.append((9,"Shed a card without spending a pickup defence."))
        if can_finish and any(c["suit"]==end for c in rem):
            score+=20
            reasons.append((159,f"Set up a finish on {end.lower()} if the suit holds."))
        if not rem and rank!="K":why="Attempt a finish without having knocked."
        elif reasons:why=max(reasons)[1]
        else:why=f"Reduce the hand to {len(rem)} and leave {end.lower()} active."
        ranked.append((score+rng.uniform(-4 if hard else -19,4 if hard else 19),cards,why,flags))
    ranked.sort(key=lambda x:x[0],reverse=True)
    score,cards,why,flags = ranked[0]
    if not threat and not close and not behind and not me["hasKnocked"] and not skipping and not state["mustCoverKingSuit"]:
        if stack and stack<=2 and guards and (score<30 or (score<70 and any(is_red_jack(c) for c in hand) and not any(c["rank"]=="2" for c in hand))) and len(hand)>=4 and rng.random()<(.50 if hard else .15):
            return done({"type":"DRAW"},"Take +2","Keep a defence for a larger stack.",flags=["tactical"])
        if not stack and hard and len(hand)>=5 and state["activeSuit"] in misses and score<25 and rng.random()<.09:
            return done({"type":"DRAW"},"Draw one","Keep a difficult suit active and disguise a playable card.",flags=["tactical"])
    alternatives=[dict(choice=" ".join(map(card_label,c)),why=w) for _,c,w,_ in ranked[1:3]]
    return done(_make_play(hand,cards,diff,rng)," ".join(map(card_label,cards)),why,alternatives,flags)


POWER_WHY = {
    "SHIELD":"Protect against a penalty or shield a short hand.",
    "MIRROR_BOUNCE":"Return the penalty to its sender.",
    "STACK_BOOST":"Increase the stack without spending a defensive card.",
    "ICE_FREEZE":"Delay the most immediate threat.",
    "HAND_SCRAMBLE":"Disrupt a short hand before it can finish.",
    "CARD_SWAP":"Trade a less useful card with a rival.",
    "FORCED_GIFT":"Shed a card and lengthen a rival's hand.",
    "DOUBLE_TURN":"Create a second opportunity to play.",
    "SUIT_MAGNET":"Bring a useful suit into play.",
    "XRAY":"Check a rival's suits before choosing a route."
}


def _choose_ai_power_action(st,i,diff,rng):
    me=st["players"][i]
    power=me.get("secretPower")
    if not power or st["mustCoverKingSuit"]:return
    opp=[p for p in active_players_in_round(st) if not _ally(me,p)]
    if not opp:return
    hand=me["hand"]
    nxt=st["players"][next_player_index(st)]
    target=min(opp,key=lambda p:(not p["hasKnocked"],len(p["hand"]),p!=nxt))
    urgent=target["hasKnocked"] or len(target["hand"])<=3
    use={"type":"USE_POWER"}
    stack=st["pendingDrawCount"]
    if stack or st["pendingSkipCount"]:
        if power=="MIRROR_BOUNCE" and not any(p["id"]==st.get("lastAttackActorId") and _ally(me,p) for p in st["players"]):return use
        if power=="SHIELD" and (stack>=5 or not any(is_two_or_jack(c) if stack else c["rank"]=="8" for c in hand)):return use
        if power=="STACK_BOOST" and stack and not _ally(me,nxt):return use
        return
    legal=any(can_play_cards(st,i,[c]) for c in hand)
    if power=="SHIELD" and (urgent or len(hand)<=4) and not me.get("shieldActive"):return use
    if power=="DOUBLE_TURN" and legal and (urgent or len(hand)<=5 or not _ally(me,nxt)):return use
    if power=="STACK_BOOST" and not _ally(me,nxt) and (not legal or nxt["hasKnocked"]):return use
    if power=="XRAY" and (urgent or len(hand)>=4):return use
    if power=="SUIT_MAGNET" and hand:
        suit=Counter(c["suit"] for c in hand).most_common(1)[0][0]
        if suit!=st["activeSuit"] and (not legal or len(hand)<=4):return dict(use,suit=suit)
    if power in ("ICE_FREEZE","HAND_SCRAMBLE") and urgent and not target.get("frozenTurns"):
        return dict(use,targetPlayerId=target["id"])
    if power in ("CARD_SWAP","FORCED_GIFT") and len(hand)>=2 and not me["hasKnocked"]:
        if power=="CARD_SWAP" and legal and not urgent:return
        counts=Counter(_group(c) for c in hand)
        pick=min(hand,key=lambda c:(c["rank"] in ("J","2","8","A"),counts[_group(c)],c["suit"]==st["activeSuit"]))
        if pick["rank"] not in ("2","J","8","A") or not legal:
            return dict(use,targetPlayerId=target["id"],cardId=pick["id"])


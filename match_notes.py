"""Server-side match notes. Public scenes never contain the private alternatives."""
from engine.blackjack_engine import (can_play_cards,can_win_in_one_turn,is_two_or_jack,
    active_players_in_round,SUITS,RANKS,card_label)


def first(cards,chosen):
    return [chosen]+[c for c in cards if c is not chosen]


def finish_order(st,i):
    """Try distinct starters, including king covers. No factorial permutations."""
    hand=st["players"][i]["hand"]
    if not can_win_in_one_turn(hand):
        return []
    kings=[c for c in hand if c["rank"]=="K"]
    other=[c for c in hand if c["rank"]!="K"]
    if not kings:
        return next((first(hand,c) for c in hand if can_play_cards(st,i,first(hand,c))),[])
    for start in kings:
        for end in kings:
            if len(kings)>1 and start is end:
                continue
            group=[start]+[k for k in kings if k is not start and k is not end]
            if len(kings)>1:
                group.append(end)
            for cover in other:
                cards=group+first(other,cover)
                if can_play_cards(st,i,cards):
                    return cards
    return []


def decisive(st,p):
    fmt=st["config"]["matchFormat"]
    if fmt=="RELAY":
        return not any(q.get("relayStatus")=="waiting" and q["teamId"]==p["teamId"] for q in st["players"])
    if fmt=="KNOCKOUT":
        return sum(not q["isEliminated"] for q in st["players"])==2
    if fmt=="FIRST_TO_X":
        return p["points"]+1>=st["config"].get("targetPoints",3)
    return True


def under_top(st,i):
    """How many standard rank/suit combinations would allow the hand to finish?"""
    if not can_win_in_one_turn(st["players"][i]["hand"]):
        return 0
    probe=dict(st,currentPlayerIndex=i,pendingDrawCount=0,pendingSkipCount=0,
               awaitingSuitChoice=False,mustCoverKingSuit=None,phase="PLAYING")
    return sum(bool(finish_order(dict(probe,activeSuit=s,discardPile=[dict(rank=r,suit=s)]),i))
               for s in SUITS for r in RANKS)


def label(cards):
    return " ".join(card_label(c) for c in cards)


def review(rec,old,new,i,played,action,event,timeout):
    p=old["players"][i]
    if (old["currentPlayerIndex"]!=i or old["awaitingSuitChoice"] or p["isAi"] or
        action not in ("PLAY","SKIP","DRAW","POWER") or p["isEliminated"] or p["isSafeThisRound"]):
        return
    pid=p["id"]
    m=rec.metrics[pid]
    hand=p["hand"]
    after=new["players"][i]["hand"]
    available=finish_order(old,i)
    match_point=bool(available and decisive(old,p))
    if match_point:
        m["chances"]=1
    if not after:
        return
    suggestion=[]
    reason=""
    if available:
        suggestion=available
        if match_point:
            m["missedFinishes"]+=1
        reason=("You could have "+("" if p["hasKnocked"] else "knocked and ")+
                ("won the match." if match_point else "emptied your hand."))
        score=1000 if match_point else 500
    elif action=="POWER" or len(hand)>24:
        return
    else:
        # Only suggest verified legal plays. Compare cards left, never infer hidden cards.
        best=len(played)
        for c in hand:
            group=[x for x in hand if x["rank"]==c["rank"] or (is_two_or_jack(c) and is_two_or_jack(x))]
            for option in (first(group,c),[c]):
                if best<len(option)<len(hand) and can_play_cards(old,i,option):
                    suggestion=option
                    best=len(option)
        if not suggestion:
            return
        score=best-len(played)
        reason="This legal play leaves fewer cards. The stronger tactical choice depends on what happens next."
    if rec.reviews.get(pid,{}).get("score",-1)>=score:
        return
    alternative=[c for c in hand if c not in suggestion]
    probe=dict(old,players=list(old["players"]))
    probe["players"][i]=dict(p,hand=alternative)
    actual="Timed out" if timeout else ("Forgot to knock" if event=="KNOCKING_PENALTY" else
           "Wrong card" if event=="WRONG_CARD_PENALTY" else label(played) or action.title())
    rec.reviews[pid]=dict(score=score,turn=old["turnNumber"],round=old["roundNumber"],
        hand=label(hand),top=card_label(old["discardPile"][-1]),suit=old["activeSuit"],
        actual=actual,alternative=label(suggestion),reason=reason,left=len(after),instead=len(alternative),
        reach=under_top(new,i),otherReach=under_top(probe,i) if alternative else None)


def photo_finish(old,new):
    winner=new["matchWinnerId"]
    idx=next(i for i,p in enumerate(old["players"]) if p["id"]==winner)
    rows=[]
    people=old["players"]
    # Evaluate an ordinary continuation on the final suit, in seating order.
    for offset in range(1,len(people)):
        i=(idx+old["direction"]*offset)%len(people)
        p=people[i]
        same=p.get("teamId") is not None and p["teamId"]==people[idx]["teamId"]
        if p["isEliminated"] or p["isSafeThisRound"] or (same and old["config"].get("sharedHands")):
            continue
        status=p.get("relayStatus","active")
        eligible=status=="active" and not p.get("frozenTurns")
        probe=dict(old,discardPile=new["discardPile"],activeSuit=new["activeSuit"],currentPlayerIndex=i,
                   pendingDrawCount=0,pendingSkipCount=0,mustCoverKingSuit=None)
        can=eligible and bool(finish_order(probe,i))
        rows.append(dict(name=p["name"],left=len(p["hand"]),status=status if not eligible and status!="active"
             else "Frozen" if not eligible else "Can finish" if can and p["hasKnocked"] else
             "Knock, then finish" if can else "Cannot finish",eligible=eligible,can=can))
    return rows


def reel(events):
    selected=[]
    for pos,e in enumerate(events):
        kind=e["event"]
        weight=0
        title=""
        if e.get("final"):
            weight,title=1000,"Winning play"
        elif kind=="CANCELLED":
            weight,title=70+e["priorStack"],"Blocked +"+str(e["priorStack"])
        elif e["action"]=="DRAW" and e["priorStack"] and kind=="PICK_UP_STACK":
            weight,title=40+e["priorStack"],"Picked up "+str(e["gain"])
        elif e["stack"] and kind=="PICK_UP_STACK":
            weight,title=45+e["stack"],"Built a +"+str(e["stack"])+" stack"
        elif kind in ("BATON","KNOCKING_PENALTY","WIN","REVERSE","COVER_KING"):
            weight,title={"BATON":(70,"Passed the baton"),"KNOCKING_PENALTY":(72,"Forgot to knock"),
                "WIN":(65,"Round finish"),"REVERSE":(31,"Reversed play"),"COVER_KING":(25,"King played")}[kind]
        elif e.get("knock"):
            weight,title=48,"Knocked"
        elif e.get("chosen"):
            weight,title=40,"Chose "+e["suit"].lower()
        elif e["cards"]:
            weight,title=10*len(e["cards"]),str(len(e["cards"]))+" cards played" if len(e["cards"])>1 else "Played a card"
        if title:
            selected.append((weight,pos,dict(e,title=title)))
    picks=[]
    for weight,pos,ev in sorted(selected,reverse=True):
        if len(picks)>=6:break
        if any(x["title"]==ev["title"] for _,x in picks) and len(selected)>6:continue
        picks.append((pos,ev))
    return [e for _,e in sorted(picks)]


def dna(t):
    games=t.get("matches",0)
    def rate(n,d,neutral=50):
        return min(100,max(0,round(100*n/d))) if d else neutral
    turns=t.get("turns",0)
    attack=rate(t.get("inflicted",0),turns)
    saved=t.get("saved",0)
    defence=rate(saved,saved+t.get("received",0))
    efficiency=rate(t.get("played",0),turns*1.5)
    speed=rate(12000*turns-t.get("turnMs",0),11000*turns)
    chances=t.get("chances",0)
    finish=rate(chances-t.get("chokes",0),chances)
    resilience=rate(t.get("comebacks",0),t.get("setbacks",0))
    values=[attack,defence,efficiency,speed,finish,resilience]
    titles=["The Menace","The Fortress","The Mastermind","Speed Demon","Clinical Finisher","Comeback King"]
    return dict(games=games,values=values,title=titles[values.index(max(values))] if games>=10 else "Analysing your style")


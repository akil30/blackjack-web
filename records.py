"""Persist public moves and result snapshots only. Hands and deck order stay private."""
import asyncio
import logging
import time
from collections import Counter
import accounts
import match_notes as notes

pending=set()

async def persist(room, record):
    for delay in (0,2,5,15,40):
        await asyncio.sleep(delay)
        try:
            await asyncio.to_thread(accounts.save_match,record)
            return
        except Exception as exc:
            logging.warning("Match %s save retry (%s)",record[0],type(exc).__name__)
    logging.error("Match %s could not be saved",record[0])
    for ws in list(room.sockets.values()):
        try:
            await ws.send_json(dict(type="error",message="Match history unavailable. Result could not be saved."))
        except Exception:
            pass

class Recorder:
    def __init__(self):
        self.id=accounts.uid()
        self.started=accounts.now()
        self.metrics={}
        self.events=[]
        self.done=False
        self.reviews={}

    def update(self,room,old,new,timeout=False):
        if self.done:
            return
        people=new["players"]
        for p in people:
            m=self.metrics.setdefault(p["id"],Counter())
            m["peakHand"]=max(m["peakHand"],len(p["hand"]))
        actor=new.get("lastActorId")
        if old and actor in self.metrics and new["eventCounter"]>old["eventCounter"]:
            m=self.metrics[actor]
            action=new["lastActionKind"]
            event=(new.get("lastEvent") or {}).get("type")
            idx=next(i for i,p in enumerate(people) if p["id"]==actor)
            before=old["players"][idx]
            delta=len(people[idx]["hand"])-len(before["hand"])
            cards=new["discardPile"][len(old["discardPile"]):] if action=="PLAY" else []
            ms=int(max(0,time.time()*1000-room.turn_started_ms))
            if actor==old["players"][old["currentPlayerIndex"]]["id"] and action in ("PLAY","DRAW","SKIP") and not old["awaitingSuitChoice"]:
                m["turns"]+=1
                m["turnMs"]+=ms
            if timeout:
                m["timeouts"]+=1
            if cards:
                m["played"]+=len(cards)
                m["peakCombo"]=max(m["peakCombo"],len(cards))
                for c in cards:
                    m["rank"+c["rank"]]+=1
                    if c["rank"]=="J":
                        m["redJacks" if c["suit"] in ("HEARTS","DIAMONDS") else "blackJacks"]+=1
                if new["pendingDrawCount"]:
                    m["peakStack"]=max(m["peakStack"],new["pendingDrawCount"])
                    m["stacked"]+=int(old["pendingDrawCount"]>0)
            if action=="DRAW" and delta>0:
                m["pickedUp"]+=delta
                m["peakPickup"]=max(m["peakPickup"],delta)
                if old["pendingDrawCount"] and event=="PICK_UP_STACK":
                    m["received"]+=delta
                    sender=old.get("lastAttackActorId")
                    if sender in self.metrics:
                        self.metrics[sender]["inflicted"]+=delta
            if (new.get("lastEvent") or {}).get("effect",event)=="CANCELLED":
                m["blocks"]+=1
                m["saved"]+=old["pendingDrawCount"]
            if old["awaitingSuitChoice"] and not new["awaitingSuitChoice"]:
                m["chose"+new["activeSuit"]]+=1
            if event=="KNOCKING_PENALTY":m["forgot"]+=1
            if event=="WRONG_CARD_PENALTY":m["mistakes"]+=1
            if action=="SKIP":m["skips"]+=1
            if event=="BATON":m["batons"]+=1
            notes.review(self,old,new,idx,cards,action,event,timeout)
            self.events.append(dict(name=before["name"],turn=old["turnNumber"],priorStack=old["pendingDrawCount"],
                gain=max(0,delta),final=new["phase"]=="MATCH_OVER",
                knock=not before["hasKnocked"] and people[idx]["hasKnocked"],
                chosen=old["awaitingSuitChoice"] and not new["awaitingSuitChoice"],
                prior=old["discardPile"][-1] if old["discardPile"] else None,round=new["roundNumber"],seat=idx,action=action,event=event,
                cards=[[c["rank"],c["suit"]] for c in cards],ms=ms,timeout=timeout,
                suit=new["activeSuit"],hand=len(people[idx]["hand"]),stack=new["pendingDrawCount"]))
        if new["phase"]!="MATCH_OVER":
            return
        self.done=True
        team=new.get("matchWinnerTeamId")
        winner=next((p["name"] for p in people if p["id"]==new["matchWinnerId"]),"Winner")
        title=winner if team is None else "Team "+["Blue","Red","Green","Yellow","Purple","Orange"][team]
        roster=[dict(name=p["name"],team=p.get("teamId"),bot=p["isAi"],leg=p.get("leg")) for p in people]
        if new.get("scene") and old:
            new["scene"].update(signer=winner,title=title,photo=notes.photo_finish(old,new),
                                reel=notes.reel(self.events))
        results=[]
        for p in people:
            pid=p["id"]
            if p["isAi"]:continue
            won=p["teamId"]==team if team is not None else pid==new["matchWinnerId"]
            m=self.metrics[pid]
            if pid==new["matchWinnerId"]:
                m["peakFinish"]=len((new.get("scene") or {}).get("cards",[]))
                m["peakComeback"]=m["peakHand"]
            m["chokes"]=int(bool(m["chances"] and not won and m["missedFinishes"]))
            m["setbacks"]=int(m["peakHand"]>=10)
            m["comebacks"]=int(won and m["setbacks"])
            if accounts.READY and pid in room.accounts:
                results.append((room.accounts[pid],won,p.get("teamId"),dict(m,_review=self.reviews.get(pid))))
        if results:
            mode=new["config"]["matchFormat"]
            if new["config"].get("sharedHands"):mode+=" · Shared"
            record=(self.id,self.started,accounts.now(),mode,title,new.get("scene"),self.events,roster,results)
            task=asyncio.create_task(persist(room,record))
            pending.add(task)
            task.add_done_callback(pending.discard)


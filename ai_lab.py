"""AI exhibition matches have their own table, recorder and session scoreboard."""
import asyncio
import logging
import random
from collections import Counter
from engine import blackjack_engine as game
from engine.ai_player import choose_ai_action, compute_thinking_time, observe

LEVELS = ("EASY","MEDIUM","HARD")
SPEEDS = (.5,1,2,5,10)


def seats(n):
    return [dict(id=f"cpu{i}",name=f"Bot {i+1}",isAi=True,connected=True) for i in range(n)]


def apply(st, action, rng):
    kind = action["type"]
    if kind=="PLAY":
        new=game.play_cards(st,action["cards"],action["declareKnocking"],rng)
    elif kind=="USE_POWER":
        new=game.use_special_power(st,st["currentPlayerIndex"],action.get("targetPlayerId"),
                                   action.get("cardId"),action.get("suit"),rng)
    elif kind=="CHOOSE_SUIT":
        new=game.choose_ace_suit(st,action["suit"])
    elif kind=="SKIP":
        new=game.accept_skip(st)
    else:
        new=game.draw_card(st,rng)
    if new is st:raise ValueError("AI chose an illegal move")
    if st.get("xrayViewerId"):new["xrayViewerId"]=None
    return new


def simulate(count=100, seed=10, size=3, mode="QUICK_GAME", shared=False, powers=False):
    """Offline benchmark. Rotate difficulties through seats and record observed outcomes."""
    totals=Counter()
    wins=Counter()
    entries=Counter()
    for n in range(count):
        rng=random.Random(seed+n)
        cfg=dict(matchFormat=mode,sharedHands=shared,teamMode=shared or mode=="RELAY",
                 targetPoints=3,teamSize=2,specialPowers=powers,gameSpeed="NORMAL")
        st=game.start_new_match(seats(size),cfg,rng)
        levels=[LEVELS[(i+n)%3] for i in range(size)]
        entries.update(levels)
        memory={}
        tactical=Counter()
        for step in range(3500):
            if st["phase"]=="MATCH_OVER":
                for i,p in enumerate(st["players"]):
                    if (p["teamId"]==st["matchWinnerTeamId"] if st["matchWinnerTeamId"] is not None else p["id"]==st["matchWinnerId"]):
                        wins[levels[i]]+=1
                if any(tactical[p["id"]] and (p["id"]==st["matchWinnerId"] or (p["teamId"] is not None and p["teamId"]==st.get("matchWinnerTeamId"))) for p in st["players"]):
                    totals["winners with tactical draws"]+=1
                totals["completed"]+=1
                break
            if st["phase"]=="ROUND_OVER":
                st=game.start_next_round(st,rng)
                continue
            i=st["currentPlayerIndex"]
            note={}
            action=choose_ai_action(st,rng,memory,note,levels[i])
            new=apply(st,action,rng)
            observe(memory,st,new)
            totals["decisions"]+=1
            totals.update(note["flags"])
            actor=st["players"][i]
            if "tactical" in note["flags"]:tactical[actor["id"]]+=1
            if "exposed" in note["flags"] and any(game.is_two_or_jack(c) and game.can_play_cards(st,i,[c]) for c in actor["hand"]) and sum(game.is_two_or_jack(c) for c in actor["hand"])>=2:
                totals["attacks with a smaller option"]+=1
            if actor["hasKnocked"] and "finish" not in note["flags"] and game.can_win_in_one_turn(actor["hand"]):
                # Independently check legal orderings for small finishing hands.
                if len(actor["hand"])<=5:
                    from itertools import permutations
                    if any(option[-1]["rank"]!="K" and game.can_play_cards(st,i,list(option)) for option in permutations(actor["hand"])):
                        totals["missed legal finishes (up to five cards)"]+=1
            if action["type"]=="DRAW":totals["cards drawn"]+=max(1,st["pendingDrawCount"])
            if st["pendingDrawCount"] and action["type"]=="PLAY":totals["counterplays"]+=1
            if new["lastEvent"]["type"]=="KNOCKING_PENALTY":totals["missed knocks"]+=1
            st=new
        else:totals["stalled"]+=1
    return dict(results=dict(totals),wins=dict(wins),entries=dict(entries),
                winPercent={k:round(100*wins[k]/v,1) for k,v in entries.items()},
                averageDecisions=round(totals["decisions"]/max(count,1),1))


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--count",type=int,default=100)
    parser.add_argument("--size",type=int,default=3)
    parser.add_argument("--mode",default="QUICK_GAME")
    parser.add_argument("--shared",action="store_true")
    parser.add_argument("--powers",action="store_true")
    print(simulate(**vars(parser.parse_args())))


class Exhibition:
    def __init__(self,room,count,cfg):
        self.room=room
        self.table=type(room)(room.code,"@lab","AI Arena")
        self.table.seats=seats(count)
        self.table.config=cfg
        self.table.tv=room.tv
        self.table.voice=room.voice
        self.speed=1
        self.reveal=self.thinking=self.auto=self.paused=False
        self.task=None
        self.error=""
        self.rng=random.Random()
        self.deal()

    def deal(self,following=False):
        t=self.table
        if following:
            t.game_state=game.start_next_round(t.game_state,self.rng)
        else:
            t._reset_match_metrics()
            t.game_state=game.start_new_match(t.seats,t.config,self.rng)
            self.count=0
        self.action=self.note=self.last=None
        t.record_turn_metrics(None,t.game_state)
        self.wait=4.5

    def cancel(self):
        if self.task and self.task!=asyncio.current_task():self.task.cancel()
        self.task=None

    def view(self,host=True):
        t=self.table
        st=t.game_state
        show=self.reveal
        note=self.note if not self.paused and self.note else self.last
        if not show and self.last:
            note=dict(self.last,options=[],why="Hands hidden. Only the last public play is shown.")
        elif not show:note=None
        people=[]
        for p in st["players"]:
            info={k:p.get(k) for k in ("name","teamId","relayStatus","points","isEliminated","hasKnocked","isSafeThisRound")}
            info["count"]=len(p["hand"])
            if show:info["cards"]=[game.card_label(c) for c in p["hand"]]
            people.append(info)
        return dict(phase=st["phase"],round=st["roundNumber"],turn=st["turnNumber"],current=st["currentPlayerIndex"],
                    mode=st["config"]["matchFormat"],difficulty=t.config["aiDifficulty"],
                    pile=game.card_label(st["discardPile"][-1]),suit=st["activeSuit"],players=people,
                    stack=st["pendingDrawCount"],skip=st["pendingSkipCount"],direction=st["direction"],
                    event=st["lastEvent"]["title"],speed=self.speed,paused=self.paused,auto=self.auto,
                    reveal=self.reveal,thinking=self.thinking,finished=t.tv_matches,wins=t.leaderboard,error=self.error,
                    note=note if self.thinking else None,
                    preview=bool(self.note and not self.paused),history=t.decisions if host and st["phase"]=="MATCH_OVER" else None)

    async def push(self):
        data=self.view()
        history=data.pop("history")
        for pid,ws in list(self.room.sockets.items()):
            try:
                await ws.send_json(dict(type="exhibition",lab=data,history=history if pid==self.room.host_id else None))
            except (RuntimeError,OSError):pass

    def plan(self):
        t=self.table
        self.note={}
        self.action=choose_ai_action(t.game_state,self.rng,t.memory,self.note)
        self.wait=compute_thinking_time(t.game_state,self.action,self.rng)[0]
        if self.thinking:self.wait=max(self.wait,2.5)

    def advance(self):
        t=self.table
        old=t.game_state
        if old["phase"]!="PLAYING":
            self.deal(old["phase"]=="ROUND_OVER")
            return
        if self.count>=3500:raise RuntimeError("Decision limit reached")
        if not self.action:self.plan()
        t.game_state=apply(old,self.action,self.rng)
        self.last=self.note
        self.last["round"]=old["roundNumber"]
        t.decisions.append(self.last)
        self.action=self.note=None
        self.count+=1
        t.record_turn_metrics(old,t.game_state)
        self.wait={"MATCH_OVER":12,"ROUND_OVER":3}.get(t.game_state["phase"],.55)
        if t.game_state["phase"]=="MATCH_OVER" and not self.auto:self.paused=True

    async def run(self):
        try:
            while self.room.lab is self:
                await self.push()
                if self.paused:return
                if not self.room.sockets:
                    self.room.lab=None
                    return
                await asyncio.sleep(max(.08,self.wait/self.speed))
                if self.room.lab is not self or self.paused:return
                if self.action is None and self.table.game_state["phase"]=="PLAYING":self.plan()
                else:self.advance()
        except asyncio.CancelledError:pass
        except Exception:
            logging.exception("AI Arena paused")
            self.paused=True
            self.error="Simulation stopped. Restart or close the table."
            await self.push()

    def schedule(self):
        self.cancel()
        self.task=asyncio.create_task(self.run())


async def command(room,pid,msg,broadcast):
    if pid!=room.host_id or room.game_state or room.arcade.countdown:return
    op=msg.get("op")
    lab=room.lab
    value=msg.get("value")
    if op=="start" and not lab:
        if room.arcade.tables:
            await room.sockets[pid].send_json(dict(type="error",message="Close the lobby games before starting AI Arena."))
            return
        mode=room.config["matchFormat"]
        style=msg.get("style","solo")
        if style not in ("solo","teams","shared","four","relay4","split4"):return
        team=(mode=="RELAY" or style!="solo") and mode!="KNOCKOUT"
        if type(value)!=int or not 2<=value<=8 or (team and value not in (4,6,8)):return
        cfg=dict(room.config,teamMode=team,teamSize=4 if style in ("four","relay4","split4") and value==8 else 2,
                 sharedHands=team and style in ("shared","four"),suggestions=False,turnTimerSeconds=0)
        room.tv.update(pulse=None,effects=[],effect=None)
        room.lab=lab=Exhibition(room,value,cfg)
        await broadcast(room)
    elif not lab:return
    elif op=="stop":
        lab.cancel()
        room.lab=None
        room.voice.silence()
        room.tv.update(pulse=None)
        await broadcast(room)
        return
    elif op=="restart":
        lab.paused=False
        lab.error=""
        lab.deal()
    elif op=="step":
        lab.paused=True
        if not lab.error:
            try:lab.advance()
            except (ValueError, RuntimeError):
                lab.error="Simulation stopped. Restart or close the table."
    elif op=="speed" and type(value) in (float,int) and value in SPEEDS:lab.speed=value
    elif op in ("paused","auto","thinking","reveal") and type(value)==bool:
        setattr(lab,op,value)
        if op=="auto" and value and lab.table.game_state["phase"]=="MATCH_OVER":lab.paused=False
    else:return
    lab.schedule()


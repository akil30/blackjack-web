"""Authoritative lobby games. Only public information and the viewer's own decisions leave the room."""
import asyncio
import logging
import math
import random
import secrets
import time
from collections import deque
import accounts
from engine.blackjack_engine import can_play_cards

rng = random.SystemRandom()
def now():
    return int(time.time()*1000)

def deck():
    return rng.sample(range(52),52)

def total(cards):
    n=sum(11 if c%13==12 else min(10,c%13+2) for c in cards)
    for c in cards:
        if c%13==12 and n>21:
            n-=10
    return n

def dart(x,y):
    radius=math.hypot(x,y)
    sector=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5][round(math.atan2(x,-y)*10/math.pi)%20]
    if radius>108: return 0,0
    if radius<=10: return 0,50 if radius<=4 else 25
    return sector,sector*(2 if radius>=101 else 3 if 62<=radius<=69 else 1)

def move_options(top,hand):
    def card(c):
        return dict(id=str(c),rank="23456789TJQKA"[c%13].replace("T","10"),
                    suit=["SPADES","HEARTS","CLUBS","DIAMONDS"][c//13])
    pile=card(top)
    cards=list(map(card,hand))
    state=dict(players=[dict(hand=cards,isEliminated=False,isSafeThisRound=False)],
        phase="PLAYING",currentPlayerIndex=0,awaitingSuitChoice=False,discardPile=[pile],
        pendingDrawCount=4 if top==0 else 0,pendingSkipCount=0,mustCoverKingSuit=None,activeSuit=pile["suit"])
    out=[[]]
    for seq in out:
        for j in range(len(cards)):
            if j not in seq and can_play_cards(state,0,[cards[k] for k in seq+[j]]):
                out.append(seq+[j])
    return out

# IDs 0..13 and 14 (Party Shuffle) already have saved records.
RHYTHM, LIGHTS, TRICKS, BANK, SWITCH, MAID = range(15,21)
GAMES = [*range(14),*range(15,21)]
SPECIAL = 52

def bank_value(c):
    return [2,3,4,5,6,7,8,9,10,15,20,0,25][c%13]

def paired(hand,c):
    match=next((v for v in hand if c!=SPECIAL and v!=SPECIAL and v%13==c%13),None)
    if match is None:
        hand.append(c)
        return False
    hand.remove(match)
    return True

class ExtraGames:
    def extra_init(self):
        self.round=1
        if self.g==RHYTHM:
            n=16 if self.series else 32
            beats=[1650]
            for i in range(1,n):
                beats.append(beats[-1]+650-310*i//n)
            self.hits={i:set() for i in self.people}
            self.last_hit=self.zeros()
            self.set('beat',beats[-1]+750,beats=beats,combo=self.zeros(),grades={},style=self.fmt)
        elif self.g==LIGHTS:
            self.held={}
            self.penalized=set()
            self.light(True)
        elif self.g==TRICKS:
            self.lives=dict.fromkeys(self.people,1 if self.series else 3)
            self.instruction()
        elif self.g==BANK:
            self.bank_round()
        elif self.g==SWITCH:
            self.swap_round()
        elif self.g==MAID:
            cards=[c for c in range(52) if c%13!=10]+[SPECIAL]
            rng.shuffle(cards)
            self.hands={p:[] for p in self.people}
            self.path=[]
            self.safe=[]
            self.moves=self.zeros()
            for j,c in enumerate(cards):
                p=self.people[j%len(self.people)]
                paired(self.hands[p],c)
                if c==SPECIAL:self.path.append(p)
            self.maid_turn(self.people[0])

    def extra_view(self,d,p):
        if self.phase in ('pick','transfer') and p in self.people:
            d['hand']=self.hands[p][:]
            if self.phase=='transfer' and p==self.s['turn']:
                d['drawn']=self.drawn
                d['match']=self.match
        if self.phase in ('switch','swapped') and p in self.active:
            d['hand']=[self.one[p]]
        if self.g==MAID and self.phase in ('finished','between','journey'):
            d['journey']=self.path[:]
            d['safe']=self.safe[:]
            d['pairs']=self.moves.copy()

    def light(self,green):
        self.penalized=set()
        self.set('light',rng.randint(1050,2450) if green else rng.randint(750,1950),
            green=green,held=self.held,goal=4300 if self.series else 8300,
            sudden=self.fmt==1,caught=[])

    def check_race(self):
        if self.phase!='light':return False
        clock=now()
        if self.s['green']:
            finished=[(start+self.s['goal']-self.scores[i],i) for i,start in self.held.items()
                      if start+self.s['goal']-self.scores[i]<=min(clock,self.end)]
            if finished:
                first=min(finished)[0]
                for i,start in self.held.items():
                    self.scores[i]+=max(0,first-start)
                self.race_end()
                return True
        elif clock-self.start>=290 and self.held:
            for i in list(self.held):self.catch(i)
            if len(self.active)<=1:self.race_end()
            return True
        return False

    def catch(self,p):
        self.held.pop(p,None)
        if p in self.penalized:return
        self.penalized.add(p)
        self.s['caught'].append(p)
        self.scores[p]=max(0,self.scores[p]-1550)
        if self.fmt==1:
            self.active.remove(p)
            self.scores[p]=-1000+self.round

    def race_end(self):
        if len(self.active)==1:self.scores[self.active[0]]=self.s['goal']
        self.held.clear()
        self.finish(not self.active)

    def instruction(self):
        steps=['tap','ignore','double','hold','release','triple','combo']
        cue=rng.choice(steps[:min(7,2+self.round)])
        self.events={p:[] for p in self.active}
        self.set('trick',max(1550,2900-self.round*110),cue=cue,lives=self.lives,
                 reverse=self.round>4 and rng.random()<.32,colour=rng.randrange(2))

    def bank_round(self):
        self.deck=deck()
        self.set('bank',22500,risk=self.zeros(),cards={},banked=[],bust=[],kings=4,
                 limit=2 if self.series else 5)
        self.secret={}
        self.last_draw=self.zeros()

    def swap_round(self):
        self.one=dict(zip(self.active,deck()))
        self.swap_order=self.active[:]
        self.log=[]
        self.swap_next()

    def swap_next(self):
        p=self.swap_order.pop(0)
        forbidden=self.log[-1][0] if len(self.active)>2 and self.log and self.log[-1][1]==p else None
        self.set('switch',10000,turn=p,blocked=forbidden,log=self.log)

    def exchange(self,p,target):
        if p!=target:self.one[p],self.one[target]=self.one[target],self.one[p]
        self.log.append([p,target])
        self.set('swapped',950,turn=p,target=target,log=self.log)

    def swap_reveal(self):
        before=self.one.copy()
        low=min(c%13 for c in before.values())
        tied=[p for p,c in before.items() if c%13==low]
        redraw={}
        if len(tied)>1:
            redraw=dict(zip(tied,rng.sample(range(13),len(tied))))
            loser=min(tied,key=redraw.get)
        else:loser=tied[0]
        self.active.remove(loser)
        self.scores[loser]=self.round
        self.active=self.active[1:]+self.active[:1]
        if len(self.active)==1:self.scores[self.active[0]]=self.round+1
        self.set('swapReveal',3700,cards=before,tie=redraw,loser=loser,log=self.log)

    def maid_turn(self,first):
        for p in self.people:
            if not self.hands[p] and p not in self.safe:
                self.safe.append(p)
                self.scores[p]=1
        self.active=[i for i in self.people if self.hands[i]]
        if len(self.active)==1:
            self.best=self.moves.copy()
            self.set('journey',min(13500,4700+600*len(self.path)))
            return
        k=self.people.index(first)
        p=next(i for i in self.people[k:]+self.people[:k] if i in self.active)
        giver=self.active[self.active.index(p)-1]
        self.set('pick',14000,turn=p,giver=giver,hover=-1,bluff=-1,
                 counts={i:len(h) for i,h in self.hands.items()},layout=0)

    def take(self,j):
        p,q=self.s['turn'],self.s['giver']
        self.drawn=self.hands[q].pop(j)
        if self.drawn==SPECIAL:self.path.append(p)
        self.match=next((c for c in self.hands[p] if c!=SPECIAL and self.drawn!=SPECIAL and c%13==self.drawn%13),None)
        match=paired(self.hands[p],self.drawn)
        if match:self.moves[p]+=1
        self.set('transfer',1150,turn=p,giver=q,pair=match,slot=j,
                 counts={i:len(h) for i,h in self.hands.items()})

    def extra_act(self,p,v,latency):
        if p not in self.active:return False
        s=self.s
        clock=now()
        elapsed=clock-self.start
        if self.phase=='beat':
            if v!=1 or clock-self.last_hit[p]<130:return False
            self.last_hit[p]=clock
            diff,j=min((abs(elapsed-latency-time),j) for j,time in enumerate(s['beats']))
            if diff>158 or j in self.hits[p]:
                s['combo'][p]=0
                s['grades'][p]='Miss'
            else:
                if j-1 not in self.hits[p]:s['combo'][p]=0
                self.hits[p].add(j)
                s['combo'][p]+=1
                base,grade=(100,'Perfect') if diff<=54 else (75,'Great') if diff<=106 else (50,'Good')
                self.scores[p]+=base*min(4,1+(s['combo'][p]-1)//5)
                s['grades'][p]=grade
        elif self.phase=='light':
            if self.check_race() and (self.phase!='light' or p not in self.active):return True
            if v=='hold' and p not in self.held:
                if s['green']:self.held[p]=clock
                else:
                    self.catch(p)
                    if len(self.active)<=1:self.race_end()
            elif v=='up' and p in self.held:
                if s['green']:self.scores[p]+=clock-self.held[p]
                del self.held[p]
            else:return False
        elif self.phase=='trick':
            seq=self.events[p]
            if len(seq)>=12 or v!=('up' if len(seq)%2 else 'hold'):return False
            seq.append(elapsed)
        elif self.phase=='bank':
            if p in self.secret or clock-self.last_draw[p]<180:return False
            self.last_draw[p]=clock
            if v=='bank':
                self.scores[p]+=s['risk'][p]
                self.record(p,s['risk'][p])
                s['banked'].append(p)
                self.secret[p]=True
            elif v=='draw':
                if not self.deck:
                    self.deck=deck()
                    s['kings']=4
                c=self.deck.pop()
                s['cards'][p]=c
                if c%13==11:
                    s['risk'][p]=0
                    s['kings']-=1
                    s['bust'].append(p)
                    self.secret[p]=True
                else:s['risk'][p]+=bank_value(c)
            else:return False
            if len(self.secret)==len(self.people):self.bank_end()
        elif self.phase=='switch':
            if p!=s['turn'] or v not in self.active or v==s['blocked']:return False
            self.exchange(p,v)
        elif self.phase=='pick':
            if not isinstance(v,list) or len(v)!=3:return False
            action,a,b=v
            if type(a)!=int or type(b)!=int:return False
            hand=self.hands[p]
            offered=self.hands[s['giver']]
            if p==s['turn'] and action in ('pick','hover') and b==s['layout'] and -1<=a<len(offered):
                if action=='hover':s['hover']=a
                elif a>=0:self.take(a)
                else:return False
            elif p==s['giver'] and action=='bluff' and 0<=a<5:s['bluff']=a
            elif action=='shuffle' or action=='move' and 0<=a<len(hand) and 0<=b<len(hand):
                if action=='shuffle':rng.shuffle(hand)
                else:hand.insert(b,hand.pop(a))
                if p==s['giver']:
                    s['layout']+=1
                    s['hover']=-1
            else:return False
        else:return False
        return True

    def bank_end(self):
        self.set('bankEnd',2400,**self.s)

    def extra_advance(self):
        p=self.phase
        if p=='beat':
            self.best=self.scores.copy()
            self.finish(not any(self.scores.values()))
        elif p=='light':
            self.check_race()
            if self.phase!='light':return
            if self.s['green']:
                for i,t in self.held.items():self.scores[i]+=max(0,self.end-t)
            self.round+=1
            if self.round>50:self.race_end()
            else:self.light(not self.s['green'])
        elif p=='trick':
            caught=[]
            for i in self.active:
                seq=self.events[i]
                ok={'tap':len(seq)==2,'double':len(seq)==4,'triple':len(seq)==6,'ignore':not seq,
                    'hold':len(seq)==1 and seq[0]<self.end-self.start-400,
                    'release':len(seq)==2 and seq[1]-seq[0]>=400,
                    'combo':len(seq)==5 and seq[-1]<self.end-self.start-320}
                if ok[self.s['cue']]:self.scores[i]+=1
                else:
                    caught.append(i)
                    self.lives[i]-=1
            self.active=[i for i in self.active if self.lives[i]]
            self.set('caught',1450,caught=caught,lives=self.lives,cue=self.s['cue'])
        elif p=='caught':
            if len(self.active)<=1 or self.round>=18:
                self.best=self.scores.copy()
                for i in self.active:self.scores[i]+=20
                self.finish(not self.active and not any(self.scores.values()))
            else:
                self.round+=1
                self.instruction()
        elif p=='bank':self.bank_end()
        elif p=='bankEnd':
            if self.round==self.s['limit']:self.finish(not any(self.scores.values()))
            else:
                self.round+=1
                self.bank_round()
        elif p=='switch':self.exchange(self.s['turn'],self.s['turn'])
        elif p=='swapped':
            if self.swap_order:self.swap_next()
            else:self.swap_reveal()
        elif p=='swapReveal':
            if len(self.active)==1:self.finish()
            else:
                self.round+=1
                self.swap_round()
        elif p=='pick':self.take(rng.randrange(len(self.hands[self.s['giver']])))
        elif p=='transfer':
            self.round+=1
            self.maid_turn(self.people[(self.people.index(self.s['turn'])+1)%len(self.people)])
        elif p=='journey':self.finish()


    def bots_tick(self):
        if self.phase in ('intro','finished','journey'):return False
        elapsed=now()-self.start
        if self.bot_rev!=self.rev:
            self.bot_rev=self.rev
            self.bot_times={p:rng.randint(90,240) if self.phase=="light" and not self.s["green"] else rng.randint(480,960) for p in self.bots}
        changed=False
        for p in self.bots:
            if self.rev!=self.bot_rev:break
            if p not in self.active or elapsed<self.bot_times[p]:continue
            self.bot_times[p]=1000000
            s=self.s
            if self.phase=='pick':
                if p==s['turn']:
                    j=rng.randrange(len(self.hands[s['giver']]))
                    if elapsed<1200:
                        self.bot_times[p]=1450
                        self.extra_act(p,['hover',j,s['layout']],0)
                    else:self.take(s['hover'] if s['hover']>=0 else j)
                    changed=True
                elif p==s['giver'] and rng.random()<.45:
                    s['bluff']=rng.randrange(5)
                    changed=True
            elif self.phase=='beat':
                j=next((i for i,t in enumerate(s['beats']) if t>elapsed+165),None)
                if j!=None:self.bot_times[p]=s['beats'][j]+rng.randint(-118,118)
                if elapsed>=1500 and rng.random()<.92:changed=self.extra_act(p,1,0) or changed
            elif self.phase=='light':
                if s['green']:changed=self.extra_act(p,'hold',0) or changed
                elif p in self.held and rng.random()<.9:
                    self.held.pop(p)
                    changed=True
            elif self.phase=='trick':
                if rng.random()>.2+self.round*.028:
                    self.events[p]={'tap':[200,325],'double':[200,300,450,580],'ignore':[],
                        'triple':[200,300,400,500,600,700],'hold':[300],
                        'release':[250,800],'combo':[200,300,400,500,650]}[s['cue']]
                else:self.events[p]=[150,250] if s['cue']=='ignore' else []
            elif self.phase=='bank':
                self.bot_times[p]=elapsed+rng.randint(800,1500)
                if p not in self.secret:
                    changed=self.extra_act(p,'bank' if s['risk'][p]>=rng.randrange(16,62) else 'draw',0) or changed
            elif self.phase=='switch' and p==s['turn']:
                options=[i for i in self.active if i!=p and i!=s['blocked']]
                target=rng.choice(options) if options and self.one[p]%13<7 else p
                self.exchange(p,target)
                changed=True
        return changed



class Game(ExtraGames):
    def __init__(self,hub,owner,index,mode,target=None):
        self.idle=now()
        self.private=None
        self.bots=[]
        self.bot_rev=-1
        self.hub=hub
        self.key=secrets.token_hex(6)
        self.people=[owner]
        self.target=target
        self.index=index
        self.mode=mode
        self.wait=[]
        self.votes=set()
        self.rev=secrets.randbelow(1000000000)
        self.series=[]
        self.g=index
        self.points={}
        self.s={}
        self.scores={}
        self.secret={}
        self.round=0
        self.set('waiting',300000)

    def set(self,phase,ms=0,**data):
        self.rev+=1
        self.phase=phase
        self.start=now()
        self.end=self.start+ms if ms else 0
        self.s=data

    def summary(self):
        return dict(key=self.key,index=self.index,g=self.g,mode=self.mode,people=self.people[:],
                    phase=self.phase,target=self.target,wait=self.wait[:],scores=self.scores.copy())

    def view(self,p):
        d=self.summary()
        if self.private:d['practice']=self.roster
        if self.g>=15:self.extra_view(d,p)
        d.update(rev=self.rev,start=self.start,end=self.end,round=self.round,points=self.points,
                 series=len(self.series),step=self.step+1 if self.series else 0,
                 ready=list(self.votes),data=self.s,active=getattr(self,'active',[]))
        if self.phase=='fuse':
            d['end']=0
        if self.phase in ('waitGreen','light'):
            d['end']=0
        if p in self.people:
            d['choice']=self.secret.get(p)
            if self.g==4 and self.phase=='play':
                d['hand']=self.hands[p]
        return d

    def zeros(self):
        return dict.fromkeys(self.people,0)

    def begin(self):
        self.idle=now()
        self.target=None
        self.votes.clear()
        self.points=self.zeros()
        self.step=0
        self.series=rng.sample(GAMES,[3,5,10,14,20][self.mode]) if self.index==14 else []
        self.new_game()

    def new_game(self):
        self.g=self.series[self.step] if self.series else self.index
        self.fmt=0 if self.series else self.mode
        self.scores=self.zeros()
        self.best={}
        self.round=0
        self.active=self.people[:]
        self.secret={}
        self.set('intro',2300)

    def init(self):
        if self.g>=15:return self.extra_init()
        g=self.g
        self.streak=self.zeros()
        self.turn=0
        self.deck=deck()
        self.top=self.deck.pop()
        self.lives=dict.fromkeys(self.people,1 if self.series else 3)
        self.duel=self.zeros()
        self.passes=[]
        if g==3:
            n=[6,10,12][self.fmt]
            pairs=rng.sample(range(13),n)
            self.board=pairs+[v+13 for v in pairs]
            rng.shuffle(self.board)
            self.grid=[None]*(2*n)
        if g==4:
            self.deck+=deck()
            self.hands={i:[self.deck.pop(),self.deck.pop()] for i in self.people}
        if g==12:
            self.pool=self.deck[:6]
            self.seq=[rng.choice(self.pool) for _ in range(2)]
        if g==13:
            self.visits=0
            self.shots=[]
            self.before=0
            if self.fmt==2:self.scores=dict.fromkeys(self.people,-999)
        self.next()

    def next(self):
        self.secret={}
        self.round+=1
        g=self.g
        quick=bool(self.series)
        if g==0:
            prev=self.top
            self.top=(prev+rng.randrange(1,4)*13)%52 if rng.random()<.32 else rng.randrange(52)
            self.set('play',max(950,1850-self.round*28),cards=[prev,self.top],goal=2 if quick else 5)
        elif g==1:
            self.set('play',5000,cards=[self.top],streak=self.streak,limit=5 if quick else 15)
        elif g==2:
            self.set('fuse',rng.randint(3600,6300 if quick else 9500),owner=rng.choice(self.active),prior=None)
        elif g==3:
            self.set('play',18000,grid=self.grid,turn=self.people[self.turn],opened=[])
        elif g==4:
            self.set('play',27000,stood=[])
        elif g==5:
            self.set('play',4000,goal=2 if quick else 5)
        elif g in (6,8):
            self.set('waitGreen',rng.randint(2000,3700 if quick else 7000),duel=self.duel)
        elif g==7:
            k=self.round-1
            self.ace=rng.randrange(3)
            swaps=[rng.sample(range(3),2) for _ in range([3,5,7,10,12][k])]
            speed=[680,540,425,320,245][k]
            self.set('shuffle',1600+speed*len(swaps),pos=self.ace,swaps=swaps,speed=speed)
            for a,b in swaps:
                if self.ace==a:self.ace=b
                elif self.ace==b:self.ace=a
        elif g in (9,10):
            self.set('play',16000 if g==9 else 10400,hide=[0,2,3,4,5][self.round-1] if g==10 else 0)
        elif g==11:
            top,hand,hint=rng.choice([(18,[13,39,12,44,24,16],"A rival is knocking with one card left."),
                (0,[26,9,22,13,31,42],"You face a +4 stack. Add to it, cancel it or draw."),
                (34,[27,14,38,47,35,1],"Clubs are active. A rival has just knocked.")])
            self.set('play',25000,top=top,hand=hand,hint=hint,options=move_options(top,hand))
        elif g==12:
            self.seq.append(rng.choice(self.pool))
            self.set('sequence',800*len(self.seq)+500,seq=self.seq,lives=self.lives)
        elif g==13:
            self.set('play',20000,turn=self.people[self.turn],shots=self.shots,visit=self.visits+1)

    def record(self,p,v):
        self.best[p]=max(self.best.get(p,v),v)

    def act(self,p,v,latency=0):
        if self.g>=15:return self.extra_act(p,v,latency)
        if p not in self.active or p in self.secret:return False
        g=self.g
        s=self.s
        elapsed=now()-self.start
        if self.phase=='fuse':
            if p!=s['owner'] or elapsed<500 or v==p or v not in self.active:return False
            if len(self.active)>2 and s['prior']==v:return False
            self.passes=(self.passes+[[p,v]])[-5:]
            self.set('fuse',max(1,self.end-now()),owner=v,prior=p)
            return True
        if self.phase in ('waitGreen','green'):
            self.secret[p]=-1 if self.phase=='waitGreen' else max(0,elapsed-latency)
            if self.phase=='green' and len(self.secret)==len(self.active):self.resolve()
            return True
        if self.phase=='vote':
            if v==p or v not in self.people or v not in s['answers']:return False
            self.secret[p]=v
            if len(self.secret)==len(self.people):self.resolve()
            return True
        if self.phase!='play':return False
        if g in (0,1,3,4,5,7,9,10) and type(v)!=int:return False
        if g==0:
            a,b=s['cards']
            if a%13!=b%13:
                self.scores[p]-=1
                s['note']='False snap'
            elif not s.get('winner'):
                s['winner']=p
                self.scores[p]+=1
                self.record(p,-elapsed)
            self.secret[p]=elapsed
            return True
        if g in (1,7):
            if v not in range(3):return False
            self.secret[p]=v
        elif g==3:
            if s['turn']!=p or v not in range(len(self.grid)) or self.grid[v] is not None:return False
            self.grid[v]=self.board[v]
            s['opened'].append(v)
            if len(s['opened'])==2:
                self.set('pair',910,**s)
            else:self.rev+=1
            return True
        elif g==4:
            if v and total(self.hands[p])<21:
                self.hands[p].append(self.deck.pop())
                if total(self.hands[p])<21:return True
            s['stood'].append(p)
            self.secret[p]=1
        elif g==5:self.secret[p]=1
        elif g in (9,10):self.secret[p]=elapsed-latency-10000
        elif g==11:
            if not isinstance(v,list) or len(v)!=2 or not isinstance(v[0],list) or len(v[0])>6:return False
            if any(type(x)!=int for x in v[0]) or v[0] not in s['options'] or type(v[1])!=int:return False
            if any(s['hand'][j]%13==12 for j in v[0]) and v[1] not in range(4):return False
            self.secret[p]=v
        elif g==12:
            if not isinstance(v,list) or len(v)!=len(self.seq) or any(type(c)!=int or c not in self.pool for c in v):return False
            self.secret[p]=v==self.seq
        elif g==13:
            if s['turn']!=p or not isinstance(v,list) or len(v)!=2:return False
            if any(type(x) not in (float,int) or not -400<=x<=400 for x in v):return False
            self.throw(p,*v)
            return True
        else:return False
        if len(self.secret)==len(self.active):self.resolve()
        return True

    def throw(self,p,x,y):
        n,val=dart(x,y)
        self.shots.append([x,y])
        f=self.fmt
        bust=False
        if f==2:self.scores[p]=max(self.scores[p],-round(math.hypot(x,y),2))
        elif f==3:self.scores[p]+=int(n==self.scores[p]+1)
        elif f==1 and self.scores[p]+val>301:
            self.scores[p]=self.before
            bust=True
        else:self.scores[p]+=val
        if f==0:self.record(p,self.scores[p]-self.before)
        done=(f==1 and self.scores[p]==301) or (f==3 and self.scores[p]==20)
        self.set('dart',1200,turn=p,shots=self.shots,visit=self.visits+1,
                 note='Bust' if bust else 'Bullseye!' if val==50 else str(val)+' points',done=done)
        if len(self.shots)==3 or bust:
            self.turn=(self.turn+1)%len(self.people)
            self.shots=[]
            self.before=self.scores[self.people[self.turn]]
            if self.turn==0:
                self.visits+=1
                if f==2 or f==0 and self.visits>=(1 if self.series else 3):self.s['done']=True

    def advance(self):
        phase=self.phase
        if phase=='intro':self.init()
        elif phase=='between':
            self.step+=1
            self.new_game()
        elif self.g>=15:self.extra_advance()
        elif phase in ('reveal','dart'):
            if self.s.get('done'):self.finish(self.s.get('none',False))
            else:self.next()
        elif phase=='waitGreen':
            self.set('green',2000,duel=self.duel)
        elif phase=='shuffle':
            self.set('play',7500)
        elif phase=='sequence':
            self.set('play',max(9000,len(self.seq)*1800),pool=self.pool,length=len(self.seq),lives=self.lives)
        else:self.resolve()

    def resolve(self):
        g=self.g
        a=self.secret
        s=self.s
        P=self.people
        results={}
        cards=[]
        note='Round complete'
        done=none=False
        quick=bool(self.series)
        ms=2400
        if g==0:
            if not s.get('winner') and not s.get('note'):return self.next()
            cards=s['cards']
            note='Snap!' if s.get('winner') else 'False snap'
            results={i:str(t)+' ms' for i,t in a.items()}
            done=max(self.scores.values())>=s['goal']
            ms=1100
        elif g==1:
            old=self.top
            self.top=self.deck.pop()
            right=(self.top%13>old%13)-(self.top%13<old%13)+1
            note=['Lower','Equal','Higher'][right]
            cards=[old,self.top]
            for i in P:
                self.streak[i]=self.streak[i]+1 if a.get(i)==right else 0
                self.scores[i]=max(self.streak[i],self.scores[i])
                self.record(i,self.scores[i])
                results[i]=['Lower','Equal','Higher','Missed'][a.get(i,3)]+' · '+str(self.streak[i])
            done=self.round>=s['limit']
        elif g==2:
            out=s['owner']
            self.active.remove(out)
            self.scores[out]=self.round
            done=len(self.active)==1
            if done:self.scores[self.active[0]]=self.round+1
            results[out]='Eliminated'
            note='Boom!'
        elif g==3:
            opened=s['opened']
            if len(opened)==2 and self.board[opened[0]]%13==self.board[opened[1]]%13:
                self.scores[s['turn']]+=1
                for j in opened:self.grid[j]=-1
            else:
                for j in opened:self.grid[j]=None
                self.turn=(self.turn+1)%len(P)
            if -1 in self.grid and all(v==-1 for v in self.grid):
                self.best=self.scores.copy()
                return self.finish()
            return self.next()
        elif g==4:
            for i,h in self.hands.items():
                t=total(h)
                self.scores[i]=t if t<=21 else -1
                if t<=21:self.record(i,t)
                results[i]='Bust' if t>21 else str(t)
            done=True
            none=max(self.scores.values())<0
            note='Showdown'
            ms=4500
        elif g==5:
            hand=dict(zip(self.active,deck()))
            high=max(c%13 for c in hand.values())
            self.active=[i for i,c in hand.items() if c%13==high]
            if len(self.active)==1:
                self.scores[self.active[0]]+=1
                results[self.active[0]]='+1'
                self.active=P[:]
                note='High card'
            else:note='Showdown!'
            done=max(self.scores.values())>=s['goal']
        elif g in (6,8):
            valid=sorted((a[i],i) for i in self.active if a.get(i,-1)>=0)
            for i in self.active:
                t=a.get(i,-2)
                results[i]='Early' if t==-1 else 'Timeout' if t==-2 else str(t)+' ms'
                if t>=0:self.record(i,-t)
                if g==6:self.scores[i]-=t if t>=0 else 2000
            note='Reaction times'
            if g==6:
                done=self.round>=(3 if quick else 5)
                none=not self.best
            elif len(self.active)==2:
                if valid and (len(valid)==1 or valid[0][0]!=valid[1][0]):self.duel[valid[0][1]]+=1
                done=max(self.duel.values())==2
                for i in self.active:self.scores[i]=self.round+self.duel[i]
                note='Best of three'
            elif valid:
                if len(valid)==len(self.active):
                    slowest=valid[-1][0]
                    if slowest!=valid[0][0]:valid=[x for x in valid if x[0]<slowest]
                keep=[i for t,i in valid]
                for i in self.active:
                    if i not in keep:
                        self.scores[i]=self.round
                        results[i]+=' · Out'
                self.active=keep
                done=len(keep)==1
                if done:self.scores[keep[0]]=self.round+1
        elif g==7:
            cards=[4,8,3]
            cards[self.ace]=25
            for i in P:
                self.scores[i]+=int(a.get(i)==self.ace)
                results[i]='Card '+str(a[i]+1) if i in a else 'Missed'
            self.best=self.scores.copy()
            note='Ace in position '+str(self.ace+1)
            done=self.round>=(3 if quick else 5)
        elif g==9:
            for i in P:
                self.scores[i]=-abs(a[i]) if i in a else -10001
                if i in a:self.record(i,self.scores[i])
                results[i]=f'{(a[i]+10000)/1000:.3f}s' if i in a else 'Missed'
            note='Target 10.000s'
            done=True
            none=not a
        elif g==10:
            nearest=max((t for t in a.values() if t<=0),default=None)
            for i in P:
                if i in a and a[i]<=0:
                    self.record(i,a[i])
                    self.scores[i]+=int(a[i]==nearest)
                    results[i]=str(-a[i])+' ms left'
                else:results[i]='Too late'
            done=self.round>=(2 if quick else 5)
            none=not self.best
            note='Closest to zero'
        elif g==11:
            if self.phase!='vote':
                self.secret={}
                self.set('vote',13000,answers=a,hand=s['hand'],top=s['top'])
                return
            for v in a.values():self.scores[v]+=1
            results={i:str(self.scores[i])+' votes' for i in P}
            done=True
            none=not a
            note='Table vote'
        elif g==12:
            for i in self.active:
                if not a.get(i):self.lives[i]-=1
                else:self.record(i,len(self.seq))
                self.scores[i]=self.round+int(bool(self.lives[i]))
                results[i]=str(self.lives[i])+' lives'
            self.active=[i for i in self.active if self.lives[i]]
            done=len(self.active)<=1
            cards=self.seq
            note='Sequence'
        elif g==13:
            self.turn=(self.turn+1)%len(P)
            self.shots=[]
            self.before=self.scores[P[self.turn]]
            if self.turn==0:self.visits+=1
            if self.fmt==2 and self.visits or self.fmt==0 and self.visits>=(1 if quick else 3):
                return self.finish()
            return self.next()
        details={}
        if g==4:details['hands']=self.hands
        if g==5:details['hands']={i:[c] for i,c in hand.items()}
        if g==2:details['passes']=self.passes
        if g==12:details['lives']=self.lives
        self.secret={}
        self.set('reveal',ms,note=note,results=results,cards=cards,done=done,none=none,**details)

    def finish(self,none=False):
        v=self.scores
        winners=[] if none else [i for i in self.people if v[i]==max(v.values())]
        self.hub.save(self,self.g,winners,self.best)
        if self.series:
            if not none:
                for i in self.people:
                    self.points[i]+=[10,7,5,4,3,2,1,0][sum(x>v[i] for x in v.values())]
            if self.step+1<len(self.series):
                self.set('between',4900,winners=winners,upcoming=self.series[self.step+1])
                return
            winners=[i for i in self.people if self.points[i]==max(self.points.values())]
            self.hub.save(self,14,winners,{})
        self.active=self.people[:]
        self.set('finished',120000,winners=winners)


SCHEMA="""CREATE TABLE IF NOT EXISTS bj_arcade(
 player TEXT NOT NULL REFERENCES bj_players(id) ON DELETE CASCADE, game INTEGER NOT NULL,
 played INTEGER NOT NULL, wins INTEGER NOT NULL,best DOUBLE PRECISION,PRIMARY KEY(player,game))"""
def persist(rows):
    with accounts.db() as q:
        q(SCHEMA)
        for pid,g,w,b in sorted(rows):
            q("""INSERT INTO bj_arcade(player,game,played,wins,best) VALUES(?,?,1,?,?)
            ON CONFLICT(player,game) DO UPDATE SET played=bj_arcade.played+1,
            wins=bj_arcade.wins+excluded.wins,
            best=CASE WHEN bj_arcade.best IS NULL OR excluded.best>bj_arcade.best
            THEN excluded.best ELSE bj_arcade.best END""",pid,g,w,b)

def history(pid):
    with accounts.db() as q:
        q(SCHEMA)
        return q("SELECT game,played,wins,best FROM bj_arcade WHERE player=?",pid)

jobs=set()
def background(coro):
    task=asyncio.create_task(coro)
    jobs.add(task)
    task.add_done_callback(jobs.discard)
    return task

class Arcade:
    def __init__(self,room):
        self.room=room
        self.tables={}
        self.observers={}
        self.countdown=0
        self.task=None
        self.last={}
        self.latency={}
        self.probes={}
        self.writes=set()
        self.limits={}

    def seat(self,p):
        return next((t for t in self.tables.values() if p in t.people or t.private==p),None)

    def snapshot(self,p):
        t=self.seat(p) or self.tables.get(self.observers.get(p))
        return dict(type='arcade',tables=[x.summary() for x in self.tables.values() if not x.private],
                    table=t.view(p) if t else None,countdown=self.countdown,now=now())

    async def push(self):
        for p,ws in list(self.room.sockets.items()):
            try:await ws.send_json(self.snapshot(p))
            except Exception:pass

    async def note(self,p,text):
        ws=self.room.sockets.get(p)
        if ws:
            try:await ws.send_json(dict(type='arcade_note',message=text))
            except Exception:pass

    def save(self,t,g,winners,bests):
        if t.private:return
        rows=[(self.room.accounts[i],g,int(i in winners),bests.get(i)) for i in t.people if i in self.room.accounts]
        if not rows or not accounts.READY:return
        async def write():
            try:await asyncio.to_thread(persist,rows)
            except Exception:
                logging.exception("Arcade records could not be saved")
                for p in t.people:await self.note(p,'Arcade results could not be saved.')
        task=background(write())
        self.writes.add(task)
        task.add_done_callback(self.writes.discard)

    def drop(self,t):
        self.tables.pop(t.key,None)
        for p,key in list(self.observers.items()):
            if key==t.key:self.observers.pop(p,None)

    def unwatch(self,p):
        self.observers.pop(p,None)
        for t in self.tables.values():
            if p in t.wait:t.wait.remove(p)

    def leave(self,p):
        self.unwatch(p)
        for t in list(self.tables.values()):
            if t.target==p:self.drop(t)
        t=self.seat(p)
        if not t:return
        if t.private:return self.drop(t)
        t.people.remove(p)
        t.votes.discard(p)
        if not t.people:self.drop(t)
        elif t.phase!='waiting':
            new=Game(self,t.people[0],t.index,t.mode)
            new.key=t.key
            new.people=t.people+[j for j in t.wait if j in self.room.sockets]
            new.s={'note':'A player left. Start a fresh game when ready.'}
            self.tables[t.key]=new

    def disconnected(self,p):
        if not self.tables:return
        async def grace():
            await asyncio.sleep(8)
            if p not in self.room.sockets:
                self.leave(p)
                await self.push()
        background(grace())

    def clear(self):
        self.tables.clear()
        self.observers.clear()
        self.countdown=0
        if self.task:self.task.cancel()
        self.task=None

    async def tick(self):
        while self.tables and not self.countdown:
            changed=False
            for t in list(self.tables.values()):
                try:
                    if t.phase=='light' and t.check_race():changed=True
                    if t.private and now()<t.end and t.bots_tick():changed=True
                    if t.end and now()>=t.end:
                        if t.phase in ('finished','waiting') or now()-t.idle>180000:self.drop(t)
                        else:t.advance()
                        changed=True
                except Exception:
                    logging.exception('Arcade timer failed')
                    self.drop(t)
                    changed=True
            if changed:await self.push()
            await asyncio.sleep(.025)

    async def receive(self,p,m):
        if self.room.game_state or self.countdown:return
        op=m.get('op')
        if op=='pong':
            tag,at=self.probes.get(p,(None,0))
            if tag and m.get('tag')==tag:
                self.latency[p]=max(0,min(125,now()-at))
                self.probes.pop(p,None)
            return
        hits=self.limits.setdefault(p,deque(maxlen=30))
        if len(hits)==30 and now()-hits[0]<1000:return
        hits.append(now())
        if op=='records':
            if now()-self.last.get(p,0)<650:return
            self.last[p]=now()
            rows=[]
            if p in self.room.accounts and accounts.READY:
                try:
                    if self.writes:await asyncio.gather(*list(self.writes))
                    rows=await asyncio.to_thread(history,self.room.accounts[p])
                except Exception:
                    await self.note(p,'Arcade records are unavailable.')
                    return
            if p in self.room.sockets:
                await self.room.sockets[p].send_json(dict(type='arcade_stats',rows=rows,signed=p in self.room.accounts))
            return
        key=m.get('key')
        t=self.tables.get(key) if isinstance(key,str) else None
        mine=self.seat(p)
        if t and t.private and t.private!=p:return
        if op=='practice' and not mine:
            g,mode,roster=m.get('game'),m.get('mode'),m.get('roster')
            if type(g)!=int or g not in range(15,21) or type(mode)!=int or mode not in range({15:3,16:2}.get(g,1)):return
            if not isinstance(roster,list) or not 2<=len(roster)<=8 or any(type(k)!=int or k not in range(8) for k in roster) or len(set(roster))!=len(roster):return
            self.leave(p)
            t=Game(self,p,g,mode)
            t.private=p
            t.roster=roster
            t.people=[p if k==0 and not m.get("spectate") else "bot_"+str(k) for k in roster]
            t.bots=[i for i in t.people if i!=p]
            self.tables[t.key]=t
            t.begin()
        elif op=='watch' and not mine and t:
            self.unwatch(p)
            self.observers[p]=key
        elif op=='leave':self.leave(p)
        elif op=='decline' and t and t.target==p:self.drop(t)
        elif p in self.room.watchers:return
        elif op=='create' and not mine:
            g=m.get('game')
            mode=m.get('mode',0)
            target=m.get('target')
            if type(g)!=int or not 0<=g<=20 or type(mode)!=int or mode not in range({3:3,13:4,14:5,15:3,16:2}.get(g,1)):return
            if target is not None and (not isinstance(target,str) or target==p or target not in self.room.sockets or target in self.room.watchers or self.seat(target)):
                await self.note(p,'That player is unavailable.')
                return
            self.leave(p)
            t=Game(self,p,g,mode,target)
            self.tables[t.key]=t
        elif op=='join' and t and not mine:
            if t.target and t.target!=p or len(t.people)+len(t.wait)>=8:
                await self.note(p,'Table full or reserved.')
                return
            self.unwatch(p)
            if t.phase=='waiting':
                t.people.append(p)
                if t.target:t.begin()
            else:
                t.wait.append(p)
                self.observers[p]=key
        elif mine and t is mine:
            if t.private and op!='act':return
            if op=='start' and t.phase=='waiting' and p==t.people[0] and len(t.people)>=2:t.begin()
            elif op=='rematch' and t.phase=='finished':
                t.votes.add(p)
                if t.votes.issuperset(t.people):
                    t.people.extend(t.wait)
                    t.wait=[]
                    t.begin()
            elif op=='act' and t.rev==m.get('rev'):
                if t.end and now()>=t.end:return
                if not t.act(p,m.get('v'),self.latency.get(p,0)):return
                t.idle=now()
            else:return
        else:return
        if self.tables and (not self.task or self.task.done()):self.task=background(self.tick())
        if op in ('join','create','start','rematch'):
            for j in t.people:
                if j in self.room.sockets:
                    token=secrets.token_hex(6)
                    self.probes[j]=(token,now())
                    try:await self.room.sockets[j].send_json({'type':'arcade_ping','tag':token})
                    except Exception:pass
        await self.push()


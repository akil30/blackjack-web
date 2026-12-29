"""Choose commentary once per room. All times are server milliseconds."""
import random
import time
from collections import deque

BOARD = 'job anytime dear bag decision here ruthless fire like game mortgage deck'.split()
JOKES = set('showup friendships present nobody nothing deck screen ending dear bag collector soon options notyou break down thought job forget game confidence here mortgage anytime thinking unnecessary personal leave carry survived'.split())
DEFAULTS=dict(enabled=True,level=90,frequency=2,jokes=True,lobby=True,play=True,results=True,duck=True)

def now():
    return int(time.time()*1000)

class Voice:
    def __init__(self,room):
        self.room=room
        self.cfg=room.tv['voice']=DEFAULTS.copy()
        self.recent=deque(maxlen=12)
        self.jokes=set()
        self.minutes=deque()
        self.last=now()
        self.manual=0
        self.seq=0
        self.members=set()
        self.hits=deque(maxlen=3)
        room.tv['speech']=None

    def config(self,values):
        if not isinstance(values,dict):return False
        for k,v in values.items():
            if k not in DEFAULTS or type(v)!=type(DEFAULTS[k]):return False
            if k=='level' and not 0<=v<=100:return False
            if k=='frequency' and not 0<=v<=3:return False
        self.cfg.update(values)
        if not self.cfg['enabled']:self.silence()
        return True

    def silence(self):
        self.room.tv['speech']=None

    def pick(self,words,manual=False):
        pool=[k for k in words.split() if manual or k not in JOKES or (self.cfg['jokes'] and k not in self.jokes)]
        if not pool:return None
        choice=random.choice([k for k in pool if k not in self.recent] or pool)
        if not manual:
            self.recent.append(choice)
            if choice in JOKES:self.jokes.add(choice)
        return choice

    def say(self,lines,group='play',priority=1,chance=1,major=False):
        c=self.cfg
        if not c['enabled'] or (group!='manual' and not c[group]):return
        stamp=now()
        freq=c['frequency']
        if group=='play' and not freq and not major:return
        quiet=group=='play' and stamp-self.last>=20000 and freq>0
        if priority==1:
            if stamp-self.last<[25000,12000,7000,3000][freq]:return
            while self.minutes and self.minutes[0]<=stamp-60000:self.minutes.popleft()
            if len(self.minutes)>=[2,5,8,15][freq]:return
        if priority==2 and stamp-self.last<3000:return
        if chance<1 and not quiet and random.random()>=chance*[.6,.8,1,1.5][freq]:return
        clips=[]
        for delay,options in lines:
            key=self.pick(options,group=='manual')
            if key:clips.append([delay,key])
        if not clips:return
        self.seq+=1
        self.room.tv['speech']=dict(seq=self.seq,time=stamp,group=group,priority=priority,clips=clips)
        self.last=stamp
        if priority==1:self.minutes.append(stamp)

    def lobby(self):
        ids={p['id'] for p in self.room.seats}
        if self.members and ids-self.members and not self.room.game_state:
            self.say([(0,'full' if len(ids)==12 else 'challenger showup interesting')],'lobby',3 if len(ids)==12 else 1,1 if len(ids)==12 else .5)
        self.members=ids

    def button(self,i):
        if type(i)!=int or not 0<=i<len(BOARD) or now()-self.manual<5000 or not self.cfg['enabled']:return False
        self.manual=now()
        self.say([(0,BOARD[i])],'manual',4)
        return True

    def action(self,a):
        if a=='react':
            fx=self.room.tv['effect']
            self.hits.append((fx['time'],fx['target']))
            repeated=len(self.hits)==3 and self.hits[0][0]>now()-18000 and len({p for _,p in self.hits})==1
            line='leave' if repeated else ['hit','egg','snail','laugh','clap','personal','','','unnecessary','ice','fire',''][fx['index']]
            if line:self.say([(0,line)],chance=.75 if repeated else .4)
        elif a=='pair':self.say([(0,'welcome')],'lobby',3)
        elif a=='pause':
            self.silence()
            self.say([(0,'business return' if self.room.tv['resume'] else 'pause drinks')],'lobby',3)
        elif a=='night':
            lines=[(0,'standings')]
            ranks=sorted(self.room.leaderboard.values(),reverse=True)
            if ranks and (len(ranks)==1 or ranks[0]>ranks[1]):lines.extend([(4000,'now'),(8600,'undisputed')])
            lines.extend([(13200,'survived'),(18600,'until'),(24900,'goodnight')])
            self.say(lines,'results',4)
        elif a in ('live','disconnect'):self.silence()
        elif a=='replay' and self.room.recorder.events:self.say([(0,'again slow')],'results',4)
        elif a in ('stats','highlights','board'):
            self.say([(0,dict(stats='stats',highlights='chaos reel',replay='again slow',board='standings')[a])],'results',2)

    def turn(self,old,g,timeout=False):
        if old is None:
            self.silence()
            if g.get('roundNumber',1)==1:self.jokes.clear()
            self.minutes.clear()
            self.hits.clear()
            self.say([(0,'three'),(1000,'two'),(2000,'one'),(3000,'deal')],'lobby',3)
            return
        if g is old:return
        if old['eventCounter']==g['eventCounter'] and g['phase']!='MATCH_OVER':return
        actor=g.get('lastActorId')
        before=next((p for p in old['players'] if p['id']==actor),{})
        event=(g.get('lastEvent') or {}).get('type')
        action=g.get('lastActionKind')
        prev=old['pendingDrawCount']
        stack=g['pendingDrawCount']
        n=len(g.get('playedCards',[]))
        if g['phase']=='MATCH_OVER':
            self.silence()
            metric=self.room.recorder.metrics.get(g['matchWinnerId'],{})
            title='comeback brink' if metric.get('peakHand',0)>=15 else 'winner over finish done amazing how champion'
            lines=[(0,title)]
            if (g.get('scene') or {}).get('kind')=='win':
                lines.append((4200,'slow moment again'))
                if self.cfg['frequency']>=2:
                    lines.append(random.choice([(10200,'signed'),(14600,'bow'),(17400,'chaos reel')]))
            self.say(lines,'results',5)
            return
        if timeout:return self.say([(0,'timeout')],chance=.35)
        if event=='KNOCKING_PENALTY':return self.say([(0,'forgot job forget close haunt')],priority=3,major=True)
        if event=='WRONG_CARD_PENALTY':return self.say([(0,'wrong try no bounce game confidence')],chance=.70)
        if event=='BATON':
            incoming=next((p for p in g['players'] if p['id']==g['lastEvent'].get('incomingId')),{})
            final=not any(p.get('relayStatus')=='waiting' and p.get('teamId')==incoming.get('teamId') for p in g['players'])
            return self.say([(0,'baton finalleg' if final else 'baton')],priority=2,chance=.75,major=True)
        if event=='CANCELLED':
            return self.say([(0,'perfect nothing save saved' if prev>=10 else 'red cancel today saved')],priority=3 if prev>=10 else 1,chance=1 if prev>=10 else .65,major=prev>=10)
        if action=='DRAW':
            if prev>=10:
                return self.say([(0,'collector' if before.get('hasKnocked') else 'picked bag enjoy options soon dear')],priority=2,chance=.85,major=True)
            if prev>=5:return self.say([(0,'picked enjoy dear')],chance=.45)
            if not prev and not before.get('isAi') and now()-self.room.turn_started_ms>=15000:
                return self.say([(0,'thinking')],chance=.75)
            return
        if stack>prev and stack>=10:
            exact='plus'+str(stack) if stack in (10,15,20,25,30) else ''
            return self.say([(0,exact or ('madness deck screen ending' if stack>=20 else 'stack nobody escalated'))],priority=3 if exact else 1,chance=1 if exact else .55,major=True)
        if event=='KNOCKING' or any(x['hasKnocked'] and not y['hasKnocked'] for x,y in zip(g['players'],old['players'])):
            count=sum(p['hasKnocked'] for p in g['players'])
            return self.say([(0,'double race' if count==2 else 'anybody race' if count>2 else 'knock somebody away stop')],priority=3 if count>=2 else 2,chance=1 if count>=2 else .9,major=count>=2)
        if n>=3:
            words={3:'combo3 combo',4:'combo4 combo',5:'combo5 whatcombo'}.get(n,'whatcombo waiting combo')
            if g['config']['teamMode']:words+=' teamwork effort'
            return self.say([(0,words)],priority=3 if n>=5 else 1,chance=.55 if n==3 else .8 if n==4 else 1,major=n>=5)
        if stack>prev:
            words='sender stack nobody' if prev else 'plus2 present begins' if stack==2 else 'plus5 black nasty ruthless' if stack==5 else 'stack'
            return self.say([(0,words)],chance=.65 if stack-prev==5 else .35)
        if event=='SUIT_CHANGE' and g.get('awaitingSuitChoice'):return
        words={'REVERSE':'reverse other thought','MISS_A_GO':'miss notyou break down','COVER_KING':'king','SUIT_CHANGE':'ace change '+g['activeSuit']}.get(event)
        if words:return self.say([(0,words)],chance=.40 if event=='MISS_A_GO' else .35)
        if action=='PLAY' and n and not g.get('awaitingSuitChoice'):
            self.say([(0,'nice like plan decision changes' if n==1 else 'combo nice like waiting')],chance=.08 if n==1 else .32)

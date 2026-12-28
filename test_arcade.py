import unittest
from types import SimpleNamespace
import asyncio
import json
from arcade import Arcade,Game,total,dart,move_options


class FakeSocket:
    async def send_json(self,obj):
        json.dumps(obj,allow_nan=False)


class ArcadeRules(unittest.TestCase):
    def make(self,g,mode=0,n=3):
        hub=Arcade(SimpleNamespace(accounts={}))
        t=Game(hub,'a',g,mode)
        t.people=list('abcdefgh'[:n])
        t.begin()
        t.advance()
        return t

    def test_hands(self):
        t=self.make(4)
        self.assertNotIn('hand',t.view('spec'))
        self.assertNotIn('hands',t.view('a')['data'])
        self.assertEqual(total([12,25,8]),12)
        self.assertEqual(total([12,11]),21)
        self.assertTrue(t.act('a',0))
        self.assertFalse(t.act('a',1))

    def test_snap(self):
        t=self.make(0)
        t.s['cards']=[2,15]
        t.act('a',1)
        t.act('b',1)
        self.assertEqual(t.scores,dict(a=1,b=0,c=0))
        t.next()
        t.s['cards']=[2,16]
        t.act('a',1)
        self.assertFalse(t.act('a',1))
        self.assertEqual(t.scores['a'],0)

    def test_secret(self):
        t=self.make(1)
        t.act('a',2)
        self.assertIsNone(t.view('b')['choice'])
        self.assertFalse(t.act('a',1))
        t=self.make(2)
        self.assertEqual(t.view('a')['end'],0)
        owner=t.s['owner']
        other=next(i for i in t.people if i!=owner)
        self.assertFalse(t.act(owner,other))
        t.start-=600
        self.assertTrue(t.act(owner,other))
        t.start-=600
        self.assertFalse(t.act(other,owner))

    def test_moves(self):
        opts=move_options(18,[13,39,12,44,24,16])
        self.assertIn([4,5],opts)
        self.assertNotIn([1],opts)
        self.assertIn([0,1],opts)

    def test_darts(self):
        self.assertEqual(dart(0,-65),(20,60))
        self.assertEqual(dart(0,0),(0,50))
        t=self.make(13,1)
        self.assertFalse(t.act('b',[0,0]))
        self.assertFalse(t.act('a',[float('nan'),0]))
        t.scores['a']=290
        t.before=285
        t.act('a',[0,0])
        self.assertEqual(t.scores['a'],285)

    def test_early(self):
        t=self.make(6)
        t.act('a',1)
        t.advance()
        self.assertFalse(t.act('a',1))
        t.advance()
        self.assertEqual(t.scores['a'],-2000)

    def test_old_maid(self):
        for n in range(2,9):
            t=self.make(20,n=n)
            self.assertEqual(sum(52 in h for h in t.hands.values()),1)
            self.assertTrue(all(c%13!=10 for h in t.hands.values() for c in h))
            for h in t.hands.values():
                self.assertEqual(len(h),len({c%13 if c!=52 else 13 for c in h}))
            for turn in range(1000):
                if t.phase=='journey':break
                if t.phase=='pick':
                    p,q=t.s['turn'],t.s['giver']
                    self.assertNotIn('hand',t.view('watch'))
                    self.assertNotIn('journey',t.view(p))
                    self.assertTrue(t.act(q,['shuffle',0,0]))
                    self.assertFalse(t.act(p,['pick',0,0]))
                    self.assertFalse(t.act(q,['pick',0,1]))
                    self.assertTrue(t.act(p,['hover',0,1]))
                    self.assertTrue(t.act(q,['bluff',2,1]))
                    self.assertTrue(t.act(p,['pick',0,1]))
                    self.assertIn('drawn',t.view(p))
                    self.assertNotIn('drawn',t.view(q))
                    self.assertNotIn('drawn',t.view('watch'))
                else:t.advance()
            self.assertEqual(t.phase,'journey')
            self.assertEqual(t.hands[t.path[-1]],[52])
            self.assertEqual(t.view('watch')['journey'],t.path)
            t.advance()
            self.assertEqual(set(t.s['winners']),set(t.people)-{t.path[-1]})

    def test_rhythm(self):
        from arcade import now
        t=self.make(15)
        t.start=now()-t.s['beats'][0]
        t.act('a',1)
        self.assertEqual(t.scores['a'],100)
        self.assertFalse(t.act('a',1))

    def test_stop_on_red(self):
        from arcade import now
        t=self.make(16)
        self.assertNotIn(t.view('a')['end'],[t.end])
        t.act('a','hold')
        t.held['a']=t.end-2400
        t.advance()
        self.assertFalse(t.s['green'])
        t.start-=350
        t.check_race()
        self.assertLess(t.scores['a'],1100)
        self.assertIn('a',t.s['caught'])

    def test_trick(self):
        t=self.make(17)
        t.s['cue']='ignore'
        t.act('b','hold')
        t.advance()
        self.assertEqual(t.lives['b'],2)
        self.assertEqual(t.scores['a'],1)

    def test_bank(self):
        t=self.make(18)
        t.deck=[11,12,9]
        t.act('a','draw')
        t.last_draw['a']=0
        t.act('a','bank')
        t.act('b','draw')
        t.last_draw['b']=0
        t.act('b','draw')
        self.assertEqual(t.scores['a'],15)
        self.assertEqual(t.s['risk']['b'],0)
        self.assertFalse(t.act('b','bank'))

    def test_switch(self):
        t=self.make(19)
        t.one={'a':0,'b':13,'c':12}
        self.assertFalse(t.act('b','a'))
        self.assertTrue(t.act('a','b'))
        self.assertEqual(t.view('b')['hand'],[0])
        self.assertNotIn('hand',t.view('watch'))
        t.advance()
        self.assertFalse(t.act('b','a'))
        while t.phase!='swapReveal':t.advance()
        self.assertEqual(set(t.s['tie']),{'a','b'})
        self.assertNotEqual(t.s['loser'],'c')

    def test_bots(self):
        import arcade
        from unittest.mock import patch
        for i in range(15,21):
            with self.subTest(game=i):
                with patch('arcade.now',return_value=100000) as clock:
                    t=self.make(i,n=4)
                    t.bots=t.people[:]
                    for _ in range(12000):
                        if t.phase=='finished':break
                        clock.return_value+=50
                        if t.phase=='light':t.check_race()
                        if clock.return_value<t.end:t.bots_tick()
                        else:t.advance()
                    self.assertEqual(t.phase,'finished')
                    self.assertTrue(any(t.scores.values()) or i in (17,18))


    def test_all_games(self):
        for g in range(21):
            with self.subTest(game=g):
                t=self.make(g,4 if g==14 else 0,8)
                for j in range(2000):
                    for p in ['a','spectator']:
                        json.dumps(t.view(p),allow_nan=False)
                    if t.phase=='finished':break
                    if t.phase=='green':
                        for i,p in enumerate(t.active[:]):
                            t.start-=25
                            t.act(p,1)
                    elif t.phase=='play' and t.g==0 and t.s['cards'][0]%13==t.s['cards'][1]%13:
                        t.act('a',1)
                        t.advance()
                    elif t.phase=='play' and t.g==3:
                        a=next(i for i,c in enumerate(t.grid) if c is None)
                        b=next(i for i,c in enumerate(t.grid) if c is None and i!=a and t.board[i]%13==t.board[a]%13)
                        t.act(t.s['turn'],a)
                        t.act(t.s['turn'],b)
                    elif t.phase=='play' and t.g==13:t.act(t.s['turn'],[0,-65])
                    else:t.advance()
                self.assertEqual(t.phase,'finished',t.g)


class Rooms(unittest.IsolatedAsyncioTestCase):
    async def test_parallel(self):
        room=SimpleNamespace(game_state=None,sockets={p:FakeSocket() for p in 'abcdw'},watchers={'w':{}},accounts={})
        a=Arcade(room)
        for i,p in enumerate('ac'):
            await a.receive(p,dict(op='create',game=i))
            t=a.seat(p)
            await a.receive(chr(ord(p)+1),dict(op='join',key=t.key))
            await a.receive(p,dict(op='start',key=t.key))
        await a.receive('w',dict(op='join',key=t.key))
        self.assertIsNone(a.seat('w'))
        await a.receive('w',dict(op='watch',key=t.key))
        self.assertEqual(a.snapshot('w')['table']['g'],1)
        self.assertEqual(len(a.tables),2)
        a.leave('a')
        self.assertEqual(a.seat('b').phase,'waiting')
        self.assertEqual(a.seat('c').phase,'intro')
        a.clear()
        self.assertFalse(a.tables)



import asyncio, unittest
from unittest.mock import patch
import arena, server
from arcade import Game

class Fake:
    async def send_json(self,data):pass

class ArenaTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.r=r=server.Room('SAND','p_a','Alex')
        r.seats.append(dict(id='p_b',name='Rosa',isAi=False,connected=True))
        r.sockets={'p_a':Fake(),'p_b':Fake()}
        r.config.update(openHands=True,turnTimerSeconds=30)
        r.game_state=server.start_new_match(r.seats,r.config)
        r.record_turn_metrics(None,r.game_state)
        r.game_state['scene']=None

    async def test_pause_and_authority(self):
        r=self.r
        server.schedule_turn_handlers(r)
        before=r.turn_deadline_ms
        await server.arena_command(r,'p_b',dict(action='pause'))
        self.assertEqual(before,r.turn_deadline_ms)
        await server.arena_command(r,'p_a',dict(action='pause'))
        self.assertIsNone(r.turn_deadline_ms)
        self.assertTrue(29000<r.tv['remaining']<=30000)
        await server.arena_command(r,'p_a',dict(action='pause'))
        await r.resume_task
        self.assertGreaterEqual(r.turn_deadline_ms-before,2900)
        r.cancel_timer()

    async def test_privacy_and_finish(self):
        r=self.r
        st=r.game_state
        cur=st['players'][st['currentPlayerIndex']]
        cur['hand']=[dict(id=1000000,rank='7',suit=st['activeSuit'])]
        cur['hasKnocked']=True
        st['discardPile'][-1]['rank']='5'
        for p in arena.frame(r)['game']['players']:
            self.assertNotIn('hand',p)
            self.assertNotIn('secretPower',p)
        with patch.object(server.accounts,'READY',False):
            r.game_state=server.play_cards(st,cur['hand'])
            r.record_turn_metrics(st,r.game_state)
        view=arena.frame(r)['game']
        self.assertEqual(view['phase'],'MATCH_OVER')
        self.assertEqual(view['scene']['signer'],cur['name'])
        self.assertTrue(all(len(p['hand'])==p['cardCount'] for p in view['players']))
        self.assertEqual(view['scene']['reel'][-1]['cards'][0][0],'7')

    async def test_reaction_cooldown(self):
        r=self.r
        st=r.game_state
        nxt=st['players'][1-st['currentPlayerIndex']]['id']
        await server.arena_command(r,nxt,dict(action='react',target='p_a',value=1))
        await server.arena_command(r,nxt,dict(action='react',target='p_a',value=2))
        self.assertEqual(r.tv['effect']['index'],1)
        r.game_state=server.draw_card(st)
        r.record_turn_metrics(st,r.game_state)
        self.assertNotIn(nxt,r.tv_used)

    async def test_arcade_public_only(self):
        r=self.r
        r.game_state=None
        for index in list(range(14))+list(range(15,21)):
            table=Game(r.arcade,'p_a',index,0)
            table.secret={'p_a':'hidden'}
            r.arcade.tables[table.key]=table
        tables=arena.frame(r)['tables']
        self.assertEqual(len(tables),20)
        self.assertNotIn('hidden',str(tables))


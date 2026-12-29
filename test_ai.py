import random
import unittest
from engine import blackjack_engine as game
from engine.ai_player import choose_ai_action
from ai_lab import seats,simulate


def setup(n,hand,top='9H'):
    state=game.start_new_match(seats(n),dict(matchFormat="QUICK_GAME",aiDifficulty="HARD"),random.Random(3))
    def card(v):
        return game.make_card(dict(H="HEARTS",D="DIAMONDS",C="CLUBS",S="SPADES")[v[-1]],v[:-1])
    state.update(currentPlayerIndex=0,discardPile=[card(top)],activeSuit=card(top)["suit"])
    state["players"][0]["hand"]=[card(v) for v in hand.split()]
    return state


def pick(st):
    return choose_ai_action(st,random.Random(9))


class Tactics(unittest.TestCase):
    def test_defence(self):
        for n in (2,4,8):
            st=setup(n,"2H 2S JC 7D 9S 4C QD","3H")
            self.assertEqual(len(pick(st)["cards"]),1)
            st["pendingDrawCount"]=5
            self.assertLess(len(pick(st)["cards"]),3)

    def test_preserve_sets(self):
        for n in (2,4):
            for hand in ("7H 7S 7D 3H 8H JC","7H 7S 7D 7C 3H 8H JC"):
                self.assertEqual(pick(setup(n,hand))["cards"][0]["rank"],"3")

    def test_skips(self):
        for n in (2,3,4):
            st=setup(n,"8H 8S 8D 3C 5C 6D")
            for skip in (0,1):
                st["pendingSkipCount"]=skip
                self.assertEqual(len(pick(st)["cards"]),n-1,n)

    def test_win_first(self):
        st=setup(4,"2H 2S JC")
        st["pendingDrawCount"]=2
        st["players"][0].update(hasKnocked=True,secretPower="MIRROR_BOUNCE")
        self.assertEqual(len(pick(st)["cards"]),3)

    def test_king(self):
        st=setup(4,"KH KS 7S 7D")
        st["players"][0]["hasKnocked"]=True
        for difficulty in ('EASY','MEDIUM','HARD'):
            st['config']['aiDifficulty']=difficulty
            self.assertEqual(len(pick(st)['cards']),4)

    def test_hidden_cards(self):
        st=setup(4,"2H 2S JC 7D 9S 4C QD")
        before=pick(st)
        st["players"][1]["hand"]=[game.make_card("HEARTS","J")]*7
        st["drawPile"].reverse()
        self.assertEqual(before,pick(st))

    def test_modes(self):
        for fmt,shared,powers in [('QUICK_GAME',False,False),('RELAY',False,False),('FIRST_TO_X',True,True),('KNOCKOUT',False,True)]:
            self.assertEqual(simulate(2,size=4,mode=fmt,shared=shared,powers=powers)['results']['completed'],2)


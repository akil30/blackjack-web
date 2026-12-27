import unittest
from match_notes import finish_order, decisive, reel, dna


class CinemaTests(unittest.TestCase):
    def finish(self, *cards, draw=0, skip=0):
        hand = [dict(id=i, rank=r, suit=s) for i,(r,s) in enumerate(cards)]
        state = dict(players=[dict(hand=hand, isEliminated=False, isSafeThisRound=False)],
                     currentPlayerIndex=0, phase="PLAYING", awaitingSuitChoice=False,
                     discardPile=[dict(rank="4", suit="HEARTS")], activeSuit="HEARTS",
                     mustCoverKingSuit=None, pendingDrawCount=draw, pendingSkipCount=skip)
        return finish_order(state, 0)

    def test_stack(self):
        self.assertTrue(self.finish(("2","CLUBS"),("J","SPADES"),draw=12))
        self.assertFalse(self.finish(("5","HEARTS"),draw=2))
        self.assertFalse(self.finish(("5","HEARTS"),skip=1))
        self.assertTrue(self.finish(("8","CLUBS"),skip=1))

    def test_cover(self):
        self.assertFalse(self.finish(("K","HEARTS")))
        self.assertFalse(self.finish(("A","SPADES")))
        cards = self.finish(("7","CLUBS"),("K","CLUBS"),("K","HEARTS"))
        self.assertEqual([c["rank"] for c in cards], ["K","K","7"])

    def test_match_point(self):
        player = dict(teamId=1,points=1)
        teammate = dict(teamId=1,relayStatus="waiting")
        state = dict(players=[player,teammate],config=dict(matchFormat="RELAY"))
        self.assertFalse(decisive(state,player))
        teammate["relayStatus"]="finished"
        self.assertTrue(decisive(state,player))
        state["config"]=dict(matchFormat="FIRST_TO_X",targetPoints=3)
        self.assertFalse(decisive(state,player))
        player["points"]=2
        self.assertTrue(decisive(state,player))

    def test_reel(self):
        events=[dict(event="PLAY", action="PLAY", stack=0, cards=[1]*i, pos=i) for i in range(1,10)]
        events[-1]["final"]=True
        clips=reel(events)
        self.assertEqual(len(clips),6)
        self.assertEqual(clips[-1]["title"],"Winning play")
        self.assertEqual([c["pos"] for c in clips],list(range(4,10)))

    def test_finishing_score(self):
        self.assertEqual(dna(dict(matches=80, chances=4, chokes=1))["values"][4],75)


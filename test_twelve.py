import random
import unittest
from engine import blackjack_engine as g
from engine.relay import record_leg
from ai_lab import seats


def deal(n=12, size=6, mode="RELAY", decks=0, shared=False):
    return g.start_new_match(seats(n), dict(matchFormat=mode, teamMode=bool(size),
        teamSize=size, deckCount=decks, sharedHands=shared, targetPoints=3), random.Random(7))


def cards(*specs):
    return [g.make_card({"C":"CLUBS","D":"DIAMONDS","S":"SPADES","H":"HEARTS"}[s[-1]],s[:-1]) for s in specs]


def finish(*specs, stack=0, size=6, idx=0, direction=1):
    st=deal(size=size)
    hand=cards(*specs)
    st.update(currentPlayerIndex=idx, activeSuit=hand[0]["suit"], pendingDrawCount=stack,direction=direction)
    for p in st["players"]:
        if p["teamId"]==st["players"][idx]["teamId"] and p["leg"]<st["players"][idx]["leg"]:
            p.update(hand=[],relayStatus="finished")
    st["players"][idx].update(hand=hand,hasKnocked=True,relayStatus="active")
    new=g.play_cards(st,hand)
    record_leg(st,new)
    return new


class Twelve(unittest.TestCase):
    def test_deck_capacity(self):
        for n in range(2,13):
            for requested in (0,1,2,3):
                st=deal(n,0,"QUICK_GAME",requested)
                expected=max(requested,2 if n>=7 and not requested else 1,(7*n+52)//52)
                self.assertEqual(len(st["drawPile"]),52*expected-7*n-1)
                all_cards=st["drawPile"]+st["discardPile"]+sum([p["hand"] for p in st["players"]],[])
                self.assertEqual(len({c["id"] for c in all_cards}),52*expected)

    def test_all_formats(self):
        for n,sizes in {4:[2],6:[2,3],8:[2,4],9:[3],10:[2,5],11:[],12:[2,3,4,6]}.items():
            self.assertEqual(g.team_sizes(n),sizes)
            for size in sizes:
                st=deal(n,size)
                self.assertEqual(len(g.active_players_in_round(st)),n//size)
                for shared in (False,True):
                    st=deal(n,size,"FIRST_TO_X",1,shared)
                    self.assertEqual(len({id(p["hand"]) for p in st["players"]}),n//size if shared else n)
                    self.assertEqual({len(p["hand"]) for p in st["players"]},{7})

    def test_recycle_then_expand_and_keep_for_next_round(self):
        st=deal(12,0,"KNOCKOUT")
        top=st["discardPile"][0]
        st["discardPile"]=st["drawPile"][:6]+[top]
        del st["drawPile"][:6]
        st["pendingDrawCount"]=80
        who=st["currentPlayerIndex"]
        after=g.draw_card(st)
        self.assertEqual(after["config"]["deckCount"],4)
        self.assertEqual(len(after["players"][who]["hand"]),87)
        self.assertEqual(after["discardPile"],[top])
        self.assertEqual(st["config"]["deckCount"],2)
        whole=after["drawPile"]+[top]+sum([p["hand"] for p in after["players"]],[])
        self.assertEqual(len({c["id"] for c in whole}),208)
        self.assertEqual(g.start_next_round(after)["config"]["deckCount"],4)
        self.assertEqual(deal(12,0,"QUICK_GAME")["config"]["deckCount"],2)

    def test_baton_stack(self):
        st=finish("2S","2H","JC")
        self.assertEqual((st["pendingDrawCount"],st["currentPlayerIndex"]),(9,1))
        self.assertEqual(st["lastEvent"]["type"],"BATON")
        self.assertEqual(st["players"][0]["stack"],9)
        self.assertEqual(st["lastAttackActorId"],"cpu0")
        st["players"][1]["hand"]=cards("JS","7H")
        st=g.play_cards(st,st["players"][1]["hand"][:1])
        self.assertEqual((st["pendingDrawCount"],st["currentPlayerIndex"]),(14,2))
        st["players"][2]["hand"]=cards("JD","6C")
        self.assertEqual(g.play_cards(st,st["players"][2]["hand"][:1])["pendingDrawCount"],0)
        st=finish("JC","JS",stack=15)
        self.assertEqual(st["pendingDrawCount"],25)
        self.assertEqual(len(g.draw_card(st)["players"][1]["hand"]),32)

    def test_cancellation_and_new_attack(self):
        st=finish("JS","JH",stack=10)
        self.assertEqual(st["pendingDrawCount"],0)
        self.assertEqual(st["players"][0]["blocks"],1)
        self.assertEqual(finish("JH","JS","2C",stack=10)["pendingDrawCount"],7)

    def test_skip_and_reverse(self):
        self.assertEqual(finish("8S","8D")["pendingSkipCount"],1)
        self.assertEqual(finish("8S","8D",size=3)["pendingSkipCount"],2)
        st=finish("QS")
        self.assertEqual(st["currentPlayerIndex"],2)
        self.assertEqual(st["players"][2]["relayStatus"],"active")
        self.assertEqual(finish("QS",size=2)["currentPlayerIndex"],5)
        self.assertEqual(finish("QS","QD",size=2)["currentPlayerIndex"],1)
        self.assertEqual(finish("KS","2S",size=2,direction=-1)["currentPlayerIndex"],5)

    def test_incoming_ace(self):
        st=finish("AH",size=3)
        self.assertTrue(st["awaitingSuitChoice"])
        self.assertEqual(st["currentPlayerIndex"],4)
        after=g.choose_ace_suit(st,"SPADES")
        self.assertEqual(after["currentPlayerIndex"],1)
        self.assertEqual(after["activeSuit"],"SPADES")
        self.assertEqual(g.timeout_turn(st)["activeSuit"],"HEARTS")

    def test_final_runner(self):
        for c in ("AS","8C","QD","JS","2S"):
            st=finish(c,idx=10)
            self.assertEqual(st["phase"],"MATCH_OVER")
            self.assertFalse(st["awaitingSuitChoice"])
            self.assertEqual(st["pendingDrawCount"]+st["pendingSkipCount"],0)


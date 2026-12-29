import unittest
from types import SimpleNamespace
from unittest.mock import patch
from commentator import Voice,BOARD

def state(i,kind='INFO',n=1,stack=0):
    return dict(phase='PLAYING',eventCounter=i,players=[],lastActionKind='PLAY',
                lastEvent=dict(type=kind),pendingDrawCount=stack,
                playedCards=[{}]*n,activeSuit='SPADES',config=dict(teamMode=False))

class CommentaryTests(unittest.TestCase):
    def setUp(self):
        self.room=SimpleNamespace(tv={},recorder=SimpleNamespace(metrics={}))
        self.v=Voice(self.room)

    def test_quiet(self):
        with patch('commentator.random.random',return_value=0):
            for i in range(60):self.v.turn(state(i),state(i+1))
        self.assertIsNone(self.room.tv['speech'])

    def test_silence(self):
        self.v.last=1000000
        with patch('commentator.random.random',return_value=.99):
            with patch('commentator.now',return_value=1019999):
                self.v.turn(state(1),state(2))
                self.assertIsNone(self.room.tv['speech'])
            with patch('commentator.now',return_value=1020000):
                self.v.turn(state(2),state(3))
                self.assertIsNotNone(self.room.tv['speech'])

    def test_limits(self):
        self.v.last=0
        for i in range(60):
            with patch('commentator.now',return_value=1000000+1000*i):
                self.v.say([(0,'knock')])
        self.assertEqual(list(self.v.minutes),list(range(1000000,1056000,7000)))

    def test_manual(self):
        self.assertTrue(self.v.button(0))
        self.assertFalse(self.v.button(1))
        self.assertFalse(self.v.button(len(BOARD)))
        self.assertFalse(self.v.config(dict(level=True)))
        self.assertFalse(self.v.config(dict(frequency=4)))
        self.assertTrue(self.v.config(dict(enabled=False)))
        self.v.say([(0,'winner')],'results',5)
        self.assertIsNone(self.room.tv['speech'])

    def test_exact_stack(self):
        with patch('commentator.random.random',return_value=0):
            self.v.turn(state(1,stack=15),state(2,'PICK_UP_STACK',stack=20))
        self.assertEqual(self.room.tv['speech']['clips'],[[0,'plus20']])
        self.v.turn(state(2),dict(state(3),phase='MATCH_OVER',matchWinnerId='p'))
        self.assertEqual(self.room.tv['speech']['priority'],5)

    def test_no_repeated_jokes(self):
        self.assertEqual('job',self.v.pick('job'))
        self.assertIsNone(self.v.pick('job'))
        self.v.config(dict(jokes=False))
        self.assertIsNone(self.v.pick('mortgage'))

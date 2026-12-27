"""Local regression checks. These never open a network connection."""
from pathlib import Path
from contextlib import contextmanager
import secrets
import sqlite3
import unittest
from unittest.mock import patch
import accounts as a


class AccountTests(unittest.TestCase):
    def setUp(self):
        self.conn=sqlite3.connect(":memory:")
        self.conn.row_factory=sqlite3.Row
        self.conn.executescript(Path(__file__).with_name("001_accounts.sql").read_text("utf8"))
        self.addCleanup(self.conn.close)

        @contextmanager
        def local():
            with self.conn:
                def q(sql,*args):
                    return [dict(r) for r in self.conn.execute(sql.replace(" FOR UPDATE",""),args)]
                yield q

        fake=patch.multiple(a,db=local,SECRET=secrets.token_hex(32),OWNER=secrets.token_hex(32),READY=True)
        fake.start()
        self.addCleanup(fake.stop)
        self.owner={}
        self.player={}

    def call(self,who,action,**args):
        result=a.account(dict(args,action=action),who,"test")
        if "_cookies" in result:
            who[a.COOKIE],who[a.DEVICE]=result["_cookies"]
        return result

    def create(self):
        self.assertIn("profile",self.call(self.owner,"owner",key=a.OWNER,name="Eman",pin="304592"))
        self.assertIn("profile",self.call(self.player,"register",name="Player42",pin="492163"))

    def test_permissions(self):
        self.assertIn("error",self.call({},"register",name="EMAN",pin="492163"))
        self.create()
        self.assertIn("error",self.call({},"register",name="PLAYER42",pin="492163"))
        for action in ("registration","admin","ban","approve","stats","rename"):
            self.assertIn("error",self.call(self.player,action,name="Eman"))
        self.call(self.owner,"registration",open=False)
        self.assertIn("error",self.call({},"register",name="NewPlayer",pin="408401"))

    def test_device_and_reset(self):
        self.create()
        login=dict(name="Player42",pin="492163")
        self.assertTrue(self.call({},"login",**login)["verify"])
        code=self.call(self.player,"link")["code"]
        self.assertIn("profile",self.call({},"login",link=code,**login))
        self.assertTrue(self.call({},"login",link=code,**login)["verify"])
        self.call({},"request",name="Player42")
        code=self.call(self.owner,"approve",name="Player42")["code"]
        args=dict(name="Player42",pin="750842",code=code)
        self.assertIn("profile",self.call({},"reset",**args))
        self.assertIsNone(self.call(self.player,"me")["profile"])
        self.assertIn("error",self.call({},"reset",**args))

    def test_results(self):
        self.create()
        pid=a.identity(self.player[a.COOKIE],"")[0]
        record=("trial",1,2,"QUICK_GAME","Player42",None,[],[],[(pid,True,None,{"played":4})])
        a.save_match(record)
        a.save_match(record)
        totals=self.call(self.player,"history")["totals"]
        self.assertEqual((totals["matches"],totals["wins"],totals["played"]),(1,1,4))
        self.call(self.owner,"stats",name="Player42")
        self.assertEqual(self.call(self.player,"history")["totals"]["matches"],0)


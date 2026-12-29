"""Pre-deal running orders. Seat membership is independent of leg order."""
import random
from .blackjack_engine import _team_count_for


class RelayLobby:
    def __init__(self):
        self.key = None
        self.orders = []
        self.captains = {}
        self.confirmed = set()

    def sync(self, room):
        cfg = room.config
        count = _team_count_for(len(room.seats), cfg)
        mode = cfg["relayOrder"]
        ids = [s["id"] for s in room.seats]
        key = (tuple(ids), count, mode)
        if key != self.key:
            self.key = key
            self.orders = [ids[i::count] for i in range(count)]
            self.captains.clear()
            self.confirmed.clear()
            if mode == "random":
                for order in self.orders:
                    random.shuffle(order)
        for i, order in enumerate(self.orders):
            humans = [s["id"] for s in room.seats if s["id"] in order and not s["isAi"]]
            online = [pid for pid in humans if pid in room.sockets]
            if self.captains.get(i) not in online:
                self.captains[i] = online[0] if online else None
                self.confirmed.discard(i)
            if not humans or mode != "team":
                self.confirmed.add(i)

    def view(self, room, viewer):
        self.sync(room)
        private = room.config["relayOrder"] == "team"
        teams = [dict(order=order if not private or viewer in order else None,
                      captain=self.captains[i] if private and viewer in order else None,
                      confirmed=i in self.confirmed) for i, order in enumerate(self.orders)]
        return dict(teams=teams, ready=bool(teams) and all(team["confirmed"] for team in teams))

    def change(self, room, viewer, msg):
        self.sync(room)
        mode = room.config["relayOrder"]
        action = msg.get("action")
        if mode == "random":
            if action == "shuffle" and viewer == room.host_id:
                for order in self.orders:
                    random.shuffle(order)
            return
        i = msg.get("team")
        if type(i) is not int or not 0 <= i < len(self.orders):
            return
        if viewer != (self.captains[i] if mode == "team" else room.host_id):
            return
        order = self.orders[i]
        pid = msg.get("target")
        if action == "confirm" and mode == "team":
            self.confirmed.add(i)
        elif action == "transfer" and mode == "team" and pid in order and pid in room.sockets:
            self.captains[i] = pid
            self.confirmed.discard(i)
        elif action in ("up","down") and pid in order:
            a = order.index(pid)
            b = a + (1 if action == "down" else -1)
            if 0 <= b < len(order):
                order[a],order[b] = order[b],order[a]
                if mode == "team":
                    self.confirmed.discard(i)

    def lineup(self, room):
        if not self.view(room, room.host_id)["ready"]:
            return []
        seats = {s["id"]:s for s in room.seats}
        return [seats[pid] for leg in zip(*self.orders) for pid in leg]


def record_leg(before, after):
    idx = before["currentPlayerIndex"]
    runner = after["players"][idx]
    if (before["turnNumber"] != after["turnNumber"] or after["phase"] == "MATCH_OVER" or runner["relayStatus"] == "finished") and not (before["awaitingSuitChoice"] and (before["lastEvent"] or {}).get("type")=="BATON"):
        runner["turns"] += 1
    runner["pickups"] += sum(card not in before["players"][idx]["hand"] for card in runner["hand"])
    event = after.get("lastEvent") or {}
    kind = event.get("effect",event.get("type"))
    if kind == "CANCELLED":
        runner["blocks"] += 1
    if kind == "PICK_UP_STACK":
        runner["stack"] = max(runner["stack"], after["pendingDrawCount"])


def relay_awards(state):
    players = state["players"]
    finishers = [p for p in players if p["relayStatus"] == "finished"]
    fastest = min(finishers, key=lambda p:p["turns"])
    anchor = next(p for p in players if p["id"] == state["matchWinnerId"])
    awards = [dict(icon="⚡",title="Fastest Leg",player=fastest["name"],detail=f'{fastest["turns"]} turns')]
    for field, title, icon in [("blocks","Best Defender","🛡"),("stack","Biggest Stack","💣")]:
        top = max(players, key=lambda p:p[field])
        if top[field]:
            awards.append(dict(icon=icon,title=title,player=top["name"],detail=str(top[field])))
    awards.append(dict(icon="🏁",title="Winning Anchor",player=anchor["name"],detail="Final leg"))
    return awards

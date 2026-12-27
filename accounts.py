"""Account storage. Only the server receives database credentials."""
from match_notes import dna
import os, re, time, json, hashlib, hmac, secrets, threading
from contextlib import contextmanager

URL = os.getenv("DATABASE_URL", "")
SECRET = os.getenv("APP_SECRET", "")
OWNER = os.getenv("OWNER_KEY", "")
READY = bool(URL and len(SECRET)>=32 and len(OWNER)>=32 and OWNER != SECRET)
DAY = 86400
workers = threading.BoundedSemaphore(5)
hash_workers = threading.BoundedSemaphore(2)
avatars = ["♠","♥","♦","♣","🦊","🐯","🐼","🐉","🦁","🐺","🦉","🐸"]
colours = ["#ffce78","#84dcff","#ff929d","#a9f0ce","#c6adff"]
COOKIE = "bj_session"
DEVICE = "bj_device"

def now():
    return int(time.time())

def uid():
    return secrets.token_hex(16)

def mac(value):
    return hmac.new(SECRET.encode(), value.encode(), "sha256").hexdigest()

def pin_hash(pin, salt=None):
    salt = salt or uid()
    with hash_workers:
        key = hashlib.scrypt(mac("pin:"+pin).encode(), salt=salt.encode(), n=32768, r=8, p=3, maxmem=67108864)
    return salt+"."+key.hex()

def valid(pin, saved):
    return hmac.compare_digest(saved, pin_hash(pin,saved.split(".")[0]))

def check_name(name):
    return re.fullmatch("[a-zA-Z0-9_]{3,14}",name) and not name.lower().startswith(("bot_","guest_"))

@contextmanager
def db():
    with workers:
        import psycopg
        from psycopg.rows import dict_row
        with psycopg.connect(URL, row_factory=dict_row, connect_timeout=8, prepare_threshold=None) as conn:
            def query(sql,*args):
                cur=conn.execute(sql.replace("?","%s"),args)
                return cur.fetchall() if cur.description else []
            yield query

def session(q,token,kind="login"):
    if not token:
        return None
    rows=q("SELECT p.* FROM bj_sessions s JOIN bj_players p ON p.id=s.player WHERE digest=? AND expires>? AND kind=? AND banned=0",mac(token),now(),kind)
    return rows[0] if rows else None

def identity(token,guest):
    with db() as q:
        p=session(q,token)
        if p:
            return p["id"],p["username"]
        if token:
            return None,"Session expired. Sign in again or choose Guest."
        if q("SELECT 1 FROM bj_players WHERE lower(username)=lower(?)",guest) or guest.lower()=="eman":
            return None,"Registered name. Sign in or choose another."
        return "",guest

def limit(q,key,n,seconds):
    row=q("""INSERT INTO bj_limits(bucket,hits,expires) VALUES (?,1,?)
        ON CONFLICT(bucket) DO UPDATE SET
        hits=CASE WHEN bj_limits.expires<=? THEN 1 ELSE bj_limits.hits+1 END,
        expires=CASE WHEN bj_limits.expires<=? THEN excluded.expires ELSE bj_limits.expires END
        RETURNING hits""",mac(key),now()+seconds,now(),now())[0]
    return row["hits"]>n

def audit(q,action,name):
    q("INSERT INTO bj_audit VALUES (?,?,?,?)",uid(),now(),action,name)

def error(msg):
    return {"error":msg}

def revoke(q,pid):
    q("DELETE FROM bj_sessions WHERE player=?",pid)
    q("DELETE FROM bj_recovery WHERE player=?",pid)

def public(p):
    return {k:p[k] for k in ("username","avatar","colour","is_owner","created")}

def account(data,cookies,ip):
    action=str(data.get("action",""))
    token=cookies.get(COOKIE,"")
    if not READY:
        return {"offline":True} if action=="me" else error("Profiles need the Render environment settings.")
    with db() as q:
        if secrets.randbelow(80)==0:
            for table in ("bj_limits","bj_sessions","bj_recovery"):
                q("DELETE FROM "+table+" WHERE expires<=?",now())
        if action=="logout":
            q("DELETE FROM bj_sessions WHERE digest=?",mac(token))
            return {"clear":True,"keepDevice":True,"_kill":token}
        me=session(q,token)
        reg=q("SELECT value FROM bj_settings WHERE name='registration'")[0]["value"]
        if action=="me":
            return {"profile":public(me) if me else None,"registration":reg,"expired":bool(token and not me)}
        name=str(data.get("name","")).strip()
        pin=str(data.get("pin",""))
        avatar=str(data.get("avatar","♠"))
        colour=str(data.get("colour",colours[0]))
        if avatar not in avatars or colour not in colours:
            return error("Choose a player icon and colour.")
        if action in ("login","register","request","reset","owner"):
            if not check_name(name):
                return error("Use 3–14 letters, numbers or underscores.")
            if limit(q,"ip:"+ip,60,600) or limit(q,action+":"+name.lower(),5,600):
                return error("Too many attempts. Try again in ten minutes.")
            if action=="register" and limit(q,"signup:"+ip,15,3600):
                return error("Registration limit reached. Try later.")
            rows=q("SELECT * FROM bj_players WHERE lower(username)=lower(?) FOR UPDATE",name)
            p=rows[0] if rows else None
            if action=="request":
                if p and not p["is_owner"] and not p["banned"]:
                    q("""INSERT INTO bj_recovery(player,requested,expires) VALUES (?,?,?)
                        ON CONFLICT(player) DO UPDATE SET requested=excluded.requested,expires=excluded.expires,digest=NULL,attempts=0
                        WHERE bj_recovery.expires<=?""",p["id"],now(),now()+DAY,now())
                return {"message":"If eligible, your request is with Eman. Contact Eman privately."}
            if not re.fullmatch("[0-9]{6}",pin):
                return error("Enter a six-digit PIN.")
            if action in ("register","reset","owner") and (len(set(pin))==1 or pin in ("123456","654321","012345")):
                return error("Choose a less predictable PIN.")
            if action=="register":
                if reg!="open":
                    return error("Registration is currently closed.")
                if name.lower()=="eman" or p:
                    return error("That name is unavailable.")
                new=q("""INSERT INTO bj_players(id,username,pin_hash,avatar,colour,created,last_seen)
                    VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING *""",uid(),name,pin_hash(pin),avatar,colour,now(),now())
                if not new:
                    return error("That name is unavailable.")
                p=new[0]
            elif action=="owner":
                if name.lower()!="eman" or not hmac.compare_digest(str(data.get("key","")).encode(),OWNER.encode()):
                    return error("Owner verification failed.")
                # Setup is deliberately separate from recovery.
                if p and not data.get("recover"):
                    return error("Owner already set up. Use sign in.")
                if not p:
                    p=q("""INSERT INTO bj_players(id,username,pin_hash,avatar,colour,created,last_seen,is_owner)
                        VALUES (?,'Eman',?,'♠',?,?,?,1) RETURNING *""",uid(),pin_hash(pin),colours[0],now(),now())[0]
                    audit(q,"Owner activated","Eman")
                else:
                    revoke(q,p["id"])
                    q("UPDATE bj_players SET pin_hash=? WHERE id=?",pin_hash(pin),p["id"])
                    audit(q,"Owner recovered","Eman")
            elif action=="reset":
                failure=error("Code invalid or expired. Contact Eman.")
                if not p or p["is_owner"] or p["banned"]:
                    return failure
                codes=q("SELECT * FROM bj_recovery WHERE player=? AND expires>? AND attempts<5 FOR UPDATE",p["id"],now())
                if not codes or not codes[0]["digest"]:
                    return failure
                if not hmac.compare_digest(codes[0]["digest"],mac("reset:"+p["id"]+str(data.get("code","")))):
                    q("UPDATE bj_recovery SET attempts=attempts+1 WHERE player=?",p["id"])
                    return failure
                revoke(q,p["id"])
                q("UPDATE bj_players SET pin_hash=? WHERE id=?",pin_hash(pin),p["id"])
                audit(q,"PIN reset",p["username"])
            else:
                good=valid(pin,p["pin_hash"] if p else "dummy.invalid")
                if not good or not p or p["banned"]:
                    return error("Sign-in failed. Check your details.")
                if p["is_owner"]:
                    if not hmac.compare_digest(str(data.get("key","")).encode(),OWNER.encode()):
                        return error("Owner key required.")
                else:
                    device=session(q,cookies.get(DEVICE,""),"device")
                    if not device or device["id"]!=p["id"]:
                        link=mac("link:"+p["id"]+str(data.get("link","")))
                        if not q("DELETE FROM bj_sessions WHERE digest=? AND player=? AND expires>? RETURNING player",link,p["id"],now()):
                            return {"verify":True}
            # Clear the previous session on this browser before issuing a new one.
            login=secrets.token_urlsafe(32)
            device=secrets.token_urlsafe(32)
            q("DELETE FROM bj_sessions WHERE digest IN (?,?)",mac(token),mac(cookies.get(DEVICE,"")))
            for raw,kind,ttl in ((login,"login",30*DAY if data.get("remember") else 12*3600),(device,"device",90*DAY)):
                q("INSERT INTO bj_sessions VALUES (?,?,?,?)",mac(raw),p["id"],now()+ttl,kind)
            q("UPDATE bj_players SET last_seen=? WHERE id=?",now(),p["id"])
            return {"profile":public(p),"_cookies":(login,device),"_revoke":p["id"] if action in ("reset","owner") else None,"_kill":token}
        if not me:
            return error("Please sign in again.")
        pid=me["id"]
        if action=="link":
            code=secrets.token_hex(5)
            q("INSERT INTO bj_sessions VALUES (?,?,?,?)",mac("link:"+pid+code),pid,now()+600,"device")
            return {"code":code}
        if action=="signoutAll":
            revoke(q,pid)
            return {"clear":True,"_revoke":pid}
        if action=="profile":
            q("UPDATE bj_players SET avatar=?,colour=? WHERE id=?",avatar,colour,pid)
            return {"ok":True}
        if action=="compare":
            if not check_name(name) or limit(q,"compare:"+pid,45,600):
                return error("Check the name or try again later.")
            target=q("SELECT id,username,stats_since FROM bj_players WHERE lower(username)=lower(?) AND banned=0",name)
            if not target:
                return error("Player not found.")
            # Only the public six ratings are shared.
            return {"name":target[0]["username"],"dna":history(q,target[0],public_only=True)}
        if action=="history":
            return history(q,me)
        if not me["is_owner"]:
            return error("Owner access required.")
        if action=="admin":
            return {"players":q("""SELECT username,banned,is_owner,last_seen,r.requested,r.expires,
                CASE WHEN r.digest IS NULL THEN 0 ELSE 1 END AS issued
                FROM bj_players p LEFT JOIN bj_recovery r ON p.id=r.player AND r.expires>?
                ORDER BY r.requested DESC NULLS LAST, lower(username)""",now()),
                "registration":reg,"audit":q("SELECT * FROM bj_audit ORDER BY logged DESC LIMIT 40")}
        if action=="registration":
            value="open" if data.get("open") else "closed"
            q("UPDATE bj_settings SET value=? WHERE name='registration'",value)
            audit(q,"Registration "+value,"Eman")
            return {"ok":True}
        rows=q("SELECT * FROM bj_players WHERE username=? AND is_owner=0 FOR UPDATE",name)
        if not rows:
            return error("Player unavailable.")
        target=rows[0]["id"]
        result={"ok":True}
        if action=="approve":
            code=str(secrets.randbelow(1000000)).zfill(6)
            if not q("UPDATE bj_recovery SET digest=?,expires=?,attempts=0 WHERE player=? AND expires>? RETURNING player",mac("reset:"+target+code),now()+600,target,now()):
                return error("Request expired.")
            result["code"]=code
        elif action=="deny":
            q("DELETE FROM bj_recovery WHERE player=?",target)
        elif action=="stats":
            q("UPDATE bj_players SET stats_since=? WHERE id=?",now()+1,target)
        elif action in ("ban","unban","rename"):
            if action=="rename":
                new=str(data.get("new","")).strip()
                if not check_name(new) or q("SELECT id FROM bj_players WHERE lower(username)=lower(?)",new):
                    return error("Choose another username.")
                q("UPDATE bj_players SET username=? WHERE id=?",new,target)
            else:
                q("UPDATE bj_players SET banned=? WHERE id=?",int(action=="ban"),target)
            revoke(q,target)
            result["_revoke"]=target
        else:
            return error("Unknown action.")
        audit(q,action,name)
        return result

def history(q,p,public_only=False):
    rows=q("""SELECT r.won,r.metrics,m.finished,m.mode,m.winner,m.replay,m.roster
        FROM bj_results r JOIN bj_matches m ON m.id=r.match_id WHERE r.player=? AND m.finished>=?
        ORDER BY m.finished,m.id""",p["id"],p["stats_since"])
    totals=dict(matches=len(rows),wins=0,streak=0,bestStreak=0)
    collection=[]
    for row in rows:
        totals["wins"]+=row["won"]
        totals["streak"]=totals["streak"]+1 if row["won"] else 0
        totals["bestStreak"]=max(totals["streak"],totals["bestStreak"])
        for key,value in json.loads(row["metrics"]).items():
            if key.startswith("_"):continue
            old=totals.get(key,0)
            totals[key]=max(value,old) if key.startswith("peak") else value+old
        if not public_only and row["won"] and json.loads(row["metrics"]).get("peakFinish"):
            scene=json.loads(row["replay"])
            if scene and scene.get("cards"):
                collection.append(dict(card=scene["cards"][-1],finished=row["finished"],mode=row["mode"],
                    signer=scene.get("signer",p["username"]),cards=scene["cards"],prior=scene.get("prior")))
    if public_only:return dna(totals)
    for row in rows[-20:]:
        for field in ("replay","metrics","roster"):
            row[field]=json.loads(row[field])
    return {"totals":totals,"dna":dna(totals),"collection":collection[::-1],"matches":rows[-20:][::-1]}

def save_match(record):
    mid,started,finished,mode,winner,replay,events,roster,results=record
    with db() as q:
        if not q("INSERT INTO bj_matches VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id",
                 mid,started,finished,mode,winner,json.dumps(replay),json.dumps(events),json.dumps(roster)):
            return
        for player,won,team,metrics in results:
            q("INSERT INTO bj_results VALUES (?,?,?,?,?)",player,mid,int(won),team,json.dumps(metrics))


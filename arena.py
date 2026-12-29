"""Read-only broadcasts. Only the authenticated game socket can control a screen."""
import asyncio, secrets, time
from fastapi import WebSocket, WebSocketDisconnect, Request
from fastapi.responses import FileResponse, Response
from match_notes import reel
from commentator import Voice

def now():
    return int(time.time()*1000)

screens={}
def setup(room):
    room.screen=None
    room.stream=secrets.token_urlsafe(24)
    room.tv=dict(quality=1,effects=[],theme=0,camera=0,layout=0,table=0,master=True,reactionSound=True,sound=True,fun=True,ranks=True,
                 pause=0,resume=0,remaining=None,pulse=None,effect=None)
    room.ready=set()
    room.voice=Voice(room)
    room.tv_used=set()
    room.tv_since=now()
    room.tv_matches=room.tv_cards=0
    room.tv_highlights=[]
    room.resume_task=None

def status(r,p):
    return dict(**r.tv,ready=list(r.ready),connected=bool(r.screen),used=p in r.tv_used,
                stream=r.stream if p not in r.watchers else None)

def frame(r):
    lab=getattr(r,"lab",None)
    if lab:
        r=lab.table
    st=r.visual or r.game_state
    g=None
    if st:
        # No spectator settings, seat permissions, team notes or power data cross this boundary.
        fields='phase turnNumber eventCounter roundNumber currentPlayerIndex nextPlayerIndex activeSuit direction pendingDrawCount pendingSkipCount discardTop drawPileCount matchWinnerId matchWinnerTeamId lastActorId lastActionKind playedCards'
        src=r.project_game_state('@arena')
        g={k:src[k] for k in fields.split()}
        g['eventType']=(src['lastEvent'] or {}).get('type','')
        g['event']=(src['lastEvent'] or {}).get('title','')
        g['players']=[{k:p[k] for k in 'id name connected teamId cardCount points hasKnocked isEliminated relayStatus'.split() if k in p} for p in src['players']]
        if lab:
            g["demo"]=True
            g["reveal"]=lab.reveal
            g["paused"]=lab.paused
            g["speed"]=lab.speed
            if lab.reveal:
                for dest,p in zip(g["players"],st["players"]):dest["hand"]=p["hand"]
            if lab.thinking:
                note=lab.note if lab.note and not lab.paused else lab.last
                if note and lab.reveal:g["reason"]=note["name"]+" · "+note["choice"]+"   "+note["why"]
                elif note and lab.last:g["reason"]=lab.last["name"]+" · "+lab.last["choice"]
        scene=src.get('scene') or {}
        g['scene']={k:scene[k] for k in ['kind','start','end'] if k in scene}
        if st['phase'] in ('MATCH_OVER','ROUND_OVER'):
            for dest,p in zip(g['players'],src['players']):
                dest['hand']=p['hand']
            g['scene']=scene
        g['stats']=[dict(name=p['name'],played=r.recorder.metrics.get(p['id'],{}).get('played',0),
                        drawn=r.recorder.metrics.get(p['id'],{}).get('pickedUp',0)) for p in src['players']]
        g['last']=r.recorder.events[-1] if r.recorder.events else None
        g['reel']=reel(r.recorder.events) if r.tv['pulse'] and r.tv['pulse']['kind']=='highlights' else []
    tables=[]
    for t in r.arcade.tables.values():
        if t.private:continue
        tables.append(dict(game=t.g,phase=t.phase,round=t.round,
            scores=[[p,t.scores.get(p,0),t.points.get(p,0)] for p in t.people]))
    return dict(code=r.code,settings=r.tv,game=g,deadline=r.turn_deadline_ms,
                seats=[dict(id=p['id'],name=p['name'],connected=p['connected']) for p in r.seats],
                board=sorted(r.leaderboard.items(),key=lambda x:-x[1]),awards=r.match_awards,
                tables=tables,countdown=r.arcade.countdown,since=r.tv_since,matches=r.tv_matches,
                cards=r.tv_cards,highlights=r.tv_highlights)

def register(app,rooms,origin,static,broadcast,schedule,timer):
    @app.get('/tv')
    async def tv():
        return FileResponse(static/'tv.html',headers={'Cache-Control':'no-store'})

    @app.get('/arena-qr')
    async def qr(request:Request,pin:str='',room:str=''):
        if not (pin in screens or room in rooms):return Response(status_code=404)
        try:
            import qrcode
        except ImportError:
            return Response(status_code=503)
        code=qrcode.QRCode(border=4)
        base=str(request.base_url).rstrip('/')
        if request.url.hostname not in ('127.0.0.1','localhost'):base=base.replace('http://','https://',1)
        code.add_data(base+'/?'+('screen='+pin if pin in screens else 'room='+room))
        code.make(fit=True)
        cells=code.get_matrix()
        path=''.join(f'M{x} {y}h1v1h-1z' for y,row in enumerate(cells) for x,d in enumerate(row) if d)
        return Response(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {len(cells)} {len(cells)}"><rect width="100%" height="100%" fill="white"/><path d="{path}"/></svg>',media_type='image/svg+xml')

    @app.websocket('/arena')
    async def stream(ws:WebSocket):
        if not origin(ws):
            await ws.close(code=1008)
            return
        await ws.accept()
        pin=None
        r=None
        try:
            hello=await asyncio.wait_for(ws.receive_json(),12)
            if not isinstance(hello,dict):return
            watch=hello.get('watch')
            if watch:
                r=rooms.get(str(hello.get('room')))
                if not r or r.stream!=watch:return
            else:
                pin=secrets.token_hex(4).upper()
                while pin in screens:pin=secrets.token_hex(4).upper()
                screens[pin]=None
                await ws.send_json(dict(pin=pin))
                room=str(hello.get('room','')).upper()
                if room in rooms and now()-getattr(rooms[room],'last_screen_request',0)>8000:
                    rooms[room].last_screen_request=now()
                    host=rooms[room].sockets.get(rooms[room].host_id)
                    if host:await host.send_json(dict(type='screen_request',pin=pin))
                while screens.get(pin) is None:
                    try:
                        await asyncio.wait_for(ws.receive_text(),.5)
                    except asyncio.TimeoutError:pass
                r=screens[pin]
            import json
            prev=''
            while rooms.get(r.code) is r and (r.stream==watch if watch else r.screen==pin):
                data=frame(r)
                tag=json.dumps(data,sort_keys=False)
                if tag!=prev:
                    await ws.send_json(dict(**data,now=now()))
                    prev=tag
                try:await asyncio.wait_for(ws.receive_text(),.24)
                except asyncio.TimeoutError:pass
        except (WebSocketDisconnect,asyncio.TimeoutError,OSError,RuntimeError):pass
        finally:
            if pin:
                bound=screens.pop(pin,None)
                if bound and bound.screen==pin:
                    bound.screen=None
                    await broadcast(bound)
            try:await ws.close()
            except Exception:pass

    async def resume(r):
        t=r.tv
        await asyncio.sleep(max(0,(t['resume']-now())/1000))
        st=r.game_state
        delta=now()-t['pause']
        t.update(pause=0,resume=0)
        if st and st['phase']=='PLAYING':
            if st['players'][st['currentPlayerIndex']]['isAi']:
                schedule(r)
            else:
                r.turn_started_ms+=delta
                if t['remaining'] is not None:
                    sec=max(.1,t['remaining']/1000)
                    r.turn_deadline_ms=now()+int(sec*1000)
                    r.timer_task=asyncio.create_task(timer(r,st['turnNumber'],st['eventCounter'],sec))
        t['remaining']=None
        await broadcast(r)

    async def command(r,p,msg):
        t=r.tv
        a,v=msg.get('action'),msg.get('value')
        st=r.game_state
        if not isinstance(a,str) or p in r.watchers:return
        if a=='ready' and st and st['phase'] in ('MATCH_OVER','ROUND_OVER'):
            r.ready.symmetric_difference_update({p})
        elif a=='react':
            if not (t['fun'] and st and st['phase']=='PLAYING' and not t['pause'] and p not in r.tv_used):return
            if type(v)!=int or not 0<=v<12 or msg.get('target') not in [x['id'] for x in st['players']]:return
            r.tv_used.add(p)
            t['effect']=dict(index=v,target=msg['target'],sender=p,time=now())
            t['effects']=[x for x in t['effects'] if now()-x['time']<2800][-7:]+[t['effect']]
        elif p!=r.host_id:return
        elif a=='voice':
            if not r.voice.config(v):return
        elif a=='soundboard':
            if not r.voice.button(v):return
        elif a=='pair':
            pin=str(v).strip().upper()
            if pin not in screens or screens[pin] is not None or r.screen:
                await r.sockets[p].send_json(dict(type='error',message='Check your TV code or disconnect the existing screen.'))
                return
            screens[pin]=r
            r.screen=pin
        elif a=='disconnect':
            r.screen=None
            r.stream=secrets.token_urlsafe(24)
        elif a=='pause' and st and st['phase']=='PLAYING' and not t['resume']:
            if t['pause']:
                t['resume']=now()+3000
                r.resume_task=asyncio.create_task(resume(r))
            elif not r.visual and not st.get('xrayViewerId') and (st.get('scene') or {}).get('end',0)<=now():
                t.update(pause=now(),remaining=max(0,r.turn_deadline_ms-now()) if r.turn_deadline_ms else None)
                r.cancel_ai()
                r.cancel_timer()
            else:
                await r.sockets[p].send_json(dict(type='error',message='Wait for the animation to finish.'))
                return
        elif a in ('master','reactionSound','sound','fun','ranks') and type(v)==bool:t[a]=v
        elif a in ('theme','camera','layout','table','quality') and type(v)==int and 0<=v<dict(quality=4,theme=6,camera=3,layout=4,table=20)[a]:t[a]=v
        elif a in ('board','stats','highlights','replay','party','fireworks','night','live','music','song','volume','arcade','testTV'):
            if a=='volume' and (type(v)!=int or not 0<=v<=100):return
            t['pulse']=dict(kind=a,time=now(),value=v if a=='volume' else None)
        else:return
        r.voice.action(a)
        await broadcast(r)
    return command


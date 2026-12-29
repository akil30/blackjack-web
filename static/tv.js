'use strict'
const $=id=>document.getElementById(id), cache={},put=(id,h)=>{if(cache[id]!==h){$(id).innerHTML=h;cache[id]=h}}
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const colors=['#11634e','#854926','#194973','#802b43','#563579','#36454b'],teams=['#3284cc','#ce5342','#238660','#b39528']
const symbols={DIAMONDS:'♦',HEARTS:'♥',CLUBS:'♣',SPADES:'♠'}
const games=['Snap','Higher or Lower','Pass the Bomb','Memory Match','Closest to 21','Card Wars','Reaction Test','Find the Ace','Fastest Finger','Stop the Clock','Last Second',"What’s Your Move?",'Memory Master','Lobby Darts','Mixed series','Beat the Rhythm','Red Light, Green Light',"Don’t Tap!",'Bank or Bust','Stick or Switch','Old Maid']
const [watchRoom,watch]=location.hash.slice(1).split('.')
const addr=new URLSearchParams(location.search)
let socket,data,offset=0,positions=[],lastTurn='',lastView='',effect=0,pulse=0,start=0,mode='',arrived='',arrivalTime=0,seen=new Set(),ctx,playlist=[],song=0,hide,quit=false,previousWinner=''
function size(){$('tv').style.transform='scale('+Math.min(innerWidth/1440,innerHeight/810)+') translate(-50%,-50%)'}
size();window.onresize=size
const now=()=>Date.now()+offset
const scene=(label,title,body='')=>'<div class="scene"><small>'+label+'</small><h1>'+title+'</h1>'+body+'</div>'
const row=(a,b)=>'<div class="row"><span>'+a+'</span><b>'+b+'</b></div>'
const badge=n=>'<span style="color:#ffda92">'+n+'</span>'
const name=id=>esc(data.seats.find(p=>p.id===id)?.name||'Player')
function card(c,w=108,cls='',style=''){
 let [rank,suit]=Array.isArray(c)?c:[c?.rank,c?.suit]
 return '<div class="card '+(c?(['HEARTS','DIAMONDS'].includes(suit)?'red':''):'back')+' '+cls+'" style="--w:'+w+'px;'+style+'">'+(c?'<em>'+esc(rank)+symbols[suit]+'</em>'+symbols[suit]:'♠')+'</div>'
}
function audio(){try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();ctx.resume();$('sound').textContent='Sound ready'}catch{}}
function ping(freq){
 if(!ctx||!data?.settings.sound)return
 let osc=ctx.createOscillator(),gain=ctx.createGain()
 osc.frequency.value=freq;gain.gain.value=.055;gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.3)
 osc.connect(gain).connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.32)
}
const music=$('player')
function play(){if(music.src)music.play().catch(()=>{$('music').textContent='Click to play music';tools()})}
function next(){if(!playlist.length)return;song=(song+1)%playlist.length;music.src=playlist[song];play()}
$('files').onchange=e=>{playlist.forEach(url=>URL.revokeObjectURL(url));playlist=Array.from(e.target.files,f=>URL.createObjectURL(f));song=-1;next()}
music.onended=next;music.volume=.4
$('music').onclick=()=>music.paused?play():music.pause()
$('sound').onclick=audio
$('full').onclick=()=>document.documentElement.requestFullscreen?.()
$('exit').onclick=()=>{quit=true;socket?.close();location.assign(watch?'/':'/tv')}
function tools(){if(watch)return;$('tools').className='visible';clearTimeout(hide);hide=setTimeout(()=>$('tools').className='',3500)}
document.onmousemove=tools;document.ontouchstart=tools
$('skip').onclick=()=>{audio();$('splash').hidden=true}
setTimeout(()=>$('splash').hidden=true,2700)
if(watch){$('tools').hidden=true;$('tools').style.display='none';$('splash').hidden=true}
function pairing(pin){
 $('news').textContent='Open '+location.host+' on your phone  •  Select Arena in your room'
 put('stage',scene('Big screen  /  Connect a room','Bring the table to your TV',
 '<div class="pair"><div class="panel"><small>Start from your phone</small><img src="/arena-qr?pin='+pin+'" alt="Use the TV code instead"><p>Scan, then create or join as host</p></div>'+
 '<div class="panel"><small>TV pairing code</small><h2 style="font-size:57px;letter-spacing:7px">'+pin+'</h2><p>Enter this on the host’s phone<br>or send a request to your room</p><form id="ask"><input id="code" required placeholder="Room" maxlength="6"> <button class="primary">Request</button></form></div></div><p id="notice">'+(addr.get('room')?'Waiting for host approval…':'Only the host can connect a TV.')+'</p>'))
 $('ask').onsubmit=e=>{e.preventDefault();location.replace('/tv?room='+encodeURIComponent($('code').value.trim().toUpperCase()))}
}
function connect(){
 socket=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/arena')
 socket.onopen=()=>socket.send(JSON.stringify({room:watchRoom||addr.get('room')||'',watch}))
 socket.onmessage=e=>{
  let d=JSON.parse(e.data)
  if(d.pin){pairing(d.pin);return}
  if(data&&(!data.game!==!d.game||d.game?.scene?.kind==='deal'&&data.game?.scene?.start!==d.game.scene.start))mode=''
  offset=d.now-Date.now();data=d
  for(let p of d.seats)if(!seen.has(p.id)){if(seen.size&&!d.game){arrivalTime=now();arrived=esc(p.name)}seen.add(p.id)}
  $('room').textContent=d.code
  $('tv').style.setProperty('--felt',colors[d.settings.theme])
  const act=d.settings.pulse
  if(act&&pulse!==act.time){
   pulse=act.time
   if(now()-pulse<4500||['night','arcade'].includes(act.kind)){
    if(act.kind==='music')$('music').click()
    else if(act.kind==='song')next()
    else if(act.kind==='volume')music.volume=act.value/100
    else if(['party','fireworks'].includes(act.kind))party(act.kind==='fireworks')
    else{mode=act.kind;start=pulse}
   }
  }
  draw()
  let fx=d.settings.effect
  if(fx&&effect!==fx.time){effect=fx.time;if(now()-effect<2800)react(fx)}
 }
 socket.onclose=()=>{
  if(quit)return
  data=null;lastView='';mode='';put('layer','');put('room','');put('news','')
  put('stage',scene('Blackjack Arena',watch?'Broadcast ended':'Screen disconnected',watch?'<p>Return to your hand and reopen Watch Arena.</p>':'<p>Getting a new pairing code…</p>'))
  if(!watch)setTimeout(()=>location.replace('/tv'),3200)
 }
}
connect()
setInterval(()=>{if(socket.readyState===1)socket.send('ping')},18000)
function particle(mark,x,y,x2,y2,duration,delay=0,size=55){
 const el=document.createElement('div');el.textContent=mark;el.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;font-size:'+size+'px'
 $('effects').append(el)
 if(el.animate)el.animate([{transform:'scale(.5)'},{transform:'translate('+(x2-x)/2+'px,'+((y2-y)/2-120)+'px) rotate(-25deg)',offset:.4},{transform:'translate('+(x2-x)+'px,'+(y2-y)+'px) scale(1.25)',offset:.75},{transform:'translate('+(x2-x)+'px,'+(y2-y)+'px) scale(1.6)',opacity:0}],{duration,delay,fill:'both'})
 setTimeout(()=>el.remove(),duration+delay+50)
}
function party(fire=false){
 for(let i=0;i<65;i++){
  let x=Math.random()*1440
  particle(fire?'✨':['🎊','✦','🎉'][i%3],fire?(i%2?300:1100):x,fire?420:-45,x,fire?Math.random()*730:865,1900+Math.random()*900,i*18,25)
 }
 ping(860)
}
function react(f){
 const g=data.game;if(!g)return
 const target=positions[g.players.findIndex(p=>p.id===f.target)],from=positions[g.players.findIndex(p=>p.id===f.sender)]
 if(!target||!from)return
 if(f.index===11)put('effects','')
 if(f.index===6)party()
 particle(['🍅','🥚','🐌','😂','👏','👀','🎉','👑','💩','🧊','🔥','🧽'][f.index],...from,target[0]-30,target[1]-65,f.index===2?3600:1750,0,76)
 if(f.index<2)for(let i=0;i<12;i++)particle(f.index?'🟡':'🔴',...target,target[0]+Math.random()*170-85,target[1]+Math.random()*100,720,1210,15)
 ping(310)
}
function table(g,change){
 const p=g.players[g.currentPlayerIndex],n=g.players.length,final=g.phase!=='PLAYING',s=g.activeSuit,next=g.players[g.nextPlayerIndex],t=data.settings
 positions=g.players.map((_,i)=>{let a=i*Math.PI*2/n;return [720-566*Math.sin(a),410+233*Math.cos(a)]})
 const actor=positions[g.players.findIndex(x=>x.id===g.lastActorId)]||[720,386]
 const scale=t.camera===2&&g.pendingDrawCount?1.17:1
 let h='<div id="felt"></div><div id="turn">'+(final?esc(g.scene.title||'Round complete'):esc(p.name).toUpperCase()+'’S TURN')+'<span>'+(final?'All hands revealed':(g.direction===1?'↻':'↺')+'　Next · '+esc(next?.name))+'</span></div>'
 h+='<div id="centre" style="transform:translate(-50%,-50%) scale('+scale+')">'+card(null)+card(g.discardTop,110,'played'+(change?' fly':''),'--dx:'+(actor[0]-790)+'px;--dy:'+(actor[1]-386)+'px')+'</div>'
 h+='<div class="suit '+(['HEARTS','DIAMONDS'].includes(s)?'redSuit':'')+'">'+(symbols[s]||'')+' '+esc(s)+'</div>'
 if(g.pendingDrawCount||g.pendingSkipCount)h+='<div class="penalty">'+(g.pendingDrawCount?'+'+g.pendingDrawCount:'Skip '+g.pendingSkipCount)+'</div>'
 return h+g.players.map((x,i)=>{
  const [l,y]=positions[i],a=x===p&&!final,m=final?x.cardCount:Math.min(10,x.cardCount),color=teams[x.teamId]||['#995f36','#3f7772','#79639a','#9e4e69'][i%4]
  const fan=Array.from({length:m},(_,k)=>card(final?x.hand[k]:null,55,'','transform:translateX(-50%) rotate('+((k-(m-1)/2)*Math.min(15,108/m))+'deg)')).join('')
  let flag=x.isEliminated?'OUT':!x.connected?'OFFLINE':x.hasKnocked?'KNOCKING':x.relayStatus||''
  return '<div class="seat '+(a?'active':'')+'" style="left:'+l+'px;top:'+y+'px;--avatar:'+color+';transform:translate(-50%,-50%) scale('+(a&&t.camera===1?1.16:1)+')"><div class="fan '+(final?'show':'')+'">'+fan+'</div><div class="tag"><i>'+esc(x.name.slice(0,1))+'</i><span>'+esc(x.name)+'</span><b>'+x.cardCount+'</b></div>'+(flag?'<div class="alert">'+esc(flag)+'</div>':'')+'</div>'
 }).join('')
}
function leaders(night=false){
 return scene(night?'End of the evening':'Room '+data.code,night?'Tonight’s results':'Leaderboard','<div class="panel">'+(data.board.slice(0,8).map(([x,w],i)=>row((i+1)+'　'+esc(x),w+' wins')).join('')||'Waiting for the first winner')+'</div>'+(night?'<p>'+data.matches+' matches　·　'+data.cards+' cards played　·　'+Math.floor((now()-data.since)/60000)+' min</p>':''))
}
function stats(g){
 return g?scene('This match','Table statistics','<div class="panel">'+g.stats.map(x=>row(esc(x.name),x.played+' played　'+x.drawn+' drawn')).join('')+'</div>'):leaders()
}
function replay(ev,title){
 if(!ev)return scene('Instant replay','Waiting for a play')
 return scene(title,esc(ev.name),'<p>'+esc(ev.title||ev.action)+'</p><div style="display:flex;justify-content:center;margin-top:32px">'+(ev.cards.length?ev.cards.map((c,i)=>card(c,Math.min(175,920/ev.cards.length),'','margin-left:-15px;animation:replay 1.35s '+(i*1.8/ev.cards.length)+'s both')).join(''):'<h2>'+esc(ev.gain?'Picked up '+ev.gain+' cards':ev.event)+'</h2>')+'</div>')
}
function arcade(){
 const t=data.settings,all=data.tables,len=all.length,k=t.layout===0?Math.floor(now()/6000)%len:t.table%len
 if(!len)return scene('Lobby arcade','Waiting for players','<p>Open the arcade on a phone to start a game.</p>')
 let list=Array.from({length:Math.min(len,[1,1,2,4][t.layout])},(_,i)=>all[(k+i)%len])
 return scene('Lobby arcade  •  Live scores',list.length===1?games[list[0].game]:'Around the arcade','<div class="tiles '+(list.length===1?'single':'')+'">'+list.map(x=>{
  let rows=x.scores.slice().sort((a,b)=>b[1]-a[1]),count=list.length>2?3:8
  return '<div class="tile panel"><h2>'+esc(games[x.game])+'</h2><small>'+esc(x.phase)+' · Round '+x.round+'</small>'+rows.slice(0,count).map(([id,s,p])=>row(name(id),s+' score　'+p+' pts')).join('')+'</div>'
 }).join('')+'</div>')
}
function draw(){
 if(!data)return
 const g=data.game,t=data.settings,s=g?.scene,dt=now()-start,age=now()-(s?.start||0)
 let over='',stage='',msg='',label='',clock='',key=''
 if(g){
  const stamp=[g.roundNumber,g.turnNumber,g.discardTop?.id].join('-')
  const changed=stamp!==lastTurn
  if(changed&&lastTurn)ping(425)
  lastTurn=stamp
  key=JSON.stringify([g.players,g.discardTop,g.activeSuit,g.currentPlayerIndex,g.phase,t.camera,g.pendingDrawCount,g.pendingSkipCount,g.direction])
  if(lastView!==key)stage=table(g,changed&&g.lastActionKind==='PLAY')
  msg=esc(g.event||'Game in progress')+'　·　'+g.drawPileCount+' in deck'
  label='Round '+g.roundNumber
  clock=data.deadline?Math.max(0,Math.ceil((data.deadline-Math.max(now(),s.end||0))/1000))+'s':''
  if(s.kind==='deal'&&age<3000)over=scene('Get ready',Math.ceil((3000-age)/1000))
  if(s.kind==='deal'&&age>=3000&&age<4400&&dealStart!==s.start){
   dealStart=s.start
   positions.forEach(([x,y],i)=>{
    for(let j=0;j<7;j++){
     const el=document.createElement('div')
     el.style.cssText='position:absolute;top:330px;left:620px'
     el.innerHTML=card(null,62)
     $('effects').append(el)
     el.animate?.([{transform:'scale(.9)'},{transform:'translate('+(x-650)+'px,'+(y-390)+'px) rotate(13deg)'}],{duration:220,delay:(j*positions.length+i)*18,fill:'backwards'}).finished.then(()=>el.remove()).catch(()=>{})
     setTimeout(()=>el.remove(),1450)
    }
   })
   ping(680)
  }
  if(s.kind==='ace'&&age<1600)over=scene('New suit',symbols[g.activeSuit]+' '+g.activeSuit)
  if(t.ranks&&g.phase==='PLAYING'&&g.turnNumber>0&&g.turnNumber%12===0&&!data.deadline&&data.board.length&&now()-turnTime<2200)over=leaders()
  if(changed)turnTime=now()
  if(g.phase==='MATCH_OVER'){
   label='Match complete'
   const reel=s.reel||[],title=esc(s.title||g.players.find(x=>x.id===g.matchWinnerId)?.name||'Winner')
   if(age<4100)msg='Photo finish　·　'+esc(s.photo?.find(x=>x.can)?.name||'')+(s.photo?.some(x=>x.can)?' could have finished next':'')
   else if(age<8800)over=replay(g.last,'Winning play  /  Slow motion')
   else if(age<12500)over=scene('Winning card',title,'<div style="display:grid;place-items:center">'+card(g.discardTop,225)+'<div class="sig">'+esc(s.signer||title)+'</div></div>')
   else if(age<17300){
    if(previousWinner!==s.start){previousWinner=s.start;party()}
    const sorted=g.players.slice().sort((a,b)=>a.cardCount-b.cardCount).slice(0,3)
    over=scene('Match winner','♛ '+title,'<p>Fewest cards remaining</p><div class="pair" style="align-items:flex-end">'+[1,0,2].filter(i=>sorted[i]).map(i=>'<div class="panel" style="width:270px;height:'+(245-i*49)+'px"><small>'+sorted[i].cardCount+' left</small><h2>'+esc(sorted[i].name)+'</h2></div>').join('')+'</div>')
   }else if(age<17300+reel.length*3300)over=replay(reel[Math.floor((age-17300)/3300)],'Match highlights')
   else if(age<22500+reel.length*3300&&data.awards.length)over=scene('Match awards','Table honours','<div class="panel">'+data.awards.map(a=>row(esc(a.title),esc(a.player||a.playerName))).join('')+'</div>')
   else over=leaders()
  }
 }else{
  label='Lobby';msg=data.seats.length+' / 8 seated';lastTurn=''
  let cycle=Math.floor(now()/9000)%3
  if(data.countdown)stage=scene('Blackjack starts in',Math.max(1,Math.ceil((data.countdown-now())/1000)))
  else if(arrived&&now()-arrivalTime<2400)stage=scene('Joining the table',arrived)
  else if(data.tables.length||mode==='arcade')stage=arcade()
  else if(cycle===1&&data.board.length)stage=leaders()
  else if(cycle===2&&data.highlights.length)stage=replay(data.highlights[Math.floor(now()/3500)%data.highlights.length],'Tonight’s highlights')
  else stage=scene('Scan to join  /  '+data.code,'Take a seat','<div class="pair"><div class="panel" style="width:355px"><img src="/arena-qr?room='+data.code+'" alt="Enter room code"><h2>'+data.code+'</h2></div><div class="panel" style="width:590px;gap:4px">'+data.seats.map(x=>'<div class="row" style="width:510px;padding:4px">'+esc(x.name)+badge(x.connected?'Ready':'Offline')+'</div>').join('')+'</div></div><p>'+esc(location.host)+'</p>')
 }
 if(stage&&(!key||lastView!==key))put('stage',stage)
 lastView=key
 if(mode==='night')over=leaders(true)
 if(mode==='board'&&dt<7000)over=leaders()
 if(mode==='stats'&&dt<7000)over=stats(g)
 if(mode==='replay'&&dt<4200)over=replay(g?.last||data.highlights.at(-1),'Instant replay')
 if(mode==='highlights'){
  const list=g?.scene?.reel||g?.reel||data.highlights
  if(dt<Math.max(1,list.length)*3300)over=replay(list[Math.floor(dt/3300)],'Highlights')
 }
 if(mode==='live'&&dt<500)over=''
 if(t.pause){
  over=t.resume?scene('Resuming in',Math.max(1,Math.ceil((t.resume-now())/1000))):((Math.floor((now()-t.pause)/5300)%2)?stats(g):scene('Intermission','Play is paused','<p>'+name(g.players[g.currentPlayerIndex].id)+' to play'+(t.remaining!=null?'　·　'+Math.ceil(t.remaining/1000)+'s left':'')+'</p>'))
 }
 if(over!==lastOverlay){$('layer').innerHTML=over;lastOverlay=over}
 put('stamp',label);put('news',msg);put('clock',clock)
}
let lastOverlay='',turnTime=0,dealStart=0
setInterval(draw,220)


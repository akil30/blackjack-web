(function (){
function makeArray(list,map){var out=[];for(var i=0;i<list.length;i++)out.push(map(list[i],i));return out}
function indexWhere(list,test){for(var i=0;i<list.length;i++)if(test(list[i]))return i;return -1}
'use strict'
var $=function (id){return document.getElementById(id);}, cache={},put=function (id,h){if(cache[id]!==h){$(id).innerHTML=h;cache[id]=h}}
var esc=function (x){return String(x==null?'':x).replace(/[&<>"']/g,function (c){return '&#'+c.charCodeAt(0)+';';});}
var colors=['#11634e','#854926','#194973','#802b43','#563579','#36454b'],teams=['#3284cc','#ce5342','#238660','#b39528']
var symbols={DIAMONDS:'♦',HEARTS:'♥',CLUBS:'♣',SPADES:'♠'}
var games=['Snap','Higher or Lower','Pass the Bomb','Memory Match','Closest to 21','Card Wars','Reaction Test','Find the Ace','Fastest Finger','Stop the Clock','Last Second',"What’s Your Move?",'Memory Master','Lobby Darts','Mixed series','Beat the Rhythm','Red Light, Green Light',"Don’t Tap!",'Bank or Bust','Stick or Switch','Old Maid']
var parts=location.hash.slice(1).split('.'),watchRoom=parts[0],watch=parts[1]
var addr={get:function (){var match=/[?&]room=([a-z0-9]+)/i.exec(location.search);return match?match[1]:''}}
var socket,data,offset=0,positions=[],lastTurn='',lastView='',effect=0,pulse=0,start=0,mode='',arrived='',arrivalTime=0,seen=[],ctx,playlist=[],song=0,hide,quit=false,previousWinner=''

var now=function (){return Date.now()+offset;}
var scene=function (label,title,body){if(body===undefined)body='';return '<div class="scene"><small>'+label+'</small><h1>'+title+'</h1>'+body+'</div>';}
var row=function (a,b){return '<div class="row"><span>'+a+'</span><b>'+b+'</b></div>';}
var badge=function (n){return '<span style="color:#ffda92">'+n+'</span>';}
var name=function (id){return esc((data.seats.filter(function (p){return p.id===id;})[0]||{}).name||'Player');}
function card(c,w,cls,style){if(w===undefined)w=108;if(cls===undefined)cls='';if(style===undefined)style='';
 var pair=Array.isArray(c)?c:[c&&c.rank,c&&c.suit],rank=pair[0],suit=pair[1]
 return '<div class="card '+(c?(['HEARTS','DIAMONDS'].indexOf(suit)>=0?'red':''):'back')+' '+cls+'" style="width:'+w+'px;height:'+(w*1.42)+'px;font-size:'+(w*.45)+'px;--w:'+w+'px;'+style+'">'+(c?'<em style="font-size:'+(w*.22)+'px">'+esc(rank)+symbols[suit]+'</em>'+symbols[suit]:'♠')+'</div>'
}
function audio(){if(!watch&&window.announcer){if(!data)announcer.prepare();else announcer.unlock()}
 $('soundPrompt').hidden=true;
 try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();ctx.resume();$('sound').textContent='Sound ready'}catch(err){}}
function ping(freq){
 if(!ctx||!data||!data.settings.sound)return
 var osc=ctx.createOscillator(),gain=ctx.createGain()
 osc.frequency.value=freq;gain.gain.value=.055;gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.3)
 osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.32)
}
var music=$('player')
function play(){if(!music.src)return;var playing=music.play();if(playing&&playing.catch)playing.catch(function (){$('music').textContent='Click to play music';tools()})}
function next(){if(!playlist.length)return;song=(song+1)%playlist.length;music.src=playlist[song];play()}
$('files').onchange=function (e){playlist.forEach(function (url){return URL.revokeObjectURL(url);});playlist=makeArray(e.target.files,function (f){return URL.createObjectURL(f);});song=-1;next()}
music.onended=next;music.volume=.4
$('music').onclick=function (){return music.paused?play():music.pause();}
$('sound').onclick=audio
$('full').onclick=function (){var doc=document.documentElement;var f=doc.requestFullscreen||doc.webkitRequestFullscreen||doc.webkitRequestFullScreen;if(f)f.call(doc)}
$('exit').onclick=function (){quit=true;if(socket)socket.close();location.assign(watch?'/':'/tv')}
function tools(){if(watch)return;$('tools').className='visible';clearTimeout(hide);hide=setTimeout(function (){return $('tools').className='';},3500)}
document.onmousemove=tools;document.ontouchstart=tools
$('skip').onclick=function (){audio();$('splash').hidden=true}
setTimeout(function (){$('splash').hidden=true;if(!watch&&!ctx)$('soundPrompt').hidden=false;},2700)
$('soundPrompt').onclick=audio;
if(watch){$('soundPrompt').hidden=true;$('tools').hidden=true;$('tools').style.display='none';$('splash').hidden=true}
function pairing(pin){
 $('news').textContent='Open '+location.host+' on your phone  •  Select Arena in your room'
 put('stage',scene('Big screen  /  Connect a room','Bring the table to your TV',
 '<div class="pair"><div class="panel"><small>Start from your phone</small><img src="/arena-qr?pin='+pin+'" alt="Use the TV code instead"><p>Scan, then create or join as host</p></div>'+
 '<div class="panel"><small>TV pairing code</small><h2 style="font-size:57px;letter-spacing:7px">'+pin+'</h2><p>Enter this on the host’s phone<br>or send a request to your room</p><form id="ask"><input id="code" required placeholder="Room" maxlength="6"> <button class="primary">Request</button></form></div></div><p id="notice">'+(addr.get('room')?'Waiting for host approval…':'Only the host can connect a TV.')+'</p>'))
 $('ask').onsubmit=function (e){e.preventDefault();location.replace('/tv?room='+encodeURIComponent($('code').value.trim().toUpperCase()))}
}
function connect(){
 if(!window.WebSocket)return
 socket=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/arena')
 socket.onopen=function (){return socket.send(JSON.stringify({room:watchRoom||addr.get('room')||'',watch:watch}));}
 socket.onmessage=function (e){
  var d=JSON.parse(e.data)
  if(d.pin){pairing(d.pin);return}
  if(data&&(!data.game!==!d.game||d.game&&d.game.scene&&d.game.scene.kind==='deal'&&(data.game&&data.game.scene&&data.game.scene.start)!==d.game.scene.start))mode=''
  offset=d.now-Date.now();data=d
  if(!watch&&d.settings.voice&&!d.settings.voice.enabled)$('soundPrompt').hidden=true;
  if(window.announcer&&!watch)announcer.update(d.settings,d.now,true,music)
  d.seats.forEach(function (p){if(seen.indexOf(p.id)<0){if(seen.length&&!d.game){arrivalTime=now();arrived=esc(p.name)}seen.push(p.id)}})
  $('room').textContent=d.code
  $('tv').style.setProperty('--felt',colors[d.settings.theme])
  var act=d.settings.pulse
  if(act&&pulse!==act.time){
   pulse=act.time
   if(now()-pulse<4500||['night','arcade'].indexOf(act.kind)>=0){
    if(act.kind==='music')$('music').click()
    else if(act.kind==='song')next()
    else if(act.kind==='volume'){if(window.announcer)announcer.music(act.value/100);else music.volume=act.value/100}
    else if(['party','fireworks'].indexOf(act.kind)>=0)party(act.kind==='fireworks')
    else{mode=act.kind;start=pulse}
   }
  }
  draw()
  var fx=d.settings.effect
  if(fx&&effect!==fx.time){effect=fx.time;if(now()-effect<2800)react(fx)}
 }
 socket.onclose=function (){
  if(window.announcer)announcer.clear();if(quit)return
  data=null;lastView='';mode='';put('layer','');put('room','');put('news','')
  put('stage',scene('Blackjack Arena',watch?'Broadcast ended':'Screen disconnected',watch?'<p>Return to your hand and reopen Watch Arena.</p>':'<p>Getting a new pairing code…</p>'))
  if(!watch)setTimeout(function (){return location.replace('/tv');},3200)
 }
}
connect()
window.arenaLoaded=!!socket
setInterval(function (){if(socket&&socket.readyState===1)socket.send('ping')},18000)
function removeLater(el){return function (){if(el.parentNode)el.parentNode.removeChild(el)}}
function particle(mark,x,y,x2,y2,duration,delay,size){if(delay===undefined)delay=0;if(size===undefined)size=55;
 var el=document.createElement('div');el.textContent=mark;el.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;font-size:'+size+'px'
 $('effects').appendChild(el)
 if(el.animate)el.animate([{transform:'scale(.5)'},{transform:'translate('+(x2-x)/2+'px,'+((y2-y)/2-120)+'px) rotate(-25deg)',offset:.4},{transform:'translate('+(x2-x)+'px,'+(y2-y)+'px) scale(1.25)',offset:.75},{transform:'translate('+(x2-x)+'px,'+(y2-y)+'px) scale(1.6)',opacity:0}],{duration:duration,delay:delay,fill:'both'})
 setTimeout(function (){return el.parentNode&&el.parentNode.removeChild(el);},duration+delay+50)
}
function party(fire){if(fire===undefined)fire=false;
 for(var i=0;i<65;i++){
  var x=Math.random()*1440
  particle(fire?'✨':['🎊','✦','🎉'][i%3],fire?(i%2?300:1100):x,fire?420:-45,x,fire?Math.random()*730:865,1900+Math.random()*900,i*18,25)
 }
 ping(860)
}
function react(f){
 var g=data.game;if(!g)return
 var target=positions[indexWhere(g.players,function (p){return p.id===f.target;})],from=positions[indexWhere(g.players,function (p){return p.id===f.sender;})]
 if(!target||!from)return
 if(f.index===11)put('effects','')
 if(f.index===6)party()
 particle(['🍅','🥚','🐌','😂','👏','👀','🎉','👑','💩','🧊','🔥','🧽'][f.index],from[0],from[1],target[0]-30,target[1]-65,f.index===2?3600:1750,0,76)
 if(f.index<2)for(var i=0;i<12;i++)particle(f.index?'🟡':'🔴',target[0],target[1],target[0]+Math.random()*170-85,target[1]+Math.random()*100,720,1210,15)
 ping(310)
}
function table(g,change){
 var p=g.players[g.currentPlayerIndex],n=g.players.length,final=g.phase!=='PLAYING',s=g.activeSuit,next=g.players[g.nextPlayerIndex],t=data.settings
 positions=g.players.map(function (_,i){var a=i*Math.PI*2/n;return [720-566*Math.sin(a),410+233*Math.cos(a)]})
 var actor=positions[indexWhere(g.players,function (x){return x.id===g.lastActorId;})]||[720,386]
 var scale=t.camera===2&&g.pendingDrawCount?1.17:1
 var h='<div id="felt"></div><div id="turn">'+(final?esc(g.scene.title||'Round complete'):esc(p.name).toUpperCase()+'’S TURN')+'<span>'+(final?'All hands revealed':(g.direction===1?'↻':'↺')+'　Next · '+esc(next&&next.name))+'</span></div>'
 h+='<div id="centre" style="transform:translate(-50%,-50%) scale('+scale+')">'+card(null)+card(g.discardTop,110,'played'+(change?' fly':''),'--dx:'+(actor[0]-790)+'px;--dy:'+(actor[1]-386)+'px')+'</div>'
 h+='<div class="suit '+(['HEARTS','DIAMONDS'].indexOf(s)>=0?'redSuit':'')+'">'+(symbols[s]||'')+' '+esc(s)+'</div>'
 if(g.pendingDrawCount||g.pendingSkipCount)h+='<div class="penalty">'+(g.pendingDrawCount?'+'+g.pendingDrawCount:'Skip '+g.pendingSkipCount)+'</div>'
 return h+g.players.map(function (x,i){
  var l=positions[i][0],y=positions[i][1],a=x===p&&!final,m=final?x.cardCount:Math.min(10,x.cardCount),color=teams[x.teamId]||['#995f36','#3f7772','#79639a','#9e4e69'][i%4]
  var fan=makeArray({length:m},function (_,k){return card(final?x.hand[k]:null,55,'','transform:translateX(-50%) rotate('+((k-(m-1)/2)*Math.min(15,108/m))+'deg)');}).join('')
  var flag=x.isEliminated?'OUT':!x.connected?'OFFLINE':x.hasKnocked?'KNOCKING':x.relayStatus||''
  return '<div class="seat '+(a?'active':'')+'" style="left:'+l+'px;top:'+y+'px;--avatar:'+color+';transform:translate(-50%,-50%) scale('+(a&&t.camera===1?1.16:1)+')"><div class="fan '+(final?'show':'')+'">'+fan+'</div><div class="tag"><i>'+esc(x.name.slice(0,1))+'</i><span>'+esc(x.name)+'</span><b>'+x.cardCount+'</b></div>'+(flag?'<div class="alert">'+esc(flag)+'</div>':'')+'</div>'
 }).join('')
}
function leaders(night){if(night===undefined)night=false;
 return scene(night?'End of the evening':'Room '+data.code,night?'Tonight’s results':'Leaderboard','<div class="panel">'+(data.board.slice(0,8).map(function (tuple0,i){var x=tuple0[0];var w=tuple0[1];return row((i+1)+'　'+esc(x),w+' wins');}).join('')||'Waiting for the first winner')+'</div>'+(night?'<p>'+data.matches+' matches　·　'+data.cards+' cards played　·　'+Math.floor((now()-data.since)/60000)+' min</p>':''))
}
function stats(g){
 return g?scene('This match','Table statistics','<div class="panel">'+g.stats.map(function (x){return row(esc(x.name),x.played+' played　'+x.drawn+' drawn');}).join('')+'</div>'):leaders()
}
function replay(ev,title){
 if(!ev)return scene('Instant replay','Waiting for a play')
 return scene(title,esc(ev.name),'<p>'+esc(ev.title||ev.action)+'</p><div style="display:flex;justify-content:center;margin-top:32px">'+(ev.cards.length?ev.cards.map(function (c,i){return card(c,Math.min(175,920/ev.cards.length),'','margin-left:-15px;animation:replay 1.35s '+(i*1.8/ev.cards.length)+'s both');}).join(''):'<h2>'+esc(ev.gain?'Picked up '+ev.gain+' cards':ev.event)+'</h2>')+'</div>')
}
function arcade(){
 var t=data.settings,all=data.tables,len=all.length,k=t.layout===0?Math.floor(now()/6000)%len:t.table%len
 if(!len)return scene('Lobby arcade','Waiting for players','<p>Open the arcade on a phone to start a game.</p>')
 var list=makeArray({length:Math.min(len,[1,1,2,4][t.layout])},function (_,i){return all[(k+i)%len];})
 return scene('Lobby arcade  •  Live scores',list.length===1?games[list[0].game]:'Around the arcade','<div class="tiles '+(list.length===1?'single':'')+'">'+list.map(function (x){
  var rows=x.scores.slice().sort(function (a,b){return b[1]-a[1];}),count=list.length>2?3:8
  return '<div class="tile panel"><h2>'+esc(games[x.game])+'</h2><small>'+esc(x.phase)+' · Round '+x.round+'</small>'+rows.slice(0,count).map(function (tuple0){var id=tuple0[0];var s=tuple0[1];var p=tuple0[2];return row(name(id),s+' score　'+p+' pts');}).join('')+'</div>'
 }).join('')+'</div>')
}
function draw(){
 if(!data)return
 var g=data.game,t=data.settings,s=g&&g.scene,dt=now()-start,age=now()-(s&&s.start||0)
 var over='',stage='',msg='',label='',clock='',key=''
 if(g){
  var stamp=[g.roundNumber,g.turnNumber,g.discardTop&&g.discardTop.id].join('-')
  var changed=stamp!==lastTurn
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
   positions.forEach(function (tuple0,i){var x=tuple0[0];var y=tuple0[1];
    for(var j=0;j<7;j++){
     var el=document.createElement('div')
     el.style.cssText='position:absolute;top:330px;left:620px'
     el.innerHTML=card(null,62)
     $('effects').appendChild(el)
     if(el.animate)el.animate([{transform:'scale(.9)'},{transform:'translate('+(x-650)+'px,'+(y-390)+'px) rotate(13deg)'}],{duration:220,delay:(j*positions.length+i)*18,fill:'backwards'})
     setTimeout(removeLater(el),1450)
    }
   })
   ping(680)
  }
  if(s.kind==='ace'&&age<1600)over=scene('New suit',symbols[g.activeSuit]+' '+g.activeSuit)
  if(t.ranks&&g.phase==='PLAYING'&&g.turnNumber>0&&g.turnNumber%12===0&&!data.deadline&&data.board.length&&now()-turnTime<2200)over=leaders()
  if(changed)turnTime=now()
  if(g.phase==='MATCH_OVER'){
   label='Match complete'
   var reel=s.reel||[],title=esc(s.title||(g.players.filter(function (x){return x.id===g.matchWinnerId;})[0]||{}).name||'Winner')
   if(age<4100)msg='Photo finish　·　'+esc(((s.photo||[]).filter(function (x){return x.can;})[0]||{}).name||'')+((s.photo||[]).some(function (x){return x.can;})?' could have finished next':'')
   else if(age<8800)over=replay(g.last,'Winning play  /  Slow motion')
   else if(age<12500)over=scene('Winning card',title,'<div style="display:grid;place-items:center">'+card(g.discardTop,225)+'<div class="sig">'+esc(s.signer||title)+'</div></div>')
   else if(age<17300){
    if(previousWinner!==s.start){previousWinner=s.start;party()}
    var sorted=g.players.slice().sort(function (a,b){return a.cardCount-b.cardCount;}).slice(0,3)
    over=scene('Match winner','♛ '+title,'<p>Fewest cards remaining</p><div class="pair" style="align-items:flex-end">'+[1,0,2].filter(function (i){return sorted[i];}).map(function (i){return '<div class="panel" style="width:270px;height:'+(245-i*49)+'px"><small>'+sorted[i].cardCount+' left</small><h2>'+esc(sorted[i].name)+'</h2></div>';}).join('')+'</div>')
   }else if(age<17300+reel.length*3300)over=replay(reel[Math.floor((age-17300)/3300)],'Match highlights')
   else if(age<22500+reel.length*3300&&data.awards.length)over=scene('Match awards','Table honours','<div class="panel">'+data.awards.map(function (a){return row(esc(a.title),esc(a.player||a.playerName));}).join('')+'</div>')
   else over=leaders()
  }
 }else{
  label='Lobby';msg=data.seats.length+' / 8 seated';lastTurn=''
  var cycle=Math.floor(now()/9000)%3
  if(data.countdown)stage=scene('Blackjack starts in',Math.max(1,Math.ceil((data.countdown-now())/1000)))
  else if(arrived&&now()-arrivalTime<2400)stage=scene('Joining the table',arrived)
  else if(data.tables.length||mode==='arcade')stage=arcade()
  else if(cycle===1&&data.board.length)stage=leaders()
  else if(cycle===2&&data.highlights.length)stage=replay(data.highlights[Math.floor(now()/3500)%data.highlights.length],'Tonight’s highlights')
  else stage=scene('Scan to join  /  '+data.code,'Take a seat','<div class="pair"><div class="panel" style="width:355px"><img src="/arena-qr?room='+data.code+'" alt="Enter room code"><h2>'+data.code+'</h2></div><div class="panel" style="width:590px;gap:4px">'+data.seats.map(function (x){return '<div class="row" style="width:510px;padding:4px">'+esc(x.name)+badge(x.connected?'Ready':'Offline')+'</div>';}).join('')+'</div></div><p>'+esc(location.host)+'</p>')
 }
 if(stage&&(!key||lastView!==key))put('stage',stage)
 lastView=key
 if(mode==='night')over=leaders(true)
 if(mode==='board'&&dt<7000)over=leaders()
 if(mode==='stats'&&dt<7000)over=stats(g)
 if(mode==='replay'&&dt<4200)over=replay((g&&g.last)||data.highlights[data.highlights.length-1],'Instant replay')
 if(mode==='highlights'){
  var list=(g&&g.scene&&g.scene.reel)||(g&&g.reel)||data.highlights
  if(dt<Math.max(1,list.length)*3300)over=replay(list[Math.floor(dt/3300)],'Highlights')
 }
 if(mode==='live'&&dt<500)over=''
 if(t.pause){
  over=t.resume?scene('Resuming in',Math.max(1,Math.ceil((t.resume-now())/1000))):((Math.floor((now()-t.pause)/5300)%2)?stats(g):scene('Intermission','Play is paused','<p>'+name(g.players[g.currentPlayerIndex].id)+' to play'+(t.remaining!=null?'　·　'+Math.ceil(t.remaining/1000)+'s left':'')+'</p>'))
 }
 if(over!==lastOverlay){$('layer').innerHTML=over;lastOverlay=over}
 put('stamp',label);put('news',msg);put('clock',clock)
}
var lastOverlay='',turnTime=0,dealStart=0
setInterval(draw,220)


})();
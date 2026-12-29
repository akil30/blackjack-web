(function (){
function makeArray(list,map){var out=[];for(var i=0;i<list.length;i++)out.push(map(list[i],i));return out}
function indexWhere(list,test){for(var i=0;i<list.length;i++)if(test(list[i],i))return i;return -1}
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
var mediaReady=false,master=true,fxGain,waitingTest=false
function ready(){return ctx&&(!ctx.state||ctx.state==='running')}
function soundStatus(){
 var prompt=$('soundPrompt'),show=!watch&&master&&!mediaReady&&!ready()&&$('splash').hidden
 if(show&&prompt.hidden&&document.activeElement!==$('code')){prompt.hidden=false;prompt.focus()}
 prompt.hidden=!show
 $('skip').textContent=ready()||!master?'Enter Arena':'Enter Arena · Enable sound'
 $('sound').textContent=!master?'TV muted':(ready()||mediaReady)?'Sound ready':'Enable sound'
 if(waitingTest&&ready()&&master){waitingTest=false;ping(660,'test');setTimeout(function(){ping(990,'test')},180)}
}
function audio(){
 if(watch||!master)return
 if(window.announcer){if(!data)announcer.prepare();else announcer.unlock()}
 try{
  if(!window.AudioContext&&!window.webkitAudioContext&&window.announcer){
   announcer.enableMedia(function(ok){mediaReady=ok;soundStatus()})
  }else if(!ctx){
   ctx=(window.announcer&&announcer.context())||new (window.AudioContext||window.webkitAudioContext)()
   fxGain=ctx.createGain();fxGain.connect(ctx.destination)
   ctx.onstatechange=soundStatus
  }
  if(ctx&&!ready()&&ctx.resume){var r=ctx.resume();if(r&&r.then)r.then(soundStatus,soundStatus)}
 }catch(e){}
 soundStatus()
}
function ping(freq,kind){
 if(!master||!ready()||!fxGain||!data||watch)return
 if(kind!=='test'&&(kind==='reaction'?data.settings.reactionSound===false:!data.settings.sound))return
 var osc=ctx.createOscillator(),gain=ctx.createGain()
 osc.frequency.value=freq;gain.gain.value=.055;gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.3)
 osc.connect(gain);gain.connect(fxGain);osc.start();osc.stop(ctx.currentTime+.32)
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
$('skip').onclick=function (){$('splash').hidden=true;audio()}
setTimeout(function (){$('splash').hidden=true;soundStatus();},2700)
$('soundPrompt').onclick=audio;
document.addEventListener('keydown',function(e){
 if((e.keyCode===13||e.key==='Enter')&&!$('soundPrompt').hidden&&!/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();audio()}
})
if(!watch)audio()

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
  master=!watch&&d.settings.master!==false
  music.muted=!master
  if(fxGain)fxGain.gain.value=master?1:0
  if(!master)waitingTest=false
  soundStatus()
  if(window.announcer&&!watch)announcer.update(d.settings,d.now,master,music)
  d.seats.forEach(function (p){if(seen.indexOf(p.id)<0){if(seen.length&&!d.game){arrivalTime=now();arrived=esc(p.name)}seen.push(p.id)}})
  $('room').textContent=d.code
  $('tv').style.setProperty('--felt',colors[d.settings.theme])
  var act=d.settings.pulse
  if(act&&pulse!==act.time){
   pulse=act.time
   if(now()-pulse<4500||['night','arcade'].indexOf(act.kind)>=0){
    if(act.kind==='testTV'){waitingTest=master&&!!ctx;if(master&&!ctx&&window.announcer)announcer.sample();soundStatus()}
    else if(act.kind==='music')$('music').click()
    else if(act.kind==='song')next()
    else if(act.kind==='volume'){if(window.announcer)announcer.music(act.value/100);else music.volume=act.value/100}
    else if(['party','fireworks'].indexOf(act.kind)>=0)party(act.kind==='fireworks')
    else{mode=act.kind;start=pulse}
   }
  }
  draw()
  updateFx(d)
  var batch=d.settings.effects||[d.settings.effect];
  var keep={};
  batch.forEach(function(fx){
   if(!fx||now()-fx.time>2800)return;
   var key=fx.sender+'-'+fx.time;
   keep[key]=true;
   if(!shown[key]&&!d.settings.pause)react(fx)
  });
  shown=keep;
 }
 socket.onclose=function (){
  if(window.announcer)announcer.clear();if(quit)return
  resetFx();lastFrame=null;data=null;lastView='';mode='';put('layer','');put('room','');put('news','')
  put('stage',scene('Blackjack Arena',watch?'Broadcast ended':'Screen disconnected',watch?'<p>Return to your hand and reopen Watch Arena.</p>':'<p>Getting a new pairing code…</p>'))
  if(!watch)setTimeout(function (){return location.replace('/tv');},3200)
 }
}
connect()
window.arenaLoaded=!!socket
setInterval(function (){if(socket&&socket.readyState===1)socket.send('ping')},18000)
// TV effects use a single clock, no Web Animations API or emoji fonts.
var quality=1,jobs=[],ticker=0,lastFrame=null,shown={};
var sin=Math.sin,pi=Math.PI;
function remove(el){if(el&&el.parentNode)el.parentNode.removeChild(el)}
function resetFx(){
 clearTimeout(ticker);ticker=0;jobs=[];
 $('effects').innerHTML='';$('stage').style.left='0px';$('stage').style.top='0px';
 $('tension').className='';
}
function stepFx(){
 ticker=0;
 var ts=Date.now(),i=jobs.length;
 while(i--){
  var j=jobs[i],u=(ts-j.start)/j.duration;
  if(u<0)continue;
  if(u<1&&j.el.parentNode){
   try{j.paint(j.el,u);continue}catch(err){}
  }
  remove(j.el);jobs.splice(i,1)
 }
 if(jobs.length)ticker=setTimeout(stepFx,[16,32,55][quality]||55)
}
function anim(html,duration,paint,delay,style,cls){
 if(quality===3)return;
 var el=document.createElement('div');
 el.className='motion '+(cls||'');
 el.style.cssText='position:absolute;top:0;left:0;opacity:0;pointer-events:none;'+(style||'');
 el.innerHTML=html;
 var lag=delay||0;
 setTimeout(function(){remove(el)},lag+duration+120);
 $('effects').appendChild(el);
 jobs.push({el:el,start:Date.now()+lag,duration:duration,paint:paint});
 if(!ticker)ticker=setTimeout(stepFx,0)
}
function move(el,x,y,scale,rotation,opacity){
 var transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,-50%) rotate('+(rotation||0)+'deg) scale('+scale+')';
 el.style.webkitTransform=el.style.transform=transform;
 el.style.opacity=opacity==null?1:Math.min(1,Math.max(0,opacity))
}
function graphic(body,size){
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 100 100" style="display:block"><g stroke="#402b21" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">'+body+'</g></svg>'
}
function path(d,c){return '<path d="'+d+'" fill="'+c+'"/>'}
function dot(x,y,r,c){return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'}
function art(i){
 var ink='#33221b',gold='#ffcc41',ice='#74deff',hand='#a25a35',a='';
 switch(i){
 case 0:a=dot(50,54,39,'#ef352e')+path('M50 25L24 12L41 32L25 38L51 34L69 45L62 31L78 19L55 24L55 7Z','#63af37')+path('M25 55Q26 45 33 43','none');break;
 case 1:a=path('M50 5C17 5 1 96 50 96C99 96 83 5 50 5Z','#ffdfa6')+path('M50 8C21 14 14 81 42 88C77 96 83 20 50 8Z','#fffdf4')+'<path d="M32 49Q35 30 46 23" fill="none" stroke="#fff" stroke-width="7"/>';break;
 case 2:a=path('M4 84Q35 70 56 71Q65 64 70 40Q96 33 94 62L83 86Z','#b3d267')+dot(35,52,29,'#f99347')+path('M34 54Q36 41 46 51C54 68 21 74 18 53Q17 29 44 31M76 43L70 22M88 44L93 24','none')+dot(70,19,6,'white')+dot(93,21,5,'white');break;
 case 3:a=dot(50,50,43,gold)+path('M18 41Q29 22 41 41M59 41Q70 22 82 41','none')+path('M19 53Q50 64 81 53Q48 112 19 53Z',ink)+path('M31 69Q50 62 66 70Q48 93 31 69Z','#ff8489')+path('M13 43Q-7 66 12 67Q24 66 13 43M87 43Q68 66 87 67Q106 66 87 43',ice);break;
 case 4:a=path('M11 53L24 49L40 12Q49 9 46 22L38 44L60 14Q70 11 65 24L46 61L37 86L14 73Z','#eb9546')+path('M34 80L30 52Q32 44 41 55L48 63L73 26Q81 18 82 28L65 57L86 37Q97 33 91 48L74 76L55 94Z',gold)+path('M33 12L28 4M18 23L7 18M67 6L73 1','none');break;
 case 5:a=dot(27,52,23,'white')+dot(74,52,23,'white')+dot(35,53,12,ink)+dot(82,53,12,ink)+dot(38,48,4,'white')+dot(85,48,4,'white');break;
 case 6:a=path('M9 90L26 31L68 75Z',gold)+path('M19 63L34 84L45 81L22 52Z','#e95c64')+path('M38 32Q35 4 57 12M62 56Q93 38 95 63M55 42L79 16','none')+dot(84,12,6,ice)+dot(88,77,5,gold);break;
 case 7:a=path('M7 24L30 45L50 10L70 45L93 24L82 81H18Z',gold)+path('M17 70H84V84H17Z','#f59929')+path('M50 42L59 54L50 66L41 54Z','#dc3148')+dot(7,22,5,gold)+dot(50,10,6,gold)+dot(93,22,5,gold);break;
 case 8:a=path('M14 87Q-3 74 19 59Q9 43 33 38Q29 24 50 22L45 7Q73 11 69 38Q93 44 82 59Q103 77 86 87Z','#874228')+dot(36,53,9,'white')+dot(64,53,9,'white')+dot(36,53,3,ink)+dot(64,53,3,ink)+path('M37 71Q50 83 63 71','none');break;
 case 9:a=path('M9 26L58 6L91 24V76L42 95L9 76Z',ice)+path('M9 26L42 46L91 24L58 6Z','#dfffff')+path('M42 46V95L91 76V24Z','#46a6eb')+path('M49 55L76 42M49 67L64 59','none');break;
 case 10:a=path('M50 96Q-3 83 26 27L36 47Q60 27 49 3Q77 19 70 45L82 34Q104 86 50 96Z','#ef4625')+path('M50 95Q20 80 44 52L48 65L60 43Q81 78 50 95Z',gold);break;
 case 11:a=path('M8 30L86 18L94 70L16 83Z','#24a78b')+path('M6 23L86 11L93 56L13 70Z',gold)+dot(22,36,6,'#e2a32b')+dot(51,47,7,'#e2a32b')+dot(73,27,4,'#e2a32b');break;
 case 12:a=path('M21 96L18 74Q6 68 7 52V30Q7 20 20 23Q24 9 38 14Q44 4 58 11Q71 5 78 17L83 45Q99 48 89 68L79 77L82 96',hand)+path('M21 24L23 44M38 16L41 41M58 13L59 39M82 45Q76 34 48 43Q34 54 51 61L66 60Q51 65 54 78M14 51Q23 60 28 47Q33 57 42 50','none');break;
 }
 return graphic(a,i===12?138:92)
}
function burst(x,y,c,count,delay){
 var n=Math.max(3,Math.floor(count*[1,.56,.25][quality]));
 for(var i=0;i<n;i++)(function(a,r){
  anim('',810,function(el,u){move(el,x+Math.cos(a)*r*u,y+sin(a)*r*u+100*u*u,1-u*.7,u*360,2-2*u)},delay,'width:13px;height:15px;border-radius:60%;background:'+c)
 })(i*2*pi/n,70+100*Math.random())
}
function party(fire){
 if(quality===3)return;
 var palette=['#ffcc41','#fb727b','#61f6ba','#fff','#a6adff'];
 if(fire){
  for(var k=0;k<4;k++)burst(270+k*306,160+Math.random()*220,palette[k],26,k*240)
 }else for(var i=0;i<[60,32,14][quality];i++)(function(x,c,d){
  anim('',2400,function(el,u){move(el,x+sin(10*u)*64,880*u-35,1,720*u,5-5*u)},d,'width:12px;height:24px;background:'+c)
 })(Math.random()*1440,palette[i%5],i*17)
 ping(860)
}
function react(f){
 var g=data.game;if(!g||quality===3)return;
 var target=positions[indexWhere(g.players,function(p){return p.id===f.target})],from=positions[indexWhere(g.players,function(p){return p.id===f.sender})];
 if(!target||!from)return;
 var i=f.index,x=target[0],y=target[1]+24,dx=x-from[0],dy=y-from[1],duration=i===2?2100:700;
 anim(art(i),duration,function(el,u){
  move(el,from[0]+dx*u+(!dx?90*sin(pi*u):0),from[1]+24+dy*u-Math.min(150,from[1]*.6,target[1]*.6)*4*u*(1-u),.78+.32*sin(pi*u),i<2?330*u:15*sin(u*10))
 },0,'','throw')
 if(i<2){
  var color=i?'#fff9e9':'#ee3826',splatter=path('M12 45Q1 34 28 35L18 14L42 30L50 6L59 32L87 16L75 37Q108 40 74 53Q68 59 68 78Q63 92 59 74L58 62L44 64L41 89Q34 100 31 83L29 60L8 69L21 53Z',color)+(i?dot(48,45,18,'#ffb416')+dot(41,39,5,'#fff1a0'):'')
  anim(graphic(splatter,133),1750,function(el,u){move(el,x,y+u*25,Math.min(1,u*10+.6),0,(1-u)*3)},duration,'','splat target'+f.target)
  burst(x,y,i?'#ffc544':color,17,duration)
 }else{
  if(i===6)burst(x,y,'#ffda6a',28,duration)
  if(i===11)setTimeout(function(){var items=$('effects').getElementsByClassName('target'+f.target);while(items.length)remove(items[0])},duration)
  var style=i===9?'width:224px;height:61px;border-radius:50px;background:rgba(92,196,255,.45);box-shadow:0 0 26px #b5faff,inset 0 0 16px #fff;':''
  anim(art(i),i===2?2250:1550,function(el,u){
   var xx=x,yy=y-49,rot=0,mag=1;
   if(i===2){xx+=176*u-88;yy=y-33+4*sin(24*u)}
   if(i===3)yy-=Math.abs(sin(11*u))*45;
   if(i===4){rot=14*sin(36*u);mag=1+.1*sin(36*u)}
   if(i===5)xx+=22*sin(9*u);
   if(i===8)yy=y-17;
   if(i===9){yy=y+7;el.firstChild.style.margin='-53px auto 0'}
   if(i===10){mag=1.1+.14*sin(27*u);rot=sin(19*u)*6}
   if(i===11){xx+=80*sin(15*u);yy=y;rot=18*sin(16*u)}
   move(el,xx,yy,mag,rot,(1-u)*4)
  },duration,style,'impact target'+f.target)
 }
 ping(310,'reaction')
}

function ring(x,y,c,delay){
 anim('',700,function(el,u){move(el,x,y,.2+u*3,0,1-u)},delay,'width:300px;height:240px;border-radius:50%;border:6px solid '+c+';box-shadow:0 0 34px '+c)
}
function headline(msg,c,delay,y){
 anim(msg,1300,function(el,u){move(el,720,y||265,Math.min(1,.48+u*4)+.1*sin(u*8),-4,Math.min(u*11,(1-u)*4))},delay,'font:bold 44px Arial;white-space:nowrap;color:'+c+';text-shadow:0 4px 4px #000;background:#111b21;padding:10px 28px;border:3px solid '+c+';border-radius:17px','banner')
}
function fly(c,x,y,endX,endY,delay,duration,w){
 anim(card(c,w),duration,function(el,u){
  var v=u*(2-u);
  move(el,x+(endX-x)*v,y+(endY-y)*v-65*sin(pi*u),.7+.3*v,-17+24*v,1);
  if(quality===0)el.style.filter='drop-shadow(0 '+Math.round(20*sin(pi*u))+'px 10px rgba(0,0,0,.5))'
 },delay,'','flight')
}
function deal(){
 if(quality===3)return;
 var n=quality===2?1:7;
 positions.forEach(function(p,i){for(var j=0;j<n;j++)fly(null,650,380,p[0],p[1],(j*positions.length+i)*18,230,62)})
 ping(680)
}
function shake(level){
 if(quality>=2)return;
 var stage=$('stage'),id=Date.now();
 stage.shake=id;
 setTimeout(function(){if(stage.shake===id){stage.style.left='0px';stage.style.top='0px'}},450)
 anim('',385,function(el,u){
  if(stage.shake!==id)return;
  stage.style.left=Math.round(level*2*(1-u)*sin(38*u))+'px';
  stage.style.top=Math.round(level*(1-u)*sin(26*u))+'px'
 })
}
function ace(g){
 var names=['SPADES','HEARTS','CLUBS','DIAMONDS'];
 names.forEach(function(s,k){
  anim(card({rank:'A',suit:s},67),1110,function(el,u){
   var a=u*6.28+k*pi/2,r=sin(pi*u);
   move(el,788+175*r*Math.cos(a),385+131*r*sin(a),.65+.48*r,a*12,r*5)
  })
 })
 var color=['HEARTS','DIAMONDS'].indexOf(g.activeSuit)>=0?'#ff4659':'#e1ecff';
 ring(788,385,color,900)
 anim(symbols[g.activeSuit],820,function(el,u){move(el,788,385,.45+u*3,0,1-u)},910,'font:bold 190px Georgia;color:'+color)
}
function gameplay(g,previous){
 if(!previous||quality===3||g.roundNumber!==previous.roundNumber||g.scene.kind==='deal')return;
 var n=g.pendingDrawCount,idx=indexWhere(g.players,function(p){return p.id===g.lastActorId});
 var pos=positions[idx]||[720,390],cards=g.playedCards||[],type=g.eventType||'';
 if(g.discardTop&&previous.discardTop&&g.discardTop.id!==previous.discardTop.id&&g.phase==='PLAYING'){
  var start=0;
  for(var j=0;j<cards.length;j++)if(cards[j].id===previous.discardTop.id)start=j+1;
  var played=cards.length&&cards[cards.length-1].id===g.discardTop.id?cards.slice(start):[g.discardTop];
  var interval=Math.min(145,920/Math.max(1,played.length));
  played.forEach(function(c,i){fly(c,pos[0],pos[1],788,386,i*interval,330,110)})
  var pile=document.querySelector('#centre .played');
  if(pile&&played.length){
   pile.style.visibility='hidden';
   setTimeout(function(){pile.style.visibility='visible'},Math.round(315+(played.length-1)*interval))
  }
 }
 if(g.eventCounter===previous.eventCounter)return;
 if(type==='CANCELLED'){
  ring(720,395,'#46ffb1',0);headline('CANCELLED','#65ffc0',70)
  anim('',720,function(el,u){move(el,1700*u-130,400,1,15,sin(pi*u))},0,'height:1100px;width:140px;background:linear-gradient(90deg,transparent,#33ec9c,transparent)')
 }else if(n>=5&&n>previous.pendingDrawCount){
  shake(n>=14?6:n>=9?4:2);
  if(n>=20)ring(720,395,'#ff3d44',0);
  if(n>=30)headline('+'+n+' PICKUP','#ff6973',20,390)
 }else if(type==='SHIELD_BLOCK'||type==='POWER_SHIELD')ring(720,395,'#73cfff',0)
 if(g.scene.kind==='ace')ace(g)
 var count=g.lastActionKind==='PLAY'?cards.length:0;
 if(count>1&&type!=='CANCELLED'){
  var words=['','','COMBO','TRIPLE COMBO','MEGA COMBO','MONSTER COMBO','UNSTOPPABLE','ABSOLUTE CARNAGE'];
  var delay=Math.min(145,920/count);
  anim('',1150+delay*count,function(el,u){
   var landed=Math.min(count,1+Math.floor(u*(1150+delay*count)/delay))
   if(el.number!==landed){el.number=landed;el.textContent=(words[Math.min(7,landed)]||'PLAY')+' ×'+landed}
   move(el,720,264,1+.07*sin(12*u),-3,Math.min(1,(1-u)*4))
  },300,'font:bold 34px Arial;color:#ffdd80;background:#241c15;padding:8px 25px;border:3px solid #ffcf68;border-radius:22px;white-space:nowrap;box-shadow:0 6px 18px #000','combo')
 }
 var knocker=indexWhere(g.players,function(p,i){return p.hasKnocked&&previous.players[i]&&!previous.players[i].hasKnocked});
 if(knocker>=0){
  var pt=positions[knocker],x=pt[0]+(720-pt[0])*.36,y=pt[1]+(400-pt[1])*.35;
  anim(art(12),1180,function(el,u){move(el,x,y-65*Math.abs(sin(3*pi*u)),.93+.13*Math.abs(sin(3*pi*u)),12,Math.min(u*7,(1-u)*7))},0,'','knocking')
  ;[385,775].forEach(function(delay){ring(x,y,'#ffe7ac',delay);setTimeout(function(){if(data&&quality!==3)ping(125)},delay)})
 }
}
function updateFx(d){
 var g=d.game,t=d.settings,q=typeof t.quality==='number'?t.quality:1;
 if(quality!==q||(!g&&lastFrame)||t.pause||g&&g.phase!=='PLAYING'&&lastFrame&&lastFrame.phase==='PLAYING'||g&&lastFrame&&lastFrame.roundNumber!==g.roundNumber)resetFx();
 quality=q;
 document.body.className=q===3?'fxOff':'';
 if(!g||t.pause||quality===3){lastFrame=g;return}
 var n=g.phase==='PLAYING'?g.pendingDrawCount:0;
 var tier=n>=30?6:n>=20?5:n>=14?4:n>=9?3:n>=5?2:n?1:0;
 $('tension').className=tier?'pulse tier'+tier:'';
 if(q===2)$('tension').style.animationDuration='2.2s';else $('tension').style.animationDuration='';
 gameplay(g,lastFrame);
 lastFrame=g
}

function table(g){
 var p=g.players[g.currentPlayerIndex],n=g.players.length,final=g.phase!=='PLAYING',s=g.activeSuit,next=g.players[g.nextPlayerIndex],t=data.settings
 positions=g.players.map(function (_,i){var a=i*Math.PI*2/n;return [720-566*Math.sin(a),410+233*Math.cos(a)]})
 var actor=positions[indexWhere(g.players,function (x){return x.id===g.lastActorId;})]||[720,386]
 var scale=t.quality!==3&&t.camera===2&&g.pendingDrawCount?1.17:1
 var h='<div id="felt"></div><div id="turn">'+(final?esc(g.scene.title||'Round complete'):esc(p.name).toUpperCase()+'’S TURN')+'<span>'+(final?'All hands revealed':(g.direction===1?'↻':'↺')+'　Next · '+esc(next&&next.name))+'</span></div>'
 h+='<div id="centre" style="transform:translate(-50%,-50%) scale('+scale+')">'+card(null)+card(g.discardTop,110,'played','--dx:'+(actor[0]-790)+'px;--dy:'+(actor[1]-386)+'px')+'</div>'
 h+='<div class="suit '+(['HEARTS','DIAMONDS'].indexOf(s)>=0?'redSuit':'')+'">'+(symbols[s]||'')+' '+esc(s)+'</div>'
 if(g.pendingDrawCount||g.pendingSkipCount)h+='<div class="penalty">'+(g.pendingDrawCount?'+'+g.pendingDrawCount:'Skip '+g.pendingSkipCount)+'</div>'
 return h+g.players.map(function (x,i){
  var l=positions[i][0],y=positions[i][1],a=x===p&&!final,m=(final||g.reveal)?x.cardCount:Math.min(10,x.cardCount),color=teams[x.teamId]||['#995f36','#3f7772','#79639a','#9e4e69'][i%4]
  var fan=makeArray({length:m},function (_,k){return card((final||g.reveal)?x.hand[k]:null,55,'','transform:translateX(-50%) rotate('+((k-(m-1)/2)*Math.min(15,108/m))+'deg)');}).join('')
  var flag=x.isEliminated?'OUT':!x.connected?'OFFLINE':x.hasKnocked?'KNOCKING':x.relayStatus||''
  return '<div class="seat '+(a?'active':'')+'" style="left:'+l+'px;top:'+y+'px;--avatar:'+color+';transform:translate(-50%,-50%) scale('+(a&&t.camera===1?1.16:1)+')"><div class="fan '+(final||g.reveal?'show':'')+'">'+fan+'</div><div class="tag"><i>'+esc(x.name.slice(0,1))+'</i><span>'+esc(x.name)+'</span><b>'+x.cardCount+'</b></div>'+(flag?'<div class="alert">'+esc(flag)+'</div>':'')+'</div>'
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
  if(lastView!==key)stage=table(g)
  msg=esc(g.event||'Game in progress')+'　·　'+g.drawPileCount+' in deck'
  label='Round '+g.roundNumber
  if(g.demo){
   label='AI Arena · '+(g.paused?'Paused':g.speed+'×')+' · '+label
   if(g.reason)msg=esc(g.reason)
  }
  clock=data.deadline?Math.max(0,Math.ceil((data.deadline-Math.max(now(),s.end||0))/1000))+'s':''
  if(s.kind==='deal'&&age<3000&&!g.paused)over=scene('Get ready',Math.ceil((3000-age)/1000))
  if(s.kind==='deal'&&!g.paused&&age>=3000&&age<4400&&dealStart!==s.start){
   dealStart=s.start
   deal()
  }
  if(s.kind==='ace'&&age<1600&&quality===3)over=scene('New suit',symbols[g.activeSuit]+' '+g.activeSuit)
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
 if(g&&g.demo&&g.reason)msg=esc(g.reason)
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
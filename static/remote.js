function initArena(state,send,render,esc,toast){
 const dialog=document.createElement('dialog'), veil=document.createElement('div')
 dialog.id='remote';veil.id='breakTime';document.body.append(dialog,veil)
 let tab='Game', target='', pin=new URLSearchParams(location.search).get('screen')||'', startY=0
 const host=r=>r.hostId===r.viewerId, compact=()=>!!state.room&&!state.room.watching&&localStorage.bjController==='1'
 const cmd=(action,value,target)=>send({type:'tv',action,value,target})
 const close=()=>{dialog.close();dialog.innerHTML='';veil.hidden=!state.room?.tv?.pause}
 const btn=(a,label,sel=false)=>'<button type="button" data-tv="'+a+'" class="'+(sel?'on':'')+'">'+label+'</button>'
 function bar(r){
  if(r.watching||!r.tv)return ''
  const g=r.gameState
  return '<div class="tvbar">'+btn('panel',r.tv.connected?'🟢 TV':'📺 Arena',host(r))+
   (g?btn('mode',compact()?'Full Table':'Controller')+btn('fun',r.tv.used?'⏳':'🍅'):'')+
   btn('watch','Watch Arena')+'</div>'+
   (g&&compact()?'<div class="roster">'+g.players.filter(p=>p.id!==r.viewerId).map(p=>'<span>'+esc(p.name)+' <b>'+p.cardCount+'</b>'+(p.hasKnocked?' 🔔':'')+'</span>').join('')+'</div>':'')
 }
 const tabs=['Game','Display','Audio','Fun','Arcade']
 const react=['🍅 Tomato','🥚 Egg','🐌 Snail','😂 Laugh','👏 Applause','👀 Eyes','🎉 Confetti','👑 Crown','💩 Poo','🧊 Ice','🔥 Fire','🧽 Sponge']
 function panel(){
  const r=state.room;if(!r?.tv)return
  const t=r.tv,g=r.gameState,h=host(r)
  if(tab==='Watch'&&dialog.querySelector('iframe'))return
  const buttons=(key,list)=>list.map((s,i)=>btn(key+'-'+i,s,t[key]===i)).join('')
  const toggle=(a,name)=>btn(a,name+' · '+(t[a]?'On':'Off'),t[a])
  let html='<div class="rhead"><b>♠ '+(tab==='Watch'?'Watch Arena':h?'TV Remote':'Blackjack Arena')+'</b>'+btn('close','✕')+'</div>'
  if(tab==='Watch'){
   html+='<iframe title="Live Arena" src="/tv#'+r.roomCode+'.'+t.stream+'"></iframe><p>Turn your phone sideways for a wider view.</p>'+btn('close','Back to my hand',true)
  }else{
   html+='<nav>'+(h?tabs:['Game','Audio','Fun']).map(s=>btn('tab'+s,s,s===tab)).join('')+'</nav>'
   html+='<div class="rgrid">'
   if(tab==='Game'){
    html+='<p>Room '+r.roomCode+' · '+(t.connected?'TV connected':'No TV connected')+'</p>'
    if(h&&!t.connected)html+='<p>Open '+esc(location.host)+'/tv on your TV and enter its pairing code below.</p><input aria-label="TV code" placeholder="TV code" maxlength="8" value="'+esc(pin)+'">'+btn('pair','Connect TV',true)
    if(h){
     if(g?.phase==='PLAYING')html+=btn('pause',t.resume?'Resuming…':t.pause?'Resume game':'Pause game',true)
     html+=btn('live','Live view')+btn('board','Leaderboard')+btn('stats','Statistics')+btn('replay','Last play')+btn('highlights','Highlights')+btn('night','End of night')
     if(t.connected)html+=btn('disconnect','Disconnect TV')
    }
    html+=btn('mode',compact()?'Full Table':'Controller mode')+btn('watch','Watch Arena')
   }else if(tab==='Display'&&h)html+='<p>Table theme</p>'+buttons('theme',['Royal Casino','Walnut','Midnight','Burgundy','Amethyst','Graphite'])+'<p>Camera</p>'+buttons('camera',['Overhead','Follow turn','Special zoom'])+toggle('ranks','Auto leaders')
   else if(tab==='Audio'){
    html+=btn('local',state.soundEnabled?'Mute my phone':'Unmute my phone')
    if(h)html+=toggle('sound','TV effects')+'<p>Choose music files on the TV or laptop first.</p>'+btn('music','Play / pause')+btn('song','Next track')+'<p>Music volume</p><input aria-label="Music volume" type="range" min="0" max="100" value="'+(sessionStorage.tvVol||40)+'">'
   }else if(tab==='Fun'){
    if(h)html+=toggle('funEnabled','Reactions')+btn('party','Confetti')+btn('fireworks','Fireworks')
    if(!g||g.phase!=='PLAYING'||!t.fun||t.used||t.pause)html+='<p>'+(t.used?'Available on your next turn':!t.fun?'Reactions are off':'Reactions are available during play')+'</p>'
    else{
     if(!g.players.some(p=>p.id===target))target=g.players.find(p=>p.id!==r.viewerId)?.id
     html+='<p>Choose a target</p><select aria-label="Target">'+g.players.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===target?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>'+buttons('react',react)
    }
   }else if(tab==='Arcade'&&h){
    html+='<p>Live lobby scoreboards</p>'+buttons('layout',['Director','Single','Double','Quad'])+btn('arcade','Show arcade')+btn('live','Auto view')
    const tables=r.arcade?.tables||[]
    if(tables.length)html+='<p>First table</p>'+buttons('table',tables.map((x,i)=>'Table '+(i+1)))
   }
   html+='</div>'
  }
  const y=dialog.scrollTop
  dialog.innerHTML=html;dialog.scrollTop=y
 }
 function open(s){tab=s;panel();if(!dialog.open)dialog.showModal()}
 document.addEventListener('click',e=>{
  const a=e.target.closest('[data-tv]')?.dataset.tv,r=state.room
  if(!a||!r)return
  const t=r.tv
  if(a==='panel')open('Game')
  else if(a==='close')close()
  else if(a==='mode'){localStorage.bjController=compact()?'0':'1';close();render()}
  else if(a==='watch')open('Watch')
  else if(a==='fun')open('Fun')
  else if(a.startsWith('tab'))open(a.slice(3))
  else if(a==='pair'){cmd(a,pin);close()}
  else if(a==='local'){window.soundFX.enabled=state.soundEnabled=!state.soundEnabled;render();panel()}
  else if(a==='disconnect'){if(confirm('Disconnect the Arena screens?'))cmd(a)}
  else if(a==='funEnabled')cmd('fun',!t.fun)
  else if(['sound','ranks'].includes(a))cmd(a,!t[a])
  else if(a.includes('-')){
   let [key,i]=a.split('-');cmd(key,+i,target)
   if(key==='react')close()
  }else {cmd(a);if(a==='pause')close()}
 })
 dialog.addEventListener('input',e=>{if(e.target.type==='text')pin=e.target.value.trim().toUpperCase()})
 dialog.addEventListener('change',e=>{
  if(e.target.tagName==='SELECT')target=e.target.value
  if(e.target.type==='range'){sessionStorage.tvVol=e.target.value;cmd('volume',+e.target.value)}
 })
 dialog.oncancel=close
 dialog.ontouchstart=e=>startY=e.touches[0].clientY
 dialog.ontouchend=e=>{if(dialog.scrollTop===0&&e.changedTouches[0].clientY-startY>95)close()}
 function paint(){
  const r=state.room,t=r?.tv
  veil.hidden=!t?.pause
  if(t?.pause)veil.innerHTML='<h2>'+(t.resume?'Resuming in '+Math.max(1,Math.ceil((t.resume-Date.now()-state.clockOffsetMs)/1000)):'Intermission')+'</h2>'+(host(r)?btn('panel','TV Remote',true):'Waiting for host')
 }
 setInterval(()=>{if(state.room?.tv?.resume)paint()},200)
 function update(r,old){
  if(!r.tv)return
  const mine=x=>x?.gameState?.phase==='PLAYING'&&x.gameState.players[x.gameState.currentPlayerIndex]?.id===x.viewerId
  if(dialog.open&&(!old||r.hostId!==old.hostId||mine(r)&&(!mine(old)||old.gameState.turnNumber!==r.gameState.turnNumber)||r.tv.stream!==old.tv?.stream))close()
  if(dialog.open&&!dialog.querySelector('input:focus,select:focus'))panel()
  if(!old&&host(r)&&/^[A-F0-9]{8}$/i.test(pin)&&!r.tv.connected){
   history.replaceState(null,'','/')
   setTimeout(()=>open('Game'),150)
  }
 }
 return {bar,compact,update,close,paint,request(code){pin=code;if(!state.room?.gameState&&!dialog.open)open('Game');else toast('TV request received. Open Arena to pair.')}}
}

function initArena(state,send,render,esc,toast){
 const dialog=document.createElement('dialog'), veil=document.createElement('div')
 dialog.id='remote';veil.id='breakTime';document.body.append(dialog,veil)
 let tab='Game', target='', pin=new URLSearchParams(location.search).get('screen')||'', startY=0
 const host=r=>r.hostId===r.viewerId, compact=()=>!!state.room&&!state.room.watching&&localStorage.bjController==='1'
 let manualUntil=0
 const prefs=()=>{try{return JSON.parse(localStorage.bjCommentator||'{}')}catch{return {}}}
 function phoneOn(){
  const r=state.room,mode=compact()?'bjControllerVoice':'bjPhoneVoice'
  return localStorage[mode]===undefined?!compact():localStorage[mode]==='1'
 }
 function syncVoice(){
  const r=state.room
  if(r?.tv)window.announcer?.update(r.tv,Date.now()+state.clockOffsetMs,state.soundEnabled&&phoneOn())
 }
 function setting(k,v){
  localStorage.bjCommentator=JSON.stringify({...state.room.tv.voice,[k]:v})
  cmd('voice',{[k]:v})
 }
 const cmd=(action,value,target)=>send({type:'tv',action,value,target})
 const close=()=>{dialog.close();dialog.innerHTML='';veil.hidden=!state.room?.tv?.pause}
 const btn=(a,label,sel=false)=>'<button type="button" data-tv="'+a+'" class="'+(sel?'on':'')+'">'+label+'</button>'
 function bar(r){
  if(!r.tv)return '';if(r.watching)return '<div class="tvbar">'+btn('panel','Audio')+'</div>'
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
   html+='<nav>'+(r.watching?['Audio']:h?tabs:['Game','Audio','Fun']).map(s=>btn('tab'+s,s,s===tab)).join('')+'</nav>'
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
   }else if(tab==='Display'&&h)html+='<p>Table theme</p>'+buttons('theme',['Royal Casino','Walnut','Midnight','Burgundy','Amethyst','Graphite'])+'<p>Camera</p>'+buttons('camera',['Overhead','Follow turn','Special zoom'])+toggle('ranks','Auto leaders')+'<p>Table effects</p>'+buttons('quality',['Full','Balanced','Compatibility','Off'])
   else if(tab==='Audio'){
    const vc=t.voice
    if(h)html+=btn('master',t.master===false?'Unmute TV':'Mute TV',t.master!==false)+btn('testTV','Test TV sound')+toggle('sound','Game effects')+toggle('reactionSound','Reaction sounds')+'<p>TV sound · '+(t.master===false?'Muted':'On')+' · Your phone is separate</p>'
    html+=btn('local',state.soundEnabled?'Mute my phone':'Unmute my phone')+btn('phoneVoice','My commentary Â· '+(phoneOn()?'On':'Off'),phoneOn())
    if(vc){
     html+='<p>ðŸŽ™ Arena commentator</p>'
     if(h){
      html+=btn('vc:enabled',vc.enabled?'Commentator Â· On':'Commentator Â· Off',vc.enabled)
      html+=btn('testVoice','Test on phone')+'<p>Voice volume Â· '+vc.level+'%</p><input type="range" id="voiceLevel" aria-label="Commentator volume" value="'+vc.level+'" min="0" max="100">'
      html+='<p>Frequency</p>'+buttons('frequency',['Minimal','Balanced','Frequent','Chaos']).replace('data-tv="frequency-'+vc.frequency+'" class=""','data-tv="frequency-'+vc.frequency+'" class="on"')
      html+=Object.entries({jokes:'Banter',lobby:'Lobby & intro',play:'Gameplay',results:'Results',duck:'Lower music'}).map(([k,label])=>btn('vc:'+k,label+' Â· '+(vc[k]?'On':'Off'),vc[k])).join('')
      html+='<p>Soundboard Â· one every 5 seconds</p>'+buttons('soundboard',['One job','Anytime today','Oh dear','Need a bag?','Interesting decision','Still here','Ruthless','On fire','I like that','What game?','Mortgage','Give them the deck'])
     }else if(!vc.enabled)html+='<p>Commentary is off for this room.</p>'
    }
    if(h)html+='<p>Choose music files on the TV or laptop first.</p>'+btn('music','Play / pause')+btn('song','Next track')+'<p>Music volume</p><input aria-label="Music volume" type="range" min="0" max="100" value="'+(sessionStorage.tvVol||40)+'">'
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
  if(a==='panel')open(r.watching?'Audio':'Game')
  else if(a==='close')close()
  else if(a==='mode'){localStorage.bjController=compact()?'0':'1';syncVoice();close();render()}
  else if(a==='watch')open('Watch')
  else if(a==='fun')open('Fun')
  else if(a.startsWith('tab'))open(a.slice(3))
  else if(a==='pair'){cmd(a,pin);close()}
  else if(a==='phoneVoice'){localStorage[compact()?'bjControllerVoice':'bjPhoneVoice']=phoneOn()?'0':'1';syncVoice();panel()}
  else if(a==='testVoice'){if(state.soundEnabled&&t.voice.enabled)window.announcer?.sample();else toast('Enable the commentator and phone sound first.')}
  else if(a.startsWith('vc:')){const k=a.slice(3);setting(k,!t.voice[k])}
  else if(a.startsWith('frequency-'))setting('frequency',+a.split('-')[1])
  else if(a.startsWith('soundboard-')){
   if(!t.voice.enabled)return toast('Turn the commentator on first.')
   if(Date.now()<manualUntil)return
   manualUntil=Date.now()+5000;cmd('soundboard',+a.split('-')[1])
  }
  else if(a==='local'){window.soundFX.enabled=state.soundEnabled=!state.soundEnabled;syncVoice();render();panel()}
  else if(a==='disconnect'){if(confirm('Disconnect the Arena screens?'))cmd(a)}
  else if(a==='funEnabled')cmd('fun',!t.fun)
  else if(a==='testTV'&&t.master===false)toast('Unmute the TV first.')
  else if(a==='master')cmd(a,t.master===false)
  else if(['sound','reactionSound','ranks'].includes(a))cmd(a,!t[a])
  else if(a.includes('-')){
   let [key,i]=a.split('-');cmd(key,+i,target)
   if(key==='react')close()
  }else {cmd(a);if(a==='pause')close()}
 })
 dialog.addEventListener('input',e=>{if(e.target.type==='text')pin=e.target.value.trim().toUpperCase()})
 dialog.addEventListener('change',e=>{
  if(e.target.tagName==='SELECT')target=e.target.value
  if(e.target.id==='voiceLevel'){setting('level',+e.target.value);e.target.blur();return}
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
 setInterval(()=>{
  if(state.room?.tv?.resume)paint()
  if(dialog.open&&tab==='Audio'){
   const left=Math.max(0,Math.ceil((manualUntil-Date.now())/1000))
   for(const b of dialog.querySelectorAll('[data-tv^="soundboard-"]')){
    b.disabled=left>0||!state.room?.tv?.voice?.enabled
    b.style.opacity=b.disabled?'.5':'1'
   }
  }
 },200)
 function update(r,old){
  if(!r.tv)return
  if(!old&&host(r)&&r.tv.voice&&localStorage.bjCommentator&&r.gameState==null&&r.seats.length===1){
   const saved=prefs()
   if(saved&&Object.keys(saved).length){Object.assign(r.tv.voice,saved);cmd('voice',saved)}
  }
  window.announcer?.update(r.tv,r.serverNowMs,state.soundEnabled&&phoneOn())
  const mine=x=>x?.gameState?.phase==='PLAYING'&&x.gameState.players[x.gameState.currentPlayerIndex]?.id===x.viewerId
  if(dialog.open&&(!old||r.hostId!==old.hostId||mine(r)&&(!mine(old)||old.gameState.turnNumber!==r.gameState.turnNumber)||r.tv.stream!==old.tv?.stream))close()
  if(dialog.open&&!dialog.querySelector('input:focus,select:focus'))panel()
  if(!old&&host(r)&&/^[A-F0-9]{8}$/i.test(pin)&&!r.tv.connected){
   history.replaceState(null,'','/')
   setTimeout(()=>open('Game'),150)
  }
 }
 return {bar,compact,update,close,paint,syncVoice,request(code){pin=code;if(!state.room?.gameState&&!dialog.open)open('Game');else toast('TV request received. Open Arena to pair.')}}
}

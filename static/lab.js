window.createLab=function(send,esc){
 const box=document.createElement('dialog')
 box.id='ai-lab'
 document.body.appendChild(box)
 let room,lab,history,view,style,size=4
 const host=()=>room&&room.viewerId===room.hostId
 const command=(op,value)=>send({type:'exhibition',op,value,style})
 const button=(key,text,on=false)=>`<button data-lab="${key}" class="${on?'chosen':''}">${text}</button>`
 const formats={QUICK_GAME:'Quick game',FIRST_TO_X:'First to points',KNOCKOUT:'Knockout',RELAY:'Classic Relay'}
 function shell(title,subtitle,html){
  const y=box.scrollTop
  box.innerHTML=`<header><div><small>♠　BLACKJACK ARENA</small><h2>${title}</h2></div>${button('close','Close')}</header><p>${subtitle}</p>${html}`
  if(!box.open)box.showModal()
  box.scrollTop=y
 }
 function setup(){
  const c=room.config,m=c.matchFormat
  const styles=m==='KNOCKOUT'?{solo:'Individual'}:m==='RELAY'?{teams:'Pairs',relay4:'4 v 4'}:{solo:'Individual',teams:'Team hands · separate',shared:'Shared pairs',four:'Shared 4 v 4',split4:'Separate 4 v 4'}
  if(!styles[style])style=Object.keys(styles)[0]
  const sizes=style==='solo'?[2,3,4,5,6,7,8]:['four','relay4','split4'].includes(style)?[8]:[4,6,8]
  if(!sizes.includes(size))size=sizes[0]
  shell('AI Arena',`${formats[m]} · ${c.aiDifficulty}${c.specialPowers?' · Powers':''}`,`
   <h3>Table</h3><div class="labrow">${Object.entries(styles).map(([id,title])=>button('style-'+id,title,style===id)).join('')}</div>
   <h3>Computer players</h3><div class="labrow">${sizes.map(n=>button('size-'+n,n,n===size)).join('')}</div>
   <p>Uses the lobby format, difficulty and power settings. Everyone in the room can watch. Results stay separate from player records.</p>
   ${button('start','▶ Start exhibition',true)}`)
 }
 const card=s=>`<i class="${/[♥♦]/.test(s)?'red':''}">${esc(s)}</i>`
 function live(x,log){
  lab=x
  history=log
  if(view==='review'&&box.open&&lab.phase!=='MATCH_OVER')view='watch'
  if(!box.open||view!=='watch')return
  paint()
 }
 function paint(){
  const x=lab,end=x.phase==='MATCH_OVER',active=x.phase==='PLAYING'
  const who=x.players[x.current]
  const label=active?who.name+(x.preview&&!x.paused?' is thinking':' to play'):esc(x.event)
  const ctrl=host()?`<div class="labrow controls">
   ${button('paused',end?'Play again':x.paused?'▶ Resume':'Ⅱ Pause',true)}
   ${button('step',end?'New match':'Next move') }
   ${button('restart','Restart')}
   </div><div class="labrow speeds">${[.5,1,2,5,10].map(n=>button('speed-'+n,n+'×',n===x.speed)).join('')}</div>
   <div class="labrow switches">${button('reveal',x.reveal?'Hide hands':'Reveal hands',x.reveal)}
   ${button('thinking','Thinking '+(x.thinking?'on':'off'),x.thinking)}
   ${button('auto','Auto rematch '+(x.auto?'on':'off'),x.auto)}</div>`:''
  const note=x.note
  const thinking=x.thinking?`<article>${note?`<b>${esc(note.name)} · ${esc(note.choice)}</b><p>${esc(note.why)}</p>
    ${note.options.map(o=>`<div>${esc(o.choice)} · ${esc(o.why)}</div>`).join('')}`:'Reveal hands to show the bot’s options and reasoning.'}</article>`:''
  const seats=x.players.map((p,i)=>`<section class="${i===x.current&&active?'current':''}">
    <strong>${esc(p.name)}　${p.count}</strong>
    <span>${[p.teamId!=null?'Team '+(p.teamId+1):'',p.isEliminated?'Out':p.isSafeThisRound?'Safe':p.relayStatus,p.hasKnocked?'Knocking':'',p.points?p.points+' pts':'',x.wins[p.name]?x.wins[p.name]+' wins':''].filter(Boolean).join(' · ')}</span>
    ${p.cards?'<div>'+p.cards.map(card).join('')+'</div>':''}</section>`).join('')
  shell('AI Arena',`${formats[x.mode]} · ${x.difficulty} · ${x.finished} completed`,`
   <div class="labtable">${card(x.pile)}<div><small>ROUND ${x.round}　${x.direction===1?'↻':'↺'}　${x.suit} ${x.stack?'+'+x.stack:x.skip?'Skip '+x.skip:''}</small>
   <strong>${label}</strong><span>${x.paused?'Paused · ':''}${active?esc(x.event):'Round complete'}</span></div></div>
   ${x.error?'<p>'+esc(x.error)+'</p>':''}${ctrl}${thinking}<main>${seats}</main>
   <div class="labrow">${host()&&end&&history?.length?button('review','AI decision analysis'):''}
   ${host()?button('stop','End exhibition'):''}</div>`)
 }
 function review(){
  if(!host())return
  const log=lab?history:room.aiReview
  if(!log?.length)return
  view='review'
  const actors=[...new Set(log.map(o=>o.name))]
  shell('Decision analysis','Host only · Recorded at the time of each move',actors.map(name=>{
   const items=log.filter(o=>o.name===name)
   const count=f=>items.filter(o=>o.flags.includes(f)).length
   return `<details><summary>${esc(name)} · ${items.length} decisions</summary><p>${count('reserve')} plays kept a defence · ${count('tactical')} tactical draws · ${count('exposed')} attacks used the last defence</p>
    ${items.map(o=>`<article><small>ROUND ${o.round}　TURN ${o.turn}</small><h3>${esc(o.choice)}</h3>${esc(o.why)}
    ${o.options.length?'<p>Also considered '+o.options.map(a=>esc(a.choice)).join(' / ')+'</p>':''}</article>`).join('')}</details>`
  }).join('')+(lab?button('open','Back to table'):''))
 }
 function open(){
  if(lab){view='watch';paint()}
  else if(host()){
   view='setup'
   const c=room.config
   style=c.teamMode?(c.teamSize===4?(c.matchFormat==='RELAY'?'relay4':c.sharedHands?'four':'split4'):c.sharedHands?'shared':'teams'):'solo'
   setup()
  }
 }
 document.addEventListener('click',e=>{
  const key=e.target.closest('[data-lab]')?.dataset.lab
  if(!key||!room)return
  if(key==='close')return box.close()
  if(key==='open')return open()
  if(!host())return
  if(key==='review')return review()
  if(key==='start'){
   if(room.arcade?.tables?.length)box.close()
   return command('start',size)
  }
  const [op,v]=key.split('-')
  if(op==='style'){style=v;return setup()}
  if(op==='size'){size=+v;return setup()}
  if(op==='speed')return command(op,+v)
  if(op==='paused'&&lab.phase==='MATCH_OVER')return command('restart')
  if(op==='stop'||op==='restart'||op==='step')return command(op)
  if(lab)command(op,!lab[op])
 })
 function sync(r){
  const was=!!lab
  room=r;lab=r?.lab;history=r?.lab?.history
  if(lab){
   if(!was||view==='review'&&!host())open()
   else if(box.open&&view==='watch')paint()
  }else if(was||!r||!host()||view==='review'&&!r.aiReview?.length||view==='setup'&&r.inGame)box.close()
 }
 return {sync,live}
}

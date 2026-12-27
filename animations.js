const tableAnimations = (() => {
const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d")
canvas.style.cssText="position:fixed;inset:0;width:100%;height:100%;z-index:100000;touch-action:none"
const symbols=['♠','♥','♣','♦'],suits=['SPADES','HEARTS','CLUBS','DIAMONDS'],TAU=Math.PI*2
let W,H,U,chosen,aceSuit,active,frame,previous
const clamp=t=>Math.min(1,Math.max(0,t)), smooth=t=>t*t*(3-2*t), out=t=>1-(1-t)**3
function rect(c,x,y,w,h,r,fill,line,lw=1){
 c.beginPath();c.roundRect(x,y,w,h,r)
 if(fill){c.fillStyle=fill;c.fill()}
 if(line){c.strokeStyle=line;c.lineWidth=lw;c.stroke()}
}
function text(c,s,x,y,size,col,font='system-ui',weight=750){
 c.textAlign='center';c.textBaseline='middle';c.fillStyle=col;c.font=weight+' '+size+'px '+font;c.fillText(s,x,y)
}
function card(x,y,w,angle,rank='',s=0,flip=1,lift=0){
 const c=ctx;c.save();c.translate(x,y);c.rotate(angle);c.scale(w/80*Math.max(.025,Math.abs(flip)),w/80)
 c.shadowColor='#10050385';c.shadowBlur=w*(.1+.32*lift);c.shadowOffsetX=w*lift*.31;c.shadowOffsetY=w*(.06+lift*.42)
 rect(c,-40,-57,80,114,9,'#fffdf6','#d4c4ac');c.shadowColor='transparent'
 if(!rank||flip<0){
  rect(c,-36,-53,72,106,6,'#1d3557','#e6b65c',1.8)
  c.save();c.clip();c.strokeStyle='#fffc';c.globalAlpha=.13;c.lineWidth=1.3
  for(let i=-100;i<=100;i+=10){c.beginPath();c.moveTo(i-56,-56);c.lineTo(i+56,56);c.moveTo(i-56,56);c.lineTo(i+56,-56);c.stroke()}
  c.restore();rect(c,-31,-48,62,96,4,null,'#e6b65c88',1.2)
  c.rotate(Math.PI/4);rect(c,-14,-14,28,28,2,'#142a46','#ebc076',1.5);c.rotate(-Math.PI/4)
  text(c,'♠',0,0,23,'#f5cd8b','Georgia',400)
 }else{
  let color=s%2?'#ce2335':'#171c26'
  for(let i=0;i<2;i++){text(c,rank,-27,-43,19,color);text(c,symbols[s],-27,-25,19,color,'Georgia',400);c.rotate(Math.PI)}
  if(rank==='A')text(c,symbols[s],0,0,62,color,'Georgia',400)
  else {text(c,rank,0,-8,30,color);text(c,symbols[s],0,17,25,color,'Georgia',400)}
 }
 c.restore()
}
function orbit(cx,cy,t){
 const a=clamp(t/965),fade=clamp((t-920)/255),burst=clamp((t-980)/790)
 const progress=a*a*(3-2*a)
 const theta=TAU*progress-Math.PI/2-chosen*Math.PI/2
 const radius=U*(1.21+.09*Math.sin(a*Math.PI))
 const c=ctx
 c.save()
 c.globalAlpha=1-fade
 c.strokeStyle='#fbd78b88';c.lineWidth=1.2
 c.beginPath();c.arc(cx,cy,radius,0,TAU);c.stroke()
 for(let i=0;i<4;i++){
  const angle=theta+i*Math.PI/2
  for(let j=0;j<13;j++){
   const pos=angle-j*.052
   c.beginPath();c.arc(cx+Math.cos(pos)*radius,cy+Math.sin(pos)*radius,U*.027*(1-j/14),0,TAU)
   c.fillStyle='rgba(255,216,133,'+(1-j/13)*.88+')';c.fill()
  }
 }
 c.restore()
 card(cx,cy,U*(.91+.085*Math.sin(a*Math.PI)),.085*Math.cos(a*TAU),'A',aceSuit)
 for(let i=0;i<4;i++){
  const angle=theta+i*Math.PI/2,win=i===chosen
  c.save();c.globalAlpha=1-fade
  const x=cx+Math.cos(angle)*radius,y=cy+Math.sin(angle)*radius,r=U*(win?.255:.226)
  c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=win?'#ffe4a9':'#fff7e6';c.shadowColor=win?'#ffc245':'#0008';c.shadowBlur=win?17:7;c.fill();c.shadowColor='transparent'
  text(c,symbols[i],x,y+1,r*1.44,i%2?'#c71932':'#141821','Georgia',400);c.restore()
 }
 if(burst>0 && burst<1){
  const z=out(burst),x=cx+(W/2-cx)*z,y=cy-radius*(1-z)
  c.save();c.globalAlpha=Math.min(1,burst*9,(1-burst)*2.3)
  const g=c.createRadialGradient(x,y,0,x,y,U*4*z)
  g.addColorStop(0,'#ffcf8988');g.addColorStop(1,'#ffcd7100');c.fillStyle=g;c.fillRect(0,0,W,H)
  for(let i=0;i<28;i++){
   const b=i*TAU/28,d=z*U*(1.05+(i%5)*.72)
   const px=x+Math.cos(b)*d,py=y+Math.sin(b)*d
   c.beginPath();c.arc(px,py,1+i%3,0,TAU);c.fillStyle='#ffe2a4';c.fill()
  }
  c.translate(x,y);c.scale(1+burst*burst*2,1+burst*burst*2)
  c.shadowBlur=22;c.shadowColor='#ffd57c'
  const size=U*(.35+z*2.6)
  c.font='400 '+size+'px Georgia';c.textAlign='center';c.textBaseline='middle'
  c.lineWidth=U*.045;c.strokeStyle='#ffebc4';c.strokeText(symbols[chosen],0,0)
  c.fillStyle=chosen%2?'#c41935':'#121b2c';c.fillText(symbols[chosen],0,0);c.restore()
 }
}
function glowText(s,x,y,size,color){
 const c=ctx;c.save();c.shadowColor='#140508cc';c.shadowBlur=U*.15;c.shadowOffsetY=U*.08
 c.font='950 '+size+'px system-ui';c.textAlign='center';c.textBaseline='middle'
 c.lineJoin='round';c.lineWidth=size*.06;c.strokeStyle='#281509';c.strokeText(s,x,y)
 c.shadowColor='transparent';c.fillStyle=color;c.fillText(s,x,y);c.restore()
}
function ring(x,y,r,a,color,w=2){
 const c=ctx;c.save();c.globalAlpha*=clamp(a);c.lineWidth=w;c.strokeStyle=color;c.beginPath();c.arc(x,y,r,0,TAU);c.stroke();c.restore()
}
function intro(t){
 const c=ctx,x=W/2,y=H*.48,k=Math.floor(t/1000),f=k===3?(t-3000)/380:(t%1000)/1000
 c.save();c.globalAlpha=clamp((3380-t)/150)
 c.fillStyle='#180e09bb';c.fillRect(0,0,W,H)
 let r=U*1.64
 ring(x,y,r,.4,'#edc179',3)
 c.beginPath();c.arc(x,y,r,-Math.PI/2,TAU*(1-f)-Math.PI/2);c.strokeStyle='#ffda84';c.lineWidth=U*.075;c.lineCap='round';c.stroke()
 ring(x,y,r*(.82+.65*out(f)),(1-f)**3,'#fff1c2',3)
 for(let i=0;i<60;i++){
  const a=i*TAU/60; c.fillStyle='#f5db9b';c.save();c.translate(x,y);c.rotate(a);c.fillRect(-1,-r-12,2,i%5===0?8:3);c.restore()
 }
 const s=1+.35*(1-out(clamp(f*3.2)))-.07*f
 glowText(k===3?'DEAL!':String(3-k),x,y-U*.06,s*U*(k===3?.76:2.25),k===3?'#fffaf1':'#ffda88')
 c.restore()
}
function particles(x,y,f,color,n){
 if(f<=0||f>=1)return
 const c=ctx;c.save();c.globalAlpha=1-f
 for(let i=0;i<n;i++){
  const a=i*2.4,d=U*(.25+out(f)*(.67+i%9*.19))
  c.save();c.translate(x+Math.cos(a)*d,y+Math.sin(a)*d+U*f*f*.57);c.rotate(a+f*3)
  c.fillStyle=i%3?color:'#ffe9b8';c.fillRect(-2,-2,U*.044,U*(.05+.024*(i%5)));c.restore()
 }
 c.restore()
}

function center(el){
 const r=el.getBoundingClientRect()
 return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}
}
function opening(t,gs){
 const deck=center(document.querySelector('#pile-draw .card'))
 const hands=[]
 for(const el of document.querySelectorAll('[data-seat-id]')){
  const p=gs.players.find(v=>v.id===el.dataset.seatId)
  if(!p||p.isEliminated||!p.cardCount)continue
  const local=el.classList.contains('you-tab')
  const nodes=local?document.querySelectorAll('#hand-inner .card'):el.querySelectorAll('.mini-back,.mini-back-v,.compact-chip')
  const targets=Array.from(nodes,center)
  const fallback=center(el)
  hands.push({targets,fallback,local,p})
 }
 const delay=875/Math.max(1,hands.length*7-1)
 for(let j=0;j<7;j++)hands.forEach(({targets,fallback,local,p},i)=>{
  const dt=t-3380-(j*hands.length+i)*delay
  if(dt<0||j>=p.cardCount)return
  const dest=targets[j]||fallback
  const f=clamp(dt/238),q=1-(1-f)**1.6,b=Math.sin(Math.PI*f)
  const vertical=dest.w>dest.h
  const w=targets[j]?Math.min(dest.w,dest.h):U*.32
  const face=local&&targets[j]?p.hand[j]:null
  if(!targets[j]&&f===1)return
  card(deck.x+(dest.x-deck.x)*q,deck.y+(dest.y-deck.y)*q-b*U*.37,
   deck.w*(1-q)+w*q+b*U*.09,(vertical?Math.PI/2*q:0)+b*(j%2?.21:-.21),
   face?.rank,suits.indexOf(face?.suit),face?Math.sin((clamp((f-.42)/.58)-.5)*Math.PI):-1,b)
 })
 if(t<3380)intro(t)
}
function finish(t,gs,manual){
 const {cards,prior}=gs.scene,n=cards.length,c=ctx
 const player=gs.players.find(p=>p.id===gs.matchWinnerId)
 const name=gs.matchWinnerTeamId==null?player?.name||"Winner":'Team '+['Blue','Red','Green','Yellow'][gs.matchWinnerTeamId]
 const gap=Math.min(145,580/Math.max(1,n-1)),end=380+gap*(n-1),cut=end+600
 const slow=manual||t>=cut,clock=slow?(t-(manual?0:cut)-220)/4:t-200
 const x=W/2,y=H*.5,zoom=slow?1.3:1,impact=clock-end
 c.fillStyle=slow?'#130b07fa':'#1c100bf9';c.fillRect(0,0,W,H)
 const g=c.createRadialGradient(x,y,0,x,y,4*U)
 g.addColorStop(0,'#ab642994');g.addColorStop(1,'#45251600');c.fillStyle=g;c.fillRect(0,0,W,H)
 c.save();c.translate(x,y);c.scale(zoom,zoom)
 const spacing=Math.min(.57,3.2/Math.max(1,n-1)),row=U*spacing*(n-1)/2
 if(prior)card(-row,0,U*.98,-.08,prior.rank,suits.indexOf(prior.suit))
 for(let i=0;i<n;i++){
  const k=(i-(n-1)/2)*spacing,p=clamp((clock-i*gap)/380),q=smooth(p),a=Math.sin(Math.PI*p)
  const xx=U*k*(1.06-.06*q)+a*U*.18*(i%2?1:-1)
  const yy=U*(-1.85*(1-q)+.06*k*k-.12*a)
  const bounce=clamp((clock-i*gap-380)/90)
  c.save();c.translate(xx,yy);c.rotate(k*.13+a*.22*(i%2?1:-1));c.scale(1,1-.12*a)
  card(0,0,U*(.83+.25*q+.28*a-.045*Math.sin(bounce*Math.PI)),0,cards[i].rank,suits.indexOf(cards[i].suit),1,a)
  c.restore()
 }
 if(impact>=0){
  const f=clamp(impact/220)
  ring(row,0,U*(.65+out(f)*1.05),.9*(1-f),'#ffd27c',3)
  particles(row,0,f,'#ffbe51',42)
 }
 c.restore()
 const top=H*.094,fs=Math.max(11,U*.18)
 rect(c,x-fs*7,top-fs*1.05,fs*14,fs*2.1,fs,slow?'#811428':'#261812','#efc27b')
 text(c,slow?'●  INSTANT REPLAY   ¼×':'FINAL PLAY',x,top,fs,'#fff6de')
 if(impact>=0){
  const f=out(clamp(impact/130)),label=name+' wins!'
  c.save();c.globalAlpha=f;c.font='950 40px system-ui'
  glowText(label,x,y+1.65*U,Math.min(U*(.48+.14*f),W*36/c.measureText(label).width),'#ffda87')
  text(c,n+' winning card'+(n===1?'':'s'),x,y+2.25*U,U*.27,'#fff6e1')
  c.restore()
 }
 if(!manual&&Math.abs(t-cut)<155){c.save();c.globalAlpha=1-Math.abs(t-cut)/155;c.fillStyle='#ffedc6';c.fillRect(0,0,W,H);c.restore()}
 text(c,'Tap to skip',x,H-25,13,'#f7d597')
 return !slow || impact<250
}
const style=document.createElement('style')
style.textContent='body.dealing :is(#hand-inner,.opp-cards-h,.opp-cards-v,.compact-chip,.watch-hand,#pile-discard){visibility:hidden} body.orbiting #pile-discard .card{visibility:hidden}'
document.head.append(style)
function stop(){
 cancelAnimationFrame(frame)
 canvas.remove()
 document.body.classList.remove('dealing','orbiting')
 document.getElementById('app').inert=false
 active=null
}
canvas.onclick=()=>{if(active?.kind==='win')stop()}
function start(gs,startTime,enabled,manual,done){
 stop()
 const scene=gs.scene,kind=scene.kind
 active=scene
 document.body.append(canvas)
 document.getElementById('app').inert=true
 if(enabled&&kind!=='win')document.body.classList.add(kind==='deal'?'dealing':'orbiting')
 chosen=suits.indexOf(gs.activeSuit);aceSuit=suits.indexOf(gs.discardTop?.suit)
 function tick(){
  const t=Math.max(0,Date.now()-startTime)
  if(kind!=='win'&&t>=scene.end-scene.start){stop();return}
  const scale=Math.min(2,devicePixelRatio||1)
  W=innerWidth;H=innerHeight
  U=Math.min(W/6.65,H/8.7,103)
  if(canvas.width!==Math.round(W*scale)||canvas.height!==Math.round(H*scale)){
   canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale)
  }
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,W,H)
  if(!enabled){
   ctx.fillStyle='#130c0888';ctx.fillRect(0,0,W,H)
   glowText(kind==='ace'?gs.activeSuit:t<3000?String(3-Math.floor(t/1000)):'DEAL!',W/2,H/2,U*.8,'#ffda87')
  }else if(kind==='deal')opening(t,gs)
  else if(kind==='ace'){
   const d=center(document.querySelector('#pile-discard .card'))
   U=Math.max(28,Math.min(d.w,W*.18,H*.17))
   orbit(d.x,d.y,t)
  }else if(!finish(t,gs,manual)){stop();done?.();return}
  frame=requestAnimationFrame(tick)
 }
 tick()
}
function sync(gs,offset,enabled,done){
 const scene=gs?.scene
 if(!scene){previous=null;if(active)stop();return}
 if(previous===scene.start)return
 previous=scene.start
 stop()
 const now=Date.now()+offset
 if(now>=scene.end||scene.kind==='win'&&(!enabled||now-scene.start>1200))return
 if(scene.kind==='win'&&scene.signer){cinema.watch(scene,'win',done);return}
 start(gs,scene.start-offset,enabled,false,scene.kind==='win'?done:null)
}
return {sync,replay:gs=>start(gs,Date.now(),true,true)}
})()


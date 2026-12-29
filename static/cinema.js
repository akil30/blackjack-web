const cinema=(()=>{
const canvas=document.createElement('canvas'),bg=document.createElement('canvas')
let ctx=canvas.getContext('2d')
const symbols=['♠','♥','♣','♦'],suits=['SPADES','HEARTS','CLUBS','DIAMONDS'],TAU=2*Math.PI
let W,H,X,Y,U,scale,chosen,aceSuit
const clamp=t=>Math.min(1,Math.max(0,t)), smooth=t=>t*t*(3-2*t), out=t=>1-(1-t)**3
function rect(c,x,y,w,h,r,fill,line,lw=1){
 c.beginPath();c.roundRect(x,y,w,h,r)
 if(fill){c.fillStyle=fill;c.fill()}
 if(line){c.strokeStyle=line;c.lineWidth=lw;c.stroke()}
}
function text(c,s,x,y,size,col,font='system-ui',weight=750){
 c.textAlign='center';c.textBaseline='middle';c.fillStyle=col;c.font=weight+' '+size+'px '+font;c.fillText(s,x,y)
}
function wood(){
 bg.width=canvas.width;bg.height=canvas.height
 const c=bg.getContext('2d');c.scale(scale,scale)
 let seed=27;const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const g=c.createRadialGradient(W*.5,H*.45,0,W*.5,H*.5,Math.hypot(W,H)*.57)
 g.addColorStop(0,'#834f2e');g.addColorStop(.63,'#562f1a');g.addColorStop(1,'#29170f');c.fillStyle=g;c.fillRect(0,0,W,H)
 for(let i=0;i<1500;i++){
  const y=rand()*H,x=rand()*W,r=rand()*W*.55
  c.beginPath();c.moveTo(x-r,y);c.bezierCurveTo(x-r/2,y+rand()*8,x+r/2,y-rand()*8,x+r,y+rand()*3)
  c.strokeStyle=i%3?'#1d0b050e':'#ffcf8112';c.lineWidth=.2+rand()*1.3;c.stroke()
 }
 for(let i=1;i<6;i++){c.fillStyle='#14090638';c.fillRect(0,H*i/6,W,1);c.fillStyle='#f4c78911';c.fillRect(0,H*i/6+1,W,1)}
 rect(c,9,9,W-18,H-18,16,null,'#efbe7360')
 c.beginPath();c.ellipse(W/2,H*.482,W*.38,H*.32,0,0,TAU);c.strokeStyle='#ffd78e26';c.stroke()
 c.setLineDash([2,6]);c.beginPath();c.ellipse(W/2,H*.482,W*.38-5,H*.32-5,0,0,TAU);c.stroke()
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
function ring(x,y,r,a,color,w=2){
 const c=ctx;c.save();c.globalAlpha*=clamp(a);c.lineWidth=w;c.strokeStyle=color;c.beginPath();c.arc(x,y,r,0,TAU);c.stroke();c.restore()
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

const gold='#ffcf79',cream='#fff3dc',red='#b11935',ink='#1d2028'
const S=v=>smooth(clamp(v)),O=v=>out(clamp(v))
function shade(a){ctx.save();ctx.fillStyle='rgba(15,5,3,'+clamp(a)+')';ctx.fillRect(-20,-20,W+40,H+40);ctx.restore()}
function label(s,y,size=.22,col=cream,serif=false,x=X){text(ctx,s,x,y,size*U,col,serif?'Georgia':'system-ui',serif?700:750)}
function tag(s,y,col='#301812',sz=.208,x=X){
 const c=ctx,f=Math.max(10,U*sz);c.font='750 '+f+'px system-ui'
 const w=c.measureText(s).width+2*f
 rect(c,x-w/2,y-f,w,2*f,f,col,'#edc477aa',1)
 text(c,s,x,y,f,cream)
}
const faces=new Map
function face(rank,s){
 let key=rank+':'+s
 if(faces.has(key))return faces.get(key)
 const el=document.createElement('canvas');el.width=360;el.height=513;const c=el.getContext('2d');c.scale(4.5,4.5);c.translate(40,57)
 rect(c,-40,-57,80,114,12,'#FCFBF7','#00000038',1.5)
 if(!rank){
  rect(c,-36,-53,72,106,5,'#142743','#b58e53')
  c.save();c.clip();c.strokeStyle='#b9d8fc33';c.lineWidth=.5
  for(let i=-150;i<150;i+=6){c.beginPath();c.moveTo(i-56,-56);c.lineTo(i+56,56);c.moveTo(i-56,56);c.lineTo(i+56,-56);c.stroke()}c.restore()
  rect(c,-32,-49,64,98,4,null,'#eac183',1.2)
  for(let i=0;i<4;i++){text(c,'✧',i%2?25:-25,i<2?-41:41,10,gold,'Georgia')}
  c.rotate(Math.PI/4);rect(c,-17,-17,34,34,3,'#182b43','#edc182',1.3);c.rotate(-Math.PI/4)
  text(c,'♠',0,0,28,gold,'Georgia',400)
 }else{
  const color=s%2?'#D62828':'#141821'
  const font=getComputedStyle(document.body).fontFamily
  for(let i=0;i<2;i++){
   text(c,rank,-27,-43,rank==='10'?14:16,color,font,900)
   text(c,symbols[s],-27,-29,14,color,font,900)
   c.rotate(Math.PI)
  }
  if(rank==='A')text(c,symbols[s],0,0,37,color,font,900)
  else{
   text(c,rank,0,-8,26,color,font,900)
   text(c,symbols[s],0,13,17,color,font,900)
  }
 }
 faces.set(key,el);return el
}
// Lift drives perspective, shadow offset and penumbra separately.
function card(x,y,w,angle,rank='',s=0,z=0,tilt=0,light=1){
 const c=ctx,h=w*1.425
 c.save();c.translate(x+w*light*(.04+z*.38),y+w*(.06+z*.42));c.rotate(angle)
 c.shadowColor='#130805ba';c.shadowBlur=scale*w*(.08+z*.32);c.globalAlpha=.75-.39*z
 rect(c,-.49*w,-.49*h,w*.98,h*.98,w*.08,'#100807');c.restore()
 c.save();c.translate(x,y-z*w*.26);c.rotate(angle);c.scale(1+.16*z,1+.16*z)
 const el=face(rank,s)
 if(Math.abs(tilt)<.02)c.drawImage(el,-w/2,-h/2,w,h)
 else{
  const a=Math.cos(tilt),b=Math.sin(tilt)*.25
  for(let i=0;i<24;i++){
   const u=i/24-.5,v=u+1/24,k=1/(1-b*u),l=1/(1-b*v)
   c.drawImage(el,i*15,0,15,513,u*w*k*a,-h*k/2,(v*l-u*k)*w*a+.55,h*k)
  }
 }
 c.restore()
}

function palm(x,y,size,angle,z){
 const c=ctx;c.save();c.translate(x,y);c.rotate(angle);c.scale(size/200,size/200)
 const path=(s,fill,edge='#36170f',lw=2.7)=>{
  let p=new Path2D(s)
  if(fill){c.fillStyle=fill;c.fill(p)}
  if(edge){c.strokeStyle=edge;c.lineWidth=lw;c.stroke(p)}
 }
 const grad=(x,y,u,v,...cols)=>{let g=c.createLinearGradient(x,y,u,v);cols.forEach((col,i)=>g.addColorStop(i/(cols.length-1),col));return g}
 const outline='M-53 224 L-52 148 Q-50 126 -77 94 C-91 73 -86 31 -80 7 Q-79 -18 -46 -17 Q-25 -39 1 -25 Q22 -38 43 -15 Q76 -15 81 12 L87 58 Q89 85 61 123 L62 224Z'
 c.save();c.translate(z*37,9+z*48);c.shadowColor='#130803';c.shadowBlur=scale*size*(.09+z*.17);c.globalAlpha=.5;path(outline,'#170704',null);c.restore()
 c.translate(0,-28*z);c.scale(1+.18*z,1+.13*z)
 c.lineCap='round';c.lineJoin='round'
 // The thumb curls behind the index finger on the far side of the fist.
 const skin=grad(-96,44,86,60,'#532519','#844628','#9b5735','#804023','#452116')
 path('M-69 95 C-87 85 -102 64 -104 43 Q-106 27 -99 16 C-94 7 -83 0 -72 -4 Q-57 -9 -51 5 C-48 16 -58 23 -67 27 L-67 76Z',grad(-107,34,-70,45,'#76391f','#a96138','#854324','#391a12'))
 path('M-98 27 Q-94 13 -80 9',null,'#dc935877',4)
 path('M-101 39 Q-95 33 -89 34 M-98 43 Q-93 39 -89 39',null,'#59281c',1.7)
 path(outline,skin)
 path('M-48 125 Q-13 148 52 119 L60 179 L-50 170Z','#42190955',null)
 for(let i=0;i<4;i++){
  c.save();c.translate([-58,-17,24,62][i],[6,-8,-4,12][i]);c.rotate([-.13,-.04,.035,.17][i])
  if(i===3)c.scale(.88,.87)
  const g=grad(-23,0,19,10,'#622e18','#96512e','#c27b4d','#93502c','#592715')
  path('M-22 29 Q-25 6 -21 -7 C-18 -28 15 -28 21 -10 Q25 0 21 33 L14 57 L-18 55Z',g)
  path('M-14 -7 Q-5 -18 10 -10',null,'#fac69377',4)
  path('M-11 3 Q-3 -1 7 1 M-9 7 Q-4 5 2 6',null,'#54211088',1.7)
  c.restore()
 }
 path('M-78 34 Q-40 6 7 26 T85 33 Q94 84 54 129 Q-8 158 -54 119 L-76 87Z',grad(-75,47,76,93,'#71351c','#98532e','#a86038','#804121','#502115'),null)
 for(let i=0;i<3;i++){
  c.save();c.translate([-37,6,45][i],[10,4,10][i])
  path('M0 2 Q4 34 -3 70 L7 25Z','#421c1166',null)
  path('M-3 7 Q-6 33 -12 66',null,'#f6b48544',3)
  c.restore()
 }
 path('M-80 23 C-86 35 -87 57 -78 76 Q-70 94 -57 105 C-66 88 -59 62 -68 46Z',grad(-85,60,-60,51,'#492117','#74391f','#9b573500'),null)
 path('M-80 21 C-85 39 -84 61 -76 77',null,'#421d12',2.6)
 path('M-69 91 Q-57 108 -45 109 M-31 121 Q-5 132 24 119',null,'#4d201688',1.8)
 path('M-57 142 Q0 158 64 138 L69 193 L-65 197Z',grad(-58,145,64,160,'#a69b90','#fffbe7','#c5b7a4'),'#433029')
 path('M-69 166 Q-3 181 73 161 L106 415 L-95 415Z',grad(-70,160,74,170,'#101723','#304459','#111c30'),'#0c1220')
 path('M-60 175 Q0 190 70 170',null,'#b48948',3)
 for(let j=0;j<2;j++){c.beginPath();c.arc(48,193+j*25,8,0,TAU);c.fillStyle=gold;c.fill();c.strokeStyle='#734022';c.stroke()}
 c.restore()
}
const strokes=[
'M 66 17 C 78 -1 27 4 26 23 C 25 34 63 26 51 24 C 33 23 3 42 12 55 C 22 69 56 48 65 38',
'M 51 53 C 60 43 74 25 67 38 L 59 54 C 87 21 85 29 76 51 C 99 26 102 27 92 45 Q 84 63 112 40',
'M 133 33 C 123 19 98 49 109 53 Q 117 56 134 31 C 121 56 127 56 144 39',
'M 141 42 Q 157 22 149 39 L 143 52 C 177 11 175 32 167 43 C 158 59 181 45 199 29',
'M 21 76 Q 73 54 193 60 Q 218 61 177 69'
].map(d=>{const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);return {p,d:new Path2D(d),l:p.getTotalLength()}})
const lengthSum=strokes.reduce((v,e)=>v+e.l,0)
function autograph(t){
 const last=story.cards.at(-1)
 const c=ctx,p=O(t/570),stamp=clamp((t-2150)/330)
 const row=spread(story.cards.length)
 if(p<1)fly(story.cards,story.prior,1400,true,0,true)
 shade(.66*p)
 const x=X+row*1.25*U*(1-p),y=Y-.12*U*p,w=U*(1.35+1.69*p)
 card(x,y,w,(1-p)*row*.12-.07*p,last.rank,suits.indexOf(last.suit),0)
 if(p===1){
  tag('WINNING CARD',Y-2.98*U)
  c.save();c.translate(x+w*.055,y-w*.35);c.rotate(-.21);c.scale(w/276,w/276);c.translate(-105,-39)
  const gradient=c.createLinearGradient(0,0,0,75)
  ;['#ffeb8e','#c6890a','#ffde65','#fff7b3','#c57c03'].forEach((v,i)=>gradient.addColorStop(i/4,v))
  let remain=lengthSum*clamp((t-550)/1470)
  if(story.signer!=="Eman"){
   const q=clamp((t-550)/1470)
   c.save();c.beginPath();c.rect(-6,-16,228*q,130);c.clip()
   c.font="italic bold 56px 'Segoe Script','Brush Script MT',Georgia,serif"
   c.textAlign="center";c.textBaseline="middle"
   c.lineWidth=2;c.strokeStyle="#653408";c.fillStyle=gradient
   c.strokeText(story.signer,106,36,202);c.fillText(story.signer,106,36,202)
   c.strokeStyle="#b67210";c.stroke(strokes.at(-1).d);c.restore()
   if(q<1)text(c,"✦",q*214,42,24,gold,"Georgia")
  }else for(const s of strokes){
   if(remain<=0)break
   const amount=Math.min(s.l,remain)
   c.save();c.setLineDash([amount,s.l+2]);c.lineCap='round';c.lineJoin='round'
   c.shadowColor='#6b350d88';c.shadowBlur=5;c.shadowOffsetY=3
   c.strokeStyle='#784009';c.lineWidth=6;c.stroke(s.d)
   c.shadowColor='transparent';c.strokeStyle=gradient;c.lineWidth=4.1;c.stroke(s.d)
   c.restore()
   if(remain<s.l){
    const tip=s.p.getPointAtLength(amount)
    c.save();c.translate(tip.x,tip.y);c.shadowBlur=12;c.shadowColor='#f59703'
    for(let j=0;j<12;j++){
     const r=(t*.06+j*3)%29,a=j*2.4
     c.fillStyle=j%2?'#fff8c0':'#ffae16';c.fillRect(Math.cos(a)*r,Math.sin(a)*r,2.5,2.5)
    }
    text(c,'✦',0,0,29,'#fff9d0','Georgia');c.restore()
   }
   remain-=s.l
  }
  c.restore()
 }
 if(stamp>0){
  c.save();c.translate(X-.13*U,Y+1.25*U);c.rotate(-.07);c.scale(.85,.85)
  const k=1+.53*(1-O(stamp));c.scale(k,k);c.globalAlpha=O(stamp)
  rect(c,-1.07*U,-.26*U,2.14*U,.52*U,.055*U,'#fff2d5','#985606',2)
  label('MATCH WINNER',0,.22,'#8d4d06',false,0)
  c.restore()
  fit(story.title+' wins!',Y+2.73*U,.45,gold)
  particles(X,Y+U,clamp((t-2150)/920),gold,55)
  for(let i=0;i<60;i++){
   const f=((t-2150)/1700*(1+.35*Math.sin(i))+i*.019)%1
   c.save();c.translate(X+U*Math.sin(i*3.7)*(1.86+.98*Math.cos(i*2.7)),H*f);c.rotate(i+t*.004)
   c.fillStyle=[gold,'#ffcfc1','#af3743'][i%3];c.fillRect(-2,-2,4,9);c.restore()
  }
 }
}

const surface=document.createElement('div')
surface.className="cinema"
canvas.style.cssText="width:100%;height:100%;display:block"
const bar=document.createElement('div')
bar.className="cinema-bar"
bar.innerHTML='<button>Pause</button><input aria-label="Seek" min="0" max="1000" type="range"><select aria-label="Speed"><option value=".25">¼×</option><option value=".5">½×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option></select><button>Skip</button>'
const [pause,seek,speed,skip]=bar.children
surface.append(canvas,bar)
let frame,playing=false,full=false,queue,total,elapsed,last,story,after,hidden=[],knockFrame
function dimensions(){
 const w=canvas.clientWidth,h=canvas.clientHeight
 if(!w||!h)return
 if(W===w&&H===h&&bg.width===canvas.width&&canvas.width===Math.round(w*scale))return
 W=w;H=h;X=w/2;Y=h/2;U=Math.min(W/6.6,H/8.6,116);scale=Math.min(2,devicePixelRatio||1)
 canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale)
 ctx.setTransform(scale,0,0,scale,0,0);wood()
}
// The server already advanced. Keep the old face on screen across UI redraws.
let landing=null
function hold(gs){
 if(!landing)return
 if(gs?.discardTop?.id!==landing.id){settle();return}
 const slot=document.querySelector('#pile-discard')
 if(!slot||slot.firstElementChild===landing.shown)return
 landing.target=slot.firstElementChild
 slot.replaceChildren(landing.shown)
}
function settle(){
 if(!landing)return
 const {shown,target,moving}=landing
 landing=null
 if(shown.isConnected&&target)shown.replaceWith(target)
 moving.forEach(node=>node.remove())
}
function playFlight(old,gs,cards,seat,origins,makeCard){
 if(full||!cards.length||!old.discardTop)return
 end()
 const slot=document.querySelector('#pile-discard')
 const target=slot?.firstElementChild
 if(!target)return
 const dest=point(target),width=target.offsetWidth
 const pile=c=>{
  const box=document.createElement('div')
  box.innerHTML=makeCard(c,{pile:true,style:'transform:rotate(8deg)'})
  return box.firstElementChild
 }
 const run=landing={id:gs.discardTop.id,shown:pile(old.discardTop),target,moving:[]}
 hold(gs)
 const gap=Math.min(75,310/cards.length)
 cards.forEach((c,i)=>{
  const from=origins.get(String(c.id))||seat
  const el=pile(c)
  el.classList.add('played-flight')
  el.style.cssText='position:fixed;pointer-events:none;z-index:9998;transition:none;top:0;left:0'
  document.body.appendChild(el)
  run.moving.push(el)
  const frames=[]
  for(let k=0;k<=24;k++){
   const p=S(k/24),lift=Math.sin(Math.PI*p)
   const x=from.x+(dest.x-from.x)*p,y=from.y+(dest.y-from.y)*p-32*lift
   const scale=(from.w/width*(1-p)+p)*(1+.13*lift)
   frames.push({transform:'translate('+x+'px,'+y+'px) translate(-50%,-50%) rotate('+(8*p+10*lift)+'deg) scale('+scale+')',
    boxShadow:(lift*16)+'px '+(4+lift*18)+'px '+(10+lift*15)+'px rgba(0,0,0,.35)'})
  }
  const motion=el.animate(frames,{duration:310,delay:i*gap,fill:'both'})
  motion.onfinish=()=>{
   if(landing!==run)return
   el.remove()
   if(i===cards.length-1){settle();return}
   const next=pile(c)
   run.shown.replaceWith(next)
   run.shown=next
  }
 })
}
function end(complete=false){
 settle()
 cancelAnimationFrame(frame)
 for(const el of hidden)el.style.visibility=''
 hidden=[]
 surface.remove()
 if(full)document.getElementById('app').inert=false
 full=false;playing=false
 const f=after;after=null
 if(complete)f?.()
}
function mount(movie){
 full=movie
 surface.classList.toggle('movie',movie)
 document.body.append(surface)
 if(movie)document.getElementById('app').inert=true
 dimensions()
}
function fit(s,y,f=.28,col=cream,x=X,width=5.8*U){
 ctx.save();ctx.font='750 '+U*f+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=col
 ctx.fillText(s,x,y,width);ctx.restore()
}
function paint(c,x,y,w,a=0,z=0,b=0){
 card(x,y,w,a,c?.rank||'',suits.indexOf(c?.suit),z,b)
}
function spread(n){return Math.min(.54*(n-1),3)/2}
function fly(cards,prior,t,slow=false,offset=0,liftLast=false){
 const n=cards.length,gap=Math.min(145,550/Math.max(1,n-1)),k=slow?1.25:1
 const row=spread(n),space=2*row/Math.max(1,n-1)
 if(prior)paint(prior,X-row*U*k,Y+offset,U*k,-.07)
 for(let i=0;i<n;i++){
  if(liftLast&&i===n-1)break
  const d=t-i*gap,q=S(d/350),f=Math.sin(q*Math.PI),j=i*space-row
  paint(cards[i],X+U*k*j,Y+offset+U*k*(1-q)*1.93,U*k*(.84+q*.24),j*.12+.19*f,.87*f,.36*f)
 }
 const land=t-(n-1)*gap-350
 if(land>=0)particles(X+row*U*k,Y+offset,clamp(land/340),gold,36)
}
function photo(scene,t){
 const rows=scene.photo||[],next=rows.find(p=>p.eligible)
 fly(scene.cards,scene.prior,1400,false,-1.9*U)
 tag('PHOTO FINISH',Y-3.15*U,'#782435')
 fit(scene.title+' wins!',Y-.72*U,.43,gold)
 const dy=Math.min(.57,2.86/Math.max(1,rows.length))*U
 rows.forEach((p,i)=>{
  const y=Y-.08*U+i*dy
  ctx.save();ctx.globalAlpha=S((t-i*84)/240)
  rect(ctx,X-3*U,y-dy*.46,6*U,dy*.9,dy*.25,p===next?'#65352a':'#190f0ee0',p===next?gold:'#ffffff24')
  fit(p.name,y,.223,cream,X-1.8*U,2.08*U)
  fit(p.left+' left',y,.218,gold,X-.12*U,U)
  fit(p.status,y,.204,p.can?'#9ef0be':cream,X+1.66*U,2.39*U)
  ctx.restore()
 })
 if(next)fit(next.name+(next.can?' could go out next':' would be next'),Y+3.04*U,.262,gold)
 fit('If play continued on the final suit',Y+3.42*U,.188)
}
function clip(e,t,index){
 const cards=e.cards.map(([rank,suit])=>({rank,suit}))
 tag('HIGHLIGHT '+(index+1)+' / '+queue.length+'   ·   R'+e.round+'  T'+e.turn,Y-3*U,'#792235')
 if(e.chosen){
  chosen=suits.indexOf(e.suit);aceSuit=suits.indexOf(e.prior?.suit);orbit(X,Y-.44*U,Math.min(t,1770))
 }else if(e.knock&&!cards.length){
  if(e.prior)paint(e.prior,X,Y-U,U)
  impact(t-140,X,Y+.25*U,0)
 }else if(e.action==='DRAW'){
  const n=Math.min(12,Math.max(1,e.gain))
  for(let i=0;i<n;i++){
   const p=S((t-i*90)/460)
   paint(null,X+U*(p*(i-(n-1)/2)*.29),Y+U*(2*p-1.4),U*.89,.05*i*p,Math.sin(p*Math.PI))
  }
 }else fly(cards,e.prior,t*.49)
 rect(ctx,X-U*3,Y+1.96*U,U*6,U*1.54,U*.2,'#190e0cf7','#ce975a')
 fit(e.name,Y+2.42*U,.29,gold);fit(e.title,Y+3*U,.33)
 shade(1-S(t/170))
}
function impact(t,x,y,r){
 if(t<0||t>1300)return
 const a=t-430,b=t-755,z=a<0?1-clamp((t-205)/225)**2:b<0?Math.sin(clamp(a/325)*Math.PI):O(b/230)
 const enter=1-O(t/280)+S((t-940)/360)
 ctx.save();ctx.translate(x,y);ctx.rotate(r)
 for(let k of [a,b])if(k>=0){
  const p=clamp(k/440)
  ring(0,0,U*(.3+O(p)*1.75),1-p,'#ffda90',4)
  ring(0,0,U*(.2+O(p)*1.5),1-p,'#ffebbf',1)
 }
 if(enter<1)palm(U*(.7+enter*2.3),enter*H*.65,1.92*U,-.46+.13*z,z)
 ctx.restore()
}
function knockAudio(){
 if(!window.soundFX.enabled)return
 const a=window.soundFX._ensureCtx()
 if(!a)return
 for(const [hz,vol] of [[166,.36],[314,.23],[650,.09]])window.soundFX._tone(hz,.14,'sine',vol)
 const b=a.createBuffer(1,Math.floor(a.sampleRate*.09),a.sampleRate),d=b.getChannelData(0)
 for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/(d.length*.073))
 const src=a.createBufferSource(),filter=a.createBiquadFilter();filter.type='bandpass';filter.frequency.value=970
 src.buffer=b;src.connect(filter).connect(a.destination);src.start()
}
function render(old=elapsed){
 dimensions()
 ctx.drawImage(bg,0,0,W,H)
 let t=elapsed,i=0
 while(i<queue.length-1&&t>=queue[i][1])t-=queue[i++][1]
 const [kind,len,e]=queue[i],before=t-elapsed+old
 if(kind==='reel'){
  clip(e,t,i)
  if(e.knock&&!e.cards.length)for(const hit of [570,895])if(before<hit&&hit<=t)knockAudio()
 }else if(kind==='photo')photo(story,t)
 else if(kind==='sign'){
  autograph(t)
  if(before<2150&&t>=2150)window.soundFX._tone(784,.5,'sine',.1)
 }else {
  const slow=kind==='slow'
  tag(slow?'●  INSTANT REPLAY  ¼×':'FINAL PLAY',Y-U*2.95,slow?'#941d30':'#271912')
  fit(story.signer,Y-2.18*U,.34,gold)
  fly(story.cards,story.prior,t/(slow?4:1),slow)
 }
 if(i&&t<130)shade(.48*(1-t/130))
 seek.value=1000*elapsed/total
}
function tick(now){
 const prev=elapsed
 elapsed=Math.min(total,elapsed+Math.max(0,now-last)*Number(speed.value));last=now
 render(prev)
 if(elapsed<total)frame=requestAnimationFrame(tick)
 else if(after)end(true)
 else {playing=false;pause.textContent="Replay"}
}
function go(on){
 cancelAnimationFrame(frame);playing=on
 pause.textContent=on?"Pause":"Play"
 if(on){if(elapsed>=total)elapsed=0;last=performance.now();frame=requestAnimationFrame(tick)}
}
seek.oninput=()=>{go(false);elapsed=total*Number(seek.value)/1000;render()}
pause.onclick=()=>go(!playing)
skip.onclick=()=>end(true)
canvas.onclick=()=>{if(full)end(true)}
window.addEventListener('keydown',e=>{if(full&&e.key==='Escape')end(true)})
window.addEventListener('resize',()=>{if(full)render()})
function watch(scene,mode='win',done=null){
 if(!scene?.cards?.length)return
 end();story=scene;after=done
 const d=350+Math.min(550,(story.cards.length-1)*145)
 const win=[['finish',d+320],['photo',2800+120*(story.photo?.length||0)],['slow',4*d+760],['sign',3650]]
 queue=mode==='reel'?story.reel.map(e=>['reel',3100,e]):mode==='win'?win:win.filter(x=>x[0]===mode)
 if(!queue.length)return
 mount(true);skip.textContent=done?'Skip':'Close';speed.value=1
 total=queue.reduce((a,v)=>a+v[1],0);elapsed=0;render();go(true)
}
function point(el){
 if(!el)return {x:innerWidth/2,y:innerHeight*.8,w:64}
 const r=el.getBoundingClientRect()
 return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width}
}
function knock(pid){
 if(full)return
 cancelAnimationFrame(knockFrame)
 const start=performance.now()
 let prev=0
 const el=Array.from(document.querySelectorAll('[data-seat-id]')).find(e=>e.dataset.seatId===pid)
 const p=point(el)
 const r=el?.classList.contains('you-tab')?0:p.y<innerHeight*.24?Math.PI:p.x<innerWidth/2?Math.PI/2:-Math.PI/2
 const fx=document.createElement('canvas')
 fx.className='fist-layer'
 document.body.append(fx)
 const buffer=fx.getContext('2d'),cards=document.querySelectorAll('#pile-draw,#pile-discard')
 const layer=()=> {
  const t=performance.now()-start
  if(full||t>1310||!document.querySelector('.table-root')){fx.remove();return}
  const saved=ctx,prior=[W,H,U,X,Y,scale]
  ctx=buffer
  scale=Math.min(devicePixelRatio,2)
  W=innerWidth;H=innerHeight;X=W/2;Y=H/2;U=Math.min(W/6.4,H/7.3,112)
  if(fx.width!==Math.round(W*scale)||fx.height!==Math.round(H*scale)){fx.width=Math.round(W*scale);fx.height=Math.round(H*scale)}
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,W,H)
  impact(t,X-Math.sin(r)*U*.85,Y+Math.cos(r)*U*.85,r)
  ctx=saved;[W,H,U,X,Y,scale]=prior
  for(const hit of [430,755])if(prev<hit&&t>=hit){
   knockAudio();navigator.vibrate?.(25)
   cards.forEach(el=>el.animate([{translate:'0 0'},{translate:'0 -7px'},{translate:'0 0'}],{duration:160}))
  }
  prev=t;knockFrame=requestAnimationFrame(layer)
 }
 document.querySelectorAll('.fist-layer').forEach(e=>{if(e!==fx)e.remove()})
 layer()
}
function flight(list,returning=false){
 if(!list.length||full)return
 end();mount(false)
 const dest=point(document.querySelector('#pile-discard .card')),deck=point(document.querySelector('#pile-draw .card'))
 const start=performance.now(),duration=returning?790:310,gap=Math.min(75,310/list.length)
 const positions=list.map(({c,el,seat,draw})=>({c,draw,from:el?point(el):seat,el}))
 for(const {el} of positions)if(el){el.style.visibility='hidden';hidden.push(el)}
 function move(now){
  const t=now-start
  if(t>duration+list.length*gap||!document.querySelector('.table-root')){end();return}
  ctx.clearRect(0,0,W,H)
  positions.forEach(({c,from,draw,el},i)=>{
   const time=t-(returning?0:i*gap)
   const turn=returning?S((time-390-(list.length-1-i)*gap)/380):0
   const p=returning?O((time-15)/285)-turn:S(time/duration)
   const a=draw?deck:from,b=draw?from:dest
   const h=Math.sin(Math.PI*p),z=h*.74+(returning?p*.38:0)
   const x=a.x+(b.x-a.x)*p+U*.6*Math.sin(turn*Math.PI)
   const y=a.y+(b.y-a.y)*p-U*.23*h
   const w=a.w+(b.w-a.w)*p
   if(returning&&time>235&&time<535)ring(x,y,U*.85,1-clamp((time-235)/300),'#ff533f',5)
   if((time>=0&&p<1)||returning)paint(draw&&p<.65?null:c,x,y,w,TAU*turn+.14*p+.19*h,z,.45*h)
   if(!returning&&p===1&&el&&draw)el.style.visibility=''
  })
  frame=requestAnimationFrame(move)
 }
 frame=requestAnimationFrame(move)
}
function rejected(cards){
 flight(cards.map(c=>({c,el:document.querySelector('[data-card-id="'+CSS.escape(c.id)+'"]')})).filter(v=>v.el),true)
}
function live(old,gs,viewer,origins,makeCard){
 if(!old||!gs||old.phase!=='PLAYING'||gs.phase!=='PLAYING'||gs.roundNumber!==old.roundNumber||gs.eventCounter<=old.eventCounter)return
 const actor=gs.players.find(p=>p.id===gs.lastActorId),prior=old.players.find(p=>p.id===gs.lastActorId)
 if(!actor||!prior)return
 if(!prior.hasKnocked&&actor.hasKnocked)knock(actor.id)
 if(gs.scene?.kind==='ace'||gs.awaitingSuitChoice)return
 const seats=Array.from(document.querySelectorAll('[data-seat-id]'))
 const el=seats.find(e=>e.dataset.seatId===actor.id) ||
   (gs.config.matchFormat==='RELAY' && (seats.find(e=>e.dataset.seatId===gs.lastEvent?.incomingId)||document.querySelector('.you-tab')))
 const seat=point(el);seat.w=point(document.querySelector('#pile-draw .card')).w
 if(gs.lastActionKind==='PLAY'){
  const count=gs.discardCount-old.discardCount
  if(count>0)playFlight(old,gs,(gs.playedCards?.length?gs.playedCards:gs.lastFiveCards).slice(-count),seat,origins,makeCard)
 }else if(gs.lastActionKind==='DRAW'&&gs.lastEvent?.type!=='WRONG_CARD_PENALTY'){
  const n=actor.cardCount-prior.cardCount
  if(n<1)return
  if(actor.id===viewer){
   const ids=new Set(prior.hand.map(c=>c.id))
   flight(actor.hand.filter(c=>!ids.has(c.id)).map(c=>({c,draw:true,seat,el:document.querySelector('[data-card-id="'+CSS.escape(c.id)+'"]')})))
  }else flight(Array.from({length:Math.min(n,30)},()=>({draw:true,seat})))
 }
}
return {watch,live,rejected,end,hold,face,point, get open(){return full}}
})()

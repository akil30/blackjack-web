const profiles=(()=>{
 const dialog=document.createElement("dialog")
 dialog.className="profile-sheet"
 document.body.append(dialog)
 const icons=["♠","♥","♦","♣","🦊","🐯","🐼","🐉","🦁","🐺","🦉","🐸"]
 const colours=["#ffce78","#84dcff","#ff929d","#a9f0ce","#c6adff"]
 const $=q=>dialog.querySelector(q)
 const esc=v=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]))
 const date=t=>new Date(t*1000).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})
 const btn=(id,label,style="")=>`<button type="button" class="ac-btn ${style}" data-ac="${id}">${label}</button>`
 let user,registration,offline,history,remembered="",busy=false
 const badge=()=>`<b class="ac-id" style="color:${user.colour}"><em>${user.avatar}</em> ${esc(user.username)} ${user.is_owner?"👑":""}</b>`
 function strip(){
  if(offline)return '<small>Guest play · Profiles offline</small>'
  if(user)return `<div class="ac-row">${badge()}${btn("history","My profile")}${user.is_owner?btn("admin","Admin"):""}</div>`
  return `<div class="ac-row">${btn("login","Sign in","gold")}${registration==="closed"?"":btn("register","Create profile")}${btn("request","Forgot PIN?","link")}</div><small>Or play as a guest below</small>`
 }
 async function api(action,args={}){
  const response=await fetch("/api/account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...args,action})})
  const result=await response.json()
  if(result.error)throw Error(result.error)
  return result
 }
 function page(title,html){
  dialog.innerHTML=`<div class="ac-row"><small>♠ &nbsp; BLACKJACK</small>${btn("close","Close","link")}</div><h2>${title}</h2>${html}<p class="ac-msg" role="status"></p>`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
 }
 const input=(name,title,attrs="")=>`<label>${title}<input class="text-input" name="${name}" ${attrs}></label>`
 const pinattrs='type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required'
 const choices=()=>`<label>Player icon</label><div class="ac-options">${icons.map((v,i)=>`<label><input type="radio" name="avatar" value="${v}" ${(user?.avatar||icons[0])===v?"checked":""}><span>${v}</span></label>`).join("")}</div>
 <label>Name colour</label><div class="ac-options colours">${colours.map((v,i)=>`<label><input type="radio" name="colour" aria-label="${["Gold","Blue","Rose","Mint","Lilac"][i]}" value="${v}" ${(user?.colour||colours[0])===v?"checked":""}><span style="background:${v}"></span></label>`).join("")}</div>`
 function form(mode){
  const title={login:"Sign in",register:"Create profile",request:"Forgotten PIN",reset:"Reset PIN",owner:"Owner setup",profile:"Edit profile"}[mode]
  const confirm=["register","reset","owner"].includes(mode)
  const signin=mode==="login"
  page(title,`<form data-mode="${mode}">
  ${mode==="request"?"<p>Request a reset, then contact Eman privately. Your current PIN stays valid until you use a code.</p>":""}
  ${mode==="owner"?'<p>Reserved for Eman. Use your private Render owner key. Never share it or enter it on another site.</p>':""}
  ${mode==="profile"?choices():input("name","Username",`value="${mode==="owner"?"Eman":esc(remembered)}" ${mode==="owner"?"readonly":""} autocomplete="username" required maxlength="14" pattern="[A-Za-z0-9_]{3,14}"`)}
  ${mode==="register"?'<small>3–14 letters, numbers or underscores. Pick a unique game PIN.</small>':""}
  ${mode==="reset"?input("code","One-time code from Eman",'inputmode="numeric" maxlength="6" required autocomplete="one-time-code"'):""}
  ${signin||confirm?input("pin",confirm?"New six-digit PIN":"Six-digit PIN",pinattrs+' autocomplete="'+(confirm?"new-password":"current-password")+'"'):""}
  ${confirm?input("again","Confirm PIN",pinattrs+' autocomplete="new-password"'):""}
  ${signin||mode==="owner"?`<div id="ac-key" ${signin?'hidden':''}>${input("key","Private owner key",'type="password" autocomplete="off"')}</div>`:""}
  ${signin?`<div id="ac-link" hidden><p>New device? Open My profile on your signed-in device and tap Link device. If you lost access, request a PIN reset from Eman.</p>${input("link","Device code",'autocomplete="off" maxlength="10"')}</div>`:""}
  ${mode==="owner"?'<label><input type="checkbox" name="recover"> Recover existing owner and sign out all devices</label>':""}
  ${mode==="register"?choices():""}
  ${signin||confirm?'<label><input type="checkbox" name="remember" checked> Remember me for 30 days</label>':""}
  <button type="submit" class="ac-btn gold">${mode==="request"?"Request reset":mode==="profile"?"Save changes":title}</button></form>
  <div class="ac-row">${signin?btn("request","Forgot PIN?")+btn("owner","Owner setup","link"):btn(mode==="profile"?"history":"login","Back","link")}${mode==="request"?btn("reset","I have a code"):""}</div>`)
  if(signin){
   const show=()=>$("#ac-key").hidden=$('[name=name]').value.toLowerCase()!=="eman"
   $('[name=name]').oninput=show;show()
  }
 }
 let profileData
 const marks={HEARTS:'♥',DIAMONDS:'♦',CLUBS:'♣',SPADES:'♠'}
 const cardName=c=>c.rank+marks[c.suit]
 function radar(a,b){
  const names=['Attack','Defence','Strategy','Speed','Finishing','Resilience']
  const point=(i,r)=>[170+Math.sin(i*Math.PI/3)*r,138-Math.cos(i*Math.PI/3)*r]
  const poly=(values,colour,alpha)=>'<polygon points="'+values.map((val,i)=>point(i,.91*val).join(',')).join(' ')+'" stroke="'+colour+'" stroke-width="1.6" fill="'+colour+'" fill-opacity="'+alpha+'"/>'
  let chart=[25,50,75,100].map(n=>poly(Array(6).fill(n),'#ffffff36',.025)).join('')
  chart+=poly(a.values,'#f7c267',.24)
  if(b)chart+=poly(b.values,'#7fdfec',.18)
  chart+=names.map((n,i)=>{
   const [x,y]=point(i,130)
   return '<text x="'+x+'" y="'+(y+3)+'" text-anchor="middle" font-size="12" font-weight="bold" fill="#fff6e5">'+n+'<tspan x="'+x+'" dy="15" fill="#ffd381">'+a.values[i]+(b?'<tspan fill="#88e4ff"> / '+b.values[i]+'</tspan>':'')+'</tspan></text>'
  }).join('')
  return '<svg viewBox="0 0 340 295" style="width:100%" role="img" aria-label="Player DNA ratings">'+chart+'</svg>'
 }
 function fingerprint(other){
  const {dna,totals:s}=profileData
  const chances=s.chances||0,missed=s.chokes||0,rate=chances?100*missed/chances:0
  const label=chances<10?'Title unlocks after 10 qualifying matches':rate<=5?'Ice Cold':rate<=15?'Clinical Finisher':rate<=25?'Slightly Shaky':rate<=40?'Under Pressure':rate<=60?'Professional Bottler':'Bottle Factory'
  page("Player DNA",`<b style="color:#f7c267">${esc(user.username)} · ${esc(dna.title)}</b>
   <small>${dna.games} match${dna.games===1?'':'es'} ${dna.games<10?'· Provisional until 10 matches':''}</small>
   ${other?'<p style="color:#88e4ff">'+esc(other.name)+' · '+esc(other.dna.title)+'</p>':''}
   ${radar(dna,other?.dna)}
   <div class="ac-row">${btn("compare","Compare with a friend")}${btn("history","Back")}</div>
   <div class="ac-item"><b>Choke percentage · ${chances?rate.toFixed(1)+'%':'–'}</b>
   <p>${missed} loss${missed===1?'':'es'} after a missed match-winning play in ${chances} qualifying match${chances===1?'':'es'}.</p>
   <small>${label}. Only matches recorded with decision tracking count.</small></div>
   <details class="ac-item"><summary>How the ratings work</summary><p>Attack measures penalties inflicted per move. Defence uses the share blocked. Strategy measures cards shed per move, speed uses average decision time, and finishing uses conversion of match points. Resilience measures wins after holding at least ten cards.</p><small>Ratings are descriptive, on a 0–100 scale. A rating of 50 is used when data is missing.</small></details>`)
 }
 function review(r,back=false){
  page("My analysis",r?`<small>Private · Round ${r.round} · Turn ${r.turn}</small>
   <h3>${r.score>=500?'Missed finish':'Biggest trade-off'}</h3>
   <p>Top card ${esc(r.top)} · ${esc(r.suit)}</p>
   <div class="ac-item">Your hand<p style="font-size:19px">${esc(r.hand)}</p></div>
   <div class="ac-item"><b>Your move</b><p>${esc(r.actual)} · ${r.left} left</p>
   <b style="color:var(--accent)">Legal alternative</b><p>${esc(r.alternative)} · ${r.instead} left</p></div>
   <p>${esc(r.reason)}</p>
   ${r.otherReach==null?'':'<small>Of 52 possible ordinary top cards, your remaining hand could finish on '+r.reach+' after a knock. The alternative could finish on '+r.otherReach+'. This comparison ignores stacks and special effects. It is not a win probability.</small>'}`:
   '<p>No missed finish or clearer card-saving move was recorded for you in this match.</p>')
  if(back)dialog.insertAdjacentHTML("beforeend",btn("history","Back to profile"))
 }
 function album(){
  const items=profileData.collection
  const unique=new Set(items.map(x=>cardName(x.card))).size
  page("Signed cards",`<div class="ac-row"><b>${unique} distinct cards · ${items.length} finishes</b>${btn("history","Back")}</div>
   <p>Your final cards, in winning order. Tap a card to watch the signature.</p>
   <div class="ac-album">${items.map((item,i)=>`<button data-ac="album${i}"><strong style="color:${['HEARTS','DIAMONDS'].includes(item.card.suit)?'#af1b31':'#1c2432'}">${cardName(item.card)}</strong><em>${esc(item.signer)}</em><small>${date(item.finished).split(',')[0]}</small></button>`).join('')||'<p>Finish a winning match to sign your first card.</p>'}</div>`)
 }


 function stats(data){
  profileData=data
  history=data.matches
  const s=data.totals, values=[["Matches",s.matches],["Wins",s.wins],["Win rate",s.matches?Math.round(s.wins*100/s.matches)+"%":"–"],["Win streak",s.streak],["Best streak",s.bestStreak],["Cards played",s.played],["Biggest stack",s.peakStack],["Cards picked up",s.pickedUp],["Largest pickup",s.peakPickup],["Inflicted",s.inflicted],["Blocks",s.blocks],["Best finish",s.peakFinish],["Biggest hand",s.peakHand],["Forgot to knock",s.forgot],["Relay passes",s.batons]]
  page(badge(),`<div class="ac-row">${btn("profile","Edit profile")}${user.is_owner?"":btn("link","Link device")}</div>
  <div class="ac-row" style="margin-top:10px">${btn("dna","Player DNA","gold")}${btn("collection","Signed cards · "+data.collection.length)}</div>
  <div class="ac-stats">${values.map(([k,v])=>`<div><b>${v||0}</b>${k}</div>`).join("")}</div>
  <details class="ac-item"><summary>More statistics</summary>
  ${[["Losses",s.matches-s.wins],["Cards received as penalties",s.received],["Penalties saved",s.saved],["Stacks extended",s.stacked],["Largest combination",s.peakCombo],["Largest hand in a win",s.peakComeback],["Missed turns",s.skips],["Timeouts",s.timeouts],["Wrong plays",s.mistakes],["Average move",s.turns?(s.turnMs/s.turns/1000).toFixed(1)+"s":"–"],["Black Jacks",s.blackJacks],["Red Jacks",s.redJacks],...["♠SPADES","♥HEARTS","♦DIAMONDS","♣CLUBS"].map(x=>["Chose "+x[0],s["chose"+x.slice(1)]])].map(([k,v])=>`<p class="ac-row">${k}<b>${v||0}</b></p>`).join("")}
  <small>Cards played by rank</small><p>${["A",2,3,4,5,6,7,8,9,10,"J","Q","K"].map(r=>r+" × "+(s["rank"+r]||0)).join(" · ")}</p></details>
  <h3>Recent matches</h3>${history.map((m,i)=>`<div class="ac-item"><b>${m.won?"Victory":"Defeat"} · ${esc(m.winner)} won</b><small>${esc(m.mode.replaceAll("_"," "))} · ${date(m.finished)}</small><p>${m.roster.map(p=>esc(p.name)).join(" · ")}</p><div class="ac-row">${m.replay?.reel?.length?btn("reel"+i,"Highlights")+btn("photo"+i,"Photo finish")+btn("review"+i,"My analysis"):""}</div>${m.replay?.cards?.length?btn("play"+i,"↻ Winning play"):""}</div>`).join("")||"<p>Finish a match to see it here.</p>"}
  <div class="ac-row">${btn("logout","Sign out")}${btn("signoutAll","Forget all devices","link")}</div>`)
 }
 function admin(data){
  const open=data.registration==="open"
  page("Owner dashboard",`<div class="ac-row"><b>${data.players.length} players</b>${btn(open?"disable":"enable",open?"Close registration":"Open registration")}</div>
  <h3>Players &amp; recovery</h3><small>Verify the player privately before approving a request. Share codes only with that player.</small>
  ${data.players.map(p=>`<div class="ac-item" data-player="${esc(p.username)}"><b>${esc(p.username)} ${p.is_owner?"👑":p.banned?"· Banned":""}</b><small>Last sign-in · ${date(p.last_seen)}</small>
  ${p.requested?`<p>${p.issued?"Code valid until "+date(p.expires):"Reset requested "+date(p.requested)}</p><div class="ac-row">${btn("approve",p.issued?"Replace code":"Approve","gold")}${btn("deny","Deny")}</div>`:""}
  ${p.is_owner?"":`<details><summary>Manage</summary><div class="ac-row">${btn("rename","Rename")}${p.banned?btn("unban","Unban"):btn("ban","Ban")}${btn("stats","Reset stats")}</div></details>`}</div>`).join("")}
  <h3>Owner activity</h3>${data.audit.map(a=>`<p>${esc(a.action)} · ${esc(a.subject)}<small>${date(a.logged)}</small></p>`).join("")}`)
 }
 async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(e){
   if(!dialog.open)page("Profiles","")
   $(".ac-msg").textContent=e.message
  }finally{busy=false}
 }
 function restart(){
  sessionStorage.removeItem("bj_last_room")
  localStorage.removeItem("bj_player_name")
  location.reload()
 }
 dialog.onsubmit=e=>{
  e.preventDefault()
  const f=e.target,mode=f.dataset.mode,d=Object.fromEntries(new FormData(f))
  remembered=d.name||""
  run(async()=>{
   if(d.again!==undefined&&d.pin!==d.again)throw Error("The PINs don't match.")
   if(mode==="owner"&&d.recover&&!confirm("Replace Eman’s PIN and revoke all owner sessions?"))return
   delete d.again
   const r=await api(mode,d)
   if(r.verify){$("#ac-link").hidden=false;$('[name=link]').focus();throw Error("Enter a valid device code.")}
   if(r.message){form("reset");$(".ac-msg").textContent=r.message;return}
   restart()
  })
 }
 function click(e){
  const b=e.target.closest("[data-ac]")
  if(!b)return
  const id=b.dataset.ac,name=b.closest("[data-player]")?.dataset.player
  if(id==="close"){dialog.close();return}
  run(async()=>{
   if(["login","register","request","reset","profile","owner"].includes(id))return form(id)
   if(id==="history")return stats(await api(id))
   if(id==="dna")return fingerprint()
   if(id==="compare"){
    const name=prompt("Friend’s username")
    if(name)return fingerprint(await api("compare",{name}))
    return
   }
   if(id==="collection")return album()
   if(id.startsWith("album")){
    const item=profileData.collection[Number(id.slice(5))]
    dialog.close()
    return cinema.watch({...item,title:item.signer},"sign",()=>album())
   }
   if(id.startsWith("review"))return review(history[Number(id.slice(6))].metrics._review,true)
   if(id.startsWith("reel")||id.startsWith("photo")){
    const k=id.startsWith("reel")?"reel":"photo"
    const m=history[Number(id.slice(k.length))]
    dialog.close()
    return cinema.watch(m.replay,k,()=>stats(profileData))
   }
   if(id.startsWith("play")){
    const m=history[Number(id.slice(4))]
    dialog.close()
    tableAnimations.replay({scene:m.replay,players:[{id:1,name:m.winner}],matchWinnerId:1})
    return
   }
   if(id==="logout"||id==="signoutAll"){
    if(id==="signoutAll"&&!confirm("Sign out everywhere? You will need Eman’s help to sign in again."))return
    await api(id);restart();return
   }
   if(id==="link"){
    const r=await api(id)
    return page("Link a device",`<p>Enter this code on your other device with your username and PIN within ten minutes. Keep it private.</p><code>${r.code}</code>${btn("history","Done")}`)
   }
   if(id==="enable"||id==="disable"){await api("registration",{open:id==="enable"});registration=id==="enable"?"open":"closed"}
   if(name){
    const args={name}
    if(id==="rename"){
     args.new=prompt("New name for "+name)
     if(!args.new)return
    }
    if(!confirm((id==="approve"?"Have you verified this player privately? Issue a reset code for ":id==="stats"?"Hide previous results and reset totals for ":id+" ")+name+"?"))return
    const r=await api(id,args)
    if(r.code)return page("Reset for "+esc(name),`<code>${r.code}</code><p>Single use · Expires in ten minutes. Send privately.</p>${btn("admin","Back to admin")}`)
   }
   admin(await api("admin"))
  })
 }
 dialog.onclick=click
 return {review,get user(){return user},strip,bind(){document.querySelectorAll("#app [data-ac]").forEach(b=>b.onclick=click)},
 async init(cb){
  try{const r=await api("me");user=r.profile;registration=r.registration;offline=r.offline}
  catch{offline=true}
  cb(user)
 }}
})()


(function(){
'use strict';
var clips={"welcome": [0, 4185], "ready": [4605, 3225], "begin": [8250, 1965], "friendships": [10635, 2945], "back": [14000, 1785], "challenger": [16205, 2315], "showup": [18940, 2485], "interesting": [21845, 2245], "full": [24510, 2675], "live": [27605, 2275], "three": [30300, 575], "two": [31295, 715], "one": [32430, 695], "go": [33545, 1145], "deal": [35110, 1395], "seven": [36925, 2435], "underway": [39780, 1345], "nice": [41545, 1285], "decision": [43250, 1525], "like": [45195, 1575], "problems": [47190, 1935], "plan": [49545, 1665], "changes": [51630, 2055], "plus2": [54105, 1345], "present": [55870, 1845], "begins": [58135, 2085], "sender": [60640, 1435], "stack": [62495, 2065], "nobody": [64980, 2155], "black": [67555, 1035], "plus5": [69010, 1215], "nasty": [70645, 2065], "ruthless": [73130, 1985], "escalated": [75535, 1755], "red": [77710, 1145], "cancel": [79275, 855], "save": [80550, 1225], "today": [82195, 1125], "saved": [83740, 1945], "perfect": [86105, 2315], "nothing": [88840, 3595], "plus10": [92855, 1165], "plus15": [94440, 3875], "plus20": [98735, 4375], "plus25": [103530, 3645], "plus30": [107595, 3265], "madness": [111280, 2345], "deck": [114045, 2585], "screen": [117050, 2095], "ending": [119565, 2675], "picked": [122660, 1875], "dear": [124955, 2285], "enjoy": [127660, 1235], "bag": [129315, 1805], "collector": [131540, 2605], "soon": [134565, 2695], "options": [137680, 3345], "ace": [141445, 705], "change": [142570, 1485], "HEARTS": [144475, 835], "DIAMONDS": [145730, 1095], "CLUBS": [147245, 855], "SPADES": [148520, 1085], "miss": [150025, 1155], "notyou": [151600, 1075], "break": [153095, 1275], "down": [154790, 2165], "reverse": [157375, 915], "other": [158710, 1405], "thought": [160535, 2115], "king": [163070, 1035], "combo": [164525, 2005], "combo3": [166950, 1845], "combo4": [169215, 2745], "combo5": [172380, 2465], "whatcombo": [175265, 1855], "waiting": [177540, 1815], "knock": [179775, 715], "somebody": [180910, 1245], "away": [182575, 1975], "stop": [184970, 1855], "double": [187245, 2035], "race": [189700, 1585], "anybody": [191705, 1895], "forgot": [194020, 3225], "job": [197665, 1875], "forget": [199960, 2065], "close": [202445, 3005], "haunt": [205870, 2155], "wrong": [208445, 1175], "try": [210040, 1215], "no": [211675, 1415], "bounce": [213510, 1175], "game": [215105, 1515], "confidence": [217040, 3365], "ten": [220825, 1545], "five": [222790, 1445], "tick": [224655, 2095], "anytime": [227170, 1545], "here": [229135, 1555], "mortgage": [231110, 3545], "timeout": [235075, 725], "thinking": [236220, 3165], "hit": [239805, 2025], "egg": [242250, 2205], "snail": [244875, 2535], "laugh": [247830, 2515], "clap": [250765, 2765], "ice": [253950, 1485], "fire": [255855, 1445], "unnecessary": [257720, 2865], "personal": [261005, 1855], "leave": [263280, 2675], "teamwork": [266375, 2275], "effort": [269070, 1785], "carry": [271275, 1935], "baton": [273630, 1965], "finalleg": [276015, 1705], "neck": [278140, 1515], "comeback": [280075, 2255], "pause": [282750, 1695], "drinks": [284865, 2365], "stats": [287650, 2805], "return": [290875, 1815], "business": [293110, 1815], "winner": [295345, 1355], "over": [297120, 1575], "finish": [299115, 1725], "done": [301260, 1115], "amazing": [302795, 2605], "how": [305820, 3555], "brink": [309795, 1785], "bow": [312000, 1155], "champion": [313575, 3235], "again": [317230, 1595], "slow": [319245, 2675], "moment": [322340, 2975], "look": [325735, 2565], "more": [328720, 2915], "winning": [332055, 3575], "signed": [336050, 2655], "chaos": [339125, 2215], "reel": [341760, 2195], "standings": [344375, 3295], "now": [348090, 3995], "undisputed": [352505, 3455], "survived": [356380, 4675], "until": [361475, 5195], "goodnight": [367090, 3130]};
var ctx,buffer,loading=false,source,volume,priority=0,queue=[],clock=0,last='',config={},active=false,base=.4,duckTimer,music,testing=false,unlocked=false;
var Ctx=window.AudioContext||window.webkitAudioContext;
var media=null,stopAt=0,retryAfter=0;
function failed(){
 loading=false;retryAfter=Date.now()+30000;
 var msg='Commentary unavailable. Check static/arena-voice.mp3 and reload.';
 var el=document.getElementById('voiceNotice');
 if(!el){
  el=document.createElement('div');el.id='voiceNotice';
  el.style.cssText='position:fixed;bottom:10%;left:5%;right:5%;text-align:center;background:#301615;color:white;z-index:999999;padding:14px;font:16px Arial';
  document.body.appendChild(el);
 }
 el.textContent=msg;el.hidden=false;
 setTimeout(function(){el.hidden=true},6000)
}
function load(){
 if(Date.now()<retryAfter||!unlocked||(!active&&!testing)||buffer||loading||media)return;
 if(!ctx){
  media=new Audio('/static/arena-voice.mp3');media.onerror=failed;media.preload='auto';media.load();return;
 }
 var x=new XMLHttpRequest();
 loading=true;
 x.open('GET','/static/arena-voice.mp3',true);x.responseType='arraybuffer';
 x.timeout=20000;x.ontimeout=x.onerror=failed;;
 x.onload=function(){
  if(x.status!==200||!x.response||!x.response.byteLength){failed();return}
  ctx.decodeAudioData(x.response,function(b){buffer=b;loading=false},function(){loading=false;ctx=null;load()})
 };
 x.send()
}
function unlock(){
 unlocked=true;
 try{
  if(!ctx&&Ctx&&!media){try{ctx=new Ctx({sampleRate:24000})}catch(e){ctx=new Ctx()}volume=ctx.createGain();volume.connect(ctx.destination)}
  if(ctx&&ctx.state==='suspended'){var resumed=ctx.resume();if(resumed&&resumed.catch)resumed.catch(function(){})}
 }catch(err){ctx=null}
 load()
}
function duck(){
 clearInterval(duckTimer);
 if(!music)return;
 var end=source&&config.duck?base*.24:base,orig=music.volume,step=0;
 duckTimer=setInterval(function(){
  step++;music.volume=Math.max(0,Math.min(1,orig+(end-orig)*step/8));
  if(step===8)clearInterval(duckTimer)
 },35)
}
function end(){
 if(source&&source!==media){
  source.onended=null;
  try{source.stop();source.disconnect()}catch(e){}
 }
 if(media)media.pause();
 source=null;priority=0;stopAt=0;testing=false;duck()
}
function clear(){queue=[];last='';active=false;end()}
function speak(k,rank){
 var part=clips[k];
 if(!part||priority>rank||(!buffer&&!media))return;
 if(source&&rank<=priority&&rank<3)return;
 if(source)end();
 priority=rank;
 if(buffer){
  source=ctx.createBufferSource();source.buffer=buffer;source.connect(volume);
  volume.gain.value=config.level/100;
  source.onended=function(){if(this===source)end()};
  source.start(0,part[0]/1000,part[1]/1000);
 }else{
  source=media;media.currentTime=part[0]/1000;media.volume=config.level/100;
  stopAt=(part[0]+part[1])/1000;
  var promise=media.play();if(promise&&promise.catch)promise.catch(end)
 }
 duck()
}
function update(tv,server,allow,track){
 if(!tv||!tv.voice){clear();return}
 config=tv.voice;music=track||null;active=allow&&config.enabled;
 clock=server-Date.now();
 if(volume)volume.gain.value=config.level/100;
 if(media)media.volume=config.level/100;
 var event=tv.speech;
 if(!active||!event||(!config[event.group]&&event.group!=='manual')){
  if((!testing||!active)&&(source||queue.length))end();
  queue=[];last=event?event.time+'-'+event.seq:'';
  if(active)load();
  return
 }
 load();
 var id=event.time+'-'+event.seq;
 if(last===id){if(source)duck();return}
 last=id;
 queue=event.clips.map(function(line){return {time:event.time+line[0],key:line[1],rank:event.priority}});
}
setInterval(function(){
 if(media&&stopAt&&media.currentTime>=stopAt)end();
 if(!queue.length)return;
 var cue=queue[0],late=Date.now()+clock-cue.time;
 if(late<0)return;
 if(late>(cue.key==='welcome'?30000:cue.rank===5?2500:cue.rank===1?950:1350)){queue.shift();testing=false;return}
 if(!buffer&&(!media||media.readyState<1))return;
 if(ctx&&ctx.state==='suspended')return;
 queue.shift();
 if(active||testing)speak(cue.key,cue.rank)
},35);
function sample(){
 retryAfter=0;
 end();testing=true;unlock();queue=[{time:Date.now()+clock,key:'nice',rank:4}]
}
document.addEventListener('click',unlock,true);
document.addEventListener('touchend',unlock,true);
document.addEventListener('keydown',unlock,true);
function enableMedia(done){
 if(!media||source)return;
 var track=media;
 track.muted=true;
 function finish(ok){if(!source)track.pause();track.muted=false;done(ok)}
 try{
  var attempt=track.play();
  if(attempt&&attempt.then)attempt.then(function(){finish(true)},function(){finish(false)});
  else finish(!track.paused)
 }catch(err){finish(false)}
}
window.announcer={enableMedia:enableMedia,context:function(){return ctx},prepare:function(){active=true;unlock()},update:update,unlock:unlock,clear:clear,sample:sample,music:function(v){base=v;duck()}};
})();
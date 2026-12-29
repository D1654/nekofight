(() => {
  'use strict';
  const canvas = document.getElementById('arena'), ctx = canvas.getContext('2d'),catCanvas=document.getElementById('cat-layer'),catCtx=catCanvas.getContext('2d'),uiCanvas=document.getElementById('ui-layer'),uiCtx=uiCanvas.getContext('2d');
  const W = canvas.width, H = canvas.height, TAU = Math.PI * 2;
  const DEFAULT_RELAY='wss://neko.mikumikudance.cn/ws';
  const $ = id => document.getElementById(id);
  const keys = new Set();
  const state = { online:false, host:false, id:'you', room:'', time:0, score:0, objectiveOwner:'', contested:false, objectiveTick:0, inputTimer:0, stateTimer:0, toastTimer:0, pending:{clicks:{left:0,right:0,middle:0},scroll:0,pounce:false,pounceDirection:null,dash:false,dashDirection:null,meow:false,loading:false,toyPlay:false,toyControl:null} };
  const cats = new Map(), pickups = [
    {x:190,y:145,active:true,respawn:0}, {x:770,y:160,active:true,respawn:0}, {x:750,y:460,active:true,respawn:0}
  ];
  const toyWorlds=new Map();let toyDrag=null,toyDemo=null;
  const pawContacts=[];
  const touchMove = {x:0,y:0,active:false};
  let touchMode=matchMedia('(pointer: coarse)').matches;
  let soundEnabled=true;try{soundEnabled=localStorage.getItem('neko-sound')!=='off';}catch{}
  const audioPools=new Map(),loopAudio=new Map();
  const palette = [
    {body:'#202524', belly:'#111716', ear:'#45504b', eye:'#f4c84b', stripe:'#080a0a'},
    {body:'#ef8d27', belly:'#ffb34b', ear:'#ffbd70', eye:'#182116', stripe:'#b95016'},
    {body:'#f3f0e3', belly:'#fffdf6', ear:'#e7b1a0', eye:'#64bd7a', stripe:'#222c29'},
    {body:'#f6eee0', belly:'#fffdf6', ear:'#f0b4a7', eye:'#5c9e6c', stripe:'#e58a3a'},
    {body:'#efe2cc', belly:'#f3e8d5', ear:'#7b5748', eye:'#6fb6e8', stripe:'#4a382f'},
    {body:'#8e97a3', belly:'#a7adb7', ear:'#c8a3a6', eye:'#f2d24b', stripe:'#59626f'},
    {body:'#e2642b', belly:'#fff6ea', ear:'#bf5526', eye:'#2a1712', stripe:'#fff6ea'},
    {body:'#fff9f3', belly:'#fffdfb', ear:'#f6b8be', eye:'#3a2b2b', stripe:'#f3dcd3'},
    {body:'#8a5a3a', belly:'#d9b48c', ear:'#d9b48c', eye:'#20130c', stripe:'#d9b48c'},
    {body:'#fff4e2', belly:'#fff9ef', ear:'#cdb79c', eye:'#2a1b12', stripe:'#a86a3d'},
    {body:'#17181c', belly:'#fbfaf6', ear:'#d9dce3', eye:'#e5b437', stripe:'#d8392f'}
  ];
  const mouse = {x:W/2,y:H/2};
  let ws = null, last = performance.now(), started = false, engineClock=0, showBones=false;
  const engineMode=typeof CatController==='object'&&typeof CatRig==='object'&&typeof CatClips==='object';
  // Use the actual coat/animal registry exported by the reference CatRig.
  const engineCoats=engineMode&&CatRig.COATS?Object.keys(CatRig.COATS):['black','orange'];
  const coatChinese={black:'黑猫',orange:'橘猫',dog:'狗狗',pug:'哈巴狗',dachshund:'腊肠犬',golden:'金毛',hamster:'仓鼠',rabbit:'兔兔'};
  const styleNames=engineCoats.map(coat=>coatChinese[coat]||window.CatRig?.COATS?.[coat]?.label||coat);
  const styleCount=Math.max(1,engineCoats.length);
  const engineAnimalForStyle=style=>{const coat=engineCoats[((Number(style)||0)%styleCount+styleCount)%styleCount],animal=window.CatRig?.COATS?.[coat]?.animal;return animal||({hamster:'hamster',rabbit:'rabbit',dog:'dog',pug:'dog',dachshund:'dog',golden:'dog'}[coat]||'cat');};
  // CatRig.ELEVATION is the CatPose factory (not an angle).  The reference
  // controller projects its pointer from the body/feet pivot at 22 degrees.
  // Keep this conversion explicit so remote players never receive NaN targets.
  const engineFeetHotspot=(x,y,heading,scale=1)=>({x:x+41.8*scale*Math.sin(heading),y:y+41.8*scale*Math.cos(heading)*Math.sin(22*Math.PI/180)});
  function engineCoat(p){return engineCoats[((Number(p?.style)||0)%styleCount+styleCount)%styleCount];}
  function engineSetAnimal(p){if(!engineMode)return;CatRig.coat=engineCoat(p);CatClips.animal=CatRig.animal;}
  function ensureEngine(p,target){
    if(!engineMode)return null;
    if(!p.engine){
      const point=target||{x:p.x,y:p.y};
      engineSetAnimal(p);
      p.engine=CatController.create({x:point.x,y:point.y,scale:1,heading:p.aim,reducedMotion:false});
      p.engine.on('hit',event=>{
        // This fires inside update(), before it returns the contact pose. The
        // event coordinates are the cursor, NOT the rendered toes.
        if(event.tag && (!state.online||state.host))pawContacts.push({attacker:p,side:event.side,kind:event.tag});
        if(!p.net||state.host||p===cats.get('you')){
          cueSound(p,event.side==='both'?'live:pats':'live:pat');
          hitToyAt(p,event);
        }
      });
      p.engine.setBounds(W,H);p.engineLastX=point.x;p.engineLastY=point.y;p.engineClock=engineClock;
      p.engine.pointerMove(point.x,point.y,engineClock);
    }
    engineSetAnimal(p);return p.engine;
  }
  function engineActionName(stateName){return ({pawLeft:'paw',pawRight:'right',pawBoth:'both',spinFall:'fall',purr360:'purr',lieDown:'sleep',sleep:'sleep',wake:'wake',walk:'walk',run:'run',loading:'loading',meow:'meow',roll:'roll',stretch:'stretch'})[stateName]||stateName||'idle';}
  function triggerRemoteEngineAction(p,action){
    const paw={pawLeft:'left',pawRight:'right',pawBoth:'both'}[action];
    if(paw){const target=engineTargetFor(p),e=ensureEngine(p,target);e?.press(paw,target.x,target.y,engineClock);return !!e;}
    const trigger={spinFall:'spinFall',purr360:'purr360',stretch:'stretch',lieDown:'lieDown',sleep:'sleep',wake:'wake',loading:'loading',meow:'meow',roll:'roll'}[action];
    if(!trigger)return false;
    const e=ensureEngine(p,engineTargetFor(p));
    if(!e)return false;
    if(trigger==='meow')e.meow(.7);else e.trigger(trigger);
    return true;
  }
  function engineTargetFor(p){return p.net&&!state.host&&p!==cats.get('you')?engineFeetHotspot(p.tx??p.x,p.ty??p.y,p.targetAim??p.aim):{x:p.follower.targetX,y:p.follower.targetY};}

  function cat(id,name,style,x,y,bot=false){ return {id,name,style:((style%styleCount)+styleCount)%styleCount,x,y,renderX:x,renderY:y,vx:0,vy:0,aim:-2.3,hp:100,score:0,kos:0,attackCd:0,pounceCd:0,dashCd:0,attackT:0,hitT:0,respawn:0,dashT:0,dashVX:0,dashVY:0,dashFx:0,boost:0,phase:Math.random(),bot,think:0,stillFor:0,nextStretch:14+Math.random()*3,flash:0,pressed:false,net:false,manualPlayT:0,manualLoadingT:0,soundSeq:0,soundName:'',soundEvents:[],soundSeqSeen:0,remoteAction:'idle',remoteActionSeen:'idle',engine:null,engineOut:null,engineLastX:NaN,engineLastY:NaN,engineState:'idle',engineHitSeen:false,
    follower:{targetX:x,targetY:y,hasTarget:false,lastX:x,lastY:y,inputSeen:false,trailX:x,trailY:y,hasTrail:false,wanted:-2.3,idle:0,clock:0,velocity:0,push:0,turnRate:0,scrollIdle:9,rollSpeed:5,cooldown:0,dirX:0,runX:0,runStart:0,lastDown:null,dragging:false,held:{left:false,right:false,middle:false},clicks:{left:0,right:0,middle:0},scroll:0,reversals:[],calm:0,playFrom:12+Math.random()*2,playFor:15,toy:'yarn'},anim:NativePose.createAnimator()}; }
  // Local practice starts with only the player. Opponents appear only after
  // someone actually joins an online room; no autonomous cats in the arena.
  let initialStyle=Math.min(1,styleCount-1);try{const savedCoat=localStorage.getItem('neko-coat'),savedIndex=engineCoats.indexOf(savedCoat);if(savedIndex>=0)initialStyle=savedIndex;}catch{}
  const localCat=cat('you',styleNames[initialStyle]||'Marmalade',initialStyle,W*.32,H*.5);
  // The browser has no meaningful mouse-trail history on the first frame.
  // Seed the follower's heading toward the initial pointer so its first idle
  // pose is a readable three-quarter view instead of staring away from play.
  localCat.follower.wanted=Math.atan2((localCat.y-mouse.y)/.42,mouse.x-localCat.x);
  cats.set('you',localCat);

  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
  const actDuration={fall:2.6,purr:2,paw:.42,right:.42,both:.5,wake:.9,stretch:1.3,sleep:.9,roll:Math.PI*2/5};
  const play=(anim,act,restart=false)=>NativePose.play(anim,act,restart);
  const legacySoundNames=['fall','purr','roll','tap','tap2','voice-bear','voice-bunny','voice-cat','voice-dog','voice-fox','voice-picture'];
  const liveSoundNames=['meow1','meow2','meow3','meow4','mew1','mew2','pat','pats','rub','drop','fall','roll','purr','sleep','bark1','bark2','bark3','bark4','boof1','boof2','squeak1','squeak2','squeak3','squeak4','peep1','peep2','pant','dogsleep','hamsleep','nibble','arf1','arf2','arf3','ruff1','ruff2','ruff3','thump1','thump2','thump3','thumplow1','thumplow2','munch','rabbitsleep','wuf1','wuf2','wuf3','huff1','huff2','huff3','hufflow1','hufflow2','clack1','clack2','clack3','clacklow1','clacklow2','yip1','yip2','yip3','yiplow1','yiplow2','foxchatter','bamboo','bubbles','tide'].map(n=>`live:${n}`);
  const soundNames=[...legacySoundNames,...liveSoundNames];
  const soundUrl=name=>name.startsWith('live:')?`sounds/catcursor-live/${name.slice(5)}.mp3`:`sounds/${name}.wav`;
  let spatialAudioContext=null;const spatialRoutes=new WeakMap();
  function spatialMix(source){
    const listener=cats.get('you');if(!source||!listener||!Number.isFinite(Number(source.x))||!Number.isFinite(Number(source.y)))return{gain:1,pan:0};
    const dx=Number(source.x)-listener.x,dy=Number(source.y)-listener.y,distance=Math.hypot(dx,dy);
    return{gain:Math.max(.025,1/(1+Math.pow(distance/300,1.5))),pan:clamp(dx/(W*.42),-1,1)};
  }
  function applySpatialAudio(audio,baseVolume,source){
    const mix=spatialMix(source);audio.volume=clamp(baseVolume*mix.gain,0,1);
    try{
      const AudioContextCtor=window.AudioContext||window.webkitAudioContext;if(!AudioContextCtor)return;
      spatialAudioContext??=new AudioContextCtor();let route=spatialRoutes.get(audio);
      if(!route&&spatialAudioContext.createStereoPanner){const node=spatialAudioContext.createMediaElementSource(audio),pan=spatialAudioContext.createStereoPanner();node.connect(pan);pan.connect(spatialAudioContext.destination);route={pan};spatialRoutes.set(audio,route);}
      if(route){route.pan.pan.setTargetAtTime(mix.pan,spatialAudioContext.currentTime,.025);if(spatialAudioContext.state==='suspended')spatialAudioContext.resume().catch(()=>{});}
    }catch{/* Older browsers keep distance attenuation and centered stereo. */}
  }
  function soundPool(name,volume=.5){let pool=audioPools.get(name);if(!pool){
    // A small voice bank per sample is intentional: multiplayer should sound
    // like a noisy room, not a single global audio queue. Repeated identical
    // effects can overlap; we only recycle the oldest voice when all are busy.
    const count=name.startsWith('live:')?8:(name.startsWith('tap')?6:4);
    pool=Array.from({length:count},()=>{const a=new Audio(soundUrl(name));a.preload='auto';a.volume=volume;a._lastStarted=0;try{a.load();}catch{}return a;});audioPools.set(name,pool);
  }return pool;}
  function playSound(name,volume=.5,source=null){
    if(!soundEnabled)return;
    try{const pool=soundPool(name,volume),audio=pool.find(a=>a.paused||a.ended)||pool.reduce((oldest,current)=>current._lastStarted<oldest._lastStarted?current:oldest);applySpatialAudio(audio,volume,source);if(!audio.paused)audio.currentTime=0;audio._lastStarted=performance.now();const result=audio.play();if(result?.catch)result.catch(()=>{});}catch(e){/* Sound is optional on browsers without audio support. */}
  }
  const animalVoices={
    cat:{loud:['meow1','meow2','meow3','meow4'],soft:['mew1','mew2'],happy:'purr',sleep:'sleep'},
    dog:{loud:['bark1','bark2','bark3','bark4'],soft:['boof1','boof2'],happy:'pant',sleep:'dogsleep',again:.36},
    hamster:{loud:['squeak1','squeak2','squeak3','squeak4'],soft:['peep1','peep2'],happy:'nibble',sleep:'hamsleep'},
    pug:{loud:['arf1','arf2','arf3'],soft:['boof1','boof2'],happy:'pant',sleep:'dogsleep',again:.36},
    dachshund:{loud:['ruff1','ruff2','ruff3'],soft:['boof1','boof2'],happy:'pant',sleep:'dogsleep',again:.36},
    golden:{loud:['wuf1','wuf2','wuf3'],soft:['boof1','boof2'],happy:'pant',sleep:'dogsleep',again:.36},
    fox:{loud:['yip1','yip2','yip3'],soft:['yiplow1','yiplow2'],happy:'foxchatter',sleep:'dogsleep',again:.30},
    rabbit:{loud:['thump1','thump2','thump3'],soft:['thumplow1','thumplow2'],happy:'munch',sleep:'rabbitsleep',again:.36},
    bear:{loud:['voice-bear'],soft:['voice-bear'],happy:'purr',sleep:'sleep'}
  };
  function animalForStyle(style){return engineAnimalForStyle(style);}
  function voiceSet(p){return animalVoices[animalForStyle(p?.style??1)]||animalVoices.cat;}
  function preloadVoiceSet(p){const set=voiceSet(p);for(const name of [...set.loud,...set.soft])try{soundPool(name.startsWith('voice-')?name:`live:${name}`);}catch{}}
  function preloadSounds(){for(const name of ['live:pat','live:pats','live:rub','live:drop','live:fall','live:roll','live:purr','live:sleep'])try{soundPool(name);}catch{}preloadVoiceSet(cats.get('you'));}
  if('requestIdleCallback'in window)requestIdleCallback(preloadSounds,{timeout:1400});else setTimeout(preloadSounds,250);
  function cueSound(p,name,volume=.5){if(!p)return;p.soundSeq=(Number(p.soundSeq)||0)+1;p.soundName=name;if(!Array.isArray(p.soundEvents))p.soundEvents=[];p.soundEvents.push({seq:p.soundSeq,name,x:p.x,y:p.y});if(p.soundEvents.length>24)p.soundEvents.splice(0,p.soundEvents.length-24);playSound(name,volume,p);}
  function playMeowSound(p,loudness=p?.anim?.loudness??.7){const set=voiceSet(p),variants=loudness>.5?set.loud:set.soft,chosen=variants[Math.floor(Math.random()*variants.length)],name=chosen.startsWith('voice-')?chosen:`live:${chosen}`;cueSound(p,name,.5);if(loudness>.5&&set.again)setTimeout(()=>cueSound(p,`live:${set.loud[Math.floor(Math.random()*set.loud.length)]}`,.4),set.again*1000);}
  function setLoopSound(p,name){if(!p)return;const id=p.id,current=loopAudio.get(id);if(!soundEnabled||!name){if(current){current.audio.pause();current.audio.currentTime=0;loopAudio.delete(id);}return;}const baseVolume=/sleep$/i.test(name) ? 0.125 : 0.5;if(current?.name===name){applySpatialAudio(current.audio,current.baseVolume??baseVolume,p);return;}if(current){current.audio.pause();current.audio.currentTime=0;loopAudio.delete(id);}try{const audio=new Audio(soundUrl(name));audio.preload='auto';audio.loop=true;audio.load();applySpatialAudio(audio,baseVolume,p);loopAudio.set(id,{name,audio,baseVolume});const result=audio.play();if(result?.catch)result.catch(()=>{if(loopAudio.get(id)?.audio===audio)loopAudio.delete(id);});}catch{}}
  function updateSoundButtons(){for(const id of ['sound-toggle','sound-toggle-mobile']){const button=$(id);if(!button)continue;const icon=button.querySelector('[data-sound-icon]');button.setAttribute('aria-pressed',String(soundEnabled));button.setAttribute('aria-label',soundEnabled?'关闭声音':'打开声音');button.title=soundEnabled?'关闭声音':'打开声音';if(icon)icon.textContent=soundEnabled?'🔊':'🔇';}}
  function setSoundEnabled(enabled){soundEnabled=!!enabled;try{localStorage.setItem('neko-sound',soundEnabled?'on':'off');}catch{}if(!soundEnabled){for(const pool of audioPools.values())for(const audio of pool){audio.pause();audio.currentTime=0;}for(const current of loopAudio.values()){current.audio.pause();current.audio.currentTime=0;}loopAudio.clear();}else{for(const p of cats.values())if(p.engine)syncEngineLoopSound(p,p.engineState||'idle');else syncLoopSound(p);}updateSoundButtons();}
  function syncLoopSound(p){const animal=voiceSet(p);const name=p.anim.act==='roll'?'live:roll':p.anim.act==='purr'?`live:${animal.happy}`:p.anim.act==='sleep'||p.anim.act==='sleepLoop'?`live:${animal.sleep}`:'';setLoopSound(p,name);}
  function syncActionSound(p,previousAct){const act=p.anim.act;if(act!==previousAct){if(act==='stretch')cueSound(p,'live:rub');else if(previousAct==='stretch'&&act!=='fall')cueSound(p,'live:drop');}syncLoopSound(p);}
  function syncEngineLoopSound(p,stateName){
    const animal=voiceSet(p),name=stateName==='purr360'?`live:${animal.happy}`:stateName==='roll'?'live:roll':(stateName==='sleep'||stateName==='lieDown')?`live:${animal.sleep}`:'';
    setLoopSound(p,name);
  }
  function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
  function toast(text){$('toast').textContent=text;$('toast').classList.add('show');state.toastTimer=1.6;}
  function setConnection(text,good){for(const id of ['connection','connection-desktop']){const node=$(id);if(node){node.innerHTML='<i></i> '+text;node.style.color=good?'#a4d5ad':'#e3b68d';}}}
  function fmt(n){return n<.01?'READY':n.toFixed(1)+'s';}
  function worldPoint(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};}

  function toyFor(p,create=true){
    if(!p)return null;let body=toyWorlds.get('shared');if(body||!create)return body;
    const x=clamp(W*.74,25,W-26),y=clamp(H*.78,30,H-11);
    // The reference app has one arena-wide yarn ball, not a per-player
    // equipment slot. Keep the world object independent from coat selection.
    body={x,y,vx:0,vy:0,lift:0,liftV:0,spin:0,r:17,orientation:[.8,.36,.48,-.6,.48,.64,0,-.8,.6],heldBy:null,dragging:false,grabStartedAt:0,type:'yarn',requested:'yarn',tail:[],lastX:x,lastY:y};
    const cosElev=Math.cos(22*Math.PI/180);for(let i=0;i<15;i++)body.tail.push({x:x+body.r*.2+i*body.r*.2,y:y+(body.r*.5+Math.sin(i*.62)*body.r*.42)*cosElev});
    toyWorlds.set('shared',body);return body;
  }
  function resetToyTail(body){const cosElev=Math.cos(22*Math.PI/180);body.tail=[];for(let i=0;i<15;i++)body.tail.push({x:body.x+body.r*.2+i*body.r*.2,y:body.y+(body.r*.5+Math.sin(i*.62)*body.r*.42)*cosElev});}
  function rotateYarn(body,dx,dy){
    const worldDy=dy/Math.cos(22*Math.PI/180),distance=Math.hypot(dx,worldDy);if(distance<1e-4)return;const angle=distance/Math.max(1,body.r),axisX=worldDy/distance,axisY=-dx/distance,c=Math.cos(angle),s=Math.sin(angle),q=1-c;
    const r=[q*axisX*axisX+c,-s*axisY,q*axisX*axisY,s*axisY,c,-s*axisX,q*axisX*axisY,s*axisX,q*axisY*axisY+c],old=body.orientation||[1,0,0,0,1,0,0,0,1],next=[];
    for(let row=0;row<3;row++)for(let col=0;col<3;col++)next.push(r[row*3]*old[col]+r[row*3+1]*old[3+col]+r[row*3+2]*old[6+col]);body.orientation=next;
  }
  function constrainToyTail(body){
    const cosElev=Math.cos(22*Math.PI/180);let x=body.x,y=body.y,spacing=body.r*.55;
    for(let i=0;i<body.tail.length;i++){const node=body.tail[i],dx=node.x-x,dy=(node.y-y)/cosElev,d=Math.hypot(dx,dy);if(d>spacing){const ux=dx/d,uy=dy/d,side=Math.min(d-spacing,spacing)*.5*Math.sin(i*.75);node.x=x+ux*spacing-uy*side;node.y=y+(uy*spacing+ux*side)*cosElev;}x=node.x;y=node.y;spacing=body.r*.24;}
  }
  function resetToyWorld(type='yarn',p=cats.get('you')){
    if(!p)return;const body=toyFor(p);body.requested='yarn';body.type='yarn';
    body.x=clamp(W*.74,25,W-26);body.y=clamp(H*.78,30,H-11);body.vx=body.vy=body.lift=body.liftV=0;body.heldBy=null;body.dragging=false;body.grabStartedAt=0;body.lastX=body.x;body.lastY=body.y;body.orientation=[.8,.36,.48,-.6,.48,.64,0,-.8,.6];resetToyTail(body);
  }
  function tryGrabToy(p){
    if(!engineMode||!p)return false;const body=toyFor(p);
    const e=ensureEngine(p,p.engine?engineTargetFor(p):{x:p.x,y:p.y});if(!e)return false;const touchLift=toyDrag?.pointerType==='touch'?44*H/Math.max(1,canvas.getBoundingClientRect().height):0;e.pointerMove(toyDrag?.x??body.x,(toyDrag?.y??body.y)-touchLift,engineClock);
    const grabbed=e.grab({height:body.r*1.45,dy:body.r*Math.sin(22*Math.PI/180)});
    if(grabbed){body.heldBy=p.id;body.dragging=true;body.grabStartedAt=engineClock;body.grabPendingUntil=engineClock+600;return true;}return false;
  }
  function startToyDemo(p){
    if(!engineMode||!p||toyDemo||toyDrag?.active)return false;const body=toyFor(p);if(body.heldBy&&body.heldBy!==p.id)return false;
    ensureEngine(p,p.engine?engineTargetFor(p):{x:p.x,y:p.y});
    const centerY=body.y-(body.lift+body.r)*Math.sin(22*Math.PI/180),dir=body.x>W/2?-1:1,restore=p===cats.get('you')?(touchMode?{x:p.x+touchMove.x*120,y:p.y+touchMove.y*120}:mouse):{x:p.follower.targetX,y:p.follower.targetY};
    toyDemo={p,body,t:0,wait:0,started:false,x:body.x,y:centerY,dir,w:Math.min(300,W*.5),h:Math.min(110,centerY*.4),targetX:body.x,targetY:centerY,restoreX:restore.x,restoreY:restore.y};
    p.manualPlayT=3.75;return true;
  }
  function stopToyDemo(p){
    if(!toyDemo||p&&toyDemo.p!==p)return;const demo=toyDemo,body=demo.body,owner=demo.p;if(body.heldBy===owner.id){owner.engine?.drop();body.heldBy=null;body.dragging=false;body.vx=body.vy=0;}const restore=owner===cats.get('you')?(touchMode?{x:owner.x+touchMove.x*120,y:owner.y+touchMove.y*120}:mouse):{x:demo.restoreX,y:demo.restoreY};owner.follower.targetX=restore.x;owner.follower.targetY=restore.y;owner.follower.hasTarget=true;toyDemo=null;
  }
  function stepToyDemo(dt){
    const demo=toyDemo;if(!demo)return;const {p,body}=demo;if(!cats.has(p.id)){toyDemo=null;return;}if(body.heldBy&&body.heldBy!==p.id){stopToyDemo(p);return;}
    const engine=ensureEngine(p,{x:demo.targetX,y:demo.targetY});if(!engine){stopToyDemo(p);return;}
    if(!demo.started){
      demo.wait+=dt;demo.x=body.x;demo.y=body.y-(body.lift+body.r)*Math.sin(22*Math.PI/180);demo.targetX=demo.x;demo.targetY=demo.y;
      p.follower.targetX=demo.targetX;p.follower.targetY=demo.targetY;p.follower.hasTarget=true;engine.pointerMove(demo.x,demo.y,engineClock);
      if((p.engineOut?.away??Infinity)>40&&demo.wait<2.5)return;
      if(!engine.grab({height:body.r*1.45,dy:body.r*Math.sin(22*Math.PI/180)})){stopToyDemo(p);return;}
      demo.started=true;body.heldBy=p.id;body.dragging=true;body.grabStartedAt=engineClock;body.grabPendingUntil=engineClock+600;
    }
    demo.t+=dt;const progress=clamp((demo.t-.35)/2.9,0,1),arc=progress*progress*(3-2*progress)*Math.PI/2;
    demo.targetX=demo.x+demo.dir*demo.w*(1-Math.cos(arc))/2;demo.targetY=demo.y-demo.h*(1-Math.cos(arc))/2-demo.h*.35*Math.sin(arc);
    p.follower.targetX=demo.targetX;p.follower.targetY=demo.targetY;p.follower.hasTarget=true;
    if(demo.t>3.6)stopToyDemo(p);
  }
  function hitToyAt(p,event){
    if(!p||!event)return;const body=toyFor(p,false);if(!body)return;
    const dx=body.x-Number(event.x),dy=body.y-Number(event.y),d=Math.hypot(dx,dy/Math.cos(22*Math.PI/180)),scale=p.engineOut?.scale||1;if(!Number.isFinite(d)||d>body.r+26*scale)return;
    if(body.heldBy){cats.get(body.heldBy)?.engine?.drop();body.heldBy=null;body.dragging=false;}
    const side=event.side==='both'?0:event.side==='left'?-0.22:0.22,yaw=p.engine?._.yaw??p.aim,away=d>4?.45/d:0,cosElev=Math.cos(22*Math.PI/180);
    // Source impulse is evaluated in world X/Z, then Z is projected to screen.
    let nx=Math.sin(yaw+side)+dx*away,nz=Math.cos(yaw+side)+(dy/cosElev)*away,norm=Math.hypot(nx,nz)||1;nx/=norm;nz/=norm;
    const force=(760+160*scale)*(event.side==='both'?1.4:1);body.vx=body.vx*.2+nx*force;body.vy=body.vy*.2+nz*force*cosElev;body.liftV=Math.max(body.liftV,210);
  }
  function updateToy(dt){
    const body=toyFor(cats.get('you'));if(state.online&&!state.host&&!toyDrag?.active)return;
    const holder=body.heldBy?cats.get(body.heldBy):null,grip=holder?.engineOut?.grip;
    if(holder&&body.dragging){
      const oldX=body.x,oldY=body.y,pose=holder.engineOut,yaw=holder.engine?._.yaw??holder.aim,hotspot=pose?.hotspot||{x:body.x,y:body.y},g=grip?.on?clamp(Number(grip.g)||0,0,1):0;
      const pawX=(grip?.x??hotspot.x)+Math.sin(yaw)*body.r*.85,pawY=(grip?.y??hotspot.y)+Math.cos(yaw)*body.r*.85,hotY=hotspot.y+body.r*Math.sin(22*Math.PI/180),targetX=hotspot.x+(pawX-hotspot.x)*g,targetY=hotY+(pawY-hotY)*g;
      const age=Math.max(0,(engineClock-(body.grabStartedAt??engineClock))/1000),k=Math.max(1-Math.exp(-dt/.035),Math.min(1,age/.3));
      body.x+=(targetX-body.x)*k;body.y+=(targetY-body.y)*k;const dx=body.x-oldX,dy=body.y-oldY;body.vx=dx/Math.max(dt,.001);body.vy=dy/Math.max(dt,.001);rotateYarn(body,dx,dy);constrainToyTail(body);return;
    }
    if(holder&&engineClock<(body.grabPendingUntil||0))return;
    if(holder){holder.engine?.drop();body.heldBy=null;body.dragging=false;}
    // Port the source app's passive body/ball collision. A walking cat can
    // nudge the shared ball without clicking; paw hits remain a stronger kick.
    for(const p of cats.values()){
      if(!p.engineOut?.pose||p.respawn>0)continue;
      const scale=p.engineOut.scale||1, yaw=p.engineOut.pose.root.yaw??p.aim;
      const catZ=p.engineOut.y/Math.cos(22*Math.PI/180), catX=p.engineOut.x+Math.sin(yaw)*6*scale, catDepth=catZ+Math.cos(yaw)*6*scale;
      const previous=p.toyCollisionLast,catVX=previous?(p.engineOut.x-previous.x)/Math.max(dt,.004):0,catVZ=previous?(catZ-previous.z)/Math.max(dt,.004):0;
      p.toyCollisionLast={x:p.engineOut.x,z:catZ};
      if(body.lift>body.r*1.5)continue;
      const dx=body.x-catX,dz=body.y/Math.cos(22*Math.PI/180)-catDepth,distance=Math.hypot(dx,dz)||1,contact=13*scale+body.r;
      if(distance>=contact)continue;
      const nx=dx/distance,nz=dz/distance;body.x+=nx*(contact-distance);body.y+=nz*(contact-distance)*Math.cos(22*Math.PI/180);
      const into=(catVX-body.vx)*nx+(catVZ-body.vy/Math.cos(22*Math.PI/180))*nz;
      if(into>0){body.vx+=nx*into*1.12;body.vy+=nz*into*1.12*Math.cos(22*Math.PI/180);if(into>500)body.liftV=Math.max(body.liftV,90);}
    }
    const cosElev=Math.cos(22*Math.PI/180),oldX=body.x,oldY=body.y,speed=Math.hypot(body.vx,body.vy/cosElev);if(speed>0){const slowed=Math.max(0,speed*Math.exp(-1.05*dt)-46*dt),factor=slowed/speed;body.vx*=factor;body.vy*=factor;body.x+=body.vx*dt;body.y+=body.vy*dt;}
    rotateYarn(body,body.x-oldX,body.y-oldY);
    const toyMinX=body.r+8,toyMaxX=W-body.r*.4-toyMinX,toyMinY=(body.r+8)*1.2,toyMaxY=H-body.r*.6;
    if(body.x<toyMinX){body.x=toyMinX;body.vx=Math.abs(body.vx)*.72;}if(body.x>toyMaxX){body.x=toyMaxX;body.vx=-Math.abs(body.vx)*.72;}if(body.y<toyMinY){body.y=toyMinY;body.vy=Math.abs(body.vy)*.72;}if(body.y>toyMaxY){body.y=toyMaxY;body.vy=-Math.abs(body.vy)*.72;}
    if(body.lift>0||body.liftV>0){body.liftV-=1500*dt;body.lift+=body.liftV*dt;if(body.lift<=0){body.lift=0;body.liftV=body.liftV<-90?-body.liftV*.42:0;}}
    body.spin+=dt*body.vx*.01;constrainToyTail(body);
  }

  function attack(p,strong=false,side='left'){
    if(p.respawn>0||p.hitT>0)return false;
    stopToyDemo(p);
    // Reference Follower plays the paw pose and tap cue on every click. Keep
    // that cosmetic response independent from battle damage cooldown so fast
    // clicks/held attack never feel swallowed by combat rules.
    const canHit=p.attackCd<=0;
    if(canHit)p.attackCd=strong ? .72 : .38;
    p.attackT=strong ? .5 : .42;p.attackStrong=strong;p.attackSide=side;p.stillFor=0;p.nextStretch=12+Math.random()*5;
    if(engineMode){
      const target=engineTargetFor(p);
      ensureEngine(p,target).press(strong?'both':side,target.x,target.y,engineClock,canHit?'paw':null);
    }
    else {play(p.anim,strong?'both':side==='right'?'right':'paw',true);cueSound(p,strong?'live:pats':'live:pat');}
    p.flash=.08;
    return true;
  }

  function touchesBody(tip,body,padding){
    // q=1 is the skin of this projected rig ellipsoid. Outside it, measure
    // the gap along the center-to-tip ray, allowing a small rounded claw tip.
    for(const part of body){
      const x=tip.x-part.x,y=tip.y-part.y;
      const q=part.xx*x*x+2*part.xy*x*y+part.yy*y*y;
      if(q<=1 || Math.hypot(x,y)*(1-1/Math.sqrt(q))<=padding)return true;
    }
    return false;
  }
  function resolvePawContacts(){
    if(!pawContacts.length)return;
    const contacts=pawContacts.splice(0);
    if(cats.size<2 || (state.online&&!state.host))return;
    // Snapshot everyone after ALL controllers have advanced. One solve per
    // actor on strike frames only; simultaneous swats can trade hits.
    const frames=new Map();
    for(const p of cats.values()){
      if(p.respawn>0 || p.hp<=0 || !p.engineOut?.pose)continue;
      frames.set(p,CatRig.contactFrame(p.engineOut,engineCoat(p)));
    }
    for(const {attacker,side,kind} of contacts){
      const frame=frames.get(attacker);
      if(!frame)continue;
      const tips=side==='both'?[frame.left,frame.right]:[frame[side]];
      const damage=kind==='pounce'?38:side==='both'?34:23;
      for(const [target,other] of frames){
        if(target===attacker || target.respawn>0)continue;
        const contact=tips.find(tip=>touchesBody(tip,other.body,3*frame.scale));
        if(contact)hit(attacker,target,damage+(attacker.boost>0?10:0),contact);
      }
    }
  }
  function queueClick(side){const p=cats.get('you');if(!p||p.respawn>0)return;p.follower.clicks[side]++;if(state.online&&!state.host)state.pending.clicks[side]++;}
  function queueScroll(delta){const p=cats.get('you');if(!p||p.respawn>0)return;p.follower.scroll+=delta;if(state.online&&!state.host)state.pending.scroll+=delta;}
  function hit(a,b,amount,contact){
    b.impact={seq:(b.impact?.seq||0)+1,x:contact.x,y:contact.y};
    b.hp=Math.max(0,b.hp-amount);const hard=b.hp<=0||amount>=30;b.hitT=hard?1.35:.55;b.flash=.2;b.hitAction=hard?'spinFall':'purr360';
    if(engineMode){const e=ensureEngine(b,engineTargetFor(b));e?.trigger(b.hitAction);b.engineHitSeen=!!e;}
    else cueSound(b,hard?'live:fall':'live:drop');
    const d=Math.max(1,dist(a,b));b.x=clamp(b.x+(b.x-a.x)/d*24,38,W-38);b.y=clamp(b.y+(b.y-a.y)/d*24,68,H-30);a.score+=10;
    if(b.hp<=0){a.kos++;a.score+=100;b.respawn=1.35;if(!engineMode)play(b.anim,'fall',true);toast(a===cats.get('you')?'击倒 '+b.name+'  +100':'小心，'+b.name+' 被击倒');}
  }
  function movementDirection(p){
    const joystick=p===cats.get('you')&&touchMode&&touchMove.active&&Math.hypot(touchMove.x,touchMove.y)>.12;
    const mobileNeutral=p===cats.get('you')&&touchMode&&!joystick&&!keys.has('w')&&!keys.has('a')&&!keys.has('s')&&!keys.has('d')&&!keys.has('arrowup')&&!keys.has('arrowleft')&&!keys.has('arrowdown')&&!keys.has('arrowright');
    const keyboard=keys.has('w')||keys.has('a')||keys.has('s')||keys.has('d')||keys.has('arrowup')||keys.has('arrowleft')||keys.has('arrowdown')||keys.has('arrowright');
    let target,dx,dy,len;
    if(joystick){dx=touchMove.x;dy=touchMove.y;len=Math.hypot(dx,dy);target={x:p.x+dx/len*120,y:p.y+dy/len*120};}
    else if(mobileNeutral){const yaw=p.engine?._.yaw??p.aim;dx=engineMode?Math.sin(yaw):Math.cos(p.aim);dy=engineMode?Math.cos(yaw)*Math.sin(22*Math.PI/180):-Math.sin(p.aim);len=Math.hypot(dx,dy)||1;target={x:p.x+dx/len*120,y:p.y+dy/len*120};}
    else if(p===cats.get('you')&&!touchMode&&!keyboard){target=mouse;dx=target.x-p.x;dy=target.y-p.y;len=Math.hypot(dx,dy);}
    else{target=engineMode?engineTargetFor(p):touchMode?{x:p.x+touchMove.x*100,y:p.y+touchMove.y*100}:mouse;dx=Number(target?.x)-p.x;dy=Number(target?.y)-p.y;len=Math.hypot(dx,dy);}
    if(!Number.isFinite(len)||len<8){dx=engineMode?Math.sin(p.engine?._.yaw??p.aim):Math.cos(p.aim);dy=engineMode?Math.cos(p.engine?._.yaw??p.aim)*Math.sin(22*Math.PI/180):-Math.sin(p.aim);len=Math.hypot(dx,dy)||1;target={x:p.x+dx/len*120,y:p.y+dy/len*120};}
    return{x:dx/len,y:dy/len,target};
  }
  function pounce(p,directionHint=null){
    if(p.respawn>0||p.hitT>0||p.pounceCd>0)return false;stopToyDemo(p);p.pounceCd=1.8;p.dashT=.24;p.dashFx=.24;
    // Pounce along the actual controller target (mouse or joystick), not the
    // old sprite rig's yaw formula. It avoids the 90-degree flip in CatRig's
    // projected coordinate system and keeps the hit point in the same vector.
    let direction=movementDirection(p);
    if(directionHint&&Number.isFinite(Number(directionHint.x))&&Number.isFinite(Number(directionHint.y))&&Math.hypot(Number(directionHint.x),Number(directionHint.y))>.01){
      const n=Math.hypot(Number(directionHint.x),Number(directionHint.y));
      direction={x:Number(directionHint.x)/n,y:Number(directionHint.y)/n,target:{x:p.x+Number(directionHint.x)/n*120,y:p.y+Number(directionHint.y)/n*120}};
    }
    if(p===cats.get('you')&&state.online&&!state.host)state.pending.pounceDirection={x:direction.x,y:direction.y};
    p.dashVX=direction.x;p.dashVY=direction.y;p.attackT=.5;p.attackStrong=true;
    if(engineMode)ensureEngine(p,direction.target).press('both',direction.target.x,direction.target.y,engineClock,'pounce');
    else {p.aim=Math.atan2(-direction.y,direction.x);play(p.anim,'both',true);}
    return true;
  }
  function dash(p,directionHint=null){if(p.respawn>0||p.dashCd>0)return false;stopToyDemo(p);let direction=movementDirection(p);if(directionHint&&Number.isFinite(Number(directionHint.x))&&Number.isFinite(Number(directionHint.y))&&Math.hypot(Number(directionHint.x),Number(directionHint.y))>.01){const n=Math.hypot(Number(directionHint.x),Number(directionHint.y));direction={x:Number(directionHint.x)/n,y:Number(directionHint.y)/n,target:{x:p.x+Number(directionHint.x)/n*120,y:p.y+Number(directionHint.y)/n*120}};}if(p===cats.get('you')&&state.online&&!state.host)state.pending.dashDirection={x:direction.x,y:direction.y};p.dashCd=.72;p.dashT=.24;p.dashFx=.24;p.dashVX=direction.x;p.dashVY=direction.y;if(!engineMode)p.aim=Math.atan2(-direction.y,direction.x);if(engineMode){const e=ensureEngine(p,direction.target);e?.trigger('roll');}else play(p.anim,'dash',true);cueSound(p,'live:roll');return true;}
  function wrapAngle(a){return Math.atan2(Math.sin(a),Math.cos(a));}
  function localFollowerTarget(p,dt){
    if(toyDemo?.p===p){p.follower.targetX=toyDemo.targetX;p.follower.targetY=toyDemo.targetY;p.follower.hasTarget=true;return{x:p.follower.targetX,y:p.follower.targetY};}
    if(toyDrag?.active&&toyDrag.p===p){const lift=toyDrag.pointerType==='touch'?44*H/Math.max(1,canvas.getBoundingClientRect().height):0;p.follower.targetX=clamp(toyDrag.x,0,W);p.follower.targetY=clamp(toyDrag.y-lift,0,H);p.follower.hasTarget=true;return{x:p.follower.targetX,y:p.follower.targetY};}
    const f=p.follower,dx=(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0)+touchMove.x,dy=(keys.has('s')||keys.has('arrowdown')?1:0)-(keys.has('w')||keys.has('arrowup')?1:0)+touchMove.y,len=Math.hypot(dx,dy);
    if(len>.01){if(!f.keyboardTarget){f.targetX=touchMode?p.x:mouse.x;f.targetY=touchMode?p.y:mouse.y;f.keyboardTarget=true;}const speed=240;f.targetX=clamp(f.targetX+dx/Math.max(1,len)*speed*dt,0,W);f.targetY=clamp(f.targetY+dy/Math.max(1,len)*speed*dt,0,H);}
    else {f.keyboardTarget=false;if(!touchMode){f.targetX=clamp(mouse.x,0,W);f.targetY=clamp(mouse.y,0,H);}}
    f.hasTarget=true;return {x:f.targetX,y:f.targetY};
  }
  function followerMove(p,dt,target){
    const f=p.follower,k=1,dx=f.inputSeen?target.x-f.lastX:0,dy=f.inputSeen?target.y-f.lastY:0,px=target.x-(f.hasTrail?f.trailX:target.x),py=(f.hasTrail?f.trailY:target.y)-target.y,leash=Math.hypot(px,py),moved=Math.hypot(dx,dy)>.5,wasIdle=f.idle;
    f.inputSeen=true;f.clock+=dt;f.cooldown-=dt;
    if(dx!==0){if(dx*f.dirX<0){if(Math.abs(f.runX)>14&&f.clock-f.runStart<.6)f.reversals.push({at:f.clock,speed:Math.abs(f.runX)/Math.max(.01,f.clock-f.runStart)});f.runX=0;f.runStart=f.clock;}if(f.runX===0)f.runStart=f.clock-dt;f.runX+=dx;f.dirX=dx;}
    f.reversals=f.reversals.filter(r=>f.clock-r.at<=1.3);let shake=null;
    if(f.reversals.length>=5&&f.cooldown<=0&&!f.held.left){const average=f.reversals.reduce((sum,r)=>sum+r.speed,0)/f.reversals.length;shake=average>1100?'fall':'purr';f.reversals=[];f.cooldown=3;}
    const activity=moved||f.clicks.left+f.clicks.right+f.clicks.middle>0||f.scroll!==0;
    f.idle=activity?0:f.idle+dt;if(activity){if(f.calm>0)f.playFrom=11+Math.random()*3;f.calm=0;}else f.calm+=dt;
    if(f.idle<wasIdle)p.nextStretch=12+Math.random()*5;
    if(leash>12*k){f.trailX=target.x-px/leash*12*k;f.trailY=target.y+py/leash*12*k;f.hasTrail=true;f.wanted=Math.atan2(py/.62,px);}else if(!f.hasTrail){f.trailX=target.x;f.trailY=target.y;f.hasTrail=true;}
    let wanted=Number.isFinite(f.wanted)?f.wanted:p.aim;
    if(f.idle>.35&&!f.held.left&&p.anim.act!=='fall'&&p.anim.act!=='purr')wanted=Math.cos(wanted)<=0?-2.35:-.8;
    const turn=wrapAngle(wanted-p.aim);let adjusted=turn;
    // Preserve native y-up heading semantics; convert only at the screen-space boundary.
    if(Math.abs(adjusted)>2.2&&Math.sin(wanted)<.4&&Math.sin(p.aim+adjusted/2)>.1)adjusted-=adjusted>0?TAU:-TAU;
    const maxTurn=dt*15,now=clamp(adjusted*(1-Math.exp(-18*dt)),-maxTurn,maxTurn),previousX=p.x,previousY=p.y;
    p.aim=wrapAngle(p.aim+now);f.turnRate+=(now/Math.max(dt,.001)-f.turnRate)*(1-Math.exp(-20*dt));
    const goalX=target.x-Math.cos(p.aim)*33*k,goalY=target.y+Math.sin(p.aim)*33*.42*k-1,ex=goalX-p.x,ey=goalY-p.y,err=Math.hypot(ex,ey),locked=(p.anim.act==='fall'||p.anim.act==='purr')&&p.anim.age<(actDuration[p.anim.act]||0),pullIn=locked?Math.max(0,1-90/Math.max(err,1)):1;
    const factor=(1-Math.exp(-(f.held.left?22:11)*dt))*pullIn;p.x=clamp(p.x+ex*factor,38,W-38);p.y=clamp(p.y+ey*factor,68,H-30);
    const speed=err*factor/Math.max(dt,.001),unit=speed/k,push=(unit-f.velocity)*(1-Math.exp(-9*dt));f.velocity+=push;f.push=push/Math.max(dt,.001);p.vx=(p.x-previousX)/Math.max(dt,.001)/155;p.vy=(p.y-previousY)/Math.max(dt,.001)/155;
    p.anim.push=clamp(f.push/2200,-1,1);p.anim.heading=p.aim;p.anim.gait=p.anim.act==='run'?clamp(unit/120,2,3.4):clamp(unit/55,1.1,2.6);
    f.lastX=target.x;f.lastY=target.y;p.stillFor=f.idle;p.phase=(p.phase+dt*(unit>26?2.4:1.1))%1;
    return {moving:unit>26||err>9*k,unit,distance:Math.hypot(target.x-p.x,target.y-p.y),shake};
  }
  function updatePlayer(p,dt){
    if(engineMode){updateEnginePlayer(p,dt);return;}
    const previousAct=p.anim.act;
    p.attackCd=Math.max(0,p.attackCd-dt);p.pounceCd=Math.max(0,p.pounceCd-dt);p.dashCd=Math.max(0,p.dashCd-dt);p.boost=Math.max(0,p.boost-dt);p.flash=Math.max(0,p.flash-dt);p.attackT=Math.max(0,p.attackT-dt);p.manualPlayT=Math.max(0,p.manualPlayT-dt);
    if(p.hitT>0){play(p.anim,'fall');NativePose.step(p.anim,dt);syncActionSound(p,previousAct);p.hitT=Math.max(0,p.hitT-dt);if(p.respawn>0)p.respawn=Math.max(0,p.respawn-dt);if(p.respawn<=0&&p.hp<=0){p.hp=100;p.x=100+Math.random()*(W-200);p.y=100+Math.random()*(H-200);toast(p===cats.get('you')?'Back in fight':'Cat returns');}return;}
    if(p.respawn>0){p.respawn-=dt;if(p.respawn<=0){p.hp=100;p.x=100+Math.random()*(W-200);p.y=100+Math.random()*(H-200);play(p.anim,'wake',true);}syncLoopSound(p);return;}
    const f=p.follower;
    if(p.dashT>0){p.dashT=Math.max(0,p.dashT-dt);p.x=clamp(p.x+Math.cos(p.aim)*410*dt,38,W-38);p.y=clamp(p.y-Math.sin(p.aim)*410*dt,68,H-30);}
    let target;
    if(p===cats.get('you'))target=localFollowerTarget(p,dt);
    else if(p.bot){f.targetX=clamp(p.x+p.vx*80,0,W);f.targetY=clamp(p.y+p.vy*80,0,H);f.hasTarget=true;target={x:f.targetX,y:f.targetY};}
    else target={x:clamp(f.targetX,0,W),y:clamp(f.targetY,0,H)};
    const motion=followerMove(p,dt,target),clicks={left:f.clicks.left,right:f.clicks.right,middle:f.clicks.middle},scroll=f.scroll;f.clicks.left=f.clicks.right=f.clicks.middle=0;f.scroll=0;
    if(motion.shake){p.attackT=0;f.lastDown=null;f.dragging=false;play(p.anim,motion.shake,true);if(motion.shake==='fall')cueSound(p,'live:fall');}
    else if(clicks.left+clicks.right+clicks.middle>0){p.aim=Math.atan2(p.y-target.y,target.x-p.x);if(clicks.left)attack(p,false,'left');else if(clicks.right)attack(p,false,'right');else attack(p,true,'left');}
    if(!motion.shake&&clicks.left>0){f.lastDown={x:target.x,y:target.y};f.dragging=false;}
    if(motion.shake||!f.held.left){f.lastDown=null;f.dragging=false;}else if(f.lastDown&&Math.hypot(target.x-f.lastDown.x,target.y-f.lastDown.y)>6)f.dragging=true;
    f.scrollIdle=scroll!==0?0:f.scrollIdle+dt;
    if(scroll!==0){const direction=scroll>0?-1:1;f.rollSpeed=clamp(Math.abs(scroll)*1.1+4,4,16)*direction;}
    if(motion.shake){}
    else if(f.dragging){if(p.anim.act!=='drag')play(p.anim,'drag',true);}
    else if(p.attackT>0)play(p.anim,p.attackStrong?'both':p.attackSide==='right'?'right':'paw');
    else if((f.held.left&&p.anim.act==='paw'||f.held.right&&p.anim.act==='right'||f.held.middle&&p.anim.act==='both')&&p.anim.age>.16)p.anim.age=.16;
    else if(p.dashT>0)play(p.anim,'dash');
    else if((p.anim.act==='fall'||p.anim.act==='purr')&&p.anim.age<(actDuration[p.anim.act]||0)){}
    else if(scroll!==0||p.anim.act==='roll'&&f.scrollIdle<.32){if(p.anim.act!=='roll'){play(p.anim,'roll',true);p.anim.phase=0;}p.anim.rollSpeed=f.rollSpeed;}
    else if((p.anim.act==='wake'||p.anim.act==='stretch')&&p.anim.age<(actDuration[p.anim.act]||0)&&!(motion.moving&&motion.distance>70)){}
    else if(motion.moving||p.dashT>0){if(p.anim.act==='sleep'||p.anim.act==='sleepLoop')play(p.anim,'wake');else play(p.anim,motion.unit>(p.anim.act==='run'?190:260)?'run':'walk');}
    else if(p.anim.act==='meow'&&p.anim.age<1.1){}
    else if(p.manualLoadingT>0&&!motion.moving){play(p.anim,'loading');p.manualLoadingT=Math.max(0,p.manualLoadingT-dt);}
    else if(p.anim.act==='loading'&&!motion.moving){}
    // A player-selected toy interaction waits until the cat is settled, then
    // holds the native play action for one full cycle. Automatic play remains
    // governed by the existing calm timer below.
    else if(p.manualPlayT>0&&!motion.moving){play(p.anim,'play');p.manualPlayT=Math.max(0,p.manualPlayT-dt);}
    else if(f.toy!=='none'&&f.calm>f.playFrom){p.anim.toys=f.toy;if(f.calm<f.playFrom+f.playFor)play(p.anim,'play');else{f.playFrom=f.calm+8+Math.random()*6;f.playFor=14+Math.random()*6;play(p.anim,'sit');}}
    else if(p.stillFor>40){if(p.anim.act!=='sleep'&&p.anim.act!=='sleepLoop')play(p.anim,'sleep');}
    else if(p.stillFor>6){if(p.stillFor>p.nextStretch){play(p.anim,'stretch',true);p.nextStretch=p.stillFor+14+Math.random()*10;}else play(p.anim,'sit');}
    else play(p.anim,'idle');
    p.anim.gait=p.anim.act==='run'?clamp(motion.unit/120,2,3.4):clamp(motion.unit/55,1.1,2.6);p.anim.heading=p.aim;p.anim.push=f.push/2200;p.anim.turnRate=f.turnRate;p.anim.held=f.held.left||f.held.right||f.held.middle;
    NativePose.step(p.anim,dt);syncActionSound(p,previousAct);
  }
  function updateEnginePlayer(p,dt){
    p.attackCd=Math.max(0,p.attackCd-dt);p.pounceCd=Math.max(0,p.pounceCd-dt);p.dashCd=Math.max(0,p.dashCd-dt);p.boost=Math.max(0,p.boost-dt);p.flash=Math.max(0,p.flash-dt);p.attackT=Math.max(0,p.attackT-dt);p.dashFx=Math.max(0,p.dashFx-dt);p.manualPlayT=Math.max(0,p.manualPlayT-dt);
    const f=p.follower;
    // The engine path bypasses the legacy follower loop, so update the local
    // mouse/joystick target explicitly before handing it to CatController.
    if(p===cats.get('you'))localFollowerTarget(p,dt);
    if(p.dashT>0){const dashStep=760*dt;f.targetX=clamp(f.targetX+p.dashVX*dashStep,24,W-24);f.targetY=clamp(f.targetY+p.dashVY*dashStep,48,H-24);f.hasTarget=true;}
    let target=engineTargetFor(p);
    const e=ensureEngine(p,target);if(!e)return;
    if(p.net&&p!==cats.get('you')&&p.remoteActionSeen!==p.remoteAction){
      triggerRemoteEngineAction(p,p.remoteAction);p.remoteActionSeen=p.remoteAction;
    }
    if(Math.hypot(target.x-(p.engineLastX??NaN),target.y-(p.engineLastY??NaN))>.35){e.pointerMove(clamp(target.x,0,W),clamp(target.y,0,H),engineClock);p.engineLastX=target.x;p.engineLastY=target.y;}
    const previous=p.engineState;
    if(p.respawn>0){p.respawn=Math.max(0,p.respawn-dt);if(p.respawn<=0){p.hp=100;e.trigger('wake');p.engineHitSeen=false;}}
    const out=e.update(dt,engineClock);p.engineOut=out;p.engineState=out.state||'idle';p.renderX=out.x;p.renderY=out.y;
    if(!p.net||p===cats.get('you')||state.host){p.x=out.x;p.y=out.y;p.aim=e._.yaw;p.vx=(out.x-(p.prevRenderX??out.x))/Math.max(dt,.001)/155;p.vy=(out.y-(p.prevRenderY??out.y))/Math.max(dt,.001)/155;}
    else {p.x=out.x;p.y=out.y;}
    p.prevRenderX=out.x;p.prevRenderY=out.y;p.animAct=engineActionName(p.engineState);p.stillFor=p.engineState==='idle'?p.stillFor+dt:0;
    if(previous!==p.engineState){if(!p.net||state.host||p===cats.get('you')){if(p.engineState==='purr360')cueSound(p,'live:purr');if(p.engineState==='spinFall')cueSound(p,'live:fall');if(p.engineState==='stretch')cueSound(p,'live:rub');if(previous==='stretch'&&p.engineState!=='spinFall')cueSound(p,'live:drop');}syncEngineLoopSound(p,p.engineState);}
    else syncEngineLoopSound(p,p.engineState);
    const clicks={left:f.clicks.left,right:f.clicks.right,middle:f.clicks.middle};f.clicks.left=f.clicks.right=f.clicks.middle=0;
    if(clicks.left)attack(p,false,'left');else if(clicks.right)attack(p,false,'right');else if(clicks.middle)attack(p,true,'left');
    if(f.scroll){e.scroll(0,f.scroll,engineClock);f.scroll=0;}
    if(f.held.left&&p.attackT<=0)attack(p,false,'left');
    if(p.manualLoadingT>0){e.setLoading(true);p.manualLoadingT=Math.max(0,p.manualLoadingT-dt);}else if(p.engineState==='loading'&&p.stillFor>1)e.setLoading(false);
    if(p.hitT>0){p.hitT=Math.max(0,p.hitT-dt);if(p.respawn<=0&&p.hp<=0){p.hp=100;p.respawn=0;e.trigger('wake');p.engineHitSeen=false;}}
    if(p.hitT<=0&&p.hp>0&&p.engineHitSeen)p.engineHitSeen=false;
    if(p.dashT>0)p.dashT=Math.max(0,p.dashT-dt);
  }
  function think(p,dt){
    p.think-=dt;if(p.think>0||p.respawn>0||p.hitT>0)return;p.think=.1+Math.random()*.16;
    const me=cats.get('you');let target=me, best=Infinity;
    for(const q of pickups)if(q.active){const d=Math.hypot(q.x-p.x,q.y-p.y);if(d<best){best=d;target=q;}}
    if(target.x!==undefined){const dx=target.x-p.x,dy=target.y-p.y,d=Math.max(1,Math.hypot(dx,dy));p.vx=dx/d;p.vy=dy/d;p.aim=Math.atan2(-dy,dx);p.pressed=d>15;}
    // Bots are disabled in local practice. This path is retained only for an
    // intentionally bot-controlled actor; ordinary rooms use real players.
    if(target===me){const d=dist(p,me);if(d<94&&p.attackCd<=0&&Math.random()<.7)attack(p);else if(d>180&&p.pounceCd<=0&&Math.random()<.08)pounce(p);}
  }
  function objective(dt){
    const alive=[...cats.values()].filter(p=>p.respawn<=0), inside=alive.filter(p=>Math.hypot(p.x-W/2,p.y-H/2)<78);state.contested=inside.length>1;
    if(inside.length===1){state.objectiveOwner=inside[0].id;state.objectiveTick+=dt;if(state.objectiveTick>=1){state.objectiveTick-=1;inside[0].score+=5;if(inside[0]===cats.get('you'))toast('占领 PAW POINT  +5');}}
    else {state.objectiveOwner='';state.objectiveTick=0;}
  }
  function updatePickups(dt){
    for(const q of pickups){if(!q.active){q.respawn-=dt;if(q.respawn<=0)q.active=true;continue;}for(const p of cats.values())if(p.respawn<=0&&Math.hypot(p.x-q.x,p.y-q.y)<32){q.active=false;q.respawn=5;p.score+=20;p.hp=Math.min(100,p.hp+18);p.boost=4;toast((p===cats.get('you')?'获得狂暴！':'猫猫拿到能量星')+'  +20');break;}}
  }
  function simulation(dt){
    const p=cats.get('you');p.pressed=Math.abs(touchMove.x)+Math.abs(touchMove.y)>.01||keys.has('w')||keys.has('a')||keys.has('s')||keys.has('d');updatePlayer(p,dt);
    if(!state.online){for(const b of cats.values())if(b.bot){think(b,dt);updatePlayer(b,dt);}}
    else if(state.host){for(const b of cats.values())if(b.net)updatePlayer(b,dt);}
    else {for(const b of cats.values())if(b.net&&b!==p){b.targetAim=Number.isFinite(b.targetAim)?b.targetAim:b.aim;updateEnginePlayer(b,dt);}}
    resolvePawContacts();
    stepToyDemo(dt);
    updateToy(dt);
    if(!state.online||state.host){objective(dt);updatePickups(dt);}
    state.time+=dt;state.inputTimer+=dt;state.stateTimer+=dt;
    if(state.online&&!state.host&&state.inputTimer>.05){state.inputTimer=0;send({type:'input',targetX:p.follower.targetX,targetY:p.follower.targetY,buttons:p.follower.held,clicks:state.pending.clicks,scroll:state.pending.scroll,pounce:state.pending.pounce,pounceDirection:state.pending.pounceDirection,dash:state.pending.dash,dashDirection:state.pending.dashDirection,meow:state.pending.meow,loading:state.pending.loading,toy:p.follower.toy,toyPlay:state.pending.toyPlay,toyControl:state.pending.toyControl});state.pending.clicks={left:0,right:0,middle:0};state.pending.scroll=0;state.pending.pounce=state.pending.dash=state.pending.meow=state.pending.loading=state.pending.toyPlay=false;state.pending.pounceDirection=state.pending.dashDirection=null;state.pending.toyControl=null;}
    if(state.online&&state.host&&state.stateTimer>.05){state.stateTimer=0;sendState();}
    if(state.toastTimer>0){state.toastTimer-=dt;if(state.toastTimer<=0)$('toast').classList.remove('show');}
    updateHud();
  }
  function updateHud(){const p=cats.get('you'),score=String(p.score),clock=String(Math.floor(state.time/60)).padStart(2,'0')+':'+String(Math.floor(state.time%60)).padStart(2,'0'),objective=state.contested?'CONTESTED':state.objectiveOwner?(state.objectiveOwner===p.id?'YOU +5':'PAW POINT +5'):'PAW POINT';$('score').textContent=score;$('stage-score').textContent=score;$('clock').textContent=clock;$('stage-clock').textContent=clock;$('objective').textContent=objective;$('objective').style.color=state.contested?'#e78f86':state.objectiveOwner===p.id?'#9ee4b0':'#f5c76c';$('mobile-objective').textContent=state.contested?'CONTESTED':state.objectiveOwner?(state.objectiveOwner===p.id?'SCORING +5':'PAW POINT TAKEN'):'CAPTURE PAW POINT +5';$('roster-count').textContent=cats.size+' / 8';
    const iconFor=animal=>({dog:'🐕',hamster:'🐹',rabbit:'🐇'})[animal]||'🐈';
    $('roster').innerHTML=[...cats.values()].map(p=>{const coat=window.CatRig?.COATS?.[engineCoat(p)],animal=engineAnimalForStyle(p.style);return `<div class="roster-row"><span class="avatar" style="background:${coat?.fur||palette[p.style%palette.length].body}">${iconFor(animal)}</span><div><div class="roster-name">${escapeHtml(p.name)}${p===cats.get('you')?' · YOU':''}</div><div class="roster-sub">${p.kos} 次击倒${p.boost>0?' · 狂暴':''}</div></div><span class="hp">${Math.ceil(p.hp)} HP</span></div>`;}).join('');
    const cooldownButton=(id,seconds,total)=>{const button=$(id);if(!button)return;const label=button.querySelector('small');if(!button.dataset.readyLabel&&label)button.dataset.readyLabel=label.textContent;const ratio=clamp(seconds/total,0,1);button.classList.toggle('is-cooldown',seconds>.025);button.style.setProperty('--cooldown',String(ratio));if(label)label.textContent=seconds>.025?seconds.toFixed(1)+'s':button.dataset.readyLabel;};
    cooldownButton('touch-pounce',p.pounceCd,1.8);cooldownButton('touch-dash',p.dashCd,.72);
  }
  function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

  function draw(){
    ctx.clearRect(0,0,W,H);const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#d9f1df');g.addColorStop(1,'#bfe4cf');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    ctx.save();ctx.globalAlpha=.27;ctx.strokeStyle='#8dbca1';ctx.lineWidth=2;ctx.setLineDash([3,8]);ctx.beginPath();ctx.ellipse(W/2,H/2,W*.37,H*.34,0,0,TAU);ctx.stroke();ctx.restore();
    for(const b of [[95,108],[865,108],[95,500],[865,500]]){ctx.fillStyle='#94c394';ctx.beginPath();ctx.ellipse(b[0],b[1],25,13,0,0,TAU);ctx.fill();ctx.fillStyle='#eaa18e';ctx.beginPath();ctx.arc(b[0]+4,b[1]-16,3,0,TAU);ctx.fill();}
    ctx.fillStyle='#edf1d7';ctx.strokeStyle='#e1e8ce';ctx.lineWidth=4;ctx.beginPath();ctx.ellipse(W/2,H/2,62,48,0,0,TAU);ctx.fill();ctx.stroke();
    const contested=state.contested;ctx.strokeStyle=contested?'#df8d79':(state.objectiveOwner===state.id||state.objectiveOwner==='you')?'#6eaa79':'#e4b55d';ctx.lineWidth=3;ctx.setLineDash([7,8]);ctx.beginPath();ctx.ellipse(W/2,H/2,78,58,0,0,TAU);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=contested?'#ba6b5d':state.objectiveOwner?'#688d6d':'#96794a';ctx.font='700 11px system-ui';ctx.textAlign='center';ctx.fillText(contested?'CONTESTED':(state.objectiveOwner===state.id||state.objectiveOwner==='you')?'YOU +5':'PAW POINT',W/2,H/2-67);
    for(const q of pickups)if(q.active){const pulse=1+Math.sin(state.time*5+q.x)*.12;ctx.save();ctx.translate(q.x,q.y);ctx.scale(pulse,pulse);ctx.fillStyle='#f3bd5c';ctx.shadowColor='#e8ab4b';ctx.shadowBlur=14;ctx.beginPath();for(let i=0;i<8;i++){const r=i%2?8:15,a=-Math.PI/2+i*Math.PI/4;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}ctx.closePath();ctx.fill();ctx.restore();}
  }
  function drawCat(p){
    // Keep the native fall animation visible during a knockout; hide only after its stun ends.
    if(p.respawn>0&&p.hitT<=0)return;
    const c=uiCtx;
    c.font='600 11px system-ui';c.textAlign='center';const label=p.name+(p===cats.get('you')?'  ·  YOU':'');const width=c.measureText(label).width+18;
    // Native Rig's head/ears rise ~80px above the feet; the old sprite-era
    // plate at -82 covered the entire face. Keep both labels above the rig.
    c.fillStyle='#f8f6e9eF';roundRect(c,p.x-width/2,p.y-136,width,22,8);c.fill();c.fillStyle='#496253';c.fillText(label,p.x,p.y-121);
    // Keep the battle HP strip above the nameplate instead of across the
    // native cat's ears/eyes (the old sprite-era offset cut through the face).
    c.fillStyle='#dce9d8';roundRect(c,p.x-24,p.y-145,48,4,3);c.fillStyle=p.hp<35?'#e8897b':'#73ae7b';roundRect(c,p.x-24,p.y-145,48*Math.max(0,p.hp)/100,4,3);c.fill();
    if(p.hitT>0){const hard=p.hitT>1,phase=(state.time*12)%1;c.save();c.globalAlpha=(.35+.45*Math.sin(phase*Math.PI))*Math.min(1,p.hitT*2);c.strokeStyle=hard?'#fff4d4':'#e5a45b';c.lineWidth=hard?4:2.5;c.beginPath();c.arc(p.x,p.y-42,hard?48+phase*18:37+phase*14,0,TAU);c.stroke();c.restore();}
    if(p.hitT>0&&p.flash>0&&p.impact){
      const fade=Math.min(1,p.flash/.2),r=18-10*fade;
      c.save();c.translate(p.impact.x,p.impact.y);c.globalAlpha=fade;
      c.beginPath();
      for(let i=0;i<8;i++){
        const angle=TAU*i/8,d=i%2?r*.32:r;
        c.lineTo(Math.cos(angle)*d,Math.sin(angle)*d);
      }
      c.closePath();c.fillStyle='#fffbea';c.fill();c.strokeStyle='#de8634';c.lineWidth=1.6;c.stroke();c.restore();
    }
    if(p.boost>0){c.strokeStyle='#f5c76c';c.lineWidth=2;c.beginPath();c.arc(p.x,p.y-35,48+Math.sin(state.time*7)*3,0,TAU);c.stroke();}
  }
  function roundRect(ctx,x,y,w,h,r){
    const q=Math.max(0,Math.min(r,w/2,h/2));ctx.beginPath();ctx.moveTo(x+q,y);ctx.arcTo(x+w,y,x+w,y+h,q);ctx.arcTo(x+w,y+h,x,y+h,q);ctx.arcTo(x,y+h,x,y,q);ctx.arcTo(x,y,x+w,y,q);ctx.closePath();
  }
  function send(packet){if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(packet));}
  function connect(action,code){
    if(ws)try{ws.close();}catch{} const url=DEFAULT_RELAY;setConnection('连接中…',false);$('room-status').textContent='正在连接房间服务器…';
    let socket;try{socket=new WebSocket(url);ws=socket;}catch(e){toast('地址无效');return;}
    socket.onopen=()=>{if(ws!==socket)return;const player=cats.get('you'),style=player.style,name=styleNames[style]||player.name;player.name=name;socket.send(JSON.stringify(action==='create'?{type:'create'}:{type:'join',room:code,name,style}));};
    socket.onmessage=e=>{if(ws!==socket)return;let p;try{p=JSON.parse(e.data);}catch{return;}handlePacket(p);};socket.onclose=()=>{if(ws!==socket)return;if(state.online){state.online=false;state.host=false;state.room='';$('share-invite').hidden=true;$('invite-code').hidden=true;if($('style-picker'))$('style-picker').disabled=false;const link=new URL(location.href);link.searchParams.delete('room');history.replaceState(null,'',link);resetBots();setConnection('本地练习',false);$('room-status').textContent='房间已断开，回到本地练习。';toast('房间已断开，回到本地练习');}else if($('room-status').textContent.startsWith('正在连接')){$('room-status').textContent='连接失败，请检查服务器地址后重试。';setConnection('离线',false);}};socket.onerror=()=>{if(ws===socket){$('room-status').textContent='连接失败，请检查服务器地址后重试。';setConnection('连接失败',false);}};
  }
  function handlePacket(p){
    if(p.type==='created'||p.type==='joined'){
      state.online=true;state.host=p.type==='created';state.id=p.id;state.room=p.room||'';
      for(const id of [...cats.keys()])if(id!=='you')cats.delete(id);
      setConnection(state.host?'在线房主':'在线玩家',true);$('room').value=state.room;$('leave').hidden=false;
      $('share-invite').hidden=false;$('invite-code').hidden=false;$('invite-code').textContent='房间 '+state.room;
      const invite=inviteUrl();history.replaceState(null,'',invite);
      $('room-status').textContent=state.host?'Room created. Share the invite link.':'Joined room. Have fun!';
      closeMobileMenu();toast(state.host?'Room created':'Joined room');return;
    }
    if(p.type==='join'&&state.host){if(!cats.has(p.id))cats.set(p.id,cat(p.id,p.name||styleNames[Number(p.style)||0]||'猫猫朋友',Number.isFinite(Number(p.style))?Number(p.style):cats.size+1,W*.5,H*.5));cats.get(p.id).net=true;sendState();return;}
    if(p.type==='style'){
      const style=clamp(Number(p.style)||0,0,styleCount-1),name=styleNames[style]||p.name||'猫猫朋友';
      if(state.host){const q=cats.get(p.id);if(q&&q.net){q.style=style;q.name=name;preloadVoiceSet(q);sendState();}}
      else if(p.id&&p.id!==state.id){let q=cats.get(p.id);if(!q){q=cat(p.id,name,style,W*.5,H*.5);q.net=true;cats.set(p.id,q);}q.style=style;q.name=name;updateHud();}
      return;
    }
    if(p.type==='input'&&state.host){
      const q=cats.get(p.id);if(!q||!q.net)return;const f=q.follower;f.targetX=clamp(Number(p.targetX??q.x),0,W);f.targetY=clamp(Number(p.targetY??q.y),0,H);f.hasTarget=true;
      const buttons=p.buttons||{};f.held.left=!!buttons.left;f.held.right=!!buttons.right;f.held.middle=!!buttons.middle;const clicks=p.clicks||{};
      for(const side of ['left','right','middle'])f.clicks[side]=Math.min(8,f.clicks[side]+clamp(Number(clicks[side])||0,0,8));f.scroll+=clamp(Number(p.scroll)||0,-1200,1200);
      // Wire protocol intentionally has a single world toy, matching app.js.
      // Ignore stale clients' former per-player toy selection values.
      if(p.toy==='yarn')f.toy='yarn';
      if(p.toyControl&&typeof p.toyControl==='object'){
        const c=p.toyControl,body=toyFor(q),tx=clamp(Number(c.x)||body.x,body.r,W-body.r),ty=clamp(Number(c.y)||body.y,48,H-body.r);
        if(c.active){
          if(!body.heldBy||body.heldBy===q.id){
            const e=ensureEngine(q,{x:tx,y:ty});e?.pointerMove(tx,ty,engineClock);
            if(c.grabbed&&body.heldBy!==q.id&&e?.grab({height:body.r*1.45,dy:body.r*Math.sin(22*Math.PI/180)})){body.heldBy=q.id;body.dragging=true;body.grabStartedAt=engineClock;body.grabPendingUntil=engineClock+600;}
            if(body.heldBy===q.id)body.dragging=true;
          }
        }else if(body.heldBy===q.id){q.engine?.drop();body.heldBy=null;body.dragging=false;body.x=tx;body.y=ty;body.vx=Number(c.vx)||0;body.vy=Number(c.vy)||0;body.liftV=0;}
      }
      if(p.toyPlay)startToyDemo(q);if(p.pounce)pounce(q,p.pounceDirection);if(p.dash)dash(q,p.dashDirection);if(p.meow){ensureEngine(q,engineTargetFor(q))?.meow(.7);playMeowSound(q,.7);}if(p.loading){q.manualLoadingT=2;ensureEngine(q,engineTargetFor(q))?.setLoading(true);}return;
    }
    if(p.type==='action'&&state.host){const q=cats.get(p.id);if(q&&q.net)runManualAction(q,String(p.action||''),false);return;}
    if(p.type==='reset'&&state.host){reset();toast('房主重新开始了比赛');sendState();return;}
    if(p.type==='state'&&!state.host){applyState(p);return;}
    if(p.type==='leave'&&state.host){setLoopSound(cats.get(p.id),'');if(toyWorlds.get('shared')?.heldBy===p.id){cats.get(p.id)?.engine?.drop();toyWorlds.get('shared').heldBy=null;toyWorlds.get('shared').dragging=false;}cats.delete(p.id);sendState();return;}
    if(p.type==='host-left'){leaveRoom();}
    if(p.type==='error'){const errors={'room-not-found':'Room not found.','room-full':'Room is full (8 players max).','already-in-room':'You are already in a room.','not-in-room':'Connection lost. Rejoin the room.'};leaveRoom();$('room-status').textContent=errors[p.message]||'Connection failed. Check the server and retry.';toast(errors[p.message]||('Room error: '+(p.message||'please retry')));}
  }
  function sendState(){
    if(!state.host)return;
    const ball=toyFor(cats.get('you'),false),toyWorld=ball?{type:ball.type,x:ball.x,y:ball.y,lift:ball.lift,vx:ball.vx,vy:ball.vy,orientation:ball.orientation,heldBy:ball.heldBy==='you'?state.id:ball.heldBy,dragging:ball.dragging}:null;
    send({type:'state',objective:state.objectiveOwner==='you'?state.id:(state.objectiveOwner||''),objectiveContested:state.contested,toyWorld,players:[...cats.values()].map(p=>({
      id:p.id==='you'?state.id:p.id,name:p.name,style:p.style,x:p.x,y:p.y,vx:p.vx,vy:p.vy,aim:p.aim,
      hp:p.hp,score:p.score,kos:p.kos,respawn:p.respawn,hit:p.hitT,impact:p.hitT>0?p.impact:undefined,dash:p.dashT,boost:p.boost,
      heading:p.aim,phase:p.phase,act:p.hitT>0?(p.hitAction||'spinFall'):(p.engineState||'idle'),actAge:0,animPhase:0,animGait:1,toy:p.follower.toy,toyPlay:p.manualPlayT>0,soundSeq:p.soundSeq,soundName:p.soundName,sounds:(p.soundEvents||[]).slice(-12)
    }))});
  }
  function applyState(s){
    state.objectiveOwner=s.objective||'';state.contested=!!s.objectiveContested;
    if(s.toyWorld){const body=toyFor(cats.get('you')),oldX=body.x,oldY=body.y,world=s.toyWorld;body.type='yarn';body.requested='yarn';body.x=Number(world.x)||body.x;body.y=Number(world.y)||body.y;body.lift=Number(world.lift)||0;body.vx=Number(world.vx)||0;body.vy=Number(world.vy)||0;if(Array.isArray(world.orientation)&&world.orientation.length>=9&&world.orientation.slice(0,9).every(Number.isFinite))body.orientation=world.orientation.slice(0,9);else rotateYarn(body,body.x-oldX,body.y-oldY);body.heldBy=world.heldBy===state.id?'you':(world.heldBy||null);body.dragging=!!world.dragging;constrainToyTail(body);}
    const seen=new Set();
    for(const d of s.players||[]){
      seen.add(d.id);const local=d.id===state.id;let p=local?cats.get('you'):cats.get(d.id);const created=!p;
      if(!p){p=cat(d.id,d.name||'Cat',d.style||0,Number(d.x)||W*.5,Number(d.y)||H*.5);p.net=true;p.soundSeqSeen=Number(d.soundSeq)||0;cats.set(d.id,p);}
      p.name=d.name||p.name;const oldStyle=p.style;p.style=clamp(Number(d.style??p.style)||0,0,styleCount-1);if(p.style!==oldStyle)preloadVoiceSet(p);p.hp=Number(d.hp??p.hp);p.score=Number(d.score??p.score);p.kos=Number(d.kos??p.kos);
      p.respawn=Number(d.respawn??p.respawn);p.hitT=Number(d.hit??p.hitT);p.dashT=Number(d.dash??p.dashT);
      // A guest predicts its own movement, not damage. Replay the confirmed
      // impact once, including on the local victim, not on every snapshot.
      if(p.hitT>0 && d.impact && p.impact?.seq!==d.impact.seq){
        p.impact=d.impact;p.flash=.2;
        if(local)triggerRemoteEngineAction(p,d.act);
        else p.remoteActionSeen=null;
      }else if(p.hitT<=0)p.impact=null;
      p.boost=Number(d.boost??p.boost);if(d.toy==='yarn')p.follower.toy='yarn';if(!local&&d.toyPlay)p.manualPlayT=Math.max(p.manualPlayT,1.1);
      if(local){
        p.tx=Number(d.x);p.ty=Number(d.y);p.pressed=Math.hypot(p.tx-p.x,p.ty-p.y)>3;
        p.x+=(p.tx-p.x)*.08;p.y+=(p.ty-p.y)*.08;
      }else{
        p.tx=Number(d.x);p.ty=Number(d.y);p.vx=Number(d.vx)||0;p.vy=Number(d.vy)||0;
        p.targetAim=Number(d.heading??d.aim??p.aim);p.remoteState=typeof d.act==='string'?d.act:'idle';p.remoteAction=p.remoteState;p.phase=Number(d.phase??p.phase);
        if(p.engine&&p.remoteActionSeen!==p.remoteAction){if(triggerRemoteEngineAction(p,p.remoteAction))p.remoteActionSeen=p.remoteAction;}
      }
      if(local)p.soundSeqSeen=Number(d.soundSeq)||p.soundSeqSeen;
      else if(!created){const events=Array.isArray(d.sounds)?d.sounds:[];let newest=p.soundSeqSeen;for(const event of events){const seq=Number(event?.seq)||0,name=String(event?.name||'');if(seq>p.soundSeqSeen){newest=Math.max(newest,seq);if(soundNames.includes(name))playSound(name,.5,{x:event.x??d.x,y:event.y??d.y});}}const seq=Number(d.soundSeq)||0;if(seq>newest){newest=seq;if(soundNames.includes(String(d.soundName||'')))playSound(String(d.soundName),.5,{x:d.x,y:d.y});}p.soundSeqSeen=newest;}
    }
    for(const id of [...cats.keys()])if(id!=='you'&&!seen.has(id)){setLoopSound(cats.get(id),'');if(toyWorlds.get('shared')?.heldBy===id){toyWorlds.get('shared').heldBy=null;toyWorlds.get('shared').dragging=false;}cats.delete(id);}
  }
  function resetBots(){stopToyDemo();if(toyDrag)clearTimeout(toyDrag.grabTimer);toyDrag=null;for(const id of [...cats.keys()])if(id!=='you'){setLoopSound(cats.get(id),'');cats.delete(id);}const body=toyWorlds.get('shared');if(body&&body.heldBy&&body.heldBy!=='you'){body.heldBy=null;body.dragging=false;}}
  function leaveRoom(){try{send({type:'leave'});ws&&ws.close();}catch{}ws=null;state.online=false;state.host=false;state.room='';$('leave').hidden=true;$('share-invite').hidden=true;$('invite-code').hidden=true;if($('style-picker'))$('style-picker').disabled=false;const url=new URL(location.href);url.searchParams.delete('room');url.searchParams.delete('relay');history.replaceState(null,'',url);setConnection('Practice',false);$('room-status').textContent='Returned to local practice.';resetBots();}
  function runManualAction(p,action,sendRemote=true){
    if(!p)return;
    if(action!=='play')stopToyDemo(p);
    if(action==='meow'){if(engineMode)ensureEngine(p,engineTargetFor(p))?.meow(.7);else{p.anim.loudness=.7;play(p.anim,'meow',true);}playMeowSound(p,.7);if(state.online&&!state.host)state.pending.meow=true;}
    else if(action==='loading'){p.manualLoadingT=2;if(engineMode)ensureEngine(p,engineTargetFor(p))?.setLoading(true);else play(p.anim,'loading',true);if(state.online&&!state.host)state.pending.loading=true;}
    else if(action==='right')queueClick('right');
    else if(action==='both')queueClick('middle');
    else if(action==='roll'){if(engineMode)ensureEngine(p,engineTargetFor(p))?.trigger('roll');else queueScroll(120);}
    else if(action==='purr'){if(engineMode)ensureEngine(p,engineTargetFor(p))?.trigger('purr360');else play(p.anim,'purr',true);}
    else if(action==='play'){if(!startToyDemo(p)){if(engineMode)ensureEngine(p,engineTargetFor(p))?.trigger('stretch');else play(p.anim,'play',true);}cueSound(p,'live:rub');if(state.online&&!state.host)state.pending.toyPlay=true;}
    else if(action==='stretch'){if(engineMode)ensureEngine(p,engineTargetFor(p))?.trigger('stretch');else play(p.anim,'stretch',true);}
    else if(action==='sleep'){p.stillFor=42;if(engineMode)ensureEngine(p,engineTargetFor(p))?.trigger('lieDown');else play(p.anim,'sleep',true);}
    if(sendRemote&&state.online&&!state.host&&['purr','stretch','sleep'].includes(action))send({type:'action',action});
  }
  function reset(){stopToyDemo();if(toyDrag)clearTimeout(toyDrag.grabTimer);toyDrag=null;state.time=0;state.objectiveOwner='';state.contested=false;state.objectiveTick=0;for(const p of cats.values()){p.hp=100;p.score=0;p.kos=0;p.respawn=p.hitT=p.attackCd=p.pounceCd=p.dashCd=p.boost=p.attackT=p.dashT=p.dashFx=p.manualPlayT=p.manualLoadingT=0;p.stillFor=0;p.nextStretch=14+Math.random()*3;p.x=p.id==='you'?W*.32:W*(.4+Math.random()*.2);p.y=H*(.35+Math.random()*.3);p.renderX=p.x;p.renderY=p.y;p.engine=null;p.engineOut=null;p.engineHitSeen=false;p.remoteAction='idle';p.remoteActionSeen='idle';const f=p.follower;f.idle=0;f.clock=0;f.cooldown=0;f.velocity=0;f.scrollIdle=9;f.runX=0;f.dirX=0;f.reversals=[];f.inputSeen=false;f.wanted=p.aim;f.dragging=false;f.lastDown=null;f.hasTrail=false;f.clicks={left:0,right:0,middle:0};f.scroll=0;f.held={left:false,right:false,middle:false};if(p===cats.get('you')){f.targetX=touchMode?p.x:mouse.x;f.targetY=touchMode?p.y:mouse.y;f.hasTarget=true;}if(!engineMode)play(p.anim,'idle',true);}resetToyWorld('yarn',cats.get('you'));state.pending.toyControl=null;state.pending.clicks={left:0,right:0,middle:0};state.pending.scroll=0;state.pending.pounce=state.pending.dash=state.pending.meow=state.pending.loading=state.pending.toyPlay=false;state.pending.pounceDirection=state.pending.dashDirection=null;toast('新的比赛开始啦');}
  addEventListener('keydown',e=>{if(e.target instanceof HTMLElement&&(e.target.matches('input,textarea,select')||e.target.isContentEditable))return;const k=e.key.toLowerCase();if([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault();if(!keys.has(k)){const p=cats.get('you');if(k===' ')queueClick('left');if(k==='m')runManualAction(p,'meow');if(k==='l')runManualAction(p,'loading');if(k==='q'&&pounce(p)&&state.online&&!state.host)state.pending.pounce=true;if(k==='shift'&&dash(p)&&state.online&&!state.host)state.pending.dash=true;}keys.add(k);});addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  function toyHit(p,x,y,pointerType='mouse'){const body=toyFor(p,false);if(!body||body.type==='none')return false;const centerY=body.y-(body.lift+body.r)*Math.sin(22*Math.PI/180),distance=Math.hypot(body.x-x,centerY-y),speed=Math.hypot(body.vx,body.vy/Math.cos(22*Math.PI/180));if(distance<=body.r+(pointerType==='touch'?20:14)||speed>25&&distance<body.r+130)return true;let ax=body.x,ay=body.y;for(const node of body.tail){if(Math.hypot(node.x-x,node.y-y)<12)return true;const dx=node.x-ax,dy=node.y-ay,len=dx*dx+dy*dy||1,t=clamp(((x-ax)*dx+(y-ay)*dy)/len,0,1);if(Math.hypot(x-(ax+dx*t),y-(ay+dy*t))<8)return true;ax=node.x;ay=node.y;}return false;}
  function beginToyDrag(e,point){const p=cats.get('you');if(toyDemo)stopToyDemo();if(!p||e.button!==0||!toyHit(p,point.x,point.y,e.pointerType))return false;const body=toyFor(p);toyDrag={active:true,moved:false,grabbed:false,p,body,pointerId:e.pointerId,pointerType:e.pointerType,startX:point.x,startY:point.y,x:point.x,y:point.y,lastX:point.x,lastY:point.y,lastAt:performance.now(),vx:0,vy:0,grabTimer:0};try{canvas.setPointerCapture(e.pointerId);}catch{}const drag=toyDrag;drag.grabTimer=setTimeout(()=>{if(toyDrag===drag&&!drag.moved){drag.grabbed=tryGrabToy(p);if(!drag.grabbed)toyDrag=null;}},220);return true;}
  function moveToyDrag(e){if(!toyDrag||e.pointerId!==toyDrag.pointerId)return false;const d=toyDrag,point=worldPoint(e),now=performance.now(),elapsed=Math.max(.008,(now-d.lastAt)/1000),dx=point.x-d.lastX,dy=point.y-d.lastY;if(Math.hypot(point.x-d.startX,point.y-d.startY)>(d.pointerType==='touch'?9:4))d.moved=true;d.x=point.x;d.y=point.y;const blend=1-Math.exp(-elapsed/.06);d.vx+=(dx/elapsed-d.vx)*blend;d.vy+=(dy/elapsed-d.vy)*blend;d.lastX=point.x;d.lastY=point.y;d.lastAt=now;
    if(e.pointerType!=='touch'){touchMode=false;Object.assign(mouse,point);}d.p.follower.targetX=point.x;d.p.follower.targetY=point.y;d.p.follower.hasTarget=true;
    if(d.moved){clearTimeout(d.grabTimer);if(!d.grabbed)d.grabbed=tryGrabToy(d.p);if(!d.grabbed){toyDrag=null;return true;}if(state.online&&!state.host)state.pending.toyControl={active:true,x:point.x,y:point.y,vx:d.vx,vy:d.vy,grabbed:true};}
    return true;
  }
  function finishToyDrag(e,cancel=false){if(!toyDrag||e.pointerId!==toyDrag.pointerId)return false;const d=toyDrag,body=d.body;clearTimeout(d.grabTimer);if(!d.moved&&!d.grabbed){if(!cancel){d.p.follower.targetX=d.startX;d.p.follower.targetY=d.startY;d.p.follower.hasTarget=true;queueClick('left');}}else if(d.grabbed){d.p.engine?.drop();body.heldBy=null;body.dragging=false;const worldSpeed=Math.hypot(d.vx,d.vy/Math.cos(22*Math.PI/180)),factor=worldSpeed>0?Math.min(1,1100/worldSpeed):0;body.vx=cancel?0:d.vx*factor;body.vy=cancel?0:d.vy*factor;body.liftV=0;if(state.online&&!state.host){const shared={type:'input',targetX:d.p.follower.targetX,targetY:d.p.follower.targetY,buttons:d.p.follower.held,clicks:{},scroll:0,toy:'yarn'};send({...shared,toyControl:{active:true,x:d.x,y:d.y,vx:d.vx,vy:d.vy,grabbed:true}});send({...shared,toyControl:{active:false,x:body.x,y:body.y,vx:body.vx,vy:body.vy,grabbed:false}});state.pending.toyControl=null;}}
    toyDrag=null;return true;
  }
  function pointerButton(button,down){const p=cats.get('you');if(!p)return;const side=button===0?'left':button===2?'right':button===1?'middle':null;if(side)p.follower.held[side]=down;}
  canvas.addEventListener('pointermove',e=>{if(moveToyDrag(e))return;if(e.pointerType==='touch')return;touchMode=false;Object.assign(mouse,worldPoint(e));});
  canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){e.preventDefault();if(beginToyDrag(e,worldPoint(e)))return;return;}touchMode=false;e.preventDefault();canvas.focus();const point=worldPoint(e);Object.assign(mouse,point);if(beginToyDrag(e,point))return;pointerButton(e.button,true);if(e.button===0)queueClick('left');else if(e.button===2)queueClick('right');else if(e.button===1)queueClick('middle');});
  addEventListener('pointerup',e=>{finishToyDrag(e,false);pointerButton(e.button,false);});addEventListener('pointercancel',e=>{finishToyDrag(e,true);pointerButton(e.button,false);});canvas.addEventListener('wheel',e=>{e.preventDefault();queueScroll(e.deltaY);},{passive:false});canvas.addEventListener('contextmenu',e=>e.preventDefault());
  const picker=$('style-picker');if(picker){picker.innerHTML=engineCoats.map((coat,index)=>`<option value="${index}">${window.CatRig?.COATS?.[coat]?.label||coat} · ${coatChinese[coat]||coat}</option>`).join('');picker.value=String(cats.get('you').style);picker.addEventListener('change',()=>{const p=cats.get('you');p.style=clamp(Number(picker.value)||0,0,styleCount-1);p.name=styleNames[p.style];try{localStorage.setItem('neko-coat',engineCoat(p));}catch{}preloadVoiceSet(p);updateHud();if(state.online){send({type:'style',style:p.style,name:p.name});if(state.host)sendState();}});}
  function closeMobileMenu(){document.body.classList.remove('mobile-menu-open','desktop-menu-open');$('mobile-menu-open').setAttribute('aria-expanded','false');$('desktop-menu-open').setAttribute('aria-expanded','false');$('mobile-menu').setAttribute('aria-hidden','true');}
  function toggleMobileMenu(force){const open=typeof force==='boolean'?force:!document.body.classList.contains('mobile-menu-open');document.body.classList.toggle('mobile-menu-open',open);$('mobile-menu-open').setAttribute('aria-expanded',String(open));$('mobile-menu').setAttribute('aria-hidden',String(!open));}
  function toggleDesktopMenu(force){const open=typeof force==='boolean'?force:!document.body.classList.contains('desktop-menu-open');document.body.classList.toggle('desktop-menu-open',open);$('desktop-menu-open').setAttribute('aria-expanded',String(open));$('mobile-menu').setAttribute('aria-hidden',String(!open));}
  function inviteUrl(){const url=new URL(location.pathname,location.origin);if(state.room)url.searchParams.set('room',state.room);return url;}
  async function shareInvite(){if(!state.online||!state.room){toast('先创建一个在线房间');return;}const url=inviteUrl().href;try{if(navigator.share){await navigator.share({title:'来猫猫竞技场一起玩',text:'点开链接就能直接加入我的房间',url});return;}if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);}else{const temp=document.createElement('textarea');temp.value=url;temp.style.position='fixed';temp.style.opacity='0';document.body.append(temp);temp.select();const copied=document.execCommand('copy');temp.remove();if(!copied)throw new Error('copy unavailable');}toast('邀请链接已复制，发给朋友就能加入！');}catch(e){if(e.name!=='AbortError')toast('复制失败，请手动分享：'+url);}}
  let deferredInstall=null;
  addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstall=event;$('install-app').textContent='Install Neko Arena';});
  addEventListener('appinstalled',()=>{$('install-help').textContent='Installed. Launch from your home screen for full screen play.';$('install-app').textContent='Installed';deferredInstall=null;});
  async function installApp(){if(deferredInstall){await deferredInstall.prompt();const result=await deferredInstall.userChoice;$('install-help').textContent=result.outcome==='accepted'?'Installing...':'You can install it from the browser menu later.';deferredInstall=null;return;}if(matchMedia('(display-mode:standalone)').matches||navigator.standalone){$('install-help').textContent='Already running in standalone mode.';return;}if(/iphone|ipad|ipod/i.test(navigator.userAgent)){$('install-help').textContent='On iPhone, open in Safari, tap Share, then Add to Home Screen.';}else{$('install-help').textContent='Choose Install app or Add to Home Screen in your browser menu.';}}
  async function enterGameFullscreen(){try{if(document.fullscreenElement){await document.exitFullscreen?.();return;}const target=document.documentElement;if(!target.requestFullscreen){toast('当前浏览器不支持网页全屏，请用“添加到主屏幕”全屏打开。');return;}await target.requestFullscreen({navigationUI:'hide'});if(matchMedia('(max-width:700px), (max-width:980px) and (max-height:580px)').matches&&screen.orientation?.lock){try{await screen.orientation.lock('landscape');}catch(e){/* iOS/Safari uses installed standalone mode and physical rotation. */}}}catch(e){toast('浏览器未授予全屏，请从手机桌面图标打开。');}}
  let autoFullscreenTried=false;
  function updateOrientation(){$('rotate-screen').hidden=true;}
  addEventListener('pointerdown',e=>{if(autoFullscreenTried||e.pointerType!=='touch'||matchMedia('(display-mode: standalone)').matches||navigator.standalone||!matchMedia('(max-width:980px)').matches)return;autoFullscreenTried=true;const target=document.documentElement;if(target.requestFullscreen)target.requestFullscreen({navigationUI:'hide'}).then(()=>{const orientation=screen.orientation;if(orientation?.lock)orientation.lock('landscape').catch(()=>{});}).catch(()=>{});},{capture:true});
  updateSoundButtons();for(const id of ['sound-toggle','sound-toggle-mobile'])$(id)?.addEventListener('click',()=>setSoundEnabled(!soundEnabled));
  $('create').onclick=()=>connect('create','');$('join').onclick=()=>connect('join',$('room').value.trim().toUpperCase());$('leave').onclick=leaveRoom;$('share-invite').onclick=shareInvite;$('reset').onclick=$('menu-reset').onclick=()=>{if(state.online&&!state.host){send({type:'reset'});toast('已向房主发送重开请求');}else reset();closeMobileMenu();};$('menu-meow').onclick=()=>{runManualAction(cats.get('you'),'meow');closeMobileMenu();};$('menu-loading').onclick=()=>{runManualAction(cats.get('you'),'loading');closeMobileMenu();};$('toggle-bones').onclick=()=>{showBones=!showBones;$('toggle-bones').setAttribute('aria-pressed',String(showBones));$('toggle-bones').textContent=showBones?'◇ 隐藏骨骼':'◈ 显示骨骼';};$('mobile-menu-open').onclick=()=>toggleMobileMenu();$('desktop-menu-open').onclick=()=>toggleDesktopMenu();$('mobile-menu-close').onclick=()=>closeMobileMenu();document.addEventListener('pointerdown',e=>{const menuOpen=document.body.classList.contains('mobile-menu-open')||document.body.classList.contains('desktop-menu-open');if(menuOpen&&!$('mobile-menu').contains(e.target)&&!$('mobile-menu-open').contains(e.target)&&!$('desktop-menu-open').contains(e.target))closeMobileMenu();},true);$('fullscreen-menu').onclick=()=>enterGameFullscreen();$('mobile-fullscreen').onclick=()=>enterGameFullscreen();$('rotate-fullscreen').onclick=()=>enterGameFullscreen();$('install-app').onclick=installApp;addEventListener('keydown',e=>{if(e.key==='Escape'){closeMobileMenu();$('touch-action-drawer').hidden=true;$('touch-actions').setAttribute('aria-expanded','false');}});addEventListener('fullscreenchange',()=>{$('mobile-fullscreen').setAttribute('aria-label',document.fullscreenElement?'退出全屏':'进入全屏');$('mobile-fullscreen').title=document.fullscreenElement?'退出全屏':'进入全屏';});addEventListener('orientationchange',updateOrientation);addEventListener('resize',updateOrientation);updateOrientation();
  $('menu-right-paw').onclick=()=>{runManualAction(cats.get('you'),'right');closeMobileMenu();};$('menu-both-paws').onclick=()=>{runManualAction(cats.get('you'),'both');closeMobileMenu();};$('menu-roll').onclick=()=>{runManualAction(cats.get('you'),'roll');closeMobileMenu();};$('menu-purr').onclick=()=>{runManualAction(cats.get('you'),'purr');closeMobileMenu();};$('menu-play').onclick=()=>{runManualAction(cats.get('you'),'play');closeMobileMenu();};$('menu-stretch').onclick=()=>{runManualAction(cats.get('you'),'stretch');closeMobileMenu();};$('menu-sleep').onclick=()=>{runManualAction(cats.get('you'),'sleep');closeMobileMenu();};
  const query=new URLSearchParams(location.search);if($('relay'))$('relay').value=DEFAULT_RELAY;if(query.get('room'))$('room').value=query.get('room').toUpperCase();const directRoom=(query.get('room')||'').trim().toUpperCase();if(/^[A-HJ-NP-Z2-9]{6}$/.test(directRoom))setTimeout(()=>connect('join',directRoom),180);
  if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(e=>console.warn('Offline app shell unavailable',e)));
  const pad=$('touch-pad'),stick=$('touch-stick');
  addEventListener('blur',()=>{keys.clear();touchMove.x=touchMove.y=0;touchMove.active=false;if(stick)stick.style.transform='translate(0,0)';});
  if(pad&&stick){
    const point=e=>{const r=pad.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,limit=r.width*.32,dx=e.clientX-cx,dy=e.clientY-cy,len=Math.hypot(dx,dy),scale=len>limit?limit/len:1;touchMove.x=dx*scale/limit;touchMove.y=dy*scale/limit;touchMove.active=len>limit*.12;stick.style.transform=`translate(${dx*scale}px,${dy*scale}px)`;};
    const release=()=>{touchMove.x=touchMove.y=0;touchMove.active=false;stick.style.transform='translate(0,0)';};
    pad.addEventListener('pointerdown',e=>{e.preventDefault();touchMode=true;pad.setPointerCapture(e.pointerId);point(e);});
    pad.addEventListener('pointermove',e=>{if(pad.hasPointerCapture(e.pointerId))point(e);});
    pad.addEventListener('pointerup',e=>{if(pad.hasPointerCapture(e.pointerId))pad.releasePointerCapture(e.pointerId);release();});
    pad.addEventListener('pointercancel',release);
  }
  function touchAction(id,action){
    const button=$(id);if(!button)return;let repeat=null;
    const release=e=>{if(e?.pointerId!==undefined&&button.hasPointerCapture?.(e.pointerId))button.releasePointerCapture(e.pointerId);button.classList.remove('is-pressed');clearInterval(repeat);repeat=null;if(action==='attack')cats.get('you').follower.held.left=false;};
    button.addEventListener('pointerdown',e=>{
      e.preventDefault();e.stopPropagation();button.classList.add('is-pressed');try{button.setPointerCapture(e.pointerId);}catch{}
      const p=cats.get('you');
      if(action==='attack'){p.follower.held.left=true;queueClick('left');clearInterval(repeat);repeat=setInterval(()=>queueClick('left'),410);}
      if(action==='pounce'&&pounce(p)){button.classList.add('is-fired');setTimeout(()=>button.classList.remove('is-fired'),240);if(state.online&&!state.host)state.pending.pounce=true;}
      if(action==='dash'&&dash(p)){button.classList.add('is-fired');setTimeout(()=>button.classList.remove('is-fired'),240);if(state.online&&!state.host)state.pending.dash=true;}
    });
    button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('lostpointercapture',()=>release());
  }
  touchAction('touch-attack','attack');touchAction('touch-pounce','pounce');touchAction('touch-dash','dash');
  const meowButton=$('touch-meow');meowButton.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();meowButton.classList.add('is-pressed');try{meowButton.setPointerCapture(e.pointerId);}catch{}runManualAction(cats.get('you'),'meow');});
  const releaseMeow=e=>{meowButton.classList.remove('is-pressed');if(e?.pointerId!==undefined&&meowButton.hasPointerCapture?.(e.pointerId))meowButton.releasePointerCapture(e.pointerId);};
  meowButton.addEventListener('pointerup',releaseMeow);meowButton.addEventListener('pointercancel',releaseMeow);meowButton.addEventListener('lostpointercapture',()=>releaseMeow());
  $('touch-actions').addEventListener('click',()=>{const drawer=$('touch-action-drawer');drawer.hidden=!drawer.hidden;$('touch-actions').setAttribute('aria-expanded',String(!drawer.hidden));});
  $('touch-action-drawer').addEventListener('click',e=>{const button=e.target.closest('[data-cat-action]');if(!button)return;runManualAction(cats.get('you'),button.dataset.catAction);$('touch-action-drawer').hidden=true;$('touch-actions').setAttribute('aria-expanded','false');});
  function drawToy(p){
    if(!catCtx)return;const body=toyFor(p,false);if(!body)return;
    if(window.NativeCatEffects?.drawYarnBall)NativeCatEffects.drawYarnBall(catCtx,body);
    else window.NativeCatEffects?.drawToyShape?.(catCtx,'yarn',state.time,body.x,body.y-body.lift,1.55,body.spin);
  }
  function drawEngineCats(){
    if(!engineMode||!catCtx)return;
    catCtx.clearRect(0,0,W,H);
    const entries=[];
    for(const p of cats.values()){
      const out=p.engineOut;if(!out?.pose)continue;
      entries.push({depth:out.y,draw:()=>{if(p.dashFx>0){catCtx.save();catCtx.globalAlpha=Math.min(.7,p.dashFx/.24);catCtx.strokeStyle='#f3d47a';catCtx.lineWidth=5;for(let i=1;i<=3;i++){const tx=out.x-p.dashVX*i*18,ty=out.y-p.dashVY*i*18;catCtx.beginPath();catCtx.ellipse(tx,ty,28-i*4,13-i*2,Math.atan2(p.dashVY,p.dashVX),0,TAU);catCtx.stroke();}catCtx.restore();}engineSetAnimal(p);CatRig.draw(catCtx,out.pose,{x:out.x,y:out.y,scale:out.scale||1,coat:engineCoat(p),view:[0,0,W,H],debug:showBones});}});
    }
    const toy=toyFor(cats.get('you'),false);if(toy)entries.push({depth:toy.y,draw:()=>drawToy(cats.get('you'))});
    entries.sort((a,b)=>a.depth-b.depth);for(const entry of entries)entry.draw();
  }
  function frame(now){const dt=Math.min(.04,(now-last)/1000);last=now;if(started){engineClock+=dt*1000;simulation(dt);}draw();drawEngineCats();uiCtx.clearRect(0,0,W,H);[...cats.values()].sort((a,b)=>(a.renderY??a.y)-(b.renderY??b.y)).forEach(drawCat);requestAnimationFrame(frame);}Promise.resolve().then(()=>{started=true;$('loading').classList.add('ready');toast('Cat motion engine ready');}).catch(e=>{const loading=$('loading');loading.classList.remove('ready');loading.textContent='Motion engine error: '+e.message;});requestAnimationFrame(frame);
})();


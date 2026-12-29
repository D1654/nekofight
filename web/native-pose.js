/* Continuous Pose/Animator port from reference/cat-cursor-main/windows/Pose.cs.
   Joint values are solved every frame; there are no animation-sheet frames. */
(() => {
  'use strict';
  const PI=Math.PI, TAU=PI*2;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), frac=x=>((x%1)+1)%1;
  const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
  const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
  const V=(x=0,y=0,z=0)=>({x,y,z}), add=(a,b)=>V(a.x+b.x,a.y+b.y,a.z+b.z), mul=(a,k)=>V(a.x*k,a.y*k,a.z*k), mixv=(a,b,t)=>V(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t);
  const Rest={hip:V(-17,0,33),chest:V(11,0,34),head:V(23,0,58),fl:V(13,7,5),fr:V(13,-7,5),hl:V(-20,7.5,5),hr:V(-20,-7.5,5),tailBase:V(-11,0,7),headYaw:0,headPitch:.24,headRoll:0,earBack:0,tailUp:.98,tailCurl:.135,tailSide:0,tailSideCurl:0,rollX:0,rollY:0,lift:0,hipR:14.5,chestR:13.5,eyeOpen:1,mouth:0,tuck:0,squash:0,tailWave:.1};
  const all=x=>V(x,x,x);
  const Speed={hip:all(1),chest:all(1),head:all(.82),fl:all(1.5),fr:all(1.5),hl:all(1.5),hr:all(1.5),tailBase:all(1),headYaw:.8,headPitch:.8,headRoll:.7,earBack:.95,tailUp:.55,tailCurl:.42,tailSide:.5,tailSideCurl:.4,rollX:.8,rollY:.8,lift:1,hipR:1,chestR:1,eyeOpen:2,mouth:1.4,tuck:1.2,squash:.9,tailWave:.6};
  const Calm={hip:all(.68),chest:all(.68),head:all(.55),fl:all(1),fr:all(1),hl:all(1),hr:all(1),tailBase:all(1),headYaw:.6,headPitch:.5,headRoll:.5,earBack:.35,tailUp:.75,tailCurl:.7,tailSide:.5,tailSideCurl:.55,rollX:.8,rollY:1,lift:.8,hipR:.6,chestR:.6,eyeOpen:1,mouth:.7,tuck:1,squash:.34,tailWave:1};
  const copy=p=>{const q={};for(const k in p)q[k]=typeof p[k]==='object'?V(p[k].x,p[k].y,p[k].z):p[k];return q;};
  const zero=()=>{const p=copy(Rest);for(const k in p){if(typeof p[k]==='object')p[k]=V();else p[k]=0;}return p;};
  const duration={paw:.42,leftPaw:.42,right:.42,rightPaw:.42,both:.5,bothPaws:.5,dash:.22,fall:2.6,purr:2,stretch:1.3,wake:.9,meow:1.1};
  function nativeAct(a){return ({paw:'leftPaw',right:'rightPaw',both:'bothPaws',sleepLoop:'sleepLoop'})[a]||a;}
  function spring(a,v,g,rate,dt){
    const steps=Math.max(1,Math.ceil(dt*240)),h=dt/steps;
    for(const key of Object.keys(Rest)){
      if(typeof Rest[key]==='object'){
        for(const c of ['x','y','z']){const w=rate*Speed[key][c],ca=Calm[key][c];for(let n=0;n<steps;n++){v[key][c]=(v[key][c]+w*w*h*(g[key][c]-a[key][c]))/(1+2*ca*w*h);a[key][c]+=v[key][c]*h;}}
      } else {const w=rate*Speed[key],ca=Calm[key];for(let n=0;n<steps;n++){v[key]=(v[key]+w*w*h*(g[key]-a[key]))/(1+2*ca*w*h);a[key]+=v[key]*h;}}
    }
  }
  function createAnimator(){return {act:'idle',age:0,t:0,time:0,pose:copy(Rest),motion:zero(),turnRate:0,push:0,heading:-2.3,phase:0,gait:1.3,held:false,rollAngle:0,rollSpeed:5,eyes:0,spin:0,blinkAt:2,twitchAt:3,previousAct:'idle',transition:0,toys:'yarn',toy:'yarn',toyTime:0,toyShow:0,loudness:.7};}
  function play(a,act,restart=false){
    if(a.act===act&&!restart)return false;
    const from=nativeAct(a.act),to=nativeAct(act),m=a.motion;
    if((from==='run'&&(to==='idle'||to==='walk'))||from==='roll')m.squash-=2.6;
    else if(to==='run')m.squash-=1.6;
    else if(to==='sit'||to==='sleep')m.squash-=1.4;
    else if(to==='meow'||to==='purr')m.squash+=1.8;
    else if(to==='bothPaws')m.squash+=2.4;
    else if(to==='stretch'||to==='wake')m.squash+=1;
    a.previousAct=a.act;a.act=act;a.age=a.t=0;if(to==='roll')a.rollAngle=0;if(to==='play'){a.toy=pickToy(a.toys);a.toyTime=0;}return true;
  }
  function pickToy(kind){return kind==='any'?['yarn','mouse','feather','fish'][Math.floor(Math.random()*4)]:kind==='none'?'yarn':kind;}
  function foot(p,amp,lift){p=frac(p);if(p<.55)return V(amp*(1-2*p/.55),0,0);const q=(p-.55)/.45;return V(amp*(-1+2*smooth(q)),0,lift*Math.sin(PI*q));}
  function walk(p,a){const w=a.phase*TAU;p.fl=add(p.fl,foot(a.phase,11,8));p.hr=add(p.hr,foot(a.phase+.08,11,7));p.fr=add(p.fr,foot(a.phase+.5,11,8));p.hl=add(p.hl,foot(a.phase+.58,11,7));const bob=Math.sin(w*2)*1.6;p.hip.z+=bob;p.chest.z-=bob*.6;p.head.z-=bob*.5;p.head.x+=Math.sin(w*2+.6)*.9;p.hip.y=Math.sin(w)*1.2;p.chest.y=-Math.sin(w);p.tailUp=.95+Math.sin(w*2)*.07;p.tailSide=Math.sin(w)*.32;p.tailCurl=.15;p.tailWave=.14;p.squash=Math.sin(w*2+.5)*.022;p.headRoll=Math.sin(w)*.045;}
  function run(p,a){const w=a.phase*TAU,s=Math.sin(w),c=Math.cos(w);p.hip=V(-18-s*4,0,29+c*4);p.chest=V(12+s*4,0,30-c*3);p.head=V(27+s*3,0,50-c*2.5);p.lift=Math.max(0,s)*7;p.fl=V(14+s*20,6,5+Math.max(0,c)*9);p.fr=V(14+Math.sin(w-.5)*20,-6,5+Math.max(0,Math.cos(w-.5))*9);p.hl=V(-17-s*19,6.5,5+Math.max(0,-c)*7);p.hr=V(-17-Math.sin(w-.4)*19,-6.5,5+Math.max(0,-Math.cos(w-.4))*7);p.squash=s*.05;p.tailUp=.6+c*.2;p.tailCurl=.07+s*.05;p.tailWave=.16;p.earBack=.35;p.hipR=13.5;p.chestR=12.5;}
  function sit(p,a){const b=Math.sin(a.time*2.1);p.hip=V(-8,0,17);p.chest=V(4,0,38+b*.5);p.head=V(9,0,63+b*.8);p.hipR=18.5+b*.2;p.chestR=14.5;p.fl=V(12,5,5);p.fr=V(12,-5,5);p.hl=V(5,11,5);p.hr=V(5,-11,5);p.tailBase=V(-13,0,-10);p.tailUp=-.1;p.tailCurl=.07+Math.max(0,Math.sin(a.time*1.3))*.09;p.tailSide=.85+Math.sin(a.time*.9)*.12;p.tailSideCurl=.25+Math.sin(a.time*.9-.8)*.07;p.tailWave=0;}
  function loaf(p,a){const b=Math.sin(a.time*1.6);p.hip=V(-12,0,15+b*.5);p.chest=V(6,0,14);p.head=V(17,3,20+b*.5);p.hipR=16+b*.5;p.chestR=14;p.fl=V(14,7,5);p.fr=V(14,-7,5);p.hl=V(-6,11,5);p.hr=V(-6,-11,5);p.headPitch=.1;p.headRoll=.13;p.tailBase=V(-13,0,-9);p.tailUp=0;p.tailCurl=0;p.tailSide=1;p.tailSideCurl=.42;p.tailWave=0;}
  function bow(p){p.hip=V(-14,0,37);p.chest=V(15,0,19);p.head=V(24,0,34);p.headPitch=.2;p.fl=V(35,6,5);p.fr=V(35,-6,5);p.tailUp=1.2;p.tailCurl=.1;}
  function bat(t){const c=t/.75,n=Math.floor(c),q=frac(c);return {side:n%2===0?1:-1,q,high:n%5===4};}
  function toyAt(toy,t){
    if(toy==='mouse'){const u=t%5.6,g=TAU*smooth(u/2.8),p=V(48+7*Math.sin(2*g),22*Math.sin(g),5);let turn=0,back=u<2.8&&Math.cos(g)<0;if(u>3.1&&u<4.6){p.y=Math.sin(t*42)*.7;turn=Math.sin(t*31)*.05;}return {p,turn,back};}
    if(toy==='feather')return {p:V(37+3*Math.sin(t*2.3),15*Math.sin(t*1.9),47+9*Math.sin(t*3.1)),turn:.45*Math.sin(t*1.9+1.2)+.12*Math.sin(t*9),back:false};
    if(toy==='fish'){const u=t%6.4,floor=V(42,0,6),held=V(-1,0,53);if(u<2.1){const q=frac(u/.7),hop=4*q*(1-q),p=add(floor,V(0,0,13*hop));return {p,turn:Math.sin(q*TAU)*.5,back:false};}if(u<5.4){const k=smooth((u-2.1)/.4),p=add(mixv(floor,held,k),V(0,Math.sin(t*15)*.8*k,Math.sin(t*15)*1.2*k+10*Math.sin(k*PI)));return {p,turn:k*(.25+Math.sin(t*15)*.09),back:false};}const k=smooth((u-5.4)/.5);return {p:add(mixv(held,floor,k),V(0,0,10*Math.sin(k*PI))),turn:(1-k)*.25,back:false};}
    const {side,q,high}=bat(t),e=1-(1-q)*(1-q);return {p:V(42,side*12*(1-2*e),8.5+(high?34:4)*4*q*(1-q)),turn:-(side*12*(1-2*e))/8.5,back:false};
  }
  function crouch(p){p.hip=V(-11,0,18);p.chest=V(6,0,30);p.head=V(17,0,50);p.hipR=18;p.chestR=14;p.headPitch=-.22;p.fl=V(19,7,5);p.fr=V(19,-7,5);p.hl=V(-1,11,5);p.hr=V(-1,-11,5);}
  function toyPose(p,toy,t){
    const {p:toyP}=toyAt(toy,t),y=toyP.y,z=toyP.z;p.tailBase=V(-13,0,-4);p.tailUp=.35;p.tailCurl=.1;p.tailSide=Math.sin(t*5)*.6;p.tailSideCurl=Math.sin(t*5-.9)*.12;
    if(toy==='mouse'){
      const u=t%5.6;p.tailBase=V(-11,0,5);p.tailUp=1;
      if(u<2.8){const w=u>1.7?1:.3;p.hip=V(-15,Math.sin(t*17)*2.6*w,33);p.chest=V(9,0,20);p.head=V(20,y*.22,35);p.headPitch=-.12;p.headYaw=y*.034;p.fl=V(25,6,5);p.fr=V(25,-6,5);p.tailSide=Math.sin(t*9)*.5;}
      else if(u<3.1){p.lift=15*Math.sin((u-2.8)/.3*PI);p.squash=.07;p.hip=V(-10,0,35);p.chest=V(15,0,33);p.head=V(28,0,49);p.headPitch=-.25;p.fl=V(36,6,20);p.fr=V(36,-6,20);}
      else if(u<4.6){const b=Math.sin(t*12)*1.3;p.hip=V(-13,0,36);p.chest=V(15,0,21);p.head=V(25,0,38+b);p.headPitch=-.3+b*.04;p.headRoll=Math.sin(t*6)*.12;p.fl=V(42,6,7);p.fr=V(42,-6,7);p.squash=u<3.25?-.1:0;p.tailSide=Math.sin(t*11)*.5;}
      else{p.hip=V(-14,0,28);p.chest=V(6,0,29);p.head=V(17,0,51);p.headRoll=.2;p.headPitch=-.1;p.fl=V(24,7,5);p.fr=V(20,-7,5);}return;
    }
    if(toy==='feather'){
      const c=t/.7,q=frac(c),jump=Math.floor(c)%4===3,left=y>0;p.hip=V(-9,0,18);p.chest=V(3,0,38);p.head=V(9,y*.18,63);p.hipR=18;p.chestR=14;p.fl=V(13,6,5);p.fr=V(13,-6,5);p.hl=V(3,11,5);p.hr=V(3,-11,5);p.headYaw=y*.03;p.headPitch=.1+(z-47)*.02;p.headRoll=y*.01;
      if(jump&&q<.6){const k=Math.sin(q/.6*PI);p.lift=9*k;p.hip.z+=8*k;p.squash=.06*k;p.fl=V(31,y+5,z-8);p.fr=V(31,y-5,z-8);}else{const to=q<.45?V(30,y,z-6+6*Math.cos(q/.45*PI)):V(23,left?8:-8,27);if(left)p.fl=to;else p.fr=to;}return;
    }
    if(toy==='fish'){
      const u=t%6.4;
      if(u<2.1){const q=frac(u/.7),left=Math.floor(u/.7)%2===0;crouch(p);p.head.z+=(z-6)*.35;p.headPitch=-.3+(z-6)*.025;const paw=q<.25?V(38,left?3:-3,9):V(28,left?7:-7,5+14*smooth((q-.6)/.3));if(left)p.fl=paw;else p.fr=paw;}
      else if(u<5.4){const k=Math.sin(t*15)*6;p.rollX=PI*.92;p.lift=2;p.hip=V(-16,0,33);p.chest=V(12,0,34);p.head=V(31,0,33);p.headPitch=-.6;p.headYaw=.3;p.fl=V(13,9,-4);p.fr=V(13,-9,-4);p.hl=V(-15+k,7,-2);p.hr=V(-15-k,-7,-2);p.tailUp=0;p.tailCurl=.03;p.tailBase=V(-13,0,0);}else crouch(p);return;
    }
    const {side,q,high}=bat(t);crouch(p);p.head.y=y*.3;p.headYaw=y*.035;p.headRoll=-y*.008;if(high){p.head.z+=(z-8)*.3;p.headPitch+=(z-8)*.022;}const hit=V(36,side*(12-10*Math.min(1,q/.25)),11),wait=V(30,-side*13,7+11*smooth((q-.45)/.3));if(q<.35){if(side>0)p.fl=hit;else p.fr=hit;}if(q>.45){if(side>0)p.fr=wait;else p.fl=wait;}
  }
  function toyHappy(toy,t){return toy==='mouse'?t%5.6>3.2&&t%5.6<4.6:toy==='fish'&&t%6.4>2.6&&t%6.4<5.3;}
  function target(a){
    // C# evaluates the cardinal headings in single precision, where cos(±π/2)
    // rounds slightly below zero. Treat the JS double-precision near-zero as
    // that same boundary case or the tail/head flip to the opposite side.
    const act=nativeAct(a.act),p=copy(Rest),breathe=Math.sin(a.time*2.4),viewSide=Math.cos(a.heading)<=1e-6?1:-1;
    switch(act){
      case'idle':case'purr':case'meow':case'leftPaw':case'rightPaw':case'bothPaws':p.head.z+=breathe*.7;p.chest.z+=breathe*.4;p.tailUp+=Math.sin(a.time*1.7)*.14;p.tailCurl+=Math.sin(a.time*1.7-.9)*.1;p.tailSide=Math.sin(a.time*1.1)*.3;break;
      case'walk':walk(p,a);break;case'run':run(p,a);break;case'dash':p.hip=V(-25,0,28);p.chest=V(18,0,28);p.head=V(37,0,46);p.fl=V(31,7,10);p.fr=V(31,-7,10);p.hl=V(-32,8,12);p.hr=V(-32,-8,12);p.lift=6*Math.sin(PI*frac(a.t/.22));p.headPitch=-.16;p.earBack=.55;p.tailBase=V(-14,0,10);p.tailUp=.72;p.tailCurl=.05;p.tailWave=.22;p.squash=-.12;break;case'sit':sit(p,a);break;
      case'play':toyPose(p,a.toy,a.t);break;
      case'loading':sit(p,a);p.headRoll=Math.sin(a.time*2.6)*.2;p.head.y=-Math.sin(a.time*2.6)*2.5;break;
      case'sleep':if(a.t<.45)sit(p,a);else loaf(p,a);break;case'sleepLoop':loaf(p,a);break;
      case'wake':if(a.t<.12)loaf(p,a);else if(a.t<.65)bow(p);break;
      case'stretch':if(a.t<1.1){bow(p);p.tailUp+=Math.sin(a.time*6)*.1;}break;
      case'drag':walk(p,a);{const hl=p.hl,hr=p.hr;bow(p);p.hl=hl;p.hr=hr;p.hip=V(-13,0,35);p.chest=V(15,0,24);p.head=V(25,0,41);p.fl=V(32,5,7);p.fr=V(32,-5,7);}break;
      case'roll':p.hip=V(-6,0,21);p.chest=V(6,0,23);p.head=V(9,0,27);p.hipR=18.5;p.chestR=18;p.fl=V(12,5,11);p.fr=V(12,-5,11);p.hl=V(3,7,7);p.hr=V(3,-7,7);p.headPitch=-.7;p.earBack=.8;p.tuck=1;p.tailBase=V(-13,0,-4);p.tailUp=-1.2;p.tailCurl=.62;p.tailWave=0;p.rollY=a.rollAngle;break;
      case'fall':p.tailUp=.5;if(a.t<.8){run(p,a);p.head.z+=4;}else if(a.t<2.15){const k=Math.sin(a.time*9)*1.5;p.rollX=PI*.9;p.lift=2;p.hip=V(-16,0,33);p.chest=V(12,0,34);p.head=V(34,0,37);p.headPitch=-.85;p.headYaw=.35*viewSide;p.fl=V(14+k,8,1);p.fr=V(10-k,-8,1);p.hl=V(-20-k,8,1);p.hr=V(-16+k,-8,1);p.tailUp=0;p.tailCurl=.02;}else{loaf(p,a);p.head.z+=8;}break;
    }
    if(act==='leftPaw'||act==='rightPaw'||act==='bothPaws'){
      const both=act==='bothPaws',up=V(25,0,32);
      if(a.t<.07){p.squash=.07;if(both){p.lift=9;p.fl=add(up,V(4,6,-6));p.fr=add(up,V(4,-6,-6));p.chest.z+=6;p.head=add(p.head,V(0,0,5));}else{p.chest.z+=4;p.head=add(p.head,V(-2,0,4));if(act==='leftPaw')p.fl=add(up,V(0,7,0));else p.fr=add(up,V(0,-7,0));}}
      else if(a.t<.3){p.chest=V(16,0,26);p.head=V(28,0,45);p.headPitch=.05;if(both||act==='leftPaw')p.fl=V(32,4,5);if(both||act==='rightPaw')p.fr=V(32,-4,5);p.tailUp=1.5;p.squash=both?-.12:-.07;}
    }
    if(act==='meow'){const k=smooth(a.t/.12)*(1-smooth((a.t-.8)/.25));p.squash=.07*k;p.headPitch=.24+.3*k;p.head.z+=3*k;p.mouth=k;p.earBack=.35*k;}
    if(act==='purr'){p.head.y=Math.sin(a.time*40)*.5;p.hip.y=-Math.sin(a.time*40)*.5;p.headPitch=.22;const f=a.phase;p.fl=add(p.fl,foot(f,3,4));p.hr=add(p.hr,foot(f,3,4));p.fr=add(p.fr,foot(f+.5,3,4));p.hl=add(p.hl,foot(f+.5,3,4));}
    const look=wrap(-PI/2-a.heading);
    if(act==='sit'||act==='sleep'||act==='loading'){p.headYaw=clamp(look,-.5,.5);p.tailSide*=viewSide;p.tailSideCurl*=viewSide;}
    else if(act==='idle')p.headYaw=clamp(look,-.25,.25);
    if(act==='idle'||act==='walk'||act==='run'){
      const lean=a.push*6,bend=clamp(a.turnRate*.09,-1,1);p.chest.x-=lean*.4;p.head.x-=lean;p.head.z-=Math.abs(lean)*.3;p.hip.z-=Math.max(0,-lean)*.6;p.earBack+=Math.max(0,a.push)*.5;p.tailUp-=a.push*.12;p.tailSide-=bend*.8;p.tailSideCurl-=bend*.05;p.headYaw+=bend*.35;p.headRoll-=bend*.16;p.head.y+=bend*3;p.hip.y-=bend*2;
    }
    if(a.time>a.blinkAt&&(act==='idle'||act==='sit'||act==='walk'||act==='loading'||act==='play'))p.eyeOpen=0;
    if(a.time>a.twitchAt&&(act==='idle'||act==='sit'||act==='walk'||act==='loading'||act==='play'))p.earBack+=.3;
    return p;
  }
  function step(a,dt){
    a.time+=dt;const act=nativeAct(a.act),d=duration[act];
    if(a.held&&(act==='leftPaw'||act==='rightPaw'||act==='bothPaws')&&a.t>.16)a.t=.16;else a.t+=dt;
    if(d&&a.t>d)a.t=d;a.age=a.t;a.phase=frac(a.phase+a.gait*dt);if(act==='roll')a.rollAngle+=a.rollSpeed*dt;
    if(act==='play')a.toyTime=a.t;
    a.toyShow+=( (act==='play'?1:0)-a.toyShow )*(1-Math.exp(-(act==='play'?9:16)*dt));
    if(a.time>a.blinkAt+.16)a.blinkAt=a.time+1.8+Math.random()*2.7;if(a.time>a.twitchAt+.25)a.twitchAt=a.time+2.5+Math.random()*3.5;
    let rate=19;if(act==='leftPaw'||act==='rightPaw'||act==='bothPaws'||act==='dash')rate=46;else if(act==='walk'||act==='run'||act==='drag'||act==='roll')rate=34;else if(act==='sleep'||act==='sleepLoop'||act==='sit'||act==='loading')rate=11;else if(act==='play')rate=24;
    if(act!=='roll'&&Math.abs(a.pose.rollY)>PI){a.pose.rollY=wrap(a.pose.rollY);a.motion.rollY=0;}
    const goal=target(a);spring(a.pose,a.motion,goal,rate,Math.min(dt,.05));if(act==='roll'){a.pose.rollY=goal.rollY;a.motion.rollY=0;}
    a.pose.squash=clamp(a.pose.squash,-.22,.2);a.pose.eyeOpen=clamp(a.pose.eyeOpen,0,1);a.pose.mouth=Math.max(0,a.pose.mouth);a.pose.tuck=clamp(a.pose.tuck,0,1);a.pose.earBack=clamp(a.pose.earBack,-.15,1);if(act!=='roll'){a.pose.tailUp=Math.max(-.35,a.pose.tailUp);a.pose.tailCurl=Math.max(-.12,a.pose.tailCurl);}
    a.eyes=act==='sleep'&&a.t>.8?2:(act==='purr'||act==='meow'||act==='play'&&toyHappy(a.toy,a.t))?1:act==='fall'?3:act==='wake'&&a.t<.55?2:act==='stretch'&&a.t>.35&&a.t<.95?2:0;
    a.spin=act==='purr'?smooth(a.t/2)*TAU:act==='fall'?smooth(a.t/.8)*4*PI:0;
    return a.pose;
  }
  window.NativePose={createAnimator,play,step,poseTarget:target,spring,rest:copy(Rest),toyAt,toyHappy,duration:{...duration}};
})();

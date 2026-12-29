/* Canvas overlay port of the hand-drawn extras in windows/Effects.cs. */
(() => {
  'use strict';
  const PI=Math.PI,TAU=PI*2,SCALE=1,H=600;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const sin=Math.sin,cos=Math.cos;
  const YARN_ELEV=22*PI/180,YARN_SIN=sin(YARN_ELEV),YARN_COS=cos(YARN_ELEV);
  // Same sampled great-circle paths used by play.catcursor.space's 3D yarn
  // ball. Each path is rotated by the ball's orientation matrix before its
  // visible hemisphere is projected onto the canvas.
  const YARN_MESH=(()=>{
    const paths=[];
    for(let axis=0;axis<3;axis++)for(const sign of [1,-1])for(let band=-2;band<=2;band++){
      const other=(axis+1)%3,offset=band*.27,rim=Math.sqrt(1-offset*offset),path=[];
      for(let i=-9;i<=9;i++){
        const angle=i/9*.86,p=[0,0,0];
        p[other]=offset;p[axis]=sign*rim*cos(angle);p[3-axis-other]=rim*sin(angle);
        if(Math.abs(p[axis])>=Math.max(Math.abs(p[other]),Math.abs(p[3-axis-other]))-.03)path.push(p);
      }
      if(path.length>1)paths.push(path);
    }
    return paths;
  })();
  // Built-in Style.accent defaults to amber; only Bunny overrides it. It is
  // separate from eye colour in the source Style.cs.
  const accentForStyle=style=>style===7?'#f08ca0':'#e5b437';
  function hex(rgb){return '#'+rgb.slice(0,3).map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');}
  function cssColor(c){if(typeof c==='string'&&c[0]==='#')return c;if(Array.isArray(c))return hex(c);return '#e5b437';}
  function screen(cat,p,scale=SCALE){return {x:cat.x+(p.x-120)*scale,y:cat.y-(p.y-58)*scale};}
  function line(ctx,x0,y0,x1,y1,color,width,alpha=1,halo=null){ctx.save();ctx.globalAlpha=alpha;ctx.lineCap='round';if(halo){ctx.strokeStyle=halo;ctx.lineWidth=width+2.4;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();}ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();ctx.restore();}
  function heart(ctx,x,y,r,fill,stroke,alpha){ctx.save();ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.scale(r,-r);ctx.beginPath();ctx.moveTo(0,-.9);ctx.bezierCurveTo(-1.5,.1,-.8,1.25,0,.5);ctx.bezierCurveTo(.8,1.25,1.5,.1,0,-.9);ctx.closePath();ctx.lineWidth=2.4/r;ctx.strokeStyle=stroke;ctx.stroke();ctx.fillStyle=fill;ctx.fill();ctx.restore();}
  function star(ctx,x,y,r,fill,stroke,alpha){ctx.save();ctx.globalAlpha=alpha;ctx.beginPath();for(let i=0;i<10;i++){const a=i/10*TAU+PI/2,k=i%2===0?r:r*.48;const px=x+cos(a)*k,py=y-sin(a)*k;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);}ctx.closePath();ctx.lineWidth=2.4;ctx.strokeStyle=stroke;ctx.stroke();ctx.fillStyle=fill;ctx.fill();ctx.restore();}
  function oval(ctx,x,y,w,h,alpha){ctx.save();ctx.globalAlpha=alpha;ctx.beginPath();ctx.ellipse(x,y,w/2,h/2,0,0,TAU);ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='rgba(10,10,10,1)';ctx.stroke();if(w>30){ctx.beginPath();ctx.ellipse(x+1.1,y+.8,(w+.6)/2,(h-2)/2,0,0,TAU);ctx.lineWidth=1.1;ctx.stroke();}ctx.restore();}
  function wordForStyle(i){return ['MEOW!','MEOW!','MEOW!','MEOW!','MEOW!','MEOW!','YIP!','SQUEAK!','ROAR!','WOOF!','MEOW!'][i]||'MEOW!';}
  // Toys.Paint's coordinate system is y-up (Effects.Setup); the local overlay
  // is y-down. Keep source geometry in its original coordinates and flip only
  // the final local drawing transform, so every contour/detail stays aligned.
  function trace(ctx,fn){ctx.beginPath();fn(ctx);}
  function ellipsePath(ctx,x,y,rx,ry){ctx.ellipse(x,y,rx,ry,0,0,TAU);}
  function cubicThrough(ctx,a,b,c){ctx.bezierCurveTo(a[0]+(b[0]-a[0])*2/3,a[1]+(b[1]-a[1])*2/3,c[0]+(b[0]-c[0])*2/3,c[1]+(b[1]-c[1])*2/3,c[0],c[1]);}
  function edgePaths(ctx,paths,width=3.6){ctx.save();ctx.strokeStyle='#fafaf7';ctx.lineWidth=width;ctx.lineJoin='round';ctx.lineCap='round';for(const path of paths){ctx.beginPath();path(ctx);ctx.stroke();}ctx.restore();}
  function fillPath(ctx,path,color){ctx.beginPath();path(ctx);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='rgba(0,0,0,.22)';ctx.lineWidth=.7;ctx.lineJoin='round';ctx.lineCap='round';ctx.stroke();}
  function drawMouse(ctx,t){
    const wag=sin(t*14)*3,w=1.2+Math.abs(cos(t*9))*3.4;
    const tail=c=>{c.moveTo(-10,-2);c.bezierCurveTo(-15,-5,-18,5-wag,-23,1+wag);};
    const body=c=>{c.moveTo(13,-2);c.bezierCurveTo(8,11,-11,12,-11,-4);c.bezierCurveTo(-9,-6,10,-6,13,-2);c.closePath();};
    const key=c=>{c.moveTo(-3,6);c.lineTo(-3,10);ellipsePath(c,-3-w/2,12.2,w/2,2.2);ellipsePath(c,-3+w/2,12.2,w/2,2.2);};
    const ear=c=>ellipsePath(c,3.5,6,3.6,3.8);
    edgePaths(ctx,[tail,body,ear,key]);
    ctx.save();ctx.strokeStyle='#e58b98';ctx.lineWidth=1.8;ctx.lineCap='round';ctx.beginPath();tail(ctx);ctx.stroke();ctx.restore();
    ctx.save();ctx.strokeStyle='#d9a02b';ctx.lineWidth=1.7;ctx.lineCap='round';ctx.beginPath();key(ctx);ctx.stroke();ctx.restore();
    fillPath(ctx,body,'#9aa6b5');fillPath(ctx,ear,'#b9c3cf');
    fillPath(ctx,c=>ellipsePath(c,3.7,5.8,2,2.2),'#f0a9b4');
    fillPath(ctx,c=>ellipsePath(c,8,1.6,1.2,1.2),'#1d1d1f');
    fillPath(ctx,c=>ellipsePath(c,13,-1.6,1.4,1.3),'#e58b98');
  }
  function featherPaths(f){
    const turns=[-.62-f,.62+f,0];
    return turns.map((angle,i)=>({angle,draw:c=>{const n=i===2?19:15;c.moveTo(0,0);c.bezierCurveTo(-6.5,-n*.35,-4,-n*.9,0,-n);c.bezierCurveTo(4,-n*.9,6.5,-n*.35,0,0);c.closePath();}}));
  }
  function drawFeather(ctx,t){
    const f=sin(t*11)*.06,feathers=featherPaths(f),cols=['#37a6a0','#f0a33a','#e0567a'];
    for(const p of feathers){ctx.save();ctx.rotate(p.angle);edgePaths(ctx,[p.draw]);ctx.restore();}
    edgePaths(ctx,[c=>ellipsePath(c,0,0,2.8,2.8)]);
    for(let i=0;i<feathers.length;i++){ctx.save();ctx.rotate(feathers[i].angle);fillPath(ctx,feathers[i].draw,cols[i]);ctx.restore();}
    fillPath(ctx,c=>ellipsePath(c,0,0,2.8,2.8),'#7a4b2e');
    for(const angle of [-.62-f,.62+f,0]){ctx.save();ctx.rotate(angle);ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=.9;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(sin(angle)*11,-cos(angle)*11);ctx.stroke();ctx.restore();}
  }
  function drawFish(ctx,t){
    const wag=sin(t*13)*2;
    const fin=c=>{c.moveTo(-8,0);c.lineTo(-16.5,6.5+wag);cubicThrough(c,[-16.5,6.5+wag],[-12.5,wag],[-16.5,-6.5+wag]);c.closePath();};
    const body=c=>{c.moveTo(14,0);c.bezierCurveTo(8,10.5,-4,9,-10,0);c.bezierCurveTo(-4,-9,8,-10.5,14,0);c.closePath();};
    edgePaths(ctx,[fin,body]);fillPath(ctx,fin,'#f08a4b');fillPath(ctx,body,'#4fa9d8');
    for(const x of [-4.5,-.5,3.5]){ctx.save();ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=1.2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,4.6);cubicThrough(ctx,[x,4.6],[x+2.6,0],[x,-4.6]);ctx.stroke();ctx.restore();}
    ctx.save();ctx.strokeStyle='#1d1d1f';ctx.lineWidth=1.1;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(7.6,3);ctx.lineTo(10,.6);ctx.moveTo(10,3);ctx.lineTo(7.6,.6);ctx.stroke();ctx.restore();
  }
  function drawYarn(ctx){
    // Model.Red defaults true in the source; toy yarn uses Model.Accent,
    // which is independent from Style.accent/eye colour.
    const color='#c23a54';
    const ball=c=>ellipsePath(c,0,0,8.5,8.5),end=c=>{c.moveTo(6,-6);c.bezierCurveTo(10,-11,12,-1,17,-5);};
    edgePaths(ctx,[ball,end]);ctx.save();ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.lineCap='round';ctx.beginPath();end(ctx);ctx.stroke();ctx.restore();fillPath(ctx,ball,color);
    ctx.save();ctx.beginPath();ball(ctx);ctx.clip();
    for(const [a,b,c] of [[[-2,-8],[-6,-1],[-1,8]],[[2,-8],[-1,-1],[4,7]],[[-8,3],[1,8],[8,1]],[[-8,-1],[1,4],[8,-2]],[[-7,-5],[1,0],[7,-5]]]){
      ctx.save();ctx.strokeStyle='rgba(0,0,0,.25)';ctx.lineWidth=1;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a[0],a[1]);cubicThrough(ctx,a,b,c);ctx.stroke();ctx.restore();
      if(a[0]===-2||a[0]===2){ctx.save();ctx.strokeStyle='rgba(255,255,255,.6)';ctx.lineWidth=1;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a[0],a[1]);cubicThrough(ctx,a,b,c);ctx.stroke();ctx.restore();}
    }
    ctx.restore();
  }
  function drawYarnBall(ctx,ball){
    if(!ctx||typeof ctx.save!=='function'||typeof ctx.beginPath!=='function')return;
    const b=ball&&typeof ball==='object'?ball:{};
    const finite=(n,d)=>Number.isFinite(n)?n:d;
    const x=finite(b.x,0),groundY=finite(b.y,0),r=clamp(finite(b.r,20),2,256),lift=clamp(finite(b.lift,0),0,4096);
    const supplied=b.orientation,identity=[1,0,0,0,1,0,0,0,1];
    let m=identity;
    if(supplied&&typeof supplied.length==='number'&&supplied.length>=9){
      const candidate=Array.from(supplied).slice(0,9).map(Number);
      if(candidate.every(Number.isFinite))m=candidate;
    }
    // x/y are the ground-contact point. As in the native camera, vertical
    // lift and the sphere radius project by sin(22°); the sphere's depth axis
    // projects by cos(22°).
    const cx=x,cy=groundY-(lift+r)*YARN_SIN,shadowX=x+r*.5+lift*.34,shadowY=groundY+r*.1+lift*.08;
    const tail=[];
    if(Array.isArray(b.tail))for(const p of b.tail.slice(0,64)){
      if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))tail.push({x:p.x,y:p.y});
    }
    function tailPath(){
      ctx.beginPath();ctx.moveTo(x,groundY-2);
      for(let i=0;i<tail.length-1;i++){
        const a=tail[i],n=tail[i+1];ctx.quadraticCurveTo(a.x,a.y,(a.x+n.x)*.5,(a.y+n.y)*.5);
      }
      if(tail.length){const last=tail[tail.length-1];ctx.lineTo(last.x,last.y);}
    }
    ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';
    // Layered soft ellipse is the reference's projected ground shadow.
    ctx.fillStyle='rgba(0,0,0,.03)';
    for(let i=0;i<6;i++){
      const radius=r*(1.22-i*.12);ctx.beginPath();ctx.ellipse(shadowX,shadowY,radius,radius*YARN_COS,0,0,TAU);ctx.fill();
    }
    tailPath();ctx.strokeStyle='#F6F6F3';ctx.lineWidth=r*.135+5;ctx.stroke();
    ctx.beginPath();ctx.arc(cx,cy,r+3.4,0,TAU);ctx.fillStyle='#F6F6F3';ctx.fill();
    tailPath();ctx.strokeStyle='#E9B53A';ctx.lineWidth=r*.135;ctx.stroke();
    ctx.beginPath();ctx.arc(cx,cy,r,0,TAU);ctx.fillStyle='#E9B53A';ctx.fill();
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,TAU);ctx.clip();
    ctx.strokeStyle='#B98717';ctx.lineWidth=Math.max(1.3,r*.085);ctx.beginPath();
    for(const path of YARN_MESH){
      let drawing=false;
      for(const p of path){
        const px=m[0]*p[0]+m[1]*p[1]+m[2]*p[2],py=m[3]*p[0]+m[4]*p[1]+m[5]*p[2],pz=m[6]*p[0]+m[7]*p[1]+m[8]*p[2];
        if(pz*YARN_SIN+py*YARN_COS<0){drawing=false;continue;}
        const sx=cx+px*r,sy=cy+(pz*YARN_COS-py*YARN_SIN)*r;
        if(drawing)ctx.lineTo(sx,sy);else ctx.moveTo(sx,sy);drawing=true;
      }
    }
    ctx.stroke();ctx.restore();ctx.restore();
  }
  function drawToy(ctx,cat,scale=cat.renderScale||SCALE){
    const a=cat.anim,k=clamp(a.toyShow||0,0,1);if(k<.02)return;
    const toy=a.toy||'yarn',time=a.toyTime??a.t??0,spot=NativePose.toyAt(toy,time),q=spot.p,h=a.heading||0;
    const px=q.x*cos(h)-q.y*sin(h),py=q.x*sin(h)+q.y*cos(h),x=cat.x+px*scale,y=cat.y-(py*.42+q.z*.9075)*scale;
    const lowY=cat.y-py*.42*scale,far=Math.max(.4,1-q.z/90),shadowW=(toy==='fish'?26:19)*far*scale;
    // Source draws a y-up rect at low.Y-4 with a far-scaled 6.5 height.
    // Convert its ellipse center to screen-y (not simply 0.75*far).
    ctx.save();ctx.globalAlpha=.15*k*far;ctx.fillStyle='#000';ctx.beginPath();ctx.ellipse(x+2*scale,lowY+(4-3.25*far)*scale,shadowW/2,6.5*far*scale/2,0,0,TAU);ctx.fill();ctx.restore();
    if(toy==='feather'){
      const topX=cat.x+(x-cat.x)*.45,topY=cat.y-(220-4-58)*scale;
      for(let i=0;i<14;i++){const t0=i/14,t1=(i+1)/14,x0=x+(topX-x)*t0*t0,y0=y+(topY-y)*t0,x1=x+(topX-x)*t1*t1,y1=y+(topY-y)*t1;line(ctx,x0,y0,x1,y1,'#8a6a5a',1.3*SCALE,(1-t0)*.9*k);}
    }
    ctx.save();ctx.globalAlpha=k;ctx.translate(x,y);ctx.rotate(-spot.turn*(cos(h)<=0?-1:1));ctx.scale((spot.back?-1:1)*scale,-scale);
    if(toy==='mouse')drawMouse(ctx,time);else if(toy==='fish')drawFish(ctx,time);else if(toy==='feather')drawFeather(ctx,time);else drawYarn(ctx);
    ctx.restore();
  }
  function drawToyShape(ctx,toy='yarn',time=0,x=0,y=0,scale=1,turn=0){
    if(!ctx)return;ctx.save();ctx.translate(x,y);ctx.rotate(turn);ctx.scale(scale,-scale);
    if(toy==='mouse')drawMouse(ctx,time);else if(toy==='fish')drawFish(ctx,time);else if(toy==='feather')drawFeather(ctx,time);else drawYarn(ctx);
    ctx.restore();
  }
  function draw(ctx,cat,now){
    if(!ctx||!cat?.anim)return;
    const scale=Number.isFinite(cat.renderScale)&&cat.renderScale>0?cat.renderScale:SCALE;
    const a=cat.anim,act=a.act,t=a.t??a.age??0;
    if(cat.dashT>0){const fade=clamp(cat.dashT/.22,0,1),dx=-cos(cat.aim),dy=sin(cat.aim);for(let i=0;i<3;i++){const side=(i-1)*10*scale,back=(24+i*13)*scale,x0=cat.x+dx*back-side*dy*scale,y0=cat.y+dy*back+side*dx*scale,x1=x0+dx*(25+fade*12)*scale,y1=y0+dy*(25+fade*12)*scale;line(ctx,x0,y0,x1,y1,i===1?'#f3c868':'#fff9dc',(3-i*.45)*scale,fade*.86,'rgba(255,255,255,.85)');}}
    const paw=['paw','right','both'].includes(act),sleep=act==='sleep',meow=act==='meow',purr=act==='purr',fall=act==='fall';
    if(a.toyShow>.02)drawToy(ctx,cat,scale);
    if(!paw&&!sleep&&!meow&&!purr&&!fall)return;
    // NativeRig.build returns capsule data; reconstruct the source RigFrame's
    // projected head/ear/paw anchors from its matching source geometry.
    const head=projectHead(a.pose,cat.style,a.heading+(a.spin||0));
    const hx=head.head.x,hy=head.head.y,top=head.top;
    const Hpos=q=>({x:cat.x+(q.x-120)*scale,y:cat.y-(q.y-58)*scale});
    const headPt=Hpos({x:hx,y:hy}),topPt=Hpos({x:hx,y:top});
    const white='#fafaf7',accent=cssColor(accentForStyle(cat.style));
    if(paw){
      const k=(t-.09)/.3;if(k>0&&k<1){const pp=Hpos(head.paw),way=Math.atan2(sin(a.heading)*.42,cos(a.heading));
        for(let i=-2;i<=2;i++){const q=way+i*.5,r0=(9+7*k)*scale,r1=(r0+7*(1-k*.6)*scale),ux=cos(q),uy=-sin(q)*.75;line(ctx,pp.x+ux*r0,pp.y+uy*r0,pp.x+ux*r1,pp.y+uy*r1,'#1a1a1a',1.7*scale,1-k,'rgba(250,250,247,.8)');}}
    }
    if(sleep&&t>1.2){for(let i=0;i<3;i++){const k=((t-1.2)/2.7+i/3)%1,visible=Math.min(1,k*6)*(1-k),size=(9+9*k)*scale;ctx.save();ctx.globalAlpha=visible;ctx.translate(topPt.x+(12+17*k+sin(k*7)*2)*scale,topPt.y-(2+36*k)*scale);ctx.rotate(-.15);ctx.font=`700 ${size}px "Comic Sans MS","Segoe UI",sans-serif`;ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.lineWidth=size*.2;ctx.strokeStyle='rgba(250,250,247,.9)';ctx.strokeText('Z',0,0);ctx.fillStyle='rgb(38,38,38)';ctx.fillText('Z',0,0);ctx.restore();}}
    if(meow){
      const loud=a.loudness??.7,pop=Math.min(1,t/.13),fade=Math.max(0,(t-.88)/.22),size=(.62+.5*loud)*(pop<1?pop*1.12:1)*(1-fade*.35),al=1-fade;
      if(size>.05){
        const word=wordForStyle(cat.style);ctx.save();ctx.font='bold 23px "Comic Sans MS","Segoe UI",sans-serif';
        const w=Math.max(60,ctx.measureText(word).width+28);ctx.restore();
        const left=Math.cos(a.heading)>.2?1:-1,half=w/2*size,x=clamp(hx+left*26,half+4,240-half-4),y=Math.min(top+24,220-21),p=Hpos({x,y});
        // Effects.Setup is y-up in the native renderer. Flip this local
        // painter so accent dots and the bubble match the source placement.
        ctx.save();ctx.globalAlpha=al;ctx.translate(p.x,p.y);ctx.scale(size*scale,-size*scale);
        oval(ctx,-left*14,-24,8.4,7.2,al);oval(ctx,-left*18,-32,5.2,4.4,al);
        ctx.rotate((sin(t*18)*.02+.02));ctx.beginPath();ctx.ellipse(0,0,w/2,17,0,0,TAU);ctx.fillStyle='#fff';ctx.fill();
        ctx.lineWidth=3;ctx.strokeStyle=`rgba(10,10,10,${al})`;ctx.stroke();
        ctx.beginPath();ctx.ellipse(1.1,.8,(w+.6)/2,16,0,0,TAU);ctx.lineWidth=1.65;ctx.strokeStyle=`rgba(10,10,10,${al})`;ctx.stroke();
        // Bubble geometry is y-up to match Effects.Setup. Flip the text a
        // second time so glyphs remain readable after that scene transform.
        ctx.scale(1,-1);ctx.fillStyle='#3c4841';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 23px "Comic Sans MS","Segoe UI",sans-serif';ctx.fillText(word,0,0);ctx.restore();
      }
    }
    if(purr){
      for(let i=0;i<4;i++){const k=t/1.5-i*.16;if(k<=0||k>=1)continue;const x=hx+(i%2===0?1:-1)*(17+i*4)+sin(k*8)*2,y=top-8+34*k;const q=Hpos({x,y}),r=(5.5+i%3*1.6)*scale;heart(ctx,q.x,q.y,r,accent,white,1-k*k);}
      const v=sin(t*45);for(const side of [-1,1])for(let i=0;i<2;i++){const x=120+side*((i===0?46:51)+v),c=x+side*10/3;const p0=Hpos({x,y:82}),p1=Hpos({x:c,y:89.3}),p2=Hpos({x:c,y:96.7}),p3=Hpos({x,y:104});ctx.save();ctx.globalAlpha=i===0?.75:.35;ctx.strokeStyle='rgba(90,100,95,.45)';ctx.lineWidth=1.6*SCALE;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(p0.x,p0.y);ctx.bezierCurveTo(p1.x,p1.y,p2.x,p2.y,p3.x,p3.y);ctx.stroke();ctx.restore();}
    }
    if(fall&&t>.8){const fade=Math.min(1,(t-.8)*5)*Math.min(1,Math.max(0,(2.6-t)*4));for(let i=0;i<5;i++){const q=i/5*TAU+t*4,x=hx+cos(q)*23,y=hy+27+sin(q)*7,r=4.2-sin(q),p=Hpos({x,y});star(ctx,p.x,p.y,r*scale,accent,white,fade);}}
  }
  // Project the same three useful Rig anchors as windows/Rig.cs without
  // rebuilding/storing another animator. Coordinates are y-up design units.
  function projectHead(pose,styleIndex,heading){
    const s=NativeRig.styles[((styleIndex%NativeRig.styles.length)+NativeRig.styles.length)%NativeRig.styles.length];
    const cx=cos(pose.rollX),sx=sin(pose.rollX),cy=cos(pose.rollY),sy=sin(pose.rollY),ch=cos(heading),sh=sin(heading),hs=s.head*1.1;
    const rotate=q=>{const a=v(q.x*cy+q.z*sy,q.y,-q.x*sy+q.z*cy);return v(a.x,a.y*cx-a.z*sx,a.y*sx+a.z*cx);};
    const world=q=>{q=v(q.x,q.y,q.z-23);q=rotate(q);q.z+=23;q.x*=1-pose.squash*.5;q.y*=1-pose.squash*.5;q.z=q.z*(1+pose.squash)+pose.lift;return v(q.x*ch-q.y*sh,q.x*sh+q.y*ch,q.z);};
    const proj=w=>v(w.x+120,w.y*.42+w.z*.9075+58,0),flat=q=>proj(world(q));
    const hcy=cos(pose.headYaw),hsy=sin(pose.headYaw),hcp=cos(pose.headPitch),hsp=sin(pose.headPitch),hcr=cos(pose.headRoll),hsr=sin(pose.headRoll),F=v(hcy*hcp,hsy*hcp,hsp),L0=v(-hsy,hcy,0),U0=norm(cross(F,L0)),L=add(mul(L0,hcr),mul(U0,hsr)),U=sub(mul(U0,hcr),mul(L0,hsr));
    const H=(f,l,u)=>add(pose.head,mul(add(add(mul(F,f),mul(L,l)),mul(U,u)),hs)),hc=proj(world(H(1.2,0,0))),earTop=Math.max(flat(H(-4,13,38)).y,flat(H(-4,-13,38)).y),paw=flat(add(mixv(pose.fl,pose.fr,clamp((pose.fr.x-pose.fl.x)/12+.5,0,1)),v(5,0,-4)));
    const dir=d=>{const q=rotate(d),w=v(q.x*ch-q.y*sh,q.x*sh+q.y*ch,q.z);return v(w.x,w.y*.42+w.z*.9075,-w.y*.9075+w.z*.42);},vf=dir(F),vl=dir(L),vu=dir(U),R=19*hs;
    const eyes=[-.43,.43].map(side=>{const f=Math.sqrt(1-side*side-.03*.03),n=add(add(mul(vf,f),mul(vl,side)),mul(vu,.03));return{x:hc.x+n.x*R,y:hc.y+n.y*R,depth:n.z};});
    return {head:hc,top:earTop,paw,eyes,radius:R};
  }
  function drawFace(ctx,cat,a){
    const h=projectHead(a.pose,cat.style,a.heading+(a.spin||0)),s=NativeRig.styles[cat.style]||NativeRig.styles[1],pos=q=>({x:cat.x+(q.x-120)*SCALE,y:cat.y-(q.y-58)*SCALE}),r=h.radius*SCALE*.245*(s.eyeSize||1),eye=cssColor(s.eye),pupil=cssColor(s.pupil);
    for(const e of h.eyes){if(e.depth<.035)continue;const q=pos(e);ctx.save();ctx.globalAlpha=.95;
      if(a.eyes===2){ctx.strokeStyle=pupil;ctx.lineWidth=Math.max(1.2,r*.28);ctx.lineCap='round';ctx.beginPath();ctx.moveTo(q.x-r,q.y);ctx.quadraticCurveTo(q.x,q.y+r*.25,q.x+r,q.y);ctx.stroke();}
      else if(a.eyes===1){ctx.strokeStyle=pupil;ctx.lineWidth=Math.max(1.2,r*.28);ctx.lineCap='round';ctx.beginPath();ctx.arc(q.x,q.y+r*.35,r,Math.PI*1.1,Math.PI*1.9);ctx.stroke();}
      else {ctx.beginPath();ctx.ellipse(q.x,q.y,r*.95,r*.82,0,0,TAU);ctx.fillStyle=eye;ctx.fill();ctx.strokeStyle='rgba(40,25,20,.35)';ctx.lineWidth=Math.max(.7,r*.12);ctx.stroke();ctx.beginPath();ctx.ellipse(q.x-r*.12,q.y+r*.04,r*.37,r*.53,0,0,TAU);ctx.fillStyle=pupil;ctx.fill();ctx.beginPath();ctx.arc(q.x-r*.23,q.y-r*.2,Math.max(.8,r*.16),0,TAU);ctx.fillStyle='#fff';ctx.fill();}
      ctx.restore();
    }
  }
  const v=(x=0,y=0,z=0)=>({x,y,z}),add=(a,b)=>v(a.x+b.x,a.y+b.y,a.z+b.z),sub=(a,b)=>v(a.x-b.x,a.y-b.y,a.z-b.z),mul=(a,k)=>v(a.x*k,a.y*k,a.z*k),cross=(a,b)=>v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x),norm=a=>{const d=Math.hypot(a.x,a.y,a.z)||1;return mul(a,1/d);},mixv=(a,b,t)=>v(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t);
  window.NativeCatEffects={draw,drawToyShape,drawYarnBall};
})();

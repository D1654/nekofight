/* Continuous browser port of windows/Rig.cs. Builds the live capsule rig every frame. */
(() => {
  'use strict';
  const PI=Math.PI, sin=Math.sin, cos=Math.cos, abs=Math.abs, max=Math.max, min=Math.min;
  const clamp=(x,a,b)=>max(a,min(b,x)), mix=(a,b,t)=>a+(b-a)*t;
  const v=(x=0,y=0,z=0)=>({x,y,z}), add=(a,b)=>v(a.x+b.x,a.y+b.y,a.z+b.z), sub=(a,b)=>v(a.x-b.x,a.y-b.y,a.z-b.z), mul=(a,k)=>v(a.x*k,a.y*k,a.z*k),
    cross=(a,b)=>v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x), norm=a=>{const n=Math.hypot(a.x,a.y,a.z)||1;return mul(a,1/n);}, mixv=(a,b,t)=>v(mix(a.x,b.x,t),mix(a.y,b.y,t),mix(a.z,b.z,t));
  const R=(x,y,z)=>v(x,y,z), V=(hex)=>{const n=parseInt(hex,16)||0;return[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255,1];};
  const styles=[
    {fur:'050505',fur2:'2A2A2A',eye:'E5B437',pupil:'050505',pattern:0,animal:0},
    {fur:'F08C2E',fur2:'B9531A',eye:'FFFFFF',pupil:'1A1210',inner:'F6B07A',pattern:1,animal:0,pupilSize:.84},
    {fur:'17181C',fur2:'FBFAF6',eye:'8CCB5E',pupil:'0B0B0B',inner:'E9A7A7',outline:'D9DCE3',nose:true,pattern:2,animal:0,accessory:2,pupilSize:.7},
    {fur:'FBF5EA',fur2:'E58A3A',eye:'5B9E6B',pupil:'171310',inner:'F2B6AC',outline:'C9BBA6',nose:true,pattern:3,animal:0,pupilSize:.74},
    {fur:'EFE2CC',fur2:'4A382F',eye:'6FB6E8',pupil:'14202B',inner:'6B5145',pattern:4,animal:0,pupilSize:.62},
    {fur:'8E97A3',fur2:'59626F',eye:'F2D24B',pupil:'15181C',inner:'C8A3A6',nose:true,pattern:1,animal:0,chub:1.1,accessory:1,pupilSize:.66},
    {fur:'E2642B',fur2:'FFF6EA',eye:'2A1712',pupil:'1A0E0A',inner:'3A2019',nose:true,pattern:2,animal:1,ears:1.05,tail:1.05,fluff:2.6,pupilSize:.9,eyeSize:.85},
    {fur:'FFF9F3',fur2:'F3DCD3',eye:'3A2B2B',pupil:'241919',outline:'D9C6BF',inner:'F6B8BE',nose:true,pattern:0,animal:2,pupilSize:.9},
    {fur:'8A5A3A',fur2:'D9B48C',eye:'20130C',pupil:'160C07',inner:'D9B48C',nose:true,pattern:0,animal:3,chub:1.18,pupilSize:.9,eyeSize:.8},
    {fur:'FFF4E2',fur2:'A86A3D',eye:'2A1B12',pupil:'1B110B',outline:'CDB79C',inner:'A86A3D',nose:true,pattern:3,animal:4,accessory:1,accessoryColor:'3E8EDE',pupilSize:.9},
    {fur:'050505',fur2:'2A2A2A',eye:'E5B437',pupil:'050505',pattern:0,animal:0,accessory:3}
  ].map(s=>Object.assign({outline:'FAFAF7',inner:'161616',accessoryColor:'D8392F',chub:1,head:1,ears:1,tail:1,fluff:1,pupilSize:.68,eyeSize:1,outlineWidth:1,nose:false,accessory:0},s));

  function build(pose, styleIndex, heading, time) {
    const s=styles[((styleIndex%styles.length)+styles.length)%styles.length], prims=[];
    const cx=cos(pose.rollX),sx=sin(pose.rollX),cy=cos(pose.rollY),sy=sin(pose.rollY),ch=cos(heading),sh=sin(heading);
    const rotating=abs(pose.rollX)>.01||abs(pose.rollY)>.01;
    function rotate(q){if(!rotating)return q;const a=v(q.x*cy+q.z*sy,q.y,-q.x*sy+q.z*cy);return v(a.x,a.y*cx-a.z*sx,a.y*sx+a.z*cx);}
    function world(q){q=v(q.x,q.y,q.z-23);q=rotate(q);q.z+=23;q.x*=1-pose.squash*.5;q.y*=1-pose.squash*.5;q.z=q.z*(1+pose.squash)+pose.lift;return v(q.x*ch-q.y*sh,q.x*sh+q.y*ch,q.z);}
    function viewDir(d){const q=rotate(d),w=v(q.x*ch-q.y*sh,q.x*sh+q.y*ch,q.z);return v(w.x,w.y*.42+w.z*.9075,-w.y*.9075+w.z*.42);}
    function proj(w){return v(w.x+120,w.y*.42+w.z*.9075+58,-w.y*.9075+w.z*.42);}
    // Ground() in Rig.cs uses OriginY - 1 (58 - 1 = 57).
    function ground(w){return v(w.x+w.z*.24+120,(w.y-w.z*.02)*.42+57,0);}
    const flat=q=>{const a=proj(world(q));return v(a.x,a.y,0);};
    const hr=pose.hipR*s.chub,cr=pose.chestR*s.chub, axis=norm(sub(pose.chest,pose.hip)), dorsal=norm(add(v(-axis.z,0,axis.x),v(0,0,.001)));
    function addPrim(a,ra,b,rb,part,k,up=v(0,0,1),t0=0,t1=1,side=0){const wa=world(a),wb=world(b),pa=proj(wa),pb=proj(wb),ga=ground(wa),gb=ground(wb);prims.push({a:pa,b:pb,ra,rb,sh:[ga.x,ga.y,gb.x,gb.y],up:viewDir(up),soft:k,info:[part,t0,t1,side]});}
    // Rig.Leg relies on Add's upright default normal (not the torso dorsal
    // normal); this controls leg shading, markings, and the visible paw seam.
    function leg(root,paw,front){const knee=add(mixv(root,paw,.52),v(front?-2:4,0,0)),foot=add(paw,v(3.2,0,0));addPrim(root,front?8:9.4,knee,6.7,front?3:5,6,undefined,0,.5);addPrim(knee,6.7,paw,6,front?4:6,4,undefined,.5,1);addPrim(paw,6.2,foot,6,7,2);}
    const axisHead=norm(sub(pose.head,pose.chest));
    let F,L,U,hs;
    const hcy=cos(pose.headYaw),hsy=sin(pose.headYaw),hcp=cos(pose.headPitch),hsp=sin(pose.headPitch),hcr=cos(pose.headRoll),hsr=sin(pose.headRoll);
    F=v(hcy*hcp,hsy*hcp,hsp);const L0=v(-hsy,hcy,0),U0=norm(cross(F,L0));L=add(mul(L0,hcr),mul(U0,hsr));U=sub(mul(U0,hcr),mul(L0,hsr));hs=s.head*1.1;
    const H=(f,l,u)=>add(pose.head,mul(add(add(mul(F,f),mul(L,l)),mul(U,u)),hs));
    addPrim(pose.hip,hr,pose.chest,cr,0,0,dorsal);
    const neckEnd=mixv(pose.chest,pose.head,.6);addPrim(pose.chest,cr*.92,neckEnd,13*hs,1,9,dorsal);
    const Rhead=19*hs;addPrim(H(-1.5,0,2),18*hs,H(3,0,-3),16*hs,2,8,U);
    if(s.animal===1||s.animal===4)addPrim(H(8,0,-6),10*hs,H(s.animal===1?23:19,0,-7),(s.animal===1?3.2:7)*hs,12,5,U);
    if(s.animal===3)addPrim(H(8,0,-6),9*hs,H(15,0,-6),7*hs,12,3,U);
    for(const side of [1,-1]){
      if(s.animal===2){const flop=.12+pose.earBack*.7,mid=H(-3-18*flop,side*9,12+22*s.ears),tip=H(-4-46*flop,side*(11+6*flop),10+46*s.ears*(1-flop*.5));addPrim(H(-1,side*7,11),6,mid,7.2,8,5,F,0,.5,side);addPrim(mid,7.2,tip,3.6,8,3,F,.5,1,side);}
      else if(s.animal===3)addPrim(H(-2,side*12,12),7*s.ears,H(-3-4*pose.earBack,side*14,17),7*s.ears,8,2,F,0,1,side);
      else if(s.animal===4){addPrim(H(-2,side*13,12),6,H(-3-6*pose.earBack,side*20,6),7.5*s.ears,8,3,F,0,.5,side);addPrim(H(-3-6*pose.earBack,side*20,6),7.5*s.ears,H(-2-12*pose.earBack,side*21,6-15*s.ears),6*s.ears,8,2,F,.5,1,side);}
      else{const tall=(24-6*pose.earBack)*s.ears*(1-pose.tuck*.55),mid=H(-2.5-4*pose.earBack,side*(11+2*pose.earBack),9+tall*.5),tip=H(-4-11*pose.earBack,side*(13+6*pose.earBack),9+tall);addPrim(H(-2,side*9,7),10.5,mid,6.9,8,6,F,0,.5,side);addPrim(mid,6.9,tip,1.5+pose.tuck*3,8,5,F,.5,1,side);}
    }
    leg(add(pose.chest,v(0,6,-3)),pose.fl,true);leg(add(pose.chest,v(0,-6,-3)),pose.fr,true);leg(add(pose.hip,v(-1,7,-3)),pose.hl,false);leg(add(pose.hip,v(-1,-7,-3)),pose.hr,false);
    let tp=add(pose.hip,pose.tailBase),el=pose.tailUp,sd=pose.tailSide;
    if(s.animal===2||s.animal===3){const n=add(pose.hip,v(-hr*.95,0,4));addPrim(n,7*s.tail,add(n,v(-1,0,1)),7*s.tail,s.animal===2?11:9,1);}
    else{const N=18,seg=60*s.tail*(1-pose.tuck*.55)/N,rad=t=>5.2-2.2*t+(s.fluff-1)*4.2*sin(PI*min(1,.12+t*.86))+(t===0?.8:0);for(let i=0;i<N;i++){const q=add(tp,mul(v(-cos(el)*cos(sd),cos(el)*sin(sd),sin(el)),seg));if(!rotating)q.z=max(q.z,4.5);const t0=i/N,t1=(i+1)/N;addPrim(tp,rad(t0),q,rad(t1),9,i===0?7:1.5,v(-1,0,0),t0,t1);tp=q;const w=i/(N-1),share=7/N*(.55+.9*w);el+=pose.tailCurl*1.16*share;sd+=(pose.tailSideCurl+pose.tailWave*sin(time*3.2-w*3.4))*share;}}
    // Neck wear is a small capsule ring, bow/santa parts are intentionally slim.
    if(s.accessory===1||s.accessory===2){const n=mixv(pose.chest,pose.head,.42),f=norm(sub(pose.head,pose.chest)),fw=norm(add(v(f.z,0,-f.x),v(.001,0,0))),r=12.6*max(s.chub,hs);let prev=add(n,mul(fw,r*.9));for(let i=1;i<=10;i++){const a=i/10*2*PI,q=add(n,mul(add(mul(fw,cos(a)*.9),v(0,sin(a),0)),r));addPrim(prev,2.6,q,2.6,10,0);prev=q;}const c=sub(add(n,mul(fw,r+2.5)),f);if(s.accessory===1)addPrim(sub(c,mul(f,2.5)),4,sub(c,mul(f,3)),4,11,0);else{for(const y of [1,-1])addPrim(add(c,v(0,y,0)),1.6,add(add(c,v(0,y*8.5,0)),mul(f,.5)),5,10,0);addPrim(add(c,mul(fw,2)),2.6,add(c,mul(fw,2)),2.5,11,0);}}
    if(s.accessory===3){const tilt=sin(time*2)*2;let prev=H(1,12.5,14.5);for(let i=1;i<=10;i++){const a=i/10*2*PI,q=H(1+10*-sin(a),12.5*cos(a),14.5);addPrim(prev,3.6,q,3.6,10,0);prev=q;}addPrim(H(0,0,17),11.5,H(-5,4,33),5.5,10,0);addPrim(H(-5,4,33),5.5,H(-12,14+tilt,34),2.6,10,1);addPrim(H(-13,18+tilt,30),4.8,H(-13,18+tilt,30.1),4.8,11,0);}
    const hc=proj(world(H(1.2,0,0))),fur=V(s.fur),lum=fur[0]*.3+fur[1]*.59+fur[2]*.11,line=lum<.25?fur.map((x,i)=>i<3?x+(1-x)*.26:x):fur.map((x,i)=>i<3?x*.72:x);
    // HLSL's V4(headCenter, radius) stores projected center xyz and the
    // sphere radius in .w. Keep all four components in the browser port.
    const u={headC:[hc.x,hc.y,hc.z,Rhead],headF:[...Object.values(viewDir(F)),0],headL:[...Object.values(viewDir(L)),0],headU:[...Object.values(viewDir(U)),0],fur,fur2:V(s.fur2),eye:V(s.eye),pupil:V(s.pupil),outline:V(s.outline),lineC:line,inner:V(s.inner),acc:V(s.accessoryColor),p1:[s.pattern,3.4*s.outlineWidth,0,pose.eyeOpen],p2:[pose.mouth,-1,s.nose?1:0,s.eyeSize],p3:[.17,s.pupilSize,s.animal,0]};
    return {prims,u};
  }
  window.NativeRig={build,styles};
})();

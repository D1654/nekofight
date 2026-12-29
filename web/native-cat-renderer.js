/* WebGL2 live renderer: each pose is rebuilt as source Rig capsules per RAF. */
(() => {
  'use strict';
  // Native overlay uses 1 rig unit per render pixel at the default size.
  const canvas=document.getElementById('cat-layer'),W=960,H=600,MAX=100,CAT_SCALE=1;
  let gl=null,program=null,loc={},primBuffer=null,initialized=false;
  function compile(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);return sh;}
  function init(){
    if(!canvas)throw new Error('cat layer canvas missing');
    canvas.width=W;canvas.height=H;
    gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,depth:false,stencil:false,preserveDrawingBuffer:false});
    if(!gl)throw new Error('当前浏览器没有可用的 WebGL2');
    const parallel=gl.getExtension('KHR_parallel_shader_compile');
    const vs=compile(gl.VERTEX_SHADER,NativeCatShader.vertex),fs=compile(gl.FRAGMENT_SHADER,NativeCatShader.fragment);
    program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    function finish(){
      if(parallel&&!gl.getProgramParameter(program,parallel.COMPLETION_STATUS_KHR))return false;
      if(!gl.getShaderParameter(vs,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(vs)||'vertex shader compile failed');
      if(!gl.getShaderParameter(fs,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(fs)||'fragment shader compile failed');
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||'WebGL link failed');
      gl.useProgram(program);for(const name of ['uView','uHeadC','uHeadF','uHeadL','uHeadU','uFur','uFur2','uEye','uPupil','uOutline','uLine','uInner','uAcc','uP1','uP2','uP3'])loc[name]=gl.getUniformLocation(program,name);
      const block=gl.getUniformBlockIndex(program,'CatPrimitives');if(block===gl.INVALID_INDEX)throw new Error('WebGL primitive buffer is missing');gl.uniformBlockBinding(program,block,0);
      primBuffer=gl.createBuffer();gl.bindBuffer(gl.UNIFORM_BUFFER,primBuffer);gl.bufferData(gl.UNIFORM_BUFFER,MAX*5*4*4,gl.DYNAMIC_DRAW);gl.bindBufferBase(gl.UNIFORM_BUFFER,0,primBuffer);
      // shade() already returns premultiplied RGBA coverage. Multiplying source
      // RGB by SRC_ALPHA again made the white edge, eyes and small paw details
      // muddy/too thin on the transparent canvas.
      gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);gl.viewport(0,0,W,H);initialized=true;
      return true;
    }
    return new Promise((resolve,reject)=>{
      const started=performance.now(),maxWait=15000;let settled=false,timer=0;
      const fail=error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error instanceof Error?error:new Error(String(error)));};
      const done=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve(true);};
      const lost=event=>{event.preventDefault();fail(new Error('猫猫渲染器的 WebGL 图形上下文丢失，请刷新页面或关闭省电模式后重试。'));};
      canvas.addEventListener('webglcontextlost',lost,{once:true});
      timer=setTimeout(()=>fail(new Error('WebGL2 着色器初始化超过 15 秒。请在手机系统设置中允许浏览器使用图形加速，然后刷新页面。')),maxWait);
      const poll=()=>{
        if(settled)return;
        try{
          if(gl.isContextLost()){fail(new Error('WebGL 图形上下文初始化时丢失，请刷新页面重试。'));return;}
          if(finish()){done();return;}
          // Bound both elapsed wall time and frame count. Some mobile GPU
          // drivers expose KHR_parallel_shader_compile but never complete it.
          if(performance.now()-started>maxWait){fail(new Error('WebGL2 着色器初始化超时，请刷新页面或换用 Chrome 并开启图形加速。'));return;}
          requestAnimationFrame(poll);
        }catch(e){fail(e);}
      };
      if(parallel)requestAnimationFrame(poll);else poll();
    });
  }
  function frame(){if(!gl)return;gl.viewport(0,0,W,H);gl.disable(gl.SCISSOR_TEST);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.SCISSOR_TEST);}
  // The shader divides gl_FragCoord by renderScale (like the native HLSL),
  // so primitive coordinates/radii stay in Rig units. The cat anchor is in
  // canvas pixels and must be converted back to Rig coordinates here.
  function transformPoint(q,cat,scale){return [cat.x/scale+(q.x-120),(H-cat.y)/scale+(q.y-58),q.z];}
  function draw(cat){
    if(!gl||!program||!initialized||!cat.anim.pose)return;
    // Normal arena cats are rendered at one Rig unit per canvas pixel. The
    // optional override is also used by the native-vs-web visual benchmark so
    // the WebGL pass can use the exact .75 scale of Still.WebFrames rather
    // than render at 1x and downsample its output afterwards.
    const renderScale=Number.isFinite(cat.renderScale)&&cat.renderScale>0?cat.renderScale:CAT_SCALE;
    const built=NativeRig.build(cat.anim.pose,cat.style,cat.anim.heading+(cat.anim.spin||0),cat.anim.time),ps=built.prims,u=built.u;if(!ps.length)return;
    const packed=new Float32Array(MAX*5*4);let minx=Infinity,maxx=-Infinity,miny=Infinity,maxy=-Infinity;
    const track=(x,y,r)=>{minx=Math.min(minx,x-r);maxx=Math.max(maxx,x+r);miny=Math.min(miny,y-r);maxy=Math.max(maxy,y+r);};
    for(let i=0;i<Math.min(MAX,ps.length);i++){
      const q=ps[i],a=transformPoint(q.a,cat,renderScale),b=transformPoint(q.b,cat,renderScale),sh0=transformPoint({x:q.sh[0],y:q.sh[1],z:0},cat,renderScale),sh1=transformPoint({x:q.sh[2],y:q.sh[3],z:0},cat,renderScale),o=i*20,ra=(q.ra??0),rb=(q.rb??0);
      packed.set([a[0],a[1],a[2],ra],o);packed.set([b[0],b[1],b[2],rb],o+4);packed.set([sh0[0],sh0[1],sh1[0],sh1[1]],o+8);packed.set([q.up.x,q.up.y,q.up.z,q.soft],o+12);packed.set(q.info,o+16);
      track(a[0]*renderScale,a[1]*renderScale,ra*renderScale);track(b[0]*renderScale,b[1]*renderScale,rb*renderScale);
      // The source renderer shades the ground shadow as part of the same
      // fullscreen pass. Include its independent ground-projected endpoints
      // in our scissor, plus room for the soft shadow falloff.
      track(sh0[0]*renderScale,sh0[1]*renderScale,ra*renderScale*.85+12);track(sh1[0]*renderScale,sh1[1]*renderScale,rb*renderScale*.85+12);
    }
    const hx=cat.x/renderScale-120+u.headC[0],hy=(H-cat.y)/renderScale-58+u.headC[1],hz=u.headC[2],hr=u.headC[3];
    // The procedural muzzle/nose is intentionally drawn just outside the
    // spherical head silhouette (up to 1.36 radii from center). The native
    // D3D pass has no per-cat scissor, so include this shader-only envelope.
    track(hx*renderScale,hy*renderScale,hr*renderScale*1.5);
    // Rig coordinates and gl_FragCoord are both y-up; scissor is therefore
    // minY..maxY directly (the previous inversion clipped the head/face).
    // Cover smooth-union expansion, outline+halo, AA taps and ground shadow.
    const pad=12,left=Math.max(0,Math.floor(minx-pad)),right=Math.min(W,Math.ceil(maxx+pad)),bottom=Math.max(0,Math.floor(miny-pad)),top=Math.min(H,Math.ceil(maxy+pad));
    if(right<=left||top<=bottom)return;
    gl.scissor(left,bottom,right-left,top-bottom);
    gl.uniform4f(loc.uView,renderScale,H,Math.min(MAX,ps.length),cat.anim.time);
    gl.uniform4f(loc.uHeadC,hx,hy,hz,hr);
    gl.uniform4fv(loc.uHeadF,u.headF);gl.uniform4fv(loc.uHeadL,u.headL);gl.uniform4fv(loc.uHeadU,u.headU);
    gl.uniform4fv(loc.uFur,u.fur);gl.uniform4fv(loc.uFur2,u.fur2);gl.uniform4fv(loc.uEye,u.eye);gl.uniform4fv(loc.uPupil,u.pupil);gl.uniform4fv(loc.uOutline,u.outline);gl.uniform4fv(loc.uLine,u.lineC);gl.uniform4fv(loc.uInner,u.inner);gl.uniform4fv(loc.uAcc,u.acc);
    const p1=u.p1.slice();p1[2]=cat.anim.eyes||0;p1[3]=cat.anim.pose.eyeOpen;
    const p2=[cat.anim.pose.mouth,cat.anim.act==='loading'?((cat.anim.time*1.1)%1):-1,cat.style<stylesNose.length&&stylesNose[cat.style]?1:0,u.p2[3]];
    const p3=[.17,u.p3[1],u.p3[2],0];gl.uniform4fv(loc.uP1,p1);gl.uniform4fv(loc.uP2,p2);gl.uniform4fv(loc.uP3,p3);
    gl.bindBuffer(gl.UNIFORM_BUFFER,primBuffer);gl.bufferSubData(gl.UNIFORM_BUFFER,0,packed);gl.bindBufferBase(gl.UNIFORM_BUFFER,0,primBuffer);gl.drawArrays(gl.TRIANGLES,0,3);
  }
  const stylesNose=[false,false,true,true,false,true,true,true,true,true,false];
  function get(){return gl;}
  try{const ready=init();window.NativeCatRenderer={ready,beginFrame:frame,draw,getContext:get};}
  catch(e){window.NativeCatRenderer={ready:Promise.reject(e),beginFrame(){},draw(){},getContext:get};}
})();

/* WebGL2 port of windows/cat.hlsl. CPU supplies the live Rig primitives. */
(() => {
  'use strict';
  const vertex = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const fragment = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

struct Prim { vec4 a; vec4 b; vec4 sh; vec4 up; vec4 info; };
layout(std140) uniform CatPrimitives { vec4 uPrim[500]; };
uniform vec4 uView; // scale, render-target height, primitive count, animator time
uniform vec4 uHeadC, uHeadF, uHeadL, uHeadU;
uniform vec4 uFur, uFur2, uEye, uPupil, uOutline, uLine, uInner, uAcc;
uniform vec4 uP1, uP2, uP3;
out vec4 outColor;

float cross2(vec2 a, vec2 b) { return a.x*b.y - a.y*b.x; }
float sm(float a, float b, float x) { float t=clamp((x-a)/(b-a),0.0,1.0); return t*t*(3.0-2.0*t); }
float cone(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 ba=b-a; float l2=dot(ba,ba), dr=ra-rb;
  if(l2<=dr*dr+1e-4) return min(length(p-a)-ra,length(p-b)-rb);
  float l=sqrt(l2); vec2 d=ba/l, q=p-a, w=vec2(abs(cross2(d,q)),dot(d,q));
  float s=dr/l, c=sqrt(max(0.0,1.0-s*s)), k=dot(w,vec2(-s,c));
  if(k<0.0) return length(w)-ra;
  if(k>c*l) return length(w-vec2(0.0,l))-rb;
  // The side of a tapered capsule is the tangent-line distance relative to
  // the start radius. Omitting minus-ra leaves a positive distance bias for all
  // non-endcap pixels, which cuts white wedges/holes between body and limbs.
  return dot(w,vec2(c,s))-ra;
}
float smin(float a,float b,float k) { if(k<.01) return min(a,b); float h=max(k-abs(a-b),0.0)/k; return min(a,b)-h*h*k*.25; }
float cover(float d,float aa) { return clamp(.5-d/aa,0.0,1.0); }
float hash2(vec2 p) { return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
Prim primitive(int i) { int k=i*5; return Prim(uPrim[k],uPrim[k+1],uPrim[k+2],uPrim[k+3],uPrim[k+4]); }

vec4 shade(vec2 at) {
  float s=uView.x, aa=1.3/s;
  // WebGL's gl_FragCoord origin is already lower-left (y-up), matching Rig.
  vec2 p=at/s;
  int n=int(uView.z);
  float D=1e3,best=-1e4,nearest=1e3,S=1e3,dh=1e3,headZ=-1e4,dl=1e3,legZ=-1e4;
  float dEar=1e3,dEar2=1e3,contact=1e3; int win=0,near=0; float wt=0.0,nt=0.0; vec3 nrm=vec3(0,0,1);
  // Match the source's runtime-count loop. A constant 100-iteration bound
  // with an early break can be eagerly unrolled by some WebGL drivers, making
  // first shader compilation and every pixel much slower than necessary.
  for(int i=0;i<n;i++) {
    Prim q=primitive(i); float d=cone(p,q.a.xy,q.b.xy,q.a.w,q.b.w); D=smin(D,d,q.up.w);
    vec2 ba=q.b.xy-q.a.xy; float t=clamp(dot(p-q.a.xy,ba)/max(dot(ba,ba),1e-3),0.0,1.0);
    float r=mix(q.a.w,q.b.w,t), z=mix(q.a.z,q.b.z,t); int part=int(q.info.x);
    if(d<nearest){nearest=d;near=i;nt=t;}
    if(d<0.0){vec2 off=p-mix(q.a.xy,q.b.xy,t);float h=sqrt(max(r*r-dot(off,off),0.0));float zz=z+h;if(zz>best){best=zz;win=i;wt=t;nrm=vec3(off,h)/max(r,1e-3);}}
    if(part==2 && d<dh){dh=d;headZ=z;}
    if((part==4||part==6)&&d>0.0&&d<dl){dl=d;legZ=z;}
    if(part==8){if(q.info.w>0.0)dEar=min(dEar,d);else dEar2=min(dEar2,d);}
    vec2 gy=vec2(1.0,2.1);float ds=cone(p*gy,q.sh.xy*gy,q.sh.zw*gy,q.a.w*.85,q.b.w*.85);
    S=smin(S,ds,6.0);if(part==7)contact=min(contact,ds);
  }
  if(best < -9e3){win=near;wt=nt;}
  Prim w=primitive(win); int part=int(w.info.x), pat=int(uP1.x);
  float T=mix(w.info.y,w.info.z,wt), dorsal=dot(nrm,w.up.xyz);
  vec3 vF=uHeadF.xyz,vL=uHeadL.xyz,vU=uHeadU.xyz;
  vec2 hq=(p-uHeadC.xy)/max(uHeadC.w,1e-3);float hh=1.0-dot(hq,hq);vec3 hv=vec3(hq,sqrt(max(hh,0.0)));
  float f=dot(hv,vF),l=dot(hv,vL),uu=dot(hv,vU);bool isHead=part==2||part==12;
  vec3 col=uFur.rgb;float m=0.0;
  if(part<=9||part==12){
    if(pat==1){
      float wv=.04*sin(dorsal*5.0);
      if(part==0||part==1){float b=abs(fract((T+(part==1?.1:0.0)+wv)*3.4)-.5)*2.0;m=sm(0.0,.12,b-mix(1.02,.60,clamp(dorsal*.75+.55,0.0,1.0)));}
      else if(part==9){float b=abs(fract(T*5.5)-.5)*2.0;m=sm(0.0,.15,b-.5);}
      else if(part>=3&&part<=6){float b=abs(fract(T*4.0+.2)-.5)*2.0;m=sm(0.0,.15,b-.72)*step(.2,T);}
      else if(part==2&&hh>0.0){for(int k=-1;k<=1;k++){float len=k==0?.30:.42;m=max(m,(1.0-sm(.03,.065,abs(l-float(k)*.2)))*sm(len,len+.08,uu));}if(abs(l)>.72)m=max(m,1.0-sm(.03,.06,min(abs(uu-.02),abs(uu+.24))));}
    } else if(pat==2){
      if(part==0)m=sm(.12,.2,-dorsal-.1); if(part==1)m=sm(0.0,.1,-dorsal-.15); if(part==7)m=1.0;
      if(part==4||part==6)m=sm(.72,.76,T); if(part==9)m=sm(.74,.76,T);
      if(part==2&&hh>0.0&&f>0.0)m=max(sm(0.0,.06,.50-length(vec2(l*.95,uu+.52))),sm(0.0,.03,.10-abs(l)-max(0.0,uu)*.12)*step(uu,.7)*step(-.5,uu)*(uP3.z==1.0?0.0:1.0));
      if(part==12)m=step(dorsal,.25);
    } else if(pat==3){
      if(part==0)m=step(.42,sin(T*6.5+1.2)*.7+dorsal*.75);if(part==2&&hh>0.0)m=step(0.0,l*1.1+uu*.55-.28+.06*sin(uu*9.0));
      if(part==8)m=w.info.w>0.0?1.0:0.0;if(part==9)m=step(.35,T);if(part==5)m=step(T,.3);if(uP3.z==4.0&&part==8)m=1.0;
    } else if(pat==4){
      if(part>=7&&part<=9)m=1.0;if(part==4||part==6)m=sm(.45,1.0,T);if(part==2&&hh>0.0)m=1.0-sm(.45,.95,length(vec2(l,uu+.22))+(f<0.0?1.0:0.0));if(part==12)m=1.0;
    } else if(pat==5){
      vec2 g=part==2?vec2(l,uu)*2.6+7.0:vec2(T*4.0+float(part)*3.1,dorsal*2.1+9.0);vec2 cell=floor(g),o=fract(g)-.5;float rr=hash2(cell);m=rr>.3?1.0-sm(.2,.28,length(o-(rr-.5)*.3)):0.0;if(part==2&&f>.3&&uu<.25)m=0.0;if(part==7)m=0.0;
    }
    col=mix(col,uFur2.rgb,clamp(m,0.0,1.0));
    if(uP3.z==1.0&&part==7)col=uInner.rgb;
    if(uP3.z==3.0&&part==12)col=uFur2.rgb;
    if(part==8&&uP3.z!=4.0){float de=w.info.w>0.0?dEar:dEar2;float low=uP3.z==3.0?1.0:sm(.12,.5,T);col=mix(col,uInner.rgb,cover(de+2.9,aa*2.0)*sm(.15,.4,vF.z)*low);}
  }else if(part==10)col=uAcc.rgb*mix(.86,1.0,clamp(nrm.y+.7,0.0,1.0));else if(part==11)col=vec3(.985,.98,.96)*mix(.9,1.0,clamp(nrm.y+.8,0.0,1.0));
  if(part==11&&uP2.z<5.0&&uP3.w==1.0)col=vec3(.95,.75,.25)*mix(.8,1.05,clamp(nrm.y+.7,0.0,1.0));
  col*=mix(vec3(.945,.925,.90),vec3(1.0),sm(-3.0,-.6,(p.y-uHeadC.y)/max(uHeadC.w,1e-3)));
  if(!isHead&&part!=8&&part<10&&headZ>best&&dh>0.0)col=mix(col,uLine.rgb,cover(abs(dh-.5)-.3,aa)*.85*sm(.12,.4,vF.z)*sm(-.35,.75,dot(normalize(p-uHeadC.xy),normalize(vec2(-vF.x,-.45)))));
  if(part<8&&!isHead&&legZ+2.0>best&&dl<2.0)col=mix(col,uLine.rgb,cover(abs(dl-.4)-.25,aa)*.55);
  if(isHead&&hh>0.0&&f>0.0){
    float es=.245*uP2.w,ex=.43;vec2 e=vec2(abs(l)-ex,uu-.03)/max(es,1e-3);float fw=max(aa/uHeadC.w/es*1.1/max(.3,abs(f)),.02);
    if(abs(l)<1.0){int mode=int(uP1.z);float open=uP1.w;if(mode==0&&open<.25)mode=2;
      if(mode==0){vec2 g=vec2(e.x,e.y/mix(.4,1.0,open));float rr=length(g);col=mix(col,uEye.rgb,cover(rr-1.0,fw));col=mix(col,uPupil.rgb,cover(rr-uP3.y,fw));float gl=uP3.y>.8?.24:.15;col=mix(col,vec3(1.0),cover(length(g-vec2(-.24,.30))-gl,fw));}
      else if(mode==3){float rr=length(e),ang=atan(e.y,e.x)/6.28318*(l>0.0?1.0:-1.0);float sp=abs(fract(rr*2.1-ang-uView.w*1.5)-.5)*2.0;col=mix(col,uEye.rgb,cover(rr-1.05,fw)*sm(.35,.6,sp));}
      else{float sg=mode==1?1.0:-1.0;vec2 g=vec2(e.x,e.y*sg+.45);float arc=max(abs(length(g)-1.0)-.17,-(g.y-.25));vec3 ec=dot(abs(uEye.rgb-uFur.rgb),vec3(1.0))>.5&&uP3.y<.8?uEye.rgb:uPupil.rgb;if(dot(abs(ec-uFur.rgb),vec3(1.0))<.3)ec=uEye.rgb;col=mix(col,ec,cover(arc,fw));}
    }
    float fa=aa/uHeadC.w*1.2;
    if(uP2.x>.03){float k=uP2.x;vec2 g=vec2(l,uu+.42);float mth=max(length(g/vec2(.20,.30*k))-1.0,(g.y-.12*k)/.2)*.2;col=mix(col,vec3(.66,.13,.18),cover(mth,fa));col=mix(col,vec3(.95,.50,.52),cover(max(mth,(length((g+vec2(0,.22*k))/vec2(.13,.12))-1.0)*.12),fa));float tooth=max(abs(abs(l)-.09)-.035*clamp((g.y+.02)/(.12*k),0.0,1.0),-g.y-.02);col=mix(col,vec3(1.0),cover(max(tooth,mth),fa)*step(.4,k));}
    if(uP2.y>=0.0){vec2 g=vec2(l,uu-.52);float rr=length(g),ang=atan(g.x,g.y)/6.28318;float cell=floor(ang*8.0+.5),ca=cell/8.0*6.28318;vec2 cc=vec2(sin(ca),cos(ca))*.155;float on=fract(cell/8.0-uP2.y);vec3 sc=dot(uFur.rgb,vec3(.33))>.5?vec3(.1):vec3(1.0);col=mix(col,sc,cover(length(g-cc)-.036,fa)*mix(.15,1.0,on*on)*step(rr,.3));}
  }
  if((uP2.z>0.0||uP3.z==1.0||uP3.z==4.0)&&isHead&&vF.z>-.25){float reach=uP3.z==1.0?1.34:(uP3.z==4.0?1.36:(uP3.z==3.0?1.12:.97));vec2 c=uHeadC.xy+(vF.xy*reach-vU.xy*(reach>1.05?.24:.26))*uHeadC.w;vec2 g=(p-c)/uHeadC.w;vec3 nc=reach>1.05?vec3(.1,.07,.07):vec3(.93,.50,.55);float w2=(reach>1.05?.15:.085)*max(.55,abs(vF.z)),h2=reach>1.05?.11:.06;col=mix(col,nc,cover((length(g/vec2(w2,h2))-1.0)*h2,aa/uHeadC.w));}
  float inside=cover(D,aa),ow=uP1.y,rim=cover(D-ow,aa);float shadow=uP3.x*(.85*sm(9.0,-12.0,S)+.75*sm(8.0,-5.0,contact));float halo=.10*sm(ow+3.5,ow,D);
  vec4 c=vec4(0,0,0,max(shadow,halo));c=c*(1.0-rim)+vec4(uOutline.rgb,1.0)*rim;c=c*(1.0-inside)+vec4(col,1.0)*inside;return c;
}
// Match the source shader's 4-tap edge sampling. Tabby stripes and the seams
// between overlapping capsules are especially prone to looking chipped when
// rendered directly to a 1x browser canvas.
void main(){
  vec4 c=shade(gl_FragCoord.xy);
  vec3 e=fwidth(c.rgb);
  if(max(e.r,max(e.g,e.b))<.06){outColor=c;return;}
  outColor=(shade(gl_FragCoord.xy+vec2(-.125,-.375))+
            shade(gl_FragCoord.xy+vec2(.375,-.125))+
            shade(gl_FragCoord.xy+vec2(-.375,.125))+
            shade(gl_FragCoord.xy+vec2(.125,.375)))*.25;
}`;

  window.NativeCatShader = { vertex, fragment, primitiveStride: 5, maxPrimitives: 100 };
})();

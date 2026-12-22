import { COMMON } from '../../shaders/common';

export const KAIJU_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute float aMat; attribute float aGlow;
varying vec3 vB; varying vec3 vW; varying vec3 vN; varying float vMat; varying float vGlow; varying mat3 vR;
void main(){
  #include <beginnormal_vertex>
  #include <begin_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vB=position; vMat=aMat; vGlow=aGlow;
  vec4 w=modelMatrix*vec4(transformed,1.); vW=w.xyz; vN=mat3(modelMatrix)*objectNormal;
  #ifdef USE_SKINNING
  vR=mat3(modelMatrix)*mat3(skinMatrix);
  #else
  vR=mat3(modelMatrix);
  #endif
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

/** City light on the monster: strong coloured rims from both sides so the outline always reads. */
export const RIM = /* glsl */ `
vec3 cityRim(vec3 N, vec3 V){
  float f=pow(1.-max(0.,dot(N,V)),3.4);
  vec3 l=vec3(.05,.62,1.), r=vec3(1.,.12,.46);
  float up=.45+.55*smoothstep(-.6,.6,N.y);
  return (l*smoothstep(.05,-.75,N.x)+r*smoothstep(-.05,.75,N.x))*f*1.7*up + vec3(.35,.42,.6)*pow(max(0.,N.y),2.)*f*.7;
}`;

export const KAIJU_FRAG = /* glsl */ `
${COMMON}
${RIM}
uniform float uCharge; uniform float uRoar;
varying vec3 vB; varying vec3 vW; varying vec3 vN; varying float vMat; varying float vGlow; varying mat3 vR;
vec2 cells(vec3 p){ vec3 n=floor(p-.5), f=p-n; float a=9., b=9.;
  for(int k=0;k<2;k++)for(int j=0;j<2;j++)for(int i=0;i<2;i++){ vec3 g=vec3(i,j,k); vec3 o=hash33(n+g)*.8+.1; vec3 d=g+o-f; float e=dot(d,d); if(e<a){b=a;a=e;} else if(e<b) b=e; }
  return sqrt(vec2(a,b)); }
const vec3 BIG=vec3(.50,.42,.50);
float hide(vec3 p, out vec2 c, out vec2 c2){ c=cells(p*BIG*(1.+.45*smoothstep(51.,56.,p.y))); c2=cells(p*1.35+4.);
  return smoothstep(0.,.34,c.y-c.x)*.60+smoothstep(0.,.34,c2.y-c2.x)*.20; }
void main(){
  vec3 V=normalize(uCam-vW); vec3 N=normalize(vN); if(dot(N,V)<0.&&vMat>.5) N=-N;
  vec3 alb; vec3 emi=vec3(0.); float gloss;
  vec3 hot=vec3(1.,.20,.025), white=vec3(1.,.62,.22);
  float pulse=.82+.18*sin(uTime*2.1);
  float charge=uCharge*pulse;
  if(vMat<.5){
    vec2 c,c2,q,q2; float h=hide(vB,c,c2);
    float plateH=smoothstep(0.,.34,c.y-c.x), small=smoothstep(0.,.34,c2.y-c2.x);
    // relief from finite differences in bind space, so scales ride along with the skin
    const float e=.07; vec3 g=vec3(hide(vB+vec3(e,0.,0.),q,q2),hide(vB+vec3(0.,e,0.),q,q2),hide(vB+vec3(0.,0.,e),q,q2))-h;
    float detail=smoothstep(260.,60.,distance(uCam,vW));
    vec3 gw=vR*(g/e); gw-=N*dot(gw,N); N=normalize(N-gw*.62*detail);
    float n=noise3(vB*.33);
    alb=mix(vec3(.022,.024,.030),vec3(.070,.068,.070),n*.6+plateH*.4)*mix(.5,1.15,small);
    // lava shows in the seams between the big plates, brightest along the spine and chest
    float seam=1.-smoothstep(.0,.07,c.y-c.x);
    float zone=smoothstep(.50,.74,noise3(vB*.16+vec3(0.,uTime*.10,7.)))*(.35+.65*smoothstep(8.,24.,vB.y));
    zone=max(zone,smoothstep(5.,0.,abs(vB.x))*smoothstep(-3.,3.,vB.z)*.75);
    emi+=mix(hot,white,seam*seam*charge)*seam*zone*(.35+1.9*charge);
    gloss=.55;
  } else if(vMat<1.5){
    float g=vGlow; float ribs=.75+.25*sin(vB.y*2.4+vB.x*3.+vB.z*2.2);
    alb=vec3(.030,.026,.028)*ribs;
    float e=smoothstep(.42,1.05,g);
    emi+=mix(hot,white,e*(.25+.75*charge))*(e*e*(.55+4.2*charge)+.02+.10*charge)*ribs;
    gloss=.5;
  } else if(vMat<2.5){ alb=mix(vec3(.05,.045,.04),vec3(.30,.27,.22),vGlow); gloss=.8; }
  else if(vMat<3.5){ alb=vec3(0.); emi=vec3(1.,.46,.08)*(3.2+3.*uRoar); gloss=1.; }
  else { alb=vec3(.05,.01,.01); emi=mix(hot,white,.5)*(.15+3.4*uRoar); gloss=.3; }
  vec3 amb=haze(vec3(N.x,N.y*.4+.1,N.z))*2.2+vec3(.05,.065,.09)*max(0.,dot(N,normalize(vec3(.25,.75,.6))))*2.4;
  amb+=mix(vec3(.05,.34,.5),vec3(.6,.10,.32),smoothstep(-.6,.6,N.x))*exp(-max(0.,vW.y)*.05)*.6;
  vec3 pl=pointLights(vW,N);
  vec3 col=alb*(amb*1.7+pl*3.);
  // wet hide: tight highlights from the signs on either side and the sky
  vec3 L1=normalize(vec3(-.8,.35,-.35)), L2=normalize(vec3(.8,.35,-.35)), L3=normalize(vec3(.1,.9,.25));
  col+=gloss*( vec3(.05,.6,1.)*pow(max(0.,dot(N,normalize(L1+V))),42.)*.5
             + vec3(1.,.14,.5)*pow(max(0.,dot(N,normalize(L2+V))),42.)*.5
             + vec3(.55,.65,.9)*pow(max(0.,dot(N,normalize(L3+V))),70.)*.55 );
  col+=cityRim(N,V)*(vMat<.5?.95:.6);
  col+=pl*gloss*.12+emi;
  gl_FragColor=vec4(applyFog(col,vW),1.);
}`;

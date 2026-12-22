import {
  AdditiveBlending, BoxGeometry, BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3,
} from 'three';
import { COMMON, U } from '../shaders/common';

/**
 * Ring buffer of particles whose whole flight is a function of birth time, evaluated in the
 * vertex shader. Spawning writes a few floats; living particles cost no CPU.
 */
class Pool {
  readonly mesh: Mesh;
  private head = 0;
  private lo = 1e9; private hi = -1;
  private a: InstancedBufferAttribute; private b: InstancedBufferAttribute; private c: InstancedBufferAttribute;
  constructor(geo: BufferGeometry, readonly cap: number, vert: string, frag: string, opts: { additive?: boolean; transparent?: boolean; depthTest?: boolean }, order = 0) {
    const g = new InstancedBufferGeometry();
    g.index = geo.index;
    g.setAttribute('position', geo.getAttribute('position'));
    g.setAttribute('normal', geo.getAttribute('normal'));
    g.setAttribute('uv', geo.getAttribute('uv'));
    g.instanceCount = cap;
    const mk = (n: string) => { const at = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); at.setUsage(DynamicDrawUsage); g.setAttribute(n, at); return at; };
    this.a = mk('iA'); this.b = mk('iB'); this.c = mk('iC');
    (this.b.array as Float32Array).fill(-1e4);
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: U, vertexShader: `${COMMON}\nattribute vec4 iA; attribute vec4 iB; attribute vec4 iC;\n${vert}`, fragmentShader: `${COMMON}\n${frag}`,
      transparent: opts.transparent ?? false, depthWrite: !opts.transparent, blending: opts.additive ? AdditiveBlending : NormalBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }
  /** iA = position + size, iB = birth, life, seed, kind, iC = velocity + extra */
  add(p: Vector3, size: number, life: number, vx: number, vy: number, vz: number, extra = 0, kind = 0, delay = 0) {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.a.setXYZW(i, p.x, p.y, p.z, size);
    this.b.setXYZW(i, U.uTime.value + delay, life, Math.random(), kind);
    this.c.setXYZW(i, vx, vy, vz, extra);
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }
  flush() {
    if (this.hi < 0) return;
    for (const at of [this.a, this.b, this.c]) { at.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); at.needsUpdate = true; }
    this.lo = 1e9; this.hi = -1;
  }
  clear() {
    (this.b.array as Float32Array).fill(-1e4);
    this.b.clearUpdateRanges();
    this.b.needsUpdate = true;
    this.lo = 1e9; this.hi = -1;
  }
}

const RUBBLE_V = /* glsl */ `
varying vec3 vW; varying float vHot; varying float vS;
void main(){
  float t=uTime-iB.x; vS=iB.z;
  if(t<0.||t>iB.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float g=30.; float y0=max(iA.y,.3);
  float land=(iC.y+sqrt(iC.y*iC.y+2.*g*(y0-.2)))/g;
  float tt=min(t,land);
  vec3 c=iA.xyz+iC.xyz*tt; c.y=y0+iC.y*tt-.5*g*tt*tt;
  c.xz+=iC.xz*.10*(1.-exp(-max(0.,t-land)*5.));
  float an=(iB.z*9.+3.)*tt; vec3 ax=normalize(hash33(vec3(iB.z*91.,iB.z*37.,1.))-.5);
  vec3 p=position*iA.w*(.6+hash33(vec3(iB.z*13.,2.,3.))*vec3(1.3,.7,1.));
  p=p*cos(an)+cross(ax,p)*sin(an)+ax*dot(ax,p)*(1.-cos(an));
  p*=smoothstep(iB.y,iB.y-.6,t);
  vHot=iC.w*exp(-t*1.5);
  vW=c+p;
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);
}`;
const RUBBLE_F = /* glsl */ `
varying vec3 vW; varying float vHot; varying float vS;
void main(){
  vec3 N=normalize(cross(dFdx(vW),dFdy(vW)));
  vec3 alb=mix(vec3(.05,.048,.05),vec3(.15,.14,.135),vS);
  vec3 col=alb*(haze(N)*4.+pointLights(vW,N)*3.5+vec3(.5,.18,.35)*exp(-vW.y*.06)*.35);
  col+=vec3(1.,.28,.05)*vHot*3.;
  gl_FragColor=vec4(applyFog(col,vW),1.);
}`;

const SPARK_V = /* glsl */ `
varying float vA; varying float vX; varying float vK;
void main(){
  float t=uTime-iB.x; vK=iB.w;
  if(t<0.||t>iB.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float dr=1.4; float e=(1.-exp(-dr*t))/dr;
  vec3 c=iA.xyz+iC.xyz*e-vec3(0.,.5*iC.w*t*t,0.);
  vec3 v=iC.xyz*exp(-dr*t)-vec3(0.,iC.w*t,0.);
  if(c.y<.15){ c.y=.15; v.y=abs(v.y)*.3; }
  vec3 dir=normalize(v+1e-4), side=normalize(cross(dir,uCam-c));
  float len=clamp(length(v)*.045,.25,3.4);
  vec3 p=c+dir*position.y*len+side*position.x*iA.w;
  vA=pow(1.-t/iB.y,1.4)*(.6+.4*hash11(iB.z*50.+floor(t*30.)));
  vX=uv.x-.5;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const SPARK_F = /* glsl */ `
varying float vA; varying float vX; varying float vK;
void main(){
  vec3 c = vK<.5 ? mix(vec3(1.,.22,.03),vec3(1.,.72,.32),vA) : vK<1.5 ? vec3(.35,.75,1.) : vec3(1.,.35,.08);
  gl_FragColor=vec4(c*vA*7.*smoothstep(.5,.0,abs(vX)),1.);
}`;

const DUST_V = /* glsl */ `
varying vec2 vUv2; varying float vA; varying vec3 vC2; varying float vSd; varying vec3 vCol;
void main(){
  float t=uTime-iB.x; vSd=iB.z;
  if(t<0.||t>iB.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float k=t/iB.y, dr=1.9;
  vec3 c=iA.xyz+iC.xyz*(1.-exp(-dr*t))/dr; c.y=max(c.y,iA.w*.25);
  c.y+=t*iC.w;
  float s=iA.w*(.75+2.5*(1.-exp(-2.2*k)));
  float an=iB.z*6.28+(iB.z-.5)*t*.7;
  vec2 q=mat2(cos(an),-sin(an),sin(an),cos(an))*position.xy;
  vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 p=c+(r*q.x+u*q.y)*s;
  vUv2=position.xy*2.; vC2=c;
  float near=smoothstep(6.,30.,distance(c,uCam));
  vA=smoothstep(0.,.05,k)*pow(1.-k,1.5)*near*(iB.w>.5?.5:.95);
  vec3 up=vec3(0.,1.,0.);
  vec3 amb=haze(normalize(vec3(c.x*.02,.05,-.6)))*2.2;
  vCol=vec3(.62,.57,.56)*(vec3(.035,.032,.034)+amb*1.25+vec3(.34,.10,.20)*exp(-c.y*.05)*.6+pointLights(c,up)*.30);
  vCol=mix(vCol,vec3(dot(vCol,vec3(.4,.45,.15))),.52);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const DUST_F = /* glsl */ `
varying vec2 vUv2; varying float vA; varying vec3 vC2; varying float vSd; varying vec3 vCol;
void main(){
  float d=length(vUv2); if(d>1.) discard;
  float n=fbm2(vUv2*1.7+vSd*40.)*1.25;
  float a=smoothstep(1.,.15,d+(.5-n)*.75)*vA;
  if(a<.004) discard;
  float lit=.72+.55*(n-.5)*2.+vUv2.y*.22;
  gl_FragColor=vec4(applyFog(vCol*lit,vC2),a*.78);
}`;

const RING_V = /* glsl */ `
varying vec2 vP; varying float vT; varying float vK; varying vec3 vW;
void main(){
  float t=uTime-iB.x; vT=t/iB.y; vK=iB.w;
  if(t<0.||t>iB.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vP=position.xy*2.;
  vec3 p;
  if(iC.w<.5) p=vec3(position.x,0.,-position.y)*iA.w*2.;
  else { vec3 n=normalize(iC.xyz); vec3 a=normalize(cross(n,vec3(.01,1.,.02))), b=cross(a,n); p=(a*position.x+b*position.y)*iA.w*2.; }
  vW=iA.xyz+p;
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);
}`;
const RING_F = /* glsl */ `
varying vec2 vP; varying float vT; varying float vK; varying vec3 vW;
void main(){
  float r=length(vP); float R=1.-pow(1.-vT,2.6);
  float w=mix(.16,.03,vT);
  float ring=smoothstep(w,0.,abs(r-R*.95))*step(r,1.);
  float inner=0.;
  float a=(ring*(.7+.3*noise2(vec2(atan(vP.y,vP.x)*9.,r*4.)))+inner)*pow(1.-vT,1.7);
  vec3 c = vK<.5 ? vec3(1.,.50,.22) : vK<1.5 ? vec3(.40,.80,1.) : vec3(1.,.32,.12);
  gl_FragColor=vec4(c*a*1.7,1.);
}`;

const CRACK_V = /* glsl */ `
varying vec2 vP; varying float vT; varying float vSd; varying vec3 vW; varying float vR;
void main(){
  float t=uTime-iB.x; vT=t; vSd=iB.z; vR=iA.w;
  if(t<0.||t>iB.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vP=position.xy*2.;
  vW=vec3(iA.x+position.x*iA.w*2.,.09,iA.z-position.y*iA.w*2.);
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);
}`;
const CRACK_F = /* glsl */ `
varying vec2 vP; varying float vT; varying float vSd; varying vec3 vW; varying float vR;
float cell(vec2 p, out float id){
  vec2 n=floor(p), f=fract(p); float a=8., b=8.; id=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 o=hash22(n+g+vSd*77.); float d=length(g+o-f); if(d<a){b=a;a=d;id=hash21(n+g);} else if(d<b) b=d; }
  return b-a;
}
void main(){
  float r=length(vP); if(r>1.) discard;
  float grow=smoothstep(0.,1.,vT*7.); if(r>grow) discard;
  vec2 dir=vP/(r+1e-3); float an=atan(vP.y,vP.x);
  // slabs get smaller towards the point of impact, with long radial fractures running out of it
  float id, id2;
  vec2 q=vec2(an*2.6, log(r+.06)*2.6);
  float e=cell(vec2(vP*vR*.16)+(noise2(vP*7.)-.5)*.5,id);
  float rad=cell(vec2(an*2.1+noise2(vP*5.+vSd*9.)*.5, r*1.3+vSd*5.),id2);
  float w=mix(.10,.012,smoothstep(0.,.9,r));
  float crack=max(smoothstep(w,w*.25,e)*smoothstep(.95,.35,r+(id-.5)*.5), smoothstep(w*.9,w*.2,rad)*smoothstep(1.,.7,r)*smoothstep(.05,.2,r));
  float pit=smoothstep(.24,.0,r);
  float hot=exp(-vT*.65);
  vec3 col=mix(vec3(.05,.045,.048)*(.5+id), vec3(.004), crack);
  col*=haze(vec3(0.,.3,-.5))*7.;
  col+=vec3(1.,.25,.04)*crack*hot*4.5*smoothstep(1.,.1,r);
  col+=vec3(1.,.4,.1)*pit*hot*.5;
  float a=clamp(crack*1.2+pit*.7+smoothstep(.62,.1,r+(id-.5)*.35)*.55,0.,1.);
  gl_FragColor=vec4(applyFog(col,vW),a*smoothstep(1.,.8,r));
}`;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Fx {
  readonly group = new Group();
  private rubble: Pool; private sparks: Pool; private dust: Pool; private rings: Pool; private cracks: Pool;
  private light = 0;
  private lights = [0, 1, 2, 3].map(() => ({ k: 0, decay: 5, r: 1, g: 0.5, b: 0.2 }));
  private dustBudget = 0;

  constructor() {
    const quad = new PlaneGeometry(1, 1);
    this.cracks = new Pool(quad, 24, CRACK_V, CRACK_F, { transparent: true }, 1);
    this.rubble = new Pool(new BoxGeometry(1, 1, 1), 3200, RUBBLE_V, RUBBLE_F, {});
    this.dust = new Pool(quad, 1100, DUST_V, DUST_F, { transparent: true }, 4);
    this.rings = new Pool(quad, 24, RING_V, RING_F, { transparent: true, additive: true }, 5);
    this.sparks = new Pool(quad, 2400, SPARK_V, SPARK_F, { transparent: true, additive: true }, 6);
    for (const p of [this.cracks, this.rubble, this.dust, this.rings, this.sparks]) this.group.add(p.mesh);
  }

  reset() { for (const p of [this.cracks, this.rubble, this.dust, this.rings, this.sparks]) p.clear(); for (const l of this.lights) l.k = 0; }

  flash(p: Vector3, radius: number, k: number, r: number, g: number, b: number, decay = 6) {
    const i = (this.light = (this.light + 1) % 4);
    U.uLights.value[i].set(p.x, p.y, p.z, radius);
    Object.assign(this.lights[i], { k, r, g, b, decay });
  }

  punch(p: Vector3, dir: Vector3, strength: number) {
    this.flash(p, 15, 3.4 * strength, 1, 0.52, 0.2, 5);
    this.rings.add(p, 26 * strength, 0.5, -dir.x, 0.12, -dir.z, 1, 0);
    for (let i = 0; i < 150 * strength; i++) {
      const s = rnd(12, 62);
      this.sparks.add(p, rnd(0.1, 0.26), rnd(0.4, 1.3), (-dir.x * 0.35 + rnd(-0.8, 0.8)) * s, rnd(-0.25, 0.95) * s, (-dir.z * 0.35 + rnd(-0.8, 0.8)) * s, 26);
    }
    for (let i = 0; i < 90 * strength; i++)
      this.rubble.add(p, rnd(0.3, 1.5), rnd(3, 8), dir.x * 12 + rnd(-26, 26), rnd(-6, 30), dir.z * 12 + rnd(-26, 26), Math.random() < 0.25 ? 1 : 0);
    for (let i = 0; i < 26; i++)
      this.dust.add(p, rnd(7, 15), rnd(2.2, 5), dir.x * 10 + rnd(-22, 22), rnd(-10, 16), dir.z * 10 + rnd(-22, 22), rnd(-1, 1.5));
  }

  /** An arm grinding through a facade: smaller and denser than a punch, and it repeats. */
  scrape(p: Vector3, dir: Vector3) {
    for (let i = 0; i < 26; i++) { const s = rnd(10, 40); this.sparks.add(p, rnd(0.1, 0.22), rnd(0.3, 0.9), (-dir.x * 0.4 + rnd(-0.7, 0.7)) * s, rnd(-0.2, 0.9) * s, (0.3 + rnd(-0.7, 0.7)) * s, 28); }
    for (let i = 0; i < 16; i++) this.rubble.add(p, rnd(0.3, 1.3), rnd(3, 7), -dir.x * 8 + rnd(-16, 16), rnd(-4, 18), rnd(-14, 18), Math.random() < 0.2 ? 0.9 : 0);
    for (let i = 0; i < 4; i++) this.dust.add(p, rnd(5, 10), rnd(1.6, 3.4), -dir.x * 8 + rnd(-10, 10), rnd(-5, 9), rnd(-10, 14), rnd(-1, 1));
  }

  stomp(p: Vector3, strength: number) {
    const q = new Vector3(p.x, 0.35, p.z);
    this.flash(new Vector3(p.x, 5, p.z), 17, 2.6 * strength, 1, 0.42, 0.16, 4);
    this.cracks.add(q, 25 * strength, 90, 0, 0, 0);
    this.rings.add(q, 62 * strength, 0.8, 0, 1, 0, 0, 0);
    this.rings.add(q, 36 * strength, 0.5, 0, 1, 0, 0, 1);
    for (let i = 0; i < 150; i++) {
      const a = Math.random() * 6.283, r = rnd(3, 16), s = rnd(4, 20);
      this.rubble.add(new Vector3(p.x + Math.cos(a) * r, 0.4, p.z + Math.sin(a) * r), rnd(0.35, 2.1), rnd(3, 9), Math.cos(a) * s, rnd(9, 34) * (1 - r / 24), Math.sin(a) * s, Math.random() < 0.15 ? 0.8 : 0);
    }
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * 6.283 + rnd(-0.1, 0.1), s = rnd(44, 82) * strength;
      this.dust.add(new Vector3(p.x + Math.cos(a) * 5, 1.5, p.z + Math.sin(a) * 5), rnd(5, 9), rnd(1.2, 2.4), Math.cos(a) * s, rnd(0, 5), Math.sin(a) * s, rnd(0.5, 2));
    }
    for (let i = 0; i < 90; i++) { const a = Math.random() * 6.283, s = rnd(10, 50); this.sparks.add(q, rnd(0.1, 0.22), rnd(0.4, 1.1), Math.cos(a) * s, rnd(8, 40), Math.sin(a) * s, 30); }
  }

  footfall(p: Vector3) {
    const q = new Vector3(p.x, 0.35, p.z);
    this.rings.add(q, 20, 0.45, 0, 1, 0, 0, 1);
    for (let i = 0; i < 14; i++) { const a = Math.random() * 6.283, s = rnd(14, 34); this.dust.add(q, rnd(3, 6), rnd(0.8, 1.6), Math.cos(a) * s, rnd(0, 3), Math.sin(a) * s, 0.6); }
  }

  impact(p: Vector3, energy: number, shatter: boolean) {
    const k = Math.min(1, energy / 40);
    if (this.dustBudget < 26) { this.dustBudget++; this.dust.add(p, rnd(6, 11) * (0.6 + k * 0.7), rnd(2.4, 5.5), rnd(-11, 11), rnd(1, 9), rnd(-11, 11), rnd(0.4, 2)); }
    const n = shatter ? 14 : 3;
    for (let i = 0; i < n; i++) this.rubble.add(p, rnd(0.4, shatter ? 2.4 : 1.1), rnd(4, 10), rnd(-14, 14), rnd(4, 20) * (0.4 + k), rnd(-14, 14));
    if (Math.random() < 0.35) for (let i = 0; i < 7; i++) this.sparks.add(p, rnd(0.08, 0.2), rnd(0.3, 0.8), rnd(-24, 24), rnd(4, 26), rnd(-24, 24), 30, Math.random() < 0.3 ? 1 : 0);
  }

  collapse(p: Vector3) {
    for (let i = 0; i < 60; i++) this.dust.add(new Vector3(p.x + rnd(-13, 13), p.y + rnd(-3, 5), p.z + rnd(-13, 13)), rnd(8, 15), rnd(2.6, 6), rnd(-20, 20), rnd(-8, 4), rnd(-20, 20), rnd(-0.6, 0.6), 0, Math.random() * 0.5);
    for (let i = 0; i < 80; i++) this.sparks.add(new Vector3(p.x + rnd(-12, 12), p.y, p.z + rnd(-12, 12)), rnd(0.1, 0.24), rnd(0.4, 1.4), rnd(-24, 24), rnd(-6, 24), rnd(-24, 24), 28, Math.random() < 0.4 ? 1 : 0, Math.random() * 0.6);
  }

  roar(p: Vector3, dir: Vector3) {
    for (let i = 0; i < 4; i++) this.rings.add(new Vector3(p.x + dir.x * i * 7, p.y + dir.y * i * 7, p.z + dir.z * i * 7), 24 + i * 15, 0.75 + i * 0.1, dir.x, dir.y, dir.z, 1, 2, i * 0.13);
    this.flash(p, 13, 2.4, 1, 0.34, 0.1, 1.5);
  }
  breath(p: Vector3, dir: Vector3) {
    for (let i = 0; i < 5; i++) this.sparks.add(p, rnd(0.1, 0.3), rnd(0.5, 1.5), dir.x * rnd(20, 60) + rnd(-9, 9), dir.y * rnd(20, 60) + rnd(-4, 12), dir.z * rnd(20, 60) + rnd(-9, 9), 4, 2);
    if (Math.random() < 0.5) this.dust.add(p, 4, 1.1, dir.x * 46 + rnd(-6, 6), dir.y * 46 + rnd(-4, 6), dir.z * 46 + rnd(-6, 6), 2, 1);
  }
  toppleDust(p: Vector3) { this.dust.add(p, rnd(8, 14), rnd(2, 4), rnd(-24, 24), rnd(-4, 8), rnd(-24, 24), 0.8); }

  update(dt: number) {
    this.dustBudget = Math.max(0, this.dustBudget - dt * 160);
    this.lights.forEach((l, i) => { l.k *= Math.exp(-l.decay * dt); U.uLightCol.value[i].setRGB(l.r * l.k, l.g * l.k, l.b * l.k); });
    for (const p of [this.cracks, this.rubble, this.dust, this.rings, this.sparks]) p.flush();
  }
}

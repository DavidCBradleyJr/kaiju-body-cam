import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial,
  SphereGeometry, Vector3, type IUniform, type Object3D, type PerspectiveCamera,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { COMMON, U } from '../shaders/common';
import { FACADE_X, ROW_PITCH, CITY_START } from './city';

/** Things on this layer are left out of the street reflection. */
export const NO_REFLECT = 1;

// ---------------------------------------------------------------- wet street

const GROUND_SHADER = {
  name: 'WetStreet',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } } as Record<string, IUniform>,
  vertexShader: /* glsl */ `
uniform mat4 textureMatrix; varying vec4 vR; varying vec3 vW;
void main(){ vR=textureMatrix*vec4(position,1.); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D tDiffuse; varying vec4 vR; varying vec3 vW;
vec2 ripple(vec2 p, float s){
  vec2 q=p*s, id=floor(q), f=fract(q)-.5; vec2 r=vec2(0.);
  float h=hash21(id), t=fract(uTime*(1.1+h*.7)+h*9.); vec2 c=(hash22(id+floor(uTime*(1.1+h*.7)+h*9.))-.5)*.55;
  vec2 d=f-c; float l=length(d); float w=sin((l-t*.42)*60.)*smoothstep(.06,.0,abs(l-t*.42))*(1.-t);
  return d/(l+.001)*w;
}
void main(){
  vec2 p=vW.xz; float dist=distance(uCam,vW);
  float ax=abs(p.x); float curb=${(FACADE_X - 6).toFixed(1)};
  float walk=smoothstep(curb-.15,curb+.15,ax);
  float zr=mod(${CITY_START.toFixed(1)}-p.y,${ROW_PITCH.toFixed(1)});           // distance through the block
  float cross_=1.-smoothstep(5.2,5.6,min(zr,${ROW_PITCH.toFixed(1)}-zr));
  walk*=1.-cross_;
  float n=fbm2(p*.06), fine=noise2(p*2.7), grit=noise2(p*9.);
  float puddle=smoothstep(.44,.60,n+fbm2(p*.21+7.)*.22)*(1.-walk*.5);
  vec3 alb=mix(vec3(.017,.018,.021),vec3(.040,.038,.042),walk)*(.65+.5*fine+.35*grit);
  if(walk>.5){ vec2 t=abs(fract(p/2.2)-.5); alb*=mix(.55,1.,smoothstep(.0,.06,.5-max(t.x,t.y))); }
  // lane paint, worn
  float wear=smoothstep(.25,.6,noise2(p*1.6)+.25);
  float aa=fwidth(p.x)+.05;
  float paint=0.;
  paint+=smoothstep(.28+aa,.28,abs(ax-.55))*(1.-cross_);
  paint+=smoothstep(.22+aa,.22,abs(ax-8.2))*step(.5,fract(p.y/9.))*(1.-cross_);
  float zebra=smoothstep(6.2,6.4,min(zr,${ROW_PITCH.toFixed(1)}-zr))*smoothstep(10.2,10.,min(zr,${ROW_PITCH.toFixed(1)}-zr));
  paint+=zebra*step(.5,fract(p.x/2.4))*(1.-smoothstep(curb-1.,curb-.8,ax));
  alb+=clamp(paint,0.,1.)*wear*vec3(.16,.15,.13);

  vec2 rip=vec2(0.);
  if(dist<150.){ rip=(ripple(p,.55)+ripple(p+3.7,.8)+ripple(p-8.1,1.3))*smoothstep(150.,30.,dist); }
  float rough=mix(.95,.16,puddle)*mix(1.,.8,walk);
  vec2 wob=(vec2(noise2(p*1.1+uTime*.35),noise2(p*1.1-uTime*.3+9.))-.5)*mix(.006,.0035,puddle) + (vec2(fine,grit)-.5)*.016*rough + rip*.022*mix(.35,1.,puddle);
  vec2 uv=vR.xy/vR.w+wob;
  // rough wet asphalt smears reflections towards the viewer
  vec3 refl=vec3(0.); float sum=0.; float jit=hash21(gl_FragCoord.xy+fract(uTime)*61.);
  for(int i=0;i<8;i++){ float k=(float(i)+jit)/8.; float w=1.-k*.72;
    vec2 o=vec2((hash11(float(i)*3.1+jit)-.5)*.010, -k*k*.17)*rough;
    refl+=min(texture2D(tDiffuse,uv+o).rgb,vec3(5.))*w; sum+=w; }
  refl/=sum;
  vec3 V=normalize(uCam-vW); float fr=.05+.95*pow(1.-max(V.y,0.),4.);
  float mirror=mix(.30,.92,puddle)*mix(.42,1.,fr);
  vec3 N=normalize(vec3(rip.x,1.,rip.y));
  float side=smoothstep(4.,${FACADE_X.toFixed(1)},ax);
  float shop=.35+.65*noise2(vec2(p.y*.17,sign(p.x)*4.));
  vec3 spill=mix(vec3(.05,.42,.62),vec3(.80,.14,.42),step(.45,noise2(vec2(p.y*.045+3.,sign(p.x)*9.))))*side*side*shop;
  vec3 col=alb*(haze(vec3(0.,.35,-.6))*3.4+spill*2.1+pointLights(vW,N)*4.5);
  col=col*(1.-.45*puddle)+refl*mirror*vec3(.92,.96,1.05);
  gl_FragColor=vec4(applyFog(col,vW),1.);
}`,
};

export function makeGround(w: number, h: number): Reflector {
  const geo = new PlaneGeometry(900, 1500);
  const g = new Reflector(geo, { shader: GROUND_SHADER, textureWidth: w, textureHeight: h, multisample: 0, clipBias: 0.02 });
  const m = g.material as ShaderMaterial;
  Object.assign(m.uniforms, U); // the constructor clones uniforms; swap the shared ones back in
  g.rotation.x = -Math.PI / 2;
  g.position.z = -480;
  return g;
}

// ---------------------------------------------------------------- sky

export function makeSky(): Mesh {
  const m = new Mesh(new SphereGeometry(1800, 32, 20), new ShaderMaterial({
    uniforms: U, side: BackSide, depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position.z=gl_Position.w*.99999; }`,
    fragmentShader: /* glsl */ `${COMMON}
varying vec3 vD;
void main(){
  vec3 d=normalize(vD); vec3 col=haze(d);
  if(d.y>.01){ vec2 q=d.xz/(d.y+.16); float t=uTime*.012;
    float c=fbm2(q*.9+t)+.5*fbm2(q*2.6-t*1.7)-.42; c=smoothstep(.12,.72,c);
    vec3 under=mix(vec3(.02,.10,.15),vec3(.19,.035,.12),smoothstep(-.8,.8,d.x))*(.25+1.1*exp(-d.y*3.2));
    col=mix(col,under,c*.75*smoothstep(.01,.12,d.y));
    col+=uFlash*vec3(.55,.65,1.)*c*fbm2(q*1.4+3.)*1.6; }
  gl_FragColor=vec4(col,1.);
}`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

// ---------------------------------------------------------------- rain

export function makeRain(count = 9000): Mesh {
  const g = new InstancedBufferGeometry();
  const q = new PlaneGeometry(1, 1);
  g.index = q.index;
  g.setAttribute('position', q.getAttribute('position'));
  const s = new Float32Array(count * 4);
  for (let i = 0; i < s.length; i++) s[i] = Math.random();
  g.setAttribute('iS', new InstancedBufferAttribute(s, 4));
  g.instanceCount = count;
  const m = new Mesh(g, new ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `${COMMON}
attribute vec4 iS; varying float vA; varying vec2 vQ; varying vec3 vC;
void main(){
  vec3 box=vec3(130.,90.,130.); float v=78.+iS.w*40.;
  vec3 c=vec3(iS.x,iS.y,iS.z)*box; c.y-=uTime*v; c.x+=uTime*7.;
  c=mod(c-uCam,box)-box*.5+uCam;
  vec3 dir=normalize(vec3(7.,-v,0.)); vec3 side=normalize(cross(dir,uCam-c));
  float d=distance(c,uCam);
  float len=2.6+iS.w*2.2;
  vec3 p=c+dir*position.y*len+side*position.x*(.022+d*.00065);
  vA=smoothstep(3.,14.,d)*smoothstep(66.,30.,d)*step(0.,c.y)*(.35+.65*iS.w); vQ=position.xy;
  vC=haze(normalize(c-uCam))*1.6+vec3(.05,.06,.075)+pointLights(c,vec3(0.,1.,0.))*.35;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
    fragmentShader: /* glsl */ `varying float vA; varying vec2 vQ; varying vec3 vC;
void main(){ float a=vA*smoothstep(.5,.1,abs(vQ.x))*smoothstep(.5,.0,abs(vQ.y)); gl_FragColor=vec4(vC*a*1.15,1.); }`,
  }));
  m.frustumCulled = false;
  m.layers.set(NO_REFLECT);
  m.renderOrder = 8;
  return m;
}

// ---------------------------------------------------------------- beams and helicopters

function beamMaterial(color: Color, k: number) {
  return new ShaderMaterial({
    uniforms: { ...U, uC: { value: color }, uK: { value: k } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `varying vec3 vW; varying vec3 vN; varying float vT; void main(){ vT=uv.y; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `${COMMON}
uniform vec3 uC; uniform float uK; varying vec3 vW; varying vec3 vN; varying float vT;
void main(){ float e=pow(abs(dot(normalize(vN),normalize(uCam-vW))),2.4); float n=.6+.6*fbm2(vW.xy*.035+uTime*.12);
  float dist=distance(uCam,vW);
  gl_FragColor=vec4(uC*uK*e*pow(vT,1.7)*n*exp(-dist*.0016)*smoothstep(4.,40.,dist),1.); }`,
  });
}
/** Unit cone: apex at the origin, opening along +Y. uv.y is 1 at the lamp. */
function beamGeo(r: number, len: number) {
  const g = new ConeGeometry(r, len, 40, 1, true);
  g.translate(0, -len / 2, 0);
  g.rotateX(Math.PI);
  return g;
}

const UP = new Vector3(0, 1, 0);

export class SkyTraffic {
  readonly group = new Group();
  private beams: { m: Mesh; ph: number; sp: number }[] = [];
  private helis: { g: Group; rotor: Object3D; tail: Object3D; beam: Mesh; red: Mesh; white: Mesh; r: number; h: number; ph: number; sp: number }[] = [];
  private v = new Vector3(); private q = new Quaternion();
  constructor() {
    const spots: [number, number, number][] = [[-150, -190, 0.34], [165, -260, 0.3], [-90, -420, 0.36], [110, -520, 0.33], [-230, -520, 0.28]];
    spots.forEach(([x, z, k], i) => {
      const m = new Mesh(beamGeo(20, 420), beamMaterial(new Color(i % 2 ? 0xffc9e6 : 0xbfe6ff), k));
      m.position.set(x, 30, z);
      m.frustumCulled = false;
      m.renderOrder = 3;
      this.beams.push({ m, ph: i * 1.9, sp: 0.16 + i * 0.03 });
      this.group.add(m);
    });
    const dark = new MeshBasicMaterial({ color: 0x07080b });
    const blur = new MeshBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0.12, depthWrite: false, side: DoubleSide });
    const orbits = [[74, 70, 0.4, 0.17], [98, 88, 2.7, -0.13], [128, 104, 4.4, 0.1]];
    for (const [r, h, ph, sp] of orbits) {
      const g = new Group();
      const add = (geo: BufferGeometry, mat: MeshBasicMaterial, x: number, y: number, z: number) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
      const body = new SphereGeometry(1, 14, 10); body.scale(1.05, 1.1, 2.3);
      add(body, dark, 0, 0, 0);
      add(new BoxGeometry(0.4, 0.5, 5), dark, 0, 0.35, 4);
      add(new BoxGeometry(0.16, 1.7, 0.9), dark, 0, 1, 6.3);
      add(new BoxGeometry(0.12, 0.12, 3.6), dark, 0.8, -1.35, 0);
      add(new BoxGeometry(0.12, 0.12, 3.6), dark, -0.8, -1.35, 0);
      add(new BoxGeometry(1.5, 0.5, 0.2), new MeshBasicMaterial({ color: new Color(0.12, 0.5, 0.62) }), 0, 0.45, -2);
      const rotor = new Group();
      rotor.add(new Mesh(new CylinderGeometry(5, 5, 0.02, 28), blur), new Mesh(new BoxGeometry(10, 0.06, 0.34), dark));
      rotor.position.y = 1.5; g.add(rotor);
      const tail = new Mesh(new BoxGeometry(0.06, 1.9, 0.18), dark); tail.position.set(0.25, 1.5, 6.4); g.add(tail);
      const red = add(new SphereGeometry(0.3, 8, 6), new MeshBasicMaterial({ color: new Color(9, 0.4, 0.3) }), 0, -1, 1);
      const white = add(new SphereGeometry(0.26, 8, 6), new MeshBasicMaterial({ color: new Color(7, 8, 9) }), 0, 2, 6.6);
      g.scale.setScalar(1.25);
      const beam = new Mesh(beamGeo(7.5, 90), beamMaterial(new Color(0xe6f3ff), 0.62));
      beam.frustumCulled = false; beam.renderOrder = 3;
      this.group.add(g, beam);
      this.helis.push({ g, rotor, tail, beam, red, white, r, h, ph, sp });
    }
  }
  update(t: number, target: Vector3) {
    for (const b of this.beams) {
      this.v.set(Math.sin(t * b.sp + b.ph) * 0.55, 1, Math.cos(t * b.sp * 0.8 + b.ph * 2) * 0.3).normalize();
      b.m.quaternion.setFromUnitVectors(UP, this.v);
    }
    this.helis.forEach((h, i) => {
      // They hold a loose arc ahead of the monster so they stay in shot.
      const a = -Math.PI / 2 + Math.sin(t * h.sp + h.ph) * 1.15;
      const x = target.x + Math.cos(a) * h.r, z = target.z + Math.sin(a) * h.r;
      const y = h.h + Math.sin(t * 0.6 + i * 2) * 3;
      const vx = Math.cos(t * h.sp + h.ph) * h.sp;
      h.g.position.set(x, y, z);
      h.g.rotation.set(0.1, Math.atan2(x - target.x, z - target.z), -vx * 1.6);
      h.rotor.rotation.y = t * 34; h.tail.rotation.x = t * 50;
      h.red.visible = (t * 1.3 + i * 0.3) % 1 < 0.35;
      h.white.visible = (t * 1.1 + i * 0.4) % 1 < 0.08;
      h.beam.position.set(x, y - 1.4, z);
      this.v.set(target.x + Math.sin(t * 0.7 + i * 2) * 7, 34 + Math.sin(t * 0.9 + i) * 12, target.z).sub(h.beam.position).normalize();
      h.beam.quaternion.copy(this.q.setFromUnitVectors(UP, this.v));
    });
  }
}

// ---------------------------------------------------------------- cars

const CARS = 110;
export class Cars {
  readonly mesh: InstancedMesh;
  private c: { x: number; y: number; z: number; v: number; dir: number; fly: boolean; vx: number; vy: number; vz: number; rx: number; rz: number; ry: number; wx: number; wz: number; dead: number }[] = [];
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private s = new Vector3(1, 1, 1);
  private ex = new Vector3(1, 0, 0); private ez = new Vector3(0, 0, 1); private q2 = new Quaternion();
  constructor() {
    const g = new BoxGeometry(2.1, 1.5, 4.8, 1, 2, 1);
    const pos = g.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.5) { pos.setX(i, pos.getX(i) * 0.78); pos.setZ(i, pos.getZ(i) * 0.5); }
    g.translate(0, 0.95, 0);
    const seed = new Float32Array(CARS);
    for (let i = 0; i < CARS; i++) seed[i] = Math.random();
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 1));
    this.mesh = new InstancedMesh(g, new ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `attribute float aSeed; varying vec3 vL; varying vec3 vN; varying vec3 vW; varying float vS;
void main(){ vL=position; vN=normal; vS=aSeed; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `${COMMON}
varying vec3 vL; varying vec3 vN; varying vec3 vW; varying float vS;
void main(){ vec3 N=normalize(cross(dFdx(vW),dFdy(vW))); vec3 V=normalize(uCam-vW);
  vec3 alb=vS<.3?vec3(.25,.18,.02):vS<.55?vec3(.03):vS<.8?vec3(.16):vec3(.13,.015,.02);
  if(vL.y>1.) alb=vec3(.01);
  vec3 col=alb*(haze(N)*3.+pointLights(vW,N)*3.+vec3(.3,.12,.2))+haze(reflect(-V,N))*(.15+.8*pow(1.-max(0.,dot(N,V)),4.));
  float lamp=step(.55,abs(vL.x))*step(abs(vL.y-.85),.26);
  if(abs(vL.z)>2.3&&vL.y<1.2) col+= vL.z<0. ? lamp*vec3(7.,6.6,5.6) : lamp*vec3(6.,.25,.12)+step(abs(vL.y-.95),.07)*vec3(1.6,.05,.03);
  if(vS<.3&&vL.y>1.65) col+=vec3(1.6,1.1,.3);
  gl_FragColor=vec4(applyFog(col,vW),1.); }`,
    }), CARS);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < CARS; i++) this.c.push({ x: 0, y: 0, z: 0, v: 0, dir: -1, fly: false, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, ry: 0, wx: 0, wz: 0, dead: 0 });
    this.reset(0);
  }
  reset(kz: number) { this.c.forEach((c, i) => this.place(c, i, kz, kz + 40 - Math.random() * 430)); }
  private place(c: Cars['c'][number], i: number, _kz: number, z: number) {
    const lane = [4.4, 11.6, 14.6][i % 3];
    const right = i % 2 === 0;
    Object.assign(c, { x: (right ? 1 : -1) * lane, y: 0, z, dir: -1, v: lane > 14 ? 0 : 22 + Math.random() * 20, fly: false, rx: 0, rz: 0, ry: lane > 14 ? 0 : 0, wx: 0, wz: 0, dead: 0 });
  }
  /** Throws cars within range into the air. */
  blast(p: Vector3, r: number, k: number) {
    let n = 0;
    for (const c of this.c) {
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
      if (d > r) continue;
      const f = (1 - d / r) * k;
      Object.assign(c, { fly: true, vx: (dx / (d + 1)) * 26 * f, vz: (dz / (d + 1)) * 26 * f, vy: 14 + 34 * f * (0.6 + Math.random() * 0.6), wx: (Math.random() - 0.5) * 14, wz: (Math.random() - 0.5) * 14, dead: 0 });
      n++;
    }
    return n;
  }
  update(dt: number, kz: number) {
    this.c.forEach((c, i) => {
      if (c.fly) {
        if (c.dead === 0) {
          c.vy -= 30 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.rx += c.wx * dt; c.rz += c.wz * dt;
          if (c.y < 0 && c.vy < 0) { c.y = 0; if (c.vy < -9) { c.vy *= -0.3; c.vx *= 0.6; c.vz *= 0.6; c.wx *= 0.5; c.wz *= 0.5; } else { c.dead = 1e-3; c.rx = Math.round(c.rx / Math.PI) * Math.PI; c.rz = Math.round(c.rz / Math.PI) * Math.PI + 0.1; if (Math.cos(c.rx) * Math.cos(c.rz) < 0) c.y = 1.7; } }
        } else c.dead += dt;
        if (c.dead > 25) this.place(c, i, kz, kz - 340 - Math.random() * 60);
      } else {
        c.z += c.dir * c.v * dt;
        // Nobody drives through the monster's feet: they swerve wide and floor it.
        if (Math.abs(c.z - kz) < 34 && c.v > 0) { const want = Math.sign(c.x) * 13.2; c.x += (want - c.x) * Math.min(1, dt * 3); }
        if (c.z < kz - 400) this.place(c, i, kz, kz + 70 + Math.random() * 40);
        if (c.z > kz + 130) this.place(c, i, kz, kz - 300 - Math.random() * 90);
      }
      this.q.setFromAxisAngle(this.ex, c.rx).multiply(this.q2.setFromAxisAngle(this.ez, c.rz));
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(c.x, c.y, c.z), this.q, this.s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function reflectionSize(cam: PerspectiveCamera, h: number) { return { w: Math.round(h * cam.aspect), h }; }

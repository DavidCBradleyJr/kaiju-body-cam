import { HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const FINAL = {
  name: 'Final',
  uniforms: {
    tDiffuse: { value: null }, uT: { value: 0 }, uCA: { value: 0 }, uAspect: { value: 1.78 }, uWarp: { value: 0 }, uWarpC: { value: new Vector2(0.5, 0.5) }, uWarpT: { value: 9 },
    uBars: { value: 0 }, uHit: { value: 0 }, uPx: { value: new Vector2(1, 1) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */ `
varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uT,uCA,uAspect,uWarp,uWarpT,uBars,uHit; uniform vec2 uWarpC,uPx;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 aces(vec3 x){ // Hill's fit of the ACES RRT+ODT
  x=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*x;
  vec3 a=x*(x+.0245786)-.000090537, b=x*(.983729*x+.4329510)+.238081; x=a/b;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*x,0.,1.); }
void main(){
  vec2 uv=vUv, c=uv-.5;
  // pressure wave from the last big hit
  vec2 w=(uv-uWarpC)*vec2(uAspect,1.); float l=length(w); float r=uWarpT*1.5;
  float band=exp(-pow((l-r)*11.,2.))*uWarp*exp(-uWarpT*3.2)*smoothstep(.03,.14,l);
  uv-=normalize(w+1e-4)/vec2(uAspect,1.)*band*.035;
  float k=(.0007+uCA*.0052)*(.35+dot(c,c)*3.2);
  vec3 col=vec3(texture2D(tDiffuse,uv+c*k*2.).r, texture2D(tDiffuse,uv).g, texture2D(tDiffuse,uv-c*k*2.).b);
  col*=1.-smoothstep(.22,.95,dot(c*vec2(1.05,1.15),c*vec2(1.05,1.15))*2.2)*.72;
  col=aces(col*1.42);
  col=pow(max(col,0.),vec3(1./2.2));
  col=mix(col,col*col*(3.-2.*col),.38);                       // deepen the blacks, keep the neon
  float lum=dot(col,vec3(.3,.6,.1));
  float g=h(gl_FragCoord.xy*.73+fract(uT*7.13)*311.)+h(gl_FragCoord.xy*.51-fract(uT*5.7)*173.)-1.;
  col+=g*.042*(1.-lum*.72);
  float bar=uBars*.105; col*=smoothstep(0.,.0015,vUv.y-bar)*smoothstep(0.,.0015,1.-bar-vUv.y);
  gl_FragColor=vec4(col,1.);
}`,
};

export class Post {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private final: ShaderPass;
  private render_: RenderPass;
  private ca = 0; private warpT = 9; private bars = 0;
  barsTarget = 0;

  constructor(r: WebGLRenderer, scene: Scene, cam: Camera, w: number, h: number) {
    const rt = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.render_ = new RenderPass(scene, cam);
    this.bloom = new UnrealBloomPass(new Vector2(w, h), 0.42, 0.62, 0.85);
    this.final = new ShaderPass(FINAL);
    this.composer.addPass(this.render_);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
  }
  resize(w: number, h: number, ratio: number) {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.final.uniforms.uAspect.value = w / h;
  }
  hit(x: number, y: number, k: number) {
    this.ca = Math.min(0.95, this.ca * 0.5 + k);
    if (k > 0.35) { this.warpT = 0; this.final.uniforms.uWarp.value = k; this.final.uniforms.uWarpC.value.set(x, y); }
  }
  render(dt: number, t: number) {
    this.ca *= Math.exp(-dt * 5.5);
    this.warpT += dt;
    this.bars += (this.barsTarget - this.bars) * (1 - Math.exp(-dt * 7));
    const u = this.final.uniforms;
    u.uCA.value = this.ca; u.uWarpT.value = this.warpT; u.uT.value = t % 97; u.uBars.value = this.bars;
    this.composer.render(dt);
  }
}

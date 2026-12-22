import { Color, Vector3, Vector4 } from 'three';

/** Uniforms shared by reference across every material, updated once per frame. */
export const U = {
  uTime: { value: 0 },
  uCam: { value: new Vector3() },
  uFlash: { value: 0 },
  uLights: { value: [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 1)) }, // xyz + radius
  uLightCol: { value: [0, 1, 2, 3].map(() => new Color(0, 0, 0)) },
};

export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uCam;
uniform float uFlash;
uniform vec4 uLights[4];
uniform vec3 uLightCol[4];

float hash11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec3 hash33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float noise2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
float fbm2(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise2(p); p=p*2.03+17.7; a*=.5; } return s; }
float noise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float n=i.x+i.y*157.+i.z*113.;
  return mix(mix(mix(hash11(n),hash11(n+1.),f.x),mix(hash11(n+157.),hash11(n+158.),f.x),f.y),
             mix(mix(hash11(n+113.),hash11(n+114.),f.x),mix(hash11(n+270.),hash11(n+271.),f.x),f.y),f.z); }

// Colour of the city haze in a direction: teal to the left, magenta to the right, hot at the horizon.
vec3 haze(vec3 d){
  float side = smoothstep(-.75,.75,d.x);
  vec3 low = mix(vec3(.018,.105,.165), vec3(.175,.03,.13), side);
  low += vec3(.10,.045,.03)*pow(max(0.,1.-abs(d.x)*1.4),3.)*smoothstep(.2,-.6,d.z);
  vec3 high = vec3(.006,.010,.024);
  float h = smoothstep(-.05,.62,d.y);
  return mix(low, high, pow(h,.62)) + uFlash*vec3(.24,.28,.42)*(.35+.65*h);
}
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp-uCam; float dist = length(v); v/=dist;
  float ground = exp(-max(0.,wp.y)*.016);
  float f = 1.-exp(-pow(dist*mix(.0017,.0034,ground),1.45));
  return mix(col, haze(v), clamp(f,0.,1.));
}
vec3 pointLights(vec3 wp, vec3 n){
  vec3 s = vec3(0.);
  for(int i=0;i<4;i++){ vec3 l = uLights[i].xyz-wp; float d2 = dot(l,l); float r=uLights[i].w;
    s += uLightCol[i]*(.35+.65*max(0.,dot(n,l*inversesqrt(d2+.01))))*(r*r)/(d2*1.4+r*r*.55)*smoothstep(r*5.,0.,sqrt(d2)); }
  return s;
}
`;

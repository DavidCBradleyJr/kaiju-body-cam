import { COMMON } from './common';

export const CHUNK_VERT = /* glsl */ `
${COMMON}
attribute vec3 aLocal;   // chunk centre, building space (origin at the base centre)
attribute vec3 aSize;    // chunk size
attribute vec3 aHalf;    // building half extents
attribute vec2 aStyle;   // style id, seed
attribute float aHit;    // time this chunk was last hit, very negative when never
varying vec3 vL; varying vec3 vW; varying vec3 vC; flat varying vec2 vS; flat varying float vHit;
flat varying vec3 vN; flat varying vec3 vH;
varying vec3 vWN;
void main(){
  vec3 lp = aLocal + position*aSize;
  // Every lattice corner is nudged by a hash of its position in the building, so neighbours
  // still meet perfectly while each piece breaks away with an irregular fracture surface.
  if(aStyle.x < 8.5){
    vec3 j = (hash33(floor(lp*8.+.5)+aStyle.y*91.)-.5)*aSize*.42;
    vec3 rel = vec3(lp.x, lp.y-aHalf.y, lp.z);
    j *= step(abs(rel), aHalf-.05);
    lp += j;
  }
  vec4 w = modelMatrix*instanceMatrix*vec4(lp-aLocal,1.);
  vL=lp; vC=position; vN=normal; vH=aHalf; vS=aStyle; vHit=aHit; vW=w.xyz;
  vWN = mat3(instanceMatrix)*normal;
  gl_Position = projectionMatrix*viewMatrix*w;
}`;

export const CHUNK_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uSigns;
varying vec3 vL; varying vec3 vW; varying vec3 vC; flat varying vec2 vS; flat varying float vHit;
flat varying vec3 vN; flat varying vec3 vH;
varying vec3 vWN;

vec3 neonHue(float h){
  h = fract(h);
  if(h<.34) return vec3(1.,.10,.42);
  if(h<.62) return vec3(.05,.80,1.);
  if(h<.80) return vec3(1.,.52,.10);
  if(h<.92) return vec3(.42,.20,1.);
  return vec3(.10,1.,.66);
}
void main(){
  float style=vS.x, seed=vS.y;
  vec3 V = normalize(uCam-vW);
  vec3 N = normalize(cross(dFdx(vW),dFdy(vW)));
  float since = uTime-vHit;
  bool hit = vHit>-50.;
  // Lights stutter, then die.
  float power = hit ? step(.55,hash11(floor(since*26.)+seed*17.))*step(since,.75) : 1.;

  vec3 alb = vec3(.030,.032,.040); vec3 emi = vec3(0.); float gloss=.25;
  vec3 bn = normalize(vN);

  if(style<8.5){
    vec3 rel = vec3(vL.x, vL.y-vH.y, vL.z);
    bool ext = dot(rel,bn) > dot(vH,abs(bn))-.12;
    if(!ext){
      // broken interior: concrete, floor slabs, rebar, hot edges right after the hit
      float n = noise3(vL*1.3)*.6+noise3(vL*4.1)*.4;
      alb = mix(vec3(.10,.092,.09),vec3(.27,.25,.24),n);
      float slab = smoothstep(.13,.05,abs(fract(vL.y/3.6)-.5));
      alb *= mix(.45,1.35,slab);
      gloss=.04;
      // torn floors still glimmer: exposed rooms, wiring, small fires on the ragged edges
      float room=step(.62,hash21(floor(vec2(vL.x+vL.z,vL.y)/3.6)+seed*41.))*(1.-slab);
      emi += vec3(1.,.62,.30)*room*.16*(hit?exp(-since*.5):1.);
      if(hit){ float edge = smoothstep(.80,1.,max(abs(vC.x),max(abs(vC.y),abs(vC.z)))*2.)*smoothstep(.45,.75,n);
        emi += vec3(1.,.30,.06)*4.2*edge*exp(-since*1.5)*step(.45,hash11(seed*3.+floor(vL.y/5.6)*7.1+floor(vL.x/5.6))); }
    } else if(abs(bn.y)>.5){
      float n=noise2(vL.xz*.8); alb = vec3(.018,.019,.024)*(.7+n); gloss=.5;
      float rim = max(abs(vL.x)-vH.x, abs(vL.z)-vH.z);
      alb += smoothstep(-.9,-.75,rim)*.03;
    } else {
      float u = abs(bn.x)>.5 ? vL.z+vH.z : vL.x+vH.x; float v = vL.y;
      float fid = (abs(bn.x)>.5?1.:3.)+sign(bn.x+bn.z);
      vec2 cell; vec2 pad;
      if(style<.5){ cell=vec2(1.75,2.4); pad=vec2(.12,.20); }
      else if(style<1.5){ cell=vec2(1.1,3.6); pad=vec2(.05,.09); }
      else if(style<2.5){ cell=vec2(3.1,2.7); pad=vec2(.17,.24); }
      else { cell=vec2(5.5,3.); pad=vec2(.03,.30); }
      vec2 q=vec2(u,v)/cell; vec2 id=floor(q), f=fract(q);
      vec2 fw = fwidth(q);
      vec2 a = smoothstep(pad-fw,pad+fw,f)*smoothstep(pad-fw,pad+fw,1.-f);
      float win=a.x*a.y;
      float r=hash21(id+vec2(fid*13.,seed*57.)), r2=hash21(id*1.7+seed*31.+fid);
      float floorOn = step(.70,hash21(vec2(id.y,seed*7.+fid)));
      float density = style<.5?.34:style<1.5?.17:style<2.5?.42:.26;
      float lit = max(step(1.-density,r), floorOn*step(.25,r)*step(style,1.5));
      vec3 warm = mix(vec3(1.,.55,.20),vec3(1.,.80,.52),r2), cool=mix(vec3(.45,.78,1.),vec3(.80,.92,1.),r2);
      vec3 tint = mix(warm,cool,step(style<1.5?.45:.80,hash11(seed*3.1+floor(r2*3.)*.2)));
      // a hint of a room: brighter ceiling, dark furniture line, some blinds
      float room = mix(.35,1.,smoothstep(.1,.95,f.y))*(.55+.45*step(.35+.2*r2,f.y));
      room *= r2>.72 ? mix(.55+.45*step(.5,fract(f.y*7.)),.77,smoothstep(.03,.07,fw.y)) : 1.;
      float far = smoothstep(.35,1.1,max(fw.x,fw.y));
      float litAmt = mix(lit*win*room, density*.42, far);
      float lum = mix(.35,1.55,r2*r2);
      emi += tint*litAmt*lum*power;
      alb = mix(vec3(.034,.034,.042)*(.6+.8*hash11(seed*9.)), vec3(.008,.011,.017), win);
      gloss = mix(.22,.95,win);
      // spandrels and mullions catch a little light
      alb += .02*(1.-win)*noise2(vec2(u,v)*2.);

      vec3 hue = neonHue(seed*7.31), hue2=neonHue(seed*3.77+.4);
      float fv=fwidth(v), fu=fwidth(u);
      if(style>2.5){
        // horizontal LED bands that chase up the tower
        float band = smoothstep(.10+fw.y,.0,abs(f.y-.5)-.02);
        float chase=.35+.65*smoothstep(.3,1.,sin(id.y*.5-uTime*1.6+seed*20.)*.5+.5);
        emi += hue*band*chase*1.15*power*step(.5,fract(id.y*.5+.25));
      }
      // vertical neon seams on the corners
      float halfW = abs(bn.x)>.5?vH.z:vH.x;
      float cd = min(u,2.*halfW-u);
      if(hash11(seed*5.3)>.45) emi += hue2*2.4*smoothstep(.24+fu,.10,abs(cd-.45))*power;
      // crown light
      if(hash11(seed*8.7)>.5) emi += hue*2.2*smoothstep(.3+fv,.1,abs(v-(2.*vH.y-1.2)))*power;
      // street level: shop fronts
      if(v<5.2){
        float sid=floor(u/4.4); float sr=hash21(vec2(sid,seed*77.+fid)); vec2 sf=vec2(fract(u/4.4),v/5.2);
        vec3 sh=neonHue(sr*3.3+seed);
        float glass=smoothstep(.04,.08,sf.x)*smoothstep(.96,.92,sf.x)*step(.08,sf.y)*step(sf.y,.66);
        float awn=step(.70,sf.y)*step(sf.y,.93);
        float goods=.4+.6*noise2(vec2(u*2.2,v*2.6)+seed*9.);
        emi = (mix(sh,vec3(1.,.82,.6),.55)*glass*goods*1.25 + sh*awn*1.9*(.6+.4*step(.4,hash21(vec2(floor(u*2.2),sid)))))*step(.18,sr)*power;
        alb=vec3(.02); gloss=.6;
      }
    }
  } else if(style<9.5){ alb=vec3(.05,.052,.058)*(.6+.6*noise2(vL.xy*2.+vL.z)); gloss=.35; }
  else if(style<10.5){ float b=smoothstep(.75,1.,sin(uTime*2.6+seed*40.)); emi=vec3(1.,.06,.04)*(.25+5.*b)*power; }
  else if(style<11.5){ emi=vec3(1.,.74,.42)*3.4*power*smoothstep(8.,70.,distance(uCam,vW)); }
  else if(style<12.5){ emi=neonHue(seed*3.)*2.6*power; }
  else {
    // signs: sampled from the atlas on their two large faces
    vec2 uv; bool face=false;
    if(style<30.){ face=abs(bn.z)>.5; uv=vec2(vC.x*sign(bn.z)+.5,vC.y+.5); uv=vec2((style-20.+uv.x)/8.,.5+uv.y*.5); }
    else { float k=style-30.; bool zf=abs(bn.z)>.5; face = seed<.5 ? zf : abs(bn.x)>.5;
      uv = seed<.5 ? vec2(vC.x*sign(bn.z)+.5,vC.y+.5) : vec2(-vC.z*sign(bn.x)+.5,vC.y+.5);
      uv = vec2((mod(k,4.)+uv.x)*.25, .25-floor(k/4.)*.25+uv.y*.25); }
    alb=vec3(.02); gloss=.4;
    if(face){ vec3 s=texture2D(uSigns,uv).rgb; float fl = 1.-.35*step(.985,hash11(floor(uTime*14.)+style*3.7+vS.y*11.));
      emi=s*(style<30.?2.1:1.25)*fl*power; }
  }

  float hgt=max(0.,vW.y);
  vec3 amb = haze(vec3(N.x*.8,N.y*.35+.1,N.z*.8))*1.9;
  // light bouncing up out of the neon street
  amb += mix(vec3(.10,.42,.60),vec3(.75,.16,.42),smoothstep(-40.,40.,vW.x+sin(vW.z*.05)*22.))*exp(-hgt*.045)*(.55-.45*N.y)*1.5;
  vec3 col = alb*(amb*2.2 + pointLights(vW,N)*3.5);
  vec3 R=reflect(-V,N); float fr=.04+.96*pow(1.-max(0.,dot(N,V)),5.);
  col += haze(R)*gloss*(fr*.75+.06);
  // tubes right beside the lens would burn out the frame
  if(style<8.5) emi *= mix(.30,1.,smoothstep(25.,105.,distance(uCam,vW)));
  col += emi;
  gl_FragColor=vec4(applyFog(col,vW),1.);
}`;

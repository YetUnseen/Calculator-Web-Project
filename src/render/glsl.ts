/** Noise that repeats every `period` cells, so textures baked from it tile. */
export const NOISE_GLSL = /* glsl */`
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p, vec2 period){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  float a=hash12(mod(i,period)), b=hash12(mod(i+vec2(1,0),period)), c=hash12(mod(i+vec2(0,1),period)), d=hash12(mod(i+1.,period));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float gnoise(vec2 p, vec2 period){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(hash22(mod(i+o,period))*2.-1., f-o)
  return mix(mix(G(vec2(0,0)),G(vec2(1,0)),u.x),mix(G(vec2(0,1)),G(vec2(1,1)),u.x),u.y);
}
float fbm(vec2 p, vec2 period, int octaves){
  float s=0., a=.5, n=0.;
  for(int i=0;i<octaves;i++){ s+=a*gnoise(p,period); n+=a; p*=2.; period*=2.; a*=.5; }
  return s/n;
}
vec2 cells(vec2 p, vec2 period){
  vec2 i=floor(p), f=fract(p); float a=9., b=9.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 o=vec2(x,y); vec2 r=o+hash22(mod(i+o,period))-f; float d=dot(r,r);
    if(d<a){ b=a; a=d; } else if(d<b) b=d;
  }
  return sqrt(vec2(a,b));
}
`;

/** The colour of the open sky in a direction. The sky and the haze over distant things share it, so far things melt into the sky. */
export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir, uZenith, uHorizon, uGlow, uHalo;
uniform vec4 uAir; // glow amount, sky fall, 1/sight, mist
vec3 skyBase(vec3 d){
  float h=max(d.y,0.);
  vec3 c=mix(uHorizon,uZenith,1.-exp(-h*uAir.y));
  vec2 flat2=normalize(d.xz+1e-5), sun2=normalize(uSunDir.xz+1e-5);
  float toward=max(dot(flat2,sun2)*.5+.5,0.);
  c=mix(c,uGlow,exp(-h*5.5)*pow(toward,5.)*uAir.x);
  float mu=max(dot(d,uSunDir),0.);
  c+=uHalo*(pow(mu,6.)*.1+pow(mu,40.)*.28+pow(mu,320.)*.8);
  return c;
}
`;

/** `aerial(color, worldPosition)` puts the air between the camera and a surface in front of it. */
export const FOG_GLSL = /* glsl */`
uniform float uTunnel;
/** The colour of the air on the way to a place, and how much of the place it hides. */
vec4 haze(vec3 world){
  vec3 v=world-cameraPosition; float dist=length(v); vec3 d=v/max(dist,1e-3);
  float low=exp(-max(world.y+4.,0.)*.018);
  float mist=1.-exp(-dist*uAir.z*uAir.w*low*.55);
  float amount=1.-(1.-mist)*exp(-pow(dist*uAir.z,1.25));
  d.y=max(d.y,.004);
  return vec4(skyBase(normalize(d)),clamp(amount,0.,1.)*(1.-uTunnel*.85));
}
vec3 aerial(vec3 color, vec3 world){ vec4 air=haze(world); return mix(color,air.rgb,air.a); }
`;

/** Exposure, film-like tones, colour and a soft dark edge. Needs the uniforms `uGrade`, `uTint`, `uVignette` and `uFade`. */
export const FILM_GLSL = /* glsl */`
// Stephen Hill's fit of the ACES film curve
const mat3 IN=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
const mat3 OUT=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
vec3 film(vec3 c){ c=IN*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(OUT*c,0.,1.); }
vec3 graded(vec3 c, vec2 uv, float wide){
  c=max(c,0.)*uGrade.x*uTint;
  vec2 e=(uv-.5)*vec2(min(wide,1.9)*.62,1.); c*=mix(1.,smoothstep(1.05,.25,dot(e,e)*1.6),uVignette);
  c=film(c*1.18);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=max(mix(vec3(l),c,uGrade.y),0.);
  c=pow(c,vec3(uGrade.z))*pow(.22,1.-uGrade.z);
  return mix(c,vec3(0.),uFade);
}
`;

/** Put at the end of a shader: one broken pixel would spread over the whole picture with the glow. */
export const SAFE_GLSL = /* glsl */`
if(any(isnan(gl_FragColor))||any(isinf(gl_FragColor))) gl_FragColor=vec4(0.,0.,0.,0.);`;

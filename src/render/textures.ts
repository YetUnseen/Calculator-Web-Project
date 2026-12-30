import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, WebGLArrayRenderTarget, WebGLRenderTarget,
  type WebGLRenderer
} from 'three';
import { bake, drawQuad, quadMaterial } from './bake';
import { shared } from './shared';
import { SURFACE_NAMES, type SurfaceName } from './surfaceNames';

/**
 * One material each. `surface(p)` works on a square that repeats and returns height, brightness, roughness, and a
 * fourth number that is how metallic it is or, for mixed surfaces, which of the two materials it is.
 */
const SURFACES: Record<SurfaceName, { relief: number; glsl: string }> = {
  asphalt: {
    relief: 0.006,
    glsl: `
    vec4 surface(vec2 p){
      vec2 c=cells(p*72.,vec2(72.)), f=cells(p*150.+.5,vec2(150.));
      float stones=1.-smoothstep(.0,.62,c.x);
      float h=.5*stones+.24*(1.-smoothstep(0.,.6,f.x))+.12*gnoise(p*220.,vec2(220.));
      float stone=hash12(mod(floor(p*72.+hash12(floor(p*72.))*.6),72.));
      float sparkle=smoothstep(.93,1.,hash12(floor(p*300.)))*.35;
      float tone=.42+.3*(stone-.5)*(1.-smoothstep(.3,.6,c.x))+.16*fbm(p*12.,vec2(12.),4)+sparkle;
      return vec4(h,tone,.96-.26*stones*(.5+.5*stone)-sparkle*.4,0.);
    }`
  },
  ground: {
    relief: 0.016,
    glsl: `
    vec4 surface(vec2 p){
      float tufts=fbm(p*vec2(46.,46.)+fbm(p*9.,vec2(9.),2)*.6,vec2(46.),4)*.5+.5;
      float h=clamp(tufts*.8+.25*fbm(p*6.,vec2(6.),3),0.,1.);
      float blades=abs(gnoise(p*vec2(170.,60.)+gnoise(p*14.,vec2(14.))*3.,vec2(170.,60.)));
      return vec4(h,.3+h*.42+blades*.42+.18*fbm(p*7.,vec2(7.),3),1.-.22*blades,0.);
    }`
  },
  rock: {
    relief: 0.03,
    glsl: `
    float ridge(vec2 p, vec2 q){ return 1.-abs(gnoise(p,q))*2.; }
    vec4 surface(vec2 p){
      vec2 w=p+vec2(fbm(p*5.,vec2(5.),3),fbm(p*5.+4.,vec2(5.),3))*.06;
      float layers=ridge(w*vec2(3.,11.),vec2(3.,11.))*.4+ridge(w*vec2(9.,22.),vec2(9.,22.))*.22;
      vec2 c=cells(w*vec2(7.,11.),vec2(7.,11.)); float cracks=smoothstep(0.,.16,c.y-c.x);
      float h=clamp(.2+layers*.55+cracks*.16+fbm(p*28.,vec2(28.),4)*.3,0.,1.);
      return vec4(h,.26+h*.55+fbm(p*9.,vec2(9.),4)*.3,.94-.2*h,0.);
    }`
  },
  concrete: {
    relief: 0.004,
    glsl: `
    vec4 surface(vec2 p){
      vec2 c=cells(p*48.,vec2(48.));
      float pores=smoothstep(.0,.16,c.x+.12*hash12(mod(floor(p*48.),48.)));
      float h=.7*pores+.2*fbm(p*70.,vec2(70.),4)+.1;
      float stains=fbm(p*vec2(14.,3.),vec2(14.,3.),5);
      return vec4(h,.55+stains*.3+fbm(p*60.,vec2(60.),3)*.18-.2*(1.-h),.88-.16*stains-.08*pores,0.);
    }`
  },
  /** Two metres of wall: 8 bricks by 24 courses. The fourth number is 1 on brick and 0 on mortar. */
  brick: {
    relief: 0.012,
    glsl: `
    vec4 surface(vec2 p){
      vec2 b=p*vec2(8.,24.); b.x+=.5*mod(floor(b.y),2.); vec2 id=mod(floor(b),vec2(8.,24.)), g=fract(b);
      float rough=fbm(p*64.,vec2(64.),4), n=hash12(id+3.), n2=hash12(id+11.);
      float edge=min(min(g.x,1.-g.x)*.25,min(g.y,1.-g.y)*.0833)+rough*.004;
      float body=smoothstep(.004,.0095,edge);
      float pits=smoothstep(.25,.1,cells(p*90.,vec2(90.)).x)*step(.5,hash12(floor(p*90.)));
      float h=mix(.12+.1*rough,.72+.2*n2+.12*rough-.2*pits,body);
      float tone=mix(.62+.2*rough,.3+.42*n+.22*rough-.14*pits,body);
      return vec4(h,tone,mix(.97,.74+.14*n2+.1*rough,body),body);
    }`
  },
  plaster: {
    relief: 0.006,
    glsl: `
    vec4 surface(vec2 p){
      float sweep=fbm(p*vec2(9.,9.)+vec2(fbm(p*4.,vec2(4.),3)*2.),vec2(9.),4), grit=fbm(p*96.,vec2(96.),3);
      float h=.5+.38*sweep+.26*grit;
      vec2 c=cells(p*3.+fbm(p*12.,vec2(12.),3)*.12,vec2(3.)); float crack=smoothstep(.016,.0,c.y-c.x)*smoothstep(.05,.3,fbm(p*4.+2.,vec2(4.),2)+.1);
      return vec4(h-.35*crack,.62+.2*sweep+.14*grit-.28*crack,.9-.1*sweep,0.);
    }`
  },
  /** Two metres of upright boards, ten across. */
  wood: {
    relief: 0.012,
    glsl: `
    vec4 surface(vec2 p){
      float x=p.x*10., id=mod(floor(x),10.), g=fract(x), n=hash12(vec2(id,4.));
      float gap=smoothstep(.0,.045,min(g,1.-g)); float y=p.y+n*3.;
      vec2 q=vec2(x*5.+gnoise(vec2(p.x*20.,p.y*4.),vec2(20.,4.))*.9,y);
      float grain=gnoise(vec2(q.x*2.6,p.y*6.),vec2(130.,6.)), fine=gnoise(vec2(p.x*260.,p.y*10.),vec2(260.,10.));
      vec2 k=vec2((g-.3-.4*n)*2.2,(fract(p.y*2.+n)-.5)*3.4); float knot=smoothstep(.2,.04,length(k))*step(.45,hash12(vec2(id,floor(p.y*2.+n)+9.)));
      float h=gap*(.72+.22*grain+.16*fine-.2*knot);
      return vec4(h,mix(.12,.44+.32*(n-.5)+.3*grain+.2*fine-.3*knot,gap),.8-.14*grain+.1*(1.-gap),0.);
    }`
  },
  /** Zinc-coated steel: flat crystals, runs of dirt and a little rust. The fourth number is how much bare metal shows. */
  steel: {
    relief: 0.0016,
    glsl: `
    vec4 surface(vec2 p){
      vec2 q=p*26., i=floor(q), f=fract(q); float a=9., id=0.;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), t=mod(i+o,26.); vec2 r=o+hash22(t)-f; float d=dot(r,r); if(d<a){ a=d; id=hash12(t+5.); } }
      float runs=fbm(p*vec2(40.,3.),vec2(40.,3.),4), spots=fbm(p*18.,vec2(18.),4);
      float scratch=smoothstep(.06,.0,abs(gnoise(p*vec2(7.,120.),vec2(7.,120.))))*.3;
      float rust=smoothstep(.34,.5,spots+.3*runs);
      return vec4(.5+.16*spots-.2*scratch+.3*rust,.55+.22*(id-.5)+.22*runs+.1*scratch-.25*rust,.42+.2*id+.16*runs+.35*rust,1.-rust);
    }`
  },
  /** A tyre's tread: once across is the width, once along is a stretch of its round. */
  rubber: {
    relief: 0.03,
    glsl: `
    vec4 surface(vec2 p){
      float grooves=1.; for(int i=0;i<4;i++){ float at=.17+.22*float(i); grooves*=smoothstep(.012,.024,abs(p.x-at)); }
      float slant=p.y*10.+abs(p.x-.5)*3.; float sipe=smoothstep(.035,.09,abs(fract(slant)-.5));
      float shoulder=smoothstep(.36,.4,abs(p.x-.5)); sipe=mix(mix(1.,sipe,step(.0,sin(p.x*28.))*.7),sipe,shoulder);
      float grit=fbm(p*110.,vec2(110.),3); float h=grooves*sipe;
      return vec4(h*.9+.06*grit,.5+.2*grit-.25*(1.-h),.86+.1*grit+.06*(1.-h),0.);
    }`
  },
  leather: {
    relief: 0.016,
    glsl: `
    vec4 surface(vec2 p){
      vec2 w=p+vec2(gnoise(p*20.,vec2(20.)),gnoise(p*20.+6.,vec2(20.)))*.012;
      vec2 c=cells(w*34.,vec2(34.)), d=cells(w*80.+.3,vec2(80.));
      float crease=smoothstep(.0,.3,c.y-c.x), small=smoothstep(.0,.35,d.y-d.x);
      float h=crease*(.72+.2*small); float wear=fbm(p*5.,vec2(5.),3);
      return vec4(h,.38+.34*crease+.1*small+.16*wear,.74-.24*crease-.1*wear,0.);
    }`
  },
  /** Metal flakes in paint: each one lies at its own angle. */
  flake: {
    relief: 0.02,
    glsl: `
    vec4 surface(vec2 p){
      vec2 q=p*128., i=floor(q), f=fract(q); float a=9.; vec2 at=vec2(0.), way=vec2(0.); float id=0.;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), t=mod(i+o,128.); vec2 r=o+hash22(t)-f; float d=dot(r,r); if(d<a){ a=d; at=r; way=hash22(t+9.)*2.-1.; id=hash12(t+2.); } }
      return vec4(.5+dot(at,way)*.4,id,.5,1.);
    }`
  },
  bark: {
    relief: 0.04,
    glsl: `
    vec4 surface(vec2 p){
      vec2 w=vec2(p.x+gnoise(p*vec2(6.,5.),vec2(6.,5.))*.05,p.y);
      vec2 c=cells(w*vec2(11.,3.),vec2(11.,3.)); float plate=smoothstep(.0,.34,c.y-c.x), fine=fbm(w*vec2(44.,16.),vec2(44.,16.),4);
      float h=clamp(plate*(.7+.4*fine),0.,1.);
      return vec4(h,.2+.52*plate+.3*fine,.95-.1*plate,0.);
    }`
  }
};

/** From a surface's heights: its relief as slopes (part 0), or its hollows, roughness and metal (part 1). */
const FINISH = `
uniform sampler2D tFrom; uniform float uPart, uRelief, uSize;
void main(){
  float e=1./uSize; vec4 s=texture2D(tFrom,vUv);
  if(uPart<.5){
    vec2 n=vec2(s.r-texture2D(tFrom,vUv+vec2(e,0.)).r,s.r-texture2D(tFrom,vUv+vec2(0.,e)).r)*uRelief*uSize;
    n/=sqrt(1.+dot(n,n));
    gl_FragColor=vec4(n*.5+.5,s.g,s.r);
  } else {
    // What stands higher close by keeps the light of the sky out
    float hidden=0.;
    for(int i=0;i<16;i++){
      float a=float(i)*2.4, r=(1.5+float(i)*.9)/512.; float up=texture2D(tFrom,vUv+vec2(cos(a),sin(a))*r).r-s.r;
      hidden+=clamp(up*uRelief/r*1.6,0.,1.);
    }
    gl_FragColor=vec4(1.-min(hidden/16.*1.5,.85),s.b,s.a,1.);
  }
}`;

/** Works out the textures of every material. `size` is the width of each. */
export function* bakeTextures(renderer: WebGLRenderer, size: number) {
  shared.tMacro.value = bake(renderer, 512, 512, `
    void main(){
      gl_FragColor=vec4(
        fbm(vUv*4.,vec2(4.),6)*.9+.5, fbm(vUv*8.+3.7,vec2(8.),5)*.9+.5,
        fbm(vUv*16.+9.1,vec2(16.),5)*.9+.5, fbm(vUv*vec2(32.,8.)+1.3,vec2(32.,8.),4)*.9+.5);
    }`);
  yield;

  const layers = SURFACE_NAMES.length * 2;
  const target = new WebGLArrayRenderTarget(size, size, layers, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: Math.min(size > 512 ? 8 : 4, renderer.capabilities.getMaxAnisotropy())
  });
  const heights = new WebGLRenderTarget(size, size, {
    type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping
  });
  const finish = quadMaterial(FINISH, {
    tFrom: { value: heights.texture }, uPart: { value: 0 }, uRelief: { value: 0 }, uSize: { value: size }
  });
  for (const [i, name] of SURFACE_NAMES.entries()) {
    const { relief, glsl } = SURFACES[name];
    const material = quadMaterial(`${glsl}\nvoid main(){ gl_FragColor=surface(vUv); }`);
    drawQuad(renderer, material, heights);
    material.dispose();
    finish.uniforms.uRelief.value = relief;
    for (const part of [0, 1]) {
      const layer = i * 2 + part;
      finish.uniforms.uPart.value = part;
      // The smaller copies are made for all layers at once, so only the first (which reserves them) and the last ask
      target.texture.generateMipmaps = layer === 0 || layer === layers - 1;
      drawQuad(renderer, finish, target, layer);
    }
    yield;
  }
  finish.dispose();
  heights.dispose();
  shared.tSurf.value = target.texture;

  shared.tRipples.value = bake(renderer, 512, 512, `
    void main(){
      vec2 n=vec2(0.);
      for(int k=0;k<3;k++){
        float g=7.+float(k)*4.; vec2 p=vUv*g+float(k)*.37; vec2 i=floor(p);
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
          vec2 o=i+vec2(x,y); vec2 id=mod(o,g);
          vec2 r=p-(o+hash22(id+float(k)*17.)); float d=length(r);
          float w=sin((d-hash12(id+3.)*.5)*34.)*exp(-d*7.)*smoothstep(.6,.2,d);
          n+=r/max(d,.02)*w;
        }
      }
      gl_FragColor=vec4(clamp(n*.35,-.5,.5)+.5,0.,1.);
    }`);
  yield;
}

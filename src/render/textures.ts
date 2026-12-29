import { type Texture, type WebGLRenderer } from 'three';
import { bake, bakeSurface } from './bake';

export interface SurfaceTextures {
  asphalt: Texture;
  ground: Texture;
  rock: Texture;
  concrete: Texture;
  /** Slow variation in four channels, to break up repetition. */
  macro: Texture;
  /** Ripples of rain in puddles: normal in red and green. */
  ripples: Texture;
}

export const surfaces = {} as SurfaceTextures;

/** Works out the ground's surface textures. `size` is the width of the finest ones. */
export function* bakeTextures(renderer: WebGLRenderer, size: number) {
  surfaces.macro = bake(renderer, 512, 512, `
    void main(){
      gl_FragColor=vec4(
        fbm(vUv*4.,vec2(4.),6)*.9+.5, fbm(vUv*8.+3.7,vec2(8.),5)*.9+.5,
        fbm(vUv*16.+9.1,vec2(16.),5)*.9+.5, fbm(vUv*vec2(32.,8.)+1.3,vec2(32.,8.),4)*.9+.5);
    }`);
  yield;
  surfaces.asphalt = bakeSurface(renderer, size, `
    float height(vec2 p){
      vec2 c=cells(p*72.,vec2(72.)), f=cells(p*150.+.5,vec2(150.));
      float stones=1.-smoothstep(.0,.62,c.x);
      return .5*stones+.24*(1.-smoothstep(0.,.6,f.x))+.12*gnoise(p*220.,vec2(220.));
    }
    float tone(vec2 p){
      vec2 i=floor(p*72.); float c=cells(p*72.,vec2(72.)).x;
      float stone=hash12(mod(floor(p*72.+hash12(i)*.6),72.));
      float sparkle=smoothstep(.93,1.,hash12(floor(p*300.)))*.35;
      return clamp(.42+.3*(stone-.5)*(1.-smoothstep(.3,.6,c))+.16*fbm(p*12.,vec2(12.),4)+sparkle,0.,1.);
    }`, 0.006);
  yield;
  surfaces.ground = bakeSurface(renderer, size, `
    float height(vec2 p){
      float tufts=fbm(p*vec2(46.,46.)+fbm(p*9.,vec2(9.),2)*.6,vec2(46.),4)*.5+.5;
      return clamp(tufts*.8+.25*fbm(p*6.,vec2(6.),3),0.,1.);
    }
    float tone(vec2 p){
      float blades=abs(gnoise(p*vec2(170.,60.)+gnoise(p*14.,vec2(14.))*3.,vec2(170.,60.)));
      return clamp(.3+height(p)*.42+blades*.42+.18*fbm(p*7.,vec2(7.),3),0.,1.);
    }`, 0.016);
  yield;
  surfaces.rock = bakeSurface(renderer, size, `
    float ridge(vec2 p, vec2 q){ return 1.-abs(gnoise(p,q))*2.; }
    float height(vec2 p){
      vec2 w=p+vec2(fbm(p*5.,vec2(5.),3),fbm(p*5.+4.,vec2(5.),3))*.06;
      float layers=ridge(w*vec2(3.,11.),vec2(3.,11.))*.4+ridge(w*vec2(9.,22.),vec2(9.,22.))*.22;
      float cracks=smoothstep(0.,.16,cells(w*vec2(7.,11.),vec2(7.,11.)).y-cells(w*vec2(7.,11.),vec2(7.,11.)).x);
      return clamp(.2+layers*.55+cracks*.16+fbm(p*28.,vec2(28.),4)*.3,0.,1.);
    }
    float tone(vec2 p){ return clamp(.26+height(p)*.55+fbm(p*9.,vec2(9.),4)*.3,0.,1.); }`, 0.03);
  yield;
  surfaces.concrete = bakeSurface(renderer, size, `
    float height(vec2 p){
      vec2 c=cells(p*48.,vec2(48.));
      float pores=smoothstep(.0,.16,c.x+.12*hash12(floor(p*48.)));
      return .7*pores+.2*fbm(p*70.,vec2(70.),4)+.1;
    }
    float tone(vec2 p){
      float stains=fbm(p*vec2(14.,3.),vec2(14.,3.),5);
      return clamp(.55+stains*.3+fbm(p*60.,vec2(60.),3)*.18-.2*(1.-height(p)),0.,1.);
    }`, 0.004);
  yield;
  surfaces.ripples = bake(renderer, 512, 512, `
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

import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import { lit } from '../render/shared';

/** What a piece of street is: one between houses, a main one, or the wide place where one joins the D-100. */
export const SIDE_STREET = 0, MAIN_STREET = 1, MOUTH = 2;
/** Metres between the lamps of a street, and where the first one stands. */
export const STREET_LAMPS = 36, FIRST_LAMP = 18;

/** Collects streets and pavements. Where a point lies across and along its street is all the shader needs to draw them. */
export class StreetSurface {
  private readonly position: number[] = [];
  private readonly street: number[] = [];
  private readonly index: number[] = [];

  get isEmpty() {
    return this.index.length === 0;
  }

  /**
   * @param across metres from the middle of the street. Beyond `half` lies its pavement
   * @param open 1 where the street is undisturbed, 0 where another one crosses it
   * @param look which of 16 sorts of paving it has
   */
  point([x, y, z]: readonly number[], across: number, along: number, half: number, kind: number, open = 1, look = 0) {
    this.position.push(x, y, z);
    this.street.push(across, along, half + look * 64, kind * 2 + open);
    return this.position.length / 3 - 1;
  }

  /** Corners counter-clockwise from above. */
  quad(p: number, q: number, r: number, s: number) {
    this.index.push(p, q, r, p, r, s);
  }

  build() {
    const geometry = new BufferGeometry();
    const count = this.position.length / 3;
    const up = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) up[i * 4 + 1] = 127;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(up, 4, true));
    geometry.setAttribute('aStreet', new BufferAttribute(new Float32Array(this.street), 4));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Asphalt, kerbs and paving stones. Drawn as if a little nearer, so that the coarse ground does not show through. */
export function streetMaterial() {
  const material = lit(new MeshStandardMaterial({ roughness: 0.95 }), {
    key: 'street',
    vertexPars: 'attribute vec4 aStreet; varying vec4 vStreet;',
    vertex: 'vStreet=aStreet;',
    fragmentPars: /* glsl */`
      varying vec4 vStreet; vec2 gBump, gAt; float gRough, gPool;
      float chance(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      float line(float x, float wide, float px){ return smoothstep(wide*.5+px,wide*.5-px*.4,abs(x)); }`,
    color: /* glsl */`
    {
      vec3 P=vWorld+uOrigin; vec2 q=P.xz; float near=smoothstep(85.,14.,length(vWorld-cameraPosition));
      float look=floor(vStreet.z/64.+.001), wide=vStreet.z-look*64., kind=floor(vStreet.w*.5+.001), open=vStreet.w-kind*2.;
      float d=vStreet.x, s=vStreet.y, e=abs(d)-wide, px=fwidth(d)*.7+1e-3, py=fwidth(s)*.7+1e-3; vec4 m=texture2D(tMacro,q/41.);
      vec3 c; float rough, puddle=0., cover=.95; gBump=vec2(0.);
      if(e<0.||kind>1.5){
        gAt=q/3.; vec4 k=relief(ASPHALT,gAt); rough=.93;
        c=mix(vec3(.098,.097,.097),vec3(.062,.062,.066),smoothstep(.3,.7,m.g))*(.42+k.b*1.15)*(.82+.36*m.r);
        float a=abs(d);
        if(kind<1.5){
          // Where pipes were laid, tyres ran, and dust gathers along the kerb
          vec2 id=floor(vec2(d/1.7+look,s/6.5)); float odd=chance(id+look); c*=1.+(step(.86,odd)*.3-step(odd,.12)*.3);
          float track=abs(a-wide*.5); c*=1.-.13*smoothstep(.45,.0,abs(track-.78));
          c=mix(c,vec3(.15,.135,.115)*(.4+k.b),.5*smoothstep(-.75,-.05,e)); c*=1.-.45*smoothstep(-.14,-.02,e);
          vec2 lid=vec2(mod(s+look*3.,26.)-13.,d-wide*.45); float r=length(lid), lp=fwidth(r)+.01; c=mix(c,vec3(.045)*(.7+.9*step(.5,fract(lid.x*9.))),smoothstep(.33+lp,.33,r)*near);
          float white=wide>3.4?line(d,.12,px)*smoothstep(0.,py*2.,mod(s,9.))*smoothstep(3.+py*2.,3.,mod(s,9.))*step(.85,open):0.;
          if(kind>.5) white=max(white,line(a-wide+.45,.11,px)*step(.9,open));
          // Zebra stripes before a crossing
          if(wide>2.9) white=max(white,line(open-.5,.34,fwidth(open)+.01)*smoothstep(.2,.3,abs(fract(d/1.05)-.5))*step(e,-.5));
          c=mix(c,vec3(.6,.59,.56)*(.6+.5*k.b),clamp(white,0.,1.)*(.55+.4*smoothstep(.3,.6,m.b)));
          cover=mix(.3,.92,smoothstep(.2,.6,m.r*.6+m.b*.5+.25*smoothstep(-1.2,0.,e)-.3*smoothstep(.5,.0,abs(track-.78))));
        } else {
          // Slanting stripes keep cars off the corner between the two roads
          float stripe=fract((s+d*1.15)/3.2), ps=fwidth(s+d*1.15)/3.2+.01; float white=line(d-1.25,1.3,px)*smoothstep(0.,ps,stripe)*smoothstep(.36+ps,.36,stripe);
          white=max(white,line(d-.5,.13,px)); white=max(white,line(d-2.,.13,px)); white*=smoothstep(2.3,3.2,wide);
          c=mix(c,vec3(.62,.61,.58)*(.6+.5*k.b),clamp(white,0.,1.)*(.5+.4*smoothstep(.3,.6,m.b))); cover=.75;
        }
        puddle=uWet*smoothstep(.5,.68,m.b*.6+m.r*.5); 
#ifndef LITE
        vec3 kf=finish(ASPHALT,gAt).xyz; gBump=slope(k)*near*.6*(1.-puddle); gOpen=mix(1.,kf.x,near); rough=kf.y;
#endif
      } else {
        gAt=q/2.6; vec4 k=relief(CONCRETE,gAt); rough=.9;
        if(e<.24){ // the kerb
          c=vec3(.4,.39,.37); if(kind>.5&&look<9.) c=mix(vec3(.05),vec3(.58,.38,.03),smoothstep(-py,py,abs(fract(s/2.)-.5)*2.-.5)); c*=(.5+.75*k.b)*(.8+.4*m.r);
        } else {
          vec2 t=look<6.?vec2(d/.2,s/.1):look<11.?vec2(d,s)/.4:vec2(d+s,d-s)/.3; if(look<6.) t.x+=.5*mod(floor(t.y),2.);
          vec2 id=floor(t), f=abs(fract(t)-.5); float fine=smoothstep(.55,.12,max(fwidth(t.x),fwidth(t.y)));
          c=look<6.?vec3(.25,.24,.228):look<11.?vec3(.3,.29,.275):vec3(.27,.19,.155); if(look<6.) c=mix(c,vec3(.3,.15,.11),line(e-1.05,.42,px)*.8);
          c*=(.5+.8*k.b)*(.72+.5*m.r)*(1.+(.34*(chance(id+look)-.5)-.38*smoothstep(.4,.5,max(f.x,f.y)))*fine);
          c=mix(c,vec3(.06,.075,.03),smoothstep(.66,.8,m.b)*.5); // weeds
        }
        puddle=uWet*.3*smoothstep(.55,.7,m.b);
#ifndef LITE
        vec3 kf=finish(CONCRETE,gAt).xyz; gBump=slope(k)*near*.5; gOpen=mix(1.,kf.x,near); rough=kf.y;
#endif
      }
      c*=1.-.4*uWet; c=mix(c,vec3(.8,.84,.9)*(.86+.14*m.g),uSnow*cover); rough=mix(mix(rough,.42,uWet*.8),.05,puddle*(1.-uSnow));
      gPool=0.;
      if(uNight>0.){ float l=(fract((s-${FIRST_LAMP.toFixed(1)})/${STREET_LAMPS.toFixed(1)}+.5)-.5)*${STREET_LAMPS.toFixed(1)}, w=d-wide-.5; gPool=kind>1.5?.22:(kind>.5?1.:.62)*exp(-l*l/105.-w*w/80.)+.03; }
      gRough=rough; diffuseColor.rgb=c;
    }`,
    surface: 'roughnessFactor=gRough;',
    normal: 'normal=tilted(normal,gAt,gBump);',
    lit: 'reflectedLight.directDiffuse+=uLampColor*gPool*diffuseColor.rgb*uNight*4.;',
    liteLit: 'light+=uLampColor*gPool*uNight*4.;',
    lampDiffuse: 0.7
  });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -3;
  material.polygonOffsetUnits = -6;
  return material;
}

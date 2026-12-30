import { BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Material } from 'three';
import { Builder } from '../render/Builder';
import { lit, ORDER } from '../render/shared';
import type { City } from '../sim/route';
import type { FixedPlant } from './Forest';
import { OPPOSING_OUTER, type Strand } from './RoadNetwork';
import { CHUNK_LENGTH } from './RoadChunk';
import { randomFrom } from './noise';
import { SignBuilder, SIGNS } from './signs';
import type { PlantName } from './plants';

/** What a wall is made of. Kept in step with the shader. */
export const GLASS = 0, STONE = 1, BRICK = 2, BANDS = 3, TIMBER = 4, STUCCO = 5, FLATS = 6, PLAIN = 7;

interface Theme {
  walls: [number, number][];
  colors: Record<number, number[]>;
  /** Heights of ordinary buildings, and of the towers in the middle of town. */
  low: [number, number];
  high: [number, number];
  /** Share of buildings that are towers at the heart of the town. */
  towers: number;
  trees: PlantName[];
  neon: number[];
  ads: number;
}

const THEMES: Record<City['theme'], Theme> = {
  bay: {
    walls: [[GLASS, 0.55], [BANDS, 0.2], [STONE, 0.25]],
    colors: { [GLASS]: [0x3f6f86, 0x587f92, 0x2f5a70], [BANDS]: [0xd8dcdc, 0xc7ccd0], [STONE]: [0xcfc8ba, 0xb9b4aa] },
    low: [14, 42], high: [70, 175], towers: 0.5, trees: ['palm'], neon: [0x38bdf8, 0xffffff], ads: 0.25
  },
  neon: {
    walls: [[BRICK, 0.3], [STONE, 0.3], [BANDS, 0.2], [GLASS, 0.2]],
    colors: { [GLASS]: [0x2a3a4a, 0x33304d], [BANDS]: [0x5a5f68, 0x494c58], [STONE]: [0x6b6a70, 0x57565e], [BRICK]: [0x5f3a34, 0x4d3a3f] },
    low: [16, 46], high: [50, 110], towers: 0.35, trees: ['birch'], neon: [0xe879f9, 0x22d3ee, 0xff4d6d, 0xfacc15], ads: 0.95
  },
  mesa: {
    walls: [[STUCCO, 0.72], [STONE, 0.14], [GLASS, 0.14]],
    colors: { [GLASS]: [0x8c6a3e, 0x6d6a55], [STONE]: [0xd3b58f], [STUCCO]: [0xe6cba6, 0xd99a77, 0xe9d8bf, 0xc97f5e, 0xb9cdbf] },
    low: [9, 26], high: [38, 92], towers: 0.28, trees: ['palm', 'palm', 'cactus'], neon: [0xfbbf24, 0xf97316], ads: 0.35
  },
  downtown: {
    walls: [[GLASS, 0.5], [STONE, 0.3], [BANDS, 0.1], [BRICK, 0.1]],
    colors: { [GLASS]: [0x31465e, 0x3d5a78, 0x28323f, 0x4a6a78], [BANDS]: [0x8c9198], [STONE]: [0xb4ac9e, 0x9a958c, 0x857f77], [BRICK]: [0x74463a] },
    low: [30, 85], high: [120, 270], towers: 0.7, trees: ['oak'], neon: [0x60a5fa, 0xffffff], ads: 0.4
  },
  alpine: {
    walls: [[TIMBER, 0.5], [STONE, 0.3], [GLASS, 0.2]],
    colors: { [GLASS]: [0x3d5f5c, 0x4d6f7a], [STONE]: [0x8e9290, 0x7b7f7e], [TIMBER]: [0x8a5a34, 0x6e4629, 0xa3713f, 0x54382a] },
    low: [10, 24], high: [30, 66], towers: 0.25, trees: ['spruce', 'birch'], neon: [0x34d399], ads: 0.12
  }
};

const FACADE = /* glsl */`
varying vec3 vAt, vFace, vEye; varying vec4 vWall; varying vec3 vSize; varying vec3 vPaint;
vec3 gGlow; float gRough, gMetal; vec2 gTilt, gBump, gAt;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// What stands on an upright pane inside a room, seen at p (metres from the lower left corner of the room)
vec4 thing(vec2 p, vec2 at, vec2 half2, vec3 c){ vec2 q=abs(p-at)-half2; return vec4(c,step(max(q.x,q.y),0.)); }
vec3 dye(float n){ return .5+.42*cos(6.2831*(n+vec3(0.,.33,.62))); }
#ifndef LITE
/**
 * What can be seen through a window. The view ray is followed into a box behind the pane until it meets a wall,
 * the floor, the ceiling or some of the furniture. kind: 0 a home, 1 an office, 2 a shop.
 */
vec3 room(vec2 inPane, vec3 eye, float depth, vec2 size, float id, float lamp, float kind){
  vec3 dir=vec3(eye.x,eye.y,max(-eye.z,.05)); vec3 p=vec3(inPane*size,0.);
  // The room is wider than the window, and its floor lies below the sill
  vec3 big=kind>1.5?vec3(size.x,size.y,depth):vec3(size.x*1.5+1.2,2.75,depth); p.xy+=kind>1.5?vec2(0.):vec2((big.x-size.x)*(.25+.5*h11(id*2.3)),min(.95,big.y-size.y*.98));
  vec3 inv=1./vec3(abs(dir.x)<1e-4?1e-4:dir.x,abs(dir.y)<1e-4?1e-4:dir.y,dir.z);
  vec3 t=vec3((dir.x>0.?big.x-p.x:-p.x)*inv.x,(dir.y>0.?big.y-p.y:-p.y)*inv.y,(big.z-p.z)*inv.z);
  float n=min(t.x,min(t.y,t.z)); vec3 hit=p+dir*n; float a=h11(id*7.1), e=h11(id*3.7), g=h11(id*11.9);
  vec3 wall=kind>1.5?vec3(.72,.7,.66):kind>.5?vec3(.62,.64,.64):mix(mix(vec3(.72,.64,.52),vec3(.5,.58,.6),a),vec3(.66,.5,.44),step(.8,e));
  vec3 c=wall; float bright=0.;
  if(n==t.y){
    if(dir.y>0.){ c=vec3(.74); vec2 q=kind>.5?abs(fract(hit.xz/vec2(2.4,1.6))-.5)-vec2(.36,.1):abs(hit.xz-big.xz*.5)-.24; bright=smoothstep(.02,-.02,max(q.x,q.y))*2.4; }
    else c=kind>.5?vec3(.34,.34,.35):mix(vec3(.33,.2,.11),vec3(.4,.37,.33),step(.6,g))*(.85+.15*step(.08,fract(hit.x*5.)));
    if(dir.y<0.&&kind<.5){ vec2 q=abs(hit.xz-big.xz*vec2(.5,.55))-big.xz*.27; c=mix(c,dye(g)*.42,step(max(q.x,q.y),0.)); }
  } else if(n==t.z){
    if(kind>1.5){
      // Shelves full of goods
      vec2 q=hit.xy/vec2(.36,.52); vec2 cell=floor(q), f=fract(q); float full=step(h21(cell+id),.86)*step(f.y,.35+.5*h21(cell*1.3+id))*step(.08,f.x)*step(f.x,.92)*step(hit.y,big.y*.72);
      vec3 goods=dye(h21(cell+id*5.)*.35+id); goods=mix(vec3(dot(goods,vec3(.33))),goods,.55)*(.35+.6*h21(cell*2.1+id)); c=mix(wall*.5,goods,full); c=mix(c,vec3(.3,.27,.24),step(.9,f.y));
    } else {
      vec4 k=thing(hit.xy,vec2(big.x*(.2+.6*e),1.),vec2(.45,1.05),mix(vec3(.42,.27,.15),vec3(.78),step(.5,g))); c=mix(c,k.rgb,k.a); // a door
      k=thing(hit.xy,vec2(big.x*fract(.72+.6*e),1.62),vec2(.42,.3),dye(a)*.6); c=mix(c,k.rgb,k.a*step(.35,g)); // a picture
    }
  } else c*=.86;
  // Furniture on two upright panes at different depths
  for(int i=0;i<2;i++){
    float z=depth*(i==0?.78:.46), at=(z-p.z)*inv.z; if(at>=n) continue;
    vec2 q=p.xy+dir.xy*at; float r=h11(id*5.3+float(i)*2.7); vec4 k=vec4(0.);
    if(kind>1.5) k=i==0?vec4(0.):thing(q,vec2(big.x*(.25+.5*r),.5),vec2(big.x*.2,.5),mix(vec3(.6,.56,.5),dye(r)*.6,.5));
    else if(kind>.5){ float bay=fract(q.x/1.9); k=thing(vec2(bay*1.9,q.y),vec2(.95,.72),vec2(.8,.04),vec3(.5,.42,.33)); vec4 s=thing(vec2(bay*1.9,q.y),vec2(.95,1.02),vec2(.3,.19),vec3(.05,.08,.12)); k=mix(k,s,s.a); }
    else if(i==0){ k=thing(q,vec2(big.x*(.3+.4*r),.42),vec2(1.,.42),dye(r+.1)*.45); vec4 s=thing(q,vec2(big.x*(.3+.4*r),.66),vec2(.86,.2),dye(r+.1)*.55); k=mix(k,s,s.a); }
    else {
      k=thing(q,vec2(big.x*(.2+.6*r),.62),vec2(.5,.04),vec3(.3,.19,.1)); float x=q.x-big.x*(.2+.6*r); vec4 s=thing(vec2(abs(x),q.y),vec2(.42,.3),vec2(.03,.3),vec3(.24,.15,.08)); k=mix(k,s,s.a);
      // Now and then a plant by the window
      vec2 v=q-vec2(big.x*(.85-.7*r),1.15); float leaf=step(length(v*vec2(1.,.75)),.3+.09*sin(atan(v.y,v.x)*9.))*step(.6,g); k=mix(k,vec4(.09,.2,.07,1.),leaf);
    }
    if(k.a>.5){ c=k.rgb; hit=vec3(q,z); n=at; bright=0.; }
  }
  // Daylight fades towards the back; lamps light all of it
  float day=(1.-uNight)*(.95*exp(-hit.z*(kind>1.5?.22:.38))+.08), corner=.72+.28*smoothstep(0.,.5,min(min(hit.x,big.x-hit.x),min(hit.y,big.y-hit.y)));
  return c*corner*(day*.62+lamp*(1.-.3*hit.z/depth))+bright*lamp;
}
#endif`;

/** Walls of windows, with rooms behind them. */
export function facadeMaterial() {
  return lit(new MeshStandardMaterial({ roughness: 0.8, metalness: 0 }), {
    key: 'facade',
    vertexPars: `attribute vec4 aWall; attribute vec3 aPaint; varying vec3 vAt, vFace, vEye; varying vec4 vWall; varying vec3 vSize; varying vec3 vPaint;`,
    vertex: /* glsl */`
      {
        vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vSize=size; vAt=position*size; vFace=normal; vWall=aWall; vPaint=aPaint;
        vec3 to=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz-cameraPosition;
        mat3 turn=mat3(modelMatrix)*mat3(instanceMatrix[0].xyz/size.x,instanceMatrix[1].xyz/size.y,instanceMatrix[2].xyz/size.z);
        vEye=to*turn;
      }`,
    fragmentPars: FACADE,
    color: /* glsl */`
    {
      gGlow=vec3(0.); gMetal=0.; gTilt=vec2(0.); gBump=vec2(0.); gAt=vAt.xy;
      float kind=vWall.x, seed=vWall.y, busy=vWall.z, base=vWall.w; float dist=length(vWorld-cameraPosition);
      vec3 paint=vPaint;
      if(vFace.y>.5||kind>6.5){
        gAt=(vFace.y>.5?vAt.xz:vAt.xy+vAt.z)/3.; vec4 k=relief(CONCRETE,gAt); vec3 kf=finish(CONCRETE,gAt).xyz; gBump=slope(k); gOpen=kf.x;
        diffuseColor.rgb=(kind>6.5?paint:vec3(.2,.2,.205))*(.55+.7*k.b); gRough=kf.y;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.86,.92),uSnow*step(.5,vFace.y)*.95);
      } else {
        bool side=abs(vFace.x)>.5;
        float u=side?vAt.z*-vFace.x:vAt.x*vFace.z; float width=side?vSize.z:vSize.x;
        vec3 e=normalize(side?vec3(vEye.z*-vFace.x,vEye.y,vEye.x*vFace.x):vec3(vEye.x*vFace.z,vEye.y,vEye.z*vFace.z));
        u+=width*.5; float v=vAt.y+vSize.y*.5+base;
        bool street=v<4.6&&base<1.;
        vec2 bay=kind<.5?vec2(1.55,3.7):kind<1.5?vec2(3.1,3.5):kind<2.5?vec2(2.7,3.3):kind<3.5?vec2(5.2,3.6):kind<4.5?vec2(2.5,3.1):kind<5.5?vec2(3.7,3.3):vec2(3.1,3.);
        bay.x=width/max(1.,floor(width/bay.x+.5));
        if(street) bay=vec2(width/max(1.,floor(width/5.4+.5)),4.6);
        else v-=base<1.?4.6:0.;
        vec2 id=floor(vec2(u,v)/bay), f=fract(vec2(u,v)/bay);
        vec4 lo,open; // window: left, bottom, right, top
        if(street) open=vec4(.05,.06,.95,.74);
        else if(kind<.5) open=vec4(.03,.02,.97,.98);
        else if(kind<1.5) open=vec4(.27,.2,.73,.82);
        else if(kind<2.5) open=vec4(.24,.22,.76,.78);
        else if(kind<3.5) open=vec4(.0,.36,1.,.88);
        else if(kind<4.5) open=vec4(.16,.16,.84,.84);
        else if(kind<5.5) open=vec4(.28,.18,.72,.8);
        // Every third column of a block of flats has balconies
        bool flats=kind>5.5, balcony=flats&&!street&&mod(id.x+floor(seed*3.),3.)<.5;
        if(flats&&!street) open=balcony?vec4(.05,.3,.95,.88):vec4(.24,.26,.76,.8);
        vec2 aa=fwidth(vec2(u,v)/bay)*.75+1e-4;
        vec2 in0=smoothstep(open.xy-aa,open.xy+aa,f)*(1.-smoothstep(open.zw-aa,open.zw+aa,f));
        // Far away the windows shrink to an even mix
        float blur=smoothstep(.35,.9,max(aa.x,aa.y)); vec2 span=open.zw-open.xy;
        float pane=mix(in0.x*in0.y,span.x*span.y,blur);
        float cellId=h21(id+seed*91.7);
        vec4 m=texture2D(tMacro,vec2(u,v)/vec2(24.,48.)+seed);
        // What the wall is made of
        bool bricks=kind>1.5&&kind<2.5, boards=kind>3.5&&kind<4.5, stucco=kind>4.5; float near=smoothstep(95.,18.,dist);
        gAt=vec2(u,v)/(bricks||boards?2.:stucco?2.6:3.); float made=bricks?BRICK:boards?WOOD:stucco?PLASTER:CONCRETE;
        vec4 k=relief(made,gAt);
        #ifdef LITE
          vec3 kf=vec3(1.,.8,smoothstep(.2,.4,k.b));
        #else
          vec3 kf=finish(made,gAt).xyz;
        #endif
        vec3 wall=paint*(.5+k.b*.75)*(.72+.5*m.r); gRough=kf.y;
        if(bricks) wall=mix(vec3(.36,.34,.31)*(.4+k.b),paint*(.35+1.3*k.b)*(.72+.5*m.r),kf.z);
        else if(boards) wall=paint*(.25+1.6*k.b)*(.72+.5*m.r);
        else if(kind<.5){ wall=paint*.55; gRough=.35; gMetal=.4; }
        if(street) wall=mix(vec3(.12,.12,.125),paint*.7,step(.8,f.y));
        if(flats&&!street){
          float near2=1.-blur; float hue=h11(seed*71.);
          if(balcony){
            float rail=step(f.y,.3)*step(.02,f.y); vec3 front=hue<.4?paint*1.12:hue<.7?vec3(.62,.63,.62):paint*vec3(.62,.6,.58);
            float bars=hue<.4?1.:mix(.78,.55+.45*step(.5,fract(f.x*bay.x*7.)),smoothstep(60.,25.,dist)); wall=mix(wall,front*mix(1.,bars,near2),rail*.9);
            wall*=1.-.45*smoothstep(.86,.9,f.y)*step(f.y,.985)*near2;
          } else {
            // White frames, and air conditioners under some windows
            vec2 q=abs(vec2(f.x-.5,f.y-.53)*bay)-vec2(.92,.93); wall=mix(wall,vec3(.7),smoothstep(.02,-.02,max(q.x,q.y))*near2*.8);
            vec2 a=abs((f-vec2(.7,.12))*bay)-vec2(.4,.26); float unit=smoothstep(.02,-.02,max(a.x,a.y))*step(.72,h11(cellId*43.))*near2;
            wall=mix(wall,vec3(.66,.66,.63)*(.75+.25*step(.2,length((f-vec2(.66,.12))*bay))),unit);
          }
        }
        // Sills, ledges and shade under each floor
        if(!street&&kind>.5){
          float ledge=smoothstep(.05,.0,abs(f.y-.03))*(1.-blur); wall*=1.+.22*ledge;
          float under=smoothstep(open.y-.05,open.y,f.y)*step(f.y,open.y)*in0.x; wall*=1.+under*.3;
        }
        // At night each room is lit or not; shops nearly always
        float lampOn=step(1.-busy*(street?2.4:1.),h21(id*1.7+seed*37.));
        float floorLit=step(.86,h21(vec2(id.y,seed*13.)))*step(id.y,60.)*step(kind,.5); lampOn=max(lampOn,floorLit*step(.2,cellId));
        vec3 warm=mix(vec3(1.,.66,.34),vec3(.78,.9,1.),step(.68,h11(cellId*51.+seed)));
        vec3 inside=vec3(.05,.055,.06);

#ifndef LITE
        if(dist<170.){
          vec2 q=clamp((f-open.xy)/span,0.,1.); inside=room(q,e,street?7.:kind<.5||(kind>2.5&&kind<3.5)?6.5:4.4,span*bay,cellId+seed,lampOn*mix(street?.55:.22,1.,uNight),street?2.:kind<.5||(kind>2.5&&kind<3.5)?1.:0.);
          float has=h11(cellId*17.), low=h11(cellId*29.);
          if(!street&&has>.45){
            // Blinds from above, or curtains from the sides
            float cloth=has>.78?step(1.-low*.7,q.y):step(.5-(.1+low*.2),abs(q.x-.5)); vec3 dyed=mix(vec3(.66,.63,.56),mix(vec3(.7),dye(low),.35),step(.6,h11(cellId*41.)));
            float folds=has>.78?.86+.14*sin(q.y*bay.y*42.):.82+.18*sin(q.x*bay.x*34.);
            inside=mix(inside,dyed*folds*mix(.42,.8,max(lampOn*uNight,.35*(1.-uNight))),cloth);
          }
          inside=mix(inside,mix(vec3(.13,.13,.125),vec3(.42,.4,.37),lampOn*uNight),smoothstep(120.,170.,dist));
        } else
#else
        // No furniture, but blinds and curtains
        float low=h11(cellId*29.); vec2 q=clamp((f-open.xy)/span,0.,1.); float cloth=dist<170.&&!street&&cellId>.45?step(.5-(.1+low*.2),abs(q.x-.5)):0.;
        if(cloth>0.) inside=vec3(.66,.63,.56)*mix(.42,.8,max(lampOn*uNight,.35*(1.-uNight))); else
#endif
        inside=mix(vec3(.13,.13,.125)*(1.-uNight*.6),vec3(.42,.4,.37),lampOn*uNight);
        vec3 tint=kind<.5?paint*1.5:vec3(.8,.9,.92);
        gGlow=inside*warm*tint*lampOn*uNight*(street?1.5:1.4)*pane*(.5+cellId);
        // A strip of light over the shops
        if(street) gGlow+=warm*smoothstep(.03,0.,abs(f.y-.79))*uNight*1.6;
        float frame=(1.-smoothstep(0.,.02,min(min(f.x-open.x,open.z-f.x)*bay.x,min(f.y-open.y,open.w-f.y)*bay.y)-.06))*pane*(1.-blur);
        vec3 glassy=mix(inside*(1.-uNight),kind<.5?paint*.2:vec3(.02,.026,.03),kind<.5?(street?.12:.55):street?.08:.2);
        gBump=slope(k)*(1.-pane)*near*(kind<.5||street?.3:1.); gOpen=mix(1.,kf.x,(1.-pane)*near);
        diffuseColor.rgb=mix(wall,mix(glassy,vec3(.05),frame),pane);
        gRough=mix(gRough,mix(.07,.4,frame),pane); gMetal=mix(gMetal,0.,pane);
        gTilt=(vec2(h11(cellId*7.),h11(cellId*13.))-.5)*.035*pane*(1.-frame);
        diffuseColor.rgb*=1.-.25*uWet*(1.-pane);
        gGlow*=1.-frame;
      }
    }`,
    surface: 'roughnessFactor=gRough; metalnessFactor=gMetal;',
    normal: 'normal=normalize(tilted(normal,gAt,gBump)+vec3(gTilt,0.));',
    emissive: 'totalEmissiveRadiance+=gGlow;',
    liteLit: 'if(gRough<.2){ vec3 v=normalize(vWorld-cameraPosition); float k=1.-clamp(-dot(v,N),0.,1.); extra=mirrorOf(reflect(v,N),.1)*(.05+.95*k*k*k*k*k); }'
  });
}

export interface CityMaterials {
  facade: Material;
  prop: Material;
  sign: Material;
}

const unitBox = new BoxGeometry(1, 1, 1);

const NEON_WORDS = ['BAR', 'CAFE', 'HOTEL', 'DINER', 'RAMEN', 'PIZZA', 'CINEMA', 'MOTEL', 'JAZZ', 'ARCADE', 'BOWLING', 'THEATRE', 'KARAOKE'];
/** Letters as lines on a grid of 3 by 5 points, x and y of each corner. */
const NEON_LETTERS: Record<string, string[]> = {
  A: ['001420', '0222'], B: ['0004142312', '0212212000'], C: ['24040020'], D: ['00041423211000'],
  E: ['24040020', '0212'], F: ['240400', '0212'], G: ['240400202212'], H: ['0004', '2024', '0222'], I: ['1014'], J: ['2421100001'],
  K: ['0004', '240220'], L: ['040020'], M: ['0004122420'], N: ['00042024'], O: ['0004242000'], P: ['0004242202'], R: ['0004242202', '0220'],
  T: ['0424', '1014'], W: ['0400122024'], Z: ['04240020']
};

/** One letter of bent glass tube, on both faces of a sign. */
function neonLetter(b: Builder, letter: string, y: number, high: number) {
  const strokes = NEON_LETTERS[letter] ?? [];
  for (const face of [-1, 1]) {
    for (const stroke of strokes) {
      const at = (i: number): [number, number, number] => [
        (Number(stroke[i]) / 2 - 0.5) * high * 0.68 * face, y + (Number(stroke[i + 1]) / 4 - 0.5) * high, 0.2 * face
      ];
      for (let i = 2; i + 1 < stroke.length; i += 2) b.bar(at(i - 2), at(i), 0.045, 5);
    }
  }
}

/** Buildings, street furniture and signs along one stretch of a town. */
export class CityBlock {
  readonly group = new Group();
  readonly trees: FixedPlant[] = [];
  private readonly matrices: Matrix4[] = [];
  private readonly walls: number[] = [];
  private readonly paints: number[] = [];
  private readonly props = new Builder();
  private readonly signs = new SignBuilder();
  private readonly origin = new Vector3();

  constructor(private readonly strand: Strand, from: number, city: City, materials: CityMaterials) {
    const visit = strand.route.visits[strand.route.visits.length - 1];
    const start = strand.path.frame(from);
    this.origin.set(start.x, 0, start.z);
    this.group.position.copy(this.origin);
    const theme = THEMES[city.theme];
    const random = randomFrom(Math.floor(from) * 31 + visit.slot * 977);
    const middle = (visit.rampInEndS + visit.cityEndS) / 2;

    for (const [a, b] of [[from, from + CHUNK_LENGTH / 2 - 11], [from + CHUNK_LENGTH / 2 + 11, from + CHUNK_LENGTH]]) {
      for (const side of [1, -1]) {
        const edge = side > 0 ? 9.6 + 6 : -OPPOSING_OUTER + 6;
        for (let rank = 0; rank < 4; rank++) {
          let s = a + (rank ? random() * 8 : 0.5);
          while (s < b - 7) {
            const width = Math.min(b - s, 14 + random() * (rank ? 26 : 16));
            if (b - s - width < 8 && rank === 0) this.building(theme, s, b, side, edge, rank, middle, random);
            else this.building(theme, s, s + width, side, edge, rank, middle, random);
            if (b - s - width < 8) break;
            s += width + (rank ? random() * 12 + 2 : random() < 0.25 ? 3 : 0.4);
          }
        }
      }
    }
    this.street(theme, from, random);

    if (this.matrices.length) {
      const mesh = new InstancedMesh(unitBox.clone(), materials.facade, this.matrices.length);
      this.matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.geometry.setAttribute('aWall', new InstancedBufferAttribute(new Float32Array(this.walls), 4));
      mesh.geometry.setAttribute('aPaint', new InstancedBufferAttribute(new Float32Array(this.paints), 3));
      mesh.computeBoundingSphere();
      mesh.renderOrder = ORDER.building;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    for (const [builder, material] of [[this.props, materials.prop], [this.signs, materials.sign]] as const) {
      if (builder instanceof Builder ? !builder.vertexCount : builder.isEmpty) continue;
      const mesh = new Mesh(builder.build(), material);
      mesh.renderOrder = ORDER.prop;
      mesh.castShadow = builder === this.props;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private place(s: number, d: number, up: number): [number, number, number] {
    const p = this.strand.path.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - this.origin.x, p.y, p.z - this.origin.z];
  }

  /** A box standing on `base` metres above the street. */
  private box(s: number, d: number, base: number, w: number, h: number, deep: number, kind: number, color: number, seed: number, busy: number) {
    const f = this.strand.path.frame(s);
    const [x, , z] = this.place(s, d, 0);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -f.heading);
    const below = base < 0.5 ? 1.5 : 0;
    this.matrices.push(new Matrix4().compose(new Vector3(x, f.y + base + h / 2 - below / 2, z), turn, new Vector3(deep, h + below, w)));
    this.walls.push(kind, seed, busy, base < 0.5 ? -below : base);
    const c = new Color(color);
    this.paints.push(c.r, c.g, c.b);
  }

  private building(theme: Theme, s0: number, s1: number, side: number, edge: number, rank: number, middle: number, random: () => number) {
    const s = (s0 + s1) / 2;
    const width = s1 - s0;
    const heart = Math.exp(-(((s - middle) / 430) ** 2));
    const isTower = random() < theme.towers * (0.25 + 0.75 * heart) * (rank === 0 ? 0.55 : 1.1) && width > 13;
    const [low, high] = isTower ? theme.high : theme.low;
    let height = low + (high - low) * Math.pow(random(), 1.3) * (0.45 + 0.55 * heart) + rank * 5;
    const deep = rank === 0 ? 15 + random() * 11 : 18 + random() * 18;
    const near = edge + [0.4 + random() * 1.4, 36, 78, 128 + random() * 24][rank];
    const d = side * (near + deep / 2);
    // Keep out of a street that curves towards the building
    let r = random();
    const kind = (theme.walls.find(([, share]) => (r -= share) < 0) ?? theme.walls[0])[0];
    const colors = theme.colors[kind];
    const color = colors[Math.floor(random() * colors.length)];
    const seed = random();
    const busy = 0.16 + random() * 0.3;
    const add = (base: number, w: number, h: number, dp: number, k = kind, c = color, ds = 0, dd = 0) =>
      this.box(s + ds, d + dd, base, w, h, dp, k, c, seed, busy);

    if (isTower) {
      const podium = 9 + random() * 8;
      add(0, width, podium, deep, kind === GLASS ? STONE : kind, kind === GLASS ? 0x8c8a86 : color);
      const w = Math.min(width * 0.82, 30), dp = Math.min(deep * 0.86, 30);
      const steps = random() < 0.5 ? 1 : 2 + Math.floor(random() * 2);
      let base = podium;
      let shrink = 1;
      for (let k = 0; k < steps; k++) {
        const h = ((height - podium) / steps) * (k === 0 && steps > 1 ? 1.25 : 1);
        add(base, w * shrink, h, dp * shrink);
        base += h;
        shrink *= 0.76;
      }
      height = base;
      const top = w * (steps > 1 ? shrink / 0.76 : 1);
      add(base, top * 0.62, 4.2, Math.min(dp * 0.6, top * 0.6), PLAIN, 0x55585c);
      if (random() < 0.6) {
        const [x, y, z] = this.place(s, d, height + 4);
        const mast = 10 + random() * height * 0.14;
        this.props.use({ color: 0x9aa0a6, rough: 0.4, metal: 0.8 }).at(x, y, z, (b) => b.post(0.55, 0.08, mast, 6));
        this.props.use({ color: 0xff2a1f, glow: -14 }).at(x, y + mast, z, (b) => b.box(0.9, 0.9, 0.9, 0.2));
      }
      if (random() < 0.55) this.crownLight(theme, s, d, w * 0.98, dp * 0.98, podium + (height - podium) * 0.985 - 0.8, random);
    } else {
      add(0, width, height, deep);
      if (theme === THEMES.alpine) this.gable(s, d, height, width, deep, random() < 0.5 ? 0x3a3f42 : 0x4a2f22);
      else {
        add(height, width, 0.9, 0.5, PLAIN, color, 0, -side * (deep / 2 - 0.25));
        for (let k = 0; k < 2 + random() * 3; k++) {
          add(height, 2 + random() * 3, 1.4 + random() * 1.8, 2 + random() * 3, PLAIN, 0x777a7d, (random() - 0.5) * width * 0.7, (random() - 0.5) * deep * 0.6);
        }
      }
    }
    if (rank === 0) this.front(theme, s, side, near, width, Math.min(height, 40), random);
  }

  /** A line of coloured light around the top of a tower. */
  private crownLight(theme: Theme, s: number, d: number, w: number, dp: number, up: number, random: () => number) {
    const color = theme.neon[Math.floor(random() * theme.neon.length)];
    const [x, y, z] = this.place(s, d, up);
    const turn = -this.strand.route.getHeading(s);
    this.props.use({ color, rough: 0.4, glow: -5 }).at(x, y, z, (b) => {
      for (const k of [-1, 1]) {
        b.at((k * dp) / 2, 0, 0, () => b.box(0.5, 0.45, w + 0.6));
        b.at(0, 0, (k * w) / 2, () => b.box(dp + 0.6, 0.45, 0.5));
      }
    }, 0, turn);
  }

  private gable(s: number, d: number, height: number, width: number, deep: number, color: number) {
    const [x, y, z] = this.place(s, d, height);
    const rise = deep * 0.42;
    const w = width / 2 + 0.7, h = deep / 2 + 0.9;
    this.props.use({ color, rough: 0.75, grain: 0.7 }).at(x, y, z, (b) => {
      b.face([h, -0.5, w], [h, -0.5, -w], [0, rise, -w], [0, rise, w]);
      b.face([-h, -0.5, -w], [-h, -0.5, w], [0, rise, w], [0, rise, -w]);
      b.use({ color: 0x7a4f2e, rough: 0.8, grain: 0.7 });
      b.face([-h + 0.9, 0, w - 0.7], [h - 0.9, 0, w - 0.7], [0, rise - 0.5, w - 0.7], [0, rise - 0.5, w - 0.7]);
      b.face([h - 0.9, 0, -w + 0.7], [-h + 0.9, 0, -w + 0.7], [0, rise - 0.5, -w + 0.7], [0, rise - 0.5, -w + 0.7]);
    }, 0, -this.strand.route.getHeading(s));
  }

  /** Awnings, projecting signs and billboards on the street side. */
  private front(theme: Theme, s: number, side: number, near: number, width: number, height: number, random: () => number) {
    const color = theme.neon[Math.floor(random() * theme.neon.length)];
    const turn = -this.strand.route.getHeading(s);
    const [x, y, z] = this.place(s, side * near, 0);
    this.props.at(x, y, z, (b) => {
      if (random() < 0.7) {
        const cloth = [0x7c2d22, 0x23423a, 0x2a3d59, 0xb08a3c, 0x4a4a4a][Math.floor(random() * 5)];
        b.use({ color: cloth, rough: 0.85 }).at(-side * 0.8, 3.5, 0, () => b.box(1.7, 0.1, width * 0.78), 0, 0, side * 0.24);
      }
      if (random() < theme.ads * 0.6 && height > 14) {
        const tall = 5 + random() * Math.min(12, height - 10);
        const along = (random() - 0.5) * width * 0.6;
        b.at(-side * 0.75, 6.5 + tall / 2, along, () => {
          b.use({ color: 0x16181c, rough: 0.5 }).box(1.1, tall, 0.34);
          b.use({ color, rough: 0.4, glow: -4.5 });
          for (const k of [-1, 1]) {
            b.at(k * 0.5, 0, 0, () => b.box(0.1, tall + 0.14, 0.4));
            b.at(0, (k * tall) / 2, 0, () => b.box(1.1, 0.1, 0.4));
          }
          const words = NEON_WORDS.filter((word) => word.length * 1.05 < tall);
          const word = words[Math.floor(random() * words.length)] ?? 'BAR';
          const step = tall / word.length;
          for (let k = 0; k < word.length; k++) neonLetter(b, word[k], tall / 2 - (k + 0.5) * step, Math.min(0.8, step * 0.72));
        });
      }
    }, 0, turn);
    if (random() < theme.ads && height > 12 && width > 11) {
      const w = Math.min(width * 0.75, 13), h = w / 2;
      const up = 7 + random() * Math.max(0, height - 9 - h);
      const off = side * (near - 0.45);
      const corners = side > 0
        ? [this.place(s + w / 2, off, up), this.place(s - w / 2, off, up), this.place(s - w / 2, off, up + h), this.place(s + w / 2, off, up + h)]
        : [this.place(s - w / 2, off, up), this.place(s + w / 2, off, up), this.place(s + w / 2, off, up + h), this.place(s - w / 2, off, up + h)];
      this.signs.add(SIGNS.ad(random() * SIGNS.ads), corners, 1.5);
      const [bx, by, bz] = this.place(s, side * (near - 0.2), up + h / 2);
      this.props.use({ color: 0x202327, rough: 0.6 }).at(bx, by, bz, (b) => b.box(0.4, h + 0.4, w + 0.4, 0.05), 0, turn);
    }
  }

  private street(theme: Theme, from: number, random: () => number) {
    for (let s = from + 8; s < from + CHUNK_LENGTH; s += 16) {
      if (Math.abs(s - from - CHUNK_LENGTH / 2) < 12 || this.strand.route.getHighwayTunnelAt(s)) continue;
      for (const d of [9.6 + 2.6, OPPOSING_OUTER - 2.6]) {
        const p = this.strand.path.point(s, d, 0.1, { x: 0, y: 0, z: 0 });
        const name = theme.trees[Math.floor(random() * theme.trees.length)];
        this.trees.push({ ...p, name, size: name === 'palm' ? 0.75 + random() * 0.2 : 0.42 + random() * 0.12 });
        const [x, y, z] = this.place(s, d, 0.2);
        this.props.use({ color: 0x4b3a2c, rough: 0.95 }).at(x, y, z, (b) => b.box(1.5, 0.05, 1.5));
      }
    }
    // Traffic lights over the crossing, green for us
    const at = from + CHUNK_LENGTH / 2 + 7.5;
    if (this.strand.route.getHighwayTunnelAt(at)) return;
    const [x, y, z] = this.place(at, 9.6 + 0.9, 0.2);
    this.props.at(x, y, z, (b) => {
      b.use({ color: 0x30353a, rough: 0.5, metal: 0.6 }).post(0.16, 0.1, 6.6, 8).bar([0, 6.3, 0], [-13.5, 6.7, 0], 0.08, 6);
      for (const across of [-4.5, -8.2, -12]) {
        b.at(across, 6.15, 0.05, () => {
          b.use({ color: 0x17191b, rough: 0.6 }).box(0.4, 1.12, 0.3, 0.04);
          [0x451010, 0x443708, 0x35ffa0].forEach((color, k) => {
            b.use({ color, rough: 0.3, glow: k === 2 ? 3 : 0 }).at(0, 0.34 - k * 0.34, 0.16, () => b.box(0.24, 0.24, 0.04, 0.02));
          });
        });
      }
    }, 0, -this.strand.route.getHeading(at));
  }

  dispose() {
    this.group.removeFromParent();
    for (const child of this.group.children) if (child instanceof Mesh) child.geometry.dispose();
  }
}


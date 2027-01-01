import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Vector4, type BufferGeometry } from 'three';
import { Builder, type Point2 } from '../render/Builder';
import { lit, ORDER } from '../render/shared';
import { buildSpokes, type RimDesign } from './rims';

const RUBBER = { color: 0x121314, rough: 0.9 };

/**
 * A wheel of radius 1 and width 1, turning about x, with its outside towards +x. The spokes are
 * painted by the shader, which can smear them when the wheel spins fast.
 */
function wheelGeometry(sides: number, rim?: RimDesign): BufferGeometry {
  const b = new Builder();
  if (rim) {
    // A wheel with the rim of a real car, its spokes standing in front of the brake
    const { size: s } = rim;
    const tyre: Point2[] = [[s - 0.03, -0.46], [s + 0.05, -0.5], [0.92, -0.485], [0.968, -0.45], [0.994, -0.37], [1, 0], [0.994, 0.37], [0.968, 0.45], [0.92, 0.487], [s + 0.075, 0.5], [s + 0.012, 0.47]];
    b.at(0, 0, 0, () => {
      b.use(RUBBER).lathe(tyre, sides);
      b.use({ color: 0xffffff, rough: 0.22, metal: 0.95, grain: 2 }).lathe([[s + 0.012, 0.465], [s + 0.006, 0.492], [s - 0.012, 0.492], [s - 0.03, 0.44], [s - 0.045, 0.3], [s - 0.05, -0.1]], sides);
      b.use({ color: 0x0c0c0d, rough: 0.9 }).lathe([[0, -0.4], [s - 0.03, -0.46]], sides);
      // The brake disc with its caliper, and a haze in place of the spokes at speed
      b.use({ color: 0xffffff, rough: 0.4, metal: 0.8, grain: 5 }).lathe([[s - 0.05, -0.02], [0, -0.02]], sides, true);
    }, 0, 0, -Math.PI / 2);
    buildSpokes(b, rim, sides > 30);
    return b.build();
  }
  // Outline as [radius, distance outwards]
  const tyre: Point2[] = [[0.62, -0.46], [0.74, -0.5], [0.9, -0.485], [0.965, -0.44], [0.995, -0.34], [1, 0], [0.995, 0.34], [0.965, 0.44], [0.9, 0.485], [0.74, 0.5], [0.685, 0.485]];
  b.at(0, 0, 0, () => {
    b.use(RUBBER).lathe(tyre, sides);
    b.use({ color: 0xffffff, rough: 0.25, metal: 0.9, grain: 2 }).lathe([[0.685, 0.485], [0.67, 0.5], [0.645, 0.47], [0.62, 0.3]], sides);
    // The face with the spokes, a little hollow
    b.use({ color: 0xffffff, rough: 0.3, metal: 0.8, grain: 1 }).lathe([[0.645, 0.44], [0.4, 0.36], [0.16, 0.36], [0.1, 0.4], [0, 0.41]], sides);
    b.use({ color: 0x0c0c0d, rough: 0.9 }).lathe([[0, -0.4], [0.62, -0.46]], sides);
  }, 0, 0, -Math.PI / 2);
  return b.build();
}

/** Spokes drawn at an angle and distance from the hub, blurred by how fast the wheel turns. */
const SPOKES = /* glsl */`
varying vec3 vP; varying vec4 vSurface; varying vec3 vColour; varying vec3 vRim; varying vec3 vSpin; varying vec2 vUp; uniform vec4 uRim;
float gR, gM; vec2 gBump, gAt;
float bars(float a, float n, float width, float blur){
  float x=abs(fract(a*n/6.28318+.5)-.5)/n*6.28318; float w=fwidth(a)+.012;
  float share=clamp(width*2.*n/6.28318,0.,1.);
  return mix(1.-smoothstep(width-w,width+w,x),share,blur);
}`;

const FACE = /* glsl */`
{
  gR=vSurface.x; gM=vSurface.y; gBump=vec2(0.); gAt=vP.xy; diffuseColor.rgb=vColour; float grain=vSurface.w;
  if(grain>4.5){
    // Behind the spokes. The caliper stays where it is while the disc turns
    float r=length(vP.yz), a=atan(vP.z,vP.y)-atan(vUp.y,vUp.x); a=mod(a*vSpin.z+3.14159,6.28318)-3.14159;
    float edge=uRim.w*.86; float disc=smoothstep(edge+.012,edge,r)*smoothstep(.24,.26,r); float holes=smoothstep(.02,.012,length(vec2(fract(r*11.)-.5,(fract(a*4.+floor(r*11.)*.37)-.5)*r*2.2)*.09));
    vec3 behind=mix(vec3(.009),vec3(.23,.225,.22)*(.85+.15*sin(r*170.)),disc); behind*=1.-.75*holes*disc*(1.-vSpin.x);
    float cal=smoothstep(.5,.47,abs(a-1.25))*smoothstep(uRim.w*.52,uRim.w*.54,r)*smoothstep(uRim.w*.98,uRim.w*.95,r);
    float haze=vSpin.x*.42*smoothstep(uRim.w,uRim.w*.9,r); behind=mix(behind,uRim.rgb*(.8+.3*smoothstep(.35,.2,abs(a-1.25))),cal);
    diffuseColor.rgb=mix(behind,vRim*.6,haze); gR=mix(mix(.6,.3,disc),.35,cal); gM=mix(disc*.85*(1.-cal),.7,haze);
  }
  else if(grain>2.5){ if(vSpin.x>.55) discard; diffuseColor.rgb=grain>3.5?vColour:vRim; gAt=vP.yz*1.6; vec4 metal=relief(STEEL,gAt); gBump=slope(metal)*.25; gR=vSurface.x*(.8+.4*metal.z); }
  else if(grain>1.5) diffuseColor.rgb=vRim;
  else if(grain>.5){
    float r=length(vP.yz), a=atan(vP.z,vP.y); float blur=vSpin.x, style=vSpin.y; float side=vSpin.z;
    float spoke;
    if(style<.5){ float w=mix(.2,.115,smoothstep(.15,.6,r)); spoke=bars(a,5.,w,blur); spoke*=1.-.75*bars(a,5.,w*.42,blur)*smoothstep(.34,.42,r); }
    else if(style<1.5) spoke=max(bars(a+.16*r,10.,.05+.03*(1.-r),blur),smoothstep(.58,.6,r));
    else if(style<2.5){ float w=.075/max(r,.2)*.55; spoke=max(bars(a+.2,7.,w,blur),bars(a-.2+.2*(1.-r),7.,w,blur)); }
    else if(style<3.5) spoke=1.-(1.-bars(a+.3,5.,.35,blur))*smoothstep(.3,.36,r)*smoothstep(.56,.5,r)*.9; // steel or trim
    else spoke=1.-bars(a,10.,.12,blur)*smoothstep(.36,.38,r)*smoothstep(.54,.52,r); // lorry
    spoke=max(spoke,smoothstep(.2,.18,r)); spoke=max(spoke,smoothstep(.6,.625,r));
    gAt=vP.yz*1.6; vec4 metal=relief(STEEL,gAt); gBump=slope(metal)*.4*(1.-blur);
    // Behind them: the brake disc and its caliper
    float disc=smoothstep(.55,.53,r)*smoothstep(.2,.22,r); vec3 behind=mix(vec3(.012),vec3(.2,.19,.185)*(.8+.2*sin(r*160.)),disc);
    float caliper=smoothstep(.5,.4,abs(a*side-1.1))*smoothstep(.28,.3,r)*smoothstep(.57,.55,r)*(1.-blur*.0);
    behind=mix(behind,style>2.5?vec3(.05):vec3(.45,.03,.02),caliper*step(.5,abs(vSpin.z)));
    diffuseColor.rgb=mix(behind,vRim*(.75+.35*smoothstep(.1,.6,r))*(.8+.36*metal.z),spoke); gR=mix(.38+.3*metal.z,(style>2.5?.45:.22)*(.7+.6*metal.z),spoke); gM=mix(disc*.7,style>2.5?.5:.9,spoke);
    float nut=step(3.5,style)<.5?bars(a,5.,.09,blur)*smoothstep(.02,.012,abs(r-.12)):bars(a,10.,.05,blur)*smoothstep(.035,.02,abs(r-.28));
    diffuseColor.rgb*=1.-.6*nut;
  } else if(length(vP.yz)>.93&&vColour.r<.05){
    // The tread, smeared round when the wheel spins
    gAt=vec2(vP.x+.5,atan(vP.z,vP.y)*1.591549*.999); vec4 t=relief(RUBBER,gAt); vec3 tf=finish(RUBBER,gAt).xyz; float still=1.-vSpin.x;
    diffuseColor.rgb*=mix(1.,.45+1.1*t.z,.3+.7*still); gR=tf.y; gOpen=mix(1.,tf.x,still); gBump=slope(t)*vec2(1.,still);
  } else if(vP.x>.3){
    // Writing on the tyre wall, as a fine pattern
    float r=length(vP.yz), a=atan(vP.z,vP.y); diffuseColor.rgb*=1.+.5*step(.76,r)*step(r,.84)*step(.55,fract(a*9.))*step(fract(a*.95),.4)*(1.-vSpin.x);
  }
}`;

export const RIM = { sport: 0, multi: 1, twin: 2, steel: 3, truck: 4 } as const;

const WHEEL_STYLES: Record<string, number> = {
  hatchback: RIM.steel, sedan: RIM.multi, wagon: RIM.twin, suv: RIM.sport, pickup: RIM.steel, van: RIM.steel, taxi: RIM.steel, police: RIM.steel,
  coupe: RIM.twin, semi: RIM.truck, bus: RIM.truck, big_rig: RIM.truck, supercar: RIM.twin, hypercar: RIM.multi, prototype: RIM.multi, gt3: RIM.twin,
  ev_hyper: RIM.sport, rally_hatch: RIM.sport, jdm_coupe: RIM.sport, muscle: RIM.sport, player_gt: RIM.twin, gt_v8: RIM.multi, drift_coupe: RIM.multi,
  sport_suv: RIM.twin, sport_pickup: RIM.sport,
  sahin: RIM.steel,
  supra: RIM.twin
};
export const rimStyle = (id: string) => WHEEL_STYLES[id] ?? 0;

/** All wheels of a group of cars, drawn at once. */
export class Wheels {
  readonly mesh: InstancedMesh;
  private readonly rim: InstancedBufferAttribute;
  private readonly spin: InstancedBufferAttribute;
  count = 0;

  constructor(readonly capacity: number, sides: number, rimDesign?: RimDesign) {
    const geometry = wheelGeometry(sides, rimDesign);
    geometry.setAttribute('aColour', geometry.getAttribute('color') as BufferAttribute);
    geometry.deleteAttribute('color');
    this.rim = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.spin = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.rim.setUsage(DynamicDrawUsage);
    this.spin.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aRim', this.rim);
    geometry.setAttribute('aSpin', this.spin);
    const brake = new Color(rimDesign?.brake ?? 0x3a3d40);
    const material = lit(new MeshStandardMaterial(), {
      key: 'wheel',
      uniforms: { uRim: { value: new Vector4(brake.r, brake.g, brake.b, rimDesign?.size ?? 0.7) } },
      vertexPars: 'attribute vec4 aSurface; attribute vec3 aColour, aRim, aSpin; varying vec3 vP; varying vec4 vSurface; varying vec3 vColour, vRim, vSpin; varying vec2 vUp;',
      vertex: 'vP=position; vSurface=aSurface; vColour=aColour; vRim=aRim; vSpin=aSpin; { mat3 R=mat3(instanceMatrix); vUp=vec2(R[1].y,R[2].y); }',
      fragmentPars: SPOKES,
      color: FACE,
      normal: 'normal=tilted(normal,gAt,gBump);',
      surface: 'roughnessFactor=gR*(1.-.4*uWet); metalnessFactor=gM;',
      liteLit: 'if(gM>.1){ vec3 d=reflect(normalize(vWorld-cameraPosition),N); extra=diffuseColor.rgb*mirrorOf(d,gR)*gM; diffuseColor.rgb*=1.-gM; }'
    });
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ORDER.car;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  /**
   * @param e a matrix with the wheel's place, already turned and scaled
   * @param blur 0 when the spokes can be told apart, 1 when they are one haze
   */
  add(e: ArrayLike<number>, rim: { r: number; g: number; b: number }, blur: number, style: number, side: number) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.mesh.instanceMatrix.array.set(e, i * 16);
    this.rim.setXYZ(i, rim.r, rim.g, rim.b);
    this.spin.setXYZ(i, blur, style, side);
  }

  begin() {
    this.count = 0;
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const attribute of [this.mesh.instanceMatrix, this.rim, this.spin]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

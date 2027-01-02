import { DoubleSide, Mesh, ShaderMaterial, Vector4 } from 'three';
import { clamp } from '../core/math';
import { Builder } from '../render/Builder';
import { SAFE_GLSL } from '../render/glsl';
import { shared } from '../render/shared';
import type { Glass } from './glass';
import { sheet } from './sheet';

/** Where each wiper turns, how long it is, and how far it swings. In metres on the glass from its lower middle. */
export interface WiperPlan {
  pivots: [number, number];
  lengths: [number, number];
  swing: number;
}

/** Raindrops on the glass in front of the driver, and the clear fans that the wipers leave. */
export class Windscreen {
  readonly mesh: Mesh;
  /** Seconds since the blades last set off and how long they take there and back, and the same for the time before that. */
  readonly wipe = { value: new Vector4(99, 1, 999, 1) };
  /** How far the wind has pushed the drops up the glass. */
  readonly drift = { value: 0 };
  readonly rush = { value: 0 };
  private readonly amount = { value: 0 };
  private wanted = 0;
  private readonly snow = { value: 0 };

  constructor(glass: Glass, plan: WiperPlan) {
    const b = new Builder();
    b.use({ color: 0xffffff });
    const rows = 12, cols = 17, [, y0, z0] = glass(0, 0), [, y1, z1] = glass(0, 1);
    const height = Math.hypot(y1 - y0, z1 - z0), uv: number[] = [];
    sheet(b, rows, cols, (i, j) => {
      const v = i / (rows - 1), [x, y, z] = glass((j / (cols - 1)) * 2 - 1, v);
      uv.push(x, v * height);
      return [x, y + 0.004, z];
    });
    // The surface colour is not needed here: its place carries the coordinates on the glass
    uv.forEach((x, k) => { b.surfaces[Math.floor(k / 2) * 4 + (k % 2)] = x; });
    const material = new ShaderMaterial({
      uniforms: {
        ...shared, uWipe: this.wipe, uAmount: this.amount, uRush: this.rush, uDrift: this.drift, uIsSnow: this.snow,
        uPlan: { value: new Vector4(...plan.pivots, ...plan.lengths) }, uSwing: { value: plan.swing }
      },
      vertexShader: 'attribute vec4 aSurface; varying vec2 vUv; varying vec4 vClip; void main(){ vUv=aSurface.xy; gl_Position=vClip=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec4 vClip; uniform vec4 uWipe, uPlan; uniform float uSwing, uAmount, uRush, uDrift, uIsSnow, uTime, uReflect; uniform sampler2D uLastFrame; uniform vec3 uHorizon, uZenith;
        vec3 h32(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
        /** Seconds since a blade went over a place that it reaches after this share of its way out, if it set off so long ago. */
        float since(float u, float ago, float sweep){ float out_=ago-u*sweep*.5, back=ago-(1.-u*.5)*sweep; return back>=0.?back:out_>=0.?out_:99.; }
        /** The same for a place on the glass, and how far that is from the pivot. */
        vec2 wiped(vec2 p, float pivot, float blade){
          vec2 q=p-vec2(pivot,-.02); float r=length(q); if(r<.07||r>blade) return vec2(99.,r);
          float u=(atan(q.y,q.x)-.03)/uSwing; if(u<0.||u>1.) return vec2(99.,r);
          return vec2(min(since(u,uWipe.x,uWipe.y),since(u,uWipe.z,uWipe.w)),r);
        }
        /** Drops that land one by one, grow, and stay until a blade takes them or they run off. */
        vec3 layer(vec2 p, float cells, float life, float age, float seed){
          p.y-=uDrift*(.02+.03*h32(vec2(floor(p.x*cells),seed)).x); vec2 g=p*cells; vec2 id=floor(g); vec2 f=fract(g)-.5;
          vec3 h=h32(id+seed); float t=uTime/life+h.x; float n=floor(t), phase=fract(t); h=h32(id+seed+n*17.3); if(h.z>uAmount||phase*life>age) return vec3(0.);
          vec2 at=(h.xy-.5)*.62; vec2 d=f-at; d.y*=1.-.45*min(uRush,1.); d.x*=1.+.25*sin(h.x*40.); float r=(.13+.24*h.y*h.y)*smoothstep(0.,.008,phase)*(.72+.28*smoothstep(0.,.5,phase))*smoothstep(1.,.93,phase);
          float l=length(d); float k=smoothstep(r,r*.72,l); return vec3(d/max(r,.01)*k,k);
        }
        void main(){
          vec2 left=wiped(vUv,uPlan.x,uPlan.z), right=wiped(vUv,uPlan.y,uPlan.w); float age=min(left.x,right.x), reach=left.x<right.x?left.y:right.y;
          vec3 a=layer(vUv,34.,11.,age,3.), b=layer(vUv+.37,62.,8.,age,11.), c=layer(vUv+.71,120.,6.,age,23.); if(b.z>a.z) a=b; if(c.z>a.z) a=c*vec3(1.,1.,.8);
          // Water that the blade pushes along, the thin lines it leaves, and the fine spray that dulls the glass until it comes back
          float film=smoothstep(.07,.0,age)*.45*uAmount, lines=smoothstep(.5,.0,age)*step(.9,h32(vec2(floor(reach*170.),5.)).x)*.3*uAmount, spray=smoothstep(.3,6.,age)*.3*uAmount;
          vec2 at=vClip.xy/vClip.w*.5+.5; vec2 bend=clamp(at-a.xy*vec2(.05,.085),.003,.997);
          vec3 seen=uReflect>0.?texture2D(uLastFrame,bend).rgb:mix(uHorizon,uZenith,.4)*.5;
          float rim=dot(a.xy,a.xy); vec3 color=seen*(1.05-.55*rim)+uHorizon*.12*smoothstep(.35,.0,length(a.xy-vec2(-.25,.4)));
          color=mix(color,(uHorizon+uZenith)*.55,uIsSnow*.75); float veil=max(max(film,lines),spray), alpha=max(a.z*.92,veil);
          color=mix((uHorizon+uZenith)*.3,color,a.z*.92/max(alpha,.01));
          if(alpha<.01) discard; gl_FragColor=vec4(color,alpha); ${SAFE_GLSL}
        }`,
      transparent: true, depthWrite: false, side: DoubleSide
    });
    this.mesh = new Mesh(b.build(), material);
    this.mesh.renderOrder = 30;
  }

  setWeather(precip: 'none' | 'rain' | 'snow') {
    // When it stops, what is on the glass stays until it has dried
    if (precip !== 'none') this.snow.value = precip === 'snow' ? 1 : 0;
    this.wanted = precip === 'none' ? 0 : precip === 'rain' ? 0.46 : 0.36;
  }

  /** @param rush how fast the air goes over the glass, 1 at 130 km/h @param dry whether nothing falls on it, as in a tunnel */
  update(dt: number, rush: number, dry: boolean) {
    this.rush.value = rush;
    this.drift.value += rush * dt;
    const { amount } = this, wanted = dry ? 0 : this.wanted;
    amount.value = dt > 0 ? amount.value + clamp(wanted - amount.value, -dt * 0.06, dt * 0.15) : wanted;
    this.mesh.visible = amount.value > 0.005;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

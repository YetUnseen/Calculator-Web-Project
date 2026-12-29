import { DoubleSide, Mesh, ShaderMaterial, Vector4 } from 'three';
import { Builder } from '../render/Builder';
import { SAFE_GLSL } from '../render/glsl';
import { shared } from '../render/shared';
import type { Lines } from '../vehicles/bodyGeometry';
import { sheet } from './sheet';

/** Where each wiper turns, how long it is, and how far it swings. In metres on the glass from its lower middle. */
export interface WiperPlan {
  pivots: [number, number];
  length: number;
  swing: number;
}

/** Raindrops on the glass in front of the driver, and the clear fans that the wipers leave. */
export class Windscreen {
  readonly mesh: Mesh;
  /** Where in its cycle the wiper is: seconds, sweep time, whole cycle, and 1 when working. */
  readonly wipe = { value: new Vector4(0, 1, 2, 0) };
  readonly amount = { value: 0 };
  readonly rush = { value: 0 };
  private readonly snow = { value: 0 };

  constructor(lines: Lines, plan: WiperPlan) {
    const [cowl, brow] = lines.body.shape.cabin;
    const b = new Builder();
    b.use({ color: 0xffffff });
    const rows = 12, cols = 17;
    const edge = (t: number) => lines.roofHalf(t) - 0.02;
    const height = Math.hypot(lines.top(brow) - lines.top(cowl), lines.z(brow) - lines.z(cowl));
    const uv: number[] = [];
    sheet(b, rows, cols, (i, j) => {
      const u = (j / (cols - 1)) * 2 - 1, v = i / (rows - 1), t = cowl + 0.004 + (brow - cowl) * v;
      uv.push(u * edge(t), v * height);
      const fall = (lines.top(t) - lines.rail(t)) * 0.24;
      return [u * edge(t), lines.top(t) - fall * u * u + 0.004, lines.z(t) + 0.15 * u * u * 0.5];
    });
    // The surface colour is not needed here: its place carries the coordinates on the glass
    uv.forEach((x, k) => { b.surfaces[Math.floor(k / 2) * 4 + (k % 2)] = x; });
    const material = new ShaderMaterial({
      uniforms: {
        ...shared, uWipe: this.wipe, uAmount: this.amount, uRush: this.rush, uIsSnow: this.snow,
        uPlan: { value: new Vector4(plan.pivots[0], plan.pivots[1], plan.length, plan.swing) }
      },
      vertexShader: 'attribute vec4 aSurface; varying vec2 vUv; varying vec4 vClip; void main(){ vUv=aSurface.xy; gl_Position=vClip=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec4 vClip; uniform vec4 uWipe, uPlan; uniform float uAmount, uRush, uIsSnow, uTime, uReflect; uniform sampler2D uLastFrame; uniform vec3 uHorizon, uZenith;
        vec3 h32(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
        /** Seconds since a wiper last went over this place. */
        float wiped(vec2 p, float pivot){
          vec2 q=p-vec2(pivot,-.02); float r=length(q); if(uWipe.w<.5||r<.07||r>uPlan.z) return 99.;
          float u=(3.14159-atan(q.y,q.x))/uPlan.w-.03; if(u<0.||u>1.) return 99.;
          return min(mod(uWipe.x-u*uWipe.y*.5,uWipe.z),mod(uWipe.x-(1.-u*.5)*uWipe.y,uWipe.z));
        }
        vec3 layer(vec2 p, float cells, float life, float age, float seed){
          p.y-=uTime*uRush*(.02+.03*h32(vec2(floor(p.x*cells),seed)).x); vec2 g=p*cells; vec2 id=floor(g); vec2 f=fract(g)-.5;
          vec3 h=h32(id+seed); float t=uTime/life+h.x; float n=floor(t), phase=fract(t); h=h32(id+seed+n*17.3); if(h.z>uAmount) return vec3(0.);
          if(phase*life>age) return vec3(0.);
          vec2 at=(h.xy-.5)*.62; vec2 d=f-at; d.y*=1.-.45*min(uRush,1.); d.x*=1.+.25*sin(h.x*40.); float r=(.13+.24*h.y*h.y)*smoothstep(0.,.03,phase)*smoothstep(1.,.75,phase);
          float l=length(d); float k=smoothstep(r,r*.72,l); return vec3(d/max(r,.01)*k,k);
        }
        void main(){
          float age=min(wiped(vUv,uPlan.x),wiped(vUv,uPlan.y));
          vec3 a=layer(vUv,34.,2.6,age,3.), b=layer(vUv+.37,62.,1.7,age,11.), c=layer(vUv+.71,120.,1.1,age,23.); if(b.z>a.z) a=b; if(c.z>a.z) a=c*vec3(1.,1.,.8);
          // Water that the blade pushes along
          float film=smoothstep(.09,.0,age)*.35*uAmount;
          vec2 at=vClip.xy/vClip.w*.5+.5; vec2 bend=clamp(at-a.xy*vec2(.05,.085),.003,.997);
          vec3 seen=uReflect>0.?texture2D(uLastFrame,bend).rgb:mix(uHorizon,uZenith,.4)*.5;
          float rim=dot(a.xy,a.xy); vec3 color=seen*(1.05-.55*rim)+uHorizon*.12*smoothstep(.35,.0,length(a.xy-vec2(-.25,.4)));
          color=mix(color,(uHorizon+uZenith)*.55,uIsSnow*.75); float alpha=max(a.z*.92,film);
          if(film>a.z) color=(uHorizon+uZenith)*.3;
          if(alpha<.01) discard; gl_FragColor=vec4(color,alpha); ${SAFE_GLSL}
        }`,
      transparent: true, depthWrite: false, side: DoubleSide
    });
    this.mesh = new Mesh(b.build(), material);
    this.mesh.renderOrder = 30;
  }

  setWeather(precip: 'none' | 'rain' | 'snow') {
    this.amount.value = precip === 'none' ? 0 : precip === 'rain' ? 0.42 : 0.34;
    this.snow.value = precip === 'snow' ? 1 : 0;
    this.mesh.visible = precip !== 'none';
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

import {
  BufferAttribute, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, ShaderMaterial, type Vector3
} from 'three';
import { FOG_GLSL, SAFE_GLSL, SKY_GLSL } from './glsl';
import { send } from './buffers';
import { shared } from './shared';

const CAPACITY = 700;
/** How many puffs of smoke and spray one stands for on a slow computer. */
const THINNED = 4;

export type ParticleKind = 'smoke' | 'spray' | 'flame' | 'spark';
/** Seconds it lives, size at birth and death, drag, lift, opacity. */
const KINDS: Record<ParticleKind, { life: number; from: number; to: number; drag: number; lift: number; alpha: number; code: number }> = {
  smoke: { life: 1.5, from: 0.3, to: 2.4, drag: 1.7, lift: 0.7, alpha: 0.2, code: 0 },
  spray: { life: 0.75, from: 0.2, to: 1.7, drag: 1.9, lift: 0.4, alpha: 0.06, code: 1 },
  flame: { life: 0.13, from: 0.1, to: 0.34, drag: 3, lift: 0.4, alpha: 1, code: 2 },
  spark: { life: 0.5, from: 0.035, to: 0.01, drag: 0.6, lift: -7, alpha: 1, code: 3 }
};

/** Smoke, spray, flames and sparks. */
export class Particles {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly place = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly look = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly live: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; kind: ParticleKind; size: number; seed: number }[] = [];
  private plain = false;
  private asked = 0;

  constructor() {
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.place.setUsage(DynamicDrawUsage);
    this.look.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('aPlace', this.place);
    this.geometry.setAttribute('aLook', this.look);
    this.mesh = new Mesh(this.geometry, new ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */`
        attribute vec4 aPlace, aLook; varying vec2 vUv; varying vec4 vLook; varying vec3 vWorld;
        #ifdef PLAIN
          varying vec3 vTone; ${SKY_GLSL}${FOG_GLSL}
        #endif
        void main(){ vUv=position.xy; vLook=aLook; float a=aLook.z*6.283+aLook.x*(aLook.z-.5)*2.; vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*position.xy*aPlace.w;
          vec4 v=viewMatrix*vec4(aPlace.xyz,1.); v.xy+=q; vWorld=aPlace.xyz; if(aLook.w<1.5) vLook.y*=smoothstep(1.5,7.,-v.z); gl_Position=projectionMatrix*v;
          #ifdef PLAIN
            vTone=(uHorizon*.55+uZenith*.6)*(aLook.w<.5?.8:1.05)+uHalo*.17; if(aLook.w<.5) vTone=mix(vec3(dot(vTone,vec3(.3,.5,.2))),vTone,.3)*.9; vTone=aerial(vTone,vWorld);
          #endif
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec4 vLook; varying vec3 vWorld; uniform float uNight; uniform sampler2D tMacro;
        #ifdef PLAIN
          varying vec3 vTone;
        #endif
        ${SKY_GLSL}${FOG_GLSL}
        float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
        void main(){
          float r=length(vUv); if(r>1.) discard; float kind=vLook.w, alpha=vLook.y;
          #ifdef PLAIN
          if(kind<1.5){ float a=alpha*smoothstep(1.,.15,r+(.5-texture2D(tMacro,vUv*.09+vLook.z*7.).b)*.75); gl_FragColor=vec4(vTone*a,a); }
          #else
          if(kind<1.5){
            float puff=n(vUv*2.3+vLook.z*40.)*.6+n(vUv*5.+vLook.z*90.)*.4; float a=alpha*smoothstep(1.,.15,r+(.5-puff)*.75);
            vec3 c=(uHorizon*.55+uZenith*.6)*(kind<.5?.8:1.05); c+=uHalo*.35*(.5+.5*vUv.y); if(kind<.5) c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.3)*(.8+.35*vUv.y*puff); c=aerial(c,vWorld); gl_FragColor=vec4(c*a,a);
          }
          #endif
          else if(kind<2.5){ float g=exp(-r*r*4.); vec3 c=mix(vec3(6.,1.3,.15),vec3(3.,5.,14.),smoothstep(.6,0.,vLook.x)*g); gl_FragColor=vec4(c*g*alpha*2.2,0.); }
          else { float g=exp(-r*r*3.); gl_FragColor=vec4(vec3(14.,5.5,1.2)*g*alpha,0.); } ${SAFE_GLSL}
        }`,
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
  }

  /** Draws fewer and simpler puffs, for slow computers. */
  setPlain(plain: boolean) {
    if (plain === this.plain) return;
    this.plain = plain;
    const material = this.mesh.material as ShaderMaterial;
    material.defines = plain ? { PLAIN: '' } : {};
    material.needsUpdate = true;
  }

  add(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 1) {
    if (this.plain && KINDS[kind].code < 2 && this.asked++ % THINNED) return;
    if (this.live.length >= CAPACITY) this.live.shift();
    this.live.push({ x, y, z, vx, vy, vz, age: 0, kind, size, seed: Math.random() });
  }

  clear() {
    this.live.length = 0;
  }

  update(dt: number, shift: Vector3) {
    const { live } = this;
    let n = 0;
    for (let i = 0; i < live.length; i++) {
      const p = live[i];
      const { life, from, to, drag, lift, alpha, code } = KINDS[p.kind];
      p.age += dt;
      if (p.age >= life) continue;
      live[n] = p;
      const slow = Math.exp(-drag * dt);
      p.vx *= slow;
      p.vz *= slow;
      p.vy = p.vy * slow + lift * dt;
      p.x += p.vx * dt - shift.x;
      p.y = Math.max(-1e4, p.y + p.vy * dt - shift.y);
      p.z += p.vz * dt - shift.z;
      const t = p.age / life;
      const size = (from + (to - from) * Math.sqrt(t)) * p.size;
      // Clouds roll over the ground, not through it
      this.place.setXYZW(n, p.x, code < 2 ? p.y + size * 0.62 : p.y, p.z, size);
      this.look.setXYZW(n, t, (this.plain && code < 2 ? alpha * THINNED * 0.75 : alpha) * (1 - t) * Math.min(1, t * 9 + (code > 1 ? 1 : 0)), p.seed, code);
      n++;
    }
    live.length = n;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    send(this.place, n);
    send(this.look, n);
  }
}

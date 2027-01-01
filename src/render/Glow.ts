import {
  AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, NormalBlending,
  ShaderMaterial, Vector3
} from 'three';
import { FOG_GLSL, SAFE_GLSL, SKY_GLSL } from './glsl';
import { send } from './buffers';
import { shared } from './shared';

const instanced = (count: number, size: number) => {
  const attribute = new InstancedBufferAttribute(new Float32Array(count * size), size);
  attribute.setUsage(DynamicDrawUsage);
  return attribute;
};

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

/** The halos that lamps make in the eye and in damp air. */
export class Glares {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly places: InstancedBufferAttribute;
  private readonly colours: InstancedBufferAttribute;
  private count = 0;

  constructor(private readonly capacity: number) {
    this.geometry.setAttribute('position', new BufferAttribute(QUAD, 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('aPlace', this.places = instanced(capacity, 4));
    this.geometry.setAttribute('aColour', this.colours = instanced(capacity, 3));
    const material = new ShaderMaterial({
      uniforms: { uWet: shared.uWet, uAir: shared.uAir },
      vertexShader: /* glsl */`
        attribute vec4 aPlace; attribute vec3 aColour; varying vec2 vUv; varying vec3 vC; uniform vec4 uAir; uniform float uWet;
        void main(){
          vUv=position.xy; vec4 p=viewMatrix*vec4(aPlace.xyz,1.); float dist=-p.z;
          float size=aPlace.w*(1.+uWet*.5)+dist*.0032; p.xy+=position.xy*size; p.xyz*=1.-min(.35/max(dist,.4),.4);
          vC=aColour*exp(-dist*uAir.z*.7)*min(1.,dist*.25); gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vC;
        void main(){
          float r=length(vUv); if(r>1.) discard;
          float a=atan(vUv.y,vUv.x+1e-5); float rays=.75+.25*pow(abs(cos(a*3.+.4)),8.);
          float g=exp(-r*r*26.)+.16*exp(-r*r*5.5)*rays+.05*(1.-r); g*=smoothstep(1.,.6,r);
          gl_FragColor=vec4(vC*g,dot(vC,vec3(.2126,.7152,.0722))*g); ${SAFE_GLSL} // the alpha is what the bloom grows from
        }`,
      blending: AdditiveBlending, premultipliedAlpha: true, transparent: true, depthWrite: false
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  begin() {
    this.count = 0;
  }

  /** @param size radius in metres, on top of a small part that grows with distance */
  add(p: Vector3, size: number, r: number, g: number, b: number) {
    if (this.count >= this.capacity) return;
    this.places.setXYZW(this.count, p.x, p.y, p.z, size);
    this.colours.setXYZ(this.count++, r, g, b);
  }

  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    send(this.places, this.count);
    send(this.colours, this.count);
  }
}

export type GroundKind = 'shade' | 'light';

/** Soft shapes lying on the road: the dark under a car, or the light its lamps throw. */
export class GroundPatches {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly rows: InstancedBufferAttribute[];
  private readonly colours: InstancedBufferAttribute;
  private count = 0;

  constructor(private readonly capacity: number, kind: GroundKind) {
    const { geometry } = this;
    // A few rows, so that long patches can follow the road over a crest
    const steps = kind === 'light' ? 8 : 1;
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const z = (i / steps) * 2 - 1;
      positions.push(-1, z, 0, 1, z, 0);
      if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(index);
    this.rows = [0, 1, 2].map((i) => {
      const row = instanced(capacity, 4);
      geometry.setAttribute(`aRow${i}`, row);
      return row;
    });
    geometry.setAttribute('aColour', this.colours = instanced(capacity, 4));
    const light = kind === 'light';
    const material = new ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */`
        attribute vec4 aRow0, aRow1, aRow2, aColour; varying vec2 vUv; varying vec4 vC; varying vec3 vWorld;
        void main(){ vUv=position.xy; vC=aColour; vec4 p=vec4(position.x,0.,-position.y,1.);
          vWorld=vec3(dot(aRow0,p),dot(aRow1,p),dot(aRow2,p)); vec4 v=viewMatrix*vec4(vWorld,1.); v.xyz*=.9985; gl_Position=projectionMatrix*v; }`,
      fragmentShader: light ? /* glsl */`
        varying vec2 vUv; varying vec4 vC; varying vec3 vWorld; ${SKY_GLSL}${FOG_GLSL}
        void main(){
          float g;
          if(vC.a>.5){ // the two beams of a car, brightest a little ahead of it
            float t=vUv.y*.5+.5; float w=mix(.2,.86,sqrt(max(t,0.))); float x=vUv.x/w;
            g=exp(-x*x*2.2)*smoothstep(0.,.12,t)*pow(max(1.-t,0.),1.6)*2.2;
            float o=(abs(vUv.x)-.2)/.16; float split=exp(-o*o)*smoothstep(.35,.0,t); g*=mix(1.,split+.35,smoothstep(.35,.0,t));
          } else { vec2 q=vUv; float r=dot(q,q); g=exp(-r*3.4)*smoothstep(1.,.55,r); }
          float d=length(vWorld-cameraPosition); gl_FragColor=vec4(vC.rgb*g*exp(-d*uAir.z*.7),0.); ${SAFE_GLSL}
        }` : /* glsl */`
        varying vec2 vUv; varying vec4 vC; varying vec3 vWorld;
        void main(){
          vec2 q=abs(vUv); q=max(q-vec2(.5,.72),0.)/vec2(.5,.28); float r=length(q);
          gl_FragColor=vec4(vC.rgb,vC.a*pow(smoothstep(1.,0.,r),1.4));
        }`,
      blending: light ? AdditiveBlending : NormalBlending, premultipliedAlpha: light, transparent: true, depthWrite: false
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = light ? 3 : 2;
  }

  begin() {
    this.count = 0;
  }

  /** @param m puts a square from -1 to 1 in x and z onto the road; forward is -z */
  add(m: Matrix4, r: number, g: number, b: number, a: number) {
    if (this.count >= this.capacity) return;
    const e = m.elements;
    const i = this.count++;
    this.rows.forEach((row, k) => row.setXYZW(i, e[k], e[4 + k], e[8 + k], e[12 + k]));
    this.colours.setXYZW(i, r, g, b, a);
  }

  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const row of this.rows) send(row, this.count);
    send(this.colours, this.count);
  }
}

import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3 } from 'three';
import { FOG_GLSL, SAFE_GLSL, SKY_GLSL } from './glsl';
import { shared } from './shared';

const BOX = new Vector3(44, 26, 44);
const wrap = (x: number, size: number) => ((x % size) + size) % size;

/** Rain or snow in the air around the camera. The drops really stand in the world, so they stream past as the car drives. */
export class Precipitation {
  readonly mesh: Mesh;
  private readonly uniforms = {
    ...shared,
    uBox: { value: BOX },
    uOffset: { value: new Vector3() },
    /** How a drop moves past the camera, in metres per second. */
    uMotion: { value: new Vector3(0, -9, 0) },
    uIsSnow: { value: 0 },
    uNearest: { value: 1 }
  };
  private readonly geometry = new InstancedBufferGeometry();
  private kind: 'none' | 'rain' | 'snow' = 'none';
  private readonly travelled = new Vector3();

  constructor(private capacity: number) {
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.fill();
    this.mesh = new Mesh(this.geometry, new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute vec4 aSeed; varying vec2 vUv; varying float vFade; varying vec3 vWorld;
        uniform vec3 uBox, uOffset, uMotion; uniform float uIsSnow, uNearest, uTime;
        void main(){
          vec3 p=mod(aSeed.xyz*uBox+uOffset,uBox)-uBox*.5;
          if(uIsSnow>.5) p.xz+=vec2(sin(uTime*1.3+aSeed.w*40.),cos(uTime*1.1+aSeed.w*70.))*.35;
          float dist=length(p); vFade=smoothstep(uBox.x*.5,uBox.x*.3,dist)*smoothstep(uNearest,uNearest+.8,dist);
          vec3 streak=uMotion*(uIsSnow>.5?.006:.017); vec3 toEye=p/max(dist,.01); vec3 along=streak;
          vec3 side=normalize(cross(toEye,uIsSnow>.5&&length(along)<.05?vec3(0.,1.,0.):along)); float width=uIsSnow>.5?.014+.02*aSeed.w:.0035+.0014*dist*.35;
          vec3 up=uIsSnow>.5?along+normalize(cross(side,toEye))*width*2.:along;
          vec3 q=p+cameraPosition+side*position.x*width+up*(position.y-.5); vUv=vec2(position.x,position.y*2.-1.); vWorld=q;
          gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vFade; varying vec3 vWorld; uniform float uIsSnow, uTunnel2, uNight; uniform vec4 uBeam; uniform vec3 uBeamAhead; ${SKY_GLSL}${FOG_GLSL}
        void main(){
          float shape=uIsSnow>.5?smoothstep(1.,.35,length(vUv)):(1.-abs(vUv.x))*smoothstep(1.,.4,abs(vUv.y));
          vec3 v=vWorld-uBeam.xyz; float z=dot(v,uBeamAhead); float lit=uBeam.w*step(0.,z)*exp(-dot(v,v)/max(z*z,.1)*2.)*9./(4.+max(z,0.)*.6);
          vec3 c=(uHorizon+uZenith)*(uIsSnow>.5?1.1:.85)+vec3(1.,.95,.85)*lit; float a=shape*vFade*(1.-uTunnel)*(uIsSnow>.5?.85:.3);
          if(a<.004) discard; gl_FragColor=vec4(c,a); ${SAFE_GLSL}
        }`.replace(', uTunnel2', ''),
      transparent: true, depthWrite: false
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    this.mesh.visible = false;
  }

  private fill() {
    const seeds = new Float32Array(this.capacity * 4).map(() => Math.random());
    this.geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    this.geometry.instanceCount = this.capacity;
  }

  resize(capacity: number) {
    if (capacity === this.capacity) return;
    this.capacity = capacity;
    this.fill();
  }

  set(kind: 'none' | 'rain' | 'snow') {
    this.kind = kind;
    this.uniforms.uIsSnow.value = kind === 'snow' ? 1 : 0;
    this.setAmount(1);
  }

  /** How much of it falls, 0 to 1. */
  setAmount(amount: number) {
    this.geometry.instanceCount = Math.ceil(this.capacity * (this.kind === 'snow' ? 0.8 : 1) * amount);
  }

  /**
   * @param moved how far the camera went since the last frame
   * @param velocity how fast it moves
   * @param inside whether the camera is in the car, where it does not rain
   */
  update(dt: number, moved: Vector3, velocity: Vector3, inside: boolean) {
    this.mesh.visible = this.kind !== 'none' && shared.uTunnel.value < 0.98;
    if (!this.mesh.visible) return;
    const { uOffset, uMotion, uNearest } = this.uniforms;
    const snow = this.kind === 'snow';
    const fall = snow ? 1.7 : 9.5, wind = snow ? 0.9 : 1.6;
    this.travelled.set(this.travelled.x + wind * dt - moved.x, this.travelled.y - fall * dt - moved.y, this.travelled.z - moved.z);
    this.travelled.set(wrap(this.travelled.x, BOX.x), wrap(this.travelled.y, BOX.y), wrap(this.travelled.z, BOX.z));
    uOffset.value.copy(this.travelled);
    uMotion.value.set(wind - velocity.x, -fall - velocity.y, -velocity.z);
    uNearest.value = inside ? 2.6 : 0.9;
  }
}

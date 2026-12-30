import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import {
  HalfFloatType, LinearFilter, Matrix4, Uniform, Vector2, Vector3, Vector4, WebGLRenderTarget, type PerspectiveCamera, type ShaderMaterial,
  type Texture, type WebGLRenderer
} from 'three';
import { MAX_CASCADES, type Sun } from './SunShadows';
import type { Look } from '../world/looks';
import { drawQuad, quadMaterial } from './bake';
import type { AirDetail } from './quality';
import { MAX_LAMPS, shared } from './shared';

export const MAX_AIR_CARS = 6;

/**
 * How much light the air sends to the eye along each line of sight: sunbeams with the shadows of trees, bridges
 * and houses in them, the cones of headlights, and the pools below street lamps. Drawn small, then spread.
 */
const MARCH = /* glsl */`
uniform highp sampler2D tDepth; uniform mat4 uToWorld; uniform vec3 uEye, uForward;
uniform vec4 uHaze; // sun, headlights, street lamps, how far to look
uniform vec3 uSunDir, uSun, uSunAt, uLampColor, uBeamColor, uBeamAhead, uBeamRight; uniform vec4 uBeam; uniform float uBeamHigh;
uniform vec4 uLamps[${MAX_LAMPS}]; uniform int uLampCount;
uniform vec4 uCars[${MAX_AIR_CARS}]; uniform vec3 uCarsAhead[${MAX_AIR_CARS}]; uniform int uCarCount;
#ifdef SHADOWS
  uniform highp sampler2DShadow tShadow; uniform mat4 uShadow[${MAX_CASCADES}]; uniform vec3 uSplit;
  float sunAt(vec3 p, float deep){
    if(deep>=uSplit.z) return 1.;
    vec4 q=(deep<uSplit.x?uShadow[0]:deep<uSplit.y?uShadow[1]:uShadow[2])*vec4(p,1.); return texture(tShadow,q.xyz);
  }
#endif
float beam(vec3 v, vec3 ahead, vec3 right, float high){
  float z=dot(v,ahead); if(z<.05) return 0.;
  float x=dot(v,right)/z, y=dot(v,cross(right,ahead))/z;
  float dipped=smoothstep(.09,-.07,y)*exp(-x*x*9.)*exp(-y*y*14.);
  float full=exp(-x*x*20.-y*y*34.)*2.6;
  return (dipped+full*high)*smoothstep(.05,1.,z)*smoothstep(140.,40.,z);
}
/** Light from a point is strongest near it, so that is where most of the samples go. */
#define NEAR_LAMP(at,soft) vec3 to=at-uEye; float a=dot(to,ray); float gap=sqrt(max(dot(to,to)-a*a,0.)+soft); \\
  float from=atan(-a/gap), until=atan((end-a)/gap); float share=(until-from)/gap; float sum=0.;
#define SAMPLE(count) uEye+ray*(a+gap*tan(mix(from,until,(float(k)+noise)/float(count))))
void main(){
  float z=texture2D(tDepth,vUv).r; vec4 w=uToWorld*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 ray=w.xyz/w.w-uEye;
  float dist=length(ray); ray/=max(dist,1e-4); float along=max(dot(ray,uForward),.05); if(z>=1.) dist=4e4;
  float end=min(dist,uHaze.w); float noise=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
  vec3 light=vec3(0.);
  if(uHaze.x>0.){
    float mu=max(dot(ray,uSunDir),0.); float phase=.12+.5*mu*mu+1.6*pow(mu,10.);
    #ifdef SHADOWS
      float stride=end/float(SUN_STEPS), lit=0.;
      for(int i=0;i<SUN_STEPS;i++){ float t=(float(i)+noise)*stride; lit+=sunAt(uEye+ray*t,t*along); }
      light+=uSun*phase*uHaze.x*lit*stride;
    #else
      if(uSunAt.z>0.){
        // Without a map of the shadows: whatever hides the sky on the way to the sun throws a beam's shadow
        vec2 way=uSunAt.xy-vUv; float far=length(way), lit=0.;
        for(int i=0;i<SUN_STEPS;i++) lit+=step(1.,texture2D(tDepth,vUv+way*min(1.,.7/max(far,1e-3))*(float(i)+noise)/float(SUN_STEPS)).r);
        light+=uSun*phase*uHaze.x*lit/float(SUN_STEPS)*exp(-far*2.2)*90.*uSunAt.z;
      }
    #endif
  }
  if(uHaze.y>0.){
    if(uBeam.w>0.){
      NEAR_LAMP(uBeam.xyz,.5)
      for(int k=0;k<BEAM_STEPS;k++) sum+=beam(SAMPLE(BEAM_STEPS)-uBeam.xyz,uBeamAhead,uBeamRight,uBeamHigh);
      light+=uBeamColor*uBeam.w*uHaze.y*share*sum/float(BEAM_STEPS);
    }
    for(int i=0;i<CARS;i++){
      if(i>=uCarCount) break;
      vec4 car=uCars[i]; vec3 right=normalize(cross(uCarsAhead[i],vec3(0.,1.,0.)));
      NEAR_LAMP(car.xyz,.5)
      for(int k=0;k<LAMP_STEPS;k++) sum+=beam(SAMPLE(LAMP_STEPS)-car.xyz,uCarsAhead[i],right,0.);
      light+=vec3(1.,.95,.86)*car.w*uHaze.y*share*sum/float(LAMP_STEPS);
    }
  }
  if(uHaze.z>0.){
    for(int i=0;i<${MAX_LAMPS};i++){
      if(i>=uLampCount) break;
      NEAR_LAMP(uLamps[i].xyz,.35)
      if(gap>16.) continue;
      for(int k=0;k<LAMP_STEPS;k++){ vec3 v=uLamps[i].xyz-SAMPLE(LAMP_STEPS); sum+=smoothstep(.45,.95,v.y/max(length(v),1e-3)); }
      light+=uLampColor*uLamps[i].w*uHaze.z*share*sum/float(LAMP_STEPS)*smoothstep(16.,9.,gap);
    }
  }
  if(!(light.r>=0.&&light.g>=0.&&light.b>=0.)) light=vec3(0.);
  gl_FragColor=vec4(min(light,vec3(20.)),min(dist*along,4e4));
}`;

/** Light in the air: lays the result of the march over the picture without letting it leak across edges. */
export class AirEffect extends Effect {
  sun: Sun | null = null;
  camera: PerspectiveCamera | null = null;
  readonly cars: Vector4[] = Array.from({ length: MAX_AIR_CARS }, () => new Vector4());
  readonly carsAhead: Vector3[] = Array.from({ length: MAX_AIR_CARS }, () => new Vector3());
  readonly carLimit: number;
  private readonly target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly material: ShaderMaterial;
  private readonly at = new Vector3();

  constructor(private readonly detail: AirDetail) {
    super('AirEffect', /* glsl */`
      uniform highp sampler2D tAir; uniform vec2 uAirTexel;
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        float deep=depth>=1.?4e4:-getViewZ(depth); vec3 sum=vec3(0.); float total=1e-4;
        for(int y=-AIR_REACH;y<=AIR_REACH;y++) for(int x=-AIR_REACH;x<=AIR_REACH;x++){
          vec4 t=texture2D(tAir,uv+(vec2(x,y)*AIR_SPREAD)*uAirTexel); float off=abs(t.a-deep)/(.05*deep+.15);
          float w=1./(1.+off*off*8.); sum+=t.rgb*w; total+=w;
        }
        outputColor=vec4(inputColor.rgb+sum/total,inputColor.a);
      }`, {
      blendFunction: BlendFunction.SRC,
      attributes: EffectAttribute.DEPTH,
      defines: new Map([['AIR_REACH', '1'], ['AIR_SPREAD', detail.soft ? '1.' : '.8']]),
      uniforms: new Map<string, Uniform>([['tAir', new Uniform(null)], ['uAirTexel', new Uniform(new Vector2())]])
    });
    this.uniforms.get('tAir')!.value = this.target.texture;
    this.carLimit = Math.min(detail.cars, MAX_AIR_CARS);
    this.material = quadMaterial(MARCH, {
      tDepth: { value: null }, uToWorld: { value: new Matrix4() }, uEye: { value: new Vector3() }, uForward: { value: new Vector3() },
      uHaze: { value: new Vector4(0, 0, 0, 160) }, uSun: { value: new Vector3() }, uSunAt: { value: new Vector3() },
      uSunDir: shared.uSunDir, uLampColor: shared.uLampColor, uLamps: shared.uLamps, uLampCount: shared.uLampCount,
      uBeam: shared.uBeam, uBeamColor: shared.uBeamColor, uBeamAhead: shared.uBeamAhead, uBeamRight: shared.uBeamRight, uBeamHigh: shared.uBeamHigh,
      uCars: { value: this.cars }, uCarsAhead: { value: this.carsAhead }, uCarCount: { value: 0 },
      tShadow: { value: null }, uShadow: { value: Array.from({ length: MAX_CASCADES }, () => new Matrix4()) }, uSplit: { value: new Vector3() }
    }, {
      SUN_STEPS: String(detail.sunSteps), BEAM_STEPS: String(detail.beamSteps), LAMP_STEPS: String(detail.lampSteps), CARS: String(Math.max(1, this.carLimit)),
      ...(detail.shadows ? { SHADOWS: '1' } : {})
    });
  }

  set carCount(count: number) {
    this.material.uniforms.uCarCount.value = Math.min(count, this.carLimit);
  }

  setLook({ haze, sunColor, sunPower }: Look) {
    const { uHaze, uSun } = this.material.uniforms;
    uHaze.value.set(haze[0] * 0.001, haze[1], haze[2], 160);
    uSun.value.set(...sunColor).multiplyScalar(sunPower);
  }

  override setDepthTexture(texture: Texture) {
    this.material.uniforms.tDepth.value = texture;
  }

  override setSize(width: number, height: number) {
    const { scale } = this.detail;
    this.target.setSize(Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale)));
    this.uniforms.get('uAirTexel')!.value.set(1 / this.target.width, 1 / this.target.height);
  }

  override update(renderer: WebGLRenderer) {
    const { camera, sun, material, detail, at } = this;
    if (!camera) return;
    const { uniforms } = material;
    uniforms.uToWorld.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(uniforms.uForward.value);
    const { x } = uniforms.uHaze.value;
    let reach = x;
    if (!sun || shared.uTunnel.value > 0.95) reach = 0;
    else if (detail.shadows) {
      const { shadow } = sun;
      if (shadow.map?.depthTexture && sun.castShadow) {
        uniforms.tShadow.value = shadow.map.depthTexture;
        const { matrices, depths } = shadow.cascades;
        matrices.forEach((matrix, i) => uniforms.uShadow.value[i].copy(matrix));
        const last = depths.reduce((far, { y }) => (y < 1e10 ? Math.max(far, y) : far), 0);
        uniforms.uSplit.value.set(depths[0].z, Math.min(last, depths[1].z), last);
      } else reach = 0;
    } else {
      const facing = at.copy(shared.uSunDir.value).dot(uniforms.uForward.value);
      at.multiplyScalar(1000).add(uniforms.uEye.value).project(camera);
      uniforms.uSunAt.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5, Math.max(0, facing) * (1 - shared.uTunnel.value));
    }
    uniforms.uHaze.value.x = reach;
    drawQuad(renderer, material, this.target);
    uniforms.uHaze.value.x = x;
  }

  override dispose() {
    super.dispose();
    this.target.dispose();
    this.material.dispose();
  }
}

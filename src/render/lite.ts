import {
  DataUtils, HalfFloatType, LinearFilter, NearestFilter, RGBFormat, UnsignedInt101111Type, WebGLRenderTarget,
  type Camera, type IUniform, type Material, type Scene, type Texture, type Vector3, type WebGLRenderer
} from 'three';
import { drawQuad, quadMaterial } from './bake';
import { FILM_GLSL, FOG_GLSL, SKY_GLSL } from './glsl';
import { SURFACE_GLSL } from './surfaceNames';
import type { Patch } from './shared';

/**
 * The cheap way to draw, for computers whose graphics can do little. Every material keeps its colours, markings and
 * lamps, but light is worked out simply: the sun, the sky from six sides, and the haze from the corners of each triangle.
 * Parts of the materials that are left out here stand between `#ifndef LITE` and `#endif`.
 */
let lite = false;
export const isLite = () => lite;

/** Materials that are already in use have to be told: see `refreshMaterials`. */
export function setLite(on: boolean) {
  const changed = lite !== on;
  lite = on;
  return changed;
}

/** Whether a material is drawn the cheap way now. The car in the garage never is. */
export const drawsLite = (material: Material) => lite && !material.userData.full;

const eachMaterial = (scene: Scene, visit: (material: Material) => void) => scene.traverse((object) => {
  const { material } = object as { material?: Material | Material[] };
  if (Array.isArray(material)) material.forEach(visit);
  else if (material) visit(material);
});

export const refreshMaterials = (scene: Scene) => eachMaterial(scene, (material) => {
  material.needsUpdate = true;
});

/** Keeps everything in a scene drawn with all care, but for materials that say otherwise. */
export const keepFull = (scene: Scene) => eachMaterial(scene, (material) => {
  material.userData.full ??= true;
});

const LAMPS = (max: number) => /* glsl */`
uniform vec4 uLamps[${max}]; uniform int uLampCount; uniform vec3 uLampColor;
vec3 lampLight(vec3 at, vec3 n){
  vec3 sum=vec3(0.);
  for(int i=0;i<${max};i++){
    if(i>=uLampCount) break;
    vec3 v=uLamps[i].xyz-at; float d2=dot(v,v); if(d2>4900.) continue;
    vec3 l=v*inversesqrt(d2); sum+=uLampColor*(uLamps[i].w*smoothstep(.1,.7,l.y)*smoothstep(4900.,1600.,d2)*35./(d2+18.)*max(dot(n,l),0.));
  }
  return sum;
}`;

/** Added to a built-in material's vertex shader. */
export function liteVertex(source: string, patch: Patch, maxLamps: number) {
  const { lamps = true, fog = true, lampDiffuse = 1 } = patch;
  return source
    .replace('#include <common>', `#include <common>
      varying vec3 vWorld, vFacing, vLamps; varying vec4 vHaze;
      uniform float uTime, uWind; uniform vec3 uOrigin;
      ${SKY_GLSL}${LAMPS(maxLamps)}
      uniform float uTunnel;
      // As in FOG_GLSL, with the sky as it is just above the horizon
      vec4 haze(vec3 at){
        vec3 v=at-cameraPosition; float far=length(v)*uAir.z; if(far<.002) return vec4(0.); v*=uAir.z/far;
        float toward=max(dot(normalize(v.xz+1e-5),normalize(uSunDir.xz+1e-5))*.5+.5,0.), mu=max(dot(v,uSunDir),0.); mu*=mu*mu; float t2=toward*toward;
        float amount=1.-exp(-far*(uAir.w*exp(-max(at.y+4.,0.)*.018)*.55+sqrt(sqrt(far))));
        return vec4(mix(uHorizon,uGlow,t2*t2*toward*uAir.x)+uHalo*mu*mu*.1,amount*(1.-uTunnel*.85));
      }
      ${patch.vertexPars ?? ''}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${patch.vertexNormal ?? ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${patch.vertex ?? ''}`)
    .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 w=vec4(transformed,1.); vec3 n=objectNormal;
        #ifdef USE_INSTANCING
          w=instanceMatrix*w; mat3 turn=mat3(instanceMatrix);
          n/=vec3(dot(turn[0],turn[0]),dot(turn[1],turn[1]),dot(turn[2],turn[2])); n=turn*n;
        #endif
        vWorld=(modelMatrix*w).xyz; vFacing=normalize(mat3(modelMatrix)*n);
        vLamps=${lamps && lampDiffuse > 0 ? `lampLight(vWorld,vFacing)*${lampDiffuse.toFixed(2)}` : 'vec3(0.)'};
        vHaze=vec4(0.); ${fog && !patch.liteFine ? 'vHaze=haze(vWorld);' : ''}
      }`);
}

/** Takes the place of a built-in material's fragment shader. */
export function liteFragment(patch: Patch) {
  const { lamps = true, fog = true } = patch;
  return /* glsl */`
#define LITE
#include <common>
uniform vec3 diffuse, emissive; uniform float opacity, roughness, metalness;
varying vec3 vWorld, vFacing, vLamps; varying vec4 vHaze;
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphatest_pars_fragment>
uniform float uTime, uNight, uWet, uSnow, uAmbient; uniform vec3 uSunlight, uAmbientCube[6];
uniform vec3 uOrigin, uLampColor, uBeamColor, uBeamAhead, uBeamRight; uniform vec4 uBeam; uniform float uBeamHigh;
${SKY_GLSL}${FOG_GLSL}${SURFACE_GLSL}
float gOpen=1., gShine=0.;
/** How much of the sun gets here. */
float gSun=1.;
/** Light from the sky around, arriving at a surface that faces n. */
vec3 ambientOn(vec3 n){ vec3 q=n*n; return q.x*uAmbientCube[n.x>0.?0:1]+q.y*uAmbientCube[n.y>0.?2:3]+q.z*uAmbientCube[n.z>0.?4:5]; }
/** What a smooth surface mirrors: the sky, the land below it, and the sun. */
vec3 mirrorOf(vec3 d, float rough){
  vec3 sky=mix(uHorizon,uZenith,smoothstep(0.,.75,d.y)), land=uAmbientCube[3]*.55; float soft=.03+rough*.6;
  float glint=max(dot(d,uSunDir),0.); glint*=glint; glint*=glint; glint*=glint; glint*=glint; glint*=glint;
  return mix(land,sky,smoothstep(-soft,soft,d.y))*uAmbient+uSunlight*glint*glint*(1.-rough)*3.*gSun;
}
${lamps ? /* glsl */`
vec3 beamLight(vec3 n){
  vec3 v=vWorld-uBeam.xyz; float z=dot(v,uBeamAhead); if(z<=.4||z>=230.) return vec3(0.);
  float x=dot(v,uBeamRight)/z, y=dot(v,cross(uBeamRight,uBeamAhead))/z;
  float edge=-.012+max(x,0.)*.1, under=smoothstep(edge+.02,edge-.012,y);
  float a=(y-edge+.03)/.034, c=(y-.004)/.11, e=y/.045;
  float dipped=under*exp(-x*x*5.5)*(exp(y*3.5)*1.1+2.4*exp(-x*x*34.-a*a)), full=exp(-x*x*9.)*exp(-c*c)*1.7+2.6*exp(-x*x*70.-e*e);
  float k=mix(dipped*2.6,dipped*2.+full*1.7,uBeamHigh), d2=dot(v,v), faces=-dot(n,v)*inversesqrt(d2);
  return uBeamColor*(uBeam.w*k*286./(d2*.55+90.)*smoothstep(230.,120.,z)*smoothstep(.4,2.5,z)*(max(faces,0.)+clamp(faces*12.,0.,1.)*(1.-clamp(faces,0.,1.))*(.6-.1*uWet)));
}` : ''}
${patch.fragmentPars ?? ''}
void main(){
  vec4 diffuseColor=vec4(diffuse,opacity); vec3 totalEmissiveRadiance=emissive, extra=vec3(0.);
  #include <map_fragment>
  #include <color_fragment>
  ${patch.color ?? ''}
  #include <alphatest_fragment>
  float roughnessFactor=roughness, metalnessFactor=metalness;
  ${patch.surface ?? ''}
  vec3 N=normalize(vFacing);
  #ifdef DOUBLE_SIDED
    if(!gl_FrontFacing) N=-N;
  #endif
  ${patch.emissive ?? ''}
  ${patch.liteFacing ?? ''}
  vec3 light=ambientOn(N)*(uAmbient*gOpen)+uSunlight*(max(dot(N,uSunDir),0.)*gSun)+vLamps;
  ${lamps ? 'if(uBeam.w>0.) light+=beamLight(N);' : ''}
  ${patch.liteLit ?? ''}
  gl_FragColor=vec4(diffuseColor.rgb*light+extra+totalEmissiveRadiance,diffuseColor.a);
  ${patch.final ?? ''}
  ${!fog ? '' : patch.liteFine ? 'gl_FragColor.rgb=aerial(gl_FragColor.rgb,vWorld);' : 'gl_FragColor.rgb=mix(gl_FragColor.rgb,vHaze.rgb,vHaze.a);'}
}`;
}

/** Reads how much light the sky sends from each of six sides out of the picture that glossy things reflect. */
export function readAmbient(renderer: WebGLRenderer, environment: Texture, out: Vector3[]) {
  const target = new WebGLRenderTarget(6, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  // The smallest of its pictures holds the light that reaches matt surfaces
  const material = quadMaterial(`uniform samplerCube tEnvironment;
    void main(){
      float i=floor(vUv.x*6.); float way=mod(i,2.)<.5?1.:-1.;
      gl_FragColor=textureLod(tEnvironment,i<2.?vec3(way,0.,0.):i<4.?vec3(0.,way,0.):vec3(0.,0.,way),${environment.mipmaps!.length - 1}.);
    }`, { tEnvironment: { value: environment } });
  drawQuad(renderer, material, target);
  const data = new Uint16Array(6 * 4);
  renderer.readRenderTargetPixels(target, 0, 0, 6, 1, data);
  out.forEach((side, i) => side.set(...([0, 1, 2].map((c) => DataUtils.fromHalfFloat(data[i * 4 + c])) as [number, number, number])));
  target.dispose();
  material.dispose();
}

/** The picture on its way to the screen: drawn once, then given its exposure and colours. Nothing else. */
export class LitePicture {
  // A third of the bytes of the usual kind of picture, and still brighter than white
  private readonly target = new WebGLRenderTarget(4, 4, { format: RGBFormat, type: UnsignedInt101111Type, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  private readonly material;

  constructor(private readonly renderer: WebGLRenderer, grade: Record<'uGrade' | 'uFade' | 'uVignette' | 'uTint', IUniform>) {
    this.material = quadMaterial(/* glsl */`
      uniform sampler2D tPicture; uniform vec4 uGrade; uniform float uFade, uVignette, uAspect; uniform vec3 uTint;
      ${FILM_GLSL}
      void main(){
        vec3 c=texture2D(tPicture,vUv).rgb*uTint*uGrade.x;
        vec2 e=(vUv-.5)*vec2(min(uAspect,1.9)*.62,1.); c*=mix(1.,smoothstep(1.05,.25,dot(e,e)*1.6),uVignette);
        c=film(c*1.18);
        c=max(mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,uGrade.y),0.)*(1.-uFade);
        // Contrast and the screen's own curve in one go
        gl_FragColor=vec4(1.055*pow(c,vec3(uGrade.z/2.4))*pow(.22,(1.-uGrade.z)/2.4)-.055,1.);
      }`, { ...grade, tPicture: { value: this.target.texture }, uAspect: { value: 1 } });
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height);
    this.material.uniforms.uAspect.value = width / height;
  }

  render(scene: Scene, camera: Camera) {
    const { renderer, target } = this;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    drawQuad(renderer, this.material, null);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
  }
}

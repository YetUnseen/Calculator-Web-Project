import { Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { lit } from '../render/shared';
import { surfaces } from '../render/textures';
import { SEA_LEVEL } from './Land';

/** The sea. */
export class Water {
  readonly mesh: Mesh;

  constructor() {
    const material = lit(new MeshStandardMaterial({ color: 0x0a2a33, roughness: 0.12, metalness: 0 }), {
      key: 'water',
      uniforms: { tMacro: { value: surfaces.macro } },
      fragmentPars: `uniform sampler2D tMacro; vec2 gWave;
        float swell(vec2 p){ return texture2D(tMacro,p/256.+uTime*.0021).r+texture2D(tMacro,p.yx/128.-uTime*.0032).g*.6+texture2D(tMacro,p/32.+vec2(uTime*.013,-uTime*.009)).b*.34; }`,
      color: /* glsl */`
      {
        vec2 p=vWorld.xz; float dist=length(vWorld-cameraPosition); float e=.6+dist*.004;
        float h=swell(p); gWave=vec2(swell(p+vec2(e,0.))-h,swell(p+vec2(0.,e))-h)*(1.7/e)/(1.+dist*.0012);
        float foam=smoothstep(1.33,1.5,h+texture2D(tMacro,p/16.).g*.18)*smoothstep(900.,100.,dist);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5),foam*.5);
      }`,
      normal: 'normal=normalize((viewMatrix*vec4(normalize(vec3(-gWave.x,1.,-gWave.y)),0.)).xyz);',
      surface: 'roughnessFactor=mix(.08,.3,smoothstep(50.,2500.,length(vWorld-cameraPosition)));',
      lamps: false
    });
    this.mesh = new Mesh(new PlaneGeometry(24000, 24000).rotateX(-Math.PI / 2), material);
    this.mesh.position.y = SEA_LEVEL;
    this.mesh.renderOrder = 1;
  }
}

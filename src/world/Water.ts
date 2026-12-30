import { Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { lit, ORDER } from '../render/shared';
import { SEA_LEVEL } from './Land';

/** The sea. */
export class Water {
  readonly mesh: Mesh;

  constructor() {
    const material = lit(new MeshStandardMaterial({ color: 0x0a2a33, roughness: 0.12, metalness: 0 }), {
      key: 'water',
      fragmentPars: `vec2 gWave;
        float swell(vec2 p){ return texture2D(tMacro,p/256.+uTime*.0021).r+texture2D(tMacro,p.yx/128.-uTime*.0032).g*.6+texture2D(tMacro,p/32.+vec2(uTime*.013,-uTime*.009)).b*.34; }`,
      color: /* glsl */`
      {
        #ifdef LITE
        gWave=(texture2D(tMacro,vWorld.xz/128.-uTime*.0032).rg-.5)*.16;
        #else
        vec2 p=vWorld.xz; float dist=length(vWorld-cameraPosition); float e=.6+dist*.004;
        float h=swell(p); gWave=vec2(swell(p+vec2(e,0.))-h,swell(p+vec2(0.,e))-h)*(1.7/e)/(1.+dist*.0012);
        float foam=smoothstep(1.33,1.5,h+texture2D(tMacro,p/16.).g*.18)*smoothstep(900.,100.,dist);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5),foam*.5);
        #endif
      }`,
      normal: 'normal=normalize((viewMatrix*vec4(normalize(vec3(-gWave.x,1.,-gWave.y)),0.)).xyz);',
      surface: 'roughnessFactor=mix(.08,.3,smoothstep(50.,2500.,length(vWorld-cameraPosition)));',
      liteFacing: 'N=normalize(vec3(-gWave.x,1.,-gWave.y));',
      liteLit: 'vec3 v=normalize(vWorld-cameraPosition); float k=1.-clamp(-dot(v,N),0.,1.); extra=mirrorOf(reflect(v,N),.1)*(.02+.98*k*k*k*k*k);',
      liteFine: true,
      lamps: false
    });
    this.mesh = new Mesh(new PlaneGeometry(24000, 24000).rotateX(-Math.PI / 2), material);
    this.mesh.position.y = SEA_LEVEL;
    this.mesh.renderOrder = ORDER.water;
  }
}

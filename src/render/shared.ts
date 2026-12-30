import {
  Color, Matrix4, ShaderChunk, Vector3, Vector4, type IUniform, type Material, type Texture, type WebGLProgramParametersWithUniforms
} from 'three';
import { FOG_GLSL, SKY_GLSL } from './glsl';
import { drawsLite, liteFragment, liteVertex } from './lite';
import { SURFACE_GLSL } from './surfaceNames';

export const MAX_LAMPS = 10;

/** What is solid is drawn from near to far, so that little is worked out only to be hidden. Low numbers come first. */
export const ORDER = { cabin: -7, car: -6, road: -4, prop: -3, building: -2, ground: 0, water: 1, sky: 10 } as const;

// The sun's light passes the clouds before it gets anywhere
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
  /(getSunShadow\([^;]*;\s*#endif)/, '$1\n#ifdef CLOUD_SHADE\n directLight.color*=cloudShade(vWorld);\n#endif\n'
);

/** Uniforms that every material in the world shares. */
export const shared = {
  uTime: { value: 0 },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGlow: { value: new Color() },
  uHalo: { value: new Color() },
  uAir: { value: new Vector4(0, 3, 0.0002, 0.3) },
  uTunnel: { value: 0 },
  /** What to add to a position to get one that stays put when the world is re-centred, wrapped to 1024 m. */
  uOrigin: { value: new Vector3() },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uWind: { value: 1 },
  uLamps: { value: Array.from({ length: MAX_LAMPS }, () => new Vector4()) },
  uLampCount: { value: 0 },
  uLampColor: { value: new Color(1, 0.72, 0.42) },
  /** The player's headlights: where they are (and how strong), and the way they point. */
  uBeam: { value: new Vector4(0, 0, 0, 0) },
  uBeamAhead: { value: new Vector3(0, 0, -1) },
  uBeamRight: { value: new Vector3(1, 0, 0) },
  /** 0 dipped, 1 full beam. */
  uBeamHigh: { value: 0 },
  uBeamColor: { value: new Vector3(1, 0.95, 0.86) },
  /** For the cheap way to draw: sunlight on a surface that faces it, and light from the sky: from +x, -x, +y, -y, +z, -z, and how strong. */
  uSunlight: { value: new Vector3() },
  uAmbientCube: { value: Array.from({ length: 6 }, () => new Vector3()) },
  uAmbient: { value: 1 },
  /** The picture from the frame before, with distances in alpha, for reflections in wet roads. */
  uLastFrame: { value: null as Texture | null },
  uLastMatrix: { value: new Matrix4() },
  uReflect: { value: 0 },
  /** How much sunlight the clouds let through, and how to find a place in the picture of it: shift, 1/size, strength. */
  tCloudShade: { value: null as Texture | null },
  uCloudShade: { value: new Vector4(0, 0, 0, 0) },
  /** Every material's textures, see `surfaceNames.ts`. */
  tSurf: { value: null as Texture | null },
  /** Slow variation in four channels, to break up repetition. */
  tMacro: { value: null as Texture | null },
  /** Ripples of rain in puddles: slope in red and green. */
  tRipples: { value: null as Texture | null }
} satisfies Record<string, IUniform>;

export interface Patch {
  /** Names the variant: materials with the same key share one compiled program. */
  key: string;
  uniforms?: Record<string, IUniform>;
  vertexPars?: string;
  /** Runs before normals are worked out; may change `objectNormal`. */
  vertexNormal?: string;
  /** Runs with `transformed`, the position about to be drawn. */
  vertex?: string;
  fragmentPars?: string;
  /** Runs once `diffuseColor` is known. */
  color?: string;
  /** Runs once `roughnessFactor` and `metalnessFactor` are known. */
  surface?: string;
  /** Runs once `normal` (in view space) is known. */
  normal?: string;
  /** May add to `totalEmissiveRadiance`. */
  emissive?: string;
  /** Runs once `material` is known, before any light reaches it. */
  physical?: string;
  /** Runs after all light has been added to `reflectedLight`. */
  lit?: string;
  /** Runs last, on `gl_FragColor`, before the haze. */
  final?: string;
  /** Whether the nearest street lamps light it. */
  lamps?: boolean;
  /** How the street lamps' light reaches it: a factor for the diffuse part. */
  lampDiffuse?: number;
  fog?: boolean;
  /** Only for the cheap way to draw. May change `N`, the way the surface faces in the world, and `gSun`. */
  liteFacing?: string;
  /** May change `light`, which `diffuseColor` is about to be lit by, and add to `extra`, such as reflections. */
  liteLit?: string;
  /** Haze for every pixel, for surfaces with corners far apart. */
  liteFine?: boolean;
}

const LAMP_LOOP = (diffuse: number) => /* glsl */`
#ifdef RE_Direct
{
  vec3 keepDiffuse=reflectedLight.directDiffuse;
  for(int i=0;i<${MAX_LAMPS};i++){
    if(i>=uLampCount) break;
    vec4 L=uLamps[i]; vec3 v=L.xyz-vWorld; float d2=dot(v,v);
    if(d2>4900.) continue;
    float d=sqrt(d2); vec3 l=v/d;
    float cone=smoothstep(.1,.7,l.y);
    if(cone<=0.) continue;
    directLight.direction=normalize((viewMatrix*vec4(l,0.)).xyz);
    directLight.color=uLampColor*(L.w*cone*smoothstep(4900.,1600.,d2)*110./(d2+18.));
    directLight.visible=true;
    RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  reflectedLight.directDiffuse=mix(keepDiffuse,reflectedLight.directDiffuse,${diffuse.toFixed(2)});
  if(uBeam.w>0.){
    vec3 v=vWorld-uBeam.xyz; float z=dot(v,uBeamAhead);
    if(z>.4&&z<230.){
      float x=dot(v,uBeamRight)/z, y=dot(v,cross(uBeamRight,uBeamAhead))/z;
      // Dipped beams have a sharp upper edge that rises towards the verge
      float edge=-.012+max(x,0.)*.1; float under=smoothstep(edge+.02,edge-.012,y);
      float a=(y-edge+.03)/.034, c=(y-.004)/.11, e=y/.045;
      float dipped=under*exp(-x*x*5.5)*(exp(y*3.5)*1.1+2.4*exp(-x*x*34.-a*a));
      float full=exp(-x*x*9.)*exp(-c*c)*1.7+2.6*exp(-x*x*70.-e*e);
      float k=mix(dipped*2.6,dipped*2.+full*1.7,uBeamHigh);
      vec3 l=-normalize(v); float d2=dot(v,v);
      directLight.direction=normalize((viewMatrix*vec4(l,0.)).xyz);
      directLight.color=uBeamColor*(uBeam.w*k*900./(d2*.55+90.)*smoothstep(230.,120.,z)*smoothstep(.4,2.5,z));
      directLight.visible=true;
      RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
      // Rough ground sends much of a low light back towards the car, unlike a smooth matt surface
      float faces=dot(geometryNormal,directLight.direction);
      reflectedLight.directDiffuse+=directLight.color*BRDF_Lambert(material.diffuseColor)*clamp(faces*12.,0.,1.)*(1.-clamp(faces,0.,1.))*(.6-.1*uWet);
    }
  }
}
#endif
`;

/** Gives a built-in material the world's haze and lamps, plus whatever `patch` adds. */
export function lit<T extends Material>(material: T, patch: Patch): T {
  const { lamps = true, fog = true, lampDiffuse = 1 } = patch;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, shared, patch.uniforms);
    if (drawsLite(material)) {
      shader.vertexShader = liteVertex(shader.vertexShader, patch, MAX_LAMPS);
      shader.fragmentShader = liteFragment(patch);
      return;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nuniform float uTime, uWind;\nuniform vec3 uOrigin;\n${patch.vertexPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${patch.vertexNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${patch.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 w=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            w=instanceMatrix*w;
          #endif
          vWorld=(modelMatrix*w).xyz;
        }`);
    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld;
        uniform float uTime, uNight, uWet, uSnow;
        uniform vec3 uOrigin, uLampColor, uBeamColor, uBeamAhead, uBeamRight; uniform vec4 uBeam; uniform float uBeamHigh;
        uniform vec4 uLamps[${MAX_LAMPS}];
        uniform int uLampCount;
        ${SKY_GLSL}${FOG_GLSL}${SURFACE_GLSL}
        #define CLOUD_SHADE
        uniform sampler2D tCloudShade; uniform vec4 uCloudShade;
        float cloudShade(vec3 p){
          if(uCloudShade.w<=0.) return 1.;
          vec2 at=(p.xz+uCloudShade.xy)*uCloudShade.z;
          return mix(1.,texture2D(tCloudShade,at+.5).r,uCloudShade.w*smoothstep(.5,.4,max(abs(at.x),abs(at.y))));
        }
        /** How open a place is to the sky, from 0 in a deep gap to 1. */
        float gOpen=1.;
        /** How brightly a place shines by itself. It travels in the picture's alpha, above 1, and is what the bloom grows from. */
        float gShine=0.;
        /** Tilts a normal (in view space) by the slope read from a texture. */
        vec3 tilted(vec3 n, vec2 at, vec2 b){
          vec3 q0=dFdx(-vViewPosition), q1=dFdy(-vViewPosition); vec2 s0=dFdx(at), s1=dFdy(at);
          vec3 a=cross(q1,n), c=cross(n,q0); vec3 t=a*s0.x+c*s1.x, u=a*s0.y+c*s1.y;
          float big=max(dot(t,t),dot(u,u)); return big<=0.?n:normalize(n+(t*b.x+u*b.y)*inversesqrt(big)*(gl_FrontFacing?1.:-1.));
        }
        ${patch.fragmentPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${patch.color ?? ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${patch.surface ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${patch.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${patch.emissive ?? ''}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${patch.physical ?? ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse*=gOpen; reflectedLight.indirectSpecular*=gOpen; reflectedLight.directDiffuse*=mix(1.,gOpen,.4);
        ${patch.lit ?? ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gShine=dot(totalEmissiveRadiance,vec3(.2126,.7152,.0722)); ${patch.final ?? ''}
        #ifdef OPAQUE
          gl_FragColor.a=1.+clamp(gShine*exp(-length(vWorld-cameraPosition)*uAir.z*.8),0.,40.);
        #endif`)
      .replace('#include <fog_fragment>', `${fog ? 'gl_FragColor.rgb=aerial(gl_FragColor.rgb,vWorld);' : ''}
        // One broken pixel would spread over the whole picture with the glow
        if(any(isnan(gl_FragColor))||any(isinf(gl_FragColor))) gl_FragColor=vec4(0.,0.,0.,1.);`);
    if (lamps) {
      fragment = fragment.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${LAMP_LOOP(lampDiffuse)}`);
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => (drawsLite(material) ? `${patch.key}/lite` : patch.key);
  return material;
}

import * as THREE from 'three';
import { CHANNEL_COUNT, GLOW, GLOW_COUNT } from './vehicleShapes.js';

const CLEARCOAT_ROUGHNESS = 0.06;

/*
 * Vertex attributes read here:
 *   color    the part's own colour
 *   surface  roughness, metalness, clearcoat, reflection strength
 *   part     colour channel (0 = own colour), unlit flag
 *   wheel    kind (0 none, 1 rolls, 2 rolls and steers), then the axle centre
 */
const VERTEX_PARS = `
attribute vec4 surface;
attribute vec2 part;
attribute vec4 wheel;
uniform vec3 uChannels[${CHANNEL_COUNT}];
uniform mat3 uTilt;
uniform vec2 uWheel;
varying vec3 vPartColor;
varying vec4 vSurface;
varying float vUnlit;
vec3 turnWheel(vec3 v) {
  float c = cos(uWheel.x);
  float s = sin(uWheel.x);
  v = vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
  if (wheel.x > 1.5) {
    c = cos(uWheel.y);
    s = sin(uWheel.y);
    v = vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
  }
  return v;
}
void main() {
  vSurface = surface;
  vUnlit = part.y;
  int channel = int(part.x + 0.5);
  vPartColor = channel == 0 ? color : uChannels[channel];
`;

const FRAGMENT_PARS = `
varying vec3 vPartColor;
varying vec4 vSurface;
varying float vUnlit;
`;

function patchShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = 'attribute vec3 color;\n' + shader.vertexShader
    .replace('void main() {', VERTEX_PARS)
    .replace(
      '#include <beginnormal_vertex>',
      'vec3 objectNormal = wheel.x > 0.5 ? turnWheel(normal) : uTilt * normal;'
    )
    .replace(
      '#include <begin_vertex>',
      'vec3 transformed = wheel.x > 0.5 ? wheel.yzw + turnWheel(position - wheel.yzw) : uTilt * position;'
    );
  shader.fragmentShader = FRAGMENT_PARS + shader.fragmentShader
    .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4(vPartColor, 1.0);')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.x;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
    .replace(
      '#include <envmap_physical_pars_fragment>',
      THREE.ShaderChunk.envmap_physical_pars_fragment.replace(/\* envMapIntensity/g, '* vSurface.w')
    )
    .replace(
      '#include <lights_physical_fragment>',
      THREE.ShaderChunk.lights_physical_fragment
        .replace('material.clearcoat = clearcoat;', 'material.clearcoat = vSurface.z;')
        // Fully coated parts are glass, which reflects more than paint does
        .replace('pow2( reflectivity )', 'pow2( vSurface.z > 0.96 ? 0.96 : 0.5 )')
    )
    .replace(
      'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
      'gl_FragColor = vec4(mix(outgoingLight, vPartColor, vUnlit), 1.0);'
    );
}

/** One material draws a whole car: paint, glass, chrome, tyres and lamps. */
export function createCarMaterial(uniforms, glossy) {
  const material = glossy
    ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: CLEARCOAT_ROUGHNESS })
    : new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => patchShader(shader, uniforms);
  material.customProgramCacheKey = () => 'car';
  return material;
}

const GLOW_VERTEX = `
attribute vec3 corner;
attribute float channel;
uniform vec4 uGlows[${GLOW_COUNT}];
uniform mat3 uTilt;
uniform float uHeadlightScale;
varying vec2 vCorner;
varying vec4 vGlow;
varying float vShadow;
#include <fog_pars_vertex>
void main() {
  int index = int(channel + 0.5);
  vGlow = uGlows[index];
  vShadow = index == ${GLOW.SHADOW} ? 1.0 : 0.0;
  vCorner = uv * 2.0 - 1.0;
  bool flatOnRoad = index == ${GLOW.SHADOW} || index == ${GLOW.UNDERGLOW};
  vec3 local = position + corner * (index == ${GLOW.HEADLIGHT} ? uHeadlightScale : 1.0);
  if (vGlow.a <= 0.0) local = position;
  vec4 mvPosition = modelViewMatrix * vec4(flatOnRoad ? local : uTilt * local, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const GLOW_FRAGMENT = `
varying vec2 vCorner;
varying vec4 vGlow;
varying float vShadow;
#include <common>
#include <fog_pars_fragment>
void main() {
  float r = length(vCorner);
  float fade;
  if (vShadow > 0.5) {
    float t = clamp((r - 0.219) / 0.75, 0.0, 1.0);
    fade = t < 0.55 ? mix(0.72, 0.40, t / 0.55) : mix(0.40, 0.0, (t - 0.55) / 0.45);
  } else {
    float t = clamp((r - 0.0625) / 0.875, 0.0, 1.0);
    fade = t < 0.4 ? mix(0.95, 0.45, t / 0.4) : mix(0.45, 0.0, (t - 0.4) / 0.6);
  }
  float alpha = fade * vGlow.a;
  gl_FragColor = vec4(vGlow.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
  #include <fog_fragment>
  // The shadow darkens what is behind it, lights only add to it
  gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * vShadow);
}`;

/** One material draws a car's ground shadow, light glow and underglow. */
export function createGlowMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uniforms),
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT
  });
}

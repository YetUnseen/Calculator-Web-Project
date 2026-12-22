import * as THREE from 'three';
import { clamp } from '../core/math.js';

const FULLSCREEN_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BRIGHT_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uThreshold;
uniform float uKnee;
uniform float uNightBoost;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float maxCh = max(c.r, max(c.g, c.b));
  float br = mix(luma, maxCh, 0.55 + uNightBoost * 0.25);
  float thr = max(0.35, uThreshold - uNightBoost * 0.14);
  float soft = clamp(br - thr + uKnee, 0.0, 2.0 * uKnee);
  soft = (soft * soft) / (4.0 * uKnee + 0.0001);
  float contrib = max(soft, br - thr) / max(br, 0.0001);
  gl_FragColor = vec4(c * max(contrib, 0.0), 1.0);
}`;

const BLUR_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uTexelSize;
uniform vec2 uDirection;
void main() {
  vec2 stepUv = uDirection * uTexelSize * 1.45;
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
  sum += texture2D(tDiffuse, vUv + stepUv * 1.0).rgb * 0.1945946;
  sum += texture2D(tDiffuse, vUv - stepUv * 1.0).rgb * 0.1945946;
  sum += texture2D(tDiffuse, vUv + stepUv * 2.0).rgb * 0.1216216;
  sum += texture2D(tDiffuse, vUv - stepUv * 2.0).rgb * 0.1216216;
  sum += texture2D(tDiffuse, vUv + stepUv * 3.0).rgb * 0.054054;
  sum += texture2D(tDiffuse, vUv - stepUv * 3.0).rgb * 0.054054;
  sum += texture2D(tDiffuse, vUv + stepUv * 4.0).rgb * 0.016216;
  sum += texture2D(tDiffuse, vUv - stepUv * 4.0).rgb * 0.016216;
  gl_FragColor = vec4(sum, 1.0);
}`;

const COMPOSITE_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uVignette;
uniform float uChromatic;
uniform float uExposure;
uniform float uApplyACES;
uniform vec3 uCityTint;
uniform float uCityGlow;

vec3 rrtAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFilmic(vec3 color, float exposure) {
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777)
  );
  const mat3 ACESOutputMat = mat3(
    vec3( 1.60475, -0.10208, -0.00327),
    vec3(-0.53108,  1.10813, -0.07276),
    vec3(-0.07367, -0.00605,  1.07602)
  );
  color *= exposure / 0.6;
  color = ACESInputMat * color;
  color = rrtAndODTFit(color);
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}
vec3 linToSRGB(vec3 c) {
  return mix(pow(max(c, vec3(0.0001)), vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}
void main() {
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);
  vec3 base;
  if (uChromatic > 0.00005 && r2 > 0.02) {
    vec2 shift = centered * (r2 * uChromatic);
    base.r = texture2D(tScene, clamp(vUv + shift, 0.001, 0.999)).r;
    base.g = texture2D(tScene, vUv).g;
    base.b = texture2D(tScene, clamp(vUv - shift, 0.001, 0.999)).b;
  } else {
    base = texture2D(tScene, vUv).rgb;
  }
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 col = base + bloom * uBloomStrength;
  if (uCityGlow > 0.001) {
    col += bloom * uCityTint * (uCityGlow * 0.22);
  }
  if (uApplyACES > 0.5) {
    col = acesFilmic(col, uExposure);
  }
  float vig = smoothstep(0.20, 0.85, r2);
  col *= (1.0 - vig * uVignette);
  col = linToSRGB(clamp(col, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

function screenMaterial(uniforms, fragmentShader) {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader
  });
}

const renderScene = (renderer, scene, camera) => renderer.render(scene, camera);

/** Bloom, vignette and colour fringing. Render targets only exist while the effect is on. */
export class PostFXPipeline {
  constructor(renderer, scene, camera, profile) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = profile.bloomEnabled;
    this.width = 1;
    this.height = 1;
    this.pixelRatio = 1;
    this._targets = null;
    this._smoothsEdges = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    this._useHDR = renderer.capabilities.isWebGL2 || !!renderer.extensions.get('OES_texture_half_float_linear');

    this._texelSize = new THREE.Vector2();
    this._bright = screenMaterial({
      tDiffuse: { value: null },
      uThreshold: { value: this._useHDR ? 0.80 : 0.72 },
      uKnee: { value: 0.22 },
      uNightBoost: { value: 0 }
    }, BRIGHT_FRAGMENT);
    this._blur = screenMaterial({
      tDiffuse: { value: null },
      uTexelSize: { value: this._texelSize },
      uDirection: { value: new THREE.Vector2(1, 0) }
    }, BLUR_FRAGMENT);
    this._composite = screenMaterial({
      tScene: { value: null },
      tBloom: { value: null },
      uBloomStrength: { value: 0.42 },
      uVignette: { value: 0.18 },
      uChromatic: { value: 0.001 },
      uExposure: { value: 1 },
      uApplyACES: { value: this._useHDR ? 1 : 0 },
      uCityTint: { value: new THREE.Color(0x0ea5e9) },
      uCityGlow: { value: 0 }
    }, COMPOSITE_FRAGMENT);

    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._bright);
    this._quad.frustumCulled = false;
    this._quadScene = new THREE.Scene();
    this._quadScene.add(this._quad);
    this._quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(width, height, pixelRatio) {
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    this._releaseTargets();
  }

  applyProfile(profile) {
    this.enabled = profile.bloomEnabled;
    if (!this.enabled) this._releaseTargets();
  }

  _releaseTargets() {
    if (!this._targets) return;
    this._targets.scene.dispose();
    this._targets.bright.dispose();
    this._targets.blurH.dispose();
    this._targets.blurV.dispose();
    this._targets = null;
  }

  _createTargets() {
    const w = Math.max(2, Math.floor(this.width * this.pixelRatio));
    const h = Math.max(2, Math.floor(this.height * this.pixelRatio));
    const halfW = Math.max(2, w >> 1);
    const halfH = Math.max(2, h >> 1);
    const options = {
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: this._useHDR ? THREE.HalfFloatType : THREE.UnsignedByteType
    };
    const make = (tw, th) => new THREE.WebGLRenderTarget(tw, th, { ...options, depthBuffer: false });
    // The canvas's own edge smoothing does not reach a picture drawn off screen first
    const SceneTarget = this._smoothsEdges ? THREE.WebGLMultisampleRenderTarget : THREE.WebGLRenderTarget;
    this._texelSize.set(1 / halfW, 1 / halfH);
    this._targets = {
      scene: new SceneTarget(w, h, { ...options, depthBuffer: true }),
      bright: make(halfW, halfH),
      blurH: make(halfW, halfH),
      blurV: make(halfW, halfH)
    };
  }

  _pass(material, target) {
    this._quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this._quadScene, this._quadCamera);
  }

  /** Calls `run` with the renderer set the way the scene is drawn, which decides its shaders. */
  prepareScene(run) {
    const { renderer } = this;
    if (this.enabled && !this._targets) this._createTargets();
    const { toneMapping } = renderer;
    // With effects the scene stays in linear HDR; tone mapping happens in the composite pass
    if (this.enabled && this._useHDR) renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.enabled ? this._targets.scene : null);
    run(renderer, this.scene, this.camera);
    renderer.toneMapping = toneMapping;
    renderer.setRenderTarget(null);
  }

  /** Draws the scene to the screen. `fx`: speedFrac, slipstream, isNight, inCity, inTunnel, wetRoad. */
  render(fx) {
    const { renderer } = this;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.width, this.height);
    this.prepareScene(renderScene);
    if (!this.enabled) return;
    const { scene, bright, blurH, blurV } = this._targets;

    const speed = clamp(fx.speedFrac, 0, 1);
    this._bright.uniforms.uNightBoost.value = fx.isNight ? 1 : fx.inTunnel ? 0.75 : 0;
    const u = this._composite.uniforms;
    u.uBloomStrength.value = 0.30 + (fx.isNight ? 0.30 : 0) + (fx.inCity ? 0.14 : 0) +
      (fx.inTunnel ? 0.12 : 0) + (fx.wetRoad ? 0.08 : 0);
    u.uVignette.value = 0.12 + speed * 0.22 + (fx.inTunnel ? 0.10 : 0);
    u.uChromatic.value = 0.0005 + speed * speed * 0.0045 + clamp(fx.slipstream, 0, 1) * 0.0018;
    u.uExposure.value = renderer.toneMappingExposure;
    u.uCityGlow.value = fx.inCity ? (fx.isNight ? 0.85 : 0.35) : 0;

    this._bright.uniforms.tDiffuse.value = scene.texture;
    this._pass(this._bright, bright);
    const blur = this._blur.uniforms;
    blur.tDiffuse.value = bright.texture;
    blur.uDirection.value.set(1, 0);
    this._pass(this._blur, blurH);
    blur.tDiffuse.value = blurH.texture;
    blur.uDirection.value.set(0, 1);
    this._pass(this._blur, blurV);
    u.tScene.value = scene.texture;
    u.tBloom.value = blurV.texture;
    this._pass(this._composite, null);
  }
}

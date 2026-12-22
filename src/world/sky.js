import * as THREE from 'three';
import { lerp, smoothstep } from '../core/math.js';
import { WEATHER_PRESETS } from './weather.js';

const MOUNTAIN_RADIUS = 740;

export const sky = {
  initSkyAndFog() {
    const preset = WEATHER_PRESETS[0];
    this.scene.fog = new THREE.Fog(preset.fogColor, preset.fogNear, preset.fogFar);
    this.scene.background = new THREE.Color(preset.fogColor);

    const skyGeo = new THREE.SphereGeometry(400, 32, 20);
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(preset.skyTop) },
      uHorizonColor: { value: new THREE.Color(preset.skyHorizon) },
      uSunColor: { value: new THREE.Color(preset.sunColor) },
      uCloudColor: { value: new THREE.Color(preset.cloudTint) },
      uCloudAlpha: { value: preset.cloudAlpha },
      uStarAlpha: { value: preset.starAlpha },
      uSunDir: { value: new THREE.Vector3(...preset.sunDir).normalize() },
      uTime: { value: 0 }
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: [
        'varying vec3 vWorldDir;',
        'void main() {',
        '  vWorldDir = normalize(position);',
        // Depth pinned to the far edge, so no view distance can cut the sky off
        '  gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uTopColor;',
        'uniform vec3 uHorizonColor;',
        'uniform vec3 uSunColor;',
        'uniform vec3 uCloudColor;',
        'uniform float uCloudAlpha;',
        'uniform float uStarAlpha;',
        'uniform vec3 uSunDir;',
        'uniform float uTime;',
        'varying vec3 vWorldDir;',
        'float hash(vec2 p) {',
        '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);',
        '}',
        'float noise(vec2 p) {',
        '  vec2 i = floor(p);',
        '  vec2 f = fract(p);',
        '  f = f * f * (3.0 - 2.0 * f);',
        '  float a = hash(i);',
        '  float b = hash(i + vec2(1.0, 0.0));',
        '  float c = hash(i + vec2(0.0, 1.0));',
        '  float d = hash(i + vec2(1.0, 1.0));',
        '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
        '}',
        'void main() {',
        '  vec3 dir = normalize(vWorldDir);',
        '  float h = clamp(dir.y, 0.0, 1.0);',
        '  vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.56));',
        '  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);',
        '  col += uSunColor * pow(sunDot, 12.0) * 0.28;',
        '  col += uSunColor * smoothstep(0.9978, 0.9994, sunDot) * 1.15;',
        '  if (dir.y > 0.03) {',
        '    vec2 uv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.008, uTime * 0.003);',
        '    float n = noise(uv) * 0.6 + noise(uv * 2.2) * 0.4;',
        '    float cMask = smoothstep(0.54, 0.80, n) * smoothstep(0.03, 0.22, dir.y);',
        '    col = mix(col, uCloudColor, cMask * uCloudAlpha);',
        '  }',
        '  if (uStarAlpha > 0.01 && dir.y > 0.08) {',
        '    vec2 starCoord = vec2(atan(dir.z, dir.x) * 90.0, asin(clamp(dir.y, -1.0, 1.0)) * 180.0);',
        '    vec2 starCell = floor(starCoord);',
        '    vec2 starFrac = fract(starCoord) - 0.5;',
        '    float rnd = hash(starCell);',
        '    vec2 jitter = vec2(hash(starCell + 13.7), hash(starCell + 41.3)) - 0.5;',
        '    float dist = length(starFrac - jitter * 0.55);',
        '    float star = step(0.982, rnd) * smoothstep(0.24, 0.03, dist) * smoothstep(0.08, 0.35, dir.y);',
        '    col += vec3(0.88, 0.92, 1.0) * star * uStarAlpha;',
        '  }',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = 1; // after other solid things, so hidden sky is never shaded
    this.scene.add(this.skyDome);

    // Distant horizon mountain silhouette ring with snow-capped ridge vertex shading
    const segs = 96;
    const rad = MOUNTAIN_RADIUS;
    const mPos = [];
    const mCols = [];
    const mIdx = [];
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const ridge =
        22 +
        Math.sin(ang * 5.0 + 0.4) * 16 +
        Math.cos(ang * 11.0 + 1.2) * 10 +
        Math.sin(ang * 19.0) * 6;
      mPos.push(x, -35, z);
      mPos.push(x, ridge, z);
      // Base rock vs snow-capped peak vertex colors (modulated by mountainMat color)
      mCols.push(0.58, 0.62, 0.68);
      const snowCap = smoothstep(26, 44, ridge);
      mCols.push(lerp(0.88, 1.38, snowCap), lerp(0.90, 1.40, snowCap), lerp(0.95, 1.46, snowCap));
      if (i < segs) {
        const b = i * 2;
        mIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    mGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCols, 3));
    mGeo.setIndex(mIdx);
    this.mountainMat = new THREE.MeshBasicMaterial({
      color: preset.mountainColor,
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: true
    });
    this.mountainRing = new THREE.Mesh(mGeo, this.mountainMat);
    this.mountainRing.frustumCulled = false;
    this.scene.add(this.mountainRing);

    // Lights
    this.ambientLight = new THREE.AmbientLight(preset.ambientColor, preset.ambientIntensity);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(
      preset.hemiSky,
      preset.hemiGround,
      preset.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
    this.sunLight.position.set(140, 220, -160);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.camera.left = -56;
    this.sunLight.shadow.camera.right = 56;
    this.sunLight.shadow.camera.top = 90;
    this.sunLight.shadow.camera.bottom = -25;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this.sunLight.target.position.set(0, 0, -45);
  },

  /** Keeps the mountains inside the view distance. The sky itself is always drawn at the far edge. */
  fitSkyToView(viewDistance) {
    this.mountainRing.scale.setScalar(Math.min(1, (viewDistance * 0.92) / MOUNTAIN_RADIUS));
  }
};

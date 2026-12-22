import * as THREE from 'three';

function disposeScene(scene) {
  scene.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  });
}

/**
 * Reflections for shiny surfaces. Builds a small lit scene for each weather and setting (highway
 * or city), blurs it once into an environment map, and keeps the result for next time.
 */
export class EnvironmentReflector {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this._cache = new Map();
    this._envScene = null;
    this._pmrem = new THREE.PMREMGenerator(renderer);
  }

  _buildEnvScene(preset, inCity) {
    const envScene = new THREE.Scene();
    const p = preset || {};
    const skyTop = new THREE.Color(p.skyTop);
    const skyHorizon = new THREE.Color(p.skyHorizon);
    const groundColor = new THREE.Color(p.hemiGround);
    const sunColor = new THREE.Color(p.sunColor);
    const sd = Array.isArray(p.sunDir) ? p.sunDir : [0.42, 0.72, -0.55];
    const sunDir = new THREE.Vector3(sd[0], sd[1], sd[2]).normalize();
    const isNight = !!p.isNight;
    const isWet = !!p.wetRoad;
    const sunBoost = isNight ? 1.5 : p.id === 'sunset' ? 3.2 : 3.8;

    const skyGeo = new THREE.SphereGeometry(40, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTop: { value: skyTop },
        uHorizon: { value: skyHorizon },
        uGround: { value: groundColor },
        uSunColor: { value: sunColor },
        uSunDir: { value: sunDir },
        uSunBoost: { value: sunBoost },
        uCityGlow: { value: inCity ? (isNight ? 0.85 : 0.42) : 0.0 },
        uWetBoost: { value: isWet ? 0.35 : 0.0 }
      },
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = normalize(position);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vDir;',
        'uniform vec3 uTop;',
        'uniform vec3 uHorizon;',
        'uniform vec3 uGround;',
        'uniform vec3 uSunColor;',
        'uniform vec3 uSunDir;',
        'uniform float uSunBoost;',
        'uniform float uCityGlow;',
        'uniform float uWetBoost;',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  float h = d.y;',
        '  vec3 col = h >= 0.0',
        '    ? mix(uHorizon, uTop, pow(max(clamp(h, 0.0, 1.0), 0.0001), 0.55))',
        '    : mix(uHorizon * (0.45 + uWetBoost), uGround, pow(max(clamp(-h, 0.0, 1.0), 0.0001), 0.45));',
        '  float horizonBand = exp(-abs(h) * 9.0);',
        '  col += uHorizon * (0.28 + uCityGlow * 0.45) * horizonBand;',
        '  if (uCityGlow > 0.01) {',
        '    float neonBand = exp(-abs(h - 0.07) * 14.0);',
        '    vec3 cityTint = mix(vec3(0.08, 0.72, 0.96), vec3(0.95, 0.25, 0.65), 0.5 + 0.5 * sin(d.x * 9.0 + d.z * 7.0));',
        '    col += cityTint * uCityGlow * neonBand * 0.9;',
        '  }',
        '  float s = max(dot(d, normalize(uSunDir)), 0.0001);',
        '  col += uSunColor * (pow(s, 96.0) * uSunBoost + pow(s, 12.0) * 0.45);',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <encodings_fragment>',
        '}'
      ].join('\n')
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    const cardGeo = new THREE.PlaneGeometry(1, 1);
    const addGlowCard = (hex, intensity, sx, sy, px, py, pz) => {
      const col = new THREE.Color(hex).multiplyScalar(intensity);
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        toneMapped: false
      });
      const mesh = new THREE.Mesh(cardGeo, mat);
      mesh.scale.set(sx, sy, 1);
      mesh.position.set(px, py, pz);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };

    if (inCity) {
      // City skyline & neon reflection panels around horizon + overhead streetlamps
      const neonPalette = isNight
        ? [0x38bdf8, 0xf472b6, 0x22d3ee, 0xfbbf24, 0xe0f2fe, 0xa855f7]
        : [0xe0f2fe, 0x7dd3fc, 0xfef3c7, 0xbae6fd, 0xf8fafc, 0x93c5fd];
      const intensity = isNight ? 2.6 : 1.7;
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const r = 26;
        const h = 2.0 + (i % 4) * 1.4;
        const w = 1.6 + (i % 3) * 0.9;
        const hex = neonPalette[i % neonPalette.length];
        addGlowCard(hex, intensity, w, h, Math.cos(ang) * r, 1.8 + (i % 3) * 1.8, Math.sin(ang) * r);
      }
      // Overhead urban luminaire ribbons for crisp roof & hood reflection streaks
      for (let j = -2; j <= 2; j++) {
        addGlowCard(0xfff1d6, isNight ? 2.4 : 1.6, 5.5, 0.9, 6.5, 11.5, j * 8.5);
        addGlowCard(0xdbeafe, isNight ? 2.1 : 1.5, 5.5, 0.9, -6.5, 11.5, j * 8.5);
      }
    } else {
      // Highway cloud bounce cards or nighttime gantry/streetlamp streaks
      const stripCol = isNight ? (p.lampGlow || 0xffd98a) : (p.cloudTint || 0xffffff);
      const stripBoost = isNight ? 2.1 : 1.45;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const r = 28;
        addGlowCard(stripCol, stripBoost, 6.0, 2.2, Math.cos(ang) * r, 8.5 + (i % 2) * 3.0, Math.sin(ang) * r);
      }
      if (isNight || p.id === 'sunset') {
        for (let j = -1; j <= 1; j++) {
          addGlowCard(0xffe6b3, 2.2, 4.2, 0.7, 5.5, 12.0, j * 11.0);
        }
      }
    }

    return envScene;
  }

  update(preset, inCity) {
    const key = inCity ? preset.id + ':city' : preset.id;
    let target = this._cache.get(key);
    if (!target) {
      const envScene = this._buildEnvScene(preset, inCity);
      target = this._pmrem.fromScene(envScene, 0.025, 0.1, 100);
      // The newest one stays until the next, because its shaders would go with it
      if (this._envScene) disposeScene(this._envScene);
      this._envScene = envScene;
      this._cache.set(key, target);
    }
    this.scene.environment = target.texture;
  }

  /** The GPU copies are gone after a lost context, so build them again on demand. */
  forget() {
    this._cache.clear();
    this._pmrem = new THREE.PMREMGenerator(this.renderer);
  }
}

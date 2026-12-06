/* ==========================================================================
   HIGHWAY FX — PROCEDURAL PMREM REFLECTIONS, WEBGL POST-FX & ZERO-GC PARTICLES
   - EnvironmentReflector: cached PMREM sky/sun/city-neon IBL maps per (preset, inCity)
   - PostFXPipeline: custom r128 WebGL bloom + speed vignette/chromatic polish
   - DrivingParticles: pooled zero-GC exhaust backfire flames, tire smoke, wet spray & wind streaks
   - Compatible with file://, browser globals (window.HighwayFX), and Node.js (module.exports)
   ========================================================================== */

(function (root) {
  'use strict';

  function getTHREE() {
    if (typeof THREE !== 'undefined') return THREE;
    if (root && root.THREE) return root.THREE;
    if (typeof globalThis !== 'undefined' && globalThis.THREE) return globalThis.THREE;
    if (typeof require === 'function') {
      try {
        return require('../vendor/three.min.js');
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function makeCanvas(w, h) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function disposeObject3D(obj) {
    if (!obj) return;
    obj.traverse((child) => {
      if (child.geometry && typeof child.geometry.dispose === 'function') {
        child.geometry.dispose();
      }
      if (child.material) {
        if (Array.isArray(child.material)) {
          for (let i = 0; i < child.material.length; i++) {
            if (child.material[i] && typeof child.material[i].dispose === 'function') {
              child.material[i].dispose();
            }
          }
        } else if (typeof child.material.dispose === 'function') {
          child.material.dispose();
        }
      }
    });
  }

  /* ==========================================================================
     1. ENVIRONMENT REFLECTOR (Procedural HDR-style PMREM IBL)
     ========================================================================== */
  class EnvironmentReflector {
    constructor(renderer, scene) {
      this.renderer = renderer || null;
      this.scene = scene || null;
      this._cache = Object.create(null);
      this._currentKey = '';
      this._pmrem = null;
      this._available = false;

      const T = getTHREE();
      if (
        T &&
        typeof T.PMREMGenerator === 'function' &&
        this.renderer &&
        typeof this.renderer.getContext === 'function' &&
        typeof this.renderer.render === 'function'
      ) {
        try {
          this._pmrem = new T.PMREMGenerator(this.renderer);
          if (typeof this._pmrem.compileEquirectangularShader === 'function') {
            this._pmrem.compileEquirectangularShader();
          }
          this._available = true;
        } catch (e) {
          this._pmrem = null;
          this._available = false;
        }
      }
    }

    _buildEnvScene(preset, inCity) {
      const T = getTHREE();
      const envScene = new T.Scene();
      const p = preset || {};
      const skyTop = new T.Color(p.skyTop !== undefined ? p.skyTop : 0x2563eb);
      const skyHorizon = new T.Color(p.skyHorizon !== undefined ? p.skyHorizon : 0xbfe0f7);
      const groundColor = new T.Color(p.hemiGround !== undefined ? p.hemiGround : 0x334155);
      const sunColor = new T.Color(p.sunColor !== undefined ? p.sunColor : 0xfff8e7);
      const sd = Array.isArray(p.sunDir) ? p.sunDir : [0.42, 0.72, -0.55];
      const sunDir = new T.Vector3(sd[0], sd[1], sd[2]).normalize();
      const isNight = !!p.isNight;
      const isWet = !!p.wetRoad;
      const sunBoost = isNight ? 1.5 : p.id === 'sunset' ? 3.2 : 3.8;

      const skyGeo = new T.SphereGeometry(40, 24, 16);
      const skyMat = new T.ShaderMaterial({
        side: T.BackSide,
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
      envScene.add(new T.Mesh(skyGeo, skyMat));

      const cardGeo = new T.PlaneGeometry(1, 1);
      const addGlowCard = (hex, intensity, sx, sy, px, py, pz) => {
        const col = new T.Color(hex).multiplyScalar(intensity);
        const mat = new T.MeshBasicMaterial({
          color: col,
          side: T.DoubleSide,
          toneMapped: false
        });
        const mesh = new T.Mesh(cardGeo, mat);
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
      const presetId = preset && preset.id ? String(preset.id) : 'afternoon';
      const cityFlag = !!inCity;
      const key = presetId + ':' + (cityFlag ? '1' : '0');

      if (this._currentKey === key && this._cache[key]) {
        return this._cache[key].texture;
      }

      if (this._cache[key]) {
        if (this.scene) this.scene.environment = this._cache[key].texture;
        this._currentKey = key;
        return this._cache[key].texture;
      }

      if (!this._available || !this._pmrem) {
        this._currentKey = key;
        return null;
      }

      let rt = null;
      let envScene = null;
      const prevTarget = typeof this.renderer.getRenderTarget === 'function' ? this.renderer.getRenderTarget() : null;
      try {
        envScene = this._buildEnvScene(preset, cityFlag);
        rt = this._pmrem.fromScene(envScene, 0.025, 0.1, 100);
        if (rt && rt.texture) {
          this._cache[key] = rt;
          if (this.scene) {
            this.scene.environment = rt.texture;
          }
          this._currentKey = key;
        }
      } catch (e) {
        rt = null;
      } finally {
        if (envScene) disposeObject3D(envScene);
        if (typeof this.renderer.setRenderTarget === 'function') {
          this.renderer.setRenderTarget(prevTarget);
        }
      }
      return rt ? rt.texture : null;
    }

    dispose() {
      const keys = Object.keys(this._cache);
      for (let i = 0; i < keys.length; i++) {
        const rt = this._cache[keys[i]];
        if (rt && typeof rt.dispose === 'function') {
          rt.dispose();
        }
      }
      this._cache = Object.create(null);
      this._currentKey = '';
      if (this.scene && this.scene.environment) {
        this.scene.environment = null;
      }
      if (this._pmrem && typeof this._pmrem.dispose === 'function') {
        this._pmrem.dispose();
      }
      this._pmrem = null;
      this._available = false;
    }
  }

  /* ==========================================================================
     2. POST-FX PIPELINE (Bloom + Speed Vignette/Chromatic + Night/City Glow)
     ========================================================================== */
  class PostFXPipeline {
    constructor(renderer, scene, camera, gfxProfile) {
      this.renderer = renderer || null;
      this.scene = scene || null;
      this.camera = camera || null;
      this.profile = gfxProfile || {};
      this.enabled = !!(this.profile && this.profile.bloomEnabled);

      this.width = 1280;
      this.height = 720;
      this.pixelRatio = (this.profile && this.profile.pixelRatio) || 1;
      this._initialized = false;
      this._useHDR = false;

      this.sceneRT = null;
      this.brightRT = null;
      this.blurRT_H = null;
      this.blurRT_V = null;
      this._quadScene = null;
      this._quadCam = null;
      this._quadMesh = null;
      this._brightMat = null;
      this._blurMat = null;
      this._compositeMat = null;
      this._texelSize = null;

      this._init();
    }

    _init() {
      const T = getTHREE();
      if (
        !T ||
        !this.renderer ||
        typeof this.renderer.render !== 'function' ||
        typeof this.renderer.setRenderTarget !== 'function' ||
        typeof T.WebGLRenderTarget !== 'function'
      ) {
        return;
      }

      try {
        if (typeof this.renderer.getSize === 'function') {
          const sz = new T.Vector2();
          this.renderer.getSize(sz);
          if (sz.x > 0 && sz.y > 0) {
            this.width = sz.x;
            this.height = sz.y;
          }
        }
        if (typeof this.renderer.getPixelRatio === 'function') {
          this.pixelRatio = this.renderer.getPixelRatio() || this.pixelRatio;
        }

        const caps = this.renderer.capabilities || {};
        const exts = this.renderer.extensions;
        this._useHDR =
          !!T.HalfFloatType &&
          (!!caps.isWebGL2 || (exts && typeof exts.get === 'function' && !!exts.get('OES_texture_half_float_linear')));

        const rtType = this._useHDR ? T.HalfFloatType : T.UnsignedByteType;
        const rtW = Math.max(2, Math.floor(this.width * this.pixelRatio));
        const rtH = Math.max(2, Math.floor(this.height * this.pixelRatio));
        const halfW = Math.max(2, Math.floor(rtW * 0.5));
        const halfH = Math.max(2, Math.floor(rtH * 0.5));

        const baseOpts = {
          minFilter: T.LinearFilter,
          magFilter: T.LinearFilter,
          format: T.RGBAFormat,
          type: rtType,
          encoding: T.LinearEncoding
        };

        this.sceneRT = new T.WebGLRenderTarget(rtW, rtH, Object.assign({ depthBuffer: true, stencilBuffer: false }, baseOpts));
        this.brightRT = new T.WebGLRenderTarget(halfW, halfH, Object.assign({ depthBuffer: false, stencilBuffer: false }, baseOpts));
        this.blurRT_H = new T.WebGLRenderTarget(halfW, halfH, Object.assign({ depthBuffer: false, stencilBuffer: false }, baseOpts));
        this.blurRT_V = new T.WebGLRenderTarget(halfW, halfH, Object.assign({ depthBuffer: false, stencilBuffer: false }, baseOpts));

        const fullscreenVert = [
          'varying vec2 vUv;',
          'void main() {',
          '  vUv = uv;',
          '  gl_Position = vec4(position.xy, 0.0, 1.0);',
          '}'
        ].join('\n');

        this._brightMat = new T.ShaderMaterial({
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            tDiffuse: { value: this.sceneRT.texture },
            uThreshold: { value: this._useHDR ? 0.80 : 0.72 },
            uKnee: { value: 0.22 },
            uNightBoost: { value: 0.0 }
          },
          vertexShader: fullscreenVert,
          fragmentShader: [
            'varying vec2 vUv;',
            'uniform sampler2D tDiffuse;',
            'uniform float uThreshold;',
            'uniform float uKnee;',
            'uniform float uNightBoost;',
            'void main() {',
            '  vec3 c = texture2D(tDiffuse, vUv).rgb;',
            '  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));',
            '  float maxCh = max(c.r, max(c.g, c.b));',
            '  float br = mix(luma, maxCh, 0.55 + uNightBoost * 0.25);',
            '  float thr = max(0.35, uThreshold - uNightBoost * 0.14);',
            '  float soft = clamp(br - thr + uKnee, 0.0, 2.0 * uKnee);',
            '  soft = (soft * soft) / (4.0 * uKnee + 0.0001);',
            '  float contrib = max(soft, br - thr) / max(br, 0.0001);',
            '  gl_FragColor = vec4(c * max(contrib, 0.0), 1.0);',
            '}'
          ].join('\n')
        });

        this._texelSize = new T.Vector2(1 / halfW, 1 / halfH);
        this._blurMat = new T.ShaderMaterial({
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            tDiffuse: { value: this.brightRT.texture },
            uTexelSize: { value: this._texelSize },
            uDirection: { value: new T.Vector2(1, 0) }
          },
          vertexShader: fullscreenVert,
          fragmentShader: [
            'varying vec2 vUv;',
            'uniform sampler2D tDiffuse;',
            'uniform vec2 uTexelSize;',
            'uniform vec2 uDirection;',
            'void main() {',
            '  vec2 stepUv = uDirection * uTexelSize * 1.45;',
            '  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 1.0).rgb * 0.1945946;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 1.0).rgb * 0.1945946;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 2.0).rgb * 0.1216216;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 2.0).rgb * 0.1216216;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 3.0).rgb * 0.054054;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 3.0).rgb * 0.054054;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 4.0).rgb * 0.016216;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 4.0).rgb * 0.016216;',
            '  gl_FragColor = vec4(sum, 1.0);',
            '}'
          ].join('\n')
        });

        this._compositeMat = new T.ShaderMaterial({
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            tScene: { value: this.sceneRT.texture },
            tBloom: { value: this.blurRT_V.texture },
            uBloomStrength: { value: 0.42 },
            uVignette: { value: 0.18 },
            uChromatic: { value: 0.001 },
            uExposure: { value: this.renderer.toneMappingExposure || 1.06 },
            uApplyACES: { value: this._useHDR ? 1.0 : 0.0 },
            uCityTint: { value: new T.Color(0x0ea5e9) },
            uCityGlow: { value: 0.0 }
          },
          vertexShader: fullscreenVert,
          fragmentShader: [
            'varying vec2 vUv;',
            'uniform sampler2D tScene;',
            'uniform sampler2D tBloom;',
            'uniform float uBloomStrength;',
            'uniform float uVignette;',
            'uniform float uChromatic;',
            'uniform float uExposure;',
            'uniform float uApplyACES;',
            'uniform vec3 uCityTint;',
            'uniform float uCityGlow;',
            '',
            'vec3 rrtAndODTFit(vec3 v) {',
            '  vec3 a = v * (v + 0.0245786) - 0.000090537;',
            '  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;',
            '  return a / b;',
            '}',
            'vec3 acesFilmic(vec3 color, float exposure) {',
            '  const mat3 ACESInputMat = mat3(',
            '    vec3(0.59719, 0.07600, 0.02840),',
            '    vec3(0.35458, 0.90834, 0.13383),',
            '    vec3(0.04823, 0.01566, 0.83777)',
            '  );',
            '  const mat3 ACESOutputMat = mat3(',
            '    vec3( 1.60475, -0.10208, -0.00327),',
            '    vec3(-0.53108,  1.10813, -0.07276),',
            '    vec3(-0.07367, -0.00605,  1.07602)',
            '  );',
            '  color *= exposure / 0.6;',
            '  color = ACESInputMat * color;',
            '  color = rrtAndODTFit(color);',
            '  color = ACESOutputMat * color;',
            '  return clamp(color, 0.0, 1.0);',
            '}',
            'vec3 linToSRGB(vec3 c) {',
            '  return mix(pow(max(c, vec3(0.0001)), vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));',
            '}',
            'void main() {',
            '  vec2 centered = vUv - 0.5;',
            '  float r2 = dot(centered, centered);',
            '  vec3 base;',
            '  if (uChromatic > 0.00005 && r2 > 0.02) {',
            '    vec2 shift = centered * (r2 * uChromatic);',
            '    base.r = texture2D(tScene, clamp(vUv + shift, 0.001, 0.999)).r;',
            '    base.g = texture2D(tScene, vUv).g;',
            '    base.b = texture2D(tScene, clamp(vUv - shift, 0.001, 0.999)).b;',
            '  } else {',
            '    base = texture2D(tScene, vUv).rgb;',
            '  }',
            '  vec3 bloom = texture2D(tBloom, vUv).rgb;',
            '  vec3 col = base + bloom * uBloomStrength;',
            '  if (uCityGlow > 0.001) {',
            '    col += bloom * uCityTint * (uCityGlow * 0.22);',
            '  }',
            '  if (uApplyACES > 0.5) {',
            '    col = acesFilmic(col, uExposure);',
            '  }',
            '  float vig = smoothstep(0.20, 0.85, r2);',
            '  col *= (1.0 - vig * uVignette);',
            '  col = linToSRGB(clamp(col, 0.0, 1.0));',
            '  gl_FragColor = vec4(col, 1.0);',
            '}'
          ].join('\n')
        });

        const quadGeo = new T.PlaneGeometry(2, 2);
        this._quadScene = new T.Scene();
        this._quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this._quadMesh = new T.Mesh(quadGeo, this._brightMat);
        this._quadMesh.frustumCulled = false;
        this._quadScene.add(this._quadMesh);

        this._initialized = true;
      } catch (e) {
        this._initialized = false;
      }
    }

    setSize(w, h, pixelRatio) {
      if (w > 0) this.width = w;
      if (h > 0) this.height = h;
      if (pixelRatio > 0) this.pixelRatio = pixelRatio;

      if (!this._initialized) return;
      const rtW = Math.max(2, Math.floor(this.width * this.pixelRatio));
      const rtH = Math.max(2, Math.floor(this.height * this.pixelRatio));
      const halfW = Math.max(2, Math.floor(rtW * 0.5));
      const halfH = Math.max(2, Math.floor(rtH * 0.5));

      this.sceneRT.setSize(rtW, rtH);
      this.brightRT.setSize(halfW, halfH);
      this.blurRT_H.setSize(halfW, halfH);
      this.blurRT_V.setSize(halfW, halfH);
      if (this._texelSize) {
        this._texelSize.set(1 / halfW, 1 / halfH);
      }
    }

    applyProfile(profile) {
      this.profile = profile || {};
      this.enabled = !!(this.profile && this.profile.bloomEnabled);
      if (this.profile && this.profile.pixelRatio && this.profile.pixelRatio !== this.pixelRatio) {
        this.setSize(this.width, this.height, this.profile.pixelRatio);
      }
    }

    render(dt, fxState) {
      if (!this.renderer || !this.scene || !this.camera) return;

      if (!this.enabled || !this._initialized) {
        this.renderer.setRenderTarget(null);
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, this.width, this.height);
        this.renderer.render(this.scene, this.camera);
        return;
      }

      const fx = fxState || {};
      const speedFrac = clamp(
        fx.speedFrac !== undefined
          ? fx.speedFrac
          : fx.speedKmh !== undefined
          ? fx.speedKmh / 320
          : fx.speedMs !== undefined
          ? fx.speedMs / 90
          : 0,
        0,
        1
      );
      const isNight = !!fx.isNight;
      const inCity = !!fx.inCity;
      const inTunnel = !!fx.inTunnel;
      const wetRoad = !!fx.wetRoad;
      const slipstream = clamp(fx.slipstream || 0, 0, 1);

      const nightGlow = isNight ? 1.0 : inTunnel ? 0.75 : 0.0;
      const bloomStrength =
        fx.bloomStrength !== undefined
          ? fx.bloomStrength
          : 0.30 + (isNight ? 0.30 : 0.0) + (inCity ? 0.14 : 0.0) + (inTunnel ? 0.12 : 0.0) + (wetRoad ? 0.08 : 0.0);

      this._brightMat.uniforms.uNightBoost.value = nightGlow;
      this._compositeMat.uniforms.uBloomStrength.value = bloomStrength;
      this._compositeMat.uniforms.uVignette.value = 0.12 + speedFrac * 0.22 + (inTunnel ? 0.10 : 0.0);
      this._compositeMat.uniforms.uChromatic.value = 0.0005 + speedFrac * speedFrac * 0.0045 + slipstream * 0.0018;
      this._compositeMat.uniforms.uExposure.value = this.renderer.toneMappingExposure || 1.06;
      this._compositeMat.uniforms.uCityGlow.value = inCity ? (isNight ? 0.85 : 0.35) : 0.0;

      const T = getTHREE();
      const prevToneMapping = this.renderer.toneMapping;
      const prevAutoClear = this.renderer.autoClear;

      this.renderer.setScissorTest(false);
      this.renderer.autoClear = true;

      try {
        // Pass 1: Scene -> sceneRT (preserve linear HDR when HalfFloatType is active)
        if (this._useHDR && T && T.NoToneMapping !== undefined) {
          this.renderer.toneMapping = T.NoToneMapping;
        }
        this.renderer.setRenderTarget(this.sceneRT);
        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);
      } finally {
        this.renderer.toneMapping = prevToneMapping;
      }

      // Pass 2: Half-res bright-pass threshold
      this._quadMesh.material = this._brightMat;
      this.renderer.setRenderTarget(this.brightRT);
      this.renderer.clear();
      this.renderer.render(this._quadScene, this._quadCam);

      // Pass 3: Horizontal Gaussian blur
      this._blurMat.uniforms.tDiffuse.value = this.brightRT.texture;
      this._blurMat.uniforms.uDirection.value.set(1, 0);
      this._quadMesh.material = this._blurMat;
      this.renderer.setRenderTarget(this.blurRT_H);
      this.renderer.clear();
      this.renderer.render(this._quadScene, this._quadCam);

      // Pass 4: Vertical Gaussian blur
      this._blurMat.uniforms.tDiffuse.value = this.blurRT_H.texture;
      this._blurMat.uniforms.uDirection.value.set(0, 1);
      this.renderer.setRenderTarget(this.blurRT_V);
      this.renderer.clear();
      this.renderer.render(this._quadScene, this._quadCam);

      // Pass 5: Composite to screen framebuffer (MUST leave renderTarget=null, scissorTest=false, full viewport)
      this._quadMesh.material = this._compositeMat;
      this.renderer.setRenderTarget(null);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.clear();
      this.renderer.render(this._quadScene, this._quadCam);

      this.renderer.autoClear = prevAutoClear;
      this.renderer.setRenderTarget(null);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.width, this.height);
    }

    dispose() {
      if (this.sceneRT) this.sceneRT.dispose();
      if (this.brightRT) this.brightRT.dispose();
      if (this.blurRT_H) this.blurRT_H.dispose();
      if (this.blurRT_V) this.blurRT_V.dispose();
      if (this._brightMat) this._brightMat.dispose();
      if (this._blurMat) this._blurMat.dispose();
      if (this._compositeMat) this._compositeMat.dispose();
      if (this._quadMesh && this._quadMesh.geometry) this._quadMesh.geometry.dispose();
      this._initialized = false;
    }
  }

  /* ==========================================================================
     3. DRIVING PARTICLES (Pooled, Zero-GC Smoke, Wet Spray, Wind & Backfire)
     ========================================================================== */
  function makeSoftPuffTexture(T) {
    const c = makeCanvas(64, 64);
    if (!c) return null;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    g.addColorStop(0.45, 'rgba(245, 250, 255, 0.45)');
    g.addColorStop(1.0, 'rgba(240, 248, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new T.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function makeFlameTexture(T) {
    const c = makeCanvas(64, 128);
    if (!c) return null;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 64, 128);

    const outer = ctx.createRadialGradient(32, 92, 4, 32, 66, 56);
    outer.addColorStop(0.0, 'rgba(255, 245, 210, 1.0)');
    outer.addColorStop(0.28, 'rgba(255, 165, 35, 0.92)');
    outer.addColorStop(0.65, 'rgba(245, 85, 15, 0.45)');
    outer.addColorStop(1.0, 'rgba(220, 40, 10, 0.0)');
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.moveTo(32, 6);
    ctx.quadraticCurveTo(58, 70, 44, 118);
    ctx.quadraticCurveTo(32, 126, 20, 118);
    ctx.quadraticCurveTo(6, 70, 32, 6);
    ctx.closePath();
    ctx.fill();

    const core = ctx.createRadialGradient(32, 98, 2, 32, 90, 24);
    core.addColorStop(0.0, 'rgba(235, 250, 255, 1.0)');
    core.addColorStop(0.5, 'rgba(70, 185, 255, 0.85)');
    core.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.ellipse(32, 92, 14, 28, 0, 0, Math.PI * 2);
    ctx.fill();

    const tex = new T.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  class DrivingParticles {
    constructor(scene, gfxProfile) {
      this.scene = scene || null;
      this.profile = gfxProfile || {};
      const T = getTHREE();

      const countBudget = Math.max(20, Number(this.profile.particleCount) || 80);
      this.puffCap = Math.min(200, Math.max(24, Math.round(countBudget * 1.5)));
      this.streakCap = Math.min(48, Math.max(12, Math.round(countBudget * 0.45)));
      this.flameCap = 16;

      this._puffCursor = 0;
      this._streakCursor = 0;
      this._flameCursor = 0;
      this._smokeEmitAcc = 0;
      this._sprayEmitAcc = 0;
      this._windEmitAcc = 0;
      this._randSeed = 1337;

      // Pre-allocated typed arrays for zero-GC puff simulation
      this._pPos = new Float32Array(this.puffCap * 3);
      this._pVel = new Float32Array(this.puffCap * 3);
      this._pCol = new Float32Array(this.puffCap * 3);
      this._pSize = new Float32Array(this.puffCap);
      this._pAlpha = new Float32Array(this.puffCap);
      this._pAge = new Float32Array(this.puffCap);
      this._pMaxAge = new Float32Array(this.puffCap);
      this._pGrowth = new Float32Array(this.puffCap);
      this._pActive = new Uint8Array(this.puffCap);

      // Pre-allocated typed arrays for zero-GC wind streaks
      this._sLinePos = new Float32Array(this.streakCap * 6);
      this._sLineCol = new Float32Array(this.streakCap * 6);
      this._sOrigin = new Float32Array(this.streakCap * 3);
      this._sVel = new Float32Array(this.streakCap * 3);
      this._sLen = new Float32Array(this.streakCap);
      this._sAge = new Float32Array(this.streakCap);
      this._sMaxAge = new Float32Array(this.streakCap);
      this._sActive = new Uint8Array(this.streakCap);

      // Backfire flame pool state
      this._flames = [];
      this._flameGroup = null;
      this._puffPoints = null;
      this._streakLines = null;
      this._puffTex = null;
      this._flameTex = null;

      if (!T || !this.scene) return;

      this._puffTex = makeSoftPuffTexture(T);
      this._flameTex = makeFlameTexture(T);

      // 1) Pooled Puff Points (tire smoke + wet spray mist)
      const puffGeo = new T.BufferGeometry();
      puffGeo.setAttribute('position', new T.BufferAttribute(this._pPos, 3));
      puffGeo.setAttribute('aColor', new T.BufferAttribute(this._pCol, 3));
      puffGeo.setAttribute('aSize', new T.BufferAttribute(this._pSize, 1));
      puffGeo.setAttribute('aAlpha', new T.BufferAttribute(this._pAlpha, 1));

      const puffMat = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: this._puffTex },
          uHasMap: { value: this._puffTex ? 1.0 : 0.0 },
          uScale: { value: 360.0 }
        },
        vertexShader: [
          'attribute float aSize;',
          'attribute float aAlpha;',
          'attribute vec3 aColor;',
          'varying float vAlpha;',
          'varying vec3 vColor;',
          'uniform float uScale;',
          'void main() {',
          '  vAlpha = aAlpha;',
          '  vColor = aColor;',
          '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
          '  float zDist = max(-mvPosition.z, 0.5);',
          '  gl_PointSize = aAlpha > 0.002 ? clamp(aSize * (uScale / zDist), 1.0, 96.0) : 0.0;',
          '  gl_Position = projectionMatrix * mvPosition;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'varying float vAlpha;',
          'varying vec3 vColor;',
          'uniform sampler2D uMap;',
          'uniform float uHasMap;',
          'void main() {',
          '  if (vAlpha <= 0.002) discard;',
          '  float shapeAlpha = 1.0;',
          '  if (uHasMap > 0.5) {',
          '    shapeAlpha = texture2D(uMap, gl_PointCoord).a;',
          '  } else {',
          '    vec2 d = gl_PointCoord - 0.5;',
          '    shapeAlpha = clamp(1.0 - dot(d, d) * 4.0, 0.0, 1.0);',
          '  }',
          '  gl_FragColor = vec4(vColor, vAlpha * shapeAlpha);',
          '}'
        ].join('\n')
      });

      this._puffPoints = new T.Points(puffGeo, puffMat);
      this._puffPoints.frustumCulled = false;
      this.scene.add(this._puffPoints);

      // 2) Pooled High-Speed Wind Streaks
      const streakGeo = new T.BufferGeometry();
      streakGeo.setAttribute('position', new T.BufferAttribute(this._sLinePos, 3));
      streakGeo.setAttribute('color', new T.BufferAttribute(this._sLineCol, 3));
      const streakMat = new T.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: T.AdditiveBlending
      });
      this._streakLines = new T.LineSegments(streakGeo, streakMat);
      this._streakLines.frustumCulled = false;
      this.scene.add(this._streakLines);

      // 3) Pooled Backfire Exhaust Flames (crossed flame planes + core sprite)
      this._flameGroup = new T.Group();
      this.scene.add(this._flameGroup);

      const flamePlaneGeo = new T.PlaneGeometry(0.42, 0.92);
      // Shift so base sits at local origin and tip shoots along +Z (rearward)
      flamePlaneGeo.rotateX(Math.PI / 2);
      flamePlaneGeo.translate(0, 0, 0.44);

      const glowPlaneGeo = new T.PlaneGeometry(0.55, 0.55);
      const glowTex = this._puffTex;

      for (let i = 0; i < this.flameCap; i++) {
        const g = new T.Group();
        g.visible = false;

        const matA = new T.MeshBasicMaterial({
          map: this._flameTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: T.DoubleSide,
          blending: T.AdditiveBlending
        });

        const planeH = new T.Mesh(flamePlaneGeo, matA);
        const planeV = new T.Mesh(flamePlaneGeo, matA);
        planeV.rotation.z = Math.PI / 2;
        g.add(planeH);
        g.add(planeV);

        const glowMat = new T.MeshBasicMaterial({
          map: glowTex,
          color: 0x60a5fa,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: T.DoubleSide,
          blending: T.AdditiveBlending
        });
        const coreGlow = new T.Mesh(glowPlaneGeo, glowMat);
        coreGlow.position.set(0, 0, 0.08);
        g.add(coreGlow);

        this._flameGroup.add(g);
        this._flames.push({
          group: g,
          mat: matA,
          glowMat,
          active: false,
          age: 0,
          maxAge: 0.14,
          baseScale: 1.0
        });
      }
    }

    _rand() {
      this._randSeed = (this._randSeed * 1664525 + 1013904223) >>> 0;
      return this._randSeed / 4294967296;
    }

    _spawnPuff(px, py, pz, vx, vy, vz, r, g, b, size, growth, maxAge, alpha) {
      const idx = this._puffCursor;
      this._puffCursor = (this._puffCursor + 1) % this.puffCap;

      const i3 = idx * 3;
      this._pPos[i3] = px;
      this._pPos[i3 + 1] = py;
      this._pPos[i3 + 2] = pz;
      this._pVel[i3] = vx;
      this._pVel[i3 + 1] = vy;
      this._pVel[i3 + 2] = vz;
      this._pCol[i3] = r;
      this._pCol[i3 + 1] = g;
      this._pCol[i3 + 2] = b;
      this._pSize[idx] = size;
      this._pAlpha[idx] = alpha;
      this._pAge[idx] = 0;
      this._pMaxAge[idx] = maxAge;
      this._pGrowth[idx] = growth;
      this._pActive[idx] = 1;
    }

    _spawnStreak(px, py, pz, vx, vy, vz, len, maxAge) {
      const idx = this._streakCursor;
      this._streakCursor = (this._streakCursor + 1) % this.streakCap;

      const i3 = idx * 3;
      this._sOrigin[i3] = px;
      this._sOrigin[i3 + 1] = py;
      this._sOrigin[i3 + 2] = pz;
      this._sVel[i3] = vx;
      this._sVel[i3 + 1] = vy;
      this._sVel[i3 + 2] = vz;
      this._sLen[idx] = len;
      this._sAge[idx] = 0;
      this._sMaxAge[idx] = maxAge;
      this._sActive[idx] = 1;
    }

    emitBackfire(worldPos, worldYaw, intensity, exhaustWorldPts) {
      const inten = clamp(intensity !== undefined ? intensity : 0.85, 0.25, 1.4);
      const yaw = worldYaw || 0;
      const rx = Math.cos(yaw);
      const rz = Math.sin(yaw);
      const rearX = -Math.sin(yaw);
      const rearZ = Math.cos(yaw);

      const hasPts = Array.isArray(exhaustWorldPts) && exhaustWorldPts.length > 0;
      const count = hasPts ? exhaustWorldPts.length : 2;

      for (let i = 0; i < count; i++) {
        if (!this._flames.length) break;
        const slot = this._flames[this._flameCursor];
        this._flameCursor = (this._flameCursor + 1) % this._flames.length;

        let px = 0;
        let py = 0.24;
        let pz = 0;
        if (hasPts) {
          const pt = exhaustWorldPts[i];
          px = pt.x || 0;
          py = pt.y || 0.24;
          pz = pt.z || 0;
        } else if (worldPos) {
          const side = i === 0 ? -0.46 : 0.46;
          px = (worldPos.x || 0) + rx * side + rearX * 2.25;
          py = (worldPos.y || 0) + 0.25;
          pz = (worldPos.z || 0) + rz * side + rearZ * 2.25;
        }

        slot.active = true;
        slot.age = 0;
        slot.maxAge = 0.09 + 0.07 * inten + this._rand() * 0.04;
        slot.baseScale = 0.65 + inten * 0.62 + this._rand() * 0.22;

        slot.group.position.set(px, py, pz);
        slot.group.rotation.set(0, -yaw + (this._rand() - 0.5) * 0.14, this._rand() * Math.PI * 2);
        slot.group.scale.set(slot.baseScale * 0.78, slot.baseScale * 0.78, slot.baseScale);
        slot.mat.opacity = 0.96;
        slot.glowMat.opacity = 0.85;
        slot.group.visible = true;
      }
    }

    update(dt, state) {
      if (!dt || dt <= 0) return;
      const st = state || {};
      const pos = st.worldPos || st.pos || st.playerPos || null;
      const yaw = st.worldYaw !== undefined ? st.worldYaw : (st.yaw || 0);
      const speedMs = st.speedMs !== undefined ? st.speedMs : (st.speedKmh ? st.speedKmh / 3.6 : 0);
      const lateralSlip = Math.abs(st.lateralSlip || 0);
      const wetRoad = !!st.wetRoad;
      const slipstream = clamp(st.slipstream || 0, 0, 1);

      const rx = Math.cos(yaw);
      const rz = Math.sin(yaw);
      const fwdX = Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rearX = -fwdX;
      const rearZ = -fwdZ;

      const halfW = (st.width || 1.90) * 0.44;
      const axleZ = (st.length || 4.60) * 0.30;

      // 1) Tire slip smoke (lateralSlip > 0.55)
      if (pos && lateralSlip > 0.55 && speedMs > 6) {
        const slipIntensity = clamp((lateralSlip - 0.55) / 1.1, 0.25, 1.0);
        this._smokeEmitAcc += dt * (26 + 34 * slipIntensity);
        while (this._smokeEmitAcc >= 1) {
          this._smokeEmitAcc -= 1;
          for (let side = -1; side <= 1; side += 2) {
            const wx = pos.x + rx * (side * halfW) + rearX * axleZ + (this._rand() - 0.5) * 0.16;
            const wy = pos.y + 0.14;
            const wz = pos.z + rz * (side * halfW) + rearZ * axleZ + (this._rand() - 0.5) * 0.16;
            const shade = 0.80 + this._rand() * 0.14;
            this._spawnPuff(
              wx,
              wy,
              wz,
              rearX * (3.5 + speedMs * 0.14) + (this._rand() - 0.5) * 1.8,
              0.7 + this._rand() * 0.9,
              rearZ * (3.5 + speedMs * 0.14) + (this._rand() - 0.5) * 1.8,
              shade,
              shade,
              shade + 0.02,
              0.55 + slipIntensity * 0.35,
              1.65,
              0.55 + this._rand() * 0.30,
              0.34 + 0.22 * slipIntensity
            );
          }
        }
      } else {
        this._smokeEmitAcc = 0;
      }

      // 2) Wet-road wheel spray mist (wetRoad && speedMs > 12)
      if (pos && wetRoad && speedMs > 12) {
        const sprayRate = clamp((speedMs - 12) / 48, 0.15, 1.0);
        this._sprayEmitAcc += dt * (18 + 26 * sprayRate);
        while (this._sprayEmitAcc >= 1) {
          this._sprayEmitAcc -= 1;
          const side = this._rand() < 0.5 ? -1 : 1;
          const isRear = this._rand() < 0.65;
          const zOff = isRear ? axleZ + 0.35 : -axleZ + 0.30;
          const wx = pos.x + rx * (side * (halfW + 0.04)) + rearX * zOff;
          const wy = pos.y + 0.16 + this._rand() * 0.18;
          const wz = pos.z + rz * (side * (halfW + 0.04)) + rearZ * zOff;
          this._spawnPuff(
            wx,
            wy,
            wz,
            rearX * (speedMs * 0.28 + 3) + rx * (side * (0.6 + this._rand() * 0.7)),
            0.9 + sprayRate * 1.2 + this._rand() * 0.7,
            rearZ * (speedMs * 0.28 + 3) + rz * (side * (0.6 + this._rand() * 0.7)),
            0.78,
            0.85,
            0.94,
            0.48 + sprayRate * 0.42,
            1.9,
            0.42 + this._rand() * 0.24,
            0.22 + 0.18 * sprayRate
          );
        }
      } else {
        this._sprayEmitAcc = 0;
      }

      // 3) High-speed wind streaks (speedMs > 58)
      if (pos && speedMs > 58) {
        const windFrac = clamp((speedMs - 58) / 45, 0.15, 1.0);
        this._windEmitAcc += dt * (18 + 28 * windFrac + slipstream * 14);
        while (this._windEmitAcc >= 1) {
          this._windEmitAcc -= 1;
          const side = (this._rand() - 0.5) * 2.0;
          const latD = (Math.abs(side) * 1.15 + 0.95) * (side < 0 ? -1 : 1);
          const fwdOff = 2.6 + this._rand() * 4.5;
          const heightOff = 0.35 + this._rand() * 1.15;
          const sx = pos.x + rx * latD + fwdX * fwdOff;
          const sy = pos.y + heightOff;
          const sz = pos.z + rz * latD + fwdZ * fwdOff;
          const relSpeed = speedMs * (0.72 + this._rand() * 0.25);
          this._spawnStreak(
            sx,
            sy,
            sz,
            rearX * relSpeed,
            0,
            rearZ * relSpeed,
            1.6 + windFrac * 2.8,
            0.16 + this._rand() * 0.12
          );
        }
      } else {
        this._windEmitAcc = 0;
      }

      // Advance puff pool
      let puffsDirty = false;
      for (let i = 0; i < this.puffCap; i++) {
        if (!this._pActive[i]) continue;
        puffsDirty = true;
        const age = this._pAge[i] + dt;
        const maxAge = this._pMaxAge[i];
        if (age >= maxAge) {
          this._pActive[i] = 0;
          this._pAlpha[i] = 0;
          continue;
        }
        this._pAge[i] = age;
        const i3 = i * 3;
        this._pPos[i3] += this._pVel[i3] * dt;
        this._pPos[i3 + 1] += this._pVel[i3 + 1] * dt;
        this._pPos[i3 + 2] += this._pVel[i3 + 2] * dt;
        const drag = Math.max(0, 1 - 1.8 * dt);
        this._pVel[i3] *= drag;
        this._pVel[i3 + 2] *= drag;
        this._pSize[i] += this._pGrowth[i] * dt;
        const lifeFrac = age / maxAge;
        this._pAlpha[i] *= Math.max(0.85, 1 - lifeFrac * 2.8 * dt);
      }

      if (puffsDirty && this._puffPoints) {
        const g = this._puffPoints.geometry;
        g.attributes.position.needsUpdate = true;
        g.attributes.aColor.needsUpdate = true;
        g.attributes.aSize.needsUpdate = true;
        g.attributes.aAlpha.needsUpdate = true;
      }

      // Advance wind streaks pool
      let streaksDirty = false;
      for (let i = 0; i < this.streakCap; i++) {
        if (!this._sActive[i]) continue;
        streaksDirty = true;
        const age = this._sAge[i] + dt;
        const maxAge = this._sMaxAge[i];
        const i6 = i * 6;
        if (age >= maxAge) {
          this._sActive[i] = 0;
          this._sLinePos[i6] = 0;
          this._sLinePos[i6 + 1] = -999;
          this._sLinePos[i6 + 2] = 0;
          this._sLinePos[i6 + 3] = 0;
          this._sLinePos[i6 + 4] = -999;
          this._sLinePos[i6 + 5] = 0;
          continue;
        }
        this._sAge[i] = age;
        const i3 = i * 3;
        const ox = this._sOrigin[i3] + this._sVel[i3] * dt;
        const oy = this._sOrigin[i3 + 1] + this._sVel[i3 + 1] * dt;
        const oz = this._sOrigin[i3 + 2] + this._sVel[i3 + 2] * dt;
        this._sOrigin[i3] = ox;
        this._sOrigin[i3 + 1] = oy;
        this._sOrigin[i3 + 2] = oz;

        const vLen = Math.hypot(this._sVel[i3], this._sVel[i3 + 2]) || 1;
        const dx = (this._sVel[i3] / vLen) * this._sLen[i];
        const dz = (this._sVel[i3 + 2] / vLen) * this._sLen[i];

        this._sLinePos[i6] = ox;
        this._sLinePos[i6 + 1] = oy;
        this._sLinePos[i6 + 2] = oz;
        this._sLinePos[i6 + 3] = ox - dx;
        this._sLinePos[i6 + 4] = oy;
        this._sLinePos[i6 + 5] = oz - dz;

        const fade = Math.sin((age / maxAge) * Math.PI);
        const cHead = 0.85 * fade;
        const cTail = 0.15 * fade;
        this._sLineCol[i6] = cHead;
        this._sLineCol[i6 + 1] = cHead * 0.96;
        this._sLineCol[i6 + 2] = cHead;
        this._sLineCol[i6 + 3] = cTail;
        this._sLineCol[i6 + 4] = cTail;
        this._sLineCol[i6 + 5] = cTail;
      }

      if (streaksDirty && this._streakLines) {
        const sg = this._streakLines.geometry;
        sg.attributes.position.needsUpdate = true;
        sg.attributes.color.needsUpdate = true;
      }

      // Advance backfire flame pool
      for (let i = 0; i < this._flames.length; i++) {
        const slot = this._flames[i];
        if (!slot.active) continue;
        slot.age += dt;
        if (slot.age >= slot.maxAge) {
          slot.active = false;
          slot.group.visible = false;
          continue;
        }
        const t = slot.age / slot.maxAge;
        const env = 1 - t;
        const flicker = 0.85 + 0.25 * Math.sin(slot.age * 110 + i * 2.1);
        const sc = slot.baseScale * (0.72 + 0.48 * env) * flicker;
        slot.group.scale.set(sc * 0.72, sc * 0.72, sc * (0.9 + 0.4 * env));
        slot.mat.opacity = 0.95 * env;
        slot.glowMat.opacity = 0.75 * env * env;
      }
    }

    reset() {
      this._smokeEmitAcc = 0;
      this._sprayEmitAcc = 0;
      this._windEmitAcc = 0;

      for (let i = 0; i < this.puffCap; i++) {
        this._pActive[i] = 0;
        this._pAlpha[i] = 0;
        this._pAge[i] = 0;
      }
      if (this._puffPoints) {
        this._puffPoints.geometry.attributes.aAlpha.needsUpdate = true;
      }

      for (let i = 0; i < this.streakCap; i++) {
        this._sActive[i] = 0;
        this._sAge[i] = 0;
        const i6 = i * 6;
        this._sLinePos[i6 + 1] = -999;
        this._sLinePos[i6 + 4] = -999;
      }
      if (this._streakLines) {
        this._streakLines.geometry.attributes.position.needsUpdate = true;
      }

      for (let i = 0; i < this._flames.length; i++) {
        this._flames[i].active = false;
        this._flames[i].age = 0;
        this._flames[i].group.visible = false;
      }
    }

    dispose() {
      this.reset();
      if (this._puffPoints) {
        if (this.scene) this.scene.remove(this._puffPoints);
        disposeObject3D(this._puffPoints);
      }
      if (this._streakLines) {
        if (this.scene) this.scene.remove(this._streakLines);
        disposeObject3D(this._streakLines);
      }
      if (this._flameGroup) {
        if (this.scene) this.scene.remove(this._flameGroup);
        disposeObject3D(this._flameGroup);
      }
      if (this._puffTex && typeof this._puffTex.dispose === 'function') this._puffTex.dispose();
      if (this._flameTex && typeof this._flameTex.dispose === 'function') this._flameTex.dispose();
    }
  }

  const api = {
    EnvironmentReflector,
    PostFXPipeline,
    DrivingParticles
  };

  if (typeof window !== 'undefined') {
    window.HighwayFX = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && (typeof window === 'undefined' || root !== window)) {
    root.HighwayFX = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

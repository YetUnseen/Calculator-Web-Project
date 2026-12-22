/** Graphics settings for each quality level. `pixelRatio` is a cap: a screen never gets more pixels than it has. */
const PRESETS = {
  ULTRA: {
    pixelRatio: 2, shadowMapSize: 2048, shadowsEnabled: true, foliageMult: 1, particleCount: 120,
    anisotropy: 8, antialias: true, maxDrawDist: 1200, bloomEnabled: true, glossy: true, reducedParticles: false
  },
  HIGH: {
    pixelRatio: 1.5, shadowMapSize: 1024, shadowsEnabled: true, foliageMult: 0.78, particleCount: 80,
    anisotropy: 4, antialias: true, maxDrawDist: 1050, bloomEnabled: true, glossy: true, reducedParticles: false
  },
  MEDIUM: {
    pixelRatio: 1.25, shadowMapSize: 1024, shadowsEnabled: false, foliageMult: 0.55, particleCount: 50,
    anisotropy: 2, antialias: true, maxDrawDist: 900, bloomEnabled: false, glossy: true, reducedParticles: false
  },
  LOW: {
    pixelRatio: 1, shadowMapSize: 512, shadowsEnabled: false, foliageMult: 0.32, particleCount: 30,
    anisotropy: 1, antialias: false, maxDrawDist: 750, bloomEnabled: false, glossy: false, reducedParticles: true
  },
  I5_FAST: {
    pixelRatio: 0.9, shadowMapSize: 512, shadowsEnabled: false, foliageMult: 0.2, particleCount: 20,
    anisotropy: 1, antialias: false, maxDrawDist: 650, bloomEnabled: false, glossy: false, reducedParticles: true
  }
};

const TIERS = Object.keys(PRESETS);

// In Auto, resolution drops first because it is the least visible, then the whole level
const RENDER_SCALES = [1, 0.85, 0.72];
const TARGET_FPS = 50;
const SAMPLE_SECONDS = 1;
const SLOW_SAMPLES_BEFORE_STEP = 3;
const MIN_GAIN = 1.08;

/** What the browser reveals about the device. */
export function detectDevice(renderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const ua = navigator.userAgent;
  // iPads introduce themselves as Macs, but no Mac has a touch screen
  const isIpad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return {
    gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    maxTextureSize: renderer.capabilities.maxTextureSize,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    cores: navigator.hardwareConcurrency || 4,
    memoryGb: navigator.deviceMemory || 8,
    isMobile: isIpad || /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  };
}

export function classifyDevice({ gpu, maxTextureSize, cores, memoryGb, isMobile }) {
  const name = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software/.test(name) || cores <= 2 || memoryGb <= 2) return 'I5_FAST';
  if (/hd\s*graphics\s*(2000|2500|3000|4000|4200|4400|4600)|ivy\s*bridge|sandy\s*bridge/.test(name)) return 'I5_FAST';
  if (isMobile) return cores >= 6 && memoryGb >= 6 ? 'MEDIUM' : 'LOW';
  if (cores <= 4 && name.includes('intel')) return 'I5_FAST';

  const strongGpu = /apple\s*m[1-9]|apple gpu|rtx|gtx\s*1[06-9]|gtx\s*[2-4]|radeon\s*rx\s*[5-9]|radeon\s*pro|arc\s*a[57]/.test(name);
  if ((strongGpu || cores >= 8) && maxTextureSize >= 8192) return 'ULTRA';
  return cores >= 6 && memoryGb >= 8 ? 'HIGH' : 'MEDIUM';
}

/**
 * Picks graphics settings: a fixed level chosen by the player, or in Auto one that suits the
 * device and is lowered while the game cannot keep up.
 */
export class QualityManager {
  constructor(device, mode = 'AUTO') {
    this.device = device;
    this.detectedTier = classifyDevice(device);
    this.onChange = null;
    this._use(mode);
  }

  _use(mode) {
    this.mode = mode;
    this.tier = mode === 'AUTO' ? this.detectedTier : mode;
    this.scaleIndex = 0;
    this._beforeStep = null;
    this._settled = mode !== 'AUTO';
    this._restartSampling();
    this._buildProfile();
  }

  _restartSampling() {
    this._frames = 0;
    this._seconds = 0;
    this._slowSamples = 0;
    this._fpsSum = 0;
  }

  _buildProfile() {
    const base = PRESETS[this.tier];
    this.profile = {
      ...base,
      pixelRatio: Math.min(base.pixelRatio, window.devicePixelRatio || 1) * RENDER_SCALES[this.scaleIndex],
      anisotropy: Math.min(base.anisotropy, this.device.maxAnisotropy)
    };
  }

  _apply() {
    this._buildProfile();
    if (this.onChange) this.onChange(this.profile);
  }

  setMode(mode) {
    this._use(mode);
    this._apply();
  }

  /** The window moved to a screen with another pixel density. */
  refreshPixelRatio() {
    const before = this.profile.pixelRatio;
    this._buildProfile();
    if (this.profile.pixelRatio !== before && this.onChange) this.onChange(this.profile);
  }

  get label() {
    const name = this.tier === 'I5_FAST' ? 'Fastest' : this.tier[0] + this.tier.slice(1).toLowerCase();
    return this.mode === 'AUTO' ? `Auto (${name})` : name;
  }

  /** Call once per drawn frame while driving. */
  reportFrame(seconds) {
    if (this._settled || seconds > 0.5) return;
    this._frames++;
    this._seconds += seconds;
    if (this._seconds < SAMPLE_SECONDS) return;
    const fps = this._frames / this._seconds;
    this._frames = 0;
    this._seconds = 0;

    if (fps >= TARGET_FPS) {
      this._slowSamples = 0;
      this._fpsSum = 0;
      return;
    }
    this._slowSamples++;
    this._fpsSum += fps;
    if (this._slowSamples < SLOW_SAMPLES_BEFORE_STEP) return;
    const average = this._fpsSum / this._slowSamples;
    this._restartSampling();
    this._stepDown(average);
  }

  _stepDown(fps) {
    const previous = this._beforeStep;
    if (previous && previous.tries >= 2 && fps < previous.fps * MIN_GAIN) {
      // Two reductions changed nothing, so the graphics are not what holds it back. A browser
      // limited to 30 fps to save power looks like this. Put the picture quality back.
      this.tier = previous.tier;
      this.scaleIndex = previous.scaleIndex;
      this._settled = true;
      this._apply();
      return;
    }
    if (!previous || fps >= previous.fps * MIN_GAIN) {
      this._beforeStep = { tier: this.tier, scaleIndex: this.scaleIndex, fps, tries: 1 };
    } else {
      previous.tries++;
    }

    if (this.scaleIndex < RENDER_SCALES.length - 1) {
      this.scaleIndex++;
    } else if (this.tier !== TIERS[TIERS.length - 1]) {
      this.tier = TIERS[TIERS.indexOf(this.tier) + 1];
      this.scaleIndex = 0;
    } else {
      this._settled = true;
      return;
    }
    this._apply();
  }
}

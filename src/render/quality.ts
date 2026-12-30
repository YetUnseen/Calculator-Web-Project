/** How finely light in the air is worked out. */
export interface AirDetail {
  /** Size of the picture it is worked out in, compared with the screen. */
  scale: number;
  /** Whether sunbeams use the real shadows. */
  shadows: boolean;
  sunSteps: number;
  beamSteps: number;
  lampSteps: number;
  /** How many other cars' headlights show in the air. */
  cars: number;
  soft: boolean;
}

/** What each level of graphics quality draws. Every level has textures on all materials, live clouds and bloom. All but the very lowest have shadows, motion blur and light in the air. */
export interface Tier {
  name: string;
  pixelRatio: number;
  /** Draws the cheap way, see `lite.ts`. */
  lite?: boolean;
  /** 0 for no shadows. */
  shadowSize: number;
  /** How far from the eye each shadow map reaches, in metres. The more maps, the more work. */
  shadowReach: readonly number[];
  ambientOcclusion: 'off' | 'half' | 'full';
  antialias: 'off' | 'fast' | 'smaa';
  bloomLevels: number;
  /** Null for clear air. */
  air: AirDetail | null;
  /** How many samples the blur of speed takes; 0 for no blur. */
  motionBlur: number;
  roadReflections: boolean;
  surfaceSize: number;
  cloudWidth: number;
  cloudSteps: number;
  viewDistance: number;
  terrainDetail: number;
  trees: number;
  treeDistance: number;
  grass: number;
  lamps: number;
  rain: number;
  mirrorEvery: number;
}

export const TIERS = {
  ULTRA: {
    name: 'Ultra', pixelRatio: 2, shadowSize: 4096, shadowReach: [28, 130, 700], ambientOcclusion: 'full', antialias: 'smaa', bloomLevels: 8,
    air: { scale: 0.5, shadows: true, sunSteps: 40, beamSteps: 16, lampSteps: 6, cars: 6, soft: true },
    motionBlur: 15, roadReflections: true, surfaceSize: 1024, cloudWidth: 4096, cloudSteps: 64, viewDistance: 1700,
    terrainDetail: 1.15, trees: 1, treeDistance: 1100, grass: 26000, lamps: 10, rain: 9000, mirrorEvery: 1
  },
  HIGH: {
    name: 'High', pixelRatio: 1.5, shadowSize: 2048, shadowReach: [26, 110, 560], ambientOcclusion: 'half', antialias: 'smaa', bloomLevels: 7,
    air: { scale: 0.5, shadows: true, sunSteps: 24, beamSteps: 12, lampSteps: 5, cars: 6, soft: true },
    motionBlur: 11, roadReflections: true, surfaceSize: 1024, cloudWidth: 3072, cloudSteps: 48, viewDistance: 1500,
    terrainDetail: 1, trees: 0.8, treeDistance: 850, grass: 14000, lamps: 8, rain: 7000, mirrorEvery: 2
  },
  MEDIUM: {
    name: 'Medium', pixelRatio: 1, shadowSize: 1536, shadowReach: [30, 190], ambientOcclusion: 'off', antialias: 'fast', bloomLevels: 6,
    air: { scale: 0.4, shadows: true, sunSteps: 14, beamSteps: 10, lampSteps: 4, cars: 4, soft: true },
    motionBlur: 7, roadReflections: false, surfaceSize: 512, cloudWidth: 2048, cloudSteps: 36, viewDistance: 1200,
    terrainDetail: 0.85, trees: 0.55, treeDistance: 600, grass: 4000, lamps: 6, rain: 4500, mirrorEvery: 2
  },
  LOW: {
    name: 'Low', pixelRatio: 0.75, shadowSize: 1024, shadowReach: [75], ambientOcclusion: 'off', antialias: 'off', bloomLevels: 5,
    air: { scale: 0.34, shadows: false, sunSteps: 10, beamSteps: 8, lampSteps: 3, cars: 2, soft: false },
    motionBlur: 5, roadReflections: false, surfaceSize: 256, cloudWidth: 1024, cloudSteps: 20, viewDistance: 800,
    terrainDetail: 0.6, trees: 0.3, treeDistance: 380, grass: 0, lamps: 4, rain: 2200, mirrorEvery: 3
  },
  VERY_LOW: {
    name: 'Very low', lite: true, pixelRatio: 1, shadowSize: 0, shadowReach: [75], ambientOcclusion: 'off', antialias: 'off', bloomLevels: 4,
    air: null,
    motionBlur: 0, roadReflections: false, surfaceSize: 256, cloudWidth: 1024, cloudSteps: 12, viewDistance: 600,
    terrainDetail: 0.5, trees: 0.12, treeDistance: 240, grass: 0, lamps: 2, rain: 1000, mirrorEvery: 4
  }
} satisfies Record<string, Tier>;

export type TierName = keyof typeof TIERS;
/** What AUTO may pick. The very lowest level gives up so much that only the player chooses it. */
const ORDER: TierName[] = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'];

/** Below about 50 frames a second something has to give. */
const SLOW_FRAME = 1 / 50;
const FRAMES_PER_CHECK = 60;
/** Shares of the full number of pixels across. Fewer pixels are hardly noticed at speed, a missing effect is. */
const SHARPNESS = [1, 0.86, 0.74, 0.64];
/** A step that saves less than this share of the time was not worth it: something else holds the game back. */
const WORTH_IT = 0.05;

/**
 * Picks how much to draw. On AUTO it starts from what the device seems able to do. While the game runs slowly it
 * first draws fewer pixels, and only then goes down a level.
 */
export class Quality {
  mode = 'AUTO';
  tierName: TierName = 'HIGH';
  /** Called after the level changed. */
  onChange: (() => void) | null = null;
  /** Called after only the number of pixels changed. */
  onSharpness: (() => void) | null = null;
  private step = 0;
  private frames = 0;
  private seconds = 0;
  private slowChecks = 0;
  /** Average frame time before the last step down, to see whether it helped. */
  private before = 0;
  private settled = false;

  constructor(mode: string, private readonly best: TierName, readonly isPhone = false) {
    this.setMode(mode);
  }

  get tier(): Tier {
    return TIERS[this.tierName];
  }

  get sharpness() {
    return SHARPNESS[this.step];
  }

  get label() {
    return this.mode === 'AUTO' ? `Auto (${this.tier.name})` : this.tier.name;
  }

  setMode(mode: string) {
    this.mode = mode;
    this.settled = false;
    this.before = 0;
    const wasSharp = this.step === 0;
    this.step = 0;
    if (!this.change(mode in TIERS ? (mode as TierName) : this.best) && !wasSharp) this.onSharpness?.();
  }

  private change(name: TierName) {
    this.frames = 0;
    this.seconds = 0;
    this.slowChecks = 0;
    if (name === this.tierName) return false;
    this.tierName = name;
    this.onChange?.();
    return true;
  }

  /** Tells it how long the last frame took. */
  reportFrame(seconds: number) {
    if (this.mode !== 'AUTO' || this.settled || seconds > 0.5) return;
    this.frames++;
    this.seconds += seconds;
    if (this.frames < FRAMES_PER_CHECK) return;
    const average = this.seconds / this.frames;
    this.frames = 0;
    this.seconds = 0;
    if (average <= SLOW_FRAME) {
      this.slowChecks = 0;
      this.before = 0;
      return;
    }
    if (++this.slowChecks < 2) return;
    this.slowChecks = 0;
    if (this.before && this.step > 0 && average > this.before * (1 - WORTH_IT)) {
      // Fewer pixels did not help, so give them back. A screen held at 30 frames a second ends up here
      this.step = 0;
      this.settled = true;
      this.onSharpness?.();
      return;
    }
    this.before = average;
    const at = ORDER.indexOf(this.tierName);
    // The lowest level may go down to the fewest pixels, the others change level first
    if (this.step < (at > 0 ? 2 : SHARPNESS.length - 1)) {
      this.step++;
      this.onSharpness?.();
    } else if (at > 0) {
      this.step = 0;
      this.before = 0;
      this.change(ORDER[at - 1]);
    } else this.settled = true;
  }
}

export const isPhone = () => window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;

/** A guess at what the graphics card can do, from its name and the kind of device. */
export function guessTier(gl: WebGL2RenderingContext): TierName {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(card)) return 'LOW';
  if (isPhone()) return /apple gpu|adreno \(tm\) (6[4-9]\d|[78]\d\d)|immortalis|mali-g(7[1-9]|[6-9]1\d)|xclipse/i.test(card) ? 'MEDIUM' : 'LOW';
  if (/rtx|radeon rx [67-9]\d\d\d|radeon pro w|apple m\d (pro|max|ultra)|apple m[3-9]|arc a7/i.test(card)) return 'ULTRA';
  if (/intel.*(hd|uhd)|mali|adreno|gt \d{3}m?\b/i.test(card)) return 'MEDIUM';
  return 'HIGH';
}

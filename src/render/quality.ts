/** What each level of graphics quality draws. */
export interface Tier {
  name: string;
  pixelRatio: number;
  shadowSize: number;
  shadowDistance: number;
  ambientOcclusion: 'off' | 'half' | 'full';
  antialias: 'off' | 'fast' | 'smaa';
  bloom: boolean;
  motionBlur: boolean;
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
    name: 'Ultra', pixelRatio: 2, shadowSize: 4096, shadowDistance: 260, ambientOcclusion: 'full', antialias: 'smaa', bloom: true,
    motionBlur: true, roadReflections: true, surfaceSize: 1024, cloudWidth: 4096, cloudSteps: 64, viewDistance: 1700,
    terrainDetail: 1.15, trees: 1, treeDistance: 1100, grass: 26000, lamps: 10, rain: 9000, mirrorEvery: 1
  },
  HIGH: {
    name: 'High', pixelRatio: 1.5, shadowSize: 2048, shadowDistance: 220, ambientOcclusion: 'half', antialias: 'smaa', bloom: true,
    motionBlur: true, roadReflections: true, surfaceSize: 1024, cloudWidth: 3072, cloudSteps: 48, viewDistance: 1500,
    terrainDetail: 1, trees: 0.8, treeDistance: 850, grass: 14000, lamps: 8, rain: 7000, mirrorEvery: 2
  },
  MEDIUM: {
    name: 'Medium', pixelRatio: 1, shadowSize: 1536, shadowDistance: 160, ambientOcclusion: 'off', antialias: 'fast', bloom: true,
    motionBlur: false, roadReflections: false, surfaceSize: 512, cloudWidth: 2048, cloudSteps: 36, viewDistance: 1200,
    terrainDetail: 0.85, trees: 0.55, treeDistance: 600, grass: 4000, lamps: 6, rain: 4500, mirrorEvery: 2
  },
  LOW: {
    name: 'Low', pixelRatio: 0.75, shadowSize: 0, shadowDistance: 0, ambientOcclusion: 'off', antialias: 'off', bloom: false,
    motionBlur: false, roadReflections: false, surfaceSize: 256, cloudWidth: 1024, cloudSteps: 20, viewDistance: 800,
    terrainDetail: 0.6, trees: 0.3, treeDistance: 380, grass: 0, lamps: 4, rain: 2200, mirrorEvery: 3
  }
} satisfies Record<string, Tier>;

export type TierName = keyof typeof TIERS;
const ORDER: TierName[] = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'];

const SLOW_FRAME = 1 / 44;
const FRAMES_PER_CHECK = 90;

/**
 * Picks how much to draw. On AUTO it starts from what the device seems able to do and steps down
 * while the game runs slowly.
 */
export class Quality {
  mode = 'AUTO';
  tierName: TierName = 'HIGH';
  /** Called after the tier changed. */
  onChange: (() => void) | null = null;
  private frames = 0;
  private seconds = 0;
  private slowChecks = 0;

  constructor(mode: string, private readonly best: TierName) {
    this.setMode(mode);
  }

  get tier(): Tier {
    return TIERS[this.tierName];
  }

  get label() {
    return this.mode === 'AUTO' ? `Auto (${this.tier.name})` : this.tier.name;
  }

  setMode(mode: string) {
    this.mode = mode;
    this.change(mode in TIERS ? (mode as TierName) : mode === 'I5_FAST' ? 'LOW' : this.best);
  }

  private change(name: TierName) {
    this.frames = 0;
    this.seconds = 0;
    this.slowChecks = 0;
    if (name === this.tierName) return;
    this.tierName = name;
    this.onChange?.();
  }

  /** Tells it how long the last frame took. */
  reportFrame(seconds: number) {
    if (this.mode !== 'AUTO' || seconds > 0.5) return;
    this.frames++;
    this.seconds += seconds;
    if (this.frames < FRAMES_PER_CHECK) return;
    const average = this.seconds / this.frames;
    this.frames = 0;
    this.seconds = 0;
    this.slowChecks = average > SLOW_FRAME ? this.slowChecks + 1 : 0;
    if (this.slowChecks < 2) return;
    const at = ORDER.indexOf(this.tierName);
    if (at > 0) this.change(ORDER[at - 1]);
  }
}

/** A guess at what the graphics card can do, from its name and the kind of device. */
export function guessTier(gl: WebGL2RenderingContext): TierName {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(card)) return 'LOW';
  const phone = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  if (phone) return /apple gpu|adreno \(tm\) [78]\d\d|immortalis/i.test(card) ? 'MEDIUM' : 'LOW';
  if (/rtx|radeon rx [67-9]\d\d\d|radeon pro w|apple m\d (pro|max|ultra)|apple m[3-9]|arc a7/i.test(card)) return 'ULTRA';
  if (/intel.*(hd|uhd)|mali|adreno|gt \d{3}m?\b/i.test(card)) return 'MEDIUM';
  return 'HIGH';
}

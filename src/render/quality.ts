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
    name: 'Ultra', pixelRatio: 2, shadowSize: 3072, shadowReach: [28, 130, 700], ambientOcclusion: 'full', antialias: 'smaa', bloomLevels: 8,
    air: { scale: 0.5, shadows: true, sunSteps: 32, beamSteps: 14, lampSteps: 6, cars: 6, soft: true },
    motionBlur: 12, roadReflections: true, surfaceSize: 1024, cloudWidth: 4096, cloudSteps: 64, viewDistance: 1700,
    terrainDetail: 1.15, trees: 1, treeDistance: 1100, grass: 26000, lamps: 10, rain: 9000, mirrorEvery: 2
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

/** What the game tries to keep up, and what counts as too slow: a little less, for screens are not exact. */
const GOAL = 1 / 60;
const SLOW_FRAME = 1 / 53;
/** A frame that took longer than this came at least one picture of the screen late, and that can be seen. */
const LATE_FRAME = 1 / 42;
/** A check looks at so many frames, or at fewer of them after so many seconds. */
const FRAMES_PER_CHECK = 50;
const SECONDS_PER_CHECK = 0.9;
const LEAST_FRAMES = 10;
/** Late frames add up to strain, of which so much is left at the next check, and this much is too much: about one late frame a second. */
const STRAIN_KEPT = 0.85, MOST_STRAIN = 5;
/** Right after a change of the pictures' size one frame is late because of just that. */
const FRAMES_TO_CHANGE = 4;
/** Shares of the full number of pixels across. Fewer pixels are hardly noticed at speed, a missing effect is. */
const SHARPNESS = [1, 0.9, 0.8, 0.71, 0.63, 0.56, 0.5, 0.44];
/** On AUTO a level is given up when this many steps were not enough. */
const STEPS_BEFORE_LEVEL = 3;
/** The fewest pixels for each of the screen's points, across. */
const LEAST_RATIO = 0.6;
/** A step that saves less than this share of the time, or of the late frames, was not worth it. After two of them something else holds the game back. */
const WORTH_IT = 0.05, WORTH_IT_LATE = 0.3, USELESS_STEPS = 2;
/** Good checks in a row before more pixels are tried, at first and at most. Every try that fails makes it wait longer. */
const PATIENCE = 10, MOST_PATIENCE = 270;
/** How many checks it is left at that where fewer pixels did not help, at first. */
const SETTLED_CHECKS = 30;
/** So many late frames end a try at once. If there are none for so many checks it held, and after so many more it may be quicker with the next one. */
const TRY_LATE = 3, TRY_CHECKS = 8, TRUST_CHECKS = 140;

/**
 * Picks how much to draw. While the game runs slowly it draws fewer pixels, and more of them again when there is time
 * to spare. That is so at every level; on AUTO it also starts from what the device seems able to do, and goes down
 * a level when fewer pixels are not enough.
 */
export class Quality {
  mode = 'AUTO';
  tierName: TierName = 'HIGH';
  /** Called after the level changed. */
  onChange: (() => void) | null = null;
  /** Called after only the number of pixels changed. */
  onSharpness: (() => void) | null = null;
  /** Pixels for each of the screen's points at full sharpness. */
  ratio = 1;
  private step = 0;
  private readonly times: number[] = [];
  private seconds = 0;
  private slowChecks = 0;
  private goodChecks = 0;
  private patience = PATIENCE;
  /** Late frames in this check, and what is left of those before. */
  private late = 0;
  private strain = 0;
  /** How many checks that strain is from, those longer ago counting less. */
  private seen = 0;
  /** Frames that do not count, since the size of the pictures has just changed. */
  private changing = 0;
  /** Checks since more pixels were tried; 0 when that is not so. */
  private tried = 0;
  /** What it was like before the last step down, to see whether that helped, and how many steps in a row did not. */
  private before: { average: number; rate: number } | null = null;
  private usefulStep = 0;
  private useless = 0;
  /** Steps down do not help here: leave it at that for so many checks. */
  private settled = 0;
  private rests = SETTLED_CHECKS;

  private readonly best: TierName;
  readonly isPhone: boolean;

  constructor(mode: string, best: TierName, isPhone = false) {
    this.best = best;
    this.isPhone = isPhone;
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
    this.settled = this.tried = this.useless = 0;
    this.before = null;
    this.patience = PATIENCE;
    this.rests = SETTLED_CHECKS;
    const name = mode in TIERS ? (mode as TierName) : this.best, { step } = this;
    // A level that is a lot for this device starts with fewer pixels, rather than with a slow second or two
    const above = ORDER.indexOf(name) - ORDER.indexOf(this.best);
    this.step = name === 'VERY_LOW' || above <= 0 ? 0 : above === 1 ? 3 : 5;
    if (!this.change(name) && step !== this.step) this.onSharpness?.();
  }

  /** Starts a new check. */
  private rest() {
    this.times.length = 0;
    this.seconds = this.late = 0;
  }

  /** Starts to look anew, as something has changed. */
  private anew() {
    this.rest();
    this.slowChecks = this.goodChecks = this.strain = this.seen = 0;
    this.changing = FRAMES_TO_CHANGE;
  }

  private change(name: TierName) {
    this.anew();
    if (name === this.tierName) return false;
    this.tierName = name;
    this.onChange?.();
    return true;
  }

  private sharpen(step: number) {
    this.step = step;
    this.anew();
    this.onSharpness?.();
  }

  /** The last step there is at this level. */
  private get last() {
    let last = 0;
    while (last + 1 < SHARPNESS.length && this.ratio * SHARPNESS[last + 1] >= LEAST_RATIO - 0.005) last++;
    return last;
  }

  /** Tells it how long the last frame took. */
  reportFrame(seconds: number) {
    if (seconds > 0.5) return;
    if (this.changing > 0) {
      this.changing--;
      return;
    }
    this.times.push(seconds);
    this.seconds += seconds;
    if (seconds > LATE_FRAME && ++this.late + this.strain >= TRY_LATE && this.tried && this.tried <= TRY_CHECKS) {
      this.giveBack();
      return;
    }
    const count = this.times.length;
    if (count < FRAMES_PER_CHECK && (this.seconds < SECONDS_PER_CHECK || count < LEAST_FRAMES)) return;
    // A single hitch has other causes than the number of pixels
    const list = this.times.sort((a, b) => a - b), kept = Math.ceil(count * 0.94);
    let sum = 0;
    for (let i = 0; i < kept; i++) sum += list[i];
    this.strain = this.strain * STRAIN_KEPT + this.late;
    this.seen = this.seen * STRAIN_KEPT + 1;
    this.rest();
    this.check(sum / kept);
  }

  /** More pixels were too many after all: back to fewer, and a longer wait until the next try. */
  private giveBack() {
    this.tried = 0;
    this.patience = Math.min(MOST_PATIENCE, this.patience * 3);
    this.sharpen(this.step + 1);
  }

  private check(average: number) {
    const slow = average > SLOW_FRAME;
    if (this.settled > 0) this.settled--;
    if (!slow && this.strain < MOST_STRAIN) {
      this.slowChecks = 0;
      // Where more pixels are tried there must be no doubt
      if (this.strain > 1) return;
      this.goodChecks++;
      if (this.goodChecks > TRY_CHECKS) {
        this.before = null;
        this.useless = 0;
      }
      if (this.tried && ++this.tried === TRUST_CHECKS) this.patience = Math.max(PATIENCE, Math.round(this.patience / 3));
      if (this.step > 0 && this.goodChecks >= this.patience) {
        this.tried = 1;
        this.sharpen(this.step - 1);
      }
      return;
    }
    this.goodChecks = 0;
    // One slow second may be chance, unless it was very slow or came right after a try
    if (slow && ++this.slowChecks < 2 && !this.tried && average < GOAL * 1.6) return;
    this.slowChecks = 0;
    // It held for a while and then did not: the road has hard and easy parts, and going along with each of them would be seen
    if (this.tried) return this.giveBack();
    if (this.settled) return;
    const { before } = this, rate = this.strain / this.seen;
    if (before && this.step > 0) {
      const helped = slow ? average <= before.average * (1 - WORTH_IT) : rate <= before.rate * (1 - WORTH_IT_LATE);
      if (helped) {
        this.useless = 0;
        this.usefulStep = this.step;
      } else this.useless++;
      if (this.useless >= USELESS_STEPS) {
        // Fewer pixels did not help, so give them back. A screen held at 30 frames a second ends up here
        this.before = null;
        this.settled = this.rests;
        this.rests = Math.min(MOST_PATIENCE, this.rests * 3);
        this.useless = 0;
        this.sharpen(this.usefulStep);
        return;
      }
    }
    const at = ORDER.indexOf(this.tierName), auto = this.mode === 'AUTO' && at > 0, { last } = this;
    const limit = auto ? Math.min(last, STEPS_BEFORE_LEVEL) : last;
    if (this.step < limit) {
      if (!before) this.usefulStep = this.step;
      this.before = { average, rate };
      // Two steps at once where one is surely not enough
      this.sharpen(Math.min(limit, this.step + (average > GOAL * 1.5 ? 2 : 1)));
    } else if (auto && slow) {
      this.step = 0;
      this.before = null;
      this.change(ORDER[at - 1]);
    }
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

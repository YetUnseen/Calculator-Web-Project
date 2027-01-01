import { clamp, lerp, smoothstep } from '../core/math';
import type { D100Map } from './d100';

/** How much traffic the player wants. Saved by their place in this list. Rooms may also have none, -1. */
export const TRAFFIC_LEVELS = ['Light', 'Normal', 'Heavy', 'Rush hour', 'Empty', 'Live'] as const;
export const EMPTY = 4, LIVE = 5;
/** From the emptiest to the busiest, for menus. */
export const LEVELS_IN_ORDER: readonly number[] = [EMPTY, 0, 1, 2, 3, LIVE];

/** The names of the lanes, from the fast one to the right, for the one that others can be told to leave free. */
export const LANE_NAMES = ['Left', 'Second', 'Third', 'Right'] as const;

/**
 * How busy a road can be, in per cent, as Istanbul counts it: free below 20, heavy at 60, a jam from 75 on.
 * For each level: its usual value, and how far the places along the road may take it.
 */
const BUSY: readonly (readonly [usual: number, least: number, most: number])[] = [
  [20, 11, 27], [39, 30, 47], [60, 54, 64], [85, 79, 92], [3, 3, 3]
];

/** What a road that is so busy is like. Between the rows everything changes gradually. */
const KINDS: readonly (readonly [busy: number, load: number, pace: number, perKm: number, queueKmh: number])[] = [
  //     cars seen   speed     cars per km   how fast those
  //     opposite    opposite  of free lane  far ahead drive
  [0, 0.1, 1.1, 1.2, 400],
  [20, 0.45, 1.04, 4.2, 400],
  [39, 1, 1, 9, 260],
  [50, 1.35, 0.92, 15, 130],
  [60, 1.7, 0.84, 22, 80],
  [68, 2, 0.74, 30, 58],
  [76, 2.3, 0.6, 50, 38],
  [88, 2.5, 0.48, 62, 26],
  [100, 2.7, 0.4, 72, 19]
];

/** Where the real road is known for its queues, and where it is usually free. In metres along it. */
const D100_LOAD: readonly (readonly [s: number, load: number])[] = [
  [0, 0.75], [9000, 1], [21000, 1.15], [30000, 1.3], [35000, 1.4], [38500, 1.25], [41500, 1.45], [47500, 1.35],
  [54000, 1.2], [61000, 1.3], [68500, 1.25], [76000, 0.95], [84000, 0.7], [95000, 0.55], [116000, 0.5]
];

/** The same for the way to the motorway and on it. */
const NMA_LOAD: typeof D100_LOAD = [
  [6000, 0.8], [11000, 0.85], [17000, 0.9], [23000, 0.7], [36000, 0.6], [50000, 0.45], [72000, 0.45], [86000, 0.6], [100000, 0.45],
  [117000, 0.55], [130000, 0.4], [146000, 0.45]
];

/** Waves of traffic along the road, between about 0.7 and 1.3. */
function wave(s: number, seed: number) {
  return 1 + 0.18 * Math.sin(s / 610 + seed * 6.28) + 0.14 * Math.sin(s / 1730 + seed * 17.1);
}

export interface Flow {
  /** Per cent, see above. */
  busy: number;
  /** Cars seen on the other side, compared with ordinary traffic. */
  load: number;
  /** How fast they drive compared with an open road. */
  pace: number;
  /** Cars for each metre of a lane where they can drive as they like. */
  density: number;
  /** Metres per second at which the queue ahead moves; beyond what anyone drives if there is none. */
  queue: number;
  /** 0 to 1: how far the cars follow each other as closely as they dare, instead of coming along now and then. */
  packed: number;
  /** 0 to 1: how much of the time it stops and goes. */
  jam: number;
}

export const newFlow = (): Flow => ({ busy: 39, load: 1, pace: 1, density: 0.009, queue: 99, packed: 0, jam: 0 });

/** Fills in what a road is like that is so busy. */
export function flowOf(busy: number, out: Flow): Flow {
  let k = 1;
  while (k < KINDS.length - 1 && KINDS[k][0] < busy) k++;
  const a = KINDS[k - 1], b = KINDS[k], t = clamp((busy - a[0]) / (b[0] - a[0]), 0, 1);
  out.busy = busy;
  out.load = lerp(a[1], b[1], t);
  out.pace = lerp(a[2], b[2], t);
  out.density = lerp(a[3], b[3], t) / 1000;
  out.queue = lerp(a[4], b[4], t) / 3.6;
  out.packed = smoothstep(46, 58, busy);
  out.jam = smoothstep(66, 78, busy);
  return out;
}

/**
 * How busy the road is at a place. `seed` differs from drive to drive.
 * @param now how busy the city is at the moment, for the level that follows it
 */
export function flowAt(s: number, level: number, seed: number, map: D100Map | null, out: Flow, now = 39): Flow {
  let place = 1;
  if (map) {
    const { raw, s: here } = map.where(s);
    const loads = raw.motorway ? NMA_LOAD : D100_LOAD, next = loads.findIndex(([at]) => at > here);
    if (next <= 0) place = loads[next < 0 ? loads.length - 1 : 0][1];
    else {
      const [a, from] = loads[next - 1], [b, to] = loads[next];
      place = lerp(from, to, (here - a) / (b - a));
    }
  }
  const here = place * wave(s, seed);
  // The index is for the whole city, and this road is one of its busiest: the places count for half
  if (level === LIVE) return flowOf(clamp(now * lerp(1, here, 0.5), 2, 100), out);
  const [usual, least, most] = BUSY[clamp(level, 0, EMPTY)];
  return flowOf(clamp(usual * here, least, most), out);
}

/**
 * How fast the cars at the far end of the queue drive, lane by lane. A queue passes its speed on to those behind, so stops that
 * begin there travel towards the player against the direction of driving.
 */
export class Wave {
  readonly speed = new Float64Array(5).fill(99);
  private readonly share = new Float64Array(5).fill(1);
  private goal = 99;
  private left = 0;
  private stands = false;

  private readonly rng: () => number;

  constructor(rng: () => number) {
    this.rng = rng;
  }

  private turn({ queue, jam }: Flow) {
    const { rng, share } = this;
    if (rng() < jam) {
      // Queues of 27 km/h on average are made of standing, rolling, and now and then of driving for a while
      const size = clamp(queue / 7.5, 0.6, 1.5), r = rng();
      this.stands = !this.stands && r > 0.16;
      if (this.stands) {
        this.goal = r < 0.75 ? 0 : 1.5 * size;
        this.left = 8 + rng() * 10;
      } else if (r < 0.16) {
        this.goal = Math.min(16.5, 15 * size);
        this.left = 20 + rng() * 10;
      } else {
        this.goal = (9 + rng() * 5.5) * size;
        this.left = 19 + rng() * 14;
      }
    } else {
      this.stands = false;
      this.goal = queue * (0.88 + rng() * 0.24);
      this.left = 7 + rng() * 10;
    }
    // The left lanes are a little faster as long as it moves
    for (let lane = 0; lane < share.length; lane++) share[lane] = 1 + (1 - jam) * (0.13 - lane * 0.09) + (rng() - 0.5) * 0.3 * jam;
  }

  step(dt: number, flow: Flow) {
    const { speed, share } = this;
    if (flow.packed <= 0) {
      speed.fill(99);
      this.goal = 99;
      this.left = 0;
      return;
    }
    this.left -= dt;
    if (this.left <= 0) this.turn(flow);
    for (let lane = 0; lane < speed.length; lane++) {
      if (speed[lane] > 90) speed[lane] = this.goal;
      speed[lane] += clamp(this.goal * share[lane] - speed[lane], -1.6 * dt, 1.1 * dt);
    }
  }
}

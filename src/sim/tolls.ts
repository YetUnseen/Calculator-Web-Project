import { wide } from '../core/lanes';
import { clamp, lerp } from '../core/math';

/** A toll plaza on the motorway, over both directions. */
export interface TollGate {
  name: string;
  /** Where its middle is, in metres along the road. */
  s: number;
  /** Whether one comes onto the toll road there, as seen in the direction in which one drives. Otherwise one pays there. */
  entry: boolean;
  /** Its number, in the order of the survey. */
  index: number;
}

/**
 * Where they stand on the surveyed road. The names are those of real plazas at the two ends of the toll road; the real ones are on the
 * junctions beside the road, so these were moved to where it is straight and level.
 */
export const TOLL_GATES: readonly TollGate[] = [
  { name: 'Kurnaköy', s: 23400, entry: true, index: 0 },
  { name: 'Akyazı', s: 142920, entry: false, index: 1 }
];
const [FIRST, LAST] = TOLL_GATES;

/** What the whole way costs. A car paid 600 lira from Kurnaköy to Akyazı in July 2026; here it is that much of the game's money. */
const WHOLE_WAY = 600;
/** What a broken barrier costs. */
export const BARRIER_COST = 250;
/** Faster than this the barrier is not open in time. */
export const BARRIER_KMH = 70;
/** How high it hangs over the road. */
export const BARRIER_UP = 1.08;
export const GATE_LIMIT_KMH = 40;

/** What is paid at a gate by someone who came onto the toll road at `from`, both in metres of the survey. */
export function tollBetween(from: number, to: number) {
  return Math.round((WHOLE_WAY * Math.abs(to - from)) / (LAST.s - FIRST.s) / 5) * 5;
}

/** What the way to a place on the toll road costs, from the gate where one comes onto it when driving that way. */
export const tollUpTo = (s: number, way: number) => tollBetween(way > 0 ? FIRST.s : LAST.s, s);

/** Whether a place on the surveyed motorway is between the gates. */
export const isTolled = (s: number) => s > FIRST.s && s < LAST.s;

/** The islands between the lanes, in metres from the middle of the plaza as one drives, and how far their ends taper. */
export const ISLAND = { from: -24, to: 22, nose: 16 } as const;
/** Where the barrier is. */
export const BARRIER = 9;
/** The middles of those islands in metres across the road, and half their width; and the one that closes the shoulder. */
export const ISLANDS_D = [-3.7, 0, 3.7].map(wide), ISLAND_HALF = 0.45;
export const LAST_ISLAND = { d: wide(7.4) + 1.15, half: 1.05 };
/** From here to there, seen from the middle, everyone keeps to a lane. */
export const KEEP_LANE = [-170, 40] as const;

/** Half the width of an island that is `half` wide. Below 0 before its ends, so that whoever drives at one is led past it bit by bit. */
const halfAt = (ds: number, half: number) => lerp(-1.2, half, Math.min(1, (ds - ISLAND.from + ISLAND.nose) / ISLAND.nose, (ISLAND.to + ISLAND.nose - ds) / ISLAND.nose));

/** Narrows the limits for someone `half` as wide to the lane through the gate in which they are. */
export function besideGate(bounds: { minD: number; maxD: number }, gate: TollGate, s: number, d: number, half: number) {
  const ds = s - gate.s, last = halfAt(ds, LAST_ISLAND.half) + half;
  if (last > 0) bounds.maxD = Math.min(bounds.maxD, LAST_ISLAND.d - last);
  const edge = halfAt(ds, ISLAND_HALF) + half;
  if (edge <= 0) return;
  for (const island of ISLANDS_D) {
    if (d > island) bounds.minD = Math.max(bounds.minD, island + edge);
    else bounds.maxD = Math.min(bounds.maxD, island - edge);
  }
}

/** The gate within `margin` of `s`. */
export function gateNear(gates: readonly TollGate[], s: number, margin: number): TollGate | null {
  for (const gate of gates) if (Math.abs(gate.s - s) < margin) return gate;
  return null;
}

/** The speed limit before a gate and in it, or `real` if it is not one's business yet. */
export function limitAtGate(gates: readonly TollGate[], s: number, real: number) {
  const gate = gateNear(gates, s, 520);
  if (!gate || s > gate.s + 30) return real;
  return Math.min(real, s < gate.s - 210 ? 80 : GATE_LIMIT_KMH);
}

/** How fast a car may still be at `s` to go through the next gate at `through`, in metres a second, if it brakes gently. */
export function speedBefore(gate: TollGate, s: number, through: number) {
  const left = clamp(gate.s + ISLAND.from - s, 0, 2000);
  return s > gate.s + BARRIER + 4 ? Infinity : Math.sqrt(through * through + 2 * 1.3 * left);
}

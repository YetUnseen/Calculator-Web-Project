import { clamp, lerp } from '../core/math';
import type { D100Map } from './d100';

/** How much traffic the player wants. Rooms may also have none, -1. */
export const TRAFFIC_LEVELS = ['Light', 'Normal', 'Heavy', 'Rush hour'] as const;
const LEVEL_LOAD = [0.45, 1, 1.55, 2.3];

/** Where the real road is known for its queues, and where it is usually free. In metres along it. */
const D100_LOAD: readonly (readonly [s: number, load: number])[] = [
  [0, 0.75], [9000, 1], [21000, 1.15], [30000, 1.3], [35000, 1.4], [38500, 1.25], [41500, 1.45], [47500, 1.35],
  [54000, 1.2], [61000, 1.3], [68500, 1.25], [76000, 0.95], [84000, 0.7], [95000, 0.55], [116000, 0.5]
];

/** Waves of traffic along the road, between about 0.7 and 1.3. */
function wave(s: number, seed: number) {
  return 1 + 0.18 * Math.sin(s / 610 + seed * 6.28) + 0.14 * Math.sin(s / 1730 + seed * 17.1);
}

export interface Flow {
  /** Cars on the road, compared with ordinary traffic. */
  load: number;
  /** How fast others drive compared with an open road. */
  pace: number;
}

/** How busy the road is at a place. `seed` differs from drive to drive. */
export function flowAt(s: number, level: number, seed: number, map: D100Map | null, out: Flow): Flow {
  let place = 1;
  if (map) {
    const next = D100_LOAD.findIndex(([at]) => at > s);
    if (next <= 0) place = D100_LOAD[next < 0 ? D100_LOAD.length - 1 : 0][1];
    else {
      const [a, from] = D100_LOAD[next - 1], [b, to] = D100_LOAD[next];
      place = lerp(from, to, (s - a) / (b - a));
    }
  }
  out.load = clamp(LEVEL_LOAD[Math.max(0, level)] * place * wave(s, seed), 0.25, 2.4);
  out.pace = 1 - clamp((out.load - 1.35) * 0.55, 0, 0.55);
  return out;
}

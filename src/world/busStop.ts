import { Builder, type Point2 } from '../render/Builder';
import { KERB, PLATFORM, PLATFORM_DEPTH, STOP_LINE, type BusStop } from '../sim/busStops';
import type { SignBuilder, SignCell } from './signs';

type Point = [number, number, number];

/** Where and with what a stop is drawn: `place` gives a spot by metres along the road, right of its middle on the plans, and up. */
export interface StopSite {
  from: number;
  to: number;
  props: Builder;
  small: Builder;
  boards: SignBuilder;
  place(s: number, d: number, up: number): Point;
  heading(s: number): number;
}

const PAVING = { color: 0xa9a59b, rough: 0.9, grain: 1 };
const TACTILE = { color: 0xd9a514, rough: 0.8, grain: 0.6 };
const FRAME = { color: 0x2b3036, rough: 0.4, metal: 0.7 };
const PANE = { color: 0x4f6670, rough: 0.07, metal: 0.1, glow: -0.35 };
const POSTER = [0xd8442e, 0x2c6fb3, 0xe3b23a, 0x3b8f5a];
const ROOF = { color: 0xd9dcdc, rough: 0.45, metal: 0.2 };
const WOOD = { color: 0x8a5a33, rough: 0.7, grain: 0.5 };
const POLE = { color: 0x0b4a9e, rough: 0.45, metal: 0.3 };
const LAMP = { color: 0xfff1d6, rough: 0.5, glow: -7 };
/** How high the platform is above the road. */
const HIGH = 0.19;
/** Shelters, in metres from the middle of the platform, and how long each is. */
const SHELTERS = [13, -4], LONG = 5.4, DEEP = 1.5, TALL = 2.45;

/** The platform of a bus stop, with its shelters, benches and sign. Draws the part that lies between `from` and `to`. */
export function drawStop(stop: BusStop, cell: SignCell, site: StopSite) {
  const { from, to, props, small, boards, place, heading } = site;
  const a = Math.max(from, stop.s - PLATFORM), z = Math.min(to, stop.s + PLATFORM);
  const here = (s: number) => s >= from && s < to;
  if (z - a > 0.5) {
    const steps = Math.ceil((z - a) / 3);
    const at = (i: number, x: number, y: number) => {
      const s = a + ((z - a) * i) / steps;
      // Its ends slope down to the road
      const rise = Math.min(1, (s - stop.s + PLATFORM) / 1.6 + 0.02, (stop.s + PLATFORM - s) / 1.6 + 0.02);
      return place(s, KERB + x, y > 0 ? y * rise : y);
    };
    const top: Point2[] = [[0, -0.05], [0.02, HIGH - 0.03], [0.06, HIGH], [PLATFORM_DEPTH, HIGH + 0.03], [PLATFORM_DEPTH + 0.05, -0.9]];
    props.use(PAVING).sweep(top, steps + 1, at);
    small.use(TACTILE).sweep([[0.45, HIGH + 0.012], [0.85, HIGH + 0.014]], steps + 1, at);
  }
  const back = KERB + PLATFORM_DEPTH - 0.3;
  for (const offset of SHELTERS) {
    const s = stop.s + offset;
    if (!here(s)) continue;
    const [x, y, zed] = place(s, back - DEEP / 2, HIGH);
    // x points away from the road, z back along it
    props.at(x, y, zed, (b) => {
      for (const end of [-1, 1]) {
        for (const side of [-1, 1]) b.use(FRAME).at((side * DEEP) / 2, 0, (end * LONG) / 2, () => b.post(0.045, 0.045, TALL, 6));
        b.use(PANE).at(0.1, TALL * 0.53, (end * LONG) / 2, () => b.box(DEEP * 0.72, TALL * 0.74, 0.025));
      }
      b.use(PANE).at(DEEP / 2, TALL * 0.53, 0, () => b.box(0.025, TALL * 0.74, LONG - 0.1));
      b.use({ color: POSTER[Math.round(s) % POSTER.length], rough: 0.3, glow: -2.4 }).at(0.1, TALL * 0.55, LONG / 2 + 0.03, () => b.box(DEEP * 0.6, TALL * 0.6, 0.04));
      b.use(ROOF).at(-0.12, TALL + 0.06, 0, () => b.box(DEEP + 0.55, 0.11, LONG + 0.5, 0.03));
    }, 0, -heading(s));
    small.at(x, y, zed, (b) => {
      for (const k of [-1, 0, 1]) b.use(FRAME).at(DEEP / 2 - 0.02, TALL * 0.53, (k * LONG) / 4, () => b.box(0.05, TALL * 0.76, 0.045));
      b.use(WOOD).at(DEEP / 2 - 0.36, 0.46, 0.3, () => b.box(0.4, 0.05, LONG * 0.62, 0.01));
      for (const k of [-1, 1]) b.use(FRAME).at(DEEP / 2 - 0.36, 0.22, 0.3 + k * LONG * 0.26, () => b.box(0.3, 0.44, 0.05));
      b.use(LAMP).at(0, TALL - 0.01, 0, () => b.box(0.14, 0.03, LONG * 0.7));
      b.use(FRAME).at(-0.5, 0.42, LONG / 2 + 0.75, () => b.post(0.2, 0.22, 0.01, 10)).at(-0.5, 0, LONG / 2 + 0.75, () => b.lathe([[0.2, 0], [0.22, 0.8], [0.19, 0.8], [0.17, 0.1]], 10));
    }, 0, -heading(s));
  }
  // The sign, where the front door of the first bus is
  const s = stop.s + STOP_LINE - 1;
  if (!here(s)) return;
  const d = KERB + 1.15, w = 1.7, h = 0.85, up = HIGH + 2.15;
  const [x, y, zed] = place(s, d, HIGH);
  props.at(x, y, zed, (b) => {
    b.use(POLE).post(0.055, 0.05, 2.15 + h + 0.1, 8);
    b.use(FRAME).at(w / 2 + 0.06, 2.15 + h / 2, 0, () => b.box(w + 0.07, h + 0.07, 0.05, 0.015));
  }, 0, -heading(s));
  const q = (along: number, out: number, high: number) => place(s + along, d + 0.06 + out, up + high);
  boards.add(cell, [q(-0.035, 0, 0), q(-0.035, w, 0), q(-0.035, w, h), q(-0.035, 0, h)], 0.8);
  boards.add(cell, [q(0.035, w, 0), q(0.035, 0, 0), q(0.035, 0, h), q(0.035, w, h)], 0.8);
}

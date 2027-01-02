import type { Builder } from '../render/Builder';
import type { D100Map } from '../sim/d100';
import type { IstanbulSigns } from './istanbulSigns';
import { OPPOSING_OUTER, type Strand } from './RoadNetwork';
import type { SignBuilder, SignCell } from './signs';

type Point = [number, number, number];

export interface RoadsideSite {
  strand: Strand;
  map: D100Map;
  from: number;
  to: number;
  signs: IstanbulSigns;
  small: Builder;
  props: Builder;
  boards: SignBuilder;
  place(s: number, d: number, up: number): Point;
  /** Whether nothing can stand there: a bridge, a tunnel, a turning, a toll plaza or an exit. */
  isTaken(s: number): boolean;
}

/** From here on the surveyed motorway is the real O-7. */
export const MOTORWAY_FROM = 21500;

const STEEL = { color: 0x8d969c, rough: 0.4, metal: 0.7 };
const ORANGE = { color: 0xe8641b, rough: 0.45 };
const PALE = { color: 0xdfe3e2, rough: 0.5 };
const SOLAR = { color: 0x10203a, rough: 0.15, metal: 0.3 };
const PANELS = [0x5f8f74, 0x6f9c80, 0x527f67];
const GLASS = { color: 0x9fbcc4, rough: 0.1, metal: 0.1 };
/** How long the panels of a noise barrier are, in metres, and how many there are to a block of road. */
const PANEL = 4, TALL = 3.4;

/** What stands beside the real roads at every kilometre, and along the motorway: posts with the kilometre, emergency phones and noise barriers. */
export function drawRoadside(site: RoadsideSite) {
  const { strand, map, from, to, isTaken } = site, start = map.where(from), middle = map.where((from + to) / 2);
  if (start.turn || middle.turn || start.raw !== middle.raw) return;
  const { raw, way, s: a } = start, b = a + way * (to - from), low = Math.min(a, b), high = Math.max(a, b);
  const here = (at: number) => from + (at - a) * way;
  for (let km = Math.ceil(low / 1000); km * 1000 < high; km++) {
    const s = here(km * 1000);
    if (km > 0 && s >= from && s < to && !isTaken(s)) kilometre(site, s, km);
  }
  if (!raw.motorway || low < MOTORWAY_FROM) return;
  for (let k = Math.ceil((low - 430) / 2000); k * 2000 + 430 < high; k++) {
    const s = here(k * 2000 + 430);
    if (s >= from && s < to && !isTaken(s)) phone(site, s);
  }
  for (const side of [1, -1] as const) {
    const edge = (s: number) => (side > 0 ? strand.row(s).right + 2.4 : OPPOSING_OUTER - 2.4);
    const homes = map.buildings(Math.floor((from + 1) / 144)).filter((home) => {
      const p = strand.point((from + to) / 2, side > 0 ? 45 : -62, 0, { x: 0, y: 0, z: 0 });
      return Math.hypot(home.x - p.x, home.z - p.z) < 72;
    });
    if (homes.length >= 3) barrier(site, edge, side);
  }
}

/** A cell that shows one digit, in the colour of the road's signs. */
const digit = ([x0, y0, x1, y1]: SignCell, n: number): SignCell => {
  const w = (x1 - x0) / 10;
  return [x0 + w * n, y0, x0 + w * (n + 1), y0 + (y1 - y0) / 2];
};

function kilometre({ strand, small, boards, place, signs }: RoadsideSite, s: number, km: number) {
  const digits = String(km), d = strand.row(s).right + 1.5, w = 0.34, h = 0.62, up = 1.25, wide = digits.length * w;
  const [x, y, z] = place(s, d, 0);
  small.at(x, y, z, (b) => b.use(STEEL).at(0, -0.5, -0.07, () => b.post(0.04, 0.04, up + h + 0.45, 6)).at(0, up + h / 2, -0.03, () => b.box(wide + 0.06, h + 0.06, 0.04, 0.01)), 0, -strand.route.getHeading(s));
  [...digits].forEach((n, i) => {
    const left = d - wide / 2 + i * w;
    boards.add(digit(signs.detail(0), Number(n)), [place(s, left, up), place(s, left + w, up), place(s, left + w, up + h), place(s, left, up + h)], 0.5);
  });
}

function phone({ strand, props, boards, place, signs }: RoadsideSite, s: number) {
  const d = strand.row(s).right + 1.7;
  const [x, y, z] = place(s, d, 0);
  props.at(x, y, z, (b) => {
    b.use(PALE).at(0, 0, 0, () => b.box(1.1, 0.24, 1, 0.03));
    b.use(ORANGE).at(0, 0.95, 0, () => b.box(0.5, 1.7, 0.42, 0.06));
    b.use(STEEL).at(0, 1.7, -0.12, () => b.post(0.04, 0.04, 1.75, 6));
    b.use(ORANGE).at(0, 2.55, -0.06, () => b.box(0.74, 0.74, 0.05, 0.02));
    b.use(SOLAR).at(0, 3.45, -0.12, () => b.box(0.6, 0.03, 0.44), 0.5);
  }, 0, -strand.route.getHeading(s));
  const [x0, y0, x1, y1] = signs.detail(1), cell: SignCell = [x0, y0, (x0 + x1) / 2, y1];
  for (const [size, up, back] of [[0.7, 2.2, 0], [0.4, 1.2, 0.2]] as const) {
    const at = (out: number, high: number) => place(s - 0.05 - back - 0.02, d + out, up + high);
    boards.add(cell, [at(-size / 2, 0), at(size / 2, 0), at(size / 2, size), at(-size / 2, size)], 0.9);
  }
}

/** A wall of panels between the road and the houses, with glass on top. It leaves out what cannot have one. */
function barrier({ strand, map, small, props, from, to, place, isTaken }: RoadsideSite, edge: (s: number) => number, side: 1 | -1) {
  const bays = Math.round((to - from) / PANEL);
  const isFree = (i: number) => {
    if (i < 0 || i >= bays) return false;
    for (const s of [from + i * PANEL, from + (i + 1) * PANEL]) {
      const p = strand.point(s, edge(s), 0, { x: 0, y: 0, z: 0 });
      if (isTaken(s) || map.onStreet(p.x, p.z, s, 1) || map.occupied(p.x, p.z, s, 1)) return false;
    }
    return true;
  };
  const free = Array.from({ length: bays }, (_, i) => isFree(i));
  for (let i = 0; i < bays; i++) {
    if (!free[i]) continue;
    const s = from + i * PANEL, p = place(s, edge(s), 0), q = place(s + PANEL, edge(s + PANEL), 0);
    const turn = Math.atan2(q[0] - p[0], q[2] - p[2]), length = Math.hypot(q[0] - p[0], q[2] - p[2]);
    const x = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2, z = (p[2] + q[2]) / 2;
    // It steps down where it ends
    const last = !free[i - 1] && i > 0 || !free[i + 1] && i < bays - 1, tall = last ? TALL * 0.62 : TALL;
    props.at(x, y - 0.9, z, (b) => {
      b.use({ color: PANELS[(i >> 1) % PANELS.length], rough: 0.75, grain: 0.5 }).at(0, (tall * 0.72 + 0.9) / 2, 0, () => b.box(0.14, tall * 0.72 + 0.9, length));
      b.use(GLASS).at(0, tall * 0.86 + 0.9, 0, () => b.box(0.05, tall * 0.28, length));
    }, 0, turn);
    small.at(p[0], p[1] - 0.9, p[2], (b) => b.use(STEEL).at(side * 0.02, (tall + 0.98) / 2, 0, () => b.box(0.24, tall + 0.98, 0.16)), 0, turn);
  }
}

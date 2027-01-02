import { InstancedMesh, Matrix4, type Material, Vector3 } from 'three';
import { narrow, wide } from '../core/lanes';
import { hash01, smoothstep } from '../core/math';
import { Builder, type Point2 } from '../render/Builder';
import { Flung } from '../sim/fling';
import { BARRIER, BARRIER_KMH, ISLAND, ISLAND_HALF, ISLANDS_D, LAST_ISLAND, type TollGate } from '../sim/tolls';
import type { StopSite } from './busStop';
import { OPPOSING_LANES } from './RoadNetwork';
import type { SignCell } from './signs';

type Point = [number, number, number];

const KERB = { color: 0xb4b0a6, rough: 0.9, grain: 1 };
const YELLOW = { color: 0xe3a80f, rough: 0.6 };
const BLACK = { color: 0x191b1d, rough: 0.6 };
const WHITE = { color: 0xe9ecec, rough: 0.35, metal: 0.1 };
const GREEN = { color: 0x0a6b4a, rough: 0.4, metal: 0.15 };
const STRIPE = { color: 0xbfe9d8, rough: 0.4, glow: -3.2 };
const FRAME = { color: 0x2b3036, rough: 0.4, metal: 0.7 };
const PANE = { color: 0x4f6670, rough: 0.07, metal: 0.1, glow: -1.1 };
const LAMP = { color: 0xfff6e6, rough: 0.5, glow: -11 };
const GO = { color: 0x1ee07a, rough: 0.4, glow: 5 };
const STEEL = { color: 0x8d969c, rough: 0.4, metal: 0.7 };
const RED = { color: 0xc31f22, rough: 0.5, glow: -0.5 };

/** The islands of both directions: where each is across the road, in metres, half its width, and which way its lanes lead. */
const [INNER, MIDDLE, OUTER] = OPPOSING_LANES;
const ISLANDS: readonly { d: number; half: number; way: 1 | -1 }[] = [
  ...ISLANDS_D.map((d) => ({ d, half: ISLAND_HALF, way: 1 as const })), { ...LAST_ISLAND, way: 1 },
  ...[(INNER + MIDDLE) / 2, (MIDDLE + OUTER) / 2].map((d) => ({ d, half: ISLAND_HALF, way: -1 as const })),
  { d: OUTER - (LAST_ISLAND.d - wide(5.55)), half: LAST_ISLAND.half, way: -1 }
];
/** The lanes, each with the island on its right where its barrier hangs. */
const LANES: readonly { d: number; hinge: number; way: 1 | -1 }[] = [
  ...[-5.55, -1.85, 1.85, 5.55].map((d, i) => ({ d: wide(d), hinge: ISLANDS[i].d - ISLANDS[i].half, way: 1 as const })),
  ...OPPOSING_LANES.map((d, i) => ({ d, hinge: ISLANDS[4 + i].d + ISLANDS[4 + i].half, way: -1 as const }))
];
const [LEFT, RIGHT] = [ISLANDS[6].d - 2, LAST_ISLAND.d + 2];
/** The roof: from where to where, seen from the middle as one drives, and how high it is. */
const ROOF = [-11, 7] as const, HIGH = 6.1, DEEP = 1.15;

export interface TollSigns {
  /** The name of the plaza, in the upper half of a board. */
  name: SignCell;
  lane: SignCell;
}

/** A toll plaza: a roof over both directions, with a booth and a barrier's post on an island beside every lane. */
export function drawToll(gate: TollGate, signs: TollSigns, { props, small, boards, place, heading }: StopSite) {
  const { s } = gate, turn = -heading(s);
  const at = (ds: number, d: number, up: number): Point => place(s + ds, narrow(d), up);
  const [x, , z] = at(0, 0, 0);
  // It stands level, as high over the lower end of the road as it has to be over the upper one
  const level = Math.max(...[ROOF[0], ROOF[1]].flatMap((ds) => [LEFT, 0, RIGHT].map((d) => at(ds, d, 0)[1]))) + HIGH;
  const width = RIGHT - LEFT, middle = (RIGHT + LEFT) / 2, length = ROOF[1] - ROOF[0], along = -(ROOF[0] + ROOF[1]) / 2;
  props.at(x, level, z, (b) => {
    b.use(WHITE).at(middle, DEEP / 2, along, () => b.box(width, DEEP, length, 0.12));
    b.use(GREEN);
    for (const end of [-1, 1]) b.at(middle, DEEP / 2 + 0.05, along + (end * length) / 2, () => b.box(width + 0.1, DEEP * 0.72, 0.14));
    for (const end of [-1, 1]) b.at(middle + (end * width) / 2, DEEP / 2 + 0.05, along, () => b.box(0.14, DEEP * 0.72, length + 0.1));
    b.use(STRIPE);
    for (const end of [-1, 1]) b.at(middle, 0.1, along + end * (length / 2 + 0.05), () => b.box(width, 0.09, 0.1));
    // Beams below the roof
    b.use(STEEL);
    for (const ds of [ROOF[0] + 2.5, ROOF[1] - 2.5]) b.at(middle, -0.18, -ds, () => b.box(width - 1, 0.36, 0.3));
  }, 0, turn);
  small.at(x, level, z, (b) => {
    for (const { d } of LANES) for (const ds of [-8, -2, 4]) b.use(LAMP).at(d, -0.05, -ds, () => b.box(1.5, 0.08, 0.34));
    b.use(STEEL);
    for (let d = LEFT + 3; d < RIGHT - 2; d += 7.3) b.at(d, DEEP + 0.45, along, () => b.box(1.5, 0.9, 1.5, 0.05));
  }, 0, turn);
  for (const { d, half, way } of ISLANDS) {
    const steps = 20, last = half > 0.8;
    const [from, to] = [ISLAND.from * way, ISLAND.to * way];
    const edge = (i: number) => half * smoothstep(0, 2.2, Math.min(i, steps - i));
    const here = (i: number) => from + ((to - from) * i) / steps;
    const outline: Point2[] = [[-1, -0.08], [-0.97, 0.19], [-0.86, 0.22], [0.86, 0.22], [0.97, 0.19], [1, -0.08]];
    props.use(KERB).sweep(outline, steps + 1, (i, k, up) => at(here(i), d + k * way * Math.max(edge(i), 0.06), up));
    // Posts of the roof; on narrow islands they are thin
    for (const ds of [ROOF[0] + 2.5, ROOF[1] - 2.5]) {
      const [px, py, pz] = at(ds, d, 0);
      props.at(px, py, pz, (b) => b.use(WHITE).post(last ? 0.3 : 0.2, last ? 0.3 : 0.2, level - py, 12).use(YELLOW).post(last ? 0.33 : 0.23, last ? 0.33 : 0.23, 1, 12), 0, turn);
    }
    const onto = (ds: number, draw: (b: Builder) => void, list = props) => {
      const [px, py, pz] = at(ds * way, d, 0.2);
      list.at(px, py, pz, draw, 0, turn + (way > 0 ? 0 : Math.PI));
    };
    // What a car hits first
    onto(ISLAND.from + 1.6, (b) => {
      for (let k = 0; k < 4; k++) b.use(k % 2 ? BLACK : YELLOW).at(0, 0.45, 0.9 - k * 0.55, () => b.box(half * 1.5, 0.9, 0.55, k === 0 ? 0.12 : 0.02));
      b.use(FRAME).at(0, 0.9, -1.4, () => b.post(0.05, 0.05, 1.5, 6));
      b.use(YELLOW).at(0, 2.35, -1.36, () => b.box(0.62, 0.62, 0.05, 0.02));
      b.use(BLACK).at(0, 2.35, -1.33, () => b.box(0.12, 0.44, 0.02));
    });
    // The booth, between the posts
    const w = last ? 1.7 : 0.84, l = last ? 3.2 : 2.3;
    onto(-2.2, (b) => {
      b.use(GREEN).at(0, 0.5, 0, () => b.box(w, 1, l, 0.04));
      b.use(PANE).at(0, 1.5, 0, () => b.box(w - 0.06, 1.05, l - 0.08));
      b.use(FRAME);
      for (const k of [-1, 1]) for (const j of [-1, 0, 1]) b.at((k * (w - 0.04)) / 2, 1.5, (j * (l - 0.06)) / 2, () => b.box(0.05, 1.05, 0.06));
      b.use(WHITE).at(0, 2.14, 0, () => b.box(w + 0.16, 0.24, l + 0.3, 0.03));
    });
    // The barrier's machine and the reader before it
    onto(BARRIER, (b) => {
      b.use(WHITE).at(-half * 0.2, 0.5, 0.3, () => b.box(0.34, 1, 0.42, 0.04));
      b.use(RED).at(-half * 0.2, 1.04, 0.3, () => b.box(0.3, 0.08, 0.36, 0.03));
      b.use(FRAME).at(0, 0, -1.1, () => b.post(0.045, 0.045, 1.9, 6));
      b.use(FRAME).at(0, 1.95, -1.05, () => b.box(0.34, 0.34, 0.14, 0.03));
      b.use(GO).at(0, 1.95, -0.96, () => b.box(0.22, 0.22, 0.03, 0.06));
    }, small);
  }
  // Each lane has its light and the sign of the toll transponder at the edge of the roof
  const nx = Math.cos(-turn), nz = Math.sin(-turn);
  const board = (cell: SignCell, d: number, up: number, w: number, h: number, ds: number, glow: number) => {
    const q = (out: number, high: number): Point => {
      const k = d + out;
      return [x + nx * k + nz * ds, level + up + high, z + nz * k - nx * ds];
    };
    boards.add(cell, [q(-w / 2, 0), q(w / 2, 0), q(w / 2, h), q(-w / 2, h)], glow);
  };
  const front = ROOF[0] - 0.16;
  for (const { d, way } of LANES) {
    if (way > 0) board(signs.lane, d, -0.98, 2, 1, front - 0.07, 1.1);
    small.at(x, level, z, (b) => {
      b.use(FRAME).at(d, -0.48, -front * way, () => b.box(way > 0 ? 2.08 : 1, way > 0 ? 1.08 : 0.9, 0.1, 0.02));
      if (way < 0) b.use(GO).at(d, -0.48, -front * way + 0.07 * way, () => b.box(0.5, 0.5, 0.04, 0.1));
    }, 0, turn);
  }
  const [u0, v0, u1, v1] = signs.name, name: SignCell = [u0, v0, u1, v0 + (v1 - v0) * 0.5];
  board(name, 0.6, DEEP + 0.15, 10, 2.5, front + 0.3, 1);
  props.at(x, level, z, (b) => {
    b.use(GREEN).at(0.6, DEEP + 1.4, -front - 0.38, () => b.box(10.2, 2.7, 0.12, 0.03));
    b.use(STEEL);
    for (const k of [-4, -1.3, 1.3, 4]) b.bar([0.6 + k, DEEP, -front - 2], [0.6 + k, DEEP + 2.3, -front - 0.44], 0.06, 6);
  }, 0, turn);
  // Bars across the road that one hears and feels: closer and closer to each other
  for (let k = 0, ds = -190; k < 12; k++, ds += 12 - k * 0.7) {
    const [a, c, e, f] = [at(ds, wide(-7.1), 0.012), at(ds, wide(7.1), 0.012), at(ds + 0.45, wide(7.1), 0.012), at(ds + 0.45, wide(-7.1), 0.012)];
    small.use({ color: 0xd9a51c, rough: 0.7, grain: 0.6 }).face(a, c, e, f);
  }
}

const arm = new Matrix4(), step = new Matrix4(), spot = new Vector3();
/** How long a barrier is, and how quickly it opens, in shares a second. */
const REACH = 3.15, OPENS = 1.25, CLOSES = 0.7;
/** How high it hangs. */
const HANGS = 1.08;
/** Splinters of a broken one: how long each is, as a share of the whole. */
const SPLINTERS = [0.2, 0.13, 0.16, 0.1, 0.07];

interface Piece {
  flung: Flung;
  /** Where its middle was before, in metres across the road. */
  d: number;
  size: number;
}

interface Passing {
  s: number;
  d: number;
  /** In metres a second, for a car for which it only opens if that is slow enough. */
  speed?: number;
}

/** The barriers of the nearest toll plaza. They open for whoever comes, if that is not too fast. */
export class TollBarriers {
  readonly mesh: InstancedMesh;
  private readonly open = LANES.map(() => 0);
  private readonly broken = LANES.map(() => false);
  /** What flies about or lies around of those that were broken. */
  private readonly pieces: Piece[] = [];
  private seen: string | null = null;

  constructor(material: Material) {
    const b = new Builder();
    // It reaches to the left from where it hangs
    for (let k = 0; k < 7; k++) b.use(k % 2 ? RED : WHITE).at(-(k + 0.5) * (REACH / 7), 0, 0, () => b.box(REACH / 7, 0.11, 0.05));
    b.use(RED).at(-REACH + 0.3, 0, 0.045, () => b.box(0.14, 0.14, 0.03));
    this.mesh = new InstancedMesh(b.build(), material, LANES.length * (2 + SPLINTERS.length));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = 0;
  }

  /** Someone drove through the one in the lane at `d`, at so many metres a second. Returns how high it flies and how long, or null if it was broken before. */
  break(d: number, speed: number): { height: number; airtime: number } | null {
    let hit = 0;
    LANES.forEach((lane, i) => { if (lane.way > 0 && Math.abs(lane.d - d) < Math.abs(LANES[hit].d - d)) hit = i; });
    if (this.broken[hit]) return null;
    this.broken[hit] = true;
    const { hinge } = LANES[hit], chance = (k: number) => hash01(speed * 7.3 + hit * 3.1 + k * 1.7), flung = new Flung(HANGS, speed, chance(0));
    this.pieces.push({ flung, d: hinge - REACH / 2, size: 1 });
    SPLINTERS.forEach((size, k) => this.pieces.push({ flung: new Flung(HANGS, speed * (0.8 + chance(k + 9) * 0.3), chance(k + 1), 0.45 + chance(k + 5) * 0.45), d: hinge - REACH * chance(k + 3), size }));
    return { height: flung.height, airtime: flung.airtime };
  }

  /** @param place turns metres along and across the road into a place in the scene */
  update(dt: number, gate: TollGate | null, cars: Iterable<Passing>, place: (s: number, d: number, up: number, out: Vector3) => Vector3, heading: number) {
    const { mesh, open, broken } = this, key = gate && `${gate.index} ${gate.s}`;
    mesh.count = 0;
    if (!gate) return;
    if (key !== this.seen) {
      this.seen = key;
      open.fill(0);
      broken.fill(false);
      this.pieces.length = 0;
    }
    const wanted = LANES.map(() => false);
    for (const { s, d, speed } of cars) LANES.forEach((lane, i) => {
      const ahead = (gate.s + BARRIER * lane.way - s) * lane.way;
      if (ahead < 34 && ahead > -6 && Math.abs(d - lane.d) < 2 && !((speed ?? 0) * 3.6 > BARRIER_KMH)) wanted[i] = true;
    });
    LANES.forEach(({ hinge, way }, i) => {
      open[i] = Math.max(0, Math.min(1, open[i] + (wanted[i] ? OPENS : -CLOSES) * dt));
      if (broken[i]) return;
      place(gate.s + BARRIER * way, hinge, HANGS, spot);
      arm.makeRotationY(-heading + (way > 0 ? 0 : Math.PI)).multiply(step.makeRotationZ(-smoothstep(0, 1, open[i]) * 1.5));
      mesh.setMatrixAt(mesh.count++, arm.setPosition(spot));
    });
    for (const { flung, d, size } of this.pieces) {
      // In short steps, so that it also lands right where pictures take long
      for (let left = dt; left > 1e-6; left -= 1 / 60) flung.step(Math.min(left, 1 / 60));
      place(gate.s + BARRIER + flung.along, d + flung.across, 0.06 + flung.up, spot);
      // It turns about its middle
      arm.makeRotationY(-heading + flung.yaw).multiply(step.makeRotationZ(flung.roll)).multiply(step.makeScale(size, 1, 1)).multiply(step.makeTranslation(REACH / 2, 0, 0));
      mesh.setMatrixAt(mesh.count++, arm.premultiply(step.makeTranslation(spot.x, spot.y, spot.z)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}

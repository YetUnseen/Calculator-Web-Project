import { Euler, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Texture } from 'three';
import { clamp, damp } from '../core/math';
import type { ArchetypeId } from '../data/archetypes';
import type { Weather } from '../data/weather';
import { Builder, type Finish } from '../render/Builder';
import type { Drive } from '../sim/Drive';
import type { Dashboard } from '../ui/Dashboard';
import type { Lines } from '../vehicles/bodyGeometry';
import { cabinMaterial, cabinUniforms, STUFF } from './cabinMaterial';
import { Cluster, MapScreen, screenMesh, type MapView } from './screens';
import { rounded, sheet, tube, type P3 } from './sheet';
import { Windscreen, type WiperPlan } from './Windscreen';

const CLUSTER_SECONDS = 1 / 30;
const MAP_SECONDS = 0.2;
/** Seconds a wiper takes there and back, and how long it then rests. */
const WIPERS = { slow: [1.5, 1.6], snow: [1.5, 1], rain: [1.25, 0.35], fast: [0.95, 0.05] } as const;

function wiperSpeed(mode: string, precip: Weather['precip']) {
  if (mode === 'LOW') return WIPERS.slow;
  if (mode === 'HIGH') return WIPERS.fast;
  if (mode === 'AUTO' && precip !== 'none') return WIPERS[precip];
  return null;
}

type Accent = 'carbon' | 'wood' | 'metal';

/** Leather and headlining of each car's cabin. */
interface Trim {
  leather: number;
  lining: number;
  stitch: number;
}
const TAN = 0x7a4a2a, RED = 0x4a0d0c, SAND = 0x8c8071, SLATE = 0x3a434c, CREAM = 0xb3a893, BLACK = 0x17181a;
const TRIMS: Partial<Record<ArchetypeId, Trim>> = {
  player_gt: { leather: TAN, lining: 0x55504a, stitch: 0xc79a6b },
  wagon: { leather: SAND, lining: 0x8a857b, stitch: 0xd9cfbd },
  coupe: { leather: RED, lining: 0x1c1d20, stitch: 0xc7332b },
  jdm_coupe: { leather: BLACK, lining: 0x1c1d20, stitch: 0xc7332b },
  muscle: { leather: TAN, lining: 0x232427, stitch: 0xe2b27e },
  gt_v8: { leather: RED, lining: 0x1b1c1f, stitch: 0xd0413a },
  sport_suv: { leather: CREAM, lining: 0x6f6a61, stitch: 0x8f8574 },
  sport_pickup: { leather: SLATE, lining: 0x5a5d60, stitch: 0xb9c2ca },
  supercar: { leather: TAN, lining: 0x1b1c1f, stitch: 0xe0a868 },
  ev_hyper: { leather: CREAM, lining: 0x8f8a80, stitch: 0xffffff },
  hypercar: { leather: 0x1b3a66, lining: 0x16171a, stitch: 0x6fa8ff },
  prototype: { leather: BLACK, lining: 0x141517, stitch: 0x4aa8ff },
  drift_coupe: { leather: BLACK, lining: 0x1c1d20, stitch: 0xb45cff },
  gt3: { leather: BLACK, lining: 0x141517, stitch: 0xffc400 },
  big_rig: { leather: TAN, lining: 0x8a8172, stitch: 0xe0bd8c }
};
const PLAIN: Trim = { leather: 0x2b2d30, lining: 0x86837c, stitch: 0x9b9184 };

/** The view from the driver's seat. Built to fit inside the car's own body. */
export class Cockpit {
  readonly group = new Group();
  /** Where the driver's eyes are. */
  readonly eye = new Vector3();
  readonly windscreen: Windscreen;
  private readonly trim: Trim;
  private readonly uniforms = cabinUniforms();
  private readonly cluster = new Cluster();
  private readonly map: MapScreen;
  private readonly wheel = new Group();
  private readonly paddles: Mesh[] = [];
  private readonly wipers: Mesh[] = [];
  private readonly plan: WiperPlan;
  private readonly sideMirrors: Mesh[] = [];
  private sinceCluster = 1;
  private sinceMap = 1;
  private wipeTime = 0;
  private wiping = false;
  private wiperAngle = 0;

  constructor(private readonly lines: Lines, archetype: ArchetypeId, carName: string, mirrors: { rear: Texture; left: Texture; right: Texture }) {
    this.map = new MapScreen(carName);
    const { body } = lines;
    const { shape } = body;
    this.trim = TRIMS[archetype] ?? PLAIN;
    const [cowl, brow, crown] = shape.cabin;
    const truck = body.z1 - body.z0 < body.length - 1;
    const material = cabinMaterial(this.uniforms);
    const accent: Accent = truck ? 'wood' : shape.sport ? 'carbon' : 'metal';

    const seatZ = truck ? lines.z(brow) + 0.42 : lines.z(brow) + 0.12;
    const belt = lines.belt((cowl + brow) / 2);
    const roof = lines.top(Math.min(brow + 0.08, crown)) - 0.045;
    const driverX = -body.width * (truck ? 0.24 : 0.195);
    this.eye.set(driverX, Math.min(belt + (truck ? 0.5 : 0.31), roof - 0.13), seatZ);
    const deck = { y: Math.min(lines.belt(cowl) + 0.005, this.eye.y - 0.2), z: seatZ - (truck ? 0.78 : 0.74), front: lines.z(cowl) + 0.03 };
    const half = lines.half(cowl + 0.03) - 0.05;

    const { uHouse, uHouse2 } = this.uniforms;
    uHouse.value.set(lines.z(cowl), lines.z(Math.min(shape.cabin[3], 1)), belt, roof + 0.04);
    uHouse2.value.set(lines.z(brow), lines.half(brow) - 0.03, lines.roofHalf(brow), lines.z(shape.doors[1] ?? crown));

    const b = new Builder();
    this.buildDash(b, deck, half, driverX, accent);
    this.buildConsole(b, deck, truck);
    this.buildDoors(b, deck, seatZ, accent);
    this.buildRoof(b, seatZ);
    const cabin = new Mesh(b.build(), material);
    this.group.add(cabin);

    // Instruments
    const cluster = screenMesh(this.cluster.texture, 0.36, 0.146);
    cluster.position.set(driverX, deck.y + 0.012, deck.z - 0.034);
    cluster.rotation.x = -0.22;
    const map = screenMesh(this.map.texture, 0.272, 0.17);
    map.position.set(0.03, deck.y + 0.03, deck.z + 0.0205);
    map.rotation.set(-0.12, -0.16, 0, 'YXZ');
    this.group.add(cluster, map);

    this.buildWheel(material, deck, driverX, accent, truck);
    this.buildMirrors(material, brow, mirrors, truck);

    const width = lines.roofHalf((cowl + brow) / 2);
    this.plan = { pivots: [driverX * 0.98 + 0.02, width * 0.42], length: Math.min(0.62, Math.hypot(lines.top(brow) - lines.top(cowl), lines.z(brow) - lines.z(cowl)) * 0.86), swing: 1.75 };
    this.windscreen = new Windscreen(lines, this.plan);
    this.group.add(this.windscreen.mesh);
    this.buildWipers();
    this.group.visible = false;
  }

  private buildDash(b: Builder, deck: { y: number; z: number; front: number }, half: number, driverX: number, accent: Accent) {
    const { y, z, front } = deck;
    const xs = 41;
    const station = (j: number) => ((j / (xs - 1)) * 2 - 1) * half;
    /** The dash bends towards the doors, and rises over the instruments. */
    const surface = (outline: [number, number][], finish: Finish) => {
      b.use(finish);
      sheet(b, outline.length, xs, (i, j) => {
        const x = station(j);
        const [pz, py] = outline[i];
        const u = x / half;
        const near = Math.exp(-(((x - driverX) / 0.225) ** 6));
        const over = clamp((pz - (z - 0.25)) / 0.12, 0, 1) * clamp((py - (y - 0.045)) / 0.04, 0, 1);
        return [x, py + near * over * 0.082 - 0.02 * u ** 4, pz + 0.05 * u ** 4 * clamp((pz - front) / 0.2, 0, 1)];
      });
    };
    surface(rounded([[front - 0.14, y - 0.035], [front + 0.02, y - 0.002, 0.04], [z - 0.07, y + 0.004, 0.03], [z - 0.052, y - 0.035]]), { color: 0x1a1b1d, rough: 0.82, grain: STUFF.leather });
    // Under the lip: a recess with the vents, a band of trim, then the padded lower half
    surface(rounded([[z - 0.052, y - 0.034], [z - 0.06, y - 0.05, 0.01], [z - 0.05, y - 0.1]]), { color: 0x0d0e10, rough: 0.55, grain: STUFF.soft });
    surface(rounded([[z - 0.05, y - 0.1], [z - 0.012, y - 0.108, 0.012], [z - 0.008, y - 0.15, 0.012], [z - 0.03, y - 0.158]]),
      accent === 'metal' ? { color: 0x9aa2a8, rough: 0.32, metal: 0.9, grain: STUFF.brushed } : { color: 0x202225, rough: 0.2, grain: accent === 'wood' ? STUFF.wood : STUFF.carbon });
    b.use({ color: 0xffffff, rough: 0.5, glow: -1.6 });
    sheet(b, 2, xs, (i, j) => { const x = station(j) * 0.99; return [x, y - 0.1605 - i * 0.004 - 0.02 * (x / half) ** 4, z - 0.028 + 0.05 * (x / half) ** 4]; });
    surface(rounded([[z - 0.03, y - 0.162], [z + 0.006, y - 0.19, 0.03], [z - 0.02, y - 0.33, 0.06], [z - 0.16, y - 0.42, 0.03], [z - 0.3, y - 0.75]]), { color: this.trim.leather, rough: 0.72, grain: STUFF.leather });
    // Stitches along the padded edge
    b.use({ color: this.trim.stitch, rough: 0.8 });
    for (let x = -half + 0.05; x < half - 0.05; x += 0.0125) {
      if (Math.abs(x - driverX) < 0.26) continue;
      b.at(x, y + 0.0025 - 0.02 * (x / half) ** 4, z - 0.087, () => b.box(0.0075, 0.0016, 0.0022));
    }
    // Air vents
    const vent = (x: number, w: number) => b.at(x, y - 0.071, z - 0.045 + 0.05 * (x / half) ** 4, () => {
      b.use({ color: 0x08090a, rough: 0.5 }).box(w, 0.05, 0.02, 0.006);
      b.use({ color: 0x3b4045, rough: 0.35, metal: 0.8 });
      for (let k = 0; k < 4; k++) b.at(0, -0.0165 + k * 0.011, 0.0115, () => b.box(w - 0.012, 0.0035, 0.01, 0.001), 0.35);
      b.at(w * 0.18, 0, 0.018, () => b.box(0.012, 0.012, 0.012, 0.003));
      b.use({ color: 0xa4abb0, rough: 0.25, metal: 1 });
      b.at(0, 0.0265, 0.011, () => b.box(w + 0.004, 0.0025, 0.004)).at(0, -0.0265, 0.011, () => b.box(w + 0.004, 0.0025, 0.004));
    }, 0, -0.18 * (x / half));
    vent(-half + 0.13, 0.15);
    vent(half - 0.14, 0.16);
    vent(half * 0.42, 0.17);

    // Hood lining and the frame around the instruments
    b.use({ color: 0x0a0b0c, rough: 0.75, grain: STUFF.soft });
    b.at(driverX, y + 0.012, z - 0.046, () => b.box(0.385, 0.17, 0.016, 0.006), -0.22);
    for (const side of [1, -1]) b.at(driverX + side * 0.2, y + 0.005, z - 0.075, () => b.box(0.012, 0.16, 0.1, 0.004));
    // The tablet in the middle
    b.use({ color: 0x07080a, rough: 0.12 }).at(0.03, y + 0.03, z + 0.01, () => b.box(0.29, 0.188, 0.016, 0.007), -0.12, -0.16);
    b.use({ color: 0x8b9399, rough: 0.3, metal: 1 }).at(0.03, y + 0.03, z + 0.006, () => b.box(0.2945, 0.1925, 0.012, 0.005), -0.12, -0.16);
    // Buttons and dials under it
    b.at(0.03, y - 0.129, z - 0.002, () => {
      for (const x of [-0.105, 0.105]) {
        b.use({ color: 0xa8b0b6, rough: 0.28, metal: 1 }).at(x, 0, 0, () => b.lathe([[0.021, 0], [0.021, 0.014], [0.018, 0.018], [0, 0.018]], 24), Math.PI / 2);
        b.use({ color: 0xffffff, glow: -1.4 }).at(x, 0.013, 0.0185, () => b.box(0.0025, 0.009, 0.001));
      }
      for (let k = 0; k < 5; k++) b.use({ color: 0x17191c, rough: 0.4 }).at(-0.056 + k * 0.028, 0, 0.003, () => b.box(0.0245, 0.022, 0.012, 0.002));
      b.use({ color: 0xffffff, glow: -0.7 });
      for (let k = 0; k < 5; k++) b.at(-0.056 + k * 0.028, 0.001, 0.0095, () => b.box(0.009, 0.0022, 0.001));
    });
  }

  private buildConsole(b: Builder, deck: { y: number; z: number }, truck: boolean) {
    const { y, z } = deck;
    const floor = this.lines.body.clearance + (truck ? 0.75 : 0.1);
    b.use({ color: 0x0b0c0d, rough: 0.97, grain: STUFF.suede }).at(0, floor, z + 0.4, () => b.box(this.lines.body.width - 0.2, 0.03, 2.2));
    if (truck) return;
    const top = (u: number) => y - 0.2 - 0.075 * Math.min(1, u * 3.2) - 0.0 * u;
    b.use({ color: 0x141517, rough: 0.8, grain: STUFF.leather });
    const section = rounded([[-0.125, floor], [-0.12, 0, 0.03], [0.12, 0, 0.03], [0.125, floor]], 5);
    sheet(b, 14, section.length, (i, j) => {
      const u = i / 13;
      const [x, sy] = section[j];
      return [x, sy === floor ? floor : top(u) + sy, z - 0.03 + u * 0.95];
    });
    b.use({ color: 0x0d0e10, rough: 0.14, grain: 0 }).at(0, top(0.4) + 0.003, z + 0.36, () => b.box(0.17, 0.006, 0.36, 0.002));
    b.use({ color: 0x9da5ab, rough: 0.3, metal: 1 });
    b.at(0, top(0.4) + 0.0035, z + 0.36, () => b.box(0.178, 0.003, 0.368, 0.001));
    // Gear lever
    b.at(0, top(0.4) + 0.005, z + 0.26, () => {
      b.use({ color: 0x101113, rough: 0.9, grain: STUFF.leather }).lathe([[0.055, 0], [0.046, 0.02], [0.02, 0.05], [0.012, 0.06]], 20);
      b.use({ color: 0xa6aeb4, rough: 0.2, metal: 1 }).lathe([[0.009, 0.05], [0.009, 0.1]], 12);
      b.use({ color: 0x17181a, rough: 0.5, grain: STUFF.leather }).at(0, 0.122, 0, () => b.lathe([[0.006, -0.03], [0.021, -0.02], [0.027, 0.002], [0.023, 0.02], [0, 0.027]], 20));
    }, 0.12);
    for (const dz of [0.43, 0.5]) b.use({ color: 0x9da5ab, rough: 0.3, metal: 1 }).at(dz < 0.45 ? -0.04 : 0.04, top(0.4) + 0.006, z + dz - 0.02, () => b.lathe([[0.037, 0], [0.037, 0.004], [0.033, 0.004], [0.032, -0.03], [0, -0.03]], 24));
    b.use({ color: this.trim.leather, rough: 0.7, grain: STUFF.leather }).at(0, top(1) + 0.035, z + 0.73, () => b.box(0.19, 0.07, 0.34, 0.028));
  }

  private buildDoors(b: Builder, deck: { y: number; z: number; front: number }, seatZ: number, accent: Accent) {
    const { lines } = this;
    const from = deck.front - 0.02, to = Math.min(seatZ + 0.75, lines.body.z1 - 0.3);
    for (const side of [1, -1]) {
      const profile = (finish: Finish, points: [number, number][]) => {
        b.use(finish);
        sheet(b, 22, points.length, (i, j) => {
          const z = from + ((to - from) * i) / 21, t = lines.t(z);
          const [inset, up] = points[j];
          const rest = clamp((z - deck.z - 0.1) / 0.14, 0, 1);
          const bulge = inset > 0.1 ? 0.05 * (1 - rest) : 0;
          return [side * (lines.half(t) - inset + bulge), lines.belt(t) + up, z];
        });
      };
      profile({ color: 0x1a1b1d, rough: 0.82, grain: STUFF.leather }, rounded([[0.02, 0.012], [0.05, 0.018, 0.012], [0.085, 0.004, 0.02], [0.09, -0.07]]));
      profile(accent === 'metal' ? { color: 0x9aa2a8, rough: 0.32, metal: 0.9, grain: STUFF.brushed } : { color: 0x202225, rough: 0.2, grain: accent === 'wood' ? STUFF.wood : STUFF.carbon },
        rounded([[0.09, -0.07], [0.094, -0.074, 0.004], [0.094, -0.118, 0.004], [0.088, -0.122]]));
      profile({ color: 0xffffff, glow: -1.2 }, [[0.0885, -0.122], [0.0885, -0.1255]]);
      profile({ color: this.trim.leather, rough: 0.72, grain: STUFF.leather }, rounded([[0.088, -0.126], [0.09, -0.2, 0.02], [0.17, -0.215, 0.02], [0.17, -0.275, 0.02], [0.08, -0.31, 0.03], [0.075, -0.62]]));
      // Handle and window switches
      const z = deck.z + 0.34, t = lines.t(z), x = lines.half(t);
      b.use({ color: 0xa8b0b6, rough: 0.25, metal: 1 }).at(side * (x - 0.1), lines.belt(t) - 0.155, z - 0.1, () => b.box(0.014, 0.02, 0.1, 0.006));
      b.use({ color: 0x0a0b0c, rough: 0.3 });
      for (const k of [0, 1]) b.at(side * (x - 0.135), lines.belt(t) - 0.21, z + 0.02 + k * 0.045, () => b.box(0.026, 0.008, 0.034, 0.003));
    }
  }

  private buildRoof(b: Builder, seatZ: number) {
    const { lines } = this;
    const { shape } = lines.body;
    const [cowl, brow, crown] = shape.cabin;
    const end = Math.min(crown, 0.97, lines.t(seatZ + 1.1));
    const cloth: Finish = { color: this.trim.lining, rough: 0.95, grain: STUFF.suede };
    // Pillars beside the windscreen that run on along the edge of the roof
    for (const side of [1, -1]) {
      const path: P3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = cowl - 0.006 + ((brow - cowl + 0.012) * i) / 10;
        const x = lines.roofHalf(t) + 0.005, u = x / (lines.body.width / 2);
        path.push([side * x, lines.rail(t) * 0.45 + lines.top(t) * 0.55 - 0.02, lines.z(t) + 0.15 * u * u * 0.62 + 0.012]);
      }
      for (let i = 1; i <= 8; i++) {
        const t = brow + 0.006 + ((end - brow) * i) / 8;
        path.push([side * (lines.roofHalf(t) - 0.0), lines.rail(t) * 0.6 + lines.top(t) * 0.4 - 0.035, lines.z(t) + 0.02]);
      }
      b.use(cloth);
      tube(b, path, 0.036, 0.034, 14);
      // The pillar behind the front door
      const t = shape.doors[1];
      if (t !== undefined && t > brow + 0.03) {
        const c = Math.min(t, end);
        tube(b, [0, 0.35, 0.7, 1].map((u): P3 => [side * (lines.half(c) - 0.05 - (lines.half(c) - lines.roofHalf(c) - 0.03) * u), lines.belt(c) - 0.05 + (lines.rail(c) - lines.belt(c) + 0.03) * u, lines.z(c) + 0.03]), 0.03, 0.055, 12);
      }
    }
    b.use(cloth);
    sheet(b, 10, 15, (i, j) => {
      const u = (j / 14) * 2 - 1, t = brow - 0.012 + ((end - brow + 0.012) * i) / 9;
      return [u * lines.roofHalf(t), lines.top(t) - 0.035 - 0.05 * u * u - (i === 0 ? 0.03 : 0), lines.z(t) + (i === 0 ? 0.0 : 0.02) + 0.05 * u * u];
    });
    // Sun visors
    for (const side of [1, -1]) {
      const t = brow + 0.022;
      b.use(cloth).at(side * lines.roofHalf(t) * 0.52, lines.top(t) - 0.075, lines.z(t) + 0.05, () => b.box(lines.roofHalf(t) * 0.72, 0.016, 0.13, 0.007), -0.12);
    }
  }

  private buildWheel(material: MeshStandardMaterial, deck: { y: number; z: number }, driverX: number, accent: Accent, truck: boolean) {
    const r = truck ? 0.225 : 0.182;
    const b = new Builder();
    // The rim is flat at the bottom in fast cars
    const flat = accent === 'carbon' ? 0.8 : 1;
    const rimPoint = (a: number): [number, number] => {
      const x = Math.sin(a) * r, y = Math.cos(a) * r;
      return [x, Math.max(y, -r * flat)];
    };
    const steps = 72, sides = 14;
    b.use({ color: 0x141517, rough: 0.72, grain: STUFF.leather });
    sheet(b, steps + 1, sides + 1, (i, j) => {
      const a = (i / steps) * Math.PI * 2, c = (j / sides) * Math.PI * 2;
      const [x, y] = rimPoint(a);
      const l = Math.hypot(x, y);
      // Fatter where the hands go
      const grip = 1 + 0.12 * Math.exp(-(((Math.abs(((a / Math.PI) * 180) - 180) - 95) / 16) ** 2));
      const thick = 0.0155 * grip;
      return [x + (x / l) * Math.cos(c) * thick, y + (y / l) * Math.cos(c) * thick, Math.sin(c) * thick * 1.12];
    });
    if (accent === 'carbon') b.use({ color: this.trim.stitch, rough: 0.7 }).at(0, r, 0, () => b.box(0.014, 0.034, 0.0365, 0.004));
    // Spokes and the cushion in the middle
    const metal: Finish = accent === 'carbon' ? { color: 0x1c1e21, rough: 0.35, metal: 0.4 } : { color: 0x9ba3a9, rough: 0.3, metal: 1, grain: STUFF.brushed };
    for (const side of [1, -1]) {
      b.use({ color: 0x17181a, rough: 0.6, grain: STUFF.soft }).at(side * r * 0.62, 0.006, -0.012, () => b.box(r * 0.72, 0.05, 0.022, 0.01), 0, side * 0.12);
      b.use(metal).at(side * r * 0.62, -0.024, -0.004, () => b.box(r * 0.7, 0.009, 0.018, 0.003), 0, side * 0.12);
      // Buttons
      b.use({ color: 0x0b0c0e, rough: 0.3 }).at(side * r * 0.56, 0.008, 0.001, () => b.box(0.05, 0.028, 0.008, 0.004), 0, side * 0.12);
      b.use({ color: 0xffffff, glow: -0.8 });
      for (const k of [-1, 0, 1]) b.at(side * r * 0.56 + k * 0.014, 0.008, 0.0062, () => b.box(0.005, 0.0022, 0.001));
    }
    b.use(metal).at(0, -r * 0.55, -0.012, () => b.box(0.034, r * 0.62, 0.016, 0.005));
    b.use({ color: 0x18191b, rough: 0.66, grain: STUFF.leather }).at(0, -0.004, -0.004, () => b.lathe([[0.062, -0.03], [0.062, 0.004], [0.055, 0.016], [0.03, 0.022], [0, 0.0235]], 32), Math.PI / 2, 0, 0, 1.15, 1, 1);
    b.use({ color: 0xc3cacf, rough: 0.2, metal: 1 }).at(0, 0, 0.0195, () => b.lathe([[0.016, 0], [0.016, 0.0025], [0.0125, 0.0025]], 24), Math.PI / 2);
    b.bar([-0.007, -0.005, 0.0215], [0, 0.0075, 0.0215], 0.0012, 6).bar([0, 0.0075, 0.0215], [0.007, -0.005, 0.0215], 0.0012, 6);
    const rim = new Mesh(b.build(), material);
    this.wheel.add(rim);
    for (const side of [-1, 1]) {
      const p = new Builder();
      p.use({ color: 0x24272b, rough: 0.22, metal: 0.3 });
      p.at(side * 0.036, 0.014, 0, () => p.box(0.062, 0.078, 0.005, 0.002), 0, 0, side * -0.12);
      const paddle = new Mesh(p.build(), material);
      paddle.position.set(side * 0.07, 0.004, -0.036);
      this.wheel.add(paddle);
      this.paddles.push(paddle);
    }
    const mount = new Group();
    mount.position.set(driverX, deck.y - 0.05, deck.z + (truck ? 0.2 : 0.185));
    mount.rotation.x = truck ? -0.62 : -0.36;
    mount.add(this.wheel);
    // The column, and the stalks behind the wheel
    const c = new Builder();
    c.use({ color: 0x121315, rough: 0.7, grain: STUFF.soft }).at(0, -0.012, -0.05, () => c.lathe([[0.045, 0], [0.05, 0.05], [0.06, 0.22]], 20), -Math.PI / 2);
    for (const side of [1, -1]) c.use({ color: 0x15171a, rough: 0.5 }).bar([side * 0.04, 0.004, -0.075], [side * 0.165, 0.028, -0.06], 0.0068, 10);
    mount.add(new Mesh(c.build(), material));
    this.group.add(mount);
  }

  private buildMirrors(material: MeshStandardMaterial, brow: number, mirrors: { rear: Texture; left: Texture; right: Texture }, truck: boolean) {
    const { lines } = this;
    const { body } = lines;
    if (!truck) {
      const y = lines.top(brow) - 0.125, z = lines.z(brow) - 0.02;
      const b = new Builder();
      b.use({ color: 0x101113, rough: 0.4 }).box(0.262, 0.072, 0.026, 0.012);
      b.use({ color: 0x141517, rough: 0.6 }).bar([0, 0.02, -0.012], [0, 0.1, -0.055], 0.009, 10);
      const housing = new Mesh(b.build(), material);
      const glass = screenMesh(mirrors.rear, 0.246, 0.058, true);
      glass.position.z = 0.0136;
      const group = new Group();
      group.position.set(-0.05, y, z);
      group.rotation.set(0.06, -0.34, 0, 'YXZ');
      group.add(housing, glass);
      this.group.add(group);
    }
    // Live pictures over the glass of the door mirrors
    const t = body.shape.windows[0][0] + (truck ? 0.012 : 0.018);
    const s = truck ? 1.7 : 1;
    for (const side of [-1, 1]) {
      const glass = screenMesh(side < 0 ? mirrors.left : mirrors.right, 0.165 * s, 0.095 * s, true);
      const at = new Matrix4().makeRotationFromEuler(new Euler(0, -side * 0.16, 0));
      const place = new Vector3(0, 0.004, 0.0535).applyMatrix4(at);
      glass.position.set(side * (lines.half(t) + 0.115 * s) + place.x, lines.belt(t) + (truck ? 0.2 : 0.075) + 0.01 + place.y, lines.z(t) + place.z);
      glass.rotation.y = -side * 0.16;
      this.group.add(glass);
      this.sideMirrors.push(glass);
    }
  }

  private buildWipers() {
    const { lines, plan } = this;
    const [cowl, brow] = lines.body.shape.cabin;
    const lean = Math.atan2(lines.z(brow) - lines.z(cowl), lines.top(brow) - lines.top(cowl));
    const glass = new Group();
    glass.position.set(0, lines.top(cowl + 0.004) + 0.012, lines.z(cowl + 0.004) - 0.004);
    glass.rotation.x = lean;
    const material = new MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.6 });
    for (const x of plan.pivots) {
      const b = new Builder();
      b.use({ color: 0xffffff });
      b.bar([0, 0, -0.018], [-plan.length * 0.52, 0.012, -0.02], 0.006, 8);
      b.at(-plan.length * 0.54, 0.0, -0.01, () => b.box(plan.length * 0.92, 0.009, 0.012, 0.003));
      const wiper = new Mesh(b.build(), material);
      wiper.position.set(x, -0.02, 0);
      glass.add(wiper);
      this.wipers.push(wiper);
    }
    this.group.add(glass);
  }

  /** @param toSun direction to the sun in the car's own space */
  update(dt: number, drive: Drive, dash: Dashboard, toSun: Vector3, map: () => MapView) {
    const { player, weather, zone } = drive;
    this.uniforms.uSunIn.value.copy(toSun);
    const { speedKmh } = player;
    const follow = clamp(drive.route.getCurvature(player.view.s) * Math.min(speedKmh, 180) * 2.2, -0.14, 0.14);
    this.wheel.rotation.z = clamp(-player.view.steer * 1.5 - follow, -1.7, 1.7);
    const pulling = player.paddleAnimTimer > 0 ? player.paddleAnimDir : 0;
    this.paddles.forEach((paddle, i) => { paddle.rotation.y = pulling === (i ? 1 : -1) ? (i ? -0.24 : 0.24) : 0; });
    this.uniforms.uAmbient.value.setHex(zone.inTunnel ? 0xff7a2a : zone.zone === 'city' ? 0x9a4dff : 0x2a9dff);

    this.sweep(dt, wiperSpeed(drive.wiperMode, weather.precip));
    this.windscreen.rush.value = clamp(speedKmh / 130, 0, 1.6);

    const { blindSpot, signal } = drive;
    [blindSpot.left, blindSpot.right].forEach((there, i) => {
      const flash = signal === (i ? 1 : -1) ? 0.6 + 0.4 * Math.sin(player.elapsedSeconds * 26) : 1;
      const { uWarn } = (this.sideMirrors[i].material as unknown as { uniforms: { uWarn: { value: number } } }).uniforms;
      uWarn.value = (there ? flash : 0) * (i ? 1 : -1);
    });

    this.sinceCluster += dt;
    if (this.sinceCluster >= CLUSTER_SECONDS || dt === 0) {
      this.sinceCluster = 0;
      this.cluster.draw(dash);
    }
    this.sinceMap += dt;
    if (this.sinceMap >= MAP_SECONDS || dt === 0) {
      this.sinceMap = 0;
      this.map.draw(dash, map(), weather.isNight || weather.headlightStrength > 0.68 || zone.inTunnel);
    }
  }

  private sweep(dt: number, speed: readonly [number, number] | null) {
    const { wipe } = this.windscreen;
    if (speed) {
      const [sweep, rest] = speed;
      if (!this.wiping) this.wipeTime = 0;
      this.wiping = true;
      this.wipeTime += dt;
      const cycle = sweep + rest, now = this.wipeTime % cycle;
      const u = Math.min(1, now / sweep);
      this.wiperAngle = (u < 0.5 ? u * 2 : 2 - u * 2) * this.plan.swing;
      wipe.value.set(now, sweep, cycle, this.wipeTime > sweep ? 1 : 0);
    } else {
      this.wiping = false;
      this.wiperAngle *= 1 - damp(5, dt);
      wipe.value.w = 0;
    }
    for (const wiper of this.wipers) wiper.rotation.z = -this.wiperAngle - 0.03;
  }

  setWeather(weather: Weather) {
    this.windscreen.setWeather(weather.precip);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      child.geometry.dispose();
      child.material.dispose();
    });
    this.cluster.texture.dispose();
    this.map.texture.dispose();
  }
}

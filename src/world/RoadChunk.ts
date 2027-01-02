import { narrow, wide } from '../core/lanes';
import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type Material } from 'three';
import { hash01, smoothstep } from '../core/math';
import { Builder, type Point2 } from '../render/Builder';
import { ORDER } from '../render/shared';
import { LAMP_SPACING, MEDIAN_D, OPPOSING_INNER, OPPOSING_OUTER, type Row, type Strand } from './RoadNetwork';
import type { Frame } from './RoadPath';
import { ISLAND_D } from '../sim/busStops';
import type { Tunnel } from '../sim/route';
import { layered, thinGeometry } from './detail';
import { biomeAt } from './Land';
import { groundTint } from './Terrain';

export const CHUNK_LENGTH = 144;
const STEP = 2;
export const LAMP_HEIGHT = 10.5;
export const TUNNEL_HEIGHT = 6.4;

export interface Lamp {
  x: number;
  y: number;
  z: number;
  power: number;
}

export interface ChunkMaterials {
  road: Material;
  ground: Material;
  prop: Material;
}

/** Up to here the real road runs through one town after another and is lit all the way. */
const CITY_LIGHTS_END = 86000;
/** The motorway is only lit where it begins, and at its exits. */
const LINK_LIGHTS_END = 25500;

const CONCRETE = { color: 0x9b978e, rough: 0.9, grain: 1 };
const STEEL = { color: 0xa9afb4, rough: 0.42, metal: 0.85 };
const KERB_STONE = { color: 0xb4b0a6, rough: 0.85, grain: 1 };
const DARK_STEEL = { color: 0x3a4046, rough: 0.5, metal: 0.7 };

/** Which street lamps exist: towns, ramps and interchanges are lit, open highway only in places. */
export function lampPower(strand: Strand, slot: number): number {
  const s = slot * LAMP_SPACING;
  const { route } = strand;
  if (route.getHighwayTunnelAt(s) || route.getHighwayTunnelAt(s + 14) || route.getHighwayTunnelAt(s - 14)) return 0;
  if (route.getZoneInfo(s).zone !== 'highway') return 1;
  if (route.map) {
    // There is no room for one below a bridge
    if (route.map.meta.over.some(([at, turn, wide]) => Math.abs(at - s) < wide / 2 / Math.cos(turn) + 1.5)) return 0;
    const { raw, s: at } = route.map.where(s);
    if (route.map.turnings.some(({ from, to }) => s > from - 480 && s < to + 480)) return 1;
    if (route.gateNear(s, 420)) return 1;
    if (raw.motorway) return at < LINK_LIGHTS_END || raw.places.some((place) => Math.abs(place.s - at) < 1100) ? 1 : 0;
    return at < CITY_LIGHTS_END || hash01(Math.floor(at / 960) * 3.7 + 1.3) < 0.6 ? 1 : 0;
  }
  if (route.isNearInterchange(s, 520, 420)) return 1;
  return hash01(Math.floor(s / 960) * 3.7 + 1.3) < 0.5 ? 1 : 0;
}

/** 0 in the open, 1 well inside a tunnel. */
function depthInTunnel(strand: Strand, s: number) {
  const tunnel = strand.route.getHighwayTunnelAt(s);
  return tunnel ? smoothstep(0, 16, s - tunnel.startS) * smoothstep(0, 16, tunnel.endS - s) + 0.001 : 0;
}

/** Positions along a stretch of one road, relative to the stretch's own origin. */
export class Stretch {
  readonly rows: Row[] = [];
  readonly frames: Frame[] = [];
  readonly origin = new Vector3();
  private readonly cos: number[] = [];
  private readonly sin: number[] = [];
  private readonly tilt: number[] = [];

  constructor(readonly strand: Strand, readonly from: number, readonly to: number) {
    const count = Math.max(1, Math.ceil((to - from) / STEP));
    for (let i = 0; i <= count; i++) {
      const s = i === count ? to : from + i * STEP;
      const frame = strand.path.frame(s);
      this.rows.push(strand.row(s));
      this.frames.push(frame);
      this.cos.push(Math.cos(frame.heading));
      this.sin.push(Math.sin(frame.heading));
      this.tilt.push(Math.tan(frame.bank));
    }
    const { x, z } = this.frames[0];
    this.origin.set(x, 0, z);
  }

  at(i: number, plan: number, up: number): [number, number, number] {
    const d = wide(plan);
    const f = this.frames[i];
    return [f.x - this.origin.x + this.cos[i] * d, f.y - this.tilt[i] * d + up, f.z - this.origin.z + this.sin[i] * d];
  }

  /** Like `at`, for any distance in between. */
  place(s: number, d: number, up: number): [number, number, number] {
    const p = this.strand.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - this.origin.x, p.y, p.z - this.origin.z];
  }

  heading(s: number) {
    return this.strand.route.getHeading(s);
  }

  /** Calls `run` with the first and last row of every unbroken part where `test` holds. */
  runs(test: (row: Row) => boolean, run: (first: number, last: number) => void) {
    let start = -1;
    for (let i = 0; i <= this.rows.length; i++) {
      const on = i < this.rows.length && test(this.rows[i]);
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        if (i - 1 > start) run(start, i - 1);
        start = -1;
      }
    }
  }
}

/** Collects the road's surface: position, lines and lamplight for every cross-section. */
class Surface {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly along: number[] = [];
  private readonly road: number[] = [];
  private readonly lines: number[] = [];
  private readonly index: number[] = [];

  strip(stretch: Stretch, first: number, last: number, columns: number, kind: number, edge: (row: Row, t: number) => number, gain: number[]) {
    const { rows, frames } = stretch;
    const base = this.position.length / 3;
    const chunkStart = Math.floor(rows[0].s / CHUNK_LENGTH) * CHUNK_LENGTH;
    for (let i = first; i <= last; i++) {
      const row = rows[i];
      const f = frames[i];
      const sin = Math.sin(f.heading), cos = Math.cos(f.heading), tilt = Math.tan(f.bank);
      const ax = sin, ay = f.slope, az = -cos;
      const length = Math.hypot(tilt * cos, 1, tilt * sin);
      for (let c = 0; c <= columns; c++) {
        const d = edge(row, c / columns);
        this.position.push(...stretch.at(i, d, 0));
        this.normal.push((tilt * cos - sin * f.slope) / length, 1 / length, (tilt * sin + cos * f.slope) / length);
        this.along.push(ax, ay, az);
        this.road.push(row.s - chunkStart, wide(d), gain[i], row.urban);
        this.lines.push(wide(row.lineLeft), wide(row.lineRight), row.extraLane, kind);
        if (i > first && c > 0) {
          const v = base + (i - first) * (columns + 1) + c;
          const below = v - columns - 1;
          this.index.push(below - 1, below, v, below - 1, v, v - 1);
        }
      }
    }

  }

  /** A plain patch, for side streets. Corners counter-clockwise from above. */
  patch(corners: [number, number, number][], along: [number, number, number], width: number, length: number) {
    const base = this.position.length / 3;
    const at: Point2[] = [[-width / 2, 0], [width / 2, 0], [width / 2, length], [-width / 2, length]];
    corners.forEach((corner, i) => {
      this.position.push(...corner);
      this.normal.push(0, 1, 0);
      this.along.push(...along);
      this.road.push(at[i][1], at[i][0] + 40, 0, 0);
      this.lines.push(60, 60, 0, 0);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build() {
    const geometry = new BufferGeometry();
    const add = (name: string, data: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    add('position', this.position, 3);
    add('normal', this.normal, 3);
    add('aAlong', this.along, 3);
    add('aRoad', this.road, 4);
    add('aLines', this.lines, 4);
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const smooth = (from: number, to: number, count: number, make: (t: number) => Point2): Point2[] =>
  Array.from({ length: count + 1 }, (_, i) => make(from + ((to - from) * i) / count));

/** The bore of a tunnel, from the foot of its right wall over the top to its left one. */
function boreOutline(left: number, right: number): Point2[] {
  const middle = (left + right) / 2;
  const half = (right - left) / 2;
  const wall = 3.4;
  return [[right, 0], ...smooth(0, Math.PI, 14, (t): Point2 => [middle + Math.cos(t) * half, wall + Math.sin(t) * (TUNNEL_HEIGHT + 0.7 - wall)]), [left, 0]];
}

const BORES: Point2[] = [[MEDIAN_D + 0.25, 10.75], [OPPOSING_OUTER - 0.2, OPPOSING_INNER + 0.1]];

export class RoadChunk {
  readonly group = new Group();
  readonly lamps: Lamp[] = [];
  readonly stretch: Stretch;

  constructor(readonly strand: Strand, readonly from: number, readonly to: number, materials: ChunkMaterials) {
    const stretch = this.stretch = new Stretch(strand, from, to);
    const { rows } = stretch;
    this.group.position.copy(stretch.origin);

    const gain = rows.map(({ s }) => {
      const before = Math.floor(s / LAMP_SPACING);
      const t = s / LAMP_SPACING - before;
      const a = lampPower(strand, before);
      const b = lampPower(strand, before + 1);
      const deep = depthInTunnel(strand, s);
      return deep > 0 ? -deep : a + (b - a) * smoothstep(0.3, 0.7, t);
    });
    const surface = new Surface();
    const last = rows.length - 1;
    surface.strip(stretch, 0, last, 8, 0, (row, t) => row.left + (row.right - row.left) * t, gain);
    stretch.runs((row) => row.opposing, (a, b) => {
      surface.strip(stretch, a, b, 6, 1, (_, t) => OPPOSING_OUTER + (OPPOSING_INNER - OPPOSING_OUTER) * t, gain);
    });

    const props = new Builder(), small = new Builder();
    this.barriers(props, small);
    this.rails(props, small);
    this.islands(props, small);
    this.lampPosts(props);
    this.kerbs(props, surface);
    const verge = this.verges();
    for (const tunnel of strand.route.getNearbyHighwayTunnel((from + to) / 2, CHUNK_LENGTH, CHUNK_LENGTH)) this.tunnel(props, verge, tunnel);

    this.add(new Mesh(surface.build(), materials.road), false, ORDER.road);
    if (verge.position.length) this.add(new Mesh(verge.build(), materials.ground), false, ORDER.ground);
    if (props.vertexCount) {
      const { geometry, ends } = layered([props, small]), mesh = new Mesh(geometry, materials.prop);
      thinGeometry(mesh, ends);
      this.add(mesh, true, ORDER.prop);
    }
  }

  private add(mesh: Mesh, casts: boolean, order: number) {
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    this.group.add(mesh);
  }

  /** A profile drawn along some rows. The road never bends so fast that every row would be needed. */
  private along(b: Builder, outline: readonly Point2[], first: number, last: number, place: (row: number, x: number, y: number) => readonly number[]) {
    const rows: number[] = [];
    for (let i = first; i < last; i += 3) rows.push(i);
    rows.push(last);
    b.sweep(outline, rows.length, (i, x, y) => place(rows[i], x, y));
  }

  private barriers(b: Builder, small: Builder) {
    const { stretch } = this;
    const shape: Point2[] = [[-0.33, -0.05], [-0.29, 0.09], [-0.12, 0.34], [-0.08, 0.84], [0.08, 0.84], [0.12, 0.34], [0.29, 0.09], [0.33, -0.05]];
    stretch.runs((row) => row.opposing && !row.tunnel, (first, last) => {
      this.along(b.use(CONCRETE), shape, first, last, (i, x, y) => stretch.at(i, MEDIAN_D + x, y));
      for (let i = first; i <= last; i += 6) {
        for (const side of [-1, 1]) {
          small.use({ color: side > 0 ? 0xffb347 : 0xffffff, rough: 0.3, glow: -0.9 });
          const [x, y, z] = stretch.at(i, MEDIAN_D + side * 0.1, 0.7);
          small.at(x, y, z, (n) => n.box(0.04, 0.07, 0.1), 0, -stretch.frames[i].heading);
        }
      }
    });
  }

  private rails(b: Builder, small: Builder) {
    const { stretch } = this;
    // The two waves of a steel beam, seen from the end
    const beam: Point2[] = [[0.05, 0.46], [0, 0.49], [0, 0.545], [0.06, 0.585], [0.06, 0.645], [0, 0.685], [0, 0.74], [0.05, 0.77], [0.075, 0.77], [0.075, 0.46]];
    const run = (first: number, last: number, d: (row: Row) => number, side: 1 | -1) => {
      const outline = side > 0 ? beam : beam.map(([x, y]): Point2 => [-x, y]).reverse();
      this.along(b.use(STEEL), outline, first, last, (i, x, y) => stretch.at(i, d(stretch.rows[i]) + x, y));
      for (let i = first; i <= last; i += 2) {
        const turn = -stretch.frames[i].heading;
        const [x, y, z] = stretch.at(i, d(stretch.rows[i]) + side * 0.15, 0.3);
        small.use(DARK_STEEL).at(x, y, z, (n) => n.box(0.1, 0.95, 0.12), 0, turn);
        if (i % 6 === 0) {
          const [px, py, pz] = stretch.at(i, d(stretch.rows[i]) - side * 0.02, 0.615);
          small.use({ color: side > 0 ? 0xffffff : 0xffb347, rough: 0.3, glow: -1.1 }).at(px, py, pz, (n) => n.box(0.03, 0.07, 0.09), 0, turn);
        }
      }
    };
    stretch.runs((row) => row.railRight && !row.tunnel && !row.openRight && !row.platform, (a, z) => run(a, z, (row) => row.right - 0.5, 1));
    stretch.runs((row) => row.railLeft && !row.tunnel, (a, z) => run(a, z, (row) => row.left + 0.45, -1));
    stretch.runs((row) => row.opposing && row.urban < 0.5 && !row.tunnel && !row.openLeft, (a, z) => run(a, z, () => OPPOSING_OUTER + 0.4, -1));
    stretch.runs((row) => row.island > 0.45, (a, z) => run(a, z, () => narrow(ISLAND_D), 1));
    // Where streets join, a row of bendy posts keeps cars apart
    stretch.rows.forEach((row, i) => {
      if (i % 3) return;
      for (const [open, d] of [[row.openRight, row.right - 0.5], [row.openLeft, OPPOSING_OUTER + 0.4]]) {
        if (!open || i === stretch.rows.length - 1) continue;
        const [x, y, z] = stretch.at(i, d, 0);
        small.at(x, y, z, () => {
          small.use({ color: 0x1c1d1e, rough: 0.9 }).lathe([[0.13, 0], [0.12, 0.05], [0.05, 0.06]], 8);
          small.use({ color: 0xc9420f, rough: 0.6 }).lathe([[0.045, 0.05], [0.045, 0.8], [0, 0.82]], 8);
          small.use({ color: 0xf4f4f0, rough: 0.4, glow: -0.5 }).lathe([[0.047, 0.5], [0.047, 0.62]], 8).lathe([[0.047, 0.68], [0.047, 0.76]], 8);
        });
      }
    });
  }

  /** The narrow islands between the road and the side roads of bus stops. */
  private islands(b: Builder, small: Builder) {
    const { stretch } = this;
    const { rows } = stretch;
    const top: Point2[] = [[-1, -0.05], [-0.97, 0.13], [-0.86, 0.17], [0.86, 0.17], [0.97, 0.13], [1, -0.05]];
    stretch.runs((row) => row.island > 0, (first, last) => {
      b.use(KERB_STONE).sweep(top, last - first + 1, (i, x, y) => stretch.at(first + i, narrow(ISLAND_D + x * rows[first + i].island), rows[first + i].island > 0.05 ? y : y * 0.2));
      for (const i of [first, last]) {
        if (i === 0 || i === rows.length - 1) continue;
        // A lit post at either end says on which side to drive past
        const [x, y, z] = stretch.at(i, narrow(ISLAND_D), 0);
        small.at(x, y, z, () => {
          small.use({ color: 0x17181a, rough: 0.8 }).lathe([[0.2, 0], [0.2, 0.2], [0.17, 0.24], [0, 0.24]], 10);
          small.use({ color: 0xf0a800, rough: 0.45, glow: -1.4 }).lathe([[0.15, 0.24], [0.15, 1.05], [0, 1.1]], 10);
          small.use({ color: 0xf4f4f0, rough: 0.4, glow: -1 }).lathe([[0.155, 0.56], [0.155, 0.76]], 10);
        });
      }
    });
  }

  private lampPosts(b: Builder) {
    const { stretch, strand } = this;
    const lamp = (s: number, base: number, heads: number[], height: number) => {
      const power = lampPower(strand, Math.round(s / LAMP_SPACING));
      const turn = -stretch.heading(s);
      const [x, y, z] = stretch.place(s, base, base === MEDIAN_D ? 0.8 : 0);
      const top = height - (base === MEDIAN_D ? 0.8 : 0);
      b.at(x, y, z, () => {
        b.use(DARK_STEEL).post(0.15, 0.12, 0.7, 8).post(0.11, 0.065, top, 8);
        for (const head of heads) {
          const reach = head - base;
          const side = Math.sign(reach);
          b.use(DARK_STEEL);
          b.bar([0, top - 0.6, 0], [reach * 0.45, top - 0.06, 0], 0.045, 6);
          b.bar([reach * 0.45, top - 0.06, 0], [reach - side * 0.3, top + 0.06, 0], 0.04, 6);
          b.at(reach, top + 0.06, 0, () => {
            b.box(0.95, 0.1, 0.34, 0.03);
            b.use({ color: 0xffc98a, rough: 0.4, glow: power ? -16 : 0 }).at(0, -0.055, 0, () => b.box(0.7, 0.02, 0.24));
          });
        }
      }, 0, turn);
      if (!power) return;
      for (const head of heads) {
        const [lx, ly, lz] = stretch.place(s, head, height);
        this.lamps.push({ x: lx + stretch.origin.x, y: ly, z: lz + stretch.origin.z, power });
      }
    };
    for (let k = Math.ceil(this.from / LAMP_SPACING); k * LAMP_SPACING < this.to; k++) {
      const s = k * LAMP_SPACING;
      const row = strand.row(s);
      if (row.tunnel || strand.route.getHighwayTunnelAt(s + 14) || strand.route.getHighwayTunnelAt(s - 14)) continue;
      // At a toll plaza the lamps are below its roof
      if (strand.route.gateNear(s, 30)) continue;
      if (row.opposing) {
        if (lampPower(strand, k) > 0 || row.urban > 0) lamp(s, MEDIAN_D, [MEDIAN_D + 3.4, MEDIAN_D - 3.4], LAMP_HEIGHT);
      } else if (k % 1 === 0) lamp(s, row.right + 0.9, [row.right - 1.6], LAMP_HEIGHT);
      if (row.urban > 0.5) {
        const half = s + LAMP_SPACING / 2;
        if (half < this.to && !strand.route.getHighwayTunnelAt(half)) {
          lamp(half, row.right + 1.1, [row.right - 1.1], 8.2);
          lamp(half, OPPOSING_OUTER - 1.1, [OPPOSING_OUTER + 1.1], 8.2);
        }
      }
    }
  }

  /** Pavements, and the side streets between blocks of buildings. */
  private kerbs(b: Builder, surface: Surface) {
    const { stretch, strand } = this;
    const crossing = Math.floor(this.from / CHUNK_LENGTH) * CHUNK_LENGTH + CHUNK_LENGTH / 2;
    const row = strand.row(crossing);
    const crosses = row.urban > 0.9 && !row.tunnel && crossing > this.from && crossing < this.to;
    const HALF = 6;
    const isOpen = ({ s, urban, tunnel }: Row) => urban > 0.02 && !tunnel && !(crosses && Math.abs(s - crossing) < HALF + 0.5);
    const pavement: Point2[] = [[0, 0], [0.02, 0.15], [0.3, 0.17], [5.8, 0.2], [5.9, -1.4]];
    const flipped = pavement.map(([x, y]): Point2 => [-x, y]).reverse();
    stretch.runs(isOpen, (first, last) => {
      b.use({ color: 0xa8a49b, rough: 0.92, grain: 1 });
      b.sweep(pavement, last - first + 1, (i, x, y) => stretch.at(first + i, stretch.rows[first + i].right + x, y));
      b.sweep(flipped, last - first + 1, (i, x, y) => stretch.at(first + i, OPPOSING_OUTER + x, y));
    });
    if (!crosses) return;
    const heading = stretch.heading(crossing);
    for (const [near, far] of [[row.right - 0.1, 150], [OPPOSING_OUTER + 0.1, -170]]) {
      const corners = [[crossing - HALF, near], [crossing - HALF, far], [crossing + HALF, far], [crossing + HALF, near]]
        .map(([s, d]) => {
          const [x, y, z] = stretch.place(crossing, d, 0.02);
          return [x + Math.sin(heading) * (s - crossing), y, z - Math.cos(heading) * (s - crossing)] as [number, number, number];
        });
      if (near < 0) corners.reverse();
      const side = Math.sign(far);
      surface.patch(corners, [Math.cos(heading) * side, 0, Math.sin(heading) * side], HALF * 2, Math.abs(far - near));
    }
    b.use({ color: 0xc9c9c4, rough: 0.7, grain: 0.6 });
    for (const offset of [-HALF - 2.6, HALF + 2.6]) {
      for (let d = OPPOSING_OUTER + 0.9; d < row.right - 0.6; d += 1.1) {
        if (Math.abs(d - MEDIAN_D) < 0.9) continue;
        const [x, y, z] = stretch.place(crossing + offset, d, 0.012);
        b.at(x, y, z, () => b.box(0.55, 0.02, 2.6), 0, -heading);
      }
    }
  }

  /** The strips of ground right beside the road, falling away to meet the open land. */
  private verges() {
    const { stretch } = this;
    const ground = new GroundStrip();
    const outside = (row: Row) => !row.tunnel && !row.bridge && row.urban < 0.98;
    const shape = [[-0.05, 0.01], [0.9, -0.05], [3, -0.32], [9, -2.4]];
    stretch.runs((row) => outside(row) && row.vergeRight, (a, z) => ground.strip(stretch, a, z, shape, (row) => row.right, 1));
    stretch.runs((row) => outside(row) && row.opposing, (a, z) => ground.strip(stretch, a, z, shape, () => OPPOSING_OUTER, -1));
    stretch.runs((row) => outside(row) && row.railLeft, (a, z) => ground.strip(stretch, a, z, shape, (row) => row.left, -1));
    return ground;
  }

  private tunnel(b: Builder, verge: GroundStrip, tunnel: Tunnel) {
    const { stretch, strand } = this;
    stretch.runs((row) => row.tunnel?.slot === tunnel.slot, (first, last) => {
      const count = last - first + 1;
      for (const [left, right] of BORES) {
        const outline = boreOutline(left, right);
        b.use({ color: 0x8d8b86, rough: 0.8, grain: 3 });
        b.sweep(outline, count, (i, x, y) => stretch.at(first + i, x, y));
        // Pale tiles up to head height, with a stripe
        for (const [d, side] of [[right - 0.03, 1], [left + 0.03, -1]]) {
          const tiles: Point2[] = side > 0 ? [[0, 0.9], [0, 3.1]] : [[0, 3.1], [0, 0.9]];
          b.use({ color: 0xd9dcd8, rough: 0.28, grain: 2 }).sweep(tiles, count, (i, x, y) => stretch.at(first + i, d + x, y));
          const stripe: Point2[] = side > 0 ? [[0, 3.1], [0, 3.22]] : [[0, 3.22], [0, 3.1]];
          b.use({ color: 0xe08a2b, rough: 0.4, grain: 2 }).sweep(stripe, count, (i, x, y) => stretch.at(first + i, d - side * 0.004 + x, y));
          const foot: Point2[] = side > 0 ? [[-0.75, 0], [-0.75, 0.22], [0, 0.22]] : [[0, 0.22], [0.75, 0.22], [0.75, 0]];
          b.use({ ...CONCRETE, grain: 3 }).sweep(foot, count, (i, x, y) => stretch.at(first + i, d + x, y));
        }
        for (let i = first; i < last; i += 3) {
          for (const across of [0.3, 0.7]) {
            const d = left + (right - left) * across;
            const [x, y, z] = stretch.at(i, d, TUNNEL_HEIGHT - 0.35);
            b.at(x, y, z, () => {
              b.use(DARK_STEEL).box(0.42, 0.14, 3.1, 0.03);
              b.use({ color: 0xffdfae, rough: 0.5, glow: 7 }).at(0, -0.075, 0, () => b.box(0.3, 0.02, 2.9));
            }, 0, -stretch.frames[i].heading);
          }
        }
        const step = 12;
        for (let s = Math.ceil(stretch.rows[first].s / step) * step; s < stretch.rows[last].s; s += step) {
          const p = strand.point(s, (left + right) / 2, TUNNEL_HEIGHT - 0.5, { x: 0, y: 0, z: 0 });
          this.lamps.push({ ...p, power: 0.75 });
        }
      }
      if (!tunnel.urban) {
        const cover = Array.from({ length: 19 }, (_, i) => {
          const d = -40 + i * 3.6;
          const edge = Math.min(d + 40, 24.8 - d);
          return [d, 12.6 + Math.sin(d * 0.4) * 0.5 - (edge < 3 ? 3 : 0)];
        });
        verge.strip(stretch, first, last, cover, () => 0, 1);
      } else {
        b.use({ color: 0x8f8c86, rough: 0.85, grain: 1 });
        b.sweep([[OPPOSING_OUTER - 1, 0], [OPPOSING_OUTER - 1, 8.4], [12, 8.4], [12, 0]], count, (i, x, y) => stretch.at(first + i, x, y));
      }
    });
    for (const [s, facing] of [[tunnel.startS, -1], [tunnel.endS, 1]]) {
      if (s < this.from || s >= this.to) continue;
      this.portal(b, s, facing, tunnel.urban);
    }
  }

  /** The wall around a tunnel's mouth. */
  private portal(b: Builder, s: number, facing: number, urban: boolean) {
    const { stretch } = this;
    const from = urban ? OPPOSING_OUTER - 1.4 : -44;
    const to = urban ? 12.4 : 28.5;
    const roof = (d: number) => (urban ? 9 : 14.2 - Math.max(0, d - 14) * 0.62 - Math.max(0, -29 - d) * 0.6);
    const mouth = (d: number) => {
      for (const [left, right] of BORES) {
        if (d <= left || d >= right) continue;
        const u = (d - (left + right) / 2) / ((right - left) / 2);
        return 3.4 + Math.sqrt(Math.max(0, 1 - u * u)) * (TUNNEL_HEIGHT + 0.7 - 3.4);
      }
      return -1;
    };
    const cuts = new Set<number>([from, to]);
    for (let d = Math.ceil(from); d < to; d += 0.75) cuts.add(d);
    for (const [left, right] of BORES) for (const e of [left, left + 1e-3, left + 0.12, left + 0.4, right - 0.4, right - 0.12, right - 1e-3, right]) cuts.add(e);
    const list = [...cuts].sort((p, q) => p - q);
    const front = facing * 0.7;
    b.use({ color: 0xb3aca0, rough: 0.9, grain: 1 });
    for (let i = 0; i < list.length - 1; i++) {
      const [d0, d1] = [list[i], list[i + 1]];
      const p = stretch.place(s + front, d0, mouth(d0 + 1e-4)), q = stretch.place(s + front, d1, mouth(d1 - 1e-4));
      const r = stretch.place(s + front, d1, roof(d1)), t = stretch.place(s + front, d0, roof(d0));
      if (facing < 0) b.face(p, q, r, t);
      else b.face(q, p, t, r);
      // The thickness of the wall inside the mouth
      const inner = stretch.place(s, d0, mouth(d0 + 1e-4)), inner1 = stretch.place(s, d1, mouth(d1 - 1e-4));
      if (mouth((d0 + d1) / 2) > 0) {
        if (facing < 0) b.face(q, p, inner, inner1);
        else b.face(p, q, inner1, inner);
      }
    }
    b.use({ color: 0xcfc8ba, rough: 0.85, grain: 1 });
    const count = 40;
    const cap: Point2[] = facing < 0
      ? [[-0.35, -0.25], [-0.35, 0.35], [1, 0.35], [1, -0.25], [-0.35, -0.25]]
      : [[-1, -0.25], [-1, 0.35], [0.35, 0.35], [0.35, -0.25], [-1, -0.25]];
    b.sweep(cap, count, (i, x, y) => {
      const d = to - ((to - from) * i) / (count - 1);
      return stretch.place(s + front + x, d, roof(d) + y);
    });
  }

  dispose() {
    this.group.removeFromParent();
    for (const child of this.group.children) if (child instanceof Mesh) child.geometry.dispose();
  }
}

const GRAVEL = [0.2, 0.18, 0.15], CITY_GRAVEL = [0.12, 0.112, 0.1];

/** Ground whose shape follows the road. Drawn like the open land it runs into. */
class GroundStrip {
  readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly ground: number[] = [];
  private readonly index: number[] = [];

  /** @param shape points as [metres outwards, height], from the road outwards */
  strip(stretch: Stretch, first: number, last: number, shape: number[][], edge: (row: Row) => number, side: 1 | -1) {
    const base = this.position.length / 3;
    const width = shape.length;
    const { map } = stretch.strand.route;
    for (let i = first; i <= last; i++) {
      const row = stretch.rows[i];
      const f = stretch.frames[i];
      const right = [Math.cos(f.heading), Math.sin(f.heading)];
      for (let c = 0; c < width; c++) {
        const [out, up] = shape[c];
        const spot = stretch.at(i, edge(row) + out * side, up);
        this.position.push(...spot);
        const before = shape[Math.max(0, c - 1)];
        const after = shape[Math.min(width - 1, c + 1)];
        const slope = ((after[1] - before[1]) / (after[0] - before[0])) * side;
        const length = Math.hypot(slope, 1);
        this.normal.push((-slope * right[0]) / length, 1 / length, (-slope * right[1]) / length);
        const gravel = out < 0 ? 0 : Math.max(0, 1 - out / (map ? 0.8 : 1.6));
        const colour = groundTint(spot[0] + stretch.origin.x, spot[2] + stretch.origin.z, biomeAt(row.s, biome, !!map), out, !!map);
        for (let k = 0; k < 3; k++) this.color.push(colour[k] + ((map ? CITY_GRAVEL : GRAVEL)[k] - colour[k]) * gravel);
        this.ground.push(-0.4 * gravel, 0, map ? -0.25 : 0, 0);
        if (i > first && c > 0) {
          const v = base + (i - first) * width + c;
          const b = v - width;
          if (side > 0) this.index.push(b - 1, b, v, b - 1, v, v - 1);
          else this.index.push(b - 1, v, b, b - 1, v - 1, v);
        }
      }
    }
  }

  build() {
    const geometry = new BufferGeometry();
    const add = (name: string, data: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    add('position', this.position, 3);
    add('normal', this.normal, 3);
    add('color', this.color, 3);
    add('aGround', this.ground, 4);
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const biome: [number, number, number, number] = [0, 0, 0, 0];

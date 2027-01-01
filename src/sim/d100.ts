import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { clamp, lerp } from '../core/math';

/** A stretch of the road, in metres along it. */
export type Span = [number, number];

/** A bridge over the road: where, how far it is turned from square, and how wide it is. */
export type Overpass = [s: number, turn: number, width: number];

interface Meta {
  s0: number;
  knot: number;
  n: number;
  start: [number, number, number, number];
  y0: number;
  cell: number;
  tile: number;
  tiles: [number, number][];
  /** Cell size, first column, first row, columns, rows. */
  far: [number, number, number, number, number];
  k0: number;
  chunks: number;
  buildings: number;
  bridges: Span[];
  tunnels: Span[];
  speeds: [number, number][];
  over: Overpass[];
  /** Where the D-100 crosses the sea. The motorway does not. */
  bosphorus: Span | null;
  places: [string, number][];
}

export const BuildingKind = { HOME: 0, SHOP: 1, WORKS: 2, MOSQUE: 3, PUBLIC: 4 } as const;
export type BuildingKind = (typeof BuildingKind)[keyof typeof BuildingKind];

export interface Building {
  x: number;
  z: number;
  /** Turn about the vertical, for `rotation.y`. */
  turn: number;
  /** Size along its own x and z, and height. */
  w: number;
  d: number;
  h: number;
  kind: BuildingKind;
}

/** A piece of a real street near the D-100. */
export interface Street {
  width: number;
  /** A main street, or a ramp, rather than one between houses. */
  main: boolean;
  bridge: boolean;
  /** Its middle: x and z in turn. */
  points: Float64Array;
}

/** Where a street or ramp joins the D-100. */
interface Mouth {
  s: number;
  /** 1 on our side, -1 on the other. */
  side: 1 | -1;
  /** Which way along the road the street points where it ends. */
  way: 1 | -1;
  width: number;
}

/** Metres between the edge of the road and the streets that run along it. */
export const FRONTAGE = 2.1;
/** How far an opening reaches back beside the street, and on past its end while it narrows. */
const MOUTH_BACK = 20;
const MOUTH_TAPER = 46;

/** Real streets, packed by the same stretches as the buildings. */
interface Streets {
  firsts: Uint32Array;
  width: Uint8Array;
  kind: Uint8Array;
  /** Where each street's points begin in the lists of steps. */
  steps: Uint32Array;
  x: Int16Array;
  z: Int16Array;
  dx: Int8Array;
  dz: Int8Array;
  mouths: Mouth[];
}

export interface Place {
  name: string;
  s: number;
}

/** A real road that leaves another one. */
export interface Branch {
  map: D100Map;
  /** Where the two part. Up to here both are the same line. */
  s: number;
}

/** How long the ramp between the two is: this far there is no road for the other direction beside it. */
export const LINK_RAMP = 300;
/** How far along the D-100 the branch is close to it, and what it takes up to both sides of its middle there. */
const BESIDE_BRANCH = 2600;
const BRANCH_LEFT = -30.5, BRANCH_RIGHT = 14.5;

/** Length of the stretches that buildings are sorted by. */
export const BLOCK_LENGTH = 144;
/** Metres of the real sea level in the game's world. */
export const SEA_Y = -13;
const TOWER_HEIGHT = 62;

const heading = { x: 0, z: 0, y: 0, dx: 0, dz: 0, dy: 0, ddx: 0, ddz: 0 };

/**
 * A real road: its line, height, bridges and tunnels, the land and sea around it, and the buildings beside it. Made from open map
 * data by `tools/d100`. One is the D-100 through Istanbul, from Tuzla to Silivri. The other leaves it after Güzelyalı, goes by way of
 * Kurtköy onto the Kuzey Marmara motorway (O-7) and ends with that at Akyazı; it counts its metres on from where it left.
 */
export class D100Map {
  readonly meta: Meta;
  readonly places: Place[];
  /** Where a drive may start and must end. */
  readonly startS: number;
  readonly endS: number;
  /** Whether this is the one to the motorway. */
  readonly motorway: boolean;
  /** Where it left the D-100; nowhere, for the D-100 itself. */
  readonly forkS: number;
  /** The road that leaves this one, if that was loaded. */
  branch: Branch | null = null;
  private readonly xs: Float64Array;
  private readonly zs: Float64Array;
  private readonly ys: Float64Array;
  private readonly turns: Float64Array;
  private readonly tiles = new Map<number, number>();
  private readonly heights: Int16Array;
  private readonly covers: Uint8Array;
  private readonly farHeights: Int16Array;
  private readonly farCovers: Uint8Array;
  private readonly firsts: Uint32Array;
  private readonly boxes: { x: Int16Array; z: Int16Array; turn: Uint8Array; w: Uint8Array; d: Uint8Array; h: Uint8Array; kind: Uint8Array };
  private readonly blocks = new Map<number, Building[]>();

  private readonly streets: Streets | null;
  private readonly streetBlocks = new Map<number, Street[]>();

  constructor(packed: Uint8Array, packedStreets?: Uint8Array) {
    this.streets = packedStreets ? unpackStreets(packedStreets) : null;
    const bytes = unzlibSync(packed);
    const metaLength = bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24);
    const meta = this.meta = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + metaLength))) as Meta;
    let at = 4 + metaLength;
    const take8 = (count: number) => bytes.slice(at, at += count);
    const take16 = (count: number) => {
      const out = planar16(bytes, at, count);
      at += count * 2;
      return out;
    };
    const undelta = <T extends Int16Array | Uint8Array>(list: T, width: number) => {
      for (let i = 0; i < list.length; i++) if (i % width) list[i] += list[i - 1];
      return list;
    };

    const { n, start } = meta;
    const line = (bends: Int16Array, first: number, step: number) => {
      const out = new Float64Array(n);
      let value = first, d = step;
      for (let i = 0; i < n; i++) {
        out[i] = value / 100;
        value += d;
        if (i < bends.length) d += bends[i];
      }
      return out;
    };
    this.xs = line(take16(n - 2), start[0], start[2]);
    this.zs = line(take16(n - 2), start[1], start[3]);
    const climbs = take16(n - 1);
    this.ys = new Float64Array(n);
    for (let i = 0, y = meta.y0; i < n; i++) {
      this.ys[i] = y / 100 + SEA_Y;
      y += climbs[i] ?? 0;
    }
    this.turns = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const turn = Math.atan2(this.xs[i + 1] - this.xs[i - 1], this.zs[i - 1] - this.zs[i + 1]);
      const before = i > 1 ? this.turns[i - 1] : turn;
      this.turns[i] = turn + Math.round((before - turn) / (Math.PI * 2)) * Math.PI * 2;
    }
    this.turns[0] = this.turns[1];
    this.turns[n - 1] = this.turns[n - 2];

    const { tile, tiles, far, chunks, buildings } = meta;
    tiles.forEach(([ix, iy], i) => this.tiles.set(ix * 4096 + iy, i));
    this.heights = undelta(take16(tiles.length * tile * tile), tile * tile);
    this.covers = undelta(take8(tiles.length * tile * tile), tile * tile);
    this.farHeights = undelta(take16(far[3] * far[4]), far[3]);
    this.farCovers = undelta(take8(far[3] * far[4]), far[3]);
    const counts = take16(chunks);
    this.firsts = new Uint32Array(chunks + 1);
    for (let i = 0; i < chunks; i++) this.firsts[i + 1] = this.firsts[i] + counts[i];
    const x = take16(buildings), z = take16(buildings);
    this.boxes = { x, z, turn: take8(buildings), w: take8(buildings), d: take8(buildings), h: take8(buildings), kind: take8(buildings) };

    // Two bridges over the road that would lie in each other become the wider one
    const across = (over: Meta['over'][number], d: number) => over[0] + (d + 9.45) * Math.tan(over[1]);
    const kept: Meta['over'] = [];
    for (const over of [...meta.over].sort((a, b) => b[2] - a[2])) {
      const meets = kept.some((other) => [-72, -38, -10, 22, 56].some((d) => (
        Math.abs(across(over, d) - across(other, d)) < over[2] / 2 / Math.cos(over[1]) + other[2] / 2 / Math.cos(other[1]) + 1.5)));
      if (!meets) kept.push(over);
    }
    meta.over = kept.sort((a, b) => a[0] - b[0]);

    this.places = meta.places.map(([name, s]) => ({ name, s }));
    this.motorway = !meta.bosphorus;
    this.forkS = this.motorway ? meta.s0 + 1000 : NaN;
    this.startS = this.motorway ? this.forkS + 800 : 0;
    this.endS = meta.s0 + (n - 1) * meta.knot - 3200;
  }

  /** Lets another road leave this one. What stands where that will run has to go. */
  join(map: D100Map) {
    const { forkS: s } = map;
    this.branch = { map, s };
    // For a while there is only a ramp, and right beside it the D-100
    this.inOther = map.corridor(s + 20, s + BESIDE_BRANCH, s + LINK_RAMP);
    map.inOther = this.corridor(s, s + BESIDE_BRANCH, 0);
    this.blocks.clear();
    this.streetBlocks.clear();
    if (this.streets) this.streets.mouths = this.streets.mouths.filter((mouth) => mouth.side < 0 || mouth.s < s - 380 || mouth.s > s + 200);
  }

  /** What a stretch of this road takes up; up to `rampTo` without its other direction. */
  private corridor(from: number, to: number, rampTo: number) {
    const line: { x: number; z: number; cos: number; sin: number; left: number }[] = [];
    for (let s = from; s < to; s += 12) {
      const { x, z } = this.curve(s), h = this.heading(s);
      line.push({ x, z, cos: Math.cos(h), sin: Math.sin(h), left: s < rampTo ? -11 : BRANCH_LEFT });
    }
    return (x: number, z: number, size: number) => line.some((p) => {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx * p.sin - dz * p.cos) > 7 + size) return false;
      const d = dx * p.cos + dz * p.sin;
      return d < BRANCH_RIGHT + size && d > p.left - size;
    });
  }

  /** Whether the real road that this one parts from, or that leaves this one, runs here or closer than `size`. */
  inOther: (x: number, z: number, size: number) => boolean = () => false;

  /** Whether a stretch may lie beside the other real road. */
  besideOther(s: number) {
    return Math.abs(s - (this.branch?.s ?? this.forkS)) < BESIDE_BRANCH;
  }

  /** Cuts out of some streets what lies in the road that leaves this one. */
  private clearOfBranch(list: Street[]): Street[] {
    const out: Street[] = [];
    for (const street of list) {
      const { points, width } = street;
      let run: number[] = [];
      const end = () => {
        if (run.length > 4) out.push({ ...street, points: Float64Array.from(run) });
        run = [];
      };
      for (let i = 0; i < points.length; i += 2) {
        const ax = i ? points[i - 2] : points[0], az = i ? points[i - 1] : points[1], dx = points[i] - ax, dz = points[i + 1] - az;
        const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 9));
        for (let p = i ? 1 : parts; p <= parts; p++) {
          const x = ax + (dx * p) / parts, z = az + (dz * p) / parts;
          if (this.inOther(x, z, width / 2)) end();
          else run.push(x, z);
        }
      }
      end();
    }
    return out;
  }

  /** Position and its changes, on a smooth curve through the surveyed points. */
  private curve(s: number) {
    const { xs, zs, ys, meta } = this;
    const at = clamp((s - meta.s0) / meta.knot, 0, meta.n - 1.001);
    const i = Math.floor(at);
    const t = at - i;
    const a = Math.max(0, i - 1), c = i + 1, d = Math.min(meta.n - 1, i + 2);
    const u = 1 - t;
    const wa = (u * u * u) / 6, wb = (3 * t * t * t - 6 * t * t + 4) / 6, wc = (3 * u * u * u - 6 * u * u + 4) / 6, wd = (t * t * t) / 6;
    const va = -u * u / 2, vb = (3 * t * t - 4 * t) / 2, vc = -(3 * u * u - 4 * u) / 2, vd = (t * t) / 2;
    heading.x = xs[a] * wa + xs[i] * wb + xs[c] * wc + xs[d] * wd;
    heading.z = zs[a] * wa + zs[i] * wb + zs[c] * wc + zs[d] * wd;
    heading.y = ys[a] * wa + ys[i] * wb + ys[c] * wc + ys[d] * wd;
    heading.dx = xs[a] * va + xs[i] * vb + xs[c] * vc + xs[d] * vd;
    heading.dz = zs[a] * va + zs[i] * vb + zs[c] * vc + zs[d] * vd;
    heading.dy = ys[a] * va + ys[i] * vb + ys[c] * vc + ys[d] * vd;
    heading.ddx = xs[a] * u + xs[i] * (3 * t - 2) + xs[c] * (3 * u - 2) + xs[d] * t;
    heading.ddz = zs[a] * u + zs[i] * (3 * t - 2) + zs[c] * (3 * u - 2) + zs[d] * t;
    return heading;
  }

  /** The middle of our side of the road. */
  position(s: number, out: { x: number; z: number }) {
    const { x, z } = this.curve(s);
    out.x = x;
    out.z = z;
  }

  heading(s: number) {
    const { dx, dz } = this.curve(s);
    const turn = Math.atan2(dx, -dz);
    const { turns, meta } = this;
    const near = turns[clamp(Math.round((s - meta.s0) / meta.knot), 0, meta.n - 1)];
    return turn + Math.round((near - turn) / (Math.PI * 2)) * Math.PI * 2;
  }

  curvature(s: number) {
    const { dx, dz, ddx, ddz } = this.curve(s);
    return (dx * ddz - ddx * dz) / Math.pow(dx * dx + dz * dz, 1.5);
  }

  elevation(s: number) {
    return this.curve(s).y;
  }

  slope(s: number) {
    const { dx, dz, dy } = this.curve(s);
    return dy / Math.hypot(dx, dz);
  }

  /** The bridge or viaduct that carries the road here. */
  bridgeAt(s: number): Span | null {
    return this.meta.bridges.find(([a, b]) => s > a && s < b) ?? null;
  }

  tunnelAt(s: number): Span | null {
    return this.meta.tunnels.find(([a, b]) => s >= a && s <= b) ?? null;
  }

  limitAt(s: number) {
    let limit = 90;
    for (const [from, kmh] of this.meta.speeds) if (s >= from) limit = kmh;
    return limit;
  }

  /** Where a drive begins that starts from a place: just before its first signs. */
  startFrom(place: number) {
    const chosen = this.places[place];
    return chosen && (place > 0 || this.motorway) ? chosen.s - 1200 : this.startS;
  }

  /** Index of the first place at or beyond `s`. */
  nextPlace(s: number) {
    const i = this.places.findIndex((place) => place.s > s);
    return i < 0 ? this.places.length - 1 : i;
  }

  /** Reads a grid between its points. Returns NaN outside the finely surveyed strip. */
  private fine(x: number, z: number, list: Int16Array | Uint8Array, pick: (value: number) => number) {
    const { cell, tile } = this.meta;
    const u = x / cell, v = -z / cell;
    const i = Math.floor(u), j = Math.floor(v);
    const at = (a: number, b: number) => {
      const ta = Math.floor(a / tile), tb = Math.floor(b / tile);
      const index = this.tiles.get(ta * 4096 + tb);
      return index === undefined ? NaN : pick(list[index * tile * tile + (b - tb * tile) * tile + a - ta * tile]);
    };
    const fu = u - i, fv = v - j;
    return lerp(lerp(at(i, j), at(i + 1, j), fu), lerp(at(i, j + 1), at(i + 1, j + 1), fu), fv);
  }

  private coarse(x: number, z: number, list: Int16Array | Uint8Array, pick: (value: number) => number) {
    const [cell, x0, y0, columns, rows] = this.meta.far;
    const u = clamp(x / cell - x0, 0, columns - 1.001), v = clamp(-z / cell - y0, 0, rows - 1.001);
    const i = Math.floor(u), j = Math.floor(v);
    const at = (a: number, b: number) => pick(list[b * columns + a]);
    return lerp(lerp(at(i, j), at(i + 1, j), u - i), lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
  }

  /** Height of the land, or of the sea bed, in the game's world. */
  ground(x: number, z: number) {
    const near = this.fine(x, z, this.heights, quarter);
    return (Number.isNaN(near) ? this.coarse(x, z, this.farHeights, half) : near) + SEA_Y;
  }

  /** 0 to 1: how wooded a place is. */
  trees(x: number, z: number) {
    const near = this.fine(x, z, this.covers, high);
    return Number.isNaN(near) ? this.coarse(x, z, this.farCovers, high) : near;
  }

  /** 0 to 1: how much of a place is built over. */
  built(x: number, z: number) {
    const near = this.fine(x, z, this.covers, low);
    return Number.isNaN(near) ? this.coarse(x, z, this.farCovers, low) : near;
  }

  /** The buildings nearest to one stretch of the road, but for the towers. */
  buildings(k: number): Building[] {
    let list = this.blocks.get(k);
    if (!list) {
      if (this.blocks.size > 90) this.blocks.clear();
      list = this.read(k).filter(({ h }) => h < TOWER_HEIGHT);
      if (this.branch && this.besideOther(k * BLOCK_LENGTH)) list = list.filter(({ x, z, w, d }) => !this.inOther(x, z, Math.max(w, d) * 0.5));
      this.blocks.set(k, list);
    }
    return list;
  }

  /** Everything tall enough to be seen from far away. */
  towers(): Building[] {
    const { k0, chunks } = this.meta;
    const out: Building[] = [];
    for (let k = k0; k < k0 + chunks; k++) for (const box of this.read(k)) if (box.h >= TOWER_HEIGHT) out.push(box);
    return out;
  }

  /** What the places in a stretch are relative to: a point on the straight line between the surveyed ones. */
  private middle(k: number): [number, number] {
    const { meta, xs, zs } = this;
    const at = clamp((k * BLOCK_LENGTH + BLOCK_LENGTH / 2 - meta.s0) / meta.knot, 0, meta.n - 1.001);
    const j = Math.floor(at);
    return [lerp(xs[j], xs[j + 1], at - j), lerp(zs[j], zs[j + 1], at - j)];
  }

  /** The streets nearest to one stretch of the road. */
  streetsAt(k: number): Street[] {
    let list = this.streetBlocks.get(k);
    if (list) return list;
    if (this.streetBlocks.size > 90) this.streetBlocks.clear();
    this.streetBlocks.set(k, list = []);
    const { streets, meta } = this;
    const i = k - meta.k0;
    if (!streets || i < 0 || i >= meta.chunks) return list;
    const [x0, z0] = this.middle(k);
    for (let n = streets.firsts[i]; n < streets.firsts[i + 1]; n++) {
      const from = streets.steps[n], count = streets.steps[n + 1] - from + 1;
      const points = new Float64Array(count * 2);
      let x = streets.x[n], z = streets.z[n];
      for (let p = 0; p < count; p++) {
        points[p * 2] = x0 + x / 2;
        points[p * 2 + 1] = z0 + z / 2;
        x += streets.dx[from + p];
        z += streets.dz[from + p];
      }
      list.push({ width: streets.width[n] / 4, main: (streets.kind[n] & 3) > 0, bridge: (streets.kind[n] & 4) > 0, points });
    }
    if (this.branch && this.besideOther(k * BLOCK_LENGTH)) this.streetBlocks.set(k, list = this.clearOfBranch(list));
    return list;
  }

  /** How far the asphalt reaches beyond the edge of the road, where a street joins it. 0 where the edge is closed. */
  opening(s: number, side: 1 | -1) {
    const mouths = this.streets?.mouths ?? [];
    let low = 0, high = mouths.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (mouths[middle].s < s - MOUTH_TAPER) low = middle + 1;
      else high = middle;
    }
    let out = 0;
    for (let i = low; i < mouths.length && mouths[i].s < s + MOUTH_TAPER; i++) {
      const mouth = mouths[i];
      if (mouth.side !== side) continue;
      const past = (s - mouth.s) * mouth.way;
      if (past > -MOUTH_BACK && past < MOUTH_TAPER) out = Math.max(out, (FRONTAGE + mouth.width) * (1 - Math.max(0, past) / MOUTH_TAPER));
    }
    return out;
  }

  /** Whether a street runs here, or closer than `margin`, other than `except`. */
  onStreet(x: number, z: number, nearS: number, margin: number, except?: Street) {
    const k = Math.floor(nearS / BLOCK_LENGTH);
    for (let i = k - 1; i <= k + 1; i++) {
      for (const street of this.streetsAt(i)) {
        if (street === except) continue;
        const { points, width } = street;
        const reach = width / 2 + margin;
        for (let p = 2; p < points.length; p += 2) {
          const ax = points[p - 2], az = points[p - 1], bx = points[p] - ax, bz = points[p + 1] - az;
          const px = x - ax, pz = z - az;
          if (Math.abs(px) > 64 + reach || Math.abs(pz) > 64 + reach) continue;
          const t = clamp((px * bx + pz * bz) / (bx * bx + bz * bz || 1), 0, 1);
          const ox = px - bx * t, oz = pz - bz * t;
          if (ox * ox + oz * oz < reach * reach) return true;
        }
      }
    }
    return false;
  }

  private read(k: number): Building[] {
    const { boxes, firsts, meta } = this;
    const i = k - meta.k0;
    if (i < 0 || i >= meta.chunks) return [];
    const [x, z] = this.middle(k);
    const size = (byte: number) => (byte / 12.75) ** 2;
    const out: Building[] = [];
    for (let b = firsts[i]; b < firsts[i + 1]; b++) {
      // Walls and kiosks that were traced as buildings
      if (size(boxes.w[b]) < 2.5 || size(boxes.d[b]) < 2.5) continue;
      out.push({
        x: x + boxes.x[b] / 4, z: z + boxes.z[b] / 4, turn: (boxes.turn[b] / 256) * Math.PI,
        w: size(boxes.w[b]), d: size(boxes.d[b]), h: size(boxes.h[b]), kind: boxes.kind[b] as BuildingKind
      });
    }
    return out;
  }

  /** Whether a building stands here, or closer than `margin`. */
  occupied(x: number, z: number, nearS: number, margin: number) {
    const k = Math.floor(nearS / BLOCK_LENGTH);
    for (let i = k - 1; i <= k + 1; i++) {
      for (const b of this.buildings(i)) {
        const dx = x - b.x, dz = z - b.z;
        if (Math.abs(dx) > 200 || Math.abs(dz) > 200) continue;
        const c = Math.cos(b.turn), n = Math.sin(b.turn);
        if (Math.abs(dx * c - dz * n) < b.w / 2 + margin && Math.abs(dx * n + dz * c) < b.d / 2 + margin) return true;
      }
    }
    return false;
  }
}

const quarter = (value: number) => value / 4;
const half = (value: number) => value / 2;
const high = (value: number) => (value >> 4) / 15;
const low = (value: number) => (value & 15) / 15;

/** Numbers of two bytes, all low bytes first and then all high bytes: they pack better that way. */
function planar16(bytes: Uint8Array, at: number, count: number) {
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) out[i] = bytes[at + i] | (bytes[at + count + i] << 8);
  return out;
}

function unpackStreets(packed: Uint8Array): Streets {
  const bytes = unzlibSync(packed);
  const [chunks, count, steps, joins] = new Uint32Array(bytes.slice(0, 16).buffer);
  let at = 16;
  const take8 = (length: number) => bytes.slice(at, at += length);
  const take16 = (length: number) => planar16(bytes, (at += length * 2) - length * 2, length);
  const sums = (list: ArrayLike<number>, less: number) => {
    const out = new Uint32Array(list.length + 1);
    for (let i = 0; i < list.length; i++) out[i + 1] = out[i] + list[i] - less;
    return out;
  };
  const firsts = sums(take16(chunks), 0);
  const width = take8(count), kind = take8(count), starts = sums(take8(count), 1);
  const x = take16(count), z = take16(count);
  const dx = new Int8Array(take8(steps).buffer), dz = new Int8Array(take8(steps).buffer);
  const places = new Int32Array(take8(joins * 4).buffer), ways = take8(joins), widths = take8(joins);
  const mouths = Array.from(places, (s, i): Mouth => ({ s, side: ways[i] & 1 ? 1 : -1, way: ways[i] & 2 ? 1 : -1, width: widths[i] / 4 }));
  return { firsts, width, kind, steps: starts, x, z, dx, dz, mouths };
}

/** Unpacks the real roads from the scripts they travel in, if there are any: the D-100, with the other one joined to it. */
export function readD100(): D100Map | null {
  const scope = globalThis as { HIGHWAY_D100?: [string, string]; HIGHWAY_NMA?: [string, string] };
  const read = (name: 'HIGHWAY_D100' | 'HIGHWAY_NMA') => {
    const packed = scope[name];
    delete scope[name];
    if (!packed) return null;
    const [map, streets] = packed.map((text) => {
      const raw = atob(text);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return bytes;
    });
    return new D100Map(map, streets);
  };
  const d100 = read('HIGHWAY_D100'), nma = read('HIGHWAY_NMA');
  if (d100 && nma) d100.join(nma);
  return d100;
}

import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { clamp, lerp, smoothstep } from '../core/math';
import { wide } from '../core/lanes';
import { ASIDE, Bend, ROUND, type Curve, type Pose } from './bend';
import { BAY, BUS_STOPS, type BusStop } from './busStops';
import { besideExits, EXITS, liftOf, LINK, type Exit } from './exits';
import { Split, type Line } from './split';
import { limitAtGate, TOLL_GATES, type TollGate } from './tolls';

/** A stretch of the road, in metres along it. */
export type Span = [number, number];

/** A bridge over the road: where, how far it is turned from square, and how wide it is. `own` if it is a road of its own that draws itself. */
export type Overpass = [s: number, turn: number, width: number, own?: boolean];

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
  /** Its number among the places in this direction, which is also that of its signs. */
  sign: number;
}

/** Which way a surveyed road is driven: 1 as it was surveyed, -1 back on its other side. */
export type Way = 1 | -1;

/** A piece of road that leads from the end of one road to another. */
export interface Turning {
  from: number;
  to: number;
  bend: Bend;
  /** Whether it joins the other road from the side. Otherwise it goes round to the other side of the same one. */
  joins: boolean;
  /** The exit by which it leads over a bridge, if it does. */
  over: Exit | null;
  /** The road that it leaves from the side, going on past it, and how the two part; null if that ends here. */
  leaves: Neighbour | null;
  /** The road that it joins from the side, as it comes there, and how the two meet. */
  meets: Neighbour | null;
  /** Where it leads, as the signs say. */
  towards: string;
}

/** A road that another one leaves or joins. */
export class Neighbour {
  readonly map: D100Map;
  /** Where on it the two are the same line; on the other one that is just as many metres along. */
  readonly s: number;
  private readonly way: Way;
  private readonly ramp: D100Map;
  private made: Split | null = null;

  /** @param way 1 if the other road leaves it there, -1 if it has joined it by then */
  constructor(map: D100Map, ramp: D100Map, s: number, way: Way) {
    this.map = map;
    this.ramp = ramp;
    this.s = s;
    this.way = way;
  }

  /** How they part, looking back from there if the one joins the other: then left and right are the same again once all is seen in a mirror. */
  get split() {
    const { s, way } = this, line = (map: D100Map): Line => (u, out) => {
      map.position(s + way * u, out);
      out.heading = map.heading(s + way * u);
      if (way > 0) return;
      out.x = -out.x;
      out.heading = Math.PI - out.heading;
    };
    return this.made ??= new Split(line(this.map), line(this.ramp));
  }

  /** How high its surface lies, `u` metres along the other road, at the middle of that, and how much that tilts. */
  plane(u: number, out: { y: number; tilt: number }) {
    const { split, map, s, way } = this, { u: along, d } = split.where(u), at = s + way * along;
    const tilt = map.tilt(at), y = map.elevation(at) - Math.tan(tilt) * d;
    out.tilt = tilt;
    out.y = y;
    return out;
  }
}

/** A stretch of road on a surveyed one, or on the turning after that. */
interface Leg {
  /** Where it begins; it goes on to the next one. */
  from: number;
  raw: D100Map;
  way: Way;
  /** `s` of the surveyed road is `way * (s - at)`. */
  at: number;
  /** What is added to the surveyed direction, so that the direction never jumps. */
  round: number;
  turn: Turning | null;
}

/** Where something along a road is on the surveyed one. On a turning that is where the road before it ended. */
export interface Where {
  raw: D100Map;
  s: number;
  way: Way;
  turn: Turning | null;
}

/** A road that is seen beside a turning that joins it, as far as the turning itself does not show it. */
export interface Scenery {
  map: D100Map;
  from: number;
  to: number;
  /** Whether it splits off from the one before in the list. */
  splits: boolean;
}

/** From our side's middle to where that of the other direction is when one drives there: both ways the road takes up the same ground. */
export const ACROSS = -wide(-25.9) - wide(9.55 + 0.75);
/** The same for the line between the two directions. */
const MEDIAN_SHIFT = -ACROSS - 2 * wide(-9.45);
/** How far ahead of a turning it has to be known: further than anything looks ahead. */
const NOTICE = 4600;
/** Where the way to the motorway begins to have two directions. The way back leaves it there for the D-100. */
const LINK_MEETS = 6768;
/** Where that is on the D-100 again, and how long the way there is. */
const JOINS_AT = 6912, JOINS_AFTER = 720;
const TURN_LENGTH = 864;
/** How far before its end a road has come to lie beside the one that it joins there. */
const JOINED = 330;
/** How long a road takes from the height of the one it leaves to its own, at most, and from its own to that of one that it joins. */
const RISE = 260, FALL = 110;
/** For how long after an exit its road bends as the one that it leaves, and from where on before its end as the one that it joins. */
const ALONG = [90, 200, 260, 420] as const;
/** Both ways of the D-100 and of the motorway: where they end, in metres of the survey. */
const ENDS = { d100: { [1]: 115920, [-1]: 720 }, nma: { [1]: 147168, [-1]: LINK_MEETS } } as const;

/** An exit: a road that leaves another one. */
export class Branch {
  /** Where the two part. Up to here both are the same line. */
  readonly s: number;
  /** What the signs and the navigation say about it. */
  readonly exit: Pick<Exit, 'id' | 'sign' | 'name' | 'message'>;
  private readonly make: () => D100Map;
  private made: D100Map | null = null;

  constructor(s: number, exit: Branch['exit'], make: () => D100Map) {
    this.s = s;
    this.exit = exit;
    this.make = make;
  }

  /** The road for whoever takes it. */
  get map() {
    return this.made ??= this.make();
  }

  /** How the two part. */
  get split() {
    return this.map.leaves!.split;
  }

  leadsTo(map: D100Map | null) {
    return map !== null && this.made === map;
  }
}

type Taken = (x: number, z: number, size: number) => boolean;

/** How long the ramp between the two is. */
export const LINK_RAMP = 300;
/** This far from where they part there is no road for the other direction beside the new one. */
export const LINK_ONE_WAY = LINK_MEETS - 6175;
/** How far along the D-100 the branch is close to it, and what it takes up to both sides of its middle there. */
const BESIDE_BRANCH = 2600;
const BRANCH_LEFT = -30.5, BRANCH_RIGHT = 14.5;

/** Length of the stretches that buildings are sorted by. */
export const BLOCK_LENGTH = 144;
/** Metres of the real sea level in the game's world. */
export const SEA_Y = -13;
const TOWER_HEIGHT = 62;

const heading = { x: 0, z: 0, y: 0, dx: 0, dz: 0, dy: 0, ddx: 0, ddz: 0 };
const onBend: Pose = { x: 0, y: 0, z: 0, heading: 0, slope: 0 };
const plane = { y: 0, tilt: 0 };

const leanIn = (curvature: number) => clamp(curvature * 4, -0.055, 0.055);

/** From 0 to 1 at an even pace, but for a quarter of the way at either end. */
function climb(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < 0.25) return (t * t) / 0.375;
  return t > 0.75 ? 1 - ((1 - t) * (1 - t)) / 0.375 : (t - 0.125) / 0.75;
}

/**
 * A real road: its line, height, bridges and tunnels, the land and sea around it, and the buildings beside it. Made from open map
 * data by `tools/d100`. One is the D-100 through Istanbul, from Tuzla to Silivri. The other leaves it after Güzelyalı, goes by way of
 * Kurtköy onto the Kuzey Marmara motorway (O-7) and ends with that at Akyazı; it counts its metres on from where it left.
 *
 * No drive ends there: `carriedOn` gives the same road with a turning at its end and the way back after that, which is the other side
 * of the surveyed road, seen the other way round. Such a road counts its metres on, too, and has all the same answers.
 */
export class D100Map {
  readonly meta: Meta;
  readonly places: Place[];
  /** The surveyed road: itself, or the one that this is driven on after its last turning. */
  readonly raw: D100Map = this;
  /** Where a drive may start and must end. */
  readonly startS: number;
  readonly endS: number;
  /** Whether this is the one to the motorway. */
  readonly motorway: boolean;
  /** Where it left the D-100; nowhere, for the D-100 itself. */
  readonly forkS: number;
  /** Where the exit was by which one came onto it, if one did. */
  readonly leftS: number;
  /** The exits on it, one after the other. */
  readonly branches: readonly Branch[] = [];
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
  /** The stretches it is made of, unless it is a surveyed one. */
  private readonly legs: Leg[] | null = null;
  /** The turnings on it, and those beside it. */
  readonly turnings: Turning[] = [];
  private readonly clear: Taken[] = [];
  /** The bus stops on our side. */
  readonly stops: readonly BusStop[];
  /** The toll plazas. */
  readonly tolls: readonly TollGate[];
  /** Roads that are only looked at. */
  readonly scenery: Scenery[] = [];
  private nextRoad: D100Map | null = null;
  /** What the exits of a surveyed road take up, and the stretches where they are near. */
  private taken: Taken[] = [];
  private near: Span[] = [];
  /** The other surveyed road, if that was loaded. */
  partner: D100Map | null = null;
  /** The road that one came from by an exit, if one did, and the other surveyed one that this leaves. */
  leaves: Neighbour | null = null;
  private link: Neighbour | null = null;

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
      // Nor does one stay that lies in the bridge of an exit, or comes across it further out
      const gone = EXITS.some((exit) => exit.from.motorway === !meta.bosphorus && (Math.abs(exit.over[0] - over[0]) < (exit.over[2] + over[2]) / 2 + 12
        || [-50, -38, -24, -10, 6, 22, 34].some((d) => Math.abs(across(exit.over, d) - across(over, d)) < (exit.over[2] + over[2]) / 2 + 3)));
      if (!meets && !gone) kept.push(over);
    }
    const motorway = this.motorway = !meta.bosphorus;
    for (const { from, over } of EXITS) if (from.motorway === motorway) kept.push([over[0], over[1], over[2], from.way > 0]);
    meta.over = kept.sort((a, b) => a[0] - b[0]);

    this.places = meta.places.map(([name, s], sign) => ({ name, s, sign }));
    this.stops = this.motorway ? [] : BUS_STOPS;
    this.tolls = this.motorway ? TOLL_GATES : [];
    this.forkS = this.motorway ? meta.s0 + 1000 : NaN;
    this.leftS = this.forkS;
    this.startS = this.motorway ? this.forkS + 800 : 0;
    this.endS = meta.s0 + (n - 1) * meta.knot - 3200;
    this.inOther = (x, z, size) => this.taken.some((test) => test(x, z, size));
    this.makeRoom(EXITS.filter(({ from, to }) => from.motorway === motorway && to.motorway === motorway));
  }

  /** What stands where an exit leads has to go, and no street joins the road there. */
  private makeRoom(exits: readonly Exit[]) {
    const { near, shut } = besideExits(this.motorway, exits);
    this.near.push(...near);
    for (const exit of exits) {
      const raw = exit.from.motorway === this.motorway ? this : this.partner!, { way } = exit.from;
      const road = D100Map.takeExit({ from: -Infinity, raw, way, at: 0, round: way > 0 ? 0 : -Math.PI, turn: null }, exit), [{ from, to }] = road.turnings;
      this.taken.push(road.corridor(from + 20, to - 240, Infinity));
    }
    if (this.streets) this.streets.mouths = this.streets.mouths.filter(({ s }) => !shut.some(([a, b]) => s > a && s < b));
    this.blocks.clear();
    this.streetBlocks.clear();
    (this as { branches: readonly Branch[] }).branches = D100Map.exitsOf({ from: -Infinity, raw: this, way: 1, at: 0, round: 0, turn: null });
  }

  /** Lets another road leave this one. What stands where that will run has to go. */
  join(map: D100Map) {
    const { forkS: s } = map;
    this.partner = map;
    map.partner = this;
    map.leaves = map.link = new Neighbour(this, map, s, 1);
    // For a while there is only a ramp, and right beside it the D-100
    this.taken.push(map.corridor(s + 20, s + BESIDE_BRANCH, s + LINK_ONE_WAY));
    map.taken.push(this.corridor(s, s + BESIDE_BRANCH, 0));
    if (this.streets) this.streets.mouths = this.streets.mouths.filter((mouth) => mouth.side < 0 || mouth.s < s - 380 || mouth.s > s + 200);
    const between = EXITS.filter(({ from, to }) => from.motorway !== to.motorway);
    for (const road of [this, map]) {
      road.near.push([s - BESIDE_BRANCH, s + BESIDE_BRANCH]);
      road.makeRoom(between);
    }
  }

  /** What a stretch of this road takes up; up to `rampTo` without its other direction. */
  private corridor(from: number, to: number, rampTo: number): Taken {
    const line: { x: number; z: number; cos: number; sin: number; left: number }[] = [];
    let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
    for (let s = from; s < to; s += 12) {
      const { x, z } = this.position(s, { x: 0, z: 0 }), h = this.heading(s);
      line.push({ x, z, cos: Math.cos(h), sin: Math.sin(h), left: s < rampTo ? -11 : BRANCH_LEFT });
      west = Math.min(west, x + BRANCH_LEFT);
      east = Math.max(east, x - BRANCH_LEFT);
      north = Math.min(north, z + BRANCH_LEFT);
      south = Math.max(south, z - BRANCH_LEFT);
    }
    return (x, z, size) => x > west - size && x < east + size && z > north - size && z < south + size && line.some((p) => {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx * p.sin - dz * p.cos) > 7 + size) return false;
      const d = dx * p.cos + dz * p.sin;
      return d < BRANCH_RIGHT + size && d > p.left - size;
    });
  }

  /** Whether the real road that this one parts from, or that leaves this one, runs here or closer than `size`. */
  inOther: Taken;

  /** Whether a stretch may lie beside the other real road, or beside a turning. */
  besideOther(s: number): boolean {
    const leg = this.leg(s);
    if (leg) return this.besideTurn(s) || leg.raw.besideOther(leg.way * (s - leg.at));
    return this.near.some(([a, b]) => s > a && s < b);
  }

  /** Whether the road that a turning leads over lies here, near `s`. */
  inRoad(x: number, z: number, s: number) {
    const leg = this.leg(s), p = { x: 0, z: 0 };
    if (!leg?.turn?.over) return false;
    const [middle] = leg.turn.over.over;
    for (let at = middle - 120; at < middle + 120; at += 4) {
      leg.raw.position(at, p);
      const h = leg.raw.heading(at), dx = x - p.x, dz = z - p.z, d = dx * Math.cos(h) + dz * Math.sin(h);
      if (Math.abs(dx * Math.sin(h) - dz * Math.cos(h)) < 3 && d > wide(-25.9) - 4.5 && d < wide(10.3) + 4.5) return true;
    }
    return false;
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

  // --- Roads made of stretches of the surveyed ones -----------------------------------------

  /** The stretch at a distance; null on a surveyed road. */
  private leg(s: number): Leg | null {
    const { legs } = this;
    if (!legs) return null;
    let i = legs.length - 1;
    while (i > 0 && s < legs[i].from) i--;
    return legs[i];
  }

  /** Where a place along this road is on the surveyed one. */
  where(s: number): Where {
    const leg = this.leg(s);
    if (!leg) return { raw: this, s, way: 1, turn: null };
    return { raw: leg.raw, s: leg.way * ((leg.turn ? Math.min(s, leg.turn.from) : s) - leg.at), way: leg.way, turn: leg.turn };
  }

  /** What lies between two places, without the turnings: `s = at + way * metres of the survey`. */
  stretches(from: number, to: number): { raw: D100Map; way: Way; at: number; from: number; to: number }[] {
    const { legs } = this;
    if (!legs) return [{ raw: this, way: 1, at: 0, from, to }];
    return legs.map(({ raw, way, at, from: begin, turn }, i) => ({ raw, way, at, turn, from: Math.max(from, begin), to: Math.min(to, legs[i + 1]?.from ?? Infinity) }))
      .filter((leg) => !leg.turn && leg.from < leg.to);
  }

  /** What has to be added to metres of the surveyed road, on which those of the way back count down, to get this road's. NaN if that is not part of it. */
  shift(motorway: boolean, way: Way) {
    if (!this.legs) return motorway === this.motorway && way === 1 ? 0 : NaN;
    for (let i = this.legs.length - 1; i >= 0; i--) {
      const { raw, way: own, at, turn } = this.legs[i];
      if (!turn && raw.motorway === motorway && own === way) return at;
    }
    return NaN;
  }

  private besideTurn(s: number, margin = 400) {
    return this.clear.length > 0 && (this.turnings.length === 0 || this.turnings.some(({ from, to }) => s > from - margin && s < to + margin));
  }

  /** The turning that lies here. */
  turnAt(s: number): Turning | null {
    return this.leg(s)?.turn ?? null;
  }

  /** The next turning at or beyond `s`. */
  turnAhead(s: number): Turning | null {
    return this.turnings.find(({ from }) => from >= s) ?? null;
  }

  /** The same road with what follows after its end, once that is near. */
  carriedOn(s: number): D100Map {
    const last = this.legs?.at(-1) ?? { from: -Infinity, raw: this, way: 1, at: 0, round: 0, turn: null } satisfies Leg;
    const end = last.at + last.way * ENDS[last.raw.motorway ? 'nma' : 'd100'][last.way];
    if (s < end - NOTICE) return this;
    return this.nextRoad ??= this.follow(last, end);
  }

  /** The way a surveyed road leads at a place, and where the middle of the side is that is driven. */
  private pose(s: number, way: Way, round: number): Pose {
    const h = this.heading(s), { x, z } = this.position(s, { x: 0, z: 0 }), d = way > 0 ? 0 : ACROSS;
    return { x: x - Math.cos(h) * d, z: z - Math.sin(h) * d, y: this.elevation(s), heading: h + round, slope: this.slope(s) * way };
  }

  private follow(last: Leg, end: number): D100Map {
    const { raw, way, at, round } = last, here = way * (end - at);
    const joins = raw.motorway && way < 0 && raw.partner !== null;
    const next = joins ? raw.partner! : raw, nextWay: Way = joins ? 1 : way > 0 ? -1 : 1;
    const there = joins ? JOINS_AT : here, length = joins ? JOINS_AFTER : TURN_LENGTH;
    const begin = raw.pose(here, way, round), finish = next.pose(there, nextWay, 0);
    // Round to the left is half a circle less; to the side of a road, the shorter way
    const wanted = joins ? begin.heading + 1.2 : begin.heading - Math.PI;
    const turned = Math.round((wanted - finish.heading) / Math.PI) * Math.PI;
    finish.heading += turned;
    const goal = nextWay > 0 ? next.places[next.places.length - 1] : next.places[0];
    const turn: Turning = {
      from: end, to: end + length, bend: new Bend(begin, finish, length, joins ? ASIDE : ROUND), joins, over: null, leaves: null, meets: null,
      towards: raw.motorway ? 'İstanbul' : goal.name
    };
    const main: Leg = { from: turn.to, raw: next, way: nextWay, at: turn.to - nextWay * there, round: turned, turn: null };
    const road = D100Map.compose([{ ...last, from: -Infinity }, { ...last, from: end, turn }, main]);
    if (joins) turn.meets = new Neighbour(D100Map.compose([{ ...main, from: -Infinity }]), road, turn.to, -1);
    // The last exits before the end are still there
    (road as { branches: readonly Branch[] }).branches = [...this.branches.filter(({ s }) => s < end && s > end - 16000), ...road.branches];
    if (joins) {
      const beside = D100Map.compose([{ ...main, from: -Infinity }], [road.clear[0]], [turn.to - JOINED, turn.to]);
      const link = D100Map.compose([{ ...main, raw, from: -Infinity }], [road.clear[0]]);
      road.scenery.push(
        { map: beside, from: turn.to - 1584, to: turn.to, splits: false },
        { map: link, from: link.forkS, to: LINK_MEETS + main.at, splits: true }
      );
    }
    return road;
  }

  /** The exits from a stretch of road. */
  private static exitsOf(leg: Leg): Branch[] {
    const { raw, way, at, from: begin } = leg, { partner } = raw, out: Branch[] = [];
    for (const exit of EXITS) {
      const { from, to } = exit;
      if (from.motorway === raw.motorway && from.way === way && (to.motorway === from.motorway || partner)) out.push(new Branch(at + way * from.s, exit, () => D100Map.takeExit(leg, exit)));
    }
    if (partner && !raw.motorway && way > 0) out.push(new Branch(at + partner.forkS, LINK, () => (begin === -Infinity && at === 0 ? partner : D100Map.compose([{ ...leg, raw: partner, from: -Infinity }]))));
    return out.filter(({ s }) => s > begin + 300).sort((a, b) => a.s - b.s);
  }

  /** The road after an exit that leads over a bridge. */
  private static takeExit(back: Leg, exit: Exit): D100Map {
    const { raw, way, at, round } = back, { from, to, length } = exit, s = at + way * from.s;
    const next = to.motorway === raw.motorway ? raw : raw.partner!;
    const begin = raw.pose(from.s, way, round), finish = next.pose(to.s, to.way, 0);
    const wanted = begin.heading + exit.turns.reduce((sum, [, , angle]) => sum + angle, 0);
    const turned = (2 * Math.round(((wanted - finish.heading) / Math.PI - (to.way > 0 ? 0 : 1)) / 2) + (to.way > 0 ? 0 : 1)) * Math.PI;
    finish.heading += turned;
    const main: Leg = { from: s + length, raw: next, way: to.way, at: s + length - to.way * to.s, round: turned, turn: null };
    const before = D100Map.compose([{ ...back, from: -Infinity }]), after = D100Map.compose([{ ...main, from: -Infinity }], [], null, exit);
    // Where it runs along either road it bends as that does
    const base: Curve = (u) => (
      before.curvature(s + u) * (1 - smoothstep(ALONG[0], ALONG[1], u)) + after.curvature(s + u) * (1 - smoothstep(ALONG[2], ALONG[3], length - u)));
    const turn: Turning = { from: s, to: s + length, bend: new Bend(begin, finish, length, exit.turns, base), joins: true, over: exit, leaves: null, meets: null, towards: exit.towards };
    const map = D100Map.compose([{ ...back, from: -Infinity }, { ...back, from: s, turn }, main]);
    (map as { leftS: number }).leftS = s;
    map.leaves = turn.leaves = new Neighbour(before, map, s, 1);
    turn.meets = new Neighbour(after, map, turn.to, -1);
    map.scenery.push({ map: after, from: turn.to - 1440, to: turn.to, splits: false });
    return map;
  }

  /** Puts a road together. It has the last stretch's survey for whatever does not depend on the place along it. */
  private static compose(legs: Leg[], clear: D100Map['clear'] = [], closed: Span | null = null, came: Exit | null = null): D100Map {
    const main = legs[legs.length - 1], { raw } = main;
    const road = Object.create(raw) as { -readonly [K in keyof D100Map]: D100Map[K] } & Record<string, unknown>;
    const turns = legs.flatMap(({ turn }) => turn ?? []);
    /** Everything of one kind in the stretches where it is needed, moved to where it is on this road. */
    const gather = <T>(list: (raw: D100Map, way: Way) => readonly T[], where: (item: T) => number, move: (item: T, leg: Leg) => T, margin = 0) => legs.flatMap((leg, i) => {
      if (leg.turn) return [];
      const from = i < legs.length - 1 ? legs[i + 1].from - 16000 : leg.from + margin, to = i < legs.length - 1 ? legs[i + 1].from - margin : Infinity;
      const found = list(leg.raw, leg.way).filter((item) => {
        const s = leg.at + leg.way * where(item);
        return s > from && s < to;
      }).map((item) => move(item, leg));
      return leg.way > 0 ? found : found.reverse();
    });
    const span = ([a, b]: Span, { at, way }: Leg): Span => (way > 0 ? [at + a, at + b] : [at - b, at - a]);
    const middle = ([a, b]: Span) => (a + b) / 2;
    const { meta } = raw;
    came ??= turns[0]?.over ?? null;
    Object.assign(road, {
      legs, turnings: turns, scenery: [], nextRoad: null, branches: D100Map.exitsOf(main), closed,
      blocks: new Map(), streetBlocks: new Map(),
      meta: {
        ...meta,
        bridges: [...gather((map) => map.meta.bridges, middle, span), ...turns.flatMap(({ from, over }): Span[] => (over ? [[from + over.bridge[0], from + over.bridge[1]]] : []))],
        tunnels: gather((map) => map.meta.tunnels, middle, span),
        over: gather<Overpass>((map) => map.meta.over, ([s]) => s, ([s, turn, width], { at, way, raw: of }) => (
          [way > 0 ? at + s : at - s - MEDIAN_SHIFT * Math.tan(turn), turn, width, EXITS.some((exit) => exit.over[0] === s && exit.from.motorway === of.motorway && (exit.from.way === way || exit === came))]), 60),
        bosphorus: meta.bosphorus && span(meta.bosphorus, main)
      },
      places: gather<Place>((map) => map.places, ({ s }) => s, ({ name, s, sign }, { raw: { places }, at, way }) => (
        { name, s: at + way * s, sign: way > 0 ? sign : places.length - 1 - sign }), came ? 60 : 600),
      tolls: gather<TollGate>((map) => map.tolls, ({ s }) => s, (gate, { at, way }) => ({ ...gate, s: at + way * gate.s, entry: way > 0 ? gate.entry : !gate.entry }), 60),
      // The stops are on the side that was surveyed
      stops: gather<BusStop>((map, way) => (way > 0 ? map.stops : []), ({ s }) => s, (stop, { at }) => ({ ...stop, s: at + stop.s }), BAY.to + 60)
        .filter(({ s }) => !closed || s < closed[0] - 260),
      forkS: raw.motorway && main.way > 0 ? raw.forkS + main.at : NaN,
      leftS: raw.motorway && main.way > 0 ? raw.forkS + main.at : NaN,
      startS: main.from + 60,
      endS: main.at + main.way * ENDS[raw.motorway ? 'nma' : 'd100'][main.way]
    });
    const whole = road as unknown as D100Map;
    const own = turns.map(({ from, to, joins }) => whole.corridor(from + 20, joins ? to - 240 : to - 20, Infinity));
    Object.assign(road, {
      clear: [...own, ...clear],
      inOther: (x: number, z: number, size: number) => whole.clear.some((test) => test(x, z, size)) || legs.some((leg) => leg.raw.inOther(x, z, size))
    });
    return whole;
  }

  /** Between these distances no street joins from the right. */
  private readonly closed: Span | null = null;

  /** The blocks of the surveyed roads from which what stands along one of this road's comes. */
  private sources(k: number): [D100Map, number][] {
    const leg = this.leg((k + 0.5) * BLOCK_LENGTH)!, { raw, way, at, turn } = leg;
    const block = (n: number) => (way > 0 ? n - at / BLOCK_LENGTH : at / BLOCK_LENGTH - 1 - n);
    if (!turn) return [[raw, block(k)]];
    if (turn.joins) return [];
    // Around a turning lies what comes after the road's end
    const first = turn.from / BLOCK_LENGTH, n = first + (k - first) * 2;
    return [[raw, block(n)], [raw, block(n + 1)]];
  }

  // ------------------------------------------------------------------------------------------

  /** The middle of our side of the road. */
  position<T extends { x: number; z: number }>(s: number, out: T): T {
    const leg = this.leg(s);
    if (leg?.turn) {
      const { x, z } = leg.turn.bend.pose(s - leg.from, onBend);
      out.x = x;
      out.z = z;
      return out;
    }
    const { x, z, dx, dz } = leg ? leg.raw.curve(leg.way * (s - leg.at)) : this.curve(s);
    const shift = leg && leg.way < 0 ? ACROSS / Math.hypot(dx, dz) : 0;
    out.x = x + dz * shift;
    out.z = z - dx * shift;
    return out;
  }

  heading(s: number): number {
    const leg = this.leg(s);
    if (leg?.turn) return leg.turn.bend.pose(s - leg.from, onBend).heading;
    if (leg) return leg.raw.heading(leg.way * (s - leg.at)) + leg.round;
    const { dx, dz } = this.curve(s);
    const turn = Math.atan2(dx, -dz);
    const { turns, meta } = this;
    const near = turns[clamp(Math.round((s - meta.s0) / meta.knot), 0, meta.n - 1)];
    return turn + Math.round((near - turn) / (Math.PI * 2)) * Math.PI * 2;
  }

  /** How sharp it bends to the right: 1 / radius. */
  curvature(s: number): number {
    const leg = this.leg(s);
    if (leg?.turn) return leg.turn.bend.curvature(s - leg.from);
    if (leg) {
      const bend = leg.raw.curvature(leg.way * (s - leg.at));
      return leg.way > 0 ? bend : -bend / (1 + bend * ACROSS);
    }
    const { dx, dz, ddx, ddz } = this.curve(s);
    return (dx * ddz - ddx * dz) / Math.pow(dx * dx + dz * dz, 1.5);
  }

  elevation(s: number): number {
    const leg = this.leg(s);
    if (leg && !leg.turn) return leg.raw.elevation(leg.way * (s - leg.at));
    return this.lie(s, leg).y;
  }

  /** How far the road leans into its bends, in radians; positive raises its left side. */
  tilt(s: number): number {
    const leg = this.leg(s);
    if (leg && !leg.turn) return leanIn(this.curvature(s));
    return this.lie(s, leg).tilt;
  }

  /** Height and tilt on a surveyed road or a turning. As long as it runs beside a road that it leaves or joins, it lies in the plane of that. */
  private lie(s: number, leg: Leg | null) {
    const out = { y: 0, tilt: leanIn(this.curvature(s)) }, turn = leg?.turn;
    out.y = turn ? turn.bend.pose(s - turn.from, onBend).y + (turn.over ? liftOf(turn.over, s - turn.from) : 0) : this.curve(s).y;
    const leaves = turn ? turn.leaves : this.link, meets = turn?.meets;
    if (leaves && s > leaves.s && s < leaves.s + 2 * RISE) {
      const u = s - leaves.s, { gore } = leaves.split, rise = Math.min(RISE, (turn?.over?.lift[0][2] ?? Infinity) - gore);
      if (u < gore + rise) {
        leaves.plane(u, plane);
        out.y = lerp(plane.y, out.y, climb((u - gore) / rise));
        out.tilt = lerp(plane.tilt, out.tilt, clamp((u - gore) / 70, 0, 1));
      }
    }
    if (meets && s > meets.s - 2 * JOINED) {
      const u = meets.s - s, { gore } = meets.split;
      if (u < gore + FALL) {
        meets.plane(u, plane);
        out.y = lerp(plane.y, out.y, smoothstep(gore + 10, gore + FALL, u));
        out.tilt = lerp(plane.tilt, out.tilt, clamp((u - gore - 10) / 70, 0, 1));
      }
    }
    return out;
  }

  slope(s: number): number {
    const leg = this.leg(s);
    if (leg?.turn) return leg.turn.joins ? (this.elevation(s + 1) - this.elevation(s - 1)) / 2 : leg.turn.bend.pose(s - leg.from, onBend).slope;
    if (leg) return leg.raw.slope(leg.way * (s - leg.at)) * leg.way;
    if (this.link && s > this.link.s && s < this.link.s + 2 * RISE) return (this.elevation(s + 1) - this.elevation(s - 1)) / 2;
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

  limitAt(s: number): number {
    return limitAtGate(this.tolls, s, this.signedLimit(s));
  }

  /** The same, but for what a toll plaza does to it. */
  private signedLimit(s: number): number {
    const leg = this.leg(s);
    if (leg) {
      if (leg.turn) return leg.turn.joins ? 70 : 50;
      const real = leg.raw.signedLimit(leg.way * (s - leg.at));
      return this.turnings.some(({ from }) => s < from && s > from - 450) ? Math.min(70, real) : real;
    }
    let limit = 90;
    for (const [from, kmh] of this.meta.speeds) if (s >= from) limit = kmh;
    return limit;
  }

  /** Where a drive begins that starts from a place: just before its first signs. */
  startFrom(place: number) {
    const chosen = this.places[place];
    if (this.legs) return Math.max(chosen ? chosen.s - 1200 : 0, !chosen || chosen.s > this.startS ? this.startS : 0);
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
    if (!Number.isNaN(near)) return near + SEA_Y;
    const other = this.before?.fine(x, z, this.before.heights, quarter) ?? NaN;
    return (Number.isNaN(other) ? this.coarse(x, z, this.farHeights, half) : other) + SEA_Y;
  }

  /** The survey of the road before the last turning, if that is another one. */
  private get before(): D100Map | undefined {
    const first = this.legs?.[0].raw;
    return first !== this.raw ? first : undefined;
  }

  private cover(x: number, z: number, pick: (value: number) => number) {
    const near = this.fine(x, z, this.covers, pick);
    if (!Number.isNaN(near)) return near;
    const other = this.before?.fine(x, z, this.before.covers, pick) ?? NaN;
    return Number.isNaN(other) ? this.coarse(x, z, this.farCovers, pick) : other;
  }

  /** 0 to 1: how wooded a place is. */
  trees(x: number, z: number) {
    return this.cover(x, z, high);
  }

  /** 0 to 1: how much of a place is built over. */
  built(x: number, z: number) {
    return this.cover(x, z, low);
  }

  /** The buildings nearest to one stretch of the road, but for the towers. */
  buildings(k: number): Building[] {
    let list = this.blocks.get(k);
    if (!list) {
      if (this.blocks.size > 90) this.blocks.clear();
      if (this.legs) {
        list = this.sources(k).flatMap(([raw, block]) => raw.buildings(block));
        if (this.besideTurn(k * BLOCK_LENGTH)) list = list.filter(({ x, z, w, d }) => !this.clear.some((test) => test(x, z, Math.max(w, d) * 0.5)));
        this.blocks.set(k, list);
        return list;
      }
      list = this.read(k).filter(({ h }) => h < TOWER_HEIGHT);
      if (this.besideOther(k * BLOCK_LENGTH)) list = list.filter(({ x, z, w, d }) => !this.inOther(x, z, Math.max(w, d) * 0.5));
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
    if (this.legs) {
      list = this.sources(k).flatMap(([raw, block]) => raw.streetsAt(block));
      if (this.besideTurn(k * BLOCK_LENGTH)) list = this.clearOfBranch(list);
      this.streetBlocks.set(k, list);
      return list;
    }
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
    if (this.besideOther(k * BLOCK_LENGTH)) this.streetBlocks.set(k, list = this.clearOfBranch(list));
    return list;
  }

  /** How far the asphalt reaches beyond the edge of the road, where a street joins it. 0 where the edge is closed. */
  opening(s: number, side: 1 | -1): number {
    const leg = this.leg(s);
    if (leg) {
      if (leg.turn || this.turnings.some(({ from, to }) => s > from - 60 && s < to + 60)) return 0;
      if (side > 0 && this.closed && s > this.closed[0] && s < this.closed[1]) return 0;
      return leg.raw.opening(leg.way * (s - leg.at), leg.way > 0 ? side : side > 0 ? -1 : 1);
    }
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

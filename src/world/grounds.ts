import type { Vector3 } from 'three';
import { clamp } from '../core/math';
import type { Builder } from '../render/Builder';
import { BuildingKind, type Building, type D100Map } from '../sim/d100';
import { CAR_PARK, GARDEN, HEDGE, IVY, PLAIN, SHED, SLABS, TILES_SMALL, YARD } from './facade';
import type { FixedPlant } from './Forest';
import type { Facades } from './houses';
import type { Level } from './detail';
import { parkedCar } from './parked';
import { YARD_GROUND, type Plan } from './plan';
import type { PlantName } from './plants';
import { OPPOSING_OUTER, type Strand } from './RoadNetwork';

/** What a part of the city stands on, and who draws what is put there. */
export interface Site {
  strand: Strand;
  map: D100Map;
  plan: Plan;
  facades: Facades;
  /** What is only worth drawing nearby. */
  small: Builder;
  origin: Vector3;
  /** How high the land lies somewhere in the world. */
  height(x: number, z: number): number;
}

interface Spot { x: number; y: number; z: number }
/** A place at the edge of the D-100, and how many metres outwards from there are free. */
interface Edge { s: number; d: number; free: number; way: number }

const LEAVES = [0x3d4d29, 0x475a2e, 0x52602f, 0x37472b, 0x4a5228];
const WALLS = [0xb9b2a4, 0xa8a59c, 0xc7bfae, 0x9c9488];
const PANELS = [0x6f8377, 0x8a9488, 0x7b8a93, 0xa59d86];
/** What grows in gardens, in parks beside the road, and in rows along it. */
const GARDEN_TREES: PlantName[] = ['oak', 'oak', 'birch', 'cypress', 'pine', 'palm'];
const PARK_TREES: PlantName[][] = [['pine', 'pine', 'pine', 'cypress'], ['oak', 'oak', 'birch'], ['oak', 'pine', 'cypress', 'birch', 'oak']];
const ROW_TREES: PlantName[] = ['oak', 'birch', 'pine', 'cypress', 'cypress', 'palm'];
/** How deep walls and yards reach into the ground. */
const BELOW = 3.4;
const STEP = 6;

const pick = <T>(list: readonly T[], at: number) => list[Math.min(list.length - 1, Math.floor(at * list.length))];
const rough = (free: number) => (free < 4.2 ? 0 : free < 13 ? 1 : 2);

/** Gives the ground between the houses and the road its yards, gardens, car parks, hedges and walls. */
export class Grounds {
  readonly trees: FixedPlant[] = [];

  constructor(private readonly site: Site) {}

  private tree(name: PlantName, { x, y, z }: Spot, size: number) {
    this.trees.push({ x, y: y - 0.12, z, name, size });
  }

  /** A box between two places of the same wall, `high` above the lower one. */
  private wall(p: Spot, q: Spot, deep: number, high: number, kind: number, paint: number, seed: number, below = 0.5, level: Level = 2) {
    const { facades, origin } = this.site;
    const dx = q.x - p.x, dz = q.z - p.z, y = Math.min(p.y, q.y) - below;
    facades.add((p.x + q.x) / 2 - origin.x, y, (p.z + q.z) / 2 - origin.z, Math.atan2(dx, dz), deep, high + below, Math.hypot(dx, dz) + 0.05, kind, paint, seed, 0, -below, 0, 0, level);
  }

  private car(x: number, y: number, z: number, turn: number, random: () => number) {
    const { small, origin } = this.site;
    small.at(x - origin.x, y, z - origin.z, () => parkedCar(small, random), 0, turn);
  }

  /** The plot a house stands on: as much of the ground around it as no street and no neighbour takes. */
  yard({ x, z, turn, w, d, h, kind }: Building, y: number, far: number, random: () => number) {
    if (far > 190) return;
    const { plan, facades, origin } = this.site;
    const c = Math.cos(turn), s = Math.sin(turn);
    const ways = [[s, c], [c, -s], [-s, -c], [-c, s]];
    const most = kind === BuildingKind.HOME ? (h < 9 ? 8 : 5.5) : kind === BuildingKind.WORKS ? 13 : 9;
    const room = ways.map(([nx, nz], k) => {
      const [tx, tz] = ways[(k + 1) % 4], out = (k % 2 ? w : d) / 2, half = (k % 2 ? d : w) / 2;
      let free = 0;
      for (let m = 1.3; m <= most; m += 1.2) {
        for (let t = -1; t <= 1; t += 0.5) if (plan.at(x + nx * (out + m) + tx * half * t, z + nz * (out + m) + tz * half * t)) return free;
        free = m;
      }
      return free;
    });
    // Where a street cuts a corner off, the shorter of the two sides gives way
    for (let k = 0; k < 4; k++) {
      const a = ways[k], b = ways[(k + 1) % 4], n = (k + 1) % 4;
      const oa = (k % 2 ? w : d) / 2 + room[k], ob = (n % 2 ? w : d) / 2 + room[n];
      if (room[k] && room[n] && plan.at(x + a[0] * oa + b[0] * ob, z + a[1] * oa + b[1] * ob)) room[room[k] < room[n] ? k : n] = 0;
    }
    if (Math.max(...room) < 1.3) return;
    const W = w + room[1] + room[3], D = d + room[0] + room[2];
    const ax = (room[1] - room[3]) / 2, az = (room[0] - room[2]) / 2;
    const mx = x + ax * c + az * s, mz = z - ax * s + az * c;
    const r = random(), top = y + 0.1 + random() * 0.05, seed = random();
    const type = kind === BuildingKind.HOME ? (r < 0.58 ? GARDEN : r < 0.86 ? TILES_SMALL : r < 0.93 ? SLABS : CAR_PARK)
      : kind === BuildingKind.WORKS ? (r < 0.72 ? CAR_PARK : SLABS)
        : kind === BuildingKind.MOSQUE ? (r < 0.5 ? SLABS : TILES_SMALL)
          : kind === BuildingKind.PUBLIC ? (r < 0.5 ? GARDEN : SLABS) : r < 0.42 ? CAR_PARK : r < 0.75 ? SLABS : TILES_SMALL;
    facades.add(mx - origin.x, top - BELOW, mz - origin.z, turn, W, BELOW, D, YARD, 0x8f8a80, seed, 0, -BELOW, type, 0, 1);
    plan.box(mx, mz, turn, W, D, YARD_GROUND);

    const border = random(), paint = type === GARDEN && border < 0.6 ? pick(LEAVES, random()) : pick(WALLS, random());
    ways.forEach(([nx, nz], k) => {
      const space = room[k];
      if (space < 2.4) return;
      const [tx, tz] = ways[(k + 1) % 4], out = (k % 2 ? w : d) / 2, long = k % 2 ? D : W, shift = k % 2 ? az : ax;
      // Places on this side: metres out from the wall, and along it from the middle of the plot
      const sign = k === 0 || k === 3 ? 1 : -1;
      const place = (o: number, along: number): Spot => {
        const a = along + shift * sign;
        return { x: x + nx * (out + o) + tx * a, y: top, z: z + nz * (out + o) + tz * a };
      };
      if (border < (kind === BuildingKind.WORKS ? 0.85 : 0.72) && type !== CAR_PARK) {
        const hedge = type === GARDEN && border < 0.6, high = kind === BuildingKind.WORKS ? 2.1 : hedge ? 0.8 + border : 0.55 + border * 0.6, deep = hedge ? 0.7 : 0.18;
        const gate = (random() - 0.5) * (long - 6), at = space - deep / 2 - 0.05;
        for (const [from, to] of [[-long / 2, gate - 1.8], [gate + 1.8, long / 2]]) {
          if (to - from > 1) this.wall(place(at, from), place(at, to), deep, high, hedge ? HEDGE : PLAIN, paint, seed, 0.1);
        }
      }
      if (type === CAR_PARK && space > 4.7 && (k % 2 === 0) === W > D) {
        // The shader paints a line between two cars every 2.5 metres from the middle of the yard
        for (let n = -Math.floor(long / 5); n <= long / 5; n++) {
          if (Math.abs(n * 2.5) > long / 2 - 1.3 || random() > 0.62) continue;
          const at = place(space - 2.9, n * 2.5);
          this.car(at.x, at.y, at.z, Math.atan2(nx, nz) + (random() < 0.5 ? Math.PI : 0), random);
        }
      } else if (space >= 3 && type !== CAR_PARK) {
        const count = Math.max(1, Math.floor(long / 8));
        for (let n = 0; n < count; n++) {
          if (random() > (type === GARDEN ? 0.62 : 0.3)) continue;
          const at = place(Math.max(space * 0.6, 1.9), ((n + 0.25 + random() * 0.5) / count - 0.5) * long);
          this.tree(pick(GARDEN_TREES, random()), at, 0.42 + random() * 0.38);
        }
      }
    });
  }

  /** A place `out` metres beyond the edge of the D-100, on the ground. */
  private spot({ s, d, way }: Edge, out: number): Spot {
    const p = this.site.strand.point(s, d + way * out, 0, { x: 0, y: 0, z: 0 });
    const land = this.site.height(p.x, p.z);
    // The strip right beside the road falls away from it
    p.y = out < 9 ? Math.max(land, p.y - (out < 3 ? 0.05 + Math.max(0, out - 0.9) * 0.129 : 0.32 + (out - 3) * 0.347)) : land;
    return p;
  }

  /** What grows and stands between the D-100 and the first street or house beside it. */
  verge(way: 1 | -1, from: number, to: number, random: () => number) {
    const { strand, plan, map } = this.site;
    const edges: Edge[] = [];
    const steps = Math.max(1, Math.round((to - from) / STEP));
    for (let i = 0; i <= steps; i++) {
      const s = from + ((to - from) * i) / steps, row = strand.row(s);
      const d = way > 0 ? row.right : OPPOSING_OUTER;
      const other = map.besideOther(s);
      const shut = (way < 0 && !row.opposing) || (way > 0 ? row.openRight || row.platform : row.openLeft) > 0 || row.bridge || !!row.tunnel
        || map.meta.over.some(([at, , wide]) => Math.abs(at - s) < wide / 2 + 9) || map.places.some((place) => Math.abs(place.s - 30 - s) < 13 || Math.abs(place.s + 260 - s) < 13 || Math.abs(place.s - 1000 - s) < 8);
      let free = 0;
      for (let out = 2.2; out < 44 && !shut; out += 1.5) {
        const p = strand.point(s, d + way * out, 0, { x: 0, y: 0, z: 0 });
        if (plan.at(p.x, p.z) || (other && map.inOther(p.x, p.z, 1.5))) break;
        free = out;
      }
      edges.push({ s, d, free, way });
    }
    for (let i = 0; i < edges.length - 1;) {
      const size = rough(edges[i].free), most = 5 + Math.floor(random() * 9);
      let n = 0, least = edges[i].free;
      while (least && n < most && i + n + 1 < edges.length && edges[i + n + 1].free && rough(edges[i + n + 1].free) >= size) {
        n++;
        least = Math.min(least, edges[i + n].free);
      }
      if (n >= 2) this.strip(edges.slice(i, i + n + 1), least, size, random);
      i += Math.max(1, n);
    }
  }

  private strip(edges: Edge[], least: number, size: number, random: () => number) {
    const r = random(), length = edges[edges.length - 1].s - edges[0].s;
    if (size === 0) {
      if (r < 0.5) this.hedge(edges, 1.45, random);
      else if (r < 0.78) this.bushes(edges, 1.5, 2.6, random);
      return;
    }
    const middle = edges[edges.length >> 1], road = this.site.strand.point(middle.s, middle.d, 0, { x: 0, y: 0, z: 0 }).y;
    const back = Math.min(least - 0.6, 17), rise = Math.min(...edges.map((edge) => this.spot(edge, back).y)) - road;
    if (size === 1) {
      if (rise > 1.5 && least > 7 && r < 0.75) this.terrace(edges, 3.2, back, random);
      else if (r < 0.14) this.noiseWall(edges, 2.8, random);
      else {
        if (r < 0.62) this.row(edges, Math.min(4.2, least * 0.6), random);
        if (r > 0.4) this.hedge(edges, 1.6, random);
        if (r > 0.75) this.bushes(edges, Math.min(3.6, least * 0.7), 3.2, random);
      }
      return;
    }
    if (rise > 1.4 && r < 0.8) this.terrace(edges, 3.4, back, random);
    else if (Math.abs(rise) < 1.8 && length > 23 && least > 17 && r < 0.3) this.carPark(edges, least, random);
    else {
      if (r < 0.62) this.hedge(edges, 1.6, random);
      this.grove(edges, least, 0.55 + random() * 0.8, random);
      if (r > 0.75) this.bushes(edges, 2.4, 2.8, random);
    }
  }

  private hedge(edges: Edge[], out: number, random: () => number) {
    const paint = pick(LEAVES, random()), seed = random(), high = 0.75 + random() * 0.5;
    for (let i = 1; i < edges.length; i++) this.wall(this.spot(edges[i - 1], out), this.spot(edges[i], out), 0.95, high, HEDGE, paint, seed);
  }

  private bushes(edges: Edge[], out: number, gap: number, random: () => number) {
    for (let i = 1; i < edges.length; i++) {
      const count = Math.round(STEP / gap);
      for (let k = 0; k < count; k++) {
        const t = (k + random() * 0.6) / count;
        const edge = { ...edges[i], s: edges[i - 1].s + (edges[i].s - edges[i - 1].s) * t };
        this.tree('shrub', this.spot(edge, out + (random() - 0.5) * 0.9), 0.8 + random() * 0.7);
      }
    }
  }

  /** Trees at even distances, as the city plants them. */
  private row(edges: Edge[], out: number, random: () => number) {
    const name = pick(ROW_TREES, random()), gap = name === 'cypress' ? 5.5 : 10, size = 0.5 + random() * 0.3;
    const first = edges[0].s, last = edges[edges.length - 1].s;
    for (let s = first + gap / 2; s < last; s += gap) this.tree(name, this.spot({ ...edges[0], s }, out), size * (0.88 + random() * 0.24));
  }

  private grove(edges: Edge[], least: number, density: number, random: () => number) {
    const { plan } = this.site;
    const names = pick(PARK_TREES, random()), first = edges[0].s, length = edges[edges.length - 1].s - first;
    const deep = Math.min(least, 34) - 3.5;
    for (let n = Math.round((length * deep * density) / 62); n > 0; n--) {
      const p = this.spot({ ...edges[0], s: first + random() * length }, 4 + random() * deep);
      if (plan.free(p.x, p.z, 1.6)) this.tree(random() < 0.25 ? 'shrub' : pick(names, random()), p, 0.6 + random() * 0.5);
    }
  }

  /** Where the land rises the road was cut into it: a wall holds the ground, with a garden on top and often plants all over it. */
  private terrace(edges: Edge[], front: number, back: number, random: () => number) {
    const seed = random(), green = random() < 0.6, paint = pick(LEAVES, random()), names = pick(PARK_TREES, random());
    for (let i = 1; i < edges.length; i++) {
      const pair = [edges[i - 1], edges[i]], middle = (front + back) / 2;
      const road = this.site.strand.point(pair[0].s, pair[0].d, 0, { x: 0, y: 0, z: 0 }).y;
      const top = clamp(Math.min(...pair.map((edge) => this.spot(edge, back).y)) + 0.05, road + 1, road + 5.6);
      const [p, q] = pair.map((edge) => ({ ...this.spot(edge, middle), y: road - 1.5 }));
      const { facades, origin } = this.site;
      facades.add((p.x + q.x) / 2 - origin.x, road - 1.5, (p.z + q.z) / 2 - origin.z, Math.atan2(q.x - p.x, q.z - p.z), back - front, top - road + 1.5, Math.hypot(q.x - p.x, q.z - p.z) + 0.3,
        YARD, 0x8f8a80, seed, 0, -1.5, GARDEN, 0, 0);
      if (green) {
        const [a, b] = pair.map((edge) => ({ ...this.spot(edge, front - 0.1), y: road - 0.7 }));
        this.wall(a, b, 0.34, top - road + 0.62, IVY, paint, seed, 0, 1);
      }
      for (let n = back - front > 7 ? 2 : 1; n > 0; n--) {
        if (random() > 0.72) continue;
        const at = this.spot({ ...pair[0], s: pair[0].s + random() * STEP }, front + 1.2 + random() * (back - front - 1.5));
        this.tree(random() < 0.35 ? 'shrub' : pick(names, random()), { ...at, y: top }, 0.5 + random() * 0.42);
      }
    }
  }

  /** Panels that keep the noise of the road from the houses. */
  private noiseWall(edges: Edge[], out: number, random: () => number) {
    const paint = pick(PANELS, random()), seed = random(), high = 2.6 + random() * 0.9;
    edges.forEach((edge, i) => {
      const p = this.spot(edge, out);
      if (i) this.wall(this.spot(edges[i - 1], out), p, 0.14, high, SHED, paint, seed, 0.5, 1);
      this.wall({ ...p, z: p.z - 0.13 }, { ...p, z: p.z + 0.13 }, 0.26, high + 0.15, PLAIN, 0x74797b, seed);
    });
  }

  /** A level car park between the road and the town. */
  private carPark(edges: Edge[], least: number, random: () => number) {
    const { strand, facades, origin, plan } = this.site;
    const used = edges.slice(0, 8), first = used[0], last = used[used.length - 1];
    const long = last.s - first.s - 3, deep = Math.min(least - 3.2, 16.4), out = 2.9 + deep / 2;
    if (deep < 10.5) return;
    const s = (first.s + last.s) / 2, p = strand.point(s, first.d + first.way * out, 0, { x: 0, y: 0, z: 0 }), heading = strand.route.getHeading(s);
    const top = strand.point(s, first.d, 0, { x: 0, y: 0, z: 0 }).y - 0.3, turn = Math.PI / 2 - heading;
    facades.add(p.x - origin.x, top - BELOW, p.z - origin.z, turn, long, BELOW, deep, YARD, 0x8f8a80, random(), 0, -BELOW, CAR_PARK, 0, 1);
    plan.box(p.x, p.z, turn, long, deep, YARD_GROUND);
    this.hedge(used, 1.7, random);
    const c = Math.cos(turn), n = Math.sin(turn);
    for (const side of deep > 15 ? [-1, 1] : [first.way]) {
      for (let k = -Math.floor(long / 5); k <= long / 5; k++) {
        if (Math.abs(k * 2.5) > long / 2 - 1.3 || random() > 0.66) continue;
        const a = k * 2.5, b = side * (deep / 2 - 2.9);
        this.car(p.x + a * c + b * n, top, p.z - a * n + b * c, turn + (random() < 0.5 ? Math.PI : 0), random);
      }
    }
  }
}

import { wide } from '../core/lanes';
import { Group, Mesh, Vector3, type Material } from 'three';
import { clamp, hash01, smoothstep } from '../core/math';
import { Builder, type Point2 } from '../render/Builder';
import { ORDER } from '../render/shared';
import { BUS_STOPS, KERB, PLATFORM_DEPTH, type BusStop } from '../sim/busStops';
import { BLOCK_LENGTH, BuildingKind, FRONTAGE, SEA_Y, type Building, type D100Map } from '../sim/d100';
import { BANDS, FLATS, GLASS, PLAIN, STONE } from './facade';
import { layered, thinGeometry } from './detail';
import { districtAt } from './districts';
import { Facades, Houses } from './houses';
import { drawStop } from './busStop';
import { drawToll } from './tollPlaza';
import { drawRoadside } from './motorwayDetails';
import { bosphorusBridge, onBosphorusBridge } from './bosphorus';
import type { FixedPlant } from './Forest';
import { Grounds } from './grounds';
import { parkedCar } from './parked';
import { Plan, walkOf } from './plan';
import { FIRST_LAMP, MAIN_STREET, MOUTH, SIDE_STREET, STREET_LAMPS, StreetSurface } from './streets';
import type { IstanbulSigns } from './istanbulSigns';
import type { Ground, Land } from './Land';
import { MEDIAN_D, OPPOSING_OUTER, type Strand } from './RoadNetwork';
import type { Place } from './RoadPath';
import { LandWalls } from './landWalls';
import { FarShore } from './shores';
import { randomFrom } from './noise';
import { SignBuilder, type SignCell } from './signs';

const STEEL = { color: 0x8d949a, rough: 0.45, metal: 0.8 };
const CONCRETE = { color: 0xa19d94, rough: 0.9, grain: 1 };
const ASPHALT = { color: 0x35363a, rough: 0.95, grain: 0.6 };
/** Our edge of the road, where it has no extra lanes. */
const ROAD_RIGHT = 10.3;
const POST = { color: 0x6f767b, rough: 0.5, metal: 0.3 };
const STREET_LIGHT = { color: 0xffc27a, rough: 0.5, glow: -9 };
const STONE_PALE = { color: 0xcfc7b6, rough: 0.85, grain: 1 };
const LEAD = { color: 0x6f7a80, rough: 0.45, metal: 0.55 };

const TOWER_WALLS = { walls: [GLASS, BANDS, STONE], colors: [0xb9bcbc, 0xa9b0b4, 0xcfccc4, 0x9ba3a8, 0xc2bdb2] };
/** Tinted glass reflects the sky, so it needs less colour of its own. */
const TINTS = [0x5f7f92, 0x6f8790, 0x4a6677, 0x7a8c8e, 0x53707c];
/** Tall blocks of flats, as in every newer part of the city. */
const FLAT_WALLS = { walls: [FLATS, FLATS, FLATS, BANDS], colors: [0xe6e2d8, 0xd9d2c4, 0xc9cdd0, 0xe0c9a8, 0xb9a48f] };
/** The two tallest masts of the city are drawn as what they are. */
const CAMLICA = 355, MASTS = 230;
/** Where the road is highest over the Golden Horn. */
const GOLDEN_HORN = 46500;
/** Up to here the way to the motorway runs through the city; beyond, houses are like those at the far end of the D-100. */
const LINK_END = 22000, VILLAGES = 112000;

export interface RealMaterials {
  facade: Material;
  prop: Material;
  street: Material;
}

type Point = [number, number, number];

/** A straight beam from `p` to `q`, `width` across and `thick` deep, whose top runs through both points. */
function slab(b: Builder, p: Point, q: Point, width: number, thick: number) {
  const dx = q[0] - p[0], dz = q[2] - p[2];
  const length = Math.hypot(dx, dz) || 1;
  const ox = (-dz / length) * width / 2, oz = (dx / length) * width / 2;
  const at = ([x, y, z]: Point, side: number, down: number): Point => [x + ox * side, y - down, z + oz * side];
  const [a, c, d, e] = [at(p, 1, 0), at(q, 1, 0), at(q, -1, 0), at(p, -1, 0)];
  const [f, g, h, i] = [at(p, 1, thick), at(q, 1, thick), at(q, -1, thick), at(p, -1, thick)];
  b.face(a, c, d, e);
  b.face(i, h, g, f);
  b.face(f, g, c, a);
  b.face(h, i, e, d);
  b.face(i, f, a, e);
  b.face(g, h, d, c);
}

const mid = (p: Point, q: Point, up: number): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + up, (p[2] + q[2]) / 2];

function drawMosque(b: Builder, { w, d, h }: Building, seed: number) {
  const size = Math.min(w, d);
  const wall = h * 0.62;
  const r = size * 0.4;
  b.use(STONE_PALE).at(0, wall / 2 - 1.5, 0, () => b.box(w, wall + 3, d, 0.2));
  b.at(0, wall, 0, () => b.box(w * 1.03, 0.5, d * 1.03, 0.1));
  const dome = (radius: number, drum: number) => {
    b.use(STONE_PALE).lathe([[radius * 1.04, 0], [radius * 1.04, drum]], 20, true);
    b.use(LEAD).lathe(Array.from({ length: 9 }, (_, k): Point2 => {
      const t = (k / 8) * Math.PI / 2;
      return [Math.cos(t) * radius, drum + Math.sin(t) * radius * 0.86];
    }), 20);
  };
  b.at(0, wall, 0, () => {
    dome(r, size * 0.13);
    b.use({ color: 0xd8b04a, rough: 0.3, metal: 0.9 }).at(0, size * 0.13 + r * 0.84, 0, () => b.post(0.12, 0.04, 2.2, 6));
  });
  if (size > 15) {
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.at(x * w * 0.38, wall, z * d * 0.38, () => dome(size * 0.1, size * 0.04));
  }
  // Pointed windows that glow in the evening
  b.use({ color: 0xffdf9e, rough: 0.4, glow: -1.6 });
  for (const side of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      b.at(k * w * 0.17, wall * 0.6, side * (d / 2 + 0.02), () => b.box(w * 0.055, wall * 0.36, 0.06));
      b.at(side * (w / 2 + 0.02), wall * 0.6, k * d * 0.17, () => b.box(0.06, wall * 0.36, d * 0.055));
    }
  }
  const count = size > 34 ? 4 : size > 20 ? 2 : 1;
  const tall = Math.min(62, 17 + size * 1.05 + seed * 5);
  const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let k = 0; k < count; k++) {
    const thick = Math.min(1.7, 0.75 + size * 0.02);
    b.at(corners[k][0] * (w / 2 + thick * 0.6), 0, corners[k][1] * (d / 2 + thick * 0.6), () => {
      b.use(STONE_PALE).at(0, -1.5, 0, () => b.box(thick * 2.5, tall * 0.2 + 3, thick * 2.5, 0.1));
      b.lathe([[thick, tall * 0.1], [thick * 0.86, tall * 0.66], [thick * 1.7, tall * 0.7], [thick * 1.7, tall * 0.72], [thick * 0.76, tall * 0.72], [thick * 0.7, tall * 0.87]], 14, true);
      b.use(LEAD).lathe([[thick * 0.92, tall * 0.87], [0, tall]], 14, true);
      b.use({ color: 0xbfe6d0, rough: 0.4, glow: -3 }).at(0, tall * 0.735, 0, () => b.lathe([[thick * 1.72, 0], [thick * 1.72, 0.16]], 14, true));
    });
  }
}

/** The buildings, bridges and signs along one stretch of the real road. */
export class IstanbulBlock {
  readonly group = new Group();
  trees: FixedPlant[] = [];
  private readonly props = new Builder();
  /** What is only worth drawing nearby. */
  private readonly small = new Builder();
  private readonly pavement = new StreetSurface();
  private readonly boards = new SignBuilder();
  private readonly origin = new Vector3();
  private readonly spotted: Place = { s: 0, d: 0 };
  private readonly edge = { x: 0, y: 0, z: 0 };
  private readonly ground: Ground = { height: 0, offRoad: 0, biome: [0, 0, 0, 0], urban: 0, d: 0, s: 0 };
  /** What is left to be made, and when the present part of it was begun. */
  private readonly work: Iterator<void>;
  private began = 0;
  /** A bus stop whose side road reaches into this stretch. */
  private readonly stop: BusStop | null;

  constructor(
    readonly strand: Strand, private readonly map: D100Map, private readonly land: Land, private readonly signs: IstanbulSigns,
    readonly from: number, private readonly to: number, private readonly materials: RealMaterials
  ) {
    const middle = strand.path.frame((from + to) / 2);
    this.origin.set(middle.x, 0, middle.z);
    this.group.position.copy(this.origin);
    this.stop = strand.route.stopNear((from + to) / 2, (to - from) / 2);
    this.work = this.build();
  }

  /** Makes the next part. All at once would make the picture stutter. Returns whether that was the last. */
  advance() {
    this.began = performance.now();
    return this.work.next().done === true;
  }

  /** Whether this part has taken its time, so that the rest has to wait for the next frame. */
  private get late() {
    return performance.now() - this.began > 1.5;
  }

  private * build(): Generator<void> {
    const { map, materials, signs, from, to } = this;
    const block = Math.floor(from / BLOCK_LENGTH + 1e-6);
    const random = randomFrom(block * 7919 + 17);
    const plan = Plan.around(map, this.strand, from, to), here = map.where((from + to) / 2);
    yield;
    const facades = new Facades(), houses = new Houses(facades, this.props, this.small, districtAt(here.raw.motorway && here.s > LINK_END ? VILLAGES : here.s));
    const { strand, small, origin } = this;
    const grounds = new Grounds({ strand, map, plan, facades, small, origin, height: (x, z) => this.height(x, z) });
    this.trees = grounds.trees;
    const f = this.strand.path.frame((from + to) / 2), cos = Math.cos(f.heading), sin = Math.sin(f.heading);
    for (const building of map.buildings(block)) {
      this.building(houses, grounds, building, (building.x - f.x) * cos + (building.z - f.z) * sin, cos, sin, random);
      if (this.late) yield;
    }
    for (const way of [1, -1] as const) {
      grounds.verge(way, from, to, random);
      if (this.late) yield;
    }
    const mesh = facades.build(materials.facade);
    if (mesh) this.group.add(mesh);
    yield;
    yield* this.streets(block, random);
    this.ownBridge();
    this.mouths();
    yield;
    map.stops.forEach((stop) => {
      if (stop.s > from - 60 && stop.s < to + 60) {
        drawStop(stop, signs.stop(BUS_STOPS.findIndex(({ name }) => name === stop.name)), { from, to, props: this.props, small, boards: this.boards, place: (s, d, up) => this.place(s, d, up), heading: (s) => strand.route.getHeading(s) });
      }
    });
    for (const gate of map.tolls) {
      const { s: at, entry, index } = gate;
      this.when(at, () => drawToll(gate, { name: signs.toll(4 + index), lane: signs.toll(3) }, { from, to, props: this.props, small, boards: this.boards, place: (s, d, up) => this.place(s, d, up), heading: (s) => strand.route.getHeading(s) }));
      this.when(at - 1000, (s) => this.gantry(s, signs.toll(0), signs.toll(2)));
      this.when(at - 340, (s) => this.gantry(s, signs.toll(1), signs.toll(entry ? 2 : 1)));
    }
    for (const [s, turn, width, own] of map.meta.over) if (!own && s >= from && s < to) this.overpass(s, turn, width);
    map.places.forEach((place) => {
      const i = place.sign;
      this.when(place.s - 1000, (s) => this.gantry(s, signs.exit(i), signs.beyond(i)));
      this.when(place.s - 30, (s) => this.nameBoard(s, signs.name(i)));
      if (i < map.raw.places.length - 1) this.when(place.s + 260, (s) => this.nameBoard(s, signs.distances(i)));
    });

    for (const { from: end, joins, over } of map.turnings) if (!over) {
      this.when(end - 1000, (s) => this.gantry(s, signs.turning(0), signs.turning(0)));
      this.when(end - 330, (s) => this.gantry(s, signs.turning(1), signs.turning(1)));
      if (!joins) this.when(end - 36, (s) => this.nameBoard(s, signs.turning(1)));
    }
    for (const branch of map.branches) {
      const { s: fork, exit: { id } } = branch;
      const exitS = fork - 40;
      if (exitS < from - 200 || exitS > to + 1100) continue;
      this.when(exitS - 1000, (s) => this.gantry(s, signs.link(id, 0), signs.link(id, 1)));
      this.when(exitS - 375, (s) => this.gantry(s, signs.link(id, 2), signs.link(id, 1)));
      this.when(exitS - 45, (s) => this.gantry(s, signs.link(id, 2), id === 'kurtkoy' ? signs.distances(1) : signs.link(id, 1)));
      // On the strip between the two, as soon as there is room for it
      if (fork < to && fork > from - 300) this.when(fork + branch.split.nose + 16, (s) => this.nameBoard(s, signs.link(id, 2)));
    }

    drawRoadside({
      strand, map, from, to, signs, small, props: this.props, boards: this.boards, place: (s, d, up) => this.place(s, d, up),
      isTaken: (s) => [-8, 8].some((k) => map.bridgeAt(s + k) || map.tunnelAt(s + k)) || map.turnAt(s) !== null || strand.route.gateNear(s, 70) !== null || !!strand.route.isNearInterchange(s, 200, 500)
        || strand.row(s).platform > 0 || strand.row(s).openRight > 0 || map.meta.over.some(([at]) => Math.abs(at - s) < 26) || this.inExit(s)
    });
    yield;
    if (this.props.vertexCount + this.small.vertexCount) {
      const { geometry, ends } = layered([this.props, this.small]);
      const things = new Mesh(geometry, materials.prop);
      if (this.small.vertexCount) thinGeometry(things, [ends[0], ends[1]]);
      this.addMesh(things, true, ORDER.prop);
    }
    if (!this.pavement.isEmpty) this.addMesh(new Mesh(this.pavement.build(), materials.street), false, ORDER.road);
    if (!this.boards.isEmpty) this.addMesh(new Mesh(this.boards.build(), signs.material), false, ORDER.prop);
  }

  /** Whether an exit runs right beside the road here. */
  private inExit(s: number) {
    const { map, strand } = this;
    return map.besideOther(s) && [strand.row(s).right + 2.5, OPPOSING_OUTER - 2.5].some((d) => {
      const { x, z } = strand.point(s, d, 0, { x: 0, y: 0, z: 0 });
      return map.inOther(x, z, 1);
    });
  }

  private addMesh(mesh: Mesh, casts: boolean, order: number) {
    mesh.renderOrder = order;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private when(s: number, draw: (s: number) => void) {
    if (s >= this.from && s < this.to) draw(s);
  }

  private height(x: number, z: number) {
    return this.land.ground(x, z, this.land.near(x, z, 1), 0, this.ground).height;
  }

  /** @param d how far to the right of the road it stands; `cos` and `sin` are of the way the road goes */
  private building(houses: Houses, grounds: Grounds, building: Building, d: number, cos: number, sin: number, random: () => number) {
    const { x, z, turn, kind } = building;
    const y = this.height(x, z);
    if (y < SEA_Y - 0.4 || this.land.boxPaved(x, y, z, turn, building.w, building.d, 0.5)) return;
    const px = x - this.origin.x, pz = z - this.origin.z;
    grounds.yard(building, y, Math.abs(d > -8 ? d - 10 : d + 26), random);
    if (kind === BuildingKind.MOSQUE) {
      const seed = random();
      this.props.at(px, y, pz, (b) => drawMosque(b, building, seed), 0, turn);
      return;
    }
    const way = d > -8 ? -1 : 1;
    houses.add(building, px, y, pz, Math.abs(d > -8 ? d - 10 : d + 26), cos * way, sin * way, random);
  }

  private place(s: number, d: number, up: number): Point {
    const p = this.strand.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - this.origin.x, p.y, p.z - this.origin.z];
  }

  /** The real streets around the D-100, laid on the land. */
  private * streets(block: number, random: () => number): Generator<void> {
    const { map, land, origin, pavement, props, small } = this;
    const { path } = this.strand;
    const LIFT = 0.24;
    const middle = path.frame((this.from + this.to) / 2);
    const cos = Math.cos(middle.heading), sin = Math.sin(middle.heading);
    for (const street of map.streetsAt(block)) {
      if (this.late) yield;
      const { width, main, bridge, points } = street;
      const last = points.length / 2 - 1;
      // Places every few metres, so the street follows the ground
      const rows: { x: number; z: number; ox: number; oz: number; along: number }[] = [];
      let along = 0;
      for (let p = 0; p < last; p++) {
        const ax = points[p * 2], az = points[p * 2 + 1], dx = points[p * 2 + 2] - ax, dz = points[p * 2 + 3] - az;
        const length = Math.hypot(dx, dz);
        if (length < 0.4) continue;
        // The land is steepest right beside the D-100
        const aside = Math.abs((ax + dx / 2 - middle.x) * cos + (az + dz / 2 - middle.z) * sin);
        const parts = Math.max(1, Math.round(length / (aside < 90 ? 6 : 13)));
        for (let i = 0; i < parts + (p === last - 1 ? 1 : 0); i++) {
          const t = i / parts;
          rows.push({ x: ax + dx * t, z: az + dz * t, ox: -dz / length, oz: dx / length, along: along + length * t });
        }
        along += length;
      }
      if (rows.length < 2) continue;
      // Edges meet halfway where the street turns
      for (let i = rows.length - 1; i > 0; i--) {
        const row = rows[i], before = rows[i - 1];
        const x = row.ox + before.ox, z = row.oz + before.oz, size = Math.hypot(x, z);
        if (size > 0.8) {
          const stretch = Math.min(1.4, 2 / size) / size;
          row.ox = x * stretch;
          row.oz = z * stretch;
        }
      }
      const center = rows[rows.length >> 1];
      const samples = land.near(center.x, center.z, along / 2 + 12);
      const off = (x: number, z: number) => (x - middle.x) * cos + (z - middle.z) * sin;
      const near = Math.abs(off(center.x, center.z)) < 230;
      const rise = bridge ? Math.min(6.2, along * 0.07) : 0;
      const half = width / 2;
      const spot = ({ x, z, ox, oz, along: at }: (typeof rows)[number], d: number, up: number): Point => {
        const px = x + ox * d, pz = z + oz * d;
        const y = bridge ? land.ground(x, z, samples, 0, this.ground).height : land.ground(px, pz, samples, 0, this.ground).height;
        const arch = bridge ? Math.min(1, Math.min(at, along - at) / Math.max(1, along * 0.3)) * rise : 0;
        const top = Math.max(y, SEA_Y + (bridge ? 3 : 0.6)) + LIFT + arch;
        return [px - origin.x, this.beside(top, px, pz) + up, pz - origin.z];
      };
      const walk = near && !bridge ? walkOf(street) : 0, kind = main ? MAIN_STREET : SIDE_STREET;
      const look = Math.floor(hash01(points[0] * 0.37 + points[1] * 0.11) * 16);
      const nearS = (this.from + this.to) / 2;
      /** Whether another street takes up this place beside the middle of ours. */
      const taken = (row: (typeof rows)[number], d: number, margin: number) => map.onStreet(row.x + row.ox * d, row.z + row.oz * d, nearS, margin, street);
      let before: { edge: Point[]; road: number[]; outer: number[] } | null = null;
      let lastRow = rows[0];
      for (const row of rows) {
        const d = off(row.x, row.z);
        // Bridges over the D-100 come with their own ramps
        if (bridge && d > -76 && d < 60) {
          before = null;
          continue;
        }
        // The road lies a little above the pavements, so that they do not cross it at corners
        const edge = [spot(row, -half, 0.05), spot(row, half, 0.05)];
        if (!bridge && Math.abs(d) < 90) {
          // Never lower than the land under its middle
          const rise = Math.min(2.5, spot(row, 0, 0.05)[1] - (edge[0][1] + edge[1][1]) / 2);
          if (rise > 0) for (const p of edge) p[1] += rise;
        }
        const open = half < 2.9 || !taken(row, 0, 1) ? 1 : 0;
        const corner = (p: Point, across: number) => pavement.point(p, across, row.along, half, kind, open, look);
        const now = {
          edge, road: [corner(edge[0], -half), corner(edge[1], half)],
          outer: walk ? [corner(spot(row, -half - walk, 0), -half - walk), corner(spot(row, half + walk, 0), half + walk)] : []
        };
        if (before) {
          pavement.quad(before.road[0], before.road[1], now.road[1], now.road[0]);
          if (walk) {
            // Pavements stop where streets meet
            const between = { ...row, x: (row.x + lastRow.x) / 2, z: (row.z + lastRow.z) / 2 };
            const free = (d: number) => ![row, between, lastRow].some((at) => taken(at, d, 0.2));
            if (free(-half - walk * 0.6)) pavement.quad(before.outer[0], before.road[0], now.road[0], now.outer[0]);
            if (free(half + walk * 0.6)) pavement.quad(before.road[1], before.outer[1], now.outer[1], now.road[1]);
          }
          if (bridge) slab(props.use(CONCRETE), mid(before.edge[0], before.edge[1], -0.05), mid(edge[0], edge[1], -0.05), width + 0.8, 0.9);
        }
        before = now;
        lastRow = row;
      }
      if (bridge) continue;
      let lamp = FIRST_LAMP, tree = 4 + random() * 8;
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i], past = rows[i - 1];
        const d = off(row.x, row.z);
        // Nothing may stick up through a viaduct
        const under = d > -29 && d < 13.5;
        while (row.along >= lamp) {
          // Where the shader has its pool of light
          const t = clamp((lamp - past.along) / (row.along - past.along || 1), 0, 1);
          const at = { ...row, x: past.x + (row.x - past.x) * t, z: past.z + (row.z - past.z) * t, along: lamp };
          lamp += STREET_LAMPS;
          if (under || Math.abs(d) > 230 || taken(at, half + 0.7, 0.5) || this.inBay(at.x + at.ox * (half + 0.7), at.z + at.oz * (half + 0.7), 0.8)) continue;
          const [x, y, z] = spot(at, half + 0.7, 0), high = main ? 7.6 : 5.4;
          if (land.paved(x + origin.x, y, z + origin.z, 0.6)) continue;
          if (Math.abs(d) < 160) (main ? props : small).use(POST).at(x, y, z, (b) => b.post(0.09, 0.055, high, main ? 6 : 5));
          (main ? props : small).use(STREET_LIGHT).at(x - row.ox * 0.9, y + high, z - row.oz * 0.9, (b) => b.box(0.5, 0.14, 0.5));
        }
        if (walk && Math.abs(d) < 170 && row.along > tree && !under) {
          tree = row.along + 9 + random() * 14;
          const side = random() < 0.5 ? 1 : -1, at = side * (half + walk - 0.6);
          if (random() < (main ? 0.6 : 0.34) && !taken(row, at, 1) && !this.inBay(row.x + row.ox * at, row.z + row.oz * at, 1)) {
            const [x, y, z] = spot(row, at, 0);
            this.trees.push({ x: x + origin.x, y, z: z + origin.z, name: random() < 0.7 ? 'oak' : 'birch', size: 0.36 + random() * 0.2 });
          }
        }
        if (!main && !under && Math.abs(d) < 170 && !taken(row, 0, 2.5)) {
          for (const side of half > 2.4 ? [1, -1] : [1]) {
            if (random() > (Math.abs(d) < 90 ? 0.36 : 0.3) || this.inBay(row.x + row.ox * side * (half - 0.95), row.z + row.oz * side * (half - 0.95), 1.6)) continue;
            const [x, y, z] = spot(row, side * (half - 0.95), 0);
            if (land.paved(x + origin.x, y, z + origin.z, 2.6)) continue;
            small.at(x, y, z, (b) => parkedCar(b, random), 0, Math.atan2(-row.oz, row.ox) + (random() < 0.5 ? Math.PI : 0));
          }
        }
      }
    }
  }

  /** Whether the side road of a bus stop, or its platform, takes up this place. */
  private inBay(x: number, z: number, margin: number) {
    if (!this.stop) return false;
    const { s, d } = this.strand.path.locate(x, z, (this.from + this.to) / 2, this.spotted);
    return this.covers(s, d, margin);
  }

  private covers(s: number, d: number, margin: number) {
    if (d < 9 || d > 26 || !this.strand.route.stopNear(s)) return false;
    const row = this.strand.row(s);
    return d < wide(row.platform ? KERB + PLATFORM_DEPTH : row.right) + margin;
  }

  /** Streets right beside the D-100 lie as high as it does, and come down to the land further out. */
  private beside(y: number, x: number, z: number) {
    const { path } = this.strand;
    // The land may have measured from another road, so that it cannot tell where on this one it is
    const place = path.locate(x, z, (this.from + this.to) / 2, this.spotted);
    const right = place.d > -8;
    const out = right ? place.d - wide(ROAD_RIGHT) : wide(OPPOSING_OUTER) - place.d;
    if (out > 19 || out < 0 || this.map.bridgeAt(place.s)) return y;
    const { x: px, y: level, z: pz } = path.point(place.s, place.d, -0.08, this.edge);
    if (Math.abs(px - x) + Math.abs(pz - z) > 1) return y;
    // ... and run on underneath the side road of a bus stop
    if (right && this.stop && this.covers(place.s, place.d, 0)) return level - 0.25;
    return level + (y - level) * smoothstep(9.5, 19, out);
  }

  /** The asphalt between the D-100 and the streets that join it. */
  private mouths() {
    const { strand, pavement } = this;
    for (const side of [1, -1] as const) {
      let before: { open: number; corners: number[] } | null = null;
      const steps = Math.max(1, Math.round((this.to - this.from) / 4));
      for (let i = 0; i <= steps; i++) {
        const s = this.from + ((this.to - this.from) * i) / steps;
        const row = strand.row(s);
        const open = side > 0 ? row.openRight : row.openLeft;
        const edge = side > 0 ? row.right : OPPOSING_OUTER;
        const at = (out: number): Point => this.place(s, edge + side * out, -0.08 * Math.min(1, Math.max(0, out) / FRONTAGE) + 0.004);
        const now = { open, corners: [-0.25, Math.max(open, 0.05) / 2, Math.max(open, 0.05)].map((out) => pavement.point(at(out), out, s, open, MOUTH)) };
        if (before && (open || before.open)) {
          for (let k = 0; k < 2; k++) {
            const [p, q, r, t] = [before.corners[k], before.corners[k + 1], now.corners[k + 1], now.corners[k]];
            if (side > 0) pavement.quad(p, q, r, t);
            else pavement.quad(q, p, t, r);
          }
        }
        before = now;
      }
    }
  }

  /** What holds the road up where it is a bridge itself. */
  private ownBridge() {
    const { strand, map, props: b } = this;
    const STEP = 6;
    const rows: number[] = [];
    const flush = () => {
      if (rows.length > 1) {
        // A ramp has only our direction
        const left = map.turnAt(rows[0]) ? -11.2 : -27.2;
        const outline: Point2[] = [[left, 0.9], [left, -1.1], [left + 6.2, -2.6], [4, -2.6], [11.6, -1.1], [11.6, 0.9]];
        const list = [...rows];
        b.use(CONCRETE).sweep(outline, list.length, (i, x, y) => this.place(list[i], x, y));
        b.sweep([...outline].reverse(), list.length, (i, x, y) => this.place(list[i], x + (x < 0 ? 0.35 : -0.35) * (y > 0 ? 1 : 0), y));
      }
      rows.length = 0;
    };
    for (let s = this.from; s <= this.to + 0.01; s += STEP) {
      if (map.bridgeAt(s) && !onBosphorusBridge(map, s)) rows.push(s);
      else flush();
    }
    flush();
    for (let s = Math.ceil(this.from / 4) * 4; s < this.to; s += 4) if (onBosphorusBridge(map, s)) this.railing(s);
    const [a, z] = map.meta.bosphorus ?? [Infinity, Infinity];
    for (let s = Math.ceil(this.from / 48) * 48; s < this.to; s += 48) {
      if (!map.bridgeAt(s) || (s > a + 10 && s < z - 10)) continue;
      const f = strand.path.frame(s);
      for (const d of map.turnAt(s) ? [0] : [-20, 3]) {
        const p = strand.point(s, d, -2.4, { x: 0, y: 0, z: 0 });
        if (map.turnAt(s) && map.inRoad(p.x, p.z, s)) continue;
        const foot = Math.max(this.height(p.x, p.z), SEA_Y - 4) - 1.5;
        if (p.y - foot < 3) continue;
        b.use(CONCRETE).at(p.x - this.origin.x, (p.y + foot) / 2, p.z - this.origin.z, () => b.box(5.4, p.y - foot, 2.2, 0.25), 0, -f.heading);
      }
    }
  }

  /** Four metres of the railing beside the footways of the Bosphorus bridge. */
  private railing(s: number) {
    const { small: b } = this;
    for (const d of [-30.8, 15.2]) {
      b.use({ color: 0x8b959b, rough: 0.5, metal: 0.4 }).bar(this.place(s, d, 0), this.place(s, d, 1.5), 0.05, 4);
      for (const up of [0.35, 0.75, 1.15, 1.5]) b.bar(this.place(s, d, up), this.place(s + 4, d, up), up > 1.3 ? 0.05 : 0.025, 4);
    }
  }

  /** A street or footbridge across the road. */
  private overpass(s: number, turn: number, width: number) {
    const { props: b } = this;
    const foot = width < 5;
    const up = foot ? 5.7 : 6.5;
    const skew = Math.tan(turn);
    const at = (d: number, y: number): Point => this.place(s + (d - MEDIAN_D) * skew, d, y);
    // Clear of the streets that run along the road
    const left = OPPOSING_OUTER - 11.8, right = 22.2;
    const thick = foot ? 0.5 : 1.25;
    let level = -Infinity;
    for (let d = OPPOSING_OUTER; d <= 10.5; d += 6) {
      for (const edge of [-1, 0, 1]) level = Math.max(level, this.place(s + (d - MEDIAN_D) * skew + (edge * width) / 2 / Math.cos(turn), d, up)[1]);
    }
    const high = (d: number, y = level): Point => { const p = at(d, 0); return [p[0], y, p[2]]; };
    const a = high(left), z = high(right);
    b.use(foot ? { color: 0x6d7f8c, rough: 0.5, metal: 0.5 } : CONCRETE);
    slab(b, a, z, width, thick);
    const rails = (p: Point, q: Point) => {
      const dx = q[0] - p[0], dz = q[2] - p[2], length = Math.hypot(dx, dz);
      const ox = (-dz / length) * (width / 2 - 0.12), oz = (dx / length) * (width / 2 - 0.12);
      for (const side of [-1, 1]) {
        const P: Point = [p[0] + ox * side, p[1], p[2] + oz * side], Q: Point = [q[0] + ox * side, q[1], q[2] + oz * side];
        if (foot) {
          b.use(STEEL);
          for (const y of [0.55, 1.15]) b.bar([P[0], P[1] + y, P[2]], [Q[0], Q[1] + y, Q[2]], 0.05, 5);
          const posts = Math.max(1, Math.round(length / 2.4));
          for (let k = 0; k <= posts; k++) {
            const t = k / posts;
            const x = P[0] + (Q[0] - P[0]) * t, y = P[1] + (Q[1] - P[1]) * t, w = P[2] + (Q[2] - P[2]) * t;
            b.bar([x, y - 0.1, w], [x, y + 1.15, w], 0.035, 4);
          }
        } else {
          b.use(CONCRETE);
          slab(b, [P[0], P[1] + 0.95, P[2]], [Q[0], Q[1] + 0.95, Q[2]], 0.28, 1.7);
        }
      }
    };
    rails(a, z);
    if (!foot) {
      b.use(ASPHALT);
      slab(b, [a[0], a[1] + 0.03, a[2]], [z[0], z[1] + 0.03, z[2]], width - 0.7, 0.03);
    }
    // Piers beside the road and in its middle
    b.use(CONCRETE);
    const beside = Math.max(...[-width, 0, width].map((along) => this.strand.row(s + (11.4 - MEDIAN_D) * skew + along).right)) + 1.1;
    for (const d of [left + 0.8, OPPOSING_OUTER - 1.2, MEDIAN_D, beside, right - 0.8]) {
      const p = at(d, -1);
      const top = level - thick;
      const across = foot ? [0] : Array.from({ length: Math.max(2, Math.round(width / 6)) }, (_, k, n = Math.max(2, Math.round(width / 6))) => ((k + 0.5) / n - 0.5) * width * 0.86);
      const heading = this.strand.route.getHeading(s);
      for (const along of across) b.at(p[0] + Math.sin(heading) * along, p[1], p[2] - Math.cos(heading) * along, () => b.post(foot ? 0.32 : 0.5, foot ? 0.32 : 0.5, top - p[1], 12));
    }
    // Down to the ground at both ends
    for (const [end, away] of [[left, -1], [right, 1]]) {
      const start = high(end);
      if (foot) {
        // Stairs turn along the road
        const heading = this.strand.route.getHeading(s);
        const run = 11.5;
        const x = start[0] + Math.sin(heading) * run, w = start[2] - Math.cos(heading) * run;
        const bottom = this.height(x + this.origin.x, w + this.origin.z) + 0.1;
        const foot0: Point = [x, bottom, w];
        b.use({ color: 0x7d8488, rough: 0.7, metal: 0.2 });
        slab(b, start, foot0, width * 0.85, 0.35);
        rails(start, foot0);
        // And a glazed lift
        const lift = at(end + away * 2.6, 0);
        b.use({ color: 0x7fa3b5, rough: 0.15, metal: 0.3 }).at(lift[0], (level + 3 + lift[1]) / 2 - 0.5, lift[2], () => b.box(2.2, level + 4 - lift[1], 2.2, 0.08), 0, -heading);
      } else {
        const outer = at(end + away * 34, 0);
        const bottom = Math.min(level, this.height(outer[0] + this.origin.x, outer[2] + this.origin.z) + 0.15);
        const far: Point = [outer[0], bottom, outer[2]];
        b.use(CONCRETE);
        slab(b, start, far, width, 1.1);
        b.use(ASPHALT);
        slab(b, [start[0], start[1] + 0.03, start[2]], [far[0], far[1] + 0.03, far[2]], width - 0.7, 0.03);
        rails(start, far);
        // The wall of earth it rests on
        b.use(CONCRETE);
        for (let k = 1; k < 6; k++) {
          const t = k / 6;
          const x = start[0] + (far[0] - start[0]) * t, w = start[2] + (far[2] - start[2]) * t, y = start[1] + (far[1] - start[1]) * t - 1;
          const base = this.height(x + this.origin.x, w + this.origin.z) - 1;
          if (y > base + 1) b.at(x, base, w, () => b.post(0.7, 0.7, y - base, 10));
        }
      }
    }
  }

  private picture(s: number, d: number, up: number, w: number, h: number, cell: SignCell, glow: number) {
    this.boards.add(cell, [this.place(s, d, up), this.place(s, d + w, up), this.place(s, d + w, up + h), this.place(s, d, up + h)], glow);
  }

  private nameBoard(s: number, cell: SignCell) {
    if (this.map.bridgeAt(s) || this.map.tunnelAt(s)) return;
    const w = 3.6, h = 1.8;
    // Where a street runs beside the road there is only room for one post
    const right = this.strand.row(s).right;
    const edge = this.strand.point(s, right + 4, 0, { x: 0, y: 0, z: 0 });
    const tight = this.map.onStreet(edge.x, edge.z, s, 1.5) || this.strand.row(s).openRight > 0 || this.strand.row(s).platform > 0;
    const d = tight ? right + 1.4 - w : right + 1.2, up = tight ? 5.6 : 2.2;
    this.picture(s, d, up, w, h, cell, 0.5);
    const [x, y, z] = this.place(s, d + w / 2, 0);
    this.props.at(x, y, z, (b) => {
      b.use(STEEL).at(0, up + h / 2, -0.06, () => b.box(w + 0.08, h + 0.08, 0.08, 0.02));
      for (const side of tight ? [1] : [-1, 1]) b.at(side * w * (tight ? 0.47 : 0.36), -1, -0.16, () => b.post(0.07, 0.07, up + h * 0.8 + 1, 8));
    }, 0, -this.strand.route.getHeading(s));
  }

  /** Boards on a steel arm across our side of the road. */
  private gantry(s: number, main: SignCell, second: SignCell) {
    if (this.map.tunnelAt(s) || this.map.tunnelAt(s + 30) || this.map.meta.over.some(([at]) => Math.abs(at - s) < 40)) return;
    const left = MEDIAN_D, right = this.strand.row(s).right + 1.1;
    const [x, y, z] = this.place(s, (left + right) / 2, 0);
    const width = right - left;
    this.props.at(x, y, z, (b) => {
      b.use(STEEL);
      for (const side of [-1, 1]) b.at((side * width) / 2, -0.5, 0, () => b.post(0.24, 0.2, 8.6, 12));
      for (const up of [6.7, 7.9]) b.bar([-width / 2, up, 0], [width / 2, up, 0], 0.12, 8);
      const bays = Math.round(width / 1.6);
      for (let i = 0; i < bays; i++) {
        const a = -width / 2 + (width * i) / bays, c = a + width / bays;
        b.bar([a, i % 2 ? 7.9 : 6.7, 0], [c, i % 2 ? 6.7 : 7.9, 0], 0.045, 5);
      }
    }, 0, -this.strand.route.getHeading(s));
    const w = 5.6, h = 2.8;
    [main, second].forEach((cell, k) => {
      const d = right - 0.8 - w - k * (w + 0.7);
      this.picture(s - 0.3, d, 5.9, w, h, cell, 0.7);
      const [px, py, pz] = this.place(s - 0.2, d + w / 2, 5.9 + h / 2);
      this.props.use(STEEL).at(px, py, pz, (b) => b.box(w + 0.08, h + 0.08, 0.06, 0.02), 0, -this.strand.route.getHeading(s));
    });
  }

  dispose() {
    this.group.removeFromParent();
    for (const child of this.group.children) if (child instanceof Mesh) child.geometry.dispose();
  }
}

/** What stands so tall that it is seen from far away: skyscrapers, masts and the bridge over the Bosphorus. */
export class IstanbulSkyline {
  readonly group = new Group();
  private readonly shores: FarShore[] = [];
  private readonly landWalls: LandWalls | null = null;

  constructor(readonly map: D100Map, strand: Strand, materials: RealMaterials) {
    const facades = new Map<string, { origin: Vector3; facades: Facades; props: Builder }>();
    const cell = (x: number, z: number) => {
      const key = `${Math.round(x / 3000)},${Math.round(z / 3000)}`;
      let found = facades.get(key);
      if (!found) facades.set(key, found = { origin: new Vector3(Math.round(x / 3000) * 3000, 0, Math.round(z / 3000) * 3000), facades: new Facades(), props: new Builder() });
      return found;
    };
    for (const tower of map.towers()) {
      const { x, z, turn, h } = tower;
      const { origin, facades: walls, props } = cell(x, z);
      const y = map.ground(x, z);
      const px = x - origin.x, pz = z - origin.z;
      const r = (k: number) => hash01(x * 0.13 + z * 0.07 + k * 7.7);
      if (h > CAMLICA || (h > MASTS && h < 240)) {
        this.mast(props, px, y, pz, h);
        continue;
      }
      const w = Math.min(tower.w, 62), d = Math.min(tower.d, 62);
      const { walls: kinds, colors } = h < 150 && (tower.kind === BuildingKind.HOME || r(5) < 0.3) ? FLAT_WALLS : TOWER_WALLS;
      const wall = kinds[Math.floor(r(1) * kinds.length)], color = wall === GLASS ? TINTS[Math.floor(r(2) * TINTS.length)] : colors[Math.floor(r(2) * colors.length)];
      const steps = h > 110 && r(3) < 0.55 ? 2 : 1;
      const first = steps === 1 ? h : h * 0.7;
      walls.add(px, y - 4, pz, turn, w, first + 4, d, wall, color, r(4), 0.35, -4);
      if (steps > 1) walls.add(px, y + first, pz, turn, w * 0.76, h - first, d * 0.76, wall, color, r(4), 0.35, first);
      walls.add(px, y + h, pz, turn, w * 0.4, 4.5, d * 0.4, PLAIN, 0x5a5e62, 0, 0, 90);
      props.use({ color: 0xff2a1f, glow: -14 }).at(px, y + h + 5, pz, () => props.box(1, 1, 1, 0.2));
    }
    if (map.meta.bosphorus) {
      this.add(bosphorusBridge(map, strand));
      const at = (map.meta.bosphorus[0] + map.meta.bosphorus[1]) / 2;
      this.shores.push(new FarShore(map, strand, { at, from: at - 2300, to: at + 2300, ships: true }, materials));
      this.shores.push(new FarShore(map, strand, { at: GOLDEN_HORN, from: GOLDEN_HORN - 1500, to: GOLDEN_HORN + 1500, ships: false }, materials));
      this.landWalls = new LandWalls(map, materials.prop);
      for (const { group } of [...this.shores, this.landWalls]) this.group.add(group);
    }
    for (const { origin, facades: walls, props } of facades.values()) {
      const mesh = walls.build(materials.facade);
      if (mesh) this.add(mesh, origin);
      if (props.vertexCount) this.add(new Mesh(props.build(), materials.prop), origin);
    }
  }

  private add(mesh: Mesh, origin = mesh.position) {
    mesh.position.copy(origin);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** A television tower: a slim shaft that swells around its decks. */
  private mast(b: Builder, x: number, y: number, z: number, h: number) {
    b.at(x, y - 3, z, () => {
      b.use({ color: 0xd9dcdc, rough: 0.5, metal: 0.1 }).lathe([
        [h * 0.045, 0], [h * 0.024, h * 0.16], [h * 0.02, h * 0.38], [h * 0.05, h * 0.47], [h * 0.056, h * 0.55], [h * 0.034, h * 0.62], [h * 0.018, h * 0.66], [h * 0.012, h * 0.7]
      ], 24);
      b.use({ color: 0x2a3b46, rough: 0.12, metal: 0.4, glow: -0.8 }).lathe([[h * 0.0535, h * 0.485], [h * 0.0572, h * 0.53]], 24, true);
      b.use({ color: 0xb8382e, rough: 0.6 }).lathe([[h * 0.01, h * 0.7], [h * 0.003, h]], 10);
      b.use({ color: 0xff2a1f, glow: -16 }).at(0, h, 0, () => b.box(1.4, 1.4, 1.4, 0.3));
    });
  }

  /** Draws the walls of the old city, and what is seen across the water, when they come near. Returns whether something is still missing. */
  update(playerS: number, idle: boolean) {
    let busy = this.landWalls?.update(playerS, idle) ?? false;
    for (const shore of this.shores) busy = shore.update(playerS, idle && !busy) || busy;
    return busy;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((child) => { if (child instanceof Mesh) child.geometry.dispose(); });
  }
}

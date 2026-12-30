import { wide } from '../core/lanes';
import { BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material } from 'three';
import { hash01, smoothstep } from '../core/math';
import { Builder, type Point2 } from '../render/Builder';
import { ORDER } from '../render/shared';
import { BLOCK_LENGTH, BuildingKind, FRONTAGE, SEA_Y, type Building, type D100Map } from '../sim/d100';
import { BANDS, FLATS, GLASS, PLAIN, STONE, STUCCO } from './City';
import type { IstanbulSigns } from './istanbulSigns';
import type { Ground, Land } from './Land';
import { MEDIAN_D, OPPOSING_OUTER, type Strand } from './RoadNetwork';
import type { Place } from './RoadPath';
import { randomFrom } from './noise';
import { SignBuilder, type SignCell } from './signs';

const STEEL = { color: 0x8d949a, rough: 0.45, metal: 0.8 };
const CONCRETE = { color: 0xa19d94, rough: 0.9, grain: 1 };
const ASPHALT = { color: 0x35363a, rough: 0.95, grain: 0.6 };
/** Our edge of the road, where it has no extra lanes. */
const ROAD_RIGHT = 10.3;
const LANE = { color: 0x3b3b3d, rough: 0.95, grain: 0.7 };
const PAVING = { color: 0x7f7b74, rough: 0.9, grain: 1 };
const PAINT = { color: 0xcfcfc8, rough: 0.7 };
const STREET_LIGHT = { color: 0xffc27a, rough: 0.5, glow: -9 };
const CAR_PAINTS = [0xe8eaeb, 0xe8eaeb, 0xc9cdd0, 0x8d949a, 0x2a2d31, 0x17191c, 0x7c1f1f, 0x23406f, 0x51606b, 0xb9a88a];
const STONE_PALE = { color: 0xcfc7b6, rough: 0.85, grain: 1 };
const LEAD = { color: 0x6f7a80, rough: 0.45, metal: 0.55 };

/** The colours that flats in Istanbul are painted in. */
const HOUSES = [0xe9dcc3, 0xe2c9a6, 0xd9b48f, 0xe8e4da, 0xd8a58a, 0xc9d2cf, 0xe6d6a8, 0xcfa98c, 0xf0ebe0, 0xc7b59d, 0xb9c4c9, 0xdcc0b0];
const TILES = [0x8a4a36, 0x7b4232, 0x935442, 0x6f4538];
const WALLS: Record<BuildingKind, { walls: number[]; colors: number[] }> = {
  [BuildingKind.HOME]: { walls: [FLATS, FLATS, FLATS, FLATS, FLATS, STUCCO, STONE], colors: HOUSES },
  [BuildingKind.SHOP]: { walls: [GLASS, BANDS, STONE, GLASS], colors: [0xa9adb0, 0xc6c0b4, 0xd6d2c8, 0x9a9c9c, 0xb3a894] },
  [BuildingKind.WORKS]: { walls: [BANDS, PLAIN, BANDS], colors: [0xc3c6c6, 0xaeb4b8, 0xd4d0c4, 0x8f9aa3, 0xb7a58f] },
  [BuildingKind.MOSQUE]: { walls: [STONE], colors: [0xcfc7b6] },
  [BuildingKind.PUBLIC]: { walls: [STUCCO, STONE, BANDS], colors: [0xe4d3a4, 0xd9c7b0, 0xc4cbd0, 0xe0dacb] }
};
const TOWER_WALLS = { walls: [GLASS, BANDS, STONE], colors: [0xb9bcbc, 0xa9b0b4, 0xcfccc4, 0x9ba3a8, 0xc2bdb2] };
/** Tinted glass reflects the sky, so it needs less colour of its own. */
const TINTS = [0x5f7f92, 0x6f8790, 0x4a6677, 0x7a8c8e, 0x53707c];
/** Tall blocks of flats, as in every newer part of the city. */
const FLAT_WALLS = { walls: [FLATS, FLATS, STUCCO, BANDS], colors: [0xe6e2d8, 0xd9d2c4, 0xc9cdd0, 0xe0c9a8, 0xb9a48f] };
/** The two tallest masts of the city are drawn as what they are. */
const CAMLICA = 355, MASTS = 230;

export interface RealMaterials {
  facade: Material;
  prop: Material;
  street: Material;
}

/** Collects boxes with windows into one mesh. */
class Facades {
  private readonly matrices: Matrix4[] = [];
  private readonly walls: number[] = [];
  private readonly paints: number[] = [];
  private static readonly unit = new BoxGeometry(1, 1, 1);

  add(x: number, y: number, z: number, turn: number, w: number, h: number, d: number, kind: number, color: number, seed: number, busy: number, base: number) {
    this.matrices.push(new Matrix4().compose(new Vector3(x, y + h / 2, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(w, h, d)));
    this.walls.push(kind, seed, busy, base);
    const c = new Color(color);
    this.paints.push(c.r, c.g, c.b);
  }

  build(material: Material) {
    if (!this.matrices.length) return null;
    const mesh = new InstancedMesh(Facades.unit.clone(), material, this.matrices.length);
    this.matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.geometry.setAttribute('aWall', new InstancedBufferAttribute(new Float32Array(this.walls), 4));
    mesh.geometry.setAttribute('aPaint', new InstancedBufferAttribute(new Float32Array(this.paints), 3));
    mesh.computeBoundingSphere();
    mesh.renderOrder = ORDER.building;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const UP = new Vector3(0, 1, 0);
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
  readonly trees = [];
  private readonly props = new Builder();
  private readonly pavement = new Builder();
  private readonly boards = new SignBuilder();
  private readonly origin = new Vector3();
  private readonly spotted: Place = { s: 0, d: 0 };
  private readonly edge = { x: 0, y: 0, z: 0 };
  private readonly ground: Ground = { height: 0, offRoad: 0, biome: [0, 0, 0, 0], urban: 0, d: 0, s: 0 };
  /** What is left to be made. */
  private readonly work: Iterator<void>;

  constructor(
    private readonly strand: Strand, private readonly map: D100Map, private readonly land: Land, private readonly signs: IstanbulSigns,
    private readonly from: number, private readonly to: number, private readonly materials: RealMaterials
  ) {
    const middle = strand.path.frame((from + to) / 2);
    this.origin.set(middle.x, 0, middle.z);
    this.group.position.copy(this.origin);
    this.work = this.build();
  }

  /** Makes the next part. All at once would make the picture stutter. Returns whether that was the last. */
  advance() {
    return this.work.next().done === true;
  }

  private * build(): Generator<void> {
    const { map, materials, signs, from, to } = this;
    const block = Math.floor(from / BLOCK_LENGTH + 1e-6);
    const random = randomFrom(block * 7919 + 17);
    const facades = new Facades();
    for (const building of map.buildings(block)) this.building(facades, building, random);
    const mesh = facades.build(materials.facade);
    if (mesh) this.group.add(mesh);
    yield;
    const { length } = map.streetsAt(block);
    const share = Math.max(12, Math.ceil(length / 3));
    for (let i = 0; i < length; i += share) {
      this.streets(block, i, i + share, random);
      yield;
    }
    this.ownBridge();
    this.mouths();
    for (const [s, turn, width] of map.meta.over) if (s >= from && s < to) this.overpass(s, turn, width);
    map.places.forEach((place, i) => {
      this.when(place.s - 1000, (s) => this.gantry(s, signs.exit(i), signs.distances(Math.max(0, i - 1))));
      this.when(place.s - 30, (s) => this.nameBoard(s, signs.name(i)));
      this.when(place.s + 260, (s) => this.nameBoard(s, signs.distances(i)));
    });

    yield;
    if (this.props.vertexCount) this.addMesh(new Mesh(this.props.build(), materials.prop), true, ORDER.prop);
    if (this.pavement.vertexCount) this.addMesh(new Mesh(this.pavement.build(), materials.street), false, ORDER.road);
    if (!this.boards.isEmpty) this.addMesh(new Mesh(this.boards.build(), signs.material), false, ORDER.prop);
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

  private building(facades: Facades, building: Building, random: () => number) {
    const { x, z, turn, w, d, h, kind } = building;
    const y = this.height(x, z);
    if (y < SEA_Y - 0.4) return;
    const px = x - this.origin.x, pz = z - this.origin.z;
    const seed = random(), pick = random(), shade = random();
    if (kind === BuildingKind.MOSQUE) {
      this.props.at(px, y, pz, (b) => drawMosque(b, building, seed), 0, turn);
      return;
    }
    const { walls, colors } = h <= 42 || kind === BuildingKind.WORKS ? WALLS[kind] : kind === BuildingKind.HOME ? FLAT_WALLS : TOWER_WALLS;
    // Courthouses, hospitals and the like are of stone
    const wall = kind === BuildingKind.PUBLIC && h > 30 && w * d > 4000 ? STONE : walls[Math.floor(pick * walls.length)];
    const below = 3.5;
    facades.add(px, y - below, pz, turn, w, h + below, d, wall, wall === GLASS ? TINTS[Math.floor(shade * TINTS.length)] : colors[Math.floor(shade * colors.length)], seed, 0.2 + random() * 0.3, -below);
    if (kind === BuildingKind.HOME && h < 34 && w * d < 620 && random() < 0.72) this.roof(px, y + h, pz, turn, w, d, TILES[Math.floor(random() * TILES.length)]);
    else if (w * d > 90) {
      // Lift housings and tanks on the flat roofs
      const c = Math.cos(turn), n = Math.sin(turn);
      const ax = (random() - 0.5) * w * 0.5, az = (random() - 0.5) * d * 0.5;
      const size = 2.4 + random() * 2.6;
      facades.add(px + ax * c + az * n, y + h, pz - ax * n + az * c, turn, size, 1.6 + random() * 1.8, size * 0.8, PLAIN, 0x8d8b86, seed, 0, 60);
    }
  }

  /** A roof of red tiles that slopes to all four sides. */
  private roof(x: number, y: number, z: number, turn: number, w: number, d: number, color: number) {
    const long = w > d;
    const a = (long ? w : d) / 2 + 0.5, c = (long ? d : w) / 2 + 0.5;
    const rise = Math.min(3.4, c * 0.42), ridge = Math.max(0, a - c);
    this.props.use({ color, rough: 0.85, grain: 0.7 }).at(x, y, z, (b) => {
      b.face([-a, 0, c], [a, 0, c], [ridge, rise, 0], [-ridge, rise, 0]);
      b.face([a, 0, -c], [-a, 0, -c], [-ridge, rise, 0], [ridge, rise, 0]);
      b.face([a, 0, c], [a, 0, -c], [ridge, rise, 0], [ridge, rise, 0]);
      b.face([-a, 0, -c], [-a, 0, c], [-ridge, rise, 0], [-ridge, rise, 0]);
    }, 0, long ? turn : turn + Math.PI / 2);
  }

  private place(s: number, d: number, up: number): Point {
    const p = this.strand.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - this.origin.x, p.y, p.z - this.origin.z];
  }

  /** The real streets around the D-100, laid on the land. */
  private streets(block: number, first: number, end: number, random: () => number) {
    const { map, land, origin, pavement: b, props } = this;
    const { path } = this.strand;
    const LIFT = 0.24;
    const middle = path.frame((this.from + this.to) / 2);
    const cos = Math.cos(middle.heading), sin = Math.sin(middle.heading);
    for (const street of map.streetsAt(block).slice(first, end)) {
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
      const walk = near && !bridge && (main ? 2.2 : 1.7);
      const nearS = (this.from + this.to) / 2;
      /** Whether another street takes up this place beside the middle of ours. */
      const taken = (row: (typeof rows)[number], d: number, margin: number) => map.onStreet(row.x + row.ox * d, row.z + row.oz * d, nearS, margin, street);
      let before: Point[] | null = null;
      let lastRow = rows[0];
      for (const row of rows) {
        const d = off(row.x, row.z);
        // Bridges over the D-100 come with their own ramps
        if (bridge && d > -76 && d < 60) {
          before = null;
          continue;
        }
        // The road lies a little above the pavements, so that they do not cross it at corners
        const now = [spot(row, -half, 0.05), spot(row, half, 0.05)];
        if (!bridge && Math.abs(d) < 90) {
          // Never lower than the land under its middle
          const rise = Math.min(2.5, spot(row, 0, 0.05)[1] - (now[0][1] + now[1][1]) / 2);
          if (rise > 0) for (const p of now) p[1] += rise;
        }
        if (walk) now.push(spot(row, -half - walk, 0), spot(row, half + walk, 0));
        if (before) {
          b.use(LANE).face(before[0], before[1], now[1], now[0]);
          if (walk) {
            const lift = ([x, y, z]: Point): Point => [x, y - 0.05, z];
            // Pavements stop where streets meet
            const between = { ...row, x: (row.x + lastRow.x) / 2, z: (row.z + lastRow.z) / 2 };
            const free = (d: number) => ![row, between, lastRow].some((at) => taken(at, d, 0.2));
            b.use(PAVING);
            if (free(-half - walk * 0.6)) b.face(before[2], lift(before[0]), lift(now[0]), now[2]);
            if (free(half + walk * 0.6)) b.face(lift(before[1]), before[3], now[3], lift(now[1]));
          }
          if (bridge) slab(b.use(CONCRETE), mid(before[0], before[1], -0.05), mid(now[0], now[1], -0.05), width + 0.8, 0.9);
        }
        before = now;
        lastRow = row;
      }
      if (bridge) continue;
      if (near && width > 7) {
        b.use(PAINT);
        for (let i = 1; i < rows.length; i++) {
          if (taken(rows[i - 1], 0, 1) || taken(rows[i], 0, 1)) continue;
          const at = (t: number, d: number): Point => {
            const p = spot(rows[i - 1], d, 0.08), q = spot(rows[i], d, 0.08);
            return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
          };
          b.face(at(0.1, -0.07), at(0.1, 0.07), at(0.5, 0.07), at(0.5, -0.07));
        }
      }
      let lamp = -20;
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const d = off(row.x, row.z);
        // Nothing may stick up through a viaduct
        const under = d > -29 && d < 13.5;
        if (main && row.along - lamp > 36) {
          lamp = row.along;
          const side = 1;
          if (under || taken(row, side * (half + 0.7), 0.5)) continue;
          const [x, y, z] = spot(row, side * (half + 0.7), 0);
          if (Math.abs(d) < 160) props.use(STEEL).at(x, y, z, () => props.post(0.09, 0.06, 7.6, 6));
          props.use(STREET_LIGHT).at(x - row.ox * side * 0.9, y + 7.6, z - row.oz * side * 0.9, () => props.box(0.5, 0.16, 0.5));
        } else if (!main && Math.abs(d) < 170 && random() < (Math.abs(d) < 90 ? 0.3 : 0.6) && !taken(row, 0, 2.5)) this.parked(row, spot, half, random);
      }
    }
  }

  /** Streets right beside the D-100 lie as high as it does, and come down to the land further out. */
  private beside(y: number, x: number, z: number) {
    const { ground, strand } = this;
    const { path } = strand;
    const place = path.locate(x, z, ground.s, this.spotted);
    const right = place.d > -8;
    const out = right ? place.d - wide(ROAD_RIGHT) : wide(OPPOSING_OUTER) - place.d;
    if (out > 19 || out < 0 || this.map.bridgeAt(place.s)) return y;
    const level = path.point(place.s, place.d, -0.08, this.edge).y;
    return level + (y - level) * smoothstep(9.5, 19, out);
  }

  /** The asphalt between the D-100 and the streets that join it. */
  private mouths() {
    const { strand, pavement: b } = this;
    for (const side of [1, -1] as const) {
      let before: { open: number; points: Point[] } | null = null;
      const steps = Math.max(1, Math.round((this.to - this.from) / 4));
      for (let i = 0; i <= steps; i++) {
        const s = this.from + ((this.to - this.from) * i) / steps;
        const row = strand.row(s);
        const open = side > 0 ? row.openRight : row.openLeft;
        const edge = side > 0 ? row.right : OPPOSING_OUTER;
        const at = (out: number): Point => this.place(s, edge + side * out, -0.08 * Math.min(1, Math.max(0, out) / FRONTAGE) + 0.004);
        const now = { open, points: [at(-0.25), at(Math.max(open, 0.05) / 2), at(Math.max(open, 0.05))] };
        if (before && (open || before.open)) {
          b.use(LANE);
          for (let k = 0; k < 2; k++) {
            const [p, q, r, t] = [before.points[k], before.points[k + 1], now.points[k + 1], now.points[k]];
            if (side > 0) b.face(p, q, r, t);
            else b.face(q, p, t, r);
          }
        }
        before = now;
      }
    }
  }

  /** A car left at the kerb. */
  private parked<T extends { ox: number; oz: number }>(row: T, spot: (row: T, d: number, up: number) => Point, half: number, random: () => number) {
    const side = random() < 0.5 ? 1 : -1;
    const [x, y, z] = spot(row, side * (half - 1), 0);
    const color = CAR_PAINTS[Math.floor(random() * CAR_PAINTS.length)];
    const long = 3.9 + random() * 0.7;
    this.props.at(x, y, z, (b) => {
      b.use({ color, rough: 0.3, metal: 0.2 }).at(0, 0.62, 0, () => b.box(1.72, 0.66, long, 0.16));
      b.use({ color: 0x15191d, rough: 0.12 }).at(0, 1.16, 0.18, () => b.box(1.46, 0.5, long * 0.52, 0.2));
      b.use({ color, rough: 0.3, metal: 0.2 }).at(0, 1.43, 0.18, () => b.box(1.3, 0.06, long * 0.4, 0.03));
      b.use({ color: 0x101112, rough: 0.9 });
      for (const end of [-1, 1]) b.at(0, 0.31, end * long * 0.31, () => b.box(1.74, 0.62, 0.6, 0.18));
    }, 0, Math.atan2(-row.oz, row.ox));
  }

  /** What holds the road up where it is a bridge itself. */
  private ownBridge() {
    const { strand, map, props: b } = this;
    const STEP = 6;
    const rows: number[] = [];
    const flush = () => {
      if (rows.length > 1) {
        const outline: Point2[] = [[-27.2, 0.9], [-27.2, -1.1], [-21, -2.6], [4, -2.6], [11.6, -1.1], [11.6, 0.9]];
        const list = [...rows];
        b.use(CONCRETE).sweep(outline, list.length, (i, x, y) => this.place(list[i], x, y));
        b.sweep([...outline].reverse(), list.length, (i, x, y) => this.place(list[i], x + (x < -10 ? 0.35 : -0.35) * (y > 0 ? 1 : 0), y));
      }
      rows.length = 0;
    };
    for (let s = this.from; s <= this.to + 0.01; s += STEP) {
      if (map.bridgeAt(s)) rows.push(s);
      else flush();
    }
    flush();
    const [a, z] = map.meta.bosphorus;
    for (let s = Math.ceil(this.from / 48) * 48; s < this.to; s += 48) {
      if (!map.bridgeAt(s) || (s > a + 10 && s < z - 10)) continue;
      const f = strand.path.frame(s);
      for (const d of [-20, 3]) {
        const p = strand.point(s, d, -2.4, { x: 0, y: 0, z: 0 });
        const foot = Math.max(this.height(p.x, p.z), SEA_Y - 4) - 1.5;
        if (p.y - foot < 3) continue;
        b.use(CONCRETE).at(p.x - this.origin.x, (p.y + foot) / 2, p.z - this.origin.z, () => b.box(5.4, p.y - foot, 2.2, 0.25), 0, -f.heading);
      }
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
    for (const d of [left + 0.8, OPPOSING_OUTER - 1.2, MEDIAN_D, 11.4, right - 0.8]) {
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
    const tight = this.map.onStreet(edge.x, edge.z, s, 1.5) || this.strand.row(s).openRight > 0;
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
    if (this.map.tunnelAt(s) || this.map.meta.over.some(([at]) => Math.abs(at - s) < 40)) return;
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

  constructor(map: D100Map, strand: Strand, materials: RealMaterials) {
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
    const bridge = new Builder();
    const middle = strand.path.frame((map.meta.bosphorus[0] + map.meta.bosphorus[1]) / 2);
    const at = new Vector3(Math.round(middle.x), 0, Math.round(middle.z));
    this.bosphorus(bridge, map, strand, at);
    this.add(new Mesh(bridge.build(), materials.prop), at);
    for (const { origin, facades: walls, props } of facades.values()) {
      const mesh = walls.build(materials.facade);
      if (mesh) this.add(mesh, origin);
      if (props.vertexCount) this.add(new Mesh(props.build(), materials.prop), origin);
    }
  }

  private add(mesh: Mesh, origin: Vector3) {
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

  /** The suspension bridge between Asia and Europe. */
  private bosphorus(b: Builder, map: D100Map, strand: Strand, origin: Vector3) {
    const [start, end] = map.meta.bosphorus;
    const towers = [start + 20, end - 20];
    const TOP = SEA_Y + 165;
    const SIDES = [-28.6, 13];
    const grey = { color: 0xa9b2b8, rough: 0.5, metal: 0.4 };
    const place = (s: number, d: number, y: number): Point => {
      const p = strand.point(s, d, 0, { x: 0, y: 0, z: 0 });
      return [p.x - origin.x, y, p.z - origin.z];
    };
    for (const s of towers) {
      const turn = -strand.route.getHeading(s);
      for (const d of SIDES) {
        const [x, , z] = place(s, d, 0);
        const foot = Math.min(map.ground(x + origin.x, z + origin.z), SEA_Y) - 6;
        b.use(grey).at(x, (TOP + foot) / 2, z, () => b.box(3.6, TOP - foot, 6, 0.4), 0, turn);
        b.use({ color: 0xff2a1f, glow: -14 }).at(x, TOP + 1.4, z, () => b.box(1, 1, 1, 0.2));
      }
      const [x, , z] = place(s, (SIDES[0] + SIDES[1]) / 2, 0);
      const deck = strand.route.getElevation(s);
      for (const y of [TOP - 4, (TOP + deck) / 2 + 6, deck - 6]) b.use(grey).at(x, y, z, () => b.box(SIDES[1] - SIDES[0], 5.5, 4, 0.4), 0, turn);
    }
    const cable = (from: number, to: number, height: (s: number, t: number) => number, hang: boolean) => {
      const count = Math.round((to - from) / 14);
      for (const d of SIDES) {
        let before: Point | null = null;
        for (let k = 0; k <= count; k++) {
          const t = k / count, s = from + (to - from) * t;
          const p = place(s, d, height(s, t));
          if (before) b.use({ color: 0x8f989e, rough: 0.5, metal: 0.5 }).bar(before, p, 0.34, 6);
          b.use({ color: LIGHTS[k % LIGHTS.length], rough: 0.4, glow: -2.6 });
          if (before) b.bar([before[0], before[1] + 0.42, before[2]], [p[0], p[1] + 0.42, p[2]], 0.13, 5);
          if (hang && k > 0 && k < count) {
            const deck = strand.route.getElevation(s) + 0.6;
            if (p[1] - deck > 1) b.use({ color: 0x9aa2a7, rough: 0.5, metal: 0.5 }).bar([p[0], deck, p[2]], p, 0.075, 4);
          }
          before = p;
        }
      }
    };
    const [a, z] = towers;
    const lowest = strand.route.getElevation((a + z) / 2) + 4;
    cable(a, z, (_, t) => lowest + (TOP - lowest) * (2 * t - 1) ** 2, true);
    const backA = a - 235, backZ = z + 255;
    cable(backA, a, (s, t) => { const deck = strand.route.getElevation(backA) + 0.5; void s; return deck + (TOP - deck) * t ** 1.15; }, false);
    cable(z, backZ, (s, t) => { const deck = strand.route.getElevation(backZ) + 0.5; void s; return deck + (TOP - deck) * (1 - t) ** 1.15; }, false);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((child) => { if (child instanceof Mesh) child.geometry.dispose(); });
  }
}

const LIGHTS = [0x5a6cff, 0x7a4dff, 0xb23cff, 0xff3c8e];

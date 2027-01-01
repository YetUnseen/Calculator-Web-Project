import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial, type Material } from 'three';
import type { Builder } from '../render/Builder';
import { ORDER } from '../render/shared';
import { BuildingKind, type Building } from '../sim/d100';
import {
  BALCONY, BANDS, BLIND_SIDES, BOARD, CLOTH, FLATS, GLASS, PLAIN, PUBLIC_HOUSE, ROOM_WIDE, SHED, SHOP_WIDE, SHOPS_BELOW, STONE, storeys, STUCCO
} from './facade';
import { thinInstances, type Level } from './detail';

/** The colours that flats in Istanbul are painted in: mostly pale, now and then a strong one. */
const HOUSES = [0xe4dccb, 0xe9e6dd, 0xcfcfca, 0xd9cbb3, 0xe3d9b6, 0xd8c6ba, 0xcba98f, 0xc6ccbe, 0xc2c9cd, 0xc3b098, 0xeceae4, 0xb5b3ad, 0xddd2c0, 0xb98a6c, 0xd6d6d2, 0xe0cfa6];
const TILES = [0x8a4a34, 0x7a4030, 0x94563f, 0x6d4436, 0x86503c];
const SHEETS = [0xb9bec1, 0xa3abb0, 0xc9c8c0, 0x8996a0, 0xaaa79c, 0x7f8f98, 0xc4bca8];
const OFFICES = [0xb7b6b1, 0xc6c0b4, 0xd2cec4, 0xa2a4a4, 0xb3a894, 0x8f9396];
const HALLS = [0xe0d3ae, 0xd6c5b0, 0xc4cbd0, 0xdeD8cb, 0xd0b49a];
/** Tinted glass mirrors the sky, so it needs less colour of its own. */
const TINTS = [0x5f7f92, 0x6f8790, 0x4a6677, 0x6a7f7e, 0x53707c, 0x7a7568, 0x3f5260];
const CLOTHS = [0x7c2d22, 0x2b4a3e, 0x2f456b, 0xa8432e, 0x4a4a4a, 0xb58a3a, 0x7d2436];
/** How far a house reaches into the ground, so that it stands firm on a slope. */
const BELOW = 3.5;

/** Three.js looks up the shader again whenever one material draws now a mesh, now an instanced one, so these have their own. */
const depth = new MeshDepthMaterial();

const color = new Color();
const pick = <T>(list: readonly T[], at: number) => list[Math.min(list.length - 1, Math.floor(at * list.length))];

/** Collects the boxes that houses are made of into one mesh. */
export class Facades {
  private readonly matrices: number[][] = [[], [], []];
  private readonly walls: number[][] = [[], [], []];
  private readonly paints: number[][] = [[], [], []];
  private static readonly unit = new BoxGeometry(1, 1, 1);

  /**
   * A box whose foot is at `y`. `base` is how high that is above the ground, `traits` what else the walls' shader has to
   * know. `lean` tips its front down. Boxes of level 1 and 2 are left out from some distance on.
   */
  add(x: number, y: number, z: number, turn: number, w: number, h: number, d: number, kind: number, paint: number, seed: number, busy: number, base: number, traits = 0, lean = 0, level: Level = 0) {
    const c = Math.cos(turn), s = Math.sin(turn), a = Math.cos(lean), b = Math.sin(lean);
    this.matrices[level].push(c * w, 0, -s * w, 0, s * b * h, a * h, c * b * h, 0, s * a * d, -b * d, c * a * d, 0, x, y + h / 2, z, 1);
    // The shader rounds the seed in the same way, or its patterns would flicker
    this.walls[level].push(kind, Math.round(seed * 4096) / 4096, busy, base);
    color.set(paint);
    this.paints[level].push(color.r, color.g, color.b, traits);
  }

  build(material: Material) {
    const ends: number[] = [];
    for (const list of this.walls) ends.push((ends.at(-1) ?? 0) + list.length / 4);
    const count = ends[2];
    if (!count) return null;
    const mesh = new InstancedMesh(Facades.unit.clone(), material, count);
    (mesh.instanceMatrix.array as Float32Array).set(this.matrices.flat());
    mesh.geometry.setAttribute('aWall', new InstancedBufferAttribute(new Float32Array(this.walls.flat()), 4));
    mesh.geometry.setAttribute('aPaint', new InstancedBufferAttribute(new Float32Array(this.paints.flat()), 4));
    mesh.computeBoundingSphere();
    mesh.renderOrder = ORDER.building;
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.receiveShadow = true;
    if (ends[0] < count) thinInstances(mesh, ends);
    return mesh;
  }
}

/** One side of a house: the way it faces, its width, and how far its wall is from the middle. */
interface Side { turn: number; wide: number; out: number; seen: boolean }

/** Builds the houses of one stretch of the city out of boxes. */
export class Houses {
  /** @param small for what is only worth drawing nearby */
  constructor(private readonly facades: Facades, private readonly props: Builder, private readonly small: Builder) {}

  /**
   * A building at a place on the ground.
   * @param far metres from the road
   * @param toX the way to the road, with `toZ`: only sides that face it get what is dear to draw
   */
  add(building: Building, x: number, y: number, z: number, far: number, toX: number, toZ: number, random: () => number) {
    const { kind, h, w, d } = building;
    const at = { building, x, y, z, far, sides: this.sides(building, toX, toZ), random, seed: Math.floor(random() * 1024) / 1024, busy: 0.18 + random() * 0.34 };
    if (kind === BuildingKind.WORKS && h < 24) this.works(at);
    else if (kind === BuildingKind.PUBLIC) this.publicHouse(at);
    else if (kind === BuildingKind.SHOP || (kind === BuildingKind.WORKS && h >= 24)) this.offices(at);
    else if (h > 40) this.tallFlats(at);
    else if (h < 7.5 && w * d < 130) this.cottage(at);
    else this.flats(at);
  }

  private sides({ turn, w, d }: Building, toX: number, toZ: number): Side[] {
    return [0, 1, 2, 3].map((k) => {
      const facing = turn + (k * Math.PI) / 2;
      return { turn: facing, wide: k % 2 ? d : w, out: (k % 2 ? w : d) / 2, seen: Math.sin(facing) * toX + Math.cos(facing) * toZ > -0.3 };
    });
  }

  /** A box fixed to a side, `along` metres to the right of its middle as seen from outside, standing out `deep` metres. */
  private on(at: Lot, side: Side, along: number, up: number, w: number, h: number, deep: number, kind: number, paint: number, seed: number, base: number, traits = 0, lean = 0, inset = 0, level: Level = 1) {
    const c = Math.cos(side.turn), s = Math.sin(side.turn), out = side.out - inset + deep / 2;
    this.facades.add(at.x + along * c + out * s, at.y + up, at.z - along * s + out * c, side.turn, w, h, deep, kind, paint, seed, at.busy, base, traits, lean, level);
  }

  /** Something on the roof, in metres from its middle. */
  private onRoof({ building: { turn }, x, y, z }: Lot, ax: number, up: number, az: number, draw: (x: number, y: number, z: number, turn: number) => void) {
    const c = Math.cos(turn), s = Math.sin(turn);
    draw(x + ax * c + az * s, y + up, z - ax * s + az * c, turn);
  }

  private body({ building: { turn, w, d, h }, x, y, z, seed, busy }: Lot, kind: number, paint: number, traits = 0) {
    this.facades.add(x, y - BELOW, z, turn, w, h + BELOW, d, kind, paint, seed, busy, -BELOW, traits);
  }

  /** Five to twelve floors of flats, with shops below them near the bigger streets. */
  private flats(at: Lot) {
    const { building: { turn, w, d, h }, x, y, z, far, random, seed, busy } = at;
    const paint = pick(HOUSES, random());
    const shops = h > 8 && random() < (far < 90 ? 0.8 : 0.45);
    const { lower, count, high } = storeys(h, shops);
    const traits = (shops ? SHOPS_BELOW : 0) + (random() < 0.5 ? BLIND_SIDES : 0);
    const close = far < 210, narrow = Math.min(w, d);
    // The floors above the shops often stand out over the pavement
    const over = shops && close && narrow > 9 && random() < 0.5 ? 1.1 : 0;
    if (over) {
      this.facades.add(x, y - BELOW, z, turn, w - over * 2, lower + BELOW + 0.02, d - over * 2, FLATS, paint, seed, busy, -BELOW, traits);
      this.facades.add(x, y + lower, z, turn, w, h - lower, d, FLATS, paint, seed, busy, lower, traits);
    } else this.body(at, FLATS, paint, traits);

    if (close && count > 1) {
      const pattern = random(), deep = 1.05 + random() * 0.45, twice = random() < 0.3, start = random() < 0.25 ? 1 : 0;
      for (const side of at.sides) {
        const n = Math.max(1, Math.floor(side.wide / ROOM_WIDE + 0.5)), bay = side.wide / n;
        if (!side.seen || n < 2 || (side !== at.sides[0] && side !== at.sides[2] && traits & BLIND_SIDES)) continue;
        const span = twice && n > 3 ? 2 : 1;
        const first = Math.floor(pattern * Math.max(1, Math.ceil(n / 2) - span + 1));
        const columns = n - span - first > first + span - 1 ? [first, n - span - first] : [first];
        for (const column of columns) {
          this.on(at, side, (column + span / 2) * bay - side.wide / 2, lower + start * high, bay * span - 0.12, (count - start) * high, deep, BALCONY, paint, seed + ((column % 4) + 0.2) / 4096, lower, high);
        }
      }
    }
    if (shops && far < 150) this.shopfronts(at, over, far < 95);
    if (h < 34 && w * d < 620 && random() < 0.58) this.tiled(at, close);
    else this.flatRoof(at, paint, far < 130);
  }

  /** Boards of all sizes over the shops, and awnings. */
  private shopfronts(at: Lot, inset: number, cloths: boolean) {
    const { random } = at;
    for (const side of at.sides) {
      if (!side.seen) continue;
      const wide = side.wide - inset * 2, n = Math.max(1, Math.floor(wide / SHOP_WIDE + 0.5)), bay = wide / n;
      for (let i = 0; i < n; i++) {
        const along = (i + 0.5) * bay - wide / 2;
        const tall = 0.78 + random() * 0.34, deep = 0.16 + random() * 0.4;
        this.on(at, side, along, 3.14 + random() * 0.1, bay * (0.9 + random() * 0.08), tall, deep, BOARD, 0x6d6d6b, random(), 3, 0, 0, inset);
        if (cloths && random() < 0.34) this.on(at, side, along, 2.78, bay * 0.86, 0.05, 1.5, CLOTH, pick(CLOTHS, random()), random(), 3, 0, 0.3, inset + 0.06, 2);
      }
    }
  }

  /** A roof of red tiles that slopes to all four sides, over eaves. */
  private tiled(at: Lot, chimneys: boolean) {
    const { building: { turn, w, d, h }, x, y, z, random, seed } = at;
    const tiles = pick(TILES, random()), long = w > d;
    const a = (long ? w : d) / 2 + 0.6, c = (long ? d : w) / 2 + 0.6;
    const rise = Math.min(3.6, c * 0.4), ridge = Math.max(0, a - c);
    this.facades.add(x, y + h - 0.02, z, turn, w + 1.2, 0.2, d + 1.2, PLAIN, 0xc9c5ba, seed, 0, h);
    this.props.use({ color: tiles, rough: 0.85, grain: -1 }).at(x, y + h + 0.17, z, (b) => {
      b.face([-a, 0, c], [a, 0, c], [ridge, rise, 0], [-ridge, rise, 0]);
      b.face([a, 0, -c], [-a, 0, -c], [-ridge, rise, 0], [ridge, rise, 0]);
      b.face([a, 0, c], [a, 0, -c], [ridge, rise, 0], [ridge, rise, 0]);
      b.face([-a, 0, -c], [-a, 0, c], [-ridge, rise, 0], [-ridge, rise, 0]);
    }, 0, long ? turn : turn + Math.PI / 2);
    if (!chimneys) return;
    for (let k = 0; k < 2; k++) {
      const ax = (random() - 0.5) * w * 0.7, az = (random() - 0.5) * d * 0.7;
      this.onRoof(at, ax, h, az, (px, py, pz) => this.facades.add(px, py, pz, turn, 0.55 + random() * 0.5, rise * 0.62 + 1.1, 0.55, PLAIN, random() < 0.5 ? 0x9b6a55 : 0xb9b2a4, seed, 0, h, 0, 0, 2));
    }
  }

  /** What stands on flat roofs: the stairs' housing, tanks, water heaters and dishes. */
  private flatRoof(at: Lot, paint: number, close: boolean) {
    const { building: { turn, w, d, h }, random, seed } = at;
    if (w * d < 60) return;
    const size = Math.min(3 + random() * 2.2, Math.min(w, d) * 0.5);
    const ax = (random() - 0.5) * (w - size - 1.6), az = (random() - 0.5) * (d - size - 1.6);
    this.onRoof(at, ax, h, az, (x, y, z) => this.facades.add(x, y, z, turn, size, 2.5 + random() * 0.6, size * 0.8, PLAIN, paint, seed, 0, 60, 0, 0, 1));
    // Some have one more floor, set back
    if (h > 14 && Math.min(w, d) > 9 && random() < 0.3) {
      this.onRoof(at, 0, h, 0, (x, y, z) => this.facades.add(x, y, z, turn, w - 4.2, 3, d - 4.2, FLATS, paint, seed, at.busy, h));
      return;
    }
    if (!close) return;
    const spot = () => [(random() - 0.5) * (w - 2.6), (random() - 0.5) * (d - 2.6)] as const;
    const { small: props } = this;
    if (random() < 0.6) {
      const [px, pz] = spot(), tank = random() < 0.5 ? { color: 0x2f5f9a, rough: 0.5 } : { color: 0xb9bdbd, rough: 0.35, metal: 0.6 };
      this.onRoof(at, px, h, pz, (x, y, z) => props.at(x, y, z, (b) => {
        for (let k = 0; k < 1 + random() * 2; k++) b.use(tank).at(k * 1.3, 0, 0, () => b.post(0.55, 0.55, 1.5, 8));
      }, 0, turn));
    }
    for (let k = 0; k < random() * 3; k++) {
      // A sheet of black pipes under glass, and its tank
      const [px, pz] = spot();
      this.onRoof(at, px, h, pz, (x, y, z) => props.at(x, y, z, (b) => {
        b.use({ color: 0x10161f, rough: 0.12, metal: 0.2 }).at(0, 0.75, 0, () => b.box(1.9, 0.08, 1.3), 0.7);
        b.use({ color: 0xc9cdce, rough: 0.35, metal: 0.5 }).bar([-0.95, 1.35, -0.62], [0.95, 1.35, -0.62], 0.27, 7);
      }, 0, turn + 0.4));
    }
    for (let k = 0; k < 1 + random() * 3; k++) {
      const [px, pz] = spot(), way = 0.4 + random() * 0.4;
      this.onRoof(at, px, h, pz, (x, y, z) => this.dish(x, y, z, way));
    }
  }

  private dish(x: number, y: number, z: number, turn: number) {
    this.small.at(x, y, z, (b) => {
      b.use({ color: 0x777b7e, rough: 0.6 }).post(0.04, 0.03, 1.1, 4);
      b.use({ color: 0xd2d3d0, rough: 0.55 }).at(0, 1.15, 0.1, () => b.lathe([[0.02, 0], [0.46, 0.14], [0.02, 0.05]], 8), 1.05);
    }, 0, turn);
  }

  /** A small old house with a tiled roof. */
  private cottage(at: Lot) {
    const { random } = at;
    this.body(at, STUCCO, pick(HOUSES, random()));
    this.tiled(at, at.far < 120);
  }

  /** Tall blocks of flats, as in every newer part of the city. */
  private tallFlats(at: Lot) {
    const { building: { turn, w, d, h }, random, seed, far } = at;
    const paint = pick([0xe2dfd6, 0xd6cfc2, 0xc9cbcb, 0xdcc9ac, 0xb9a893, 0xebe9e3], random());
    const { lower, count, high } = storeys(h, false);
    this.body(at, FLATS, paint);
    if (far < 420) {
      const pattern = random(), deep = 1.3 + random() * 0.5;
      for (const side of at.sides) {
        const n = Math.max(1, Math.floor(side.wide / ROOM_WIDE + 0.5)), bay = side.wide / n;
        if (!side.seen || n < 3) continue;
        for (const column of [Math.floor(pattern * n * 0.5), n - 1 - Math.floor(pattern * n * 0.5)]) {
          this.on(at, side, (column + 0.5) * bay - side.wide / 2, lower + high, bay - 0.1, (count - 1) * high, deep, BALCONY, paint, seed + ((column % 4) + 0.2) / 4096, lower, high);
        }
      }
    }
    // A strip of another colour over the stairs, up to a crown
    const strip = pick([0x8a8d8f, 0xa06a4e, 0x6d7f88, 0xc9c5ba], random());
    this.onRoof(at, 0, h, 0, (x, y, z) => this.facades.add(x, y, z, turn, w * 0.42, 4.2, d * 0.5, PLAIN, strip, seed, 0, 60));
    if (random() < 0.6) this.onRoof(at, 0, h, 0, (x, y, z) => this.facades.add(x, y, z, turn, w + 0.5, 0.5, d + 0.5, PLAIN, strip, seed, 0, 60));
  }

  /** Halls of sheet metal, with an office in front and light from above. */
  private works(at: Lot) {
    const { building: { turn, w, d, h }, random, seed, far } = at;
    const sheet = pick(SHEETS, random()), size = w * d;
    if (size < 320) {
      this.body(at, random() < 0.5 ? STUCCO : BANDS, pick(OFFICES, random()), PUBLIC_HOUSE);
      this.flatRoof(at, sheet, far < 120);
      return;
    }
    this.body(at, SHED, sheet);
    // Long humps of glass or tin on the roof
    const long = w > d, across = long ? d : w, along = (long ? w : d) * 0.86, rows = Math.min(4, Math.floor(across / 13));
    for (let k = 0; k < rows; k++) {
      const off = ((k + 0.5) / rows - 0.5) * across;
      this.onRoof(at, long ? 0 : off, h, long ? off : 0, (x, y, z) => this.facades.add(x, y, z, turn, long ? along : 2.6, 1, long ? 2.6 : along, PLAIN, 0x9fa9ae, seed, 0, 60));
    }
    const front = at.sides.find((side) => side.seen && side.wide > 14);
    if (front && far < 260) {
      if (random() < 0.7) this.on(at, front, (random() - 0.5) * front.wide * 0.3, h - 0.9, Math.min(front.wide * 0.5, 15), 2, 0.3, BOARD, 0x8a8c8c, random(), 9);
      if (h > 6 && random() < 0.55) this.on(at, front, (random() < 0.5 ? -1 : 1) * (front.wide / 2 - 6), -1, 11, Math.min(h, 8.5) + 1, 5, BANDS, pick(OFFICES, random()), seed, -1, SHOPS_BELOW);
    }
  }

  /** Schools, hospitals, offices of the state. */
  private publicHouse(at: Lot) {
    const { building: { w, d, h }, random, far } = at;
    const size = w * d;
    if (h > 26 || size > 4200) {
      this.body(at, random() < 0.6 ? STONE : BANDS, pick(HALLS, random()), PUBLIC_HOUSE);
      this.flatRoof(at, 0xb5b3ad, far < 150);
      return;
    }
    const paint = pick(HALLS, random());
    this.body(at, STUCCO, paint, PUBLIC_HOUSE);
    if (Math.min(w, d) < 24 && random() < 0.75) this.tiled(at, false);
    else this.flatRoof(at, paint, far < 150);
    // The way in, under a roof of its own
    const front = at.sides.find((side) => side.seen && side.wide > 15);
    if (front && far < 220) this.on(at, front, 0, -1, 6.5, h + 2, 1.6, GLASS, pick(TINTS, random()), random(), -1);
  }

  /** Offices, shops of several floors, hotels. */
  private offices(at: Lot) {
    const { building: { turn, w, d, h }, random, seed, far } = at;
    const size = w * d, kind = random();
    if (size > 2600 && h < 32) {
      // A shopping centre: closed walls with big boards, glass at the corner
      this.body(at, random() < 0.5 ? STONE : BANDS, pick(OFFICES, random()), PUBLIC_HOUSE + SHOPS_BELOW);
      for (const side of at.sides) {
        if (!side.seen || far > 420) continue;
        for (let k = 0; k < Math.min(3, side.wide / 28); k++) this.on(at, side, (random() - 0.5) * (side.wide - 18), h * 0.62 + random() * 1.5, 10.4, 2.4, 0.5, BOARD, 0x5a5c5e, random(), 9);
        this.on(at, side, side.wide / 2 - 7, -1, 13, h + 3.4, 2.6, GLASS, pick(TINTS, seed), seed, -1);
      }
      this.flatRoof(at, 0x9a9c9c, false);
      return;
    }
    const wall = kind < 0.5 ? GLASS : kind < 0.8 ? BANDS : STONE;
    const paint = wall === GLASS ? pick(TINTS, random()) : pick(OFFICES, random());
    const shops = far < 120 && random() < 0.7;
    if (h > 26 && wall === GLASS && Math.min(w, d) > 14) {
      // A wider part below
      this.facades.add(at.x, at.y - BELOW, at.z, turn, w, 9 + BELOW, d, STONE, 0x9a958c, seed, at.busy, -BELOW, SHOPS_BELOW);
      this.facades.add(at.x, at.y + 9, at.z, turn, w - 3, h - 9, d - 3, GLASS, paint, seed, at.busy, 9);
    } else this.body(at, wall, paint, shops ? SHOPS_BELOW : 0);
    if (shops) this.shopfronts(at, 0, false);
    if (far < 300 && random() < 0.4) {
      const front = at.sides.find((side) => side.seen);
      if (front) this.on(at, front, 0, h - 1.4, Math.min(front.wide * 0.7, 10.4), 1.9, 0.35, BOARD, 0x55585a, random(), 20);
    }
    this.flatRoof(at, 0x8d8f8f, far < 130);
    if (h > 24) this.onRoof(at, 0, h, 0, (x, y, z) => this.facades.add(x, y, z, turn, w * 0.5, 3.4, d * 0.5, PLAIN, 0x7d8182, seed, 0, 60));
  }
}

/** A building and all that is known of the place it stands on. */
interface Lot {
  building: Building;
  x: number;
  y: number;
  z: number;
  far: number;
  sides: Side[];
  random: () => number;
  seed: number;
  busy: number;
}

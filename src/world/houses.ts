import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial, type Material } from 'three';
import type { Builder } from '../render/Builder';
import { ORDER } from '../render/shared';
import { BuildingKind, type Building } from '../sim/d100';
import { hash01 } from '../core/math';
import {
  BALCONY, BANDS, BLIND_SIDES, BOARD, CLOTH, ESTATE, FLATS, GLASS, NEW_FLATS, PLAIN, PUBLIC_HOUSE, RAW_SIDES, ROOM_WIDE, SHED, SHOP_WIDE, SHOPS_BELOW, STONE,
  storeys, STUCCO
} from './facade';
import { thinInstances, type Level } from './detail';
import type { District } from './districts';

/** Newer flats are white and grey, with something darker or the colour of wood beside it. */
const FRESH = [0xe9e8e4, 0xe2e1dc, 0xd2d3d1, 0xb9bcbd, 0x8d9193, 0xcdbfa9, 0xe6dfd0, 0xa39a8c];
const PANELS = [0x4b5054, 0x6b4d35, 0x85603f, 0x34383b, 0x9a9da0, 0x7c5a48];
const ESTATES = [0xe6e1d4, 0xdcd8cf, 0xe3d3b4, 0xd3d6d6, 0xe8e6e0, 0xd9c6ae];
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

/** A number from 0 to 1 that all buildings in the same square of 260 m share. */
const groupOf = (x: number, z: number) => hash01(Math.floor(x / 260) * 3.17 + Math.floor(z / 260) * 7.79 + 0.5);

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
  constructor(private readonly facades: Facades, private readonly props: Builder, private readonly small: Builder, private readonly district: District) {}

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
    else if (h > 40 || this.inEstate(building)) this.estate(at);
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
    const { building: { turn, w, d, h }, x, y, z, far, random, seed, busy } = at, { district } = this;
    const fresh = h > 11 && random() < district.fresh;
    const paint = pick(fresh ? FRESH : district.paints, random());
    const shops = h > 8 && random() < (far < 90 ? 0.8 : 0.45);
    const { lower, count, high } = storeys(h, shops);
    const raw = !fresh && random() < district.raw, blind = raw || random() < 0.5;
    const traits = (shops ? SHOPS_BELOW : 0) + (blind ? BLIND_SIDES : 0) + (fresh ? NEW_FLATS : 0) + (raw ? RAW_SIDES : 0);
    const close = far < 210, narrow = Math.min(w, d);
    // The floors above the shops often stand out over the pavement
    const over = shops && close && narrow > 9 && random() < 0.5 ? 1.1 : 0;
    if (over) {
      this.facades.add(x, y - BELOW, z, turn, w - over * 2, lower + BELOW + 0.02, d - over * 2, FLATS, paint, seed, busy, -BELOW, traits);
      this.facades.add(x, y + lower, z, turn, w, h - lower, d, FLATS, paint, seed, busy, lower, traits);
    } else this.body(at, FLATS, paint, traits);

    if (close && count > 1) {
      const pattern = random(), deep = (fresh ? 1.25 : 1.05) + random() * 0.45, start = random() < 0.25 ? 1 : 0;
      const bays = !fresh && random() < district.bays, whole = !bays && random() < (fresh ? 0.3 : 0.2), twice = random() < (fresh ? 0.6 : 0.3);
      // Some bays have a colour of their own
      const own = random() < 0.35 ? pick(district.paints, random()) : paint;
      for (const side of at.sides) {
        const n = Math.max(1, Math.floor(side.wide / ROOM_WIDE + 0.5)), bay = side.wide / n;
        if (!side.seen || n < 2 || (side !== at.sides[0] && side !== at.sides[2] && blind)) continue;
        const span = whole ? n : twice && n > 3 ? 2 : 1;
        const first = Math.floor(pattern * Math.max(1, Math.ceil(n / 2) - span + 1));
        const columns = n - span - first > first + span - 1 ? [first, n - span - first] : [first];
        for (const column of columns) {
          const along = (column + span / 2) * bay - side.wide / 2, up = lower + start * high, tall = (count - start) * high;
          if (bays) this.on(at, side, along, up, bay * span - 0.1, tall + 0.5, deep, FLATS, own, seed, 9, 0);
          else this.on(at, side, along, up, bay * span - 0.12, tall, deep, BALCONY, paint, seed + ((column % 4) + 0.2) / 4096, lower, fresh ? -high : high);
        }
      }
    }
    if (fresh) {
      // A panel of another colour from the ground up over the roof
      const front = at.sides.find((side) => side.seen && side.wide > 9);
      if (front) this.on(at, front, (random() - 0.5) * (front.wide - 4), lower, 1.5 + random() * 1.4, h - lower + 1.2, 0.22, PLAIN, pick(PANELS, random()), seed, lower, 0, 0, 0, 0);
    }
    if (shops && far < 150) this.shopfronts(at, over, far < 95);
    if (blind && far < 130 && h > 15 && random() < district.posters) this.poster(at);
    if (h < 34 && w * d < 620 && random() < district.tiles * (fresh ? 0.5 : 1)) this.tiled(at, close);
    else this.flatRoof(at, paint, far < 130);
  }

  /** A big poster on a side wall without windows. */
  private poster(at: Lot) {
    const { building: { h }, random } = at;
    const side = [at.sides[1], at.sides[3]].find(({ seen, wide }) => seen && wide > 7);
    if (!side) return;
    const w = Math.min(side.wide - 1.6, 8 + random() * 5), tall = Math.min(h - 8, w * (0.75 + random() * 0.6));
    this.on(at, side, 0, h - tall - 1.6 - random() * 1.5, w, tall, 0.18, BOARD, 0x77777a, random(), 20);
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
    this.body(at, STUCCO, pick(this.district.paints, random()));
    this.tiled(at, at.far < 120);
  }

  /** Towers stand in groups: whole squares of 260 m have them, or none. */
  private inEstate({ x, z, w, d, h }: Building) {
    const size = w * d;
    return h > 13 && size > 190 && size < 1500 && Math.min(w, d) > 11 && Math.max(w, d) < Math.min(w, d) * 3.4 && groupOf(x, z) < this.district.estates;
  }

  /** A tower of a housing estate. Those of one group are alike: their plan, their colours, and nearly the number of floors. */
  private estate(at: Lot) {
    const { building: { x, z, turn, w, d }, random, busy, far } = at;
    const group = groupOf(x, z) * 61.7, trait = (k: number) => hash01(group + k * 3.3), seed = Math.floor(trait(1) * 1024) / 1024;
    const h = Math.max(at.building.h, 35.4 + (Math.floor(trait(2) * 8) + Math.floor(random() * 2.4)) * 2.9);
    const wide = w >= d, a = wide ? w : d, b = wide ? d : w, facing = wide ? turn : turn + Math.PI / 2;
    const paint = pick(ESTATES, trait(3)), panel = pick(PANELS, trait(4)), { lower, count, high } = storeys(h, false);
    const c = Math.cos(facing), s = Math.sin(facing);
    /** A part of the tower, in metres along its longer side and across it. */
    const part = (along: number, up: number, size: number, tall: number, deep: number, kind: number, color: number, traits = 0, level: Level = 0) =>
      this.facades.add(at.x + along * c, at.y + up, at.z - along * s, facing, size, tall, deep, kind, color, seed, busy, up, traits, 0, level);
    const columns = (places: readonly number[], size: number, deep: number, inset: number, sort: 1 | -1) => {
      if (far > 420) return;
      for (const side of wide ? [at.sides[0], at.sides[2]] : [at.sides[1], at.sides[3]]) {
        if (side.seen) places.forEach((along, k) => this.on(at, side, along, lower + high, size, (count - 1) * high, deep, BALCONY, paint, seed + ((k % 4) + 0.2) / 4096, lower, sort * high, 0, inset));
      }
    };
    const style = Math.floor(trait(5) * 3);
    if (style === 0) {
      // Two wings with the stairs between them
      for (const way of [-1, 1]) part(way * a * 0.3, -BELOW, a * 0.4, h + BELOW, b, FLATS, paint, ESTATE);
      part(0, -BELOW, a * 0.21, h + BELOW + 3.2, b * 0.72, FLATS, panel, BLIND_SIDES);
      columns([-a * 0.3, a * 0.3], Math.min(a * 0.2, 4.4), 1.3, 0, 1);
    } else if (style === 1) {
      // Balconies of glass from end to end, a tall panel, and a frame over the roof
      part(0, -BELOW, a, h + BELOW, b - 2.6, FLATS, paint, NEW_FLATS);
      columns([-a * 0.27, a * 0.27], a * 0.4, 1.4, 1.3, -1);
      part(0, 0, a * 0.1, h + 3.4, b - 0.6, PLAIN, panel);
      part(0, h + 3, a * 0.94, 0.5, b - 1, PLAIN, paint);
      part(0, h, a * 0.5, 3, b * 0.45, PLAIN, 0x8d9092);
    } else {
      part(0, -BELOW, a, h + BELOW, b, FLATS, paint, ESTATE + (trait(6) < 0.5 ? BLIND_SIDES : 0));
      columns([-a / 2 + 2.3, a / 2 - 2.3], 4, 1.4, 0, trait(7) < 0.5 ? 1 : -1);
      part(0, h, a * 0.44, 4.2, b * 0.55, PLAIN, panel);
      part(0, h + 0.4, a + 0.6, 0.6, b + 0.6, PLAIN, panel);
    }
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

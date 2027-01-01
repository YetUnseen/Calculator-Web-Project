import { Group, Mesh, type Material } from 'three';
import { hash01 } from '../core/math';
import { Builder } from '../render/Builder';
import type { D100Map } from '../sim/d100';

/**
 * Where the land walls of Constantinople stand, from the Golden Horn past Edirnekapı to Topkapı, in the game's world: x and z.
 * Traced along the strip that the real houses and streets leave free there.
 */
const LINE: readonly (readonly [number, number])[] = [
  [3443, -4427], [3421, -4389], [3392, -4338], [3364, -4286], [3333, -4233], [3299, -4179], [3280, -4115], [3274, -4049], [3279, -3987],
  [3292, -3925], [3311, -3872], [3335, -3836], [3306, -3794], [3259, -3756], [3212, -3719], [3163, -3682], [3115, -3644], [3081, -3592],
  [3056, -3544], [3026, -3497], [2987, -3451], [2948, -3403], [2909, -3354], [2874, -3302], [2839, -3251], [2806, -3200], [2773, -3150],
  [2740, -3100], [2704, -3049], [2667, -2998], [2634, -2947], [2605, -2895], [2581, -2841], [2551, -2789], [2514, -2741], [2476, -2694],
  [2424, -2659], [2377, -2620], [2337, -2575], [2297, -2530], [2257, -2485], [2225, -2433], [2201, -2377], [2178, -2320], [2145, -2273],
  [2095, -2236], [2051, -2188], [2023, -2135], [1997, -2081], [1970, -2028], [1944, -1975], [1930, -1948]
];
/** Where streets run through the inner wall, and where streets or houses leave no room for the outer one: metres along the line. */
const INNER_GAPS = [[422, 441], [594, 597], [1113, 1181], [1431, 1448], [2045, 2163], [2749, 2791]] as const;
const OUTER_GAPS = [
  [11, 27], [341, 455], [922, 966], [981, 1114], [1131, 1366], [1427, 1442], [1895, 1971], [2043, 2102], [2125, 2134], [2204, 2270], [2749, 2791]
] as const;

/** The stretch of the D-100 they can be seen from. */
const FROM = 45600, TO = 51200;
/** Metres between two towers, and the length of a piece of wall: a whole number of pieces fits between two towers. */
const TOWERS = 54, PIECE = 9;
/** How far the outer wall stands in front of the inner one. */
const AHEAD = 16;
const PIECES_PER_MESH = 84;

const STONE = [0xa89c86, 0x9d927e, 0xafa490, 0x958b77].map((color) => ({ color, rough: 0.95, grain: 1 }));
const BRICK = { color: 0x8b5d4a, rough: 0.95, grain: 1 };

const inside = (gaps: readonly (readonly [number, number])[], from: number, to: number) => gaps.some(([a, b]) => from < b && to > a);

/** A strong inner wall with square and eight-sided towers, and a lower one before it. Parts have crumbled. */
export class LandWalls {
  readonly group = new Group();
  private readonly work: Iterator<void>;
  private done = false;
  private began = 0;

  constructor(private readonly map: D100Map, private readonly material: Material) {
    this.group.visible = false;
    this.work = this.build();
  }

  /** @param idle whether there is time to make more. Returns whether something is still missing. */
  update(playerS: number, idle: boolean) {
    const near = this.group.visible = playerS > FROM && playerS < TO;
    if (!near) return false;
    if (!this.done && idle) {
      this.began = performance.now();
      this.done = this.work.next().done === true;
    }
    return !this.done;
  }

  private * build(): Generator<void> {
    const at = { x: 0, z: 0, tx: 0, tz: 1 };
    const lengths = LINE.slice(1).map(([x, z], i) => Math.hypot(x - LINE[i][0], z - LINE[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    const find = (along: number) => {
      let i = 0;
      while (i < lengths.length - 1 && along > lengths[i]) along -= lengths[i++];
      const [x, z] = LINE[i], tx = (LINE[i + 1][0] - x) / lengths[i], tz = (LINE[i + 1][1] - z) / lengths[i];
      return Object.assign(at, { x: x + tx * along, z: z + tz * along, tx, tz });
    };
    let b = new Builder(), origin = find(0), ox = Math.round(origin.x), oz = Math.round(origin.z);
    const finish = () => {
      if (!b.vertexCount) return;
      const mesh = new Mesh(b.build(), this.material);
      mesh.position.set(ox, 0, oz);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    const count = Math.floor(total / PIECE);
    for (let i = 0; i < count; i++) {
      if (i && i % PIECES_PER_MESH === 0) {
        finish();
        origin = find(i * PIECE);
        b = new Builder();
        ox = Math.round(origin.x);
        oz = Math.round(origin.z);
      }
      const from = i * PIECE, { x, z, tx, tz } = find(from + PIECE / 2), turn = Math.atan2(tx, tz);
      // Out is where the enemy came from: the west, where the road is
      const draw = (out: number, along: number, what: (b: Builder) => void) => {
        const px = x - tz * out + tx * along, pz = z + tx * out + tz * along;
        b.at(px - ox, this.map.ground(px, pz), pz - oz, what, 0, turn);
      };
      const r = (k: number) => hash01(i * 1.37 + k * 7.7);
      // Whole stretches of it lie in ruins, not single pieces
      const ruin = hash01(Math.floor(i / 5) * 3.1) < 0.24 ? 0.45 + r(1) * 0.35 : 1;
      if (!inside(INNER_GAPS, from, from + PIECE)) draw(0, 0, () => this.wall(b, 11.5 * ruin, 4.8, ruin === 1, r));
      if (!inside(OUTER_GAPS, from, from + PIECE)) draw(AHEAD, 0, () => this.wall(b, 6.6 * (r(2) < 0.2 ? 0.6 : 1), 2, r(3) < 0.6, r));
      const nth = Math.round(from / TOWERS);
      if (from % TOWERS === 0 && !inside(INNER_GAPS, from - 6, from + 6)) draw(4.5, -PIECE / 2, () => this.tower(b, nth, 18 * (r(4) < 0.28 ? 0.55 + r(5) * 0.2 : 1), 5.2, r));
      if (from % TOWERS === TOWERS / 2 && !inside(OUTER_GAPS, from - 4, from + 4)) draw(AHEAD + 2, -PIECE / 2, () => this.tower(b, 0, 9.5, 2.8, r));
      if (performance.now() - this.began > 1.5) yield;
    }
    finish();
  }

  /** A piece of wall: pale stone with bands of brick all the way through, and battlements on the outer edge. */
  private wall(b: Builder, height: number, thick: number, whole: boolean, r: (k: number) => number) {
    b.use(STONE[Math.floor(r(6) * STONE.length)]).at(0, height / 2 - 3, 0, () => b.box(thick, height + 6, PIECE + 0.3));
    for (let y = 2.6; y < height - 0.6; y += 2.7) b.use(BRICK).at(0, y, 0, () => b.box(thick + 0.1, 0.55, PIECE + 0.3));
    if (!whole) return;
    for (let k = 0; k < 3; k++) {
      if (r(10 + k) < 0.3) continue;
      b.use(STONE[k]).at(-thick / 2 + 0.45, height + 0.8, (k - 1) * 3, () => b.box(0.9, 1.9, 1.9));
    }
  }

  private tower(b: Builder, nth: number, height: number, half: number, r: (k: number) => number) {
    const stone = STONE[Math.floor(r(7) * STONE.length)], eight = nth % 3 === 1;
    b.use(stone).at(0, -4, 0, () => (eight ? b.post(half * 1.12, half * 1.08, height + 4, 8) : b.box(half * 2, (height + 4) * 2, half * 2)), 0, eight ? Math.PI / 8 : 0);
    for (let y = 2.6; y < height - 0.6; y += 2.7) {
      b.use(BRICK).at(0, y, 0, () => (eight ? b.post(half * 1.13, half * 1.13, 0.55, 8) : b.box(half * 2 + 0.12, 0.55, half * 2 + 0.12)), 0, eight ? Math.PI / 8 : 0);
    }
    // Dark openings towards the outside
    if (height > 14) for (const z of [-half * 0.45, half * 0.45]) b.use({ color: 0x1c1a17, rough: 1 }).at(-half * (eight ? 1.02 : 1), height * 0.72, z, () => b.box(0.5, 1.8, 1.1));
    if (eight || height < 9) return;
    for (const [x, z] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]) {
      if (hash01(nth * 2.3 + x * 5 + z * 11) < 0.25) continue;
      b.use(stone).at(x * (half - 0.5), height + 0.7, z * (half - 0.5), () => b.box(half * 0.4, 1.7, half * 0.4));
    }
  }
}

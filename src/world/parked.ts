import type { Builder } from '../render/Builder';

/** From the front to the back: place along the car, half its width, height of its waist, and half the width and the height of its roof. */
type Section = readonly [z: number, wide: number, waist: number, roofWide?: number, roof?: number];

const SHAPES: readonly (readonly Section[])[] = [
  // A small car, a saloon and a van
  [[-2.02, 0.7, 0.62], [-1.88, 0.83, 0.74], [-1, 0.88, 0.94], [-0.2, 0.88, 0.96, 0.64, 1.45], [1.3, 0.88, 1, 0.62, 1.44], [1.92, 0.84, 1], [2.03, 0.76, 0.86]],
  [[-2.26, 0.7, 0.6], [-2.1, 0.84, 0.71], [-1.1, 0.9, 0.93], [-0.25, 0.9, 0.95, 0.64, 1.43], [0.95, 0.9, 0.97, 0.62, 1.42], [1.66, 0.88, 1.01], [2.2, 0.85, 0.99], [2.32, 0.76, 0.84]],
  [[-2.12, 0.74, 0.74], [-1.98, 0.86, 0.92], [-1.4, 0.9, 1.07], [-0.78, 0.9, 1.08, 0.75, 1.8], [2.02, 0.9, 1.08, 0.77, 1.82], [2.1, 0.88, 1.06], [2.14, 0.84, 0.9]]
];
const PAINTS = [0xe8eaeb, 0xe8eaeb, 0xdfe2e3, 0xc2c7ca, 0x8d949a, 0x5d656c, 0x2a2d31, 0x17191c, 0x7c1f1f, 0x23406f, 0x51606b, 0xb9a88a];
const GLASS = { color: 0x10151a, rough: 0.08 }, DARK = { color: 0x0c0d0e, rough: 0.9 };
const SILL = 0.27;

/** A car that somebody left here, seen from some way off. It points along z. About a hundred triangles. */
export function parkedCar(b: Builder, random: () => number) {
  const type = random(), list = SHAPES[type < 0.5 ? 0 : type < 0.84 ? 1 : 2];
  const first = list.findIndex((section) => section.length > 3), last = list.length - 1 - [...list].reverse().findIndex((section) => section.length > 3);
  const paint = { color: PAINTS[Math.floor(random() * PAINTS.length)], rough: 0.3, metal: 0.2 };
  const quad = (flip: boolean, p: number, q: number, r: number, s: number) => {
    if (flip) { b.triangle(p, r, q); b.triangle(p, s, r); }
    else { b.triangle(p, q, r); b.triangle(p, r, s); }
  };
  const ends = [list[0], list[list.length - 1]];
  for (const side of [1, -1]) {
    const flip = side < 0;
    b.use(paint);
    const low = list.map(([z, wide]) => b.vertex(side * wide * 0.97, SILL, z, side, -0.15, 0));
    const high = list.map(([z, wide, waist]) => b.vertex(side * wide, waist, z, side * 0.85, 0.5, 0));
    for (let i = 1; i < list.length; i++) quad(flip, low[i], low[i - 1], high[i - 1], high[i]);
    b.use(GLASS);
    const roof = [first, last].map((i) => b.vertex(side * list[i][3]!, list[i][4]!, list[i][0], side * 0.9, 0.4, 0));
    const waist = list.slice(first - 1, last + 2).map(([z, wide, y]) => b.vertex(side * wide * 0.97, y, z, side * 0.9, 0.3, 0));
    quad(flip, waist[1], waist[0], roof[0], roof[0]);
    quad(flip, waist[2], waist[1], roof[0], roof[1]);
    quad(flip, waist[3], waist[2], roof[1], roof[1]);
    // Wheels: a dark disc and a lighter one on it
    for (const z of [list[0][0] + 0.84, list[list.length - 1][0] - 0.82]) {
      for (const [r, x, finish] of [[0.33, 0.905, DARK], [0.2, 0.912, { color: 0x8a9094, rough: 0.5 }]] as const) {
        b.use(finish);
        const rim = Array.from({ length: 8 }, (_, k) => b.vertex(side * x, 0.32 + Math.sin(k * 0.785) * r, z - Math.cos(k * 0.785) * r, side, 0, 0));
        for (let k = 2; k < 8; k++) { if (flip) b.triangle(rim[0], rim[k], rim[k - 1]); else b.triangle(rim[0], rim[k - 1], rim[k]); }
      }
    }
  }
  const across = ([z, wide, y]: Section, k = 1) => [[-wide * k, y, z], [wide * k, y, z]] as const;
  const over = ([z, , , wide, y]: Section) => [[-wide!, y!, z], [wide!, y!, z]] as const;
  const sheet = (front: readonly (readonly number[])[], back: readonly (readonly number[])[]) => b.face(front[0], back[0], back[1], front[1]);
  b.use(paint);
  for (let i = 1; i < list.length; i++) if (i < first || i > last + 1) sheet(across(list[i - 1]), across(list[i]));
  sheet(over(list[first]), over(list[last]));
  b.use(GLASS);
  sheet(across(list[first - 1], 0.92), over(list[first]));
  sheet(over(list[last]), across(list[last + 1], 0.92));
  ends.forEach(([z, wide, waist], back) => {
    const way = back ? 1 : -1, out = z + way * 0.012;
    const plate = (x0: number, x1: number, y0: number, y1: number, at: number) => (back
      ? b.face([x0, y0, at], [x1, y0, at], [x1, y1, at], [x0, y1, at]) : b.face([x1, y0, at], [x0, y0, at], [x0, y1, at], [x1, y1, at]));
    b.use(paint);
    plate(-wide, wide, SILL, waist, z);
    b.use(DARK);
    plate(-wide * 0.96, wide * 0.96, SILL, SILL + 0.14, out);
    b.use(back ? { color: 0x8a1310, rough: 0.3 } : { color: 0xcfd6da, rough: 0.2 });
    plate(-wide * 0.98, -wide * 0.55, waist - 0.17, waist - 0.02, out);
    plate(wide * 0.55, wide * 0.98, waist - 0.17, waist - 0.02, out);
  });
  // The dark under it
  b.use({ color: 0x050505, rough: 1 });
  const [front, rear] = [ends[0][0] + 0.1, ends[1][0] - 0.1];
  b.face([-0.8, 0.07, rear], [0.8, 0.07, rear], [0.8, 0.07, front], [-0.8, 0.07, front]);
}

import { clamp } from '../core/math';
import type { Finish } from '../render/Builder';
import { BONE, type CabinBuilder } from './CabinBuilder';
import { STUFF } from './cabinMaterial';
import type { CabinDesign } from './cabins';
import { roundedLoop, roundRect, rounded, sheet, slab } from './sheet';
import { stitches } from './shell';

const DARK: Finish = { color: 0x101113, rough: 0.6, grain: STUFF.soft }, CHROME: Finish = { color: 0xb4bbc0, rough: 0.2, metal: 1 };

const DEGREE = Math.PI / 180;

/** The larger of two numbers, but round where they meet. */
const softMax = (a: number, b: number, k: number) => { const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1); return b + (a - b) * h + k * h * (1 - h); };

/** The rim of a steering wheel. Places on it are angles from its top, clockwise. */
export class Rim {
  readonly r: number;
  /** Half its thickness. */
  readonly thick: number;
  /** Half the angles that are left open at the top and at the bottom. */
  readonly gaps: readonly [number, number];
  private readonly form: CabinDesign['wheel']['form'];

  constructor({ wheel }: CabinDesign, truck: boolean) {
    this.form = wheel.form;
    this.r = wheel.r ?? (truck ? 0.225 : 0.183);
    this.thick = wheel.thick ?? 0.0155;
    this.gaps = wheel.form === 'yoke' ? [0.92, 0] : wheel.form === 'square' ? [0.98, 1.02] : [0, 0];
  }

  /** Whether hands can slide along it all the way round. */
  get whole() {
    return this.gaps[0] === 0;
  }

  at(a: number): readonly [number, number] {
    const { form, r } = this, s = Math.sin(a), c = Math.cos(a);
    if (form === 'round') return [s * r, c * r];
    if (form === 'flat') return [s * r, softMax(c * r, -0.845 * r, 0.03)];
    const p = form === 'yoke' ? 3.6 : 4.5, k = r / (Math.abs(s) ** p + Math.abs(c) ** p) ** (1 / p);
    return [s * k, c * k * (form === 'yoke' ? (c < 0 ? 0.72 : 0.66) : 0.6)];
  }

  /** The way out of the wheel there. */
  out(a: number): readonly [number, number] {
    const [x0, y0] = this.at(a - 0.01), [x1, y1] = this.at(a + 0.01), l = Math.hypot(x1 - x0, y1 - y0) || 1;
    return [-(y1 - y0) / l, (x1 - x0) / l];
  }

  /** A place on its surface. @param c around the rim: 0 on the outside, a quarter turn on the driver's side */
  skin(a: number, c: number, size = 1): readonly [number, number, number] {
    const [x, y] = this.at(a), [ox, oy] = this.out(a), cos = Math.cos(c), sin = Math.sin(c);
    const angle = Math.abs(a) / DEGREE, sporty = this.thick > 0.015 ? 1 : 0;
    // Fatter where the hands go, with a rest for the thumbs above, and a crease at the seams
    const grip = 1 + 0.07 * sporty * Math.exp(-(((angle - 95) / 20) ** 2)) - 0.045 * (Math.exp(-(((angle - 48) / 1.1) ** 2)) + Math.exp(-(((angle - 135) / 1.1) ** 2)));
    const rest = cos < 0 ? 0.42 * sporty * Math.exp(-(((angle - 64) / 9) ** 2)) * -cos : 0;
    const t = this.thick * size * (grip + rest);
    return [x + ox * cos * t, y + oy * cos * t, sin * this.thick * size * grip * 1.13];
  }
}

/** The rim with its leather, seams and mark. */
function buildRim(b: CabinBuilder, rim: Rim, { wheel, stitch }: CabinDesign) {
  const { color = 0x17181a, mark, suede } = wheel, [top, bottom] = rim.gaps, plain = rim.thick < 0.014;
  const smooth: Finish = plain ? { color, rough: 0.5, grain: STUFF.soft } : suede ? { color, rough: 0.95, grain: STUFF.suede } : { color, rough: 0.52, grain: STUFF.leather };
  // Smooth leather at the top and the bottom, rougher where the hands go
  const held: Finish = plain ? smooth : suede ? smooth : { color, rough: 0.74, grain: STUFF.leather };
  const sides = b.fine ? 18 : 9;
  const arc = (from: number, to: number, finish: Finish, size = 1) => {
    const steps = Math.max(2, Math.ceil(((to - from) / DEGREE) * (b.fine ? 0.24 : 0.11)));
    b.use(finish);
    sheet(b, steps + 1, sides + 1, (i, j) => {
      const a = from + ((to - from) * i) / steps;
      // Rounded off where the rim ends
      const end = top && Math.min(Math.abs(Math.abs(a) - top), bottom ? Math.abs(Math.PI - bottom - Math.abs(a)) : 9), close = top ? Math.sqrt(clamp((end as number) / 0.07, 0, 1)) : 1;
      return rim.skin(a, (j / sides) * Math.PI * 2, size * Math.max(close, 0.02));
    });
  };
  const first = Math.max(top, 48 * DEGREE), last = Math.PI - Math.max(bottom, 45 * DEGREE);
  if (!top) arc(-first, first, smooth);
  for (const side of [1, -1]) arc(Math.min(side * first, side * last), Math.max(side * first, side * last), held);
  if (!bottom) arc(last, Math.PI * 2 - last, smooth);
  if (mark !== undefined && !top) arc(-0.036, 0.036, { color: mark, rough: 0.7, grain: STUFF.leather }, 1.015);
  if (plain || top) return;
  // The seam along the inside
  const count = Math.floor((Math.PI * 2 * rim.r) / 0.0068), c = 150 * DEGREE;
  const angle = (i: number) => { const a = (i / count) * Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a; };
  stitches(b, stitch, count, (i) => rim.skin(angle(i), c), (i) => { const [x, y] = rim.out(angle(i)); return [x * Math.cos(c), y * Math.cos(c), Math.sin(c)]; });
}

/** The middle of a wheel in simple shapes, for as long as the modelled ones are not there. */
function simpleCentre(b: CabinBuilder, rim: Rim, { wheel, accent }: CabinDesign) {
  const { spokes, metal } = wheel, { r } = rim, wide = wheel.form === 'yoke' || wheel.form === 'square' ? 0.085 : 0.062;
  const shine: Finish = metal !== undefined ? { color: metal, rough: 0.28, metal: 0.9 } : accent === 'carbon' ? { color: 0x1c1e21, rough: 0.3, metal: 0.4 } : { color: 0x9ba3a9, rough: 0.3, metal: 1, grain: STUFF.brushed };
  const cover = roundedLoop([[-wide * 0.7, -0.058, 0.03], [wide * 0.7, -0.058, 0.03], [wide, 0.03, 0.03], [wide * 0.72, 0.056, 0.03], [-wide * 0.72, 0.056, 0.03], [-wide, 0.03, 0.03]], 5);
  for (const side of [1, -1]) {
    b.at(0, 0, -0.016, () => {
      const arm = roundedLoop([[0.03, -0.03, 0.01], [r * 0.97, -0.018, 0.004], [r * 0.97, 0.02, 0.004], [0.03, 0.026, 0.01]], 3);
      b.use(DARK);
      slab(b, arm, 0.02, 0.004);
      b.use(shine).at(0, -0.006, 0.0012, () => slab(b, roundedLoop([[0.05, -0.022, 0.004], [r * 0.95, -0.012, 0.003], [r * 0.95, -0.003, 0.003], [0.05, -0.012, 0.004]], 2), 0.006, 0.0015));
      b.use({ color: 0x08090a, rough: 0.2 }).at(r * 0.62, 0.006, 0.0025, () => slab(b, roundRect(0.05, 0.024, 0.006, 2), 0.005, 0.0015));
      b.use({ color: 0xffffff, glow: -0.8 });
      for (const k of [-1, 0, 1]) b.at(r * 0.62 + k * 0.015, 0.006, 0.0028, () => b.box(0.005, 0.0018, 0.0004));
    }, 0, 0, 0, side, 1, 1);
  }
  const down = spokes === 4 ? [-0.24, 0.24] : spokes === 3 ? [0] : [];
  for (const lean of down) b.use(shine).at(0, 0, -0.02, () => slab(b, roundedLoop([[-0.022, -r * (wheel.form === 'flat' ? 0.83 : 0.97)], [0.022, -r * (wheel.form === 'flat' ? 0.83 : 0.97)], [0.03, -0.04], [-0.03, -0.04]], 2), 0.012, 0.003), 0, 0, lean);
  b.use({ color: 0x17181a, rough: 0.66, grain: STUFF.leather }).at(0, 0, -0.004, () => slab(b, cover, 0.03, 0.008, 0.005));
  b.use(CHROME).at(0, 0, 0.0012, () => b.lathe([[0.016, 0], [0.016, 0.0025], [0.0125, 0.0025]], 24), Math.PI / 2);
}

/** Levers behind the wheel, pulled to change gear. */
function buildPaddles(b: CabinBuilder, { accent, wheel }: CabinDesign) {
  const shape = rounded([[0.0, -0.016], [0.03, -0.03, 0.01], [0.062, -0.022, 0.012], [0.072, 0.02, 0.02], [0.058, 0.066, 0.014], [0.03, 0.07, 0.014], [0.012, 0.03, 0.02], [0, 0.02]], 4);
  const finish: Finish = accent === 'carbon' ? { color: 0x1b1e21, rough: 0.24, grain: STUFF.carbon } : accent === 'metal' ? { color: 0x8d9499, rough: 0.35, metal: 0.95, grain: STUFF.brushed } : { color: 0x17181b, rough: 0.25, metal: 0.2 };
  void wheel;
  for (const side of [-1, 1]) {
    b.on(side < 0 ? BONE.leftPaddle : BONE.rightPaddle, () => b.at(0, 0, 0, () => {
      b.use(finish);
      slab(b, shape, 0.005, 0.0016);
      b.use({ color: 0xd9dde0, rough: 0.5 }).at(0.05, 0.032, 0.0006, () => { b.box(0.009, 0.0018, 0.0006); if (side > 0) b.box(0.0018, 0.009, 0.0006); });
    }, 0, 0, 0, side, 1, 1));
  }
}

/** Where the paddles hinge, from the middle of the wheel. */
export const PADDLE = { x: 0.066, y: 0.012, z: -0.04 } as const;

/** The cover of the steering column, and the levers for the indicators and the wipers. Drawn where the wheel is, but it does not turn. */
function buildColumn(b: CabinBuilder, truck: boolean) {
  b.use(DARK);
  const ring = roundRect(1, 1, 0.3, 4), n = ring.length;
  sheet(b, 5, n + 1, (i, j) => {
    const [x, y] = ring[(n - j) % n], [z, w, h, down] = [[-0.035, 0.05, 0.05, 0], [-0.045, 0.094, 0.078, -0.004], [-0.09, 0.104, 0.09, -0.012], [-0.17, 0.114, 0.104, -0.022], [-0.3, 0.12, 0.11, -0.04]][i];
    return [x * w, y * h + down, z];
  });
  for (const side of [1, -1]) {
    // A stalk that gets wider, with a ring to turn at its end
    b.use({ color: 0x131416, rough: 0.5 });
    const path = [[0.04, -0.004, -0.086, 0.0062, 0.0062], [0.09, 0.008, -0.078, 0.0066, 0.006], [0.13, 0.02, -0.07, 0.0088, 0.0066], [0.158, 0.028, -0.066, 0.0098, 0.0068], [0.164, 0.03, -0.065, 0.0082, 0.0054], [0.1645, 0.03, -0.065, 0.0002, 0.0002]] as const;
    sheet(b, path.length, 13, (i, j) => { const [x, y, z, h, d] = path[i], a = (j / 12) * Math.PI * 2; return [side * x, y + Math.cos(a) * h, z + Math.sin(a) * d * side]; });
    b.use({ color: 0xffffff, glow: -0.7 });
    for (const k of [0, 1, 2]) b.at(side * (0.118 + k * 0.011), 0.0195 + k * 0.0028, -0.0635 + k * 0.0014, () => b.box(0.0045, 0.0045, 0.0004));
  }
  if (truck) b.use(CHROME).bar([0.05, 0, -0.08], [0.17, 0.05, -0.05], 0.004, 8);
}

/** A steering wheel: its parts hang on the wheel's bone, in the wheel's own space; the column stands still at `mount`. */
export function buildWheel(b: CabinBuilder, rim: Rim, design: CabinDesign, mount: { x: number; y: number; z: number; tilt: number }, truck: boolean, centre?: () => void) {
  b.on(BONE.wheel, () => {
    buildRim(b, rim, design);
    if (centre) centre();
    else simpleCentre(b, rim, design);
  });
  if (design.lever !== 'stick') buildPaddles(b, design);
  b.at(mount.x, mount.y, mount.z, () => buildColumn(b, truck), mount.tilt);
}

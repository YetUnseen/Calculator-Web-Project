import { isBus } from '../data/buses';
import { Builder, type Point2 } from '../render/Builder';
import { clamp, smoothstep } from '../core/math';
import type { CustomStyle } from '../data/styling';
import { curveAt, foldAt, Lines, PART } from './bodyGeometry';

/** What a car's own design gets to add its parts with. Lengths are metres from the front, or from the middle. */
export interface DesignPlace {
  lines: Lines;
  fine: boolean;
  /** Whether the car still has the spoiler it was built with. */
  stock: boolean;
  z(along: number): number;
  top(along: number): number;
  belt(along: number): number;
  half(along: number): number;
  /** Draws on both sides; `side` is 1 on the right and -1 on the left. */
  both(draw: (side: number) => void): void;
  /** A wing across the car, its leading edge at the current place. */
  wing(width: number, chord: number, tilt: number): void;
  /** A blade under the nose that follows its bow, at a height, standing out this far. */
  splitter(y: number, out: number): void;
}
/** Distance of a car's side from its middle; the same sum as in `buildShell`, without its arches. */
export function skinAt(lines: Lines, along: number, y: number) {
  const { body } = lines;
  const { design, waist } = body.shape;
  const t = along / (body.z1 - body.z0), floor = lines.floor(t), belt = lines.belt(t);
  const u = clamp((y - floor) / (belt - floor), 0, 1);
  const sill = Math.pow(1 - Math.min(1, u / 0.2), 2) * (design?.tuck ?? 0.066), shoulder = Math.pow(Math.max(0, (u - 0.72) / 0.28), 2) * (design?.shoulder ?? 0.03);
  const between = smoothstep(0.24, 0.4, t) * (1 - smoothstep(0.66, 0.78, t));
  return lines.half(t) * (1 - sill - shoulder) - waist * between * Math.exp(-(((u - 0.42) / 0.24) ** 2)) + (design ? foldAt(design, along, y) : 0);
}

export const FINISH = {
  paint: { color: 0xffffff, rough: 0.4, grain: PART.paint }, plastic: { color: 0x141618, rough: 0.62 }, gloss: { color: 0x0a0b0d, rough: 0.12 },
  carbon: { color: 0x121416, rough: 0.5 }, chrome: { color: 0xc9ced2, rough: 0.16, metal: 1 }, metal: { color: 0x8a9196, rough: 0.3, metal: 0.9 },
  mirror: { color: 0xaab7c4, rough: 0.04, metal: 1 }, dark: { color: 0x050505, rough: 1 }, tail: { color: 0xc01010, rough: 0.2, grain: PART.tail }
} as const;

const PLASTIC = { color: 0x141618, rough: 0.62 };
const GLOSS = { color: 0x0a0b0d, rough: 0.12 };
const CARBON = { color: 0x121416, rough: 0.5 };
const CHROME = { color: 0xc9ced2, rough: 0.16, metal: 1 };
const FRAME = { color: 0x1c1f22, rough: 0.7, metal: 0.4 };
const PAINT = { color: 0xffffff, rough: 0.4, grain: PART.paint };

/** A wing's cross-section, a metre deep, from the leading edge over the top and back. */
const AEROFOIL: Point2[] = [[0, 0], [0.06, 0.055], [0.25, 0.085], [0.6, 0.06], [1, 0], [0.6, 0.012], [0.25, 0.005], [0, 0]];

function wing(b: Builder, width: number, chord: number, tilt: number) {
  // The outline is spelled as [towards the rear, up]; the wing runs from left to right
  b.at(0, 0, 0, () => {
    const ends = [-width / 2, -width / 4, 0, width / 4, width / 2];
    b.sweep(AEROFOIL, ends.length, (i, x, y) => [ends[ends.length - 1 - i], y * chord, x * chord]);
  }, -tilt);
}

/** The blade under a nose. */
function splitter(b: Builder, lines: Lines, y: number, out: number) {
  const { body } = lines;
  const { bow, nose } = body.shape.design!;
  const steps = 16, wide = lines.half(0.09) - 0.035;
  const tuck = nose.reduce((best, [up, back]) => (up < 0.3 ? Math.max(best, back) : best), 0);
  const at = (i: number) => {
    const u = (i / steps) * 2 - 1;
    // The corners run back along the bumper
    return [u * wide, body.z0 + tuck * 0.6 + bow[0] * u * u + 0.2 * Math.abs(u) ** 7 - out * (1 - Math.abs(u) ** 9)];
  };
  b.use({ color: 0x0f1113, rough: 0.55 });
  for (let i = 0; i < steps; i++) {
    const [x0, z0] = at(i), [x1, z1] = at(i + 1), back = body.z0 + 0.55, low = y - 0.014;
    b.face([x0, y, z0], [x0, y, back], [x1, y, back], [x1, y, z1]);
    b.face([x0, low, z0], [x1, low, z1], [x1, low, back], [x0, low, back]);
    b.face([x0, low, z0], [x0, y, z0], [x1, y, z1], [x1, low, z1]);
  }
}

/** Parts chosen in the garage. */
export type Looks = Partial<Pick<CustomStyle, 'spoiler' | 'mirrors' | 'plate' | 'plateText'>>;

/** Doors, joint and roof of a city bus. */
function buildCityBus(b: Builder, lines: Lines) {
  const { body } = lines, { height: H, width, length } = body, tall = H > 3.8, long = length > 15, electric = body.id === 'red_bus';
  // Doors are on the right only: two glass leaves each
  for (const t of long ? [0.033, 0.325, 0.7, 0.93] : tall ? [0.05, 0.45] : [0.052, 0.47, 0.88]) {
    const x = width / 2, z = lines.z(t), wide = t < 0.1 ? 0.86 : 1.24;
    b.use({ color: 0x141618, rough: 0.5 }).at(x - 0.02, 1.36, z, () => b.box(0.06, 2.12, wide + 0.1, 0.015));
    for (const leaf of [-1, 1]) {
      b.use({ color: 0x0b1013, rough: 0.05, metal: 0.3 }).at(x + 0.008, 1.42, z + (leaf * wide) / 4, () => b.box(0.02, 1.86, wide / 2 - 0.07, 0.008));
      b.use({ color: 0xd9a514, rough: 0.4 }).at(x + 0.024, 1.3, z + leaf * 0.07, () => b.box(0.02, 0.7, 0.025, 0.008));
    }
  }
  if (long) {
    // The folds of the joint stand out a little from the body
    const from = lines.z(0.54), folds = 11, step = (lines.z(0.612) - from) / folds;
    for (let i = 0; i < folds; i++) {
      const out = i % 2 ? 0.03 : 0.1;
      b.use({ color: i % 2 ? 0x101214 : 0x2b2f33, rough: 0.9 }).at(0, H / 2 + 0.2, from + (i + 0.5) * step, () => b.box(width + out, H - 0.42 + out, step * 1.02, 0.02));
    }
  }
  const white = { color: 0xdfe3e6, rough: 0.5 };
  if (electric) {
    // Batteries under a cover as long as the roof
    b.use({ color: 0x9c1118, rough: 0.4 }).at(0, H + 0.09, -0.9, () => b.box(1.95, 0.28, 7.4, 0.09));
    b.use(white).at(0, H + 0.07, 4.2, () => b.box(1.6, 0.2, 1.9, 0.06));
  } else if (!tall) for (const z of long ? [-6, -2.2, 4.6] : [-2.4, 2.2]) b.use(white).at(0, H + 0.06, z, () => b.box(1.6, 0.18, 2.3, 0.06));
}

/** Everything on the outside that is not the shell: mirrors, wings, pipes, lights, trailers. */
export function buildParts(b: Builder, lines: Lines, { spoiler, mirrors }: Looks = {}, fine = true, modelled = false) {
  if (modelled) {
    if (spoiler && spoiler !== 'stock') addSpoiler(b, lines, spoiler);
    return;
  }
  const { body } = lines;
  const { shape, z0, z1 } = body;
  const car = z1 - z0 < 7;
  const sides = fine ? 16 : 10;

  const { design } = shape;
  if (design) buildMirrors(b, lines, mirrors);
  // Door mirrors
  else if (shape.livery !== 'coach' && shape.livery !== 'cityBus' && shape.livery !== 'freight') {
    const t = shape.windows[0][0] + (car ? 0.018 : 0.012);
    const y = lines.belt(t) + (car ? 0.075 : 0.2), z = lines.z(t), x = lines.half(t);
    const s = car ? 1 : 1.7;
    for (const side of [1, -1]) {
      b.use(PLASTIC).at(side * (x + 0.01), y - 0.047 * s, z - 0.012, () => b.box(0.11 * s, 0.022, 0.042, 0.009), 0, 0, side * 0.24);
      b.at(side * (x + 0.115 * s), y + 0.01, z, () => {
        b.use(shape.sport && !fine ? GLOSS : PAINT).box(0.2 * s, 0.125 * s, 0.1, 0.038);
        b.use({ color: 0xaab7c4, rough: 0.04, metal: 1 }).at(0, 0.004, 0.0505, () => b.box(0.165 * s, 0.095 * s, 0.004));
        b.use({ color: 0xff9a2a, rough: 0.3, grain: side > 0 ? PART.right : PART.left }).at(side * 0.04, -0.012, -0.0505, () => b.box(0.11 * s, 0.014, 0.006));
      }, 0, -side * 0.16);
    }
  }

  if (car) {
    if (design) {
      buildPipes(b, lines, sides);
      if (fine) buildHandles(b, lines);
    }
    // Exhaust pipes
    const y = lines.floor(1) + 0.045;
    const places = design ? [] : shape.exhausts === 1 ? [[-0.58]] : shape.exhausts === 2 ? [[-0.56], [0.56]] : shape.exhausts === 4 ? [[-0.6, -0.47], [0.47, 0.6]] : [];
    for (const x of places.flat()) {
      b.at(x * (body.width / 2) * 1.05, y, z1 - 0.065 - shape.bow * 0.7 * x * x, () => {
        const r = shape.exhausts === 4 ? 0.043 : 0.05;
        b.use(CHROME).lathe([[r * 0.8, -0.1], [r, 0], [r, 0.1], [r * 0.86, 0.105], [r * 0.84, 0]], sides);
        b.use({ color: 0x050505, rough: 1 }).at(0, 0.02, 0, () => b.lathe([[r * 0.85, 0], [0, 0.001]], sides, true));
      }, Math.PI / 2);
    }
    // The floor, so that light does not come through between the wheels
    b.use({ color: 0x0c0d0e, rough: 0.95 }).at(0, body.clearance + 0.05, (body.axles[0].z + body.axles[1].z) / 2, () => b.box(body.width * 0.7, 0.05, body.axles[1].z - body.axles[0].z + 0.9));
    // A blade under the nose and along the sills of fast cars
    if (shape.sport && !design) {
      for (const side of [1, -1]) {
        b.use(CARBON).at(side * (lines.half(0.5) - 0.03), body.clearance + 0.02, (body.axles[0].z + body.axles[1].z) / 2, () =>
          b.box(0.1, 0.03, body.axles[1].z - body.axles[0].z - lines.arch * 2 - 0.04, 0.01));
      }
    }
    if (shape.livery === 'police') {
      const [, brow, crown] = shape.cabin;
      const z = lines.z((brow + crown) / 2 - 0.02), top = lines.top((brow + crown) / 2 - 0.02);
      b.at(0, top + 0.07, z, () => {
        b.use(GLOSS).box(1.16, 0.05, 0.27, 0.02);
        for (const side of [1, -1]) {
          for (const k of [0, 1, 2]) {
            b.use({ color: side < 0 ? 0xe01818 : 0x1840e8, rough: 0.12, grain: side < 0 ? PART.beaconRed : PART.beaconBlue })
              .at(side * (0.12 + k * 0.185), 0.055, 0, () => b.box(0.17, 0.075, 0.25, 0.025));
          }
          b.use(GLOSS).at(side * 0.42, -0.05, 0, () => b.box(0.06, 0.06, 0.2));
        }
        b.use({ color: 0xdde4ea, rough: 0.12 }).at(0, 0.055, 0, () => b.box(0.05, 0.07, 0.24, 0.015));
      });
      // Push bar
      b.use({ color: 0x15171a, rough: 0.45, metal: 0.5 });
      for (const x of [-0.34, 0.34]) b.at(x, body.height * 0.36, z0 - 0.055, () => b.box(0.05, 0.42, 0.07, 0.015));
      for (const y2 of [0.24, 0.47]) b.bar([-0.42, body.height * y2, z0 - 0.1], [0.42, body.height * y2, z0 - 0.1], 0.026, 8);
    }
    if (shape.livery === 'taxi') {
      const t = (shape.cabin[1] + shape.cabin[2]) / 2 - 0.05;
      b.at(0, lines.top(t) + 0.075, lines.z(t), () => {
        b.use(PLASTIC).at(0, -0.055, 0, () => b.box(0.5, 0.04, 0.18, 0.01));
        b.use({ color: 0xffe9b0, rough: 0.35, grain: PART.sign }).box(0.62, 0.15, 0.16, 0.03);
        b.use({ color: 0x17181a, rough: 0.5 });
        for (const side of [1, -1]) {
          [0, 1, 2, 3].forEach((k) => letter(b, 'TAXI'[k], (-0.2 + k * 0.133) * side, 0, 0.0815 * side, side));
        }
      });
    }
    if (!shape.sport && !shape.livery && (body.id === 'wagon' || body.id === 'suv')) {
      const [, brow, crown] = shape.cabin;
      for (const side of [1, -1]) {
        const at = (t: number, up: number) => [side * (lines.roofHalf(t) - 0.09), lines.top(t) - 0.035 + up, lines.z(t)];
        b.use(CHROME).bar(at(brow + 0.03, 0.03), at((brow + crown) / 2, 0.05), 0.014, 6).bar(at((brow + crown) / 2, 0.05), at(crown - 0.02, 0.03), 0.014, 6);
      }
    }
    // Aerial
    if (design ? design.aerial : !shape.bed && body.id !== 'taxi' && !shape.midEngine && shape.cabin[2] < 1) {
      const t = shape.cabin[2] - 0.03;
      b.use(GLOSS).at(0, lines.top(t) - 0.005, lines.z(t), () => {
        const fin: Point2[] = [[-0.09, 0], [0.07, 0], [0.075, 0.055], [0.05, 0.058]];
        b.plate(fin, 0.03);
      }, 0, -Math.PI / 2);
    }
    if (design) {
      const stock = !spoiler || spoiler === 'stock';
      const m = z1 - z0;
      design.parts?.(b, {
        lines, fine, stock, z: (at) => z0 + at, top: (at) => lines.top(at / m), belt: (at) => lines.belt(at / m), half: (at) => lines.half(at / m),
        both: (draw) => [1, -1].forEach(draw), wing: (width, chord, tilt) => wing(b, width, chord, tilt), splitter: (y, out) => splitter(b, lines, y, out)
      });
      if (!stock) addSpoiler(b, lines, spoiler);
    } else addSpoiler(b, lines, spoiler);
  } else if (body.id === 'van') {
    b.use({ color: 0xff5a18, rough: 0.3, grain: PART.tail });
  } else if (isBus(body.id)) {
    for (const side of [1, -1]) {
      b.use(PLASTIC).bar([side * 1.05, 2.95, z0 + 0.35], [side * 1.32, 2.8, z0 - 0.22], 0.028, 6);
      b.use(PLASTIC).at(side * 1.34, 2.5, z0 - 0.22, () => b.box(0.24, 0.5, 0.11, 0.04));
      b.use({ color: 0xaab7c4, rough: 0.04, metal: 1 }).at(side * 1.34, 2.5, z0 - 0.162, () => b.box(0.19, 0.43, 0.004));
    }
    if (body.id !== 'bus') buildCityBus(b, lines);
    else for (const z of [-2.4, 2.2]) b.use({ color: 0xdfe3e6, rough: 0.5 }).at(0, body.height + 0.06, z, () => b.box(1.6, 0.18, 2.3, 0.06));
  }
  if (!car && !isBus(body.id)) {
    for (const side of [1, -1]) {
      b.use({ color: 0xffa030, rough: 0.4, glow: -2.5 });
      for (let z = z0 + 2.6; z < body.length / 2 - 0.3; z += 2.4) b.at(side * (body.width / 2 - 0.01), 0.95, z, () => b.box(0.02, 0.045, 0.1));
    }
  }
  if (body.id === 'semi' || body.id === 'big_rig') buildTruck(b, lines, sides);
}

/** The door mirrors of a design. The cockpit puts live pictures over their glass. */
export function mirrorPlace(lines: Lines) {
  const { body } = lines;
  const { design, windows } = body.shape;
  const { at, up = 0.075, size = 1 } = design?.mirror ?? {};
  const t = at === undefined ? windows[0][0] + 0.02 : at / (body.z1 - body.z0);
  return { t, x: lines.half(t), y: lines.belt(t) + up, z: lines.z(t), size };
}

function buildMirrors(b: Builder, lines: Lines, chosen = 'stock') {
  const { x, y, z, size: s } = mirrorPlace(lines);
  const { color: own = 'paint', stalk } = lines.body.shape.design!.mirror ?? {};
  const color = chosen === 'stock' ? own : chosen;
  for (const side of [1, -1]) {
    if (stalk) b.use(PLASTIC).bar([side * (x - 0.03), y - 0.075, z + 0.01], [side * (x + 0.07 * s), y - 0.03, z - 0.02], 0.013, 8);
    else b.use(PLASTIC).at(side * (x + 0.01), y - 0.05 * s, z - 0.012, () => b.box(0.12 * s, 0.024, 0.05, 0.01), 0, 0, side * 0.26);
    b.at(side * (x + 0.115 * s), y + 0.01, z, () => {
      // A shell that is rounder in front than behind
      const w = 0.105 * s, h = 0.066 * s;
      const rows = 7, sides = 20;
      const point = (i: number, k: number) => {
        const u = i / rows, a = (k / sides) * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, 1 - (1 - u) ** 2.4));
        const c = Math.cos(a), q = Math.sin(a);
        const px = Math.sign(c) * Math.abs(c) ** 0.7 * w * r, py = Math.sign(q) * Math.abs(q) ** 0.7 * h * r;
        return [px, py, 0.05 - (1 - u) * 0.13];
      };
      b.use(color === 'paint' ? PAINT : color === 'carbon' ? CARBON : GLOSS);
      const start = b.vertexCount;
      for (let i = 0; i <= rows; i++) {
        for (let k = 0; k <= sides; k++) {
          const p = point(i, k), n = [p[0] / (w * w), p[1] / (h * h), -(1 - i / rows) * 16];
          b.vertex(p[0], p[1], p[2], n[0], n[1], n[2] - 0.001);
          if (i && k) {
            const v = start + i * (sides + 1) + k;
            b.triangle(v, v - 1, v - sides - 2);
            b.triangle(v, v - sides - 2, v - sides - 1);
          }
        }
      }
      b.use(PLASTIC).at(0, 0, 0.045, () => b.box(0.19 * s, 0.112 * s, 0.01, 0.004));
      b.use({ color: 0xaab7c4, rough: 0.04, metal: 1 }).at(0, 0.0, 0.0505, () => b.box(0.17 * s, 0.096 * s, 0.004));
      b.use({ color: 0xff9a2a, rough: 0.3, grain: side > 0 ? PART.right : PART.left }).at(side * 0.055 * s, -0.012, -0.045, () => b.box(0.075 * s, 0.01, 0.03, 0.003), 0, -side * 0.42);
    }, 0, -side * 0.16);
  }
}

/** Grips that stand off the doors, over the hollows painted for them. */
function buildHandles(b: Builder, lines: Lines) {
  const { body } = lines;
  for (const [z, y, kind = 'body'] of body.shape.design!.handles ?? []) {
    if (kind === 'flush') continue;
    const at = z + 0.085, x = skinAt(lines, at, y);
    for (const side of [1, -1]) {
      b.use(kind === 'body' ? PAINT : kind === 'chrome' ? CHROME : PLASTIC);
      b.at(side * (x + 0.026), y + 0.009, body.z0 + at, () => b.box(0.014, 0.026, 0.185, 0.0065), -0.03);
      for (const end of [-0.08, 0.08]) b.at(side * (x + 0.01), y + 0.009, body.z0 + at + end, () => b.box(0.04, 0.018, 0.024, 0.006));
    }
  }
}

function buildPipes(b: Builder, lines: Lines, sides: number) {
  const { body } = lines;
  const design = body.shape.design!;
  for (const { x, y, r, shape = 'round', dark, in: inside = 0.05, side: only } of design.exhaust) {
    for (const side of only ? [only] : x === 0 ? [1] : [1, -1]) {
      const across = x / (body.width / 2);
      const back = design.bow[1] * across * across + curveAt(design.tail, y) * 0.8 + 0.01 + inside;
      b.at(side * x, y, body.z1 - back, () => {
        const finish = dark ? { color: 0x17191c, rough: 0.3, metal: 0.8 } : CHROME;
        if (shape === 'square') {
          const w = r * 1.7, h = r;
          b.use(finish);
          for (const k of [1, -1]) b.at(0, k * h, 0, () => b.box(w * 2, 0.008, 0.16, 0.003)).at(k * w, 0, 0, () => b.box(0.008, h * 2, 0.16, 0.003));
          b.use(FINISH.dark).at(0, 0, 0.02, () => b.box(w * 1.95, h * 1.95, 0.01));
        } else {
          b.at(0, 0, 0, () => {
            b.use(finish).lathe([[r * 0.8, -0.12], [r, -0.02], [r, 0.085], [r * 0.97, 0.095], [r * 0.88, 0.092], [r * 0.85, -0.02]], sides);
            b.use(FINISH.dark).lathe([[r * 0.86, 0.02], [0, 0.021]], sides, true);
          }, Math.PI / 2, 0, 0, shape === 'oval' ? 1.45 : 1, 1, 1);
        }
      });
    }
  }
}

function letter(b: Builder, c: string, x: number, y: number, z: number, side: number) {
  const w = 0.036, h = 0.04, t = 0.016;
  const strokes: Record<string, number[][]> = {
    T: [[-w, h, w, h], [0, h, 0, -h]],
    A: [[-w, -h, 0, h], [0, h, w, -h], [-w * 0.55, -h * 0.2, w * 0.55, -h * 0.2]],
    X: [[-w, -h, w, h], [-w, h, w, -h]],
    I: [[0, h, 0, -h]]
  };
  for (const [x0, y0, x1, y1] of strokes[c]) {
    const length = Math.hypot(x1 - x0, y1 - y0);
    b.at(x + ((x0 + x1) / 2) * side, y + (y0 + y1) / 2, z, () => b.box(length + t * 0.6, t, 0.004), 0, 0, Math.atan2(y1 - y0, (x1 - x0) * side));
  }
}

/** Tail furniture, whether the factory fitted it or the player did. */
function addSpoiler(b: Builder, lines: Lines, chosen: string | undefined) {
  const { body } = lines;
  const { shape } = body;
  const kind = chosen && chosen !== 'stock' ? chosen : shape.spoiler;
  if (!kind || shape.bed && kind !== 'gt') return;
  const [, , crown, deck] = shape.cabin;
  const hatch = deck > 0.93;
  const t = hatch ? crown + 0.008 : 0.972;
  const y = lines.top(t), z = lines.z(t);
  const width = (hatch ? lines.roofHalf(crown) * 1.9 : lines.half(0.96) * 1.68);
  const factory = !chosen || chosen === 'stock';
  switch (kind) {
    case 'lip':
      b.use(factory ? PAINT : CARBON).at(0, y - 0.005, z - 0.09, () => wing(b, width, 0.15, 0.26));
      break;
    case 'duck':
      b.use(PAINT).at(0, y - 0.03, z - 0.2, () => wing(b, width, 0.27, 0.3));
      break;
    case 'street':
    case 'wing': {
      const up = hatch ? 0.05 : 0.17;
      b.use(factory ? PAINT : CARBON).at(0, y + up, z - 0.17, () => wing(b, width * 0.98, 0.27, 0.13));
      for (const side of [1, -1]) {
        b.use(factory ? PAINT : CARBON).at(side * width * 0.36, y + up / 2 - 0.02, z - 0.06, () => b.box(0.035, up + 0.06, 0.15, 0.012));
        b.at(side * width * 0.49, y + up + 0.012, z - 0.04, () => b.box(0.018, 0.1, 0.27, 0.006));
      }
      break;
    }
    case 'swan': {
      // Held from above, so that the air below stays clean
      const up = shape.bed ? 0.45 : 0.36, zw = hatch ? z + 0.04 : z - 0.1, wide = body.width * 0.88;
      b.use(CARBON).at(0, y + up, zw, () => wing(b, wide, 0.3, 0.14));
      for (const side of [1, -1]) {
        b.at((side * wide) / 2, y + up - 0.01, zw + 0.15, () => b.box(0.012, 0.17, 0.36, 0.005));
        const neck: Point2[] = [[-0.17, -0.02], [-0.07, -0.02], [-0.02, up * 0.6], [0.05, up + 0.055], [0.2, up + 0.075], [0.2, up + 0.1], [0.02, up + 0.1], [-0.06, up * 0.66]];
        b.use(GLOSS).at(side * 0.4, y - 0.01, zw + 0.02, () => b.plate(neck, 0.014), 0, -Math.PI / 2).use(CARBON);
      }
      break;
    }
    case 'gt': {
      const up = shape.bed ? 0.42 : 0.31;
      const zw = hatch ? z + 0.02 : z - 0.12;
      b.use(CARBON).at(0, y + up, zw, () => wing(b, body.width * 0.93, 0.31, 0.16));
      b.at(0, y + up + 0.055, zw + 0.25, () => wing(b, body.width * 0.93, 0.12, 0.5));
      for (const side of [1, -1]) {
        b.use(CARBON).at(side * body.width * 0.465, y + up + 0.02, zw + 0.16, () => b.box(0.014, 0.2, 0.42, 0.005));
        const neck: Point2[] = [[-0.16, -0.02], [0.06, -0.02], [0.1, up + 0.06], [0.03, up + 0.085], [-0.02, up]];
        b.use(GLOSS).at(side * 0.36, y - 0.01, zw + 0.02, () => b.plate(neck, 0.014), 0, -Math.PI / 2);
      }
      break;
    }
  }
}

function buildTruck(b: Builder, lines: Lines, sides: number) {
  const { body } = lines;
  const { z1, width } = body;
  const end = body.length / 2;
  const american = body.id === 'big_rig';
  const drive = body.axles.filter(({ z, twin }) => twin && z < 0);
  const lastDrive = drive[drive.length - 1].z;
  const deckY = american ? 1.18 : 1.08;

  // The tractor's chassis
  b.use(FRAME);
  for (const side of [1, -1]) b.at(side * 0.42, 0.82, (body.z0 + 1 + lastDrive + 0.7) / 2, () => b.box(0.1, 0.26, lastDrive + 0.7 - body.z0 - 1));
  for (const { z } of drive) b.at(0, body.wheelRadius, z, () => b.box(width - 0.7, 0.16, 0.16, 0.03));
  b.at(0, deckY - 0.08, drive[0].z + (american ? 0.5 : 0), () => b.lathe([[0.55, -0.06], [0.55, 0], [0, 0.01]], 18, true));
  for (const side of [1, -1]) {
    // Fuel tanks, or side boxes
    const tankZ = american ? body.z0 + 4.35 : z1 + 0.35;
    const long = american ? 1.7 : 1.1;
    b.use(american ? CHROME : { color: 0x9aa1a6, rough: 0.35, metal: 0.8 }).at(side * (width / 2 - 0.36), 0.68, tankZ - long / 2, () =>
      b.lathe([[0, 0], [0.31, 0.02], [0.33, 0.06], [0.33, long - 0.06], [0.31, long - 0.02], [0, long]], sides + 6), Math.PI / 2);
    b.use(PLASTIC);
    for (const { z } of drive) {
      const r = body.wheelRadius + 0.07;
      const guard: Point2[] = Array.from({ length: 9 }, (_, i) => {
        const a = Math.PI * (0.12 + (0.76 * i) / 8);
        return [Math.cos(a) * r, Math.sin(a) * r];
      });
      const xs = [width / 2 - 0.68, width / 2 - 0.02];
      b.sweep(guard, 2, (i, x, y) => [side * (side > 0 ? xs[1 - i] : xs[i]), body.wheelRadius + y, z + x]);
    }
  }
  if (american) {
    for (const side of [1, -1]) {
      // Stacks, cabin lights and horns
      b.use(CHROME).at(side * (width / 2 - 0.16), 1.1, z1 + 0.16, () => b.lathe([[0.09, 0], [0.09, 1.7], [0.075, 1.75], [0.075, 3.05], [0.085, 3.1], [0.07, 3.1]], sides));
      b.use(CHROME).at(side * 0.52, 3.03, body.z0 + 3.3, () => b.lathe([[0.03, 0], [0.035, 0.45], [0.09, 0.6]], sides), -Math.PI / 2);
      // Air cleaners stand in front of the doors
      b.use(CHROME).at(side * 0.99, 1.28, body.z0 + 2.56, () =>
        b.lathe([[0, 0], [0.09, 0.02], [0.17, 0.1], [0.19, 0.12], [0.19, 0.3], [0.196, 0.31], [0.196, 0.34], [0.19, 0.35], [0.19, 0.78], [0.17, 0.82], [0.12, 0.86], [0.12, 0.95], [0.15, 0.97], [0.15, 1.05], [0, 1.09]], sides + 8));
      // Pairs of square headlamps on arms beside the bonnet
      b.use(CHROME).at(side * 0.92, 1.36, body.z0 + 0.36, () => b.box(0.46, 0.24, 0.26, 0.05)).bar([side * 0.55, 1.2, body.z0 + 0.42], [side * 0.92, 1.28, body.z0 + 0.38], 0.03, 8);
      for (const x of [0.815, 1.025]) {
        b.use(GLOSS).at(side * x, 1.36, body.z0 + 0.228, () => b.box(0.19, 0.17, 0.02, 0.01));
        b.use({ color: 0xe8eef2, rough: 0.08, grain: PART.head }).at(side * x, 1.36, body.z0 + 0.216, () => b.box(0.165, 0.145, 0.014, 0.008));
      }
      b.use({ color: 0xff9a2a, rough: 0.2, grain: side > 0 ? PART.right : PART.left }).at(side * 0.92, 1.525, body.z0 + 0.36, () => b.box(0.12, 0.08, 0.12, 0.03));
      // Mudguards of the front wheels
      b.use(PAINT);
      const r = body.wheelRadius + 0.1;
      // They sweep back to the steps of the cab
      const guard: Point2[] = [[r * 1.95, 0.0], [r * 1.72, 0.1], [r * 1.48, 0.26]];
      for (let i = 2; i <= 14; i++) {
        const a = Math.PI * (0.06 + (0.98 * i) / 14);
        guard.push([Math.cos(a) * r * 1.12, Math.sin(a) * r]);
      }
      // Out along the top, and back along the underside
      guard.push(...guard.slice().reverse().map(([x, y]): Point2 => [x * 0.965, y * 0.955 - 0.012]), guard[0]);
      const xs = [0.6, width / 2 - 0.01];
      b.sweep(guard, 2, (i, x, y) => [side * (side > 0 ? xs[1 - i] : xs[i]), body.wheelRadius + y, body.axles[0].z + x]);
    }
    b.use(CHROME).at(0, 0.62, body.z0 - 0.06, () => b.box(width - 0.06, 0.46, 0.2, 0.06));
  } else {
    for (const side of [1, -1]) {
      b.use(PLASTIC).at(side * (width / 2 + 0.13), 2.2, body.z0 + 0.2, () => b.box(0.22, 0.72, 0.13, 0.04));
      b.use({ color: 0xaab7c4, rough: 0.04, metal: 1 }).at(side * (width / 2 + 0.13), 2.2, body.z0 + 0.268, () => b.box(0.18, 0.62, 0.004));
      b.use(PAINT).at(side * (width / 2 - 0.05), body.height * 0.66, z1 + 0.12, () => b.box(0.06, 2.3, 0.4, 0.02));
    }
  }

  // The trailer
  const from = z1 + (american ? 0.55 : 0.45), to = end - 0.06;
  const top = ARCH_TOP[body.id], long = to - from, mid = (from + to) / 2;
  const w = width - 0.06;
  b.use({ color: 0xe9ecee, rough: 0.42 }).at(0, (deckY + top) / 2, mid, () => b.box(w, top - deckY, long, 0.04));
  for (const side of [1, -1]) {
    b.use({ color: 0xdfe4e7, rough: 0.5 });
    for (let z = from + 0.6; z < to - 0.3; z += 0.62) b.at((side * w) / 2, (deckY + top) / 2, z, () => b.box(0.014, top - deckY - 0.24, 0.05, 0.006));
    b.use({ color: 0xa8aeb3, rough: 0.35, metal: 0.8 });
    b.at((side * w) / 2, deckY + 0.05, mid, () => b.box(0.035, 0.13, long));
    b.at((side * w) / 2, top - 0.05, mid, () => b.box(0.035, 0.1, long));
    // Company colours along the side
    b.use({ color: american ? 0x1c3d8f : 0x0d6b57, rough: 0.4 }).at((side * (w + 0.012)) / 2, deckY + 0.62, mid, () => b.box(0.012, 0.32, long - 0.14));
    b.use({ color: 0xf0b434, rough: 0.4 }).at((side * (w + 0.012)) / 2, deckY + 0.4, mid, () => b.box(0.012, 0.07, long - 0.14));
    // Rails that keep cars from sliding under
    b.use({ color: 0xaab0b5, rough: 0.4, metal: 0.7 }).at(side * (w / 2 - 0.06), 0.72, (lastDrive + body.axles[drive.length + 1].z) / 2, () => {
      const length = body.axles[drive.length + 1].z - lastDrive - 1.7;
      b.box(0.03, 0.1, length);
      b.at(0, 0.24, 0, () => b.box(0.03, 0.1, length));
    });
    b.use(FRAME).at(side * 0.45, deckY - 0.14, mid, () => b.box(0.09, 0.26, long));
  }
  // Its doors, bumper and lamps
  b.at(0, 0, to, () => {
    b.use({ color: 0xdde1e4, rough: 0.45 }).at(0, (deckY + top) / 2, 0.012, () => b.box(w - 0.1, top - deckY - 0.1, 0.02));
    b.use({ color: 0x33383c, rough: 0.6 }).at(0, (deckY + top) / 2, 0.02, () => b.box(0.018, top - deckY - 0.1, 0.02));
    b.use({ color: 0xb9bfc4, rough: 0.35, metal: 0.8 });
    for (const x of [-0.72, -0.28, 0.28, 0.72]) b.bar([x, deckY + 0.05, 0.045], [x, top - 0.08, 0.045], 0.018, 6);
    b.use(FRAME).at(0, 0.68, -0.08, () => b.box(w, 0.14, 0.1, 0.02));
    for (const side of [1, -1]) {
      b.at(side * (w / 2 - 0.26), 0.9, 0.0, () => {
        b.use(GLOSS).box(0.46, 0.18, 0.06, 0.02);
        b.use({ color: 0xc01010, rough: 0.2, grain: PART.tail }).at(side * -0.1, 0, 0.032, () => b.box(0.22, 0.13, 0.01, 0.004));
        b.use({ color: 0xff9a2a, rough: 0.2, grain: side > 0 ? PART.right : PART.left }).at(side * 0.12, 0, 0.032, () => b.box(0.18, 0.13, 0.01, 0.004));
      });
      b.use({ color: 0xc01010, rough: 0.2, grain: PART.tail }).at(side * (w / 2 - 0.12), top - 0.07, 0.03, () => b.box(0.12, 0.04, 0.02));
      // Red and white strips
      for (let k = 0; k < 5; k++) b.use({ color: k % 2 ? 0xf2f2f2 : 0xd01a1a, rough: 0.4, glow: -0.25 }).at(side * (0.12 + k * 0.2), 0.68, -0.025, () => b.box(0.19, 0.06, 0.006));
      b.use({ color: 0x101214, rough: 0.9 }).at(side * (w / 2 - 0.36), 0.42, body.axles[body.axles.length - 1].z - to + body.wheelRadius + 0.2, () => b.box(0.6, 0.6, 0.02));
    }
  });
  for (const { z } of body.axles.slice(drive.length + 1)) b.use(FRAME).at(0, body.wheelRadius, z, () => b.box(width - 0.7, 0.14, 0.14, 0.03));
}

const ARCH_TOP: Record<string, number> = { semi: 3.42, big_rig: 3.82 };

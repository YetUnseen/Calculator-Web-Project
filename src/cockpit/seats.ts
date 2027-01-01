import { Builder, type Finish } from '../render/Builder';
import { STUFF } from './cabinMaterial';
import type { CabinDesign } from './cabins';
import { sheet, tube, type P3 } from './sheet';

const power = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

/**
 * A cushion that narrows and bends: a pile of rounded rectangles. `at(u)` gives, from one end to
 * the other, half the width, half the thickness, the middle, and how much the front is hollowed.
 */
function cushion(b: Builder, rows: number, at: (u: number) => { w: number; d: number; y: number; z: number; hollow: number; lean: number }, x: number) {
  const sides = 28;
  sheet(b, rows + 1, sides + 1, (i, j) => {
    const u = i / rows;
    const { w, d, y, z, hollow, lean } = at(u);
    // Closed and rounded at both ends
    const end = Math.min(1, u * 9, (1 - u) * 9), close = Math.sqrt(1 - (1 - end) ** 2);
    const a = (j / sides) * Math.PI * 2;
    const px = power(Math.cos(a), 0.55) * w * (0.75 + 0.25 * close) * (end ? 1 : 0), deep = power(Math.sin(a), 0.7) * d * close;
    const cup = deep < 0 ? hollow * (1 - Math.min(1, Math.abs(px / (w * 0.72))) ** 4) * close : 0;
    return [x + px, y - (deep + cup) * Math.sin(lean), z + (deep + cup) * Math.cos(lean)];
  });
}

/** A front seat; its cushion's back edge is at `z`, `hip` is the height one sits at, `tall` the height of the head. */
export function buildSeat(b: Builder, x: number, z: number, hip: number, tall: number, design: CabinDesign, fine = true) {
  const { seats, leather, insert, belts } = design;
  const bucket = seats === 'bucket', sport = seats !== 'comfort';
  const rows = fine ? 18 : 10;
  const wide = 0.255, bolster = bucket ? 0.075 : sport ? 0.05 : 0.026;
  const main: Finish = { color: leather, rough: 0.68, grain: STUFF.leather };
  const middle: Finish = { color: insert, rough: 0.9, grain: bucket ? STUFF.suede : STUFF.leather };
  const rise = tall - hip;
  b.use(main);
  // The part one sits on, seen from its back edge to the front
  cushion(b, rows, (u) => ({ w: wide * (0.96 + 0.06 * u), d: 0.085, y: hip - 0.075 + 0.05 * u, z: z - 0.02 - 0.5 * u, hollow: bolster * 0.7, lean: Math.PI / 2 }), x);
  // The back, leaning
  const shoulder = bucket ? 0.98 : 0.9;
  const backAt = (u: number) => ({
    w: wide * (0.98 - 0.12 * Math.max(0, u - 0.55) * (bucket ? 0.6 : 1.8) + 0.04 * Math.sin(u * Math.PI)), d: 0.066 - 0.018 * u,
    y: hip - 0.08 + (rise * shoulder) * u, z: z + 0.02 + 0.2 * u * rise * 1.6, hollow: bolster, lean: 0.34
  });
  cushion(b, rows, backAt, x);
  if (bucket) {
    b.use({ color: 0x141619, rough: 0.24, grain: STUFF.carbon });
    cushion(b, rows, (u) => { const p = backAt(u); return { ...p, w: p.w * 1.03, d: 0.045, z: p.z + 0.04, hollow: 0 }; }, x);
    b.use({ color: 0x050505, rough: 0.9 });
    for (const s of [1, -1]) b.at(x + s * 0.07, hip + rise * 0.77, z + 0.02 + 0.3 * 0.77 * rise - 0.022, () => b.box(0.075, 0.035, 0.03, 0.012), 0.34);
  }
  // Pleated middle panels
  b.use(middle);
  const panel = (count: number, from: number, to: number, place: (u: number, across: number, out: number) => P3) => {
    for (let k = 0; k < count; k++) {
      sheet(b, 5, 9, (i, j) => {
        const v = i / 4;
        return place(from + ((to - from) * (k + v * 0.94)) / count, (j / 8) * 2 - 1, Math.sin(v * Math.PI) * 0.009 + 0.004);
      });
    }
  };
  panel(fine ? 6 : 3, 0.18, bucket ? 0.66 : 0.8, (u, s, out) => {
    const p = backAt(u);
    const d = -p.d + p.hollow * (1 - Math.min(1, Math.abs(s) * 0.86) ** 4) - out;
    return [x + s * p.w * 0.6, p.y - d * Math.sin(p.lean), p.z + d * Math.cos(p.lean)];
  });
  panel(fine ? 4 : 2, 0.22, 0.86, (u, s, out) => [x + s * wide * 0.6, hip - 0.075 + 0.05 * u + 0.085 - bolster * 0.7 * (1 - Math.min(1, Math.abs(s) * 0.86) ** 4) + out, z - 0.02 - 0.5 * u]);
  if (!bucket) {
    // A separate headrest on two posts
    const p = backAt(1);
    b.use({ color: 0xb3babf, rough: 0.25, metal: 1 });
    for (const s of [1, -1]) b.bar([x + s * 0.05, p.y - 0.03, p.z], [x + s * 0.05, p.y + 0.07, p.z + 0.02], 0.006, 8);
    b.use(main);
    cushion(b, 10, (u) => ({ w: 0.13 - 0.02 * u, d: 0.048, y: p.y + 0.035 + 0.17 * u, z: p.z + 0.01 + 0.03 * u, hollow: 0.01, lean: 0.2 }), x);
  }
  if (belts !== undefined) {
    b.use({ color: belts, rough: 0.8, grain: STUFF.suede });
    for (const s of [1, -1]) {
      sheet(b, 14, 2, (i, j) => {
        const u = 0.2 + (0.62 * i) / 13, p = backAt(u);
        const d = -p.d + p.hollow - 0.02;
        return [x + s * (0.025 + 0.05 * (u - 0.2)) + (j - 0.5) * 0.045 * s, p.y - d * Math.sin(p.lean), p.z + d * Math.cos(p.lean)];
      });
    }
  }
  // Runners
  b.use({ color: 0x111214, rough: 0.7 }).at(x, hip - 0.19, z - 0.25, () => b.box(0.42, 0.1, 0.46, 0.02));
}

/** A bench for two or three. `half` is half its width. */
export function buildBench(b: Builder, z: number, hip: number, tall: number, half: number, design: CabinDesign) {
  const main: Finish = { color: design.leather, rough: 0.68, grain: STUFF.leather };
  const lean = 0.42;
  b.use(main);
  cushion(b, 10, (u) => ({ w: half, d: 0.08, y: hip - 0.07 + 0.05 * u, z: z - 0.02 - 0.46 * u, hollow: 0, lean: Math.PI / 2 }), 0);
  cushion(b, 14, (u) => ({ w: half * (1 - 0.06 * u), d: 0.075 - 0.015 * u, y: hip - 0.08 + (tall - hip) * 0.86 * u, z: z + 0.03 + 0.38 * u * (tall - hip), hollow: 0, lean }), 0);
  b.use({ color: design.insert, rough: 0.8, grain: STUFF.leather });
  for (const s of [1, -1]) {
    for (let k = 0; k < 4; k++) {
      sheet(b, 5, 7, (i, j) => {
        const v = i / 4, u = 0.2 + (0.62 * (k + v * 0.94)) / 4, a = (j / 6) * 2 - 1;
        const d = -(0.075 - 0.015 * u) - 0.004 - Math.sin(v * Math.PI) * 0.008 + 0.02 * Math.abs(a) ** 6;
        return [s * half * 0.5 + a * half * 0.36, hip - 0.08 + (tall - hip) * 0.86 * u - d * Math.sin(lean), z + 0.03 + 0.38 * u * (tall - hip) + d * Math.cos(lean)];
      });
    }
    b.use(main);
    cushion(b, 8, (u) => ({ w: 0.115, d: 0.042, y: tall - 0.1 + 0.13 * u, z: z + 0.04 + 0.38 * (tall - hip) + 0.03 * u, hollow: 0, lean: 0.2 }), s * half * 0.5);
    b.use({ color: design.insert, rough: 0.8, grain: STUFF.leather });
  }
}

/** Someone at the wheel, for those who look in from outside. */
export function buildDriver(b: Builder, eye: { x: number; y: number; z: number }, hip: number, wheel: { x: number; y: number; z: number; r: number } | null) {
  const { x } = eye, back = eye.z + 0.1;
  const skin: Finish = { color: 0x9c6a4c, rough: 0.6 }, jacket: Finish = { color: 0x10151d, rough: 0.9, grain: STUFF.suede };
  const ball = (px: number, py: number, pz: number, rx: number, ry: number, rz: number) => b.at(px, py, pz, () =>
    b.lathe(Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / 8; return [Math.cos(a), Math.sin(a)] as const; }), 14), 0, 0, 0, rx, ry, rz);
  b.use(skin);
  ball(x, eye.y + 0.01, eye.z + 0.06, 0.076, 0.112, 0.094);
  b.bar([x, eye.y - 0.22, back + 0.02], [x, eye.y - 0.04, eye.z + 0.08], 0.052, 10);
  b.use({ color: 0x0f0b08, rough: 0.9 });
  ball(x, eye.y + 0.05, eye.z + 0.08, 0.083, 0.086, 0.095);
  b.use(jacket);
  sheet(b, 9, 17, (i, j) => {
    const u = i / 8, a = (j / 16) * Math.PI * 2;
    const w = 0.15 + 0.07 * Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.62) - (u > 0.86 ? (u - 0.86) * 1.0 : 0);
    return [x + power(Math.cos(a), 0.8) * w, hip + 0.02 + (eye.y - 0.2 - hip) * u, back + 0.04 * u + power(Math.sin(a), 0.8) * (0.115 - (u > 0.86 ? (u - 0.86) * 0.4 : 0))];
  });
  const top = eye.y - 0.24;
  for (const s of [1, -1]) {
    if (wheel) {
      const hand: P3 = [wheel.x + s * wheel.r * 0.96, wheel.y + 0.02, wheel.z];
      b.use(jacket);
      tube(b, [[x + s * 0.18, top, back + 0.03], [x + s * 0.24, top - 0.13, back - 0.1], [x + s * 0.25, top - 0.2, back - 0.2], [(x + s * 0.25 + hand[0]) / 2, (top - 0.18 + hand[1]) / 2, (back - 0.24 + hand[2]) / 2], [hand[0], hand[1] - 0.02, hand[2] + 0.06]], 0.047, 0.047, 10);
      b.use(skin);
      ball(hand[0], hand[1], hand[2] + 0.015, 0.032, 0.045, 0.04);
    }
    b.use({ color: 0x1b2433, rough: 0.9, grain: STUFF.suede });
    tube(b, [[x + s * 0.09, hip + 0.08, back - 0.06], [x + s * 0.12, hip + 0.1, back - 0.36], [x + s * 0.12, hip - 0.06, back - 0.62]], 0.075, 0.07, 10);
  }
}

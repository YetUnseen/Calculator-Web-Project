import { clamp } from '../core/math';
import type { Finish } from '../render/Builder';
import { BONE, type CabinBuilder } from './CabinBuilder';
import { STUFF } from './cabinMaterial';
import type { CabinDesign } from './cabins';
import type { Spot } from './dash';
import { roundRect, sheet, slab } from './sheet';

const CHROME: Finish = { color: 0xb4bbc0, rough: 0.2, metal: 1 }, LEATHER: Finish = { color: 0x17181a, rough: 0.55, grain: STUFF.leather }, BLACK: Finish = { color: 0x101113, rough: 0.4 };

/** How deep below the console a gear stick turns. */
export const STICK_PIVOT = 0.06;

/** How thick something is that is rounded off from `from` to its end at 1. */
const blunt = (u: number, from: number, power: number) => Math.sqrt(1 - clamp((u - from) / (1 - from), 0, 1) ** power);

/** The gear stick of a manual. Gives how high its knob is over the place it turns around. */
export function buildStick(b: CabinBuilder, { year = 2020 }: CabinDesign, { x, y, z }: Spot, truck: boolean): number {
  const old = year < 1995, tall = truck ? 0.62 : old ? 0.235 : 0.165, foot = truck ? 0.14 : 0.066;
  // The gaiter in folds, and the stick with its knob
  b.use(old || truck ? { ...BLACK, rough: 0.8 } : LEATHER);
  const sides = b.fine ? 40 : 14, rows = b.fine ? 9 : 5;
  b.on(BONE.manual, () => {
    b.at(x, y, z, () => sheet(b, rows, sides + 1, (i, j) => {
      const u = i / (rows - 1), a = (j / sides) * Math.PI * 2, square = 1 + 0.16 * (1 - u) * Math.cos(a * 2) ** 2;
      const r = (foot * (1 - u) ** 1.35 + 0.0095) * square * (1 + 0.1 * Math.sin(u * Math.PI) * Math.cos(a * 8 + u * 5));
      return [Math.sin(a) * r * 0.86, u * foot * 1.05 + 0.004 * Math.sin(u * 25), Math.cos(a) * r * 1.12];
    }));
    if (!truck) b.use(CHROME).at(x, y + 0.001, z, () => slab(b, roundRect(0.124, 0.16, 0.03), 0.006, 0.002), -Math.PI / 2);
  });
  b.on(BONE.lever, () => {
    b.use(CHROME).lathe([[truck ? 0.011 : 0.0068, 0.05], [truck ? 0.009 : 0.0062, tall - 0.01]], 14);
    if (truck) b.use({ color: 0x0f1012, rough: 0.35 }).at(0, tall + 0.012, 0, () => b.lathe([[0.01, -0.05], [0.022, -0.03], [0.031, 0], [0.028, 0.022], [0.014, 0.034], [0, 0.036]], 24));
    else if (old) b.use({ color: 0x0c0c0d, rough: 0.28 }).at(0, tall, 0, () => b.lathe([[0.008, -0.022], [0.017, -0.016], [0.0225, 0], [0.0195, 0.013], [0.01, 0.0205], [0, 0.022]], 24));
    else {
      b.use(LEATHER).at(0, tall, 0, () => b.lathe([[0.009, -0.042], [0.0135, -0.034], [0.0185, -0.016], [0.0238, 0.004], [0.0225, 0.0165], [0.017, 0.0225]], 26));
      b.use(CHROME).at(0, tall, 0, () => b.lathe([[0.0172, 0.0222], [0.016, 0.0242], [0.0145, 0.0242]], 26));
      b.use(BLACK).at(0, tall, 0, () => b.lathe([[0.0147, 0.0238], [0, 0.0246]], 26));
      b.use({ color: 0xdfe3e6, rough: 0.5 });
      // The pattern of the gears
      for (const k of [-1, 0, 1]) b.at(k * 0.005, tall + 0.0247, 0, () => b.box(0.0009, 0.0004, 0.014));
      b.at(0, tall + 0.0247, 0, () => b.box(0.0109, 0.0004, 0.0009));
    }
  });
  return tall;
}

/** What an automatic has in its place. Nobody has to hold it. */
export function buildSelector(b: CabinBuilder, { lever }: CabinDesign, { x, y, z }: Spot, truck: boolean) {
  if (truck) {
    // A box on the floor, so that it is within reach
    b.use({ ...BLACK, rough: 0.7 }).at(x, y + 0.15, z, () => b.box(0.17, 0.34, 0.24, 0.02));
    y += 0.32;
  }
  if (lever === 'selector' || lever === 'stick') b.at(x, y, z, () => {
    b.use(CHROME).at(0, 0.0005, 0, () => slab(b, roundRect(0.078, 0.112, 0.02), 0.006, 0.0016), -Math.PI / 2);
    b.use(BLACK).at(0, 0.0012, 0, () => slab(b, roundRect(0.073, 0.107, 0.018), 0.006, 0.0016), -Math.PI / 2);
    // A handle that leans towards the driver, flat on top, with the button to park
    b.use(LEATHER).at(0, 0, 0.008, () => sheet(b, 11, 25, (i, j) => {
      const u = i / 10, a = (j / 24) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), end = blunt(u, 0.82, 2.4);
      const w = (0.0125 + 0.0085 * Math.sin(Math.max(0, u - 0.15) * 1.9)) * end, d = (0.0165 + 0.017 * Math.max(0, u - 0.2)) * end;
      return [-Math.sign(s) * Math.abs(s) ** 0.7 * w, u * 0.082, Math.sign(c) * Math.abs(c) ** 0.7 * d + 0.012 * u - 0.03 * u * u];
    }), 0.1);
    b.use(CHROME).at(0.0155, 0.058, 0.0075, () => slab(b, roundRect(0.03, 0.012, 0.005, 2), 0.006, 0.0015), 0.1, Math.PI / 2);
    b.use({ color: 0xffffff, glow: -1 }).at(0, 0.0834, -0.012, () => b.box(0.006, 0.0006, 0.008), 0.1);
  });
  else if (lever === 'pistol') b.at(x, y, z, () => {
    b.use(CHROME).at(0, 0.0005, 0, () => slab(b, roundRect(0.084, 0.13, 0.014), 0.006, 0.0016), -Math.PI / 2);
    b.use(LEATHER).lathe([[0.036, 0.001], [0.031, 0.012], [0.019, 0.026], [0.0135, 0.034]], 22);
    b.use(LEATHER).at(0, 0.03, 0, () => sheet(b, 13, 25, (i, j) => {
      const u = i / 12, a = (j / 24) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), end = blunt(u, 0.86, 2.4);
      const w = (0.0125 + 0.0055 * Math.sin(u * 2.6)) * end, d = (0.0165 + 0.0075 * Math.sin(u * 2.4) - 0.002 * Math.sin(u * 19)) * end;
      return [-Math.sign(s) * Math.abs(s) ** 0.75 * w, u * 0.098, Math.sign(c) * Math.abs(c) ** 0.75 * d - 0.018 * u];
    }), -0.12);
    b.use(CHROME).at(0, 0.119, -0.029, () => slab(b, roundRect(0.022, 0.034, 0.008, 3), 0.006, 0.002), -Math.PI / 2 - 0.2);
  });
  else for (let k = 0; k < 4; k++) {
    // Only buttons
    b.at(x, y, z - 0.045 + k * 0.034, () => {
      b.use(CHROME).lathe([[0.0148, 0], [0.0148, 0.003], [0.0135, 0.0038], [0.013, 0.002]], 22);
      b.use({ color: k === 1 ? 0x7d1512 : 0x15171a, rough: 0.3 }).lathe([[0.013, 0.002], [0.012, 0.004], [0, 0.0036]], 22);
      b.use({ color: 0xffffff, glow: -1 }).at(0, 0.0041, 0, () => b.box(0.0042, 0.0004, 0.0052));
    });
  }
}

/** The handbrake on its hinge, and the slot it comes out of. */
export function buildHandbrake(b: CabinBuilder, { x, y, z }: Spot, truck: boolean) {
  if (truck) return;
  b.use({ ...LEATHER, rough: 0.8 }).at(x, y, z - 0.02, () => b.at(0, 0.006, 0, () => slab(b, roundRect(0.05, 0.13, 0.02), 0.012, 0.005, 0.003), -Math.PI / 2));
  b.on(BONE.handbrake, () => {
    b.use({ color: 0x17181a, rough: 0.5 }).bar([0, 0, 0], [0, 0.03, -0.08], 0.0085, 12);
    b.use(LEATHER);
    sheet(b, 11, 19, (i, j) => {
      const u = i / 10, a = (j / 18) * Math.PI * 2, r = (0.0128 + 0.0024 * Math.sin(u * Math.PI) + 0.0006 * Math.sin(u * 26)) * blunt(u, 0.9, 2) + 0.0004;
      return [Math.sin(a) * r, 0.026 + 0.05 * u + Math.cos(a) * r, -0.07 - 0.145 * u + Math.cos(a) * r * 0.33];
    });
    b.use(CHROME).bar([0, 0.0745, -0.212], [0, 0.0785, -0.224], 0.0066, 14);
  });
}

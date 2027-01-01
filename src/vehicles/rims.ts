import type { Point2 } from '../render/Builder';
import { Builder } from '../render/Builder';

/** A wheel's rim: how many spokes, and of what form. */
export interface RimDesign {
  spokes: number;
  /** Two thin spokes side by side, or one that forks towards the outside. `steel` is a pressed wheel with as many slots. */
  form: 'single' | 'twin' | 'fork' | 'mesh' | 'turbine' | 'aero' | 'dish' | 'steel';
  /** Half the width of a spoke at the hub and at the edge; the wheel's radius is 1. */
  width: readonly [number, number];
  /** Radius of the rim, compared to the wheel's: large for thin tyres. */
  size: number;
  /** How far the middle lies back behind the edge. */
  hollow: number;
  twist?: number;
  color?: number;
  /** Colour of the brake calipers. */
  brake?: number;
  /** One nut in the middle, as on racing cars. */
  centreLock?: boolean;
}

/** Wheels to choose in the garage. Their size and brakes come from the car's own. */
const DESIGNS: Record<string, Pick<RimDesign, 'spokes' | 'form' | 'width' | 'hollow' | 'twist'>> = {
  five: { spokes: 5, form: 'single', width: [0.1, 0.085], hollow: 0.12 },
  twin5: { spokes: 5, form: 'twin', width: [0.036, 0.05], hollow: 0.12 },
  split: { spokes: 7, form: 'fork', width: [0.034, 0.028], hollow: 0.13 },
  ten: { spokes: 10, form: 'single', width: [0.04, 0.03], hollow: 0.12 },
  mesh: { spokes: 13, form: 'mesh', width: [0.018, 0.016], hollow: 0.15 },
  turbine: { spokes: 18, form: 'turbine', width: [0.024, 0.032], hollow: 0.08, twist: 0.55 },
  dish: { spokes: 6, form: 'dish', width: [0.085, 0.075], hollow: 0.34 },
  aero: { spokes: 8, form: 'aero', width: [0.1, 0.09], hollow: 0.04 }
};
const SIZES: Record<string, number> = { small: 0.93, big: 1.05, huge: 1.1 };

/** The car's own wheel, or the one chosen for it. */
export function chosenRim(own: RimDesign, wheels: string, size: string, caliper: number | null): RimDesign {
  return {
    ...own, ...(DESIGNS[wheels] ? { twist: 0, centreLock: false, ...DESIGNS[wheels] } : {}),
    size: Math.min(0.88, own.size * (SIZES[size] ?? 1)), brake: caliper ?? own.brake
  };
}

/** A pressed steel wheel: a dish with slots near its edge, and a cap over the hub. */
function buildSteel(b: Builder, { spokes: slots, size, hollow }: RimDesign, fine: boolean) {
  const edge = size - 0.03, out = 0.4 - hollow;
  // How far out the steel lies along the radius: flange, crown, and down to the rim. The slots are in the last row but one
  const press: Point2[] = [[0.1, out - 0.1], [0.23, out - 0.1], [0.29, out - 0.03], [0.34, out], [0.385, out - 0.02], [edge - 0.05, out - 0.15], [edge, out - 0.24]];
  const row = press.length - 3, pitch = (Math.PI * 2) / slots, steps = fine ? 16 : 8;
  const place = (u: number, v: number, sector: number, deep = 0) => {
    const i = Math.min(press.length - 2, Math.floor(v)), t = v - i, r = press[i][0] + (press[i + 1][0] - press[i][0]) * t, a = (sector + u) * pitch;
    return [press[i][1] + (press[i + 1][1] - press[i][1]) * t - deep, Math.cos(a) * r, Math.sin(a) * r];
  };
  const lean = (v: number) => {
    const slope = (i: number) => (i < 0 || i > press.length - 2 ? null : (press[i + 1][1] - press[i][1]) / (press[i + 1][0] - press[i][0]));
    const near = [slope(Math.ceil(v) - 1), slope(Math.floor(v))].filter((x) => x !== null) as number[];
    return near.reduce((sum, x) => sum + x, 0) / near.length;
  };
  const point = (u: number, v: number, sector: number) => {
    const [x, y, z] = place(u, v, sector), r = Math.hypot(y, z), s = lean(v) * 0.6;
    return b.vertex(x, y, z, 1, (-s * y) / r, (-s * z) / r);
  };
  const quad = (p: number, q: number, r: number, s: number) => { b.triangle(p, q, r); b.triangle(p, r, s); };
  // Points round a slot, on its edge and on the edge of its place in the ring
  const round = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.max(Math.abs(c), Math.abs(s)), bend = (Math.abs(c) ** 4 + Math.abs(s) ** 4) ** -0.25;
    return { cell: [0.5 + 0.5 * c * k, 0.5 + 0.5 * s * k], hole: [0.5 + 0.29 * c * bend, 0.5 + 0.36 * s * bend] };
  });
  const across = [...new Set(round.filter(({ cell }) => cell[1] > 0.999).map(({ cell }) => Math.round(cell[0] * 1e5) / 1e5))].sort((p, q) => p - q);
  for (let sector = 0; sector < slots; sector++) {
    b.use({ color: 0xffffff, rough: 0.38, metal: 0.5, grain: 3 });
    for (let i = 0; i < press.length - 1; i++) {
      if (i === row) continue;
      const low = across.map((u) => point(u, i, sector)), high = across.map((u) => point(u, i + 1, sector));
      for (let k = 1; k < across.length; k++) quad(low[k - 1], high[k - 1], high[k], low[k]);
    }
    const outer = round.map(({ cell: [u, v] }) => point(u, row + v * 0.99999, sector)), inner = round.map(({ hole: [u, v] }) => point(u, row + v, sector));
    for (let k = 1; k <= steps; k++) {
      quad(inner[k - 1], inner[k], outer[k], outer[k - 1]);
      const p = round[k - 1].hole, q = round[k].hole;
      b.face(place(p[0], row + p[1], sector), place(p[0], row + p[1], sector, 0.09), place(q[0], row + q[1], sector, 0.09), place(q[0], row + q[1], sector));
    }
  }
  b.at(0, 0, 0, () => {
    b.use({ color: 0xc9cdd0, rough: 0.14, metal: 1, grain: 4 }).lathe([[0.155, out - 0.1], [0.155, out - 0.01], [0.14, out + 0.035], [0.09, out + 0.065], [0, out + 0.075]], fine ? 28 : 14);
    b.use({ color: 0x17181a, rough: 0.4, grain: 4 }).lathe([[0.07, out + 0.066], [0.06, out + 0.08], [0, out + 0.082]], fine ? 20 : 10);
  }, 0, 0, -Math.PI / 2);
}

/** Spokes and hub with real depth, for a wheel of radius 1 and width 1 turning about x. */
export function buildSpokes(b: Builder, rim: RimDesign, fine: boolean) {
  if (rim.form === 'steel') return buildSteel(b, rim, fine);
  const { spokes, form, width: [w0, w1], size, hollow, twist = 0 } = rim;
  const outer = size - 0.035;
  const steps = fine ? 8 : 4;
  /** How far out the face of a spoke is at a radius. */
  const face = (r: number) => 0.44 - hollow * (1 - Math.max(0, (r - 0.12) / (outer - 0.12)) ** 1.6);
  b.use({ color: 0xffffff, rough: 0.25, metal: 0.9, grain: 3 });
  const spoke = (at: (r: number) => number, half: (r: number) => number, thick = 0.16) => {
    // Cross-section: two bevelled edges and a flat face
    const outline: Point2[] = [[-1, -1], [-1, -0.25], [-0.72, 0], [0.72, 0], [1, -0.25], [1, -1]];
    for (let k = 0; k < outline.length - 1; k++) {
      for (let i = 0; i < steps; i++) {
        const point = (u: number, [s, d]: Point2) => {
          const r = 0.1 + (outer - 0.1) * u;
          const a = at(r), h = half(r) * s;
          return [face(r) + d * thick, Math.cos(a) * r - Math.sin(a) * h, Math.sin(a) * r + Math.cos(a) * h];
        };
        const u0 = i / steps, u1 = (i + 1) / steps;
        b.face(point(u0, outline[k]), point(u1, outline[k]), point(u1, outline[k + 1]), point(u0, outline[k + 1]));
      }
    }
  };
  const taper = (r: number) => w0 + ((w1 - w0) * (r - 0.1)) / (outer - 0.1);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const turn = (r: number) => a + twist * r;
    switch (form) {
      case 'single':
      case 'turbine':
      case 'dish':
        spoke(turn, taper);
        break;
      case 'twin': {
        const gap = 0.1 + w0;
        for (const s of [-1, 1]) spoke((r) => turn(r) + (s * gap) / Math.max(r, 0.2), taper);
        break;
      }
      case 'fork':
      case 'mesh': {
        const spread = (Math.PI / spokes) * (form === 'mesh' ? 1 : 0.52);
        for (const s of [-1, 1]) spoke((r) => turn(r) + s * spread * Math.max(0, (r - 0.16) / (outer - 0.16)) ** (form === 'mesh' ? 1 : 0.9), taper);
        break;
      }
      case 'aero': {
        // Wide blades with narrow slots between them
        spoke(turn, (r) => (r * Math.PI) / spokes - 0.028 - w1 * (1 - r), 0.1);
        break;
      }
    }
  }
  // The hub
  const hub = face(0.12);
  b.at(0, 0, 0, () => {
    b.lathe([[0.175, hub - 0.2], [0.175, hub - 0.03], [0.15, hub + 0.012], [0.09, hub + 0.012], [0.085, hub + 0.03], [0, hub + 0.036]], fine ? 28 : 14);
    if (rim.centreLock) {
      b.use({ color: 0xb01818, rough: 0.35, metal: 0.8, grain: 4 }).lathe([[0.12, hub], [0.12, hub + 0.09], [0.07, hub + 0.11], [0.05, hub + 0.06]], 6, true);
    }
  }, 0, 0, -Math.PI / 2);
  if (!rim.centreLock) {
    b.use({ color: 0x24282c, rough: 0.35, metal: 0.8, grain: 4 });
    for (let i = 0; i < 5; i++) {
      const a = ((i + 0.5) / 5) * Math.PI * 2;
      b.at(hub + 0.01, Math.cos(a) * 0.12, Math.sin(a) * 0.12, () => b.lathe([[0.018, 0], [0.018, 0.03], [0, 0.034]], 6, true), 0, 0, -Math.PI / 2);
    }
  }
}

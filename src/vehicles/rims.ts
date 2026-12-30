import type { Point2 } from '../render/Builder';
import { Builder } from '../render/Builder';

/** A wheel's rim: how many spokes, and of what form. */
export interface RimDesign {
  spokes: number;
  /** Two thin spokes side by side, or one that forks towards the outside. */
  form: 'single' | 'twin' | 'fork' | 'mesh' | 'turbine' | 'aero' | 'dish';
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

/** Spokes and hub with real depth, for a wheel of radius 1 and width 1 turning about x. */
export function buildSpokes(b: Builder, rim: RimDesign, fine: boolean) {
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

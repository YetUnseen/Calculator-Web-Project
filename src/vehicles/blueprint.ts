import type { Corner } from './pen';
import type { Curve, Design, HeadStyle, Shape, TailStyle } from './shapes';

/** A car as measured from its original: metres, with everything along it counted from the front bumper. */
export interface Blueprint extends Omit<Design, 'roofHalf' | 'nose' | 'tail' | 'glass'> {
  /** Length, width without mirrors, height, wheelbase, front overhang. */
  size: readonly [number, number, number, number, number];
  clearance: number;
  /** Heights along the middle of the car, and of the shoulder below the windows. */
  top: Curve;
  belt: Curve;
  /** Half the width at the shoulder, and at the edge of roof or bonnet. */
  plan: Curve;
  roof: Curve;
  floor?: Curve;
  /** Foot of the windscreen, its top, top of the rear window, its foot. */
  cabin: readonly [number, number, number, number];
  glass: readonly (readonly Corner[])[];
  nose: Curve;
  tail: Curve;
  /** How round the corners are, front and rear. */
  round: readonly [number, number];
  /** Hollow of the doors. */
  waist?: number;
  /** Middle of the headlamps and of the tail lamps: metres across, height. */
  lamps: readonly [readonly [number, number], readonly [number, number]];
  spoiler?: Shape['spoiler'];
  sport?: boolean;
  midEngine?: boolean;
  livery?: Shape['livery'];
  bed?: readonly [number, number];
}

export function draft(bp: Blueprint): Shape {
  const [length, width, height, wheelbase, overhang] = bp.size;
  const share = (curve: Curve, unit: number): Curve => curve.map(([m, v]) => [m / length, v / unit] as const);
  const { floor = [[0, bp.clearance + 0.07], [0.35, bp.clearance + 0.01], [0.8, bp.clearance], [length - 0.8, bp.clearance], [length, bp.clearance + 0.12]] } = bp;
  return {
    top: share(bp.top, height), belt: share(bp.belt, height), plan: share(bp.plan, width / 2), floor: share(floor, bp.clearance),
    roof: 0.76,
    cabin: bp.cabin.map((m) => m / length) as unknown as Shape['cabin'],
    windows: bp.glass.map((pane) => {
      const along = pane.map(([m]) => m / length);
      return [Math.min(...along), Math.max(...along)] as const;
    }),
    doors: bp.doors.map((m) => (typeof m === 'number' ? m : m[0][0]) / length),
    axles: [overhang / length, (overhang + wheelbase) / length],
    nose: bp.round[0], tail: bp.round[1], bow: bp.bow[0], rake: 0, flare: Math.max(...bp.flares), waist: bp.waist ?? 0.02,
    head: 'hide' satisfies HeadStyle, headAt: bp.lamps[0][1] / height, headWrap: 0.3,
    tailLamp: 'bar' satisfies TailStyle, tailAt: bp.lamps[1][1] / height, tailWrap: 0.3,
    grille: 'none', exhausts: bp.exhaust.length, spoiler: bp.spoiler, sport: bp.sport, midEngine: bp.midEngine, livery: bp.livery,
    bed: bp.bed && [bp.bed[0] / length, bp.bed[1] / length],
    design: { ...bp, roofHalf: bp.roof }
  };
}

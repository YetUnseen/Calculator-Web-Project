/** How the car answers to its driver, chosen with a button in the car. Normal is the car as it is sold. */
export const DRIVE_MODES = ['COMFORT', 'NORMAL', 'SPORT', 'TRACK', 'DRIFT'] as const;
export type DriveMode = (typeof DRIVE_MODES)[number];

export interface DriveModeTuning {
  name: string;
  /** Times the engine's usual pull. */
  power: number;
  /** How fast the engine follows the pedal, in full travels a second, and how much half a pedal gives: below 1 is eager. */
  pedalRate: number;
  pedalCurve: number;
  /** The automatic shifts up at these revs (0..1) with the pedal just touched, this much later with it down, and down again below `down`. */
  up: number;
  late: number;
  down: number;
  shiftTime: number;
  /** Times the usual speed of the steering, hold of the tyres and stiffness of the springs. */
  steering: number;
  grip: number;
  springs: number;
  /** Times the slide that the stability control allows, and how much of it stays switched off (0..1). */
  slide: number;
  loose: number;
  /** What the rear tyres keep of their hold across the car. */
  rearHold: number;
  /** Cars with four driven wheels send everything to the back. */
  rearOnly: boolean;
  /** Bangs from the exhaust when the pedal is let go: 0 as usual, 1 always. */
  pops: number;
  /** Extra steps of exhaust noise. */
  noise: number;
}

const NORMAL: DriveModeTuning = {
  name: 'Normal', power: 1, pedalRate: Infinity, pedalCurve: 1, up: 0.66, late: 0.25, down: 0.35, shiftTime: 1,
  steering: 1, grip: 1, springs: 1, slide: 1, loose: 0, rearHold: 1, rearOnly: false, pops: 0, noise: 0
};

export const DRIVE_MODE_TUNING: Record<DriveMode, DriveModeTuning> = {
  // Shifts early, pulls gently and floats over the road
  COMFORT: { ...NORMAL, name: 'Comfort', power: 0.84, pedalRate: 2.2, pedalCurve: 1.35, up: 0.52, late: 0.3, down: 0.29, shiftTime: 1.35, steering: 0.84, springs: 0.72, slide: 0.8 },
  NORMAL,
  // Holds its gears and answers at once
  SPORT: { ...NORMAL, name: 'Sport', power: 1.06, pedalCurve: 0.75, up: 0.73, late: 0.2, down: 0.45, shiftTime: 0.7, steering: 1.14, grip: 1.02, springs: 1.25, slide: 1.3, pops: 0.6, noise: 1 },
  TRACK: { ...NORMAL, name: 'Track', power: 1.1, pedalCurve: 0.65, up: 0.8, late: 0.14, down: 0.5, shiftTime: 0.5, steering: 1.25, grip: 1.05, springs: 1.55, slide: 1.8, loose: 0.2, pops: 1, noise: 2 },
  // The tail comes round under power and stays there
  DRIFT: { ...NORMAL, name: 'Drift', power: 1.12, pedalCurve: 0.7, up: 0.8, late: 0.14, down: 0.42, shiftTime: 0.6, steering: 1.3, springs: 1.15, slide: 2, loose: 0.75, rearHold: 0.86, rearOnly: true, pops: 0.8, noise: 1 }
};

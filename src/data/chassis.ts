import type { EngineTone } from './cars';

/**
 * What each car is built like, for the driving physics.
 *   mass             kg
 *   frontWeight      share of the weight on the front wheels
 *   centerOfGravity  height in metres
 *   rearDrive        share of the engine's force on the rear wheels: 0 front-, 1 rear-, between all-wheel drive
 *   stiffness        suspension: 0 soft family car, 1 race car
 *   downforce        how many times its own weight the air adds at 100 m/s
 *   slideAngle       how far the car may slide before stability control steps in, in radians
 */
const chassis = (mass: number, frontWeight: number, centerOfGravity: number, rearDrive: number, stiffness: number, downforce: number, slideAngle = 0.09) => ({
  mass, frontWeight, centerOfGravity, rearDrive, stiffness, downforce, slideAngle
});

export type ChassisData = ReturnType<typeof chassis>;

export const CHASSIS: Record<string, ChassisData> = {
  starter_hatch: chassis(1180, 0.61, 0.54, 0, 0.15, 0.05),
  sport_sedan: chassis(1560, 0.52, 0.52, 1, 0.35, 0.10),
  rally_hatch: chassis(1290, 0.58, 0.52, 0.5, 0.40, 0.25, 0.16),
  awd_wagon: chassis(1720, 0.55, 0.56, 0.5, 0.35, 0.12),
  jdm_coupe: chassis(1560, 0.55, 0.49, 0.65, 0.50, 0.20, 0.12),
  street_pickup: chassis(2150, 0.57, 0.68, 0.6, 0.25, 0.05),
  m_coupe: chassis(1600, 0.51, 0.49, 1, 0.55, 0.20, 0.12),
  drift_s15: chassis(1240, 0.54, 0.47, 1, 0.60, 0.15, 0.32),
  sport_suv: chassis(2220, 0.54, 0.68, 0.6, 0.40, 0.12),
  muscle_v8: chassis(1760, 0.55, 0.52, 1, 0.35, 0.12, 0.18),
  g20_sport: chassis(1670, 0.51, 0.50, 0.65, 0.45, 0.10),
  c_coupe: chassis(1800, 0.54, 0.49, 1, 0.50, 0.14, 0.14),
  m5_v8: chassis(1870, 0.52, 0.52, 1, 0.45, 0.12, 0.13),
  gt_v8: chassis(1620, 0.49, 0.48, 1, 0.60, 0.30, 0.12),
  patrol_v8: chassis(1900, 0.54, 0.54, 0.6, 0.50, 0.15),
  hyper_gt: chassis(1470, 0.43, 0.45, 0.7, 0.75, 0.55, 0.11),
  volt_plaid: chassis(2050, 0.48, 0.42, 0.6, 0.65, 0.35),
  track_gt3: chassis(1380, 0.41, 0.43, 1, 0.95, 1.10, 0.11),
  aether_hyper: chassis(1420, 0.43, 0.42, 0.7, 0.85, 0.90, 0.11),
  apex_prototype: chassis(1050, 0.46, 0.36, 0.7, 1, 1.80, 0.10),
  colossus_truck: chassis(9200, 0.52, 1.15, 1, 0.20, 0, 0.06),
  atmaca_sl: chassis(1010, 0.54, 0.55, 1, 0.10, 0.02, 0.30),
  celestia_turbo: chassis(1540, 0.50, 0.46, 1, 0.58, 0.18, 0.15),
  terrain_v8: chassis(2560, 0.54, 0.80, 0.6, 0.20, 0.02, 0.07)
};

/** Torque over the rev range: `low` just above idle, full at `peak`, `end` at the red line. */
const engine = (low: number, peak: number, end: number) => ({ low, peak, end });

export type EngineCurve = ReturnType<typeof engine>;

export const ENGINES: Record<EngineTone, EngineCurve> = {
  i4: engine(0.55, 0.62, 0.80),
  i6: engine(0.62, 0.52, 0.76),
  i6_high: engine(0.55, 0.66, 0.82),
  t5: engine(0.50, 0.50, 0.74),
  v8: engine(0.70, 0.56, 0.78),
  v10: engine(0.52, 0.74, 0.88),
  v12: engine(0.55, 0.76, 0.90),
  ev_dual: engine(1, 0.40, 0.62),
  diesel_v8: engine(0.72, 0.38, 0.66)
};

/** A rough weight for other traffic, from its size on the road. */
export function estimateMass({ length, width }: { length: number; width: number }) {
  return length * width * (length > 8 ? 330 : 175);
}

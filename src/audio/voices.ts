import type { CarDef } from '../data/cars';

/** How a car sounds: which recordings, how far its engine revs, and what else can be heard. */
export interface Voice {
  /** A set of loops in data/sounds, or none for electric cars. */
  bank: string | null;
  /** Engine speed at rest and at the red line. The simulation counts every engine from 820 to 7000. */
  idle: number;
  red: number;
  /** Loudness, and how bright the exhaust is: 1 is a plain family car. */
  level: number;
  bright: number;
  /** Whine of a supercharger or of straight-cut gears, 0 to 1. */
  whine?: number;
  /** Turns of the supercharger, or teeth meeting, for each turn of the engine. */
  whineRatio?: number;
  /** Crackles when the throttle closes, 0 to 1. */
  crackle?: number;
  diesel?: boolean;
}

const voice = (bank: string | null, idle: number, red: number, level: number, bright: number, more: Partial<Voice> = {}): Voice =>
  ({ bank, idle, red, level, bright, ...more });

export const VOICES: Record<string, Voice> = {
  starter_hatch: voice('corolla', 720, 6400, 0.72, 0.8),
  sport_sedan: voice('sixTurbo', 800, 7300, 0.95, 1.1, { crackle: 0.7 }),
  rally_hatch: voice('five', 850, 7000, 1, 1.15, { crackle: 0.8 }),
  awd_wagon: voice('five', 800, 6500, 0.8, 0.85),
  jdm_coupe: voice('rb', 950, 8000, 1, 1.15, { crackle: 0.6 }),
  street_pickup: voice('v8sc', 650, 6800, 1.05, 1.05, { whine: 0.8, whineRatio: 7.6, crackle: 0.4 }),
  m_coupe: voice('six', 850, 8000, 1, 1.25, { crackle: 0.3 }),
  drift_s15: voice('turbo4', 900, 7400, 1, 1.2, { crackle: 0.9 }),
  sport_suv: voice('hemi', 640, 6200, 1.05, 1.1, { whine: 1, whineRatio: 7.1, crackle: 0.4 }),
  muscle_v8: voice('v8sc', 720, 7500, 1.15, 1.25, { whine: 0.85, whineRatio: 7.6, crackle: 0.6 }),
  g20_sport: voice('sixTurbo', 740, 7000, 0.92, 1.02, { crackle: 0.6 }),
  c_coupe: voice('v8turbo', 700, 6900, 1.12, 1.28, { crackle: 1 }),
  m5_v8: voice('v8turbo', 720, 7200, 1.02, 1.08, { crackle: 0.5 }),
  gt_v8: voice('v8turbo', 750, 7000, 1.1, 1.2, { crackle: 1 }),
  patrol_v8: voice('hemi', 620, 5900, 1, 0.95),
  hyper_gt: voice('v10', 1050, 8500, 1.15, 1.35, { crackle: 0.8 }),
  volt_plaid: voice(null, 0, 18000, 0.7, 1),
  track_gt3: voice('flat6', 900, 9000, 1.15, 1.4, { whine: 0.25, whineRatio: 17, crackle: 0.5 }),
  aether_hyper: voice('v8flat', 1000, 8250, 1.15, 1.25, { crackle: 1 }),
  apex_prototype: voice('v12', 1200, 11000, 1.2, 1.45, { whine: 0.5, whineRatio: 19 }),
  colossus_truck: voice('diesel6', 600, 2100, 1.1, 0.9, { diesel: true }),
  atmaca_sl: voice('corolla', 780, 6100, 0.95, 1.3, { crackle: 0.35 }),
  celestia_turbo: voice('sixTurbo', 760, 7100, 1.04, 1.22, { crackle: 0.9 }),
  terrain_v8: voice('v8turbo', 680, 6900, 1.14, 1.2, { crackle: 0.9 })
};

export const voiceOf = (id: CarDef['id']) => VOICES[id] ?? VOICES.starter_hatch;

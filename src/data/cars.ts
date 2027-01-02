import type { ArchetypeId } from './archetypes';

export type EngineTone = 'i4' | 'i6' | 't5' | 'i6_high' | 'v8' | 'v10' | 'v12' | 'ev_dual' | 'diesel_v8';
export type CarGroup = 'street' | 'sport' | 'super' | 'special';

export interface CarDef {
  id: string;
  name: string;
  category: string;
  group: CarGroup;
  price: number;
  secretUnlock?: string;
  unlockHint?: string;
  archetype: ArchetypeId;
  baseTopSpeedKmh: number;
  baseAccel: number;
  baseBrake: number;
  baseGrip: number;
  weatherGrip: number;
  durability: number;
  engineTone: EngineTone;
  hornType?: string;
  turboLevel: number;
  defaultColor: number;
  maxCapKmh?: number;
  /** The real car it is drawn after. */
  after: string;
  desc: string;
}

export const UPGRADE_KEYS = [
  'engine', 'turbo', 'exhaust', 'transmission', 'brakes', 'tires', 'aero', 'weight', 'chassis', 'ecu'
] as const;
export type UpgradeKey = (typeof UPGRADE_KEYS)[number];
export type UpgradeLevels = Record<UpgradeKey, number>;

export interface UpgradeDef {
  key: UpgradeKey;
  label: string;
  category: string;
  costs: number[];
  effectText: string;
}

export const SECRET_TRUCK_ID = 'colossus_truck';

/** All of them shift by themselves, unless the driver wants to do it: see `TransmissionMode`. */
export const PLAYER_CARS: readonly CarDef[] = [
  {
    id: 'starter_hatch',
    name: 'Corolla Touring',
    category: 'Compact',
    group: 'street',
    price: 0,
    archetype: 'corolla',
    baseTopSpeedKmh: 192,
    baseAccel: 5.5,
    baseBrake: 14.5,
    baseGrip: 1.00,
    weatherGrip: 1.00,
    durability: 1.00,
    engineTone: 'i4',
    turboLevel: 0.55,
    defaultColor: 0xcbd5e1,
    after: 'Toyota Corolla (E210)',
    desc: 'Dependable daily compact saloon. Light, nimble, and easy to place in traffic.'
  },
  {
    id: 'atmaca_sl',
    name: 'Atmaca 1600 SL',
    category: 'Old Saloon',
    group: 'street',
    price: 1400,
    archetype: 'sahin',
    baseTopSpeedKmh: 165,
    baseAccel: 4.4,
    baseBrake: 13.2,
    baseGrip: 0.93,
    weatherGrip: 0.88,
    durability: 1.12,
    engineTone: 'i4',
    hornType: 'compact',
    turboLevel: 0,
    defaultColor: 0xe9e6dc,
    after: 'Tofas Sahin',
    desc: 'Every street in the city knows it. Slow, light and rear-driven: lift off in a bend and the tail comes round.'
  },
  {
    id: 'sport_sedan',
    name: 'Apex GT Sedan',
    category: 'Sport Sedan',
    group: 'street',
    price: 3500,
    archetype: 'player_gt',
    baseTopSpeedKmh: 215,
    baseAccel: 6.5,
    baseBrake: 15.8,
    baseGrip: 1.06,
    weatherGrip: 1.02,
    durability: 1.05,
    engineTone: 'i6',
    turboLevel: 0.78,
    defaultColor: 0x2563eb,
    after: 'BMW M3 (F80)',
    desc: 'Balanced twin-scroll inline-6 grand tourer with crisp highway poise.'
  },
  {
    id: 'rally_hatch',
    name: 'Stratos WRC Hatch',
    category: 'Rally Spec',
    group: 'street',
    price: 5200,
    archetype: 'rally_hatch',
    baseTopSpeedKmh: 222,
    baseAccel: 7.1,
    baseBrake: 16.4,
    baseGrip: 1.16,
    weatherGrip: 1.30,
    durability: 1.15,
    engineTone: 't5',
    turboLevel: 0.96,
    defaultColor: 0x1d4ed8,
    after: 'Ford Focus RS (Mk2)',
    desc: 'Widebody rally-homologation hatch with a deep black mouth and unstoppable wet/snow AWD grip.'
  },
  {
    id: 'awd_wagon',
    name: 'Nordic Touring RS',
    category: 'All-Weather AWD',
    group: 'street',
    price: 7500,
    archetype: 'wagon',
    baseTopSpeedKmh: 230,
    baseAccel: 7.3,
    baseBrake: 16.5,
    baseGrip: 1.12,
    weatherGrip: 1.24,
    durability: 1.18,
    engineTone: 't5',
    turboLevel: 0.92,
    defaultColor: 0x0f766e,
    after: 'Volvo V70 R',
    desc: 'Turbo 5-cylinder AWD estate built to stay planted in heavy rain and snow.'
  },
  {
    id: 'jdm_coupe',
    name: 'Skyline R-Spec',
    category: 'Turbo Tuner',
    group: 'sport',
    price: 10500,
    archetype: 'jdm_coupe',
    baseTopSpeedKmh: 245,
    baseAccel: 8.1,
    baseBrake: 17.2,
    baseGrip: 1.15,
    weatherGrip: 1.12,
    durability: 1.10,
    engineTone: 'i6_high',
    turboLevel: 1.02,
    defaultColor: 0x1d4ed8,
    after: 'Nissan Skyline GT-R (R34)',
    desc: 'Twin-turbo inline-6 AWD icon with fierce boost response and sharp lane precision.'
  },
  {
    id: 'street_pickup',
    name: 'Raptor SVT Street',
    category: 'Sport Truck',
    group: 'special',
    price: 12000,
    archetype: 'sport_pickup',
    baseTopSpeedKmh: 242,
    baseAccel: 8.2,
    baseBrake: 17.0,
    baseGrip: 1.10,
    weatherGrip: 1.22,
    durability: 1.38,
    engineTone: 'v8',
    turboLevel: 0.85,
    defaultColor: 0xb91c1c,
    after: 'Ford F-150 Raptor R',
    desc: 'Supercharged V8 performance pickup with heavy-duty frame and towering highway sightlines.'
  },
  {
    id: 'm_coupe',
    name: 'Bavaria Sport Coupe',
    category: 'Performance Coupe',
    group: 'sport',
    price: 14000,
    archetype: 'coupe',
    baseTopSpeedKmh: 258,
    baseAccel: 8.6,
    baseBrake: 17.8,
    baseGrip: 1.15,
    weatherGrip: 1.04,
    durability: 1.05,
    engineTone: 'i6_high',
    turboLevel: 0.80,
    defaultColor: 0xb91c1c,
    after: 'BMW M3 (E46)',
    desc: 'High-revving straight-six coupe with razor-sharp lane-change authority.'
  },
  {
    id: 'drift_s15',
    name: 'Silvia S-Spec Drift',
    category: 'Drift Tuner',
    group: 'sport',
    price: 15200,
    archetype: 'drift_coupe',
    baseTopSpeedKmh: 260,
    baseAccel: 8.8,
    baseBrake: 18.0,
    baseGrip: 1.20,
    weatherGrip: 1.06,
    durability: 1.08,
    engineTone: 'i4',
    turboLevel: 1.06,
    defaultColor: 0x7c3aed,
    after: 'Nissan Silvia (S15)',
    desc: 'Widebody turbo street-drift coupe with aggressive aero splitter, a wing on struts, and explosive mid-range boost.'
  },
  {
    id: 'sport_suv',
    name: 'Kodiak Trackhawk SUV',
    category: 'Performance SUV',
    group: 'special',
    price: 16500,
    archetype: 'sport_suv',
    baseTopSpeedKmh: 262,
    baseAccel: 8.9,
    baseBrake: 18.0,
    baseGrip: 1.14,
    weatherGrip: 1.26,
    durability: 1.32,
    engineTone: 'v8',
    turboLevel: 0.90,
    defaultColor: 0x181c24,
    after: 'Jeep Grand Cherokee Trackhawk',
    desc: 'Supercharged V8 AWD sport utility rocket with commanding grip in any storm.'
  },
  {
    id: 'g20_sport',
    name: 'Bavaria 3 M Sport',
    category: 'Sport Saloon',
    group: 'sport',
    price: 17500,
    archetype: 'sport_saloon',
    baseTopSpeedKmh: 262,
    baseAccel: 8.9,
    baseBrake: 18.2,
    baseGrip: 1.16,
    weatherGrip: 1.12,
    durability: 1.1,
    engineTone: 'i6_high',
    turboLevel: 0.90,
    defaultColor: 0x1f3f8f,
    after: 'BMW 3 Series (G20, 2025)',
    desc: 'The newest straight-six saloon: turbocharged, planted and at home in any weather.'
  },
  {
    id: 'muscle_v8',
    name: 'Titan V8 Muscle',
    category: 'Muscle V8',
    group: 'sport',
    price: 19500,
    archetype: 'muscle',
    baseTopSpeedKmh: 268,
    baseAccel: 9.2,
    baseBrake: 18.2,
    baseGrip: 1.13,
    weatherGrip: 1.02,
    durability: 1.20,
    engineTone: 'v8',
    turboLevel: 0.72,
    defaultColor: 0xea580c,
    after: 'Ford Mustang Shelby GT500',
    desc: 'Supercharged V8 fastback with brutal low-end torque and heavy highway presence.'
  },
  {
    id: 'celestia_turbo',
    name: 'Celestia 3.0 Turbo',
    category: 'Turbo Coupe',
    group: 'sport',
    price: 21000,
    archetype: 'supra',
    baseTopSpeedKmh: 276,
    baseAccel: 9.5,
    baseBrake: 18.8,
    baseGrip: 1.20,
    weatherGrip: 1.05,
    durability: 1.06,
    engineTone: 'i6_high',
    turboLevel: 1.08,
    defaultColor: 0xf2b90f,
    after: 'Toyota GR Supra (A90)',
    desc: 'Short, wide and low, with a long nose full of turbocharged straight six. It turns in at once and pushes hard out of every bend.'
  },
  {
    id: 'c_coupe',
    name: 'Stern V8 Coupe',
    category: 'V8 Coupe',
    group: 'sport',
    price: 22500,
    archetype: 'stern_coupe',
    baseTopSpeedKmh: 282,
    baseAccel: 9.6,
    baseBrake: 18.8,
    baseGrip: 1.19,
    weatherGrip: 1.03,
    durability: 1.12,
    engineTone: 'v8',
    turboLevel: 1.05,
    defaultColor: 0x1c2f6b,
    after: 'Mercedes-AMG C 63 S Coupe (C205)',
    desc: 'Hand-built 4.0 litre biturbo V8 in a flowing two-door body. Loud, wide and rear-driven.'
  },
  {
    id: 'm5_v8',
    name: 'Bavaria V8 Saloon',
    category: 'Super Saloon',
    group: 'sport',
    price: 24500,
    archetype: 'super_saloon',
    baseTopSpeedKmh: 285,
    baseAccel: 9.7,
    baseBrake: 18.8,
    baseGrip: 1.18,
    weatherGrip: 1.04,
    durability: 1.22,
    engineTone: 'v8',
    turboLevel: 1.05,
    defaultColor: 0x2a4fa0,
    after: 'BMW M5 (F10)',
    desc: 'Four doors, 560 horsepower: a 4.4 litre twin-turbo V8 dressed as a business car.'
  },
  {
    id: 'gt_v8',
    name: 'Valkyrie GT V8',
    category: 'Grand Tourer',
    group: 'sport',
    price: 26000,
    archetype: 'gt_v8',
    baseTopSpeedKmh: 282,
    baseAccel: 9.8,
    baseBrake: 19.0,
    baseGrip: 1.18,
    weatherGrip: 1.06,
    durability: 1.12,
    engineTone: 'v8',
    turboLevel: 0.95,
    defaultColor: 0x334155,
    after: 'Mercedes-AMG GT',
    desc: 'Muscular twin-turbo V8 long-distance cruiser with effortless overtaking punch.'
  },
  {
    id: 'patrol_v8',
    name: 'Interceptor Patrol',
    category: 'Pursuit Unit',
    group: 'special',
    price: 32000,
    archetype: 'police',
    baseTopSpeedKmh: 290,
    baseAccel: 10.1,
    baseBrake: 19.4,
    baseGrip: 1.19,
    weatherGrip: 1.16,
    durability: 1.28,
    engineTone: 'v8',
    turboLevel: 0.88,
    defaultColor: 0x111827,
    after: 'Dodge Charger Pursuit',
    desc: 'Pursuit-spec highway interceptor with reinforced chassis and live emergency lightbar.'
  },
  {
    id: 'hyper_gt',
    name: 'Hyperion Stradale',
    category: 'Supercar',
    group: 'super',
    price: 48000,
    archetype: 'supercar',
    baseTopSpeedKmh: 315,
    baseAccel: 11.2,
    baseBrake: 20.6,
    baseGrip: 1.24,
    weatherGrip: 1.08,
    durability: 1.10,
    engineTone: 'v10',
    turboLevel: 0.88,
    defaultColor: 0xf59e0b,
    after: 'Lamborghini Huracán',
    desc: 'Mid-engine V10 flagship with carbon aero stability and relentless top-end pull.'
  },
  {
    id: 'volt_plaid',
    name: 'Volt Plaid GT',
    category: 'Electric Hyper-Sedan',
    group: 'super',
    price: 56000,
    archetype: 'ev_hyper',
    baseTopSpeedKmh: 322,
    baseAccel: 12.6,
    baseBrake: 21.2,
    baseGrip: 1.26,
    weatherGrip: 1.24,
    durability: 1.18,
    engineTone: 'ev_dual',
    turboLevel: 0.0,
    defaultColor: 0xf1f5f9,
    after: 'Tesla Model S Plaid',
    desc: 'Sleek AWD electric flagship delivering violent instant torque, all-weather traction, and dual-inverter harmonic whine.'
  },
  {
    id: 'track_gt3',
    name: 'Corsa GT3 RS',
    category: 'Track Special',
    group: 'super',
    price: 64000,
    archetype: 'gt3',
    baseTopSpeedKmh: 326,
    baseAccel: 11.7,
    baseBrake: 21.8,
    baseGrip: 1.32,
    weatherGrip: 1.12,
    durability: 1.08,
    engineTone: 'v10',
    turboLevel: 0.86,
    defaultColor: 0x15803d,
    maxCapKmh: 440,
    after: 'Porsche 911 GT3 RS (992)',
    desc: 'Flat-six track special with a swan-neck wing, built for surgical high-speed lane darts.'
  },
  {
    id: 'aether_hyper',
    name: 'Aether RS Hyper',
    category: 'Hypercar',
    group: 'super',
    price: 85000,
    archetype: 'hypercar',
    baseTopSpeedKmh: 341,
    baseAccel: 12.2,
    baseBrake: 22.0,
    baseGrip: 1.28,
    weatherGrip: 1.10,
    durability: 1.12,
    engineTone: 'v10',
    turboLevel: 1.10,
    defaultColor: 0xf8fafc,
    after: 'Koenigsegg Agera RS',
    desc: 'Extreme twin-turbo V8 hypercar capable of 430 km/h with full factory upgrades.'
  },
  {
    id: 'apex_prototype',
    name: 'Valkyrie AMR-Pro',
    category: 'Hyper Prototype',
    group: 'super',
    price: 125000,
    archetype: 'prototype',
    baseTopSpeedKmh: 360,
    baseAccel: 13.0,
    baseBrake: 23.0,
    baseGrip: 1.36,
    weatherGrip: 1.14,
    durability: 1.15,
    engineTone: 'v12',
    turboLevel: 1.12,
    defaultColor: 0x06b6d4,
    maxCapKmh: 455,
    after: 'Aston Martin Valkyrie AMR Pro',
    desc: 'Screaming V12 Le Mans hyper-prototype with dorsal aero fin and unmatched downforce.'
  },
  {
    id: 'colossus_truck',
    name: 'Colossus 18-Wheeler',
    category: 'Secret Heavy Rig',
    group: 'special',
    price: 0,
    secretUnlock: 'crash_streak_3',
    unlockHint: 'Crash 3 times in a row to unlock',
    archetype: 'big_rig',
    baseTopSpeedKmh: 215,
    baseAccel: 3.6,
    baseBrake: 13.8,
    baseGrip: 1.05,
    weatherGrip: 1.32,
    durability: 3.20,
    engineTone: 'diesel_v8',
    hornType: 'airhorn',
    turboLevel: 1.05,
    defaultColor: 0xb91c1c,
    maxCapKmh: 310,
    after: 'Peterbilt 379',
    desc: '15.4-meter armored freight juggernaut with twin smoke stacks and thunderous air horn. Earned only by surviving 3 straight crashes.'
  }
];

/** For a while five cars were also sold as a manual, as cars of their own. Whoever bought one has the car itself now. */
export const MANUAL_VERSIONS: Readonly<Record<string, { car: string; price: number }>> = {
  jdm_coupe_manual: { car: 'jdm_coupe', price: 9800 },
  m_coupe_manual: { car: 'm_coupe', price: 13000 },
  drift_s15_manual: { car: 'drift_s15', price: 14100 },
  celestia_turbo_manual: { car: 'celestia_turbo', price: 19500 },
  m5_v8_manual: { car: 'm5_v8', price: 22800 }
};

export const UPGRADE_DEFS: Record<UpgradeKey, UpgradeDef> = {
  engine: {
    key: 'engine',
    label: 'Engine Tune',
    category: 'Powertrain',
    costs: [0, 650, 1600, 3400, 6800],
    effectText: '+3.5% Accel & +4.5% Top Speed per level'
  },
  turbo: {
    key: 'turbo',
    label: 'Twin-Turbo Kit',
    category: 'Powertrain',
    costs: [0, 750, 1800, 3800, 7500],
    effectText: '+2.8% Accel, +2% Top Speed & faster spool'
  },
  exhaust: {
    key: 'exhaust',
    label: 'Titanium Exhaust',
    category: 'Powertrain',
    costs: [0, 550, 1350, 2800, 5600],
    effectText: '+3% Top Speed, +3% High-RPM pull & richer note'
  },
  transmission: {
    key: 'transmission',
    label: 'Drivetrain & Gearbox',
    category: 'Powertrain',
    costs: [0, 600, 1500, 3100, 6200],
    effectText: 'Faster shifts, and up to 8 gears (6 with the manual gearbox)'
  },
  brakes: {
    key: 'brakes',
    label: 'Carbon Brakes',
    category: 'Handling',
    costs: [0, 500, 1250, 2600, 5200],
    effectText: '+8% Braking & wet/snow stop control'
  },
  tires: {
    key: 'tires',
    label: 'All-Season Tires',
    category: 'Handling',
    costs: [0, 550, 1400, 2900, 5800],
    effectText: '+6% Grip & +9% Rain/Snow traction'
  },
  aero: {
    key: 'aero',
    label: 'Aero & Suspension',
    category: 'Handling',
    costs: [0, 550, 1450, 3100, 6200],
    effectText: '+5% High-speed grip & reduced body roll'
  },
  weight: {
    key: 'weight',
    label: 'Weight Reduction',
    category: 'Handling',
    costs: [0, 600, 1500, 3200, 6500],
    effectText: '+2.2% Accel, +4% Brakes & +5% Steering response'
  },
  chassis: {
    key: 'chassis',
    label: 'Reinforced Chassis',
    category: 'Chassis & Tech',
    costs: [0, 450, 1150, 2400, 4800],
    effectText: '-11% Impact damage & scrape speed loss'
  },
  ecu: {
    key: 'ecu',
    label: 'Pro ECU & Telemetry',
    category: 'Chassis & Tech',
    costs: [0, 700, 1750, 3600, 7200],
    effectText: '+12% Cash earnings, +15% Faster streak & +1.2% Accel'
  }
};

export const PAINT_SWATCHES = [
  { name: 'Glacier White', hex: 0xf1f5f9 },
  { name: 'Liquid Silver', hex: 0xcbd5e1 },
  { name: 'Cobalt Blue', hex: 0x2563eb },
  { name: 'Electric Cyan', hex: 0x06b6d4 },
  { name: 'Crimson Red', hex: 0xb91c1c },
  { name: 'Solar Orange', hex: 0xea580c },
  { name: 'Sunset Amber', hex: 0xf59e0b },
  { name: 'Emerald Sage', hex: 0x0f766e },
  { name: 'Racing Green', hex: 0x15803d },
  { name: 'Royal Violet', hex: 0x7c3aed },
  { name: 'Gunmetal Gray', hex: 0x334155 },
  { name: 'Midnight Black', hex: 0x181c24 },
  { name: 'Deep Marina Blue', hex: 0x0d3fa6 },
  { name: 'Racing Blue', hex: 0x2f7fc4 },
  { name: 'Estoril Teal', hex: 0x0e7490 },
  { name: 'Candy Pink', hex: 0xdb2777 },
  { name: 'Bordeaux', hex: 0x5b0f1c },
  { name: 'Signal Yellow', hex: 0xfacc15 },
  { name: 'Lime', hex: 0x84cc16 },
  { name: 'Army Olive', hex: 0x4d5a34 },
  { name: 'Champagne', hex: 0xb7a27c },
  { name: 'Copper', hex: 0x9a4a1c },
  { name: 'Nardo Grey', hex: 0x7d8488 }
];

export const MAX_UPGRADE_LEVEL = 4;

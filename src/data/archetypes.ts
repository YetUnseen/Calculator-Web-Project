export type ArchetypeId =
  | 'corolla' | 'super_saloon' | 'stern_coupe' | 'sport_saloon' | 'player_gt' | 'rally_hatch' | 'sport_pickup' | 'sport_suv' | 'gt_v8' | 'supercar' | 'gt3' | 'jdm_coupe'
  | 'muscle' | 'hypercar' | 'prototype' | 'ev_hyper' | 'drift_coupe' | 'big_rig' | 'hatchback' | 'sedan'
  | 'wagon' | 'suv' | 'coupe' | 'pickup' | 'van' | 'taxi' | 'semi' | 'bus' | 'city_bus' | 'red_bus' | 'west_bus' | 'long_bus' | 'double_bus' | 'west_double_bus' | 'police'
  | 'sahin' | 'supra';

/** Size on the road, in metres, and the speeds traffic of this kind drives at. */
export interface Archetype {
  id: ArchetypeId;
  label: string;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelWidth: number;
  clearance: number;
  minSpeedKmh: number;
  maxSpeedKmh: number;
}

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  corolla: {
    id: 'corolla',
    label: 'Corolla Touring',
    length: 4.63,
    width: 1.78,
    height: 1.435,
    wheelRadius: 0.317,
    wheelWidth: 0.225,
    clearance: 0.15,
    minSpeedKmh: 0,
    maxSpeedKmh: 280
  },
  player_gt: {
    id: 'player_gt',
    label: 'Apex GT Sedan',
    length: 4.671,
    width: 1.877,
    height: 1.424,
    wheelRadius: 0.34,
    wheelWidth: 0.265,
    clearance: 0.125,
    minSpeedKmh: 0,
    maxSpeedKmh: 280
  },
  super_saloon: {
    id: 'super_saloon',
    label: 'Bavaria V8 Saloon',
    length: 4.91,
    width: 1.891,
    height: 1.456,
    wheelRadius: 0.345,
    wheelWidth: 0.28,
    clearance: 0.13,
    minSpeedKmh: 0,
    maxSpeedKmh: 300
  },
  stern_coupe: {
    id: 'stern_coupe',
    label: 'Stern V8 Coupe',
    length: 4.751,
    width: 1.877,
    height: 1.401,
    wheelRadius: 0.338,
    wheelWidth: 0.265,
    clearance: 0.12,
    minSpeedKmh: 0,
    maxSpeedKmh: 300
  },
  sport_saloon: {
    id: 'sport_saloon',
    label: 'Bavaria 3 M Sport',
    length: 4.713,
    width: 1.827,
    height: 1.44,
    wheelRadius: 0.335,
    wheelWidth: 0.24,
    clearance: 0.125,
    minSpeedKmh: 0,
    maxSpeedKmh: 300
  },
  rally_hatch: {
    id: 'rally_hatch',
    label: 'Stratos WRC Hatch',
    length: 4.402,
    width: 1.842,
    height: 1.497,
    wheelRadius: 0.333,
    wheelWidth: 0.245,
    clearance: 0.13,
    minSpeedKmh: 0,
    maxSpeedKmh: 285
  },
  sport_pickup: {
    id: 'sport_pickup',
    label: 'Raptor SVT Street',
    length: 5.75,
    width: 2.12,
    height: 1.98,
    wheelRadius: 0.455,
    wheelWidth: 0.32,
    clearance: 0.31,
    minSpeedKmh: 0,
    maxSpeedKmh: 310
  },
  sport_suv: {
    id: 'sport_suv',
    label: 'Kodiak Trackhawk SUV',
    length: 4.822,
    width: 1.943,
    height: 1.725,
    wheelRadius: 0.378,
    wheelWidth: 0.29,
    clearance: 0.2,
    minSpeedKmh: 0,
    maxSpeedKmh: 330
  },
  gt_v8: {
    id: 'gt_v8',
    label: 'Valkyrie GT V8',
    length: 4.546,
    width: 1.939,
    height: 1.288,
    wheelRadius: 0.342,
    wheelWidth: 0.29,
    clearance: 0.115,
    minSpeedKmh: 0,
    maxSpeedKmh: 330
  },
  supercar: {
    id: 'supercar',
    label: 'Hyperion Stradale',
    length: 4.459,
    width: 1.924,
    height: 1.165,
    wheelRadius: 0.348,
    wheelWidth: 0.29,
    clearance: 0.11,
    minSpeedKmh: 0,
    maxSpeedKmh: 370
  },
  gt3: {
    id: 'gt3',
    label: 'Corsa GT3 RS',
    length: 4.572,
    width: 1.9,
    height: 1.322,
    wheelRadius: 0.35,
    wheelWidth: 0.3,
    clearance: 0.105,
    minSpeedKmh: 0,
    maxSpeedKmh: 440
  },
  jdm_coupe: {
    id: 'jdm_coupe',
    label: 'Skyline R-Spec',
    length: 4.6,
    width: 1.785,
    height: 1.36,
    wheelRadius: 0.33,
    wheelWidth: 0.25,
    clearance: 0.13,
    minSpeedKmh: 0,
    maxSpeedKmh: 340
  },
  muscle: {
    id: 'muscle',
    label: 'Titan V8 Muscle',
    length: 4.811,
    width: 1.941,
    height: 1.379,
    wheelRadius: 0.353,
    wheelWidth: 0.3,
    clearance: 0.12,
    minSpeedKmh: 0,
    maxSpeedKmh: 360
  },
  hypercar: {
    id: 'hypercar',
    label: 'Aether RS Hyper',
    length: 4.293,
    width: 1.996,
    height: 1.12,
    wheelRadius: 0.352,
    wheelWidth: 0.3,
    clearance: 0.1,
    minSpeedKmh: 0,
    maxSpeedKmh: 480
  },
  prototype: {
    id: 'prototype',
    label: 'Valkyrie AMR-Pro',
    length: 4.9,
    width: 2.0,
    height: 1.07,
    wheelRadius: 0.352,
    wheelWidth: 0.32,
    clearance: 0.09,
    minSpeedKmh: 0,
    maxSpeedKmh: 460
  },
  ev_hyper: {
    id: 'ev_hyper',
    label: 'Volt Plaid GT',
    length: 4.97,
    width: 1.964,
    height: 1.431,
    wheelRadius: 0.355,
    wheelWidth: 0.28,
    clearance: 0.125,
    minSpeedKmh: 0,
    maxSpeedKmh: 380
  },
  drift_coupe: {
    id: 'drift_coupe',
    label: 'Silvia S-Spec',
    length: 4.445,
    width: 1.8,
    height: 1.27,
    wheelRadius: 0.318,
    wheelWidth: 0.265,
    clearance: 0.1,
    minSpeedKmh: 0,
    maxSpeedKmh: 340
  },
  big_rig: {
    id: 'big_rig',
    label: 'Colossus 18-Wheeler',
    length: 15.40,
    width: 2.55,
    height: 3.85,
    wheelRadius: 0.54,
    wheelWidth: 0.34,
    clearance: 0.42,
    minSpeedKmh: 0,
    maxSpeedKmh: 310
  },
  hatchback: {
    id: 'hatchback',
    label: 'Compact Hatchback',
    length: 4.10,
    width: 1.78,
    height: 1.46,
    wheelRadius: 0.31,
    wheelWidth: 0.21,
    clearance: 0.16,
    minSpeedKmh: 82,
    maxSpeedKmh: 118
  },
  sedan: {
    id: 'sedan',
    label: 'Midsize Sedan',
    length: 4.65,
    width: 1.84,
    height: 1.44,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    clearance: 0.16,
    minSpeedKmh: 88,
    maxSpeedKmh: 132
  },
  wagon: {
    id: 'wagon',
    label: 'Touring Wagon',
    length: 4.71,
    width: 1.83,
    height: 1.469,
    wheelRadius: 0.323,
    wheelWidth: 0.235,
    clearance: 0.14,
    minSpeedKmh: 90,
    maxSpeedKmh: 134
  },
  suv: {
    id: 'suv',
    label: 'Crossover SUV',
    length: 4.82,
    width: 1.94,
    height: 1.72,
    wheelRadius: 0.38,
    wheelWidth: 0.25,
    clearance: 0.22,
    minSpeedKmh: 86,
    maxSpeedKmh: 128
  },
  coupe: {
    id: 'coupe',
    label: 'Sport Coupe',
    length: 4.492,
    width: 1.78,
    height: 1.372,
    wheelRadius: 0.327,
    wheelWidth: 0.25,
    clearance: 0.12,
    minSpeedKmh: 102,
    maxSpeedKmh: 142
  },
  pickup: {
    id: 'pickup',
    label: 'Pickup Truck',
    length: 5.38,
    width: 2.00,
    height: 1.82,
    wheelRadius: 0.40,
    wheelWidth: 0.26,
    clearance: 0.25,
    minSpeedKmh: 78,
    maxSpeedKmh: 112
  },
  van: {
    id: 'van',
    label: 'Delivery Van',
    length: 6.35,
    width: 2.16,
    height: 2.52,
    wheelRadius: 0.41,
    wheelWidth: 0.27,
    clearance: 0.25,
    minSpeedKmh: 74,
    maxSpeedKmh: 98
  },
  taxi: {
    id: 'taxi',
    label: 'City Cab',
    length: 4.66,
    width: 1.84,
    height: 1.46,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    clearance: 0.16,
    minSpeedKmh: 86,
    maxSpeedKmh: 122
  },
  semi: {
    id: 'semi',
    label: 'Freight Semi-Truck',
    length: 12.20,
    width: 2.42,
    height: 3.45,
    wheelRadius: 0.50,
    wheelWidth: 0.30,
    clearance: 0.36,
    minSpeedKmh: 68,
    maxSpeedKmh: 90
  },
  bus: {
    id: 'bus',
    label: 'Highway Coach',
    length: 11.40,
    width: 2.45,
    height: 3.30,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  // The buses of the city; `buses.ts` says where each of them runs
  city_bus: {
    id: 'city_bus',
    label: 'City Bus',
    length: 11.40,
    width: 2.45,
    height: 3.30,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  red_bus: {
    id: 'red_bus',
    label: 'Electric City Bus',
    length: 12.00,
    width: 2.50,
    height: 3.25,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  west_bus: {
    id: 'west_bus',
    label: 'City Bus',
    length: 11.40,
    width: 2.45,
    height: 3.30,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  long_bus: {
    id: 'long_bus',
    label: 'Articulated Bus',
    length: 17.90,
    width: 2.50,
    height: 3.25,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  double_bus: {
    id: 'double_bus',
    label: 'Double-Decker',
    length: 12.60,
    width: 2.50,
    height: 4.10,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  west_double_bus: {
    id: 'west_double_bus',
    label: 'Double-Decker',
    length: 12.60,
    width: 2.50,
    height: 4.10,
    wheelRadius: 0.48,
    wheelWidth: 0.30,
    clearance: 0.34,
    minSpeedKmh: 72,
    maxSpeedKmh: 94
  },
  police: {
    id: 'police',
    label: 'Highway Patrol',
    length: 5.04,
    width: 1.905,
    height: 1.479,
    wheelRadius: 0.35,
    wheelWidth: 0.25,
    clearance: 0.14,
    minSpeedKmh: 98,
    maxSpeedKmh: 132
  },
  // New ones at the end: rooms send a car's place in this list
  sahin: {
    id: 'sahin',
    label: 'Atmaca 1600 SL',
    length: 4.262,
    width: 1.65,
    height: 1.411,
    wheelRadius: 0.292,
    wheelWidth: 0.17,
    clearance: 0.15,
    minSpeedKmh: 0,
    maxSpeedKmh: 240
  },
  supra: {
    id: 'supra',
    label: 'Celestia 3.0 Turbo',
    length: 4.379,
    width: 1.854,
    height: 1.292,
    wheelRadius: 0.338,
    wheelWidth: 0.275,
    clearance: 0.115,
    minSpeedKmh: 0,
    maxSpeedKmh: 240
  }
};

export const EVERYDAY_PALETTE = [
  0xf1f5f9,
  0xcbd5e1,
  0x64748b,
  0x334155,
  0x1e293b,
  0x1d4ed8,
  0x1e3a5f,
  0x991b1b,
  0x14532d,
  0x78350f,
  0x0f766e,
  0x475569
];

export const VAN_PALETTE = [0xf8fafc, 0xe2e8f0, 0xfef3c7, 0xdbeafe, 0x475569];
export const TRAILER_PALETTE = [0xf8fafc, 0xe2e8f0, 0xdbeafe, 0xcbd5e1, 0xf1f5f9];
export const BUS_PALETTE = [0xf8fafc, 0x1e3a8a, 0x0f766e, 0x475569, 0x7c2d12];

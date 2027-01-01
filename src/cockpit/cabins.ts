import type { ArchetypeId } from '../data/archetypes';
import type { Gearbox } from '../data/cars';

/** Colours of the instruments. */
export interface ClusterStyle {
  /** Face and marks of the dials, their needles, and the colour that stands out. */
  face: string;
  ink: string;
  needle: string;
  accent: string;
  /** Older cars only ever had needles. */
  analog?: boolean;
  /** The rev counter stands in the middle and is the biggest. */
  centre?: boolean;
}

/** The middles of steering wheels, each after a kind of car. */
export type WheelCentre = 'daily' | 'm' | 'm46' | 'stern' | 'skyline' | 'deep' | 'pickup' | 'muscle' | 'super' | 'gt3' | 'yoke' | 'race' | 'old' | 'lorry';

/** What stands one below the other in the middle of a dash. */
export type StackItem = 'screen' | 'vents' | 'climate' | 'keys' | 'radio' | 'tray';

/** The shape of a dashboard. */
export interface Board {
  /** The cover over the instruments: round, flat with round corners, square, or none where a screen stands free. */
  hood: 'arch' | 'brow' | 'box' | 'none';
  /** Half its width, and its height. */
  cover: readonly [number, number];
  /** It runs on over the screen in the middle. */
  wide?: boolean;
  /** How far the middle is turned to the driver. */
  lean: number;
  /** Leather with seams over the top. */
  stitched?: boolean;
  stack: readonly StackItem[];
}

/** How the inside of a car is laid out, after the car it is modelled on. */
export interface CabinDesign {
  leather: number;
  /** Second colour of the seats: their middle. */
  insert: number;
  lining: number;
  stitch: number;
  /** Top of the dashboard. */
  dash: number;
  /** Its lower half, where that has another colour. */
  lower?: number;
  accent: 'carbon' | 'wood' | 'metal' | 'gloss' | 'colour';
  accentColor?: number;
  /** The screen in the middle: standing on the dash, or set into it below the vents. */
  screen: { form: 'float' | 'set'; w: number; x?: number; up?: number; turn?: number };
  vents: 'slots' | 'round' | 'band' | 'hex';
  wheel: {
    form: 'round' | 'flat' | 'yoke' | 'square';
    spokes: 2 | 3 | 4;
    r?: number;
    color?: number;
    metal?: number;
    /** Half the thickness of the rim: old cars have thin ones. */
    thick?: number;
    /** Which of the centres modelled in Blender it has. */
    centre?: WheelCentre;
    /** Colour of a mark at the top of the rim. */
    mark?: number;
    suede?: boolean;
  };
  lever: 'stick' | 'selector' | 'pistol' | 'none';
  /** Behind the wheel, for shifting without a stick. */
  paddles?: boolean;
  handbrake?: boolean;
  /** Small round gauges on top of the dashboard. */
  pods?: number;
  seats: 'comfort' | 'sport' | 'bucket';
  /** How far behind the top of the windscreen the driver sits, if not where the roof's edge is seen best. */
  seat?: number;
  belts?: number;
  cage?: boolean;
  cluster: ClusterStyle;
  board?: Partial<Board>;
  /** When the car was made, if long ago: older ones have no camera behind the glass, and cranks for the windows. */
  year?: number;
}

const BLACK = 0x17181a, TAN = 0x7a4a2a, RED = 0x5a0f0d;
const MODERN: ClusterStyle = { face: '#0b0e12', ink: '#f2f5f7', needle: '#ff5a3c', accent: '#4aa8ff' };

const PLAIN: CabinDesign = {
  leather: 0x2b2d30, insert: 0x3a3d41, lining: 0x86837c, stitch: 0x9b9184, dash: 0x1a1b1d, accent: 'metal',
  screen: { form: 'float', w: 0.27 }, vents: 'slots', wheel: { form: 'round', spokes: 3, thick: 0.0145 }, lever: 'selector', seats: 'comfort', cluster: MODERN
};

const CABINS: Partial<Record<ArchetypeId, CabinDesign>> = {
  // Toyota Corolla: a wide pad of a dash with the screen standing on it
  corolla: { ...PLAIN, leather: 0x232529, insert: 0x34383d, lining: 0x9c9990, stitch: 0x8e9aa6, accent: 'gloss', screen: { form: 'float', w: 0.235, up: 0.045, turn: 0 }, handbrake: false },
  // BMW M3 F80: screen turned away from no one, carbon trim, thick wheel
  player_gt: {
    ...PLAIN, leather: 0x8a4a22, insert: 0x8a4a22, lining: 0x1f2023, stitch: 0x1a1a1a, accent: 'carbon', screen: { form: 'float', w: 0.25, up: 0.03, turn: -0.06 },
    wheel: { form: 'round', spokes: 3, r: 0.185, thick: 0.0175, centre: 'm' }, lever: 'pistol', seats: 'sport', board: { lean: 0.08 }, cluster: { face: '#0b0c0e', ink: '#f4f4f0', needle: '#ff5a1f', accent: '#ff7a2a' }
  },
  // BMW M5 F10: the wide screen set into the dash, black leather, aluminium
  super_saloon: {
    ...PLAIN, leather: 0x1b1c1f, insert: 0x222428, lining: 0x232427, stitch: 0x8f949a, accent: 'metal', accentColor: 0x6d7277, screen: { form: 'set', w: 0.27 },
    wheel: { form: 'round', spokes: 3, r: 0.187, thick: 0.0172, centre: 'm' }, lever: 'selector', seats: 'sport', board: { hood: 'brow', wide: true, lean: 0.1, stack: ['vents', 'keys', 'climate', 'tray'] }, cluster: { face: '#0b0c0e', ink: '#f4f4f0', needle: '#ff5a1f', accent: '#ff8a3a', analog: true }
  },
  // Mercedes C-Class Coupe: round vents over a sweeping console, a free-standing tablet
  stern_coupe: {
    ...PLAIN, leather: 0x1a1a1c, insert: 0x26262a, lining: 0x1c1d1f, stitch: 0xb9bdc2, accent: 'gloss', screen: { form: 'float', w: 0.215, up: 0.055, turn: 0 }, vents: 'round',
    wheel: { form: 'flat', spokes: 3, r: 0.184, thick: 0.0168, centre: 'stern' }, lever: 'none', seats: 'sport', cluster: { face: '#0a0a0b', ink: '#ffffff', needle: '#ff3b30', accent: '#ffcf3a', analog: true }
  },
  // BMW 3 Series of 2025: the curved display, hardly a button
  sport_saloon: {
    ...PLAIN, leather: 0x7a4a2c, insert: 0x7a4a2c, lining: 0x2a2b2e, stitch: 0x2a2a2a, accent: 'carbon', screen: { form: 'float', w: 0.34, up: 0.0, turn: -0.09 }, vents: 'band',
    wheel: { form: 'flat', spokes: 3, r: 0.184, thick: 0.0172, centre: 'm', mark: 0xb02a20 }, lever: 'none', seats: 'sport', board: { hood: 'none', lean: 0.1, stack: ['climate', 'keys', 'tray'] }, cluster: { face: '#07090d', ink: '#eef3f8', needle: '#ff4a3a', accent: '#4aa8ff' }
  },
  // Ford Focus RS: blue stitches and three gauges on the dash
  rally_hatch: {
    ...PLAIN, leather: 0x1a1b1e, insert: 0x24272c, lining: 0x55585c, stitch: 0x2f7df0, accent: 'gloss', screen: { form: 'set', w: 0.225 }, pods: 3,
    wheel: { form: 'flat', spokes: 3, thick: 0.0165, centre: 'daily' }, lever: 'stick', handbrake: true, seats: 'bucket', cluster: { face: '#0a0d12', ink: '#eef4ff', needle: '#4aa8ff', accent: '#4aa8ff' }
  },
  // Volvo V70 R: blue-faced dials and light leather
  wagon: {
    ...PLAIN, leather: 0x9c7650, insert: 0x9c7650, lining: 0xa39d92, stitch: 0x5e4630, dash: 0x202226, screen: { form: 'set', w: 0.2 }, wheel: { form: 'round', spokes: 3, r: 0.187, centre: 'daily', metal: 0xa9b0b5 },
    lever: 'stick', handbrake: true, seats: 'sport', year: 2004, cluster: { face: '#123a6b', ink: '#f4f7fa', needle: '#ffffff', accent: '#7ec0ff', analog: true }
  },
  // Nissan Skyline GT-R R34: its display of boost and temperatures on top of the middle
  jdm_coupe: {
    ...PLAIN, leather: 0x1b1c1f, insert: 0x3b3e44, lining: 0x4b4d50, stitch: 0xa4a9af, accent: 'metal', accentColor: 0x3c4045, screen: { form: 'float', w: 0.19, x: 0, up: -0.005, turn: -0.12 },
    wheel: { form: 'round', spokes: 3, r: 0.187, centre: 'skyline' }, lever: 'stick', handbrake: true, seats: 'bucket',
    board: { hood: 'brow', lean: 0.16, stack: ['vents', 'radio', 'climate'] }, year: 1999, cluster: { face: '#0c0c0d', ink: '#f6f6f2', needle: '#ff3b26', accent: '#ff5a3c', analog: true, centre: true }
  },
  // Ford F-150 Raptor R
  sport_pickup: {
    ...PLAIN, leather: 0x1a1c1f, insert: 0x2a2d31, lining: 0x5a5d60, stitch: 0xd1661f, accent: 'carbon', screen: { form: 'set', w: 0.3 }, vents: 'slots',
    wheel: { form: 'round', spokes: 4, r: 0.192, thick: 0.0165, centre: 'pickup', mark: 0xc8501a }, lever: 'pistol', seats: 'sport', board: { hood: 'box', cover: [0.215, 0.106], lean: 0, stack: ['screen', 'climate', 'keys', 'tray'] }, cluster: { ...MODERN, accent: '#ff8a2a', needle: '#ff8a2a' }
  },
  // BMW M3 E46: everything leans towards the driver
  coupe: {
    ...PLAIN, leather: 0x6a1512, insert: 0x6a1512, lining: 0x2a2b2e, stitch: 0x1c1c1c, accent: 'metal', accentColor: 0x8d9398, screen: { form: 'set', w: 0.19 },
    wheel: { form: 'round', spokes: 3, r: 0.186, thick: 0.0162, centre: 'm46' }, lever: 'stick', handbrake: true, seats: 'sport',
    board: { lean: 0.16, stack: ['vents', 'screen', 'climate'] }, year: 2003, cluster: { face: '#c9cdd0', ink: '#14171a', needle: '#e2231a', accent: '#ff5a2a', analog: true }
  },
  // Nissan Silvia S15: boost gauge, bucket seats
  drift_coupe: {
    ...PLAIN, leather: 0x15161a, insert: 0x8a1f24, lining: 0x3b3d40, stitch: 0xc7332b, accent: 'metal', accentColor: 0x51565c, screen: { form: 'set', w: 0.18 }, pods: 2,
    wheel: { form: 'round', spokes: 3, r: 0.172, metal: 0x1b1d20, centre: 'deep', suede: true, mark: 0xd8b400 }, lever: 'stick', handbrake: true, seats: 'bucket', belts: 0xc01818,
    year: 1999, cluster: { face: '#0c0c0d', ink: '#ffe9d8', needle: '#ff4a26', accent: '#ff6a3c', analog: true, centre: true }
  },
  // Jeep Grand Cherokee Trackhawk
  sport_suv: {
    ...PLAIN, leather: 0x4a100e, insert: 0x4a100e, lining: 0x2f3033, stitch: 0xb9b9b9, accent: 'carbon', screen: { form: 'set', w: 0.24 }, wheel: { form: 'flat', spokes: 3, r: 0.19, thick: 0.0168, centre: 'muscle' },
    lever: 'pistol', seats: 'sport', cluster: { ...MODERN, accent: '#ff4a3d' }
  },
  // Ford Mustang Shelby GT500: round vents, two brows, gauges over the middle
  muscle: {
    ...PLAIN, leather: 0x17181b, insert: 0x26282c, lining: 0x1d1e21, stitch: 0xc9402f, accent: 'carbon', screen: { form: 'set', w: 0.235 }, vents: 'round', pods: 2,
    wheel: { form: 'flat', spokes: 3, r: 0.186, thick: 0.0165, centre: 'muscle', suede: true, mark: 0xb02018 }, lever: 'none', seats: 'sport', board: { hood: 'brow', lean: 0 }, cluster: { ...MODERN, needle: '#ff4a3d', accent: '#ff4a3d' }
  },
  // Mercedes-AMG GT: four round vents, high console
  gt_v8: {
    ...PLAIN, leather: RED, insert: RED, lining: 0x17181a, stitch: 0x18181a, accent: 'gloss', screen: { form: 'float', w: 0.23, up: 0.05, turn: 0 }, vents: 'round',
    wheel: { form: 'flat', spokes: 3, r: 0.184, thick: 0.0168, centre: 'stern' }, lever: 'none', seats: 'sport', cluster: { ...MODERN, needle: '#ffcf3a', accent: '#ffcf3a' }
  },
  // Dodge Charger Pursuit
  police: {
    ...PLAIN, leather: 0x1c1d20, insert: 0x26282c, lining: 0x86857f, stitch: 0x44474b, accent: 'gloss', screen: { form: 'set', w: 0.25 },
    wheel: { form: 'round', spokes: 3, r: 0.19, centre: 'muscle' }, lever: 'pistol', seats: 'comfort', cluster: { ...MODERN, needle: '#ff4a3d' }
  },
  // Lamborghini Huracan: six-sided vents, start button under a flap
  supercar: {
    ...PLAIN, leather: BLACK, insert: 0xc4700f, lining: 0x141517, stitch: 0xe08a1a, accent: 'carbon', screen: { form: 'set', w: 0.22 }, vents: 'hex',
    wheel: { form: 'flat', spokes: 3, r: 0.178, thick: 0.0165, centre: 'super', suede: true }, lever: 'none', seats: 'bucket', board: { hood: 'brow', cover: [0.2, 0.108], lean: 0, stack: ['vents', 'screen', 'keys', 'climate'] }, cluster: { face: '#08090b', ink: '#f4f6f8', needle: '#ff8a1a', accent: '#ffb01a', centre: true }
  },
  // Tesla Model S Plaid: the yoke, one wide screen, hardly a button
  ev_hyper: {
    ...PLAIN, leather: 0xc9c5bc, insert: 0xc9c5bc, lining: 0xa8a59d, stitch: 0xffffff, dash: 0x1c1d1f, lower: 0xb9b5ac, accent: 'wood', screen: { form: 'float', w: 0.36, up: -0.12, turn: -0.03 },
    vents: 'band', wheel: { form: 'yoke', spokes: 3, r: 0.18, thick: 0.0165, centre: 'yoke' }, lever: 'none', seats: 'sport', board: { hood: 'none', lean: 0, stack: ['tray'] }, cluster: { ...MODERN, accent: '#e9eef2', needle: '#e9eef2' }
  },
  // Porsche 911 GT3 RS: rev counter in the middle, cage behind the seats
  gt3: {
    ...PLAIN, leather: BLACK, insert: 0x24262a, lining: 0x141517, stitch: 0xe2261c, accent: 'carbon', screen: { form: 'set', w: 0.24 }, vents: 'band',
    wheel: { form: 'round', spokes: 3, r: 0.18, color: 0x1c1d20, thick: 0.0165, centre: 'gt3', suede: true, mark: 0xe0c020 }, lever: 'selector', seats: 'bucket', belts: 0xc01818, cage: true,
    board: { hood: 'brow', cover: [0.215, 0.1], lean: 0, stack: ['screen', 'keys', 'climate'] }, cluster: { face: '#08090a', ink: '#ffffff', needle: '#ffe14a', accent: '#ffe14a', centre: true }
  },
  // Koenigsegg Agera RS
  hypercar: {
    ...PLAIN, leather: 0x1a2a44, insert: 0x10131a, lining: 0x16171a, stitch: 0x6fa8ff, lower: 0x1a2a44, accent: 'metal', accentColor: 0xb9bfc4, screen: { form: 'set', w: 0.2 }, vents: 'round',
    wheel: { form: 'flat', spokes: 3, r: 0.175, centre: 'super' }, lever: 'none', seats: 'bucket', cluster: { face: '#07090d', ink: '#e8f0ff', needle: '#6fa8ff', accent: '#6fa8ff', centre: true }
  },
  // Aston Martin Valkyrie AMR Pro: hardly a cabin at all, and a wheel like a race car's
  prototype: {
    ...PLAIN, leather: 0x121315, insert: 0x1c1e21, lining: 0x101113, stitch: 0xb8e02a, dash: 0x111214, accent: 'carbon', screen: { form: 'set', w: 0.18 }, vents: 'band',
    wheel: { form: 'square', spokes: 2, r: 0.158, centre: 'race', suede: true }, lever: 'none', seats: 'bucket', belts: 0xb8e02a, cage: true, board: { hood: 'none', lean: 0, stitched: false, stack: ['screen', 'keys'] }, cluster: { face: '#050607', ink: '#ffffff', needle: '#b8e02a', accent: '#b8e02a', centre: true }
  },
  // Peterbilt 379: wood, dials, and a big thin wheel
  big_rig: {
    ...PLAIN, leather: TAN, insert: 0x8f5a34, lining: 0x8a8172, stitch: 0xe0bd8c, lower: 0x5f3a22, accent: 'wood', screen: { form: 'set', w: 0.22 }, wheel: { form: 'round', spokes: 4, r: 0.225, metal: 0xc3cacf, thick: 0.0125, centre: 'lorry' },
    lever: 'stick', seats: 'comfort', board: { hood: 'box', cover: [0.22, 0.1], lean: 0.2, stitched: false, stack: ['vents', 'screen', 'radio'] }, year: 1996, cluster: { face: '#101010', ink: '#f7f1e0', needle: '#ff6a2a', accent: '#ffb02e', analog: true }
  },
  // Tofas Sahin: brown cloth, a plain plastic dash, a thin wheel and a long lever
  sahin: {
    ...PLAIN, leather: 0x3b322a, insert: 0x6a5642, lining: 0xa39a88, stitch: 0x2c251f, dash: 0x1b1a18, accent: 'gloss', screen: { form: 'set', w: 0.165 },
    wheel: { form: 'round', spokes: 2, r: 0.195, color: 0x151515, metal: 0x2a2b2d, thick: 0.0108, centre: 'old' }, lever: 'stick', handbrake: true, seats: 'comfort',
    board: { hood: 'box', cover: [0.212, 0.1], lean: 0, stitched: false, stack: ['vents', 'radio', 'screen'] }, year: 1988, cluster: { face: '#141413', ink: '#f1efe4', needle: '#ff7a2a', accent: '#ff9a3a', analog: true }
  },
  // Toyota GR Supra A90: a deep, narrow dash, the rev counter in the middle, red and black seats
  supra: {
    ...PLAIN, leather: 0x7c1418, insert: BLACK, lining: 0x1f2023, stitch: 0xc9ccd0, accent: 'carbon', screen: { form: 'float', w: 0.25, up: 0.015, turn: -0.04 },
    wheel: { form: 'round', spokes: 3, r: 0.184, thick: 0.017, centre: 'm' }, lever: 'selector', seats: 'sport', cluster: { face: '#08090b', ink: '#f2f4f6', needle: '#ff4a3a', accent: '#ff4a3a', centre: true }
  }
};

/** What a car looks like inside, with the lever that its gearbox needs. */
export function cabinOf(id: ArchetypeId, gearbox?: Gearbox): CabinDesign {
  const own = CABINS[id] ?? PLAIN, paddles = gearbox === 'PADDLES';
  // The lorry has its stick in any case
  if (!gearbox || id === 'big_rig') return own;
  return { ...own, paddles, lever: gearbox === 'MANUAL' ? 'stick' : own.lever === 'stick' ? 'selector' : own.lever };
}

/** The shape of a cabin's dashboard, as far as it is not said from what else is known. */
export const boardOf = ({ board, screen, seats }: CabinDesign): Board => ({
  hood: 'arch', cover: [0.205, 0.106], lean: 0.05, stitched: seats !== 'comfort',
  stack: screen.form === 'float' ? ['climate', 'keys', 'tray'] : ['screen', 'vents', 'climate', 'keys'], ...board
});

import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';

/** [share of the length from the front, share of the height or width] */
export type Curve = readonly (readonly [number, number])[];

export type HeadStyle = 'sweep' | 'slim' | 'round' | 'block' | 'quad' | 'blade' | 'hide';
export type TailStyle = 'bar' | 'round' | 'block' | 'upright' | 'slim' | 'three';
export type GrilleStyle = 'wide' | 'kidney' | 'mouth' | 'none' | 'truck' | 'hex';

/** The form of a body. Heights are shares of the whole height, lengths shares of the body's length. */
export interface Shape {
  /** Outline seen from the side, along the middle of the car. */
  top: Curve;
  /** The shoulder, where the lower body ends and the glass begins. */
  belt: Curve;
  /** Outline seen from above, as a share of half the width. */
  plan: Curve;
  /** Underside. */
  floor: Curve;
  /** How wide the roof is, compared to the body below it. */
  roof: number;
  /** Where glass begins and ends: foot of the windscreen, its top, top of the rear window, its foot. */
  cabin: readonly [number, number, number, number];
  /** Side windows, from front to back, as shares of the length. */
  windows: readonly (readonly [number, number])[];
  doors: readonly number[];
  axles: readonly number[];
  /** How much rounder the nose and tail are than a box, in metres. */
  nose: number;
  tail: number;
  /** How far the middle of the bumper is ahead of its corners. */
  bow: number;
  /** Leaning of the front: positive when the top lies further back. */
  rake: number;
  flare: number;
  waist: number;
  head: HeadStyle;
  /** Height of the lamps, and how far along the side they reach, in metres. */
  headAt: number;
  headWrap: number;
  tailLamp: TailStyle;
  tailAt: number;
  tailWrap: number;
  grille: GrilleStyle;
  livery?: 'police' | 'taxi' | 'coach' | 'cityBus' | 'freight';
  /** Metres from the front of the vehicle to the front and back of the body itself. */
  span?: readonly [number, number];
  /** The car's own height, where the vehicle is taller. */
  tall?: number;
  bed?: readonly [number, number];
  spoiler?: 'lip' | 'duck' | 'wing' | 'gt';
  sport?: boolean;
  exhausts: number;
  midEngine?: boolean;
}

const FLOOR: Curve = [[0, 1.5], [0.06, 1.12], [0.16, 1], [0.84, 1], [0.93, 1.2], [1, 1.9]];
const PLAN: Curve = [[0, 0.9], [0.06, 0.955], [0.17, 0.99], [0.34, 0.972], [0.6, 0.975], [0.79, 1], [0.92, 0.97], [1, 0.9]];
const PLAN_COKE: Curve = [[0, 0.88], [0.06, 0.945], [0.18, 0.99], [0.36, 0.945], [0.55, 0.945], [0.79, 1], [0.92, 0.98], [1, 0.92]];
const PLAN_BOX: Curve = [[0, 0.93], [0.05, 0.975], [0.15, 1], [0.85, 1], [0.96, 0.985], [1, 0.96]];

const sedan: Shape = {
  top: [[0, 0.5], [0.02, 0.53], [0.12, 0.605], [0.255, 0.672], [0.278, 0.688], [0.355, 0.845], [0.435, 0.962], [0.52, 1], [0.62, 0.995], [0.72, 0.94], [0.80, 0.84], [0.862, 0.752], [0.885, 0.742], [0.97, 0.73], [1, 0.69]],
  belt: [[0, 0.5], [0.05, 0.545], [0.2, 0.615], [0.3, 0.645], [0.6, 0.672], [0.85, 0.7], [1, 0.67]],
  plan: PLAN, floor: FLOOR, roof: 0.76,
  cabin: [0.268, 0.435, 0.695, 0.872],
  windows: [[0.31, 0.505], [0.52, 0.70], [0.712, 0.80]],
  doors: [0.292, 0.513, 0.72],
  axles: [0.19, 0.795],
  nose: 0.17, tail: 0.13, bow: 0.13, rake: 0.05, flare: 0.012, waist: 0.03,
  head: 'sweep', headAt: 0.49, headWrap: 0.42, tailLamp: 'bar', tailAt: 0.615, tailWrap: 0.3, grille: 'wide', exhausts: 2
};

const suv: Shape = {
  ...sedan,
  top: [[0, 0.56], [0.02, 0.585], [0.12, 0.635], [0.235, 0.672], [0.255, 0.69], [0.33, 0.865], [0.395, 0.965], [0.5, 1], [0.72, 0.99], [0.87, 0.955], [0.905, 0.93], [0.985, 0.64], [1, 0.58]],
  belt: [[0, 0.55], [0.05, 0.585], [0.2, 0.632], [0.3, 0.648], [0.6, 0.66], [0.9, 0.675], [1, 0.6]],
  plan: PLAN_BOX, roof: 0.8, cabin: [0.246, 0.392, 0.9, 0.978],
  windows: [[0.285, 0.475], [0.49, 0.685], [0.7, 0.86]],
  doors: [0.27, 0.482, 0.69], axles: [0.185, 0.785],
  nose: 0.14, tail: 0.1, bow: 0.1, rake: 0.05, flare: 0.022, waist: 0.026,
  head: 'slim', headAt: 0.52, headWrap: 0.36, tailLamp: 'bar', tailAt: 0.58, tailWrap: 0.34, grille: 'wide'
};

const coupe: Shape = {
  ...sedan,
  top: [[0, 0.46], [0.02, 0.5], [0.12, 0.6], [0.28, 0.682], [0.302, 0.698], [0.385, 0.86], [0.465, 0.968], [0.545, 1], [0.63, 0.988], [0.73, 0.915], [0.86, 0.772], [0.895, 0.752], [0.975, 0.745], [1, 0.7]],
  belt: [[0, 0.47], [0.05, 0.54], [0.2, 0.628], [0.33, 0.655], [0.6, 0.68], [0.82, 0.715], [1, 0.68]],
  plan: PLAN_COKE, roof: 0.74, cabin: [0.292, 0.465, 0.64, 0.872],
  windows: [[0.345, 0.6], [0.614, 0.745]], doors: [0.318, 0.607], axles: [0.185, 0.795],
  nose: 0.2, tail: 0.14, bow: 0.17, rake: 0.08, flare: 0.026, waist: 0.04, sport: true,
  head: 'slim', headAt: 0.485, headWrap: 0.5, tailLamp: 'slim', tailAt: 0.625, tailWrap: 0.34, spoiler: 'lip', exhausts: 2
};

const wedge: Shape = {
  ...coupe,
  top: [[0, 0.4], [0.02, 0.435], [0.08, 0.53], [0.17, 0.645], [0.205, 0.68], [0.235, 0.705], [0.33, 0.885], [0.425, 0.982], [0.49, 1], [0.58, 0.975], [0.72, 0.87], [0.88, 0.785], [0.975, 0.76], [1, 0.72]],
  belt: [[0, 0.4], [0.05, 0.49], [0.16, 0.655], [0.28, 0.68], [0.5, 0.7], [0.75, 0.76], [0.9, 0.745], [1, 0.7]],
  plan: [[0, 0.86], [0.06, 0.94], [0.17, 0.985], [0.36, 0.92], [0.52, 0.925], [0.76, 1], [0.92, 0.985], [1, 0.93]],
  roof: 0.66, cabin: [0.222, 0.425, 0.6, 0.83],
  windows: [[0.27, 0.565]], doors: [0.262, 0.575], axles: [0.182, 0.79],
  nose: 0.2, tail: 0.12, bow: 0.22, rake: 0.16, flare: 0.032, waist: 0.055,
  head: 'blade', headAt: 0.5, headWrap: 0.4, tailLamp: 'slim', tailAt: 0.65, tailWrap: 0.2, grille: 'none', spoiler: 'duck', exhausts: 4, midEngine: true
};

const pickup: Shape = {
  ...suv,
  top: [[0, 0.555], [0.02, 0.585], [0.12, 0.632], [0.225, 0.655], [0.243, 0.668], [0.305, 0.855], [0.36, 0.965], [0.44, 1], [0.53, 0.99], [0.565, 0.955], [0.592, 0.67], [0.612, 0.652], [0.98, 0.652], [1, 0.63]],
  belt: [[0, 0.55], [0.05, 0.582], [0.2, 0.622], [0.3, 0.638], [0.6, 0.642], [0.95, 0.644], [1, 0.62]],
  roof: 0.82, cabin: [0.234, 0.358, 0.562, 0.594],
  windows: [[0.272, 0.415], [0.428, 0.548]], doors: [0.255, 0.421, 0.565], axles: [0.17, 0.79], bed: [0.615, 0.985],
  nose: 0.11, tail: 0.06, bow: 0.07, rake: 0.03, flare: 0.03, waist: 0.02,
  head: 'block', headAt: 0.52, headWrap: 0.3, tailLamp: 'upright', tailAt: 0.52, tailWrap: 0.16, grille: 'truck', exhausts: 1
};

const van: Shape = {
  ...suv,
  top: [[0, 0.36], [0.02, 0.39], [0.09, 0.455], [0.128, 0.482], [0.142, 0.5], [0.2, 0.72], [0.262, 0.93], [0.32, 0.985], [0.45, 1], [0.94, 0.995], [0.985, 0.975], [1, 0.95]],
  belt: [[0, 0.36], [0.05, 0.41], [0.15, 0.475], [0.3, 0.49], [1, 0.49]],
  plan: PLAN_BOX, roof: 0.9, cabin: [0.136, 0.262, 1.2, 1.3],
  windows: [[0.168, 0.292]], doors: [0.152, 0.302, 0.52], axles: [0.155, 0.775],
  nose: 0.12, tail: 0.05, bow: 0.1, rake: 0.06, flare: 0.01, waist: 0.012,
  head: 'block', headAt: 0.345, headWrap: 0.35, tailLamp: 'upright', tailAt: 0.36, tailWrap: 0.1, grille: 'mouth', exhausts: 1
};

const coach: Shape = {
  ...van,
  top: [[0, 0.93], [0.012, 0.965], [0.05, 0.99], [0.1, 1], [0.95, 1], [0.99, 0.985], [1, 0.95]],
  belt: [[0, 0.42], [0.1, 0.435], [1, 0.435]],
  floor: [[0, 1.05], [0.08, 0.95], [0.92, 0.95], [1, 1.25]],
  plan: [[0, 0.95], [0.02, 0.99], [0.06, 1], [0.97, 1], [1, 0.97]],
  roof: 0.95, cabin: [0, 0.004, 0.996, 1],
  windows: [[0.03, 0.1], [0.108, 0.225], [0.233, 0.35], [0.358, 0.475], [0.483, 0.6], [0.608, 0.725], [0.733, 0.85], [0.858, 0.955]],
  doors: [0.028, 0.098], axles: [0.235, 0.755],
  nose: 0.12, tail: 0.1, bow: 0.12, rake: 0.16, flare: 0, waist: 0,
  head: 'slim', headAt: 0.22, headWrap: 0.28, tailLamp: 'upright', tailAt: 0.3, tailWrap: 0.08, grille: 'none', livery: 'coach', exhausts: 0
};

/** A low-floor bus with big windows, as in every Turkish city. */
const cityBus: Shape = {
  ...coach,
  belt: [[0, 0.34], [0.05, 0.36], [1, 0.36]],
  floor: [[0, 0.85], [0.08, 0.72], [0.92, 0.72], [1, 1.05]],
  roof: 0.96,
  windows: [[0.018, 0.085], [0.095, 0.235], [0.243, 0.39], [0.398, 0.545], [0.553, 0.7], [0.708, 0.84], [0.848, 0.965]],
  doors: [], axles: [0.225, 0.735], nose: 0.1, tail: 0.08, bow: 0.1, rake: 0.1,
  head: 'block', headAt: 0.2, headWrap: 0.16, tailAt: 0.27, livery: 'cityBus'
};

/** A European tractor unit: the driver sits over the engine. */
const cabOver: Shape = {
  ...coach,
  top: [[0, 0.8], [0.02, 0.83], [0.12, 0.93], [0.35, 0.99], [0.6, 1], [0.97, 1], [1, 0.98]],
  belt: [[0, 0.5], [0.1, 0.51], [1, 0.51]],
  floor: [[0, 0.9], [0.1, 0.85], [1, 0.95]],
  plan: [[0, 0.93], [0.06, 0.985], [0.2, 1], [1, 1]],
  roof: 0.93, cabin: [0, 0.012, 0.996, 1],
  windows: [[0.12, 0.56]], doors: [0.1, 0.6], axles: [0.56],
  nose: 0.16, tail: 0.03, bow: 0.12, rake: 0.12,
  head: 'block', headAt: 0.2, headWrap: 0.2, tailLamp: 'upright', grille: 'truck', livery: 'freight', span: [0, 2.35], tall: 3.35
};

/** An American one: long bonnet, sleeping cabin behind the seats. */
const longNose: Shape = {
  ...pickup,
  top: [[0, 0.5], [0.02, 0.52], [0.16, 0.555], [0.33, 0.6], [0.352, 0.615], [0.39, 0.74], [0.43, 0.835], [0.52, 0.93], [0.62, 0.985], [0.72, 1], [0.985, 1], [1, 0.98]],
  belt: [[0, 0.47], [0.1, 0.49], [0.33, 0.55], [0.45, 0.56], [1, 0.56]],
  floor: [[0, 0.95], [0.1, 0.95], [1, 1]],
  plan: [[0, 0.7], [0.03, 0.74], [0.2, 0.8], [0.36, 0.9], [0.44, 0.98], [1, 1]],
  roof: 0.93, cabin: [0.342, 0.432, 1.2, 1.3],
  windows: [[0.4, 0.545]], doors: [0.372, 0.565], axles: [0.16],
  bed: undefined, nose: 0.1, tail: 0.03, bow: 0.05, rake: 0.05, flare: 0.05, waist: 0,
  head: 'block', headAt: 0.33, headWrap: 0.3, tailLamp: 'upright', grille: 'truck', span: [0, 5.1], tall: 3.75, exhausts: 0
};

export const SHAPES: Record<ArchetypeId, Shape> = {
  sedan,
  taxi: { ...sedan, livery: 'taxi', head: 'block', tailLamp: 'block', headWrap: 0.3, exhausts: 1 },
  police: { ...sedan, livery: 'police', head: 'slim', grille: 'hex', flare: 0.018, sport: true },
  player_gt: { ...sedan, plan: PLAN_COKE, head: 'slim', grille: 'kidney', tailLamp: 'slim', flare: 0.024, waist: 0.038, spoiler: 'lip', sport: true, exhausts: 4, nose: 0.19, bow: 0.16 },
  ev_hyper: {
    ...sedan, roof: 0.72, plan: PLAN_COKE, head: 'blade', tailLamp: 'bar', grille: 'none', flare: 0.028, waist: 0.045, spoiler: 'duck', sport: true, exhausts: 0, nose: 0.24, bow: 0.18, rake: 0.1,
    top: [[0, 0.44], [0.02, 0.48], [0.1, 0.58], [0.215, 0.675], [0.24, 0.692], [0.335, 0.87], [0.43, 0.975], [0.51, 1], [0.6, 0.985], [0.72, 0.91], [0.89, 0.765], [0.975, 0.75], [1, 0.7]],
    cabin: [0.23, 0.43, 0.65, 0.88], windows: [[0.285, 0.5], [0.514, 0.7], [0.712, 0.77]], doors: [0.262, 0.507, 0.71]
  },
  hatchback: {
    ...sedan, head: 'round', tailLamp: 'upright', tailAt: 0.62, tailWrap: 0.22, grille: 'mouth', roof: 0.79, exhausts: 1, nose: 0.2, tail: 0.14,
    top: [[0, 0.5], [0.02, 0.54], [0.12, 0.62], [0.222, 0.678], [0.244, 0.696], [0.325, 0.86], [0.405, 0.965], [0.5, 1], [0.7, 0.985], [0.83, 0.945], [0.872, 0.915], [0.965, 0.68], [0.985, 0.63], [1, 0.57]],
    belt: [[0, 0.5], [0.05, 0.55], [0.2, 0.628], [0.3, 0.65], [0.6, 0.675], [0.88, 0.7], [1, 0.6]],
    cabin: [0.235, 0.405, 0.86, 0.962], windows: [[0.28, 0.49], [0.505, 0.7], [0.714, 0.8]], doors: [0.262, 0.498, 0.71], axles: [0.195, 0.81]
  },
  rally_hatch: {
    ...sedan, plan: PLAN_COKE, head: 'round', tailLamp: 'round', tailAt: 0.63, tailWrap: 0.1, grille: 'mouth', roof: 0.77, exhausts: 2, nose: 0.18, tail: 0.13, flare: 0.045, waist: 0.045, spoiler: 'wing', sport: true,
    top: [[0, 0.48], [0.02, 0.52], [0.12, 0.61], [0.232, 0.675], [0.254, 0.694], [0.335, 0.862], [0.415, 0.968], [0.5, 1], [0.68, 0.98], [0.82, 0.925], [0.862, 0.89], [0.96, 0.67], [0.985, 0.62], [1, 0.56]],
    belt: [[0, 0.48], [0.05, 0.545], [0.2, 0.628], [0.3, 0.655], [0.6, 0.685], [0.88, 0.71], [1, 0.6]],
    cabin: [0.244, 0.415, 0.85, 0.957], windows: [[0.295, 0.555], [0.57, 0.77]], doors: [0.27, 0.562], axles: [0.195, 0.805]
  },
  wagon: {
    ...sedan, roof: 0.78, tailLamp: 'upright', tailAt: 0.63, tailWrap: 0.3, head: 'slim', sport: true, grille: 'hex', flare: 0.02,
    top: [[0, 0.49], [0.02, 0.525], [0.12, 0.605], [0.245, 0.672], [0.268, 0.69], [0.345, 0.85], [0.42, 0.962], [0.52, 1], [0.72, 0.99], [0.87, 0.945], [0.905, 0.915], [0.978, 0.68], [0.99, 0.63], [1, 0.58]],
    cabin: [0.258, 0.42, 0.895, 0.972], windows: [[0.3, 0.49], [0.504, 0.68], [0.694, 0.86]], doors: [0.28, 0.497, 0.69]
  },
  suv,
  sport_suv: { ...suv, plan: PLAN, sport: true, head: 'slim', grille: 'hex', flare: 0.04, waist: 0.035, spoiler: 'lip', exhausts: 4, roof: 0.77 },
  coupe: { ...coupe, grille: 'kidney' },
  jdm_coupe: { ...coupe, head: 'block', headWrap: 0.36, tailLamp: 'round', tailWrap: 0.12, grille: 'mouth', spoiler: 'wing', flare: 0.036, nose: 0.15, bow: 0.12, rake: 0.05 },
  drift_coupe: { ...coupe, head: 'sweep', headWrap: 0.5, tailLamp: 'round', tailWrap: 0.16, grille: 'mouth', spoiler: 'gt', flare: 0.05 },
  muscle: { ...coupe, head: 'quad', headWrap: 0.12, tailLamp: 'three', tailWrap: 0.1, grille: 'wide', spoiler: 'duck', nose: 0.12, bow: 0.07, rake: -0.04, flare: 0.034, exhausts: 2, plan: PLAN_COKE },
  gt_v8: {
    ...coupe, grille: 'hex', head: 'slim', tailLamp: 'slim', flare: 0.04, waist: 0.05, spoiler: 'duck', exhausts: 4, roof: 0.7,
    top: [[0, 0.46], [0.02, 0.5], [0.12, 0.6], [0.31, 0.69], [0.335, 0.708], [0.42, 0.87], [0.5, 0.972], [0.575, 1], [0.66, 0.985], [0.78, 0.89], [0.9, 0.765], [0.975, 0.745], [1, 0.69]],
    cabin: [0.324, 0.5, 0.66, 0.89], windows: [[0.375, 0.635]], doors: [0.35, 0.645]
  },
  supercar: wedge,
  gt3: {
    ...coupe, head: 'round', headAt: 0.515, headWrap: 0.5, tailLamp: 'bar', tailAt: 0.6, grille: 'mouth', spoiler: 'gt', flare: 0.055, waist: 0.05, roof: 0.7, midEngine: true, exhausts: 2, nose: 0.24, bow: 0.18,
    top: [[0, 0.44], [0.02, 0.49], [0.1, 0.605], [0.225, 0.69], [0.25, 0.71], [0.34, 0.885], [0.43, 0.98], [0.5, 1], [0.6, 0.98], [0.75, 0.875], [0.9, 0.745], [0.975, 0.7], [1, 0.64]],
    belt: [[0, 0.44], [0.05, 0.55], [0.14, 0.67], [0.3, 0.675], [0.6, 0.7], [0.8, 0.74], [1, 0.62]],
    cabin: [0.238, 0.43, 0.64, 0.86], windows: [[0.29, 0.54], [0.553, 0.67]], doors: [0.268, 0.548], axles: [0.185, 0.785]
  },
  hypercar: { ...wedge, tailLamp: 'bar', roof: 0.62, flare: 0.045, waist: 0.075, spoiler: 'wing', nose: 0.24, bow: 0.26, exhausts: 2 },
  prototype: {
    ...wedge, roof: 0.52, flare: 0.05, waist: 0.09, spoiler: 'gt', head: 'blade', headAt: 0.45, headWrap: 0.46, exhausts: 1, nose: 0.2, bow: 0.3,
    top: [[0, 0.3], [0.02, 0.34], [0.1, 0.5], [0.2, 0.64], [0.235, 0.69], [0.33, 0.9], [0.42, 0.99], [0.48, 1], [0.58, 0.965], [0.75, 0.84], [0.93, 0.73], [0.98, 0.7], [1, 0.64]],
    belt: [[0, 0.32], [0.05, 0.47], [0.14, 0.68], [0.26, 0.69], [0.5, 0.62], [0.72, 0.75], [0.85, 0.75], [1, 0.66]]
  },
  pickup,
  sport_pickup: { ...pickup, sport: true, flare: 0.055, head: 'slim', headWrap: 0.35, exhausts: 2 },
  van,
  bus: coach,
  city_bus: cityBus,
  semi: cabOver,
  big_rig: longNose
};

/** Finished sizes in metres; the vehicle's middle is at z = 0 and it faces -z. */
export interface Body {
  id: ArchetypeId;
  shape: Shape;
  length: number;
  width: number;
  /** Height of the body itself. */
  height: number;
  clearance: number;
  /** Body's front and rear. */
  z0: number;
  z1: number;
  wheelRadius: number;
  wheelWidth: number;
  /** Where wheels stand, as z, and whether there are two on each side. */
  axles: { z: number; twin: boolean; steers: boolean }[];
  /** From the middle of the car to the middle of a wheel. */
  track: number;
}

const TRAILERS: Partial<Record<ArchetypeId, number[]>> = {
  semi: [0.302, 0.8, 0.872, 0.944].map((t) => t),
  big_rig: [0.33, 0.425, 0.86, 0.95]
};

const bodies = new Map<ArchetypeId, Body>();

export function bodyOf(id: ArchetypeId): Body {
  let body = bodies.get(id);
  if (body) return body;
  const size = ARCHETYPES[id];
  const shape = SHAPES[id];
  const [from, to] = shape.span ?? [0, size.length];
  const z0 = -size.length / 2 + from;
  const z1 = -size.length / 2 + to;
  const heavy = size.length > 8;
  const axles = shape.axles.map((t, i) => ({ z: z0 + t * (z1 - z0), twin: heavy && i > 0, steers: i === 0 }));
  for (const t of TRAILERS[id] ?? []) axles.push({ z: -size.length / 2 + t * size.length, twin: true, steers: false });
  body = {
    id, shape, length: size.length, width: size.width, height: shape.tall ?? size.height, clearance: size.clearance, z0, z1,
    wheelRadius: size.wheelRadius, wheelWidth: size.wheelWidth, axles, track: size.width / 2 - size.wheelWidth / 2 - 0.03
  };
  bodies.set(id, body);
  return body;
}

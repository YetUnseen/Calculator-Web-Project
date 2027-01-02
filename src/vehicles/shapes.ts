import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import type { Builder } from '../render/Builder';
import type { DesignPlace } from './bodyParts';
import type { Corner, DesignPen, Stuff } from './pen';
import type { RimDesign } from './rims';
import { ageraRs } from './designs/ageraRs';
import { amgGt } from './designs/amgGt';
import { charger } from './designs/charger';
import { corolla } from './designs/corolla';
import { focusRs } from './designs/focusRs';
import { gt3rs } from './designs/gt3rs';
import { gt500 } from './designs/gt500';
import { huracan } from './designs/huracan';
import { m3E46 } from './designs/m3E46';
import { m3F80 } from './designs/m3F80';
import { c63Coupe, g20, m5F10 } from './designs/modelled';
import { plaid } from './designs/plaid';
import { r34 } from './designs/r34';
import { raptor } from './designs/raptor';
import { s15 } from './designs/s15';
import { sahin } from './designs/sahin';
import { trackhawk } from './designs/trackhawk';
import { truck379 } from './designs/truck379';
import { v70r } from './designs/v70r';
import { valkyrie } from './designs/valkyrie';
import { supra } from './designs/supra';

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
  /** Drawn after a real car, with everything in metres. Bodies without one are made up from the styles above. */
  design?: Design;
}

/** A swelling of the upper surface: a power dome, a fender crest, a hollow in a roof. */
export interface Hump {
  /** Where along the car it begins and ends, in metres from the front. */
  from: number;
  to: number;
  /** How far from the middle its crest is, how wide it is, and how high (negative for a hollow). */
  across: number;
  wide: number;
  high: number;
}

export interface Design {
  /** How far back the middle of the bumper is at each height: [height, metres]. */
  nose: Curve;
  tail: Curve;
  /** How far the corners lie behind the middle, front and rear. */
  bow: readonly [number, number];
  /** Half the width at the edge of the roof: [metres from the front, metres]. */
  roofHalf: Curve;
  /** How far the sills are tucked in, and the shoulders. */
  tuck: number;
  shoulder: number;
  /** Swelling of the body around the front and rear wheels. */
  flares: readonly [number, number];
  humps?: readonly Hump[];
  /** How sharp the upper edge of nose and tail is: metres over which it is rounded off. */
  lip: number;
  /** Folds in the sides: from and to as [metres from the front, height], how far they stand out, and their width. */
  folds?: readonly (readonly [readonly [number, number], readonly [number, number], number, number])[];
  /** Shut lines of the doors: where they are, or their whole outline. The first is the front edge of the front door. */
  doors: readonly (number | readonly Corner[])[];
  /** Height of the sill under the doors. */
  sill: number;
  /** Door handles: where, how high, and what they are made of. */
  handles?: readonly (readonly [number, number, (Stuff | 'flush')?])[];
  /** Wheel arches edged with trim. */
  archTrim?: Stuff;
  /** Width of the black edge around the side windows. */
  frame?: number;
  noRearGlass?: boolean;
  /** Colours laid over the paint on the sides. */
  patches?: readonly { color: string; points: readonly Corner[] }[];
  words?: readonly { end: 'front' | 'rear' | 'side'; text: string; x: number; y: number; h: number; color?: string; wide?: number; weight?: string }[];
  /** How far back from the nose, and from the tail, their pictures reach over the top. */
  reach?: readonly [number, number];
  wheels: RimDesign;
  /** A roof of bare carbon, unless another one is chosen in the garage. */
  carbonRoof?: boolean;
  /** Front and rear tyres, where they stand further out than usual or differ. Others have those of their archetype on both axles. */
  tyres?: readonly [front: Tyre, rear: Tyre];
  /** Side windows as outlines, [metres from the front, height]. */
  glass: readonly (readonly Corner[])[];
  paint(pen: DesignPen): void;
  /** Wings, scoops, bars and pipes. */
  parts?(b: Builder, at: DesignPlace): void;
  /** Where the number plates go: height, and for the front whether there is room for one. */
  plates: readonly [number | null, number];
  plateText?: string;
  /** Ends of the exhaust, the same on both sides unless `side` says on which one: 1 is the right. */
  exhaust: readonly { x: number; y: number; r: number; shape?: 'round' | 'oval' | 'square'; dark?: boolean; in?: number; side?: 1 | -1 }[];
  /** Colour and place of the door mirrors. */
  mirror?: { at?: number; up?: number; size?: number; color?: 'paint' | 'black' | 'carbon'; stalk?: boolean; glass?: readonly [x: number, y: number, z: number, w: number, h: number] };
  aerial?: boolean;
}

const FLOOR: Curve = [[0, 1.5], [0.06, 1.12], [0.16, 1], [0.84, 1], [0.93, 1.2], [1, 1.9]];
const PLAN: Curve = [[0, 0.9], [0.06, 0.955], [0.17, 0.99], [0.34, 0.972], [0.6, 0.975], [0.79, 1], [0.92, 0.97], [1, 0.9]];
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

/** A new electric one: a taller windscreen, slim lamps, and nothing of an engine at the back. */
const redBus: Shape = {
  ...cityBus,
  belt: [[0, 0.3], [0.05, 0.33], [1, 0.34]], roof: 0.955, nose: 0.14, rake: 0.16, bow: 0.13, head: 'slim', headAt: 0.215, headWrap: 0.22, tailAt: 0.3
};

/** With a joint behind the middle and a third axle. */
const longBus: Shape = {
  ...cityBus,
  windows: [[0.012, 0.055], [0.062, 0.15], [0.156, 0.245], [0.251, 0.34], [0.346, 0.435], [0.441, 0.528], [0.622, 0.71], [0.716, 0.8], [0.806, 0.89], [0.896, 0.978]],
  axles: [0.15, 0.475, 0.83]
};

/** Two decks: the glass of the body is that of the upper one, and the lower one is painted on. */
const doubleBus: Shape = {
  ...cityBus,
  belt: [[0, 0.61], [0.05, 0.615], [1, 0.615]],
  top: [[0, 0.95], [0.012, 0.975], [0.05, 0.993], [0.1, 1], [0.95, 1], [0.99, 0.99], [1, 0.965]],
  windows: [[0.018, 0.13], [0.138, 0.27], [0.278, 0.41], [0.418, 0.55], [0.558, 0.69], [0.698, 0.83], [0.838, 0.965]],
  axles: [0.215, 0.7], nose: 0.12, rake: 0.14, headAt: 0.165, tailAt: 0.22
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

export const SHAPES: Record<ArchetypeId, Shape> = {
  corolla,
  sedan,
  taxi: { ...sedan, livery: 'taxi', head: 'block', tailLamp: 'block', headWrap: 0.3, exhausts: 1 },
  police: charger,
  player_gt: m3F80,
  super_saloon: m5F10,
  stern_coupe: c63Coupe,
  sport_saloon: g20,
  hatchback: {
    ...sedan, head: 'round', tailLamp: 'upright', tailAt: 0.62, tailWrap: 0.22, grille: 'mouth', roof: 0.79, exhausts: 1, nose: 0.2, tail: 0.14,
    top: [[0, 0.5], [0.02, 0.54], [0.12, 0.62], [0.222, 0.678], [0.244, 0.696], [0.325, 0.86], [0.405, 0.965], [0.5, 1], [0.7, 0.985], [0.83, 0.945], [0.872, 0.915], [0.965, 0.68], [0.985, 0.63], [1, 0.57]],
    belt: [[0, 0.5], [0.05, 0.55], [0.2, 0.628], [0.3, 0.65], [0.6, 0.675], [0.88, 0.7], [1, 0.6]],
    cabin: [0.235, 0.405, 0.86, 0.962], windows: [[0.28, 0.49], [0.505, 0.7], [0.714, 0.8]], doors: [0.262, 0.498, 0.71], axles: [0.195, 0.81]
  },
  rally_hatch: focusRs,
  wagon: v70r,
  suv,
  sport_suv: trackhawk,
  coupe: m3E46,
  jdm_coupe: r34,
  drift_coupe: s15,
  muscle: gt500,
  gt_v8: amgGt,
  ev_hyper: plaid,
  supercar: huracan,
  gt3: gt3rs,
  hypercar: ageraRs,
  prototype: valkyrie,
  pickup,
  sport_pickup: raptor,
  van,
  bus: coach,
  city_bus: cityBus,
  red_bus: redBus,
  west_bus: cityBus,
  long_bus: longBus,
  double_bus: doubleBus,
  west_double_bus: doubleBus,
  semi: cabOver,
  big_rig: truck379,
  sahin,
  supra
};

/** A wheel's middle, counted from the middle of the car, its radius and its width. */
export type Tyre = readonly [number, number, number];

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
  axles: { z: number; twin: boolean; steers: boolean; tyre: Tyre }[];
  /** From the middle of the car to the middle of a wheel. */
  track: number;
}

const TRAILERS: Partial<Record<ArchetypeId, number[]>> = {
  semi: [0.302, 0.8, 0.872, 0.944].map((t) => t),
  big_rig: [0.372, 0.458, 0.87, 0.957]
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
  const track = size.width / 2 - size.wheelWidth / 2 - 0.03;
  const same: Tyre = [track, size.wheelRadius, size.wheelWidth];
  const axles = shape.axles.map((t, i) => ({ z: z0 + t * (z1 - z0), twin: heavy && i > 0, steers: i === 0, tyre: shape.design?.tyres?.[i] ?? same }));
  for (const t of TRAILERS[id] ?? []) axles.push({ z: -size.length / 2 + t * size.length, twin: true, steers: false, tyre: same });
  body = {
    id, shape, length: size.length, width: size.width, height: shape.tall ?? size.height, clearance: size.clearance, z0, z1,
    wheelRadius: size.wheelRadius, wheelWidth: size.wheelWidth, axles, track: axles[0].tyre[0]
  };
  bodies.set(id, body);
  return body;
}

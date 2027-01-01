import { smoothstep } from '../core/math';
import { OVER, type Turn } from './bend';
import type { Beside, Overpass, Span, Way } from './d100';

/** A place on one of the two surveyed roads, in metres of its survey, and the way one drives there. */
export interface Spot {
  motorway: boolean;
  way: Way;
  s: number;
}

/**
 * An exit that leads over the road by a bridge: round to its other side, or onto another one. All of them are made up, like the
 * turnings at the ends, and lie where the real roads have a junction or come close to each other.
 */
export interface Exit {
  id: string;
  from: Spot;
  to: Spot;
  /** In metres: a multiple of 144, and so that `to` and the end lie as far from a block's edge on both roads. */
  length: number;
  turns: readonly Turn[];
  /** The part of it that is a bridge, and how much higher it is there than a road that leads evenly from one place to the other. */
  bridge: Span;
  lift: readonly (readonly [height: number, from: number, to: number])[];
  /** As one sees it from the road below. */
  over: Overpass;
  /** What the signs at the exit say, and on the board beside those what lies straight ahead. */
  sign: readonly [string, string];
  ahead: readonly [string, string];
  /** What the navigation calls it. */
  name: string;
  /** What is said when it is taken. */
  message: string;
  /** Where it leads, as the navigation says on the way over the bridge. */
  towards: string;
}

/** Where a road over a bridge runs along the one that it joins. */
export const BESIDE: Beside = { touch: 400, open: 350, close: 246, level: 440 };
/** How far along a road an exit is close to it, and how far no street may join there: after the place where it leaves, and after the one where it joins. */
const LEAVES: Span = [-300, 972], JOINS: Span = [-972, 540], LEAVING: Span = [-380, 560], JOINING: Span = [-560, 200];

function around({ way, s }: Spot, [a, b]: Span): Span {
  return way > 0 ? [s + a, s + b] : [s - b, s - a];
}

/** The stretches of one of the roads that the exits there are close to. */
export function besideExits(motorway: boolean, exits: readonly Exit[]): { near: Span[]; shut: Span[] } {
  const pick = (leaves: Span, joins: Span) => exits.flatMap(({ from, to }) => (
    [...(from.motorway === motorway ? [around(from, leaves)] : []), ...(to.motorway === motorway ? [around(to, joins)] : [])]));
  return { near: pick(LEAVES, JOINS), shut: pick(LEAVING, JOINING) };
}

/** What signs, navigation and messages say about the real exit from the D-100 to the motorway. */
export const LINK: Pick<Exit, 'id' | 'sign' | 'name' | 'message'> = {
  id: 'kurtkoy', sign: ['Kurtköy', 'Sabiha Gökçen'], name: 'Kurtköy, O-7', message: 'Kurtköy link, on to the O-7 motorway'
};

export const EXITS: readonly Exit[] = [
  {
    id: 'sabiha', from: { motorway: true, way: 1, s: 14976 }, to: { motorway: true, way: -1, s: 14688 }, length: 1440, turns: OVER,
    bridge: [340, 490], lift: [[9.7, 40, 372], [-5.2, 456, 947], [-4.5, 947, 1110]], over: [15383, -0.517, 21],
    sign: ['İstanbul', 'D 100'], ahead: ['Kurtköy', 'O - 7'], name: 'D-100, İstanbul', towards: 'D-100',
    message: 'Turning round at Sabiha Gökçen, back to the D-100'
  },
  {
    id: 'akyazi', from: { motorway: true, way: -1, s: 16272 }, to: { motorway: true, way: 1, s: 16560 }, length: 1296, turns: OVER,
    bridge: [350, 490], lift: [[5.4, 160, 378], [4.6, 460, 662], [-10, 662, 966]], over: [15882, -0.469, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'Sabiha Gökçen'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Kurtköy, back to Akyazı'
  }
];

/** How much higher than even the road is `u` metres after the exit: up to the bridge and down again. */
export const liftOf = ({ lift }: Exit, u: number) => lift.reduce((sum, [height, from, to]) => sum + height * smoothstep(from, to, u), 0);

export const exitsFrom = (motorway: boolean, way: Way) => EXITS.filter(({ from }) => from.motorway === motorway && from.way === way);

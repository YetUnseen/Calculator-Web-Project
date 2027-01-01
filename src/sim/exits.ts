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

/** Where the land leaves room for them; the ramps and bridges are made up. */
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
  },
  {
    id: 'pendik-tuzla', from: { motorway: false, way: 1, s: 10656 }, to: { motorway: false, way: -1, s: 10368 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[3.5, 40, 386], [-9.5, 466, 716], [6, 716, 966]], over: [11051, -0.45, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Kartal', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Pendik, back to Tuzla'
  },
  {
    id: 'maltepe', from: { motorway: false, way: 1, s: 22320 }, to: { motorway: false, way: -1, s: 22032 }, length: 1440, turns: OVER,
    bridge: [580, 720], lift: [[0.5, 40, 614], [-6.5, 692, 859], [6, 859, 1110]], over: [22777, 0.396, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Küçükyalı', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Maltepe, back to Tuzla'
  },
  {
    id: 'kucukcekmece', from: { motorway: false, way: 1, s: 65232 }, to: { motorway: false, way: -1, s: 64944 }, length: 1296, turns: OVER,
    bridge: [350, 490], lift: [[8.3, 130, 380], [-6.3, 462, 664], [-2, 664, 966]], over: [65624, -0.471, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Avcılar', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Küçükçekmece, back to Tuzla'
  },
  {
    id: 'kumburgaz', from: { motorway: false, way: 1, s: 92448 }, to: { motorway: false, way: -1, s: 92160 }, length: 1440, turns: OVER,
    bridge: [590, 730], lift: [[7.1, 40, 618], [-5.1, 696, 862], [-2, 862, 1110]], over: [92903, 0.423, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Silivri', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Kumburgaz, back to Tuzla'
  },
  {
    id: 'mimarsinan', from: { motorway: false, way: -1, s: 87840 }, to: { motorway: false, way: 1, s: 88128 }, length: 1296, turns: OVER,
    bridge: [340, 490], lift: [[9.4, 40, 376], [-3.4, 458, 573], [-6, 573, 916]], over: [87453, -0.529, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['İstanbul', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Mimarsinan, back to Silivri'
  },
  {
    id: 'topkapi', from: { motorway: false, way: -1, s: 50400 }, to: { motorway: false, way: 1, s: 50688 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[5.7, 160, 384], [0.3, 464, 715], [-6, 715, 966]], over: [50008, -0.507, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['Edirnekapı', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Topkapı, back to Silivri'
  },
  {
    id: 'pendik', from: { motorway: false, way: -1, s: 12816 }, to: { motorway: false, way: 1, s: 13104 }, length: 1296, turns: OVER,
    bridge: [360, 500], lift: [[4.4, 160, 388], [1.6, 468, 767], [-6, 767, 966]], over: [12422, -0.48, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['Tuzla', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Pendik, back to Silivri'
  },
  {
    id: 'korfez', from: { motorway: true, way: 1, s: 62352 }, to: { motorway: true, way: -1, s: 62064 }, length: 1440, turns: OVER,
    bridge: [630, 780], lift: [[3.3, 160, 662], [-6.3, 752, 895], [3, 895, 1110]], over: [62781, 0.696, 21],
    sign: ['İstanbul', 'U dönüşü'], ahead: ['İzmit', 'O - 7'], name: 'Back to İstanbul', towards: 'İstanbul',
    message: 'Turning round at Körfez, back to İstanbul'
  },
  {
    id: 'akmese', from: { motorway: true, way: 1, s: 113040 }, to: { motorway: true, way: -1, s: 112752 }, length: 1440, turns: OVER,
    bridge: [590, 740], lift: [[7.5, 40, 626], [-5.5, 706, 868], [-2, 868, 1110]], over: [113492, 0.448, 21],
    sign: ['İstanbul', 'U dönüşü'], ahead: ['Akyazı', 'O - 7'], name: 'Back to İstanbul', towards: 'İstanbul',
    message: 'Turning round at Akmeşe, back to İstanbul'
  },
  {
    id: 'akmese-back', from: { motorway: true, way: -1, s: 109584 }, to: { motorway: true, way: 1, s: 109872 }, length: 1440, turns: OVER,
    bridge: [580, 720], lift: [[-3.6, 70, 610], [4.6, 690, 1005], [-1, 1005, 1110]], over: [109125, 0.362, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'O - 7'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Akmeşe, back to Akyazı'
  },
  {
    id: 'dilovasi', from: { motorway: true, way: -1, s: 48672 }, to: { motorway: true, way: 1, s: 48960 }, length: 1440, turns: OVER,
    bridge: [590, 730], lift: [[8.5, 40, 620], [-4, 700, 864], [-4.5, 864, 1110]], over: [48216, 0.396, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'O - 7'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Dilovası, back to Akyazı'
  }
];

/** How much higher than even the road is `u` metres after the exit: up to the bridge and down again. */
export const liftOf = ({ lift }: Exit, u: number) => lift.reduce((sum, [height, from, to]) => sum + height * smoothstep(from, to, u), 0);

export const exitsFrom = (motorway: boolean, way: Way) => EXITS.filter(({ from }) => from.motorway === motorway && from.way === way);

import { smoothstep } from '../core/math';
import { OVER, type Turn } from './bend';
import type { Overpass, Span, Way } from './d100';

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
    bridge: [420, 560], lift: [[10.6, 40, 450], [-4.6, 526, 727], [-6, 727, 1029]], over: [15429, -0.089, 21],
    sign: ['İstanbul', 'D 100'], ahead: ['Kurtköy', 'O - 7'], name: 'D-100, İstanbul', towards: 'D-100',
    message: 'Turning round at Sabiha Gökçen, back to the D-100'
  },
  {
    id: 'akyazi', from: { motorway: true, way: -1, s: 16272 }, to: { motorway: true, way: 1, s: 16560 }, length: 1296, turns: OVER,
    bridge: [350, 490], lift: [[5.4, 40, 378], [4.6, 458, 653], [-10, 653, 946]], over: [15882, -0.486, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'Sabiha Gökçen'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Kurtköy, back to Akyazı'
  },
  {
    id: 'pendik-tuzla', from: { motorway: false, way: 1, s: 10656 }, to: { motorway: false, way: -1, s: 10368 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[3.5, 40, 386], [-9.5, 466, 706], [6, 706, 946]], over: [11051, -0.456, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Kartal', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Pendik, back to Tuzla'
  },
  {
    id: 'maltepe', from: { motorway: false, way: 1, s: 22320 }, to: { motorway: false, way: -1, s: 22032 }, length: 1440, turns: OVER,
    bridge: [580, 720], lift: [[0.5, 40, 614], [-6.5, 692, 881], [6, 881, 1007]], over: [22777, 0.395, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Küçükyalı', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Maltepe, back to Tuzla'
  },
  {
    id: 'kucukcekmece', from: { motorway: false, way: 1, s: 65232 }, to: { motorway: false, way: -1, s: 64944 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[8.3, 40, 384], [-5.3, 466, 638], [-3, 638, 896]], over: [65626, -0.459, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Avcılar', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Küçükçekmece, back to Tuzla'
  },
  {
    id: 'kumburgaz', from: { motorway: false, way: 1, s: 92448 }, to: { motorway: false, way: -1, s: 92160 }, length: 1440, turns: OVER,
    bridge: [580, 730], lift: [[7.1, 40, 616], [-4.1, 696, 825], [-3, 825, 954]], over: [92903, 0.423, 21],
    sign: ['Tuzla', 'U dönüşü'], ahead: ['Silivri', 'D 100'], name: 'Back to Tuzla', towards: 'Tuzla',
    message: 'Turning round at Kumburgaz, back to Tuzla'
  },
  {
    id: 'mimarsinan', from: { motorway: false, way: -1, s: 87840 }, to: { motorway: false, way: 1, s: 88128 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[9.5, 40, 384], [-3.5, 464, 584], [-6, 584, 946]], over: [87448, -0.501, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['İstanbul', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Mimarsinan, back to Silivri'
  },
  {
    id: 'merter', from: { motorway: false, way: -1, s: 53712 }, to: { motorway: false, way: 1, s: 54000 }, length: 1296, turns: OVER,
    bridge: [350, 500], lift: [[-1.5, 40, 384], [-4.5, 466, 586], [6, 586, 946]], over: [53319, -0.489, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['Topkapı', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Merter, back to Silivri'
  },
  {
    id: 'pendik', from: { motorway: false, way: -1, s: 12816 }, to: { motorway: false, way: 1, s: 13104 }, length: 1296, turns: OVER,
    bridge: [360, 500], lift: [[4.4, 237, 388], [0.1, 468, 755], [-4.5, 755, 946]], over: [12422, -0.477, 21],
    sign: ['Silivri', 'U dönüşü'], ahead: ['Tuzla', 'D 100'], name: 'Back to Silivri', towards: 'Silivri',
    message: 'Turning round at Pendik, back to Silivri'
  },
  {
    id: 'korfez', from: { motorway: true, way: 1, s: 62352 }, to: { motorway: true, way: -1, s: 62064 }, length: 1440, turns: OVER,
    bridge: [610, 750], lift: [[3.1, 284, 638], [-6.1, 720, 856], [3, 856, 992]], over: [62798, 0.529, 21],
    sign: ['İstanbul', 'U dönüşü'], ahead: ['İzmit', 'O - 7'], name: 'Back to İstanbul', towards: 'İstanbul',
    message: 'Turning round at Körfez, back to İstanbul'
  },
  {
    id: 'akmese', from: { motorway: true, way: 1, s: 113040 }, to: { motorway: true, way: -1, s: 112752 }, length: 1440, turns: OVER,
    bridge: [590, 740], lift: [[7.5, 40, 626], [-4.5, 704, 824], [-3, 824, 1003]], over: [113492, 0.449, 21],
    sign: ['İstanbul', 'U dönüşü'], ahead: ['Akyazı', 'O - 7'], name: 'Back to İstanbul', towards: 'İstanbul',
    message: 'Turning round at Akmeşe, back to İstanbul'
  },
  {
    id: 'akmese-back', from: { motorway: true, way: -1, s: 109584 }, to: { motorway: true, way: 1, s: 109872 }, length: 1440, turns: OVER,
    bridge: [580, 730], lift: [[-3.5, 40, 616], [0.5, 696, 851], [3, 851, 954]], over: [109127, 0.397, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'O - 7'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Akmeşe, back to Akyazı'
  },
  {
    id: 'dilovasi', from: { motorway: true, way: -1, s: 48672 }, to: { motorway: true, way: 1, s: 48960 }, length: 1440, turns: OVER,
    bridge: [600, 740], lift: [[8.5, 40, 628], [-5.5, 708, 930], [-3, 930, 1004]], over: [48220, 0.444, 21],
    sign: ['Akyazı', 'U dönüşü'], ahead: ['İstanbul', 'O - 7'], name: 'Back to Akyazı', towards: 'Akyazı',
    message: 'Turning round at Dilovası, back to Akyazı'
  }
];

/** How much higher than even the road is `u` metres after the exit: up to the bridge and down again. */
export const liftOf = ({ lift }: Exit, u: number) => lift.reduce((sum, [height, from, to]) => sum + height * smoothstep(from, to, u), 0);

export const exitsFrom = (motorway: boolean, way: Way) => EXITS.filter(({ from }) => from.motorway === motorway && from.way === way);

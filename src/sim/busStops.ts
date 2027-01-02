import { lerp, smoothstep } from '../core/math';
import { wide } from '../core/lanes';
import type { ArchetypeId } from '../data/archetypes';
import { lineOf } from '../data/buses';

/**
 * Bus stops on our side of the D-100. Each lies on a side road of its own: a lane that leaves the road, runs behind a narrow island
 * past the platform, and joins the road again.
 */
export interface BusStop {
  name: string;
  /** Where the middle of its platform is, in metres along the road. */
  s: number;
  /** The lines that call here. */
  lines: readonly string[];
}

/**
 * The names are those of real stops along this road, close to where those are; each was moved to where the houses leave room for it.
 * Which line calls where is partly made up: 130 and 202 are quicker and leave some out.
 */
const PLAN: readonly [name: string, s: number, lines: string][] = [
  ['Tuzla', 2067, '500T 130'],
  ['İçmeler', 3730, '500T'],
  ['Güzelyalı', 5352, '500T 130'],
  ['Kaynarca', 6940, '500T'],
  ['Tavşantepe', 7862, '500T 130'],
  ['Pendik', 9428, '500T 130'],
  ['Yakacık', 11846, '500T'],
  ['Kartal', 13846, '500T 130'],
  ['Soğanlık', 15418, '500T'],
  ['Adliye', 16600, '500T 130'],
  ['Esenkent', 17700, '500T'],
  ['Gülsuyu', 18956, '500T'],
  ['Huzurevi', 19920, '500T'],
  ['Maltepe', 20709, '500T 130'],
  ['Küçükyalı', 23192, '500T 130'],
  ['Bostancı', 24730, '500T 130 202'],
  ['Kozyatağı', 26488, '500T 202'],
  ['Yenisahra', 27726, '500T 130'],
  ['Göztepe', 29116, '500T 130 202'],
  ['Ünalan', 30200, '500T 130'],
  ['Acıbadem', 31700, '500T 202'],
  ['Altunizade', 33649, '500T 202'],
  ['Zincirlikuyu', 39424, '500T 202'],
  ['Mecidiyeköy', 41370, '500T 202'],
  ['Çağlayan', 42373, '500T 202'],
  ['Okmeydanı', 43858, '500T 76D 145T'],
  ['Halıcıoğlu', 45678, '500T 145T'],
  ['Ayvansaray', 47274, '500T'],
  ['Edirnekapı', 48183, '500T 76D 145T'],
  ['Bayrampaşa', 48808, '145T'],
  ['Topkapı', 49996, '500T 76D'],
  ['Cevizlibağ', 51000, '500T 145T'],
  ['Merter', 53006, '76D 145T'],
  ['İncirli', 54591, '76D 145T'],
  ['Bahçelievler', 55814, '145T'],
  ['Şirinevler', 57028, '76D 145T'],
  ['Yenibosna', 58348, '76D 145T'],
  ['Sefaköy', 61450, '76D 145T'],
  ['Florya', 62300, '145T'],
  ['Küçükçekmece', 63848, '76D 145T'],
  ['Sosyal Tesisler', 66246, '145T'],
  ['Şükrübey', 67594, '76D'],
  ['Avcılar', 68783, '76D 145T'],
  ['Denizköşkler', 69712, '145T'],
  ['Mustafa Kemal Paşa', 70942, '145T'],
  ['Saadetdere', 72406, '145T'],
  ['Haramidere', 73836, '145T'],
  ['Güzelyurt', 75060, '145T'],
  ['Beylikdüzü', 76880, '145T']
];

export const BUS_STOPS: readonly BusStop[] = PLAN.map(([name, s, lines]) => ({ name, s, lines: lines.split(' ') }));

/** The side road, in metres from the middle of the platform: where the road widens, the island, and where the road is narrow again. */
export const BAY = {
  from: -175, open: -135,
  island: [-94, 80] as const,
  close: 150, to: 200
};
/** How far the ends of an island taper. */
export const NOSE = 18;
/** Half the length of a platform, and how deep it is on the plans. */
export const PLATFORM = 30, PLATFORM_DEPTH = 3.1;
/** Where the kerb of the platform is, on the plans. */
export const KERB = 13.4;
/** The middle of the island and half its width, and the middle of the lane behind it as buses use it, in metres. */
export const ISLAND_D = 9.45, ISLAND_HALF = 0.8, BAY_D = 12.75;
/** Where the front of the first bus stands, seen from the middle of the platform. */
export const STOP_LINE = 25;

/** The stop whose side road there is at `s`, or within `margin` of it. */
export function stopNear(s: number, margin = 0, stops = BUS_STOPS): BusStop | null {
  let low = 0, high = stops.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (stops[middle].s + BAY.to + margin < s) low = middle + 1;
    else high = middle;
  }
  const stop = stops[low];
  return stop && s >= stop.s + BAY.from - margin ? stop : null;
}

/** 0 to 1: how far the road has widened for the side road. `ds` is counted from the middle of the platform. */
export const bayWidth = (ds: number) => smoothstep(BAY.from, BAY.open, ds) * (1 - smoothstep(BAY.close, BAY.to, ds));

/** Half the width of the island. Below 0 before its ends, so that whoever drives at one is led past it bit by bit. */
export function islandHalf(ds: number) {
  const [a, z] = BAY.island;
  return lerp(-1.2, ISLAND_HALF, Math.min(1, (ds - a + NOSE) / NOSE, (z + NOSE - ds) / NOSE));
}

/** Narrows the limits for someone `half` as wide to the side of the island on which they are. */
export function besideIsland(bounds: { minD: number; maxD: number }, stop: BusStop, s: number, d: number, half: number) {
  const ds = s - stop.s, edge = islandHalf(ds) + half;
  bounds.maxD = Math.min(bounds.maxD, wide(KERB) - half);
  if (edge <= 0) return;
  if (d > ISLAND_D) bounds.minD = Math.max(bounds.minD, ISLAND_D + edge);
  else bounds.maxD = Math.min(bounds.maxD, ISLAND_D - edge);
}

/** The next stop of a bus from `s` on that it can still pull into, or null. */
export function nextStop(type: ArchetypeId, s: number, stops = BUS_STOPS): BusStop | null {
  const line = lineOf(type)?.line;
  return (line && stops.find((stop) => stop.s + BAY.from > s && stop.lines.includes(line))) || null;
}

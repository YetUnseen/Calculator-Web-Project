import type { ArchetypeId } from './archetypes';

/** What a city bus says about where it goes, and the part of the D-100 where it does, in metres along it. */
export interface BusLine {
  id: ArchetypeId;
  line: string;
  from: string;
  to: string;
  start: number;
  end: number;
  paint: number;
}

const YELLOW = 0xf2b705, RED = 0xb8141c;

/**
 * The buses of İETT. The lines are real ones along this road; which kind of bus runs on which of them is partly made up, and so are
 * the places where they turn off.
 */
export const BUS_LINES: readonly BusLine[] = [
  { id: 'city_bus', line: '500T', from: 'TUZLA', to: 'CEVİZLİBAĞ', start: 0, end: 51500, paint: YELLOW },
  { id: 'long_bus', line: '500T', from: 'TUZLA', to: 'CEVİZLİBAĞ', start: 0, end: 51500, paint: YELLOW },
  { id: 'red_bus', line: '130', from: 'TUZLA', to: 'KADIKÖY', start: 0, end: 30700, paint: RED },
  { id: 'double_bus', line: '202', from: 'BOSTANCI', to: 'TAKSİM', start: 24000, end: 43800, paint: RED },
  { id: 'west_double_bus', line: '76D', from: 'BAHÇEŞEHİR', to: 'TAKSİM', start: 43800, end: 70000, paint: RED },
  { id: 'west_bus', line: '145T', from: 'BEYLİKDÜZÜ', to: 'TAKSİM', start: 43800, end: 76900, paint: YELLOW }
];

const LINES = new Map(BUS_LINES.map((line) => [line.id, line]));

/** The line of a city bus; undefined for anything else. */
export const lineOf = (id: ArchetypeId) => LINES.get(id);

/** Whether it is a bus of any kind, a coach included. */
export const isBus = (id: ArchetypeId) => id === 'bus' || LINES.has(id);

/** Which bus comes along at a place on the D-100. Where no line runs, and now and then elsewhere, it is a coach. */
export function busAt(s: number, rng: () => number): ArchetypeId {
  const r = rng();
  if (r < 0.1) return 'bus';
  let here = 0;
  for (const { start, end } of BUS_LINES) if (s >= start && s < end) here++;
  let pick = Math.floor(((r - 0.1) / 0.9) * here);
  for (const { id, start, end } of BUS_LINES) if (s >= start && s < end && pick-- === 0) return id;
  return 'bus';
}

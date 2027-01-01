/** What the houses in a part of the city are like. All but the colours are shares, from 0 for none to 1 for all. */
export interface District {
  /** Groups of equal towers, and newer flats with wide windows and glass before the balconies. */
  estates: number;
  fresh: number;
  /** Roofs of red tiles. */
  tiles: number;
  /** Bays that stand out over the pavement, as in old and narrow streets. */
  bays: number;
  /** Side walls that were never plastered, and posters on walls without windows. */
  raw: number;
  posters: number;
  paints: readonly number[];
}

/** Mostly pale, now and then a strong colour. */
const PALE = [0xe4dccb, 0xe9e6dd, 0xcfcfca, 0xd9cbb3, 0xe3d9b6, 0xd8c6ba, 0xcba98f, 0xc6ccbe, 0xc2c9cd, 0xc3b098, 0xeceae4, 0xb5b3ad, 0xddd2c0, 0xb98a6c, 0xd6d6d2, 0xe0cfa6];
/** The browns and greys of the seventies. */
const EARTH = [0xd8cfbd, 0xc9c0b0, 0xbfb7a8, 0xd9d3c6, 0xc7b79c, 0xa9a59b, 0xd2b9a0, 0xe2dccd, 0xb7a790, 0xcfc8ba];
const BRIGHT = [0xb9c6a0, 0xd6a68c, 0xd6b87e, 0xbfb2c4, 0xb4c8d2, 0xd9b6ac, 0xe8dfc4, 0xe9e7e0, 0xb87a60, 0xc9c6bf, 0xe2cf9c, 0xa9b9b2];
const COAST = [0xf0ede4, 0xe9e6dd, 0xf0e6cc, 0xdfe4e4, 0xeadcc4, 0xe6d3bd, 0xf2f0ea];

const district = (from: number, estates: number, fresh: number, tiles: number, bays: number, raw: number, posters: number, paints = PALE) =>
  ({ from, estates, fresh, tiles, bays, raw, posters, paints });

/** From Tuzla to Silivri, by the metre of the D-100 where each begins. */
const DISTRICTS = [
  district(0, 0.06, 0.35, 0.5, 0.15, 0.12, 0.2),
  district(7600, 0.1, 0.35, 0.5, 0.2, 0.15, 0.3), // Pendik
  district(12000, 0.24, 0.45, 0.35, 0.15, 0.1, 0.4), // Kartal
  district(19500, 0.12, 0.4, 0.45, 0.2, 0.08, 0.4), // Maltepe
  district(24200, 0.2, 0.55, 0.3, 0.1, 0.02, 0.4, EARTH), // Bostancı, Kozyatağı
  district(28300, 0.04, 0.35, 0.3, 0.3, 0.04, 0.6, EARTH), // Göztepe, Kadıköy
  district(32600, 0.04, 0.35, 0.75, 0.1, 0, 0.1), // Altunizade
  district(36900, 0.05, 0.3, 0.45, 0.3, 0.05, 0.2, EARTH), // Beşiktaş
  district(39600, 0, 0.3, 0.2, 0.35, 0.1, 0.8, EARTH), // Mecidiyeköy
  district(41800, 0, 0.15, 0.3, 0.55, 0.35, 0.5, BRIGHT), // Çağlayan, Okmeydanı, Halıcıoğlu
  district(47300, 0.03, 0.15, 0.5, 0.55, 0.25, 0.3, BRIGHT), // Edirnekapı, Topkapı
  district(51400, 0.03, 0.2, 0.3, 0.45, 0.25, 0.7), // Merter, Zeytinburnu
  district(53900, 0.3, 0.3, 0.3, 0.15, 0.05, 0.5, EARTH), // Bakırköy
  district(56000, 0.05, 0.2, 0.3, 0.5, 0.25, 0.8, BRIGHT), // Şirinevler, Yenibosna
  district(60600, 0.06, 0.25, 0.4, 0.4, 0.2, 0.4), // Sefaköy, Küçükçekmece
  district(66000, 0.12, 0.35, 0.5, 0.25, 0.12, 0.5), // Avcılar
  district(71000, 0.42, 0.6, 0.35, 0.1, 0.12, 0.4), // Haramidere, Beylikdüzü
  district(79500, 0.16, 0.45, 0.65, 0.1, 0.06, 0.2), // Büyükçekmece
  district(88000, 0, 0.25, 0.88, 0.05, 0.03, 0, COAST), // the coast to Silivri
  district(111000, 0.05, 0.3, 0.7, 0.2, 0.08, 0.2)
];

export function districtAt(s: number): District {
  let found = DISTRICTS[0];
  for (const each of DISTRICTS) if (s >= each.from) found = each;
  return found;
}

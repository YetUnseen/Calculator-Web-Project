import { wide } from '../core/lanes';
import { hash01, lerp } from '../core/math';
import type { CityRouteController } from './route';
import type { PoliceStop } from './policeStop';
import type { HazardInfo, RadarInfo } from './types';

/** A place for a speed trap. Where there is none today, only the sign with the limit stands. */
export interface RadarSite {
  readonly s: number;
  readonly limitKmh: number;
  readonly trap: boolean;
}

export interface HazardSlot {
  readonly slot: number;
  readonly hazardS: number;
  readonly d: number;
  readonly length: number;
  readonly width: number;
}

/**
 * How likely a road has no speed traps at all, and otherwise what share of the places for them is used. Rolled for each road when a
 * drive starts and again whenever one comes onto a road anew.
 */
export const RADAR_CHANCES = {
  d100: { none: 0.2, share: [0.35, 0.9] },
  /** The O-7 and the way there. */
  motorway: { none: 0.45, share: [0.2, 0.6] },
  coast: { none: 0.25, share: [0.35, 0.9] }
} as const;
const RADAR_FIRST_S = 1850;
const RADAR_STEP = 2850;
/** How much of a step a place may move about, what it moves on by where nothing may stand, and how close two may be. */
const RADAR_JITTER = 0.64, RADAR_MOVE = 460, RADAR_MOVES = 3, RADAR_APART = 600;
/** The made-up highway has no laps, so it is rolled anew after so many places. */
const COAST_PLACES = 12;
/** Places are worked out for so many metres at once. */
const RADAR_BLOCK = 6000;
export const RADAR_LIMITS_KMH = [110, 130, 100, 120, 90, 140, 80, 70];
const INVENTED_LIMITS = 6;
const RAMP_LIMIT_KMH = 80;

const HAZARD_FIRST_S = 680;
const HAZARD_STEP = 1120;
const HAZARD_D = wide(8.72);
const HAZARD_LENGTH = 4.65;
const HAZARD_WIDTH = 1.86;
/** With so many of them somebody waits for help. */
const STRANDED = 0.45;

/** The same number from 0 to 1 for the same whole numbers. */
function roll(...of: number[]) {
  let h = 0x811c9dc5;
  for (const n of of) {
    h = Math.imul(h ^ (Math.round(n) | 0), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  }
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/**
 * Speed traps and broken-down cars beside the road. Positions are fixed for a given route, so
 * they are worked out once and forgotten when the route changes (taking or leaving an exit).
 */
export class RoadFeatures {
  hazards: Map<any, any>;
  private readonly sites = new Map<number, RadarSite[]>();
  version: number;
  route: CityRouteController;
  /** Where the police check cars at the moment. */
  stop: PoliceStop | null = null;

  constructor(route: CityRouteController) {
    this.route = route;
    this.version = -1;
    this.hazards = new Map();
  }

  _syncWithRoute() {
    if (this.version === this.route.version) return;
    this.version = this.route.version;
    this.sites.clear();
    this.hazards.clear();
  }

  _isBlocked(s: number) {
    return !!(
      this.route.isNearInterchange(s, 360, 480) ||
      this.route.isInsideAnyVisit(s, 140, 140) ||
      this.route.getHighwayTunnelAt(s) ||
      this.route.map?.bridgeAt(s) ||
      this.route.map?.turnAt(s) ||
      this.route.stopNear(s, 90) ||
      this.route.gateNear(s, 560)
    );
  }

  /** The places for speed traps in one block of the road. They go by the metres of the real road, so everyone in a room has the same. */
  private sitesIn(block: number): readonly RadarSite[] {
    this._syncWithRoute();
    const known = this.sites.get(block);
    if (known) return known;
    const { route } = this, { map, radars: { seed, shared } } = route, from = block * RADAR_BLOCK, to = from + RADAR_BLOCK;
    const early = from - RADAR_APART, begin = early - RADAR_MOVES * RADAR_MOVE, found: RadarSite[] = [];
    for (const { raw, way, at, from: first, to: last } of map ? map.stretches(begin, to) : [{ raw: null, way: 1, at: 0, from: begin, to }]) {
      const kind = raw ? (raw.motorway ? 1 : 0) : 2, { none, share: [least, most] } = [RADAR_CHANCES.d100, RADAR_CHANCES.motorway, RADAR_CHANCES.coast][kind];
      const ends = [way * (first - at), way * (last - at)].map((s) => (s - RADAR_FIRST_S) / RADAR_STEP).sort((a, b) => a - b);
      for (let k = Math.floor(ends[0]) - 1; k <= ends[1] + 1; k++) {
        if (!raw && k < 0) continue;
        // In a room nobody else need be on the same lap
        const road = [seed, kind, way, raw ? (shared ? 0 : at) : Math.floor(k / COAST_PLACES)];
        let s = at + way * (RADAR_FIRST_S + (k + (roll(...road, k, 1) - 0.5) * RADAR_JITTER) * RADAR_STEP);
        for (let i = 0; i < RADAR_MOVES && this._isBlocked(s); i++) s += RADAR_MOVE;
        if (s < early || s >= to || s < first || s >= last || this._isBlocked(s)) continue;
        const trap = roll(...road, 2) >= none && roll(...road, k, 3) < lerp(least, most, roll(...road, 4));
        found.push(Object.freeze({ s, limitKmh: map?.limitAt(s) ?? RADAR_LIMITS_KMH[k % INVENTED_LIMITS], trap }));
      }
    }
    found.sort((a, b) => a.s - b.s);
    const sites = found.filter(({ s }, i) => s >= from && (i === 0 || s - found[i - 1].s > RADAR_APART));
    this.sites.set(block, sites);
    return sites;
  }

  /** The places for speed traps from `from` up to `to`. */
  radarSites(from: number, to: number): RadarSite[] {
    const sites: RadarSite[] = [];
    for (let block = Math.floor(from / RADAR_BLOCK); block * RADAR_BLOCK <= to; block++) {
      for (const site of this.sitesIn(block)) if (site.s > from && site.s <= to) sites.push(site);
    }
    return sites;
  }

  /** The number of a broken-down car that is surely not beyond `s`. */
  hazardSlotBefore(s: number) {
    return s <= HAZARD_FIRST_S - 260 ? 0 : Math.max(0, Math.floor((s - HAZARD_FIRST_S) / HAZARD_STEP) - 1);
  }

  /** The next place from `s` on, in this block and the one after it. */
  private nextSite(s: number, trap: boolean) {
    const block = Math.floor(s / RADAR_BLOCK);
    for (let i = block; i < block + 2; i++) for (const site of this.sitesIn(i)) if (site.s >= s && (site.trap || !trap)) return site;
    return null;
  }

  /** The next speed trap, infinitely far off if there is none for the next kilometres, and the speed limit that applies at `s`. */
  getRadarInfo(s: number, out = {} as RadarInfo): RadarInfo {
    const currS = s || 0;
    const zoneInfo = this.route.getZoneInfo(currS);
    out.radarS = this.nextSite(currS, true)?.s ?? Infinity;
    out.distToRadar = out.radarS - currS;
    if (zoneInfo.zone === 'highway') {
      out.limitKmh = this.route.map?.limitAt(currS) ?? this.nextSite(currS, false)?.limitKmh ?? RADAR_LIMITS_KMH[0];
    } else {
      out.limitKmh = zoneInfo.zone === 'city' ? zoneInfo.city.speedLimitKmh : this.route.map?.turnAt(currS) ? this.route.map.limitAt(currS) : RAMP_LIMIT_KMH;
    }
    return out;
  }

  getShoulderHazardBySlot(slot: number) {
    this._syncWithRoute();
    const k = Math.max(0, Math.floor(slot || 0));
    let hazard = this.hazards.get(k);
    if (!hazard) {
      const jitter = Math.round((hash01(k * 29.7 + 3.4) - 0.5) * 260);
      let hazardS = HAZARD_FIRST_S + k * HAZARD_STEP + jitter;
      for (let guard = 0; guard < 12; guard++) {
        if (!this._isBlocked(hazardS) && !this.radarSites(hazardS - 180, hazardS + 180).some(({ trap }) => trap)) break;
        hazardS += 380;
      }
      hazard = Object.freeze({ slot: k, hazardS, d: HAZARD_D, length: HAZARD_LENGTH, width: HAZARD_WIDTH });
      this.hazards.set(k, hazard);
    }
    return hazard;
  }

  /** Whether somebody stands beside a broken-down car and hopes for help. */
  isStranded(slot: number) {
    return hash01(slot * 5.77 + 1.9) < STRANDED;
  }

  /** The next broken-down car at or just behind `s`. */
  getShoulderHazardInfo(s: number, out = {} as HazardInfo): HazardInfo {
    const currS = s || 0;
    let slot = this.hazardSlotBefore(currS);
    let hazard = this.getShoulderHazardBySlot(slot);
    while (hazard.hazardS < currS - 12) hazard = this.getShoulderHazardBySlot(++slot);
    out.slot = hazard.slot;
    out.hazardS = hazard.hazardS;
    out.distToHazard = hazard.hazardS - currS;
    out.d = hazard.d;
    out.length = hazard.length;
    out.width = hazard.width;
    return out;
  }
}

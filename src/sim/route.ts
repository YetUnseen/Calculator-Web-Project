import { wide } from '../core/lanes';
import { bayWidth, stopNear, type BusStop } from './busStops';
import { clamp, lerp, smoothstep, hash01 } from '../core/math';
import { LINK_ONE_WAY, type Branch, type D100Map } from './d100';
import { Split, type Line } from './split';
import { gateNear, type TollGate } from './tolls';
import type { RoadBounds, UpcomingExit, Zone, ZoneInfo } from './types';

export const FIRST_EXIT_S = 950;
export const EXIT_STEP_S = 1950;
const EXIT_JITTER_HALF = 120;
const EXIT_SUPPRESS_BUFFER = 450;

export const RAMP_IN_LEN = 340;
export const CITY_LEN = 1420;
export const RAMP_OUT_LEN = 320;
export const TOTAL_VISIT_LEN = RAMP_IN_LEN + CITY_LEN + RAMP_OUT_LEN; // 2080m

/** Where an off-ramp leaves the highway, past the exit's own mark. */
export const FORK_AFTER_EXIT = 40;
/** The lane for an exit, and the edges of a road that has it: the rail, and the line before that. */
const EXIT_EDGE = 13.25, EXIT_LINE = 11.35;
/** The lane that led to an exit ends on the ramp, once the rails between that and the road have begun: after how many metres, and for how long at most. */
const LANE_ENDS = 12, LANE_CLOSES = 200;

export const EXIT_LANE_CENTER_D = wide(9.25);
const MERGE_LANE_CENTER_D = wide(9.25);

const HIGHWAY_TUNNEL_FIRST_S = 3550;
const HIGHWAY_TUNNEL_STEP_S = 3400;
const HIGHWAY_TUNNEL_LEN = 240;

export interface City {
  id: string;
  name: string;
  subtitle: string;
  speedLimitKmh: number;
  cashMult: number;
  theme: 'bay' | 'neon' | 'mesa' | 'downtown' | 'alpine';
  accentHex: string;
  accentColor: number;
  secondaryColor: number;
  description: string;
}

/** A bend added to the road by a city visit. */
interface Lobe {
  a: number;
  L: number;
  K: number;
  zone: Zone;
}

export interface ExitSlot {
  readonly slot: number;
  readonly exitS: number;
  readonly city: City;
  /** The road that it leads to, on the real ones. */
  readonly branch?: Branch;
}

export interface Tunnel {
  readonly startS: number;
  readonly endS: number;
  readonly urban: boolean;
  readonly slot: number;
}

/** A detour off the highway, through a city and back. */
export interface Visit {
  slot: number;
  exitS: number;
  city: City;
  forkS: number;
  rampInEndS: number;
  cityEndS: number;
  endS: number;
  elevDrop: number;
  lobes: Lobe[];
  zones: { rampIn: ZoneInfo; city: ZoneInfo; cityTunnel: ZoneInfo; rampOut: ZoneInfo };
}

export interface RouteEvent {
  /** `link` is the exit from one real road to another. */
  type: 'city_enter' | 'city_complete' | 'link';
  city: City;
}

/** No exit can be taken on the real road, so the next one is always out of reach. */
const NO_EXIT: ExitSlot = Object.freeze({ slot: 0, exitS: Infinity, get city() { return CITIES[0]; } });
const UNDERPASS_SLOT = 5000;
/** Where the exit to the motorway leads, in place of a town. */
const KURTKOY: City = Object.freeze({
  id: 'kurtkoy', name: 'Kurtköy', subtitle: 'O-7 Kuzey Marmara Otoyolu', speedLimitKmh: 60, cashMult: 1, theme: 'bay', accentHex: '#34d399',
  accentColor: 0x34d399, secondaryColor: 0x0ea5e9, description: 'The link road to Kurtköy and the Kuzey Marmara motorway'
});
const LINK_ZONE: ZoneInfo = Object.freeze({ zone: 'ramp_in', city: KURTKOY, inTunnel: false });
/** The same where one real road leads on to another. */
const TURNING: City = Object.freeze({ ...KURTKOY, id: 'turning', name: 'Turning', subtitle: '', speedLimitKmh: 50, description: 'The way from the end of one road to another' });
const TURN_ZONE: ZoneInfo = Object.freeze({ zone: 'ramp_in', city: TURNING, inTunnel: false });
const JOIN_ZONE: ZoneInfo = Object.freeze({ zone: 'ramp_in', city: Object.freeze({ ...TURNING, speedLimitKmh: 70 }), inTunnel: false });
/** Where the metres of the way back begin to count for drivers who share a road: those of the survey run against them. */
const BACK_FROM = 300000;

export const CITIES: readonly City[] = [
  {
    id: 'bayview',
    name: 'Metro Bayview',
    subtitle: 'Coastal Financial District',
    speedLimitKmh: 80,
    cashMult: 1.35,
    theme: 'bay',
    accentHex: '#38bdf8',
    accentColor: 0x38bdf8,
    secondaryColor: 0x0ea5e9,
    description: 'Glass skyscrapers, coastal bay shimmer, suspension towers & palms'
  },
  {
    id: 'neon_harbor',
    name: 'Neon Harbor',
    subtitle: 'Cybernetic Port & Docklands',
    speedLimitKmh: 75,
    cashMult: 1.35,
    theme: 'neon',
    accentHex: '#e879f9',
    accentColor: 0xe879f9,
    secondaryColor: 0x22d3ee,
    description: 'Glowing cyan/magenta billboards, monorail arches & harbor cranes'
  },
  {
    id: 'sunbelt_mesa',
    name: 'Gold Coast Mesa',
    subtitle: 'Sunbelt Resort & Canyon Corridor',
    speedLimitKmh: 85,
    cashMult: 1.35,
    theme: 'mesa',
    accentHex: '#fbbf24',
    accentColor: 0xfbbf24,
    secondaryColor: 0xf97316,
    description: 'Art-deco resort towers, palm boulevards, stadium lights & red-rock mesas'
  },
  {
    id: 'spire_core',
    name: 'Downtown Spire',
    subtitle: 'Supertall Financial Canyon',
    speedLimitKmh: 70,
    cashMult: 1.35,
    theme: 'downtown',
    accentHex: '#60a5fa',
    accentColor: 0x60a5fa,
    secondaryColor: 0x818cf8,
    description: 'Supertall needle spires, overhead glass skybridges & lit underpasses'
  },
  {
    id: 'alpine_port',
    name: 'Northport Oaks',
    subtitle: 'Nordic Timber & Alpine Viaduct',
    speedLimitKmh: 80,
    cashMult: 1.35,
    theme: 'alpine',
    accentHex: '#34d399',
    accentColor: 0x34d399,
    secondaryColor: 0x2dd4bf,
    description: 'Nordic timber/glass towers, clock tower, mountain viaducts & conifers'
  }
];

// Base highway curvature, heading, elevation & slope (C-infinity smooth)
export function baseCurvature(s: number) {
  return (
    0.00155 * Math.sin(s * 0.0022) +
    0.00105 * Math.sin(s * 0.0047 + 1.1) +
    0.00068 * Math.sin(s * 0.0083 + 2.4) +
    0.00032 * Math.sin(s * 0.0131 + 0.6)
  );
}

export function baseHeading(s: number) {
  return (
    (-0.00155 / 0.0022) * Math.cos(s * 0.0022) +
    (-0.00105 / 0.0047) * Math.cos(s * 0.0047 + 1.1) +
    (-0.00068 / 0.0083) * Math.cos(s * 0.0083 + 2.4) +
    (-0.00032 / 0.0131) * Math.cos(s * 0.0131 + 0.6)
  );
}

export function baseElevation(s: number) {
  return (
    3.4 * Math.sin(s * 0.0022) +
    1.7 * Math.sin(s * 0.0041 + 0.9)
  );
}

export function baseSlope(s: number) {
  return (
    3.4 * 0.0022 * Math.cos(s * 0.0022) +
    1.7 * 0.0041 * Math.cos(s * 0.0041 + 0.9)
  );
}

// Raised-cosine curvature lobe:
// kappa_lobe(s) = (K/2) * (1 - cos(2*pi*(s-a)/L)) on [a, a+L], 0 elsewhere
function evalLobeCurvature(lobe: Lobe, s: number) {
  const u = s - lobe.a;
  if (u <= 0 || u >= lobe.L) return 0;
  return (lobe.K * 0.5) * (1 - Math.cos((2 * Math.PI * u) / lobe.L));
}

// Exact analytical heading integral of kappa_lobe(s):
// delta_theta(s) = (K/2) * ((s-a) - (L/(2*pi))*sin(2*pi*(s-a)/L)) for a < s < a+L
//                = K * L / 2 for s >= a+L, 0 for s <= a
function evalLobeHeading(lobe: Lobe, s: number) {
  const u = s - lobe.a;
  if (u <= 0) return 0;
  if (u >= lobe.L) return lobe.K * lobe.L * 0.5;
  return (lobe.K * 0.5) * (u - (lobe.L / (2 * Math.PI)) * Math.sin((2 * Math.PI * u) / lobe.L));
}

/** The off-ramp stays level with the highway until the two have parted. */
const LEVEL_LEN = 100;
const DESCENT_LEN = RAMP_IN_LEN - LEVEL_LEN;

// Smooth C1 raised-cosine elevation ramp/dip for a visit
// Drops -4.4m smoothly across rampIn, stays -4.4m in city, climbs +4.4m back across rampOut
function evalVisitElevation(visit: Visit, s: number) {
  if (s <= visit.forkS || s >= visit.endS) return 0;
  const drop = visit.elevDrop;
  if (s < visit.rampInEndS) {
    const u = Math.max(0, s - visit.forkS - LEVEL_LEN) / DESCENT_LEN;
    return drop * 0.5 * (1 - Math.cos(Math.PI * u));
  }
  if (s < visit.cityEndS) {
    return drop;
  }
  const u = (s - visit.cityEndS) / RAMP_OUT_LEN;
  return drop * 0.5 * (1 + Math.cos(Math.PI * u));
}

function evalVisitSlope(visit: Visit, s: number) {
  if (s <= visit.forkS || s >= visit.endS) return 0;
  const drop = visit.elevDrop;
  if (s < visit.rampInEndS) {
    const u = Math.max(0, s - visit.forkS - LEVEL_LEN) / DESCENT_LEN;
    return drop * 0.5 * (Math.PI / DESCENT_LEN) * Math.sin(Math.PI * u);
  }
  if (s < visit.cityEndS) {
    return 0;
  }
  const u = (s - visit.cityEndS) / RAMP_OUT_LEN;
  return -drop * 0.5 * (Math.PI / RAMP_OUT_LEN) * Math.sin(Math.PI * u);
}

// Exit slots and tunnel positions depend only on their index, so each is worked out once.
const exitSlotCache: ExitSlot[] = [];

export function getRawExitSlot(slot: number) {
  const k = Math.max(0, Math.floor(slot || 0));
  let info = exitSlotCache[k];
  if (!info) {
    const jitter = k === 0 ? 0 : Math.round((hash01(k * 19.7 + 4.3) - 0.5) * 2 * EXIT_JITTER_HALF);
    info = Object.freeze({
      slot: k,
      exitS: FIRST_EXIT_S + k * EXIT_STEP_S + jitter,
      city: CITIES[k % CITIES.length]
    });
    exitSlotCache[k] = info;
  }
  return info;
}

const tunnelSlotCache: Tunnel[] = [];

function getRawTunnelSlot(k: number) {
  let tunnel = tunnelSlotCache[k];
  if (!tunnel) {
    let startS = HIGHWAY_TUNNEL_FIRST_S + k * HIGHWAY_TUNNEL_STEP_S;
    // Shift clear of any interchange
    for (let guard = 0; guard < 4; guard++) {
      const slot = Math.max(0, Math.floor((startS - FIRST_EXIT_S) / EXIT_STEP_S));
      let shifted = false;
      for (let m = Math.max(0, slot - 1); m <= slot + 2; m++) {
        const raw = getRawExitSlot(m);
        if (startS + HIGHWAY_TUNNEL_LEN >= raw.exitS - 450 && startS <= raw.exitS + 520) {
          startS = raw.exitS + 560;
          shifted = true;
          break;
        }
      }
      if (!shifted) break;
    }
    tunnel = Object.freeze({ startS, endS: startS + HIGHWAY_TUNNEL_LEN, urban: false, slot: k });
    tunnelSlotCache[k] = tunnel;
  }
  return tunnel;
}

function firstExitSlotNear(s: number) {
  return s <= FIRST_EXIT_S ? 0 : Math.max(0, Math.floor((s - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
}

const HIGHWAY_ZONE: ZoneInfo = Object.freeze({ zone: 'highway', city: null, inTunnel: false });
const HIGHWAY_TUNNEL_ZONE: ZoneInfo = Object.freeze({ zone: 'highway', city: null, inTunnel: true });

function makeVisitZones(city: City) {
  const make = (zone: 'ramp_in' | 'city' | 'ramp_out', inTunnel: boolean): ZoneInfo => Object.freeze({ zone, city, inTunnel });
  return {
    rampIn: make('ramp_in', false),
    city: make('city', false),
    cityTunnel: make('city', true),
    rampOut: make('ramp_out', false)
  };
}

// A finished visit this far behind the player can no longer be seen or queried. Only the
// direction change it left behind still matters.
const VISIT_FORGET_DISTANCE = 3000;

function buildVisitLobes(forkS: number, cityIndex: number): Lobe[] {
  // Alternating gentle urban flavor while always peeling RIGHT (+K) off the highway first
  const urbanSign = cityIndex % 2 === 0 ? 1 : -1;
  // Net heading change sum(K*L/2) kept balanced so highway stays close to compass direction:
  // rampIn: +0.96 - 0.60 = +0.36 rad right toward skyline
  // city (3 sweeping boulevard bends): -0.72*s + 0.84*s - 0.60*s = -0.48*s
  // rampOut: smoothly returns back toward highway
  const kCity1 = -0.0060 * urbanSign;
  const kCity2 = 0.0066 * urbanSign;
  const kCity3 = -0.0054 * urbanSign;
  const cityNet = (kCity1 * 240 + kCity2 * 254 + kCity3 * 240) * 0.5;
  const rampInNet = (0.0112 * 170 - 0.0080 * 150) * 0.5; // +0.352 rad
  // Choose rampOut curvature so total visit net heading deflection is gentle (~0 rad)
  const desiredRampOutNet = -(rampInNet + cityNet);
  const kRampOut = clamp((2 * desiredRampOutNet) / 260, -0.0115, 0.0115);

  return [
    // rampIn [forkS, forkS + 340]: sweeping right turn off highway + S-align into boulevard
    { a: forkS + 8, L: 170, K: 0.0112, zone: 'ramp_in' },
    { a: forkS + 182, L: 150, K: -0.0080, zone: 'ramp_in' },
    // city [forkS + 340, forkS + 1760]: 3 sweeping downtown boulevard bends
    { a: forkS + 430, L: 240, K: kCity1, zone: 'city' },
    { a: forkS + 810, L: 254, K: kCity2, zone: 'city' },
    { a: forkS + 1230, L: 240, K: kCity3, zone: 'city' },
    // rampOut [forkS + 1760, forkS + 2080]: sweeping banked expressway on-ramp turn
    { a: forkS + 1790, L: 260, K: kRampOut, zone: 'ramp_out' }
  ];
}

function setBounds(out: RoadBounds, minD: number, maxD: number, shoulderLeftD: number, shoulderRightD: number, hasExitLane: boolean, hasMergeLane: boolean, bankAngle: number) {
  out.minD = wide(minD);
  out.maxD = wide(maxD);
  out.shoulderLeftD = wide(shoulderLeftD);
  out.shoulderRightD = wide(shoulderRightD);
  out.hasExitLane = hasExitLane;
  out.hasMergeLane = hasMergeLane;
  out.bankAngle = bankAngle;
  return out;
}

/** The detour that taking this exit leads to. It is the same whenever it is asked for, so the ramp can be shown in advance. */
export function planVisit({ slot, exitS, city }: ExitSlot): Visit {
  const forkS = exitS + FORK_AFTER_EXIT;
  return {
    slot,
    exitS,
    city,
    forkS,
    rampInEndS: forkS + RAMP_IN_LEN,
    cityEndS: forkS + RAMP_IN_LEN + CITY_LEN,
    endS: forkS + TOTAL_VISIT_LEN,
    elevDrop: -4.4,
    lobes: buildVisitLobes(forkS, slot),
    zones: makeVisitZones(city)
  };
}

/** How the ramp of each exit of the made-up highway leaves that. */
const splits = new Map<number, Split>();

function splitOfVisit(slot: number, forkS: number): Split {
  let split = splits.get(slot);
  if (!split) {
    const lobes = buildVisitLobes(forkS, slot);
    /** Called for one place after another, from the fork on. */
    const line = (heading: (s: number) => number): Line => {
      let x = 0, z = 0, at = 0;
      return (u, out) => {
        for (; at < u; at += 1) {
          const h = heading(forkS + at + 0.5);
          x += Math.sin(h);
          z -= Math.cos(h);
        }
        out.x = x;
        out.z = z;
        out.heading = heading(forkS + u);
      };
    };
    split = new Split(line(baseHeading), line((s) => lobes.reduce((h, lobe) => h + evalLobeHeading(lobe, s), baseHeading(s))));
    splits.set(slot, split);
  }
  return split;
}

/** How a ramp leaves the road at an exit. */
export const splitAt = ({ slot, exitS, branch }: Pick<ExitSlot, 'slot' | 'exitS' | 'branch'>) => branch?.split ?? splitOfVisit(slot, exitS + FORK_AFTER_EXIT);

/** A car's change from a road to a ramp. */
export interface Parting {
  split: Split;
  /** Where the two part, in metres along both. */
  s: number;
  exitS: number;
}

/**
 * The road ahead: highway shape, exits, city detours and tunnels, as functions of distance `s`.
 * `version` changes whenever the answers for some stretch of road may have changed, so callers
 * can cache anything they derive from it.
 */
export class CityRouteController {
  pendingEvents: RouteEvent[];
  pastHeading: number;
  visits: Visit[];
  completedVisits: Visit[];
  activeVisit: Visit | null;
  _slip: { info: ExitSlot; committedVisit: Visit | null };
  version: number;
  /** The real road that is followed instead of the made-up one, if any. */
  map: D100Map | null = null;
  /** Where a drive begins. */
  startS = 0;
  /** The exits of the real road. */
  private _exits: readonly ExitSlot[] = [];
  /** What the speed traps are rolled with. In an online room everyone shares it. */
  radars = { seed: 0, shared: false };

  constructor() {
    this.version = 0;
    this._slip = { info: getRawExitSlot(0), committedVisit: null };
    this.resetRoute();
  }

  /** Changes to another road. The drive has to start over afterwards. */
  useMap(map: D100Map | null, startS = 0) {
    this.startS = startS;
    this._follow(map);
    this.resetRoute();
  }

  _follow(map: D100Map | null) {
    this.map = map;
    // An exit keeps its number when the road is carried on
    this._exits = map?.branches.map((branch) => Object.freeze({ slot: Math.round(branch.s), exitS: branch.s - FORK_AFTER_EXIT, city: { ...KURTKOY, id: branch.exit.id, name: branch.exit.name, subtitle: branch.exit.message }, branch })) ?? [];
    this.version++;
  }

  /** Lets the road go on where it ends, in good time. */
  _carryOn(s: number) {
    let on = this.map?.carriedOn(s) ?? null;
    while (on !== this.map) {
      this._follow(on);
      on = this.map!.carriedOn(s);
    }
  }

  resetRoute() {
    this._carryOn(this.startS);
    this.activeVisit = null;
    this.completedVisits = [];
    this.visits = []; // completed visits, then the active one
    this.pastHeading = 0; // total direction change left by forgotten visits
    this.pendingEvents = [];
    this.version++;
  }

  /**
   * Which road this is, for drivers who should only see those on the same one: -1 is the first, or the D-100. 0 is the motorway, and
   * 1 and 2 are the ways back on those two.
   */
  roadAt(s: number) {
    if (!this.map) return this.activeVisit?.slot ?? -1;
    const { raw, way } = this.map.where(s);
    return raw.motorway ? (way > 0 ? 0 : 2) : way > 0 ? -1 : 1;
  }

  /** What has to be added to the metres that drivers on that road tell each other to get this route's; NaN if it is not part of this route. */
  sharedShift(road: number) {
    if (!this.map) return road === (this.activeVisit?.slot ?? -1) ? 0 : NaN;
    return road > 0 ? this.map.shift(road === 2, -1) - BACK_FROM : this.map.shift(road === 0, 1);
  }

  /** A bus stop near here. There are none on the motorway, nor on the way back. */
  stopNear(s: number, margin?: number): BusStop | null {
    return this.map ? stopNear(s, margin, this.map.stops) : null;
  }

  /** A toll plaza within `margin` of here. */
  gateNear(s: number, margin: number): TollGate | null {
    return this.map ? gateNear(this.map.tolls, s, margin) : null;
  }

  /** The same road, but going on to this visit, if one is given. */
  fork(visit: Visit | null, map = this.map): CityRouteController {
    if (map) {
      const same = new CityRouteController();
      same.startS = this.startS;
      same.radars = this.radars;
      same._follow(map);
      return same;
    }
    const other = new CityRouteController();
    other.pastHeading = this.pastHeading;
    other.radars = this.radars;
    other.completedVisits = this.visits.filter((past) => past !== visit);
    other.activeVisit = visit;
    other._refreshVisits();
    if (visit) other._forgetOldVisits(visit.forkS);
    return other;
  }

  _refreshVisits() {
    this.visits = this.activeVisit ? [...this.completedVisits, this.activeVisit] : this.completedVisits.slice();
    this.version++;
  }

  _forgetOldVisits(playerS: number) {
    const oldest = this.completedVisits[0];
    if (!oldest || playerS < oldest.endS + VISIT_FORGET_DISTANCE) return;
    for (let i = 0; i < oldest.lobes.length; i++) {
      this.pastHeading += oldest.lobes[i].K * oldest.lobes[i].L * 0.5;
    }
    this.completedVisits.shift();
    this._refreshVisits();
  }

  _findVisitAt(s: number) {
    for (let i = this.visits.length - 1; i >= 0; i--) {
      const v = this.visits[i];
      if (s >= v.forkS && s < v.endS) return v;
    }
    return null;
  }

  _isSlotSuppressed(exitS: number) {
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (exitS >= v.forkS - EXIT_SUPPRESS_BUFFER && exitS <= v.endS + EXIT_SUPPRESS_BUFFER) {
        return true;
      }
    }
    return false;
  }

  /** First exit at or after `minS` that is not swallowed by a city visit. */
  findNextExit(minS: number): ExitSlot {
    if (this.map) {
      return this._exits.find(({ exitS }) => exitS >= minS) ?? NO_EXIT;
    }
    let slot = minS <= FIRST_EXIT_S - 300
      ? 0
      : Math.max(0, Math.floor((minS - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
    let guard = 0;
    while (guard < 200) {
      const info = getRawExitSlot(slot);
      if (info.exitS >= minS && !this._isSlotSuppressed(info.exitS)) {
        return info;
      }
      slot++;
      guard++;
    }
    return getRawExitSlot(slot);
  }

  _findActiveOrRecentExitForMerge(s: number) {
    if (this.map) return null;
    // Check if s falls in a highway on-ramp merge window [exitS + 180, exitS + 430]
    // for a non-suppressed highway interchange that the player drove past
    const slot = firstExitSlotNear(s);
    for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
      const info = getRawExitSlot(k);
      if (this._isSlotSuppressed(info.exitS)) continue;
      if (s >= info.exitS + 180 && s <= info.exitS + 430) {
        return info;
      }
    }
    return null;
  }

  _findExitSlipWindowAt(s: number) {
    if (this.map) {
      const exit = this._exits.find(({ exitS }) => s >= exitS - 280 && s <= exitS + 95);
      return exit ? this._slipWindow(exit, null) : null;
    }
    // Check if s is inside a highway exit slip-lane window [exitS - 280, exitS + 95]
    const slot = firstExitSlotNear(s);
    for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
      const info = getRawExitSlot(k);
      // Note: if the player committed THIS exit, keep its slip window active up to visit.forkS!
      const committedVisit = this._findVisitNearExitSlot(info.slot);
      if (committedVisit) {
        if (s >= info.exitS - 280 && s <= committedVisit.forkS) {
          return this._slipWindow(info, committedVisit);
        }
        continue;
      }
      if (this._isSlotSuppressed(info.exitS)) continue;
      if (s >= info.exitS - 280 && s <= info.exitS + 95) {
        return this._slipWindow(info, null);
      }
    }
    return null;
  }

  _slipWindow(info: ExitSlot, committedVisit: Visit | null) {
    this._slip.info = info;
    this._slip.committedVisit = committedVisit;
    return this._slip;
  }

  _findVisitNearExitSlot(slot: number) {
    for (let i = this.visits.length - 1; i >= 0; i--) {
      if (this.visits[i].slot === slot) return this.visits[i];
    }
    return null;
  }

  _finalizeVisitIfNeeded(playerS: number) {
    if (this.activeVisit && playerS >= this.activeVisit.endS) {
      const finished = this.activeVisit;
      this.completedVisits.push(finished);
      this.activeVisit = null;
      this._refreshVisits();
      this.pendingEvents.push({ type: 'city_complete', city: finished.city });
    }
    this._forgetOldVisits(playerS);
  }

  getCurvature(s: number) {
    const currS = s || 0;
    if (this.map) return this.map.curvature(currS);
    let k = baseCurvature(currS);
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (currS <= v.forkS || currS >= v.endS) continue;
      for (let j = 0; j < v.lobes.length; j++) {
        k += evalLobeCurvature(v.lobes[j], currS);
      }
    }
    return k;
  }

  getHeading(s: number) {
    const currS = s || 0;
    if (this.map) return this.map.heading(currS);
    let h = baseHeading(currS) + this.pastHeading;
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (currS <= v.forkS) continue;
      for (let j = 0; j < v.lobes.length; j++) {
        h += evalLobeHeading(v.lobes[j], currS);
      }
    }
    return h;
  }

  getElevation(s: number) {
    const currS = s || 0;
    if (this.map) return this.map.elevation(currS);
    let e = baseElevation(currS);
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (currS <= v.forkS || currS >= v.endS) continue;
      e += evalVisitElevation(v, currS);
    }
    return e;
  }

  getSlope(s: number) {
    const currS = s || 0;
    if (this.map) return this.map.slope(currS);
    let sl = baseSlope(currS);
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (currS <= v.forkS || currS >= v.endS) continue;
      sl += evalVisitSlope(v, currS);
    }
    return sl;
  }

  isInsideAnyVisit(s: number, bufferBefore = 0, bufferAfter = 0) {
    const b0 = bufferBefore || 0;
    const b1 = bufferAfter || 0;
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (s >= v.forkS - b0 && s <= v.endS + b1) return v;
    }
    return null;
  }

  isNearInterchange(s: number, beforeM?: number, afterM?: number) {
    const b = beforeM !== undefined ? beforeM : 360;
    const a = afterM !== undefined ? afterM : 480;
    if (this.map) {
      const exit = this._exits.find(({ exitS }) => s >= exitS - b && s <= exitS + a);
      if (exit) return exit;
      // The road that one is on after the exit has the same one behind it
      const left = this.map.leftS - FORK_AFTER_EXIT;
      if (s >= left - b && s <= left + a) return { slot: 0, exitS: left, city: KURTKOY };
      const turn = this.map.turnings.find(({ from, to }) => s >= from - b && s <= to + a);
      return turn ? { slot: 0, exitS: turn.from, city: TURNING } : null;
    }
    const slot = firstExitSlotNear(s);
    for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
      const info = getRawExitSlot(k);
      if (this._isSlotSuppressed(info.exitS) && !this._findVisitNearExitSlot(info.slot)) continue;
      if (s >= info.exitS - b && s <= info.exitS + a) return info;
    }
    return null;
  }

  getHighwayTunnelAt(s: number): Tunnel | null {
    const currS = s || 0;
    if (this.map) {
      const span = this.map.tunnelAt(currS);
      return span && { startS: span[0], endS: span[1], urban: !this.map.where(currS).raw.motorway, slot: UNDERPASS_SLOT + span[0] };
    }
    if (currS < HIGHWAY_TUNNEL_FIRST_S - 200) return null;
    const visit = this._findVisitAt(currS);
    if (visit) {
      // Downtown Spire features a lit cut-and-cover underpass tunnel inside the city
      if (visit.city.id === 'spire_core') {
        const tStart = visit.rampInEndS + 520;
        const tEnd = tStart + 160;
        if (currS >= tStart && currS <= tEnd) {
          return { startS: tStart, endS: tEnd, urban: true, slot: 1000 + visit.slot };
        }
      }
      return null;
    }
    const slot = Math.max(0, Math.floor((currS - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S));
    for (let k = Math.max(0, slot - 1); k <= slot + 1; k++) {
      const tun = getRawTunnelSlot(k);
      if (this.isInsideAnyVisit(tun.startS + HIGHWAY_TUNNEL_LEN * 0.5, 220, 220)) continue;
      if (currS >= tun.startS && currS <= tun.endS) {
        return tun;
      }
    }
    return null;
  }

  getNearbyHighwayTunnel(s: number, rangeAhead: number, rangeBehind: number) {
    const currS = s || 0;
    const ahead = rangeAhead || 700;
    const behind = rangeBehind || 180;
    const res: Tunnel[] = [];
    if (this.map) {
      for (const [a, b] of this.map.meta.tunnels) {
        if (b >= currS - behind && a <= currS + ahead) res.push({ startS: a, endS: b, urban: !this.map.where(a).raw.motorway, slot: UNDERPASS_SLOT + a });
      }
      return res;
    }
    const minSlot = Math.max(0, Math.floor((currS - behind - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S) - 1);
    const maxSlot = Math.max(0, Math.floor((currS + ahead - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S) + 1);
    for (let k = minSlot; k <= maxSlot; k++) {
      const tun = getRawTunnelSlot(k);
      if (tun.endS < currS - behind || tun.startS > currS + ahead) continue;
      if (this.isInsideAnyVisit(tun.startS + HIGHWAY_TUNNEL_LEN * 0.5, 220, 220)) continue;
      res.push(tun);
    }
    // Also check urban underpass in spire_core
    const visits = this.visits;
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      if (v.city.id !== 'spire_core') continue;
      const tStart = v.rampInEndS + 520;
      const tEnd = tStart + 160;
      if (tEnd >= currS - behind && tStart <= currS + ahead) {
        res.push({ startS: tStart, endS: tEnd, urban: true, slot: 1000 + v.slot });
      }
    }
    return res;
  }

  /** Returns a shared, read-only record: compare its fields, never modify it. */
  getZoneInfo(s: number): ZoneInfo {
    const currS = s || 0;
    if (this.map && currS >= this.map.forkS && currS < this.map.forkS + LINK_ONE_WAY) return LINK_ZONE;
    const turn = this.map?.turnAt(currS);
    if (turn) return turn.joins ? JOIN_ZONE : TURN_ZONE;
    const visit = this._findVisitAt(currS);
    if (!visit) return this.getHighwayTunnelAt(currS) ? HIGHWAY_TUNNEL_ZONE : HIGHWAY_ZONE;
    if (currS < visit.rampInEndS) return visit.zones.rampIn;
    if (currS < visit.cityEndS) return this.getHighwayTunnelAt(currS) ? visit.zones.cityTunnel : visit.zones.city;
    return visit.zones.rampOut;
  }

  /** Pass `out` to reuse one record instead of creating a new one. */
  getUpcomingExitInfo(s: number, out = {} as UpcomingExit): UpcomingExit {
    const currS = s || 0;
    const visit = this._findVisitAt(currS);

    out.exitLaneCenterD = EXIT_LANE_CENTER_D;
    out.mergeLaneCenterD = MERGE_LANE_CENTER_D;

    if (visit) {
      const next = this.findNextExit(visit.endS + EXIT_SUPPRESS_BUFFER);
      out.slot = next.slot;
      out.exitS = next.exitS;
      out.distToExit = next.exitS - currS;
      out.city = next.city;
      out.inExitLaneWindow = false;
      out.inMergeWindow = false;
      out.mergeExitS = null;
      return out;
    }

    // Keep an exit as the upcoming one until its lane has closed
    const next = this.findNextExit(currS - 20);
    const committedVisit = this._findVisitNearExitSlot(next.slot);
    const slipEnd = committedVisit ? committedVisit.forkS : next.exitS + 20;
    const mergeSlot = this._findActiveOrRecentExitForMerge(currS);
    out.slot = next.slot;
    out.exitS = next.exitS;
    out.distToExit = next.exitS - currS;
    out.city = next.city;
    out.inExitLaneWindow = currS >= next.exitS - 280 && currS <= slipEnd;
    out.inMergeWindow = !!mergeSlot;
    out.mergeExitS = mergeSlot ? mergeSlot.exitS : null;
    return out;
  }

  /** Pass `out` to reuse one record instead of creating a new one. */
  getRoadBounds(s: number, out = {} as RoadBounds): RoadBounds {
    const currS = s || 0;
    const curv = this.getCurvature(currS);
    const visit = this._findVisitAt(currS);

    if (!visit) {
      const minD = -8.55;
      let maxD = 9.55;
      const shoulderLeftD = -7.25;
      let shoulderRightD = 7.25;
      let hasExitLane = false;
      let hasMergeLane = false;

      const slipWin = this._findExitSlipWindowAt(currS), stop = this.stopNear(currS);
      const since = this.map ? currS - this.map.leftS : NaN;
      if (since > -320 && since < 2 * LANE_CLOSES) {
        // Out of the exit lane, into the lanes of the other road
        const w = Math.min(smoothstep(-320, -260, since), 1 - this._laneGone(since));
        maxD = lerp(9.55, EXIT_EDGE, w);
        shoulderRightD = lerp(7.25, EXIT_LINE, w);
      } else if (stop) {
        const w = bayWidth(currS - stop.s);
        maxD = lerp(9.55, 13.25, w);
        shoulderRightD = lerp(7.25, 12.9, w);
      } else if (slipWin) {
        const exS = slipWin.info.exitS;
        if (slipWin.committedVisit) {
          // Committed exit: widen smoothly from exS - 280 .. exS - 220 and stay wide until forkS
          const w = smoothstep(exS - 280, exS - 220, currS);
          maxD = lerp(9.55, 13.25, w);
          shoulderRightD = lerp(7.25, 11.35, w);
          hasExitLane = currS >= exS - 280 && currS <= slipWin.committedVisit.forkS;
        } else {
          // Uncommitted highway pass-by: open over [exS - 280, exS - 220], stay wide up to the fork, taper back where the ramp's own surface begins
          const openW = smoothstep(exS - 280, exS - 220, currS);
          const closeW = 1 - smoothstep(exS + 40, exS + 95, currS);
          const w = Math.min(openW, closeW);
          maxD = lerp(9.55, 13.25, w);
          shoulderRightD = lerp(7.25, 11.35, w);
          hasExitLane = currS >= exS - 280 && currS <= exS + 20;
        }
      } else {
        const mergeInfo = this._findActiveOrRecentExitForMerge(currS);
        if (mergeInfo) {
          const exS = mergeInfo.exitS;
          const openW = smoothstep(exS + 180, exS + 220, currS);
          const closeW = 1 - smoothstep(exS + 380, exS + 430, currS);
          const w = Math.min(openW, closeW);
          maxD = lerp(9.55, 13.25, w);
          shoulderRightD = lerp(7.25, 11.35, w);
          hasMergeLane = true;
        }
      }

      const bankAngle = clamp(curv * 3.5, -0.04, 0.04);
      return setBounds(out, minD, maxD, shoulderLeftD, shoulderRightD, hasExitLane, hasMergeLane, bankAngle);
    }

    // Inside a visit: ramp_in, city, or ramp_out
    if (currS < visit.rampInEndS) {
      // Funnel maxD smoothly from 13.25 back to 8.85, once the ramp is a road of its own
      const { gore } = splitAt(visit), funnelT = smoothstep(gore + LANE_ENDS, gore + LANE_ENDS + 130, currS - visit.forkS);
      const minD = lerp(-8.55, -8.15, funnelT);
      const maxD = lerp(EXIT_EDGE, 8.85, funnelT);
      const shoulderLeftD = lerp(-7.25, -7.55, funnelT);
      const shoulderRightD = lerp(EXIT_LINE, 7.55, funnelT);

      // Smooth banking blend into sweeping off-ramp superelevation (up to +-0.08 rad)
      const enterRamp = smoothstep(visit.forkS, visit.forkS + 40, currS);
      const exitRamp = smoothstep(visit.rampInEndS - 45, visit.rampInEndS, currS);
      const rampBankGain = lerp(lerp(3.5, 6.95, enterRamp), 4.0, exitRamp);
      const bankAngle = clamp(curv * rampBankGain, -0.08, 0.08);

      return setBounds(out, minD, maxD, shoulderLeftD, shoulderRightD, false, false, bankAngle);
    }

    if (currS < visit.cityEndS) {
      const bankAngle = clamp(curv * 4.0, -0.05, 0.05);
      return setBounds(out, -8.15, 8.85, -7.55, 7.55, false, false, bankAngle);
    }

    // ramp_out [visit.cityEndS, visit.endS]
    const outT = smoothstep(visit.endS - 120, visit.endS, currS);
    const minD = lerp(-8.15, -8.55, outT);
    const maxD = lerp(8.85, 9.55, outT);
    const shoulderLeftD = lerp(-7.55, -7.25, outT);
    const shoulderRightD = lerp(7.55, 7.25, outT);
    const enterOut = smoothstep(visit.cityEndS, visit.cityEndS + 40, currS);
    const exitOut = smoothstep(visit.endS - 45, visit.endS, currS);
    const rampOutGain = lerp(lerp(4.0, 6.95, enterOut), 3.5, exitOut);
    const bankAngle = clamp(curv * rampOutGain, -0.08, 0.08);

    return setBounds(out, minD, maxD, shoulderLeftD, shoulderRightD, false, false, bankAngle);
  }

  /** 0 to 1: how far the lane that led to an exit has ended, `u` metres along the ramp. */
  private _laneGone(u: number) {
    const gore = this.map!.leaves?.split.gore ?? 0, from = gore + LANE_ENDS, bridge = this.map!.turnings[0]?.over?.bridge[0] ?? Infinity;
    return smoothstep(from, Math.min(from + LANE_CLOSES, bridge), u);
  }

  /** The exit whose ramp lies right beside the road here, from where the two part to where the rails between them begin. */
  _rampBeside(s: number): ExitSlot | null {
    if (this.activeVisit && s >= this.activeVisit.forkS) return null;
    const exit = this.findNextExit(s - FORK_AFTER_EXIT - 300);
    if (!(s > exit.exitS + FORK_AFTER_EXIT)) return null;
    return s < exit.exitS + FORK_AFTER_EXIT + splitAt(exit).nose ? exit : null;
  }

  /** Where no rail keeps the two apart, a car may drive on from a road to its ramp, and from a ramp to the road that it joins. */
  openSides(bounds: RoadBounds, s: number) {
    const exit = this._rampBeside(s);
    if (exit) splitAt(exit).widen(bounds, s - exit.exitS - FORK_AFTER_EXIT, wide(EXIT_EDGE), wide(EXIT_LINE));
    const meets = this.map?.turnAt(s)?.meets;
    if (meets && meets.s - s < meets.split.gore) {
      const { d } = meets.split.where(meets.s - s);
      if (d <= 0) return bounds;
      bounds.minD -= d;
      bounds.shoulderLeftD -= d;
    }
    return bounds;
  }

  /** Takes the exit if the car is on its ramp by now. Then the car's place has to be that on the ramp from now on. */
  checkExitCommit(playerS: number, playerD: number): Parting | null {
    this._carryOn(playerS);
    this._finalizeVisitIfNeeded(playerS);
    if (this.activeVisit) return null;
    const exit = this._rampBeside(playerS);
    if (!exit) return null;
    const split = splitAt(exit), { exitS, city, branch } = exit, s = exitS + FORK_AFTER_EXIT;
    if (!split.takes(playerS - s, playerD)) return null;
    if (branch) {
      this._follow(branch.map);
      this.pendingEvents.push({ type: 'link', city });
    } else {
      this.activeVisit = planVisit(exit);
      this._refreshVisits();
      this.pendingEvents.push({ type: 'city_enter', city });
    }
    return { split, s, exitS };
  }

  consumeRouteEvents(playerS: number) {
    this._finalizeVisitIfNeeded(playerS);
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents.slice();
    this.pendingEvents.length = 0;
    return out;
  }
}

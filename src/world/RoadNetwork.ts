import { islandHalf, PLATFORM, PLATFORM_DEPTH } from '../sim/busStops';
import { LINK_RAMP, type D100Map, type Turning } from '../sim/d100';
import { narrow, wide } from '../core/lanes';
import { smoothstep } from '../core/math';
import { RoadFeatures } from '../sim/roadFeatures';
import { planVisit, type City, type CityRouteController, type ExitSlot, type Tunnel, type Visit } from '../sim/route';
import type { RoadBounds, Zone } from '../sim/types';
import { RoadPath } from './RoadPath';

export const LAMP_SPACING = 48;

/** How far a ramp is shown before the player has taken it. */
export const RAMP_PREVIEW = 860;
/** How far the highway is still shown after the player has left it. */
const LEFTOVER_LENGTH = 1300;

/** Everything about one cross-section of a road. */
export interface Row {
  s: number;
  zone: Zone;
  city: City | null;
  /** Edges of the paved surface for our direction. */
  left: number;
  right: number;
  /** Where the solid edge lines are. */
  lineLeft: number;
  lineRight: number;
  /** 0 to 1: how far an extra lane on the right has opened. */
  extraLane: number;
  /** Whether the other direction's carriageway is on the left. */
  opposing: boolean;
  railLeft: boolean;
  railRight: boolean;
  /** Whether the ground falls away on the right, or another road lies there. */
  vergeRight: boolean;
  tunnel: Tunnel | null;
  /** 0 to 1: how much of a street this is rather than a highway. */
  urban: number;
  /** Whether a bridge carries the road here. */
  bridge: boolean;
  /** How far a joining street's asphalt reaches beyond our edge, and beyond the other direction's. */
  openRight: number;
  openLeft: number;
  /** How deep the platform of a bus stop is here, on the plans, and half the width of the island before it, in metres; 0 where there is none. */
  platform: number;
  island: number;
}

export const OPPOSING_OUTER = -25.9;
export const OPPOSING_INNER = -9.8;
export const MEDIAN_D = -9.45;
/** Real places, not those on the plans. */
export const OPPOSING_LANES = [-14.3, -18, -21.7].map(wide);

/** How far past the end of a road the other side of it is still that road's, and how long a road is kept that was joined. */
const ROUND_THE_BEND = 150, JOINED_KEPT = 420;
/** A road that leads over the one it leaves ends up on the other side of that, so the other way along it takes its place. In metres after the exit: as soon as it is all built, and at the latest. */
const OVER_IT = [330, 620] as const;
/** The pavement of two roads touches so many metres before there is no rail between them any more. */
const TOUCHING = 50;
/** So far beside the pavement a line is not seen. */
const NO_LINE = 60;

const place = { s: 0, d: 0 };
const spot = { x: 0, y: 0, z: 0 };

/** One road through the world: the highway, or the way through a city. */
export class Strand {
  readonly path: RoadPath;
  readonly features: RoadFeatures;
  private readonly bounds = {} as RoadBounds;
  /** Nothing of it is shown before this distance. */
  since = -Infinity;
  /** The road that this one comes to, and the turning that leads there. */
  joins: { other: Strand; turn: Turning } | null = null;
  /** The turning by which another road comes to this one. */
  joined: Turning | null = null;
  /** From here on it is built, but not shown yet. */
  waits = Infinity;
  /** Nothing of it is shown any more. */
  gone = false;

  constructor(
    readonly route: CityRouteController,
    readonly parent: Strand | null,
    /** Where it starts to be a road of its own. */
    readonly from: number,
    /** Number of the exit that leads here, for a road that splits off. */
    readonly slot: number | null,
    /** Nothing of it is shown beyond this distance. */
    public to: number
  ) {
    this.path = new RoadPath(route, parent?.path ?? null, from);
    this.features = new RoadFeatures(route);
  }

  /** A place on the plans in the world: `d` metres right of the middle and `up` above the surface. */
  point<T extends { x: number; y: number; z: number }>(s: number, d: number, up: number, out: T): T {
    return this.path.point(s, wide(d), up, out);
  }

  /** The right edge of the pavement, without looking at the road it splits from. */
  private rightEdge(s: number) {
    const { maxD } = this.route.getRoadBounds(s, this.bounds);
    return maxD + 0.75 * 1.1;
  }

  row(s: number, out: Row = {} as Row): Row {
    const { route } = this;
    const zone = route.getZoneInfo(s);
    const b = route.getRoadBounds(s, this.bounds);
    out.s = s;
    out.zone = zone.zone;
    out.city = zone.city;
    out.lineLeft = narrow(b.shoulderLeftD) - 0.12;
    out.lineRight = narrow(b.shoulderRightD) + 0.12;
    out.extraLane = zone.zone === 'highway' ? smoothstep(7.5, 11, out.lineRight - 0.12) : 0;
    out.tunnel = route.getHighwayTunnelAt(s);
    out.opposing = zone.zone !== 'ramp_in';
    out.urban = 0;
    out.bridge = !!route.map?.bridgeAt(s);
    out.openRight = (!out.bridge && !out.tunnel && route.map?.opening(s, 1)) || 0;
    out.openLeft = (!out.bridge && !out.tunnel && route.map?.opening(s, -1)) || 0;
    const stop = route.stopNear(s), ds = stop ? s - stop.s : 0;
    out.platform = stop && Math.abs(ds) <= PLATFORM ? PLATFORM_DEPTH : 0;
    out.island = stop ? Math.max(0, islandHalf(ds)) : 0;
    if (stop && Math.abs(ds) < PLATFORM + 8) out.openRight = 0;
    const city = zone.city && !route.map ? route.visits[route.visits.length - 1] : null;
    if (city && zone.zone !== 'ramp_in') {
      out.urban = smoothstep(city.rampInEndS - 30, city.rampInEndS + 10, s) * (1 - smoothstep(city.cityEndS, city.cityEndS + 60, s));
    }
    out.left = out.opposing ? MEDIAN_D + 0.1 : narrow(b.minD) - 0.7;
    out.right = narrow(b.maxD) + 0.75;
    out.railLeft = !out.opposing;
    out.railRight = out.urban < 0.5;
    out.vergeRight = true;

    // Where a ramp still runs beside the highway, the highway's own surface takes over
    if (this.parent && s < this.from + (route.map ? LINK_RAMP : 170) && zone.zone === 'ramp_in') {
      const edge = this.clearOf(this.parent, s);
      if (edge > out.left - 1.6) {
        out.left = Math.max(out.left, edge);
        out.lineLeft = Math.max(out.lineLeft, edge + 0.9);
        out.railLeft = false;
      }
    }
    if (this.joins && s > this.joins.turn.to - this.joins.turn.meets!.split.gore - TOUCHING && s < this.joins.turn.to) {
      const edge = this.clearOf(this.joins.other, s);
      if (edge > out.left - 1.6) {
        out.left = Math.max(out.left, edge);
        // No line between the two from there on
        out.lineLeft = Math.min(out.lineLeft, edge - NO_LINE);
        out.railLeft = false;
        if (out.left > out.right - 1) out.railRight = false;
        out.right = Math.max(out.right, out.left + 0.02);
      }
    }
    if (zone.zone === 'highway' && this.isBesideRamp(s)) out.railRight = out.vergeRight = false;
    if (this.joined) {
      const { to, meets } = this.joined, { together, nose } = meets!.split, left = to - s;
      if (left > together && left < nose) out.railRight = false;
      if (left > together && left < nose - 20) {
        out.vergeRight = false;
        out.lineRight += NO_LINE;
      }
    }
    return out;
  }

  /** Whether the road that it comes to is drawn here in its place. */
  hides(from: number) {
    return this.joins !== null && from >= this.joins.turn.to - 144 && from < this.joins.turn.to;
  }

  /** The `d` on this road at which the pavement of `other` ends. */
  private clearOf(other: Strand, s: number) {
    let low = -30;
    let high = 16;
    for (let i = 0; i < 12; i++) {
      const d = (low + high) / 2;
      this.point(s, d, 0, spot);
      other.path.locate(spot.x, spot.z, s, place);
      if (place.d > other.rightEdge(place.s) - 0.05) high = d;
      else low = d;
    }
    return high;
  }

  private isBesideRamp(s: number) {
    return this.route._rampBeside(s) !== null || this.route._rampBeside(s + 4) !== null;
  }
}

/** The road being driven, and the ones that split off from it. */
export class RoadNetwork {
  current: Strand;
  strands: Strand[] = [];
  private seenVisit: Visit | null = null;
  private readonly ramps = new Map<number, Strand>();
  /** The road whose neighbours were added last. */
  private sceneryOf: D100Map | null = null;
  /** Whether everything that is shown, or soon will be, has been built. */
  settled = false;

  constructor(private readonly route: CityRouteController, public viewDistance: number) {
    this.reset();
  }

  reset() {
    this.ramps.clear();
    this.sceneryOf = null;
    this.seenVisit = this.route.activeVisit;
    this.current = new Strand(this.route.fork(this.route.activeVisit), null, -Infinity, null, 0);
    this.strands = [this.current];
  }

  /** Call every frame, after the simulation. */
  update(playerS: number) {
    const { route, ramps } = this;
    const { activeVisit } = route;
    if (route.map !== this.current.route.map) {
      const taken = this.current.route.map?.branches.find((branch) => branch.leadsTo(route.map));
      if (taken) {
        const exit = this.current.route.findNextExit(taken.s - 60);
        this.follow(ramps.get(exit.slot) ?? this.addRamp(exit), exit.slot);
      } else {
        this.current.route._follow(route.map);
      }
    }
    if (activeVisit && activeVisit !== this.seenVisit) {
      this.seenVisit = activeVisit;
      this.follow(ramps.get(activeVisit.slot) ?? this.addRamp({ slot: activeVisit.slot, exitS: activeVisit.exitS, city: activeVisit.city }), activeVisit.slot);
    }
    this.current.to = Math.max(this.current.to, Math.min(playerS + this.viewDistance, this.turning(playerS)));

    // Ramps ahead, on the road being driven
    let from = playerS - 400;
    for (let guard = 0; guard < 4; guard++) {
      const exit = this.current.route.findNextExit(from);
      if (exit.exitS > playerS + this.viewDistance - 300) break;
      if (!ramps.has(exit.slot)) this.addRamp(exit);
      from = exit.exitS + 10;
    }
    this.strands = this.strands.filter((strand) => {
      if (strand === this.current) return true;
      if (strand.gone) return false;
      if (strand.joined) return playerS < strand.joined.to + JOINED_KEPT;
      if (strand === this.current.parent) return playerS < this.current.from + LEFTOVER_LENGTH;
      const keep = playerS < strand.from + 700;
      if (!keep && strand.slot !== null) ramps.delete(strand.slot);
      return keep;
    });
  }

  /** What a turning ahead changes. Returns how far the road may be shown for now. */
  private turning(playerS: number) {
    const { current } = this, { map } = current.route, turn = map?.turnings[0];
    if (!turn) return Infinity;
    if (!turn.joins) {
      // Once round it leads along its own other side, where the same ground must not be drawn twice
      if (playerS < turn.from + ROUND_THE_BEND) return turn.to;
      current.since = turn.from;
      return Infinity;
    }
    if (this.sceneryOf !== map && playerS < turn.to && playerS + this.viewDistance > turn.from - 300) {
      this.sceneryOf = map;
      let other: Strand | null = null;
      for (const { map: seen, from, to, splits } of map!.scenery) {
        other = new Strand(current.route.fork(null, seen), splits ? other : null, from, null, to);
        other.joined = turn;
        if (!splits) current.joins = { other, turn };
        if (turn.over) {
          current.waits = turn.to;
          other.waits = -Infinity;
        }
        this.strands.push(other);
      }
    }
    if (turn.over && current.waits < Infinity && playerS > turn.from + (this.settled ? OVER_IT[0] : OVER_IT[1])) {
      current.waits = Infinity;
      if (current.joins) current.joins.other.waits = Infinity;
      if (current.parent) current.parent.gone = true;
    }
    return Infinity;
  }

  /** The car is on one of the ramps now. */
  private follow(ramp: Strand, slot: number) {
    this.ramps.delete(slot);
    this.current.to = Math.min(this.current.to, ramp.from + LEFTOVER_LENGTH);
    this.current = ramp;
  }

  private addRamp(exit: ExitSlot) {
    const { route } = this.current;
    const { branch } = exit, visit = branch ? null : planVisit(exit), from = branch?.s ?? visit!.forkS;
    const strand = new Strand(route.fork(visit, branch?.map), this.current, from, exit.slot, from + RAMP_PREVIEW);
    this.ramps.set(exit.slot, strand);
    this.strands.push(strand);
    return strand;
  }
}

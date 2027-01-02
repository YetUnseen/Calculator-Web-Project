import type { D100Map } from '../sim/d100';
import { GATE_LIMIT_KMH } from '../sim/tolls';
import type { UpcomingExit, ZoneInfo } from '../sim/types';
import { toDisplaySpeed } from './format';

export interface NavInfo {
  /** The road or town the car is in. */
  road: string;
  /** What comes next, and how far away it is. */
  next: string;
  distance: string;
  /** Number of the next exit, or nothing. */
  exit: string;
  caution: string;
  state: '' | 'exit' | 'city' | 'ramp' | 'real';
  inCity: boolean;
  cityMult: number;
}

/** Metres in steps that are easy to read at speed. */
export function roughDistance(meters: number) {
  const m = Math.max(0, meters);
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10} m`;
}

/** Where the way to the motorway becomes that. */
const MOTORWAY_FROM = 21500;
/** How far ahead the exit to it is announced. */
const ANNOUNCED = 1600;

/** What the route display says on a real road. */
export function describeD100(map: D100Map, zone: ZoneInfo, s: number, curvature: number, jammed: boolean, out: NavInfo) {
  const next = map.places[map.nextPlace(s)];
  const here = map.places[map.nextPlace(s) - 1];
  out.inCity = false;
  out.cityMult = 1;
  out.exit = '';
  out.state = 'real';
  const [from, to] = map.meta.bosphorus ?? [0, 0];
  const { raw: { motorway }, s: at, turn } = map.where(s);
  const number = !motorway ? 'D-100' : at < MOTORWAY_FROM ? 'Kurtköy link' : 'O-7';
  out.road = turn ? number : zone.inTunnel ? `${number} ${motorway ? 'tunnel' : 'underpass'}` : s > from && s < to ? '15 July Martyrs Bridge' : `${number} ${here?.name ?? ''}`.trim();
  // The road goes on beyond its end, but one has to know in time that it turns there
  const ahead = turn ?? map.turnAhead(s), end = ahead?.from ?? map.endS;
  if (turn || next.s > end || next.s < s) {
    out.next = !ahead ? 'Turning' : ahead.joins && !ahead.over ? 'On to the D-100' : `Back to ${ahead.towards}`;
    out.distance = turn ? '' : roughDistance(end - s);
  } else {
    out.next = next.name;
    out.distance = roughDistance(next.s - s);
  }
  const gate = map.tolls.find((each) => each.s > s && each.s - s < 1000);
  out.caution = gate ? `Toll ${roughDistance(gate.s - s)}, slow to ${GATE_LIMIT_KMH}` : ahead && !turn && ahead.from - s < 700 ? 'Slow, turn ahead' : Math.abs(curvature) > 0.0024 ? 'Curve ahead' : jammed ? 'Heavy traffic' : '';
  for (const branch of map.branches) {
    const left = branch.s - 40 - s;
    if (left >= ANNOUNCED || s > branch.s + 200 || (s > branch.s && s > branch.s + branch.split.settled)) continue;
    out.next = branch.exit.name;
    out.distance = left < 280 ? 'keep right' : `exit ${roughDistance(left)}`;
    break;
  }
}

/** What the route display says at this point of the road. */
export function describeRoute(zone: ZoneInfo, exit: UpcomingExit, curvature: number, metric: boolean, out: NavInfo) {
  out.inCity = zone.zone === 'city';
  out.cityMult = zone.city ? zone.city.cashMult : 1;
  out.road = zone.inTunnel ? 'Interstate 101 tunnel' : 'Interstate 101';
  out.distance = '';
  out.exit = '';
  out.state = '';
  out.caution = Math.abs(curvature) > 0.0024 ? 'Curve ahead' : '';

  if (zone.zone === 'city') {
    out.road = zone.city.name;
    out.next = 'Follow the boulevard back to the highway';
    out.state = 'city';
    return;
  }
  if (zone.zone === 'ramp_in' || zone.zone === 'ramp_out') {
    const arriving = zone.zone === 'ramp_in';
    out.road = arriving ? 'Exit ramp' : 'Entrance ramp';
    out.next = arriving ? `Into ${zone.city.name}` : 'Merge onto Interstate 101';
    out.state = 'ramp';
    out.caution = `Curve ${toDisplaySpeed(80, metric)}`;
    return;
  }

  out.exit = String(exit.slot + 1);
  out.next = exit.city.name;
  out.distance = roughDistance(exit.distToExit);
  if (exit.inMergeWindow && !exit.inExitLaneWindow) out.caution = 'Merging traffic';
  if (exit.inExitLaneWindow) {
    out.distance = 'Keep right';
    out.state = 'exit';
  }
}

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
  state: '' | 'exit' | 'city' | 'ramp';
  inCity: boolean;
  cityMult: number;
}

/** Metres in steps that are easy to read at speed. */
export function roughDistance(meters: number) {
  const m = Math.max(0, meters);
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10} m`;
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

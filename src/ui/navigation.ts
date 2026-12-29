import { toDisplaySpeed } from './format';

import type { UpcomingExit, ZoneInfo } from '../sim/types';

export interface NavInfo {
  zoneName: string;
  prompt: string;
  state: string;
  advisory: string;
  inCity: boolean;
  cityMult: number;
}

/**
 * What the route display says at this point of the road.
 * @param {object} zone from CityRouteController.getZoneInfo()
 * @param {object} exit from CityRouteController.getUpcomingExitInfo()
 * @param {object} out receives zoneName, prompt, state, advisory, inCity and cityMult
 */
export function describeRoute(zone: ZoneInfo, exit: UpcomingExit, curvature: number, metric: boolean, out: NavInfo) {
  out.inCity = zone.zone === 'city';
  out.cityMult = zone.city ? zone.city.cashMult : 1;
  out.zoneName = zone.inTunnel ? 'I-101 TUNNEL' : 'INTERSTATE 101';
  out.prompt = '';
  out.state = '';
  out.advisory = Math.abs(curvature) > 0.0024 ? 'CURVE AHEAD' : '';

  if (zone.zone === 'city') {
    const { city } = zone;
    out.zoneName = `${city.name.toUpperCase()} · ${city.cashMult.toFixed(2)}x`;
    out.prompt = `CITY BOULEVARD · LIMIT ${toDisplaySpeed(city.speedLimitKmh, metric)}`;
    out.state = 'city-active';
    return;
  }
  if (zone.zone === 'ramp_in' || zone.zone === 'ramp_out') {
    const { city } = zone;
    const arriving = zone.zone === 'ramp_in';
    out.zoneName = arriving ? 'OFF-RAMP TURN' : 'ON-RAMP MERGE';
    out.prompt = arriving ? `ENTERING ${city.name.toUpperCase()}` : 'INTERSTATE 101 ↗ MERGE AHEAD';
    out.state = 'ramp-turn';
    out.advisory = `RAMP CURVE ${toDisplaySpeed(80, metric)}`;
    return;
  }

  const name = `EXIT ${exit.slot + 1}`;
  if (exit.inMergeWindow && !exit.inExitLaneWindow) {
    out.prompt = `MERGE ZONE · WATCH RIGHT · ${name} NEXT`;
    return;
  }
  const distance = Math.max(0, Math.round(exit.distToExit));
  out.prompt = `${name} · ${exit.city.name.toUpperCase()} · ${distance}m`;
  if (exit.inExitLaneWindow) {
    out.prompt += ' ↗ KEEP RIGHT';
    out.state = 'exit-open';
  }
}

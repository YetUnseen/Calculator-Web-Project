import { wide } from '../core/lanes';
import { hash01 } from '../core/math';
import type { CityRouteController } from './route';
import type { HazardInfo, RadarInfo } from './types';

export interface RadarSlot {
  readonly slot: number;
  readonly radarS: number;
  readonly limitKmh: number;
}

export interface HazardSlot {
  readonly slot: number;
  readonly hazardS: number;
  readonly d: number;
  readonly length: number;
  readonly width: number;
}

const RADAR_FIRST_S = 1850;
const RADAR_STEP = 2850;
const RADAR_WARN_DIST = 380;
export const RADAR_LIMITS_KMH = [110, 130, 100, 120, 90, 140, 80, 70];
const INVENTED_LIMITS = 6;
const RAMP_LIMIT_KMH = 80;

const HAZARD_FIRST_S = 680;
const HAZARD_STEP = 1120;
const HAZARD_D = wide(8.72);
const HAZARD_LENGTH = 4.65;
const HAZARD_WIDTH = 1.86;

/**
 * Speed traps and broken-down cars beside the road. Positions are fixed for a given route, so
 * they are worked out once and forgotten when the route changes (taking or leaving an exit).
 */
export class RoadFeatures {
  hazards: Map<any, any>;
  radars: Map<any, any>;
  version: number;
  route: CityRouteController;

  constructor(route: CityRouteController) {
    this.route = route;
    this.version = -1;
    this.radars = new Map();
    this.hazards = new Map();
  }

  _syncWithRoute() {
    if (this.version === this.route.version) return;
    this.version = this.route.version;
    this.radars.clear();
    this.hazards.clear();
  }

  _isBlocked(s: number) {
    return !!(
      this.route.isNearInterchange(s, 360, 480) ||
      this.route.isInsideAnyVisit(s, 140, 140) ||
      this.route.getHighwayTunnelAt(s) ||
      this.route.map?.bridgeAt(s) ||
      this.route.stopNear(s, 90) ||
      this.route.gateNear(s, 560)
    );
  }

  getRadarBySlot(slot: number) {
    this._syncWithRoute();
    const k = Math.max(0, Math.floor(slot || 0));
    let radar = this.radars.get(k);
    if (!radar) {
      const jitter = k === 0 ? 0 : Math.round((hash01(k * 17.3 + 5.1) - 0.5) * 600);
      let radarS = RADAR_FIRST_S + k * RADAR_STEP + jitter;
      for (let guard = 0; guard < 12 && this._isBlocked(radarS); guard++) radarS += 460;
      const limitKmh = this.route.map?.limitAt(radarS) ?? RADAR_LIMITS_KMH[k % INVENTED_LIMITS];
      radar = Object.freeze({ slot: k, radarS, limitKmh });
      this.radars.set(k, radar);
    }
    return radar;
  }

  /** The number of a speed trap, or of a broken-down car, that is surely not beyond `s`. */
  radarSlotBefore(s: number) {
    return s <= RADAR_FIRST_S - 400 ? 0 : Math.max(0, Math.floor((s - RADAR_FIRST_S) / RADAR_STEP) - 1);
  }

  hazardSlotBefore(s: number) {
    return s <= HAZARD_FIRST_S - 260 ? 0 : Math.max(0, Math.floor((s - HAZARD_FIRST_S) / HAZARD_STEP) - 1);
  }

  _nextRadar(s: number) {
    let slot = this.radarSlotBefore(s);
    let radar = this.getRadarBySlot(slot);
    while (radar.radarS < s) radar = this.getRadarBySlot(++slot);
    return radar;
  }

  /** The next speed trap and the speed limit that applies at `s`. */
  getRadarInfo(s: number, out = {} as RadarInfo): RadarInfo {
    const currS = s || 0;
    const radar = this._nextRadar(currS);
    const zoneInfo = this.route.getZoneInfo(currS);
    out.slot = radar.slot;
    out.radarS = radar.radarS;
    out.distToRadar = radar.radarS - currS;
    if (zoneInfo.zone === 'highway') {
      out.limitKmh = this.route.map?.limitAt(currS) ?? radar.limitKmh;
      out.nearby = out.distToRadar <= RADAR_WARN_DIST;
    } else {
      out.limitKmh = zoneInfo.zone === 'city' ? zoneInfo.city.speedLimitKmh : this.route.map?.turnAt(currS) ? this.route.map.limitAt(currS) : RAMP_LIMIT_KMH;
      out.nearby = false;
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
        const radar = this._nextRadar(Math.max(0, hazardS - 200));
        if (Math.abs(hazardS - radar.radarS) >= 180 && !this._isBlocked(hazardS)) break;
        hazardS += 380;
      }
      hazard = Object.freeze({ slot: k, hazardS, d: HAZARD_D, length: HAZARD_LENGTH, width: HAZARD_WIDTH });
      this.hazards.set(k, hazard);
    }
    return hazard;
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

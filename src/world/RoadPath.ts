import { clamp } from '../core/math';
import type { CityRouteController } from '../sim/route';

const STEP = 2;
const START_S = -1200;

/** A place on the road: where its middle is, which way it leads and how it tilts. */
export interface Frame {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Radians; positive raises the left side. */
  bank: number;
  /** Rise per metre. */
  slope: number;
}

export interface Place {
  s: number;
  d: number;
}

const lookup: Frame = { x: 0, y: 0, z: 0, heading: 0, bank: 0, slope: 0 };

/**
 * The road as a line through the world. The route only says how the road bends and rises at each
 * distance `s`; adding that up gives real positions, so the world stays put as the car moves.
 */
export class RoadPath {
  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private heading: (s: number) => number;

  /**
   * @param route what the road does at each distance
   * @param parent the road this one splits off from, which it follows until `splitS`
   */
  constructor(readonly route: CityRouteController, readonly parent: RoadPath | null = null, readonly splitS = -Infinity) {
    this.heading = (s) => route.getHeading(s);
    if (parent) {
      const count = Math.floor((splitS - START_S) / STEP);
      parent.reach(splitS);
      this.xs = parent.xs.slice(0, count);
      this.zs = parent.zs.slice(0, count);
    } else {
      this.xs.push(0);
      this.zs.push(0);
    }
  }

  private reach(s: number) {
    const need = Math.ceil((s - START_S) / STEP) + 2;
    const { xs, zs } = this;
    while (xs.length < need) {
      const i = xs.length - 1;
      const h = this.heading(START_S + (i + 0.5) * STEP);
      xs.push(xs[i] + Math.sin(h) * STEP);
      zs.push(zs[i] - Math.cos(h) * STEP);
    }
  }

  frame(s: number, out: Frame = {} as Frame): Frame {
    const { map } = this.route;
    if (map) {
      map.position(s, out);
      return this.lean(s, out);
    }
    const at = Math.max(0, (s - START_S) / STEP);
    this.reach(s);
    const i = Math.floor(at);
    const t = at - i;
    const { xs, zs } = this;
    out.x = xs[i] + (xs[i + 1] - xs[i]) * t;
    out.z = zs[i] + (zs[i + 1] - zs[i]) * t;
    return this.lean(s, out);
  }

  private lean(s: number, out: Frame) {
    const { route } = this;
    out.y = route.getElevation(s);
    out.heading = route.getHeading(s);
    out.slope = route.getSlope(s);
    out.bank = this.bank(s);
    return out;
  }

  /** Beside the road it splits from, a ramp tilts the way that road does. */
  bank(s: number): number {
    let own = clamp(this.route.getCurvature(s) * 4, -0.055, 0.055);
    // It is level where it comes to lie beside the road that it joins
    const turn = this.route.map?.turnAt(s);
    if (turn?.joins) own *= clamp((turn.to - s - turn.beside.level + 80) / 80, 0, 1);
    if (!this.parent) return own;
    const t = clamp((s - this.splitS - 96) / 60, 0, 1);
    if (t >= 1) return own;
    return this.parent.bank(s) * (1 - t) + own * t;
  }

  /** The point `d` metres right of the middle and `up` above the surface. */
  point<T extends { x: number; y: number; z: number }>(s: number, d: number, up: number, out: T): T {
    const f = this.frame(s, lookup);
    out.x = f.x + Math.cos(f.heading) * d;
    out.z = f.z + Math.sin(f.heading) * d;
    out.y = f.y - Math.tan(f.bank) * d + up;
    return out;
  }

  /** The nearest place on this road to a point, searching from `nearS`. */
  locate(x: number, z: number, nearS: number, out: Place = { s: 0, d: 0 }): Place {
    let s = nearS;
    for (let i = 0; i < 6; i++) {
      const f = this.frame(s, lookup);
      const dx = x - f.x;
      const dz = z - f.z;
      const along = dx * Math.sin(f.heading) - dz * Math.cos(f.heading);
      out.d = dx * Math.cos(f.heading) + dz * Math.sin(f.heading);
      s += clamp(along, -60, 60);
      if (Math.abs(along) < 0.02) break;
    }
    out.s = s;
    return out;
  }
}

import { clamp, lerp, smoothstep } from '../core/math';

/** A place on a road and the way it leads there. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
  slope: number;
}

/** A curve that begins and ends somewhere along a road, both as shares of its length, and about how far it turns to the right. */
export type Turn = readonly [from: number, to: number, angle: number];

/** Once round and back: a little to the right, all the way round to the left, and to the right again. */
export const ROUND: readonly Turn[] = [[0, 0.3, 0.75], [0.18, 0.82, -4.64], [0.7, 1, 0.75]];
/** From one road to the side of another. */
export const ASIDE: readonly Turn[] = [[0, 0.42, 0], [0.3, 0.8, 1.2], [0.72, 1, 0]];

/** Off to the right, round to the left over the road that it leaves, and onto the other side of that from the right. */
export const OVER: readonly Turn[] = [[0, 0.18, 0.7], [0.1, 0.68, -4.5], [0.62, 0.84, 0.7]];

const STEP = 2;
/** How much of a curve it takes to reach its full sharpness. */
const EASE = 0.3;

/** How sharp a road bends, to the right, by metres along it. */
export type Curve = (u: number) => number;

/**
 * A piece of road between two others, where the real ones have no such connection: three curves, each as sharp as it has to be for the
 * whole to lead exactly from one place and direction to the other.
 */
export class Bend {
  readonly length: number;
  private readonly xs: Float64Array;
  private readonly zs: Float64Array;
  private readonly headings: Float64Array;
  private readonly sharp: number[];
  private readonly from: Pose;
  private readonly to: Pose;
  private readonly turns: readonly Turn[];
  /** What it bends besides, every half step. */
  private readonly base: Float64Array;

  /** @param base how it bends besides its curves, where it runs along a road that is not straight */
  constructor(from: Pose, to: Pose, length: number, turns: readonly Turn[], base: Curve = () => 0) {
    this.from = from;
    this.to = to;
    this.length = length;
    this.turns = turns;
    this.sharp = turns.map(([a, b, angle]) => angle / ((b - a) * (1 - EASE) * length));
    const count = Math.round(length / STEP) + 1;
    this.base = Float64Array.from({ length: count * 2 }, (_, i) => base((i * STEP) / 2));
    this.xs = new Float64Array(count);
    this.zs = new Float64Array(count);
    this.headings = new Float64Array(count);
    this.solve();
  }

  /** How sharp the road bends, to the right, `u` metres into it. */
  curvature(u: number) {
    const { turns, sharp, length, base } = this, t = u / length;
    const at = clamp((u * 2) / STEP, 0, base.length - 1.001), i = Math.floor(at);
    let k = lerp(base[i], base[i + 1], at - i);
    turns.forEach(([a, b], i) => {
      const ease = (b - a) * EASE;
      k += sharp[i] * smoothstep(a, a + ease, t) * (1 - smoothstep(b - ease, b, t));
    });
    return k;
  }

  /** Lays the road out with the present curves. Returns by how much it misses its end: to the side, ahead, and in direction. */
  private lay() {
    const { xs, zs, headings, from, to } = this, count = xs.length;
    let x = from.x, z = from.z, h = from.heading;
    for (let i = 0; i < count; i++) {
      xs[i] = x;
      zs[i] = z;
      headings[i] = h;
      const turn = this.curvature((i + 0.5) * STEP) * STEP, middle = h + turn / 2;
      x += Math.sin(middle) * STEP;
      z -= Math.cos(middle) * STEP;
      h += turn;
    }
    return [xs[count - 1] - to.x, zs[count - 1] - to.z, (headings[count - 1] - to.heading) * 100];
  }

  private solve() {
    const { sharp } = this, TINY = 1e-6;
    for (let round = 0; round < 40; round++) {
      const miss = this.lay();
      if (Math.hypot(...miss) < 1e-7) return;
      // How the end moves with each curve
      const moves = sharp.map((_, i) => {
        sharp[i] += TINY;
        const moved = this.lay().map((value, j) => (value - miss[j]) / TINY);
        sharp[i] -= TINY;
        return moved;
      });
      const [a, b, c] = moves;
      const cross = (p: number[], q: number[]) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      const size = dot(a, cross(b, c));
      const change = [dot(miss, cross(b, c)) / size, dot(miss, cross(c, a)) / size, dot(miss, cross(a, b)) / size];
      const step = Math.min(1, 0.008 / Math.max(...change.map(Math.abs)));
      change.forEach((value, i) => { sharp[i] -= value * step; });
    }
    this.lay();
  }

  /** The place `u` metres into it. Its height goes evenly from that of one road to that of the other. */
  pose(u: number, out: Pose): Pose {
    const { xs, zs, headings, from, to, length } = this;
    const at = clamp(u / STEP, 0, xs.length - 1.001), i = Math.floor(at), t = at - i;
    out.x = lerp(xs[i], xs[i + 1], t);
    out.z = lerp(zs[i], zs[i + 1], t);
    out.heading = lerp(headings[i], headings[i + 1], t);
    const v = clamp(u / length, 0, 1), w = v * v, c = w * v;
    out.y = from.y * (2 * c - 3 * w + 1) + from.slope * length * (c - 2 * w + v) + to.y * (3 * w - 2 * c) + to.slope * length * (c - w);
    out.slope = (from.y - to.y) * (6 * w - 6 * v) / length + from.slope * (3 * w - 4 * v + 1) + to.slope * (3 * w - 2 * v);
    return out;
  }
}

import { wide } from '../core/lanes';
import { clamp, lerp, smoothstep } from '../core/math';
import type { RoadBounds } from './types';

const STEP = 2;
/** How far both roads are known after the place where they part. */
const KNOWN = 560;
/** So far from the one road's middle that of the other has to be for a rail to stand on either side of the strip between them. */
const CLEAR = 21.2;
/** At this distance between the middles it is settled who takes which road. By then the lanes of the two hardly lie in each other. */
const SETTLED = 9;
/** Where the lanes of the road that goes on end, and its rail; where the rail of the ramp is. */
const LANES_END = wide(7.35), RAIL = wide(9.55), RAMP_RAIL = wide(-8.55);
/** Room that a car needs beside its middle, also one that does not drive quite straight. */
const HALF = 1.4;
/** How long the tip of the strip between the two is, at most. */
const TIP = 24;
/** So little do their middles lie apart where one rail can take over from the other. */
const TOGETHER = 0.7;

/** A line over the ground: a place on it and the direction there, for metres from where the roads part. */
export type Line = (u: number, out: { x: number; z: number; heading: number }) => void;

/** A place relative to one of the two roads: metres from where they part, metres right of its middle. */
export interface Spot {
  u: number;
  d: number;
}

class Track {
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly heading: Float64Array;

  constructor(line: Line) {
    const count = KNOWN / STEP + 1, at = { x: 0, z: 0, heading: 0 };
    this.x = new Float64Array(count);
    this.z = new Float64Array(count);
    this.heading = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      line(i * STEP, at);
      this.x[i] = at.x;
      this.z[i] = at.z;
      this.heading[i] = at.heading;
    }
  }

  turn(u: number) {
    return this.read(this.heading, u);
  }

  read(list: Float64Array, u: number) {
    const at = clamp(u / STEP, 0, list.length - 1), i = Math.min(Math.floor(at), list.length - 2);
    return lerp(list[i], list[i + 1], at - i);
  }

  /** The place on it that is nearest to a point. Past either end it goes straight on. */
  locate(x: number, z: number, near: number, out: Spot): Spot {
    let u = near;
    for (let i = 0; i < 12; i++) {
      const inside = clamp(u, 0, KNOWN), h = this.turn(inside), dx = x - this.read(this.x, inside), dz = z - this.read(this.z, inside);
      const along = dx * Math.sin(h) - dz * Math.cos(h) + inside - u;
      out.d = dx * Math.cos(h) + dz * Math.sin(h);
      u += clamp(along, -30, 30);
      if (Math.abs(along) < 1e-3) break;
    }
    out.u = u;
    return out;
  }
}

const spot: Spot = { u: 0, d: 0 };

/**
 * The place where a ramp leaves a road. At first both are the same line; then the ramp's lanes come out from under those of the road,
 * and where there is room for a strip between them the rails begin. Until then a car may be on either.
 */
export class Split {
  /** Metres along the ramp, and along the road, where the rails between the two begin. */
  readonly gore: number;
  readonly nose: number;
  /** Metres along the road from which on whoever is beside its lanes is on the ramp. */
  readonly settled: number;
  /** Metres along the road up to which both have the same edges. */
  readonly together: number;
  private readonly main: Track;
  private readonly ramp: Track;
  /** How far right of the road's middle the ramp's is, by metres along the road, and by those along the ramp, with the place on the road. */
  private readonly aside: Float64Array;
  private readonly across: Float64Array;
  private readonly along: Float64Array;

  constructor(main: Line, ramp: Line) {
    this.main = new Track(main);
    this.ramp = new Track(ramp);
    const count = KNOWN / STEP + 1, along = this.along = new Float64Array(count), across = this.across = new Float64Array(count);
    this.aside = new Float64Array(count);
    let gore = 0;
    for (let i = 0; i < count; i++) {
      // Once it goes off at a right angle there is no telling what is beside what
      const off = i > 0 && this.ramp.heading[i] - this.main.turn(along[i - 1]) > 1.2;
      if (!off) this.main.locate(this.ramp.x[i], this.ramp.z[i], i ? along[i - 1] + STEP : 0, spot);
      along[i] = spot.u;
      across[i] = spot.d;
      if (!gore && across[i] >= CLEAR) gore = i;
    }
    this.gore = (gore - (across[gore] - CLEAR) / (across[gore] - across[gore - 1])) * STEP;
    this.nose = lerp(along[gore - 1], along[gore], this.gore / STEP - gore + 1);
    for (let i = 0, k = 1; i < count; i++) {
      while (k < count - 1 && along[k] < i * STEP) k++;
      this.aside[i] = lerp(across[k - 1], across[k], clamp((i * STEP - along[k - 1]) / (along[k] - along[k - 1] || 1), 0, 1));
    }
    const back = (offset: number) => {
      let v = this.nose;
      while (v > 0 && this.offset(v) > offset) v -= 1;
      return v;
    };
    this.settled = back(SETTLED);
    this.together = back(TOGETHER);
  }

  /** How far right of the road's middle the ramp's is, `v` metres along the road. */
  offset(v: number) {
    return v <= 0 ? 0 : this.main.read(this.aside, v);
  }

  /** Where on the road the middle of the ramp is, `u` metres along that. Shared: read it at once. */
  where(u: number): Spot {
    spot.u = u <= 0 ? u : this.main.read(this.along, u);
    spot.d = u <= 0 ? 0 : this.main.read(this.across, u);
    return spot;
  }

  /** How far the ramp has turned away to the right by then. */
  turned(v: number) {
    return v <= 0 ? 0 : Math.atan((this.offset(v + 2) - this.offset(v - 2)) / 4);
  }

  /** The same place relative to the other road, and how far that points to the right of this one there. */
  toRamp(v: number, d: number, out: Spot) {
    return this.cross(this.main, this.ramp, v, d, out);
  }

  toMain(u: number, d: number, out: Spot) {
    return this.cross(this.ramp, this.main, u, d, out);
  }

  private cross(from: Track, to: Track, u: number, d: number, out: Spot) {
    const h = from.turn(u), past = u - clamp(u, 0, KNOWN);
    to.locate(from.read(from.x, u) + Math.sin(h) * past + Math.cos(h) * d, from.read(from.z, u) - Math.cos(h) * past + Math.sin(h) * d, u, out);
    return to.turn(out.u) - h;
  }

  /** Where on the road's own scale something lies that is so far right of the ramp's middle, as the ramp goes off at an angle. */
  private beside(v: number, d: number) {
    return this.offset(v) + d / Math.cos(this.turned(v));
  }

  /** Between the two: further right one is on the ramp. */
  private border(v: number) {
    return Math.max(LANES_END, this.beside(v, RAMP_RAIL + HALF));
  }

  /** Whether a car there has left the road for the ramp. */
  takes(v: number, d: number) {
    return v >= this.settled && v < this.nose && d > this.border(v);
  }

  /** Lets a car on the road onto the ramp, whose own edge is that far right of its middle. */
  widen(bounds: RoadBounds, v: number, rampEdge: number, rampShoulder: number) {
    if (v <= 0 || v >= this.nose) return;
    const tip = Math.max(this.nose - TIP, (this.settled + this.nose) / 2);
    if (v < tip) {
      bounds.maxD = Math.max(bounds.maxD, this.beside(v, rampEdge));
      bounds.shoulderRightD = Math.max(bounds.shoulderRightD, this.beside(v, rampShoulder));
    } else bounds.maxD = lerp(this.border(tip) + HALF, RAIL, smoothstep(tip, this.nose, v));
  }
}

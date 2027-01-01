import { clamp, smoothstep } from '../core/math';
import { Builder } from '../render/Builder';
import type { Body, Curve, Design } from './shapes';

/** What a fragment of a vehicle is, in the fourth number of `aSurface`. */
export const PART = {
  plain: 0, tail: 1, head: 2, left: 3, right: 4, beaconRed: 5, beaconBlue: 6, paint: 7, reverse: 8, sign: 9, redLens: 10, plate: 12,
  /** The body shell: 20 on its sides, 21 on top, with everything in between. */
  shell: 20,
  /** Bodies made in Blender: paint, windows, and the clear covers of lamps. */
  modelled: 22, window: 23, cover: 24
} as const;

const slopes = new WeakMap<Curve, number[]>();

/** A curve without overshoot through its points. */
export function curveAt(points: Curve, t: number) {
  const n = points.length;
  if (t <= points[0][0]) return points[0][1];
  if (t >= points[n - 1][0]) return points[n - 1][1];
  let m = slopes.get(points);
  if (!m) {
    const d = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
    m = points.map((_, i) => {
      if (i === 0) return d[0];
      if (i === n - 1) return d[n - 2];
      return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
    });
    slopes.set(points, m);
  }
  let i = 0;
  while (points[i + 1][0] < t) i++;
  const [x0, y0] = points[i], [x1, y1] = points[i + 1];
  const h = x1 - x0, u = (t - x0) / h;
  const u2 = u * u, u3 = u2 * u;
  return y0 * (2 * u3 - 3 * u2 + 1) + m[i] * h * (u3 - 2 * u2 + u) + y1 * (3 * u2 - 2 * u3) + m[i + 1] * h * (u3 - u2);
}

/** The main lines of a body, in metres. `t` is the share of the length from the front. */
export class Lines {
  readonly body: Body;

  constructor(body: Body) {
    this.body = body;
  }

  z(t: number) {
    return this.body.z0 + (this.body.z1 - this.body.z0) * t;
  }

  t(z: number) {
    return (z - this.body.z0) / (this.body.z1 - this.body.z0);
  }

  top(t: number) {
    return curveAt(this.body.shape.top, t) * this.body.height;
  }

  belt(t: number) {
    return Math.min(curveAt(this.body.shape.belt, t) * this.body.height, this.top(t) - 0.012);
  }

  floor(t: number) {
    return curveAt(this.body.shape.floor, t) * this.body.clearance;
  }

  half(t: number) {
    return (curveAt(this.body.shape.plan, t) * this.body.width) / 2 - 0.012;
  }

  /** 0 where the shell is a bonnet, 1 where it is a full cabin. */
  cabin(t: number) {
    return smoothstep(0.03, 0.3, (this.top(t) - this.belt(t)) / this.body.height);
  }

  /** Half the width of the roof, or of the flat of the bonnet. */
  roofHalf(t: number) {
    const { design } = this.body.shape;
    if (design) return curveAt(design.roofHalf, t * (this.body.z1 - this.body.z0));
    const c = this.cabin(t);
    return this.half(t) * (0.8 + (this.body.shape.roof - 0.8) * c);
  }

  /** Height of the edge of the roof above the side windows. */
  rail(t: number) {
    const rise = this.top(t) - this.belt(t);
    return this.belt(t) + rise * (0.7 + 0.18 * this.cabin(t));
  }

  /** Half the width covered by the picture of one half of the nose or tail, laid out flat. */
  get span() {
    return this.body.width / 2 + (this.body.shape.design ? 0.6 : 0.02);
  }

  /** Radius of the holes for the wheels. */
  get arch() {
    return this.body.wheelRadius * (this.body.shape.design ? 1.05 : 1.07) + (this.body.shape.design ? 0.014 : 0.02);
  }
}

/** How far the folds of a design stand out at a place on its side. */
export function foldAt({ folds = [] }: Design, along: number, y: number) {
  let sum = 0;
  for (const [[z0, y0], [z1, y1], out, wide] of folds) {
    const w = (along - z0) / (z1 - z0);
    if (w < 0 || w > 1) continue;
    const off = (y - (y0 + (y1 - y0) * w)) / wide;
    // Sharp above, fading below
    sum += out * Math.min(1, w * 6, (1 - w) * 6) * (off > 0 ? Math.exp(-off * off * 4) : Math.exp(-off * off));
  }
  return sum;
}

/** Which part of the ring around a cross-section is which. */
const UNDER = 4;

/**
 * One smooth shell from bumper to bumper. The cross-section runs from under the car up its right
 * side to the middle of the roof; the left side is its mirror image.
 */
export function buildShell(b: Builder, lines: Lines, sections: number, detail: number) {
  const { body } = lines;
  const { shape } = body;
  const length = body.z1 - body.z0;
  const { design } = shape;
  const [SIDE, RISE, BEND, ROOF] = [design ? 11 : 8, 5, 3, 5].map((steps) => Math.max(2, Math.round(steps * detail)));
  const ringSize = UNDER + SIDE + RISE + BEND + ROOF;

  // Sections stand closer together at the ends and around the wheels
  const stops: number[] = [];
  for (let i = 0; i <= sections; i++) {
    const u = i / sections;
    stops.push(u - (Math.sin(u * Math.PI * 2) / (Math.PI * 2)) * 0.62);
  }
  if (detail >= 1) for (const [t] of shape.top) if (t > 0.02 && t < 0.98) stops.push(t);
  stops.sort((p, q) => p - q);
  const ts = stops.filter((t, i) => i === 0 || t - stops[i - 1] > 0.0022 || t === 1);

  const cap = (e: number, r: number) => {
    const u = clamp(e / r, 0, 1);
    return 1 - Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
  };

  type Point = { x: number; y: number; z: number; top: number; wrap: number };
  const lip = design?.lip ?? 0.075;
  const rings: Point[][] = [];
  const addRing = (t: number, shrink: number, push: number) => {
    const z = lines.z(t);
    const front = (z - body.z0), rear = (body.z1 - z);
    const roundF = cap(front, shape.nose), roundR = cap(rear, shape.tail);
    const round = Math.max(roundF, roundR);
    const half = lines.half(t) - round * (roundF > roundR ? shape.nose * 0.9 : shape.tail * 0.8);
    const floor = lines.floor(t) + round * 0.07;
    const top = lines.top(t) - round * lip;
    // Low cars have fenders that stand up over the wheels
    let fender = 0;
    if (length < 7) {
      for (const { z: at } of body.axles) {
        const reach = lines.arch + 0.16, off = Math.abs(z - at) / reach;
        if (off < 1) fender = Math.max(fender, body.wheelRadius + 0.045 + lines.arch * Math.sqrt(1 - off * off * 0.86) - smoothstep(0.75, 1, off) * 0.12);
      }
    }
    const belt = Math.max(Math.min(lines.belt(t) - round * 0.03, top - 0.01), fender);
    const roofHalf = Math.min(lines.roofHalf(t), half - 0.02);
    const rail = Math.max(Math.min(lines.rail(t), top - 0.004), fender > 0 && belt === fender ? belt + 0.014 : 0);
    const cabin = lines.cabin(t);
    const ring: Point[] = [];
    const add = (x: number, y: number, onTop: number) => ring.push({ x: Math.max(0, x), y, z, top: design && shrink < 1 ? 0 : onTop, wrap: 0 });

    for (let k = 0; k < UNDER; k++) add((half * 0.88 * k) / (UNDER - 1), floor, 0);
    // Up the side: a rounded sill, a slight hollow, the shoulder
    for (let k = 1; k <= SIDE; k++) {
      const u = k / SIDE;
      const y = floor + (belt - floor) * u;
      const sill = Math.pow(1 - Math.min(1, u / 0.2), 2) * (design ? design.tuck / 0.55 : 0.12);
      const shoulder = Math.pow(Math.max(0, (u - 0.72) / 0.28), 2) * (design?.shoulder ?? 0.03);
      let hollow = 0;
      let flare = 0;
      for (const { z: at } of body.axles) {
        const dist = Math.hypot(z - at, y - body.wheelRadius);
        const swell = Math.exp(-(((dist - lines.arch * 1.02) / 0.105) ** 2));
        flare = Math.max(flare, swell * (design ? design.flares[z < 0 ? 0 : 1] : shape.flare));
      }
      const between = smoothstep(0.24, 0.4, t) * (1 - smoothstep(0.66, 0.78, t));
      hollow = shape.waist * between * Math.exp(-(((u - 0.42) / 0.24) ** 2));
      // A crease along the doors
      const crease = (design ? 0 : 0.009) * Math.exp(-(((u - 0.8) / 0.055) ** 2)) * smoothstep(0.1, 0.25, t) * (1 - smoothstep(0.9, 1, t));
      const fold = design ? foldAt(design, z - body.z0, y) : 0;
      add(half * (1 - sill * 0.55 - shoulder) - hollow + flare + crease + fold, y, 0);
    }
    // Over the shoulder and up the side windows
    const foot = ring[ring.length - 1].x - 0.012 - 0.035 * cabin;
    const railX = roofHalf + (foot - roofHalf) * 0.1;
    for (let k = 1; k <= RISE; k++) {
      const u = k / RISE;
      const bulge = Math.sin(u * Math.PI) * 0.018 * cabin;
      add(foot + (railX - foot) * u + bulge, belt + 0.006 + (rail - belt - 0.006) * u, 0);
    }
    for (let k = 1; k <= BEND; k++) {
      const u = k / BEND;
      const a = (u * Math.PI) / 2;
      const inner = roofHalf * (0.9 - 0.12 * cabin);
      add(railX + (inner - railX) * (1 - Math.cos(a)) + (1 - Math.cos(a)) * 0, rail + (top - rail) * (0.24 + 0.52 * cabin) * Math.sin(a), smoothstep(0.35, 0.75, u));
    }
    const last = ring[ring.length - 1];
    for (let k = 1; k <= ROOF; k++) {
      const u = k / ROOF;
      add(last.x * (1 - u), last.y + (top - last.y) * (top > last.y ? 1 - (1 - u) * (1 - u) : smoothstep(0, 0.6, u)), 1);
    }

    // Bend the ends: the bumper bows forward in the middle, and leans
    const wF = 1 - smoothstep(0, 0.2, t), wR = smoothstep(0.84, 1, t);
    const [cowl, brow, crown, deck] = shape.cabin;
    const screen = smoothstep(cowl - 0.02, cowl + 0.04, t) * (1 - smoothstep(brow - 0.02, brow + 0.12, t));
    const back = smoothstep(crown - 0.1, crown + 0.02, t) * (1 - smoothstep(deck, deck + 0.03, t));
    const middleY = (floor + top) / 2;
    if (design) {
      const along = z - body.z0;
      for (const { from, to, across, wide, high } of design.humps ?? []) {
        const k = smoothstep(from, from + (to - from) * 0.35, along) * (1 - smoothstep(to - (to - from) * 0.3, to, along));
        if (k <= 0) continue;
        for (const p of ring) {
          const off = (p.x - across) / wide;
          if (p.y > belt - 0.02) p.y += high * k * Math.exp(-off * off) * smoothstep(belt - 0.02, belt + 0.02, p.y);
        }
      }
    }
    for (const p of ring) {
      if (shrink < 1) {
        p.x *= shrink;
        p.y = middleY + (p.y - middleY) * shrink;
      }
      const across = p.x / (body.width / 2);
      const high = clamp((p.y - belt) / (body.height * 0.3), 0, 1);
      if (design) {
        p.z += (design.bow[0] * across * across + curveAt(design.nose, p.y)) * wF - (design.bow[1] * across * across + curveAt(design.tail, p.y)) * wR;
      } else {
        p.z += shape.bow * across * across * wF - shape.bow * 0.7 * across * across * wR;
        p.z += shape.rake * (p.y / body.height - 0.3) * wF - shape.rake * 0.5 * (p.y / body.height - 0.4) * wR;
      }
      if (length < 7) p.z += (screen - back) * 0.15 * across * across * high;
      p.z += push;
    }
    rings.push(ring);
  };

  const shrinks = detail < 1 ? [0.002, 0.7] : design && detail > 1 ? [0.002, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.95] : [0.002, 0.15, 0.4, 0.7, 0.9];
  for (const s of shrinks) addRing(0, s, -0.02 * (1 - s * s));
  for (const t of ts) addRing(t, 1, 0);
  for (const s of [...shrinks].reverse()) addRing(1, s, 0.015 * (1 - s * s));
  unroll();

  /**
   * How far each point is from the middle of the bumper along the surface, so that lamps drawn on
   * the picture of the nose or tail run round the corner without being stretched.
   */
  function unroll() {
    const middle = (list: Point[][], sign: number) => {
      const caps = shrinks.length;
      const line: [number, number][] = [];
      for (let i = caps; i >= 0; i--) line.push([list[i][0].y, list[i][0].z]);
      for (let i = 0; i < Math.floor(list.length * 0.45); i++) line.push([list[i][ringSize - 1].y, list[i][ringSize - 1].z]);
      const rising: [number, number][] = [];
      for (const p of line) if (!rising.length || p[0] > rising[rising.length - 1][0] + 0.004) rising.push(p);
      return (y: number) => {
        if (y <= rising[0][0]) return rising[0][1] * sign;
        for (let i = 1; i < rising.length; i++) {
          const [y1, z1] = rising[i], [y0, z0] = rising[i - 1];
          if (y <= y1) return (z0 + ((z1 - z0) * (y - y0)) / (y1 - y0)) * sign;
        }
        return rising[rising.length - 1][1] * sign;
      };
    };
    const front = middle(rings, 1), rear = middle([...rings].reverse(), -1);
    const centre = (body.z0 + body.z1) / 2;
    for (const ring of rings) {
      for (const p of ring) p.wrap = design ? p.x + Math.max(0, p.z < centre ? p.z - front(p.y) : -p.z - rear(p.y)) : p.x;
    }
  }

  const at = (i: number, k: number) => rings[clamp(i, 0, rings.length - 1)][k];
  b.use({ color: 0xffffff, rough: 0.4, grain: PART.shell });
  for (const side of [1, -1]) {
    const start = b.vertexCount;
    for (let i = 0; i < rings.length; i++) {
      for (let k = 0; k < ringSize; k++) {
        const p = at(i, k);
        const f = at(i - 1, k), r = at(i + 1, k);
        // Mirror the neighbour across the middle of the roof and of the floor
        const u = k < ringSize - 1 ? at(i, k + 1) : { ...at(i, k - 1), x: -at(i, k - 1).x };
        const d = k > 0 ? at(i, k - 1) : { ...at(i, 1), x: -at(i, 1).x };
        const ax = r.x - f.x, ay = r.y - f.y, az = r.z - f.z;
        const bx = u.x - d.x, by = u.y - d.y, bz = u.z - d.z;
        let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        if (design ? i < 1 || i > rings.length - 2 : i < 2 || i > rings.length - 3) {
          nx = 0;
          ny = 0;
          nz = i < 2 ? -1 : 1;
        }
        b.vertex(p.x * side, p.y, p.z, nx * side, ny, nz);
        b.surfaces[b.surfaces.length - 1] = PART.shell + p.top;
        b.colors[b.colors.length - 3] = p.wrap;
      }
    }
    for (let i = 1; i < rings.length; i++) {
      for (let k = 1; k < ringSize; k++) {
        const v = start + i * ringSize + k;
        const w = v - ringSize;
        // Going up the right side: rear-to-front, seen from outside
        if (side > 0) {
          b.triangle(w - 1, w, v);
          b.triangle(w - 1, v, v - 1);
        } else {
          b.triangle(w - 1, v, w);
          b.triangle(w - 1, v - 1, v);
        }
      }
    }
  }
}

/** Dark hollows behind the wheels. */
export function buildWells(b: Builder, lines: Lines, sides: number) {
  const { body } = lines;
  const r = lines.arch + 0.004;
  const depth = body.wheelWidth + 0.14;
  b.use({ color: 0x0b0c0d, rough: 0.95 });
  for (const { z } of body.axles) {
    if (z > body.z1) continue;
    const outer = lines.half(lines.t(z)) + body.shape.flare * 0.7 - 0.012;
    for (const side of [1, -1]) {
      const inner = outer - depth;
      const y0 = body.wheelRadius;
      const from = -0.35, to = Math.PI + 0.35;
      for (let k = 0; k < sides; k++) {
        const a = from + ((to - from) * k) / sides, c = from + ((to - from) * (k + 1)) / sides;
        const p = [y0 + Math.sin(a) * r, z + Math.cos(a) * r], q = [y0 + Math.sin(c) * r, z + Math.cos(c) * r];
        const face = [[outer * side, p[0], p[1]], [inner * side, p[0], p[1]], [inner * side, q[0], q[1]], [outer * side, q[0], q[1]]];
        if (side < 0) face.reverse();
        b.face(face[0], face[1], face[2], face[3]);
        const wall = [[inner * side, y0, z], [inner * side, p[0], p[1]], [inner * side, q[0], q[1]]];
        if (side > 0) b.face(wall[0], wall[2], wall[1], wall[1]);
        else b.face(wall[0], wall[1], wall[2], wall[2]);
      }
    }
  }
}

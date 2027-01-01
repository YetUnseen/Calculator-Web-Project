import type { ArchetypeId } from '../data/archetypes';
import { Builder } from '../render/Builder';
import { PART, type Lines } from '../vehicles/bodyGeometry';
import { addModel, MODEL, modelInfo } from '../vehicles/models';
import type { P3 } from './sheet';

/** A place on the windscreen: u across from -1 to 1, v from its foot, 0, to its top, 1. */
export type Glass = (u: number, v: number) => P3;

/** Places that are measured on half the glass of a modelled body. */
const ACROSS = 9, UP = 9;
const measured = new Map<ArchetypeId, Glass | null>();

/** The windscreen that the lines of a blueprint give. */
export function drawnGlass(lines: Lines): Glass {
  const [cowl, brow] = lines.body.shape.cabin;
  return (u, v) => {
    const t = cowl + 0.004 + (brow - cowl) * v;
    return [u * (lines.roofHalf(t) - 0.02), lines.top(t) - (lines.top(t) - lines.rail(t)) * 0.24 * u * u, lines.z(t) + 0.075 * u * u];
  };
}

/** The windscreen of a car's body: measured where it was modelled in Blender, as that may be a few centimetres off the blueprint. */
export function glassOf(id: ArchetypeId, lines: Lines): Glass {
  let glass = measured.get(id);
  if (glass === undefined) measured.set(id, glass = measure(id, lines));
  return glass ?? drawnGlass(lines);
}

function measure(id: ArchetypeId, lines: Lines): Glass | null {
  if (!modelInfo(id)) return null;
  const b = new Builder(), { body } = lines;
  addModel(b, id, MODEL.light, body.z0);
  const { positions: p, normals: n, surfaces: s, index } = b, end = lines.z(body.shape.cabin[1]) + 0.4;
  // The panes that face ahead and up, on the right half of the car
  const panes: number[][] = [];
  for (let i = 0; i < index.length; i += 3) {
    const corners = [index[i], index[i + 1], index[i + 2]];
    if (corners.some((k) => s[k * 4 + 3] !== PART.window || p[k * 3] < -1e-4 || p[k * 3 + 2] > end || n[k * 3 + 2] > -0.25 || n[k * 3 + 1] < 0.15 || Math.abs(n[k * 3]) > 0.82)) continue;
    panes.push(corners.flatMap((k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]]));
  }
  if (panes.length < 8) return null;
  /** Lowest and highest place of the glass where it is cut lengthwise at x. */
  const cut = (x: number) => {
    let low: P3 | null = null, high: P3 | null = null;
    for (const t of panes) {
      for (let k = 0; k < 3; k++) {
        const i = k * 3, j = ((k + 1) % 3) * 3, d = t[j] - t[i];
        if ((t[i] - x) * (t[j] - x) > 0 || Math.abs(d) < 1e-7) continue;
        const u = (x - t[i]) / d, at: P3 = [x, t[i + 1] + (t[j + 1] - t[i + 1]) * u, t[i + 2] + (t[j + 2] - t[i + 2]) * u];
        if (!low || at[1] < low[1]) low = at;
        if (!high || at[1] > high[1]) high = at;
      }
    }
    return low && high ? [low, high] as const : null;
  };
  // How far out its lower and its upper corner are: there its points lie furthest out and down, or out and up
  let footX = 0, topX = 0, far = -9, high = -9;
  for (const t of panes) for (let k = 0; k < 9; k += 3) {
    const low = t[k] - t[k + 1] * 0.9, up = t[k] * 0.55 + t[k + 1];
    if (low > far) { far = low; footX = t[k]; }
    if (up > high) { high = up; topX = t[k]; }
  }
  const middle = cut(0.002);
  if (!middle || footX < 0.35 || topX < 0.3) return null;
  // The foot and the top edge run as curves through three places, the last of them before the corner, which is round
  const edge = (upper: 0 | 1, end: number) => {
    const HALF = 0.42, LAST = 0.82, a = middle[upper], c = (cut(end * HALF) ?? middle)[upper], e = (cut(end * LAST) ?? middle)[upper];
    return (u: number): P3 => {
      const k = Math.abs(u), wa = ((k - HALF) * (k - LAST)) / (HALF * LAST), wc = (k * (k - LAST)) / (HALF * (HALF - LAST)), we = (k * (k - HALF)) / (LAST * (LAST - HALF));
      return [end * k, a[1] * wa + c[1] * wc + e[1] * we, a[2] * wa + c[2] * wc + e[2] * we];
    };
  };
  const low = edge(0, footX), up = edge(1, topX);
  /** How far along the car the glass is at a place seen from ahead, or null beside it. */
  const depth = (x: number, y: number) => {
    for (const t of panes) {
      const d = (t[3] - t[0]) * (t[7] - t[1]) - (t[6] - t[0]) * (t[4] - t[1]);
      if (Math.abs(d) < 1e-9) continue;
      const a = ((x - t[0]) * (t[7] - t[1]) - (t[6] - t[0]) * (y - t[1])) / d, c = ((t[3] - t[0]) * (y - t[1]) - (x - t[0]) * (t[4] - t[1])) / d;
      if (a >= -0.01 && c >= -0.01 && a + c <= 1.01) return t[2] + (t[5] - t[2]) * a + (t[8] - t[2]) * c;
    }
    return null;
  };
  const grid: P3[] = [];
  for (let j = 0; j < UP; j++) {
    for (let i = 0; i < ACROSS; i++) {
      const u = i / (ACROSS - 1), v = j / (UP - 1), a = low(u), c = up(u);
      const x = a[0] + (c[0] - a[0]) * v, y = a[1] + (c[1] - a[1]) * v;
      grid.push([x, y, depth(x, y) ?? a[2] + (c[2] - a[2]) * v]);
    }
  }
  return (u, v) => {
    const k = Math.abs(u) * (ACROSS - 1), m = v * (UP - 1), i = Math.min(Math.max(Math.floor(k), 0), ACROSS - 2), j = Math.min(Math.max(Math.floor(m), 0), UP - 2);
    const s0 = k - i, t0 = m - j, at = (c: number) => {
      const g = (o: number, q: number) => grid[(j + q) * ACROSS + i + o][c];
      return (g(0, 0) * (1 - s0) + g(1, 0) * s0) * (1 - t0) + (g(0, 1) * (1 - s0) + g(1, 1) * s0) * t0;
    };
    return [Math.sign(u) * at(0), at(1), at(2)];
  };
}

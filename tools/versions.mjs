/** The simpler versions of a car for tools/cars.mjs: what they leave out, and what they keep neat. */
import { MeshoptSimplifier } from 'meshoptimizer';
import { MOST, simplify } from './simplify.mjs';

/** What of a kind says what a material is. Above these bits it says when the part is there: see `ONLY` in tools/blender/finish.py. */
export const KIND = 31;
const RED = 1, LAMP = 2, LENS = 10, PAINT = 22, GLASS = 23, COVER = 24, CAP = 25;
/** Lamps as one sees them from far away, no longer what is inside them. The last number: how brightly, compared with a small lamp. */
export const DISTANT = [['lamp', 0x3c4248, 0.12, 0.3, LAMP, 0.08], ['tail', 0x7c090c, 0.12, 0, RED, 0.35]];
/**
 * Triangles for one half of a car, and how many metres its surface may be off: never more than `most`, and it gets simpler still while
 * nothing is off by more than `enough`. Lines between materials count like a strip `line` metres wide; a surface turned by a radian
 * as if it were off by `bend`, one that is darker than it should be by `shade`, and `even` says how much smoother than the original
 * it may look. Loose parts of which one sees less than `part` square metres are left out, as are, with `solid`, those that nowhere
 * show so much of themselves further than `rim` steps from their outline. Smaller patches of a material than `patch` square metres,
 * and with `strip` those narrower than that, become what is beside them. `small` says how much more small parts count than their size.
 */
export const LIGHT = { triangles: 5200, most: 0.03, enough: 0.0004, line: 0.5, bend: 0.035, shade: 0.02, even: 0.02, part: 0.0004, solid: 0, rim: 0, patch: 0.00004, strip: 0, small: 0.5, distant: false };
export const FAR = { triangles: 600, most: 0.12, enough: 0.002, line: 0.6, bend: 0.05, shade: 0.03, even: 0.5, part: 0.015, solid: 0.007, rim: 2, patch: 0.004, strip: 0.03, small: 1, distant: true };
/** Shut lines: how wide they are at least and at most, how far they lie above the simpler surface, and how closely they follow it. */
const GAP = { least: 0.0035, most: 0.006, lift: 0.0015, error: 0.0012, step: 0.012 };
/** More holes than this make a honeycomb, which only the full version has. */
const HOLES = 8;
/** How finely one looks at the car to see what shows, in metres. */
const STEP = 0.005;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const after = (c) => (c % 3 === 2 ? c - 2 : c + 1);
const corner = (P, T, c) => { const i = T[c] * 3; return [P[i], P[i + 1], P[i + 2]]; };
const middle = (P, T, t) => [0, 1, 2].map((k) => (P[T[t * 3] * 3 + k] + P[T[t * 3 + 1] * 3 + k] + P[T[t * 3 + 2] * 3 + k]) / 3);
const upright = (P, T, t) => { const a = corner(P, T, t * 3); return cross(sub(corner(P, T, t * 3 + 1), a), sub(corner(P, T, t * 3 + 2), a)); };

/** For every side of every triangle the side of the triangle beyond it, or -1. A side is numbered like the corner it starts from. */
function links(T, points) {
  const at = new Int32Array(T.length).fill(-1), open = new Map();
  for (let c = 0; c < T.length; c++) {
    const a = T[c], b = T[after(c)], key = a < b ? a * points + b : b * points + a, o = open.get(key);
    if (o === undefined) open.set(key, c);
    else if (o >= 0) { at[c] = o; at[o] = c; open.set(key, -1); }
  }
  return at;
}

/** Numbers the pieces of a mesh that hang together: `joined(t, o, side)` whether two neighbours do. */
function pieces(link, joined = () => true) {
  const id = new Int32Array(link.length / 3).fill(-1);
  let count = 0;
  for (let from = 0; from < id.length; from++) {
    if (id[from] >= 0) continue;
    const todo = [from];
    id[from] = count;
    while (todo.length) {
      const t = todo.pop();
      for (let c = t * 3; c < t * 3 + 3; c++) { const o = (link[c] / 3) | 0; if (link[c] >= 0 && id[o] < 0 && joined(t, o, c)) { id[o] = count; todo.push(o); } }
    }
    count++;
  }
  return { id, count };
}

/** Where more than two triangles share a side, surfaces only touch each other. They come apart there: else nothing could move. */
function apart(P, T) {
  const key = (c) => { const a = T[c], b = T[after(c)]; return a < b ? a * 1e7 + b : b * 1e7 + a; }, sides = new Map(), around = new Map();
  T.forEach((_, c) => sides.set(key(c), (sides.get(key(c)) ?? 0) + 1));
  T.forEach((p, c) => { if (sides.get(key(c)) > 2) { around.set(p, []); around.set(T[after(c)], []); } });
  T.forEach((p, c) => around.get(p)?.push(c));
  const out = [...T];
  for (const [p, list] of around) {
    // Triangles around the point hang together where just two share a side
    const fan = list.map((_, i) => i), find = (i) => { while (fan[i] !== i) i = fan[i]; return i; }, open = new Map();
    list.forEach((c, i) => {
      for (const k of [key(c), key(after(after(c)))]) { if (sides.get(k) !== 2) continue; if (open.has(k)) fan[find(i)] = find(open.get(k)); else open.set(k, i); }
    });
    const copy = new Map([[find(0), p]]);
    list.forEach((c, i) => { const r = find(i); if (!copy.has(r)) { copy.set(r, P.length / 3); P.push(P[p * 3], P[p * 3 + 1], P[p * 3 + 2]); } out[c] = copy.get(r); });
  }
  return out;
}

/** Which pieces are honeycombs: thin walls around many holes. */
function lattices(P, T, link, area, { id, count }) {
  const corners = Array.from({ length: count }, () => new Set()), sum = new Int32Array(count), border = new Float64Array(count), much = new Float64Array(count);
  for (let c = 0; c < T.length; c++) {
    const t = (c / 3) | 0, i = id[t];
    corners[i].add(T[c]);
    const alone = link[c] < 0 || id[(link[c] / 3) | 0] !== i;
    if (alone || link[c] > c) sum[i]--;
    if (alone) border[i] += Math.hypot(...sub(corner(P, T, c), corner(P, T, after(c))));
    if (c % 3 === 0) { sum[i]++; much[i] += area[t]; }
  }
  return corners.map((set, i) => set.size + sum[i] < 1 - HOLES && much[i] < 0.005 * border[i]);
}

/**
 * How much of each triangle can be seen from outside, 0 to 1: from all sides and above, as the game does, without the backs of things.
 * And how much of each part shows at most, further than `rim` steps from its outline.
 */
function visible(P, T, area, link, part, rim) {
  const faces = area.length, points = P.length / 3, hits = new Float64Array(faces), solid = new Float64Array(part.count);
  const x = new Float32Array(points * 2), y = new Float32Array(points * 2), z = new Float32Array(points * 2);
  const views = [[0, 88]];
  for (const up of [3, 20, 45]) for (let turn = 0; turn <= 180; turn += 22.5) views.push([turn, up]);
  for (const [turn, up] of views) {
    const [a, b] = [turn, up].map((d) => d * Math.PI / 180), eye = [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)], right = unit(cross([0, 1, 0], eye)), top = cross(eye, right);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points * 2; i++) {
      const j = i % points * 3, px = i < points ? P[j] : -P[j], py = P[j + 1], pz = P[j + 2];
      x[i] = (px * right[0] + py * right[1] + pz * right[2]) / STEP; y[i] = (px * top[0] + py * top[1] + pz * top[2]) / STEP; z[i] = px * eye[0] + py * eye[1] + pz * eye[2];
      if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i]; if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i];
    }
    const wide = Math.ceil(x1 - x0) + 2, high = Math.ceil(y1 - y0) + 2, depth = new Float32Array(wide * high).fill(-Infinity), who = new Int32Array(wide * high).fill(-1);
    for (let t = 0; t < faces * 2; t++) {
      const half = t < faces ? 0 : points, f = t % faces * 3, A = T[f] + half, B = T[half ? f + 2 : f + 1] + half, C = T[half ? f + 1 : f + 2] + half;
      const ax = x[A] - x0, ay = y[A] - y0, bx = x[B] - x0 - ax, by = y[B] - y0 - ay, cx = x[C] - x0 - ax, cy = y[C] - y0 - ay, whole = bx * cy - by * cx;
      if (whole <= 1e-7) continue;
      const from = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))), to = Math.ceil(ax + Math.max(0, bx, cx)), low = Math.max(0, Math.floor(ay + Math.min(0, by, cy))), over = Math.ceil(ay + Math.max(0, by, cy));
      for (let j = low; j <= over; j++) for (let i = from; i <= to; i++) {
        const dx = i - ax, dy = j - ay, u = (dx * cy - dy * cx) / whole, v = (bx * dy - by * dx) / whole;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const d = z[A] + u * (z[B] - z[A]) + v * (z[C] - z[A]), at = j * wide + i;
        if (d > depth[at]) { depth[at] = d; who[at] = t % faces; }
      }
    }
    const shows = new Float64Array(part.count);
    for (let i = 0; i < who.length; i++) {
      if (who[i] < 0) continue;
      hits[who[i]] += STEP * STEP;
      const same = (o) => who[i + o] >= 0 && part.id[who[i + o]] === part.id[who[i]];
      if (!rim || (same(rim) && same(-rim) && same(rim * wide) && same(-rim * wide))) shows[part.id[who[i]]] += STEP * STEP;
    }
    shows.forEach((s, i) => { solid[i] = Math.max(solid[i], s); });
  }
  // Small triangles lie between the places looked at, so neighbours share what was seen of them
  let much = Float64Array.from(area), seen = hits;
  for (let round = 0; round < 4; round++) {
    const s = Float64Array.from(seen), m = Float64Array.from(much);
    for (let c = 0; c < link.length; c++) if (link[c] >= 0) { const t = (c / 3) | 0, o = (link[c] / 3) | 0; s[t] += seen[o]; m[t] += much[o]; }
    seen = s; much = m;
  }
  return { seen: seen.map((s, t) => Math.min(1, s / Math.max(much[t], 1e-12) / 3)), solid };
}

/** Triangles by where they are: gives the closest to a place among those that will do, and how much each corner counts there. */
class Closest {
  constructor(P, T, cell) {
    Object.assign(this, { P, T, cell, grid: new Map() });
    for (let t = 0; t < T.length / 3; t++) {
      const three = [0, 1, 2].map((k) => corner(P, T, t * 3 + k)), [lo, hi] = [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => Math.floor(f(...three.map((q) => q[k])) / cell)));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const key = this.key(x, y, z); if (!this.grid.has(key)) this.grid.set(key, []); this.grid.get(key).push(t); }
    }
  }

  key(x, y, z) { return ((x + 512) * 4096 + y + 512) * 8192 + z + 1024; }

  find(p, fits, reach) {
    const at = p.map((x) => Math.floor(x / this.cell));
    let least = Infinity, best = null;
    for (let r = 0; r <= reach && (r < 2 || !best); r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) {
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
      for (const t of this.grid.get(this.key(at[0] + x, at[1] + y, at[2] + z)) ?? []) {
        if (!fits(t)) continue;
        const hit = nearest(p, this.P, this.T, t);
        if (hit.d < least) { least = hit.d; best = { t, ...hit }; }
      }
    }
    return best;
  }
}

/** The place in a triangle closest to a point: the squared distance, and how much each corner counts there. */
function nearest(p, P, T, t) {
  const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], wx = p[0] - P[a], wy = p[1] - P[a + 1], wz = p[2] - P[a + 2];
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz, det = uu * vv - uv * uv || 1e-20;
  const away = (s, q) => (ux * s + vx * q - wx) ** 2 + (uy * s + vy * q - wy) ** 2 + (uz * s + vz * q - wz) ** 2, within = (x) => Math.min(1, Math.max(0, x));
  let s = (wu * vv - wv * uv) / det, q = (wv * uu - wu * uv) / det, d = away(s, q);
  if (s < 0 || q < 0 || s + q > 1) {
    // Outside: the closest place is on one of the sides
    const along = within(wu / (uu || 1)), up = within(wv / (vv || 1)), over = within((wv - wu + uu - uv) / (uu - 2 * uv + vv || 1));
    d = Infinity;
    for (const [i, j] of [[along, 0], [0, up], [1 - over, over]]) { const x = away(i, j); if (x < d) { d = x; s = i; q = j; } }
  }
  return { d, w: [1 - s - q, s, q] };
}

/**
 * The narrow strips shut lines were cut as. They are tied into knots, a small cube each, and knots that touch are tied together.
 * @returns the knot of each triangle, and the courses of the lines through the knots with how wide they are
 */
function shutLines(P, T, link, area, strip) {
  const cube = (t) => middle(P, T, t).map((x) => Math.floor(x / GAP.step)).join(), of = Array.from(strip, (on, t) => (on ? cube(t) : ''));
  const knot = pieces(link, (t, o) => strip[t] && strip[o] && of[t] === of[o]).id, sums = new Map(), ties = new Map();
  let much = 0;
  for (let t = 0; t < strip.length; t++) {
    if (!strip[t] || !area[t]) continue;
    const s = sums.get(knot[t]) ?? [0, 0, 0, 0];
    middle(P, T, t).forEach((x, k) => { s[k] += x * area[t]; });
    s[3] += area[t]; much += area[t];
    sums.set(knot[t], s);
    for (let c = t * 3; c < t * 3 + 3; c++) { const o = (link[c] / 3) | 0; if (link[c] >= 0 && strip[o] && knot[o] !== knot[t]) ties.set(knot[t] < knot[o] ? `${knot[t]},${knot[o]}` : `${knot[o]},${knot[t]}`, [knot[t], knot[o]]); }
  }
  const at = new Map([...sums].map(([id, s]) => [id, s.slice(0, 3).map((x) => x / s[3])]));
  const beside = new Map([...at.keys()].map((id) => [id, new Set()])), far = (a, b) => Math.hypot(...sub(at.get(a), at.get(b)));
  /** Whether there is a way from one knot to another that is not much longer than a few knots. */
  const near = (from, to) => {
    const best = new Map([[from, 0]]), todo = [from];
    while (todo.length) { const a = todo.shift(); for (const b of beside.get(a)) { const d = best.get(a) + far(a, b); if (d < 0.08 && d < (best.get(b) ?? Infinity)) { if (b === to) return true; best.set(b, d); todo.push(b); } } }
    return false;
  };
  // The shortest ties first, and none between knots that are tied already, so that one line goes through them
  for (const [a, b] of [...ties.values()].filter(([a, b]) => at.has(a) && at.has(b)).sort((x, y) => far(...x) - far(...y))) if (!near(a, b)) { beside.get(a).add(b); beside.get(b).add(a); }
  const follow = (from, to) => {
    const path = [from, to];
    for (let back = from, now = to; now !== from && beside.get(now).size === 2;) { const on = [...beside.get(now)].find((x) => x !== back); if (on === undefined) break; path.push(on); back = now; now = on; }
    return path;
  };
  const long = (path) => path.reduce((sum, a, i) => (i ? sum + far(path[i - 1], a) : 0), 0), steps = (path) => path.slice(1).map((b, i) => [path[i], b]);
  // Short stubs beside a line are no lines
  for (const a of at.keys()) if (beside.get(a).size === 1) { const path = follow(a, [...beside.get(a)][0]); if (beside.get(path.at(-1)).size > 2 && long(path) < 0.03) for (const [x, y] of steps(path)) { beside.get(x).delete(y); beside.get(y).delete(x); } }
  const paths = [], done = new Set();
  const take = (a, b) => { if (done.has(`${a},${b}`)) return; const path = follow(a, b); for (const [x, y] of steps(path)) done.add(`${x},${y}`).add(`${y},${x}`); paths.push(path); };
  for (const a of at.keys()) if (beside.get(a).size !== 2) for (const b of beside.get(a)) take(a, b);
  for (const a of at.keys()) for (const b of beside.get(a)) take(a, b);
  const wide = Math.min(GAP.most, Math.max(GAP.least, much / Math.max(paths.reduce((sum, path) => sum + long(path), 0), 1e-9)));
  const lines = paths.filter((path) => long(path) > 0.03).map((path) => {
    let line = path.map((a) => at.get(a));
    const end = line.length - 1, closed = path[0] === path[end];
    for (let round = 0; round < 3; round++) line = line.map((p, i) => { if (!closed && (!i || i === end)) return p; const a = line[i ? i - 1 : end - 1], b = line[i < end ? i + 1 : 1]; return p.map((x, k) => x / 2 + (a[k] + b[k]) / 4); });
    return { line, wide };
  });
  return { knot, lines };
}

/** Leaves out the points of a line that lie on it anyway. */
function straighten(line, error) {
  if (line.length < 3) return line;
  const a = line[0], b = line.at(-1), along = sub(b, a), l = dot(along, along);
  let most = 0, where = 0;
  line.forEach((p, i) => { const k = l ? Math.min(1, Math.max(0, dot(sub(p, a), along) / l)) : 0, d = Math.hypot(...sub(p, add(a, along, k))); if (d > most) { most = d; where = i; } });
  return most <= error ? [a, b] : [...straighten(line.slice(0, where + 1), error).slice(0, -1), ...straighten(line.slice(where), error)];
}

/**
 * A much simpler version of a model.
 * @returns places, ways they face, light, and materials of its points, and its triangles
 */
export function simpleVersion({ p, n, f, m, ao, points }, materials, rules) {
  const name = (g) => materials[g][0].split(':')[0], kind = (g) => materials[g][4] & KIND, only = (g) => materials[g][4] >> 5;
  const rgb = materials.map(([, hex, , , k]) => ((k & KIND) === PAINT || (k & KIND) === CAP ? [0.6, 0.6, 0.6] : [16, 8, 0].map((s) => ((hex >> s) & 255) / 255)));
  const contrast = materials.map((_, a) => materials.map((__, b) => Math.min(1, 0.05 + 1.2 * Math.hypot(...sub(rgb[a], rgb[b])) + (kind(a) !== kind(b) ? 0.1 : 0))));

  // Points that lie at the same place are one
  const known = new Map(), one = new Uint32Array(points), P = [];
  for (let i = 0; i < points; i++) {
    const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].map((q) => Math.round(q * 1e4)), key = ((x + 5e4) * 1e5 + y + 5e4) * 4e5 + z + 5e4;
    let k = known.get(key);
    if (k === undefined) { known.set(key, k = P.length / 3); P.push(x / 1e4, y / 1e4, z / 1e4); }
    one[i] = k;
  }
  // `T` the corners of the triangles, `G` their materials, `from` where each began in the model
  let T = [], G = [], from = [], link, area;
  const taken = new Map();
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [one[f[i]], one[f[i + 1]], one[f[i + 2]]];
    // Clear covers are not drawn at all in traffic. From far away they stand for the lamp behind them
    if (a === b || b === c || a === c || (kind(m[f[i]]) === COVER && !rules.distant)) continue;
    // What is different on the left side lies in the same place as what is there on the right. Simply painted will do for both
    const three = [a, b, c].sort((x, y) => x - y).join(), twin = taken.get(three);
    if (twin !== undefined) { if (kind(m[f[i]]) === PAINT) G[twin] = m.find((g) => kind(g) === PAINT && !only(g)); continue; }
    taken.set(three, G.length);
    T.push(a, b, c); G.push(m[f[i]]); from.push(i);
  }
  const look = () => { link = links(T, P.length / 3); area = Float64Array.from(G, (_, t) => Math.hypot(...upright(P, T, t)) / 2); };
  const keep = (on) => { T = T.filter((_, c) => on[(c / 3) | 0]); from = from.filter((_, t) => on[t]); G = G.filter((_, t) => on[t]); look(); };
  look();
  /** Patches of one material: how large, how long the line around each is, and what lies along how much of it. */
  const patches = () => {
    const { id, count } = pieces(link, (t, o) => G[t] === G[o]), list = Array.from({ length: count }, () => ({ area: 0, border: 0, beside: new Map() }));
    for (let c = 0; c < T.length; c++) {
      const t = (c / 3) | 0, o = link[c] < 0 ? -1 : (link[c] / 3) | 0, r = list[id[t]];
      if (c % 3 === 0) r.area += area[t];
      if (o >= 0 && id[o] === id[t]) continue;
      const long = Math.hypot(...sub(corner(P, T, c), corner(P, T, after(c))));
      r.border += long;
      if (o >= 0) r.beside.set(G[o], (r.beside.get(G[o]) ?? 0) + long);
    }
    return { id, list };
  };

  // Honeycombs are only in the full version
  let part = pieces(link, (t, o) => G[t] === G[o]);
  const comb = lattices(P, T, link, area, part);
  keep(G.map((_, t) => !comb[part.id[t]]));

  // What is beside a shut line closes up, and later the line is drawn on top of it. Beside a lamp the lamp grows, so that no paint
  // shows between the two
  const cut = patches(), strip = G.map((g, t) => { const r = cut.list[cut.id[t]]; return name(g) === 'gap' && r.area < 0.005 * r.border; });
  const { knot, lines } = shutLines(P, T, link, area, strip), beside = new Map();
  for (let c = 0; c < T.length; c++) {
    const t = (c / 3) | 0, o = (link[c] / 3) | 0;
    if (!strip[t] || link[c] < 0 || strip[o]) continue;
    const list = beside.get(knot[t]) ?? beside.set(knot[t], new Map()).get(knot[t]);
    list.set(G[o], (list.get(G[o]) ?? 0) + Math.hypot(...sub(corner(P, T, c), corner(P, T, after(c)))));
  }
  const most = (list, less = () => 1) => [...list].sort(([a, x], [b, y]) => y * less(b) - x * less(a))[0]?.[0];
  G = G.map((g, t) => (strip[t] ? most(beside.get(knot[t]) ?? [], (o) => (kind(o) === PAINT ? 0.5 : 1)) ?? most(cut.list[cut.id[t]].beside) ?? g : g));

  if (rules.distant) {
    // From far away only a few materials can be told apart. Each stands for all like it, the largest first
    const classes = materials.map((_, g) => {
      const k = kind(g), [red, green, blue] = rgb[g], bright = Math.max(red, green, blue), metal = materials[g][3] > 0.5;
      const what = k === COVER || k === LAMP ? 'lamp' : k === CAP || k === PAINT ? 'paint' : k === GLASS ? 'glass' : k === RED || k === LENS ? 'red' : k ? `kind${k}`
        : bright < 0.24 ? 'dark' : red > 1.6 * Math.max(green, blue) ? 'red' : metal || bright < 0.35 ? 'grey' : [red, green, blue].map((x) => Math.round(x * 2)).join('');
      return `${what}/${only(g)}`;
    }), much = new Float64Array(materials.length), rank = (g) => much[g] + (DISTANT.some(([k]) => k === name(g)) ? 1e6 : 0);
    G.forEach((g, t) => { much[g] += area[t]; });
    // A cover at the back stands for a red lamp
    let end = 0;
    for (let i = 2; i < P.length; i += 3) end = Math.max(end, P[i]);
    const tail = materials.findIndex((_, g) => name(g) === 'tail');
    G = G.map((g, t) => (kind(g) === COVER && middle(P, T, t)[2] > end / 2 ? tail : g));
    const stands = classes.map((c) => classes.map((_, g) => g).filter((g) => classes[g] === c).sort((a, b) => rank(b) - rank(a))[0]);
    G = G.map((g) => stands[g]);
  } else {
    // Black is black
    const deep = materials.map((_, g) => (!kind(g) && ['gap', 'mesh'].includes(name(g)) ? materials.findIndex((__, o) => name(o) === 'hole' && only(o) === only(g)) : g));
    G = G.map((g) => (deep[g] >= 0 ? deep[g] : g));
  }

  // Parts too small to see, what other parts hide, and paint underneath, which often ends in teeth
  const lit = (g) => kind(g) > 0 && kind(g) < PAINT;
  part = pieces(link);
  const { seen, solid } = visible(P, T, area, link, part, rules.rim), floor = G.find((g) => name(g) === 'under');
  if (floor !== undefined) G = G.map((g, t) => (kind(g) === PAINT && seen[t] < 0.02 && unit(upright(P, T, t))[1] < -0.8 ? floor : g));
  // Patches that are too small or narrow
  for (let round = 0; round < 3; round++) {
    const { id, list } = patches();
    G = G.map((g, t) => {
      const r = list[id[t]], less = lit(g) ? 0.3 : 1;
      if (r.area > rules.patch * less && 2 * r.area > rules.strip * less * r.border) return g;
      return (r.into ??= most(r.beside, (o) => (lit(o) ? 2 : 1) * (1.05 - contrast[g][o]))) ?? g;
    });
  }
  const { id: spot, list: spots } = patches(), shown = new Float64Array(part.count), shows = new Float64Array(spots.length);
  const lamp = new Uint8Array(part.count);
  // Lamps and letters may be smaller than other things
  G.forEach((g, t) => { shown[part.id[t]] += seen[t] * area[t]; shows[spot[t]] += seen[t] * area[t]; if (lit(g) || name(g) === 'ink') lamp[part.id[t]] = 1; });
  const enough = shown.map((s, i) => (s > rules.part * (lamp[i] ? 0.2 : 1) && solid[i] >= rules.solid * (lamp[i] ? 0.15 : 1) ? 1 : 0));
  const on = G.map((_, t) => enough[part.id[t]] && (shows[spot[t]] > 0.01 * spots[spot[t]].area || spots[spot[t]].area > 0.5));
  let open = Array.from(seen.filter((_, t) => on[t]));
  keep(on);
  T = apart(P, T);
  look();

  // At a crease a surface ends as it does at another material, so each smooth patch becomes a material of its own beside others
  const way = (c) => { const i = f[from[(c / 3) | 0] + c % 3] * 3; return [n[i], n[i + 1], n[i + 2]]; };
  const plain = (t, o, c) => G[t] === G[o] && dot(way(c), way(after(link[c]))) > 0.7 && dot(way(after(c)), way(link[c])) > 0.7;
  let inner = new Uint8Array(G.length);
  if (rules.distant) {
    // From far away creases do not count, except at narrow walls that only lead inwards: the edges of wheel arches. Small ones go
    const wall = pieces(link, plain), sums = Array.from({ length: wall.count }, () => [0, 0, 0]);
    for (let c = 0; c < T.length; c++) {
      const s = sums[wall.id[(c / 3) | 0]];
      if (c % 3 === 0) s[0] += area[(c / 3) | 0];
      if (link[c] >= 0 && wall.id[(link[c] / 3) | 0] === wall.id[(c / 3) | 0]) continue;
      const long = Math.hypot(...sub(corner(P, T, c), corner(P, T, after(c))));
      s[1] += long; if (link[c] < 0) s[2] += long;
    }
    const narrow = sums.map(([a, border, loose]) => 2 * a < 0.08 * border && loose > 0.35 * border && loose < 0.85 * border), stays = G.map((_, t) => !narrow[wall.id[t]] || sums[wall.id[t]][0] > 0.02);
    inner = Uint8Array.from(wall.id, (i) => (narrow[i] ? 1 : 0)).filter((_, t) => stays[t]);
    open = open.filter((_, t) => stays[t]);
    keep(stays);
  }
  const smooth = pieces(link, rules.distant ? (t, o) => G[t] === G[o] && inner[t] === inner[o] : plain);
  const next = Array.from({ length: smooth.count }, () => new Set()), shade = new Int32Array(smooth.count).fill(-1), groups = new Map(), of = [];
  for (let c = 0; c < T.length; c++) if (link[c] >= 0) { const a = smooth.id[(c / 3) | 0], b = smooth.id[(link[c] / 3) | 0]; if (a !== b) next[a].add(b); }
  const what = new Int32Array(smooth.count);
  G.forEach((g, t) => { what[smooth.id[t]] = g; });
  const group = Uint8Array.from(G, (g, t) => {
    const i = smooth.id[t];
    if (shade[i] < 0) { const taken = new Set([...next[i]].filter((o) => what[o] === g).map((o) => shade[o])); let s = 0; while (taken.has(s) && s < 3) s++; shade[i] = s; }
    const key = g * 4 + shade[i];
    if (!groups.has(key)) { if (groups.size >= MOST) return groups.get(g * 4) ?? 0; groups.set(key, groups.size); of.push(g); }
    return groups.get(key);
  });

  // How much each triangle counts: what one sees more, and small parts more than their size
  part = pieces(link);
  const whole = new Float64Array(part.count), matte = materials.map(([, , rough, metal, k]) => !(k & KIND) && rough > 0.3 && metal < 0.5), dark = materials.map((_, g) => matte[g] && Math.max(...rgb[g]) < 0.1), pit = materials.map((_, g) => ['hole', 'under', 'gap', 'mesh'].includes(name(g)));
  G.forEach((_, t) => { whole[part.id[t]] += area[t]; });
  const W = Float64Array.from(G, (g, t) => (0.02 + 0.98 * open[t]) * (pit[m[f[from[t]]]] ? 0.15 : dark[g] ? 0.6 : 1) * Math.min(lit(g) ? 20 : 6, Math.max(1, (0.3 / whole[part.id[t]]) ** rules.small)));
  const scale = (g) => { const bend = rules.bend * (kind(g) >= PAINT ? 2 : matte[g] || (rules.distant && kind(g)) ? 0.15 : 1); return [bend, bend, bend, rules.shade * (dark[g] ? 0.1 : 1)]; };
  const A = new Float64Array(T.length * 4);
  for (let c = 0; c < T.length; c++) { const i = f[from[(c / 3) | 0] + c % 3], s = scale(G[(c / 3) | 0]); for (let k = 0; k < 3; k++) A[c * 4 + k] = n[i * 3 + k] * s[k]; A[c * 4 + 3] = ao[i] / 255 * s[3]; }
  // Lines count by how different the materials are and how much one sees of them, and more in narrow strips
  const { id, list } = patches(), narrow = new Float64Array(P.length / 3), clear = new Float64Array(P.length / 3);
  for (let c = 0; c < T.length; c++) { const t = (c / 3) | 0, r = list[id[t]]; narrow[T[c]] = Math.max(narrow[T[c]], Math.min(5, Math.max(1, 0.015 * r.border / Math.max(r.area, 1e-9)))); clear[T[c]] = Math.max(clear[T[c]], open[t]); }
  const line = (a, b, x, y) => rules.line * (b < 0 ? 0.6 : of[a] === of[b] ? 0.3 : name(of[a]) === 'under' || name(of[b]) === 'under' ? 0.08 : contrast[of[a]][of[b]]) * Math.min(narrow[x], narrow[y]) * (0.05 + 0.95 * Math.min(clear[x], clear[y]));
  const model = { P: Float64Array.from(P), T: Uint32Array.from(T), G: group, W, A };
  return dress(model, simplify(sooner(model, scale, of), { ...rules, line }), { rules, from, area, n, f, ao, of }, lines, materials, kind);
}

/** The same mesh without the points that make no difference at all, for speed. */
function sooner({ P, T, G, W, A }, scale, of) {
  const known = new Map(), at = [], use = new Uint32Array(T.length), values = [], weight = [];
  for (let c = 0; c < T.length; c++) {
    const t = (c / 3) | 0, key = T[c] * 256 + G[t], s = scale(of[G[t]]);
    let i = known.get(key);
    if (i === undefined) { known.set(key, i = at.length); at.push(c); values.push([0, 0, 0, 0, 0]); weight.push(0); }
    for (let k = 0; k < 4; k++) values[i][k] += A[c * 4 + k] / s[k];
    values[i][4]++;
    weight[i] = Math.max(weight[i], W[t]);
    use[c] = i;
  }
  const place = new Float32Array(at.length * 3), look = new Float32Array(at.length * 5);
  at.forEach((c, i) => { for (let k = 0; k < 3; k++) place[i * 3 + k] = P[T[c] * 3 + k]; for (let k = 0; k < 4; k++) look[i * 5 + k] = values[i][k] / values[i][4]; look[i * 5 + 4] = weight[i]; });
  const [index] = MeshoptSimplifier.simplifyWithAttributes(use, place, 3, look, 5, [0.03, 0.03, 0.03, 0.01, 0.005], null, 0, 0.0004, ['ErrorAbsolute']);
  const faces = index.length / 3, out = { P, T: new Uint32Array(index.length), G: new Uint8Array(faces), W: new Float64Array(faces), A: new Float64Array(index.length * 4) };
  index.forEach((i, c) => {
    const t = (c / 3) | 0, g = G[(at[i] / 3) | 0], s = scale(of[g]);
    out.T[c] = T[at[i]]; out.G[t] = g; out.W[t] += weight[i] / 3;
    for (let k = 0; k < 4; k++) out.A[c * 4 + k] = look[i * 5 + k] * s[k];
  });
  return out;
}

/** Gives the points of a simpler mesh the ways they face and the light that look most like the original's, and draws the shut lines. */
function dress({ P, T, G }, { corners, groups }, { rules, from, area, n, f, ao, of }, lines, materials, kind) {
  const sums = new Map();
  for (let c = 0; c < T.length; c++) {
    const t = (c / 3) | 0, i = f[from[t] + c % 3], key = T[c] * 256 + G[t], s = sums.get(key) ?? sums.set(key, [0, 0, 0, 0, 0]).get(key), much = area[t] + 1e-9;
    for (let k = 0; k < 3; k++) s[k] += n[i * 3 + k] * much;
    s[3] += ao[i] / 255 * much; s[4] += much;
  }
  const out = { p: [], n: [], ao: [], m: [], index: [] }, made = new Map(), first = [], group = [];
  corners.forEach((q, c) => {
    const g = groups[(c / 3) | 0], key = q * 256 + g;
    if (!made.has(key)) {
      const s = sums.get(key);
      made.set(key, group.length); group.push(g);
      out.p.push(P[q * 3], P[q * 3 + 1], P[q * 3 + 2]); out.m.push(of[g]); first.push(...unit(s), s[3] / s[4]);
    }
    out.index.push(made.get(key));
  });
  // Spread over its triangles, the values at the points should come as close as they can to the original everywhere
  const count = group.length, close = new Closest(out.p, out.index, 0.06), F = Array.from({ length: out.index.length / 3 }, (_, t) => unit(upright(out.p, out.index, t)));
  const step = area.reduce((x, y) => x + y, 0) / 40000, own = new Float64Array(count), want = new Float64Array(count * 4), beside = Array.from({ length: count }, () => new Map());
  for (let c = 0; c < out.index.length; c++) { const a = out.index[c], b = out.index[after(c)]; beside[a].set(b, 0); beside[b].set(a, 0); }
  let run = 0;
  for (let t = 0; t < G.length; t++) {
    run += area[t];
    if (run < step) continue;
    const much = Math.floor(run / step), ids = [0, 1, 2].map((k) => f[from[t] + k]), way = unit([0, 1, 2].map((k) => ids.reduce((x, i) => x + n[i * 3 + k], 0))), light = ids.reduce((x, i) => x + ao[i], 0) / 765;
    run -= much * step;
    const hit = close.find(middle(P, T, t), (s) => group[out.index[s * 3]] === G[t] && dot(F[s], way) > 0.3, 2);
    if (!hit) continue;
    const at = [0, 1, 2].map((k) => out.index[hit.t * 3 + k]);
    at.forEach((i, x) => {
      own[i] += much * hit.w[x] ** 2;
      [...way, light].forEach((v, k) => { want[i * 4 + k] += much * hit.w[x] * v; });
      at.forEach((j, y) => { if (j !== i) beside[i].set(j, beside[i].get(j) + much * hit.w[x] * hit.w[y]); });
    });
  }
  const now = Float64Array.from(first);
  for (let round = 0; round < 60; round++) for (let i = 0; i < count; i++) {
    const hold = 0.1 * own[i] + 0.3, even = rules.even * (own[i] + 0.3) / Math.max(1, beside[i].size);
    for (let k = 0; k < 4; k++) { let x = want[i * 4 + k] + hold * first[i * 4 + k]; for (const [j, w] of beside[i]) x += (even - w) * now[j * 4 + k]; now[i * 4 + k] = x / (own[i] + hold + even * beside[i].size); }
  }
  for (let i = 0; i < count; i++) {
    const at = [0, 1, 2].map((k) => first[i * 4 + k]), w = [0, 1, 2].map((k) => now[i * 4 + k]);
    // In the middle, where the other half begins, a surface that goes on faces neither side
    if (Math.abs(out.p[i * 3]) < 1e-5 && Math.abs(at[0]) < 0.05) w[0] = 0;
    const l = Math.hypot(...w);
    out.n.push(...(l > 0.3 && dot(w, at) > 0.4 * l ? w.map((x) => x / l) : at));
    out.ao.push(Math.min(255, Math.max(0, now[i * 4 + 3] * 255)));
  }
  // Shut lines lie on the finished surface as narrow strips that follow it
  const black = materials.findIndex(([k]) => k === 'gap'), faces = F.length, solid = (t) => { const k = t < faces ? kind(out.m[out.index[t * 3]]) : 0; return k >= PAINT || k === LENS; };
  for (const { line, wide } of rules.distant ? [] : lines) {
    const laid = line.map((q) => {
      const hit = close.find(q, solid, 1);
      return hit && hit.d < 0.03 ** 2 ? add([0, 1, 2].map((k) => hit.w.reduce((x, w, c) => x + w * out.p[out.index[hit.t * 3 + c] * 3 + k], 0)), F[hit.t], GAP.lift) : null;
    }).filter(Boolean);
    if (laid.length < 2) continue;
    const course = straighten(laid, GAP.error), start = out.m.length;
    course.forEach((q, i) => {
      const along = unit(sub(course[Math.min(i + 1, course.length - 1)], course[Math.max(i - 1, 0)])), hit = close.find(add(q, along, i ? -0.002 : 0.002), solid, 1), up = hit ? F[hit.t] : [1, 0, 0], side = unit(cross(up, along));
      for (const s of [-1, 1]) { out.p.push(...add(q, side, s * wide / 2)); out.n.push(...up); out.ao.push(255); out.m.push(black); }
      if (i) { const o = start + i * 2; out.index.push(o - 2, o, o - 1, o - 1, o, o + 1); }
    });
  }
  return out;
}

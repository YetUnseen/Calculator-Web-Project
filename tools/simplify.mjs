/**
 * Makes meshes simpler, for tools/cars.mjs. Edge after edge is closed, always the one that changes the look least, until few enough
 * triangles are left. Unlike with a library, the line between two materials stays the clean line it was drawn as, the halves of a car
 * keep meeting in its middle, and every triangle counts as much as one sees of it.
 */

/** What a point belongs to is kept as bits in three numbers: one for each material, and these in the last. */
const BITS = 30, LOCKED = 1 << 29, OPEN = 1 << 28, MIDDLE = 1 << 27;
/** So many materials there may be. */
export const MOST = BITS * 3 - 3;
/** Numbers in a sum of squared distances to planes: six products, three, one, and the weight of it all. */
const PLANES = 11;
/** The same for four values spread over a triangle (which way it faces, and how light it is): the products, and a slope for each value. */
const VALUES = PLANES + 16;

/** The smallest first, with two numbers beside each. */
class Heap {
  constructor(room) { this.cost = new Float64Array(room); this.what = new Int32Array(room); this.stamp = new Int32Array(room); this.size = 0; }

  push(cost, what, stamp) {
    if (this.size === this.cost.length) for (const name of ['cost', 'what', 'stamp']) { const more = new this[name].constructor(this.size * 2); more.set(this[name]); this[name] = more; }
    let i = this.size++;
    for (let up; i > 0 && cost < this.cost[up = (i - 1) >> 1]; i = up) this.put(i, this.cost[up], this.what[up], this.stamp[up]);
    this.put(i, cost, what, stamp);
  }

  put(i, cost, what, stamp) { this.cost[i] = cost; this.what[i] = what; this.stamp[i] = stamp; }

  pop() {
    const first = [this.cost[0], this.what[0], this.stamp[0]], end = --this.size, cost = this.cost[end];
    let i = 0;
    for (let next; (next = i * 2 + 1) < end; i = next) {
      if (next + 1 < end && this.cost[next + 1] < this.cost[next]) next++;
      if (this.cost[next] >= cost) break;
      this.put(i, this.cost[next], this.what[next], this.stamp[next]);
    }
    this.put(i, cost, this.what[end], this.stamp[end]);
    return first;
  }
}

function addPlane(Q, at, x, y, z, d, w) {
  Q[at] += w * x * x; Q[at + 1] += w * x * y; Q[at + 2] += w * x * z; Q[at + 3] += w * y * y; Q[at + 4] += w * y * z; Q[at + 5] += w * z * z;
  Q[at + 6] += w * x * d; Q[at + 7] += w * y * d; Q[at + 8] += w * z * d; Q[at + 9] += w * d * d; Q[at + 10] += w;
}

const far = (Q, at, x, y, z) => Q[at] * x * x + Q[at + 3] * y * y + Q[at + 5] * z * z
  + 2 * (Q[at + 1] * x * y + Q[at + 2] * x * z + Q[at + 4] * y * z + Q[at + 6] * x + Q[at + 7] * y + Q[at + 8] * z) + Q[at + 9];

/**
 * @param mesh `P` places, three numbers each; `T` three of them for each triangle; `G` the material of each triangle, below `MOST`;
 *   `W` how much each counts; `A` four values for every corner of a triangle, scaled to metres
 * @param rules `triangles` to end with, unless closing an edge would move something by more than `most` metres; goes on below that
 *   number as long as nothing changes by more than `enough`; `line(a, b)` how wide a strip a line between two materials counts
 *   as (`b` -1: the edge of the mesh); `turn` how far a triangle may turn over, as a cosine
 * @returns the triangles that are left: their corners, and the material of each
 */
export function simplify({ P, T, G, W, A }, { triangles, most, enough, line, turn = 0.2 }) {
  const points = P.length / 3, faces = G.length, alive = new Uint8Array(faces).fill(1), C = Uint32Array.from(T);
  const around = Array.from({ length: points }, () => []);
  for (let t = 0; t < faces; t++) for (let k = 0; k < 3; k++) around[C[t * 3 + k]].push(t);
  // Every material that meets at a point has values of its own there
  const first = new Int32Array(points).fill(-1), next = [], of = [];
  const values = (p, g) => { for (let w = first[p]; w >= 0; w = next[w]) if (of[w] === g) return w; return -1; };
  for (let c = 0; c < C.length; c++) if (values(C[c], G[(c / 3) | 0]) < 0) { next.push(first[C[c]]); of.push(G[(c / 3) | 0]); first[C[c]] = of.length - 1; }
  const S = new Float64Array(of.length * 4), sums = new Float64Array(of.length);
  const area = new Float64Array(faces), normal = new Float64Array(faces * 3);
  for (let t = 0; t < faces; t++) {
    const [a, b, c] = [C[t * 3] * 3, C[t * 3 + 1] * 3, C[t * 3 + 2] * 3];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, s = Math.hypot(x, y, z);
    area[t] = s / 2;
    if (s > 0) { normal[t * 3] = x / s; normal[t * 3 + 1] = y / s; normal[t * 3 + 2] = z / s; }
    for (let k = 0; k < 3; k++) {
      const w = values(C[t * 3 + k], G[t]), much = s + 1e-9;
      for (let i = 0; i < 4; i++) S[w * 4 + i] += A[(t * 3 + k) * 4 + i] * much;
      sums[w] += much;
    }
  }
  for (let w = 0; w < of.length; w++) for (let i = 0; i < 4; i++) S[w * 4 + i] /= sums[w];

  // How far a place is from the original surfaces, and how its values are from theirs
  const Q = new Float64Array(points * PLANES), H = new Float64Array(of.length * VALUES);
  for (let t = 0; t < faces; t++) {
    const much = area[t] * W[t] / 3, nx = normal[t * 3], ny = normal[t * 3 + 1], nz = normal[t * 3 + 2];
    if (!much) continue;
    const ids = [C[t * 3], C[t * 3 + 1], C[t * 3 + 2]], ws = ids.map((p) => values(p, G[t])), [a, b, c] = ids.map((p) => p * 3);
    const d = -(nx * P[a] + ny * P[a + 1] + nz * P[a + 2]), s = area[t] * 2;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    // Slopes of a value that grows by one towards the second corner, or the third
    const bx = (vy * nz - vz * ny) / s, by = (vz * nx - vx * nz) / s, bz = (vx * ny - vy * nx) / s, cx = (ny * uz - nz * uy) / s, cy = (nz * ux - nx * uz) / s, cz = (nx * uy - ny * ux) / s;
    for (const p of ids) addPlane(Q, p * PLANES, nx, ny, nz, d, much);
    const wide = Math.sqrt(s) < 1e-4;
    for (let i = 0; i < 4; i++) {
      const v = S[ws[0] * 4 + i], e = wide ? 0 : S[ws[1] * 4 + i] - v, f = wide ? 0 : S[ws[2] * 4 + i] - v;
      const x = e * bx + f * cx, y = e * by + f * cy, z = e * bz + f * cz, o = v - x * P[a] - y * P[a + 1] - z * P[a + 2];
      for (const w of ws) {
        const at = w * VALUES;
        addPlane(H, at, x, y, z, o, much);
        H[at + PLANES + i * 4] += much * x; H[at + PLANES + i * 4 + 1] += much * y; H[at + PLANES + i * 4 + 2] += much * z; H[at + PLANES + i * 4 + 3] += much * o;
      }
    }
  }

  // The points around one, and what lies between it and each
  const near = new Int32Array(4096), shared = new Uint8Array(4096), one = new Int16Array(4096), other = new Int16Array(4096), slot = new Int32Array(points), token = new Int32Array(points);
  let turnOf = 0, found = 0;
  const low = new Int32Array(points), mid = new Int32Array(points), high = new Int32Array(points);
  function survey(p) {
    turnOf++; found = 0;
    let lo = 0, mi = 0, hi = 0;
    const list = around[p];
    let kept = 0;
    for (const t of list) {
      if (!alive[t]) continue;
      list[kept++] = t;
      const g = G[t];
      if (g < BITS) lo |= 1 << g; else if (g < BITS * 2) mi |= 1 << (g - BITS); else hi |= 1 << (g - BITS * 2);
      for (let k = 0; k < 3; k++) {
        const q = C[t * 3 + k];
        if (q === p) continue;
        if (token[q] !== turnOf) { token[q] = turnOf; slot[q] = found; near[found] = q; shared[found] = 1; one[found] = g; other[found++] = -1; }
        else { const i = slot[q]; shared[i]++; other[i] = g; }
      }
    }
    list.length = kept;
    for (let i = 0; i < found; i++) {
      if (shared[i] === 1) hi |= OPEN | (Math.abs(P[p * 3]) < 1e-5 && Math.abs(P[near[i] * 3]) < 1e-5 ? MIDDLE : 0);
      else if (shared[i] > 2) hi |= LOCKED;
    }
    low[p] = lo; mid[p] = mi; high[p] = hi;
  }
  const isLine = (i) => shared[i] !== 2 || one[i] !== other[i];

  // Lines between materials, and the edges of the mesh, keep their course
  for (let p = 0; p < points; p++) {
    survey(p);
    for (let i = 0; i < found; i++) {
      const q = near[i];
      if (q < p || !isLine(i)) continue;
      const x = P[q * 3] - P[p * 3], y = P[q * 3 + 1] - P[p * 3 + 1], z = P[q * 3 + 2] - P[p * 3 + 2], length = Math.hypot(x, y, z);
      if (!length) continue;
      const wide = line(one[i], other[i], p, q) * length / 2;
      for (const t of around[p]) {
        if (C[t * 3] !== q && C[t * 3 + 1] !== q && C[t * 3 + 2] !== q) continue;
        const nx = normal[t * 3], ny = normal[t * 3 + 1], nz = normal[t * 3 + 2], ox = (y * nz - z * ny) / length, oy = (z * nx - x * nz) / length, oz = (x * ny - y * nx) / length;
        const d = -(ox * P[p * 3] + oy * P[p * 3 + 1] + oz * P[p * 3 + 2]);
        addPlane(Q, p * PLANES, ox, oy, oz, d, wide); addPlane(Q, q * PLANES, ox, oy, oz, d, wide);
      }
    }
  }

  /** What it costs to move a point to another. */
  function price(p, q) {
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    let cost = Math.max(0, far(Q, p * PLANES, x, y, z) + far(Q, q * PLANES, x, y, z));
    if (cost > most * most * (Q[p * PLANES + 10] + Q[q * PLANES + 10])) return Infinity;
    for (let w = first[p]; w >= 0; w = next[w]) {
      const g = of[w];
      if (!((g < BITS ? low[p] >> g : g < BITS * 2 ? mid[p] >> (g - BITS) : high[p] >> (g - BITS * 2)) & 1)) continue;
      const v = values(q, g);
      for (const at of [w * VALUES, v * VALUES]) {
        let sum = far(H, at, x, y, z);
        for (let i = 0; i < 4; i++) { const s = S[v * 4 + i], o = at + PLANES + i * 4; sum += H[at + 10] / 4 * s * s - 2 * s * (H[o] * x + H[o + 1] * y + H[o + 2] * z + H[o + 3]); }
        cost += Math.max(0, sum);
      }
    }
    const dx = x - P[p * 3], dy = y - P[p * 3 + 1], dz = z - P[p * 3 + 2];
    return cost + 1e-9 * (dx * dx + dy * dy + dz * dz);
  }

  const mark = new Int32Array(points);
  let marks = 0;
  /** Whether moving a point to another keeps the surface whole, and turns no triangle over. Follows a survey of `p`. */
  function sound(p, q) {
    marks++;
    let common = 0, both = 0;
    for (const t of around[q]) {
      if (!alive[t]) continue;
      for (let k = 0; k < 3; k++) { const o = C[t * 3 + k]; if (o === p) both++; else if (o !== q && token[o] === turnOf && mark[o] !== marks) { mark[o] = marks; common++; } }
    }
    if (common !== both) return false;
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2], ox = P[p * 3], oy = P[p * 3 + 1], oz = P[p * 3 + 2];
    for (const t of around[p]) {
      const i = C[t * 3] === p ? 0 : C[t * 3 + 1] === p ? 1 : 2, a = C[t * 3 + (i + 1) % 3], b = C[t * 3 + (i + 2) % 3];
      if (a === q || b === q) continue;
      if (mark[a] === marks && mark[b] === marks) for (const s of around[q]) if (alive[s] && [0, 1, 2].every((k) => { const o = C[s * 3 + k]; return o === a || o === b || o === q; })) return false;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = x - P[a * 3], vy = y - P[a * 3 + 1], vz = z - P[a * 3 + 2], wx = ox - P[a * 3], wy = oy - P[a * 3 + 1], wz = oz - P[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, mx = uy * wz - uz * wy, my = uz * wx - ux * wz, mz = ux * wy - uy * wx;
      const now = Math.hypot(nx, ny, nz), was = Math.hypot(mx, my, mz), long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (vx - ux) ** 2 + (vy - uy) ** 2 + (vz - uz) ** 2);
      if (nx * mx + ny * my + nz * mz < turn * now * was) return false;
      if (now < 0.006 * long) return false;
    }
    return true;
  }

  const heap = new Heap(points * 2), stamp = new Int32Array(points), to = new Int32Array(points), costs = new Float64Array(4096);
  function plan(p) {
    stamp[p]++;
    survey(p);
    if (!found || high[p] & LOCKED) return;
    let lines = 0;
    for (let i = 0; i < found; i++) if (isLine(i)) lines++;
    let options = 0;
    for (let i = 0; i < found; i++) {
      const q = near[i];
      costs[i] = Infinity;
      if ((low[p] & ~low[q]) || (mid[p] & ~mid[q]) || (high[p] & ~high[q]) || (lines && !isLine(i)) || (lines > 2 && !(high[q] & LOCKED) && corners[q] < 3)) continue;
      costs[i] = price(p, q);
      if (costs[i] < Infinity) options++;
    }
    for (; options > 0; options--) {
      let best = 0;
      for (let i = 1; i < found; i++) if (costs[i] < costs[best]) best = i;
      const q = near[best], cost = costs[best];
      if (sound(p, q)) { to[p] = q; heap.push(cost, p, stamp[p]); return; }
      costs[best] = Infinity;
    }
  }
  const corners = new Uint8Array(points);
  const count = (p) => { let lines = 0; for (let i = 0; i < found; i++) if (isLine(i)) lines++; corners[p] = Math.min(255, lines); };
  for (let p = 0; p < points; p++) { survey(p); count(p); }
  let left = faces;
  for (let p = 0; p < points; p++) plan(p);
  const ring = [];
  while (heap.size && left > 0) {
    const [cost, p, when] = heap.pop();
    if (when !== stamp[p]) continue;
    const q = to[p];
    if (left <= triangles && cost > enough * enough * (Q[p * PLANES + 10] + Q[q * PLANES + 10])) break;
    survey(p);
    if (!sound(p, q)) { plan(p); continue; }
    for (const t of around[p]) {
      const k = C[t * 3] === p ? 0 : C[t * 3 + 1] === p ? 1 : 2;
      if (C[t * 3 + (k + 1) % 3] === q || C[t * 3 + (k + 2) % 3] === q) { alive[t] = 0; left--; } else { C[t * 3 + k] = q; around[q].push(t); }
    }
    for (let i = 0; i < PLANES; i++) Q[q * PLANES + i] += Q[p * PLANES + i];
    for (let w = first[p]; w >= 0; w = next[w]) { const v = values(q, of[w]); if (v >= 0) for (let i = 0; i < VALUES; i++) H[v * VALUES + i] += H[w * VALUES + i]; }
    around[p] = [];
    stamp[p]++;
    survey(q); count(q);
    ring.length = 0;
    for (let i = 0; i < found; i++) ring.push(near[i]);
    for (const o of ring) { survey(o); count(o); }
    plan(q);
    for (const o of ring) plan(o);
  }
  return { corners: C.filter((_, c) => alive[(c / 3) | 0]), groups: G.filter((_, t) => alive[t]) };
}

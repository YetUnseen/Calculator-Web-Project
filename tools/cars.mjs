// Packs the cars modelled in tools/blender into data/cars: simplified to a full version, a light one and one for far away, and as few
// bytes as is easy to read. A file is the length of its head, the head (with the length of each version in `parts`), and the versions.
//
//   node tools/cars.mjs [name...]    packs these, or every car in tools/blender/build
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
/** Errors in metres, triangles for one half of the car, and how small a loose piece is left out. */
const LIGHT = { error: 0.02, triangles: 5200, smallest: 0.035, normals: 0.05, materials: 0.12 };
const FAR = { error: 0.12, triangles: 650, smallest: 0.16, normals: 0.03, materials: 0.05 };
/** Thinner walls than this many metres make a honeycomb, which only the full version has. */
const LATTICE = 0.005;
/** What of a kind says what a material is. Above these bits it says when the part is there: see `ONLY` in tools/blender/finish.py. */
const KIND = 31;
/** In how many steps the way a surface faces is written. Reflections in paint and glass show every bend: 127 would crumple them. */
const FACING = 1023;
/** How much the way they face counts when the full version gets simpler: more for paint and glass, whose reflections are sharp. */
const SHINY = 0.72, DULL = 0.084;
const from = 'tools/blender/build';
mkdirSync('data/cars', { recursive: true });

/** The triangles of a mesh without its duplicates: `one` gives for every point the first like it. */
function weld(count, key) {
  const seen = new Map(), one = new Uint32Array(count), kept = [];
  for (let i = 0; i < count; i++) {
    const k = key(i);
    let at = seen.get(k);
    if (at === undefined) { seen.set(k, at = kept.length); kept.push(i); }
    one[i] = at;
  }
  return { one, kept };
}

function simplify(index, P, A, weights, triangles, error, flags) {
  return MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index), P, 3, A, weights.length, weights, null, triangles * 3, error, ['ErrorAbsolute', 'Prune', ...flags]);
}

/** Every version is a list of corners into the model's own points, three for each triangle. */
function fullVersion({ p, n, f, m, ao, points }, materials) {
  const matters = materials.map(([, , , , kind]) => ([22, 23, 25].includes(kind & KIND) ? SHINY : DULL));
  const at = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].map((x) => Math.round(x * 2e4)).join();
  const { one, kept } = weld(points, (i) => `${at(i)};${[n[i * 3], n[i * 3 + 1], n[i * 3 + 2]].map((x) => Math.round(x * 24)).join()};${m[i]}`);
  const P = new Float32Array(kept.length * 3), A = new Float32Array(kept.length * 4);
  kept.forEach((i, k) => {
    for (let c = 0; c < 3; c++) { P[k * 3 + c] = Math.round(p[i * 3 + c] * 2e4) / 2e4; A[k * 4 + c] = n[i * 3 + c] * matters[m[i]]; }
    A[k * 4 + 3] = ao[i] / 255;
  });
  const F = [];
  for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [one[f[i]], one[f[i + 1]], one[f[i + 2]]]; if (a !== b && b !== c && a !== c) F.push(a, b, c); }
  const [index] = simplify(F, P, A, [1, 1, 1, 0.03], Math.round(Math.min(F.length / 3 * 0.14, 55000)), 0.0006, []);
  return Array.from(index, (k) => kept[k]);
}

/**
 * A much simpler version. Creases and the borders of materials would keep the whole model from getting simpler, so it is simplified
 * as one surface, and afterwards every triangle gets back the material that lies there, and every corner the way it faces.
 */
function simpleVersion({ p, n, f, m, points }, materials, { error, triangles, smallest, normals, materials: weight }) {
  const place = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].map((x) => Math.round(x * 1e4)).join();
  const { one, kept } = weld(points, place);
  // Which triangles hang together, and how large each such piece is
  const parent = Uint32Array.from(kept, (_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < f.length; i += 3) { const a = root(one[f[i]]); parent[root(one[f[i + 1]])] = a; parent[root(one[f[i + 2]])] = a; }
  const pieces = new Map();
  const edges = new Map();
  const point = (k) => [0, 1, 2].map((c) => p[kept[k] * 3 + c]);
  for (let i = 0; i < f.length; i += 3) {
    const t = [one[f[i]], one[f[i + 1]], one[f[i + 2]]], id = `${root(t[0])}/${m[f[i]]}`;
    let piece = pieces.get(id);
    if (!piece) pieces.set(id, piece = { lo: [9, 9, 9], hi: [-9, -9, -9], area: 0, border: 0 });
    const [a, b, c] = t.map(point), u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
    piece.area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) { piece.lo[k] = Math.min(piece.lo[k], q[k]); piece.hi[k] = Math.max(piece.hi[k], q[k]); }
    for (let k = 0; k < 3; k++) {
      const x = t[k], y = t[(k + 1) % 3], key = x < y ? `${x},${y}` : `${y},${x}`;
      edges.set(key, edges.has(key) ? null : { piece, length: Math.hypot(...point(x).map((q, j) => q - point(y)[j])) });
    }
  }
  for (const edge of edges.values()) if (edge) edge.piece.border += edge.length;
  const name = (i) => materials[m[i]][0];
  const F = [], source = [];
  for (let i = 0; i < f.length; i += 3) {
    const t = [one[f[i]], one[f[i + 1]], one[f[i + 2]]];
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    const { lo, hi, area, border } = pieces.get(`${root(t[0])}/${m[f[i]]}`);
    if (Math.hypot(...hi.map((x, k) => x - lo[k])) < smallest || (border && name(f[i]) === 'mesh' && area / border < LATTICE)) continue;
    F.push(...t);
    source.push(i);
  }
  // Materials count by their colour, and by whether they shine or shimmer
  const look = materials.map(([, hex, , metal, all]) => [all & KIND, hex, metal]).map(([kind, hex, metal]) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, kind === 23 || kind === 24 ? 1 : 0, kind > 0 && kind < 20 ? 1 : 0, metal * 0.5]);
  const P = new Float32Array(kept.length * 3), size = 4 + look[0].length, A = new Float32Array(kept.length * size), sums = new Uint16Array(kept.length);
  for (let i = 0; i < points; i++) {
    const k = one[i];
    sums[k]++;
    for (let c = 0; c < 3; c++) A[k * size + c] += n[i * 3 + c];
    look[m[i]].forEach((x, c) => { A[k * size + 3 + c] += x; });
  }
  kept.forEach((i, k) => {
    for (let c = 0; c < 3; c++) P[k * 3 + c] = Math.round(p[i * 3 + c] * 1e4) / 1e4;
    const length = Math.hypot(A[k * size], A[k * size + 1], A[k * size + 2]) || 1;
    for (let c = 0; c < size; c++) A[k * size + c] /= c < 3 ? length : sums[k];
    // The middle of the car, where the other half begins, stays where it is
    A[k * size + size - 1] = Math.abs(P[k * 3]) < 1e-4 ? 1 : 0;
  });
  const weights = [normals, normals, normals, ...look[0].map(() => weight), 0.5];
  let [index] = simplify(F, P, A, weights, triangles, error, ['Permissive']);
  if (index.length > triangles * 3 * 1.5) [index] = MeshoptSimplifier.simplifySloppy(new Uint32Array(index), P, 3, null, triangles * 3, error);
  // Parts that are not always there, such as a wing, stay apart from what is next to them
  const only = new Uint8Array(kept.length);
  for (let i = 0; i < points; i++) only[root(one[i])] ||= materials[m[i]][4] >> 5;
  // Original triangles by where they are, to look up materials
  const CELL = 0.05, grid = new Map();
  const middle = (t) => [0, 1, 2].map((c) => (P[t[0] * 3 + c] + P[t[1] * 3 + c] + P[t[2] * 3 + c]) / 3);
  const facing = (t) => {
    const [a, b, c] = t.map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]), u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s = Math.hypot(...w) || 1;
    return w.map((x) => x / s);
  };
  source.forEach((i, k) => {
    const t = F.slice(k * 3, k * 3 + 3), q = middle(t), key = q.map((x) => Math.floor(x / CELL)).join(), list = grid.get(key) ?? [];
    list.push({ i, q, w: facing(t), only: only[root(t[0])] });
    grid.set(key, list);
  });
  const nearest = (q, w, group) => {
    const cell = q.map((x) => Math.floor(x / CELL));
    let best = -1, least = Infinity;
    for (let r = 0; r < 9 && (best < 0 || r < 2); r++) {
      for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) {
        if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
        for (const o of grid.get(`${cell[0] + x},${cell[1] + y},${cell[2] + z}`) ?? []) {
          if (o.only !== group) continue;
          const turned = 1 - (w[0] * o.w[0] + w[1] * o.w[1] + w[2] * o.w[2]);
          const far = Math.hypot(q[0] - o.q[0], q[1] - o.q[1], q[2] - o.q[2]) + turned * 0.05;
          if (far < least) { least = far; best = o.i; }
        }
      }
    }
    return m[f[best]];
  };
  const twins = kept.map(() => []);
  for (let i = 0; i < points; i++) twins[one[i]].push(i);
  const corners = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]], w = facing(t), material = nearest(middle(t), w, only[root(t[0])]);
    for (const k of t) {
      let best = twins[k][0], most = -Infinity;
      for (const o of twins[k]) {
        const like = n[o * 3] * w[0] + n[o * 3 + 1] * w[1] + n[o * 3 + 2] * w[2] + (m[o] === material ? 0.3 : 0);
        if (like > most) { most = like; best = o; }
      }
      corners.push({ point: best, material });
    }
  }
  return corners;
}

/** Writes numbers in as few bytes as each needs. */
function pack({ p, n, ao, m }, version) {
  const out = [];
  const whole = (x) => { while (x > 127) { out.push((x & 127) | 128); x >>>= 7; } out.push(x); };
  const signed = (x) => whole(x < 0 ? -x * 2 - 1 : x * 2);
  const corners = version.map((c) => (typeof c === 'number' ? { point: c, material: m[c] } : c));
  const { one, kept } = weld(corners.length, (i) => corners[i].point * 256 + corners[i].material);
  const [order, count] = MeshoptEncoder.reorderMesh(one, true, true);
  const back = new Uint32Array(count);
  order.forEach((to, i) => { if (to !== 0xffffffff) back[to] = i; });
  whole(count); whole(one.length / 3);
  const last = [0, 0, 0, 0, 0, 0];
  for (const i of back) {
    const { point: s, material } = corners[kept[i]], l = Math.abs(n[s * 3]) + Math.abs(n[s * 3 + 1]) + Math.abs(n[s * 3 + 2]) || 1;
    let u = n[s * 3] / l, v = n[s * 3 + 1] / l;
    if (n[s * 3 + 2] < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    const now = [p[s * 3] * 5000, p[s * 3 + 1] * 5000, p[s * 3 + 2] * 5000, u * FACING, v * FACING, ao[s] / 4].map(Math.round);
    whole(material);
    now.forEach((x, c) => { signed(x - last[c]); last[c] = x; });
  }
  let next = 0;
  for (const i of one) { whole(next - i); if (i === next) next++; }
  return { bytes: Buffer.from(out), says: `${one.length / 3} triangles, ${Math.round(out.length / 1024)} KB` };
}

const wanted = process.argv.slice(2);
for (const file of readdirSync(from).filter((name) => name.endsWith('.mesh') && (!wanted.length || wanted.includes(name.slice(0, -5))))) {
  const raw = readFileSync(`${from}/${file}`);
  const headSize = raw.readUInt32LE(0), { points, triangles, materials, ...rest } = JSON.parse(raw.toString('utf8', 4, 4 + headSize));
  let next = 4 + headSize;
  const take = (Type, count) => { const size = count * Type.BYTES_PER_ELEMENT, a = new Type(raw.buffer.slice(raw.byteOffset + next, raw.byteOffset + next + size)); next += size; return a; };
  const mesh = { points, p: take(Float32Array, points * 3), n: take(Float32Array, points * 3), f: take(Uint32Array, triangles * 3), m: take(Uint8Array, points), ao: take(Uint8Array, points) };
  const versions = [fullVersion(mesh, materials), simpleVersion(mesh, materials, LIGHT), simpleVersion(mesh, materials, FAR)].map((v) => pack(mesh, v));
  const head = Buffer.from(JSON.stringify({ ...rest, facing: FACING, parts: versions.map(({ bytes }) => bytes.length), materials: materials.map(([, ...r]) => r) }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  writeFileSync(`data/cars/${file.slice(0, -5)}.bin`, Buffer.concat([size, head, ...versions.map(({ bytes }) => bytes)]));
  console.log(file, versions.map(({ says }) => says).join('; '));
}

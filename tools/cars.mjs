// Packs the cars modelled in tools/blender into data/cars: simplified to a full version, a light one and one for far away, and as few
// bytes as is easy to read. A file is the length of its head, the head (with the length of each version in `parts`), and the versions.
//
//   node tools/cars.mjs [name...]    packs these, or every car in tools/blender/build
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { DISTANT, FAR, KIND, LIGHT, simpleVersion } from './versions.mjs';

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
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

/** Looks the same as what came out of Blender, with far fewer triangles. */
function fullVersion(mesh, materials) {
  const { p, n, f, m, ao, points } = mesh;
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
  const [index] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(F), P, 3, A, 4, [1, 1, 1, 0.03], null, Math.round(F.length * 0.14 / 3) * 3, 0.0006, ['ErrorAbsolute', 'Prune']);
  return { ...mesh, index: Array.from(index, (k) => kept[k]) };
}

/** Writes a mesh as numbers that each take as few bytes as they need. */
function pack({ p, n, ao, m, index }) {
  const out = [];
  const whole = (x) => { while (x > 127) { out.push((x & 127) | 128); x >>>= 7; } out.push(x); };
  const signed = (x) => whole(x < 0 ? -x * 2 - 1 : x * 2);
  const { one, kept } = weld(index.length, (i) => index[i]);
  const [order, count] = MeshoptEncoder.reorderMesh(one, true, true);
  const back = new Uint32Array(count);
  order.forEach((to, i) => { if (to !== 0xffffffff) back[to] = i; });
  whole(count); whole(one.length / 3);
  const last = [0, 0, 0, 0, 0, 0];
  for (const i of back) {
    const s = index[kept[i]], l = Math.abs(n[s * 3]) + Math.abs(n[s * 3 + 1]) + Math.abs(n[s * 3 + 2]) || 1;
    let u = n[s * 3] / l, v = n[s * 3 + 1] / l;
    if (n[s * 3 + 2] < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    const now = [p[s * 3] * 5000, p[s * 3 + 1] * 5000, p[s * 3 + 2] * 5000, u * FACING, v * FACING, ao[s] / 4].map(Math.round);
    whole(m[s]);
    now.forEach((x, c) => { signed(x - last[c]); last[c] = x; });
  }
  let next = 0;
  for (const i of one) { whole(next - i); if (i === next) next++; }
  return { bytes: Buffer.from(out), says: `${one.length / 3} triangles, ${Math.round(out.length / 1024)} KB` };
}

const wanted = process.argv.slice(2);
for (const file of readdirSync(from).filter((name) => name.endsWith('.mesh') && (!wanted.length || wanted.includes(name.slice(0, -5))))) {
  const raw = readFileSync(`${from}/${file}`);
  const headSize = raw.readUInt32LE(0), { points, triangles, materials, traffic, ...rest } = JSON.parse(raw.toString('utf8', 4, 4 + headSize));
  let next = 4 + headSize;
  const take = (Type, count) => { const size = count * Type.BYTES_PER_ELEMENT, a = new Type(raw.buffer.slice(raw.byteOffset + next, raw.byteOffset + next + size)); next += size; return a; };
  const mesh = { points, p: take(Float32Array, points * 3), n: take(Float32Array, points * 3), f: take(Uint32Array, triangles * 3), m: take(Uint8Array, points), ao: take(Uint8Array, points) };
  materials.push(...DISTANT);
  const versions = [simpleVersion(mesh, materials, LIGHT), simpleVersion(mesh, materials, FAR)].map(pack);
  // Nobody can drive or buy what is only among the traffic, so it has no full version
  versions.unshift(traffic ? { bytes: Buffer.alloc(0), says: 'only for traffic' } : pack(fullVersion(mesh, materials)));
  const head = Buffer.from(JSON.stringify({ ...rest, facing: FACING, parts: versions.map(({ bytes }) => bytes.length), materials: materials.map(([, ...r]) => r) }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  writeFileSync(`data/cars/${file.slice(0, -5)}.bin`, Buffer.concat([size, head, ...versions.map(({ bytes }) => bytes)]));
  console.log(file, versions.map(({ says }) => says).join('; '));
}

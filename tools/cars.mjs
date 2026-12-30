// Packs the cars modelled in tools/blender into data/cars: simplified to a full and a light version, and as few bytes as is easy to read.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
const LEVELS = [{ error: 0.0006, share: 0.14 }, { error: 0.004, share: 0.02 }];
const from = 'tools/blender/build';
mkdirSync('data/cars', { recursive: true });

const bytes = () => {
  const out = [];
  const whole = (n) => { while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); };
  return { out, whole, signed: (n) => whole(n < 0 ? -n * 2 - 1 : n * 2) };
};

for (const file of readdirSync(from).filter((name) => name.endsWith('.mesh') && (process.argv.length < 3 || process.argv.includes(name.slice(0, -5))))) {
  const raw = readFileSync(`${from}/${file}`);
  const headSize = raw.readUInt32LE(0), info = JSON.parse(raw.toString('utf8', 4, 4 + headSize));
  const { points, triangles, materials } = info;
  let at = 4 + headSize;
  const take = (Type, count) => { const a = new Type(raw.buffer.slice(raw.byteOffset + at, raw.byteOffset + at + count * Type.BYTES_PER_ELEMENT)); at += count * Type.BYTES_PER_ELEMENT; return a; };
  const p = take(Float32Array, points * 3), n = take(Float32Array, points * 3), f = take(Uint32Array, triangles * 3), m = take(Uint8Array, points), ao = take(Uint8Array, points);
  // Points that are the same are one
  const seen = new Map(), one = new Uint32Array(points), kept = [];
  for (let i = 0; i < points; i++) {
    const key = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].map((x) => Math.round(x * 2e4)).join() + ';' + [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]].map((x) => Math.round(x * 24)).join() + ';' + m[i];
    if (!seen.has(key)) { seen.set(key, kept.length); kept.push(i); }
    one[i] = seen.get(key);
  }
  const P = new Float32Array(kept.length * 3), A = new Float32Array(kept.length * 4);
  kept.forEach((i, k) => {
    for (let c = 0; c < 3; c++) { P[k * 3 + c] = Math.round(p[i * 3 + c] * 2e4) / 2e4; A[k * 4 + c] = n[i * 3 + c]; }
    A[k * 4 + 3] = ao[i] / 255;
  });
  const F = [];
  for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [one[f[i]], one[f[i + 1]], one[f[i + 2]]]; if (a !== b && b !== c && a !== c) F.push(a, b, c); }
  const w = bytes();
  const parts = [];
  for (const { error, share } of LEVELS) {
    const [index, left] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(F), P, 3, A, 4, [0.12, 0.12, 0.12, 0.03], null, Math.round(F.length * share / 3) * 3, error, ['ErrorAbsolute', 'Prune']);
    const [order, count] = MeshoptEncoder.reorderMesh(index, true, true);
    const back = new Uint32Array(count);
    order.forEach((to, i) => { if (to !== 0xffffffff) back[to] = i; });
    w.whole(count); w.whole(index.length / 3);
    const last = [0, 0, 0, 0, 0, 0];
    for (const i of back) {
      const s = kept[i], l = Math.abs(n[s * 3]) + Math.abs(n[s * 3 + 1]) + Math.abs(n[s * 3 + 2]) || 1;
      let u = n[s * 3] / l, v = n[s * 3 + 1] / l;
      if (n[s * 3 + 2] < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
      const now = [P[i * 3] * 5000, P[i * 3 + 1] * 5000, P[i * 3 + 2] * 5000, u * 127, v * 127, ao[s] / 4].map(Math.round);
      w.whole(m[s]);
      now.forEach((x, c) => { w.signed(x - last[c]); last[c] = x; });
    }
    let next = 0;
    for (const i of index) { w.whole(next - i); if (i === next) next++; }
    parts.push(`${count} points, ${index.length / 3} triangles (${(left * 1000).toFixed(2)} mm)`);
  }
  const { points: _, triangles: __, ...rest } = info;
  const head = Buffer.from(JSON.stringify({ ...rest, materials: materials.map(([, ...r]) => r) }));
  const size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  writeFileSync(`data/cars/${file.slice(0, -5)}.bin`, Buffer.concat([size, head, Buffer.from(w.out)]));
  console.log(file, parts.join('; '), Math.round(w.out.length / 1024), 'KB');
}

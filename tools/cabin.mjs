// Packs the parts for the inside of the cars that tools/blender/cabin_hand.py made into data/cabin.bin: each once in full and once
// with few triangles. Usage: node tools/cabin.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

/** What to keep of each part: triangles in full, and for computers that can do little. */
const PARTS = { glove: [4600, 900], sleeve: [1700, 320] };
const STEP = 1 / 50000;

await MeshoptSimplifier.ready;
const entries = [], blobs = [];
let roles;
for (const [name, targets] of Object.entries(PARTS)) {
  const bytes = readFileSync(`tools/blender/build/cabin/${name}.part`), start = 4 + bytes.readUInt32LE(0), head = JSON.parse(bytes.toString('utf8', 4, start));
  let at = bytes.byteOffset + start;
  const take = (type, count) => { const out = new type(bytes.buffer.slice(at, at += count * type.BYTES_PER_ELEMENT)); return out; };
  const { points: n, triangles } = head, position = take(Float32Array, n * 3), normal = take(Float32Array, n * 3), index = take(Uint32Array, triangles * 3), role = take(Uint8Array, n), open = take(Uint8Array, n);
  roles = head.roles;
  for (const target of targets) {
    const looks = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) looks.set([normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2], open[i] / 255], i * 4);
    const [kept] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, looks, 4, [0.35, 0.35, 0.35, 0.25], null, target * 3, 0.2);
    const number = new Map(), old = [], triangle = Uint16Array.from(kept, (i) => { let k = number.get(i); if (k === undefined) { number.set(i, k = old.length); old.push(i); } return k; });
    const place = new Int16Array(old.length * 3), rest = new Uint8Array(old.length * 5);
    old.forEach((i, k) => {
      for (let c = 0; c < 3; c++) { place[k * 3 + c] = Math.round(position[i * 3 + c] / STEP); rest[k * 5 + c] = Math.round(normal[i * 3 + c] * 127) + 128; }
      rest[k * 5 + 3] = role[i];
      rest[k * 5 + 4] = open[i];
    });
    entries.push([name, old.length, triangle.length / 3]);
    blobs.push(Buffer.from(place.buffer), Buffer.from(triangle.buffer), Buffer.from(rest.buffer));
    console.log(name, `${triangles} -> ${triangle.length / 3} triangles, ${old.length} points`);
  }
}
let header = JSON.stringify({ step: STEP, roles, parts: entries });
while ((Buffer.byteLength(header) + 4) % 2) header += ' ';
const size = Buffer.alloc(4);
size.writeUInt32LE(Buffer.byteLength(header));
// The sixteen-bit numbers of every part come before its bytes, and those are filled up to an even number
writeFileSync('data/cabin.bin', Buffer.concat([size, Buffer.from(header), ...blobs.flatMap((blob) => (blob.length % 2 ? [blob, Buffer.alloc(1)] : [blob]))]));

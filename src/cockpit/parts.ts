import type { Part } from './CabinBuilder';

/** Parts for the inside of the cars that were modelled in Blender, packed by `tools/cabin.mjs`: each in full, and with few triangles. */
interface Head {
  step: number;
  roles: string[];
  parts: [name: string, points: number, triangles: number][];
}

/** What the points of a part are made of. */
export let roles: readonly string[] = [];
let parts: Map<string, Part[]> | null = null;

function unpack(): Map<string, Part[]> {
  const found = new Map<string, Part[]>(), scope = globalThis as { HIGHWAY_CABIN?: string };
  if (!scope.HIGHWAY_CABIN) return found;
  const bytes = Uint8Array.from(atob(scope.HIGHWAY_CABIN), (c) => c.charCodeAt(0));
  delete scope.HIGHWAY_CABIN;
  let at = 4 + new DataView(bytes.buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at))) as Head;
  roles = head.roles;
  for (const [name, count, triangles] of head.parts) {
    const place = new Int16Array(bytes.buffer, at, count * 3), index = new Uint16Array(bytes.buffer, at += place.byteLength, triangles * 3), rest = new Uint8Array(bytes.buffer, at += index.byteLength, count * 5);
    at += rest.length + (rest.length % 2);
    const part: Part = { points: Float32Array.from(place, (v) => v * head.step), normals: new Float32Array(count * 3), roles: new Uint8Array(count), open: new Float32Array(count), index };
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) part.normals[i * 3 + c] = (rest[i * 5 + c] - 128) / 127;
      part.roles[i] = rest[i * 5 + 3];
      part.open[i] = rest[i * 5 + 4] / 255;
    }
    const list = found.get(name);
    if (list) list.push(part);
    else found.set(name, [part]);
  }
  return found;
}

/** A part by its name, or null if the page came without it. */
export function partOf(name: string, fine: boolean): Part | null {
  parts ??= unpack();
  return parts.get(name)?.[fine ? 0 : 1] ?? null;
}

import { Color } from 'three';
import type { Builder } from '../render/Builder';
import type { ArchetypeId } from '../data/archetypes';
import { PART } from './bodyGeometry';

/** Bodies made in Blender: see tools/blender. Each is one half of a car, twice: for fast computers and for slow ones. */
const MODELS: Partial<Record<ArchetypeId, string>> = { super_saloon: 'm5f10', stern_coupe: 'c63coupe', sport_saloon: 'g20' };

export interface PlateSpot { y: number; z: number; tilt: number }
interface Info {
  /** Colour, roughness, metal and kind of every material. */
  materials: [number, number, number, number][];
  plates?: { front?: PlateSpot; rear?: PlateSpot };
}

const files = new Map<string, Uint8Array>();

/** Reads the models from the script they travel in. */
function unpack() {
  const scope = globalThis as { HIGHWAY_CARS?: Record<string, string> };
  for (const [name, text] of Object.entries(scope.HIGHWAY_CARS ?? {})) {
    const raw = atob(text), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    files.set(name, bytes);
  }
  delete scope.HIGHWAY_CARS;
}

function open(id: ArchetypeId) {
  const name = MODELS[id];
  if (!name) return null;
  unpack();
  const bytes = files.get(name);
  if (!bytes) return null;
  const start = 4 + new DataView(bytes.buffer).getUint32(0, true);
  return { bytes, start, info: JSON.parse(new TextDecoder().decode(bytes.subarray(4, start))) as Info };
}

/** Whether a car has a body of its own, and what is known about it. */
export const modelInfo = (id: ArchetypeId) => open(id)?.info ?? null;

const color = new Color();

/**
 * Adds a modelled body, both halves.
 * @param level 0 for the full model, 1 for the light one
 * @param z0 where its front bumper is
 * @param mirrors what the caps of the mirrors are made of
 */
export function addModel(b: Builder, id: ArchetypeId, level: number, z0: number, mirrors = 'stock') {
  const file = open(id)!;
  const { bytes, info } = file;
  let at = file.start;
  const whole = () => {
    let n = 0, shift = 0, x: number;
    do { x = bytes[at++]; n |= (x & 127) << shift; shift += 7; } while (x > 127);
    return n;
  };
  const signed = () => { const n = whole(); return n & 1 ? -(n + 1) / 2 : n / 2; };
  const looks = info.materials.map(([hex, rough, metal, kind]) => {
    color.setHex(hex);
    let k = kind;
    if (kind === 25) {
      k = mirrors === 'stock' ? PART.modelled : PART.plain;
      if (mirrors !== 'stock') { color.setHex(mirrors === 'carbon' ? 0x141517 : 0x050505); return { r: color.r, g: color.g, b: color.b, rough: mirrors === 'carbon' ? 0.28 : 0.1, metal: 0, k }; }
    }
    return { r: color.r, g: color.g, b: color.b, rough, metal, k };
  });
  for (let l = 0; l <= level; l++) {
    const points = whole(), triangles = whole(), wanted = l === level, base = b.vertexCount;
    const last = [0, 0, 0, 0, 0, 0];
    for (const side of [1, -1]) {
      const from = at;
      last.fill(0);
      for (let i = 0; i < points; i++) {
        const { r, g, b: blue, rough, metal, k } = looks[whole()];
        for (let c = 0; c < 6; c++) last[c] += signed();
        if (!wanted) continue;
        const u = last[3] / 127, v = last[4] / 127, w = 1 - Math.abs(u) - Math.abs(v);
        const x = w < 0 ? (1 - Math.abs(v)) * (u < 0 ? -1 : 1) : u, y = w < 0 ? (1 - Math.abs(u)) * (v < 0 ? -1 : 1) : v, s = Math.hypot(x, y, w) || 1;
        const open_ = Math.min(1, last[5] / 63);
        b.positions.push((side * last[0]) / 5000, last[1] / 5000, z0 + last[2] / 5000);
        b.normals.push((side * x) / s, y / s, w / s);
        // Paint takes its colour from the car, and only keeps how much light reaches it
        if (k >= PART.modelled) b.colors.push(open_, open_, open_);
        else { const dim = 0.35 + 0.65 * open_; b.colors.push(r * dim, g * dim, blue * dim); }
        b.surfaces.push(rough, metal, 0, k === PART.left && side > 0 ? PART.right : k);
      }
      if (side > 0) at = from;
    }
    let next = 0;
    const index = new Uint32Array(triangles * 3);
    for (let i = 0; i < index.length; i++) { index[i] = next - whole(); if (index[i] === next) next++; }
    if (!wanted) continue;
    for (let i = 0; i < index.length; i += 3) {
      b.index.push(base + index[i], base + index[i + 1], base + index[i + 2]);
      b.index.push(base + points + index[i], base + points + index[i + 2], base + points + index[i + 1]);
    }
  }
  return info;
}

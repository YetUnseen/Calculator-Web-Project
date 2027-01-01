import { Color } from 'three';
import type { Builder } from '../render/Builder';
import type { ArchetypeId } from '../data/archetypes';
import { PART } from './bodyGeometry';
import type { Looks } from './bodyParts';

/**
 * Bodies made in Blender: see tools/blender. Each file is one half of a car, three times: in full, light, and for far away.
 * A car whose file is not there is drawn from its blueprint instead.
 */
const MODELS: Partial<Record<ArchetypeId, string>> = {
  super_saloon: 'm5f10', stern_coupe: 'c63coupe', sport_saloon: 'g20',
  corolla: 'corolla', player_gt: 'm3f80', rally_hatch: 'focusrs', wagon: 'v70r', coupe: 'm3e46',
  jdm_coupe: 'r34', drift_coupe: 's15', sport_pickup: 'raptor', sport_suv: 'trackhawk', muscle: 'gt500', police: 'charger',
  gt_v8: 'amggt', supercar: 'huracan', gt3: 'gt3rs', hypercar: 'agerars', prototype: 'valkyrie', ev_hyper: 'plaid',
  big_rig: 'truck379',
  sahin: 'sahin',
  sedan: 'egea', taxi: 'egeataxi'
};
/** Which version of a model to draw. */
export const MODEL = { full: 0, light: 1, far: 2 } as const;
export type ModelLevel = (typeof MODEL)[keyof typeof MODEL];

export interface PlateSpot { y: number; z: number; tilt: number }
/** Parts that are not always there, by what the kind of their material says above its first five bits. */
const ONLY = { wing: 1, right: 2, left: 3 } as const;
export interface Info {
  /** Colour, roughness, metal and kind of every material, and how bright a lamp is beside others if it is not as they are. */
  materials: [number, number, number, number, number?][];
  plates?: { front?: PlateSpot; rear?: PlateSpot };
  /** How many bytes each version takes. */
  parts: [number, number, number];
  /** In how many steps the way a surface faces is written. */
  facing?: number;
}

interface Scripts { HIGHWAY_CARS?: Record<string, string>; HIGHWAY_CARS_FULL?: Record<string, string> }
interface File { info: Info; light: Uint8Array; full: Uint8Array | null }

const files = new Map<string, File>();
const loading = new Map<string, Promise<boolean>>();
/** Where this script came from: the full models lie beside it. */
const HERE = typeof document === 'undefined' ? '' : (document.currentScript as HTMLScriptElement | null)?.src ?? '';

function decode(text: string) {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Reads the models from the scripts they travel in. */
function open(id: ArchetypeId): File | null {
  const scope = globalThis as Scripts;
  for (const [name, text] of Object.entries(scope.HIGHWAY_CARS ?? {})) {
    const bytes = decode(text), start = 4 + new DataView(bytes.buffer).getUint32(0, true), light = bytes.subarray(start);
    const info = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start))) as Info;
    // What only drives among the traffic has nothing finer than its light version
    files.set(name, { info, light, full: info.parts[0] ? null : light });
  }
  delete scope.HIGHWAY_CARS;
  return files.get(MODELS[id] ?? '') ?? null;
}

/** Whether there is nothing more to fetch before a car can be drawn in full. */
export const hasFullModel = (id: ArchetypeId) => {
  const file = open(id);
  return !file || file.full !== null;
};

/** Fetches the full model of a car. Gives false if that failed: the light one does for now, and it may be tried again. */
export function loadFullModel(id: ArchetypeId): Promise<boolean> {
  const file = open(id), name = MODELS[id]!;
  if (!file || file.full) return Promise.resolve(true);
  let wait = loading.get(name);
  if (!wait) {
    wait = new Promise((resolve) => {
      const script = document.createElement('script');
      const done = () => {
        const full = (globalThis as Scripts).HIGHWAY_CARS_FULL;
        if (full?.[name]) file.full = decode(full[name]);
        delete full?.[name];
        script.remove();
        loading.delete(name);
        resolve(file.full !== null);
      };
      script.addEventListener('load', done);
      script.addEventListener('error', done);
      script.src = new URL(`cars/${name}.js`, HERE).href;
      document.head.append(script);
    });
    loading.set(name, wait);
  }
  return wait;
}

/** Whether a car has a body of its own, and what is known about it. */
export const modelInfo = (id: ArchetypeId) => open(id)?.info ?? null;

const color = new Color();

/**
 * Adds a modelled body, both halves.
 * @param level the full model is only drawn once it was fetched, see `loadFullModel()`; until then the light one is
 * @param z0 where its front bumper is
 * @param looks what was chosen in the garage: what the caps of the mirrors are made of, and whether the car keeps its own wing
 */
export function addModel(b: Builder, id: ArchetypeId, level: ModelLevel, z0: number, { mirrors = 'stock', spoiler = 'stock' }: Looks = {}) {
  const { info, light, full } = open(id)!;
  const bytes = level === MODEL.full && full ? full : light;
  let at = level === MODEL.far ? info.parts[1] : 0;
  const whole = () => {
    let n = 0, shift = 0, x: number;
    do { x = bytes[at++]; n |= (x & 127) << shift; shift += 7; } while (x > 127);
    return n;
  };
  const signed = () => { const n = whole(); return n & 1 ? -(n + 1) / 2 : n / 2; };
  const looks = info.materials.map(([hex, rough, metal, kind, glow = 0]) => {
    color.setHex(hex);
    let k = kind & 31;
    const only = kind >> 5;
    if (k === 25) {
      k = mirrors === 'stock' ? PART.modelled : PART.plain;
      if (mirrors !== 'stock') { color.setHex(mirrors === 'carbon' ? 0x141517 : 0x050505); return { r: color.r, g: color.g, b: color.b, rough: mirrors === 'carbon' ? 0.28 : 0.1, metal: 0, glow, k, only }; }
    }
    return { r: color.r, g: color.g, b: color.b, rough, metal, glow, k, only };
  });
  const points = whole(), triangles = whole(), base = b.vertexCount, facing = info.facing ?? 127;
  const last = [0, 0, 0, 0, 0, 0], only = new Uint8Array(points);
  for (const side of [1, -1]) {
    const from = at;
    last.fill(0);
    for (let i = 0; i < points; i++) {
      const { r, g, b: blue, rough, metal, glow, k, only: when } = looks[whole()];
      only[i] = when;
      for (let c = 0; c < 6; c++) last[c] += signed();
      const u = last[3] / facing, v = last[4] / facing, w = 1 - Math.abs(u) - Math.abs(v);
      const x = w < 0 ? (1 - Math.abs(v)) * (u < 0 ? -1 : 1) : u, y = w < 0 ? (1 - Math.abs(u)) * (v < 0 ? -1 : 1) : v, s = Math.hypot(x, y, w) || 1;
      const open_ = Math.min(1, last[5] / 63);
      b.positions.push((side * last[0]) / 5000, last[1] / 5000, z0 + last[2] / 5000);
      b.normals.push((side * x) / s, y / s, w / s);
      // Paint takes its colour from the car, and only keeps how much light reaches it
      if (k >= PART.modelled) b.colors.push(open_, open_, open_);
      else { const dim = 0.35 + 0.65 * open_; b.colors.push(r * dim, g * dim, blue * dim); }
      b.surfaces.push(rough, metal, glow, k === PART.left && side > 0 ? PART.right : k);
    }
    if (side > 0) at = from;
  }
  let next = 0;
  const index = new Uint32Array(triangles * 3);
  for (let i = 0; i < index.length; i++) { index[i] = next - whole(); if (index[i] === next) next++; }
  for (let i = 0; i < index.length; i += 3) {
    const when = only[index[i]];
    if (when === ONLY.wing && spoiler !== 'stock') continue;
    if (when !== ONLY.left) b.index.push(base + index[i], base + index[i + 1], base + index[i + 2]);
    if (when !== ONLY.right) b.index.push(base + points + index[i], base + points + index[i + 2], base + points + index[i + 1]);
  }
  return info;
}

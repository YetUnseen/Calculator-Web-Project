import { wide } from '../core/lanes';
import { clamp, lerp, smoothstep } from '../core/math';
import { SEA_Y, type D100Map } from '../sim/d100';
import type { Frame } from './RoadPath';
import type { Row, Strand } from './RoadNetwork';
import { fbm, noise, ridges } from './noise';

const BIOME_LENGTH = 3200;
const BIOME_BLEND = 420;
const SAMPLE_STEP = 12;
/** How far ahead of the car the land knows about the road. */
export const LAND_AHEAD = 4200;
export const SEA_LEVEL = SEA_Y;

export type BiomeName = 'valley' | 'coast' | 'mesa' | 'alpine';
export const BIOMES: readonly BiomeName[] = ['valley', 'coast', 'mesa', 'alpine'];

/** What the ground is like somewhere. */
export interface Ground {
  height: number;
  /** Metres to the nearest pavement that lies on the land. */
  offRoad: number;
  /** Metres to the side of the nearest bridge that carries a road, from underneath or beside it. */
  offBridge?: number;
  /** Shares of each biome, adding up to 1. */
  biome: [number, number, number, number];
  urban: number;
  /** Signed distance right of the nearest road. */
  d: number;
  s: number;
  /** In a tunnel: the land is kept below the road (1), or lies over it (2). */
  bore?: 0 | 1 | 2;
}

interface Sample {
  strand: Strand;
  s: number;
  x: number;
  y: number;
  z: number;
  cos: number;
  sin: number;
  bank: number;
  slope: number;
  left: number;
  right: number;
  /** 0 to 1: how much of a hill lies over the road. */
  hill: number;
  bored: boolean;
  urban: number;
  cut: number;
  bridge: boolean;
  /** Under a bridge: 0 at its ends to 1 where the land is left alone. */
  free: number;
  /** Metres to the nearer mouth of the tunnel. */
  deep: number;
}

/** How far into a biome a distance is: which two biomes meet there and how they mix. */
export function biomeAt(s: number, out: [number, number, number, number], real = false) {
  if (real) {
    for (let i = 0; i < 4; i++) out[i] = MARMARA[i];
    return out;
  }
  const at = Math.max(0, s + 700) / BIOME_LENGTH;
  const index = Math.floor(at);
  const into = (at - index) * BIOME_LENGTH;
  const next = smoothstep(BIOME_LENGTH - BIOME_BLEND, BIOME_LENGTH, into);
  out[0] = out[1] = out[2] = out[3] = 0;
  out[index % 4] += 1 - next;
  out[(index + 1) % 4] += next;
  return out;
}

/** The shores of the Sea of Marmara: green valleys and dry coast. */
const MARMARA: Ground['biome'] = [0.6, 0.4, 0, 0];

const frame = {} as Frame;
const row = {} as Row;

/** The shape of the land: hills and mountains, laid flat around every road. */
export class Land {
  private readonly samples = new Map<Strand, Sample[]>();
  /** The real land, when a real road is followed. */
  map: D100Map | null = null;
  /** Stretches of road added since the last look, for whoever has drawn the land there already. */
  changes: { x: number; z: number }[] = [];

  update(strands: Strand[], current: Strand, playerS: number) {
    for (const strand of this.samples.keys()) {
      if (!strands.includes(strand)) this.samples.delete(strand);
    }
    for (const strand of strands) {
      let list = this.samples.get(strand);
      if (!list) this.samples.set(strand, list = []);
      const first = Math.ceil(Math.max(strand.from, playerS - 1500) / SAMPLE_STEP) * SAMPLE_STEP;
      const end = strand === current ? playerS + LAND_AHEAD : strand.to + 60;
      let s = list.length ? list[list.length - 1].s + SAMPLE_STEP : first;
      const isNew = list.length === 0;
      for (let count = 0; s < end; s += SAMPLE_STEP, count++) {
        const sample = this.measure(strand, s);
        list.push(sample);
        if (count % 6 === 0) this.changes.push({ x: sample.x, z: sample.z });
      }
      if (isNew && this.changes.length > 400) this.changes.length = 400;
      if (list.length > 40 && list[20].s < playerS - 1800) list.splice(0, 20);
    }
  }

  reset() {
    this.samples.clear();
    this.changes = [];
  }

  private measure(strand: Strand, s: number): Sample {
    strand.path.frame(s, frame);
    strand.row(s, row);
    let hill = 0;
    let bored = false;
    let deep = 0;
    for (const tunnel of strand.route.getNearbyHighwayTunnel(s, 120, 120)) {
      if (tunnel.urban) continue;
      hill = Math.max(hill, smoothstep(tunnel.startS - 70, tunnel.startS + 6, s) * (1 - smoothstep(tunnel.endS - 6, tunnel.endS + 70, s)));
      if (s >= tunnel.startS && s <= tunnel.endS) {
        bored = true;
        deep = Math.min(s - tunnel.startS, tunnel.endS - s);
      }
    }
    const span = row.bridge && strand.route.map?.bridgeAt(s);
    const free = span ? clamp(Math.min(s - span[0], span[1] - s) / 34, 0, 1) : 0;
    return {
      strand, s, x: frame.x, y: frame.y, z: frame.z, cos: Math.cos(frame.heading), sin: Math.sin(frame.heading),
      bank: Math.tan(frame.bank), slope: frame.slope,
      left: wide(row.opposing ? -26 : row.left), right: wide(row.right), hill, bored, urban: row.urban, cut: 0, bridge: row.bridge, free, deep
    };
  }

  /** The stretches of road that matter to a patch of land. */
  near(x: number, z: number, radius: number): Sample[] {
    const out: Sample[] = [];
    let closest: Sample | null = null;
    let closestDist = Infinity;
    for (const list of this.samples.values()) {
      for (const sample of list) {
        const dist = Math.hypot(sample.x - x, sample.z - z) - radius;
        if (dist < 700) out.push(sample);
        if (dist < closestDist) {
          closestDist = dist;
          closest = sample;
        }
      }
    }
    if (out.length === 0 && closest) out.push(closest);
    return out;
  }

  /** The ground at a point. `margin` widens the flat strip, for coarse patches whose corners lie far apart. */
  ground(x: number, z: number, samples: Sample[], margin: number, out: Ground): Ground {
    out.bore = 0;
    out.offBridge = Infinity;
    // The nearest stretch of each road, and the nearest of all
    let best: Sample | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const dist = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
    const { map } = this;
    if (!best) {
      out.height = map ? map.ground(x, z) : 0;
      out.offRoad = 9999;
      return out;
    }
    const dx = x - best.x;
    const dz = z - best.z;
    const d = dx * best.cos + dz * best.sin;
    const { biome } = out;
    if (map) MARMARA.forEach((share, i) => { biome[i] = share; });
    else biomeAt(best.s, biome);
    out.d = d;
    out.s = best.s;
    out.urban = map ? map.built(x, z) : best.urban;

    // Roads close enough to shape the ground here
    let off = 1e9;
    let level = 0;
    let weights = 0;
    let ceiling = Infinity;
    let hill = 0;
    let bored = false;
    let free = 0;
    let deep = 0;
    const reach = 130 * 130;
    if (bestDist < 300 * 300) {
      let last: Strand | null = null;
      let lastDist = Infinity;
      let nearest: Sample | null = null;
      const consider = (p: Sample) => {
        const ex = x - p.x;
        const ez = z - p.z;
        const along = clamp(ex * p.sin - ez * p.cos, -SAMPLE_STEP, SAMPLE_STEP);
        const across = ex * p.cos + ez * p.sin;
        const beyond = across > p.right ? across - p.right : across < p.left ? p.left - across : 0;
        const past = Math.max(0, Math.abs(ex * p.sin - ez * p.cos) - SAMPLE_STEP);
        const gap = Math.hypot(beyond, past);
        const roadY = p.y + p.slope * along - p.bank * clamp(across, p.left, p.right);
        if (p.bridge) {
          // The land under a bridge stays as it is, but never reaches the deck
          ceiling = Math.min(ceiling, roadY - 4.4 * p.free - 0.9 + Math.max(0, gap - 3 - margin) * 0.75);
          free = Math.max(free, p.free);
          out.offBridge = Math.min(out.offBridge!, gap);
          if (p.free === 1) return;
        }
        off = Math.min(off, gap);
        const w = 1 / (1 + gap * gap * 0.02);
        level += roadY * w;
        weights += w;
        if (gap < 8 + margin) ceiling = Math.min(ceiling, roadY - 0.55 - (gap < 1 + margin ? 0.6 + margin * 0.06 : 0) + (p.urban > 0.5 ? 0.5 : 0));
        if (p.hill > 0) hill = Math.max(hill, p.hill);
        if (p.bored) {
          bored = true;
          deep = p.deep;
        }
      };
      for (let i = 0; i < samples.length; i++) {
        const p = samples[i];
        const dist = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (p.strand !== last) {
          if (nearest && lastDist < 300 * 300) consider(nearest);
          last = p.strand;
          lastDist = Infinity;
          nearest = null;
        }
        if (dist < lastDist) {
          lastDist = dist;
          nearest = p;
        }
      }
      if (nearest && lastDist < 300 * 300) consider(nearest);
    }
    if (off > 1e8) {
      off = Math.max(best.bridge ? 60 : 0, Math.sqrt(bestDist) - 26);
      level = best.y;
      weights = 1;
    }
    // Another road may run under the bridge or beside it
    out.offRoad = off;
    const base = level / weights;
    if (map) {
      const real = map.ground(x, z);
      const wide = Math.min(1, Math.abs(real - base) / 14) * 70;
      // Earth slopes down from the ends of a bridge to the land it crosses
      let height = lerp(base - 1.1, real, Math.max(free, smoothstep(4, 34 + wide, off)));
      if (hill > 0) {
        // A mountain stands over a tunnel. At its mouth the land is level with the wall there, and rises from that to what it really is
        const mouth = 8 + margin * 2.1, cover = base + 12.5, side = smoothstep(130, 40, off);
        const over = Math.max(cover, Math.min(real, cover + Math.max(0, deep - mouth * 1.4) * 0.9 + off * 0.8));
        height = Math.max(height, lerp(base, bored ? over : Math.min(cover, base + Math.max(0, off - 2.5) * 1.15), hill * side));
      }
      if (ceiling < Infinity && height > ceiling && !(bored && off > 3 + margin)) {
        if (!bored) height = ceiling;
        else if (deep > 8 + margin * 2.1) out.bore = 2;
        else {
          height = ceiling;
          out.bore = 1;
        }
      }
      out.height = height + fbm(x * 0.03, z * 0.03, 3, 3) * 0.9 * smoothstep(12, 60, off) * (1 - out.urban) * (real > SEA_LEVEL + 2 ? 1 : 0);
      return out;
    }

    // Hills start gently beside the road and grow with distance; towns stand on level ground
    const town = 1 - out.urban * 0.92 * (1 - smoothstep(160, 420, off));
    let height = this.natural(x, z, off, d, biome) * town;
    if (bestDist < reach * 6) height = lerp(-1.1, height, smoothstep(5, 60, off));
    height += base * (1 - smoothstep(200, 900, off));
    if (hill > 0) {
      const cover = 12.5 + noise(x * 0.03, z * 0.03, 5) * 2;
      const side = smoothstep(130, 40, off);
      const rise = bored ? cover : Math.min(cover, Math.max(0, off - 2.5) * 1.15);
      height = Math.max(height, base + rise * hill * side);
    }
    if (ceiling < Infinity && height > ceiling && !(bored && off > 3 + margin)) height = ceiling;
    out.height = height;
    return out;
  }

  /** Whether something that stands on the land at a height of `y` would be on a road, on any of them, or closer to one than `margin`. */
  paved(x: number, y: number, z: number, margin: number) {
    for (const list of this.samples.values()) {
      for (const p of list) {
        const ex = x - p.x, ez = z - p.z;
        if (Math.abs(ex) > 50 || Math.abs(ez) > 50 || Math.abs(ex * p.sin - ez * p.cos) > SAMPLE_STEP * 0.6) continue;
        const across = ex * p.cos + ez * p.sin;
        // Over a tunnel there is land again
        if (across > p.left - margin && across < p.right + margin && y < p.y - p.bank * across + 6) return true;
      }
    }
    return false;
  }

  /** The same for a box on the land, `wide` metres one way and `deep` the other, turned like the boxes of a house. */
  boxPaved(x: number, y: number, z: number, turn: number, wide: number, deep: number, margin: number) {
    const c = Math.cos(turn), s = Math.sin(turn), across = Math.ceil(wide / 5), along = Math.ceil(deep / 5);
    for (let i = 0; i <= across; i++) {
      for (let k = 0; k <= along; k++) {
        // Only the edges: a road that runs through crosses them
        if (i % across && k % along) continue;
        const a = (i / across - 0.5) * wide, b = (k / along - 0.5) * deep;
        if (this.paved(x + a * c + b * s, y, z - a * s + b * c, margin)) return true;
      }
    }
    return false;
  }

  /** The land as it would lie without roads, `off` metres from one. */
  private natural(x: number, z: number, off: number, d: number, [valley, coast, mesa, alpine]: Ground['biome']) {
    const near = smoothstep(14, 240, off);
    const mid = smoothstep(120, 900, off);
    const far = smoothstep(700, 2900, off);
    let h = fbm(x * 0.021, z * 0.021, 3, 3) * 2.6 * near;
    const roll = fbm(x * 0.0042, z * 0.0042, 5, 11);
    if (valley > 0) {
      h += valley * (near * (roll * 15 + 4) + mid * (roll + 0.35) * 62
        + far * ridges(x * 0.00042, z * 0.00042, 6, 31) * 560);
    }
    if (coast > 0) {
      const sea = smoothstep(-40, -190, d + fbm(x * 0.008, z * 0.008, 3, 41) * 55);
      const land = near * (roll * 18 + 6) + mid * (roll + 0.45) * 90 + far * ridges(x * 0.0005, z * 0.0005, 5, 47) * 330;
      h += coast * lerp(land, -30 - smoothstep(0, 700, off) * 30, sea);
    }
    if (mesa > 0) {
      const field = fbm(x * 0.0019, z * 0.0019, 5, 61) + 0.12;
      const steps = field * 5;
      const step = Math.floor(steps);
      const terrace = (step + smoothstep(0.62, 0.92, steps - step)) / 5;
      h += mesa * (near * (roll * 5 + 1) + mid * Math.max(0, terrace) * 260 + far * Math.max(0, terrace) * 260);
    }
    if (alpine > 0) {
      const peaks = ridges(x * 0.00072, z * 0.00072, 7, 83);
      h += alpine * (near * (roll * 22 + 8) + mid * (roll * 60 + peaks * 150) + far * peaks * 780);
    }
    return h;
  }
}

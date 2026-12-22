import { lerp, smoothstep } from '../core/math.js';

// Biomes blend into each other about every 3.2 km
const BIOME_COLORS = [
  { grass: [0.27, 0.37, 0.21], hill: [0.32, 0.39, 0.25], coastal: 0.4 }, // Valley Foothills
  { grass: [0.34, 0.39, 0.25], hill: [0.40, 0.42, 0.30], coastal: 1.0 }, // Coastal Bluffs
  { grass: [0.47, 0.38, 0.26], hill: [0.54, 0.39, 0.28], coastal: 0.0 }, // High Mesa
  { grass: [0.24, 0.35, 0.23], hill: [0.29, 0.37, 0.26], coastal: 0.2 }  // Green Outskirts
];

/** Pass `out` to reuse one record instead of creating a new one. */
export function getBiomeInfo(s, distOut, out = {}) {
  const segLen = 3200;
  const u = Math.max(0, s) / segLen;
  const idx0 = Math.floor(u) % BIOME_COLORS.length;
  const idx1 = (idx0 + 1) % BIOME_COLORS.length;
  const frac = u - Math.floor(u);
  const blend = smoothstep(0.7, 1.0, frac);
  const b0 = BIOME_COLORS[idx0];
  const b1 = BIOME_COLORS[idx1];
  const hFactor = Math.min(1, distOut / 110);
  out.r = lerp(lerp(b0.grass[0], b1.grass[0], blend), lerp(b0.hill[0], b1.hill[0], blend), hFactor);
  out.g = lerp(lerp(b0.grass[1], b1.grass[1], blend), lerp(b0.hill[1], b1.hill[1], blend), hFactor);
  out.b = lerp(lerp(b0.grass[2], b1.grass[2], blend), lerp(b0.hill[2], b1.hill[2], blend), hFactor);
  out.coastal = lerp(b0.coastal, b1.coastal, blend);
  return out;
}

export function terrainHeightOffset(s, d, zone) {
  if (zone && zone !== 'highway') {
    const absD = Math.abs(d);
    if (absD < 17) return -0.35;
    const fade = Math.min(1, (absD - 17) / 36);
    const gentle = Math.sin(s * 0.009 + d * 0.025) * 1.4;
    return -0.35 + fade * Math.max(0, gentle * 0.4);
  }
  const absD = d >= 0 ? d - 11.0 : -d - 26.0;
  if (absD <= 1.5) return -0.22;
  const fade = Math.min(1, (absD - 1.5) / 28);
  const wave =
    Math.sin(s * 0.011 + d * 0.032) * 3.8 +
    Math.cos(s * 0.023 - d * 0.021) * 2.1 +
    Math.sin(s * 0.0055 + 1.4) * 4.2;
  return -0.22 + fade * (0.45 + Math.max(-0.5, wave) * (0.4 + 0.6 * fade));
}

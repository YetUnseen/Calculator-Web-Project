/** How each weather looks. In the same order as `WEATHER_PRESETS`. Colours are linear light. */
export type RGB = readonly [number, number, number];

export interface Look {
  /** Where the sun (or moon) stands: degrees above the horizon, degrees clockwise from the first road's direction. */
  sunHeight: number;
  sunTurn: number;
  sunColor: RGB;
  sunPower: number;
  /** Size of the visible disc, and how brightly the air glows around it. */
  sunDisc: number;
  halo: RGB;

  zenith: RGB;
  horizon: RGB;
  /** Tint of the horizon below the sun. */
  glow: RGB;
  glowAmount: number;
  /** How quickly the horizon gives way to the zenith. */
  skyFall: number;
  /** Colour of the ground as light bounced off it. */
  ground: RGB;
  ambient: number;

  /** Metres at which the air hides about two thirds of what is behind it. */
  sight: number;
  mist: number;
  /** How well the air shows light passing through it: from the sun, from headlights, from street lamps. */
  haze: [number, number, number];

  cloudCover: number;
  cloudDensity: number;
  cloudLight: RGB;
  cloudShade: RGB;
  stars: number;

  exposure: number;
  saturation: number;
  contrast: number;
  bloom: number;
}

export const LOOKS: readonly Look[] = [
  {
    // Afternoon
    sunHeight: 38, sunTurn: -52, sunColor: [1, 0.88, 0.7], sunPower: 11, sunDisc: 1, halo: [0.5, 0.42, 0.3],
    zenith: [0.07, 0.2, 0.6], horizon: [0.56, 0.78, 1.02], glow: [0.95, 0.88, 0.74], glowAmount: 0.35, skyFall: 3.4,
    ground: [0.36, 0.34, 0.25], ambient: 1.5,
    sight: 5200, mist: 0.25, haze: [0.07, 0.05, 0],
    cloudCover: 0.27, cloudDensity: 1.35, cloudLight: [3, 2.8, 2.55], cloudShade: [0.72, 0.86, 1.1], stars: 0,
    exposure: 0.62, saturation: 1.1, contrast: 1.06, bloom: 0.35
  },
  {
    // Sunset
    sunHeight: 7.5, sunTurn: 16, sunColor: [1, 0.46, 0.17], sunPower: 10, sunDisc: 1, halo: [1.5, 0.62, 0.2],
    zenith: [0.07, 0.115, 0.29], horizon: [0.72, 0.4, 0.3], glow: [1.75, 0.66, 0.18], glowAmount: 0.85, skyFall: 3.0,
    ground: [0.24, 0.17, 0.13], ambient: 1.7,
    sight: 3400, mist: 0.6, haze: [0.26, 0.12, 0],
    cloudCover: 0.42, cloudDensity: 1.0, cloudLight: [2.1, 0.86, 0.38], cloudShade: [0.26, 0.2, 0.3], stars: 0.03,
    exposure: 0.85, saturation: 1.12, contrast: 1.08, bloom: 0.55
  },
  {
    // Night
    sunHeight: 34, sunTurn: 34, sunColor: [0.55, 0.7, 1], sunPower: 0.55, sunDisc: 0.7, halo: [0.03, 0.045, 0.08],
    zenith: [0.006, 0.012, 0.034], horizon: [0.034, 0.05, 0.092], glow: [0.04, 0.034, 0.04], glowAmount: 0.4, skyFall: 3.6,
    ground: [0.03, 0.028, 0.03], ambient: 2.3,
    sight: 3600, mist: 0.35, haze: [0.5, 0.5, 0.35],
    cloudCover: 0.24, cloudDensity: 0.8, cloudLight: [0.12, 0.15, 0.22], cloudShade: [0.018, 0.026, 0.05], stars: 1,
    exposure: 1.55, saturation: 1.05, contrast: 1.05, bloom: 0.85
  },
  {
    // Rain
    sunHeight: 52, sunTurn: -30, sunColor: [0.82, 0.9, 1], sunPower: 0.75, sunDisc: 0, halo: [0.03, 0.035, 0.04],
    zenith: [0.15, 0.19, 0.24], horizon: [0.4, 0.46, 0.52], glow: [0.46, 0.5, 0.54], glowAmount: 0.2, skyFall: 2.2,
    ground: [0.14, 0.145, 0.14], ambient: 1.5,
    sight: 1050, mist: 1.3, haze: [0.4, 0.35, 0],
    cloudCover: 0.92, cloudDensity: 1.5, cloudLight: [0.5, 0.56, 0.62], cloudShade: [0.17, 0.21, 0.26], stars: 0,
    exposure: 1.3, saturation: 0.98, contrast: 1.08, bloom: 0.5
  },
  {
    // Night rain
    sunHeight: 50, sunTurn: 30, sunColor: [0.5, 0.65, 1], sunPower: 0.35, sunDisc: 0, halo: [0, 0, 0],
    zenith: [0.014, 0.02, 0.036], horizon: [0.058, 0.068, 0.092], glow: [0.032, 0.027, 0.027], glowAmount: 0.4, skyFall: 2.4,
    ground: [0.03, 0.03, 0.036], ambient: 3,
    sight: 900, mist: 1.4, haze: [0, 0.9, 0.7],
    cloudCover: 0.94, cloudDensity: 1.4, cloudLight: [0.045, 0.052, 0.072], cloudShade: [0.016, 0.02, 0.032], stars: 0,
    exposure: 1.6, saturation: 1.05, contrast: 1.06, bloom: 1.0
  },
  {
    // Snow
    sunHeight: 26, sunTurn: -44, sunColor: [1, 0.95, 0.9], sunPower: 1.3, sunDisc: 0, halo: [0.12, 0.12, 0.12],
    zenith: [0.4, 0.47, 0.56], horizon: [0.7, 0.76, 0.82], glow: [0.86, 0.84, 0.8], glowAmount: 0.4, skyFall: 2.2,
    ground: [0.55, 0.58, 0.62], ambient: 0.95,
    sight: 720, mist: 1.1, haze: [0.5, 0.3, 0],
    cloudCover: 0.88, cloudDensity: 1.2, cloudLight: [0.92, 0.94, 0.98], cloudShade: [0.5, 0.56, 0.64], stars: 0,
    exposure: 0.95, saturation: 1.0, contrast: 1.07, bloom: 0.4
  }
];

/** The direction towards the sun or moon. Straight ahead of a road with heading 0 is -z. */
export function sunDirection({ sunHeight, sunTurn }: Look): [number, number, number] {
  const up = (sunHeight * Math.PI) / 180;
  const turn = (sunTurn * Math.PI) / 180;
  return [Math.sin(turn) * Math.cos(up), Math.sin(up), -Math.cos(turn) * Math.cos(up)];
}

const NUMBERS = ['sunTurn', 'glowAmount', 'skyFall', 'ambient', 'cloudCover', 'cloudDensity', 'stars', 'exposure', 'saturation', 'contrast', 'bloom', 'mist'] as const;
const TRIPLES = ['zenith', 'horizon', 'glow', 'halo', 'ground', 'haze', 'cloudLight', 'cloudShade'] as const;

/** The look between two others, `t` from 0 to 1. The sun sets before the moon comes up, and the other way round. */
export function mixLooks(a: Look, b: Look, t: number, isNightA: boolean, isNightB: boolean): Look {
  const mix = (p: number, q: number) => p + (q - p) * t;
  const out = { ...b } as { -readonly [K in keyof Look]: Look[K] };
  for (const key of NUMBERS) out[key] = mix(a[key], b[key]);
  for (const key of TRIPLES) out[key] = a[key].map((value, i) => mix(value, b[key][i])) as [number, number, number];
  // By how far one sees, not evenly in metres
  out.sight = 1 / mix(1 / a.sight, 1 / b.sight);
  if (isNightA === isNightB) {
    out.sunHeight = mix(a.sunHeight, b.sunHeight);
    out.sunPower = mix(a.sunPower, b.sunPower);
    out.sunDisc = mix(a.sunDisc, b.sunDisc);
    out.sunColor = a.sunColor.map((value, i) => mix(value, b.sunColor[i])) as [number, number, number];
    return out;
  }
  const leaves = t < 0.5, one = leaves ? a : b, there = leaves ? 1 - t * 2 : t * 2 - 1, isMoon = leaves ? isNightA : isNightB;
  out.sunColor = one.sunColor;
  out.sunPower = one.sunPower * there;
  out.sunDisc = one.sunDisc * there;
  out.sunHeight = isMoon ? one.sunHeight : one.sunHeight * there + (1 - there) * 0.5;
  return out;
}

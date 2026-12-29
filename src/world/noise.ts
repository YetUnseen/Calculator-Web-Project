/** Fast repeatable noise for shaping the land. Works at any coordinate. */
function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth random values in [-1, 1], one per whole coordinate. */
export function noise(x: number, y: number, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) * 2 - 1;
}

export function fbm(x: number, y: number, octaves: number, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, seed + i) * amp;
    // Turning each layer hides the grid
    const nx = x * 1.6 + y * 1.2;
    y = y * 1.6 - x * 1.2;
    x = nx;
    amp *= 0.5;
  }
  return sum;
}

/** Sharp crests with worn valleys, in [0, 1]. */
export function ridges(x: number, y: number, octaves: number, seed = 0) {
  let sum = 0;
  let amp = 0.55;
  let carry = 1;
  for (let i = 0; i < octaves; i++) {
    let r = 1 - Math.abs(noise(x, y, seed + i));
    r = r * r * carry;
    sum += r * amp;
    carry = Math.min(1, r * 1.6);
    const nx = x * 1.6 + y * 1.2;
    y = y * 1.6 - x * 1.2;
    x = nx;
    amp *= 0.48;
  }
  return sum;
}

/** A repeatable stream of random numbers. */
export function randomFrom(seed: number) {
  let state = (Math.imul(Math.floor(seed) ^ 0x9e3779b9, 0x85ebca6b) | 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

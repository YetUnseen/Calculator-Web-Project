import { ShapeUtils, Vector2 } from 'three';
import { clamp, smoothstep } from '../core/math';
import type { Finish } from '../render/Builder';
import type { CabinBuilder } from './CabinBuilder';
import { STUFF } from './stuff';
import type { CabinDesign } from './cabins';
import { HEADER, type Room } from './Room';
import { rounded, roundedLoop, roundRect, sheet, slab, tube, type P3 } from './sheet';

const RUBBER: Finish = { color: 0x0b0c0d, rough: 0.8, grain: STUFF.soft };

/** What the trim strip across dash and doors is made of. */
export function inlayOf({ accent, accentColor }: CabinDesign): Finish {
  switch (accent) {
    case 'metal': return { color: accentColor ?? 0x9aa2a8, rough: 0.32, metal: 0.9, grain: STUFF.brushed };
    case 'wood': return { color: 0x202225, rough: 0.2, grain: STUFF.wood };
    case 'carbon': return { color: 0x202225, rough: 0.2, grain: STUFF.carbon };
    case 'colour': return { color: accentColor ?? 0xffffff, rough: 0.3 };
    case 'gloss': return { color: accentColor ?? 0x08090b, rough: 0.1 };
  }
}

/** From one stitch to the next, in metres. */
export const STITCH = 0.0078;

/** Stitches along a line: small raised threads. `at` gives the place of each, and `way` the way out of the surface. */
export function stitches(b: CabinBuilder, color: number, count: number, at: (i: number) => P3, way: P3 | ((i: number) => P3), there: (i: number) => boolean = () => true) {
  if (!b.fine) return;
  const wide = 0.0009;
  b.use({ color, rough: 0.9 });
  for (let i = 0; i < count; i++) {
    if (!there(i)) continue;
    const p = at(i), q = at(i + 0.62), up = typeof way === 'function' ? way(i) : way;
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dy, dz) || 1;
    // Across the thread, in the surface
    const ax = ((dy * up[2] - dz * up[1]) / l) * wide, ay = ((dz * up[0] - dx * up[2]) / l) * wide, az = ((dx * up[1] - dy * up[0]) / l) * wide;
    const high = 0.0008;
    const start = b.vertexCount;
    for (const [s, out] of [[1, 0], [0, high], [-1, 0]] as const) {
      for (const r of [p, q]) b.vertex(r[0] + ax * s + up[0] * out, r[1] + ay * s + up[1] * out, r[2] + az * s + up[2] * out, ax * s * 400 + up[0], ay * s * 400 + up[1], az * s * 400 + up[2]);
    }
    for (const k of [0, 2]) {
      b.triangle(start + k, start + k + 2, start + k + 3);
      b.triangle(start + k, start + k + 3, start + k + 1);
    }
  }
}

/** The outlines of the side windows as far back as `end`: along the car and up, in the car's space. */
function sideWindows({ lines, eye }: Room) {
  const { body } = lines, { design, windows } = body.shape;
  const panes: [number, number][][] = design
    ? design.glass.map((pane) => roundedLoop(pane.map(([z, y, r]) => [body.z0 + z, y, r] as const)))
    : windows.map(([from, to]) => roundedLoop([[lines.z(from), lines.belt(from) + 0.02, 0.03], [lines.z(to), lines.belt(to) + 0.02, 0.03], [lines.z(to), lines.rail(to) - 0.01, 0.05], [lines.z(from) + 0.12, lines.rail(from) - 0.01, 0.05]]));
  return panes.filter((pane) => Math.min(...pane.map(([z]) => z)) < eye.z + 0.45);
}

/** The inside of the car's sides above the sills, with the windows cut out, the trim on the pillars and the belts. Only for the driver. */
export function buildSides(b: CabinBuilder, room: Room, design: CabinDesign) {
  const { lines, crown, eye } = room;
  const cloth: Finish = { color: design.lining, rough: 0.95, grain: STUFF.suede };
  const panes = sideWindows(room);
  if (!panes.length) return;
  const last = Math.max(...panes.flatMap((pane) => pane.map(([z]) => z))) + 0.07, end = Math.max(last, eye.z + 0.4);
  const front = Array.from({ length: 11 }, (_, i) => room.glass(1, i / 10));
  /** Where the side ends under the roof, or at the windscreen. */
  const top = (z: number) => {
    const k = front.findIndex((p) => p[2] > z);
    if (k < 1) return k ? lines.rail(lines.t(z)) + 0.02 : front[0][1];
    const [, y0, z0] = front[k - 1], [, y1, z1] = front[k];
    return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
  };
  const from = front[10][2];
  const line: [number, number][] = [...front.map(([, y, z]) => [z, y] as [number, number])];
  for (let i = 1; i <= 12; i++) { const z = from + ((end - from) * i) / 12; line.push([z, top(z)]); }
  for (let i = 12; i >= 0; i--) { const z = front[0][2] + ((end - front[0][2]) * i) / 12; line.push([z, lines.belt(lines.t(z)) - 0.05]); }
  // Where the windscreen's edge is at a height
  const edge = (y: number) => { let k = 1; while (k < 10 && front[k][1] < y) k++; const [, y0, z0] = front[k - 1], [, y1, z1] = front[k]; return z0 + ((z1 - z0) * clamp((y - y0) / Math.max(y1 - y0, 1e-3), 0, 1)); };
  for (const pane of panes) for (const p of pane) { p[1] = Math.min(p[1], top(p[0]) - 0.014); p[0] = Math.max(p[0], edge(p[1]) + 0.02); }
  const IN = 0.02;
  for (const side of [1, -1]) {
    const put = (z: number, y: number, inset: number): P3 => [side * (room.side(z, y) - inset), y, z];
    /** The way a place on the side faces: inwards. */
    const facing = (z: number, y: number): P3 => {
      const dz = (room.side(z + 0.02, y) - room.side(z - 0.02, y)) / 0.04, dy = (room.side(z, y + 0.02) - room.side(z, y - 0.02)) / 0.04, l = Math.hypot(1, dy, dz);
      return [-side / l, dy / l, dz / l];
    };
    b.use(cloth);
    const contour = line.map(([z, y]) => new Vector2(z, y)), holes = panes.map((pane) => pane.map(([z, y]) => new Vector2(z, y)));
    const faces = ShapeUtils.triangulateShape(contour, holes), start = b.vertexCount;
    for (const { x: z, y } of [contour, ...holes].flat()) b.vertex(...put(z, y, IN), ...facing(z, y));
    for (const [i, j, k] of faces) b.triangle(start + i, start + j, start + k);
    for (const pane of panes) {
      // The seal around the glass, and the depth of the frame up to it
      b.use(RUBBER);
      const n = pane.length, middle = [pane.reduce((s, [z]) => s + z, 0) / n, pane.reduce((s, [, y]) => s + y, 0) / n];
      sheet(b, 5, n + 1, (i, j) => {
        const [z, y] = pane[j % n], [out, inset] = [[0.03, IN + 0.0015], [0.026, IN + 0.007], [0.006, IN + 0.008], [-0.004, IN], [-0.004, -0.02]][i];
        const dz = z - middle[0], dy = y - middle[1], l = Math.hypot(dz, dy);
        return put(z + (dz / l) * out, Math.min(y + (dy / l) * out, top(z) + 0.01), inset);
      });
    }
    // The pillar beside the windscreen: a padded strip from the glass to the door
    b.use(cloth);
    const first = panes[0];
    sheet(b, 15, 9, (i, j) => {
      const v = -0.02 + 1.03 * (i / 14), [, y, z] = room.glass(1, v), u = j / 8;
      // The front edge of the door's glass at this height
      let door = Infinity;
      first.forEach(([z0, y0], k) => { const [z1, y1] = first[(k + 1) % first.length]; if ((y0 - y) * (y1 - y) <= 0 && y0 !== y1) door = Math.min(door, z0 + ((z1 - z0) * (y - y0)) / (y1 - y0)); });
      const reach = Math.min(door - 0.026, z + 0.16), at = z + (Math.max(reach, z + 0.045) - z) * u;
      const swell = Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.6;
      const [gx] = room.glass(1, v);
      const x = Math.min(room.side(at, y) - IN, u === 0 ? gx : Infinity) - 0.004 - swell * 0.026;
      return [side * x, y - 0.006 * (1 - u), at + (u === 0 ? 0.004 : 0)];
    });
    // The black edge of the windscreen
    b.use({ color: 0x050506, rough: 0.35 });
    sheet(b, 12, 3, (i, j) => { const [x, y, z] = room.glass(1, i / 11); return [side * (x - 0.034 * (1 - j / 2) + 0.002), y - 0.004, z + 0.004]; });
    // The pillar behind the door, with the belt on it
    const z = lines.z(lines.body.shape.doors[1] ?? crown);
    if (z > eye.z - 0.1 && z < end + 0.1 && lines.rail(lines.t(z)) - lines.belt(lines.t(z)) > 0.2) {
      b.use(cloth);
      const low = lines.belt(lines.t(z)) - 0.04, high = top(z) - 0.01;
      sheet(b, 9, 9, (i, j) => {
        const y = low + ((high - low) * i) / 8, u = (j / 8) * 2 - 1;
        return put(z + u * (0.07 - 0.015 * (i / 8)), y, IN + 0.002 + 0.03 * (1 - u ** 4));
      });
      const up = high - 0.07;
      b.use({ color: 0x141517, rough: 0.6, grain: STUFF.soft }).at(side * (room.side(z, up) - IN - 0.045), up, z, () => slab(b, roundRect(0.05, 0.075, 0.012), 0.02, 0.003), 0, -side * Math.PI / 2);
      if (design.belts === undefined) {
        b.use({ color: 0x17181a, rough: 0.85, grain: STUFF.suede });
        sheet(b, 9, 2, (i, j) => { const y = up - ((up - low + 0.25) * i) / 8; return [side * (room.side(z, y) - IN - 0.047), y, z + 0.004 + (j - 0.5) * 0.046]; });
      }
    }
  }
}

/** The headlining over the driver, its edge above the windscreen, and the sun visors. */
export function buildRoof(b: CabinBuilder, room: Room, design: CabinDesign) {
  const { lines, crown, eye } = room;
  const cloth: Finish = { color: design.lining, rough: 0.95, grain: STUFF.suede };
  const [, , from] = room.glass(0.5, 1), end = Math.min(lines.z(Math.min(crown, 0.97)), eye.z + 1);
  b.use(cloth);
  const section = (z: number, u: number, drop: number): P3 => {
    const t = lines.t(z), high = lines.top(t) - drop, edge = lines.rail(t) + 0.016, wide = room.side(z, edge) - 0.016;
    return [u * wide, high - Math.max(0, high - edge) * Math.abs(u) ** 3.2, z];
  };
  sheet(b, 13, 21, (i, j) => {
    const u = (j / 20) * 2 - 1;
    if (i < 3) {
      // Rolled around the edge of the glass
      const [x, y, z] = room.glass(u, 0.99), k = [[-0.014, -0.012], [-0.012, -0.034], [0.006, -HEADER]][i];
      return [x * 1.005, y + k[1], z + k[0]];
    }
    const k = (i - 3) / 9, [, , edge] = room.glass(u, 1), z = edge + 0.035 + (end - edge - 0.035) * k ** 1.5;
    return section(z, u, 0.046 - 0.014 * Math.min(1, k * 4));
  });
  const z = from + 0.105;
  for (const side of [1, -1]) {
    const wide = (lines.roofHalf(lines.t(z)) - 0.13) * 0.86, x = side * (0.075 + wide / 2), [, y] = section(z, 0.5 * side, 0.046), [, back] = section(z + 0.06, 0.5 * side, 0.046), [, ahead] = section(z - 0.06, 0.5 * side, 0.046);
    b.use({ ...cloth, rough: 0.9 }).at(x, y - 0.007, z, () => b.at(0, 0, 0, () => slab(b, roundRect(wide, 0.155, 0.03), 0.016, 0.006), Math.PI / 2), -Math.atan2(back - ahead, 0.12), 0, side * -0.03);
    b.use({ color: 0x2c2d30, rough: 0.6 }).at(x - side * (wide / 2 - 0.02), y - 0.008, z - 0.07, () => b.box(0.03, 0.012, 0.014, 0.004));
  }
  // The black band at the top of the glass, and what hides the camera and the sensors of a newer car
  b.use({ color: 0x050506, rough: 0.4 });
  sheet(b, 2, 21, (i, j) => { const [x, y, z] = room.glass((j / 20) * 2 - 1, i ? 0.9 : 1); return [x, y - 0.003, z + 0.003]; });
  if ((design.year ?? 2020) < 2008) return;
  b.use({ color: 0x0d0e10, rough: 0.7, grain: STUFF.soft });
  sheet(b, 5, 7, (i, j) => { const [x, y, at] = room.glass(-0.04, 1 - 0.13 * (i / 4)); const u = (j / 6) * 2 - 1, wide = 0.034 - 0.008 * (i / 4); return [x + u * wide, y - 0.006 - 0.03 * (1 - Math.abs(u) ** 5) * (1 - 0.6 * (i / 4) ** 3), at + 0.006]; });
}

/** The headlining as others see it through the windows; the pillars belong to the body. */
export function buildCeiling(b: CabinBuilder, { lines, brow, crown }: Room, design: CabinDesign) {
  b.use({ color: design.lining, rough: 0.95, grain: STUFF.suede });
  const back = Math.min(crown, 0.97);
  sheet(b, 8, 9, (i, j) => {
    const u = (j / 8) * 2 - 1, t = brow + 0.012 + ((back - brow - 0.02) * i) / 7;
    return [u * (lines.roofHalf(t) - 0.06), lines.top(t) - 0.028 - 0.03 * u * u, lines.z(t) + 0.03 * u * u];
  });
}

/** The insides of both doors, from the dash to behind the seats. */
export function buildDoors(b: CabinBuilder, room: Room, design: CabinDesign) {
  const { lines, deck, eye } = room;
  const inlay = inlayOf(design), hard: Finish = { color: design.dash, rough: 0.78, grain: STUFF.leather }, skin: Finish = { color: design.leather, rough: 0.62, grain: STUFF.leather };
  const from = Math.max(lines.z(room.cowl) + 0.06, deck.z - 0.42), to = Math.min(Math.max(eye.z + 0.62, room.house.back - 0.35), lines.body.z1 - 0.3);
  // Places along the door: close together where the armrest comes out of it and goes back into it
  const marks = (b.fine ? [0.06, 0.095, 0.13, 0.165, 0.2] : [0.06, 0.2]).flatMap((d) => [deck.z + d, eye.z + d * 0.86 + 0.148]), gap = b.fine ? 0.14 : 0.32, parts = Math.round((to - from) / gap);
  const stations = [...Array.from({ length: parts + 1 }, (_, i) => from + ((to - from) * i) / parts).filter((z) => !marks.some((m) => Math.abs(m - z) < gap * 0.3)), ...marks.filter((z) => z > from + 0.01 && z < to - 0.01)].sort((p, q) => p - q), steps = stations.length, at = (i: number) => stations[i];
  const plain = design.accent === 'gloss' && design.vents === 'slots' && design.wheel.spokes === 2;
  for (const side of [1, -1]) {
    /** Where a point of the door's section is, given how far it stands in and how high it is above the sill. */
    const place = (z: number, inset: number, up: number): P3 => {
      const t = lines.t(z);
      // The armrest begins behind the dash and ends beside the seat
      const arm = smoothstep(deck.z + 0.06, deck.z + 0.2, z) * (1 - smoothstep(eye.z + 0.2, eye.z + 0.32, z));
      const stands = inset > 0.104 ? 0.104 + (inset - 0.104) * arm : inset;
      // A slight sweep, so that no line is dead straight
      return [side * (room.wall(t) - stands - 0.006 * Math.sin(clamp((z - from) / (to - from), 0, 1) * Math.PI)), lines.belt(t) + up + 0.012 * smoothstep(deck.z + 0.5, deck.z, z) * smoothstep(0, -0.05, up), z];
    };
    const profile = (finish: Finish, points: readonly (readonly [number, number, number?])[], round = 3) => {
      const line = rounded(points, b.fine ? round : 1);
      b.use(finish);
      sheet(b, steps, line.length, (i, j) => place(at(i), ...line[j]), true);
    };
    // The sill below the glass, the soft upper part, the trim with its line of light, the armrest and the pocket
    profile(RUBBER, [[-0.03, -0.01], [0.004, 0.008], [0.014, 0.011]]);
    profile(hard, [[0.014, 0.011], [0.05, 0.016, 0.02], [0.088, 0.002, 0.03], [0.096, -0.05, 0.02], [0.09, -0.088]], 4);
    profile({ color: 0x08090a, rough: 0.9 }, [[0.09, -0.088], [0.078, -0.0905], [0.09, -0.093]]);
    profile(plain ? hard : skin, [[0.09, -0.093], [0.1, -0.12, 0.015], [0.098, -0.16, 0.01], [0.092, -0.166]], 3);
    profile(inlay, [[0.092, -0.166], [0.1, -0.17, 0.004], [0.1, -0.203, 0.004], [0.093, -0.207]], 2);
    profile({ color: 0xffffff, glow: -1.2 }, [[0.0935, -0.207], [0.0935, -0.2108]]);
    profile(skin, [[0.0935, -0.211], [0.1, -0.222, 0.008], [0.166, -0.232, 0.02], [0.176, -0.268, 0.02], [0.112, -0.3, 0.03], [0.088, -0.335, 0.02]], 4);
    profile(hard, [[0.088, -0.335], [0.082, -0.47, 0.02], [0.1, -0.5, 0.02], [0.1, -0.6, 0.03], [0.05, -0.68]], 3);
    stitches(b, design.stitch, Math.floor((to - from - 0.06) / STITCH), (i) => place(from + 0.03 + i * STITCH, 0.1, -0.106), [-side * 0.97, 0.24, 0]);
    // Handle, window switches, a loudspeaker
    const z = deck.z + 0.3, t = lines.t(z), x = room.wall(t), y = lines.belt(t);
    b.use({ color: 0x0c0d0e, rough: 0.5 }).at(side * (x - 0.1), y - 0.14, z - 0.1, () => slab(b, roundRect(0.13, 0.038, 0.016), 0.012, 0.003), 0, -side * Math.PI / 2);
    b.use({ color: 0xb4bbc0, rough: 0.22, metal: 1 }).at(side * (x - 0.108), y - 0.14, z - 0.095, () => slab(b, roundRect(0.1, 0.019, 0.009), 0.008, 0.003), 0, -side * (Math.PI / 2 - 0.06));
    const [ax, ay] = place(z + 0.02, 0.15, -0.229);
    b.use({ color: 0x0d0e10, rough: 0.35 }).at(ax, ay + 0.007, z + 0.06, () => slab(b, roundRect(0.055, 0.17, 0.012), 0.012, 0.003), -Math.PI / 2 - 0.04);
    b.use({ color: 0x1b1d20, rough: 0.3 });
    for (const k of side < 0 ? [0, 1, 2, 3] : [1]) b.at(ax + (k % 2 ? 0.0125 : -0.0125) * (side < 0 ? 1 : 0), ay + 0.011, z + 0.02 + Math.floor(k / 2) * 0.05, () => slab(b, roundRect(0.021, 0.034, 0.004, 2), 0.01, 0.003, 0.001), -Math.PI / 2 + 0.06);
    const [sx, sy] = place(deck.z + 0.12, 0.09, -0.42);
    b.at(sx - side * 0.004, sy, deck.z + 0.14, () => {
      b.use({ color: 0x8d949a, rough: 0.35, metal: 0.9 }).lathe([[0.078, 0], [0.078, 0.005], [0.073, 0.006], [0.072, 0.002]], 28);
      b.use({ color: 0x0c0d0e, rough: 0.7, grain: STUFF.carbon }).lathe([[0.072, 0.002], [0, 0.005]], 28);
    }, 0, 0, side * Math.PI / 2);
  }
}

/** Carpet, and the pedals on it. */
export function buildFloor(b: CabinBuilder, room: Room, design: CabinDesign) {
  const { floor, deck, lines, truck, driverX } = room, z = deck.z;
  const wide = lines.body.width / 2 - 0.13;
  b.use({ color: design.lining > 0x606060 ? 0x2a2826 : 0x0d0e10, rough: 0.97, grain: STUFF.suede });
  sheet(b, 6, 5, (i, j) => { const [dz, dy] = [[-0.42, 0.34], [-0.34, 0.16], [-0.2, 0.03], [0, 0], [1, 0.0], [1.7, 0.02]][i]; return [((j / 4) * 2 - 1) * wide, floor + 0.015 + dy, z + dz]; });
  if (truck) return;
  const metal: Finish = design.seats === 'comfort' ? { color: 0x17181a, rough: 0.7 } : { color: 0xaab1b6, rough: 0.35, metal: 0.9 };
  const clutch = design.lever === 'stick';
  for (const [x, w, h, y] of [...(clutch ? [[-0.115, 0.055, 0.06, 0.17]] : []), [clutch ? 0 : -0.02, clutch ? 0.062 : 0.1, 0.06, 0.17], [0.115, 0.045, 0.14, 0.13]]) {
    b.use(metal).at(driverX + x, floor + y, z - 0.19, () => slab(b, roundRect(w, h, 0.01, 2), 0.008, 0.002), -0.5);
    b.use({ color: 0x1b1c1e, rough: 0.6 }).bar([driverX + x, floor + y, z - 0.2], [driverX + x, floor + y + 0.24, z - 0.33], 0.008, 6);
    b.use({ color: 0x0b0b0c, rough: 0.9 });
    for (let k = -1; k <= 1; k++) b.at(driverX + x, floor + y + k * h * 0.27, z - 0.188 + k * h * 0.13, () => b.box(w * 0.7, 0.006, 0.005, 0.002), -0.5);
  }
}

/** Bars behind the seats. */
export function buildCage(b: CabinBuilder, room: Room, at: number, end: number) {
  const { lines, floor } = room, t = lines.t(at);
  b.use({ color: 0xb9bec2, rough: 0.35, metal: 0.6 });
  const x = lines.half(t) - 0.14, top = lines.top(t) - 0.09, w = lines.roofHalf(t) - 0.07, sill = lines.belt(t);
  tube(b, [[-x, floor, at], [-x, sill, at], [-w, top - 0.04, at], [-w + 0.07, top, at], [w - 0.07, top, at], [w, top - 0.04, at], [x, sill, at], [x, floor, at]], 0.02, 0.02, 10);
  b.bar([-x, floor + 0.2, at], [w - 0.05, top, at], 0.018, 10).bar([-x, sill - 0.1, at], [x, sill - 0.1, at], 0.018, 10);
  for (const side of [1, -1]) b.bar([side * (w - 0.04), top, at], [side * (w * 0.8), sill, Math.min(at + 0.7, end)], 0.018, 10);
}

import { clamp, smoothstep } from '../core/math';
import type { Finish } from '../render/Builder';
import type { CabinBuilder } from './CabinBuilder';
import { STUFF } from './stuff';
import { boardOf, type CabinDesign } from './cabins';
import type { Room } from './Room';
import { frame, rounded, roundRect, sheet, slab, type P3 } from './sheet';
import { inlayOf, STITCH, stitches } from './shell';

const CHROME: Finish = { color: 0xb4bbc0, rough: 0.2, metal: 1 }, DARK: Finish = { color: 0x0a0b0c, rough: 0.55, grain: STUFF.soft }, HOLE: Finish = { color: 0x020203, rough: 0.9 };
const GLOSS: Finish = { color: 0x07080a, rough: 0.1 }, WHITE: Finish = { color: 0xffffff, glow: -0.9 };

/** Where a screen stands, and which way it faces. */
export interface ScreenPlace { x: number; y: number; z: number; w: number; h: number; tilt: number; turn: number }
export interface Spot { x: number; y: number; z: number }
/** What the dash leaves room for: screens, and where the gear lever and the handbrake come out of the console. */
export interface DashPlaces { cluster: ScreenPlace; map: ScreenPlace; lever: Spot; handbrake: Spot }

/** Slats with depth in a frame, as air comes out of. Faces +z. */
function vent(b: CabinBuilder, kind: CabinDesign['vents'], w: number, h: number) {
  if (kind === 'slots' || kind === 'band') {
    const hole = roundRect(w - 0.008, h - 0.008, 0.006), rim = roundRect(w, h, 0.009);
    b.use(HOLE).at(0, 0, -0.03, () => slab(b, hole, 0.002, 0.0005));
    b.use(DARK).at(0, 0, 0.002, () => frame(b, rim, hole, 0.034));
    b.use({ color: 0x1c1e21, rough: 0.4 });
    const count = Math.max(2, Math.round(h / (b.fine ? 0.0115 : 0.016)));
    for (let k = 0; k < count; k++) b.at(0, ((k + 0.5) / count - 0.5) * (h - 0.01), -0.008, () => b.box(w - 0.009, 0.0026, 0.017, 0.0011), 0.3);
    if (b.fine) for (let k = 1; k < w / 0.03; k++) b.at((k / Math.floor(w / 0.03 + 1) - 0.5) * w, 0, -0.022, () => b.box(0.0015, h - 0.01, 0.014));
    b.use(CHROME).at(0, 0, 0.0035, () => b.box(w - 0.012, 0.0022, 0.004, 0.0008)).at(w * 0.12, 0, 0.004, () => slab(b, roundRect(0.014, 0.011, 0.003, 2), 0.008, 0.0015));
    return;
  }
  const sides = kind === 'hex' ? 6 : 32, r = h / 2, around = (k: number): [number, number][] => Array.from({ length: sides }, (_, i) => { const a = (i / sides) * Math.PI * 2 + (sides === 6 ? Math.PI / 6 : 0); return [Math.cos(a) * r * k * (w / h), Math.sin(a) * r * k]; });
  b.use(HOLE).at(0, 0, -0.028, () => slab(b, around(0.9), 0.002, 0.0005));
  b.use(kind === 'hex' ? DARK : CHROME).at(0, 0, 0.007, () => frame(b, around(1), around(0.87), 0.036, 0.0022));
  b.use({ color: 0x1a1c1f, rough: 0.35 });
  if (kind === 'hex') for (const k of [-1, 0, 1]) b.at(0, k * r * 0.5, -0.006, () => b.box(w * (k ? 0.66 : 0.84), 0.0035, 0.018, 0.0014), 0.3);
  else {
    // Blades like those of a turbine around a hub
    for (let k = 0; k < 5; k++) b.at(0, (k / 4 - 0.5) * r * 1.3, -0.004, () => b.box(Math.sqrt(1 - ((k / 4 - 0.5) * 1.3) ** 2) * r * 1.7, 0.0026, 0.014, 0.001), 0.3);
    b.at(0, 0, 0.002, () => b.box(0.005, r * 1.68, 0.006, 0.002));
    b.use(CHROME).at(0, 0, 0.004, () => b.lathe([[r * 0.24, 0], [r * 0.24, 0.005], [r * 0.18, 0.0065], [0, 0.007]], 20), Math.PI / 2);
  }
}

/** A knob to turn, with a mark that shines at night. Faces +z. */
function knob(b: CabinBuilder, r: number, high = 0.016) {
  b.use({ color: 0x141518, rough: 0.45 }).at(0, 0, 0, () => b.lathe([[r * 1.12, 0], [r * 1.12, 0.002], [r, 0.004], [r * 0.97, high - 0.002], [r * 0.9, high], [0, high + 0.0005]], 26), Math.PI / 2);
  b.use(CHROME).at(0, 0, high - 0.0042, () => b.lathe([[r * 0.985, 0], [r * 1.01, 0.001], [r * 0.985, 0.0028]], 26), Math.PI / 2);
  b.use(WHITE).at(0, r * 0.6, high + 0.0006, () => b.box(0.0016, r * 0.5, 0.0006));
}

/** A row of keys with a mark on each. Faces +z. */
function keys(b: CabinBuilder, count: number, w: number, h: number) {
  const step = w / count;
  for (let k = 0; k < count; k++) {
    b.use({ color: 0x15171a, rough: 0.38 }).at((k + 0.5) * step - w / 2, 0, 0.0035, () => {
      slab(b, roundRect(step - 0.0016, h, 0.0025, 2), 0.006, 0.0012, 0.0004);
      b.use(WHITE).at(0, 0, 0.0006, () => b.box(k % 3 ? 0.007 : 0.0045, k % 3 ? 0.0014 : 0.0045, 0.0004));
    });
  }
}

/** The whole dashboard with its console. Gives the places of what is alive in it. */
export function buildDash(b: CabinBuilder, room: Room, design: CabinDesign): DashPlaces {
  const { deck, half, driverX, truck } = room;
  const { y, z } = deck;
  const board = boardOf(design), { hood, cover: [cw, ch], wide, lean, stack } = board, { screen, vents } = design;
  const inlay = inlayOf(design), hard: Finish = { color: design.dash, rough: 0.74, grain: STUFF.leather }, skin: Finish = { color: design.leather, rough: 0.64, grain: STUFF.leather };
  const high = screen.w * 0.625, cloth = design.seats === 'comfort' && !board.stitched;

  // The screen in the middle: beside the instruments under one cover, standing on the dash, or in the panel below the vents
  const map: ScreenPlace = { x: 0, y: 0, z: 0, w: screen.w, h: high, tilt: -0.2, turn: -lean };
  let panelTop = -0.012;
  if (wide) Object.assign(map, { x: 0.005, y: y - 0.004, z: z - 0.05, tilt: -0.2 });
  else if (screen.form === 'float') {
    // On the dash, or in front of it where it is as big as in an electric car
    const up = Math.min(0.012, screen.up ?? 0), low = up < -0.03;
    Object.assign(map, { x: screen.x ?? (hood === 'none' ? 0.02 : 0.03), y: y - 0.026 + high / 2 + up, z: z + (low ? 0.036 : -0.022), tilt: -0.14, turn: screen.turn ?? -lean });
  }
  if (wide || screen.form === 'float') panelTop = -0.094;

  /** 1 where the dash sinks in front of the instruments, 0 elsewhere. */
  const from = driverX - cw, to = wide ? map.x + map.w / 2 + 0.035 : driverX + cw;
  const near = (x: number) => smoothstep(from - 0.004, from + 0.022, x) * (1 - smoothstep(to - 0.022, to + 0.004, x));
  // Places across the dash: close together where it dips, further apart elsewhere
  const marks = (b.fine ? [-0.004, 0.005, 0.013, 0.022] : [-0.004, 0.022]).flatMap((d) => [from + d, to - d]).filter((x) => Math.abs(x) < half - 0.01), gap = b.fine ? 0.06 : 0.16, parts = Math.round((half * 2) / gap);
  const stations = [...Array.from({ length: parts + 1 }, (_, i) => ((i / parts) * 2 - 1) * half).filter((x) => !marks.some((m) => Math.abs(m - x) < gap * 0.3)), ...marks].sort((p, q) => p - q), xs = stations.length, station = (j: number) => stations[j];
  type Line = readonly (readonly [number, number, number?])[];
  const bend = (x: number) => 0.05 * (x / half) ** 4, sag = (x: number) => room.drop(x);
  /** A band of the dash from door to door: its section, and the one in front of the instruments. */
  const band = (finish: Finish, line: Line, dip: Line = line, round = 3, reach = 1) => {
    const a = rounded(line, b.fine ? round : 1), c = rounded(dip, b.fine ? round : 1);
    b.use(finish);
    sheet(b, a.length, xs, (i, j) => {
      const x = station(j) * reach, n = near(x);
      return [x, y + a[i][1] + (c[i][1] - a[i][1]) * n - sag(x), z + a[i][0] + (c[i][0] - a[i][0]) * n + bend(x)];
    }, true);
  };
  // The top, from the foot of the windscreen to the edge, with a grille along the glass
  const [edge] = room.glass(1, 0);
  const top = (x: number, w: number): P3 => {
    const u = clamp(x / edge, -1.12, 1.12), [, gy, gz] = room.glass(u, 0.02), n = near(x);
    const ez = z - 0.075 - 0.055 * n + bend(x), ey = y + 0.004 - 0.008 * n - sag(x), fz = gz + 0.008, fy = gy - 0.006;
    // It falls from the glass, and is level where the instruments are
    const k = 1 - (1 - w) ** 1.5;
    return [x, fy + (ey - fy) * k + 0.01 * Math.sin(w * Math.PI), fz + (ez - fz) * w];
  };
  const pad = (finish: Finish, w0: number, w1: number, rows: number, sink = 0, reach = 1) => {
    b.use(finish);
    sheet(b, rows, xs, (i, j) => { const [x, py, pz] = top(station(j) * reach, w0 + ((w1 - w0) * i) / (rows - 1)); return [x, py - sink, pz]; }, true);
  };
  // The black band at the foot of the glass, which hides what is under the bonnet
  b.use({ color: 0x050506, rough: 0.4 });
  sheet(b, 4, 25, (i, j) => { const [x, gy, gz] = room.glass(((j / 24) * 2 - 1) * 1.02, [-0.06, 0.015, 0.05, 0.085][i]); return [x, gy - [0.05, 0.004, 0.002, 0.002][i], gz + 0.004]; });
  pad(hard, 0, 0.07, 2);
  pad({ color: 0x020203, rough: 0.9 }, 0.07, 0.105, 2, 0.006, 0.88);
  pad(hard, 0.1, 1, b.fine ? 7 : 4);
  band(hard, [[-0.075, 0.004], [-0.034, 0.003, 0.022], [-0.016, -0.011, 0.012], [-0.021, -0.031]], [[-0.13, -0.004], [-0.108, -0.03, 0.022], [-0.099, -0.05, 0.012], [-0.094, -0.07]], 4);
  if (board.stitched) {
    for (const [dz, dy] of [[-0.062, 0.0042], [-0.0555, 0.0042]]) {
      const count = Math.floor((half * 1.94) / STITCH), place = (i: number): P3 => { const x = -half * 0.97 + i * STITCH; return [x, y + dy - sag(x), z + dz + bend(x)]; };
      stitches(b, design.stitch, count, place, [0, 1, 0], (i) => near(-half * 0.97 + i * STITCH) < 0.01);
    }
  }
  // Below the lip: a recess for the vents, the trim with its line of light, and the padded lower part
  band(DARK, [[-0.021, -0.031], [-0.036, -0.037, 0.005], [-0.036, -0.088, 0.005], [-0.022, -0.094]], [[-0.094, -0.07], [-0.08, -0.073, 0.005], [-0.034, -0.084, 0.005], [-0.022, -0.094]]);
  band(inlay, [[-0.022, -0.094], [-0.01, -0.098, 0.004], [-0.003, -0.139, 0.004], [-0.014, -0.145]], undefined, 2);
  band({ color: 0xffffff, glow: -1.5 }, [[-0.0135, -0.1452], [-0.0125, -0.1488]], undefined, 1, 0.99);
  band(cloth && design.lower === undefined ? hard : { ...skin, color: design.lower ?? design.dash }, [[-0.014, -0.149], [0.004, -0.158, 0.012], [0.012, -0.21, 0.03], [-0.004, -0.33, 0.05], [-0.09, -0.43, 0.05], [-0.26, -0.5]], undefined, 4);
  // The lid of the glovebox
  b.use(HOLE);
  const low = (x: number, dy: number): P3 => [x, y + dy - sag(x), z + 0.0125 - 0.3 * Math.max(0, -dy - 0.25) ** 1.5 - 0.02 * smoothstep(-0.2, -0.16, dy) + bend(x)];
  const gx0 = Math.max(0.2, half - 0.5), gx1 = half - 0.1;
  for (const dy of [-0.183, -0.325]) sheet(b, 2, 9, (i, j) => low(gx0 + ((gx1 - gx0) * j) / 8, dy - i * 0.0026));
  for (const x of [gx0, gx1]) sheet(b, 9, 2, (i, j) => low(x + j * 0.0026, -0.183 - (0.142 * i) / 8));

  // The cover over the instruments: an arch with a rounded lip, lined with black
  const middle = (from + to) / 2, reach = (to - from) / 2, power = hood === 'arch' ? 2.7 : hood === 'brow' ? 4.6 : 9;
  if (hood !== 'none') {
    const arch = (rows: readonly (readonly [number, number, number])[], finish: Finish) => {
      b.use(finish);
      sheet(b, rows.length, 41, (i, j) => {
        const [dz, tall, size] = rows[i], a = Math.PI * (1 - j / 40), c = Math.cos(a), s = Math.sin(a);
        const x = middle + Math.sign(c) * Math.abs(c) ** (2 / power) * reach * size;
        // It stands on the top of the dash, and reaches below its edge at the sides
        const foot = dz < -0.1 ? top(x, clamp(1 + (dz + 0.1) / 0.4, 0, 1))[1] - 0.004 : y - 0.055 * smoothstep(-0.1, -0.03, dz);
        return [x, foot + (y + ch * tall - foot) * Math.max(0, s) ** (2 / power), z + dz - (wide ? 0.012 : 0.03) * (1 - Math.abs(c)) ** 2 * smoothstep(-0.05, 0, dz)];
      });
    };
    arch([[-0.34, 0.0, 0.9], [-0.3, 0.2, 0.93], [-0.24, 0.55, 0.965], [-0.16, 0.83, 0.99], [-0.07, 0.96, 1], [0, 1, 1], [0.01, 0.985, 0.998], [0.0155, 0.95, 0.99], [0.0145, 0.915, 0.98]], hard);
    arch([[0.0145, 0.915, 0.98], [0.008, 0.9, 0.975], [-0.03, 0.89, 0.972], [-0.1, 0.87, 0.968]], DARK);
    if (board.stitched) {
      const count = Math.floor((reach * 1.7) / STITCH);
      stitches(b, design.stitch, count, (i) => { const x = middle - reach * 0.85 + i * STITCH; const s = (1 - Math.min(1, Math.abs((x - middle) / reach)) ** power) ** (1 / power); return [x, y - 0.045 + (ch + 0.0445) * s, z - 0.006]; }, [0, 1, 0]);
    }
  }
  const cluster: ScreenPlace = { x: driverX, y: y + (hood === 'none' ? 0.03 : 0.002), z: z - (hood === 'none' ? 0.05 : 0.07), w: 0.36, h: 0.146, tilt: -0.24, turn: 0 };
  /** The edge and the back of a screen. */
  const mount = ({ x, y: sy, z: sz, w, h, tilt, turn }: ScreenPlace, rim: number, edgeOf: Finish | null, depth = 0.014) => b.at(x, sy, sz, () => {
    b.use(GLOSS).at(0, 0, -0.0012, () => slab(b, roundRect(w + rim * 2, h + rim * 2, rim + 0.004), depth, 0.002));
    if (edgeOf) b.use(edgeOf).at(0, 0, -0.005, () => slab(b, roundRect(w + rim * 2 + 0.0035, h + rim * 2 + 0.0035, rim + 0.006), depth - 0.005, 0.002));
  }, tilt, turn);
  mount(cluster, hood === 'none' ? 0.008 : 0.02, hood === 'none' ? CHROME : null);
  if (hood === 'none') b.use(DARK).at(driverX, y - 0.06, z - 0.07, () => b.box(0.14, 0.12, 0.03, 0.01), -0.2);

  // The panel in the middle, with what stands one below the other on it
  const tall = { screen: high + 0.018, vents: vents === 'round' ? 0.085 : vents === 'hex' ? 0.075 : vents === 'band' ? 0.03 : 0.056, climate: 0.05, keys: 0.03, radio: 0.062, tray: 0.055 };
  const inside = Math.max(screen.form === 'set' && !wide ? screen.w : 0.2, 0.25), panelW = inside + 0.036, total = stack.reduce((sum, item) => sum + tall[item], 0.02);
  const old = stack.includes('radio'), face: Finish = old ? { ...hard, grain: STUFF.soft } : design.accent === 'gloss' || design.accent === 'metal' || design.accent === 'wood' ? GLOSS : inlay;
  const px = wide ? map.x : 0, py = y + panelTop, pz = z + (panelTop < -0.05 ? 0.004 : -0.012) + Math.sin(Math.abs(lean)) * panelW * 0.5;
  b.at(px, py, pz, () => {
    b.use(hard).at(0, -total / 2, -0.008, () => slab(b, roundRect(panelW + 0.014, total + 0.014, 0.02), 0.09, 0.005));
    b.use(face).at(0, -total / 2, 0, () => slab(b, roundRect(panelW, total, 0.014), 0.02, 0.003));
    let down = -0.01;
    for (const item of stack) {
      const h = tall[item], at = down - h / 2;
      down -= h;
      b.at(0, at, 0, () => {
        if (item === 'vents') {
          if (vents === 'round') for (const k of [-1, 0, 1]) b.at(k * 0.085, 0, 0.004, () => vent(b, 'round', 0.076, 0.076));
          else if (vents === 'band') vent(b, 'band', inside, 0.022);
          else for (const k of [-1, 1]) b.at(k * inside * 0.255, 0, 0.002, () => (vents === 'hex' ? vent(b, 'hex', 0.085, 0.068) : vent(b, 'slots', inside * 0.48, 0.046)));
        } else if (item === 'climate') {
          for (const k of [-1, 1]) b.at(k * (inside / 2 - 0.022), 0, 0.001, () => knob(b, 0.0165));
          b.use({ color: 0x050607, rough: 0.12 }).at(0, 0.008, 0.002, () => slab(b, roundRect(inside - 0.11, 0.019, 0.003, 2), 0.004, 0.0008));
          b.use({ color: 0xbfe2ff, glow: -0.8 });
          for (const k of [-1, 1]) for (const d of [0, 0.0075]) b.at(k * (inside / 2 - 0.075) + d, 0.008, 0.0024, () => b.box(0.0045, 0.0095, 0.0003));
          b.at(0, -0.013, 0, () => keys(b, 5, inside - 0.11, 0.0125));
        } else if (item === 'keys') keys(b, 7, inside - 0.01, 0.019);
        else if (item === 'radio') {
          b.use({ color: 0x0c0d0f, rough: 0.35 }).at(0, 0, 0.005, () => slab(b, roundRect(0.184, 0.052, 0.003, 2), 0.01, 0.002));
          b.use({ color: 0x1c0f04, rough: 0.15 }).at(0, 0.009, 0.0058, () => slab(b, roundRect(0.096, 0.017, 0.002, 2), 0.002, 0.0005));
          b.use({ color: 0xff9a3a, glow: -0.9 });
          for (let k = 0; k < 5; k++) b.at(-0.03 + k * 0.012 + (k > 2 ? 0.006 : 0), 0.009, 0.0062, () => b.box(0.0058, 0.0096, 0.0003));
          for (const k of [-1, 1]) b.at(k * 0.073, 0, 0.005, () => knob(b, 0.0125, 0.013));
          b.at(0, -0.014, 0.004, () => keys(b, 6, 0.1, 0.011));
        } else if (item === 'tray') b.use(HOLE).at(0, 0, 0.0008, () => slab(b, roundRect(inside - 0.03, h - 0.014, 0.008), 0.002, 0.0006));
      });
      if (item === 'screen' && !wide && screen.form === 'set') {
        const c = Math.cos(map.tilt), s = Math.sin(map.tilt), t = Math.cos(map.turn);
        Object.assign(map, { x: px + Math.sin(map.turn) * (at * s), y: py + at * c, z: pz + at * s * t + 0.0042 });
      }
    }
  }, -0.2, -lean);
  const metal = design.accent === 'metal' || design.accent === 'carbon' ? CHROME : null;
  mount(map, screen.form === 'float' && !wide ? 0.0065 : 0.004, screen.form === 'float' && !wide ? CHROME : metal, screen.form === 'float' ? 0.013 : 0.006);
  if (screen.form === 'float' && !wide) b.use(DARK).at(map.x, map.y - high / 2 - 0.01, map.z - 0.02, () => b.box(0.11, 0.05, 0.03, 0.01), -0.2, map.turn);

  // Vents at both ends, and beside the screen where the middle has none
  const lay = (x: number, draw: () => void) => b.at(x, y - 0.0625 - sag(x), z - 0.018 + bend(x), draw, -0.05, -0.16 * (x / half));
  if (vents === 'band') for (const k of [-1, 1]) lay(k * (half - 0.16), () => vent(b, 'band', 0.24, 0.026));
  else if (vents === 'slots') {
    for (const k of [-1, 1]) lay(k * (half - 0.1), () => vent(b, 'slots', 0.14, 0.046));
    if (!stack.includes('vents')) for (const k of [-1, 1]) lay(k * 0.064 + (wide ? 0.005 : 0), () => vent(b, 'slots', 0.12, 0.046));
  } else {
    const size = vents === 'hex' ? 0.07 : 0.074;
    for (const k of [-1, 1]) lay(k * (half - 0.085), () => b.at(0, -0.008, 0.008, () => vent(b, vents, size * (vents === 'hex' ? 1.2 : 1), size)));
    if (!stack.includes('vents')) for (const k of [-1, 0, 1]) lay(k * 0.087, () => b.at(0, -0.008, 0.014, () => vent(b, vents, size * (vents === 'hex' ? 1.2 : 1), size)));
  }
  // Round gauges that look over the edge of the dash
  const { pods = 0 } = design;
  for (let k = 0; k < pods; k++) {
    b.at((k - (pods - 1) / 2) * 0.08, y + 0.03, z - 0.1, () => {
      b.use({ color: 0x0d0e10, rough: 0.6, grain: STUFF.soft }).lathe([[0, -0.06], [0.03, -0.055], [0.0365, -0.03], [0.0375, 0.014], [0.0355, 0.0165], [0.0325, 0.012], [0.032, 0.001]], 28);
      b.use({ color: 0x050607, rough: 0.2 }).lathe([[0.032, 0.001], [0, 0.0012]], 28, true);
      b.use({ color: 0xffffff, glow: -1.2 });
      for (let i = 0; i < 9; i++) { const a = -2.2 + i * 0.55; b.at(Math.sin(a) * 0.025, 0.0022, -Math.cos(a) * 0.025, () => b.box(0.0018, 0.0006, 0.006), 0, -a); }
      const a = -1.3 + k * 0.5;
      b.use({ color: 0xff5030, glow: 1.1 }).at(Math.sin(a) * 0.01, 0.0034, -Math.cos(a) * 0.01, () => b.box(0.0018, 0.0006, 0.026), 0, -a);
    }, Math.PI / 2 - 0.24);
  }
  // Light switch and start button beside the wheel
  b.at(driverX - 0.245, y - 0.118, z + 0.0, () => knob(b, 0.0135, 0.01), -0.1);
  b.at(driverX + 0.222, y - 0.119, z + 0.0, () => {
    b.use(CHROME).at(0, 0, 0, () => b.lathe([[0.0165, 0], [0.0165, 0.004], [0.0145, 0.005], [0.014, 0.002]], 24), Math.PI / 2);
    b.use({ color: design.seats === 'bucket' ? 0x8c1210 : 0x17181a, rough: 0.35 }).at(0, 0, 0.001, () => b.lathe([[0.014, 0.002], [0.0125, 0.004], [0, 0.0032]], 24), Math.PI / 2);
  }, -0.1);

  return { cluster, map, ...buildConsole(b, room, design, py - total * 0.97, truck) };
}

/** What lies between the seats. */
function buildConsole(b: CabinBuilder, { lines, deck, floor }: Room, design: CabinDesign, from: number, truck: boolean) {
  const { y, z } = deck;
  if (truck) return { lever: { x: 0.02, y: floor + 0.02, z: z + 0.3 }, handbrake: { x: 0, y: floor, z } };
  const inlay = inlayOf(design), hard: Finish = { color: design.dash, rough: 0.74, grain: STUFF.leather }, skin: Finish = { color: design.leather, rough: 0.64, grain: STUFF.leather };
  const first = Math.max(from, y - 0.34), flat = y - 0.305, top = (u: number) => first + (flat - first) * smoothstep(0, 0.16, u) + 0.02 * smoothstep(0.55, 0.75, u);
  const wide = Math.min(0.125, lines.body.width * 0.068);
  const section = rounded([[-wide - 0.006, 0], [-wide, 1, 0.3], [-wide + 0.02, 1.02, 0.3], [wide - 0.02, 1.02, 0.3], [wide, 1, 0.3], [wide + 0.006, 0]], 3);
  b.use(hard);
  sheet(b, 14, section.length, (i, j) => { const u = i / 13, [x, k] = section[j]; return [x, floor + (top(u) - floor) * k, z - 0.04 + u * 1.02]; });
  for (const side of [1, -1]) stitches(b, design.stitch, 95, (i) => [side * (wide - 0.012), top(0.2 + i * STITCH) + 0.0065, z + 0.16 + i * STITCH], [side * 0.3, 0.95, 0]);
  const u = (0.25 + 0.04) / 1.02, h = top(u) + 0.008;
  // A panel around the lever with switches, cups behind it, and the armrest
  b.use(CHROME).at(0, h - 0.001, z + 0.3, () => slab(b, roundRect(0.176, 0.316, 0.02), 0.01, 0.002), -Math.PI / 2);
  b.use(design.accent === 'metal' ? GLOSS : inlay).at(0, h + 0.001, z + 0.3, () => slab(b, roundRect(0.17, 0.31, 0.018), 0.01, 0.002), -Math.PI / 2);
  b.at(0.055, h + 0.0015, z + 0.3, () => keys(b, 4, 0.1, 0.02), -Math.PI / 2, Math.PI / 2);
  b.at(-0.055, h + 0.0015, z + 0.3, () => keys(b, 4, 0.1, 0.02), -Math.PI / 2, Math.PI / 2);
  if (!design.handbrake) for (const k of [-1, 1]) {
    b.use(CHROME).at(k * 0.042, h + 0.001, z + 0.415 + k * 0.012, () => b.lathe([[0.039, 0], [0.039, 0.002], [0.036, 0.003], [0.0345, 0]], 26));
    b.use({ color: 0x050506, rough: 0.8 }).shaded(0.5, () => b.at(k * 0.042, h + 0.0015, z + 0.415 + k * 0.012, () => b.lathe([[0.0345, 0.001], [0.0335, -0.03], [0, -0.03]], 26)));
  }
  if (design.seats !== 'bucket' && !design.handbrake) {
    const lid = roundRect(wide * 1.5, 0.3, 0.03, 4);
    b.use(skin).at(0, top(0.75) + 0.058, z + 0.72, () => slab(b, lid, 0.055, 0.016, 0.006), -Math.PI / 2);
    stitches(b, design.stitch, 100, (i) => { const k = (i / 100) * lid.length, p = lid[Math.floor(k) % lid.length], q = lid[(Math.floor(k) + 1) % lid.length], w = k % 1; return [(p[0] + (q[0] - p[0]) * w) * 0.84, top(0.75) + 0.0592, z + 0.72 - (p[1] + (q[1] - p[1]) * w) * 0.9]; }, [0, 1, 0]);
  }
  return { lever: { x: 0, y: h, z: z + 0.25 }, handbrake: { x: 0.03, y: top(0.66) + 0.006, z: z + 0.66 } };
}

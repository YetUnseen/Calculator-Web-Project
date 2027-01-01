import { lineOf } from '../data/buses';
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace, type Texture } from 'three';
import { smoothstep } from '../core/math';
import { crisp } from '../render/filtering';
import { Lines } from './bodyGeometry';

/** How the pictures share one square sheet, as [top, height]. Kept in step with the shader. */
export const LAYOUT = { side: [0, 0.36], top: [0.36, 0.24], ends: [0.6, 0.4] } as const;

/**
 * The sheets hold numbers rather than colours. Material: red is how much is painted, green how
 * much is glass, blue how light it is (paint: shading; the rest: plastic, gloss black, chrome).
 * Lamps: red, white and amber light.
 */
export interface BodySheets {
  material: Texture;
  lamps: Texture;
  decal: Texture;
}

const PAINT = 'rgb(255,0,255)';
const GLASS = 'rgb(0,255,0)';
const PLASTIC = 'rgb(0,0,14)';
const LENS = 'rgb(0,0,92)';
const MESH = 'rgb(0,0,40)';
const CHROME = 'rgb(0,0,232)';
const SATIN = 'rgb(0,0,150)';
const shade = (alpha: number) => `rgba(255,0,40,${alpha})`;
const RED = (v: number) => `rgb(${Math.round(v * 255)},0,0)`;
const WHITE = (v: number) => `rgb(0,${Math.round(v * 255)},0)`;
const AMBER = (v: number) => `rgb(0,0,${Math.round(v * 255)})`;

export type G = CanvasRenderingContext2D;
type P = readonly [number, number];

const path = (g: G, points: readonly P[], close = true) => {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
};
const fill = (g: G, points: readonly P[], style: string, round = 0) => {
  path(g, points);
  g.fillStyle = style;
  g.fill();
  if (round > 0) {
    g.strokeStyle = style;
    g.lineWidth = round;
    g.lineJoin = 'round';
    g.stroke();
  }
};
const line = (g: G, points: readonly P[], style: string, width: number) => {
  path(g, points, false);
  g.strokeStyle = style;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.stroke();
};
const disc = (g: G, x: number, y: number, r: number, style: string | CanvasGradient) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = style;
  g.fill();
};
const box = (g: G, x: number, y: number, w: number, h: number, style: string, r = 0.01) => {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  g.fillStyle = style;
  g.fill();
};

// Istanbul's plates begin with 34; Q, W and X are not used
const plateLetter = (i: number) => 'ABCDEFGHJKLMNPRSTUVYZ'[i % 21];
/** Every kind of car has its own number. */
export function plateNumber(id: string) {
  const a = id.charCodeAt(0), b = id.charCodeAt(id.length - 1);
  return `34 ${plateLetter(a)}${plateLetter(a * b)}${plateLetter(b * 5)} ${100 + ((a * 37 + b * 91) % 899)}`;
}

/** Turns the finished pictures into textures. */
export function finishSheets(material: HTMLCanvasElement, lamps: HTMLCanvasElement, decal: HTMLCanvasElement): BodySheets {
  const finish = (canvas: HTMLCanvasElement, color: boolean) => {
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
    texture.flipY = false;
    crisp(texture, 8);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    return texture;
  };
  return { material: finish(material, false), lamps: finish(lamps, false), decal: finish(decal, true) };
}

/** For bodies that need no pictures. */
export function blankSheets() {
  const dot = () => Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
  return finishSheets(dot(), dot(), dot());
}

/** Paints one kind of car. */
export function paintBody(lines: Lines, size: number): BodySheets {
  const { body } = lines;
  const { shape } = body;
  const { height: H, width: W, z0, z1 } = body;
  const L = z1 - z0;
  const sheet = (scale = 1) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;
    return canvas;
  };
  const materialCanvas = sheet(), lampCanvas = sheet(), decalCanvas = sheet(shape.livery === 'cityBus' ? 1 : 0.5);
  const m = materialCanvas.getContext('2d')!, l = lampCanvas.getContext('2d')!, k = decalCanvas.getContext('2d')!;
  m.fillStyle = PAINT;
  m.fillRect(0, 0, size, size);
  l.fillStyle = '#000';
  l.fillRect(0, 0, size, size);

  /** Draws on one of the pictures with metres as units and up being up. */
  const frame = (g: G, x: number, y: number, w: number, h: number, ox: number, oy: number, mw: number, mh: number, draw: (g: G) => void) => {
    const px = g.canvas.width;
    g.save();
    g.beginPath();
    g.rect(x * px, y * px, w * px, h * px);
    g.clip();
    g.translate(x * px, (y + h) * px);
    g.scale((w * px) / mw, (-h * px) / mh);
    g.translate(-ox, -oy);
    draw(g);
    g.restore();
  };
  const [sy, sh] = LAYOUT.side, [ty, th] = LAYOUT.top, [ey, eh] = LAYOUT.ends;
  /** x is z in the car, y is height. */
  const side = (g: G, draw: (g: G) => void) => frame(g, 0, sy, 1, sh, z0, 0, L, H, draw);
  /** x is z in the car, y is the distance from the middle. */
  const top = (g: G, draw: (g: G) => void) => frame(g, 0, ty, 1, th, z0, 0, L, W / 2, draw);
  /** x is across the car, seen with +x to the right, y is height. */
  const front = (g: G, draw: (g: G) => void) => frame(g, 0, ey, 0.5, eh, -W / 2, 0, W, H, draw);
  const rear = (g: G, draw: (g: G) => void) => frame(g, 0.5, ey, 0.5, eh, -W / 2, 0, W, H, draw);
  const both = (g: G, draw: (g: G) => void) => {
    draw(g);
    g.save();
    g.scale(-1, 1);
    draw(g);
    g.restore();
  };
  const words = (g: G, text: string, x: number, y: number, h: number, style: string, family = '800', wide = 1) => {
    g.save();
    g.translate(x, y);
    g.scale(h * wide, -h);
    g.font = `${family} 1px Overpass, "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = style;
    g.fillText(text, 0, 0.05);
    g.restore();
  };

  const car = L < 7;
  const box1 = shape.livery === 'coach' || shape.livery === 'cityBus' || shape.livery === 'freight';
  const span = (from: number, to: number, steps: number, at: (t: number) => number): P[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = from + ((to - from) * i) / steps;
      return [lines.z(t), at(t)];
    });

  // --- Sides ---
  side(m, (g) => {
    // Less light reaches the lower doors
    for (let i = 0; i < 40; i++) {
      const t = i / 40;
      const floor = lines.floor(t), belt = lines.belt(t);
      const wash = g.createLinearGradient(0, floor, 0, belt);
      wash.addColorStop(0, shade(0.42));
      wash.addColorStop(0.35, shade(0.1));
      wash.addColorStop(0.7, shade(0));
      g.fillStyle = wash;
      g.fillRect(lines.z(t), 0, L / 40 + 0.002, belt);
    }
    // Sills
    const sill = car ? (shape.sport ? 0.075 : 0.055) : 0.1;
    fill(g, [...span(0.1, 0.9, 30, (t) => lines.floor(t) + sill), ...span(0.9, 0.1, 4, () => 0)], PLASTIC);

    // Glass, with dark rubber around it
    const { windows } = shape;
    if (windows.length) {
      const lower = (t: number) => lines.belt(t) + (box1 ? 0.04 : 0.028);
      const upper = (t: number) => lines.rail(t) - (box1 ? H * 0.1 : 0.012);
      const pane = (a: number, b: number): P[] => {
        const low = span(a, b, 24, lower), high = span(b, a, 24, (t) => Math.max(lower(t) + 0.004, upper(t)));
        return [...low, ...high];
      };
      const first = windows[0][0], last = windows[windows.length - 1][1];
      if (!box1) {
        fill(g, pane(first, last), PLASTIC, 0.045);
        if (!shape.sport && car) line(g, span(first, last, 30, (t) => lines.belt(t) + 0.004), CHROME, 0.014);
      } else fill(g, pane(first, last), PLASTIC, 0.06);
      for (const [a, b] of windows) fill(g, pane(a + 0.004, b - 0.004), GLASS, 0.012);
      if (shape.midEngine) {
        // Air for the engine, behind the doors
        const t = shape.doors[shape.doors.length - 1] + 0.012;
        const z = lines.z(t), y = lines.belt(t);
        fill(g, [[z, y - 0.06], [z + 0.34, y - 0.02], [z + 0.3, y - 0.16], [z + 0.05, y - 0.3]], PLASTIC, 0.03);
      }
    }

    // Doors
    const { doors } = shape;
    const gap = (points: readonly P[]) => {
      line(g, points, shade(0.3), 0.022);
      line(g, points, 'rgba(255,0,0,.92)', car ? 0.0075 : 0.012);
    };
    const arch = lines.arch;
    const inArch = (z: number, y: number) => body.axles.some((a) => Math.hypot(z - a.z, y - body.wheelRadius) < arch + 0.04);
    doors.forEach((t, i) => {
      const down: P[] = [];
      for (let s = 0; s <= 24; s++) {
        const u = s / 24;
        const y = lines.belt(t) + 0.02 + (lines.floor(t) + sill - lines.belt(t)) * u;
        let z = lines.z(t) + (i === 0 ? 0.02 * Math.sin(u * 3) : 0.035 * Math.sin(u * 2.6));
        while (inArch(z, y)) z += z > body.axles[0].z && i < doors.length - 1 ? 0.01 : -0.01;
        down.push([z, y]);
      }
      gap(down);
    });
    if (doors.length > 1 && !box1) {
      gap(span(doors[0], doors[doors.length - 1], 12, (t) => lines.floor(t) + sill + 0.012));
      for (let i = 1; i < doors.length; i++) {
        const z = lines.z(doors[i]) - 0.2, y = lines.belt(doors[i]) - (car ? 0.085 : 0.14);
        box(g, z, y - 0.016, 0.145, 0.034, shade(0.75), 0.015);
        box(g, z + 0.006, y - 0.004, 0.133, 0.02, shape.sport ? 'rgb(255,0,235)' : CHROME, 0.01);
      }
    }
    // Fuel flap
    if (car && shape.exhausts > 0) {
      const z = lines.z(0.835), y = lines.belt(0.835) - 0.13;
      g.beginPath();
      g.roundRect(z - 0.075, y - 0.075, 0.15, 0.15, 0.03);
      g.strokeStyle = 'rgba(255,0,0,.8)';
      g.lineWidth = 0.006;
      g.stroke();
    }
    if (shape.bed) {
      gap([[lines.z(0.602), lines.belt(0.602)], [lines.z(0.6), lines.floor(0.6) + sill]]);
      line(g, span(0.61, 0.985, 6, (t) => lines.belt(t) - 0.012), PLASTIC, 0.03);
    }
    // The bumpers are separate pieces
    if (car) {
      const last = body.axles[body.axles.length - 1].z;
      const y0 = H * (shape.headAt - 0.02), y1 = H * (shape.tailAt - 0.06);
      const meet = (y: number) => Math.sqrt(Math.max(0, (arch + 0.012) ** 2 - (y - body.wheelRadius) ** 2));
      const low = (y: number) => Math.min(y, body.wheelRadius + arch * 0.72);
      gap([[z0 + shape.headWrap - 0.04, y0], [body.axles[0].z - meet(low(y0) - 0.03) + 0.004, low(y0) - 0.03]]);
      gap([[z1 - shape.tailWrap + 0.02, y1], [last + meet(low(y1) - 0.03) - 0.004, low(y1) - 0.03]]);
      const archTop = (axle: number, from: number, to: number) => {
        g.beginPath();
        g.arc(axle, body.wheelRadius, arch + 0.012, from, to);
        g.strokeStyle = shape.sport ? shade(0.65) : 'rgba(255,0,20,.75)';
        g.lineWidth = 0.02;
        g.stroke();
      };
      for (const axle of body.axles) archTop(axle.z, -0.3, Math.PI + 0.3);
    }
    if (box1) {
      for (const [a, b, y] of shape.livery === 'coach' ? [[0.32, 0.44, 0.06], [0.45, 0.57, 0.06], [0.58, 0.7, 0.06], [0.82, 0.97, 0.06]] : []) {
        g.strokeStyle = 'rgba(255,0,20,.8)';
        g.lineWidth = 0.014;
        g.strokeRect(lines.z(a), lines.floor(0.5) + y, (b - a) * L, lines.belt(0.5) - lines.floor(0.5) - 0.24);
      }
    }
  });
  if (car) {
    side(l, (g) => {
      box(g, lines.z(0.115), H * (shape.headAt - 0.045), 0.1, 0.022, AMBER(0.5));
      box(g, lines.z(0.895), H * (shape.tailAt - 0.11), 0.1, 0.022, RED(0.4));
    });
    side(m, (g) => {
      box(g, lines.z(0.115) - 0.004, H * (shape.headAt - 0.045) - 0.004, 0.108, 0.03, LENS);
      box(g, lines.z(0.895) - 0.004, H * (shape.tailAt - 0.11) - 0.004, 0.108, 0.03, LENS);
    });
  }

  // --- Bonnet, roof and boot, as seen from above; only one half is drawn ---
  top(m, (g) => {
    const [cowl, brow, crown, deck] = shape.cabin;
    const edge = (t: number, inset: number) => Math.max(0.05, lines.roofHalf(t) - inset);
    const pane = (a: number, b: number, inset: number): P[] => [[lines.z(a), 0], ...span(a, b, 16, (t) => edge(t, inset)), [lines.z(b), 0]];
    if (!box1) {
      fill(g, pane(cowl, brow, -0.01), PLASTIC, 0.03);
      fill(g, pane(cowl + 0.008, brow - 0.004, 0.025), GLASS, 0.012);
      // Wipers rest at its foot
      line(g, [[lines.z(cowl + 0.012), 0.03], [lines.z(cowl + 0.03), edge(cowl, 0.12)]], PLASTIC, 0.016);
      const tailgate = shape.bed || !car || crown > 1 ? 0 : 1;
      if (tailgate) {
        fill(g, pane(crown, deck, 0.0), PLASTIC, 0.02);
        fill(g, pane(crown + 0.008, deck - 0.008, 0.04), GLASS, 0.012);
        for (let i = 1; i < 9; i++) {
          const t = crown + 0.02 + ((deck - crown - 0.04) * i) / 9;
          line(g, [[lines.z(t), 0], [lines.z(t), edge(t, 0.12)]], 'rgba(0,150,40,.5)', 0.004);
        }
      } else if (shape.bed) {
        fill(g, pane(crown + 0.006, deck - 0.004, 0.05), GLASS, 0.01);
      }
    }
    const gap = (points: readonly P[]) => {
      line(g, points, shade(0.28), 0.022);
      line(g, points, 'rgba(255,0,0,.92)', 0.0075);
    };
    if (car) {
      // The bonnet's edges and two folds that run into the pillars
      const hoodEnd = cowl - 0.012;
      const bonnet = (t: number) => lines.half(t) * 0.83;
      gap([[lines.z(0.055), 0], ...span(0.06, 0.1, 6, (t) => bonnet(t) * smoothstep(0.045, 0.1, t)), ...span(0.105, hoodEnd, 14, bonnet)]);
      const fold = span(0.07, hoodEnd, 14, (t) => lines.half(t) * (0.42 + 0.2 * (t / hoodEnd)));
      line(g, fold, shade(0.16), 0.05);
      line(g, fold.map(([z, x]): P => [z, x + 0.028]), 'rgba(255,0,255,.8)', 0.018);
      fill(g, [[lines.z(cowl - 0.012), 0], [lines.z(cowl - 0.012), bonnet(cowl)], [lines.z(cowl + 0.006), bonnet(cowl)], [lines.z(cowl + 0.006), 0]], PLASTIC);
      if (shape.sport && !shape.midEngine) {
        for (let i = 0; i < 4; i++) line(g, [[lines.z(0.145) + i * 0.05, 0.27 + i * 0.008], [lines.z(0.145) + 0.03 + i * 0.05, 0.42 + i * 0.008]], PLASTIC, 0.022);
      }
      if (shape.midEngine) {
        fill(g, [[lines.z(0.1), 0.2], [lines.z(0.112), 0.18], [lines.z(0.128), 0.46], [lines.z(0.112), 0.5]], PLASTIC, 0.02);
        // Slats over the engine
        for (let i = 0; i < 5; i++) {
          const t = crown + (deck - crown) * (0.2 + i * 0.17);
          fill(g, [[lines.z(t), 0], [lines.z(t), edge(t, 0.1)], [lines.z(t + 0.02), edge(t, 0.09)], [lines.z(t + 0.02), 0]], MESH);
        }
      } else if (!shape.bed && deck < 0.95) {
        gap([[lines.z(deck + 0.014), 0], [lines.z(deck + 0.016), lines.half(deck) * 0.8], ...span(deck + 0.03, 0.985, 6, (t) => lines.half(t) * 0.83)]);
      }
      if (shape.sport) {
        fill(g, [[lines.z(brow + 0.02), 0], ...span(brow + 0.02, crown - 0.015, 10, (t) => edge(t, 0.07)), [lines.z(crown - 0.015), 0]], LENS, 0.02);
      } else {
        line(g, span(brow, crown, 10, (t) => edge(t, 0.035)), PLASTIC, 0.018);
      }
      if (shape.bed) {
        const [a, b] = shape.bed;
        fill(g, [[lines.z(a), 0], ...span(a, b, 4, (t) => lines.half(t) - 0.1), [lines.z(b), 0]], PLASTIC, 0.02);
        for (const u of [0.33, 0.66]) line(g, [[lines.z(a + (b - a) * u), 0], [lines.z(a + (b - a) * u), lines.half(0.8) - 0.12]], 'rgb(0,0,44)', 0.02);
      }
    }
    if (!car && !box1) {
      for (let i = 0; i < 9; i++) line(g, [[lines.z(brow + 0.06 + i * 0.072), 0], [lines.z(brow + 0.06 + i * 0.072), W / 2]], shade(0.25), 0.03);
    }
  });

  // --- Nose ---
  const hw = W / 2;
  const yh = shape.headAt * H;
  const lens = (points: readonly P[], round = 0.02) => front(m, (g) => both(g, () => fill(g, points, LENS, round)));
  const projector = (x: number, y: number, r: number, v = 1) => front(l, (g) => both(g, () => {
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, WHITE(v));
    glow.addColorStop(0.55, WHITE(v * 0.8));
    glow.addColorStop(0.72, WHITE(v * 0.18));
    glow.addColorStop(1, WHITE(v * 0.3));
    disc(g, x, y, r, glow);
  }));
  const strip = (points: readonly P[], width: number, v: number, amber = false) =>
    front(l, (g) => both(g, () => line(g, points, amber ? AMBER(v) : WHITE(v), width)));
  switch (shape.head) {
    case 'sweep':
      lens([[hw * 0.5, yh - 0.035], [hw * 0.56, yh + 0.045], [hw * 1.02, yh + 0.1], [hw * 1.02, yh - 0.02], [hw * 0.74, yh - 0.055]]);
      projector(hw * 0.64, yh + 0.008, 0.042);
      projector(hw * 0.79, yh + 0.025, 0.046);
      strip([[hw * 0.53, yh - 0.03], [hw * 0.74, yh - 0.048], [hw, yh - 0.012]], 0.014, 0.75);
      strip([[hw * 0.92, yh + 0.055], [hw * 1.01, yh + 0.06]], 0.035, 0.8, true);
      break;
    case 'slim':
      lens([[hw * 0.46, yh - 0.028], [hw * 0.48, yh + 0.026], [hw * 1.02, yh + 0.062], [hw * 1.02, yh - 0.006], [hw * 0.72, yh - 0.04]], 0.014);
      for (const [x, y] of [[0.58, 0], [0.7, 0.004], [0.82, 0.012]]) projector(hw * x, yh + y, 0.026);
      strip([[hw * 0.47, yh + 0.024], [hw * 0.99, yh + 0.06]], 0.011, 0.8);
      strip([[hw * 0.9, yh + 0.024], [hw, yh + 0.03]], 0.022, 0.8, true);
      break;
    case 'round':
      front(m, (g) => both(g, () => {
        g.save();
        g.translate(hw * 0.76, yh + 0.015);
        g.scale(1.05, 1);
        disc(g, 0, 0, 0.122, LENS);
        g.restore();
      }));
      projector(hw * 0.76, yh + 0.015, 0.062);
      front(l, (g) => both(g, () => {
        g.beginPath();
        g.arc(hw * 0.76, yh + 0.015, 0.1, 0, 7);
        g.strokeStyle = WHITE(0.7);
        g.lineWidth = 0.013;
        g.stroke();
      }));
      strip([[hw * 0.68, yh - 0.17], [hw * 0.86, yh - 0.165]], 0.03, 0.8, true);
      front(m, (g) => both(g, () => line(g, [[hw * 0.68, yh - 0.17], [hw * 0.86, yh - 0.165]], LENS, 0.045)));
      break;
    case 'quad':
      front(m, (g) => {
        fill(g, [[-hw * 0.9, yh - 0.085], [-hw * 0.93, yh + 0.085], [hw * 0.93, yh + 0.085], [hw * 0.9, yh - 0.085]], PLASTIC, 0.02);
        for (let x = -hw * 0.42; x <= hw * 0.42; x += 0.035) line(g, [[x, yh - 0.075], [x, yh + 0.075]], MESH, 0.008);
      });
      for (const x of [0.57, 0.78]) {
        front(m, (g) => both(g, () => disc(g, hw * x, yh, 0.075, LENS)));
        projector(hw * x, yh, 0.066, x > 0.6 ? 1 : 0.8);
      }
      strip([[hw * 0.6, yh - 0.16], [hw * 0.82, yh - 0.16]], 0.035, 0.8, true);
      front(m, (g) => both(g, () => line(g, [[hw * 0.6, yh - 0.16], [hw * 0.82, yh - 0.16]], LENS, 0.05)));
      break;
    case 'blade':
      lens([[hw * 0.52, yh - 0.03], [hw * 0.6, yh + 0.012], [hw * 1.02, yh + 0.085], [hw * 1.02, yh + 0.02], [hw * 0.8, yh - 0.035]], 0.012);
      for (const [x, y] of [[0.64, -0.004], [0.74, 0.014], [0.84, 0.036]]) projector(hw * x, yh + y, 0.021);
      strip([[hw * 0.52, yh - 0.03], [hw * 0.8, yh - 0.033], [hw * 1.0, yh + 0.022]], 0.012, 0.85);
      strip([[hw * 0.92, yh + 0.055], [hw, yh + 0.066]], 0.02, 0.8, true);
      break;
    case 'block': {
      const h = car ? 0.072 : 0.12;
      const inner = car ? 0.6 : 0.62;
      lens([[hw * inner, yh - h], [hw * inner, yh + h], [hw * 1.02, yh + h * 0.9], [hw * 1.02, yh - h * 0.85]]);
      projector(hw * (inner + 0.11), yh + h * 0.08, h * 0.72);
      projector(hw * (inner + 0.255), yh + h * 0.08, h * 0.6, 0.7);
      strip([[hw * inner, yh - h * 0.82], [hw * 0.98, yh - h * 0.78]], h * 0.2, 0.7);
      strip([[hw * 0.945, yh - h * 0.35], [hw * 0.945, yh + h * 0.55]], 0.04, 0.85, true);
      break;
    }
    case 'hide':
      break;
  }

  front(m, (g) => {
    const low = lines.floor(0) - 0.06;
    const mesh = (x0: number, x1: number, y0: number, y1: number, step: number) => {
      g.save();
      g.beginPath();
      g.rect(x0, y0, x1 - x0, y1 - y0);
      g.clip();
      for (let y = y0; y < y1 + step; y += step) {
        for (let x = x0 - step; x < x1 + step; x += step * 1.7) {
          for (const [ox, oy] of [[0, 0], [step * 0.85, step * 0.5]]) {
            g.beginPath();
            for (let i = 0; i < 6; i++) g.lineTo(x + ox + Math.cos(i * 1.047) * step * 0.5, y + oy + Math.sin(i * 1.047) * step * 0.5);
            g.closePath();
            g.strokeStyle = 'rgb(0,0,74)';
            g.lineWidth = step * 0.14;
            g.stroke();
          }
        }
      }
      g.restore();
    };
    const intake = (points: P[], step = 0.045) => {
      fill(g, points, PLASTIC, 0.025);
      const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
      g.save();
      path(g, points);
      g.clip();
      mesh(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), step);
      g.restore();
    };
    const mirrored = (points: P[]) => [...points, ...[...points].reverse().map(([x, y]): P => [-x, y])];
    if (box1) {
      const freight = shape.livery === 'freight';
      const y0 = freight ? 0.565 * H : 0.4 * H, y1 = freight ? 0.8 * H : 0.8 * H;
      fill(g, mirrored([[hw * 0.93, y0], [hw * 0.9, y1]]), PLASTIC, 0.1);
      fill(g, mirrored([[hw * 0.9, y0 + 0.05], [hw * 0.87, y1 - 0.03]]), GLASS, 0.06);
      for (const x of [-0.6, 0.12]) line(g, [[hw * x, y0 + 0.07], [hw * (x + 0.5), y0 + 0.2]], PLASTIC, 0.026);
      if (freight) {
        fill(g, mirrored([[hw * 0.62, H * 0.27], [hw * 0.66, H * 0.51]]), PLASTIC, 0.05);
        for (let i = 0; i < 6; i++) line(g, [[-hw * 0.62, H * (0.295 + i * 0.038)], [hw * 0.62, H * (0.295 + i * 0.038)]], SATIN, 0.028);
        intake(mirrored([[hw * 0.5, low], [hw * 0.55, H * 0.17]]), 0.07);
      } else {
        fill(g, mirrored([[hw * 0.6, H * 0.84], [hw * 0.6, H * 0.93]]), LENS, 0.03);
        intake(mirrored([[hw * 0.5, low], [hw * 0.55, H * 0.13]]), 0.07);
      }
      return;
    }
    const lipY = lines.floor(0) + 0.05;
    const mouth = Math.max(lipY + 0.05, yh - H * 0.16);
    if (car) {
      switch (shape.grille) {
        case 'wide':
          intake(mirrored([[hw * 0.38, yh - 0.05], [hw * 0.43, yh + 0.03]]), 0.035);
          for (let i = 0; i < 4; i++) line(g, [[-hw * 0.4, yh - 0.045 + i * 0.024], [hw * 0.4, yh - 0.045 + i * 0.024]], SATIN, 0.007);
          line(g, [[-hw * 0.42, yh + 0.038], [hw * 0.42, yh + 0.038]], CHROME, 0.012);
          intake(mirrored([[hw * 0.5, lipY + 0.02], [hw * 0.58, mouth - 0.03]]));
          break;
        case 'kidney':
          for (const s of [-1, 1]) {
            const shapeOf = (o: number): P[] => [[s * (hw * 0.035 - o), yh - 0.085 - o], [s * (hw * 0.035 - o), yh + 0.035 + o], [s * (hw * 0.3 + o), yh + 0.028 + o], [s * (hw * 0.32 + o), yh - 0.055 - o], [s * (hw * 0.26 + o), yh - 0.09 - o]];
            fill(g, shapeOf(0.004), CHROME, 0.022);
            fill(g, shapeOf(-0.004), PLASTIC, 0.012);
            for (let i = 1; i < 9; i++) line(g, [[s * hw * (0.035 + i * 0.031), yh - 0.08], [s * hw * (0.035 + i * 0.031), yh + 0.026]], SATIN, 0.006);
          }
          intake(mirrored([[hw * 0.42, lipY + 0.02], [hw * 0.36, mouth - 0.02]]));
          both(g, () => intake([[hw * 0.56, lipY + 0.03], [hw * 0.6, mouth + 0.02], [hw * 0.86, mouth + 0.05], [hw * 0.8, lipY + 0.05]]));
          break;
        case 'hex':
          intake(mirrored([[hw * 0.36, yh - 0.17], [hw * 0.46, yh - 0.07], [hw * 0.38, yh + 0.035]]), 0.04);
          line(g, mirrored([[hw * 0.36, yh - 0.17], [hw * 0.46, yh - 0.07], [hw * 0.38, yh + 0.035]]).concat([[hw * 0.36, yh - 0.17]]), shape.sport ? LENS : CHROME, 0.016);
          both(g, () => intake([[hw * 0.56, lipY + 0.03], [hw * 0.6, mouth + 0.03], [hw * 0.88, mouth + 0.05], [hw * 0.82, lipY + 0.05]]));
          break;
        case 'mouth':
          line(g, [[-hw * 0.34, yh - 0.012], [hw * 0.34, yh - 0.012]], PLASTIC, 0.03);
          intake(mirrored([[hw * 0.44, lipY + 0.02], [hw * 0.54, (lipY + mouth) / 2], [hw * 0.46, mouth]]));
          both(g, () => intake([[hw * 0.64, lipY + 0.04], [hw * 0.66, mouth - 0.03], [hw * 0.86, mouth], [hw * 0.84, lipY + 0.06]], 0.035));
          break;
        case 'none':
          if (shape.midEngine) both(g, () => intake([[hw * 0.2, lipY + 0.02], [hw * 0.3, mouth - 0.02], [hw * 0.9, mouth + 0.05], [hw * 0.86, lipY + 0.04]]));
          else intake(mirrored([[hw * 0.6, lipY + 0.015], [hw * 0.66, lipY + 0.1]]));
          break;
        case 'truck':
          intake(mirrored([[hw * 0.52, yh - 0.14], [hw * 0.55, yh + 0.075]]), 0.05);
          line(g, [[-hw * 0.54, yh - 0.03], [hw * 0.54, yh - 0.03]], shape.sport ? LENS : CHROME, 0.075);
          g.strokeStyle = shape.sport ? PLASTIC : CHROME;
          g.lineWidth = 0.022;
          path(g, mirrored([[hw * 0.53, yh - 0.15], [hw * 0.565, yh + 0.085]]));
          g.stroke();
          fill(g, mirrored([[hw * 0.95, lipY + 0.02], [hw * 0.97, yh - 0.2]]), shape.sport ? PLASTIC : CHROME, 0.02);
          intake(mirrored([[hw * 0.4, lipY + 0.06], [hw * 0.42, yh - 0.25]]));
          break;
      }
      // A splitter under it all
      fill(g, mirrored([[hw * 0.97, low], [hw * 0.97, lipY + (shape.sport ? 0.012 : -0.01)]]), PLASTIC);
      line(g, [[-hw * 0.95, yh - H * 0.05 - 0.02], [-hw * 0.6, yh - H * 0.06 - 0.02]], shade(0.4), 0.006);
    } else {
      // The bonnet of a long-nosed truck, or a van
      const truck = shape.grille === 'truck';
      if (truck) {
        const x = hw * 0.42;
        fill(g, mirrored([[x, H * 0.2], [x * 1.02, H * 0.475]]), CHROME, 0.07);
        fill(g, mirrored([[x - 0.03, H * 0.21], [x * 1.02 - 0.03, H * 0.465]]), PLASTIC, 0.03);
        for (let i = -11; i <= 11; i++) line(g, [[(i * x) / 11.8, H * 0.21], [(i * x) / 11.8, H * 0.465]], SATIN, 0.02);
        fill(g, mirrored([[hw, low], [hw, H * 0.17]]), CHROME, 0.03);
      } else {
        intake(mirrored([[hw * 0.5, yh - 0.06], [hw * 0.55, yh + 0.12]]), 0.05);
        fill(g, mirrored([[hw, low], [hw, yh - 0.17]]), PLASTIC);
        intake(mirrored([[hw * 0.5, lipY + 0.06], [hw * 0.55, yh - 0.24]]), 0.05);
      }
    }
  });

  // --- Tail ---
  const yt = shape.tailAt * H;
  const red = (draw: (g: G) => void) => rear(l, (g) => both(g, () => draw(g)));
  const rearLens = (points: readonly P[], round = 0.016) => rear(m, (g) => both(g, () => fill(g, points, LENS, round)));
  const ring = (g: G, x: number, y: number, r: number) => {
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, RED(0.35));
    glow.addColorStop(0.45, RED(0.3));
    glow.addColorStop(0.55, RED(1));
    glow.addColorStop(0.95, RED(0.9));
    glow.addColorStop(1, RED(0.3));
    disc(g, x, y, r, glow);
  };
  switch (shape.tailLamp) {
    case 'bar':
      rear(m, (g) => fill(g, [[-hw * 1.02, yt - 0.04], [-hw * 1.02, yt + 0.055], [hw * 1.02, yt + 0.055], [hw * 1.02, yt - 0.04], [hw * 0.55, yt - 0.012], [-hw * 0.55, yt - 0.012]], LENS, 0.012));
      rear(l, (g) => {
        line(g, [[-hw * 1.02, yt + 0.036], [hw * 1.02, yt + 0.036]], RED(0.75), 0.02);
        both(g, () => {
          fill(g, [[hw * 0.62, yt - 0.008], [hw * 0.62, yt + 0.018], [hw * 1.02, yt + 0.018], [hw * 1.02, yt - 0.03]], RED(1), 0.006);
          fill(g, [[hw * 0.6, yt - 0.018], [hw * 0.6, yt - 0.03], [hw * 0.98, yt - 0.052], [hw * 0.98, yt - 0.036]], AMBER(0.8));
        });
      });
      rear(m, (g) => both(g, () => line(g, [[hw * 0.6, yt - 0.024], [hw * 0.98, yt - 0.046]], LENS, 0.024)));
      break;
    case 'slim':
      rearLens([[hw * 0.42, yt - 0.018], [hw * 0.42, yt + 0.03], [hw * 1.02, yt + 0.062], [hw * 1.02, yt - 0.035]], 0.012);
      red((g) => {
        line(g, [[hw * 0.44, yt + 0.024], [hw * 1.0, yt + 0.054], [hw * 1.02, yt - 0.02]], RED(1), 0.016);
        for (let i = 0; i < 5; i++) fill(g, [[hw * (0.48 + i * 0.09), yt - 0.012], [hw * (0.5 + i * 0.09), yt + 0.014], [hw * (0.555 + i * 0.09), yt + 0.018], [hw * (0.535 + i * 0.09), yt - 0.014]], RED(0.8));
        line(g, [[hw * 0.94, yt - 0.018], [hw * 1.0, yt - 0.018]], AMBER(0.9), 0.02);
      });
      break;
    case 'round':
      for (const x of [0.58, 0.8]) {
        rear(m, (g) => both(g, () => disc(g, hw * x, yt, 0.085, LENS)));
        red((g) => ring(g, hw * x, yt, 0.076));
      }
      red((g) => disc(g, hw * 0.58, yt, 0.028, AMBER(0.9)));
      break;
    case 'three':
      rear(m, (g) => fill(g, [[-hw * 0.92, yt - 0.075], [-hw * 0.92, yt + 0.07], [hw * 0.92, yt + 0.07], [hw * 0.92, yt - 0.075]], PLASTIC, 0.02));
      for (const [i, x] of [0.46, 0.62, 0.78].entries()) {
        rearLens([[hw * x, yt - 0.06], [hw * x, yt + 0.055], [hw * (x + 0.12), yt + 0.055], [hw * (x + 0.12), yt - 0.06]], 0.006);
        red((g) => fill(g, [[hw * x + 0.008, yt - 0.05], [hw * x + 0.008, yt + 0.045], [hw * (x + 0.12) - 0.008, yt + 0.045], [hw * (x + 0.12) - 0.008, yt - 0.05]], i === 0 ? AMBER(0.7) : RED(0.95), 0.004));
      }
      break;
    case 'block':
      rearLens([[hw * 0.6, yt - 0.06], [hw * 0.6, yt + 0.06], [hw * 1.02, yt + 0.06], [hw * 1.02, yt - 0.07]]);
      red((g) => {
        fill(g, [[hw * 0.62, yt + 0.004], [hw * 0.62, yt + 0.052], [hw * 1.02, yt + 0.052], [hw * 1.02, yt + 0.004]], RED(0.95));
        fill(g, [[hw * 0.8, yt - 0.055], [hw * 0.8, yt - 0.008], [hw * 1.02, yt - 0.008], [hw * 1.02, yt - 0.06]], AMBER(0.85));
      });
      break;
    case 'upright': {
      const h = car ? 0.13 : 0.24;
      const x0 = car ? 0.79 : 0.86;
      rearLens([[hw * x0, yt - h], [hw * (x0 - 0.02), yt + h], [hw * 1.02, yt + h * 1.1], [hw * 1.02, yt - h]]);
      red((g) => {
        fill(g, [[hw * x0 + 0.012, yt + h * 0.1], [hw * x0, yt + h * 0.92], [hw * 1.02, yt + h * 0.98], [hw * 1.02, yt + h * 0.1]], RED(0.95));
        fill(g, [[hw * x0 + 0.012, yt - h * 0.4], [hw * x0 + 0.012, yt - h * 0.02], [hw * 1.02, yt - h * 0.02], [hw * 1.02, yt - h * 0.4]], AMBER(0.85));
      });
      break;
    }
  }
  const crown = shape.cabin[2];
  rear(m, (g) => {
    const low = lines.floor(1);
    if (!car || shape.cabin[2] > 1) {
      if (!box1) {
        // The two back doors of a van
        line(g, [[0, H * 0.14], [0, H * 0.96]], 'rgba(255,0,0,.9)', 0.02);
        both(g, () => {
          fill(g, [[hw * 0.1, H * 0.56], [hw * 0.12, H * 0.84], [hw * 0.7, H * 0.84], [hw * 0.74, H * 0.56]], PLASTIC, 0.05);
          fill(g, [[hw * 0.12, H * 0.57], [hw * 0.14, H * 0.83], [hw * 0.68, H * 0.83], [hw * 0.72, H * 0.57]], GLASS, 0.02);
        });
        fill(g, [[-hw, 0], [-hw, H * 0.17], [hw, H * 0.17], [hw, 0]], PLASTIC);
      } else if (shape.livery === 'coach' || shape.livery === 'cityBus') {
        fill(g, [[-hw * 0.82, H * 0.52], [-hw * 0.78, H * 0.86], [hw * 0.78, H * 0.86], [hw * 0.82, H * 0.52]], PLASTIC, 0.1);
        fill(g, [[-hw * 0.79, H * 0.54], [-hw * 0.75, H * 0.85], [hw * 0.75, H * 0.85], [hw * 0.79, H * 0.54]], GLASS, 0.05);
        for (let i = 0; i < 7; i++) line(g, [[-hw * 0.6, H * (0.2 + i * 0.028)], [hw * 0.6, H * (0.2 + i * 0.028)]], PLASTIC, 0.04);
      }
      return;
    }
    const skirt = low + (shape.sport ? 0.11 : 0.06);
    fill(g, [[-hw * 0.78, 0], [-hw * 0.72, skirt], [hw * 0.72, skirt], [hw * 0.78, 0]], PLASTIC, 0.02);
    if (shape.sport) {
      for (const x of [-0.45, -0.22, 0, 0.22, 0.45]) line(g, [[hw * x, low - 0.05], [hw * x, skirt - 0.02]], MESH, 0.018);
    }
    // The gap round the boot lid or tailgate, and a hollow for the number plate
    const lid = [[-hw * 0.6, yt - 0.02], [-hw * 0.52, H * 0.37], [hw * 0.52, H * 0.37], [hw * 0.6, yt - 0.02]] as P[];
    if (!shape.midEngine) line(g, lid, 'rgba(255,0,0,.8)', 0.007);
    else fill(g, [[-hw * 0.7, yt - 0.17], [-hw * 0.78, yt - 0.06], [hw * 0.78, yt - 0.06], [hw * 0.7, yt - 0.17]], MESH, 0.02);
    const px = plateY();
    fill(g, [[-0.29, px - 0.08], [-0.31, px + 0.085], [0.31, px + 0.085], [0.29, px - 0.08]], shade(0.62), 0.02);
  });
  // Lamps for reversing, low in the bumper, and a third brake lamp over the rear window
  if (car) {
    rear(l, (g) => both(g, () => line(g, [[hw * 0.74, lines.floor(1) + 0.09], [hw * 0.9, lines.floor(1) + 0.095]], RED(0.5), 0.026)));
    rear(m, (g) => both(g, () => line(g, [[hw * 0.74, lines.floor(1) + 0.09], [hw * 0.9, lines.floor(1) + 0.095]], LENS, 0.034)));
    if (!shape.bed) {
      top(l, (g) => fill(g, [[lines.z(crown + 0.012), 0], [lines.z(crown + 0.012), 0.15], [lines.z(crown + 0.018), 0.15], [lines.z(crown + 0.018), 0]], RED(0.95)));
    }
  }

  function plateY() {
    if (shape.midEngine) return lines.floor(1) + 0.17;
    return Math.min(yt - 0.15, Math.max(lines.floor(1) + 0.22, H * 0.42));
  }

  // --- Number plates, badges and liveries ---
  const plate = (g: G, y: number, text: string) => {
    box(g, -0.26, y - 0.056, 0.52, 0.112, '#e9ecec', 0.012);
    box(g, -0.256, y - 0.052, 0.045, 0.104, '#1d4fa3', 0.008);
    words(g, text, 0.022, y, 0.092, '#15181c', '700', 0.76);
    words(g, 'TR', -0.2335, y - 0.028, 0.034, '#e9ecec', '700', 0.9);
  };
  const number = plateNumber(body.id);
  if (!box1 || shape.livery !== 'freight') {
    rear(k, (g) => plate(g, car ? plateY() : H * 0.21, number));
    if (car && shape.grille !== 'none') front(k, (g) => plate(g, lines.floor(0) + 0.14, number));
  }
  const badge = (g: G, y: number, r: number) => {
    disc(g, 0, y, r, '#c9d0d4');
    disc(g, 0, y, r * 0.8, '#12171c');
    line(g, [[-r * 0.5, y - r * 0.35], [0, y + r * 0.5], [r * 0.5, y - r * 0.35]], '#dfe5e8', r * 0.22);
  };
  if (!shape.livery || shape.livery === 'taxi') {
    front(k, (g) => badge(g, shape.grille === 'kidney' ? yh + 0.085 : car ? yh - 0.005 : yh + 0.03, car ? 0.042 : 0.08));
    if (car) rear(k, (g) => badge(g, yt + (shape.tailLamp === 'bar' ? -0.045 : 0.0), 0.036));
  }
  /** Both sides of the car; writing must not come out mirrored on the right. */
  const sides = (draw: (g: G, write: (text: string, z: number, y: number, h: number, style: string, weight?: string, wide?: number) => void) => void) => {
    side(k, (g) => draw(g, (text, z, y, h, style, weight, wide) => words(g, text, z, y, h, style, weight, wide)));
    frame(k, 0, ty, 1, th, z0, 0, L, H, (g) => draw(g, (text, z, y, h, style, weight, wide) => {
      g.save();
      g.translate(z, 0);
      g.scale(-1, 1);
      words(g, text, 0, y, h, style, weight, wide);
      g.restore();
    }));
  };
  if (shape.livery === 'police') {
    sides((g, write) => {
      const [d0, , d2] = shape.doors;
      const y0 = 0, y1 = H * 0.68;
      box(g, lines.z(d0), y0, lines.z(d2 + 0.03) - lines.z(d0), y1, '#eef1f3', 0);
      write('POLİS', lines.z(0.5), H * 0.5, 0.21, '#10151c', '800', 1.15);
      write('TRAFİK', lines.z(0.5), H * 0.385, 0.066, '#1d4fa3', '700', 1.1);
      write('112', lines.z(0.865), H * 0.57, 0.1, '#eef1f3', '800');
    });
    rear(k, (g) => words(g, 'POLİS', 0, yt - 0.055, 0.075, '#eef1f3', '800', 1.2));
  } else if (shape.livery === 'taxi') {
    sides((g, write) => {
      const y = H * 0.485, s = 0.05;
      for (let i = 0; i < 38; i++) for (const row of [0, 1]) if ((i + row) % 2) box(g, lines.z(0.29) + i * s, y + row * s, s, s, '#15171a', 0);
      write('TAKSİ', lines.z(0.4), H * 0.4, 0.09, '#15171a', '800', 1.1);
      write('24 h', lines.z(0.62), H * 0.4, 0.09, '#15171a', '800', 1.1);
    });
  } else if (shape.livery === 'coach') {
    sides((g, write) => {
      const wave = (y: number, h: number, color: string) => fill(g, [
        ...span(0, 1, 40, (t) => H * y + Math.sin(t * 5 + y * 9) * 0.16 + t * 0.35), ...span(1, 0, 40, (t) => H * (y - h) + Math.sin(t * 5.4 + y * 9) * 0.2 + t * 0.2)
      ], color);
      wave(0.24, 0.05, 'rgba(255,255,255,.85)');
      wave(0.3, 0.025, 'rgba(242,176,52,.95)');
      write('Halcyon Lines', lines.z(0.56), H * 0.36, 0.34, 'rgba(255,255,255,.95)', '800');
    });
    front(k, (g) => words(g, 'EXPRESS 101', 0, H * 0.885, 0.2, '#ffb52e', '700'));
  }

  const route = lineOf(body.id);
  if (route) {
    const LED = '#ffb000', { line: name, from, to } = route, tall = H > 3.8, long = L > 15, red = body.id === 'red_bus';
    // Between the decks, or behind the upper edge of the first windows
    const y = tall ? 2.33 : H * 0.75, high = tall ? 0.2 : 0.32, sign = tall ? [0.11, 0.42] : [lines.t(z0 + 1.1), lines.t(z0 + 4.45)];
    const at = (t: number) => lines.z(sign[0] + (sign[1] - sign[0]) * t);
    sides((g, write) => {
      const skirt = tall ? 0.62 : H * 0.2;
      fill(g, [...span(0, 1, 2, () => 0), ...span(1, 0, 2, () => skirt)], '#23272b');
      fill(g, [...span(0, 1, 2, () => skirt), ...span(1, 0, 2, () => skirt + 0.05)], '#e9ecec');
      if (red) fill(g, [[lines.z(0.7), skirt + 0.05], [lines.z(0.86), H * 0.96], [lines.z(0.93), H * 0.96], [lines.z(0.77), skirt + 0.05]], 'rgba(233,236,236,.92)');
      write(name, at(0.15), y, high, LED, '800', name.length > 3 ? 0.95 : 1.05);
      write(`${from} - ${to}`, at(0.65), y, high * 0.62, LED, '700', 0.85);
      if (!tall) write('İETT', lines.z(long ? 0.3 : 0.62), H * 0.285, 0.2, '#ffffff', '800', 1.1);
      else write('İETT', lines.z(0.6), y, 0.24, '#ffffff', '800', 1.1);
      if (red) write('ELEKTRİKLİ', lines.z(0.4), H * 0.285, 0.13, '#ffffff', '700', 1.1);
    });
    side(m, (g) => {
      if (tall) {
        // The windows of the lower deck, between its doors and wheels
        const pane = (a: number, b: number): P[] => [[lines.z(a), 1.22], [lines.z(a), 2.1], [lines.z(b), 2.1], [lines.z(b), 1.22]];
        fill(g, pane(0.012, 0.975), PLASTIC, 0.05);
        for (const [a, b] of [[0.016, 0.085], [0.1, 0.19], [0.2, 0.32], [0.33, 0.45], [0.46, 0.58], [0.59, 0.71], [0.72, 0.84], [0.85, 0.972]]) fill(g, pane(a, b), GLASS, 0.02);
      }
      box(g, at(0), y - high * 0.62, at(1) - at(0), high * 1.24, PLASTIC, 0.02);
    });
    const top = tall ? 2.34 : H * 0.895, tallness = tall ? 0.34 : H * 0.125;
    front(m, (g) => {
      if (tall) fill(g, [[-W * 0.44, 0.98], [-W * 0.455, 2.12], [W * 0.455, 2.12], [W * 0.44, 0.98]], GLASS, 0.06);
      box(g, -W * 0.45, top - tallness / 2, W * 0.9, tallness, PLASTIC, 0.04);
    });
    rear(m, (g) => box(g, -W * 0.3, tall ? 2.14 : H * 0.75, W * 0.6, H * (tall ? 0.085 : 0.115), PLASTIC, 0.03));
    front(k, (g) => {
      words(g, name, -W * 0.27, top, 0.33, LED, '800', name.length > 3 ? 0.9 : 1);
      words(g, from, W * 0.16, top + 0.083, 0.155, LED, '700', from.length > 9 ? 0.82 : 1);
      words(g, to, W * 0.16, top - 0.088, 0.155, LED, '700', to.length > 9 ? 0.82 : 1);
    });
    rear(k, (g) => words(g, name, 0, tall ? 2.315 : H * 0.805, 0.34, LED, '800', 1.05));
  }

  return finishSheets(materialCanvas, lampCanvas, decalCanvas);
}

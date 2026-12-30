import type { Lines } from './bodyGeometry';
import { finishSheets, LAYOUT, plateNumber, type BodySheets } from './bodyPaint';
import { Sketch, type Corner } from './pen';

type G = CanvasRenderingContext2D;

/** Paints a car drawn after a real one: what all cars have in common, then what its own design adds. */
export function paintDesign(lines: Lines, size: number): BodySheets {
  const { body } = lines;
  const { shape, height: H, width: W, z0 } = body;
  const design = shape.design!;
  const L = body.z1 - z0;
  const sheet = (scale: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;
    return canvas;
  };
  const materialCanvas = sheet(1), lampCanvas = sheet(1), decalCanvas = sheet(0.5);
  const m = materialCanvas.getContext('2d')!, l = lampCanvas.getContext('2d')!, k = decalCanvas.getContext('2d')!;
  m.fillStyle = 'rgb(255,0,255)';
  m.fillRect(0, 0, size, size);
  l.fillStyle = '#000';
  l.fillRect(0, 0, size, size);

  const frame = (x: number, y: number, w: number, h: number, ox: number, mw: number, mh: number) => (g: G, draw: (g: G) => void) => {
    const px = g.canvas.width;
    g.save();
    g.beginPath();
    g.rect(x * px, y * px, w * px, h * px);
    g.clip();
    g.translate(x * px, (y + h) * px);
    g.scale((w * px) / mw, (-h * px) / mh);
    g.translate(-ox, 0);
    draw(g);
    g.restore();
  };
  const [sy, sh] = LAYOUT.side, [ty, th] = LAYOUT.top, [ey, eh] = LAYOUT.ends;
  const side = new Sketch(m, l, frame(0, sy, 1, sh, 0, L, H));
  const top = new Sketch(m, l, frame(0, ty, 1, th, 0, L, W / 2));
  const front = new Sketch(m, l, frame(0, ey, 0.5, eh, 0, lines.span, H));
  const rear = new Sketch(m, l, frame(0.5, ey, 0.5, eh, 0, lines.span, H));

  const along = (from: number, to: number, steps: number, at: (t: number) => number): Corner[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const z = from + ((to - from) * i) / steps;
      return [z, at(z / L)];
    });
  const floor = (t: number) => lines.floor(t);

  // --- Sides ---
  for (const [share, alpha] of [[0.5, 0.07], [0.42, 0.06], [0.34, 0.07], [0.27, 0.07], [0.2, 0.08], [0.13, 0.08], [0.07, 0.09]]) {
    side.shade([[0, 0], ...along(0, L, 24, (t) => floor(t) + (lines.belt(t) - floor(t)) * share), [L, 0]], alpha);
  }
  const arch = lines.arch, r = body.wheelRadius;
  const axles = body.axles.slice(0, 2).map(({ z }) => z - z0);
  const clear = (z: number, y: number) => axles.every((a) => Math.hypot(z - a, y - r) > arch + 0.035);
  const doorTop = (z: number) => lines.belt(z / L) + 0.012;
  const sill = (z: number) => floor(z / L) + design.sill;
  design.doors.forEach((points, i) => {
    let line: Corner[];
    if (typeof points === 'number') {
      line = [];
      for (let s = 0; s <= 24; s++) {
        const u = s / 24;
        const y = doorTop(points) + (sill(points) - doorTop(points)) * u;
        let z = points + (i === 0 ? 0.025 * Math.sin(u * 3) : 0.03 * Math.sin(u * 2.6));
        while (!clear(z, y)) z += z > axles[0] + 0.8 ? -0.006 : 0.006;
        line.push([z, y]);
      }
    } else line = [...points];
    side.seam(line);
  });
  const doorAt = (i: number) => {
    const door = design.doors[i];
    return typeof door === 'number' ? door : door[0][0];
  };
  if (design.doors.length > 1) side.seam(along(doorAt(0) + 0.02, doorAt(design.doors.length - 1) - 0.02, 12, (t) => sill(t * L)));
  for (const { z } of body.axles.slice(0, 2)) {
    const arc: Corner[] = Array.from({ length: 33 }, (_, i) => {
      const a = -0.35 + ((Math.PI + 0.7) * i) / 32;
      return [z - z0 + Math.cos(a) * (arch + 0.004), r + Math.sin(a) * (arch + 0.004)];
    });
    side.line(design.archTrim ?? 'gap', arc, design.archTrim ? 0.1 : 0.014);
  }
  // Windows in their black rubber
  if (design.glass.length) {
    for (const pane of design.glass) side.fill('gloss', pane, design.frame ?? 0.05);
    for (const pane of design.glass) side.fill('glass', pane);
  }
  design.handles?.forEach(([z, y, kind = 'body']) => {
    if (kind === 'flush') side.seam([[z, y - 0.014, 0.01], [z, y + 0.014, 0.01], [z + 0.2, y + 0.018, 0.01], [z + 0.2, y - 0.01, 0.01]], 0.004, true);
    else {
      side.shade([[z - 0.02, y - 0.032, 0.02], [z - 0.02, y + 0.024, 0.02], [z + 0.19, y + 0.028, 0.02], [z + 0.19, y - 0.028, 0.02]], 0.55);
      side.fill(kind === 'body' ? 'body' : kind, [[z, y - 0.004, 0.008], [z, y + 0.017, 0.008], [z + 0.165, y + 0.022, 0.008], [z + 0.165, y + 0.001, 0.008]]);
    }
  });

  // --- From above ---
  const [cowl, brow, crown, deck] = shape.cabin;
  const edge = (t: number, inset: number) => Math.max(0.03, lines.roofHalf(t) - inset);
  const pane = (from: number, to: number, inset: number): Corner[] => [[from * L, -0.1], ...along(from * L, to * L, 16, (t) => edge(t, inset)), [to * L, -0.1]];
  const mm = 0.01 / L;
  top.fill('gloss', pane(cowl - mm, brow + mm, -0.03));
  top.fill('glass', pane(cowl + mm * 3, brow - mm, 0.03));
  top.line('black', [[(cowl + mm * 4) * L, -0.05], [(cowl + mm * 6) * L, edge(cowl, 0.14)]], 0.018);
  if (!design.noRearGlass) {
    top.fill('gloss', pane(crown - mm, deck + mm, -0.01));
    top.fill('glass', pane(crown + mm * 2.5, deck - mm * 2.5, 0.05));
  }
  design.paint({ side, top, front, rear });
  // A third brake lamp over the rear window
  if (!design.noRearGlass) top.light('red', [[(crown + mm * 3) * L, 0], [(crown + mm * 3) * L, 0.13], [(crown + mm * 4.5) * L, 0.13], [(crown + mm * 4.5) * L, 0]], 0.95);

  // --- Number plates and writing, on pictures of the whole nose and tail ---
  const whole = (x: number) => frame(x, ey, 0.5, eh, -W / 2, W, H);
  const words = (g: G, text: string, x: number, y: number, h: number, style: string, weight: string, wide: number) => {
    g.save();
    g.translate(x, y);
    g.scale(h * wide, -h);
    g.font = `${weight} 1px Overpass, "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = style;
    g.fillText(text, 0, 0.05);
    g.restore();
  };
  const plate = (g: G, y: number) => {
    const box = (x: number, y2: number, w: number, h: number, style: string, round: number) => {
      g.beginPath();
      g.roundRect(x, y2, w, h, round);
      g.fillStyle = style;
      g.fill();
    };
    box(-0.26, y - 0.056, 0.52, 0.112, '#e9ecec', 0.012);
    box(-0.256, y - 0.052, 0.045, 0.104, '#1d4fa3', 0.008);
    words(g, design.plateText ?? plateNumber(body.id), 0.022, y, 0.092, '#15181c', '700', 0.76);
    words(g, 'TR', -0.2335, y - 0.028, 0.034, '#e9ecec', '700', 0.9);
  };
  const back = (y: number): Corner[] => [[-0.3, y - 0.066, 0.02], [-0.3, y + 0.066, 0.02], [0.274, y + 0.066, 0.02], [0.274, y - 0.066, 0.02]];
  const [plateFront, plateRear] = design.plates;
  if (plateFront !== null) {
    front.fill('black', back(plateFront));
    whole(0)(k, (g) => plate(g, plateFront));
  }
  rear.fill('black', back(plateRear));
  whole(0.5)(k, (g) => plate(g, plateRear));
  for (const { color, points } of design.patches ?? []) {
    for (const y of [sy, ty]) {
      frame(0, y, 1, y === sy ? sh : th, 0, L, H)(k, (g) => {
        g.beginPath();
        points.forEach(([x, up], i) => (i ? g.lineTo(x, up) : g.moveTo(x, up)));
        g.fillStyle = color;
        g.fill();
      });
    }
  }
  for (const { end, text, x, y, h, color = '#c9d0d4', wide = 1, weight = '700' } of design.words ?? []) {
    if (end === 'side') {
      frame(0, sy, 1, sh, 0, L, H)(k, (g) => words(g, text, x, y, h, color, weight, wide));
      frame(0, ty, 1, th, 0, L, H)(k, (g) => {
        g.translate(x, 0);
        g.scale(-1, 1);
        words(g, text, 0, y, h, color, weight, wide);
      });
    } else whole(end === 'front' ? 0 : 0.5)(k, (g) => words(g, text, x, y, h, color, weight, wide));
  }
  return finishSheets(materialCanvas, lampCanvas, decalCanvas);
}

/** [x, y, radius of the rounded corner] in metres. */
export type Corner = readonly [number, number] | readonly [number, number, number];

type G = CanvasRenderingContext2D;

/** What the trim is made of. See `bodyPaint.ts` for what the numbers mean. */
const STUFF = {
  black: 'rgb(0,0,14)', gloss: 'rgb(0,0,92)', mesh: 'rgb(0,0,44)', grey: 'rgb(0,0,66)', satin: 'rgb(0,0,150)', chrome: 'rgb(0,0,232)',
  glass: 'rgb(0,255,0)', body: 'rgb(255,0,255)', gap: 'rgb(255,0,0)'
} as const;
export type Stuff = keyof typeof STUFF;
export type Pattern = 'hex' | 'bars' | 'slats' | 'diamond' | 'grid';
export type Light = 'red' | 'white' | 'amber';

const lamp = (kind: Light, v: number) => {
  const n = Math.round(v * 255);
  return kind === 'red' ? `rgb(${n},0,0)` : kind === 'white' ? `rgb(0,${n},0)` : `rgb(0,0,${n})`;
};

function trace(g: G, points: readonly Corner[], close: boolean) {
  g.beginPath();
  const n = points.length;
  points.forEach(([x, y, r = 0], i) => {
    if (r > 0 && (close || (i > 0 && i < n - 1))) {
      const [x1, y1] = points[(i + 1) % n], [x0, y0] = points[(i + n - 1) % n];
      // Never rounder than half the shorter side
      const most = Math.min(Math.hypot(x1 - x, y1 - y), Math.hypot(x0 - x, y0 - y)) / 2;
      const ax = x0 - x, ay = y0 - y, bx = x1 - x, by = y1 - y;
      const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
      const half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
      const radius = Math.min(r, most * Math.tan(half));
      if (i === 0) g.moveTo(x + (ax / (Math.hypot(ax, ay) || 1)) * most, y + (ay / (Math.hypot(ax, ay) || 1)) * most);
      g.arcTo(x, y, x1, y1, Math.max(0, radius));
    } else if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  if (close) g.closePath();
}

/** One picture of a car: a side, the top, the nose or the tail. Units are metres, and up is up. */
export class Sketch {
  constructor(
    private readonly material: G, private readonly lamps: G,
    private readonly frame: (g: G, draw: (g: G) => void) => void
  ) {}

  private draw(g: G, points: readonly Corner[], style: string, edge = 0) {
    this.frame(g, () => {
      trace(g, points, true);
      g.fillStyle = style;
      g.fill();
      if (edge > 0) {
        g.strokeStyle = style;
        g.lineWidth = edge;
        g.lineJoin = 'round';
        g.stroke();
      }
    });
  }

  private stroke(g: G, points: readonly Corner[], style: string, width: number, close = false, cap: CanvasLineCap = 'round') {
    this.frame(g, () => {
      trace(g, points, close);
      g.strokeStyle = style;
      g.lineWidth = width;
      g.lineJoin = 'round';
      g.lineCap = cap;
      g.stroke();
    });
  }

  /** A flat piece of trim. `edge` makes it that much wider all round. */
  fill(stuff: Stuff, points: readonly Corner[], edge = 0) {
    this.draw(this.material, points, STUFF[stuff], edge);
    this.draw(this.lamps, points, '#000');
    return this;
  }

  line(stuff: Stuff, points: readonly Corner[], width: number, close = false) {
    this.stroke(this.material, points, STUFF[stuff], width, close);
    return this;
  }

  disc(stuff: Stuff, x: number, y: number, r: number, tall = 1) {
    this.round(this.material, x, y, r, tall, STUFF[stuff]);
    return this;
  }

  private round(g: G, x: number, y: number, r: number, tall: number, style: string | CanvasGradient, ring = 0) {
    this.frame(g, () => {
      g.beginPath();
      g.ellipse(x, y, r, r * tall, 0, 0, 7);
      if (ring) {
        g.strokeStyle = style;
        g.lineWidth = ring;
        g.stroke();
      } else {
        g.fillStyle = style;
        g.fill();
      }
    });
  }

  /** Paint in shadow. */
  shade(points: readonly Corner[], alpha: number, soft = 0) {
    this.frame(this.material, (g) => {
      if (soft) g.filter = `blur(${soft}px)`;
      trace(g, points, true);
      g.fillStyle = `rgba(255,0,60,${alpha})`;
      g.fill();
    });
    return this;
  }

  /** The gap between two panels. */
  seam(points: readonly Corner[], width = 0.0065, close = false) {
    this.stroke(this.material, points, 'rgba(255,0,60,.3)', width * 2.8, close);
    this.stroke(this.material, points, 'rgba(255,0,0,.94)', width, close);
    return this;
  }

  /** A fold in the metal: one side catches less light. */
  crease(points: readonly Corner[], width = 0.04, alpha = 0.2) {
    for (const k of [1, 0.6, 0.3]) this.stroke(this.material, points, `rgba(255,0,60,${alpha / 2})`, width * k);
    return this;
  }

  /** An opening with a grille in it. */
  grille(points: readonly Corner[], pattern: Pattern, step: number, bars: Stuff = 'grey', thick = 0.16, edge = 0.012, back: Stuff = 'black') {
    this.fill(back, points, edge);
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    this.frame(this.material, (g) => {
      trace(g, points, true);
      g.clip();
      g.strokeStyle = STUFF[bars];
      g.lineWidth = step * thick;
      g.beginPath();
      if (pattern === 'bars') for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { g.moveTo(x, y0); g.lineTo(x, y1); }
      if (pattern === 'slats' || pattern === 'grid') for (let y = y0 + step / 2; y <= y1; y += step) { g.moveTo(x0, y); g.lineTo(x1, y); }
      if (pattern === 'grid') for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { g.moveTo(x, y0); g.lineTo(x, y1); }
      if (pattern === 'diamond') {
        const h = y1 - y0;
        for (let x = Math.floor((x0 - h) / step) * step; x <= x1 + h; x += step) { g.moveTo(x, y0); g.lineTo(x + h, y1); g.moveTo(x, y0); g.lineTo(x - h, y1); }
      }
      if (pattern === 'hex') {
        const w = step * 1.5, h = step * 0.866;
        for (let y = y0 - h, row = 0; y <= y1 + h; y += h / 1, row++) {
          for (let x = Math.floor(x0 / (w * 2)) * w * 2 - (row % 2) * w; x <= x1 + w; x += w * 2) {
            for (let i = 0; i <= 6; i++) {
              const px = x + Math.cos(i * 1.0472) * step, py = y + Math.sin(i * 1.0472) * step;
              if (i) g.lineTo(px, py);
              else g.moveTo(px, py);
            }
          }
        }
      }
      g.stroke();
    });
    return this;
  }

  /** The housing of a lamp behind its clear cover. */
  lens(points: readonly Corner[], back: Stuff = 'gloss', edge = 0.008) {
    this.fill('gloss', points, edge * 2);
    if (back !== 'gloss') this.fill(back, points);
    return this;
  }

  /** A headlamp's glass ball, in a bright ring. */
  projector(x: number, y: number, r: number, v = 1, rim: Stuff = 'chrome') {
    this.round(this.material, x, y, r * 1.22, 1, STUFF[rim]);
    this.round(this.material, x, y, r * 1.04, 1, STUFF.gloss);
    this.frame(this.lamps, (g) => {
      const glow = g.createRadialGradient(x, y, 0, x, y, r);
      glow.addColorStop(0, lamp('white', v));
      glow.addColorStop(0.6, lamp('white', v * 0.8));
      glow.addColorStop(0.8, lamp('white', v * 0.2));
      glow.addColorStop(1, lamp('white', v * 0.32));
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = glow;
      g.fill();
    });
    return this;
  }

  /** A surface that shines. */
  light(kind: Light, points: readonly Corner[], v = 1, edge = 0) {
    this.draw(this.lamps, points, lamp(kind, v), edge);
    return this;
  }

  /** A strip that shines. */
  strip(kind: Light, points: readonly Corner[], width: number, v = 1, close = false) {
    this.stroke(this.material, points, STUFF.gloss, width * 1.5, close);
    this.stroke(this.lamps, points, lamp(kind, v), width, close);
    return this;
  }

  ring(kind: Light, x: number, y: number, r: number, width: number, v = 1, tall = 1) {
    this.round(this.lamps, x, y, r, tall, lamp(kind, v), width);
    return this;
  }

  spot(kind: Light, x: number, y: number, r: number, v = 1, tall = 1) {
    this.round(this.lamps, x, y, r, tall, lamp(kind, v));
    return this;
  }
}

/** The four pictures of a car. Along the car is measured from its front, across it from its middle. */
export interface DesignPen {
  /** x is metres from the front, y height. */
  side: Sketch;
  /** x is metres from the front, y metres from the middle. */
  top: Sketch;
  /** x is metres from the middle, measured along the surface round the corner; y is height. */
  front: Sketch;
  rear: Sketch;
}

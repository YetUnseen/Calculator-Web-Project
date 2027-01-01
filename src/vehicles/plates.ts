import { CanvasTexture, Group, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import type { CustomStyle } from '../data/styling';
import type { Builder } from '../render/Builder';
import { PART } from './bodyGeometry';
import type { G } from './bodyPaint';
import type { PlateSpot } from './models';

interface PlateLook {
  w: number;
  h: number;
  /** Ground and letters, in front and behind. */
  colors: readonly [string, string, string?];
  band?: { color: string; text: string; ink?: string };
  /** Size of the letters, and how wide they are. */
  text: number;
  wide: number;
  edge?: string;
  head?: string;
}

const EU = { w: 0.52, h: 0.112, text: 0.092, wide: 0.76 };
const LOOKS: Record<string, PlateLook> = {
  stock: { ...EU, colors: ['#e9ecec', '#15181c'], band: { color: '#1d4fa3', text: 'TR' } },
  germany: { ...EU, colors: ['#eef0f0', '#101214'], band: { color: '#1f3fa0', text: 'D' }, edge: '#101214' },
  britain: { ...EU, colors: ['#e6e8e8', '#101214', '#f2b90c'], band: { color: '#1b3f94', text: 'UK' }, wide: 0.7 },
  italy: { ...EU, colors: ['#eceeee', '#17191c'], band: { color: '#1f3fa0', text: 'I' }, edge: '#8b9196' },
  usa: { w: 0.305, h: 0.152, colors: ['#e9e6dc', '#1c2f6e'], text: 0.074, wide: 0.6, edge: '#1c2f6e', head: 'HIGHWAY STATE' },
  japan: { w: 0.33, h: 0.152, colors: ['#eef0ec', '#14543a'], text: 0.082, wide: 0.62, edge: '#14543a', head: '品川 330' },
  classic: { ...EU, colors: ['#0c0d0e', '#e9ecec'], edge: '#c9cdd0' },
  gold: { ...EU, colors: ['#101113', '#d9ae4a'], edge: '#d9ae4a' },
  neon: { ...EU, colors: ['#0a0c12', '#2fe6ff'], edge: '#2fe6ff' }
};

/** Draws a plate around the middle of (0, y), in metres with y upwards. */
export function drawPlate(g: G, y: number, text: string, style = 'stock', rear = false) {
  const look = LOOKS[style];
  if (!look) return;
  const { w, h, colors, band, edge, head } = look;
  const ground = (rear && colors[2]) || colors[0], ink = colors[1];
  const box = (x: number, y2: number, bw: number, bh: number, fill: string, round: number) => {
    g.beginPath();
    g.roundRect(x, y2, bw, bh, round);
    g.fillStyle = fill;
    g.fill();
  };
  const words = (say: string, x: number, at: number, size: number, fill: string, wide: number) => {
    g.save();
    g.translate(x, at);
    g.scale(size * wide, -size);
    g.font = '700 1px Overpass, "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = fill;
    g.fillText(say, 0, 0.05);
    g.restore();
  };
  const [x0, y0] = [-w / 2, y - h / 2];
  if (edge) box(x0, y0, w, h, edge, 0.012);
  const rim = edge ? 0.0035 : 0;
  box(x0 + rim, y0 + rim, w - rim * 2, h - rim * 2, ground, 0.01);
  if (band) {
    box(x0 + 0.004, y0 + 0.004, 0.045, h - 0.008, band.color, 0.008);
    words(band.text, x0 + 0.0265, y0 + 0.028, 0.034, band.ink ?? '#e9ecec', 0.9);
  }
  const room = w - 0.03 - (band ? 0.05 : 0);
  // Long texts are set closer
  g.save();
  g.font = '700 1px Overpass, "Arial Narrow", Arial, sans-serif';
  const wide = Math.min(look.wide, room / (look.text * Math.max(0.1, g.measureText(text).width)));
  g.restore();
  words(text, band ? 0.022 : 0, y - (head ? 0.014 : 0), look.text, ink, wide);
  if (head) words(head, 0, y + h * 0.35, 0.021, ink, 0.8);
}

/** Plates as things of their own, for bodies that have none painted on. */
export function buildPlates(spots: { front?: PlateSpot; rear?: PlateSpot }, z0: number, text: string, { plate }: Pick<CustomStyle, 'plate'>) {
  const group = new Group();
  const look = LOOKS[plate];
  if (!look) return group;
  const { w, h } = look;
  for (const rear of [false, true]) {
    const spot = rear ? spots.rear : spots.front;
    if (!spot) continue;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round((512 * (h + 0.016)) / (w + 0.016));
    const g = canvas.getContext('2d')!, k = canvas.width / (w + 0.016);
    g.fillStyle = '#0b0c0d';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k, 0, 0, -k, canvas.width / 2, canvas.height / 2);
    drawPlate(g, 0, text, plate, rear);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter;
    map.anisotropy = 4;
    const glow = plate === 'neon' ? 0.9 : rear ? 0.12 : 0.02;
    const mesh = new Mesh(new PlaneGeometry(w + 0.016, h + 0.016), new MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.45, metalness: 0 }));
    mesh.position.set(0, spot.y, z0 + spot.z + (rear ? 0.004 : -0.004));
    mesh.rotation.set(rear ? -spot.tilt : spot.tilt, rear ? 0 : Math.PI, 0, 'YXZ');
    group.add(mesh);
  }
  return group;
}

/** So many different plates the cars among the traffic have: in rows of four, those of taxis last. */
const PLATES = 32, TAXIS = 4;
/** Most are from Istanbul, others from the provinces around it. */
const PROVINCES = [34, 34, 34, 34, 34, 34, 34, 41, 34, 34, 59, 34, 34, 34, 16, 34, 34, 54, 34, 34, 34, 6, 34, 34, 77, 34, 34, 34];
const EDGE = 0.016;
let sheet: CanvasTexture | null = null;

/** All of them in one picture, for `addPlates()`. */
export function plateSheet() {
  if (sheet) return sheet;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 }), g = canvas.getContext('2d')!;
  g.fillStyle = '#0b0c0d';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const letter = (i: number) => 'ABCDEFGHJKLMNPRSTUVYZ'[i % 21], { w, h } = EU;
  for (let i = 0; i < PLATES; i++) {
    const number = (i * 367 + 211) % 900, taxi = i >= PLATES - TAXIS;
    const text = taxi ? `34 T${letter(i * 5)}${letter(i * 11 + 3)} ${10 + (number % 90)}` : `${String(PROVINCES[i]).padStart(2, '0')} ${letter(i * 13 + 2)}${letter(i * 8 + 5)}${i % 3 ? letter(i * 5 + 1) : ''} ${100 + number}`;
    g.setTransform(256 / (w + EDGE), 0, 0, -64 / (h + EDGE), ((i % 4) + 0.5) * 256, (Math.floor(i / 4) + 0.5) * 64);
    drawPlate(g, 0, text);
  }
  sheet = new CanvasTexture(canvas);
  sheet.colorSpace = SRGBColorSpace;
  sheet.flipY = false;
  sheet.minFilter = LinearMipmapLinearFilter;
  sheet.anisotropy = 8;
  return sheet;
}

/** Plates as part of a body that is drawn many times. Which one of the sheet a car has comes from its own number. */
export function addPlates(b: Builder, spots: { front?: PlateSpot; rear?: PlateSpot }, z0: number, taxi: boolean) {
  const [wide, high] = [(EU.w + EDGE) / 2, (EU.h + EDGE) / 2];
  for (const side of [-1, 1]) {
    const spot = side < 0 ? spots.front : spots.rear;
    if (!spot) continue;
    const from = b.vertexCount, [sin, cos] = [Math.sin(spot.tilt), Math.cos(spot.tilt)];
    for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 0]]) {
      const up = (1 - 2 * v) * high;
      b.positions.push(side * (2 * u - 1) * wide, spot.y + up * cos, z0 + spot.z + side * 0.004 - up * sin);
      b.normals.push(0, side * sin, side * cos);
      b.colors.push(u, v, 0);
      b.surfaces.push(taxi ? PLATES - TAXIS : 0, taxi ? TAXIS : PLATES - TAXIS, side > 0 ? 0.5 : 0, PART.plate);
    }
    b.index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  }
}

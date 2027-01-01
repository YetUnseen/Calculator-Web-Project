import { BufferAttribute, BufferGeometry, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, SRGBColorSpace, type Texture } from 'three';
import { lit } from '../render/shared';
import { CITIES } from '../sim/route';
import { RADAR_LIMITS_KMH } from '../sim/roadFeatures';

const COLUMNS = 4;
const ROWS = 8;
const CELL_W = 512;
const CELL_H = 256;

/** A part of the sheet of signs: left, top, right, bottom in texture units. */
export type SignCell = readonly [number, number, number, number];

const cell = (index: number, part?: [number, number, number, number]): SignCell => {
  const [x0, y0, x1, y1] = part ?? [0, 0, 1, 1];
  const c = index % COLUMNS, r = Math.floor(index / COLUMNS);
  return [(c + x0) / COLUMNS, (r + y0) / ROWS, (c + x1) / COLUMNS, (r + y1) / ROWS];
};

/** Limits that no speed camera in the made up highway has. */
const LOW_LIMITS = [60, 50, 40];

const cityIndex = (id: string) => Math.max(0, CITIES.findIndex((city) => city.id === id));
const small = (index: number, k: number) => cell(index, [(k % 4) / 4, Math.floor(k / 4) / 2, (k % 4) / 4 + 0.25, Math.floor(k / 4) / 2 + 0.5]);

export const SIGNS = {
  advance: (id: string) => cell(cityIndex(id)),
  exit: (id: string) => cell(5 + cityIndex(id)),
  welcome: (id: string) => cell(10 + cityIndex(id)),
  through: cell(15),
  limit: (kmh: number) => (LOW_LIMITS.includes(kmh) ? small(17, 4 + LOW_LIMITS.indexOf(kmh)) : small(16, Math.max(0, RADAR_LIMITS_KMH.indexOf(kmh)))),
  camera: small(17, 0),
  merge: small(17, 1),
  curve: small(17, 2),
  gore: small(17, 3),
  ad: (n: number) => cell(18 + (Math.abs(Math.floor(n)) % 14)),
  ads: 14
};

const ADS: { name: string; line: string; back: [string, string]; ink: string; mark: string }[] = [
  { name: 'NIMBUS', line: 'Cloud coffee, all night', back: ['#0f2a43', '#1f6f8b'], ink: '#f5efe0', mark: 'ring' },
  { name: 'ORBITAL', line: 'Tyres that hold on', back: ['#1a1a1a', '#3b3b3b'], ink: '#ffcc33', mark: 'wheel' },
  { name: 'Kestrel Air', line: 'Leave Friday, land lighter', back: ['#e8e4da', '#b9d3df'], ink: '#15324a', mark: 'wing' },
  { name: 'MIRA HOTEL', line: 'Rooms above the water', back: ['#4a1530', '#9c3d54'], ink: '#ffe9dc', mark: 'moon' },
  { name: 'VOLTA', line: '80% in eleven minutes', back: ['#062b26', '#0d6b57'], ink: '#d9ffe9', mark: 'bolt' },
  { name: 'Pike & Daughter', line: 'Fish market, est. 1931', back: ['#f2ead8', '#e2cfa8'], ink: '#8c2f1b', mark: 'wave' },
  { name: 'SOLENE', line: 'Summer line is here', back: ['#f7b267', '#f4845f'], ink: '#3b1d14', mark: 'sun' },
  { name: 'HALCYON RADIO', line: '101.9 on every road', back: ['#251a4d', '#5b3a9b'], ink: '#ffe3a3', mark: 'ring' },
  { name: 'BRICKLAYER', line: 'Burgers worth the exit', back: ['#7c1d12', '#c7431f'], ink: '#fff1d6', mark: 'stack' },
  { name: 'ARCADIA', line: 'Night market 18:00 - 02:00', back: ['#070714', '#241047'], ink: '#5ff2e4', mark: 'sun' },
  { name: 'NORDVIK', line: 'Timber homes, built to last', back: ['#dfe6e2', '#9fb7a9'], ink: '#23382e', mark: 'peak' },
  { name: 'TERRA BANK', line: 'Mortgages without the maze', back: ['#103a2a', '#1f7a4d'], ink: '#f4f9ef', mark: 'stack' },
  { name: 'ELECTRA', line: 'Live at the Harbor Dome', back: ['#2b0a3d', '#d62976'], ink: '#ffffff', mark: 'bolt' },
  { name: 'Low Tide', line: 'Surf school and board hire', back: ['#0b4f6c', '#3fc1c9'], ink: '#fdf6e3', mark: 'wave' }
];

function drawMark(g: CanvasRenderingContext2D, mark: string, x: number, y: number, r: number) {
  g.lineWidth = r * 0.16;
  g.beginPath();
  switch (mark) {
    case 'ring':
      g.arc(x, y, r * 0.8, 0.5, 6.8 - 0.5);
      g.stroke();
      g.beginPath();
      g.arc(x, y, r * 0.35, 0, 7);
      g.fill();
      break;
    case 'wheel':
      g.arc(x, y, r * 0.85, 0, 7);
      g.stroke();
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(k * 1.257) * r * 0.8, y + Math.sin(k * 1.257) * r * 0.8);
        g.stroke();
      }
      break;
    case 'wing':
      g.moveTo(x - r, y + r * 0.3);
      g.quadraticCurveTo(x - r * 0.1, y - r * 0.1, x + r, y - r * 0.8);
      g.quadraticCurveTo(x + r * 0.4, y + r * 0.5, x - r, y + r * 0.3);
      g.fill();
      break;
    case 'moon':
      g.arc(x, y, r * 0.85, 0.7, 5.2);
      g.quadraticCurveTo(x - r * 0.35, y, x + Math.cos(0.7) * r * 0.85, y + Math.sin(0.7) * r * 0.85);
      g.fill();
      break;
    case 'bolt':
      g.moveTo(x + r * 0.25, y - r);
      g.lineTo(x - r * 0.55, y + r * 0.12);
      g.lineTo(x - r * 0.05, y + r * 0.12);
      g.lineTo(x - r * 0.25, y + r);
      g.lineTo(x + r * 0.55, y - r * 0.18);
      g.lineTo(x + r * 0.05, y - r * 0.18);
      g.fill();
      break;
    case 'wave':
      for (let k = -1; k <= 1; k++) {
        g.beginPath();
        for (let t = 0; t <= 20; t++) g.lineTo(x - r + t * r * 0.1, y + k * r * 0.48 + Math.sin(t * 0.62) * r * 0.16);
        g.stroke();
      }
      break;
    case 'sun':
      g.arc(x, y, r * 0.42, 0, 7);
      g.fill();
      for (let k = 0; k < 10; k++) {
        const a = k * 0.628;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62);
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        g.stroke();
      }
      break;
    case 'stack':
      for (let k = 0; k < 4; k++) g.fillRect(x - r * (0.8 - (k % 2) * 0.12), y - r * 0.8 + k * r * 0.42, r * (1.6 - (k % 2) * 0.24), r * 0.3);
      break;
    case 'peak':
      g.moveTo(x - r, y + r * 0.7);
      g.lineTo(x - r * 0.2, y - r * 0.8);
      g.lineTo(x + r * 0.2, y - r * 0.05);
      g.lineTo(x + r * 0.45, y - r * 0.4);
      g.lineTo(x + r, y + r * 0.7);
      g.fill();
      break;
  }
}

/** Paints every sign in the game on one sheet. Fonts must have loaded. */
function paintSheet() {
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL_W;
  sheet.height = ROWS * CELL_H;
  const g = sheet.getContext('2d')!;
  g.textBaseline = 'middle';
  const at = (index: number, draw: () => void) => {
    g.save();
    g.translate((index % COLUMNS) * CELL_W, Math.floor(index / COLUMNS) * CELL_H);
    g.beginPath();
    g.rect(0, 0, CELL_W, CELL_H);
    g.clip();
    draw();
    g.restore();
  };
  const text = (words: string, x: number, y: number, size: number, width: number, weight = 700, family = 'Overpass') => {
    let px = size;
    do g.font = `${weight} ${px}px ${family}, "Arial Narrow", Arial, sans-serif`;
    while (g.measureText(words).width > width && --px > 8);
    g.fillText(words, x, y + px * 0.06);
  };
  const board = (color: string) => {
    g.fillStyle = color;
    g.fillRect(0, 0, CELL_W, CELL_H);
    g.strokeStyle = '#f4f6f2';
    g.lineWidth = 7;
    g.beginPath();
    g.roundRect(9, 9, CELL_W - 18, CELL_H - 18, 24);
    g.stroke();
    g.fillStyle = '#f7f9f5';
  };

  CITIES.forEach((city, i) => {
    at(i, () => {
      board('#0b5b3c');
      g.textAlign = 'center';
      text(city.name, 256, 100, 74, 440);
      text(`EXIT ${i + 1}  ·  1 KM`, 256, 188, 52, 420, 600);
    });
    at(5 + i, () => {
      board('#0b5b3c');
      g.textAlign = 'left';
      text(city.name, 36, 82, 66, 440);
      g.fillStyle = '#f2c230';
      g.fillRect(0, 150, CELL_W, 106);
      g.fillStyle = '#17201b';
      text('EXIT ONLY', 36, 204, 58, 300, 700);
      g.save();
      g.translate(440, 204);
      g.rotate(0.72);
      g.fillRect(-9, -26, 18, 66);
      g.beginPath();
      g.moveTo(-34, -20);
      g.lineTo(0, -62);
      g.lineTo(34, -20);
      g.fill();
      g.restore();
    });
    at(10 + i, () => {
      const wash = g.createLinearGradient(0, 0, CELL_W, CELL_H);
      wash.addColorStop(0, '#12202b');
      wash.addColorStop(1, '#22404f');
      g.fillStyle = wash;
      g.fillRect(0, 0, CELL_W, CELL_H);
      g.fillStyle = city.accentHex;
      g.fillRect(0, CELL_H - 16, CELL_W, 16);
      g.textAlign = 'left';
      g.fillStyle = '#eaf2f3';
      text('Welcome to', 36, 64, 38, 400, 600);
      text(city.name, 34, 128, 78, 446, 800);
      g.fillStyle = city.accentHex;
      text(city.subtitle, 36, 196, 32, 440, 600);
    });
  });

  at(15, () => {
    board('#0b5b3c');
    // The route shield
    g.fillStyle = '#f7f9f5';
    g.beginPath();
    g.moveTo(52, 62);
    g.quadraticCurveTo(108, 78, 164, 62);
    g.quadraticCurveTo(190, 150, 108, 208);
    g.quadraticCurveTo(26, 150, 52, 62);
    g.fill();
    g.fillStyle = '#1b4f9c';
    g.beginPath();
    g.moveTo(58, 96);
    g.lineTo(158, 96);
    g.quadraticCurveTo(168, 152, 108, 198);
    g.quadraticCurveTo(48, 152, 58, 96);
    g.fill();
    g.fillStyle = '#b3282d';
    g.fillRect(60, 72, 96, 20);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    text('101', 108, 140, 54, 90);
    g.textAlign = 'left';
    text('Interstate', 206, 98, 58, 280);
    text('North', 206, 168, 58, 280);
  });

  const quarter = (index: number, k: number, draw: () => void) => at(index, () => {
    g.translate((k % 4) * 128, Math.floor(k / 4) * 128);
    draw();
  });
  for (const [index, limits] of [[16, RADAR_LIMITS_KMH], [17, [0, 0, 0, 0, ...LOW_LIMITS]]] as const) limits.forEach((limit, k) => limit && quarter(index, k, () => {
    g.fillStyle = '#f6f6f2';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#c4161c';
    g.lineWidth = 15;
    g.beginPath();
    g.arc(64, 64, 52, 0, 7);
    g.stroke();
    g.fillStyle = '#16181a';
    g.textAlign = 'center';
    text(String(limit), 64, 64, limit > 99 ? 48 : 60, 82, 800);
  }));
  quarter(17, 0, () => {
    g.fillStyle = '#1b4f9c';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffffff';
    g.fillRect(28, 40, 62, 38);
    g.beginPath();
    g.moveTo(88, 52);
    g.lineTo(108, 42);
    g.lineTo(108, 76);
    g.lineTo(88, 66);
    g.fill();
    g.beginPath();
    g.fillStyle = '#1b4f9c';
    g.arc(50, 59, 11, 0, 7);
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(54, 78, 10, 26);
  });
  const diamond = (draw: () => void) => () => {
    g.fillStyle = '#e8b41c';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#17181a';
    g.fillStyle = '#17181a';
    g.lineWidth = 10;
    draw();
  };
  quarter(17, 1, diamond(() => {
    g.beginPath();
    g.moveTo(58, 108);
    g.lineTo(58, 26);
    g.moveTo(96, 104);
    g.quadraticCurveTo(94, 70, 60, 62);
    g.stroke();
    g.beginPath();
    g.moveTo(40, 38);
    g.lineTo(58, 12);
    g.lineTo(76, 38);
    g.fill();
  }));
  quarter(17, 2, diamond(() => {
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      g.moveTo(30 + k * 36, 24);
      g.lineTo(62 + k * 36, 64);
      g.lineTo(30 + k * 36, 104);
      g.stroke();
    }
  }));
  quarter(17, 3, () => {
    g.fillStyle = '#0b5b3c';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#f7f9f5';
    g.textAlign = 'center';
    text('EXIT', 64, 40, 44, 110, 800);
    g.save();
    g.translate(64, 92);
    g.rotate(0.8);
    g.fillRect(-6, -14, 12, 40);
    g.beginPath();
    g.moveTo(-20, -10);
    g.lineTo(0, -36);
    g.lineTo(20, -10);
    g.fill();
    g.restore();
  });

  ADS.forEach(({ name, line, back, ink, mark }, i) => at(18 + i, () => {
    const wash = g.createLinearGradient(0, 0, CELL_W, CELL_H);
    wash.addColorStop(0, back[0]);
    wash.addColorStop(1, back[1]);
    g.fillStyle = wash;
    g.fillRect(0, 0, CELL_W, CELL_H);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.globalAlpha = 0.13;
    drawMark(g, mark, 420, 128, 170);
    g.globalAlpha = 1;
    drawMark(g, mark, 78, 86, 42);
    g.textAlign = 'left';
    text(name, 36, 176, 74, 440, 800);
    text(line, 38, 226, 27, 430, 600);
  }));

  const texture = new CanvasTexture(sheet);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

/** Flat pictures from the sheet of signs, collected into one mesh. */
export class SignBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly glow: number[] = [];
  private readonly index: number[] = [];

  get isEmpty() {
    return this.index.length === 0;
  }

  /**
   * @param corners bottom left, bottom right, top right, top left
   * @param glow how brightly it shines at night
   */
  add([x0, y0, x1, y1]: SignCell, corners: readonly (readonly number[])[], glow: number) {
    const [a, b, , d] = corners;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n);
    const base = this.position.length / 3;
    const pad = 0.0008;
    const uvs = [[x0 + pad, y1 - pad], [x1 - pad, y1 - pad], [x1 - pad, y0 + pad], [x0 + pad, y0 + pad]];
    corners.forEach((corner, i) => {
      this.position.push(corner[0], corner[1], corner[2]);
      this.normal.push(n[0] / length, n[1] / length, n[2] / length);
      this.uv.push(uvs[i][0], uvs[i][1]);
      this.glow.push(glow);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    geometry.setAttribute('aGlow', new BufferAttribute(new Float32Array(this.glow), 1));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export const signMaterial = () => signSurface(paintSheet());

/** Boards with pictures from a sheet, lit up at night. */
export function signSurface(map: Texture) {
  return lit(new MeshStandardMaterial({ map, roughness: 0.55 }), {
    key: 'sign',
    vertexPars: 'attribute float aGlow; varying float vGlow;',
    vertex: 'vGlow=aGlow;',
    fragmentPars: 'varying float vGlow;',
    emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*vGlow*uNight;'
  });
}

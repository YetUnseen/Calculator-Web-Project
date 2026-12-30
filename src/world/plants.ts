import {
  BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  SRGBColorSpace, Vector3, type Texture
} from 'three';
import { crisp } from '../render/filtering';
import { randomFrom } from './noise';

export type PlantName = 'oak' | 'birch' | 'pine' | 'spruce' | 'cypress' | 'palm' | 'cactus' | 'shrub' | 'rock';

/** A tree or bush ready to be drawn many times. */
export interface PlantModel {
  name: PlantName;
  geometry: BufferGeometry;
  height: number;
  width: number;
}

const up = new Vector3(0, 1, 0);

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!] as const;
}

/**
 * All foliage on one sheet of four pictures: broad leaves, needles, palm fronds, and grass. Green is
 * painted neutral, so each plant can tint it.
 */
export function paintFoliage(size: number): Texture {
  const [sheet, g] = canvas(size * 2, size * 2);
  const random = randomFrom(5);
  const shade = (l: number, warm = 0) => `rgb(${Math.round(l * (0.86 + warm))},${Math.round(l)},${Math.round(l * (0.52 - warm))})`;
  const inCell = (cx: number, cy: number, draw: () => void) => {
    g.save();
    g.beginPath();
    g.rect(cx * size, cy * size, size, size);
    g.clip();
    g.translate(cx * size, cy * size);
    g.scale(size / 512, size / 512);
    draw();
    g.restore();
  };

  const leaf = (x: number, y: number, length: number, turn: number, light: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    const shine = g.createLinearGradient(0, -length * 0.3, 0, length * 0.3);
    shine.addColorStop(0, shade(light * 1.12, 0.04));
    shine.addColorStop(1, shade(light * 0.74));
    g.fillStyle = shine;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(length * 0.45, -length * 0.42, length, 0);
    g.quadraticCurveTo(length * 0.45, length * 0.42, 0, 0);
    g.fill();
    g.strokeStyle = shade(light * 0.62);
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(length * 0.92, 0);
    g.stroke();
    g.restore();
  };

  // A spray of twigs with broad leaves
  inCell(0, 0, () => {
    for (let layer = 0; layer < 5; layer++) {
      for (let k = 0; k < 105; k++) {
        const angle = random() * Math.PI * 2;
        const reach = Math.pow(random(), 0.62) * 205 * (0.82 + 0.18 * Math.sin(angle * 5 + layer));
        const x = 256 + Math.cos(angle) * reach;
        const y = 256 + Math.sin(angle) * reach;
        leaf(x, y, 24 + random() * 20, angle + (random() - 0.5) * 2, 92 + layer * 27 + random() * 26);
      }
    }
  });

  // A flat fir branch: twigs off a stem, needles off the twigs
  inCell(1, 0, () => {
    const needles = (x0: number, y0: number, x1: number, y1: number, length: number, light: number) => {
      const count = Math.hypot(x1 - x0, y1 - y0) / 2.4;
      const along = Math.atan2(y1 - y0, x1 - x0);
      for (let k = 0; k < count; k++) {
        const t = k / count;
        const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        for (const side of [-1, 1]) {
          const turn = along + side * (0.75 + random() * 0.4);
          const l = length * (1 - t * 0.45) * (0.75 + random() * 0.4);
          g.strokeStyle = shade(light * (0.68 + random() * 0.55), -0.04);
          g.lineWidth = 2.1;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(turn) * l, y + Math.sin(turn) * l);
          g.stroke();
        }
      }
    };
    for (let layer = 0; layer < 2; layer++) {
      const light = layer ? 158 : 96;
      for (let k = 0; k < 17; k++) {
        const t = k / 17;
        const y = 500 - t * 470;
        const reach = (1 - Math.pow(t, 1.25)) * 215 + 16;
        for (const side of [-1, 1]) {
          needles(256, y, 256 + side * reach * (0.88 + random() * 0.12), y - reach * 0.42 + random() * 18 + layer * 6, 24, light);
        }
      }
      needles(256, 508, 256, 14, 24, light);
    }
    g.strokeStyle = 'rgb(74,58,40)';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(256, 512);
    g.lineTo(256, 60);
    g.stroke();
  });

  // A palm frond, stem upwards
  inCell(0, 1, () => {
    for (let k = 0; k < 92; k++) {
      const t = k / 92;
      const y = 505 - t * 480;
      const reach = Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)) * 205;
      for (const side of [-1, 1]) {
        g.strokeStyle = shade(105 + random() * 95, 0.05);
        g.lineWidth = 6.2 * (1 - t * 0.5);
        g.beginPath();
        g.moveTo(256, y);
        g.quadraticCurveTo(256 + side * reach * 0.5, y - 48, 256 + side * reach, y + 18 - 60 * t + random() * 10);
        g.stroke();
      }
    }
    g.strokeStyle = 'rgb(150,148,82)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(256, 512);
    g.lineTo(256, 30);
    g.stroke();
  });

  // Blades of grass, some with seed heads
  inCell(1, 1, () => {
    for (let k = 0; k < 120; k++) {
      const x = 30 + random() * 452;
      const height = 190 + random() * 290;
      const lean = (random() - 0.5) * 130;
      const width = 5 + random() * 6;
      const light = 95 + random() * 110;
      const blade = g.createLinearGradient(0, 512, 0, 512 - height);
      blade.addColorStop(0, shade(light * 0.42));
      blade.addColorStop(1, shade(light, 0.1));
      g.fillStyle = blade;
      g.beginPath();
      g.moveTo(x - width / 2, 512);
      g.quadraticCurveTo(x + lean * 0.2, 512 - height * 0.6, x + lean, 512 - height);
      g.quadraticCurveTo(x + lean * 0.35 + width, 512 - height * 0.5, x + width / 2, 512);
      g.fill();
    }
  });

  // Colour under the clear parts, so that no dark rim shows when the picture is shrunk
  const image = g.getImageData(0, 0, sheet.width, sheet.height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) {
      const soft = data[i + 3] / 255;
      data[i] = data[i] * soft + 96 * (1 - soft);
      data[i + 1] = data[i + 1] * soft + 118 * (1 - soft);
      data[i + 2] = data[i + 2] * soft + 58 * (1 - soft);
    }
  }
  return foliageTexture(data, sheet.width);
}

/** Makes the smaller versions by hand, keeping as much of each picture covered, so distant leaves do not thin out. */
function foliageTexture(base: Uint8ClampedArray, size: number) {
  const cover = (data: Uint8ClampedArray, scale: number) => {
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] * scale > 118) count++;
    return count / (data.length / 4);
  };
  const wanted = cover(base, 1);
  const levels = [{ data: new Uint8Array(base.buffer.slice(0)), width: size, height: size }];
  let from = base;
  for (let w = size / 2; w >= 1; w /= 2) {
    const to = new Uint8ClampedArray(w * w * 4);
    const W = w * 2;
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 4; c++) {
          const i = (y * 2 * W + x * 2) * 4 + c;
          to[(y * w + x) * 4 + c] = (from[i] + from[i + 4] + from[i + W * 4] + from[i + W * 4 + 4] + 2) / 4;
        }
      }
    }
    let low = 0.5, high = 4;
    for (let k = 0; k < 9; k++) {
      const mid = (low + high) / 2;
      if (cover(to, mid) < wanted) low = mid;
      else high = mid;
    }
    const out = new Uint8Array(to);
    for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, to[i] * high);
    levels.push({ data: out, width: w, height: w });
    from = to;
  }
  const texture = new DataTexture(levels[0].data, size, size);
  texture.mipmaps = levels;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = false;
  crisp(texture, 4);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

/** Where each picture lies on the sheet: left, top, width, height. */
const SHEET = { leaves: [0, 0], needles: [0.5, 0], frond: [0, 0.5], grass: [0.5, 0.5] } as const;

/** Builds a plant out of a woody part and many cards with leaves. */
class Plant {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  /** How far a corner swings in the wind, and whether it is leaf (1) or wood (0). */
  private readonly sway: number[] = [];
  private readonly index: number[] = [];

  private add(p: Vector3, n: Vector3, u: number, v: number, c: Color, sway: number, leaf: number) {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.color.push(c.r, c.g, c.b);
    this.sway.push(sway, leaf);
    return this.position.length / 3 - 1;
  }

  /** A tapering branch along some points. */
  limb(points: Vector3[], radii: number[], color: Color, sides = 6) {
    const rings: number[] = [];
    points.forEach((point, i) => {
      const along = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
      const side = new Vector3().crossVectors(along, Math.abs(along.y) > 0.9 ? new Vector3(1, 0, 0) : up).normalize();
      const other = new Vector3().crossVectors(along, side);
      rings.push(this.position.length / 3);
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(t)).addScaledVector(other, Math.sin(t));
        this.add(point.clone().addScaledVector(n, radii[i]), n, 0, 0, color, point.y * 0.02, 0);
      }
    });
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const a = rings[i - 1] + k, b = rings[i] + k;
        this.index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  /** A picture on a card whose lower edge is centred at `base`, reaching along `out`. */
  card(cell: keyof typeof SHEET, base: Vector3, out: Vector3, side: Vector3, width: number, center: Vector3, color: Color, bend = 0, segments = 1) {
    const [u0, v0] = SHEET[cell];
    const start = this.position.length / 3;
    const pad = 0.004;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const middle = base.clone().addScaledVector(out, t);
      middle.y -= bend * t * t;
      for (const s of [-0.5, 0.5]) {
        const p = middle.clone().addScaledVector(side, s * width);
        // Light it as part of a round crown rather than as a flat card
        const n = p.clone().sub(center).normalize().lerp(up, 0.25).normalize();
        this.add(p, n, u0 + pad + (s + 0.5) * (0.5 - pad * 2), v0 + pad + (1 - t) * (0.5 - pad * 2), color, 0.12 + p.y * 0.025, 1);
      }
    }
    for (let i = 0; i < segments; i++) {
      const a = start + i * 2;
      this.index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }

  build() {
    const geometry = new BufferGeometry();
    const add = (name: string, data: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    add('position', this.position, 3);
    add('normal', this.normal, 3);
    add('uv', this.uv, 2);
    add('color', this.color, 3);
    add('aSway', this.sway, 2);
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);

function broadleaf(name: PlantName, seed: number, height: number, spread: number, bark: number, tint: [number, number, number], cards: number): PlantModel {
  const random = randomFrom(seed);
  const plant = new Plant();
  const wood = new Color(bark);
  const crown = vec(0, height * 0.62, 0);
  const lean = vec((random() - 0.5) * 0.7, 0, (random() - 0.5) * 0.7);
  const trunkTop = vec(lean.x, height * 0.5, lean.z);
  plant.limb([vec(0, -0.6, 0), vec(lean.x * 0.15, height * 0.13, lean.z * 0.15), trunkTop], [height * 0.04, height * 0.026, height * 0.016], wood, 7);
  const puffs: { at: Vector3; size: number }[] = [];
  const branches = 9;
  for (let i = 0; i < branches; i++) {
    const turn = (i / branches) * Math.PI * 2 * 1.618 + random();
    const lift = 0.2 + (i / branches) * 0.95;
    const reach = spread * (1 - Math.abs(lift - 0.45) * 0.5) * (0.62 + random() * 0.3);
    const end = vec(Math.cos(turn) * reach * Math.cos(lift * 0.9), height * (0.42 + lift * 0.4), Math.sin(turn) * reach * Math.cos(lift * 0.9));
    const from = trunkTop.clone().multiplyScalar(0.62 + (i / branches) * 0.38);
    const mid = from.clone().lerp(end, 0.5);
    mid.y += height * 0.03;
    plant.limb([from, mid, end], [height * 0.012, height * 0.008, height * 0.003], wood, 4);
    puffs.push({ at: end, size: spread * (0.42 + random() * 0.16) });
  }
  puffs.push({ at: vec(lean.x, height * 0.86, lean.z), size: spread * 0.5 });
  for (let k = 0; k < cards; k++) {
    const { at, size } = puffs[k % puffs.length];
    const dir = vec(random() - 0.5, random() - 0.42, random() - 0.5).normalize();
    const place = at.clone().addScaledVector(dir, size * (0.45 + random() * 0.45));
    const side = new Vector3().crossVectors(dir, vec(random() - 0.5, random() - 0.5, random() - 0.5)).normalize();
    const out = new Vector3().crossVectors(side, dir).normalize();
    const width = size * (0.95 + random() * 0.4);
    // Leaves deep inside the crown see less light
    const depth = place.distanceTo(crown) / (spread * 1.15);
    const light = 0.42 + 0.62 * Math.min(1, depth * 0.75 + (place.y / height) * 0.4) + (random() - 0.5) * 0.12;
    const hue = (random() - 0.5) * 0.12;
    const c = new Color(tint[0] * light * (1 + hue), tint[1] * light, tint[2] * light * (1 - hue));
    plant.card('leaves', place.clone().addScaledVector(out, -width / 2), out.multiplyScalar(width), side, width, crown, c);
  }
  return { name, geometry: plant.build(), height, width: spread * 2.5 };
}

function conifer(name: PlantName, seed: number, height: number, spread: number, tint: [number, number, number], tiers: number, droop: number, bare: number): PlantModel {
  const random = randomFrom(seed);
  const plant = new Plant();
  plant.limb([vec(0, -0.6, 0), vec(0, height * 0.5, 0), vec(0, height * 0.97, 0)], [height * 0.024, height * 0.015, height * 0.002], new Color(0x4a3626), 6);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = height * (bare + (0.985 - bare) * t);
    const reach = spread * Math.pow(1 - t, 0.82) * (0.86 + random() * 0.22) + 0.25;
    const count = Math.max(4, Math.round(7.5 - t * 3.5));
    const offset = random() * 6.28;
    for (let k = 0; k < count; k++) {
      const turn = offset + (k / count) * Math.PI * 2 + (random() - 0.5) * 0.35;
      const out = vec(Math.cos(turn), 0.12 + t * 0.55, Math.sin(turn)).multiplyScalar(reach * (0.85 + random() * 0.25));
      const side = vec(-Math.sin(turn), (random() - 0.5) * 0.5, Math.cos(turn)).normalize();
      const light = 0.5 + t * 0.42 + random() * 0.2;
      plant.card('needles', vec(0, y, 0), out, side, reach * 0.98, vec(0, y - reach * 0.9, 0),
        new Color(tint[0] * light, tint[1] * light, tint[2] * light), droop * reach, 2);
    }
  }
  plant.card('needles', vec(0, height * 0.88, 0), vec(0, height * 0.13, 0), vec(1, 0, 0), height * 0.05, vec(0, height * 0.8, 0), new Color(...tint));
  return { name, geometry: plant.build(), height, width: spread * 2.2 };
}

function palm(seed: number, height: number): PlantModel {
  const random = randomFrom(seed);
  const plant = new Plant();
  const lean = 0.8 + random() * 0.8;
  const spine = Array.from({ length: 7 }, (_, i) => vec(lean * (i / 6) ** 1.8, -0.5 + (height + 0.5) * (i / 6), 0));
  plant.limb(spine, spine.map((_, i) => 0.26 - i * 0.018 + (i === 6 ? 0.08 : 0)), new Color(0x7d6a50), 7);
  const top = spine[6];
  for (let k = 0; k < 24; k++) {
    const turn = (k / 24) * Math.PI * 2 * 2.618;
    const rise = 0.75 - (k / 24) * 1.35;
    const out = vec(Math.cos(turn), rise, Math.sin(turn)).normalize().multiplyScalar(3.1 + random() * 0.7);
    const light = 0.62 + (1 - k / 24) * 0.45;
    plant.card('frond', top, out, vec(-Math.sin(turn), 0, Math.cos(turn)), 1.6, top.clone().add(vec(0, -1.4, 0)),
      new Color(0.62 * light, 0.8 * light, 0.42 * light), 1.7 - rise * 0.8, 4);
  }
  return { name: 'palm', geometry: plant.build(), height: height + 1.6, width: 7.4 };
}

function cactus(): PlantModel {
  const plant = new Plant();
  const green = new Color(0x4c6136);
  const column = (points: Vector3[], r: number) => plant.limb([...points, points[points.length - 1].clone().add(vec(0, r * 0.8, 0))],
    [...points.map((_, i) => r * (i === points.length - 1 ? 0.86 : 1)), 0.01], green, 9);
  column([vec(0, -0.4, 0), vec(0, 2, 0), vec(0, 5.1, 0)], 0.3);
  column([vec(0.2, 2, 0), vec(0.95, 2.15, 0), vec(1.12, 2.7, 0), vec(1.12, 4.1, 0)], 0.2);
  column([vec(-0.2, 2.6, 0.1), vec(-0.8, 2.75, 0.2), vec(-0.95, 3.2, 0.2), vec(-0.95, 4.4, 0.2)], 0.18);
  return { name: 'cactus', geometry: plant.build(), height: 5.3, width: 3 };
}

function shrub(seed: number): PlantModel {
  const random = randomFrom(seed);
  const plant = new Plant();
  for (let k = 0; k < 16; k++) {
    const turn = random() * 6.28;
    const dir = vec(Math.cos(turn), 0.25 + random() * 0.9, Math.sin(turn)).normalize();
    const side = new Vector3().crossVectors(dir, vec(random() - 0.5, 0.2, random() - 0.5)).normalize();
    const size = 0.9 + random() * 0.5;
    const light = 0.55 + random() * 0.4;
    plant.card('leaves', vec(0, 0.05, 0).addScaledVector(dir, 0.05), dir.multiplyScalar(size), side, size, vec(0, -0.3, 0), new Color(0.62 * light, 0.72 * light, 0.5 * light));
  }
  return { name: 'shrub', geometry: plant.build(), height: 1.2, width: 2.2 };
}

function rock(seed: number): PlantModel {
  const random = randomFrom(seed);
  const position: number[] = [];
  const N = 8;
  const bumps = Array.from({ length: 6 }, () => ({ dir: vec(random() - 0.5, random() - 0.3, random() - 0.5).normalize(), cut: 0.55 + random() * 0.32 }));
  const at = (i: number, j: number) => {
    const t = (i / N) * Math.PI, p = (j / N) * Math.PI * 2;
    const dir = vec(Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p));
    let r = 1;
    for (const { dir: d, cut } of bumps) r = Math.min(r, cut / Math.max(0.001, dir.dot(d)));
    return dir.multiplyScalar(Math.min(1, r) * 1.1).multiply(vec(1.1, 0.8, 0.95));
  };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      for (const p of [a, c, b, a, d, c]) position.push(p.x, p.y, p.z);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.computeVertexNormals();
  const count = position.length / 3;
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(count * 3).fill(0.24), 3));
  geometry.setAttribute('aSway', new BufferAttribute(new Float32Array(count * 2), 2));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return { name: 'rock', geometry, height: 1, width: 2.4 };
}

/** One of each plant, or a few shapes of the common ones. */
export function growPlants(): PlantModel[] {
  return [
    broadleaf('oak', 3, 10.5, 4.6, 0x4d4034, [0.5, 0.55, 0.36], 104),
    broadleaf('oak', 9, 12.5, 4.2, 0x51453a, [0.57, 0.56, 0.33], 104),
    broadleaf('birch', 4, 11.5, 2.9, 0xbdb7aa, [0.74, 0.68, 0.36], 80),
    conifer('pine', 12, 15, 3.6, [0.42, 0.49, 0.36], 15, 0.16, 0.34),
    conifer('spruce', 21, 16.5, 3.5, [0.32, 0.41, 0.34], 21, 0.34, 0.07),
    conifer('spruce', 27, 12.5, 2.9, [0.36, 0.45, 0.35], 17, 0.3, 0.05),
    conifer('cypress', 31, 11, 1.15, [0.38, 0.44, 0.28], 20, -0.6, 0.05),
    palm(8, 10.5),
    cactus(),
    shrub(6),
    rock(14)
  ];
}


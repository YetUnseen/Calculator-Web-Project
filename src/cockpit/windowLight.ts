import { BufferAttribute, Vector3, type BufferGeometry, type Matrix4 } from 'three';

/** The glasshouse of a car, in its own space: where light can come in, and the dash that keeps it out of the footwell. */
export interface Glasshouse {
  /** Along the car: foot and top of the windscreen, the pillar between the doors, top and foot of the rear window. */
  foot: number;
  brow: number;
  pillar: number;
  crown: number;
  back: number;
  /** Heights of the floor, the window sills and the roof. */
  floor: number;
  belt: number;
  roof: number;
  /** Half the width at the sills, and at the roof. */
  sill: number;
  top: number;
  /** The dash's edge above the driver's knees. */
  deck: { y: number; z: number };
}

/** Numbers for each spot of a window: where it is, the way the glass faces there, and how large it is. */
const SPOT = 7;
/** The road outside is darker than the sky over it. */
const ROAD = 0.62;

/** Spots spread over all windows. */
export function windowSpots({ foot, brow, pillar, crown, back, belt, roof, sill, top }: Glasshouse): Float32Array {
  const spots: number[] = [];
  const a = new Vector3(), b = new Vector3(), face = new Vector3();
  /** A window with four corners, left and right of its lower edge and of its upper one. */
  const pane = (p: Vector3, q: Vector3, r: Vector3, s: Vector3, across: number, up: number) => {
    face.subVectors(q, p).cross(b.subVectors(r, p));
    const area = face.length() * (1 + r.distanceTo(s) / Math.max(p.distanceTo(q), 1e-3)) * 0.5;
    face.normalize();
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < up; j++) {
        const u = (i + 0.5) / across, v = (j + 0.5) / up;
        a.lerpVectors(p, q, u).lerp(b.lerpVectors(r, s, u), v);
        spots.push(a.x, a.y, a.z, face.x, face.y, face.z, area / (across * up));
      }
    }
  };
  const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const high = roof - 0.05, low = belt + 0.02;
  pane(at(-sill * 0.94, low, foot), at(sill * 0.94, low, foot), at(-top * 0.94, high, brow), at(top * 0.94, high, brow), 5, 3);
  pane(at(sill * 0.9, low, back), at(-sill * 0.9, low, back), at(top * 0.9, high, crown), at(-top * 0.9, high, crown), 3, 2);
  for (const side of [1, -1]) {
    const middle = Math.min(Math.max(pillar, brow + 0.1), crown);
    pane(at(side * sill, low, foot + 0.3), at(side * sill, low, middle - 0.05), at(side * top, high, brow + 0.08), at(side * top, high, middle - 0.05), 3, 2);
    if (crown - middle > 0.25) pane(at(side * sill, low, middle + 0.06), at(side * sill, low, back - 0.22), at(side * top, high, middle + 0.06), at(side * top, high, crown - 0.04), 2, 2);
  }
  return new Float32Array(spots);
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * What share of the light outside arrives at a place, on surfaces that face +x, +y, +z, -x, -y and -z: 1 would be out in
 * the open. The dash keeps the windscreen's light out of the footwell, and little gets down between the seats.
 */
export function windowLight({ deck, floor, belt }: Glasshouse, spots: Float32Array, x: number, y: number, z: number, out: Float32Array) {
  out.fill(0);
  for (let k = 0; k < spots.length; k += SPOT) {
    const dx = spots[k] - x, dy = spots[k + 1] - y, dz = spots[k + 2] - z;
    const area = spots[k + 6], far2 = Math.max(dx * dx + dy * dy + dz * dz, area * 0.6);
    let w = (Math.abs(dx * spots[k + 3] + dy * spots[k + 4] + dz * spots[k + 5]) * area) / (Math.PI * far2 * far2);
    if (dy < 0) w *= ROAD;
    else if (y < deck.y) w *= smooth(-0.05, 0.05, z + (dz * (deck.y - y)) / dy - deck.z);
    out[dx > 0 ? 0 : 3] += Math.abs(dx) * w;
    out[dy > 0 ? 1 : 4] += Math.abs(dy) * w;
    out[dz > 0 ? 2 : 5] += Math.abs(dz) * w;
  }
  const deep = 0.3 + 0.7 * smooth(floor, belt - 0.12, y);
  for (let i = 0; i < 6; i++) out[i] = Math.min(1, out[i] * deep);
}

/** How many places across, up and along the car the light is worked out at; in between it is mixed. */
const ACROSS = 11, UP = 12, ALONG = 23;

/**
 * Works out the light at every point of the cabin, and writes it down together with what each point hangs on.
 * @param rest where the things that move are when nothing happens
 */
export function addWindowLight(geometry: BufferGeometry, bones: readonly number[], rest: readonly Matrix4[], house: Glasshouse) {
  const spots = windowSpots(house), { foot, back, floor, roof, sill } = house;
  const from = [-sill - 0.1, floor, foot - 0.25], size = [sill * 2 + 0.2, roof - floor, back + 0.1 - foot + 0.25], light = new Float32Array(6);
  const grid = new Float32Array(ACROSS * UP * ALONG * 6);
  for (let k = 0, g = 0; k < ALONG; k++) {
    for (let j = 0; j < UP; j++) {
      for (let i = 0; i < ACROSS; i++, g += 6) {
        windowLight(house, spots, from[0] + (size[0] * i) / (ACROSS - 1), from[1] + (size[1] * j) / (UP - 1), from[2] + (size[2] * k) / (ALONG - 1), light);
        // Square roots, as the small numbers matter most
        for (let c = 0; c < 6; c++) grid[g + c] = Math.sqrt(light[c]) * 255;
      }
    }
  }
  const position = geometry.getAttribute('position'), count = position.count, at = new Vector3();
  const ahead = new Uint8Array(count * 4), behind = new Uint8Array(count * 4);
  const cell = (v: number, axis: number, n: number) => Math.min(Math.max(((v - from[axis]) / size[axis]) * (n - 1), 0), n - 1.001);
  for (let v = 0; v < count; v++) {
    at.fromBufferAttribute(position, v).applyMatrix4(rest[bones[v]]);
    const x = cell(at.x, 0, ACROSS), y = cell(at.y, 1, UP), z = cell(at.z, 2, ALONG);
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, w = y - j, t = z - k;
    const g = ((k * UP + j) * ACROSS + i) * 6, up = ACROSS * 6, on = UP * ACROSS * 6;
    for (let c = 0; c < 6; c++) {
      const row = (o: number) => grid[g + o + c] * (1 - u) + grid[g + o + 6 + c] * u;
      const value = (row(0) * (1 - w) + row(up) * w) * (1 - t) + (row(on) * (1 - w) + row(on + up) * w) * t;
      (c < 3 ? ahead : behind)[v * 4 + (c % 3)] = value;
    }
    ahead[v * 4 + 3] = bones[v];
  }
  geometry.setAttribute('aSkyA', new BufferAttribute(ahead, 4, true));
  geometry.setAttribute('aSkyB', new BufferAttribute(behind, 4, true));
}

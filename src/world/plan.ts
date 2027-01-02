import { BLOCK_LENGTH, type D100Map } from '../sim/d100';
import { OPPOSING_OUTER, type Strand } from './RoadNetwork';

/** What takes up a place beside the road. */
export const FREE = 0, STREET = 1, HOUSE = 2, YARD_GROUND = 3, ROAD = 4;
/** Free, and no other road runs there either. */
const LOOKED = 5;

const CELL = 1.5;
/** Metres from the middle of a stretch to the edge of its grid. */
const HALF = 204;
const SIZE = Math.ceil((HALF * 2) / CELL);

/** How wide the pavements of a street are. */
export const walkOf = ({ main }: { main: boolean }) => (main ? 2.2 : 1.7);

/** A grid that knows which ground around one stretch of the real road is taken. Asking it costs next to nothing. */
export class Plan {
  private readonly cells = new Uint8Array(SIZE * SIZE);

  /** Where another road runs here as well, asked only for places that somebody wants to know. */
  private other: ((x: number, z: number, size: number) => boolean) | null = null;

  private constructor(private readonly x: number, private readonly z: number) {}

  static around(map: D100Map, strand: Strand, from: number, to: number) {
    const { x, z } = strand.path.frame((from + to) / 2);
    const plan = new Plan(x, z);
    if (map.besideOther((from + to) / 2)) plan.other = map.inOther;
    const block = Math.floor(from / BLOCK_LENGTH + 1e-6);
    for (let k = block - 1; k <= block + 1; k++) {
      for (const { x: bx, z: bz, turn, w, d } of map.buildings(k)) plan.box(bx, bz, turn, w, d, HOUSE);
      for (const street of map.streetsAt(k)) {
        const { points, width, bridge } = street;
        const reach = width / 2 + (bridge ? 0.6 : walkOf(street));
        for (let p = 2; p < points.length; p += 2) plan.line(points[p - 2], points[p - 1], points[p], points[p + 1], reach, STREET);
      }
    }
    // The road itself, and where streets join it
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    for (let s = from - 30; s <= to + 30; s += 3) {
      const row = strand.row(s);
      strand.point(s, OPPOSING_OUTER - 0.4 - row.openLeft, 0, a);
      strand.point(s, row.right + 0.4 + Math.max(row.openRight, row.platform), 0, b);
      plan.line(a.x, a.z, b.x, b.z, 1.6, ROAD);
    }
    return plan;
  }

  private set(u: number, v: number, value: number) {
    if (u >= 0 && v >= 0 && u < SIZE && v < SIZE) this.cells[v * SIZE + u] = value;
  }

  /** Takes up everything closer than `reach` to a straight line. */
  line(ax: number, az: number, bx: number, bz: number, reach: number, value: number) {
    const x0 = (ax - this.x + HALF) / CELL, z0 = (az - this.z + HALF) / CELL, x1 = (bx - this.x + HALF) / CELL, z1 = (bz - this.z + HALF) / CELL, r = reach / CELL;
    const left = Math.max(0, Math.floor(Math.min(x0, x1) - r)), right = Math.min(SIZE - 1, Math.ceil(Math.max(x0, x1) + r));
    const top = Math.max(0, Math.floor(Math.min(z0, z1) - r)), bottom = Math.min(SIZE - 1, Math.ceil(Math.max(z0, z1) + r));
    const dx = x1 - x0, dz = z1 - z0, length = dx * dx + dz * dz || 1;
    for (let v = top; v <= bottom; v++) {
      for (let u = left; u <= right; u++) {
        const px = u + 0.5 - x0, pz = v + 0.5 - z0;
        const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / length));
        const ox = px - dx * t, oz = pz - dz * t;
        if (ox * ox + oz * oz < r * r) this.set(u, v, value);
      }
    }
  }

  /** Takes up a turned rectangle around a place. */
  box(x: number, z: number, turn: number, w: number, d: number, value: number) {
    const cx = (x - this.x + HALF) / CELL, cz = (z - this.z + HALF) / CELL, c = Math.cos(turn), s = Math.sin(turn);
    const r = Math.hypot(w, d) / 2 / CELL, hw = w / 2 / CELL, hd = d / 2 / CELL;
    for (let v = Math.max(0, Math.floor(cz - r)); v <= Math.min(SIZE - 1, cz + r); v++) {
      for (let u = Math.max(0, Math.floor(cx - r)); u <= Math.min(SIZE - 1, cx + r); u++) {
        const dx = u + 0.5 - cx, dz = v + 0.5 - cz;
        if (Math.abs(dx * c - dz * s) < hw && Math.abs(dx * s + dz * c) < hd) this.set(u, v, value);
      }
    }
  }

  /** What is at a place. Beyond the grid everything counts as taken. */
  at(x: number, z: number) {
    const u = Math.floor((x - this.x + HALF) / CELL), v = Math.floor((z - this.z + HALF) / CELL);
    if (u < 0 || v < 0 || u >= SIZE || v >= SIZE) return ROAD;
    const i = v * SIZE + u;
    if (this.cells[i] === FREE && this.other) this.cells[i] = this.other(x, z, 1) ? ROAD : LOOKED;
    return this.cells[i] === LOOKED ? FREE : this.cells[i];
  }

  /** Whether nothing stands closer to a place than `reach`. */
  free(x: number, z: number, reach: number) {
    if (this.at(x, z)) return false;
    for (let k = 0; k < 8; k++) if (this.at(x + Math.cos(k * 0.785) * reach, z + Math.sin(k * 0.785) * reach)) return false;
    return true;
  }
}

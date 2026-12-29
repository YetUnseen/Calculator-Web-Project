import { BufferAttribute, BufferGeometry, Color, Euler, Matrix3, Matrix4, Quaternion, Vector3, type ColorRepresentation } from 'three';

const v = new Vector3();
const n = new Vector3();
const a = new Vector3();
const b = new Vector3();
const color = new Color();

/** What a part is made of. */
export interface Finish {
  color: ColorRepresentation;
  rough?: number;
  metal?: number;
  /** How strongly it glows: positive always, negative only at night. */
  glow?: number;
  /** Strength of the concrete grain, or for vehicles which lamp it is. */
  grain?: number;
}

export type Point2 = readonly [number, number];

/** Collects simple shapes into one mesh, so that a whole object is drawn at once. */
export class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly surfaces: number[] = [];
  readonly index: number[] = [];
  private r = 1;
  private g = 1;
  private bl = 1;
  private rough = 0.7;
  private metal = 0;
  private glow = 0;
  private grain = 0;
  private readonly matrix = new Matrix4();
  private readonly normalMatrix = new Matrix3();
  private readonly stack: Matrix4[] = [];

  get vertexCount() {
    return this.positions.length / 3;
  }

  use({ color: c, rough = 0.7, metal = 0, glow = 0, grain = 0 }: Finish) {
    color.set(c);
    this.r = color.r;
    this.g = color.g;
    this.bl = color.b;
    this.rough = rough;
    this.metal = metal;
    this.glow = glow;
    this.grain = grain;
    return this;
  }

  /** Draws whatever `draw` adds at another place. Angles are in radians, turned in the order y, x, z. */
  at(x: number, y: number, z: number, draw: (self: this) => void, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    this.stack.push(this.matrix.clone());
    const local = new Matrix4().compose(
      new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(sx, sy, sz)
    );
    this.matrix.multiply(local);
    this.normalMatrix.getNormalMatrix(this.matrix);
    draw(this);
    this.matrix.copy(this.stack.pop()!);
    this.normalMatrix.getNormalMatrix(this.matrix);
    return this;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    v.set(x, y, z).applyMatrix4(this.matrix);
    n.set(nx, ny, nz).applyMatrix3(this.normalMatrix).normalize();
    this.positions.push(v.x, v.y, v.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(this.r, this.g, this.bl);
    this.surfaces.push(this.rough, this.metal, this.glow, this.grain);
    return this.vertexCount - 1;
  }

  triangle(i: number, j: number, k: number) {
    if (this.matrix.determinant() < 0) this.index.push(i, k, j);
    else this.index.push(i, j, k);
  }

  /** A flat four-sided face; corners counter-clockwise as seen from the front. */
  face(p: readonly number[], q: readonly number[], r: readonly number[], s: readonly number[]) {
    a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    b.set(s[0] - p[0], s[1] - p[1], s[2] - p[2]);
    if (b.lengthSq() < 1e-12) b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2]);
    a.cross(b).normalize();
    const { x, y, z } = a;
    const i = this.vertex(p[0], p[1], p[2], x, y, z);
    this.vertex(q[0], q[1], q[2], x, y, z);
    this.vertex(r[0], r[1], r[2], x, y, z);
    this.vertex(s[0], s[1], s[2], x, y, z);
    this.triangle(i, i + 1, i + 2);
    this.triangle(i, i + 2, i + 3);
  }

  /** A box around a centre, with its edges softened by `bevel`. */
  box(w: number, h: number, d: number, bevel = 0) {
    const x = w / 2, y = h / 2, z = d / 2;
    if (bevel <= 0) {
      this.face([-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]);
      this.face([x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]);
      this.face([x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]);
      this.face([-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]);
      this.face([-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]);
      this.face([-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]);
      return this;
    }
    // Each corner has three vertices, one per face, whose normals lean towards the neighbours
    const e = Math.min(bevel, x * 0.98, y * 0.98, z * 0.98);
    const id: number[][] = [];
    for (let c = 0; c < 8; c++) {
      const sx = c & 1 ? 1 : -1, sy = c & 2 ? 1 : -1, sz = c & 4 ? 1 : -1;
      id.push([
        this.vertex(sx * x, sy * (y - e), sz * (z - e), sx, 0, 0),
        this.vertex(sx * (x - e), sy * y, sz * (z - e), 0, sy, 0),
        this.vertex(sx * (x - e), sy * (y - e), sz * z, 0, 0, sz)
      ]);
    }
    const quad = (p: number, q: number, r: number, s: number) => {
      this.triangle(p, q, r);
      this.triangle(p, r, s);
    };
    quad(id[1][0], id[3][0], id[7][0], id[5][0]);
    quad(id[0][0], id[4][0], id[6][0], id[2][0]);
    quad(id[2][1], id[6][1], id[7][1], id[3][1]);
    quad(id[0][1], id[1][1], id[5][1], id[4][1]);
    quad(id[4][2], id[5][2], id[7][2], id[6][2]);
    quad(id[0][2], id[2][2], id[3][2], id[1][2]);
    quad(id[1][0], id[1][2], id[3][2], id[3][0]);
    quad(id[0][2], id[0][0], id[2][0], id[2][2]);
    quad(id[5][2], id[5][0], id[7][0], id[7][2]);
    quad(id[4][0], id[4][2], id[6][2], id[6][0]);
    quad(id[2][0], id[6][0], id[6][1], id[2][1]);
    quad(id[3][1], id[7][1], id[7][0], id[3][0]);
    quad(id[0][1], id[4][1], id[4][0], id[0][0]);
    quad(id[1][0], id[5][0], id[5][1], id[1][1]);
    quad(id[2][2], id[2][1], id[3][1], id[3][2]);
    quad(id[6][1], id[6][2], id[7][2], id[7][1]);
    quad(id[0][1], id[0][2], id[1][2], id[1][1]);
    quad(id[4][2], id[4][1], id[5][1], id[5][2]);
    for (let c = 0; c < 8; c++) {
      const odd = ((c & 1) + ((c >> 1) & 1) + ((c >> 2) & 1)) % 2 === 1;
      if (odd) this.triangle(id[c][0], id[c][1], id[c][2]);
      else this.triangle(id[c][0], id[c][2], id[c][1]);
    }
    return this;
  }

  /** A shape spun around the y axis. Points run from bottom to top as [radius, height]. */
  lathe(points: readonly Point2[], sides = 12, sharp = false) {
    const rows = points.length;
    const normalAt = (i: number, j: number): Point2 => {
      const [r0, y0] = points[Math.max(0, i)];
      const [r1, y1] = points[Math.min(rows - 1, j)];
      const length = Math.hypot(r1 - r0, y1 - y0) || 1;
      return [(y1 - y0) / length, -(r1 - r0) / length];
    };
    const ring = ([radius, y]: Point2, [nr, ny]: Point2) => {
      const start = this.vertexCount;
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        this.vertex(Math.sin(t) * radius, y, Math.cos(t) * radius, Math.sin(t) * nr, ny, Math.cos(t) * nr);
      }
      return start;
    };
    const join = (low: number, high: number) => {
      for (let k = 0; k < sides; k++) {
        this.triangle(low + k, low + k + 1, high + k + 1);
        this.triangle(low + k, high + k + 1, high + k);
      }
    };
    if (sharp) {
      for (let i = 0; i < rows - 1; i++) join(ring(points[i], normalAt(i, i + 1)), ring(points[i + 1], normalAt(i, i + 1)));
      return this;
    }
    let before = ring(points[0], normalAt(0, 1));
    for (let i = 1; i < rows; i++) {
      const next = ring(points[i], normalAt(i - 1, i + 1));
      join(before, next);
      before = next;
    }
    return this;
  }

  /** An upright cylinder, or cone, standing on the ground, closed at the top. */
  post(bottom: number, top: number, height: number, sides = 10) {
    return this.lathe([[bottom, 0], [top, height], [0, height]], sides, true);
  }

  /** A round bar between two points. */
  bar(p: readonly number[], q: readonly number[], radius: number, sides = 8) {
    const from = new Vector3(p[0], p[1], p[2]);
    const along = new Vector3(q[0], q[1], q[2]).sub(from);
    const length = along.length();
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize());
    const e = new Euler().setFromQuaternion(turn, 'YXZ');
    return this.at(p[0], p[1], p[2], (s) => s.lathe([[0, 0], [radius, 0], [radius, length], [0, length]], sides, true), e.x, e.y, e.z);
  }

  /** A flat outline, counter-clockwise in x and y, given thickness along z. */
  plate(outline: readonly Point2[], depth: number) {
    const half = depth / 2;
    for (const side of [1, -1]) {
      const start = this.vertexCount;
      for (const [x, y] of outline) this.vertex(x, y, half * side, 0, 0, side);
      for (let i = 1; i < outline.length - 1; i++) {
        if (side > 0) this.triangle(start, start + i, start + i + 1);
        else this.triangle(start, start + i + 1, start + i);
      }
    }
    if (depth > 0) {
      for (let i = 0; i < outline.length; i++) {
        const p = outline[i];
        const q = outline[(i + 1) % outline.length];
        this.face([p[0], p[1], half], [p[0], p[1], -half], [q[0], q[1], -half], [q[0], q[1], half]);
      }
    }
    return this;
  }

  /**
   * Pulls an outline along a row of places. `place(i, x, y)` gives the position of outline point
   * (x, y) at place `i`. Faces the side that is on the right going along the outline.
   */
  sweep(outline: readonly Point2[], count: number, place: (i: number, x: number, y: number) => readonly number[]) {
    for (let k = 0; k < outline.length - 1; k++) {
      const [x0, y0] = outline[k];
      const [x1, y1] = outline[k + 1];
      const start = this.vertexCount;
      for (let i = 0; i < count; i++) {
        const p = place(i, x0, y0);
        const q = place(i, x1, y1);
        const o = i < count - 1 ? place(i + 1, x0, y0) : place(i - 1, x0, y0);
        const way = i < count - 1 ? 1 : -1;
        a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        b.set((o[0] - p[0]) * way, (o[1] - p[1]) * way, (o[2] - p[2]) * way);
        a.cross(b).normalize();
        const { x, y, z } = a;
        this.vertex(p[0], p[1], p[2], x, y, z);
        this.vertex(q[0], q[1], q[2], x, y, z);
        if (i > 0) {
          const j = start + i * 2;
          this.triangle(j - 2, j - 1, j + 1);
          this.triangle(j - 2, j + 1, j);
        }
      }
    }
    return this;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('aSurface', new BufferAttribute(new Float32Array(this.surfaces), 4));
    geometry.setIndex(this.vertexCount > 65535
      ? new BufferAttribute(new Uint32Array(this.index), 1)
      : new BufferAttribute(new Uint16Array(this.index), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

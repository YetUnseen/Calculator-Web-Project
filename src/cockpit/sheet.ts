import type { Builder } from '../render/Builder';

export type P3 = readonly [number, number, number];
/** A builder that may be told to leave out small things. */
type Drawer = Builder & { readonly fine?: boolean };

/** Which of so many lines of points are drawn: every second one, or fewer, where a rough shape will do. */
function picked(count: number, fine: boolean) {
  const step = fine || count < 7 ? 1 : count < 24 ? 2 : 3, out: number[] = [];
  for (let i = 0; i < count - 1; i += step) out.push(i);
  return [...out, count - 1];
}

/** A smooth surface through a grid of points. @param exact none of them may be left out */
export function sheet(b: Drawer, rows: number, cols: number, at: (i: number, j: number) => P3, exact = false) {
  const across = picked(cols, exact || b.fine !== false), grid = picked(rows, exact || b.fine !== false).map((i) => across.map((j) => at(i, j)));
  rows = grid.length;
  cols = across.length;
  const start = b.vertexCount;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const p = grid[i][Math.max(0, j - 1)], q = grid[i][Math.min(cols - 1, j + 1)];
      const r = grid[Math.max(0, i - 1)][j], s = grid[Math.min(rows - 1, i + 1)][j];
      const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
      const bx = s[0] - r[0], by = s[1] - r[1], bz = s[2] - r[2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1;
      b.vertex(...grid[i][j], nx / l, ny / l, nz / l);
    }
  }
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const v = start + i * cols + j;
      b.triangle(v - cols - 1, v - cols, v);
      b.triangle(v - cols - 1, v, v - 1);
    }
  }
}

/** Rounds the corners of a line of points, given as [a, b, radius]. */
export function rounded(points: readonly (readonly [number, number, number?])[], steps = 5): [number, number][] {
  const out: [number, number][] = [];
  points.forEach(([x, y, r = 0], i) => {
    if (r === 0 || i === 0 || i === points.length - 1) {
      out.push([x, y]);
      return;
    }
    const [px, py] = points[i - 1], [qx, qy] = points[i + 1];
    const lp = Math.hypot(px - x, py - y), lq = Math.hypot(qx - x, qy - y);
    const k = Math.min(r, lp * 0.49, lq * 0.49);
    const a = [x + ((px - x) / lp) * k, y + ((py - y) / lp) * k], c = [x + ((qx - x) / lq) * k, y + ((qy - y) / lq) * k];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * x + t * t * c[0], u * u * a[1] + 2 * u * t * y + t * t * c[1]]);
    }
  });
  return out;
}

/** A tube with an oval cross-section along a path. */
export function tube(b: Drawer, path: readonly P3[], rx: number, ry: number, sides = 12) {
  sheet(b, path.length, sides + 1, (i, j) => {
    const [x, y, z] = path[i];
    const a = (j / sides) * Math.PI * 2;
    return [x + Math.cos(a) * rx, y + Math.sin(a) * ry, z + Math.sin(a) * ry * 0.4];
  });
}

/** Rounds the corners of a closed line of points, given as [a, b, radius]. */
export function roundedLoop(points: readonly (readonly [number, number, number?])[], steps = 4): [number, number][] {
  const n = points.length;
  return points.flatMap((_, i) => rounded([points[(i + n - 1) % n], points[i], points[(i + 1) % n]], steps).slice(1, -1));
}

/** A rectangle with round corners around the middle, counter-clockwise. */
export const roundRect = (w: number, h: number, r: number, steps = 4): [number, number][] =>
  roundedLoop([[-w / 2, -h / 2, r * 1.3], [w / 2, -h / 2, r * 1.3], [w / 2, h / 2, r * 1.3], [-w / 2, h / 2, r * 1.3]], steps);

/** A plate of any outline, counter-clockwise, with its front at z = 0 and the front's edge softened. */
export function slab(b: Drawer, outline: readonly (readonly [number, number])[], depth: number, bevel = 0.0015, dome = 0) {
  if (b.fine === false && outline.length > 10) outline = outline.filter((_, i) => i % 2 === 0);
  const n = outline.length;
  const out = outline.map((_, i) => {
    const [px, py] = outline[(i + n - 1) % n], [qx, qy] = outline[(i + 1) % n];
    const l = Math.hypot(qx - px, qy - py) || 1;
    return [(qy - py) / l, -(qx - px) / l] as const;
  });
  const ring = (inset: number, z: number, nz: number) => {
    const start = b.vertexCount, side = Math.sqrt(Math.max(0, 1 - nz * nz));
    outline.forEach(([x, y], i) => b.vertex(x - out[i][0] * inset, y - out[i][1] * inset, z, out[i][0] * side, out[i][1] * side, nz));
    return start;
  };
  const join = (low: number, high: number) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.triangle(low + i, low + j, high + j);
      b.triangle(low + i, high + j, high + i);
    }
  };
  const back = ring(0, -depth, 0), edge = ring(0, -bevel, 0), front = ring(bevel, 0, 0.94);
  if (b.fine === false) join(back, front);
  else {
    join(back, edge);
    join(edge, front);
  }
  const middle = b.vertex(outline.reduce((sum, [x]) => sum + x, 0) / n, outline.reduce((sum, [, y]) => sum + y, 0) / n, dome, 0, 0, 1);
  const flat = ring(bevel, 0, dome ? 0.94 : 1);
  for (let i = 0; i < n; i++) b.triangle(middle, flat + i, flat + ((i + 1) % n));
}

/** A frame around a hole: from one outline to another with as many points, softened on both sides. */
export function frame(b: Builder, outline: readonly (readonly [number, number])[], hole: readonly (readonly [number, number])[], depth: number, bevel = 0.0012) {
  const n = outline.length;
  const ring = (points: readonly (readonly [number, number])[], z: number, way: number, nz: number) => {
    const start = b.vertexCount;
    points.forEach(([x, y], i) => {
      const [px, py] = points[(i + n - 1) % n], [qx, qy] = points[(i + 1) % n], l = Math.hypot(qx - px, qy - py) || 1;
      const nx = ((qy - py) / l) * way, ny = (-(qx - px) / l) * way, side = Math.sqrt(Math.max(0, 1 - nz * nz));
      b.vertex(x - nx * bevel * (z === 0 ? 1 : 0), y - ny * bevel * (z === 0 ? 1 : 0), z, nx * side, ny * side, nz);
    });
    return start;
  };
  const rings = [ring(outline, -depth, 1, 0), ring(outline, -bevel, 1, 0.2), ring(outline, 0, 1, 0.95), ring(hole, 0, -1, 0.95), ring(hole, -bevel, -1, 0.2), ring(hole, -depth, -1, 0)];
  for (let k = 1; k < rings.length; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, low = rings[k - 1], high = rings[k];
      b.triangle(low + i, low + j, high + j);
      b.triangle(low + i, high + j, high + i);
    }
  }
}

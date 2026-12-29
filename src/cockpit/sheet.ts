import type { Builder } from '../render/Builder';

export type P3 = readonly [number, number, number];

/** A smooth surface through a grid of points. */
export function sheet(b: Builder, rows: number, cols: number, at: (i: number, j: number) => P3) {
  const grid = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => at(i, j)));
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
export function tube(b: Builder, path: readonly P3[], rx: number, ry: number, sides = 12) {
  sheet(b, path.length, sides + 1, (i, j) => {
    const [x, y, z] = path[i];
    const a = (j / sides) * Math.PI * 2;
    return [x + Math.cos(a) * rx, y + Math.sin(a) * ry, z + Math.sin(a) * ry * 0.4];
  });
}

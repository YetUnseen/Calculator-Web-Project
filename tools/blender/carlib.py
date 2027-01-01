"""
Models cars in Blender. A body is a smooth solid made of height fields - one for each side one looks from -
whose outlines come from measured photographs. Panels, lamps, windows and grilles are cut out of its skin along
drawn lines; everything that is mounted on it is modelled with Blender's own tools.

Metres. x: to the car's right, y: up from the road, z: back from the front bumper. Only the right half is made.
"""
import math
import bpy  # first: it brings the others
import bmesh, numpy as np, shapely
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates, spline_filter
from shapely.geometry import LineString, Polygon, box
from skimage.measure import marching_cubes

STEP = 0.004


def curve(points, soft=0.02):
    """A smooth line through points; `soft` rounds what corners it has."""
    if callable(points): return points
    if np.isscalar(points): return lambda t: np.full(np.shape(t), float(points))
    p = np.array(points, float)
    if len(p) == 1: return lambda t: np.full(np.shape(t), p[0, 1])
    lo, hi = p[0, 0] - 0.3, p[-1, 0] + 0.3
    t = np.arange(lo, hi, 0.002)
    y = PchipInterpolator(p[:, 0], p[:, 1])(np.clip(t, p[0, 0], p[-1, 0])) if len(p) > 2 else np.interp(t, p[:, 0], p[:, 1])
    # Goes on straight beyond its ends
    for end, d in ((0, 1), (-1, -1)):
        slope = (p[end + d, 1] - p[end, 1]) / (p[end + d, 0] - p[end, 0]) if len(p) > 1 else 0
        out = t < p[0, 0] if end == 0 else t > p[-1, 0]
        y[out] = p[end, 1] + slope * (t[out] - p[end, 0]) * 0.6
    y = gaussian_filter1d(y, soft / 0.002)
    return lambda s: np.interp(s, t, y)


class Field:
    """A height drawn over a plane (u, v)."""

    def __init__(self, u, v, lines, bulge=0.0, soft_u=0.012):
        self.u0, self.v0 = u[0], v[0]
        self.u = np.arange(u[0], u[1] + STEP, STEP)
        self.v = np.arange(v[0], v[1] + STEP, STEP)
        n = len(lines)
        at = np.array([curve(l[0])(self.u) for l in lines])
        up = np.array([curve(l[1])(self.u) for l in lines])
        soft = [l[2] if len(l) > 2 else 0.03 for l in lines]
        if np.isscalar(bulge): bulge = [bulge] * (n - 1)
        bulges = np.array([curve(b)(self.u) for b in bulge])
        h = np.empty((len(self.u), len(self.v)))
        for i in range(len(self.u)):
            a, b = at[:, i], up[:, i]
            a = np.maximum.accumulate(a + np.arange(n) * 1e-5)
            row = np.interp(self.v, a, b)
            for s, e in ((0, 1), (-1, -2)):
                out = self.v < a[0] if s == 0 else self.v > a[-1]
                slope = (b[e] - b[s]) / (a[e] - a[s]) if abs(a[e] - a[s]) > 1e-3 else 0
                row[out] = b[s] + np.clip(slope, -6, 6) * (self.v[out] - a[s])
            for k in range(n - 1):
                if abs(bulges[k, i]) < 1e-6: continue
                t = (self.v - a[k]) / max(a[k + 1] - a[k], 1e-4)
                row += np.where((t > 0) & (t < 1), 4 * t * (1 - t), 0) * bulges[k, i]
            h[i] = row
        # Each line has its own softness
        levels = [0.005, 0.014, 0.032, 0.07]
        stack = [gaussian_filter1d(h, s / STEP, axis=1, mode='nearest') for s in levels]
        want = np.zeros_like(h); weight = np.full_like(h, 1e-3); want += 0.03 * 1e-3
        for k in range(n):
            w = np.exp(-((self.v[None] - at[k][:, None]) / 0.05) ** 2)
            want += w * soft[k]; weight += w
        want = gaussian_filter(want / weight, 6)
        place = np.interp(want, levels, range(len(levels)))
        low = np.clip(place.astype(int), 0, len(levels) - 2); f = place - low
        stack = np.array(stack)
        ii, jj = np.indices(h.shape)
        h = stack[low, ii, jj] * (1 - f) + stack[low + 1, ii, jj] * f
        self.h = gaussian_filter1d(h, soft_u / STEP, axis=0, mode='nearest')
        self.c = None

    def mask(self, shape, soft):
        """How far each place lies inside a drawn shape, with soft edges."""
        shape = shape if hasattr(shape, 'contains') else Polygon(shape)
        x0, y0, x1, y1 = shape.bounds; pad = soft * 4 + STEP * 2
        shape = shape.buffer(2e-4); m = np.zeros_like(self.h)
        i = (self.u > x0 - pad) & (self.u < x1 + pad); j = (self.v > y0 - pad) & (self.v < y1 + pad)
        if not i.any() or not j.any(): return m
        uu, vv = np.meshgrid(self.u[i], self.v[j], indexing='ij')
        block = shapely.contains_xy(shape, uu, vv).astype(float)
        m[np.ix_(i, j)] = gaussian_filter(block, soft / STEP, mode='nearest')
        return m

    def press(self, shape, amount, soft=0.012):
        self.h += amount * self.mask(shape, soft); return self

    def ridge(self, points, amount, wide=0.03, narrow=None):
        """A crease along a line: rises over `wide` on its left, and falls over `narrow` on its right."""
        line = LineString(points); narrow = narrow or wide
        x0, y0, x1, y1 = line.bounds; pad = max(wide, narrow) * 3
        i = np.where((self.u > x0 - pad) & (self.u < x1 + pad))[0]; j = np.where((self.v > y0 - pad) & (self.v < y1 + pad))[0]
        uu, vv = np.meshgrid(self.u[i], self.v[j], indexing='ij')
        d = shapely.distance(line, shapely.points(uu, vv))
        p = np.array(points, float); s = np.zeros_like(d); near = np.full_like(d, 1e9)
        for a, b in zip(p[:-1], p[1:]):
            e = b - a; t = np.clip(((uu - a[0]) * e[0] + (vv - a[1]) * e[1]) / max(e @ e, 1e-12), 0, 1)
            q = np.hypot(uu - a[0] - t * e[0], vv - a[1] - t * e[1]); c = e[0] * (vv - a[1]) - e[1] * (uu - a[0])
            s = np.where(q < near, np.sign(c), s); near = np.minimum(near, q)
        # Fades towards both ends
        along = shapely.line_locate_point(line, shapely.points(uu, vv)) / line.length
        fade = np.clip(np.minimum(along, 1 - along) * 6, 0, 1); fade = fade * fade * (3 - 2 * fade)
        w = np.where(s > 0, wide, narrow)
        self.h[np.ix_(i, j)] += amount * np.exp(-(d / w) ** 1.6) * fade
        return self

    def add(self, f):
        uu, vv = np.meshgrid(self.u, self.v, indexing='ij'); self.h += f(uu, vv); return self

    def __call__(self, u, v):
        if self.c is None: self.c = spline_filter(self.h, 3, mode='nearest')
        return map_coordinates(self.c, [(np.ravel(u) - self.u0) / STEP, (np.ravel(v) - self.v0) / STEP], order=3, prefilter=False, mode='nearest').reshape(np.shape(u))


def smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * h * k / 6


def smin(a, b, k):
    return -smax(-a, -b, k)


class View:
    """Looks at the car along `d`; drawings are made in the plane across it."""

    def __init__(self, u, v, d):
        self.a = np.array([u, v], float).T; self.d = np.array(d, float)

    def __call__(self, p): return np.asarray(p) @ self.a


SIDE = View([0, 0, 1], [0, 1, 0], [-1, 0, 0])
FRONT = View([1, 0, 0], [0, 1, 0], [0, 0, 1])
REAR = View([1, 0, 0], [0, 1, 0], [0, 0, -1])
TOP = View([0, 0, 1], [1, 0, 0], [0, -1, 0])


def corner(angle, rear=False):
    """Looks at a corner of the car: from the side at 90 degrees, from its end at 0."""
    s, c = math.sin(math.radians(angle)), math.cos(math.radians(angle))
    z = -c if rear else c
    return View([c, 0, s if not rear else -s], [0, 1, 0], [-s, 0, z])


def smooth(points, closed=True, n=8, tight=0.5):
    """Rounds a drawn outline (centripetal spline through its points). A point with a third number `0` stays a corner."""
    p = [np.array(q[:2], float) for q in points]; sharp = [len(q) > 2 for q in points]; out = []; m = len(p)
    for i in range(m if closed else m - 1):
        b, c = p[i], p[(i + 1) % m]
        a = p[i - 1] if (closed or i > 0) and not sharp[i] else b * 2 - c
        d = p[(i + 2) % m] if (closed or i + 2 < m) and not sharp[(i + 1) % m] else c * 2 - b
        ta, tb, tc = (max(np.linalg.norm(q), 1e-6) ** tight for q in (b - a, c - b, d - c))
        m1 = ((b - a) / ta - (c - a) / (ta + tb) + (c - b) / tb) * tb; m2 = ((c - b) / tb - (d - b) / (tb + tc) + (d - c) / tc) * tb
        for k in range(n):
            t = k / n; out.append(tuple((2 * t**3 - 3 * t**2 + 1) * b + (t**3 - 2 * t**2 + t) * m1 + (-2 * t**3 + 3 * t**2) * c + (t**3 - t**2) * m2))
    if not closed: out.append(tuple(p[-1]))
    return out


def shape(points, n=8): return Polygon(smooth(points, n=n)).buffer(0)
def rounded(poly, r): return poly.buffer(-r).buffer(r * 2).buffer(-r)
def stroke(points, width, n=8, straight=False): return LineString(points if straight else smooth(points, False, n)).buffer(width / 2, cap_style='flat')
def mirrored(poly): return shapely.transform(poly, lambda q: q * [-1, 1])


class Skin:
    """The body's surface as triangles, each belonging to a region."""

    def __init__(self, field, lo, hi, cell=0.011):
        self.field = field
        n = [int(math.ceil((h - l) / cell)) + 1 for l, h in zip(lo, hi)]
        axes = [lo[i] + np.arange(n[i]) * cell for i in range(3)]
        x, y, z = np.meshgrid(*axes, indexing='ij')
        values = field(x.ravel(), y.ravel(), z.ravel()).reshape(x.shape)
        v, f, _, _ = marching_cubes(values, 0.0)
        self.v = v * cell + np.array(lo)
        f = f[:, ::-1] if self._inward(f) else f
        self.f = f.astype(np.int64)
        self.v[np.abs(self.v[:, 0]) < 1e-6, 0] = 0
        self.snap()
        self.region = np.zeros(len(self.f), int)
        self.names = ['body']

    def _inward(self, f):
        a, b, c = (self.v[f[:, i]] for i in range(3)); n = np.cross(b - a, c - a); mid = (a + b + c) / 3
        g = self.gradient(mid[::50]); return (np.einsum('ij,ij->i', n[::50], g) < 0).mean() > 0.5

    def gradient(self, p, e=0.0015):
        g = np.stack([self.field(*(p + e * np.eye(3)[i]).T) - self.field(*(p - e * np.eye(3)[i]).T) for i in range(3)], 1)
        return g / (2 * e)

    def snap(self, which=slice(None), steps=4):
        p = self.v[which]; middle = p[:, 0] < 1e-6
        for _ in range(steps):
            g = self.gradient(p); g[middle, 0] = 0
            d = self.field(*p.T)[:, None] * g / np.maximum((g * g).sum(1, keepdims=True), 0.05)
            size = np.linalg.norm(d, axis=1, keepdims=True); p = p - d * np.minimum(1, 0.01 / np.maximum(size, 1e-9))
        p[middle, 0] = 0; self.v[which] = p

    def normals(self, p):
        g = self.gradient(p); g[p[:, 0] < 1e-6, 0] = 0
        return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)

    def face_normals(self):
        a, b, c = (self.v[self.f[:, i]] for i in range(3)); n = np.cross(b - a, c - a)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)

    def id(self, name):
        if name not in self.names: self.names.append(name)
        return self.names.index(name)

    def cut(self, name, view, poly, only=None, where=None, facing=0.05):
        """Cuts a drawn shape into the skin and gives it a name. `only`: just within these regions; `where(p)`: just there."""
        rid = self.id(name)
        if poly.is_empty: return rid
        shapely.prepare(poly)
        uv = view(self.v); x0, y0, x1, y1 = poly.bounds; t = uv[self.f]
        near = (t[:, :, 0].max(1) > x0) & (t[:, :, 0].min(1) < x1) & (t[:, :, 1].max(1) > y0) & (t[:, :, 1].min(1) < y1)
        near &= self.face_normals() @ view.d < -facing
        if only is not None: near &= np.isin(self.region, [self.id(o) for o in ([only] if isinstance(only, str) else only)])
        if where is not None: near &= where(self.v[self.f].mean(1))
        k = np.where(near)[0]
        if not len(k): print('nothing cut for', name); return rid
        tris = shapely.polygons(t[k]); inside = shapely.contains_properly(poly, tris); cross = ~inside & shapely.intersects(poly, tris)
        self.region[k[inside]] = rid
        new_v, new_f, new_r, gone, index = [], [], [], [], {}
        base = len(self.v)

        def vertex(q, face, corner_uv, inv):
            d = np.linalg.norm(corner_uv - q, axis=1)
            if d.min() < 1e-6: return int(face[d.argmin()])
            s, r = inv @ (q - corner_uv[0]); w = np.array([1 - s - r, s, r]); p = w @ self.v[face]
            key = tuple(np.round(p / 2e-5).astype(int))
            for a in (0, 1, -1):
                for b in (0, 1, -1):
                    for c in (0, 1, -1):
                        hit = index.get((key[0] + a, key[1] + b, key[2] + c))
                        if hit is not None: return hit
            index[key] = base + len(new_v); new_v.append(p); return index[key]

        for face_id, tri in zip(k[cross], tris[cross]):
            face = self.f[face_id]; c = t[face_id]; m = np.array([c[1] - c[0], c[2] - c[0]]).T; det = np.linalg.det(m)
            if abs(det) < 1e-12: continue
            inv = np.linalg.inv(m); a = shapely.intersection(poly, tri)
            if a.area < 1e-10: continue
            b = shapely.difference(tri, poly); gone.append(face_id)
            for part, r in ((a, rid), (b, self.region[face_id])):
                for g in shapely.get_parts(part):
                    if g.geom_type != 'Polygon' or g.area < 1e-11: continue
                    for q in shapely.get_parts(shapely.constrained_delaunay_triangles(g)):
                        co = np.array(q.exterior.coords)[:3]; ids = [vertex(o, face, c, inv) for o in co]
                        if len(set(ids)) < 3: continue
                        p, q = co[1] - co[0], co[2] - co[0]; area = p[0] * q[1] - p[1] * q[0]
                        if (area > 0) != (det > 0): ids = ids[::-1]
                        new_f.append(ids); new_r.append(r)
        if new_v:
            self.v = np.vstack([self.v, new_v])
            self.snap(slice(base, None), 2)
        keep = np.ones(len(self.f), bool); keep[gone] = False
        self.f = np.vstack([self.f[keep], np.array(new_f, int).reshape(-1, 3)]); self.region = np.concatenate([self.region[keep], np.array(new_r, int)])
        return rid

    def faces(self, *names): return np.isin(self.region, [self.id(n) for n in names])

    def rename(self, name, to, where):
        at = self.faces(name); mid = self.v[self.f].mean(1); at &= where(mid, self.face_normals()); self.region[at] = self.id(to)

    def drop(self, *names):
        keep = ~self.faces(*names); self.f = self.f[keep]; self.region = self.region[keep]

    def rim(self, *names):
        """The edges around some regions, as pairs of points, each with the region on its left."""
        f = self.f[self.faces(*names)]; e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        big = len(self.v); key = e[:, 0] * big + e[:, 1]; back = e[:, 1] * big + e[:, 0]
        e = e[~np.isin(key, back)]
        return e[~((self.v[e[:, 0], 0] < 1e-6) & (self.v[e[:, 1], 0] < 1e-6))]


class Car:
    """Collects finished meshes: points, normals, triangles and what each is made of."""

    def __init__(self, name):
        self.name = name; self.parts = []

    def mesh(self, v, n, f, material): self.parts.append((np.asarray(v, float), np.asarray(n, float), np.asarray(f, int), material))

    def skin(self, skin, materials):
        """`materials`: region -> material. Regions left out are not made."""
        for name, material in materials.items():
            if name not in skin.names: continue
            f = skin.f[skin.faces(name)]
            if not len(f): continue
            used, back = np.unique(f, return_inverse=True); p = skin.v[used]
            self.mesh(p, skin.normals(p), back.reshape(-1, 3), material)

    def sink(self, skin, names, push, floor, wall, shrink=1.0, steps=1):
        """Sinks regions into the body: `push` is the way its floor moves. Leaves their place in the skin empty."""
        names = [names] if isinstance(names, str) else names
        push = np.array(push, float); f = skin.f[skin.faces(*names)]
        if not len(f): return
        used, back = np.unique(f, return_inverse=True); p = skin.v[used]
        move = lambda q: (q + (push(q) if callable(push) else push))
        if floor: self.mesh(move(p), skin.normals(p), back.reshape(-1, 3), floor)
        if wall:
            e = skin.rim(*names); a, b = skin.v[e[:, 0]], skin.v[e[:, 1]]; c, d = move(b), move(a)
            n = np.cross(b - a, d - a); n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
            # Neighbouring walls share their light
            acc = np.zeros_like(skin.v); np.add.at(acc, e[:, 0], n); np.add.at(acc, e[:, 1], n)
            sm = acc / np.maximum(np.linalg.norm(acc, axis=1, keepdims=True), 1e-9)
            na = np.where((sm[e[:, 0]] * n).sum(1, keepdims=True) > 0.7, sm[e[:, 0]], n); nb = np.where((sm[e[:, 1]] * n).sum(1, keepdims=True) > 0.7, sm[e[:, 1]], n)
            m = len(e); i = np.arange(m)
            v = np.vstack([a, b, c, d]); nn = np.vstack([na, nb, nb, na])
            self.mesh(v, nn, np.vstack([np.stack([i, i + m, i + 2 * m], 1), np.stack([i, i + 2 * m, i + 3 * m], 1)]), wall)

    def bm(self, bm, material, smooth_angle=35, matrix=None, mirror=False):
        """Takes over something made with Blender's tools."""
        me = bpy.data.meshes.new('part'); bmesh.ops.triangulate(bm, faces=bm.faces); 
        if matrix is not None: bm.transform(matrix)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free(); self.take(me, material, smooth_angle); bpy.data.meshes.remove(me)

    def take(self, me, material, smooth_angle=35):
        me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(smooth_angle)); me.calc_loop_triangles()
        if not len(me.loop_triangles): return
        v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
        loops = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', loops)
        n = np.array([c.vector for c in me.corner_normals]); t = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('loops', t)
        key = np.round(np.hstack([v[loops] * 1e5, n * 200])).astype(int); _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        self.mesh(v[loops][first], n[first], back.ravel()[t].reshape(-1, 3), material)

    # --- things made with Blender's tools ---
    def subsurf(self, verts, faces, material, levels=3, creases=(), smooth_angle=60):
        """A subdivision surface from a coarse cage."""
        me = bpy.data.meshes.new('cage'); me.from_pydata(verts, [], faces); me.validate()
        ob = bpy.data.objects.new('cage', me); bpy.context.collection.objects.link(ob)
        m = ob.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = levels
        if creases:
            at = me.attributes.new('crease_edge', 'FLOAT', 'EDGE'); sharp = {tuple(sorted(e[:2])): e[2] for e in creases}
            for e in me.edges: at.data[e.index].value = sharp.get(tuple(sorted(e.vertices)), 0)
        dg = bpy.context.evaluated_depsgraph_get(); done = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        b = bmesh.new(); b.from_mesh(done); self.bm(b, material, smooth_angle); bpy.data.objects.remove(ob); bpy.data.meshes.remove(done); bpy.data.meshes.remove(me)

    def tube(self, path, r, material, closed=False, sides=8, up=(0, 1, 0), flat=1.0):
        """A rod along a path; `flat` squashes it across `up`."""
        p = [Vector(q) for q in path]; b = bmesh.new(); rings = []; m = len(p); side = None
        for i, q in enumerate(p):
            a = p[(i - 1) % m] if closed or i > 0 else q; c = p[(i + 1) % m] if closed or i < m - 1 else q
            t = (c - a).normalized(); s = t.cross(Vector(up)); s = s.normalized() if s.length > 1e-4 else t.orthogonal().normalized(); o = s.cross(t)
            rr = r(i / max(m - 1, 1)) if callable(r) else r
            rings.append([b.verts.new(q + s * math.cos(k / sides * math.tau) * rr * flat + o * math.sin(k / sides * math.tau) * rr) for k in range(sides)])
        for i in range(m if closed else m - 1):
            for k in range(sides): b.faces.new((rings[i][k], rings[i][(k + 1) % sides], rings[(i + 1) % m][(k + 1) % sides], rings[(i + 1) % m][k]))
        if not closed: b.faces.new(rings[0][::-1]); b.faces.new(rings[-1])
        self.bm(b, material, 50)

    def lathe(self, profile, material, at, axis=(0, 0, 1), sides=32, squash=(1, 1), smooth_angle=35, out=False):
        """Turns a profile of (radius, along) around an axis. Lengths run into the car, or out of it when `out`."""
        b = bmesh.new(); rings = []
        for r, z in profile: rings.append([b.verts.new((math.cos(k / sides * math.tau) * r * squash[0], math.sin(k / sides * math.tau) * r * squash[1], z)) for k in range(sides)] if r > 1e-6 else [b.verts.new((0, 0, z))])
        for p, q in zip(rings[:-1], rings[1:]):
            for k in range(sides):
                e = (k + 1) % sides; loop = [p[k % len(p)], p[e % len(p)], q[e % len(q)], q[k % len(q)]]; loop = list(dict.fromkeys(loop))
                if len(loop) > 2: b.faces.new(loop)
        rot = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4()
        me = bpy.data.meshes.new('l'); bmesh.ops.triangulate(b, faces=b.faces); b.transform(Matrix.Translation(at) @ rot)
        if out: bmesh.ops.reverse_faces(b, faces=b.faces)
        b.normal_update(); b.to_mesh(me); b.free(); self.take(me, material, smooth_angle); bpy.data.meshes.remove(me)

    def plate(self, poly, material, place, thick=0.004, bevel=0.001, angle=35):
        """A flat shape with some thickness. `place(u, v, w)` puts its points into the car, w outwards."""
        for g in shapely.get_parts(poly):
            if g.geom_type != 'Polygon' or g.area < 1e-8: continue
            b = bmesh.new(); vs = {}
            g = shapely.segmentize(g, 0.05)
            for q in shapely.get_parts(shapely.constrained_delaunay_triangles(g)):
                loop = []
                for c in list(q.exterior.coords)[:3]:
                    k = (round(c[0], 6), round(c[1], 6))
                    if k not in vs: vs[k] = b.verts.new((k[0], k[1], 0))
                    loop.append(vs[k])
                try: b.faces.new(loop)
                except ValueError: pass
            for f in b.faces:
                f.normal_update()
                if f.normal.z < 0: f.normal_flip()
            if thick > 0:
                back = [e for e in b.edges if e.is_boundary]; r = bmesh.ops.extrude_edge_only(b, edges=back); down = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
                for v in down: v.co.z = -thick
            for v in b.verts: v.co = Vector(place(*v.co))
            me = bpy.data.meshes.new('p'); b.normal_update(); b.to_mesh(me); b.free()
            self._facing(me, place, g); self.take(me, material, angle); bpy.data.meshes.remove(me)

    def _facing(self, me, place, g):
        # Turns the whole piece round if its place mirrored it
        o = np.array(place(0, 0, 0)); x, y, w = (np.array(place(*e)) - o for e in np.eye(3) * 1e-3)
        if np.dot(np.cross(x, y), w) < 0: me.flip_normals()

    def box(self, size, at, material, bevel=0.003, rot=None, segments=2):
        b = bmesh.new(); bmesh.ops.create_cube(b, size=1); bmesh.ops.scale(b, vec=size, verts=b.verts)
        if bevel: bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=segments, affect='EDGES', profile=0.5)
        m = Matrix.Translation(at) @ (rot.to_4x4() if rot else Matrix.Identity(4)); self.bm(b, material, 50, m)


def hexes(area, pitch, wall, stretch=1.0):
    """The walls of a honeycomb within a shape."""
    x0, y0, x1, y1 = area.bounds; cells = []; h = pitch * math.sqrt(3) / 2; r = pitch / math.sqrt(3) - wall / 2 / math.cos(math.pi / 6)
    for j in range(int((y1 - y0) / h) + 3):
        for i in range(int((x1 - x0) / pitch / stretch) + 3):
            cx = x0 + (i + (j % 2) / 2 - 0.5) * pitch * stretch; cy = y0 + (j - 0.5) * h
            cells.append(Polygon([(cx + math.sin(a) * r * stretch, cy + math.cos(a) * r) for a in np.arange(6) * math.pi / 3]))
    return area.difference(shapely.union_all(cells))


def poly3(view, points, n=8, smoothed=True):
    """A drawn shape from points on the car itself. A fourth number keeps a corner sharp."""
    uv = [tuple(view(q[:3])) + ((0,) if len(q) > 3 else ()) for q in points]
    return Polygon(smooth(uv, n=n) if smoothed else [q[:2] for q in uv]).buffer(0)


class Kit:
    """Things every car has: shut lines, arches, door handles, mirrors, a floor."""

    def __init__(self, skin, car):
        self.s, self.c = skin, car; tree = BVHTree.FromPolygons(skin.v.tolist(), skin.f.tolist()); self.tree = tree

    def on(self, view, u, v, lift=0.0):
        """The place on the skin seen at (u, v), and which way it faces."""
        o = view.a @ np.array([u, v], float) - view.d * 9; h = self.tree.ray_cast(Vector(o), Vector(view.d))
        p = np.array(h[0]); n = self.s.normals(p[None])[0]; return p + n * lift, n

    def gap(self, view, points, width=0.0045, straight=False, **more):
        self.s.cut('gap', view, stroke(points, width, straight=straight), only=more.pop('only', 'body'), **more)

    def ring(self, view, poly, width, name='gap', **more): self.s.cut(name, view, poly.buffer(width / 2).difference(poly.buffer(-width / 2)), only=more.pop('only', 'body'), **more)

    def follow(self, view, poly_or_line, lift=0.0, every=0.02):
        line = poly_or_line.exterior if hasattr(poly_or_line, 'exterior') else poly_or_line
        n = max(6, int(line.length / every)); closed = hasattr(poly_or_line, 'exterior'); out = []
        for i in range(n if closed else n + 1):
            q = line.interpolate(i / n, normalized=True)
            try: out.append(tuple(self.on(view, q.x, q.y, lift)[0]))
            except TypeError: pass
        return out

    def arch(self, z, y, rx, ry, low=0.1):
        a = np.linspace(-0.35, math.pi + 0.35, 48); p = [(z + math.cos(t) * rx, y + math.sin(t) * ry) for t in a]
        self.s.cut('arch', SIDE, Polygon([(p[0][0], low)] + p + [(p[-1][0], low)]), where=lambda q: q[:, 0] > 0.5, facing=0.0)

    def wells(self, wheels, arches, turn=0.5, down=None):
        """The housings round the wheels. `turn`: how far they reach below the axle, as an angle; `down`: the height their ends go straight down to."""
        for (x, y, z, r, w), (rx, ry) in zip(wheels, arches):
            a = np.linspace(-turn, math.pi + turn, 26); out, inn = x + w / 2 - 0.035, x - w / 2 - 0.12; b = bmesh.new()
            at = [(math.sin(t), math.cos(t), None) for t in a]
            if down is not None: at = [(0, at[0][1], down)] + at + [(0, at[-1][1], down)]; a = at
            # Going down they stay behind a sill that is tucked under
            tuck = lambda s, low: 0 if down is None else 0.05 if low is not None else 0.05 * min(1, max(0, -s / turn - 0.3))
            rows = [[b.verts.new((q - tuck(s, low) * (q == out), y + s * (ry + 0.012 + k) if low is None else low, z + c * (rx + 0.012 + k))) for s, c, low in at] for q, k in ((out, 0.0), (x, .012), (inn, .012))]
            for p, q in zip(rows[:-1], rows[1:]):
                for i in range(len(a) - 1): b.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
            c = b.verts.new((inn, y, z))
            for i in range(len(a) - 1): b.faces.new((rows[2][i], rows[2][i + 1], c))
            if down is not None: b.faces.new((rows[2][-1], rows[2][0], c))
            me = bpy.data.meshes.new('w'); b.normal_update(); b.to_mesh(me); b.free(); v = np.array([q.co for q in me.vertices]); mid = np.array([x, y, z])
            for f in me.polygons:
                if np.dot(np.array(f.normal), mid - np.array(f.center)) < 0 and abs(f.normal[0]) < .8: f.flip()
                elif abs(f.normal[0]) >= .8 and f.normal[0] < 0: f.flip()
            self.c.take(me, 'under', 40); bpy.data.meshes.remove(me)

    def handle(self, z, y, length=0.215, height=0.032, strip=True, lift=0.017, material='paint', tilt=0.0):
        """A pull handle lying before a scooped cup."""
        pts = []
        for t in np.linspace(-0.5, 0.5, 11):
            p, n = self.on(SIDE, z + t * length, y + t * length * tilt); pts.append(tuple(p + n * (lift * (1 - (2 * t) ** 6) + 0.002)))
        self.c.tube(pts, lambda t: height / 2 * (1 - 0.35 * abs(2 * t - 1) ** 3), material, sides=12, flat=0.42)
        if strip: self.c.tube([(p[0] + 0.0055, p[1] - 0.001, p[2]) for p in pts[1:-1]], 0.0035, 'chrome', sides=6)

    def mirror(self, at, size, base, stalk='gloss', cap='cap', lower='gloss', shape=None):
        """A door mirror: the housing as a subdivision surface, its glass and its foot."""
        w, h, d = size; x, y, z = at
        cage = shape or [
            # x, y, z of eight points at the back rim and eight further forward, from the inner end round
            (-.5, -.42, .5), (.1, -.5, .5), (.5, -.3, .42), (.5, .25, .42), (.1, .48, .5), (-.5, .44, .5),
            (-.52, -.40, .0), (.1, -.46, -.05), (.47, -.28, .02), (.47, .22, .02), (.1, .46, -.05), (-.52, .42, .0),
            (-.45, -.26, -.36), (.05, -.30, -.42), (.34, -.2, -.28), (.34, .14, -.28), (.05, .28, -.42), (-.45, .26, -.36)]
        v = [(x + a * w, y + b * h, z + c * d) for a, b, c in cage]; f = []
        for r in (0, 6):
            for k in range(6): e = (k + 1) % 6; f.append((r + k, r + e, r + 6 + e, r + 6 + k))
        f += [(12, 13, 16, 17), (13, 14, 15, 16)]; lip = [(k, (k + 1) % 6, 1.0) for k in range(6)]
        self.c.subsurf(v, f + [(5, 4, 1, 0), (4, 3, 2, 1)], cap, 3, lip)
        # Glass, a little inside its frame
        o = [(x + a * w * .86, y + b * h * .82, z + c * d + .002) for a, b, c in cage[:6]]; poly = Polygon([(q[0], q[1]) for q in o]).buffer(.012).buffer(-.004)
        self.c.plate(poly, 'mirror', lambda u, k, t: (u, k, z + d * .5 - max(0, u - x - .1 * w) / w * d * .2 + .0015 + t), 0)
        b = np.array(base); a = np.array([x - w * .35, y - h * .42, z - d * .02])
        self.c.tube([tuple(b), tuple(b * .5 + a * .5 + [0, -.004, 0]), tuple(a)], lambda t: .020 + .006 * abs(2 * t - 1), stalk, sides=10, flat=1.9)

    def shell(self, materials):
        s = self.s; s.rename('body', 'under', lambda p, n: (n[:, 1] < -0.75) & (p[:, 1] < 0.5)); self.c.skin(s, {'body': 'paint', 'under': 'under', 'gap': 'gap', **materials})


def smooth3(points, n=6):
    """A smooth line through points of the car."""
    p = np.array(points, float); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); s = np.linspace(0, t[-1], (len(p) - 1) * n + 1)
    return np.stack([PchipInterpolator(t, p[:, i])(s) for i in range(3)], 1)


def field_z(skin, x, y, end='front'):
    """Where nose or tail lies at (x, y); cheaper than looking for it on the finished skin."""
    f = skin.nose if end == 'front' else skin.back
    return f(np.array([x]), np.array([y]))[0]


def roundel(car, at, axis, r=0.041, only=''):
    """A round badge without anyone's mark on it. `only`: ':left' or ':right' for a badge beside the middle."""
    car.lathe([(0, .0035), (r * .62, .003), (r * .64, .0022)], 'satin' + only, at, axis, 28, out=True); car.lathe([(r * .64, .003), (r * .9, .003)], 'gloss' + only, at, axis, 28, out=True); car.lathe([(r * .9, .0032), (r * .95, .0045), (r, .003), (r, -.006)], 'chrome' + only, at, axis, 28, out=True)

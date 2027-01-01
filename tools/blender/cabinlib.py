"""Shapes for the parts inside the cars. A part is a field of distances, as a sculptor would see it: soft unions of limbs, pads with
round edges, grooves. It is turned into triangles (this needs scikit-image), gets its light baked in, and is packed by tools/cabin.mjs."""
import json, math, os
import numpy as np
import shapely
from scipy.ndimage import distance_transform_edt, map_coordinates
from shapely.geometry import Polygon
from skimage.measure import marching_cubes
from carlib import smooth, rounded, stroke
from finish import Rays, around

# What the points of a part are made of. The game gives every car's cabin its own materials for these, see src/cockpit/kit.ts
ROLES = ['leather', 'insert', 'metal', 'dark', 'gloss', 'mark', 'accent', 'stitch', 'skin', 'flush', 'nail', 'cloth', 'glow', 'badge']
LOOKS = {'leather': (0x26272a, .55, 0), 'insert': (0x3a3c40, .8, 0), 'metal': (0xa4abb0, .28, 1), 'dark': (0x121315, .6, 0), 'gloss': (0x08090a, .12, 0), 'mark': (0xe6eaee, .5, 0), 'accent': (0xa01818, .35, 0),
         'stitch': (0xb9bdc2, .8, 0), 'skin': (0xc08a6c, .5, 0), 'flush': (0xb87560, .48, 0), 'nail': (0xd6a48c, .3, 0), 'cloth': (0x2c3440, .95, 0), 'glow': (0xffffff, .5, 0), 'badge': (0xc4cbd0, .2, 1)}


def smin(a, b, k):
    """Union of two shapes that flow into each other over a distance k."""
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k): return -smin(-a, -b, k)


class Space:
    """A box of places, a cell apart. Shapes are worked out at each of them."""
    def __init__(self, low, high, cell):
        self.low, self.cell = np.array(low, float), cell
        n = [int(math.ceil((b - a) / cell)) + 1 for a, b in zip(low, high)]
        self.x, self.y, self.z = np.meshgrid(*[np.arange(k, dtype=np.float32) * cell + a for k, a in zip(n, low)], indexing='ij')

    def limb(self, a, b, ra, rb, flat=None):
        """A round bar between two places, thicker at one end. `flat`: (way, factor) makes it thinner in one direction."""
        a, b = np.array(a, float), np.array(b, float); d = b - a; p = [self.x - a[0], self.y - a[1], self.z - a[2]]
        t = np.clip((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / max(d @ d, 1e-9), 0, 1); q = [p[i] - d[i] * t for i in range(3)]; r = ra + (rb - ra) * t
        if flat is None: return np.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) - r
        way, factor = np.array(flat[0], float), flat[1]; way /= np.linalg.norm(way); s = q[0] * way[0] + q[1] * way[1] + q[2] * way[2]
        l = np.sqrt(np.maximum(q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - s * s, 0) + (s / factor) ** 2)
        # Distances along the squeezed direction are shorter than they seem
        return (l - r) * np.where(np.abs(s / factor) > l * .7, factor, 1)

    def ball(self, at, r, size=(1, 1, 1)):
        m = min(size); return (np.sqrt(((self.x - at[0]) / size[0]) ** 2 + ((self.y - at[1]) / size[1]) ** 2 + ((self.z - at[2]) / size[2]) ** 2) - r) * m

    def area(self, poly):
        """Distance to the edge of a flat outline, negative inside, at every x and y."""
        x, y = self.x[:, :, 0], self.y[:, :, 0]; inside = shapely.contains_xy(poly, x, y); line = poly.boundary
        fine = shapely.distance(shapely.points(x, y), line); return np.where(inside, -fine, fine).astype(np.float32)

    def pad(self, poly, low, high, r, top=None, r2=None):
        """An outline made thick from z = low to high, with edges rounded by r at the front. `top(x, y)` adds to its front's height."""
        d = self.area(poly)[:, :, None]; lift = 0 if top is None else top(self.x[:, :, 0], self.y[:, :, 0])[:, :, None]; front = self.z - high - lift; back = low - self.z
        def edge(a, b, r): return np.minimum(np.maximum(a + r, b + r), 0) + np.hypot(np.maximum(a + r, 0), np.maximum(b + r, 0)) - r
        return np.maximum(edge(d, front, r), back if r2 is None else edge(d, back, r2))

    def mesh(self, field, role='dark', near=None, half=False):
        """Triangles where the field is zero. `near`: fields that hide this one: what lies inside them goes. `half`: it ends at x = 0, where its mirror image begins."""
        if field.min() >= 0 or field.max() <= 0: return None
        v, f, _, _ = marching_cubes(field, 0.0); g = np.gradient(field, edge_order=1)
        n = np.stack([map_coordinates(c, v.T, order=1, mode='nearest') for c in g], 1); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        if near is not None:
            deep = map_coordinates(near, v.T, order=1, mode='nearest') < -self.cell * .8; f = f[~deep[f].all(1)]
        p = v * self.cell + self.low
        if half: n[p[:, 0] < self.cell * .5, 0] = 0; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        c = p[f]; out = np.einsum('ij,ij->i', np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]), n[f].mean(1)); f = np.where((out < 0)[:, None], f[:, ::-1], f)
        used, back = np.unique(f, return_inverse=True); return p[used], n[used], back.reshape(-1, 3), np.full(len(used), ROLES.index(role), np.uint8)


class Part:
    """Meshes that belong together, in the same space."""
    def __init__(self, name, half=False, scale=1.0): self.name, self.half, self.scale, self.meshes = name, half, scale, []

    def add(self, mesh):
        if mesh is not None and len(mesh[2]): self.meshes.append(mesh)
        return self

    def whole(self):
        v, n, f, m, base = [], [], [], [], 0
        for a, b, c, d in self.meshes: v.append(a); n.append(b); f.append(c + base); m.append(d); base += len(a)
        return np.vstack(v) * self.scale, np.vstack(n), np.vstack(f), np.concatenate(m)

    def shade(self, v, n, f, around_it=(), rays=48, far=.06):
        """How much light gets to each point between the parts."""
        c = [v[f]] + [q for q in around_it]
        if self.half: c += [c[0][:, ::-1] * [-1, 1, 1]]
        tree = Rays(np.vstack(c)); out = np.empty(len(v))
        for at in range(0, len(v), 20000):
            p, q = v[at:at + 20000], n[at:at + 20000]; hit = tree.reach(np.repeat(p + q * .0006, rays, 0), around(q, rays).reshape(-1, 3), far).reshape(-1, rays)
            out[at:at + 20000] = np.where(hit >= far, 1, (hit / far) ** .8 * .85).mean(1)
        return out

    def save(self, folder, around_it=(), far=.06):
        v, n, f, m = self.whole(); ao = self.shade(v, n, f, around_it, far=far); os.makedirs(folder, exist_ok=True)
        head = json.dumps({'points': len(v), 'triangles': len(f), 'half': self.half, 'roles': ROLES}).encode(); head += b' ' * (-len(head) % 4)
        with open(os.path.join(folder, self.name + '.part'), 'wb') as out:
            out.write(len(head).to_bytes(4, 'little') + head)
            for a, kind in ((v, '<f4'), (n, '<f4'), (f, '<u4'), (m, 'u1'), (np.clip(ao * 255, 0, 255), 'u1')): out.write(a.astype(kind).tobytes())
        return v, n, f, m, ao


def torus(r, a, b, start=-.7, end=.7, steps=60, sides=18, at=(0, 0, 0)):
    """A piece of a steering wheel's rim as corners of triangles, to cast shadows. Angles from +x, counter-clockwise."""
    t = np.linspace(start, end, steps)[:, None]; c = np.linspace(0, 2 * math.pi, sides + 1)[None]; rr = r + np.cos(c) * a
    p = np.stack([np.cos(t) * rr + at[0], np.sin(t) * rr + at[1], np.broadcast_to(np.sin(c) * b + at[2], rr.shape if rr.shape[0] > 1 else (steps, sides + 1))], 2)
    i, j = np.meshgrid(np.arange(steps - 1), np.arange(sides), indexing='ij'); g = lambda i, j: p[i, j]
    return np.concatenate([np.stack([g(i, j), g(i + 1, j + 1), g(i + 1, j)], 2).reshape(-1, 3, 3), np.stack([g(i, j), g(i, j + 1), g(i + 1, j + 1)], 2).reshape(-1, 3, 3)])

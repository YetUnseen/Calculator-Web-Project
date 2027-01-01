"""More tools for cars: things that keep one profile along a path, patches of ribbed glass, slats, wings, pipes."""
from carlib import *


def sweep(car, profile, path, material, up=(0, 1, 0), closed=False, angle=35, ends=True, grow=None):
    """Runs a profile of (outwards, up) along a path that goes round the car from the middle of its nose towards its tail.
    `grow(t)`: how much larger the profile is there, one number or one for each direction."""
    p = np.array(path, float); m = len(p); u = np.array(up, float); b = bmesh.new(); rings = []
    step = np.diff(np.vstack([p, p[:1]]) if closed else p, axis=0); step /= np.maximum(np.linalg.norm(step, axis=1, keepdims=True), 1e-9)
    for i in range(m):
        a = step[i - 1] if closed or i > 0 else step[i]; c = step[i] if closed or i < m - 1 else step[i - 1]
        t = a + c; t /= np.linalg.norm(t); o = np.cross(u, t); o /= np.linalg.norm(o); w = np.cross(t, o)
        # Corners keep their width
        wide = 1 / max(np.dot(np.cross(u, a) / np.linalg.norm(np.cross(u, a)), o), .5); g = grow(i / max(m - 1, 1)) if grow else 1; g = (g, g) if np.isscalar(g) else g
        rings.append([b.verts.new(p[i] + o * q[0] * wide * g[0] + w * q[1] * g[1]) for q in profile])
    n = len(profile)
    for i in range(m if closed else m - 1):
        for k in range(n): b.faces.new((rings[i][k], rings[i][(k + 1) % n], rings[(i + 1) % m][(k + 1) % n], rings[(i + 1) % m][k]))
    if not closed:
        first, last = b.faces.new(rings[0][::-1]), b.faces.new(rings[-1]); bmesh.ops.recalc_face_normals(b, faces=b.faces)
        # What lies in the middle of the car needs no end
        if not ends or abs(p[0, 0]) < 1e-6: b.faces.remove(first)
        if not ends: b.faces.remove(last)
    else: bmesh.ops.recalc_face_normals(b, faces=b.faces)
    me = bpy.data.meshes.new('s'); bmesh.ops.triangulate(b, faces=b.faces); b.to_mesh(me); b.free(); car.take(me, material, angle); bpy.data.meshes.remove(me)


def bent(points, r, n=5):
    """A line through points, with its corners rounded to a radius."""
    p = [np.array(q, float) for q in points]; out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = a - b, c - b; lu, lv = np.linalg.norm(u), np.linalg.norm(v); k = min(r, lu * .49, lv * .49); s, e = b + u / lu * k, b + v / lv * k
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, n)]
    return np.array(out + [p[-1]])


def rrect(w, h, r, n=3, at=(0, 0)):
    """The outline of a rounded box, for profiles."""
    out = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for a in np.radians(np.linspace(a0, a0 + 90, n)): out.append((at[0] + sx * (w / 2 - r) + math.cos(a) * r, at[1] + sy * (h / 2 - r) + math.sin(a) * r))
    return out


def patch(car, material, place, us, vs, flip=False):
    """A surface from a function of two directions, `place(u, v)` with whole arrays."""
    u, v = np.meshgrid(us, vs, indexing='ij'); e = 1e-4; at = lambda a, b: np.stack(np.broadcast_arrays(*place(a, b)), -1).reshape(-1, 3).astype(float)
    p = at(u, v); n = np.cross(at(u + e, v) - at(u - e, v), at(u, v + e) - at(u, v - e)); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)
    i, j = np.meshgrid(np.arange(len(us) - 1), np.arange(len(vs) - 1), indexing='ij'); a = (i * len(vs) + j).ravel(); b = a + len(vs)
    f = np.vstack([np.stack([a, b, b + 1], 1), np.stack([a, b + 1, a + 1], 1)])
    if flip: n = -n; f = f[:, ::-1]
    car.mesh(p, n, f, material)


def flutes(car, material, z, x0, x1, y0, y1, pitch=.012, depth=.0022, across=False, rows=5):
    """Lamp glass with ribs, lying at `z(x, y)` and seen from the front (from the back: give `z` and a negative depth)."""
    n = max(2, round(((y1 - y0) if across else (x1 - x0)) / pitch)); fine = np.linspace(0, 1, n * 4 + 1); wave = lambda t: depth * np.abs(np.sin(t * n * math.pi))
    xs, ys = (np.linspace(x0, x1, rows), y0 + (y1 - y0) * fine) if across else (x0 + (x1 - x0) * fine, np.linspace(y0, y1, rows))
    if across: place = lambda x, y: (x, y, z(x, y) - wave((y - y0) / (y1 - y0)))
    else: place = lambda x, y: (x, y, z(x, y) - wave((x - x0) / (x1 - x0)))
    patch(car, material, place, xs, ys, flip=depth > 0)


def lamp(car, at, r, axis=(0, 0, 1), core='projector', bezel='dark', depth=.05):
    """A round lamp: a bright ring in the front, a bowl, and the lens in its middle."""
    car.lathe([(r * 1.06, .012), (r * 1.06, 0), (r, -.003), (r * .95, .002)], 'chrome', at, axis, 28); car.lathe([(r * .95, .002), (r * .8, depth * .55), (r * .52, depth)], bezel, at, axis, 28)
    car.lathe([(0, depth * .35), (r * .28, depth * .4), (r * .47, depth * .62), (r * .52, depth)], core, at, axis, 24)


def pipe(car, at, w, h=None, r=None, material='chrome', wall=.0035, depth=.14, axis=(0, 0, -1), dark='hole'):
    """The end of an exhaust, round or a rounded box of w x h, opening along `axis`."""
    h = h or w; r = min(r or min(w, h) / 2, min(w, h) / 2 - 1e-4); x, y, z = at; s = -axis[2]; loop = lambda k: rrect(w + k * 2, h + k * 2, r + k, 6)
    rows = [(0, -depth), (0, -.012), (.0012, -.003), (wall * .5, 0), (wall - .0008, -.0025), (wall, -.010), (wall, -depth)]
    b = bmesh.new(); rings = [[b.verts.new((x + u, y + v, z + s * q)) for u, v in loop(k)] for k, q in rows]; n = len(rings[0])
    for p, q in zip(rings[:-1], rings[1:]):
        for i in range(n): b.faces.new((p[i], p[(i + 1) % n], q[(i + 1) % n], q[i]))
    f0 = [b.faces.new(rings[0])]; bmesh.ops.recalc_face_normals(b, faces=b.faces); mid = Vector((x, y, z)); b.normal_update()
    # The inside looks to the middle, whatever Blender made of it
    probe = b.faces[1]
    if (probe.normal @ (mid - probe.calc_center_median())) * (1 if probe.normal.z ** 2 < .5 else -1) < 0: bmesh.ops.reverse_faces(b, faces=b.faces)
    b.faces.remove(f0[0]); me = bpy.data.meshes.new('e'); bmesh.ops.triangulate(b, faces=b.faces); b.to_mesh(me); b.free(); car.take(me, material, 40); bpy.data.meshes.remove(me)
    car.plate(Polygon(loop(-.0005)), dark, lambda u, v, t: (x + u, y + v, z + s * (-depth * .62 + t)), 0)


def arch_lip(field, z, y, r, amount=.008, wide=.016, low=.2):
    """Presses the raised edge of a wheel arch into a flank."""
    return field.add(lambda u, v: amount * np.exp(-((np.hypot(u - z, v - y) - r) / wide) ** 2) * np.clip((v - low) / .06, 0, 1))


def slat(car, at, path, width, thick, material='black', tilt=0.0):
    """One bar of a grille along a path, `width` deep into the car and tilted by degrees."""
    c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt)); prof = [(a * c - b * s, a * s + b * c) for a, b in rrect(width, thick, thick * .45, 3)]
    sweep(car, prof, [np.add(q, at) for q in path], material, ends=False)


def loft(car, loops, material, angle=40, caps=(True, True), closed=True):
    """A skin over a row of outlines with the same number of points each, such as a wing's post or a bent plate."""
    b = bmesh.new(); rings = [[b.verts.new(tuple(map(float, q))) for q in loop] for loop in loops]; n = len(rings[0])
    for p, q in zip(rings[:-1], rings[1:]):
        for i in range(n if closed else n - 1): b.faces.new((p[i], p[(i + 1) % n], q[(i + 1) % n], q[i]))
    if caps[0]: b.faces.new(rings[0][::-1])
    if caps[1]: b.faces.new(rings[-1])
    car.bm(b, material, angle)


def housing(k, at, size, material='cap', glass=.90, base=None, stalk='black', square=1.0, tilt=0.0, toe=.16):
    """A door mirror with flatter sides than `Kit.mirror`: a box with soft edges that gets narrower to the front.
    `square` 0..1: how much of a box it is. `base`: where its foot stands on the door."""
    w, h, d = size; x, y, z = at; c = k.c; rot = math.radians(tilt)
    def ring(f, back, n=9):
        out = []
        for a in np.linspace(0, 2 * math.pi, 4 * n, endpoint=False):
            e = 2 / (2 + 3 * square); u = math.copysign(abs(math.cos(a)) ** e, math.cos(a)) * w / 2 * f; v = math.copysign(abs(math.sin(a)) ** e, math.sin(a)) * h / 2 * f
            # The outer end is a little lower than the inner one
            v *= 1 - .16 * (u / w + .5); out.append((x + u * math.cos(rot) - v * math.sin(rot), y + v * math.cos(rot) + u * math.sin(rot), z + back - max(0, u) * toe * (1 if back > 0 else -.3)))
        return out
    c_ = [(.93, d * .47), (.97, d * .5), (1, d * .47), (1, d * .25), (.975, -d * .05), (.90, -d * .28), (.76, -d * .42), (.52, -d * .49), (.2, -d * .515)]
    loft(c, [ring(f, q) for f, q in c_], material, 50, (False, True)); inner = ring(glass, d * .44); flat = [ring(.93, d * .47), inner]
    loft(c, flat, 'black', 40, (False, False)); p = np.array(inner); n = np.cross(p[9] - p[0], p[18] - p[0]); n = n / np.linalg.norm(n); n = n if n[2] > 0 else -n
    m = p.mean(0); v = np.vstack([p, m]); i = np.arange(len(p)); f = np.stack([i, (i + 1) % len(p), np.full(len(p), len(p))], 1)
    q = np.cross(v[f[0, 1]] - v[f[0, 0]], v[f[0, 2]] - v[f[0, 0]]); c.mesh(v, np.tile(n, (len(v), 1)), f if q @ n > 0 else f[:, ::-1], 'mirror')
    if base is not None:
        a = np.array([x - w * .34, y - h * .40, z - d * .05]); q = np.array(base, float)
        c.tube([tuple(q), tuple(q * .5 + a * .5 + [0, -.006, 0]), tuple(a)], lambda t: .020 + .006 * abs(2 * t - 1), stalk, sides=10, flat=1.9)


def across(points, n=8):
    """A drawn shape that reaches over the middle of the car, from its right half: starts and ends at the middle (x = 0)."""
    left = [(-q[0],) + tuple(q[1:]) for q in points[::-1] if q[0] > 1e-6]
    return Polygon(smooth(list(points) + left, n=n)).buffer(0)


def round_tail(car, at, r, axis=(0, 0, 1), middle='red', ring=(.58, .90)):
    """A round tail lamp in a hole 3 cm deep: a black edge, a glass ring that glows, a chrome line and a darker middle. `at` lies on the skin."""
    lay = lambda p: [(q * r, h) for q, h in p][::-1]; a, b = ring; m = (a + b) / 2
    car.lathe(lay([(b + .015, -.022), (b + .02, -.008), (.965, -.003), (.995, -.004), (1.0, -.012)]), 'gloss', at, axis, 40, out=True)
    car.lathe(lay([(a + .01, -.020), (a + .015, -.012), (a + .05, -.0085), (m, -.0065), (b - .03, -.0085), (b, -.013), (b + .005, -.022)]), 'redbar', at, axis, 40, out=True)
    car.lathe(lay([(a - .055, -.020), (a - .045, -.0095), (a - .01, -.0095), (a, -.020)]), 'chrome', at, axis, 40, out=True)
    car.lathe(lay([(0, -.0085), (a * .45, -.0095), (a * .8, -.012), (a - .06, -.018)]), middle, at, axis, 32, out=True)

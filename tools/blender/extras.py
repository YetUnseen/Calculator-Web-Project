"""More tools for cars: things that keep one profile along a path, patches of ribbed glass, slats, wings, pipes."""
from carlib import *
import finish


def made_of(**looks):
    """Adds materials that only some cars need: name=(colour, roughness, metal, kind), as in finish.py."""
    for name, look in looks.items():
        finish.MATERIALS[name] = look
        if name not in finish.NAMES: finish.NAMES.append(name)


def sweep(car, profile, path, material, up=(0, 1, 0), closed=False, angle=35, ends=True, grow=None):
    """Runs a profile of (outwards, up) along a path that goes round the car from the middle of its nose towards its tail.
    `grow(t)`: how much larger the profile is there, one number or one for each direction."""
    p = np.array(path, float); m = len(p); u = np.array(up, float); b = bmesh.new(); rings = []
    step = np.diff(np.vstack([p, p[:1]]) if closed else p, axis=0); step /= np.maximum(np.linalg.norm(step, axis=1, keepdims=True), 1e-9)
    for i in range(m):
        a = step[i - 1] if closed or i > 0 else step[i]; c = step[i] if closed or i < m - 1 else step[i - 1]
        # In the middle of the car the other half goes on
        if i == 0 and not closed and abs(p[0, 0]) < 1e-6 and abs(c[0]) > .5: a = c * [1, -1, -1]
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


def sym(half, n=8):
    """A smooth outline that is the same left and right, from its right half: points from the middle outwards and back to the middle."""
    return shape(list(half) + [(-q[0], *q[1:]) for q in half[::-1] if q[0] > 1e-6], n)


def oval(car, material, place, at, a, b, nu=33, nv=5, flip=False):
    """An elliptical patch of a surface given by `place(x, y)`."""
    patch(car, material, lambda u, v: place(at[0] + a * u, at[1] + b * v * np.sqrt(np.maximum(1 - u * u, 0) + .002)), np.linspace(-1, 1, nu), np.linspace(-1, 1, nv), flip)


def arches(car, skin, kit, wheels, sizes, low, deep=.035, reach=.24, material='paint'):
    """The edges of the wheel arches turned inwards, and what is behind them. Below `low` there is no edge: the body ends there."""
    n = len(car.parts); car.sink(skin, 'arch', (-deep, 0, 0), None, material)
    for i in range(n, len(car.parts)):
        v, m, f, name = car.parts[i]; car.parts[i] = (v, m, f[v[f][:, :, 1].min(1) > low], name)
    kit.wells(wheels, sizes, reach)

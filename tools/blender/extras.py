"""More tools for cars: things that keep one profile along a path, patches of ribbed glass, slats, wings, pipes."""
import os
from carlib import *
import finish
import mathutils.geometry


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


def facing(normal):
    """The view that looks straight at something with this normal, such as a lamp that leans back. Drawings in it: u sideways, v up."""
    n = np.array(normal, float); n /= np.linalg.norm(n); u = np.cross([0, 1, 0], n); u /= np.linalg.norm(u)
    if u[0] < 0: u = -u
    v = np.cross(n, u); v = v if v[1] > 0 else -v
    return View(u, v, -n)


def soft_normals(v, f):
    """Normals of a sheet of triangles, shared by neighbours."""
    a, b, c = (v[f[:, i]] for i in range(3)); q = np.cross(b - a, c - a); n = np.zeros_like(v)
    for i in range(3): np.add.at(n, f[:, i], q)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)


def opening(car, skin, names, push, floor='hole', wall='black', r=.004, lip='paint', steps=3):
    """Sinks regions into the body like `Car.sink`, with a rounded edge of radius `r`. `push`: the way its floor moves, or a function
    of points that says so for each, which makes ramps and scoops: where it is nothing, the floor stays level with the body."""
    names = [names] if isinstance(names, str) else names
    f = skin.f[skin.faces(*names)]
    if not len(f): return
    way = push if callable(push) else lambda q: np.broadcast_to(np.array(push, float), q.shape)
    if floor:
        used, back = np.unique(f, return_inverse=True); p = skin.v[used]; p = p + way(p); f = back.reshape(-1, 3); car.mesh(p, soft_normals(p, f), f, floor)
    e = skin.rim(*names); used, back = np.unique(e, return_inverse=True); e = back.reshape(-1, 2); p = skin.v[used]; n = skin.normals(p); go = way(p)
    t = np.zeros_like(p); d = p[e[:, 1]] - p[e[:, 0]]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-12); np.add.at(t, e[:, 0], d); np.add.at(t, e[:, 1], d)
    # Into the opening, along the surface
    d = np.cross(n, t); d[p[:, 0] < 1e-6, 0] = 0; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    deep = np.linalg.norm(go, axis=1, keepdims=True); k = np.minimum(r, deep * .45); m = len(p)
    if r > 0:
        a = np.linspace(0, math.pi / 2, steps + 1); v = np.vstack([p + d * k * math.sin(q) - n * k * (1 - math.cos(q)) for q in a]); nn = np.vstack([n * math.cos(q) + d * math.sin(q) for q in a]); out = []
        for j in range(steps): out += [np.stack([e[:, 0] + j * m, e[:, 1] + j * m, e[:, 1] + (j + 1) * m], 1), np.stack([e[:, 0] + j * m, e[:, 1] + (j + 1) * m, e[:, 0] + (j + 1) * m], 1)]
        car.mesh(v, nn, np.vstack(out), lip)
    if wall:
        a = p + d * k - n * k; b = p + d * k + go; q = np.cross(p[e[:, 1]] - p[e[:, 0]], b[e[:, 0]] - a[e[:, 0]]); w = np.zeros_like(p); np.add.at(w, e[:, 0], q); np.add.at(w, e[:, 1], q)
        w /= np.maximum(np.linalg.norm(w, axis=1, keepdims=True), 1e-15); f = np.vstack([np.stack([e[:, 0], e[:, 1], e[:, 1] + m], 1), np.stack([e[:, 0], e[:, 1] + m, e[:, 0] + m], 1)])
        car.mesh(np.vstack([a, b]), np.vstack([w, w]), f, wall)


def ramp(way, axis, start, end, curve=1.0):
    """For `opening`: a floor that sinks from nothing at `start` to the whole of `way` at `end`, along x (0), y (1) or z (2)."""
    w = np.array(way, float); return lambda p: w * np.clip((p[:, axis:axis + 1] - start) / (end - start), 0, 1) ** curve


def foil(car, sections, material, n=12, tip=True):
    """A wing from the middle of the car outwards. Each section: (x, front edge (z, y), back edge (z, y), thickness, bend downwards),
    the last two as parts of its depth."""
    s = (1 - np.cos(np.linspace(0, math.pi, n))) / 2; b = bmesh.new(); rings = []
    for x, a, e, thick, bend in sections:
        a, e = np.array(a, float), np.array(e, float); c = e - a; deep = np.linalg.norm(c); u = c / deep; w = np.array([-u[1], u[0]])
        half = 5 * thick * (.2969 * np.sqrt(s) - .126 * s - .3516 * s ** 2 + .2843 * s ** 3 - .1015 * s ** 4) + .004 * s; mid = -bend * 4 * s * (1 - s)
        over = [a + u * deep * q + w * deep * (m + h) for q, m, h in zip(s, mid, half)]; under = [a + u * deep * q + w * deep * (m - h) for q, m, h in zip(s, mid, half)]
        rings.append([b.verts.new((x, q[1], q[0])) for q in over + under[-1:0:-1]])
    m = len(rings[0])
    for p, q in zip(rings[:-1], rings[1:]):
        for i in range(m): b.faces.new((p[i], p[(i + 1) % m], q[(i + 1) % m], q[i]))
    if tip: b.faces.new(rings[-1])
    car.bm(b, material, 40)


def slab(car, poly, material, place, thick=.012, bevel=.002, segments=2):
    """A plate with rounded edges on both sides: end plates, swan necks, blades, fins. `place(u, v, w)` puts it into the car."""
    for g in shapely.get_parts(poly):
        if g.geom_type != 'Polygon' or g.area < 1e-8: continue
        b = bmesh.new(); loop = [b.verts.new((u, v, thick / 2)) for u, v in list(g.exterior.simplify(2e-4).coords)[:-1]]; f = b.faces.new(loop); f.normal_update()
        if f.normal.z < 0: f.normal_flip()
        r = bmesh.ops.extrude_face_region(b, geom=[f]); down = [q for q in r['geom'] if isinstance(q, bmesh.types.BMVert)]
        for q in down: q.co.z = -thick / 2
        bmesh.ops.recalc_face_normals(b, faces=b.faces)
        if bevel: bmesh.ops.bevel(b, geom=[e for e in b.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-9], offset=bevel, segments=segments, affect='EDGES', profile=.5)
        bmesh.ops.triangulate(b, faces=b.faces)
        for q in b.verts: q.co = Vector(place(*q.co))
        bmesh.ops.recalc_face_normals(b, faces=b.faces); me = bpy.data.meshes.new('b'); b.to_mesh(me); b.free(); car.take(me, material, 40); bpy.data.meshes.remove(me)


def upright(x, lean=0.0):
    """Places what is drawn in the side view (z, y) at `x`, for `slab` and `Car.plate`; `lean`: how much further out it is per metre of height."""
    return lambda z, y, w: (x + w + y * lean, y, z)


def onto(kit, view=FRONT):
    """Where the skin lies at (u, v), quicker than `Kit.on`: for nets and bars that follow it."""
    d = Vector(view.d); back = view.d * 9
    def find(u, v):
        h = kit.tree.ray_cast(Vector(view.a @ np.array([u, v], float) - back), d)[0]
        return None if h is None else np.array(h)
    return find


def net(kit, material, view, area, push, pitch=.03, wall=.0045, stretch=1.0, bars=None):
    """A honeycomb behind an opening, moved from the skin by `push`; or `bars`: any other drawn lattice."""
    find = onto(kit, view); push = np.array(push, float); last = [np.zeros(3)]; n = view.d
    def place(u, v, t):
        p = find(u, v); last[0] = p if p is not None else view.a @ np.array([u, v], float) + n * (n @ last[0]); return tuple(last[0] + push + n * t * -1)
    kit.c.plate(bars if bars is not None else hexes(area, pitch, wall, stretch), material, place, 0)


def recolour(car, since, material, where, only=None):
    """Gives triangles of the parts from number `since` on another material where `where(middles)` says so."""
    for i, (v, n, f, m) in enumerate(car.parts[since:], since):
        if only and m != only: continue
        at = where(v[f].mean(1))
        if at.any(): car.parts[i] = (v, n, f[~at], m); car.parts.append((v, n, f[at], material))
    car.parts = [(v[u], n[u], b.reshape(-1, 3), m) for v, n, f, m in car.parts if len(f) for u, b in [np.unique(f, return_inverse=True)]]


def door_mirror(car, at, size, foot, outline=None, lower=-.18, cap='cap', dark='gloss', legs=1, tilt=0.0):
    """A door mirror with a rounded housing, a thin frame and its glass set into it. `at`: the middle of its back, `size`: width, height,
    depth; `outline`: its shape seen from behind, x outwards, in parts of its size; what lies under `lower` is dark; `foot`: where it stands
    on the door; `tilt`: how far its outer end lies back."""
    o = outline or [(-.50, -.18), (-.34, -.42), (.10, -.50), (.42, -.40), (.50, -.08), (.45, .32), (.26, .48), (-.20, .50), (-.44, .40)]
    p = np.array(Polygon(smooth(o, n=5)).buffer(0).exterior.coords)[:-1]; p = p if Polygon(p).exterior.is_ccw else p[::-1]; mid = p.mean(0); w, h, d = size; b = bmesh.new(); rings = []; x, y, z = at
    ring = lambda k, back, drop=0: [b.verts.new((x + (mid[0] + (u - mid[0]) * k) * w, y + (mid[1] + (v - mid[1]) * k) * h + drop, z + back + (mid[0] + (u - mid[0]) * k) * w * tilt)) for u, v in p]
    for t in (0, .06, .2, .4, .6, .78, .9, .97, 1): rings.append(ring((1 - t ** 2.6 * .985) ** .5, -d * t, -h * .06 * t ** 2))
    n = len(p); lip = [ring(1, 0), ring(.992, .003), ring(.965, .0045), ring(.935, .002), ring(.925, -.008)]; housing = [b.faces.new((e[i], e[(i + 1) % n], a[(i + 1) % n], a[i])) for a, e in zip(rings[:-1], rings[1:]) for i in range(n)] + [b.faces.new(rings[-1][::-1])]
    frame = [b.faces.new((a[i], a[(i + 1) % n], e[(i + 1) % n], e[i])) for a, e in zip(lip[:-1], lip[1:]) for i in range(n)]
    for f in frame: f.material_index = 1
    line = np.array([0, y + lower * h, 0]); bmesh.ops.bisect_plane(b, geom=list(b.verts) + list(b.edges) + list(b.faces), plane_co=line, plane_no=(0, 1, 0), dist=1e-6)
    for f in b.faces:
        if f.calc_center_median().y < line[1]: f.material_index = 1
    for which, material in ((0, cap), (1, dark)):
        c = b.copy(); bmesh.ops.delete(c, geom=[f for f in c.faces if f.material_index != which], context='FACES'); bmesh.ops.triangulate(c, faces=c.faces); c.normal_update()
        me = bpy.data.meshes.new('m'); c.to_mesh(me); c.free(); car.take(me, material, 50); bpy.data.meshes.remove(me)
    b.free()
    glass = Polygon([(mid[0] + (u - mid[0]) * .93, mid[1] + (v - mid[1]) * .93) for u, v in p])
    car.plate(shapely.transform(glass, lambda q: q * [w, h]), 'mirror', lambda u, v, t: (x + u, y + v, z - .007 + u * tilt + t), 0)
    a, foot = np.array([x - w * .24, y - h * .40, z - d * .45]), np.array(foot, float)
    for k in ([0] if legs == 1 else [-1, 1]):
        q = np.array([0, 0, d * .26 * k]); f = foot + q * 1.6; car.tube([tuple(e) for e in smooth3([f, f * .55 + (a + q) * .45 + [0, -.006, 0], a + q + [0, .012, 0]], 4)], lambda t: (.011 if legs > 1 else .014) + .008 * abs(2 * t - 1) ** 2, dark, sides=10, flat=1.0 if legs > 1 else 2.2, up=(0, 0, 1) if legs > 1 else (0, 1, 0))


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


def words(text, high, wide=1.0, font='/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'):
    """Writing as a shape round (0, 0), `high` the height of its capital letters. Without the font Blender's own does."""
    c = bpy.data.curves.new('words', 'FONT'); c.body = text; c.align_x = 'CENTER'; c.resolution_u = 2
    if os.path.exists(font): c.font = bpy.data.fonts.load(font, check_existing=True)
    o = bpy.data.objects.new('words', c); bpy.context.scene.collection.objects.link(o); me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles()
    p = np.array([v.co[:2] for v in me.vertices]); area = shapely.union_all([Polygon(p[list(t.vertices)]) for t in me.loop_triangles if t.area > 1e-9])
    bpy.data.objects.remove(o); bpy.data.curves.remove(c); k = high / .716; lo = .358
    return shapely.transform(area, lambda q: np.stack([q[:, 0] * k * wide, (q[:, 1] - lo) * k], 1))


def flat(car, poly, material, place, way):
    """A flat drawn shape as triangles that face `way`: `place(u, v)` puts its points into the car."""
    for g in getattr(poly, 'geoms', [poly]):
        if g.is_empty or g.geom_type != 'Polygon': continue
        rings = [np.array(r.coords)[:-1] for r in (g.exterior, *g.interiors)]; f = np.array(mathutils.geometry.tessellate_polygon([[Vector((*q, 0)) for q in r] for r in rings]))
        p = place(*np.vstack(rings).T); p = np.stack(np.broadcast_arrays(*p), -1).astype(float); n = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]]); back = n @ np.asarray(way, float) < 0
        f[back] = f[back][:, ::-1]; car.mesh(p, np.tile(np.asarray(way, float), (len(p), 1)), f, material)


def write(car, poly, material, place, way):
    """Writing across the middle of the car. Its left half is no mirror of the right one, so each is a part of its own. `place(x, v)`: x from the middle outwards;
    `way`: (0, 0, -1) to be read from the front, (0, 0, 1) from behind, (1, 0, 0) on both sides of the car: then x runs towards the rear."""
    big = box(0, -9, 99, 9); turn = lambda p: shapely.transform(p, lambda q: q * [-1, 1])
    if way[0]: flat(car, poly, material + ':right', place, way); flat(car, turn(poly), material + ':left', place, way); return
    near, far_ = poly.intersection(big), turn(poly).intersection(big)
    for p, side in ((near, 'right'), (far_, 'left')) if way[2] > 0 else ((near, 'left'), (far_, 'right')): flat(car, p, f'{material}:{side}', place, way)


def half_box(car, size, at, material, bevel=0.003, segments=2, rot=None):
    """A box across the middle of the car, of which only the right half is made."""
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1); bmesh.ops.scale(b, vec=size, verts=b.verts)
    if bevel: bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=segments, affect='EDGES', profile=0.5)
    bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
    car.bm(b, material, 50, Matrix.Translation(at) @ (rot.to_4x4() if rot else Matrix.Identity(4)))

"""Smoother bodies: height fields that run a true spline through their lines, sharp only along the lines that are marked as creases."""
from extras import *


def spline(at, up, end=(None, None)):
    """Second derivatives of natural cubic splines through (at, up), many at once: the first axis counts the points."""
    n = len(at); m = np.zeros_like(up)
    if n < 3: return m
    h = np.maximum(np.diff(at, axis=0), 1e-5); d = np.diff(up, axis=0) / h
    # Thomas' way through the three diagonals
    diag = 2 * (h[:-1] + h[1:]); rhs = 6 * (d[1:] - d[:-1]); c = np.zeros_like(diag); r = np.zeros_like(diag)
    c[0] = h[1] / diag[0]; r[0] = rhs[0] / diag[0]
    for i in range(1, n - 2): w = diag[i] - h[i] * c[i - 1]; c[i] = h[i + 1] / w; r[i] = (rhs[i] - h[i] * r[i - 1]) / w
    m[n - 2] = r[n - 3]
    for i in range(n - 4, -1, -1): m[i + 1] = r[i] - c[i] * m[i + 2]
    return m


class Loft(Field):
    """Lines are (where, height[, softness]). A softness makes a crease of about that radius; without one the surface runs smoothly through.
    `along`: how much every line is smoothed lengthwise. Where a line is a crease only in part, give its softness as a curve."""

    def __init__(self, u, v, lines, along=0.045, soft_u=0.006, reach=0.05):
        self.u0, self.v0 = u[0], v[0]; self.u = np.arange(u[0], u[1] + STEP, STEP); self.v = np.arange(v[0], v[1] + STEP, STEP); self.c = None
        n = len(lines); U, V = len(self.u), len(self.v)
        at = np.array([curve(l[0], along)(self.u) for l in lines]); up = np.array([curve(l[1], along)(self.u) for l in lines])
        for i in range(1, n): at[i] = np.maximum(at[i], at[i - 1] + 2e-3)
        crease = [len(l) > 2 and l[2] is not None for l in lines]; h = np.empty((U, V)); vv = np.broadcast_to(self.v, (U, V))
        stops = [0] + [i for i in range(1, n - 1) if crease[i]] + [n - 1]
        for a, b in zip(stops[:-1], stops[1:]):
            A, Y = at[a:b + 1], up[a:b + 1]; M = spline(A, Y)
            for i in range(b - a):
                x0, x1, y0, y1 = (q[:, None] for q in (A[i], A[i + 1], Y[i], Y[i + 1])); m0, m1 = M[i][:, None], M[i + 1][:, None]; w = np.maximum(x1 - x0, 1e-5)
                inside = (vv >= x0) & (vv < x1); p, q = (x1 - vv) / w, (vv - x0) / w; s = p * y0 + q * y1 + ((p ** 3 - p) * m0 + (q ** 3 - q) * m1) * w * w / 6
                h[inside] = s[inside]
            for first, i, j, o in ((True, 0, 1, a), (False, b - a, b - a - 1, b)):
                if o not in (0, n - 1): continue
                w = np.maximum(np.abs(A[j] - A[i]), 1e-5); slope = (Y[j] - Y[i]) / w - w / 6 * (2 * M[i] + M[j]); out = vv < A[i][:, None] if first else vv >= A[i][:, None]
                line = Y[i][:, None] + np.clip(slope, -6, 6)[:, None] * np.abs(vv - A[i][:, None]); h[out] = line[out]
        # Rounds the creases, each by its own softness
        levels = [0.003, 0.008, 0.018, 0.04]; stack = np.array([gaussian_filter1d(h, s / STEP, axis=1, mode='nearest') for s in levels])
        want = np.full((U, V), 0.012 * 1e-2); weight = np.full((U, V), 1e-2)
        for i in range(n):
            if not crease[i]: continue
            w = np.exp(-((vv - at[i][:, None]) / reach) ** 2); want += w * np.broadcast_to(curve(lines[i][2])(self.u), (U,))[:, None]; weight += w
        place = np.interp(want / weight, levels, range(len(levels))); low = np.clip(place.astype(int), 0, len(levels) - 2); f = place - low; ii, jj = np.indices((U, V))
        self.h = gaussian_filter1d(stack[low, ii, jj] * (1 - f) + stack[low + 1, ii, jj] * f, soft_u / STEP, axis=0, mode='nearest')

    def flare(self, z, y, r, out, wide=0.10, edge=0.012, low=0.18, high=9.0):
        """Swells round a wheel: rises gently from `wide` away towards a rolled edge at radius `r`."""
        def f(u, v):
            d = np.hypot(u - z, v - y) - r; rise = np.where(d > 0, np.exp(-(np.maximum(d - edge, 0) / wide) ** 1.7), 1)
            return out * rise * np.clip((v - low) / .10, 0, 1) * np.clip((high - v) / .06, 0, 1)
        return self.add(f)


def blend(points, soft=0.03): return curve(points, soft)


def on_front(k, x, y, back=0.0): return tuple(k.on(FRONT, x, y)[0] + [0, 0, back])
def on_rear(k, x, y, out=0.0): return tuple(k.on(REAR, x, y)[0] + [0, 0, out])
def on_side(k, z, y, out=0.0): return tuple(k.on(SIDE, z, y)[0] + [out, 0, 0])
def on_top(k, z, x, up=0.0): return tuple(k.on(TOP, z, x)[0] + [0, up, 0])


def strip(car, path, up, material, high, thick, closed=False, sides=8, ends=0.0):
    """A flat strip along a path: `up` says for each point which way it faces, `high` is its width across the path, `thick` how far it stands out."""
    path = np.array(path, float); up = np.array(up, float); m = len(path); b = bmesh.new(); rings = []
    for i in range(m):
        a = path[(i - 1) % m] if closed or i > 0 else path[i]; e = path[(i + 1) % m] if closed or i < m - 1 else path[i]
        t = (e - a) / max(np.linalg.norm(e - a), 1e-9); w = np.cross(t, up[i]); w /= max(np.linalg.norm(w), 1e-9); o = np.cross(w, t)
        q = i / max(m - 1, 1); g = 1 - ends * max(0, 1 - min(q, 1 - q) * 8) ** 2 if ends else 1
        rings.append([b.verts.new(path[i] + w * math.cos(j / sides * math.tau) * high / 2 * g + o * math.sin(j / sides * math.tau) * thick * g) for j in range(sides)])
    for i in range(m if closed else m - 1):
        for j in range(sides): b.faces.new((rings[i][j], rings[i][(j + 1) % sides], rings[(i + 1) % m][(j + 1) % sides], rings[(i + 1) % m][j]))
    if not closed: b.faces.new(rings[0][::-1]); b.faces.new(rings[-1])
    car.bm(b, material, 60)


def flush(k, view, points, material, high, thick, lift=0.0, closed=False, n=6, straight=False, sides=8, ends=0.0):
    """A strip that lies on the skin along a drawn line: `high` across the line, standing out by `thick`. `ends`: how much thinner it gets there."""
    at = [k.on(view, u, v) for u, v in (points if straight else smooth(points, closed, n))]
    strip(k.c, [p + n_ * lift for p, n_ in at], [n_ for p, n_ in at], material, high, thick, closed, sides, ends)


def moulding(k, points, material, high, thick, n=5, sides=8, ends=0.0):
    """The same round corners of the car, along points on it."""
    at = []
    for q in smooth3(points, n): p = np.array(k.tree.find_nearest(Vector(q))[0]); at.append((p, k.s.normals(p[None])[0]))
    strip(k.c, [p for p, n_ in at], [n_ for p, n_ in at], material, high, thick, False, sides, ends)


def bow(a, b, n=6):
    """How far a nose or tail lies back at x: gently round in the middle, falling away quickly at the corners. Gives `back -> curve`."""
    return lambda back, more=1.0: (lambda x: (back(x) if callable(back) else back) + (a * x * x + b * np.abs(x) ** n) * more)


def step(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t ** 3 * (10 - 15 * t + 6 * t * t)


def fair(points, soft=.08, crisp=(), fine=.015):
    """A line that runs very evenly, for long reflections, but keeps its detail within the stretches named in `crisp`."""
    a, b = curve(points, soft), curve(points, fine)
    def f(t):
        w = np.zeros(np.shape(t))
        for lo, hi in crisp: w = np.maximum(w, step(t, lo - .12, lo) * (1 - step(t, hi, hi + .12)))
        return a(t) * (1 - w) + b(t) * w
    return f


def badge(k, view, u, v, r, lift=.001):
    at, n = k.on(view, u, v); at[0] = n[0] = 0 if abs(u) < 1e-6 else n[0]; roundel(k.c, tuple(at + n * lift), tuple(n), r)


def lay(k, points, lift=0.0, n=6):
    """A smooth line through points of the car, laid onto its skin."""
    out = []
    for q in smooth3(points, n): at, _, _, _ = k.tree.find_nearest(Vector(q)); at = np.array(at); out.append(tuple(at + k.s.normals(at[None])[0] * lift))
    return out


def wiper(k, foot, tip, blade, lift=.012, material='black'):
    """An arm from its spindle to the middle of a blade, both given as (z, x) seen from above."""
    mid = np.mean(blade, axis=0); path = [k.on(TOP, *(np.array(foot) * (1 - t) + mid * t)) for t in np.linspace(0, 1, 7)]
    k.c.tube([tuple(p + n * (lift + .006)) for p, n in path], lambda t: .007 - .003 * t, material, sides=6, flat=1.3)
    line = [k.on(TOP, *(np.array(blade[0]) * (1 - t) + np.array(blade[1]) * t)) for t in np.linspace(0, 1, 11)]
    k.c.tube([tuple(p + n * lift * .55) for p, n in line], .0055, material, sides=6, flat=.8); k.c.tube([tuple(p + n * lift) for p, n in line], .004, material, sides=6, flat=1.9)
    p, n = k.on(TOP, *foot); k.c.lathe([(0, .018), (.010, .017), (.013, .010), (.013, -.01)], material, tuple(p), tuple(n), 14, out=True)


def fin(c, z, y, size=1.0, material='paint', slope=0.0):
    """The aerial on a roof: its back edge at z, on a roof of height y that falls by `slope`."""
    pts = [(.020, 0, -.10), (.026, -.002, .02), (0, -.004, .055), (.007, .032, -.02), (.003, .052, .035), (0, .046, .050), (0, .004, -.165), (0, .030, -.035), (0, .055, .030)]
    c.subsurf([(x * size, y + (h - slope * d) * size, z + d * size) for x, h, d in pts], [(0, 1, 4, 3), (1, 2, 5, 4), (6, 0, 3, 7), (7, 3, 4, 8), (8, 4, 5)], material, 2)


FACE = [(-.50, -.26), (-.485, .22), (-.36, .43), (.02, .50), (.34, .44), (.485, .20), (.49, -.08), (.37, -.34), (.05, -.48), (-.34, -.47)]


def side_mirror(k, at, size, foot, depth=.17, face=FACE, split=-.20, stalk='gloss', lower='gloss', signal=True, inner=1.0, outer=.60, blunt=2.6, double=False):
    """A door mirror round the middle of its glass. `face`: the outline of its back; `inner`, `outer`: how deep its two ends are; `split`: where the painted cap ends."""
    x0, y0, z0 = at; w, h = size; line = LineString(smooth(face) + smooth(face)[:1]); m = 44; o = np.array([line.interpolate(i / m, normalized=True).coords[0] for i in range(m)])
    ts = np.array([0, .06, .16, .28, .42, .56, .68, .79, .88, .95, .99]); turn = .1
    def place(u, v, t): x = x0 + w * u; return np.stack([x, y0 + h * v, z0 + turn * (x - x0) - depth * t * (inner + (outer - inner) * np.clip(u + .5, 0, 1))], -1)
    rings = [place(o[:, 0] * g - .05 * t, o[:, 1] * g - .04 * t, t) for t in ts for g in [(1 - t ** blunt) ** (1 / 2.1)]]
    p = np.vstack(rings + [place(np.array([-.05]), np.array([-.04]), 1.0)]); n = len(ts); i = np.arange(m); e = (i + 1) % m; f = []; owner = []
    for j in range(n - 1): a = j * m; f += [np.stack([a + i, a + m + i, a + m + e], 1), np.stack([a + i, a + m + e, a + e], 1)]; owner += [i, i]
    f.append(np.stack([(n - 1) * m + i, np.full(m, n * m), (n - 1) * m + e], 1)); owner.append(i); f = np.vstack(f); owner = np.concatenate(owner)
    fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]]); mid = p.mean(0)
    if (np.einsum('ij,ij->i', fn, p[f].mean(1) - mid) < 0).mean() > .5: f = f[:, ::-1]; fn = -fn
    vn = np.zeros_like(p)
    for q in range(3): np.add.at(vn, f[:, q], fn)
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12); below = ((o[i] + o[e]) / 2)[:, 1] < split; low = below[owner]
    for part, material in ((~low, 'cap'), (low, lower)):
        if part.any(): used, back = np.unique(f[part], return_inverse=True); k.c.mesh(p[used], vn[used], back.reshape(-1, 3), material)
    if below.any():
        for a in [q for q in range(m) if below[q] != below[q - 1]]: k.c.tube([tuple(p[j * m + a] + vn[j * m + a] * .0002) for j in range(n)], .0014, 'gap', sides=4)
    # The frame, and the glass inside it
    N = np.array([-math.sin(turn), 0, math.cos(turn)]); steps = [(1.0, 0), (.985, .003), (.955, .003), (.940, -.003)]; r = [place(o[:, 0] * g, o[:, 1] * g, 0) + N * d for g, d in steps]; v = np.vstack(r); g = []
    for j in range(3): a = j * m; g += [np.stack([a + i, a + e, a + m + e], 1), np.stack([a + i, a + m + e, a + m + i], 1)]
    g = np.vstack(g); q = np.cross(v[g[:, 1]] - v[g[:, 0]], v[g[:, 2]] - v[g[:, 0]])
    if (q @ N).sum() < 0: g = g[:, ::-1]
    k.c.mesh(v, np.tile(N, (len(v), 1)), g, 'gloss'); c = np.vstack([r[3], place(np.zeros(1), np.zeros(1), 0) + N * -.003]); g = np.stack([i, e, np.full(m, m)], 1); q = np.cross(c[g[:, 1]] - c[g[:, 0]], c[g[:, 2]] - c[g[:, 0]])
    k.c.mesh(c, np.tile(N, (len(c), 1)), g if (q @ N).sum() > 0 else g[:, ::-1], 'mirror')
    if signal:
        a = int(np.argmin(np.hypot(o[:, 0] - .5, o[:, 1] - max(split + .10, -.12)))); k.c.tube([tuple(p[j * m + a] + vn[j * m + a] * .0004) for j in range(1, n - 2)], .0035, 'amber', sides=6)
    b = np.array(foot, float); a = np.array([x0 - w * .30, y0 - h * .40, z0 - depth * .45]); drop = np.array([0, -.004, 0])
    for lift in ((-.012, .020) if double else (0,)): k.c.tube([tuple(b + [0, lift, 0]), tuple(b * .5 + a * .5 + drop + [0, lift, 0]), tuple(a + [0, lift * .6, 0])], (lambda t: .010 + .003 * abs(2 * t - 1)) if double else (lambda t: .017 + .006 * abs(2 * t - 1)), stalk, sides=10, flat=2.3)
    return [round(float(q), 3) for q in (x0, y0, z0 + .003)]


def hollow(field, a, b, lo, hi, deep, side=.03, under=.015, over=.035):
    """A sunk panel with soft edges, between a and b along the first axis: crisp at its upper edge, running out below."""
    return field.add(lambda u, v: -deep * step(u, a - side, a + side) * (1 - step(u, b - side, b + side)) * step(v, lo - over, lo + over) * (1 - step(v, hi - under, hi + under)))


def cup(field, z, y, w=.060, h=.034, deep=.012, soft=.010):
    """The hollow behind a door handle."""
    field.press([(z + math.cos(a) * w, y + math.sin(a) * h) for a in np.linspace(0, math.tau, 19)[:-1]], -deep, soft)


def swap(poly): return shapely.transform(poly, lambda q: q[:, ::-1])
def half(points, n=8):
    """A drawn shape that crosses the middle of the car: given from the middle (x = 0) round to the middle again, the other half is added."""
    return shape(list(points) + [(-q[0], *q[1:]) for q in reversed(points[1:-1])], n)


def across(poly, y):
    """How far a drawn shape reaches from the middle at a height: (from, to)."""
    cut = LineString([(0, y), (2, y)]).intersection(poly); return (cut.bounds[0], cut.bounds[2]) if not cut.is_empty else (0, 0)


def bars(k, poly, ys, material, deep=.03, thick=.006, back=.012, tilt=0.0, view=FRONT, inset=.0):
    """Level bars across an opening, each following the skin that was there."""
    s = 1 if view is FRONT else -1
    for y in ys:
        a, b = across(poly, y)
        if b - a < .02: continue
        path = [k.on(view, x, y)[0] + [0, 0, s * (back + deep / 2)] for x in np.linspace(a, b - inset, max(5, int((b - a) / .035)))]
        slat(k.c, (0, 0, 0), path, deep, thick, material, tilt)

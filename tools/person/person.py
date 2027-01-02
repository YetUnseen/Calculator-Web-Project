"""
Makes the person of the road rage fights, data/person.bin: clothes, head and hands as smooth shapes, each vertex tied to two bones.
Everything is measured out by hand here; no scan and no other model is used.

    pip install numpy scikit-image fast-simplification
    python tools/person/person.py

Metres, x to the person's right, y up, and they look along -z. The arms hang half out, so that shoulders bend well either way.
src/people/skeleton.ts has the same joints.
"""
import struct
import numpy as np
import fast_simplification
from skimage.measure import marching_cubes

HIP_Y, CHEST_Y, NECK_Y = 0.95, 1.12, 1.50
SHOULDER, ELBOW, WRIST = (0.190, 1.430, 0.015), (0.388, 1.232, 0.015), (0.568, 1.052, 0.000)
THIGH, KNEE, ANKLE = (0.092, 0.900, 0.000), (0.108, 0.490, -0.008), (0.116, 0.085, 0.020)
BONES = ['hips', 'chest', 'head', 'armR', 'foreR', 'armL', 'foreL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL',
         # A shoulder follows its arm in steps, and only turns about itself further down
         'halfR', 'swingR', 'halfL', 'swingL']
B = {name: i for i, name in enumerate(BONES)}
PART = dict(skin=0, top=1, trousers=2, shoes=3, hair=4, cap=5, long=6)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def union(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cut(a, b, k=0.006):
    """What lies in both."""
    return -union(-a, -b, k)


def capsule(p, a, b, ra, rb):
    a, b = np.array(a), np.array(b)
    d = b - a
    t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)


def ball(p, c, r):
    """An ellipsoid."""
    q = (p - np.array(c)) / np.array(r)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * np.min(r) * np.clip(k, 0.6, 1.4) ** 0.35


def stack(p, rows, square=2.0):
    """A body of rounded slices: height, half width, half depth, and how far its middle lies to the back."""
    y, a, b, c = np.array(rows).T
    at = p[..., 1]
    w, d, z = np.interp(at, y, a), np.interp(at, y, b), np.interp(at, y, c)
    k = (np.abs(p[..., 0] / w) ** square + np.abs((p[..., 2] - z) / d) ** square) ** (1 / square)
    return np.maximum((k - 1) * np.minimum(w, d), np.maximum(y[0] - at, at - y[-1]))


def mirror(p):
    q = p.copy()
    q[..., 0] = np.abs(q[..., 0])
    return q


def folds(p, at, wide, deep, per, lean=0.6):
    """Creases of cloth around a joint."""
    d = np.linalg.norm(p - np.array(at), axis=-1)
    wave = np.sin((p[..., 1] + lean * p[..., 0] + 0.35 * np.sin(p[..., 2] * 31)) * per) + 0.5 * np.sin((p[..., 1] - 0.8 * p[..., 0]) * per * 1.7 + 1.3)
    return deep * wave * np.exp(-(d / wide) ** 2)


def top(p):
    q = mirror(p)
    body = stack(p, [(0.855, .176, .128, .004), (0.90, .177, .130, .004), (1.00, .170, .124, .004), (1.10, .166, .119, .004), (1.20, .176, .123, .002), (1.30, .189, .130, .004),
                     (1.37, .190, .128, .010), (1.43, .168, .112, .016), (1.475, .112, .086, .018), (1.505, .078, .070, .014), (1.545, .070, .066, .008)], 2.35)
    body = union(body, ball(q, (0.085, 1.325, -.065), (.092, .075, .060)), .05)
    body = union(body, ball(q, (0.085, 1.36, .070), (.095, .100, .050)), .05)
    arm = union(capsule(q, (SHOULDER[0] - .012, SHOULDER[1] - .004, SHOULDER[2]), ELBOW, .068, .051), capsule(q, ELBOW, WRIST, .050, .040), .02)
    arm = union(arm, ball(q, (.200, 1.425, .014), (.072, .068, .072)), .03)
    along = np.array(WRIST) - np.array(ELBOW)
    along /= np.linalg.norm(along)
    arm = cut(arm, (q - (np.array(WRIST) + along * .004)) @ along, .008)
    shape = union(body, arm, .045)
    shape -= folds(q, ELBOW, .085, .0042, 105) + folds(q, (.155, 1.32, .0), .10, .0035, 70, 1.4) + folds(p, (0, .94, .0), .17, .0035, 60, .25)
    # The hem and the collar stand off a little
    hem = np.abs(p[..., 1] - .872) - .012
    shape -= .004 * smooth(.006, -.004, hem) * (np.abs(p[..., 0]) < .25)
    return cut(shape, 1.0 * (.862 - p[..., 1]), .006)


def trousers(p):
    q = mirror(p)
    seat = stack(p, [(0.79, .160, .112, .004), (0.86, .166, .120, .010), (0.94, .160, .115, .008), (1.02, .152, .108, .004), (1.06, .15, .105, .002)], 2.3)
    leg = union(capsule(q, (THIGH[0], .875, .004), KNEE, .088, .062), capsule(q, KNEE, (ANKLE[0], .075, .018), .0615, .055), .03)
    leg = union(leg, ball(q, (.108, .35, .022), (.056, .11, .060)), .03)
    shape = union(seat, leg, .035)
    shape -= folds(q, KNEE, .075, .0042, 90, .2) + folds(q, (.10, .12, .01), .075, .0050, 120, .15) + folds(q, (.07, .84, -.06), .075, .0035, 85, 1.6)
    return cut(shape, .050 - p[..., 1], .006)


def shoe(p):
    q = p - np.array([ANKLE[0] + .004, 0, 0])
    sole = capsule(q, (0, .030, .062), (.006, .026, -.150), .040, .043)
    upper = union(sole, capsule(q, (0, .070, .035), (.004, .030, -.110), .043, .030), .035)
    upper = union(upper, capsule(q, (0, .10, .03), (0, .05, .03), .044, .046), .03)
    # The edge of the sole
    upper = union(upper, np.maximum(capsule(q * np.array([1, .25, 1]), (0, .005, .066), (.006, .005, -.156), .041, .046), q[..., 1] - .024), .006)
    return cut(upper, -q[..., 1] + .001, .006)


def hand(p):
    """The right fist, at the end of an arm that points down and out: x along the arm, y to the back of the hand, z to the thumb's side."""
    w = np.array(WRIST)
    along = w - np.array(ELBOW)
    along /= np.linalg.norm(along)
    fore = np.array([0, 0, -1.0])
    fore -= along * (fore @ along)
    fore /= np.linalg.norm(fore)
    back = np.cross(along, fore)
    if back[0] < 0:
        back = -back
    q = np.stack([(p - w) @ along, (p - w) @ back, (p - w) @ fore], -1)
    shape = capsule(q, (-.07, 0, 0), (.02, 0, 0), .030, .027)
    box = np.abs(q - np.array([.060, -.004, 0])) - np.array([.030, .020, .028])
    palm = np.linalg.norm(np.maximum(box, 0), axis=-1) + np.minimum(box.max(-1), 0) - .012
    shape = union(shape, palm, .02)
    for k in range(4):
        z = .030 - k * .020
        r = .0125 - .0008 * abs(k - 1)
        shape = union(shape, capsule(q, (.088, .018, z), (.100, -.006, z), r, r), .004)
        shape = union(shape, capsule(q, (.100, -.008, z), (.074, -.030, z), r, r * .95), .004)
    shape = union(shape, capsule(q, (.030, -.010, .040), (.066, -.030, .042), .014, .012), .008)
    shape = union(shape, capsule(q, (.066, -.030, .042), (.088, -.036, .018), .012, .0105), .005)
    return shape


def head(p):
    q = mirror(p)
    shape = ball(p, (0, 1.706, .012), (.0765, .100, .096))
    shape = union(shape, ball(p, (0, 1.640, -.022), (.060, .066, .068)), .035)
    shape = union(shape, ball(p, (0, 1.592, -.064), (.026, .018, .020)), .030)
    shape = union(shape, ball(q, (.044, 1.655, -.050), (.026, .024, .026)), .022)
    shape = union(shape, capsule(p, (0, 1.45, .022), (0, 1.62, .018), .060, .054), .030)
    # Brows, the hollows of the eyes, and eyeballs in them
    shape = union(shape, capsule(q, (.012, 1.705, -.083), (.044, 1.707, -.068), .010, .009), .014)
    shape = -union(-shape, ball(q, (.031, 1.685, -.094), (.016, .010, .013)), .012)
    shape = union(shape, ball(q, (.031, 1.685, -.072), (.0135, .0125, .0125)), .003)
    nose = union(capsule(p, (0, 1.692, -.086), (0, 1.654, -.103), .0085, .0120), ball(q, (.010, 1.650, -.096), (.0085, .0075, .010)), .008)
    shape = union(shape, nose, .010)
    shape = union(shape, capsule(q, (0, 1.621, -.0845), (.018, 1.620, -.076), .0072, .0050), .006)
    shape = union(shape, capsule(q, (0, 1.610, -.0830), (.015, 1.611, -.076), .0075, .0050), .006)
    ear = ball(q, (.080, 1.675, .016), (.010, .030, .019))
    ear = -union(-ear, ball(q, (.090, 1.677, .010), (.009, .019, .011)), .006)
    shape = union(shape, ear, .006)
    return cut(shape, 1.452 - p[..., 1], .004)


def skull(p, more):
    return union(ball(p, (0, 1.706, .012), (.0765 + more, .100 + more, .096 + more)), ball(p, (0, 1.655, .030), (.062 + more, .07 + more, .070 + more)), .03)


def strands(p, size):
    a = np.arctan2(p[..., 0], p[..., 2] - .01)
    return size * (np.sin(a * 17 + p[..., 1] * 60) + .7 * np.sin(a * 29 - p[..., 1] * 95 + 1.1) + .5 * np.sin(p[..., 1] * 150 + a * 5))


def hair(p):
    shape = skull(p, .014) - strands(p, .0016)
    # Fuller on top, and where it ends: across the forehead, over the ears, and at the neck
    shape -= .012 * smooth(1.72, 1.80, p[..., 1])
    z = p[..., 2]
    line = np.interp(z, [-.10, -.055, -.030, .000, .035, .075, .11], [1.752, 1.746, 1.715, 1.700, 1.690, 1.600, 1.595])
    return cut(shape, line - p[..., 1], .010)


def longer(p):
    """Hair down to the shoulders, for behind."""
    z = p[..., 2]
    shape = ball(p, (0, 1.57, .050), (.096, .150, .060)) - strands(p, .0024)
    shape = union(shape, skull(p, .016), .03)
    return cut(cut(shape, 1.425 - p[..., 1], .02), .004 - z + .5 * np.maximum(0, p[..., 1] - 1.70), .012)


def cap(p):
    shell = skull(p, .020)
    crown = cut(shell, 1.727 - .10 * (p[..., 2] - .02) - p[..., 1], .006)
    d = np.hypot(p[..., 0] / .078, (p[..., 2] + .085) / .088)
    sheet = np.abs(p[..., 1] - (1.740 - 1.6 * p[..., 0] ** 2 + .16 * (p[..., 2] + .09))) - .0035
    brim = np.maximum(np.maximum((d - 1) * .078, sheet), p[..., 2] + .070)
    return np.minimum(union(crown, brim, .006), ball(p, (0, 1.826, .010), (.009, .006, .009)))


def mesh(shape, low, high, voxel, triangles, part, weigh):
    axes = [np.arange(a - 2 * voxel, b + 3 * voxel, voxel) for a, b in zip(low, high)]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
    field = shape(grid)
    points, faces, _, _ = marching_cubes(field.astype(np.float32), 0.0, spacing=(voxel,) * 3)
    points = points + np.array([a[0] for a in axes])
    if len(faces) > triangles:
        points, faces = fast_simplification.simplify(points.astype(np.float32), faces.astype(np.int64), target_count=triangles, agg=3)
    points = points.astype(np.float64)
    e = voxel * .6
    normals = np.stack([shape(points + d * e) - shape(points - d * e) for d in np.eye(3)], -1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-9
    # Outward whichever way the cubes were wound
    a, b, c = points[faces].transpose(1, 0, 2)
    if (np.cross(b - a, c - a) * normals[faces].mean(1)).sum() < 0:
        faces = faces[:, ::-1]
    first, second, share = weigh(points)
    print(f'{part:9} {len(points):5} vertices {len(faces):5} triangles')
    return points, normals, np.full(len(points), PART[part]), first, second, share, faces


def whole(bone):
    return lambda p: (np.full(len(p), B[bone]), np.full(len(p), B[bone]), np.ones(len(p)))


def along(p, a, b):
    a, b = np.array(a), np.array(b)
    d = (b - a) / np.linalg.norm(b - a)
    return (p - a) @ d


def weigh_top(p):
    right = p[:, 0] > 0
    q = np.abs(p * np.array([1, 0, 0])) + p * np.array([0, 1, 1])
    arm, fore = np.where(right, B['armR'], B['armL']), np.where(right, B['foreR'], B['foreL'])
    first, second = np.full(len(p), B['chest']), np.full(len(p), B['hips'])
    share = smooth(.93, 1.16, p[:, 1])
    reach = along(q, SHOULDER, ELBOW)
    way = (np.array(ELBOW) - SHOULDER) / np.linalg.norm(np.array(ELBOW) - SHOULDER)
    aside = np.linalg.norm(q - SHOULDER - reach[:, None] * way, axis=1)
    # From the chest over the two steps to the arm, as a number from 0 to 3
    out = (smooth(-.075, -.015, reach) + smooth(-.015, .045, reach) + smooth(.05, .20, reach)) * smooth(.135, .085, aside)
    upper = (out > 0) & (q[:, 0] > .06)
    chain = np.stack([np.full(len(p), B['chest']), np.where(right, B['halfR'], B['halfL']), np.where(right, B['swingR'], B['swingL']), arm], 1)
    step = np.clip(np.floor(out), 0, 2).astype(int)
    each = np.arange(len(p))
    first[upper], second[upper], share[upper] = chain[each, step + 1][upper], chain[each, step][upper], (out - step)[upper]
    bend = smooth(-.045, .045, along(q, ELBOW, WRIST) + along(q, SHOULDER, ELBOW) * .5 - .14)
    lower = upper & (out > 2.999) & (bend > 0)
    first[lower], second[lower], share[lower] = fore[lower], arm[lower], bend[lower]
    return first, second, share


def weigh_trousers(p):
    right = p[:, 0] > 0
    thigh, shin = np.where(right, B['thighR'], B['thighL']), np.where(right, B['shinR'], B['shinL'])
    first, second = np.full(len(p), B['hips']), thigh.copy()
    down = smooth(.965, .80, p[:, 1]) * smooth(0, .035, np.abs(p[:, 0]))
    share = 1 - down
    knee = smooth(.545, .435, p[:, 1])
    leg = knee > 0
    first[leg], second[leg], share[leg] = shin[leg], thigh[leg], knee[leg]
    return first, second, share


def weigh_head(p):
    up = smooth(1.49, 1.58, p[:, 1])
    return np.full(len(p), B['head']), np.full(len(p), B['chest']), up


def weigh_shoe(p):
    side = np.where(p[:, 0] > 0, B['footR'], B['footL'])
    shin = np.where(p[:, 0] > 0, B['shinR'], B['shinL'])
    return side, shin, smooth(.135, .085, p[:, 1])


def flip(part):
    points, normals, kind, first, second, share, faces = part
    other = {B['foreR']: B['foreL'], B['footR']: B['footL'], B['shinR']: B['shinL'], B['armR']: B['armL']}
    swap = lambda list_: np.array([other.get(int(x), x) for x in list_])
    m = np.array([-1, 1, 1])
    return points * m, normals * m, kind, swap(first), swap(second), share, faces[:, ::-1]


right_hand = mesh(hand, (.50, .88, -.10), (.72, 1.12, .08), .0038, 900, 'skin', whole('foreR'))
right_shoe = mesh(shoe, (.05, -.01, -.22), (.19, .17, .13), .0060, 460, 'shoes', weigh_shoe)
parts = [
    mesh(top, (-.66, .84, -.20), (.66, 1.57, .22), .0085, 2300, 'top', weigh_top),
    mesh(trousers, (-.22, .03, -.16), (.22, 1.08, .16), .0085, 1500, 'trousers', weigh_trousers),
    right_shoe, flip(right_shoe), right_hand, flip(right_hand),
    mesh(head, (-.10, 1.44, -.13), (.10, 1.82, .13), .0040, 2600, 'skin', weigh_head),
    mesh(hair, (-.12, 1.56, -.13), (.12, 1.86, .15), .0050, 900, 'hair', whole('head')),
    mesh(cap, (-.12, 1.68, -.21), (.12, 1.86, .15), .0042, 800, 'cap', whole('head')),
    mesh(longer, (-.13, 1.40, -.02), (.13, 1.80, .15), .0060, 700, 'long', weigh_head)
]
count = sum(len(part[0]) for part in parts)
points, normals = np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])
kind, first, second, share = (np.concatenate([p[i] for p in parts]) for i in (2, 3, 4, 5))
faces, base = [], 0
for part in parts:
    faces.append(part[6] + base)
    base += len(part[0])
faces = np.concatenate(faces)
with open('data/person.bin', 'wb') as out:
    out.write(struct.pack('<II', count, len(faces)))
    out.write(np.round(points * 1e4).astype('<i2').tobytes())
    out.write(faces.astype('<u2').tobytes())
    out.write(np.round(normals * 127).astype('i1').tobytes())
    out.write(np.stack([kind, first, second, np.round(share * 255)], -1).astype('u1').tobytes())
print(count, 'vertices', len(faces), 'triangles')

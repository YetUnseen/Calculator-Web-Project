"""The driver's right hand round the rim of a wheel, in a leather glove or bare, and the sleeve of the arm. Millimetres here, metres when saved.

The hand's space begins in the middle of the rim: x leads out of the wheel, to the back of the hand, y along the rim to the thumb's side,
z to the driver. The sleeve's begins at the wrist, and its z leads to the elbow. src/cockpit/Arms.ts puts both in place."""
import math, sys
import numpy as np
from cabinlib import *

OUT = 'build/cabin'
RIM = (16.5, 18.4)          # half the thickness of the rim: out of the wheel, and to the driver
WHEEL = 183.0               # from the middle of the wheel to the middle of its rim


def bend(p):
    """The rim is not straight: what lies along it follows its curve."""
    x, y, z = p; a = y / WHEEL; return np.array([(WHEEL + x) * math.cos(a) - WHEEL, (WHEEL + x) * math.sin(a), z])


def finger(knuckle, lengths, turns, drift):
    """Joints of a finger that curls round the rim. `turns`: which way each bone points, in degrees: 0 ahead, 90 to the middle of the wheel, 180 back.
    `drift`: how much it moves along the rim from one joint to the next."""
    out = [np.array(knuckle, float)]
    for l, t, d in zip(lengths, turns, drift): a = math.radians(t); out.append(out[-1] + [-math.sin(a) * l, d, -math.cos(a) * l])
    return [bend(p) for p in out]


#            knuckle          lengths       turns            drift          radii at the joints
FINGERS = {
    'index': ((35.0, 27.5, 4), (41, 25, 18), (28, 104, 150), (1.0, -.5, -.5), (10.6, 9.6, 8.5, 7.4)),
    'middle': ((36.8, 6.5, 1), (45, 28, 18), (29, 108, 153), (.3, 0, .3), (10.9, 9.9, 8.8, 7.6)),
    'ring': ((35.0, -14.0, 4), (41, 26, 18), (28, 106, 152), (-.3, .3, .5), (10.4, 9.3, 8.3, 7.2)),
    'little': ((31.0, -32.5, 10), (32, 19, 16), (26, 100, 148), (-.5, .8, .8), (9.2, 8.0, 7.1, 6.3)),
}
THUMB = [bend(p) for p in ((19, 16, 80), (8.5, 43, 50), (1.0, 69, 34.5), (-4.0, 88.5, 31.5))]


def nail(s, d, at, along, out, wide, long):
    """Sets a nail into the surface: gives the field with its bed, and how far each place is from the nail's middle, 1 at its edge."""
    along = np.array(along, float); along /= np.linalg.norm(along); out = np.array(out, float); out -= along * (out @ along); out /= np.linalg.norm(out); side = np.cross(along, out)
    p = [s.x - at[0], s.y - at[1], s.z - at[2]]; u, v, w = (p[0] * k[0] + p[1] * k[1] + p[2] * k[2] for k in (along, side, out))
    e = (np.abs(u / long) ** 2.8 + np.abs(v / wide) ** 2.8) ** (1 / 2.8); e = np.where(w > 0, e, 9)
    # A fold of skin round it, the nail a little lower and flatter
    return d + .55 * np.exp(-((e - 1) / .09) ** 2) - .25 * np.exp(-((e - 1.22) / .13) ** 2) * (u < long * .6), e


LEATHER = 1.3               # how thick the glove is


def hand(cell=1.0, glove=True):
    s = Space((-46, -62, -56), (66, 112, 152), cell); L = s.limb
    # Bones of the palm, the flesh on their inner side, and the back of the hand over them
    wrist = {'index': (27, 15, 86), 'middle': (29.5, 4, 86), 'ring': (29, -7, 87), 'little': (25, -17, 88)}; palm = None
    for k, (knuckle, *_, r) in FINGERS.items():
        q = bend(knuckle); one = smin(L(wrist[k], q, 11.5, r[0] + 1.2), L(np.array(wrist[k]) - [8, 0, 0], q - [8.5, 0, -9], 11, 9.5), 8)
        palm = one if palm is None else smin(palm, one, 11)
    palm = smin(palm, L((17, -19, 84), bend((20, -35, 33)), 14.5, 10.5), 12)
    thumb_root = smin(L((17, 15, 84), THUMB[1], 16, 13.5), L((14, 9, 74), (13, 30, 42), 13, 9), 9); palm = smin(palm, thumb_root, 12)
    # The skin between thumb and first finger
    palm = smin(palm, L(bend((17, 39, 42)), bend((29, 33, 20)), 7.5, 7.5), 15)
    arm = smin(L((26, -2, 92), (25, -2, 160), 19.5, 19.8, ((0, 1, 0), 1.32)), L((27, 11, 88), (26, 13, 120), 12, 11), 14); palm = smin(palm, arm, 20)
    # Tendons, and the heads of the bones
    for k in FINGERS:
        q = bend(FINGERS[k][0]); up = 10.6 if k != 'little' else 9.0
        palm = smin(palm, L(np.array(wrist[k]) * [1, .8, 1] + [9.4, 0, 0], q + [up, 0, 8], 2.4, 2.8), 7); palm = smin(palm, s.ball(q + [3.4, 0, -1], FINGERS[k][4][0] * .86), 7)
    palm = smin(palm, L((27, 16, 84), THUMB[1] + [1, 2, 9], 4, 4.5), 9)
    body, nails = palm, []
    for k, (knuckle, lengths, turns, drift, r) in FINGERS.items():
        j = finger(knuckle, lengths, turns, drift); one = None
        for i in range(3):
            bone = L(j[i], j[i + 1], r[i] * (.98 if i else 1), r[i + 1]); one = bone if one is None else smin(one, bone, 2.5)
            # The soft pads between the joints, on the inner side
            mid = (j[i] + j[i + 1]) / 2; a = math.radians(turns[i]); inner = np.array([-math.cos(a), 0, math.sin(a)]); one = smin(one, s.ball(mid + inner * 2.0, r[i + 1] * .95, (1, 1.02, 1)), 5)
            if i: one = smin(one, s.ball(j[i] - np.array([-math.cos(a - .6), 0, math.sin(a - .6)]) * 1.6, r[i] * .93), 4)
        a = math.radians(turns[2] + 8); tip = j[3]; along = np.array([-math.sin(a), 0, -math.cos(a)])
        if not glove: one, e = nail(s, one, tip - along * 3, along, (math.cos(a), 0, -math.sin(a)), r[3] * .8, 8.2); nails.append(e)
        # Close at the roots, apart further out
        body = smin(body, one, 3.2)
    r = (13.6, 12.0, 10.6, 9.0); t = THUMB; one = smin(smin(L(t[0], t[1], r[0], r[1]), L(t[1], t[2], r[1] * .95, r[2]), 4), L(t[2], t[3], r[2], r[3], ((0, 0, 1), .9)), 3.5)
    one = smin(one, s.ball(t[2] + [0, 0, 1.2], r[2]), 4); one = smin(one, s.ball((t[2] + t[3]) / 2 + [0, 1, -2], 9.6), 5)
    along = t[3] - t[2]
    if not glove: one, e = nail(s, one, t[3] - along / np.linalg.norm(along) * 4, along, (.10, .10, 1), 8.0, 9.6); nails.append(e)
    # Creases over the thumb's joint
    d = along / np.linalg.norm(along)
    if not glove: q = (s.x - t[2][0]) * d[0] + (s.y - t[2][1]) * d[1] + (s.z - t[2][2]) * d[2]; one += sum(.42 * np.exp(-((q - k) / .65) ** 2) for k in (-3.6, -.6, 2.6)) * (s.z > t[2][2] + 2) * np.clip(1 - np.abs(s.x - t[2][0] - 1) / 9, 0, 1)
    body = smin(body, one, 4)
    if glove: body, bare, strap, seam = dress(s, body)
    # It gives way where the rim is
    x = np.hypot(s.x + WHEEL, s.y) - WHEEL; rim = (np.hypot(x / RIM[0], s.z / RIM[1]) - 1) * RIM[0]; body = smax(body, -(rim + .4), 1.5)
    v, n, f, m = s.mesh(body, 'leather' if glove else 'skin'); at = ((v - s.low) / cell).T; here = lambda k: map_coordinates(k, at, order=1, mode='nearest')
    if glove:
        return Part('glove', scale=.001).add(cut(v, n, f, 'leather', [('stitch', here(seam)), ('insert', here(strap)), ('skin', here(bare))]))
    m[np.min([here(k) for k in nails], 0) < .97] = ROLES.index('nail')
    # Redder at the knuckles and the tips
    warm = np.min([np.linalg.norm((v - p) / q, axis=1) for p, q in [(bend(k[0]) + [9, 0, -2], 9) for k in FINGERS.values()] + [(finger(*k[:4])[1] + [6, 0, -7], 8.5) for k in FINGERS.values()] + [(t[2] + [0, 0, 9], 8), (t[3] + [0, 4, 0], 9)]], 0); m[(warm < 1) & (m == ROLES.index('skin'))] = ROLES.index('flush')
    return Part('hand', scale=.001).add((v, n, f, m))


def cut(v, n, f, role, areas):
    """Gives parts of a mesh another role, with clean edges: points next to an edge are moved onto it, and every point has one role."""
    v = v.copy(); kind = np.full(len(f), ROLES.index(role)); edges = np.unique(np.sort(np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1), axis=0)
    for name, value in areas:
        value = value.copy(); a, b = edges.T; cross = value[a] * value[b] < 0; a, b = a[cross], b[cross]; t = value[a] / (value[a] - value[b]); near = np.where(t < .5, a, b); to = v[a] + (v[b] - v[a]) * t[:, None]
        done, first = np.unique(near, return_index=True); v[done] = to[first]; value[done] = 0
        kind[value[f].sum(1) < 0] = ROLES.index(name)
    keys, back = np.unique(np.stack([f.ravel(), np.repeat(kind, 3)], 1), axis=0, return_inverse=True); return v[keys[:, 0]], n[keys[:, 0]], back.reshape(-1, 3), keys[:, 1].astype(np.uint8)


def dress(s, body):
    """Pulls a driving glove over a hand: holes over the knuckles, an opening and a strap at the back of the wrist, seams along the back.
    Gives the new field, and fields that are negative where skin shows, on the strap, and on the seams."""
    out = body - LEATHER; back = s.x > 20
    holes = [s.ball(bend(k[0]) + [10, 0, 1], 1, (11, k[4][0] * .56, 7.4)) for k in FINGERS.values()]
    opening = s.ball((44, 0, 77), 1, (14, 13.5, 15)); bare = np.minimum(np.min(holes, 0), opening); bare = np.where(back, bare, 9)
    # The edge of a hole is folded over, and a little thicker
    out = out + LEATHER * np.clip(.5 - bare / .9, 0, 1) - .45 * np.exp(-((bare - 1.5) / .8) ** 2)
    strap = np.maximum(np.abs(s.z - 98) - 8.5, -40.); out = np.where(strap < 1, out - 1.5 * np.clip(.5 - strap / .8, 0, 1), out)
    # A button on the strap
    button = np.hypot(s.y + 4, s.z - 98) - 4.2; out = out - .9 * (s.x > 30) * np.clip(.5 - button / .8, 0, 1)
    seam = np.full(body.shape, 9.)
    for k, l in (('index', 'middle'), ('middle', 'ring'), ('ring', 'little')):
        p = (bend(FINGERS[k][0]) + bend(FINGERS[l][0])) / 2; y = p[1] * (1 - np.clip((s.z - p[2]) / 75, 0, 1) * .45); line = np.maximum(np.abs(s.y - y) - .9, np.maximum(p[2] + 13 - s.z, s.z - 62)); seam = np.minimum(seam, np.where(back, line, 9))
    out = out - .7 * np.clip(.5 - seam / .7, 0, 1)
    # The glove ends below the strap, open and wide
    return smax(out, s.z - 113, 1.2), bare, np.where(bare < 1, 9, strap), seam


def noise(seed, n=3):
    """A smooth field of lumps about one unit wide."""
    rng = np.random.default_rng(seed); waves = [(rng.normal(size=3) * 1.9, rng.uniform(0, 6.28)) for _ in range(14)]
    return lambda x, y, z: sum(np.sin(x * k[0] + y * k[1] + z * k[2] + p) for k, p in waves) / 3.7


def sleeve(rows=130, sides=84):
    """Forearm in the sleeve of a jacket, from the cuff at the wrist to the elbow."""
    z = np.concatenate([np.linspace(0, 16, 14), np.linspace(18, 285, rows - 14)]); a = np.arange(sides) / sides * 2 * math.pi; Z, A = np.meshgrid(z, a, indexing='ij'); lump = noise(4)
    grow = np.interp(z, [0, 15, 17, 40, 110, 190, 285], [36.5, 36.8, 35.8, 38.5, 44, 50, 53])[:, None]; flat = np.interp(z, [0, 40, 160, 285], [.84, .87, .95, .98])[:, None]
    # Folds lie across the arm, a little askew, closer together at the cuff
    s = Z / 285; phase = 5.2 * np.sqrt(np.maximum(s, 0)) * 9 + 1.5 * np.sin(A + .6) + 1.1 * lump(np.cos(A) * 1.2, np.sin(A) * 1.2, s * 5); deep = np.interp(z, [0, 17, 30, 90, 180, 285], [0, 0, 2.0, 2.3, 2.0, 3.0])[:, None]
    fold = np.sin(phase) * .5 + .5; r = grow + deep * (fold ** 1.7 - .4) * (1 + .5 * lump(np.cos(A) * 2, np.sin(A) * 2, s * 9 + 3)) + 1.1 * lump(np.cos(A) * 1.5, np.sin(A) * 1.5, s * 4)
    # The hem: a seam, and its edge turned in
    r += np.where(Z < 16, .5 - 1.6 * np.exp(-((Z - 14.5) / .8) ** 2), 0); p = np.stack([np.cos(A) * r * flat, np.sin(A) * r, Z], 2)
    inner = [p[0] * [k, k, 1] + [0, 0, d] for k, d in ((.975, -.9), (.945, .4), (.93, 6), (.92, 26))]; p = np.concatenate([np.stack(inner[::-1]), p]); n_rows = len(p); i, j = np.meshgrid(np.arange(n_rows - 1), np.arange(sides), indexing='ij'); k = (j + 1) % sides
    f = np.concatenate([np.stack([i * sides + j, i * sides + k, (i + 1) * sides + k], 2).reshape(-1, 3), np.stack([i * sides + j, (i + 1) * sides + k, (i + 1) * sides + j], 2).reshape(-1, 3)]); v = p.reshape(-1, 3)
    c = v[f]; g = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); n = np.zeros_like(v)
    for q in range(3): np.add.at(n, f[:, q], g)
    n /= np.linalg.norm(n, axis=1, keepdims=True); m = np.full(len(v), ROLES.index('cloth'), np.uint8); m[:sides * 3] = ROLES.index('dark')
    return Part('sleeve', scale=.001).add((v - [0, 0, 7], n, f, m))


if __name__ == '__main__':
    cell = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0          # cabin_hand.py [millimetres] [bare]
    r, a, b = WHEEL / 1000, RIM[0] / 1000, RIM[1] / 1000; v, n, f, m, ao = hand(cell, 'bare' not in sys.argv).save(OUT, [torus(r, a, b, at=(-r, 0, 0))]); print('hand', len(f)); s = sleeve(); print('sleeve', len(s.save(OUT)[2]))

"""Ford F-150 Raptor R of 2023 with four doors and the short bed, from its published measures."""
from extras import *

L, W, H = 5.908, 2.210, 2.030
WF, WR, RW = 0.965, 4.658, 0.470
WHEELS = [(0.935, RW, WF, 0.470, 0.318), (0.935, RW, WR, 0.470, 0.318)]
PLATES = {'front': dict(y=.770, z=-.010, tilt=0), 'rear': dict(y=.735, z=L + .004, tilt=0)}
BOX = ((0, 0.34, -0.03), (1.16, 2.08, 5.86))
made_of(hook=(0xc2431a, .45, .1, 0), marker=(0xd8801c, .25, 0, 0), coat=(0x1b1c1e, .48, .2, 0), liner=(0x101011, .85, 0, 0))
ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
# The wheel arches are wide openings with a flat top, and a black flare round them
opening_at = lambda z: rounded(Polygon([(z - .530, .30), (z - .525, .54), (z - .475, .82), (z - .365, 1.000), (z - .225, 1.050), (z + .225, 1.050), (z + .375, 1.000), (z + .485, .82), (z + .540, .54), (z + .545, .30)]), .14)
flare_at = lambda z: rounded(Polygon([(z - .608, .30), (z - .606, .56), (z - .560, .88), (z - .425, 1.098), (z - .255, 1.158), (z + .255, 1.158), (z + .435, 1.098), (z + .575, .88), (z + .645, .56), (z + .650, .30)]), .17)
BACK = lambda y: 3.998 - .10 * (y - 1.40)


def solid():
    ends = lambda k, d=1.004: [(0, .94 - k), (.10, .965 - k), (.25, .985 - k), (.5, d - k), (5.45, d - k), (5.72, d - .010 - k), (5.80, d - .020 - k), (6.0, d - .03 - k)]
    side = Field((-0.05, 6.0), (0.3, 1.65), [
        (.42, ends(.070), .01), (.51, ends(.034), .012), (.575, ends(.018), .012), (.70, ends(.004), .012), (.725, ends(.014), .012), (.95, ends(.022), .08),
        ([(0, 1.130), (1.6, 1.172), (5.9, 1.186)], ends(-.002), .010), ([(0, 1.158), (1.6, 1.200), (5.9, 1.214)], ends(.012), .010),
        ([(0, 1.215), (.5, 1.262), (1.6, 1.318), (2.2, 1.330), (3.8, 1.345), (5.9, 1.362)], ends(.020), .03), ([(0, 1.27), (.5, 1.318), (1.6, 1.374), (3.8, 1.405), (5.9, 1.420)], ends(.044), .02), (1.60, ends(.12), .03),
    ], 0.0)
    swell = lambda z0, z1, z2, z3: (lambda z: ease(z0, z1, z) * (1 - ease(z2, z3, z)))
    for along in (swell(.12, .60, 1.32, 1.70), swell(3.98, 4.34, 5.02, 5.52)): side.add(lambda z, y, a=along: .046 * a(z) * (1 - ease(-.045, .050, y - 1.185)))
    for z in (WF, WR): side.press(flare_at(z), .052, .011)
    # Bonnet from above: a high dome in the middle, the edges of the wings a little raised
    line = [(0, 1.180), (.05, 1.258), (.10, 1.296), (.2, 1.332), (.5, 1.374), (.9, 1.406), (1.3, 1.428), (1.50, 1.434), (1.8, 1.428), (3.9, 1.424), (4.03, 1.428), (5.8, 1.434), (6.0, 1.434)]
    low = lambda a, b=0: [(z, y - (a if z < 1.6 else b)) for z, y in line]
    top = Field((-0.05, 6.0), (0.0, 1.25), [
        (0, line, .05), ([(0, .32), (.2, .34), (1.4, .42), (6, .42)], low(.005), .012), ([(0, .365), (.2, .385), (1.4, .465), (6, .47)], low(.046), .014),
        (.80, low(.056, .002), .03), (.90, low(.050, .004), .03), (1.00, low(.066, .006), .03), (1.15, low(.15, .06), .03),
    ], 0.0, soft_u=.03)
    deep = lambda b: [(0, b), (.38, b + .010), (.50, b + .040), (.62, b + .16), (.75, b + .36), (.95, b + .62), (1.25, b + 1.0)]
    bow = lambda b, k=1: [(0, b), (.3, b + .004 * k), (.5, b + .012 * k), (.7, b + .032 * k), (.85, b + .072 * k), (.95, b + .130 * k), (1.02, b + .205 * k), (1.08, b + .320 * k), (1.25, b + .75 * k)]
    front = Field((0, 1.25), (0.3, 1.65), [
        (.36, deep(.48), .02), (.45, deep(.30), .03), (.53, deep(.165), .02), (.605, bow(.085), .02), (.685, bow(.012), .012), (.712, bow(.0), .012), (.862, bow(.0), .008), (.886, bow(.050), .008), (.93, bow(.052), .02),
        (1.21, bow(.036), .02), (1.262, bow(.038), .010), (1.292, bow(.062), .012), (1.35, bow(.17), .02), (1.6, bow(.6), .05),
    ], 0.0)
    rear = Field((0, 1.25), (0.3, 1.65), [(.3, [(0, .30), (1.25, .55)], .03), (.52, [(0, .175), (.9, .185), (1.02, .22), (1.25, .5)], .03), (.66, [(0, .118), (.9, .124), (1.0, .150), (1.25, .45)], .03), (1.38, [(0, .108), (.9, .114), (1.0, .140), (1.25, .45)], .03), (1.45, [(0, .114), (.9, .12), (1.0, .15), (1.25, .45)], .02)], 0.0)
    # Cabin
    gside = Field((1.1, 4.2), (1.1, 2.15), [
        (1.22, [(1.3, .965), (4.1, .975)], .03), ([(1.4, 1.37), (2.2, 1.385), (4.1, 1.41)], [(1.3, .915), (1.7, .940), (2.5, .950), (3.6, .948), (4.0, .936)], .015),
        (1.65, [(1.3, .82), (1.7, .858), (2.5, .882), (3.6, .880), (4.0, .864)], .06), (1.88, [(1.3, .71), (1.7, .762), (2.5, .800), (3.6, .797), (4.0, .780)], .05), (2.08, [(1.3, .62), (1.7, .67), (2.5, .722), (3.6, .718), (4.0, .700)], .05),
    ], 0.0, soft_u=.03)
    roof = [(1.1, 1.14), (1.40, 1.325), (1.56, 1.430), (1.8, 1.597), (2.05, 1.770), (2.22, 1.885), (2.32, 1.942), (2.43, 1.980), (2.6, 2.006), (2.85, 2.023), (3.2, 2.030), (3.6, 2.026), (3.85, 2.012), (3.95, 2.000), (4.1, 1.975)]
    drop = lambda a: [(z, y - a * (1 if 2.5 < z < 3.8 else 1.2)) for z, y in roof]
    gtop = Field((1.1, 4.2), (0.0, 1.15), [(0, roof, .05), (.30, drop(.006), .1), (.50, drop(.017), .08), (.66, drop(.034), .05), (.78, drop(.066), .05), (.97, drop(.17), .05)], 0.0, soft_u=.03)

    def field(x, y, z):
        body = smax(x - side(z, y), y - top(z, x), 0.045)
        body = smax(body, front(x, y) - z, 0.030)
        body = smax(body, z - (L - rear(x, y)), 0.020)
        cabin = smax(x - gside(z, y), y - gtop(z, x), 0.065)
        cabin = smax(smax(cabin, 1.30 - y, .02), z - BACK(y), .035)
        k = smin(body, cabin, 0.022)
        # The cab and the bed stand apart
        k = smax(k, -np.maximum(np.abs(z - 4.018) - .016, .52 - y), .006)
        # The open bed, with boxes over the wheels
        k = smax(k, -np.maximum(np.maximum(x - .826, np.abs(z - 4.917) - .820), .955 - y), .014)
        k = smin(k, smax(smax(smax(.645 - x, np.abs(z - WR) - .485, .05), y - 1.180, .05), np.maximum(x - .90, .90 - y), .01), .015)
        return smax(k, np.interp(z, [0, .3, .6, 5.1, 5.5, 5.8], [.37, .37, .50, .50, .56, .62]) - y, 0.015)
    field.nose, field.back = front, lambda x, y: L - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('raptor'); k = Kit(s, c)
    cut, gap = s.cut, k.gap; zx = lambda q: shapely.transform(q, lambda a: a[:, ::-1]); half = box(0, 0, 1.4, 2.2)
    ahead = lambda z: (lambda p: p[:, 2] < z); behind = lambda z: (lambda p: p[:, 2] > z); flat = lambda f: (lambda *q: float(f(np.array([q[0]]), np.array([q[1]]))[0]))
    nose, back = flat(s.nose), flat(s.back); N = lambda x, y, *more: (x, y, nose(x, y), *more); B = lambda x, y, *more: (x, y, back(x, y), *more)
    # --- what lies inside the bed
    mid = s.v[s.f].mean(1); s.region[(mid[:, 0] < .85) & (mid[:, 2] > 4.085) & (mid[:, 2] < 5.748) & (mid[:, 1] > .90) & (mid[:, 1] < 1.414)] = s.id('bed')
    # --- windows: the front one reaches lower by the mirror
    dlo = shape([(1.745, 1.338, 0), (2.00, 1.338), (2.17, 1.340), (2.255, 1.355), (2.335, 1.398), (2.42, 1.412), (3.0, 1.418), (3.690, 1.426, 0), (3.722, 1.52), (3.710, 1.80), (3.665, 1.890), (3.55, 1.916), (3.2, 1.926), (2.8, 1.924), (2.54, 1.908), (2.40, 1.874), (2.27, 1.806), (2.10, 1.688), (1.90, 1.504)])
    cut('trim', SIDE, dlo, where=lambda p: p[:, 0] > .55)
    bars = [Polygon([(2.805, 1.2), (2.905, 1.2), (2.895, 2.0), (2.795, 2.0)]), Polygon([(3.500, 1.2), (3.528, 1.2), (3.522, 2.0), (3.494, 2.0)]), Polygon([(1.5, 1.2), (1.925, 1.2), (1.925, 2.0), (1.5, 2.0)])]
    cut('side', SIDE, dlo.buffer(-.020).difference(shapely.union_all(bars)), only='trim')
    ws = across([(0, 1.552), (.40, 1.572), (.68, 1.632), (.848, 1.712, 0), (.785, 2.05), (.705, 2.392, 0), (.50, 2.366), (.25, 2.352), (0, 2.348)])
    cut('trim', TOP, zx(ws), only='body', where=ahead(2.9)); cut('screen', TOP, zx(ws.buffer(-.022)), only='trim', where=ahead(2.9))
    cowl = across([(0, 1.468), (.40, 1.482), (.70, 1.535), (.885, 1.620, 0), (.885, 1.76, 0), (0, 1.76)]); cut('cowl', TOP, zx(cowl), only='body', where=ahead(1.80))
    glass = rounded(box(-.9, 1.470, .672, 1.872), .035); onback = lambda p: (p[:, 2] > 3.85) & (p[:, 2] < 4.03) & (p[:, 1] > 1.44); cut('trim', REAR, glass, only='body', where=onback); cut('screen', REAR, glass.buffer(-.020), only='trim', where=onback)
    # --- wheel arches with their black flares
    for z in (WF, WR): cut('arch', SIDE, opening_at(z).intersection(box(0, .30, 6, 2)), where=lambda q: q[:, 0] > .84, facing=0.0)
    low = lambda p: p[:, 0] > .90; mid, n = s.v[s.f].mean(1), s.face_normals(); s.region[(n[:, 1] < -.7) & (mid[:, 1] < .62) & (mid[:, 0] > .55) & ((np.abs(mid[:, 2] - WF - .005) < .522) | (np.abs(mid[:, 2] - WR - .005) < .522))] = s.id('open')
    for z in (WF, WR): cut('flare', SIDE, flare_at(z).buffer(.012), only='body', where=low, facing=-1.1)
    cut('flare', SIDE, box(1.0, .3, 4.7, .566), only='body', where=low); cut('under', SIDE, shapely.union_all([box(5.2, .3, 6, .606), box(.2, .3, .62, .64)]), only='body', facing=-1.1)
    # --- the black face: bumper, a wide grille, lamps that hold it from both sides
    cut('bumper', SIDE, Polygon([(-.1, .30), (.52, .30), (.40, .60), (.365, .80), (.34, .900), (-.1, .900)]), only='body', facing=-1.1)
    gr = rounded(box(-.9, .928, .694, 1.250), .012); cut('grille', FRONT, gr, where=ahead(.4))
    v = corner(40); hl = poly3(v, [N(.715, .928, 0), N(.715, 1.244, 0), N(.85, 1.246), N(.95, 1.244), (1.026, 1.240, .400), (1.040, 1.232, .520, 0), (1.040, 1.16, .440), (1.032, 1.02, .345), N(.965, .945), N(.85, .930)])
    cut('headlamp', v, hl, where=ahead(.75)); k.ring(v, hl, .008, only=['body', 'bumper'], where=ahead(.75))
    cut('bumper', FRONT, box(-.1, .88, 1.1, .932), only='body', where=ahead(.33)); cut('bumper', FRONT, box(-.1, .90, .722, 1.264), only='body', where=ahead(.33))
    mouth = rounded(Polygon([(-.9, .836), (.300, .836), (.322, .690), (-.9, .690)]), .012); eye = rounded(Polygon([(.398, .828), (.528, .828), (.520, .676), (.406, .676)]), .016); fog = rounded(Polygon([(.640, .820), (.880, .812), (.868, .716), (.652, .708)]), .014)
    cut('mouth', FRONT, mouth, only='bumper', where=ahead(.3)); cut('eye', FRONT, eye, only='bumper', where=ahead(.3)); cut('fog', FRONT, fog, only='bumper', where=ahead(.4))
    skid = across([(0, .640), (.38, .640), (.452, .605), (.430, .40), (.40, .36), (0, .36)]); cut('skid', FRONT, skid, only='bumper', where=ahead(.62)); slots = [rounded(box(x - .030, .470, x + .030, .580), .02) for x in (.095, .275)]
    for q in slots: cut('slots', FRONT, q, only='skid')
    # --- openings in the bonnet and behind the front wheels
    vent = across([(0, .700), (.24, .705), (.318, .735), (.330, .800), (.300, 1.090), (.262, 1.140), (0, 1.150)]); cut('vent', TOP, zx(vent), where=ahead(1.3))
    gill = rounded(Polygon([(1.478, 1.218), (1.648, 1.226), (1.636, 1.030), (1.560, 1.022)]), .010); cut('gill', SIDE, gill, only='body')
    # --- shut lines
    gap(SIDE, [(1.735, 1.338), (1.700, 1.30), (1.684, 1.20), (1.680, .85), (1.682, .578)]); gap(SIDE, [(2.858, 1.416), (2.862, .90), (2.858, .578)]); gap(SIDE, [(3.806, 1.424), (3.806, .85), (3.790, .68), (3.745, .578)]); gap(SIDE, [(1.68, .580), (3.75, .580)], .005)
    gap(SIDE, [(1.700, 1.318), (1.88, 1.524), (2.08, 1.710), (2.25, 1.832), (2.39, 1.906), (2.54, 1.940), (2.8, 1.956), (3.3, 1.958), (3.59, 1.947), (3.71, 1.922), (3.768, 1.855), (3.797, 1.70), (3.806, 1.42)], .0045, where=lambda p: p[:, 0] > .5)
    up = lambda p: p[:, 1] > 1.2
    hood = [(.735, .088), (.80, .125), (.855, .22), (.876, .40), (.880, .80), (.880, 1.30), (.878, 1.55)]; gap(TOP, [(z, x) for x, z in hood], .005, where=up); gap(TOP, [(.092, .74), (.074, .5), (.064, .25), (.062, 0)], .005, where=up)
    atback = lambda p: p[:, 2] > 5.70; gap(REAR, [(.836, 1.45), (.836, .700)], .006, where=atback, straight=True); gap(REAR, [(.836, .700), (0, .700)], .006, where=atback, straight=True)
    flap = rounded(box(4.150, 1.212, 4.315, 1.336), .022); cut('flap', SIDE, flap.buffer(.002).difference(flap.buffer(-.002)), only='body')
    for i in range(3): cut('mark', SIDE, Polygon([(5.300 + i * .082, .965), (5.352 + i * .082, .965), (5.432 + i * .082, 1.165), (5.380 + i * .082, 1.165)]).intersection(box(5, 0, 5.585, 2)), only='body', where=low)
    # --- tail lamps in the corners of the bed, a black panel between them
    w = corner(38, True); tl = poly3(w, [B(.858, .985, 0), B(.858, 1.392, 0), B(.93, 1.392), (.990, 1.386, 5.72), (1.000, 1.372, 5.610, 0), (1.004, 1.20, 5.640), (1.004, 1.005, 5.610, 0), (.998, .990, 5.72), B(.93, .985)])
    cut('tail', w, tl, where=behind(5.4)); k.ring(w, tl, .006, where=behind(5.4))
    panel = rounded(box(-1, 1.050, .770, 1.262), .018); cut('panel', REAR, panel, only='body', where=atback)
    s.region[(s.face_normals()[:, 1] < -.75) & (s.v[s.f].mean(1)[:, 1] < .68) & (s.v[s.f].mean(1)[:, 2] > .62) & (s.region != s.id('open'))] = s.id('under')

    k.shell({'trim': 'gloss', 'side': 'glass', 'screen': 'glass', 'headlamp': 'cover', 'tail': 'cover', 'cowl': 'black', 'flare': 'black', 'bumper': 'coat', 'skid': 'satin', 'bed': 'liner', 'mark': 'gloss', 'under': 'under'})
    c.skin(s, {'flap': 'gap:left'}); c.skin(s, {'flap': 'paint:right'})
    housings(c, s, lambda p: np.where(p[:, 2:3] < 3, -.50, -.41) * np.array([1., 0, 0]), .56)
    c.box((.93, .86, .030), (.465, .965, 4.018), 'under', 0)
    # --- the grille: a honeycomb, a heavy bar across it with plain blocks, marker lamps
    opening(c, s, 'grille', (0, 0, .09), 'hole', 'black', r=.008, lip='coat'); net(k, 'mesh', FRONT, gr.intersection(half).buffer(-.004), (0, 0, .045), .046, .0075, 1.5)
    sweep(c, rrect(.060, .112, .012, at=(-.020, 0)), [(x, 1.088, nose(x, 1.09)) for x in np.linspace(0, .700, 9)], 'coat')
    for x in (.072, .215, .358, .501, .632): c.box((.110 if x < .6 else .090, .060, .010), (x, 1.088, nose(x, 1.09) - .013), 'dark', .004, Matrix.Rotation(-math.atan((nose(x + .05, 1.07) - nose(x - .05, 1.07)) / .1), 3, 'Y'))
    c.box((.018, .312, .100), (.7045, 1.090, nose(.7045, 1.09) + .056), 'coat', .003)
    for x, wide in ((.0125, .025), (.105, .050), (.605, .050)): c.box((wide, .014, .014), (x, 1.224, nose(x, 1.22) + .010), 'marker', .003)
    # --- head lamps: a bracket of light round two projectors
    c.sink(s, 'headlamp', (-.030, 0, .085), 'lampin', 'lampin'); inside = lambda x, y, d: tuple(k.on(v, *v(N(x, y)), -d)[0])
    c.tube(smooth3([inside(*q, .012) for q in ((.742, 1.218), (.86, 1.219), (.950, 1.216), (.985, 1.186), (.992, 1.09), (.975, 1.00), (.935, .964), (.86, .954), (.742, .952))], 4), .0115, 'ring', sides=8, up=(0, 0, 1))
    for x, y, r in ((.790, 1.140, .043), (.895, 1.134, .043), (.842, 1.026, .036)): lamp(c, (x, y, nose(x, y) + .042), r, core='projector', bezel='dark', depth=.05)
    c.tube([tuple(k.on(v, *v(q), -.014)[0]) for q in ((1.022, 1.055, .345), (1.030, 1.14, .395), (1.034, 1.212, .455))], .012, 'amber', sides=8)
    # --- bumper: hooks, three small lamps at either end, a plate of metal below
    opening(c, s, 'mouth', (0, 0, .08), 'hole', 'black', r=.008, lip='coat'); net(k, 'mesh', FRONT, mouth.intersection(half).buffer(-.004), (0, 0, .045), .040, .006, 1.3)
    opening(c, s, 'eye', (0, 0, .09), 'hole', 'black', r=.008, lip='coat'); x = .463; c.tube([(x, .803, .10)] + [(x, .752 + .051 * math.cos(a), .006 - .051 * math.sin(a)) for a in np.linspace(0, math.pi, 11)] + [(x, .701, .10)], .0150, 'hook', sides=10, up=(1, 0, 0))
    opening(c, s, 'fog', (0, 0, .05), 'black', 'black', r=.006, lip='coat')
    for x in (.695, .760, .825): lamp(c, (x, .763, nose(x, .763) + .018), .027, core='projector', bezel='silver', depth=.028)
    opening(c, s, 'slots', (0, 0, .03), 'hole', 'dark', r=.006, lip='satin')
    # --- bonnet and gills
    opening(c, s, 'vent', (0, -.05, 0), 'hole', 'black', r=.006)
    for z in np.linspace(.765, 1.095, 6): slat(c, (0, 0, 0), [(x, float(np.interp(z, [.5, .9, 1.3], [1.374, 1.406, 1.428])) - .012, z) for x in np.linspace(0, .345, 6)], .066, .008, 'black', -24)
    opening(c, s, 'gill', (-.04, 0, 0), 'hole', 'black', r=.005)
    for y in (1.060, 1.100, 1.140, 1.180):
        z0, _, z1, _ = gill.intersection(LineString([(1.4, y), (1.8, y)])).bounds; slat(c, (0, 0, 0), [tuple(k.on(SIDE, z, y)[0] + [-.026, 0, 0]) for z in np.linspace(z0 + .001, z1 - .001, 4)], .030, .009, 'black', -25)
    # --- black caps on the rails of the bed and the tailgate, ribs on its floor
    sweep(c, rrect(.182, .024, .009), [(.903, 1.436, 4.040), (.903, 1.440, 5.0), (.903, 1.441, 5.785)], 'black'); sweep(c, rrect(.082, .022, .008), [(0, 1.440, 5.770), (.45, 1.440, 5.770), (.826, 1.440, 5.765)], 'black')
    for x in np.arange(.05, .62, .10): c.box((.046, .010, 1.60), (x, .957, 4.917), 'liner', .003)
    for x in (.70, .78): c.box((.040, .010, .24), (x, .957, 4.28), 'liner', .003); c.box((.040, .010, .52), (x, .957, 5.44), 'liner', .003)
    for z in (4.20, 5.62): c.tube([(.826, 1.30, z - .03), (.800, 1.30, z - .03), (.800, 1.30, z + .03), (.826, 1.30, z + .03)], .006, 'satin', sides=6)
    # --- tail: lamps with a bracket of red light, a panel, a step for a bumper, two pipes
    c.sink(s, 'tail', (-.018, 0, -.040), 'red', 'gloss'); at = lambda b: (lambda u, q, t: (u, q, back(u, q) - b + t)); far = at(.014)
    bracket = rounded(stroke([(.990, 1.358), (.888, 1.358), (.888, 1.020), (.990, 1.020)], .030, straight=True), .004); c.plate(bracket, 'redbar', at(.016), .012); c.plate(rounded(box(.922, 1.215, .985, 1.318), .006), 'redbar', at(.022), .008); c.plate(rounded(box(.922, 1.060, .985, 1.188), .006), 'clear', at(.022), .008)
    opening(c, s, 'panel', (0, 0, -.010), 'gloss', 'black', r=.005); roundel(c, (0, 1.156, back(0, 1.156) - .006), (0, 0, 1), .052)
    c.box((.170, .022, .018), (.085, 1.325, back(0, 1.325) + .002), 'black', .005); c.box((.150, .020, .010), (.075, 1.962, 3.945), 'redbar', .003)
    step = [(.002, -.095), (-.088, -.095), (-.108, -.075), (-.108, .060), (-.096, .082), (-.040, .090), (.002, .090)]
    sweep(c, step, smooth3([(0, .735, 5.800), (.45, .735, 5.800), (.74, .735, 5.792), (.86, .735, 5.768), (.915, .735, 5.710), (.930, .735, 5.560)], 7), 'coat', angle=30)
    for x in (.30, .78): c.box((.17, .006, .060), (x, .826, 5.855 - (.012 if x > .5 else 0)), 'black', .002)
    for x in (.47,): pipe(c, (x, .560, 5.870), .118, material='dark', wall=.005, depth=.20); c.tube([(x, .560, 5.72), (x - .02, .56, 5.50), (x - .08, .54, 5.2)], .045, 'under', sides=12)
    # --- what one sees below: axle, dampers, frame, steps along the sides
    c.tube([(0, RW, WR), (.80, RW, WR)], .045, 'under', sides=12); c.lathe([(0, -.16), (.09, -.13), (.15, -.05), (.155, .04), (.10, .12), (0, .15)], 'under', (0, RW, WR), (0, 0, 1), 24)
    c.tube([(.60, .44, WR + .10), (.55, .95, WR + .17)], .032, 'satin', sides=12); c.tube([(.22, .43, WF), (.80, .42, WF)], .034, 'under', sides=10); c.tube([(.50, .47, WF + .07), (.56, .95, WF + .03)], .036, 'satin', sides=12)
    c.box((.085, .115, 4.55), (.43, .455, 3.05), 'under', .01); c.tube([(.10, .50, 1.9), (.05, .47, WR - .1)], .04, 'under', sides=12)
    sweep(c, rrect(.150, .046, .016), smooth3([(.985, .450, 1.63), (1.018, .450, 1.72), (1.022, .450, 2.8), (1.018, .450, 3.84), (.985, .450, 3.94)], 4), 'coat')
    for z0, z1 in ((1.78, 2.72), (2.92, 3.76)): c.box((.090, .006, z1 - z0), (1.040, .4745, (z0 + z1) / 2), 'dark', .002)
    for z in (1.95, 2.85, 3.65): c.box((.30, .030, .050), (.88, .462, z), 'under', .004)
    # --- handles, mirrors, wipers
    for z in (2.655, 3.600): k.handle(z, 1.252, .235, .040, strip=False, lift=.030, material='black')
    housing(k, (1.122, 1.520, 2.030), (.250, .235, .160), base=(.945, 1.375, 1.975), square=.85)
    for a, b in (((.10, 1.602), (.74, 1.735)), ((-.0, 1.590), (.04, 1.596))): c.tube([tuple(k.on(TOP, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, .011)[0]) for t in np.linspace(0, 1, 7)], .007, 'black', sides=6)
    return s, c

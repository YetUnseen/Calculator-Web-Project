"""Mercedes-AMG G 63 of 2018 (W463A), from its published measures and what one knows of its lines."""
from loft import *

L, W, H = 4.873, 1.984, 1.966
WF, WR, RW = 0.870, 3.760, 0.397
WHEELS = [(0.824, RW, WF, RW, 0.295), (0.824, RW, WR, RW, 0.295)]
TAIL = 4.622  # where the bumper ends: behind it there is only the spare wheel
PLATES = {'front': dict(y=.712, z=-.010, tilt=0), 'rear': dict(y=.612, z=TAIL + .006, tilt=0)}
BOX = (0, .22, -.03), (1.03, 2.0, TAIL + .03)
made_of(trim=(0xd8dcdf, 0.14, 0.62, 0), steel2=(0xb9bdc1, 0.24, 0.7, 0))


def solid():
    flat = lambda v, a=.0, b=.0: [(0, v - a), (.5, v), (4.2, v), (4.6, v - b)]
    side = Field((-0.05, 4.95), (0.0, 1.5), [
        (.33, flat(.846), .012), (.44, flat(.872), .02), (.64, flat(.882), .03), (1.00, flat(.886), .03), (1.262, flat(.882), .004), (1.278, flat(.872), .004), (1.36, flat(.858), .02)], 0.0)
    # Boxes round the wheels, flat outside
    for z, lo in ((WF, .30), (WR, .30)):
        side.press([(z - .60, lo), (z - .575, .62), (z - .42, .905), (z - .27, .982), (z + .27, .982), (z + .42, .905), (z + .575, .62), (z + .60, lo)], .104, .019)
    hood = [(0, 1.150), (.17, 1.178), (.22, 1.196), (.35, 1.212), (.7, 1.238), (1.1, 1.262), (1.45, 1.284), (1.6, 1.30), (4.7, 1.30)]
    wing = [(0, 1.110), (.17, 1.130), (.22, 1.142), (.35, 1.151), (.7, 1.172), (1.1, 1.196), (1.45, 1.216), (1.6, 1.28), (4.7, 1.28)]; less = lambda line, d: [(z, y - d) for z, y in line]
    top = Field((-0.05, 4.95), (0.0, 1.05), [(0, hood, .05), (.30, less(hood, .004), .02), (.345, less(hood, .016), .02), (.56, less(hood, .020), .02), (.598, less(hood, .026), .007), (.616, wing, .007), (.80, less(wing, .003), .03), (.95, less(wing, .020), .03)], 0.0, soft_u=.012)
    face = lambda b: [(0, b), (.6, b + .003), (.78, b + .010), (.90, b + .030)]
    front = Field((0, 1.05), (0.0, 1.5), [(.30, face(.190), .02), (.80, face(.160), .03), (1.14, face(.166), .02), (1.20, face(.180), .02), (1.4, face(.25), .03)], 0.0)
    rear = Field((0, 1.05), (0.0, 2.1), [(.30, face(.03), .02), (.80, face(.0), .03), (1.30, face(.0), .03), (1.86, face(.026), .03), (2.0, face(.040), .03)], 0.0)
    # The cabin: upright, a windscreen as flat as a pane can be, a level roof
    c_ = lambda v: [(1.3, v - .016), (1.9, v), (4.1, v), (4.6, v - .012)]
    gside = Field((1.2, 4.9), (1.0, 2.1), [(1.28, c_(.868), .02), (1.35, c_(.855), .03), (1.60, c_(.808), .05), (1.84, c_(.760), .03), (1.97, c_(.732), .03)], 0.0, soft_u=.02)
    roof = [(1.30, 1.00), (1.475, 1.290), (1.815, 1.850), (1.865, 1.908), (1.95, 1.934), (2.2, 1.950), (2.8, 1.966), (3.6, 1.963), (4.2, 1.951), (4.9, 1.935)]
    bend = lambda a, d: [(z + a * np.interp(z, [1.85, 2.1], [1, 0]), y - d) for z, y in roof]
    gtop = Field((1.2, 4.9), (0, 1.0), [(0, roof, .05), (.35, bend(.008, .005), .08), (.55, bend(.022, .014), .06), (.68, bend(.036, .028), .04), (.80, bend(.056, .060), .04)], 0.0, soft_u=.016)
    chin = curve([(.36, .050), (.46, .012), (.60, .0), (.76, .004), (.82, .022)], .01); plan = curve([(0, 0), (.35, .004), (.55, .016), (.70, .040), (.80, .074), (.88, .125), (.94, .195), (.975, .290), (.990, .420)], .01)
    plan2 = curve([(0, 0), (.6, .004), (.78, .022), (.88, .062), (.95, .130), (.985, .240)], .01)

    def field(x, y, z):
        end = 4.548 - rear(x, y)
        body = smax(x - side(z, y), y - top(z, x), .030)
        body = smax(smax(body, front(x, y) - z, .045), z - end, .035)
        body = smax(body, .335 - y, .02)
        cabin = smax(smax(x - gside(z, y), y - gtop(z, x), .050), z - end, .045)
        cabin = smax(cabin, 1.20 - y, .02)
        k = smin(body, cabin, .014)
        bump = smax(smax(plan(x) + chin(y) - z, y - .808, .020), x - .990, .02); bump = smax(smax(bump, .372 - y, .02), z - .52, .01)
        back = smax(smax(z - TAIL + plan2(x) + .012 * np.clip((.60 - y) / .1, 0, 1), y - .862, .018), x - .990, .02); back = smax(smax(back, .44 - y, .03), 4.20 - z, .01)
        return smin(smin(k, bump, .008), back, .008)
    field.nose, field.back = front, lambda x, y: 4.548 - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('g63'); k = Kit(s, c); cut, gap = s.cut, k.gap
    fore, aft = (lambda p: p[:, 2] < .7), (lambda p: p[:, 2] > 4.1); F = lambda x, y, d=0: tuple(k.on(FRONT, x, y)[0] + [0, 0, d]); S = lambda z, y, d=0: tuple(k.on(SIDE, z, y)[0] + [d, 0, 0]); R = lambda x, y, d=0: tuple(k.on(REAR, x, y)[0] + [0, 0, d])
    half_ = box(0, 0, 2, 3); block = lambda a, b, d, e, r: rounded(box(a, b, d, e), r)
    # --- windows, each pane in its own rubber
    panes = [rounded(Polygon([(1.720, 1.342), (2.505, 1.342), (2.505, 1.798), (1.990, 1.798)]), .022), block(2.625, 1.342, 3.375, 1.798, .022), block(3.545, 1.342, 4.385, 1.798, .045)]
    for p in panes: cut('trim', SIDE, p.buffer(.014), where=lambda p: p[:, 0] > .4); cut('side', SIDE, p, only='trim')
    ws = sym([(0, 1.358), (.40, 1.356), (.690, 1.350, 0), (.722, 1.382), (.668, 1.800), (.630, 1.838), (.35, 1.850), (0, 1.853)]); wind = lambda p: (p[:, 2] > 1.3) & (p[:, 2] < 2.2)
    cut('trim', FRONT, ws, where=wind); cut('screen', FRONT, ws.buffer(-.020), only='trim', where=wind)
    rw = block(-.585, 1.345, .585, 1.800, .05); cut('trim', REAR, rw, where=aft); cut('screen', REAR, rw.buffer(-.018), only='trim', where=aft)
    cowl = Polygon([(1.452, 0), (1.452, .60), (1.470, .745), (1.53, .76), (1.53, 0)]); cut('cowl', TOP, cowl.union(mirrored_z(cowl)), where=lambda p: p[:, 1] < 1.33)
    # --- wheel arches
    k.arch(WF, RW + .012, .450, .448); k.arch(WR, RW + .012, .450, .448)
    # --- face: round lamps, an upright grille, and a bumper with three deep openings
    ring = lambda x, y, r, n=28: Polygon([(x + r * math.cos(a), y + r * math.sin(a)) for a in np.linspace(0, math.tau, n + 1)[:-1]])
    lx, ly, lr = .692, .985, .112; cut('headlamp', FRONT, ring(lx, ly, lr), where=fore)
    gr = block(-.462, .846, .462, 1.136, .05); cut('grille', FRONT, gr, where=fore)
    mid = block(-.385, .436, .385, .636, .035); cut('intake', FRONT, mid, where=fore)
    duct = rounded(Polygon([(.445, .455), (.445, .700), (.79, .715), (.865, .690), (.875, .520), (.80, .440)]), .03); cut('intake', FRONT, duct, where=fore)
    # --- tail: lamps in the corners of the bumper
    tl = block(.640, .742, .872, .842, .012); cut('tail', REAR, tl, where=aft)
    low = Polygon([(-.5, .555), (.56, .555), (.62, .600), (.90, .600), (1.1, .60), (1.1, .3), (-.5, .3)]); cut('skirt', REAR, low, where=aft, facing=-1)
    # --- shut lines
    gap(SIDE, [(1.600, .43), (1.600, 1.285), (1.628, 1.322), (1.935, 1.838), (3.470, 1.838), (3.470, 1.30), (3.440, 1.262), (3.440, .985), (3.32, .885), (3.195, .66), (3.165, .43)], .0055, straight=True, only=['body'], facing=.72); gap(SIDE, [(2.565, .43), (2.565, 1.838)], .0055, straight=True); gap(SIDE, [(1.600, .428), (3.165, .428)], .0055, straight=True)
    gap(TOP, [(.188, 0), (.188, .585), (.205, .607), (1.452, .607)], .005, straight=True)
    k.ring(REAR, block(-.705, .872, .705, 1.872, .035), .006, where=aft)
    gap(FRONT, [(.0, .815), (.62, .815), (.84, .815)], .005, where=fore)

    k.shell({'trim': 'rubber', 'side': 'glass', 'screen': 'glass', 'cowl': 'black', 'headlamp': 'cover', 'tail': 'red', 'skirt': 'black'})
    arches(c, s, k, WHEELS, [(.450, .448), (.450, .448)], .33, deep=.10, reach=.12, down=.385)
    c.sink(s, 'headlamp', (0, 0, .085), 'lampin', 'dark'); opening(c, s, 'grille', (0, 0, .070), 'hole', 'gloss', .006, 'trim'); opening(c, s, 'intake', (0, 0, .085), 'hole', 'gloss', .008, 'gloss')
    # --- lamps: a ring of light round two lenses, and a pod on each wing for the indicator
    z = F(lx, ly)[2]; at = lambda r, a, d: (lx + r * math.cos(a), ly + r * math.sin(a), z + d); turn = np.linspace(0, math.tau, 41)[:-1]
    c.tube([at(.094, a, .012) for a in turn], .0075, 'ring', closed=True, sides=8, up=(0, 0, 1)); c.lathe([(lr + .012, .010), (lr + .010, -.004), (lr + .002, -.006), (lr - .006, .004), (lr - .008, .03)], 'trim', (lx, ly, z), (0, 0, 1), 48, out=True)
    c.lathe([(.082, .020), (.070, .050), (0, .062)], 'dark', (lx, ly, z), (0, 0, 1), 36); lamp(c, (lx - .034, ly + .004, z + .030), .034, core='projector', depth=.03); lamp(c, (lx + .036, ly + .004, z + .030), .034, core='lens', depth=.03)
    c.box((.150, .008, .03), (lx, ly - .040, z + .034), 'trim', .002); c.box((.150, .006, .03), (lx, ly + .046, z + .034), 'trim', .002)
    yp = float(k.on(TOP, .43, .735)[0][1]); c.lathe([(.056, -.006), (.056, .010), (.050, .016)], 'gloss', (.735, yp, .43), (0, 1, 0), 32, squash=(1, 1.85), out=True); c.lathe([(0, .052), (.018, .050), (.034, .041), (.045, .026), (.050, .012)], 'amber', (.735, yp, .43), (0, 1, 0), 32, squash=(1, 1.9), out=True)
    # --- grille: upright bars with a large badge before them
    z = F(.2, 1.0)[2]
    for i in range(8): w = .017 if i else .0085; c.box((w, .276, .034), (i * .0610 + (w / 2 if not i else 0), .991, z + .016), 'trim', .004)
    c.tube(k.follow(FRONT, shapely.line_merge(gr.buffer(.006).exterior.intersection(box(.001, 0, 1, 2))), .002, .02), .0095, 'trim', sides=8, up=(0, 0, 1)); roundel(c, (0, .991, z - .014), (0, 0, -1), .088)
    # --- bumper: nets behind the openings, two bright blades in each outer one, a plate of steel below
    net(k, 'mesh', FRONT, mid.intersection(half_), (0, 0, .050), .034, .005, .7); net(k, 'mesh', FRONT, duct, (0, 0, .060), .034, .005, .7)
    bars(k, duct, (.545, .630), 'trim', .034, .010, .010, inset=.012); bars(k, mid, (.502, .570), 'gloss', .040, .012, .014)
    c.tube([(x, .398, F(x, .398)[2] - .004) for x in np.linspace(0, .46, 9)], lambda t: .021 * (1 - .6 * t ** 8), 'steel2', sides=10, flat=.45, up=(0, 0, 1))
    # --- the strip along the flanks, hinges, handles
    for a, b in ((.300, 1.592), (1.608, 2.557), (2.573, 3.432), (3.448, 4.500)):
        x = S((a + b) / 2, 1.032)[0]; c.box((.030, .054, b - a), (x + .009, 1.032, (a + b) / 2), 'black', .006); c.box((.008, .022, b - a - .016), (x + .024, 1.032, (a + b) / 2), 'trim', .003)
    for zh in (1.622, 2.588):
        for y in (.740, 1.150): x = S(zh, y)[0]; c.tube([(x + .012, y - .042, zh), (x + .012, y + .042, zh)], .0125, 'paint', sides=12); c.box((.014, .050, .050), (x + .003, y, zh + .020), 'paint', .004)
    for zh in (2.400, 3.290):
        x = S(zh, 1.170)[0]; c.tube([(x - .01, 1.170, zh - .080), (x + .028, 1.170, zh - .068), (x + .036, 1.170, zh - .040), (x + .036, 1.170, zh + .030), (x + .026, 1.170, zh + .050), (x - .01, 1.170, zh + .058)], .0125, 'paint', sides=10, flat=1.5); c.lathe([(0, .030), (.013, .030), (.016, .026), (.016, 0)], 'trim', (x, 1.170, zh + .082), (1, 0, 0), 18, out=True)
    # --- gutters along the roof and down the windscreen, wipers, mirrors
    edge = [S(z, y, .004) for z, y in ((1.560, 1.290), (1.640, 1.420), (1.760, 1.620), (1.865, 1.800), (1.935, 1.862), (2.05, 1.874), (2.6, 1.878), (3.4, 1.878), (4.2, 1.876), (4.490, 1.872))]; c.tube(smooth3(edge, 5), .0105, 'paint', sides=8, flat=.75)
    for a, b in (((1.500, .10), (.64, 1.395)), ((1.505, -.54), (0, 1.395))):
        z, x = a; foot = k.on(TOP, z, abs(x))[0]; line = [F(q, 1.392, -.010) for q in np.linspace(max(b[0] - .50, 0), b[0], 8)]; c.tube(line, .006, 'black', sides=6, flat=1.5)
        if x > 0: c.tube([(x, 1.325, F(x, 1.35)[2] - .03), F(.40, 1.385, -.018)], .006, 'black', sides=6)
    housing(k, (1.045, 1.425, 1.800), (.215, .205, .165), base=(.868, 1.345, 1.770), square=.8, toe=.10)
    # --- running boards with the pipes before the rear wheels, and the frame underneath
    c.box((.125, .036, 1.700), (.905, .392, 2.315), 'black', .010); c.box((.016, .030, 1.690), (.972, .392, 2.315), 'steel2', .006)
    for z in np.linspace(1.56, 3.06, 31): c.box((.080, .006, .012), (.905, .412, z), 'rubber', .002)
    for z in (2.955, 3.080): n = len(c.parts); pipe(c, (0, 0, 0), .104, .072, .030, 'trim', depth=.16); turned(c, n, (.968, .318, z), 62)
    c.box((.56, .11, 3.9), (.28, .300, 2.35), 'under', .02); c.box((.20, .10, 1.6), (.72, .320, 2.32), 'under', .02); c.tube([(0, .345, WR), (.70, .345, WR)], .045, 'under', sides=12)
    # --- tail: lamps, reflectors, the third brake lamp, window wiper, badge, and the spare wheel in its steel case
    c.sink(s, 'tail', (0, 0, -.006), None, 'black'); rect = lambda p, d: c.tube(k.follow(REAR, p, d, .02), .0052, 'redbar', closed=True, sides=6, up=(0, 0, 1)); rect(tl.buffer(-.013), .0005); c.box((.085, .038, .006), (.700, .792, R(.70, .792)[2]), 'clear', .002); c.box((.070, .038, .006), (.800, .792, R(.80, .792)[2] + .001), 'amber', .002)
    c.box((.150, .030, .008), (.775, .655, R(.775, .655)[2]), 'red', .002); c.box((.19, .016, .012), (.095, 1.893, R(.095, 1.893)[2] + .002), 'redbar', .003)
    n = len(c.parts); zc = 4.545; at = (0, 1.130, zc); up = (0, 0, 1)
    c.lathe([(.352, .0), (.378, .030), (.384, .070), (.384, .215), (.379, .250), (.366, .276), (.346, .288)], 'steel2', at, up, 72, out=True); c.lathe([(.346, .288), (.338, .290), (.334, .284)], 'gloss', at, up, 72, out=True); c.lathe([(.334, .284), (.300, .300), (.16, .312), (0, .315)], 'paint', at, up, 72, out=True)
    roundel(c, (0, 1.130, zc + .318), (0, 0, 1), .078)
    halved(c, n)
    c.tube([R(.06, 1.338, .012), R(.30, 1.372, .016), R(.50, 1.380, .014)], .006, 'black', sides=6, flat=1.4)
    for y in (1.02, 1.62): c.tube([R(.718, y - .05, .012), R(.718, y + .05, .012)], .013, 'paint', sides=12)
    return s, c


def mirrored_z(p): return shapely.transform(p, lambda q: q * [1, -1])

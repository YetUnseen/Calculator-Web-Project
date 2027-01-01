"""Nissan Silvia Spec-R (S15), from its published measures, with the wide arches, splitter and wing of a drift car."""
from extras import *

L, W, H = 4.445, 1.800, 1.270
WF, WR, RF, RR = 0.930, 3.455, 0.318, 0.320
WHEELS = [(0.757, RF, WF, RF, 0.255), (0.752, RR, WR, RR, 0.275)]
PLATES = {'rear': dict(y=.478, z=L + .004, tilt=0)}
BOX = ((0, 0.06, -0.03), (0.94, 1.31, 4.50))
ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def solid():
    # Seen from the side: how far out the flank stands, along lines from sill to shoulder
    ends = lambda k, d=.845: [(0, .58 - k), (.08, .685 - k), (.20, .765 - k), (.38, .818 - k), (.62, d - k), (3.9, d - k), (4.12, d - .018 - k), (4.28, d - .060 - k), (4.38, d - .115 - k), (4.445, d - .18 - k)]
    side = Field((-0.05, 4.55), (0.0, 1.15), [
        ([(0, .11), (4.445, .13)], ends(.006), .008), ([(0, .215), (1.3, .205), (3.0, .205), (4.445, .24)], ends(-.014), .010), ([(0, .255), (1.3, .242), (3.0, .242), (4.445, .28)], ends(.016), .012),
        ([(0, .44), (1.5, .44), (3.0, .48), (4.445, .48)], ends(.015), .06), ([(0, .600), (.3, .672), (.93, .712), (1.6, .728), (2.7, .752), (3.455, .792), (4.0, .812), (4.445, .808)], ends(-.002), .010),
        ([(0, .622), (.3, .694), (.93, .734), (1.6, .750), (2.7, .774), (3.455, .814), (4.0, .834), (4.445, .830)], ends(.010), .010),
        ([(0, .66), (.3, .735), (.93, .800), (1.5, .842), (2.0, .862), (2.8, .890), (3.455, .918), (4.0, .928), (4.445, .915)], [(0, .49), (.08, .60), (.20, .69), (.38, .752), (.62, .782), (.93, .796), (1.5, .800), (2.8, .800), (3.455, .794), (3.9, .775), (4.12, .745), (4.28, .700), (4.38, .640), (4.445, .58)], .035),
    ], 0.0)
    # Wide arches: they swell out of the doors, up to just under the line along the car
    swell = lambda z0, z1, z2, z3: (lambda z: ease(z0, z1, z) * (1 - ease(z2, z3, z)))
    shelf = curve([(0, .61), (.3, .682), (.93, .722), (1.6, .738), (2.7, .762), (3.455, .802), (4.0, .822), (4.445, .818)])
    for along, much in ((swell(.14, .66, 1.08, 1.50), .046), (swell(2.50, 3.16, 3.74, 4.36), .049)): side.add(lambda z, y, a=along, m=much: m * a(z) * (1 - ease(-.030, .055, y - shelf(z))) * (.62 + .38 * ease(.12, .46, y)))
    for z0, y0, r0 in ((WF, RF, .359), (WR, RR, .363)): arch_lip(side, z0, y0, r0, .006, .012, .14)
    side.press(rounded(box(2.512, .790, 2.702, .828), .016), -.013, .006)
    # Bonnet and boot from above: height, from the middle outwards. Two creases run from the lamps to the screen, the middle is higher
    line = [(0, .515), (.03, .568), (.08, .598), (.15, .624), (.3, .664), (.6, .728), (.9, .786), (1.2, .840), (1.38, .870), (2.0, .92), (3.5, .940), (3.8, .940), (4.1, .933), (4.29, .930), (4.37, .938), (4.41, .934), (4.445, .87)]
    low = lambda a, b=0, c=1.6: [(z, y - (a if z < c else b)) for z, y in line]
    top = Field((-0.05, 4.55), (0.0, 1.0), [
        (0, line, .05), ([(0, .24), (.3, .30), (1.4, .50), (1.6, .52), (4.445, .52)], low(.008, .005), .010), ([(0, .275), (.3, .335), (1.4, .54), (1.6, .56), (4.445, .56)], low(.027, .010), .014),
        (.64, [(0, .455), (.08, .545), (.15, .577), (.3, .626), (.6, .695), (.9, .748), (1.2, .792), (1.38, .816), (2.0, .87), (3.5, .917), (3.8, .920), (4.1, .913), (4.29, .910), (4.37, .914), (4.445, .85)], .03),
        (.76, [(0, .42), (.08, .505), (.15, .542), (.3, .600), (.6, .677), (.9, .730), (1.2, .770), (1.38, .795), (2.0, .85), (3.5, .898), (3.8, .900), (4.1, .892), (4.29, .886), (4.37, .880), (4.445, .81)], .03),
        (.90, [(0, .36), (.15, .47), (.3, .535), (.6, .615), (.9, .670), (1.38, .74), (2.0, .80), (3.5, .838), (4.1, .836), (4.445, .74)], .03),
    ], 0.0, soft_u=.02)
    bow = lambda b, k=1: [(0, b), (.2, b + .010 * k), (.4, b + .042 * k), (.55, b + .092 * k), (.68, b + .160 * k), (.78, b + .245 * k), (.95, b + .50 * k)]
    front = Field((0, 1.0), (0.0, 1.0), [
        (.11, bow(.060), .010), (.155, bow(.020), .012), (.30, bow(.004), .05), (.42, bow(.0), .04), (.50, bow(.016), .03), (.57, bow(.062), .03), (.66, bow(.17), .03), (.85, bow(.50), .05),
    ], 0.0)
    bow2 = lambda b: [(0, b), (.3, b + .009), (.5, b + .036), (.62, b + .074), (.72, b + .130), (.80, b + .205), (.92, b + .42)]
    rear = Field((0, 1.0), (0.0, 1.1), [
        (.12, bow2(.11), .02), (.24, bow2(.045), .02), (.36, bow2(.008), .03), (.50, bow2(.0), .03), (.578, bow2(.005), .008), (.606, bow2(.040), .008), (.72, bow2(.052), .04),
        (.84, bow2(.046), .02), (.930, bow2(.030), .010), (.965, bow2(.055), .010), (1.02, bow2(.14), .012),
    ], 0.0)
    # The place of the number plate in the rear bumper
    rear.press([(-.3, .566), (.288, .566), (.258, .400), (-.3, .400)], .016, .009)
    # Cabin
    gside = Field((0.9, 4.55), (0.7, 1.4), [
        (.78, [(1.2, .78), (2.0, .828), (3.0, .828), (3.5, .80), (4.0, .72), (4.445, .62)], .03),
        ([(1.2, .82), (1.6, .852), (2.8, .895), (3.3, .915), (4.445, .93)], [(1.2, .735), (1.6, .782), (2.0, .796), (2.6, .794), (3.0, .776), (3.4, .728), (3.8, .650), (4.445, .48)], .015),
        (1.05, [(1.2, .645), (1.6, .694), (2.0, .712), (2.6, .710), (3.0, .688), (3.4, .630), (3.8, .545), (4.445, .36)], .06),
        (1.18, [(1.2, .55), (1.6, .602), (2.0, .624), (2.6, .622), (3.0, .598), (3.4, .535), (3.8, .445), (4.445, .25)], .05),
        (1.30, [(1.2, .46), (2.0, .535), (2.6, .535), (3.4, .44), (4.445, .14)], .05),
    ], 0.0, soft_u=.03)
    roof = [(.9, .60), (1.20, .765), (1.40, .876), (1.6, .982), (1.8, 1.080), (2.0, 1.165), (2.1, 1.200), (2.22, 1.231), (2.4, 1.258), (2.6, 1.270), (2.8, 1.264), (2.98, 1.243), (3.1, 1.217), (3.25, 1.170), (3.45, 1.090), (3.65, 1.000), (3.80, .930), (4.0, .84), (4.3, .70)]
    drop = lambda a: [(z, y - a * (1 if 2.3 < z < 2.9 else 1.3)) for z, y in roof]
    gtop = Field((0.9, 4.55), (0.0, 1.0), [(0, roof, .05), (.26, drop(.010), .1), (.44, drop(.033), .08), (.56, drop(.064), .05), (.78, drop(.15), .05)], 0.0, soft_u=.02)

    def field(x, y, z):
        body = smax(x - side(z, y), y - top(z, x), 0.055)
        body = smax(body, front(x, y) - z, 0.07)
        body = smax(body, z - (L - rear(x, y)), 0.045)
        cabin = smax(x - gside(z, y), y - gtop(z, x), 0.08)
        cabin = smax(smax(cabin, 0.80 - y, .02), z - 4.2, .02)
        k = smin(body, cabin, 0.03)
        return smax(k, np.interp(z, [0, .3, 1.2, 3.1, 3.8, 4.2, 4.445], [.115, .115, .125, .125, .16, .19, .21]) - y, 0.015)
    field.nose, field.back = front, lambda x, y: L - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('s15'); k = Kit(s, c)
    cut, gap = s.cut, k.gap; zx = lambda q: shapely.transform(q, lambda a: a[:, ::-1]); half = box(0, 0, 1.2, 1.5)
    ahead = lambda z: (lambda p: p[:, 2] < z); behind = lambda z: (lambda p: p[:, 2] > z); B = lambda x, y, *more: (x, y, float(s.back(np.array([x]), np.array([y]))[0]), *more)
    # --- windows: a long door glass, a small one behind it that ends in a point
    dlo = shape([(1.640, .858, 0), (2.0, .872), (2.6, .893), (3.0, .908), (3.24, .922), (3.415, .948, 0), (3.28, 1.022), (3.13, 1.098), (2.97, 1.158), (2.80, 1.192), (2.6, 1.207), (2.42, 1.199), (2.25, 1.170), (2.08, 1.108), (1.92, 1.028), (1.78, .946)])
    cut('trim', SIDE, dlo, where=lambda p: p[:, 0] > .4)
    pillar = Polygon([(2.795, .8), (2.848, .8), (2.868, 1.3), (2.815, 1.3)]); sail = Polygon([(1.5, .8), (1.815, .8), (1.815, 1.3), (1.5, 1.3)])
    cut('side', SIDE, dlo.buffer(-.015).difference(shapely.union_all([pillar, sail])), only='trim')
    ws = across([(0, 1.398), (.34, 1.425), (.54, 1.492), (.662, 1.592, 0), (.606, 1.84), (.528, 2.150, 0), (.38, 2.108), (.2, 2.088), (0, 2.083)])
    cut('trim', TOP, zx(ws), only='body', where=ahead(2.5)); cut('screen', TOP, zx(ws.buffer(-.018)), only='trim', where=ahead(2.5))
    cowl = across([(0, 1.322), (.3, 1.330), (.54, 1.370), (.705, 1.462, 0), (.705, 1.60, 0), (0, 1.60)]); cut('cowl', TOP, zx(cowl), only='body', where=ahead(1.65))
    rw = across([(0, 3.085), (.28, 3.075), (.462, 3.045, 0), (.520, 3.32), (.560, 3.585, 0), (.500, 3.655), (.3, 3.695), (0, 3.708)])
    cut('trim', TOP, zx(rw), only='body', where=behind(2.8)); cut('screen', TOP, zx(rw.buffer(-.020)), only='trim', where=behind(2.8))
    # --- wheel arches
    k.arch(WF, RF, .354, .350); k.arch(WR, RR, .358, .352)
    # --- long lamps that start in a point beside the nose and sweep back into the wings
    v = corner(40); N = lambda x, y, *more: (x, y, float(s.nose(np.array([x]), np.array([y]))[0]), *more)
    hl = poly3(v, [N(.318, .512, 0), N(.42, .556), N(.55, .598), N(.68, .640), (.780, .676, .44), (.838, .702, .600, 0), (.850, .645, .500), (.826, .580, .375), N(.755, .528), N(.64, .494), N(.52, .482), N(.40, .488)])
    cut('headlamp', v, hl.buffer(-.002), where=ahead(.75)); k.ring(v, hl, .005, where=ahead(.75))
    # --- the mouth, and a round lamp in a pocket on either side
    mouth = across([(0, .392), (.30, .392), (.43, .386, 0), (.505, .215), (.490, .172), (.45, .160), (0, .158)]); cut('mouth', FRONT, mouth, where=ahead(.5))
    duct = shape([(.575, .368), (.68, .386), (.775, .404), (.806, .375), (.800, .28), (.775, .195), (.72, .168), (.60, .165), (.560, .195), (.560, .30)]); cut('duct', FRONT, duct, where=ahead(.7))
    # --- louvres in the bonnet, slots behind the front wheels
    vent = shape([(.640, .150), (.632, .25), (.642, .365), (.700, .392), (.84, .385), (.922, .355), (.938, .25), (.930, .160), (.86, .142), (.70, .140)]); cut('vent', TOP, vent, where=ahead(1.2))
    slot = shape([(1.342, .545, 0), (1.352, .655), (1.400, .668), (1.462, .660), (1.458, .60), (1.442, .535, 0)]); cut('slot', SIDE, slot)
    # --- shut lines
    gap(SIDE, [(1.650, .866), (1.560, .835), (1.508, .770), (1.492, .60), (1.492, .42), (1.505, .242)]); gap(SIDE, [(2.822, .902), (2.816, .76), (2.792, .52), (2.740, .36), (2.680, .242)]); gap(SIDE, [(1.28, .240), (3.10, .240)], .004)
    gap(SIDE, [(.478, .578), (.505, .50), (.530, .43)], .0035); gap(SIDE, [(4.00, .700), (3.90, .668), (3.795, .610)], .0035)
    up = lambda p: p[:, 1] > .53
    hood = [(.345, .092), (.45, .135), (.57, .215), (.665, .330), (.712, .48), (.718, .70), (.706, 1.05), (.690, 1.38)]; gap(TOP, [(z, x) for x, z in hood], .0045, where=up); gap(TOP, [(.090, .342), (.070, .2), (.064, 0)], .0045, where=up)
    gap(TOP, [(3.790, 0), (3.785, .42), (3.765, .560), (3.80, .600), (4.0, .615), (4.24, .608), (4.34, .600), (4.45, .5985)], .0045, where=lambda p: p[:, 1] > .86)
    # --- tail lamps that wrap round the corners, the boot between them
    w = corner(38, True); tl = poly3(w, [B(.398, .652, 0), B(.425, .795, 0), B(.55, .814), B(.68, .820), (.800, .822, 4.150), (.842, .815, 3.965, 0), (.828, .745, 4.090), B(.735, .672), B(.60, .638), B(.48, .634)])
    cut('tail', w, tl.buffer(-.002), where=behind(3.9)); k.ring(w, tl, .005, where=behind(3.9)); a, b, d = (w(B(*q)) for q in ((.752, .60), (.735, .72), (.745, .90)))
    cut('blink', w, Polygon(smooth([tuple(a), tuple(b), tuple(d)], False) + [(d[0] + 1.5, d[1]), (a[0] + 1.5, a[1])]), only='tail')
    gap(REAR, [(.600, .95), (.597, .817)], .0045, where=behind(4.1), straight=True); gap(REAR, [(.408, .655), (.385, .622), (.34, .6135), (0, .6135)], .0045, where=behind(4.2))
    lock = shapely.Point(0, .745).buffer(.014, 24); cut('gap', REAR, lock.buffer(.001).difference(lock.buffer(-.002)), only='body', where=behind(4.2))
    flap = rounded(box(3.640, .848, 3.765, .914), .018); cut('flap', SIDE, flap.buffer(.002).difference(flap.buffer(-.002)), only='body')
    diff = rounded(Polygon([(-.2, .318), (.36, .318), (.41, .306), (.62, .302), (.66, .28), (.70, .05), (-.2, .05)]), .014); cut('diffuser', REAR, diff, where=behind(4.0), facing=-1)
    mark = rounded(box(.640, .430, .745, .452), .005); cut('reflector', REAR, mark, where=behind(4.0))

    k.shell({'trim': 'gloss', 'side': 'glass', 'screen': 'glass', 'headlamp': 'cover', 'tail': 'cover', 'blink': 'cover', 'reflector': 'red', 'diffuser': 'black', 'cowl': 'black'})
    c.skin(s, {'flap': 'gap:left'}); c.skin(s, {'flap': 'paint:right'})
    arches(c, s, k, WHEELS, [(.354, .350), (.358, .352)], .135, reach=.52)
    # --- head lamps: two round ones in a bright bowl, the indicator at the outer end
    since = len(c.parts); c.sink(s, 'headlamp', (-.018, 0, .070), 'lampin', 'lampin')
    lamp(c, (.478, .530, .118), .036, core='projector', bezel='silver', depth=.045); lamp(c, (.622, .560, .205), .046, core='projector', bezel='dark', depth=.055)
    for x, y, z, r in ((.478, .530, .118, .036), (.622, .560, .205, .046)): c.lathe([(r * 1.06, .010), (r * 1.34, .030)], 'silver', (x, y, z), (0, 0, 1), 28)
    e = [tuple(k.on(v, *v(q), -.012)[0]) for q in ((.755, .590, .330), (.800, .640, .440), (.832, .682, .560))]; c.tube([tuple(q) for q in smooth3(e, 4)], lambda t: .017 - .009 * t, 'amber', sides=10, flat=.55)
    # --- mouth: a cooler behind a mesh; fog lamps
    front = lambda b: (lambda u, w, t: (u, w, float(field_z(s, u, w)) + b - t))
    opening(c, s, 'mouth', (0, 0, .11), 'hole', 'black', r=.006); at = lambda x, y: float(field_z(s, x, y)) * .8 + .062
    for y in np.arange(.172, .392, .0215): slat(c, (0, 0, 0), [(x, y, at(x, y)) for x in np.linspace(0, np.interp(y, [.16, .215, .386], [.495, .515, .440]), 7)], .034, .0095, 'satin')
    patch(c, 'dark', lambda u, q: (u, .165 + q * .225, s.nose(u, np.full(np.shape(u), .28)) * .8 + .076), np.linspace(0, .495, 9), np.linspace(0, 1, 2), True)
    opening(c, s, 'duct', (-.03, 0, .09), 'hole', 'black', r=.005); lamp(c, (.682, .282, .222), .046, (-.20, 0, 1), 'lens', 'silver', .035)
    c.tube([(.705, .282, .30), (.682, .282, .250)], .030, 'black', sides=12)
    slat(c, (0, 0, 0), [(x, .345 + (x - .56) * .10, float(field_z(s, x, .34)) + .026) for x in np.linspace(.545, .80, 7)], .05, .007, 'black', 6)
    # --- splitter on two rods, blades at its ends
    edge = lambda x: float(field_z(s, x, .135)) - .012; path = [(x, .098, edge(x)) for x in np.linspace(0, .74, 12)] + [(.835, .098, .36), (.872, .098, .50), (.880, .098, .575)]
    sweep(c, rrect(.15, .012, .005, at=(-.030, 0)), path, 'carbon')
    for x in (.27,): c.tube([(x, .102, edge(x) + .012), (x, .225, float(field_z(s, x, .225)) + .004)], .0055, 'satin', sides=8)
    slab(c, rounded(Polygon([(.30, .100), (.575, .100), (.572, .215), (.52, .205)]), .006), 'carbon', upright(.874), .008)
    for y, z0, z1 in ((.300, .300, .505), (.400, .330, .525)):
        t = np.linspace(0, 1, 7); out = np.interp(t, [0, .25, .6, 1], [.012, .046, .064, .072]); lie = lambda u, q, h, y=y, z0=z0, z1=z1: tuple(np.array(k.on(SIDE, z0 + (z1 - z0) * u, y + u * .045)[0]) + [q, q * .25 + h, 0])
        slab(c, Polygon([(u, -.012) for u in t] + [(u, q) for u, q in zip(t, out)][::-1]), 'carbon', lie, .007, .0015)
    # --- openings on top and behind the wheels
    opening(c, s, 'vent', (0, -.045, 0), 'hole', 'black', r=.004)
    for z in (.690, .752, .814, .876): slat(c, (0, 0, 0), [tuple(k.on(TOP, z, x)[0] + [0, -.010, 0]) for x in np.linspace(.132, .400, 7)], .056, .006, 'black', -26)
    opening(c, s, 'slot', ramp((-.045, 0, 0), 2, 1.462, 1.345), 'black', 'black', r=.004)
    for y in (.578, .612, .646): slat(c, (0, 0, 0), [tuple(k.on(SIDE, z, y)[0] + [-.008, 0, 0]) for z in (1.334, 1.36, 1.40, 1.440, 1.474)], .020, .008, 'black')
    # --- blades along the sills
    sweep(c, rrect(.10, .012, .005, at=(-.030, 0)), smooth3([(.900, .112, 1.315), (.884, .112, 1.55), (.880, .112, 2.2), (.886, .112, 2.8), (.905, .112, 3.065)]), 'carbon')
    slab(c, rounded(Polygon([(2.84, .112), (3.065, .112), (3.072, .250), (3.03, .235)]), .006), 'carbon', upright(.900), .008)
    # --- tail lamps: two round ones in each, the outer larger
    c.sink(s, 'tail', (-.010, 0, -.030), 'red', 'gloss'); c.sink(s, 'blink', (-.018, 0, -.018), 'amber', 'gloss')
    for (x, y), r in (((.655, .738), .060), ((.505, .724), .050)):
        q, way = (x, y, B(x, y)[2] - .002), (.18 if x > .6 else .08, 0, 1)
        round_tail(c, q, r, axis=way, middle='red' if x > .6 else 'clear'); c.lathe([(r, -.035), (r, -.012)], 'gloss', q, way, 40, out=True)
    # --- one wide pipe, a floor with fins
    pipe(c, (.505, .222, L + .012), .124, material='chrome:right', dark='hole:right', wall=.004)
    slab(c, rounded(Polygon([(0, 3.96), (.46, 3.96), (.425, 4.385), (0, 4.415)]), .006), 'carbon', lambda u, q, t: (u, .122 + (q - 3.96) * .205 + t, q), .012)
    for x in (.070, .190, .310, .424): slab(c, rounded(Polygon([(4.02, .140), (4.36, .215), (4.43, .250), (4.452, .235), (4.440, .135), (4.40, .112), (4.05, .110)]), .005), 'carbon', upright(x), .009)
    # --- a wing on two metal posts
    foil(c, [(0, (4.060, 1.172), (4.335, 1.222), .085, .05), (.55, (4.060, 1.172), (4.335, 1.222), .085, .05), (.772, (4.068, 1.180), (4.335, 1.220), .085, .045)], 'carbon:wing')
    foil(c, [(0, (4.322, 1.232), (4.392, 1.268), .11, .03), (.772, (4.322, 1.230), (4.392, 1.264), .11, .03)], 'carbon:wing')
    slab(c, rounded(Polygon([(4.025, 1.110), (4.035, 1.215), (4.16, 1.245), (4.405, 1.290), (4.415, 1.180), (4.36, 1.105), (4.18, 1.095)]), .014), 'carbon:wing', upright(.778), .008)
    post = Polygon([(4.050, .925), (4.235, .925), (4.235, .950), (4.190, 1.05), (4.268, 1.196), (4.118, 1.172), (4.080, 1.05), (4.050, .955)]); slab(c, rounded(post, .010), 'satin:wing', upright(.350), .009, .002)
    c.box((.050, .008, .20), (.350, .940, 4.143), 'satin:wing', .003)
    # --- handles, mirrors, wipers
    k.handle(2.607, .808, .168, .024, strip=False, lift=.011)
    door_mirror(c, (.905, .945, 1.840), (.185, .118, .125), (.798, .868, 1.79), tilt=.10)
    for a, b in (((.06, 1.432), (.58, 1.540)), ((-.0, 1.420), (.03, 1.424))): c.tube([tuple(k.on(TOP, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, .010)[0]) for t in np.linspace(0, 1, 7)], .006, 'black', sides=6)
    roundel(c, tuple(k.on(FRONT, 0, .535)[0]), tuple(k.on(FRONT, 0, .535)[1]), .030); roundel(c, tuple(k.on(REAR, 0, .862)[0]), tuple(k.on(REAR, 0, .862)[1]), .026)
    return s, c

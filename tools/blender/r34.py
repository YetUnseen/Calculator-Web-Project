"""Nissan Skyline GT-R (R34), from its published measures."""
from extras import *

L, W, H = 4.600, 1.785, 1.360
WF, WR, RW = 0.880, 3.545, 0.330
WHEELS = [(0.7375, RW, WF, 0.33, 0.25), (0.7375, RW, WR, 0.33, 0.25)]
PLATES = {'front': dict(y=.335, z=-.016, tilt=0), 'rear': dict(y=.500, z=L + .004, tilt=0)}
BOX = ((0, 0.1, -0.03), (0.92, 1.40, 4.66))
ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def solid():
    # Seen from the side: how far out the flank stands, along lines from sill to shoulder
    ends = lambda k, d=.860: [(0, .62 - k), (.08, .735 - k), (.20, .803 - k), (.38, .842 - k), (.60, d - k), (4.10, d - k), (4.30, .846 - k), (4.45, .812 - k), (4.6, .72 - k)]
    side = Field((-0.05, 4.7), (0.0, 1.2), [
        ([(0, .16), (4.6, .16)], ends(.004), .008), ([(0, .245), (1.3, .238), (3.1, .238), (4.6, .26)], ends(-.004), .008), ([(0, .285), (1.3, .272), (3.1, .272), (4.6, .30)], ends(.016), .010),
        ([(0, .50), (4.6, .52)], ends(.006), .06), ([(0, .665), (.3, .728), (.88, .748), (2.75, .752), (3.545, .800), (4.1, .815), (4.6, .800)], ends(0), .010),
        ([(0, .685), (.3, .749), (.88, .770), (2.75, .774), (3.545, .824), (4.1, .838), (4.6, .822)], ends(.009), .008),
        ([(0, .75), (.3, .81), (.88, .853), (1.45, .900), (2.0, .915), (3.0, .945), (3.545, .955), (4.1, .960), (4.6, .94)], [(0, .50), (.08, .64), (.20, .725), (.38, .782), (.60, .806), (.88, .812), (2.0, .812), (3.0, .812), (3.5, .803), (4.0, .785), (4.3, .760), (4.45, .725), (4.6, .62)], .03),
    ], 0.0)
    # The arches are wider than the doors: they swell behind the front bumper and behind the doors, up to a crisp shelf
    swell = lambda z0, z1, z2, z3: (lambda z: ease(z0, z1, z) * (1 - ease(z2, z3, z)))
    shelf = curve([(0, .673), (.3, .738), (.88, .759), (2.75, .763), (3.545, .812), (4.1, .826), (4.6, .811)])
    for along in (swell(.12, .62, 1.02, 1.40), swell(2.76, 3.32, 3.85, 4.50)): side.add(lambda z, y, a=along: .0325 * a(z) * (1 - ease(-.014, .030, y - shelf(z))) * (.55 + .45 * ease(.12, .46, y)))
    for z0, ry in ((WF, .362), (WR, .360)): arch_lip(side, z0, RW, ry + .012, .0055, .012, .16)
    side.press(rounded(box(2.452, .822, 2.658, .864), .018), -.013, .006)
    # Bonnet and boot from above: height, from the middle outwards. The bonnet has a raised middle between two creases
    line = [(0, .675), (.04, .722), (.10, .749), (.3, .796), (.6, .846), (.9, .884), (1.2, .914), (1.45, .934), (2.0, .97), (3.5, 1.0), (3.8, 1.0), (4.1, .996), (4.40, .992), (4.50, .990), (4.60, .93)]
    low = lambda a, b=0, c=1.45: [(z, y - (a if z < c else b)) for z, y in line]
    top = Field((-0.05, 4.7), (0.0, 1.0), [
        (0, line, .05), ([(0, .30), (.3, .34), (1.4, .50), (1.6, .52), (4.6, .52)], low(.004, .004), .008), ([(0, .335), (.3, .375), (1.4, .535), (1.6, .56), (4.6, .56)], low(.018, .008), .012),
        (.70, [(0, .635), (.04, .684), (.10, .715), (.3, .766), (.6, .818), (.9, .853), (1.2, .876), (1.45, .891), (2.0, .92), (3.5, .975), (3.8, .980), (4.1, .977), (4.40, .972), (4.50, .968), (4.60, .90)], .03),
        (.80, [(0, .60), (.10, .690), (.3, .744), (.6, .797), (.9, .832), (1.2, .857), (1.45, .874), (2.0, .91), (3.5, .955), (3.8, .958), (4.1, .955), (4.40, .950), (4.50, .944), (4.60, .87)], .03),
        (.92, [(0, .55), (.10, .64), (.3, .69), (.6, .74), (.9, .78), (1.45, .82), (2.0, .87), (3.5, .905), (4.1, .905), (4.50, .89), (4.60, .82)], .03),
    ], 0.0, soft_u=.02)
    # The nose from the front: how far back it lies
    bow = lambda b, k=1: [(0, b), (.2, b + .007 * k), (.4, b + .030 * k), (.55, b + .064 * k), (.7, b + .125 * k), (.8, b + .205 * k), (.95, b + .42 * k)]
    front = Field((0, 1.0), (0.0, 1.1), [
        (.16, bow(.045), .008), (.195, bow(.018), .010), (.30, bow(.006), .04), (.45, bow(.0), .05), (.565, bow(.004), .010), (.588, bow(.024), .006),
        ([(0, .725), (.45, .730), (.95, .765)], bow(.056), .012), (.77, bow(.12), .012), (.95, bow(.42), .05),
    ], 0.0)
    bow2 = lambda b: [(0, b), (.3, b + .006), (.5, b + .024), (.65, b + .056), (.75, b + .105), (.82, b + .175), (.95, b + .45)]
    rear = Field((0, 1.0), (0.0, 1.2), [
        (.16, bow2(.09), .02), (.28, bow2(.035), .02), (.42, bow2(.004), .03), (.595, bow2(.0), .010), (.625, bow2(.012), .006), (.637, bow2(.046), .008), (.80, bow2(.054), .05),
        (.945, bow2(.062), .010), (.985, bow2(.072), .008), (1.03, bow2(.15), .012),
    ], 0.0)
    # The place of the number plate in the rear bumper
    rear.press([(-.3, .606), (.285, .606), (.245, .420), (-.3, .420)], .020, .011)
    # Cabin
    gside = Field((0.9, 4.7), (0.7, 1.5), [
        (.80, [(1.2, .80), (2.0, .835), (3.2, .835), (3.6, .815), (4.1, .74), (4.6, .66)], .03),
        ([(1.2, .88), (1.6, .905), (2.8, .948), (3.4, .965), (4.6, .97)], [(1.2, .755), (1.6, .795), (2.0, .803), (2.8, .800), (3.2, .782), (3.6, .735), (4.0, .665), (4.6, .55)], .015),
        (1.12, [(1.2, .665), (1.6, .705), (2.0, .716), (2.8, .712), (3.2, .690), (3.6, .635), (4.0, .56), (4.6, .45)], .06),
        (1.27, [(1.2, .57), (1.6, .615), (2.0, .632), (2.8, .628), (3.2, .604), (3.6, .545), (4.0, .47), (4.6, .36)], .05),
        (1.40, [(1.2, .48), (2.0, .548), (2.8, .545), (3.6, .46), (4.6, .25)], .05),
    ], 0.0, soft_u=.03)
    roof = [(.9, .66), (1.20, .835), (1.36, .927), (1.6, 1.066), (1.85, 1.208), (2.02, 1.294), (2.15, 1.331), (2.35, 1.354), (2.55, 1.360), (2.8, 1.352), (3.0, 1.332), (3.13, 1.304), (3.3, 1.241), (3.5, 1.147), (3.7, 1.043), (3.9, .93), (4.2, .76)]
    drop = lambda a: [(z, y - a * (1 if 2.2 < z < 3.0 else 1.35)) for z, y in roof]
    gtop = Field((0.9, 4.7), (0.0, 1.0), [(0, roof, .05), (.30, drop(.010), .1), (.48, drop(.030), .08), (.60, drop(.058), .05), (.80, drop(.13), .05)], 0.0, soft_u=.02)

    def field(x, y, z):
        body = smax(x - side(z, y), y - top(z, x), 0.035)
        body = smax(body, front(x, y) - z, 0.045)
        body = smax(body, z - (L - rear(x, y)), 0.045)
        cabin = smax(x - gside(z, y), y - gtop(z, x), 0.07)
        cabin = smax(smax(cabin, 0.84 - y, .02), z - 4.3, .02)
        k = smin(body, cabin, 0.02)
        return smax(k, np.interp(z, [0, .3, 1.2, 3.2, 3.9, 4.3, 4.6], [.155, .15, .155, .155, .19, .21, .24]) - y, 0.015)
    field.nose, field.back = front, lambda x, y: L - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('r34'); k = Kit(s, c)
    cut, gap = s.cut, k.gap; zx = lambda q: shapely.transform(q, lambda a: a[:, ::-1])
    ahead = lambda z: (lambda p: p[:, 2] < z); behind = lambda z: (lambda p: p[:, 2] > z)
    # --- windows: a long door glass and a small one behind it
    dlo = shape([(1.600, .918, 0), (2.0, .932), (2.7, .950), (3.10, .962), (3.285, .968, 0), (3.225, 1.040), (3.120, 1.170), (3.030, 1.262), (2.985, 1.284), (2.85, 1.297), (2.62, 1.302), (2.42, 1.292), (2.26, 1.266), (2.12, 1.216), (1.95, 1.122), (1.78, 1.022)])
    cut('trim', SIDE, dlo, where=lambda p: p[:, 0] > .4)
    pillar = Polygon([(2.735, .85), (2.790, .85), (2.835, 1.4), (2.780, 1.4)]); sail = Polygon([(1.5, .8), (1.80, .8), (1.80, 1.3), (1.5, 1.3)])
    cut('side', SIDE, dlo.buffer(-.016).difference(shapely.union_all([pillar, sail])), only='trim')
    ws = across([(0, 1.375), (.36, 1.400), (.58, 1.468), (.695, 1.560, 0), (.625, 1.83), (.545, 2.135, 0), (.40, 2.075), (.2, 2.045), (0, 2.038)])
    cut('trim', TOP, zx(ws), only='body', where=ahead(2.5)); cut('screen', TOP, zx(ws.buffer(-.020)), only='trim', where=ahead(2.5))
    # What lies under the wipers is black
    cowl = across([(0, 1.300), (.3, 1.306), (.55, 1.340), (.735, 1.430, 0), (.735, 1.56, 0), (0, 1.56)]); cut('cowl', TOP, zx(cowl), only='body', where=ahead(1.6))
    rw = across([(0, 3.120), (.30, 3.108), (.500, 3.075, 0), (.560, 3.40), (.610, 3.655, 0), (.560, 3.700), (.33, 3.728), (0, 3.735)])
    cut('trim', TOP, zx(rw), only='body', where=behind(2.8)); cut('screen', TOP, zx(rw.buffer(-.022)), only='trim', where=behind(2.8))
    # --- wheel arches
    k.arch(WF, RW, .372, .362); k.arch(WR, RW, .372, .360)
    # --- head lamps, the slim grille between them, the mouth with a duct at either end
    v = corner(38); hl = poly3(v, [(.355, .714, .087, 0), (.50, .728, .118), (.66, .740, .177), (.79, .748, .285), (.858, .742, .395, 0), (.846, .685, .355), (.82, .634, .290), (.74, .610, .19), (.60, .601, .115), (.440, .600, .064, 0)])
    cut('headlamp', v, hl.buffer(-.002), where=ahead(.6)); k.ring(v, hl, .005, where=ahead(.6))
    gr = rounded(Polygon([(-.2, .698), (.330, .698), (.398, .622), (-.2, .622)]), .008); cut('grille', FRONT, gr, where=ahead(.4))
    mouth = rounded(Polygon([(-.4, .455), (.430, .455), (.505, .212), (-.4, .212)]), .018); cut('intake', FRONT, mouth, where=ahead(.5))
    duct = rounded(Polygon([(.505, .445), (.800, .432), (.812, .36), (.790, .222), (.572, .212)]), .020); cut('duct', FRONT, duct, where=ahead(.6))
    turn = rounded(Polygon([(.610, .530), (.850, .539), (.850, .511), (.619, .503)]), .006); cut('turn', FRONT, turn, where=ahead(.6)); k.ring(FRONT, turn, .004, where=ahead(.6))
    mark = rounded(box(1.300, .655, 1.352, .681), .008); cut('marker', SIDE, mark)
    # --- shut lines
    gap(SIDE, [(1.500, .93), (1.468, .90), (1.440, .84), (1.432, .60), (1.436, .285)]); gap(SIDE, [(2.762, .96), (2.750, .80), (2.744, .52), (2.700, .38), (2.640, .285)]); gap(SIDE, [(1.24, .282), (3.19, .282)], .004)
    gap(SIDE, [(.492, .700), (.498, .60), (.505, .50)], .0035); gap(SIDE, [(4.13, .640), (4.02, .630), (3.90, .610)], .0035)
    up = lambda p: p[:, 1] > .69
    hood = [(.352, .095), (.55, .133), (.70, .215), (.742, .32), (.752, .6), (.748, 1.1), (.735, 1.40)]; gap(TOP, [(z, x) for x, z in hood], .0045, where=up); gap(TOP, [(.093, .36), (.070, .2), (.064, 0)], .0045, where=up)
    gap(TOP, [(3.765, .640), (3.80, .672), (4.0, .690), (4.35, .690), (4.56, .686)], .0045, where=lambda p: p[:, 1] > .934); gap(TOP, [(3.768, 0), (3.766, .5), (3.765, .640)], .0045)
    gap(REAR, [(.6885, .960), (.688, .940), (.682, .932), (.395, .932), (.362, .905), (.352, .66), (0, .655)], .0045, where=behind(4.3), straight=True)
    flap = rounded(box(3.715, .846, 3.855, .936), .022); s.cut('flap', SIDE, flap.buffer(.002).difference(flap.buffer(-.002)), only='body')
    # --- four round tail lamps
    tail = [(.655, .796, .086), (.462, .796, .070)]
    for x, y, r in tail: cut('tail', REAR, shapely.Point(x, y).buffer(r, 32), where=behind(4.2)); k.ring(REAR, shapely.Point(x, y).buffer(r + .001, 32), .004, where=behind(4.2))
    # --- a black floor under the tail
    diff = Polygon([(-.2, .312), (.43, .312), (.465, .295), (.49, .235), (.70, .225), (.72, .05), (-.2, .05)]); cut('diffuser', REAR, diff, where=behind(4.1), facing=-1)
    refl = rounded(box(.690, .368, .800, .392), .006); cut('reflector', REAR, refl, where=behind(4.2))

    k.shell({'trim': 'gloss', 'side': 'glass', 'screen': 'glass', 'headlamp': 'cover', 'tail': 'cover', 'marker': 'amber', 'turn': 'amber', 'reflector': 'red', 'diffuser': 'black', 'cowl': 'black'})
    c.skin(s, {'flap': 'gap:right'}); c.skin(s, {'flap': 'paint:left'})
    c.sink(s, 'arch', (-.030, 0, 0), None, 'paint'); k.wells(WHEELS, [(.372, .362), (.372, .360)])
    # --- head lamps: a projector outside, a reflector beside it
    c.sink(s, 'headlamp', (-.020, 0, .085), 'lampin', 'lampin')
    for (x, y, z), r in (((.694, .674, .222), .053), ((.556, .667, .152), .050)):
        c.lathe([(r * 1.10, .030), (r * 1.10, .002), (r * 1.04, -.003), (r * .97, .002)], 'chrome', (x, y, z), (0, 0, 1), 32)
        c.lathe([(r * .97, .002), (r * .90, .018), (r * .72, .034), (r * .50, .042)], 'silver' if x < .6 else 'dark', (x, y, z), (0, 0, 1), 32)
        c.lathe([(0, -.002 if x > .6 else .020), (r * .30, .002 if x > .6 else .022), (r * .55, .016 if x > .6 else .034), (r * .62, .040)], 'projector', (x, y, z), (0, 0, 1), 28)
    # --- grille and mouth
    c.sink(s, 'grille', (0, 0, .05), 'hole', 'black'); slat(c, (0, 0, 0), [(x, .660, float(field_z(s, x, .660)) + .014) for x in np.linspace(0, .362, 9)], .02, .010, 'gloss')
    c.sink(s, 'intake', (0, 0, .09), 'hole', 'black'); mesh = lambda b: (lambda u, w, t: (u, w, float(field_z(s, u, w)) + b - t))
    c.plate(hexes(mouth.intersection(box(0, 0, 1, 1)).buffer(-.002), .030, .0045), 'mesh', mesh(.055), 0); c.sink(s, 'duct', (0, 0, .10), 'hole', 'black')
    c.plate(hexes(duct.buffer(-.002), .030, .0045), 'mesh', mesh(.065), 0)
    # A black lip all along the bottom of the bumper
    edge = lambda x: float(field_z(s, x, .175)) + .010
    lip = [(x, .150, edge(x)) for x in np.linspace(0, .72, 13)] + [(.795, .150, .30), (.838, .150, .42), (.852, .150, .50)]; sweep(c, [(.030, -.008), (.030, .004), (.012, .016), (-.06, .016), (-.06, -.010)], lip, 'black')
    # --- tail lamps: a red ring that glows, round a darker middle
    c.sink(s, 'tail', (0, 0, -.030), 'red', 'gloss')
    for x, y, r in tail: round_tail(c, (x, y, float(field_z(s, x, y, 'back'))), r, middle='red' if x > .6 else 'clear')
    # --- pipe on one side, fins
    pipe(c, (.590, .262, L - .020), .122, material='chrome:right', dark='hole:right')
    c.plate(Polygon([(0, 4.08), (.44, 4.08), (.47, 4.575), (0, 4.590)]), 'black', lambda u, w, t: (u, .170 + (w - 4.08) * .135 - t, w), .012)
    for x in (.075, .205, .335, .455): c.plate(Polygon([(4.20, .185), (4.585, .245), (4.597, .200), (4.56, .178), (4.24, .150)]), 'black', lambda u, w, t, x=x: (x + t, w, u), .006)
    # --- the wing: a blade between two posts
    foil = [(.108, -.028), (.113, -.016), (.098, -.002), (.05, .012), (-.02, .019), (-.106, .024), (-.110, .015), (-.02, -.004), (.05, -.017), (.095, -.032)]
    sweep(c, foil, [(0, 1.188, 4.395), (.35, 1.187, 4.395), (.632, 1.184, 4.395)], 'paint:wing')
    post = lambda x, y, z0, z1, t: [(x + a * t / 2, y, z0 + (z1 - z0) * b) for a, b in ((.0, 0), (.7, .06), (1, .25), (1, .75), (.6, .95), (0, 1), (-.6, .95), (-1, .75), (-1, .25), (-.7, .06))]
    loft(c, [post(.690, .955, 4.06, 4.50, .060), post(.676, 1.000, 4.12, 4.49, .044), post(.662, 1.06, 4.20, 4.485, .036), post(.650, 1.12, 4.255, 4.49, .034), post(.645, 1.175, 4.275, 4.500, .034), post(.643, 1.200, 4.285, 4.505, .032), post(.642, 1.214, 4.31, 4.505, .020)], 'paint:wing')
    c.box((.130, .010, .006), (.065, 1.198, 4.503), 'redbar:wing', .002)
    # --- handles, mirrors, wipers
    k.handle(2.555, .843, .186, .026, strip=False, lift=.012)
    housing(k, (.930, 1.005, 1.770), (.200, .135, .16), base=(.80, .940, 1.76))
    for a, b in (((.08, 1.415), (.60, 1.520)), ((-.0, 1.405), (.03, 1.410))): c.tube([tuple(k.on(TOP, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, .010)[0]) for t in np.linspace(0, 1, 7)], .006, 'black', sides=6)
    return s, c

"""Ford Mustang Shelby GT500 of 2020 (S550), from its published measures."""
from extras import *

L, W, H = 4.811, 1.941, 1.379
WF, WR, RW = 0.985, 3.705, 0.353
WHEELS = [(0.7905, RW, WF, 0.353, 0.30), (0.7905, RW, WR, 0.353, 0.30)]
PLATES = {'front': dict(y=.375, z=-.020, tilt=0), 'rear': dict(y=.560, z=L + .004, tilt=0)}
BOX = ((0, 0.08, -0.03), (1.0, 1.42, 4.87))
ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def solid():
    # Seen from the side: how far out the flank stands, along lines from sill to shoulder
    ends = lambda k, d=.925, r=.925: [(0, .64 - k), (.08, .755 - k), (.20, .835 - k), (.38, .888 - k), (.62, d - k), (1.3, d - k), (3.4, d - k), (4.1, r - k), (4.35, r - .022 - k), (4.6, r - .080 - k), (4.75, r - .150 - k), (4.811, r - .20 - k)]
    side = Field((-0.05, 4.9), (0.0, 1.25), [
        ([(0, .15), (4.811, .16)], ends(.012), .010), ([(0, .235), (1.4, .225), (3.3, .225), (4.811, .26)], ends(.006), .010), ([(0, .275), (1.4, .262), (3.3, .262), (4.811, .30)], ends(.028), .012),
        ([(0, .40), (1.5, .40), (3.1, .48), (4.811, .48)], ends(.002), .022), ([(0, .56), (1.5, .57), (3.1, .64), (4.811, .66)], ends(.016), .05),
        ([(0, .72), (.3, .782), (.985, .822), (1.6, .822), (2.4, .832), (3.1, .868), (3.705, .905), (4.3, .925), (4.811, .915)], ends(-.004), .010),
        ([(0, .745), (.3, .806), (.985, .848), (1.6, .848), (2.4, .858), (3.1, .894), (3.705, .931), (4.3, .950), (4.811, .940)], ends(.012), .010),
        ([(0, .80), (.3, .860), (.985, .910), (1.6, .938), (2.4, .955), (3.1, .985), (3.705, 1.025), (4.3, 1.040), (4.811, 1.02)], [(0, .54), (.08, .665), (.20, .748), (.38, .805), (.62, .838), (.985, .850), (1.6, .858), (2.4, .862), (3.1, .862), (3.705, .848), (4.3, .815), (4.6, .745), (4.811, .62)], .03),
    ], 0.0)
    # Fenders swell over the wheels
    swell = lambda z0, z1, z2, z3: (lambda z: ease(z0, z1, z) * (1 - ease(z2, z3, z)))
    crease = curve([(0, .732), (.3, .794), (.985, .835), (1.6, .835), (2.4, .845), (3.1, .881), (3.705, .918), (4.3, .938), (4.811, .928)])
    for along, k in ((swell(.10, .75, 1.10, 1.62), .046), (swell(2.75, 3.55, 3.85, 4.60), .046)): side.add(lambda z, y, a=along, k=k: k * a(z) * (1 - ease(-.05, .10, y - crease(z))) * (.80 + .20 * ease(.12, .50, y)))
    for z0 in (WF, WR): arch_lip(side, z0, RW, .404, .006, .014, .16)
    side.press(rounded(box(2.700, .822, 2.930, .872), .022), -.014, .007)
    # Bonnet and boot from above: height, from the middle outwards
    line = [(0, .705), (.03, .762), (.08, .800), (.25, .842), (.6, .893), (1.0, .938), (1.4, .974), (1.62, .992), (2.2, 1.03), (3.6, 1.08), (4.2, 1.088), (4.45, 1.084), (4.68, 1.086), (4.74, 1.082), (4.811, 1.02)]
    low = lambda a, b=0, c=1.7: [(z, y - (a if z < c else b)) for z, y in line]
    top = Field((-0.05, 4.9), (0.0, 1.05), [
        (0, line, .05), ([(0, .40), (.4, .42), (1.4, .50), (4.811, .56)], low(.004, .005), .012), ([(0, .45), (.4, .475), (1.4, .56), (4.811, .62)], low(.030, .012), .016),
        (.74, [(0, .635), (.03, .700), (.08, .742), (.25, .795), (.6, .848), (1.0, .885), (1.4, .915), (1.62, .932), (2.2, .97), (3.6, 1.045), (4.2, 1.062), (4.45, 1.060), (4.68, 1.060), (4.811, .985)], .03),
        (.86, [(0, .59), (.08, .70), (.25, .762), (.6, .818), (1.0, .860), (1.4, .890), (1.62, .908), (2.2, .95), (3.6, 1.018), (4.2, 1.030), (4.45, 1.026), (4.68, 1.020), (4.811, .94)], .03),
        (1.0, [(0, .52), (.25, .70), (.6, .76), (1.0, .80), (1.62, .86), (3.6, .96), (4.2, .965), (4.811, .87)], .03),
    ], 0.0, soft_u=.02)
    bow = lambda b, k=1: [(0, b), (.2, b + .006 * k), (.4, b + .028 * k), (.6, b + .080 * k), (.75, b + .160 * k), (.85, b + .255 * k), (.98, b + .46 * k)]
    front = Field((0, 1.05), (0.0, 1.15), [
        (.14, bow(.075), .010), (.19, bow(.045), .012), (.32, bow(.020), .04), (.47, bow(.010), .03), (.60, bow(.002), .05), (.72, bow(.0), .03), (.785, bow(.022), .015), (.83, bow(.075), .015), (1.0, bow(.45), .05),
    ], 0.0)
    bow2 = lambda b: [(0, b), (.3, b + .008), (.5, b + .032), (.65, b + .070), (.78, b + .135), (.88, b + .225), (.98, b + .42)]
    rear = Field((0, 1.05), (0.0, 1.25), [
        (.16, bow2(.12), .02), (.30, bow2(.045), .02), (.44, bow2(.006), .03), (.60, bow2(.0), .03), (.70, bow2(.010), .015), (.745, bow2(.040), .015), (.86, bow2(.048), .05),
        (.985, bow2(.020), .015), (1.03, bow2(.022), .010), (1.08, bow2(.08), .012),
    ], 0.0)
    # Cabin
    gside = Field((1.1, 4.9), (0.75, 1.5), [
        (.85, [(1.4, .82), (2.0, .875), (3.2, .885), (3.7, .86), (4.3, .76), (4.8, .66)], .03),
        ([(1.4, .92), (2.0, .950), (2.8, .975), (3.5, 1.03), (4.8, 1.05)], [(1.4, .775), (1.8, .828), (2.2, .846), (2.8, .842), (3.2, .815), (3.6, .752), (4.1, .650), (4.5, .55), (4.8, .46)], .015),
        (1.15, [(1.4, .665), (1.8, .728), (2.2, .754), (2.8, .748), (3.2, .715), (3.6, .640), (4.1, .52), (4.8, .33)], .06),
        (1.29, [(1.4, .56), (1.8, .625), (2.2, .660), (2.8, .655), (3.2, .615), (3.6, .53), (4.1, .40), (4.8, .20)], .05),
        (1.42, [(1.4, .46), (2.2, .56), (2.8, .555), (3.6, .42), (4.8, .05)], .05),
    ], 0.0, soft_u=.03)
    roof = [(1.2, .755), (1.45, .895), (1.62, .990), (1.85, 1.115), (2.1, 1.235), (2.3, 1.313), (2.45, 1.350), (2.62, 1.372), (2.8, 1.379), (3.0, 1.369), (3.2, 1.340), (3.45, 1.285), (3.7, 1.219), (3.95, 1.150), (4.15, 1.097), (4.35, 1.045), (4.7, .95)]
    drop = lambda a: [(z, y - a * (1 if 2.4 < z < 3.0 else 1.3)) for z, y in roof]
    gtop = Field((1.1, 4.9), (0.0, 1.05), [(0, roof, .05), (.30, drop(.010), .1), (.50, drop(.032), .08), (.62, drop(.060), .05), (.82, drop(.13), .05)], 0.0, soft_u=.02)

    def field(x, y, z):
        body = smax(x - side(z, y), y - top(z, x), 0.05)
        body = smax(body, front(x, y) - z, 0.05)
        body = smax(body, z - (L - rear(x, y)), 0.05)
        cabin = smax(x - gside(z, y), y - gtop(z, x), 0.08)
        cabin = smax(smax(cabin, 0.88 - y, .02), z - 4.5, .02)
        k = smin(body, cabin, 0.03)
        return smax(k, np.interp(z, [0, .3, 1.3, 3.3, 4.1, 4.5, 4.811], [.135, .13, .150, .150, .19, .22, .25]) - y, 0.015)
    field.nose, field.back = front, lambda x, y: L - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('gt500'); k = Kit(s, c)
    cut, gap = s.cut, k.gap; zx = lambda q: shapely.transform(q, lambda a: a[:, ::-1])
    ahead = lambda z: (lambda p: p[:, 2] < z); behind = lambda z: (lambda p: p[:, 2] > z); half = box(0, 0, 1.2, 1.5)
    # --- windows
    dlo = shape([(1.800, .945, 0), (2.4, .963), (3.0, .986), (3.30, 1.006), (3.47, 1.032), (3.545, 1.066, 0), (3.48, 1.112), (3.36, 1.168), (3.18, 1.228), (3.0, 1.268), (2.8, 1.290), (2.62, 1.291), (2.45, 1.268), (2.28, 1.207), (2.1, 1.108), (1.95, 1.026)])
    cut('trim', SIDE, dlo, where=lambda p: p[:, 0] > .4)
    pillar = Polygon([(2.985, .9), (3.045, .9), (3.085, 1.4), (3.025, 1.4)]); sail = Polygon([(1.6, .8), (2.005, .8), (2.005, 1.3), (1.6, 1.3)])
    cut('side', SIDE, dlo.buffer(-.016).difference(shapely.union_all([pillar, sail])), only='trim')
    ws = across([(0, 1.640), (.36, 1.668), (.60, 1.745), (.745, 1.860, 0), (.680, 2.12), (.595, 2.425, 0), (.44, 2.375), (.2, 2.345), (0, 2.340)])
    cut('trim', TOP, zx(ws), only='body', where=ahead(2.8)); cut('screen', TOP, zx(ws.buffer(-.020)), only='trim', where=ahead(2.8))
    cowl = across([(0, 1.560), (.3, 1.568), (.58, 1.612), (.790, 1.720, 0), (.785, 1.90, 0), (0, 1.90)]); cut('cowl', TOP, zx(cowl), only='body', where=ahead(1.95))
    rw = across([(0, 3.180), (.30, 3.172), (.535, 3.140, 0), (.565, 3.50), (.570, 3.90), (.545, 4.090, 0), (.40, 4.135), (.2, 4.155), (0, 4.160)])
    cut('trim', TOP, zx(rw), only='body', where=behind(2.9)); cut('screen', TOP, zx(rw.buffer(-.022)), only='trim', where=behind(2.9))
    # --- wheel arches
    k.arch(WF, RW, .400, .388); k.arch(WR, RW, .400, .388)
    # --- narrow lamps on either side of a mouth as wide as the nose, and a second one below
    v = corner(42); hl = poly3(v, [(.622, .702, .10, 0), (.640, .772, .125, 0), (.74, .792, .175), (.84, .814, .27), (.915, .838, .41), (.945, .852, .52, 0), (.935, .800, .47), (.90, .762, .36), (.82, .730, .25), (.72, .708, .155)])
    cut('headlamp', v, hl.buffer(-.002), where=ahead(.75)); k.ring(v, hl, .005, where=ahead(.75))
    gr = across([(0, .772), (.35, .776), (.555, .782, 0), (.598, .770), (.610, .735), (.590, .670), (.545, .595), (.500, .548), (.42, .530), (.2, .524), (0, .523)]); cut('grille', FRONT, gr, where=ahead(.45))
    low = across([(0, .452), (.30, .452), (.52, .464), (.585, .455), (.610, .420), (.600, .33), (.578, .235), (.545, .205), (.3, .198), (0, .197)]); cut('intake', FRONT, low, where=ahead(.5))
    duct = shape([(.706, .468), (.80, .496), (.880, .528), (.905, .500), (.898, .40), (.872, .285), (.83, .228), (.72, .208), (.680, .222), (.684, .33)]); cut('duct', FRONT, duct, where=ahead(.7))
    # --- the louvred opening in the bonnet, the slot behind the front wheel
    vent = across([(0, .560), (.25, .562), (.325, .585), (.340, .640), (.305, 1.120), (.280, 1.180), (.2, 1.200), (0, 1.203)]); cut('vent', TOP, zx(vent), where=ahead(1.4))
    slot = shape([(1.478, .800), (1.520, .790), (1.512, .66), (1.478, .520), (1.448, .515), (1.455, .66)]); cut('slot', SIDE, slot)
    # --- three upright lamps on each side of a black panel
    tailend = behind(4.35); panel = across([(0, .752), (.5, .752), (.80, .760), (.850, .785), (.862, .87), (.850, .945), (.80, .966), (.5, .968), (0, .968)]); cut('panel', REAR, panel, where=tailend)
    bars = [rounded(Polygon([(x, .774), (x + .085, .774), (x + .105, .946), (x + .020, .946)]), .010) for x in (.440, .562, .684)]
    for q in bars: cut('tail', REAR, q, only='panel', where=tailend)
    # --- shut lines
    gap(SIDE, [(1.800, .955), (1.745, .925), (1.700, .860), (1.680, .70), (1.678, .50), (1.690, .265)]); gap(SIDE, [(3.030, .985), (3.062, .90), (3.058, .74), (3.010, .52), (2.930, .36), (2.860, .265)]); gap(SIDE, [(1.40, .262), (3.29, .262)], .004)
    gap(SIDE, [(.575, .800), (.590, .70), (.585, .55), (.590, .45)], .0035); gap(SIDE, [(4.42, .755), (4.30, .720), (4.10, .690)], .0035)
    up = lambda p: p[:, 1] > .74
    hood = [(.630, .128), (.72, .190), (.800, .34), (.822, .60), (.826, 1.0), (.818, 1.35), (.800, 1.71)]; gap(TOP, [(z, x) for x, z in hood], .0045, where=up); gap(TOP, [(.120, .64), (.066, .4), (.044, .2), (.038, 0)], .0045, where=up)
    gap(TOP, [(4.175, 0), (4.170, .35), (4.135, .575), (4.19, .660), (4.45, .690), (4.76, .690)], .0045, where=lambda p: p[:, 1] > .99); gap(REAR, [(.690, 1.10), (.690, .966)], .0045, where=behind(4.5), straight=True)
    flap = shapely.Point(4.06, .955).buffer(.074, 32); cut('flap', SIDE, flap.buffer(.002).difference(flap.buffer(-.002)), only='body')
    # --- black under the tail, with four pipes in it
    diff = Polygon([(-.2, .415), (.30, .415), (.40, .395), (.73, .388), (.80, .33), (.835, .05), (-.2, .05)]); diff = rounded(diff, .02); cut('diffuser', REAR, diff, where=behind(4.2), facing=-1)
    refl = rounded(box(.700, .470, .830, .492), .006); cut('reflector', REAR, refl, where=behind(4.2))

    k.shell({'trim': 'gloss', 'side': 'glass', 'screen': 'glass', 'headlamp': 'cover', 'panel': 'gloss', 'tail': 'cover', 'reflector': 'red', 'diffuser': 'black', 'cowl': 'black'})
    c.skin(s, {'flap': 'gap:left'}); c.skin(s, {'flap': 'paint:right'})
    c.sink(s, 'arch', (-.030, 0, 0), None, 'paint'); k.wells(WHEELS, [(.400, .388), (.400, .388)])
    # --- head lamps: two projectors and three bars of light at their outer end
    c.sink(s, 'headlamp', (-.020, 0, .080), 'lampin', 'lampin')
    for (x, y, z), r in (((.705, .742, .170), .030), ((.785, .764, .235), .028)): lamp(c, (x, y, z), r)
    for i, (x, y, z) in enumerate(((.862, .790, .330), (.894, .803, .385), (.922, .817, .445))): c.tube([(x - .012, y - .030, z - .010), (x, y, z), (x + .008, y + .024, z + .010)], .006, 'ring', sides=8, flat=1.6)
    # --- mouths behind a mesh of diamonds
    mesh = lambda b: (lambda u, w, t: (u, w, float(field_z(s, u, w)) + b - t)); net = lambda q, b: c.plate(hexes(q.intersection(half).buffer(-.002), .036, .0048, 1.5), 'mesh', mesh(b), 0)
    c.sink(s, 'grille', (0, 0, .09), 'hole', 'black'); net(gr, .045); c.sink(s, 'intake', (0, 0, .09), 'hole', 'black'); net(low, .055)
    c.sink(s, 'duct', (-.02, 0, .09), 'hole', 'black')
    for y in (.28, .35, .42): slat(c, (0, 0, 0), [(x, y + (x - .7) * .16, float(field_z(s, x, y)) + .020) for x in np.linspace(.692, .884, 8)], .05, .010, 'black', 8)
    # --- splitter with upright ends
    edge = lambda x: float(field_z(s, x, .16)) + .015; path = [(x, .122, edge(x)) for x in np.linspace(0, .80, 13)] + [(.872, .122, .36), (.912, .122, .50), (.922, .122, .60)]
    sweep(c, [(.060, -.006), (.062, .003), (.050, .010), (-.05, .012), (-.05, -.008)], path, 'black')
    loft(c, [[(x0, .128, z0), (x0, .128, z1), (x0, y1, z1 - .02), (x0, y1, z0 + .08)] for x0, z0, z1, y1 in ((.944, .30, .56, .215), (.950, .30, .56, .215))], 'black')
    # --- bonnet louvres
    c.sink(s, 'vent', (0, -.05, .0), 'hole', 'black')
    for z in np.linspace(.635, 1.135, 6):
        wide = float(np.interp(z, [.56, .64, 1.12, 1.2], [.30, .332, .298, .25])); y = lambda x: float(k.on(TOP, .52, x)[0][1])
        slat(c, (0, 0, 0), [(x, float(np.interp(z, [.6, 1.0, 1.4], [.888, .934, .970])) - .012 - x * x * .05, z) for x in np.linspace(0, wide, 7)], .072, .008, 'black', -24)
    c.sink(s, 'slot', (-.030, 0, .015), 'hole', 'black')
    # --- tail lamps: deep bars, each with a line of light round its edge
    c.sink(s, 'tail', (0, 0, -.026), 'red', 'gloss')
    for q in bars:
        inner = q.buffer(-.012); core = inner.buffer(-.014); at = lambda u, w, t: (u, w, float(field_z(s, u, w, 'back')) - .010 + t)
        c.plate(rounded(inner, .006).difference(core), 'redbar', at, .012)
    # --- pipes, fins, the lip of the boot
    for x in (.505, .635): pipe(c, (x, .285, L - .055 - (x - .5) * .30), .104, material='chrome')
    for x in (.10, .24, .38): c.plate(Polygon([(4.36, .20), (4.72, .335), (4.752, .33), (4.745, .185), (4.40, .165)]), 'black', lambda u, w, t, x=x: (x + t, w, u), .007)
    # --- the wing on two posts, all carbon
    foil = [(.135, -.030), (.142, -.018), (.120, -.002), (.06, .014), (-.03, .020), (-.128, .022), (-.134, .040), (-.140, .040), (-.140, .012), (-.03, .000), (.06, -.014), (.115, -.034)]
    sweep(c, foil, [(0, 1.252, 4.620), (.40, 1.252, 4.620), (.66, 1.246, 4.622), (.755, 1.236, 4.626)], 'carbon:wing')
    loft(c, [[(x, y, z) for z, y in ((4.468, 1.196), (4.480, 1.262), (4.60, 1.285), (4.775, 1.295), (4.785, 1.215), (4.62, 1.190))] for x in (.752, .760)], 'carbon:wing')
    loft(c, [[(x, y, z) for z, y in ((4.42, 1.070), (4.60, 1.248), (4.70, 1.262), (4.735, 1.262), (4.700, 1.070))] for x in (.418, .428)], 'carbon:wing')
    c.box((.05, .010, .33), (.423, 1.090, 4.565), 'carbon:wing', .003)
    # --- handles, mirrors, wipers
    k.handle(2.815, .848, .205, .028, strip=False, lift=.012)
    housing(k, (1.010, 1.030, 1.985), (.215, .140, .17), base=(.880, .960, 1.965))
    for a, b in (((.06, 1.690), (.64, 1.815)), ((-.0, 1.678), (.03, 1.682))): c.tube([tuple(k.on(TOP, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, .010)[0]) for t in np.linspace(0, 1, 7)], .006, 'black', sides=6)
    return s, c

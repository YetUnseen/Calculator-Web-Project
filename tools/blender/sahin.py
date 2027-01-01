"""Tofas Sahin of about 1990, the Fiat 131 as built in Bursa, from its published measures."""
from extras import *

L, W, H = 4.262, 1.650, 1.411
WF, WR, RW = 0.760, 3.250, 0.292
WHEELS = [(0.710, RW, WF, 0.292, 0.170), (0.710, RW, WR, 0.292, 0.170)]
PLATES = {'front': dict(y=.478, z=-.004, tilt=0), 'rear': dict(y=.690, z=L - .047, tilt=0)}
BOX = (0, .1, -.03), (W / 2 + .05, H + .04, L + .03)
made_of(bowl=(0xd2d8dc, 0.26, 0.5, 0), trim=(0xd8dcdf, 0.14, 0.62, 0))


def solid():
    # The flank: nearly upright, with a crease below the windows
    side = Field((-0.05, 4.35), (0.0, 1.1), [
        ([(0, .20), (4.3, .20)], [(0, .70), (.12, .735), (.4, .760), (.8, .768), (2.2, .775), (3.3, .768), (3.9, .752), (4.15, .735), (4.3, .71)], .012),
        ([(0, .30), (4.3, .30)], [(0, .715), (.12, .752), (.4, .784), (.8, .794), (2.2, .802), (3.3, .795), (3.9, .776), (4.15, .755), (4.3, .73)], .02),
        ([(0, .53), (4.3, .54)], [(0, .722), (.12, .764), (.4, .800), (.8, .812), (2.2, .822), (3.3, .814), (3.9, .792), (4.15, .770), (4.3, .745)], .05),
        ([(0, .745), (.9, .760), (3.3, .785), (4.3, .800)], [(0, .720), (.12, .765), (.4, .800), (.8, .812), (2.2, .822), (3.3, .814), (3.9, .792), (4.15, .771), (4.3, .746)], .006),
        ([(0, .763), (.9, .778), (3.3, .803), (4.3, .818)], [(0, .711), (.12, .756), (.4, .791), (.8, .803), (2.2, .813), (3.3, .805), (3.9, .783), (4.15, .762), (4.3, .737)], .006),
        ([(0, .84), (1.3, .905), (3.3, .930), (4.3, .935)], [(0, .690), (.12, .738), (.4, .774), (.8, .787), (2.2, .796), (3.3, .788), (3.9, .766), (4.15, .744), (4.3, .718)], .02),
    ], [.004, .004, 0, 0, .002])
    for z in (WF, WR): arch_lip(side, z, RW + .008, .340, .007, .012)
    # The hood and boot from above
    line = [(0, .755), (.05, .779), (.10, .792), (.3, .811), (.6, .836), (1.0, .866), (1.25, .884), (1.4, .893), (2.4, .912), (3.3, .920), (3.6, .924), (3.9, .922), (4.10, .914), (4.19, .907), (4.3, .895)]
    low = lambda d: [(z, y - d) for z, y in line]
    top = Field((-0.05, 4.35), (0.0, .95), [
        (0, line, .05), ([(0, .345), (1.3, .455), (4.3, .455)], low(.003), .02), ([(0, .375), (1.3, .485), (4.3, .485)], [(z, y - (.013 if z < 1.35 else .004)) for z, y in line], .012),
        (.62, low(.015), .03), (.715, low(.021), .02), (.80, low(.045), .02), (.95, low(.13), .03)], 0.0, soft_u=.012)
    # The nose, upright and leaning back a little, and the tail
    bow = lambda b: [(0, b), (.3, b + .006), (.55, b + .020), (.68, b + .036), (.76, b + .062), (.85, b + .12)]
    front = Field((0, .95), (0, 1.1), [(.19, bow(.126), .01), (.34, bow(.094), .02), (.56, bow(.078), .02), (.755, bow(.092), .012), (.79, bow(.110), .01), (1.0, bow(.3), .03)], 0.0)
    rear = Field((0, .95), (0, 1.2), [(.20, bow(.150), .01), (.34, bow(.085), .02), (.56, bow(.062), .02), (.805, bow(.056), .012), (.84, bow(.040), .008), (.90, bow(.034), .012), (1.0, bow(.05), .03)], 0.0)
    # Cabin: straight thin pillars, a flat roof
    gside = Field((.9, 4.1), (.7, 1.55), [
        (.88, [(1.1, .745), (1.5, .778), (2.2, .788), (3.0, .782), (3.6, .755), (4.0, .73)], .02), (.92, [(1.1, .733), (1.5, .766), (2.2, .776), (3.0, .770), (3.6, .742), (4.0, .72)], .02),
        (1.14, [(1.1, .664), (1.5, .698), (2.2, .710), (3.0, .704), (3.6, .672), (4.0, .65)], .05), (1.34, [(1.1, .570), (1.5, .608), (2.2, .622), (3.0, .616), (3.6, .582), (4.0, .56)], .04), (1.46, [(1.1, .50), (2.2, .555), (4.0, .49)], .04)], .002, soft_u=.03)
    roof = [(1.10, .745), (1.30, .895), (1.60, 1.123), (1.80, 1.276), (1.885, 1.339), (1.95, 1.369), (2.10, 1.395), (2.35, 1.410), (2.55, 1.411), (2.75, 1.402), (2.92, 1.384), (3.00, 1.366), (3.06, 1.335), (3.30, 1.108), (3.50, .918), (3.70, .73)]
    bend = lambda a, b, d: [(z + (a * np.interp(z, [1.8, 2.3], [1, 0]) - b * np.interp(z, [2.6, 3.06], [0, 1])), y - d) for z, y in roof]
    gtop = Field((.9, 4.1), (0, .95), [(0, roof, .05), (.30, bend(.014, .012, .004), .08), (.50, bend(.040, .034, .014), .06), (.62, bend(.066, .058, .026), .05), (.80, bend(.12, .10, .06), .05)], 0.0, soft_u=.022)

    def field(x, y, z):
        body = smax(x - side(z, y), y - top(z, x), .045)
        body = smax(body, front(x, y) - z, .045)
        body = smax(body, z - (L - rear(x, y)), .04)
        cabin = smax(x - gside(z, y), y - gtop(z, x), .07)
        cabin = smax(smax(cabin, .80 - y, .02), z - 3.75, .02)
        return smax(smin(body, cabin, .022), np.interp(z, [0, .15, 1.2, 3.0, 3.7, 4.3], [.225, .205, .200, .200, .215, .245]) - y, .02)
    field.nose, field.back = front, lambda x, y: L - rear(x, y)
    return field


def model(cell=0.011):
    s = Skin(solid(), *BOX, cell); s.nose, s.back = s.field.nose, s.field.back; c = Car('sahin'); k = Kit(s, c); cut, gap = s.cut, k.gap
    zx = lambda q: shapely.transform(q, lambda a: a[:, ::-1]); nose = lambda x, y: s.nose(np.asarray(x, float), np.asarray(y, float)); tail = lambda x, y: s.back(np.asarray(x, float), np.asarray(y, float))
    fore, aft = (lambda p: p[:, 2] < .6), (lambda p: p[:, 2] > 3.7)
    # --- windows: a vent window in front, a quarter light behind, thin black rubber round them
    glass = rounded(Polygon([(1.478, .908), (2.212, .916), (2.206, 1.320), (2.010, 1.318)]), .022).union(rounded(Polygon([(2.300, .917), (3.044, .925), (2.926, 1.302), (2.294, 1.320)]), .022))
    cut('trim', SIDE, glass, where=lambda p: p[:, 0] > .4)
    bars = shapely.union_all([stroke([(1.742, .88), (1.762, 1.35)], .017), stroke([(2.822, .88), (2.806, 1.35)], .017)])
    cut('side', SIDE, glass.buffer(-.011).difference(bars), only='trim')
    ws = sym([(0, .914), (.35, .911), (.60, .902), (.700, .895, 0), (.588, 1.324, 0), (.35, 1.341), (0, 1.346)]); ahead = lambda p: (p[:, 2] < 2.4) & (p[:, 2] > 1.2)
    cut('trim', FRONT, ws, only='body', where=ahead); cut('screen', FRONT, ws.buffer(-.012), only='trim', where=ahead)
    rw = sym([(0, .952), (.40, .950), (.664, .944, 0), (.566, 1.334, 0), (.35, 1.348), (0, 1.352)]); behind = lambda p: (p[:, 2] > 2.8) & (p[:, 2] < 3.6)
    cut('trim', REAR, rw, only='body', where=behind); cut('screen', REAR, rw.buffer(-.012), only='trim', where=behind)
    # The louvre in the rear pillar, and the one below the windscreen
    vent = rounded(Polygon([(3.152, 1.000), (3.202, 1.000), (3.150, 1.165), (3.102, 1.165)]), .006); cut('vent', SIDE, vent, where=lambda p: p[:, 0] > .4)
    cut('cowl', TOP, Polygon([(1.276, -.1), (1.276, .40), (1.284, .60), (1.302, .690), (1.328, .690), (1.318, .60), (1.306, .40), (1.302, -.1)]))
    k.arch(WF, RW + .008, .336, .334); k.arch(WR, RW + .008, .336, .334)
    # --- the face: one dark band from corner to corner, for lamps and grille
    v = corner(45); band = box(-.1, .600, .800, .764); cut('face', FRONT, band, where=lambda p: (p[:, 2] < .5) & (p[:, 0] < .662))
    amber = poly3(v, [(.663, .603, .112, 0), (.663, .761, .124, 0), (.735, .760, .150), (.769, .757, .235, 0), (.767, .640, .222), (.757, .606, .185, 0), (.735, .603, .145)], smoothed=False); cut('corner', v, amber.buffer(-.002)); k.ring(v, amber, .006)
    # --- tail lamps
    lampbox = rounded(box(.338, .604, .764, .776), .012); cut('tail', REAR, lampbox, where=aft)
    # --- shut lines
    gap(FRONT, [(0, .776), (.60, .776), (.705, .773)], .005, where=fore)
    gap(TOP, bent([(.128, .700), (.6, .716), (1.264, .727), (1.262, .60), (1.262, 0)], .03), .0045, straight=True)
    gap(SIDE, bent([(1.352, .880), (1.284, .866), (1.266, .78), (1.264, .225)], .04), straight=True, facing=.3); gap(SIDE, [(2.254, .915), (2.256, .225)], straight=True)
    gap(SIDE, [(3.080, .925), (3.080, .80), (3.066, .67), (3.008, .570), (2.930, .470), (2.884, .365), (2.866, .225)])
    gap(SIDE, bent([(1.412, .912), (1.958, 1.338), (2.10, 1.352), (2.90, 1.340), (2.975, 1.310), (3.092, .925)], .05), .004, straight=True, where=lambda p: p[:, 0] > .4, facing=.45)
    gap(SIDE, [(2.252, .91), (2.250, 1.35)], .004, straight=True, where=lambda p: p[:, 0] > .4)
    gap(TOP, [(3.505, 0), (3.505, .60), (3.520, .655), (3.56, .672), (4.12, .652)], .0045); gap(REAR, [(0, .800), (.60, .800), (.652, .806), (.664, .84), (.662, .93)], .0045, where=aft)
    k.ring(SIDE, rounded(box(3.60, .70, 3.755, .835), .012), .0035)
    # --- low down: a slot for the radiator, black where stones fly
    slot = rounded(box(-.1, .318, .430, .378), .012); cut('slot', FRONT, slot, where=fore)
    cut('sill', SIDE, box(1.0, .1, 3.0, .238), where=lambda p: p[:, 0] > .6)

    k.shell({'trim': 'rubber', 'side': 'glass', 'screen': 'glass', 'corner': 'amber', 'sill': 'black'})
    arches(c, s, k, WHEELS, [(.336, .334)] * 2, .222)
    # --- behind the face: grille with its slats, and lamps of ribbed glass
    c.sink(s, 'face', (0, 0, .068), 'hole', 'black'); c.sink(s, 'slot', (0, 0, .05), 'hole', 'black')
    xs = np.linspace(0, .352, 9)
    for y in np.linspace(.616, .748, 7): slat(c, (0, 0, 0), [(x, y, float(nose(x, y)) + .012) for x in xs], .026, .0085, 'black', -8)
    sweep(c, rrect(.022, .012, .004), [(x, .606, float(nose(x, .606)) + .008) for x in xs], 'trim', ends=False); sweep(c, rrect(.022, .012, .004), [(x, .758, float(nose(x, .758)) + .008) for x in xs], 'trim', ends=False)
    x0, x1, y0, y1 = .366, .654, .608, .756; frame = rounded(box(x0, y0, x1, y1), .016)
    c.plate(rounded(box(x0 - .013, .600, .662, .764), .004).difference(frame), 'black', lambda x, y, t: (x, y, float(nose(x, y)) + .001 - t), .012)
    bowl = lambda x, y, lift=0: (x, y, nose(x, y) + .046 - lift - .026 * ((x - .51) / .15) ** 2 - .012 * ((y - .682) / .075) ** 2 - .0022 * np.abs(np.sin((x - x0) / .0125 * math.pi)))
    patch(c, 'bowl', bowl, np.linspace(x0, x1, 93), np.linspace(y0, y1, 9), flip=True); # Lit through the ribs: bright lines, and the bulb in their middle
    for i in range(23):
        x = x0 + .0125 * (i + .5); tall = .062 * math.sqrt(max(0, 1 - ((x - .51) / .118) ** 2))
        if tall > .01: patch(c, 'projector', lambda u, w: bowl(u, w, .0015), np.linspace(x - .0011, x + .0011, 2), np.linspace(.682 - tall, .682 + tall, 5), flip=True)
    oval(c, 'projector', lambda x, y: bowl(x, y, .002), (.51, .684), .017, .015, 13, 4, True)
    patch(c, 'cover', lambda x, y: (x, y, nose(x, y) + .003), np.linspace(x0, x1, 7), np.linspace(y0, y1, 4), flip=True)
    roundel(c, (0, .682, float(nose(0, .682)) + .004), (0, .08, -1), .030)
    # --- tail lamps: ribbed, amber outside, red, and white for reversing
    c.sink(s, 'tail', (0, 0, -.012), 'black', 'black')
    lens = lambda name, a, b, y2, y3: flutes(c, name, lambda x, y: tail(x, y) - .004, a, b, y2, y3, .0118, -.0032, True, 9)
    lens('amber', .622, .757, .611, .769); lens('red', .468, .617, .692, .769); lens('redbar', .468, .617, .611, .688); lens('red', .345, .463, .692, .769); lens('clear', .345, .463, .611, .688)
    # --- slim chrome bumpers with a rubber strip and black ends
    blade = [(-.016, -.043), (.004, -.043), (.011, -.037), (.015, -.017), (.015, .017), (.011, .037), (.004, .043), (-.016, .043)]; cap = [(a * 1.15 + .001, b * 1.10) for a, b in blade]; strip = rrect(.010, .018, .004, 3, (.017, 0))
    for sign, end in ((1, 0), (-1, L)):
        z = lambda q: end + sign * q; order = 1 if sign > 0 else -1; yb = .478
        for prof, name, line in ((blade, 'trim', [(0, .018), (.30, .022), (.50, .032), (.612, .044)]), (strip, 'rubber', [(0, .018), (.30, .022), (.50, .032), (.612, .044)]),
                                 (cap, 'black', None)):
            pts = [(x, yb, z(q)) for x, q in line] if line else [(x, yb, z(q)) for x, q in bent([(.606, .043), (.69, .056), (.785, .078), (.806, .20), (.822, .392 if sign > 0 else .545)], .055, 7)]
            if sign < 0: prof = [(a, b) for a, b in prof]
            path = pts if sign > 0 else [(x, y, q) for x, y, q in pts]
            sweep(c, prof if sign > 0 else [(-a, b) for a, b in prof], path, name)
    # --- a rubber strip along the doors
    along = lambda a, b, y, lift=0: [tuple(k.on(SIDE, q, y, lift)[0]) for q in np.linspace(a, b, max(3, int((b - a) / .12)))]
    rail = [(-.004, -.021), (.007, -.021), (.013, -.014), (.013, .014), (.007, .021), (-.004, .021)]
    for a, b in ((1.108, 1.258), (1.270, 2.250), (2.262, 2.900)): sweep(c, rail, along(a, b, .478), 'black')
    # --- gutter along the roof, wipers, handles, mirrors
    pillar = [tuple(k.on(FRONT, .713 - .113 * t, .900 + .436 * t, .005)[0]) for t in np.linspace(0, .95, 8)]
    c.tube(smooth3(pillar + k.follow(SIDE, LineString(bent([(2.10, 1.366), (2.40, 1.370), (2.90, 1.357), (3.005, 1.318), (3.140, .930)], .07)), .005, .07), 3), .0055, 'satin', sides=6)
    c.sink(s, 'vent', (-.012, 0, 0), 'hole', 'black'); c.sink(s, 'cowl', (0, -.012, 0), 'hole', 'black')
    for t in np.linspace(.1, .9, 6): y = 1.000 + .165 * t; q = 3.152 - .050 * t; c.tube([tuple(k.on(SIDE, q + d, y, -.001)[0]) for d in (.001, .025, .049)], .0035, 'black', sides=6, flat=1.6)
    for x in np.arange(.015, .69, .028): a, b = 1.276 + .026 * max(0, (x - .4) / .29), 1.303 + .025 * max(0, (x - .4) / .29); c.tube([tuple(k.on(TOP, a, x, -.002)[0]), tuple(k.on(TOP, b, x, -.002)[0])], .0035, 'black', sides=6)
    for a, b in (((.05, 1.345), (.59, 1.400)), ((.0, 1.312), (.05, 1.345))): c.tube([tuple(k.on(TOP, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, .010)[0]) for t in np.linspace(0, 1, 7)], .0055, 'black', sides=6)
    c.box((.013, .012, .014), k.on(TOP, 1.372, .32, .016)[0], 'black', .003)
    for z in (2.125, 2.965):
        p, n = k.on(SIDE, z, .842); m = Matrix.Rotation(-math.asin(n[1]), 3, 'Z')
        c.box((.012, .044, .150), p + n * .001, 'black', .005, m); c.box((.014, .022, .122), p + n * .008 + [0, .005, 0], 'gloss', .005, m)
        c.lathe([(0, .004), (.007, .004), (.008, 0), (.008, -.004)], 'satin', tuple(p + n * .006 + [0, -.002, .092]), tuple(n), 14, out=True)
    x, y, z = .885, .985, 1.690; turn = Matrix.Rotation(math.radians(6), 3, 'Y')
    c.box((.165, .104, .058), (x, y, z), 'black', .016, turn, 3); c.plate(rounded(box(-.072, -.043, .072, .043), .010), 'mirror', lambda a, b, t: tuple(np.array([x, y, z]) + np.array(turn @ Vector((a, b, .0305 + t)))), 0)
    c.box((.10, .030, .036), (.790, .945, 1.672), 'black', .010)
    # --- lamps on the wings, a lock, one pipe on the left
    p, n = k.on(SIDE, 1.165, .690); c.box((.010, .024, .052), p, 'amber', .004)
    p = np.array([0, .838, float(tail(0, .838))]); c.lathe([(0, .004), (.011, .004), (.013, 0), (.013, -.01)], 'satin', tuple(p), (0, 0, 1), 18, out=True)
    pipe(c, (.43, .236, L - .045), .034, material='steel:left', depth=.16, dark='hole:left')
    for y in (.334, .348, .362): slat(c, (0, 0, .012), [(x, y, float(nose(x, y))) for x in np.linspace(0, .425, 6)], .016, .004, 'black')
    return s, c

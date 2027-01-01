import { Euler, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, Vector4, type Material, type Texture } from 'three';
import { clamp, damp, smoothstep } from '../core/math';
import { styleHex, type CustomStyle } from '../data/styling';
import type { ArchetypeId } from '../data/archetypes';
import type { Weather } from '../data/weather';
import { ORDER, shared } from '../render/shared';
import { Builder, type Finish } from '../render/Builder';
import type { Drive } from '../sim/Drive';
import type { Dashboard } from '../ui/Dashboard';
import type { Lines } from '../vehicles/bodyGeometry';
import { mirrorPlace } from '../vehicles/bodyParts';
import { cabinOf, type CabinDesign } from './cabins';
import { buildBench, buildDriver, buildSeat } from './seats';
import { cabinMaterial, cabinUniforms, LAMPS_INSIDE, STUFF } from './cabinMaterial';
import { Cluster, MapScreen, screenMesh, type MapView } from './screens';
import { rounded, sheet, tube, type P3 } from './sheet';
import { addWindowLight, windowSpots, type Glasshouse } from './windowLight';
import { Windscreen, type WiperPlan } from './Windscreen';

const CLUSTER_SECONDS = 1 / 30;
const MAP_SECONDS = 0.2;
const LAMP = new Vector4();
/** Seconds a wiper takes there and back, and how long it then rests. */
const WIPERS = { slow: [1.5, 1.6], snow: [1.5, 1], rain: [1.25, 0.35], fast: [0.95, 0.05] } as const;

function wiperSpeed(mode: string, precip: Weather['precip']) {
  if (mode === 'LOW') return WIPERS.slow;
  if (mode === 'HIGH') return WIPERS.fast;
  if (mode === 'AUTO' && precip !== 'none') return WIPERS[precip];
  return null;
}

/** The inside of a car, built to fit into its own body: what the driver sees, and what others see through the windows. */
export class Cockpit {
  readonly group = new Group();
  /** Where the driver's eyes are. */
  readonly eye = new Vector3();
  readonly windscreen: Windscreen;
  /** Only seen by the driver: raindrops and live mirrors. And only by the others: the driver, and what is behind them. */
  private readonly own = new Group();
  private readonly others = new Group();
  private readonly person = new Group();
  private readonly trim: CabinDesign;
  private readonly uniforms = cabinUniforms();
  private readonly cluster: Cluster;
  private readonly map: MapScreen;
  private readonly wheel = new Group();
  private readonly paddles: Mesh[] = [];
  /** The handbrake lever, on its hinge. */
  private lever: Mesh | null = null;
  /** Colour of the light strips; without one it follows the road. */
  private readonly ambient: number | null;
  private readonly wipers: Mesh[] = [];
  private readonly plan: WiperPlan;
  private readonly sideMirrors: Mesh[] = [];
  private sinceCluster = 1;
  private sinceMap = 1;
  private wipeTime = 0;
  private wiping = false;
  private wiperAngle = 0;

  constructor(private readonly lines: Lines, archetype: ArchetypeId, carName: string, mirrors?: { rear: Texture; left: Texture; right: Texture }, chosen?: Pick<CustomStyle, 'seats' | 'ambient'>) {
    this.map = new MapScreen(carName);
    const { body } = lines;
    const { shape } = body;
    const seats = chosen ? styleHex('seats', chosen.seats) : null;
    const own = cabinOf(archetype);
    const design = this.trim = seats === null ? own : { ...own, leather: seats, insert: seats };
    this.ambient = chosen ? styleHex('ambient', chosen.ambient) : null;
    this.cluster = new Cluster(false, design.cluster);
    const [cowl, brow, crown] = shape.cabin;
    const truck = body.z1 - body.z0 < body.length - 1;
    const material = cabinMaterial(this.uniforms);

    const seatZ = truck ? lines.z(brow) + 0.42 : lines.z(brow) + (own.seat ?? 0.12);
    const belt = lines.belt((cowl + brow) / 2);
    const roof = lines.top(Math.min(brow + 0.08, crown)) - 0.045;
    const driverX = -body.width * (truck ? 0.24 : 0.195);
    this.eye.set(driverX, Math.min(belt + (truck ? 0.5 : 0.31), roof - 0.145), seatZ);
    const deck = { y: Math.min(lines.belt(cowl) - (shape.design ? 0.035 : -0.005), this.eye.y - 0.2), z: seatZ - (truck ? 0.78 : 0.74), front: lines.z(cowl) + 0.03 };
    const half = this.wall(cowl + 0.03) - 0.02;

    const house: Glasshouse = {
      foot: lines.z(cowl), brow: lines.z(brow), pillar: lines.z(shape.doors[1] ?? crown), crown: lines.z(Math.min(crown, 1)), back: lines.z(Math.min(shape.cabin[3], 1)),
      floor: body.clearance + (truck ? 0.75 : 0.1), belt, roof: roof + 0.04, sill: lines.half(brow) - 0.03, top: lines.roofHalf(brow), deck: { y: deck.y, z: deck.z - 0.05 }
    };
    const { uHouse, uHouse2, uDeck, uWells, uWellSide, uScreens } = this.uniforms;
    uHouse.value.set(house.foot, house.back, belt, house.roof);
    uDeck.value.set(house.deck.y, house.deck.z, house.crown);
    uWells.value.set(body.axles[0].z, body.axles[1].z, lines.arch + 0.012, body.wheelRadius);
    uWellSide.value = truck ? 9 : lines.half(lines.t(body.axles[0].z)) - body.wheelWidth - 0.16;
    uHouse2.value.set(house.brow, house.sill, house.top, house.pillar);

    const b = new Builder();
    this.buildDash(b, deck, half, driverX);
    this.buildConsole(b, deck, truck, material);
    this.buildDoors(b, deck, seatZ);
    const roofing = new Builder(), ceiling = new Builder();
    this.buildRoof(roofing);
    // Seen from outside only the headlining shows; the pillars belong to the body
    ceiling.use({ color: design.lining, rough: 0.95, grain: STUFF.suede });
    const back = Math.min(crown, 0.97);
    sheet(ceiling, 10, 11, (i, j) => {
      const u = (j / 10) * 2 - 1, t = brow + 0.012 + ((back - brow - 0.02) * i) / 9;
      return [u * (lines.roofHalf(t) - 0.06), lines.top(t) - 0.028 - 0.03 * u * u, lines.z(t) + 0.03 * u * u];
    });
    this.own.add(new Mesh(roofing.build(), material));
    this.others.add(new Mesh(ceiling.build(), material));
    const cabin = new Mesh(b.build(), material);
    this.group.add(cabin);

    // Instruments
    const cluster = screenMesh(this.cluster.texture, 0.36, 0.146);
    cluster.position.set(driverX, deck.y + 0.012, deck.z - 0.034);
    cluster.rotation.x = -0.22;
    const { w: mapWidth } = design.screen;
    const map = screenMesh(this.map.texture, mapWidth, mapWidth * 0.625);
    const { x: mapX, y: mapY, z: mapZ, tilt, turn } = this.mapPlace(deck);
    map.position.set(mapX + Math.sin(turn) * 0.0105, mapY + 0.0013, mapZ + 0.0105);
    map.rotation.set(tilt, turn, 0, 'YXZ');
    this.group.add(cluster, map);
    uScreens.value[0].set(driverX, 0.012);
    uScreens.value[1].set(mapX, mapY - deck.y);

    this.buildWheel(material, deck, driverX, truck);
    this.buildMirrors(material, brow, mirrors, truck);
    this.buildSeats(material, deck, driverX, truck);

    const width = lines.roofHalf((cowl + brow) / 2);
    const length = Math.min(0.62, Math.hypot(lines.top(brow) - lines.top(cowl), lines.z(brow) - lines.z(cowl)) * 0.86);
    // At rest they lie along the foot of the glass and end just short of its edge
    const first = length - width + 0.07;
    this.plan = { pivots: [first, Math.min(width * 0.86, first + length * 0.96)], length, swing: 1.75 };
    this.windscreen = new Windscreen(lines, this.plan);
    this.own.add(this.windscreen.mesh);
    this.buildWipers();
    this.group.add(this.own, this.others);
    this.look(false, false);
    this.group.updateMatrixWorld(true);
    const spots = windowSpots(house);
    this.group.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      if (!part.material.transparent) part.renderOrder = ORDER.cabin;
      if (part.material !== material) return;
      addWindowLight(part.geometry, part.matrixWorld, house, spots);
      part.onBeforeRender = this.place;
    });
  }

  /** Tells the material where the car stands, and which street lamps shine in, just before it is drawn. */
  private readonly place = () => {
    const { uToCar, uLampsIn } = this.uniforms;
    uToCar.value.copy(this.group.matrixWorld).invert();
    const lamps = uLampsIn.value;
    for (const lamp of lamps) lamp.w = 0;
    const { x, y, z } = this.eye;
    for (let i = 0; i < shared.uLampCount.value; i++) {
      const { w } = LAMP.copy(shared.uLamps.value[i]);
      LAMP.setW(1).applyMatrix4(uToCar.value);
      const dx = LAMP.x - x, dy = LAMP.y - y, dz = LAMP.z - z, far2 = dx * dx + dy * dy + dz * dz;
      // As they light the road, and only those that stand high enough over the car
      LAMP.w = ((w * smoothstep(0.1, 0.6, dy / Math.sqrt(far2)) * smoothstep(4900, 1600, far2) * 110) / (far2 + 18) / Math.PI) * 1.6;
      let k = lamps.length;
      while (k > 0 && lamps[k - 1].w < LAMP.w) k--;
      if (k === lamps.length) continue;
      for (let j = LAMPS_INSIDE - 1; j > k; j--) lamps[j].copy(lamps[j - 1]);
      lamps[k].copy(LAMP);
    }
  };

  /** How far from the middle the inside of the body is, at the height of the window sills. */
  private wall(t: number) {
    const { lines } = this;
    const { design } = lines.body.shape;
    return design ? lines.half(t) * (1 - design.shoulder) - 0.035 : lines.half(t);
  }

  /** Where the middle screen is. */
  private mapPlace(deck: { y: number; z: number }) {
    const { form, w, x = 0.03, up = 0.03, turn = -0.16 } = this.trim.screen;
    const high = w * 0.625;
    if (form === 'float') return { x, y: deck.y + 0.03 + up - 0.03 + (high - 0.17) / 2, z: deck.z + 0.01, tilt: -0.12, turn };
    // Set into the middle of the dash, below the vents
    return { x: 0, y: deck.y - 0.115 - high / 2, z: deck.z + 0.014, tilt: -0.2, turn: 0 };
  }

  /** @param inside seen by the driver @param driven whether someone sits at the wheel */
  look(inside: boolean, driven: boolean) {
    this.own.visible = inside;
    this.uniforms.uInside.value = inside ? 1 : 0;
    this.others.visible = !inside;
    this.person.visible = driven;
  }

  private buildSeats(material: MeshStandardMaterial, deck: { y: number; z: number }, driverX: number, truck: boolean) {
    const { lines, trim, eye } = this;
    const { body } = lines;
    const { shape } = body;
    const [, , crown, back] = shape.cabin;
    const floor = body.clearance + (truck ? 0.75 : 0.1);
    const hip = Math.max(floor + 0.2, eye.y - 0.62), z = eye.z + 0.13, tall = eye.y - 0.02;
    const passenger = new Builder(), rest = new Builder(), man = new Builder();
    buildSeat(passenger, -driverX, z, hip, tall, trim);
    buildSeat(rest, driverX, z, hip, tall, trim);
    const end = lines.z(Math.min(back, 0.99));
    const second = z + 0.8;
    const four = !truck && shape.windows.length > 1 && lines.z(crown) > second - 0.42 && !shape.midEngine;
    const wallAt = four ? second + 0.3 : z + 0.42;
    const sill = (at: number) => lines.belt(lines.t(at));
    if (four) buildBench(rest, second, hip + 0.02, Math.min(tall - 0.05, lines.top(lines.t(second + 0.25)) - 0.16), lines.half(lines.t(second)) - 0.17, trim);
    // Behind the seats: a shelf at the height of the window sills, or the engine
    const cloth: Finish = { color: trim.dash, rough: 0.95, grain: STUFF.suede };
    if (!shape.bed && !truck) {
      rest.use(cloth);
      const low = shape.midEngine ? -0.1 : -0.03;
      sheet(rest, 9, 9, (i, j) => {
        const at = wallAt + ((Math.max(end, wallAt + 0.1) - wallAt) * i) / 8;
        const u = (j / 8) * 2 - 1;
        return [u * (lines.half(lines.t(at)) - 0.06), Math.min(sill(at) + low, lines.top(lines.t(at)) - 0.05), at];
      });
      sheet(rest, 2, 5, (i, j) => [((j / 4) * 2 - 1) * (lines.half(lines.t(wallAt)) - 0.06), i ? sill(wallAt) + low : floor, wallAt]);
      if (shape.midEngine && end - wallAt > 0.5) this.buildEngine(rest, wallAt + 0.14, end - 0.12, sill(wallAt) + low);
    } else {
      rest.use(cloth);
      sheet(rest, 2, 5, (i, j) => [((j / 4) * 2 - 1) * (lines.half(lines.t(end)) - 0.08), i ? sill(end) : floor, end - 0.06]);
    }
    if (trim.cage) {
      rest.use({ color: 0xb9bec2, rough: 0.35, metal: 0.6 });
      const at = wallAt - 0.05, x = lines.half(lines.t(at)) - 0.14, top = lines.top(lines.t(at)) - 0.09, w = lines.roofHalf(lines.t(at)) - 0.07;
      const hoop: P3[] = [[-x, floor, at], [-x, sill(at), at], [-w, top - 0.04, at], [-w + 0.07, top, at], [w - 0.07, top, at], [w, top - 0.04, at], [x, sill(at), at], [x, floor, at]];
      for (let i = 1; i < hoop.length; i++) rest.bar(hoop[i - 1], hoop[i], 0.02, 10);
      rest.bar([-x, floor + 0.2, at], [w - 0.05, top, at], 0.018, 10).bar([-x, sill(at) - 0.1, at], [x, sill(at) - 0.1, at], 0.018, 10);
      for (const side of [1, -1]) rest.bar([side * (w - 0.04), top, at], [side * (w * 0.8), sill(at), Math.min(at + 0.7, end)], 0.018, 10);
    }
    const r = trim.wheel.r ?? 0.182;
    buildDriver(man, eye, hip, { x: driverX, y: deck.y - 0.05, z: deck.z + (truck ? 0.2 : 0.185), r });
    this.person.add(new Mesh(man.build(), material));
    this.others.add(new Mesh(rest.build(), material), this.person);
    this.group.add(new Mesh(passenger.build(), material));
  }

  /** What lies under the rear window of a car with its engine in the middle. */
  private buildEngine(b: Builder, from: number, to: number, y: number) {
    const long = Math.min(0.62, to - from), z = from + long / 2;
    b.use({ color: 0x15171a, rough: 0.45, metal: 0.4, grain: STUFF.soft }).at(0, y + 0.01, z, () => b.box(0.62, 0.05, long, 0.02));
    for (const side of [1, -1]) {
      b.use({ color: this.trim.stitch, rough: 0.5, metal: 0.2 }).at(side * 0.2, y + 0.055, z, () => b.box(0.17, 0.07, long * 0.86, 0.025), 0, 0, side * 0.3);
      b.use({ color: 0xaab1b6, rough: 0.3, metal: 1 });
      for (let k = 0; k < 5; k++) b.bar([side * 0.05, y + 0.12, z - long * 0.34 + k * long * 0.17], [side * 0.17, y + 0.075, z - long * 0.34 + k * long * 0.17], 0.02, 10);
    }
    b.use({ color: 0x1b1e21, rough: 0.24, grain: STUFF.carbon }).at(0, y + 0.13, z, () => b.box(0.13, 0.055, long * 0.88, 0.024));
  }

  private get inlay(): Finish {
    const { accent, accentColor } = this.trim;
    switch (accent) {
      case 'metal': return { color: accentColor ?? 0x9aa2a8, rough: 0.32, metal: 0.9, grain: STUFF.brushed };
      case 'wood': return { color: 0x202225, rough: 0.2, grain: STUFF.wood };
      case 'carbon': return { color: 0x202225, rough: 0.2, grain: STUFF.carbon };
      case 'colour': return { color: accentColor ?? 0xffffff, rough: 0.3 };
      case 'gloss': return { color: accentColor ?? 0x08090b, rough: 0.1 };
    }
  }

  private buildDash(b: Builder, deck: { y: number; z: number; front: number }, half: number, driverX: number) {
    const { screen, vents, pods = 0, dash } = this.trim;
    const { y, z, front } = deck;
    const xs = 41;
    const station = (j: number) => ((j / (xs - 1)) * 2 - 1) * half;
    /** The dash bends towards the doors, and rises over the instruments. */
    const surface = (outline: [number, number][], finish: Finish) => {
      b.use(finish);
      sheet(b, outline.length, xs, (i, j) => {
        const x = station(j);
        const [pz, py] = outline[i];
        const u = x / half;
        const near = Math.exp(-(((x - driverX) / 0.225) ** 6));
        const over = clamp((pz - (z - 0.25)) / 0.12, 0, 1) * clamp((py - (y - 0.045)) / 0.04, 0, 1);
        return [x, py + near * over * 0.082 - 0.02 * u ** 4, pz + 0.05 * u ** 4 * clamp((pz - front) / 0.2, 0, 1)];
      });
    };
    surface(rounded([[front - 0.14, y - 0.035], [front + 0.02, y - 0.002, 0.04], [z - 0.07, y + 0.004, 0.03], [z - 0.052, y - 0.035]]), { color: dash, rough: 0.82, grain: STUFF.leather });
    // Under the lip: a recess with the vents, a band of trim, then the padded lower half
    surface(rounded([[z - 0.052, y - 0.034], [z - 0.06, y - 0.05, 0.01], [z - 0.05, y - 0.1]]), { color: 0x0d0e10, rough: 0.55, grain: STUFF.soft });
    surface(rounded([[z - 0.05, y - 0.1], [z - 0.012, y - 0.108, 0.012], [z - 0.008, y - 0.15, 0.012], [z - 0.03, y - 0.158]]),
      this.inlay);
    b.use({ color: 0xffffff, rough: 0.5, glow: -1.6 });
    sheet(b, 2, xs, (i, j) => { const x = station(j) * 0.99; return [x, y - 0.1605 - i * 0.004 - 0.02 * (x / half) ** 4, z - 0.028 + 0.05 * (x / half) ** 4]; });
    surface(rounded([[z - 0.03, y - 0.162], [z + 0.006, y - 0.19, 0.03], [z - 0.02, y - 0.33, 0.06], [z - 0.16, y - 0.42, 0.03], [z - 0.3, y - 0.75]]), { color: this.trim.leather, rough: 0.72, grain: STUFF.leather });
    // Stitches along the padded edge
    b.use({ color: this.trim.stitch, rough: 0.8 });
    for (let x = -half + 0.05; x < half - 0.05; x += 0.0125) {
      if (Math.abs(x - driverX) < 0.26) continue;
      b.at(x, y + 0.0025 - 0.02 * (x / half) ** 4, z - 0.087, () => b.box(0.0075, 0.0016, 0.0022));
    }
    // Air vents
    const lay = (x: number, draw: () => void) => b.at(x, y - 0.071, z - 0.045 + 0.05 * (x / half) ** 4, draw, 0, -0.18 * (x / half));
    const slots = (x: number, w: number) => lay(x, () => {
      b.use({ color: 0x08090a, rough: 0.5 }).box(w, 0.05, 0.02, 0.006);
      b.use({ color: 0x3b4045, rough: 0.35, metal: 0.8 });
      for (let k = 0; k < 4; k++) b.at(0, -0.0165 + k * 0.011, 0.0115, () => b.box(w - 0.012, 0.0035, 0.01, 0.001), 0.35);
      b.at(w * 0.18, 0, 0.018, () => b.box(0.012, 0.012, 0.012, 0.003));
      b.use({ color: 0xa4abb0, rough: 0.25, metal: 1 });
      b.at(0, 0.0265, 0.011, () => b.box(w + 0.004, 0.0025, 0.004)).at(0, -0.0265, 0.011, () => b.box(w + 0.004, 0.0025, 0.004));
    });
    /** A turbine with blades, or six-sided ones. */
    const turbine = (x: number, sides: number) => lay(x, () => {
      const r = sides > 6 ? 0.041 : 0.045;
      b.use({ color: 0xa4abb0, rough: 0.22, metal: 1 }).at(0, 0, 0.004, () => b.lathe([[r, -0.01], [r, 0.016], [r * 0.9, 0.018], [r * 0.86, 0]], sides, sides < 7), Math.PI / 2, 0, 0);
      b.use({ color: 0x060708, rough: 0.6 }).at(0, 0, 0.004, () => b.lathe([[r * 0.87, 0.002], [0, 0.003]], sides, true), Math.PI / 2);
      b.use({ color: 0x3b4045, rough: 0.35, metal: 0.8 });
      if (sides > 6) for (let k = 0; k < 4; k++) b.at(0, 0, 0.012, () => b.box(r * 1.66, 0.005, 0.008, 0.001), 0, 0, (k * Math.PI) / 4);
      else for (const dy of [-0.018, 0, 0.018]) b.at(0, dy, 0.012, () => b.box(r * 1.4, 0.004, 0.008, 0.001));
      b.use({ color: 0xa4abb0, rough: 0.22, metal: 1 }).at(0, 0, 0.012, () => b.lathe([[0.01, 0], [0.01, 0.008], [0, 0.01]], 16), Math.PI / 2);
    });
    if (vents === 'band') {
      // One thin gap from door to door
      b.use({ color: 0x060708, rough: 0.6 });
      sheet(b, 2, xs, (i, j) => { const x = station(j) * 0.97; return [x, y - 0.058 - i * 0.026 - 0.02 * (x / half) ** 4, z - 0.048 + 0.05 * (x / half) ** 4]; });
      b.use({ color: 0xa4abb0, rough: 0.22, metal: 1 });
      sheet(b, 2, xs, (i, j) => { const x = station(j) * 0.97; return [x, y - 0.0685 - i * 0.003 - 0.02 * (x / half) ** 4, z - 0.044 + 0.05 * (x / half) ** 4]; });
    } else {
      const wide = [-half + 0.13, half - 0.14];
      if (vents === 'slots') {
        slots(wide[0], 0.15);
        slots(wide[1], 0.16);
        if (screen.form === 'set') slots(-0.075, 0.13), slots(0.075, 0.13);
        else slots(half * 0.42, 0.17);
      } else {
        const sides = vents === 'hex' ? 6 : 28;
        for (const x of [...wide, ...(screen.form === 'set' ? [-0.055, 0.055] : [half * 0.36, half * 0.52])]) turbine(x, sides);
      }
    }
    // Round gauges that look over the edge of the dash
    for (let k = 0; k < pods; k++) {
      b.at((k - (pods - 1) / 2) * 0.078, y + 0.034, z - 0.085, () => {
        b.use({ color: 0x101113, rough: 0.6, grain: STUFF.soft }).lathe([[0, -0.05], [0.03, -0.045], [0.036, -0.02], [0.037, 0.012], [0.032, 0.012], [0.031, 0.002]], 24);
        b.use({ color: 0x050607, rough: 0.2 }).lathe([[0.031, 0.002], [0, 0.0022]], 24, true);
        b.use({ color: 0xffffff, glow: -1.2 });
        for (let i = 0; i < 9; i++) { const a = -2.2 + i * 0.55; b.at(Math.sin(a) * 0.025, 0.0032, -Math.cos(a) * 0.025, () => b.box(0.0018, 0.0006, 0.006), 0, -a); }
        const a = -1.3 + k * 0.5;
        b.use({ color: 0xff5030, glow: 1.1 }).at(Math.sin(a) * 0.01, 0.0044, -Math.cos(a) * 0.01, () => b.box(0.0018, 0.0006, 0.026), 0, -a);
      }, Math.PI / 2 - 0.2);
    }

    // Hood lining and the frame around the instruments
    b.use({ color: 0x0a0b0c, rough: 0.75, grain: STUFF.soft });
    b.at(driverX, y + 0.012, z - 0.046, () => b.box(0.385, 0.17, 0.016, 0.006), -0.22);
    for (const side of [1, -1]) b.at(driverX + side * 0.2, y + 0.005, z - 0.075, () => b.box(0.012, 0.16, 0.1, 0.004));
    // The screen in the middle
    const { w: sw } = screen, sh = sw * 0.625;
    const { x: sx, y: screenY, z: sz, tilt, turn } = this.mapPlace(deck);
    b.at(sx, screenY, sz, () => {
      b.use({ color: 0x07080a, rough: 0.12 }).box(sw + 0.018, sh + 0.018, 0.016, 0.007);
      if (screen.form === 'float') b.use({ color: 0x8b9399, rough: 0.3, metal: 1 }).at(0, 0, -0.004, () => b.box(sw + 0.0225, sh + 0.0225, 0.012, 0.005));
      else {
        // Set in a panel that runs down to the console
        b.use(this.inlay).at(0, -0.03, -0.012, () => b.box(Math.max(0.29, sw + 0.05), sh + 0.15, 0.02, 0.012));
      }
    }, tilt, turn);
    // Buttons and dials under it
    const under = screen.form === 'set' ? screenY - sh / 2 - 0.045 : y - 0.129;
    b.at(screen.form === 'set' ? 0 : 0.03, under, screen.form === 'set' ? z + 0.02 + sh * 0.1 : z - 0.002, () => {
      for (const x of [-0.105, 0.105]) {
        b.use({ color: 0xa8b0b6, rough: 0.28, metal: 1 }).at(x, 0, 0, () => b.lathe([[0.021, 0], [0.021, 0.014], [0.018, 0.018], [0, 0.018]], 24), Math.PI / 2);
        b.use({ color: 0xffffff, glow: -1.4 }).at(x, 0.013, 0.0185, () => b.box(0.0025, 0.009, 0.001));
      }
      for (let k = 0; k < 5; k++) b.use({ color: 0x17191c, rough: 0.4 }).at(-0.056 + k * 0.028, 0, 0.003, () => b.box(0.0245, 0.022, 0.012, 0.002));
      b.use({ color: 0xffffff, glow: -0.7 });
      for (let k = 0; k < 5; k++) b.at(-0.056 + k * 0.028, 0.001, 0.0095, () => b.box(0.009, 0.0022, 0.001));
    });
  }

  private buildConsole(b: Builder, deck: { y: number; z: number }, truck: boolean, material: Material) {
    const { y, z } = deck;
    const floor = this.lines.body.clearance + (truck ? 0.75 : 0.1);
    b.use({ color: 0x0b0c0d, rough: 0.97, grain: STUFF.suede }).at(0, floor, z + 0.4, () => b.box(this.lines.body.width - 0.2, 0.03, 2.2));
    if (truck) return;
    // It begins below the screen, where that is part of the dash
    const { form, w } = this.trim.screen;
    const start = form === 'set' ? 0.19 + w * 0.625 : 0.2;
    const top = (u: number) => y - start - (0.275 - Math.min(start, 0.27)) * Math.min(1, u * 3.2);
    b.use({ color: 0x141517, rough: 0.8, grain: STUFF.leather });
    const section = rounded([[-0.125, floor], [-0.12, 0, 0.03], [0.12, 0, 0.03], [0.125, floor]], 5);
    sheet(b, 14, section.length, (i, j) => {
      const u = i / 13;
      const [x, sy] = section[j];
      return [x, sy === floor ? floor : top(u) + sy, z - 0.03 + u * 0.95];
    });
    b.use({ color: 0x0d0e10, rough: 0.14, grain: 0 }).at(0, top(0.4) + 0.003, z + 0.36, () => b.box(0.17, 0.006, 0.36, 0.002));
    b.use({ color: 0x9da5ab, rough: 0.3, metal: 1 });
    b.at(0, top(0.4) + 0.0035, z + 0.36, () => b.box(0.178, 0.003, 0.368, 0.001));
    // Gear lever
    const { lever, handbrake, seats } = this.trim;
    if (lever === 'selector') b.at(0, top(0.4) + 0.005, z + 0.27, () => {
      b.use({ color: 0x17181a, rough: 0.4, grain: STUFF.leather }).lathe([[0.03, 0], [0.026, 0.02], [0.02, 0.04], [0.026, 0.055], [0.03, 0.07], [0.02, 0.085], [0, 0.088]], 20);
      b.use({ color: 0xa6aeb4, rough: 0.2, metal: 1 }).lathe([[0.031, 0.05], [0.032, 0.053], [0.031, 0.056]], 20);
    }, 0.2);
    else if (lever === 'pistol') b.at(0, top(0.4) + 0.005, z + 0.27, () => {
      b.use({ color: 0x101113, rough: 0.5 }).lathe([[0.045, 0], [0.038, 0.012], [0.016, 0.03]], 20);
      b.use({ color: 0x17181a, rough: 0.5, grain: STUFF.leather }).at(0, 0.075, 0, () => b.box(0.036, 0.1, 0.046, 0.016), -0.22);
      b.use({ color: 0xa6aeb4, rough: 0.2, metal: 1 }).at(0, 0.127, -0.012, () => b.box(0.03, 0.01, 0.05, 0.004), 0.25);
    }, 0.1);
    else if (lever === 'none') {
      // Only buttons
      for (let k = 0; k < 4; k++) b.use({ color: k === 1 ? 0xb01414 : 0xa6aeb4, rough: 0.3, metal: 0.8 }).at(0, top(0.4) + 0.008, z + 0.21 + k * 0.045, () => b.lathe([[0.016, 0], [0.016, 0.004], [0, 0.005]], 18));
    }
    if (handbrake) this.buildHandbrake(b, top(0.6), z, material);
    if (lever === 'stick') b.at(0, top(0.4) + 0.005, z + 0.26, () => {
      b.use({ color: 0x101113, rough: 0.9, grain: STUFF.leather }).lathe([[0.055, 0], [0.046, 0.02], [0.02, 0.05], [0.012, 0.06]], 20);
      b.use({ color: 0xa6aeb4, rough: 0.2, metal: 1 }).lathe([[0.009, 0.05], [0.009, 0.1]], 12);
      b.use({ color: 0x17181a, rough: 0.5, grain: STUFF.leather }).at(0, 0.122, 0, () => b.lathe([[0.006, -0.03], [0.021, -0.02], [0.027, 0.002], [0.023, 0.02], [0, 0.027]], 20));
    }, 0.12);
    for (const dz of [0.43, 0.5]) b.use({ color: 0x9da5ab, rough: 0.3, metal: 1 }).at(dz < 0.45 ? -0.04 : 0.04, top(0.4) + 0.006, z + dz - 0.02, () => b.lathe([[0.037, 0], [0.037, 0.004], [0.033, 0.004], [0.032, -0.03], [0, -0.03]], 24));
    if (seats !== 'bucket') b.use({ color: this.trim.leather, rough: 0.7, grain: STUFF.leather }).at(0, top(1) + 0.035, z + 0.73, () => b.box(0.19, 0.07, 0.34, 0.028));
  }

  private buildHandbrake(b: Builder, y: number, z: number, material: Material) {
    // The slot it comes out of, and its gaiter
    b.use({ color: 0x0b0c0d, rough: 0.95, grain: STUFF.leather }).at(0.075, y + 0.004, z + 0.6, () => b.box(0.042, 0.014, 0.1, 0.005));
    const p = new Builder();
    p.use({ color: 0x9da5ab, rough: 0.3, metal: 1 }).bar([0, 0, 0], [0, 0.026, -0.075], 0.008, 10);
    p.use({ color: 0x141517, rough: 0.6, grain: STUFF.leather }).bar([0, 0.022, -0.065], [0, 0.071, -0.2], 0.0145, 14);
    p.use({ color: 0xa6aeb4, rough: 0.22, metal: 1 }).bar([0, 0.071, -0.2], [0, 0.0745, -0.21], 0.0075, 12);
    this.lever = new Mesh(p.build(), material);
    this.lever.position.set(0.075, y, z + 0.62);
    this.group.add(this.lever);
  }

  private buildDoors(b: Builder, deck: { y: number; z: number; front: number }, seatZ: number) {
    const { lines } = this;
    const from = deck.front - 0.02, to = Math.min(Math.max(seatZ + 0.75, lines.z(lines.body.shape.cabin[3]) - 0.35), lines.body.z1 - 0.3);
    for (const side of [1, -1]) {
      const profile = (finish: Finish, points: [number, number][]) => {
        b.use(finish);
        sheet(b, 22, points.length, (i, j) => {
          const z = from + ((to - from) * i) / 21, t = lines.t(z);
          const [inset, up] = points[j];
          const rest = clamp((z - deck.z - 0.1) / 0.14, 0, 1);
          const bulge = inset > 0.1 ? 0.05 * (1 - rest) : 0;
          return [side * (this.wall(t) - inset + bulge), lines.belt(t) + up, z];
        });
      };
      profile({ color: this.trim.dash, rough: 0.82, grain: STUFF.leather }, rounded([[0.02, 0.012], [0.05, 0.018, 0.012], [0.085, 0.004, 0.02], [0.09, -0.07]]));
      profile(this.inlay,
        rounded([[0.09, -0.07], [0.094, -0.074, 0.004], [0.094, -0.118, 0.004], [0.088, -0.122]]));
      profile({ color: 0xffffff, glow: -1.2 }, [[0.0885, -0.122], [0.0885, -0.1255]]);
      profile({ color: this.trim.leather, rough: 0.72, grain: STUFF.leather }, rounded([[0.088, -0.126], [0.09, -0.2, 0.02], [0.17, -0.215, 0.02], [0.17, -0.275, 0.02], [0.08, -0.31, 0.03], [0.075, -0.62]]));
      // Handle and window switches
      const z = deck.z + 0.34, t = lines.t(z), x = this.wall(t);
      b.use({ color: 0xa8b0b6, rough: 0.25, metal: 1 }).at(side * (x - 0.1), lines.belt(t) - 0.155, z - 0.1, () => b.box(0.014, 0.02, 0.1, 0.006));
      b.use({ color: 0x0a0b0c, rough: 0.3 });
      for (const k of [0, 1]) b.at(side * (x - 0.135), lines.belt(t) - 0.21, z + 0.02 + k * 0.045, () => b.box(0.026, 0.008, 0.034, 0.003));
    }
  }

  private buildRoof(b: Builder) {
    const { lines } = this;
    const { shape } = lines.body;
    const [cowl, brow, crown] = shape.cabin;
    const end = Math.min(crown, 0.97);
    const cloth: Finish = { color: this.trim.lining, rough: 0.95, grain: STUFF.suede };
    // Pillars beside the windscreen that run on along the edge of the roof
    for (const side of [1, -1]) {
      const path: P3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = cowl - 0.006 + ((brow - cowl + 0.012) * i) / 10;
        const x = lines.roofHalf(t) + 0.005, u = x / (lines.body.width / 2);
        path.push([side * x, lines.rail(t) * 0.45 + lines.top(t) * 0.55 - 0.02, lines.z(t) + 0.15 * u * u * 0.62 + 0.012]);
      }
      for (let i = 1; i <= 8; i++) {
        const t = brow + 0.006 + ((end - brow) * i) / 8;
        path.push([side * (lines.roofHalf(t) - 0.0), lines.rail(t) * 0.6 + lines.top(t) * 0.4 - 0.035, lines.z(t) + 0.02]);
      }
      b.use(cloth);
      tube(b, path, 0.029, 0.031, 14);
      // The pillar behind the front door
      const t = shape.doors[1];
      if (t !== undefined && t > brow + 0.03) {
        const c = Math.min(t, end);
        tube(b, [0, 0.35, 0.7, 1].map((u): P3 => [side * (lines.half(c) - 0.05 - (lines.half(c) - lines.roofHalf(c) - 0.03) * u), lines.belt(c) - 0.05 + (lines.rail(c) - lines.belt(c) + 0.03) * u, lines.z(c) + 0.03]), 0.03, 0.055, 12);
      }
    }
    b.use(cloth);
    sheet(b, 10, 15, (i, j) => {
      const u = (j / 14) * 2 - 1, t = brow - 0.012 + ((end - brow + 0.012) * i) / 9;
      return [u * lines.roofHalf(t), lines.top(t) - 0.035 - 0.05 * u * u - (i === 0 ? 0.03 : 0), lines.z(t) + (i === 0 ? 0.0 : 0.02) + 0.05 * u * u];
    });
    // Sun visors
    for (const side of [1, -1]) {
      const t = brow + 0.022;
      b.use(cloth).at(side * lines.roofHalf(t) * 0.52, lines.top(t) - 0.066, lines.z(t) + 0.06, () => b.box(lines.roofHalf(t) * 0.72, 0.014, 0.12, 0.006), -0.05);
    }
  }

  private buildWheel(material: MeshStandardMaterial, deck: { y: number; z: number }, driverX: number, truck: boolean) {
    const { form, spokes, r = truck ? 0.225 : 0.182, color = 0x141517, metal: spokeColor } = this.trim.wheel;
    const { accent, stitch } = this.trim;
    const b = new Builder();
    // The rim: round, flat at the bottom, nearly square, or without a top
    const corner = form === 'yoke' ? 3.4 : form === 'square' ? 4.5 : 2;
    const low = form === 'flat' ? 0.8 : form === 'yoke' ? 0.72 : form === 'square' ? 0.66 : 1;
    const high = form === 'yoke' ? 0.62 : form === 'square' ? 0.6 : 1;
    const rimPoint = (a: number): [number, number] => {
      const s = Math.sin(a), c = Math.cos(a);
      const k = r / (Math.abs(s) ** corner + Math.abs(c) ** corner) ** (1 / corner);
      const x = s * k, y = c * k;
      return [x, form === 'flat' ? Math.max(y, -r * low) : y * (y < 0 ? low : high)];
    };
    const open = form === 'yoke' || form === 'square' ? 0.62 : 0;
    const steps = 72, sides = 14, thin = truck ? 0.78 : 1;
    b.use({ color, rough: 0.72, grain: STUFF.leather });
    sheet(b, steps + 1, sides + 1, (i, j) => {
      const a = open + ((Math.PI * 2 - open * 2) * i) / steps, c = (j / sides) * Math.PI * 2;
      const [x, y] = rimPoint(a);
      const l = Math.hypot(x, y);
      // Fatter where the hands go
      const grip = (1 + 0.12 * Math.exp(-(((Math.abs(((a / Math.PI) * 180) - 180) - 95) / 16) ** 2))) * thin;
      const thick = 0.0155 * grip * (open && (i === 0 || i === steps) ? 0.05 : 1);
      return [x + (x / l) * Math.cos(c) * thick, y + (y / l) * Math.cos(c) * thick, Math.sin(c) * thick * 1.12];
    });
    if (accent === 'carbon' && !open) b.use({ color: stitch, rough: 0.7 }).at(0, r, 0, () => b.box(0.014, 0.034, 0.0365, 0.004));
    // Spokes and the cushion in the middle
    const metal: Finish = spokeColor !== undefined ? { color: spokeColor, rough: 0.25, metal: 0.9 }
      : accent === 'carbon' ? { color: 0x1c1e21, rough: 0.35, metal: 0.4 } : { color: 0x9ba3a9, rough: 0.3, metal: 1, grain: STUFF.brushed };
    for (const side of [1, -1]) {
      b.use({ color: 0x17181a, rough: 0.6, grain: STUFF.soft }).at(side * r * 0.62, 0.006, -0.012, () => b.box(r * 0.72, form === 'square' ? 0.085 : 0.05, 0.022, 0.01), 0, side * 0.12);
      b.use(metal).at(side * r * 0.62, -0.024, -0.004, () => b.box(r * 0.7, 0.009, 0.018, 0.003), 0, side * 0.12);
      // Buttons
      b.use({ color: 0x0b0c0e, rough: 0.3 }).at(side * r * 0.56, 0.008, 0.001, () => b.box(0.05, 0.028, 0.008, 0.004), 0, side * 0.12);
      b.use({ color: 0xffffff, glow: -0.8 });
      for (const k of [-1, 0, 1]) b.at(side * r * 0.56 + k * 0.014, 0.008, 0.0062, () => b.box(0.005, 0.0022, 0.001));
      if (form === 'square') for (const k of [0, 1, 2]) b.use({ color: [0xc01818, 0x1c8f3a, 0xe0a81a][k], rough: 0.3 }).at(side * (0.05 + k * 0.022), 0.052, 0.004, () => b.lathe([[0.007, 0], [0.007, 0.006], [0, 0.007]], 14), Math.PI / 2);
    }
    if (spokes === 3) b.use(metal).at(0, -r * 0.55 * low, -0.012, () => b.box(0.034, r * 0.62 * low, 0.016, 0.005));
    if (spokes === 4) for (const side of [1, -1]) b.use(metal).at(side * 0.052, -r * 0.55, -0.012, () => b.box(0.026, r * 0.72, 0.016, 0.005), 0, 0, side * 0.24);
    b.use({ color: 0x18191b, rough: 0.66, grain: STUFF.leather }).at(0, -0.004, -0.004, () => b.lathe([[0.062, -0.03], [0.062, 0.004], [0.055, 0.016], [0.03, 0.022], [0, 0.0235]], 32), Math.PI / 2, 0, 0, form === 'round' ? 1 : 1.15, 1, 1);
    b.use({ color: 0xc3cacf, rough: 0.2, metal: 1 }).at(0, 0, 0.0195, () => b.lathe([[0.016, 0], [0.016, 0.0025], [0.0125, 0.0025]], 24), Math.PI / 2);
    b.bar([-0.007, -0.005, 0.0215], [0, 0.0075, 0.0215], 0.0012, 6).bar([0, 0.0075, 0.0215], [0.007, -0.005, 0.0215], 0.0012, 6);
    const rim = new Mesh(b.build(), material);
    this.wheel.add(rim);
    for (const side of [-1, 1]) {
      const p = new Builder();
      p.use({ color: 0x24272b, rough: 0.22, metal: 0.3 });
      p.at(side * 0.036, 0.014, 0, () => p.box(0.062, 0.078, 0.005, 0.002), 0, 0, side * -0.12);
      const paddle = new Mesh(p.build(), material);
      paddle.position.set(side * 0.07, 0.004, -0.036);
      this.wheel.add(paddle);
      this.paddles.push(paddle);
    }
    const mount = new Group();
    mount.position.set(driverX, deck.y - 0.05, deck.z + (truck ? 0.2 : 0.185));
    mount.rotation.x = truck ? -0.62 : -0.36;
    mount.add(this.wheel);
    // The column, and the stalks behind the wheel
    const c = new Builder();
    c.use({ color: 0x121315, rough: 0.7, grain: STUFF.soft }).at(0, -0.012, -0.05, () => c.lathe([[0.045, 0], [0.05, 0.05], [0.06, 0.22]], 20), -Math.PI / 2);
    for (const side of [1, -1]) c.use({ color: 0x15171a, rough: 0.5 }).bar([side * 0.04, 0.004, -0.075], [side * 0.165, 0.028, -0.06], 0.0068, 10);
    mount.add(new Mesh(c.build(), material));
    this.group.add(mount);
  }

  private buildMirrors(material: MeshStandardMaterial, brow: number, mirrors: undefined | { rear: Texture; left: Texture; right: Texture }, truck: boolean) {
    const { lines } = this;
    const { body } = lines;
    if (!truck) {
      const y = lines.top(brow) - 0.125, z = lines.z(brow) - 0.02;
      const b = new Builder();
      b.use({ color: 0x101113, rough: 0.4 }).box(0.262, 0.072, 0.026, 0.012);
      b.use({ color: 0x141517, rough: 0.6 }).bar([0, 0.02, -0.012], [0, 0.1, -0.055], 0.009, 10);
      const housing = new Mesh(b.build(), material);
      const glass = mirrors ? screenMesh(mirrors.rear, 0.246, 0.058, true) : null;
      glass?.position.setZ(0.0136);
      const group = new Group();
      group.position.set(-0.05, y, z);
      group.rotation.set(0.06, -0.34, 0, 'YXZ');
      group.add(housing);
      if (glass) group.add(glass);
      this.group.add(group);
    }
    // Live pictures over the glass of the door mirrors
    if (!mirrors) return;
    const place0 = body.shape.design ? mirrorPlace(lines) : null;
    const t = place0?.t ?? body.shape.windows[0][0] + (truck ? 0.012 : 0.018);
    const s = place0?.size ?? (truck ? 1.7 : 1);
    const exact = body.shape.design?.mirror?.glass;
    for (const side of [-1, 1]) {
      const glass = screenMesh(side < 0 ? mirrors.left : mirrors.right, exact?.[3] ?? 0.165 * s, exact?.[4] ?? 0.095 * s, true);
      const at = new Matrix4().makeRotationFromEuler(new Euler(0, -side * 0.16, 0));
      const place = new Vector3(0, 0.004, 0.0535).applyMatrix4(at);
      glass.position.set(side * (lines.half(t) + 0.115 * s) + place.x, (place0?.y ?? lines.belt(t) + (truck ? 0.2 : 0.075)) + 0.01 + place.y, lines.z(t) + place.z);
      if (exact) glass.position.set(side * exact[0], exact[1], body.z0 + exact[2]);
      glass.rotation.y = -side * (exact ? 0.1 : 0.16);
      this.own.add(glass);
      this.sideMirrors.push(glass);
    }
  }

  private buildWipers() {
    const { lines, plan } = this;
    const [cowl, brow] = lines.body.shape.cabin;
    const lean = Math.atan2(lines.z(brow) - lines.z(cowl), lines.top(brow) - lines.top(cowl));
    const glass = new Group();
    glass.position.set(0, lines.top(cowl + 0.004) + 0.012, lines.z(cowl + 0.004) - 0.004);
    glass.rotation.x = lean;
    const material = new MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.6 });
    for (const x of plan.pivots) {
      const b = new Builder();
      b.use({ color: 0xffffff });
      b.bar([0, 0, -0.018], [-plan.length * 0.52, 0.012, -0.02], 0.006, 8);
      b.at(-plan.length * 0.54, 0.0, -0.01, () => b.box(plan.length * 0.92, 0.009, 0.012, 0.003));
      const wiper = new Mesh(b.build(), material);
      wiper.position.set(x, -0.02, 0);
      glass.add(wiper);
      this.wipers.push(wiper);
    }
    this.group.add(glass);
  }

  /** Seen from outside. @param toSun direction to the sun in the car's own space */
  glance(toSun: Vector3, steer: number) {
    this.uniforms.uSunIn.value.copy(toSun);
    this.wheel.rotation.z = clamp(-steer * 1.5, -1.7, 1.7);
  }

  /** @param toSun direction to the sun in the car's own space */
  update(dt: number, drive: Drive, dash: Dashboard, toSun: Vector3, map: () => MapView) {
    const { player, weather, zone } = drive;
    this.uniforms.uSunIn.value.copy(toSun);
    const { speedKmh } = player;
    const follow = clamp(drive.route.getCurvature(player.view.s) * Math.min(speedKmh, 180) * 2.2, -0.14, 0.14);
    this.wheel.rotation.z = clamp(-player.view.steer * 1.5 - follow, -1.7, 1.7);
    const pulling = player.paddleAnimTimer > 0 ? player.paddleAnimDir : 0;
    this.paddles.forEach((paddle, i) => { paddle.rotation.y = pulling === (i ? 1 : -1) ? (i ? -0.24 : 0.24) : 0; });
    if (this.lever) this.lever.rotation.x = player.handbrake * 0.42;
    this.uniforms.uAccent.value.setHex(this.ambient ?? (zone.inTunnel ? 0xff7a2a : zone.zone === 'city' ? 0x9a4dff : 0x2a9dff));

    this.sweep(dt, wiperSpeed(drive.wiperMode, weather.precip));
    this.windscreen.rush.value = clamp(speedKmh / 130, 0, 1.6);

    const { blindSpot, signal } = drive;
    [blindSpot.left, blindSpot.right].forEach((there, i) => {
      const flash = signal === (i ? 1 : -1) ? 0.6 + 0.4 * Math.sin(player.elapsedSeconds * 26) : 1;
      if (!this.sideMirrors[i]) return;
      const { uWarn } = (this.sideMirrors[i].material as unknown as { uniforms: { uWarn: { value: number } } }).uniforms;
      uWarn.value = (there ? flash : 0) * (i ? 1 : -1);
    });

    this.sinceCluster += dt;
    if (this.sinceCluster >= CLUSTER_SECONDS || dt === 0) {
      this.sinceCluster = 0;
      this.cluster.draw(dash);
    }
    this.sinceMap += dt;
    if (this.sinceMap >= MAP_SECONDS || dt === 0) {
      this.sinceMap = 0;
      this.map.draw(dash, map(), weather.isNight || weather.headlightStrength > 0.68 || zone.inTunnel);
    }
  }

  private sweep(dt: number, speed: readonly [number, number] | null) {
    const { wipe } = this.windscreen;
    if (speed) {
      const [sweep, rest] = speed;
      if (!this.wiping) this.wipeTime = 0;
      this.wiping = true;
      this.wipeTime += dt;
      const cycle = sweep + rest, now = this.wipeTime % cycle;
      const u = Math.min(1, now / sweep);
      this.wiperAngle = (u < 0.5 ? u * 2 : 2 - u * 2) * this.plan.swing;
      wipe.value.set(now, sweep, cycle, this.wipeTime > sweep ? 1 : 0);
    } else {
      this.wiping = false;
      this.wiperAngle *= 1 - damp(5, dt);
      wipe.value.w = 0;
    }
    for (const wiper of this.wipers) wiper.rotation.z = -this.wiperAngle - 0.03;
  }

  setWeather(weather: Weather) {
    this.windscreen.setWeather(weather.precip);
  }

  /** Frees the cabin, and hands over its materials. */
  dispose(): Material[] {
    const materials = new Set<Material>();
    this.group.removeFromParent();
    this.group.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      child.geometry.dispose();
      materials.add(child.material);
    });
    this.cluster.texture.dispose();
    this.map.texture.dispose();
    return [...materials];
  }
}

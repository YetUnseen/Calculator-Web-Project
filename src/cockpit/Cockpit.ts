import { Euler, Group, Matrix4, Mesh, Vector3, Vector4, type Material, type Texture } from 'three';
import { clamp, smoothstep } from '../core/math';
import { styleHex, type CustomStyle } from '../data/styling';
import type { ArchetypeId } from '../data/archetypes';
import type { Weather } from '../data/weather';
import { isLite } from '../render/lite';
import { ORDER, shared } from '../render/shared';
import type { Drive } from '../sim/Drive';
import type { TransmissionMode } from '../sim/types';
import type { Dashboard } from '../ui/Dashboard';
import type { Lines } from '../vehicles/bodyGeometry';
import { mirrorPlace } from '../vehicles/bodyParts';
import { Arms } from './Arms';
import { BONE, CabinBuilder, showSections } from './CabinBuilder';
import { cabinMaterial, cabinUniforms, LAMPS_INSIDE, STUFF } from './cabinMaterial';
import { cabinOf, type CabinDesign } from './cabins';
import { buildDash } from './dash';
import { glassOf } from './glass';
import { buildHandbrake, buildSelector, buildStick, STICK_PIVOT } from './levers';
import { buildRear } from './rear';
import { Room } from './Room';
import { Cluster, MapScreen, screenMesh, type MapView } from './screens';
import { buildHands } from './hands';
import { buildDriver, buildSeat } from './seats';
import { buildCeiling, buildDoors, buildFloor, buildRoof, buildSides } from './shell';
import { roundRect, slab } from './sheet';
import { buildWheel, PADDLE, Rim } from './wheel';
import { addWindowLight } from './windowLight';
import { Windscreen, type WiperPlan } from './Windscreen';

const CLUSTER_SECONDS = 1 / 30;
const MAP_SECONDS = 0.2;
const LAMP = new Vector4();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const turn = new Matrix4();
/** Parts that are not wanted are as small as a point, far below the car. */
const THERE = new Matrix4(), GONE = new Matrix4().makeScale(0, 0, 0).setPosition(0, -1, 0);
/** Seconds a wiper takes there and back, and how long it then rests. */
const WIPERS = { slow: [1.5, 1.6], snow: [1.5, 1], rain: [1.25, 0.35], fast: [0.95, 0.05] } as const;

function wiperSpeed(mode: string, precip: Weather['precip']) {
  if (mode === 'LOW') return WIPERS.slow;
  if (mode === 'HIGH') return WIPERS.fast;
  if (mode === 'AUTO' && precip !== 'none') return WIPERS[precip];
  return null;
}

/**
 * The inside of a car, built to fit into its own body: what the driver sees, and what others see through the windows.
 * All of it is one mesh, in which wheel, hands, levers and wipers hang on bones; only screens and mirrors are drawn apart.
 */
export class Cockpit {
  readonly group = new Group();
  /** Where the driver's eyes are. */
  readonly eye: Vector3;
  readonly windscreen: Windscreen;
  /** Only seen by the driver: raindrops and live pictures in the door mirrors. */
  private readonly own = new Group();
  private readonly room: Room;
  private readonly uniforms = cabinUniforms();
  private readonly cabin: Mesh;
  private readonly cluster: Cluster;
  private readonly map: MapScreen;
  /** Where the steering wheel, the gear lever, the handbrake and the wipers are fixed. */
  private readonly mount: Matrix4;
  private readonly stick = new Vector3();
  private gearbox: TransmissionMode | null = null;
  private readonly hasPaddles: boolean;
  private readonly brake = new Vector3();
  private readonly wiperFeet: Matrix4[] = [];
  private readonly arms: Arms;
  /** Colour of the light strips; without one it follows the road. */
  private readonly ambient: number | null;
  private readonly plan: WiperPlan;
  private readonly sideMirrors: Mesh[] = [];
  private sinceCluster = 1;
  private sinceMap = 1;
  private wiperAngle = 0;
  /** How far the clutch is down. */
  private clutch = 0;

  constructor(private readonly lines: Lines, archetype: ArchetypeId, mirrors?: { rear: Texture; left: Texture; right: Texture }, chosen?: Pick<CustomStyle, 'seats' | 'ambient'>) {
    this.map = new MapScreen();
    const seats = chosen ? styleHex('seats', chosen.seats) : null, own = cabinOf(archetype);
    const design: CabinDesign = seats === null ? own : { ...own, leather: seats, insert: seats };
    this.ambient = chosen ? styleHex('ambient', chosen.ambient) : null;
    this.cluster = new Cluster(false, design.cluster);
    const room = this.room = new Room(lines, design, glassOf(archetype, lines)), { truck, house, wheel, driverX } = room;
    this.eye = room.eye;
    const rim = new Rim(design, truck);

    const [, footY, footZ] = room.glass(0, 0), [, topY, topZ] = room.glass(0, 1), [width] = room.glass(1, 0.4);
    const length = Math.min(0.9, Math.hypot(topY - footY, topZ - footZ) * 0.88), swing = 1.72;
    // The driver's blade swings up to the left edge of the glass, and at rest the other one ends just short of the right one
    const first = 0.03 + length * Math.sin(swing - Math.PI / 2) - room.glass(1, 0.86)[0], end = width - 0.07;
    const second = Math.max(first + 0.4, end - length * 0.85);
    this.plan = { pivots: [first, second], lengths: [length, end - second], swing };

    const b = new CabinBuilder(!isLite());
    const places = buildDash(b, room, design);
    buildDoors(b, room, design);
    buildFloor(b, room, design);
    buildWheel(b, rim, design, wheel, truck);
    const knob = buildStick(b, design, places.lever, truck);
    b.on(BONE.automatic, () => buildSelector(b, design, places.lever, truck));
    this.hasPaddles = own.lever !== 'stick';
    if (design.handbrake) buildHandbrake(b, places.handbrake, truck);
    buildSeat(b, -driverX, room.seatZ, room.hip, this.eye.y - 0.02, design);
    this.buildMirror(b);
    this.buildWipers(b);
    b.into('own', () => {
      buildRoof(b, room, design);
      buildSides(b, room, design);
    });
    b.into('others', () => {
      buildCeiling(b, room, design);
      buildSeat(b, driverX, room.seatZ, room.hip, this.eye.y - 0.02, design);
      buildRear(b, room, design);
    });
    let hands = false;
    b.into('hands', () => { hands = buildHands(b); });
    b.into('person', () => buildDriver(b, this.eye, room.hip, hands ? null : { ...wheel, r: rim.r }));

    this.mount = new Matrix4().makeRotationX(wheel.tilt).setPosition(wheel.x, wheel.y, wheel.z);
    this.stick.set(places.lever.x, places.lever.y - STICK_PIVOT, places.lever.z);
    this.brake.set(places.handbrake.x, places.handbrake.y, places.handbrake.z);
    this.arms = new Arms(rim, this.eye, knob);
    this.uniforms.uBones.value[BONE.lever].setPosition(this.stick);
    this.steer(0);
    this.uniforms.uBones.value[BONE.handbrake].setPosition(this.brake);

    const geometry = b.build();
    addWindowLight(geometry, b.hangsOn, this.uniforms.uBones.value, house);
    this.cabin = new Mesh(geometry, cabinMaterial(this.uniforms));
    this.cabin.renderOrder = ORDER.cabin;
    this.cabin.onBeforeRender = this.place;

    const { uHouse, uHouse2, uDeck, uWells, uWellSide, uScreens } = this.uniforms, { body } = lines;
    uHouse.value.set(house.foot, house.back, house.belt, house.roof);
    uHouse2.value.set(house.brow, house.sill, house.top, house.pillar);
    uDeck.value.set(house.deck.y, house.deck.z, house.crown);
    uWells.value.set(body.axles[0].z, body.axles[1].z, lines.arch + 0.012, body.wheelRadius);
    uWellSide.value = truck ? 9 : lines.half(lines.t(body.axles[0].z)) - body.wheelWidth - 0.16;

    // Instruments, and the screen in the middle
    const { cluster, map } = places;
    for (const [texture, { x, y, z, w, h, tilt, turn: to }] of [[this.cluster.texture, cluster], [this.map.texture, map]] as const) {
      const screen = screenMesh(texture, w, h);
      screen.rotation.set(tilt, to, 0, 'YXZ');
      screen.position.set(0, 0, 0.0004).applyEuler(screen.rotation).add(new Vector3(x, y, z));
      screen.renderOrder = ORDER.cabin;
      this.group.add(screen);
    }
    uScreens.value[0].set(cluster.x, cluster.y - house.deck.y);
    uScreens.value[1].set(map.x, map.y - house.deck.y);
    if (mirrors) this.hangMirrors(mirrors);
    this.windscreen = new Windscreen(room.glass, this.plan);
    this.own.add(this.windscreen.mesh);
    this.group.add(this.cabin, this.own);
    this.setGearbox('AUTO');
    this.look(false, false);
  }

  /** A stick and a third pedal are only there for a driver who shifts with them, and paddles for one who wants those. */
  setGearbox(mode: TransmissionMode) {
    if (mode === this.gearbox) return;
    this.gearbox = mode;
    const bones = this.uniforms.uBones.value, manual = mode === 'MANUAL';
    for (const bone of [BONE.manual, BONE.clutch]) bones[bone].copy(manual ? THERE : GONE);
    bones[BONE.automatic].copy(manual ? GONE : THERE);
    bones[BONE.lever].copy(manual ? THERE.clone().setPosition(this.stick) : GONE);
    this.arms.setStick(manual);
    this.steer(0);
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

  /** @param inside seen by the driver @param driven whether someone sits at the wheel */
  look(inside: boolean, driven: boolean) {
    this.own.visible = inside;
    this.uniforms.uInside.value = inside ? 1 : 0;
    const { geometry } = this.cabin;
    if (inside) showSections(geometry, geometry.groups, 'own', 'both');
    else showSections(geometry, geometry.groups, driven ? 'hands' : 'both', driven ? 'person' : 'others');
  }

  /** Turns the steering wheel, and everything that holds on to it. */
  private steer(angle: number, pulled = 0) {
    const bones = this.uniforms.uBones.value, wheel = bones[BONE.wheel];
    wheel.copy(this.mount).multiply(turn.makeRotationZ(angle));
    const paddles = this.gearbox === 'SEMI' || (this.gearbox !== 'MANUAL' && this.hasPaddles);
    for (const side of [-1, 1]) {
      const paddle = bones[side < 0 ? BONE.leftPaddle : BONE.rightPaddle];
      if (!paddles && this.gearbox) paddle.copy(GONE);
      else paddle.makeRotationAxis(Y, pulled === side ? side * -0.13 : 0).setPosition(side * PADDLE.x, PADDLE.y, PADDLE.z + (pulled === side ? 0.008 : 0)).premultiply(wheel);
    }
    this.arms.pose(bones, angle);
  }

  /** Where the inside mirror hangs. */
  private get mirrorAt() {
    const { glass, eye } = this.room, [, top, edge] = glass(0.1, 1), y = top - 0.112;
    // As far ahead as the glass allows, for cars in which one sits close to it
    let v = 1;
    while (v > 0.4 && glass(0.1, v)[1] > y + 0.035) v -= 0.02;
    return { x: -0.07, y, z: Math.max(glass(0.1, v)[2] + 0.05, Math.min(edge - 0.075, eye.z - 0.48)), tilt: 0.06, turn: -0.42 };
  }

  private buildMirror(b: CabinBuilder) {
    if (this.room.truck) return;
    const { x, y, z, tilt, turn: to } = this.mirrorAt, [gx, gy, gz] = this.room.glass(x / this.room.glass(1, 1)[0], 0.93);
    b.use({ color: 0x0e0f11, rough: 0.5, grain: STUFF.soft });
    b.at(x, y, z, () => slab(b, roundRect(0.258, 0.07, 0.022), 0.03, 0.005), tilt, to);
    b.bar([x, y + 0.012, z - 0.02], [gx, gy - 0.004, gz + 0.004], 0.0085, 12);
    b.at(gx, gy - 0.006, gz + 0.006, () => slab(b, roundRect(0.034, 0.05, 0.012), 0.014, 0.004), -1.1);
  }

  /** Live pictures over the glass of the mirrors. */
  private hangMirrors({ rear, left, right }: { rear: Texture; left: Texture; right: Texture }) {
    const { lines, room } = this, { body } = lines, { truck } = room;
    if (!truck) {
      const { x, y, z, tilt, turn: to } = this.mirrorAt, glass = screenMesh(rear, 0.246, 0.058, true);
      glass.rotation.set(tilt, to, 0, 'YXZ');
      glass.position.set(0, 0, 0.0005).applyEuler(glass.rotation).add(new Vector3(x, y, z));
      glass.renderOrder = ORDER.cabin;
      this.group.add(glass);
    }
    const own = body.shape.design ? mirrorPlace(lines) : null;
    const t = own?.t ?? body.shape.windows[0][0] + (truck ? 0.012 : 0.018), s = own?.size ?? (truck ? 1.7 : 1);
    const exact = body.shape.design?.mirror?.glass;
    for (const side of [-1, 1]) {
      const glass = screenMesh(side < 0 ? left : right, exact?.[3] ?? 0.165 * s, exact?.[4] ?? 0.095 * s, true);
      const at = new Vector3(0, 0.004, 0.0535).applyEuler(new Euler(0, -side * 0.16, 0));
      if (exact) glass.position.set(side * exact[0], exact[1], body.z0 + exact[2]);
      else glass.position.set(side * (lines.half(t) + 0.115 * s) + at.x, (own?.y ?? lines.belt(t) + (truck ? 0.2 : 0.075)) + 0.01 + at.y, lines.z(t) + at.z);
      glass.rotation.y = -side * (exact ? 0.1 : 0.16);
      this.own.add(glass);
      this.sideMirrors.push(glass);
    }
  }

  private buildWipers(b: CabinBuilder) {
    const { plan, room } = this, [edge] = room.glass(1, 0);
    plan.pivots.forEach((x, i) => {
      // Each turns in the plane through its foot, its tip at rest, and the glass above
      const foot = new Vector3(...room.glass(x / edge, 0.01)), length = plan.lengths[i], tip = new Vector3(...room.glass((x + length) / edge, 0.01)), high = new Vector3(...room.glass(x / edge, 0.8));
      const across = tip.subVectors(foot, tip).normalize(), up = high.sub(foot);
      up.addScaledVector(across, -up.dot(across)).normalize();
      this.wiperFeet.push(new Matrix4().makeBasis(across, up, new Vector3().crossVectors(across, up)).setPosition(foot));
      b.on(i ? BONE.rightWiper : BONE.leftWiper, () => {
        b.use({ color: 0x0b0c0d, rough: 0.55 }).bar([0, -0.012, 0.022], [-length * 0.52, 0.004, 0.026], 0.006, 8);
        b.at(-length * 0.54, 0, 0.016, () => b.box(length * 0.92, 0.009, 0.012, 0.003));
      });
    });
    this.wipe();
  }

  /** Puts the wipers where they are in their sweep. */
  private wipe() {
    this.wiperFeet.forEach((foot, i) => this.uniforms.uBones.value[i ? BONE.rightWiper : BONE.leftWiper].copy(foot).multiply(turn.makeRotationAxis(Z, -this.wiperAngle - 0.03)));
  }

  /** Seen from outside. @param toSun direction to the sun in the car's own space */
  glance(toSun: Vector3, steer: number) {
    this.uniforms.uSunIn.value.copy(toSun);
    this.steer(clamp(-steer * 1.5, -1.7, 1.7));
  }

  /** @param toSun direction to the sun in the car's own space */
  update(dt: number, drive: Drive, dash: Dashboard, toSun: Vector3, map: () => MapView) {
    const { player, weather, zone } = drive, bones = this.uniforms.uBones.value;
    this.uniforms.uSunIn.value.copy(toSun);
    const { speedKmh } = player;
    this.setGearbox(player.transmissionMode);
    if (player.transmissionMode === 'MANUAL') {
      this.clutch += clamp((drive.input.clutch ? 1 : 0) - this.clutch, -dt * 7, dt * 9);
      bones[BONE.clutch].makeTranslation(0, -0.05 * this.clutch, -0.075 * this.clutch);
    }
    this.arms.shift(dt, player.gear, true, bones[BONE.lever], this.stick);
    this.steer(clamp(-player.view.steer * 1.5, -1.7, 1.7), player.paddleAnimTimer > 0 ? Math.sign(player.paddleAnimDir) : 0);
    bones[BONE.handbrake].makeRotationAxis(X, player.handbrake * 0.42).setPosition(this.brake);
    this.uniforms.uAccent.value.setHex(this.ambient ?? (zone.inTunnel ? 0xff7a2a : zone.zone === 'city' ? 0x9a4dff : 0x2a9dff));

    this.sweep(dt, wiperSpeed(drive.wiperMode, weather.precip));
    this.windscreen.update(dt, clamp(speedKmh / 130, 0, 1.6), zone.inTunnel);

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

  /** Moves the blades on. Once they have set off they always go there and back. */
  private sweep(dt: number, speed: readonly [number, number] | null) {
    const { value } = this.windscreen.wipe;
    value.x += dt;
    value.z += dt;
    if (speed && value.x >= value.y + speed[1]) value.set(0, speed[0], value.x, value.y);
    const u = Math.min(1, value.x / value.y);
    this.wiperAngle = (u < 0.5 ? u * 2 : 2 - u * 2) * this.plan.swing;
    this.wipe();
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

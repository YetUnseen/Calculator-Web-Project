import { wide } from '../core/lanes';
import { Color, Matrix4, Quaternion, Euler, Vector3, type Scene } from 'three';
import { clamp, lerp, smoothstep } from '../core/math';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import { BUS_LINES, busAt, lineOf } from '../data/buses';
import { Glares, GroundPatches } from '../render/Glow';
import { ACROSS, LINK_ONE_WAY } from '../sim/d100';
import { FORK_AFTER_EXIT, splitAt } from '../sim/route';
import { PATROL_D, pickPaint, type HighwayTraffic } from '../sim/traffic';
import type { HazardInfo, Npc, RadarInfo, RoadBounds } from '../sim/types';
import { shared } from '../render/shared';
import { CHUNK_LENGTH } from '../world/RoadChunk';
import { OPPOSING_LANES, type Strand } from '../world/RoadNetwork';
import type { World } from '../world/World';
import type { Curtain } from '../people/People';
import type { PoliceStop } from '../sim/policeStop';
import { Fleet, type Lights } from './Fleet';
import { bodyOf, type Body } from './shapes';

const BEHIND = -140;
const AHEAD = 620;
/** Radius of a turn into a side street. */
const TURN = 11;
const ONCOMING_AHEAD = 950;
const ONCOMING_COUNT = 20;
/** Metres per second in each lane of the other direction, from the median outwards. */
const ONCOMING_SPEEDS = [35, 30.5, 25.5];
const PAINTS = [0xf4f6f7, 0xdfe3e6, 0x17191c, 0x2b3036, 0x8d969d, 0x5b646b, 0x9f1d1d, 0x1d3f86, 0x274b3c, 0x7a5a3a, 0xc8b48a];
const ONCOMING_TYPES: ArchetypeId[] = [
  'sedan', 'sedan', 'hatchback', 'hatchback', 'suv', 'suv', 'wagon', 'coupe', 'pickup', 'van', 'taxi', 'semi', 'bus', 'sport_suv', 'gt_v8'
];

/** A car that is only there to be seen. */
interface Extra {
  /** Seconds it still flashes its lights at the player; undefined if it has not made up its mind. */
  flash?: number;
  strand: Strand;
  type: ArchetypeId;
  s: number;
  d: number;
  v: number;
  yaw: number;
  /** 1 with us, -1 against us. */
  way: 1 | -1;
  paint: Color;
  seed: number;
  roll: number;
  /** Its lane. */
  lane: number;
  /** Metres driven since it began to turn off. */
  away: number;
  /** How fast it drives now, if that is less than it would like to. */
  pace?: number;
  /** Whether it came towards us and now follows round a turning. */
  follows?: boolean;
}

interface Shown {
  npc: Npc;
  type: ArchetypeId;
  roll: number;
  brake: number;
  seed: number;
  frame: number;
  paint: Color;
}

const ground = new Matrix4();
const body = new Matrix4();
const tilt = new Matrix4();
const patch = new Matrix4();
const point = new Vector3();
const place = { u: 0, d: 0 };
const turn = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const size = new Vector3();
const HUB = new Color(0xb9c0c6);
const lights: Lights = { brake: 0, on: 0, left: 0, right: 0, beacon: 0 };

/** Everything the lamps and the body of a car do to the road and the air around it. */
export class CarGlow {
  readonly shade = new GroundPatches(200, 'shade');
  readonly light = new GroundPatches(150, 'light');
  readonly glares = new Glares(900);

  constructor(scene: Scene) {
    scene.add(this.shade.mesh, this.light.mesh, this.glares.mesh);
  }

  begin() {
    this.shade.begin();
    this.light.begin();
    this.glares.begin();
  }

  end() {
    this.shade.end();
    this.light.end();
    this.glares.end();
  }

  /** @param dark 0 to 1: how much of the light comes from above */
  underneath(at: Matrix4, { width, length }: Body, dark: number) {
    patch.compose(point.set(0, 0.012, 0), turn.identity(), size.set(width * 0.66, 1, length * 0.55));
    this.shade.add(patch.premultiply(at), 0.004, 0.005, 0.007, dark);
  }

  beams(at: Matrix4, shape: Body, power: number) {
    const long = 15, wide = 6.4;
    patch.compose(point.set(0, 0.03, shape.z0 - long * 0.96), turn.identity(), size.set(wide, 1, long));
    this.light.add(patch.premultiply(at), power, power * 0.92, power * 0.78, 1);
  }

  /** Halos of the lamps that point at the camera. */
  lamps(at: Matrix4, shape: Body, state: Lights, eye: Vector3, night: number, beam: readonly [number, number, number] = [1, 0.94, 0.81]) {
    const e = at.elements;
    const dx = eye.x - e[12], dy = eye.y - e[13], dz = eye.z - e[14];
    const dist = Math.hypot(dx, dy, dz) || 1;
    // The body's z axis points backwards
    const behind = (dx * e[8] + dy * e[9] + dz * e[10]) / dist;
    const lampX = shape.width * 0.37;
    if (behind < -0.15 && state.on > 0.02) {
      const facing = Math.pow(-behind, 3);
      const k = state.on * facing * (0.35 + night * 1.9);
      const y = shape.shape.headAt * shape.height;
      for (const side of [-1, 1]) {
        point.set(side * lampX, y, shape.z0 - 0.04).applyMatrix4(at);
        this.glares.add(point, state.on > 2 ? 1.15 : 0.62, k * 1.3 * beam[0], k * 1.3 * beam[1], k * 1.3 * beam[2]);
      }
    }
    const rearZ = shape.length / 2 + 0.05;
    if (behind > 0.1) {
      const truck = shape.length > shape.z1 - shape.z0 + 1;
      const y = truck ? 0.9 : shape.shape.tailAt * shape.height;
      const k = behind * (state.brake * (0.55 + night * 0.7) + state.on * night * 0.2);
      if (k > 0.02) {
        for (const side of [-1, 1]) {
          point.set(side * lampX, y, rearZ).applyMatrix4(at);
          this.glares.add(point, 0.42 + state.brake * 0.1, k * 1.6, k * 0.05, k * 0.03);
        }
      }
    }
    for (const side of [-1, 1]) {
      const lit = side < 0 ? state.left : state.right;
      if (lit <= 0) continue;
      const rear = behind > 0;
      point.set(side * shape.width * 0.45, (rear ? shape.shape.tailAt : shape.shape.headAt) * shape.height * (shape.height > 2.6 ? 0.8 : 1), rear ? rearZ : shape.z0 - 0.04).applyMatrix4(at);
      const k = lit * Math.abs(behind) * (0.5 + night * 0.6);
      this.glares.add(point, 0.4, k * 1.3, k * 0.52, k * 0.04);
    }
  }

  /** The red and blue sweep of a police car. */
  beacon(at: Matrix4, shape: Body, time: number, night: number) {
    for (const side of [-1, 1]) {
      const c = (time * 1.55 + (side > 0 ? 0.5 : 0)) % 1;
      if (c > 0.42 || (c * 9) % 1 < 0.35) continue;
      const red = side < 0;
      point.set(side * 0.36, shape.height + 0.14, 0.1).applyMatrix4(at);
      this.glares.add(point, 1.1, red ? 2.6 : 0.12, red ? 0.1 : 0.4, red ? 0.06 : 3);
      const k = 0.05 + night * 0.3;
      patch.compose(point.set(side * 3.4, 0.05, 0), turn.identity(), size.set(5.5, 1, 6));
      this.light.add(patch.premultiply(at), red ? k : 0.01, 0.01, red ? 0.01 : k * 1.4, 0);
    }
  }
}

/** Draws the simulated traffic, and cars that are just for show: the other direction, and those going another way. */
export class TrafficView {
  /** Cars near the player, as they were last drawn, for effects that need to know. */
  readonly near: { matrix: Matrix4; body: Body; speed: number; ahead: number }[] = [];
  /** Cars whose headlights are on, nearest first. */
  readonly lit: { matrix: Matrix4; body: Body; ahead: number; on: number }[] = [];
  private litCount = 0;
  private readonly shown = new Map<number, Shown>();
  private readonly oncoming: Extra[] = [];
  private readonly ghosts: Extra[] = [];
  private readonly hazard = {} as HazardInfo;
  private readonly radar = {} as RadarInfo;
  private readonly bounds = {} as RoadBounds;
  private strand: Strand | null = null;
  private frame = 0;
  /** Where cars are not drawn, because they would be right in front of the camera. */
  curtain: Curtain | null = null;
  /** The player drives with high beams at night, which those who come towards them do not like. */
  dazzled = false;
  /** Where the police check cars, if they do. */
  stop: PoliceStop | null = null;
  private nearCount = 0;
  private readonly laneTail = [0, 0, 0];

  constructor(private readonly world: World, private readonly fleet: Fleet, private readonly glow: CarGlow, private readonly traffic: HighwayTraffic) {}

  reset() {
    this.shown.clear();
    this.oncoming.length = 0;
    this.ghosts.length = 0;
    this.strand = null;
  }

  /** The kinds of car that can turn up, so that they can be made before the drive starts. */
  static readonly types: ArchetypeId[] = [
    'sedan', 'hatchback', 'suv', 'wagon', 'coupe', 'pickup', 'van', 'taxi', 'semi', 'bus', ...BUS_LINES.map(({ id }) => id), 'police', 'ev_hyper', 'drift_coupe', 'sport_suv', 'gt_v8'
  ];

  /** @param headlights how strongly other drivers' lamps shine in this weather */
  update(dt: number, alpha: number, playerS: number, headlights: number, night: number, eye: Vector3) {
    const { current } = this.world.network;
    if (this.strand !== current) this.changeRoad(current);
    this.frame++;
    this.nearCount = this.litCount = 0;
    this.drawTraffic(dt, alpha, playerS, headlights, night, eye);
    this.driveGhosts(dt, playerS, headlights, night, eye);
    this.driveOncoming(dt, playerS, headlights, night, eye);
    this.drawHazard(playerS, headlights, night, eye);
    this.drawPatrol(playerS, headlights, night, eye);
    this.drawCheck(playerS, headlights, night, eye);
    this.near.length = this.nearCount;
    this.lit.length = this.litCount;
    this.near.sort((a, b) => Math.abs(a.ahead) - Math.abs(b.ahead));
    this.lit.sort((a, b) => Math.abs(a.ahead) - Math.abs(b.ahead));
  }

  /** Everybody on the road, for what opens when someone comes. */
  * everyone(): Generator<{ s: number; d: number }> {
    yield* this.traffic.vehicles;
    for (const car of this.oncoming) if (car.strand === this.strand) yield car;
    for (const car of this.ghosts) if (car.strand === this.strand) yield car;
  }

  /** The cars less than `reach` metres along the road from a place, with their speed along it: negative for those that come towards it. */
  * around(s: number, reach: number): Generator<{ key: object; type: ArchetypeId; s: number; d: number; v: number; accel: number }> {
    for (const npc of this.traffic.vehicles) if (Math.abs(npc.s - s) < reach) yield { key: npc, type: npc.typeKey, s: npc.s, d: npc.d, v: npc.v, accel: npc.accel };
    for (const extras of [this.oncoming, this.ghosts]) for (const car of extras) {
      if (car.strand === this.strand && Math.abs(car.s - s) < reach) yield { key: car, type: car.type, s: car.s, d: car.d, v: car.way * (car.pace ?? car.v), accel: 0 };
    }
  }

  /** The player took an exit: whoever stayed on the highway carries on there. */
  private changeRoad(current: Strand) {
    const before = this.strand, { traffic, ghosts } = this;
    this.strand = current;
    if (!before || current.parent !== before) return;
    for (const npc of traffic.leftBehind) {
      this.toGhost(npc, before);
      this.shown.delete(npc.id);
    }
    traffic.leftBehind.length = 0;
    // Whoever took the same exit before the player did is somebody to meet again
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const { strand, type, s, d, v, paint, seed, roll } = ghosts[i];
      if (strand !== current) continue;
      const npc = traffic.adopt(type, s, d, v, paint.getHex());
      if (npc) this.shown.set(npc.id, { npc, type, roll, brake: 0, seed, frame: 0, paint });
      ghosts.splice(i, 1);
    }
  }

  private toGhost(npc: Npc, strand: Strand, s = npc.s, d = npc.d, yaw = npc.yaw) {
    const entry = this.shown.get(npc.id);
    this.ghosts.push({
      strand, type: entry?.type ?? npc.typeKey, s, d, v: npc.v, yaw, way: 1, paint: entry?.paint ?? new Color(npc.paint),
      seed: entry?.seed ?? 0.4, roll: entry?.roll ?? 0, lane: 0, away: 0
    });
  }

  private drawTraffic(dt: number, alpha: number, playerS: number, headlights: number, night: number, eye: Vector3) {
    const { vehicles, simTime } = this.traffic;
    const strand = this.strand as Strand;
    const blinkOn = Math.floor(simTime * 2.7) % 2 === 0;
    for (const npc of vehicles) {
      const s = lerp(npc.prevS, npc.s, alpha);
      let entry = this.shown.get(npc.id);
      if (!entry) {
        entry = { npc, type: npc.typeKey, roll: 0, brake: 0, seed: (npc.id * 0.618) % 1, frame: 0, paint: new Color(npc.paint) };
        this.shown.set(npc.id, entry);
      }
      entry.frame = this.frame;
      if (s - playerS < BEHIND || s - playerS > AHEAD) continue;
      const { curtain } = this;
      if (curtain && Math.abs(s - curtain.s) < curtain.reach + npc.length / 2 && npc.d + npc.width / 2 > curtain.from && npc.d - npc.width / 2 < curtain.to) continue;

      const braking = npc.braking || npc.glareFlashTimer > 0.58;
      entry.brake = clamp(entry.brake + (braking ? dt * 14 : -dt * 8), 0, 1);
      const hazards = npc.hazardFlashTimer > 0 || (npc.laneState === 'KEEP'
        && (npc.collisionTimer > 0 || npc.accel < -4.5 || npc.glareFlashTimer > 0));
      let lit = blinkOn;
      if (npc.glareFlashTimer > 0) lit = Math.floor(simTime * 5.2) % 2 === 0;
      const signal = hazards ? 2 : npc.blinkerDir;
      const thanks = npc.courtesyFlashTimer > 0 && Math.floor(simTime * 8) % 2 === 0;
      // High beams are seen in broad daylight too
      const flashes = npc.flashTimer > 0 && (npc.flashTimer * 3.4) % 1 > 0.42;
      lights.brake = entry.brake;
      lights.on = flashes ? 2.6 : thanks ? Math.max(headlights, 0.95) : headlights;
      lights.left = lit && (signal === -1 || signal === 2) ? 1 : 0;
      lights.right = lit && (signal === 1 || signal === 2) ? 1 : 0;
      lights.beacon = npc.code3Active || npc.beaconTimer > 0 ? 1 : 0;

      entry.roll += ((npc.v - npc.backing) * dt) / ARCHETYPES[npc.typeKey].wheelRadius;
      this.world.carMatrix(strand, s, lerp(npc.prevD, npc.d, alpha), lerp(npc.prevYaw, npc.yaw, alpha), ground);
      this.draw(entry.type, entry.paint, entry.seed, entry.roll, npc.steerAngle, npc.v, clamp(npc.accel * 0.009, -0.032, 0.026), npc.roll, night, eye, s - playerS);
    }
    for (const [id, entry] of this.shown) {
      if (entry.frame === this.frame) continue;
      this.shown.delete(id);
      const { npc } = entry;
      if (npc.exitedExitS === null || npc.d < wide(7)) continue;
      const ramp = this.world.network.strands.find(({ slot, from }) => slot !== null && Math.abs(from - FORK_AFTER_EXIT - (npc.exitedExitS as number)) < 5);
      if (ramp && ramp !== strand) {
        this.shown.set(id, entry);
        if (npc.s > ramp.from) {
          const exit = strand.route.findNextExit(ramp.from - FORK_AFTER_EXIT - 5), turned = splitAt(exit).toRamp(npc.s - ramp.from, npc.d, place);
          this.toGhost(npc, ramp, ramp.from + place.u, place.d, npc.yaw - turned);
        } else this.toGhost(npc, ramp);
        this.shown.delete(id);
      }
    }
  }

  private driveGhosts(dt: number, playerS: number, headlights: number, night: number, eye: Vector3) {
    const { ghosts, world } = this, strand = this.strand as Strand, { joins } = strand;
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const car = ghosts[i];
      car.s += car.v * dt;
      // By then the road that is joined and the one that came to it are the same
      if (joins && car.strand === joins.other && car.s > joins.turn.to - 60) car.strand = strand;
      if (car.s > car.strand.to - 30 || car.s < playerS - 420 || (car.follows && car.s > playerS - 16) || !world.network.strands.includes(car.strand)) {
        ghosts.splice(i, 1);
        continue;
      }
      const b = car.strand.route.getRoadBounds(car.s, this.bounds);
      const d = clamp(car.d, b.shoulderLeftD + 1.4, Math.max(b.shoulderLeftD + 1.4, b.shoulderRightD - 1.4));
      const step = (d - car.d) * Math.min(1, dt * 1.4);
      car.d += step;
      car.yaw = dt > 0 ? lerp(car.yaw, Math.atan2(step / dt, Math.max(car.v, 4)), Math.min(1, dt * 4)) : car.yaw;
      this.drawExtra(car, dt, headlights, night, eye, playerS);
    }
  }

  private driveOncoming(dt: number, playerS: number, headlights: number, night: number, eye: Vector3) {
    const { oncoming, world } = this;
    const strand = this.strand as Strand;
    const fresh = oncoming.length === 0;
    this.laneTail.fill(playerS + (fresh ? -60 : ONCOMING_AHEAD - 260));
    // Up to a turning there is another direction beside ours, and after it the next one
    const turn = strand.route.map?.turnings.find(({ to }) => playerS < to), past = turn && playerS > turn.from + 150, end = turn && !past ? turn.from : Infinity;
    if (past) this.laneTail.fill(Math.max(this.laneTail[0], turn.to));
    for (const car of oncoming) if (car.strand === strand) this.laneTail[car.lane] = Math.max(this.laneTail[car.lane], car.s);
    const { load, pace } = this.world.flow;
    const wanted = Math.round(clamp(ONCOMING_COUNT * load, 3, 34));
    while (oncoming.length < wanted) {
      const lane = this.laneTail.indexOf(Math.min(...this.laneTail));
      let type = lane === 0 ? ONCOMING_TYPES[Math.floor(Math.random() * 8)] : strand.route.map && Math.random() < 0.08 ? 'bus' : ONCOMING_TYPES[Math.floor(Math.random() * ONCOMING_TYPES.length)];
      const s = this.laneTail[lane] + 24 + (14 + Math.random() ** 2 * 190) / load;
      if (s > end - 6) break;
      this.laneTail[lane] = s;
      const at = type === 'bus' ? strand.route.map?.where(s) : null;
      if (at && !at.raw.motorway) type = busAt(at.s, Math.random);
      oncoming.push({
        strand, type, s, d: OPPOSING_LANES[lane] + (Math.random() - 0.5) * 0.3, v: ONCOMING_SPEEDS[lane], yaw: Math.PI, way: -1,
        paint: new Color(type === 'taxi' ? 0xf5b400 : lineOf(type)?.paint ?? PAINTS[Math.floor(Math.random() * PAINTS.length)]), seed: Math.random(), roll: 0, lane: lane, away: 0
      });
    }
    for (let i = oncoming.length - 1; i >= 0; i--) {
      const car = oncoming[i];
      const { joins } = car.strand;
      if (car.strand.gone) {
        // The road it was on is now seen from its other side, and it goes the same way as we do
        const at = car.strand.route.map!.where(car.s), { joins: to } = strand;
        if (to && !at.turn) {
          const { map } = to.other.route, { way } = map!.where(to.turn.to), s = map!.shift(at.raw.motorway, way) + way * at.s;
          this.ghosts.push({ ...car, strand: s < to.turn.to ? to.other : strand, s, d: -car.d - ACROSS, pace: undefined, yaw: 0, way: 1 });
        }
        oncoming.splice(i, 1);
        continue;
      }
      if (turn && car.s < turn.to && car.s > turn.to - 60) {
        // It drives on along the road that we come to, or round the turning after us
        if (joins) car.strand = joins.other;
        else {
          oncoming.splice(i, 1);
          this.ghosts.push({ ...car, s: turn.from + turn.to - car.s, d: -car.d - ACROSS, v: 14, pace: undefined, yaw: 0, way: 1, follows: true });
          continue;
        }
      }
      const zone = car.strand.route.getZoneInfo(car.s).zone;
      const town = zone === 'city' || zone === 'ramp_out';
      const corner = this.lastCorner(car.strand);
      if (car.s < corner + TURN + 60 || car.away > 0) {
        this.turnOff(car, corner, dt);
      } else car.s -= (car.pace = this.atGate(car) * (town ? 0.52 : (car.strand.route.map && !car.strand.route.map.where(car.s).raw.motorway ? 0.78 : 1) * (0.4 + 0.6 * pace))) * dt;
      const gone = car.s < playerS + BEHIND || car.s < (car.strand.route.map?.forkS ?? -Infinity) + LINK_ONE_WAY + 12 || car.d < -75 || !world.network.strands.includes(car.strand);
      if (gone) {
        oncoming.splice(i, 1);
        continue;
      }
      if (car.s > playerS + ONCOMING_AHEAD || car.s > car.strand.to - 20) continue;
      const ahead = car.s - playerS;
      if (!this.dazzled || ahead < 0) car.flash = undefined;
      else if (car.flash === undefined && ahead < 190) car.flash = car.seed < 0.6 ? 0.9 : 0;
      if (car.flash) car.flash = Math.max(0, car.flash - dt);
      this.drawExtra(car, dt, car.flash && (car.flash * 3.4) % 1 > 0.42 ? 2.6 : headlights, night, eye, playerS);
    }
  }

  /** How fast someone who comes towards us drives, who has to slow down for a toll plaza too. */
  private atGate({ strand, s, v }: Extra) {
    const gate = strand.route.gateNear(s, 400);
    return gate ? Math.min(v, Math.sqrt(169 + 2.4 * Math.max(0, Math.abs(s - gate.s) - 24))) : v;
  }

  /** Where the other direction leaves a town, by the first street that crosses ours: beyond it there is only the ramp. */
  private lastCorner({ route, slot }: Strand) {
    if (slot === null || route.map) return -Infinity;
    const visit = route.visits[route.visits.length - 1];
    if (!visit) return -Infinity;
    return Math.ceil((visit.rampInEndS + 14) / CHUNK_LENGTH - 0.5) * CHUNK_LENGTH + CHUNK_LENGTH / 2;
  }

  private turnOff(car: Extra, corner: number, dt: number) {
    const before = corner + TURN - car.s;
    if (car.away === 0) car.s -= (car.pace = Math.min(car.v * 0.52, 8 + Math.max(0, -before) * 0.18)) * dt;
    if (car.away === 0 && before < 0) return;
    const start = OPPOSING_LANES[car.lane];
    car.away += 8 * dt;
    const angle = Math.min(Math.PI / 2, car.away / TURN);
    car.s = corner + TURN * (1 - Math.sin(angle));
    car.d = start - TURN * (1 - Math.cos(angle)) - Math.max(0, car.away - (TURN * Math.PI) / 2);
    car.yaw = Math.PI + angle;
  }

  private drawExtra(car: Extra, dt: number, headlights: number, night: number, eye: Vector3, playerS: number) {
    car.roll += (car.v * dt) / ARCHETYPES[car.type].wheelRadius;
    lights.brake = lights.left = lights.right = lights.beacon = 0;
    lights.on = headlights;
    this.world.carMatrix(car.strand, car.s, car.d, car.yaw, ground);
    this.draw(car.type, car.paint, car.seed, car.roll, 0, car.v, 0, 0, night, eye, car.s - playerS);
  }

  /** A broken-down car on the hard shoulder. */
  private drawHazard(playerS: number, headlights: number, night: number, eye: Vector3) {
    const strand = this.strand as Strand;
    const hazard = strand.features.getShoulderHazardInfo(playerS, this.hazard);
    if (hazard.distToHazard > AHEAD) return;
    const lit = Math.floor(this.traffic.simTime * 2.7) % 2 === 0;
    lights.brake = lights.beacon = 0;
    lights.on = headlights * 0.6;
    lights.left = lights.right = lit ? 1 : 0;
    const type: ArchetypeId = (['sedan', 'wagon', 'hatchback', 'suv'] as const)[hazard.slot % 4];
    this.world.carMatrix(strand, hazard.hazardS, hazard.d, 0.03, ground);
    this.draw(type, HAZARD_PAINTS[hazard.slot % 3], 0.3, 0, 0.12, 0, 0, 0.018, night, eye, hazard.distToHazard);
  }

  /** The police car at the next speed trap. */
  private drawPatrol(playerS: number, headlights: number, night: number, eye: Vector3) {
    const strand = this.strand as Strand;
    const { radarS } = strand.features.getRadarInfo(playerS - 60, this.radar);
    if (!(radarS - playerS < AHEAD) || strand.route.getZoneInfo(radarS).zone !== 'highway') return;
    lights.brake = lights.left = lights.right = 0;
    lights.on = headlights * 0.6;
    lights.beacon = this.traffic.patrolTimer > 0 ? 1 : 0;
    this.world.carMatrix(strand, radarS, PATROL_D, 0, ground);
    this.draw('police', POLICE_PAINT, 0.3, 0, 0, 0, 0, 0.012, night, eye, radarS - playerS);
  }

  /** The police car at a check. */
  private drawCheck(playerS: number, headlights: number, night: number, eye: Vector3) {
    const strand = this.strand as Strand, { stop } = this;
    if (!stop || stop.carGone || stop.carS - playerS > AHEAD || stop.carS - playerS < BEHIND) return;
    lights.brake = lights.left = lights.right = 0;
    lights.on = headlights * 0.6;
    lights.beacon = 1;
    this.world.carMatrix(strand, stop.carS, PATROL_D, -0.06, ground);
    this.draw('police', POLICE_PAINT, 0.3, 0, 0, 0, 0, 0.012, night, eye, stop.carS - playerS);
  }

  private draw(
    id: ArchetypeId, paint: Color, seed: number, roll: number, steer: number, speed: number, pitch: number, lean: number, night: number,
    eye: Vector3, ahead: number
  ) {
    const { fleet, glow } = this;
    const shape = bodyOf(id);
    tilt.compose(point.set(0, Math.sin(this.traffic.simTime * (5 + seed * 3) + seed * 9) * 0.0035 * smoothstep(5, 25, speed), 0), turn.setFromEuler(euler.set(pitch, 0, lean)), size.set(1, 1, 1));
    body.multiplyMatrices(ground, tilt);
    const seen = fleet.add(id, ground, body, paint, lights, seed, roll, steer, smoothstep(4, 14, speed), HUB);
    if (seen && ahead < 260) glow.underneath(ground, shape, 0.8);
    if (lights.on > 0.4 && ahead < 420) glow.beams(ground, shape, lights.on * (0.012 + night * 0.075));
    glow.lamps(body, shape, lights, eye, night);
    if (lights.beacon > 0) glow.beacon(body, shape, shared.uTime.value, night);
    if (lights.on > 0.3 && ahead > -12 && ahead < 150) {
      const slot = this.lit[this.litCount] ??= { matrix: new Matrix4(), body: shape, ahead: 0, on: 0 };
      this.litCount++;
      slot.matrix.copy(body);
      slot.body = shape;
      slot.ahead = ahead;
      slot.on = lights.on;
    }
    if (Math.abs(ahead) < 70) {
      const slot = this.near[this.nearCount] ??= { matrix: new Matrix4(), body: shape, speed: 0, ahead: 0 };
      this.nearCount++;
      slot.matrix.copy(body);
      slot.body = shape;
      slot.speed = speed;
      slot.ahead = ahead;
    }
  }
}

const POLICE_PAINT = new Color(pickPaint('police', Math.random));
const HAZARD_PAINTS = [new Color(0x7c8790), new Color(0x7a1f1f), new Color(0xd9dcd8)];

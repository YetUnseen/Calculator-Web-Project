import { clamp } from '../core/math';
import { PLAYER_CARS } from '../data/cars';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import type { Drive } from '../sim/Drive';
import type { Npc } from '../sim/types';
import type { Connection } from './Connection';
import {
  FLAG, TRAFFIC_FLAG, type CarState, type RoomDriver, type RoomInfo, type ToGame, type TrafficState
} from './protocol';
import { Track } from './Track';

const TYPES = Object.keys(ARCHETYPES) as ArchetypeId[];
const SEND_SECONDS = 0.1;
/** How often the others hear of the traffic: less often in a jam, where there is a lot to tell and nobody moves far. */
const trafficSeconds = (cars: number) => (cars > 80 ? 0.35 : 0.2);
/** While the menu is open the others only hear now and then that this driver is still in the room. */
const AWAY_SECONDS = 2;
const round = (value: number, by = 100) => Math.round(value * by) / by;

/** Somebody else in the room. */
export interface Other {
  info: RoomDriver;
  type: ArchetypeId;
  /** The car as the simulation sees it. */
  npc: Npc;
  track: Track;
  steer: number;
  flags: number;
  /** The exit they took, -1 on the highway. */
  visit: number;
  /** Whether they are on the road at all, and on the same one. */
  here: boolean;
  /** Not to be hit yet: they turned up where the player already is. */
  ghost: boolean;
  /** The server has said where they are. */
  placed: boolean;
}

/** A stay in a room: where the others are, and telling them about the player. */
export class Session {
  readonly others = new Map<number, Other>();
  room: RoomInfo;
  /** Whose traffic is shown, 0 for our own. */
  private lead = 0;
  private followers = 0;
  private readonly led = new Map<number, { npc: Npc; track: Track; shift: number }>();
  private sinceState = 0;
  private sinceTraffic = 0;
  private readonly timer: ReturnType<typeof setInterval>;

  readonly you: number;
  private readonly line: Pick<Connection, 'now' | 'send'>;
  private readonly drive: Drive;
  private readonly isAway: () => boolean;

  /** @param isAway whether the player is in a menu instead of on the road */
  constructor(line: Pick<Connection, 'now' | 'send'>, drive: Drive, you: number, room: RoomInfo, drivers: RoomDriver[], isAway: () => boolean) {
    this.line = line;
    this.drive = drive;
    this.you = you;
    this.isAway = isAway;
    this.room = room;
    for (const driver of drivers) this.meet(driver);
    const { traffic } = drive;
    traffic.contact = room.contact;
    traffic.onHit = (npc, along, across, turn) => {
      for (const [id, car] of this.led) if (car.npc === npc) line.send({ k: 'hit', id, along, across, turn });
    };
    this.timer = setInterval(() => {
      if (this.isAway()) this.tellState(FLAG.away);
    }, AWAY_SECONDS * 1000);
  }

  /** The line was gone for a moment, and the seat was kept. */
  resume(room: RoomInfo, drivers: RoomDriver[]) {
    this.room = room;
    const there = new Set(drivers.map(({ id }) => id));
    for (const id of this.others.keys()) if (!there.has(id)) this.others.delete(id);
    for (const driver of drivers) if (JSON.stringify(this.others.get(driver.id)?.info) !== JSON.stringify(driver)) this.meet(driver);
  }

  get isHost() {
    return this.room.host === this.you;
  }

  close() {
    clearInterval(this.timer);
    const { traffic } = this.drive;
    traffic.others.length = 0;
    traffic.contact = true;
    traffic.onHit = null;
    traffic.shared = false;
    this.others.clear();
    this.follow(0);
  }

  private meet(info: RoomDriver) {
    const type = PLAYER_CARS.find(({ id }) => id === info.car)?.archetype ?? 'sedan';
    this.others.set(info.id, {
      info, type, npc: this.drive.traffic.createDriver(info.name, type, 0), track: new Track(), steer: 0, flags: FLAG.away, visit: -1, here: false, ghost: true, placed: false
    });
  }

  /** @returns whether the message was about this room */
  hear(message: ToGame) {
    switch (message.k) {
      case 'room':
        this.room = message.room;
        this.drive.traffic.contact = message.room.contact;
        return true;
      case 'in':
      case 'driver':
        // A new car is a new body, so it starts from nothing
        this.meet(message.driver);
        return true;
      case 'out':
        this.others.delete(message.id);
        return true;
      case 's':
        for (const [id, ...state] of message.s) this.place(id, state);
        return true;
      case 'lead':
        this.followers = message.count;
        this.drive.traffic.shared = message.count > 0;
        if (message.id !== this.lead) this.follow(message.id);
        return true;
      case 'n':
        if (message.id === this.lead) this.showTraffic(message.t, message.n);
        return true;
      case 'hit': {
        const npc = this.drive.traffic.vehicles.find(({ id }) => id === message.id);
        if (npc) this.drive.traffic.onPlayerCollision(npc, message.along, message.across, message.turn);
        return true;
      }
      default:
        return false;
    }
  }

  private place(id: number, [t, s, d, v, across, yaw, steer, flags, visit]: CarState) {
    const other = this.others.get(id);
    if (!other) return;
    // Out of a menu, or back at another place
    if (!other.placed || (other.flags & FLAG.away && !(flags & FLAG.away))) other.ghost = true;
    other.placed = true;
    other.steer = steer;
    other.flags = flags;
    other.visit = visit;
    other.track.tell(t, s, d, v, across, yaw);
  }

  /** Someone else's traffic from now on, or our own again: that carries on with the cars that are there. */
  private follow(id: number) {
    const { traffic } = this.drive;
    this.lead = id;
    this.led.clear();
    if (!id) traffic.led = false;
  }

  /** Call when the drive starts over: that also cleared away the traffic. */
  restarted() {
    const { traffic } = this.drive;
    this.led.clear();
    if (traffic.led) traffic.vehicles.length = 0;
    for (const other of this.others.values()) other.ghost = true;
  }

  private showTraffic(t: number, cars: TrafficState[]) {
    const { traffic, player } = this.drive;
    // Whoever leads has just gone somewhere else, which the server has yet to notice: the cars here stay
    const { shift } = this;
    if (this.led.size && !cars.some(([, , , s]) => Math.abs(s + shift - player.s) < 700)) return;
    if (!traffic.led) {
      traffic.led = true;
      traffic.vehicles.length = 0;
    }
    const seen = new Set<number>();
    for (const [id, type, paint, s, d, v, yaw, flags] of cars) {
      seen.add(id);
      let car = this.led.get(id);
      if (!car) {
        const npc = traffic.createNPC(s + shift, traffic.laneAt(d), v, TYPES[type] ?? 'sedan');
        npc.paint = paint;
        npc.d = npc.prevD = d;
        car = { npc, track: new Track(), shift };
        this.led.set(id, car);
      }
      const { npc, track } = car;
      car.shift = shift;
      track.tell(t, s, d, v, v * Math.sin(yaw), yaw);
      npc.braking = (flags & TRAFFIC_FLAG.brake) > 0;
      const left = flags & TRAFFIC_FLAG.left, right = flags & TRAFFIC_FLAG.right;
      npc.blinkerDir = left ? -1 : right ? 1 : 0;
      if (left && right) npc.hazardFlashTimer = 0.6;
      npc.code3Active = (flags & TRAFFIC_FLAG.beacon) > 0;
    }
    for (const [id, { npc }] of this.led) {
      if (seen.has(id)) continue;
      this.led.delete(id);
      const at = traffic.vehicles.indexOf(npc);
      if (at >= 0) traffic.vehicles.splice(at, 1);
    }
  }

  /** What the metres that drivers on this road tell each other lack to this drive's own. */
  private get shift() {
    const { route, player } = this.drive;
    return route.sharedShift(route.roadAt(player.s)) || 0;
  }

  /** Call before every step of the drive. */
  before(dt: number) {
    const { player, route, traffic } = this.drive;
    const { now } = this.line;
    const { others } = traffic;
    others.length = 0;
    for (const other of this.others.values()) {
      const { npc, track } = other;
      // Where that is on this drive's road, if it is part of it
      const shift = route.sharedShift(other.visit), here = Number.isFinite(shift);
      npc.prevS = npc.s;
      npc.prevD = npc.d;
      npc.prevYaw = npc.yaw;
      const heard = track.advance(dt, now);
      npc.s = track.s + (here ? shift : 0);
      npc.d = track.d;
      npc.accel = clamp((track.v - npc.v) / dt, -12, 12);
      npc.v = track.v;
      npc.yaw = track.yaw;
      npc.braking = (other.flags & FLAG.brake) > 0;
      if (Math.abs(npc.s - npc.prevS) > 20) {
        npc.prevS = npc.s;
        npc.prevD = npc.d;
      }
      other.here = other.placed && heard && !(other.flags & FLAG.away) && here;
      if (!other.here) {
        other.ghost = true;
        continue;
      }
      if (other.ghost) {
        const apart = Math.abs(npc.s - player.s) > (npc.length + player.length) / 2 + 1 || Math.abs(npc.d - player.d) > (npc.width + player.width) / 2 + 0.3;
        if (apart) other.ghost = false;
        else npc.hitCooldown = 0.2;
      }
      if (Math.abs(npc.s - player.s) < 1500) others.push(npc);
    }
    if (!traffic.led) return;
    for (const { npc, track, shift } of this.led.values()) {
      npc.prevS = npc.s;
      npc.prevD = npc.d;
      npc.prevYaw = npc.yaw;
      track.advance(dt, now);
      npc.s = track.s + shift;
      npc.d = track.d;
      npc.v = track.v;
      npc.yaw = track.yaw;
      npc.hazardFlashTimer = Math.max(0, npc.hazardFlashTimer - dt);
      npc.lane = traffic.laneAt(npc.d);
      npc.targetLane = npc.lane;
    }
  }

  /** Call after every step of the drive. */
  after(dt: number) {
    this.sinceState += dt;
    if (this.sinceState >= SEND_SECONDS) {
      this.sinceState %= SEND_SECONDS;
      this.tellState(0);
    }
    if (!this.followers || this.drive.traffic.led) return;
    this.sinceTraffic += dt;
    const { vehicles } = this.drive.traffic, pause = trafficSeconds(vehicles.length);
    if (this.sinceTraffic < pause) return;
    this.sinceTraffic %= pause;
    const { shift } = this;
    this.line.send({ k: 'n', t: round(this.line.now, 1000), n: vehicles.map((npc) => pack(npc, shift)) });
  }

  /** Tells the others at once that the player went into a menu, or came back. */
  stepAway() {
    this.tellState(FLAG.away);
  }

  private tellState(extra: number) {
    const { drive } = this;
    const { player, signal, beamMode, weather } = drive;
    let flags = extra;
    if (player.braking) flags |= FLAG.brake;
    if (signal === -1 || signal === 2) flags |= FLAG.left;
    if (signal === 1 || signal === 2) flags |= FLAG.right;
    if (beamMode !== 'off' || weather.headlightStrength > 0.4) flags |= FLAG.lights;
    if (beamMode === 'long') flags |= FLAG.highBeams;
    if (player.crashed) flags |= FLAG.crashed;
    this.line.send({
      k: 's',
      s: [
        round(this.line.now, 1000), round(player.s - this.shift), round(player.d), round(player.speed * Math.cos(player.yawRel)), round(player.chassis.acrossSpeed(player)),
        round(player.yawRel, 1000), round(player.view.frontWheelAngle ?? 0), flags, drive.route.roadAt(player.s)
      ]
    });
  }
}

function pack(npc: Npc, shift: number): TrafficState {
  let flags = npc.braking ? TRAFFIC_FLAG.brake : 0;
  const all = npc.hazardFlashTimer > 0 || npc.collisionTimer > 0;
  if (all || npc.blinkerDir === -1) flags |= TRAFFIC_FLAG.left;
  if (all || npc.blinkerDir === 1) flags |= TRAFFIC_FLAG.right;
  if (npc.code3Active || npc.beaconTimer > 0) flags |= TRAFFIC_FLAG.beacon;
  return [npc.id, TYPES.indexOf(npc.typeKey), npc.paint, round(npc.s - shift), round(npc.d), round(npc.v), round(npc.yaw, 1000), flags];
}

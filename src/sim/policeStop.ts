import { clamp } from '../core/math';
import type { Drive } from './Drive';
import type { Npc } from './types';
import { PATROL_D, SHOULDER } from './traffic';

/** So many metres without a speed camera or a check before the police stand somewhere, at least and at most on top. */
const QUIET_METRES = 2600, QUIET_MORE = 2400;
/** How far ahead of the player they set up, and how far a speed camera has to be away. */
const AHEAD = { from: 900, to: 2000, step: 50 }, CAMERA_APART = 1200;
/** Who drives faster than allowed by this much is always waved out, and everybody else so often. */
const FAST_KMH = 15, TOLERANCE_KMH = 5, PICKED = 0.55;
/** Where one may stand for the check, before and after the officer. */
const BAY = { before: 95, after: 70 };
const WALK_MS = 3, CHECK_SECONDS = 4.4;
/** How long the police come after somebody who drove on, how long without seeing them, and how far behind they give up at once. */
const CHASE_SECONDS = 90, LOST_SECONDS = 12, SEEN_METRES = 180, LOST_METRES = 420;
/** What is found, and what it costs. Running away costs on top of that, and more for those who are not caught. */
const FINES = { damage: 200, tint: 250, plate: 400, ran: 750, post: 1500 };
/** From this much damage on a car should not be on the road, in per cent. */
const WORN = 40;
const DARK = ['smoke', 'limo'];
/** What a check without any fault brings, for the time it took. */
const ALL_WELL = 150;
/** Every so many seconds somebody else is waved out. */
const NEXT_PAUSE = [7, 16] as const;

/** A police check beside the road: metres along it, and across. */
export interface PoliceStop {
  readonly s: number;
  readonly limitKmh: number;
  /** The line of the shoulder and the rail. */
  readonly line: number;
  readonly rail: number;
  readonly carS: number;
  /** Cones stand from the officer on, along the line. */
  readonly cones: readonly { s: number; d: number }[];
  /** Their car has gone after the player. */
  carGone: boolean;
}

export interface Officer {
  s: number;
  d: number;
  /** Which way they look, turned to the right from along the road. */
  turn: number;
  act: 'wave in' | 'wave on' | 'stand' | 'stroll' | 'papers';
  /** Seconds since they began with it, and how fast they walk. */
  t: number;
  pace: number;
  there: boolean;
}

export type Fault = 'speed' | 'damage' | 'tint' | 'plate' | 'ran';
/** What happens to the player: `waved` out, the officer `walks` to them, `checks`, or the police come after them, who `flees`. */
export type CheckPhase = 'none' | 'waved' | 'walks' | 'checks' | 'flees';

export interface PoliceCheckEvent {
  what: 'waved' | 'checks' | 'ticket' | 'well' | 'flees' | 'escaped' | 'unknown';
  ticket?: number;
  earned?: number;
  faults?: readonly Fault[];
  speedKmh?: number;
  limitKmh?: number;
}

/** Police checks beside the road, where there has been no speed camera for a while. */
export class PoliceStops {
  stop: PoliceStop | null = null;
  phase: CheckPhase = 'none';
  /** One waves and looks at papers, the other one sees to everybody else. */
  readonly officers: readonly [Officer, Officer];
  /** Metres since the last camera or check, and how many it takes this time. */
  since = 0;
  due = QUIET_METRES;
  private t = 0;
  private tick = 0;
  private version = -1;
  private decided = false;
  /** The first one always waves the player out, so that everybody gets to see one. */
  private first = true;
  private ran = false;
  private speedKmh = 0;
  private limitKmh = 0;
  private nextIn = 0;
  private chaser: Npc | null = null;
  private stands = 0;
  /** Seconds since the police have last seen the player. */
  private unseen = 0;
  private readonly drive: Drive;

  constructor(drive: Drive) {
    this.drive = drive;
    const officer = (): Officer => ({ s: 0, d: 0, turn: Math.PI, act: 'stand', t: 0, pace: 0, there: true });
    this.officers = [officer(), officer()];
  }

  /** Whether the police have the player stand still, which costs no streak. */
  get holds() {
    return this.phase === 'walks' || this.phase === 'checks';
  }

  /** How many officers there are to be seen. */
  get shown() {
    return this.stop ? 2 : this.holds && this.chaser ? 1 : 0;
  }

  reset() {
    this.since = 0;
    this.due = QUIET_METRES + this.drive.traffic.rng() * QUIET_MORE;
    this.ran = false;
    this.clear();
  }

  private clear() {
    this.stop = this.drive.features.stop = null;
    this.phase = 'none';
    this.drive.traffic.lawful = false;
    this.t = this.stands = 0;
    this.decided = false;
    this.chaser = null;
  }

  /** @param moved metres the player has come since the last step */
  step(dt: number, moved: number) {
    const { player, traffic, features, route, fights } = this.drive;
    if (!fights || traffic.led || traffic.shared) {
      if (this.stop || this.phase !== 'none') this.clear();
      return;
    }
    if (route.version !== this.version) {
      this.version = route.version;
      // The place is on a road that the player has left
      this.stop = features.stop = null;
      this.decided = false;
      if (this.phase !== 'flees') this.phase = 'none';
    }
    this.since += Math.max(0, moved);
    this.tick++;
    if (player.crashed) {
      this.phase = 'none';
      return;
    }
    if (!this.stop && this.phase === 'none' && this.since > this.due && this.tick % 20 === 0) this.place();
    const { stop } = this;
    if (stop) {
      const ahead = stop.s - player.s;
      if (ahead < -300 && this.phase !== 'walks' && this.phase !== 'checks') {
        this.stop = features.stop = null;
        this.since = 0;
        this.due = QUIET_METRES + traffic.rng() * QUIET_MORE;
      } else {
        if (!this.decided && ahead < clamp(player.speed * 8, 150, 330)) this.look(ahead);
        this.nextIn -= dt;
        if (this.nextIn <= 0 && this.phase === 'none' && ahead < 700) this.waveNext(stop);
      }
    }
    this.t += dt;
    traffic.lawful = this.phase !== 'none';
    this.stands = Math.abs(player.speed) < 0.5 ? this.stands + dt : 0;
    if (this.phase === 'waved') this.waits();
    else if (this.holds) this.check();
    else if (this.phase === 'flees') this.hunt(dt);
    this.move(dt);
  }

  /** Looks for a place with a wide shoulder, where nothing else is going on. */
  private place() {
    const { player, features, route, traffic } = this.drive;
    const offset = traffic.rng() * 400;
    for (let ahead = AHEAD.from + offset; ahead <= AHEAD.to; ahead += AHEAD.step) {
      const s = player.s + ahead;
      if (!this.suits(s)) continue;
      const { shoulderRightD: line, maxD: rail } = route.getRoadBounds(s), cones = [];
      for (let k = 0; k < 7; k++) cones.push({ s: s + 3 + k * 5, d: line + 0.35 + (k === 0 ? 0.9 : 0) });
      this.stop = features.stop = { s, limitKmh: features.getRadarInfo(s).limitKmh, line, rail, carS: s + 24, cones, carGone: false };
      this.decided = false;
      this.nextIn = 0;
      this.officers.forEach((one, i) => Object.assign(one, this.post(i), { turn: Math.PI, t: 0, pace: 0, there: true }));
      return;
    }
  }

  private suits(s: number) {
    const { features, route } = this.drive;
    if (route.getZoneInfo(s).zone !== 'highway' || features._isBlocked(s) || features._isBlocked(s + 60) || route.stopNear(s, 120) || route.gateNear(s, 700)) return false;
    for (let at = s - 110; at <= s + 70; at += 20) {
      const { hasExitLane, hasMergeLane, maxD, shoulderRightD } = route.getRoadBounds(at);
      if (hasExitLane || hasMergeLane || maxD - shoulderRightD < 2.2) return false;
      // No side street where they stand, nor where one pulls in
      if (at >= s - 30 && at <= s + 30 && (route.map?.opening(at, 1) ?? 0) > 0) return false;
    }
    // Everybody has to see them in time
    if (Math.abs(route.getHeading(s + 40) - route.getHeading(s - 160)) > 0.16) return false;
    if (features.getShoulderHazardInfo(s - 105).hazardS < s + 60) return false;
    return !features.radarSites(s - CAMERA_APART, s + CAMERA_APART).some(({ trap }) => trap);
  }

  /** The officer makes up their mind about the player who comes. */
  private look(ahead: number) {
    const { player, traffic } = this.drive, stop = this.stop!;
    this.decided = true;
    this.speedKmh = player.speedKmh;
    this.limitKmh = stop.limitKmh;
    const fast = this.speedKmh > stop.limitKmh + FAST_KMH;
    // Nobody can stop any more who is this near
    if (this.phase !== 'none' || ahead < 60 || !(this.first || fast || traffic.rng() < PICKED)) return;
    this.first = false;
    this.ran = false;
    this.go('waved');
    this.drive._emit('policeCheck', { what: 'waved' });
  }

  private waveNext(stop: PoliceStop) {
    const { traffic } = this.drive, [least, most] = NEXT_PAUSE;
    this.nextIn = 2;
    if (traffic.vehicles.some(({ feud }) => feud === 'waved' || feud === 'checked')) return;
    if (traffic.waveOut(stop.s - 14, stop.s - 320, stop.s - 110)) this.nextIn = least + traffic.rng() * (most - least);
  }

  private go(phase: CheckPhase) {
    this.phase = phase;
    this.t = 0;
  }

  /** The player has been waved out. Do they come? */
  private waits() {
    const { player, traffic } = this.drive, { stop } = this;
    if (!stop) {
      this.go('none');
      return;
    }
    const ahead = stop.s - player.s;
    if (this.stands > 0.3 && traffic.laneAt(player.d) === SHOULDER && ahead < BAY.before && ahead > -BAY.after) this.go('walks');
    else if (ahead < -BAY.after - 15 || (ahead < -20 && player.speed > 13)) this.flee();
  }

  /** The officer is at the car, or on the way. */
  private check() {
    const { player } = this.drive, [officer] = this.officers;
    if (player.speed > 3) {
      this.flee();
      return;
    }
    if (this.phase === 'walks') {
      if (!officer.there || this.t < 0.6) return;
      this.go('checks');
      this.drive._emit('policeCheck', { what: 'checks' });
    } else if (this.t > CHECK_SECONDS) this.verdict();
  }

  private verdict() {
    const { economy, player, traffic } = this.drive, { speedKmh, limitKmh } = this, { custom } = economy.getActiveCarSpecs();
    const over = Math.round(speedKmh - limitKmh), faults: Fault[] = [];
    let fine = 0;
    const found = (fault: Fault, amount: number) => {
      faults.push(fault);
      fine += amount;
    };
    if (this.ran) found('ran', FINES.ran);
    if (over > TOLERANCE_KMH) found('speed', Math.min(2500, 120 + Math.round(over / 10) * 65));
    if (player.damage > WORN) found('damage', FINES.damage);
    if (DARK.includes(custom.tint)) found('tint', FINES.tint);
    if (custom.plate === 'none') found('plate', FINES.plate);
    if (fine) this.drive._emit('policeCheck', { what: 'ticket', ticket: this.drive._fine(fine), faults, speedKmh, limitKmh });
    else {
      this.drive._emit('policeCheck', { what: 'well', earned: economy.awardCourtesy(ALL_WELL) });
      this.drive._count('papers', 1, true);
    }
    this.ran = false;
    this.speedKmh = 0;
    if (this.chaser) {
      traffic.endQuarrel(this.chaser);
      this.chaser = null;
    }
    this.since = 0;
    this.go('none');
  }

  /** The player drives on, and the police come after them. */
  private flee() {
    const { traffic } = this.drive, { stop } = this;
    this.ran = true;
    if (this.chaser) {
      traffic.endQuarrel(this.chaser);
      traffic.alertPolice(this.chaser, CHASE_SECONDS);
    } else if (stop && !stop.carGone) {
      stop.carGone = true;
      this.chaser = traffic.sendPolice(stop.carS, PATROL_D, CHASE_SECONDS);
    }
    this.go('flees');
    this.unseen = -12;
    this.drive._emit('policeCheck', { what: 'flees' });
  }

  private hunt(dt: number) {
    const { player, traffic, economy } = this.drive, { chaser } = this;
    const gap = chaser && traffic.vehicles.includes(chaser) ? player.s - chaser.s : Infinity;
    // Whoever waits for the police is not running away
    if (chaser && gap < Infinity && this.stands > 3 && traffic.playerAside) {
      this.t = Math.min(this.t, CHASE_SECONDS - 30);
      this.unseen = 0;
      if (gap < -110 || (this.stands > 14 && Math.abs(gap) > 110)) traffic.comeBack(chaser);
    }
    // Nor does somebody get away who slows down
    this.unseen = gap < SEEN_METRES || (gap < LOST_METRES && (player.speed < 10 || traffic.playerAside)) ? Math.min(0, this.unseen + dt) : this.unseen + dt;
    if (!chaser || this.t > CHASE_SECONDS || this.unseen > LOST_SECONDS || gap > LOST_METRES + Math.max(0, 15 - this.t) * 60 || gap < -400) {
      if (chaser) traffic.endQuarrel(chaser);
      this.chaser = null;
      this.ran = false;
      this.since = 0;
      this.go('none');
      // Nobody can send a letter to a car without plates
      if (economy.getActiveCarSpecs().custom.plate === 'none') this.drive._emit('policeCheck', { what: 'unknown' });
      else this.drive._emit('policeCheck', { what: 'escaped', ticket: this.drive._fine(FINES.post) });
      return;
    }
    if (chaser.feud === 'checks') {
      const [officer] = this.officers;
      Object.assign(officer, { s: chaser.s - 0.3, d: chaser.d - chaser.width / 2 - 0.45, turn: 0, t: 0, there: false });
      this.go('walks');
    } else if (!chaser.feud) {
      if (gap < 220 && (traffic.playerAside || this.stands > 1.2)) traffic.follow(chaser);
      else if (chaser.beaconTimer < 2) traffic.alertPolice(chaser, CHASE_SECONDS - this.t);
    }
    chaser.beaconTimer = Math.max(chaser.beaconTimer, 3);
  }

  /** Where an officer stands when there is nothing to do. */
  private post(i: number) {
    const { s, line, rail, carS } = this.stop!;
    return i ? { s: carS - 4.2, d: rail - 0.55 } : { s: s + 1, d: line + 0.85 };
  }

  private move(dt: number) {
    const { player, traffic } = this.drive, { stop } = this;
    for (let i = 0; i < this.shown; i++) {
      const one = this.officers[i];
      let to: { s: number; d: number } | null = stop ? this.post(i) : null, turn = Math.PI, act: Officer['act'] = 'stand', beside = false;
      // On the way already while the car rolls to a stop
      const comes = this.phase === 'waved' && stop && player.speed < 7 && player.s > stop.s - 45 && player.s < stop.s - 4 && traffic.laneAt(player.d) === SHOULDER;
      if (i === 0 && (this.holds || comes)) {
        to = { s: player.s - 0.15, d: player.d - player.width / 2 - 0.5 };
        beside = true;
      } else if (i === 1) {
        const other = traffic.vehicles.find(({ feud }) => feud === 'checked');
        if (other) {
          to = { s: other.s - 0.2, d: other.d - other.width / 2 - 0.5 };
          beside = true;
        } else turn = Math.PI * 0.86;
      } else if (stop) {
        const ahead = stop.s - player.s, waved = this.phase === 'waved' || traffic.vehicles.some(({ feud }) => feud === 'waved');
        act = waved ? 'wave in' : ahead < 260 && ahead > -5 ? 'wave on' : 'stand';
        // Out of the way of whoever comes too fast
        if (ahead > -2 && ahead < 8 + player.speed * 1.3 && player.speed > 5 && player.d + player.width / 2 > stop.line) to!.d = stop.rail + 0.35;
      }
      if (!to) continue;
      if (this.walk(one, to, dt)) {
        one.turn = beside ? Math.PI / 2 : turn;
        if (beside) act = 'papers';
      } else act = 'stroll';
      one.t = act === one.act ? one.t + dt : 0;
      one.act = act;
    }
  }

  /** On foot beside the cars, on the side of the road. Returns whether they have arrived. */
  private walk(one: Officer, to: { s: number; d: number }, dt: number) {
    const along = to.s - one.s, far = Math.abs(along) > 2.8;
    const d = far ? Math.min(to.d, (this.stop?.line ?? to.d) - 0.3) : to.d, across = d - one.d;
    one.d += clamp(across, -1.7 * dt, 1.7 * dt);
    const v = far && Math.abs(across) > 0.7 ? 0.8 : WALK_MS;
    one.s += clamp(along, -v * dt, v * dt);
    const there = Math.abs(to.s - one.s) < 0.05 && Math.abs(to.d - one.d) < 0.05;
    one.there = there;
    one.pace = there ? 0 : Math.min(2, v);
    if (!there) one.turn = Math.abs(along) > 0.4 ? (along > 0 ? 0 : Math.PI) : across > 0 ? Math.PI / 2 : -Math.PI / 2;
    return there;
  }
}

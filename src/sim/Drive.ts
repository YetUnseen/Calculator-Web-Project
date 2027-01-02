import { LANE } from '../core/lanes';
import { flowAt, newFlow, type Flow } from './flow';
import { clamp, hash01 } from '../core/math';
import type { CarDef } from '../data/cars';
import type { D100Map, Turning } from './d100';
import { flightOf } from './fling';
import { BARRIER, BARRIER_COST, BARRIER_KMH, BARRIER_UP, isTolled, tollBetween, tollUpTo } from './tolls';
import { DAILY_METRES, dayOf } from '../data/daily';
import type { DriveMode } from '../data/driveModes';
import type { Goal, GoalId } from '../data/goals';
import { WEATHER_PRESETS, type Weather } from '../data/weather';
import type { HighwayEconomy } from './economy';
import { Fight, type Blow, type FightResult, type Move } from './fight';
import type { RoadFeatures } from './roadFeatures';
import type { City, CityRouteController } from './route';
import type {
  BeamMode, BlindSpot, CollisionEvent, DriverSignals, HazardInfo, KeyTurn, Npc, PlayerEvent, PlayerInput, RadarInfo, ShiftEvent, ShiftProblem, Signal,
  TransmissionMode, ZoneInfo
} from './types';
import { BACK_IN_LANE_SECONDS, OVER_LINE, TrafficPay } from './pay';
import { HighwayPlayer } from './player';
import { PoliceStops, type PoliceCheckEvent } from './policeStop';
import { HighwayTraffic, SHOULDER, type Mood } from './traffic';
import { SpeedAssist, type AssistReason } from './SpeedAssist';

const BLINKS_PER_SECOND = 2.7;
const CLEAN_START_METERS = 3000;
/** After how many metres what was driven counts towards the goals. */
const GOAL_METRES = 50;
/** The shortest flash that can still be seen on a slow screen. */
const LIGHT_FLASH_SECONDS = 0.07;
/** Tapping again while the lights are still on turns them off for this long, so every tap shows. */
const LIGHT_GAP_SECONDS = 0.035;
/** How long other drivers take a flash into account. */
const FLASH_NOTICED_SECONDS = 0.4;
const FINE_SHOWN_SECONDS = 3.2;
const RADAR_TOLERANCE_KMH = 5;
/** How far away the police can see what the player does: in front of them, and behind. */
const POLICE_SEE_BACK = 120;
const POLICE_SEE_AHEAD = 80;
/** A blow below this many metres per second is how people park in Istanbul. */
const WORTH_A_TICKET_MS = 2;
const BARRIER_WORTH_A_TICKET = 0.24;
const TICKET_PAUSE_SECONDS = 10;
/** What a fight is worth at most, which is less than driving on would have brought, and how much of that is left right after one: it takes some driving until the next one pays in full. */
const PRIZE = 400, PRIZE_LEAST = 0.2, PRIZE_METRES = 6000;
/** What making room for somebody is worth, and how long until it is again. */
const THANKS = 40, THANKS_PAUSE_SECONDS = 15;
/** Who helps somebody with a broken-down car stays so many seconds, and gets this. */
const HELP_SECONDS = 5, HELP_METRES = 17, HELP_MONEY = 200;
const LOST_MONEY = 250, FIGHT_FINE = 600;
/** How far away the police notice a fight, and how long they need to get there. Whoever has finished by then gets away with it. */
const POLICE_SEE_FIGHT = 90, POLICE_COME_SECONDS = 5;
/** How often somebody who drives past a fight calls them, and after how many seconds they are on their way. */
const SOMEBODY_CALLS = 0.3, CALL_SECONDS = [5, 13] as const;
/** The room that two people need beside the road, and how far away from them it is looked at from. */
const RING = { length: 5.6, width: 1.2, from: 4.9 };
const QUIET: DriverSignals = { horn: false, highBeams: false, signal: 0 };
const NO_BLIND_SPOT = Object.freeze({ left: false, right: false, leftClose: false, rightClose: false });
export const WIPER_MODES = ['AUTO', 'LOW', 'HIGH', 'OFF'] as const;
export type WiperMode = (typeof WIPER_MODES)[number];

/** What a drive reports, and what comes with it. */
export interface DriveEvents {
  assist: { reason: AssistReason; assist: SpeedAssist };
  /** The driver turned the key. */
  key: { turn: KeyTurn };
  blinker: { on: boolean };
  headlights: { long: boolean; isNight: boolean };
  pass: { earned: number; slipstream: boolean; isClose: boolean; intensity: number };
  threadNeedle: { earned: number };
  contact: { intensity: number };
  crash: { intensity: number; unlockedCar: CarDef | null };
  barrier: { intensity: number };
  backfire: { intensity: number };
  shift: ShiftEvent;
  shiftDenied: ShiftProblem;
  shiftGrind: ShiftProblem;
  turboRelease: { boost: number };
  cityEnter: { city: City; bonus: number };
  cityComplete: { city: City; bonus: number };
  /** A place on the real road. */
  placeReached: { name: string; bonus: number };
  /** The player took the exit to the other real road. */
  link: { city: City };
  /** The road leads round to the other side here, or on to another road. */
  turning: { towards: string; joins: boolean };
  radarFine: { s: number; ticket: number; speedKmh: number; limitKmh: number };
  /** Hit something where the police could see it, or hit the police. */
  recklessFine: { ticket: number; hitPolice: boolean };
  radarPass: { speedKmh: number; limitKmh: number };
  /** A step of a goal is done. */
  goal: { goal: Goal; target: number; reward: number };
  daily: { row: number; reward: number };
  /** Through the gate of a toll plaza: what was due there and what was paid of it, nothing where one comes onto the toll road, and what a broken barrier cost. */
  toll: { name: string; entry: boolean; due: number; paid: number; broken: number; d: number; speed: number };
  blindSpotWarning: void;
  /** The lights were flashed at somebody: how angry that made them, and whether they have had enough and look for a place to stop. */
  provoked: { anger: number; stops: boolean };
  /** Somebody near the player flashes their lights, leans on the horn, comes after the player, or gives up: how far ahead they are, in metres. */
  mood: { mood: Mood; npc: Npc; ahead: number };
  /** The player made room for somebody, who says thank you. */
  letIn: { earned: number };
  /** What happens at a police check. */
  policeCheck: PoliceCheckEvent;
  /** The player helped somebody whose car had broken down. */
  helped: { earned: number };
  /** The police keep the player's car until so many metres are driven in another one. */
  carTaken: { metres: number };
  carBack: void;
  /** Somebody stands beside their car and waits for the player. */
  driverOut: { npc: Npc; behind: boolean };
  /** The driver whom the player called out stays in the car. */
  staysInside: void;
  noRoom: void;
  fightBegins: { foe: Npc };
  fightSwing: { byPlayer: boolean; punch: Move };
  fightBlow: { byPlayer: boolean; blow: Blow };
  policeComes: void;
  fightDecided: { result: FightResult };
  /** Back in the car: what it brought, or cost. */
  fightOver: { result: FightResult; money: number };
}

/** Where a fight takes place: metres along the road, across it, and which side of the road that is on: 1 the right one. */
export interface Ring { s: number; d: number; side: 1 | -1 }
export type DriveListener = { [K in keyof DriveEvents]?: (data: DriveEvents[K]) => void };

/**
 * One drive: the player's car, traffic, signals, lights, speed traps, cities and earnings. It knows
 * nothing about the screen or sound, so it can run on its own in tests. What happens is reported
 * through `listener`, an object whose methods are named after the events.
 */
export class Drive {
  zone: ZoneInfo;
  _wasBraking: boolean;
  _cleanStart: boolean;
  _fineTime: number;
  lastFine: number;
  /** Metres driven that no goal has counted yet, and kilometres since the car last touched something. */
  _driven = 0;
  readonly pay = new TrafficPay();
  _cleanKm = 0;
  /** Metres driven in a lane in this drive, and since the last place, beside all metres since then. */
  _paidMeters = 0;
  _inLane = 0;
  _ownWay = 0;
  /** Seconds since the car was last over the line of the shoulder. */
  _laneTime = 0;
  _onBridge = false;
  /** Where the player came onto the toll road, in metres of the survey. */
  _tollFrom: number | null = null;
  /** What the way up to there cost, for those who turned round on the toll road, and which way they go now. */
  private _tollSoFar = 0;
  private _tollWay = 1;
  /** What the toll road had to do with this start: what the way there costs, which is paid on leaving, or what was paid for the last way on it. */
  tollAtStart: { due: number; paid: number | null } | null = null;
  /** How much traffic the player wants, see `TRAFFIC_LEVELS`. */
  trafficLevel = 1;
  /** How busy the real road is at the moment, in per cent, for the level that follows it. */
  liveIndex = 39;
  /** The same, but without jumps while driving. */
  _live = 39;
  /** Seconds until the next ticket for reckless driving. */
  _ticketPause = 0;
  /** Share of the ordinary grip that a room gives its road. */
  grip = 1;
  readonly flow: Flow = newFlow();
  _seenLevel = 1;
  _flowSeed = 0;
  _nextPlace: number;
  /** The road whose places `_nextPlace` counts. */
  _placesOf: D100Map | null;
  _turn: Turning | null;
  _blindSpotPause: number;
  blindSpot: Readonly<BlindSpot>;
  _flashTime: number;
  _flashGap: number;
  _flashNoticed: number;
  _flashHeld: boolean;
  beamMode: BeamMode;
  nightBeams: 'short' | 'long';
  _signalMoved: boolean;
  _signalStartD: number;
  _signalTime: number;
  blinkOn: boolean;
  signal: Signal;
  _signals: DriverSignals;
  _stepInput: PlayerInput;
  radar = {} as RadarInfo;
  weather: Weather;
  wiperMode: WiperMode;
  input: { throttle: number; brake: number; steer: number; clutch: boolean; handbrake: boolean; horn: boolean; };
  assist: SpeedAssist;
  traffic: HighwayTraffic;
  player: HighwayPlayer;
  /** Whether drivers may quarrel: not where other players are. */
  fights = true;
  /** The fight that goes on, where it is, and who with. The road goes on meanwhile, the player's car stands. */
  fight: Fight | null = null;
  ring: Ring | null = null;
  foe: Npc | null = null;
  /** Whom the player could get out for at the moment. */
  rival: Npc | null = null;
  /** Metres to drive until a fight pays in full again. */
  private _prizeRest = 0;
  /** Seconds until making room for somebody pays again. */
  private _thanksIn = 0;
  private _policeIn = Infinity;
  /** Seconds until the police that somebody has called are on their way. */
  private _calledIn = Infinity;
  readonly stops: PoliceStops;
  /** Seconds the player has been standing beside a broken-down car to help, and whom they have helped. */
  helping = 0;
  private readonly _helped = new Set<number>();
  private _helpedOn = -1;
  private readonly _hazard = {} as HazardInfo;
  listener: DriveListener;
  economy: HighwayEconomy;
  features: RoadFeatures;
  route: CityRouteController;

  constructor(
    route: CityRouteController,
    features: RoadFeatures,
    economy: HighwayEconomy,
    listener: DriveListener = {},
    /** Makes the traffic of this drive repeatable. */
    seed?: number
  ) {
    this.route = route;
    this.features = features;
    this.economy = economy;
    this.listener = listener;
    this._seed = seed;
    this.player = new HighwayPlayer(route, features, economy.getActiveCarSpecs(), economy.getTransmission());
    this.player.setDriveMode(economy.settings.driveMode);
    this.traffic = new HighwayTraffic(route, features, { seed });
    this.traffic.flow = this.flow;
    this.traffic.onOut = (npc) => this._emit('driverOut', { npc, behind: npc.s < this.player.s && npc.s > this.player.s - 40 });
    this.traffic.onMood = (mood, npc) => {
      this._emit('mood', { mood, npc, ahead: npc.s - this.player.s });
      if (mood === 'thanks') this._thank();
    };
    this.assist = new SpeedAssist(this.player, (reason) => this._emit('assist', { reason, assist: this.assist }));
    this.stops = new PoliceStops(this);

    /** What the driver is doing. Steer is -1 (left) to 1 (right). */
    this.input = { throttle: 0, brake: 0, steer: 0, clutch: false, handbrake: false, horn: false };
    this.wiperMode = 'AUTO';
    this.weather = WEATHER_PRESETS[0];
    this._stepInput = { throttle: 0, brake: 0, steer: 0, sensitivity: 1, clutch: false, handbrake: false, cruiseTargetMs: 0, limiterTargetMs: 0 };
    this._signals = { horn: false, highBeams: false, signal: 0 };
    this._resetState();
  }

  _emit<K extends keyof DriveEvents>(type: K, ...data: DriveEvents[K] extends void ? [] : [DriveEvents[K]]) {
    const handler = this.listener[type] as ((data?: DriveEvents[K]) => void) | undefined;
    if (handler) handler.call(this.listener, ...data);
  }

  _resetState() {
    this.assist.reset();
    this.signal = 0; // -1 left, 1 right, 2 hazard lights
    this.blinkOn = false;
    this._signalTime = 0;
    this._signalStartD = 0;
    this._signalMoved = false;

    this.nightBeams = 'short';
    this.beamMode = 'off';
    this._flashHeld = false;
    this._flashTime = 0;
    this._flashGap = 0;
    this._flashNoticed = 0;

    this.blindSpot = NO_BLIND_SPOT;
    this._blindSpotPause = 0;
    this._driven = 0;
    this._cleanKm = 0;
    this._paidMeters = 0;
    this._laneTime = 0;
    this._inLane = this._ownWay = 0;
    this.pay.reset();
    this._onBridge = false;
    this._flowSeed = this.traffic.rng();
    this._ticketPause = 0;
    this._placesOf = null;
    this._nextPlace = 0;
    this._turn = null;
    this.lastFine = 0;
    this._fineTime = 0;
    this._cleanStart = false;
    this._wasBraking = false;
    this.zone = this.route.getZoneInfo(this.player.s);
    this.features.getRadarInfo(this.player.s, this.radar);
    this.helping = 0;
    this._helped.clear();
    this.stops.reset();
  }

  /** Switches the weather, which changes grip, traffic and pay. */
  setWeather(preset: Weather) {
    this.weather = preset;
    this.nightBeams = 'short';
    this._updateBeams();
  }

  /** What the speed traps of the online room are rolled with; null while driving alone, where every drive has its own. */
  roomRadars: number | null = null;
  private _drives = 0;
  private readonly _seed: number | undefined;

  private _rollSeed() {
    return Math.floor((this._seed === undefined ? Math.random() : hash01(this._seed * 7.13 + ++this._drives)) * 2 ** 31);
  }

  /** Starts over, with the engine running if it was a crash that stopped it. */
  restart() {
    const { crashed } = this.player;
    if (crashed) this.player.ignition = 'ON';
    else this.economy.resetCrashStreak();
    this.releaseControls();
    this._leaveRing();
    this.route.radars = { seed: this.roomRadars ?? this._rollSeed(), shared: this.roomRadars !== null };
    this.route.resetRoute();
    this.player.reset();
    this.fitCar();
    this._resetState();
    this._startTolls(crashed);
    this._updateBeams();
    this.economy.resetSession();
    this._seenLevel = this.trafficLevel;
    this._live = this.liveIndex;
    this._updateFlow();
    this.traffic.reset(this.player.s, this.player.getLaneIndex(), this.weather);
  }

  /** Makes the car what the garage says it is, gearbox included. */
  fitCar() {
    const { player, economy } = this, mode = economy.getTransmission();
    player.applyCarSpecs(economy.getActiveCarSpecs());
    if (player.transmissionMode !== mode) player.setTransmissionMode(mode);
  }

  /** Puts the player in the car that is now active, in good condition. */
  changeCar() {
    this.player.damage = 0;
    // Someone who stands has got out of the other car and into this one
    if (this.player.speedKmh < 4) this.player.stall();
    this.fitCar();
    const { player, traffic } = this;
    // The new car may be larger. Take away anything it would now overlap
    for (let i = traffic.vehicles.length - 1; i >= 0; i--) {
      const npc = traffic.vehicles[i];
      const near = Math.abs(npc.s - player.s) < (player.length + npc.length) * 0.5 + 4.5;
      if (near && Math.abs(npc.d - player.d) < (player.width + npc.width) * 0.5 + 0.9) traffic.removeNPCAt(i);
    }
  }

  /** Changes who shifts: the car, the driver with paddles, or the driver with a stick and a clutch. Refused if the room wants it otherwise. */
  setTransmission(mode: TransmissionMode) {
    if (!this.economy.setTransmission(mode)) return false;
    this.fitCar();
    return true;
  }

  setDriveMode(mode: DriveMode) {
    this.economy.changeSetting('driveMode', mode);
    this.player.setDriveMode(mode);
  }

  // --- Driver controls ----------------------------------------------------------------------

  releaseControls() {
    Object.assign(this.input, { throttle: 0, brake: 0, steer: 0, clutch: false, handbrake: false, horn: false });
    this._flashHeld = false;
    this._flashTime = 0;
    this._flashGap = 0;
    this._flashNoticed = 0;
  }

  /** Starts the engine, or stops it. */
  turnKey() {
    this._emit('key', { turn: this.player.turnKey() });
  }

  /** Returns false when the gearbox shifts by itself. */
  shift(dir: number) {
    if (this.player.transmissionMode === 'AUTO') return false;
    if (dir > 0) this.player.shiftUp(this.input.clutch);
    else this.player.shiftDown(this.input.clutch);
    return true;
  }

  /** Moves the stick of a manual to a gear: -1 for reverse, 0 for neutral. Returns whether it is in that gear now. */
  putInGear(gear: number) {
    return this.player.putInGear(gear, this.input.clutch);
  }

  /** Turns a signal on, or off if it already is. */
  toggleSignal(signal: Signal) {
    if (this.signal === signal) {
      this.signal = 0;
      this.blinkOn = false;
      return;
    }
    this.signal = signal;
    this.blinkOn = true;
    this._signalTime = 0;
    this._signalStartD = this.player.d;
    this._signalMoved = false;
    this._emit('blinker', { on: true });
  }

  /** At night, switches between low and high beam. By day, flashes the lights while held. */
  pressHeadlights() {
    if (this.weather.isNight) {
      this.nightBeams = this.nightBeams === 'short' ? 'long' : 'short';
    } else {
      if (this.beamMode === 'long') this._flashGap = LIGHT_GAP_SECONDS;
      this._flashHeld = true;
      this._flashTime = LIGHT_FLASH_SECONDS + this._flashGap;
      this._flashNoticed = FLASH_NOTICED_SECONDS;
    }
    this._updateBeams();
    if (this.fights && !this.player.crashed && (!this.weather.isNight || this.nightBeams === 'long')) {
      const npc = this.traffic.provoke();
      if (npc) this._emit('provoked', { anger: npc.anger, stops: npc.feud !== '' });
    }
    this._emit('headlights', { long: !this.weather.isNight || this.beamMode === 'long', isNight: this.weather.isNight });
  }

  releaseHeadlights() {
    this._flashHeld = false;
  }

  cycleWipers() {
    this.wiperMode = WIPER_MODES[(WIPER_MODES.indexOf(this.wiperMode) + 1) % WIPER_MODES.length];
    return this.wiperMode;
  }

  // --- Fights -------------------------------------------------------------------------------

  /** The player gets out of the car, to whoever waits outside, or to call a driver who stands beside. Gives whether there is anybody. */
  getOut() {
    const { rival: foe, traffic } = this;
    if (!foe || this.fight) return false;
    if (!traffic.callOut(foe)) {
      this.rival = null;
      this._emit('staysInside');
      return true;
    }
    const ring = this._findRing(foe);
    if (!ring) {
      this._emit('noRoom');
      return true;
    }
    const { player } = this;
    this.assist.reset();
    this.releaseControls();
    player.rest();
    this.ring = traffic.ring = ring;
    this.foe = foe;
    this.rival = null;
    this._policeIn = Infinity;
    this._calledIn = traffic.rng() < SOMEBODY_CALLS ? CALL_SECONDS[0] + traffic.rng() * (CALL_SECONDS[1] - CALL_SECONDS[0]) : Infinity;
    this.fight = new Fight(foe.temper, traffic.rng, {
      swing: (byPlayer, punch) => this._emit('fightSwing', { byPlayer, punch }),
      blow: (byPlayer, blow) => this._emit('fightBlow', { byPlayer, blow }),
      decided: (result) => this._emit('fightDecided', { result })
    });
    this._emit('fightBegins', { foe });
    return true;
  }

  /** The nearest place beside the road with room for two, and nothing of ours in front of it. */
  private _findRing(foe: Npc): Ring | null {
    const { player, route, traffic } = this;
    const waits = foe.feud === 'out', from = waits ? foe.s + foe.length / 2 + 3.3 : (foe.s + player.s) / 2;
    for (const side of waits || foe.d > 0 ? [1, -1] as const : [-1, 1] as const) {
      for (let k = 0; k < 70; k++) {
        const s = from + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
        const { minD, maxD, shoulderLeftD, shoulderRightD } = route.getRoadBounds(s);
        const d = side > 0 ? Math.max((shoulderRightD + maxD) / 2, maxD - 1.3) : Math.min((shoulderLeftD + minD) / 2, minD + 1.3);
        // On a narrow ramp there is nowhere to look on from
        if (route.gateNear(s, 120) || (side > 0 && route.stopNear(s, 20)) || (side > 0 ? d - minD : maxD - d) < RING.from) continue;
        const before = (d - player.d) * side, hides = before > 0.7 && before < RING.from + 1.4 && Math.abs(player.s - s) < player.length / 2 + 2.3;
        if (!hides && traffic.isFree(s, d, RING.length, RING.width)) return { s, d, side };
      }
    }
    return null;
  }

  private _stepFight(dt: number, fight: Fight) {
    const { player, traffic, weather, foe, ring } = this;
    // Both cars stay where they are
    if (foe) {
      foe.wreck = Math.max(foe.wreck, 0.5);
      if (foe.feud) foe.feudTime = 0;
    }
    traffic.step(dt, player, weather, QUIET);
    fight.step(dt);
    if (fight.phase === 'on') {
      this._calledIn -= dt;
      if (this._calledIn <= 0) this._calledIn = traffic.callPolice() ? Infinity : 2;
      const police = this._policeIn === Infinity ? traffic.policeNear(ring!.s, POLICE_SEE_FIGHT, POLICE_SEE_FIGHT) : null;
      if (police) {
        this._policeIn = POLICE_COME_SECONDS;
        traffic.alertPolice(police, 10);
        if (police !== 'patrol') police.shaken = Math.max(police.shaken, 7);
        this._emit('policeComes');
      }
      this._policeIn -= dt;
      if (this._policeIn <= 0) fight.breakUp();
    }
    if (fight.phase === 'done') this._endFight(fight.result!);
  }

  /** Somebody was let in, which pays a little, but not over and over. */
  private _thank() {
    if (this._thanksIn > 0 || !this.paid) return;
    this._thanksIn = THANKS_PAUSE_SECONDS;
    this._emit('letIn', { earned: this.economy.awardCourtesy(THANKS * this.pay.share) });
    this._count('courtesy');
  }

  private _endFight(result: FightResult) {
    const { economy, foe, traffic } = this;
    let money: number;
    if (result === 'won') {
      const share = Math.max(PRIZE_LEAST, 1 - this._prizeRest / PRIZE_METRES);
      money = economy.winFight(Math.round((PRIZE * share) / 10) * 10);
      this._prizeRest = Math.min(PRIZE_METRES, this._prizeRest + PRIZE_METRES / 2);
    } else if (result === 'lost') money = economy.loseFight(LOST_MONEY);
    else money = this._fine(FIGHT_FINE);
    if (foe && traffic.vehicles.includes(foe)) {
      if (result === 'won' && foe.feud) {
        foe.feud = 'beaten';
        foe.feudTime = 0;
      } else traffic.endQuarrel(foe);
    }
    this._leaveRing();
    this._emit('fightOver', { result, money });
    if (result === 'police') this._emit('carTaken', { metres: economy.holdCar() });
  }

  /** Takes a fine, and shows it for a moment. */
  _fine(amount: number) {
    const { ticket } = this.economy.applyFine(amount);
    this.lastFine = ticket;
    this._fineTime = FINE_SHOWN_SECONDS;
    return ticket;
  }

  /** Whoever stops beside a broken-down car helps its driver. */
  private _help(dt: number) {
    const { player, features, route, traffic } = this;
    if (!this.fights || player.crashed || Math.abs(player.speed) > 0.5 || this.stops.holds || traffic.laneAt(player.d) !== SHOULDER) {
      this.helping = 0;
      return;
    }
    if (this._helpedOn !== route.version) {
      this._helpedOn = route.version;
      this._helped.clear();
    }
    const { slot, hazardS } = features.getShoulderHazardInfo(player.s - HELP_METRES, this._hazard);
    if (!features.isStranded(slot) || this._helped.has(slot) || Math.abs(hazardS - player.s) > HELP_METRES) {
      this.helping = 0;
      return;
    }
    this.helping += dt;
    if (this.helping < HELP_SECONDS) return;
    this.helping = 0;
    this._helped.add(slot);
    this._emit('helped', { earned: this.economy.awardCourtesy(HELP_MONEY) });
    this._count('helper', 1, true);
  }

  /** Whether the driver of a broken-down car still waits for somebody. */
  needsHelp(slot: number) {
    return this.features.isStranded(slot) && !(this._helpedOn === this.route.version && this._helped.has(slot));
  }

  private _leaveRing() {
    this.fight = this.ring = this.foe = this.rival = this.traffic.ring = null;
  }

  // --- Simulation ---------------------------------------------------------------------------

  /** How busy the road is here. A level that was just chosen shows at once, at some distance. */
  _updateFlow() {
    const { traffic, trafficLevel } = this;
    this._live = trafficLevel === this._seenLevel ? this._live + clamp(this.liveIndex - this._live, -0.01, 0.01) : this.liveIndex;
    flowAt(this.player.s, trafficLevel, this._flowSeed, this.route.map, this.flow, this._live);
    traffic.on = trafficLevel >= 0;
    if (trafficLevel === this._seenLevel) return;
    this._seenLevel = trafficLevel;
    traffic.refill();
  }

  _updateBeams() {
    if (this.player.crashed) this.beamMode = 'off';
    else if (this.weather.isNight) this.beamMode = this.nightBeams;
    else this.beamMode = this._flashGap <= 0 && (this._flashHeld || this._flashTime > 0) ? 'long' : 'off';
  }

  _updateSignal(dt: number) {
    if (this.signal === 0) return;
    const { player } = this;
    this._signalTime += dt;
    if (this.signal !== 2) {
      if (Math.abs(player.d - this._signalStartD) > LANE / 2) this._signalMoved = true;
      // Cancel once the car has changed lanes and straightened up
      if (this._signalMoved && Math.abs(player.steer) < 0.12 && Math.abs(player.yawRel) < 0.025) {
        this.signal = 0;
        this.blinkOn = false;
        return;
      }
    }
    const on = Math.floor(this._signalTime * BLINKS_PER_SECOND) % 2 === 0;
    if (on !== this.blinkOn) {
      this.blinkOn = on;
      this._emit('blinker', { on });
    }
  }

  /** Advances the drive by one fixed time step. */
  step(dt: number) {
    const { player, traffic, economy, assist, input, weather } = this;
    if (this.fight) {
      this._stepFight(dt, this.fight);
      return;
    }
    this.rival = this.fights && !this.stops.holds && !player.crashed && Math.abs(player.speed) < 0.3 ? traffic.rivalNear(player) : null;
    this._flashTime = Math.max(0, this._flashTime - dt);
    this._flashGap = Math.max(0, this._flashGap - dt);
    this._flashNoticed = Math.max(0, this._flashNoticed - dt);
    this._ticketPause = Math.max(0, this._ticketPause - dt);
    this._thanksIn = Math.max(0, this._thanksIn - dt);
    traffic.peace = !this.fights;
    this._updateBeams();
    if (!this._cleanStart && player.distanceMeters >= CLEAN_START_METERS) {
      this._cleanStart = true;
      economy.resetCrashStreak();
    }
    this._updateSignal(dt);

    const braking = input.brake > 0 || input.handbrake;
    if (braking && !this._wasBraking && assist.mode === 'cruise') assist.turnOff('braked');
    this._wasBraking = braking;
    assist.followLimit(this.radar.limitKmh);

    const { city } = this.zone;
    this._updateFlow();
    const { pay } = this;
    pay.step(dt, player.s, traffic);
    const place = weather.weatherMult * (city ? city.cashMult : 1), payMult = place * pay.share;

    const stepInput = this._stepInput;
    stepInput.throttle = input.throttle;
    stepInput.brake = input.brake;
    stepInput.steer = input.steer;
    stepInput.sensitivity = economy.settings.steering;
    stepInput.clutch = input.clutch;
    stepInput.handbrake = input.handbrake;
    stepInput.cruiseTargetMs = assist.cruiseMs;
    stepInput.limiterTargetMs = assist.limiterMs;
    const signals = this._signals;
    signals.horn = input.horn;
    signals.highBeams = this.beamMode === 'long' || (this._flashNoticed > 0 && !this.player.crashed);
    signals.signal = this.signal;

    const startS = player.s;
    const startMeters = player.distanceMeters;
    const events = player.step(dt, stepInput, traffic, weather.grip * this.grip);
    if (player.damageScale === 0) player.damage = 0;
    traffic.step(dt, player, weather, signals);
    for (let i = 0; i < events.length; i++) this._handlePlayerEvent(events[i], payMult);

    const meters = player.distanceMeters - startMeters;
    this.stops.step(dt, meters);
    this._help(dt);
    if (meters > 0) {
      if (economy.driveLoaner(meters)) this._emit('carBack');
      const inLane = player.overLine < OVER_LINE;
      this._laneTime = inLane ? this._laneTime + dt : 0;
      this._prizeRest = Math.max(0, this._prizeRest - meters);
      economy.awardDistance(meters, player.speedKmh, !inLane, payMult, pay.forTime(meters, player.speedKmh) * place);
      this._ownWay += meters;
      if (inLane) {
        this._inLane += meters;
        this._driven += meters;
        this._paidMeters += meters;
      }
      if (this._driven >= GOAL_METRES && this.paid) this._countDriven();
    }

    if (!player.crashed) this._followRoute();
    this.zone = this.route.getZoneInfo(player.s);
    this.features.getRadarInfo(player.s, this.radar);

    if (player.shoulderTime > 0.6 && assist.mode === 'cruise') assist.turnOff('shoulder');
    // Time with the police, or for somebody who needs help, is no fault
    if (player.shoulderTime > 1 && !this.stops.holds && this.stops.phase !== 'waved' && this.helping === 0) economy.decayStreak(0.25 * dt);

    if (this._fineTime > 0) {
      this._fineTime -= dt;
      if (this._fineTime <= 0) this.lastFine = 0;
    }
    if (player.crashed) {
      this.blindSpot = NO_BLIND_SPOT;
    } else {
      this._checkRadars(startS);
      this._checkTolls(startS);
      this._warnAboutBlindSpot(dt);
    }
  }

  /** Nothing pays on the shoulder, and no pass does until the car has been back in a lane for a while. */
  get paid() {
    return this._laneTime >= BACK_IN_LANE_SECONDS;
  }

  /** What a place pays: as much of it as was driven in a lane since the last one. */
  _shareOfWay() {
    const share = this._ownWay > 0 ? this._inLane / this._ownWay : 1;
    this._inLane = this._ownWay = 0;
    return share * this.pay.share;
  }

  _count(id: GoalId, amount?: number, anywhere = false) {
    if (!this.paid && !anywhere) return;
    const done = this.economy.countGoal(id, amount);
    if (done) this._emit('goal', done);
  }

  /** What the last stretch of road counts for. */
  _countDriven() {
    const { player, weather } = this, km = this._driven / 1000;
    this._driven = 0;
    this._cleanKm += km;
    if (this._paidMeters >= DAILY_METRES) {
      const daily = this.economy.claimDay(dayOf(new Date()));
      if (daily) this._emit('daily', daily);
    }
    this._count('distance', km);
    if (weather.isNight) this._count('night', km);
    if (weather.precip !== 'none') this._count('weather', km);
    if (player.transmissionMode === 'MANUAL') this._count('manual', km);
    // The longest way without a touch, not all of them together
    const { have } = this.economy.state.goals.clean;
    if (this._cleanKm > have) this._count('clean', this._cleanKm - have);
    if (!player.crashed) this._count('speed', Math.floor(player.speedKmh));
  }

  _handlePlayerEvent(event: PlayerEvent, payMult: number) {
    const { economy } = this;
    switch (event.type) {
      case 'clean_pass': {
        if (event.isClose) this.traffic.startle(event.npc);
        if (!this.paid) break;
        payMult *= this.pay.takePass();
        let earned = economy.awardCleanPass(event.relSpeedKmh, event.isClose, payMult);
        if (event.slipstream) earned += economy.awardSlipstreamBonus(payMult);
        this._count('passes');
        if (event.isClose) this._count('close');
        if (event.slipstream) this._count('slipstream');
        this._emit('pass', {
          earned,
          slipstream: event.slipstream,
          isClose: event.isClose,
          intensity: clamp(event.relSpeedKmh / 100, 0.35, 1)
        });
        break;
      }
      case 'thread_needle':
        if (!this.paid) break;
        this._emit('threadNeedle', { earned: economy.awardThreadNeedle(payMult * this.pay.takePass()) });
        this._count('thread');
        break;
      case 'minor':
        this._cleanKm = 0;
        economy.onCollision();
        this._emit('contact', event);
        this._answerToPolice(event);
        break;
      case 'crash':
        this._cleanKm = 0;
        this.assist.reset();
        this.releaseControls();
        this._updateBeams();
        this._answerToPolice(event);
        this._emit('crash', { intensity: event.intensity, unlockedCar: economy.recordCrash().unlockedCar });
        break;
      case 'shift_denied':
        this._emit('shiftDenied', event);
        break;
      case 'shift_grind':
        this._emit('shiftGrind', event);
        break;
      case 'turbo_bov':
        this._emit('turboRelease', event);
        break;
      case 'shift':
        this._emit('shift', event);
        break;
      case 'backfire':
        this._emit('backfire', event);
        break;
      case 'barrier':
        this._cleanKm = 0;
        this._emit('barrier', event);
        if (event.intensity >= BARRIER_WORTH_A_TICKET) this._answerToPolice();
        break;
    }
  }

  /** A ticket for hitting something in sight of the police: one for everything that happens in a short while. */
  _answerToPolice(hit?: CollisionEvent) {
    const { player, traffic } = this;
    const npc = hit?.npc;
    const hitPolice = npc?.typeKey === 'police' || hit?.patrol === true;
    if (!hitPolice && hit) {
      if (hit.type === 'minor' && hit.impactMs < WORTH_A_TICKET_MS) return;
      // Someone ran into the player
      if (npc && npc.s < player.s - (npc.length + player.length) * 0.4) return;
    }
    const police = npc && hitPolice ? npc : traffic.policeNear(player.s, POLICE_SEE_BACK, POLICE_SEE_AHEAD);
    if (!police) return;
    const pause = this._ticketPause;
    this._ticketPause = Math.max(pause, pause > 0 ? 3 : TICKET_PAUSE_SECONDS);
    if (pause > 0) return;
    traffic.alertPolice(police);
    const amount = Math.round((900 + clamp(player.speedKmh, 0, 300) * 5) / 50) * 50;
    this._emit('recklessFine', { ticket: this._fine(hitPolice ? amount * 2 : amount), hitPolice });
  }

  _followRoute() {
    const { player, economy } = this;
    const { map } = this.route;
    if (map) {
      if (map !== this._placesOf) {
        this._placesOf = map;
        this._nextPlace = map.nextPlace(player.s);
      }
      const place = map.places[this._nextPlace];
      if (place && player.s >= place.s) {
        this._nextPlace++;
        this._emit('placeReached', { name: place.name, bonus: economy.awardPlace(this._shareOfWay()) });
        this._count('places');
      }
      const turn = map.turnAt(player.s);
      if (turn && turn !== this._turn && !turn.over) {
        this._emit('turning', { towards: turn.towards, joins: turn.joins });
        if (!turn.joins) this._count('ends');
      }
      this._turn = turn;
      const bridge = map.meta.bosphorus, onBridge = !!bridge && player.s > bridge[0] && player.s < bridge[1];
      if (this._onBridge && bridge && player.s >= bridge[1]) this._count('bridge');
      this._onBridge = onBridge;
    }
    const parting = this.route.checkExitCommit(player.s, player.d);
    if (parting) {
      player.changeRoad(parting.split, parting.s);
      this.traffic.changeRoad(parting, player);
    }
    for (const { type, city } of this.route.consumeRouteEvents(player.s)) {
      if (type === 'link') {
        this._emit('link', { city });
        if (map?.raw.motorway && city.id === 'akyazi') this._count('loop');
      }
      else if (type === 'city_enter') this._emit('cityEnter', { city, bonus: economy.awardCityArrival(this._shareOfWay()) });
      else if (type === 'city_complete') this._emit('cityComplete', { city, bonus: economy.awardCityComplete(this._shareOfWay()) });
    }
  }

  get overLimit() {
    return this.player.speedKmh > this.radar.limitKmh + RADAR_TOLERANCE_KMH;
  }

  /** Speed traps the car went past since `fromS`. */
  _checkRadars(fromS: number) {
    const { player } = this;
    for (const { s, limitKmh, trap } of this.features.radarSites(fromS, player.s)) {
      if (!trap) continue;
      this.stops.since = 0;
      const { speedKmh } = player;
      if (speedKmh > limitKmh + RADAR_TOLERANCE_KMH) {
        const over = Math.round(speedKmh - limitKmh);
        const ticket = this._fine(Math.min(2500, 120 + Math.round(over / 10) * 65));
        this._emit('radarFine', { s, ticket, speedKmh, limitKmh });
      } else {
        this._emit('radarPass', { speedKmh, limitKmh });
        this._count('cameras');
      }
    }
  }

  /**
   * Nobody gets around the toll by starting somewhere else. Whoever starts on the toll road owes the way there from its first gate, as if they
   * had driven it, and whoever leaves it by starting elsewhere pays what the way so far costs.
   */
  private _startTolls(crashed: boolean) {
    const { economy, route, player } = this, place = route.map?.where(player.s), { state } = economy;
    let owed = state.toll;
    this.tollAtStart = null;
    if (place?.raw.motorway && isTolled(place.s)) {
      // What has to be driven once more after a crash costs nothing more
      if (crashed && this._tollFrom !== null && this._tollWay === place.way) owed = Math.min(owed, this._tollSoFar + tollBetween(this._tollFrom, place.s));
      // Where a room starts is not everybody's own choice
      if (this.roomRadars === null) owed = Math.max(owed, tollUpTo(place.s, place.way));
      this._tollFrom = place.s;
      this._tollWay = place.way;
      if (owed > 0) this.tollAtStart = { due: owed, paid: null };
    } else {
      if (owed > 0) this.tollAtStart = { due: owed, paid: economy.payToll(owed) };
      this._tollFrom = null;
      owed = 0;
    }
    this._tollSoFar = state.toll = owed;
  }

  /** Gates the car went through since `fromS`. */
  _checkTolls(fromS: number) {
    const { player, economy } = this, { map } = this.route;
    if (!map?.tolls.length) return;
    const { raw, way, s: at } = map.where(player.s);
    if (this._tollFrom === null && raw.motorway && isTolled(at)) this._tollFrom = at;
    if (way !== this._tollWay && this._tollFrom !== null && raw.motorway) {
      this._tollSoFar += tollBetween(this._tollFrom, at);
      this._tollFrom = at;
    }
    this._tollWay = way;
    for (const { name, s, entry } of map.tolls) {
      // The front of the car is what gets there first
      const there = s + BARRIER - player.length / 2;
      if (fromS >= there || player.s < there) continue;
      const broken = player.speedKmh > BARRIER_KMH ? economy.applyFine(BARRIER_COST).ticket : 0;
      const gate = way * (s - map.shift(true, way));
      const due = entry || this._tollFrom === null ? 0 : this._tollSoFar + tollBetween(this._tollFrom, gate);
      this._tollSoFar = 0;
      this._tollFrom = entry ? gate : null;
      if (broken) this._count('barrier', Math.round(flightOf(BARRIER_UP, player.speed)));
      else this._count('tolls');
      economy.state.toll = 0;
      this._emit('toll', { name, entry, due, paid: economy.payToll(due), broken, d: player.d, speed: player.speed });
    }
    economy.state.toll = this._tollFrom !== null && raw.motorway ? this._tollSoFar + tollBetween(this._tollFrom, at) : 0;
  }

  _warnAboutBlindSpot(dt: number) {
    this._blindSpotPause = Math.max(0, this._blindSpotPause - dt);
    this.blindSpot = this.traffic.getBlindSpotState(this.player);
    const { left, right } = this.blindSpot;
    const conflict = (this.signal === -1 && left) || (this.signal === 1 && right);
    if (!conflict || this._blindSpotPause > 0) return;
    this._blindSpotPause = 0.95;
    this._emit('blindSpotWarning');
  }
}

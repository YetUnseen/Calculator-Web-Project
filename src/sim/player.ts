import { besideIsland } from './busStops';
import { besideGate } from './tolls';
import { LANE } from '../core/lanes';
import { clamp, lerp } from '../core/math';
import type { EngineTone } from '../data/cars';
import type { EngineCurve } from '../data/chassis';
import { DRIVE_MODE_TUNING, type DriveMode, type DriveModeTuning } from '../data/driveModes';
import type { RoadFeatures } from './roadFeatures';
import type { CityRouteController } from './route';
import type { Split } from './split';
import type {
  CollisionEvent, CarSpecs, HazardInfo, KeyTurn, Npc, PlayerEvent, PlayerInput, RadarInfo, RoadBounds, ShiftEvent, ShiftProblem,
  TransmissionMode
} from './types';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import { ENGINES, estimateMass } from '../data/chassis';
import { TRANSMISSION_MODES } from '../save/saveData';
import { Chassis } from './Chassis';
import { PATROL_D, type HighwayTraffic } from './traffic';

const IDLE_RPM_NORM = 820 / 7000;
const MAX_REVERSE_MS = 22 / 3.6;
const GEAR_RATIOS_BY_COUNT: Record<number, number[]> = {
  6: [0.22, 0.37, 0.54, 0.72, 0.88, 1.04],
  7: [0.19, 0.32, 0.46, 0.61, 0.75, 0.89, 1.04],
  8: [0.17, 0.28, 0.40, 0.53, 0.66, 0.78, 0.90, 1.04]
};

const ROLLING_RESISTANCE = 0.16;
const SHOULDER_RESISTANCE = 0.95;
/** How long the starter turns: an engine, the big diesel, and an electric car, which only wakes up. */
const STARTER_SECONDS = 0.8, DIESEL_STARTER_SECONDS = 1.6, ELECTRIC_WAKE_SECONDS = 0.25;
/** Lowest engine speed while pulling away: the clutch slips until the wheels catch up. */
const LAUNCH_RPM_NORM = 0.40;
const HANDBRAKE_PULL_SECONDS = 0.1;
const HANDBRAKE_DROP_SECONDS = 0.16;
const EXPANSION_JOINT_SPACING = 36;
/** How much of a blow comes back: cars crumple rather than bounce. */
const CAR_BOUNCE = 0.12;
const BARRIER_BOUNCE = 0.18;
const BARRIER_FRICTION = 0.32;

const place = { u: 0, d: 0 };

/** Values the camera and car model are drawn from, blended between simulation steps. */
const VIEW_FIELDS = [
  's', 'd', 'speed', 'accel', 'steer', 'yawRel', 'slipAngle', 'frontWheelAngle', 'pitch', 'roll',
  'heaveY', 'camSurgeZ', 'course'
] as const;

export type PlayerView = Record<(typeof VIEW_FIELDS)[number], number>;

/** How much of a blow reaches the car. Lower is tougher: less damage, and harder hits before it is wrecked. */
const FRAGILITY = 0.5;

/** The player's car: engine, gearbox, steering, grip, damage and collisions. */
export class HighwayPlayer {
  _lastThrottle: number;
  lastCrashReason: string;
  _needleCooldown: number;
  _lastHazardHitSlot: number;
  _lastRadarHit: number;
  barrierCooldown: number;
  crashed: boolean;
  collisionCount: number;
  damage: number;
  topSpeedKmh: number;
  elapsedSeconds: number;
  distanceMeters: number;
  shoulderTime: number;
  onShoulder: boolean;
  /** How far the side of the car reaches over the line of the shoulder, in metres; below 0 it stays inside. */
  overLine: number;
  braking: boolean;
  /** Where the handbrake lever is, 0 down to 1 pulled up. */
  handbrake: number;
  shiftPrompt: number;
  hitRevLimiter: boolean;
  _recentSlipstream: number;
  slipstream: number;
  _pendingShiftEvent: ShiftEvent | ShiftProblem | null;
  _backfireCooldown: number;
  bovCooldown: number;
  _prevThrottle: number;
  turboBoost: number;
  camSurgeZ: number;
  shiftPitchVel: number;
  shiftPitchSpring: number;
  paddleAnimDir: number;
  paddleAnimTimer: number;
  rpmBlipTimer: number;
  reverseHoldTimer: number;
  shiftDir: number;
  shiftKickMag: number;
  rpmNorm: number;
  rpm: number;
  _rearBump: number;
  _rearBumpTimer: number;
  _bumpPitchVel: number;
  _bumpPitch: number;
  _prevShoulder: boolean;
  _heaveVel: number;
  heaveY: number;
  bankAngle: number;
  roll: number;
  pitch: number;
  lateralSlip: number;
  slipAngle: number;
  frontWheelAngle: number;
  yawRate: number;
  yawRel: number;
  steer: number;
  course: number;
  accel: number;
  d: number;
  s: number;
  speed: number;
  _prevClutch: boolean;
  clutchPressed: boolean;
  pendingClutchBite: boolean;
  pendingSitBack: boolean;
  shiftKickTimer: number;
  shiftCutTimer: number;
  shiftTimer: number;
  airResistance: number;
  power: number;
  gear: number;
  engine: EngineCurve;
  isBigRig: boolean;
  hornType: string;
  exhaustLevel: number;
  highRpmBoost: number;
  steerResponseMult: number;
  rollStiffness: number;
  turboSpoolMult: number;
  turboLevel: number;
  engineTone: EngineTone;
  damageResist: number;
  /** What a room makes of damage: 0 for none, 1 as usual. Counts from the next `applyCarSpecs()`. */
  damageScale = 1;
  shiftTimeMult: number;
  gearCount: number;
  weatherGripMult: number;
  gripMult: number;
  brakeWeatherBonus: number;
  brakePower: number;
  accelPower: number;
  maxSpeedMs: number;
  width: number;
  length: number;
  archetype: ArchetypeId;
  _road: { curvature: number; bank: number; left: number; right: number; };
  chassis: Chassis;
  view = {} as PlayerView;
  _previous = {} as PlayerView;
  _blow: { along: number; npcAlong: number; };
  _hazard = {} as HazardInfo;
  _radar = {} as RadarInfo;
  _bounds = {} as RoadBounds;
  _events: PlayerEvent[];
  transmissionMode: TransmissionMode;
  /** A crash stops it. Starting again at another place does not. */
  ignition: 'OFF' | 'STARTING' | 'ON' = 'ON';
  /** Seconds since the engine started. */
  engineOnFor = 60;
  private _starterLeft = 0;
  /** The brake that was held for the key must not put the car in reverse. */
  private _keyBrake = false;
  driveMode: DriveMode = 'NORMAL';
  _mode: DriveModeTuning = DRIVE_MODE_TUNING.NORMAL;
  _specs: CarSpecs;
  /** Where the engine thinks the pedal is. */
  _pedal = 0;
  features: RoadFeatures;
  route: CityRouteController;

  /**
   * @param {CityRouteController} route
   * @param {RoadFeatures} features
   * @param {object} specs from HighwayEconomy.getCarSpecs()
   * @param {string} [transmissionMode]
   */
  constructor(
    route: CityRouteController,
    features: RoadFeatures,
    specs: CarSpecs,
    transmissionMode: TransmissionMode = 'AUTO'
  ) {
    this.route = route;
    this.features = features;
    this.transmissionMode = transmissionMode;
    this._events = [];
    this._blow = { along: 0, npcAlong: 0 };
    this.chassis = new Chassis();
    this._road = { curvature: 0, bank: 0, left: 0, right: 0 };
    this.applyCarSpecs(specs);
    this.reset();
  }

  applyCarSpecs(specs: CarSpecs) {
    const { length, width } = ARCHETYPES[specs.archetype];
    this._specs = specs;
    this.archetype = specs.archetype;
    this.length = length;
    this.width = width;
    this.maxSpeedMs = specs.maxSpeedMs;
    this.accelPower = specs.accelPower;
    this.brakePower = specs.brakePower;
    this.brakeWeatherBonus = specs.brakeWeatherBonus;
    this.gripMult = specs.gripMult;
    this.weatherGripMult = specs.weatherGripMult;
    this.gearCount = specs.gearCount;
    this.shiftTimeMult = specs.shiftTimeMult;
    this.damageResist = specs.damageResist * FRAGILITY * this.damageScale;
    this.engineTone = specs.engineTone;
    this.turboLevel = specs.turboLevel;
    this.turboSpoolMult = specs.turboSpoolMult;
    this.rollStiffness = specs.rollStiffness;
    this.steerResponseMult = specs.steerResponseMult;
    this.highRpmBoost = specs.highRpmBoost;
    this.exhaustLevel = specs.exhaustLevel;
    this.hornType = specs.hornType;
    this.isBigRig = specs.archetype === 'big_rig';
    this.engine = ENGINES[specs.engineTone];
    this.chassis.setSpecs(specs, length, width);
    this._tuneEngine(specs.zeroTo100Sec * (1 - 0.04 * Math.min(1, specs.turboLevel)));
    if (this.gear > this.gearCount) this.gear = this.gearCount;
    this.setDriveMode(this.driveMode);
  }

  /** The garage's figures are those of the normal mode, so the engine is tuned before this. */
  setDriveMode(id: DriveMode) {
    const mode = DRIVE_MODE_TUNING[id], { _specs: specs } = this;
    this.driveMode = id;
    this._mode = mode;
    this.shiftTimeMult = specs.shiftTimeMult * mode.shiftTime;
    this.rollStiffness = specs.rollStiffness * mode.springs;
    this.steerResponseMult = specs.steerResponseMult * mode.steering;
    this.exhaustLevel = specs.exhaustLevel + mode.noise;
    this.chassis.setMode(mode);
  }

  /** Air resistance per (m/s)^2 that makes the engine run out of breath at the car's top speed. */
  _airResistance(power: number) {
    const ratios = GEAR_RATIOS_BY_COUNT[this.gearCount];
    const topRatio = ratios[ratios.length - 1];
    const rpmNorm = IDLE_RPM_NORM + (1 - IDLE_RPM_NORM) / topRatio;
    const pull = power * this._torqueAt(rpmNorm) / topRatio;
    return Math.max(0.00012, (pull - ROLLING_RESISTANCE) / (this.maxSpeedMs * this.maxSpeedMs));
  }

  /** Share of the engine's peak torque at this engine speed. */
  _torqueAt(rpmNorm: number) {
    const { low, peak, end } = this.engine;
    let torque;
    if (rpmNorm < peak) {
      torque = low + (1 - low) * Math.sin(clamp((rpmNorm - 0.1) / (peak - 0.1), 0, 1) * Math.PI / 2);
    } else {
      const over = (rpmNorm - peak) / (1 - peak);
      torque = Math.max(0, 1 - (1 - end) * over * over);
    }
    return rpmNorm > 0.65 ? torque * this.highRpmBoost : torque;
  }

  /** Finds the engine power that gives the car the 0-100 km/h time shown in the garage. */
  _tuneEngine(zeroTo100Sec: number) {
    let low = 0.3;
    let high = 8;
    for (let i = 0; i < 14; i++) {
      const power = (low + high) / 2;
      if (this._timeTo100(power) > zeroTo100Sec) low = power;
      else high = power;
    }
    this.power = high;
    this.airResistance = this._airResistance(high);
  }

  _timeTo100(power: number) {
    const grip = this.chassis.launchLimit(1) * 0.97;
    const air = this._airResistance(power);
    const dt = 0.02;
    const ratios = GEAR_RATIOS_BY_COUNT[this.gearCount];
    let gear = 0;
    let v = 0;
    let time = 0;
    while (v < 27.78 && time < 40) {
      const rpmNorm = IDLE_RPM_NORM + v / (this.maxSpeedMs * ratios[gear]) * (1 - IDLE_RPM_NORM);
      if (rpmNorm > 0.91 && gear < ratios.length - 1) {
        gear++;
        time += 0.15 * this.shiftTimeMult;
        continue;
      }
      const pull = power * this._torqueAt(Math.max(LAUNCH_RPM_NORM, rpmNorm)) / ratios[gear];
      v += (Math.min(grip, pull) - ROLLING_RESISTANCE - air * v * v) * dt;
      time += dt;
    }
    return time;
  }

  /** Fills `view` with the car as it was `alpha` of the way through the latest step. */
  updateView(alpha: number) {
    for (let i = 0; i < VIEW_FIELDS.length; i++) {
      const field = VIEW_FIELDS[i];
      this.view[field] = lerp(this._previous[field], this[field], alpha);
    }
  }

  /** Goes on along another road from the place where the car is: both begin at `s`. */
  changeRoad(split: Split, s: number) {
    for (const car of [this._previous, this]) {
      const turned = split.toRamp(car.s - s, car.d, place);
      car.s = s + place.u;
      car.d = place.d;
      car.yawRel -= turned;
      car.course -= turned;
    }
  }

  /** Stands still from now on, until there are steps again. */
  rest() {
    this.speed = this.accel = 0;
    this.braking = false;
    this._rememberView();
  }

  _rememberView() {
    for (let i = 0; i < VIEW_FIELDS.length; i++) this._previous[VIEW_FIELDS[i]] = this[VIEW_FIELDS[i]];
  }

  setTransmissionMode(mode: TransmissionMode) {
    if (!TRANSMISSION_MODES.includes(mode)) return false;
    this.transmissionMode = mode;
    this.shiftTimer = 0;
    this.shiftCutTimer = 0;
    this.shiftKickTimer = 0;
    this.pendingSitBack = false;
    this.pendingClutchBite = false;
    this.clutchPressed = false;
    this._prevClutch = false;
    // Only the stick knows neutral, and has fewer gears than the best automatic
    if (this.gear > this.gearCount) this.gear = this.gearCount;
    if (this.gear === 0 || (this.gear < 0 && mode !== 'AUTO' && this.speed >= -0.2)) this.gear = this._gearFor(this.speed);
    return true;
  }

  /** How fast the engine would turn in a gear at the speed the car has, 1 at the top of that gear. */
  private _revsIn(gear: number) {
    return IDLE_RPM_NORM + (Math.max(0, this.speed) / Math.max(4, this.getGearTopSpeedMs(gear))) * (1 - IDLE_RPM_NORM);
  }

  /** The gear that pulls best at a speed. */
  private _gearFor(speed: number) {
    let gear = 1;
    while (gear < this.gearCount && speed > 4 && this._revsIn(gear) > 0.85) gear++;
    return gear;
  }

  reset() {
    this.s = this.route.startS ?? 0;
    this.d = LANE / 2; // Start centered in Lane 2
    this.speed = 0; // along the car, m/s
    this.accel = 0;
    this.course = 0; // where the car is really going, compared with the road
    this.chassis.reset();
    this.steer = 0;
    this.yawRel = 0;
    this.yawRate = 0;
    this.frontWheelAngle = 0;
    this.slipAngle = 0;
    this.lateralSlip = 0;
    this.pitch = 0;
    this.roll = 0;
    this.bankAngle = 0;
    this.heaveY = 0;
    this._heaveVel = 0;
    this._prevShoulder = false;
    this._bumpPitch = 0;
    this._bumpPitchVel = 0;
    this._rearBumpTimer = 0;
    this._rearBump = 0;

    this.gear = 1; // -1 = R, 0 = N, 1..gearCount
    this.rpmNorm = this.ignition === 'ON' ? IDLE_RPM_NORM : 0;
    this.rpm = this.rpmNorm * 7000;
    this.shiftTimer = 0;
    this.shiftCutTimer = 0;
    this.shiftKickTimer = 0;
    this.shiftKickMag = 0;
    this.shiftDir = 0;
    this.pendingSitBack = false;
    this.pendingClutchBite = false;
    this.clutchPressed = false;
    this._prevClutch = false;
    this.reverseHoldTimer = 0;
    this.rpmBlipTimer = 0;
    this.paddleAnimTimer = 0;
    this.paddleAnimDir = 0;
    this.shiftPitchSpring = 0;
    this.shiftPitchVel = 0;
    this.camSurgeZ = 0;

    this.turboBoost = 0;
    this._prevThrottle = 0;
    this.bovCooldown = 0;
    this._backfireCooldown = 0;
    this._pendingShiftEvent = null;

    this.slipstream = 0;
    this._recentSlipstream = 0;

    this.hitRevLimiter = false;
    this.shiftPrompt = 0; // -1 downshift, 0 none, +1 upshift

    this.braking = false;
    this.handbrake = 0;
    this.onShoulder = false;
    this.overLine = -1;
    this.shoulderTime = 0;

    this.distanceMeters = 0;
    this.elapsedSeconds = 0;
    this.topSpeedKmh = 0;
    this.damage = 0;
    this.collisionCount = 0;
    this.crashed = false;
    this.barrierCooldown = 0;
    this._lastRadarHit = -1;
    this._lastHazardHitSlot = -1;
    this._needleCooldown = 0;
    this.lastCrashReason = '';
    this._lastThrottle = 0;
    this._pedal = 0;
    this._events.length = 0;
    this._rememberView();
    this.updateView(1);
  }

  get speedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  getLaneIndex() {
    if (this.d < -LANE) return 0;
    if (this.d < 0.0) return 1;
    if (this.d < LANE) return 2;
    return 3;
  }

  getGearTopSpeedMs(gear: number) {
    const table = GEAR_RATIOS_BY_COUNT[this.gearCount];
    const idx = clamp(gear - 1, 0, table.length - 1);
    return this.maxSpeedMs * table[idx];
  }

  getGearDisplay() {
    if (this.ignition === 'OFF' && this.transmissionMode !== 'MANUAL') return 'P';
    if (this.gear === -1) return 'R';
    if (this.gear === 0) return 'N';
    if (this.transmissionMode === 'SEMI') return `S${this.gear}`;
    if (this.transmissionMode === 'MANUAL') return `M${this.gear}`;
    return `D${this.gear}`;
  }

  /** Starts the engine, whatever the pedals and the gearbox do. Stops it in a car that stands. */
  turnKey(): KeyTurn {
    if (this.crashed || this.ignition === 'STARTING') return 'busy';
    if (this.ignition === 'ON') {
      if (this.speedKmh > 4) return 'moving';
      this.stall();
      if (this.transmissionMode !== 'MANUAL') this.gear = 1;
      return 'stops';
    }
    const { engineTone } = this;
    this.ignition = 'STARTING';
    this._starterLeft = engineTone === 'ev_dual' ? ELECTRIC_WAKE_SECONDS : engineTone === 'diesel_v8' ? DIESEL_STARTER_SECONDS : STARTER_SECONDS;
    this._keyBrake = true;
    return 'starts';
  }

  /** The engine stops. */
  stall() {
    this.ignition = 'OFF';
    this.engineOnFor = 0;
  }

  /** What the engine does while it does not run, or not yet. */
  private _restEngine(clutch: boolean, dt: number) {
    this.clutchPressed = this._prevClutch = this.transmissionMode === 'MANUAL' && clutch;
    this.shiftTimer = this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    this.paddleAnimTimer = Math.max(0, this.paddleAnimTimer - dt);
    this.shiftKickTimer = this.rpmBlipTimer = 0;
    this.pendingSitBack = this.pendingClutchBite = this.hitRevLimiter = false;
    this.shiftPrompt = 0;
    this._prevThrottle = 0;
    this.turboBoost = Math.max(0, this.turboBoost - 4.6 * dt);
    const turning = this.ignition === 'STARTING' ? 0.035 : 0;
    this.rpmNorm += (turning - this.rpmNorm) * Math.min(1, 7 * dt);
    if (this.rpmNorm < 0.001) this.rpmNorm = 0;
    if (this.ignition === 'STARTING' && (this._starterLeft -= dt) <= 0) this.ignition = 'ON';
    this.rpm = this.rpmNorm * 7000;
    return 0;
  }

  triggerShift(fromGear: number, toGear: number, throttle: number, withClutch: boolean): ShiftEvent {
    const dir = toGear > fromGear ? 1 : -1;
    const mode = this.transmissionMode;
    const cutDur =
      mode === 'SEMI'
        ? 0.065 * this.shiftTimeMult
        : mode === 'MANUAL'
        ? 0.125 * this.shiftTimeMult
        : 0.15 * this.shiftTimeMult;

    this.shiftTimer = cutDur;
    this.shiftCutTimer = cutDur;
    this.shiftDir = dir;
    this.paddleAnimTimer = 0.18;
    this.paddleAnimDir = dir;

    if (dir > 0) {
      if (mode === 'MANUAL' && withClutch) {
        this.pendingClutchBite = toGear >= 1;
        this.pendingSitBack = false;
      } else {
        this.pendingSitBack = throttle > 0.25 && toGear >= 1;
        this.pendingClutchBite = false;
      }
      this.shiftKickTimer = 0;
    } else {
      this.pendingSitBack = false;
      this.pendingClutchBite = false;
      this.rpmBlipTimer = 0.16;
      this.shiftPitchVel -= 0.15;
    }

    return { type: 'shift', fromGear, toGear, mode, dir, preRpmNorm: this.rpmNorm };
  }

  _resolveBounds(s: number) {
    const bounds = this.route.openSides(this.route.getRoadBounds(s, this._bounds), s), stop = this.route.stopNear(s);
    if (stop) besideIsland(bounds, stop, s, this.d, this.width / 2);
    const gate = this.route.gateNear(s, 60);
    if (gate) besideGate(bounds, gate, s, this.d, this.width / 2);
    return bounds;
  }

  _maybeEmitBackfire(events: PlayerEvent[], baseIntensity: number) {
    if (this._backfireCooldown > 0) return;
    if (this.engineTone === 'ev_dual') return;
    if (!(this.turboLevel > 0.4 || this.exhaustLevel >= 1 || this._mode.pops)) return;
    const intensity = clamp(
      baseIntensity + this.exhaustLevel * 0.08 + Math.max(0, this.turboLevel - 0.6) * 0.25,
      0.4,
      1.0
    );
    this._backfireCooldown = 0.22;
    events.push({ type: 'backfire', intensity });
  }

  shiftUp(hasClutch: boolean) {
    if (this.crashed) return false;
    if (this.transmissionMode === 'AUTO') return false;
    if (this.transmissionMode === 'MANUAL' && !hasClutch) {
      this._pendingShiftEvent = { type: 'shift_grind', reason: 'no_clutch' };
      return false;
    }
    if (this.gear >= this.gearCount) return false;

    const from = this.gear;
    if (this.gear === -1) {
      if (this.speed > -0.5) this.gear = this.transmissionMode === 'MANUAL' ? 0 : 1;
      else return false;
    } else {
      // Out of neutral at speed, into one that goes with it
      this.gear = this.gear === 0 ? this._gearFor(this.speed) : this.gear + 1;
    }
    this._pendingShiftEvent = this.triggerShift(from, this.gear, this._lastThrottle, hasClutch);
    return true;
  }

  /** Moves the stick straight into a gear, -1 for reverse and 0 for neutral. Returns whether it is in there now. */
  putInGear(gear: number, hasClutch: boolean) {
    if (this.crashed || this.transmissionMode !== 'MANUAL' || gear < -1 || gear > this.gearCount) return false;
    const from = this.gear;
    if (gear === from) return true;
    if (!hasClutch) {
      this._pendingShiftEvent = { type: 'shift_grind', reason: 'no_clutch' };
      return false;
    }
    if (gear < 0 ? this.speed > 1.2 : gear > 0 && (this.speed < -1.2 || this._revsIn(gear) > 1.12)) {
      this._pendingShiftEvent = { type: 'shift_grind', reason: gear < 0 || this.speed < 0 ? 'moving' : 'overrev' };
      return false;
    }
    this.gear = gear;
    this._pendingShiftEvent = this.triggerShift(from, gear, this._lastThrottle, hasClutch);
    return true;
  }

  shiftDown(hasClutch: boolean) {
    if (this.crashed) return false;
    if (this.transmissionMode === 'AUTO') return false;
    if (this.transmissionMode === 'MANUAL' && !hasClutch) {
      this._pendingShiftEvent = { type: 'shift_grind', reason: 'no_clutch' };
      return false;
    }

    const from = this.gear;
    if (this.gear > 1) {
      const projNorm = this._revsIn(this.gear - 1);
      if (this.transmissionMode === 'SEMI' && projNorm > 0.96) {
        this._pendingShiftEvent = { type: 'shift_denied', reason: 'overrev' };
        return false;
      }
      if (this.transmissionMode === 'MANUAL' && projNorm > 1.12) {
        this._pendingShiftEvent = { type: 'shift_grind', reason: 'overrev' };
        return false;
      }
      this.gear -= 1;
    } else if (this.gear === 1 && this.speed < 3.0) {
      this.gear = 0;
    } else if (this.gear === 0 && this.speed < 1.2) {
      this.gear = -1;
    } else {
      return false;
    }
    this._pendingShiftEvent = this.triggerShift(from, this.gear, this._lastThrottle, hasClutch);
    return true;
  }

  /**
   * Update transmission state, clutch engagement, 3-phase shift feel, turbo boost & RPM.
   * @returns {number} acceleration in m/s^2 the engine offers at full throttle
   */
  updateTransmission(throttle: number, brake: number, clutch: boolean, dt: number, events: PlayerEvent[]) {
    this._lastThrottle = throttle;
    this.bovCooldown = Math.max(0, this.bovCooldown - dt);
    this._backfireCooldown = Math.max(0, this._backfireCooldown - dt);

    let upshiftedThisTick = false;
    let upshiftHighRpm = false;
    let downshiftBlip = false;
    if (this._pendingShiftEvent) {
      if (this._pendingShiftEvent.type === 'shift') {
        if (this._pendingShiftEvent.dir > 0) {
          upshiftedThisTick = true;
          if (this._pendingShiftEvent.preRpmNorm > 0.80) {
            upshiftHighRpm = true;
          }
        } else if (this._pendingShiftEvent.dir < 0 && this._pendingShiftEvent.toGear >= 1) {
          const targetTop = this.getGearTopSpeedMs(this._pendingShiftEvent.toGear);
          const projNorm =
            IDLE_RPM_NORM + (Math.max(0, this.speed) / Math.max(4, targetTop)) * (1.0 - IDLE_RPM_NORM);
          if (projNorm > 0.66) downshiftBlip = true;
        }
      }
      events.push(this._pendingShiftEvent);
      this._pendingShiftEvent = null;
    }

    if (this.ignition !== 'ON') return this._restEngine(clutch, dt);
    this.engineOnFor += dt;

    const mode = this.transmissionMode;
    const clutchNow = mode === 'MANUAL' && !!clutch;
    const clutchJustPressed = clutchNow && !this._prevClutch;
    const clutchJustReleased = !clutchNow && this._prevClutch;
    this.clutchPressed = clutchNow;

    if (this.paddleAnimTimer > 0) {
      this.paddleAnimTimer = Math.max(0, this.paddleAnimTimer - dt);
    }
    if (this.rpmBlipTimer > 0) {
      this.rpmBlipTimer = Math.max(0, this.rpmBlipTimer - dt);
    }

    if (this.shiftCutTimer > 0) {
      this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
      this.shiftTimer = this.shiftCutTimer;
      if (this.shiftCutTimer === 0 && this.pendingSitBack) {
        this.pendingSitBack = false;
        if (throttle > 0.25 && !clutchNow) {
          const modeScale = mode === 'SEMI' ? 1.08 : 0.78;
          this.shiftKickTimer = 0.34;
          this.shiftKickMag = modeScale * clamp(throttle, 0.4, 1.0);
          this.shiftPitchVel += 0.58 * this.shiftKickMag;
        }
      }
    } else {
      this.shiftTimer = 0;
    }

    if (clutchJustReleased) {
      if (this.gear >= 1 && this.pendingClutchBite && throttle > 0.22) {
        this.shiftKickTimer = 0.36;
        this.shiftKickMag = 1.24 * clamp(throttle, 0.45, 1.0);
        this.shiftPitchVel += 0.65 * this.shiftKickMag;
      }
      this.pendingClutchBite = false;
    } else if (!clutchNow && this.pendingClutchBite && this.shiftCutTimer === 0) {
      if (this.gear >= 1 && throttle > 0.22) {
        this.shiftKickTimer = 0.36;
        this.shiftKickMag = 1.24 * clamp(throttle, 0.45, 1.0);
        this.shiftPitchVel += 0.65 * this.shiftKickMag;
      }
      this.pendingClutchBite = false;
    }

    if (this.shiftKickTimer > 0) {
      this.shiftKickTimer = Math.max(0, this.shiftKickTimer - dt);
    }

    this.hitRevLimiter = false;
    this.shiftPrompt = 0;

    let torqueMult = 1.0;

    if (this.gear === -1 && !clutchNow) {
      const revFrac = clamp(Math.abs(this.speed) / MAX_REVERSE_MS, 0, 1);
      const revPedal = mode === 'AUTO' ? brake : throttle;
      const targetNorm = clamp(
        IDLE_RPM_NORM + Math.max(revFrac * 0.68, revPedal * 0.52),
        IDLE_RPM_NORM,
        0.88
      );
      this.rpmNorm += (targetNorm - this.rpmNorm) * Math.min(1, 10 * dt);
      this.rpm = clamp(this.rpmNorm, IDLE_RPM_NORM, 1.03) * 7000;
      this.turboBoost = Math.max(0, this.turboBoost - 4.6 * dt);
      this._prevClutch = clutchNow;
      this._prevThrottle = throttle;
      return 1.0;
    }

    if (this.gear === 0 || clutchNow) {
      // Disconnected drivetrain (Neutral or Clutch depressed): engine free-revs cleanly
      const targetNorm = clamp(IDLE_RPM_NORM + throttle * (0.96 - IDLE_RPM_NORM), IDLE_RPM_NORM, 0.96);
      this.rpmNorm += (targetNorm - this.rpmNorm) * Math.min(1, 9.0 * dt);
      this.rpm = clamp(this.rpmNorm, IDLE_RPM_NORM, 1.03) * 7000;
      torqueMult = 0;
    } else {
      const vPos = Math.max(0, this.speed);
      const gTop = this.getGearTopSpeedMs(this.gear);
      let rawNorm = clamp(IDLE_RPM_NORM + (vPos / Math.max(4, gTop)) * (1.0 - IDLE_RPM_NORM), IDLE_RPM_NORM, 1.12);

      if (mode === 'AUTO' && this.shiftCutTimer <= 0) {
        const { up, late, down } = this._mode;
        const upThresh = up + throttle * late;
        const downThresh = brake > 0.1 ? Math.min(down + 0.11, up - 0.2) : down;

        if (rawNorm > upThresh && this.gear < this.gearCount && throttle > 0.05) {
          const from = this.gear;
          const preNorm = Math.max(rawNorm, this.rpmNorm);
          this.gear += 1;
          events.push(this.triggerShift(from, this.gear, throttle, false));
          upshiftedThisTick = true;
          if (preNorm > 0.80) upshiftHighRpm = true;
          rawNorm = clamp(
            IDLE_RPM_NORM + (vPos / Math.max(4, this.getGearTopSpeedMs(this.gear))) * (1.0 - IDLE_RPM_NORM),
            IDLE_RPM_NORM,
            1.05
          );
        } else if (rawNorm < downThresh && this.gear > 1) {
          const prevTop = this.getGearTopSpeedMs(this.gear - 1);
          const projected = IDLE_RPM_NORM + (vPos / Math.max(4, prevTop)) * (1.0 - IDLE_RPM_NORM);
          if (projected < 0.88) {
            const from = this.gear;
            this.gear -= 1;
            events.push(this.triggerShift(from, this.gear, throttle, false));
            if (projected > 0.66) downshiftBlip = true;
            rawNorm = projected;
          }
        }
      }

      if (this.rpmBlipTimer > 0) {
        rawNorm = Math.min(0.95, rawNorm + 0.14 * (this.rpmBlipTimer / 0.16));
      }

      if (this.gear === 1) rawNorm = Math.max(rawNorm, IDLE_RPM_NORM + (LAUNCH_RPM_NORM - IDLE_RPM_NORM) * throttle);
      // Spinning wheels let the engine race ahead of the car
      rawNorm = Math.min(1, rawNorm * (1 + 0.22 * this.chassis.wheelspin));

      const rpmSmoothRate = this.shiftCutTimer > 0 ? 11.5 : 15.0;
      this.rpmNorm += (rawNorm - this.rpmNorm) * Math.min(1, rpmSmoothRate * dt);

      if (mode === 'SEMI' || mode === 'MANUAL') {
        if (rawNorm > 0.90 && this.gear < this.gearCount) this.shiftPrompt = 1;
        else if (rawNorm < 0.28 && this.gear > 1 && vPos > 6) this.shiftPrompt = -1;

        if (rawNorm >= 0.985 && throttle > 0.05) {
          this.hitRevLimiter = true;
          this.rpmNorm = clamp(0.97 + Math.sin(this.elapsedSeconds * 58) * 0.025, 0.92, 1.02);
        }
      }

      this.rpm = clamp(this.rpmNorm, IDLE_RPM_NORM, 1.03) * 7000;

      if (this.hitRevLimiter) {
        torqueMult = 0;
      } else if (this.shiftCutTimer > 0) {
        const ratio = this.getGearTopSpeedMs(this.gear) / this.maxSpeedMs;
        torqueMult = (mode === 'SEMI' ? 0.22 : 0.06) * this.power * this._mode.power * this._torqueAt(rawNorm) / ratio;
      } else {
        const kickBoost =
          this.shiftKickTimer > 0
            ? 1 + 0.18 * (this.shiftKickTimer / 0.34) * this.shiftKickMag
            : 1.0;

        const pulling = this.gear === 1 ? Math.max(rawNorm, LAUNCH_RPM_NORM * throttle) : rawNorm;
        const ratio = this.getGearTopSpeedMs(this.gear) / this.maxSpeedMs;
        // Turbo engines pull less until the turbo has caught up
        const boost = clamp((this.rpm - 1850) / 3700, 0, 1);
        const lag = 0.30 * this.turboLevel * Math.max(0, boost * throttle - this.turboBoost);
        torqueMult = this.power * this._mode.power * this._torqueAt(pulling) / ratio * (1 - lag) * kickBoost;
      }
    }

    // An engine that has just caught races for a moment, and then settles
    if (this.engineOnFor < 0.7) {
      this.rpmNorm = Math.max(this.rpmNorm, IDLE_RPM_NORM + 0.16 * Math.sin((this.engineOnFor / 0.7) * Math.PI));
      this.rpm = this.rpmNorm * 7000;
    }

    // Turbocharger spool & blow-off valve vents (skipped for EVs with turboLevel <= 0.05)
    if (this.turboLevel <= 0.05 || this.engineTone === 'ev_dual') {
      this.turboBoost = 0;
    } else {
      const sharpLift = this._prevThrottle > 0.42 && throttle < 0.12 && this.turboBoost > 0.32;
      const clutchVent = clutchJustPressed && this.turboBoost > 0.34;
      const upshiftVent = upshiftedThisTick && this.turboBoost > 0.34;

      if ((sharpLift || clutchVent || upshiftVent) && this.bovCooldown <= 0) {
        events.push({ type: 'turbo_bov', boost: this.turboBoost });
        if (sharpLift) {
          this._maybeEmitBackfire(events, 0.48 + this.turboBoost * 0.42);
        }
        this.turboBoost *= 0.22;
        this.bovCooldown = 0.28;
      } else if (!clutchNow && this.gear > 0 && throttle > 0.25 && this.rpm > 2000 && !this.hitRevLimiter && this.shiftCutTimer <= 0) {
        const targetBoost = clamp(((this.rpm - 1850) / 3700) * throttle, 0, 1);
        const spoolRate = targetBoost > this.turboBoost ? 2.6 * this.turboSpoolMult : 4.2;
        this.turboBoost += (targetBoost - this.turboBoost) * Math.min(1, spoolRate * dt);
      } else if (clutchNow && throttle > 0.25 && this.rpm > 2000) {
        const freeBoost = clamp(((this.rpm - 1900) / 4200) * throttle * 0.45, 0, 0.45);
        this.turboBoost += (freeBoost - this.turboBoost) * Math.min(1, 2.2 * this.turboSpoolMult * dt);
      } else {
        this.turboBoost = Math.max(0, this.turboBoost - 4.6 * dt);
      }
    }

    if (upshiftHighRpm) {
      this._maybeEmitBackfire(events, 0.55 + (this.rpmNorm - 0.80) * 1.4);
    } else if (downshiftBlip) {
      this._maybeEmitBackfire(events, 0.46 + clamp(this.rpmNorm - 0.5, 0, 0.45) * 0.7);
    } else if (this._prevThrottle > 0.55 && throttle < 0.12 && this.rpmNorm > 0.76 - 0.18 * this._mode.pops) {
      this._maybeEmitBackfire(events, 0.45 + (this.rpmNorm - 0.70) * 1.1);
    }

    this._prevClutch = clutchNow;
    this._prevThrottle = throttle;
    return torqueMult;
  }

  /**
   * Advances the car by one fixed time step.
   * @returns {object[]} what happened, such as 'shift', 'clean_pass' or 'crash'. Reused by the next step.
   */
  step(dt: number, input: PlayerInput, traffic: HighwayTraffic, weatherGrip: number): PlayerEvent[] {
    this._rememberView();
    const events = this._events;
    events.length = 0;

    if (this.barrierCooldown > 0) {
      this.barrierCooldown = Math.max(0, this.barrierCooldown - dt);
    }

    if (this.crashed) {
      this.stall();
      this._slideToRest(dt);
      this.updateTransmission(0, 1, false, dt, events);
      return events;
    }

    this.elapsedSeconds += dt;
    const preBounds = this._resolveBounds(this.s);
    this.bankAngle = preBounds.bankAngle;

    // Aerodynamic Slipstream (Drafting) behind lead traffic at highway speeds
    let draftTarget = 0;
    if (this.speed > 25) {
      const vehicles = traffic.around;
      for (let i = 0; i < vehicles.length; i++) {
        const npc = vehicles[i];
        const aheadDs = npc.s - this.s;
        const absDd = Math.abs(npc.d - this.d);
        if (aheadDs >= 5.5 && aheadDs <= 36 && absDd < 1.75) {
          const distFactor = 1 - clamp((aheadDs - 5.5) / (36 - 5.5), 0, 1) * 0.65;
          const latFactor = 1 - clamp(absDd / 1.75, 0, 1) * 0.55;
          const cand = clamp(distFactor * latFactor * 1.15, 0, 1);
          if (cand > draftTarget) draftTarget = cand;
        }
      }
    }
    if (draftTarget > this.slipstream) {
      this.slipstream = Math.min(
        1,
        this.slipstream + (draftTarget - this.slipstream) * Math.min(1, 3.2 * dt) + 0.45 * draftTarget * dt
      );
    } else {
      this.slipstream = Math.max(0, this.slipstream - 2.4 * dt);
    }
    this.slipstream = clamp(this.slipstream, 0, 1);
    if (this.slipstream > this._recentSlipstream) {
      this._recentSlipstream = this.slipstream;
    } else {
      this._recentSlipstream = Math.max(0, this._recentSlipstream - (1 / 1.8) * dt);
    }

    const { throttle, brake, clutch, handbrake, cruiseTargetMs, limiterTargetMs, sensitivity = 1 } = input;
    this.handbrake = clamp(this.handbrake + (handbrake ? dt / HANDBRAKE_PULL_SECONDS : -dt / HANDBRAKE_DROP_SECONDS), 0, 1);
    const steerDir = clamp(input.steer, -1, 1);

    const v = this.speed;
    const { pedalRate, pedalCurve } = this._mode;
    this._pedal = throttle > this._pedal ? Math.min(throttle, this._pedal + pedalRate * dt) : throttle;
    let effThrottle = pedalCurve === 1 ? this._pedal : this._pedal ** pedalCurve;
    if (cruiseTargetMs > 0 && brake <= 0.05 && !handbrake && this.gear > 0 && !this.clutchPressed) {
      const err = cruiseTargetMs - v;
      if (err > -0.5) {
        const cruiseThrot = clamp(0.14 + err * 0.24, 0, 0.88);
        effThrottle = Math.max(effThrottle, cruiseThrot);
      }
    }
    if (limiterTargetMs > 0 && v > 0 && effThrottle > 0) {
      const capMult = clamp((limiterTargetMs - v) / 2.6, 0, 1);
      effThrottle *= capMult;
    }

    // Effective surface grip combining weather + car all-weather rating + tire upgrades
    const baseWeatherGrip = weatherGrip;
    const effectiveGrip = clamp(0.25 + 0.75 * baseWeatherGrip * this.weatherGripMult, 0.45, 1.06);

    // Handle Auto R <-> 1 transitions with brief standstill hold so braking doesn't snap into R
    if (this.ignition !== 'ON') effThrottle = 0;
    if (brake <= 0.05) this._keyBrake = false;
    if (this.transmissionMode === 'AUTO' && this.ignition === 'ON') {
      if (brake > 0.05 && this.gear > 0 && !this._keyBrake) {
        if (this.speed <= 0.35) {
          this.reverseHoldTimer += dt;
          if (this.reverseHoldTimer >= 0.22) {
            this.gear = -1;
            this.reverseHoldTimer = 0;
          }
        } else {
          this.reverseHoldTimer = 0;
        }
      } else if (effThrottle > 0.05 && this.gear === -1 && this.speed >= -0.35) {
        this.gear = 1;
        this.reverseHoldTimer = 0;
      } else {
        this.reverseHoldTimer = 0;
      }
    }

    const torqueMult = this.updateTransmission(effThrottle, brake, clutch, dt, events);

    this._askForForces(effThrottle, brake, torqueMult);

    // 1. Steering wheel: quick to straighten, slower to turn in at speed
    const absV = Math.abs(this.speed);
    const speedNorm = clamp(absV / this.maxSpeedMs, 0, 1);
    const isReversingSteer = steerDir !== 0 && steerDir * this.steer < 0;
    const steerRamp = steerDir === 0
      ? lerp(9.8, 7.8, speedNorm)
      : isReversingSteer
      ? lerp(12.2, 9.2, speedNorm) * sensitivity
      : lerp(6.6, 4.2, speedNorm) * sensitivity;
    this.steer += (steerDir - this.steer) * Math.min(1, steerRamp * this.steerResponseMult * dt);
    if (steerDir === 0 && Math.abs(this.steer) < 0.005) this.steer = 0;

    // 2. Tyres, weight and movement
    const { chassis, _road: road } = this;
    const { controls } = chassis;
    controls.steer = this.steer;
    controls.steering = steerDir !== 0;
    controls.sensitivity = sensitivity;
    controls.grade = -9.81 * this.route.getSlope(this.s);
    controls.gust = this._sideWind(traffic);
    controls.locked = false;
    controls.handbrake = this.handbrake;
    const roadCurv = this.route.getCurvature(this.s);
    road.curvature = roadCurv;
    road.bank = preBounds.bankAngle;
    road.left = preBounds.shoulderLeftD;
    road.right = preBounds.shoulderRightD;
    const prevS = this.s;
    const brakeControl = Math.min(1.1, 0.96 + (this.brakeWeatherBonus - 1) * 0.6);
    chassis.advance(dt, this, effectiveGrip, brakeControl, road);
    this.speed = Math.max(this.speed, -MAX_REVERSE_MS);
    if (Math.abs(this.speed) < 0.04 && effThrottle === 0 && brake === 0) this.speed = 0;

    this.accel = chassis.accelX - controls.resist * Math.sign(this.speed);
    this.frontWheelAngle = chassis.wheelAngle;
    this.slipAngle = Math.atan2(chassis.slideSpeed, Math.max(absV, 4));
    this.course = this.yawRel + this.slipAngle;
    // 0.55 is where the tyres start to be heard
    this.lateralSlip = clamp(
      Math.max(
        chassis.saturation * 0.58,
        chassis.wheelspin > 0.04 ? 0.56 + chassis.wheelspin * 0.6 : 0,
        chassis.lockup > 0.04 && absV > 8 ? 0.50 + chassis.lockup * 0.25 : 0,
        absV > 2 ? this.handbrake * 0.86 : 0
      ),
      0,
      1.25
    );
    if (this.speedKmh > this.topSpeedKmh) this.topSpeedKmh = this.speedKmh;

    const postBounds = this._resolveBounds(this.s);
    this.bankAngle = postBounds.bankAngle;
    const over = Math.max(postBounds.shoulderLeftD - this.d, this.d - postBounds.shoulderRightD);
    this.onShoulder = over > 0;
    this.overLine = over + this.width / 2;
    this.shoulderTime = this.onShoulder && absV > 3 ? this.shoulderTime + dt : 0;
    this._rideTheRoad(dt, prevS, absV);
    this._tiltBody(dt);

    // 5. Highway Median & Guardrail Collision Clamping (dynamic road bounds)
    const reach = this._cornerReach();
    if (this.d < postBounds.minD + reach || this.d > postBounds.maxD - reach) {
      const hitLeft = this.d < postBounds.minD + reach;
      const limitD = hitLeft ? postBounds.minD + reach : postBounds.maxD - reach;
      const across = this.chassis.acrossSpeed(this);
      const intoWall = Math.max(0, hitLeft ? -across : across);
      const latImpact = Math.max(0.8, intoWall + 0.05 * absV);
      this.d = limitD + (hitLeft ? 0.04 : -0.04);
      if (intoWall > 0) this._strikeBarrier(intoWall, hitLeft);
      if (this.barrierCooldown <= 0 && this.speed > 4) {
        this.barrierCooldown = 0.35;
        this.damage = Math.min(95, this.damage + Math.max(1, Math.round((1.8 + latImpact * 1.05) * this.damageResist)));
        events.push({ type: 'barrier', intensity: clamp(latImpact / 14, 0.18, 1.0) });
      }
    }

    // 6. Traffic Collisions, Clean Passes & Thread-the-Needle Detection
    const vehicles = traffic.around;
    let leftFlank = false;
    let rightFlank = false;

    for (let i = 0; i < vehicles.length; i++) {
      const npc = vehicles[i];

      const hlSum = (this.length + npc.length) * 0.5 - 0.14;
      const hwSum = (this.width + npc.width) * 0.5 - 0.12;
      const dsGap = this.s - npc.s;
      const ddGap = this.d - npc.d;

      let collidedThisNpc = false;
      if (npc.hitCooldown <= 0 && Math.abs(dsGap) < hlSum && Math.abs(ddGap) < hwSum) {
        collidedThisNpc = true;
        const penS = hlSum - Math.abs(dsGap);
        const penD = hwSum - Math.abs(ddGap);
        const normPenS = penS / Math.max(0.5, hlSum);
        const normPenD = penD / Math.max(0.5, hwSum);
        const relLong = Math.abs(this.speed - npc.v);
        this.collisionCount++;
        npc.passedByPlayer = true;
        npc._passCandidate = false;

        const rigCrashBoost = this.isBigRig ? 1.35 : 1.0;

        if (normPenS <= normPenD) {
          const pushSign = dsGap >= 0 ? 1 : -1;
          const { along, npcAlong } = this._shareBlow(npc, npc.v - this.speed);
          const turn = this._turnFromBlow(along, clamp(-ddGap, -this.width / 2, this.width / 2) * 0.6);
          this.s = npc.s + pushSign * (hlSum + 0.08);
          const closingLongMs =
            pushSign < 0 ? Math.max(0, this.speed - npc.v) : Math.max(0, npc.v - this.speed);
          const impactMs = Math.max(
            closingLongMs,
            Math.abs(this.chassis.acrossSpeed(this)) * 0.65,
            1.2
          );
          const dmgAdd = Math.round((12 + impactMs * 1.8) * this.damageResist);

          if (impactMs >= (13.5 * rigCrashBoost) / Math.sqrt(this.damageResist) || this.damage + dmgAdd >= 100) {
            this.damage = 100;
            this.crashed = true;
            this.lastCrashReason = npc.driver ? `Collision with ${npc.driver}` : 'Collision with highway traffic';
            this.chassis.push(this, along, 0, turn * 1.6);
            traffic.onPlayerCollision(npc, npcAlong, 0, -turn);
            events.push({ type: 'crash', intensity: 1.0, impactMs, npc });
            break;
          } else {
            this.damage = Math.min(99, this.damage + Math.max(this.isBigRig ? 2 : 3, dmgAdd));
            this.chassis.push(this, along, 0, turn);
            this.speed = clamp(this.speed, 0, this.maxSpeedMs);
            traffic.onPlayerCollision(npc, npcAlong, 0, -turn);
            events.push({
              type: 'minor',
              intensity: clamp(impactMs / 11, 0.25, 0.9),
              impactMs,
              npc
            });
          }
        } else {
          const sideSign = ddGap >= 0 ? 1 : -1;
          this.d = clamp(npc.d + sideSign * (hwSum + 0.08), postBounds.minD, postBounds.maxD);

          const latSpeed = Math.abs(this.chassis.acrossSpeed(this));
          const impactMs = Math.max(latSpeed, relLong * 0.45);
          const dmgAdd = Math.round((10 + impactMs * 1.4) * this.damageResist);
          const npcAcross = this._sideswipe(npc, sideSign, clamp(-dsGap, -this.length / 2, this.length / 2));

          if (this.damage + dmgAdd >= 100 || impactMs >= (14.5 * rigCrashBoost) / Math.sqrt(this.damageResist)) {
            this.damage = 100;
            this.crashed = true;
            this.lastCrashReason = npc.driver ? `Sideswiped ${npc.driver}` : 'High-speed sideswipe collision';
            traffic.onPlayerCollision(npc, 0, npcAcross, npcAcross * 0.25);
            events.push({ type: 'crash', intensity: 1.0, impactMs, npc });
            break;
          } else {
            this.damage = Math.min(99, this.damage + Math.max(this.isBigRig ? 2 : 3, dmgAdd));
            traffic.onPlayerCollision(npc, 0, npcAcross, npcAcross * 0.18);
            events.push({
              type: 'minor',
              intensity: clamp(impactMs / 10, 0.22, 0.85),
              impactMs,
              npc
            });
          }
        }
      }

      if (!collidedThisNpc && !this.crashed && !npc.passedByPlayer && !npc.driver) {
        const absDd = Math.abs(ddGap);
        if (
          this.speed > 22 &&
          this.speed > npc.v + 4.0 &&
          Math.abs(dsGap) <= hlSum + 1.0 &&
          absDd >= hwSum + 0.06 &&
          absDd <= 4.75
        ) {
          npc._passCandidate = true;
          npc._minPassDd = Math.min(npc._minPassDd || 99, absDd);
          npc._passRelKmh = Math.max(npc._passRelKmh || 0, (this.speed - npc.v) * 3.6);
          if (ddGap > 0) leftFlank = true;
          else rightFlank = true;
        }

        const clearedNormally = npc._passCandidate && dsGap > hlSum * 0.70 && dsGap < hlSum + 14;
        const crossedSubstep =
          prevS <= npc.s &&
          this.s > npc.s &&
          this.speed > 22 &&
          this.speed > npc.v + 4.0 &&
          absDd >= hwSum + 0.12 &&
          absDd <= 4.75;

        if (clearedNormally || crossedSubstep) {
          npc.passedByPlayer = true;
          const bestDd = npc._minPassDd || absDd;
          events.push({
            type: 'clean_pass',
            relSpeedKmh: npc._passRelKmh || (this.speed - npc.v) * 3.6,
            isClose: bestDd < 3.0,
            slipstream: this._recentSlipstream > 0.38,
            npc
          });
        }
      }
    }

    if (!this.crashed && leftFlank && rightFlank && this.speed > 30.5 && this._needleCooldown <= 0) {
      this._needleCooldown = 2.0;
      events.push({ type: 'thread_needle' });
    }

    if (this._needleCooldown > 0) {
      this._needleCooldown = Math.max(0, this._needleCooldown - dt);
    }

    // 7. Parked Emergency Shoulder Obstacles (Undercover Radar Cars + Broken-Down Hazard Cars)
    if (!this.crashed) {
      const rInfo = this.features.getRadarInfo(this.s - 10, this._radar);
      if (rInfo && rInfo.distToRadar < 60 && this._lastRadarHit !== rInfo.radarS) {
        if (this._resolveStaticObstacle(rInfo.radarS, PATROL_D, 5.04, 1.9, 'Collided with parked radar patrol unit', events)) {
          this._lastRadarHit = rInfo.radarS;
          (events[events.length - 1] as CollisionEvent).patrol = true;
        }
      }
      const { stop } = this.features;
      if (!this.crashed && stop && !stop.carGone && this._lastRadarHit !== stop.carS && this._resolveStaticObstacle(stop.carS, PATROL_D, 5.04, 1.9, 'Collided with a police car at a check', events)) {
        this._lastRadarHit = stop.carS;
        (events[events.length - 1] as CollisionEvent).patrol = true;
      }
    }
    if (!this.crashed) {
      const hInfo = this.features.getShoulderHazardInfo(this.s, this._hazard);
      if (hInfo && this._lastHazardHitSlot !== hInfo.slot) {
        if (
          this._resolveStaticObstacle(
            hInfo.hazardS,
            hInfo.d,
            hInfo.length,
            hInfo.width,
            'Collided with broken-down shoulder vehicle',
            events
          )
        ) {
          this._lastHazardHitSlot = hInfo.slot;
        }
      }
    }

    return events;
  }

  /** Works out what the pedals and the engine ask of the tyres. */
  _askForForces(throttle: number, brake: number, enginePull: number) {
    const { controls } = this.chassis;
    const v = this.speed;
    const { gear } = this;
    const isAuto = this.transmissionMode === 'AUTO';
    const free = gear === 0 || this.clutchPressed;
    const reverseRoom = clamp(1 - Math.abs(v) / MAX_REVERSE_MS, 0, 1);
    controls.drive = 0;
    controls.brake = 0;
    controls.resist =
      ROLLING_RESISTANCE +
      (this.onShoulder ? SHOULDER_RESISTANCE : 0) +
      this.airResistance * v * v * (1 - 0.24 * this.slipstream);
    this.braking = false;

    // In automatic, reverse swaps the pedals: brake backs up and throttle stops
    const backsUp = gear === -1 && !free;
    const stops = backsUp && isAuto ? throttle : brake;
    const goes = backsUp && isAuto ? brake : throttle;

    if (stops > 0.05) {
      controls.brake = this.brakePower * 0.85 * stops;
      this.braking = !(backsUp && isAuto) || v < -0.1;
    } else if (free || goes <= 0.05) {
      controls.resist += free ? 0.1 : 0.2;
      if (v < 0) controls.resist += 1.6;
    } else if (backsUp) {
      if (v > 0.25) controls.brake = 10 * goes;
      else controls.drive = -5 * goes * reverseRoom;
    } else if (v < 0) {
      controls.brake = 12 * goes;
      controls.drive = 2 * goes;
    } else {
      // Pulling the lever also puts the clutch down
      controls.drive = enginePull * goes * (1 - this.handbrake);
    }

    // The engine holds the car back through its driven wheels, harder in a low gear, and hardest
    // when a downshift spins it past its red line
    if (!free && gear > 0 && v > 1 && this.ignition === 'ON') {
      const gearTop = this.getGearTopSpeedMs(gear);
      if (goes <= 0.05 && this.handbrake === 0) controls.drive -= 0.32 * (this.rpmNorm - IDLE_RPM_NORM) * this.maxSpeedMs / gearTop;
      if (v > gearTop * 1.02) controls.drive = Math.min(controls.drive, -(1.8 + (v / gearTop - 1.02) * 24));
    }
  }

  /** Large vehicles push the air aside in front and pull it in along their length. */
  _sideWind(traffic: HighwayTraffic) {
    if (this.speed < 18) return 0;
    let gust = 0;
    const { around: vehicles } = traffic;
    for (let i = 0; i < vehicles.length; i++) {
      const npc = vehicles[i];
      if (npc.length < 7) continue;
      const across = this.d - npc.d;
      const gap = Math.abs(across);
      const along = (this.s - npc.s) / (npc.length * 0.5 + 3);
      if (gap > 5.5 || Math.abs(along) > 1.5) continue;
      const away = Math.sign(across) * clamp((5.5 - gap) / 2.5, 0, 1);
      gust += away * (Math.exp(-14 * (along - 1) * (along - 1)) * 1.5 - Math.exp(-3 * along * along) * 0.7);
    }
    const lightness = clamp(1500 / this.chassis.mass, 0.2, 1.3);
    return gust * lightness * clamp(this.speed / 35, 0, 1.4);
  }

  /** Bumps lift the front axle first and the rear axle a moment later. */
  _rideTheRoad(dt: number, prevS: number, absV: number) {
    const { chassis } = this;
    if (absV > 8 && Math.floor(prevS / EXPANSION_JOINT_SPACING) !== Math.floor(this.s / EXPANSION_JOINT_SPACING)) {
      const size = (Math.sin(this.s * 0.37) >= 0 ? 1 : -0.75) * (0.14 + Math.min(0.18, absV * 0.0025));
      this._heaveVel += size * 0.55;
      this._bumpPitchVel += size * 0.20;
      this._rearBump = size;
      this._rearBumpTimer = chassis.wheelbase / absV;
    }
    if (this._rearBumpTimer > 0) {
      this._rearBumpTimer -= dt;
      if (this._rearBumpTimer <= 0) {
        this._heaveVel += this._rearBump * 0.55;
        this._bumpPitchVel -= this._rearBump * 0.20;
      }
    }

    let push = -this.shiftPitchVel * 0.04;
    if (chassis.shoulderWheels > 0 && absV > 5) {
      if (!this._prevShoulder) this._heaveVel -= 0.16;
      push += Math.sin(this.s * 2.6) * 0.11 * chassis.shoulderWheels * clamp(absV / 22, 0.3, 1);
    } else if (absV > 16 && chassis.saturation > 0.8) {
      push += Math.sin(this.s * 1.9) * 0.25 * clamp(chassis.saturation - 0.7, 0, 0.7);
    }
    this._prevShoulder = chassis.shoulderWheels > 0;

    const spring = lerp(120, 260, chassis.stiffness);
    const damper = lerp(12, 22, chassis.stiffness);
    this._heaveVel += (-spring * this.heaveY - damper * this._heaveVel + push) * dt;
    this.heaveY = clamp(this.heaveY + this._heaveVel * dt, -0.04, 0.04);
    this._bumpPitchVel += (-spring * this._bumpPitch - damper * this._bumpPitchVel) * dt;
    this._bumpPitch += this._bumpPitchVel * dt;
  }

  /** How the body sits on its suspension, plus the kick of a gear shift. */
  _tiltBody(dt: number) {
    const { chassis } = this;
    this.shiftPitchVel += (-88 * this.shiftPitchSpring - 12 * this.shiftPitchVel) * dt;
    this.shiftPitchSpring = clamp(this.shiftPitchSpring + this.shiftPitchVel * dt, -0.045, 0.058);

    const kick = this.shiftKickTimer > 0 ? this.shiftKickTimer / 0.34 : 0;
    const shiftingUp = this.shiftCutTimer > 0 && this.shiftDir > 0;
    const surge = shiftingUp
      ? -0.06
      : kick > 0
      ? 0.26 * Math.pow(kick, 0.7) * this.shiftKickMag + this.accel * 0.018
      : clamp(this.accel * 0.018, -0.18, 0.18);
    this.camSurgeZ += (surge - this.camSurgeZ) * Math.min(1, 14 * dt);

    const softness = lerp(1, 0.4, chassis.stiffness);
    this.pitch = clamp(chassis.squat * 0.0050 * softness + this.shiftPitchSpring + this._bumpPitch, -0.07, 0.07);
    this.roll = clamp(chassis.lean * 0.0062 * softness / this.rollStiffness, -0.085, 0.085) - this.bankAngle * 0.72;
  }

  /** After a crash the wheels are locked and the wreck slides until friction stops it. */
  _slideToRest(dt: number) {
    const { chassis, _road: road } = this;
    const { controls } = chassis;
    this.braking = true;
    this.slipstream = 0;
    this._recentSlipstream = 0;
    controls.drive = 0;
    controls.brake = 0;
    controls.resist = 0.4;
    controls.grade = 0;
    controls.gust = 0;
    controls.locked = true;
    controls.handbrake = 0;
    this.handbrake = 0;
    const bounds = this._resolveBounds(this.s);
    road.curvature = this.route.getCurvature(this.s);
    road.bank = 0;
    road.left = bounds.shoulderLeftD;
    road.right = bounds.shoulderRightD;
    chassis.advance(dt, this, 0.9, 1, road);
    if (Math.hypot(this.speed, chassis.slideSpeed) < 0.35) {
      this.speed = 0;
      this.yawRate = 0;
      chassis.slideSpeed = 0;
    }
    const reach = this._cornerReach();
    if (this.d < bounds.minD + reach || this.d > bounds.maxD - reach) {
      const hitLeft = this.d < bounds.minD + reach;
      const across = chassis.acrossSpeed(this);
      this.d = hitLeft ? bounds.minD + reach : bounds.maxD - reach;
      if (hitLeft ? across < 0 : across > 0) this._strikeBarrier(Math.abs(across), hitLeft);
    }
    this.accel = chassis.accelX;
    this.lateralSlip = clamp(Math.hypot(this.speed, chassis.slideSpeed) / 14, 0, 0.9);
    this.slipAngle = 0;
    this.course = this.yawRel;
    this.steer *= Math.max(0, 1 - 6 * dt);
    this._rideTheRoad(dt, this.s, 0);
    this._tiltBody(dt);
  }

  /** How much further a turned car's corners stick out sideways than when it drives straight. */
  _cornerReach() {
    const sin = Math.abs(Math.sin(this.yawRel));
    const cos = Math.abs(Math.cos(this.yawRel));
    return Math.max(0, (this.length * sin + this.width * (cos - 1)) / 2);
  }

  /** Bounces off the barrier: the corner that hits is stopped, which turns the car along the wall. */
  _strikeBarrier(intoWall: number, hitLeft: boolean) {
    const { chassis } = this;
    const away = hitLeft ? 1 : -1;
    const noseFirst = this.yawRel * away < 0;
    const arm = (noseFirst ? 1 : -1) * this.length * 0.42 * clamp(Math.abs(this.yawRel) * 8, 0, 1);
    const inertia = chassis.yawInertia / chassis.mass;
    const blow = intoWall * (1 + BARRIER_BOUNCE) / (1 + arm * arm / inertia);
    const scrape = Math.min(Math.abs(this.speed), blow * BARRIER_FRICTION * (0.5 + this.damageResist * 0.5) + 0.012);
    chassis.push(this, -Math.sign(this.speed) * scrape, away * blow, (away * blow * arm) / inertia);
    // Whatever still presses into the wall is stopped by it
    const left = chassis.acrossSpeed(this) * away;
    if (left < 0) chassis.push(this, 0, -left * away, 0);
  }

  /** Splits a blow between two vehicles by their weight. `closing` is how fast the other comes nearer. */
  _shareBlow(npc: { length: number; width: number }, closing: number) {
    const { mass } = this.chassis;
    const npcMass = estimateMass(npc);
    const total = mass + npcMass;
    this._blow.along = closing * (1 + CAR_BOUNCE) * npcMass / total;
    this._blow.npcAlong = -closing * (1 + CAR_BOUNCE) * mass / total;
    return this._blow;
  }

  /** Turning speed from a blow along the car that lands `offset` metres right of its middle. */
  _turnFromBlow(along: number, offset: number) {
    const { chassis } = this;
    return clamp(-along * offset * chassis.mass / chassis.yawInertia, -2.2, 2.2);
  }

  /**
   * Flank against flank. A touch at the nose turns the car away, one at the tail spins it.
   * @returns {number} how fast the other vehicle is knocked sideways
   */
  _sideswipe(npc: Npc, sideSign: number, arm: number) {
    const { chassis } = this;
    const { along, npcAlong } = this._shareBlow(npc, Math.max(0.8, -sideSign * chassis.acrossSpeed(this)));
    const inertia = chassis.yawInertia / chassis.mass;
    const reach = arm * 0.7;
    const across = along / (1 + reach * reach / inertia);
    const scrape = Math.sign(this.speed - npc.v) * Math.min(Math.abs(this.speed - npc.v) * 0.25, 0.4 + across * 0.5);
    chassis.push(this, -scrape, sideSign * across, clamp((sideSign * across * reach) / inertia, -1.6, 1.6));
    return sideSign * npcAlong;
  }

  _resolveStaticObstacle(obsS: number, obsD: number, obsL: number, obsW: number, crashReason: string, events: PlayerEvent[]) {
    const hlSum = (this.length + obsL) * 0.5 - 0.14;
    const hwSum = (this.width + obsW) * 0.5 - 0.12;
    const dsGap = this.s - obsS;
    const ddGap = this.d - obsD;
    if (Math.abs(dsGap) >= hlSum || Math.abs(ddGap) >= hwSum) return false;

    const penS = hlSum - Math.abs(dsGap);
    const penD = hwSum - Math.abs(ddGap);
    const normPenS = penS / Math.max(0.5, hlSum);
    const normPenD = penD / Math.max(0.5, hwSum);
    this.collisionCount++;
    const rigCrashBoost = this.isBigRig ? 1.35 : 1.0;

    if (normPenS <= normPenD) {
      const pushSign = dsGap >= 0 ? 1 : -1;
      this.s = obsS + pushSign * (hlSum + 0.08);
      const impactMs = Math.max(pushSign < 0 ? Math.abs(this.speed) : 2.0, 2.0);
      const dmgAdd = Math.round((14 + impactMs * 1.9) * this.damageResist);
      if (impactMs >= (13.5 * rigCrashBoost) / Math.sqrt(this.damageResist) || this.damage + dmgAdd >= 100) {
        this.damage = 100;
        this.crashed = true;
        this.lastCrashReason = crashReason;
        this.chassis.push(this, -this.speed * 0.8, 0, ddGap > 0 ? -1.4 : 1.4);
        events.push({ type: 'crash', intensity: 1.0, impactMs });
      } else {
        this.damage = Math.min(99, this.damage + Math.max(3, dmgAdd));
        this.speed *= 0.45;
        events.push({ type: 'minor', intensity: clamp(impactMs / 12, 0.3, 0.9), impactMs });
      }
    } else {
      const sideSign = ddGap >= 0 ? 1 : -1;
      const obsBounds = this._resolveBounds(this.s);
      this.d = clamp(obsD + sideSign * (hwSum + 0.08), obsBounds.minD, obsBounds.maxD);
      const across = Math.abs(this.chassis.acrossSpeed(this));
      const impactMs = Math.max(across, Math.abs(this.speed) * 0.42);
      const turn = clamp(-dsGap, -this.length / 2, this.length / 2) * sideSign * across * 0.12;
      this.chassis.push(this, -this.speed * (this.isBigRig ? 0.08 : 0.20), sideSign * across * 1.1, turn);
      const dmgAdd = Math.round((12 + impactMs * 1.5) * this.damageResist);
      if (this.damage + dmgAdd >= 100 || impactMs >= (14.5 * rigCrashBoost) / Math.sqrt(this.damageResist)) {
        this.damage = 100;
        this.crashed = true;
        this.lastCrashReason = crashReason;
        events.push({ type: 'crash', intensity: 1.0, impactMs });
      } else {
        this.damage = Math.min(99, this.damage + Math.max(3, dmgAdd));
        events.push({ type: 'minor', intensity: clamp(impactMs / 10, 0.25, 0.85), impactMs });
      }
    }
    return true;
  }
}

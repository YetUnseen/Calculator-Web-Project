import type { ArchetypeId } from '../data/archetypes';
import type { CarDef, EngineTone } from '../data/cars';
import type { CustomStyle } from '../data/styling';
import type { ChassisData } from '../data/chassis';
import type { City } from './route';

export type TransmissionMode = 'AUTO' | 'SEMI' | 'MANUAL';
export type BeamMode = 'off' | 'short' | 'long';
/** -1 left, 0 off, 1 right, 2 hazard lights */
export type Signal = -1 | 0 | 1 | 2;

/** Everything the simulation needs to know about a car, with its upgrades worked in. */
export interface CarSpecs {
  carId: string;
  name: string;
  archetype: ArchetypeId;
  color: number;
  custom: CustomStyle;
  engineTone: EngineTone;
  turboLevel: number;
  turboSpoolMult: number;
  rollStiffness: number;
  steerResponseMult: number;
  highRpmBoost: number;
  exhaustLevel: number;
  earningsMult: number;
  streakRateMult: number;
  hornType: string;
  zeroTo100Sec: number;
  topSpeedKmh: number;
  maxSpeedMs: number;
  accelPower: number;
  brakePower: number;
  brakeWeatherBonus: number;
  gripMult: number;
  chassis: ChassisData;
  massMult: number;
  aeroLevel: number;
  weatherGripMult: number;
  gearCount: number;
  shiftTimeMult: number;
  damageResist: number;
  carDef: CarDef;
}

export type Zone = 'highway' | 'ramp_in' | 'city' | 'ramp_out';
export type ZoneInfo =
  | { readonly zone: 'highway'; readonly city: null; readonly inTunnel: boolean }
  | { readonly zone: 'ramp_in' | 'city' | 'ramp_out'; readonly city: City; readonly inTunnel: boolean };

export interface RoadBounds {
  minD: number;
  maxD: number;
  shoulderLeftD: number;
  shoulderRightD: number;
  hasExitLane: boolean;
  hasMergeLane: boolean;
  bankAngle: number;
}

export interface UpcomingExit {
  slot: number;
  exitS: number;
  distToExit: number;
  city: City;
  inExitLaneWindow: boolean;
  inMergeWindow: boolean;
  mergeExitS: number | null;
  exitLaneCenterD: number;
  mergeLaneCenterD: number;
}

export interface RadarInfo {
  slot: number;
  radarS: number;
  distToRadar: number;
  limitKmh: number;
  nearby: boolean;
}

export interface HazardInfo {
  slot: number;
  hazardS: number;
  distToHazard: number;
  d: number;
  length: number;
  width: number;
}

export interface BlindSpot {
  left: boolean;
  right: boolean;
  leftClose: boolean;
  rightClose: boolean;
}

/** What traffic needs to know about any vehicle around it, the player's included. */
export interface RoadUser {
  id: number;
  isPlayer: boolean;
  s: number;
  d: number;
  v: number;
  accel: number;
  braking: boolean;
  length: number;
  width: number;
}

export interface Npc extends RoadUser {
  /** The name of the person driving, if there is one. */
  driver?: string;
  typeKey: ArchetypeId;
  personality: string;
  isHeavy: boolean;
  lane: number;
  preferredLane: number;
  laneOffsetBias: number;
  desiredSpeed: number;
  timeHeadway: number;
  minGap: number;
  maxAccel: number;
  comfortDecel: number;
  politeness: number;
  lcThreshold: number;
  decisionTimer: number;
  laneChangeCooldown: number;
  passingBoostTimer: number;
  laneState: string;
  targetLane: number;
  signalTimer: number;
  blinkerDir: number;
  startD: number;
  targetD: number;
  changeElapsed: number;
  changeDuration: number;
  wantsExit: boolean;
  exitingState: string;
  exitedExitS: number | null;
  exitCountedSlot: number;
  mergeEndS: number | null;
  mergeCenterD: number;
  mergeCounted: boolean;
  coopYieldTimer: number;
  coopYieldCooldown: number;
  courtesyFlashTimer: number;
  hazardFlashTimer: number;
  emergencyYieldTimer: number;
  movedOverKey: number | string;
  code3Active: boolean;
  yaw: number;
  roll: number;
  steerAngle: number;
  bumpLatVel: number;
  spin: number;
  collisionTimer: number;
  hitCooldown: number;
  hornUrgencyTimer: number;
  hornYielding: boolean;
  glareAccum: number;
  glareFlashTimer: number;
  glareCooldown: number;
  passedByPlayer: boolean;
  paint: number;
  prevS: number;
  prevD: number;
  prevYaw: number;

  /** How the player is getting past this car, while they are. */
  _passCandidate?: boolean;
  _minPassDd?: number;
  _passRelKmh?: number;
}

/** A car in a lane: traffic, or the player, who has none of the traits of a simulated driver. */
export type LaneItem = RoadUser & Partial<Npc>;

export interface DriverSignals {
  horn: boolean;
  highBeams: boolean;
  signal: Signal;
}

export interface PlayerInput {
  throttle: number;
  brake: number;
  steer: number;
  clutch: boolean;
  handbrake: boolean;
  cruiseTargetMs: number;
  limiterTargetMs: number;
}

export interface ShiftEvent {
  type: 'shift';
  fromGear: number;
  toGear: number;
  mode: TransmissionMode;
  dir: number;
  preRpmNorm: number;
}
export type ShiftProblem =
  | { type: 'shift_grind'; reason: 'no_clutch' | 'overrev' }
  | { type: 'shift_denied'; reason: 'overrev' };
export interface CollisionEvent {
  type: 'minor' | 'crash';
  intensity: number;
  impactMs: number;
  npc?: Npc;
}
export interface PassEvent {
  type: 'clean_pass';
  relSpeedKmh: number;
  isClose: boolean;
  slipstream: boolean;
  npc: Npc;
}
export type PlayerEvent =
  | ShiftEvent
  | ShiftProblem
  | CollisionEvent
  | PassEvent
  | { type: 'thread_needle' }
  | { type: 'turbo_bov'; boost: number }
  | { type: 'backfire'; intensity: number }
  | { type: 'barrier'; intensity: number };

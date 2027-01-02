import type { ArchetypeId } from '../data/archetypes';
import type { BusStop } from './busStops';
import type { CarDef, EngineTone } from '../data/cars';
import type { CustomStyle } from '../data/styling';
import type { ChassisData } from '../data/chassis';
import type { City } from './route';

/** By itself, with paddles at the wheel, or with a stick and a clutch. */
export type TransmissionMode = 'AUTO' | 'SEMI' | 'MANUAL';
/** What a room asks for: anything, no automatic, or only the stick. */
export type GearboxRule = 'ANY' | 'SHIFT' | 'MANUAL';
export type BeamMode = 'off' | 'short' | 'long';
/** -1 left, 0 off, 1 right, 2 hazard lights */
export type Signal = -1 | 0 | 1 | 2;

/** Everything the simulation needs to know about a car, with its upgrades worked in. */
/** What came of turning the key: the engine starts or stops, or what has to happen first. */
export type KeyTurn = 'starts' | 'stops' | 'moving' | 'busy';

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
  radarS: number;
  distToRadar: number;
  limitKmh: number;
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

/** How someone drives, see `TEMPERS` in traffic.ts. */
export type Temper = 'calm' | 'commuter' | 'brisk' | 'spirited' | 'heavy';
/**
 * Somebody whom the player has annoyed: right behind the player, on the way to the shoulder because the player went there or because of the
 * lights, out of the car and waiting there, or sitting beside it after a fight. And those who have to do with the police: waved out of traffic,
 * standing there while their papers are looked at, and a police car that stands behind the player.
 */
export type Feud = '' | 'tails' | 'follows' | 'pulls over' | 'out' | 'beaten' | 'waved' | 'checked' | 'checks';

/** Keeping its lane, wanting to leave it, or on the way over; EXITING on its way off the road, MERGING coming onto it, CALLING at a bus stop. */
export type LaneState = 'KEEP' | 'SIGNALING' | 'CHANGING' | 'EXITING' | 'MERGING' | 'CALLING';

export interface Npc extends RoadUser {
  /** The name of the person driving, if there is one. */
  driver?: string;
  typeKey: ArchetypeId;
  temper: Temper;
  isHeavy: boolean;

  /** 0 to 3, and 4 for the hard shoulder or the lane of an exit. */
  lane: number;
  targetLane: number;
  /** The lane they like to return to. */
  preferredLane: number;
  laneState: LaneState;
  /** Whether they have to change lanes, rather than would like to. */
  forced: boolean;
  /** Seconds until they begin to change, then how long they have been waiting. */
  signalTimer: number;
  waited: number;
  blinkerDir: number;
  /** Who lets them in. */
  letBy: number;
  decisionTimer: number;
  laneChangeCooldown: number;

  desiredSpeed: number;
  timeHeadway: number;
  minGap: number;
  maxAccel: number;
  comfortDecel: number;
  /** The acceleration they are after; `accel` follows it as fast as a foot moves. */
  wanted: number;
  /** Seconds until they notice that the car in front has left. */
  dozing: number;
  reaction: number;
  /** Drives closer for a while after moving into a gap; 1 is the usual distance. */
  squeeze: number;
  /** Beside someone for so many seconds, and what they do about it. */
  besideTimer: number;
  nudge: number;
  nudgeTimer: number;
  /** Seconds left of making way, and until they can be asked again. */
  yieldTimer: number;
  yieldPause: number;
  letPause: number;

  /** Speed across the road, and where in the lane they drive: when rolling, and when queueing. */
  vd: number;
  laneOffsetBias: number;
  queueOffset: number;
  /** Metres they keep aside from someone too close, or from a wreck. */
  dodge: number;
  /** A push from a collision. */
  bumpLatVel: number;
  spin: number;

  /** What they see of the road, looked at now and then: the speed it allows, its edges, and how the limit compares. */
  cap: number;
  local: number;
  minD: number;
  maxD: number;
  /** Where the hard shoulder is driven on here, and whether it can go on being used. */
  shoulderD: number;
  shoulderOpen: boolean;
  /** At a toll plaza, where everyone keeps to a lane. */
  gated: boolean;
  /** Where the lane ends that they come from. */
  mergeEndS: number | null;
  /** On a side road: where its island ends, so that they can change lanes again. */
  clearS: number;
  /** The stop where a bus calls next, and how many seconds it still has to stand there. */
  stop: BusStop | null;
  wait: number;

  wantsExit: boolean;
  exitingState: string;
  exitedExitS: number | null;
  exitCountedSlot: number;
  /** On a ramp that still runs beside the road: how far right of the road's middle that of the ramp is, and how far it has turned away. */
  aside: number;
  turned: number;
  /** Seconds a wreck stays where it is; counts only after a hard blow. */
  wreck: number;
  /** How angry the player's lights have made them, 0 to 1, what comes of it, and for how many seconds so far. */
  anger: number;
  feud: Feud;
  feudTime: number;
  /** They have had their quarrel, or do not want one. */
  settled: boolean;
  /** How long the player has held them up, and seconds until they flash their lights or lean on the horn again. */
  heldUp: number;
  flashPause: number;
  hornPause: number;
  /** Their high beams are flashed for so many more seconds. */
  flashTimer: number;
  /** The player made room for them. */
  letIn: boolean;
  /** Where on the shoulder they have to stop, if the police want them to. */
  spot: number;
  /** How far they drift about in their lane, in metres, and how unsteady their foot is. */
  sway: number;
  /** Whether they look at their phone now and then, seconds until they do and until they look up again, and how far that took them aside. */
  strays: boolean;
  /** How fast somebody drives backwards along the shoulder, in metres per second. */
  backing: number;
  awayIn: number;
  away: number;
  drift: number;
  /** Whether they tell others where they are going, and seconds until they notice that the blinker is still on. */
  blinks: boolean;
  blinkOff: number;
  /** Metres they keep away from a lorry beside them. */
  shy: number;
  /** Seconds of driving slowly after a knock. */
  shaken: number;

  courtesyFlashTimer: number;
  hazardFlashTimer: number;
  /** Lights and siren: on duty, or for so many seconds because of the player. */
  code3Active: boolean;
  beaconTimer: number;
  yaw: number;
  roll: number;
  steerAngle: number;
  collisionTimer: number;
  hitCooldown: number;
  glareAccum: number;
  glareFlashTimer: number;
  glareCooldown: number;
  passedByPlayer: boolean;
  paint: number;
  prevS: number;
  prevD: number;
  prevYaw: number;

  /** Places in the lists of their lane and of the one they want. */
  at: number;
  at2: number;

  /** How the player is getting past this car, while they are. */
  _passCandidate?: boolean;
  _minPassDd?: number;
  _passRelKmh?: number;
}

/** Anything in a lane: traffic, the player, who has none of the traits of a simulated driver, or a broken-down car. */
export type LaneItem = RoadUser & Partial<Npc> & {
  /** Stands there for good: nobody waits for it to go on. */
  stuck?: boolean;
};

export interface DriverSignals {
  horn: boolean;
  highBeams: boolean;
  signal: Signal;
}

export interface PlayerInput {
  throttle: number;
  brake: number;
  steer: number;
  /** How much the car turns for a little of that and how quickly, 1 as usual. Full lock stays the same. */
  sensitivity?: number;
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
  | { type: 'shift_grind'; reason: 'no_clutch' | 'overrev' | 'moving' }
  | { type: 'shift_denied'; reason: 'overrev' };
export interface CollisionEvent {
  type: 'minor' | 'crash';
  intensity: number;
  impactMs: number;
  npc?: Npc;
  /** The patrol car at a speed trap was hit. */
  patrol?: boolean;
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

import { LANE, wide } from '../core/lanes';
import { clamp, lerp, smoothstep } from '../core/math';
import type { Weather } from '../data/weather';
import { ARCHETYPES, type ArchetypeId, EVERYDAY_PALETTE, VAN_PALETTE, BUS_PALETTE } from '../data/archetypes';
import { BUS_LINES, busAt, isBus, lineOf } from '../data/buses';
import { besideGate, KEEP_LANE, speedBefore } from './tolls';
import { BAY, BAY_D, bayWidth, besideIsland, NOSE, nextStop, PLATFORM, STOP_LINE } from './busStops';
import { newFlow, Wave, type Flow } from './flow';
import type { HighwayPlayer } from './player';
import type { RoadFeatures } from './roadFeatures';
import { FORK_AFTER_EXIT, splitAt, type CityRouteController, type Parting } from './route';
import type { BusStop } from './busStops';
import type {
  BlindSpot, DriverSignals, HazardInfo, LaneItem, Npc, RadarInfo, RoadBounds, Temper, UpcomingExit, ZoneInfo
} from './types';

export const LANE_CENTERS = [-5.55, -1.85, 1.85, 5.55].map(wide);
/** The hard shoulder, which some use in a jam, and the lane of an exit: the fifth lane. */
export const SHOULDER = 4;
const LANES = 5;
const SHOULDER_D = wide(8.42);
const EXIT_LANE_D = wide(9.25);
const place = { u: 0, d: 0 };
/** The patrol car at a speed trap stands as far over as it can. */
export const PATROL_D = wide(8.72);
/** Nobody gets out of their lane before this much of the car is over the line. */
const LANE_EDGE = LANE / 2;

/** How far traffic reaches behind and ahead of the player where it is free. */
const BEHIND = 145;
const AHEAD = 560;
/** In a queue: how far behind, up to where ahead it is at its densest, and how much further apart the cars are at its far end. */
const QUEUE_BEHIND = 115;
const QUEUE_THIN = 2.2;
/** Cars that go this far beyond either end are taken away. */
const MARGIN = 35;
/** Traffic that others see too reaches those within this many metres, less in a queue, where that would be too many. */
const SHARED_REACH = 750;
const SHARED_QUEUE_REACH = 260;
export const MAX_VEHICLES = 190;
/** How fast a stop travels back through a queue, in metres per second. */
const WAVE_SPEED = 5.2;
/** Metres of lane for each police car. */
const POLICE_EVERY = 4200;

/** Steps between two looks at the cars in front, and at the road. */
const THINK_STEPS = 4;
const LOOK_STEPS = 16;

/** The speeds in each lane where the road is free, and on the shoulder. */
const LANE_SPEEDS_KMH = [[126, 150], [113, 133], [100, 120], [88, 108], [60, 80]] as const;

interface Traits {
  speedKmh: number;
  headway: number;
  gap: number;
  pull: number;
  brake: number;
  reaction: number;
  /** How likely they let others in, and make way. */
  polite: number;
  yields: number;
  /** How much faster another lane has to be, in metres per second. */
  gain: number;
}

const TEMPERS: Record<Temper, Traits> = {
  calm: { speedKmh: -7, headway: 1.6, gap: 3.5, pull: 0.85, brake: 1.9, reaction: 0.95, polite: 0.95, yields: 0.95, gain: 3.4 },
  commuter: { speedKmh: 0, headway: 1.32, gap: 2.8, pull: 1, brake: 2.2, reaction: 0.72, polite: 0.75, yields: 0.9, gain: 2.5 },
  brisk: { speedKmh: 6, headway: 1.12, gap: 2.3, pull: 1.15, brake: 2.6, reaction: 0.55, polite: 0.5, yields: 0.7, gain: 1.8 },
  spirited: { speedKmh: 12, headway: 0.92, gap: 1.9, pull: 1.3, brake: 3, reaction: 0.42, polite: 0.25, yields: 0.45, gain: 1.2 },
  heavy: { speedKmh: 0, headway: 1.65, gap: 3.4, pull: 1, brake: 1.7, reaction: 0.9, polite: 0.8, yields: 0.75, gain: 4 }
};

const KMH_TO_MS = 1 / 3.6;

/** How angry one flash of the lights makes someone, how likely they stop for it once they have had enough, and how likely they get out when called. */
const ANGER: Record<Temper, { flash: number; stops: number; comes: number }> = {
  calm: { flash: 0.16, stops: 0.08, comes: 0.35 },
  commuter: { flash: 0.2, stops: 0.17, comes: 0.55 },
  brisk: { flash: 0.25, stops: 0.28, comes: 0.8 },
  spirited: { flash: 0.3, stops: 0.42, comes: 0.95 },
  heavy: { flash: 0.18, stops: 0.18, comes: 0.6 }
};
const ENOUGH = 0.55;
/** For how many seconds each puts up with a player who is in their way, and how much longer in the lanes further right, where nobody is in a hurry. */
const PATIENCE: Record<Temper, number> = { calm: 26, commuter: 10, brisk: 5, spirited: 2.6, heavy: 16 };
const PATIENCE_IN_LANE = [1, 1.5, 3, 6, 9];
/** How likely each comes after the player once they have had enough. */
const COMES_AFTER: Record<Temper, number> = { calm: 0.12, commuter: 0.4, brisk: 0.7, spirited: 0.95, heavy: 0.3 };
/** How long somebody stays behind the player, and how far away one has to get until they give up. */
const TAILS_SECONDS = 42, TAILS_METRES = 240;
/** From how little anger on somebody stops when the player does. */
const SORE = 0.25;
/** How likely each forgets the blinker. */
const NO_BLINKER: Record<Temper, number> = { calm: 0.03, commuter: 0.1, brisk: 0.2, spirited: 0.38, heavy: 0.04 };
/** How far before a speed camera each begins to slow down. */
const CAMERA_AHEAD: Record<Temper, number> = { calm: 330, commuter: 290, brisk: 190, spirited: 130, heavy: 300 };
/** How far ahead somebody notices that the lights are meant for them, and how soon after one flash the next one counts. */
const FLASHED_WITHIN = 75, BETWEEN_FLASHES = 0.22;
/** How long someone looks for a place to stop, and waits there for the player. */
const LOOKS_SECONDS = 45, WAITS_SECONDS = 26, WAITS_MOST_SECONDS = 75, SITS_SECONDS = 25;
/** The room somebody who drives back to the player leaves between the cars, for what comes next. */
const BACKS_TO_METRES = 10;
/** How fast someone goes in each lane on the way to the shoulder. */
const PULL_OVER_MS = [32, 30, 26, 19];
/** How near a car has to stand for its driver to be called out. */
const CALL_ALONG = 11, CALL_AWAY = 6;

export function createRng(seed: number) {
  let state = (seed >>> 0) || 190311;
  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const DRY = { speed: 1, headway: 1, accel: 1, brake: 1, grip: 1 };
const WET = { speed: 0.88, headway: 1.22, accel: 0.85, brake: 0.85, grip: 0.85 };
const SNOWY = { speed: 0.74, headway: 1.42, accel: 0.7, brake: 0.72, grip: 0.66 };

function manners(weather: Weather) {
  if (weather.precip === 'snow') return SNOWY;
  return weather.precip === 'rain' ? WET : DRY;
}

/** A paint colour that suits the kind of car. `rng` returns 0 to 1. */
export function pickPaint(archetype: ArchetypeId, rng: () => number) {
  if (archetype === 'taxi') return 0xf5b800;
  if (archetype === 'police') return 0x111827;
  const line = lineOf(archetype);
  if (line) return line.paint;
  const palette = archetype === 'van' ? VAN_PALETTE : archetype === 'bus' ? BUS_PALETTE : EVERYDAY_PALETTE;
  return palette[Math.floor(rng() * palette.length)];
}

/** What kinds of car there are in each lane on the open road and in town: each with the share up to which a random number picks it. */
type Mix = readonly (readonly [until: number, type: ArchetypeId])[];
const ROAD_MIX: readonly Mix[] = [
  [[0.34, 'coupe'], [0.66, 'sedan'], [0.8, 'wagon'], [0.86, 'ev_hyper'], [0.91, 'drift_coupe'], [1, 'suv']],
  [[0.07, 'pickup'], [0.2, 'hatchback'], [0.5, 'sedan'], [0.65, 'wagon'], [0.82, 'suv'], [0.88, 'taxi'], [0.92, 'ev_hyper'], [0.95, 'drift_coupe'], [1, 'coupe']],
  [[0.05, 'semi'], [0.09, 'bus'], [0.15, 'van'], [0.25, 'pickup'], [0.42, 'hatchback'], [0.66, 'sedan'], [0.78, 'wagon'], [0.9, 'suv'], [1, 'taxi']],
  [[0.18, 'semi'], [0.26, 'bus'], [0.4, 'van'], [0.56, 'pickup'], [0.74, 'hatchback'], [0.84, 'wagon'], [0.92, 'taxi'], [1, 'suv']]
];
const TOWN_MIX: readonly Mix[] = [
  [[0.16, 'taxi'], [0.42, 'sedan'], [0.6, 'coupe'], [0.76, 'suv'], [0.87, 'hatchback'], [0.94, 'ev_hyper'], [1, 'drift_coupe']],
  [[0.2, 'taxi'], [0.42, 'sedan'], [0.61, 'hatchback'], [0.79, 'suv'], [0.91, 'coupe'], [0.96, 'ev_hyper'], [1, 'drift_coupe']],
  [[0.24, 'taxi'], [0.36, 'bus'], [0.55, 'hatchback'], [0.77, 'sedan'], [0.91, 'suv'], [1, 'van']],
  [[0.24, 'taxi'], [0.42, 'bus'], [0.58, 'van'], [0.76, 'hatchback'], [0.9, 'sedan'], [1, 'suv']]
];
/** How fast a bus pulls into the side road of a stop, and how often one stands there already when the player gets near. */
const BAY_SPEED = 14.5;
const BUS_WAITS = 0.6;
const SHOULDER_MIX: Mix = [[0.3, 'sedan'], [0.55, 'hatchback'], [0.72, 'taxi'], [0.88, 'suv'], [1, 'coupe']];

function createEmptyStats() {
  return {
    spawned: 0,
    despawned: 0,
    laneChangesStarted: 0,
    laneChangesCompleted: 0,
    laneChangesAborted: 0,
    /** How often a car had to be held back from driving through another one. */
    npcCollisions: 0,
    hornYields: 0,
    cooperativeYields: 0,
    exitsTaken: 0,
    onRampMerges: 0,
    busStops: 0
  };
}

/** The first in a list that is further along than `s`. */
function firstAhead(list: readonly LaneItem[], s: number) {
  let low = 0, high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle].s > s) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Sorts a list that is nearly in order already, which takes no time and makes no garbage. */
function settle(list: { s: number }[]) {
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    let k = i - 1;
    while (k >= 0 && list[k].s > item.s) {
      list[k + 1] = list[k];
      k--;
    }
    list[k + 1] = item;
  }
}

/**
 * How hard to brake or accelerate behind someone `gap` metres ahead. The Intelligent Driver Model keeps the distance; where someone has just
 * moved in, it would brake far too hard, and its later version trusts that the one in front does not stop on the spot.
 */
function follow(v: number, gap: number, lead: number, leadAccel: number, headway: number, minGap: number, pull: number, brake: number) {
  const room = Math.max(gap, 0.2);
  const ratio = (minGap + Math.max(0, v * headway + (v * (v - lead)) / (2 * Math.sqrt(pull * brake)))) / room;
  const careful = pull * (1 - ratio * ratio);
  const al = Math.min(leadAccel, pull), dv = Math.max(0, v - lead);
  const trusting = al < 0 && lead * (v - lead) <= -2 * room * al ? (v * v * al) / (lead * lead - 2 * room * al) : al - (dv * dv) / (2 * room);
  if (careful >= trusting) return careful;
  return 0.05 * careful + 0.95 * (trusting + brake * Math.tanh((careful - trusting) / brake));
}

/** What somebody near the player lets them know. */
export type Mood = 'flash' | 'horn' | 'angry horn' | 'tails' | 'follows' | 'gives up' | 'thanks';

interface Options {
  /** Makes traffic repeatable. */
  seed?: number;
}

/**
 * The other cars going the player's way: how they follow, overtake, merge, exit, queue and give way.
 * Pure simulation; `TrafficView` puts the cars on screen.
 */
export class HighwayTraffic {
  vehicles: Npc[] = [];
  /** People driving in the same room. Whoever fills this list also moves them. */
  readonly others: Npc[] = [];
  /** How busy the road is where the player is. Whoever owns this keeps it up to date. */
  flow: Flow = newFlow();
  /** Without traffic there is only what was put there. */
  on = true;
  /** How many metres ahead a queue is as dense as it gets, and where it ends: fewer for slow computers. */
  queueReach: readonly [dense: number, end: number] = [230, 400];
  /** Whether the player can hit them. */
  contact = true;
  /** Someone else's traffic is shown: it is moved from outside, and does not think for itself. */
  led = false;
  /** Others see this traffic. */
  shared = false;
  /** Where people fight beside the road: nobody drives through there. */
  ring: { s: number; d: number } | null = null;
  /** Called when somebody gets out of their car because of the player. */
  onOut: ((npc: Npc) => void) | null = null;
  /** Called when somebody near the player shows what they think. */
  onMood: ((mood: Mood, npc: Npc) => void) | null = null;
  /** Nobody quarrels with the player. */
  peace = false;
  /** Whoever is so angry that they stay right behind the player. */
  private tail: Npc | null = null;
  /** Whether the player is on the shoulder and slow. */
  /** Whether the player has pulled over, or is about to. */
  playerAside = false;
  /** The police are busy with the player, so nobody else picks a quarrel. */
  lawful = false;
  /** Who drives ahead of the player in their lane, and how far away. */
  private playerLead: LaneItem | null = null;
  private playerRoom = Infinity;
  /** Who was behind the player a moment ago: whoever is there now and was not then has been cut off. */
  private seenBehind = 0;
  private dt = 1 / 60;
  private sinceFlash = 9;
  /** Called when the player hits a car of someone else's traffic. */
  onHit: ((npc: Npc, along: number, across: number, turn: number) => void) | null = null;
  /** The patrol car at the next speed trap has its lights on for so many seconds. */
  patrolTimer = 0;
  rng: () => number;
  simTime = 0;
  nextId = 1;
  stats = createEmptyStats();

  /** Everything in each lane, in order along the road. Cars on their way from one lane to another are in both. */
  private readonly lanes: LaneItem[][] = Array.from({ length: LANES }, () => []);
  private readonly wave: Wave;
  private readonly _around: Npc[] = [];
  private readonly player: LaneItem = {
    id: -1, isPlayer: true, s: 0, d: 0, v: 0, accel: 0, braking: false, length: 4.58, width: 1.88, vd: 0, targetLane: -1, letBy: 0, stuck: false
  };
  private playerLane = 2;
  private playerStands = 0;
  /** Those who signal, and wait for a gap. */
  private readonly askers: LaneItem[] = [];
  /** The police cars on the road. */
  private readonly patrols: Npc[] = [];
  /** Broken-down and parked cars on the shoulder nearby. */
  private readonly parked: LaneItem[] = [];
  /** Those who stayed on the road that the player left last. */
  readonly leftBehind: Npc[] = [];
  /** What stands on the road itself. */
  private readonly wrecks: LaneItem[] = [];
  /** The police car that has just written the player up, and for how long it follows. */
  private chaser: Npc | null = null;
  private chase = 0;
  /** Up to where the bus stops ahead have been looked at, to put a bus there. */
  private stopsTo = 0;

  private readonly route: CityRouteController;
  private readonly features: RoadFeatures;
  private tick = 0;
  /** Only one car begins to change lanes in each step, so that the next one sees it. */
  private moving = false;
  private mods = DRY;
  private dark = false;
  private back = 0;
  private front = 0;
  private near = 0;
  /** The next gaps at both ends of each lane. */
  private readonly nextAhead = new Float64Array(LANES);
  private readonly nextBehind = new Float64Array(LANES);
  /** When to try again after nobody suitable turned up. */
  private readonly holdAhead = new Float64Array(LANES);
  private readonly holdBehind = new Float64Array(LANES);
  private readonly tops: (LaneItem | null)[] = new Array(LANES).fill(null);
  private readonly tails: (LaneItem | null)[] = new Array(LANES).fill(null);
  /** What `behind` found: how far it is to the next one, and who that is. */
  private gap = Infinity;
  private lead: LaneItem | null = null;

  private readonly _blindSpot: BlindSpot = { left: false, right: false, leftClose: false, rightClose: false };
  private readonly _bounds = {} as RoadBounds;
  private readonly _hazard = {} as HazardInfo;
  private readonly _radar = {} as RadarInfo;
  private readonly _exit = {} as UpcomingExit;

  constructor(route: CityRouteController, features: RoadFeatures, { seed }: Options = {}) {
    this.route = route;
    this.features = features;
    this.rng = seed !== undefined ? createRng(seed) : Math.random;
    this.wave = new Wave(() => this.rng());
  }

  // --- Cars -----------------------------------------------------------------------------------

  private pick(mix: Mix) {
    const r = this.rng();
    for (const [until, type] of mix) if (r < until) return type;
    return mix[mix.length - 1][1];
  }

  /** @param room metres of lane that this car has for itself: the fewer cars there are, the more of them are police */
  private pickType(lane: number, isCity: boolean, room: number): ArchetypeId {
    if (lane === SHOULDER) return this.pick(SHOULDER_MIX);
    if (lane < 3 && this.rng() < clamp((room / POLICE_EVERY) * 1.33, 0.002, 0.05)) return 'police';
    if (isCity) return this.pick(TOWN_MIX[lane]);
    // City buses are common on the D-100
    if (this.route.map && lane >= 2 && this.rng() < 0.08) return 'bus';
    const type = this.pick(ROAD_MIX[lane]);
    // Lorries keep away from the rush hour, as they have to in Istanbul
    return type === 'semi' && this.rng() < this.flow.packed * 0.6 ? 'van' : type;
  }

  private pickTemper(type: ArchetypeId): Temper {
    if (type === 'semi' || type === 'van' || isBus(type)) return 'heavy';
    const r = this.rng();
    if (type === 'coupe' || type === 'police' || type === 'ev_hyper' || type === 'drift_coupe') return r < 0.32 ? 'spirited' : r < 0.78 ? 'brisk' : 'commuter';
    if (type === 'taxi') return r < 0.3 ? 'commuter' : r < 0.7 ? 'brisk' : 'spirited';
    return r < 0.24 ? 'calm' : r < 0.66 ? 'commuter' : r < 0.9 ? 'brisk' : 'spirited';
  }

  createNPC(s: number, lane: number, initialSpeedMs?: number, forcedTypeKey?: ArchetypeId): Npc {
    const { rng } = this;
    const safeLane = clamp(lane, 0, SHOULDER);
    const zoneInfo = this.route.getZoneInfo(s);
    const isCity = zoneInfo.zone === 'city';
    let typeKey = forcedTypeKey || this.pickType(safeLane, isCity, 110);
    const at = typeKey === 'bus' ? this.route.map?.where(s) : null;
    if (at && !at.raw.motorway) typeKey = busAt(at.s, rng);
    const spec = ARCHETYPES[typeKey];
    const temper = this.pickTemper(typeKey), traits = TEMPERS[temper];
    const isHeavy = temper === 'heavy';
    const long = typeKey === 'semi' || isBus(typeKey);
    const quick = typeKey === 'coupe' || typeKey === 'police' || typeKey === 'ev_hyper' || typeKey === 'drift_coupe';

    const [slow, fast] = LANE_SPEEDS_KMH[safeLane];
    const most = spec.maxSpeedKmh > 0 ? spec.maxSpeedKmh * (temper === 'spirited' ? 1.12 : temper === 'brisk' ? 1.07 : 1.02) : 145;
    const desiredSpeed = clamp(lerp(slow, fast, rng()) + traits.speedKmh, 74, Math.min(most, 155)) * KMH_TO_MS;
    const r = rng();
    const preferredLane = long ? 3 : isHeavy || typeKey === 'pickup' ? (r < 0.78 ? 3 : 2) : quick ? (r < 0.5 ? 1 : 2) : r < 0.22 ? 1 : r < 0.66 ? 2 : 3;
    const pull = quick ? 2.2 : typeKey === 'semi' ? 0.8 : isBus(typeKey) ? 0.95 : typeKey === 'van' ? 1.2 : 1.55;
    // Most cars stand a little to one side of their lane in a queue, to see past the one in front
    const aside = isHeavy ? (rng() - 0.5) * 0.4 : safeLane === 0 && r < 0.5 ? -0.75 - rng() * 0.17 : (Math.floor(r * 3) - 1) * (0.62 + rng() * 0.2) + (rng() - 0.5) * 0.24;
    const laneOffsetBias = (rng() - 0.5) * (isHeavy ? 0.12 : 0.3);
    const code3Active = typeKey === 'police' && safeLane === 0 && this.flow.packed < 0.5 && rng() < 0.35;

    const npc: Npc = {
      id: this.nextId++,
      isPlayer: false,
      typeKey,
      temper,
      isHeavy,
      length: spec.length,
      width: spec.width,
      s,
      d: this.centre(safeLane) + laneOffsetBias,
      v: initialSpeedMs !== undefined ? initialSpeedMs : desiredSpeed,
      accel: 0,
      braking: false,

      lane: safeLane,
      targetLane: safeLane,
      preferredLane,
      laneState: 'KEEP',
      forced: false,
      signalTimer: 0,
      waited: 0,
      blinkerDir: 0,
      letBy: 0,
      decisionTimer: 0.3 + rng() * 1.4,
      laneChangeCooldown: 2 + rng() * 10,

      desiredSpeed: code3Active ? Math.max(desiredSpeed, 140 * KMH_TO_MS) : desiredSpeed,
      timeHeadway: traits.headway * (0.84 + rng() * 0.32),
      minGap: traits.gap * (0.72 + rng() * 0.62),
      maxAccel: pull * traits.pull * (0.9 + rng() * 0.2),
      comfortDecel: traits.brake * (0.9 + rng() * 0.2),
      wanted: 0,
      dozing: 0,
      reaction: traits.reaction * (0.6 + rng() * 0.9),
      squeeze: 1,
      besideTimer: 0,
      nudge: 1,
      nudgeTimer: 0,
      yieldTimer: 0,
      yieldPause: 0,
      letPause: rng() * 4,

      vd: 0,
      laneOffsetBias,
      queueOffset: aside,
      dodge: 0,
      bumpLatVel: 0,
      spin: 0,

      cap: 99,
      local: 1,
      minD: -20,
      maxD: 20,
      shoulderD: SHOULDER_D,
      shoulderOpen: true,
      gated: false,
      mergeEndS: null,
      clearS: -Infinity,
      stop: this.nextStop(typeKey, s + 30),
      wait: 0,

      wantsExit: !isCity && !code3Active && safeLane < SHOULDER && rng() < lerp(0.22, 0.07, this.flow.packed),
      exitingState: 'NONE',
      exitedExitS: null,
      exitCountedSlot: -1,
      aside: 0,
      turned: 0,
      wreck: 0,
      shaken: 0,
      anger: 0,
      feud: '',
      feudTime: 0,
      settled: false,
      heldUp: 0,
      flashPause: 0,
      hornPause: 0,
      flashTimer: 0,
      backing: 0,
      letIn: false,
      spot: 0,
      sway: isHeavy ? 0.04 + rng() * 0.06 : 0.05 + rng() ** 2 * 0.19,
      strays: typeKey !== 'police' && !long && rng() < 0.24,
      awayIn: 4 + rng() * 26,
      away: 0,
      drift: 0,
      blinks: rng() > NO_BLINKER[temper],
      blinkOff: 0,
      shy: 0,

      courtesyFlashTimer: 0,
      hazardFlashTimer: 0,
      code3Active,
      beaconTimer: 0,
      yaw: 0,
      roll: 0,
      steerAngle: 0,
      collisionTimer: 0,
      hitCooldown: 0,
      glareAccum: 0,
      glareFlashTimer: 0,
      glareCooldown: 0,
      passedByPlayer: false,
      paint: pickPaint(typeKey, rng),
      prevS: s,
      prevD: 0,
      prevYaw: 0,
      at: -1,
      at2: -1
    };
    if (isCity && initialSpeedMs === undefined) npc.v = Math.min(npc.v, this.townSpeed(npc, zoneInfo));
    this.look(npc);
    npc.d = this.centre(safeLane, npc) + this.aside(npc, safeLane);
    npc.prevD = npc.d;

    this.vehicles.push(npc);
    this.stats.spawned++;
    return npc;
  }

  /** Someone who drives for themselves, for `others`. */
  createDriver(name: string, typeKey: ArchetypeId, s: number): Npc {
    const npc = this.createNPC(s, 1, 0, typeKey);
    this.vehicles.pop();
    this.stats.spawned--;
    npc.driver = name;
    npc.code3Active = false;
    npc.passedByPlayer = true;
    return npc;
  }

  removeNPCAt(index: number) {
    this.vehicles.splice(index, 1);
    this.stats.despawned++;
  }

  /** Everyone the player can run into: the traffic, and people driving in the same room. */
  get around() {
    const { others, vehicles } = this;
    if (!others.length || !this.contact) return vehicles;
    const list = this._around;
    list.length = 0;
    for (const npc of vehicles) list.push(npc);
    for (const npc of others) list.push(npc);
    return list;
  }

  /** The lane that a place across the road belongs to, the shoulder included. */
  laneAt(d: number) {
    if (d > (LANE_CENTERS[3] + SHOULDER_D) / 2) return SHOULDER;
    let lane = 0;
    for (let l = 1; l < 4; l++) if (Math.abs(d - LANE_CENTERS[l]) < Math.abs(d - LANE_CENTERS[lane])) lane = l;
    return lane;
  }

  private centre(lane: number, npc?: Npc) {
    return lane < SHOULDER ? LANE_CENTERS[lane] : npc ? npc.shoulderD : SHOULDER_D;
  }

  /** How far from the middle of a lane someone drives. Those on the shoulder and those beside it leave each other room. */
  private aside(npc: Npc, lane: number) {
    const { packed, jam } = this.flow;
    if (npc.gated) return 0;
    // Nobody drives along a ruler
    const t = this.simTime * (0.34 + (npc.id % 7) * 0.03) + npc.id * 1.9;
    const loose = (npc.sway * (Math.sin(t) + 0.5 * Math.sin(t * 2.3 + 1)) + npc.shy) * smoothstep(9, 20, npc.v) + npc.drift;
    const d = lerp(npc.laneOffsetBias, npc.queueOffset, packed * (1 - smoothstep(12, 21, npc.v))) + loose;
    return lane === SHOULDER ? Math.max(d, -0.1) : lane === 3 && jam > 0 ? Math.min(d, 0.3) : d;
  }

  /** 0 to 1: whether someone is in a slow queue at the moment. */
  private queueing(npc: Npc) {
    return this.flow.packed * (1 - smoothstep(7, 16, npc.v));
  }

  // --- How many there are ---------------------------------------------------------------------

  /** Whether cars belong into a lane at all. */
  private isUsed(lane: number) {
    return lane < SHOULDER || this.flow.jam > 0.4;
  }

  /** How much further apart cars are at a place than in the middle of the queue: where nobody sees it, fewer are enough. */
  private thinning(s: number) {
    const [dense, end] = this.queueReach;
    return 1 + QUEUE_THIN * this.flow.packed * smoothstep(dense, end, s - this.near);
  }

  /** Metres of road free of cars before the next one of a lane, at random. */
  private nextGap(lane: number, v: number, s: number) {
    const { rng, flow } = this;
    if (lane === SHOULDER) return 3.5 + v * 1.1 + (rng() < 0.6 ? 0 : 5 + rng() * 22);
    const close = (2.9 * this.thinning(s) + v * lerp(1.25, 0.95, flow.jam) * this.mods.headway) * (0.75 + rng() * 0.5);
    if (flow.packed >= 1) return close;
    const usual = 1 / (flow.density * [0.8, 1.1, 1.1, 1][lane]), least = 9 + v * 1.1 * this.mods.headway;
    const loose = least + Math.max(6, usual - 5 - least) * -Math.log(1 - rng() * 0.97);
    return lerp(loose, close, flow.packed);
  }

  /** How fast the far end of the queue drives. Further apart, as many cars as elsewhere only come by if they are faster or slower than the player. */
  private farSpeed(lane: number) {
    const { player, wave } = this;
    const v = wave.speed[lane];
    return v > 90 ? 99 : Math.max(0, player.v + 1.6 * (v - player.v));
  }

  /** Puts a car where there is room, or returns null. */
  private put(s: number, lane: number, v: number | undefined, room: number) {
    if (this.vehicles.length >= MAX_VEHICLES) return null;
    for (const other of this.others) if (Math.abs(other.s - s) < 12 + this.flow.density * 1e3 && Math.abs(other.d - this.centre(lane)) < 2.6) return null;
    if (lane === SHOULDER) {
      for (const car of this.parked) if (s > car.s - 45 && s < car.s + 9) return null;
      if (this.route.stopNear(s, 130) || this.route.gateNear(s, 460)) return null;
    }
    const { zone } = this.route.getZoneInfo(s);
    const npc = this.createNPC(s, lane, v, this.pickType(lane, zone === 'city', room));
    // In town and on ramps nobody drives faster than that, whatever they would like
    if (v === undefined || npc.v > npc.cap) npc.v = Math.min(npc.v * this.mods.speed, npc.cap);
    return npc;
  }

  /** Fills a lane from one place to another, cars driving as those at the far end did when they were there. */
  private fillLane(lane: number, from: number, to: number, history: Float32Array, standing: number) {
    const way = Math.sign(to - from);
    const { packed } = this.flow;
    const { player } = this;
    let s = from;
    for (let guard = 0; guard < 120 && (to - s) * way > 0; guard++) {
      let v = 99;
      if (packed > 0) {
        const ago = clamp(Math.floor((this.front - s) / WAVE_SPEED / 0.5), 0, history.length / LANES - 1);
        v = history[(history.length / LANES - 1 - ago) * LANES + lane];
        // The player begins at a standstill, so those around do as well
        if (standing) v = Math.min(v, Math.sqrt(1.5 * Math.max(0, Math.abs(s - player.s) - standing)));
      }
      const gap = this.nextGap(lane, Math.min(v, 33), s);
      const npc = this.put(s, lane, v > 90 ? undefined : v, gap + 5);
      const length = npc?.length ?? 4.6;
      if (npc && v <= 90) npc.v = Math.min(v, npc.desiredSpeed);
      // A long one needs its room on both sides, and was put by its middle
      if (npc && length > 5) npc.prevS = npc.s += way * (length - 4.6) / 2;
      s += way * (gap + 4.6 + (length - 4.6));
    }
  }

  private history() {
    const samples = 260, list = new Float32Array(samples * LANES);
    for (let i = 0; i < samples; i++) {
      this.wave.step(0.5, this.flow);
      for (let lane = 0; lane < LANES; lane++) list[i * LANES + lane] = this.wave.speed[lane];
    }
    return list;
  }

  private reach() {
    const { player, others, flow } = this;
    let first = player.s, last = player.s;
    // People close by see this traffic too, so it reaches from the last to the first of them
    if (this.shared) {
      const reach = lerp(SHARED_REACH, SHARED_QUEUE_REACH, flow.packed);
      for (const { s } of others) {
        if (Math.abs(s - player.s) > reach) continue;
        first = Math.max(first, s);
        last = Math.min(last, s);
      }
    }
    this.near = first;
    this.front = first + lerp(AHEAD, this.queueReach[1], flow.packed);
    this.back = last - lerp(BEHIND, QUEUE_BEHIND, flow.packed);
  }

  /** Starts over around a player who stands in a lane. `flow` has to be right by now. */
  reset(playerS: number, playerLane: number, weather: Weather) {
    const { player, flow, rng, nextAhead, nextBehind } = this;
    this.vehicles.length = 0;
    this.simTime = 0;
    this.stats = createEmptyStats();
    this.mods = manners(weather);
    this.chaser = this.tail = this.playerLead = null;
    this.playerAside = false;
    this.seenBehind = 0;
    this.patrolTimer = 0;
    player.s = playerS;
    player.v = 0;
    this.playerLane = playerLane;
    this.playerStands = 0;
    this.reach();
    this.park();
    nextAhead.fill(0);
    nextBehind.fill(0);
    this.stopsTo = playerS + 40;
    if (!this.on) return;
    this.fillStops();
    const history = this.history();
    if (flow.busy < 8) {
      for (let s = playerS + 70 + rng() * 60; s < this.front; s += 165 + rng() * 60) this.putSparse(s);
      return;
    }
    const queue = flow.jam > 0.3, some = lerp(1, 0.3, flow.packed);
    for (let lane = 0; lane < LANES; lane++) {
      if (!this.isUsed(lane)) continue;
      const own = lane === playerLane;
      const ahead = queue ? (own ? 9.5 + rng() * 2.5 : rng() * 9) : (own ? 95 + rng() * 60 : 30 + rng() * 90) * some;
      const behind = queue ? (own ? 9.5 + rng() * 2.5 : ahead - 11 - rng() * 3) : (30 + rng() * 60) * some;
      this.fillLane(lane, playerS + ahead, this.front, history, queue ? 22 : 0);
      // Nobody comes from behind at full speed towards someone who has yet to start
      if (queue) this.fillLane(lane, playerS - Math.abs(behind), this.back, history, 22);
      else if (!own) this.fillLane(lane, playerS - behind, this.back, history, 0);
    }
  }

  /** The player has just asked for more or fewer cars: what is far enough away is exchanged at once. */
  refill() {
    if (!this.on || this.led) {
      if (!this.led) this.vehicles.length = 0;
      return;
    }
    const { player, flow, vehicles } = this;
    this.reach();
    const from = player.s + 170 + Math.max(0, player.v) * 5;
    for (let i = vehicles.length - 1; i >= 0; i--) if (vehicles[i].s > from - 20 || vehicles[i].s < player.s - 70) this.removeNPCAt(i);
    const history = this.history();
    if (flow.busy < 8) {
      for (let s = from; s < this.front; s += 165 + this.rng() * 60) this.putSparse(s);
      return;
    }
    for (let lane = 0; lane < LANES; lane++) if (this.isUsed(lane)) this.fillLane(lane, from + this.rng() * 15, Math.max(this.front, from + 150), history, 0);
  }

  /** One of the few cars of an empty road. */
  private putSparse(s: number, wanted = 0) {
    for (let tries = 0; tries < 6; tries++) {
      const npc = this.put(s, Math.floor(this.rng() * 4), undefined, 800);
      if (!npc || !wanted || (npc.v - this.player.v) * wanted > 1.5) return npc;
      // It would only leave again
      this.vehicles.pop();
      this.stats.spawned--;
    }
    return null;
  }

  /** Whether the player is right behind someone who takes an exit, and may be on the way there too. */
  private follows({ s }: Npc, exitS: number) {
    const { player } = this, exit = this.route._rampBeside(exitS + FORK_AFTER_EXIT + 1);
    if (!exit || player.d < wide(7.35) || player.s < exitS - 180) return false;
    const end = exitS + FORK_AFTER_EXIT + splitAt(exit).nose;
    return player.s < end && s < end + 15;
  }

  /** The player has taken an exit, and with them whoever was in the lane for it. The others drive on along the road that was left: nobody meets them any more. */
  changeRoad({ split, s, exitS }: Parting, car: HighwayPlayer) {
    const { vehicles, leftBehind } = this;
    this.player.s = car.s;
    this.player.d = car.d;
    leftBehind.length = 0;
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const npc = vehicles[i];
      if (npc.exitedExitS !== exitS || npc.d < wide(6.4)) {
        leftBehind.push(npc);
        this.removeNPCAt(i);
        continue;
      }
      if (npc.s <= s) continue;
      npc.yaw -= split.toRamp(npc.s - s, npc.d, place);
      npc.s = s + place.u;
      npc.d = place.d;
      npc.prevYaw -= split.toRamp(npc.prevS - s, npc.prevD, place);
      npc.prevS = s + place.u;
      npc.prevD = place.d;
      npc.shoulderD -= npc.aside;
      npc.maxD -= npc.aside;
      npc.aside = npc.turned = 0;
    }
  }

  /** Someone who was only looked at until now joins in, if there is room. */
  adopt(typeKey: ArchetypeId, s: number, d: number, v: number, paint: number): Npc | null {
    const lane = this.laneAt(d);
    if (this.led || [this.player, ...this.vehicles].some((other) => Math.abs(other.s - s) < 12 && Math.abs(other.d - d) < 2.4)) return null;
    const npc = this.createNPC(s, lane, v, typeKey);
    npc.d = npc.prevD = d;
    npc.paint = paint;
    npc.wantsExit = false;
    return npc;
  }

  /** Takes away who is out of sight, and brings new ones to both ends of every lane. */
  private supply(zone: string) {
    const { vehicles, tops, tails, player, flow, nextAhead, nextBehind, wave, rng } = this;
    const { front, back } = this;
    tops.fill(null);
    tails.fill(null);
    let first = -Infinity, last = Infinity;
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const npc = vehicles[i];
      const left = npc.exitedExitS !== null && npc.d > wide(7.5) && npc.s > npc.exitedExitS + 25 && zone === 'highway' && !this.follows(npc, npc.exitedExitS);
      if (left || (npc.s < back - MARGIN && npc !== this.chaser) || npc.s > front + MARGIN) {
        this.removeNPCAt(i);
        continue;
      }
      first = Math.max(first, npc.s);
      last = Math.min(last, npc.s);
      for (let lane = npc.lane; ; lane = npc.targetLane) {
        if (!tops[lane] || tops[lane]!.s < npc.s) tops[lane] = npc;
        if (!tails[lane] || tails[lane]!.s > npc.s) tails[lane] = npc;
        if (lane === npc.targetLane) break;
      }
    }
    if (!this.on) return;
    if (flow.busy < 8) {
      // So few that they are counted
      const wanted = Math.round((front - back) * 0.0052);
      if (vehicles.length > wanted + 2 && this.tick % 30 === 0) {
        // Left over from a busier place: whoever is far enough away goes first
        const end = vehicles[vehicles.length - 1].s > player.s + 330 ? vehicles.length - 1 : 0;
        if (end || vehicles[0].s < player.s - 90) this.removeNPCAt(end);
      }
      if (vehicles.length >= wanted || this.tick % 12) return;
      const ahead = front - Math.max(first, player.s) > 130, behind = Math.min(last, player.s) - back > 110;
      if (ahead && (player.v > 31 || !behind || rng() < 0.3)) this.putSparse(front, -1);
      else if (behind && player.v < 44) this.putSparse(back, 1);
      return;
    }
    if (tails[this.playerLane] === null || tails[this.playerLane]!.s > player.s) tails[this.playerLane] = player;
    for (let lane = 0; lane < LANES; lane++) {
      if (!this.isUsed(lane)) continue;
      const top = tops[lane], tail = tails[lane];
      const far = Math.min(this.farSpeed(lane), 99);
      const gone = top ? front - top.s - top.length / 2 - 2.5 : Infinity;
      if (gone > nextAhead[lane] && this.tick >= this.holdAhead[lane]) {
        const npc = this.put(front, lane, undefined, nextAhead[lane] + 5);
        if (npc) {
          npc.v = Math.min(npc.v, far, top && gone < 60 ? top.v + 2 : 99);
          // Whoever is faster than the player does not come into sight from behind, but leaves it there
          if (flow.packed < 0.5 && npc.v > player.v + 1) this.holdAhead[lane] = this.takeBack();
          else {
            if (top) npc.s = npc.prevS = Math.max(npc.s, top.s + (top.length + npc.length) / 2 + 2);
            nextAhead[lane] = this.nextGap(lane, Math.min(npc.v, wave.speed[lane]), front);
          }
        }
      }
      const open = tail ? tail.s - tail.length / 2 - back - 2.5 : Infinity;
      if (open > nextBehind[lane] && this.tick >= this.holdBehind[lane]) {
        const npc = this.put(back, lane, undefined, nextBehind[lane] + 5);
        if (npc) {
          // Slow enough to stop behind the last one in comfort
          const room = Math.max(0, open - 6);
          if (tail) npc.v = Math.min(npc.v, Math.sqrt(tail.v * tail.v + 2.6 * room), flow.packed > 0.5 ? tail.v + 3 : 99);
          if (npc.v < player.v + (flow.packed > 0.5 ? 0.2 : 1)) this.holdBehind[lane] = this.takeBack();
          else {
            npc.s = npc.prevS = back - (npc.length - 4.6) / 2;
            nextBehind[lane] = this.nextGap(lane, Math.min(npc.v, 40), back);
          }
        }
      }
    }
  }

  /** Undoes the last `put`. Gives the step at which to try again. */
  private takeBack() {
    this.vehicles.pop();
    this.stats.spawned--;
    return this.tick + 15;
  }

  /** Now and then someone comes up a ramp, well before the player gets there. */
  private feedRamp(zone: string) {
    if (zone !== 'highway' || this.route.map || this.flow.busy < 8 || this.tick % 20 || this.rng() > 0.1 + this.flow.packed * 0.1 || this.vehicles.length >= MAX_VEHICLES) return;
    const { player } = this;
    const exit = this.route.getUpcomingExitInfo(Math.min(player.s + 430, this.front - 60), this._exit);
    const from = (exit.mergeExitS ?? NaN) + 190;
    if (!(from > player.s + 210 && from < this.front)) return;
    for (const npc of this.vehicles) if (npc.lane === SHOULDER && Math.abs(npc.s - from) < lerp(32, 13, this.flow.packed)) return;
    const r = this.rng();
    const queue = Math.min(this.farSpeed(3), 99);
    const npc = this.createNPC(from, SHOULDER, Math.min(68 * KMH_TO_MS * this.mods.speed, queue + 3), r < 0.34 ? 'sedan' : r < 0.62 ? 'hatchback' : r < 0.82 ? 'suv' : 'pickup');
    npc.wantsExit = false;
    npc.desiredSpeed = (86 + this.rng() * 18) * KMH_TO_MS;
    npc.mergeEndS = (exit.mergeExitS as number) + 415;
    npc.laneState = 'MERGING';
    npc.targetLane = 3;
    npc.forced = true;
    npc.signalTimer = 0.6 + this.rng();
    npc.blinkerDir = -1;
  }

  // --- Bus stops ------------------------------------------------------------------------------

  /** Puts a bus at some of the stops that come into reach, as if it had been there for a while. */
  private fillStops() {
    const from = this.stopsTo, to = this.stopsTo = Math.max(from, this.front + 15);
    if (!this.route.map || this.led || to === from) return;
    for (const stop of this.route.map.stops) {
      if (stop.s < from || stop.s >= to || this.rng() > BUS_WAITS || this.vehicles.length >= MAX_VEHICLES) continue;
      const here = BUS_LINES.filter(({ line }) => stop.lines.includes(line));
      const { id } = here[Math.floor(this.rng() * here.length)];
      const npc = this.createNPC(stop.s + STOP_LINE - ARCHETYPES[id].length / 2 - 0.6, SHOULDER, 0, id);
      npc.d = npc.prevD = BAY_D;
      npc.laneState = 'CALLING';
      npc.stop = stop;
      npc.wait = 3 + this.rng() * 22;
      this.look(npc);
    }
  }

  private nextStop(type: ArchetypeId, s: number) {
    return this.route.map ? nextStop(type, s, this.route.map.stops) : null;
  }

  /** Whether a bus keeps to the right because it soon calls at a stop. */
  private nearsStop(npc: Npc) {
    return npc.stop !== null && npc.stop.s - npc.s < 800;
  }

  /** A bus pulls into the side road of its next stop, stands there for a while, and leaves. */
  private call(npc: Npc, stop: BusStop, dt: number) {
    const ds = npc.s - stop.s;
    if (npc.laneState !== 'CALLING') {
      if (ds > BAY.from + 20) {
        // Nobody let it over in time
        npc.stop = this.nextStop(npc.typeKey, npc.s);
        if (npc.laneState === 'KEEP') npc.blinkerDir = 0;
      } else if (npc.lane === 3 && npc.laneState !== 'CHANGING' && npc.wreck <= 0) {
        if (ds > BAY.from - 110) npc.blinkerDir = 1;
        if (ds < BAY.from || !this.fits(npc, SHOULDER, 0.7)) return;
        npc.laneState = 'CALLING';
        npc.targetLane = SHOULDER;
        npc.forced = false;
        npc.wait = 8 + this.rng() * 10;
        this.stats.busStops++;
      }
      return;
    }
    if (npc.wait > 0) {
      npc.blinkerDir = npc.v > 1 ? 1 : 0;
      if (npc.v < 0.3 && ds > -PLATFORM && npc.wreck <= 0) npc.wait -= dt;
      return;
    }
    npc.laneState = 'MERGING';
    npc.targetLane = 3;
    npc.forced = true;
    npc.signalTimer = 1.2;
    npc.waited = npc.letBy = 0;
    npc.blinkerDir = -1;
    npc.mergeEndS = stop.s + BAY.to - 30;
    npc.clearS = stop.s + BAY.island[1] + NOSE + npc.length / 2;
    npc.stop = this.nextStop(npc.typeKey, npc.s);
  }

  // --- What everyone sees ---------------------------------------------------------------------

  /** Broken-down cars, and the patrol car at the speed trap, stand on the shoulder. */
  private park() {
    const { parked, features, player } = this;
    parked.length = 0;
    let s = this.back;
    while (s < this.front + 200 && parked.length < 4) {
      const { hazardS, d, length, width, slot } = features.getShoulderHazardInfo(s, this._hazard);
      if (hazardS > this.front + 200) break;
      parked.push({ id: -100 - slot, isPlayer: false, s: hazardS, d, v: 0, accel: 0, braking: false, length, width, stuck: true });
      s = hazardS + 20;
    }
    const radar = features.getRadarInfo(player.s - 150, this._radar);
    if (radar.radarS < this.front + 200) {
      parked.push({ id: -50, isPlayer: false, s: radar.radarS, d: PATROL_D, v: 0, accel: 0, braking: false, length: 5.04, width: 1.9, stuck: true });
    }
    const { stop } = features;
    if (stop && !stop.carGone) parked.push({ id: -60, isPlayer: false, s: stop.carS, d: PATROL_D, v: 0, accel: 0, braking: false, length: 5.04, width: 1.9, stuck: true });
    if (this.ring && this.ring.d > LANE_CENTERS[3]) parked.push({ id: -51, isPlayer: false, ...this.ring, v: 0, accel: 0, braking: false, length: 6, width: 1.9, stuck: true });
  }

  /** Whether someone is on the way to another lane, and still in both. */
  private crosses({ lane, targetLane, laneState }: Npc) {
    return targetLane !== lane && (laneState === 'CHANGING' || laneState === 'EXITING' || laneState === 'CALLING');
  }

  /** Fills the lists of who is in which lane. */
  private sortLanes() {
    const { lanes, vehicles, player, others, wrecks, parked } = this;
    settle(vehicles);
    for (const list of lanes) list.length = 0;
    wrecks.length = this.patrols.length = 0;
    for (const npc of vehicles) {
      if (npc.typeKey === 'police' && !npc.code3Active && npc.beaconTimer <= 0) this.patrols.push(npc);
      lanes[npc.lane].push(npc);
      if (this.crosses(npc)) lanes[npc.targetLane].push(npc);
      if (npc.wreck > 0 && npc.v < 1) wrecks.push(npc);
    }
    for (let lane = 0; lane < LANES; lane++) {
      const centre = this.centre(lane);
      if (Math.abs(player.d - centre) < 2.6) lanes[lane].push(player);
      for (const other of others) if (Math.abs(other.d - centre) < 2.6) lanes[lane].push(other);
    }
    for (const car of parked) lanes[SHOULDER].push(car);
    if (player.stuck) wrecks.push(player);
    for (let lane = 0; lane < LANES; lane++) {
      const list = lanes[lane];
      settle(list);
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item.lane === lane) item.at = i;
        else item.at2 = i;
      }
    }
  }

  /** What the player does, as the others see it. */
  private watch(car: HighwayPlayer, dt: number, signal: number) {
    const { player } = this;
    player.vd = this.tick > 1 ? (car.d - player.d) / dt : 0;
    player.s = car.s;
    player.d = car.d;
    player.v = Math.max(0, car.speed);
    player.accel = car.accel;
    player.braking = car.braking || car.accel < -1.2;
    player.length = car.length;
    player.width = car.width;
    this.playerLane = Math.min(3, this.laneAt(car.d));
    // Standing with free road ahead, they are an obstacle and not part of a queue
    const ahead = this.tops[this.playerLane];
    const list = this.lanes[this.playerLane], next = list[firstAhead(list, car.s)];
    const free = !next || next.s - car.s > 26 || !ahead;
    this.playerLead = next ?? null;
    this.playerRoom = next ? next.s - car.s - (next.length + car.length) / 2 : Infinity;
    this.playerStands = player.v < 1.5 && (free || car.crashed) ? this.playerStands + dt : 0;
    player.stuck = (car.crashed && player.v < 3) || this.playerStands > 3;
    const target = signal === 1 || signal === -1 ? this.playerLane + (car.d > wide(7.4) ? 1 : 0) + signal : -1;
    if (target !== player.targetLane) player.letBy = 0;
    player.targetLane = target >= 0 && target < 4 ? target : -1;
  }

  private townSpeed(npc: Npc, { city }: ZoneInfo) {
    const limit = city?.speedLimitKmh || 78;
    const bias = { spirited: 1.08, brisk: 1.03, commuter: 0.98, calm: 0.93, heavy: 0.91 }[npc.temper];
    let kmh = clamp(limit * [1.03, 0.95, 0.86, 0.78, 0.7][npc.lane] * bias, 50, Math.max(85, limit + 5));
    // A little slower where streets cross, every 280 m
    const cross = ((npc.s % 280) + 280) % 280;
    if (cross < 24 || cross > 256) kmh *= 0.86;
    return kmh * KMH_TO_MS;
  }

  /** What the road allows here and a little ahead. Looked at now and then, as it changes slowly. */
  private look(npc: Npc) {
    const { route, mods } = this;
    const { s, v } = npc;
    const zoneInfo = route.getZoneInfo(s), { zone } = zoneInfo;
    const bounds = route.getRoadBounds(s, this._bounds);
    npc.minD = bounds.minD + npc.width / 2;
    npc.maxD = bounds.maxD - npc.width / 2;
    // In a jam people use all of the room beside an exit, and not just its lane
    const extra = bounds.hasExitLane || bounds.hasMergeLane;
    npc.shoulderD = Math.min(extra ? EXIT_LANE_D + (npc.mergeEndS === null ? this.flow.jam * ((npc.id % 3) * 1.15 - 0.5) : 0) : SHOULDER_D, npc.maxD - 0.16);
    if (npc.exitedExitS !== null && npc.laneState === 'EXITING') {
      npc.maxD = wide(13.25) + npc.aside - npc.width / 2;
      npc.shoulderD = EXIT_LANE_D + npc.aside;
    }
    const stop = route.stopNear(s, 160);
    if (stop) {
      if (npc.laneState !== 'CALLING') besideIsland(npc, stop, s, npc.d, npc.width / 2);
      npc.shoulderD = npc.laneState === 'MERGING' ? Math.min(BAY_D, npc.maxD - 0.1) : lerp(npc.shoulderD, BAY_D, bayWidth(s - stop.s));
      if (npc.lane === SHOULDER) npc.clearS = s > stop.s + BAY.island[0] - NOSE ? stop.s + BAY.island[1] + NOSE + npc.length / 2 : -Infinity;
    }
    const gate = route.gateNear(s, 900), before = gate ? s - gate.s : 0;
    npc.gated = gate !== null && before > KEEP_LANE[0] && before < KEEP_LANE[1];
    if (gate && npc.gated) besideGate(npc, gate, s, npc.d, npc.width / 2);
    // People go by the limit of the real road, more or less
    npc.local = route.map ? lerp(1, route.map.limitAt(s) / 100, 0.45) : 1;
    let cap = gate ? speedBefore(gate, s, 10.2 + (npc.id % 5) * 0.5) : 99;

    const curve = Math.max(Math.abs(route.getCurvature(s)), Math.abs(route.getCurvature(s + Math.max(25, v * 1.4))), Math.abs(route.getCurvature(s + Math.max(50, v * 2.8))) * 0.85);
    if (curve > 0.0015) {
      const hold = (npc.isHeavy ? 2.3 : npc.temper === 'spirited' ? 4 : npc.temper === 'calm' ? 2.8 : 3.3) * mods.grip;
      cap = Math.min(cap, Math.max(9, Math.sqrt(hold / curve)));
    }
    if (zone === 'city') cap = Math.min(cap, this.townSpeed(npc, zoneInfo) * mods.speed);
    else if (zone === 'ramp_in' || zone === 'ramp_out') cap = Math.min(cap, 80 * KMH_TO_MS * mods.speed);
    else {
      const radar = this.features.getRadarInfo(s, this._radar);
      if (radar.distToRadar < CAMERA_AHEAD[npc.temper] && !npc.code3Active) cap = Math.min(cap, radar.limitKmh * KMH_TO_MS * (npc.temper === 'spirited' ? 1.05 : 0.98));
    }

    // Past a wreck everyone slows down, and some have a good look
    for (const wreck of this.wrecks) {
      const ds = wreck.s - s;
      if (wreck === npc || ds < -8 || ds > 150) continue;
      const looks = npc.id % 3 === 0;
      cap = Math.min(cap, ds < 25 ? (looks ? 6.5 : 11) : lerp(11, 24, (ds - 25) / 125));
    }
    // Nobody likes to race past the police
    if (npc.typeKey !== 'police' && npc.id % 5) {
      for (const police of this.patrols) {
        const ds = police.s - s;
        if (ds > -12 && ds < 85) cap = Math.min(cap, Math.max(police.v + 2.5, 27));
      }
    }
    // ... or to drive close beside a lorry
    npc.shy = 0;
    if (!npc.isHeavy && npc.lane < SHOULDER) {
      for (let side = -1; side <= 1; side += 2) {
        const list = this.lanes[npc.lane + side];
        if (!list || npc.lane + side === SHOULDER) continue;
        for (let i = Math.max(0, firstAhead(list, s) - 1), last = i + 2; i < last && i < list.length; i++) {
          const other = list[i];
          if (other.length > 7 && Math.abs(other.s - s) < (other.length + npc.length) / 2 + 5) npc.shy -= side * 0.24;
        }
      }
    }
    npc.dodge = 0;
    if (npc.lane === 3 || npc.lane === SHOULDER) {
      let end = Infinity;
      for (const car of this.parked) if (car.s > s - 6) end = Math.min(end, car.s - s);
      // Keep away from someone on the shoulder, and do not race past
      if (npc.lane === 3 && end < 110) {
        cap = Math.min(cap, 28);
        if (end < 45) npc.dodge = -0.45;
      }
      npc.shoulderOpen = npc.laneState !== 'MERGING' && this.isUsed(SHOULDER) && end > 130 && !stop && !(gate && before > -450 && before < 60);
    }
    npc.cap = cap;
  }

  // --- Following ------------------------------------------------------------------------------

  /** How to drive behind those ahead in one lane: the next one counts fully, and two more let drivers see a stop coming. */
  private behind(npc: Npc, list: LaneItem[], at: number, squeeze: number) {
    const { mods } = this;
    const { v } = npc;
    const pull = npc.maxAccel * mods.accel, brake = npc.comfortDecel * mods.brake;
    const loose = this.thinning(npc.s);
    const headway = npc.timeHeadway * mods.headway * squeeze * lerp(1, 0.74, this.flow.jam) * (1 + 0.13 * Math.sin(this.simTime * 0.21 + npc.id * 2.4));
    const own = this.lanes[npc.lane];
    let result = 9, between = 0, seen = 0;
    this.gap = Infinity;
    this.lead = null;
    for (let i = at + 1; i < list.length && seen < 3; i++) {
      const other = list[i];
      const gap = other.s - npc.s - (other.length + npc.length) / 2;
      if (gap > 60 + v * 7) break;
      const touch = (other.width + npc.width) / 2 + 0.25 - Math.abs(other.d - npc.d);
      // Clear of us, and neither comes closer to the other
      if (touch <= 0 && list === own && (npc.lane < SHOULDER || other.stuck) && !((other.vd ?? 0) * (npc.d - other.d) > 0.12 || (other.laneState === 'CHANGING' && other.targetLane === npc.lane))) continue;
      const room = gap - between;
      between += other.length;
      if (!seen++) {
        this.gap = gap;
        this.lead = other;
        if (gap < 0) {
          result = -2;
          continue;
        }
        let minGap = npc.minGap * loose * Math.min(1, squeeze + 0.2);
        // One needs room to steer round something that stands there for good
        if (other.stuck || (other.wreck && other.v < 1)) minGap = npc.laneState === 'CHANGING' ? Math.max(0.7, touch / 0.36) : 9;
        result = follow(v, gap, other.v, Math.min(0, other.accel), headway, minGap, pull, brake);
      } else if (other.v < v - 1 || other.braking) {
        result = Math.min(result, Math.max(-1.7 * mods.brake, follow(v, room, other.v, 0, headway * seen * 0.85, npc.minGap * loose * seen * 0.9, pull, brake)));
      }
    }
    return result;
  }

  /** The speed someone would like to drive at the moment, whoever is in front. */
  private wish(npc: Npc) {
    const { mods, flow, player } = this;
    const eager = 1.13 - clamp(flow.busy - 3, 0, 12) * 0.006 - clamp(flow.busy - 15, 0, 33) * 0.0036;
    let wish = npc.desiredSpeed * mods.speed * (this.dark ? 0.95 : 1) * npc.local * eager * npc.nudge
      * (1 + (0.015 + npc.sway * 0.14) * Math.sin(this.simTime * 0.17 + npc.id * 1.7)) * (npc.away > 0 ? 0.93 : 1);
    if (npc.yieldTimer > 0) wish *= 1.08;
    if (npc.shaken > 0) wish = Math.min(wish, 14);
    if (npc.wreck > 0) wish = 0;
    if (npc.feud === 'pulls over') return Math.min(wish, npc.cap, PULL_OVER_MS[Math.min(npc.lane, 3)]);
    if (npc.feud === 'waved') return Math.min(wish, npc.cap, Math.sqrt(9 + 3.2 * Math.max(0, npc.spot - npc.s - 4)));
    if (npc.feud === 'follows') {
      const way = player.s - npc.s - 15;
      // Slow enough beside the shoulder to stop behind the player
      return Math.min(wish, npc.cap, PULL_OVER_MS[Math.min(npc.lane, 3)], way > -12 ? Math.max([99, 14, 8, 0, 0][npc.lane], player.v + Math.sqrt(4 + 4 * Math.max(0, way)) - 1) : 99);
    }
    if (npc.feud === 'tails') {
      const ds = npc.s - player.s;
      return Math.min(npc.cap * 1.25, npc.desiredSpeed * 1.3 + 4, ds > 4 ? Math.max(4, player.v * 0.7) : player.v + clamp((-ds - 10) * 0.35, -5, 12));
    }
    if (npc === this.chaser) {
      const ds = npc.s - player.s;
      // Lets the player past, then stays behind them
      wish = ds > 4 ? Math.max(5, player.v * 0.7) : Math.min(62, player.v + clamp((-ds - 15) * 0.3, -6, 14));
      return ds > 4 ? Math.min(wish, npc.cap) : wish;
    }
    wish = Math.min(wish, npc.cap);
    if (npc.stop && (npc.lane === 3 || npc.laneState === 'CALLING')) {
      const way = npc.stop.s + BAY.from - npc.s;
      if (way < 400) wish = Math.min(wish, Math.sqrt(BAY_SPEED * BAY_SPEED + 1.5 * Math.max(0, way)));
    }
    if (flow.packed > 0 && npc.lane < LANES && npc.at === this.lanes[npc.lane].length - 1) wish = Math.min(wish, this.farSpeed(npc.lane));
    return wish;
  }

  /** Settles which acceleration a driver is after. */
  private think(npc: Npc) {
    const { mods, askers, player } = this;
    const { v } = npc;
    const wish = Math.max(0.1, this.wish(npc));
    const pull = npc.maxAccel * mods.accel * clamp(1.2 - v / 75, 0.5, 1);
    let want = v <= wish ? pull * (1 - (v / wish) ** 4) : -Math.min(npc.comfortDecel * mods.brake, 0.55 * (v - wish));

    want = Math.min(want, this.behind(npc, this.lanes[npc.lane], npc.at, npc.squeeze));
    const { gap, lead } = this;
    this.judge(npc, lead, gap, wish);
    // A queue starts to move one car after the other
    if (v < 0.25 && lead && want > 0) {
      if (gap < npc.minGap + 0.4 + npc.reaction * 1.1 || npc.dozing > 0) want = -1;
    } else if (v > 1) npc.dozing = npc.reaction + (npc.strays && (npc.id + Math.floor(this.simTime / 25)) % 3 === 0 ? 1.9 : 0);

    if (npc.targetLane !== npc.lane) {
      const list = this.lanes[npc.targetLane];
      if (this.crosses(npc)) {
        if (npc.at2 >= 0) want = Math.min(want, this.behind(npc, list, npc.at2, npc.squeeze));
      } else if ((npc.forced || npc.waited > 0) && npc.s > npc.clearS - 25) {
        // Fall in with those in the other lane
        const at = firstAhead(list, npc.s - 2);
        // without bringing their own lane to a standstill for it, unless something stands there
        const creeps = v < 4 && npc.targetLane !== this.mustLeave(npc);
        if (!creeps) want = Math.min(want, Math.max(npc.forced ? -1.8 : -0.8, this.behind(npc, list, at - 1, 0.5)));
      }
    }
    // (a long bus on its way over goes on along the shoulder, as it cannot move sideways on the spot)
    if (npc.mergeEndS !== null && npc.lane === SHOULDER && !(npc.laneState === 'CHANGING' && npc.clearS > 0)) {
      want = Math.min(want, follow(v, npc.mergeEndS - npc.s - npc.length / 2, 0, 0, 0.5, 1.5, pull, 2));
    }

    if (npc.feud === 'follows' && npc.laneState !== 'CALLING' && npc.lane > 1) {
      // Brakes as hard as the player does, and comes to a stop beside the shoulder if need be
      const way = player.s - npc.s - 26;
      if (way > -10 && v > (npc.lane === 2 ? 7 : 1.5)) want = Math.min(want, follow(v, Math.max(way, 0.5), player.v, Math.min(0, player.accel), 0.4, 1, pull, 3.4));
    }
    if (npc.feud && npc.laneState === 'CALLING') {
      // Off the road first, as nobody can move sideways on the spot
      const there = npc.lane === SHOULDER && Math.abs(npc.d - npc.shoulderD) < 0.45, behind = npc.feud === 'follows' && npc.s < player.s - 4;
      // Up to the bumper of the player, or to where the police want them
      const to = npc.feud === 'waved' ? npc.spot + 4 : behind ? player.s - player.length / 2 - 9.5 : npc.s;
      const room = to - npc.s - npc.length / 2;
      if (npc.feud === 'waved' || behind) want = Math.min(want, room < 1 ? (there || room < -4 ? -2.5 : 2.6 - v) : follow(v, room, behind ? player.v : 0, 0, 0.5, 0.6, pull, 2.4));
      else want = Math.min(want, there ? -2.3 : v > 7 ? -3.2 : 4.2 - v);
    }
    if (npc.laneState === 'CALLING' && npc.stop && npc.wait > 0) {
      want = Math.min(want, follow(v, npc.stop.s + STOP_LINE - npc.s - npc.length / 2, 0, 0, 0.5, 0.5, pull, 1.3));
      // With the doors open nobody moves up
      if (v < 0.3 && npc.s > npc.stop.s - PLATFORM) want = Math.min(want, -1);
    }

    // Let someone in who signals: one car each, the next one behind the gap
    for (const asker of askers) {
      const ds = asker.s - npc.s;
      // Whoever wanted to let them in has gone past after all
      if (asker.letBy === npc.id && ds < -1) asker.letBy = 0;
      if (asker === npc || asker.targetLane !== npc.lane || npc.wreck > 0) continue;
      // A bus that leaves its stop has the right of way, so they think of it earlier
      const bus = (asker.clearS ?? -1) > 0;
      if (ds < 0.4 || ds > 12 + v * 1.3 + (bus ? v * v * 0.2 : 0)) continue;
      const room = ds - (asker.length + npc.length) / 2;
      // Side by side at a standstill, one of the two has to go, or both wait for ever
      if (room < 0 && v < 0.5 && asker.v < 0.5) {
        if (asker.letBy === npc.id) asker.letBy = 0;
        continue;
      }
      if (asker.letBy !== npc.id) {
        const traits = TEMPERS[npc.temper];
        if (asker.letBy || npc.letPause > 0 || (npc.id * 0.618) % 1 > traits.polite + (asker.forced ? 0.3 : 0)) continue;
        asker.letBy = npc.id;
        this.stats.cooperativeYields++;
        if (asker === player) npc.courtesyFlashTimer = 0.55;
      }
      npc.letPause = 7;
      want = Math.min(want, room < 1 ? -0.9 : Math.max(bus ? -2.3 : -1.5, follow(v, room, asker.v, 0, npc.timeHeadway * 0.6, 2, pull, npc.comfortDecel)));
    }

    // Steer away from a player who comes too close
    const ds = npc.s - player.s;
    if (Math.abs(ds) < (npc.length + player.length) / 2 + 2 && Math.abs(player.v - v) < 5) {
      const clear = Math.abs(npc.d - player.d) - (npc.width + player.width) / 2;
      if (clear < 0.65) npc.dodge = Math.sign(npc.d - player.d) * Math.min(0.5, (0.65 - Math.max(0, clear)) * 1.1);
    }

    // ... and closes the door to one who squeezes through between the lanes
    else if (ds > 0 && player.v > v + 2 && ds < 30 + (player.v - v) * 3 && npc.id % 6 && this.flow.jam > 0 && npc.lane < SHOULDER) {
      const beside = player.d - LANE_CENTERS[npc.lane];
      if (Math.abs(beside) > 0.9 && Math.abs(beside) < 3.2) npc.dodge = Math.sign(beside) * 0.95 - npc.queueOffset;
    }

    // The last one in a queue warns those behind
    if (v > 13 && want < -1.9 && lead && lead.v < 5 && npc.hazardFlashTimer <= 0) {
      const after = this.lanes[npc.lane][npc.at - 1];
      if (!after || npc.s - after.s > 35) npc.hazardFlashTimer = 6;
    }
    npc.wanted = clamp(want, -8.5, pull * 1.1);
  }

  // --- Changing lanes -------------------------------------------------------------------------

  /** The speed that a lane promises for the next while. */
  private prospect(npc: Npc, lane: number, wish: number) {
    const list = this.lanes[lane], { v } = npc;
    let best = wish, between = npc.length / 2, seen = 0;
    for (let i = firstAhead(list, npc.s); i < list.length && seen < 4; i++) {
      const other = list[i];
      if (other === npc) continue;
      const gap = other.s - npc.s - other.length / 2 - between;
      if (gap > 260) break;
      if (other.stuck || other.wreck) return 0;
      between += other.length;
      seen++;
      best = Math.min(best, other.v + Math.max(0, gap - npc.minGap - v * npc.timeHeadway * 0.7) / 7);
    }
    if (!seen && this.flow.packed > 0) best = Math.min(best, this.farSpeed(lane));
    return best;
  }

  /** Whether there is room in a lane beside. `firm`: 0 for someone who would like to, 1 for someone who has to. */
  private fits(npc: Npc, lane: number, firm: number) {
    const list = this.lanes[lane], at = firstAhead(list, npc.s);
    const wet = this.mods.headway;
    for (let i = at; i < at + 2 && i < list.length; i++) {
      const other = list[i];
      if (other === npc) continue;
      const gap = other.s - npc.s - (other.length + npc.length) / 2, closing = Math.max(0, npc.v - other.v);
      if (gap < (other.stuck ? 14 : 1) + npc.v * lerp(0.5, 0.18, firm) * wet + (closing * closing) / 5) return false;
    }
    for (let i = at - 1; i >= 0 && i > at - 3; i--) {
      const other = list[i];
      if (other === npc) continue;
      const gap = npc.s - other.s - (other.length + npc.length) / 2, closing = Math.max(0, other.v - npc.v);
      if (gap < 1 + other.v * lerp(0.5, 0.18, firm) * wet + closing * lerp(1.8, 0.9, firm) + (closing * closing) / lerp(4, 6, firm)) return false;
    }
    return true;
  }

  private mayUse(npc: Npc, lane: number) {
    if (lane < 0 || lane > SHOULDER || npc.gated) return false;
    if (lane === SHOULDER) return npc.shoulderOpen && npc.lane === 3 && !npc.isHeavy && npc.width < 2 && this.isUsed(SHOULDER) && (npc.temper === 'spirited' || npc.temper === 'brisk' || (npc.temper === 'commuter' && npc.id % 3 === 0));
    if (npc.isHeavy && lane === 0) return false;
    return lane > 1 || (npc.typeKey !== 'semi' && !isBus(npc.typeKey));
  }

  /** The lane beside for someone who cannot go on in their own, or -1. */
  private mustLeave(npc: Npc) {
    return npc.lane === SHOULDER && (npc.mergeEndS !== null || !npc.shoulderOpen) ? 3 : -1;
  }

  /** The lane someone has to go to, whether they like it or not, or -1. */
  private must(npc: Npc) {
    const { lane } = npc;
    if ((npc.feud === 'pulls over' || npc.feud === 'follows' || npc.feud === 'waved') && lane < 3) return lane + 1;
    if (lane === SHOULDER) return npc.shoulderOpen ? -1 : 3;
    if ((npc === this.chaser || npc.feud === 'tails') && this.playerLane !== lane && npc.s < this.player.s + 30) return lane + Math.sign(this.playerLane - lane);
    // Something stands in the way
    const list = this.lanes[lane];
    for (let i = npc.at + 1; i < list.length && i < npc.at + 5; i++) {
      const other = list[i];
      if (other.s - npc.s > 130) break;
      if (!other.stuck && !(other.wreck && other.v < 1)) continue;
      const left = lane > 0 ? this.prospect(npc, lane - 1, 30) : -9;
      const right = lane < 3 ? this.prospect(npc, lane + 1, 30) : -9;
      return left > right ? lane - 1 : lane + 1;
    }
    if (npc.wantsExit && npc.exitingState === 'NEAR' && lane < 3) return lane + 1;
    if (lane < 3 && this.nearsStop(npc)) return lane + 1;
    return -1;
  }

  /** Thinks about the lanes beside. */
  private decide(npc: Npc) {
    const { rng, flow, player } = this;
    const { lane, v } = npc;
    const slow = this.queueing(npc);
    npc.decisionTimer = (0.5 + rng() * 0.6) * (1 + slow * 1.4);

    if (npc.wantsExit) {
      const exit = this.route.getUpcomingExitInfo(npc.s, this._exit);
      npc.exitingState = exit.distToExit > -25 && exit.distToExit < 480 ? 'NEAR' : 'NONE';
      if (lane === 3 && exit.inExitLaneWindow && exit.distToExit > -10 && this.fits(npc, SHOULDER, 0.6)) {
        npc.laneState = 'EXITING';
        npc.exitingState = 'EXITING';
        npc.exitedExitS = exit.exitS;
        npc.targetLane = SHOULDER;
        npc.shoulderD = EXIT_LANE_D;
        npc.desiredSpeed = Math.min(npc.desiredSpeed, 74 * KMH_TO_MS);
        npc.blinkerDir = 1;
        if (npc.exitCountedSlot !== exit.slot) {
          npc.exitCountedSlot = exit.slot;
          this.stats.exitsTaken++;
        }
        return;
      }
    }

    const has = this.must(npc);
    if (has >= 0) {
      this.signal(npc, has, true);
      if (npc.feud) npc.signalTimer = Math.min(npc.signalTimer, 0.7);
      return;
    }
    if (npc.wreck > 0 || npc.feud || npc.laneState !== 'KEEP' || this.nearsStop(npc)) return;
    const traits = TEMPERS[npc.temper];
    const wish = Math.max(3, this.wish(npc)), here = this.prospect(npc, lane, wish);

    // Driving beside someone for long is uncomfortable: one of the two goes ahead
    if (v > 16) {
      let beside = false;
      for (let side = -1; side <= 1; side += 2) {
        const list = this.lanes[lane + side];
        if (!list) continue;
        const at = firstAhead(list, npc.s);
        for (let i = at - 1; i <= at; i++) {
          const other = list[i];
          if (!other || other === npc || Math.abs(other.s - npc.s) > (other.length + npc.length) / 2 + 1.5 || Math.abs(other.v - v) > 1.6) continue;
          beside = true;
          if (npc.besideTimer > 2.5) {
            npc.nudge = other.s > npc.s ? 0.95 : 1.05;
            npc.nudgeTimer = 5 + rng() * 4;
            npc.besideTimer = -4;
          }
        }
      }
      npc.besideTimer = beside ? npc.besideTimer + npc.decisionTimer : Math.min(0, npc.besideTimer + npc.decisionTimer);
    }

    // Make way for whoever presses from behind
    const list = this.lanes[lane], after = list[npc.at - 1];
    const pressed = npc.yieldTimer > 0 || (slow < 0.3 && lane < 3 && after !== undefined && after !== player && after.v > v + 3 && npc.s - after.s < 30 + (after.v - v) * 4);
    if (npc.laneChangeCooldown > 0 && !pressed) return;

    if (pressed) {
      for (const to of [lane + 1, lane - 1]) {
        if ((to < lane && npc.yieldTimer <= 0) || to === SHOULDER || !this.mayUse(npc, to) || this.prospect(npc, to, wish) < v * 0.55 || !this.fits(npc, to, 0.55)) continue;
        this.signal(npc, to, false);
        npc.signalTimer *= 0.6;
        if (npc.yieldTimer > 0) this.stats.hornYields++;
        npc.yieldTimer = 0;
        return;
      }
    }
    // Some would rather have the player out of their way than go round
    if (lane < 3 && slow < 0.5 && list[npc.at + 1] === player && player.s - npc.s < 90 && this.insists(npc) && wish > player.v + 2.5 && npc.heldUp < 2 + PATIENCE[npc.temper] * PATIENCE_IN_LANE[lane] * 2.6) return;
    // In a queue most people stay where they are
    if (slow > 0.5 && rng() < 0.55) return;
    const gain = traits.gain * lerp(1, 0.75, slow) * this.mods.headway;
    const left = this.mayUse(npc, lane - 1) ? this.prospect(npc, lane - 1, wish) - here : -9;
    const right = this.mayUse(npc, lane + 1) ? this.prospect(npc, lane + 1, wish) - here : -9;
    if (left > gain && left >= right && this.fits(npc, lane - 1, slow * 0.5)) this.signal(npc, lane - 1, false);
    else if (right > gain * 1.1 && (slow > 0.4 || lane >= npc.preferredLane) && this.fits(npc, lane + 1, slow * 0.5)) this.signal(npc, lane + 1, false);
    // Keep right when nobody is in the way there
    else if (slow < 0.3 && lane < npc.preferredLane && !npc.code3Active && right > -0.5 && rng() < 0.6 * (1 - flow.packed * 0.8) && this.fits(npc, lane + 1, 0)) this.signal(npc, lane + 1, false);
  }

  private signal(npc: Npc, lane: number, forced: boolean) {
    if (npc.laneState === 'SIGNALING' && npc.targetLane === lane) return;
    if (npc.laneState !== 'KEEP' && npc.laneState !== 'SIGNALING') return;
    npc.laneState = 'SIGNALING';
    npc.targetLane = lane;
    npc.forced = forced;
    npc.signalTimer = ((forced ? 0.5 : 0.8) + this.rng() * 1.1) * (npc.blinks || forced ? 1 : 0.6);
    npc.waited = 0;
    npc.letBy = 0;
    npc.letIn = false;
    npc.blinkOff = 0;
    npc.blinkerDir = npc.blinks || forced ? (lane < npc.lane ? -1 : 1) : 0;
  }

  private stay(npc: Npc, pause: number) {
    npc.laneState = 'KEEP';
    npc.targetLane = npc.lane;
    npc.forced = false;
    npc.blinkerDir = 0;
    npc.letBy = 0;
    npc.laneChangeCooldown = pause;
  }

  /** On with a lane change that has begun. */
  private change(npc: Npc, dt: number) {
    const { rng } = this;
    if (npc.gated && npc.laneState === 'SIGNALING' && npc.lane !== SHOULDER) this.stay(npc, 4);
    if (npc.laneState === 'SIGNALING' || npc.laneState === 'MERGING') {
      npc.signalTimer -= dt;
      if (npc.signalTimer > 0 || (npc.lane === SHOULDER && npc.s < npc.clearS)) return;
      npc.waited += dt;
      if (this.moving || (this.tick + npc.id) % THINK_STEPS) return;
      const firm = npc.forced ? clamp(0.6 + npc.waited * 0.08, 0, 1) : this.queueing(npc) * 0.6;
      if (this.fits(npc, npc.targetLane, firm)) {
        if (!npc.forced && rng() < 0.05) {
          // Or rather not
          this.stats.laneChangesAborted++;
          this.stay(npc, 3 + rng() * 4);
          return;
        }
        if (npc.laneState === 'MERGING') this.stats.onRampMerges++;
        else if (npc.targetLane < npc.lane && npc.v > 15) {
          // Past the slow one, and quickly
          npc.nudge = 1.05;
          npc.nudgeTimer = 5;
        }
        npc.laneState = 'CHANGING';
        npc.squeeze = 0.45;
        npc.waited = 0;
        this.moving = true;
        this.stats.laneChangesStarted++;
      } else if (!npc.forced && npc.waited > 2 + this.queueing(npc) * 4) {
        this.stats.laneChangesAborted++;
        this.stay(npc, 3 + rng() * 5);
      } else if (npc.forced && npc.laneState === 'SIGNALING') {
        // Nobody waits for ever to get to an exit
        if (npc.wantsExit && npc.waited > 14) npc.wantsExit = false;
        if (this.must(npc) !== npc.targetLane) this.stay(npc, 1);
      }
      return;
    }
    const to = this.centre(npc.targetLane, npc);
    if (npc.laneState === 'EXITING' || npc.laneState === 'CALLING') {
      if (npc.lane !== npc.targetLane && Math.abs(npc.d - to) < LANE_EDGE - npc.width / 2 + 0.05) {
        npc.lane = npc.targetLane;
        npc.at = npc.at2;
      }
      return;
    }
    if (npc.laneState !== 'CHANGING') return;
    if (npc.lane !== npc.targetLane) {
      // Turn back while there is still time if someone comes up fast
      const over = Math.abs(npc.d - this.centre(npc.lane, npc));
      if (over < 0.9 && npc.at2 >= 0) {
        const other = this.lanes[npc.targetLane][npc.at2 - 1];
        if (other) {
          const gap = npc.s - other.s - (other.length + npc.length) / 2, closing = other.v - npc.v;
          if (gap < 0.3 || (closing > 1 && gap / closing < (npc.forced ? 0.9 : 1.5))) {
            this.stats.laneChangesAborted++;
            this.stay(npc, 2.5 + rng() * 2);
            return;
          }
        }
      }
      if (Math.abs(npc.d - to) < LANE_EDGE - npc.width / 2 + 0.05) {
        npc.lane = npc.targetLane;
        npc.at = npc.at2;
      }
    } else if (Math.abs(npc.d - to) < 0.75) {
      this.stats.laneChangesCompleted++;
      npc.mergeEndS = null;
      const { letBy, letIn, blinkerDir } = npc;
      this.stay(npc, (npc.temper === 'spirited' ? 4 : 8) + rng() * (8 + this.queueing(npc) * 20));
      const after = this.lanes[npc.lane][npc.at - 1];
      if (letIn && after === this.player) {
        npc.hazardFlashTimer = 1.9;
        this.onMood?.('thanks', npc);
      } else if (letBy && rng() < TEMPERS[npc.temper].polite) npc.hazardFlashTimer = 1.9;
      else if (npc.strays && rng() < 0.3) {
        // The blinker stays on until somebody notices
        npc.blinkerDir = blinkerDir;
        npc.blinkOff = 3 + rng() * 8;
      }
    }
  }

  // --- Angry drivers --------------------------------------------------------------------------

  /** Whether somebody could stand on the shoulder from here on, out of everyone's way. */
  private canStand(s: number) {
    const { route, _bounds } = this;
    for (let at = s; at <= s + 130; at += 26) {
      const { zone, inTunnel } = route.getZoneInfo(at), { hasExitLane, hasMergeLane, maxD, shoulderRightD } = route.getRoadBounds(at, _bounds);
      if (zone !== 'highway' || inTunnel || hasExitLane || hasMergeLane || maxD - shoulderRightD < 1.5 || Math.abs(route.getCurvature(at)) > 0.004) return false;
    }
    if (route.stopNear(s + 65, 115) || route.gateNear(s + 65, 600) || route.map?.turnAt(s + 65)) return false;
    return this.parked.every((car) => car.s < s - 20 || car.s > s + 190);
  }

  /** Whether somebody in a hurry could just stop on the shoulder from here on. */
  private canHalt(s: number) {
    const { route, _bounds } = this;
    for (let at = s; at <= s + 60; at += 30) {
      const { hasExitLane, hasMergeLane } = route.getRoadBounds(at, _bounds);
      if (hasExitLane || hasMergeLane || route.getZoneInfo(at).zone !== 'highway') return false;
    }
    return !route.stopNear(s + 30, 75) && !route.gateNear(s + 30, 350) && this.parked.every((car) => car.s < s - 12 || car.s > s + 85);
  }

  private quarrels(npc: Npc) {
    return !this.peace && !npc.settled && !npc.feud && npc.wreck <= 0 && npc.typeKey !== 'police' && npc.typeKey !== 'semi' && !isBus(npc.typeKey) && !npc.driver;
  }

  /**
   * The player flashed the lights at whoever drives in front. Most make way, but every flash makes them angrier, and some have had enough.
   * @returns who it was, or null if nobody felt meant
   */
  provoke(): Npc | null {
    const { player } = this;
    if (this.led || this.shared || this.sinceFlash < BETWEEN_FLASHES) return null;
    let npc: Npc | null = null;
    for (const other of this.vehicles) {
      const ds = other.s - player.s;
      if (ds >= 4 && ds <= FLASHED_WITHIN && Math.abs(other.d - player.d) < 2.25 && (!npc || other.s < npc.s)) npc = other;
    }
    if (!npc || !this.quarrels(npc)) return null;
    this.sinceFlash = 0;
    const { flash, stops } = ANGER[npc.temper], before = npc.anger;
    npc.anger = Math.min(1, before + flash);
    // They show what they think of it with their brake lights
    if (npc.anger > 0.35 && npc.glareFlashTimer <= 0) npc.glareFlashTimer = 0.78;
    if (before < ENOUGH && npc.anger >= ENOUGH) {
      const state = npc.laneState, soon = npc.s + 60 + Math.max(0, 3 - npc.lane) * 130;
      if (![0, 90, 180, 270].some((further) => this.canStand(soon + further))) {
        // They keep it to themselves while there is no shoulder to stop on
        npc.anger = ENOUGH - 0.01;
      } else if (this.rng() < stops && npc.exitedExitS === null && npc.lane < SHOULDER && (state === 'KEEP' || state === 'SIGNALING') && this.route.getZoneInfo(npc.s).zone === 'highway') {
        npc.feud = 'pulls over';
        npc.feudTime = 0;
        npc.wantsExit = false;
        npc.yieldTimer = 0;
        this.stay(npc, 0);
        npc.decisionTimer = 0.2;
      } else {
        // The others get out of the way after all
        npc.settled = true;
        npc.yieldTimer = 6;
        npc.decisionTimer = Math.min(npc.decisionTimer, npc.reaction);
      }
    }
    return npc;
  }

  /** Leans on the horn, if that was not just now. */
  private honk(npc: Npc, angry: boolean) {
    if (npc.hornPause > 0) return;
    npc.hornPause = 5 + this.rng() * 5;
    this.onMood?.(angry ? 'angry horn' : 'horn', npc);
  }

  /** Whether somebody flashes their lights at a slow one sooner than going round. */
  private insists({ temper, id }: Npc) {
    return (id * 0.382) % 1 < { calm: 0, commuter: 0.3, brisk: 0.7, spirited: 0.85, heavy: 0 }[temper];
  }

  /** What somebody thinks of the one in front of them, and how they show it. */
  private judge(npc: Npc, lead: LaneItem | null, gap: number, wish: number) {
    const { player, rng } = this, { v, temper, lane } = npc, dt = THINK_STEPS * this.dt;
    if (npc.letIn === false && npc.laneState !== 'KEEP' && npc.targetLane === this.playerLane && npc.targetLane !== lane && player.accel < -0.35 && npc.s - player.s > 2 && npc.s - player.s < 50) npc.letIn = true;
    if (npc.wreck > 0 || npc.isHeavy && v < 8 || npc.driver) return;
    if (lead !== player) {
      npc.heldUp = Math.max(0, npc.heldUp - dt);
      if (lead && this.seenBehind === npc.id) this.seenBehind = 0;
      // The same among themselves, in the lanes where people are in a hurry
      if (lane < 2 && v > 19 && lead && !lead.driver && gap < 8 + v * 0.9 && wish > lead.v + 4 && (temper === 'spirited' || temper === 'brisk')) {
        npc.squeeze = Math.min(npc.squeeze, 0.72);
        if (npc.flashPause > 0) return;
        npc.flashPause = 6 + rng() * 9;
        npc.flashTimer = 0.85;
        const slow = lead as Npc;
        if (rng() < TEMPERS[slow.temper].yields) slow.yieldTimer = Math.max(slow.yieldTimer, 5);
      } else if (v < 0.25 && lead && gap > npc.minGap + 7 && npc.dozing > 0.5) {
        // Whoever dozes at the head of a gap is woken up by the one behind
        const after = this.lanes[lane][npc.at - 1] as (Npc & LaneItem) | undefined;
        if (after && !after.isPlayer && !after.driver && npc.s - after.s < 12 && Math.abs(npc.s - player.s) < 60) this.honk(after, false);
      }
      return;
    }

    // Right behind the player. Were they there before?
    if (this.seenBehind !== npc.id) {
      const before = this.seenBehind;
      this.seenBehind = npc.id;
      if (before !== 0 || this.tick > 200) {
        const cut = npc.flashPause <= 0 && v > 10 && gap < v * (v > player.v - 2 ? 0.42 : 0.24) && Math.abs(player.vd ?? 0) > 0.25 && player.letBy !== npc.id;
        if (cut) {
          const asked = player.targetLane === lane;
          npc.flashTimer = 0.9;
          npc.flashPause = 2.5;
          this.honk(npc, !asked && gap < v * 0.25);
          this.vex(npc, (asked ? 0.1 : 0.27) + (gap < v * 0.2 ? 0.16 : 0));
        }
      }
    }
    if ((player.stuck && this.playerStands < 3) || lane === SHOULDER) return;
    const { playerLead, playerRoom } = this;
    // Nobody blames a player who is held up too
    const open = playerRoom > 14 + player.v * 1.2 || !playerLead || playerLead.v > wish - 1.5;
    if (player.v < 1.5) {
      // It goes on in front, but not here
      const waits = v < 2 && gap < 14 && playerRoom > 11;
      npc.heldUp = waits ? npc.heldUp + dt : Math.max(0, npc.heldUp - dt);
      if (npc.heldUp < 1.6 + npc.reaction || npc.flashPause > 0) return;
      npc.flashPause = 3.5 + rng() * 3;
      npc.flashTimer = 0.85;
      this.honk(npc, npc.heldUp > 9);
      this.vex(npc, 0.07);
      return;
    }
    const close = gap < 9 + v * 0.95, slower = wish > player.v + 2.5;
    npc.heldUp = close && slower && open ? npc.heldUp + dt : Math.max(0, npc.heldUp - dt * 1.5);
    const patience = npc.feud === 'tails' ? 0 : PATIENCE[temper] * PATIENCE_IN_LANE[lane], closing = v - player.v;
    // Somebody who comes up fast lets one know from afar
    if (closing > 5 && lane < 3 && open && npc.flashPause <= 0 && gap < 25 + closing * 3.2 && this.insists(npc)) {
      npc.flashPause = 3 + rng() * 3;
      npc.flashTimer = 0.95;
      this.onMood?.('flash', npc);
      return;
    }
    if (npc.heldUp < patience * 0.5 && patience) return;
    if (temper === 'spirited' || temper === 'brisk' || !patience) npc.squeeze = Math.min(npc.squeeze, 0.66);
    if (npc.heldUp < patience || npc.flashPause > 0 || gap > 45) return;
    npc.flashPause = (patience ? 3.2 : 2.4) + rng() * 3.6;
    npc.flashTimer = 0.95;
    this.onMood?.('flash', npc);
    if (!patience) this.honk(npc, true);
    else if (npc.heldUp > patience * 2.4) this.honk(npc, false);
    this.vex(npc, 0.15);
  }

  /** The player shot past somebody with hardly any room between the two cars. */
  startle(npc: Npc) {
    if (this.led || npc.driver || npc.flashPause > 0 || npc.typeKey === 'police' || this.rng() > 0.55) return;
    npc.flashPause = 4;
    npc.flashTimer = 0.9;
    npc.drift = 0;
    npc.away = 0;
    if (this.rng() < 0.4) this.honk(npc, false);
    this.vex(npc, 0.2);
  }

  /** The player has annoyed somebody. Whoever has had enough stays right behind the player, one at a time. */
  private vex(npc: Npc, amount: number, sure = 1) {
    if (this.led || this.shared || !this.quarrels(npc)) return;
    npc.anger = Math.min(1, npc.anger + amount);
    if (npc.anger < ENOUGH || this.tail || npc.exitedExitS !== null || npc.lane === SHOULDER) return;
    if (this.rng() > COMES_AFTER[npc.temper] * sure) {
      npc.settled = true;
      return;
    }
    npc.feud = 'tails';
    npc.feudTime = 0;
    npc.wantsExit = false;
    this.tail = npc;
    this.onMood?.('tails', npc);
  }

  /** Whoever is angry with a player who leaves the road does so too, and stops behind them. */
  private mindPlayer() {
    const { player, tail } = this;
    if (tail && (tail.feud !== 'tails' || !this.vehicles.includes(tail))) this.tail = null;
    const before = this.playerAside;
    this.playerAside = false;
    if (this.peace || this.shared || player.d < (LANE_CENTERS[3] + SHOULDER_D) / 2 || player.v > (player.accel < -0.8 ? 27 : 13)) return;
    const { hasExitLane, hasMergeLane } = this.route.getRoadBounds(player.s, this._bounds);
    if (hasExitLane || hasMergeLane || this.route.getZoneInfo(player.s).zone !== 'highway' || this.route.stopNear(player.s, 80) || this.route.gateNear(player.s, 400)) return;
    this.playerAside = true;
    if (before || this.lawful) return;
    let angry = this.tail;
    if (!angry) {
      for (const npc of this.vehicles) {
        const ds = npc.s - player.s;
        if (npc.anger >= SORE && ds > -170 && ds < 20 && npc.lane < SHOULDER && npc.exitedExitS === null && this.quarrels(npc) && (!angry || npc.anger > angry.anger)) angry = npc;
      }
      if (angry && this.rng() > 0.25 + COMES_AFTER[angry.temper] * 0.6 + angry.anger * 0.4) angry = null;
    }
    if (angry) this.follow(angry);
  }

  /** Somebody stops where the player does. */
  follow(npc: Npc) {
    npc.feud = 'follows';
    npc.feudTime = 0;
    npc.wantsExit = false;
    if (npc.laneState === 'KEEP' || npc.laneState === 'SIGNALING') this.stay(npc, 0);
    npc.decisionTimer = 0.2;
    if (npc === this.tail) this.tail = null;
    this.onMood?.('follows', npc);
  }

  /** Sends somebody ahead to a place on the shoulder, where the police want to see their papers. */
  waveOut(s: number, from: number, to: number): Npc | null {
    for (const npc of this.vehicles) {
      if (npc.lane !== 3 || npc.laneState !== 'KEEP' || npc.s < from || npc.s > to || npc.feud || npc.wreck > 0 || npc.length > 7 || npc.exitedExitS !== null || npc.typeKey === 'police') continue;
      if ((npc.s > this.player.s && npc.s < this.player.s + 25) || npc.v * npc.v > 7 * (s - npc.s - 12)) continue;
      npc.feud = 'waved';
      npc.feudTime = 0;
      npc.spot = s;
      npc.wantsExit = false;
      return npc;
    }
    return null;
  }

  /** On with a quarrel: to the shoulder, out of the car, and back again if the player does not come. */
  private quarrel(npc: Npc, dt: number) {
    const { player } = this;
    npc.feudTime += dt;
    if (npc.feud === 'tails') {
      // Nobody does such things in front of the police
      const seen = this.lawful || (this.tick % 30 === 0 && npc.feudTime > 4 && this.policeNear(npc.s, 70, 50) !== null);
      if (!seen && npc.feudTime < TAILS_SECONDS && Math.abs(npc.s - player.s) < TAILS_METRES && npc.exitedExitS === null && npc.wreck <= 0) {
        // Somebody who stands in the way for good is asked what this is about
        if (npc.v < 0.1 && this.playerStands > 2.5 && Math.abs(npc.s - player.s) < 14) this.getsOut(npc);
        return;
      }
      if (!seen && Math.abs(npc.s - player.s) < 60) {
        npc.hornPause = 0;
        this.honk(npc, true);
      }
      this.onMood?.('gives up', npc);
      this.endQuarrel(npc);
      return;
    }
    if (npc.feud === 'waved' || npc.feud === 'follows') {
      npc.blinkerDir = 1;
      const waved = npc.feud === 'waved', past = npc.s > player.s - 4;
      if (npc.laneState !== 'CALLING') {
        const room = waved ? npc.spot - npc.s < 75 : past ? npc.s > player.s + 12 && this.canHalt(npc.s) : player.s - npc.s < 90 && this.parked.every((car) => car.s < npc.s - 5 || car.s > player.s + 5);
        if (npc.lane === 3 && npc.laneState === 'KEEP' && room && this.fits(npc, SHOULDER, 0.8)) {
          npc.laneState = 'CALLING';
          npc.targetLane = SHOULDER;
          npc.forced = false;
        } else if (waved ? npc.s > npc.spot : npc.feudTime > 30 || npc.s > player.s + 150 || npc.s < player.s - 320) this.endQuarrel(npc);
        // The player has changed their mind
        else if (!waved && !this.playerAside && player.v > (npc.typeKey === 'police' ? 20 : 12)) {
          if (npc.typeKey === 'police' || this.tail) this.endQuarrel(npc);
          else {
            npc.feud = 'tails';
            npc.feudTime = TAILS_SECONDS / 2;
            this.tail = npc;
          }
        }
      } else if (npc.lane === SHOULDER && npc.v < 0.05 && !(npc.feud === 'follows' && this.backUp(npc, dt))) {
        if (waved || npc.typeKey === 'police') {
          npc.feud = waved ? 'checked' : 'checks';
          npc.feudTime = npc.blinkerDir = 0;
        } else if (Math.abs(npc.s - player.s) < 60) this.getsOut(npc);
        // That is too far to walk
        else this.endQuarrel(npc);
      }
      // There was no way over, so they just leave their car where it is
      if (npc.feud === 'follows' && npc.v < 0.05 && npc.backing === 0 && npc.feudTime > 15 && Math.abs(npc.s - player.s) < 40 && player.v < 1) {
        if (npc.laneState !== 'KEEP') this.stay(npc, 5);
        if (npc.typeKey === 'police') npc.feud = 'checks';
        else this.getsOut(npc);
      }
      return;
    }
    if (npc.feud === 'checked' || npc.feud === 'checks') {
      if (npc.feud === 'checked' ? npc.feudTime > 7 + (npc.id % 5) * 1.6 : npc.feudTime > 30 || Math.abs(player.s - npc.s) > 60) this.endQuarrel(npc);
      return;
    }
    if (npc.feud === 'pulls over') {
      npc.blinkerDir = 1;
      if (npc.laneState !== 'CALLING') {
        if (npc.lane === 3 && npc.laneState === 'KEEP' && this.canStand(npc.s + 15) && this.fits(npc, SHOULDER, 0.6)) {
          npc.laneState = 'CALLING';
          npc.targetLane = SHOULDER;
          npc.forced = false;
        } else if (npc.feudTime > LOOKS_SECONDS) this.endQuarrel(npc);
      } else if (npc.lane === SHOULDER && npc.v < 0.05) this.getsOut(npc);
      return;
    }
    // Everyone else slows down for a look, as they do beside a wreck
    npc.wreck = Math.max(npc.wreck, 0.5);
    if (npc.feud === 'beaten') {
      if (npc.feudTime > SITS_SECONDS) this.endQuarrel(npc);
      return;
    }
    const gone = player.s > npc.s + 70, comes = Math.abs(player.s - npc.s) < 45 && player.v < 3;
    // In the middle of the road nobody waits for long
    if (npc.feudTime > (gone ? 4 : npc.lane < SHOULDER ? 20 : comes ? WAITS_MOST_SECONDS : WAITS_SECONDS)) this.endQuarrel(npc);
  }

  /** Whoever has stopped too far in front of the player drives back to them along the shoulder. Gives whether there is still some way to go. */
  private backUp(npc: Npc, dt: number) {
    const { player } = this, left = npc.s - player.s - (npc.length + player.length) / 2 - BACKS_TO_METRES;
    const clear = left < 170 && player.v < 3 && this.playerAside && this.parked.every((car) => car.s > npc.s || car.s < player.s)
      && this.vehicles.every((other) => other === npc || other.lane !== SHOULDER || other.s > npc.s || other.s < player.s);
    const most = clear && (npc.backing > 0 || left > 9) ? Math.min(7, Math.sqrt(Math.max(0, left) * 3.6)) : 0;
    npc.backing = Math.max(0, Math.min(npc.backing + 2.2 * dt, most));
    if (npc.backing < 0.15 && left < 9) npc.backing = 0;
    if (npc.backing === 0) return false;
    npc.s -= npc.backing * dt;
    npc.hazardFlashTimer = 0.5;
    return true;
  }

  private getsOut(npc: Npc) {
    npc.feud = 'out';
    npc.feudTime = 0;
    npc.blinkerDir = 0;
    if (npc === this.tail) this.tail = null;
    if (this.player.s < npc.s + 70) this.onOut?.(npc);
  }

  /** Somebody gets back in and drives on. */
  endQuarrel(npc: Npc) {
    npc.feud = '';
    npc.settled = true;
    npc.anger = npc.wreck = npc.hazardFlashTimer = npc.heldUp = 0;
    if (npc === this.tail) this.tail = null;
    if (npc === this.chaser) this.chaser = null;
    if (npc.typeKey === 'police') npc.beaconTimer = 0;
    if (npc.lane !== SHOULDER) {
      if (npc.laneState === 'CALLING') this.stay(npc, 3);
      npc.blinkerDir = 0;
      return;
    }
    npc.laneState = 'MERGING';
    npc.targetLane = 3;
    npc.forced = true;
    npc.signalTimer = 1.4;
    npc.waited = npc.letBy = 0;
    npc.blinkerDir = -1;
  }

  /** Whom the player, who stands, could fight: somebody who waits beside their car, or whose car stands right here too. */
  rivalNear(car: HighwayPlayer): Npc | null {
    if (this.led || this.shared) return null;
    let best: Npc | null = null, nearest = Infinity;
    for (const npc of this.vehicles) {
      const along = Math.abs(npc.s - car.s), away = Math.hypot(Math.max(0, along - (npc.length + car.length) / 2), npc.d - car.d);
      const waits = npc.feud === 'out';
      if (waits ? along > 40 : npc.v > 0.25 || away > CALL_AWAY || along > CALL_ALONG || !(this.quarrels(npc) || (npc.feud === 'tails' && !npc.settled))) continue;
      // Whoever has got out comes first, then whoever is in front
      const order = waits ? away - 100 : away + (npc.s < car.s ? 3 : 0);
      if (order < nearest) {
        nearest = order;
        best = npc;
      }
    }
    return best;
  }

  /** The player calls a driver out of their car. Not everybody comes, and nobody is asked twice. */
  callOut(npc: Npc) {
    npc.settled = true;
    const comes = npc.feud === 'out' || this.rng() < ANGER[npc.temper].comes + npc.anger * 0.3;
    if (comes && npc.feud === 'tails') {
      npc.feud = 'out';
      npc.feudTime = 0;
      this.tail = null;
    }
    return comes;
  }

  /** Whether nobody stands or drives at a place beside the road. */
  isFree(s: number, d: number, length: number, width: number) {
    const clear = (other: { s: number; d: number; length: number; width: number }) => Math.abs(other.s - s) > (other.length + length) / 2 || Math.abs(other.d - d) > (other.width + width) / 2;
    return clear(this.player) && this.vehicles.every(clear) && this.parked.every((car) => car.id === -51 || clear(car));
  }

  // --- Moving ---------------------------------------------------------------------------------

  private move(npc: Npc, dt: number) {
    // A foot takes time to come down on the brake, unless it is urgent
    const change = npc.wanted - npc.accel;
    npc.accel += clamp(change, -(npc.wanted < -3.5 ? 24 : npc.wanted < -2 ? 9 : 4.2) * dt, (npc.accel < 0 ? 5 : 2) * dt);
    if (npc.collisionTimer > 0 && npc.shaken > 0) npc.accel = Math.min(npc.accel, -1.5);
    npc.v += npc.accel * dt;
    if (npc.v <= 0) {
      npc.v = 0;
      // The body settles back instead of jumping
      npc.accel = Math.min(0, npc.accel + 18 * dt);
    }
    npc.s += npc.v * Math.cos(npc.turned) * dt;
    if (npc.exitedExitS !== null && npc.laneState === 'EXITING') this.alongRamp(npc, npc.exitedExitS);

    // Most people keep a foot on the brake while they stand
    if (npc.v < 0.3) npc.braking = npc.wreck > 0 ? false : npc.id % 5 !== 0;
    else if (npc.accel < -0.95) npc.braking = true;
    else if (npc.accel > -0.45) npc.braking = false;

    const { v } = npc;
    const before = npc.yaw;
    if (Math.abs(npc.bumpLatVel) > 0.01) {
      npc.d += npc.bumpLatVel * dt;
      npc.bumpLatVel *= Math.max(0, 1 - 5.5 * dt);
      npc.vd = 0;
    } else if (npc.laneState === 'CALLING' && npc.stop) {
      // Along the side road, seen from a little further on
      const ds = npc.s + v * 0.4 - npc.stop.s;
      const aim = lerp(LANE_CENTERS[3], BAY_D, smoothstep(BAY.from, BAY.island[0] - NOSE + 4, ds));
      npc.vd += clamp(clamp((aim - npc.d) * 2.5, -2.8, 2.8) - npc.vd, -5 * dt, 5 * dt);
      npc.vd = clamp(npc.vd, -v * 0.3, v * 0.3);
      npc.d += npc.vd * dt;
      if (v > 0.4) npc.yaw += (Math.atan2(npc.vd, v) - npc.yaw) * Math.min(1, 9 * dt);
    } else {
      const to = this.crosses(npc) ? npc.targetLane : npc.lane;
      const aim = this.centre(to, npc) + this.aside(npc, to) + npc.dodge;
      // Nobody moves sideways on the spot: the slower, the less
      const most = Math.min(npc.laneState === 'KEEP' ? 0.7 : npc.isHeavy ? 1.15 : npc.temper === 'spirited' ? 1.75 : 1.45, v * 0.38);
      npc.vd += clamp(clamp((aim - npc.d) * 0.9, -most, most) - npc.vd, -1.35 * dt, 1.35 * dt);
      npc.vd = clamp(npc.vd, -v * 0.42, v * 0.42);
      npc.d += npc.vd * dt;
      if (v > 0.4) npc.yaw += (Math.atan2(npc.vd, v) + npc.turned - npc.yaw) * Math.min(1, 9 * dt);
    }
    if (npc.spin !== 0) {
      npc.yaw += npc.spin * dt;
      npc.spin = Math.abs(npc.spin) < 0.01 ? 0 : npc.spin * Math.max(0, 1 - 4 * dt);
    }
    npc.d = clamp(npc.d, npc.minD, npc.maxD);
    const turning = (npc.yaw - before) / dt;
    npc.steerAngle += (clamp((turning * npc.length * 0.6) / Math.max(v, 2.5), -0.45, 0.45) - npc.steerAngle) * Math.min(1, 7 * dt);
    npc.roll += (clamp(turning * v * 0.007, -0.04, 0.04) - npc.roll) * Math.min(1, 6 * dt);
  }

  /** Keeps someone on the ramp that they took, as long as that is still told by metres of the road. */
  private alongRamp(npc: Npc, exitS: number) {
    const v = npc.s - exitS - FORK_AFTER_EXIT, exit = v > 0 ? this.route._rampBeside(exitS + FORK_AFTER_EXIT + 1) : null;
    if (!exit) return;
    const split = splitAt(exit), moved = split.offset(v) - npc.aside;
    npc.aside += moved;
    npc.d += moved;
    npc.shoulderD += moved;
    npc.maxD += moved;
    npc.turned = split.turned(v);
  }

  private tickTimers(npc: Npc, dt: number, highBeams: boolean, night: boolean) {
    const { player } = this;
    npc.hitCooldown = Math.max(0, npc.hitCooldown - dt);
    npc.collisionTimer = Math.max(0, npc.collisionTimer - dt);
    npc.yieldTimer = Math.max(0, npc.yieldTimer - dt);
    npc.yieldPause = Math.max(0, npc.yieldPause - dt);
    npc.letPause = Math.max(0, npc.letPause - dt);
    npc.courtesyFlashTimer = Math.max(0, npc.courtesyFlashTimer - dt);
    npc.glareFlashTimer = Math.max(0, npc.glareFlashTimer - dt);
    npc.glareCooldown = Math.max(0, npc.glareCooldown - dt);
    npc.laneChangeCooldown = Math.max(0, npc.laneChangeCooldown - dt);
    npc.shaken = Math.max(0, npc.shaken - dt);
    npc.wreck = Math.max(0, npc.wreck - dt);
    if (npc.anger > 0 && !npc.feud) npc.anger = Math.max(0, npc.anger - dt * 0.02);
    npc.flashTimer = Math.max(0, npc.flashTimer - dt);
    npc.flashPause = Math.max(0, npc.flashPause - dt);
    npc.hornPause = Math.max(0, npc.hornPause - dt);
    if (npc.blinkOff > 0 && (npc.blinkOff -= dt) <= 0 && npc.laneState === 'KEEP') npc.blinkerDir = 0;
    if (npc.strays) this.stray(npc, dt);
    npc.hazardFlashTimer = npc.wreck > 0 || npc.shaken > 0 ? 1 : Math.max(0, npc.hazardFlashTimer - dt);
    npc.squeeze = Math.min(1, npc.squeeze + dt * 0.09);
    if (npc.v < 0.25) npc.dozing = Math.max(0, npc.dozing - dt);
    if (npc.nudgeTimer > 0) npc.nudgeTimer -= dt;
    else npc.nudge = 1;

    // Someone who is dazzled for long enough taps the brakes
    const ds = npc.s - player.s;
    if (highBeams && ds >= 7 && ds <= 65 && Math.abs(npc.d - player.d) < 2.25) {
      npc.glareAccum += dt * (night ? 1.25 : 0.75);
      if (npc.glareAccum >= 1.05 && npc.glareCooldown <= 0) {
        npc.glareFlashTimer = 0.78;
        npc.glareCooldown = 9;
        npc.glareAccum = 0;
      }
    } else if (npc.glareAccum > 0) npc.glareAccum = Math.max(0, npc.glareAccum - dt * 1.4);
  }

  /** A look at the phone: the car slows down a little and drifts to one side, until its driver looks up and steers back. */
  private stray(npc: Npc, dt: number) {
    if (npc.away > 0) {
      npc.away -= dt;
      npc.drift += Math.sign(npc.id % 2 - 0.5) * 0.24 * dt;
      if (npc.laneState !== 'KEEP' || npc.dodge || npc.gated || npc.collisionTimer > 0) npc.away = 0;
      return;
    }
    npc.drift -= clamp(npc.drift, -0.55 * dt, 0.55 * dt);
    npc.awayIn -= dt;
    if (npc.awayIn > 0) return;
    npc.awayIn = 9 + this.rng() * 30;
    if (npc.v > 12 && npc.laneState === 'KEEP' && npc.lane < SHOULDER && !npc.feud && !npc.gated && npc.cap > npc.v) npc.away = 1.2 + this.rng() * 1.7;
  }

  /** Nobody drives through the one in front, whatever else went wrong. */
  private keepApart() {
    for (const list of this.lanes) {
      for (let i = list.length - 2; i >= 0; i--) {
        const npc = list[i] as Npc & LaneItem, other = list[i + 1];
        if (npc.isPlayer || npc.driver || npc.stuck || other.isPlayer || other.driver) continue;
        const gap = other.s - npc.s - (other.length + npc.length) / 2;
        if (gap > 0.25 || Math.abs(other.d - npc.d) > (other.width + npc.width) / 2) continue;
        this.stats.npcCollisions++;
        npc.s = Math.max(npc.prevS, npc.s + gap - 0.25);
        npc.v = Math.min(npc.v, other.v * 0.9);
        npc.accel = Math.min(npc.accel, 0);
      }
    }
  }

  // --- The player -----------------------------------------------------------------------------

  /** Horn or high beams: whoever is in front makes way, or not, as their temper is. */
  private askForWay(range: number) {
    const { player } = this;
    let closest: Npc | null = null;
    for (const npc of this.vehicles) {
      const ds = npc.s - player.s;
      if (ds >= 4 && ds <= range && Math.abs(npc.d - player.d) < 2.25 && (!closest || npc.s < closest.s)) closest = npc;
    }
    if (!closest || closest.yieldPause > 0) return;
    closest.yieldPause = 7;
    if (this.rng() > TEMPERS[closest.temper].yields) return;
    closest.yieldTimer = 6;
    closest.decisionTimer = Math.min(closest.decisionTimer, closest.reaction * 0.7);
  }

  /** Cars ahead of a police car on duty get out of its lane. */
  private makeWayForPolice() {
    for (const police of this.vehicles) {
      if (!police.code3Active || police.beaconTimer > 0) continue;
      const list = this.lanes[police.lane];
      for (let i = police.at + 1; i < list.length && i < police.at + 4; i++) {
        const other = list[i] as Npc & LaneItem;
        if (other.isPlayer || other.stuck || other.driver || other.s - police.s > 120) break;
        other.yieldTimer = Math.max(other.yieldTimer, 1.5);
      }
    }
  }

  /** A police car that could see the player's car at `s`: a patrol on the road, or the one at a speed trap. */
  policeNear(s: number, ahead: number, behind: number): Npc | 'patrol' | null {
    let best: Npc | null = null;
    for (const npc of this.vehicles) {
      const ds = npc.s - s;
      if (npc.typeKey === 'police' && ds < ahead && ds > -behind && (!best || Math.abs(ds) < Math.abs(best.s - s))) best = npc;
    }
    if (best) return best;
    const { stop } = this.features;
    if (stop && !stop.carGone && stop.carS < s + ahead && stop.carS > s - behind) return 'patrol';
    const { radarS } = this.features.getRadarInfo(s - behind, this._radar);
    return this.route.getZoneInfo(s).zone === 'highway' && radarS < s + ahead ? 'patrol' : null;
  }

  /** A police car that stood on the shoulder comes after the player. */
  sendPolice(s: number, d: number, seconds: number) {
    const npc = this.createNPC(s, SHOULDER, 0, 'police');
    npc.d = npc.prevD = npc.shoulderD = d;
    npc.laneState = 'MERGING';
    npc.targetLane = 3;
    npc.forced = true;
    npc.wantsExit = npc.strays = false;
    npc.signalTimer = 0.2;
    npc.blinkerDir = -1;
    npc.maxAccel = Math.max(npc.maxAccel, 4.6);
    this.alertPolice(npc, seconds);
    return npc;
  }

  /** The police car that could not stop where the player did comes up along the shoulder from behind, out of sight until then. */
  comeBack(npc: Npc) {
    const s = this.player.s - 190;
    if (this.vehicles.some((other) => other !== npc && other.lane === SHOULDER && other.s > s - 15 && other.s < this.player.s)) return;
    npc.s = npc.prevS = s;
    npc.d = npc.prevD = SHOULDER_D;
    npc.v = 15;
    npc.lane = npc.targetLane = SHOULDER;
    npc.laneState = 'CALLING';
    npc.feud = 'follows';
    npc.feudTime = npc.yaw = npc.prevYaw = npc.accel = 0;
    this.look(npc);
  }

  /** Somebody has called the police, who come along the road from behind. Gives whether there was room for them. */
  callPolice() {
    if (this.led || !this.on) return false;
    const s = Math.max(this.back + 12, this.player.s - 260);
    for (const lane of [2, 1, 3]) {
      if (this.vehicles.some((npc) => (npc.lane === lane || npc.targetLane === lane) && Math.abs(npc.s - s) < 22)) continue;
      this.createNPC(s, lane, Math.min(24, this.farSpeed(lane)), 'police').wantsExit = false;
      return true;
    }
    return false;
  }

  /** The police car switches its lights on, and follows the player for a while. */
  alertPolice(police: Npc | 'patrol', seconds = 12) {
    if (police === 'patrol') {
      this.patrolTimer = seconds;
      return;
    }
    police.beaconTimer = seconds;
    if (this.led) {
      // Whoever leads this traffic hears of it by a blow without any force
      this.onHit?.(police, 0, 0, 0);
      return;
    }
    this.chaser = police;
    this.chase = seconds;
  }

  getBlindSpotState(player: HighwayPlayer) {
    const out = this._blindSpot;
    out.left = out.right = out.leftClose = out.rightClose = false;
    const { around } = this;
    for (let i = 0; i < around.length; i++) {
      const npc = around[i];
      const ds = npc.s - player.s;
      const half = npc.length * 0.5;
      if (ds < -(half + 8.5) || ds > half + 3.2) continue;
      const dd = npc.d - player.d;
      if (dd < -2.1 && dd > -5.4) {
        out.left = true;
        if (Math.abs(ds) < 4.5) out.leftClose = true;
      } else if (dd > 2.1 && dd < 5.4) {
        out.right = true;
        if (Math.abs(ds) < 4.5) out.rightClose = true;
      }
    }
    return out;
  }

  onPlayerCollision(npc: Npc, pushAlong: number, pushAcross: number, turn: number) {
    if (this.led) this.onHit?.(npc, pushAlong, pushAcross, turn);
    else if (npc.typeKey === 'police' && !pushAlong && !pushAcross && !turn) {
      this.alertPolice(npc);
      return;
    }
    npc.collisionTimer = 0.95;
    npc.hitCooldown = 0.5;
    npc.v = Math.max(0, npc.v + pushAlong);
    npc.bumpLatVel = clamp(pushAcross, -3.2, 3.2);
    npc.spin = clamp(turn, -1.4, 1.4);
    const blow = Math.hypot(pushAlong, pushAcross);
    // A hard blow ends the drive for them too; after a lighter one they are careful for a while
    if (blow > 6.5) npc.wreck = Math.max(npc.wreck, 45);
    else if (blow > 1.2) {
      npc.shaken = Math.max(npc.shaken, 4 + blow);
      npc.accel = -3;
      npc.wanted = Math.min(npc.wanted, -2);
    }
    if (npc.laneState !== 'KEEP' && !(npc.laneState === 'CHANGING' && npc.lane === npc.targetLane)) this.stay(npc, 5);
    // Nobody likes a dent
    if (blow > 0.4 && blow <= 6.5) {
      npc.hornPause = 0;
      this.honk(npc, true);
      this.vex(npc, 0.34 + blow * 0.08, 1.7);
    }
  }

  /**
   * Advances traffic by one fixed time step.
   * @param dt seconds
   * @param signals what the player is telling other drivers
   */
  step(dt: number, player: HighwayPlayer, weather: Weather, signals: DriverSignals) {
    this.simTime += dt;
    this.patrolTimer = Math.max(0, this.patrolTimer - dt);
    this.sinceFlash += dt;
    for (const other of this.others) other.hitCooldown = Math.max(0, other.hitCooldown - dt);
    for (const npc of this.vehicles) npc.beaconTimer = Math.max(0, npc.beaconTimer - dt);
    if (this.led) {
      for (const npc of this.vehicles) {
        npc.hitCooldown = Math.max(0, npc.hitCooldown - dt);
        npc.collisionTimer = Math.max(0, npc.collisionTimer - dt);
      }
      return;
    }
    this.tick++;
    this.dt = dt;
    this.moving = false;
    this.mods = manners(weather);
    this.dark = weather.isNight;
    this.chase -= dt;
    if (this.chaser && (this.chase <= 0 || this.player.stuck || !this.vehicles.includes(this.chaser))) this.chaser = null;

    const { zone } = this.route.getZoneInfo(player.s);
    this.watch(player, dt, signals.signal);
    this.reach();
    if (this.tick % 30 === 1) this.park();
    if (this.on) this.wave.step(dt, this.flow);
    this.supply(zone);
    if (this.on) this.feedRamp(zone);
    if (this.on && this.tick % 15 === 0) this.fillStops();
    this.sortLanes();
    if (this.tick % 6 === 0) this.mindPlayer();
    if (signals.horn || signals.highBeams) this.askForWay(signals.highBeams ? 130 : 95);
    if (this.tick % 20 === 0) this.makeWayForPolice();

    const { askers, vehicles, tick } = this;
    askers.length = 0;
    if (this.player.targetLane !== -1) askers.push(this.player);
    for (const npc of vehicles) if (npc.laneState === 'SIGNALING' || (npc.laneState === 'MERGING' && npc.s > npc.clearS - 30)) askers.push(npc);

    for (const npc of vehicles) {
      npc.prevS = npc.s;
      npc.prevD = npc.d;
      npc.prevYaw = npc.yaw;
      this.tickTimers(npc, dt, signals.highBeams, weather.isNight);
      if ((tick + npc.id) % LOOK_STEPS === 0) this.look(npc);
      if ((tick + npc.id) % THINK_STEPS === 0) this.think(npc);
      if (npc.stop) this.call(npc, npc.stop, dt);
      if (npc.feud) this.quarrel(npc, dt);
      const leaves = npc.laneState === 'EXITING' || npc.laneState === 'CALLING';
      if (leaves && npc.lane !== npc.targetLane) this.change(npc, dt);
      if (!leaves) {
        npc.decisionTimer -= dt;
        if (npc.decisionTimer <= 0 && npc.laneState !== 'CHANGING' && npc.laneState !== 'MERGING') this.decide(npc);
        if (npc.laneState !== 'KEEP') this.change(npc, dt);
      } else if (npc.laneState === 'EXITING' && zone !== 'highway' && this.route.getZoneInfo(npc.s).zone !== 'highway') {
        // The player left the highway as well, so they share the road in town
        npc.laneState = 'KEEP';
        npc.exitingState = 'RAMP_FLOW';
        npc.wantsExit = false;
        npc.blinkerDir = 0;
      }
      this.move(npc, dt);
    }
    this.keepApart();
  }
}

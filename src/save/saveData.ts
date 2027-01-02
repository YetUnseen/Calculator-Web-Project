import { clamp } from '../core/math';
import {
  MANUAL_VERSIONS, MAX_UPGRADE_LEVEL, PLAYER_CARS, UPGRADE_DEFS, UPGRADE_KEYS, type UpgradeLevels
} from '../data/cars';
import { cleanPlate, makeDefaultCustom, STYLE_FIELDS, styleRow, type CustomStyle } from '../data/styling';
import { DEFAULT_BINDINGS, type Bindings } from '../input/actions';
import { DRIVE_MODES, type DriveMode } from '../data/driveModes';
import { isDay, type DailyState } from '../data/daily';
import { GOAL_IDS, goalOf, type GoalId, type GoalState } from '../data/goals';
import type { TransmissionMode } from '../sim/types';
import { makeDefaultTouch, sanitizeTouch, type TouchSettings } from './touch';

export const STORAGE_KEY = 'highway_drive_save_v1';
const BACKUP_KEY = STORAGE_KEY + '_unreadable';

export const TRANSMISSION_MODES: readonly TransmissionMode[] = ['AUTO', 'SEMI', 'MANUAL'];
export const GAUGE_STYLES = ['digital', 'analog'] as const;
export type GaugeStyle = (typeof GAUGE_STYLES)[number];
export const QUALITY_MODES = ['AUTO', 'ULTRA', 'HIGH', 'MEDIUM', 'LOW', 'VERY_LOW'] as const;
export type QualityMode = (typeof QUALITY_MODES)[number];
export const CAMERA_COUNT = 4;
export const WEATHER_COUNT = 6;
export const DEFAULT_SEAT_CONFIG = { y: 0, z: 0, pitchDeg: 0, fov: 74 };

export type { TouchSettings } from './touch';

export interface SeatConfig {
  y: number;
  z: number;
  pitchDeg: number;
  fov: number;
}

/** The real D-100 through Istanbul, or the highway made up for this game. */
export const ROADS = ['D100', 'COAST'] as const;
export type RoadChoice = (typeof ROADS)[number];

/** What the slider for the steering allows. */
export const STEERING_RANGE = [0.5, 2] as const;

/** How loud everything is, and what can be turned up and down by itself: 1 as usual, up to `SOUND_MOST`. */
export const SOUND_GROUPS = ['all', 'engine', 'traffic', 'road', 'effects'] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number];
export type SoundLevels = Record<SoundGroup, number>;
export const SOUND_MOST = 1.5;

export interface Settings {
  metric: boolean;
  camera: number;
  mirror: boolean;
  /** The map in the corner. */
  minimap: boolean;
  /** Whether the display shows how fast the game is drawn. */
  frameRate: boolean;
  weather: number;
  /** Whether the day goes by and the weather changes while one drives. */
  weatherChanges: boolean;
  quality: QualityMode;
  road: RoadChoice;
  /** Which place on the D-100 a drive starts from. */
  start: number;
  /** See `TRAFFIC_LEVELS`. */
  traffic: number;
  motionBlur: boolean;
  muted: boolean;
  sound: SoundLevels;
  /** How sensitive the steering is, 1 as usual. See `STEERING_RANGE`. */
  steering: number;
  driveMode: DriveMode;
  touch: TouchSettings;
  bindings: Bindings;
}

/** Goes up when a save has to be read in another way than before. Saves from before there was a number have none. */
const SAVE_VERSION = 2;

/** Everything that is remembered between visits. */
export interface SaveState {
  version: number;
  bank: number;
  activeCarId: string;
  ownedCars: string[];
  carUpgrades: Record<string, UpgradeLevels>;
  carPaints: Record<string, number>;
  carCustom: Record<string, CustomStyle>;
  transmissionMode: TransmissionMode;
  gaugeStyle: GaugeStyle;
  seatConfig: SeatConfig;
  totalDistanceKm: number;
  crashStreak: number;
  stats: { citiesVisited: number };
  goals: Record<GoalId, GoalState>;
  daily: DailyState;
  /** The car that the police keep, and how many metres to drive until the player has the keys back. */
  impound: { car: string; metres: number } | null;
  /** What the way on the toll road costs so far, for a player who has not come to the gate where one pays. */
  toll: number;
  settings: Settings;
}

type Unknown = Record<string, unknown>;

const isObject = (value: unknown): value is Unknown => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? value as T : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

export function makeDefaultUpgrades(): UpgradeLevels {
  return Object.fromEntries(UPGRADE_KEYS.map((key) => [key, 0])) as UpgradeLevels;
}

const soundLevels = (raw: unknown) => {
  const levels = isObject(raw) ? raw : {};
  return Object.fromEntries(SOUND_GROUPS.map((group) => [group, clamp(finite(levels[group], 1), 0, SOUND_MOST)])) as SoundLevels;
};

function makeDefaultSettings(): Settings {
  return {
    metric: true,
    camera: 0,
    mirror: true,
    minimap: true,
    frameRate: false,
    weather: 0,
    weatherChanges: true,
    quality: 'AUTO',
    road: 'D100',
    start: 0,
    traffic: 1,
    motionBlur: true,
    muted: false,
    sound: soundLevels(null),
    steering: 1,
    driveMode: 'NORMAL',
    touch: makeDefaultTouch(),
    bindings: { ...DEFAULT_BINDINGS }
  };
}

export function createDefaultState(): SaveState {
  const starter = PLAYER_CARS[0];
  return {
    version: SAVE_VERSION,
    bank: 0,
    activeCarId: starter.id,
    ownedCars: [starter.id],
    carUpgrades: { [starter.id]: makeDefaultUpgrades() },
    carPaints: { [starter.id]: starter.defaultColor },
    carCustom: { [starter.id]: makeDefaultCustom() },
    transmissionMode: 'AUTO',
    gaugeStyle: 'digital',
    seatConfig: { ...DEFAULT_SEAT_CONFIG },
    totalDistanceKm: 0,
    crashStreak: 0,
    stats: { citiesVisited: 0 },
    goals: sanitizeGoals(null, 0),
    daily: sanitizeDaily(null),
    impound: null,
    toll: 0,
    settings: makeDefaultSettings()
  };
}

/** Longer than this the police keep no car, however often somebody fights. */
export const IMPOUND_MOST = 15000;

function sanitizeImpound(raw: unknown, ownedCars: readonly string[]): SaveState['impound'] {
  if (!isObject(raw) || !ownedCars.includes(raw.car as string)) return null;
  const metres = clamp(finite(raw.metres, 0), 0, IMPOUND_MOST);
  return metres > 0 ? { car: raw.car as string, metres } : null;
}

function sanitizeDaily(raw: unknown): DailyState {
  if (!isObject(raw) || !isDay(raw.day)) return { day: '', row: 0 };
  return { day: raw.day, row: clamp(Math.floor(finite(raw.row, 1)), 1, 100000) };
}

/** @param km what was driven before there were goals, which counts too */
function sanitizeGoals(raw: unknown, km: number) {
  return Object.fromEntries(GOAL_IDS.map((id): [GoalId, GoalState] => {
    const one = isObject(raw) && isObject(raw[id]) ? raw[id] : {};
    return [id, {
      have: Math.max(0, finite(one.have, id === 'distance' ? km : 0)),
      paid: clamp(Math.floor(finite(one.paid, 0)), 0, goalOf(id).steps.length)
    }];
  })) as Record<GoalId, GoalState>;
}

export function sanitizeUpgrades(raw: unknown) {
  const levels = makeDefaultUpgrades();
  if (!isObject(raw)) return levels;
  for (const key of UPGRADE_KEYS) {
    levels[key] = clamp(Math.floor(finite(raw[key], 0)), 0, MAX_UPGRADE_LEVEL);
  }
  return levels;
}

export function sanitizeCustom(raw: unknown) {
  const custom = makeDefaultCustom();
  if (!isObject(raw)) return custom;
  for (const key of STYLE_FIELDS) {
    if (styleRow(key).options.some((item) => item.id === raw[key])) custom[key] = raw[key] as string;
  }
  if (typeof raw.plateText === 'string') custom.plateText = cleanPlate(raw.plateText).trim();
  return custom;
}

export function sanitizeSeatConfig(raw: unknown): SeatConfig {
  const src = isObject(raw) ? raw : {};
  const def = DEFAULT_SEAT_CONFIG;
  return {
    y: Math.round(clamp(finite(src.y, def.y), -0.12, 0.18) * 1000) / 1000,
    z: Math.round(clamp(finite(src.z, def.z), -0.20, 0.22) * 1000) / 1000,
    pitchDeg: Math.round(clamp(finite(src.pitchDeg, def.pitchDeg), -8, 10) * 2) / 2,
    fov: Math.round(clamp(finite(src.fov, def.fov), 55, 90))
  };
}

function sanitizeSettings(raw: unknown): Settings {
  const def = makeDefaultSettings();
  if (!isObject(raw)) return def;
  const bindings = { ...def.bindings };
  if (isObject(raw.bindings)) {
    for (const action of Object.keys(bindings)) {
      const code = raw.bindings[action];
      if (typeof code === 'string' && /^[A-Za-z0-9]{1,24}$/.test(code)) bindings[action] = code;
    }
    // These came later: a player who already uses their keys for something else keeps that
    for (const [late, spare] of [['handbrake', 'KeyO'], ['rooms', 'F2'], ['photo', 'F9'], ['ignition', 'F4'], ['getOut', 'F8']]) {
      const taken = Object.keys(bindings).some((action) => action !== late && bindings[action] === bindings[late]);
      if (taken && raw.bindings[late] === undefined) bindings[late] = spare;
    }
  }
  return {
    metric: bool(raw.metric, def.metric),
    camera: clamp(Math.floor(finite(raw.camera, 0)), 0, CAMERA_COUNT - 1),
    mirror: bool(raw.mirror, def.mirror),
    minimap: bool(raw.minimap, def.minimap),
    frameRate: bool(raw.frameRate, def.frameRate),
    weather: clamp(Math.floor(finite(raw.weather, 0)), 0, WEATHER_COUNT - 1),
    // Before there was this choice, whoever had picked a weather wanted that one
    weatherChanges: bool(raw.weatherChanges, finite(raw.weather, 0) === 0),
    // An early version had a second name for low
    quality: oneOf(raw.quality === 'I5_FAST' ? 'LOW' : raw.quality, QUALITY_MODES, def.quality),
    road: oneOf(raw.road, ROADS, def.road),
    start: clamp(Math.floor(finite(raw.start, 0)), 0, 60),
    traffic: clamp(Math.floor(finite(raw.traffic, 1)), 0, 5),
    motionBlur: bool(raw.motionBlur, def.motionBlur),
    muted: bool(raw.muted, def.muted),
    sound: soundLevels(raw.sound),
    driveMode: oneOf(raw.driveMode, DRIVE_MODES, def.driveMode),
    // This used to be a setting of the touch screen alone
    steering: clamp(finite(raw.steering, isObject(raw.touch) ? finite(raw.touch.sensitivity, 1) : 1), ...STEERING_RANGE),
    touch: sanitizeTouch(raw.touch),
    bindings
  };
}

const part = (raw: unknown): Unknown => (isObject(raw) ? raw : {});

/**
 * For a while some cars were always manual, and five were also sold as a manual that was a car of its own. Whoever bought one of those
 * keeps the car with everything done to it. Who had both keeps the one driven last, and gets back what the other one cost.
 */
function withoutManualVersions(save: Unknown): Unknown {
  const owned: unknown[] = Array.isArray(save.ownedCars) ? save.ownedCars : [];
  const next: Unknown = { ...save, ownedCars: [...owned], carUpgrades: { ...part(save.carUpgrades) }, carPaints: { ...part(save.carPaints) }, carCustom: { ...part(save.carCustom) } };
  const cars = next.ownedCars as unknown[], parts = [next.carUpgrades, next.carPaints, next.carCustom] as Unknown[];
  for (const [id, { car, price }] of Object.entries(MANUAL_VERSIONS)) {
    if (!owned.includes(id)) continue;
    const both = owned.includes(car), driven = save.activeCarId === id, kept = both && !driven ? car : id;
    if (both) {
      const levels = sanitizeUpgrades(part(save.carUpgrades)[kept === id ? car : id]);
      const spent = UPGRADE_KEYS.reduce((sum, key) => sum + UPGRADE_DEFS[key].costs.slice(0, levels[key] + 1).reduce((a, b) => a + b, 0), 0);
      next.bank = finite(next.bank, 0) + spent + (kept === id ? PLAYER_CARS.find((one) => one.id === car)?.price ?? price : price);
    }
    for (const of of parts) {
      if (kept === id) of[car] = of[id];
      delete of[id];
    }
    cars.splice(cars.indexOf(id), 1, ...(both ? [] : [car]));
    if (driven) next.activeCarId = car;
  }
  // What was chosen before was not used any more, so nobody is to find a stick in the car now without having asked for it
  if (part(part(save.settings).bindings).ignition !== undefined && save.transmissionMode === 'MANUAL') next.transmissionMode = 'AUTO';
  return next;
}

/** Turns whatever was stored, by any version of the game, into a complete and valid state. */
export function migrateSave(stored: unknown): SaveState {
  if (!isObject(stored)) return createDefaultState();
  const parsed = finite(stored.version, 1) < 2 ? withoutManualVersions(stored) : stored;
  const def = createDefaultState();
  const validIds = new Set(PLAYER_CARS.map((car) => car.id));
  const owned = Array.isArray(parsed.ownedCars) ? parsed.ownedCars.filter((id: string) => validIds.has(id)) : [];
  const ownedCars = [...new Set([PLAYER_CARS[0].id, ...owned])];

  const carUpgrades: SaveState['carUpgrades'] = {};
  const carPaints: SaveState['carPaints'] = {};
  const carCustom: SaveState['carCustom'] = {};
  for (const id of ownedCars) {
    const { defaultColor } = PLAYER_CARS.find((car) => car.id === id) ?? PLAYER_CARS[0];
    carUpgrades[id] = sanitizeUpgrades(isObject(parsed.carUpgrades) ? parsed.carUpgrades[id] : null);
    carPaints[id] = clamp(Math.floor(finite(isObject(parsed.carPaints) ? parsed.carPaints[id] : null, defaultColor)), 0, 0xffffff);
    carCustom[id] = sanitizeCustom(isObject(parsed.carCustom) ? parsed.carCustom[id] : null);
  }

  // Early versions had other names for two of the gearboxes
  const renamed: Record<string, string> = { DCT: 'SEMI', CVT: 'AUTO' };
  const transmission = renamed[String(parsed.transmissionMode)] ?? parsed.transmissionMode;

  const seatConfig = sanitizeSeatConfig(parsed.seatConfig);
  // ... and a narrower default view from the driver's seat
  if (seatConfig.y === 0 && seatConfig.z === 0 && seatConfig.pitchDeg === 0 && seatConfig.fov === 68) {
    seatConfig.fov = DEFAULT_SEAT_CONFIG.fov;
  }

  return {
    ...parsed, // anything a newer version stored is kept
    version: Math.max(SAVE_VERSION, finite(parsed.version, 1)),
    bank: Math.max(0, finite(parsed.bank, 0)),
    activeCarId: oneOf(parsed.activeCarId, ownedCars, ownedCars[0]),
    ownedCars,
    carUpgrades,
    carPaints,
    carCustom,
    transmissionMode: oneOf(transmission, TRANSMISSION_MODES, def.transmissionMode),
    gaugeStyle: oneOf(parsed.gaugeStyle, GAUGE_STYLES, def.gaugeStyle),
    seatConfig,
    totalDistanceKm: Math.max(0, finite(parsed.totalDistanceKm, 0)),
    crashStreak: Math.max(0, Math.floor(finite(parsed.crashStreak, 0))),
    stats: {
      ...(isObject(parsed.stats) ? parsed.stats : {}),
      citiesVisited: Math.max(0, Math.floor(finite(isObject(parsed.stats) ? parsed.stats.citiesVisited : 0, 0)))
    },
    goals: sanitizeGoals(parsed.goals, Math.max(0, finite(parsed.totalDistanceKm, 0))),
    daily: sanitizeDaily(parsed.daily),
    impound: sanitizeImpound(parsed.impound, ownedCars),
    toll: clamp(finite(parsed.toll, 0), 0, 5000),
    settings: sanitizeSettings(parsed.settings)
  };
}

/** Browser storage, or null where it is blocked (private windows, strict settings). */
export function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Reads and writes the save. Storage that is missing or full never breaks the game. */
export class SaveFile {
  storage: Storage | null;

  constructor(storage: Storage | null) {
    this.storage = storage;
  }

  load(): SaveState {
    let raw: string | null = null;
    try {
      raw = this.storage ? this.storage.getItem(STORAGE_KEY) : null;
      return raw ? migrateSave(JSON.parse(raw)) : createDefaultState();
    } catch {
      // Not readable as a save. Keep a copy before a new one replaces it.
      this._write(BACKUP_KEY, raw);
      return createDefaultState();
    }
  }

  save(state: SaveState) {
    return this._write(STORAGE_KEY, JSON.stringify(state));
  }

  _write(key: string, text: string | null) {
    if (!this.storage || !text) return false;
    try {
      this.storage.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }
}

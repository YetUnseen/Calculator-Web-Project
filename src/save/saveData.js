import { clamp } from '../core/math.js';
import { PLAYER_CARS, UPGRADE_DEFS, MAX_UPGRADE_LEVEL, CUSTOM_VALIDATORS } from '../data/cars.js';
import { DEFAULT_BINDINGS } from '../input/actions.js';

export const STORAGE_KEY = 'highway_drive_save_v1';
const BACKUP_KEY = STORAGE_KEY + '_unreadable';

export const TRANSMISSION_MODES = ['AUTO', 'SEMI', 'MANUAL'];
export const GAUGE_STYLES = ['digital', 'analog'];
export const QUALITY_MODES = ['AUTO', 'ULTRA', 'HIGH', 'MEDIUM', 'LOW', 'I5_FAST'];
export const CAMERA_COUNT = 4;
export const WEATHER_COUNT = 6;
export const DEFAULT_SEAT_CONFIG = { y: 0, z: 0, pitchDeg: 0, fov: 74 };

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

export function makeDefaultUpgrades() {
  return Object.fromEntries(Object.keys(UPGRADE_DEFS).map((key) => [key, 0]));
}

export function makeDefaultCustom() {
  return { rim: 'silver', spoiler: 'stock', tint: 'light', stripe: 'none', underglow: 'none' };
}

function makeDefaultSettings() {
  return {
    metric: true,
    camera: 0,
    mirror: true,
    weather: 0,
    quality: 'AUTO',
    muted: false,
    bindings: { ...DEFAULT_BINDINGS }
  };
}

export function createDefaultState() {
  const starter = PLAYER_CARS[0];
  return {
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
    settings: makeDefaultSettings()
  };
}

export function sanitizeUpgrades(raw) {
  const levels = makeDefaultUpgrades();
  if (!isObject(raw)) return levels;
  for (const key of Object.keys(levels)) {
    levels[key] = clamp(Math.floor(finite(raw[key], 0)), 0, MAX_UPGRADE_LEVEL);
  }
  return levels;
}

export function sanitizeCustom(raw) {
  const custom = makeDefaultCustom();
  if (!isObject(raw)) return custom;
  for (const key of Object.keys(custom)) {
    if (CUSTOM_VALIDATORS[key].some((item) => item.id === raw[key])) custom[key] = raw[key];
  }
  return custom;
}

export function sanitizeSeatConfig(raw) {
  const src = isObject(raw) ? raw : {};
  const def = DEFAULT_SEAT_CONFIG;
  return {
    y: Math.round(clamp(finite(src.y, def.y), -0.12, 0.18) * 1000) / 1000,
    z: Math.round(clamp(finite(src.z, def.z), -0.20, 0.22) * 1000) / 1000,
    pitchDeg: Math.round(clamp(finite(src.pitchDeg, def.pitchDeg), -8, 10) * 2) / 2,
    fov: Math.round(clamp(finite(src.fov, def.fov), 55, 90))
  };
}

function sanitizeSettings(raw) {
  const def = makeDefaultSettings();
  if (!isObject(raw)) return def;
  const bindings = { ...def.bindings };
  if (isObject(raw.bindings)) {
    for (const action of Object.keys(bindings)) {
      const code = raw.bindings[action];
      if (typeof code === 'string' && /^[A-Za-z0-9]{1,24}$/.test(code)) bindings[action] = code;
    }
  }
  return {
    metric: bool(raw.metric, def.metric),
    camera: clamp(Math.floor(finite(raw.camera, 0)), 0, CAMERA_COUNT - 1),
    mirror: bool(raw.mirror, def.mirror),
    weather: clamp(Math.floor(finite(raw.weather, 0)), 0, WEATHER_COUNT - 1),
    quality: oneOf(raw.quality, QUALITY_MODES, def.quality),
    muted: bool(raw.muted, def.muted),
    bindings
  };
}

/** Turns whatever was stored, by any version of the game, into a complete and valid state. */
export function migrateSave(parsed) {
  if (!isObject(parsed)) return createDefaultState();
  const def = createDefaultState();
  const validIds = new Set(PLAYER_CARS.map((car) => car.id));
  const owned = Array.isArray(parsed.ownedCars) ? parsed.ownedCars.filter((id) => validIds.has(id)) : [];
  const ownedCars = [...new Set([PLAYER_CARS[0].id, ...owned])];

  const carUpgrades = {};
  const carPaints = {};
  const carCustom = {};
  for (const id of ownedCars) {
    const { defaultColor } = PLAYER_CARS.find((car) => car.id === id);
    carUpgrades[id] = sanitizeUpgrades(isObject(parsed.carUpgrades) ? parsed.carUpgrades[id] : null);
    carPaints[id] = clamp(Math.floor(finite(isObject(parsed.carPaints) ? parsed.carPaints[id] : null, defaultColor)), 0, 0xffffff);
    carCustom[id] = sanitizeCustom(isObject(parsed.carCustom) ? parsed.carCustom[id] : null);
  }

  // Early versions had other names for two of the gearboxes
  const transmission = { DCT: 'SEMI', CVT: 'AUTO' }[parsed.transmissionMode] || parsed.transmissionMode;

  const seatConfig = sanitizeSeatConfig(parsed.seatConfig);
  // ... and a narrower default view from the driver's seat
  if (seatConfig.y === 0 && seatConfig.z === 0 && seatConfig.pitchDeg === 0 && seatConfig.fov === 68) {
    seatConfig.fov = DEFAULT_SEAT_CONFIG.fov;
  }

  return {
    ...parsed, // anything a newer version stored is kept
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
  constructor(storage) {
    this.storage = storage;
  }

  load() {
    let raw = null;
    try {
      raw = this.storage && this.storage.getItem(STORAGE_KEY);
      return raw ? migrateSave(JSON.parse(raw)) : createDefaultState();
    } catch {
      // Not readable as a save. Keep a copy before a new one replaces it.
      this._write(BACKUP_KEY, raw);
      return createDefaultState();
    }
  }

  save(state) {
    return this._write(STORAGE_KEY, JSON.stringify(state));
  }

  _write(key, text) {
    if (!this.storage || !text) return false;
    try {
      this.storage.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }
}

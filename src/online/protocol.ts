import { clamp } from '../core/math';
import { PLAYER_CARS, type CarDef } from '../data/cars';
import type { CustomStyle } from '../data/styling';
import { WEATHER_PRESETS } from '../data/weather';
import { TRAFFIC_LEVELS } from '../sim/flow';
import { ROADS, sanitizeCustom, type RoadChoice } from '../save/saveData';

/** What the game and the room server say to each other. Both check everything they are told. */

export const MAX_DRIVERS = 15;
export const NAME_LENGTH = 18;
export const ROOM_NAME_LENGTH = 34;
export const ABOUT_LENGTH = 140;
export const PASSWORD_LENGTH = 24;
export const DEFAULT_PORT = 8190;

export const GEARBOXES = ['ANY', 'SHIFT', 'MANUAL'] as const;
export const DAMAGES = [0, 50, 100, 150] as const;
export const CHANGES = [0, 3, 5, 10, 20, 30] as const;

/** Everything whoever opens a room decides about it. */
export interface RoomConfig {
  name: string;
  about: string;
  /** Never sent to anyone else. */
  password: string;
  slots: number;
  road: RoadChoice;
  /** Which place on the D-100 everyone starts from. */
  start: number;
  weather: number;
  /** Minutes until the next weather, 0 to keep it. */
  change: number;
  /** See `TRAFFIC_LEVELS`; -1 for an empty road. */
  traffic: number;
  /** Per cent of ordinary grip. */
  grip: number;
  /** Per cent of ordinary damage. */
  damage: number;
  /** Whether drivers can hit each other. */
  contact: boolean;
  gearbox: (typeof GEARBOXES)[number];
  /** Whether cruise control and the speed limiter work. */
  assist: boolean;
  /** Only the view from the driver's seat. */
  inside: boolean;
  /** Whether cars keep what was fitted in the garage. */
  tuned: boolean;
  /** Cars that may be driven; empty for whatever each driver owns. */
  cars: string[];
}

export interface RoomInfo extends Omit<RoomConfig, 'password'> {
  id: string;
  locked: boolean;
  drivers: number;
  /** What the speed traps are rolled with. Older servers do not send it. */
  seed?: number;
  /** The driver who may change the room, 0 if it belongs to nobody. */
  host: number;
}

export interface DriverInfo {
  name: string;
  car: string;
  color: number;
  custom: CustomStyle;
}
export interface RoomDriver extends DriverInfo {
  id: number;
}

/**
 * Where a car is: `[time, s, d, speed, speed across, yaw, steer, flags, visit]`. Time is the server's,
 * in seconds; `visit` is the road: the slot of the exit a driver took, -1 on the highway. On the real roads see
 * `CityRouteController.roadAt`; `s` is in metres of the survey there, and 300000 less those on the way back.
 */
export type CarState = [t: number, s: number, d: number, v: number, across: number, yaw: number, steer: number, flags: number, visit: number];
export const FLAG = { brake: 1, left: 2, right: 4, lights: 8, highBeams: 16, crashed: 32, away: 64 } as const;

/** One car of the traffic: `[id, type, paint, s, d, speed, yaw, flags]`. */
export type TrafficState = [id: number, type: number, paint: number, s: number, d: number, v: number, yaw: number, flags: number];
export const TRAFFIC_FLAG = { brake: 1, left: 2, right: 4, beacon: 8 } as const;
/** More than there can be, even in a jam. */
export const MAX_TRAFFIC = 200;

export type ToServer =
  | { k: 'ping'; t: number }
  | { k: 'list' }
  | { k: 'create'; room: RoomConfig; driver: DriverInfo; token: string }
  /** `token` gets a driver back into the seat they had; `room` opens the room again if a new server does not know it. */
  | { k: 'join'; id: string; password: string; driver: DriverInfo; token: string; room?: RoomConfig }
  | { k: 'leave' }
  | { k: 'room'; room: RoomConfig }
  | { k: 'remove'; id: number }
  | { k: 'driver'; driver: DriverInfo }
  | { k: 's'; s: CarState }
  | { k: 'n'; t: number; n: TrafficState[] }
  | { k: 'hit'; id: number; along: number; across: number; turn: number };

export type ToGame =
  | { k: 'pong'; t: number; now: number }
  /** `server` tells one server from another behind the same address. */
  | { k: 'rooms'; rooms: RoomInfo[]; online: number; server: string }
  | { k: 'joined'; you: number; room: RoomInfo; drivers: RoomDriver[]; again: boolean }
  | { k: 'room'; room: RoomInfo }
  | { k: 'in'; driver: RoomDriver }
  | { k: 'driver'; driver: RoomDriver }
  | { k: 'out'; id: number }
  /** Whose traffic everyone near them sees; 0 for one's own. */
  | { k: 'lead'; id: number; count: number }
  | { k: 's'; s: [id: number, ...state: CarState][] }
  | { k: 'n'; id: number; t: number; n: TrafficState[] }
  | { k: 'hit'; id: number; along: number; across: number; turn: number }
  | { k: 'left'; why: string }
  | { k: 'no'; why: string };

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const whole = (value: unknown, from: number, to: number, fallback: number) => (isNumber(value) ? clamp(Math.round(value), from, to) : fallback);
const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? value as T : fallback);
const yes = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

/** One line of ordinary text: no control characters, nothing that turns the writing around or piles up on it. */
export function cleanText(value: unknown, length: number) {
  if (typeof value !== 'string') return '';
  return [...value.slice(0, length * 4).normalize('NFC').replace(/\s+/g, ' ').replace(/[\p{C}\p{M}]/gu, '').trim()].slice(0, length).join('').trim();
}

export const DEFAULT_ROOM: RoomConfig = {
  name: '', about: '', password: '', slots: MAX_DRIVERS, road: 'D100', start: 0, weather: 0, change: 0, traffic: 1, grip: 100, damage: 100,
  contact: true, gearbox: 'ANY', assist: true, inside: false, tuned: true, cars: []
};

/** The cars one may drive in a room, or none for any: those picked for it, as far as they have the gearbox it asks for. */
export function roomCars({ cars, gearbox }: Pick<RoomConfig, 'cars' | 'gearbox'>): string[] {
  if (gearbox === 'ANY') return cars;
  const suits = (car: CarDef) => car.gearbox === 'MANUAL' || (gearbox === 'SHIFT' && car.gearbox === 'PADDLES');
  const picked = PLAYER_CARS.filter(({ id }) => !cars.length || cars.includes(id)), models = picked.map(({ model }) => model);
  // If none of them has it, perhaps another version of them does
  const fit = [picked, PLAYER_CARS.filter(({ model }) => models.includes(model))].map((list) => list.filter(suits)).find((list) => list.length);
  return fit?.map(({ id }) => id) ?? cars;
}

export function cleanRoom(raw: unknown): RoomConfig {
  const def = DEFAULT_ROOM;
  const from = isObject(raw) ? raw : {};
  const cars = Array.isArray(from.cars) ? PLAYER_CARS.filter(({ id }) => (from.cars as unknown[]).includes(id)).map(({ id }) => id) : [];
  return {
    name: cleanText(from.name, ROOM_NAME_LENGTH) || 'Open road',
    about: cleanText(from.about, ABOUT_LENGTH),
    password: cleanText(from.password, PASSWORD_LENGTH),
    slots: whole(from.slots, 2, MAX_DRIVERS, def.slots),
    road: oneOf(from.road, ROADS, def.road),
    start: whole(from.start, 0, 60, def.start),
    weather: whole(from.weather, 0, WEATHER_PRESETS.length - 1, def.weather),
    change: oneOf(from.change, CHANGES, def.change),
    traffic: whole(from.traffic, -1, TRAFFIC_LEVELS.length - 1, def.traffic),
    grip: whole(from.grip, 80, 110, def.grip),
    damage: oneOf(from.damage, DAMAGES, def.damage),
    contact: yes(from.contact, def.contact),
    gearbox: oneOf(from.gearbox, GEARBOXES, def.gearbox),
    assist: yes(from.assist, def.assist),
    inside: yes(from.inside, def.inside),
    tuned: yes(from.tuned, def.tuned),
    cars: cars.length === PLAYER_CARS.length ? [] : cars
  };
}

export function cleanDriver(raw: unknown): DriverInfo {
  const from = isObject(raw) ? raw : {};
  const car = PLAYER_CARS.find(({ id }) => id === from.car) ?? PLAYER_CARS[0];
  return {
    name: cleanText(from.name, NAME_LENGTH) || 'Driver',
    car: car.id,
    color: whole(from.color, 0, 0xffffff, car.defaultColor),
    custom: sanitizeCustom(from.custom)
  };
}

export function cleanState(raw: unknown): CarState | null {
  if (!Array.isArray(raw) || raw.length !== 9 || !raw.every(isNumber)) return null;
  const [t, s, d, v, across, yaw, steer, flags, visit] = raw as number[];
  if (Math.abs(s) > 1e7) return null;
  return [t, s, clamp(d, -40, 40), clamp(v, -30, 200), clamp(across, -60, 60), clamp(yaw, -7, 7), clamp(steer, -2, 2), flags & 127, whole(visit, -1, 1e6, -1)];
}

export function cleanTraffic(raw: unknown): TrafficState[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TRAFFIC) return null;
  return raw.every((car) => Array.isArray(car) && car.length === 8 && car.every(isNumber)) ? raw as TrafficState[] : null;
}

const HIT_LIMIT = 60;
export function cleanHit(raw: Loose) {
  const { id, along, across, turn } = raw;
  if (!isNumber(id) || !isNumber(along) || !isNumber(across) || !isNumber(turn)) return null;
  return { id, along: clamp(along, -HIT_LIMIT, HIT_LIMIT), across: clamp(across, -HIT_LIMIT, HIT_LIMIT), turn: clamp(turn, -5, 5) };
}

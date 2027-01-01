import { clamp } from '../core/math';

/** How a finger steers. */
export const TOUCH_STEERING = ['SLIDER', 'ARROWS', 'WHEEL', 'TILT'] as const;
export type TouchSteering = (typeof TOUCH_STEERING)[number];

/** Parts of the controls that can be moved, and the buttons that can be left out. */
export const TOUCH_GROUPS = ['steer', 'signals', 'clutch', 'pedals', 'gears', 'extras'] as const;
export type TouchGroup = (typeof TOUCH_GROUPS)[number];
export const TOUCH_EXTRAS = ['signals', 'handbrake', 'mode', 'wipers', 'camera', 'horn', 'headlights'] as const;
export type TouchExtra = (typeof TOUCH_EXTRAS)[number];

/** How far each part was moved from its usual place, in shares of the screen. */
export type TouchLayout = Partial<Record<TouchGroup, [x: number, y: number]>>;

/** The controls on a touch screen, as the player wants them. */
export interface TouchSettings {
  steering: TouchSteering;
  /** The car accelerates by itself unless the brake is pressed. */
  autoGas: boolean;
  /** Pedals on the left, steering on the right. */
  swapped: boolean;
  size: number;
  opacity: number;
  sensitivity: number;
  vibration: boolean;
  hidden: TouchExtra[];
  /** The screen upright and on its side have a layout each. */
  portrait: TouchLayout;
  landscape: TouchLayout;
}

/** What the sliders allow. */
export const TOUCH_RANGES = { size: [0.8, 1.3], opacity: [0.3, 1], sensitivity: [0.5, 2] } as const;

export const makeDefaultTouch = (): TouchSettings => ({
  steering: 'SLIDER', autoGas: false, swapped: false, size: 1, opacity: 1, sensitivity: 1, vibration: true, hidden: [], portrait: {}, landscape: {}
});

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function sanitizeLayout(raw: unknown): TouchLayout {
  const layout: TouchLayout = {};
  if (!isObject(raw)) return layout;
  for (const group of TOUCH_GROUPS) {
    const place = raw[group];
    if (!Array.isArray(place) || place.length !== 2 || !place.every(Number.isFinite)) continue;
    layout[group] = [clamp(place[0], -1, 1), clamp(place[1], -1, 1)];
  }
  return layout;
}

export function sanitizeTouch(raw: unknown): TouchSettings {
  const touch = makeDefaultTouch();
  if (!isObject(raw)) return touch;
  if (TOUCH_STEERING.includes(raw.steering as TouchSteering)) touch.steering = raw.steering as TouchSteering;
  for (const key of ['autoGas', 'swapped', 'vibration'] as const) if (typeof raw[key] === 'boolean') touch[key] = raw[key];
  for (const key of ['size', 'opacity', 'sensitivity'] as const) {
    const value = raw[key], [min, max] = TOUCH_RANGES[key];
    if (typeof value === 'number' && Number.isFinite(value)) touch[key] = clamp(value, min, max);
  }
  if (Array.isArray(raw.hidden)) touch.hidden = TOUCH_EXTRAS.filter((id) => (raw.hidden as unknown[]).includes(id));
  touch.portrait = sanitizeLayout(raw.portrait);
  touch.landscape = sanitizeLayout(raw.landscape);
  return touch;
}

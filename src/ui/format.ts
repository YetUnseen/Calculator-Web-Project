import type { Goal } from '../data/goals';

const MPH_PER_KMH = 0.621371;

export const toDisplaySpeed = (kmh: number, metric: boolean) => Math.round(metric ? kmh : kmh * MPH_PER_KMH);
export const speedUnit = (metric: boolean) => (metric ? 'km/h' : 'mph');
export const formatSpeed = (kmh: number, metric: boolean) => `${toDisplaySpeed(kmh, metric)} ${speedUnit(metric)}`;

const moneyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const formatMoney = (amount: number) => `$${moneyFormat.format(Math.floor(amount))}`;

const MILES_PER_KM = 0.621371;
const FEET_PER_METRE = 3.28084;
export const formatHeight = (metres: number, metric: boolean) => (metric ? `${Math.round(metres)} m` : `${Math.round(metres * FEET_PER_METRE)} ft`);

/** A short way, with one decimal. Never nothing as long as there is some left. */
export const formatDistance = (metres: number, metric: boolean) => `${Math.max(0.1, Math.ceil((metres / 1000) * (metric ? 1 : MILES_PER_KM) * 10) / 10).toFixed(1)} ${metric ? 'km' : 'mi'}`;

/** What one has or needs for a goal, with its unit. */
export function goalAmount({ unit }: Goal, amount: number, metric: boolean) {
  if (unit === 'kmh') return formatSpeed(amount, metric);
  if (unit === 'm') return formatHeight(amount, metric);
  if (unit === 'km') return `${moneyFormat.format(Math.floor(metric ? amount : amount * MILES_PER_KM))} ${metric ? 'km' : 'mi'}`;
  return moneyFormat.format(Math.floor(amount));
}

/** A goal's task in words. */
export const goalTask = (goal: Goal, target: number, metric: boolean) => goal.task(goalAmount(goal, target, metric));

/** The top of the speedometer's scale for a car with this top speed. */
export function speedDialMax(topKmh: number, metric: boolean) {
  if (metric) return Math.max(280, Math.ceil((topKmh * 1.08) / 40) * 40);
  return Math.max(175, Math.ceil((topKmh * MPH_PER_KMH * 1.08) / 25) * 25);
}

const MPH_PER_KMH = 0.621371;

export const toDisplaySpeed = (kmh, metric) => Math.round(metric ? kmh : kmh * MPH_PER_KMH);
export const speedUnit = (metric) => (metric ? 'km/h' : 'mph');
export const formatSpeed = (kmh, metric) => `${toDisplaySpeed(kmh, metric)} ${speedUnit(metric)}`;

const moneyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const formatMoney = (amount) => `$${moneyFormat.format(Math.floor(amount))}`;

/** The top of the speedometer's scale for a car with this top speed. */
export function speedDialMax(topKmh, metric) {
  if (metric) return Math.max(280, Math.ceil((topKmh * 1.08) / 40) * 40);
  return Math.max(175, Math.ceil((topKmh * MPH_PER_KMH * 1.08) / 25) * 25);
}

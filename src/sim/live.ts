/**
 * How busy the roads of Istanbul are at the moment, in per cent, as the city's traffic control centre counts it. The answer comes from
 * outside, so nothing in it is taken for granted; without one, what is usual at this time of the week has to do.
 */

/** What api/traffic.js answers: the index and when it was read, in milliseconds, or null if there is none. */
export interface LiveAnswer {
  index: number | null;
  at: number;
}

const MINUTE = 60000;
/** An index older than this says nothing about now. */
export const FRESH_MS = 20 * MINUTE;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** What is usual in each hour of a working day, a Saturday and a Sunday. Estimated, not measured. */
const TYPICAL: Record<'work' | 'saturday' | 'sunday', readonly number[]> = {
  //         0                  6                     12                     18                     23
  work: [9, 5, 3, 2, 3, 7, 22, 46, 62, 55, 46, 42, 43, 45, 47, 53, 61, 70, 74, 62, 44, 31, 23, 15],
  saturday: [14, 9, 5, 3, 3, 4, 8, 15, 24, 32, 40, 46, 51, 55, 58, 60, 62, 64, 63, 56, 46, 38, 31, 23],
  sunday: [16, 10, 6, 4, 3, 3, 5, 8, 12, 17, 24, 31, 37, 42, 46, 50, 54, 58, 59, 53, 42, 31, 22, 14]
};

/** The time in Istanbul, which has been three hours ahead of UTC all year round since 2016. */
function istanbul(ms: number) {
  const date = new Date(ms + 180 * MINUTE);
  return { day: date.getUTCDay(), hour: date.getUTCHours(), minute: date.getUTCMinutes() };
}

/** How busy the city usually is at this time, in per cent. */
export function typicalIndex(ms: number) {
  const at = (when: number) => {
    const { day, hour } = istanbul(when);
    const index = TYPICAL[day === 0 ? 'sunday' : day === 6 ? 'saturday' : 'work'][hour];
    // Everyone leaves town on a Friday
    return day === 5 && hour >= 14 && hour < 21 ? index + 6 : index;
  };
  const t = istanbul(ms).minute / 60;
  return Math.round(at(ms) * (1 - t) + at(ms + 60 * MINUTE) * t);
}

const isIndex = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 99;

/** When an answer says that it was measured, in milliseconds, or null if it does not say. */
function measuredAt(body: object) {
  for (const [key, value] of Object.entries(body)) {
    if (!/date|time/i.test(key) || typeof value !== 'string') continue;
    const at = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value}+03:00`);
    if (Number.isFinite(at)) return at;
  }
  return null;
}

/** Reads the city's answer, `{"TI": 45, "TI_Av": 32}` or a list of such, or returns null if it is not one. */
export function readCityIndex(body: unknown, now: number): number | null {
  const one: unknown = Array.isArray(body) ? body[body.length - 1] : body;
  if (one === null || typeof one !== 'object') return null;
  const { TI, TrafficIndex } = one as Record<string, unknown>;
  const index = Number.isFinite(Number(TI ?? NaN)) ? Number(TI) : Number(TrafficIndex ?? NaN);
  if (!isIndex(index)) return null;
  const at = measuredAt(one);
  if (at !== null && Math.abs(now - at) > 60 * MINUTE) return null;
  return Math.round(index);
}

/** Checks the answer of our own server. */
export function readLiveAnswer(body: unknown, now: number): LiveAnswer | null {
  if (body === null || typeof body !== 'object') return null;
  const { index, at } = body as Record<string, unknown>;
  if (!isIndex(index) || typeof at !== 'number' || !Number.isFinite(at)) return null;
  // Clocks differ a little
  return now - at < FRESH_MS && at - now < 10 * MINUTE ? { index: Math.round(index), at: Math.min(at, now) } : null;
}

/** What the player is told about it: only what was measured counts as live. */
export function liveNote(answer: LiveAnswer | null, now: number) {
  if (answer && answer.index !== null && now - answer.at < FRESH_MS) return { index: answer.index, isLive: true, text: `Live now: ${answer.index} % busy` };
  const { day, hour } = istanbul(now);
  const index = typicalIndex(now);
  return { index, isLive: false, text: `Typical for ${DAYS[day]} ${hour}:00: ${index} % busy` };
}

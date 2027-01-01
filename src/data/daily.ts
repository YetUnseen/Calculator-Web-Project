/** A bonus for the first kilometre of each day, which grows with every day in a row. */
export const DAILY_METRES = 1000;
/** For the first day, the second, and so on. From the last one on it stays. */
const REWARDS = [500, 750, 1000, 1500, 2000, 2500, 3000];

export interface DailyState {
  /** The last day that was paid, as 2027-01-31, or empty. */
  day: string;
  /** How many days in a row that was. */
  row: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const number = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86400000;
export const isDay = (day: unknown): day is string => typeof day === 'string' && DAY.test(day) && Number.isFinite(number(day));

/** The day where the player is. */
export function dayOf(date: Date) {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** What `today` brings after the days before, or null if it was paid already. A clock that was put back brings nothing. */
export function nextDay({ day, row }: DailyState, today: string): (DailyState & { reward: number }) | null {
  const passed = isDay(day) ? number(today) - number(day) : Infinity;
  if (passed <= 0) return null;
  const now = passed === 1 ? row + 1 : 1;
  return { day: today, row: now, reward: REWARDS[Math.min(now, REWARDS.length) - 1] };
}

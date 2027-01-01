/** How each weather affects driving. How it looks is in `world/looks.ts`, in the same order. */
export interface Weather {
  id: string;
  name: string;
  precip: 'none' | 'rain' | 'snow';
  wetRoad: boolean;
  snowy: boolean;
  isNight: boolean;

  /** Share of dry-road grip that is left. */
  grip: number;

  /** Pay for driving in it. */
  weatherMult: number;
  headlightStrength: number;
}

export const WEATHER_PRESETS: readonly Weather[] = [
  { id: 'afternoon', name: 'Afternoon', precip: 'none', wetRoad: false, snowy: false, isNight: false, grip: 1.0, weatherMult: 1.0, headlightStrength: 0.08 },
  { id: 'sunset', name: 'Sunset', precip: 'none', wetRoad: false, snowy: false, isNight: false, grip: 1.0, weatherMult: 1.05, headlightStrength: 0.65 },
  { id: 'dusk', name: 'Night', precip: 'none', wetRoad: false, snowy: false, isNight: true, grip: 1.0, weatherMult: 1.15, headlightStrength: 1.0 },
  { id: 'rain', name: 'Rain', precip: 'rain', wetRoad: true, snowy: false, isNight: false, grip: 0.78, weatherMult: 1.25, headlightStrength: 0.72 },
  { id: 'night_rain', name: 'Night Rain', precip: 'rain', wetRoad: true, snowy: false, isNight: true, grip: 0.75, weatherMult: 1.35, headlightStrength: 1.0 },
  { id: 'snow', name: 'Snow', precip: 'snow', wetRoad: false, snowy: true, isNight: false, grip: 0.56, weatherMult: 1.40, headlightStrength: 0.70 }
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** One weather on its way to another, `t` from 0 to 1. It gets slippery and dark bit by bit; what is either one or the other changes half way. */
export function mixWeather(from: Weather, to: Weather, t: number): Weather {
  return {
    ...(t < 0.5 ? from : to),
    grip: lerp(from.grip, to.grip, t),
    weatherMult: lerp(from.weatherMult, to.weatherMult, t),
    headlightStrength: lerp(from.headlightStrength, to.headlightStrength, t)
  };
}

/** How much falls from the sky on the way from one weather to another, 0 to 1. It stops before something else begins. */
export function falling(from: Weather, to: Weather, t: number) {
  if (from.precip === to.precip) return from.precip === 'none' ? 0 : 1;
  if (t < 0.5) return from.precip === 'none' ? 0 : 1 - t * 2;
  return to.precip === 'none' ? 0 : t * 2 - 1;
}

const [AFTERNOON, SUNSET, NIGHT, RAIN, NIGHT_RAIN, SNOW] = [0, 1, 2, 3, 4, 5];
/** How long each lasts when the weather changes by itself, in seconds, and how long the change takes. */
const LASTS = [300, 130, 280, 190, 190, 200];
export const CHANGE_SECONDS = 45;

/** A day that goes by while one drives: afternoon, sunset, night and sunrise, now and then with rain, and seldom with snow. */
export class WeatherCycle {
  private left = LASTS[AFTERNOON];
  /** What it was before, by which a low sun sets or rises. */
  private before = AFTERNOON;
  private now = AFTERNOON;
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Goes on from this weather. */
  start(index: number, seconds = LASTS[index]) {
    if (index !== this.now) this.before = this.now;
    this.now = index;
    this.left = seconds;
  }

  /** Returns the next weather once it is time for it, otherwise null. */
  step(dt: number): number | null {
    this.left -= dt;
    if (this.left > 0) return null;
    this.start(this.next());
    // It lasts from when it has come
    this.left += CHANGE_SECONDS;
    return this.now;
  }

  private next() {
    const chance = this.random(), fromNight = this.before === NIGHT || this.before === NIGHT_RAIN;
    switch (this.now) {
      case AFTERNOON: return chance < 0.66 ? SUNSET : chance < 0.93 ? RAIN : SNOW;
      case SUNSET: return fromNight ? AFTERNOON : chance < 0.75 ? NIGHT : NIGHT_RAIN;
      case NIGHT: return chance < 0.7 ? SUNSET : NIGHT_RAIN;
      case RAIN: return chance < 0.55 ? SUNSET : AFTERNOON;
      case NIGHT_RAIN: return chance < 0.6 ? NIGHT : SUNSET;
      default: return AFTERNOON;
    }
  }
}

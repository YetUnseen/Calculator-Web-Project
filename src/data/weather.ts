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

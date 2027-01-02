import { clamp, smoothstep } from '../core/math';
import type { ArchetypeId } from '../data/archetypes';
import { isBus } from '../data/buses';
import type { Recordings } from './recordings';
import { VOICES, voiceOf, type Voice } from './voices';

/** A car near the player. */
export interface CarAround {
  /** The same thing every time, so that the car keeps its sound. */
  key: object;
  type: ArchetypeId;
  /** Metres from the player, along the road and to the right. */
  ahead: number;
  right: number;
  /** Metres a second along the road, negative for a car that comes towards the player. */
  v: number;
  accel: number;
  /** Which car it is if another player drives it. */
  carId?: string;
}

/** How a car is heard: how loud its tyres and its engine are, from 0 to about 1, and the rest of what its sound needs. */
interface Heard extends CarAround {
  distance: number;
  tyres: number;
  engine: number;
  /** Engine speed from 0 at rest to 1 at the red line. */
  revs: number;
  /** 1 for a car that stays as far away as it is, more for one that comes closer. */
  pitch: number;
  voice: Voice;
  loud: number;
}

/** So many cars are heard at once at most, the loudest ones. */
const VOICES_AT_ONCE = 6;
/** Nobody is heard from further away than this. */
export const HEARD_WITHIN = 140;
const TOO_QUIET = 0.006;
const SOUND_SPEED = 343;
/** The pitch falls more than it really would as a car goes by, or one would hardly notice. */
const DOPPLER = 1.5;
const TYRES = 0.62, ENGINE = 0.5;
/** What is heard of it all in the driver's seat, with the windows closed. */
const INSIDE = 0.5, INSIDE_CUTOFF = 1500;
/** Traffic can be heard to rev high from the first of these speeds on, and is at the red line at the second, in km/h. */
const FAST_KMH = 112, FLAT_OUT_KMH = 150;
/** How much of its top speed another player's car reaches in each gear. */
const GEARS = [0.18, 0.31, 0.46, 0.63, 0.81, 1.01];

const QUICK: readonly ArchetypeId[] = ['coupe', 'drift_coupe', 'police', 'gt_v8', 'sport_suv'];
const ENGINES: Partial<Record<ArchetypeId, string>> = {
  coupe: 'g20_sport', drift_coupe: 'drift_s15', police: 'patrol_v8', gt_v8: 'gt_v8', sport_suv: 'sport_suv', suv: 'awd_wagon', pickup: 'awd_wagon', ev_hyper: 'volt_plaid', semi: 'colossus_truck'
};

/** @param own the player's speed in metres a second */
function listen(car: CarAround, own: number): Heard {
  const { type, ahead, right, v, accel, carId } = car;
  const closing = v - own, distance = Math.hypot(ahead, right, 1.3), kmh = Math.abs(v) * 3.6;
  const heavy = type === 'semi' || isBus(type);
  const voice = carId ? voiceOf(carId) : VOICES[heavy ? 'colossus_truck' : ENGINES[type] ?? 'starter_hatch'];
  // Whoever drives faster than the rest hears less of it, and the wind round their own car as well
  const masked = (closing < 0 && v > 0 ? 0.4 : 1) * (1 - 0.45 * clamp(own / 40, 0, 1));
  const rush = 0.1 + 0.9 * clamp((Math.abs(closing) - 1) / 11, 0, 1);
  const tyres = Math.min(1.3, (kmh / 110) ** 1.5) * rush * masked * (heavy ? 1.35 : 1) / (1 + (distance / 7) ** 2);

  let engine: number, revs: number;
  if (carId) {
    const share = kmh / 260, gear = GEARS.find((top) => share < top) ?? GEARS[GEARS.length - 1];
    revs = clamp(share / gear, 0.06, 1);
    engine = 0.25 + 0.75 * revs * clamp(kmh / 90, 0.3, 1);
  } else if (heavy) {
    revs = clamp(0.35 + kmh / 190 + accel * 0.1, 0.3, 0.95);
    engine = 0.55 * clamp(kmh / 45, 0, 1);
  } else {
    const fast = clamp((kmh - FAST_KMH) / (FLAT_OUT_KMH - FAST_KMH), 0, 1);
    revs = clamp(0.62 + 0.36 * fast + clamp(accel, -1, 1) * 0.04, 0.3, 1);
    engine = smoothstep(FAST_KMH, FLAT_OUT_KMH, kmh) * (QUICK.includes(type) ? 1.15 : 0.85);
  }
  engine *= (1 - 0.35 * clamp(own / 45, 0, 1)) / (1 + (distance / 15) ** 1.7);
  const away = (ahead * closing) / distance;
  return { ...car, distance, tyres, engine, revs, voice, pitch: clamp(SOUND_SPEED / (SOUND_SPEED + away * DOPPLER), 0.72, 1.45), loud: tyres + engine };
}

/** One car that is heard: the noise of its tyres and the air, and its engine. */
class CarVoice {
  car: object | null = null;
  /** When it may be given to another car. */
  freeAt = 0;
  private readonly level: GainNode;
  private readonly pan: StereoPannerNode | null;
  private readonly tyres: GainNode;
  private readonly band: BiquadFilterNode;
  private readonly engine: GainNode;
  private readonly bright: BiquadFilterNode;
  private loop: { source: AudioBufferSourceNode | OscillatorNode; rpm: number } | null = null;

  constructor(private readonly ctx: BaseAudioContext, private readonly recordings: Recordings, noise: AudioBuffer, out: AudioNode) {
    const gain = (to: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = 0;
      node.connect(to);
      return node;
    };
    const filter = (type: BiquadFilterType, q: number, to: AudioNode) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.Q.value = q;
      node.connect(to);
      return node;
    };
    // Older Safaris have none, and hear everybody in the middle
    this.pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    this.pan?.connect(out);
    this.level = gain(this.pan ?? out);
    this.tyres = gain(this.level);
    this.band = filter('bandpass', 0.55, this.tyres);
    this.engine = gain(this.level);
    this.bright = filter('lowpass', 0.5, this.engine);
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(this.band);
    source.start(0, Math.random() * noise.duration);
  }

  take(heard: Heard) {
    this.car = heard.key;
    this.level.gain.setTargetAtTime(1, this.ctx.currentTime, 0.04);
    const { bank, idle, red } = heard.voice;
    if (bank) {
      this.recordings.near(bank, idle + (red - idle) * 0.85).then(({ buffer, rpm, loop }) => {
        if (this.car !== heard.key || this.loop) return;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        [source.loopStart, source.loopEnd] = loop;
        this.run(source, rpm, loop[0] + Math.random() * (loop[1] - loop[0]));
      }).catch(() => {
        // Only its tyres are heard
      });
    } else {
      // An electric motor sings
      const source = this.ctx.createOscillator();
      source.type = 'triangle';
      this.run(source, 0, 0);
    }
  }

  private run(source: AudioBufferSourceNode | OscillatorNode, rpm: number, from: number) {
    source.connect(this.bright);
    if (source instanceof AudioBufferSourceNode) source.start(0, from);
    else source.start();
    this.loop = { source, rpm };
  }

  /** @param side where it is, from -1 on the left to 1 on the right */
  follow({ distance, tyres, engine, revs, pitch, voice }: Heard, side: number, first: boolean) {
    const now = this.ctx.currentTime, glide = (param: AudioParam, value: number, time = 0.05) => {
      if (first) param.setValueAtTime(value, now);
      else param.setTargetAtTime(value, now, time);
    };
    if (this.pan) glide(this.pan.pan, side);
    glide(this.tyres.gain, tyres * TYRES);
    glide(this.band.frequency, (voice.diesel ? 560 : 880) * pitch ** 2);
    glide(this.engine.gain, engine * ENGINE * (this.loop?.rpm === 0 ? 0.1 : voice.level));
    // The air takes the high notes away on the way here
    glide(this.bright.frequency, clamp((700 + 6200 * revs * voice.bright) / (1 + distance / 45), 300, 9000));
    if (!this.loop) return;
    const { source, rpm } = this.loop, turns = (voice.idle + (voice.red - voice.idle) * revs) * pitch;
    if (source instanceof AudioBufferSourceNode) glide(source.playbackRate, turns / rpm);
    else glide(source.frequency, (turns / 60) * 7);
  }

  leave() {
    const now = this.ctx.currentTime;
    this.car = null;
    this.freeAt = now + 0.45;
    this.level.gain.setTargetAtTime(0, now, 0.08);
    this.loop?.source.stop(this.freeAt);
    this.loop = null;
  }
}

/**
 * The other cars, as one hears them from the road: they go by with the noise of their tyres, louder the faster they pass, and whoever
 * drives flat out can be heard to. Each comes from its side, and its pitch falls as it goes by.
 */
export class TrafficSound {
  private readonly voices: CarVoice[] = [];
  private readonly heard: Heard[] = [];
  private readonly level: GainNode;
  private readonly walls: BiquadFilterNode;

  constructor(private readonly ctx: BaseAudioContext, private readonly recordings: Recordings, private readonly noise: AudioBuffer, outputs: readonly AudioNode[]) {
    this.level = ctx.createGain();
    for (const output of outputs) this.level.connect(output);
    this.walls = ctx.createBiquadFilter();
    this.walls.type = 'lowpass';
    this.walls.frequency.value = 16000;
    this.walls.connect(this.level);
  }

  /**
   * @param own the player's speed in metres a second
   * @param turned how far the player looks to the right, in radians
   */
  update(around: Iterable<CarAround>, own: number, turned: number, inside: boolean) {
    const { ctx, voices, heard } = this, now = ctx.currentTime;
    this.level.gain.setTargetAtTime(inside ? INSIDE : 1, now, 0.08);
    this.walls.frequency.setTargetAtTime(inside ? INSIDE_CUTOFF : 16000, now, 0.08);
    heard.length = 0;
    for (const car of around) {
      if (Math.abs(car.ahead) > HEARD_WITHIN) continue;
      const one = listen(car, own);
      if (voices.some((voice) => voice.car === car.key)) one.loud *= 1.3;
      if (one.loud > TOO_QUIET) heard.push(one);
    }
    heard.sort((a, b) => b.loud - a.loud);
    heard.length = Math.min(heard.length, VOICES_AT_ONCE);
    for (const voice of voices) if (voice.car && !heard.some(({ key }) => key === voice.car)) voice.leave();
    const cos = Math.cos(turned), sin = Math.sin(turned);
    for (const one of heard) {
      let voice = voices.find(({ car }) => car === one.key);
      const first = !voice;
      if (!voice) {
        voice = voices.find(({ car, freeAt }) => !car && now >= freeAt);
        if (!voice) {
          // The ones that are fading out are still needed for that
          if (voices.length >= VOICES_AT_ONCE + 3) continue;
          voice = new CarVoice(ctx, this.recordings, this.noise, this.walls);
          voices.push(voice);
        }
        voice.take(one);
      }
      voice.follow(one, clamp((one.right * cos - one.ahead * sin) / (one.distance * 0.8 + 1.5), -1, 1) * 0.85, first);
    }
  }
}

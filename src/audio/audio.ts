import { clamp } from '../core/math';
import type { EngineTone } from '../data/cars';
import { EngineVoice } from './EngineVoice';
import { Recordings, type ShotKind } from './recordings';
import { TrafficSound, type CarAround } from './TrafficSound';
import { voiceOf, type Voice } from './voices';
import type { HighwayPlayer } from '../sim/player';
import type { SoundGroup, SoundLevels } from '../save/saveData';

interface Tone {
  baseScale: number;
  harmRatio: number;
  subWeight: number;
  filterBoost: number;
  isElectric?: boolean;
}

const ENGINE_TONES: Record<EngineTone, Tone> = {
  i4: { baseScale: 0.95, harmRatio: 2.0, subWeight: 0.45, filterBoost: 0.96 },
  i6: { baseScale: 1.12, harmRatio: 1.5, subWeight: 0.50, filterBoost: 1.02 },
  t5: { baseScale: 1.06, harmRatio: 1.67, subWeight: 0.52, filterBoost: 1.00 },
  i6_high: { baseScale: 1.24, harmRatio: 2.0, subWeight: 0.42, filterBoost: 1.08 },
  v8: { baseScale: 0.88, harmRatio: 1.98, subWeight: 0.65, filterBoost: 1.04 },
  v10: { baseScale: 1.38, harmRatio: 2.02, subWeight: 0.48, filterBoost: 1.12 },
  v12: { baseScale: 1.48, harmRatio: 1.5, subWeight: 0.44, filterBoost: 1.18 },
  diesel_v8: { baseScale: 0.62, harmRatio: 2.0, subWeight: 0.85, filterBoost: 0.82 },
  ev_dual: { baseScale: 1.65, harmRatio: 2.5, subWeight: 0.14, filterBoost: 1.45, isElectric: true }
};

const HORNS: Record<string, { low: number; high: number; cutoff: number; gain: number }> = {
  standard: { low: 405, high: 505, cutoff: 1650, gain: 0.13 },
  police: { low: 370, high: 466, cutoff: 1650, gain: 0.13 },
  airhorn: { low: 185, high: 233, cutoff: 1150, gain: 0.17 },
  deep: { low: 311, high: 392, cutoff: 1350, gain: 0.15 },
  sport: { low: 440, high: 554, cutoff: 2300, gain: 0.12 },
  compact: { low: 494, high: 508, cutoff: 1900, gain: 0.11 }
};

const MASTER_VOLUME = 0.42;
/** How much of the engine is heard in the driver's seat. The bass that the cabin adds makes up for some of it. */
const CABIN_LEVEL = 0.35;
const FADE_OUT_MS = 140;
/** The parts of the sound that can be turned up and down by themselves. */
const PARTS = ['engine', 'traffic', 'road', 'effects'] as const;
type Part = (typeof PARTS)[number];
/** Ears take half the power for only a little quieter, so that the lower half of a slider does as much as the upper one. */
const loudness = (level: number) => Math.min(level, level * level);
const UPDATE_SECONDS = 1 / 30;
const QUIET = 0.001;

function fillBrownNoise(data: Float32Array) {
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = (last + 0.028 * (Math.random() * 2 - 1)) / 1.028;
    data[i] = clamp(last * 3.1, -0.95, 0.95);
  }
}

/** Paul Kellet's pink noise filter. */
function fillPinkNoise(data: Float32Array) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = clamp(pink * 0.11, -0.95, 0.95);
  }
}

/** Blends the end of a sound into its start, so it loops without a click. */
function makeSeamless(data: Float32Array, sampleRate: number) {
  const fade = Math.min(Math.floor(sampleRate * 0.15), Math.floor(data.length * 0.12));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    data[i] = data[i] * t + data[data.length - fade + i] * (1 - t);
  }
}

/** A looping noise whose level and filter follow the drive. */
interface Bed {
  gain: AudioParam;
  frequency: AudioParam;
}

/** [seconds, level, isStep] */
type VolumePoint = [number, number, boolean?];

interface ToneOptions {
  part?: Part;
  type?: OscillatorType;
  at?: number;
  frequency: number;
  slideTo?: [number, number];
  steps?: [number, number][];
  volume: number | VolumePoint[];
  length: number;
}

interface BurstOptions {
  part?: Part;
  at?: number;
  filter?: BiquadFilterType;
  frequency: number;
  slideTo?: [number, number];
  q?: number;
  volume: number | VolumePoint[];
  length: number;
  /** For sounds that are longer than the recorded noise. */
  loop?: boolean;
}

export interface AudioScene {
  throttle: number;
  raining: boolean;
  inTunnel: boolean;
  inCity: boolean;
  /** Heard from the driver's seat. */
  inside: boolean;
  /** How far the player looks to the right, in radians. */
  turned: number;
  /** The cars near the player. */
  around(): Iterable<CarAround>;
}

/**
 * All game sound: engines, tyres and rain from recordings, the rest generated on the fly. A
 * synthesiser stands in for the recordings until they have loaded. Nothing is created until `start()`, which must come from a tap or key press.
 */
export class GameAudio {
  _hornHigh: OscillatorNode;
  _hornLow: OscillatorNode;
  _hornFilter: BiquadFilterNode;
  _hornGain: GainNode;
  _rumbleGain: GainNode;
  _scrub: Bed;
  _rain: Bed;
  _city: Bed;
  _wind: Bed;
  _road: Bed;
  _turboAir: Bed;
  _turboWhistle: OscillatorNode;
  _turboGain: GainNode;
  _engineSub: OscillatorNode;
  _engineSubGain: GainNode;
  _engineHarmonic: OscillatorNode;
  _engineMain: OscillatorNode;
  _engineFilter: BiquadFilterNode;
  _engineGain: GainNode;
  /** Everything that comes from the engine goes through these two. */
  _engineOut: GainNode;
  _engineEcho: GainNode;
  /** 1 from outside, less from the driver's seat. */
  _engineLevel: number;
  _effectNoise: AudioBuffer;
  /** Short sounds of each part. They go when the sound stops. */
  _effects: Record<Part, GainNode> | null;
  /** As loud as the player wants each part, and the same for its echo in a tunnel. */
  _parts: Record<Part, GainNode>;
  _echoes: Record<Part, GainNode>;
  _master: GainNode;
  /** Sends sound through a tunnel's echo. */
  _echo: GainNode;
  _recordings: Recordings;
  _traffic: TrafficSound;
  _voice: EngineVoice | null;
  _voiceSpec: Voice;
  /** Which car's sound was asked for last; earlier ones that arrive late are dropped. */
  _wanted: string;
  _shots: Partial<Record<ShotKind, AudioBuffer[]>>;
  _squeal: AudioParam | null;
  _rainfall: AudioParam | null;
  /** What the engine did when it was last heard. */
  _engine: HighwayPlayer['ignition'];
  _suspendTimer: number;
  _sinceUpdate: number;
  _elapsed: number;
  _lastPlayed: Map<string, number>;
  _hornOn: boolean;
  _running: boolean;
  engineTone: EngineTone;
  muted: boolean;
  levels: SoundLevels;
  ctx: AudioContext;

  constructor(levels: SoundLevels, muted = false) {
    this.muted = muted;
    this.levels = levels;
    this.engineTone = 'i4';
    this._engineLevel = 1;
    this._voice = null;
    this._voiceSpec = voiceOf('');
    this._wanted = '';
    this._shots = {};
    this._squeal = null;
    this._rainfall = null;
    this._engine = 'OFF';
    this._running = false;
    this._hornOn = false;
    this._lastPlayed = new Map();
    this._sinceUpdate = 0;
    this._elapsed = 0;
    this._suspendTimer = 0;
  }

  /** Starts sound, or brings it back after `stop()`. */
  start() {
    this._running = true;
    clearTimeout(this._suspendTimer);
    if (!this.ctx && !this._build()) return;
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    this._effects ??= this._each((part) => this._gain(1, this._parts[part]));
    this._applyVolume(0.04);
  }

  /** Fades out, then puts the audio hardware to sleep. */
  stop() {
    this._running = false;
    if (!this.ctx) return;
    this.setHorn(false);
    this._applyVolume(0.02);
    clearTimeout(this._suspendTimer);
    this._suspendTimer = window.setTimeout(() => {
      // Drop effects that were still sounding, or their tails would play on resuming
      for (const part of PARTS) this._effects?.[part].disconnect();
      this._effects = null;
      this.ctx.suspend().catch(() => {});
    }, FADE_OUT_MS);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.setHorn(false);
    if (this.ctx) this._applyVolume(0.03);
  }

  setLevels(levels: SoundLevels) {
    this.levels = levels;
    if (!this.ctx) return;
    this._applyVolume(0.03);
    for (const part of PARTS) for (const { gain } of [this._parts[part], this._echoes[part]]) gain.setTargetAtTime(loudness(levels[part]), this.ctx.currentTime, 0.03);
  }

  _applyVolume(timeConstant: number) {
    const volume = this.muted || !this._running ? 0 : MASTER_VOLUME * loudness(this.levels.all);
    this._master.gain.setTargetAtTime(volume, this.ctx.currentTime, timeConstant);
  }

  /** Lets something be heard of what is being turned up or down, where the road is too quiet to judge it. */
  playSample(group: SoundGroup, horn = 'standard') {
    const runs = this._engine === 'ON';
    if (group === 'traffic') this.playAngryHorn(false);
    else if (group === 'effects' || (group === 'all' && !runs)) {
      if (!this._mayPlay('sample', 0.45)) return;
      const { low, high, gain } = HORNS[horn] ?? HORNS.standard;
      for (const frequency of [low, high]) this._tone({ type: 'sawtooth', frequency, volume: [[0, QUIET], [0.015, gain * 0.35], [0.2, gain * 0.35]], length: 0.24 });
    } else if (group === 'engine' && !runs) {
      if (this._mayPlay('sample', 0.9) && !ENGINE_TONES[this.engineTone].isElectric) this._shot(this._voiceSpec.diesel ? 'startDiesel' : 'start', 0.42);
    } else if (group === 'road' && this._road.gain.value < 0.03) {
      if (this._mayPlay('sample', 0.5)) this._burst({ part: 'road', filter: 'lowpass', frequency: 420, q: 0.5, volume: [[0, QUIET], [0.12, 0.12], [0.45, 0.12]], length: 0.7 });
    }
  }

  // --- Building the running mix -------------------------------------------------------------

  _gain(value: number, output: AudioNode) {
    const node = this.ctx.createGain();
    node.gain.value = value;
    node.connect(output);
    return node;
  }

  _each(make: (part: Part) => GainNode) {
    return Object.fromEntries(PARTS.map((part) => [part, make(part)])) as Record<Part, GainNode>;
  }

  _filter(type: BiquadFilterType, frequency: number, q: number, output: AudioNode) {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(output);
    return node;
  }

  _oscillator(type: OscillatorType, frequency: number, output: AudioNode) {
    const node = this.ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(output);
    node.start();
    return node;
  }

  _noise(seconds: number, fill: (data: Float32Array) => void) {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(1, Math.floor(sampleRate * seconds), sampleRate);
    const data = buffer.getChannelData(0);
    fill(data);
    makeSeamless(data, sampleRate);
    return buffer;
  }

  /** A looping, filtered noise that starts silent. */
  _bed(buffer: AudioBuffer, offset: number, type: BiquadFilterType, frequency: number, q: number, output: AudioNode = this._parts.road): Bed {
    const gain = this._gain(0, output);
    const filter = this._filter(type, frequency, q, gain);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(filter);
    source.start(0, offset);
    return { gain: gain.gain, frequency: filter.frequency };
  }

  _build() {
    const AudioContextClass = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return false;
    this.ctx = new AudioContextClass();

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.14;
    compressor.connect(this.ctx.destination);
    this._master = this._gain(0, compressor);
    const hall = this.ctx.createConvolver();
    hall.buffer = this._tunnel();
    hall.connect(this._master);
    this._echo = this._gain(0, hall);
    this._parts = this._each((part) => this._gain(loudness(this.levels[part]), this._master));
    this._echoes = this._each((part) => this._gain(loudness(this.levels[part]), this._echo));
    this._recordings = new Recordings(this.ctx);

    // Separate recordings, because layering one with itself makes a hollow, phasing sound
    const roadNoise = this._noise(4, fillBrownNoise);
    const windNoise = this._noise(4, fillPinkNoise);
    const rainNoise = this._noise(4, fillPinkNoise);
    this._effectNoise = this._noise(1.5, fillPinkNoise);

    this._engineOut = this._gain(1, this._parts.engine);
    this._engineEcho = this._gain(1, this._echoes.engine);
    this._engineGain = this._gain(0.08, this._engineOut);
    const warmth = this._filter('lowpass', 1400, 0.55, this._engineGain);
    this._engineFilter = this._filter('lowpass', 320, 0.95, warmth);
    this._engineMain = this._oscillator('sawtooth', 48, this._gain(0.24, this._engineFilter));
    this._engineHarmonic = this._oscillator('triangle', 96, this._gain(0.28, this._engineFilter));
    this._engineSubGain = this._gain(0.30, this._engineFilter);
    this._engineSub = this._oscillator('sine', 24, this._engineSubGain);

    this._turboGain = this._gain(0, this._engineOut);
    this._turboWhistle = this._oscillator('sine', 1750, this._turboGain);
    this._turboAir = this._bed(windNoise, 1.37, 'bandpass', 2200, 3.2, this._engineOut);

    this._road = this._bed(roadNoise, 0, 'lowpass', 150, 0.6);
    this._wind = this._bed(windNoise, 0, 'lowpass', 280, 0.5);
    this._city = this._bed(roadNoise, 0.55, 'bandpass', 310, 0.8);
    this._rain = this._bed(rainNoise, 0, 'bandpass', 1350, 0.5);
    this._scrub = this._bed(windNoise, 0.73, 'bandpass', 880, 1.8);
    this._rumbleGain = this._gain(0, this._parts.road);
    this._oscillator('triangle', 54, this._rumbleGain);

    this._hornGain = this._gain(0, this._parts.effects);
    this._hornFilter = this._filter('lowpass', 1650, 0.8, this._hornGain);
    this._hornLow = this._oscillator('sawtooth', 405, this._gain(0.5, this._hornFilter));
    this._hornHigh = this._oscillator('sawtooth', 505, this._gain(0.5, this._hornFilter));

    this._traffic = new TrafficSound(this.ctx, this._recordings, windNoise, [this._parts.traffic, this._echoes.traffic]);

    this.setCar(this._wanted, this.engineTone);
    this._loadExtras().catch(() => {});
    return true;
  }

  /** The echo of a concrete tube: many reflections that die away, the high ones first. */
  _tunnel() {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(2, Math.floor(sampleRate * 1.5), sampleRate);
    for (const channel of [0, 1]) {
      const data = buffer.getChannelData(channel);
      let soft = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / sampleRate;
        const k = 0.5 * Math.exp(-t * 3.2) + 0.03;
        soft += (Math.random() * 2 - 1 - soft) * k;
        data[i] = t < 0.012 ? 0 : soft * Math.exp(-t * 4.2) * 0.9;
      }
    }
    return buffer;
  }

  async _loadExtras() {
    const { _recordings: recordings, ctx } = this;
    const bed = async (kind: 'squeal' | 'rain') => {
      const { buffer, loop } = await recordings.bed(kind);
      const gain = this._gain(0, this._parts.road);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      [source.loopStart, source.loopEnd] = loop;
      source.connect(gain);
      source.start(0, loop[0]);
      return gain.gain;
    };
    [this._squeal, this._rainfall] = await Promise.all([bed('squeal'), bed('rain')]);
    for (const kind of ['blowoff', 'backfire', 'overrun'] as const) this._shots[kind] = await recordings.shots(kind);
  }

  /** Plays one of the takes of a recorded effect, all of which come from the engine. Tells whether there was one. */
  _shot(kind: ShotKind, volume: number, rate = 1, at = 0) {
    const takes = this._shots[kind];
    if (!takes?.length || !this._effects) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = takes[Math.floor(Math.random() * takes.length)];
    source.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    source.connect(this._gain(volume, this._effects.engine));
    if (this._echo.gain.value > 0.01) source.connect(this._gain(volume, this._echoes.engine));
    source.start(this.ctx.currentTime + at);
    return true;
  }

  // --- The running mix ----------------------------------------------------------------------

  /** Gives the engine the sound of another car. */
  setCar(carId: string, tone: EngineTone) {
    this.engineTone = tone;
    const changed = this._wanted !== carId;
    this._wanted = carId;
    this._voiceSpec = voiceOf(carId);
    if (!this.ctx) return;
    this._setSynth(tone);
    if (this._voice && !changed) return;
    this._voice?.stop();
    this._voice = null;
    this._loadVoice(carId, this._voiceSpec).catch(() => {
      // The synthesiser plays on
    });
  }

  async _loadVoice(carId: string, spec: Voice) {
    if (!spec.bank) return;
    const start = spec.diesel ? 'startDiesel' : 'start';
    const [loops, takes] = await Promise.all([this._recordings.engine(spec.bank), this._recordings.shots(start)]);
    if (this._wanted !== carId || this._voice) return;
    this._shots[start] = takes;
    this._voice = new EngineVoice(this.ctx, loops, spec, [this._engineOut, this._engineEcho]);
    if (this._engine === 'ON') this._voice.fade(1, 0.5);
  }

  /** The starter turns, the engine catches, or it dies. */
  _hearEngine(engine: HighwayPlayer['ignition']) {
    this._engine = engine;
    if (engine === 'STARTING') {
      const { diesel } = this._voiceSpec;
      if (ENGINE_TONES[this.engineTone].isElectric) this.playCityChime(true);
      else this._shot(diesel ? 'startDiesel' : 'start', (diesel ? 0.5 : 0.42) * this._engineLevel);
    } else this._voice?.fade(engine === 'ON' ? 1 : 0, engine === 'ON' ? 0.35 : 0.5);
  }

  _setSynth(tone: EngineTone) {
    const { isElectric, subWeight } = ENGINE_TONES[tone];
    this._engineMain.type = isElectric ? 'sine' : 'sawtooth';
    this._engineHarmonic.type = isElectric ? 'sine' : 'triangle';
    this._engineSubGain.gain.setTargetAtTime(subWeight * 0.62, this.ctx.currentTime, 0.05);
  }

  /**
   * Follows the car. Call every frame.
   * @param {object} car speed, rpm, turboBoost, turboLevel, exhaustLevel, onShoulder, lateralSlip,
   *   hitRevLimiter and slipstream
   * @param {object} scene throttle, raining, inTunnel, inCity, inside, turned and the cars around
   */
  update(dt: number, car: HighwayPlayer, scene: AudioScene) {
    this._sinceUpdate += dt;
    if (!this.ctx || !this._running || this._sinceUpdate < UPDATE_SECONDS) return;
    this._elapsed = this._sinceUpdate;
    this._sinceUpdate = 0;

    this._engineLevel = scene.inside ? CABIN_LEVEL : 1;
    if (car.ignition !== this._engine) this._hearEngine(car.ignition);
    const now = this.ctx.currentTime;
    const glide = (param: AudioParam, value: number, time: number) => param.setTargetAtTime(value, now, time);
    const tone = ENGINE_TONES[this.engineTone];
    const { throttle, raining, inTunnel, inCity, inside } = scene;
    glide(this._engineOut.gain, this._engineLevel, 0.08);
    glide(this._engineEcho.gain, this._engineLevel, 0.08);
    const since = this._elapsed;
    this._elapsed = 0;
    const speed = Math.abs(car.speed);
    const speedFrac = Math.min(1, speed / 108);
    const rpm = clamp(car.rpm, 750, 7600) / 7000;

    let pitch: number;
    let volume: number;
    let cutoff: number;
    if (tone.isElectric) {
      pitch = 128 + speedFrac * 620 + rpm * 140;
      cutoff = Math.min(2200, 620 + speedFrac * 1150 + throttle * 320);
      volume = 0.016 + throttle * 0.07 + speedFrac * 0.08;
    } else {
      pitch = (25 + rpm * 102) * tone.baseScale;
      cutoff = Math.min(1220, (220 + rpm * 680 + throttle * 220) * tone.filterBoost + car.exhaustLevel * 45);
      volume = 0.045 + throttle * 0.052 + speedFrac * 0.022 + car.exhaustLevel * 0.004;
      if (car.hitRevLimiter) volume *= Math.sin(now * 88) > 0 ? 1.12 : 0.35;
    }
    if (inTunnel) volume *= 1.22;
    if (car.ignition !== 'ON') volume = 0;
    if (this._voice) {
      const cut = car.shiftCutTimer > 0 || car.crashed;
      const revs = (car.rpm - 820) / 6180;
      const load = cut ? 0 : throttle;
      this._voice.update(since, { revs, load, inside, limiter: car.hitRevLimiter, exhaust: car.exhaustLevel });
      // Unburnt fuel pops in the exhaust when the throttle shuts
      const { crackle = 0 } = this._voiceSpec;
      if (throttle < 0.08 && !cut && revs > 0.45 && Math.random() < crackle * since * 9 * revs) {
        this._shot('overrun', (0.05 + 0.1 * Math.random()) * this._engineLevel, 0.9);
      }
      volume = 0;
    }
    if (!this.muted) this._traffic.update(scene.around(), car.speed, scene.turned, inside);
    glide(this._echo.gain, inTunnel ? (inside ? 0.3 : 0.6) : 0, 0.15);

    glide(this._engineMain.frequency, pitch, 0.04);
    glide(this._engineHarmonic.frequency, pitch * tone.harmRatio, 0.04);
    glide(this._engineSub.frequency, pitch * 0.5, 0.04);
    glide(this._engineFilter.Q, inTunnel ? 1.85 : 0.95, 0.06);
    glide(this._engineFilter.frequency, inTunnel ? Math.min(1800, cutoff * 1.16) : cutoff, 0.05);
    glide(this._engineGain.gain, volume, 0.03);

    const boost = car.turboBoost;
    const turbo = car.turboLevel === 0 ? 0 : clamp(car.turboLevel, 0.35, 1.15);
    glide(this._turboWhistle.frequency, 1700 + boost * 2400, 0.05);
    glide(this._turboGain.gain, boost > 0.08 ? boost * 0.015 * turbo : 0, 0.05);
    glide(this._turboAir.frequency, 2000 + boost * 1500, 0.05);
    glide(this._turboAir.gain, boost > 0.10 ? boost * 0.011 * turbo : 0, 0.05);

    glide(this._road.frequency, 130 + speedFrac * 180 + (inTunnel ? 85 : 0), 0.06);
    glide(this._road.gain, speedFrac * (raining ? 0.088 : 0.068) * (inTunnel ? 1.28 : 1), 0.06);
    glide(this._wind.frequency, (260 + speedFrac * 340) * (1 - car.slipstream * 0.22), 0.06);
    glide(this._wind.gain, Math.pow(speedFrac, 1.8) * 0.055 * (1 - car.slipstream * 0.38), 0.06);
    glide(this._city.frequency, inTunnel ? 195 : 330, 0.08);
    glide(this._city.gain, inTunnel ? 0.014 + speedFrac * 0.014 : inCity ? 0.011 + speedFrac * 0.008 : 0, 0.08);
    const shower = raining && !inTunnel;
    if (this._rainfall) glide(this._rainfall, shower ? (inside ? 0.16 : 0.22) + speedFrac * 0.1 : 0, 0.2);
    glide(this._rain.gain, shower ? (this._rainfall ? 0.012 : 0.045) + speedFrac * 0.025 : 0, 0.12);
    glide(this._rumbleGain.gain, car.onShoulder && speed > 6 ? 0.052 : 0, 0.04);

    const slip = clamp(car.lateralSlip, 0, 1.25);
    glide(this._scrub.frequency, 760 + slip * 420, 0.04);
    const scrub = slip > 0.55 && speed > 10 ? Math.min(1, (slip - 0.55) * 1.4) : 0;
    if (this._squeal) glide(this._squeal, raining ? 0 : scrub * 0.42, 0.05);
    glide(this._scrub.gain, scrub * (this._squeal && !raining ? 0.025 : 0.065), 0.04);
  }

  setHorn(on: boolean, type = 'standard') {
    if (!this.ctx) return;
    const sounding = on && this._running && !this.muted;
    if (sounding === this._hornOn) return;
    this._hornOn = sounding;
    const now = this.ctx.currentTime;
    const horn = HORNS[type] ?? HORNS.standard;
    if (sounding) {
      this._hornLow.frequency.setTargetAtTime(horn.low, now, 0.01);
      this._hornHigh.frequency.setTargetAtTime(horn.high, now, 0.01);
      this._hornFilter.frequency.setTargetAtTime(horn.cutoff, now, 0.02);
    }
    this._hornGain.gain.setTargetAtTime(sounding ? horn.gain : 0, now, sounding ? 0.015 : 0.02);
  }

  // --- Short effects ------------------------------------------------------------------------

  /**
   * Whether an effect may start now. The same effect is not started again within `gap` seconds,
   * so quick repeats neither pile up nor cut each other off.
   */
  _mayPlay(name: string, gap: number) {
    if (!this.ctx || !this._running || this.muted || !this._effects) return false;
    const now = this.ctx.currentTime;
    if (now - (this._lastPlayed.get(name) ?? -Infinity) < gap) return false;
    this._lastPlayed.set(name, now);
    return true;
  }

  /** Volume curve given as [seconds, level, isStep] points, ending in a smooth fade to silence. */
  _envelope(part: Part, start: number, points: VolumePoint[], end: number) {
    const gain = this._gain(QUIET, (this._effects ?? this._parts)[part]);
    gain.gain.setValueAtTime(points[0][1], start + points[0][0]);
    for (let i = 1; i < points.length; i++) {
      const [at, level, isStep] = points[i];
      if (isStep) gain.gain.setValueAtTime(level, start + at);
      else gain.gain.linearRampToValueAtTime(level, start + at);
    }
    gain.gain.exponentialRampToValueAtTime(QUIET, start + end);
    return gain;
  }

  /** A beep or thump. `slideTo` bends the pitch to [frequency, seconds]; `steps` jumps it. */
  _tone({ part = 'effects', type = 'triangle', at = 0, frequency, slideTo, steps = [], volume, length }: ToneOptions) {
    const start = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo[0], start + slideTo[1]);
    for (const [hz, when] of steps) osc.frequency.setValueAtTime(hz, start + when);
    osc.connect(this._envelope(part, start, Array.isArray(volume) ? volume : [[0, volume]], length));
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  /** A burst of filtered noise. */
  _burst({ part = 'effects', at = 0, filter = 'bandpass', frequency, slideTo, q = 1, volume, length, loop = false }: BurstOptions) {
    const start = this.ctx.currentTime + at;
    const source = this.ctx.createBufferSource();
    source.buffer = this._effectNoise;
    source.loop = loop;
    const node = this._filter(filter, frequency, q, this._envelope(part, start, Array.isArray(volume) ? volume : [[0, volume]], length));
    if (slideTo) {
      node.frequency.setValueAtTime(frequency, start);
      node.frequency.exponentialRampToValueAtTime(slideTo[0], start + slideTo[1]);
    }
    source.connect(node);
    source.start(start, Math.random() * 0.45);
    source.stop(start + length + 0.02);
  }

  playTurboRelease(boost: number) {
    if (!this._mayPlay('turbo', 0.2)) return;
    const b = clamp(boost, 0.3, 1);
    const length = 0.24 + b * 0.07;
    if (this._shot('blowoff', (0.1 + b * 0.24) * this._engineLevel, 1.05)) return;
    const peak = b * 0.095 * this._engineLevel;
    this._burst({
      part: 'engine', frequency: 2700 + b * 500, slideTo: [850, length], q: 2.4, length,
      volume: [[0, QUIET], [0.015, peak], [0.055, peak * 0.45], [0.09, peak * 0.72], [0.13, peak * 0.25]]
    });
  }

  playGearGrind() {
    if (!this._mayPlay('grind', 0.14)) return;
    this._tone({ part: 'engine', frequency: 165, steps: [[125, 0.035], [155, 0.07], [110, 0.10]], volume: 0.055, length: 0.14 });
    this._burst({ part: 'engine', frequency: 520, q: 1.6, volume: 0.065, length: 0.12 });
  }

  playShift(mode: string, dir: number) {
    if (!this._mayPlay('shift', 0.08)) return;
    const down = dir < 0;
    if (mode === 'SEMI') {
      this._tone({
        part: 'engine', type: down ? 'triangle' : 'sawtooth', frequency: down ? 250 : 205,
        slideTo: [down ? 145 : 62, 0.055], volume: 0.068, length: 0.06
      });
      if (!down) this._burst({ part: 'engine', frequency: 340, q: 1.3, volume: 0.065, length: 0.06 });
      return;
    }
    const manual = mode === 'MANUAL';
    this._tone({
      part: 'engine', frequency: manual ? 185 : 140, slideTo: [down ? 145 : 62, 0.08], volume: manual ? 0.055 : 0.035, length: 0.085
    });
  }

  playShiftDenied() {
    if (!this._mayPlay('denied', 0.12)) return;
    this._tone({ frequency: 340, volume: 0.036, length: 0.045 });
    this._tone({ at: 0.065, frequency: 240, volume: 0.036, length: 0.045 });
  }

  /** `kind`: 'crash', 'contact' or 'barrier'. */
  playCollision(kind: 'crash' | 'contact' | 'barrier') {
    if (!this._mayPlay(kind, 0.18)) return;
    const crash = kind === 'crash';
    const barrier = kind === 'barrier';
    const volume = crash ? 0.42 : barrier ? 0.16 : 0.25;
    const length = crash ? 0.48 : 0.22;
    this._tone({ type: 'sine', frequency: crash ? 115 : 95, slideTo: [28, length], volume, length });
    this._burst({ frequency: barrier ? 1100 : 680, q: 1.2, volume: volume * 0.65, length: length * 0.85 });
  }

  /** The barrier of a toll gate snaps off, whirls away and clatters down after `airtime` seconds. */
  playBarrierBreak(airtime: number) {
    if (!this._mayPlay('crash', 0.18)) return;
    this._tone({ type: 'sine', frequency: 130, slideTo: [34, 0.2], volume: 0.34, length: 0.24 });
    this._burst({ frequency: 2300, slideTo: [900, 0.08], q: 0.8, volume: 0.34, length: 0.1 });
    this._burst({ at: 0.03, frequency: 1300, q: 1.6, volume: 0.2, length: 0.2 });
    if (!airtime) return;
    for (let at = 0.16, k = 0; at < airtime * 0.8; at += 0.17, k++) this._burst({ at, frequency: 620, slideTo: [330, 0.1], q: 1.4, volume: 0.035 / (1 + k * 0.25), length: 0.12 });
    for (const [later, volume] of [[0, 0.13], [0.42, 0.07], [0.6, 0.045]]) {
      this._tone({ at: airtime + later, type: 'triangle', frequency: 410, slideTo: [290, 0.07], volume: volume * 0.5, length: 0.09 });
      this._burst({ at: airtime + later, frequency: 1700, q: 1.3, volume, length: 0.1 });
    }
  }

  playBackfire(intensity: number) {
    if (!this._mayPlay('backfire', 0.1)) return;
    const strength = clamp(intensity, 0.3, 1);
    const pops = strength > 0.72 ? 2 : 1;
    if (this._shot('backfire', (0.16 + strength * 0.3) * this._engineLevel)) {
      if (pops > 1) this._shot('overrun', strength * 0.24 * this._engineLevel, 1, 0.09);
      return;
    }
    for (let i = 0; i < pops; i++) {
      const at = i * 0.055;
      const volume = strength * (i === 0 ? 1 : 0.65) * this._engineLevel;
      this._tone({ part: 'engine', at, frequency: 125 - i * 18, slideTo: [36, 0.085], volume: 0.11 * volume, length: 0.09 });
      this._burst({ part: 'engine', at, frequency: 520 + i * 110, q: 1.4, volume: 0.085 * volume, length: 0.075 });
    }
  }

  playPassWhoosh(intensity: number) {
    if (!this._mayPlay('whoosh', 0.2)) return;
    const strength = clamp(intensity, 0.2, 1);
    this._burst({
      part: 'traffic', frequency: 1050 + strength * 350, slideTo: [240, 0.26], q: 1.15,
      volume: [[0, QUIET], [0.065, 0.062 * strength]], length: 0.26
    });
  }

  /** A plane that flies low over the road: loudest after two and a half seconds. */
  playPlane(strength: number) {
    if (!this._mayPlay('plane', 8)) return;
    const k = clamp(strength, 0.02, 1);
    this._burst({ part: 'road', filter: 'lowpass', frequency: 1500, slideTo: [170, 6.5], q: 0.5, loop: true, length: 9, volume: [[0, QUIET], [1.4, 0.05 * k], [2.6, 0.34 * k], [3.6, 0.26 * k], [5.5, 0.08 * k]] });
    this._burst({ part: 'road', frequency: 3100, slideTo: [900, 4.2], q: 5, loop: true, length: 4.6, volume: [[0, QUIET], [1.6, 0.02 * k], [2.5, 0.07 * k], [3.1, 0.02 * k]] });
  }

  playHeadlights(on: boolean) {
    if (!this._mayPlay('headlights', 0.03)) return;
    this._tone({ frequency: on ? 1450 : 1120, slideTo: [380, 0.018], volume: 0.035, length: 0.02 });
  }

  playBlinkerTick(on: boolean) {
    if (!this._mayPlay('blinker', 0.03)) return;
    this._tone({ frequency: on ? 920 : 740, slideTo: [220, 0.018], volume: 0.04, length: 0.02 });
  }

  playSwitch(on: boolean) {
    if (!this._mayPlay('switch', 0.03)) return;
    this._tone({ frequency: on ? 740 : 520, slideTo: [220, 0.024], volume: 0.028, length: 0.026 });
  }

  playRadarFlash() {
    if (!this._mayPlay('radarFlash', 0.3)) return;
    this._burst({ filter: 'highpass', frequency: 1800, volume: 0.08, length: 0.035 });
    this._tone({
      at: 0.025, frequency: 880, steps: [[520, 0.115]], length: 0.275,
      volume: [[0, QUIET], [0.015, 0.09], [0.125, 0.085, true]]
    });
  }

  /** Two short howls of a police car close by. */
  playSiren() {
    if (!this._mayPlay('siren', 2)) return;
    for (const at of [0.25, 1.15]) this._tone({ part: 'traffic', type: 'sawtooth', at, frequency: 620, steps: [[980, 0.2], [1320, 0.45], [980, 0.65]], volume: 0.022, length: 0.9 });
  }

  /** An officer whistles for the player to pull over. */
  playWhistle() {
    if (!this._mayPlay('whistle', 2)) return;
    for (const [at, length] of [[0.05, 0.16], [0.28, 0.5]]) {
      const steps = Array.from({ length: Math.floor(length / 0.024) }, (_, i): [number, number] => [i % 2 ? 2860 : 2640, i * 0.024]);
      this._tone({ type: 'sine', at, frequency: 2640, steps, volume: [[0, QUIET], [0.02, 0.05], [length - 0.05, 0.05]], length });
      this._burst({ at, frequency: 2900, q: 3, volume: [[0, QUIET], [0.02, 0.022], [length - 0.05, 0.022]], length });
    }
  }

  /** The car goes through a traffic cone. */
  playCone(speed: number) {
    if (!this._mayPlay('cone', 0.05)) return;
    const k = Math.min(1, 0.35 + speed / 40);
    this._tone({ type: 'sine', frequency: 210, slideTo: [92, 0.08], volume: 0.16 * k, length: 0.11 });
    this._burst({ frequency: 900, slideTo: [380, 0.07], q: 0.9, volume: 0.2 * k, length: 0.1 });
  }

  /** Somebody else leans on the horn: short, or long and more than once. */
  playAngryHorn(angry: boolean, near = 1) {
    if (!this._mayPlay('angryHorn', 1.2)) return;
    for (const [at, length] of angry ? [[0.1, 0.2], [0.36, 0.2], [0.62, 0.85]] : [[0.12, 0.3]]) {
      for (const frequency of [372, 468]) this._tone({ part: 'traffic', type: 'sawtooth', at, frequency, volume: [[0, QUIET], [0.015, 0.03 * near], [length - 0.05, 0.03 * near]], length });
    }
  }

  /** A fist through the air. */
  playSwing(wide: boolean) {
    if (!this._mayPlay('swing', 0.04)) return;
    this._burst({ frequency: wide ? 620 : 900, slideTo: [wide ? 1500 : 1900, 0.1], q: 1.1, volume: [[0, QUIET], [0.05, wide ? 0.1 : 0.07]], length: wide ? 0.19 : 0.14 });
  }

  /** A punch that lands: on somebody, or on their arms. */
  playPunch(blow: 'hit' | 'hard' | 'blocked' | 'broken') {
    if (!this._mayPlay('punch', 0.03)) return;
    if (blow === 'blocked') {
      this._burst({ filter: 'lowpass', frequency: 620, q: 0.8, volume: 0.2, length: 0.07 });
      this._tone({ type: 'sine', frequency: 190, slideTo: [95, 0.06], volume: 0.12, length: 0.08 });
      return;
    }
    const k = blow === 'hit' ? 1 : 1.5;
    this._tone({ type: 'sine', frequency: 165, slideTo: [48, 0.1], volume: 0.26 * k, length: 0.11 + 0.04 * k });
    this._burst({ frequency: 1500, slideTo: [480, 0.05], q: 0.7, volume: 0.17 * k, length: 0.07 });
    this._burst({ at: 0.012, filter: 'lowpass', frequency: 420, q: 0.7, volume: 0.24 * k, length: 0.1 });
  }

  /** Somebody goes down. */
  playFall() {
    if (!this._mayPlay('fall', 0.5)) return;
    for (const [at, k] of [[0.5, 0.6], [0.86, 1]]) {
      this._tone({ type: 'sine', at, frequency: 105, slideTo: [38, 0.12], volume: 0.2 * k, length: 0.16 });
      this._burst({ at, filter: 'lowpass', frequency: 520, q: 0.7, volume: 0.16 * k, length: 0.14 });
    }
  }

  playRadarPass() {
    if (!this._mayPlay('radarPass', 0.17)) return;
    this._tone({ type: 'sine', frequency: 660, steps: [[880, 0.07]], volume: 0.04, length: 0.16 });
  }

  playBlindSpotWarning() {
    if (!this._mayPlay('blindSpot', 0.12)) return;
    this._tone({ type: 'sine', frequency: 980, volume: 0.03, length: 0.045 });
    this._tone({ type: 'sine', at: 0.075, frequency: 980, volume: 0.03, length: 0.045 });
  }

  playCityChime(completed: boolean) {
    if (!this._mayPlay('city', 0.6)) return;
    const notes = completed ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    notes.forEach((frequency, i) => this._tone({
      type: 'sine', at: i * (completed ? 0.065 : 0.055), frequency,
      volume: [[0, QUIET], [0.018, completed ? 0.068 : 0.054]], length: completed ? 0.55 : 0.42
    }));
  }
}

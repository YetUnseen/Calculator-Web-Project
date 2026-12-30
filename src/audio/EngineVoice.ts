import { clamp } from '../core/math';
import type { EngineLoop } from './recordings';
import type { Voice } from './voices';

export interface EngineState {
  /** Engine speed from 0 at rest to 1 at the red line. */
  revs: number;
  /** How hard the engine pulls, 0 to 1. */
  load: number;
  /** Whether it is heard from the driver's seat. */
  inside: boolean;
  limiter: boolean;
  exhaust: number;
}

/**
 * One running engine, played from recordings held at several speeds. The two nearest to the
 * current speed are blended and shifted the last few notes, so that no recording strays far from
 * the pitch it was made at.
 */
export class EngineVoice {
  private readonly loops: { source: AudioBufferSourceNode; gain: GainNode; rpm: number }[];
  private readonly mix: GainNode;
  private readonly bright: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly cabin: BiquadFilterNode;
  private readonly out: GainNode;
  private readonly whine: { oscillators: OscillatorNode[]; gain: GainNode } | null = null;
  private rpm: number;
  private pull = 0;

  constructor(private readonly ctx: BaseAudioContext, loops: readonly EngineLoop[], private readonly voice: Voice, outputs: readonly AudioNode[]) {
    const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      node.connect(to);
      return node;
    };
    this.rpm = voice.idle;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    for (const output of outputs) this.out.connect(output);
    this.cabin = filter('lowpass', 12000, 0.4, this.out);
    this.body = filter('peaking', 190, 0.8, this.cabin);
    this.bright = filter('lowpass', 1200, 0.5, this.body);
    this.mix = ctx.createGain();
    this.mix.connect(this.bright);
    this.loops = loops.map(({ buffer, rpm, loop }) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.mix);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      [source.loopStart, source.loopEnd] = loop;
      source.connect(gain);
      source.start(0, loop[0] + Math.random() * (loop[1] - loop[0]));
      return { source, gain, rpm };
    });
    if (voice.whine) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const soft = filter('lowpass', 5200, 0.3, gain);
      gain.connect(this.cabin);
      const oscillators = [1, 2.01, 0.5].map((_, i) => {
        const level = ctx.createGain();
        level.gain.value = [0.6, 0.22, 0.3][i];
        level.connect(soft);
        const node = ctx.createOscillator();
        node.type = i === 0 ? 'triangle' : 'sine';
        node.connect(level);
        node.start();
        return node;
      });
      this.whine = { oscillators, gain };
    }
  }

  /** @param since seconds since the last call */
  update(since: number, { revs, load, inside, limiter, exhaust }: EngineState) {
    const { ctx, voice } = this;
    const now = ctx.currentTime;
    const glide = (param: AudioParam, value: number, time: number) => param.setTargetAtTime(value, now, time);
    const target = voice.idle + (voice.red - voice.idle) * clamp(revs, 0, 1.03);
    // No engine holds its speed exactly, least of all at rest
    const unrest = 1 + (Math.random() - 0.5) * (revs < 0.04 ? 0.018 : 0.005);
    this.rpm += (target - this.rpm) * Math.min(1, since * 22);
    this.pull += (load - this.pull) * Math.min(1, since * (load > this.pull ? 14 : 8));
    const rpm = this.rpm * unrest, pull = this.pull;

    const { loops } = this;
    let above = loops.findIndex((loop) => loop.rpm > rpm);
    if (above < 0) above = loops.length;
    loops.forEach(({ source, gain, rpm: own }, i) => {
      let share = 0;
      if (above === 0) share = i === 0 ? 1 : 0;
      else if (above === loops.length) share = i === loops.length - 1 ? 1 : 0;
      else if (i === above || i === above - 1) {
        const low = loops[above - 1].rpm, high = loops[above].rpm;
        const u = Math.log(rpm / low) / Math.log(high / low);
        // One recording alone near its own speed, with a short change-over between
        const w = clamp((u - 0.22) / 0.56, 0, 1);
        share = i === above ? Math.sin((w * Math.PI) / 2) : Math.cos((w * Math.PI) / 2);
      }
      glide(gain.gain, share, 0.025);
      if (share > 0) glide(source.playbackRate, rpm / own, 0.02);
    });

    const high = clamp(revs, 0, 1);
    let level = voice.level * (0.36 + 0.4 * pull + 0.36 * high * (0.4 + 0.6 * pull) + 0.02 * exhaust);
    if (limiter) level *= Math.sin(now * 96) > -0.2 ? 1.1 : 0.3;
    glide(this.mix.gain, level, 0.03);
    glide(this.bright.frequency, clamp((500 + 1500 * high + (1300 + 5200 * high) * pull) * voice.bright + exhaust * 160, 400, 14000), 0.05);
    glide(this.body.gain, inside ? 5 : 1.5 + 2 * pull, 0.1);
    glide(this.cabin.frequency, inside ? 1500 + 900 * pull : 14000, 0.1);
    if (this.whine) {
      const { oscillators, gain } = this.whine;
      const pitch = (rpm / 60) * (voice.whineRatio ?? 7);
      oscillators.forEach((node, i) => glide(node.frequency, Math.min(pitch * [1, 2.01, 0.5][i], 14000), 0.025));
      glide(gain.gain, (voice.whine ?? 0) * (0.004 + 0.03 * pull * high + 0.008 * high), 0.05);
    }
  }

  /** @param seconds how long the change takes, roughly */
  fade(level: number, seconds: number, after = 0) {
    this.out.gain.setTargetAtTime(level, this.ctx.currentTime + after, seconds / 3);
  }

  stop() {
    this.fade(0, 0.15);
    const end = this.ctx.currentTime + 0.4;
    for (const { source } of this.loops) source.stop(end);
    for (const node of this.whine?.oscillators ?? []) node.stop(end);
    this.loops[0].source.onended = () => this.out.disconnect();
  }
}

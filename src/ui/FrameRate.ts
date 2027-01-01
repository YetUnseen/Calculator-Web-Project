import { byId } from './dom';

const SECONDS_SHOWN = 0.5;

/** A small readout of how fast the game is drawn, for finding out what a computer can do. */
export class FrameRate {
  private readonly element = byId('hud-rate');
  private frames = 0;
  private seconds = 0;
  private slowest = 0;
  private work = 0;

  set visible(on: boolean) {
    this.element.hidden = !on;
    this.frames = this.seconds = this.slowest = this.work = 0;
  }

  /**
   * @param elapsed seconds since the last frame
   * @param work milliseconds the processor was busy with this one
   */
  update(elapsed: number, work: number, { width, height }: HTMLCanvasElement, level: string) {
    if (this.element.hidden || elapsed <= 0 || elapsed > 1) return;
    this.frames++;
    this.seconds += elapsed;
    this.work += work;
    this.slowest = Math.max(this.slowest, elapsed);
    if (this.seconds < SECONDS_SHOWN) return;
    const { frames, seconds } = this;
    this.element.textContent = `${Math.round(frames / seconds)} fps, slowest ${Math.round(this.slowest * 1000)} ms\nProcessor ${(this.work / frames).toFixed(1)} ms\n${width} × ${height}, ${level}`;
    this.frames = this.seconds = this.slowest = this.work = 0;
  }
}

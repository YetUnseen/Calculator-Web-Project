export const STEP_SECONDS = 1 / 60;
const MAX_STEPS_PER_FRAME = 5;

interface LoopHandlers {
  step(dt: number): void;
  frame(dt: number, alpha: number): void;
}

/**
 * Runs the simulation in fixed steps, however fast or slow the screen refreshes. Between steps,
 * `frame` gets `alpha`, how far it is from the previous step to the current one, so motion can be
 * drawn smoothly.
 */
export class GameLoop {
  _request: number;
  _lastTime: number;
  _behind: number;
  running: boolean;
  frame: any;
  step: any;

  /**
   * @param {object} handlers
   * @param {(dt: number) => void} handlers.step
   * @param {(dt: number, alpha: number) => void} handlers.frame
   */
  constructor({ step, frame }: LoopHandlers) {
    this.step = step;
    this.frame = frame;
    this.running = false;
    this._behind = 0;
    this._lastTime = 0;
    this._request = 0;
    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._behind = STEP_SECONDS;
    this._lastTime = 0;
    this._request = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._request);
  }

  _tick(now: number) {
    this._request = requestAnimationFrame(this._tick);
    const elapsed = this._lastTime ? (now - this._lastTime) / 1000 : 0;
    this._lastTime = now;
    this.advance(Math.max(0, elapsed));
  }

  /** Runs the steps that fit in `elapsed` seconds, then draws. */
  advance(elapsed: number) {
    this._behind += elapsed;
    // After a long stall, continue from here instead of rushing to catch up
    if (this._behind > MAX_STEPS_PER_FRAME * STEP_SECONDS) this._behind = MAX_STEPS_PER_FRAME * STEP_SECONDS;
    // The small allowance keeps rounding errors from skipping a step on a 60 Hz screen
    while (this._behind >= STEP_SECONDS - 1e-4 && this.running) {
      this._behind -= STEP_SECONDS;
      this.step(STEP_SECONDS);
    }
    if (this.running) {
      const alpha = Math.min(1, Math.max(0, this._behind / STEP_SECONDS));
      this.frame(elapsed, alpha);
    }
  }
}

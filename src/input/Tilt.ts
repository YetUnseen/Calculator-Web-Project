import { clamp } from '../core/math';

const DEGREES = Math.PI / 180;
/** Turned this far, the phone steers fully. */
const FULL_LOCK = 32 * DEGREES;
const DEAD_ZONE = 1.5 * DEGREES;
/** Without a reading after this time there is no sensor. */
const PATIENCE_MS = 2500;

/** iOS asks the player before it tells how the phone is held, and only in answer to a tap. */
type Asking = { requestPermission?: () => Promise<'granted' | 'denied' | 'prompt'> };

/** How far the phone is turned like a steering wheel, in radians, clockwise positive. `screen` is the turn of the picture. */
export function wheelAngle(beta: number, gamma: number, screen: number) {
  const b = beta * DEGREES, g = gamma * DEGREES, turn = screen * DEGREES;
  // Which way is up, seen from the phone, then along the width of the picture
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b);
  return Math.asin(clamp(-(x * Math.cos(turn) - y * Math.sin(turn)), -1, 1));
}

export function tiltSteer(angle: number, sensitivity: number) {
  const travel = clamp((Math.abs(angle) - DEAD_ZONE) / (FULL_LOCK / sensitivity - DEAD_ZONE), 0, 1);
  return Math.sign(angle) * travel ** 1.3;
}

/** Steering by turning the whole phone. */
export class Tilt {
  sensitivity = 1;
  private on = false;
  private heard = false;
  private timer = 0;
  private readonly steer: (amount: number) => void;
  private readonly missing: () => void;

  /** @param missing called if the phone cannot tell how it is held, or may not */
  constructor(steer: (amount: number) => void, missing: () => void) {
    this.steer = steer;
    this.missing = missing;
  }

  private readonly read = ({ beta, gamma }: DeviceOrientationEvent) => {
    if (beta === null || gamma === null) return;
    this.heard = true;
    this.steer(tiltSteer(wheelAngle(beta, gamma, window.screen.orientation?.angle ?? Number(window.orientation ?? 0)), this.sensitivity));
  };

  /** Call it from a tap, or iOS refuses. Calling it again does nothing. */
  start() {
    if (this.on) return;
    this.on = true;
    const { requestPermission } = (window.DeviceOrientationEvent ?? {}) as Asking;
    if (!requestPermission) {
      this.listen();
      return;
    }
    requestPermission.call(window.DeviceOrientationEvent).then((answer) => {
      if (!this.on) return;
      if (answer === 'denied') this.fail();
      else this.listen();
    }, () => {
      // Not in answer to a tap. The next one tries again
      this.on = false;
    });
  }

  private listen() {
    window.addEventListener('deviceorientation', this.read);
    this.timer = window.setTimeout(() => {
      if (this.on && !this.heard && !document.hidden) this.fail();
    }, PATIENCE_MS);
  }

  private fail() {
    this.stop();
    this.missing();
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    window.clearTimeout(this.timer);
    window.removeEventListener('deviceorientation', this.read);
    this.steer(0);
  }
}

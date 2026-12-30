import { clamp } from '../core/math';

/** Seconds that a car is carried on without news of it. */
const LONGEST_GUESS = 1.2;
/** Beyond this many metres a car is moved at once rather than gently. */
const JUMP = 22;

/** Where something is that is only heard of now and then: carried on from the last news, without jumps. */
export class Track {
  s = 0;
  d = 0;
  v = 0;
  yaw = 0;
  private t = 0;
  private toS = 0;
  private toD = 0;
  private toV = 0;
  private across = 0;
  private toYaw = 0;
  private known = false;

  /** @param t when it was there, in the server's seconds */
  tell(t: number, s: number, d: number, v: number, across: number, yaw: number) {
    if (this.known && t < this.t) return;
    this.t = t;
    this.toS = s;
    this.toD = d;
    this.toV = v;
    this.across = across;
    this.toYaw = yaw;
    if (this.known && Math.abs(s - this.s) < JUMP * 3) return;
    this.jump();
  }

  private jump() {
    this.known = true;
    this.s = this.toS;
    this.d = this.toD;
    this.v = this.toV;
    this.yaw = this.toYaw;
  }

  /** @returns whether there has been news lately */
  advance(dt: number, now: number) {
    const age = clamp(now - this.t, 0, LONGEST_GUESS);
    const s = this.toS + this.toV * age;
    // A lane change is over sooner than that
    const d = this.toD + this.across * Math.min(age, 0.35);
    if (Math.abs(s - this.s) > JUMP || Math.abs(d - this.d) > JUMP / 2) {
      this.jump();
      this.s = s;
      this.d = d;
      return now - this.t < 6;
    }
    const pull = Math.min(1, dt * 7);
    this.s += this.toV * dt + (s - this.s - this.toV * dt) * pull;
    this.d += (d - this.d) * Math.min(1, dt * 9);
    this.v += (this.toV - this.v) * pull;
    const turn = this.toYaw - this.yaw;
    this.yaw += (Math.abs(turn) > 3 ? turn : turn * Math.min(1, dt * 9));
    return now - this.t < 6;
  }
}

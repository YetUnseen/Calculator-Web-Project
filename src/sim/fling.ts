import { clamp } from '../core/math';

const GRAVITY = 9.81;
/** How much of its speed is left after it lands, upwards and along the road. */
const BOUNCE = 0.34, SCRAPE = 0.62;
/** It lies still once it lands more slowly than this. */
const STILL = 1.1;

const upwards = (speed: number) => clamp(7.2 + speed * 0.19, 8, 17);
/** How high a thing at the height `up` flies when a car hits it at so many metres a second. */
export const flightOf = (up: number, speed: number) => up + upwards(speed) ** 2 / (2 * GRAVITY);

/** Something that a car has hit flies off: where it is from where it was, in metres, and how it is turned. */
export class Flung {
  /** Along the road, across it, and above the ground. */
  along = 0;
  across = 0;
  up: number;
  /** End over end, and round like a top. */
  roll = 0;
  yaw = 0;
  /** The highest it got. */
  top: number;
  lies = false;
  /** Counts the times it has come down. */
  landed = 0;
  private alongV: number;
  private acrossV: number;
  private upV: number;
  private rollV: number;
  private yawV: number;

  /**
   * @param up how high it was
   * @param speed of the car, in metres a second
   * @param chance from 0 to 1: no two fly alike
   * @param light how much faster than a whole barrier it goes up
   */
  constructor(up: number, speed: number, chance: number, light = 1) {
    this.up = this.top = up;
    // Well ahead of the car, so that whoever is in it sees it go up and come down
    this.alongV = speed * 1.02 + 15 * light;
    this.acrossV = (chance - 0.5) * 2.4;
    this.upV = upwards(speed) * light;
    this.rollV = (6.5 + chance * 4) * light;
    this.yawV = (chance - 0.5) * 7;
  }

  /** How high it is going to get. */
  get height() {
    return this.lies || this.upV < 0 ? this.top : this.up + (this.upV * this.upV) / (2 * GRAVITY);
  }

  /** Seconds until it comes down for the first time. */
  get airtime() {
    return (this.upV + Math.sqrt(this.upV * this.upV + 2 * GRAVITY * this.up)) / GRAVITY;
  }

  step(dt: number) {
    if (this.lies) return;
    const slows = Math.exp(-0.1 * dt);
    this.alongV *= slows;
    this.acrossV *= slows;
    this.along += this.alongV * dt;
    this.across += this.acrossV * dt;
    this.up += this.upV * dt - (GRAVITY * dt * dt) / 2;
    this.upV -= GRAVITY * dt;
    this.roll += this.rollV * dt;
    this.yaw += this.yawV * dt;
    this.top = Math.max(this.top, this.up);
    if (this.up > 0) return;
    this.up = 0;
    this.landed++;
    this.upV *= -BOUNCE;
    this.alongV *= SCRAPE;
    this.acrossV *= SCRAPE;
    this.rollV *= 0.6;
    this.yawV *= 0.7;
    if (this.upV > STILL) return;
    this.lies = true;
    // Flat on the road
    this.roll = Math.round(this.roll / Math.PI) * Math.PI;
  }
}

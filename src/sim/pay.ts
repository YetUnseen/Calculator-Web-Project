import { clamp, lerp } from '../core/math';
import type { Npc } from './types';

/*
 * What driving is worth, going by the cars that are really around the player. Every number of it is in this file.
 * Nothing in the game mentions it.
 */

/** What everything below is multiplied by. */
const PAY = 1.1;
/** For so many cars on each kilometre of road: the share of the usual pay, and what an hour of getting through them adds. */
const WORTH: readonly (readonly [carsPerKm: number, share: number, hourly: number])[] = [
  // A road set to empty has about 5, a light one 17, a normal one 32, a heavy one 95, and rush hour 280
  [0, 0.45, 0],
  [5, 0.5, 0],
  [17, 0.78, 0],
  [29, 1, 0],
  [100, 1.8, 0],
  [180, 2, 62000],
  [280, 2.2, 125000],
  [380, 2.3, 132000]
];

/** How far behind and ahead cars count, in metres. Every quality draws traffic at least so far. */
const BEHIND = 60, AHEAD = 200;
/** With a lane kept free, the others are no more in the way than on an empty road. */
const FREE_LANE_CARS = 5;
/** How quickly the pay follows the traffic, in seconds. */
const SETTLE_SECONDS = 15, COUNT_SECONDS = 0.5;
/** How far over the line a car may reach and still count as in its lane, in metres. Further over, nothing pays. */
export const OVER_LINE = 0.3;
/** How long it must have been in a lane before passing somebody pays. */
export const BACK_IN_LANE_SECONDS = 4;
/** Passes that pay in full at once, and how long it takes until the next one does. More than that share what there is. */
const PASSES = 6, PASS_SECONDS = 8;
/** Below this the hourly part shrinks with the speed, so nobody earns it standing. */
const CRAWL_KMH = 15;

export function worthOf(carsPerKm: number) {
  let k = 1;
  while (k < WORTH.length - 1 && WORTH[k][0] < carsPerKm) k++;
  const a = WORTH[k - 1], b = WORTH[k], t = clamp((carsPerKm - a[0]) / (b[0] - a[0]), 0, 1);
  return { share: PAY * lerp(a[1], b[1], t), hourly: PAY * lerp(a[2], b[2], t) };
}

interface Around { vehicles: readonly Pick<Npc, 's'>[]; freeLane: number }

export class TrafficPay {
  /** Share of the usual pay, and dollars for an hour on top of it. */
  share = 1;
  hourly = 0;
  private cars: number | null = null;
  private since = 0;
  private passes = PASSES;

  reset() {
    this.cars = null;
    this.since = 0;
    this.passes = PASSES;
  }

  step(dt: number, s: number, { vehicles, freeLane }: Around) {
    this.passes = Math.min(PASSES, this.passes + dt / PASS_SECONDS);
    this.since += dt;
    if (this.cars !== null && this.since < COUNT_SECONDS) return;
    let near = 0;
    for (const npc of vehicles) if (npc.s > s - BEHIND && npc.s < s + AHEAD) near++;
    let cars = near / ((BEHIND + AHEAD) / 1000);
    if (freeLane >= 0) cars = Math.min(cars, FREE_LANE_CARS);
    this.cars = this.cars === null ? cars : this.cars + (cars - this.cars) * (1 - Math.exp(-this.since / SETTLE_SECONDS));
    this.since = 0;
    Object.assign(this, worthOf(this.cars));
  }

  /** What the next pass is worth, as a share of a full one. */
  takePass() {
    const worth = Math.min(1, this.passes);
    this.passes -= worth;
    return worth;
  }

  /** What these metres add for the time they took. */
  forTime(meters: number, speedKmh: number) {
    return (this.hourly * meters) / 1000 / Math.max(CRAWL_KMH, speedKmh);
  }
}

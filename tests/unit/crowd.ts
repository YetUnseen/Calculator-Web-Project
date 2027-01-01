import { readFileSync } from 'node:fs';
import { D100Map } from '../../src/sim/d100.ts';
import { CityRouteController } from '../../src/sim/route.ts';
import { RoadFeatures } from '../../src/sim/roadFeatures.ts';
import { Drive, type DriveListener } from '../../src/sim/Drive.ts';
import { HighwayEconomy } from '../../src/sim/economy.ts';
import { SaveFile } from '../../src/save/saveData.ts';
import { WEATHER_PRESETS } from '../../src/data/weather.ts';
import { LANE_CENTERS } from '../../src/sim/traffic.ts';
import type { DriverSignals, RoadUser } from '../../src/sim/types.ts';
import type { HighwayPlayer } from '../../src/sim/player.ts';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const map = new D100Map(file('d100'), file('streets'));

interface Options {
  level: number;
  seed: number;
  road?: 'D100' | 'COAST';
  start?: number;
  weather?: number;
  freeLane?: number;
  listener?: DriveListener;
}

/** A drive on one of the two roads with traffic that is the same every time. */
export function crowd({ level, seed, road = 'D100', start = 21000, weather = 0, freeLane = -1, listener }: Options) {
  const route = new CityRouteController();
  route.useMap(road === 'D100' ? map : null, road === 'D100' ? start : 0);
  const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), listener, seed);
  drive.trafficLevel = level;
  drive.traffic.freeLane = freeLane;
  drive.setWeather(WEATHER_PRESETS[weather]);
  drive.restart();
  return drive;
}

const LENGTH = 4.6, WIDTH = 1.84;
const QUIET: DriverSignals = { horn: false, highBeams: false, signal: 0 };
const overlap = (d: number, other: { d: number; width: number }) => Math.abs(d - other.d) - (WIDTH + other.width) / 2 + 0.12;

/** A car for the tests that goes exactly where it is told to, so that the results do not depend on how the real one handles. */
export class Ghost {
  readonly car;
  top = 0;
  hits = 0;
  private cool = 0;
  private goal: number;
  private readonly drive: Drive;

  constructor(drive: Drive) {
    this.drive = drive;
    const { s, d } = drive.player;
    this.car = { s, d, speed: 0, accel: 0, braking: false, length: LENGTH, width: WIDTH, crashed: false };
    this.goal = d;
  }

  private advance(speed: number, d: number, dt: number) {
    const { car, drive } = this;
    car.accel = (speed - car.speed) / dt;
    car.braking = car.accel < -1;
    car.speed = speed;
    car.s += speed * dt;
    car.d = d;
    this.top = Math.max(this.top, speed * 3.6);
    drive.player.s = car.s;
    drive._updateFlow();
    drive.traffic.step(dt, car as unknown as HighwayPlayer, drive.weather, QUIET);
  }

  /** Stays in its lane and keeps its distance. */
  follow(dt: number, most = 30) {
    const { car } = this;
    let next: RoadUser | null = null;
    for (const other of this.drive.traffic.vehicles) if (other.s > car.s && overlap(car.d, other) < 0.5 && (!next || other.s < next.s)) next = other;
    const gap = next ? next.s - car.s - (next.length + LENGTH) / 2 : 999;
    const wish = next ? Math.max(0, next.v + (gap - 3 - car.speed) * 0.5) : most;
    this.advance(Math.max(0, Math.min(most, wish, car.speed + 2.5 * dt), car.speed - 8 * dt), car.d, dt);
  }

  /**
   * Gets ahead as well as anyone could: knows where everyone is going, has 460 hp and perfect grip, and uses every lane, the gaps between the
   * lanes and both shoulders. Scraping along another car only costs it some speed.
   */
  weave(dt: number, tick: number) {
    const { car, drive } = this;
    const { vehicles } = drive.traffic;
    const near = vehicles.filter((other) => other.s > car.s - 12 && other.s < car.s + 130) as RoadUser[];
    const { parked } = drive.traffic as unknown as { parked: RoadUser[] };
    for (const other of parked) if (other.s > car.s - 12 && other.s < car.s + 150) near.push(other);
    if (tick % 12 === 0) this.goal = this.bestPlace(near);

    const sideways = Math.min(3, 0.35 * car.speed + 0.15) * dt;
    let d = car.d + Math.max(-sideways, Math.min(sideways, this.goal - car.d)), most = 70;
    for (const other of near) {
      const gap = other.s - car.s - (LENGTH + other.length) / 2, now = overlap(car.d, other), then = overlap(d, other);
      const beside = Math.abs(other.s - car.s) < (LENGTH + other.length) / 2;
      if (beside && then <= 0.02 && then < now) d = car.d;
      if (Math.min(now, then) < 0.03 && gap > -2) most = Math.min(most, Math.max(0, other.v + (gap - 0.6) * 1.8));
      if (beside && now < -0.02 && tick >= this.cool) {
        this.hits++;
        this.cool = tick + 30;
        car.speed = Math.min(car.speed * 0.8, Math.max(car.speed * 0.5, other.v + 4));
        d += Math.sign(car.d - other.d) * 0.08;
      }
    }
    this.advance(Math.max(0, Math.min(car.speed + 4.5 * dt, Math.max(most, car.speed - 9.5 * dt))), d, dt);
  }

  /** Looks five seconds ahead for every place across the road, and takes the one that gets it furthest. */
  private bestPlace(near: RoadUser[]) {
    const { car } = this;
    const { minD, maxD } = this.drive.route.getRoadBounds(car.s);
    let best = -Infinity, place = this.goal;
    for (let to = minD + 0.95; to <= maxD - 0.95; to += 0.3) {
      let { s, d, speed } = car, bad = 0;
      for (let k = 1; k <= 30; k++) {
        const dt = 0.16, side = Math.min(3, 0.35 * speed + 0.15) * dt;
        d += Math.max(-side, Math.min(side, to - d));
        let most = 70;
        for (const other of near) {
          if (overlap(d, other) > 0.06) continue;
          const gap = other.s + other.v * dt * k - s - (LENGTH + other.length) / 2;
          if (gap < -4) {
            if (gap > -(LENGTH + other.length)) bad += 3;
          } else most = Math.min(most, Math.max(0, other.v + (gap - 0.8) * 1.6));
        }
        speed = Math.min(speed + 4.5 * dt, Math.max(most, speed - 9 * dt));
        s += speed * dt;
      }
      const score = s - car.s + speed * 1.5 - bad * 2 - Math.abs(to - this.goal) * 0.15;
      if (score > best) {
        best = score;
        place = to;
      }
    }
    return place;
  }
}

/** How many of the others are inside each other, and how far at most. */
export function overlaps(drive: Drive) {
  const { vehicles } = drive.traffic;
  let worst = 0;
  for (let i = 0; i < vehicles.length; i++) {
    for (let k = i + 1; k < vehicles.length; k++) {
      const a = vehicles[i], b = vehicles[k];
      worst = Math.max(worst, Math.min((a.length + b.length) / 2 - Math.abs(a.s - b.s), (a.width + b.width) / 2 - Math.abs(a.d - b.d)));
    }
  }
  return worst;
}

export const inLane = (d: number, lane: number) => Math.abs(d - LANE_CENTERS[lane]) < 1.6;

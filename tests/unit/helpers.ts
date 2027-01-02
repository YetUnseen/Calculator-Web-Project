import { HighwayEconomy } from '../../src/sim/economy';
import { HighwayPlayer } from '../../src/sim/player';
import type { RoadFeatures } from '../../src/sim/roadFeatures';
import type { CityRouteController } from '../../src/sim/route';
import type { HighwayTraffic } from '../../src/sim/traffic';
import type { CarSpecs, PlayerEvent, PlayerInput, RoadBounds, TransmissionMode } from '../../src/sim/types';
import type { UpgradeLevels } from '../../src/data/cars';
import { SaveFile } from '../../src/save/saveData';

export type TestCar = HighwayPlayer & { specs: CarSpecs };
/** Stand-ins have only what the car uses. */
export type Road = Pick<CityRouteController, 'getSlope' | 'getCurvature' | 'getRoadBounds' | 'openSides' | 'stopNear' | 'gateNear'>;

export const STEP = 1 / 60;
export const NO_TRAFFIC = { vehicles: [], around: [], onPlayerCollision() {} } as unknown as HighwayTraffic;
const NO_FEATURES = { getRadarInfo: () => null, getShoulderHazardInfo: () => null } as unknown as RoadFeatures;

/** A straight, level road with room to slide. */
export const OPEN_ROAD: Road = {
  getSlope: () => 0,
  getCurvature: () => 0,
  stopNear: () => null,
  gateNear: () => null,
  openSides: (bounds) => bounds,
  getRoadBounds: (_s, out) =>
    Object.assign(out as RoadBounds, { minD: -200, maxD: 200, shoulderLeftD: -190, shoulderRightD: 190, bankAngle: 0 })
};

export function pedals(input: Partial<PlayerInput>): PlayerInput {
  return { throttle: 0, brake: 0, steer: 0, clutch: false, handbrake: false, cruiseTargetMs: 0, limiterTargetMs: 0, ...input };
}

interface CarOptions {
  route?: Road;
  mode?: TransmissionMode;
  upgrades?: Partial<UpgradeLevels>;
}

export function makeCar(carId = 'starter_hatch', { route = OPEN_ROAD, mode = 'AUTO', upgrades }: CarOptions = {}) {
  const economy = new HighwayEconomy(new SaveFile(null));
  if (upgrades) economy.state.carUpgrades[carId] = { ...economy.getUpgrades(carId), ...upgrades };
  const specs = economy.getCarSpecs(carId);
  const car = new HighwayPlayer(route as CityRouteController, NO_FEATURES, specs, mode);
  return Object.assign(car, { specs }) as TestCar;
}

interface DriveOptions {
  grip?: number;
  until?: (car: HighwayPlayer) => boolean;
  traffic?: HighwayTraffic;
  onEvent?: (event: PlayerEvent) => void;
}

/** Drives for `seconds`, or until `until(car)` holds. Returns the time it took. */
export function drive(car: HighwayPlayer, seconds: number, input: Partial<PlayerInput>, { grip = 1, until, traffic = NO_TRAFFIC, onEvent }: DriveOptions = {}) {
  const request = pedals(input);
  let time = 0;
  while (time < seconds && !(until && until(car))) {
    for (const event of car.step(STEP, request, traffic, grip)) if (onEvent) onEvent(event);
    time += STEP;
  }
  return time;
}

export function atSpeed(car: TestCar, kmh: number) {
  car.speed = kmh / 3.6;
  car.gear = 1;
  while (car.gear < car.gearCount && car.speed > car.getGearTopSpeedMs(car.gear) * 0.8) car.gear++;
  drive(car, 0.4, { throttle: 0.4 });
  car.speed = kmh / 3.6;
  return car;
}

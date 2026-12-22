import { HighwayEconomy } from '../../src/sim/economy.js';
import { HighwayPlayer } from '../../src/sim/player.js';
import { SaveFile } from '../../src/save/saveData.js';

export const STEP = 1 / 60;
export const NO_TRAFFIC = { vehicles: [], onPlayerCollision() {} };
const NO_FEATURES = { getRadarInfo: () => null, getShoulderHazardInfo: () => null };

/** A straight, level road with room to slide. */
export const OPEN_ROAD = {
  getSlope: () => 0,
  getCurvature: () => 0,
  getRoadBounds: (s, out) =>
    Object.assign(out, { minD: -200, maxD: 200, shoulderLeftD: -190, shoulderRightD: 190, bankAngle: 0 })
};

export function pedals(input) {
  return { throttle: 0, brake: 0, steer: 0, clutch: false, cruiseTargetMs: 0, limiterTargetMs: 0, ...input };
}

export function makeCar(carId = 'starter_hatch', { route = OPEN_ROAD, mode = 'AUTO', upgrades } = {}) {
  const economy = new HighwayEconomy(new SaveFile(null));
  if (upgrades) economy.state.carUpgrades[carId] = { ...economy.getUpgrades(carId), ...upgrades };
  const specs = economy.getCarSpecs(carId);
  const car = new HighwayPlayer(route, NO_FEATURES, specs, mode);
  car.specs = specs;
  return car;
}

/** Drives for `seconds`, or until `until(car)` holds. Returns the time it took. */
export function drive(car, seconds, input, { grip = 1, until, traffic = NO_TRAFFIC, onEvent } = {}) {
  const request = pedals(input);
  let time = 0;
  while (time < seconds && !(until && until(car))) {
    for (const event of car.step(STEP, request, traffic, grip)) if (onEvent) onEvent(event);
    time += STEP;
  }
  return time;
}

export function atSpeed(car, kmh) {
  car.speed = kmh / 3.6;
  car.gear = 1;
  while (car.gear < car.gearCount && car.speed > car.getGearTopSpeedMs(car.gear) * 0.8) car.gear++;
  drive(car, 0.4, { throttle: 0.4 });
  car.speed = kmh / 3.6;
  return car;
}

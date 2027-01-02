import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYER_CARS } from '../../src/data/cars';
import { CityRouteController } from '../../src/sim/route';
import { OPEN_ROAD, STEP, NO_TRAFFIC, atSpeed, drive, makeCar, pedals, type TestCar } from './helpers';

const CAR_IDS = PLAYER_CARS.map((car) => car.id);

function stoppingDistance(car: TestCar, grip: number) {
  atSpeed(car, 100);
  const start = car.s;
  drive(car, 20, { brake: 1 }, { grip, until: () => car.speed <= 0.1 });
  return car.s - start;
}

for (const id of CAR_IDS) {
  test(`${id} drives as the garage says`, () => {
    const car = makeCar(id);
    const time = drive(car, 40, { throttle: 1 }, { until: () => car.speedKmh >= 100 });
    assert.ok(Math.abs(time - car.specs.zeroTo100Sec) < 0.35, `0-100 in ${time.toFixed(1)}, garage ${car.specs.zeroTo100Sec}`);
    drive(car, 150, { throttle: 1 });
    assert.ok(car.speedKmh > car.specs.topSpeedKmh * 0.96 && car.speedKmh < car.specs.topSpeedKmh * 1.02, `${car.speedKmh} km/h`);
  });

  test(`${id} never spins under keyboard steering`, () => {
    for (const grip of [1, 0.56]) {
      for (const kmh of [60, 120, 200]) {
        for (const input of [{ throttle: 1 }, { brake: 1 }, {}]) {
          const car = atSpeed(makeCar(id), kmh);
          for (const steer of [1, 0, -1, 1, 0]) {
            drive(car, 0.9, { ...input, steer }, {
              grip,
              until: () => {
                assert.ok(Math.abs(car.slipAngle) < 0.6, `slid ${car.slipAngle} rad at ${kmh} km/h`);
                return false;
              }
            });
          }
        }
      }
    }
  });
}

test('a driver tapping the keys keeps any car off the barrier, flat out on a dry road and at 140 km/h in snow', () => {
  for (const id of CAR_IDS) {
    for (const grip of [1, 0.56]) {
      const route = new CityRouteController();
      const car = makeCar(id, { route });
      const delay = [];
      for (let i = 0; i < 60 * 120; i++) {
        const error = 2.05 - car.d - car.speed * Math.sin(car.course) * 0.7;
        delay.push(Math.abs(error) > 0.6 ? Math.sign(error) : 0);
        const steer = delay.length > 9 ? delay.shift() : 0;
        for (const { type } of car.step(STEP, pedals({ throttle: 1, steer, limiterTargetMs: grip < 1 ? 140 / 3.6 : 0 }), NO_TRAFFIC, grip)) {
          assert.notEqual(type, 'barrier', `${id} hit the barrier at grip ${grip}`);
        }
      }
    }
  }
});

test('bends have to be steered through', () => {
  const car = makeCar('hyper_gt', { route: new CityRouteController() });
  let barriers = 0;
  drive(car, 200, { throttle: 1 }, { onEvent: ({ type }) => { if (type === 'barrier') barriers++; } });
  assert.ok(barriers > 0);
});

test('nobody steers but the driver: let go, and the car goes straight on in its new direction', () => {
  for (const id of ['starter_hatch', 'm5_v8', 'colossus_truck']) for (const kmh of [20, 90, 180]) {
    const car = atSpeed(makeCar(id), kmh), { d } = car;
    drive(car, 3, { throttle: 0.3 });
    assert.ok(Math.abs(car.yawRel) < 1e-6 && Math.abs(car.d - d) < 1e-3, `${id} turned to ${car.yawRel} by itself at ${kmh}`);
    drive(car, 0.25, { throttle: 0.3, steer: 1 });
    drive(car, 0.5, { throttle: 0.3 });
    const { course } = car;
    drive(car, 3, { throttle: 0.3 });
    assert.ok(course > 0.01 && Math.abs(car.course - course) < 0.004, `${id} went from ${course} to ${car.course} at ${kmh}`);
  }
  // A bend of the road leaves it behind
  const bend = { ...OPEN_ROAD, getCurvature: () => 0.004 }, car = atSpeed(makeCar('starter_hatch', { route: bend }), 90);
  drive(car, 2, { throttle: 0.3 });
  assert.ok(car.d < 0 && car.yawRel < -0.05, `${car.d} ${car.yawRel}`);
});

test('the sensitivity changes what a tap does, not how far the wheel turns', () => {
  const turned = (sensitivity: number, seconds: number, steer: number) => {
    const car = atSpeed(makeCar(), 90);
    drive(car, seconds, { throttle: 0.3, steer, sensitivity });
    return car.yawRel;
  };
  for (const [seconds, steer] of [[0.15, 1], [0.6, 0.4]]) assert.ok(turned(0.5, seconds, steer) < turned(1, seconds, steer) * 0.7 && turned(2, seconds, steer) > turned(1, seconds, steer) * 1.25, `${steer}`);
  const rate = (sensitivity: number) => { const car = atSpeed(makeCar(), 90); drive(car, 2.5, { throttle: 0.3, steer: 1, sensitivity }); return car.yawRate; };
  assert.ok(Math.abs(rate(0.5) / rate(2) - 1) < 0.03, `${rate(0.5)} ${rate(2)}`);
});

test('rain and snow lengthen the stop, better brakes and tyres shorten it', () => {
  const dry = stoppingDistance(makeCar(), 1);
  const rain = stoppingDistance(makeCar(), 0.78);
  const snow = stoppingDistance(makeCar(), 0.56);
  const tuned = stoppingDistance(makeCar('starter_hatch', { upgrades: { brakes: 4, tires: 4 } }), 1);
  assert.ok(dry > 28 && dry < 40, `${dry} m`);
  assert.ok(rain > dry * 1.08 && snow > rain * 1.1, `${dry} ${rain} ${snow}`);
  assert.ok(tuned < dry * 0.85, `${tuned} m`);
});

test('weight moves back under power, forward under braking and outward in a turn', () => {
  const car = makeCar('sport_sedan');
  drive(car, 1.2, { throttle: 1 });
  assert.ok(car.chassis.squat > 2);
  atSpeed(car, 100);
  drive(car, 0.5, { brake: 1 });
  assert.ok(car.chassis.squat < -7);
  atSpeed(car, 100);
  drive(car, 0.6, { steer: 1 });
  const [frontLeft, frontRight] = car.chassis._loads;
  assert.ok(frontLeft > frontRight * 1.3);
});

test('front-wheel drive loses more grip off the line than all-wheel drive', () => {
  assert.ok(makeCar('starter_hatch').chassis.launchLimit(1) < makeCar('awd_wagon').chassis.launchLimit(1) * 0.7);
});

test('brakes hold the car, and it only reverses after a pause', () => {
  const car = atSpeed(makeCar(), 30);
  drive(car, 5, { brake: 1 }, { until: () => car.speed === 0 });
  assert.equal(car.speed, 0);
  drive(car, 0.1, { brake: 1 });
  assert.equal(car.speed, 0);
  drive(car, 4, { brake: 1 });
  assert.equal(car.gear, -1);
  assert.ok(car.speedKmh > 10 && car.speedKmh < 23, `${car.speedKmh}`);
  drive(car, 3, { throttle: 1 });
  assert.ok(car.speed > 3 && car.gear >= 1);
});

test('a parked car stays put', () => {
  const car = makeCar();
  drive(car, 5, {});
  assert.equal(car.speed, 0);
  assert.equal(car.s, 0);
  assert.equal(car.d, 2.05);
});

test('lifting off in a low gear slows the car more than in a high one', () => {
  const slowdown = (gear: number) => {
    const car = makeCar('starter_hatch', { mode: 'SEMI' });
    car.speed = 25;
    car.gear = gear;
    drive(car, 0.5, { throttle: 0.5 });
    car.speed = 25;
    drive(car, 1, {});
    return 25 - car.speed;
  };
  assert.ok(slowdown(3) > slowdown(6) * 1.3, `${slowdown(3)} ${slowdown(6)}`);
});

test('the handbrake stops the car, later than the brakes do, and holds it', () => {
  const car = makeCar();
  const braked = stoppingDistance(makeCar(), 1);
  atSpeed(car, 100);
  const start = car.s;
  drive(car, 20, { handbrake: true }, { until: () => car.speed <= 0.1 });
  assert.ok(car.speed <= 0.1, 'it came to rest');
  const distance = car.s - start;
  assert.ok(distance > braked * 1.4 && distance < braked * 5, `${distance.toFixed(0)} m against ${braked.toFixed(0)} m`);
  drive(car, 3, { handbrake: true, throttle: 1 });
  assert.ok(car.speedKmh < 1, 'and does not creep away under power');
  drive(car, 3, { throttle: 1 });
  assert.ok(car.speedKmh > 10, 'until the lever goes down');
});

for (const id of CAR_IDS) {
  test(`${id} slides on its handbrake and comes back`, () => {
    for (const kmh of [60, 100, 160]) {
      for (const grip of [1, 0.56]) {
        const car = atSpeed(makeCar(id), kmh);
        let most = 0;
        const watch = { grip, until: () => { most = Math.max(most, Math.abs(car.slipAngle)); return false; } };
        drive(car, 0.4, { steer: 1 }, watch);
        drive(car, 0.9, { steer: 1, handbrake: true }, watch);
        drive(car, 3, { throttle: 0.3 }, watch);
        assert.ok(most > 0.2 && most < 1.3, `${most.toFixed(2)} rad at ${kmh} km/h`);
        assert.ok(Math.abs(car.slipAngle) < 0.06 && Math.abs(car.yawRate) < 0.05, `straight on at ${kmh} km/h: ${car.slipAngle} ${car.yawRate}`);
      }
    }
  });
}

test('a spinning car does not gain speed from its spin, and no blow spins it without limit', () => {
  const car = atSpeed(makeCar('sport_sedan'), 144);
  for (let i = 0; i < 120; i++) {
    if (i < 20) car.chassis.push(car, 0, 0, 2);
    assert.ok(Math.abs(car.yawRate) < 10, `spins at ${car.yawRate.toFixed(1)} rad/s`);
    car.step(STEP, pedals({}), NO_TRAFFIC, 0.02);
    const fast = Math.hypot(car.speed, car.chassis.slideSpeed);
    assert.ok(fast < 40.5, `went from 40 to ${fast.toFixed(1)} m/s`);
  }
});

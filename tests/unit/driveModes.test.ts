import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIVE_MODES, type DriveMode } from '../../src/data/driveModes';
import { migrateSave } from '../../src/save/saveData';
import { atSpeed, drive, makeCar } from './helpers';

function inMode(id: string, mode: DriveMode) {
  const car = makeCar(id);
  car.setDriveMode(mode);
  return car;
}

function to100(id: string, mode: DriveMode) {
  const car = inMode(id, mode);
  return drive(car, 40, { throttle: 1 }, { until: () => car.speedKmh >= 100 });
}

/** The largest slide, in radians, while swerving with full power. */
function slide(id: string, mode: DriveMode, kmh: number) {
  const car = atSpeed(inMode(id, mode), kmh);
  let most = 0;
  for (const steer of [1, -1, 1, 0]) {
    drive(car, 1, { throttle: 1, steer }, {
      until: () => {
        most = Math.max(most, Math.abs(car.slipAngle));
        assert.ok(Math.abs(car.yawRel) < 1.3, `${id} turned round in ${mode} at ${kmh} km/h`);
        return false;
      }
    });
  }
  return most;
}

for (const id of ['starter_hatch', 'm5_v8', 'rally_hatch', 'colossus_truck']) {
  test(`${id}: every drive mode feels different, and none of them spins the car`, () => {
    const times = (['COMFORT', 'NORMAL', 'SPORT', 'TRACK'] as const).map((mode) => to100(id, mode));
    for (let i = 1; i < times.length; i++) assert.ok(times[i] < times[i - 1], `0-100 in ${times.map((t) => t.toFixed(1)).join(', ')}`);
    for (const kmh of [60, 120, 200]) {
      for (const mode of DRIVE_MODES) slide(id, mode, kmh);
    }
    assert.ok(slide(id, 'DRIFT', 120) > 3 * slide(id, 'NORMAL', 120));
  });
}

test('the automatic holds its gears longer in sport, and never shifts to and fro', () => {
  const revsAtShift = (mode: DriveMode) => {
    const car = inMode('m5_v8', mode);
    let revs = 0, shifts = 0;
    drive(car, 12, { throttle: 0.5 }, { onEvent: (event) => { if (event.type === 'shift' && !shifts++) revs = event.preRpmNorm; } });
    assert.ok(shifts < 8, `${shifts} shifts in ${mode}`);
    return revs;
  };
  assert.ok(revsAtShift('COMFORT') < revsAtShift('NORMAL'));
  assert.ok(revsAtShift('NORMAL') < revsAtShift('SPORT'));
});

test('going back to normal gives the car as the garage sells it', () => {
  const plain = makeCar('m5_v8'), car = makeCar('m5_v8');
  for (const mode of DRIVE_MODES) car.setDriveMode(mode);
  car.setDriveMode('NORMAL');
  for (const key of ['shiftTimeMult', 'rollStiffness', 'steerResponseMult', 'exhaustLevel', 'power'] as const) assert.equal(car[key], plain[key]);
  for (const key of ['rearDrive', 'slideAngle', 'gripMult', 'steerResponse', '_springRate'] as const) assert.equal(car.chassis[key], plain.chassis[key]);
});

test('the drive mode is saved, and older saves drive in normal', () => {
  assert.equal(migrateSave({ settings: { driveMode: 'DRIFT' } }).settings.driveMode, 'DRIFT');
  assert.equal(migrateSave({ settings: { driveMode: 'LUDICROUS' } }).settings.driveMode, 'NORMAL');
  assert.equal(migrateSave({ settings: {} }).settings.driveMode, 'NORMAL');
});

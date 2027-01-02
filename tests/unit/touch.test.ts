import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateSave } from '../../src/save/saveData';
import { tiltSteer, wheelAngle } from '../../src/input/Tilt';
import { makeDefaultTouch, sanitizeTouch } from '../../src/save/touch';

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI) + 0;

test('a phone on its side steers like a wheel, whichever way round it is held', () => {
  // Top to the left, leaning back a little, then turned 20 degrees clockwise
  assert.equal(degrees(wheelAngle(0, -60, 90)), 0);
  assert.equal(degrees(wheelAngle(20, -60, 90)), 20);
  assert.equal(degrees(wheelAngle(-20, -60, 90)), -20);
  // Top to the right
  assert.equal(degrees(wheelAngle(-20, 60, 270)), 20);
  // Upright
  assert.equal(degrees(wheelAngle(90, 0, 0)), 0);
  assert.ok(wheelAngle(60, 20, 0) > 0);
  // Flat on a table there is nothing to steer with
  assert.equal(degrees(wheelAngle(0, 0, 90)), 0);
});

test('the tilt has a small dead zone and reaches full lock', () => {
  assert.equal(Math.abs(tiltSteer(0.02)), 0);
  assert.equal(tiltSteer(1), 1);
  assert.equal(tiltSteer(-1), -1);
  assert.ok(tiltSteer(0.3) > tiltSteer(0.2));
});

test('settings of the screen controls survive damage, and old saves get the usual ones', () => {
  assert.deepEqual(sanitizeTouch(undefined), makeDefaultTouch());
  const touch = sanitizeTouch({
    steering: 'ARROWS', autoGas: true, swapped: 'yes', size: 9, opacity: 0, hidden: ['horn', 'engine', 'horn'],
    landscape: { steer: [0.2, -0.1], pedals: [1], nothing: [0, 0], gears: [5, Infinity], extras: [-7, 0.5] }
  });
  assert.equal(touch.steering, 'ARROWS');
  assert.equal(touch.autoGas, true);
  assert.equal(touch.swapped, false);
  assert.deepEqual([touch.size, touch.opacity], [1.3, 0.3]);
  assert.deepEqual(touch.hidden, ['horn']);
  assert.deepEqual(touch.landscape, { steer: [0.2, -0.1], extras: [-1, 0.5] });
  assert.deepEqual(sanitizeTouch(JSON.parse(JSON.stringify(touch))), touch);
  // How sensitive the screen was is now how sensitive the steering is
  assert.deepEqual([{}, { touch: { sensitivity: 1.5 } }, { touch: { sensitivity: 1.5 }, steering: 0.8 }, { steering: 9 }, { steering: 'x' }].map((settings) => migrateSave({ settings }).settings.steering), [1, 1.5, 0.8, 2, 1]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { windowLight, windowSpots, type Glasshouse } from '../../src/cockpit/windowLight';

const HOUSE: Glasshouse = {
  foot: 1.5, brow: 2.1, pillar: 2.5, crown: 3.4, back: 4, floor: 0.25, belt: 0.95, roof: 1.4, sill: 0.75, top: 0.55, deck: { y: 0.9, z: 1.7 }
};

test('daylight in a cabin comes in through the windows, and hardly reaches the footwell', () => {
  const spots = windowSpots(HOUSE);
  const light = (x: number, y: number, z: number) => { const out = new Float32Array(6); windowLight(HOUSE, spots, x, y, z, out); return out; };
  const dash = light(0, 0.92, 1.6), feet = light(0, 0.3, 1.4), seat = light(-0.3, 0.6, 2.3);
  assert.ok(dash[1] > 0.3 && dash[1] <= 1, `the top of the dash lies in the light: ${dash[1]}`);
  assert.ok(feet[1] < dash[1] * 0.15, `the footwell is dark: ${feet[1]}`);
  assert.ok(seat[1] > feet[1] && seat[1] < dash[1], 'a seat is in between');
  // The same on both sides of the car
  const left = light(-0.4, 0.8, 2), right = light(0.4, 0.8, 2);
  assert.ok(Math.abs(left[0] - right[3]) < 1e-5 && Math.abs(left[1] - right[1]) < 1e-5);
  // Nothing comes up through the floor, where there are no windows
  assert.equal(light(0, 0.9, 2.2)[4], 0);
});

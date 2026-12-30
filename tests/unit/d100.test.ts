import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BuildingKind, D100Map, SEA_Y } from '../../src/sim/d100';
import { CityRouteController } from '../../src/sim/route';

const map = new D100Map(new Uint8Array(readFileSync(new URL('../../data/d100.bin', import.meta.url))));
const spot = { x: 0, z: 0 };

test('the D-100 runs from Tuzla to Silivri through the right places in order', () => {
  const names = map.places.map(({ name }) => name);
  assert.equal(names[0], 'Tuzla');
  assert.equal(names.at(-1), 'Silivri');
  const order = ['Pendik', 'Kartal', 'Maltepe', 'Kadıköy', 'Mecidiyeköy', 'Topkapı', 'Avcılar', 'Büyükçekmece', 'Silivri'];
  assert.deepEqual(names.filter((name) => order.includes(name)), order);
  for (let i = 1; i < map.places.length; i++) assert.ok(map.places[i].s > map.places[i - 1].s);
  assert.ok(map.places.at(-1)!.s < map.endS, 'the last place can be reached');
  assert.ok(map.endS > 110000 && map.endS < 125000);
});

test('the D-100 is a smooth line without jumps', () => {
  let before = { x: 0, z: 0 };
  map.position(-1000, before);
  let turn = map.heading(-1000);
  for (let s = -995; s < map.endS; s += 5) {
    map.position(s, spot);
    const step = Math.hypot(spot.x - before.x, spot.z - before.z);
    assert.ok(Math.abs(step - 5) < 0.12, `${step} m instead of 5 at ${s}`);
    const heading = map.heading(s);
    assert.ok(Math.abs(heading - turn) < 0.05, `turns ${heading - turn} at ${s}`);
    // The bend must be how much the heading really changes, or cars would slide off the picture of the road
    if (s % 50 === 0) assert.ok(Math.abs((map.heading(s + 2) - map.heading(s - 2)) / 4 - map.curvature(s)) < 6e-4, `bend at ${s}`);
    assert.ok(Math.abs(map.curvature(s)) < 0.009);
    assert.ok(Math.abs(map.slope(s)) < 0.075);
    before = { ...spot };
    turn = heading;
  }
});

test('the D-100 crosses the sea on its bridge, and the land beside it is dry', () => {
  const [from, to] = map.meta.bosphorus;
  const middle = (from + to) / 2;
  map.position(middle, spot);
  assert.ok(map.ground(spot.x, spot.z) < SEA_Y, 'water below');
  assert.ok(map.elevation(middle) - SEA_Y > 55, 'high above the ships');
  assert.ok(map.bridgeAt(middle));
  let below = 0;
  for (let s = 0; s < map.endS; s += 200) {
    if (map.bridgeAt(s)) continue;
    map.position(s, spot);
    if (map.elevation(s) < SEA_Y + 0.8) below++;
  }
  assert.equal(below, 0);
});

test('the D-100 has its buildings where they stand, clear of the road', () => {
  let count = 0, mosques = 0, onRoad = 0;
  for (let k = 0; k * 144 < map.endS; k++) {
    for (const box of map.buildings(k)) {
      count++;
      if (box.kind === BuildingKind.MOSQUE) mosques++;
      assert.ok(box.w > 2 && box.d > 2 && box.h > 2 && box.w < 420 && box.d < 420, JSON.stringify(box));
      map.position(k * 144 + 72, spot);
      if (Math.hypot(box.x - spot.x, box.z - spot.z) < 5) onRoad++;
    }
  }
  assert.ok(count > 80000, `${count} buildings`);
  assert.ok(mosques > 400);
  assert.equal(onRoad, 0);
  assert.ok(map.towers().length > 100);
});

test('the route follows the map and has no invented exits on it', () => {
  const route = new CityRouteController();
  const wild = route.getHeading(5000);
  route.useMap(map, map.startFrom(5));
  assert.equal(route.startS, map.places[5].s - 1200);
  for (let s = 0; s < 119000; s += 730) {
    assert.equal(route.getZoneInfo(s).zone, 'highway');
    assert.equal(route.getUpcomingExitInfo(s).inExitLaneWindow, false);
    const { minD, maxD } = route.getRoadBounds(s);
    assert.ok(maxD - minD > 14 && maxD - minD < 40);
  }
  route.useMap(null);
  assert.equal(route.getHeading(5000), wild);
  assert.equal(route.startS, 0);
});

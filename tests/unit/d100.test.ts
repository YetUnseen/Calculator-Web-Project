import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BuildingKind, D100Map, SEA_Y } from '../../src/sim/d100';
import { flowAt, newFlow } from '../../src/sim/flow';
import { CityRouteController } from '../../src/sim/route';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const map = new D100Map(file('d100'), file('streets'));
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
  const [from, to] = map.meta.bosphorus!;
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
    // The only exits are those that the map has
    const near = map.branches.some((exit) => s > exit.s - 3000 && s < exit.s + 300);
    if (!near) assert.equal(route.getUpcomingExitInfo(s).inExitLaneWindow, false);
    const { minD, maxD } = route.getRoadBounds(s);
    assert.ok(maxD - minD > 14 && maxD - minD < 40);
  }
  route.useMap(null);
  assert.equal(route.getHeading(5000), wild);
  assert.equal(route.startS, 0);
});

test('the real streets lie around the D-100, but not on it', () => {
  let length = 0, onRoad = 0, points = 0;
  const cos = { x: 0, z: 0 };
  for (let k = 0; k * 144 < map.endS; k++) {
    map.position(k * 144 + 72, spot);
    const h = map.heading(k * 144 + 72);
    cos.x = Math.cos(h);
    cos.z = Math.sin(h);
    for (const { points: list, width } of map.streetsAt(k)) {
      assert.ok(width > 2 && width < 14);
      for (let i = 0; i < list.length; i += 2) {
        const dx = list[i] - spot.x, dz = list[i + 1] - spot.z;
        const along = dx * cos.z - dz * cos.x, across = dx * cos.x + dz * cos.z;
        points++;
        assert.ok(Math.hypot(dx, dz) < 3000, `${Math.hypot(dx, dz)}`);
        if (Math.abs(along) < 20 && across > -25 && across < 9) onRoad++;
        if (i) length += Math.hypot(list[i] - list[i - 2], list[i + 1] - list[i - 1]);
      }
    }
  }
  assert.ok(length > 2.5e6, `${length} m`);
  assert.ok(onRoad < points * 0.001, `${onRoad} of ${points} points on the road`);
});

test('traffic comes in waves and follows the chosen level', () => {
  const out = newFlow();
  const loads = (level: number) => Array.from({ length: 200 }, (_, i) => flowAt(i * 500, level, 0.3, map, out).load);
  const mean = (list: number[]) => list.reduce((a, b) => a + b) / list.length;
  const levels = [0, 1, 2, 3].map(loads);
  for (let i = 1; i < 4; i++) assert.ok(mean(levels[i]) > mean(levels[i - 1]) * 1.2);
  assert.ok(Math.max(...levels[1]) > Math.min(...levels[1]) * 1.5, 'it varies along the road');
  assert.ok(flowAt(36000, 3, 0.3, map, out).pace < 0.75, 'jams at the bridge in the rush hour');
  assert.ok(flowAt(100000, 1, 0.3, map, out).pace >= 1);
});

test('no house stands in a street or on the road, and no two bridges over it overlap', () => {
  let inStreet = 0, onRoad = 0, checked = 0;
  for (let k = 0; k * 144 < map.endS; k += 5) {
    const s = k * 144 + 72;
    for (const { points, bridge } of map.streetsAt(k)) {
      if (bridge) continue;
      for (let i = 0; i < points.length; i += 2) {
        checked++;
        if (map.occupied(points[i], points[i + 1], s, 0)) inStreet++;
      }
    }
    if (map.bridgeAt(s)) continue;
    map.position(s, spot);
    const h = map.heading(s);
    for (let d = -26; d <= 10; d += 4) if (map.occupied(spot.x + Math.cos(h) * d, spot.z + Math.sin(h) * d, s, 0)) onRoad++;
  }
  assert.ok(checked > 10000);
  assert.ok(inStreet < checked * 0.002, `${inStreet} of ${checked}`);
  assert.equal(onRoad, 0);
  const { over } = map.meta;
  for (let i = 1; i < over.length; i++) assert.ok(over[i][0] > over[i - 1][0] + 1);
});

test('the edge of the road opens only where a street joins', () => {
  let open = 0;
  for (let s = 0; s < map.endS; s += 10) if (map.opening(s, 1) > 0) open++;
  const share = open / (map.endS / 10);
  assert.ok(share > 0.05 && share < 0.5, `${share}`);
});

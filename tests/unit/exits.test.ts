import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WEATHER_PRESETS } from '../../src/data/weather';
import { wide } from '../../src/core/lanes';
import { SaveFile } from '../../src/save/saveData';
import { D100Map, type Branch } from '../../src/sim/d100';
import { Drive } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController, getRawExitSlot, splitAt } from '../../src/sim/route';
import type { TransmissionMode } from '../../src/sim/types';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const d100 = new D100Map(file('d100'), file('streets')), nma = new D100Map(file('nma'), file('nma_streets'));
d100.join(nma);

/** Every exit of both roads and both ways, each once. */
const exits = new Map<string, { road: D100Map; branch: Branch }>();
for (const road of [d100, d100.carriedOn(1e9), nma, nma.carriedOn(1e9)]) {
  for (const branch of road.branches) if (!exits.has(branch.exit.id)) exits.set(branch.exit.id, { road, branch });
}

interface Trip {
  kmh: number;
  /** Where the driver starts to move over to the exit, in metres from where the roads part. */
  moves: number;
  /** The lane they then take on the ramp. */
  lane: number;
  mode?: TransmissionMode;
}

/** Drives calmly off the road by an exit and on to where the next road goes on alone. Returns whatever was touched on the way. */
function leave({ road, branch }: { road: D100Map; branch: Branch }, { kmh, moves, lane, mode = 'AUTO' }: Trip) {
  const route = new CityRouteController(), touched: string[] = [];
  let u = 0;
  const note = (what: string) => () => touched.push(`${what} at ${Math.round(u)} m, ${drive.player.d.toFixed(1)} beside the middle`);
  const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), { barrier: note('rail'), contact: note('car'), crash: note('crash') }, 5);
  drive.setWeather(WEATHER_PRESETS[0]);
  drive.trafficLevel = -1;
  route.useMap(road, branch.s - 700);
  drive.restart();
  const { player, input } = drive, from = branch.s, length = branch.map.turnings[0]?.over ? branch.map.turnings[0].to - from : 900;
  player.setTransmissionMode(mode);
  player.speed = Math.min(kmh, 70) / 3.6;
  for (let i = 0; i < 60 * 240 && player.s < from + length + 60; i++) {
    u = player.s - from;
    const onRamp = route.map === branch.map, past = !onRamp && u > 0;
    const middle = past && u > moves ? branch.split.offset(u) : 0, turned = past && u > moves ? branch.split.turned(u) : 0;
    const goal = wide(u < moves ? 5.5 : onRamp ? lane : 9.3) + middle;
    const aim = Math.max(-0.11, Math.min(0.11, (goal - player.d) * 0.035)) + turned;
    input.steer = Math.max(-1, Math.min(1, (aim - player.yawRel) * 4 + route.getCurvature(player.s + player.speed * 0.35) * 24));
    const limit = (u > 60 && u < length - 200 ? Math.min(kmh, 90) : kmh) / 3.6;
    input.throttle = player.speed < limit ? 0.7 : 0;
    input.brake = player.speed > limit + 1.5 ? 0.35 : 0;
    drive.step(1 / 60);
  }
  assert.equal(route.map, branch.map, `${branch.exit.id}: did not get to the ramp, came to ${u}`);
  assert.ok(player.s >= from + length + 60, `${branch.exit.id}: only came to ${u} of ${length}`);
  return touched;
}

test('there are exits both ways on both roads', () => {
  assert.ok(exits.size >= 14, [...exits.keys()].join());
});

for (const [id, exit] of exits) {
  test(`nobody touches anything who drives off at ${id}, early or late, slow or fast`, () => {
    for (const kmh of [60, 95, 120]) {
      for (const [moves, lane] of [[-300, 5.5], [-300, -5.5], [-60, 1.85], [0, 5.5], [40, 5.5]]) {
        const touched = leave(exit, { kmh, moves, lane });
        assert.deepEqual(touched, [], `${kmh} km/h, moves over at ${moves}, then lane ${lane}`);
      }
    }
    for (const mode of ['SEMI', 'MANUAL'] as const) assert.deepEqual(leave(exit, { kmh: 80, moves: -250, lane: 5.5, mode }), []);
  });
}

test('the car stays where it is, and points the same way, as it changes from a road to its ramp', () => {
  for (const { road, branch } of exits.values()) {
    const { split, map, s } = branch, v = split.settled + 1, spot = { u: 0, d: 0 }, a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
    for (const d of [8, 10.2, 13]) {
      const turned = split.toRamp(v, d, spot), h = road.heading(s + v), g = map.heading(s + spot.u);
      road.position(s + v, a);
      map.position(s + spot.u, b);
      const apart = Math.hypot(a.x + Math.cos(h) * d - b.x - Math.cos(g) * spot.d, a.z + Math.sin(h) * d - b.z - Math.sin(g) * spot.d);
      assert.ok(apart < 0.05, `${branch.exit.id}: jumps ${apart} m`);
      assert.ok(Math.abs(g - h - turned) < 0.01, `${branch.exit.id}: turns ${g - h - turned}`);
      const high = road.elevation(s + v) - Math.tan(road.tilt(s + v)) * d, now = map.elevation(s + spot.u) - Math.tan(map.tilt(s + spot.u)) * spot.d;
      assert.ok(Math.abs(high - now) < 0.06, `${branch.exit.id}: steps ${now - high} m`);
    }
  }
});

test('where a ramp leaves the other highway nothing is in the way either', () => {
  for (const slot of [0, 1, 2, 5]) {
    const route = new CityRouteController(), touched: number[] = [], exit = getRawExitSlot(slot), from = exit.exitS + 40, split = splitAt(exit);
    const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), { barrier: () => touched.push(drive.player.s - from) }, 5);
    drive.setWeather(WEATHER_PRESETS[0]);
    drive.trafficLevel = -1;
    drive.restart();
    const { player, input } = drive;
    player.s = from - 500;
    player.speed = 22;
    for (let i = 0; i < 60 * 60 && player.s < from + 500; i++) {
      const u = player.s - from, past = !route.activeVisit && u > 0;
      const aim = Math.max(-0.11, Math.min(0.11, (wide(u < -300 || route.activeVisit ? 5.5 : 9.3) + (past ? split.offset(u) : 0) - player.d) * 0.035)) + (past ? split.turned(u) : 0);
      input.steer = Math.max(-1, Math.min(1, (aim - player.yawRel) * 4 + route.getCurvature(player.s + player.speed * 0.35) * 24));
      input.throttle = player.speed < 23 ? 0.7 : 0;
      drive.step(1 / 60);
    }
    assert.ok(route.activeVisit, `did not leave at exit ${slot}`);
    assert.deepEqual(touched, []);
  }
});

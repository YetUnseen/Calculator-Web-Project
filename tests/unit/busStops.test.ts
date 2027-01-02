import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wide } from '../../src/core/lanes';
import { BUS_LINES, lineOf } from '../../src/data/buses';
import { BAY, BAY_D, besideIsland, BUS_STOPS, ISLAND_D, ISLAND_HALF, KERB, nextStop, PLATFORM, PLATFORM_DEPTH, stopNear } from '../../src/sim/busStops';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { SHOULDER } from '../../src/sim/traffic';
import { WEATHER_PRESETS } from '../../src/data/weather';
import { crowd } from './crowd';

test('every stop has room beside the real road, and every line has stops of its own', () => {
  const { route } = crowd({ level: 0, seed: 1 }), map = route.map!, features = new RoadFeatures(route);
  const p = { x: 0, z: 0 };
  BUS_STOPS.forEach(({ name, s }, i) => {
    assert.ok(!i || s - BUS_STOPS[i - 1].s > BAY.to - BAY.from + 100, `${name} is too close to the one before`);
    for (let at = s + BAY.from; at <= s + BAY.to; at += 5) {
      assert.ok(!map.bridgeAt(at) && !map.tunnelAt(at), `${name} is on a bridge`);
      assert.equal(stopNear(at)?.name, name);
      const { maxD } = route.getRoadBounds(at);
      const out = Math.max(maxD, Math.abs(at - s) < PLATFORM ? wide(KERB + PLATFORM_DEPTH) : 0);
      map.position(at, p);
      const turn = map.heading(at);
      assert.ok(!map.occupied(p.x + Math.cos(turn) * out, p.z + Math.sin(turn) * out, at, 0), `a house stands in ${name}`);
    }
    for (const [at, , width] of map.meta.over) assert.ok(Math.abs(at - s) > PLATFORM + width / 2, `a bridge crosses ${name}`);
    for (let seed = 1; seed < 20; seed++) {
      route.radars = { seed, shared: false };
      assert.ok(new RoadFeatures(route).getRadarInfo(s + BAY.from - 40).radarS > s + BAY.to, `a speed trap stands in the side road of ${name}`);
    }
    const radar = features.getRadarInfo(s + BAY.from - 40).radarS, hazard = features.getShoulderHazardInfo(s + BAY.from - 40).hazardS;
    assert.ok(radar > s + BAY.to && hazard > s + BAY.to, `something stands in the side road of ${name}`);
  });
  for (const { id, line, start, end } of BUS_LINES) {
    const own = BUS_STOPS.filter((stop) => stop.lines.includes(line));
    assert.ok(own.length > 4 && own.every(({ s }) => s >= start - 100 && s < end + 200), line);
    assert.equal(nextStop(id, 0), own[0]);
  }
  assert.equal(nextStop('bus', 0), null);
});

test('a bus calls at every stop of its line, lets people on, and drives on; nobody else uses the side road', () => {
  const weather = WEATHER_PRESETS[0], quiet = { horn: false, highBeams: false, signal: 0 } as const;
  for (const [type, level, start] of [['city_bus', 1, 12700], ['red_bus', 0, 12700], ['double_bus', 1, 26900], ['west_bus', 2, 52000], ['long_bus', 1, 40000]] as const) {
    const { traffic, player } = crowd({ level, seed: 5, start });
    for (let i = traffic.vehicles.length - 1; i >= 0; i--) if (Math.abs(traffic.vehicles[i].s - start - 40) < 30) traffic.removeNPCAt(i);
    const bus = traffic.createNPC(start + 40, 2, 20, type), line = lineOf(type)!.line;
    const plan = BUS_STOPS.filter((stop) => stop.lines.includes(line) && stop.s + BAY.from > start + 70).slice(0, 2).map(({ name }) => name);
    const seen: string[] = [];
    let stood = 0;
    for (let i = 0; i < 60 * 420 && !(seen.length === 2 && bus.lane === 3); i++) {
      // The player keeps it company, far over on the left
      player.s = bus.s - 20;
      player.speed = bus.v;
      player.d = wide(-5.55);
      traffic.step(1 / 60, player, weather, quiet);
      for (const npc of traffic.vehicles) {
        const stop = stopNear(npc.s), ds = stop ? npc.s - stop.s : 0;
        if (!stop || npc.d < ISLAND_D || ds < BAY.island[0] || ds > BAY.island[1]) continue;
        assert.ok(stop.lines.includes(lineOf(npc.typeKey)?.line ?? ''), `a ${npc.typeKey} drove through the stop ${stop.name}`);
        assert.ok(Math.abs(npc.d - BAY_D) < 0.8, `a bus touches the island or the platform of ${stop.name}`);
      }
      stood = bus.v < 0.1 && bus.lane === SHOULDER ? stood + 1 / 60 : 0;
      const at = stopNear(bus.s);
      if (at && stood > 6 && Math.abs(bus.s - at.s) < PLATFORM && seen[seen.length - 1] !== at.name) seen.push(at.name);
    }
    assert.deepEqual(seen, plan, `${type}: ${traffic.vehicles.includes(bus)} ${Math.round(bus.s)}`);
    assert.equal(bus.lane, 3);
    assert.ok(traffic.stats.npcCollisions < 4, `${traffic.stats.npcCollisions} bumps`);
  }
});

test('a car cannot drive through the island or onto the platform', () => {
  const stop = BUS_STOPS[10], half = 0.94;
  for (let d = 4; d < 16; d += 0.25) {
    const bounds = { minD: -9, maxD: 14.4 };
    besideIsland(bounds, stop, stop.s, d, half);
    assert.ok(bounds.maxD <= ISLAND_D - ISLAND_HALF - half + 1e-9 || bounds.minD >= ISLAND_D + ISLAND_HALF + half - 1e-9);
    assert.ok(bounds.maxD - bounds.minD > 1 && bounds.maxD + half < wide(KERB) + 1e-9);
  }
  // Nobody is thrown aside at its ends: the limits come closer bit by bit
  for (let ds = BAY.from, before = 0; ds < 0; ds += 0.5) {
    const bounds = { minD: -99, maxD: 99 };
    besideIsland(bounds, stop, stop.s + ds, ISLAND_D, half);
    const pushed = Math.max(0, ISLAND_D - bounds.maxD);
    assert.ok(pushed - before < 0.1, `${pushed - before} at ${ds}`);
    before = pushed;
  }
});

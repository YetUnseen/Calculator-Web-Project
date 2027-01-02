import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SaveFile } from '../../src/save/saveData';
import { D100Map } from '../../src/sim/d100';
import { Drive } from '../../src/sim/Drive';
import { Dashboard } from '../../src/ui/Dashboard';
import { HighwayEconomy } from '../../src/sim/economy';
import { RADAR_CHANCES, RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const d100 = new D100Map(file('d100'), file('streets')), link = new D100Map(file('nma'), file('nma_streets'));
d100.join(link);

/** All the speed traps on a road, for one drive. */
function traps(map: D100Map | null, seed: number, shared = false, from = map?.startS ?? 0, to = map?.endS ?? 30000) {
  const route = new CityRouteController();
  route.radars = { seed, shared };
  route.useMap(map, from);
  const features = new RoadFeatures(route);
  return features.radarSites(from, to).filter(({ trap }) => trap).map(({ s }) => s);
}

test('some drives have no speed traps, and on the motorway that is more often so', () => {
  const drives = 400, none = { d100: 0, motorway: 0, coast: 0 }, seen = new Set<number>();
  for (let seed = 1; seed <= drives; seed++) {
    const there = traps(d100, seed * 7919);
    seen.add(there.length);
    if (!there.length) none.d100++;
    if (!traps(link, seed * 7919).length) none.motorway++;
    if (!traps(null, seed * 7919).length) none.coast++;
  }
  for (const road of ['d100', 'motorway', 'coast'] as const) {
    const share = none[road] / drives, wanted = RADAR_CHANCES[road].none;
    assert.ok(Math.abs(share - wanted) < 0.08, `${share} of the drives on ${road} have none instead of ${wanted}`);
  }
  assert.ok(none.motorway > none.d100 * 1.5);
  assert.ok(seen.size > 10, `only ${seen.size} different numbers of them`);
});

test('they stand at other places every time, and where they may', () => {
  const places = new Set<number>();
  for (let seed = 1; seed <= 60; seed++) {
    for (const map of [d100, link]) {
      const there = traps(map, seed * 104729);
      there.forEach((s, i) => {
        if (i) assert.ok(s - there[i - 1] > 600, `two within ${s - there[i - 1]} m`);
        assert.ok(!map.bridgeAt(s) && !map.meta.tunnels.some(([a, b]) => s > a && s < b), `one on a bridge or in a tunnel at ${s}`);
        places.add(Math.round(s / 50));
      });
    }
  }
  assert.ok(places.size > 500, `only ${places.size} places`);
});

test('without any the speed limit is still known, and nobody waits for one', () => {
  const seed = Array.from({ length: 200 }, (_, i) => i + 1).find((n) => !traps(link, n).length)!;
  const route = new CityRouteController();
  route.radars = { seed, shared: false };
  route.useMap(link, link.startS);
  const features = new RoadFeatures(route);
  for (let s = link.startS; s < link.endS; s += 400) {
    const { radarS, distToRadar, limitKmh } = features.getRadarInfo(s);
    assert.ok(radarS === Infinity && distToRadar === Infinity);
    assert.ok(limitKmh >= 40 && limitKmh <= 140, `${limitKmh} at ${s}`);
  }
});

test('the next lap has others, but in a room everyone has the same on every lap', () => {
  const back = d100.carriedOn(d100.endS), again = back.carriedOn(back.endS);
  const lap = (map: D100Map, seed: number, shared: boolean) => {
    const shift = map.shift(false, 1);
    return traps(map, seed, shared, 20000 + shift, 70000 + shift).map((s) => Math.round(s - shift));
  };
  assert.ok(Number.isFinite(again.shift(false, 1)) && again.shift(false, 1) > 1000);
  let others = 0;
  for (let seed = 1; seed <= 20; seed++) {
    assert.deepEqual(lap(again, seed, true), lap(d100, seed, true));
    if (JSON.stringify(lap(again, seed, false)) !== JSON.stringify(lap(d100, seed, false))) others++;
  }
  assert.ok(others >= 15, `only ${others} of 20 laps differ`);
});

test('every new drive rolls them anew, and the roads drawn have the same', () => {
  const route = new CityRouteController();
  route.useMap(d100, 0);
  const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)));
  const seeds = new Set<number>();
  for (let i = 0; i < 10; i++) {
    drive.restart();
    seeds.add(route.radars.seed);
    const drawn = new RoadFeatures(route.fork(null));
    assert.deepEqual(drawn.radarSites(0, 80000), drive.features.radarSites(0, 80000));
  }
  assert.ok(seeds.size > 8);
  drive.roomRadars = 4711;
  drive.restart();
  assert.deepEqual(route.radars, { seed: 4711, shared: true });
});

test('a speed trap fines once, and only whoever is too fast', () => {
  const seed = Array.from({ length: 200 }, (_, i) => i + 1).find((n) => traps(d100, n).length > 5)!;
  const route = new CityRouteController(), fines: number[] = [];
  route.useMap(d100, 0);
  let passed = 0;
  const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), { radarFine: ({ s }) => fines.push(s), radarPass: () => passed++ });
  drive.roomRadars = seed;
  drive.restart();
  const there = drive.features.radarSites(0, 40000).filter(({ trap }) => trap), { player } = drive;
  for (const [i, { s, limitKmh }] of there.entries()) {
    player.speed = (limitKmh + (i % 2 ? 40 : -5)) / 3.6;
    for (let at = s - 30; at < s + 30; at += 1.5) {
      player.s = at + 1.5;
      drive._checkRadars(at);
    }
  }
  assert.deepEqual(fines, there.filter((_, i) => i % 2).map(({ s }) => s));
  assert.equal(passed, Math.ceil(there.length / 2));
});

test('nothing tells of a speed trap before it flashes', () => {
  const seed = Array.from({ length: 200 }, (_, i) => i + 1).find((n) => traps(d100, n).length > 5)!;
  const route = new CityRouteController(), heard: string[] = [];
  route.useMap(d100, 0);
  const listener = new Proxy({}, { get: (_, name) => () => heard.push(String(name)) });
  const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), listener);
  drive.roomRadars = seed;
  drive.restart();
  const [trap] = drive.features.radarSites(2000, 40000).filter((site) => site.trap), { player } = drive, dashboard = new Dashboard(drive, drive.economy);
  player.ignition = 'ON';
  const readings = (s: number) => {
    drive.traffic.vehicles.length = 0;
    player.s = s;
    player.speed = (trap.limitKmh + 40) / 3.6;
    drive.step(1 / 60);
    dashboard.refresh();
    const { limit, speeding, fineText, nav: { caution } } = dashboard;
    return { limit, speeding, fineText, caution: /camera|radar/i.test(caution) };
  };
  for (let s = trap.s - 600; s < trap.s - 2; s += 1.5) assert.deepEqual(readings(s), { limit: trap.limitKmh, speeding: true, fineText: '', caution: false });
  assert.deepEqual(heard.filter((name) => /radar|fine/i.test(name)), []);
  for (let s = trap.s - 1.25; s < trap.s + 2; s += 0.5) readings(s);
  assert.deepEqual(heard.filter((name) => /radar|fine/i.test(name)), ['radarFine']);
});

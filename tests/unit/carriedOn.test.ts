import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { wide } from '../../src/core/lanes';
import { D100Map, type Way } from '../../src/sim/d100';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const d100 = new D100Map(file('d100'), file('streets')), nma = new D100Map(file('nma'), file('nma_streets'));
d100.join(nma);

/** The road after each turning, one after the other. */
function drive(from: D100Map, turnings: number) {
  const roads: D100Map[] = [from];
  for (let i = 0; i < turnings; i++) {
    const last = roads[i], on = last.carriedOn(1e9);
    assert.notEqual(on, last);
    roads.push(on);
  }
  return roads;
}

const round = drive(d100, 3), motorway = drive(nma, 3);
const turned = [...round.slice(1), ...motorway.slice(1)];

test('each road leads back to the other end, and the way back from the motorway to the D-100', () => {
  const name = (road: D100Map) => { const { raw, way } = road.where(1e9); return `${raw.motorway ? 'O-7' : 'D-100'}${way}`; };
  assert.deepEqual(round.map(name), ['D-1001', 'D-100-1', 'D-1001', 'D-100-1']);
  assert.deepEqual(motorway.map(name), ['O-71', 'O-7-1', 'D-1001', 'D-100-1']);
  const way = (road: D100Map) => { const { to } = road.turnings[0]; return road.places.filter(({ s }) => s > to).map(({ name: place }) => place); };
  assert.deepEqual(way(round[1]), d100.places.map(({ name: place }) => place).reverse());
  assert.deepEqual(way(round[2]), d100.places.map(({ name: place }) => place));
  assert.deepEqual(way(motorway[1]), nma.places.map(({ name: place }) => place).reverse());
  assert.equal(way(motorway[2])[0], 'Pendik');
  // And from there the motorway can be taken again
  assert.ok(round[2].branch && !round[1].branch);
  assert.ok(round[2].branch!.map.carriedOn(1e9).turnings.length === 1);
});

test('the line never jumps, and bends no more than a car can follow', () => {
  const p = { x: 0, z: 0 }, before = { x: 0, z: 0 };
  for (const road of turned) {
    const [{ from, to }] = road.turnings;
    road.position(from - 800, before);
    let turn = road.heading(from - 800), height = road.elevation(from - 800);
    for (let s = from - 796; s < to + 800; s += 4) {
      road.position(s, p);
      const step = Math.hypot(p.x - before.x, p.z - before.z), heading = road.heading(s), y = road.elevation(s);
      // On the other side the metres of a bend are a little longer or shorter than the survey's
      assert.ok(Math.abs(step - 4) < 0.25, `${step} m instead of 4 at ${s - from}`);
      assert.ok(Math.abs(heading - turn) < 0.06, `turns ${heading - turn} at ${s - from}`);
      assert.ok(Math.abs(heading - turn - road.curvature(s) * 4) < (Math.min(Math.abs(s - from), Math.abs(s - to)) < 6 ? 0.012 : 0.004), `bend ${road.curvature(s)} but turns ${heading - turn} at ${s - from}`);
      assert.ok(Math.abs(road.curvature(s)) < 1 / 80, `bend at ${s - from}`);
      assert.ok(Math.abs(y - height) < 0.32, `rises ${y - height} at ${s - from}`);
      assert.ok(Math.abs(road.slope(s) - (y - height) / 4) < 0.02);
      // The direction is the one in which it goes
      assert.ok(Math.hypot(p.x - before.x - Math.sin(heading) * 4, p.z - before.z + Math.cos(heading) * 4) < 0.3);
      Object.assign(before, p);
      turn = heading;
      height = y;
    }
  }
});

test('the way back takes up the same ground as the way there', () => {
  const back = round[1], p = { x: 0, z: 0 }, q = { x: 0, z: 0 };
  const at = back.shift(false, -1), right = wide(9.55 + 0.75), left = wide(-25.9);
  for (let s = 2000; s < 115000; s += 700) {
    d100.position(s, p);
    back.position(at - s, q);
    const h = d100.heading(s), g = back.heading(at - s);
    const edge = (o: typeof p, turn: number, d: number) => [o.x + Math.cos(turn) * d, o.z + Math.sin(turn) * d];
    for (const [a, b] of [[edge(p, h, right), edge(q, g, left)], [edge(p, h, left), edge(q, g, right)]]) {
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01, `edges ${Math.hypot(a[0] - b[0], a[1] - b[1])} m apart at ${s}`);
    }
    assert.equal(back.limitAt(at - s), d100.limitAt(s));
    assert.equal(!!back.bridgeAt(at - s), !!d100.bridgeAt(s));
    assert.equal(!!back.tunnelAt(at - s), !!d100.tunnelAt(s));
    const block = Math.floor(s / 144);
    assert.deepEqual(back.buildings(at / 144 - 1 - block), d100.buildings(block));
  }
  assert.equal(back.stops.length, 0);
  assert.ok(round[2].stops.length > 45);
});

test('the way out and its copy on the next lap are the same', () => {
  const lap = round[2], at = lap.shift(false, 1), p = { x: 0, z: 0 }, q = { x: 0, z: 0 };
  assert.equal(at % 144, 0);
  for (let s = 1000; s < 115000; s += 900) {
    d100.position(s, p);
    lap.position(s + at, q);
    assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 1e-6);
    const turn = (lap.heading(s + at) - d100.heading(s)) / (Math.PI * 2);
    assert.ok(Math.abs(turn - Math.round(turn)) < 1e-9);
  }
  for (const [way, road] of [[1, round[2]], [-1, round[3]], [-1, motorway[3]]] as [Way, D100Map][]) assert.ok(Number.isFinite(road.shift(false, way)));
  assert.ok(Number.isNaN(round[2].shift(true, 1)));
});

test('no house stands on a turning', () => {
  const p = { x: 0, z: 0 };
  for (const road of [...turned, motorway[1].branch!.map]) {
    const [{ from, to }] = road.turnings;
    for (const map of [road, ...road.scenery.map((each) => each.map)]) {
      for (let s = from - 100; s < to + 100; s += 8) {
        road.position(s, p);
        const h = road.heading(s);
        for (let d = -9; d <= 10; d += 3) assert.ok(!map.occupied(p.x + Math.cos(h) * d, p.z + Math.sin(h) * d, s, 0), `a house ${s - from} m into the turning`);
      }
    }
  }
});

test('beyond the end of a road there is still land with houses', () => {
  for (const road of turned) if (!road.turnings[0].joins) {
    const first = road.turnings[0].from / 144;
    let count = 0;
    for (let k = first; k < first + 6; k++) count += road.streetsAt(k).length;
    assert.ok(count > 0);
  }
});

test('a driver gets round every turning, one after the other, and can take the motorway again', async () => {
  const { CityRouteController } = await import('../../src/sim/route');
  const route = new CityRouteController();
  route.useMap(d100, 115000);
  assert.equal(route.map!.turnings.length, 1, 'known in time');
  const bounds = {} as never as ReturnType<typeof route.getRoadBounds>;
  const seen: string[] = [];
  for (let s = 115000; s < 340000; s += 10) {
    route.checkExitCommit(s, 0);
    const { raw, way, turn } = route.map!.where(s), name = turn ? `to ${turn.towards}` : `${raw.motorway ? 'O-7' : 'D-100'} ${way}`;
    if (seen.at(-1) !== name) seen.push(name);
    const b = route.getRoadBounds(s, bounds);
    assert.ok(b.shoulderRightD - b.shoulderLeftD > 12, `only ${b.shoulderRightD - b.shoulderLeftD} m wide at ${s}`);
    assert.equal(route.getZoneInfo(s).zone === 'ramp_in', !!turn);
  }
  assert.deepEqual(seen.slice(0, 5), ['D-100 1', 'to Tuzla', 'D-100 -1', 'to Silivri', 'D-100 1']);
  // The exit after Güzelyalı on the second time round
  const lap = route.map!, exit = lap.branch!.s;
  assert.ok(exit > 232000);
  route.useMap(lap, exit - 900);
  for (let s = exit - 900; s < exit + 400; s += 2) route.checkExitCommit(s, 16);
  assert.equal(route.map!.motorway, true);
  assert.equal(route.roadAt(exit + 400), 0);
  // ... to its end, back, and on to the D-100
  const names: string[] = [];
  for (let s = exit + 400; s < exit + 400 + 2 * 142000 + 9000; s += 10) {
    route.checkExitCommit(s, 0);
    const { raw, way, turn } = route.map!.where(s), name = turn ? `to ${turn.towards}` : `${raw.motorway ? 'O-7' : 'D-100'} ${way}`;
    if (names.at(-1) !== name) names.push(name);
  }
  assert.deepEqual(names, ['O-7 1', 'to İstanbul', 'O-7 -1', 'to İstanbul', 'D-100 1']);
});

test('a car that is steered gets round each turning in traffic, and the traffic does too', async () => {
  const { CityRouteController } = await import('../../src/sim/route');
  const { Drive } = await import('../../src/sim/Drive');
  const { RoadFeatures } = await import('../../src/sim/roadFeatures');
  const { HighwayEconomy } = await import('../../src/sim/economy');
  const { SaveFile } = await import('../../src/save/saveData');
  const { WEATHER_PRESETS } = await import('../../src/data/weather');
  const { STEP } = await import('./helpers');
  for (const [first, from, towards] of [[d100, round[1].turnings[0].from, 'Tuzla'], [d100, round[2].turnings[0].from, 'Silivri'], [nma, motorway[1].turnings[0].from, 'İstanbul'], [nma, motorway[2].turnings[0].from, 'İstanbul'], [nma, motorway[1].branch!.s, 'Akyazı']] as const) {
    const exit = towards === 'Akyazı';
    const route = new CityRouteController(), said: string[] = [];
    const drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), { turning: (event) => said.push(event.towards), link: ({ city }) => said.push(city.name) }, 5);
    drive.setWeather(WEATHER_PRESETS[0]);
    drive.trafficLevel = 1;
    route.useMap(first, from - 900);
    drive.restart();
    const { player, input, traffic } = drive;
    player.speed = 20;
    let time = 0, slow = 0, seen = 0;
    while (player.s < from + 1700 && time < 400) {
      // In the second lane from the right, behind whoever is there
      const ahead = traffic.vehicles.filter((npc) => npc.s > player.s && Math.abs(npc.d - player.d) < 2.2).reduce((gap, npc) => Math.min(gap, npc.s - player.s - 8), 200);
      const limit = Math.min((route.map!.limitAt(player.s + 60) + 12) / 3.6, 4 + ahead * 0.5), lane = exit && player.s > from - 300 && player.s < from + 60 ? wide(9.3) : wide(1.85);
      input.throttle = player.speed < limit ? 0.7 : 0;
      input.brake = player.speed > limit + 1.5 ? Math.min(1, (player.speed - limit) * 0.15) : 0;
      input.steer = Math.max(-1, Math.min(1, (lane - player.d) * 0.16 - player.yawRel * 2.4 + route.getCurvature(player.s + player.speed * 0.4) * 30));
      drive.step(STEP);
      time += STEP;
      assert.equal(player.crashed, false, `crashed ${player.s - from} m after the turning to ${towards} began`);
      for (const npc of traffic.vehicles) if (route.map!.turnAt(npc.s)) { seen++; if (npc.v < 3) slow++; }
    }
    assert.ok(player.s > from + 1700, `only ${player.s - from} m after ${time} s`);
    assert.ok(Math.abs(player.d) < 10);
    assert.deepEqual(said, [towards]);
    assert.ok(seen > 1000 && slow < seen * 0.1, `${slow} of ${seen} stand in the bend`);
  }
});

test('no speed trap and no broken-down car stands at the exit, whichever of the two roads one is on', async () => {
  const { CityRouteController } = await import('../../src/sim/route');
  const { RoadFeatures } = await import('../../src/sim/roadFeatures');
  for (const on of [d100, round[2], motorway[1]]) {
    const exit = on.branch!.s;
    for (const map of [on, on.branch!.map]) {
      const route = new CityRouteController();
      route.useMap(map, exit - 900);
      for (let seed = 0; seed < 25; seed++) {
        route.radars = { seed, shared: false };
        const features = new RoadFeatures(route);
        const trap = features.getRadarInfo(exit - 340), car = features.getShoulderHazardInfo(exit - 340);
        assert.ok(trap.radarS > exit + 430, `a trap ${trap.radarS - exit} m from the exit`);
        assert.ok(car.hazardS > exit + 430, `a car ${car.hazardS - exit} m from the exit`);
      }
    }
  }
});

test('on the way back from Akyazı the exit at Kurtköy leads over the motorway and to Akyazı again', () => {
  const back = motorway[1], { map, s: exit } = back.branch!, [turn] = map.turnings;
  assert.ok(turn.over && turn.joins && turn.towards === 'Akyazı' && turn.from === exit);
  const ahead = back.places.filter(({ s }) => s > exit).map(({ name }) => name);
  assert.deepEqual(ahead, ['Sabiha Gökçen']);
  assert.ok(back.places.some(({ name, s }) => name === 'Kurtköy' && exit - s > 300 && exit - s < 700));
  // Up to the exit both are the same road, and after the turning it is the way there
  for (const s of [exit - 3000, exit - 50]) assert.deepEqual(map.position(s, { x: 0, z: 0 }), back.position(s, { x: 0, z: 0 }));
  assert.deepEqual(map.places.filter(({ s }) => s > turn.to).map(({ name }) => name), nma.places.slice(1).map(({ name }) => name));
  const end = map.where(turn.to + 100);
  assert.equal(end.way, 1);
  assert.equal(end.raw, nma);
  const p = { x: 0, z: 0 }, before = { x: 0, z: 0 };
  map.position(exit - 400, before);
  let heading = map.heading(exit - 400), y = map.elevation(exit - 400);
  for (let s = exit - 396; s < turn.to + 400; s += 4) {
    map.position(s, p);
    const turned = map.heading(s) - heading, risen = map.elevation(s) - y;
    assert.ok(Math.abs(Math.hypot(p.x - before.x, p.z - before.z) - 4) < 0.25);
    assert.ok(Math.abs(turned) < 0.05 && Math.abs(risen) < 0.26, `turns ${turned}, rises ${risen} at ${s - exit}`);
    assert.ok(Math.abs(map.slope(s) - risen / 4) < 0.02, `slope ${map.slope(s)}, rises ${risen / 4} at ${s - exit}`);
    Object.assign(before, p);
    heading += turned;
    y += risen;
  }
  // High enough over the road below
  let met = 0;
  for (let s = turn.from + 340; s < turn.from + 510; s += 2) {
    map.position(s, p);
    if (!map.inRoad(p.x, p.z, s)) continue;
    met++;
    assert.ok(map.bridgeAt(s));
    assert.ok(map.elevation(s) - nma.elevation(15881) > 7.2, `only ${map.elevation(s) - nma.elevation(15881)} m over it`);
  }
  assert.ok(met > 15);
  // ... and round and round
  const again = map.carriedOn(1e9);
  assert.ok(again.branch!.map.turnings[0].over);
});

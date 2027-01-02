import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { wide } from '../../src/core/lanes';
import { WEATHER_PRESETS } from '../../src/data/weather';
import { SaveFile } from '../../src/save/saveData';
import { D100Map } from '../../src/sim/d100';
import { Drive, type DriveEvents } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import { BARRIER, BARRIER_COST, besideGate, ISLANDS_D, TOLL_GATES, tollBetween } from '../../src/sim/tolls';
import { STEP } from './helpers';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const d100 = new D100Map(file('d100'), file('streets')), nma = new D100Map(file('nma'), file('nma_streets'));
d100.join(nma);
const back = nma.carriedOn(1e9);

test('the plazas stand where the road is straight and free, in the middle of a stretch, both ways', () => {
  for (const map of [nma, back]) for (const gate of map.tolls) {
    assert.equal(((gate.s % 144) + 144) % 144, 72);
    for (let s = gate.s - 190; s < gate.s + 60; s += 5) {
      assert.ok(Math.abs(map.curvature(s)) < 1 / 1400, `bends at ${s - gate.s}`);
      assert.ok(Math.abs(map.slope(s)) < 0.03, `slope ${map.slope(s)} at ${s - gate.s}`);
      assert.ok(!map.bridgeAt(s) && !map.tunnelAt(s));
      assert.ok(Math.abs(s - gate.s) > 60 || !map.opening(s, 1), `a street joins at ${s - gate.s}`);
      assert.ok(!map.meta.over.some(([at]) => Math.abs(at - gate.s) < 60));
    }
    assert.equal(map.limitAt(gate.s - 20), 40);
    assert.equal(map.limitAt(gate.s - 300), 80);
    assert.ok(map.limitAt(gate.s - 560) > 80 && map.limitAt(gate.s + 60) > 80);
  }
  assert.deepEqual(nma.tolls.map(({ name, entry }) => [name, entry]), [['Kurnaköy', true], ['Akyazı', false]]);
  assert.deepEqual(back.tolls.filter(({ s }) => s > back.turnings[0].to).map(({ name, entry }) => [name, entry]), [['Akyazı', true], ['Kurnaköy', false]]);
});

test('the whole way costs 600, and part of it less', () => {
  const [a, b] = TOLL_GATES;
  assert.equal(tollBetween(a.s, b.s), 600);
  assert.equal(tollBetween(b.s, a.s), 600);
  assert.ok(tollBetween(86514, b.s) > 250 && tollBetween(86514, b.s) < 320);
});

test('between the islands there is room for every lane, and nowhere else', () => {
  for (const lane of [-5.55, -1.85, 1.85, 5.55].map(wide)) for (const half of [0.95, 1.3]) {
    const bounds = { minD: -9.5, maxD: 10.6 };
    besideGate(bounds, TOLL_GATES[0], TOLL_GATES[0].s, lane, half);
    assert.ok(bounds.minD <= lane - 0.2 && bounds.maxD >= lane + 0.2, `${half * 2} m wide: ${bounds.minD} to ${bounds.maxD} at ${lane}`);
    assert.ok(!ISLANDS_D.some((d) => bounds.minD < d && bounds.maxD > d));
  }
});

function start(map: D100Map, s: number, bank: number, traffic: number) {
  const route = new CityRouteController(), tolls: DriveEvents['toll'][] = [], scrapes: number[] = [];
  const economy = new HighwayEconomy(new SaveFile(null));
  economy.state.bank = bank;
  const drive = new Drive(route, new RoadFeatures(route), economy, { toll: (event) => tolls.push(event), barrier: () => scrapes.push(drive.player.s) }, 5);
  drive.setWeather(WEATHER_PRESETS[0]);
  drive.trafficLevel = traffic;
  route.useMap(map, s);
  drive.restart();
  return { route, drive, tolls, scrapes, economy };
}

/** Drives through the gate ahead, at most so fast. */
function through({ route, drive }: ReturnType<typeof start>, to: number, kmh: number, seconds: number) {
  const { player, input, traffic } = drive, lane = wide(1.85);
  let time = 0;
  for (; player.s < to && time < seconds; time += STEP) {
    const ahead = traffic.vehicles.filter((npc) => npc.s > player.s && Math.abs(npc.d - player.d) < 2.2).reduce((gap, npc) => Math.min(gap, npc.s - player.s - 8), 200);
    const limit = Math.min(Math.min(route.map!.limitAt(player.s + player.speed * 2.5), kmh) / 3.6, 3 + ahead * 0.45);
    input.throttle = player.speed < limit ? 0.7 : 0;
    input.brake = player.speed > limit + 1 ? Math.min(1, (player.speed - limit) * 0.15) : 0;
    input.steer = Math.max(-1, Math.min(1, (lane - player.d) * 0.16 - player.yawRel * 2.4 + route.getCurvature(player.s + player.speed * 0.4) * 30));
    drive.step(STEP);
  }
  return time;
}

test('a driver pays on leaving the toll road, and traffic goes through too', () => {
  for (const [map, gates, traffic] of [[nma, nma.tolls, 1], [back, back.tolls.slice(-2), 2]] as const) for (const gate of gates) {
    const run = start(map, gate.s - 900, 5000, traffic), { drive, tolls, scrapes, economy } = run, before = economy.state.bank;
    drive.player.speed = 18;
    const time = through(run, gate.s + 250, 130, 400);
    assert.ok(drive.player.s >= gate.s + 250, `only ${drive.player.s - gate.s} m after ${time} s`);
    assert.equal(tolls.length, 1);
    assert.equal(tolls[0].entry, gate.entry);
    assert.equal(tolls[0].broken, 0);
    assert.equal(scrapes.length, 0);
    assert.equal(drive.player.damage, 0);
    if (gate.entry) assert.equal(tolls[0].due, 0);
    else assert.ok(tolls[0].paid === tolls[0].due && Math.abs(before + economy.sessionEarned - tolls[0].paid - economy.state.bank) < 0.01);
    // Nobody stands in an island
    for (const npc of drive.traffic.vehicles) if (Math.abs(npc.s - gate.s) < 15) assert.ok(ISLANDS_D.every((d) => Math.abs(npc.d - d) > npc.width / 2 + 0.2), `${npc.typeKey} at ${npc.d}`);
  }
});

test('from one gate to the other it is the full price, once', () => {
  const [a, b] = nma.tolls, run = start(nma, a.s - 300, 5000, 4), { drive, tolls } = run;
  drive.player.speed = 11;
  through(run, a.s + 100, 130, 60);
  // ... and there at once
  drive.player.s = b.s - 300;
  drive.player.speed = 11;
  through(run, b.s + 100, 130, 60);
  assert.deepEqual(tolls.map(({ name, due, paid }) => [name, due, paid]), [['Kurnaköy', 0, 0], ['Akyazı', 600, 600]]);
});

test('whoever turns round on the toll road pays for both ways', () => {
  const [a] = nma.tolls, { s, map, split } = nma.branches.find(({ exit }) => exit.id === 'korfez')!, run = start(nma, a.s - 300, 5000, 4), { drive, route, tolls } = run;
  drive.player.speed = 11;
  through(run, a.s + 100, 130, 60);
  drive.player.s = s + split.settled + 2;
  drive.player.d = wide(9.3) + split.offset(split.settled + 2);
  drive.player.speed = 16;
  drive.step(STEP);
  assert.equal(route.map, map);
  through(run, map.turnings[0].to + 50, 60, 200);
  const gate = map.tolls.find((each) => each.s > drive.player.s)!;
  assert.deepEqual([gate.name, gate.entry], ['Kurnaköy', false]);
  drive.player.s = gate.s - 300;
  drive.player.speed = 11;
  through(run, gate.s + 100, 130, 60);
  assert.equal(tolls.length, 2);
  assert.ok(Math.abs(tolls[1].due - 2 * tollBetween(a.s, 62352)) <= 10, `${tolls[1].due} for twice ${tollBetween(a.s, 62352)}`);
});

test('too fast breaks the barrier, and nobody pays more than they have', () => {
  const gate = nma.tolls[1], run = start(nma, gate.s - 500, 300, 4), { drive, tolls, economy } = run;
  let { player } = drive;
  drive.input.throttle = 0.6;
  // The goal for it would pay
  economy.state.goals.barrier.paid = 3;
  for (let i = 0; i < 60 * 30 && player.s < gate.s + BARRIER + 20; i++) {
    player.speed = 30;
    player.d = wide(1.85);
    player.yawRel = 0;
    drive.step(STEP);
    ({ player } = drive);
  }
  assert.equal(tolls.length, 1);
  assert.equal(tolls[0].broken, BARRIER_COST);
  // How high it flew counts for a goal
  assert.ok(economy.state.goals.barrier.have >= 7, `${economy.state.goals.barrier.have} m`);
  assert.ok(Math.abs(tolls[0].due - 600) <= 5, 'starting right before the gate is no way around the toll');
  assert.ok(tolls[0].paid < 200 && economy.state.bank >= 0 && economy.state.bank < 60, `${tolls[0].paid} paid, ${economy.state.bank} left`);
});

test('starting on the toll road is no way around the toll', () => {
  const gebze = nma.startFrom(nma.places.findIndex(({ name }) => name === 'Gebze')), upTo = tollBetween(TOLL_GATES[0].s, gebze);
  assert.ok(upTo >= 50 && upTo <= 65, `${upTo}`);
  const { drive, economy, route } = start(nma, gebze, 5000, 4), { player } = drive, { state } = economy;
  assert.deepEqual(drive.tollAtStart, { due: upTo, paid: null });
  const go = (metres: number) => {
    player.s += metres;
    drive.step(STEP);
  };
  // Starting over and over again costs nothing more than the way that was driven
  for (let k = 0; k < 3; k++) drive.restart();
  assert.equal(state.toll, upTo);
  go(10000);
  assert.ok(Math.abs(state.toll - upTo - 50) <= 5, `${state.toll}`);
  drive.restart();
  const owed = state.toll;
  assert.equal(drive.tollAtStart!.due, owed);
  assert.equal(Math.round(state.bank), 5000);

  // What has to be driven again after a crash is not paid twice
  go(4000);
  player.crashed = true;
  drive.restart();
  assert.equal(state.toll, owed);

  // Elsewhere the bill is paid, once
  route.useMap(d100, 20000);
  drive.restart();
  assert.deepEqual(drive.tollAtStart, { due: owed, paid: owed });
  assert.deepEqual([state.toll, Math.round(state.bank)], [0, 5000 - owed]);
  drive.restart();
  assert.equal(drive.tollAtStart, null);
  assert.equal(Math.round(state.bank), 5000 - owed);

  // The bill outlives the page, and before the first gate there is none
  state.toll = 45;
  route.useMap(nma, nma.startFrom(0));
  drive.restart();
  assert.deepEqual(drive.tollAtStart, { due: 45, paid: 45 });
  drive.restart();
  assert.equal(drive.tollAtStart, null);
});

test('in an online room, which decides where everybody starts, only the way one drives costs something', () => {
  const run = start(nma, 30000, 5000, 4), { drive, economy } = run;
  economy.state.toll = 0;
  drive.roomRadars = 7;
  drive.restart();
  assert.equal(drive.tollAtStart, null);
  drive.player.s += 10000;
  drive.step(STEP);
  assert.ok(Math.abs(economy.state.toll - 50) <= 5, `${economy.state.toll}`);
});

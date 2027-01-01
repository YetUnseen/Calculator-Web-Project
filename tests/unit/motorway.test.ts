import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { D100Map, LINK_ONE_WAY, SEA_Y } from '../../src/sim/d100';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import { Drive } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { SaveFile } from '../../src/save/saveData';
import { WEATHER_PRESETS } from '../../src/data/weather';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/${name}.bin`, import.meta.url)));
const d100 = new D100Map(file('d100'), file('streets')), link = new D100Map(file('nma'), file('nma_streets'));
d100.join(link);
const { forkS } = link;

test('the motorway runs from the D-100 by Kurtköy to Akyazı, smoothly and never too steep', () => {
  assert.ok(link.motorway && !d100.motorway);
  const order = ['Sabiha Gökçen', 'Kurtköy', 'Gebze', 'Körfez', 'İzmit', 'Adapazarı', 'Akyazı'];
  assert.deepEqual(link.places.map(({ name }) => name).filter((name) => order.includes(name)), order);
  assert.ok(link.places.at(-1)!.s < link.endS);
  const p = { x: 0, z: 0 }, before = { x: 0, z: 0 };
  link.position(forkS, before);
  let turn = link.heading(forkS);
  for (let s = forkS + 5; s < link.endS; s += 5) {
    link.position(s, p);
    const step = Math.hypot(p.x - before.x, p.z - before.z), heading = link.heading(s);
    assert.ok(Math.abs(step - 5) < 0.12, `${step} m instead of 5 at ${s}`);
    assert.ok(Math.abs(heading - turn) < 0.05, `turns ${heading - turn} at ${s}`);
    assert.ok(Math.abs(link.curvature(s)) < 0.009, `bend at ${s}`);
    assert.ok(Math.abs(link.slope(s)) < 0.07, `slope ${link.slope(s)} at ${s}`);
    assert.ok(link.elevation(s) > SEA_Y + 0.8, `under the sea at ${s}`);
    Object.assign(before, p);
    turn = heading;
  }
});

test('until the exit the two roads are the same', () => {
  // The car changes from one to the other 40 m before they part
  const change = forkS - 40;
  const a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
  for (let s = forkS - 900; s <= change; s += 10) {
    d100.position(s, a);
    link.position(s, b);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.02, `${Math.hypot(a.x - b.x, a.z - b.z)} m apart at ${s}`);
    assert.ok(Math.abs(d100.elevation(s) - link.elevation(s)) < 0.02);
    assert.ok(Math.abs(d100.heading(s) - link.heading(s)) < 0.001);
  }
});

test('nothing stands on either road where they part', () => {
  const p = { x: 0, z: 0 };
  for (const [map, other] of [[d100, link], [link, d100]]) {
    for (let s = forkS - 300; s < forkS + 1400; s += 10) {
      map.position(s, p);
      const h = map.heading(s), left = map.motorway && s < forkS + LINK_ONE_WAY ? -7 : -26;
      for (let d = left; d <= 9; d += 3) {
        const x = p.x + Math.cos(h) * d, z = p.z + Math.sin(h) * d;
        assert.ok(!map.occupied(x, z, s, 0), `a house on its own road at ${s}`);
        assert.ok(!other.occupied(x, z, s, 0), `a house of the other road at ${s}`);
      }
    }
  }
});

function setOff(start: number, map = d100) {
  const route = new CityRouteController();
  route.useMap(map, start);
  const features = new RoadFeatures(route), events: string[] = [];
  const drive = new Drive(route, features, new HighwayEconomy(new SaveFile(null)), { link: () => events.push('link') }, 3);
  drive.trafficLevel = 4;
  drive.setWeather(WEATHER_PRESETS[0]);
  drive.restart();
  return { drive, route, features, events };
}

/** Steers along a line for so many metres. */
function follow({ drive, route }: ReturnType<typeof setOff>, goal: (s: number) => number, metres: number, speed: number) {
  const { player } = drive, end = player.s + metres;
  for (let i = 0; i < 60 * 400 && player.s < end; i++) {
    const wanted = Math.max(-0.1, Math.min(0.1, (goal(player.s) - player.d) * 0.03));
    drive.input.steer = Math.max(-1, Math.min(1, (wanted - player.yawRel) * 4 + route.getCurvature(player.s + 8) * 20));
    drive.input.throttle = player.speed < speed ? 0.7 : 0;
    drive.input.brake = player.speed > speed + 3 ? 0.4 : 0;
    drive.step(1 / 60);
    assert.ok(Number.isFinite(player.s) && !player.crashed, `lost at ${player.s}, ${player.d} beside the middle`);
  }
  assert.ok(player.s >= end, `only came to ${player.s}`);
}

test('keeping right leads from the D-100 to Kurtköy; keeping left does not', () => {
  const right = setOff(forkS - 500), left = setOff(forkS - 500);
  assert.ok(right.route.getUpcomingExitInfo(forkS - 480).exitS === forkS - 40);
  follow(left, () => 0, 900, 24);
  assert.equal(left.route.map, d100);
  follow(right, (s) => (s < forkS - 200 ? 5.4 : s < forkS + 40 ? 9.6 : 5), 900, 22);
  assert.equal(right.route.map, link);
  assert.equal(right.drive.player.damage, 0);
  assert.ok(right.events.includes('link'));
});

test('the motorway has limits of its own, no bus stops and an open road up to its end', () => {
  const { route, features, drive } = setOff(link.startFrom(link.places.length - 1), link);
  for (let s = forkS + 900; s < link.endS; s += 400) {
    assert.equal(route.stopNear(s), null);
    const { minD, maxD } = route.getRoadBounds(s);
    assert.ok(maxD - minD > 14 && maxD - minD < 40);
    assert.ok(Number.isFinite(features.getRadarInfo(s).radarS));
  }
  assert.ok(drive.player.s > 140000);
});

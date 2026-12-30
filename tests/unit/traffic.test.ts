import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARCHETYPES } from '../../src/data/archetypes';
import type { ArchetypeId } from '../../src/data/archetypes';
import type { HighwayTraffic } from '../../src/sim/traffic';
import type { Npc, PassEvent, PlayerEvent, PlayerInput } from '../../src/sim/types';
import { atSpeed, drive, makeCar } from './helpers';

/** Traffic with a single vehicle that keeps its speed, recording how it is pushed. */
function oneVehicle(type: ArchetypeId, s: number, d: number, v: number) {
  const { length, width } = ARCHETYPES[type];
  const npc = { type, s, d, v, length, width, hitCooldown: 0, passedByPlayer: false } as unknown as Npc;
  const pushes: { along: number; across: number; turn: number }[] = [];
  return {
    vehicles: [npc],
    around: [npc],
    pushes,
    onPlayerCollision(hit: Npc, along: number, across: number, turn: number) {
      pushes.push({ along, across, turn });
      hit.v += along;
      hit.hitCooldown = 1;
    }
  } as unknown as HighwayTraffic & { pushes: typeof pushes };
}

interface Hit {
  gap?: number;
  offset?: number;
  npcKmh: number;
  kmh: number;
  input?: Partial<PlayerInput>;
}

function hit(carId: string, type: ArchetypeId, { gap = 6, offset = 0, npcKmh, kmh, input = { throttle: 0.4 } }: Hit) {
  const car = atSpeed(makeCar(carId), kmh);
  car.yawRel = 0;
  const traffic = oneVehicle(type, car.s + gap, car.d + offset, npcKmh / 3.6);
  const events: PlayerEvent[] = [];
  const before = car.speed;
  drive(car, 3, input, {
    traffic,
    onEvent: (event) => events.push(event),
    until: () => {
      traffic.vehicles[0].s += traffic.vehicles[0].v / 60;
      return traffic.pushes.length > 0;
    }
  });
  return { car, traffic, events, before };
}

test('a gentle bump damages the car but the drive goes on', () => {
  const { car, events } = hit('starter_hatch', 'sedan', { kmh: 100, npcKmh: 75 });
  assert.ok(events.some(({ type }) => type === 'minor'));
  assert.equal(car.crashed, false);
  assert.ok(car.damage > 0 && car.damage < 100);
});

test('a car survives running into one that is 60 km/h slower, and a few such bumps', () => {
  const { car } = hit('starter_hatch', 'sedan', { gap: 7, kmh: 130, npcKmh: 70 });
  assert.equal(car.crashed, false);
  assert.ok(car.damage > 5 && car.damage < 34, `${car.damage}%`);
});

test('a hard hit ends the drive', () => {
  const { car, events } = hit('starter_hatch', 'sedan', { gap: 9, kmh: 160, npcKmh: 60 });
  assert.ok(events.some(({ type }) => type === 'crash'));
  assert.equal(car.crashed, true);
  assert.equal(car.damage, 100);
});

test('a blow is shared by weight, and momentum is kept', () => {
  const small = hit('starter_hatch', 'sedan', { kmh: 100, npcKmh: 75 });
  const large = hit('starter_hatch', 'semi', { gap: 12, kmh: 100, npcKmh: 75 });
  assert.ok(small.traffic.pushes[0].along > 0, 'the car in front is pushed forward');
  assert.ok(small.traffic.pushes[0].along > large.traffic.pushes[0].along * 4);
  assert.ok(small.before - small.car.speed < large.before - large.car.speed);
});

test('after a hit the two vehicles move apart', () => {
  const { car, traffic } = hit('starter_hatch', 'sedan', { kmh: 100, npcKmh: 75 });
  assert.ok(car.speed <= traffic.vehicles[0].v);
});

test('a wreck slides on its locked wheels and comes to rest', () => {
  const { car } = hit('starter_hatch', 'sedan', { gap: 9, offset: 0.8, kmh: 180, npcKmh: 60 });
  assert.equal(car.crashed, true);
  const start = car.s;
  drive(car, 8, { throttle: 1 });
  assert.equal(car.speed, 0);
  assert.ok(car.s - start > 5 && car.s - start < 130, `${car.s - start} m`);
  const rest = [car.s, car.d, car.yawRel];
  drive(car, 1, {});
  assert.deepEqual([car.s, car.d, car.yawRel], rest);
});

test('a sideswipe pushes the two cars apart', () => {
  const { car, traffic, events } = hit('sport_sedan', 'sedan', {
    gap: 1, offset: 3, kmh: 100, npcKmh: 100, input: { throttle: 0.3, steer: 1 }
  });
  assert.equal(events.at(-1)?.type, 'minor');
  assert.ok(traffic.pushes[0].across > 0, 'pushed away to the right');
  assert.ok(car.chassis.acrossSpeed(car) < traffic.pushes[0].across, 'and the player no longer closes in');
});

test('passing a car cleanly is noticed once', () => {
  const car = atSpeed(makeCar('sport_sedan'), 150);
  const traffic = oneVehicle('sedan', car.s + 20, car.d + 3.4, 90 / 3.6);
  const passes: PassEvent[] = [];
  drive(car, 5, { throttle: 0.6 }, {
    traffic,
    onEvent: (event) => { if (event.type === 'clean_pass') passes.push(event); },
    until: () => { traffic.vehicles[0].s += traffic.vehicles[0].v / 60; return false; }
  });
  assert.equal(passes.length, 1);
  assert.equal(passes[0].isClose, false);
});

test('a lorry pushes the car away as it noses past, and drafting raises top speed', () => {
  const car = atSpeed(makeCar(), 120);
  const lorry = oneVehicle('semi', car.s, car.d - 3.6, 0).vehicles[0];
  lorry.s = car.s - lorry.length * 0.5 - 3;
  assert.ok(car._sideWind({ vehicles: [lorry], around: [lorry] } as unknown as HighwayTraffic) > 0.2);
  lorry.s = car.s;
  assert.ok(car._sideWind({ vehicles: [lorry], around: [lorry] } as unknown as HighwayTraffic) < -0.1);

  const alone = makeCar();
  drive(alone, 150, { throttle: 1 });
  const drafting = makeCar();
  drive(drafting, 150, { throttle: 1 });
  const lead = oneVehicle('van', 0, drafting.d, 0);
  drive(drafting, 30, { throttle: 1 }, { traffic: lead, until: () => { lead.vehicles[0].s = drafting.s + 12; return false; } });
  assert.ok(drafting.speed > alone.speed * 1.02);
});

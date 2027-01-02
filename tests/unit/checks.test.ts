import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowd, Ghost, overlaps } from './crowd.ts';
import { LANE_CENTERS } from '../../src/sim/traffic.ts';
import type { PoliceCheckEvent } from '../../src/sim/policeStop.ts';
import { HighwayEconomy } from '../../src/sim/economy.ts';
import { SaveFile } from '../../src/save/saveData.ts';

const STEP = 1 / 60, SHOULDER = LANE_CENTERS[3] * 1.5;

interface Trip {
  seed: number;
  /** What the driver does: stops for the officer, drives on for good, or drives on and then thinks better of it. */
  way: 'stops' | 'runs' | 'yields';
  seconds: number;
  before?: (drive: ReturnType<typeof crowd>) => void;
}

/** Drives until the seconds are over or the first check has come to an end. */
function trip({ seed, way, seconds, before }: Trip) {
  const events: PoliceCheckEvent[] = [], start = 9000 + seed * 9000;
  const drive = crowd({ level: 1, seed, start, listener: { policeCheck: (event) => events.push(event) } });
  const { stops, economy } = drive, ghost = new Ghost(drive), { car } = ghost;
  economy.state.bank = 5000;
  before?.(drive);
  car.d = LANE_CENTERS[2];
  const go = (speed: number, d: number) => (ghost as unknown as { advance(speed: number, d: number, dt: number): void }).advance(speed, d, STEP);
  let fled = 0, was = car.s, worst = 0, placedAfter = 0, aheadBy = 0, waved = 0;
  for (let tick = 0; tick < seconds * 60; tick++) {
    const { stop, phase } = stops;
    if (stop && !placedAfter) {
      placedAfter = car.s - start;
      aheadBy = stop.s - car.s;
    }
    if (phase === 'flees') fled += STEP;
    if ((way === 'yields' && fled > 14 && phase === 'flees') || (way !== 'runs' && stops.holds)) {
      go(Math.max(0, car.speed - (car.d > 8.6 ? 3.5 : 1) * STEP), Math.min(SHOULDER, car.d + (car.speed > 2 ? 2 : 0) * STEP));
    } else if (way === 'stops' && phase === 'waved' && stop) {
      const left = stop.s - 30 - car.s, most = Math.min(car.speed + STEP, Math.sqrt(Math.max(0, left) * 5));
      go(Math.max(car.speed - 5 * STEP, left < 1 ? 0 : most), Math.min(SHOULDER, car.d + (left < 200 && car.speed > 2 ? 2.2 : 0) * STEP));
    } else ghost.follow(STEP, 27);
    Object.assign(drive.player, { s: car.s, d: car.d, speed: car.speed });
    stops.step(STEP, car.s - was);
    was = car.s;
    if (tick % 30 === 0) {
      worst = Math.max(worst, overlaps(drive));
      waved += drive.traffic.vehicles.filter((npc) => npc.feud === 'checked').length;
    }
    if (events.some(({ what }) => ['ticket', 'well', 'escaped', 'unknown'].includes(what))) break;
  }
  return { drive, events, whats: events.map(({ what }) => what), placedAfter, aheadBy, worst, waved, bank: economy.state.bank, stands: car.speed };
}

test('after a while without a speed camera the police check papers, and whoever did nothing wrong gets something for their time', () => {
  for (const seed of [1, 3]) {
    const { whats, placedAfter, aheadBy, worst, waved, bank, drive } = trip({ seed, way: 'stops', seconds: 420 });
    assert.deepEqual(whats.slice(0, 2), ['waved', 'checks'], `seed ${seed}`);
    assert.ok(placedAfter > 2500 && aheadBy >= 850, `${placedAfter} ${aheadBy}`);
    assert.ok(waved > 0, 'others are waved out as well');
    assert.ok(worst < 0.05, `nobody drives through anybody: ${worst}`);
    if (whats[2] === 'well') assert.equal(bank, 5150 + 750, 'and the first step of a goal');
    else assert.ok(bank < 5000);
    assert.equal(drive.stops.stop?.carGone, false);
  }
});

test('the police find dark windows, a missing number plate and a broken car', () => {
  const { events, bank } = trip({
    seed: 3, way: 'stops', seconds: 420, before: ({ economy, player }) => {
      economy.getCustomization().tint = 'limo';
      player.damage = 60;
    }
  });
  const ticket = events.find(({ what }) => what === 'ticket');
  assert.ok(ticket?.faults?.includes('tint') && ticket.faults.includes('damage'), JSON.stringify(ticket));
  assert.equal(bank, 5000 - ticket!.ticket!);
});

test('whoever drives on is chased, and pays for it once they stop', () => {
  const { events, whats, stands, bank } = trip({ seed: 3, way: 'yields', seconds: 480 });
  assert.deepEqual(whats.slice(0, 4), ['waved', 'flees', 'checks', 'ticket']);
  const ticket = events.at(-1)!;
  assert.ok(ticket.faults!.includes('ran') && ticket.ticket! >= 750);
  assert.equal(stands, 0);
  assert.equal(bank, 5000 - ticket.ticket!);
});

test('whoever gets away has a bigger fine in the post, unless nobody could read the plate', () => {
  const caught = trip({ seed: 2, way: 'runs', seconds: 480 });
  assert.deepEqual(caught.whats, ['waved', 'flees', 'escaped']);
  assert.ok(caught.bank <= 5000 - 1500 && caught.bank > 0, `${caught.bank}`);
  const unknown = trip({ seed: 2, way: 'runs', seconds: 480, before: ({ economy }) => { economy.getCustomization().plate = 'none'; } });
  assert.deepEqual(unknown.whats, ['waved', 'flees', 'unknown']);
  assert.equal(unknown.bank, 5000);
});

test('there are no checks where other players are, nor on an empty road with them', () => {
  const { whats } = trip({ seed: 1, way: 'runs', seconds: 200, before: (drive) => { drive.traffic.shared = true; } });
  assert.deepEqual(whats, []);
});

test('a car that the police have taken comes back after five kilometres, and a plain old one is driven until then', () => {
  const economy = new HighwayEconomy(new SaveFile(null));
  const own = economy.getActiveCarSpecs().carId;
  assert.equal(economy.loaner, null);
  assert.equal(economy.holdCar(), 5000);
  const old = economy.getActiveCarSpecs();
  assert.notEqual(old.carId, own);
  assert.equal(economy.loaner, old.carId);
  assert.equal(economy.driveLoaner(4990), false);
  assert.equal(economy.driveLoaner(20), true);
  assert.equal(economy.loaner, null);
  assert.equal(economy.getActiveCarSpecs().carId, own);
  // Once more while it is gone, and it takes longer, but not for ever
  economy.holdCar();
  assert.equal(economy.holdCar(), 10000);
  for (let k = 0; k < 5; k++) economy.holdCar();
  assert.equal(economy.state.impound?.metres, 15000);
});

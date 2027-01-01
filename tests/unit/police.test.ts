import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowd } from './crowd.ts';
import type { ArchetypeId } from '../../src/data/archetypes.ts';
import type { DriveEvents } from '../../src/sim/Drive.ts';

const STEP = 1 / 60;
type Ticket = DriveEvents['recklessFine'];

/** A drive at some speed in the second lane, with just the cars that are named: their kind, metres ahead, lane and speed. */
function scene(speed: number, cars: [type: ArchetypeId, ahead: number, lane: number, v: number][]) {
  const tickets: Ticket[] = [], order: string[] = [];
  const drive = crowd({
    level: -1, seed: 2, listener: {
      recklessFine: (ticket) => { tickets.push(ticket); order.push('ticket'); },
      crash: () => order.push('crash')
    }
  });
  const { player, traffic, economy } = drive;
  economy.state.bank = 50000;
  player.speed = speed;
  player.d = -2.05;
  const npcs = cars.map(([type, ahead, lane, v]) => Object.assign(traffic.createNPC(player.s + ahead, lane, v, type), { desiredSpeed: v, decisionTimer: 99 }));
  const run = (seconds: number, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      each();
      drive.step(STEP);
    }
  };
  return { drive, player, traffic, economy, npcs, tickets, order, run };
}

test('a crash in sight of the police is written up once', () => {
  const { economy, npcs: [, police], tickets, run } = scene(24, [['sedan', 20, 1, 8], ['police', 70, 3, 20]]);
  run(7);
  assert.equal(tickets.length, 1);
  const { ticket, hitPolice } = tickets[0];
  assert.equal(hitPolice, false);
  assert.ok(ticket >= 900 && ticket <= 2500, `${ticket}`);
  // Driving itself earns a little
  assert.ok(Math.abs(economy.state.bank - 50000 + ticket) < 60, `${economy.state.bank}`);
  assert.equal(economy.sessionFines, ticket);
  assert.ok(police.beaconTimer > 0, 'the police car shows it');
});

test('hitting the police costs double', () => {
  const near = scene(24, [['sedan', 20, 1, 8], ['police', 70, 3, 20]]);
  near.run(3);
  const hit = scene(24, [['police', 20, 1, 8]]);
  hit.run(3);
  assert.equal(hit.tickets.length, 1);
  assert.ok(hit.tickets[0].hitPolice);
  assert.ok(Math.abs(hit.tickets[0].ticket / near.tickets[0].ticket - 2) < 0.15, `${hit.tickets[0].ticket} and ${near.tickets[0].ticket}`);
  assert.ok(hit.npcs[0].beaconTimer > 0);
});

test('no police, or police too far away, and no ticket', () => {
  for (const ahead of [170, -130]) {
    const { tickets, run } = scene(24, [['sedan', 20, 1, 8], ['police', ahead, 3, 15]]);
    run(1.5);
    assert.equal(tickets.length, 0, `${ahead} m ahead`);
  }
  const { tickets, run } = scene(24, [['sedan', 20, 1, 8]]);
  run(3);
  assert.equal(tickets.length, 0);
});

test('police behind sees it too, and whoever is run into from behind is not to blame', () => {
  const behind = scene(24, [['sedan', 20, 1, 8], ['police', -45, 2, 24]]);
  behind.run(2);
  assert.equal(behind.tickets.length, 1);

  const victim = scene(0, [['police', 30, 3, 0]]);
  const other = victim.traffic.createNPC(victim.player.s - 6, 1, 14, 'sedan');
  other.decisionTimer = 99;
  victim.run(1.5, () => { victim.player.speed = 0; other.v = Math.max(other.v, 5); });
  assert.equal(victim.tickets.length, 0);
});

test('hitting a barrier beside the police is reckless as well, and a bad crash costs the ticket before the drive ends', () => {
  const wall = scene(30, [['police', 60, 2, 30]]);
  wall.drive.input.steer = -1;
  wall.run(3);
  assert.equal(wall.tickets.length, 1);

  const crash = scene(62, [['semi', 60, 1, 0], ['police', 90, 3, 20]]);
  crash.traffic.vehicles[0].wreck = 99;
  crash.run(3);
  assert.deepEqual(crash.order.slice(0, 2), ['ticket', 'crash']);
});

test('the fine never takes more than there is', () => {
  const { economy, tickets, run } = scene(24, [['police', 20, 1, 8]]);
  economy.state.bank = 100;
  run(3);
  assert.equal(tickets.length, 1);
  assert.ok(economy.state.bank >= 0 && economy.state.bank < 60, `${economy.state.bank}`);
});

test('in traffic that someone else leads, the ticket is the same, and they are told to switch the lights on', () => {
  const { traffic, npcs: [, police], tickets, run } = scene(24, [['sedan', 20, 1, 8], ['police', 60, 3, 8]]);
  const told: number[] = [];
  traffic.led = true;
  traffic.onHit = (npc, along, across, turn) => { if (!along && !across && !turn) told.push(npc.id); };
  run(2, () => { for (const npc of traffic.vehicles) { npc.prevS = npc.s; npc.s += npc.v * STEP; } });
  assert.equal(tickets.length, 1);
  assert.deepEqual(told, [police.id]);
  assert.ok(police.beaconTimer > 0);

  // In the game of whoever leads
  const leader = scene(20, [['police', 300, 1, 10]]);
  leader.traffic.onPlayerCollision(leader.npcs[0], 0, 0, 0);
  assert.ok(leader.npcs[0].beaconTimer > 0);
  assert.equal(leader.tickets.length, 0);
});

test('a police car follows for a few seconds, and there are enough of them', () => {
  const { player, npcs: [police], run, tickets } = scene(24, [['police', 20, 1, 8]]);
  run(2.5);
  assert.equal(tickets.length, 1);
  player.damage = 0;
  let behind = 0;
  run(9, () => {
    player.crashed = false;
    player.speed = 15;
    player.d = 2.05;
    if (police.s < player.s) behind++;
  });
  assert.ok(behind > 60, `${behind} steps behind the player`);

  let metres = 0, found = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { traffic } = crowd({ level: 1, seed });
    found += traffic.vehicles.filter(({ typeKey }) => typeKey === 'police').length;
    metres += 700;
  }
  assert.ok(metres / found > 700 && metres / found < 2500, `one every ${metres / found} m`);
});

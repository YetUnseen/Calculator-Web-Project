import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowd } from './crowd.ts';
import { Fight, type Blow } from '../../src/sim/fight.ts';
import { createRng } from '../../src/sim/traffic.ts';
import type { Drive, DriveEvents } from '../../src/sim/Drive.ts';
import type { Temper } from '../../src/sim/types.ts';
import { SaveFile } from '../../src/save/saveData.ts';

const STEP = 1 / 60;

/** A fight in which the other one only does what the test says. */
function dummy() {
  const blows: [boolean, Blow][] = [];
  const fight = new Fight('commuter', () => 0.99, { blow: (byPlayer, blow) => blows.push([byPlayer, blow]) });
  const run = (seconds: number, still = true) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (still) Object.assign(fight, { rest: 9, taken: 0 });
      fight.step(STEP);
    }
  };
  run(1.2);
  fight.player.x = -0.45;
  fight.foe.x = 0.45;
  return { fight, blows, run };
}

/** Lets the other one throw a punch right now. */
function attack(fight: Fight) {
  Object.assign(fight.foe, { move: 'right', t: 0, busy: 0.4, landed: false });
}

test('punches come in a row of three, and the third one is the hardest', () => {
  const { fight, blows, run } = dummy();
  const left: number[] = [1];
  for (let k = 0; k < 3; k++) {
    fight.player.x = fight.foe.x - 0.9;
    fight.punch();
    run(0.45);
    left.push(fight.foe.health);
  }
  assert.deepEqual(blows, [[true, 'hit'], [true, 'hit'], [true, 'hard']]);
  const lost = left.slice(1).map((health, i) => left[i] - health);
  assert.ok(lost[0] < lost[1] && lost[1] < lost[2], `${lost}`);
});

test('a punch from too far away hits nobody', () => {
  const { fight, blows, run } = dummy();
  fight.player.x = -1.6;
  fight.foe.x = 1;
  fight.punch();
  run(0.3);
  assert.deepEqual(blows, [[true, 'missed']]);
  assert.equal(fight.foe.health, 1);
});

test('a block keeps most of a punch away, a dodge all of it, and both leave the other one open', () => {
  const hurt = dummy();
  attack(hurt.fight);
  hurt.run(0.3);
  const full = 1 - hurt.fight.player.health;
  assert.ok(full > 0.05);

  const blocked = dummy();
  blocked.fight.input.block = true;
  blocked.run(0.1);
  attack(blocked.fight);
  blocked.run(0.2);
  assert.deepEqual(blocked.blows, [[false, 'blocked']]);
  assert.ok(1 - blocked.fight.player.health < full * 0.3);
  assert.ok(blocked.fight.foe.open > 0);

  const dodged = dummy();
  dodged.fight.duck();
  dodged.run(0.05);
  attack(dodged.fight);
  dodged.run(0.2);
  assert.deepEqual(dodged.blows, [[false, 'ducked']]);
  assert.equal(dodged.fight.player.health, 1);
  assert.ok(dodged.fight.foe.open > 0);
});

test('nobody can hide behind a block for ever', () => {
  const { fight, blows, run } = dummy();
  fight.input.block = true;
  for (let k = 0; k < 9 && !blows.some(([, blow]) => blow === 'broken'); k++) {
    fight.foe.x = fight.player.x + 0.9;
    attack(fight);
    run(0.42);
  }
  assert.ok(blows.some(([, blow]) => blow === 'broken'));
});

/** How often somebody wins who does nothing but punch, or nothing at all. */
function wins(temper: Temper, punches: boolean, fights = 60) {
  let won = 0;
  for (let seed = 1; seed <= fights; seed++) {
    const fight = new Fight(temper, createRng(seed));
    for (let i = 0; i < 80 * 60 && fight.phase !== 'done'; i++) {
      fight.input.walk = punches && fight.distance > 0.95 ? 1 : 0;
      if (punches && i % 10 === 0) fight.punch();
      fight.step(STEP);
      assert.ok(Math.abs(fight.player.x) < 1.8 && Math.abs(fight.foe.x) < 1.8 && fight.distance > 0.6);
    }
    assert.equal(fight.phase, 'done', 'every fight comes to an end');
    if (fight.result === 'won') won++;
  }
  return won / fights;
}

test('whoever does nothing loses, and punching without a thought is no sure thing against the angry ones', () => {
  assert.equal(wins('calm', false), 0);
  assert.ok(wins('calm', true) > 0.9);
  const spirited = wins('spirited', true);
  assert.ok(spirited > 0.35 && spirited < 0.9, `${spirited}`);
});

/** A car that stands on the shoulder, its driver beside it, and the player's car behind it. */
function shoulder(seed = 3, level = 1) {
  const over: DriveEvents['fightOver'][] = [], called: string[] = [];
  const drive = crowd({
    level, seed, listener: {
      fightOver: (event) => over.push(event), policeComes: () => called.push('police')
    }
  });
  const { player, traffic, economy } = drive;
  economy.state.bank = 5000;
  player.ignition = 'ON';
  for (let i = 0; i < 60; i++) drive.step(STEP);
  const foe = traffic.createNPC(player.s + 14, 3, 0, 'sedan');
  Object.assign(foe, { lane: 4, targetLane: 4, laneState: 'CALLING', d: foe.shoulderD, feud: 'out', temper: 'commuter' });
  // The police only where a test wants them
  traffic.vehicles = traffic.vehicles.filter((npc) => Math.abs(npc.s - foe.s) > 30 && npc.typeKey !== 'police');
  traffic.vehicles.push(foe);
  player.d = foe.shoulderD - 0.2;
  drive.input.handbrake = true;
  drive.step(STEP);
  const run = (seconds: number, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      each();
      drive.step(STEP);
    }
  };
  return { drive, player, traffic, economy, foe, over, called, run };
}

/** Wins the fight that has just begun. */
function beat(drive: Drive, run: (seconds: number, each?: () => void) => void) {
  run(1.5);
  drive.fight!.foe.health = 0.01;
  run(5, () => {
    if (drive.fight) drive.fight.input.walk = 1;
    drive.fight?.punch();
  });
}

test('a fight that is won pays a little and adds to the streak, and the next one right after it pays less', () => {
  const { drive, economy, foe, over, player, run } = shoulder();
  assert.equal(drive.rival, foe);
  const { s, d } = player, streak = economy.streakMult;
  assert.ok(drive.getOut());
  assert.ok(drive.fight && drive.ring);
  assert.equal(drive.ring!.side, 1, 'on the shoulder, where the driver waits');
  beat(drive, run);
  assert.equal(drive.fight, null);
  assert.equal(over.length, 1);
  assert.equal(over[0].result, 'won');
  assert.ok(over[0].money > 100 && over[0].money <= 400, `${over[0].money}`);
  assert.equal(Math.round(economy.state.bank), 5000 + over[0].money);
  assert.ok(economy.streakMult > streak);
  assert.ok(Math.abs(player.s - s) < 0.01 && Math.abs(player.d - d) < 0.01, 'the car stands where it was');
  assert.equal(foe.feud, 'beaten');

  // One more right away
  Object.assign(foe, { feud: 'out', feudTime: 0 });
  drive.step(STEP);
  assert.ok(drive.getOut());
  beat(drive, run);
  assert.equal(over[1].result, 'won');
  assert.ok(over[1].money < over[0].money);
});

test('a fight that is lost costs a little, but never more than there is', () => {
  for (const bank of [5000, 40]) {
    const { drive, economy, foe, over, run } = shoulder();
    economy.state.bank = bank;
    drive.getOut();
    run(1.5);
    drive.fight!.player.health = 0.01;
    run(25);
    assert.equal(over[0]?.result, 'lost');
    assert.ok(over[0].money <= Math.min(bank, 300), `${over[0].money}`);
    assert.equal(Math.round(economy.state.bank), bank - over[0].money);
    assert.equal(foe.feud, '', 'the winner drives on');
  }
});

test('police nearby part the two, fine the player and take the car, unless it is over before they get there', () => {
  const { called, drive, economy, over, player, run, traffic } = shoulder(5);
  traffic.rng = () => 0.5;
  const own = economy.getActiveCarSpecs().carId;
  const police = traffic.createNPC(player.s + 50, 3, 12, 'police');
  traffic.vehicles.push(police);
  drive.getOut();
  run(11);
  assert.deepEqual(called, ['police']);
  assert.equal(over[0]?.result, 'police');
  assert.equal(Math.round(economy.state.bank), 5000 - over[0].money);
  assert.equal(economy.streakMult, 1);
  assert.equal(economy.state.impound?.car, own);
  assert.ok(economy.state.impound!.metres <= 5000);
  assert.notEqual(economy.getActiveCarSpecs().carId, own);

  const quick = shoulder(5);
  quick.traffic.rng = () => 0.5;
  quick.traffic.vehicles.push(quick.traffic.createNPC(quick.player.s + 50, 3, 12, 'police'));
  quick.drive.getOut();
  beat(quick.drive, quick.run);
  assert.equal(quick.over[0]?.result, 'won');
  assert.equal(quick.economy.state.impound, null);
});

test('the player cannot start a fight, only go to a driver who has got out and waits', () => {
  const { drive, foe, run } = shoulder();
  for (const feud of ['', 'tails', 'follows', 'beaten'] as const) {
    Object.assign(foe, { feud, feudTime: 0, settled: false, anger: 0.9, lane: 3, targetLane: 3, laneState: 'KEEP', d: 6.15, s: drive.player.s, prevS: drive.player.s, v: 0 });
    drive.step(STEP);
    foe.feud = feud;
    drive.rival = drive.traffic.rivalNear(drive.player);
    assert.equal(drive.rival, null, `next to somebody who is '${feud}'`);
    assert.equal(drive.getOut(), false);
  }
  Object.assign(foe, { feud: 'out', feudTime: 0, lane: 4, targetLane: 4, laneState: 'CALLING', d: foe.shoulderD, s: drive.player.s + 14, v: 0 });
  drive.step(STEP);
  assert.equal(drive.rival, foe);
  assert.ok(drive.getOut());
  run(1);
  assert.ok(drive.fight);
});

test('there are no fights where other players are', () => {
  const { drive } = shoulder();
  drive.fights = false;
  drive.step(STEP);
  assert.equal(drive.rival, null);
  assert.equal(drive.getOut(), false);
});

test('a new drive ends a fight', () => {
  const { drive, run } = shoulder();
  drive.getOut();
  run(1);
  drive.restart();
  assert.equal(drive.fight, null);
  assert.equal(drive.ring, null);
  run(1);
  assert.equal(drive.fight, null);
});

test('flashing at drivers makes most of them move over, and a few pull over, get out and drive on again', () => {
  let asked = 0, stops = 0, out = 0, moved = 0;
  for (let seed = 1; seed <= 36; seed++) {
    const drive = crowd({ level: 0, seed, start: 12000 + (seed * 1777) % 50000 });
    const { player, traffic } = drive;
    player.ignition = 'ON';
    for (let i = 0; i < 240; i++) {
      player.speed = Math.max(player.speed, 18);
      drive.step(STEP);
    }
    const target = traffic.vehicles.filter((npc) => npc.s > player.s + 8 && npc.s < player.s + 250 && npc.lane < 3 && ['sedan', 'hatchback', 'suv', 'taxi', 'wagon', 'coupe', 'sahin'].includes(npc.typeKey))
      .sort((a, b) => a.s - b.s)[0];
    if (!target) continue;
    asked++;
    const { lane } = target;
    const follow = (gap: number) => Object.assign(player, { s: target.s - gap, d: target.d, speed: target.v, yawRel: 0, course: 0, damage: 0, crashed: false });
    for (let i = 0; i < 12 * 60 && !target.feud && target.lane === lane; i++) {
      follow(20);
      if (i % 50 === 0) {
        drive.pressHeadlights();
        drive.releaseHeadlights();
      }
      drive.step(STEP);
    }
    if (target.feud) stops++;
    else if (target.lane !== lane) moved++;
    if (!target.feud) continue;
    for (let i = 0; i < 60 * 60 && (target.feud as string) === 'pulls over'; i++) {
      follow(45);
      drive.step(STEP);
    }
    if ((target.feud as string) !== 'out') continue;
    out++;
    const { maxD } = drive.route.getRoadBounds(target.s);
    assert.ok(target.v < 0.1 && target.d > 8 && target.d < maxD, `stands on the shoulder, at ${target.d} of ${maxD}`);
    for (let i = 0; i < 80 * 60 && (target.feud || target.lane !== 3); i++) {
      follow(60);
      drive.step(STEP);
    }
    assert.ok(!target.feud && target.lane <= 3, 'drives on when nobody comes');
  }
  assert.ok(asked > 25, `${asked} asked`);
  assert.ok(moved > asked * 0.6, `${moved} of ${asked} moved over`);
  assert.ok(stops >= 1 && stops < asked * 0.35, `${stops} of ${asked} stopped`);
  assert.ok(out >= stops * 0.6, `${out} of ${stops} got out`);
});

test('a player who already uses the new key for something else keeps that', () => {
  const store = new Map([['highway_drive_save_v1', JSON.stringify({ settings: { bindings: { horn: 'KeyJ' } } })]]);
  const save = new SaveFile({ getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } as unknown as Storage);
  const { bindings } = save.load().settings;
  assert.equal(bindings.horn, 'KeyJ');
  assert.equal(bindings.getOut, 'F8');
});

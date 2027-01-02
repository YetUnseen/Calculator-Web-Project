/**
 * Plays the built game in a real browser and fails on anything a player would notice, including
 * any message in the console. Needs Playwright (`npm install --no-save playwright`, then
 * `npx playwright install chromium`) and a fresh `npm run build`.
 *
 *   node tests/smoke/smoke.mjs [name]    runs every check, or those whose name contains [name]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
/** Pages open at once. Tests draw without a graphics card, which keeps a whole processor busy per page. */
const AT_ONCE = Number(process.env.AT_ONCE) || 2;
const PATIENCE = 90000;

const server = createServer(async (request, response) => {
  const path = normalize(new URL(request.url, 'http://x').pathname);
  try {
    const body = await readFile(join(ROOT, path === '/' ? 'index.html' : path));
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'text/html' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const HOME = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--mute-audio']
});

const checks = [];
const check = (name, run, options = {}) => checks.push({ name, run, options });

const inState = (page, wanted) => page.waitForFunction((s) => document.documentElement.dataset.state === s, wanted);
const text = (page, selector) => page.locator(selector).innerText();
const game = (page, run, value) => page.evaluate(`(${run})(window.__HIGHWAY_GAME__, ${JSON.stringify(value)})`);

/** The page opens into the game by itself, with the engine off. */
async function begin(page, frame = page) {
  await inState(frame, 'driving');
  await startEngine(page, frame);
}

/** One press of the key, without any pedal. */
async function startEngine(page, frame = page) {
  await frame.locator('#hud-tip').waitFor();
  await page.keyboard.press('Enter');
  await frame.waitForFunction(() => !document.documentElement.classList.contains('key-shown'));
}

/** Runs the simulation ahead without waiting for it. */
const skip = (page, seconds, input = {}) => game(page, `(g, [seconds, input]) => {
  Object.assign(g.drive.input, input);
  for (let i = 0; i < seconds * 60 && !g.drive.player.crashed; i++) {
    g.drive.step(1 / 60);
  }
}`, [seconds, input]);

const crash = async (page) => {
  await game(page, `(g) => {
    const { player, traffic } = g.drive;
    player.speed = 60;
    const target = traffic.vehicles[0];
    target.s = player.s + 12; target.d = player.d; target.v = 2; target.hitCooldown = 0;
    target.lane = target.targetLane = player.getLaneIndex(); target.laneState = 'KEEP'; target.laneOffsetBias = 0;
    traffic.vehicles.length = 1;
    player.yawRel = 0;
    for (let i = 0; i < 60 && !player.crashed; i++) g.drive.step(1 / 60);
  }`);
  await inState(page, 'crashed');
};

check('drives by keyboard for a few seconds', async (page) => {
  await page.goto(HOME);
  assert.equal(await page.title(), 'Highway Drive');
  assert.ok(await page.locator('#loading-screen').isVisible());
  await begin(page);
  await page.keyboard.down('w');
  await page.waitForFunction(() => Number(document.getElementById('hud-speed').textContent) > 15);
  await page.keyboard.down('d');
  await page.waitForTimeout(250);
  await page.keyboard.up('d');
  await page.keyboard.up('w');
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => Number(document.getElementById('hud-speed').textContent) < 5);
  await page.keyboard.up('ArrowDown');
});

check('opens into the game with what an older version saved', async (page) => {
  await page.goto(`${HOME}package.json`);
  await page.evaluate(() => localStorage.setItem('highway_drive_save_v1', JSON.stringify({
    bank: 41250, activeCarId: 'g20_sport', ownedCars: ['starter_hatch', 'g20_sport'], carUpgrades: { g20_sport: { engine: 2 } },
    settings: { muted: true, metric: false, bindings: { horn: 'KeyO', calculator: 'Backquote', radio: 'KeyJ' } }
  })));
  const stations = '{"volume":40,"presets":[{"title":"Night","raw":"dQw4w9WgXcQ"}]}';
  await page.evaluate((stored) => localStorage.setItem('highway_radio_v1', stored), stations);
  await page.goto(`${HOME}?debug`);
  await inState(page, 'driving');
  assert.match(await text(page, '#hud-bank'), /41,250/);
  const saved = await game(page, `(g) => {
    g.economy.save();
    const { bank, activeCarId, ownedCars, carUpgrades, settings } = JSON.parse(localStorage.getItem('highway_drive_save_v1'));
    return [bank, activeCarId, ownedCars, carUpgrades.g20_sport.engine, settings.metric, settings.bindings.horn];
  }`);
  assert.deepEqual(saved, [41250, 'g20_sport', ['starter_hatch', 'g20_sport'], 2, false, 'KeyO']);
  // The old keys of the calculator and the radio do nothing any more, and what the radio stored is left alone
  for (const key of ['Backquote', 'j', ',', '.']) await page.keyboard.press(key);
  await inState(page, 'driving');
  assert.equal(await page.evaluate(() => localStorage.getItem('highway_radio_v1')), stations);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerHTML), /radio|youtube/i);
});

check('opens straight from disk', async (page) => {
  await page.goto(`file://${ROOT}index.html`);
  await begin(page);
  assert.equal(await text(page, '#hud-speed'), '0');
});

check('loses, restarts, and restarts from every state', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await skip(page, 5, { throttle: 1 });
  for (let round = 1; round <= 3; round++) {
    await crash(page);
    await page.locator('#btn-crash-restart').waitFor();
    const wonTruck = await page.locator('#btn-crash-drive-truck').isVisible();
    assert.equal(wonTruck, round === 3);
    await page.locator('#btn-crash-restart').click();
    await inState(page, 'driving');
    assert.equal(await game(page, 'g => g.drive.player.damage + g.drive.player.distanceMeters < 5'), true);
  }
  await page.keyboard.press('Escape');
  await inState(page, 'paused');
  await page.keyboard.press('r');
  await inState(page, 'driving');
  await crash(page);
  await page.keyboard.press('g');
  await inState(page, 'garage');
  await page.keyboard.press('Escape');
  await inState(page, 'crashed');
  await page.keyboard.press('r');
  await inState(page, 'driving');
});

check('buys a car, upgrades it and drives every car', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await game(page, 'g => { g.economy.state.bank = 1e7; }');
  await page.keyboard.press('g');
  const ids = await page.locator('#garage-cars-grid [data-key]')
    .evaluateAll((items) => [...new Set(items.map((item) => item.dataset.key))]);
  assert.ok(ids.length >= 17, `${ids.length} cars`);
  for (const id of ids) {
    await page.locator(`#garage-cars-grid [data-key="${id}"]`).click();
    if (await game(page, 'g => g.economy.state.activeCarId') === id) continue;
    // A car that is not owned is only shown until it is bought
    assert.equal(await game(page, `g => g.economy.isOwned('${id}')`), false);
    await page.locator('#btn-garage-take').click();
    assert.equal(await game(page, 'g => g.economy.state.activeCarId'), id);
  }
  await page.locator('[data-shop-tab]').nth(1).click();
  await page.locator('[data-key="brakes"]').click();
  assert.equal(await game(page, 'g => g.economy.getUpgrades().brakes'), 1);
  await page.keyboard.press('Escape');
  await inState(page, 'driving');
  await skip(page, 2, { throttle: 1 });
  await page.reload();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.highway_drive_save_v1).ownedCars.length), ids.length);
});

check('shows every camera in every weather', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await skip(page, 5, { throttle: 1 });
  for (let i = 0; i < 6; i++) {
    for (let camera = 0; camera < 4; camera++) await page.keyboard.press('v');
    await page.keyboard.press('t');
  }
  for (const quality of ['HIGH', 'MEDIUM', 'LOW', 'VERY_LOW']) await game(page, '(g, q) => { g.view.quality.setMode(q); g._redraw(); }', quality);
  for (const key of 'mbnlzxcfuy') await page.keyboard.press(key);
});

check('shows signals, streak and money from the seat, where the engine is quieter', async (page) => {
  const asked = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const engine = (test) => page.waitForFunction(`((level) => ${test})(window.__HIGHWAY_GAME__.audio._engineOut.gain.value)`);
  await engine('level > 0.95');
  for (let i = 0; i < 2; i++) await page.keyboard.press('v');
  await engine('level < 0.4');
  await game(page, "g => { g.loop.stop(); g.loop.start = () => {}; g.view.quality.setMode('MEDIUM'); }");
  /** What the driver sees: green pixels among the instruments, and amber ones on the screen in the middle. Then the arrows as drawn. */
  const look = () => game(page, `(g) => {
    for (let i = 0; i < 4; i++) g.draw(1 / 15);
    const read = (canvas) => {
      const { width, height } = canvas, c = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
      c.drawImage(canvas, 0, 0);
      const { data } = c.getImageData(0, 0, width, height);
      return (x0, x1, y0, y1, wanted) => {
        let n = 0;
        for (let y = Math.floor(height * y0); y < height * y1; y++) for (let x = Math.floor(width * x0); x < width * x1; x++) {
          const i = (y * width + x) * 4;
          if (wanted(data[i], data[i + 1], data[i + 2])) n++;
        }
        return Math.round(n / (width * height / 1e6));
      };
    };
    const green = (r, g, b) => g > 130 && g > r * 1.6 && g > b * 1.3, amber = (r, g, b) => r > 170 && g > r * 0.5 && g < r * 0.85 && b < r * 0.45;
    const seen = read(g.view.canvas), drawn = read(g.view.car.cockpit.cluster.canvas);
    return { green: seen(0.35, 0.68, 0.5, 0.78, green), amber: seen(0.6, 0.82, 0.48, 0.78, amber), left: drawn(0, 0.5, 0, 1, green) > 1000, right: drawn(0.5, 1, 0, 1, green) > 1000 };
  }`);
  // Digital instruments, two dials, three dials, and a lorry. In none of them may the wheel hide the arrows
  for (const car of ['starter_hatch', 'atmaca_sl', 'jdm_coupe', 'colossus_truck']) {
    await game(page, `(g, car) => {
      if (!g.economy.isOwned(car)) g.economy.state.ownedCars.push(car);
      g.economy.selectCar(car);
      g.changeCar();
      g.restartDrive();
      for (let i = 0; i < 12; i++) g.draw(1 / 15);
    }`, car);
    const before = (await look()).green;
    const press = async (key) => {
      await page.keyboard.press(key);
      const { green, left, right } = await look();
      return { left, right, more: green - before };
    };
    const both = await press('x'), left = await press('z'), right = await press('c'), none = await press('c');
    assert.deepEqual([both, left, right, none].map((seen) => [seen.left, seen.right]), [[true, true], [true, false], [false, true], [false, false]]);
    const counts = `${car}: hazard lights ${both.more}, left ${left.more}, right ${right.more}, none ${none.more}`;
    assert.ok(both.more > 200 && Math.min(left.more, right.more) > 100 && Math.abs(none.more) < 30, counts);
  }
  await game(page, "g => { g.economy.selectCar('starter_hatch'); g.changeCar(); g.restartDrive(); g.economy.streakMult = 1; g.dashboard.refresh(); }");
  const plain = (await look()).amber;
  await game(page, 'g => { g.economy.streakMult = 2.4; g.dashboard.refresh(); }');
  const streak = (await look()).amber;
  assert.ok(streak > plain + 60, `the streak on the middle screen: ${plain}, then ${streak}`);
  assert.deepEqual(asked.filter((url) => /youtu|ytimg/.test(url)), []);
}, { viewport: { width: 960, height: 540 }, allow: /readback/ });

check('drives through a city and back', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await page.keyboard.press('Tab');
  await page.locator('[data-set-road="COAST"]').first().click();
  assert.equal(await game(page, 'g => g.view.route.map === null && g.economy.settings.road'), 'COAST');
  const zones = await game(page, `(g) => {
    const { drive } = g;
    const { player, traffic } = drive;
    const seen = new Set();
    drive.trafficLevel = -1;
    drive.input.throttle = 0.5;
    for (let i = 0; i < 60 * 240; i++) {
      traffic.vehicles.length = 0;
      const { route } = g.view;
      const b = route.getRoadBounds(player.s, {});
      if (drive.zone.zone === 'highway') player.d = route.findNextExit(player.s - 240).exitS - player.s < 60 ? 10 : 2.05;
      else player.d = (b.minD + b.maxD) / 2;
      player.yawRel = 0;
      player.chassis.slideSpeed = 0;
      drive.step(1 / 60);
      seen.add(drive.zone.zone);
      if (i % 240 === 0) g._redraw();
      if (seen.size > 3 && drive.zone.zone === 'highway') break;
    }
    return [...seen];
  }`);
  assert.ok(zones.includes('city'), zones.join());
});

check('drives the real D-100 from end to end', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await page.keyboard.press('Tab');
  await page.locator('[data-set-traffic="3"]').first().click();
  const busy = await game(page, `(g) => {
    const { drive } = g;
    let most = 0;
    for (let i = 0; i < 60 * 20; i++) {
      drive.step(1 / 60);
      most = Math.max(most, drive.traffic.vehicles.length);
    }
    return most;
  }`);
  assert.ok(busy > 30, `${busy} cars in the rush hour`);
  const seen = await game(page, `(g) => {
    const { drive, view } = g;
    const { player, traffic } = drive;
    const { map } = view.route;
    const blocks = [];
    for (let part = 0; part < 12; part++) {
      view.route.startS = (map.endS - 2000) * part / 11;
      g.restartDrive();
      for (let i = 0; i < 60 * 8; i++) {
        traffic.vehicles.length = 0;
        player.d = 1.85;
        player.yawRel = 0;
        drive.input.throttle = 1;
        drive.step(1 / 60);
        if (i % 60 === 0) g._redraw();
      }
      if (!Number.isFinite(player.s) || player.crashed) throw new Error('lost at ' + player.s);
      blocks.push(view.world.blocks.size);
    }
    return blocks;
  }`);
  assert.ok(Math.min(...seen) > 4, `houses along the road: ${seen}`);
});

check('leaves each road by every exit over a bridge', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const roads = await game(page, `(g) => {
    const d100 = g.map, nma = d100.partner, out = [];
    window.exits = [d100, d100.carriedOn(Infinity), nma, nma.carriedOn(Infinity)].flatMap((road, i) => road.branches.filter(({ exit, s }) => exit.over && (i % 2 === 0 || s > road.turnings[0].to)).map((branch) => ({ road, branch })));
    return window.exits.map(({ branch }) => branch.exit.id);
  }`);
  assert.ok(roads.includes('sabiha') && roads.includes('akyazi'), roads.join());
  const runs = roads.map((id, i) => [i, id, 'AUTO']);
  runs.push([roads.indexOf('sabiha'), 'sabiha', 'MANUAL']);
  for (const [i, id, gearbox] of runs) {
    const end = await game(page, `(g) => {
      const { drive, view } = g, { player, traffic } = drive, { road, branch: { s, map, exit } } = window.exits[${i}];
      view.route.useMap(road, s - 260);
      g.restartDrive();
      const [{ to }] = map.turnings;
      drive.setTransmission('${gearbox}');
      for (let i = 0; i < 60 * 150 && player.s < to + 120 && !player.crashed; i++) {
        // Beside the lanes, and along the ramp as it goes off, until one is on it
        const left = view.route.map === map, { split } = window.exits[${i}].branch, u = player.s - s;
        const goal = left ? 2 : 9.9 + split.offset(u);
        const wanted = Math.max(-0.1, Math.min(0.1, (goal - player.d) * 0.03)) + (left ? 0 : split.turned(u));
        traffic.vehicles.length = 0;
        drive.input.steer = Math.max(-1, Math.min(1, (wanted - player.yawRel) * 4 + view.route.getCurvature(player.s + 8) * 20));
        drive.input.throttle = player.speed < 19 ? 0.7 : 0;
        if (player.shiftPrompt) player.putInGear(player.gear + Math.sign(player.shiftPrompt), true);
        drive.step(1 / 60);
        if (i % 90 === 0) g._redraw();
      }
      const { raw, way } = view.route.map.where(player.s);
      return { took: view.route.map === map, past: Math.round(player.s - to), damage: player.damage, road: raw.motorway === exit.to.motorway && way === exit.to.way };
    }`);
    assert.ok(end.took && end.road && end.past >= 120 && end.damage === 0, `${id} ${gearbox}: ${JSON.stringify(end)}`);
  }
});

check('breaks a toll barrier off, which flies high and lands again', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const flight = await game(page, `(g) => {
    const { drive, view } = g, { player, traffic } = drive, road = g.map.partner, { s } = road.tolls[0], said = new Set();
    view.route.useMap(road, s - 260);
    g.restartDrive();
    for (let i = 0; i < 60 * 20 && player.s < s + 150; i++) {
      traffic.vehicles.length = 0;
      player.speed = 28;
      player.yawRel = 0;
      drive.step(1 / 60);
      said.add(document.getElementById('hud-bonus-pill').textContent);
      if (i % 20 === 0) g._redraw();
    }
    return { past: player.s > s + 100, crashed: player.crashed, said: [...said].join(' | ') };
  }`);
  assert.ok(flight.past && !flight.crashed, JSON.stringify(flight));
  const [, metres] = flight.said.match(/flew (\d+) m high/) ?? [];
  assert.ok(Number(metres) >= 5, flight.said);
});

/** Puts a driver who wants a fight on the shoulder, right in front of the player's car, and lets the road go on only when told to. */
async function findFight(page) {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await game(page, `(g) => {
    const { drive, view } = g, { player, traffic } = drive;
    g.loop.stop();
    g.loop.start = () => {};
    view.route.useMap(g.map, 30000);
    g.restartDrive();
    const foe = traffic.createNPC(player.s + 14, 3, 0, 'taxi');
    Object.assign(foe, { lane: 4, targetLane: 4, laneState: 'CALLING', d: foe.shoulderD, feud: 'out', temper: 'calm' });
    traffic.vehicles = traffic.vehicles.filter((npc) => Math.abs(npc.s - foe.s) > 30 && npc.typeKey !== 'police');
    traffic.vehicles.push(foe);
    traffic.supply = () => {};
    player.d = foe.shoulderD - 0.2;
    drive.input.handbrake = true;
    window.testFoe = foe;
  }`);
  await goOn(page, 0.3);
}
const goOn = (page, seconds) => game(page, '(g, seconds) => { for (let i = 0; i < seconds * 60; i++) g.drive.step(1 / 60); g.draw(1 / 30); g.draw(1 / 30); }', seconds);
const fight = (page) => game(page, `({ state, drive: { fight: f }, economy }) => ({
  state, phase: f?.phase, x: f?.player.x, move: f?.player.move, mine: f?.player.health, theirs: f?.foe.health, blocks: f?.input.block, walk: f?.input.walk, bank: Math.round(economy.getBank())
})`);

check('gets out for a fight, wins one and loses one', async (page) => {
  await findFight(page);
  const bank = (await fight(page)).bank;
  assert.match(await text(page, '#btn-out'), /Get out/);
  await page.keyboard.press('j');
  await inState(page, 'fight');
  await goOn(page, 1.3);
  // Two health bars, and nothing of the usual display or menu
  assert.ok(await page.locator('#fight-you').isVisible() && await page.locator('#fight-foe').isVisible());
  assert.match(await text(page, '#fight-foe-name'), /Taxi driver/);
  for (const id of ['btn-pause', 'hud-dash', 'hud-map-box', 'btn-out', 'hud-rear-mirror', 'hud-toast']) assert.equal(await page.locator(`#${id}`).isVisible(), false, id);
  assert.equal(await page.locator('.fight button:visible, #hud button:visible').count(), 0);

  const { x } = await fight(page);
  await page.keyboard.down('d');
  await goOn(page, 0.3);
  assert.ok((await fight(page)).x > x + 0.2);
  await page.keyboard.up('d');
  await page.keyboard.down('k');
  await goOn(page, 0.5);
  assert.equal((await fight(page)).move, 'block');
  await page.keyboard.up('k');

  // The menu still opens, without the garage, and comes back to the fight
  await page.keyboard.press('Escape');
  await inState(page, 'paused');
  assert.ok(await page.locator('#btn-pause-garage').isDisabled());
  await page.keyboard.press('g');
  assert.equal((await fight(page)).state, 'paused');
  await page.locator('#btn-resume').click();
  await inState(page, 'fight');

  await game(page, '(g) => { const { player, foe } = g.drive.fight; foe.health = 0.02; foe.x = player.x + 0.9; g.drive.fight.rest = 9; }');
  for (let k = 0; k < 12 && (await fight(page)).phase === 'on'; k++) {
    await page.keyboard.press(k % 2 ? 'Space' : 'j');
    await goOn(page, 0.45);
  }
  assert.equal(await game(page, 'g => g.drive.fight.result'), 'won');
  await goOn(page, 3);
  let now = await fight(page);
  assert.equal(now.state, 'driving');
  assert.ok(now.bank > bank && now.bank <= bank + 400, `${now.bank}`);
  assert.ok(await page.locator('#btn-pause').isVisible());

  // And now they win
  await game(page, '(g) => { Object.assign(window.testFoe, { feud: "out", feudTime: 0 }); }');
  await goOn(page, 0.1);
  await page.keyboard.press('j');
  await goOn(page, 1.3);
  await game(page, '(g) => { g.drive.fight.player.health = 0.02; }');
  for (let k = 0; k < 20 && (await fight(page)).phase === 'on'; k++) await goOn(page, 0.5);
  assert.equal(await game(page, 'g => g.drive.fight.result'), 'lost');
  await goOn(page, 3.5);
  assert.equal((await fight(page)).phase, 'waking');
  await goOn(page, 3);
  const before = now.bank;
  now = await fight(page);
  assert.equal(now.state, 'driving');
  assert.ok(now.bank < before && now.bank >= before - 250, `${now.bank}`);
}, { viewport: { width: 900, height: 560 } });

check('fights on a tablet, and with a gamepad', async (page) => {
  await page.addInitScript(() => {
    window.testPad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [window.testPad];
  });
  await findFight(page);
  const fingers = await page.context().newCDPSession(page);
  const touch = async (type, ...selectors) => {
    const touchPoints = await Promise.all(selectors.map(async (selector, id) => {
      const box = await page.locator(selector).boundingBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
    }));
    await fingers.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  await page.locator('#btn-out').tap();
  await inState(page, 'fight');
  await goOn(page, 1.3);
  const { x } = await fight(page);
  await touch('touchStart', '[data-fight="fightRight"]', '[data-fight="fightBlock"]');
  assert.deepEqual([(await fight(page)).walk, (await fight(page)).blocks], [1, true]);
  await touch('touchEnd');
  assert.deepEqual([(await fight(page)).walk, (await fight(page)).blocks], [0, false]);
  await touch('touchStart', '[data-fight="fightRight"]');
  await goOn(page, 0.25);
  await touch('touchEnd');
  assert.ok((await fight(page)).x > x + 0.15);
  await page.locator('[data-fight="fightPunch"]').tap();
  await goOn(page, 0.05);
  assert.equal((await fight(page)).move, 'left');
  await goOn(page, 0.6);
  // Everything fits on the screen
  for (const button of await page.locator('[data-fight]').all()) {
    const { x: left, y: top, width, height } = await button.boundingBox();
    assert.ok(left >= 0 && top >= 0 && left + width <= 1180 && top + height <= 820);
  }

  const frames = () => page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))); }));
  const pad = async (run) => { await page.evaluate(`(${run})(window.testPad)`); await frames(); };
  const tap = async (button) => {
    await pad(`p => { p.buttons[${button}] = { pressed: true, value: 1 }; }`);
    await pad(`p => { p.buttons[${button}] = { pressed: false, value: 0 }; }`);
  };
  await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
  await game(page, '(g) => { const f = g.drive.fight; f.rest = 9; f.taken = 0; f.player.busy = 0; }');
  await pad('p => { p.axes[0] = -1; p.buttons[7] = { pressed: true, value: 1 }; }');
  let now = await fight(page);
  assert.ok(now.walk < -0.9 && now.blocks);
  await pad('p => { p.axes[0] = 0; p.buttons[7] = { pressed: false, value: 0 }; }');
  await goOn(page, 0.1);
  await tap(1);
  await goOn(page, 0.03);
  assert.equal((await fight(page)).move, 'duck');
  await tap(9);
  await inState(page, 'paused');
  await tap(9);
  await inState(page, 'fight');
  await game(page, '(g) => { g.drive.fight.breakUp(); }');
  await goOn(page, 3);
  now = await fight(page);
  assert.equal(now.state, 'driving');
  // Up on the D-pad gets out, where somebody waits
  await game(page, '(g) => { Object.assign(window.testFoe, { feud: "out", feudTime: 0 }); }');
  await goOn(page, 0.1);
  await tap(12);
  assert.equal((await fight(page)).state, 'fight');
}, { viewport: { width: 1180, height: 820 }, hasTouch: true });

check('loses the car to the police at a fight, and gets it back', async (page) => {
  await findFight(page);
  await game(page, '(g) => { g.economy.state.bank = 5000; }');
  await page.keyboard.press('j');
  await inState(page, 'fight');
  await goOn(page, 1.3);
  const car = await game(page, 'g => g.economy.getActiveCarSpecs().carId');
  await game(page, `(g) => {
    const { drive } = g;
    drive.fight.rest = 99;
    drive.traffic.alertPolice = () => {};
    drive.traffic.policeNear = () => 'patrol';
  }`);
  await goOn(page, 0.5);
  assert.match(await text(page, '#fight-police'), /Police/);
  await goOn(page, 9);
  await inState(page, 'driving');
  assert.equal(await game(page, 'g => g.drive.fight'), null);
  for (let k = 0; k < 12; k++) await game(page, 'g => g.draw(0.1)');
  const old = await game(page, 'g => g.economy.getActiveCarSpecs().carId');
  assert.notEqual(old, car);
  assert.match(await text(page, '#hud-loan'), /back in 5\.0 km/);
  await page.keyboard.press('g');
  await inState(page, 'garage');
  assert.match(await text(page, '#garage-held'), /keys/);
  assert.match(await text(page, '#garage-cars-grid'), /With the police/);
  await page.keyboard.press('Escape');
  await inState(page, 'driving');

  await game(page, `(g) => {
    const { drive, economy } = g;
    economy.state.impound.metres = 4;
    drive.traffic.vehicles.length = 0;
    Object.assign(drive.player, { d: 0, speed: 15, ignition: 'ON' });
    drive.input.handbrake = false;
  }`);
  await goOn(page, 0.6);
  for (let k = 0; k < 12; k++) await game(page, 'g => g.draw(0.1)');
  assert.equal(await game(page, 'g => g.economy.getActiveCarSpecs().carId'), car);
  assert.ok(await game(page, 'g => g.drive.player.speed') > 5, 'still on the move');
  assert.ok(await page.locator('#hud-loan').isHidden());
}, { viewport: { width: 1000, height: 640 } });

check('is waved out by the police, shows the papers and drives on', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await game(page, `(g) => {
    const { drive, view } = g, { stops, player, traffic } = drive;
    g.loop.stop();
    g.loop.start = () => {};
    view.route.useMap(g.map, 30000);
    g.restartDrive();
    g.economy.state.bank = 5000;
    player.ignition = 'ON';
    for (let tries = 0; tries < 40 && !stops.stop; tries++) {
      Object.assign(stops, { since: 1e5, tick: 19 });
      stops.step(1 / 60, 0);
      if (!stops.stop) player.s += 600;
    }
    player.s = player.prevS = stops.stop.s - 330;
    Object.assign(player, { d: 6, speed: 20, yawRel: 0 });
    traffic.vehicles.length = 0;
    traffic.supply = () => {};
    view.snap = true;
  }`);
  await goOn(page, 1);
  const phase = () => game(page, 'g => g.drive.stops.phase');
  for (let k = 0; k < 20 && await phase() !== 'waved'; k++) {
    await game(page, 'g => { g.drive.player.speed = 20; }');
    await goOn(page, 0.5);
  }
  assert.equal(await phase(), 'waved');
  assert.match(await text(page, '#hud-tip'), /pull over/i);
  await game(page, `(g) => { const { player, stops, input } = g.drive; Object.assign(player, { s: stops.stop.s - 24, prevS: stops.stop.s - 24, d: 9.2, speed: 0 }); input.handbrake = true; g.view.snap = true; }`);
  await goOn(page, 2);
  assert.equal(await phase(), 'walks');
  for (let k = 0; k < 30 && await phase() !== 'checks'; k++) await goOn(page, 0.5);
  assert.equal(await phase(), 'checks');
  await goOn(page, 6);
  assert.equal(await phase(), 'none');
  assert.notEqual(await game(page, 'g => Math.round(g.economy.getBank())'), 5000);
}, { viewport: { width: 1000, height: 640 } });

check('drives on without people when their file does not arrive', async (page) => {
  await page.route('**/dist/person.js', (route) => route.abort());
  await findFight(page);
  await page.keyboard.press('j');
  await goOn(page, 0.5);
  const { state, phase } = await fight(page);
  assert.deepEqual([state, phase, await game(page, 'g => g.drive.fights')], ['driving', undefined, false]);
}, { allow: /ERR_FAILED/ });

check('has a stick and a third pedal only for whoever wants to shift', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const panel = page.locator('#hud-manual'), state = () => game(page, 'g => [g.drive.player.transmissionMode, g.drive.player.gear]');
  const there = async (visible) => { await panel.waitFor({ state: visible ? 'visible' : 'hidden' }); };
  await there(false);
  assert.equal((await state())[0], 'AUTO');
  await page.keyboard.press('m');
  await there(false);
  await page.keyboard.press('m');
  await there(true);
  assert.equal((await state())[0], 'MANUAL');
  const stick = await page.locator('#hud-stick').boundingBox();
  const tap = (x, y) => page.mouse.click(stick.x + stick.width * x, stick.y + stick.height * y);
  // Without the clutch it stays where it is
  const before = await state();
  await tap(0.38, 0.79);
  assert.deepEqual(await state(), before);
  await page.keyboard.down('ShiftLeft');
  await page.waitForFunction(() => window.__HIGHWAY_GAME__.drive.input.clutch);
  await tap(0.15, 0.79);
  assert.deepEqual(await state(), ['MANUAL', 2]);
  await page.mouse.move(stick.x + stick.width * 0.15, stick.y + stick.height * 0.79);
  await page.mouse.down();
  await page.mouse.move(stick.x + stick.width * 0.15, stick.y + stick.height * 0.21, { steps: 6 });
  await page.mouse.up();
  assert.deepEqual(await state(), ['MANUAL', 1]);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.press('m');
  await there(false);
  assert.equal((await state())[0], 'AUTO');
});

check('shows the speed limit in every camera with every speedometer', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  // In the driver's seat it is among the car's own instruments
  for (const style of ['digital', 'analog']) for (const camera of [0, 1, 3]) {
    const seen = await game(page, `(g) => {
      g.economy.setGaugeStyle('${style}');
      g.economy.settings.camera = ${camera};
      g.syncSettings();
      g.dashboard.refresh();
      g._redraw();
      const sign = document.getElementById('${style === 'analog' ? 'hud-analog-cluster' : 'hud-limit'}'), box = sign.getBoundingClientRect();
      if (box.width < 30 || box.bottom > innerHeight) return false;
      if (sign.localName !== 'canvas') return Number(sign.textContent) >= 50;
      // The dials are a picture: the ring of the sign is in the middle at the top
      const copy = new OffscreenCanvas(1, 1).getContext('2d'), size = sign.width / 1024;
      copy.drawImage(sign, -Math.round(442 * size), -Math.round(94 * size));
      const [red, green, , alpha] = copy.getImageData(0, 0, 1, 1).data;
      return alpha > 200 && red > 150 && green < 90;
    }`);
    assert.ok(seen, `${style}, camera ${camera}`);
  }
});

check('takes the exit to Kurtköy, drives the motorway to Akyazı, and comes back onto the D-100', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const exit = await game(page, `(g) => {
    const { drive, view } = g, { player, traffic } = drive, branch = view.route.map.branches.find(({ exit }) => exit.id === 'kurtkoy');
    view.route.startS = branch.s - 700;
    g.restartDrive();
    for (let i = 0; i < 60 * 70 && player.s < branch.s + 700; i++) {
      const left = view.route.map === branch.map, u = player.s - branch.s;
      const goal = left ? 5 : u < -200 ? 5.4 : 9.6 + branch.split.offset(u);
      const wanted = Math.max(-0.1, Math.min(0.1, (goal - player.d) * 0.03)) + (left ? 0 : branch.split.turned(u));
      traffic.vehicles.length = 0;
      drive.input.steer = Math.max(-1, Math.min(1, (wanted - player.yawRel) * 4 + view.route.getCurvature(player.s + 8) * 20));
      drive.input.throttle = player.speed < 22 ? 0.7 : 0;
      drive.step(1 / 60);
      if (i % 30 === 0) g._redraw();
    }
    return { motorway: view.route.map === branch.map, past: player.s - branch.s, damage: player.damage };
  }`);
  assert.ok(exit.motorway && exit.past >= 700 && exit.damage === 0, JSON.stringify(exit));
  const ends = await game(page, `(g) => {
    const { drive, view } = g, { player, traffic } = drive, { map } = view.route, ends = [];
    for (let part = 0; part < 12; part++) {
      const from = map.forkS + 900 + (map.endS - map.forkS - 2900) * part / 11;
      view.route.startS = from;
      g.restartDrive();
      for (let i = 0; i < 60 * 8; i++) {
        traffic.vehicles.length = 0;
        player.d = 1.85;
        player.yawRel = 0;
        drive.input.throttle = 1;
        drive.step(1 / 60);
        if (i % 60 === 0) g._redraw();
      }
      if (view.route.map.raw !== map || player.crashed) throw new Error('lost at ' + player.s);
      ends.push(Math.round(player.s - from));
    }
    return ends;
  }`);
  assert.ok(Math.min(...ends) > 40, `metres driven: ${ends}`);
  // Round at the end, and off the way back onto the D-100
  const turns = await game(page, `(g) => {
    const { drive, view } = g, { player, traffic } = drive, { network, chunks } = view.world, turns = [];
    for (let turn = 0; turn < 2; turn++) {
      const road = turn ? view.route.map : view.route.map.raw, { from, to } = road.carriedOn(Infinity).turnings[0];
      view.route.startS = from - 200;
      g.restartDrive();
      for (let i = 0; i < 60 * 90 && player.s < to + 500; i++) {
        traffic.vehicles.length = 0;
        player.d = 1.85;
        player.yawRel = 0;
        player.speed = 30;
        drive.step(1 / 60);
        if (i % 20 === 0) g._redraw();
      }
      const { raw, way } = view.route.map.where(player.s);
      const under = [...chunks.values()].some(({ strand, from: a, to: b }) => strand === network.current && a <= player.s && b > player.s);
      turns.push([raw.motorway, way, player.s > to + 499, player.crashed, under].join(' '));
    }
    return turns;
  }`);
  assert.deepEqual(turns, ['true -1 true false true', 'false 1 true false true']);
});

check('pauses when left, holds no keys, and remembers settings', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.deepEqual(await game(page, 'g => [g.drive.input.throttle, g.drive.input.steer]'), [0, 0]);
  await page.keyboard.up('w');
  await page.keyboard.up('a');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await inState(page, 'paused');
  const time = await game(page, 'g => g.drive.player.elapsedSeconds');
  await page.waitForTimeout(300);
  assert.equal(await game(page, 'g => g.drive.player.elapsedSeconds'), time);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });

  await page.keyboard.press('k');
  await page.locator('[data-pause-tab="pause-tab-controls"]').click();
  await page.locator('#key-list button', { hasText: 'H' }).last().click();
  await page.keyboard.press('o');
  assert.equal(await game(page, 'g => g.economy.settings.bindings.horn'), 'KeyO');
  await page.reload();
  await begin(page);
  assert.deepEqual(await game(page, 'g => [g.economy.settings.muted, g.economy.settings.bindings.horn]'), [true, 'KeyO']);
  await page.keyboard.down('o');
  assert.equal(await game(page, 'g => g.drive.input.horn'), true);
  await page.keyboard.up('o');
  assert.equal(await game(page, 'g => g.drive.input.horn'), false);
});

check('sets how loud each sound is, while driving and in the menu, and keeps it', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const levels = () => game(page, 'g => [g.audio._master, ...Object.values(g.audio._parts)].map(({ gain }) => Math.round(gain.value * 100) / 100)');
  const slide = (place, group, value) => page.locator(`${place} [data-sound="${group}"]`).fill(String(value));
  const become = async (wanted) => {
    for (let i = 0; i < 40 && String(await levels()) !== String(wanted); i++) await page.waitForTimeout(50);
    assert.deepEqual(await levels(), wanted);
  };
  await become([0.42, 1, 1, 1, 1]);
  await page.locator('#btn-drive-setup').click();
  await slide('#drive-setup-drawer', 'engine', 50);
  await slide('#drive-setup-drawer', 'traffic', 0);
  await slide('#drive-setup-drawer', 'road', 150);
  await become([0.42, 0.25, 0, 1.5, 1]);
  // The first press only closes the drawer
  for (let i = 0; i < 2; i++) await page.keyboard.press('p');
  await inState(page, 'paused');
  await page.waitForFunction(() => window.__HIGHWAY_GAME__.audio.ctx.state === 'suspended');
  // In the menu one hears it for a moment, also where the sound was off
  await page.locator('#pause-tab-settings [data-toggle="mute"]').click();
  await slide('#pause-tab-settings', 'all', 70);
  assert.equal(await text(page, '#pause-tab-settings label:has([data-sound="all"]) output'), '70%');
  await become([0.21, 0.25, 0, 1.5, 1]);
  await page.waitForFunction(() => window.__HIGHWAY_GAME__.audio.ctx.state === 'suspended');
  await page.reload();
  await begin(page);
  await become([0.21, 0.25, 0, 1.5, 1]);
  assert.equal(await page.locator('#drive-setup-drawer [data-sound="engine"]').inputValue(), '50');
});

check('fits every window size', async (page) => {
  await page.goto(HOME);
  await begin(page);
  for (const [width, height] of [[1920, 1080], [1366, 768], [1024, 640], [2560, 1080], [800, 600]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => {
      const canvas = document.getElementById('game-canvas');
      return canvas.clientWidth === w && canvas.clientHeight === h
        && Math.abs(canvas.width / canvas.height - w / h) < 0.02
        && document.documentElement.scrollWidth <= w;
    }, [width, height]);
  }
});

check('plays with a gamepad', async (page) => {
  await page.addInitScript(() => {
    const pad = {
      connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    };
    window.testPad = pad;
    navigator.getGamepads = () => [pad];
  });
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const pad = (run) => page.evaluate(`(${run})(window.testPad)`);
  const twoFrames = () => page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }));
  const tap = async (button) => {
    await pad(`p => { p.buttons[${button}] = { pressed: true, value: 1 }; }`);
    await twoFrames();
    await pad(`p => { p.buttons[${button}] = { pressed: false, value: 0 }; }`);
    await twoFrames();
  };
  await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
  await pad('p => { p.buttons[7] = { pressed: true, value: 0.6 }; p.axes[0] = 0.5; }');
  await page.waitForFunction(() => window.__HIGHWAY_GAME__.drive.input.throttle === 0.6);
  const steer = await game(page, 'g => g.drive.input.steer');
  assert.ok(steer > 0.2 && steer < 0.6);
  await pad('p => { p.buttons[7] = { pressed: false, value: 0 }; p.axes[0] = 0; }');
  await tap(9);
  await inState(page, 'paused');
  await tap(13);
  await tap(0);
  await inState(page, 'garage');
  await tap(1);
  await inState(page, 'paused');
  await tap(9);
  await inState(page, 'driving');
});

check('can be lost inside a page that forbids gamepads and storage', async (page) => {
  await page.goto(`${HOME}package.json`);
  await page.setContent(`<iframe sandbox="allow-scripts" allow="gamepad 'none'"
    style="width: 760px; height: 420px" src="${HOME}?debug"></iframe>`);
  const frame = await (await page.waitForSelector('iframe')).contentFrame();
  await inState(frame, 'driving');
  await page.click('iframe', { position: { x: 5, y: 200 } });
  await begin(page, frame);
  await crash(frame);
  await frame.locator('#btn-crash-restart').click();
  await inState(frame, 'driving');
});

check('shows a way out when the game cannot be loaded', async (page) => {
  await page.route('**/game.js*', (route) => route.abort());
  await page.goto(HOME);
  await page.locator('#btn-loading-retry').waitFor();
  await page.unroute('**/game.js*');
  await page.locator('#btn-loading-retry').click();
  await inState(page, 'driving');
}, { allow: /ERR_FAILED/ });

check('plays by touch on a phone', async (page) => {
  await page.goto(HOME);
  await inState(page, 'driving');
  const finger = { pointerType: 'touch', isPrimary: true };
  assert.ok(await page.locator('.touch-clutch').isHidden() && await page.locator('#touch-stick').isHidden());
  await page.locator('.touch-start:visible').dispatchEvent('pointerdown', { ...finger, pointerId: 4 });
  await page.waitForFunction(() => !document.documentElement.classList.contains('key-shown'));
  await page.locator('[data-touch="throttle"]').dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch', isPrimary: true });
  await page.waitForFunction(() => Number(document.getElementById('hud-speed').textContent) > 10);
  assert.equal(await page.evaluate(() => window.scrollY + document.documentElement.scrollLeft), 0);
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

check('steers a phone by slider, arrows, wheel and tilt', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  await game(page, 'g => { g.loop.stop(); g.loop.start = () => {}; }');
  const fingers = await page.context().newCDPSession(page);
  const touch = (type, ...points) => fingers.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const at = async (selector, x = 0.5, y = 0.5) => {
    const box = await page.locator(selector).boundingBox();
    return { x: box.x + box.width * x, y: box.y + box.height * y };
  };
  const steer = () => game(page, 'g => g.drive.input.steer');
  const choose = (changes) => game(page, '(g, changes) => g.changeTouch(changes)', changes);

  await touch('touchStart', await at('.touch-steer', 0.8));
  assert.ok(await steer() > 0.5);
  await touch('touchEnd');
  assert.equal(await steer(), 0);

  await choose({ steering: 'ARROWS' });
  await touch('touchStart', await at('[data-touch="left"]'));
  assert.equal(await steer(), -1);
  await touch('touchMove', await at('[data-touch="right"]'));
  assert.equal(await steer(), 1);
  await touch('touchEnd');

  await choose({ steering: 'WHEEL', autoGas: true });
  await touch('touchStart', await at('.touch-wheel', 0.5, 0.1));
  await touch('touchMove', await at('.touch-wheel', 0.1, 0.5));
  await game(page, 'g => g.step(1 / 60)');
  assert.ok(await steer() < -0.3);
  assert.equal(await game(page, 'g => g.drive.input.throttle'), 1);
  await touch('touchEnd');

  await choose({ steering: 'TILT', autoGas: false });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 60, gamma: 30 })));
  assert.ok(Math.abs(await steer()) > 0.2);

  // Moved about, and still there the next time
  await choose({ steering: 'ARROWS', swapped: true });
  await game(page, 'g => g.editTouch(true)');
  const from = await at('[data-group="signals"]');
  await touch('touchStart', from);
  for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x - i * 8, y: from.y - i * 20 });
  await touch('touchEnd');
  await game(page, 'g => g.editTouch(false)');
  await page.reload();
  await begin(page);
  const kept = await game(page, 'g => g.economy.settings.touch');
  assert.deepEqual([kept.steering, kept.swapped], ['ARROWS', true]);
  const now = await at('[data-group="signals"]');
  assert.ok(Math.abs(now.x - from.x + 40) < 3 && Math.abs(now.y - from.y + 100) < 3, `signals at ${now.x}, ${now.y}`);
}, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

check('turns the camera, changes the drive mode and shows the map', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  const yaw = () => game(page, 'g => Math.abs(g.view.rig.yaw)');
  await page.mouse.move(480, 250);
  await page.mouse.down();
  await page.mouse.move(940, 250, { steps: 5 });
  await game(page, 'g => { for (let i = 0; i < 20; i++) g.draw(1 / 20); }');
  assert.ok(await yaw() > 2.5);
  await page.mouse.up();
  await page.mouse.dblclick(480, 250);
  await game(page, 'g => { for (let i = 0; i < 20; i++) g.draw(1 / 20); }');
  assert.ok(await yaw() < 0.05);

  const launch = 'g => g.drive.player.chassis._springRate';
  const normal = await game(page, launch);
  await page.keyboard.press('1');
  assert.equal(await game(page, 'g => g.drive.player.driveMode'), 'SPORT');
  assert.ok(await game(page, launch) > normal);
  await page.locator('#hud-mode', { hasText: 'Sport' }).waitFor();

  // Messages stay out of the middle of the picture
  const reach = await game(page, `g => {
    g.toasts.bonus('+$45 close pass');
    return document.getElementById('hud-bonus-pill').getBoundingClientRect().right;
  }`);
  assert.ok(reach > 0 && reach < 960 * 0.35, `message reaches ${reach}`);
  const colours = () => page.evaluate(() => {
    const map = document.getElementById('hud-map');
    return new Set(new Uint32Array(map.getContext('2d').getImageData(0, 0, map.width, map.height).data.buffer)).size;
  });
  assert.ok(await colours() > 5);
  assert.notEqual(await text(page, '#guide-next'), '');
}, { viewport: { width: 960, height: 540 }, allow: /readback/ });

check('lets the weather change, pays a goal, and takes a picture', async (page) => {
  await page.goto(`${HOME}?debug`);
  await begin(page);
  assert.equal(await game(page, 'g => g.economy.settings.weatherChanges'), true);
  await game(page, 'g => { g.view.changeWeather(3, 0.5); g.economy.state.goals.passes.have = 24; g.drive._emit("goal", g.economy.countGoal("passes")); }');
  await page.waitForFunction(() => window.__HIGHWAY_GAME__.drive.weather.name === 'Rain');
  assert.equal(await game(page, 'g => g.economy.state.goals.passes.paid'), 1);
  await page.keyboard.press('o');
  await inState(page, 'photo');
  await page.locator('[data-photo-weather="1"]').click();
  const [picture] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-photo-save').click()]);
  assert.match(picture.suggestedFilename(), /\.jpg$/);
  await page.keyboard.press('Escape');
  await inState(page, 'paused');
  assert.equal(await game(page, 'g => g.drive.weather.name'), 'Afternoon');
});

check('meets somebody in an online room', async (page) => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const rooms = spawn(process.execPath, [join(ROOT, 'server/room-server.cjs')], { env: { ...process.env, PORT: String(port) } });
  const other = new Stranger(port);
  try {
    await new Promise((resolve) => rooms.stdout.once('data', resolve));
    await page.goto(`${HOME}?debug&rooms=ws://localhost:${port}`);
    await begin(page);
    await page.keyboard.press('i');
    await inState(page, 'rooms');
    await page.fill('#rooms-name', 'Ada i');
    await page.locator('[data-rooms-tab="rooms-tab-create"]').click();
    await page.fill('#new-name', 'Test run');
    await page.selectOption('#new-weather', { label: 'Rain' });
    await page.locator('#btn-room-create').click();
    await inState(page, 'driving');
    assert.equal(await game(page, 'g => g.drive.weather.name'), 'Rain');
    const { rooms: [room] } = await other.open();
    assert.deepEqual([room.name, room.drivers, room.slots], ['Test run', 1, 15]);
    other.say({ k: 'join', id: room.id, driver: { name: 'Ben', car: 'm5_v8', color: 0x123456, custom: { plateText: 'BEN 1' } } });
    const s = await game(page, 'g => g.drive.player.s + 15');
    const standing = setInterval(() => other.say({ k: 's', s: [other.clock(), s, -2, 0, 0, 0, 0, 1, -1] }), 100);
    await page.locator('.name-tag', { hasText: 'Ben' }).waitFor();
    await page.locator('#hud-room', { hasText: 'Ben' }).waitFor();
    assert.match(await page.locator('#hud-room').textContent(), /Test run\s*2\/15\s*Ben/);
    await page.keyboard.press('t');
    assert.equal(await game(page, 'g => g.drive.weather.name'), 'Rain');
    clearInterval(standing);
    await page.keyboard.press('i');
    await page.locator('#btn-room-leave').click();
    await page.keyboard.press('Escape');
    await inState(page, 'driving');
    assert.equal(await game(page, 'g => g.session === null && g.drive.weather.name'), 'Afternoon');
  } finally {
    other.close();
    rooms.kill();
  }
});

/** Somebody else, who only knows how to talk to the room server. */
class Stranger {
  constructor(port) {
    this.port = port;
    this.offset = 0;
  }

  open() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(`ws://localhost:${this.port}`);
      this.socket.onerror = reject;
      this.socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.k === 'pong') this.offset = message.now - performance.now();
        if (message.k !== 'rooms') return;
        this.say({ k: 'ping', t: 0 });
        resolve(message);
      };
    });
  }

  clock() {
    return (performance.now() + this.offset) / 1000;
  }

  say(message) {
    this.socket.send(JSON.stringify(message));
  }

  close() {
    this.socket?.close();
  }
}

const chosen = checks.filter(({ name }) => name.includes(process.argv[2] || ''));
let failed = 0;

async function runNext() {
  const next = chosen.shift();
  if (!next) return;
  const { name, run, options: { allow, ...contextOptions } } = next;
  const context = await browser.newContext({ viewport: { width: 640, height: 400 }, ...contextOptions });
  const page = await context.newPage();
  page.setDefaultTimeout(PATIENCE);
  const complaints = [];
  page.on('pageerror', (error) => complaints.push(error.stack));
  page.on('console', (message) => {
    const said = message.text();
    // The software renderer used in tests comments on its own speed
    if (!['error', 'warning'].includes(message.type()) || /GPU stall|swiftshader/i.test(said)) return;
    if (!allow || !allow.test(said)) complaints.push(`${message.type()}: ${said}`);
  });
  const start = Date.now();
  try {
    await run(page);
    assert.deepEqual(complaints, []);
    console.log(`ok      ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
  } catch (error) {
    failed++;
    console.log(`FAILED  ${name}\n${error.message}\n${complaints.join('\n')}`);
  }
  await context.close();
  await runNext();
}

await Promise.all(Array.from({ length: AT_ONCE }, runNext));
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;

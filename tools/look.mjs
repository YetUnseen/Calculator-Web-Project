/**
 * Takes pictures of the built game, and measures what a frame costs. Needs Playwright and a fresh `npm run build`.
 *
 *   node tools/look.mjs out/ garage:m5_v8 garage:m5_v8:2.4 D100:21000 COAST:3000:camera=2,weather=1
 *
 * Every shot is `garage:<car id>[:<angle>[:<height>]]`, `traffic:<archetype>[@far][:<angle>[:<height>]]` for a car as it looks among
 * the others and from far away, or `<road>:<metres along it>[:key=value,...]`, with the keys
 * camera 0-3 | weather 0-5 | car | cars=0 for an empty road | near=taxi+van for traffic of these kinds only | d (metres to the right) | yaw, pitch, up, back, side: a free
 * camera beside the car. Options: --tier=HIGH --size=1280x720 --scale=1 --measure. Prints one line for every shot.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2), shots = args.filter((a) => !a.startsWith('--'));
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const [width, height] = option('size', '1280x720').split('x').map(Number);
const out = shots.shift(), measure = args.includes('--measure');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--mute-audio', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(option('scale', 1)) });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text())) console.log('CONSOLE', m.text()); });
page.on('pageerror', (e) => console.log('ERROR', e.message));
await page.goto(`file://${fileURLToPath(new URL('../index.html', import.meta.url))}?debug`);
await page.waitForFunction(() => window.__HIGHWAY_GAME__, null, { timeout: 90000 });
await page.keyboard.type('190311');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.documentElement.dataset.state === 'driving', null, { timeout: 120000 });
await page.addStyleTag({ content: 'body.bare #game > :not(canvas) { visibility: hidden !important }' });

await page.evaluate((tier) => {
  const g = window.__HIGHWAY_GAME__;
  g.loop.stop();
  g.loop.start = () => {};
  g.view.quality.setMode(tier);
}, option('tier', 'HIGH'));

/** The processor's work while driving at speed, the road being built ahead included. Few pixels: there is no graphics card here. */
function work() {
  const g = window.__HIGHWAY_GAME__, { view, drive } = g, { width, height } = view, { info } = view.renderer, frames = 90;
  view.resize(256, 144, 0);
  g.draw(0);
  const list = [];
  for (let i = 0; i < frames; i++) {
    const t = performance.now();
    drive.player.speed = 45;
    drive.step(1 / 60);
    g.draw(1 / 60);
    list.push(performance.now() - t);
  }
  list.sort((x, y) => x - y);
  let simMs = performance.now();
  for (let i = 0; i < 240; i++) drive.step(1 / 60);
  simMs = (performance.now() - simMs) / 240;
  view.resize(width, height, 0);
  globalThis.gc?.();
  return {
    cpuMs: +list[frames >> 1].toFixed(2), cpu95Ms: +list[Math.floor(frames * 0.95)].toFixed(2), cpuMaxMs: +list[frames - 1].toFixed(1), simMs: +simMs.toFixed(3),
    heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), geometries: info.memory.geometries, textures: info.memory.textures
  };
}

for (const shot of shots) {
  const [kind, a, b, c] = shot.split(':');
  const name = shot.replace(/[:=,]+/g, '_');
  const result = await page.evaluate(async ({ kind, a, b, c }) => {
    const g = window.__HIGHWAY_GAME__, { view, economy, drive } = g;
    document.body.classList.add('bare');
    const { info } = view.renderer;
    const count = (draw) => {
      info.autoReset = false;
      info.reset();
      draw();
      const { calls, triangles } = info.render;
      info.autoReset = true;
      return { calls, triangles };
    };
    if (kind === 'garage' || kind === 'traffic') {
      if (g.state !== 'garage') g.setState('garage');
      const before = economy.state.activeCarId;
      if (kind === 'garage') {
        if (!economy.state.ownedCars.includes(a)) economy.state.ownedCars.push(a);
        economy.state.activeCarId = a;
      }
      const t = performance.now();
      if (kind === 'garage') view.setGarageCar(economy.getActiveCarSpecs());
      else {
        const { showroom } = view, body = view.fleet.get(a.replace('@far', '')), look = economy.getActiveCarSpecs();
        if (showroom.stand) showroom.stand.near.mesh.removeFromParent(), showroom.stand.far?.mesh.removeFromParent();
        showroom.setCar({ ...look, name: a, archetype: body.id }, 512);
        const Made = body.constructor, model = new Made(body.id, 1, 'traffic', 512), far = a.endsWith('@far');
        showroom.stand = model;
        showroom.scene.add(model.mesh);
        showroom.car.model.dispose = () => { for (const m of [showroom.car.model.mesh, ...showroom.car.model.windows]) m.visible = false; return []; };
        for (const m of [showroom.car.model.mesh, ...showroom.car.model.windows]) m.removeFromParent();
        model.dispose = () => [];
        Object.assign(showroom.car, { model, setInside() {} });
        // Those of the traffic have plates of their own
        if (model.plates) showroom.car.plates.clear();
        if (far) { const add = model.add; model.add = (m, p, l, s) => add.call(model, m, p, l, s, true); }
      }
      const makeMs = Math.round(performance.now() - t);
      economy.state.activeCarId = before;
      const { showroom } = view;
      while (!showroom.car.model.whole) await new Promise((done) => setTimeout(done, 30));
      view.setGarageFrame({ left: 0, top: 0, right: view.width, bottom: view.height });
      showroom.fade = 0; showroom.spin = 0; showroom.idle = -1e9;
      showroom.angle = b === undefined ? 0.72 : Number(b);
      showroom.height = c === undefined ? 0.13 : Number(c);
      view.drawGarage(0); view.drawGarage(0);
      return { makeMs, ...count(() => view.drawGarage(0)) };
    }
    const more = Object.fromEntries((b ?? '').split(',').filter(Boolean).map((x) => x.split('=')));
    if (g.state !== 'driving') g.setState('driving');
    if (more.car) { economy.state.ownedCars.push(more.car); economy.state.activeCarId = more.car; view.setCar(economy.getActiveCarSpecs()); drive.changeCar(); }
    while (!view.car.model.whole) await new Promise((done) => setTimeout(done, 30));
    economy.settings.road = kind;
    g.chooseRoad();
    view.route.startS = Number(a);
    economy.settings.camera = Number(more.camera ?? 0);
    // All traffic of these kinds, in turns
    const list = more.near?.split('+');
    let turn = 0;
    if (list) drive.traffic.pickArchetypeForLane = () => list[turn++ % list.length];
    else delete drive.traffic.pickArchetypeForLane;
    g.restartDrive();
    g.applyWeather(Number(more.weather ?? 0));
    const { player, traffic } = drive;
    if (more.cars === '0') { traffic.vehicles.length = 0; traffic.targetCount = 0; }
    if (more.d !== undefined) player.d = Number(more.d);
    const s = player.s;
    for (let i = 0; i < 90; i++) { drive.step(1 / 60); if (more.cars === '0') traffic.vehicles.length = 0; }
    player.s = s;
    g.alpha = 1;
    // A free camera
    const { rig, camera } = view;
    rig.free ??= rig.update;
    rig.update = function (...all) {
      rig.free.apply(this, all);
      if (more.yaw === undefined && more.up === undefined && more.back === undefined) return;
      const P = camera.position.constructor;
      const eye = new P(Number(more.side ?? 0), Number(more.up ?? 2), Number(more.back ?? 6)).applyMatrix4(view.car.ground);
      const yaw = Number(more.yaw ?? 0) * Math.PI / 180, pitch = Number(more.pitch ?? 0) * Math.PI / 180;
      const to = new P(Number(more.side ?? 0) + Math.sin(yaw) * Math.cos(pitch), Number(more.up ?? 2) + Math.sin(pitch), Number(more.back ?? 6) - Math.cos(yaw) * Math.cos(pitch)).applyMatrix4(view.car.ground);
      camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(to); camera.updateMatrixWorld();
    };
    for (let i = 0; i < 40 && view.world.unfinished.length; i++) g.draw(1 / 60);
    g.draw(1 / 60); g.draw(1 / 60); g.draw(0);
    return count(() => g.draw(0));
  }, { kind, a, b, c });
  await page.screenshot({ path: `${out}/${name}.png`, timeout: 90000 });
  if (measure && /^(D100|COAST)$/.test(kind)) Object.assign(result, await page.evaluate(work));
  console.log(name, JSON.stringify(result));
}
await browser.close();

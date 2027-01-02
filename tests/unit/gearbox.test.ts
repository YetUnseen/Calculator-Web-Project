import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MANUAL_VERSIONS, PLAYER_CARS } from '../../src/data/cars';
import { gearAt, placeOf } from '../../src/input/gate';
import { cleanDriver, cleanRoom } from '../../src/online/protocol';
import { migrateSave, SaveFile, STORAGE_KEY } from '../../src/save/saveData';
import { Drive } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';

const fresh = () => new HighwayEconomy(new SaveFile(null));
const withSave = (save: object) => {
  const economy = fresh();
  economy.state = migrateSave(save);
  return economy;
};
function driving(car = 'starter_hatch') {
  const economy = fresh(), route = new CityRouteController();
  economy.state.bank = 1e6;
  economy.buyCar(car);
  const problems: string[] = [];
  const drive = new Drive(route, new RoadFeatures(route), economy, { shiftGrind: ({ reason }: { reason: string }) => problems.push(reason) }, 3);
  drive.trafficLevel = -1;
  drive.restart();
  const go = (seconds: number, input: Partial<Drive['input']> = {}) => {
    Object.assign(drive.input, { throttle: 0, brake: 0, clutch: false, handbrake: false, ...input });
    for (let i = 0; i < seconds * 60; i++) drive.step(1 / 60);
  };
  return { drive, economy, player: drive.player, problems, go };
}

test('every car shifts by itself until its driver wants something else, and then every car does that', () => {
  const economy = fresh();
  economy.state.bank = 1e7;
  for (const { id, secretUnlock } of PLAYER_CARS) {
    if (secretUnlock) continue;
    assert.ok(economy.buyCar(id).ok, id);
    assert.equal(economy.getTransmission(), 'AUTO', id);
    for (const mode of ['SEMI', 'MANUAL', 'AUTO'] as const) {
      assert.ok(economy.setTransmission(mode), `${id} ${mode}`);
      assert.equal(economy.getTransmission(), mode);
    }
  }
  economy.setTransmission('MANUAL');
  economy.selectCar('starter_hatch');
  assert.equal(economy.getTransmission(), 'MANUAL');
  assert.equal(economy.getActiveCarSpecs().gearCount, 6);
  assert.equal(new Set(PLAYER_CARS.map(({ id }) => id)).size, PLAYER_CARS.length);
  assert.ok(!PLAYER_CARS.some(({ id, name }) => id in MANUAL_VERSIONS || /manual/i.test(name)));
});

test('changing the gearbox on the move keeps the car going', () => {
  const { drive, player, go } = driving('m5_v8');
  go(8, { throttle: 1 });
  const before = player.speedKmh;
  assert.ok(before > 90 && player.gear > 2);
  for (const mode of ['MANUAL', 'AUTO', 'SEMI', 'AUTO', 'MANUAL'] as const) {
    assert.ok(drive.setTransmission(mode));
    assert.equal(player.transmissionMode, mode);
    go(0.5, { throttle: 0.6 });
    assert.ok(player.speedKmh > before - 3 && player.gear > 1, `${mode}: ${player.speedKmh} km/h in ${player.gear}`);
  }
  // Out of neutral there is always a gear that fits
  go(0.1, { clutch: true });
  assert.ok(drive.putInGear(0));
  go(0.2);
  assert.equal(player.getGearDisplay(), 'N');
  drive.setTransmission('AUTO');
  go(0.5, { throttle: 0.5 });
  assert.ok(player.gear > 1 && player.rpmNorm < 1, `gear ${player.gear} at ${player.rpm} rpm`);
});

test('the best automatic has more gears than the stick, and none is lost on the way', () => {
  const { drive, economy, player, go } = driving('m5_v8');
  economy.state.carUpgrades.m5_v8.transmission = 4;
  drive.fitCar();
  assert.equal(player.gearCount, 8);
  go(40, { throttle: 1 });
  assert.ok(player.gear >= 7, `only ${player.gear}`);
  drive.setTransmission('MANUAL');
  assert.equal(player.gearCount, 6);
  assert.equal(player.gear, 6);
});

test('the stick goes straight into a gear with the clutch down, and nowhere without it', () => {
  const { drive, player, problems, go } = driving();
  drive.setTransmission('MANUAL');
  go(0.1);
  assert.equal(drive.putInGear(3), false);
  go(0.1, { clutch: true });
  assert.equal(player.gear, 1);
  assert.ok(drive.putInGear(3));
  go(0.1, { clutch: true });
  assert.ok(drive.putInGear(0) && drive.putInGear(-1));
  go(0.3);
  assert.equal(player.getGearDisplay(), 'R');
  go(1, { throttle: 0.6 });
  assert.ok(player.speed < -1, 'backs up');
  go(3, { brake: 1 });
  go(0.1, { clutch: true });
  drive.putInGear(1);
  go(4, { throttle: 1 });
  go(0.1, { clutch: true });
  for (const gear of [2, 3, 4]) assert.ok(drive.putInGear(gear));
  player.speed = 45;
  assert.equal(drive.putInGear(1), false, 'first gear at 160 km/h');
  go(0.05, { clutch: true });
  assert.equal(drive.putInGear(-1), false, 'reverse at 160 km/h');
  go(0.05, { clutch: true });
  assert.equal(player.gear, 4);
  assert.deepEqual(problems, ['no_clutch', 'overrev', 'moving']);
  drive.setTransmission('SEMI');
  assert.equal(drive.putInGear(5), false, 'no stick there');
});

test('the gate on the screen: every gear is where it is drawn, and neutral between the rows', () => {
  for (const gear of [-1, 0, 1, 2, 3, 4, 5, 6]) assert.equal(gearAt(...placeOf(gear)), gear);
  // A thumb that goes past the edge, or that is not quite there
  assert.equal(gearAt(-40, -30), 1);
  assert.equal(gearAt(300, 200), -1);
  assert.equal(gearAt(300, -20), 5);
  assert.equal(gearAt(66, 30), 3);
  for (let x = 0; x <= 160; x += 10) assert.equal(gearAt(x, 56), 0);
});

test('whoever bought a manual version keeps the car and everything done to it', () => {
  const economy = withSave({
    bank: 50, activeCarId: 'm5_v8_manual', ownedCars: ['starter_hatch', 'm5_v8_manual', 'jdm_coupe'], transmissionMode: 'SEMI',
    carUpgrades: { m5_v8_manual: { engine: 3 } }, carPaints: { m5_v8_manual: 0x112233 }, carCustom: { m5_v8_manual: { plateText: '34 ABC' } }
  });
  const { state } = economy;
  assert.deepEqual(state.ownedCars, ['starter_hatch', 'm5_v8', 'jdm_coupe']);
  assert.equal(state.activeCarId, 'm5_v8');
  assert.equal(state.carUpgrades.m5_v8.engine, 3);
  assert.equal(state.carPaints.m5_v8, 0x112233);
  assert.equal(state.carCustom.m5_v8.plateText, '34 ABC');
  assert.equal(state.bank, 50);
  assert.ok(!JSON.stringify(state).includes('_manual'));
});

test('whoever had both keeps the one driven last and gets the other one\'s money back', () => {
  const both = { bank: 100, ownedCars: ['starter_hatch', 'm_coupe', 'm_coupe_manual'], carUpgrades: { m_coupe: { brakes: 2 }, m_coupe_manual: { engine: 1, tires: 1 } } };
  const one = withSave({ ...both, activeCarId: 'starter_hatch' }).state;
  assert.deepEqual(one.ownedCars, ['starter_hatch', 'm_coupe']);
  assert.equal(one.carUpgrades.m_coupe.brakes, 2);
  assert.equal(one.bank, 100 + 13000 + 650 + 550);
  const other = withSave({ ...both, activeCarId: 'm_coupe_manual' }).state;
  assert.deepEqual([other.activeCarId, other.ownedCars.length, other.carUpgrades.m_coupe.engine, other.carUpgrades.m_coupe.brakes], ['m_coupe', 2, 1, 0]);
  assert.equal(other.bank, 100 + 14000 + 500 + 1250);
});

test('that happens once: loading the new save again changes nothing, and the choice of a stick stays', () => {
  const kept = new Map<string, string>([[STORAGE_KEY, JSON.stringify({ bank: 7, ownedCars: ['starter_hatch', 'drift_s15', 'drift_s15_manual'], transmissionMode: 'MANUAL', settings: { bindings: { ignition: 'Enter' } } })]]);
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as unknown as Storage;
  const first = new HighwayEconomy(new SaveFile(storage));
  assert.equal(first.state.bank, 14107);
  // It did nothing in the version this save is from
  assert.equal(first.getTransmission(), 'AUTO');
  first.setTransmission('MANUAL');
  const second = new HighwayEconomy(new SaveFile(storage));
  assert.equal(second.state.bank, 14107);
  assert.equal(second.getTransmission(), 'MANUAL');
  assert.deepEqual(second.state.ownedCars, ['starter_hatch', 'drift_s15']);
});

test('a save from before all that keeps the gearbox its player chose', () => {
  assert.equal(withSave({ transmissionMode: 'MANUAL' }).getTransmission(), 'MANUAL');
  assert.equal(withSave({ transmissionMode: 'SEMI' }).getTransmission(), 'SEMI');
  assert.equal(withSave({}).getTransmission(), 'AUTO');
});

test('a room can ask for shifting, and afterwards everyone has their own choice back', () => {
  const economy = fresh();
  economy.gearboxRule = 'SHIFT';
  assert.equal(economy.getTransmission(), 'SEMI');
  assert.equal(economy.setTransmission('AUTO'), false);
  economy.gearboxRule = 'MANUAL';
  assert.equal(economy.getTransmission(), 'MANUAL');
  assert.equal(economy.setTransmission('SEMI'), false);
  assert.equal(economy.getActiveCarSpecs().gearCount, 6);
  economy.gearboxRule = 'ANY';
  assert.equal(economy.getTransmission(), 'AUTO');
});

test('rooms and drivers of before with a manual version have the car itself now', () => {
  assert.deepEqual(cleanRoom({ cars: ['m5_v8_manual', 'm5_v8', 'hyper_gt'] }).cars, ['m5_v8', 'hyper_gt']);
  assert.equal(cleanDriver({ car: 'jdm_coupe_manual' }).car, 'jdm_coupe');
  assert.equal(cleanDriver({ car: 'nonsense' }).car, PLAYER_CARS[0].id);
});

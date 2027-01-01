import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cabinOf } from '../../src/cockpit/cabins';
import { PLAYER_CARS } from '../../src/data/cars';
import { cleanRoom, roomCars } from '../../src/online/protocol';
import { migrateSave, SaveFile } from '../../src/save/saveData';
import { HighwayEconomy } from '../../src/sim/economy';

const byId = (id: string) => PLAYER_CARS.find((car) => car.id === id)!;
const withCar = (id: string) => {
  const economy = new HighwayEconomy(new SaveFile(null));
  economy.state.bank = 100000;
  assert.ok(economy.buyCar(id).ok, id);
  return economy;
};

test('the cheap cars are manual, and the others shift by themselves unless bought as a manual', () => {
  for (const car of PLAYER_CARS) {
    const twin = car.id !== car.model;
    assert.equal(car.gearbox === 'MANUAL', car.group === 'street' || twin, car.id);
    assert.equal(new Set(PLAYER_CARS.map(({ id }) => id)).size, PLAYER_CARS.length);
    if (!twin) continue;
    const own = byId(car.model), cheaper = 1 - car.price / own.price;
    assert.ok(cheaper >= 0.05 && cheaper <= 0.1, `${car.id} costs ${Math.round(cheaper * 100)} % less`);
    assert.deepEqual([car.archetype, car.baseAccel, car.group], [own.archetype, own.baseAccel, own.group]);
  }
  assert.ok(PLAYER_CARS.filter(({ id, model }) => id !== model).length >= 5);
});

test('inside there is what the gearbox needs: a stick and no paddles, or the other way round', () => {
  for (const { id, archetype, gearbox } of PLAYER_CARS) {
    if (archetype === 'big_rig') continue;
    const { lever, paddles } = cabinOf(archetype, gearbox);
    assert.equal(lever === 'stick', gearbox === 'MANUAL', id);
    assert.equal(paddles, gearbox === 'PADDLES', id);
  }
});

test('only a car with paddles leaves a choice', () => {
  const manual = withCar('m5_v8_manual');
  assert.equal(manual.getTransmission(), 'MANUAL');
  for (const mode of ['AUTO', 'SEMI', 'MANUAL'] as const) assert.equal(manual.setTransmission(mode), false);
  assert.equal(manual.getActiveCarSpecs().gearCount, 6);

  const plain = withCar('drift_s15');
  assert.equal(plain.setTransmission('SEMI'), false);
  assert.equal(plain.getTransmission(), 'AUTO');

  const paddles = withCar('m5_v8');
  assert.equal(paddles.getTransmission(), 'AUTO');
  assert.ok(paddles.setTransmission('SEMI'));
  assert.equal(paddles.setTransmission('MANUAL'), false);
  assert.equal(paddles.getTransmission(), 'SEMI');
  // The other car of the player still shifts its own way, and the choice is there again afterwards
  paddles.selectCar('starter_hatch');
  assert.equal(paddles.getTransmission(), 'MANUAL');
  paddles.selectCar('m5_v8');
  assert.equal(paddles.getTransmission(), 'SEMI');
});

test('an old save keeps its cars: the better ones as automatics', () => {
  const state = migrateSave({ bank: 50, activeCarId: 'm5_v8', ownedCars: ['starter_hatch', 'm5_v8', 'jdm_coupe'], carUpgrades: { m5_v8: { engine: 3 } }, transmissionMode: 'MANUAL' });
  const economy = new HighwayEconomy(new SaveFile(null));
  economy.state = state;
  assert.deepEqual(state.ownedCars, ['starter_hatch', 'm5_v8', 'jdm_coupe']);
  assert.equal(economy.getTransmission(), 'AUTO');
  assert.equal(economy.getUpgrades('m5_v8').engine, 3);
  assert.equal(economy.isOwned('m5_v8_manual'), false);
});

test('a room for manual cars has manual cars, whatever was picked', () => {
  const room = (rules: object) => roomCars(cleanRoom(rules));
  assert.deepEqual(room({ gearbox: 'ANY' }), []);
  assert.deepEqual(room({ gearbox: 'ANY', cars: ['m5_v8'] }), ['m5_v8']);
  assert.ok(room({ gearbox: 'MANUAL' }).every((id) => byId(id).gearbox === 'MANUAL'));
  assert.ok(room({ gearbox: 'SHIFT' }).every((id) => byId(id).gearbox !== 'AUTO'));
  assert.deepEqual(room({ gearbox: 'MANUAL', cars: ['m5_v8', 'starter_hatch'] }), ['starter_hatch']);
  assert.deepEqual(room({ gearbox: 'MANUAL', cars: ['m5_v8'] }), ['m5_v8_manual']);
  // There is no manual one of it
  assert.deepEqual(room({ gearbox: 'MANUAL', cars: ['hyper_gt'] }), ['hyper_gt']);
});

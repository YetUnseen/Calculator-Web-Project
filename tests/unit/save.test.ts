import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STYLE_FIELDS } from '../../src/data/styling';
import { IMPOUND_MOST, SaveFile, STORAGE_KEY, createDefaultState, migrateSave } from '../../src/save/saveData';

function memory(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  return Object.assign({
    getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value)
  } as Storage, { data });
}

test('a save comes back the way it was stored', () => {
  const file = new SaveFile(memory());
  const state = createDefaultState();
  state.bank = 1234.5;
  state.settings.muted = true;
  state.settings.bindings.horn = 'KeyO';
  file.save(state);
  assert.deepEqual(file.load(), state);
});

test('a key for something that is gone does not touch the rest of a save', () => {
  const stored = createDefaultState();
  stored.bank = 52000;
  stored.settings.bindings.horn = 'KeyO';
  stored.settings.camera = 2;
  const old = { ...stored, settings: { ...stored.settings, bindings: { ...stored.settings.bindings, calculator: 'Backquote' } } };
  assert.deepEqual(new SaveFile(memory({ [STORAGE_KEY]: JSON.stringify(old) })).load(), stored);
});

test('a car that the police have is remembered, and nonsense about one is not', () => {
  const state = createDefaultState(), [car] = state.ownedCars;
  const load = (impound: unknown) => new SaveFile(memory({ [STORAGE_KEY]: JSON.stringify({ ...state, impound }) })).load().impound;
  assert.deepEqual(load({ car, metres: 3200.5 }), { car, metres: 3200.5 });
  assert.deepEqual(load({ car, metres: 1e9 }), { car, metres: IMPOUND_MOST });
  for (const wrong of [undefined, null, 'x', { car: 'not mine', metres: 100 }, { car, metres: -4 }, { car, metres: 'far' }]) assert.equal(load(wrong), null);
});

test('how loud each sound is gets remembered, and a save from before there was that stays as loud as it was', () => {
  const load = (sound: unknown) => migrateSave({ settings: { sound } }).settings.sound;
  const usual = { all: 1, engine: 1, traffic: 1, road: 1, effects: 1 };
  assert.deepEqual(load(undefined), usual);
  assert.deepEqual(load({ ...usual, all: 0, road: 1.35 }), { ...usual, all: 0, road: 1.35 });
  assert.deepEqual(load({ all: 'loud', engine: -3, traffic: 90, road: NaN }), { ...usual, engine: 0, traffic: 1.5 });
});

test('a save from the original game keeps everything and gains the new settings', () => {
  const old = {
    bank: 9100, activeCarId: 'sport_sedan', ownedCars: ['starter_hatch', 'sport_sedan'],
    carUpgrades: { sport_sedan: { engine: 3, brakes: 2 } }, carPaints: { sport_sedan: 0x2563eb },
    transmissionMode: 'DCT', gaugeStyle: 'analog', seatConfig: { y: 0, z: 0, pitchDeg: 0, fov: 68 },
    totalDistanceKm: 41.5, crashStreak: 2, stats: { citiesVisited: 6 }
  };
  const state = migrateSave(old);
  assert.equal(state.bank, 9100);
  assert.equal(state.activeCarId, 'sport_sedan');
  assert.equal(state.carUpgrades.sport_sedan.engine, 3);
  assert.equal(state.carUpgrades.sport_sedan.turbo, 0);
  assert.equal(state.transmissionMode, 'SEMI');
  assert.equal(state.gaugeStyle, 'analog');
  assert.equal(state.seatConfig.fov, 74);
  assert.equal(state.totalDistanceKm, 41.5);
  assert.equal(state.stats.citiesVisited, 6);
  assert.deepEqual(state.settings, createDefaultState().settings);
});

test('nonsense in a save is replaced, never trusted', () => {
  const state = migrateSave({
    bank: 'lots', activeCarId: 'tank', ownedCars: ['tank', 7], carUpgrades: { starter_hatch: { engine: 99 } },
    settings: { camera: 12, quality: 'MAX', bindings: { horn: '<script>' } }
  });
  assert.equal(state.bank, 0);
  assert.equal(state.activeCarId, 'starter_hatch');
  assert.deepEqual(state.ownedCars, ['starter_hatch']);
  assert.equal(state.carUpgrades.starter_hatch.engine, 4);
  assert.equal(state.settings.camera, 3);
  assert.equal(state.settings.quality, 'AUTO');
  assert.equal(state.settings.bindings.horn, 'KeyH');
  for (const broken of [null, 5, 'x', []]) assert.deepEqual(migrateSave(broken), createDefaultState());
});

test('graphics quality is kept, and its old second name for low still works', () => {
  const quality = (stored: string) => migrateSave({ settings: { quality: stored } }).settings.quality;
  assert.equal(quality('VERY_LOW'), 'VERY_LOW');
  assert.equal(quality('I5_FAST'), 'LOW');
});

test('an unreadable save is set aside, not lost', () => {
  const storage = memory({ [STORAGE_KEY]: '{"bank": 50' });
  assert.deepEqual(new SaveFile(storage).load(), createDefaultState());
  assert.equal(storage.data.get(`${STORAGE_KEY}_unreadable`), '{"bank": 50');
});

test('blocked or full storage does not stop the game', () => {
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('full'); } } as unknown as Storage;
  assert.deepEqual(new SaveFile(broken).load(), createDefaultState());
  assert.equal(new SaveFile(broken).save(createDefaultState()), false);
  assert.equal(new SaveFile(null).save(createDefaultState()), false);
});

test('a player who already uses the handbrake key for something else keeps it', () => {
  const old = migrateSave({ settings: { bindings: { horn: 'Space' } } }).settings.bindings;
  assert.equal(old.horn, 'Space');
  assert.notEqual(old.handbrake, 'Space');
  assert.equal(migrateSave({ settings: { bindings: {} } }).settings.bindings.handbrake, 'Space');
});

test('number plates say only what fits on them', () => {
  const id = createDefaultState().activeCarId;
  const { [id]: custom } = migrateSave({ carCustom: { [id]: { plateText: '34 <b>özel</b> 1903 2024' } } }).carCustom;
  assert.equal(custom.plateText, '34 BÖZELB');
});

test('a save from before there was so much to choose keeps its style, and gets the rest as new', () => {
  const id = createDefaultState().activeCarId;
  const { [id]: custom } = migrateSave({ carCustom: { [id]: { rim: 'bronze', stripe: 'red', wheels: 'square', plate: 'X' } } }).carCustom;
  assert.equal(custom.rim, 'bronze');
  assert.equal(custom.stripe, 'red');
  assert.equal(custom.wheels, 'stock');
  assert.equal(custom.plate, 'stock');
  assert.equal(custom.plateText, '');
  assert.deepEqual(Object.keys(custom).sort(), [...STYLE_FIELDS, 'plateText'].sort());
});

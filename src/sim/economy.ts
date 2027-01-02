import { CHASSIS } from '../data/chassis';
import { clamp } from '../core/math';
import { nextDay } from '../data/daily';
import { goalOf, type Goal, type GoalId } from '../data/goals';
import type { CarSpecs, GearboxRule, TransmissionMode } from './types';
import {
  makeDefaultUpgrades, sanitizeSeatConfig, DEFAULT_SEAT_CONFIG, IMPOUND_MOST,
  GAUGE_STYLES, TRANSMISSION_MODES,
  type GaugeStyle, type SaveFile, type SaveState, type SeatConfig, type Settings
} from '../save/saveData';
import { PLAYER_CARS, UPGRADE_DEFS, MAX_UPGRADE_LEVEL, SECRET_TRUCK_ID, type CarDef, type UpgradeKey } from '../data/cars';
import { cleanPlate, makeDefaultCustom, STYLING, styleRow, type CustomStyle, type StyleField } from '../data/styling';

export const CRASH_UNLOCK_TARGET = 3;
/** What somebody drives whose own car the police keep, and for how many metres. */
export const LOANER_ID = 'atmaca_sl', IMPOUND_METRES = 5000;

function estimateZeroTo100(topSpeedKmh: number, accelPower: number, gripMult: number) {
  const maxV = Math.max(40, topSpeedKmh / 3.6);
  const launchG = Math.min(accelPower * 0.72, 9.81 * clamp(0.55 + 0.52 * gripMult, 0.45, 1.18));
  const midU = clamp(15.5 / maxV, 0.08, 0.58);
  const decayMid = 1 / (1 + 2.85 * Math.pow(midU, 1.35));
  const avgAccel = Math.max(1.2, launchG * (0.56 + 0.48 * decayMid) - 0.36);
  return Math.round((27.78 / avgAccel) * 10) / 10;
}

/** Money, cars, upgrades and the clean-driving streak. */
export class HighwayEconomy {
  cleanPasses: number;
  cleanMeters: number;
  streakMult: number;
  sessionFineCount: number;
  sessionFines: number;
  sessionEarned: number;
  _unsaved: boolean;
  state: SaveState;
  saveFile: SaveFile;

  /** @param {SaveFile} saveFile */
  constructor(saveFile: SaveFile) {
    this.saveFile = saveFile;
    this.state = saveFile.load();
    this._unsaved = false;
    this.resetSession();
  }

  /** Writes the save now. */
  save() {
    this._unsaved = false;
    this.saveFile.save(this.state);
  }

  /** Writes the save if driving has changed anything since the last time. */
  saveIfChanged() {
    if (this._unsaved) this.save();
  }

  get settings() {
    return this.state.settings;
  }

  changeSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.state.settings[key] = value;
    this.save();
  }

  _earn(amount: number) {
    this.state.bank += amount;
    this.sessionEarned += amount;
    this._unsaved = true;
    return amount;
  }

  resetSession() {
    this.sessionEarned = 0;
    this.sessionFines = 0;
    this.sessionFineCount = 0;
    this.streakMult = 1.0;
    this.cleanMeters = 0;
    this.cleanPasses = 0;
  }

  getBank() {
    return Math.floor(this.state.bank);
  }

  resetCrashStreak() {
    if (this.state.crashStreak !== 0) {
      this.state.crashStreak = 0;
      this.save();
    }
  }

  recordCrash() {
    this.onCollision();
    this.state.crashStreak = this.state.crashStreak + 1;
    let unlockedCar: CarDef | null = null;
    if (this.state.crashStreak >= CRASH_UNLOCK_TARGET && !this.isOwned(SECRET_TRUCK_ID)) {
      unlockedCar = this.getCarDef(SECRET_TRUCK_ID);
      this._addCar(unlockedCar);
    }
    this.save();
    return { crashStreak: this.state.crashStreak, unlockedCar };
  }

  _addCar(def: CarDef) {
    this.state.ownedCars.push(def.id);
    this.state.carUpgrades[def.id] = makeDefaultUpgrades();
    this.state.carPaints[def.id] = def.defaultColor;
    this.state.carCustom[def.id] = makeDefaultCustom();
  }

  getCarDef(carId: string) {
    return PLAYER_CARS.find((c) => c.id === carId) || PLAYER_CARS[0];
  }

  isOwned(carId: string) {
    return this.state.ownedCars.includes(carId);
  }

  // Cars in the shop that are not owned yet have no entry, so they show as standard

  /** A car lent by a room, driven in place of the player's own. */
  lent: string | null = null;
  /** The car the player drives while the police keep the keys to their own, or null. */
  get loaner() {
    return this.state.impound && !this.lent ? LOANER_ID : null;
  }

  /** The police keep the player's car, or keep it for longer. Gives how many metres until it is back. */
  holdCar() {
    const { state } = this, { impound } = state;
    state.impound = { car: impound?.car ?? state.activeCarId, metres: Math.min(IMPOUND_MOST, (impound?.metres ?? 0) + IMPOUND_METRES) };
    this.save();
    return state.impound.metres;
  }

  /** So many metres in the loaner. Gives whether that was the last of them. */
  driveLoaner(metres: number) {
    const { impound } = this.state;
    if (!impound) return false;
    impound.metres -= metres;
    this._unsaved = true;
    if (impound.metres > 0) return false;
    this.state.impound = null;
    this.save();
    return true;
  }

  /** A room lets every car drive as it left the factory. */
  asMade = false;

  getUpgrades(carId = this.state.activeCarId) {
    return this.state.carUpgrades[carId] || makeDefaultUpgrades();
  }

  getPaint(carId = this.state.activeCarId) {
    const paint = this.state.carPaints[carId];
    return paint !== undefined ? paint : this.getCarDef(carId).defaultColor;
  }

  getCustomization(carId = this.state.activeCarId): CustomStyle {
    return this.state.carCustom[carId] || makeDefaultCustom();
  }

  setCustomization(carId: string, field: StyleField, value: string) {
    if (!this.isOwned(carId) || !(field in STYLING) || !styleRow(field).options.some((item) => item.id === value)) return false;
    this.state.carCustom[carId][field] = value;
    this.save();
    return true;
  }

  setPlateText(carId: string, text: string) {
    if (!this.isOwned(carId)) return false;
    this.state.carCustom[carId].plateText = cleanPlate(text).trim();
    this.save();
    return true;
  }

  /** Puts the car back to how it left the factory, paint included. */
  resetCustomization(carId: string) {
    if (!this.isOwned(carId)) return;
    this.state.carCustom[carId] = makeDefaultCustom();
    this.state.carPaints[carId] = this.getCarDef(carId).defaultColor;
    this.save();
  }

  /** What a room wants: everyone as they like, shifting for themselves, or with the clutch. */
  gearboxRule: GearboxRule = 'ANY';

  /** How the car shifts: as the player wants it, as far as the room allows that. By itself unless they chose otherwise. */
  getTransmission(): TransmissionMode {
    const { gearboxRule: rule, state: { transmissionMode: wanted } } = this;
    return rule === 'MANUAL' ? 'MANUAL' : rule === 'SHIFT' && wanted === 'AUTO' ? 'SEMI' : wanted;
  }

  /** Whether the room allows that gearbox. Without a room all of them are. */
  allows(mode: TransmissionMode) {
    return this.gearboxRule === 'ANY' || mode === 'MANUAL' || (this.gearboxRule === 'SHIFT' && mode === 'SEMI');
  }

  setTransmission(mode: TransmissionMode) {
    if (!TRANSMISSION_MODES.includes(mode) || !this.allows(mode)) return false;
    this.state.transmissionMode = mode;
    this.save();
    return true;
  }

  getGaugeStyle() {
    return this.state.gaugeStyle;
  }

  setGaugeStyle(style: GaugeStyle) {
    if (!GAUGE_STYLES.includes(style)) return false;
    this.state.gaugeStyle = style;
    this.save();
    return true;
  }

  toggleGaugeStyle() {
    const next = this.getGaugeStyle() === 'digital' ? 'analog' : 'digital';
    this.setGaugeStyle(next);
    return next;
  }

  getSeatConfig() {
    return this.state.seatConfig;
  }

  setSeatConfig(changes: Partial<SeatConfig>) {
    this.state.seatConfig = sanitizeSeatConfig({ ...this.state.seatConfig, ...changes });
    this.save();
  }

  resetSeatConfig() {
    this.state.seatConfig = { ...DEFAULT_SEAT_CONFIG };
    this.save();
  }

  /**
   * Compute merged vehicle physics specs for a car (defaults to active car).
   */
  getCarSpecs(carId = this.state.activeCarId, plain = false): CarSpecs {
    const carDef = this.getCarDef(carId);
    const custom = plain ? makeDefaultCustom() : { ...this.getCustomization(carDef.id) };
    const upg = this.asMade || plain ? makeDefaultUpgrades() : this.getUpgrades(carDef.id);
    const speedCap = carDef.maxCapKmh || 430;

    const topSpeedKmh = Math.min(
      speedCap,
      Math.round(
        carDef.baseTopSpeedKmh *
          (1 + upg.engine * 0.045 + upg.turbo * 0.02 + upg.exhaust * 0.03)
      )
    );
    const accelPower =
      carDef.baseAccel *
      (1 +
        upg.engine * 0.035 +
        upg.turbo * 0.028 +
        upg.transmission * 0.015 +
        upg.weight * 0.022 +
        upg.ecu * 0.012);
    const brakePower = carDef.baseBrake * (1 + upg.brakes * 0.08 + upg.weight * 0.04);
    const brakeWeatherBonus = 1 + upg.brakes * 0.05;
    const gripMult = carDef.baseGrip * (1 + upg.tires * 0.06 + upg.aero * 0.05);
    const weatherGripMult = carDef.weatherGrip * (1 + upg.tires * 0.09);
    const gearCount = this.getTransmission() === 'MANUAL' ? 6 : upg.transmission >= 4 ? 8 : upg.transmission >= 2 ? 7 : 6;
    const shiftTimeMult = Math.max(0.35, 1 - upg.transmission * 0.15);
    const damageResist = Math.max(0.22, (1 / carDef.durability) * (1 - upg.chassis * 0.11));
    const baseTurbo = carDef.turboLevel;
    const turboLevel =
      baseTurbo <= 0 || carDef.engineTone === 'ev_dual'
        ? 0
        : clamp(baseTurbo + upg.engine * 0.06 + upg.turbo * 0.09, 0.4, 1.15);
    const turboSpoolMult = 1 + upg.turbo * 0.16;
    const rollStiffness = 1 + upg.aero * 0.14;
    const steerResponseMult = 1 + upg.weight * 0.05;
    const massMult = 1 - upg.weight * 0.025;
    const highRpmBoost = 1 + upg.exhaust * 0.03;
    const exhaustLevel = upg.exhaust;
    const earningsMult = 1 + upg.ecu * 0.12;
    const streakRateMult = 1 + upg.ecu * 0.15;
    const { horn } = custom;
    const hornType = horn !== 'stock' ? horn : carDef.hornType || (carDef.archetype === 'police' ? 'police' : 'standard');
    const zeroTo100Sec = estimateZeroTo100(topSpeedKmh, accelPower, gripMult);

    return {
      carId: carDef.id,
      name: carDef.name,
      archetype: carDef.archetype,
      color: plain ? carDef.defaultColor : this.getPaint(carDef.id),
      custom,
      engineTone: carDef.engineTone,
      turboLevel,
      turboSpoolMult,
      rollStiffness,
      steerResponseMult,
      highRpmBoost,
      exhaustLevel,
      earningsMult,
      streakRateMult,
      hornType,
      zeroTo100Sec,
      topSpeedKmh,
      maxSpeedMs: topSpeedKmh / 3.6,
      accelPower,
      brakePower,
      brakeWeatherBonus,
      gripMult,
      chassis: CHASSIS[carDef.id],
      massMult,
      aeroLevel: upg.aero,
      weatherGripMult,
      gearCount,
      shiftTimeMult,
      damageResist,
      carDef
    };
  }

  getActiveCarSpecs() {
    const { loaner } = this;
    return loaner ? this.getCarSpecs(loaner, true) : this.getCarSpecs(this.lent ?? this.state.activeCarId);
  }

  _getEarningsMultipliers() {
    const ecuLvl = this.loaner ? 0 : this.getUpgrades().ecu;
    return {
      earningsMult: 1 + ecuLvl * 0.12,
      streakRateMult: 1 + ecuLvl * 0.15
    };
  }

  _bumpStreak(baseDelta: number) {
    const { streakRateMult } = this._getEarningsMultipliers();
    this.streakMult = clamp(
      Math.round((this.streakMult + baseDelta * streakRateMult) * 100) / 100,
      1.0,
      2.0
    );
  }

  /**
   * Award continuous distance earnings while driving (zero earnings on emergency shoulders).
   * @param extra what the same stretch is worth on top, see `pay.ts`
   */
  awardDistance(deltaMeters: number, speedKmh: number, onShoulder: boolean, payMult: number, extra = 0) {
    if (deltaMeters <= 0 || speedKmh < 10) return;
    const km = deltaMeters / 1000;
    this.state.totalDistanceKm += km;
    this._unsaved = true;
    if (onShoulder) return;
    const { earningsMult } = this._getEarningsMultipliers();

    this.cleanMeters += deltaMeters;

    // Streak gradually rises every 500m of clean driving up to 2.0x
    if (this.cleanMeters >= 500) {
      const steps = Math.floor(this.cleanMeters / 500);
      this.cleanMeters -= steps * 500;
      this._bumpStreak(steps * 0.1);
    }

    const speedBonus = clamp(0.95 + Math.max(0, speedKmh - 50) / 150, 1.0, 2.25);
    // The streak grows with the distance, so it counts for half where there is little of that
    this._earn((km * 120 * speedBonus * payMult * this.streakMult + extra * (1 + this.streakMult) / 2) * earningsMult);
  }

  /** Wears the streak down gradually, `amount` at a time. */
  decayStreak(amount: number) {
    this.cleanMeters = 0;
    this.streakMult = Math.max(1, this.streakMult - amount);
  }

  awardThreadNeedle(payMult: number) {
    const { earningsMult } = this._getEarningsMultipliers();
    this.cleanPasses += 1;
    const earned = Math.round(115 * payMult * this.streakMult * earningsMult);
    this._bumpStreak(0.12);
    return this._earn(earned);
  }

  spendCash(amount: number) {
    const cost = Math.max(0, Math.round(amount));
    if (cost <= 0) return true;
    if (this.getBank() < cost) return false;
    this.state.bank -= cost;
    this.save();
    return true;
  }

  /**
   * Award discrete clean overtake bonus.
   */
  awardCleanPass(relSpeedKmh: number, isClose: boolean, payMult: number) {
    const { earningsMult } = this._getEarningsMultipliers();

    this.cleanPasses += 1;
    const base = isClose ? 70 : 45;
    const speedExtra = clamp((relSpeedKmh - 15) * 0.4, 0, 35);
    const earned = Math.round((base + speedExtra) * payMult * this.streakMult * earningsMult);

    this._bumpStreak(0.08);
    return this._earn(earned);
  }

  awardSlipstreamBonus(payMult: number) {
    const { earningsMult } = this._getEarningsMultipliers();
    const earned = Math.round(65 * payMult * this.streakMult * earningsMult);
    return this._earn(earned);
  }

  awardCityArrival(payMult = 1) {
    this.state.stats.citiesVisited += 1;
    const { earningsMult } = this._getEarningsMultipliers();
    const earned = Math.round(450 * payMult * this.streakMult * earningsMult);
    return this._earn(earned);
  }

  /** For making room for somebody. */
  awardCourtesy(amount: number) {
    return this._earn(Math.round(amount * this.streakMult * this._getEarningsMultipliers().earningsMult));
  }

  /** For reaching the next place on the D-100. */
  awardPlace(payMult = 1) {
    const { earningsMult } = this._getEarningsMultipliers();
    return this._earn(Math.round(160 * payMult * this.streakMult * earningsMult));
  }

  awardCityComplete(payMult = 1) {
    const { earningsMult } = this._getEarningsMultipliers();
    const earned = Math.round(950 * payMult * this.streakMult * earningsMult);
    return this._earn(earned);
  }

  getCitiesVisited() {
    return this.state.stats.citiesVisited;
  }

  onCollision() {
    this.streakMult = 1.0;
    this.cleanMeters = 0;
  }

  /** Pays a toll, as far as there is money. It is no fault, so it costs nothing else. Returns what was paid. */
  payToll(amount: number) {
    return this._take(amount);
  }

  /** What winning a fight is worth, and a little of the streak. */
  winFight(prize: number) {
    this._bumpStreak(0.15);
    this._earn(prize);
    this.save();
    return prize;
  }

  /** Whoever loses one is a bit poorer afterwards, but only by what there is. */
  loseFight(amount: number) {
    return this._take(amount);
  }

  private _take(amount: number) {
    const paid = Math.min(Math.floor(this.state.bank), Math.max(0, Math.round(amount)));
    this.state.bank -= paid;
    this.save();
    return paid;
  }

  /** Counts towards a goal: `amount` more, or for a speed or a height as much as that. Returns the step that this completes, which is paid at once. */
  countGoal(id: GoalId, amount = 1): { goal: Goal; target: number; reward: number } | null {
    const goal = goalOf(id), state = this.state.goals[id], step = goal.steps[state.paid];
    state.have = goal.unit === 'kmh' || goal.unit === 'm' ? Math.max(state.have, amount) : state.have + amount;
    this._unsaved = true;
    if (!step || state.have < step[0]) return null;
    state.paid++;
    this._earn(step[1]);
    this.save();
    return { goal, target: step[0], reward: step[1] };
  }

  /** Pays the bonus of a new day, once. */
  claimDay(today: string) {
    const next = nextDay(this.state.daily, today);
    if (!next) return null;
    const { day, row, reward } = next;
    this.state.daily = { day, row };
    this._earn(reward);
    this.save();
    return { row, reward };
  }

  applyFine(amount: number) {
    const ticket = Math.max(0, Math.round(amount));
    const deducted = Math.min(Math.floor(this.state.bank), ticket);
    this.state.bank = Math.max(0, this.state.bank - ticket);
    this.sessionFines += ticket;
    this.sessionFineCount += 1;
    this.onCollision();
    this.save();
    return { ticket, deducted, bank: this.getBank() };
  }

  buyCar(carId: string) {
    const def = PLAYER_CARS.find((c) => c.id === carId);
    if (!def) return { ok: false, reason: 'Unknown vehicle' };
    if (this.isOwned(carId)) {
      this.selectCar(carId);
      return { ok: true, owned: true };
    }
    if (def.secretUnlock) {
      return { ok: false, reason: def.unlockHint || 'Secret unlock only' };
    }
    if (this.getBank() < def.price) {
      return { ok: false, reason: 'Insufficient funds' };
    }
    this.state.bank -= def.price;
    this._addCar(def);
    this.state.activeCarId = carId;
    this.save();
    return { ok: true, purchased: true };
  }

  selectCar(carId: string) {
    if (!this.isOwned(carId)) return false;
    this.state.activeCarId = carId;
    this.save();
    return true;
  }

  getUpgradeCost(carId: string, upgradeKey: UpgradeKey) {
    const def = UPGRADE_DEFS[upgradeKey];
    if (!def) return null;
    const upg = this.getUpgrades(carId);
    const lvl = upg[upgradeKey];
    if (lvl >= MAX_UPGRADE_LEVEL) return null;
    return def.costs[lvl + 1];
  }

  buyUpgrade(carId: string, upgradeKey: UpgradeKey) {
    if (!this.isOwned(carId)) return { ok: false, reason: 'Vehicle not owned' };
    const def = UPGRADE_DEFS[upgradeKey];
    if (!def) return { ok: false, reason: 'Unknown upgrade' };

    const upg = this.getUpgrades(carId);
    const currLvl = upg[upgradeKey];
    if (currLvl >= MAX_UPGRADE_LEVEL) return { ok: false, reason: 'Already max level' };

    const cost = def.costs[currLvl + 1];
    if (this.getBank() < cost) return { ok: false, reason: 'Insufficient funds' };

    this.state.bank -= cost;
    upg[upgradeKey] = currLvl + 1;
    this.save();
    return { ok: true, level: upg[upgradeKey], cost };
  }

  setPaint(carId: string, hex: number) {
    if (!this.isOwned(carId)) return false;
    this.state.carPaints[carId] = hex;
    this.save();
    return true;
  }
}

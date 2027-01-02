import { clamp } from '../core/math';
import { DRIVE_MODE_TUNING, type DriveMode } from '../data/driveModes';
import type { Drive, WiperMode } from '../sim/Drive';
import type { AssistMode } from '../sim/SpeedAssist';
import { OVER_LINE } from '../sim/pay';
import type { HighwayEconomy } from '../sim/economy';
import type { BeamMode, TransmissionMode, UpcomingExit } from '../sim/types';
import { formatMoney, speedDialMax, speedUnit, toDisplaySpeed } from './format';
import { describeD100, describeRoute, type NavInfo } from './navigation';

const WORDS_SECONDS = 0.1;

/** The readings shown by both the HUD and the instruments inside the car. */
export class Dashboard {
  wiperMode: WiperMode;
  assistText: string;
  assistMode: AssistMode;
  onShoulder: boolean;
  fineText: string;
  speeding: boolean;
  limit: number;
  /** 1 when another speed limit begins, and down to 0 within a second, so that the sign can be seen to change. */
  limitNew = 0;
  condition: number;
  streakText: string;
  bankText: string;
  distanceText: string;
  analog: boolean;
  transmission: TransmissionMode;
  driveMode: DriveMode;
  driveModeName: string;
  dialMax: number;
  unit: string;
  hornOn: boolean;
  beamMode: BeamMode;
  hazardLit: boolean;
  rightLit: boolean;
  leftLit: boolean;
  slipstream: number;
  boost: number;
  clutchPressed: boolean;
  /** -1 for reverse, 0 for neutral. */
  gearNumber: number;
  throttle: number;
  brake: number;
  handbrakeOn: boolean;
  engine: 'OFF' | 'STARTING' | 'ON';
  /** The lamps for battery, oil and engine: lit with the key, and out a moment after the engine has started. */
  checkLit: boolean;
  shiftPrompt: number;
  gear: string;
  redline: boolean;
  rpmNorm: number;
  rpm: number;
  speed: number;
  metric: boolean;
  _sinceWords: number;
  _exit = {} as UpcomingExit;
  nav = {} as NavInfo;
  economy: HighwayEconomy;
  drive: Drive;

  constructor(drive: Drive, economy: HighwayEconomy) {
    this.drive = drive;
    this.economy = economy;
    this._sinceWords = 0;
    this.refresh();
  }

  /** Call every frame. Text is only rebuilt ten times a second, which is as fast as it can be read. */
  update(dt: number) {
    this._sinceWords += dt;
    this.limitNew = Math.max(0, this.limitNew - dt / 0.9);
    this._readNumbers();
    if (this._sinceWords >= WORDS_SECONDS) this._readWords();
  }

  refresh() {
    this._readNumbers();
    this._readWords();
    this.limitNew = 0;
  }

  _readNumbers() {
    const { drive } = this;
    const { player, blinkOn, signal } = drive;
    this.metric = this.economy.settings.metric;
    this.speed = toDisplaySpeed(player.speedKmh, this.metric);
    this.rpm = player.rpm;
    this.rpmNorm = player.rpmNorm;
    this.redline = player.rpmNorm > 0.9;
    this.gear = player.getGearDisplay();
    this.shiftPrompt = player.shiftPrompt;
    this.clutchPressed = player.clutchPressed;
    this.gearNumber = player.gear;
    this.throttle = drive.input.throttle;
    this.brake = drive.input.brake;
    this.handbrakeOn = player.handbrake > 0.1;
    this.engine = player.ignition;
    this.checkLit = player.ignition !== 'ON' || player.engineOnFor < 1.1;
    this.boost = clamp(player.turboBoost, 0, 1);
    this.slipstream = player.slipstream;
    this.leftLit = blinkOn && (signal === -1 || signal === 2);
    this.rightLit = blinkOn && (signal === 1 || signal === 2);
    this.hazardLit = blinkOn && signal === 2;
    this.beamMode = drive.beamMode;
    this.hornOn = drive.input.horn;
  }

  _readWords() {
    this._sinceWords = 0;
    const { drive, economy, metric } = this;
    const { player, radar, assist, route } = drive;
    this.unit = speedUnit(metric);
    this.dialMax = speedDialMax(player.maxSpeedMs * 3.6, metric);
    this.transmission = player.transmissionMode;
    this.driveMode = player.driveMode;
    this.driveModeName = DRIVE_MODE_TUNING[player.driveMode].name;
    this.analog = economy.getGaugeStyle() === 'analog';

    const km = player.distanceMeters / 1000;
    this.distanceText = `${km.toFixed(km < 10 ? 2 : 1)} km`;
    this.bankText = formatMoney(economy.getBank());
    this.streakText = economy.streakMult > 1.04 ? `${economy.streakMult.toFixed(1)}x` : '';
    this.condition = Math.max(0, Math.round(100 - player.damage));

    const limit = toDisplaySpeed(radar.limitKmh, metric);
    if (limit !== this.limit) this.limitNew = 1;
    this.limit = limit;
    this.speeding = drive.overLimit;
    this.fineText = drive.lastFine > 0 ? `-${formatMoney(drive.lastFine)}` : '';
    this.onShoulder = player.overLine >= OVER_LINE && !player.crashed;

    this.assistMode = player.crashed ? 'off' : assist.mode;
    this.assistText = this.assistMode === 'off' ? ''
      : `${this.assistMode === 'limit' ? 'Limit' : 'Cruise'} ${toDisplaySpeed(assist.targetKmh, metric)}`;
    this.wiperMode = drive.wiperMode;
    if (route.map) describeD100(route.map, drive.zone, player.s, route.getCurvature(player.s), drive.flow.pace < 0.85, this.nav);
    else describeRoute(drive.zone, route.getUpcomingExitInfo(player.s, this._exit), route.getCurvature(player.s), metric, this.nav);
  }
}

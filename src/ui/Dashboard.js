import { clamp } from '../core/math.js';
import { formatMoney, speedDialMax, speedUnit, toDisplaySpeed } from './format.js';
import { describeRoute } from './navigation.js';

const WORDS_SECONDS = 0.1;

/** The readings shown by both the HUD and the instruments inside the car. */
export class Dashboard {
  constructor(drive, economy) {
    this.drive = drive;
    this.economy = economy;
    this.nav = {};
    this.radioTitle = '';
    this.radioPlaying = false;
    this._exit = {};
    this._sinceWords = 0;
    this.refresh();
  }

  /** Call every frame. Text is only rebuilt ten times a second, which is as fast as it can be read. */
  update(dt) {
    this._sinceWords += dt;
    this._readNumbers();
    if (this._sinceWords >= WORDS_SECONDS) this._readWords();
  }

  refresh() {
    this._readNumbers();
    this._readWords();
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
    this.unit = speedUnit(metric).toUpperCase();
    this.dialMax = speedDialMax(player.maxSpeedMs * 3.6, metric);
    this.transmission = player.transmissionMode;
    this.analog = economy.getGaugeStyle() === 'analog';

    const km = player.distanceMeters / 1000;
    this.distanceText = `${km.toFixed(km < 10 ? 2 : 1)} km`;
    this.bankText = formatMoney(economy.getBank());
    this.streakText = economy.streakMult > 1.04 ? `${economy.streakMult.toFixed(1)}x` : '';
    this.condition = Math.max(0, Math.round(100 - player.damage));

    this.limit = toDisplaySpeed(radar.limitKmh, metric);
    this.speeding = drive.overLimit;
    this.radarNearby = radar.nearby;
    this.radarSpeeding = radar.nearby && this.speeding;
    this.radarDistance = Math.max(0, Math.round(radar.distToRadar));
    this.fineText = drive.lastFine > 0 ? `-${formatMoney(drive.lastFine)}` : '';
    this.onShoulder = player.onShoulder && !player.crashed;

    this.assistMode = player.crashed ? 'off' : assist.mode;
    this.assistText = this.assistMode === 'off' ? ''
      : `${this.assistMode === 'limit' ? 'LIM' : 'CRU'} ${toDisplaySpeed(assist.targetKmh, metric)}`;
    this.wiperMode = drive.wiperMode;
    this.weatherName = drive.weather.name;
    describeRoute(drive.zone, route.getUpcomingExitInfo(player.s, this._exit), route.getCurvature(player.s), metric, this.nav);
  }
}

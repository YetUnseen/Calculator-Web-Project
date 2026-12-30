import { clamp } from '../core/math';
import type { HighwayPlayer } from './player';

const MIN_TARGET_KMH = 40;
const MIN_CRUISE_KMH = 30;

export type AssistMode = 'off' | 'cruise' | 'limit';
export type AssistReason = AssistMode | 'adjusted' | 'forbidden' | 'tooSlow' | 'braked' | 'shoulder';

const roundTo5 = (kmh: number) => Math.round(kmh / 5) * 5;

/**
 * Cruise control ('cruise') and speed limiter ('limit'). Reports every change through `notify`
 * with a reason: 'off', 'cruise', 'limit', 'adjusted', 'tooSlow', 'braked' or 'shoulder'.
 */
export class SpeedAssist {
  followsLimit: boolean;
  mode: AssistMode;
  targetKmh: number;
  notify: (reason: AssistReason) => void;
  player: HighwayPlayer;
  /** Rooms may do without it. */
  allowed = true;

  constructor(player: HighwayPlayer, notify: (reason: AssistReason) => void) {
    this.player = player;
    this.notify = notify;
    this.targetKmh = 110;
    this.reset();
  }

  reset() {
    this.mode = 'off';
    /** The limiter follows the road's own speed limit until the player picks a speed. */
    this.followsLimit = false;
  }

  get _maxKmh() {
    return Math.max(80, Math.round(this.player.maxSpeedMs * 3.6));
  }

  _setTarget(kmh: number) {
    this.targetKmh = clamp(kmh, MIN_TARGET_KMH, this._maxKmh);
  }

  _startingSpeed(limitKmh: number) {
    const { speedKmh } = this.player;
    return roundTo5(speedKmh >= MIN_CRUISE_KMH ? speedKmh : limitKmh);
  }

  turnOff(reason: AssistReason = 'off') {
    this.reset();
    this.notify(reason);
  }

  /** @param {number} limitKmh the speed limit here */
  setMode(mode: AssistMode, limitKmh: number) {
    if (this.player.crashed) return;
    if (mode === 'off') {
      this.turnOff();
      return;
    }
    if (this.isForbidden()) return;
    if (mode === 'limit') this._setTarget(limitKmh);
    else if (this.mode === 'off') this._setTarget(this._startingSpeed(limitKmh));
    this.mode = mode;
    this.followsLimit = mode === 'limit';
    this.notify(mode);
  }

  toggleCruise() {
    if (this.player.crashed) return;
    if (this.mode === 'cruise') {
      this.turnOff();
    } else if (this.isForbidden()) {
      // Said so already
    } else if (this.player.speedKmh < MIN_CRUISE_KMH) {
      this.notify('tooSlow');
    } else {
      this.mode = 'cruise';
      this.followsLimit = false;
      this._setTarget(roundTo5(this.player.speedKmh));
      this.notify('cruise');
    }
  }

  toggleLimiter(limitKmh: number) {
    this.setMode(this.mode === 'limit' ? 'off' : 'limit', limitKmh);
  }

  private isForbidden() {
    if (!this.allowed) this.notify('forbidden');
    return !this.allowed;
  }

  adjust(deltaKmh: number, limitKmh: number) {
    if (this.player.crashed || this.isForbidden()) return;
    if (this.mode === 'off') {
      this.mode = 'cruise';
      this._setTarget(this._startingSpeed(limitKmh) + deltaKmh);
    } else {
      this._setTarget(this.targetKmh + deltaKmh);
    }
    this.followsLimit = false;
    this.notify('adjusted');
  }

  followLimit(limitKmh: number) {
    if (this.followsLimit) this.targetKmh = limitKmh;
  }

  /** The speed to hold in m/s, or 0 when cruise control is off. */
  get cruiseMs() {
    return this.mode === 'cruise' ? this.targetKmh / 3.6 : 0;
  }

  get limiterMs() {
    return this.mode === 'limit' ? this.targetKmh / 3.6 : 0;
  }
}

import { formatMoney, formatSpeed, speedUnit, toDisplaySpeed } from '../ui/format.js';

const SHAKE = { crash: 0.55, contact: 0.25, barrier: 0.25 };

/** Tells the player what happened during the drive: messages, sounds, camera shake and flames. */
export class Feedback {
  /**
   * @param {object} parts
   * @param {() => boolean} parts.isMetric
   * @param {() => string} parts.clutchName the control for the clutch, as the player knows it
   */
  constructor({ audio, toasts, view, hud, isMetric, clutchName }) {
    this.audio = audio;
    this.toasts = toasts;
    this.view = view;
    this.hud = hud;
    this.isMetric = isMetric;
    this.clutchName = clutchName;
    /** Called after a crash with `{ unlockedCar }`. */
    this.onCrash = null;
    /** Called when cruise control or the speed limiter changes. */
    this.onAssist = null;
    /** Set by the game once there is one. */
    this.gamepad = null;
  }

  shift({ mode, dir }) {
    this.audio.playShift(mode, dir);
  }

  shiftDenied() {
    this.audio.playShiftDenied();
    this.toasts.message('RPM too high to downshift!', 1.2);
  }

  shiftGrind({ reason }) {
    this.audio.playGearGrind();
    this.toasts.message(reason === 'overrev'
      ? 'Speed too high for lower gear!'
      : `Hold ${this.clutchName()} to shift!`, 1.2);
  }

  turboRelease({ boost }) {
    this.audio.playTurboRelease(boost);
  }

  backfire({ intensity }) {
    this.audio.playBackfire(intensity);
    this.view.emitBackfire(intensity);
  }

  _hit(kind, intensity) {
    this.audio.playCollision(kind);
    this.view.rig.addShake(intensity * SHAKE[kind]);
    this.gamepad.rumble(Math.min(1, 0.35 + intensity * 0.65), kind === 'crash' ? 550 : 180);
  }

  barrier({ intensity }) {
    this._hit('barrier', intensity);
  }

  contact({ intensity }) {
    this._hit('contact', intensity);
    this.toasts.message('Traffic Contact', 1.2);
  }

  crash({ intensity, unlockedCar }) {
    this._hit('crash', intensity);
    this.onCrash({ unlockedCar });
  }

  pass({ earned, slipstream, isClose, intensity }) {
    if (slipstream) this.audio.playPassWhoosh(intensity);
    const label = slipstream ? 'Slingshot Pass' : isClose ? 'Close Pass' : 'Clean Pass';
    this.toasts.bonus(`+${formatMoney(earned)} ${label}`);
  }

  threadNeedle({ earned }) {
    this.toasts.bonus(`+${formatMoney(earned)} Thread the Needle!`);
  }

  cityEnter({ city, bonus }) {
    this.audio.playCityChime(false);
    const mult = `${city.cashMult.toFixed(2)}x`;
    this.toasts.message(`WELCOME TO ${city.name.toUpperCase()} · ${mult} CITY BONUS!`, 3.2);
    this.toasts.bonus(`+${formatMoney(bonus)} ${city.name}`);
  }

  cityComplete({ city, bonus }) {
    this.audio.playCityChime(true);
    this.toasts.message(`${city.name.toUpperCase()} COMPLETE!`, 3);
    this.toasts.bonus(`+${formatMoney(bonus)} City Complete`);
  }

  radarFine({ slot, ticket, speedKmh, limitKmh }) {
    this.audio.playRadarFlash();
    this.view.env.triggerRadarFlash(slot);
    this.hud.flashScreen();
    this.view.rig.addShake(0.14);
    this.toasts.fine(`RADAR ${this._speeds(speedKmh, limitKmh)} · FINE -${formatMoney(ticket)}`);
  }

  radarPass({ speedKmh, limitKmh }) {
    this.audio.playRadarPass();
    this.toasts.bonus(`Radar OK · ${this._speeds(speedKmh, limitKmh)}`);
  }

  _speeds(speedKmh, limitKmh) {
    const metric = this.isMetric();
    return `${toDisplaySpeed(speedKmh, metric)}/${toDisplaySpeed(limitKmh, metric)} ${speedUnit(metric)}`;
  }

  radarBeep({ urgency }) {
    this.audio.playRadarBeep(urgency);
  }

  blindSpotWarning() {
    this.audio.playBlindSpotWarning();
  }

  blinker({ on }) {
    this.audio.playBlinkerTick(on);
  }

  headlights({ long, isNight }) {
    this.audio.playHeadlights(long);
    if (isNight) this.toasts.message(long ? 'Headlights: Long Beam' : 'Headlights: Short Beam', 1.1);
  }

  assist({ reason, assist }) {
    if (reason !== 'tooSlow') this.audio.playSwitch(assist.mode !== 'off');
    this.onAssist();
    const speed = (kmh) => formatSpeed(kmh, this.isMetric());
    const target = speed(assist.targetKmh);
    const messages = {
      off: 'Cruise / Limiter: Off',
      braked: 'Cruise Control: Off',
      shoulder: 'Cruise Disabled on Emergency Shoulder!',
      tooSlow: `Reach ${speed(30)} to set Cruise Control`,
      cruise: `Cruise Control: ${target}`,
      limit: `Speed Limiter: ${target} (Auto Zone)`,
      adjusted: `${assist.mode === 'cruise' ? 'Cruise' : 'Speed Limiter'}: ${target}`
    };
    this.toasts.message(messages[reason], reason === 'shoulder' ? 1.6 : 1.3);
  }
}

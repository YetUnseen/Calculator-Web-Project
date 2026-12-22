import { clamp } from '../core/math.js';
import { HighwayPlayer } from './player.js';
import { HighwayTraffic } from './traffic.js';
import { SpeedAssist } from './SpeedAssist.js';

const BLINKS_PER_SECOND = 2.7;
const CLEAN_START_METERS = 3000;
const LIGHT_FLASH_SECONDS = 0.4;
const FINE_SHOWN_SECONDS = 3.2;
const RADAR_TOLERANCE_KMH = 5;
const NO_BLIND_SPOT = Object.freeze({ left: false, right: false, leftClose: false, rightClose: false });
export const WIPER_MODES = ['AUTO', 'LOW', 'HIGH', 'OFF'];

/**
 * One drive: the player's car, traffic, signals, lights, speed traps, cities and earnings. It knows
 * nothing about the screen or sound, so it can run on its own in tests. What happens is reported
 * through `listener`, an object whose methods are named after the events.
 */
export class Drive {
  constructor(route, features, economy, listener = {}) {
    this.route = route;
    this.features = features;
    this.economy = economy;
    this.listener = listener;
    this.player = new HighwayPlayer(route, features, economy.getActiveCarSpecs(), economy.getTransmission());
    this.traffic = new HighwayTraffic(route, features, { targetCount: 26 });
    this.assist = new SpeedAssist(this.player, (reason) => this._emit('assist', { reason, assist: this.assist }));

    /** What the driver is doing. Steer is -1 (left) to 1 (right). */
    this.input = { throttle: 0, brake: 0, steer: 0, clutch: false, horn: false };
    this.wiperMode = 'AUTO';
    this.weather = null;
    this.radar = {};
    this._stepInput = { throttle: 0, brake: 0, steer: 0, clutch: false, cruiseTargetMs: 0, limiterTargetMs: 0 };
    this._signals = { horn: false, highBeams: false, signal: 0 };
    this._resetState();
  }

  _emit(type, data) {
    const handler = this.listener[type];
    if (handler) handler.call(this.listener, data);
  }

  _resetState() {
    this.assist.reset();
    this.signal = 0; // -1 left, 1 right, 2 hazard lights
    this.blinkOn = false;
    this._signalTime = 0;
    this._signalStartD = 0;
    this._signalMoved = false;

    this.nightBeams = 'short';
    this.beamMode = 'off';
    this._flashHeld = false;
    this._flashTime = 0;

    this.blindSpot = NO_BLIND_SPOT;
    this._blindSpotPause = 0;
    this._lastRadarSlot = -1;
    this._radarBeepPause = 0;
    this.lastFine = 0;
    this._fineTime = 0;
    this._cleanStart = false;
    this._wasBraking = false;
    this.zone = this.route.getZoneInfo(this.player.s);
    this.features.getRadarInfo(this.player.s, this.radar);
  }

  /** Switches the weather, which changes grip, traffic and pay. */
  setWeather(preset) {
    this.weather = preset;
    this.nightBeams = 'short';
    this._updateBeams();
  }

  /** Starts over from the beginning of the highway. */
  restart() {
    if (!this.player.crashed) this.economy.resetCrashStreak();
    this.releaseControls();
    this.route.resetRoute();
    this.player.reset();
    this.player.applyCarSpecs(this.economy.getActiveCarSpecs());
    this._resetState();
    this._updateBeams();
    this.economy.resetSession();
    this.traffic.reset(this.player.s, this.player.getLaneIndex(), this.weather);
  }

  /** Puts the player in the car that is now active, in good condition. */
  changeCar() {
    this.player.damage = 0;
    this.player.applyCarSpecs(this.economy.getActiveCarSpecs());
    const { player, traffic } = this;
    // The new car may be larger. Take away anything it would now overlap
    for (let i = traffic.vehicles.length - 1; i >= 0; i--) {
      const npc = traffic.vehicles[i];
      const near = Math.abs(npc.s - player.s) < (player.length + npc.length) * 0.5 + 4.5;
      if (near && Math.abs(npc.d - player.d) < (player.width + npc.width) * 0.5 + 0.9) traffic.removeNPCAt(i);
    }
  }

  setTransmission(mode) {
    if (!this.economy.setTransmission(mode)) return false;
    this.player.setTransmissionMode(mode);
    return true;
  }

  // --- Driver controls ----------------------------------------------------------------------

  releaseControls() {
    Object.assign(this.input, { throttle: 0, brake: 0, steer: 0, clutch: false, horn: false });
    this._flashHeld = false;
    this._flashTime = 0;
  }

  /** Returns false when the gearbox shifts by itself. */
  shift(dir) {
    if (this.player.transmissionMode === 'AUTO') return false;
    if (dir > 0) this.player.shiftUp(this.input.clutch);
    else this.player.shiftDown(this.input.clutch);
    return true;
  }

  /** Turns a signal on, or off if it already is. */
  toggleSignal(signal) {
    if (this.signal === signal) {
      this.signal = 0;
      this.blinkOn = false;
      return;
    }
    this.signal = signal;
    this.blinkOn = true;
    this._signalTime = 0;
    this._signalStartD = this.player.d;
    this._signalMoved = false;
    this._emit('blinker', { on: true });
  }

  /** At night, switches between low and high beam. By day, flashes the lights while held. */
  pressHeadlights() {
    if (this.weather.isNight) {
      this.nightBeams = this.nightBeams === 'short' ? 'long' : 'short';
    } else {
      this._flashHeld = true;
      this._flashTime = LIGHT_FLASH_SECONDS;
    }
    this._updateBeams();
    this._emit('headlights', { long: this.beamMode === 'long', isNight: this.weather.isNight });
  }

  releaseHeadlights() {
    this._flashHeld = false;
  }

  cycleWipers() {
    this.wiperMode = WIPER_MODES[(WIPER_MODES.indexOf(this.wiperMode) + 1) % WIPER_MODES.length];
    return this.wiperMode;
  }

  // --- Simulation ---------------------------------------------------------------------------

  _updateBeams() {
    if (this.player.crashed) this.beamMode = 'off';
    else if (this.weather.isNight) this.beamMode = this.nightBeams;
    else this.beamMode = this._flashHeld || this._flashTime > 0 ? 'long' : 'off';
  }

  _updateSignal(dt) {
    if (this.signal === 0) return;
    const { player } = this;
    this._signalTime += dt;
    if (this.signal !== 2) {
      if (Math.abs(player.d - this._signalStartD) > 1.85) this._signalMoved = true;
      // Cancel once the car has changed lanes and straightened up
      if (this._signalMoved && Math.abs(player.steer) < 0.12 && Math.abs(player.yawRel) < 0.025) {
        this.signal = 0;
        this.blinkOn = false;
        return;
      }
    }
    const on = Math.floor(this._signalTime * BLINKS_PER_SECOND) % 2 === 0;
    if (on !== this.blinkOn) {
      this.blinkOn = on;
      this._emit('blinker', { on });
    }
  }

  /** Advances the drive by one fixed time step. */
  step(dt) {
    const { player, traffic, economy, assist, input, weather } = this;
    this._flashTime = Math.max(0, this._flashTime - dt);
    this._updateBeams();
    if (!this._cleanStart && player.distanceMeters >= CLEAN_START_METERS) {
      this._cleanStart = true;
      economy.resetCrashStreak();
    }
    this._updateSignal(dt);

    const braking = input.brake > 0;
    if (braking && !this._wasBraking && assist.mode === 'cruise') assist.turnOff('braked');
    this._wasBraking = braking;
    assist.followLimit(this.radar.limitKmh);

    const { city } = this.zone;
    const payMult = weather.weatherMult * (city ? city.cashMult : 1);
    traffic.targetCount = Math.round(clamp(25 + Math.max(0, player.speedKmh - 140) / 28, 25, 30));

    const stepInput = this._stepInput;
    stepInput.throttle = input.throttle;
    stepInput.brake = input.brake;
    stepInput.steer = input.steer;
    stepInput.clutch = input.clutch;
    stepInput.cruiseTargetMs = assist.cruiseMs;
    stepInput.limiterTargetMs = assist.limiterMs;
    const signals = this._signals;
    signals.horn = input.horn;
    signals.highBeams = this.beamMode === 'long';
    signals.signal = this.signal;

    const startS = player.s;
    const startMeters = player.distanceMeters;
    const events = player.step(dt, stepInput, traffic, weather.grip);
    traffic.step(dt, player, weather, signals);
    for (let i = 0; i < events.length; i++) this._handlePlayerEvent(events[i], payMult);

    const meters = player.distanceMeters - startMeters;
    if (meters > 0) economy.awardDistance(meters, player.speedKmh, player.onShoulder, payMult);

    if (!player.crashed) this._followRoute();
    this.zone = this.route.getZoneInfo(player.s);
    this.features.getRadarInfo(player.s, this.radar);

    if (player.shoulderTime > 0.6 && assist.mode === 'cruise') assist.turnOff('shoulder');
    if (player.shoulderTime > 1) economy.decayStreak(0.25 * dt);

    if (this._fineTime > 0) {
      this._fineTime -= dt;
      if (this._fineTime <= 0) this.lastFine = 0;
    }
    if (player.crashed) {
      this.blindSpot = NO_BLIND_SPOT;
    } else {
      this._checkRadars(startS);
      this._warnAboutRadar(dt);
      this._warnAboutBlindSpot(dt);
    }
  }

  _handlePlayerEvent(event, payMult) {
    const { economy } = this;
    switch (event.type) {
      case 'clean_pass': {
        let earned = economy.awardCleanPass(event.relSpeedKmh, event.isClose, payMult);
        if (event.slipstream) earned += economy.awardSlipstreamBonus(payMult);
        this._emit('pass', {
          earned,
          slipstream: event.slipstream,
          isClose: event.isClose,
          intensity: clamp(event.relSpeedKmh / 100, 0.35, 1)
        });
        break;
      }
      case 'thread_needle':
        this._emit('threadNeedle', { earned: economy.awardThreadNeedle(payMult) });
        break;
      case 'minor':
        economy.onCollision();
        this._emit('contact', event);
        break;
      case 'crash':
        this.assist.reset();
        this.releaseControls();
        this._updateBeams();
        this._emit('crash', { intensity: event.intensity, unlockedCar: economy.recordCrash().unlockedCar });
        break;
      case 'shift_denied':
        this._emit('shiftDenied', event);
        break;
      case 'shift_grind':
        this._emit('shiftGrind', event);
        break;
      case 'turbo_bov':
        this._emit('turboRelease', event);
        break;
      default: // 'shift', 'backfire' and 'barrier'
        this._emit(event.type, event);
    }
  }

  _followRoute() {
    const { player, economy } = this;
    this.route.checkExitCommit(player.s, player.d);
    for (const { type, city } of this.route.consumeRouteEvents(player.s)) {
      if (type === 'city_enter') this._emit('cityEnter', { city, bonus: economy.awardCityArrival() });
      else if (type === 'city_complete') this._emit('cityComplete', { city, bonus: economy.awardCityComplete() });
    }
  }

  get overLimit() {
    return this.player.speedKmh > this.radar.limitKmh + RADAR_TOLERANCE_KMH;
  }

  /** Speed traps the car went past since `fromS`. */
  _checkRadars(fromS) {
    const { player, economy } = this;
    for (;;) {
      const radar = this.features.getRadarBySlot(this._lastRadarSlot + 1);
      if (player.s < radar.radarS) return;
      this._lastRadarSlot = radar.slot;
      if (fromS >= radar.radarS) continue;
      const { speedKmh } = player;
      const { limitKmh, slot } = radar;
      if (speedKmh > limitKmh + RADAR_TOLERANCE_KMH) {
        const over = Math.round(speedKmh - limitKmh);
        const { ticket } = economy.applyFine(Math.min(2500, 120 + Math.round(over / 10) * 65));
        this.lastFine = ticket;
        this._fineTime = FINE_SHOWN_SECONDS;
        this._emit('radarFine', { slot, ticket, speedKmh, limitKmh });
      } else {
        this._emit('radarPass', { speedKmh, limitKmh });
      }
    }
  }

  _warnAboutRadar(dt) {
    this._radarBeepPause = Math.max(0, this._radarBeepPause - dt);
    if (!this.radar.nearby || !this.overLimit || this._radarBeepPause > 0) return;
    const urgency = 1 - clamp(this.radar.distToRadar / 380, 0, 1);
    this._radarBeepPause = 0.62 - urgency * 0.42;
    this._emit('radarBeep', { urgency });
  }

  _warnAboutBlindSpot(dt) {
    this._blindSpotPause = Math.max(0, this._blindSpotPause - dt);
    this.blindSpot = this.traffic.getBlindSpotState(this.player);
    const { left, right } = this.blindSpot;
    const conflict = (this.signal === -1 && left) || (this.signal === 1 && right);
    if (!conflict || this._blindSpotPause > 0) return;
    this._blindSpotPause = 0.95;
    this._emit('blindSpotWarning');
  }
}

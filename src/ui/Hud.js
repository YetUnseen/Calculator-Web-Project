import { clamp } from '../core/math.js';
import { byId, Live } from './dom.js';
import { dialAngle, drawDialScale } from './dials.js';

const RPM_DIAL = { center: 70, outer: 58, long: 48, short: 53, labels: 39 };
const SPEED_DIAL = { center: 78, outer: 66, long: 55, short: 60, labels: 44 };
const NAV_STATES = ['exit-open', 'city-active', 'ramp-turn'];

function speedDialStep(max, metric) {
  if (metric) return max >= 400 ? 60 : 40;
  return max >= 250 ? 40 : 25;
}

const conditionColor = (percent) => (percent > 60 ? '#22c55e' : percent > 30 ? '#f59e0b' : '#ef4444');

/** The driving display: speed, gears, signals, route, bank and warnings. */
export class Hud {
  constructor() {
    const live = (id) => new Live(id);
    this.bank = live('hud-bank');
    this.status = live('hud-status-summary');
    this.carName = live('hud-car-name');

    this.mirror = live('hud-rear-mirror');
    this.alerts = live('hud-center-alerts');
    this.nav = live('hud-nav-pill');
    this.navRoute = live('nav-route-badge');
    this.navPrompt = live('nav-exit-prompt');
    this.navAdvisory = live('nav-curve-badge');
    this.navSlipstream = live('nav-slipstream-chip');

    this.cluster = live('hud-bottom-right');
    this.radar = live('hud-radar-pill');
    this.radarLimit = live('hud-limit-num');
    this.radarText = live('hud-radar-dist');
    this.left = live('sig-left');
    this.hazard = live('sig-hazard');
    this.right = live('sig-right');
    this.lowBeam = live('sig-lowbeam');
    this.highBeam = live('sig-highbeam');
    this.assist = live('sig-assist');
    this.assistBar = live('hud-assist-controls');
    this.assistMode = live('btn-assist-mode');
    this.horn = live('sig-horn');
    this.touchLeft = live('touch-left');
    this.touchHazards = live('touch-hazards');
    this.touchRight = live('touch-right');
    this.touchLights = live('touch-lights');
    this.clutch = live('hud-clutch-pill');
    this.damage = live('hud-damage-card');
    this.condition = live('hud-condition-pct');
    this.conditionFill = live('hud-condition-fill');

    this.digital = live('hud-digital-cluster');
    this.distance = live('hud-distance');
    this.streak = live('hud-streak');
    this.gear = live('hud-gear');
    this.shiftHint = live('hud-shift-hint');
    this.speed = live('hud-speed');
    this.unit = live('hud-unit');
    this.rpmBar = live('hud-rpm-bar');

    this.analog = live('hud-analog-cluster');
    this.rpmNeedle = live('analog-rpm-needle');
    this.speedNeedle = live('analog-speed-needle');
    this.analogGear = live('analog-gear');
    this.analogShiftHint = live('analog-shift-hint');
    this.analogSpeed = live('analog-speed-num');
    this.analogUnit = live('analog-unit');
    this.analogDistance = live('analog-distance');

    this.root = byId('hud');
    this.flash = live('fx-radar-flash');
    this._flashLeft = 0;
    this._dialKey = '';
    drawDialScale(byId('analog-rpm-ticks'), RPM_DIAL, 14, (i) => String(i / 2), 12);
  }

  /** Hidden HUD controls cannot be reached with the keyboard either. */
  setActive(active) {
    this.root.inert = !active;
    this.root.classList.toggle('covered', !active);
  }

  flashScreen() {
    this.flash.toggle('active', true);
    this._flashLeft = 0.085;
  }

  _shiftHint(live, prompt) {
    live.show(prompt !== 0);
    if (prompt !== 0) live.text(prompt > 0 ? '▲' : '▼');
  }

  /**
   * @param {Dashboard} dash
   * @param {object} options
   * @param {boolean} options.inside in the driver's seat, where the car's own instruments show
   * @param {boolean} options.mirror whether the HUD mirror is on
   * @param {string} options.status the line on the setup button
   */
  update(dt, dash, { inside, mirror, status }) {
    if (this._flashLeft > 0) {
      this._flashLeft -= dt;
      if (this._flashLeft <= 0) this.flash.toggle('active', false);
    }
    this.bank.text(dash.bankText);
    this.status.text(status);
    this.mirror.show(mirror);
    this.alerts.toggle('no-mirror', !mirror);
    this._updateNav(dash, mirror);

    this.touchLeft.toggle('on', dash.leftLit);
    this.touchHazards.toggle('on', dash.hazardLit);
    this.touchRight.toggle('on', dash.rightLit);
    this.touchLights.toggle('on', dash.beamMode === 'long');

    this.assistBar.show(dash.assistText !== '');
    if (dash.assistText) {
      this.assistMode.text(dash.assistText);
      this.assistMode.toggle('limit', dash.assistMode === 'limit');
    }
    this.cluster.show(!inside);
    if (inside) return;

    this._updateSignals(dash);
    this._updateRadar(dash);
    this.clutch.show(dash.transmission === 'MANUAL');
    this.clutch.toggle('engaged', dash.clutchPressed);
    this.damage.show(dash.condition < 100);
    if (dash.condition < 100) {
      this.condition.text(`${dash.condition}%`);
      this.conditionFill.style('transform', `scaleX(${dash.condition / 100})`);
      this.conditionFill.style('backgroundColor', conditionColor(dash.condition));
    }
    this.digital.show(!dash.analog);
    this.analog.show(dash.analog);
    if (dash.analog) this._updateAnalog(dash);
    else this._updateDigital(dash);
  }

  _updateNav({ nav, slipstream }, mirror) {
    this.nav.toggle('no-mirror', !mirror);
    for (const state of NAV_STATES) this.nav.toggle(state, nav.state === state);
    this.navRoute.text(nav.zoneName);
    this.navPrompt.text(nav.prompt);
    this.navAdvisory.show(nav.advisory !== '');
    if (nav.advisory) this.navAdvisory.text(nav.advisory);
    this.navSlipstream.show(slipstream > 0.18);
  }

  _updateSignals(dash) {
    this.left.toggle('on', dash.leftLit);
    this.hazard.toggle('on', dash.hazardLit);
    this.right.toggle('on', dash.rightLit);
    this.lowBeam.toggle('on', dash.beamMode === 'short');
    this.highBeam.toggle('on', dash.beamMode === 'long');
    this.assist.show(dash.assistText !== '');
    if (dash.assistText) {
      this.assist.text(dash.assistText);
      this.assist.toggle('limit', dash.assistMode === 'limit');
    }
    this.horn.show(dash.hornOn);
  }

  _updateRadar({ limit, onShoulder, speeding, radarNearby, radarDistance }) {
    this.radarLimit.text(String(limit));
    let text = speeding ? 'OVER LIMIT' : `LIMIT ${limit}`;
    if (onShoulder) text = 'SHOULDER · $0 EARNED';
    else if (radarNearby) text = `${speeding ? 'SLOW! ' : ''}RADAR ${radarDistance}m`;
    this.radarText.text(text);
    this.radar.toggle('shoulder', onShoulder);
    this.radar.toggle('speeding', !onShoulder && speeding && radarNearby);
    this.radar.toggle('warning', !onShoulder && speeding !== radarNearby);
  }

  _updateDigital(dash) {
    this.speed.text(String(dash.speed));
    this.unit.text(dash.unit);
    this.gear.text(dash.gear);
    this.gear.toggle('redline', dash.redline);
    this._shiftHint(this.shiftHint, dash.shiftPrompt);
    this.rpmBar.style('transform', `scaleX(${clamp(dash.rpmNorm, 0.12, 1).toFixed(3)})`);
    this.rpmBar.style('backgroundColor', dash.redline ? '#ef4444' : dash.rpmNorm > 0.72 ? '#f59e0b' : '#38bdf8');
    this.distance.text(dash.distanceText);
    this.streak.show(dash.streakText !== '');
    if (dash.streakText) this.streak.text(dash.streakText);
  }

  _updateAnalog(dash) {
    const key = `${dash.dialMax}|${dash.metric}`;
    if (key !== this._dialKey) {
      this._dialKey = key;
      const step = speedDialStep(dash.dialMax, dash.metric);
      const numbers = Math.max(4, Math.round(dash.dialMax / step));
      this._dialTop = numbers * step;
      drawDialScale(byId('analog-speed-ticks'), SPEED_DIAL, numbers * 2, (i) => String((i / 2) * step));
    }
    const rpm = dialAngle(clamp(dash.rpm / 7000, 0, 1.03));
    this.rpmNeedle.style('transform', `rotate(${rpm.toFixed(1)}deg)`);
    const speed = dialAngle(clamp(dash.speed / this._dialTop, 0, 1));
    this.speedNeedle.style('transform', `rotate(${speed.toFixed(1)}deg)`);
    this.analogGear.text(dash.gear);
    this.analogGear.toggle('redline', dash.redline);
    this._shiftHint(this.analogShiftHint, dash.shiftPrompt);
    this.analogSpeed.text(String(dash.speed));
    this.analogUnit.text(dash.unit);
    this.analogDistance.text(dash.distanceText);
  }
}

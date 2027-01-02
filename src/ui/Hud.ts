import { DRIVE_MODES } from '../data/driveModes';
import { Cluster } from '../cockpit/screens';
import { clamp } from '../core/math';
import { GearStick } from '../input/GearStick';
import type { Dashboard } from './Dashboard';
import { Live, byId } from './dom';

const FLASH_SECONDS = 0.085;
const NAV_STATES = ['exit', 'city', 'ramp', 'real'] as const;

export interface HudOptions {
  /** In the driver's seat, where the car's own instruments show. */
  inside: boolean;
  /** Whether the mirror at the top is on. */
  mirror: boolean;
  /** The words on the setup button. */
  status: string;
  /** What the driver has to do now, such as starting the engine, or nothing. */
  tip: string;
  /** What the button to get out of the car says, or nothing if there is nobody to get out for. */
  out: string;
  /** How far it still is until the police give the player's car back, or nothing. */
  loan: string;
}

const live = (id: string) => new Live(id);

/** Everything drawn over the road while driving. */
export class Hud {
  readonly root = byId('hud');
  private readonly bank = live('hud-bank');
  private readonly status = live('hud-status-summary');
  private readonly mirror = live('hud-rear-mirror');
  private readonly flash = live('radar-flash');
  private flashLeft = 0;

  private readonly guide = live('hud-guide');
  private readonly guideNext = live('guide-next');
  private readonly guideDistance = live('guide-distance');
  private readonly caution = live('hud-caution');
  private readonly slipstream = live('hud-slipstream');
  private readonly loan = live('hud-loan');

  private readonly assistBar = live('hud-assist-controls');
  private readonly assistMode = live('btn-assist-mode');

  private readonly dash = live('hud-dash');
  private readonly left = live('sig-left');
  private readonly hazard = live('sig-hazard');
  private readonly right = live('sig-right');
  private readonly low = live('sig-lowbeam');
  private readonly high = live('sig-highbeam');
  private readonly horn = live('sig-horn');
  private readonly page = new Live(document.documentElement);
  private readonly starts = [...document.querySelectorAll<HTMLElement>('.touch-start')].map((button) => new Live(button));
  private readonly parked = live('sig-handbrake');
  private readonly checks = ['sig-battery', 'sig-oil', 'sig-engine'].map(live);
  private readonly tip = live('hud-tip');
  private readonly tipText = live('hud-tip-text');
  private readonly out = live('btn-out');
  private readonly outText = live('btn-out-text');
  private readonly manual = live('hud-manual');
  private readonly pedals = (['clutch', 'brake', 'gas'] as const).map((id) => live(`pedal-${id}`));
  private readonly limit = live('hud-limit');
  private readonly limitNumber = live('hud-limit-num');
  private readonly digital = live('hud-digital-cluster');
  private readonly gear = live('hud-gear');
  private readonly shift = live('hud-shift-hint');
  private readonly speed = live('hud-speed');
  private readonly unit = live('hud-unit');
  private readonly revs = live('hud-revs');
  private readonly revBar = live('hud-rpm-bar');
  private readonly note = live('hud-note');
  private readonly distance = live('hud-distance');
  private readonly streak = live('hud-streak');
  private readonly condition = live('hud-condition');

  private readonly mode = live('hud-mode');
  private readonly touchLeft = live('touch-left');
  private readonly touchHazards = live('touch-hazards');
  private readonly touchRight = live('touch-right');
  private readonly touchLights = live('touch-lights');
  private readonly touchHandbrake = live('touch-handbrake');

  private readonly analog = byId<HTMLCanvasElement>('hud-analog-cluster');
  private readonly dials = new Cluster(true);
  private readonly sticks: readonly GearStick[];
  private readonly dialPicture = this.analog.getContext('2d') as CanvasRenderingContext2D;

  /** @param putInGear moves the gear stick, and says whether it went there */
  constructor(putInGear: (gear: number) => boolean) {
    this.sticks = ['hud-stick', 'touch-stick'].map((id) => new GearStick(byId(id), putInGear));
    this.analog.width = this.dials.canvas.width;
    this.analog.height = this.dials.canvas.height;
  }

  /** Hidden HUD controls cannot be reached with the keyboard either. */
  setActive(active: boolean) {
    this.root.inert = !active;
    this.root.classList.toggle('covered', !active);
  }

  flashScreen() {
    this.flash.toggle('active', true);
    this.flashLeft = FLASH_SECONDS;
  }

  update(dt: number, dash: Dashboard, { inside, mirror, status, tip, out, loan }: HudOptions) {
    if (this.flashLeft > 0) {
      this.flashLeft -= dt;
      if (this.flashLeft <= 0) this.flash.toggle('active', false);
    }
    this.bank.text(dash.bankText);
    this.status.text(status);
    this.mirror.show(mirror);
    this.tip.show(tip !== '');
    if (tip) this.tipText.text(tip);
    this.out.show(out !== '');
    if (out) this.outText.text(out);
    this.loan.show(loan !== '');
    if (loan) this.loan.text(loan);
    this.updateGuide(dash);

    this.mode.text(dash.driveModeName);
    for (const mode of DRIVE_MODES) this.mode.toggle(mode.toLowerCase(), dash.driveMode === mode);
    this.touchLeft.toggle('on', dash.leftLit);
    this.touchHazards.toggle('on', dash.hazardLit);
    this.touchRight.toggle('on', dash.rightLit);
    this.touchLights.toggle('on', dash.beamMode === 'long');
    this.touchHandbrake.toggle('on', dash.handbrakeOn);
    // Once the car is parked there is a button to switch off
    this.page.toggle('key-shown', dash.engine !== 'ON' || (dash.handbrakeOn && dash.speed < 3));
    for (const button of this.starts) button.text(dash.engine === 'ON' ? 'Stop' : 'Start');

    // In the car it shows between the dials
    this.assistBar.show(dash.assistText !== '' && !(inside && !document.documentElement.classList.contains('touch')));
    if (dash.assistText) {
      this.assistMode.text(dash.assistText);
      this.assistMode.toggle('limiter', dash.assistMode === 'limit');
    }
    this.dash.show(!inside);
    this.manual.show(dash.transmission === 'MANUAL');
    if (dash.transmission === 'MANUAL') {
      this.manual.toggle('alone', inside);
      [dash.clutchPressed ? 1 : 0, dash.brake, dash.throttle].forEach((down, i) => this.pedals[i].style('--down', down.toFixed(2)));
      for (const stick of this.sticks) stick.show(dash.gearNumber);
    }
    if (!inside) this.updateDash(dash);
    // Read by screen readers and tests, whichever way it is shown
    else this.speed.text(String(dash.speed));
  }

  private updateGuide({ nav, slipstream }: Dashboard) {
    for (const state of NAV_STATES) this.guide.toggle(state, nav.state === state);
    // In a town its name is enough, and at an exit its number helps
    this.guideNext.text(nav.state === 'city' ? nav.road : nav.state === 'exit' ? `Exit ${nav.exit} ${nav.next}` : nav.next);
    this.guideDistance.text(nav.distance);
    this.caution.show(nav.caution !== '');
    if (nav.caution) this.caution.text(nav.caution);
    this.slipstream.show(slipstream > 0.18);
  }

  private updateDash(dash: Dashboard) {
    this.left.toggle('on', dash.leftLit);
    this.hazard.toggle('on', dash.hazardLit);
    this.right.toggle('on', dash.rightLit);
    this.low.toggle('on', dash.beamMode === 'short');
    this.high.toggle('on', dash.beamMode === 'long');
    this.horn.toggle('on', dash.hornOn);
    this.horn.show(dash.hornOn);
    this.parked.toggle('on', dash.handbrakeOn);
    this.parked.show(dash.handbrakeOn);
    for (const lamp of this.checks) lamp.show(dash.checkLit);

    this.limitNumber.text(String(dash.limit));
    this.limit.toggle('over', dash.speeding);
    this.limit.style('--new', dash.limitNew.toFixed(2));
    this.note.text(dash.onShoulder ? 'Shoulder, no pay' : '');

    this.speed.text(String(dash.speed));
    this.digital.show(!dash.analog);
    this.analog.classList.toggle('hidden', !dash.analog);
    this.revs.show(!dash.analog);
    this.distance.show(!dash.analog);
    if (dash.analog) {
      this.dials.draw(dash);
      this.dialPicture.clearRect(0, 0, this.analog.width, this.analog.height);
      this.dialPicture.drawImage(this.dials.canvas, 0, 0);
    } else {
      this.unit.text(dash.unit);
      this.gear.text(dash.gear);
      this.gear.toggle('redline', dash.redline);
      this.shift.text(dash.engine !== 'ON' ? 'Off' : dash.shiftPrompt > 0 ? 'Shift up' : dash.shiftPrompt < 0 ? 'Shift down' : '');
      this.revBar.style('transform', `scaleX(${clamp(dash.rpmNorm, 0.02, 1).toFixed(3)})`);
      this.revs.toggle('high', dash.rpmNorm > 0.72);
      this.revs.toggle('redline', dash.redline);
    }
    this.distance.text(dash.distanceText);
    this.streak.show(dash.streakText !== '');
    if (dash.streakText) this.streak.text(`${dash.streakText} pay`);
    this.condition.show(dash.condition < 100);
    if (dash.condition < 100) {
      this.condition.text(`Condition ${dash.condition}%`);
      this.condition.toggle('alarm', dash.condition < 40);
    }
  }
}

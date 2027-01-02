import type { GameAudio } from '../audio/audio';
import type { Gamepad } from '../input/Gamepad';
import type { View } from '../render/View';
import type { DriveEvents, DriveListener } from '../sim/Drive';
import type { AssistReason } from '../sim/SpeedAssist';
import type { Hud } from '../ui/Hud';
import type { Toasts } from '../ui/Toasts';
import { formatMoney, formatSpeed, goalTask, speedUnit, toDisplaySpeed } from '../ui/format';

const SHAKE = { crash: 0.55, contact: 0.25, barrier: 0.25 };
const GATE_SHAKE = 0.42;

interface FeedbackParts {
  audio: GameAudio;
  toasts: Toasts;
  view: View;
  hud: Hud;
  isMetric(): boolean;
  /** The control for the clutch, as the player knows it. */
  clutchName(): string;
  onCrash(crash: DriveEvents['crash']): void;
  /** Cruise control or the speed limiter changed. */
  onAssist(): void;
}

/** Tells the player what happened during the drive: messages, sounds, camera shake and flames. */
export class Feedback implements DriveListener {
  /** Set by the game once there is one. */
  gamepad: Gamepad | null = null;

  constructor(private readonly parts: FeedbackParts) {}

  key({ turn }: DriveEvents['key']) {
    const { audio, toasts } = this.parts;
    if (turn === 'stops') toasts.message('Engine off', 1.2);
    else if (turn === 'moving') toasts.message('Stop first to switch the engine off', 1.6);
    else if (turn === 'brake' || turn === 'clutch') {
      audio.playSwitch(false);
      toasts.message(turn === 'brake' ? 'Hold the brake while you start the engine' : 'Press the clutch while you start the engine, or shift to neutral', 2);
    }
  }

  shift({ mode, dir }: DriveEvents['shift']) {
    this.parts.audio.playShift(mode, dir);
  }

  shiftDenied() {
    this.parts.audio.playShiftDenied();
    this.parts.toasts.message('Too fast for that gear', 1.2);
  }

  shiftGrind({ reason }: DriveEvents['shiftGrind']) {
    this.parts.audio.playGearGrind();
    this.parts.toasts.message(reason === 'overrev' ? 'Too fast for that gear' : `Hold ${this.parts.clutchName()} to shift`, 1.2);
  }

  turboRelease({ boost }: DriveEvents['turboRelease']) {
    this.parts.audio.playTurboRelease(boost);
  }

  backfire({ intensity }: DriveEvents['backfire']) {
    this.parts.audio.playBackfire(intensity);
    this.parts.view.emitBackfire(intensity);
  }

  private hit(kind: keyof typeof SHAKE, intensity: number) {
    this.parts.audio.playCollision(kind);
    this.parts.view.rig.addShake(intensity * SHAKE[kind]);
    this.gamepad?.rumble(Math.min(1, 0.35 + intensity * 0.65), kind === 'crash' ? 550 : 180);
  }

  barrier({ intensity }: DriveEvents['barrier']) {
    this.hit('barrier', intensity);
  }

  contact({ intensity }: DriveEvents['contact']) {
    this.hit('contact', intensity);
  }

  crash(crash: DriveEvents['crash']) {
    this.hit('crash', crash.intensity);
    this.parts.onCrash(crash);
  }

  pass({ earned, slipstream, isClose, intensity }: DriveEvents['pass']) {
    if (slipstream) this.parts.audio.playPassWhoosh(intensity);
    const label = slipstream ? 'slingshot pass' : isClose ? 'close pass' : 'clean pass';
    this.parts.toasts.bonus(`+${formatMoney(earned)} ${label}`);
  }

  threadNeedle({ earned }: DriveEvents['threadNeedle']) {
    this.parts.toasts.bonus(`+${formatMoney(earned)} between two cars`);
  }

  cityEnter({ city, bonus }: DriveEvents['cityEnter']) {
    this.parts.audio.playCityChime(false);
    this.parts.toasts.message(`Welcome to ${city.name}, ${city.cashMult.toFixed(2)}x pay`, 3.2);
    if (bonus) this.parts.toasts.bonus(`+${formatMoney(bonus)} arrival`);
  }

  cityComplete({ city, bonus }: DriveEvents['cityComplete']) {
    this.parts.audio.playCityChime(true);
    this.parts.toasts.message(`Leaving ${city.name}`, 3);
    if (bonus) this.parts.toasts.bonus(`+${formatMoney(bonus)} crossed the city`);
  }

  placeReached({ name, bonus }: DriveEvents['placeReached']) {
    this.parts.audio.playCityChime(false);
    this.parts.toasts.message(name, 2.6);
    if (bonus) this.parts.toasts.bonus(`+${formatMoney(bonus)} reached ${name}`);
  }

  link({ city }: DriveEvents['link']) {
    this.parts.audio.playCityChime(false);
    this.parts.toasts.message(city.subtitle, 3);
  }

  turning({ towards, joins }: DriveEvents['turning']) {
    this.parts.audio.playCityChime(false);
    this.parts.toasts.message(joins ? `On to the D-100, towards ${towards}` : `Turning back towards ${towards}`, 3);
  }

  radarFine({ s, ticket, speedKmh, limitKmh }: DriveEvents['radarFine']) {
    this.parts.audio.playRadarFlash();
    this.parts.view.triggerRadarFlash(s);
    this.parts.hud.flashScreen();
    this.parts.view.rig.addShake(0.14);
    this.parts.toasts.fine(`Speeding fine −${formatMoney(ticket)}, ${this.speeds(speedKmh, limitKmh)}`);
  }

  goal({ goal, target, reward }: DriveEvents['goal']) {
    this.parts.audio.playCityChime(true);
    this.parts.toasts.message(`Goal done: ${goalTask(goal, target, this.parts.isMetric())}`, 4);
    this.parts.toasts.bonus(`+${formatMoney(reward)} ${goal.name}`);
  }

  daily({ row, reward }: DriveEvents['daily']) {
    this.parts.audio.playCityChime(true);
    this.parts.toasts.message(row > 1 ? `Day ${row} in a row` : 'First drive today', 3);
    this.parts.toasts.bonus(`+${formatMoney(reward)} for today`);
  }

  toll({ name, entry, due, paid, broken, d, speed }: DriveEvents['toll']) {
    const { audio, toasts, view } = this.parts;
    if (broken) {
      const flight = view.breakBarrier(d, speed);
      audio.playBarrierBreak(flight?.airtime ?? 0);
      view.rig.addShake(GATE_SHAKE);
      const high = flight && (this.parts.isMetric() ? `${Math.round(flight.height)} m` : `${Math.round(flight.height * 3.281)} ft`);
      toasts.fine(`Too fast for the toll gate, barrier broken −${formatMoney(broken)}${high ? `. It flew ${high} high` : ''}`);
    } else audio.playCityChime(false);
    if (entry) toasts.message(`${name} toll gate, you pay when you leave`, 2.6);
    else toasts.message(paid < due ? `Toll ${formatMoney(due)}, you only had ${formatMoney(paid)}` : `${name} toll gate, ${formatMoney(paid)} paid`, 2.6);
  }

  recklessFine({ ticket, hitPolice }: DriveEvents['recklessFine']) {
    this.parts.audio.playSiren();
    this.parts.toasts.fine(`Reckless driving −${formatMoney(ticket)}${hitPolice ? ', police car hit' : ''}`);
  }

  radarPass({ speedKmh, limitKmh }: DriveEvents['radarPass']) {
    this.parts.audio.playRadarPass();
    this.parts.toasts.message(`Speed camera passed, ${this.speeds(speedKmh, limitKmh)}`, 1.6);
  }

  private speeds(speedKmh: number, limitKmh: number) {
    const metric = this.parts.isMetric();
    return `${toDisplaySpeed(speedKmh, metric)} in a ${toDisplaySpeed(limitKmh, metric)} ${speedUnit(metric)} zone`;
  }

  blindSpotWarning() {
    this.parts.audio.playBlindSpotWarning();
  }

  blinker({ on }: DriveEvents['blinker']) {
    this.parts.audio.playBlinkerTick(on);
  }

  headlights({ long, isNight }: DriveEvents['headlights']) {
    this.parts.audio.playHeadlights(long);
    if (isNight) this.parts.toasts.message(long ? 'High beam' : 'Low beam', 1.1);
  }

  assist({ reason, assist }: DriveEvents['assist']) {
    if (reason !== 'tooSlow' && reason !== 'forbidden') this.parts.audio.playSwitch(assist.mode !== 'off');
    this.parts.onAssist();
    const speed = (kmh: number) => formatSpeed(kmh, this.parts.isMetric());
    const target = speed(assist.targetKmh);
    const messages: Record<AssistReason, string> = {
      off: 'Speed assist off',
      forbidden: 'This room does without speed assist',
      braked: 'Cruise control off',
      shoulder: 'No cruise control on the shoulder',
      tooSlow: `Cruise control needs ${speed(30)}`,
      cruise: `Cruise control ${target}`,
      limit: `Speed limiter ${target}`,
      adjusted: `${assist.mode === 'cruise' ? 'Cruise control' : 'Speed limiter'} ${target}`
    };
    this.parts.toasts.message(messages[reason], reason === 'shoulder' ? 1.6 : 1.3);
  }
}

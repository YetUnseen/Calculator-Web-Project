import type { GameAudio } from '../audio/audio';
import type { Gamepad } from '../input/Gamepad';
import type { View } from '../render/View';
import type { DriveEvents, DriveListener } from '../sim/Drive';
import type { AssistReason } from '../sim/SpeedAssist';
import type { Fault } from '../sim/policeStop';
import type { Hud } from '../ui/Hud';
import type { Toasts } from '../ui/Toasts';
import { driverName } from '../ui/FightHud';
import { formatDistance, formatHeight, formatMoney, formatSpeed, goalTask, speedUnit, toDisplaySpeed } from '../ui/format';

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
  /** A fight begins, or is over and the player sits in the car again. */
  onFight(foe: string | null): void;
  /** The police are on their way to a fight. */
  onPolice(): void;
  /** The police took the player's car, or gave it back. */
  onCar(taken: boolean): void;
  /** Shakes the phone or tablet, if the player likes that. */
  buzz(milliseconds: number): void;
}

/** Tells the player what happened during the drive: messages, sounds, camera shake and flames. */
export class Feedback implements DriveListener {
  /** Set by the game once there is one. */
  gamepad: Gamepad | null = null;

  /** How often the game has said what it means to be flashed at. */
  private explained = 0;

  constructor(private readonly parts: FeedbackParts) {}

  key({ turn }: DriveEvents['key']) {
    const { toasts } = this.parts;
    if (turn === 'stops') toasts.message('Engine off', 1.2);
    else if (turn === 'moving') toasts.message('Stop first to switch the engine off', 1.6);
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
    this.parts.toasts.message(reason === 'overrev' ? 'Too fast for that gear' : reason === 'moving' ? 'Stop the car first' : `Hold ${this.parts.clutchName()} to shift`, 1.2);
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
      toasts.fine(`Too fast for the toll gate, barrier broken −${formatMoney(broken)}${flight ? `. It flew ${formatHeight(flight.height, this.parts.isMetric())} high` : ''}`);
    } else audio.playCityChime(false);
    if (entry) toasts.message(`${name} toll gate, you pay when you leave`, 2.6);
    else toasts.message(paid < due ? `Toll ${formatMoney(due)}, you only had ${formatMoney(paid)}` : `${name} toll gate, ${formatMoney(paid)} paid`, 2.6);
  }

  recklessFine({ ticket, hitPolice }: DriveEvents['recklessFine']) {
    this.parts.audio.playSiren();
    this.parts.toasts.fine(`Reckless driving −${formatMoney(ticket)}${hitPolice ? ', police car hit' : ''}`);
  }

  provoked({ anger, stops }: DriveEvents['provoked']) {
    if (!stops && anger < 0.35) return;
    this.parts.audio.playAngryHorn(stops);
    if (stops) this.parts.toasts.message('That driver has had enough and is pulling over', 3.2);
  }

  driverOut({ npc, behind }: DriveEvents['driverOut']) {
    this.parts.toasts.message(`${driverName(npc.typeKey)} got out and is ${behind ? 'coming to your window' : 'waiting for you on the shoulder'}`, 4.5);
  }

  /** What others make of how the player drives. Lights speak for themselves after the first times. */
  mood({ mood, npc, ahead }: DriveEvents['mood']) {
    const { audio, toasts } = this.parts, near = Math.min(1, 14 / Math.max(14, Math.abs(ahead) + 4));
    if (mood === 'flash') {
      if (ahead > 0 || this.explained >= 3) return;
      this.explained++;
      toasts.message('The driver behind flashes you: they want to get past', 2.8);
    } else if (mood === 'horn') audio.playAngryHorn(false, near);
    else if (mood === 'angry horn') audio.playAngryHorn(true, near);
    else if (mood === 'tails') toasts.message('An angry driver is after you. Pull over to settle it, or lose them', 4.5);
    else if (mood === 'follows') {
      if (npc.typeKey !== 'police') toasts.message('They are pulling over as well', 2.6);
    }
    else if (mood === 'gives up') toasts.message('The angry driver has given up', 2.2);
  }

  letIn({ earned }: DriveEvents['letIn']) {
    this.parts.toasts.bonus(`+${formatMoney(earned)} let somebody in`);
  }

  staysInside() {
    this.parts.audio.playAngryHorn(false);
    this.parts.toasts.message('They stay in the car', 2);
  }

  noRoom() {
    this.parts.toasts.message('There is no room to fight here', 2);
  }

  fightBegins({ foe }: DriveEvents['fightBegins']) {
    this.parts.toasts.clear();
    this.parts.onFight(driverName(foe.typeKey));
  }

  fightSwing({ punch }: DriveEvents['fightSwing']) {
    this.parts.audio.playSwing(punch === 'swing');
  }

  fightBlow({ byPlayer, blow }: DriveEvents['fightBlow']) {
    if (blow === 'ducked' || blow === 'missed') return;
    const hard = blow === 'hard' || blow === 'broken', strength = blow === 'blocked' ? 0.25 : hard ? 1 : 0.55;
    this.parts.audio.playPunch(blow);
    this.parts.view.people.jolt(strength);
    if (byPlayer) this.gamepad?.rumble(strength * 0.4, 70);
    else {
      this.gamepad?.rumble(0.3 + strength * 0.6, 160);
      this.parts.buzz(hard ? 45 : 20);
    }
  }

  policeComes() {
    this.parts.audio.playSiren();
    this.parts.onPolice();
  }

  policeCheck({ what, ticket = 0, earned = 0, faults = [], speedKmh = 0, limitKmh = 0 }: DriveEvents['policeCheck']) {
    const { audio, toasts } = this.parts;
    if (what === 'waved') audio.playWhistle();
    else if (what === 'well') {
      audio.playCityChime(false);
      toasts.message('Papers in order. Drive carefully', 2.8);
      toasts.bonus(`+${formatMoney(earned)} police check`);
    } else if (what === 'ticket') {
      const words: Record<Fault, string> = { speed: this.speeds(speedKmh, limitKmh), damage: 'a car in this state', tint: 'dark windows', plate: 'no number plates', ran: 'driving off' };
      toasts.fine(`Ticket −${formatMoney(ticket)}: ${faults.map((fault) => words[fault]).join(', ')}`);
    } else if (what === 'flees') {
      audio.playSiren();
      toasts.message('You drove on. The police are coming after you', 3.4);
    } else if (what === 'escaped') toasts.fine(`You lost the police, but they have your number. The ticket came by post: −${formatMoney(ticket)}`);
    else if (what === 'unknown') toasts.message('You lost the police, and there was no plate to write down', 3.6);
  }

  helped({ earned }: DriveEvents['helped']) {
    this.parts.audio.playCityChime(true);
    this.parts.toasts.message('Jump start done. They are on their way home', 3);
    this.parts.toasts.bonus(`+${formatMoney(earned)} helped somebody`);
  }

  carTaken({ metres }: DriveEvents['carTaken']) {
    this.parts.toasts.message(`The police took your car. Drive ${this.way(metres)} in this old one to get it back`, 6);
    this.parts.onCar(true);
  }

  carBack() {
    this.parts.onCar(false);
  }

  private way(metres: number) {
    return formatDistance(metres, this.parts.isMetric());
  }

  fightDecided({ result }: DriveEvents['fightDecided']) {
    if (result !== 'police') this.parts.audio.playFall();
  }

  fightOver({ result, money }: DriveEvents['fightOver']) {
    const { toasts } = this.parts;
    this.parts.onFight(null);
    if (result === 'won') {
      toasts.message('You won the fight', 3);
      toasts.bonus(`+${formatMoney(money)}, and a better streak`);
    } else if (result === 'lost') {
      toasts.message('You lost the fight', 3);
      if (money > 0) toasts.fine(`−${formatMoney(money)}, gone from your pocket`);
    } else {
      toasts.message('The police broke it up', 3);
      toasts.fine(`Fined for fighting −${formatMoney(money)}`);
    }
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

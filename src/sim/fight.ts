import { clamp, smoothstep } from '../core/math';
import type { Temper } from './types';

/** What somebody in a fight is doing. */
export type Move = 'guard' | 'walk' | 'draw' | 'left' | 'right' | 'swing' | 'block' | 'duck' | 'hurt' | 'fall' | 'sit' | 'cheer' | 'give up';
type Punch = 'left' | 'right' | 'swing';

/** Seconds until a punch lands, until one can move again, what it does, and from how far away it still lands. */
const PUNCHES: Record<Punch, { lands: number; lasts: number; hurts: number; reach: number }> = {
  left: { lands: 0.1, lasts: 0.34, hurts: 6, reach: 1.02 },
  right: { lands: 0.14, lasts: 0.4, hurts: 8, reach: 1.06 },
  swing: { lands: 0.24, lasts: 0.62, hurts: 13, reach: 1.1 }
};
const COMBO: readonly Punch[] = ['left', 'right', 'swing'];
/** So long after a punch the next one still belongs to it. */
const COMBO_SECONDS = 0.5;
/** A press that comes a little early counts as soon as it can. */
const EARLY_SECONDS = 0.22;
const DUCK = { from: 0.03, to: 0.33, lasts: 0.44 };
const HURT_SECONDS = 0.34, STUNNED_SECONDS = 0.75;
/** What comes through a block, and how many points of punches it takes before it gives way. */
const THROUGH_BLOCK = 0.15, BLOCK_HOLDS = 34;
/** Whoever punches against a block needs longer until the next one. */
const RECOIL_SECONDS = 0.14;
/** Whoever has just missed someone who ducked is open for so long, and is hit harder. */
const OPEN_SECONDS = 0.5, OPEN_MORE = 1.5;
/** After so many hits in a row the other one hits back. */
const PATIENCE = 2;
const AHEAD_MS = 1.65, BACK_MS = 1.3;
/** A punch goes along with a step ahead, until the other one is this near. */
const LUNGE_MS = 1.7, LUNGE_TO = 0.88;
/** How near the two can get, and how far they can go from the middle. */
const NEAREST = 0.7, EDGE = 1.75;
const READY_SECONDS = 1.1, OVER_SECONDS = 2.7, POLICE_SECONDS = 2.4, WAKING_SECONDS = 3;
const FADE_SECONDS = 0.35;

/** How the other one fights. */
interface Skill {
  health: number;
  /** How hard the punches are. */
  force: number;
  /** Seconds between two attacks. */
  rest: number;
  /** How long one sees a punch coming. */
  warns: number;
  /** How often they block or duck when a punch comes. */
  guards: number;
  /** How likely one more punch follows. */
  more: number;
}
const SKILLS: Record<Temper, Skill> = {
  calm: { health: 78, force: 0.9, rest: 1.35, warns: 0.5, guards: 0.3, more: 0.3 },
  commuter: { health: 86, force: 0.97, rest: 1.15, warns: 0.45, guards: 0.36, more: 0.45 },
  brisk: { health: 92, force: 1.02, rest: 0.95, warns: 0.41, guards: 0.42, more: 0.55 },
  spirited: { health: 96, force: 1.06, rest: 0.8, warns: 0.38, guards: 0.46, more: 0.65 },
  heavy: { health: 104, force: 1.22, rest: 1.4, warns: 0.52, guards: 0.28, more: 0.35 }
};

export interface Fighter {
  /** Metres to the right of the middle, seen from the side. */
  x: number;
  /** Which way they look: 1 to the right. */
  way: 1 | -1;
  /** How fast they go, ahead or back. */
  pace: number;
  /** 1 down to 0. */
  health: number;
  readonly most: number;
  move: Move;
  /** Seconds since they began with it. */
  t: number;
  /** Seconds they still cannot do anything else. */
  busy: number;
  /** Whether the punch on its way has arrived yet. */
  landed: boolean;
  /** Which punch of a row comes next, and for how long it still belongs to it. */
  next: number;
  row: number;
  /** What a block still takes. */
  cover: number;
  /** Seconds in which a punch hurts more. */
  open: number;
}

export type Blow = 'hit' | 'hard' | 'blocked' | 'broken' | 'ducked' | 'missed';
export type FightResult = 'won' | 'lost' | 'police';
/** `ready` before it begins; `over` once it is decided; `waking` where the player lost and comes to beside the car; `done`. */
export type Phase = 'ready' | 'on' | 'over' | 'waking' | 'done';

export interface FightEvents {
  swing(byPlayer: boolean, punch: Punch): void;
  blow(byPlayer: boolean, blow: Blow): void;
  decided(result: FightResult): void;
}

/** What the player wants to do. */
export interface FightInput { walk: number; block: boolean }

/** A fight of the player, on the left, against somebody else. Knows nothing of roads, money or the screen. */
export class Fight {
  readonly player: Fighter;
  readonly foe: Fighter;
  readonly input: FightInput = { walk: 0, block: false };
  phase: Phase = 'ready';
  result: FightResult | null = null;
  /** Seconds in this phase. */
  t = 0;
  /** Seconds since the beginning, for what goes on all the time. */
  time = 0;
  /** What the player has pressed, and for how many seconds it still counts. */
  private wish: 'punch' | 'duck' | null = null;
  private wishFor = 0;
  private readonly skill: Skill;
  private readonly rng: () => number;
  private readonly events: Partial<FightEvents>;
  /** Seconds until the other one attacks, how many punches are still to come, and until they have decided what to do about one of ours. */
  private rest: number;
  private more = 0;
  private answer: 'block' | 'duck' | null = null;
  private answerIn = 0;
  private holds = 0;
  private stroll = 0;
  /** How many hits they have taken since they last hit back: after a few they do, and nothing stops them. */
  private taken = 0;
  private firm = false;

  constructor(temper: Temper, rng: () => number, events: Partial<FightEvents> = {}) {
    this.skill = SKILLS[temper];
    this.rng = rng;
    this.events = events;
    const fighter = (x: number, way: 1 | -1, most: number): Fighter => ({
      x, way, pace: 0, health: 1, most, move: 'guard', t: 0, busy: 0, landed: true, next: 0, row: 0, cover: BLOCK_HOLDS, open: 0
    });
    this.player = fighter(-0.95, 1, 100);
    this.foe = fighter(0.95, -1, this.skill.health);
    this.rest = 0.5 + rng() * 0.6;
  }

  get distance() {
    return this.foe.x - this.player.x;
  }

  /** How dark the picture is, 0 to 1: it fades in, and out again. */
  get fade() {
    const { phase, t } = this;
    if (phase === 'ready') return 1 - smoothstep(0, FADE_SECONDS, t);
    if (phase === 'over') return smoothstep(-FADE_SECONDS, 0, t - this.overFor);
    if (phase === 'waking') return Math.max(1 - smoothstep(0, FADE_SECONDS * 2, t), smoothstep(-FADE_SECONDS, 0, t - WAKING_SECONDS));
    return 0;
  }

  private get overFor() {
    return this.result === 'police' ? POLICE_SECONDS : OVER_SECONDS;
  }

  punch() {
    this.want('punch');
  }

  duck() {
    this.want('duck');
  }

  private want(what: 'punch' | 'duck') {
    if (this.phase !== 'on') return;
    this.wish = what;
    this.wishFor = EARLY_SECONDS;
  }

  /** Somebody parts the two. */
  breakUp() {
    if (this.phase === 'ready' || this.phase === 'on') this.decide('police');
  }

  private decide(result: FightResult) {
    const { player, foe } = this;
    this.result = result;
    this.phase = 'over';
    this.t = 0;
    this.input.walk = 0;
    this.input.block = false;
    if (result === 'police') for (const one of [player, foe]) this.begin(one, 'give up', 99);
    else {
      this.begin(result === 'won' ? foe : player, 'fall', 99);
      const winner = result === 'won' ? player : foe;
      winner.pace = 0;
      // The punch that did it is finished first
      winner.busy = Math.max(0.3, (PUNCHES[winner.move as Punch]?.lasts ?? 0) - winner.t);
    }
    this.events.decided?.(result);
  }

  private begin(one: Fighter, move: Move, busy: number) {
    one.move = move;
    one.t = 0;
    one.busy = busy;
    one.pace = 0;
  }

  private strike(one: Fighter, punch = COMBO[one.row > 0 ? one.next : 0]) {
    this.begin(one, punch, PUNCHES[punch].lasts);
    one.landed = false;
    one.next = (COMBO.indexOf(punch) + 1) % COMBO.length;
    one.row = PUNCHES[punch].lasts + COMBO_SECONDS;
    this.events.swing?.(one === this.player, punch);
  }

  /** The punch of `one` arrives where the other stood when it began. */
  private land(one: Fighter, other: Fighter, force: number) {
    const mine = one === this.player, { hurts, reach } = PUNCHES[one.move as Punch];
    one.landed = true;
    if (this.distance > reach) {
      this.events.blow?.(mine, 'missed');
      return;
    }
    if (other.move === 'duck' && other.t > DUCK.from && other.t < DUCK.to) {
      one.busy += 0.22;
      one.open = OPEN_SECONDS;
      this.events.blow?.(mine, 'ducked');
      return;
    }
    let points = hurts * force * (other.open > 0 ? OPEN_MORE : 1), blow: Blow = one.move === 'swing' || other.open > 0 ? 'hard' : 'hit';
    if (other.move === 'block') {
      other.cover -= points;
      blow = other.cover > 0 ? 'blocked' : 'broken';
      if (blow === 'blocked') points *= THROUGH_BLOCK;
      else other.cover = BLOCK_HOLDS;
    }
    // Nobody is beaten behind a block that holds
    const least = blow === 'blocked' ? 0.01 : 0;
    other.health = Math.max(least, other.health - points / other.most);
    other.open = 0;
    if (blow === 'blocked') {
      one.busy += RECOIL_SECONDS;
      // Blocking and hitting back pays for the player
      if (!mine) one.open = OPEN_SECONDS;
    }
    if (mine) this.taken += blow === 'blocked' ? 0.5 : 1;
    const push = blow === 'hard' || blow === 'broken' ? 0.24 : blow === 'blocked' ? 0.06 : 0.1;
    other.x = clamp(other.x - other.way * push, -EDGE, EDGE);
    this.events.blow?.(mine, blow);
    if (other.health <= 0) this.decide(mine ? 'won' : 'lost');
    // A light punch does not stop the other one in the middle of theirs
    else if (mine && (other.move === 'draw' || !other.landed) && (this.firm || blow !== 'hard')) return;
    else if (blow !== 'blocked') this.begin(other, 'hurt', blow === 'broken' ? STUNNED_SECONDS : HURT_SECONDS);
  }

  step(dt: number) {
    const { player, foe } = this;
    this.t += dt;
    this.time += dt;
    for (const one of [player, foe]) {
      one.t += dt;
      one.busy = Math.max(0, one.busy - dt);
      one.row = Math.max(0, one.row - dt);
      one.open = Math.max(0, one.open - dt);
      if (one.move !== 'block') one.cover = Math.min(BLOCK_HOLDS, one.cover + dt * 9);
    }
    switch (this.phase) {
      case 'ready':
        if (this.t >= READY_SECONDS) this.to('on');
        return;
      case 'over':
        for (const one of [player, foe]) {
          if (one.move === 'fall' || one.move === 'sit' || one.move === 'cheer' || one.move === 'give up' || one.busy > 0) continue;
          this.begin(one, 'cheer', 99);
        }
        if (this.t >= this.overFor) this.to(this.result === 'lost' ? 'waking' : 'done');
        return;
      case 'waking':
        if (this.t >= WAKING_SECONDS) this.to('done');
        return;
      case 'done':
        return;
    }
    this.lead(dt);
    this.think(dt);
    for (const one of [player, foe]) {
      if (this.phase !== 'on') return;
      const punch = PUNCHES[one.move as Punch];
      if (punch && !one.landed && one.t >= punch.lands) this.land(one, one === player ? foe : player, one === player ? 1 : this.skill.force);
    }
    this.walk(dt);
  }

  private to(phase: Phase) {
    this.phase = phase;
    this.t = 0;
  }

  /** What the player does. */
  private lead(dt: number) {
    const { player, input } = this;
    this.wishFor -= dt;
    if (this.wishFor <= 0) this.wish = null;
    if (player.busy > 0) return;
    if (this.wish === 'punch') this.strike(player);
    else if (this.wish === 'duck') this.begin(player, 'duck', DUCK.lasts);
    else {
      this.stand(player, input.block, input.walk);
      return;
    }
    this.wish = null;
  }

  private stand(one: Fighter, blocks: boolean, walk: number) {
    const move: Move = blocks ? 'block' : Math.abs(walk) > 0.1 ? 'walk' : 'guard';
    if (one.move !== move) this.begin(one, move, 0);
    const ahead = walk * one.way;
    one.pace = blocks ? 0 : clamp(ahead, -1, 1) * (ahead > 0 ? AHEAD_MS : BACK_MS);
  }

  /** What the other one does. */
  private think(dt: number) {
    const { player, foe, skill, rng } = this;
    const punches = player.move in PUNCHES && !player.landed;
    this.rest -= dt;
    this.holds -= dt;
    this.stroll -= dt;
    // They decide once for every punch that comes, and need a moment for it
    if (!punches) this.answerIn = -1;
    else if (this.answerIn === -1) {
      this.answerIn = 0.03 + rng() * 0.09;
      this.answer = this.distance > 1.25 || rng() > skill.guards + (this.taken > 0 ? 0.25 : 0) ? null : rng() < 0.68 ? 'block' : 'duck';
    } else if (this.answerIn > 0) this.answerIn = Math.max(0, this.answerIn - dt);

    if (foe.move === 'draw' && foe.t >= skill.warns) {
      this.strike(foe, rng() < 0.35 ? 'swing' : 'right');
      return;
    }
    if (foe.move === 'draw') foe.pace = this.distance > LUNGE_TO ? LUNGE_MS * 0.7 : 0;
    if (foe.busy > 0 || foe.move === 'draw') return;
    if (punches && this.answerIn === 0 && this.answer && this.taken < PATIENCE) {
      if (this.answer === 'duck') this.begin(foe, 'duck', DUCK.lasts);
      else {
        this.holds = 0.3 + rng() * 0.35;
        // From behind the block they hit back
        this.rest = Math.min(this.rest, this.holds);
        this.stand(foe, true, 0);
      }
      this.answer = null;
      return;
    }
    if (this.more > 0 && foe.row > 0 && this.distance < 1.12) {
      this.more--;
      this.strike(foe);
      return;
    }
    this.more = 0;
    if (this.holds > 0) {
      this.stand(foe, true, 0);
      return;
    }
    this.firm = this.taken >= PATIENCE && this.distance < 1.12;
    if (this.firm || (this.rest <= 0 && this.distance < 1.04)) {
      this.taken = 0;
      // One sees the shoulder go back first
      this.begin(foe, 'draw', 0);
      this.rest = skill.warns + skill.rest * (0.6 + rng() * 0.8);
      this.more = (this.firm ? 1 : 0) + (rng() < skill.more ? 1 : 0);
      return;
    }
    if (this.stroll <= 0) this.stroll = 0.7 + rng() * 0.8;
    // Between two attacks they keep just out of reach
    const wanted = this.rest < 0.35 ? 0.9 : 1.22, away = this.distance - wanted;
    this.stand(foe, false, Math.abs(away) < 0.06 ? 0 : clamp(-away * 3, -0.75, 1) * (this.stroll < 0.35 && this.rest > 0.35 ? 0 : 1));
  }

  private walk(dt: number) {
    const { player, foe } = this;
    for (const one of [player, foe]) if (one.move in PUNCHES) one.pace = !one.landed && this.distance > LUNGE_TO ? LUNGE_MS : 0;
    for (const one of [player, foe]) one.x = clamp(one.x + one.pace * one.way * dt, -EDGE, EDGE);
    const close = NEAREST - this.distance;
    if (close <= 0) return;
    // Whoever pushes moves the other one back
    const share = player.pace > foe.pace ? 0.25 : player.pace < foe.pace ? 0.75 : 0.5;
    player.x -= close * share;
    foe.x += close * (1 - share);
    if (player.x < -EDGE) foe.x += -EDGE - player.x;
    if (foe.x > EDGE) player.x -= foe.x - EDGE;
    player.x = clamp(player.x, -EDGE, EDGE);
    foe.x = clamp(foe.x, -EDGE, EDGE);
  }
}

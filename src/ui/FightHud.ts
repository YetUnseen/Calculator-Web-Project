import type { ArchetypeId } from '../data/archetypes';
import type { PressHandlers } from '../input/Keyboard';
import type { Fight } from '../sim/fight';
import { all, byId, Live } from './dom';

const DRIVERS: Partial<Record<ArchetypeId, string>> = { taxi: 'Taxi driver', van: 'Van driver', pickup: 'Pickup driver', sahin: 'Şahin driver', hatchback: 'Hatchback driver' };
export const driverName = (typeKey: ArchetypeId) => DRIVERS[typeKey] ?? 'Other driver';

/** Share of a bar per second that the pale part behind it goes back, and how long it waits first. */
const FOLLOWS = 0.55, WAITS_SECONDS = 0.45;
const HINT_SECONDS = 6;

/** One health bar: what is left, and behind it what the last punches took. */
class Bar {
  private readonly left: Live;
  private readonly lost: Live;
  private shown = 1;
  private behind = 1;
  private wait = 0;

  constructor(private readonly element: HTMLElement) {
    this.left = new Live(element.querySelector('.left') as HTMLElement);
    this.lost = new Live(element.querySelector('.lost') as HTMLElement);
  }

  reset() {
    this.shown = this.behind = 1;
    this.wait = 0;
    this.draw();
  }

  update(health: number, dt: number) {
    if (health < this.shown) this.wait = WAITS_SECONDS;
    this.shown = health;
    this.wait -= dt;
    if (this.wait <= 0) this.behind = Math.max(health, this.behind - dt * FOLLOWS);
    this.draw();
  }

  private draw() {
    this.left.style('transform', `scaleX(${this.shown.toFixed(3)})`);
    this.lost.style('transform', `scaleX(${this.behind.toFixed(3)})`);
    this.left.toggle('low', this.shown < 0.25);
    this.element.setAttribute('aria-valuenow', String(Math.round(this.shown * 100)));
  }
}

/** All there is on the screen during a fight: two health bars, and on a touch screen the buttons to fight with. */
export class FightHud {
  private readonly bars = ['fight-you', 'fight-foe'].map((id) => new Bar(byId(id)));
  private readonly root = new Live('hud-fight');
  private readonly name = new Live('fight-foe-name');
  private readonly hint = new Live('fight-hint');
  private readonly police = new Live('fight-police');
  private policeCome = false;
  private readonly fingers = new Map<number, HTMLElement>();
  /** How many fights there were, and for how long the keys are still shown. */
  private fights = 0;
  private hintLeft = 0;

  constructor(private readonly handlers: PressHandlers) {
    for (const button of all('[data-fight]', this.root.element)) {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (this.fingers.has(event.pointerId)) return;
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          // The finger is already gone; its pointerup still arrives
        }
        this.fingers.set(event.pointerId, button);
        button.classList.add('pressed');
        handlers.press(button.dataset.fight as string);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, ({ pointerId }) => this.lift(pointerId));
      button.addEventListener('contextmenu', (event) => event.preventDefault());
    }
  }

  private lift(pointerId: number) {
    const button = this.fingers.get(pointerId);
    if (!button) return;
    this.fingers.delete(pointerId);
    button.classList.remove('pressed');
    this.handlers.release(button.dataset.fight as string);
  }

  releaseAll() {
    for (const pointerId of [...this.fingers.keys()]) this.lift(pointerId);
  }

  open(foe: string) {
    this.name.text(foe);
    this.policeCome = false;
    for (const bar of this.bars) bar.reset();
    this.hintLeft = this.fights++ === 0 ? HINT_SECONDS : 0;
  }

  /** The police are on their way. */
  warn() {
    this.policeCome = true;
  }

  update(dt: number, { player, foe, phase }: Fight) {
    this.police.show(this.policeCome && phase === 'on');
    this.bars[0].update(player.health, dt);
    this.bars[1].update(foe.health, dt);
    this.hintLeft = Math.max(0, this.hintLeft - dt);
    this.hint.toggle('faded', this.hintLeft <= 0 || phase === 'over' || phase === 'waking');
    this.root.toggle('away', phase === 'waking' || phase === 'done');
  }
}

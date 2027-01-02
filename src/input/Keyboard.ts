import { ACTIONS, FIGHT_ACTIONS, type Bindings } from './actions';

const ACTION_BY_ID = new Map([...FIGHT_ACTIONS, ...ACTIONS].map((action) => [action.id, action]));
const FIGHT_KEYS = new Map(FIGHT_ACTIONS.flatMap(({ id, key, alternates }) => [key, ...alternates].map((code) => [code, id] as const)));

function isTyping(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.type !== 'range');
}

export interface PressHandlers {
  /** Returns whether the control did something. */
  press(id: string): boolean;
  release(id: string): void;
}

/** Turns key presses into actions, using the player's own key choices. */
export class Keyboard {
  _actionByCode: Map<string, string>;
  _down: Map<string, string>;
  capture: ((code: string) => void) | null;
  /** The keys are for a fight now. Let go of everything before a change. */
  fights = false;
  release: PressHandlers['release'];
  press: PressHandlers['press'];

  /**
   * @param {object} bindings action id to `KeyboardEvent.code`
   * @param {object} handlers
   * @param {(id: string) => boolean} handlers.press returns whether the key was used
   * @param {(id: string) => void} handlers.release for held actions
   */
  constructor(bindings: Bindings, { press, release }: PressHandlers) {
    this.press = press;
    this.release = release;
    /** Set to a function to receive the next key press instead of acting on it. */
    this.capture = null;
    /** Physical keys that are down, with the held action each one started. */
    this._down = new Map();
    this.setBindings(bindings);

    window.addEventListener('keydown', (event) => this._onKeyDown(event));
    window.addEventListener('keyup', (event) => this._onKeyUp(event));
  }

  setBindings(bindings: Bindings) {
    this.releaseAll();
    this._actionByCode = new Map();
    for (const { id, alternates = [] } of ACTIONS) {
      for (const code of alternates) this._actionByCode.set(code, id);
    }
    for (const { id } of ACTIONS) this._actionByCode.set(bindings[id], id);
    this._actionByCode.set('Escape', 'pause');
  }

  isHeld(id: string) {
    for (const held of this._down.values()) if (held === id) return true;
    return false;
  }

  /** Lets go of everything, for when the page stops hearing about key releases. */
  releaseAll() {
    const held = new Set(this._down.values());
    this._down.clear();
    for (const id of held) this.release(id);
  }

  _onKeyDown(event: KeyboardEvent) {
    if (this.capture) {
      event.preventDefault();
      const { capture } = this;
      this.capture = null;
      capture(event.code);
      return;
    }
    // Leave browser shortcuts such as Ctrl+R alone
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target)) {
      if (event.code === 'Escape') event.target.blur();
      return;
    }
    // A key held since before a menu opened must not press the menu's buttons
    if (event.repeat && (event.code === 'Space' || event.code === 'Enter')) event.preventDefault();

    const id = (this.fights ? FIGHT_KEYS : this._actionByCode).get(event.code);
    if (!id) return;
    const action = ACTION_BY_ID.get(id);
    if (!action) return;
    if (action.held && this.isHeld(id)) {
      this._down.set(event.code, id);
      event.preventDefault();
      return;
    }
    // A held control counts again from its repeats, so driving goes on after a pause without
    // having to press the key again
    if (event.repeat && !action.repeat && !action.held) return;
    if (this.press(id)) {
      event.preventDefault();
      if (action.held) this._down.set(event.code, id);
    }
  }

  _onKeyUp(event: KeyboardEvent) {
    const id = this._down.get(event.code);
    if (!id) return;
    this._down.delete(event.code);
    if (!this.isHeld(id)) this.release(id);
  }
}

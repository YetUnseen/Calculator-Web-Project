import { ACTIONS, DEFAULT_BINDINGS, keyName, type Action, type Bindings } from '../input/actions';
import type { Keyboard } from '../input/Keyboard';
import { all, byId, create } from './dom';

// Keys that must keep their meaning: Escape opens the menu, and the system uses the others
const RESERVED = /^(Escape|Meta|OS|Control|Alt|F\d|PrintScreen|ContextMenu)/;

/** The Controls page of the pause menu: shows every key and lets the player change them. */
export class KeySettings {
  _note: HTMLElement;
  _list: HTMLElement;
  onChange: (bindings: Bindings) => void;
  keyboard: Keyboard;
  bindings: Bindings;

  /**
   * @param {object} bindings
   * @param {Keyboard} keyboard
   * @param {(bindings: object) => void} onChange
   */
  constructor(bindings: Bindings, keyboard: Keyboard, onChange: (bindings: Bindings) => void) {
    this.bindings = bindings;
    this.keyboard = keyboard;
    this.onChange = onChange;
    this._list = byId('key-list');
    this._note = byId('key-note');
    byId('btn-reset-keys').addEventListener('click', () => {
      this._change({ ...DEFAULT_BINDINGS });
      this._say('All keys are back to their defaults.');
    });
    this._render();
  }

  _say(text: string) {
    this._note.textContent = text;
  }

  _change(bindings: Bindings) {
    this.bindings = bindings;
    this.onChange(bindings);
    this._render();
  }

  /** Stops waiting for a key, for example because the menu closed. */
  cancel() {
    if (!this.keyboard.capture) return;
    this.keyboard.capture = null;
    this._render();
    this._say('');
  }

  _waitForKey(action: Action, button: HTMLButtonElement) {
    this.cancel();
    button.textContent = 'Press a key…';
    button.classList.add('waiting');
    this._say(`Press the new key for ${action.label}, or Esc to keep it as it is.`);
    this.keyboard.capture = (code: string) => {
      const focusAgain = () => this._list.querySelector<HTMLElement>(`[data-action="${action.id}"]`)?.focus();
      if (code === 'Escape' || RESERVED.test(code) || !/^[A-Za-z0-9]{1,24}$/.test(code)) {
        this._render();
        this._say(code === 'Escape' ? '' : 'That key is reserved. Choose another one.');
        focusAgain();
        return;
      }
      const bindings = { ...this.bindings, [action.id]: code };
      // Two actions cannot share a key, so the one that had it gets this action's old key
      const other = ACTIONS.find(({ id }) => id !== action.id && this.bindings[id] === code);
      if (other) bindings[other.id] = this.bindings[action.id];
      this._change(bindings);
      this._say(other
        ? `${action.label} is now ${keyName(code)}. ${other.label} moved to ${keyName(bindings[other.id])}.`
        : `${action.label} is now ${keyName(code)}.`);
      focusAgain();
    };
  }

  _render() {
    const groups = [...new Set(ACTIONS.map(({ group }) => group))];
    this._list.replaceChildren(...groups.map((group) => create('div', { className: 'controls-cat' }, [
      create('div', { className: 'controls-cat-title', text: group }),
      create('div', { className: 'hw-controls-ref' }, ACTIONS.filter((action) => action.group === group).map((action) => {
        const key = keyName(this.bindings[action.id]);
        const button = create('button', {
          type: 'button', className: 'key-btn', text: key, 'data-action': action.id,
          'aria-label': `${action.label}: ${key}. Change key`
        });
        button.addEventListener('click', () => this._waitForKey(action, button));
        const shown = (action.alternates || []).filter((code) => code.startsWith('Arrow') || code === 'Space');
        return create('div', {}, [
          create('span', { text: action.label }),
          create('span', { className: 'key-group' }, [...shown.map((code) => create('kbd', { text: keyName(code) })), button])
        ]);
      }))
    ])));
    // Key hints elsewhere on the page
    for (const hint of all('[data-key-for]')) hint.textContent = keyName(this.bindings[hint.dataset.keyFor as string]);
  }
}

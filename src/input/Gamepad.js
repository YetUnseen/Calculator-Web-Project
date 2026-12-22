const DEAD_ZONE = 0.12;
const TRIGGER_DEAD_ZONE = 0.04;

/** Buttons of a standard gamepad while driving. */
export const PAD_ACTIONS = {
  0: 'clutch', 1: 'horn', 2: 'headlights', 3: 'camera', 4: 'shiftDown', 5: 'shiftUp',
  8: 'garage', 9: 'pause', 10: 'horn', 12: 'cruise', 13: 'hazards', 14: 'signalLeft', 15: 'signalRight'
};
const BRAKE = 6;
const THROTTLE = 7;

/** Buttons that mean something else while a menu is open. */
const MENU_ACTIONS = { 0: 'accept', 1: 'back', 8: 'garage', 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

/** Stick position without the slack around its middle, gentle near the centre. */
export function shapeStick(value) {
  const size = Math.min(1, Math.max(0, (Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE)));
  return Math.sign(value) * Math.pow(size, 1.25);
}

/** Reads a gamepad for as long as one is connected. */
export class Gamepad {
  /**
   * @param {object} handlers
   * @param {() => boolean} handlers.inMenu
   * @param {(steer: number, throttle: number, brake: number) => void} handlers.drive
   * @param {(id: string) => void} handlers.press
   * @param {(id: string) => void} handlers.release
   * @param {(id: string) => void} handlers.menu
   */
  constructor(handlers) {
    this.handlers = handlers;
    this._down = new Map(); // button to the action it started, or null
    this._request = 0;
    this._read = this._read.bind(this);
    window.addEventListener('gamepadconnected', () => {
      if (!this._request) this._request = requestAnimationFrame(this._read);
    });
  }

  /** Buttons still down after this do nothing until they are pressed again. */
  releaseAll() {
    for (const [button, id] of this._down) {
      this._down.set(button, null);
      if (id) this.handlers.release(id);
    }
  }

  rumble(strength, milliseconds) {
    const pad = this._request ? this._pad() : null;
    const actuator = pad && pad.vibrationActuator;
    if (!actuator || !actuator.playEffect) return;
    actuator.playEffect('dual-rumble', {
      duration: milliseconds, strongMagnitude: strength, weakMagnitude: strength * 0.6
    }).catch(() => {}); // not every gamepad can
  }

  _pad() {
    if (!navigator.getGamepads) return null;
    try {
      return [...navigator.getGamepads()].find((pad) => pad && pad.connected && pad.mapping === 'standard') || null;
    } catch {
      return null; // a page that shows the game in a frame may forbid gamepads
    }
  }

  _read() {
    const pad = this._pad();
    if (!pad) {
      this._request = 0;
      this.releaseAll();
      this.handlers.drive(0, 0, 0);
      return;
    }
    this._request = requestAnimationFrame(this._read);
    const { handlers } = this;
    const trigger = (button) => {
      const { value } = pad.buttons[button];
      return value > TRIGGER_DEAD_ZONE ? value : 0;
    };
    if (!handlers.inMenu()) handlers.drive(shapeStick(pad.axes[0]), trigger(THROTTLE), trigger(BRAKE));

    pad.buttons.forEach(({ pressed }, button) => {
      if (pressed === this._down.has(button)) return;
      if (!pressed) {
        const id = this._down.get(button);
        this._down.delete(button);
        if (id) handlers.release(id);
      } else if (handlers.inMenu()) {
        this._down.set(button, null);
        if (MENU_ACTIONS[button]) handlers.menu(MENU_ACTIONS[button]);
      } else {
        const id = PAD_ACTIONS[button] || null;
        this._down.set(button, id);
        if (id) handlers.press(id);
      }
    });
  }
}

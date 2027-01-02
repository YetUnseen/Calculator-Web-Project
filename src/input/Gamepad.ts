const DEAD_ZONE = 0.12;
const TRIGGER_DEAD_ZONE = 0.04;

/** Buttons of a standard gamepad while driving. */
export const PAD_ACTIONS: Record<number, string> = {
  0: 'clutch', 1: 'handbrake', 2: 'headlights', 3: 'camera', 4: 'shiftDown', 5: 'shiftUp',
  8: 'garage', 9: 'pause', 10: 'horn', 11: 'driveMode', 12: 'cruise', 13: 'hazards', 14: 'signalLeft', 15: 'signalRight'
};
const FIGHT_ACTIONS: Record<number, string> = {
  0: 'fightPunch', 1: 'fightDodge', 2: 'fightPunch', 3: 'fightDodge', 4: 'fightBlock', 5: 'fightBlock', 6: 'fightBlock', 7: 'fightBlock', 9: 'pause', 14: 'fightLeft', 15: 'fightRight'
};
const BRAKE = 6;
const THROTTLE = 7;

/** Buttons that mean something else while a menu is open. */
const MENU_ACTIONS: Record<number, string> = { 0: 'accept', 1: 'back', 8: 'garage', 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

/** Stick position without the slack around its middle, gentle near the centre. */
export function shapeStick(value: number) {
  const size = Math.min(1, Math.max(0, (Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE)));
  return Math.sign(value) * Math.pow(size, 1.25);
}

interface GamepadHandlers {
  inMenu(): boolean;
  inFight(): boolean;
  drive(steer: number, throttle: number, brake: number): void;
  /** Where the right stick points, in radians: 0 is up, and it grows to the right. Null while nobody touches it. */
  look(direction: number | null): void;
  press(id: string): unknown;
  release(id: string): void;
  menu(id: string): void;
}

/** Reads a gamepad for as long as one is connected. */
export class Gamepad {
  _request: number;
  _down: Map<number, string | null>;
  handlers: GamepadHandlers;

  constructor(handlers: GamepadHandlers) {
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

  rumble(strength: number, milliseconds: number) {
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
      this.handlers.look(null);
      return;
    }
    this._request = requestAnimationFrame(this._read);
    const { handlers } = this;
    const trigger = (button: number) => {
      const { value } = pad.buttons[button];
      return value > TRIGGER_DEAD_ZONE ? value : 0;
    };
    if (!handlers.inMenu()) {
      handlers.drive(shapeStick(pad.axes[0]), trigger(THROTTLE), trigger(BRAKE));
      const [, , x = 0, y = 0] = pad.axes;
      handlers.look(Math.hypot(x, y) > 0.55 ? Math.atan2(x, -y) : null);
    }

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
        const id = (handlers.inFight() ? FIGHT_ACTIONS : PAD_ACTIONS)[button] || null;
        this._down.set(button, id);
        if (id) handlers.press(id);
      }
    });
  }
}

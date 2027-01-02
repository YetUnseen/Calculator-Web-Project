export interface Action {
  id: string;
  group: string;
  label: string;
  key: string;
  alternates?: string[];
  held?: boolean;
  repeat?: boolean;
}
/** Action id to `KeyboardEvent.code`. */
export type Bindings = Record<string, string>;

/**
 * Everything a key can do. `held` actions last as long as the key is down; the rest happen once
 * per press, or repeatedly while held if they `repeat`. `alternates` always work as well, unless
 * the player assigns that key to something else.
 */
export const ACTIONS: readonly Action[] = [
  { id: 'throttle', group: 'Driving & Shifting', label: 'Accelerate', key: 'KeyW', alternates: ['ArrowUp'], held: true },
  { id: 'brake', group: 'Driving & Shifting', label: 'Brake / Reverse', key: 'KeyS', alternates: ['ArrowDown'], held: true },
  { id: 'left', group: 'Driving & Shifting', label: 'Steer Left', key: 'KeyA', alternates: ['ArrowLeft'], held: true },
  { id: 'right', group: 'Driving & Shifting', label: 'Steer Right', key: 'KeyD', alternates: ['ArrowRight'], held: true },
  { id: 'ignition', group: 'Driving & Shifting', label: 'Start / Stop the Engine', key: 'Enter' },
  { id: 'handbrake', group: 'Driving & Shifting', label: 'Handbrake', key: 'Space', held: true },
  { id: 'shiftUp', group: 'Driving & Shifting', label: 'Shift Up', key: 'KeyE' },
  { id: 'shiftDown', group: 'Driving & Shifting', label: 'Shift Down', key: 'KeyQ' },
  { id: 'clutch', group: 'Driving & Shifting', label: 'Clutch (Manual)', key: 'ShiftLeft', held: true },
  { id: 'transmission', group: 'Driving & Shifting', label: 'Automatic, Paddles or Manual', key: 'KeyM' },
  { id: 'driveMode', group: 'Driving & Shifting', label: 'Drive Mode (Sport, Track ...)', key: 'Digit1' },
  { id: 'cruise', group: 'Driving & Shifting', label: 'Cruise Control', key: 'KeyU' },
  { id: 'limiter', group: 'Driving & Shifting', label: 'Speed Limiter', key: 'KeyY' },
  { id: 'getOut', group: 'Driving & Shifting', label: 'Get Out / Call a Driver Out (Standing)', key: 'KeyJ' },
  { id: 'assistDown', group: 'Driving & Shifting', label: 'Cruise / Limit −5', key: 'Minus', alternates: ['BracketLeft', 'NumpadSubtract'], repeat: true },
  { id: 'assistUp', group: 'Driving & Shifting', label: 'Cruise / Limit +5', key: 'Digit5', alternates: ['Equal', 'BracketRight', 'Numpad5', 'NumpadAdd'], repeat: true },

  { id: 'signalLeft', group: 'Lights, Signals & Horn', label: 'Left Signal', key: 'KeyZ' },
  { id: 'hazards', group: 'Lights, Signals & Horn', label: 'Hazard Lights', key: 'KeyX' },
  { id: 'signalRight', group: 'Lights, Signals & Horn', label: 'Right Signal', key: 'KeyC' },
  { id: 'headlights', group: 'Lights, Signals & Horn', label: 'Flash (Day) / Low–High Beam (Night)', key: 'KeyL', held: true },
  { id: 'wipers', group: 'Lights, Signals & Horn', label: 'Wipers', key: 'KeyF' },
  { id: 'horn', group: 'Lights, Signals & Horn', label: 'Horn', key: 'KeyH', held: true },

  { id: 'camera', group: 'Cameras & Menus', label: 'Change Camera', key: 'KeyV' },
  { id: 'gauges', group: 'Cameras & Menus', label: 'Gauge Style', key: 'KeyB' },
  { id: 'seatReset', group: 'Cameras & Menus', label: 'Reset Interior Seat', key: 'Digit0', alternates: ['Numpad0'] },
  { id: 'mirror', group: 'Cameras & Menus', label: 'Rearview Mirror', key: 'KeyN' },
  { id: 'weather', group: 'Cameras & Menus', label: 'Change Weather', key: 'KeyT' },
  { id: 'mute', group: 'Cameras & Menus', label: 'Mute Sound', key: 'KeyK' },
  { id: 'setup', group: 'Cameras & Menus', label: 'Drive Setup', key: 'Tab' },
  { id: 'garage', group: 'Cameras & Menus', label: 'Garage', key: 'KeyG' },
  { id: 'rooms', group: 'Cameras & Menus', label: 'Online Rooms', key: 'KeyI' },
  { id: 'restart', group: 'Cameras & Menus', label: 'Restart Drive', key: 'KeyR' },
  { id: 'photo', group: 'Cameras & Menus', label: 'Photo Mode', key: 'KeyO' },
  { id: 'pause', group: 'Cameras & Menus', label: 'Pause (Esc always works)', key: 'KeyP' }
];

/** What the keys do in a fight, whatever they are for on the road. */
export const FIGHT_ACTIONS: readonly (Action & { alternates: string[] })[] = [
  { id: 'fightLeft', group: 'Fight', label: 'Move Left', key: 'KeyA', alternates: ['ArrowLeft'], held: true },
  { id: 'fightRight', group: 'Fight', label: 'Move Right', key: 'KeyD', alternates: ['ArrowRight'], held: true },
  { id: 'fightPunch', group: 'Fight', label: 'Punch', key: 'KeyJ', alternates: ['Space', 'Enter'] },
  { id: 'fightBlock', group: 'Fight', label: 'Block', key: 'KeyK', alternates: ['KeyS', 'ArrowDown'], held: true },
  { id: 'fightDodge', group: 'Fight', label: 'Dodge', key: 'KeyL', alternates: ['KeyW', 'ArrowUp'] },
  { id: 'pause', group: 'Fight', label: 'Pause', key: 'Escape', alternates: ['KeyP'] }
];

export const DEFAULT_BINDINGS: Readonly<Bindings> = Object.freeze(Object.fromEntries(ACTIONS.map(({ id, key }) => [id, key])));

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Semicolon: ';', Quote: "'", Slash: '/',
  Backslash: '\\', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl',
  AltLeft: 'L-Alt', AltRight: 'R-Alt', Escape: 'Esc', CapsLock: 'Caps'
};

/** What is printed on a key, for a `KeyboardEvent.code`. */
export function keyName(code: string) {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  return code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}

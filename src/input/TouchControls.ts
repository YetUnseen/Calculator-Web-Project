import type { PressHandlers } from './Keyboard';

const STEER_FULL_AT = 0.32;
const STEER_DEAD_ZONE = 0.06;

/**
 * On-screen pedals, steering pad and buttons. Each finger is followed on its own, so steering,
 * accelerating and signalling work at the same time.
 */
export class TouchControls {
  _knob: HTMLElement;
  _pad: HTMLElement;
  _fingers: Map<number, { id: string; control: HTMLElement }>;
  release: PressHandlers['release'];
  steer: (amount: number) => void;
  root: HTMLElement;

  /**
   * @param {HTMLElement} root contains elements with `data-touch="<action id>"` and one `data-touch="steer"`
   * @param {object} handlers `press` and `release`, as for the keyboard
   */
  constructor(root: HTMLElement, { press, release, steer }: PressHandlers & { steer(amount: number): void }) {
    this.root = root;
    this.steer = steer;
    this.release = release;
    this._fingers = new Map();
    this._pad = root.querySelector('[data-touch="steer"]') as HTMLElement;
    this._knob = this._pad.querySelector('.touch-steer-knob') as HTMLElement;

    root.addEventListener('contextmenu', (event: { preventDefault: () => any; }) => event.preventDefault());
    root.addEventListener('pointerdown', (event) => {
      const control = (event.target as Element).closest<HTMLElement>('[data-touch]');
      if (!control || this._fingers.has(event.pointerId)) return;
      event.preventDefault();
      if (control.setPointerCapture) {
        try {
          control.setPointerCapture(event.pointerId);
        } catch {
          // The finger is already gone; its pointerup still arrives below
        }
      }
      const id = control.dataset.touch as string;
      this._fingers.set(event.pointerId, { id, control });
      control.classList.add('pressed');
      if (id === 'steer') this._steerTo(event);
      else press(id);
    });
    root.addEventListener('pointermove', (event) => {
      const finger = this._fingers.get(event.pointerId);
      if (finger && finger.id === 'steer') this._steerTo(event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      root.addEventListener(type, (event) => this._lift(event.pointerId));
    }
  }

  _steerTo(event: { clientX: number; }) {
    const { left, width } = this._pad.getBoundingClientRect();
    const offset = (event.clientX - left) / width - 0.5;
    const amount = Math.abs(offset) < STEER_DEAD_ZONE ? 0 : Math.max(-1, Math.min(1, offset / STEER_FULL_AT));
    this._knob.style.transform = `translateX(${(amount * width * 0.3).toFixed(0)}px)`;
    this.steer(amount);
  }

  _lift(pointerId: number) {
    const finger = this._fingers.get(pointerId);
    if (!finger) return;
    this._fingers.delete(pointerId);
    for (const other of this._fingers.values()) if (other.id === finger.id) return;
    finger.control.classList.remove('pressed');
    if (finger.id === 'steer') {
      this._knob.style.transform = '';
      this.steer(0);
    } else {
      this.release(finger.id);
    }
  }

  releaseAll() {
    for (const pointerId of [...this._fingers.keys()]) this._lift(pointerId);
  }
}

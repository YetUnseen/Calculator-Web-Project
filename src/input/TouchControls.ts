import type { PressHandlers } from './Keyboard';

const STEER_FULL_AT = 0.32;
const STEER_DEAD_ZONE = 0.04;
/** Above 1, small movements of the thumb steer gently and the full lock is still there at the end. */
const STEER_CURVE = 1.5;
const PEDALS = ['throttle', 'brake'];
const TAP_BUZZ_MS = 8;

/**
 * On-screen pedals, steering pad and buttons. Each finger is followed on its own, so steering,
 * accelerating and signalling work at the same time. A thumb can slide from one pedal to the other.
 */
export class TouchControls {
  _knob: HTMLElement;
  _pad: HTMLElement;
  _fingers: Map<number, { id: string; control: HTMLElement }>;
  press: PressHandlers['press'];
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
    this.press = press;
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
      else {
        press(id);
        if (!PEDALS.includes(id)) navigator.vibrate?.(TAP_BUZZ_MS);
      }
    });
    root.addEventListener('pointermove', (event) => {
      const finger = this._fingers.get(event.pointerId);
      if (!finger) return;
      if (finger.id === 'steer') this._steerTo(event);
      else if (PEDALS.includes(finger.id)) this._slideTo(event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      root.addEventListener(type, (event) => this._lift(event.pointerId));
    }
  }

  /** The thumb moved while on a pedal: once it is over the other one, that one is pressed instead. */
  _slideTo({ pointerId, clientX, clientY }: PointerEvent) {
    const { id } = this._fingers.get(pointerId)!;
    for (const other of PEDALS) {
      if (other === id) continue;
      const control = this.root.querySelector<HTMLElement>(`[data-touch="${other}"]`)!;
      const { left, right, top } = control.getBoundingClientRect();
      if (clientX < left || clientX > right || clientY < top - 40) continue;
      this._lift(pointerId);
      this._fingers.set(pointerId, { id: other, control });
      control.classList.add('pressed');
      this.press(other);
      return;
    }
  }

  _steerTo(event: { clientX: number; }) {
    const { left, width } = this._pad.getBoundingClientRect();
    const offset = (event.clientX - left) / width - 0.5;
    const travel = Math.min(1, Math.max(0, Math.abs(offset) - STEER_DEAD_ZONE) / (STEER_FULL_AT - STEER_DEAD_ZONE));
    const shown = Math.max(-STEER_FULL_AT, Math.min(STEER_FULL_AT, offset));
    this._knob.style.transform = `translateX(${(shown * width * 0.94).toFixed(0)}px)`;
    this.steer(Math.sign(offset) * travel ** STEER_CURVE);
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

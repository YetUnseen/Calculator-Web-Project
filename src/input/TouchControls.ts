import { clamp } from '../core/math';
import { TOUCH_GROUPS, type TouchExtra, type TouchGroup, type TouchLayout, type TouchSettings } from '../save/touch';
import type { PressHandlers } from './Keyboard';
import { Tilt } from './Tilt';

const STEER_FULL_AT = 0.32;
const STEER_DEAD_ZONE = 0.04;
/** Above 1, small movements of the thumb steer gently and the full lock is still there at the end. */
const STEER_CURVE = 1.5;
/** How far the steering wheel on the screen turns to full lock, in radians. */
const WHEEL_LOCK = 1.9;
/** Controls a thumb can slide between without being lifted. */
const SLIDES: Record<string, string> = { throttle: 'brake', brake: 'throttle', left: 'right', right: 'left' };
const TAP_BUZZ_MS = 8;
/** Controls stay this far from the edge of the screen, in pixels. */
const MARGIN = 4;

interface Finger { id: string; control: HTMLElement }
interface Drag { pointerId: number; group: TouchGroup; x: number; y: number; from: [number, number] }

interface TouchHandlers extends PressHandlers {
  steer(amount: number): void;
  /** The phone cannot tell how it is held. */
  noTilt(): void;
  /** The player moved a part of the controls. */
  moved(shape: 'portrait' | 'landscape', layout: TouchLayout): void;
}

/**
 * On-screen pedals, steering and buttons. Each finger is followed on its own, so steering, accelerating and
 * signalling work at the same time. Steering is a slider, two arrows, a wheel, or the tilt of the phone.
 */
export class TouchControls {
  private readonly fingers = new Map<number, Finger>();
  private readonly pad: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly wheel: HTMLElement;
  private readonly groups = new Map<TouchGroup, HTMLElement>();
  private readonly tilt: Tilt;
  private settings: TouchSettings | null = null;
  private wheelTurn = 0;
  private wheelFrom = 0;
  private drag: Drag | null = null;
  private editing = false;

  /** @param root contains elements with `data-touch="<action id>"`, in parts with `data-group` */
  constructor(private readonly root: HTMLElement, private readonly handlers: TouchHandlers) {
    this.pad = this.find('steer');
    this.wheel = this.find('wheel');
    this.knob = this.pad.querySelector('.touch-steer-knob') as HTMLElement;
    for (const group of TOUCH_GROUPS) this.groups.set(group, root.querySelector(`[data-group="${group}"]`) as HTMLElement);
    this.tilt = new Tilt((amount) => handlers.steer(amount), () => handlers.noTilt());

    root.addEventListener('contextmenu', (event) => event.preventDefault());
    root.addEventListener('pointerdown', (event) => {
      if (this.editing) this.grab(event);
      else this.touch(event);
    });
    root.addEventListener('pointermove', (event) => {
      if (this.drag?.pointerId === event.pointerId) this.pull(event);
      const finger = this.fingers.get(event.pointerId);
      if (finger) this.move(finger, event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      root.addEventListener(type, ({ pointerId }) => {
        this.drop(pointerId);
        this.lift(pointerId);
      });
    }
    window.addEventListener('resize', () => this.place());
  }

  private find(id: string) {
    return this.root.querySelector(`[data-touch="${id}"]`) as HTMLElement;
  }

  private hold(control: HTMLElement, pointerId: number) {
    try {
      control.setPointerCapture(pointerId);
    } catch {
      // The finger is already gone; its pointerup still arrives
    }
  }

  // --- Driving ------------------------------------------------------------------------------

  private touch(event: PointerEvent) {
    const control = (event.target as Element).closest<HTMLElement>('[data-touch]');
    if (!control || this.fingers.has(event.pointerId)) return;
    event.preventDefault();
    this.hold(control, event.pointerId);
    const id = control.dataset.touch as string;
    this.fingers.set(event.pointerId, { id, control });
    control.classList.add('pressed');
    if (id === 'steer') this.slide(event);
    else if (id === 'wheel') this.wheelFrom = this.around(event) - this.wheelTurn;
    else {
      this.handlers.press(id);
      if (!SLIDES[id] && this.settings?.vibration) navigator.vibrate?.(TAP_BUZZ_MS);
    }
  }

  private move(finger: Finger, event: PointerEvent) {
    if (finger.id === 'steer') this.slide(event);
    else if (finger.id === 'wheel') this.turnWheel(event);
    else if (SLIDES[finger.id]) this.slideTo(SLIDES[finger.id], event);
  }

  /** The thumb moved while on a pedal or an arrow: once it is over the other one, that one is pressed instead. */
  private slideTo(other: string, { pointerId, clientX, clientY }: PointerEvent) {
    const control = this.find(other);
    const { left, right, top, bottom } = control.getBoundingClientRect();
    if (left === right || clientX < left || clientX > right || clientY < top - 40 || clientY > bottom + 40) return;
    this.lift(pointerId);
    this.fingers.set(pointerId, { id: other, control });
    control.classList.add('pressed');
    this.handlers.press(other);
  }

  private slide({ clientX }: { clientX: number }) {
    const { left, width } = this.pad.getBoundingClientRect();
    const offset = (clientX - left) / width - 0.5;
    const full = clamp(STEER_FULL_AT / (this.settings?.sensitivity ?? 1), 0.12, 0.46);
    const travel = clamp((Math.abs(offset) - STEER_DEAD_ZONE) / (full - STEER_DEAD_ZONE), 0, 1);
    this.knob.style.transform = `translateX(${(clamp(offset, -STEER_FULL_AT, STEER_FULL_AT) * this.pad.offsetWidth * 0.94).toFixed(0)}px)`;
    this.handlers.steer(Math.sign(offset) * travel ** STEER_CURVE);
  }

  /** The direction of a finger from the middle of the wheel. */
  private around({ clientX, clientY }: PointerEvent) {
    const { left, top, width, height } = this.wheel.getBoundingClientRect();
    return Math.atan2(clientY - top - height / 2, clientX - left - width / 2);
  }

  private turnWheel(event: PointerEvent) {
    const step = this.around(event) - this.wheelFrom - this.wheelTurn;
    const lock = WHEEL_LOCK / (this.settings?.sensitivity ?? 1);
    const turned = this.wheelTurn + Math.atan2(Math.sin(step), Math.cos(step));
    this.wheelTurn = clamp(turned, -lock, lock);
    // Turned past the lock, the finger slips, so that turning back works at once
    this.wheelFrom += turned - this.wheelTurn;
    this.wheel.style.setProperty('--turn', `${this.wheelTurn.toFixed(3)}rad`);
    const share = this.wheelTurn / lock;
    this.handlers.steer(Math.sign(share) * Math.abs(share) ** 1.25);
  }

  private lift(pointerId: number) {
    const finger = this.fingers.get(pointerId);
    if (!finger) return;
    this.fingers.delete(pointerId);
    for (const other of this.fingers.values()) if (other.id === finger.id) return;
    finger.control.classList.remove('pressed');
    if (finger.id === 'steer' || finger.id === 'wheel') {
      this.knob.style.transform = '';
      this.wheelTurn = 0;
      this.wheel.style.setProperty('--turn', '0rad');
      this.handlers.steer(0);
    } else {
      this.handlers.release(finger.id);
    }
  }

  releaseAll() {
    for (const pointerId of [...this.fingers.keys()]) this.lift(pointerId);
  }

  // --- How they look --------------------------------------------------------------------------

  /** Shows the controls the way the player set them up. */
  apply(settings: TouchSettings) {
    this.settings = settings;
    const { root } = this;
    root.dataset.steering = settings.steering;
    root.classList.toggle('swapped', settings.swapped);
    root.classList.toggle('auto-gas', settings.autoGas);
    root.style.setProperty('--size', String(settings.size));
    root.style.setProperty('--opacity', String(settings.opacity));
    for (const control of root.querySelectorAll<HTMLElement>('[data-extra]')) control.hidden = settings.hidden.includes(control.dataset.extra as TouchExtra);
    this.tilt.sensitivity = settings.sensitivity;
    if (settings.steering !== 'TILT') this.tilt.stop();
    this.place();
  }

  /** Call it from a tap while the phone itself steers, because some phones ask the player first. */
  wake() {
    if (this.settings?.steering === 'TILT') this.tilt.start();
  }

  private get shape() {
    return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
  }

  /** Puts every part where the player moved it, and back onto the screen if it would be outside. */
  place() {
    if (!this.settings) return;
    const layout = this.settings[this.shape];
    for (const [group, element] of this.groups) this.shift(element, layout[group] ?? [0, 0]);
  }

  private shift(element: HTMLElement, [x, y]: [number, number]): [number, number] {
    const { innerWidth, innerHeight } = window;
    element.style.transform = '';
    if (!x && !y) return [0, 0];
    const { left, right, top, bottom, width } = element.getBoundingClientRect();
    if (!width) return [x, y];
    const dx = clamp(x * innerWidth, MARGIN - left, innerWidth - MARGIN - right), dy = clamp(y * innerHeight, MARGIN - top, innerHeight - MARGIN - bottom);
    const size = this.settings?.size ?? 1;
    element.style.transform = `translate(${(dx / size).toFixed(1)}px, ${(dy / size).toFixed(1)}px)`;
    return [dx / innerWidth, dy / innerHeight];
  }

  // --- Moving them ------------------------------------------------------------------------------

  /** While this is on, a finger moves the controls instead of using them. */
  edit(on: boolean) {
    this.releaseAll();
    this.drag = null;
    this.editing = on;
    this.place();
  }

  private grab(event: PointerEvent) {
    const element = (event.target as Element).closest<HTMLElement>('[data-group]');
    if (!element || this.drag || !this.settings) return;
    event.preventDefault();
    this.hold(element, event.pointerId);
    element.classList.add('moving');
    const group = element.dataset.group as TouchGroup;
    this.drag = { pointerId: event.pointerId, group, x: event.clientX, y: event.clientY, from: this.settings[this.shape][group] ?? [0, 0] };
  }

  private pull({ clientX, clientY }: PointerEvent) {
    const { drag, settings } = this;
    if (!drag || !settings) return;
    const x = drag.from[0] + (clientX - drag.x) / window.innerWidth, y = drag.from[1] + (clientY - drag.y) / window.innerHeight;
    const moved = this.shift(this.groups.get(drag.group)!, [x, y]);
    this.handlers.moved(this.shape, { ...settings[this.shape], [drag.group]: moved });
  }

  private drop(pointerId: number) {
    if (this.drag?.pointerId !== pointerId) return;
    this.groups.get(this.drag.group)!.classList.remove('moving');
    this.drag = null;
  }
}

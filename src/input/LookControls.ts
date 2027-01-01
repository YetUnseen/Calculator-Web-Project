/** What the camera lets the player do with it. */
export interface Turnable {
  /** Turns by some pixels, as if the scene was held with the hand. */
  turn(dx: number, dy: number): void;
  /** Holding keeps it where it was turned to. */
  hold(on: boolean): void;
  /** Closer below 1, further away above. */
  zoom(factor: number): void;
  /** Back to where it belongs. */
  release(): void;
}

const DOUBLE_TAP_MS = 320;
/** A press that moved less than this is a tap. */
const TAP_PIXELS = 8;

/**
 * Turns the camera round the car: drag anywhere on the road, with the mouse or a finger. Two fingers or the wheel bring it
 * closer, a double click sends it back. Buttons lie above the road, so they keep working.
 */
export class LookControls {
  private readonly fingers = new Map<number, { x: number; y: number; moved: number }>();
  private lastTap = 0;

  constructor(private readonly surface: HTMLElement, private readonly camera: Turnable, allowed: () => boolean) {
    surface.addEventListener('contextmenu', (event) => event.preventDefault());
    surface.addEventListener('pointerdown', (event) => {
      if (!allowed() || this.fingers.size > 1) return;
      this.fingers.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: 0 });
      try {
        surface.setPointerCapture(event.pointerId);
      } catch {
        // The finger is already gone; its pointerup still arrives below
      }
      camera.hold(true);
      surface.classList.add('turning');
    });
    surface.addEventListener('pointermove', (event) => {
      const finger = this.fingers.get(event.pointerId);
      if (!finger) return;
      const apart = this.apart();
      const dx = event.clientX - finger.x, dy = event.clientY - finger.y;
      finger.moved += Math.hypot(dx, dy);
      finger.x = event.clientX;
      finger.y = event.clientY;
      if (this.fingers.size === 1) camera.turn(dx, dy);
      else if (apart > 20) camera.zoom(apart / Math.max(20, this.apart()));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      surface.addEventListener(type, ({ pointerId, timeStamp }) => this.lift(pointerId, type === 'pointerup' ? timeStamp : 0));
    }
    surface.addEventListener('wheel', (event) => {
      if (!allowed()) return;
      event.preventDefault();
      camera.zoom(Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.002));
    }, { passive: false });
  }

  /** How far apart two fingers are. */
  private apart() {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private lift(pointerId: number, when: number) {
    const finger = this.fingers.get(pointerId);
    if (!finger) return;
    this.fingers.delete(pointerId);
    if (this.fingers.size) return;
    this.camera.hold(false);
    this.surface.classList.remove('turning');
    if (!when || finger.moved > TAP_PIXELS) return;
    if (when - this.lastTap < DOUBLE_TAP_MS) this.camera.release();
    this.lastTap = when;
  }

  releaseAll() {
    for (const pointerId of [...this.fingers.keys()]) this.lift(pointerId, 0);
  }
}

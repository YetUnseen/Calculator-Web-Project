import { gatePath, gearAt, GATE_SIZE, placeOf } from './gate';

const SVG = 'http://www.w3.org/2000/svg';
const GEARS = [1, 2, 3, 4, 5, 6, -1];
const nameOf = (gear: number) => (gear < 0 ? 'R' : gear ? String(gear) : 'N');

function draw(tag: string, attributes: Record<string, string | number>, text = '') {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  element.textContent = text;
  return element;
}

/**
 * The gear stick of a manual on the screen: it shows the gear, and a finger or the mouse moves it. It can be dragged through the gate,
 * or a gear tapped.
 */
export class GearStick {
  private readonly knob = draw('g', { class: 'knob' });
  private readonly letter = draw('text', { y: 1 });
  private readonly picture: Element;
  private pointer: number | null = null;
  private shown: number | null = null;
  /** What the finger asked for last, so that it asks for everything once only. */
  private asked: number | null = null;

  /** @param put moves the car's own stick, and says whether it went there */
  constructor(host: HTMLElement, private readonly put: (gear: number) => boolean) {
    const { width, height } = GATE_SIZE;
    const svg = this.picture = draw('svg', { viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
    svg.append(draw('path', { class: 'gate', d: gatePath() }));
    for (const gear of GEARS) {
      const [x, y] = placeOf(gear);
      svg.append(draw('circle', { class: 'slot', cx: x, cy: y, r: 13 }), draw('text', { x, y: y + 1 }, nameOf(gear)));
    }
    this.knob.append(draw('circle', { r: 18 }), this.letter);
    svg.append(this.knob);
    host.append(svg);
    host.addEventListener('pointerdown', (event) => {
      if (this.pointer !== null || event.button > 0) return;
      event.preventDefault();
      this.pointer = event.pointerId;
      this.asked = null;
      try {
        host.setPointerCapture(event.pointerId);
      } catch {
        // The finger is already gone
      }
      this.follow(event);
    });
    host.addEventListener('pointermove', (event) => { if (event.pointerId === this.pointer) this.follow(event); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) host.addEventListener(type, ({ pointerId }) => { if (pointerId === this.pointer) this.pointer = null; });
  }

  private follow({ clientX, clientY }: PointerEvent) {
    const { left, top, width, height } = this.picture.getBoundingClientRect();
    if (!width) return;
    const gear = gearAt(((clientX - left) / width) * GATE_SIZE.width, ((clientY - top) / height) * GATE_SIZE.height);
    if (gear === this.asked) return;
    this.asked = gear;
    if (this.put(gear)) this.show(gear);
  }

  /** Shows the gear the car is in. */
  show(gear: number) {
    if (gear === this.shown) return;
    this.shown = gear;
    const [x, y] = placeOf(gear);
    this.knob.setAttribute('style', `transform: translate(${x}px, ${y}px)`);
    this.letter.textContent = nameOf(gear);
  }
}

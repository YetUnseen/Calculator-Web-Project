import { all } from './dom';

const FOCUSABLE = 'button:not(:disabled), input, [tabindex="0"]';

/** A full-screen dialog. While open it holds keyboard focus, and gives it back on closing. */
export class Modal {
  _returnTo: Element | null;
  isOpen: boolean;
  element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
    this.isOpen = false;
    this._returnTo = null;
    element.inert = true;
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') this._keepFocusInside(event);
    });
  }

  _focusable() {
    return all(FOCUSABLE, this.element).filter((item) => item.tabIndex >= 0 && item.offsetParent !== null);
  }

  _keepFocusInside(event: KeyboardEvent) {
    const items = this._focusable();
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /** Moves focus to the nearest control that way ('up', 'down', 'left' or 'right'), for gamepads. */
  moveFocus(direction: string) {
    const current = document.activeElement as HTMLElement;
    const items = this._focusable();
    if (!items.includes(current)) {
      if (items[0]) items[0].focus();
      return;
    }
    if (current instanceof HTMLInputElement && current.type === 'range' && (direction === 'left' || direction === 'right')) {
      if (direction === 'left') current.stepDown(); else current.stepUp();
      current.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const from = current.getBoundingClientRect();
    const vertical = direction === 'up' || direction === 'down';
    const sign = direction === 'down' || direction === 'right' ? 1 : -1;
    let best: HTMLElement | null = null;
    let bestDistance = Infinity;
    for (const item of items) {
      const to = item.getBoundingClientRect();
      const dx = (to.left + to.right - from.left - from.right) / 2;
      const dy = (to.top + to.bottom - from.top - from.bottom) / 2;
      const ahead = (vertical ? dy : dx) * sign;
      if (ahead < 4) continue;
      const distance = ahead + Math.abs(vertical ? dx : dy) * 2;
      if (distance < bestDistance) {
        best = item;
        bestDistance = distance;
      }
    }
    if (!best) return;
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest' });
  }

  /** @param {HTMLElement} [focus] what to focus; by default the first button */
  open(focus?: HTMLElement) {
    if (this.isOpen) return;
    this.isOpen = true;
    this._returnTo = document.activeElement;
    this.element.inert = false;
    this.element.classList.add('open');
    const target = focus || this._focusable()[0];
    if (target) target.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.element.classList.remove('open');
    if (this.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.element.inert = true;
    if (this._returnTo instanceof HTMLElement && this._returnTo.isConnected && this._returnTo.closest('[inert]') === null) {
      this._returnTo.focus({ preventScroll: true });
    }
    this._returnTo = null;
  }
}

import { all } from './dom.js';

const FOCUSABLE = 'button:not(:disabled), input, [tabindex="0"]';

/** A full-screen dialog. While open it holds keyboard focus, and gives it back on closing. */
export class Modal {
  constructor(element) {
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

  _keepFocusInside(event) {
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

  /** @param {HTMLElement} [focus] what to focus; by default the first button */
  open(focus) {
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
    if (this.element.contains(document.activeElement)) document.activeElement.blur();
    this.element.inert = true;
    if (this._returnTo && this._returnTo.isConnected && this._returnTo.closest('[inert]') === null) {
      this._returnTo.focus({ preventScroll: true });
    }
    this._returnTo = null;
  }
}

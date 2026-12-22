export const byId = (id) => document.getElementById(id);
export const all = (selector, root = document) => [...root.querySelectorAll(selector)];

/** An element that is written to every frame. Writes that change nothing never reach the page. */
export class Live {
  constructor(id) {
    this.element = byId(id);
    this._text = null;
    this._classes = {};
    this._styles = {};
  }

  text(value) {
    if (value === this._text) return;
    this._text = value;
    this.element.textContent = value;
  }

  toggle(className, on) {
    if (this._classes[className] === on) return;
    this._classes[className] = on;
    this.element.classList.toggle(className, on);
  }

  style(property, value) {
    if (this._styles[property] === value) return;
    this._styles[property] = value;
    this.element.style[property] = value;
  }

  show(visible) {
    this.toggle('hidden', !visible);
  }
}

/** Creates an element. Text is always inserted as text, never as markup. */
export function create(tag, { className, text, ...attributes } = {}, children = []) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === undefined) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children);
  return element;
}

/** Makes a set of buttons switch between panes. Arrow keys move between tabs. */
export function setUpTabs(tabSelector, paneAttribute) {
  const tabs = all(tabSelector);
  const select = (chosen, focus) => {
    for (const tab of tabs) {
      const active = tab === chosen;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      byId(tab.getAttribute(paneAttribute)).classList.toggle('active', active);
    }
    if (focus) chosen.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (event) => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!move) return;
      event.preventDefault();
      select(tabs[(i + move + tabs.length) % tabs.length], true);
    });
  });
  select(tabs[0], false);
  return { selectFirst: () => select(tabs[0], false) };
}

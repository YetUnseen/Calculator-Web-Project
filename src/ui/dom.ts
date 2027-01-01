/** The element with this id. A missing one is a mistake in the page, so it fails loudly. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}`);
  return element as T;
}
export const all = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  [...root.querySelectorAll<T>(selector)];

/** An element that is written to every frame. Writes that change nothing never reach the page. */
export class Live {
  _styles: Record<string, string>;
  _classes: Record<string, boolean>;
  _text: string | null;
  element: HTMLElement;

  constructor(at: string | HTMLElement) {
    this.element = typeof at === 'string' ? byId(at) : at;
    this._text = null;
    this._classes = {};
    this._styles = {};
  }

  text(value: string) {
    if (value === this._text) return;
    this._text = value;
    this.element.textContent = value;
  }

  toggle(className: string, on: boolean) {
    if (this._classes[className] === on) return;
    this._classes[className] = on;
    this.element.classList.toggle(className, on);
  }

  style(property: string, value: string) {
    if (this._styles[property] === value) return;
    this._styles[property] = value;
    this.element.style.setProperty(property, value);
  }

  show(visible: boolean) {
    this.toggle('hidden', !visible);
  }
}

/** Creates an element. Text is always inserted as text, never as markup. */
type Attributes = { className?: string; text?: string } & Record<string, string | number | boolean | undefined>;

export function create<K extends keyof HTMLElementTagNameMap>(
  tag: K, { className, text, ...attributes }: Attributes = {}, children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === undefined) continue;
    element.setAttribute(name, value === true ? '' : String(value));
  }
  element.append(...children);
  return element;
}

/** Makes a set of buttons switch between panes. Arrow keys move between tabs. */
export function setUpTabs(tabSelector: string, paneAttribute: string, onSelect?: (pane: string) => void) {
  const tabs = all(tabSelector);
  const select = (chosen: HTMLElement, focus: boolean) => {
    for (const tab of tabs) {
      const active = tab === chosen;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      byId(tab.getAttribute(paneAttribute) as string).classList.toggle('active', active);
    }
    onSelect?.(chosen.getAttribute(paneAttribute) as string);
    if (focus) chosen.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (event) => {
      const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!move) return;
      event.preventDefault();
      select(tabs[(i + move + tabs.length) % tabs.length], true);
    });
  });
  select(tabs[0], false);
}

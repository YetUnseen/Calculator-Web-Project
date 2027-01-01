import { byId } from '../ui/dom';

/** What the calculator needs from the game. The game itself is a separate, larger script. */
export interface LoadableGame {
  /** Gets ready piece by piece, yielding how far it is, from 0 to 1. */
  build(): AsyncIterable<number>;
  open(): void;
}
export type CreateGame = (onLock: () => void) => LoadableGame;

const SCRIPT_URL = new URL('game.js', (document.currentScript as HTMLScriptElement).src).href;
const MAP_URL = new URL('d100.js', SCRIPT_URL).href;
const MOTORWAY_URL = new URL('nma.js', SCRIPT_URL).href;
const CARS_URL = new URL('cars.js', SCRIPT_URL).href;
const SCRIPT_SHARE = 0.15;
/** Milliseconds of work between two moments for the page: to move the bar, or to answer the calculator. */
const BUSY_WANTED = 60;
const BUSY_BEHIND = 8;
const DOWNLOAD_FAILED = 'The game could not be downloaded. Check your connection and try again.';
const START_FAILED = 'The game could not start on this device. Try again, or update your browser.';

const nextFrame = () => new Promise<void>((resolve) => {
  // Two frames, so what changed is on screen before the next piece of work blocks the page
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
});
const whenIdle = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 2000 });
  else setTimeout(resolve, 60);
});

/**
 * Loads the game behind the calculator. Everything is prepared a piece at a time while the
 * browser is idle; if the player gets in before that is finished, a loading screen shows the rest.
 */
export class GameLoader {
  _running: Promise<void> | null;
  _wanted: boolean;
  /** How much of the game is built, from 0 to 1. */
  _built: number;
  _ready: boolean;
  _createGame: CreateGame | null;
  _game: LoadableGame | null;
  _error: HTMLElement;
  _bar: HTMLElement;
  _screen: HTMLElement;
  onLock: () => void;

  /** @param {() => void} onLock called when the player goes back to the calculator */
  constructor(onLock: () => void) {
    this.onLock = onLock;
    this._screen = byId('loading-screen');
    this._bar = byId('loading-bar');
    this._error = byId('loading-error');
    this._game = null;
    this._createGame = null;
    this._built = 0;
    this._ready = false;
    this._wanted = false;
    this._running = null;
    byId('btn-loading-retry').addEventListener('click', () => this.open());
    byId('btn-loading-back').addEventListener('click', () => {
      this._wanted = false;
      this._hide();
      this.onLock();
    });
  }

  async prepare() {
    await whenIdle();
    this._run().catch(() => {
      // Shown when the player tries to get in, not on the calculator
    });
  }

  /** Opens the game, now or as soon as it has loaded. */
  async open() {
    this._wanted = true;
    if (!this._ready) {
      this._error.classList.add('hidden');
      this._screen.classList.remove('hidden');
      this._showProgress();
    }
    try {
      await this._run();
    } catch (error) {
      if (this._wanted) this._showError(error);
      return;
    }
    if (!this._wanted) return;
    this._wanted = false;
    this._hide();
    this._game!.open();
    document.documentElement.dataset.ready = '1';
  }

  _hide() {
    this._screen.classList.add('hidden');
  }

  /** One attempt at a time. A failed one can be tried again. */
  _run() {
    if (!this._running) {
      this._running = this._load().catch((error) => {
        this._running = null;
        throw error;
      });
    }
    return this._running;
  }

  async _load() {
    if (!this._createGame) [this._createGame] = await Promise.all([this._loadScript(), this._loadExtra(MAP_URL), this._loadExtra(MOTORWAY_URL), this._loadExtra(CARS_URL)]);
    this._built = 0;
    const game = this._game = this._createGame(this.onLock);
    let since = performance.now();
    for await (const built of game.build()) {
      this._built = built;
      if (performance.now() - since < (this._wanted ? BUSY_WANTED : BUSY_BEHIND)) continue;
      this._showProgress();
      await (this._wanted ? nextFrame() : whenIdle());
      since = performance.now();
    }
    this._ready = true;
  }

  /** The map of the real road, and cars modelled in Blender. The game can do without them. */
  _loadExtra(url: string): Promise<void> {
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = url;
      script.addEventListener('load', () => resolve());
      script.addEventListener('error', () => resolve());
      document.head.append(script);
    });
  }

  _loadScript(): Promise<CreateGame> {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.addEventListener('error', () => {
        script.remove();
        reject(new Error(DOWNLOAD_FAILED));
      });
      document.addEventListener('highway:ready', (event) => resolve((event as CustomEvent<{ createGame: CreateGame }>).detail.createGame), { once: true });
      document.head.append(script);
    });
  }

  _showProgress() {
    const built = this._createGame ? SCRIPT_SHARE + (1 - SCRIPT_SHARE) * this._built : 0.05;
    this._bar.style.transform = `scaleX(${built.toFixed(3)})`;
    this._bar.parentElement!.setAttribute('aria-valuenow', String(Math.round(built * 100)));
  }

  _showError(error: unknown) {
    this._error.querySelector('p')!.textContent =
      (error as Error).message === DOWNLOAD_FAILED ? DOWNLOAD_FAILED : START_FAILED;
    this._error.classList.remove('hidden');
    this._error.querySelector('button')!.focus();
  }
}

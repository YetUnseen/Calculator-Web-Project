import { byId } from '../ui/dom';

/** What the calculator needs from the game. The game itself is a separate, larger script. */
export interface LoadableGame {
  buildSteps(): (() => unknown)[];
  open(): void;
}
export type CreateGame = (onLock: () => void) => LoadableGame;

const SCRIPT_URL = new URL('game.js', (document.currentScript as HTMLScriptElement).src).href;
const SCRIPT_SHARE = 0.25;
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
  _done: number;
  _steps: (() => unknown)[] | null;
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
    this._steps = null;
    this._done = 0;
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
    if (!this._isReady) {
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

  get _isReady() {
    return this._steps !== null && this._done === this._steps.length;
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
    if (!this._game) {
      const createGame = await this._loadScript();
      this._game = createGame(this.onLock);
      this._steps = this._game.buildSteps();
    }
    while (!this._isReady) {
      await (this._wanted ? nextFrame() : whenIdle());
      await this._steps![this._done]();
      this._done++;
      this._showProgress();
    }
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
    const built = this._steps ? SCRIPT_SHARE + (1 - SCRIPT_SHARE) * (this._done / this._steps.length) : 0.06;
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

import { byId } from '../ui/dom';

/** What the page needs from the game. The game itself is a separate, larger script. */
export interface LoadableGame {
  /** Gets ready piece by piece, yielding how far it is, from 0 to 1. */
  build(): AsyncIterable<number>;
  open(): void;
}
export type CreateGame = () => LoadableGame;

const SCRIPT_URL = new URL('game.js', (document.currentScript as HTMLScriptElement).src).href;
/** The maps of the real roads, the cars modelled in Blender, and people on foot. The game can do without them. */
const EXTRA_URLS = ['d100.js', 'nma.js', 'cars.js', 'person.js'].map((name) => new URL(name, SCRIPT_URL).href);
const SCRIPT_SHARE = 0.15;
/** Milliseconds of work between two moments for the page to move the bar. */
const BUSY = 60;
const DOWNLOAD_FAILED = 'The game could not be downloaded. Check your connection and try again.';
const START_FAILED = 'The game could not start on this device. Try again, or update your browser.';

const nextFrame = () => new Promise<void>((resolve) => {
  // Two frames, so what changed is on screen before the next piece of work blocks the page. In the background there are none.
  if (document.hidden) setTimeout(resolve);
  else requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
});

/** Loads the game and opens it, with a loading screen until then. */
export class GameLoader {
  private createGame: CreateGame | null = null;
  /** How much of the game is built, from 0 to 1. */
  private built = 0;
  private readonly screen = byId('loading-screen');
  private readonly bar = byId('loading-bar');
  private readonly error = byId('loading-error');

  constructor() {
    byId('btn-loading-retry').addEventListener('click', () => this.open());
  }

  /** One attempt. A failed one can be tried again. */
  async open() {
    this.built = 0;
    this.error.classList.add('hidden');
    this.screen.classList.remove('hidden');
    this.showProgress();
    let game: LoadableGame;
    try {
      game = await this.load();
    } catch (error) {
      this.showError(error);
      return;
    }
    this.screen.classList.add('hidden');
    game.open();
    document.documentElement.dataset.ready = '1';
  }

  private async load() {
    if (!this.createGame) [this.createGame] = await Promise.all([this.loadScript(), ...EXTRA_URLS.map((url) => this.loadExtra(url))]);
    const game = this.createGame!();
    let since = performance.now();
    for await (const built of game.build()) {
      this.built = built;
      if (performance.now() - since < BUSY) continue;
      this.showProgress();
      await nextFrame();
      since = performance.now();
    }
    return game;
  }

  private loadExtra(url: string): Promise<void> {
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = url;
      script.addEventListener('load', () => resolve());
      script.addEventListener('error', () => resolve());
      document.head.append(script);
    });
  }

  private loadScript(): Promise<CreateGame> {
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

  private showProgress() {
    const built = this.createGame ? SCRIPT_SHARE + (1 - SCRIPT_SHARE) * this.built : 0.05;
    this.bar.style.transform = `scaleX(${built.toFixed(3)})`;
    this.bar.parentElement!.setAttribute('aria-valuenow', String(Math.round(built * 100)));
  }

  private showError(error: unknown) {
    this.error.querySelector('p')!.textContent = (error as Error).message === DOWNLOAD_FAILED ? DOWNLOAD_FAILED : START_FAILED;
    this.error.classList.remove('hidden');
    this.error.querySelector('button')!.focus();
  }
}

import { Game } from './Game';

document.dispatchEvent(new CustomEvent('highway:ready', {
  detail: {
    createGame(onLock: () => void) {
      const game = new Game(onLock);
      // For tests and measurements only
      if (new URLSearchParams(window.location.search).has('debug')) Object.assign(window, { __HIGHWAY_GAME__: game });
      return game;
    }
  }
}));

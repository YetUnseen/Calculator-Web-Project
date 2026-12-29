import { Game } from './Game';

document.dispatchEvent(new CustomEvent('highway:ready', {
  detail: {
    createGame(onLock) {
      const game = new Game(onLock);
      // For tests and measurements only
      if (new URLSearchParams(window.location.search).has('debug')) window.__HIGHWAY_GAME__ = game;
      return game;
    }
  }
}));

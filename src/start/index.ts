import { GameLoader } from './GameLoader';

// Set before the game is built, so its layout is right from the start
if (window.matchMedia('(pointer: coarse)').matches) document.documentElement.classList.add('touch');

new GameLoader().open();

import { Calculator } from './logic.js';
import { GameLoader } from './GameLoader.js';

// Set before the game is built, so its layout is right from the start
if (window.matchMedia('(pointer: coarse)').matches) document.documentElement.classList.add('touch');

const KEYS = { Enter: '=', Backspace: 'BACK', Escape: 'AC', Delete: 'AC', c: 'AC', C: 'AC' };
const PASTE_LIMIT = 32;

const layer = document.getElementById('calculator-layer');
const display = document.getElementById('calc-display');
const history = document.getElementById('calc-history');
const calculator = new Calculator();
let locked = true;

function render() {
  display.textContent = calculator.display;
  display.classList.toggle('long', calculator.display.length > 11);
  history.textContent = calculator.history;
}

function showCalculator() {
  locked = true;
  layer.inert = false;
  layer.classList.remove('hidden');
  layer.focus({ preventScroll: true });
  document.title = 'Calculator';
}

function hideCalculator() {
  locked = false;
  layer.inert = true;
  layer.classList.add('hidden');
  document.title = 'Highway Drive';
}

const loader = new GameLoader(showCalculator);

function press(key) {
  const unlocked = calculator.press(key);
  render();
  if (!unlocked) return;
  hideCalculator();
  loader.open();
}

for (const button of layer.querySelectorAll('[data-calc]')) {
  button.addEventListener('click', () => press(button.dataset.calc));
}

window.addEventListener('keydown', (event) => {
  // Browser shortcuts such as Ctrl+C keep working
  if (!locked || event.ctrlKey || event.metaKey || event.altKey) return;
  // Enter on a button reached with the Tab key presses that button
  if (event.key === 'Enter' && event.target.matches('[data-calc]') && event.target.matches(':focus-visible')) return;
  const key = /^[0-9.+\-*/%=]$/.test(event.key) ? event.key : KEYS[event.key];
  if (!key) return;
  event.preventDefault();
  if (event.repeat && key === '=') return;
  press(key);
});

window.addEventListener('paste', (event) => {
  if (!locked || !event.clipboardData) return;
  event.preventDefault();
  for (const key of event.clipboardData.getData('text').slice(0, PASTE_LIMIT)) {
    if (locked && /^[0-9.+\-*/=]$/.test(key)) press(key);
  }
});

render();
loader.prepare();

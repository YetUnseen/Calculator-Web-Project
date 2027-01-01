import type { TouchExtra, TouchSettings, TouchSteering } from '../save/touch';
import { all, byId } from './dom';

type Toggle = 'autoGas' | 'swapped' | 'vibration';
type Slider = 'size' | 'opacity' | 'sensitivity';
const percent = (value: number) => `${Math.round(value * 100)}%`;

interface TouchPanelActions {
  current(): TouchSettings;
  change(changes: Partial<TouchSettings>): void;
  editLayout(): void;
  reset(): void;
}

/** The settings of the controls on the screen. Like the other live settings they appear twice. */
export class TouchPanel {
  constructor(actions: TouchPanelActions) {
    const { content } = byId<HTMLTemplateElement>('touch-settings');
    byId('drive-setup-drawer').querySelector('[data-live-settings]')!.prepend(content.cloneNode(true));
    for (const place of all('[data-touch-settings]')) place.append(content.cloneNode(true));
    for (const button of all('[data-touch-steering]')) {
      button.addEventListener('click', () => actions.change({ steering: button.dataset.touchSteering as TouchSteering }));
    }
    for (const button of all('[data-touch-toggle]')) {
      const key = button.dataset.touchToggle as Toggle;
      button.addEventListener('click', () => actions.change({ [key]: !actions.current()[key] }));
    }
    for (const button of all('[data-touch-extra]')) {
      const id = button.dataset.touchExtra as TouchExtra;
      button.addEventListener('click', () => {
        const { hidden } = actions.current();
        actions.change({ hidden: hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id] });
      });
    }
    for (const slider of all<HTMLInputElement>('[data-touch-slider]')) {
      slider.addEventListener('input', () => actions.change({ [slider.dataset.touchSlider as Slider]: Number(slider.value) / 100 }));
    }
    for (const button of all('[data-touch-layout]')) button.addEventListener('click', () => actions.editLayout());
    for (const button of all('[data-touch-reset]')) button.addEventListener('click', () => actions.reset());
  }

  sync(touch: TouchSettings) {
    const press = (button: HTMLElement, active: boolean) => {
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    };
    for (const button of all('[data-touch-steering]')) press(button, button.dataset.touchSteering === touch.steering);
    for (const button of all('[data-touch-extra]')) press(button, !touch.hidden.includes(button.dataset.touchExtra as TouchExtra));
    const texts: Record<Toggle, string> = {
      autoGas: touch.autoGas ? 'Automatic' : 'Pedal',
      swapped: touch.swapped ? 'Right' : 'Left',
      vibration: touch.vibration ? 'On' : 'Off'
    };
    for (const button of all('[data-touch-toggle]')) (button.querySelector('span') as HTMLElement).textContent = texts[button.dataset.touchToggle as Toggle];
    for (const slider of all<HTMLInputElement>('[data-touch-slider]')) {
      const key = slider.dataset.touchSlider as Slider;
      slider.value = String(Math.round(touch[key] * 100));
      const label = slider.closest('.slider') as HTMLElement;
      (label.querySelector('output') as HTMLElement).textContent = percent(touch[key]);
      // The arrows steer like the keys do
      if (key === 'sensitivity') label.hidden = touch.steering === 'ARROWS';
    }
  }
}

import { PHOTO_FRAME, type PhotoFrame } from '../render/PhotoCamera';
import { all, byId } from './dom';

interface PhotoActions {
  frame: PhotoFrame;
  setWeather(index: number): void;
  save(): Promise<boolean>;
  done(): void;
}

const SHOWN: Record<keyof PhotoFrame, (value: number) => string> = {
  lens: (value) => `${Math.round(18 / Math.tan((value * Math.PI) / 360))} mm`,
  across: (value) => `${value.toFixed(1)} m`,
  up: (value) => `${value.toFixed(1)} m`,
  tilt: (value) => `${Math.round(value)}°`
};

/** What can be set while taking a picture. */
export class PhotoBar {
  private readonly bar = byId('photo-bar');
  private readonly note = byId('photo-note');
  private readonly sliders = all<HTMLInputElement>('[data-photo]', this.bar);

  constructor(private readonly actions: PhotoActions) {
    for (const slider of this.sliders) {
      slider.addEventListener('input', () => {
        actions.frame[slider.dataset.photo as keyof PhotoFrame] = Number(slider.value);
        this.show();
      });
    }
    for (const button of all<HTMLButtonElement>('[data-photo-weather]', this.bar)) {
      button.addEventListener('click', () => {
        actions.setWeather(Number(button.dataset.photoWeather));
        this.mark(Number(button.dataset.photoWeather));
      });
    }
    byId('btn-photo-save').addEventListener('click', async () => {
      this.note.textContent = await actions.save() ? 'Saved' : 'That did not work';
    });
    byId('btn-photo-done').addEventListener('click', () => actions.done());
  }

  open(weather: number) {
    // The car stands above the bar, which covers much of a phone
    Object.assign(this.actions.frame, PHOTO_FRAME, { up: window.innerHeight < 460 ? -0.9 : -0.3 });
    this.note.textContent = '';
    this.mark(weather);
    this.show();
  }

  private mark(weather: number) {
    for (const button of all<HTMLButtonElement>('[data-photo-weather]', this.bar)) {
      const on = button.dataset.photoWeather === String(weather);
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
    }
  }

  private show() {
    for (const slider of this.sliders) {
      const key = slider.dataset.photo as keyof PhotoFrame, value = this.actions.frame[key];
      slider.value = String(value);
      const words = slider.parentElement?.querySelector('output');
      if (words) words.textContent = SHOWN[key](value);
    }
  }
}

import { all, byId } from './dom.js';
import { formatSpeed, speedUnit } from './format.js';

const signed = (value, unit) => `${value > 0 ? '+' : ''}${value}${unit}`;

/** How each seat setting is stored, moved by its slider and written out. */
const SEAT_FIELDS = {
  y: { scale: 100, text: (v) => signed(v, ' cm') },
  z: { scale: 100, text: (v) => signed(v, ' cm') },
  pitchDeg: { scale: 1, text: (v) => signed(v.toFixed(1), '°') },
  fov: { scale: 1, text: (v) => `${v}°` }
};

/**
 * The live settings. They appear twice, in the drawer beside the road and in the pause menu, and
 * both copies are kept in step.
 */
export class SettingsPanels {
  /** @param {object} actions what each control does; see Game */
  constructor(actions) {
    const template = byId('live-settings');
    for (const place of all('[data-live-settings]')) place.append(template.content.cloneNode(true));

    const choose = (attribute, action) => {
      for (const button of all(`[${attribute}]`)) {
        button.addEventListener('click', () => action(button.getAttribute(attribute)));
      }
    };
    choose('data-set-camera', (value) => actions.setCamera(Number(value)));
    choose('data-set-trans', actions.setTransmission);
    choose('data-set-weather', (value) => actions.setWeather(Number(value)));
    choose('data-set-assist', actions.setAssist);
    choose('data-assist-step', (value) => actions.adjustAssist(Number(value)));
    choose('data-toggle', (value) => actions.toggle(value));
    choose('data-seat-reset', actions.resetSeat);
    for (const slider of all('[data-seat-field]')) {
      const field = slider.dataset.seatField;
      slider.addEventListener('input', () => actions.setSeat({ [field]: Number(slider.value) / SEAT_FIELDS[field].scale }));
    }
  }

  _mark(attribute, current) {
    for (const button of all(`[${attribute}]`)) {
      const active = button.getAttribute(attribute) === String(current);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  /**
   * Shows the current settings.
   * @param {object} state camera, transmission, weather, assist, metric, analog, mirror, muted,
   *   quality and seat
   */
  sync({ camera, transmission, weather, assist, metric, analog, mirror, muted, quality, seat }) {
    this._mark('data-set-camera', camera);
    this._mark('data-set-trans', transmission);
    this._mark('data-set-weather', weather);
    this._mark('data-set-assist', assist.mode);
    for (const readout of all('[data-assist-readout]')) readout.textContent = formatSpeed(assist.targetKmh, metric);

    const labels = {
      gauges: `Gauges: ${analog ? 'Analog' : 'Digital'}`,
      units: `Units: ${speedUnit(metric).toUpperCase()}`,
      mirror: `Mirror: ${mirror ? 'On' : 'Off'}`,
      mute: `Sound: ${muted ? 'Muted' : 'On'}`,
      quality: `Graphics: ${quality}`
    };
    for (const button of all('[data-toggle]')) {
      button.querySelector('span').textContent = labels[button.dataset.toggle];
    }

    for (const slider of all('[data-seat-field]')) {
      const { scale } = SEAT_FIELDS[slider.dataset.seatField];
      slider.value = String(Math.round(seat[slider.dataset.seatField] * scale * 10) / 10);
    }
    for (const output of all('[data-seat-val]')) {
      const { scale, text } = SEAT_FIELDS[output.dataset.seatVal];
      const value = seat[output.dataset.seatVal] * scale;
      output.textContent = text(scale === 1 ? value : Math.round(value));
    }
  }
}

/** The panel of live settings beside the road. */
export class SetupDrawer {
  constructor() {
    this.element = byId('drive-setup-drawer');
    this.button = byId('btn-drive-setup');
    this.element.inert = true;
    this.isOpen = false;
  }

  toggle(open) {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.element.classList.toggle('open', open);
    this.element.inert = !open;
    this.button.classList.toggle('active', open);
    this.button.setAttribute('aria-expanded', String(open));
    if (!open && this.element.contains(document.activeElement)) document.activeElement.blur();
  }
}


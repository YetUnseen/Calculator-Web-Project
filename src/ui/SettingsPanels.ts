import type { DriveMode } from '../data/driveModes';
import type { RoadChoice, SeatConfig, SoundGroup, SoundLevels } from '../save/saveData';
import type { AssistMode, SpeedAssist } from '../sim/SpeedAssist';
import type { TransmissionMode } from '../sim/types';
import { all, byId } from './dom';
import { formatSpeed, speedUnit } from './format';

const signed = (value: number | string, unit: string) => `${Number(value) > 0 ? '+' : ''}${value}${unit}`;

/** How each seat setting is stored, moved by its slider and written out. */
const SEAT_FIELDS: Record<keyof SeatConfig, { scale: number; text(value: number): string }> = {
  y: { scale: 100, text: (v) => signed(v, ' cm') },
  z: { scale: 100, text: (v) => signed(v, ' cm') },
  pitchDeg: { scale: 1, text: (v) => signed(v.toFixed(1), '°') },
  fov: { scale: 1, text: (v) => `${v}°` }
};

export type Toggle = 'gauges' | 'units' | 'mirror' | 'minimap' | 'mute' | 'quality' | 'blur' | 'rate';

/** What each control does. */
export interface SettingsActions {
  setCamera(index: number): void;
  setTransmission(mode: TransmissionMode): void;
  setDriveMode(mode: DriveMode): void;
  setSteering(sensitivity: number): void;
  setSound(group: SoundGroup, level: number): void;
  setWeather(index: number): void;
  /** The places on the D-100 and the motorway that a drive can start from. */
  readonly places: readonly string[];
  setTraffic(level: number): void;
  setRoad(road: RoadChoice): void;
  setStart(place: number): void;
  setAssist(mode: AssistMode): void;
  adjustAssist(delta: number): void;
  toggle(setting: Toggle): void;
  setSeat(changes: Partial<SeatConfig>): void;
  resetSeat(): void;
}

export interface SettingsState {
  camera: number;
  transmission: TransmissionMode;
  /** What the car has, whichever way it is used. */
  driveMode: DriveMode;
  steering: number;
  weather: number;
  traffic: number;
  /** How busy the real road is, for the level that follows it, or null for the other levels. */
  live: string | null;
  road: RoadChoice;
  start: number;
  assist: SpeedAssist;
  metric: boolean;
  analog: boolean;
  mirror: boolean;
  minimap: boolean;
  muted: boolean;
  sound: SoundLevels;
  motionBlur: boolean;
  frameRate: boolean;
  quality: string;
  seat: SeatConfig;
}

/**
 * The live settings. They appear twice, in the drawer beside the road and in the pause menu, and
 * both copies are kept in step.
 */
export class SettingsPanels {
  constructor(actions: SettingsActions) {
    const template = byId<HTMLTemplateElement>('live-settings');
    for (const place of all('[data-live-settings]')) place.append(template.content.cloneNode(true));

    const choose = (attribute: string, action: (value: string) => void) => {
      for (const button of all(`[${attribute}]`)) {
        button.addEventListener('click', () => action(button.getAttribute(attribute) as string));
      }
    };
    choose('data-set-camera', (value) => actions.setCamera(Number(value)));
    choose('data-set-trans', (value) => actions.setTransmission(value as TransmissionMode));
    choose('data-set-mode', (value) => actions.setDriveMode(value as DriveMode));
    choose('data-set-weather', (value) => actions.setWeather(Number(value)));
    choose('data-set-traffic', (value) => actions.setTraffic(Number(value)));
    choose('data-set-road', (value) => actions.setRoad(value as RoadChoice));
    for (const list of all<HTMLSelectElement>('[data-start]')) {
      list.append(...actions.places.map((name, i) => new Option(name, String(i))));
      list.addEventListener('change', () => {
        // Otherwise the arrow keys would move through the list instead of steering
        list.blur();
        actions.setStart(Number(list.value));
      });
    }
    // Without the map there is no choice
    if (!actions.places.length) for (const part of all('[data-road-choice]')) part.hidden = true;
    choose('data-set-assist', (value) => actions.setAssist(value as AssistMode));
    choose('data-assist-step', (value) => actions.adjustAssist(Number(value)));
    choose('data-toggle', (value) => actions.toggle(value as Toggle));
    choose('data-seat-reset', () => actions.resetSeat());
    for (const slider of all<HTMLInputElement>('[data-steering]')) slider.addEventListener('input', () => actions.setSteering(Number(slider.value) / 100));
    for (const slider of all<HTMLInputElement>('[data-sound]')) slider.addEventListener('input', () => actions.setSound(slider.dataset.sound as SoundGroup, Number(slider.value) / 100));
    for (const slider of all<HTMLInputElement>('[data-seat-field]')) {
      const field = slider.dataset.seatField as keyof SeatConfig;
      slider.addEventListener('input', () => actions.setSeat({ [field]: Number(slider.value) / SEAT_FIELDS[field].scale }));
    }
  }

  private mark(attribute: string, current: string | number) {
    for (const button of all(`[${attribute}]`)) {
      const active = button.getAttribute(attribute) === String(current);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  /** Shows the current settings. */
  sync({ camera, transmission, driveMode, steering, weather, traffic, live, road, start, assist, metric, analog, mirror, minimap, muted, sound, motionBlur, frameRate, quality, seat }: SettingsState) {
    this.mark('data-set-camera', camera);
    this.mark('data-set-trans', transmission);
    this.mark('data-set-mode', driveMode);
    for (const slider of all<HTMLInputElement>('[data-steering]')) slider.value = String(Math.round(steering * 100));
    for (const output of all('[data-steering-value]')) output.textContent = `${Math.round(steering * 100)}%`;
    for (const slider of all<HTMLInputElement>('[data-sound]')) {
      const percent = Math.round(sound[slider.dataset.sound as SoundGroup] * 100);
      slider.value = String(percent);
      (slider.previousElementSibling as HTMLElement).textContent = `${percent}%`;
    }
    this.mark('data-set-weather', weather);
    this.mark('data-set-traffic', traffic);
    for (const note of all('[data-live-traffic]')) {
      note.hidden = live === null;
      note.textContent = live;
    }
    this.mark('data-set-road', road);
    for (const list of all<HTMLSelectElement>('[data-start]')) {
      list.value = String(start);
      (list.closest('.pick') as HTMLElement).hidden = road !== 'D100';
    }
    this.mark('data-set-assist', assist.mode);
    for (const readout of all('[data-assist-readout]')) readout.textContent = formatSpeed(assist.targetKmh, metric);

    const values: Record<Toggle, string> = {
      gauges: analog ? 'Analog' : 'Digital',
      units: speedUnit(metric),
      mirror: mirror ? 'On' : 'Off',
      minimap: minimap ? 'On' : 'Off',
      mute: muted ? 'Off' : 'On',
      blur: motionBlur ? 'On' : 'Off',
      rate: frameRate ? 'On' : 'Off',
      quality
    };
    for (const button of all('[data-toggle]')) {
      (button.querySelector('span') as HTMLElement).textContent = values[button.dataset.toggle as Toggle];
    }

    for (const slider of all<HTMLInputElement>('[data-seat-field]')) {
      const field = slider.dataset.seatField as keyof SeatConfig;
      slider.value = String(Math.round(seat[field] * SEAT_FIELDS[field].scale * 10) / 10);
    }
    for (const output of all('[data-seat-val]')) {
      const field = output.dataset.seatVal as keyof SeatConfig;
      const { scale, text } = SEAT_FIELDS[field];
      const value = seat[field] * scale;
      output.textContent = text(scale === 1 ? value : Math.round(value));
    }
  }
}

/** The panel of live settings beside the road. */
export class SetupDrawer {
  readonly element = byId('drive-setup-drawer');
  readonly button = byId('btn-drive-setup');
  isOpen = false;

  constructor() {
    this.element.inert = true;
  }

  toggle(open: boolean) {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.element.classList.toggle('open', open);
    this.element.inert = !open;
    this.button.classList.toggle('active', open);
    this.button.setAttribute('aria-expanded', String(open));
    const { activeElement } = document;
    if (!open && activeElement instanceof HTMLElement && this.element.contains(activeElement)) activeElement.blur();
  }
}

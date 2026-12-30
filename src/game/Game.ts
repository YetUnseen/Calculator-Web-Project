import { GameAudio, type AudioScene } from '../audio/audio';
import { GameLoop } from '../core/loop';
import { SECRET_TRUCK_ID, type CarDef } from '../data/cars';
import { WEATHER_PRESETS } from '../data/weather';
import { Gamepad } from '../input/Gamepad';
import { Keyboard } from '../input/Keyboard';
import { TouchControls } from '../input/TouchControls';
import { keyName } from '../input/actions';
import { TRAFFIC_LEVELS } from '../sim/flow';
import { readD100, type D100Map } from '../sim/d100';
import type { RoadChoice } from '../save/saveData';
import { Radio } from '../radio/Radio';
import { CAMERA_INTERIOR, CAMERA_NAMES } from '../render/CameraRig';
import { View, type DrawOptions } from '../render/View';
import { QUALITY_MODES, SaveFile, TRANSMISSION_MODES, browserStorage, type SeatConfig } from '../save/saveData';
import { Drive } from '../sim/Drive';
import { HighwayEconomy } from '../sim/economy';
import type { TransmissionMode } from '../sim/types';
import { Dashboard } from '../ui/Dashboard';
import { Garage } from '../ui/Garage';
import { Hud, type HudOptions } from '../ui/Hud';
import { KeySettings } from '../ui/KeySettings';
import { Modal } from '../ui/Modal';
import { SettingsPanels, SetupDrawer, type Toggle } from '../ui/SettingsPanels';
import { Toasts } from '../ui/Toasts';
import { byId, setUpTabs } from '../ui/dom';
import { loadFonts } from '../ui/fonts';
import { formatMoney, formatSpeed } from '../ui/format';
import { Feedback } from './Feedback';

const AUTOSAVE_SECONDS = 5;
/** After a crash the road stays alive this long, then everything rests until the player chooses. */
const CRASH_SCENE_SECONDS = 6;
/** The crash plays out before its screen covers it. */
const CRASH_SCREEN_DELAY = 1.3;
const HINT_SECONDS = 7;
/** On touch screens the picture moves up by this share, so the car is not behind the controls. */
const TOUCH_LIFT = 0.1;
const MAX_VISUAL_SECONDS = 0.1;
const GEARBOX_NAMES: Record<TransmissionMode, string> = { AUTO: 'automatic', SEMI: 'paddles', MANUAL: 'manual' };

type State = 'locked' | 'driving' | 'paused' | 'garage' | 'crashed';

/**
 * The game around the drive. It is always in exactly one state:
 *
 *   locked    behind the calculator
 *   driving
 *   paused    pause menu open
 *   garage    garage open; closing it goes back to where it was opened from
 *   crashed   crash screen open
 */
export class Game {
  readonly economy: HighwayEconomy;
  readonly view: View;
  drive: Drive;
  state: State = 'locked';
  /** The state to enter after the calculator. */
  private openTo: State = 'driving';
  private garageFrom: State = 'driving';
  private readonly storage = browserStorage();
  private audio: GameAudio;
  private toasts: Toasts;
  private hud: Hud;
  private feedback: Feedback;
  private dashboard: Dashboard;
  private loop: GameLoop;
  private pauseMenu: Modal;
  private garageMenu: Modal;
  private crashMenu: Modal;
  private drawer: SetupDrawer;
  private settingsPanels: SettingsPanels;
  private garage: Garage;
  private keyboard: Keyboard;
  private gamepad: Gamepad;
  private touch: TouchControls;
  private keySettings: KeySettings;
  private radio: Radio;

  private alpha = 1;
  private crashedFor = 0;
  private sinceSave = 0;
  private hintLeft = HINT_SECONDS;
  /** The car on the road is not the one the player chose in the garage yet. */
  private carIsOld = false;
  private usesTouch = false;
  private keySteer = 0;
  private touchSteer = 0;
  private padSteer = 0;
  private padThrottle = 0;
  private padBrake = 0;
  private readonly holds = new Map<string, number>();
  private readonly drawOptions: DrawOptions;
  private readonly map: D100Map | null;
  /** The drive reached the end of the road, and starts over once this step is done. */
  private roadEnded = false;
  private readonly hudOptions: HudOptions = { inside: false, mirror: true, status: '' };
  private readonly audioScene: AudioScene = { throttle: 0, raining: false, inTunnel: false, inCity: false, inside: false };

  /**
   * @param onLock called when the player asks for the calculator
   * @throws when the browser cannot show 3D graphics
   */
  constructor(private readonly onLock: () => void) {
    this.economy = new HighwayEconomy(new SaveFile(this.storage));
    const { settings } = this.economy;
    this.drawOptions = { cameraMode: settings.camera, seat: this.economy.getSeatConfig(), motionBlur: settings.motionBlur };
    this.view = new View(byId<HTMLCanvasElement>('game-canvas'), settings.quality);
    this.map = readD100();
    this.chooseRoad();
  }

  /** Gets everything ready, piece by piece. Yields how far it is, from 0 to 1. */
  async * build(): AsyncGenerator<number> {
    yield 0;
    await loadFonts();
    yield 0.03;
    // How many pieces there are depends on the device, so each part creeps towards its end
    function* part(work: Iterable<void>, from: number, to: number, pieces: number) {
      let done = 0;
      for (const step of work) {
        void step;
        yield from + (to - from) * (1 - Math.exp(-++done / pieces));
      }
    }
    yield* part(this.view.build(), 0.03, 0.75, 45);
    this.buildDrive();
    yield 0.78;
    this.buildInterface();
    this.view.setCar(this.economy.getActiveCarSpecs());
    this.view.setGarageCar(this.economy.getActiveCarSpecs());
    yield 0.82;
    yield* part(this.view.warmUp(), 0.82, 0.97, 25);
    this.restartDrive();
    this.bindPage();
    this.resize();
    yield 0.98;
    this._redraw();
    yield 1;
  }

  private buildDrive() {
    const { economy, view } = this;
    this.audio = new GameAudio({ muted: economy.settings.muted });
    this.toasts = new Toasts();
    this.hud = new Hud();
    this.feedback = new Feedback({
      audio: this.audio,
      toasts: this.toasts,
      view,
      hud: this.hud,
      isMetric: () => economy.settings.metric,
      clutchName: () => (this.usesTouch ? 'the clutch' : `${keyName(economy.settings.bindings.clutch)} (clutch)`),
      onCrash: ({ unlockedCar }) => this.showCrash(unlockedCar),
      onRoadEnd: () => { this.roadEnded = true; },
      onAssist: () => this.syncSettings()
    });
    this.drive = new Drive(view.route, view.features, economy, this.feedback);
    this.drive.trafficLevel = economy.settings.traffic;
    this.applyWeather(economy.settings.weather);
    view.setDrive(this.drive);
    this.dashboard = new Dashboard(this.drive, economy);
    this.loop = new GameLoop({ step: (dt) => this.step(dt), frame: (dt, alpha) => this.frame(dt, alpha) });
  }

  // --- States -------------------------------------------------------------------------------

  /** Shows the game, from the calculator. Called from the key press that opened it, if possible. */
  open() {
    this.setState(this.openTo);
  }

  private lock() {
    if (this.state === 'locked') return;
    this.openTo = this.drive.player.crashed ? 'crashed' : 'driving';
    this.radio.close();
    this.setState('locked');
    this.economy.save();
    this.onLock();
  }

  private setState(next: State) {
    if (next === this.state) return;
    const before = this.state;
    this.state = next;
    document.documentElement.dataset.state = next;
    byId('game').inert = next === 'locked';
    this.releaseControls();
    this.keySettings.cancel();
    if (next !== 'driving') this.drawer.toggle(false);
    if (next === 'paused') this.fillPauseMenu();
    if (next === 'garage') this.enterGarage();
    if (before === 'garage') this.leaveGarage();

    this.hud.setActive(next === 'driving');
    const modals: Partial<Record<State, Modal>> = { paused: this.pauseMenu, garage: this.garageMenu, crashed: this.crashMenu };
    for (const [state, modal] of Object.entries(modals)) if (state !== next) modal.close();
    const modal = modals[next];
    const resume = byId('btn-resume');
    const waits = next === 'crashed' && this.crashedFor < CRASH_SCREEN_DELAY;
    const first = next === 'garage' ? document.querySelector<HTMLElement>('.car-row.shown') : next === 'paused' ? resume : null;
    if (modal && !waits) modal.open(first?.offsetParent ? first : undefined);

    this.placeMirror();
    this.updateRunning();
    this.syncSettings();
  }

  /** The simulation only runs while there is something to see, and sound only while it runs. */
  private updateRunning() {
    const settling = this.state === 'crashed' && this.crashedFor < CRASH_SCENE_SECONDS;
    const live = this.state === 'driving' || settling;
    if (live && !document.hidden) this.audio.start();
    else this.audio.stop();
    if ((live || this.state === 'garage') && !document.hidden) this.loop.start();
    else this.loop.stop();
  }

  /** Brings the garage on screen, with the car between its menus. */
  private enterGarage() {
    this.view.setGarage(true);
    this.garage.open();
    this.frameGarage();
  }

  private leaveGarage() {
    this.view.setGarage(false);
    if (this.carIsOld) this.view.setCar(this.economy.getActiveCarSpecs());
    this.carIsOld = false;
    this._redraw();
  }

  /** Tells the garage which part of the screen its menus leave free. */
  private frameGarage() {
    const panel = document.querySelector('.garage-panel') as HTMLElement;
    const { left, top, right } = panel.getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } = byId('game-canvas');
    const head = (document.querySelector('.garage-head') as HTMLElement).getBoundingClientRect().bottom;
    const words = (document.querySelector('.garage-car') as HTMLElement).getBoundingClientRect();
    const beside = right - left < width * 0.7;
    // The words about the car stand below it when there is room, otherwise the car goes above them
    this.view.setGarageFrame({
      left: beside ? right : 0, right: width, top: head, bottom: Math.min(beside ? height : top, words.top + (beside ? 40 : 0))
    });
  }

  private openGarage() {
    this.garageFrom = this.state;
    this.setState('garage');
  }

  private restartDrive() {
    this.drive.restart();
    this.view.restart();
    this.crashedFor = 0;
    this.alpha = 1;
    this.toasts.clear();
    this.dashboard.refresh();
  }

  /** Puts the chosen road under the car. The drive has to start over afterwards. */
  private chooseRoad() {
    const { road, start } = this.economy.settings;
    const map = road === 'D100' ? this.map : null;
    this.view.route.useMap(map, map ? map.startFrom(start) : 0);
  }

  private setTraffic(level: number) {
    this.economy.changeSetting('traffic', level);
    this.drive.trafficLevel = level;
    this.changed(`${TRAFFIC_LEVELS[level]} traffic`);
  }

  private setRoad(road: RoadChoice, start: number) {
    this.economy.changeSetting('road', road);
    this.economy.changeSetting('start', start);
    this.chooseRoad();
    const { map } = this.view.route;
    this.restart(map ? `D-100 from ${map.places[start]?.name ?? 'Tuzla'}` : 'Coast highway');
  }

  private restart(message = '') {
    const { map } = this.view.route;
    const { player } = this.drive;
    if (map) {
      // After a crash the drive goes on from the last place, or nobody would ever see the end of this road
      const { start } = this.economy.settings;
      const place = player.crashed ? Math.max(start, map.nextPlace(player.s) - 1) : start;
      this.view.route.startS = map.startFrom(place);
      message ||= player.crashed ? `Back to ${map.places[place].name}` : '';
    }
    this.restartDrive();
    this.setState('driving');
    this.syncSettings();
    this._redraw();
    this.toasts.message(message || 'Back at the start', 1.8);
  }

  // --- Running ------------------------------------------------------------------------------

  private step(dt: number) {
    if (this.state === 'garage') return;
    this.drive.step(dt);
    if (this.roadEnded) {
      this.roadEnded = false;
      this.restart('End of the road, back to the start');
    }
    if (this.state !== 'crashed') return;
    this.crashedFor += dt;
    if (this.crashedFor >= CRASH_SCREEN_DELAY) this.crashMenu.open();
    if (this.crashedFor >= CRASH_SCENE_SECONDS) this.updateRunning();
  }

  private frame(elapsed: number, alpha: number) {
    const dt = Math.min(elapsed, MAX_VISUAL_SECONDS);
    const { drive, economy, view } = this;
    if (this.state === 'garage') {
      view.drawGarage(dt);
      return;
    }
    if (this.state === 'driving') view.quality.reportFrame(elapsed);
    this.alpha = alpha;
    this.draw(dt);
    const throttle = drive.assist.mode === 'cruise' ? Math.max(drive.input.throttle, 0.25) : drive.input.throttle;
    const scene = this.audioScene;
    scene.throttle = throttle;
    scene.raining = drive.weather.precip === 'rain';
    scene.inTunnel = drive.zone.inTunnel;
    scene.inCity = drive.zone.zone === 'city';
    scene.inside = economy.settings.camera === CAMERA_INTERIOR;
    this.audio.update(dt, drive.player, scene);

    if (this.hintLeft > 0) {
      this.hintLeft -= dt;
      if (this.hintLeft <= 0) byId('controls-hint').classList.add('faded');
    }
    this.sinceSave += dt;
    if (this.sinceSave >= AUTOSAVE_SECONDS) {
      this.sinceSave = 0;
      economy.saveIfChanged();
    }
  }

  private draw(dt: number) {
    const { dashboard, economy, view } = this;
    const inside = economy.settings.camera === CAMERA_INTERIOR;
    dashboard.update(dt);
    this.drawOptions.cameraMode = economy.settings.camera;
    this.drawOptions.seat = economy.getSeatConfig();
    this.drawOptions.motionBlur = economy.settings.motionBlur;
    view.draw(dt, this.alpha, dashboard, this.drawOptions);
    this.hudOptions.inside = inside;
    this.hudOptions.mirror = this.showsHudMirror;
    this.hud.update(dt, dashboard, this.hudOptions);
  }

  /** Draws one frame while nothing is running, after something on screen changed. */
  _redraw() {
    if (this.state === 'garage') {
      this.view.drawGarage(0);
      return;
    }
    this.dashboard.refresh();
    this.draw(0);
  }

  private resize() {
    const canvas = byId('game-canvas');
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.view.resize(clientWidth, clientHeight, this.usesTouch ? TOUCH_LIFT : 0);
    this.frameGarage();
    this.placeMirror();
  }

  private get showsHudMirror() {
    const { camera, mirror } = this.economy.settings;
    // The frame around it belongs to the display, which is away while a menu is open
    return mirror && camera !== CAMERA_INTERIOR && (this.state === 'driving' || this.state === 'locked');
  }

  private placeMirror() {
    const frame = byId('hud-rear-mirror');
    frame.classList.toggle('hidden', !this.showsHudMirror);
    if (!this.showsHudMirror) {
      this.view.setHudMirror(null);
      return;
    }
    const { left, top } = frame.getBoundingClientRect();
    this.view.setHudMirror({
      x: left + frame.clientLeft,
      y: byId('game-canvas').clientHeight - top - frame.clientTop - frame.clientHeight,
      width: frame.clientWidth,
      height: frame.clientHeight
    });
  }

  // --- Controls -----------------------------------------------------------------------------

  private buildInterface() {
    const { economy, view } = this;

    this.pauseMenu = new Modal(byId('modal-pause'));
    this.garageMenu = new Modal(byId('modal-garage'));
    this.crashMenu = new Modal(byId('modal-crash'));
    setUpTabs('.pause-tab-btn', 'data-pause-tab');
    this.drawer = new SetupDrawer();
    this.settingsPanels = new SettingsPanels({
      setCamera: (index) => this.setCamera(index),
      setTransmission: (mode) => this.setTransmission(mode),
      setWeather: (index) => this.setWeather(index),
      setTraffic: (level) => this.setTraffic(level),
      places: this.map?.places.map(({ name }) => name) ?? [],
      setRoad: (road) => this.setRoad(road, this.economy.settings.start),
      setStart: (place) => this.setRoad('D100', place),
      setAssist: (mode) => this.drive.assist.setMode(mode, this.drive.radar.limitKmh),
      adjustAssist: (delta) => this.drive.assist.adjust(delta, this.drive.radar.limitKmh),
      toggle: (setting) => this.toggle(setting),
      setSeat: (changes) => this.setSeat(changes),
      resetSeat: () => this.resetSeat()
    });
    this.garage = new Garage(economy, {
      getDamage: () => (this.drive.player.crashed ? 0 : this.drive.player.damage),
      repair: () => {
        this.drive.player.damage = 0;
        this.toasts.message('Repaired', 1.5);
      },
      show: (specs) => view.setGarageCar(specs),
      carChanged: (message) => {
        this.drive.changeCar();
        this.audio.setCar(economy.getActiveCarSpecs().carId, this.drive.player.engineTone);
        this.carIsOld = true;
        this.toasts.message(message, 1.5);
      },
      upgraded: (message) => {
        this.drive.player.applyCarSpecs(economy.getActiveCarSpecs());
        this.toasts.message(message, 1.4);
      },
      painted: (hex) => {
        view.showroom.car?.setPaint(hex);
        this.carIsOld = true;
      },
      styled: () => {
        view.setGarageCar(economy.getActiveCarSpecs());
        this.carIsOld = true;
      },
      drive: () => {
        if (this.garageFrom === 'crashed') this.restart();
        else this.setState('driving');
      },
      turn: (dx, dy) => view.showroom.turn(dx, dy)
    });

    const handlers = { press: (id: string) => this.press(id), release: (id: string) => this.release(id) };
    this.keyboard = new Keyboard(economy.settings.bindings, handlers);
    this.gamepad = new Gamepad({
      inMenu: () => this.state !== 'driving',
      drive: (steer, throttle, brake) => this.readPad(steer, throttle, brake),
      press: (id) => this.press(id),
      release: (id) => this.release(id),
      menu: (id) => this.pressMenu(id)
    });
    this.feedback.gamepad = this.gamepad;
    this.touch = new TouchControls(byId('touch-controls'), {
      ...handlers,
      steer: (amount) => {
        this.touchSteer = amount;
        this.updateSteer();
      }
    });
    this.keySettings = new KeySettings(economy.settings.bindings, this.keyboard, (bindings) => {
      economy.changeSetting('bindings', bindings);
      this.keyboard.setBindings(bindings);
    });
    this.radio = new Radio(this.storage, ({ title, playing }) => {
      this.dashboard.radioTitle = title ?? '';
      this.dashboard.radioPlaying = playing;
    });

    this.bindButtons();
    this.audio.setCar(this.economy.getActiveCarSpecs().carId, this.drive.player.engineTone);
    this.syncSettings();
  }

  private bindButtons() {
    const onClick = (id: string, action: () => void) => byId(id).addEventListener('click', action);
    onClick('btn-pause', () => this.setState('paused'));
    onClick('btn-open-garage', () => this.openGarage());
    onClick('btn-radio', () => this.radio.toggle());
    onClick('btn-lock-calc', () => this.lock());
    onClick('btn-restart', () => this.restart());
    onClick('btn-drive-setup', () => this.drawer.toggle(!this.drawer.isOpen));
    onClick('btn-close-setup', () => this.drawer.toggle(false));

    const { assist, radar } = this.drive;
    onClick('btn-assist-dec', () => assist.adjust(-5, radar.limitKmh));
    onClick('btn-assist-inc', () => assist.adjust(5, radar.limitKmh));
    onClick('btn-assist-mode', () => assist.setMode(assist.mode === 'cruise' ? 'limit' : 'cruise', radar.limitKmh));
    onClick('btn-assist-off', () => assist.turnOff());
    onClick('hud-unit', () => this.toggle('units'));

    onClick('btn-close-garage', () => this.setState(this.garageFrom));
    onClick('btn-resume', () => this.setState('driving'));
    onClick('btn-pause-garage', () => this.openGarage());
    onClick('btn-pause-restart', () => this.restart());
    onClick('btn-pause-calc', () => this.lock());
    onClick('btn-crash-restart', () => this.restart());
    onClick('btn-crash-garage', () => this.openGarage());
    onClick('btn-crash-calc', () => this.lock());
    onClick('btn-crash-drive-truck', () => {
      this.economy.selectCar(SECRET_TRUCK_ID);
      this.changeCar();
      this.restart();
    });

    // A HUD button that was clicked must not keep the keyboard, or Enter would press it again
    this.hud.root.addEventListener('click', ({ detail, target }) => {
      const button = (target as Element).closest('button');
      if (detail > 0 && button) button.blur();
    });
    this.hud.root.addEventListener('change', ({ target }) => {
      if (target instanceof HTMLInputElement && target.type === 'range') target.blur();
    });
  }

  private bindPage() {
    window.addEventListener('blur', () => {
      this.releaseControls();
      // Clicking the radio's video also takes focus away from the page, but the player is still here
      setTimeout(() => {
        if (this.state === 'driving' && !document.hasFocus()) this.setState('paused');
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.economy.saveIfChanged();
      if (document.hidden && this.state === 'driving') this.setState('paused');
      this.updateRunning();
      if (!document.hidden && !this.loop.running) this._redraw();
    });
    window.addEventListener('pagehide', () => this.economy.save());

    new ResizeObserver(() => {
      this.resize();
      this._redraw();
    }).observe(byId('game-canvas'));
    this.watchPixelRatio();

    // Browsers may refuse sound until the page is tapped, for example if the game took a while to load
    const wakeAudio = () => {
      if (this.loop.running) this.audio.start();
    };
    window.addEventListener('pointerup', wakeAudio);
    window.addEventListener('keydown', wakeAudio);

    if (window.matchMedia('(pointer: coarse)').matches) this.setTouch(true);
    window.addEventListener('pointerdown', ({ pointerType }) => {
      if (pointerType === 'touch') this.setTouch(true);
    }, { capture: true });
    // Safari zooms on a pinch even where the page asks it not to
    document.addEventListener('gesturestart', (event) => event.preventDefault());
  }

  /** Follows the window to a screen with another pixel density, and zooming. */
  private watchPixelRatio() {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
      this.resize();
      this._redraw();
      this.watchPixelRatio();
    }, { once: true });
  }

  private setTouch(on: boolean) {
    if (on === this.usesTouch) return;
    this.usesTouch = on;
    document.documentElement.classList.toggle('touch', on);
    this.resize();
    if (!this.loop.running) this._redraw();
  }

  private releaseControls() {
    this.keyboard.releaseAll();
    this.touch.releaseAll();
    this.gamepad.releaseAll();
    this.padSteer = 0;
    this.padThrottle = 0;
    this.padBrake = 0;
    this.drive.releaseControls();
    this.audio.setHorn(false);
  }

  private updateSteer() {
    this.drive.input.steer = this.keySteer || this.touchSteer || this.padSteer;
  }

  private updatePedals() {
    const held = (id: string) => ((this.holds.get(id) ?? 0) > 0 ? 1 : 0);
    this.drive.input.throttle = Math.max(held('throttle'), this.padThrottle);
    this.drive.input.brake = Math.max(held('brake'), this.padBrake);
  }

  private readPad(steer: number, throttle: number, brake: number) {
    this.padSteer = steer;
    this.padThrottle = throttle;
    this.padBrake = brake;
    this.updateSteer();
    this.updatePedals();
  }

  /** Gamepad buttons while a menu is open. */
  private pressMenu(id: string) {
    const menus: Partial<Record<State, Modal>> = { paused: this.pauseMenu, garage: this.garageMenu, crashed: this.crashMenu };
    const menu = menus[this.state];
    if (!menu) return;
    if (id === 'accept') {
      const { activeElement } = document;
      if (activeElement instanceof HTMLElement && menu.element.contains(activeElement)) activeElement.click();
    } else if (id === 'back' || id === 'pause') {
      this.pressPause();
    } else if (id === 'garage') {
      this.press('garage');
    } else {
      menu.moveFocus(id);
    }
  }

  /** @returns whether the control did something */
  private press(id: string): boolean {
    const { state } = this;
    if (state === 'locked') return false;
    switch (id) {
      case 'calculator':
        this.lock();
        return true;
      case 'garage':
        if (state === 'garage') this.setState(this.garageFrom);
        else this.openGarage();
        return true;
      case 'pause':
        this.pressPause();
        return true;
      case 'mute':
        this.toggle('mute');
        return true;
      case 'restart':
        if (state === 'garage') return false;
        this.restart();
        return true;
      default:
    }
    if (state === 'driving') return this.pressDriving(id);
    return state === 'paused' && this.pressSetting(id);
  }

  private pressPause() {
    if (this.state === 'garage') this.setState(this.garageFrom);
    else if (this.state === 'paused') this.setState('driving');
    else if (this.drawer.isOpen) this.drawer.toggle(false);
    else if (this.state === 'driving') this.setState('paused');
  }

  /** Controls that change a setting. They also work in the pause menu, where the setting is shown. */
  private pressSetting(id: string) {
    const { settings } = this.economy;
    switch (id) {
      case 'camera':
        this.setCamera((settings.camera + 1) % CAMERA_NAMES.length);
        return true;
      case 'transmission': {
        const next = TRANSMISSION_MODES.indexOf(this.economy.getTransmission()) + 1;
        this.setTransmission(TRANSMISSION_MODES[next % TRANSMISSION_MODES.length]);
        return true;
      }
      case 'weather':
        this.setWeather((settings.weather + 1) % WEATHER_PRESETS.length);
        return true;
      case 'gauges':
      case 'mirror':
        this.toggle(id);
        return true;
      case 'seatReset':
        if (settings.camera !== CAMERA_INTERIOR) return false;
        this.resetSeat();
        return true;
      default:
        return false;
    }
  }

  private pressDriving(id: string) {
    const { drive } = this;
    const { input, assist, radar, player } = drive;
    this.holds.set(id, (this.holds.get(id) || 0) + 1);
    switch (id) {
      case 'throttle':
      case 'brake':
        this.updatePedals();
        break;
      case 'left':
      case 'right':
        this.steerByKeys();
        break;
      case 'clutch':
        input.clutch = true;
        break;
      case 'handbrake':
        input.handbrake = true;
        break;
      case 'horn':
        input.horn = true;
        this.audio.setHorn(true, player.hornType);
        break;
      case 'headlights':
        drive.pressHeadlights();
        break;
      case 'shiftUp':
      case 'shiftDown':
        if (!drive.shift(id === 'shiftUp' ? 1 : -1)) {
          const how = this.usesTouch ? 'open setup' : `press ${keyName(this.economy.settings.bindings.transmission)}`;
          this.toasts.message(`The gearbox is automatic, ${how} to change that`, 1.6);
        }
        break;
      case 'signalLeft':
        drive.toggleSignal(-1);
        break;
      case 'signalRight':
        drive.toggleSignal(1);
        break;
      case 'hazards':
        drive.toggleSignal(2);
        break;
      case 'wipers': {
        const mode = drive.cycleWipers();
        this.audio.playSwitch(mode !== 'OFF');
        this.toasts.message(`Wipers ${mode.toLowerCase()}`, 1.1);
        break;
      }
      case 'cruise':
        assist.toggleCruise();
        break;
      case 'limiter':
        assist.toggleLimiter(radar.limitKmh);
        break;
      case 'assistDown':
        assist.adjust(-5, radar.limitKmh);
        break;
      case 'assistUp':
        assist.adjust(5, radar.limitKmh);
        break;
      case 'radio':
        this.radio.toggle();
        break;
      case 'radioPrevious':
        if (this.radio.source) this.radio.skip(-1);
        break;
      case 'radioNext':
        if (this.radio.source) this.radio.skip(1);
        break;
      case 'setup':
        this.drawer.toggle(!this.drawer.isOpen);
        break;
      default:
        return this.pressSetting(id);
    }
    return true;
  }

  /** A control can be held by a key and a finger at once; it ends when both have let go. */
  private release(id: string) {
    const holds = Math.max(0, (this.holds.get(id) || 0) - 1);
    this.holds.set(id, holds);
    if (holds > 0) return;
    const { input } = this.drive;
    switch (id) {
      case 'throttle':
      case 'brake':
        this.updatePedals();
        break;
      case 'left':
      case 'right':
        this.steerByKeys();
        break;
      case 'clutch':
        input.clutch = false;
        break;
      case 'handbrake':
        input.handbrake = false;
        break;
      case 'horn':
        input.horn = false;
        this.audio.setHorn(false);
        break;
      case 'headlights':
        this.drive.releaseHeadlights();
        break;
      default:
    }
  }

  private steerByKeys() {
    const held = (id: string) => ((this.holds.get(id) ?? 0) > 0 ? 1 : 0);
    this.keySteer = held('right') - held('left');
    this.updateSteer();
  }

  // --- Settings -----------------------------------------------------------------------------

  private changed(message: string) {
    this.syncSettings();
    this.toasts.message(message, 1.3);
    if (!this.loop.running) this._redraw();
  }

  private setCamera(index: number) {
    this.economy.changeSetting('camera', index);
    this.view.snapCamera();
    this.placeMirror();
    this.changed(`${CAMERA_NAMES[index]} camera`);
  }

  private setTransmission(mode: TransmissionMode) {
    this.drive.setTransmission(mode);
    this.changed(`Gearbox: ${GEARBOX_NAMES[mode]}`);
  }

  private applyWeather(index: number) {
    this.view.setWeather(index);
    this.drive.setWeather(this.view.weather);
  }

  private setWeather(index: number) {
    this.economy.changeSetting('weather', index);
    this.applyWeather(index);
    this.changed(this.drive.weather.name);
  }

  private toggle(name: Toggle) {
    const { economy } = this;
    const { settings } = economy;
    switch (name) {
      case 'gauges':
        this.changed(economy.toggleGaugeStyle() === 'analog' ? 'Analog gauges' : 'Digital gauges');
        break;
      case 'units':
        economy.changeSetting('metric', !settings.metric);
        this.changed(settings.metric ? 'Kilometres per hour' : 'Miles per hour');
        break;
      case 'mirror':
        economy.changeSetting('mirror', !settings.mirror);
        this.placeMirror();
        this.changed(settings.mirror ? 'Mirror on' : 'Mirror off');
        break;
      case 'blur':
        economy.changeSetting('motionBlur', !settings.motionBlur);
        this.changed(!settings.motionBlur ? 'Motion blur off' : this.view.quality.tier.motionBlur ? 'Motion blur on' : 'Motion blur needs low graphics or higher');
        break;
      case 'mute':
        economy.changeSetting('muted', !settings.muted);
        this.audio.setMuted(settings.muted);
        this.changed(settings.muted ? 'Sound off' : 'Sound on');
        break;
      case 'quality':
        economy.changeSetting('quality', QUALITY_MODES[(QUALITY_MODES.indexOf(settings.quality) + 1) % QUALITY_MODES.length]);
        this.view.quality.setMode(settings.quality);
        this.changed(`Graphics: ${this.view.quality.label.toLowerCase()}`);
        break;
      default:
    }
  }

  private setSeat(changes: Partial<SeatConfig>) {
    this.economy.setSeatConfig(changes);
    if (this.state === 'driving' && this.economy.settings.camera !== CAMERA_INTERIOR) this.setCamera(CAMERA_INTERIOR);
    this.view.snapCamera();
    this.syncSettings();
    if (!this.loop.running) this._redraw();
  }

  private resetSeat() {
    this.economy.resetSeatConfig();
    this.view.snapCamera();
    this.changed('Seat reset');
  }

  private syncSettings() {
    const { drive, economy, view } = this;
    const { settings } = economy;
    const transmission = economy.getTransmission();
    this.hudOptions.status = `${CAMERA_NAMES[settings.camera]}, ${GEARBOX_NAMES[transmission]}, ${drive.weather.name.toLowerCase()}`;
    const analog = economy.getGaugeStyle() === 'analog';
    const { classList } = document.documentElement;
    classList.toggle('manual', transmission === 'MANUAL');
    classList.toggle('automatic', transmission === 'AUTO');
    classList.toggle('analog', analog);
    this.settingsPanels.sync({
      camera: settings.camera,
      transmission,
      weather: settings.weather,
      traffic: settings.traffic,
      road: this.view.route.map ? 'D100' : 'COAST',
      start: settings.start,
      assist: drive.assist,
      metric: settings.metric,
      analog,
      mirror: settings.mirror,
      muted: settings.muted,
      motionBlur: settings.motionBlur && view.quality.tier.motionBlur > 0,
      quality: view.quality.label,
      seat: economy.getSeatConfig()
    });
  }

  // --- Car and menus ------------------------------------------------------------------------

  private changeCar() {
    this.drive.changeCar();
    this.view.setCar(this.economy.getActiveCarSpecs());
    this.audio.setCar(this.economy.getActiveCarSpecs().carId, this.drive.player.engineTone);
    this._redraw();
  }

  private fillPauseMenu() {
    const { economy } = this;
    const { player } = this.drive;
    const distance = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('pause-stats-line').textContent = `${formatMoney(economy.sessionEarned)} earned on this drive`;
    byId('pause-stat-dist').textContent = distance;
    byId('pause-stat-bank').textContent = formatMoney(economy.getBank());
    byId('pause-stat-passes').textContent = String(economy.cleanPasses);
    byId('pause-stat-top-speed').textContent = formatSpeed(player.topSpeedKmh, economy.settings.metric);
    byId('pause-stat-cities').textContent = String(economy.getCitiesVisited());
  }

  private showCrash(unlockedCar: CarDef | null) {
    const { economy } = this;
    const { player } = this.drive;
    this.crashedFor = 0;
    economy.save();
    byId('crash-reason').textContent = player.lastCrashReason || 'You hit traffic too hard to drive on.';
    byId('crash-distance').textContent = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('crash-top-speed').textContent = formatSpeed(player.topSpeedKmh, economy.settings.metric);
    byId('crash-earned').textContent = formatMoney(economy.sessionEarned);
    byId('crash-streak-banner').classList.toggle('hidden', !unlockedCar);
    byId('btn-crash-drive-truck').classList.toggle('hidden', !unlockedCar);
    this.setState('crashed');
  }
}

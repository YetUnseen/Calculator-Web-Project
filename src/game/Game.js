import { GameLoop } from '../core/loop.js';
import { SECRET_TRUCK_ID } from '../data/cars.js';
import { Gamepad } from '../input/Gamepad.js';
import { Keyboard } from '../input/Keyboard.js';
import { TouchControls } from '../input/TouchControls.js';
import { keyName } from '../input/actions.js';
import { GameAudio } from '../audio/audio.js';
import { Radio } from '../radio/Radio.js';
import { CAMERA_INTERIOR, CAMERA_NAMES } from '../render/CameraRig.js';
import { View } from '../render/View.js';
import { QUALITY_MODES, SaveFile, TRANSMISSION_MODES, browserStorage } from '../save/saveData.js';
import { Drive } from '../sim/Drive.js';
import { HighwayEconomy } from '../sim/economy.js';
import { Dashboard } from '../ui/Dashboard.js';
import { Garage } from '../ui/Garage.js';
import { Hud } from '../ui/Hud.js';
import { KeySettings } from '../ui/KeySettings.js';
import { Modal } from '../ui/Modal.js';
import { SettingsPanels, SetupDrawer } from '../ui/SettingsPanels.js';
import { Toasts } from '../ui/Toasts.js';
import { byId, setUpTabs } from '../ui/dom.js';
import { formatMoney, formatSpeed } from '../ui/format.js';
import { WEATHER_PRESETS } from '../world/weather.js';
import { Feedback } from './Feedback.js';

const AUTOSAVE_SECONDS = 5;
/** After a crash the road stays alive this long, then everything rests until the player chooses. */
const CRASH_SCENE_SECONDS = 6;
const WARM_UP_PARTS = 8;
/** The crash plays out before its screen covers it. */
const CRASH_SCREEN_DELAY = 1.3;
const HINT_SECONDS = 7;
/** On touch screens the picture moves up by this share, so the car is not behind the controls. */
const TOUCH_LIFT = 0.1;
const MAX_VISUAL_SECONDS = 0.1;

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
  /**
   * @param {() => void} onLock called when the player asks for the calculator
   * @throws when the browser cannot show 3D graphics
   */
  constructor(onLock) {
    this.onLock = onLock;
    this.state = 'locked';
    const storage = browserStorage();
    this.economy = new HighwayEconomy(new SaveFile(storage));
    const { settings } = this.economy;
    try {
      this.view = new View(byId('game-canvas'), settings.quality);
    } catch {
      throw new Error('This game needs WebGL, which this browser has turned off or does not support.');
    }
    this._storage = storage;
    this._openTo = 'driving'; // the state to enter after the calculator
    this._garageFrom = 'driving';
    this._alpha = 1;
    this._crashedFor = 0;
    this._sinceSave = 0;
    this._hintLeft = HINT_SECONDS;
    this._keySteer = 0;
    this._touchSteer = 0;
    this._padSteer = 0;
    this._padThrottle = 0;
    this._padBrake = 0;
    this._holds = new Map();
  }

  /** The work of getting ready, as a list of functions to call in order. */
  buildSteps() {
    return [
      ...this.view.buildSteps(),
      () => this._buildDrive(),
      () => this._buildInterface(),
      () => this.view.setCar(this.economy.getActiveCarSpecs()),
      ...Array.from({ length: WARM_UP_PARTS }, (_, part) => () => this.view.warmUp(part, WARM_UP_PARTS)),
      () => {
        this._restartDrive();
        this._bindPage();
        this._resize();
      },
      () => this._redraw()
    ];
  }

  _buildDrive() {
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
      clutchName: () => (this._usesTouch ? 'CLUTCH' : `${keyName(economy.settings.bindings.clutch)} (Clutch)`)
    });
    this.feedback.onCrash = ({ unlockedCar }) => this._showCrash(unlockedCar);
    this.feedback.onAssist = () => this._syncSettings();
    this.drive = new Drive(view.env.route, view.env.features, economy, this.feedback);
    this._applyWeather(economy.settings.weather);
    view.setDrive(this.drive);
    this.dashboard = new Dashboard(this.drive, economy);
    this.loop = new GameLoop({ step: (dt) => this._step(dt), frame: (dt, alpha) => this._frame(dt, alpha) });
  }

  // --- States -------------------------------------------------------------------------------

  /** Shows the game, from the calculator. Called from the key press that opened it, if possible. */
  open() {
    this._setState(this._openTo);
  }

  _lock() {
    if (this.state === 'locked') return;
    this._openTo = this.drive.player.crashed ? 'crashed' : 'driving';
    this.radio.close();
    this._setState('locked');
    this.economy.save();
    this.onLock();
  }

  _setState(next) {
    if (next === this.state) return;
    this.state = next;
    document.documentElement.dataset.state = next;
    byId('game').inert = next === 'locked';
    this._releaseControls();
    this.keySettings.cancel();
    if (next !== 'driving') this.drawer.toggle(false);
    if (next === 'paused') this._fillPauseMenu();
    if (next === 'garage') this.garage.render();

    this.hud.setActive(next === 'driving');
    const modals = { paused: this.pauseMenu, garage: this.garageMenu, crashed: this.crashMenu };
    for (const [state, modal] of Object.entries(modals)) if (state !== next) modal.close();
    const resume = byId('btn-resume');
    const waits = next === 'crashed' && this._crashedFor < CRASH_SCREEN_DELAY;
    if (modals[next] && !waits) modals[next].open(next === 'paused' && resume.offsetParent ? resume : undefined);

    this._updateRunning();
    this._syncSettings();
  }

  /** The simulation only runs while there is something to see, and sound only while it runs. */
  _updateRunning() {
    const settling = this.state === 'crashed' && this._crashedFor < CRASH_SCENE_SECONDS;
    if ((this.state === 'driving' || settling) && !document.hidden) {
      this.audio.start();
      this.loop.start();
    } else {
      this.audio.stop();
      this.loop.stop();
    }
  }

  _openGarage() {
    this._garageFrom = this.state;
    this._setState('garage');
  }

  _restartDrive() {
    this.drive.restart();
    this.view.restart();
    this._crashedFor = 0;
    this._alpha = 1;
    this.toasts.clear();
    this.dashboard.refresh();
  }

  _restart() {
    this._restartDrive();
    this._setState('driving');
    this._syncSettings();
    this._redraw();
    this.toasts.message('Highway Drive Restarted', 1.4);
  }

  // --- Running ------------------------------------------------------------------------------

  _step(dt) {
    this.drive.step(dt);
    if (this.state !== 'crashed') return;
    this._crashedFor += dt;
    if (this._crashedFor >= CRASH_SCREEN_DELAY) this.crashMenu.open();
    if (this._crashedFor >= CRASH_SCENE_SECONDS) this._updateRunning();
  }

  _frame(elapsed, alpha) {
    const dt = Math.min(elapsed, MAX_VISUAL_SECONDS);
    const { drive, economy, view } = this;
    if (this.state === 'driving') view.quality.reportFrame(elapsed);
    this._alpha = alpha;
    this._draw(dt);
    const throttle = drive.assist.mode === 'cruise' ? Math.max(drive.input.throttle, 0.25) : drive.input.throttle;
    const scene = this._audioScene;
    scene.throttle = throttle;
    scene.raining = drive.weather.precip === 'rain';
    scene.inTunnel = drive.zone.inTunnel;
    scene.inCity = drive.zone.zone === 'city';
    this.audio.update(dt, drive.player, scene);

    if (this._hintLeft > 0) {
      this._hintLeft -= dt;
      if (this._hintLeft <= 0) byId('controls-hint').classList.add('faded');
    }
    this._sinceSave += dt;
    if (this._sinceSave >= AUTOSAVE_SECONDS) {
      this._sinceSave = 0;
      economy.saveIfChanged();
    }
  }

  _draw(dt) {
    const { dashboard, economy, view } = this;
    const inside = economy.settings.camera === CAMERA_INTERIOR;
    dashboard.update(dt);
    this._drawOptions.cameraMode = economy.settings.camera;
    this._drawOptions.seat = economy.getSeatConfig();
    view.draw(dt, this._alpha, dashboard, this._drawOptions);
    this._hudOptions.inside = inside;
    this._hudOptions.mirror = this._showsHudMirror;
    this.hud.update(dt, dashboard, this._hudOptions);
  }

  /** Draws one frame while nothing is running, after something on screen changed. */
  _redraw() {
    this.dashboard.refresh();
    this._draw(0);
  }

  _resize() {
    const canvas = byId('game-canvas');
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.view.resize(clientWidth, clientHeight, this._usesTouch ? TOUCH_LIFT : 0);
    this._placeMirror();
  }

  get _showsHudMirror() {
    const { camera, mirror } = this.economy.settings;
    return mirror && camera !== CAMERA_INTERIOR;
  }

  _placeMirror() {
    const frame = byId('hud-rear-mirror');
    frame.classList.toggle('hidden', !this._showsHudMirror);
    if (!this._showsHudMirror) {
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

  _buildInterface() {
    const { economy, view } = this;
    this._drawOptions = {};
    this._hudOptions = { inside: false, mirror: true, status: '' };
    this._audioScene = {};
    this._usesTouch = false;

    this.pauseMenu = new Modal(byId('modal-pause'));
    this.garageMenu = new Modal(byId('modal-garage'));
    this.crashMenu = new Modal(byId('modal-crash'));
    this.pauseTabs = setUpTabs('.pause-tab-btn', 'data-pause-tab');
    this.drawer = new SetupDrawer();
    this.settingsPanels = new SettingsPanels({
      setCamera: (index) => this._setCamera(index),
      setTransmission: (mode) => this._setTransmission(mode),
      setWeather: (index) => this._setWeather(index),
      setAssist: (mode) => this.drive.assist.setMode(mode, this.drive.radar.limitKmh),
      adjustAssist: (delta) => this.drive.assist.adjust(delta, this.drive.radar.limitKmh),
      toggle: (setting) => this._toggle(setting),
      setSeat: (changes) => this._setSeat(changes),
      resetSeat: () => this._resetSeat()
    });
    this.garage = new Garage(economy, {
      getDamage: () => (this.drive.player.crashed ? 0 : this.drive.player.damage),
      repair: () => {
        this.drive.player.damage = 0;
        this.toasts.message('Vehicle Repaired (100%)', 1.5);
      },
      carChanged: (message) => {
        this._changeCar();
        this.toasts.message(message, 1.5);
      },
      upgraded: (message) => {
        this.drive.player.applyCarSpecs(economy.getActiveCarSpecs());
        this.toasts.message(message, 1.4);
      },
      painted: (hex) => {
        view.setPaint(hex);
        this._redraw();
      },
      styled: (message) => {
        view.setCar(economy.getActiveCarSpecs());
        this._redraw();
        this.toasts.message(message, 1.1);
      }
    });

    const handlers = { press: (id) => this._press(id), release: (id) => this._release(id) };
    this.keyboard = new Keyboard(economy.settings.bindings, handlers);
    this.gamepad = new Gamepad({
      inMenu: () => this.state !== 'driving',
      drive: (steer, throttle, brake) => this._readPad(steer, throttle, brake),
      press: (id) => this._press(id),
      release: (id) => this._release(id),
      menu: (id) => this._pressMenu(id)
    });
    this.feedback.gamepad = this.gamepad;
    this.touch = new TouchControls(byId('touch-controls'), {
      ...handlers,
      steer: (amount) => {
        this._touchSteer = amount;
        this._updateSteer();
      }
    });
    this.keySettings = new KeySettings(economy.settings.bindings, this.keyboard, (bindings) => {
      economy.changeSetting('bindings', bindings);
      this.keyboard.setBindings(bindings);
    });
    this.radio = new Radio(this._storage, ({ title, playing }) => {
      this.dashboard.radioTitle = title;
      this.dashboard.radioPlaying = playing;
    });

    this._bindButtons();
    this._showCarName();
    this._syncSettings();
  }

  _bindButtons() {
    const onClick = (id, action) => byId(id).addEventListener('click', action);
    onClick('btn-pause', () => this._setState('paused'));
    onClick('btn-open-garage', () => this._openGarage());
    onClick('btn-radio', () => this.radio.toggle());
    onClick('btn-lock-calc', () => this._lock());
    onClick('btn-restart', () => this._restart());
    onClick('btn-drive-setup', () => this.drawer.toggle(!this.drawer.isOpen));
    onClick('btn-close-setup', () => this.drawer.toggle(false));

    const { assist, radar } = this.drive;
    onClick('btn-assist-dec', () => assist.adjust(-5, radar.limitKmh));
    onClick('btn-assist-inc', () => assist.adjust(5, radar.limitKmh));
    onClick('btn-assist-mode', () => assist.setMode(assist.mode === 'cruise' ? 'limit' : 'cruise', radar.limitKmh));
    onClick('btn-assist-off', () => assist.turnOff());
    onClick('hud-unit', () => this._toggle('units'));
    onClick('analog-unit', () => this._toggle('units'));

    onClick('btn-close-garage', () => this._setState(this._garageFrom));
    onClick('btn-resume', () => this._setState('driving'));
    onClick('btn-pause-garage', () => this._openGarage());
    onClick('btn-pause-restart', () => this._restart());
    onClick('btn-pause-calc', () => this._lock());
    onClick('btn-crash-restart', () => this._restart());
    onClick('btn-crash-garage', () => this._openGarage());
    onClick('btn-crash-calc', () => this._lock());
    onClick('btn-crash-drive-truck', () => {
      this.economy.selectCar(SECRET_TRUCK_ID);
      this._changeCar();
      this._restart();
      this.toasts.message('Driving Colossus 18-Wheeler!', 2);
    });

    // A HUD button that was clicked must not keep the keyboard, or Enter would press it again
    this.hud.root.addEventListener('click', ({ detail, target }) => {
      const button = target.closest('button');
      if (detail > 0 && button) button.blur();
    });
    this.hud.root.addEventListener('change', ({ target }) => {
      if (target.type === 'range') target.blur();
    });
  }

  _bindPage() {
    window.addEventListener('blur', () => {
      this._releaseControls();
      // Clicking the radio's video also takes focus away from the page, but the player is still here
      setTimeout(() => {
        if (this.state === 'driving' && !document.hasFocus()) this._setState('paused');
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.economy.saveIfChanged();
      if (document.hidden && this.state === 'driving') this._setState('paused');
      this._updateRunning();
      if (!document.hidden && !this.loop.running) this._redraw();
    });
    window.addEventListener('pagehide', () => this.economy.save());

    new ResizeObserver(() => {
      this._resize();
      this._redraw();
    }).observe(byId('game-canvas'));
    this._watchPixelRatio();

    // Browsers may refuse sound until the page is tapped, for example if the game took a while to load
    const wakeAudio = () => {
      if (this.loop.running) this.audio.start();
    };
    window.addEventListener('pointerup', wakeAudio);
    window.addEventListener('keydown', wakeAudio);

    if (window.matchMedia('(pointer: coarse)').matches) this._setTouch(true);
    window.addEventListener('pointerdown', ({ pointerType }) => {
      if (pointerType === 'touch') this._setTouch(true);
    }, { capture: true });
    // Safari zooms on a pinch even where the page asks it not to
    document.addEventListener('gesturestart', (event) => event.preventDefault());
  }

  /** Follows the window to a screen with another pixel density, and zooming. */
  _watchPixelRatio() {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
      this.view.quality.refreshPixelRatio();
      this._redraw();
      this._watchPixelRatio();
    }, { once: true });
  }

  _setTouch(on) {
    if (on === this._usesTouch) return;
    this._usesTouch = on;
    document.documentElement.classList.toggle('touch', on);
    this._resize();
    if (!this.loop.running) this._redraw();
  }

  _releaseControls() {
    this.keyboard.releaseAll();
    this.touch.releaseAll();
    this.gamepad.releaseAll();
    this._padSteer = 0;
    this._padThrottle = 0;
    this._padBrake = 0;
    this.drive.releaseControls();
    this.audio.setHorn(false);
  }

  _updateSteer() {
    this.drive.input.steer = this._keySteer || this._touchSteer || this._padSteer;
  }

  _updatePedals() {
    const held = (id) => (this._holds.get(id) > 0 ? 1 : 0);
    this.drive.input.throttle = Math.max(held('throttle'), this._padThrottle);
    this.drive.input.brake = Math.max(held('brake'), this._padBrake);
  }

  _readPad(steer, throttle, brake) {
    this._padSteer = steer;
    this._padThrottle = throttle;
    this._padBrake = brake;
    this._updateSteer();
    this._updatePedals();
  }

  /** Gamepad buttons while a menu is open. */
  _pressMenu(id) {
    const menu = { paused: this.pauseMenu, garage: this.garageMenu, crashed: this.crashMenu }[this.state];
    if (!menu) return;
    if (id === 'accept') {
      if (menu.element.contains(document.activeElement)) document.activeElement.click();
    } else if (id === 'back' || id === 'pause') {
      this._pressPause();
    } else if (id === 'garage') {
      this._press('garage');
    } else {
      menu.moveFocus(id);
    }
  }

  /** @returns {boolean} whether the control did something */
  _press(id) {
    const { state } = this;
    if (state === 'locked') return false;
    switch (id) {
      case 'calculator':
        this._lock();
        return true;
      case 'garage':
        if (state === 'garage') this._setState(this._garageFrom);
        else this._openGarage();
        return true;
      case 'pause':
        this._pressPause();
        return true;
      case 'mute':
        this._toggle('mute');
        return true;
      case 'restart':
        if (state === 'garage') return false;
        this._restart();
        return true;
      default:
    }
    if (state === 'driving') return this._pressDriving(id);
    return state === 'paused' && this._pressSetting(id);
  }

  _pressPause() {
    if (this.state === 'garage') this._setState(this._garageFrom);
    else if (this.state === 'paused') this._setState('driving');
    else if (this.drawer.isOpen) this.drawer.toggle(false);
    else if (this.state === 'driving') this._setState('paused');
  }

  /** Controls that change a setting. They also work in the pause menu, where the setting is shown. */
  _pressSetting(id) {
    const { settings } = this.economy;
    switch (id) {
      case 'camera':
        this._setCamera((settings.camera + 1) % CAMERA_NAMES.length);
        return true;
      case 'transmission': {
        const next = TRANSMISSION_MODES.indexOf(this.economy.getTransmission()) + 1;
        this._setTransmission(TRANSMISSION_MODES[next % TRANSMISSION_MODES.length]);
        return true;
      }
      case 'weather':
        this._setWeather((settings.weather + 1) % WEATHER_PRESETS.length);
        return true;
      case 'gauges':
      case 'mirror':
        this._toggle(id);
        return true;
      case 'seatReset':
        if (settings.camera !== CAMERA_INTERIOR) return false;
        this._resetSeat();
        return true;
      default:
        return false;
    }
  }

  _pressDriving(id) {
    const { drive } = this;
    const { input, assist, radar, player } = drive;
    this._holds.set(id, (this._holds.get(id) || 0) + 1);
    switch (id) {
      case 'throttle':
      case 'brake':
        this._updatePedals();
        break;
      case 'left':
      case 'right':
        this._steerByKeys();
        break;
      case 'clutch':
        input.clutch = true;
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
          const how = this._usesTouch ? 'open Setup' : `press [${keyName(this.economy.settings.bindings.transmission)}]`;
          this.toasts.message(`Auto mode — ${how} for SEMI or MANUAL`, 1.6);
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
        this.toasts.message(`Wipers: ${mode}`, 1.1);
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
        return this._pressSetting(id);
    }
    return true;
  }

  /** A control can be held by a key and a finger at once; it ends when both have let go. */
  _release(id) {
    const holds = Math.max(0, (this._holds.get(id) || 0) - 1);
    this._holds.set(id, holds);
    if (holds > 0) return;
    const { input } = this.drive;
    switch (id) {
      case 'throttle':
      case 'brake':
        this._updatePedals();
        break;
      case 'left':
      case 'right':
        this._steerByKeys();
        break;
      case 'clutch':
        input.clutch = false;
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

  _steerByKeys() {
    const held = (id) => (this._holds.get(id) > 0 ? 1 : 0);
    this._keySteer = held('right') - held('left');
    this._updateSteer();
  }

  // --- Settings -----------------------------------------------------------------------------

  _changed(message) {
    this._syncSettings();
    this.toasts.message(message, 1.3);
    if (!this.loop.running) this._redraw();
  }

  _setCamera(index) {
    this.economy.changeSetting('camera', index);
    this.view.snapCamera();
    this._placeMirror();
    this._changed(`Camera: ${CAMERA_NAMES[index]}`);
  }

  _setTransmission(mode) {
    this.drive.setTransmission(mode);
    this._changed(`Transmission: ${mode}`);
  }

  _applyWeather(index) {
    this.view.setWeather(index);
    this.drive.setWeather(this.view.env.weather);
  }

  _setWeather(index) {
    this.economy.changeSetting('weather', index);
    this._applyWeather(index);
    this._changed(`Weather: ${this.drive.weather.name}`);
  }

  _toggle(name) {
    const { economy } = this;
    const { settings } = economy;
    switch (name) {
      case 'gauges':
        this._changed(`Gauges: ${economy.toggleGaugeStyle() === 'analog' ? 'Analog' : 'Digital'}`);
        break;
      case 'units':
        economy.changeSetting('metric', !settings.metric);
        this._changed(`Units: ${settings.metric ? 'KM/H' : 'MPH'}`);
        break;
      case 'mirror':
        economy.changeSetting('mirror', !settings.mirror);
        this._placeMirror();
        this._changed(`Rearview Mirror: ${settings.mirror ? 'On' : 'Off'}`);
        break;
      case 'mute':
        economy.changeSetting('muted', !settings.muted);
        this.audio.setMuted(settings.muted);
        this._changed(settings.muted ? 'Sound Muted' : 'Sound On');
        break;
      case 'quality':
        economy.changeSetting('quality', QUALITY_MODES[(QUALITY_MODES.indexOf(settings.quality) + 1) % QUALITY_MODES.length]);
        this.view.quality.setMode(settings.quality);
        this._changed(`Graphics: ${this.view.quality.label}`);
        break;
      default:
    }
  }

  _setSeat(changes) {
    this.economy.setSeatConfig(changes);
    if (this.state === 'driving' && this.economy.settings.camera !== CAMERA_INTERIOR) this._setCamera(CAMERA_INTERIOR);
    this.view.snapCamera();
    this._syncSettings();
    if (!this.loop.running) this._redraw();
  }

  _resetSeat() {
    this.economy.resetSeatConfig();
    this.view.snapCamera();
    this._changed('Interior Seat Reset');
  }

  _syncSettings() {
    const { drive, economy, view } = this;
    const { settings } = economy;
    const transmission = economy.getTransmission();
    this._hudOptions.status = `${CAMERA_NAMES[settings.camera]} · ${transmission} · ${drive.weather.name}`;
    const analog = economy.getGaugeStyle() === 'analog';
    const { classList } = document.documentElement;
    classList.toggle('manual', transmission === 'MANUAL');
    classList.toggle('automatic', transmission === 'AUTO');
    classList.toggle('analog', analog);
    this.settingsPanels.sync({
      camera: settings.camera,
      transmission,
      weather: settings.weather,
      assist: drive.assist,
      metric: settings.metric,
      analog,
      mirror: settings.mirror,
      muted: settings.muted,
      quality: view.quality.label,
      seat: economy.getSeatConfig()
    });
  }

  // --- Car and menus ------------------------------------------------------------------------

  _changeCar() {
    this.drive.changeCar();
    this.view.setCar(this.economy.getActiveCarSpecs());
    this._showCarName();
    this._redraw();
  }

  _showCarName() {
    this.audio.setEngineTone(this.drive.player.engineTone);
    this.hud.carName.text(this.economy.getActiveCarSpecs().name);
  }

  _fillPauseMenu() {
    const { economy } = this;
    const { player } = this.drive;
    const distance = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('pause-stats-line').textContent = `${distance} driven · ${formatMoney(economy.sessionEarned)} earned`;
    byId('pause-stat-dist').textContent = distance;
    byId('pause-stat-bank').textContent = formatMoney(economy.getBank());
    byId('pause-stat-passes').textContent = String(economy.cleanPasses);
    byId('pause-stat-top-speed').textContent = formatSpeed(player.topSpeedKmh, economy.settings.metric);
    byId('pause-stat-cities').textContent = String(economy.getCitiesVisited());
    this.pauseTabs.selectFirst();
  }

  _showCrash(unlockedCar) {
    const { economy } = this;
    const { player } = this.drive;
    this._crashedFor = 0;
    economy.save();
    byId('crash-reason').textContent = player.lastCrashReason || 'Vehicle disabled in traffic collision';
    byId('crash-distance').textContent = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('crash-top-speed').textContent = formatSpeed(player.topSpeedKmh, economy.settings.metric);
    byId('crash-earned').textContent = formatMoney(economy.sessionEarned);
    byId('crash-streak-banner').classList.toggle('hidden', !unlockedCar);
    byId('btn-crash-drive-truck').classList.toggle('hidden', !unlockedCar);
    this._setState('crashed');
  }
}

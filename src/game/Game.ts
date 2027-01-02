import { GameAudio, type AudioScene } from '../audio/audio';
import { HEARD_WITHIN, type CarAround } from '../audio/TrafficSound';
import { GameLoop } from '../core/loop';
import { smoothstep } from '../core/math';
import { SECRET_TRUCK_ID, type CarDef } from '../data/cars';
import { CHANGE_SECONDS, WEATHER_PRESETS, WeatherCycle } from '../data/weather';
import { Gamepad } from '../input/Gamepad';
import { DRIVE_MODES, DRIVE_MODE_TUNING, type DriveMode } from '../data/driveModes';
import { Keyboard } from '../input/Keyboard';
import { LookControls } from '../input/LookControls';
import { PhotoBar } from '../ui/PhotoBar';
import { TouchControls } from '../input/TouchControls';
import { keyName } from '../input/actions';
import { LIVE, TRAFFIC_LEVELS } from '../sim/flow';
import { LiveTraffic } from './LiveTraffic';
import { readD100, type D100Map } from '../sim/d100';
import type { RoadChoice } from '../save/saveData';
import { Connection, serverAddress, type Link } from '../online/Connection';
import type { DriverInfo, RoomConfig, ToGame } from '../online/protocol';
import { Session } from '../online/Session';
import { CAMERA_INTERIOR, CAMERA_NAMES } from '../render/CameraRig';
import { View, type DrawOptions } from '../render/View';
import { loadFullModel } from '../vehicles/models';
import { QUALITY_MODES, SaveFile, TRANSMISSION_MODES, browserStorage, type SeatConfig } from '../save/saveData';
import { makeDefaultTouch, type TouchSettings } from '../save/touch';
import type { CheckPhase } from '../sim/policeStop';
import { Drive } from '../sim/Drive';
import { HighwayEconomy, LOANER_ID } from '../sim/economy';
import { LANE_CENTERS } from '../sim/traffic';
import type { TransmissionMode } from '../sim/types';
import { Dashboard } from '../ui/Dashboard';
import { Garage } from '../ui/Garage';
import { Hud, type HudOptions } from '../ui/Hud';
import { FightHud } from '../ui/FightHud';
import { KeySettings } from '../ui/KeySettings';
import { FrameRate } from '../ui/FrameRate';
import { Minimap } from '../ui/Minimap';
import { Modal } from '../ui/Modal';
import { RoomHud, Rooms } from '../ui/Rooms';
import { SettingsPanels, SetupDrawer, type Toggle } from '../ui/SettingsPanels';
import { Toasts } from '../ui/Toasts';
import { TouchPanel } from '../ui/TouchPanel';
import { byId, setUpTabs } from '../ui/dom';
import { loadFonts } from '../ui/fonts';
import { formatDistance, formatMoney, formatSpeed } from '../ui/format';
import { Feedback } from './Feedback';

const AUTOSAVE_SECONDS = 5;
/** How long the weather of a room takes to change, and how soon the first change comes once a player asks for changing weather. */
const ROOM_WEATHER_SECONDS = 20, FIRST_CHANGE_SECONDS = 20;
/** After a crash the road stays alive this long, then everything rests until the player chooses. */
const CRASH_SCENE_SECONDS = 6;
/** The crash plays out before its screen covers it. */
const CRASH_SCREEN_DELAY = 1.3;
const HINT_SECONDS = 7;
/** How long it takes until the picture is dark when the player changes cars on the road. */
const SWAP_SECONDS = 0.4;
/** How long the car has to stand next to another one until the driver can be called, and how often a keyboard player is told so. */
const RIVAL_SECONDS = 1.2, CALLS_NAMED = 3;
/** On touch screens the picture moves up by this share, so the car is not behind the controls. */
const TOUCH_LIFT = 0.1;
const MAX_VISUAL_SECONDS = 0.1;
const GEARBOX_NAMES: Record<TransmissionMode, string> = { AUTO: 'automatic', SEMI: 'paddles', MANUAL: 'manual' };

type State = 'loading' | 'driving' | 'fight' | 'paused' | 'photo' | 'garage' | 'rooms' | 'crashed';

/**
 * The game around the drive. It is always in exactly one state:
 *
 *   loading   not to be seen yet
 *   driving
 *   fight     out of the car, in a fight beside the road
 *   paused    pause menu open
 *   garage    garage open; closing it goes back to where it was opened from
 *   rooms     online rooms open; closing them goes back to where they were opened from
 *   crashed   crash screen open
 */
export class Game {
  readonly economy: HighwayEconomy;
  readonly view: View;
  drive: Drive;
  state: State = 'loading';
  /** Whether the page was tapped or a key pressed. */
  private touched = false;
  private garageFrom: State = 'driving';
  private roomsFrom: State = 'driving';
  private readonly storage = browserStorage();
  private audio: GameAudio;
  private toasts: Toasts;
  private hud: Hud;
  private fightHud: FightHud;
  private feedback: Feedback;
  private dashboard: Dashboard;
  private loop: GameLoop;
  private pauseMenu: Modal;
  private garageMenu: Modal;
  private crashMenu: Modal;
  private roomsMenu: Modal;
  private rooms: Rooms;
  private roomHud: RoomHud;
  private line: Connection;
  /** Lets the player back into their seat in a room after the connection was lost. */
  private readonly token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  /** The stay in an online room, or null when driving alone. */
  private session: Session | null = null;
  /** How to get back in after the connection was lost. */
  private entry: { id: string; password: string; car: string | null } | null = null;
  /** What the player had chosen before a room decided. */
  private before: { camera: number } | null = null;
  private drawer: SetupDrawer;
  private settingsPanels: SettingsPanels;
  private garage: Garage;
  private keyboard: Keyboard;
  private gamepad: Gamepad;
  private touch: TouchControls;
  private touchPanel: TouchPanel;
  private look: LookControls;
  private photoLook: LookControls;
  private photoBar: PhotoBar;
  /** Whether another weather was chosen for a picture. */
  private photoWeather = false;
  private minimap: Minimap;
  private frameRate = new FrameRate();
  /** Milliseconds spent on the steps since the last frame. */
  private stepMs = 0;
  private keySettings: KeySettings;

  private alpha = 1;
  private crashedFor = 0;
  private sinceSave = 0;
  private hintLeft = HINT_SECONDS;
  /** The car on the road is not the one the player chose in the garage yet. */
  private carIsOld = false;
  private usesTouch = false;
  /** Whether the last thing pressed was on a gamepad. */
  private usesPad = false;
  private editsTouch = false;
  private keySteer = 0;
  private touchSteer = 0;
  private padSteer = 0;
  private padThrottle = 0;
  private padBrake = 0;
  /** How long the car stands next to somebody to fight, and how often a key was named for that already. */
  private rivalFor = 0;
  private callsShown = 0;
  private readonly holds = new Map<string, number>();
  private readonly cycle = new WeatherCycle();
  private readonly live = new LiveTraffic(() => {
    this.followLive();
    this.syncSettings();
  });
  private readonly drawOptions: DrawOptions;
  private readonly map: D100Map | null;
  /** The drive reached the end of the road, and starts over once this step is done. */
  private readonly hudOptions: HudOptions = { inside: false, mirror: true, status: '', tip: '', out: '', loan: '' };
  /** The player gets into another car while the picture is dark: for how many seconds already, and whether they have. */
  private swap: { t: number; done: boolean } | null = null;
  private readonly audioScene: AudioScene = { throttle: 0, raining: false, inTunnel: false, inCity: false, inside: false, turned: 0, around: () => this.carsAround() };

  /** @throws when the browser cannot show 3D graphics */
  constructor() {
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
    await loadFullModel(this.economy.getActiveCarSpecs().archetype);
    this.view.setCar(this.economy.getActiveCarSpecs());
    this.view.setGarageCar(this.economy.getActiveCarSpecs());
    yield 0.82;
    yield* part(this.view.warmUp(), 0.82, 0.97, 25);
    this.restartDrive();
    this.bindPage();
    setInterval(() => {
      if (this.conditions.traffic !== LIVE) return;
      this.followLive();
      this.syncSettings();
    }, 60000);
    this.resize();
    yield 0.98;
    this._redraw();
    yield 1;
  }

  private buildDrive() {
    const { economy, view } = this;
    this.audio = new GameAudio({ muted: economy.settings.muted });
    this.toasts = new Toasts();
    this.hud = new Hud((gear) => {
      if (this.state !== 'driving') return false;
      const moved = this.drive.player.gear !== gear && this.drive.putInGear(gear);
      if (moved && this.usesTouch && this.economy.settings.touch.vibration) navigator.vibrate?.(12);
      return moved;
    });
    this.feedback = new Feedback({
      audio: this.audio,
      toasts: this.toasts,
      view,
      hud: this.hud,
      isMetric: () => economy.settings.metric,
      clutchName: () => (this.usesTouch ? 'the clutch' : `${keyName(economy.settings.bindings.clutch)} (clutch)`),
      onCrash: ({ unlockedCar }) => this.showCrash(unlockedCar),
      onAssist: () => this.syncSettings(),
      onFight: (foe) => {
        if (foe) this.fightHud.open(foe);
        this.setState('driving');
      },
      onPolice: () => this.fightHud.warn(),
      onCar: (taken) => {
        // After a fight the picture is dark already
        if (taken) this.changeCar();
        else if (!economy.lent) this.swap = { t: 0, done: false };
      },
      buzz: (milliseconds) => {
        if (this.usesTouch && economy.settings.touch.vibration) navigator.vibrate?.(milliseconds);
      }
    });
    this.drive = new Drive(view.route, view.features, economy, this.feedback);
    this.drive.player.stall();
    this.drive.fights = view.people.exist;
    this.drive.trafficLevel = economy.settings.traffic;
    this.applyWeather(economy.settings.weather);
    this.cycle.start(economy.settings.weather);
    view.setDrive(this.drive);
    view.onKnock = (speed) => this.audio.playCone(speed);
    this.dashboard = new Dashboard(this.drive, economy);
    this.minimap = new Minimap(view.world);
    this.minimap.visible = economy.settings.minimap;
    this.frameRate.visible = economy.settings.frameRate;
    this.loop = new GameLoop({ step: (dt) => this.step(dt), frame: (dt, alpha) => this.frame(dt, alpha) });
  }

  // --- States -------------------------------------------------------------------------------

  /** Shows the game, once it is built. */
  open() {
    this.setState('driving');
  }

  private setState(next: State) {
    // Whatever goes on does so with the fight, if there is one
    if (next === 'driving' && this.drive.fight) next = 'fight';
    if (next === this.state) return;
    this.editTouch(false);
    const before = this.state;
    this.state = next;
    document.documentElement.dataset.state = next;
    byId('game').inert = false;
    this.releaseControls();
    this.keyboard.fights = next === 'fight';
    this.keySettings.cancel();
    if (next !== 'driving') this.drawer.toggle(false);
    if (next === 'paused') this.fillPauseMenu();
    if (next === 'garage') this.enterGarage();
    if (before === 'garage') this.leaveGarage();
    if (next === 'rooms') this.enterRooms();
    if (next === 'photo') this.enterPhoto();
    if (before === 'photo') this.leavePhoto();
    if (before === 'rooms' && !this.session) this.line.close();
    if (this.session && this.isAway()) this.session.stepAway();

    this.hud.setActive(next === 'driving');
    const modals: Partial<Record<State, Modal>> = { paused: this.pauseMenu, garage: this.garageMenu, rooms: this.roomsMenu, crashed: this.crashMenu };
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
    const live = this.state === 'driving' || this.state === 'fight' || settling;
    if (live && !document.hidden) this.startAudio();
    else this.audio.stop();
    if ((live || this.state === 'garage' || this.state === 'photo') && !document.hidden) this.loop.start();
    else this.loop.stop();
  }

  /** Browsers refuse sound until the page was tapped or a key was pressed. Until then there is nothing to start. */
  private startAudio() {
    if (navigator.userActivation ? navigator.userActivation.hasBeenActive : this.touched) this.audio.start();
  }

  private wakeAudio() {
    this.touched = true;
    if (this.loop.running) this.startAudio();
    if (this.usesTouch) this.touch.wake();
  }

  /** The road stands still, and the camera goes round the car. */
  private enterPhoto() {
    this.view.setPhotos(true);
    this.photoBar.open(WEATHER_PRESETS.findIndex(({ id }) => id === this.view.weather.id));
    this.photoWeather = false;
  }

  private leavePhoto() {
    this.photoLook.releaseAll();
    this.view.setPhotos(false);
    // The weather was only for the picture
    if (this.photoWeather) this.applyWeather(this.conditions.weather);
    this._redraw();
  }

  /** @returns whether there is a picture now */
  private async savePhoto() {
    const photo = await this.view.takePhoto(() => this.drawPhoto());
    if (!photo) return false;
    const name = `istanbul-drive-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`;
    const file = new File([photo], name, { type: photo.type });
    // On a phone the picture goes to the gallery this way
    if (this.usesTouch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return true;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return false;
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 20000);
    return true;
  }

  private drawPhoto() {
    const { economy, view } = this;
    this.drawOptions.cameraMode = 0;
    this.drawOptions.seat = economy.getSeatConfig();
    this.drawOptions.motionBlur = false;
    view.draw(0, this.alpha, this.dashboard, this.drawOptions);
  }

  /** Brings the garage on screen, with the car between its menus. */
  private enterGarage() {
    this.view.setGarage(true);
    this.garage.open();
    this.frameGarage();
  }

  private leaveGarage() {
    this.view.setGarage(false);
    if (this.carIsOld) {
      if (this.session) this.changeCar();
      else this.view.setCar(this.economy.getActiveCarSpecs());
    }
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
    if (this.state === 'rooms') this.setState(this.roomsFrom);
    this.garageFrom = this.state;
    this.setState('garage');
  }

  private restartDrive() {
    this.followLive();
    const room = this.session?.room;
    this.drive.roomRadars = room ? room.seed ?? 0 : null;
    this.drive.restart();
    if (this.session) {
      // Not everyone in the same place
      this.drive.player.d = LANE_CENTERS[this.session.you % 4];
      this.session.restarted();
    }
    this.view.restart();
    this.crashedFor = 0;
    this.alpha = 1;
    this.toasts.clear();
    const { tollAtStart } = this.drive;
    if (tollAtStart?.paid) this.toasts.fine(`Toll for the O-7 −${formatMoney(tollAtStart.paid)}`);
    else if (this.tollSoFar) this.toasts.message(this.tollSoFar, 2.6);
    this.dashboard.refresh();
  }

  /** For whoever starts on the toll road, which is no way around the toll. */
  private get tollSoFar() {
    const { tollAtStart } = this.drive;
    return tollAtStart && tollAtStart.paid === null ? `Toll up to here ${formatMoney(tollAtStart.due)}, you pay when you leave` : '';
  }

  /** Puts the chosen road under the car. The drive has to start over afterwards. */
  private chooseRoad() {
    const { road, start } = this.conditions;
    const from = road === 'D100' ? this.placeOf(start) : null;
    this.view.route.useMap(from && from.map, from ? from.map.startFrom(from.place) : 0);
  }

  /** Which of the real roads a place to start from is on, and its number there: first come those on the D-100, then those on the motorway. */
  private placeOf(start: number): { map: D100Map; place: number } | null {
    const { map } = this;
    if (!map) return null;
    const count = map.places.length, next = map.partner;
    return start >= count && next ? { map: next, place: Math.min(start - count, next.places.length - 1) } : { map, place: start < count ? start : 0 };
  }

  private placeNames() {
    const { map } = this;
    return [...map?.places.map(({ name }) => name) ?? [], ...map?.partner?.places.map(({ name }) => `${name} (O-7)`) ?? []];
  }

  /** What a room decides for everyone in it, or the player's own choice. */
  private get conditions() {
    return this.session?.room ?? this.economy.settings;
  }

  /** @returns whether the player is in a room, which decides this */
  private roomDecides() {
    if (this.session) this.changed('The room decides that');
    return this.session !== null;
  }

  private setTraffic(level: number) {
    if (this.roomDecides()) return;
    this.economy.changeSetting('traffic', level);
    this.drive.trafficLevel = level;
    this.followLive();
    this.changed(level === LIVE ? this.live.now.text : `${TRAFFIC_LEVELS[level]} traffic`);
  }

  /** Keeps the traffic as busy as the real road is, if the player asked for that. */
  private followLive() {
    if (this.conditions.traffic !== LIVE) return;
    this.live.refresh();
    this.drive.liveIndex = this.live.now.index;
  }

  private setRoad(road: RoadChoice, start: number) {
    if (this.roomDecides()) return;
    this.economy.changeSetting('road', road);
    this.economy.changeSetting('start', start);
    this.chooseRoad();
    const from = this.view.route.map && this.placeOf(start);
    this.restart(from ? `${from.map.motorway ? 'O-7' : 'D-100'} from ${from.map.places[from.place].name}` : 'Coast highway');
  }

  private restart(message = '') {
    const { map } = this.view.route;
    const { player } = this.drive;
    if (this.session) {
      const { start } = this.session.room, from = map && this.placeOf(start);
      // A wreck on the other road than the one that everybody starts on stays there
      if (!player.crashed && from && from.map !== map) this.view.route.useMap(from.map);
      // A wreck is cleared away where it stands: the others would be far ahead otherwise
      this.view.route.startS = player.crashed ? player.s : (from ? from.map.startFrom(from.place) : 0) + (this.session.you % 5) * 13;
      message ||= player.crashed ? 'Back on the road' : '';
    } else if (map) {
      // After a crash the drive goes on from the last place, or nobody would ever see the end of this road
      let to = this.placeOf(this.economy.settings.start)!;
      if (player.crashed) {
        const last = map.nextPlace(player.s) - 1;
        if (map !== to.map || last > to.place) to = { map, place: last };
        message ||= `Back to ${map.places[to.place]?.name ?? 'the link road'}`;
      }
      if (to.map !== map) this.view.route.useMap(to.map);
      this.view.route.startS = to.map.startFrom(to.place);
    }
    this.restartDrive();
    this.setState('driving');
    this.syncSettings();
    this._redraw();
    const { tollSoFar } = this;
    this.toasts.message([message || 'Back at the start', tollSoFar].filter(Boolean).join('. '), tollSoFar ? 3.4 : 1.8);
  }

  // --- Running ------------------------------------------------------------------------------

  private step(dt: number) {
    if (this.state === 'garage' || this.state === 'photo') return;
    if (this.usesTouch && this.economy.settings.touch.autoGas) this.updatePedals();
    const began = performance.now();
    this.session?.before(dt);
    this.drive.step(dt);
    this.session?.after(dt);
    this.stepMs += performance.now() - began;
    if (this.state === 'driving') this.letDayGoBy(dt);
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
    if (this.state === 'photo') {
      this.drawPhoto();
      return;
    }
    if (this.state === 'driving' || this.state === 'fight') view.quality.reportFrame(elapsed);
    this.alpha = alpha;
    const began = performance.now();
    this.draw(dt);
    this.frameRate.update(elapsed, performance.now() - began + this.stepMs, view.canvas, view.quality.tier.name);
    this.stepMs = 0;
    const throttle = drive.assist.mode === 'cruise' ? Math.max(drive.input.throttle, 0.25) : drive.input.throttle;
    const scene = this.audioScene;
    scene.throttle = throttle;
    scene.raining = drive.weather.precip === 'rain';
    scene.inTunnel = drive.zone.inTunnel;
    scene.inCity = drive.zone.zone === 'city';
    scene.inside = economy.settings.camera === CAMERA_INTERIOR && !drive.fight;
    scene.turned = view.rig.turned;
    this.audio.update(dt, drive.player, scene);
    const { overhead } = view.world.planes;
    if (overhead > 0) this.audio.playPlane(overhead * (scene.inTunnel ? 0.12 : scene.inside ? 0.6 : 1));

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

  /** The cars that may be heard: traffic, the other direction, and other players. */
  private* carsAround(): Generator<CarAround> {
    const { player } = this.drive;
    for (const { s, d, ...car } of this.view.carsAround(player.s, HEARD_WITHIN)) yield { ...car, ahead: s - player.s, right: d - player.d };
    for (const { here, npc, type, info } of this.session?.others.values() ?? []) {
      if (here) yield { key: npc, type, ahead: npc.s - player.s, right: npc.d - player.d, v: npc.v, accel: npc.accel, carId: info.car };
    }
  }

  /** Back in the own car: the picture goes dark for a moment. */
  private getCarBack(dt: number) {
    const { economy, swap, view } = this;
    if (!swap) return;
    swap.t += dt;
    if (!swap.done && swap.t >= SWAP_SECONDS) {
      swap.done = true;
      this.changeCar();
      this.audio.playCityChime(true);
      this.toasts.message(`The police gave you the keys back. Your ${economy.getCarDef(economy.state.activeCarId).name} is yours again`, 4);
    }
    view.blink = swap.done ? 1 - smoothstep(SWAP_SECONDS, SWAP_SECONDS * 2.2, swap.t) : smoothstep(0, SWAP_SECONDS, swap.t);
    if (swap.t > SWAP_SECONDS * 2.2) this.swap = null;
  }

  private draw(dt: number) {
    const { dashboard, economy, view } = this;
    this.getCarBack(dt);
    const inside = economy.settings.camera === CAMERA_INTERIOR;
    dashboard.update(dt);
    this.drawOptions.cameraMode = economy.settings.camera;
    this.drawOptions.seat = economy.getSeatConfig();
    this.drawOptions.motionBlur = economy.settings.motionBlur;
    view.draw(dt, this.alpha, dashboard, this.drawOptions);
    this.hudOptions.inside = inside;
    this.hudOptions.mirror = this.showsHudMirror;
    this.hudOptions.out = this.callOut(dt);
    this.hudOptions.tip = this.hudOptions.out ? '' : this.nextStep();
    const { impound } = economy.state;
    this.hudOptions.loan = impound && economy.loaner ? `Your car back in ${formatDistance(impound.metres, economy.settings.metric)}` : '';
    if (this.drive.fight) this.fightHud.update(dt, this.drive.fight);
    this.hud.update(dt, dashboard, this.hudOptions);
    this.minimap.update(dt, this.drive, view.quality.tier.shadowSize === 0);
    if (this.session) this.roomHud.update(dt, this.session, view.nameTags, this.drive.player.s);
  }

  /** Draws one frame while nothing is running, after something on screen changed. */
  _redraw() {
    if (this.state === 'garage') {
      this.view.drawGarage(0);
      return;
    }
    if (this.state === 'photo') {
      this.drawPhoto();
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
    return mirror && camera !== CAMERA_INTERIOR && (this.state === 'driving' || this.state === 'loading');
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

  // --- Online rooms -------------------------------------------------------------------------

  private buildRooms() {
    this.line = new Connection({ message: (message) => this.hear(message), link: (link) => this.linked(link) });
    this.roomHud = new RoomHud();
    this.rooms = new Rooms({
      places: this.placeNames(),
      owns: (car) => this.economy.state.ownedCars.includes(car),
      create: (room, car) => {
        this.entry = { id: '', password: room.password, car };
        this.line.send({ k: 'create', room, driver: this.driverInfo(car), token: this.token });
      },
      join: ({ id }, password, car) => {
        this.entry = { id, password, car };
        this.line.send({ k: 'join', id, password, driver: this.driverInfo(car), token: this.token });
      },
      leave: () => {
        this.line.send({ k: 'leave' });
        this.leaveRoom('');
      },
      change: (room: RoomConfig) => {
        if (this.entry) this.entry.password = room.password;
        this.line.send({ k: 'room', room });
      },
      remove: (id) => this.line.send({ k: 'remove', id }),
      driveTo: (id) => this.driveTo(id)
    }, this.storage);
    setInterval(() => {
      if (this.state === 'rooms') this.rooms.refreshSession();
    }, 2000);
  }

  private openRooms() {
    if (this.state === 'rooms') return;
    this.roomsFrom = this.state === 'garage' ? this.garageFrom : this.state;
    this.setState('rooms');
  }

  private enterRooms() {
    this.line.open();
    this.rooms.setLink(this.line.link, serverAddress() !== null);
    this.rooms.refreshSession();
  }

  private linked(link: Link) {
    this.rooms.setLink(link, serverAddress() !== null);
    if (!this.session) return;
    if (link === 'open' && this.entry) {
      const { id, password, car } = this.entry;
      this.line.send({ k: 'join', id, password, driver: this.driverInfo(car), token: this.token, room: { ...this.session.room, password } });
    } else if (link === 'off') {
      setTimeout(() => {
        if (this.session && this.line.link !== 'open') this.toasts.message('Lost the connection to the room', 2);
      }, 2500);
    }
  }

  /** Whether the others should not see the player's car. */
  private isAway() {
    const live = this.state === 'driving' || (this.state === 'crashed' && this.crashedFor < CRASH_SCENE_SECONDS);
    return !live || document.hidden;
  }

  /** How the player looks to the others. */
  private driverInfo(car: string | null = null): DriverInfo {
    const { economy } = this;
    const { color, custom } = car ? economy.getCarSpecs(car) : economy.getActiveCarSpecs();
    return { name: this.rooms.playerName, car: car ?? economy.getActiveCarSpecs().carId, color, custom };
  }

  private hear(message: ToGame) {
    const { rooms, session } = this;
    switch (message.k) {
      case 'rooms':
        rooms.setRooms(message.rooms, message.online);
        return;
      case 'joined': {
        const back = session?.room.id === message.room.id;
        if (session && back && message.again) {
          session.resume(message.room, message.drivers);
          rooms.refreshSession();
          return;
        }
        session?.close();
        this.session = new Session(this.line, this.drive, message.you, message.room, message.drivers, () => this.isAway());
        this.entry = { password: '', car: null, ...this.entry, id: message.room.id };
        this.view.others = this.session.others;
        this.roomHud.show(this.session);
        rooms.say('');
        rooms.setSession(this.session);
        if (back) this.followRoom();
        else this.enterRoom();
        return;
      }
      case 'left':
        this.leaveRoom(message.why);
        return;
      case 'no':
        rooms.say(message.why);
        if (session && this.state !== 'rooms') this.leaveRoom(message.why);
        return;
      default:
    }
    if (!session) return;
    if (message.k === 'out') this.toasts.message(`${session.others.get(message.id)?.info.name ?? 'Someone'} left`, 1.5);
    const { road, weather } = session.room;
    session.hear(message);
    if (message.k === 'in') this.toasts.message(`${message.driver.name} joined`, 1.8);
    if (message.k === 'room') {
      this.followRoom(session.room.road !== road);
      if (session.room.weather !== weather) this.changed(WEATHER_PRESETS[session.room.weather].name);
    }
    if (this.state === 'rooms' && message.k !== 's' && message.k !== 'n') rooms.refreshSession();
  }

  private enterRoom() {
    const { economy } = this;
    this.before ??= { camera: economy.settings.camera };
    const wish = this.entry?.car;
    if (wish && economy.state.ownedCars.includes(wish)) economy.selectCar(wish);
    this.drive.player.crashed = false;
    this.followRoom(true);
    this.toasts.message(`Welcome to ${this.session!.room.name}`, 2.4);
  }

  /** Drives by the rules of the room. `anew` if its road is another one. */
  private followRoom(anew = false) {
    const { drive, economy, session } = this;
    if (!session) return;
    const { room } = session;
    drive.trafficLevel = room.traffic;
    this.followLive();
    drive.grip = room.grip / 100;
    drive.fights = false;
    drive.player.damageScale = room.damage / 100;
    drive.assist.allowed = room.assist;
    if (!room.assist && drive.assist.mode !== 'off') drive.assist.turnOff();
    economy.asMade = !room.tuned;
    if (anew) this.applyWeather(room.weather);
    else this.view.changeWeather(room.weather, ROOM_WEATHER_SECONDS);
    economy.gearboxRule = room.gearbox;
    if (room.inside && economy.settings.camera !== CAMERA_INTERIOR) economy.changeSetting('camera', CAMERA_INTERIOR);
    const { lent } = economy;
    this.settleCar();
    if (anew || lent !== economy.lent) this.changeCar();
    else drive.fitCar();
    if (anew) {
      this.chooseRoad();
      this.restart(room.name);
    }
    this.placeMirror();
    this.syncSettings();
  }

  /** Lends the player a car when the room does not allow theirs. */
  private settleCar() {
    const { economy } = this;
    const cars = this.session?.room.cars ?? [], { activeCarId: own, ownedCars, impound } = economy.state, activeCarId = impound ? LOANER_ID : own;
    if (!cars.length || cars.includes(activeCarId)) economy.lent = null;
    else if (!economy.lent || !cars.includes(economy.lent)) {
      // The one wished for, or else one of the player's own
      economy.lent = cars.find((car) => car === this.entry?.car) ?? cars.find((car) => ownedCars.includes(car)) ?? cars[0];
    }
  }

  private leaveRoom(why: string) {
    const { drive, economy, session } = this;
    this.entry = null;
    if (!session) return;
    session.close();
    this.session = null;
    this.view.others = null;
    this.roomHud.show(null);
    this.rooms.setSession(null);
    this.rooms.say(why);
    economy.asMade = false;
    economy.gearboxRule = 'ANY';
    economy.lent = null;
    drive.grip = 1;
    drive.fights = this.view.people.exist;
    drive.player.damageScale = 1;
    drive.assist.allowed = true;
    drive.trafficLevel = economy.settings.traffic;
    this.followLive();
    if (this.before) {
      economy.changeSetting('camera', this.before.camera);
      this.before = null;
    }
    this.applyWeather(economy.settings.weather);
    this.cycle.start(economy.settings.weather);
    this.chooseRoad();
    drive.player.crashed = false;
    this.changeCar();
    if (this.state === 'rooms') {
      this.roomsFrom = 'driving';
      this.restartDrive();
      this.syncSettings();
      this._redraw();
    } else {
      this.restart(why);
      this.line.close();
    }
  }

  /** Starts again a little behind someone else in the room. */
  private driveTo(id: number) {
    const other = this.session?.others.get(id);
    const { route } = this.view, { map } = this;
    if (!other || (other.visit >= 0 && !route.map)) return;
    if (route.map && map) {
      const road = other.visit === 0 || other.visit === 2 ? map.partner ?? map : map;
      route.useMap(other.visit > 0 ? road.carriedOn(Infinity) : road);
    }
    route.startS = Math.max(0, other.track.s + (route.sharedShift(other.visit) || 0) - 45);
    this.restartDrive();
    this.setState('driving');
    this.syncSettings();
    this._redraw();
    this.toasts.message(`Behind ${other.info.name}`, 1.8);
  }

  // --- Controls -----------------------------------------------------------------------------

  private buildInterface() {
    const { economy, view } = this;

    this.pauseMenu = new Modal(byId('modal-pause'));
    this.garageMenu = new Modal(byId('modal-garage'));
    this.crashMenu = new Modal(byId('modal-crash'));
    this.roomsMenu = new Modal(byId('modal-rooms'));
    setUpTabs('.pause-tab-btn', 'data-pause-tab');
    this.drawer = new SetupDrawer();
    this.settingsPanels = new SettingsPanels({
      setCamera: (index) => this.setCamera(index),
      setTransmission: (mode) => this.setTransmission(mode),
      setDriveMode: (mode) => this.setDriveMode(mode),
      setSteering: (sensitivity) => { economy.changeSetting('steering', sensitivity); this.syncSettings(); },
      setWeather: (index) => this.setWeather(index),
      setTraffic: (level) => this.setTraffic(level),
      places: this.placeNames(),
      setRoad: (road) => this.setRoad(road, this.economy.settings.start),
      setStart: (place) => this.setRoad('D100', place),
      setAssist: (mode) => this.drive.assist.setMode(mode, this.drive.radar.limitKmh),
      adjustAssist: (delta) => this.drive.assist.adjust(delta, this.drive.radar.limitKmh),
      toggle: (setting) => this.toggle(setting),
      setSeat: (changes) => this.setSeat(changes),
      resetSeat: () => this.resetSeat()
    });
    this.buildRooms();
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
        view.setGarageCar(economy.getCarSpecs());
        this.carIsOld = true;
      },
      drive: () => {
        if (this.garageFrom === 'crashed') this.restart();
        else this.setState('driving');
      },
      turn: (dx, dy) => view.showroom.turn(dx, dy)
    });

    const handlers = {
      press: (id: string) => {
        this.usesPad = false;
        return this.press(id);
      },
      release: (id: string) => this.release(id)
    };
    this.keyboard = new Keyboard(economy.settings.bindings, handlers);
    this.gamepad = new Gamepad({
      inMenu: () => this.state !== 'driving' && this.state !== 'fight',
      inFight: () => this.state === 'fight',
      drive: (steer, throttle, brake) => this.readPad(steer, throttle, brake),
      look: (direction) => view.rig.point(direction),
      press: (id) => {
        this.usesPad = true;
        this.wakeAudio();
        // This button turns the key while the engine is off, and with the handbrake pulled in a car that stands
        const { player, input, rival } = this.drive, key = player.ignition !== 'ON' || (input.handbrake && player.speedKmh < 4);
        // And up on the D-pad gets out, where there is somebody to get out for
        this.press(id === 'camera' && key ? 'ignition' : id === 'cruise' && rival ? 'getOut' : id);
      },
      release: (id) => this.release(id),
      menu: (id) => this.pressMenu(id)
    });
    this.feedback.gamepad = this.gamepad;
    this.touch = new TouchControls(byId('touch-controls'), {
      ...handlers,
      steer: (amount) => {
        this.touchSteer = amount;
        this.updateSteer();
      },
      noTilt: () => {
        this.changeTouch({ steering: 'SLIDER' });
        this.toasts.message('The phone does not tell how it is held, so the slider steers', 3.5);
      },
      moved: (shape, layout) => economy.changeSetting('touch', Object.assign(economy.settings.touch, { [shape]: layout }))
    });
    this.touch.apply(economy.settings.touch);
    this.fightHud = new FightHud(handlers);
    this.touchPanel = new TouchPanel({
      current: () => economy.settings.touch,
      change: (changes) => this.changeTouch(changes),
      editLayout: () => this.editTouch(true),
      reset: () => this.changeTouch(makeDefaultTouch())
    });
    this.look = new LookControls(byId('game-canvas'), view.rig, () => this.state === 'driving');
    this.photoLook = new LookControls(byId('game-canvas'), view.photo, () => this.state === 'photo');
    this.photoBar = new PhotoBar({
      frame: view.photo.frame,
      setWeather: (index) => {
        this.photoWeather = true;
        this.view.setWeather(index, true);
        this.drive.setWeather(this.view.weather);
      },
      save: () => this.savePhoto(),
      done: () => this.setState('paused')
    });
    this.keySettings = new KeySettings(economy.settings.bindings, this.keyboard, (bindings) => {
      economy.changeSetting('bindings', bindings);
      this.keyboard.setBindings(bindings);
    });

    this.bindButtons();
    this.audio.setCar(this.economy.getActiveCarSpecs().carId, this.drive.player.engineTone);
    this.syncSettings();
  }

  private bindButtons() {
    const onClick = (id: string, action: () => void) => byId(id).addEventListener('click', action);
    onClick('btn-pause', () => this.setState('paused'));
    onClick('hud-mode', () => this.press('driveMode'));
    onClick('btn-out', () => this.press('getOut'));
    onClick('btn-touch-done', () => this.editTouch(false));
    onClick('btn-touch-places', () => this.changeTouch({ portrait: {}, landscape: {} }));
    onClick('btn-open-garage', () => this.openGarage());
    onClick('btn-rooms', () => this.openRooms());
    onClick('btn-pause-rooms', () => this.openRooms());
    onClick('btn-close-rooms', () => this.setState(this.roomsFrom));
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
    onClick('btn-pause-photo', () => this.setState('photo'));
    onClick('btn-pause-garage', () => this.openGarage());
    onClick('btn-pause-restart', () => this.restart());
    onClick('btn-crash-restart', () => this.restart());
    onClick('btn-crash-garage', () => this.openGarage());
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
      // Only if the page was really left
      setTimeout(() => {
        if ((this.state === 'driving' || this.state === 'fight') && !document.hasFocus()) this.setState('paused');
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.economy.saveIfChanged();
      if (document.hidden && (this.state === 'driving' || this.state === 'fight')) this.setState('paused');
      this.updateRunning();
      if (!document.hidden && !this.loop.running) this._redraw();
    });
    window.addEventListener('pagehide', () => this.economy.save());

    new ResizeObserver(() => {
      this.resize();
      this._redraw();
    }).observe(byId('game-canvas'));
    this.watchPixelRatio();

    window.addEventListener('pointerup', () => this.wakeAudio());
    window.addEventListener('keydown', () => this.wakeAudio());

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

  private changeTouch(changes: Partial<TouchSettings>) {
    const touch = { ...this.economy.settings.touch, ...changes };
    this.economy.changeSetting('touch', touch);
    this.touch.apply(touch);
    if (this.usesTouch) this.touch.wake();
    this.updatePedals();
    this.syncSettings();
  }

  /** The player moves the controls about, over the paused road. */
  private editTouch(on: boolean) {
    if (on && this.state === 'driving') this.setState('paused');
    if (on === this.editsTouch || (on && this.state !== 'paused')) return;
    this.editsTouch = on;
    document.documentElement.classList.toggle('touch-editing', on);
    this.hud.setActive(on);
    this.touch.edit(on);
  }

  private setTouch(on: boolean) {
    if (on === this.usesTouch) return;
    this.usesTouch = on;
    document.documentElement.classList.toggle('touch', on);
    this.resize();
    this.touch.place();
    if (!this.loop.running) this._redraw();
  }

  private releaseControls() {
    this.keyboard.releaseAll();
    this.touch.releaseAll();
    this.fightHud.releaseAll();
    this.look.releaseAll();
    this.gamepad.releaseAll();
    this.padSteer = 0;
    this.padThrottle = 0;
    this.padBrake = 0;
    this.drive.releaseControls();
    this.fightInput();
    this.audio.setHorn(false);
  }

  private updateSteer() {
    this.drive.input.steer = this.keySteer || this.touchSteer || this.padSteer;
  }

  private updatePedals() {
    const held = (id: string) => ((this.holds.get(id) ?? 0) > 0 ? 1 : 0);
    const { drive } = this;
    drive.input.brake = Math.max(held('brake'), this.padBrake);
    // The cruise control holds the speed better than a full throttle
    const auto = this.usesTouch && this.economy.settings.touch.autoGas && this.state === 'driving' && !drive.input.brake && drive.assist.mode !== 'cruise';
    drive.input.throttle = auto ? 1 : Math.max(held('throttle'), this.padThrottle);
  }

  private readPad(steer: number, throttle: number, brake: number) {
    this.padSteer = steer;
    this.padThrottle = throttle;
    this.padBrake = brake;
    if (throttle || brake) this.usesPad = true;
    this.updateSteer();
    this.updatePedals();
    if (this.state === 'fight') this.fightInput();
  }

  /** Gamepad buttons while a menu is open. */
  private pressMenu(id: string) {
    const menus: Partial<Record<State, Modal>> = { paused: this.pauseMenu, garage: this.garageMenu, rooms: this.roomsMenu, crashed: this.crashMenu };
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
    if (state === 'loading') return false;
    if (state === 'fight' && id !== 'pause') return this.pressFight(id);
    // Nobody goes shopping in the middle of a fight
    if (this.drive.fight && (id === 'photo' || id === 'garage' || id === 'rooms')) return false;
    if (id === 'photo') {
      if (state === 'photo') this.setState('paused');
      else if (state === 'driving' || state === 'paused') this.setState('photo');
      else return false;
      return true;
    }
    if (state === 'photo' && id !== 'pause') return false;
    switch (id) {
      case 'garage':
        if (state === 'garage') this.setState(this.garageFrom);
        else this.openGarage();
        return true;
      case 'rooms':
        if (state === 'rooms') this.setState(this.roomsFrom);
        else this.openRooms();
        return true;
      case 'pause':
        this.pressPause();
        return true;
      case 'mute':
        this.toggle('mute');
        return true;
      case 'restart':
        if (state === 'garage' || state === 'rooms') return false;
        this.restart();
        return true;
      default:
    }
    if (state === 'driving') return this.pressDriving(id);
    return state === 'paused' && this.pressSetting(id);
  }

  private pressPause() {
    if (this.editsTouch) this.editTouch(false);
    else if (this.state === 'garage') this.setState(this.garageFrom);
    else if (this.state === 'rooms') this.setState(this.roomsFrom);
    else if (this.state === 'photo') this.setState('paused');
    else if (this.state === 'paused') this.setState('driving');
    else if (this.drawer.isOpen) this.drawer.toggle(false);
    else if (this.state === 'driving' || this.state === 'fight') this.setState('paused');
  }

  private pressFight(id: string) {
    const { fight } = this.drive;
    this.holds.set(id, (this.holds.get(id) || 0) + 1);
    if (id === 'fightPunch') fight?.punch();
    else if (id === 'fightDodge') fight?.duck();
    else this.fightInput();
    return true;
  }

  /** What is held in a fight: to walk, and to block. */
  private fightInput() {
    const { fight } = this.drive;
    if (!fight) return;
    const held = (id: string) => ((this.holds.get(id) ?? 0) > 0 ? 1 : 0);
    fight.input.walk = held('fightRight') - held('fightLeft') || this.padSteer;
    fight.input.block = held('fightBlock') > 0;
  }

  /** Controls that change a setting. They also work in the pause menu, where the setting is shown. */
  private pressSetting(id: string) {
    const { settings } = this.economy;
    switch (id) {
      case 'camera':
        this.setCamera((settings.camera + 1) % CAMERA_NAMES.length);
        return true;
      case 'transmission': {
        // The next one that the room allows, if there is a room
        const now = TRANSMISSION_MODES.indexOf(this.economy.getTransmission());
        this.setTransmission([1, 2].map((k) => TRANSMISSION_MODES[(now + k) % TRANSMISSION_MODES.length]).find((mode) => this.economy.allows(mode)) ?? 'AUTO');
        return true;
      }
      case 'driveMode':
        this.setDriveMode(DRIVE_MODES[(DRIVE_MODES.indexOf(this.drive.player.driveMode) + 1) % DRIVE_MODES.length]);
        return true;
      case 'weather':
        this.setWeather(!settings.weatherChanges && settings.weather === WEATHER_PRESETS.length - 1 ? -1 : (settings.weather + 1) % WEATHER_PRESETS.length);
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
      case 'ignition':
        // Enter still presses a button that was reached with the keyboard
        if (document.activeElement?.matches('.drawer :focus-visible')) return false;
        drive.turnKey();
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
          this.toasts.message(`The car shifts by itself, ${how} to shift yourself`, 1.6);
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
      case 'getOut':
        if (!drive.getOut() && this.view.people.exist) this.toasts.message(drive.fights ? 'Stop next to a standing car to call its driver out' : 'No fights in online rooms', 2.4);
        break;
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
      case 'fightLeft':
      case 'fightRight':
      case 'fightBlock':
        this.fightInput();
        break;
      default:
    }
  }

  /** Words for a fight that could be had here, or none. Drivers who wait are always named, and calling one out only until the key is known. */
  private callOut(dt: number) {
    const { rival } = this.drive, before = this.rivalFor;
    if (!rival) {
      this.rivalFor = 0;
      return '';
    }
    this.rivalFor += dt;
    if (rival.feud === 'out') return 'Get out and fight';
    if (this.drive.player.ignition !== 'ON' || this.rivalFor < RIVAL_SECONDS) return '';
    if (before < RIVAL_SECONDS) this.callsShown++;
    return this.usesTouch || this.callsShown <= CALLS_NAMED ? 'Call the driver out' : '';
  }

  /** Words for what has to be done now: starting the engine, and shifting for those who have not done that much. */
  private nextStep() {
    const { economy } = this, { player } = this.drive, { bindings } = economy.settings;
    const manual = player.transmissionMode === 'MANUAL';
    const name = (id: string, touch: string, pad: string) => (this.usesTouch ? touch : this.usesPad ? pad : keyName(bindings[id]));
    const named = (word: string, id: string, pad: string) => (this.usesTouch ? word : `${name(id, '', pad)} (${word.toLowerCase()})`);
    if (player.crashed) return '';
    const { stops, helping } = this.drive, ordered: Partial<Record<CheckPhase, string>> = {
      waved: 'Police check: pull over on the right, before the officer', walks: 'Stay in the car, the officer is coming', checks: 'The officer looks at your papers',
      flees: 'The police are behind you: pull over, or lose them'
    };
    const order = ordered[stops.phase];
    if (order) return order;
    if (helping > 0) return 'Stay a moment: you are giving them a jump start';
    if (player.ignition === 'OFF') {
      return `Press ${name('ignition', 'Start', 'Y')} to start the engine`;
    }
    if (manual && player.ignition === 'ON' && player.shiftPrompt > 0 && economy.state.goals.manual.have < 2) {
      return `Hold ${named('Clutch', 'clutch', 'A')} and ${this.usesTouch ? `move the stick to ${player.gear + 1}` : `press ${name('shiftUp', '', 'RB')} for the next gear`}`;
    }
    return '';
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
    if (this.session?.room.inside && index !== CAMERA_INTERIOR) {
      this.roomDecides();
      return;
    }
    this.economy.changeSetting('camera', index);
    this.view.snapCamera();
    this.placeMirror();
    this.changed(`${CAMERA_NAMES[index]} camera`);
  }

  private setTransmission(mode: TransmissionMode) {
    if (this.drive.setTransmission(mode)) this.changed(`Gearbox: ${GEARBOX_NAMES[mode]}`);
    else this.roomDecides();
  }

  private applyWeather(index: number) {
    this.view.setWeather(index);
    this.drive.setWeather(this.view.weather);
  }

  /** The weather that comes by itself, if the player wants that. */
  private letDayGoBy(dt: number) {
    if (this.session || !this.economy.settings.weatherChanges) return;
    const next = this.cycle.step(dt);
    if (next === null) return;
    this.economy.changeSetting('weather', next);
    this.view.changeWeather(next, CHANGE_SECONDS);
  }

  /** @param index of the weather, or -1 to let it change by itself */
  private setWeather(index: number) {
    if (this.roomDecides()) return;
    this.economy.changeSetting('weatherChanges', index < 0);
    if (index < 0) {
      this.cycle.start(this.economy.settings.weather, FIRST_CHANGE_SECONDS);
      this.changed('The weather changes by itself');
      return;
    }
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
      case 'minimap':
        economy.changeSetting('minimap', !settings.minimap);
        this.minimap.visible = settings.minimap;
        this.changed(settings.minimap ? 'Map on' : 'Map off');
        break;
      case 'blur':
        economy.changeSetting('motionBlur', !settings.motionBlur);
        this.changed(!settings.motionBlur ? 'Motion blur off' : this.view.quality.tier.motionBlur ? 'Motion blur on' : 'Motion blur needs low graphics or higher');
        break;
      case 'rate':
        economy.changeSetting('frameRate', !settings.frameRate);
        this.frameRate.visible = settings.frameRate;
        this.changed(settings.frameRate ? 'Frame rate shown' : 'Frame rate hidden');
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

  private setDriveMode(mode: DriveMode) {
    this.drive.setDriveMode(mode);
    this.changed(`${DRIVE_MODE_TUNING[mode].name} mode`);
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
    this.touchPanel.sync(settings.touch);
    this.settingsPanels.sync({
      camera: settings.camera,
      transmission,
      driveMode: drive.player.driveMode,
      steering: settings.steering,
      weather: !this.session && settings.weatherChanges ? -1 : this.conditions.weather,
      traffic: this.conditions.traffic,
      live: this.conditions.traffic === LIVE ? this.live.now.text : null,
      road: this.view.route.map ? 'D100' : 'COAST',
      start: this.conditions.start,
      assist: drive.assist,
      metric: settings.metric,
      analog,
      mirror: settings.mirror,
      minimap: settings.minimap,
      muted: settings.muted,
      motionBlur: settings.motionBlur && view.quality.tier.motionBlur > 0,
      frameRate: settings.frameRate,
      quality: view.quality.label,
      seat: economy.getSeatConfig()
    });
  }

  // --- Car and menus ------------------------------------------------------------------------

  private changeCar() {
    this.settleCar();
    this.drive.changeCar();
    this.view.setCar(this.economy.getActiveCarSpecs());
    this.audio.setCar(this.economy.getActiveCarSpecs().carId, this.drive.player.engineTone);
    if (this.session) this.line.send({ k: 'driver', driver: this.driverInfo() });
    this._redraw();
  }

  private fillPauseMenu() {
    const { economy } = this;
    for (const id of ['btn-pause-photo', 'btn-pause-garage', 'btn-pause-rooms']) byId<HTMLButtonElement>(id).disabled = this.drive.fight !== null;
    const { player } = this.drive;
    const distance = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('pause-stats-line').textContent = `${formatMoney(economy.sessionEarned)} earned on this drive${economy.sessionFines ? `, ${formatMoney(economy.sessionFines)} in fines` : ''}`;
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
    const reason = player.lastCrashReason || 'You hit traffic too hard to drive on.';
    // The police saw it
    byId('crash-reason').textContent = this.drive._ticketPause > 0 ? `${reason} Written up for reckless driving: −${formatMoney(this.drive.lastFine)}.` : reason;
    byId('crash-distance').textContent = `${(player.distanceMeters / 1000).toFixed(2)} km`;
    byId('crash-top-speed').textContent = formatSpeed(player.topSpeedKmh, economy.settings.metric);
    byId('crash-earned').textContent = formatMoney(economy.sessionEarned);
    byId('crash-streak-banner').classList.toggle('hidden', !unlockedCar);
    byId('btn-crash-drive-truck').classList.toggle('hidden', !unlockedCar);
    this.setState('crashed');
  }
}

import { PLAYER_CARS } from '../data/cars';
import { WEATHER_PRESETS } from '../data/weather';
import type { Link } from '../online/Connection';
import {
  ABOUT_LENGTH, CHANGES, cleanRoom, cleanText, DAMAGES, DEFAULT_ROOM, MAX_DRIVERS, NAME_LENGTH, PASSWORD_LENGTH, ROOM_NAME_LENGTH,
  type RoomConfig, type RoomInfo
} from '../online/protocol';
import type { Session } from '../online/Session';
import { LANE_NAMES, LEVELS_IN_ORDER, TRAFFIC_LEVELS } from '../sim/flow';
import { byId, create, setUpTabs } from './dom';

const STORE_NAME = 'highway_drive_name';
const STORE_ROOM = 'highway_drive_room';

export interface RoomActions {
  /** The places on the D-100 and the motorway that a drive can start from. */
  readonly places: readonly string[];
  create(room: RoomConfig, car: string | null): void;
  join(room: RoomInfo, password: string, car: string | null): void;
  leave(): void;
  change(room: RoomConfig): void;
  remove(id: number): void;
  /** Starts again right behind someone. */
  driveTo(id: number): void;
  /** Whether the player has bought a car. */
  owns(car: string): boolean;
}

type Key = keyof RoomConfig;
type Value = RoomConfig[Key];
type Field =
  | { key: Key; label: string; kind: 'text'; length: number; hint?: string; secret?: boolean }
  | { key: Key; label: string; kind: 'pick' | 'list'; options: readonly (readonly [Value, string])[]; note?: string }
  | { key: Key; label: string; kind: 'slide'; from: number; to: number; step: number; unit: string }
  | { key: 'cars'; label: string; kind: 'cars' };

const ON_OFF = [[true, 'On'], [false, 'Off']] as const;
const GEARBOX_LABELS = { ANY: 'Any gearbox', SHIFT: 'Paddles or manual', MANUAL: 'Manual only' };
const carName = (id: string) => PLAYER_CARS.find((car) => car.id === id)?.name ?? id;

/** The settings of a room, in the groups that Content Manager sorts a server's into. */
const sections = (places: readonly string[]): { title: string; fields: Field[] }[] => [
  {
    title: 'Room', fields: [
      { key: 'name', label: 'Name', kind: 'text', length: ROOM_NAME_LENGTH, hint: 'Friday night on the D-100' },
      { key: 'about', label: 'Description', kind: 'text', length: ABOUT_LENGTH, hint: 'Shown in the list and to everyone who joins' },
      { key: 'password', label: 'Password', kind: 'text', length: PASSWORD_LENGTH, hint: 'None, open to everyone', secret: true },
      { key: 'slots', label: 'Drivers', kind: 'slide', from: 2, to: MAX_DRIVERS, step: 1, unit: '' }
    ]
  },
  {
    title: 'Road', fields: [
      ...(places.length ? [
        { key: 'road', label: 'Road', kind: 'pick', options: [['D100', 'Istanbul'], ['COAST', 'Coast highway']] },
        { key: 'start', label: 'Start', kind: 'list', options: places.map((name, i) => [i, name] as const) }
      ] satisfies Field[] : []),
      { key: 'traffic', label: 'Traffic', kind: 'list', options: [[-1, 'None'], ...LEVELS_IN_ORDER.map((level) => [level, TRAFFIC_LEVELS[level]] as const)] },
      { key: 'freeLane', label: 'Lane without traffic', kind: 'list', options: [[-1, 'None'], ...LANE_NAMES.map((name, i) => [i, name] as const)] },
      { key: 'grip', label: 'Track grip', kind: 'slide', from: 80, to: 110, step: 1, unit: '%' }
    ]
  },
  {
    title: 'Weather', fields: [
      { key: 'weather', label: 'Starts with', kind: 'list', options: WEATHER_PRESETS.map(({ name }, i) => [i, name] as const) },
      { key: 'change', label: 'Changes', kind: 'list', options: CHANGES.map((minutes) => [minutes, minutes ? `Every ${minutes} minutes` : 'Never'] as const) }
    ]
  },
  {
    title: 'Rules', fields: [
      { key: 'contact', label: 'Collisions between drivers', kind: 'pick', options: ON_OFF },
      { key: 'damage', label: 'Damage', kind: 'pick', options: DAMAGES.map((share) => [share, share ? `${share}%` : 'Off'] as const) },
      { key: 'gearbox', label: 'Gearbox', kind: 'list', options: (['ANY', 'SHIFT', 'MANUAL'] as const).map((id) => [id, GEARBOX_LABELS[id]] as const) },
      { key: 'assist', label: 'Cruise control and limiter', kind: 'pick', options: ON_OFF },
      { key: 'inside', label: 'Cockpit view only', kind: 'pick', options: ON_OFF }
    ]
  },
  {
    title: 'Cars', fields: [
      { key: 'tuned', label: 'Upgrades', kind: 'pick', options: [[true, 'Allowed'], [false, 'Stock cars only']] },
      { key: 'cars', label: 'Cars', kind: 'cars' }
    ]
  }
];

/** The form with everything there is to decide about a room. */
class RoomForm {
  value: RoomConfig = { ...DEFAULT_ROOM };
  private readonly show: (() => void)[] = [];

  constructor(place: HTMLElement, places: readonly string[], prefix: string) {
    for (const { title, fields } of sections(places)) {
      place.append(create('fieldset', { className: 'room-part' }, [create('legend', { text: title }), ...fields.map((field) => this.field(field, `${prefix}-${field.key}`))]));
    }
    this.sync();
  }

  set(value: RoomConfig) {
    this.value = { ...value, cars: [...value.cars] };
    this.sync();
  }

  private sync() {
    for (const show of this.show) show();
  }

  private put(key: Key, value: Value) {
    (this.value as unknown as Record<Key, Value>)[key] = value;
    this.sync();
  }

  private field(field: Field, id: string): HTMLElement {
    const { key, label } = field;
    switch (field.kind) {
      case 'text': {
        const input = create('input', { type: 'text', id, maxlength: field.length, placeholder: field.hint, autocomplete: 'off', spellcheck: 'false', className: 'field' });
        if (field.secret) input.classList.add('secret');
        input.addEventListener('input', () => { (this.value as unknown as Record<Key, Value>)[key] = input.value; });
        this.show.push(() => { if (input.value !== this.value[key]) input.value = this.value[key] as string; });
        return create('div', { className: 'room-field' }, [create('label', { for: id, text: label }), input]);
      }
      case 'slide': {
        const { from, to, step, unit } = field;
        const input = create('input', { type: 'range', id, min: from, max: to, step });
        const output = create('output', { for: id });
        input.addEventListener('input', () => this.put(key, Number(input.value)));
        this.show.push(() => {
          input.value = String(this.value[key]);
          output.textContent = `${this.value[key]}${unit}`;
        });
        return create('div', { className: 'room-field slide' }, [create('label', { for: id, text: label }), output, input]);
      }
      case 'list': {
        const { options } = field;
        const select = create('select', { id, className: 'field' }, options.map(([, name], i) => new Option(name, String(i))));
        select.addEventListener('change', () => this.put(key, options[Number(select.value)][0]));
        const row = create('div', { className: 'room-field' }, [create('label', { for: id, text: label }), select]);
        this.show.push(() => {
          select.value = String(Math.max(0, options.findIndex(([value]) => value === this.value[key])));
          if (key === 'start') row.hidden = this.value.road !== 'D100';
        });
        return row;
      }
      case 'pick': {
        const buttons = field.options.map(([value, name]) => {
          const button = create('button', { type: 'button', text: name });
          button.addEventListener('click', () => this.put(key, value));
          this.show.push(() => {
            const on = this.value[key] === value;
            button.classList.toggle('active', on);
            button.setAttribute('aria-pressed', String(on));
          });
          return button;
        });
        return create('div', { className: 'room-field', role: 'group', 'aria-label': label }, [create('span', { text: label }), create('div', { className: 'seg' }, buttons)]);
      }
      case 'cars': {
        const buttons = PLAYER_CARS.filter(({ secretUnlock }) => !secretUnlock).map(({ id: car, name }) => {
          const button = create('button', { type: 'button', text: name });
          button.addEventListener('click', () => {
            const { cars } = this.value;
            this.put('cars', cars.includes(car) ? cars.filter((other) => other !== car) : [...cars, car]);
          });
          this.show.push(() => {
            const on = this.value.cars.includes(car);
            button.classList.toggle('active', on);
            button.setAttribute('aria-pressed', String(on));
          });
          return button;
        });
        const note = create('p', { className: 'room-note' });
        this.show.push(() => {
          const { length } = this.value.cars;
          note.textContent = length ? `Only ${length === 1 ? 'this car' : `these ${length}`}. Whoever does not own one is lent it.` : 'Everyone drives their own car. Pick some to allow only those.';
        });
        return create('div', { className: 'room-cars', role: 'group', 'aria-label': label }, [note, create('div', { className: 'car-picks' }, buttons)]);
      }
      default:
        return create('div');
    }
  }
}

/** What there is to know about a room before joining it. */
function facts(room: RoomInfo, places: readonly string[]): [string, string][] {
  const { road, start, traffic, freeLane, weather, change, grip, damage, contact, gearbox, assist, inside, tuned, cars } = room;
  return [
    ['Road', road === 'D100' ? `Istanbul, from ${places[start] ?? places[0] ?? 'Tuzla'}` : 'Coast highway'],
    ['Weather', `${WEATHER_PRESETS[weather].name}${change ? `, changes every ${change} min` : ''}`],
    ['Traffic', `${TRAFFIC_LEVELS[traffic] ?? 'None'}${traffic >= 0 && freeLane >= 0 ? `, ${LANE_NAMES[freeLane].toLowerCase()} lane free` : ''}`],
    ['Track grip', `${grip}%`],
    ['Damage', damage ? `${damage}%` : 'Off'],
    ['Collisions', contact ? 'On' : 'Off'],
    ['Gearbox', GEARBOX_LABELS[gearbox]],
    ['Speed assist', assist ? 'Allowed' : 'Off'],
    ['View', inside ? 'Cockpit only' : 'Any'],
    ['Upgrades', tuned ? 'Allowed' : 'Stock cars only'],
    ['Cars', cars.length ? cars.map(carName).join(', ') : 'Your own']
  ];
}

/** The rooms screen: which rooms there are, opening one, and the one the player is in. */
export class Rooms {
  private rooms: RoomInfo[] = [];
  private chosen: string | null = null;
  private link: Link = 'off';
  private online = 0;
  private session: Session | null = null;
  private busy = false;
  private readonly name = byId<HTMLInputElement>('rooms-name');
  private readonly search = byId<HTMLInputElement>('rooms-search');
  private readonly password = byId<HTMLInputElement>('rooms-password');
  private readonly car = byId<HTMLSelectElement>('rooms-car');
  private readonly note = byId('rooms-note');
  private readonly create: RoomForm;
  private readonly edit: RoomForm;
  private edited = '';

  constructor(private readonly actions: RoomActions, private readonly storage: Storage | null) {
    const { places } = actions;
    this.create = new RoomForm(byId('room-create-form'), places, 'new');
    this.edit = new RoomForm(byId('room-edit-form'), places, 'edit');
    setUpTabs('.rooms-tab-btn', 'data-rooms-tab', () => this.say(''));
    this.name.value = this.read(STORE_NAME) ?? '';
    this.name.maxLength = NAME_LENGTH;
    this.name.addEventListener('change', () => {
      this.name.value = cleanText(this.name.value, NAME_LENGTH);
      this.write(STORE_NAME, this.name.value);
    });
    try {
      this.create.set(cleanRoom({ ...DEFAULT_ROOM, ...JSON.parse(this.read(STORE_ROOM) ?? '{}') as object }));
      if (this.create.value.name === 'Open road') this.create.value.name = '';
    } catch {
      // Not readable: the ordinary settings do
    }
    this.create.set(this.create.value);

    for (const input of [this.search, byId<HTMLInputElement>('rooms-free'), byId<HTMLInputElement>('rooms-open')]) {
      input.addEventListener('input', () => this.renderList());
    }
    byId('btn-room-join').addEventListener('click', () => this.join());
    this.password.addEventListener('keydown', ({ key }) => {
      if (key === 'Enter') this.join();
    });
    byId('btn-room-create').addEventListener('click', () => {
      if (!this.ready()) return;
      const room = cleanRoom({ ...this.create.value, name: cleanText(this.create.value.name, ROOM_NAME_LENGTH) || `${this.playerName}'s room` });
      this.write(STORE_ROOM, JSON.stringify(this.create.value));
      actions.create(room, room.cars.length ? room.cars.find((car) => actions.owns(car)) ?? room.cars[0] : null);
    });
    byId('btn-room-leave').addEventListener('click', () => actions.leave());
    byId('btn-room-save').addEventListener('click', () => {
      actions.change(cleanRoom(this.edit.value));
      this.say('Saved. Everyone in the room drives by these settings now.');
    });
    this.setSession(null);
  }

  get playerName() {
    return cleanText(this.name.value, NAME_LENGTH) || 'Driver';
  }

  /** A line of news above the list. */
  say(text: string) {
    this.busy = false;
    this.note.textContent = text;
    this.renderDetails();
  }

  setLink(link: Link, possible: boolean) {
    this.link = link;
    const words = { open: '', opening: 'Connecting to the rooms', off: possible ? 'The rooms cannot be reached. Trying again.' : 'Open the game from its website to drive with others.' };
    byId('rooms-link').textContent = words[link];
    byId('rooms-link').classList.toggle('hidden', !words[link]);
    if (link !== 'open') this.rooms = [];
    this.renderList();
  }

  setRooms(rooms: RoomInfo[], online: number) {
    this.rooms = rooms;
    this.online = online;
    if (!this.rooms.some(({ id }) => id === this.chosen)) this.chosen = this.rooms[0]?.id ?? null;
    this.renderList();
  }

  /** The room the player is in, or null. */
  setSession(session: Session | null) {
    this.session = session;
    const tab = byId('rooms-tab-mine-btn');
    tab.classList.toggle('hidden', !session);
    byId(session ? 'rooms-tab-mine-btn' : 'rooms-tab-list-btn').click();
    this.edited = '';
    if (session) this.refreshSession();
  }

  /** Shows who is in the room and where. */
  refreshSession() {
    const { session } = this;
    if (!session) return;
    const { room, others, you } = session;
    byId('room-title').textContent = room.name;
    byId('room-about').textContent = room.about;
    byId('room-count').textContent = `${room.drivers} of ${room.slots} drivers`;
    const row = (name: string, detail: string, buttons: HTMLElement[] = []) => create('li', {}, [create('strong', { text: name }), create('span', { text: detail }), ...buttons]);
    const list = byId('room-drivers');
    const focused = (document.activeElement as HTMLElement | null)?.dataset.driver;
    list.replaceChildren(
      row(`${this.playerName} (you)`, room.host === you ? 'Host' : ''),
      ...[...others.values()].map(({ info, placed, flags, visit }) => {
        const away = !placed || (flags & 64) > 0;
        const go = create('button', { type: 'button', className: 'btn small', text: 'Drive to', 'data-driver': `go${info.id}`, disabled: away || visit >= 0 });
        go.setAttribute('aria-label', `Drive to ${info.name}`);
        go.addEventListener('click', () => this.actions.driveTo(info.id));
        const buttons: HTMLElement[] = [go];
        if (session.isHost) {
          const out = create('button', { type: 'button', className: 'btn small', text: 'Remove', 'data-driver': `out${info.id}` });
          out.setAttribute('aria-label', `Remove ${info.name}`);
          out.addEventListener('click', () => this.actions.remove(info.id));
          buttons.push(out);
        }
        return row(info.name, `${carName(info.car)}${away ? ', in a menu' : ''}${room.host === info.id ? ', host' : ''}`, buttons);
      })
    );
    if (focused) list.querySelector<HTMLElement>(`[data-driver="${focused}"]`)?.focus();
    byId('room-facts').replaceChildren(...this.factList(room));
    byId('room-edit').classList.toggle('hidden', !session.isHost);
    // Not while the host is changing them
    const key = JSON.stringify({ ...room, drivers: 0, host: 0 });
    if (session.isHost && key !== this.edited) {
      const { password } = this.edited ? this.edit.value : this.create.value;
      this.edited = key;
      this.edit.set({ ...cleanRoom(room), password });
    }
  }

  private factList(room: RoomInfo) {
    return facts(room, this.actions.places).map(([term, value]) => create('div', {}, [create('dt', { text: term }), create('dd', { text: value })]));
  }

  private ready() {
    if (cleanText(this.name.value, NAME_LENGTH)) return this.link === 'open';
    this.say('Enter the name the others will see first.');
    this.name.focus();
    return false;
  }

  private join() {
    const room = this.rooms.find(({ id }) => id === this.chosen);
    if (!room || !this.ready()) return;
    if (room.locked && !this.password.value) {
      this.say('This room needs a password.');
      this.password.focus();
      return;
    }
    this.say('');
    this.busy = true;
    this.renderDetails();
    this.actions.join(room, this.password.value, room.cars.length ? this.car.value : null);
  }

  private renderList() {
    const words = cleanText(this.search.value, 40).toLowerCase();
    const free = byId<HTMLInputElement>('rooms-free').checked, open = byId<HTMLInputElement>('rooms-open').checked;
    const shown = this.rooms.filter(({ name, about, drivers, slots, locked }) => (
      (!words || `${name} ${about}`.toLowerCase().includes(words)) && (!free || drivers < slots) && (!open || !locked)
    )).sort((a, b) => b.drivers - a.drivers);
    byId('rooms-online').textContent = this.link === 'open' ? `${this.online} online` : '';
    const list = byId('rooms-list');
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.room : null;
    list.replaceChildren(...shown.map((room) => {
      const { id, name, road, start, weather, traffic, drivers, slots, locked } = room;
      const place = road === 'D100' ? this.actions.places[start] ?? 'D-100' : 'Coast highway';
      const button = create('button', { type: 'button', className: `room-row${id === this.chosen ? ' shown' : ''}`, 'data-room': id, 'aria-pressed': String(id === this.chosen) }, [
        create('strong', { text: name }),
        create('span', { className: 'room-where', text: `${place}, ${WEATHER_PRESETS[weather].name.toLowerCase()}, ${traffic < 0 ? 'no' : TRAFFIC_LEVELS[traffic].toLowerCase()} traffic` }),
        create('span', { className: 'room-lock', text: locked ? 'Password' : '' }),
        create('span', { className: `room-seats${drivers >= slots ? ' full' : ''}`, text: `${drivers}/${slots}` })
      ]);
      button.addEventListener('click', () => {
        this.chosen = id;
        this.password.value = '';
        this.say('');
        this.renderList();
      });
      button.addEventListener('dblclick', () => this.join());
      return button;
    }));
    if (focused) list.querySelector<HTMLElement>(`[data-room="${focused}"]`)?.focus();
    byId('rooms-empty').classList.toggle('hidden', shown.length > 0 || this.link !== 'open');
    this.renderDetails();
  }

  private renderDetails() {
    const room = this.rooms.find(({ id }) => id === this.chosen);
    byId('rooms-details').classList.toggle('hidden', !room);
    if (!room) return;
    byId('rooms-details-name').textContent = room.name;
    byId('rooms-details-about').textContent = room.about;
    byId('rooms-details-facts').replaceChildren(...this.factList(room));
    byId('rooms-password-row').classList.toggle('hidden', !room.locked);
    byId('rooms-car-row').classList.toggle('hidden', !room.cars.length);
    if (this.car.dataset.for !== room.id + room.cars.join()) {
      this.car.dataset.for = room.id + room.cars.join();
      this.car.replaceChildren(...room.cars.map((id) => new Option(`${carName(id)}${this.actions.owns(id) ? '' : ' (lent)'}`, id)));
      const own = room.cars.find((id) => this.actions.owns(id));
      if (own) this.car.value = own;
    }
    const join = byId<HTMLButtonElement>('btn-room-join');
    const mine = this.session?.room.id === room.id;
    join.disabled = this.busy || mine || room.drivers >= room.slots;
    join.textContent = mine ? 'You are here' : room.drivers >= room.slots ? 'Full' : this.busy ? 'Joining' : 'Join';
  }

  private read(key: string) {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string) {
    try {
      this.storage?.setItem(key, value);
    } catch {
      // Full or blocked: only this visit remembers it
    }
  }
}

/** Names over the cars, and a small list of who is near. */
export class RoomHud {
  private readonly tags = byId('hud-tags');
  private readonly panel = byId('hud-room');
  private readonly names = byId('hud-room-names');
  private readonly pool: HTMLElement[] = [];
  private since = 1;

  show(session: Session | null) {
    this.panel.classList.toggle('hidden', !session);
    document.documentElement.classList.toggle('in-room', session !== null);
    this.since = 1;
    if (!session) for (const tag of this.pool) tag.hidden = true;
  }

  update(dt: number, session: Session, tags: readonly { name: string; metres: number; x: number; y: number }[], playerS: number) {
    tags.forEach(({ name, metres, x, y }, i) => {
      const tag = this.pool[i] ??= this.tags.appendChild(create('span', { className: 'name-tag' }));
      if (tag.textContent !== name) tag.textContent = name;
      tag.hidden = false;
      tag.style.transform = `translate(${(x * this.tags.clientWidth).toFixed(1)}px, ${(y * this.tags.clientHeight).toFixed(1)}px) translate(-50%, -100%)`;
      tag.style.opacity = String(Math.max(0.35, 1 - metres / 420).toFixed(2));
    });
    for (let i = tags.length; i < this.pool.length; i++) this.pool[i].hidden = true;
    this.since += dt;
    if (this.since < 0.5) return;
    this.since = 0;
    const { room, others } = session;
    byId('hud-room-title').textContent = room.name;
    byId('hud-room-count').textContent = `${room.drivers}/${room.slots}`;
    const near = [...others.values()].filter(({ here }) => here).map(({ info, npc }) => ({ name: info.name, gap: npc.s - playerS })).sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap)).slice(0, 5);
    this.names.replaceChildren(...near.map(({ name, gap }) => {
      const far = Math.abs(gap);
      const metres = far < 1000 ? `${Math.round(far / 5) * 5} m` : `${(far / 1000).toFixed(1)} km`;
      return create('li', {}, [create('span', { text: name }), create('span', { text: `${metres} ${gap >= 0 ? 'ahead' : 'behind'}` })]);
    }));
  }
}


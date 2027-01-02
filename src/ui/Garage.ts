import { clamp } from '../core/math';
import {
  MAX_UPGRADE_LEVEL, PAINT_SWATCHES, PLAYER_CARS, UPGRADE_DEFS, type CarDef, type UpgradeKey
} from '../data/cars';
import { cleanPlate, PLATE_LENGTH, STYLE_FIELDS, STYLE_GROUPS, styleRow, type StyleField } from '../data/styling';
import { plateNumber } from '../vehicles/bodyPaint';
import { LOANER_ID, type HighwayEconomy } from '../sim/economy';
import type { CarSpecs } from '../sim/types';
import { all, byId, create, setUpTabs } from './dom';
import { GOALS } from '../data/goals';
import { formatDistance, formatMoney, formatSpeed, goalAmount, goalTask } from './format';

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
export const repairCost = (damage: number) => Math.max(20, Math.round(Math.round(damage) * 4));

/** Which wheels the engine turns, as car makers write it. */
const driveName = (rearDrive: number) => (rearDrive === 0 ? 'Front' : rearDrive === 1 ? 'Rear' : 'All four');


/** What the choices do to the game. */
export interface GarageActions {
  /** 0 if there is nothing to repair. */
  getDamage(): number;
  repair(): void;
  /** Shows a car on the garage floor. */
  show(specs: CarSpecs): void;
  carChanged(message: string): void;
  upgraded(message: string): void;
  painted(hex: number): void;
  styled(message: string): void;
  /** Leaves the garage at the wheel. */
  drive(): void;
  /** Turns the car around, in CSS pixels. */
  turn(dx: number, dy: number): void;
}

/** The garage: looking at, buying and choosing cars, upgrades, paint and styling. */
export class Garage {
  /** The car on show. Only different from the active one while looking at a car to buy. */
  private shown: string;
  private filter = 'all';
  private readonly filters = all('[data-car-filter]');
  private readonly body = document.querySelector('.shop-body') as HTMLElement;

  constructor(private readonly economy: HighwayEconomy, private readonly actions: GarageActions) {
    this.shown = economy.state.activeCarId;
    setUpTabs('.shop-tab-btn', 'data-shop-tab', (pane) => {
      this.body.scrollTop = 0;
      // Upgrades and paint are for the player's own car
      if (pane !== 'tab-vehicles' && this.shown !== economy.state.activeCarId) this.look(economy.state.activeCarId);
    });
    for (const button of this.filters) {
      button.addEventListener('click', () => {
        this.filter = button.dataset.carFilter as string;
        this.renderCars();
      });
    }
    byId('btn-garage-take').addEventListener('click', () => this.take());
    byId('btn-garage-repair').addEventListener('click', () => {
      if (!economy.spendCash(repairCost(actions.getDamage()))) return;
      actions.repair();
      this.render();
    });
    this.bindTurning(byId('modal-garage'));
    this.buildStyles();
  }

  /** Dragging anywhere beside the menus turns the car. */
  private bindTurning(root: HTMLElement) {
    let x = 0, y = 0, finger = -1;
    root.addEventListener('pointerdown', (event) => {
      if ((event.target as Element).closest('button, .garage-panel, .garage-head')) return;
      ({ clientX: x, clientY: y, pointerId: finger } = event);
      root.classList.add('turning');
    });
    window.addEventListener('pointermove', (event) => {
      if (event.pointerId !== finger) return;
      this.actions.turn(event.clientX - x, event.clientY - y);
      ({ clientX: x, clientY: y } = event);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, (event) => {
        if (event.pointerId !== finger) return;
        finger = -1;
        root.classList.remove('turning');
      });
    }
  }

  /** Called when the garage opens. */
  open() {
    this.shown = this.economy.state.activeCarId;
    this.actions.show(this.economy.loaner ? this.economy.getCarSpecs() : this.economy.getActiveCarSpecs());
    this.render();
    this.body.querySelector('.car-row.shown')?.scrollIntoView({ block: 'nearest' });
  }

  private look(carId: string) {
    if (carId === this.shown) return;
    this.shown = carId;
    this.actions.show(this.economy.getCarSpecs(carId));
    this.render();
  }

  /** The big button: buys the car on show, or drives it. */
  private take() {
    const { economy, shown } = this;
    if (shown === economy.state.activeCarId) {
      this.actions.drive();
      return;
    }
    if (!economy.buyCar(shown).ok) return;
    this.actions.carChanged(`${economy.getCarDef(shown).name} is yours`);
    this.render();
  }

  render() {
    byId('garage-bank').textContent = formatMoney(this.economy.getBank());
    this.renderCars();
    this.renderShown();
    this.renderUpgrades();
    this.renderPaints();
    this.renderStyles();
    this.renderGoals();
  }

  /** Rebuilds a list, keeping keyboard focus on the same choice. */
  private replace(container: HTMLElement, items: HTMLElement[]) {
    const { activeElement } = document;
    const key = activeElement instanceof HTMLElement && container.contains(activeElement) ? activeElement.dataset.key : null;
    container.replaceChildren(...items);
    if (!key) return;
    const again = all<HTMLButtonElement>('[data-key]', container).find((item) => item.dataset.key === key);
    if (again && !again.disabled) again.focus({ preventScroll: true });
    else this.body.focus({ preventScroll: true });
  }

  private renderCars() {
    const { economy, filter } = this;
    const cars = PLAYER_CARS.filter((car) => !car.secretUnlock || economy.isOwned(car.id));
    for (const button of this.filters) {
      const active = button.dataset.carFilter === filter;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this.replace(byId('garage-cars-grid'), cars.filter((car) => filter === 'all' || car.group === filter).map((car) => this.carRow(car)));
  }

  private carRow(car: CarDef) {
    const { economy, shown } = this;
    const owned = economy.isOwned(car.id);
    const active = car.id === economy.state.activeCarId;
    const held = economy.state.impound?.car === car.id;
    const state = held ? 'With the police' : active ? (economy.loaner ? 'Next' : 'Driving') : owned ? 'Owned' : formatMoney(car.price);
    const classes = ['car-row', car.id === shown && 'shown', owned && 'owned', !owned && economy.getBank() < car.price && 'dear'];
    const swatch = create('i', { className: 'car-paint' });
    swatch.style.background = css(owned ? economy.getPaint(car.id) : car.defaultColor);
    const row = create('button', {
      type: 'button', className: classes.filter(Boolean).join(' '), 'data-key': car.id, 'aria-pressed': String(car.id === shown)
    }, [
      swatch,
      create('span', { className: 'car-name', text: car.name }),
      create('span', { className: 'car-kind', text: car.category }),
      create('span', { className: 'car-price', text: state })
    ]);
    row.addEventListener('click', () => {
      if (owned && !active && economy.buyCar(car.id).ok) this.actions.carChanged(economy.loaner ? `The ${car.name} is next, once the police give you your keys back` : `Driving the ${car.name}`);
      this.look(car.id);
      this.render();
    });
    return row;
  }

  /** The words beside the car on show. */
  private renderShown() {
    const { economy, shown } = this;
    const car = economy.getCarDef(shown);
    const specs = economy.getCarSpecs(shown);
    const owned = economy.isOwned(shown);
    const mine = owned ? null : economy.getCarSpecs();
    const { metric } = economy.settings;
    byId('garage-class').textContent = car.category;
    byId('garage-car-name').textContent = car.name;
    byId('garage-car-desc').textContent = car.desc;
    byId('garage-car-after').textContent = `Modelled on the ${car.after}`;

    const row = (label: string, value: string, share: (of: CarSpecs) => number) => {
      const bar = create('i', { className: 'spec-bar' });
      bar.style.setProperty('--value', clamp(share(specs), 0.04, 1).toFixed(3));
      // A notch where the player's own car stands, while looking at another
      if (mine) bar.style.setProperty('--mine', clamp(share(mine), 0.04, 1).toFixed(3));
      bar.classList.toggle('compared', !!mine);
      return create('div', {}, [create('dt', { text: label }), create('dd', { text: value }), bar]);
    };
    byId('garage-specs').replaceChildren(
      row('Top speed', formatSpeed(specs.topSpeedKmh, metric), (of) => (of.topSpeedKmh - 120) / 335),
      row('0 to 100 km/h', `${specs.zeroTo100Sec.toFixed(1)} s`, (of) => (of.accelPower - 2.5) / 16.5),
      row('Grip in bad weather', `${Math.round(specs.weatherGripMult * 100)}%`, (of) => (of.weatherGripMult - 0.6) / 1.0),
      create('div', {}, [create('dt', { text: 'Driven wheels' }), create('dd', { text: driveName(specs.chassis.rearDrive) })])
    );

    const take = byId<HTMLButtonElement>('btn-garage-take');
    const short = car.price - economy.getBank();
    take.disabled = !owned && short > 0;
    take.textContent = owned ? (economy.loaner ? 'Drive the old one' : 'Drive') : short > 0 ? `${formatMoney(short)} short` : `Buy for ${formatMoney(car.price)}`;

    const { impound } = economy.state, note = byId('garage-held');
    note.classList.toggle('hidden', !impound);
    if (impound) note.textContent = `The police have your keys. ${formatDistance(impound.metres, metric)} to go in the old ${economy.getCarDef(LOANER_ID).name}`;

    const damage = Math.round(this.actions.getDamage());
    const repair = byId<HTMLButtonElement>('btn-garage-repair');
    repair.classList.toggle('hidden', damage <= 0 || shown !== economy.state.activeCarId);
    if (damage > 0) {
      repair.textContent = `Repair for ${formatMoney(repairCost(damage))}`;
      repair.disabled = economy.getBank() < repairCost(damage);
    }
  }

  private renderGoals() {
    const { state, settings } = this.economy, { metric } = settings;
    const all = GOALS.reduce((sum, { steps }) => sum + steps.length, 0), done = GOALS.reduce((sum, { id }) => sum + state.goals[id].paid, 0);
    byId('garage-goals-sum').textContent = `${done} of ${all} done. They count while you drive, and pay at once.`;
    byId('garage-goals').replaceChildren(...GOALS.map((goal) => {
      const { have, paid } = state.goals[goal.id], step = goal.steps[paid], [target, reward] = step ?? goal.steps[goal.steps.length - 1];
      const row = create('div', { className: step ? 'goal' : 'goal done' });
      const share = step ? Math.min(1, have / target) : 1;
      const bar = create('i');
      bar.style.width = `${Math.round(share * 1000) / 10}%`;
      const pips = create('span', { className: 'pips' }, goal.steps.map((_, i) => create('i', { className: i < paid ? 'on' : '' })));
      pips.setAttribute('aria-label', `${paid} of ${goal.steps.length} steps done`);
      pips.setAttribute('role', 'img');
      row.append(
        create('div', { className: 'goal-head' }, [create('strong', { text: goal.name }), create('b', { text: step ? formatMoney(reward) : 'Done' })]),
        create('p', { text: goalTask(goal, target, metric) }),
        create('div', { className: 'goal-bar' }, [bar]),
        create('div', { className: 'goal-foot' }, [create('span', { text: step ? `${goalAmount(goal, have, metric)} of ${goalAmount(goal, target, metric)}` : goalAmount(goal, have, metric) }), pips])
      );
      return row;
    }));
  }

  private renderUpgrades() {
    const { economy } = this;
    const { activeCarId } = economy.state;
    const levels = economy.getUpgrades();
    this.replace(byId('garage-upgrades-grid'), (Object.keys(UPGRADE_DEFS) as UpgradeKey[]).map((key) => {
      const upgrade = UPGRADE_DEFS[key];
      const level = levels[key];
      const cost = economy.getUpgradeCost(activeCarId, key);
      const affordable = cost !== null && economy.getBank() >= cost;
      const button = create('button', {
        type: 'button', className: 'btn small', text: cost === null ? 'Fitted' : formatMoney(cost), 'data-key': key, disabled: !affordable
      });
      button.setAttribute('aria-label', `${upgrade.label}, level ${level} of ${MAX_UPGRADE_LEVEL}: ${button.textContent}`);
      button.addEventListener('click', () => {
        const result = economy.buyUpgrade(activeCarId, key);
        if (!result.ok) return;
        this.actions.upgraded(`${upgrade.label}, level ${result.level}`);
        this.render();
      });
      const pips = Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => create('i', { className: i < level ? 'on' : '' }));
      return create('div', { className: 'upgrade' }, [
        create('div', { className: 'upgrade-words' }, [
          create('strong', { text: upgrade.label }), create('p', { text: upgrade.effectText }), create('div', { className: 'pips' }, pips)
        ]),
        button
      ]);
    }));
  }

  private paint(hex: number) {
    const { economy } = this;
    if (!economy.setPaint(economy.state.activeCarId, hex)) return;
    this.actions.painted(hex);
    this.renderPaints();
    this.renderCars();
  }

  private renderPaints() {
    const current = this.economy.getPaint();
    this.replace(byId('garage-paints-row'), PAINT_SWATCHES.map(({ hex, name }) => {
      const dot = create('button', {
        type: 'button', className: `swatch${hex === current ? ' active' : ''}`, title: name,
        'aria-label': `${name} paint`, 'aria-pressed': String(hex === current), 'data-key': hex
      });
      dot.style.background = css(hex);
      dot.addEventListener('click', () => this.paint(hex));
      return dot;
    }));
    byId<HTMLInputElement>('garage-paint-own').value = css(current);
  }

  /** The rows of choices, under a heading for each part of the car. */
  private buildStyles() {
    byId('garage-styles').replaceChildren(...STYLE_GROUPS.flatMap((group) => [
      create('h2', { text: group }),
      ...STYLE_FIELDS.filter((field) => styleRow(field).group === group).map((field) =>
        create('section', { 'data-style': field }, [create('h3', { text: styleRow(field).title }), create('div', { className: 'choices' })]))
    ]));
    const plate = create('input', { type: 'text', id: 'garage-plate', maxLength: PLATE_LENGTH, spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement;
    all('#garage-styles [data-style="plate"]')[0].before(create('section', { id: 'garage-plate-row' }, [create('h3', { text: 'Your own number' }), create('label', { className: 'own-plate' }, [plate])]));
    plate.setAttribute('aria-label', 'What the number plates say');
    const save = () => {
      const { economy } = this;
      plate.value = cleanPlate(plate.value);
      if (plate.value.trim() === economy.getCustomization().plateText || !economy.setPlateText(economy.state.activeCarId, plate.value)) return;
      this.actions.styled(plate.value.trim() || 'Its own number');
    };
    plate.addEventListener('change', save);
    plate.addEventListener('keydown', (event) => {
      // Letters are for the plate, not for the game
      event.stopPropagation();
      if (event.key === 'Enter') plate.blur();
    });
    byId<HTMLInputElement>('garage-paint-own').addEventListener('input', ({ target }) => {
      this.paint(parseInt((target as HTMLInputElement).value.slice(1), 16));
    });
    byId('btn-style-reset').addEventListener('click', () => {
      const { economy } = this;
      economy.resetCustomization(economy.state.activeCarId);
      this.actions.styled('Factory');
      this.actions.painted(economy.getPaint());
      this.render();
    });
  }

  private renderStyles() {
    const { economy } = this;
    const custom = economy.getCustomization();
    const lorry = economy.getCarDef(economy.state.activeCarId).group === 'special';
    const plate = byId<HTMLInputElement>('garage-plate');
    if (document.activeElement !== plate) plate.value = custom.plateText;
    plate.placeholder = plateNumber(economy.getCarDef(economy.state.activeCarId).archetype);
    byId('garage-plate-row').classList.toggle('hidden', lorry || custom.plate === 'none');
    for (const section of all('#garage-styles [data-style]')) {
      const field = section.dataset.style as StyleField;
      const { options, carsOnly } = styleRow(field);
      // A pattern means nothing without a colour for it
      section.classList.toggle('hidden', (!!carsOnly && lorry) || (field === 'stripeForm' && custom.stripe === 'none'));
      this.replace(section.lastElementChild as HTMLElement, options.map(({ id, label, hex }) => {
        const active = id === custom[field];
        const button = create('button', { type: 'button', className: `choice${active ? ' active' : ''}`, 'aria-pressed': String(active), 'data-key': id });
        if (typeof hex === 'number') {
          const chip = create('i', {});
          chip.style.background = css(hex);
          button.append(chip);
        }
        button.append(label);
        button.addEventListener('click', () => {
          if (!economy.setCustomization(economy.state.activeCarId, field, id)) return;
          this.actions.styled(label);
          this.renderStyles();
        });
        return button;
      }));
    }
  }
}

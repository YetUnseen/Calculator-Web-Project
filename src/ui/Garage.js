import { clamp } from '../core/math.js';
import {
  MAX_UPGRADE_LEVEL, PAINT_SWATCHES, PLAYER_CARS, RIM_STYLES, SPOILER_STYLES, STRIPE_STYLES,
  TINT_STYLES, UNDERGLOW_STYLES, UPGRADE_DEFS
} from '../data/cars.js';
import { all, byId, create, setUpTabs } from './dom.js';
import { formatMoney, formatSpeed } from './format.js';

const STYLE_ROWS = [
  { field: 'rim', row: 'garage-rims-row', options: RIM_STYLES },
  { field: 'spoiler', row: 'garage-spoilers-row', options: SPOILER_STYLES },
  { field: 'tint', row: 'garage-tints-row', options: TINT_STYLES },
  { field: 'stripe', row: 'garage-stripes-row', options: STRIPE_STYLES },
  { field: 'underglow', row: 'garage-underglow-row', options: UNDERGLOW_STYLES }
];

export const repairCost = (damage) => Math.max(20, Math.round(Math.round(damage) * 4));

function statBar(label, percent) {
  const fill = create('div', { className: 'car-bar-fill' });
  fill.style.width = `${clamp(percent, 12, 100).toFixed(0)}%`;
  return create('div', { className: 'car-bar-row' }, [
    create('span', { text: label }), create('div', { className: 'car-bar-track' }, [fill])
  ]);
}

/** Which wheels the engine turns, as car makers write it. */
const driveName = (rearDrive) => (rearDrive === 0 ? 'FWD' : rearDrive === 1 ? 'RWD' : 'AWD');

/** The garage: buying and choosing cars, upgrades, paint and styling. */
export class Garage {
  /**
   * @param {HighwayEconomy} economy
   * @param {object} actions what the choices do to the game: `carChanged`, `upgraded`, `painted`,
   *   `styled` and `repair`, plus `getDamage()` for the current damage, 0 if there is nothing to repair
   */
  constructor(economy, actions) {
    this.economy = economy;
    this.actions = actions;
    this.filter = 'all';
    this.tabs = setUpTabs('.shop-tab-btn', 'data-shop-tab');
    this._filters = all('[data-car-filter]');
    for (const button of this._filters) {
      button.addEventListener('click', () => {
        this.filter = button.dataset.carFilter;
        this._renderCars();
      });
    }
    byId('btn-garage-repair').addEventListener('click', () => {
      if (!economy.spendCash(repairCost(actions.getDamage()))) return;
      actions.repair();
      this.render();
    });
  }

  render() {
    const { economy } = this;
    const specs = economy.getActiveCarSpecs();
    const damage = Math.round(this.actions.getDamage());
    byId('garage-bank').textContent = formatMoney(economy.getBank());
    byId('garage-active-car').textContent =
      `Active: ${specs.name} • ${formatSpeed(specs.topSpeedKmh, economy.settings.metric)}`;
    const repair = byId('btn-garage-repair');
    repair.classList.toggle('hidden', damage <= 0);
    if (damage > 0) {
      repair.textContent = `Repair (${formatMoney(repairCost(damage))})`;
      repair.disabled = economy.getBank() < repairCost(damage);
    }
    this._renderCars();
    this._renderUpgrades();
    this._renderPaints();
    this._renderStyles();
  }

  /** Rebuilds a list, keeping keyboard focus on the same choice. */
  _replace(container, items) {
    const { activeElement } = document;
    const key = container.contains(activeElement) ? activeElement.dataset.key : null;
    container.replaceChildren(...items);
    if (!key) return;
    const again = all('[data-key]', container).find((item) => item.dataset.key === key);
    if (again && !again.disabled) again.focus({ preventScroll: true });
    else container.closest('.shop-body').focus({ preventScroll: true });
  }

  _renderCars() {
    const { economy, filter } = this;
    const cars = PLAYER_CARS.filter((car) => !car.secretUnlock || economy.isOwned(car.id));
    byId('shop-tab-vehicles').textContent = `Vehicles (${cars.length})`;
    byId('filter-cars-all').textContent = `All (${cars.length})`;
    for (const button of this._filters) {
      const active = button.dataset.carFilter === filter;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const shown = filter === 'all' ? cars : cars.filter((car) => car.group === filter);
    this._replace(byId('garage-cars-grid'), shown.map((car) => this._carCard(car)));
  }

  _carCard(car) {
    const { economy } = this;
    const owned = economy.isOwned(car.id);
    const active = car.id === economy.state.activeCarId;
    const secret = !!car.secretUnlock;
    const specs = economy.getCarSpecs(car.id);
    const affordable = economy.getBank() >= car.price;

    const button = create('button', { type: 'button', className: 'hw-btn', 'data-key': car.id });
    if (active) {
      button.textContent = 'Active Vehicle';
      button.disabled = true;
      button.classList.add('hw-btn-primary');
    } else if (owned) {
      button.textContent = 'Select Vehicle';
      if (secret) button.classList.add('hw-btn-gold');
    } else {
      button.textContent = affordable ? `Buy for ${formatMoney(car.price)}` : `Need ${formatMoney(car.price - economy.getBank())} more`;
      button.disabled = !affordable;
      if (affordable) button.classList.add('hw-btn-primary');
    }
    button.setAttribute('aria-label', `${car.name}: ${button.textContent}`);
    button.addEventListener('click', () => {
      if (!economy.buyCar(car.id).ok) return;
      this.actions.carChanged(owned ? `Selected ${car.name}` : `Purchased ${car.name}!`);
      this.render();
    });

    const badge = owned ? (secret ? 'UNLOCKED' : 'OWNED') : formatMoney(car.price);
    const classes = ['car-shop-card', active && 'active-car', secret && 'secret-card'].filter(Boolean).join(' ');
    return create('div', { className: classes }, [
      create('div', { className: 'car-shop-top' }, [
        create('div', {}, [
          create('div', { className: 'car-shop-cat', text: car.category }),
          create('div', { className: 'car-shop-name', text: car.name })
        ]),
        create('span', { className: 'car-shop-price', text: badge })
      ]),
      create('p', { className: 'car-shop-desc', text: car.desc }),
      create('div', {
        className: 'car-stat-line',
        text: `${formatSpeed(specs.topSpeedKmh, economy.settings.metric)} · 0-100: ${specs.zeroTo100Sec.toFixed(1)}s · ${driveName(specs.chassis.rearDrive)}`
      }),
      create('div', { className: 'car-bars' }, [
        statBar('Top Speed', ((specs.topSpeedKmh - 170) / 285) * 100),
        statBar('Accel', ((specs.accelPower - 4.5) / 14.5) * 100),
        statBar('All-Weather', ((specs.weatherGripMult - 0.9) / 0.7) * 100)
      ]),
      button
    ]);
  }

  _renderUpgrades() {
    const { economy } = this;
    const { activeCarId } = economy.state;
    const levels = economy.getUpgrades();
    this._replace(byId('garage-upgrades-grid'), Object.entries(UPGRADE_DEFS).map(([key, upgrade]) => {
      const level = levels[key];
      const cost = economy.getUpgradeCost(activeCarId, key);
      const affordable = cost !== null && economy.getBank() >= cost;
      const button = create('button', {
        type: 'button',
        className: `hw-btn${affordable ? ' hw-btn-primary' : ''}`,
        text: cost === null ? 'MAX LEVEL' : `Upgrade (${formatMoney(cost)})`,
        'data-key': key,
        disabled: !affordable
      });
      button.setAttribute('aria-label', `${upgrade.label}: ${button.textContent}`);
      button.addEventListener('click', () => {
        const result = economy.buyUpgrade(activeCarId, key);
        if (!result.ok) return;
        this.actions.upgraded(`${upgrade.label} Lv ${result.level}`);
        this.render();
      });
      const pips = Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) =>
        create('span', { className: `upgrade-pip${i < level ? ' filled' : ''}` }));
      return create('div', { className: 'upgrade-card' }, [
        create('div', { className: 'upgrade-top' }, [
          create('div', {}, [
            create('strong', { text: upgrade.label }),
            create('span', { className: 'upgrade-cat-tag', text: upgrade.category })
          ]),
          create('span', { className: 'upgrade-lvl', text: `LVL ${level}/${MAX_UPGRADE_LEVEL}` })
        ]),
        create('div', { className: 'upgrade-pips' }, pips),
        create('div', { className: 'upgrade-effect', text: upgrade.effectText }),
        button
      ]);
    }));
  }

  _renderPaints() {
    const { economy } = this;
    const current = economy.getPaint();
    this._replace(byId('garage-paints-row'), PAINT_SWATCHES.map(({ hex, name }) => {
      const dot = create('button', {
        type: 'button', className: `paint-dot${hex === current ? ' active' : ''}`, title: name,
        'aria-label': `${name} paint`, 'aria-pressed': String(hex === current), 'data-key': hex
      });
      dot.style.background = `#${hex.toString(16).padStart(6, '0')}`;
      dot.addEventListener('click', () => {
        economy.setPaint(economy.state.activeCarId, hex);
        this.actions.painted(hex);
        this._renderPaints();
      });
      return dot;
    }));
  }

  _renderStyles() {
    const { economy } = this;
    const custom = economy.getCustomization();
    for (const { field, row, options } of STYLE_ROWS) {
      this._replace(byId(row), options.map(({ id, label }) => {
        const active = id === custom[field];
        const button = create('button', {
          type: 'button', className: `trans-pill-btn${active ? ' active' : ''}`, text: label,
          'aria-pressed': String(active), 'data-key': id
        });
        button.addEventListener('click', () => {
          if (!economy.setCustomization(economy.state.activeCarId, field, id)) return;
          this.actions.styled(`Applied ${label}`);
          this._renderStyles();
        });
        return button;
      }));
    }
  }
}

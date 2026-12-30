import { draft } from '../blueprint';
import { FINISH } from '../bodyParts';

/** The tractor, after the Peterbilt 379: a long square bonnet, a tall chrome grille, an upright cab and a sleeper. */
const TRACTOR = 6.2;
const tractor = draft({
  size: [TRACTOR, 2.55, 3.3, 4.8, 0.98],
  clearance: 0.42,
  top: [[0, 1.9], [0.04, 1.94], [0.2, 1.97], [2.55, 2.12], [2.76, 2.15], [2.95, 2.55], [3.08, 2.78], [3.2, 2.87], [3.5, 2.92], [4.18, 2.94], [4.24, 3.16], [4.34, 3.25], [4.6, 3.3], [5.9, 3.3], [6.12, 3.27], [6.2, 3.2]],
  belt: [[0, 1.84], [0.2, 1.9], [2.5, 2.02], [2.8, 2.0], [3.4, 1.98], [6.2, 1.98]],
  plan: [[0, 0.56], [0.1, 0.585], [1.4, 0.66], [2.45, 0.74], [2.68, 0.84], [2.84, 1.06], [3.0, 1.1], [4.18, 1.1], [4.28, 1.2], [6.1, 1.2], [6.2, 1.16]],
  roof: [[0, 0.47], [2.5, 0.63], [2.74, 0.8], [2.95, 0.98], [3.2, 0.94], [4.18, 0.95], [4.3, 1.08], [6.2, 1.08]],
  floor: [[0, 0.92], [2.4, 0.92], [2.75, 0.72], [4.4, 0.72], [4.7, 0.92], [6.2, 0.92]],
  cabin: [2.72, 3.12, 7.4, 8.0],
  nose: [[0.8, 0.03], [1.0, 0], [1.7, 0.015], [2.0, 0.03]],
  tail: [[0.8, 0], [3.4, 0]],
  bow: [0.02, 0], round: [0.05, 0.05], lip: 0.03,
  tuck: 0.012, shoulder: 0.012, flares: [0, 0], waist: 0,
  glass: [[[3.02, 2.1, 0.03], [3.06, 2.4, 0.04], [3.2, 2.66, 0.06], [3.88, 2.68, 0.05], [3.9, 2.05, 0.05], [3.3, 2.04, 0.08]]],
  doors: [2.92, 4.0], frame: 0.035,
  sill: 0.06, handles: [[3.7, 1.72, 'chrome']],
  lamps: [[0.94, 1.12], [0.9, 1.0]],
  plates: [null, 1.5],
  exhaust: [],
  mirror: { at: 2.98, up: 0.3, size: 1.75, color: 'black' }, aerial: false, reach: [0.12, 0.1],
  wheels: { spokes: 10, form: 'dish', width: [0.08, 0.08], size: 0.6, hollow: 0.1 },
  noRearGlass: true,
  paint({ side, top, front }) {
    // Hinged bonnet with a row of louvres, chrome strips along cab and sleeper
    side.seam([[2.62, 0.95], [2.62, 2.08]]);
    side.line('chrome', [[0.1, 1.86], [2.5, 1.985]], 0.016);
    for (let k = 0; k < 7; k++) side.fill('black', [[1.95 + k * 0.07, 1.36, 0.01], [1.95 + k * 0.07, 1.62, 0.01], [1.975 + k * 0.07, 1.62, 0.01], [1.975 + k * 0.07, 1.36, 0.01]]);
    side.fill('satin', [[2.7, 0.7], [2.7, 0.94], [6.2, 0.94], [6.2, 0.7]]);
    side.line('chrome', [[2.76, 0.96], [6.2, 0.96]], 0.03);
    side.seam([[4.21, 0.95], [4.21, 3.1]]);
    side.fill('gloss', [[4.95, 2.36, 0.05], [4.95, 2.68, 0.05], [5.4, 2.68, 0.05], [5.4, 2.36, 0.05]], 0.03);
    side.seam([[4.55, 1.0], [4.55, 1.72], [5.85, 1.72], [5.85, 1.0]]);
    for (let k = 0; k < 14; k++) {
      side.disc('grey', 4.35 + k * 0.13, 1.92, 0.007).disc('grey', 4.35 + k * 0.13, 3.0, 0.007);
      if (k < 9) side.disc('grey', 3.0 + k * 0.13, 1.0, 0.007);
    }
    top.line('chrome', [[0.05, 0], [2.68, 0]], 0.02);
    top.seam([[2.62, -0.1], [2.62, 0.8]]);
    // Upright bars in a chrome shell, with an oval badge above
    front.fill('chrome', [[-0.1, 0.9], [-0.1, 1.86], [0.5, 1.86, 0.06], [0.56, 1.78, 0.04], [0.56, 0.9, 0.02]]);
    front.grille([[-0.1, 0.94], [-0.1, 1.74], [0.5, 1.74, 0.02], [0.5, 0.94, 0.02]], 'bars', 0.034, 'chrome', 0.34, 0);
    front.line('chrome', [[0, 0.94], [0, 1.76]], 0.034);
    front.fill('gloss', [[-0.1, 1.775, 0.02], [-0.1, 1.825, 0.02], [0.11, 1.825, 0.024], [0.11, 1.775, 0.024]]);
  },
  parts(b, at) {
    // Two flat panes, a chrome visor above them, lamps on the roof
    const foot = [0, at.top(2.76) + 0.012, at.z(2.75)], head = [0, at.top(3.1) + 0.004, at.z(3.07)];
    b.use(FINISH.gloss).bar(foot, head, 0.018, 8);
    b.use(FINISH.chrome);
    for (let k = 0; k < 8; k++) {
      const x0 = -0.98 + k * 0.245, x1 = x0 + 0.245, bend = (x: number) => 0.06 * (x / 0.98) ** 2;
      b.face([x0, 2.68 - bend(x0), at.z(2.78 + bend(x0))], [x1, 2.68 - bend(x1), at.z(2.78 + bend(x1))], [x1, 2.86 - bend(x1), at.z(3.08)], [x0, 2.86 - bend(x0), at.z(3.08)]);
      b.face([x0, 2.68 - bend(x0), at.z(2.78 + bend(x0))], [x0, 2.86 - bend(x0), at.z(3.08)], [x1, 2.86 - bend(x1), at.z(3.08)], [x1, 2.68 - bend(x1), at.z(2.78 + bend(x1))]);
    }
    for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) b.use({ color: 0xffa030, rough: 0.3, glow: -3 }).at(x, at.top(3.3) + 0.035, at.z(3.3), () => b.lathe([[0.05, -0.05], [0.045, 0.02], [0, 0.04]], 12), 0.4);
    // Steps up to the cab, over the tanks
    at.both((s) => {
      b.use(FINISH.metal);
      for (const [y, z] of [[0.98, 3.5], [0.52, 3.5]]) b.at(s * 1.17, y, at.z(z), () => b.box(0.24, 0.025, 0.62, 0.006));
      // Grab rails beside the doors
      b.use(FINISH.chrome).bar([s * 1.15, 1.35, at.z(4.1)], [s * 1.15, 2.4, at.z(4.1)], 0.016, 8);
    });
  }
});

export const truck379 = { ...tractor, span: [0, TRACTOR] as const, tall: 3.3 };

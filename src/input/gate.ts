/** The pattern of a six-speed stick: every gear's column from the left, and its row: 0 at the top, 1 at the bottom. Reverse is -1. */
const GATE: readonly (readonly [gear: number, column: number, row: number])[] = [[1, 0, 0], [2, 0, 1], [3, 1, 0], [4, 1, 1], [5, 2, 0], [6, 2, 1], [-1, 3, 1]];
/** The size of the picture, where its first column and its two rows are, and how far the columns are apart. */
export const GATE_SIZE = { width: 156, height: 112, left: 24, top: 24, bottom: 88, step: 36 } as const;
const MIDDLE = (GATE_SIZE.top + GATE_SIZE.bottom) / 2;
/** This much of the height between the rows is neutral. */
const NEUTRAL = 0.3;

/** Where a gear is in the picture. Neutral, 0, is in the middle. */
export function placeOf(gear: number): readonly [x: number, y: number] {
  const slot = GATE.find(([one]) => one === gear), { left, step, top, bottom } = GATE_SIZE;
  return slot ? [left + slot[1] * step, slot[2] ? bottom : top] : [left + step, MIDDLE];
}

/** The gear at a place in the picture, 0 between the rows. Past an edge it is the nearest one. */
export function gearAt(x: number, y: number) {
  const { left, step, top, bottom } = GATE_SIZE, up = (y - MIDDLE) / (bottom - top);
  if (Math.abs(up) < NEUTRAL / 2) return 0;
  const row = up > 0 ? 1 : 0, last = row ? 3 : 2, column = Math.max(0, Math.min(last, Math.round((x - left) / step)));
  return GATE.find(([, c, r]) => c === column && r === row)![0];
}

/** The lines along which it moves, as the path of a picture. */
export function gatePath() {
  const { left, step, top, bottom } = GATE_SIZE;
  return [`M${left} ${MIDDLE}H${left + 3 * step}`, ...[0, 1, 2].map((c) => `M${left + c * step} ${top}V${bottom}`), `M${left + 3 * step} ${MIDDLE}V${bottom}`].join('');
}

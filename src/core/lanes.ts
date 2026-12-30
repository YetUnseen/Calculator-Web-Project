/** How wide a lane is, in metres. */
export const LANE = 4.1;
/** How wide the lanes of the plans are: everything beside the road was measured out for those. */
const PLAN = 3.7;
const GAIN = LANE / PLAN;
/** Where the lanes of the plans begin and end: the other direction's three, our four and the one for exits. */
const [OTHER_FROM, OTHER_TO, OURS] = [-23.55, -12.45, 7.4];

/** Where a place across the road, in metres right of its middle on the plans, really is. Between lanes nothing is stretched. */
export function wide(d: number) {
  if (d >= -OURS) return d <= OURS + PLAN ? d * GAIN : d + (OURS + PLAN) * (GAIN - 1);
  const ours = OURS * (GAIN - 1);
  if (d > OTHER_TO) return d - ours;
  return Math.max(d, OTHER_FROM) * GAIN - OTHER_TO * (GAIN - 1) - ours + Math.min(0, d - OTHER_FROM);
}

/** The place on the plans of a real one. */
export function narrow(d: number) {
  let low = d - 6, high = d + 6;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (wide(middle) < d) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

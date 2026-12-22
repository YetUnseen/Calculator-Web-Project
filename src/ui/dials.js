const SVG = 'http://www.w3.org/2000/svg';
const START_DEG = -135;
const SWEEP_DEG = 270;

export const dialAngle = (frac) => START_DEG + frac * SWEEP_DEG;

function svg(tag, attributes, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

/**
 * Draws the scale of a round gauge. Every other mark is long and has a number.
 * @param {object} dial centre, outer radius, long and short inner radii and label radius
 * @param {number} marks number of gaps between marks
 * @param {(i: number) => string} label the number at mark `i`
 * @param {number} [redFrom] first mark in the red
 */
export function drawDialScale(group, { center, outer, long, short, labels }, marks, label, redFrom = Infinity) {
  const parts = [];
  for (let i = 0; i <= marks; i++) {
    const angle = (dialAngle(i / marks) * Math.PI) / 180;
    const x = (r) => (center + Math.sin(angle) * r).toFixed(1);
    const y = (r) => (center - Math.cos(angle) * r).toFixed(1);
    const major = i % 2 === 0;
    const red = i >= redFrom;
    const inner = major ? long : short;
    parts.push(svg('line', {
      x1: x(inner), y1: y(inner), x2: x(outer), y2: y(outer),
      class: red ? 'dial-tick-red' : major ? 'dial-tick-major' : 'dial-tick-minor'
    }));
    if (major) {
      parts.push(svg('text', { x: x(labels), y: y(labels), class: `dial-tick-label${red ? ' dial-tick-label-red' : ''}` }, label(i)));
    }
  }
  group.replaceChildren(...parts);
}

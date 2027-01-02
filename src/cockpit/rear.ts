import type { Finish } from '../render/Builder';
import type { CabinBuilder } from './CabinBuilder';
import { STUFF } from './cabinMaterial';
import type { CabinDesign } from './cabins';
import type { Room } from './Room';
import { buildBench } from './seats';
import { sheet } from './sheet';
import { buildCage } from './shell';

/** What lies behind the front seats, for those who look in: a bench, a shelf under the rear window, or the engine. */
export function buildRear(b: CabinBuilder, room: Room, design: CabinDesign) {
  const { lines, eye, truck, crown, floor, hip } = room, { shape } = lines.body, z = room.seatZ;
  const end = lines.z(Math.min(shape.cabin[3], 0.99)), second = z + 0.8;
  const four = !truck && shape.windows.length > 1 && lines.z(crown) > second - 0.42 && !shape.midEngine;
  const wall = four ? second + 0.3 : z + 0.42, sill = (at: number) => lines.belt(lines.t(at));
  if (four) buildBench(b, second, hip + 0.02, Math.min(eye.y - 0.07, lines.top(lines.t(second + 0.25)) - 0.16), lines.half(lines.t(second)) - 0.17, design);
  const cloth: Finish = { color: design.dash, rough: 0.95, grain: STUFF.suede };
  b.use(cloth);
  if (shape.bed || truck) sheet(b, 2, 5, (i, j) => [((j / 4) * 2 - 1) * (lines.half(lines.t(end)) - 0.08), i ? sill(end) : floor, end - 0.06]);
  else {
    const low = shape.midEngine ? -0.1 : -0.03;
    sheet(b, 9, 9, (i, j) => {
      const at = wall + ((Math.max(end, wall + 0.1) - wall) * i) / 8, t = lines.t(at);
      return [((j / 8) * 2 - 1) * (lines.half(t) - 0.06), Math.min(sill(at) + low, lines.top(t) - 0.05), at];
    });
    sheet(b, 2, 5, (i, j) => [((j / 4) * 2 - 1) * (lines.half(lines.t(wall)) - 0.06), i ? sill(wall) + low : floor, wall]);
    if (shape.midEngine && end - wall > 0.5) buildEngine(b, wall + 0.14, end - 0.12, sill(wall) + low, design.stitch);
  }
  if (design.cage) buildCage(b, room, wall - 0.05, end);
}

/** What lies under the rear window of a car with its engine in the middle. */
function buildEngine(b: CabinBuilder, from: number, to: number, y: number, color: number) {
  const long = Math.min(0.62, to - from), z = from + long / 2;
  b.use({ color: 0x15171a, rough: 0.45, metal: 0.4, grain: STUFF.soft }).at(0, y + 0.01, z, () => b.box(0.62, 0.05, long, 0.02));
  for (const side of [1, -1]) {
    b.use({ color, rough: 0.5, metal: 0.2 }).at(side * 0.2, y + 0.055, z, () => b.box(0.17, 0.07, long * 0.86, 0.025), 0, 0, side * 0.3);
    b.use({ color: 0xaab1b6, rough: 0.3, metal: 1 });
    for (let k = 0; k < 5; k++) b.bar([side * 0.05, y + 0.12, z - long * 0.34 + k * long * 0.17], [side * 0.17, y + 0.075, z - long * 0.34 + k * long * 0.17], 0.02, 10);
  }
  b.use({ color: 0x1b1e21, rough: 0.24, grain: STUFF.carbon }).at(0, y + 0.13, z, () => b.box(0.13, 0.055, long * 0.88, 0.024));
}

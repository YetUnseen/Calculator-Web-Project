import { Matrix4, Vector3 } from 'three';
import { BONE, type CabinBuilder } from './CabinBuilder';
import { STUFF } from './stuff';
import type { CabinDesign } from './cabins';
import { buildDash, type DashPlaces } from './dash';
import { buildHandbrake, buildLever } from './levers';
import { buildRear } from './rear';
import type { Room } from './Room';
import { buildDriver, buildSeat } from './seats';
import { buildCeiling, buildDoors, buildFloor, buildRoof, buildSides } from './shell';
import { roundRect, slab } from './sheet';
import { buildWheel, type Rim } from './wheel';
import type { WiperPlan } from './Windscreen';

/** Where things are fixed that move or are alive in a cabin. */
export interface Fixtures extends DashPlaces {
  /** How high the knob of the gear lever is over its pivot, or null where no hand is needed. */
  knob: number | null;
  /** The feet of the wipers, each in the plane it turns in. */
  wipers: Matrix4[];
}

/** How the wipers lie on the glass and how far they turn. */
export function planWipers({ glass }: Room): WiperPlan {
  const [, footY, footZ] = glass(0, 0), [, topY, topZ] = glass(0, 1), [width] = glass(1, 0.4);
  const length = Math.min(0.62, Math.hypot(topY - footY, topZ - footZ) * 0.84);
  // At rest they lie along the foot of the glass and end just short of its edge
  const first = length - width + 0.07;
  return { pivots: [first, Math.min(width * 0.86, first + length * 0.96)], length, swing: 1.75 };
}

/** Where the inside mirror hangs. */
export function mirrorAt({ glass, eye }: Room) {
  const [, top, edge] = glass(0.1, 1), y = top - 0.112;
  // As far ahead as the glass allows, for cars in which one sits close to it
  let v = 1;
  while (v > 0.4 && glass(0.1, v)[1] > y + 0.035) v -= 0.02;
  return { x: -0.07, y, z: Math.max(glass(0.1, v)[2] + 0.05, Math.min(edge - 0.075, eye.z - 0.48)), tilt: 0.06, turn: -0.42 };
}

function buildMirror(b: CabinBuilder, room: Room) {
  if (room.truck) return;
  const { x, y, z, tilt, turn } = mirrorAt(room), across = x / room.glass(1, 1)[0];
  // Its foot sticks to the glass right ahead of it, or above it where the glass is further back
  let v = 1;
  while (v > 0.4 && room.glass(across, v)[2] > z - 0.035) v -= 0.02;
  const [gx, gy, gz] = room.glass(across, v);
  b.use({ color: 0x0e0f11, rough: 0.5, grain: STUFF.soft });
  b.at(x, y, z, () => slab(b, roundRect(0.258, 0.07, 0.022), 0.03, 0.005), tilt, turn);
  b.bar([x, y + 0.008, z - 0.02], [gx, gy - 0.004, gz + 0.004], 0.0085, 12);
  b.at(gx, gy - 0.006, gz + 0.006, () => slab(b, roundRect(0.034, 0.05, 0.012), 0.014, 0.004), -1.1);
}

function buildWipers(b: CabinBuilder, { glass }: Room, plan: WiperPlan) {
  const [edge] = glass(1, 0);
  return plan.pivots.map((x, i) => {
    // Each turns in the plane through its foot, its tip at rest, and the glass above
    const foot = new Vector3(...glass(x / edge, 0.01)), tip = new Vector3(...glass((x - plan.length) / edge, 0.01)), high = new Vector3(...glass(x / edge, 0.8));
    const across = tip.subVectors(foot, tip).normalize(), up = high.sub(foot);
    up.addScaledVector(across, -up.dot(across)).normalize();
    b.on(i ? BONE.rightWiper : BONE.leftWiper, () => {
      b.use({ color: 0x0b0c0d, rough: 0.55 }).bar([0, -0.012, -0.022], [-plan.length * 0.52, 0.004, -0.026], 0.006, 8);
      b.at(-plan.length * 0.54, 0, -0.016, () => b.box(plan.length * 0.92, 0.009, 0.012, 0.003));
    });
    return new Matrix4().makeBasis(across, up, new Vector3().crossVectors(across, up)).setPosition(foot);
  });
}

/** Everything inside a car but its screens and mirrors: what the driver sees, and what others see through the windows. */
export function buildInterior(b: CabinBuilder, room: Room, design: CabinDesign, rim: Rim, plan: WiperPlan): Fixtures {
  const { truck, driverX, wheel, eye, seatZ, hip } = room;
  const places = buildDash(b, room, design);
  buildDoors(b, room, design);
  buildFloor(b, room, design);
  buildWheel(b, rim, design, wheel, truck);
  const knob = buildLever(b, design, places.lever, truck);
  if (design.handbrake) buildHandbrake(b, places.handbrake, truck);
  // The driver may look round: both seats and what is behind them are there for everybody
  for (const side of [1, -1]) buildSeat(b, side * driverX, seatZ, hip, eye.y - 0.02, design);
  buildRear(b, room, design);
  buildMirror(b, room);
  const wipers = buildWipers(b, room, plan);
  b.into('own', () => {
    buildRoof(b, room, design);
    buildSides(b, room, design);
  });
  b.into('others', () => buildCeiling(b, room, design));
  b.into('person', () => buildDriver(b, eye, hip, { ...wheel, r: rim.r }));
  return { ...places, knob, wipers };
}

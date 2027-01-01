import { Vector3 } from 'three';
import { clamp } from '../core/math';
import type { Lines } from '../vehicles/bodyGeometry';
import type { CabinDesign } from './cabins';
import type { Glass } from './glass';
import type { Glasshouse } from './windowLight';

/** How far the edge of the roof's lining hangs below the top of the windscreen, and how steeply one looks up to it. */
export const HEADER = 0.045;
const HEADER_SLOPE = Math.tan((21 * Math.PI) / 180);

/** Where things are in a cabin, worked out from the lines of the body around it. */
export class Room {
  readonly lines: Lines;
  readonly glass: Glass;
  readonly truck: boolean;
  /** Foot and top of the windscreen, and the end of the roof, as shares of the car's length. */
  readonly cowl: number;
  readonly brow: number;
  readonly crown: number;
  /** Where the driver's eyes are. */
  readonly eye = new Vector3();
  readonly driverX: number;
  readonly floor: number;
  /** The edge of the dash above the driver's knees, and half the dash's width. */
  readonly deck: { y: number; z: number };
  readonly half: number;
  /** Middle of the steering wheel, and how far it leans. */
  readonly wheel: { x: number; y: number; z: number; tilt: number };
  /** How high one sits, and where the back of the cushion is. */
  readonly hip: number;
  readonly seatZ: number;
  readonly house: Glasshouse;

  /** How much lower the dash is at the doors than in the middle, so that it stays below the window sills. */
  private readonly sag: number;

  /** @param glass where the windscreen is */
  constructor(lines: Lines, { seat }: CabinDesign, glass: Glass) {
    this.lines = lines;
    this.glass = glass;
    const { body } = lines, { shape } = body;
    const [cowl, brow, crown, back] = shape.cabin;
    this.cowl = cowl;
    this.brow = brow;
    this.crown = Math.min(crown, 1);
    const truck = this.truck = body.z1 - body.z0 < body.length - 1;
    const driverX = this.driverX = -body.width * (truck ? 0.24 : 0.195);
    const [, browY, browZ] = glass(driverX / Math.abs(glass(1, 1)[0]), 1);
    let eyeZ = browZ + (truck ? 0.42 : seat ?? 0.33), eyeY = 0;
    for (let k = 0; k < 3; k++) {
      // Tall cars leave more air over the head. One sits so that the edge of the roof shows at the upper end of the picture
      const roof = lines.top(lines.t(eyeZ));
      eyeY = truck ? Math.min(lines.belt((cowl + brow) / 2) + 0.5, roof - 0.19) : roof - 0.2 - 0.16 * (roof - 1.165);
      if (!truck && seat === undefined) eyeZ = browZ + clamp((browY - HEADER - eyeY) / HEADER_SLOPE, 0.27, 0.46);
    }
    this.eye.set(driverX, eyeY, eyeZ);
    this.floor = body.clearance + (truck ? 0.75 : 0.1);
    const deck = this.deck = { y: eyeY - (truck ? 0.3 : 0.245), z: eyeZ - (truck ? 0.78 : 0.74) };
    this.half = this.wall(lines.t(Math.max(lines.z(cowl) + 0.1, deck.z - 0.2))) - 0.02;
    this.sag = Math.max(0.016, deck.y - lines.belt(lines.t(deck.z)) + 0.04);
    this.wheel = { x: driverX, y: deck.y - 0.05, z: deck.z + (truck ? 0.2 : 0.185), tilt: truck ? -0.62 : -0.38 };
    this.hip = Math.max(this.floor + 0.16, eyeY - 0.63);
    this.seatZ = eyeZ + 0.13;
    this.house = {
      foot: lines.z(cowl), brow: lines.z(brow), pillar: lines.z(shape.doors[1] ?? crown), crown: lines.z(this.crown), back: lines.z(Math.min(back, 1)),
      floor: this.floor, belt: lines.belt((cowl + brow) / 2), roof: lines.top(Math.min(brow + 0.08, crown)) - 0.01,
      sill: lines.half(brow) - 0.03, top: lines.roofHalf(brow), deck: { y: deck.y, z: deck.z - 0.05 }
    };
  }

  /** How much lower the dash is at a distance from the middle. */
  drop(x: number) {
    return this.sag * Math.min(1.3, Math.abs(x / this.half)) ** 3.4;
  }

  /** How far from the middle the inside of the body is, at the height of the window sills. */
  wall(t: number) {
    const { lines } = this, { design } = lines.body.shape;
    return design ? lines.half(t) * (1 - design.shoulder) - 0.035 : lines.half(t);
  }

  /** How far from the middle the inside of the car's side is, at a place along it and a height. */
  side(z: number, y: number) {
    const { lines } = this, t = lines.t(z), belt = lines.belt(t), foot = this.wall(t) - 0.012, roof = lines.roofHalf(t);
    const u = clamp((y - belt) / Math.max(lines.rail(t) - belt, 0.05), 0, 1.3);
    return foot + (roof + (foot - roof) * 0.1 - foot) * u + Math.sin(Math.min(u, 1) * Math.PI) * 0.018;
  }

}

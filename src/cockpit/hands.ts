import type { Finish } from '../render/Builder';
import { BONE, type CabinBuilder } from './CabinBuilder';
import { STUFF } from './cabinMaterial';
import { partOf, roles } from './parts';
import { sheet } from './sheet';
import { UPPER } from './Arms';

const SLEEVE: Finish = { color: 0x14171c, rough: 0.92, grain: STUFF.suede };
/** What the gloves and sleeves are made of, by the names from `tools/blender/cabinlib.py`. Those of a bare hand are here as well. */
const FINISHES: Record<string, Finish> = {
  leather: { color: 0x211d1b, rough: 0.5, grain: STUFF.leather },
  insert: { color: 0x4b3526, rough: 0.55, grain: STUFF.leather },
  stitch: { color: 0x8f8069, rough: 0.8 },
  skin: { color: 0xa87455, rough: 0.55 },
  flush: { color: 0xa0634c, rough: 0.52 },
  nail: { color: 0xbf8f78, rough: 0.3 },
  cloth: SLEEVE,
  dark: { color: 0x0c0e11, rough: 0.9 }
};

/** The driver's gloves, sleeves and upper arms, each in the space that `Arms` moves. Gives whether there are any. */
export function buildHands(b: CabinBuilder): boolean {
  const glove = partOf('glove', b.fine), sleeve = partOf('sleeve', b.fine);
  if (!glove || !sleeve) return false;
  const finishes = roles.map((role) => FINISHES[role] ?? FINISHES.dark);
  for (const [left, hand, arm, upper] of [[true, BONE.leftHand, BONE.leftArm, BONE.leftShoulder], [false, BONE.rightHand, BONE.rightArm, BONE.rightShoulder]] as const) {
    b.on(hand, () => b.part(glove, finishes, left));
    b.on(arm, () => b.part(sleeve, finishes, left));
    b.on(upper, () => {
      // Round at the elbow, and on into the shoulder
      const sides = b.fine ? 20 : 8, rows = [[-0.052, 0.004], [-0.046, 0.026], [-0.03, 0.043], [0, 0.053], [UPPER * 0.5, 0.058], [UPPER, 0.064], [UPPER + 0.04, 0.05]];
      b.use(SLEEVE);
      sheet(b, rows.length, sides + 1, (i, j) => {
        const [z, r] = rows[i], a = (j / sides) * Math.PI * 2;
        return [Math.cos(a) * r, Math.sin(a) * r, z];
      });
    });
  }
  return true;
}

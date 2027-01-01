import { BufferAttribute, BufferGeometry } from 'three';
import { Builder, type Finish, type Point2 } from '../render/Builder';

/** What moves in the cabin. Everything is one mesh, drawn in one go: every point says which of these it hangs on. */
export const BONE = {
  still: 0, wheel: 1, leftPaddle: 2, rightPaddle: 3, leftHand: 4, leftArm: 5, leftShoulder: 6, rightHand: 7, rightArm: 8, rightShoulder: 9, lever: 10, handbrake: 11, leftWiper: 12, rightWiper: 13
} as const;
export type Bone = (typeof BONE)[keyof typeof BONE];
export const BONES = 14;

/**
 * Who sees what: only the driver, everybody if somebody drives, everybody, only others, and others if somebody drives.
 * In this order, so that each sees one piece: from `own` to `both`, from `hands` to `person`, or from `both` to `others`.
 */
export const SECTIONS = ['own', 'hands', 'both', 'others', 'person'] as const;
export type Section = (typeof SECTIONS)[number];

/** A part modelled in Blender. */
export interface Part {
  points: Float32Array;
  normals: Float32Array;
  /** What each point is made of: a number in the list of materials it is drawn with. */
  roles: Uint8Array;
  /** How much light gets to each point between the parts around it, 0 to 1. */
  open: Float32Array;
  index: Uint16Array;
}

/** Collects the parts of a cabin. */
export class CabinBuilder extends Builder {
  private readonly bones: number[] = [];
  private readonly open: number[] = [];
  private readonly runs: [Section, number][] = [['both', 0]];
  private bone: Bone = BONE.still;
  private section: Section = 'both';
  /** How much light gets to the next points, where something around them keeps it out. */
  private dim = 1;

  /** With all small things, or only what matters, for computers that can do little. */
  readonly fine: boolean;

  constructor(fine = true) {
    super();
    this.fine = fine;
  }

  override vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    this.bones.push(this.bone);
    this.open.push(this.dim);
    return super.vertex(x, y, z, nx, ny, nz);
  }

  override box(w: number, h: number, d: number, bevel = 0) {
    return super.box(w, h, d, this.fine ? bevel : 0);
  }

  override lathe(points: readonly Point2[], sides = 12, sharp = false) {
    return super.lathe(points, this.fine ? sides : Math.max(7, Math.round(sides * 0.4)), sharp);
  }

  /** Draws whatever `draw` adds in the space of something that moves. */
  on(bone: Bone, draw: () => void) {
    const before = this.bone;
    this.bone = bone;
    draw();
    this.bone = before;
    return this;
  }

  /** Draws whatever `draw` adds for some eyes only. */
  into(section: Section, draw: () => void) {
    const before = this.section;
    this.runs.push([this.section = section, this.index.length]);
    draw();
    this.runs.push([this.section = before, this.index.length]);
    return this;
  }

  /** Draws whatever `draw` adds darker, as in a gap. */
  shaded(amount: number, draw: () => void) {
    const before = this.dim;
    this.dim *= amount;
    draw();
    this.dim = before;
    return this;
  }

  /** Adds a part from Blender, made of these materials. */
  part({ points, normals, roles, open, index }: Part, finishes: readonly Finish[]) {
    const start = this.vertexCount, dim = this.dim;
    let role = -1;
    for (let i = 0; i < roles.length; i++) {
      if (roles[i] !== role) this.use(finishes[role = roles[i]]);
      this.dim = dim * open[i];
      this.vertex(points[i * 3], points[i * 3 + 1], points[i * 3 + 2], normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
    }
    this.dim = dim;
    for (let i = 0; i < index.length; i += 3) this.triangle(start + index[i], start + index[i + 1], start + index[i + 2]);
    return this;
  }

  /** The bone each point hangs on. */
  get hangsOn(): readonly number[] {
    return this.bones;
  }

  override build() {
    const geometry = new BufferGeometry(), count = this.vertexCount;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('aSurface', new BufferAttribute(new Float32Array(this.surfaces), 4));
    // Square roots, as eyes see small differences between dark colours
    const colour = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) colour[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, this.colors[i * 3 + c])) * 255);
      colour[i * 4 + 3] = Math.round(Math.min(1, this.open[i]) * 255);
    }
    geometry.setAttribute('aColour', new BufferAttribute(colour, 4, true));
    const index = count > 65535 ? new Uint32Array(this.index.length) : new Uint16Array(this.index.length);
    let at = 0;
    for (const section of SECTIONS) {
      const from = at;
      this.runs.forEach(([name, start], i) => {
        if (name !== section) return;
        const end = this.runs[i + 1]?.[1] ?? this.index.length;
        for (let k = start; k < end; k++) index[at++] = this.index[k];
      });
      geometry.addGroup(from, at - from, SECTIONS.indexOf(section));
    }
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Shows only the sections from one to another. The groups made by `build` only remember where each lies. */
export function showSections(geometry: BufferGeometry, ranges: readonly { start: number; count: number }[], from: Section, to: Section) {
  const first = ranges[SECTIONS.indexOf(from)], last = ranges[SECTIONS.indexOf(to)];
  geometry.setDrawRange(first.start, last.start + last.count - first.start);
}

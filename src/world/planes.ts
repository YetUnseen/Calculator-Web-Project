import { type Material, Mesh, Vector3 } from 'three';
import { Builder } from '../render/Builder';
import type { Glares } from '../render/Glow';
import type { D100Map } from '../sim/d100';

/**
 * Planes that land at Sabiha Gökçen. The line on which they come in to its runway 24 crosses the motorway 240 m before the runway begins,
 * just where the road comes out of the tunnel below the airport. Places are in the metres of the survey.
 */
const THRESHOLD = { x: 35674, y: 80, z: 10630 };
/** From the runway's end to where the planes come from. */
const OUT = { x: 0.8914, z: -0.4531 };
/** Where the motorway runs below that line, how far that is from the runway, and the metres of road from which a plane is seen. */
const CROSSING = 13510, BEFORE = 240, SEEN = [7800, 21500] as const;
/** In metres a second, and how steeply they come down. */
const SPEED = 69, GLIDE = Math.tan((3 * Math.PI) / 180), OVER_THRESHOLD = 15;
/** How far out they turn up, and where they are gone, both in metres before the runway. */
const FAR = 6200, GONE = -1300;
/** Seconds ahead of its loudest moment at which a plane begins to be heard. */
const HEARD_BEFORE = 2.6;

const WHITE = { color: 0xe9edef, rough: 0.3, metal: 0.1 };
const GREY = { color: 0xa9b1b7, rough: 0.35, metal: 0.4 };
const DARK = { color: 0x15191d, rough: 0.15, metal: 0.3 };
const TYRE = { color: 0x1b1c1e, rough: 0.9 };
/** Tails in colours that no airline is meant by. */
const LIVERIES = [0xc8472b, 0x1f5fa8, 0x12897b, 0xe0a021];
const FLAT = -Math.PI / 2;

/** An airliner for 180 people with its wheels out, its nose towards -z and its middle at 0. */
function airliner(colour: number) {
  const b = new Builder(), paint = { color: colour, rough: 0.35, metal: 0.1 };
  // The body, from tail to nose
  b.at(0, 0, 18.8, () => {
    b.use(paint).lathe([[0.12, 0], [0.55, 1.6], [1.2, 5], [1.78, 9.2], [1.92, 11]], 20);
    b.use(WHITE).lathe([[1.92, 11], [2, 13], [2, 31.3], [1.9, 33.4], [1.55, 35.3], [1, 36.7], [0.45, 37.4], [0, 37.6]], 20);
  }, FLAT);
  b.use(WHITE).at(0, -1.55, 0.6, () => b.box(3.3, 1.3, 11, 0.5));
  b.use(DARK);
  for (const side of [-1, 1]) b.at(side * 1.9, 0.62, -1, () => b.box(0.16, 0.26, 25));
  b.at(0, 0.95, -16.55, () => b.box(1.9, 0.42, 1.3, 0.1), 0.4);
  for (const side of [1, -1]) {
    b.at(side * 1.2, -1.25, 0, () => {
      b.use(WHITE).at(0, 0, 0, () => b.plate([[0, -3.9], [5.2, -3.5], [16.2, -5.1], [16.2, -3.7], [0, 5]], 0.42), FLAT);
      // Flaps and slats are out
      b.use(GREY).at(0, -0.45, 4.5, () => b.plate([[0.4, -1.3], [5, -1.1], [11.5, -1.5], [11.5, 0], [5, 0.9], [0.4, 0.6]], 0.16), FLAT + 0.45);
      b.use(paint).at(16.2, 0.75, 4.5, () => b.box(0.14, 1.9, 1.2, 0.04), 0, 0, -0.15);
    }, 0, 0, side * 0.09, side, 1, 1);
    b.at(side * 5.75, -2.15, -1.4, () => {
      b.use(WHITE).lathe([[0.55, 0], [0.85, 1.2], [1.12, 2.6], [1.15, 3.9], [1, 4.5]], 16);
      b.use(DARK).lathe([[1, 4.5], [0.86, 4.35], [0.3, 4], [0, 4.3]], 16);
    }, FLAT);
    b.use(WHITE).at(0, 0.7, 0, () => b.plate([[0.4, -17.6], [6.2, -18.7], [6.2, -17.3], [0.4, -13.6]], 0.24), FLAT, 0, side * 0.08, side, 1, 1);
    // The wheels
    b.use(GREY).bar([side * 3.8, -1.4, 1.6], [side * 3.8, -3.6, 1.6], 0.16, 8);
    b.use(TYRE).at(side * 3.8 - 0.55, -3.6, 1.6, () => b.post(0.58, 0.58, 1.1, 14), 0, 0, FLAT);
  }
  b.use(GREY).bar([0, -1.6, -12.6], [0, -3.5, -12.6], 0.12, 8);
  b.use(TYRE).at(-0.35, -3.6, -12.6, () => b.post(0.4, 0.4, 0.7, 12), 0, 0, FLAT);
  b.use(paint).at(0, 0, 0, () => b.plate([[-17.8, 0.9], [-10.2, 1.7], [-15.9, 8], [-18.5, 8]], 0.3), 0, Math.PI / 2);
  return b.build();
}

const spot = new Vector3();

export class Planes {
  private readonly planes: Mesh[] = [];
  private shown = 0;
  /** How far the plane still has to go to the runway. */
  private left = GONE;
  private time = 0;
  /** Whether one was sent so that it meets the player at the crossing. */
  private met = false;
  private heard = true;
  /** How loud one that is about to fly over is, for as long as the frame in which it begins to be heard. */
  overhead = 0;

  constructor(private readonly material: Material, private readonly add: (mesh: Mesh) => void) {}

  reset() {
    this.left = GONE;
    this.met = false;
  }

  /** @param speed the player's, in metres a second */
  update(dt: number, map: D100Map | null, s: number, speed: number, origin: Vector3, eye: Vector3, night: number, glares: Glares) {
    this.overhead = 0;
    const at = map?.raw.motorway ? map.where(s) : null;
    const near = at !== null && !at.turn && at.raw.motorway && at.s > SEEN[0] && at.s < SEEN[1];
    if (!near) {
      for (const plane of this.planes) plane.visible = false;
      this.reset();
      return;
    }
    if (!this.planes.length) for (const colour of LIVERIES) {
      const plane = new Mesh(airliner(colour), this.material);
      plane.castShadow = true;
      plane.visible = false;
      // Left over its path: the nose points along -OUT
      plane.rotation.set(0.045, Math.atan2(OUT.x, OUT.z), 0, 'YXZ');
      this.planes.push(plane);
      this.add(plane);
    }
    this.time += dt;
    this.left -= SPEED * dt;
    // It should cross where it is seen ahead, not overhead
    const to = (CROSSING - at.s) * at.way - (at.way > 0 ? 160 : 260), due = to / Math.max(speed, 1);
    if (to < 0) this.met = false;
    // Whoever comes out of the tunnel sees one fly over the road
    const hidden = this.left < -300 || this.left > 4200 || at.raw.tunnelAt(at.s) !== null;
    if (!this.met && to > 0 && speed > 8 && due < (at.way > 0 ? 16 : 70) && hidden) {
      this.met = true;
      this.start(BEFORE + SPEED * due);
    } else if (this.left < GONE) this.start(FAR + Math.random() * 1500);
    const { left } = this, plane = this.planes[this.shown];
    const high = Math.max(3.9, OVER_THRESHOLD + 3.9 + left * GLIDE);
    plane.position.set(THRESHOLD.x + OUT.x * left, THRESHOLD.y + high, THRESHOLD.z + OUT.z * left).sub(origin);
    plane.visible = true;
    plane.updateMatrixWorld();
    // When it is nearest to who listens
    spot.copy(eye).sub(plane.position);
    const ahead = -(spot.x * OUT.x + spot.z * OUT.z), aside = Math.hypot(spot.x + OUT.x * ahead, spot.z + OUT.z * ahead, spot.y);
    if (!this.heard && ahead < SPEED * HEARD_BEFORE) {
      this.heard = true;
      if (ahead > 0) this.overhead = Math.max(0, 1 - aside / 900);
    }
    this.lamps(plane, eye, night, glares);
  }

  private start(left: number) {
    this.planes[this.shown].visible = false;
    this.shown = (this.shown + 1) % this.planes.length;
    this.left = left;
    this.heard = false;
  }

  private lamps(plane: Mesh, eye: Vector3, night: number, glares: Glares) {
    const shine = (x: number, y: number, z: number, size: number, r: number, g: number, b: number) => {
      glares.add(spot.set(x, y, z).applyMatrix4(plane.matrixWorld), size, r, g, b);
    };
    const front = spot.copy(eye).sub(plane.position).normalize().dot(new Vector3(-OUT.x, 0, -OUT.z));
    if (front > 0) for (const side of [-1, 1]) shine(side * 2.6, -1.4, -4.6, 3.4, 9 * front, 8.6 * front, 7.6 * front);
    const beat = this.time % 1.1, k = 0.5 + night * 1.5;
    if (beat < 0.09) shine(0, -2.3, 0, 2.2, 7, 0.3, 0.2);
    if (beat > 0.5 && beat < 0.56) for (const side of [-1, 1]) shine(side * 17.4, 0.4, 5, 2.2, 7, 7.2, 7.6);
    shine(-17.3, 0.4, 3.6, 1, 2.2 * k, 0.08, 0.05);
    shine(17.3, 0.4, 3.6, 1, 0.05, 2 * k, 0.5 * k);
  }
}

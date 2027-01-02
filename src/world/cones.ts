import { InstancedMesh, Matrix4, Vector3, type Material } from 'three';
import { hash01 } from '../core/math';
import { Builder } from '../render/Builder';
import { Flung } from '../sim/fling';
import type { PoliceStop } from '../sim/policeStop';

const ORANGE = { color: 0xe8480f, rough: 0.55 }, WHITE = { color: 0xeceeee, rough: 0.4 }, FOOT = { color: 0x1c1d1f, rough: 0.8 };
const MOST = 12, HIGH = 0.72;
/** Half as wide as a cone, and how high off the ground its middle is. */
const HALF = 0.2, MIDDLE = 0.3;

interface Hitter { s: number; d: number; speed?: number; v?: number; length: number; width: number }

/** The cones of a police check. They fly when somebody drives through them. */
export class Cones {
  readonly mesh: InstancedMesh;
  private seen: PoliceStop | null = null;
  private readonly flung: (Flung | null)[] = [];
  /** How many were just hit, for the sound of it. */
  hit = 0;

  constructor(material: Material) {
    const b = new Builder(), at = (y: number) => 0.155 - (y / HIGH) * 0.125;
    b.use(FOOT).at(0, 0.02, 0, () => b.box(0.4, 0.04, 0.4, 0.01));
    [[0.04, 0.24, ORANGE], [0.24, 0.37, WHITE], [0.37, 0.48, ORANGE], [0.48, 0.58, WHITE], [0.58, HIGH, ORANGE]].forEach(([from, to, finish]) => {
      b.use(finish as typeof ORANGE).lathe([[at(from as number), from as number], [at(to as number), to as number]], 14);
    });
    b.use(ORANGE).lathe([[at(HIGH), HIGH], [0, HIGH]], 14);
    this.mesh = new InstancedMesh(b.build(), material, MOST);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = 0;
  }

  /** @param place turns metres along and across the road into a place in the scene */
  update(dt: number, stop: PoliceStop | null, player: Hitter, others: Iterable<Hitter>, place: (s: number, d: number, up: number, out: Vector3) => Vector3, heading: number) {
    const { mesh, flung } = this;
    this.hit = 0;
    if (stop !== this.seen) {
      this.seen = stop;
      flung.length = 0;
    }
    mesh.count = 0;
    if (!stop) return;
    const { cones } = stop;
    const touch = (car: Hitter) => {
      if (car.s < stop.s - 20 || car.s > stop.s + 60) return;
      cones.forEach(({ s, d }, i) => {
        if (flung[i] || Math.abs(car.s - s) > car.length / 2 + HALF || Math.abs(car.d - d) > car.width / 2 + HALF) return;
        const speed = Math.abs(car.speed ?? car.v ?? 0);
        flung[i] = new Flung(0.02, speed, hash01(s * 3.1 + speed), 0.25 + Math.min(0.45, speed / 70));
        this.hit = Math.max(this.hit, speed);
      });
    };
    touch(player);
    for (const car of others) touch(car);
    for (let i = 0; i < Math.min(cones.length, MOST); i++) {
      const { s, d } = cones[i], flies = flung[i];
      if (!flies) {
        place(s, d, 0, spot);
        mesh.setMatrixAt(mesh.count++, at.makeRotationY(i * 1.3).setPosition(spot));
        continue;
      }
      for (let left = dt; left > 1e-6; left -= 1 / 60) flies.step(Math.min(left, 1 / 60));
      // It tumbles about its middle, and lies on its side in the end
      place(s + flies.along, d + flies.across, (flies.lies ? 0.17 : 0.17 + flies.up), spot);
      at.makeRotationY(-heading + flies.yaw).multiply(step.makeRotationX(flies.lies ? Math.PI / 2 : flies.roll)).multiply(step.makeTranslation(0, -MIDDLE, 0));
      mesh.setMatrixAt(mesh.count++, at.premultiply(step.makeTranslation(spot.x, spot.y, spot.z)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}

const at = new Matrix4(), step = new Matrix4(), spot = new Vector3();

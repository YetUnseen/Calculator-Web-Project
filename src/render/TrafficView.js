import { clamp, lerp } from '../core/math.js';
import { VehiclePool } from '../vehicles/Vehicle.js';

/** Shows the simulated traffic, taking car meshes from a pool as cars come and go. */
export class TrafficView {
  constructor(scene, env, traffic) {
    this.env = env;
    this.traffic = traffic;
    this.pool = new VehiclePool(scene);
    this._shown = new Map();
    this._point = {};
    this._frame = 0;
  }

  /**
   * @param {number} alpha how far to blend from the previous simulation step to the current one
   * @param {number} playerS the player's distance along the road as drawn
   */
  update(dt, alpha, playerS, headlights) {
    const { vehicles, simTime } = this.traffic;
    const frame = ++this._frame;
    const blinkOn = Math.floor(simTime * 2.7) % 2 === 0;

    for (let i = 0; i < vehicles.length; i++) {
      const npc = vehicles[i];
      const s = lerp(npc.prevS, npc.s, alpha);
      const ds = s - playerS;
      if (ds <= -135 || ds >= 575) continue;

      let entry = this._shown.get(npc.id);
      if (!entry) {
        entry = { car: this.pool.acquire(npc.typeKey, npc.paint), frame };
        this._shown.set(npc.id, entry);
      }
      entry.frame = frame;
      const { car } = entry;

      const p = this.env.project(s, lerp(npc.prevD, npc.d, alpha), this._point, 0);
      car.group.position.set(p.x, p.y, p.z);
      car.group.rotation.set(p.pitch, -(p.yaw + lerp(npc.prevYaw, npc.yaw, alpha)), 0);
      car.setTilt(clamp(npc.accel * 0.009, -0.032, 0.026), npc.roll);
      car.rollWheels(npc.v * dt, npc.steerAngle);
      car.setBraking(npc.braking || npc.glareFlashTimer > 0.58);
      car.setBeacons(simTime);

      const hazard = npc.hazardFlashTimer > 0 || (npc.laneState === 'KEEP' &&
        (npc.collisionTimer > 0 || npc.accel < -4.5 || npc.glareFlashTimer > 0));
      let lit = blinkOn;
      if (npc.glareFlashTimer > 0) lit = Math.floor(simTime * 5.2) % 2 === 0;
      else if (npc.hazardFlashTimer > 0) lit = Math.floor(simTime * 4.2) % 2 === 0;
      car.setBlinker(hazard ? 2 : npc.blinkerDir, lit);

      const thanks = npc.courtesyFlashTimer > 0 && Math.floor(simTime * 8) % 2 === 0;
      car.setHeadlights(thanks ? Math.max(headlights, 0.95) : headlights);
    }

    for (const [id, entry] of this._shown) {
      if (entry.frame === frame) continue;
      this.pool.release(entry.car);
      this._shown.delete(id);
    }
  }

  setShadows(on) {
    this.pool.castShadow = on;
    for (const { car } of this._shown.values()) car.body.castShadow = on;
  }
}

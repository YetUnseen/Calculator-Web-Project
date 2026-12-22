import { OPP_LANE_CENTERS } from './layout.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { pickPaint } from '../sim/traffic.js';

export const oncoming = {
  initOncomingTraffic() {
    this.oncomingCars = [];
    const types = ['sedan', 'hatchback', 'semi', 'suv', 'van', 'bus', 'pickup', 'taxi'];
    for (let i = 0; i < types.length; i++) {
      const car = new Vehicle({
        archetype: types[i],
        color: pickPaint(types[i], Math.random)
      });
      car.setHeadlights(0.45);
      this.scene.add(car.group);
      this.oncomingCars.push({
        s: 60 + i * 78,
        d: OPP_LANE_CENTERS[i % OPP_LANE_CENTERS.length],
        speed: 24 + (i % 4) * 3.2,
        flashBackTimer: 0,
        flashBackCooldown: 0,
        car
      });
    }
  },

  updateOncomingTraffic(s0, dt, beamMode) {
    const p = this.projOut;
    const { isNight } = this;
    const baseHl = Math.max(0.35, this.weather.headlightStrength);
    for (let i = 0; i < this.oncomingCars.length; i++) {
      const oc = this.oncomingCars[i];
      oc.s -= oc.speed * dt;
      if (oc.s < s0 - 140) {
        oc.s = s0 + 500 + (i * 41) % 140;
        oc.d = OPP_LANE_CENTERS[(i + Math.floor(s0 * 0.01)) % OPP_LANE_CENTERS.length];
        oc.flashBackTimer = 0;
        oc.flashBackCooldown = 0;
      } else if (oc.s > s0 + 660) {
        oc.s -= 620;
      }
      if (oc.flashBackCooldown > 0) oc.flashBackCooldown = Math.max(0, oc.flashBackCooldown - dt);
      const ds = oc.s - s0;
      const zInfo = this.route.getZoneInfo(oc.s);
      const visible = ds > -135 && ds < 590 && zInfo.zone === 'highway';
      if (visible && isNight && beamMode === 'long' && ds > 28 && ds < 105 && oc.flashBackCooldown <= 0) {
        oc.flashBackTimer = 0.44;
        oc.flashBackCooldown = 9.0;
      }
      oc.car.group.visible = visible;
      if (visible) {
        this.project(oc.s, oc.d, p, 0);
        oc.car.group.position.set(p.x, p.y, p.z);
        oc.car.group.rotation.set(-p.pitch, -p.yaw + Math.PI, 0);
        oc.car.rollWheels(oc.speed * dt, 0);
        if (oc.flashBackTimer > 0) {
          oc.flashBackTimer = Math.max(0, oc.flashBackTimer - dt);
          const pulse = Math.floor((0.44 - oc.flashBackTimer) * 9.0) % 2 === 0;
          oc.car.setHeadlights(pulse ? 2.15 : 0.90);
          if (oc.flashBackTimer === 0) {
            oc.car.setHeadlights(baseHl);
          }
        }
      } else if (oc.flashBackTimer > 0) {
        oc.flashBackTimer = 0;
        oc.car.setHeadlights(baseHl);
      }
    }
  }
};

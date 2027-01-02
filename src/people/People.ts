import { Matrix4, MathUtils, Quaternion, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import type { Drive, Ring } from '../sim/Drive';
import type { Fight, Fighter } from '../sim/fight';
import type { HazardInfo, Npc } from '../sim/types';
import type { CarGlow } from '../vehicles/TrafficView';
import type { Strand } from '../world/RoadNetwork';
import type { World } from '../world/World';
import { Person, type PersonLooks } from './Person';
import type { Act } from './poses';

const SKINS = [0xe0ac86, 0xc98f68, 0xa87455, 0xd49b75, 0x8a5a3e, 0xb9805c];
const HAIRS = [0x17110d, 0x2a1b12, 0x0f0e10, 0x4a3020, 0x6d6862, 0x1f1712];
/** Nothing as dark as what the player wears: one has to know who is who at a glance. */
const TOPS = [0x8f2420, 0x2c5590, 0x3a6a4c, 0xb9b3a4, 0xa8642a, 0x6787a2, 0x7a3c62, 0xd8d5cc, 0xc4a04a, 0x8a8f93];
const TROUSERS = [0x24324a, 0x2b2c30, 0x4a4438, 0x35506e, 0x1d1e22, 0x6a6150];
const SHOES = [0x1a1715, 0xc9c6bf, 0x3b2a1e, 0x22262c];
const HEADS = ['short', 'short', 'shaved', 'cap', 'short', 'long', 'cap', 'short'] as const;

/** The player's gloves and sleeves in the car are dark, and so is what they wear outside. */
const PLAYER: PersonLooks = { skin: 0xa87455, top: 0x232a33, trousers: 0x2f4264, shoes: 0xd2cfc8, hair: 0x1a120d, cap: 0x15181a, head: 'short', beard: 0.35, bare: false };

/** Bright enough to be seen from far away, with a white cap. */
const OFFICER: PersonLooks = { skin: 0xc98f68, top: 0xc9e01a, trousers: 0x161d30, shoes: 0x121212, hair: 0x17110d, cap: 0xe9ebec, head: 'cap', beard: 0.15, bare: false };
const OFFICER_2: PersonLooks = { ...OFFICER, skin: 0xa87455, beard: 0.5 };
/** How fast an angry driver comes along. */
const STRIDES_MS = 1.9;

/** What the driver of a car looks like, always the same for the same one. */
export function looksOf({ id, typeKey }: Npc): PersonLooks {
  const of = <T>(list: readonly T[], k: number) => list[Math.floor(((id * k) % 1) * list.length)];
  return {
    skin: of(SKINS, 0.618), top: typeKey === 'taxi' ? 0xd9a514 : of(TOPS, 0.7549), trousers: of(TROUSERS, 0.5698), shoes: of(SHOES, 0.8191),
    hair: of(HAIRS, 0.6711), cap: of(TOPS, 0.2451), head: of(HEADS, 0.4142), beard: ((id * 0.3247) % 1) ** 2, bare: (id * 0.3028) % 1 > 0.55
  };
}

const Y = new Vector3(0, 1, 0), P = new Vector3(), LOOK = new Vector3();
const AT = new Matrix4(), PATCH = new Matrix4(), TURN = new Quaternion();
/** How far the camera stands from two who fight, and what it has to show of them. */
const DISTANCE = 4.9, HALF_WIDE = 2.25, HALF_HIGH = 1.42;

/** What hides nothing that matters: cars between the camera and what it looks at. In metres along the road and across it. */
export interface Curtain { s: number; reach: number; from: number; to: number }

/** Everyone who is out of their car: drivers waiting beside it, and a fight with its camera. */
export class People {
  private readonly player: Person;
  private readonly foe: Person;
  private readonly other: Person;
  private readonly officers: readonly Person[];
  private readonly turns = [Math.PI, Math.PI];
  private readonly stranded: Person;
  private readonly hazard = {} as HazardInfo;
  private dressed: [foe: number, other: number, stranded: number] = [-1, -1, -1];
  /** Where the driver is who walks to the player's window, in metres along the road. */
  private walked = 0;
  private clock = 0;
  private middle = 0;
  private shake = 0;
  private seen: Fight | null = null;
  /** How dark the picture is. */
  fade = 0;
  curtain: Curtain | null = null;

  constructor(scene: Scene, private readonly world: World) {
    this.player = new Person(scene);
    this.foe = new Person(scene);
    this.other = new Person(scene);
    this.player.dress(PLAYER);
    this.officers = [OFFICER, OFFICER_2].map((looks) => {
      const person = new Person(scene);
      person.dress(looks);
      return person;
    });
    this.stranded = new Person(scene);
  }

  /** Whether there are people at all. Without them nobody can get out. */
  get exist() {
    return this.player.exists;
  }

  /** A punch landed. */
  jolt(strength: number) {
    this.shake = Math.max(this.shake, strength);
  }

  /** Puts somebody on the road, looking along it by `way`, turned to the right by `turn`. */
  private stand(strand: Strand, s: number, d: number, turn: number) {
    const { heading } = strand.path.frame(s);
    this.world.toScene(strand, s, d, 0, P);
    return AT.makeRotationFromQuaternion(TURN.setFromAxisAngle(Y, -heading - turn)).setPosition(P);
  }

  private shadow(shade: CarGlow['shade'], at: Matrix4, size = 0.34) {
    shade.add(PATCH.makeScale(size, 1, size).setPosition(0, 0.015, 0).premultiply(at), 0.004, 0.005, 0.007, 0.55);
  }

  /** What may not be drawn, before the cars are. */
  prepare({ fight, ring, player }: Drive) {
    this.curtain = null;
    if (!fight || !ring) return;
    if (fight.phase === 'waking') this.curtain = { s: player.s + 6.5, reach: 7, from: player.d - 3, to: player.d + 2 };
    else this.curtain = ring.side > 0 ? { s: ring.s, reach: 40, from: ring.d - DISTANCE - 1, to: ring.d - 0.7 } : { s: ring.s, reach: 40, from: ring.d + 0.7, to: ring.d + DISTANCE + 1 };
  }

  update(dt: number, drive: Drive, strand: Strand, glow: CarGlow) {
    const { shade } = glow;
    this.clock += dt;
    const { fight, ring, foe, player } = drive;
    if (fight !== this.seen) {
      this.seen = fight;
      this.middle = 0;
      for (const person of [this.player, this.foe, this.other, this.stranded, ...this.officers]) person.hide();
    }
    this.fade = fight ? fight.fade : Math.max(0, this.fade - dt * 3);
    if (!fight || !ring || !foe) {
      this.showWaiting(drive, strand, shade, dt);
      this.showPolice(drive, strand, glow, dt);
      this.showStranded(drive, strand, shade, dt);
      return;
    }
    if (fight.phase === 'waking') {
      // Against the bumper, out of everybody's way
      this.foe.hide();
      const at = this.stand(strand, player.s + player.length / 2 + 0.72, player.d, 0);
      this.player.show(at, 'rise', fight.t, this.clock, 0, false, dt);
      this.shadow(shade, at, 0.45);
      return;
    }
    if (this.dressed[0] !== foe.id) {
      this.dressed[0] = foe.id;
      this.foe.dress(looksOf(foe));
    }
    // Both turn their chest to the camera, or one would only see the back of one of them
    this.place(this.player, fight.player, fight, ring, strand, shade, dt, false);
    this.place(this.foe, fight.foe, fight, ring, strand, shade, dt, true);
    this.middle += ((fight.player.x + fight.foe.x) / 2 - this.middle) * damp(4, dt);
  }

  private place(person: Person, one: Fighter, fight: Fight, { s, d, side }: Ring, strand: Strand, shade: CarGlow['shade'], dt: number, flip: boolean) {
    // Seen from the road, the way ahead is on the left
    // Whoever has won turns to the camera, and so do two who have to stop
    const turned = smoothstep(0, 0.45, one.t) * (one.move === 'cheer' ? 1 : one.move === 'give up' ? 0.55 : 0) * one.way;
    const at = this.stand(strand, s - one.x * side, d, (side * one.way > 0 ? Math.PI : 0) + turned);
    const enters = fight.phase === 'ready' && fight.t < 0.45;
    person.show(at, enters ? 'stand' : one.move, one.t, fight.time + (flip ? 0.37 : 0), one.pace, flip, dt);
    this.shadow(shade, at, one.move === 'fall' ? 0.5 : 0.36);
  }

  /** The nearest driver who got out. They stand between their car and the rail, where nobody drives. */
  private showWaiting({ traffic, player, route }: Drive, strand: Strand, shade: CarGlow['shade'], dt: number) {
    let best: Npc | null = null;
    for (const npc of traffic.vehicles) {
      if ((npc.feud !== 'out' && npc.feud !== 'beaten') || Math.abs(npc.s - player.s) > 160) continue;
      if (!best || Math.abs(npc.s - player.s) < Math.abs(best.s - player.s)) best = npc;
    }
    if (!best) {
      this.other.hide();
      this.dressed[1] = -1;
      return;
    }
    if (this.dressed[1] !== best.id) {
      this.dressed[1] = best.id;
      this.other.dress(looksOf(best));
      this.other.hide();
      this.walked = best.s;
    }
    // Whoever stopped behind the player comes to their window, along the rail
    const comes = best.feud === 'out' && best.lane >= 3 && best.s < player.s && best.s > player.s - 45 && Math.abs(player.speed) < 1, rail = route.getRoadBounds(best.s).maxD;
    if (comes) {
      const way = player.s - 0.3 - this.walked, d = Math.max(rail - 0.1, player.d + player.width / 2 + 0.45);
      this.walked += clamp(way, -STRIDES_MS * dt, STRIDES_MS * dt);
      const walks = Math.abs(way) > 0.1;
      const at = this.stand(strand, this.walked, d, walks ? (way > 0 ? 0 : Math.PI) : -Math.PI / 2);
      this.other.show(at, walks ? 'stroll' : 'angry', best.feudTime, this.clock, walks ? STRIDES_MS : 0, false, dt);
      this.shadow(shade, at);
      return;
    }
    const s = best.s - best.length / 2 - 0.35, d = Math.max(rail + 0.3, best.d + best.width / 2 + 0.35);
    const turn = Math.atan2(player.d - d, player.s - s), sits = best.feud === 'beaten';
    const what: Act = sits ? 'sit' : 'angry';
    const at = this.stand(strand, s, d, sits ? -0.5 : turn);
    this.other.show(at, what, best.feudTime, this.clock, 0, false, dt);
    this.shadow(shade, at);
  }

  /** The officers of a check, or the one who has pulled the player over. */
  private showPolice({ stops, player }: Drive, strand: Strand, glow: CarGlow, dt: number) {
    this.officers.forEach((person, i) => {
      const one = stops.officers[i];
      if (i >= stops.shown || Math.abs(one.s - player.s) > 420) {
        person.hide();
        return;
      }
      // Nobody turns round at once
      const away = Math.atan2(Math.sin(one.turn - this.turns[i]), Math.cos(one.turn - this.turns[i]));
      this.turns[i] += away * damp(9, dt);
      const at = this.stand(strand, one.s, one.d, this.turns[i]);
      person.show(at, one.act, one.t, this.clock + i * 0.7, one.pace, false, dt);
      this.shadow(glow.shade, at);
      if (one.act !== 'wave in' && one.act !== 'wave on') return;
      // The baton glows, by day too
      const swing = Math.sin(this.clock * (one.act === 'wave on' ? 7.5 : 6));
      for (let k = 0; k < 7; k++) {
        const out = k * 0.06;
        if (one.act === 'wave in') P.set(0.34 + swing * (0.24 + out * 0.9), 1.93 + out - Math.abs(swing) * 0.05, -0.28);
        else P.set(0.36 + swing * (0.3 + out * 0.4), 1.24 + out * 0.4, -0.46 - out);
        glow.glares.add(P.applyMatrix4(at), 0.13, 1.7, 0.24, 0.05);
      }
    });
  }

  /** Somebody beside a broken-down car, who would like a hand. */
  private showStranded(drive: Drive, strand: Strand, shade: CarGlow['shade'], dt: number) {
    const { features, player, route } = drive, { slot, hazardS, d: carD, length, width } = features.getShoulderHazardInfo(player.s - 30, this.hazard), ahead = hazardS - player.s;
    if (!drive.fights || !features.isStranded(slot) || ahead > 300) {
      this.stranded.hide();
      this.dressed[2] = -1;
      return;
    }
    if (this.dressed[2] !== slot) {
      this.dressed[2] = slot;
      this.stranded.dress(looksOf({ id: slot * 13 + 5, typeKey: 'sedan' } as Npc));
      this.stranded.hide();
    }
    const s = hazardS - length / 2 - 0.5, d = Math.max(route.getRoadBounds(hazardS).maxD + 0.3, carD + width / 2 + 0.35);
    const waits = drive.needsHelp(slot), what: Act = !waits ? 'stand' : ahead < 170 && ahead > -4 && drive.helping === 0 ? 'help' : 'phone';
    const at = this.stand(strand, s, d, ahead < 24 && ahead > -24 ? Math.atan2(player.d - d, player.s - s) : Math.PI * 0.92);
    this.stranded.show(at, what, 9, this.clock, 0, false, dt);
    this.shadow(shade, at);
  }

  /** The camera beside a fight, or in front of the car where the player comes to. */
  aim(camera: PerspectiveCamera, { fight, ring, player }: Drive, strand: Strand, dt: number) {
    if (!fight || !ring) return;
    const { aspect } = camera;
    let distance = DISTANCE;
    if (fight.phase === 'waking') {
      const front = player.s + player.length / 2, k = smoothstep(0, 1, fight.t / 3);
      this.world.toScene(strand, front + lerp(4.4, 5.2, k), player.d - 1.9, 1.25, P);
      this.world.toScene(strand, front + 0.6, player.d, 0.72, LOOK);
      distance = P.distanceTo(LOOK);
    } else {
      this.shake = Math.max(0, this.shake - dt * 2.6);
      const s = ring.s - this.middle * ring.side * 0.8, k = this.shake * 0.05, near = clamp(fight.distance, 0.7, 2.4);
      this.world.toScene(strand, s + Math.sin(this.clock * 71) * k, ring.d - DISTANCE * ring.side, 1.3 + Math.sin(this.clock * 83) * k, P);
      this.world.toScene(strand, s, ring.d, 1.06, LOOK);
      distance *= lerp(0.96, 1.04, (near - 0.7) / 1.7);
    }
    camera.up.set(0, 1, 0);
    camera.position.copy(P);
    camera.lookAt(LOOK);
    // Wide enough for both on any screen
    const half = Math.max(HALF_HIGH, HALF_WIDE / aspect) / distance;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(fight.phase === 'waking' ? Math.max(0.36, 0.36 / aspect) : half));
    camera.near = 0.15;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}

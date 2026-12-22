import { ARCHETYPES } from '../data/archetypes.js';

/** Colours that differ from car to car or change while driving. 0 means the part's own colour. */
export const CHANNEL = {
  NONE: 0, PAINT: 1, TRAILER: 2, HEADLIGHT: 3, DAYLIGHT: 4, BRAKE: 5, TAIL: 6,
  LEFT: 7, RIGHT: 8, BEACON_RED: 9, BEACON_BLUE: 10
};
export const CHANNEL_COUNT = 11;

/** Soft light sprites and the shadow on the ground. */
export const GLOW = { SHADOW: 0, HEADLIGHT: 1, BRAKE: 2, LEFT: 3, RIGHT: 4, UNDERGLOW: 5 };
export const GLOW_COUNT = 6;

function finish(color, roughness, metalness, env = 1, clearcoat = 0) {
  return { color, roughness, metalness, env, clearcoat, channel: CHANNEL.NONE, unlit: false };
}

/** A part that glows with its own flat colour. */
function light(color, channel = CHANNEL.NONE) {
  return { ...finish(color, 1, 0), channel, unlit: true };
}

const glassFinish = (color) => finish(color, 0.07, 0.14, 1.5, 1);

const FINISHES = {
  darkTrim: finish(0x1d2129, 0.68, 0.18),
  glass: glassFinish(0x0d1b2a),
  grille: finish(0x101318, 0.65, 0.35),
  chrome: finish(0xe6edf5, 0.10, 0.96, 1.5),
  whiteTrim: finish(0xf8fafc, 0.40, 0.12),
  plate: light(0xe8edf3),
  cargoBed: finish(0x1e232b, 0.9, 0.05),
  rim: finish(0xd0d7e2, 0.18, 0.86, 1.35)
};
export const TIRE_FINISH = finish(0x16181d, 0.88, 0.05);
const NPC_PAINT = { ...finish(0, 0.28, 0.36, 1.12, 0.92), channel: CHANNEL.PAINT };
const PLAYER_PAINT = { ...finish(0, 0.24, 0.42, 1.28, 0.92), channel: CHANNEL.PAINT };

const LAMPS = {
  headlight: light(0, CHANNEL.HEADLIGHT),
  daylight: light(0, CHANNEL.DAYLIGHT),
  brake: light(0, CHANNEL.BRAKE),
  tail: light(0, CHANNEL.TAIL),
  left: light(0, CHANNEL.LEFT),
  right: light(0, CHANNEL.RIGHT),
  beaconRed: light(0, CHANNEL.BEACON_RED),
  beaconBlue: light(0, CHANNEL.BEACON_BLUE)
};

const RIM_HEX = { silver: 0xd0d7e2, black: 0x161920, bronze: 0xa17449, gunmetal: 0x475569, white: 0xf1f5f9 };
const TINT_HEX = { light: 0x1e293b, smoke: 0x090d14, limo: 0x04060a, cobalt: 0x0f2547 };
const STRIPE_HEX = { white: 0xf8fafc, black: 0x14171f, red: 0xdc2626 };

const PLAYER_ARCHETYPES = new Set([
  'player_gt', 'rally_hatch', 'sport_pickup', 'sport_suv', 'gt_v8', 'supercar', 'gt3', 'jdm_coupe',
  'muscle', 'hypercar', 'prototype', 'ev_hyper', 'drift_coupe', 'big_rig'
]);

/**
 * Describes a car as a list of boxes. `part` says when a box is shown: 'body' always, 'cabin' only
 * from outside the car, 'hood' only from the driver's seat.
 */
export function buildVehicleShape(typeKey, custom = {}) {
  const spec = ARCHETYPES[typeKey];
  const isPlayer = PLAYER_ARCHETYPES.has(typeKey);
  const { length: L, width: W, height: H, clearance: clear } = spec;
  const paint = isPlayer ? PLAYER_PAINT : NPC_PAINT;
  const rim = RIM_HEX[custom.rim] !== undefined ? finish(RIM_HEX[custom.rim], 0.20, 0.84, 1.3) : FINISHES.rim;
  const glass = TINT_HEX[custom.tint] !== undefined ? glassFinish(TINT_HEX[custom.tint]) : FINISHES.glass;

  const parts = [];
  const glows = [];
  const exhaustTips = [];

  function addBox(part, sx, sy, sz, px, py, pz, surface, rotX = 0, rotY = 0) {
    parts.push({ part, sx, sy, sz, px, py, pz, rotX, rotY, surface });
  }

  function addExhaustTip(x, y, z, w, h, len, yaw) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const end = len * 0.5;
    addBox('body', w, h, len, x, y, z, FINISHES.chrome, 0, yaw);
    addBox('body', w * 0.72, h * 0.70, 0.02, x + sin * (end + 0.002), y, z + cos * (end + 0.002), FINISHES.grille, 0, yaw);
    exhaustTips.push({ x: x + sin * end, y, z: z + cos * end });
  }

  const bodyLowerH = (H - clear) * (typeKey === 'van' ? 0.42 : typeKey === 'bus' ? 0.45 : 0.48);
  const bodyBaseY = clear + bodyLowerH * 0.5;
  const wheelZPositions = [];
  const frontZAxles = [];

  if (typeKey === 'big_rig') {
    // Colossus 18-Wheeler: massive long-nose tractor + twin stacks + armored freight trailer (5 axles)
    const tractorHoodLen = 1.95;
    const cabLen = 2.20;
    const trailerLen = 9.15;
    const hoodZ = -L * 0.5 + tractorHoodLen * 0.5;
    const cabZ = -L * 0.5 + tractorHoodLen + cabLen * 0.5;
    const trailerZ = L * 0.5 - trailerLen * 0.5;

    // Heavy steel chassis rail & front chrome cowcatcher bullbar
    addBox('body', W * 0.88, 0.48, L * 0.94, 0, clear + 0.24, 0.15, FINISHES.darkTrim);
    addBox('body', W * 0.94, 0.52, 0.18, 0, clear + 0.36, -L * 0.5 - 0.10, FINISHES.chrome);
    addBox('body', W * 0.86, 0.64, 0.08, 0, clear + 0.72, -L * 0.5 - 0.12, FINISHES.chrome);

    // Long-nose muscular hood & huge slatted chrome radiator grille (stays visible in Interior view!)
    addBox('body', W * 0.86, 1.32, tractorHoodLen, 0, clear + 1.02, hoodZ, paint);
    addBox('body', W * 0.56, 1.12, 0.10, 0, clear + 1.00, -L * 0.5 + 0.02, FINISHES.chrome);
    addBox('body', W * 0.46, 0.92, 0.11, 0, clear + 1.00, -L * 0.5 + 0.015, FINISHES.grille);

    // Cylindrical-profile chrome side fuel tanks & twin towering exhaust stacks behind cab
    addBox('body', 0.38, 0.44, 1.75, -W * 0.44, clear + 0.36, cabZ + 0.25, FINISHES.chrome);
    addBox('body', 0.38, 0.44, 1.75, W * 0.44, clear + 0.36, cabZ + 0.25, FINISHES.chrome);
    addBox('body', 0.14, 2.95, 0.14, -W * 0.47, clear + 2.15, cabZ + cabLen * 0.5 + 0.08, FINISHES.chrome);
    addBox('body', 0.14, 2.95, 0.14, W * 0.47, clear + 2.15, cabZ + cabLen * 0.5 + 0.08, FINISHES.chrome);

    // Exterior sleeper cab shell, glass, fairing, side mirrors & amber clearance lights (hidden in Interior view)
    addBox('cabin', W * 0.94, 2.48, cabLen, 0, clear + 1.76, cabZ, paint);
    addBox('cabin', W * 0.86, 0.74, 0.09, 0, clear + 2.34, cabZ - cabLen * 0.48, glass, 0.10);
    addBox('cabin', W * 0.955, 0.68, cabLen * 0.58, 0, clear + 2.34, cabZ - 0.15, glass);
    addBox('cabin', W * 0.88, 0.46, cabLen * 0.82, 0, clear + 3.16, cabZ + 0.12, paint);
    // Big rig exterior side mirrors
    addBox('cabin', 0.12, 0.38, 0.14, -W * 0.53, clear + 2.15, cabZ - cabLen * 0.35, FINISHES.chrome);
    addBox('cabin', 0.12, 0.38, 0.14, W * 0.53, clear + 2.15, cabZ - cabLen * 0.35, FINISHES.chrome);
    // 5 amber cab roof clearance lights
    const clearanceMat = light(0xfbbf24);
    [-0.58, -0.29, 0, 0.29, 0.58].forEach((cx) => {
      addBox('cabin', 0.09, 0.055, 0.08, cx, clear + 3.40, cabZ - cabLen * 0.32, clearanceMat);
    });

    // Massive armored freight trailer with body-colored side stripe + amber clearance strips
    const trailerMat = finish(0x1e2430, 0.46, 0.22);
    const trailerH = H - clear - 0.68;
    const trailerMidY = clear + 0.68 + trailerH * 0.5;
    addBox('body', W, trailerH, trailerLen, 0, trailerMidY, trailerZ, trailerMat);
    addBox('body', W * 1.006, 0.34, trailerLen * 0.96, 0, trailerMidY - 0.15, trailerZ, paint);
    addBox('body', W * 1.01, 0.06, trailerLen * 0.92, 0, clear + 0.74, trailerZ, clearanceMat);
    // Trailer rear door frame & heavy chrome underride bumper
    addBox('body', W * 0.92, trailerH * 0.88, 0.06, 0, trailerMidY, L * 0.5 - 0.01, FINISHES.darkTrim);
    addBox('body', W * 0.84, trailerH * 0.82, 0.05, 0, trailerMidY, L * 0.5 + 0.004, trailerMat);
    addBox('body', W * 0.96, 0.22, 0.16, 0, clear + 0.24, L * 0.5 - 0.04, FINISHES.chrome);

    // Twin towering exhaust stacks offsets for big_rig
    exhaustTips.push(
      { x: -W * 0.47, y: clear + 3.62, z: cabZ + cabLen * 0.5 + 0.08 },
      { x: W * 0.47, y: clear + 3.62, z: cabZ + cabLen * 0.5 + 0.08 }
    );

    // 5 Axles (10 giant wheels): Front steer + 2 tractor drive axles + 2 trailer axles
    wheelZPositions.push(
      -L * 0.5 + 1.05,
      cabZ + cabLen * 0.5 + 0.55,
      cabZ + cabLen * 0.5 + 1.75,
      trailerZ + trailerLen * 0.28,
      trailerZ + trailerLen * 0.41
    );
    frontZAxles.push(-L * 0.5 + 1.05);
  } else if (typeKey === 'semi') {
    // Articulated Semi-Truck: tractor cab in front + long freight box trailer behind
    const tractorLen = 3.65;
    const trailerLen = 8.20;
    const tractorZ = -L * 0.5 + tractorLen * 0.5;
    const trailerZ = L * 0.5 - trailerLen * 0.5;

    // Tractor chassis & hood + tall sleeper cab
    addBox('body', W * 0.90, 0.46, tractorLen + 1.2, 0, clear + 0.23, tractorZ + 0.5, FINISHES.darkTrim);
    addBox('body', W * 0.88, 1.05, 1.45, 0, clear + 0.95, -L * 0.5 + 0.72, paint);
    addBox('body', W * 0.94, 2.25, 2.05, 0, clear + 1.55, tractorZ + 0.65, paint);
    // Tractor windshield & side glass
    addBox('body', W * 0.86, 0.72, 0.09, 0, clear + 2.02, tractorZ - 0.36, FINISHES.glass, 0.14);
    addBox('body', W * 0.95, 0.64, 1.10, 0, clear + 2.02, tractorZ + 0.52, FINISHES.glass);
    // Chrome grille & twin vertical exhaust stacks
    addBox('body', W * 0.52, 0.88, 0.08, 0, clear + 0.92, -L * 0.5 + 0.02, FINISHES.chrome);
    addBox('body', 0.11, 2.5, 0.11, -W * 0.46, clear + 1.85, tractorZ + 1.55, FINISHES.chrome);
    addBox('body', 0.11, 2.5, 0.11, W * 0.46, clear + 1.85, tractorZ + 1.55, FINISHES.chrome);

    // Freight trailer box
    const trailerMat = { ...finish(0, 0.55, 0.08), channel: CHANNEL.TRAILER };
    const trailerH = H - clear - 0.65;
    addBox('body', W, trailerH, trailerLen, 0, clear + 0.65 + trailerH * 0.5, trailerZ, trailerMat);
    // Trailer rear door frame & red/steel underride bar
    addBox('body', W * 0.92, trailerH * 0.88, 0.06, 0, clear + 0.65 + trailerH * 0.5, L * 0.5 - 0.01, FINISHES.darkTrim);
    addBox('body', W * 0.86, trailerH * 0.82, 0.05, 0, clear + 0.65 + trailerH * 0.5, L * 0.5 + 0.004, trailerMat);
    addBox('body', W * 0.94, 0.16, 0.14, 0, clear + 0.25, L * 0.5 - 0.04, FINISHES.chrome);

    exhaustTips.push(
      { x: -W * 0.46, y: clear + 3.10, z: tractorZ + 1.55 },
      { x: W * 0.46, y: clear + 3.10, z: tractorZ + 1.55 }
    );

    // Tractor front + drive axle + 2 trailer axles
    wheelZPositions.push(-L * 0.5 + 0.95, tractorZ + 1.25, trailerZ + trailerLen * 0.28, trailerZ + trailerLen * 0.40);
    frontZAxles.push(-L * 0.5 + 0.95);
  } else if (typeKey === 'bus') {
    // Highway Coach Bus: full-length body, panoramic tinted glass band, roof AC pods
    const bodyH = H - clear;
    addBox('body', W, bodyH * 0.48, L * 0.98, 0, clear + bodyH * 0.24, 0, paint);
    addBox('body', W * 0.98, bodyH * 0.50, L * 0.96, 0, clear + bodyH * 0.72, 0.05, paint);
    // Window wrap beltline
    addBox('body', W * 0.995, bodyH * 0.34, L * 0.86, 0, clear + bodyH * 0.72, 0.10, FINISHES.glass);
    // Panoramic front windshield
    addBox('body', W * 0.92, bodyH * 0.42, 0.08, 0, clear + bodyH * 0.68, -L * 0.485, FINISHES.glass, 0.10);
    // Roof AC pods
    addBox('body', W * 0.56, 0.22, 1.75, 0, H + 0.08, -1.6, FINISHES.whiteTrim);
    addBox('body', W * 0.56, 0.22, 1.75, 0, H + 0.08, 2.2, FINISHES.whiteTrim);
    // Bumpers
    addBox('body', W * 0.99, 0.26, 0.16, 0, clear + 0.13, -L * 0.49, FINISHES.darkTrim);
    addBox('body', W * 0.99, 0.26, 0.16, 0, clear + 0.13, L * 0.49, FINISHES.darkTrim);

    addExhaustTip(-W * 0.36, clear + 0.14, L * 0.495, 0.11, 0.08, 0.14, 0);
    addExhaustTip(W * 0.36, clear + 0.14, L * 0.495, 0.11, 0.08, 0.14, 0);

    wheelZPositions.push(-L * 0.34, L * 0.24, L * 0.37);
    frontZAxles.push(-L * 0.34);
  } else if (typeKey === 'van') {
    // Delivery Box Van
    const cabLen = L * 0.28;
    const boxLen = L * 0.70;
    const cabZ = -L * 0.5 + cabLen * 0.5;
    const boxZ = L * 0.5 - boxLen * 0.5;

    addBox('body', W * 0.96, H * 0.46, cabLen, 0, clear + H * 0.23, cabZ, paint);
    addBox('body', W * 0.90, H * 0.34, cabLen * 0.86, 0, clear + H * 0.61, cabZ + 0.08, paint);
    addBox('body', W * 0.84, H * 0.26, 0.08, 0, clear + H * 0.61, cabZ - cabLen * 0.41, FINISHES.glass, 0.26);
    addBox('body', W * 0.92, H * 0.22, cabLen * 0.55, 0, clear + H * 0.62, cabZ + 0.08, FINISHES.glass);

    const cargoH = H - clear;
    const cargo = { ...finish(0, 0.55, 0.08), channel: CHANNEL.PAINT };
    addBox('body', W, cargoH, boxLen, 0, clear + cargoH * 0.5, boxZ, cargo);
    addBox('body', W * 0.84, cargoH * 0.82, 0.05, 0, clear + cargoH * 0.52, L * 0.5 - 0.01, FINISHES.darkTrim);
    addBox('body', W * 0.80, cargoH * 0.76, 0.04, 0, clear + cargoH * 0.52, L * 0.5 + 0.005, cargo);
    addBox('body', W * 0.98, 0.20, 0.16, 0, clear + 0.09, -L * 0.5 + 0.02, FINISHES.darkTrim);
    addBox('body', W * 1.01, 0.22, 0.16, 0, clear + 0.10, L * 0.5 - 0.02, FINISHES.darkTrim);

    addExhaustTip(-W * 0.32, clear + 0.11, L * 0.495, 0.10, 0.08, 0.14, 0);

    wheelZPositions.push(-L * 0.30, L * 0.30);
    frontZAxles.push(-L * 0.30);
  } else if (typeKey === 'pickup' || typeKey === 'sport_pickup') {
    const hoodLen = L * spec.hoodFrac;
    const cabLen = L * spec.cabinFrac;
    const bedLen = L * (1 - spec.hoodFrac - spec.cabinFrac - 0.02);
    const hoodZ = -L * 0.5 + hoodLen * 0.5;
    const cabZ = hoodZ + hoodLen * 0.5 + cabLen * 0.5;
    const bedZ = L * 0.5 - bedLen * 0.5;

    addBox('body', W * 0.96, bodyLowerH, hoodLen, 0, bodyBaseY, hoodZ, paint);
    addBox('cabin', W * 0.98, bodyLowerH, cabLen, 0, bodyBaseY, cabZ, paint);
    const cabinH = (H - clear) * spec.cabinHeightFrac;
    const cabinY = clear + bodyLowerH + cabinH * 0.5 - 0.04;
    addBox('cabin', W * 0.86, cabinH, cabLen * 0.90, 0, cabinY, cabZ + 0.04, paint);
    addBox('cabin', W * 0.80, cabinH * 0.78, 0.08, 0, cabinY, cabZ - cabLen * 0.45, glass, 0.38);
    addBox('cabin', W * 0.82, cabinH * 0.72, cabLen * 0.94, 0, cabinY - 0.02, cabZ + 0.04, glass);
    addBox('cabin', W * 0.88, cabinH * 0.68, cabLen * 0.70, 0, cabinY - 0.02, cabZ + 0.04, glass);

    const bedSideW = 0.14;
    const bedH = bodyLowerH * 0.96;
    const bedY = clear + bedH * 0.5;
    addBox('body', W * 0.96, bedH * 0.45, bedLen, 0, clear + bedH * 0.22, bedZ, FINISHES.cargoBed);
    addBox('body', bedSideW, bedH, bedLen, -W * 0.48 + bedSideW * 0.5, bedY, bedZ, paint);
    addBox('body', bedSideW, bedH, bedLen, W * 0.48 - bedSideW * 0.5, bedY, bedZ, paint);
    addBox('body', W * 0.96, bedH, 0.12, 0, bedY, L * 0.5 - 0.06, paint);
    addBox('body', W * 0.99, 0.20, 0.14, 0, clear + 0.10, -L * 0.5 + 0.03, FINISHES.darkTrim);
    addBox('body', W * 0.99, 0.20, 0.14, 0, clear + 0.10, L * 0.5 - 0.03, FINISHES.darkTrim);

    if (typeKey === 'sport_pickup') {
      // Hood power-bulge scoop, chin splitter, bed sport rollbar & twin chrome exhausts
      addBox('body', W * 0.36, 0.08, hoodLen * 0.52, 0, clear + bodyLowerH + 0.03, hoodZ + 0.08, FINISHES.darkTrim);
      addBox('body', W * 0.98, 0.10, 0.16, 0, clear + 0.06, -L * 0.5 + 0.04, FINISHES.darkTrim);
      addBox('body', 0.09, cabinH * 0.85, 0.10, -W * 0.41, clear + bodyLowerH + cabinH * 0.40, cabZ + cabLen * 0.52, FINISHES.darkTrim);
      addBox('body', 0.09, cabinH * 0.85, 0.10, W * 0.41, clear + bodyLowerH + cabinH * 0.40, cabZ + cabLen * 0.52, FINISHES.darkTrim);
      addBox('body', W * 0.88, 0.09, 0.10, 0, clear + bodyLowerH + cabinH * 0.80, cabZ + cabLen * 0.52, FINISHES.darkTrim);
      addExhaustTip(-W * 0.32, clear + 0.12, L * 0.50, 0.12, 0.08, 0.16, 0);
      addExhaustTip(W * 0.32, clear + 0.12, L * 0.50, 0.12, 0.08, 0.16, 0);
      // Optional racing stripes on hood + cab roof
      if (STRIPE_HEX[custom.stripe] !== undefined) {
        const stripeMat = finish(STRIPE_HEX[custom.stripe], 0.32, 0.15);
        [-0.12, 0.12].forEach((sx) => {
          addBox('body', 0.14, 0.012, hoodLen * 0.90, sx, clear + bodyLowerH + 0.008, hoodZ, stripeMat);
          addBox('cabin', 0.14, 0.012, cabLen * 0.82, sx, cabinY + cabinH * 0.505, cabZ + 0.04, stripeMat);
        });
      }
    } else {
      addExhaustTip(W * 0.32, clear + 0.12, L * 0.495, 0.10, 0.08, 0.14, 0);
    }

    wheelZPositions.push(-L * 0.30, L * 0.30);
    frontZAxles.push(-L * 0.30);
  } else {
    // Sculpted Passenger Cars: Hatchback, Sedan, Wagon, SUV, Coupe, Taxi, Police, Player GT, GT V8, Supercar
    // Lower body chassis + slight shoulder tuck (hidden in Interior view so exterior paint never clips into cabin;
    // 'hood' keeps the painted front hood visible ahead of the cowl)
    addBox('cabin', W * 0.99, bodyLowerH * 0.65, L * 0.96, 0, clear + bodyLowerH * 0.32, 0, paint);
    addBox('cabin', W * 0.95, bodyLowerH * 0.42, L * 0.93, 0, clear + bodyLowerH * 0.80, 0.02, paint);
    if (isPlayer) {
      const hoodBoxFrontZ = -L * 0.48;
      const hoodBoxBackZ = -L * 0.5 + L * spec.hoodFrac - 0.04;
      const hoodBoxLen = Math.max(0.4, hoodBoxBackZ - hoodBoxFrontZ);
      const hoodBoxCenterZ = (hoodBoxFrontZ + hoodBoxBackZ) * 0.5;
      addBox('hood', W * 0.99, bodyLowerH * 0.65, hoodBoxLen, 0, clear + bodyLowerH * 0.32, hoodBoxCenterZ, paint);
      addBox('hood', W * 0.95, bodyLowerH * 0.42, hoodBoxLen, 0, clear + bodyLowerH * 0.80, hoodBoxCenterZ, paint);
    }
    // Rocker skirt
    addBox('body', W * 0.995, 0.10, L * 0.88, 0, clear + 0.05, 0, FINISHES.darkTrim);
    // Front splitter & low rear diffuser valence
    addBox('body', W * 0.94, bodyLowerH * 0.26, 0.14, 0, clear + bodyLowerH * 0.13, -L * 0.48, FINISHES.darkTrim);
    addBox('body', W * 0.90, bodyLowerH * 0.22, 0.12, 0, clear + bodyLowerH * 0.11, L * 0.475, FINISHES.darkTrim);

    // Cabin greenhouse with sculpted sloped front windshield & rear glass
    const cabinLen = L * spec.cabinFrac;
    const hoodLen = L * spec.hoodFrac;
    const cabinCenterZ = -L * 0.5 + hoodLen + cabinLen * 0.5;
    const cabinH = (H - clear) * spec.cabinHeightFrac;
    const cabinY = clear + bodyLowerH + cabinH * 0.5 - 0.05;
    const cabinW =
      W *
      (typeKey === 'supercar' ||
      typeKey === 'hypercar' ||
      typeKey === 'gt3' ||
      typeKey === 'prototype' ||
      typeKey === 'gt_v8' ||
      typeKey === 'coupe' ||
      typeKey === 'player_gt' ||
      typeKey === 'ev_hyper' ||
      typeKey === 'drift_coupe'
        ? 0.77
        : 0.82);

    // Roof & core cabin
    addBox('cabin', cabinW, cabinH * 0.94, cabinLen * 0.74, 0, cabinY, cabinCenterZ, paint);
    // Side greenhouse glass
    addBox('cabin', cabinW * 1.01, cabinH * 0.68, cabinLen * 0.70, 0, cabinY - 0.02, cabinCenterZ, glass);

    // Sloped Front Windshield (tilts backward at top: +rotX)
    const wsLen = Math.hypot(cabinH * 0.95, cabinLen * 0.20);
    addBox(
      'cabin',
      cabinW * 0.92,
      wsLen,
      0.07,
      0,
      cabinY - 0.02,
      cabinCenterZ - cabinLen * 0.39,
      glass,
      typeKey === 'supercar' || typeKey === 'hypercar' || typeKey === 'prototype'
        ? 0.68
        : typeKey === 'ev_hyper'
        ? 0.64
        : typeKey === 'gt3' || typeKey === 'drift_coupe'
        ? 0.60
        : 0.54
    );

    // Sloped Rear Glass (tilts forward at top: -rotX)
    const rearSlopeAngle =
      typeKey === 'hatchback' ||
      typeKey === 'rally_hatch' ||
      typeKey === 'suv' ||
      typeKey === 'sport_suv' ||
      typeKey === 'wagon'
        ? -0.26
        : typeKey === 'supercar' ||
          typeKey === 'hypercar' ||
          typeKey === 'gt3' ||
          typeKey === 'prototype' ||
          typeKey === 'coupe' ||
          typeKey === 'gt_v8' ||
          typeKey === 'jdm_coupe' ||
          typeKey === 'drift_coupe' ||
          typeKey === 'ev_hyper' ||
          typeKey === 'muscle'
        ? -0.66
        : -0.50;
    const rgLen = Math.hypot(cabinH * 0.95, cabinLen * 0.20);
    addBox(
      'cabin',
      cabinW * 0.90,
      rgLen,
      0.07,
      0,
      cabinY - 0.02,
      cabinCenterZ + cabinLen * 0.39,
      glass,
      rearSlopeAngle
    );

    // Sculpted aero side-view mirrors (stalk + tapered mirror cap + LED signal strip)
    const mirrorZ = cabinCenterZ - cabinLen * 0.30;
    const mirrorY = clear + bodyLowerH + 0.07;
    [-1, 1].forEach((side) => {
      addBox('cabin', 0.07, 0.026, 0.045, side * W * 0.455, mirrorY - 0.02, mirrorZ, FINISHES.darkTrim);
      addBox('cabin', 0.145, 0.078, 0.105, side * W * 0.515, mirrorY, mirrorZ + 0.01, paint, 0, side * -0.14);
      addBox('cabin', 0.11, 0.016, 0.02, side * W * 0.515, mirrorY, mirrorZ - 0.045, LAMPS.daylight, 0, side * -0.14);
    });

    // Rear aero diffuser fins under rear valence
    if (isPlayer || typeKey === 'coupe' || typeKey === 'sedan' || typeKey === 'hatchback') {
      const finCount = typeKey === 'gt3' || typeKey === 'hypercar' || typeKey === 'prototype' || typeKey === 'drift_coupe' || typeKey === 'ev_hyper' ? 4 : 3;
      for (let fi = 0; fi < finCount; fi++) {
        const frac = finCount === 1 ? 0 : (fi / (finCount - 1)) * 2 - 1;
        addBox('body', 0.026, 0.09, 0.16, frac * (W * 0.26), clear + 0.055, L * 0.478, FINISHES.darkTrim);
      }
    }

    if (typeKey === 'suv' || typeKey === 'wagon' || typeKey === 'sport_suv') {
      addBox('cabin', 0.055, 0.055, cabinLen * 0.72, -cabinW * 0.42, cabinY + cabinH * 0.50, cabinCenterZ, FINISHES.darkTrim);
      addBox('cabin', 0.055, 0.055, cabinLen * 0.72, cabinW * 0.42, cabinY + cabinH * 0.50, cabinCenterZ, FINISHES.darkTrim);
    }

    if (typeKey === 'taxi') {
      const taxiDomeMat = light(0xfef08a);
      addBox('body', 0.46, 0.14, 0.22, 0, cabinY + cabinH * 0.52, cabinCenterZ - 0.1, taxiDomeMat);
      addBox('body', W * 1.002, 0.09, L * 0.54, 0, clear + bodyLowerH * 0.52, 0, FINISHES.darkTrim);
    }

    if (typeKey === 'police') {
      // White patrol doors & roof cap + pushbar + red/blue lightbar (roof cap/bar in 'cabin' so Interior view is unobstructed)
      addBox('cabin', W * 0.996, bodyLowerH * 0.78, L * 0.38, 0, clear + bodyLowerH * 0.48, 0.05, FINISHES.whiteTrim);
      addBox('cabin', cabinW * 0.98, 0.06, cabinLen * 0.68, 0, cabinY + cabinH * 0.48, cabinCenterZ, FINISHES.whiteTrim);
      addBox('body', W * 0.48, 0.26, 0.10, 0, clear + 0.28, -L * 0.51, FINISHES.darkTrim);

      addBox('cabin', 0.48, 0.09, 0.18, -0.26, cabinY + cabinH * 0.53, cabinCenterZ - 0.05, LAMPS.beaconRed);
      addBox('cabin', 0.48, 0.09, 0.18, 0.26, cabinY + cabinH * 0.53, cabinCenterZ - 0.05, LAMPS.beaconBlue);
    }

    if (typeKey === 'player_gt') {
      addExhaustTip(-W * 0.31, clear + 0.08, L * 0.49, 0.11, 0.07, 0.14, 0);
      addExhaustTip(W * 0.31, clear + 0.08, L * 0.49, 0.11, 0.07, 0.14, 0);
    } else if (typeKey === 'gt_v8') {
      [-0.36, -0.24, 0.24, 0.36].forEach((ex) => {
        addExhaustTip(W * ex, clear + 0.08, L * 0.49, 0.085, 0.065, 0.14, 0);
      });
    } else if (typeKey === 'supercar') {
      addBox('cabin', W * 1.02, bodyLowerH * 0.42, 0.58, 0, clear + bodyLowerH * 0.48, 0.48, FINISHES.darkTrim);
      addExhaustTip(-0.14, clear + 0.10, L * 0.49, 0.12, 0.07, 0.14, 0);
      addExhaustTip(0.14, clear + 0.10, L * 0.49, 0.12, 0.07, 0.14, 0);
    } else if (typeKey === 'jdm_coupe') {
      // Front intercooler & twin chrome cannon exhausts
      addBox('body', W * 0.42, 0.16, 0.08, 0, clear + 0.18, -L * 0.485, FINISHES.chrome);
      addExhaustTip(-W * 0.32, clear + 0.10, L * 0.49, 0.12, 0.10, 0.15, 0);
      addExhaustTip(W * 0.32, clear + 0.10, L * 0.49, 0.12, 0.10, 0.15, 0);
    } else if (typeKey === 'drift_coupe') {
      // Widebody blistered fenders + aggressive front aero splitter + exposed intercooler + vented hood + twin angled exhausts
      addBox('cabin', W * 1.055, bodyLowerH * 0.44, 0.84, 0, clear + bodyLowerH * 0.36, -L * 0.30, paint);
      addBox('cabin', W * 1.055, bodyLowerH * 0.44, 0.84, 0, clear + bodyLowerH * 0.36, L * 0.30, paint);
      addBox('body', W * 1.03, 0.055, 0.24, 0, clear + 0.05, -L * 0.495, FINISHES.darkTrim);
      addBox('body', 0.03, 0.12, 0.24, -W * 0.50, clear + 0.11, -L * 0.48, FINISHES.darkTrim);
      addBox('body', 0.03, 0.12, 0.24, W * 0.50, clear + 0.11, -L * 0.48, FINISHES.darkTrim);
      addBox('body', W * 0.46, 0.17, 0.09, 0, clear + 0.18, -L * 0.485, FINISHES.chrome);
      // Hood vent louvers
      const dHoodZ = -L * 0.5 + hoodLen * 0.54;
      addBox('body', 0.24, 0.025, hoodLen * 0.34, -W * 0.18, clear + bodyLowerH + 0.015, dHoodZ, FINISHES.darkTrim);
      addBox('body', 0.24, 0.025, hoodLen * 0.34, W * 0.18, clear + bodyLowerH + 0.015, dHoodZ, FINISHES.darkTrim);
      // Twin angled drift cannon exhausts
      addExhaustTip(-W * 0.30, clear + 0.10, L * 0.495, 0.115, 0.10, 0.18, -0.18);
      addExhaustTip(W * 0.30, clear + 0.10, L * 0.495, 0.115, 0.10, 0.18, 0.18);
    } else if (typeKey === 'ev_hyper') {
      // Volt Plaid GT: sleek aero electric flagship — panoramic glass roof, aero lower chin, flush side skirts, zero tailpipes
      addBox('cabin', cabinW * 0.88, 0.03, cabinLen * 0.68, 0, cabinY + cabinH * 0.475, cabinCenterZ, glass);
      addBox('body', W * 0.96, 0.045, 0.18, 0, clear + 0.05, -L * 0.49, FINISHES.darkTrim);
      addBox('body', W * 1.01, 0.06, L * 0.86, 0, clear + 0.05, 0, FINISHES.darkTrim);
    } else if (typeKey === 'muscle') {
      // Raised supercharger hood bulge + quad exhausts
      const scoopZ = -L * 0.5 + hoodLen * 0.56;
      addBox('body', W * 0.34, 0.08, hoodLen * 0.56, 0, clear + bodyLowerH + 0.03, scoopZ, FINISHES.darkTrim);
      addBox('body', W * 0.24, 0.05, 0.08, 0, clear + bodyLowerH + 0.05, scoopZ - hoodLen * 0.25, FINISHES.chrome);
      [-0.36, -0.25, 0.25, 0.36].forEach((ex) => {
        addExhaustTip(W * ex, clear + 0.09, L * 0.49, 0.08, 0.07, 0.14, 0);
      });
    } else if (typeKey === 'hypercar') {
      // Roof air scoop + rear dorsal aero fin + side carbon intakes + large twin exit exhaust
      addBox('cabin', 0.26, 0.10, 0.58, 0, cabinY + cabinH * 0.50, cabinCenterZ + 0.10, FINISHES.darkTrim);
      addBox('body', 0.04, 0.20, 0.55, 0, clear + bodyLowerH + 0.10, cabinCenterZ + cabinLen * 0.42, FINISHES.darkTrim);
      addBox('cabin', W * 1.03, bodyLowerH * 0.45, 0.65, 0, clear + bodyLowerH * 0.46, 0.42, FINISHES.darkTrim);
      addExhaustTip(-0.12, clear + 0.14, L * 0.49, 0.12, 0.09, 0.16, 0);
      addExhaustTip(0.12, clear + 0.14, L * 0.49, 0.12, 0.09, 0.16, 0);
    } else if (typeKey === 'rally_hatch') {
      // Quad rally bumper fog lamps + roof scoop + wide fender arches + twin exhausts
      [-0.24, -0.09, 0.09, 0.24].forEach((fx) => {
        addBox('body', 0.09, 0.09, 0.06, fx, clear + bodyLowerH * 0.36, -L * 0.5 + 0.01, LAMPS.headlight);
      });
      addBox('cabin', 0.22, 0.08, 0.34, 0, cabinY + cabinH * 0.49, cabinCenterZ - 0.10, FINISHES.darkTrim);
      addBox('cabin', W * 1.04, bodyLowerH * 0.40, 0.76, 0, clear + bodyLowerH * 0.35, -L * 0.30, paint);
      addBox('cabin', W * 1.04, bodyLowerH * 0.40, 0.76, 0, clear + bodyLowerH * 0.35, L * 0.30, paint);
      addExhaustTip(-W * 0.28, clear + 0.11, L * 0.49, 0.10, 0.08, 0.14, 0);
      addExhaustTip(W * 0.28, clear + 0.11, L * 0.49, 0.10, 0.08, 0.14, 0);
    } else if (typeKey === 'sport_suv') {
      // Hood twin vents + deep aggressive front splitter + quad chrome exhausts
      const hoodZ = -L * 0.5 + hoodLen * 0.55;
      addBox('body', 0.18, 0.03, hoodLen * 0.36, -W * 0.18, clear + bodyLowerH + 0.015, hoodZ, FINISHES.darkTrim);
      addBox('body', 0.18, 0.03, hoodLen * 0.36, W * 0.18, clear + bodyLowerH + 0.015, hoodZ, FINISHES.darkTrim);
      addBox('body', W * 0.99, 0.10, 0.16, 0, clear + 0.06, -L * 0.49, FINISHES.darkTrim);
      [-0.36, -0.26, 0.26, 0.36].forEach((ex) => {
        addExhaustTip(W * ex, clear + 0.10, L * 0.49, 0.08, 0.065, 0.14, 0);
      });
    } else if (typeKey === 'gt3') {
      // Front dive-plane canards + wide vented splitter + twin center exhausts
      addBox('body', W * 1.04, 0.05, 0.20, 0, clear + 0.05, -L * 0.49, FINISHES.darkTrim);
      addBox('body', 0.11, 0.035, 0.24, -W * 0.50, clear + bodyLowerH * 0.42, -L * 0.44, FINISHES.darkTrim);
      addBox('body', 0.11, 0.035, 0.24, W * 0.50, clear + bodyLowerH * 0.42, -L * 0.44, FINISHES.darkTrim);
      addExhaustTip(-0.09, clear + 0.09, L * 0.49, 0.09, 0.07, 0.15, 0);
      addExhaustTip(0.09, clear + 0.09, L * 0.49, 0.09, 0.07, 0.15, 0);
    } else if (typeKey === 'prototype') {
      // Le Mans sculpted wheel pontoons + dorsal shark fin + roof intake + center titanium exhaust
      addBox('cabin', W * 1.04, bodyLowerH * 0.72, 1.05, 0, clear + bodyLowerH * 0.44, -L * 0.31, paint);
      addBox('cabin', W * 1.04, bodyLowerH * 0.72, 1.05, 0, clear + bodyLowerH * 0.44, L * 0.31, paint);
      addBox('cabin', 0.28, 0.11, 0.62, 0, cabinY + cabinH * 0.50, cabinCenterZ + 0.08, FINISHES.darkTrim);
      addBox('body', 0.04, 0.26, 0.95, 0, clear + bodyLowerH + 0.13, cabinCenterZ + cabinLen * 0.52, FINISHES.darkTrim);
      addExhaustTip(0, clear + 0.14, L * 0.49, 0.22, 0.09, 0.18, 0);
    } else {
      // Everyday passenger vehicles (sedan, coupe, hatchback, wagon, suv, taxi, police)
      addExhaustTip(-W * 0.28, clear + 0.09, L * 0.488, 0.085, 0.06, 0.12, 0);
      if (typeKey === 'coupe' || typeKey === 'police' || typeKey === 'suv') {
        addExhaustTip(W * 0.28, clear + 0.09, L * 0.488, 0.085, 0.06, 0.12, 0);
      }
    }

    // Spoiler System (per customization override or archetype default)
    const spoilerStyle =
      custom.spoiler && custom.spoiler !== 'stock'
        ? custom.spoiler
        : typeKey === 'supercar' ||
          typeKey === 'hypercar' ||
          typeKey === 'jdm_coupe' ||
          typeKey === 'drift_coupe' ||
          typeKey === 'gt3' ||
          typeKey === 'prototype' ||
          typeKey === 'rally_hatch'
        ? 'gt'
        : typeKey === 'player_gt' || typeKey === 'gt_v8' || typeKey === 'muscle' || typeKey === 'sport_suv' || typeKey === 'ev_hyper'
        ? 'lip'
        : 'none';

    const deckY = clear + bodyLowerH;
    if (spoilerStyle === 'lip') {
      addBox('body', W * 0.84, 0.05, 0.14, 0, deckY + 0.02, L * 0.45, FINISHES.darkTrim);
    } else if (spoilerStyle === 'street') {
      addBox('body', W * 0.88, 0.04, 0.20, 0, deckY + 0.13, L * 0.43, FINISHES.darkTrim);
      addBox('body', 0.045, 0.12, 0.12, -W * 0.26, deckY + 0.06, L * 0.43, FINISHES.darkTrim);
      addBox('body', 0.045, 0.12, 0.12, W * 0.26, deckY + 0.06, L * 0.43, FINISHES.darkTrim);
    } else if (spoilerStyle === 'gt') {
      addBox('body', W * 0.94, 0.045, 0.26, 0, deckY + 0.21, L * 0.42, FINISHES.darkTrim);
      addBox('body', 0.05, 0.20, 0.14, -W * 0.30, deckY + 0.10, L * 0.42, FINISHES.darkTrim);
      addBox('body', 0.05, 0.20, 0.14, W * 0.30, deckY + 0.10, L * 0.42, FINISHES.darkTrim);
      addBox('body', 0.025, 0.11, 0.28, -W * 0.47, deckY + 0.21, L * 0.42, FINISHES.darkTrim);
      addBox('body', 0.025, 0.11, 0.28, W * 0.47, deckY + 0.21, L * 0.42, FINISHES.darkTrim);
    }

    // Racing Stripes (twin center stripes over hood, roof, and rear deck)
    if (STRIPE_HEX[custom.stripe] !== undefined) {
      const stripeMat = finish(STRIPE_HEX[custom.stripe], 0.32, 0.15);
      const stripeW = 0.14;
      const stripeSep = 0.11;
      const hoodStripeZ = -L * 0.5 + hoodLen * 0.5;
      const deckLen = L * Math.max(0.12, 1 - spec.hoodFrac - spec.cabinFrac);
      const deckStripeZ = L * 0.5 - deckLen * 0.5;
      [-stripeSep, stripeSep].forEach((sx) => {
        addBox('body', stripeW, 0.012, hoodLen * 0.92, sx, deckY + 0.008, hoodStripeZ, stripeMat);
        addBox('cabin', stripeW, 0.012, cabinLen * 0.72, sx, cabinY + cabinH * 0.47, cabinCenterZ, stripeMat);
        addBox('body', stripeW, 0.012, deckLen * 0.88, sx, deckY + 0.008, deckStripeZ, stripeMat);
      });
    }

    wheelZPositions.push(-L * 0.30, L * 0.30);
    frontZAxles.push(-L * 0.30);
  }

  // Front grille & rear license plate with recessed bezel
  if (typeKey !== 'semi' && typeKey !== 'bus' && typeKey !== 'big_rig' && typeKey !== 'ev_hyper') {
    const grilleY = clear + bodyLowerH * 0.46;
    addBox('body', W * 0.46, bodyLowerH * 0.32, 0.06, 0, grilleY, -L * 0.5 + 0.01, FINISHES.grille);
  } else if (typeKey === 'ev_hyper') {
    // Sleek aero EV lower chin intake instead of open radiator grille
    addBox('body', W * 0.56, bodyLowerH * 0.16, 0.05, 0, clear + bodyLowerH * 0.24, -L * 0.5 + 0.01, FINISHES.grille);
  }
  const plateY = typeKey === 'semi' || typeKey === 'big_rig' ? clear + 0.45 : clear + bodyLowerH * 0.42;
  addBox('body', 0.52, 0.15, 0.024, 0, plateY, L * 0.483 + 0.01, FINISHES.darkTrim);
  addBox('body', 0.48, 0.12, 0.03, 0, plateY, L * 0.486 + 0.01, FINISHES.plate);

  // Lighting positions
  const lightY =
    typeKey === 'van'
      ? clear + H * 0.24
      : typeKey === 'semi'
      ? clear + 0.65
      : typeKey === 'big_rig'
      ? clear + 0.78
      : typeKey === 'bus'
      ? clear + 0.55
      : clear + bodyLowerH * 0.64;
  const rearLightY =
    typeKey === 'van'
      ? clear + H * 0.26
      : typeKey === 'semi'
      ? clear + 0.56
      : typeKey === 'big_rig'
      ? clear + 0.62
      : typeKey === 'bus'
      ? clear + 0.68
      : clear + bodyLowerH * 0.70;
  const lightX = W * 0.38;
  const signalX = W * 0.45;
  const frontZ = -L * 0.5 + 0.01;
  const rearZ = L * 0.5 + 0.01;

  // Front headlights + Crisp DRL signatures
  addBox('body', W * 0.18, 0.12, 0.05, -lightX, lightY, frontZ, LAMPS.headlight);
  addBox('body', W * 0.18, 0.12, 0.05, lightX, lightY, frontZ, LAMPS.headlight);

  if (typeKey === 'ev_hyper') {
    // Full-width electric flagship front LED lightbar
    addBox('body', W * 0.84, 0.036, 0.048, 0, lightY + 0.01, frontZ - 0.005, LAMPS.daylight);
  } else if (typeKey === 'drift_coupe' || typeKey === 'jdm_coupe' || typeKey === 'gt_v8' || typeKey === 'gt3' || typeKey === 'supercar' || typeKey === 'hypercar' || typeKey === 'prototype' || typeKey === 'player_gt') {
    // Crisp lower LED DRL blades
    addBox('body', W * 0.20, 0.025, 0.052, -lightX, lightY - 0.075, frontZ - 0.004, LAMPS.daylight);
    addBox('body', W * 0.20, 0.025, 0.052, lightX, lightY - 0.075, frontZ - 0.004, LAMPS.daylight);
  } else if (typeKey !== 'semi' && typeKey !== 'big_rig' && typeKey !== 'bus') {
    addBox('body', W * 0.14, 0.020, 0.050, -lightX, lightY - 0.068, frontZ - 0.003, LAMPS.daylight);
    addBox('body', W * 0.14, 0.020, 0.050, lightX, lightY - 0.068, frontZ - 0.003, LAMPS.daylight);
  }

  glows.push(
    { channel: GLOW.HEADLIGHT, x: -lightX, y: lightY, z: frontZ - 0.04, size: 0.65, faces: -1 },
    { channel: GLOW.HEADLIGHT, x: lightX, y: lightY, z: frontZ - 0.04, size: 0.65, faces: -1 }
  );

  // Rear taillights & brake clusters
  addBox('body', W * 0.20, 0.11, 0.05, -lightX, rearLightY, rearZ, LAMPS.tail);
  addBox('body', W * 0.20, 0.11, 0.05, lightX, rearLightY, rearZ, LAMPS.tail);
  addBox('body', W * 0.16, 0.11, 0.06, -lightX + 0.02, rearLightY, rearZ + 0.005, LAMPS.brake);
  addBox('body', W * 0.16, 0.11, 0.06, lightX - 0.02, rearLightY, rearZ + 0.005, LAMPS.brake);

  if (
    typeKey === 'gt_v8' ||
    typeKey === 'supercar' ||
    typeKey === 'hypercar' ||
    typeKey === 'gt3' ||
    typeKey === 'prototype' ||
    typeKey === 'ev_hyper' ||
    typeKey === 'drift_coupe'
  ) {
    // Sleek full-width rear LED light bar
    addBox('body', W * 0.74, 0.036, 0.046, 0, rearLightY, rearZ + 0.003, LAMPS.tail);
  }

  const highBrakeY =
    typeKey === 'van' || typeKey === 'semi' || typeKey === 'bus' || typeKey === 'big_rig'
      ? H - 0.22
      : typeKey === 'pickup' || typeKey === 'sport_pickup'
      ? clear + bodyLowerH * 0.92
      : clear + bodyLowerH + 0.04;
  const highBrakeZ =
    typeKey === 'van' ||
    typeKey === 'semi' ||
    typeKey === 'bus' ||
    typeKey === 'big_rig' ||
    typeKey === 'pickup' ||
    typeKey === 'sport_pickup'
      ? L * 0.5 + 0.01
      : L * 0.44;
  addBox('body', W * 0.24, 0.045, 0.05, 0, highBrakeY, highBrakeZ, LAMPS.brake);

  glows.push(
    { channel: GLOW.BRAKE, x: -lightX, y: rearLightY, z: rearZ + 0.05, size: 0.75, faces: 1 },
    { channel: GLOW.BRAKE, x: lightX, y: rearLightY, z: rearZ + 0.05, size: 0.75, faces: 1 }
  );

  // Left & Right Turn Signals (also support hazard mode dir === 2)
  addBox('body', 0.11, 0.09, 0.06, -signalX, lightY - 0.03, frontZ, LAMPS.left);
  addBox('body', 0.11, 0.09, 0.06, -signalX, rearLightY - 0.01, rearZ + 0.006, LAMPS.left);
  addBox('body', 0.11, 0.09, 0.06, signalX, lightY - 0.03, frontZ, LAMPS.right);
  addBox('body', 0.11, 0.09, 0.06, signalX, rearLightY - 0.01, rearZ + 0.006, LAMPS.right);

  glows.push(
    { channel: GLOW.LEFT, x: -signalX, y: rearLightY - 0.01, z: rearZ + 0.06, size: 0.65, faces: 1 },
    { channel: GLOW.LEFT, x: -signalX, y: lightY - 0.03, z: frontZ - 0.05, size: 0.55, faces: -1 },
    { channel: GLOW.RIGHT, x: signalX, y: rearLightY - 0.01, z: rearZ + 0.06, size: 0.65, faces: 1 },
    { channel: GLOW.RIGHT, x: signalX, y: lightY - 0.03, z: frontZ - 0.05, size: 0.55, faces: -1 }
  );

  const wheels = wheelZPositions.map((z) => ({ z, steers: frontZAxles.includes(z) }));
  return { spec, isPlayer, parts, glows, exhaustTips, wheels, rim, lightX, lightY, frontZ };
}

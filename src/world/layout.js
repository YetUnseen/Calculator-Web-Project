export const OPP_LANE_CENTERS = [-14.3, -18.0, -21.7];

export const ROAD_MIN_D = -9.5;
export const ROAD_MAX_D = 10.5;

export const OPP_MIN_D = -25.8;
export const OPP_MAX_D = -10.5;

export const MEDIAN_CENTER_D = -10.0;
export const RIGHT_RAIL_D = 10.75;

export const SLIP_MIN_D = 7.36;
export const SLIP_MAX_D = 13.6;

export const STEP = 4.0;
export const ROW_BEHIND = 40; // 160m behind player
export const ROW_AHEAD = 175; // 700m ahead of player
export const NUM_ROWS = ROW_BEHIND + ROW_AHEAD + 1; // 216 rows
// The road is laid out again each time the player has covered this many rows
export const REBASE_ROWS = 4;
export const TEX_LEN = 24.0; // 6 * STEP (exact multiple of STEP = 4m)

export const REST_AREA_FIRST_S = 2250;
export const REST_AREA_STEP = 2900;

export const BILLBOARD_FIRST_S = 520;
export const BILLBOARD_STEP = 1280;

export const TURBINE_FIRST_S = 1480;
export const TURBINE_STEP = 2100;

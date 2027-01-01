// src/sim/live.ts
var MINUTE = 6e4;
var FRESH_MS = 20 * MINUTE;
var isIndex = (value) => typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 99;
function measuredAt(body) {
  for (const [key, value] of Object.entries(body)) {
    if (!/date|time/i.test(key) || typeof value !== "string") continue;
    const at = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value}+03:00`);
    if (Number.isFinite(at)) return at;
  }
  return null;
}
function readCityIndex(body, now) {
  const one = Array.isArray(body) ? body[body.length - 1] : body;
  if (one === null || typeof one !== "object") return null;
  const { TI, TrafficIndex } = one;
  const index = Number.isFinite(Number(TI ?? NaN)) ? Number(TI) : Number(TrafficIndex ?? NaN);
  if (!isIndex(index)) return null;
  const at = measuredAt(one);
  if (at !== null && Math.abs(now - at) > 60 * MINUTE) return null;
  return Math.round(index);
}

// server/traffic.ts
var SOURCE = "https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndex_Sc1_Cont";
var PATIENCE_MS = 4e3;
var KEEP_MS = 4 * 6e4;
var KEEP_FAILURE_MS = 6e4;
var LONGEST = 2e4;
var last = { index: null, at: 0 };
var until = 0;
var asking = null;
async function ask() {
  const now = Date.now();
  let index = null;
  try {
    const response = await fetch(SOURCE, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(PATIENCE_MS) });
    const text = response.ok ? await response.text() : "";
    if (text && text.length < LONGEST) index = readCityIndex(JSON.parse(text), now);
  } catch {
  }
  if (index !== null) last = { index, at: now };
  until = now + (index === null ? KEEP_FAILURE_MS : KEEP_MS);
}
function forget() {
  last = { index: null, at: 0 };
  until = 0;
}
async function traffic(_request, response) {
  if (Date.now() >= until) {
    asking ??= ask().finally(() => {
      asking = null;
    });
    await asking;
  }
  const seconds = Math.max(30, Math.round((until - Date.now()) / 1e3));
  response.statusCode = 200;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "public, max-age=60");
  response.setHeader("Vercel-CDN-Cache-Control", `max-age=${seconds}`);
  response.end(JSON.stringify(last));
}
export {
  traffic as default,
  forget
};

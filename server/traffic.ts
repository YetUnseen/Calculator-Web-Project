// How busy Istanbul is, for the traffic level that follows it. Runs on Vercel as api/traffic.js. The city gives the index away without an
// account, but not to pages of other sites, so this asks on their behalf. Nothing about whoever asks is passed on or kept.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readCityIndex, type LiveAnswer } from '../src/sim/live.ts';

const SOURCE = 'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndex_Sc1_Cont';
const PATIENCE_MS = 4000;
const KEEP_MS = 4 * 60000;
/** The city is not asked again at once if it did not answer. */
const KEEP_FAILURE_MS = 60000;
const LONGEST = 20000;

let last: LiveAnswer = { index: null, at: 0 };
let until = 0;
let asking: Promise<void> | null = null;

async function ask() {
  const now = Date.now();
  let index: number | null = null;
  try {
    const response = await fetch(SOURCE, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(PATIENCE_MS) });
    const text = response.ok ? await response.text() : '';
    if (text && text.length < LONGEST) index = readCityIndex(JSON.parse(text), now);
  } catch {
    // No answer, or not one that makes sense: the game knows what to do without
  }
  // The last good one is still better than none: it says itself how old it is
  if (index !== null) last = { index, at: now };
  until = now + (index === null ? KEEP_FAILURE_MS : KEEP_MS);
}

/** Forgets everything, for the tests. */
export function forget() {
  last = { index: null, at: 0 };
  until = 0;
}

export default async function traffic(_request: IncomingMessage, response: ServerResponse) {
  if (Date.now() >= until) {
    asking ??= ask().finally(() => { asking = null; });
    await asking;
  }
  const seconds = Math.max(30, Math.round((until - Date.now()) / 1000));
  response.statusCode = 200;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'public, max-age=60');
  // Everybody gets the same answer, so the network in front of this may keep it as well
  response.setHeader('Vercel-CDN-Cache-Control', `max-age=${seconds}`);
  response.end(JSON.stringify(last));
}

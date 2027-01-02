import { FRESH_MS, liveNote, readLiveAnswer, type LiveAnswer } from '../sim/live';

const PATH = '/api/traffic';
const ASK_EVERY_MS = 5 * 60000;
const PATIENCE_MS = 6000;

/** Asks how busy Istanbul is, without ever making anyone wait: until there is an answer, and without one, what is usual has to do. */
export class LiveTraffic {
  private answer: LiveAnswer | null = null;
  private asked = -Infinity;

  /** @param onAnswer called when there is something new to show */
  constructor(private readonly onAnswer: () => void) {}

  get now() {
    return liveNote(this.answer, Date.now());
  }

  /** Call as often as you like while the level is in use. */
  refresh() {
    const now = Date.now();
    if (now - this.asked < ASK_EVERY_MS || !LiveTraffic.hasServer(location)) return;
    this.asked = now;
    void this.ask();
  }

  /** A page opened from disk, or while working on the game, has nobody to ask. */
  static hasServer({ protocol, hostname }: Pick<Location, 'protocol' | 'hostname'>) {
    return /^https?:$/.test(protocol) && !/^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(hostname);
  }

  private async ask() {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), PATIENCE_MS);
    try {
      const response = await fetch(PATH, { signal: stop.signal, credentials: 'omit' });
      const answer = response.ok ? readLiveAnswer(await response.json(), Date.now()) : null;
      if (answer) this.answer = answer;
      else if (this.answer && Date.now() - this.answer.at > FRESH_MS) this.answer = null;
    } catch {
      // Offline, or a host without the function
    } finally {
      clearTimeout(timer);
    }
    this.onAnswer();
  }
}

import index from '../../data/sounds/index.json';

interface Clip {
  file: string;
  /** The part that repeats, in seconds. */
  loop?: number[];
}
interface EngineClip extends Clip {
  rpm: number;
}
export type ShotKind = 'blowoff' | 'backfire' | 'overrun' | 'start' | 'startDiesel';
export type BedKind = 'squeal' | 'rain';

export interface EngineLoop {
  buffer: AudioBuffer;
  rpm: number;
  loop: number[];
}

const BANKS = index.banks as Record<string, EngineClip[]>;
const SHOTS = index.shots as Record<ShotKind, Clip[]>;
const BEDS = index.beds as Record<BedKind, Clip>;

const SCRIPT_URL = new URL('sounds.js', (document.currentScript as HTMLScriptElement | null)?.src ?? location.href).href;

/** The files, as text, by name. They come in a script of their own, because a page opened from disk may not read files. */
let files: Promise<Record<string, string>> | null = null;

function loadFiles() {
  files ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.onload = () => {
      const scope = globalThis as { HIGHWAY_SOUNDS?: Record<string, string> };
      if (scope.HIGHWAY_SOUNDS) resolve(scope.HIGHWAY_SOUNDS);
      else reject(new Error('No sounds in the script'));
      delete scope.HIGHWAY_SOUNDS;
      script.remove();
    };
    script.onerror = () => {
      // Tried again with the next car; until then the engine is a synthesiser
      files = null;
      script.remove();
      reject(new Error('The sounds could not be downloaded'));
    };
    document.head.append(script);
  });
  return files;
}

/** Recorded sounds, unpacked when first needed. */
export class Recordings {
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();

  constructor(private readonly ctx: BaseAudioContext) {}

  private decode(file: string) {
    let buffer = this.buffers.get(file);
    if (!buffer) {
      buffer = loadFiles().then((all) => {
        const raw = atob(all[file]);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return this.ctx.decodeAudioData(bytes.buffer);
      });
      buffer.catch(() => this.buffers.delete(file));
      this.buffers.set(file, buffer);
    }
    return buffer;
  }

  /** The loops of an engine, from slow to fast. */
  engine(bank: string): Promise<EngineLoop[]> {
    return Promise.all(BANKS[bank].map(async ({ file, rpm, loop }) => ({ buffer: await this.decode(file), rpm, loop: loop! })));
  }

  /** The one loop of an engine that was made nearest to this speed. */
  async near(bank: string, rpm: number): Promise<EngineLoop> {
    const clip = BANKS[bank].reduce((best, one) => (Math.abs(Math.log(one.rpm / rpm)) < Math.abs(Math.log(best.rpm / rpm)) ? one : best));
    return { buffer: await this.decode(clip.file), rpm: clip.rpm, loop: clip.loop! };
  }

  shots(kind: ShotKind) {
    return Promise.all(SHOTS[kind].map(({ file }) => this.decode(file)));
  }

  async bed(kind: BedKind) {
    const { file, loop } = BEDS[kind];
    return { buffer: await this.decode(file), loop: loop! };
  }
}

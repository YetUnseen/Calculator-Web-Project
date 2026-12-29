import { byId, create } from '../ui/dom';
import { parseYouTubeInput, type RadioSource } from './youtubeLink';

/** The part of YouTube's player that the radio uses. */
interface YouTubePlayer {
  setVolume(percent: number): void;
  loadPlaylist(options: { list: string; listType: 'playlist'; index: number }): void;
  loadVideoById(id: string): void;
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  previousVideo(): void;
  getVideoData(): { title?: string };
}

declare global {
  interface Window {
    YT?: { Player: new (mount: HTMLElement, options: object) => YouTubePlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface Preset {
  title: string;
  raw: string;
  parsed: RadioSource;
}

const STORAGE_KEY = 'highway_radio_v1';
const MAX_PRESETS = 12;
const TITLE_LENGTH = 60;
const DEFAULT_VOLUME = 60;
const API_URL = 'https://www.youtube.com/iframe_api';
const API_TIMEOUT_MS = 15000;
const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 };

const ERRORS: Record<number, string> = {
  2: 'Invalid YouTube video/playlist ID',
  100: 'Video not found or private',
  101: 'Embed blocked by uploader — try another video or topic upload',
  150: 'Embed blocked by uploader — try another video or topic upload'
};

function fallbackTitle(source: RadioSource) {
  return source.type === 'playlist' ? `Playlist (${source.listId.slice(0, 10)}...)` : `YouTube (${source.videoId})`;
}

function readStored(storage: Storage | null) {
  const stored = { volume: DEFAULT_VOLUME, presets: [] as Preset[] };
  try {
    const data = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}') || {};
    if (Number.isFinite(data.volume)) stored.volume = Math.max(0, Math.min(100, Math.round(data.volume)));
    for (const preset of Array.isArray(data.presets) ? data.presets : []) {
      const parsed = preset && parseYouTubeInput(preset.raw);
      if (!parsed || stored.presets.length >= MAX_PRESETS) continue;
      const title = typeof preset.title === 'string' ? preset.title.trim().slice(0, TITLE_LENGTH) : '';
      stored.presets.push({ title: title || fallbackTitle(parsed), raw: preset.raw.trim(), parsed });
    }
  } catch {
    // Nothing stored, storage blocked or unreadable: start with an empty radio
  }
  return stored;
}

/** The car radio: plays YouTube links in a small panel, and remembers favourites. */
export class Radio {
  _slider: HTMLInputElement;
  _url: HTMLInputElement;
  dock: HTMLElement;
  _apiTimer: number;
  _waiting: RadioSource | null;
  _ready: boolean;
  _player: YouTubePlayer | null;
  _isError: boolean;
  _status: string;
  title: string;
  source: { raw: string; parsed: RadioSource } | null;
  playing: boolean;
  compact: boolean;
  open: boolean;
  presets: Preset[];
  volume: number;
  onChange: (radio: Radio) => void;
  storage: Storage | null;

  /**
   * @param {Storage|null} storage
   * @param {(radio: Radio) => void} onChange called when what is playing or shown changes
   */
  constructor(storage: Storage | null, onChange: (radio: Radio) => void) {
    this.storage = storage;
    this.onChange = onChange;
    const { volume, presets } = readStored(storage);
    this.volume = volume;
    this.presets = presets;
    this.open = false;
    this.compact = false;
    this.playing = false;
    this.source = null;
    this.title = '';
    this._status = 'Paste a YouTube link or ID';
    this._isError = false;
    this._player = null;
    this._ready = false;
    this._waiting = null;
    this._apiTimer = 0;
    this._bind();
    this._showPresets();
    this._sync();
  }

  _bind() {
    this.dock = byId('hud-radio-dock');
    this._url = byId<HTMLInputElement>('radio-url-input');
    this._slider = byId<HTMLInputElement>('radio-volume');
    const onClick = (id: string, action: () => void) => byId(id).addEventListener('click', action);
    onClick('btn-radio-close', () => this.close());
    onClick('btn-radio-compact', () => {
      this.compact = !this.compact;
      this._sync();
    });
    onClick('btn-radio-play', () => this.togglePlay());
    onClick('btn-radio-prev', () => this.skip(-1));
    onClick('btn-radio-next', () => this.skip(1));
    onClick('btn-radio-save', () => this.savePreset());
    onClick('btn-radio-load', () => this.load(this._url.value));
    this._url.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      this.load(this._url.value);
      this._url.blur();
    });
    this._slider.value = String(this.volume);
    this._slider.addEventListener('input', () => {
      this.volume = Number(this._slider.value);
      if (this._ready) this._player?.setVolume(this.volume);
    });
    this._slider.addEventListener('change', () => this._save());
    // The video lives in its own frame and takes the keyboard when clicked. Take it back as soon
    // as the pointer leaves
    document.addEventListener('pointermove', () => this.releaseFocus(), { passive: true });
  }

  /** Whether the video frame has the keyboard. */
  get hasFocus() {
    const { activeElement } = document;
    return !!activeElement && activeElement.tagName === 'IFRAME' && this.dock.contains(activeElement);
  }

  releaseFocus() {
    if (!this.hasFocus) return;
    (document.activeElement as HTMLElement).blur();
    window.focus();
  }

  _setStatus(text: string, isError = false) {
    this._status = text;
    this._isError = isError;
    this._sync();
  }

  _save() {
    if (!this.storage) return;
    const presets = this.presets.map(({ title, raw }) => ({ title, raw }));
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ volume: this.volume, presets }));
    } catch {
      // Storage is full or blocked; the radio still works for this visit
    }
  }

  // --- YouTube player -----------------------------------------------------------------------

  /** Fetches YouTube's player the first time it is needed. A failed attempt can be repeated. */
  _requestPlayer() {
    if (this._player || this._apiTimer) return;
    if (window.YT && window.YT.Player) {
      this._createPlayer();
      return;
    }
    const script = create('script', { src: API_URL });
    const fail = () => {
      clearTimeout(this._apiTimer);
      this._apiTimer = 0;
      script.remove();
      this._waiting = null;
      this._setStatus('YouTube could not be reached — check your connection and try again', true);
    };
    script.addEventListener('error', fail);
    this._apiTimer = window.setTimeout(fail, API_TIMEOUT_MS);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(this._apiTimer);
      this._apiTimer = 0;
      this._createPlayer();
    };
    document.head.append(script);
  }

  _createPlayer() {
    if (this._player) return;
    const playerVars: Record<string, string | number> = { autoplay: 1, controls: 1, modestbranding: 1, rel: 0, playsinline: 1 };
    if (/^https?:$/.test(window.location.protocol)) playerVars.origin = window.location.origin;
    if (!window.YT) return;
    this._player = new window.YT.Player(byId('radio-yt-mount'), {
      width: '100%',
      height: '142',
      playerVars,
      events: {
        onReady: () => {
          this._ready = true;
          this._player?.setVolume(this.volume);
          if (this._waiting) this._start(this._waiting);
          this._waiting = null;
        },
        onStateChange: ({ data }: { data: number }) => this._onPlayerState(data),
        onError: ({ data }: { data: number }) => {
          this.playing = false;
          this._setStatus(ERRORS[data] || 'Playback error — try another link', true);
        }
      }
    });
  }

  _start(source: RadioSource) {
    if (source.type === 'playlist') this._player?.loadPlaylist({ list: source.listId, listType: 'playlist', index: 0 });
    else this._player?.loadVideoById(source.videoId);
    this._player?.setVolume(this.volume);
  }

  _onPlayerState(state: number) {
    if (state === STATE.PLAYING) {
      if (!this.open) {
        // It finished loading after the radio was closed
        this._player?.pauseVideo();
        return;
      }
      this.playing = true;
      this._learnTitle();
      this._setStatus('Playing');
      this.releaseFocus();
    } else if (state === STATE.PAUSED) {
      this.playing = false;
      this._setStatus('Paused');
      this.releaseFocus();
    } else if (state === STATE.BUFFERING) {
      this._setStatus('Buffering...');
    } else if (state === STATE.ENDED) {
      this.playing = false;
      this._setStatus('Ended');
      if (this.open && this.presets.length > 1) this._loadPreset(this._presetIndex() + 1);
    }
  }

  _learnTitle() {
    const title = this._player?.getVideoData().title;
    if (!title) return;
    this.title = title;
    const preset = this.presets[this._presetIndex()];
    if (preset && preset.title !== title) {
      preset.title = title.slice(0, TITLE_LENGTH);
      this._save();
      this._showPresets();
    }
  }

  // --- Controls -----------------------------------------------------------------------------

  toggle() {
    if (this.open) this.close();
    else this.show();
  }

  show() {
    this.open = true;
    this._requestPlayer();
    this._sync();
  }

  /** Hides the radio and stops the music, including anything still loading. */
  close() {
    this.open = false;
    this.playing = false;
    this._waiting = null;
    if (this._ready) this._player?.pauseVideo();
    if (this.source) this._status = 'Paused';
    if (this.dock.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this._sync();
  }

  load(text: string, title?: string) {
    const parsed = parseYouTubeInput(text);
    if (!parsed) {
      this._setStatus('Invalid YouTube link or ID', true);
      return;
    }
    this.source = { raw: text.trim(), parsed };
    this.title = title || fallbackTitle(parsed);
    this.open = true;
    this._setStatus('Loading...');
    if (this._ready) {
      this._start(parsed);
    } else {
      this._waiting = parsed;
      this._requestPlayer();
    }
  }

  togglePlay() {
    if (!this.source) {
      this.open = true;
      this._setStatus('Paste a YouTube link first');
      this._url.focus();
      return;
    }
    if (!this._ready) {
      this.load(this.source.raw, this.title);
    } else if (this.playing) {
      this._player?.pauseVideo();
    } else {
      this.open = true;
      this._player?.playVideo();
      this._sync();
    }
  }

  /** @param {number} dir 1 for the next track, -1 for the previous one */
  skip(dir: number) {
    if (this.source && this.source.parsed.type === 'playlist' && this._ready) {
      if (dir > 0) this._player?.nextVideo();
      else this._player?.previousVideo();
      return;
    }
    if (this.presets.length === 0) return;
    const current = this._presetIndex();
    this._loadPreset(current === -1 && dir < 0 ? this.presets.length - 1 : current + dir);
  }

  _presetIndex() {
    return this.source ? this.presets.findIndex(({ raw }) => raw === this.source?.raw) : -1;
  }

  _loadPreset(index: number) {
    const count = this.presets.length;
    const preset = this.presets[((index % count) + count) % count];
    this._url.value = preset.raw;
    this.load(preset.raw, preset.title);
  }

  savePreset() {
    if (!this.source) {
      this._setStatus('Load a track before saving');
      return;
    }
    const preset = { title: this.title.slice(0, TITLE_LENGTH), ...this.source };
    const existing = this._presetIndex();
    if (existing >= 0) this.presets[existing] = preset;
    else this.presets = [preset, ...this.presets].slice(0, MAX_PRESETS);
    this._save();
    this._showPresets();
    this._setStatus('Saved preset');
  }

  _showPresets() {
    byId('radio-presets-list').replaceChildren(...this.presets.map((preset, index) => {
      const play = create('button', { type: 'button', className: 'radio-preset-play', text: preset.title, title: preset.raw });
      play.addEventListener('click', () => this._loadPreset(index));
      const remove = create('button', { type: 'button', className: 'radio-preset-del', text: '×', 'aria-label': `Remove ${preset.title}` });
      remove.addEventListener('click', () => {
        this.presets.splice(index, 1);
        this._save();
        this._showPresets();
      });
      return create('div', { className: 'radio-preset-chip' }, [play, remove]);
    }));
  }

  _sync() {
    const { open, compact, playing, source } = this;
    this.dock.classList.toggle('hidden', !open);
    this.dock.classList.toggle('compact', compact);
    const toggle = byId('btn-radio-compact');
    toggle.textContent = compact ? '▸' : '▾';
    toggle.setAttribute('aria-expanded', String(!compact));
    byId('radio-yt-wrap').classList.toggle('empty', !source);
    byId('radio-empty-hint').classList.toggle('hidden', !!source);
    byId('radio-now-playing').textContent = this.title || 'No station loaded';
    const play = byId('btn-radio-play');
    play.textContent = playing ? '❚❚' : '▶';
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    const status = byId('radio-status');
    status.textContent = this._status;
    status.classList.toggle('error', this._isError);
    byId('hud-radio-dot').classList.toggle('playing', playing);
    byId('btn-radio').classList.toggle('active', open);
    this.onChange(this);
  }
}

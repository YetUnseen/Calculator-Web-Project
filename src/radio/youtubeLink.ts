export type RadioSource =
  | { type: 'video'; videoId: string }
  | { type: 'playlist'; listId: string; videoId: string | null };

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,}$/;
const SAFE_PLAYLIST_PREFIX_RE = /^(PL|OLAK|UU|LL|FL)/;

/**
 * Parse a YouTube URL or bare video/playlist ID into a structured target.
 * Returns { type: 'video', videoId } or { type: 'playlist', listId, videoId } or null.
 */
export function parseYouTubeInput(raw: unknown): RadioSource | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_RE.test(trimmed)) {
    return { type: 'video', videoId: trimmed };
  }
  if (SAFE_PLAYLIST_PREFIX_RE.test(trimmed) && PLAYLIST_ID_RE.test(trimmed)) {
    return { type: 'playlist', listId: trimmed, videoId: null };
  }

  let urlObj = null;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    urlObj = new URL(withProto);
  } catch {
    return null;
  }

  const host = (urlObj.hostname || '').toLowerCase().replace(/^www\./, '');
  const isYtHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be';
  if (!isYtHost) return null;

  let videoId = null;
  const parts = (urlObj.pathname || '').split('/').filter(Boolean);

  if (host === 'youtu.be') {
    if (parts[0] && VIDEO_ID_RE.test(parts[0])) {
      videoId = parts[0];
    }
  } else {
    const qv = urlObj.searchParams.get('v');
    if (qv && VIDEO_ID_RE.test(qv)) {
      videoId = qv;
    } else if (
      parts.length >= 2 &&
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      VIDEO_ID_RE.test(parts[1])
    ) {
      videoId = parts[1];
    }
  }

  const rawList = urlObj.searchParams.get('list');
  if (rawList && PLAYLIST_ID_RE.test(rawList)) {
    if (/^RD/.test(rawList) && videoId) {
      return { type: 'video', videoId };
    }
    if (SAFE_PLAYLIST_PREFIX_RE.test(rawList) || !videoId) {
      return { type: 'playlist', listId: rawList, videoId: videoId || null };
    }
  }

  if (videoId) {
    return { type: 'video', videoId };
  }
  return null;
}

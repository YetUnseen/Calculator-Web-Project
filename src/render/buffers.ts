import type { BufferAttribute, InterleavedBuffer } from 'three';

/** Sends the first `count` entries of something that changes often to the graphics card, and not the unused room behind them. */
export function send(data: BufferAttribute | InterleavedBuffer, count: number) {
  if (!count) return;
  data.clearUpdateRanges();
  data.addUpdateRange(0, count * ('stride' in data ? data.stride : data.itemSize));
  data.needsUpdate = true;
}

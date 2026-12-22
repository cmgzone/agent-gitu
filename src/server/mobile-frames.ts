/**
 * One bounded page of typed frames for a native poller.
 *
 * Frames carry no row cursor (`i`), so a poller cannot reuse the event cursor:
 * it tracks how many frames it has consumed from the session's ever-growing
 * total. The in-memory buffer trims from the front, which shifts array indices
 * but never the total, so the cursor stays meaningful across trims:
 *
 *   position in buffer = consumed - (total - buffered)
 *
 * A cursor from an older process (or one the buffer already dropped) cannot be
 * mapped; it restarts from the first buffered frame and the client de-duplicates
 * by content key.
 */
export interface FrameWindow<T> {
  frames: T[];
  /** Consumed count after this page; pass it back as `after`. */
  frameCursor: number;
}

export function frameWindow<T>(frames: readonly T[], frameTotal: number, after: number, limit = 200): FrameWindow<T> {
  const buffered = frames.length;
  const total = Math.max(buffered, frameTotal);
  const start = after < 0 || after > total || after < total - buffered
    ? 0
    : after - (total - buffered);
  const page = frames.slice(start, start + limit);
  return { frames: page, frameCursor: total - buffered + start + page.length };
}

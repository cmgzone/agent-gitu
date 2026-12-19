import { describe, expect, it } from 'vitest';
import { frameWindow } from '../src/server/mobile-frames.js';

const frames = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `f${from + i}`);

describe('native frame polling window', () => {
  it('sends everything from a fresh cursor and reports the consumed count', () => {
    const window = frameWindow(frames(3), 3, -1);
    expect(window.frames).toEqual(['f0', 'f1', 'f2']);
    expect(window.frameCursor).toBe(3);
  });

  it('sends nothing when the cursor is caught up', () => {
    const window = frameWindow(frames(3), 3, 3);
    expect(window.frames).toEqual([]);
    expect(window.frameCursor).toBe(3);
  });

  it('pages more than the limit and resumes exactly where it stopped', () => {
    const all = frames(450);
    const first = frameWindow(all, all.length, -1);
    expect(first.frames).toHaveLength(200);
    expect(first.frameCursor).toBe(200);
    const second = frameWindow(all, all.length, first.frameCursor);
    expect(second.frames[0]).toBe('f200');
    expect(second.frames).toHaveLength(200);
    const third = frameWindow(all, all.length, second.frameCursor);
    expect(third.frames).toHaveLength(50);
    expect(third.frameCursor).toBe(450);
  });

  it('maps a cursor across a trimmed buffer instead of losing the tail', () => {
    // 500 published, the buffer keeps the newest 300 (indices 200..499).
    const kept = frames(300, 200);
    const window = frameWindow(kept, 500, 480);
    // Position 480 lives at index 480 - (500 - 300) = 280.
    expect(window.frames).toEqual(['f480', 'f481', 'f482', 'f483', 'f484', 'f485', 'f486', 'f487', 'f488', 'f489', 'f490', 'f491', 'f492', 'f493', 'f494', 'f495', 'f496', 'f497', 'f498', 'f499']);
    expect(window.frameCursor).toBe(500);
  });

  it('restarts from the buffer when the cursor predates it or belongs to another process', () => {
    const kept = frames(3, 7);
    expect(frameWindow(kept, 10, 2).frames).toEqual(['f7', 'f8', 'f9']);
    expect(frameWindow(kept, 10, 999).frames).toEqual(['f7', 'f8', 'f9']);
    expect(frameWindow(kept, 10, 999).frameCursor).toBe(10);
  });

  it('treats a missing total as the buffered length', () => {
    const window = frameWindow(frames(2), 2, -1);
    expect(window.frameCursor).toBe(2);
  });
});

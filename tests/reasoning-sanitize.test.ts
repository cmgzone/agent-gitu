import { describe, expect, it } from 'vitest';
import { isOpaqueReasoningChunk, isOpaqueReasoningToken, sanitizeVisibleReasoning } from '../src/llm/reasoning-sanitize.js';

describe('reasoning-sanitize', () => {
  it('filters out encrypted base64 and rt1.1 reasoning blobs', () => {
    const blob =
      'LPdZO0ZY2N72hIG1fi05tFZcVHy3nFog/P6r09l12xR8z+mV9q3k7w1b4n2m8v5c1x9z0a2s4d6f8g0h2j4k6l8p0q2w4e6r8t0y2u4i6o8p0=rt1.1.7JAyKaKIGjUes92omAbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/==';
    expect(isOpaqueReasoningToken(blob)).toBe(true);
    expect(isOpaqueReasoningChunk(blob)).toBe(true);
    expect(sanitizeVisibleReasoning(blob)).toBe('');
  });

  it('preserves readable English prose, URLs, and file paths while stripping opaque signatures', () => {
    const raw = [
      'Inspecting apps/android-native/app/src/main/java/dev/agentgitu/mobile/ui/screens/AgentScreen.kt',
      'Checking docs at https://example.com/api/v1/SomeLongMixedCaseToken1234567890',
      'LPdZO0ZY2N72hIG1fi05tFZcVHy3nFog/P6r09l12xR8z+mV9q3k7w=rt1.1.7JAyKaKIGjUes92om',
      'Next I will update the header layout.',
    ].join('\n');
    expect(sanitizeVisibleReasoning(raw)).toBe(
      [
        'Inspecting apps/android-native/app/src/main/java/dev/agentgitu/mobile/ui/screens/AgentScreen.kt',
        'Checking docs at https://example.com/api/v1/SomeLongMixedCaseToken1234567890',
        'Next I will update the header layout.',
      ].join('\n'),
    );
  });

  it('does not treat short streaming word or whitespace deltas as opaque chunks', () => {
    expect(isOpaqueReasoningChunk(' ')).toBe(false);
    expect(isOpaqueReasoningChunk('Checking')).toBe(false);
    expect(isOpaqueReasoningChunk(' the layout file.\n')).toBe(false);
  });
});

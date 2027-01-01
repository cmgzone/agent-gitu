const SOURCE_EXT_RE = /\.(?:kt|kts|java|ts|tsx|js|mjs|cjs|jsx|json|md|css|scss|html|xml|yml|yaml|toml|gradle|py|go|rs|sh|ps1|txt|log)$/i;
const OPAQUE_CHARS_RE = /^[A-Za-z0-9+/=._:-]+$/;
const RT_SIGNATURE_RE = /(?:^|=)rt\d+\.[a-z0-9]+\./i;
const PURE_BASE64_PADDED_RE = /^[A-Za-z0-9+/]+={1,2}$/;
const NORMAL_UNIX_PATH_RE = /^[a-z0-9._-]+(?:\/[a-zA-Z0-9._-]+)+$/;

function stripTokenPunctuation(token: string): string {
  return token.trim().replace(/^["',;()[\]{}]+|["',;()[\]{}]+$/g, '');
}

/**
 * True when a token prefix already unambiguously identifies an encrypted
 * reasoning blob (e.g. `rt1.prd1.…`, `=rt1.1.…`, `gAAAA…`) before the full
 * token finishes streaming.
 */
function isOpaqueReasoningPrefix(fragment: string): boolean {
  const cleaned = stripTokenPunctuation(fragment);
  if (!cleaned || cleaned.includes('://')) return false;
  if (RT_SIGNATURE_RE.test(cleaned)) return true;
  if (/^gAAAA[A-Za-z0-9+/=_-]{6,}$/.test(cleaned)) return true;
  return false;
}

/**
 * Detect opaque/encrypted reasoning signatures (such as base64 ciphertext blobs,
 * `rt1.prd1.<base64>` or `...=rt1.1.<sig>` tokens returned by PikRouter /
 * SubQ / OpenAI-compatible reasoning models) so they are never rendered as
 * user-facing reasoning prose.
 */
export function isOpaqueReasoningToken(token: string): boolean {
  const cleaned = stripTokenPunctuation(token);
  if (!cleaned || cleaned.includes('://')) return false;
  if (RT_SIGNATURE_RE.test(cleaned) && cleaned.length >= 8) return true;
  if (cleaned.startsWith('gAAAA') && cleaned.length >= 32) return true;
  if (cleaned.length < 24) return false;
  if (!OPAQUE_CHARS_RE.test(cleaned)) return false;
  if (SOURCE_EXT_RE.test(cleaned) && !/[+=]/.test(cleaned)) return false;
  const hasUpper = /[A-Z]/.test(cleaned);
  const hasLower = /[a-z]/.test(cleaned);
  const hasDigit = /\d/.test(cleaned);
  const hasPlus = cleaned.includes('+');
  const hasSlash = cleaned.includes('/');
  const hasEq = cleaned.includes('=');
  // Base64-padded ciphertext chunk (including wrapped trailing lines like `...BOPOEOw==`).
  if (PURE_BASE64_PADDED_RE.test(cleaned) && ((hasUpper && hasLower) || hasPlus || hasSlash)) {
    return true;
  }
  if (cleaned.length < 28) return false;
  if (NORMAL_UNIX_PATH_RE.test(cleaned) && !hasPlus && !hasEq && !(hasUpper && hasDigit)) {
    return false;
  }
  if (cleaned.length >= 40 && (hasPlus || hasSlash || hasEq) && hasUpper && hasLower && (hasDigit || hasPlus || hasEq)) {
    return true;
  }
  if (!(hasUpper && hasLower && hasDigit)) return false;
  if (cleaned.length >= 64) return true;
  if (cleaned.length >= 32 && (cleaned.endsWith('=') || hasPlus)) return true;
  return false;
}

/**
 * Strip opaque/encrypted reasoning tokens from accumulated reasoning text while
 * preserving human-readable prose, URLs, and source file paths.
 */
export function sanitizeVisibleReasoning(raw?: string | null): string {
  if (!raw) return '';
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';
  const outLines: string[] = [];
  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      outLines.push('');
      continue;
    }
    const kept = trimmed
      .split(/\s+/)
      .filter((token) => !isOpaqueReasoningToken(token))
      .join(' ');
    if (kept) outLines.push(kept);
  }
  const cleaned = outLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return /[A-Za-z]/.test(cleaned) && cleaned.length >= 2 ? cleaned : '';
}

/**
 * True when a streamed delta is clearly an opaque/encrypted blob on its own
 * (leaves short whitespace/word streaming fragments untouched).
 */
export function isOpaqueReasoningChunk(delta: string): boolean {
  const trimmed = delta.trim();
  if (!trimmed) return false;
  if (isOpaqueReasoningPrefix(trimmed)) return true;
  if (trimmed.length < 24) return false;
  return sanitizeVisibleReasoning(trimmed) === '';
}

export interface ReasoningStreamSanitizer {
  push(delta: string): string;
  flush(): string;
  reset(): void;
}

/**
 * Stateful streaming sanitizer that buffers only the current incomplete
 * whitespace-delimited token so chunked encrypted reasoning signatures
 * (`rt1.prd1.<base64>`, wrapped base64 ciphertext, etc.) never leak even when
 * streamed in tiny 4–16 character SSE deltas, while normal prose streams live
 * word by word.
 */
export function createReasoningStreamSanitizer(): ReasoningStreamSanitizer {
  let pending = '';
  let droppingToken = false;
  let emittedAny = false;
  let pendingSpace = '';

  const flushToken = (): string => {
    const tok = pending;
    pending = '';
    const wasDropping = droppingToken;
    droppingToken = false;
    if (wasDropping || !tok || isOpaqueReasoningToken(tok) || isOpaqueReasoningPrefix(tok)) {
      return '';
    }
    const prefix = emittedAny ? pendingSpace : '';
    pendingSpace = '';
    emittedAny = true;
    return prefix + tok;
  };

  return {
    push(delta: string): string {
      if (!delta) return '';
      let out = '';
      for (let i = 0; i < delta.length; i += 1) {
        const ch = delta[i]!;
        if (/\s/.test(ch)) {
          if (pending || droppingToken) {
            out += flushToken();
          }
          if (emittedAny) {
            if (ch === '\n') {
              pendingSpace = pendingSpace.includes('\n\n') ? '\n\n' : pendingSpace.includes('\n') ? '\n\n' : '\n';
            } else if (ch !== '\r' && !pendingSpace) {
              pendingSpace = ' ';
            }
          }
        } else if (droppingToken) {
          // Discard remaining characters of this opaque ciphertext token in O(1) memory.
          continue;
        } else {
          pending += ch;
          if (
            isOpaqueReasoningPrefix(pending) ||
            (pending.length >= 96 && isOpaqueReasoningToken(pending))
          ) {
            pending = '';
            droppingToken = true;
          }
        }
      }
      return out;
    },
    flush(): string {
      const out = flushToken();
      pendingSpace = '';
      return out;
    },
    reset(): void {
      pending = '';
      droppingToken = false;
      emittedAny = false;
      pendingSpace = '';
    },
  };
}

const SOURCE_EXT_RE = /\.(?:kt|kts|java|ts|tsx|js|mjs|cjs|jsx|json|md|css|scss|html|xml|yml|yaml|toml|gradle|py|go|rs|sh|ps1|txt|log)$/i;
const OPAQUE_CHARS_RE = /^[A-Za-z0-9+/=._:-]+$/;
const RT_SIGNATURE_RE = /=rt\d+\.\d+\./;

/**
 * Detect opaque/encrypted reasoning signatures (such as base64 ciphertext blobs
 * or `...=rt1.1.<sig>` tokens returned by certain OpenAI-compatible reasoning
 * models) so they are never rendered as user-facing reasoning prose.
 */
export function isOpaqueReasoningToken(token: string): boolean {
  const cleaned = token.trim().replace(/^["',;()[\]{}]+|["',;()[\]{}]+$/g, '');
  if (cleaned.length < 28 || cleaned.includes('://')) return false;
  if (RT_SIGNATURE_RE.test(cleaned)) return true;
  if (cleaned.startsWith('gAAAA') && cleaned.length >= 32) return true;
  if (!OPAQUE_CHARS_RE.test(cleaned)) return false;
  if (SOURCE_EXT_RE.test(cleaned) && !/[+=]/.test(cleaned)) return false;
  const hasUpper = /[A-Z]/.test(cleaned);
  const hasLower = /[a-z]/.test(cleaned);
  const hasDigit = /\d/.test(cleaned);
  if (!(hasUpper && hasLower && hasDigit)) return false;
  if (cleaned.length >= 40 && /[+/=]/.test(cleaned)) return true;
  if (cleaned.length >= 64) return true;
  if (cleaned.length >= 32 && (cleaned.endsWith('=') || cleaned.includes('+'))) return true;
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
  if (trimmed.length < 28) return false;
  return sanitizeVisibleReasoning(trimmed) === '';
}

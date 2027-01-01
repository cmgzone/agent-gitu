/** Shared live activity animation for the main chat and Cowork. */
export const ACTIVITY_MARK_HTML = '<span class="spinner" aria-hidden="true"></span><span class="thinking-waves" aria-hidden="true"><i></i><i></i><i></i></span>';

export const ACTIVITY_CSS = String.raw`
  .activity-indicator { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .activity-indicator .spinner { width: 12px; height: 12px; border: 2px solid var(--border2); border-top-color: var(--run); border-radius: 50%; animation: spin .8s linear infinite; flex: none; }
  .activity-indicator .thinking-waves { display: inline-flex; gap: 3px; align-items: center; height: 12px; flex: none; }
  .activity-indicator .thinking-waves i { width: 3px; height: 3px; border-radius: 50%; background: var(--run); animation: thinkingWave .9s ease-in-out infinite; }
  .activity-indicator .thinking-waves i:nth-child(2) { animation-delay: .13s; }
  .activity-indicator .thinking-waves i:nth-child(3) { animation-delay: .26s; }
  @keyframes thinkingWave { 0%, 100% { opacity: .25; transform: translateY(1px); } 50% { opacity: 1; transform: translateY(-2px); } }
  .activity-indicator .wtext { color: var(--muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .working.activity-indicator { flex-wrap: wrap; }
  .activity-indicator agent-avatar { flex: none; }
  .reasoning-stream { flex-basis: 100%; min-width: 0; max-width: 100%; max-height: 12em; overflow-y: auto; overflow-wrap: anywhere; white-space: pre-wrap; color: var(--muted); font-family: var(--mono); font-size: 11.5px; line-height: 1.6; margin-top: 6px; padding: 8px 12px; background: var(--card2); border: 1px solid var(--border); border-left: 3px solid var(--run); border-radius: 8px; scrollbar-width: thin; scrollbar-color: var(--border2) transparent; }
  .reasoning-stream::-webkit-scrollbar { width: 5px; }
  .reasoning-stream::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 3px; }
  .reasoning-stream[hidden] { display: none; }
  @media (prefers-reduced-motion: reduce) { .activity-indicator *, .activity-indicator *::after { animation: none !important; } }
`;

/** Both chats follow new deltas unless the user scrolls back to read. */
export const REASONING_STREAM_JS = String.raw`
  function isOpaqueReasoningToken(tok) {
    var t = String(tok || '').trim().replace(/^["',;()[\]{}]+|["',;()[\]{}]+$/g, '');
    if (!t || t.indexOf('://') >= 0) return false;
    if (/(?:^|=)rt\d+\.[a-z0-9]+\./i.test(t) && t.length >= 8) return true;
    if (t.indexOf('gAAAA') === 0 && t.length >= 32) return true;
    if (t.length < 24) return false;
    if (!/^[A-Za-z0-9+/=._:-]+$/.test(t)) return false;
    if (/\.(?:kt|kts|java|ts|tsx|js|mjs|cjs|jsx|json|md|css|scss|html|xml|yml|yaml|toml|gradle|py|go|rs|sh|ps1|txt|log)$/i.test(t) && !/[+=]/.test(t)) return false;
    var hasUpper = /[A-Z]/.test(t), hasLower = /[a-z]/.test(t), hasDigit = /\d/.test(t);
    var hasPlus = t.indexOf('+') >= 0, hasSlash = t.indexOf('/') >= 0, hasEq = t.indexOf('=') >= 0;
    if (/^[A-Za-z0-9+/]+={1,2}$/.test(t) && ((hasUpper && hasLower) || hasPlus || hasSlash)) return true;
    if (t.length < 28) return false;
    if (/^[a-z0-9._-]+(?:\/[a-zA-Z0-9._-]+)+$/.test(t) && !hasPlus && !hasEq && !(hasUpper && hasDigit)) return false;
    if (t.length >= 40 && (hasPlus || hasSlash || hasEq) && hasUpper && hasLower && (hasDigit || hasPlus || hasEq)) return true;
    var mixed = hasUpper && hasLower && hasDigit;
    return (t.length >= 64 && mixed) || (t.length >= 32 && mixed && (t.slice(-1) === '=' || hasPlus));
  }
  function sanitizeReasoningText(raw) {
    var s = String(raw || '').replace(/\r\n/g, '\n');
    if (!s.trim()) return '';
    var lines = s.split('\n'), outLines = [];
    for (var i = 0; i < lines.length; i++) {
      var trimmed = lines[i].trim();
      if (!trimmed) { outLines.push(''); continue; }
      var kept = trimmed.split(/\s+/).filter(function (tok) { return !isOpaqueReasoningToken(tok); }).join(' ');
      if (kept) outLines.push(kept);
    }
    var out = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return /[A-Za-z]/.test(out) && out.length >= 2 ? out : '';
  }
  function renderReasoningStream(el, text) {
    if (!el) return;
    var nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    text = sanitizeReasoningText(String(text || '').slice(-24000));
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text.trim();
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }
`;

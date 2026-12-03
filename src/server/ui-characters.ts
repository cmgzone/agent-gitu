// Shared agent avatar rendering and web activity marks.
/**
 * Render the clay agent character. `name` is a legacy character name
 * ('orb', 'block', …) used across Cowork profiles; it picks the silhouette,
 * and `accent` is the profile color. Everything is whitelisted: unknown names
 * fall back to the blob and non-hex accents are dropped.
 */
export function characterHtml(name: string, accent = '', className = ''): string {
  const silhouettes: Record<string, string> = {
    orb: 'blob', block: 'squircle', tip: 'drop', hexa: 'cloud', nova: 'triangle',
    dia: 'pill', penta: 'blob', luna: 'cloud', plus: 'squircle', pill: 'pill',
  };
  const known = Object.prototype.hasOwnProperty.call(silhouettes, name);
  const silhouette = known ? silhouettes[name]! : 'blob';
  const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : '';
  const extra = /^[a-z0-9 -]*$/i.test(className) ? className : '';
  return '<agent-avatar class="cw-char' + (extra ? ' ' + extra : '') + '" shape="' + silhouette + '" expression="idle"' + (color ? ' accent="' + color + '"' : '') + ' data-character="' + (known ? name : 'orb') + '" aria-hidden="true"></agent-avatar>';
}

export const CHARACTER_CSS = String.raw`
  .cw-char { display:inline-flex; width:100%; height:100%; flex:none; pointer-events:none; transform-origin:50% 85%; animation:cw-char-breathe 6.2s ease-in-out infinite; }
  .cw-ava.working > .cw-char, .cw-avprev.working > .cw-char { animation-name:cw-char-attentive; animation-duration:3.8s; }
  .cw-shape-preview > .cw-char { animation-duration:7s; }
  .subagent-orb > .cw-char { animation:none; transform:none; }
  @keyframes cw-char-breathe { 0%,100% { transform:translateY(0) rotate(-.6deg) scale(1); } 50% { transform:translateY(-1px) rotate(.6deg) scale(1.008); } }
  @keyframes cw-char-attentive { 0%,100% { transform:translateY(0) rotate(-1deg); } 50% { transform:translateY(-1.5px) rotate(1deg); } }
  .cw-modal .cw-shapes { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 6px; }
  .cw-modal .cw-shapes button { display: flex; align-items: center; gap: 6px; padding: 6px 8px; font-size: 11px; text-transform: none; }
  .cw-modal .cw-shapes button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .cw-shape-preview { display: inline-flex; width: 40px; height: 40px; flex: none; }
  .cw-shape-preview .cw-char { width: 100%; height: 100%; }
  .cw-preview-work { border: 1px solid var(--border2); border-radius: 7px; background: var(--card2); color: var(--text); padding: 4px 8px; margin-top: 8px; font-size: 11px; }
  .cw-preview-work[aria-pressed=true] { border-color: var(--accent); }
  .cw-web-activity { display: inline-flex; align-items: center; gap: 7px; min-width: 0; color: var(--run); font-size: 11px; }
  .cw-tools .cw-web-activity, .cw-tools .cw-web-activity span { border: 0; padding: 0; font-family: var(--sans); color: var(--run); }
  .cw-web-icon { position: relative; display: inline-flex; width: 22px; height: 22px; flex: none; align-items: center; justify-content: center; border-radius: 6px; background: var(--card2); }
  .cw-web-icon svg { width: 16px; height: 16px; }
  .cw-web-icon img { position: absolute; width: 16px; height: 16px; background: var(--card2); border-radius: 3px; }
  .cw-web-activity.running .cw-web-icon::after { content: ''; position: absolute; inset: -2px; border: 1px solid transparent; border-top-color: var(--run); border-right-color: var(--run); border-radius: 8px; animation: cw-web-scan 1.5s linear infinite; }
  @keyframes cw-web-scan { to { transform: rotate(360deg); } }
  @media (max-width: 480px) { .cw-avrow { flex-direction: column; align-items: stretch; } .cw-avprev { align-self: center; } }
  @media (prefers-reduced-motion: reduce) { .cw-char, .cw-ava *, .cw-shape-preview *, .cw-avprev *, .cw-web-icon::after { animation: none !important; } }
`;

export const CHARACTER_JS = String.raw`
  ${characterHtml.toString()}
  var CW_CHARACTER_NAMES = {
    'dot-orb': 'Orb', 'dot-block': 'Block', 'dot-tip': 'Tip', 'dot-hexa': 'Hexa', 'dot-nova': 'Nova',
    'dot-dia': 'Dia', 'dot-penta': 'Penta', 'dot-luna': 'Luna', 'dot-plus': 'Plus', 'dot-pill': 'Pill'
  };
  function cwWebActivity(p) {
    if (!p || !/^(browse|web_fetch|web_search|search_web)$/.test(p.tool || '')) return '';
    var site = null;
    try { var url = new URL(p.webUrl); if (/^https?:$/.test(url.protocol) && !url.username && !url.password) site = url; } catch (e) {}
    var running = p.toolOk === undefined;
    var label = (running ? 'Searching the web' : p.toolOk ? 'Web search complete' : 'Web search failed');
    if (p.tool === 'web_fetch') label = running ? 'Reading the web' : p.toolOk ? 'Page read' : 'Page unavailable';
    if (site) label += ' · ' + site.hostname;
    var globe = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12 H21 M5 7 H19 M5 17 H19"/></svg>';
    return '<span class="cw-web-activity' + (running ? ' running' : '') + '"><span class="cw-web-icon">' + globe + (site ? '<img src="' + esc(site.origin + '/favicon.ico') + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') + '</span><span>' + esc(label) + '</span></span>';
  }
`;

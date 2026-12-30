/** Theme tokens are shared by the workspace, Cowork, settings and overlays. */
export const UI_THEME_CSS = String.raw`
  :root {
    color-scheme: dark;
    --cw-chat-surface:var(--bg);
    --chat-cloud-light:transparent; --chat-cloud-shade:transparent;
    --bg: #111113; --workspace: #0C0C0D; --sidebar-faded: #111113; --card: #19191C; --card2: #141416; --sidebar: #111113; --elevated: #242428;
    --border: #27272A; --border2: #3F3F46; --line: #27272A;
    --text: #F4F5F7; --muted: #A1A8B8; --faint: #8E95A5;
    --cw-body-ink: #F0F0F4; --cw-strong-ink: #FFFFFF; --cw-meta-ink: #85858E;
    --accent: #60A5FA; --on-accent: #0C0C0D; --dark: #F4F4F5; --on-dark: #111113;
    --hover: #1F1F24; --selected: #242428; --selection: #162642;
    --ok: #34D399; --err: #F87171; --run: #60A5FA; --evidence: #EAB308; --primary-accent: #FF6B2C; --violet: #C084FC; --amber-avatar: #EAB308;
    --ok-dim: #113227; --err-dim: #311F1E; --run-dim: #162642; --amber-bg: #2B2416;
    --ok-border: #1E5A43; --err-border: #5A3431; --run-border: #25406B; --warn-border: #524322;
    --green: var(--ok); --red: var(--err); --blue: var(--run); --amber: var(--evidence);
    --overlay: rgba(0,0,0,.72); --shadow: 0 4px 14px rgba(0,0,0,.38), 0 1px 2px rgba(0,0,0,.28);
    --shadow-float: 0 12px 32px rgba(0,0,0,.52), 0 2px 8px rgba(0,0,0,.34); --thumb: #3c3c42;
    --radius-inner: 0.375rem; --radius-el: 0.625rem; --radius-card: 0.75rem;
    --radius-bubble: 0.875rem; --radius-chat: 1rem; --radius-page: 1.25rem; --radius-full: 9999px;
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --cw-chat-surface:var(--bg);
    --chat-cloud-light:transparent; --chat-cloud-shade:transparent;
    --bg: #F4F4F6; --workspace: #FFFFFF; --sidebar-faded: #F4F4F6; --card: #F8F8FA; --card2: #EBECF0; --sidebar: #F4F4F6; --elevated: #EBECF0;
    --border: #E4E4E7; --border2: #A1A1AA; --line: #E4E4E7;
    --text: #09090B; --muted: #52525B; --faint: #62626B;
    --cw-body-ink: #09090B; --cw-strong-ink: #09090B; --cw-meta-ink: #52525B;
    --accent: #1D4ED8; --on-accent: #FFFFFF; --dark: #111113; --on-dark: #FFFFFF;
    --hover: #E4E4EA; --selected: #E4E4EA; --selection: #DBEAFE;
    --ok: #146C43; --err: #B42318; --run: #1D4ED8; --evidence: #854D0E; --primary-accent: #EA580C; --violet: #9333EA; --amber-avatar: #CA8A04;
    --ok-dim: #EBF4EE; --err-dim: #FCEEED; --run-dim: #E6F0FF; --amber-bg: #FBF5E6;
    --ok-border: #C2DECB; --err-border: #EFC7C3; --run-border: #C2D6F2; --warn-border: #EAD7A4;
    --overlay: rgba(15,23,42,.36); --shadow: 0 2px 8px rgba(15,23,42,.06), 0 6px 18px rgba(15,23,42,.05);
    --shadow-float: 0 6px 18px rgba(15,23,42,.09), 0 14px 28px rgba(15,23,42,.08); --thumb: #bcc6d1;
  }
  .theme-toggle { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; padding: 6px; color: var(--muted); border: 0; border-radius: var(--radius-inner); background: transparent; cursor: pointer; }
  #view .cw-top-nav button[aria-pressed=true] { background: var(--elevated, var(--selected)) !important; color: var(--text) !important; }
  .theme-toggle:hover { background: var(--hover); color: var(--text); }
  .theme-toggle svg { width: 17px; height: 17px; }
  .theme-toggle .theme-moon, [data-theme="light"] .theme-toggle .theme-sun { display: none; }
  [data-theme="light"] .theme-toggle .theme-moon { display: block; }
  .sb .foot { display: flex; align-items: center; gap: 8px; }
  .sb .foot .project-chip { flex: 1; min-width: 0; }
  .cw-rail-foot .theme-toggle { align-self: center; }
  /* Quiet Pikpam Neutral surfaces, Inter/Geist typography, and crisp Astryx button motion. */
  body { background: var(--bg); font-family: Inter, Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
  code, pre, kbd, .mono { font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, "SF Mono", Monaco, Consolas, monospace; }
  button.btn, .home-sidebar nav button, .home-sidebar-foot button, .cw-top-nav button, .cw-tool-item {
    border-radius: var(--radius-el);
    transition: transform 140ms cubic-bezier(.2,.8,.2,1), background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }
  button.btn:hover:not(:disabled) { transform: translateY(-1px); }
  button.btn:active:not(:disabled) { transform: scale(0.98); }
  input::placeholder, textarea::placeholder { color: var(--faint); opacity: 1; }
  #mascotWrap { display: none !important; }
  .home::before { display: none; }
  .home-eyebrow { color: var(--muted); font-weight: 500; letter-spacing: .08em; }
  .home h1 { font-weight: 600; letter-spacing: -.035em; }
  .home-eyebrow::before { display: none; }
  .sb .head .name { font-weight: 600; font-size: 12px; letter-spacing: .05em; }
  .sb .newbtn, .sb .newbtn:hover { border-color: var(--border); box-shadow: none; transform: none; }
  .sug { box-shadow: none; }
  .sug:hover { background: var(--card2); box-shadow: none; border-color: var(--border2); transform: none; }
  .sug .ico { color: var(--muted) !important; }
  .setup-card { background: var(--card); border-color: var(--border); }
  .setup-card:hover { background: var(--card2); border-color: var(--border2); }
  .composer, .cw-composer { background: transparent; border: 1px solid var(--border); border-radius: 16px; box-shadow: none; }
  .composer:focus-within, .cw-composer:focus-within { background: transparent; border-color: var(--border2); box-shadow: none; }
  .cw-composer .cw-send:not(.stop):not(:disabled), .composer .send:not(.stop):not(:disabled) { background: var(--dark) !important; color: var(--on-dark, var(--bg)) !important; }
  .cw-composer .cw-send:not(.stop):not(:disabled):hover, .composer .send:not(.stop):not(:disabled):hover { filter: brightness(0.92); }
  .cw-item.cur { background: var(--selected); }
  .cw-item.cur { border-color: transparent; }
  .cw-bubble .cw-meta .nm, .usermsg .umeta .nm { font-weight: 500; }
  .cw-chat-head .cw-tt .t1 { font-weight: 600; }
  .cw-item:hover .cw-ava { transform: none; }
  .cw-flag.gold, .cw-chat-head .cw-tt .t1 svg { color: var(--muted); }
  .cw-request { border: 0; background: transparent; box-shadow: none; border-radius: 0; padding: 0; }
  .cw-request .k { color: var(--muted); letter-spacing: .04em; }
  .cw-request .t { font-size: 13.5px; font-weight: 600; margin-top: 6px; }
  .cw-request .d { font-size: 13px; line-height: 1.65; margin-top: 4px; }
  .cw-request .cw-actions { margin-top: 12px; }
  .cw-request-result { font-size: 12px; color: var(--muted); white-space: pre-wrap; }
  .cw-avopts .cw-colors button { border-color: var(--border); }
  .cw-avopts .cw-colors button.cur { border-color: var(--card); }
  .cw-rail-foot #cwGear { flex: none; width: 32px; padding: 6px; }
  .modal .box, .model-menu, .cw-message-menu, .jump-latest, .toast { box-shadow: var(--shadow-float); }
  .toast.err { background: var(--card); color: var(--err); }
  .bdrive, .side-fab { color: var(--on-accent); box-shadow: var(--shadow); animation: none; }
  .send.stop, .cw-composer .cw-send.stop { background: var(--err-dim); color: var(--err); border: 1px solid var(--err-border); animation: none; }
  .toggle.on { background: var(--accent); }
  .toggle.on::after { background: var(--on-accent); }
  .appearance-description { color: var(--muted); font-size: 13px; margin: 0 0 16px; }
  .appearance-options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; max-width: 620px; margin: 0 0 32px; }
  .appearance-option { position: relative; cursor: pointer; min-width: 0; }
  .appearance-option input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .appearance-option > span { display: block; padding: 10px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); }
  .appearance-option input:checked + span { border-color: var(--text); box-shadow: 0 0 0 1px var(--text); }
  .appearance-option input:focus-visible + span { outline: 2px solid var(--text); outline-offset: 4px; }
  .appearance-label { display: flex; justify-content: space-between; align-items: center; padding-top: 9px; font-size: 12px; font-weight: 500; color: var(--text); }
  .appearance-label::after { content: ''; width: 6px; height: 6px; border-radius: 50%; background: transparent; }
  .appearance-option input:checked + span .appearance-label::after { background: var(--text); }
  .appearance-preview { display: grid; grid-template-columns: 26% 1fr; gap: 10px; height: 64px; padding: 8px; border: 1px solid #e1e6ec; border-radius: 10px; background: #f1f4f7; }
  .appearance-preview > i { border-radius: 4px; background: #ffffff; border: 1px solid #e1e6ec; }
  .appearance-preview > b { align-self: center; height: 22px; border-top: 4px solid #1b1b1b; border-bottom: 4px solid #cbd3dc; margin-right: 12px; }
  .appearance-preview.dark { background: #111112; border-color: #2a2a2e; }
  .appearance-preview.dark > i { background: #1f1f22; border-color: #2a2a2e; }
  .appearance-preview.dark > b { border-top-color: #f1f1f1; border-bottom-color: #3c3c42; }
  .appearance-preview.system { background: linear-gradient(90deg, #f1f4f7 50%, #111112 50%); border-color: #7b848f; }
  .appearance-preview.system > i { border-color: transparent; }
  .appearance-preview.system > b { border-color: #8c96a2; }
  @media (max-width: 480px) { .appearance-options { gap: 8px; } .appearance-option > span { padding: 8px; } .appearance-preview { height: 52px; gap: 6px; } }
`;

/** Runs before the first paint so a saved light theme never flashes dark. */
export const UI_THEME_BOOTSTRAP = String.raw`
  (function () {
    var choice = 'system';
    try { var saved = JSON.parse(localStorage.getItem('hermes.settings') || 'null'); choice = saved && saved.settings && saved.settings.theme || choice; } catch (e) {}
    if (['light', 'dark', 'system'].indexOf(choice) < 0) choice = 'system';
    var dark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', choice === 'system' ? (dark ? 'dark' : 'light') : choice);
    // Mobile browser/PWA chrome must match the first painted theme; otherwise a
    // dark page sits under a white address bar until the next navigation.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', document.documentElement.getAttribute('data-theme') === 'light' ? '#F7F8FA' : '#000000');
  })();
`;

export const UI_THEME_JS = String.raw`
  var themeMedia = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function themeChoice(value) { return ['light', 'dark', 'system'].indexOf(value) < 0 ? 'system' : value; }
  function themeToggleLabel() { return 'Switch to ' + (document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark') + ' mode'; }
  function syncThemeColor() {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'theme-color'); document.head.appendChild(meta); }
    meta.setAttribute('content', document.documentElement.getAttribute('data-theme') === 'light' ? '#F7F8FA' : '#000000');
  }
  function applyTheme() {
    var choice = themeChoice(S.settings.theme);
    S.settings.theme = choice;
    document.documentElement.setAttribute('data-theme', choice === 'system' ? (themeMedia && themeMedia.matches ? 'dark' : 'light') : choice);
    syncThemeColor();
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) { button.title = themeToggleLabel(); button.setAttribute('aria-label', themeToggleLabel()); });
    document.querySelectorAll('[data-appearance-choice]').forEach(function (input) { input.checked = input.value === choice; });
    if(typeof cwApplyCharacterTheme==='function')cwApplyCharacterTheme();
  }
  function setTheme(choice) {
    S.settings.theme = themeChoice(choice); applyTheme(); persist();
    // Keep the completed server preference in sync so a new origin or a fresh
    // profile does not reopen with a stale theme.
    if (typeof api === 'function') {
      try { api('/api/onboarding', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: S.settings.theme }) }).catch(function () {}); } catch (e) {}
    }
  }
  function themeToggleHtml() {
    return '<button type="button" class="theme-toggle" data-theme-toggle title="' + themeToggleLabel() + '" aria-label="' + themeToggleLabel() + '"><svg class="theme-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg><svg class="theme-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z"/></svg></button>';
  }
  function themeOptionsHtml() {
    return '<h2>Appearance</h2><p class="appearance-description">Choose a theme, or match your device.</p><div class="appearance-options" role="radiogroup" aria-label="Appearance">' + ['light', 'dark', 'system'].map(function (choice) {
      return '<label class="appearance-option"><input type="radio" name="appearance" data-appearance-choice value="' + choice + '"' + (themeChoice(S.settings.theme) === choice ? ' checked' : '') + '><span><span class="appearance-preview ' + choice + '" aria-hidden="true"><i></i><b></b></span><span class="appearance-label">' + choice[0].toUpperCase() + choice.slice(1) + '</span></span></label>';
    }).join('') + '</div>';
  }
  applyTheme();
  if (themeMedia) {
    var onSystemTheme = function () { if (S.settings.theme === 'system') applyTheme(); };
    if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemTheme);
    else if (themeMedia.addListener) themeMedia.addListener(onSystemTheme);
  }
  document.addEventListener('click', function (event) {
    if (event.target && event.target.closest && event.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  document.addEventListener('change', function (event) {
    if (event.target && event.target.matches && event.target.matches('[data-appearance-choice]')) setTheme(event.target.value);
  });
`;

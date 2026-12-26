// One action treatment across chat, settings, onboarding and authentication.
// Selection surfaces retain their state; controls have no resting card chrome.
export const UI_BUTTON_CSS = String.raw`
  :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):not(.cw-colors button):not(.cw-profile-tool):not(.ws-kpi-card):not(.cw-kpi-card):not(.cw-sw-card):not(.cw-sw-btn):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.home-sample):not(.composer-workspace):not(.home-action-btn):not(.home-filter-tab):not(.home-sidebar-new):not(.cw-rail-new-btn):not(.cw-head-computer):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):not(.cw-gallery-back):not(.cw-slim-credits):not(.cw-fd-btn):not(#homeRailAvatar):not(#cwSlimProfile):not(#cwSidebarProfile):not(.home-project-latest):not(.home-project-thumb):not(.home-project-card-hit):where(:not(#gituAstryxRoot *, dialog *, .cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)),
  .gitu-astryx-legacy-host :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):not(.cw-colors button):not(.cw-profile-tool):not(.ws-kpi-card):not(.cw-kpi-card):not(.cw-sw-card):not(.cw-sw-btn):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.home-sample):not(.composer-workspace):not(.home-action-btn):not(.home-filter-tab):not(.home-sidebar-new):not(.cw-rail-new-btn):not(.cw-head-computer):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):not(.cw-gallery-back):not(.cw-slim-credits):not(.cw-fd-btn):not(#homeRailAvatar):not(#cwSlimProfile):not(#cwSidebarProfile):not(.home-project-latest):not(.home-project-thumb):not(.home-project-card-hit):where(:not(.cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)) {
    border: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    transition: color .16s ease, background-color .16s ease, transform .12s ease, opacity .16s ease;
    -webkit-tap-highlight-color: transparent;
  }
  :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):not(.cw-colors button):not(.ws-kpi-card):not(.cw-kpi-card):not(.cw-sw-card):not(.cw-sw-btn):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.stage-rail-dot):not(.home-sample):not(.composer-workspace):not(.home-action-btn):not(.home-filter-tab):not(.home-sidebar-new):not(.cw-rail-new-btn):not(.cw-head-computer):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):not(.cw-gallery-back):not(.cw-slim-credits):not(.cw-fd-btn):not(#homeRailAvatar):not(#cwSlimProfile):not(#cwSidebarProfile):not(.home-project-latest):not(.home-project-card-open):not(.home-project-thumb):not(.home-project-card-hit):where(:not(#gituAstryxRoot *, dialog *, .cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)):not(:disabled):hover,
  .gitu-astryx-legacy-host :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):not(.cw-colors button):not(.ws-kpi-card):not(.cw-kpi-card):not(.cw-sw-card):not(.cw-sw-btn):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.stage-rail-dot):not(.home-sample):not(.composer-workspace):not(.home-action-btn):not(.home-filter-tab):not(.home-sidebar-new):not(.cw-rail-new-btn):not(.cw-head-computer):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):not(.cw-gallery-back):not(.cw-slim-credits):not(.cw-fd-btn):not(#homeRailAvatar):not(#cwSlimProfile):not(#cwSidebarProfile):not(.home-project-latest):not(.home-project-card-open):not(.home-project-thumb):not(.home-project-card-hit):where(:not(.cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)):not(:disabled):hover {
    background: color-mix(in srgb, var(--accent) 9%, transparent) !important;
  }
  :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):where(:not(#gituAstryxRoot *, dialog *, .cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)):not(:disabled):active,
  .gitu-astryx-legacy-host :is(button, a.btn):not(.mobile-backdrop):not(.cw-panel-backdrop):not(.toggle):not([role="switch"]):where(:not(.cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)):not(:disabled):active { transform: translateY(1px) scale(.97); }
  :is(button, a.btn):where(:not(#gituAstryxRoot *, dialog *)):focus-visible,
  .gitu-astryx-legacy-host :is(button, a.btn):focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  :is(button, a.btn):disabled { opacity: .4; cursor: default; }
  .btn, a.btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; border-radius: 999px; min-height: 32px; text-decoration: none; }
  .btn.dark, a.btn.dark, .cw-composer .cw-send, button.send, button.side-fab { color: var(--accent); }
  .btn.red, .cw-composer .cw-send.stop, .cw-stop-secondary, button.stop { color: var(--err); }
  .cw-composer .cw-send.queue { color: var(--run); }
  .sb .chat .rowdel.armed { color: var(--err); }
  .action-glyph { display: inline-flex; vertical-align: middle; flex: none; pointer-events: none; }
  .action-glyph svg { width: 17px; height: 17px; }
  button:not(.btn) > .action-glyph:not(:only-child) { margin-inline-end: 7px; }
  :is(.iconbtn, .ubtn, .cw-attach, .cw-send, .cw-info-toggle, .cw-panel-toggle, .cw-profile-close, .close, .send) { border-radius: 50%; }
  :is(button.on, button.cur, button.active, button.sel, button[aria-selected="true"], button[aria-pressed="true"]):not(.cw-colors button):not(.toggle):not([role="switch"]):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.home-filter-tab):not(.home-action-btn):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):where(:not(#gituAstryxRoot *, dialog *, .cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)),
  .gitu-astryx-legacy-host :is(button.on, button.cur, button.active, button.sel, button[aria-selected="true"], button[aria-pressed="true"]):not(.cw-colors button):not(.toggle):not([role="switch"]):not(.chat-question-choice):not(.out-suggestion-chip):not(.qcard .opt):not(.setup-agent-mode):not(.setup-agent-card):not(.setup-char-pick):not(.home-filter-tab):not(.home-action-btn):not(.cw-gallery-agent-pill):not(.cw-gallery-filter-btn):where(:not(.cw-desktop-dialog *, .cw-computer-dock *, #toolPanel .tool-panel-expand)) { background: var(--selected) !important; }
  .cw-rail-head .iconbtn { width: 30px; height: 30px; }
  .cw-chat-head #cwBack { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; }
  .cw-chat-head #cwBack svg, .cw-attach svg, .cw-send svg, .cw-panel-toggle svg { width: 19px; height: 19px; }
  .auth button { color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 9px; }
  .auth button svg { width: 19px; height: 19px; }
  @media (pointer: coarse) { :is(.btn, .iconbtn, .ubtn, .cw-attach, .cw-send, .cw-info-toggle, .cw-panel-toggle, .cw-profile-close, .close, .send) { min-width: 44px; min-height: 44px; } }
  @media (prefers-reduced-motion: reduce) { :is(button, a.btn) { transition: none !important; } :is(button, a.btn):active { transform: none !important; } }
`;

// Rendered controls arrive through several independent views. Decorate only
// new/changed controls, never streamed prose, and preserve their names/handlers.
export const UI_BUTTON_JS = String.raw`
  function actionIconName(label) {
    var text = String(label || '').trim().toLowerCase();
    if (/^(report|message) actions$/.test(text)) return 'more';
    if (/delete|remove|revoke/.test(text)) return 'trash';
    if (/close|cancel|dismiss|skip/.test(text)) return 'x';
    if (/always allow/.test(text)) return 'shield';
    if (/accept|approve|save|done|apply|confirm|copied/.test(text)) return 'check';
    if (/(?:^|\b)(?:re)?connect\b|account|sign in|register/.test(text)) return 'plug';
    if (/refresh|retry|restart|reload/.test(text)) return 'retry';
    if (/download|export/.test(text)) return 'download';
    if (/upload|attach/.test(text)) return 'upload';
    if (/lock|password/.test(text)) return 'lock';
    if (/back|return|collapse/.test(text)) return 'back';
    if (/\b(edit|rename)\b/.test(text)) return 'pencil';
    if (/search|find/.test(text)) return 'search';
    if (/folder|project|files/.test(text)) return 'folder';
    if (/browser|website|web/.test(text)) return 'globe';
    if (/terminal|shell/.test(text)) return 'terminal';
    if (/stop|pause/.test(text)) return 'stop';
    if (/send/.test(text)) return 'send';
    if (/team|agent|profile|cowork/.test(text)) return 'users';
    if (/schedule|history/.test(text)) return 'clock';
    if (/settings|setup|configure/.test(text)) return 'gear';
    if (/copy/.test(text)) return 'copy';
    if (/new|add|create|install/.test(text)) return 'plus';
    if (/start|continue|open|launch|run/.test(text)) return 'play';
    return null;
  }
  function actionSvg(name) {
    var paths = {
      more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
      trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
      lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>',
      download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
      upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
      play: '<path d="m8 4 12 8-12 8z"/>',
      stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none"/>',
      send: '<path d="M12 19V5m-6 6 6-6 6 6"/>'
    };
    return paths[name] ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths[name] + '</svg>' : icon(name);
  }
  function decorateActionButton(button) {
    if ((typeof button.closest === 'function' && button.closest('#gituAstryxRoot,dialog,.cw-desktop-dialog,.cw-computer-dock') && !button.closest('.gitu-astryx-legacy-host')) || button.matches('.mobile-backdrop,.cw-panel-backdrop,.cw-widget-backdrop,.toggle,[role="switch"],.cw-colors button,.cw-learn,.ws-kpi-card,.cw-kpi-card,.cw-sw-card,.cw-sw-btn,.chat-question-choice,.out-suggestion-chip,.qcard .opt,.home-project-open,.home-project-card-open,.home-project-latest,.home-project-chat,.home-sample,.home-filter-tab,.home-action-btn,.home-sidebar-new,.cw-rail-new-btn,.cw-head-computer,.cw-gallery-agent-pill,.cw-gallery-filter-btn,.cw-gallery-back,.cw-slim-credits,.cw-fd-btn,.code-refine-btn,.cw-refine,#cwCurrentChat,#cwHomeBtn,#homeRailAvatar,#cwSlimProfile,#cwSidebarProfile,.home-projects-title-btn,[data-ws-filter],.ws-sc-title-btn,.ws-sc-toggle,.setup-agent-mode,.setup-agent-card,.setup-char-pick,.stage-rail-dot,.tool-panel-expand,.cw-rail-add')) return;
    var existing = button.querySelector('svg,img,input');
    if (existing) {
      if (existing.tagName.toLowerCase() === 'svg') { existing.setAttribute('aria-hidden', 'true'); existing.setAttribute('focusable', 'false'); }
      return;
    }
    var label = button.getAttribute('aria-label') || button.getAttribute('title') || button.textContent.trim();
    if (!label) return;
    // A loading placeholder is not an accessible name for an icon control.
    if (/^[×«»↑↓+−⚙⋯…]$/.test(label)) return;
    var name = actionIconName(label);
    if (!name) return;
    var glyph = actionSvg(name);
    if (!glyph) return;
    var iconOnly = button.matches('.iconbtn,.ubtn,.close,.send,.cw-stop-secondary') || /^[×«»↑↓+−⚙⋯…]$/.test(button.textContent.trim());
    if (iconOnly) {
      button.setAttribute('aria-label', label);
      if (!button.getAttribute('title')) button.setAttribute('title', label);
      button.textContent = '';
    }
    button.insertAdjacentHTML('afterbegin', '<span class="action-glyph" aria-hidden="true">' + glyph + '</span>');
  }
  function decorateActionControls(root) {
    if (root.nodeType !== 1) return;
    if (root.matches('button,a.btn')) decorateActionButton(root);
    root.querySelectorAll('button,a.btn').forEach(decorateActionButton);
  }
  decorateActionControls(document.body);
  new MutationObserver(function (records) {
    var controls = new Set();
    records.forEach(function (record) {
      record.addedNodes.forEach(function (node) { if (node.nodeType === 1) decorateActionControls(node); });
      var parent = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      var button = parent && parent.closest('button,a.btn');
      if (button) controls.add(button);
    });
    controls.forEach(decorateActionButton);
  }).observe(document.body, { childList: true, subtree: true });
`;

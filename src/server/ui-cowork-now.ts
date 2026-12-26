/** Cowork's conversational shell and current-conversation action overview. */
export const COWORK_NOW_CSS = String.raw`
  .cw-shell-nav { display:flex; gap:4px; padding:10px 12px; }
  .cw-shell-nav button { flex:1; display:flex; align-items:center; justify-content:center; gap:6px; min-height:38px; border:0; border-radius:12px; background:transparent; color:var(--muted); font:inherit; font-size:12px; cursor:pointer; }
  .cw-shell-nav svg { width:16px; height:16px; }
  .cw-shell-nav button:hover { background:var(--hover); color:var(--text); }
  .cw-shell-nav button[aria-pressed=true] { background:var(--selected); color:var(--text); }
  .cw-now { flex:1; min-height:0; overflow:auto; padding:12px 16px 24px; }
  .cw-now[hidden], .cw-rail-scroll[hidden] { display:none; }
  .cw-now-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; }
  .cw-now-heading h2 { margin:0; font-size:22px; letter-spacing:-.04em; font-weight:550; }
  .cw-now-context { color:var(--muted); font-size:11px; line-height:1.6; margin:0 0 24px; overflow-wrap:anywhere; }
  .cw-now-section { margin:22px 0 9px; color:var(--muted); font-size:11px; font-weight:500; }
  .cw-now-card { display:flex; flex-direction:column; gap:7px; width:100%; margin:0 0 10px; padding:15px; text-align:left; border:1px solid var(--border); border-radius:16px; background:var(--card); color:var(--text); font:inherit; cursor:pointer; transition:border-color .16s ease,background .16s ease; }
  .cw-now-card:hover { background:var(--hover); border-color:var(--border2); }
  .cw-now-card strong { font-size:13px; line-height:1.55; font-weight:500; overflow-wrap:anywhere; }
  .cw-now-card span { font-size:11px; color:var(--muted); line-height:1.5; }
  .cw-now-empty { padding:24px 4px; font-size:13px; line-height:1.7; color:var(--muted); }
  .cw-now-add { display:flex; align-items:center; gap:7px; width:100%; padding:12px; margin-top:20px; border:1px dashed var(--border2); border-radius:12px; background:transparent; color:var(--muted); font:inherit; font-size:12px; cursor:pointer; }
  .cw-now-add svg { width:16px; height:16px; }
  .cw-now-add:disabled { opacity:.5; cursor:default; }
  .cw { --cw-sidebar-tint:var(--sidebar); }
  :root[data-theme=light] body.cowork .cw { --cw-sidebar-tint:var(--sidebar); background:var(--cw-chat-surface); }
  .cw .cw-rail { background:var(--sidebar); border-right-color:var(--border); }
  .cw .cw-rail-scroll { scrollbar-width:thin; scrollbar-color:var(--thumb) transparent; }
  .cw .cw-rail-scroll::-webkit-scrollbar { width:6px; }
  .cw .cw-rail-scroll::-webkit-scrollbar-thumb { background:var(--thumb); border-radius:999px; border:0; }
  .cw .cw-panel-backdrop { background:var(--overlay); }
  .cw .cw-now-card { background:var(--card); }
  body.cowork .cw .cw-chat[data-character-color] { background:transparent; }
  #cwNow .cw-now-card { background:var(--card) !important; border:1px solid var(--border) !important; box-shadow:var(--shadow); }
  #cwNow .cw-now-card:hover { background:var(--hover) !important; }
  .cw-shell-nav :is(#cwNavChat,#cwNavNow)[aria-pressed=true] { background:var(--dark) !important; color:var(--bg); }
  .cw .cw-rail-head { padding:12px 10px 10px; gap:6px; letter-spacing:0; }
  .cw .cw-rail-brand { display:inline-flex; align-items:center; gap:10px; min-width:0; flex:1; }
  .cw .cw-rail-brand-mark { width:26px; height:26px; padding:3px; border-radius:8px; background:var(--card2); border:1px solid var(--border); object-fit:contain; flex:none; }
  .cw .cw-rail-brand-copy { display:grid; gap:1px; min-width:0; }
  .cw .cw-rail-brand-title { font-size:13.5px; font-weight:600; letter-spacing:-.015em; color:var(--text); line-height:1.2; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw .cw-rail-brand-sub { font-size:11px; font-weight:450; color:var(--muted); line-height:1.2; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #view #cw .cw-rail-head .iconbtn { width:30px; height:30px; border-radius:8px !important; color:var(--muted) !important; background:transparent !important; border:0 !important; transition:background-color .14s ease,color .14s ease; }
  #view #cw .cw-rail-head .iconbtn:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-rail-head .cw-panel-close { display:none !important; }
  .cw .cw-rail-search { padding:0 8px 10px; }
  .cw .cw-rail-search-field { display:flex; align-items:center; gap:8px; background:var(--card); border:1px solid var(--border); border-radius:10px; color:var(--muted); min-height:34px; padding:0 10px; transition:border-color .15s ease,box-shadow .15s ease,color .15s ease; }
  .cw .cw-rail-search-field:focus-within { border-color:var(--accent); box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 16%,transparent); color:var(--text); }
  .cw .cw-rail-search-field svg { width:14px; height:14px; flex:none; color:var(--faint); }
  .cw .cw-rail-search-field input { flex:1; min-width:0; border:0 !important; background:transparent !important; color:var(--text); font:inherit; font-size:12.5px; padding:5px 0 !important; min-height:26px !important; outline:none; box-shadow:none !important; }
  .cw .cw-sec { letter-spacing:.06em; font-weight:600; font-size:10.5px; text-transform:uppercase; color:var(--faint); margin:14px 8px 4px; }
  .cw .cw-sec:first-child { margin-top:4px; }
  .cw .cw-rail-sec-row { padding:12px 8px 4px; }
  .cw .cw-rail-sec-row .cw-sec { margin:0; }
  #view #cw .cw-rail-add { width:24px; height:24px; border:0 !important; background:transparent !important; color:var(--muted) !important; border-radius:7px !important; }
  #view #cw .cw-rail-add:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-rail-add svg { width:14px; height:14px; }
  #view #cw .cw-rail-project-btn, #view #cw .cw-rail-coding-btn { justify-content:flex-start; gap:9px; border-radius:10px !important; padding:7px 10px !important; min-height:34px; border:0 !important; color:var(--muted) !important; background:transparent !important; transition:background-color .14s ease,color .14s ease; }
  #view #cw .cw-rail-project-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; font-weight:500; text-align:left; }
  #view #cw .cw-rail-project-btn:hover, #view #cw .cw-rail-coding-btn:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-rail-project-btn.active, #view #cw .cw-rail-coding-btn.active { background:var(--elevated, var(--selected)) !important; color:var(--text) !important; font-weight:600; box-shadow:none !important; }
  #view #cw .cw-rail-project-btn.active .cw-chat-glyph, #view #cw .cw-item.cur .cw-chat-glyph { color:var(--dark, var(--text)); }
  #view #cw .cw-agent-row { position:relative; }
  #view #cw .cw-agent-row .cw-agent-del { position:absolute; right:6px; top:50%; transform:translateY(-50%); background:var(--sidebar-faded, var(--bg)); }
  #view #cw .cw-agent-row:hover .cw-flag, #view #cw .cw-agent-row:focus-within .cw-flag { opacity:0; }
  .cw .cw-msgs .cw-row > .cw-ava { background:transparent !important; border:0 !important; box-shadow:none !important; padding:0 !important; border-radius:0 !important; overflow:visible !important; width:40px; height:40px; }
  .cw .cw-msgs .cw-row > .cw-ava:has(img.cw-custom-avatar) { border-radius:12px !important; overflow:hidden !important; }
  #view #cw .cw-item { border-radius:10px !important; padding:7px 10px !important; min-height:34px; border:0 !important; color:var(--muted); transition:background-color .14s ease,color .14s ease; }
  #view #cw .cw-item:hover { background:var(--card) !important; color:var(--text); }
  #view #cw .cw-item.cur { border-radius:10px !important; background:var(--elevated, var(--selected)) !important; color:var(--text); font-weight:600; box-shadow:none !important; }
  #view #cw .cw-rail-new-btn { display:flex; align-items:center; gap:8px; width:calc(100% - 16px); margin:0 8px 10px; min-height:36px; padding:8px 12px; border:1px solid var(--border); border-radius:12px; background:var(--card); color:var(--text); font:inherit; font-size:13px; font-weight:600; cursor:pointer; text-align:left; transition:background-color .14s ease,border-color .14s ease; }
  #view #cw .cw-rail-new-btn:hover { background:var(--elevated, var(--hover)); border-color:var(--border2); }
  #view #cw .cw-rail-new-btn svg { width:16px; height:16px; color:var(--muted); flex:none; }
  .cw .cw-teammate { min-height:46px !important; padding:6px 10px !important; gap:9px; color:var(--text) !important; }
  .cw .cw-teammate .cw-ava { width:32px !important; height:32px !important; border-radius:10px !important; }
  .cw .cw-teammate .cw-item-name { margin-bottom:1px; font-weight:500; font-size:13px; }
  .cw .cw-item-name { font-weight:500; font-size:13px; }
  .cw .cw-chat-glyph { display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; color:var(--muted); flex:none; transition:color .14s ease; }
  .cw .cw-chat-glyph svg { width:15px; height:15px; }
  .cw .cw-rail-foot { padding:8px 6px 6px; border-top:1px solid var(--border); display:flex; align-items:center; gap:4px; flex:none; }
  #view #cw .cw-rail-foot button { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:32px; padding:0 9px; border-radius:8px !important; font-size:12px; font-weight:500; color:var(--muted) !important; background:transparent !important; border:0 !important; cursor:pointer; }
  #view #cw .cw-rail-foot button:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-rail-foot button svg { width:15px; height:15px; flex:none; }
  #view #cw .cw-rail-foot .cw-rail-foot-icon { width:32px; padding:0; flex:none; }
  #view #cw .cw-rail-foot #cwSidebarProfile { margin-left:auto; width:28px; height:28px; padding:0; border-radius:999px !important; background:var(--card2) !important; border:1px solid var(--border) !important; color:var(--text) !important; font-size:11px; font-weight:600; flex:none; }
  .cw-slim-rail { display:none; }
  .cw-slim-rail[hidden] { display:none !important; }
  .cw-slim-logo { width:34px; height:34px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; background:transparent; cursor:pointer; margin-bottom:4px; transition:transform .14s ease; }
  .cw-slim-logo:hover { transform:scale(1.05); }
  .cw-slim-logo img { width:28px; height:28px; border-radius:8px; object-fit:cover; display:block; }
  #view #cw .cw-slim-rail button:not(.cw-slim-logo):not(.cw-slim-credits) { position:relative; width:36px; height:36px; flex:none; padding:0; border-radius:10px !important; display:inline-flex; align-items:center; justify-content:center; color:var(--muted) !important; background:transparent !important; border:1px solid transparent !important; cursor:pointer; transition:background-color .14s ease,color .14s ease,border-color .14s ease,transform .12s ease; }
  #view #cw .cw-slim-rail button:not(.cw-slim-logo):not(.cw-slim-credits) svg { width:18px; height:18px; }
  #view #cw .cw-slim-rail #cwSlimToggle svg, #view #cw #cwCollapseRail svg { transform:rotate(180deg); }
  #view #cw .cw-slim-rail button:not(.cw-slim-logo):not(.cw-slim-credits):hover { background:var(--card) !important; color:var(--text) !important; }
  #view #cw .cw-slim-rail button:active { transform:scale(.95); }
  #view #cw .cw-slim-rail button[aria-current="page"], #view #cw .cw-slim-rail button[aria-pressed=true] { background:var(--elevated, var(--selected)) !important; border-color:var(--border) !important; color:var(--dark, var(--text)) !important; }
  #view #cw .cw-slim-rail #cwSlimNew { background:var(--card) !important; border-color:var(--border) !important; color:var(--text) !important; border-radius:10px !important; margin-bottom:2px; }
  #view #cw .cw-slim-rail #cwSlimNew:hover { background:var(--elevated, var(--hover)) !important; border-color:var(--border2) !important; }
  .cw-slim-credits { display:inline-flex; flex-direction:column; align-items:center; gap:3px; padding:4px 2px; border:0; border-radius:10px; background:transparent; color:var(--muted); cursor:pointer; flex:none; }
  .cw-slim-credits:hover { background:var(--card); color:var(--text); }
  .cw-slim-credits-ring { width:22px; height:22px; border-radius:50%; border:2px solid var(--amber-avatar, #EAB308); display:inline-flex; align-items:center; justify-content:center; box-sizing:border-box; }
  .cw-slim-credits-dot { width:6px; height:6px; border-radius:50%; background:var(--run, #60A5FA); }
  .cw-slim-credits-val { font:500 10.5px/1.2 var(--mono); font-variant-numeric:tabular-nums; color:var(--muted); }
  .cw-slim-gap { flex:1; min-height:8px; }
  #view #cw .cw-slim-rail #cwSlimProfile, #view #cw .cw-rail-foot #cwSidebarProfile { width:28px !important; height:28px !important; border-radius:999px !important; background:var(--amber-avatar, #EAB308) !important; border:0 !important; color:#111113 !important; font-size:12px; font-weight:700; letter-spacing:0; overflow:hidden; }
  #view #cw .cw-slim-rail #cwSlimProfile:hover, #view #cw .cw-rail-foot #cwSidebarProfile:hover { filter:brightness(1.08); }
  .cw.page-open > .cw-slim-rail, .cw.page-open > .cw-rail, .cw.cw-empty > .cw-slim-rail, .cw.cw-empty > .cw-rail { display:none !important; }
  .cw .cw-chat-head { position:relative; z-index:4; flex:none; height:46px; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:0 16px; border-bottom:1px solid var(--border); background:var(--workspace, var(--bg)); box-shadow:none; backdrop-filter:none; pointer-events:auto; }
  .cw-head-left { display:flex; align-items:center; gap:8px; min-width:0; flex:1 1 0; }
  .cw-head-crumb { display:inline-flex; align-items:center; gap:6px; min-width:0; font-size:13px; }
  .cw-head-agent { color:var(--muted); white-space:nowrap; }
  .cw-head-sep { color:var(--faint); flex:none; }
  .cw-head-title { color:var(--text); font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw-status-pill { display:inline-flex; align-items:center; gap:5px; padding:2px 9px; border-radius:999px; background:var(--ok-dim); color:var(--ok); font-size:11.5px; font-weight:600; flex:none; }
  .cw-status-pill[hidden] { display:none !important; }
  .cw-status-pill::before { content:''; width:6px; height:6px; border-radius:50%; background:var(--ok); }
  .cw-head-right { display:flex; align-items:center; gap:6px; flex:none; }
  .cw-head-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:28px; min-width:28px; padding:0 8px; border:1px solid transparent; border-radius:8px; background:transparent; color:var(--muted); font:inherit; font-size:12px; font-weight:500; cursor:pointer; transition:background .14s ease,color .14s ease,border-color .14s ease; }
  .cw-head-btn:hover { background:var(--card); color:var(--text); }
  .cw-head-btn svg { width:15px; height:15px; flex:none; }
  .cw-head-computer { border-color:var(--border); background:var(--card); color:var(--text); padding:0 10px; }
  .cw-head-computer:hover { background:var(--elevated, var(--hover)); border-color:var(--border2); }
  .cw-head-computer .cw-comp-dot { width:6px; height:6px; border-radius:50%; background:var(--ok); display:none; }
  .cw-head-computer[data-live=true] .cw-comp-dot { display:inline-block; }
  .cw-head-computer[data-handoff=true] .cw-comp-dot { display:inline-block; background:var(--evidence); }
  .cw .cw-chat-head .cw-persona-status { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; background:transparent; border:0; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; }
  .cw .cw-chat-head .cw-persona-status > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw .cw-chat-head #cwBack { position:static; display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--muted); cursor:pointer; pointer-events:auto; box-shadow:none; flex:none; transition:background .14s ease,color .14s ease; }
  .cw .cw-chat-head #cwBack:hover { color:var(--text); background:var(--card); }
  .cw .cw-chat-head #cwBack svg { width:16px; height:16px; }
  .cw .cw-chat-head .cw-tools-toggle { position:static; display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--muted); cursor:pointer; pointer-events:auto; box-shadow:none; flex:none; transition:background .14s ease,color .14s ease; }
  .cw .cw-chat-head .cw-tools-toggle:hover { color:var(--text); background:var(--card); }
  .cw .cw-chat-head .cw-tools-toggle:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .cw .cw-chat-head .cw-tools-toggle svg { width:16px; height:16px; }
  .cw .cw-chat-head .cw-tools-toggle[data-handoff=true]::after { content:''; position:absolute; top:4px; right:4px; width:7px; height:7px; border-radius:50%; background:#ff5252; box-shadow:0 0 6px #ff5252; }
  .cw .cw-top-nav { position:static; transform:none; display:inline-flex; gap:2px; padding:2px; border:1px solid var(--border); border-radius:10px; background:var(--card2); box-shadow:none; pointer-events:auto; flex:none; }
  .cw .cw-top-nav button { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:26px; padding:0 10px; border:0; border-radius:8px; background:transparent; color:var(--muted); font:inherit; font-size:12px; font-weight:500; cursor:pointer; white-space:nowrap; transition:background-color .14s ease,color .14s ease; }
  .cw .cw-top-nav button > span { display:inline!important; }
  .cw .cw-top-nav svg { width:14px; height:14px; flex:none; }
  #cw .cw-top-nav button:hover { background:var(--card) !important; color:var(--text); }
  #cw .cw-top-nav button[aria-pressed=true] { background:var(--elevated, var(--selected)) !important; color:var(--text) !important; font-weight:600; box-shadow:none; }
  .cw .cw-top-nav button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .cw .cw-chat-head .cw-top-nav #cwInfoBtn { position:static; }
  .cw .cw-top-nav .cw-chat-face { display:inline-flex; align-items:center; justify-content:center; flex:none; width:18px; height:18px; }
  .cw .cw-top-nav .cw-chat-face .cw-ava { position:relative; width:18px!important; height:18px!important; border-radius:6px!important; overflow:visible!important; display:inline-flex; align-items:center; justify-content:center; background:transparent!important; box-shadow:none!important; }
  .cw .cw-top-nav .cw-chat-face .cw-ava .cw-char { width:100%; height:100%; transform:none; transform-origin:50% 50%; }
  .cw .cw-top-nav .cw-chat-face .cw-ava img { position:relative!important; width:100%!important; height:100%!important; max-width:100%!important; left:0!important; top:0!important; object-fit:contain!important; transform:none!important; }
  /* Clean centered reading stream matching Pikpam Obsidian max-w-3xl (720px). */
  .cw .cw-msgs { margin-top:0; padding:24px max(24px,calc((100% - var(--chat-column-width,720px))/2)) calc(var(--cw-composer-height,148px) + 24px + env(safe-area-inset-bottom, 0px)); gap:14px; scroll-padding:24px 0 calc(var(--cw-composer-height,148px) + 24px + env(safe-area-inset-bottom, 0px)); }
  .cw .cw-row { align-self:flex-start; max-width:min(100%,720px); width:fit-content; }
  .cw .cw-row.me { align-self:flex-end; width:auto; max-width:82%; }
  .cw .cw-action-bar .cw-message-more { opacity:1; }
  .cw .cw-composer-wrap { position:absolute; inset:auto 0 0; z-index:3; padding:10px max(24px,calc((100% - var(--chat-column-width,720px))/2)) calc(18px + env(safe-area-inset-bottom, 0px)); background:transparent; border:0; box-shadow:none; pointer-events:none; }
  .cw .cw-composer-wrap > * { pointer-events:auto; }
  .cw .cw-composer { border-radius:16px; padding:10px 12px; border:1px solid var(--border); background:transparent; box-shadow:none; }
  .cw .cw-composer:focus-within { background:transparent; border-color:var(--border2); }
  .cw .cw-composer textarea { padding:6px 4px; font-size:14.5px; background:transparent; }
  .cw .cw-send { border-radius:50%; }
  .cw .cw-work-history { padding-left:0; }
  .cw .cw-checkpoint-report { margin-left:0; width:100%; }
  @media(min-width:721px) {
    .cw:not(.page-open) { background:var(--sidebar); padding:8px 8px 8px 0; gap:0; }
    .cw:not(.page-open).cw-empty { padding:8px; }
    .cw:not(.page-open):not(.cw-empty) > .cw-slim-rail { width:56px; flex:none; display:flex; flex-direction:column; align-items:center; gap:6px; padding:10px 0; min-height:0; background:var(--sidebar); }
    .cw:not(.page-open):not(.cw-empty) > .cw-rail { width:var(--cw-rail-width,248px); flex:none; display:flex; flex-direction:column; min-height:0; border-right:0 !important; background:var(--sidebar) !important; padding:4px 8px 6px 4px; }
    .cw:not(.page-open):not(.cw-empty) > .cw-rail .cw-rail-foot { display:none; }
    .cw:not(.page-open):not(.cw-empty).rail-collapsed > .cw-rail { display:none !important; }
    .cw:not(.page-open):not(.cw-empty):not(.rail-collapsed) .cw-chat-head #cwBack { display:none; }
    .cw .cw-rail { border-right:0; background:transparent; }
    .cw .cw-splitter { opacity:0; width:6px; }
    .cw:not(.page-open) > .cw-chat { background:var(--workspace)!important; border:1px solid var(--border); border-radius:20px; box-shadow:none; overflow:hidden; }
  }
  @media(max-width:720px) {
    .cw .cw-slim-rail { display:none !important; }
    .cw:not(.page-open) > .cw-rail { width:min(300px,86vw) !important; position:fixed; inset:0 auto 0 0; z-index:80; padding:8px 8px 12px; background:var(--sidebar) !important; border-right:1px solid var(--border) !important; transform:translateX(-105%); transition:transform .18s ease; box-shadow:none; }
    .cw.rail-open > .cw-rail { transform:none !important; box-shadow:14px 0 40px rgba(0,0,0,.3); }
    #view #cw:not(.page-open) .cw-rail-head .cw-panel-close { display:inline-flex !important; }
    #view #cw:not(.page-open) .cw-rail-head .cw-rail-collapse { display:none !important; }
    #view #cw:not(.page-open) .cw-chat-head #cwBack { display:inline-flex; }
    .cw .cw-chat-head { height:46px; padding:0 10px; }
    .cw-head-crumb { display:none; }
    .cw-head-computer span { display:none; }
    .cw .cw-top-nav { max-width:calc(100vw - 120px); overflow-x:auto; scrollbar-width:none; }
    .cw .cw-top-nav::-webkit-scrollbar { display:none; width:0; height:0; }
    .cw .cw-top-nav button { min-height:28px; padding:0 10px; font-size:12px; }
    .cw .cw-msgs { margin-top:0; padding:16px 14px calc(var(--cw-composer-height,128px) + 18px + env(safe-area-inset-bottom, 0px)); gap:10px; scroll-padding:16px 0 calc(var(--cw-composer-height,128px) + 18px + env(safe-area-inset-bottom, 0px)); }
    .cw .cw-composer-wrap { padding:8px 12px calc(12px + env(safe-area-inset-bottom, 0px)); }
    .cw .cw-action-bar { opacity:.85; transform:none; pointer-events:auto; }
    .cw .cw-row.me { max-width:92%; }
  }
  @media(hover:none) { .cw .cw-action-bar { opacity:.85; transform:none; pointer-events:auto; } }
  @media(max-width:480px) { .cw .cw-top-nav button > span { display:inline!important; } .cw .cw-top-nav button { padding:0 10px; min-height:34px; } }
  @media(max-width:380px) { .cw .cw-chat-head #cwBack { top:calc(8px + env(safe-area-inset-top, 0px)); left:6px; } .cw .cw-chat-head .cw-tools-toggle { top:calc(8px + env(safe-area-inset-top, 0px)); right:6px; } }
  .cw .cw-hero-back { display:none!important; }
  .cw-fd-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:4px 10px; min-height:26px; border:1px solid var(--border); border-radius:8px; background:var(--card); color:var(--text); font:inherit; font-size:11.5px; font-weight:500; cursor:pointer; transition:background .14s ease,border-color .14s ease,color .14s ease; }
  .cw-fd-btn:hover:not(:disabled) { background:var(--elevated, var(--hover)); border-color:var(--border2); }
  .cw-fd-btn.is-primary { background:var(--dark); border-color:var(--dark); color:var(--on-dark, var(--bg)); font-weight:600; }
  .cw-fd-btn.is-primary:hover:not(:disabled) { filter:brightness(0.92); }
  .cw-fd-btn:disabled { opacity:.45; cursor:default; }
  @media(prefers-reduced-motion:reduce) { :is(#cw, .home-sky, .run-chat) .cw-top-nav button { transition:none; } }
`;

export const COWORK_NOW_JS = String.raw`
  function cwBindTopNav() {
    var home=$('cwHomeBtn'),chat=$('cwCurrentChat'),inbox=$('cwInboxBtn');
    if(home)home.onclick=cwExit;
    if(inbox)inbox.onclick=function(){if(typeof cwSaveDraft==='function')cwSaveDraft();if(typeof window!=='undefined'&&window.__gituAstryx&&typeof window.__gituAstryx.openInbox==='function')window.__gituAstryx.openInbox();else if(typeof window!=='undefined')window.location.assign('/inbox');};
    var sessions=$('cwSessionsBtn');if(sessions)sessions.onclick=function(){if(typeof cwSessionsModal==='function')cwSessionsModal('sessions');};
    var profile=$('cwInfoBtn');if(profile)profile.onclick=function(){cwOpenProfile();};
    if(chat)chat.onclick=function(){
      var cw=cwEnsure();if(cw.profileOpen||cw.connectionsOpen){cwReturnToChat();return;}cw.infoOpen=false;cw.infoNarrowOpen=false;
      if(window.innerWidth>720)cwSavePanelPreferences();
      cwSyncPanels();
      var input=$('cwInput');if(input)input.focus({preventScroll:true});
    };
  }
  function cwBindFloatingComposer() {
    var cw=cwEnsure();if(cw.composerObserver){cw.composerObserver.disconnect();cw.composerObserver=null;}
    var chat=$('cwChat'),wrap=$('cwComposerWrap'),messages=$('cwMsgs');if(!chat||!wrap||!messages)return;
    var lastHeight=0;
    function measure(){
      if(wrap.isConnected===false)return;
      var height=Math.ceil(wrap.getBoundingClientRect().height);if(!height||height===lastHeight)return;
      var atBottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<80;
      lastHeight=height;chat.style.setProperty('--cw-composer-height',height+'px');
      if(atBottom)messages.scrollTop=messages.scrollHeight;
    }
    measure();
    if(typeof ResizeObserver==='function'){cw.composerObserver=new ResizeObserver(measure);cw.composerObserver.observe(wrap);}
  }
  function cwNowCards() {
    var cw=cwEnsure(),conv=cwActiveConv(),cards=[];
    if(!conv)return cards;
    (cw.requests||[]).filter(function(r){return r.status==='open';}).forEach(function(r){
      cards.push({kind:'request',id:r.id,section:'Needs your attention',title:r.title||'Your teammate needs a response',detail:'Review in chat',icon:'chat'});
    });
    (cw.todos||[]).filter(function(t){return t.status!=='done'&&t.status!=='completed'&&t.status!=='cancelled';}).forEach(function(t){
      var agent=cwAgentById(t.agentId);
      cards.push({kind:'todo',id:t.id,section:'In progress',title:t.text,detail:(agent?agent.name+' · ':'')+(t.status==='blocked'?'Blocked':t.status==='in_progress'?'Working':'Queued'),icon:'check'});
    });
    if(conv.schedule&&conv.schedule.enabled)cards.push({kind:'schedule',id:conv.id,section:'Scheduled',title:'Scheduled follow-up',detail:conv.schedule.every||'Open schedule',icon:'clock'});
    (cw.widgets||[]).forEach(function(w){cards.push({kind:'widget',id:w.id,section:'Pinned panels',title:w.title||'Panel',detail:cwWidgetSummary(w),icon:'panel'});});
    return cards;
  }
  function cwSetOverview(view) {
    var cw=cwEnsure();cw.overviewView=view==='now'?'now':'chat';cwRenderNow();
  }
  function cwRenderNow() {
    var el=$('cwNow'),rail=$('cwRail');if(!el||!rail)return;
    var cw=cwEnsure(),isNow=cw.overviewView==='now',conv=cwActiveConv();
    el.hidden=!isNow;rail.hidden=isNow;
    ['Chat','Now'].forEach(function(name){var b=$('cwNav'+name);if(b)b.setAttribute('aria-pressed',String(isNow===(name==='Now')));});
    if(!isNow)return;
    var cards=cwNowCards(),signature=JSON.stringify([cw.active,conv&&conv.title,cards]);
    if(el._nowSignature===signature)return;el._nowSignature=signature;
    var html='<div class="cw-now-heading"><h2>Now</h2><span class="chip">'+cards.length+'</span></div><p class="cw-now-context">'+esc(conv?conv.title+' · Current conversation':'Choose a chat to see what needs your attention.')+'</p>',section='';
    cards.forEach(function(card){
      if(section!==card.section){section=card.section;html+='<h3 class="cw-now-section">'+esc(section)+'</h3>';}
      html+='<button type="button" class="cw-now-card" data-cwnow-kind="'+esc(card.kind)+'" data-cwnow-id="'+esc(card.id)+'"><strong>'+esc(card.title)+'</strong><span>'+esc(card.detail)+'</span></button>';
    });
    if(!cards.length)html+='<div class="cw-now-empty">'+(conv?'You’re all caught up.<br>Questions, tasks and pinned panels will appear here as your team works.':'Your team’s next steps will appear here once you open a conversation.')+'</div>';
    html+='<button type="button" class="cw-now-add" id="cwNowAdd"'+(conv?'':' disabled')+'>'+cwIcon('plus')+'Create a new panel</button>';
    var scroll=el.scrollTop;el.innerHTML=html;el.scrollTop=scroll;
    el.querySelectorAll('[data-cwnow-kind]').forEach(function(button){button.onclick=function(){cwNowAction(button.getAttribute('data-cwnow-kind'),button.getAttribute('data-cwnow-id'));};});
    $('cwNowAdd').onclick=function(){var active=cwActiveConv();if(active)cwNewWidgetModal(active);};
  }
  function cwNowAction(kind,id) {
    var cw=cwEnsure(),conv=cwActiveConv();if(!conv)return;
    if(kind==='widget'){if((cw.widgets||[]).some(function(w){return w.id===id;}))cwWidgetModal(id);return;}
    if(kind==='schedule'){if(conv.id===id)cwScheduleModal(conv);return;}
    if(kind==='request'){
      var request=(cw.requests||[]).find(function(r){return r.id===id&&r.status==='open';});if(!request)return;
      cwSetOverview('chat');cwClosePanels();
      var messages=$('cwMsgs'),row=messages&&Array.from(messages.querySelectorAll('[data-cwrequest-row]')).find(function(node){return node.getAttribute('data-cwrequest-row')===id;});
      if(row){row.scrollIntoView({block:'center',behavior:'instant'});var control=row.querySelector('button:not(:disabled),input,textarea');if(control)control.focus({preventScroll:true});}
      return;
    }
    if(kind==='todo'){
      var todo=(cw.todos||[]).find(function(t){return t.id===id;});if(!todo)return;
      var input=$('cwInput');if(!input)return;
      cwSetOverview('chat');cwClosePanels();
      var prompt='Give me an update on: '+todo.text;
      input.value=input.value?input.value+'\n'+prompt:prompt;
      input.style.height='auto';input.style.height=Math.min(160,input.scrollHeight)+'px';
      cwSaveDraft();cwRenderComposerAction();input.focus();
    }
  }
  function cwBindOverview() {
    $('cwNavChat').onclick=function(){cwSetOverview('chat');};
    $('cwNavNow').onclick=function(){cwSetOverview('now');};
    $('cwNavSearch').onclick=function(){cwSetOverview('chat');$('cwSearch').focus();};
    cwSetOverview(cwEnsure().overviewView||'now');
  }
`;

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
  #view #cw .cw-rail-project-btn.active, #view #cw .cw-rail-coding-btn.active { background:var(--selected) !important; color:var(--text) !important; font-weight:600; box-shadow:inset 2.5px 0 0 var(--accent) !important; }
  #view #cw .cw-rail-project-btn.active .cw-chat-glyph, #view #cw .cw-item.cur .cw-chat-glyph { color:var(--accent); }
  #view #cw .cw-agent-row { position:relative; }
  #view #cw .cw-agent-row .cw-agent-del { position:absolute; right:6px; top:50%; transform:translateY(-50%); background:var(--sidebar-faded, var(--bg)); }
  #view #cw .cw-agent-row:hover .cw-flag, #view #cw .cw-agent-row:focus-within .cw-flag { opacity:0; }
  .cw .cw-msgs .cw-row > .cw-ava { background:transparent !important; border:0 !important; box-shadow:none !important; padding:0 !important; border-radius:0 !important; overflow:visible !important; width:40px; height:40px; }
  .cw .cw-msgs .cw-row > .cw-ava:has(img.cw-custom-avatar) { border-radius:12px !important; overflow:hidden !important; }
  #view #cw .cw-item { border-radius:10px !important; padding:7px 10px !important; min-height:34px; border:0 !important; color:var(--muted); transition:background-color .14s ease,color .14s ease; }
  #view #cw .cw-item:hover { background:var(--hover) !important; color:var(--text); }
  #view #cw .cw-item.cur { border-radius:10px !important; background:var(--selected) !important; color:var(--text); font-weight:600; box-shadow:inset 2.5px 0 0 var(--accent) !important; }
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
  #view #cw .cw-slim-rail button { position:relative; width:36px; height:36px; flex:none; padding:0; border-radius:10px !important; display:inline-flex; align-items:center; justify-content:center; color:var(--muted) !important; background:transparent !important; border:0 !important; cursor:pointer; transition:background-color .14s ease,color .14s ease,transform .12s ease; }
  #view #cw .cw-slim-rail button svg { width:17px; height:17px; }
  #view #cw .cw-slim-rail #cwSlimToggle svg, #view #cw #cwCollapseRail svg { transform:rotate(180deg); }
  #view #cw .cw-slim-rail button:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-slim-rail button:active { transform:scale(.95); }
  #view #cw .cw-slim-rail button[aria-pressed=true] { background:var(--hover) !important; color:var(--text) !important; }
  #view #cw .cw-slim-rail #cwSlimNew { background:var(--accent) !important; color:var(--on-accent, #ffffff) !important; border-radius:10px !important; margin-bottom:2px; }
  #view #cw .cw-slim-rail #cwSlimNew:hover { filter:brightness(1.06); color:var(--on-accent, #ffffff) !important; }
  .cw-slim-gap { flex:1; min-height:8px; }
  #view #cw .cw-slim-rail #cwSlimProfile { width:30px !important; height:30px !important; border-radius:999px !important; background:var(--card2) !important; border:1px solid var(--border) !important; color:var(--text) !important; font-size:11px; font-weight:600; letter-spacing:.02em; overflow:hidden; }
  #view #cw .cw-slim-rail #cwSlimProfile:hover { border-color:var(--border2) !important; background:var(--hover) !important; }
  .cw.page-open > .cw-slim-rail, .cw.page-open > .cw-rail, .cw.cw-empty > .cw-slim-rail, .cw.cw-empty > .cw-rail { display:none !important; }
  .cw .cw-chat-head { position:absolute; inset:0 0 auto; height:0; display:block; padding:0; border:0; background:transparent; box-shadow:none; backdrop-filter:none; pointer-events:none; }
  .cw .cw-chat-head .cw-persona-status { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; background:transparent; border:0; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; }
  .cw .cw-chat-head .cw-persona-status > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw .cw-chat-head #cwBack { position:absolute; left:12px; top:calc(12px + env(safe-area-inset-top, 0px)); display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid var(--border); border-radius:50%; background:var(--card); color:var(--muted); cursor:pointer; pointer-events:auto; box-shadow:var(--shadow); transition:background .18s ease,color .18s ease,border-color .18s ease,transform .14s cubic-bezier(.16,1,.3,1); }
  .cw .cw-chat-head #cwBack:hover { color:var(--text); border-color:var(--border2); background:var(--hover); }
  .cw .cw-chat-head #cwBack:active { transform:scale(.96); }
  .cw .cw-chat-head #cwBack svg { width:16px; height:16px; }
  .cw .cw-chat-head .cw-tools-toggle { position:absolute; right:12px; top:calc(12px + env(safe-area-inset-top, 0px)); display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid var(--border); border-radius:50%; background:var(--card); color:var(--muted); cursor:pointer; pointer-events:auto; box-shadow:var(--shadow); transition:background .18s ease,color .18s ease,border-color .18s ease,transform .14s cubic-bezier(.16,1,.3,1); }
  .cw .cw-chat-head .cw-tools-toggle:hover { color:var(--text); border-color:var(--border2); background:var(--hover); }
  .cw .cw-chat-head .cw-tools-toggle:active { transform:scale(.96); }
  .cw .cw-chat-head .cw-tools-toggle:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .cw .cw-chat-head .cw-tools-toggle svg { width:17px; height:17px; }
  .cw .cw-chat-head .cw-tools-toggle[data-handoff=true]::after { content:''; position:absolute; top:4px; right:4px; width:7px; height:7px; border-radius:50%; background:#ff5252; box-shadow:0 0 6px #ff5252; }
  .cw .cw-top-nav { position:absolute; top:calc(12px + env(safe-area-inset-top, 0px)); left:50%; transform:translateX(-50%); display:flex; gap:2px; padding:4px; border:1px solid var(--border); border-radius:var(--radius-full,9999px); background:var(--card2); box-shadow:none; pointer-events:auto; }
  .cw .cw-top-nav button { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:34px; padding:0 14px; border:0; border-radius:999px; background:transparent; color:var(--muted); font:inherit; font-size:12.5px; font-weight:500; cursor:pointer; white-space:nowrap; transition:background-color .18s ease,color .18s ease; }
  .cw .cw-top-nav button > span { display:inline!important; }
  .cw .cw-top-nav svg { width:16px; height:16px; flex:none; }
  #cw .cw-top-nav button:hover { background:var(--hover) !important; color:var(--text); }
  #cw .cw-top-nav button[aria-pressed=true] { background:var(--dark) !important; color:var(--bg) !important; font-weight:600; box-shadow:none; }
  .cw .cw-top-nav button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .cw .cw-chat-head .cw-top-nav #cwInfoBtn { position:static; }
  .cw .cw-top-nav .cw-chat-face { display:inline-flex; align-items:center; justify-content:center; flex:none; width:26px; height:26px; }
  .cw .cw-top-nav .cw-chat-face .cw-ava { position:relative; width:26px!important; height:26px!important; border-radius:8px!important; overflow:visible!important; display:inline-flex; align-items:center; justify-content:center; background:transparent!important; box-shadow:none!important; }
  .cw .cw-top-nav .cw-chat-face .cw-ava .cw-char { width:100%; height:100%; transform:none; transform-origin:50% 50%; }
  .cw .cw-top-nav .cw-chat-face .cw-ava img { position:relative!important; width:100%!important; height:100%!important; max-width:100%!important; left:0!important; top:0!important; object-fit:contain!important; transform:none!important; }
  /* Reserve room inside the transcript, so it scrolls beneath the floating
     controls instead of clipping at a separate header-sized viewport. */
  .cw .cw-msgs { margin-top:0; padding:calc(88px + env(safe-area-inset-top, 0px)) max(24px,calc((100% - var(--chat-column-width,620px))/2)) calc(var(--cw-composer-height,148px) + 24px + env(safe-area-inset-bottom, 0px)); gap:14px; scroll-padding:calc(88px + env(safe-area-inset-top, 0px)) 0 calc(var(--cw-composer-height,148px) + 24px + env(safe-area-inset-bottom, 0px)); }
  .cw .cw-row { align-self:flex-start; max-width:min(100%,620px); width:fit-content; }
  .cw .cw-row.me { align-self:flex-end; width:auto; max-width:82%; }
  .cw .cw-action-bar .cw-message-more { opacity:1; }
  .cw .cw-composer-wrap { position:absolute; inset:auto 0 0; z-index:3; padding:12px max(24px,calc((100% - var(--chat-column-width,620px))/2)) calc(16px + env(safe-area-inset-bottom, 0px)); background:transparent; border:0; box-shadow:none; pointer-events:none; }
  .cw .cw-composer-wrap > * { pointer-events:auto; }
  .cw .cw-composer { border-radius:var(--radius-chat,28px); padding:10px 12px; border:1.5px solid var(--border2); background:var(--card2); box-shadow:var(--shadow-float); } .cw .cw-composer:focus-within { background:var(--card); border-color:var(--dark); }
  .cw .cw-composer textarea { padding:8px 4px; font-size:14px; }
  .cw .cw-send { border-radius:50%; }
  .cw .cw-work-history { padding-left:0; }
  .cw .cw-checkpoint-report { margin-left:0; width:100%; }
  @media(min-width:721px) {
    .cw:not(.page-open) { background:var(--sidebar-faded, var(--bg)); padding:10px 10px 10px 0; gap:0; }
    .cw:not(.page-open).cw-empty { padding:10px; }
    .cw:not(.page-open):not(.cw-empty).rail-collapsed > .cw-slim-rail { width:54px; flex:none; display:flex; flex-direction:column; align-items:center; gap:5px; padding:12px 0; min-height:0; background:transparent; }
    .cw:not(.page-open):not(.cw-empty) > .cw-rail { width:var(--cw-rail-width,268px); flex:none; display:flex; flex-direction:column; min-height:0; border-right:0 !important; background:transparent !important; padding:2px 8px 6px 10px; }
    .cw:not(.page-open):not(.cw-empty).rail-collapsed > .cw-rail { display:none !important; }
    .cw:not(.page-open):not(.cw-empty) .cw-chat-head #cwBack { display:none; }
    .cw .cw-rail { border-right:0; background:transparent; }
    .cw .cw-splitter { opacity:0; width:6px; }
    .cw:not(.page-open) > .cw-chat { background:var(--workspace, var(--card))!important; border:1px solid var(--border); border-radius:20px; box-shadow:var(--shadow); overflow:hidden; }
  }
  @media(max-width:720px) {
    .cw .cw-slim-rail { display:none !important; }
    .cw:not(.page-open) > .cw-rail { width:min(300px,86vw) !important; position:fixed; inset:0 auto 0 0; z-index:80; padding:8px 8px 12px; background:var(--sidebar-faded, var(--bg)) !important; border-right:1px solid var(--border) !important; transform:translateX(-105%); transition:transform .18s ease; box-shadow:none; }
    .cw.rail-open > .cw-rail { transform:none !important; box-shadow:14px 0 40px rgba(0,0,0,.3); }
    #view #cw:not(.page-open) .cw-rail-head .cw-panel-close { display:inline-flex !important; }
    #view #cw:not(.page-open) .cw-rail-head .cw-rail-collapse { display:none !important; }
    #view #cw:not(.page-open) .cw-chat-head #cwBack { display:inline-flex; }
    .cw .cw-chat-head { height:0; padding:0; }
    .cw .cw-chat-head #cwBack { left:8px; top:calc(10px + env(safe-area-inset-top, 0px)); }
    .cw .cw-chat-head .cw-tools-toggle { right:8px; top:calc(10px + env(safe-area-inset-top, 0px)); }
    .cw .cw-top-nav { top:calc(10px + env(safe-area-inset-top, 0px)); max-width:calc(100% - 96px); overflow-x:auto; scrollbar-width:none; }
    .cw .cw-top-nav::-webkit-scrollbar { display:none; width:0; height:0; }
    .cw .cw-chat-head .cw-persona-status { max-width:calc(100vw - 190px); overflow:hidden; }
    .cw .cw-top-nav button { min-height:34px; padding:0 12px; font-size:12px; }
    .cw .cw-msgs { margin-top:0; padding:calc(80px + env(safe-area-inset-top, 0px)) 16px calc(var(--cw-composer-height,128px) + 18px + env(safe-area-inset-bottom, 0px)); gap:10px; scroll-padding:calc(80px + env(safe-area-inset-top, 0px)) 0 calc(var(--cw-composer-height,128px) + 18px + env(safe-area-inset-bottom, 0px)); }
    .cw .cw-composer-wrap { padding:8px 12px calc(12px + env(safe-area-inset-bottom, 0px)); }
    .cw .cw-action-bar { opacity:.85; transform:none; pointer-events:auto; }
    .cw .cw-row.me { max-width:92%; }
  }
  @media(hover:none) { .cw .cw-action-bar { opacity:.85; transform:none; pointer-events:auto; } }
  @media(max-width:480px) { .cw .cw-top-nav button > span { display:inline!important; } .cw .cw-top-nav button { padding:0 10px; min-height:34px; } }
  @media(max-width:380px) { .cw .cw-chat-head #cwBack { top:calc(8px + env(safe-area-inset-top, 0px)); left:6px; } .cw .cw-chat-head .cw-tools-toggle { top:calc(8px + env(safe-area-inset-top, 0px)); right:6px; } }
  .cw .cw-hero-back { display:none!important; }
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

import { PROJECT_PREFERENCES_JS } from './ui-project-preferences.js';
import { characterHtml } from './ui-characters.js';
// Premium Code Home: sessions in the sidebar, prompt box centered, projects below.
export const HOME_CSS = String.raw`
  body:has(.home-sky) .sb,body:has(.home-sky) .topbar,body:has(.home-sky) .vresize,body:has(.home-sky) .side-fab,body:has(.home-sky) #mascotWrap,body:has(.home-sky) .mobile-nav-btn { display:none!important; }
  /* Calm framed-sheet workspace shared across Code Home and Code Runs. */
  .home.home-sky { --home-sidebar-surface:var(--sidebar); position:relative; background:var(--sidebar-faded, var(--bg)); color:var(--text); padding:82px 36px 56px 36px; gap:0; width:100%; align-items:center; justify-content:flex-start; }
  .home.home-sky::before { content:''; position:fixed; inset:10px; background:var(--workspace, var(--card)); border:1px solid var(--border); border-radius:20px; box-shadow:var(--shadow); pointer-events:none; z-index:0; }
  .home.home-sky > .home-main { position:relative; z-index:1; margin:0 auto; }
  .run.run-chat.code-workspace { --home-sidebar-surface:var(--sidebar); position:relative; padding:10px; background:var(--sidebar-faded, var(--bg)); }
  .run.run-chat.code-workspace::before { display:none; content:none; }
  .run.run-chat.code-workspace > .run-main { background:var(--workspace, var(--card)); border:1px solid var(--border); border-radius:20px; box-shadow:var(--shadow); overflow:hidden; padding-top:0; }
  .run.run-chat.code-workspace > .run-main > .stream { position:relative; z-index:1; }
  :root[data-theme=light] .run.run-chat.code-workspace { --home-sidebar-surface:var(--sidebar); background:var(--bg); }
  .run.code-workspace .cw-page-nav { position:fixed; inset:calc(22px + env(safe-area-inset-top, 0px)) auto auto 50%; transform:translateX(-50%); display:flex; justify-content:center; pointer-events:none; z-index:14; }
  .run.code-workspace .coding-checkpoints { margin:0 0 16px; }
  .run.code-workspace #mainChatHistory { display:none; }
  /* Center column: hero + prompt box at center, projects cleanly organized below. */
  .home-main { position:relative; width:min(820px,100%); display:flex; flex-direction:column; align-items:center; gap:36px; flex:none; padding-bottom:28px; }
  .home-hero-stage { width:min(720px,100%); display:flex; flex-direction:column; align-items:center; gap:20px; padding-top:clamp(14px, 5.5vh, 52px); }
  .home-sky .home-hero-stage > .home-brand, .home-sky .home-main > .home-brand { position:static; width:100%; margin:0; padding:0; text-align:center; }
  :root[data-theme=light] .home.home-sky { --home-sidebar-surface:var(--sidebar); background:var(--bg); }
  .home-sky .cw-page-nav { position:fixed; top:calc(22px + env(safe-area-inset-top, 0px)); left:50%; transform:translateX(-50%); z-index:14; display:flex; justify-content:center; pointer-events:none; transition:left .18s ease; }
  .home-sky .cw-top-nav { position:static; transform:none; display:inline-flex; align-items:center; gap:2px; padding:4px; border-radius:var(--radius-full, 9999px); pointer-events:auto; width:auto; max-width:none; background:var(--card2); border:1px solid var(--border); box-shadow:none; }
  :root[data-theme=dark] .home-sky .cw-top-nav { background:var(--card2); border-color:var(--border); box-shadow:none; }
  .home-sky .cw-top-nav button { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:34px; padding:0 14px; border:0; border-radius:var(--radius-full, 9999px); background:transparent; color:var(--muted); font:inherit; font-size:12.5px; font-weight:500; cursor:pointer; white-space:nowrap; user-select:none; transition:background-color .18s ease,color .18s ease,box-shadow .18s ease,transform .14s cubic-bezier(.16,1,.3,1); }
  .home-sky .cw-top-nav button > span:not(.cw-chat-face) { display:inline!important; }
  .home-sky .cw-top-nav button:hover { background:var(--hover)!important; color:var(--text); }
  .home-sky .cw-top-nav button:active { transform:scale(.96); }
  .home-sky .cw-top-nav button[aria-pressed=true] { background:var(--elevated, var(--selected))!important; color:var(--text)!important; font-weight:600; box-shadow:none; }
  .home-sky .cw-top-nav button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .home-sky .cw-top-nav button > svg { width:16px; height:16px; flex:none; }
  :is(.home-sky,.run-chat) .cw-top-nav .cw-chat-face { display:inline-flex!important; align-items:center; justify-content:center; flex:none; width:26px; height:26px; }
  :is(.home-sky,.run-chat) .cw-top-nav .cw-chat-face .cw-ava { position:relative; width:26px!important; height:26px!important; border-radius:8px!important; overflow:visible!important; display:inline-flex; align-items:center; justify-content:center; background:transparent!important; box-shadow:none!important; }
  :is(.home-sky,.run-chat) .cw-top-nav .cw-chat-face .cw-ava .cw-char { width:100%; height:100%; transform:none; }
  /* Top-left Sessions drawer trigger (mobile) & top-right Tools popover */
  .home-menu-trigger { position:fixed; top:calc(22px + env(safe-area-inset-top, 0px)); left:22px; z-index:14; display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid var(--border); border-radius:50%; background:var(--card); color:var(--muted); cursor:pointer; box-shadow:var(--shadow); transition:background .18s ease,color .18s ease,border-color .18s ease,transform .14s cubic-bezier(.16,1,.3,1); }
  .home-menu-trigger:hover { color:var(--text); border-color:var(--border2); background:var(--hover); }
  .home-menu-trigger:active { transform:scale(.96); }
  .home-menu-trigger:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .home-menu-trigger svg { width:16px; height:16px; }
  .code-tools-toggle { position:fixed; top:calc(22px + env(safe-area-inset-top, 0px)); right:22px; z-index:14; display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid var(--border); border-radius:50%; background:var(--card); color:var(--muted); cursor:pointer; box-shadow:var(--shadow); transition:background .18s ease,color .18s ease,border-color .18s ease,transform .14s cubic-bezier(.16,1,.3,1); }
  .code-tools-toggle:hover { color:var(--text); border-color:var(--border2); background:var(--hover); }
  .code-tools-toggle:active { transform:scale(.96); }
  .code-tools-toggle:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .code-tools-toggle svg { width:17px; height:17px; }
  .home-sky .home-brand-lockup { flex-direction:column; justify-content:center; align-items:center; gap:10px; }
  .home-sky .home-character,.home-sky .cw-char.home-character { width:54px; height:54px; animation:none; flex:none; }
  .home-sky .home-brand h1 { font-size:28px; line-height:1.18; letter-spacing:-.035em; justify-content:center; text-align:center; color:var(--text); font-weight:600; margin:0; }
  .home-sky .home-brand-copy { color:var(--muted); margin:6px 0 0; font-size:13.5px; text-align:center; line-height:1.5; }
  /* ── Sessions Sidebar + Slim Shortcut Rail ────────────────────────────── */
  .home-rail { display:none; }
  .home-sidebar { display:none; position:fixed; inset:10px auto 10px 10px; z-index:50; width:min(288px, 86vw); flex-direction:column; padding:0; border:1px solid var(--border); border-radius:20px; background:var(--sidebar); box-shadow:var(--shadow-float); overflow:hidden; }
  .home-nav-backdrop { display:none; }
  .home-sky[data-nav-open=true] .home-sidebar { display:flex; }
  .home-sky[data-nav-open=true] .home-nav-backdrop { display:block; position:fixed; inset:0; background:var(--overlay); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); z-index:49; }
  .home-sidebar-brand { display:flex; align-items:center; gap:10px; padding:14px 12px 10px; flex:none; }
  .home-sidebar-brand img { width:26px; height:26px; padding:3px; border-radius:8px; background:var(--card2); border:1px solid var(--border); object-fit:contain; flex:none; }
  .home-sidebar-brand-copy { display:grid; gap:1px; min-width:0; }
  .home-sidebar-brand-title { font-size:13.5px; font-weight:600; letter-spacing:-.015em; color:var(--text); line-height:1.2; }
  .home-sidebar-brand-sub { font-size:11px; font-weight:450; color:var(--muted); line-height:1.2; }
  .home-sidebar-top { display:flex; flex-direction:column; gap:8px; padding:2px 10px 10px; flex:none; }
  .home-sidebar-new { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; min-height:36px; padding:7px 12px; border:1px solid var(--border2); border-radius:11px; background:var(--card); color:var(--text); font-size:12.5px; font-weight:600; cursor:pointer; box-shadow:var(--shadow); transition:border-color .15s ease,background-color .15s ease,transform .12s ease; }
  .home-sidebar-new:hover { border-color:color-mix(in srgb,var(--accent) 45%,var(--border2)); background:var(--hover); }
  .home-sidebar-new:active { transform:scale(.98); }
  .home-sidebar-new svg { width:14px; height:14px; color:var(--accent); flex:none; }
  .home-sidebar-body { display:flex; flex-direction:column; flex:1; min-height:0; padding:0 10px 8px; overflow:hidden; gap:6px; }
  .home-sidebar-section-label { font-size:10.5px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--faint); padding:6px 8px 2px; margin:0; }
  .home-sidebar #homeCollapse { width:30px; min-height:30px; height:30px; padding:0; margin-left:auto; justify-content:center; flex:none; border-radius:8px !important; }
  .home-sidebar #homeCollapse svg, .home-rail #homeRailToggle svg { transform:rotate(180deg); }
  .home-sidebar button:not(.home-sidebar-new) { display:flex; align-items:center; gap:9px; width:100%; min-height:32px; padding:6px 9px; color:var(--muted); text-align:left; border-radius:10px; font-size:12.5px; font-weight:500; transition:background-color .14s ease,color .14s ease; }
  .home-sidebar button:not(.home-sidebar-new) svg { width:15px; height:15px; flex:none; color:var(--muted); transition:color .14s ease; }
  #view .home-sidebar button:not(.home-sidebar-new):hover { background:var(--hover) !important; color:var(--text) !important; }
  #view .home-sidebar button:not(.home-sidebar-new):hover svg { color:var(--text); }
  .home-sidebar-search { display:flex; align-items:center; gap:8px; background:var(--card)!important; border:1px solid var(--border)!important; border-radius:10px!important; color:var(--muted); min-height:34px; padding:0 10px; margin:0; font-size:12.5px; box-shadow:none; transition:border-color .15s ease,box-shadow .15s ease,color .15s ease; }
  .home-sidebar-search:focus-within { border-color:var(--accent)!important; box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 16%,transparent); color:var(--text); }
  .home-sidebar-search svg { width:14px; height:14px; flex:none; color:var(--faint); }
  .home-sidebar-search input[type="search"] { flex:1; min-width:0; border:0!important; background:transparent!important; color:var(--text); font:inherit; font-size:12.5px; padding:5px 0!important; min-height:26px!important; outline:none; box-shadow:none!important; }
  /* Dedicated scrollable Sessions container filling the sidebar */
  .home-session-dd { flex:1; min-height:0; display:flex; flex-direction:column; margin:0; }
  .home-session-dd > summary { display:flex; align-items:center; gap:8px; width:100%; min-height:30px; padding:4px 8px; color:var(--faint); border-radius:8px; font-size:10.5px; font-weight:650; letter-spacing:.06em; text-transform:uppercase; cursor:pointer; list-style:none; flex:none; transition:background-color .14s ease,color .14s ease; }
  .home-session-dd > summary::-webkit-details-marker { display:none; }
  .home-session-dd > summary::after { content:'›'; margin-left:4px; color:var(--faint); transform:rotate(90deg); transition:transform .14s ease; font-size:12px; }
  .home-session-dd[open] > summary::after { transform:rotate(-90deg); }
  .home-session-dd > summary:hover { background:var(--hover); color:var(--text); }
  .home-session-dd > summary svg { width:13px; height:13px; flex:none; color:var(--faint); }
  .home-session-count { margin-left:auto; padding:1px 6px; border-radius:999px; background:var(--card2); border:1px solid var(--border); font-size:10px; color:var(--muted); font-weight:600; letter-spacing:0; }
  .home-session-count:empty { display:none; }
  .home-session-list { flex:1; min-height:0; overflow-y:auto; overflow-x:hidden; display:flex; flex-direction:column; gap:2px; padding:4px 2px 8px 0; scrollbar-width:thin; scrollbar-color:var(--thumb) transparent; }
  .home-session-list::-webkit-scrollbar { width:5px; }
  .home-session-list::-webkit-scrollbar-thumb { background:var(--thumb); border-radius:999px; border:0; }
  .home-session-group-label { font-size:10px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:var(--faint); padding:10px 9px 3px; margin:0; }
  .home-session-group-label:first-child { padding-top:4px; }
  .home-session-item { display:flex; align-items:center; gap:2px; min-width:0; border-radius:10px; }
  .home-sidebar .home-session-del { width:auto; min-height:24px; padding:2px 6px; font-size:11px; color:var(--faint); flex:none; border-radius:7px; justify-content:center; opacity:0; transition:opacity .14s ease,color .14s ease,background-color .14s ease; }
  .home-session-item:hover .home-session-del, .home-session-item:focus-within .home-session-del, .home-sidebar .home-session-del[data-confirm-delete="true"] { opacity:1; }
  @media(hover:none) { .home-sidebar .home-session-del { opacity:.75; } }
  #view .home-sidebar .home-session-del:hover { color:var(--err) !important; background:var(--err-dim) !important; }
  #view .home-sidebar .home-session-del[data-confirm-delete="true"] { background:var(--err) !important; color:#fff !important; padding:2px 7px; border-radius:7px; font-weight:600; }
  .home-sidebar .home-session-row { display:flex; align-items:flex-start; gap:9px; width:100%; min-width:0; flex:1; min-height:36px; padding:7px 9px; border-radius:10px; color:var(--text); font-size:12.5px; font-weight:500; text-align:left; }
  .home-sidebar .home-session-row .home-chat-dot { margin-top:5px; }
  .home-session-copy { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; }
  .home-session-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text); line-height:1.3; }
  .home-session-meta { display:flex; align-items:center; gap:5px; min-width:0; font-size:10.5px; font-weight:450; color:var(--faint); line-height:1.25; }
  .home-session-meta-proj { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
  .home-session-meta-sep { flex:none; opacity:.6; }
  .home-session-meta-state { flex:none; white-space:nowrap; }
  .home-session-meta-state.running { color:var(--accent); font-weight:550; }
  .home-session-meta-state.attention { color:var(--evidence); font-weight:550; }
  .home-session-meta-state.failed { color:var(--err); font-weight:550; }
  #view .home-sidebar .home-session-row:hover { background:var(--hover) !important; color:var(--text) !important; }
  #view .home-sidebar .home-session-row.is-active { background:var(--selected) !important; color:var(--text) !important; font-weight:600; box-shadow:inset 2.5px 0 0 var(--accent) !important; }
  /* Automatic repair runs are nested under the task that spawned them. */
  .home-session-item.is-recovery { padding-left:16px; }
  .home-sidebar .home-session-row.is-recovery { min-height:28px; padding:4px 9px; font-size:11.5px; color:var(--faint); }
  .home-sidebar .home-session-row.is-recovery .home-session-label { color:var(--muted); }
  #view .home-sidebar .home-session-row.is-recovery:hover .home-session-label { color:var(--text) !important; }
  .home-session-empty { padding:14px 10px; font-size:12px; color:var(--faint); margin:0; line-height:1.5; text-align:center; border:1px dashed var(--border); border-radius:12px; }
  /* Compact Workspace Tools strip at bottom of sidebar */
  .home-sidebar-tools { flex:none; padding-top:8px; border-top:1px solid var(--border); }
  .home-sidebar-tools nav { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2px; }
  .home-sidebar-tools button { min-height:30px; padding:5px 8px; font-size:12px; gap:7px; border-radius:8px; }
  .home-sidebar-tools button#homeTaskDetailsBtn { grid-column:1 / -1; }
  .home-sidebar-scroll { flex:none; max-height:34%; overflow-y:auto; padding-top:6px; border-top:1px solid var(--border); scrollbar-width:thin; scrollbar-color:var(--thumb) transparent; }
  .home-sidebar-projects-dd > summary { display:flex; align-items:center; gap:8px; padding:5px 8px; border-radius:8px; color:var(--faint); font-size:10.5px; font-weight:650; letter-spacing:.06em; text-transform:uppercase; cursor:pointer; list-style:none; }
  .home-sidebar-projects-dd > summary::-webkit-details-marker { display:none; }
  .home-sidebar-projects-dd > summary:hover { background:var(--hover); color:var(--text); }
  .home-sidebar-projects-dd > summary svg { width:13px; height:13px; flex:none; }
  .home-sidebar-foot { flex:none; display:grid; gap:2px; padding:8px 10px 10px; border-top:1px solid var(--border); }
  /* ── Centered Prompt Box ──────────────────────────────────────────────── */
  .home-composer-wrap { width:100%; min-width:0; margin:0; }
  /* First-run setup stays inline: connect, then the same composer unlocks. */
  .home-setup-card { width:100%; margin:0 auto; padding:14px 16px; text-align:left; }
  .home-setup-head { display:flex; align-items:flex-start; gap:12px; }
  .home-setup-head > div { min-width:0; flex:1; }
  .home-setup-card h3 { margin:0; font-size:14px; letter-spacing:-.01em; text-transform:none; color:var(--text); }
  .home-setup-copy { margin:4px 0 0; color:var(--muted); font-size:12px; line-height:1.5; }
  .home-setup-badge { flex:none; padding:3px 8px; border-radius:999px; border:1px solid var(--border); color:var(--faint); font:10px var(--mono); white-space:nowrap; }
  .home-setup-primary { display:flex; align-items:center; gap:8px; margin-top:12px; }
  .home-setup-primary .btn { min-height:34px; padding:7px 14px; }
  .home-setup-note { margin:7px 0 0; color:var(--faint); font-size:11px; line-height:1.45; }
  .home-setup-key { margin-top:10px; border-top:1px solid var(--border); padding-top:9px; }
  .home-setup-key > summary { cursor:pointer; color:var(--muted); font-size:11.5px; font-weight:550; list-style:none; }
  .home-setup-key > summary::-webkit-details-marker { display:none; }
  .home-setup-key > summary::before { content:'›'; display:inline-block; margin-right:6px; color:var(--faint); transform:rotate(0deg); transition:transform .14s ease; }
  .home-setup-key[open] > summary::before { transform:rotate(90deg); }
  .home-setup-key > summary:hover { color:var(--text); }
  .home-setup-label { display:block; margin:9px 0 5px; color:var(--muted); font-size:11px; font-weight:600; }
  .home-setup-key select, .home-setup-key input[type=password], .home-setup-key input[type=text] { width:100%; min-height:34px; border:1px solid var(--border2); border-radius:9px; background:var(--card2); color:var(--text); font:inherit; font-size:12.5px; padding:0 10px; }
  .home-setup-keyrow { display:flex; gap:6px; }
  .home-setup-keyrow input { flex:1; min-width:0; }
  .home-setup-keyrow .btn { flex:none; min-height:34px; padding:6px 10px; }
  .home-setup-keyactions { display:flex; gap:8px; margin-top:9px; }
  .home-setup-keyactions .btn { min-height:34px; padding:7px 14px; }
  .home-setup-status { margin-top:9px; color:var(--muted); font-size:11.5px; line-height:1.45; }
  .home-setup-status:empty { display:none; }
  .home-setup-status.error { color:var(--err); }
  .home-samples { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:7px; margin:14px 4px 0; }
  .home-samples-label { color:var(--faint); font-size:10.5px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; margin-right:2px; }
  .home-sample { display:inline-flex; align-items:center; gap:5px; border:1px solid var(--border); border-radius:999px; background:var(--card2); color:var(--muted); font:inherit; font-size:12px; font-weight:500; padding:5px 12px; cursor:pointer; transition:border-color .15s ease,color .15s ease,background-color .15s ease,transform .12s ease; }
  .home-sample:hover { border-color:var(--border2); background:var(--hover); color:var(--text); transform:translateY(-1px); }
  .home-sample:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .home-sky .composer-topline { padding:0 6px 9px; gap:8px; }
  .home-project-label { display:none; }
  .home-attachment-policy { margin:0 10px 6px; color:var(--muted); font-size:11px; line-height:1.5; }
  .home-sky .composer-workspace { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 11px; border-radius:999px; border:1px solid var(--border); background:var(--card); color:var(--text); max-width:min(280px,100%); min-width:0; flex:0 1 auto; font-size:12px; font-weight:600; box-shadow:none; transition:border-color .15s, background-color .15s; }
  .home-sky .composer-workspace:hover { border-color:var(--border2); background:var(--hover); }
  .home-sky .composer-workspace svg { width:14px; height:14px; color:var(--accent); flex:none; }
  .home-sky .composer-workspace::after { content:'▾'; color:var(--muted); font-size:10px; margin-left:1px; }
  .home-proj-path-hint { min-width:0; flex:1 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11px var(--mono); color:var(--faint); }
  .home-sky .composer { width:100%; padding:12px 14px 10px; border:1px solid var(--border); border-radius:16px; background:transparent; box-shadow:none; transition:border-color .18s ease; }
  .home-sky .composer:focus-within { background:transparent; border-color:var(--border2); box-shadow:none; }
  .home-sky .composer textarea { min-height:68px; padding:6px 6px 8px; font-size:15px; line-height:1.52; background:transparent; }
  .home-sky .composer-bar { padding:4px 2px 0; gap:8px; align-items:center; }
  #view .home-sky .composer .send { display:inline-flex; align-items:center; justify-content:center; padding:0; width:34px; height:34px; border-radius:var(--radius-full, 9999px); flex:none; }
  #view .home-sky .composer .send:not(.stop):not(:disabled) { background:var(--dark)!important; color:var(--on-dark, var(--bg))!important; }
  .code-refine-btn { width:32px; height:32px; padding:0; justify-content:center; color:var(--muted); border:1px solid transparent; border-radius:8px; background:transparent; cursor:pointer; }
  .code-refine-btn:hover { background:var(--card); color:var(--text); }
  .code-refine-btn:disabled { opacity:.45; cursor:default; }
  .code-refine-btn svg { width:15px; height:15px; }
  #view .home-sky .composer .send:not(.stop):not(:disabled):hover { opacity:.88; }
  #view .home-sky .composer .send.stop { background:var(--err-dim)!important; color:var(--err)!important; border:1px solid var(--err-border)!important; }
  #view .home-sky .composer .send:disabled { background:var(--selected)!important; color:var(--faint)!important; }
  .home-sky .home-plus-menu { box-shadow:var(--shadow-float); }
  /* ── Projects Section Below Prompt Box ────────────────────────────────── */
  .home-projects-section { width:100%; display:flex; flex-direction:column; gap:14px; padding-top:24px; border-top:1px solid var(--border); }
  .home-projects-head { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .home-projects-head-left { display:flex; align-items:center; gap:12px; min-width:0; flex-wrap:wrap; }
  .home-projects-head h2 { margin:0; display:flex; align-items:center; }
  .home-projects-title-btn { display:inline-flex; align-items:center; gap:7px; padding:4px 6px; border-radius:8px; color:var(--text); font-size:13.5px; font-weight:600; letter-spacing:-.015em; }
  .home-projects-title-btn svg { width:15px; height:15px; color:var(--muted); flex:none; }
  .home-projects-count { display:inline-flex; align-items:center; justify-content:center; min-width:20px; height:20px; padding:0 6px; border-radius:999px; background:var(--card2); border:1px solid var(--border); color:var(--muted); font-size:11px; font-weight:600; }
  .home-projects-count:empty { display:none; }
  .home-projects-tabs { display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:10px; background:var(--card2); border:1px solid var(--border); }
  .home-filter-tab { display:inline-flex; align-items:center; justify-content:center; min-height:26px; padding:0 10px; border-radius:7px; border:0; background:transparent; color:var(--muted); font-size:11.5px; font-weight:550; cursor:pointer; transition:background-color .15s ease,color .15s ease; }
  .home-filter-tab:hover { color:var(--text); }
  .home-filter-tab[aria-pressed=true] { background:var(--card); color:var(--text); box-shadow:0 1px 2px rgba(0,0,0,.14); }
  .home-projects-head-right { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .home-projects-search { display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 10px; border:1px solid var(--border); border-radius:9px; background:var(--card2); color:var(--muted); width:176px; transition:border-color .15s ease,background-color .15s ease; }
  .home-projects-search:focus-within { border-color:var(--accent); background:var(--card); color:var(--text); }
  .home-projects-search svg { width:13px; height:13px; flex:none; color:var(--faint); }
  .home-projects-search input[type="search"] { flex:1; min-width:0; border:0!important; background:transparent!important; color:var(--text); font:inherit; font-size:12px; padding:0!important; min-height:24px!important; outline:none; box-shadow:none!important; }
  .home-action-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:32px; padding:0 11px; border:1px solid var(--border); border-radius:9px; background:var(--card); color:var(--text); font-size:12px; font-weight:550; cursor:pointer; white-space:nowrap; transition:border-color .15s ease,background-color .15s ease,transform .12s ease; }
  .home-action-btn:hover { border-color:var(--border2); background:var(--hover); }
  .home-action-btn:active { transform:scale(.97); }
  .home-action-btn svg { width:13px; height:13px; flex:none; color:var(--muted); }
  .home-action-btn.is-primary { background:var(--dark); border-color:var(--dark); color:var(--bg); font-weight:600; }
  .home-action-btn.is-primary:hover { opacity:.9; background:var(--dark); border-color:var(--dark); color:var(--bg); }
  .home-action-btn.is-primary svg { color:var(--bg); }
  /* Project Cards Grid — clean gallery cards: thumbnail + project name only */
  .home-project-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; align-items:start; }
  .home-project-card { position:relative; display:flex; flex-direction:column; min-width:0; padding:0; border:1px solid var(--border); border-radius:16px; background:var(--card); transition:border-color .16s ease,box-shadow .16s ease,transform .14s ease; overflow:hidden; }
  .home-project-card:hover { border-color:var(--border2); box-shadow:var(--shadow); transform:translateY(-2px); }
  .home-project-card.is-current { border-color:var(--accent); box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent), var(--shadow); }
  .home-project-card-hit { display:flex; flex-direction:column; width:100%; min-width:0; padding:0; border:0; background:transparent; color:var(--text); text-align:left; cursor:pointer; }
  .home-project-thumb { position:relative; display:block; width:100%; aspect-ratio:16 / 10; background:var(--card2); overflow:hidden; border-bottom:1px solid var(--border); }
  .home-project-thumb-img { display:block; width:100%; height:100%; object-fit:cover; object-position:top center; transition:transform .24s ease; }
  .home-project-card:hover .home-project-thumb-img { transform:scale(1.025); }
  .home-project-thumb-frame { position:absolute; inset:0; width:1280px; height:800px; border:0; pointer-events:none; transform-origin:top left; transform:scale(0.305); background:#fff; }
  .home-project-card-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:11px 14px; min-width:0; }
  .home-project-card-name { font-size:13.5px; font-weight:600; color:var(--text); letter-spacing:-.01em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1; }
  .home-project-card .home-project-options { position:absolute; top:8px; right:8px; z-index:3; display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border-radius:999px; background:rgba(15,17,22,.62)!important; backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); color:#f8fafc!important; opacity:0; transition:opacity .14s ease,background-color .14s ease; }
  .home-project-card:hover .home-project-options, .home-project-card:focus-within .home-project-options { opacity:1; }
  .home-project-card .home-project-options:hover { background:rgba(15,17,22,.85)!important; }
  @media(hover:none) { .home-project-card .home-project-options { opacity:.85; } }
  .home-project-card-top { display:flex; align-items:flex-start; gap:8px; min-width:0; }
  .home-project-card-open { display:flex; align-items:flex-start; gap:11px; flex:1; min-width:0; padding:0; border:0; background:transparent; color:var(--text); text-align:left; cursor:pointer; border-radius:10px; }
  .home-project-icon-tile { display:grid; place-items:center; width:34px; height:34px; border-radius:10px; border:1px solid var(--border); background:var(--card2); color:var(--muted); flex:none; transition:background-color .15s ease,border-color .15s ease,color .15s ease; }
  .home-project-icon-tile svg { width:16px; height:16px; }
  .home-project-card.is-current .home-project-icon-tile { background:color-mix(in srgb,var(--accent) 14%,var(--card)); border-color:color-mix(in srgb,var(--accent) 32%,var(--border)); color:var(--accent); }
  .home-project-card-controls { display:inline-flex; align-items:center; gap:2px; flex:none; margin-top:-2px; }
  .home-project-card .home-project-expand, .home-project-card .home-project-options { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border-radius:8px; color:var(--muted); flex:none; }
  .home-project-card .home-project-options { opacity:.55; transition:opacity .14s ease,background-color .14s ease,color .14s ease; }
  .home-project-card:hover .home-project-options, .home-project-card:focus-within .home-project-options { opacity:1; }
  .home-project-copy { display:grid; gap:3px; min-width:0; flex:1; }
  .home-project-title { display:flex; align-items:center; gap:6px; min-width:0; }
  .home-project-title strong { font-size:13.5px; font-weight:600; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; letter-spacing:-.01em; }
  .home-project-active-pill { flex:none; padding:1px 7px; border-radius:999px; background:color-mix(in srgb,var(--accent) 14%,transparent); color:var(--accent); font-size:10px; font-weight:650; letter-spacing:.01em; }
  .home-project-current { width:6px; height:6px; border-radius:50%; background:var(--accent); flex:none; }
  .home-project-pin { display:inline-flex; color:var(--muted); flex:none; }
  .home-project-pin svg { width:11px!important; height:11px!important; }
  .home-project-path { color:var(--faint); font:11px/1.35 var(--mono); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .home-project-card-meta { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; font-size:11.5px; color:var(--muted); }
  .home-project-stat { display:inline-flex; align-items:center; gap:5px; color:var(--muted); font-size:11.5px; }
  .home-project-badges { display:flex; flex-wrap:wrap; gap:4px; }
  .home-project-badges:empty { display:none; }
  .home-project-status { padding:2px 7px; border-radius:999px; font-size:10px; font-weight:600; line-height:1.35; background:var(--hover); color:var(--muted); }
  .home-project-status.attention { color:var(--evidence); background:var(--amber-bg); }
  .home-project-status.failed { color:var(--err); background:var(--err-dim); }
  .home-project-status.running { color:var(--accent); background:var(--run-dim); }
  /* Latest session quick-resume strip + expanded session list inside card */
  .home-project-latest { display:flex; align-items:center; gap:8px; width:100%; min-width:0; padding:7px 10px; border:1px solid var(--border); border-radius:10px; background:var(--card2); color:var(--muted); font-size:12px; text-align:left; cursor:pointer; transition:border-color .14s ease,background-color .14s ease,color .14s ease; }
  .home-project-latest:hover { border-color:var(--border2); background:var(--hover); color:var(--text); }
  .home-project-latest-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text); font-weight:500; }
  .home-project-latest small { flex:none; font-size:10.5px; color:var(--faint); }
  .home-project-chats { display:flex; flex-direction:column; gap:3px; padding-top:8px; border-top:1px solid var(--border); }
  .home-project-chats[hidden] { display:none; }
  .home-project-chat { display:flex; align-items:center; gap:8px; width:100%; min-height:30px; padding:5px 8px; font-size:12px; border-radius:9px; color:var(--muted); text-align:left; cursor:pointer; transition:background-color .14s ease,color .14s ease; }
  .home-project-chat:hover { background:var(--hover); color:var(--text); }
  .home-project-chat > span:not(.home-chat-dot) { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1; }
  .home-project-chat small { font-size:10px; color:var(--faint); flex:none; }
  .home-project-chat.is-active { background:var(--selected); color:var(--text); font-weight:600; box-shadow:inset 2.5px 0 0 var(--accent); }
  .home-chat-dot { display:block; width:6px; height:6px; border-radius:50%; background:var(--faint); flex:none; }
  .home-chat-dot.attention { background:var(--evidence); }
  .home-chat-dot.failed { background:var(--err); }
  .home-chat-dot.running { background:var(--accent); animation:homeDotPulse 1.6s ease-in-out infinite; }
  @keyframes homeDotPulse { 0%,100% { opacity:1; } 50% { opacity:.38; } }
  .home-project-chats p { margin:4px 6px; font-size:11.5px; color:var(--faint); }
  .home-project-more { display:inline-flex; align-items:center; justify-content:center; align-self:flex-start; font-size:11.5px; font-weight:550; color:var(--muted); padding:4px 8px; border-radius:7px; margin-top:2px; cursor:pointer; }
  .home-project-more:hover { color:var(--text); background:var(--hover); }
  .home-projects-footer { display:flex; align-items:center; justify-content:center; gap:8px; padding-top:2px; }
  .home-projects-footer[hidden] { display:none; }
  /* Compact sidebar project list (used inside active Run view) */
  .home-sidebar .home-project-list { display:grid; gap:2px; padding-top:4px; }
  .home-sidebar .home-project { display:flex; align-items:center; min-width:0; border-radius:10px; transition:background-color .14s ease; }
  .home-sidebar .home-project:hover { background:var(--hover); }
  .home-sidebar .home-project.is-current { background:var(--selected); color:var(--text); font-weight:600; box-shadow:inset 2.5px 0 0 var(--accent); }
  .home-sidebar .home-project-open { gap:8px; padding:6px 4px; flex:1; min-width:0; color:var(--text); border-radius:10px; }
  #view .home-sidebar .home-project-open:hover { background:transparent !important; }
  .home-sidebar .home-project-expand,.home-sidebar .home-project-options { width:24px; min-height:28px; padding:4px 2px; flex:none; justify-content:center; border-radius:8px; }
  .home-sidebar .home-project-options { opacity:.45; transition:opacity .14s ease; }
  .home-sidebar .home-project:hover .home-project-options, .home-sidebar .home-project:focus-within .home-project-options { opacity:1; }
  .home-sidebar .home-project-chats { margin-left:14px; padding:3px 0 6px 8px; border-top:0; border-left:1px solid var(--border); }
  .home-sidebar .home-project-title strong { font-size:12px; font-weight:550; }
  .home-sidebar .home-project-path { font-size:10px; }
  /* Project Dialog & Empty State */
  .home-project-dialog .box { width:min(420px,100%); }
  .home-project-dialog .bar,.home-project-dialog .foot { padding:16px 20px; }
  .home-project-dialog-body { padding:0 20px 12px; }
  .home-project-dialog-path { overflow-wrap:anywhere; font-size:11px; color:var(--muted); }
  .home-project-action-list { display:grid; gap:3px; margin-block:12px 20px; }
  .home-project-action-list button { padding:9px 10px; text-align:left; border-radius:8px; }
  .home-project-dialog label { display:block; font-size:12px; margin-bottom:8px; }
  .home-project-name-row { display:flex; gap:8px; }
  .home-project-name-row input { min-width:0; flex:1; border:1px solid var(--border2); border-radius:8px; padding:8px; background:var(--card); color:var(--text); }
  .home-project-dialog-note { font-size:11px; color:var(--muted); line-height:1.5; }
  .home-project-summary { font-size:12px; color:var(--muted); padding:8px 4px; margin:0; text-align:center; }
  .home-project-empty { display:flex; flex-direction:column; align-items:center; text-align:center; gap:6px; padding:28px 20px; border:1px dashed var(--border2); border-radius:16px; background:var(--card2); color:var(--muted); line-height:1.5; }
  .home-project-empty strong { display:block; color:var(--text); font-size:13.5px; font-weight:600; }
  .home-project-empty p { margin:0; font-size:12.5px; max-width:380px; }
  .home-project-empty-actions { display:flex; align-items:center; justify-content:center; gap:8px; flex-wrap:wrap; margin-top:8px; }
  /* Desktop docked Sessions sidebar + slim shortcut rail */
  @media(min-width:721px) {
    .home-menu-trigger { display:none; }
    .home-rail { position:fixed; inset:0 auto 0 0; z-index:52; width:56px; display:flex; flex-direction:column; align-items:center; padding:10px 0; gap:6px; background:var(--sidebar); }
    .home-rail-logo { width:34px; height:34px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; background:transparent; cursor:pointer; margin-bottom:4px; }
    .home-rail-logo img { width:28px; height:28px; border-radius:8px; object-fit:cover; display:block; }
    .home-rail button:not(.home-rail-logo):not(.cw-slim-credits) { display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--muted); cursor:pointer; transition:background-color .14s ease,color .14s ease,border-color .14s ease,transform .14s ease; }
    .home-rail button:not(.home-rail-logo):not(.cw-slim-credits):hover { background:var(--card); color:var(--text); }
    .home-rail button[aria-current="page"] { background:var(--elevated, var(--selected)); border-color:var(--border); color:var(--dark, var(--text)); }
    .home-rail button:active { transform:scale(.95); }
    .home-rail button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    .home-rail button svg { width:18px; height:18px; flex:none; }
    .home-rail #homeRailNew { background:var(--card)!important; border-color:var(--border)!important; color:var(--text)!important; margin:0 0 2px; }
    .home-rail #homeRailNew:hover { background:var(--elevated, var(--hover))!important; border-color:var(--border2)!important; }
    .home-rail #homeRailAvatar { width:28px !important; height:28px !important; border-radius:999px !important; background:var(--amber-avatar, #EAB308) !important; color:#111113 !important; font-size:12px; font-weight:700; border:0 !important; overflow:hidden; }
    .home-rail #homeRailAvatar:hover { filter:brightness(1.08); }
    .home-sidebar .home-sidebar-foot { display:none; }
    .home-rail-spacer { flex:1; }
    .home.home-sky { padding-left:calc(56px + 36px); }
    .home.home-sky::before { inset:8px 8px 8px 56px; box-shadow:none; }
    .run.run-chat.code-workspace { padding:8px 8px 8px 56px; }
    .home-sky .cw-page-nav, .run.code-workspace .cw-page-nav { left:calc(50% + 28px); }
    .home-sky[data-nav-open=true] { padding-left:calc(304px + 36px); }
    .home-sky[data-nav-open=true].home.home-sky::before { inset:8px 8px 8px 304px; }
    .home-sky[data-nav-open=true].run.run-chat.code-workspace { padding:8px 8px 8px 304px; }
    .home-sky[data-nav-open=true] .cw-page-nav { left:calc(50% + 152px); }
    .home-sky[data-nav-open=true] .home-nav-backdrop { display:none; }
    .home-sky[data-nav-open=true] .home-sidebar { inset:0 auto 0 56px; width:248px; border:0; border-radius:0; background:var(--sidebar); box-shadow:none; padding-top:2px; }
  }
  @media(min-width:721px) and (max-height:800px) {
    .home-main { gap:28px; }
    .home-hero-stage { gap:16px; padding-top:12px; }
    .home-sky .composer textarea { min-height:56px; }
  }
  @media(max-width:720px) {
    .home-rail { display:none!important; }
    .home.home-sky::before { inset:0; border-radius:0; border:0; box-shadow:none; }
    .run.run-chat.code-workspace { padding:0; }
    .run.run-chat.code-workspace > .run-main { border:0; border-radius:0; box-shadow:none; }
    .run.code-workspace .cw-page-nav, .home-sky .cw-page-nav { left:50%; top:calc(10px + env(safe-area-inset-top, 0px)); }
    .home.home-sky { padding:76px 16px 32px; }
    .home-main { gap:26px; }
    .home-hero-stage { padding-top:10px; gap:16px; }
    .home-sky .cw-top-nav { width:auto; max-width:calc(100vw - 104px); overflow-x:auto; scrollbar-width:none; }
    .home-sky .cw-top-nav::-webkit-scrollbar { display:none; width:0; height:0; }
    .home-menu-trigger { top:calc(10px + env(safe-area-inset-top, 0px)); left:8px; }
    .code-tools-toggle { top:calc(10px + env(safe-area-inset-top, 0px)); right:8px; }
    .home-sidebar { inset:0 auto 0 0; width:min(300px,86vw); max-height:100dvh; border-radius:0 20px 20px 0; border-left:0; border-top:0; border-bottom:0; }
    .home-proj-path-hint { display:none; }
    .home-projects-search { width:100%; flex:1 1 140px; }
  }
  @media(max-width:640px) {
    .home-project-grid { grid-template-columns:1fr; }
  }
  @media(max-width:480px) {
    .home.home-sky { padding:72px 14px 24px; }
    .home-sky .home-brand h1 { font-size:24px; }
    .home-sky .home-brand-copy { font-size:12.5px; }
    .home-sky .home-character,.home-sky .cw-char.home-character { width:46px; height:46px; }
    .home-sky .cw-top-nav { max-width:calc(100vw - 96px); gap:2px; padding:3px; }
    .home-sky .cw-top-nav button { padding:0 10px; min-height:32px; font-size:11.5px; gap:5px; }
    .home-sky .cw-top-nav button > span:not(.cw-chat-face) { display:inline!important; }
  }
  @media(max-height:600px) {
    .home.home-sky { justify-content:flex-start; padding-top:76px; padding-bottom:24px; }
  }
  .home > .home-cta { order: -1; width: min(540px, 100%); align-self: center; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .home-cta-btn { --cta-accent: var(--accent); display: flex; align-items: center; gap: 12px; min-width: 0; padding: 13px 15px; border: 1px solid var(--border); border-radius: 18px; background: var(--card2); color: var(--text); text-align: left; cursor: pointer; transition: background .18s ease, border-color .18s ease, transform .18s ease; }
  .home-cta-btn.team { --cta-accent: var(--run); }
  .home-cta-btn:hover { background: var(--hover); border-color: var(--cta-accent); transform: translateY(-2px); }
  .home-cta-btn:focus-visible { outline: 2px solid var(--cta-accent); outline-offset: 3px; }
  .home-cta-btn .cta-ico { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: 10px; background: color-mix(in srgb, var(--cta-accent) 10%, var(--card)); color: var(--cta-accent); }
  .home-cta-btn .cta-ico svg { width: 18px; height: 18px; }
  .home-cta-btn .cta-body { min-width: 0; flex: 1; }
  .home-cta-btn .cta-t { display: block; font-size: 13px; font-weight: 600; }
  .home-cta-btn .cta-d { display: block; font-size: 11px; color: var(--muted); margin-top: 3px; }
  .home-cta-btn .cta-arrow { font-size: 17px; color: var(--muted); }
  .home-brand-lockup { display: flex; flex-direction:column; justify-content: center; align-items: center; gap: 10px; }
  .home-character { width:96px; height:96px; object-fit:contain; animation:homeCharacterFloat 5s ease-in-out infinite; }
  .cw-char.home-character { width:96px; height:96px; animation:homeCharacterFloat 5s ease-in-out infinite; }
  @keyframes homeCharacterFloat { 0%,100% { transform:translateY(0); } 50% { transform:translateY(-5px); } }
  .home .home-brand-lockup h1 { width: auto; }
  .home-composer-wrap .composer { width:100%; }
  .home-blob { width: clamp(72px, 10vw, 108px); height: auto; flex: none; overflow: visible; }
  .home-blob-body { transform-origin: 60px 83px; animation: homeBlobBob 5s ease-in-out infinite; }
  .home-blob-eye { transform-box: fill-box; transform-origin: center; animation: homeBlobBlink 6s ease-in-out infinite; }
  .home-blob-eye.wink { animation-name: homeBlobWink; }
  .home-blob-tongue { transform-box: fill-box; transform-origin: center top; animation: homeBlobTongue 6s ease-in-out infinite; }
  .home-blob-shadow { transform-origin: 60px 108px; animation: homeBlobShadow 5s ease-in-out infinite; }
  @keyframes homeBlobBob { 0%,100% { transform: translateY(0) rotate(-5deg); } 45% { transform: translateY(-8px) rotate(5deg); } 65% { transform: translateY(-3px) rotate(0deg) scale(1.04,.96); } }
  @keyframes homeBlobBlink { 0%,44%,48%,100% { transform: scaleY(1); } 46% { transform: scaleY(.08); } }
  @keyframes homeBlobWink { 0%,18%,38%,44%,48%,100% { transform: scaleY(1); } 23%,33%,46% { transform: scaleY(.12); } }
  @keyframes homeBlobTongue { 0%,15%,40%,100% { transform: scaleY(.05); } 22%,33% { transform: scaleY(1); } }
  @keyframes homeBlobShadow { 0%,100% { transform: scaleX(1); opacity: .18; } 45% { transform: scaleX(.8); opacity: .1; } }
  @media (max-width: 480px) { .home > .home-cta { gap: 8px; } .home-cta-btn { padding: 11px; gap: 8px; } .home-cta-btn .cta-arrow { display: none; } .home-cta-btn .cta-d { font-size: 10px; } .home-brand-lockup { gap: 8px; } }
  @media (prefers-reduced-motion: reduce) { .home-character,.home-blob *,.home-chat-dot.running { animation: none !important; } .home-blob-tongue { transform: scaleY(.05); } }
`;
export const HOME_WORKSPACE_JS = PROJECT_PREFERENCES_JS + String.raw`
  function cwEnterWorkspace(kind,agentId,convId,threadId) { cwEnsure().homeAction={kind:kind,agentId:agentId,convId:convId||null,threadId:threadId||null};openCowork(); }
  function homeSelectedAgent() {
    var cw=cwEnsure(),agents=cw.agents||[];
    return agents.find(function(agent){return agent.id===cw.selectedAgentId;})||agents[0]||null;
  }
  function homeRenderSidebarAgentState() {
    var agent=homeSelectedAgent();
    var nav=$('cwCurrentChat');
    if(nav&&agent&&typeof cwAva==='function'){var face=nav.querySelector('.cw-chat-face');if(face)face.innerHTML=cwAva(agent);}
  }
  function homeRefreshSidebarProjects() {
    var target=$('homeProjectCards');
    if(target&&target._managed&&target._sessions)homeRenderProjects(target,target._managed,target._sessions);
  }
  function homeProjectKey(path) {
    var key=String(path||'').replace(/\\/g,'/').replace(/\/+$/,'');
    return /^[a-z]:\//i.test(key)||key.indexOf('//')===0?key.toLowerCase():key;
  }
  function homeSessionStamp(session){return String(session&&(session.updatedAt||session.finishedAt||session.startedAt)||'');}
  function homeRelativeTime(stamp) {
    if(!stamp)return '';
    var d=new Date(stamp),ms=d.getTime();
    if(!Number.isFinite(ms))return '';
    var diff=Date.now()-ms;
    if(diff<0)return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
    var min=Math.floor(diff/60000);
    if(min<1)return 'Just now';
    if(min<60)return min+'m ago';
    var hr=Math.floor(min/60);
    if(hr<24)return hr+'h ago';
    var days=Math.floor(hr/24);
    if(days===1)return 'Yesterday';
    if(days<7)return days+'d ago';
    return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
  }
  function homeSessionGroupBucket(run,stamp) {
    var st=homeRunStatus(run);
    if(st.kind==='running'||st.kind==='attention')return 'Active';
    if(!stamp)return 'Earlier';
    var d=new Date(stamp),ms=d.getTime();
    if(!Number.isFinite(ms))return 'Earlier';
    var now=new Date(),startToday=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
    if(ms>=startToday)return 'Today';
    if(ms>=startToday-86400000)return 'Yesterday';
    if(ms>=startToday-7*86400000)return 'Previous 7 days';
    return 'Earlier';
  }
  function homeBuildProjects(managed,sessions,activePath) {
    var projects=new Map(),activeKey=homeProjectKey(activePath);
    function add(path,name,meta) {
      var key=homeProjectKey(path);if(!key)return null;
      if(!projects.has(key))projects.set(key,{path:path,name:name||basename(path),sessions:[],current:key===activeKey});
      var entry=projects.get(key);
      if(meta&&typeof meta==='object'){
        if(meta.previewUrl&&!entry.previewUrl)entry.previewUrl=meta.previewUrl;
        if(meta.previewKind&&!entry.previewKind)entry.previewKind=meta.previewKind;
        if(meta.livePreviewUrl&&!entry.livePreviewUrl)entry.livePreviewUrl=meta.livePreviewUrl;
        if(meta.stackLabel&&!entry.stackLabel)entry.stackLabel=meta.stackLabel;
        if(meta.appTitle&&!entry.appTitle)entry.appTitle=meta.appTitle;
      }
      return entry;
    }
    managed.forEach(function(project){add(project.path,project.name,project);});
    Object.keys(homeWorkspaceState().projects).forEach(function(key){var pref=homeWorkspaceState().projects[key];if(pref&&typeof pref.path==='string')add(pref.path,pref.name);});
    add(activePath);
    sessions.forEach(function(session){
      var path=session.projectPath||((session.project===basename(activePath))?activePath:'');
      var project=add(path,session.project);if(project)project.sessions.push(session);
    });
    return Array.from(projects.values()).map(function(project){
      project.sessions.sort(function(a,b){return homeSessionStamp(b).localeCompare(homeSessionStamp(a));});
      project.latest=project.sessions[0]||null;project.preference=homeProjectPreference(project.path);project.name=homeProjectName(project.path,project.name);project.status=homeProjectStatus(project.sessions);return project;
    }).sort(function(a,b){return Number(!!b.preference.pinned)-Number(!!a.preference.pinned)||Number(b.current)-Number(a.current)||homeSessionStamp(b.latest).localeCompare(homeSessionStamp(a.latest))||a.name.localeCompare(b.name);});
  }
  function homeSidebarPath(sessions) {
    var sess=S.sessions&&S.sessions[S.active],run=sess&&(sess.session||sess),saved=(sessions||[]).find(function(item){return item.runId===S.active;});
    return (run&&run.projectPath)||(saved&&saved.projectPath)||effectiveProjectPath();
  }
  function homeSelectProject(project) {
    rememberModelSelection('',project.path);
    homeCaptureDrafts();homeActivateDraft(project.path);homeUpdateProject(project.path,{});
    S.settings.projectPath=project.path;S.lastProjectPath=project.path;persist();updateProjChip();renderSidebar();
    var picker=$('homeProj');if(picker){picker.querySelector('span').textContent=homeProjectName(project.path,project.name);picker.setAttribute('aria-label','Project '+homeProjectName(project.path,project.name));}
    var pathHint=$('homeProjPath');if(pathHint){pathHint.textContent=project.path||'';pathHint.title=project.path||'';}
  }
  function homeRunProjectLabel() {
    var path=homeSidebarPath(),name=homeProjectName(path),picker=$('runProject');
    if(picker){picker.querySelector('span').textContent=name;picker.setAttribute('aria-label','Project '+name);}
    return name;
  }
  function homeElapsedText(ms) {
    var sec=Math.max(0,Math.floor((Number(ms)||0)/1000)),m=Math.floor(sec/60),s=sec%60;
    if(m>=60){var h=Math.floor(m/60),rm=m%60;return h+'h'+(rm?' '+rm+'m':'');}
    return m>0?m+'m '+s+'s':s+'s';
  }
  function homeThreadStartedMs(run) {
    var raw=run&&(run.workingSince||run.startedAt),started=raw?Date.parse(raw):NaN;
    return Number.isFinite(started)?started:null;
  }
  function homeThreadState(run,nowMs) {
    run=run||{};
    var waiting=typeof waitingFor==='function'?waitingFor(run):(run.pendingQuestions?'your answer':null);
    if(waiting)return {kind:'attention',label:'Needs you',live:false,title:'Waiting for you — '+waiting};
    if(run.status==='running'){
      var started=homeThreadStartedMs(run);
      if(started)return {kind:'running',label:'Working for '+homeElapsedText((typeof nowMs==='number'?nowMs:Date.now())-started),live:true,startedAt:started,title:'Working'};
      return {kind:'running',label:'Working',live:false,title:'Working'};
    }
    if(run.pausedForDiscussion)return {kind:'attention',label:'Needs you',live:false,title:'Waiting for your reply'};
    if(run.status==='waiting_for_model')return {kind:'running',label:'Recovering',live:false,title:'Recovering the model connection'};
    if(run.status==='completed')return {kind:'idle',label:'Settled',live:false,title:'Settled'};
    if(run.status==='failed')return {kind:'failed',label:'Failed',live:false,title:'Failed'};
    if(run.status==='aborted'||run.status==='cancelled')return {kind:'idle',label:'Stopped',live:false,title:'Stopped by you'};
    if(run.status==='blocked'&&/interrupted by an application restart/i.test(String(run.error||'')))return {kind:'attention',label:'Needs you',live:false,title:'The app restarted and paused this task — send a message to continue'};
    if(['blocked','review'].includes(run.status))return {kind:'attention',label:run.status==='review'?'Needs review':'Needs you',live:false,title:run.status==='review'?'Needs review':'Needs you'};
    if(run.status==='stalled')return {kind:'attention',label:'Paused',live:false,title:'Paused'};
    return {kind:'idle',label:run.status==='aborted'?'Stopped':'Settled',live:false,title:run.status||'Settled'};
  }
  function homeRunStatus(run) {
    var state=homeThreadState(run);
    return {kind:state.kind,label:state.label};
  }
  function homeSessionStateHtml(run,className) {
    var state=homeThreadState(run);
    var attrs=' data-session-state="'+esc(state.kind)+'"'+(state.live?' data-session-live="1" data-session-started="'+esc(String(state.startedAt))+'"':'');
    return '<span class="'+(className||'home-session-state')+'"'+attrs+' title="'+esc(state.title||state.label)+'" aria-label="'+esc(state.label)+'">'+esc(state.label)+'</span>';
  }
  function homeStartSessionTicker() {
    if(typeof window==='undefined'||typeof document==='undefined'||window.__gituThreadTicker)return;
    window.__gituThreadTicker=setInterval(function(){
      if(document.hidden)return;
      var nodes=document.querySelectorAll('[data-session-live="1"][data-session-started]');
      for(var i=0;i<nodes.length;i++){
        var started=Number(nodes[i].getAttribute('data-session-started'))||0;
        if(!started)continue;
        var label='Working for '+homeElapsedText(Date.now()-started);
        if(nodes[i].textContent!==label){nodes[i].textContent=label;nodes[i].setAttribute('aria-label',label);}
      }
    },1000);
  }
  function homeProjectStatus(sessions) {
    var counts={attention:0,failed:0,running:0};sessions.forEach(function(run){var kind=homeRunStatus(run).kind;if(kind!=='idle')counts[kind]++;});
    return ['attention','failed','running'].filter(function(kind){return counts[kind];}).map(function(kind){return {kind:kind,count:counts[kind],label:kind==='attention'?'Needs attention':kind==='failed'?'Failed':'Running'};});
  }
  function homeProjectBadge(status) {return '<span class="home-project-status '+status.kind+'" title="'+status.count+' '+esc(status.label.toLowerCase())+'" aria-label="'+status.count+' '+esc(status.label.toLowerCase())+'">'+status.count+' '+(status.kind==='attention'?(status.count===1?'needs you':'need you'):esc(status.label.toLowerCase()))+'</span>';}
  function homeOpenProjectRun(project,run) {homeCloseNavigation();homeSelectProject(project);openRun(run.runId,{chatish:run.mode==='chat',mode:run.mode,projectPath:project.path});}
  function homeProjectDate(project) {
    var latest=project.latest,stamp=latest&&(latest.updatedAt||latest.finishedAt||latest.startedAt),date=stamp?new Date(stamp):null;
    return date&&Number.isFinite(date.getTime())?date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
  }
  function homeRenderSidebarSessions(sessions) {
    var target=$('homeSessionList'),count=$('homeSessionCount');
    if(!target)return;
    homeStartSessionTicker();
    var q=String(S.homeSidebarFilter||'').trim().toLowerCase();
    var runs=(sessions||[]).filter(function(run){
      if(q&&String((run&&run.goal)||'').toLowerCase().indexOf(q)<0&&String((run&&run.project)||'').toLowerCase().indexOf(q)<0&&String((run&&run.projectPath)||'').toLowerCase().indexOf(q)<0)return false;
      return true;
    }).slice().sort(function(a,b){return homeSessionStamp(b).localeCompare(homeSessionStamp(a));});
    if(count)count.textContent=runs.length?String(runs.length):'';
    // Automatic repair runs belong to the task that spawned them. Follow the
    // recoveryRunId chain and render it nested under its root task instead of
    // repeating near-identical top-level rows.
    var byRunId={};
    runs.forEach(function(run){if(run&&run.runId)byRunId[run.runId]=run;});
    var recoveryParent={},claimed={};
    runs.forEach(function(run){
      var next=run&&run.coworkTask&&run.coworkTask.recoveryRunId;
      while(next&&byRunId[next]&&!claimed[next]){
        claimed[next]=true;recoveryParent[next]=run.runId;
        next=byRunId[next].coworkTask&&byRunId[next].coworkTask.recoveryRunId;
      }
    });
    var recoveryChildren={};
    runs.forEach(function(run){var parent=recoveryParent[run.runId];if(parent)(recoveryChildren[parent]=recoveryChildren[parent]||[]).push(run);});
    function latestStamp(run){var stamp=homeSessionStamp(run);(recoveryChildren[run.runId]||[]).forEach(function(child){var childStamp=latestStamp(child);if(childStamp>stamp)stamp=childStamp;});return stamp;}
    var ordered=[];
    function addRun(run,depth,group){
      ordered.push({run:run,depth:depth,group:group});
      (recoveryChildren[run.runId]||[]).slice().sort(function(a,b){return homeSessionStamp(a).localeCompare(homeSessionStamp(b));}).forEach(function(child){addRun(child,depth+1,group);});
    }
    var roots=runs.filter(function(run){return !recoveryParent[run.runId];});
    var bucketOrder={Active:0,Today:1,Yesterday:2,'Previous 7 days':3,Earlier:4};
    roots.sort(function(a,b){
      var sa=latestStamp(a),sb=latestStamp(b);
      var ga=bucketOrder[homeSessionGroupBucket(a,sa)]||4,gb=bucketOrder[homeSessionGroupBucket(b,sb)]||4;
      if(ga!==gb)return ga-gb;
      return sb.localeCompare(sa);
    }).forEach(function(run){
      var stamp=latestStamp(run);
      addRun(run,0,homeSessionGroupBucket(run,stamp));
    });
    var lastGroup='',parts=[];
    ordered.forEach(function(entry){
      var run=entry.run,status=homeRunStatus(run),label=sessionTitle(run.goal)||'Untitled task';
      if(entry.depth===0&&entry.group!==lastGroup){
        lastGroup=entry.group;
        parts.push('<p class="home-session-group-label">'+esc(entry.group)+'</p>');
      }
      if(entry.depth>0){
        var repaired=String(run.goal||'').replace(/^Repair the failed coding task [\w-]+:\s*/,'').split('\n')[0];
        label='Repair '+entry.depth+' · '+(sessionTitle(repaired)||label);
      }
      var recovery=entry.depth>0?' is-recovery':'';
      var projName=run.projectPath?homeProjectName(run.projectPath,run.project):(run.project||'');
      var stateHtml=status.kind!=='idle'?homeSessionStateHtml(run,'home-session-meta-state '+status.kind):(homeRelativeTime(homeSessionStamp(run))?'<span class="home-session-meta-state idle">'+esc(homeRelativeTime(homeSessionStamp(run)))+'</span>':'');
      var metaHtml=entry.depth===0&&(projName||stateHtml)?'<span class="home-session-meta">'+(projName?'<span class="home-session-meta-proj">'+esc(projName)+'</span>':'')+(projName&&stateHtml?'<span class="home-session-meta-sep" aria-hidden="true">·</span>':'')+stateHtml+'</span>':'';
      parts.push('<div class="home-session-item'+recovery+'"><button type="button" class="home-session-row'+recovery+(S.active===run.runId?' is-active':'')+'" data-home-session="'+esc(run.runId)+'" aria-current="'+(S.active===run.runId)+'" title="'+esc(run.goal||'Untitled task')+' · '+esc(status.label)+'"><span class="home-chat-dot '+status.kind+'" aria-hidden="true"></span><span class="home-session-copy"><span class="home-session-label">'+esc(label)+'</span>'+metaHtml+'</span></button><button type="button" class="home-session-del" data-home-del-run="'+esc(run.runId)+'" aria-label="Delete session '+esc(label)+'" title="Delete session">&times;</button></div>');
    });
    var html=parts.length?parts.join(''):'<p class="home-session-empty">'+(q?'No matching sessions.':'No sessions yet. Start a task to see your history here.')+'</p>';
    if(target._markup===html)return;
    target._markup=html;target.innerHTML=html;
    target.querySelectorAll('[data-home-session]').forEach(function(button){
      button.onclick=function(){
        var run=byRunId[button.getAttribute('data-home-session')];
        if(!run)return;
        if(typeof window==='undefined'||window.innerWidth<=720)homeCloseNavigation();
        openRun(run.runId,{chatish:run.mode==='chat',mode:run.mode,projectPath:run.projectPath});
      };
    });
    target.querySelectorAll('[data-home-del-run]').forEach(function(button){
      button.onclick=function(event){
        event.stopPropagation();
        var id=button.getAttribute('data-home-del-run');
        if(button.dataset.confirmDelete!=='true'){button.dataset.confirmDelete='true';button.textContent='Delete?';setTimeout(function(){if(button.isConnected&&button.dataset.confirmDelete==='true'){button.dataset.confirmDelete='false';button.textContent='×';}},2500);return;}
        button.disabled=true;
        api('/api/runs/'+encodeURIComponent(id),{method:'DELETE'}).then(function(){
          if(S.active===id)openHome();
          else homeLoadProjects();
          if(typeof renderSidebar==='function')renderSidebar();
        }).catch(function(err){button.disabled=false;button.dataset.confirmDelete='false';button.textContent='×';if(typeof toast==='function')toast(err.message,true);});
      };
    });
  }
  function homeProjectsSectionHtml() {
    var archived=!!S.codeArchiveView;
    return '<section class="home-projects-section" id="homeProjectsSection" aria-labelledby="homeProjectsTitle">' +
      '<div class="home-projects-head">' +
        '<div class="home-projects-head-left">' +
          '<h2 id="homeProjectsTitle"><button type="button" class="home-projects-title-btn" id="homeProjectsNav" aria-label="Projects" title="Projects">'+cwIcon('folder')+'<span>Projects</span><span class="home-projects-count" id="homeProjectCount"></span></button></h2>' +
          '<div class="home-projects-tabs" role="group" aria-label="Project visibility">' +
            '<button type="button" class="home-filter-tab" id="homeActiveProjectsTab" aria-pressed="'+String(!archived)+'">Active</button>' +
            '<button type="button" class="home-filter-tab" id="homeArchivedProjects" aria-pressed="'+String(archived)+'">Archived</button>' +
          '</div>' +
        '</div>' +
        '<div class="home-projects-head-right">' +
          '<label class="home-projects-search" for="homeProjectSearch">'+cwIcon('search')+'<input type="search" id="homeProjectSearch" autocomplete="off" placeholder="Filter projects…" aria-label="Filter projects"></label>' +
          '<button type="button" class="home-action-btn" id="homeLocalProject" aria-label="Add local folder" title="Open an existing local folder">'+cwIcon('folder')+'<span>Local folder</span></button>' +
          '<button type="button" class="home-action-btn is-primary" id="homeNewProject" aria-label="New project" title="Create a new project">'+cwIcon('plus')+'<span>New project</span></button>' +
        '</div>' +
      '</div>' +
      '<div id="homeProjectCards"><p class="home-project-summary" role="status">Loading projects…</p></div>' +
      '<div class="home-projects-footer" id="homeProjectsFooter"><button type="button" class="home-action-btn" id="homeViewProjects">View all projects</button></div>' +
    '</section>';
  }
  function homeRenderProjects(target,managed,sessions) {
    if(!target.isConnected)return;
    homeRenderSidebarSessions(sessions);
    var inSidebar=Boolean(target.closest&&target.closest('.home-sidebar'));
    var all=homeBuildProjects(managed,sessions,homeSidebarPath(sessions)),archived=!!S.codeArchiveView;
    var q=String(inSidebar?(S.homeSidebarFilter||''):(S.homeProjectFilter||'')).trim().toLowerCase();
    var visible=all.filter(function(project){
      var inView=archived?!!(project.preference.archived||project.preference.hidden):!(project.preference.archived||project.preference.hidden);
      if(!inView)return false;
      if(!q)return true;
      return String(project.name||'').toLowerCase().indexOf(q)>=0||String(project.path||'').toLowerCase().indexOf(q)>=0||(project.sessions||[]).some(function(s){return String(s.goal||'').toLowerCase().indexOf(q)>=0;});
    });
    var countEl=$('homeProjectCount');
    if(countEl)countEl.textContent=visible.length?String(visible.length):'';
    var activeTab=$('homeActiveProjectsTab'),archTab=$('homeArchivedProjects');
    if(activeTab)activeTab.setAttribute('aria-pressed',String(!archived));
    if(archTab)archTab.setAttribute('aria-pressed',String(archived));
    var pinned=visible.filter(function(project){return project.preference.pinned;}),recent=visible.filter(function(project){return !project.preference.pinned;});
    var defaultLimit=inSidebar?4:6;
    var projects=(archived||S.codeShowAllProjects||q)?visible:pinned.concat(recent.slice(0,defaultLimit));
    var hasMore=!archived&&!q&&visible.length>projects.length;
    var viewAllBtn=$('homeViewProjects');
    if(viewAllBtn){
      viewAllBtn.setAttribute('aria-pressed',String(!!S.codeShowAllProjects));
      viewAllBtn.textContent=S.codeShowAllProjects?'Show fewer projects':'View all projects'+(visible.length>defaultLimit?' ('+visible.length+')':'');
    }
    var footerEl=$('homeProjectsFooter');
    if(footerEl)footerEl.hidden=!(hasMore||S.codeShowAllProjects);
    var focused=typeof document!=='undefined'&&document.activeElement,focusKey=focused&&target.contains&&target.contains(focused)?focused.getAttribute('data-home-focus'):null;
    var html='';
    if(projects.length){
      if(inSidebar){
        html='<div class="home-project-list">'+projects.map(function(project,index){
          var pref=project.preference,expanded=pref.expanded===undefined?project.current:!!pref.expanded,current=project.current,groupId='homeProjectChats-'+index;
          var chatRows=expanded?project.sessions.slice(0,pref.moreChats?project.sessions.length:6).map(function(run,runIndex){var status=homeRunStatus(run);return '<button type="button" class="home-project-chat'+(S.active===run.runId?' is-active':'')+'" data-home-chat="'+index+':'+runIndex+'" data-home-focus="chat:'+esc(run.runId)+'" aria-current="'+(S.active===run.runId)+'" title="'+esc(run.goal||'Untitled chat')+' · '+esc(status.label)+'"><span class="home-chat-dot '+status.kind+'" aria-hidden="true"></span><span>'+esc(sessionTitle(run.goal)||'Untitled chat')+'</span><small>'+esc(status.label)+'</small></button>';}).join(''):'';
          return '<article class="home-project-group"><div class="home-project'+(current?' is-current':'')+'"><button type="button" class="home-project-expand" data-home-expand="'+index+'" data-home-focus="expand:'+esc(project.path)+'" aria-label="'+(expanded?'Collapse':'Expand')+' chats for '+esc(project.name)+'" aria-expanded="'+expanded+'" aria-controls="'+groupId+'">'+icon(expanded?'chevDown':'chevRight')+'</button><button type="button" class="home-project-open" data-home-project="'+index+'" data-home-focus="select:'+esc(project.path)+'" aria-current="'+current+'" title="'+esc(project.path)+'" aria-label="Select project '+esc(project.name)+'"><span class="home-project-copy"><span class="home-project-title"><strong>'+esc(project.name)+'</strong>'+(pref.pinned?'<span class="home-project-pin" title="Pinned" aria-label="Pinned">'+icon('pin')+'</span>':'')+(current?'<span class="home-project-current" aria-label="Selected"></span>':'')+'</span><span class="home-project-path">'+esc(project.path)+'</span><span class="home-project-badges">'+project.status.map(homeProjectBadge).join('')+'</span></span></button><button type="button" class="home-project-options" data-home-options="'+index+'" data-home-focus="options:'+esc(project.path)+'" aria-label="Actions for '+esc(project.name)+'" title="Project actions">'+icon('more')+'</button></div><div class="home-project-chats" id="'+groupId+'"'+(expanded?'':' hidden')+'>'+chatRows+(expanded&&!project.sessions.length?'<p>No chats yet.</p>':'')+(expanded&&project.sessions.length>6?'<button type="button" class="home-project-more" data-home-more="'+index+'" data-home-focus="more:'+esc(project.path)+'">'+(pref.moreChats?'Show fewer chats':'Show all '+project.sessions.length+' chats')+'</button>':'')+'</div></article>';
        }).join('')+'</div>';
      } else {
        html='<div class="home-project-grid">'+projects.map(function(project,index){
          var current=project.current;
          var thumbUrl=project.previewUrl||('/api/projects/thumbnail?path='+encodeURIComponent(project.path));
          var thumbInner=project.previewKind==='html'&&project.livePreviewUrl
            ? '<img class="home-project-thumb-img" src="'+esc(thumbUrl)+'" loading="lazy" alt="'+esc(project.name)+' preview" />'+
              '<iframe class="home-project-thumb-frame" src="'+esc(project.livePreviewUrl)+'" sandbox="" loading="lazy" tabindex="-1" aria-hidden="true"></iframe>'
            : '<img class="home-project-thumb-img" src="'+esc(thumbUrl)+'" loading="lazy" alt="'+esc(project.name)+' preview" />';
          return '<article class="home-project-card'+(current?' is-current':'')+'">'+
            '<button type="button" class="home-project-card-hit" data-home-project="'+index+'" data-home-focus="select:'+esc(project.path)+'" aria-current="'+current+'" title="'+esc(project.path)+'" aria-label="Select project '+esc(project.name)+'">'+
              '<span class="home-project-thumb">'+thumbInner+'</span>'+
              '<span class="home-project-card-foot"><strong class="home-project-card-name">'+esc(project.name)+'</strong></span>'+
            '</button>'+
            '<button type="button" class="home-project-options" data-home-options="'+index+'" data-home-focus="options:'+esc(project.path)+'" aria-label="Actions for '+esc(project.name)+'" title="Project actions">'+icon('more')+'</button>'+
          '</article>';
        }).join('')+'</div>';
      }
    } else {
      html='<div class="home-project-empty"><strong>'+(archived?'No archived or hidden projects':q?'No matching projects':'A space for your next idea')+'</strong><p>'+(archived?'Archived projects can be restored here.':q?'Try a different filter or add a new project.':'Create a project or open a folder to keep your work and conversations together.')+'</p>'+(!archived?'<div class="home-project-empty-actions"><button type="button" class="home-action-btn" data-home-local-project>'+cwIcon('folder')+'<span>Add local folder</span></button><button type="button" class="home-action-btn is-primary" data-home-new-project>'+cwIcon('plus')+'<span>New project</span></button></div>':'')+'</div>';
    }
    target._projects=projects;target._managed=managed;target._sessions=sessions;
    if(target._markup===html)return;target._markup=html;target.innerHTML=html;
    function project(button,key){return target._projects[Number(button.dataset[key])];}
    function refresh(){homeRenderProjects(target,target._managed,target._sessions);}
    target.querySelectorAll('[data-home-local-project]').forEach(function(button){button.onclick=function(){
      homeCloseNavigation();if(typeof newProject==='function')newProject('local');
    };});
    target.querySelectorAll('[data-home-new-project]').forEach(function(button){button.onclick=function(){
      homeCloseNavigation();if(typeof newProject==='function')newProject('new');
    };});
    target.querySelectorAll('[data-home-project]').forEach(function(button){button.onclick=function(){
      if(inSidebar||typeof window==='undefined'||window.innerWidth<=720)homeCloseNavigation();
      homeSelectProject(project(button,'homeProject'));
      if(S.active!=='home'){openHome();return;}
      refresh();var input=$('goal');if(input)input.focus({preventScroll:true});
    };});
    target.querySelectorAll('[data-home-expand]').forEach(function(button){button.onclick=function(){var p=project(button,'homeExpand');homeUpdateProject(p.path,{expanded:button.getAttribute('aria-expanded')!=='true'});refresh();};});
    target.querySelectorAll('[data-home-more]').forEach(function(button){button.onclick=function(){var p=project(button,'homeMore');homeUpdateProject(p.path,{moreChats:!homeProjectPreference(p.path).moreChats});refresh();};});
    target.querySelectorAll('[data-home-chat]').forEach(function(button){button.onclick=function(){var pair=button.dataset.homeChat.split(':'),p=target._projects[Number(pair[0])];homeOpenProjectRun(p,p.sessions[Number(pair[1])]);};});
    target.querySelectorAll('[data-home-options]').forEach(function(button){button.onclick=function(){homeProjectActions(project(button,'homeOptions'),button);};});
    if(focusKey)target.querySelectorAll('[data-home-focus]').forEach(function(button){if(button.getAttribute('data-home-focus')===focusKey)button.focus({preventScroll:true});});
  }
  function homeProjectActions(project,opener) {
    if(typeof window==='undefined'||window.innerWidth<=720)homeCloseNavigation();
    var modal=document.createElement('div');modal.className='modal home-project-dialog';
    var pref=homeProjectPreference(project.path),inactive=!!(pref.archived||pref.hidden);
    modal.innerHTML='<div class="box" role="dialog" aria-modal="true" aria-labelledby="homeProjectActionsTitle" tabindex="-1"><div class="bar"><strong id="homeProjectActionsTitle">'+esc(project.name)+'</strong></div><div class="home-project-dialog-body"><p class="home-project-dialog-path">'+esc(project.path)+'</p><div class="home-project-action-list"><button type="button" data-project-action="pin">'+(pref.pinned?'Unpin project':'Pin project')+'</button><button type="button" data-project-action="folder">Open folder</button>'+(project.latest?'<button type="button" data-project-action="continue">Continue latest session</button>':'')+'<button type="button" data-project-action="'+(inactive?'restore':'archive')+'">'+(inactive?'Restore project':'Archive project')+'</button>'+(!inactive?'<button type="button" data-project-action="hide">Hide project</button>':'')+'</div><form id="homeRenameProject"><label for="homeProjectName">Project display name</label><div class="home-project-name-row"><input id="homeProjectName" maxlength="120" required value="'+esc(project.name)+'"><button type="submit" class="btn">Save name</button></div></form><p class="home-project-dialog-note">Names and visibility are saved on this device. Files and session history are preserved.</p><p id="homeProjectActionStatus" role="status"></p></div><div class="foot"><button type="button" class="btn" data-cancel>Close</button></div></div>';
    document.body.appendChild(modal);
    function close(){modal.remove();if(opener&&opener.isConnected&&opener.getClientRects().length)opener.focus({preventScroll:true});else if($('homeMenu')&&$('homeMenu').getClientRects().length)$('homeMenu').focus();}
    function refresh(){var target=$('homeProjectCards');if(target)homeRenderProjects(target,target._managed||[],target._sessions||[]);}
    modal.querySelector('[data-cancel]').onclick=close;modal.onclick=function(event){if(event.target===modal)close();};
    modal.addEventListener('keydown',function(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}if(event.key==='Tab'){var items=Array.from(modal.querySelectorAll('button,input')),first=items[0],last=items[items.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
    modal.querySelectorAll('[data-project-action]').forEach(function(button){button.onclick=async function(){var action=button.dataset.projectAction;
      if(action==='folder'){try{if(window.gituDesktop&&window.gituDesktop.openProjectFolder){var result=await window.gituDesktop.openProjectFolder(project.path);if(!result||!result.ok)throw new Error(result&&result.error||'Could not open this folder.');close();}else{close();openFolderBrowser('inspect',project.path);}}catch(error){modal.querySelector('[role=status]').textContent=error.message;}return;}
      if(action==='continue'){close();homeOpenProjectRun(project,project.latest);return;}
      homeUpdateProject(project.path,action==='pin'?{pinned:!pref.pinned}:action==='restore'?{archived:false,hidden:false}:action==='archive'?{archived:true,pinned:false}:{hidden:true,pinned:false});close();refresh();
    };});
    modal.querySelector('form').onsubmit=function(event){event.preventDefault();var name=modal.querySelector('input').value.trim();if(!name)return;homeUpdateProject(project.path,{name:name});var label=$('homeProj');if(label&&homeProjectKey(effectiveProjectPath())===homeProjectKey(project.path)){label.querySelector('span').textContent=name;label.setAttribute('aria-label','Project '+name);}close();refresh();};
    modal.querySelector('[data-project-action]').focus();
  }
  function homeNavigationHtml(agent) {
    var inRun=S.active!=='home'&&S.active!=='cowork';
    var credTxt=(S&&S.railCreditsLabel)||'—';
    var profileInfo=typeof cwProfileInitials==='function'?cwProfileInitials():{label:'P',name:'Pikpam'};
    return '<aside class="home-rail" id="homeRail" aria-label="Primary workspace navigation">' +
        '<button type="button" class="home-rail-logo" id="homeRailToggle" aria-label="Toggle sidebar" title="Toggle sidebar"><img src="/brand/agent-gitu-icon.png" alt="Pikpam"></button>' +
        '<button type="button" id="homeRailCowork" aria-label="AI Agents" title="AI Agents">'+cwIcon('chat')+'</button>' +
        '<button type="button" id="homeRailSessions" aria-current="page" aria-label="Coding Agent" title="Coding Agent">'+cwIcon('terminal')+'</button>' +
        '<button type="button" id="homeRailScheduled" aria-label="Schedule" title="Schedule">'+cwIcon('calendar')+'</button>' +
        '<button type="button" id="homeRailMail" aria-label="Mail" title="Mail">'+cwIcon('mail')+'</button>' +
        '<button type="button" id="homeRailProjects" aria-label="Projects" title="Projects">'+cwIcon('folder')+'</button>' +
        '<button type="button" id="homeRailInbox" aria-label="Shared Inbox" title="Shared Inbox">'+cwIcon('users')+'</button>' +
        '<button type="button" id="homeRailBrowser" aria-label="Browser" title="Browser">'+icon('globe')+'</button>' +
        '<button type="button" id="homeRailGit" aria-label="Git" title="Git">'+icon('branch')+'</button>' +
        (inRun?'<button type="button" id="homeRailDetails" aria-label="Task details" title="Task details">'+icon('layers')+'</button>':'') +
        '<button type="button" id="homeRailSkills" aria-label="Skills" title="Skills">'+icon('bolt')+'</button>' +
        '<button type="button" id="homeRailNew" aria-label="'+(inRun?'New session':'New task')+'" title="'+(inRun?'New session':'New task')+'" hidden>'+cwIcon('plus')+'</button>' +
        '<span class="home-rail-spacer" aria-hidden="true"></span>' +
        '<button type="button" class="cw-slim-credits" id="homeRailUsage" title="Usage &amp; credits" aria-label="Usage and credits"><span class="cw-slim-credits-ring"><span class="cw-slim-credits-dot"></span></span><span class="cw-slim-credits-val" id="homeRailCreditsVal">'+esc(credTxt)+'</span></button>' +
        (typeof themeToggleHtml==='function'?themeToggleHtml():'') +
        '<button type="button" id="homeRailSettings" aria-label="Settings" title="Settings">'+cwIcon('sliders')+'</button>' +
        '<button type="button" id="homeRailAvatar" aria-label="'+esc(profileInfo.name)+' profile" title="'+esc(profileInfo.name)+' · Profile">'+esc(profileInfo.label)+'</button>' +
      '</aside>' +
      '<button type="button" class="home-menu-trigger" id="homeMenu" aria-label="Sessions" title="Sessions" aria-expanded="false" aria-controls="homeSidebar">'+cwIcon('chat')+'</button>' +
      '<div class="home-nav-backdrop" id="homeNavBackdrop" aria-hidden="true"></div>' +
      '<aside class="home-sidebar" id="homeSidebar" aria-label="Sessions navigation">' +
        '<div class="home-sidebar-brand"><img src="/brand/agent-gitu-icon.png" alt=""><div class="home-sidebar-brand-copy"><span class="home-sidebar-brand-title">Coding Agent</span><span class="home-sidebar-brand-sub">Pikpam</span></div><button type="button" id="homeCollapse" aria-label="Collapse sidebar" title="Collapse sidebar">'+cwIcon('panel')+'</button></div>' +
        '<div class="home-sidebar-top">' +
          '<button type="button" class="home-sidebar-new" id="homeNewChat">'+cwIcon('plus')+'<span>New Conversation</span></button>' +
          '<label class="home-sidebar-search" for="homeSidebarSearch">'+cwIcon('search')+'<input type="search" id="homeSidebarSearch" autocomplete="off" placeholder="Search sessions…" aria-label="Search sessions"></label>' +
        '</div>' +
        '<div class="home-sidebar-body">' +
          '<details class="home-session-dd" id="homeSessionsDropdown" open><summary id="cwSessionsBtn" aria-label="Sessions" title="Sessions">'+cwIcon('chat')+'<span>Sessions</span><span class="home-session-count" id="homeSessionCount"></span></summary><div class="home-session-list" id="homeSessionList"><p class="home-session-empty">Loading sessions…</p></div></details>' +
          (inRun
            ? '<div class="home-sidebar-scroll"><details class="home-sidebar-projects-dd" id="homeSidebarProjectsDd"><summary>'+cwIcon('folder')+'<span>Projects</span></summary><div id="homeProjectCards"><p class="home-project-summary" role="status">Loading projects…</p></div></details></div>'
            : '') +
          '<div class="home-sidebar-tools"><nav aria-label="Code workspace">' +
            (inRun?'<button type="button" id="homeTaskDetailsBtn" aria-label="Task details" title="Plan, approvals, verification, and progress">'+icon('layers')+'<span>Task details</span></button>':'') +
            '<button type="button" id="homeBrowserBtn" aria-label="Browser" title="Browse websites with the main agent">'+icon('globe')+'<span>Browser</span></button>' +
            '<button type="button" id="homeGitBtn" aria-label="Git" title="Review changes, branches, and commits">'+icon('branch')+'<span>Git</span></button>' +
            '<button type="button" id="homeSkillsBtn" aria-label="Skills" title="Reusable agent skills">'+icon('bolt')+'<span>Skills</span></button>' +
            '<button type="button" id="homeScheduledBtn" aria-label="Scheduled" title="Scheduled tasks and reminders">'+icon('clock')+'<span>Scheduled</span></button>' +
          '</nav></div>' +
        '</div>' +
        '<div class="home-sidebar-foot"><button type="button" id="homeSettings" aria-label="Settings" title="Settings">'+icon('gear')+'<span>Settings</span></button></div>' +
      '</aside>' +
      '<div class="cw-page-nav"><nav class="cw-top-nav" aria-label="App modes">' +
        '<button type="button" id="cwCurrentChat" aria-label="Cowork mode" title="Cowork mode" aria-pressed="false"><span class="cw-chat-face" aria-hidden="true">'+(agent?cwAva(agent):'<span class="cw-ava">' + characterHtml('orb', '#60a5fa') + '</span>')+'</span><span>Cowork</span></button>' +
        '<button type="button" id="cwHomeBtn" aria-label="Code mode" title="Code mode" aria-pressed="true">'+cwIcon('home')+'<span>Code</span></button>' +
        '<button type="button" id="cwInboxBtn" aria-label="Inbox mode" title="Collaborative Inbox" aria-pressed="false">'+cwIcon('users')+'<span>Inbox</span></button>' +
      '</nav></div>' +
      '<button type="button" class="code-tools-toggle" id="codeToolsBtn" aria-label="Tools and activities" title="Tools and activities" popovertarget="codeToolsMenu">'+cwIcon('dots')+'</button>' +
      '<div class="cw-message-menu cw-tools-menu" id="codeToolsMenu" popover="auto" aria-label="Code workspace tools">' +
        (inRun?'<button type="button" class="cw-tool-item" id="codeNewTaskMenuBtn">'+icon('pencil')+'<span>New session</span></button>':'') +
        (inRun?'<button type="button" class="cw-tool-item" id="mainChatDetails">'+icon('layers')+'<span>Task details</span></button><button type="button" class="cw-tool-item" id="codeFilesMenuBtn">'+icon('folder')+'<span>Files &amp; details</span></button>':'') +
        '<button type="button" class="cw-tool-item" id="codeBrowserMenuBtn">'+icon('globe')+'<span>Browser</span></button>' +
        '<button type="button" class="cw-tool-item" id="codeGitMenuBtn">'+icon('branch')+'<span>Git</span></button>' +
        '<button type="button" class="cw-tool-item" id="codeConnectionsMenuBtn">'+cwIcon('link')+'<span>Connections</span></button>' +
        '<button type="button" class="cw-tool-item" id="codeSkillsMenuBtn">'+icon('bolt')+'<span>Skills</span></button>' +
        '<button type="button" class="cw-tool-item" id="codeScheduledMenuBtn">'+icon('clock')+'<span>Scheduled</span></button>' +
        '<button type="button" class="cw-tool-item" id="codeSettingsMenuBtn">'+cwIcon('sliders')+'<span>Settings</span></button>' +
      '</div>';
  }
  function homeNavigationPreference() {
    var stored=homeWorkspaceState().navOpen;
    if(stored==='open')return true;
    if(stored==='closed')return false;
    return typeof window!=='undefined'&&window.innerWidth>=900;
  }
  function homeSetNavigation(open,remember) {
    var menu=$('homeMenu'),railToggle=$('homeRailToggle'),root=(menu&&menu.closest('.home-sky'))||(railToggle&&railToggle.closest('.home-sky'));
    if(!root)return;
    root.dataset.navOpen=String(open);
    if(menu){menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Close sessions':'Sessions');}
    if(railToggle){railToggle.setAttribute('aria-expanded',String(open));railToggle.setAttribute('aria-label',open?'Collapse sidebar':'Expand sessions sidebar');}
    if(remember){homeWorkspaceState().navOpen=open?'open':'closed';persist();}
  }
  function homeCloseNavigation() { homeSetNavigation(false,false); }
  function homeBindNavigation() {
    var root=document.querySelector('.home-sky'),menu=$('homeMenu');
    var collapse=$('homeCollapse'),isHomeCanvas=Boolean(root&&root.classList.contains('home'));
    function close(){if(typeof window==='undefined'||window.innerWidth<=720)homeCloseNavigation();}
    homeSetNavigation(isHomeCanvas?homeNavigationPreference():false,false);
    if(collapse)collapse.onclick=function(){homeSetNavigation(false,true);if($('homeRailToggle')&&$('homeRailToggle').offsetParent)$('homeRailToggle').focus();else if(menu&&menu.focus)menu.focus();};
    function toggleNav(){var open=root.dataset.navOpen!=='true';homeSetNavigation(open,true);if(open&&$('homeSidebarSearch'))$('homeSidebarSearch').focus();}
    if(menu)menu.onclick=toggleNav;
    if($('homeRailToggle'))$('homeRailToggle').onclick=toggleNav;
    if($('homeRailCowork'))$('homeRailCowork').onclick=function(){homeCaptureDrafts();cwEnterWorkspace('chat',cwEnsure().selectedAgentId);};
    if($('homeRailMail'))$('homeRailMail').onclick=function(){homeCaptureDrafts();if(typeof cwOpenConnections==='function')cwOpenConnections();else openSettings('connections');};
    if($('homeRailInbox'))$('homeRailInbox').onclick=function(){homeCaptureDrafts();if(window.__gituAstryx&&typeof window.__gituAstryx.openInbox==='function')window.__gituAstryx.openInbox();else window.location.assign('/inbox');};
    if($('homeRailUsage'))$('homeRailUsage').onclick=function(){homeCaptureDrafts();openSettings('usage');};
    if($('homeRailAvatar'))$('homeRailAvatar').onclick=function(){homeCaptureDrafts();var a=cwProfileAgent()||cwEnsure().agents[0];if(a)cwEnterWorkspace('profile',a.id);else openSettings('overview');};
    if(typeof cwLoadRailCredits==='function')cwLoadRailCredits();
    if($('homeRailNew'))$('homeRailNew').onclick=function(){if($('homeNewChat'))$('homeNewChat').click();else if($('homeNewProject'))$('homeNewProject').click();};
    if($('homeRailSessions'))$('homeRailSessions').onclick=function(){homeSetNavigation(true,true);if($('homeSessionsDropdown'))$('homeSessionsDropdown').open=true;if($('homeSidebarSearch'))$('homeSidebarSearch').focus();};
    if($('homeRailProjects'))$('homeRailProjects').onclick=function(){
      var sec=$('homeProjectsSection');
      if(sec&&sec.scrollIntoView){sec.scrollIntoView({behavior:'smooth',block:'start'});return;}
      homeSetNavigation(true,true);
      var dd=$('homeSidebarProjectsDd');if(dd)dd.open=true;
      var p=$('homeProjectCards');if(p&&p.scrollIntoView)p.scrollIntoView({behavior:'smooth',block:'nearest'});
    };
    if($('homeRailBrowser'))$('homeRailBrowser').onclick=function(){if($('homeBrowserBtn'))$('homeBrowserBtn').click();};
    if($('homeRailGit'))$('homeRailGit').onclick=function(){if($('homeGitBtn'))$('homeGitBtn').click();};
    if($('homeRailDetails'))$('homeRailDetails').onclick=function(){if($('homeTaskDetailsBtn'))$('homeTaskDetailsBtn').click();};
    if($('homeRailSkills'))$('homeRailSkills').onclick=function(){if($('homeSkillsBtn'))$('homeSkillsBtn').click();};
    if($('homeRailScheduled'))$('homeRailScheduled').onclick=function(){if($('homeScheduledBtn'))$('homeScheduledBtn').click();};
    if($('homeRailSettings'))$('homeRailSettings').onclick=function(){if($('homeSettings'))$('homeSettings').click();};
    $('homeNavBackdrop').onclick=function(){homeSetNavigation(false,isHomeCanvas);};
    homeStartSessionTicker();
    root.addEventListener('keydown',function(event){if(root.dataset.navOpen==='true'&&event.key==='Escape'){event.preventDefault();homeSetNavigation(false,isHomeCanvas);if(menu&&menu.offsetParent)menu.focus();}});
    var codeToolsBtn=$('codeToolsBtn'),codeToolsMenu=$('codeToolsMenu');
    if(codeToolsBtn&&codeToolsMenu){
      codeToolsBtn.onclick=function(){
        var rect=codeToolsBtn.getBoundingClientRect();
        codeToolsMenu.style.left='auto';
        codeToolsMenu.style.right=Math.max(12,Math.round(window.innerWidth-rect.right))+'px';
        codeToolsMenu.style.top=Math.round(rect.bottom+8)+'px';
        codeToolsMenu.style.bottom='auto';
      };
      codeToolsMenu.addEventListener('click',function(e){
        var item=e.target&&e.target.closest&&e.target.closest('button');
        if(item&&typeof codeToolsMenu.hidePopover==='function'){try{codeToolsMenu.hidePopover();}catch(err){}}
      });
    }
    var toggleAllProjects=function(){
      S.codeShowAllProjects=!S.codeShowAllProjects;
      var target=$('homeProjectCards');if(target)homeRenderProjects(target,target._managed||[],target._sessions||[]);
    };
    if($('homeProjectsNav'))$('homeProjectsNav').onclick=toggleAllProjects;
    var openInboxMode=function(){homeCaptureDrafts();close();if(window.__gituAstryx&&typeof window.__gituAstryx.openInbox==='function')window.__gituAstryx.openInbox();else window.location.assign('/inbox');};
    if($('cwInboxBtn'))$('cwInboxBtn').onclick=openInboxMode;
    if($('homeBrowserBtn'))$('homeBrowserBtn').onclick=function(){close();if(typeof openToolPanel==='function')openToolPanel('browser');};
    if($('homeGitBtn'))$('homeGitBtn').onclick=function(){close();if(typeof openToolPanel==='function')openToolPanel('git');};
    if($('homeTaskDetailsBtn'))$('homeTaskDetailsBtn').onclick=function(){close();if(typeof openToolPanel==='function')openToolPanel('state');};
    if($('homeSkillsBtn'))$('homeSkillsBtn').onclick=function(){homeCaptureDrafts();close();openSettings('skills');};
    if($('homeScheduledBtn'))$('homeScheduledBtn').onclick=function(){homeCaptureDrafts();close();openSettings('cron');};
    if($('codeNewTaskMenuBtn'))$('codeNewTaskMenuBtn').onclick=function(){homeCaptureDrafts();openHome();};
    if($('codeFilesMenuBtn'))$('codeFilesMenuBtn').onclick=function(){if(typeof openToolPanel==='function')openToolPanel('files');};
    if($('codeBrowserMenuBtn'))$('codeBrowserMenuBtn').onclick=function(){if(typeof openToolPanel==='function')openToolPanel('browser');};
    if($('codeGitMenuBtn'))$('codeGitMenuBtn').onclick=function(){if(typeof openToolPanel==='function')openToolPanel('git');};
    if($('codeConnectionsMenuBtn'))$('codeConnectionsMenuBtn').onclick=function(){homeCaptureDrafts();if(typeof cwOpenConnections==='function')cwOpenConnections();else openSettings('connections');};
    if($('codeSkillsMenuBtn'))$('codeSkillsMenuBtn').onclick=function(){homeCaptureDrafts();openSettings('skills');};
    if($('codeScheduledMenuBtn'))$('codeScheduledMenuBtn').onclick=function(){homeCaptureDrafts();openSettings('cron');};
    if($('codeSettingsMenuBtn'))$('codeSettingsMenuBtn').onclick=function(){homeCaptureDrafts();openSettings('overview');};
    if($('homeViewProjects'))$('homeViewProjects').onclick=toggleAllProjects;
    if($('homeLocalProject'))$('homeLocalProject').onclick=function(){close();newProject('local');};
    if($('homeNewProject'))$('homeNewProject').onclick=function(){close();newProject('new');};
    var setArchiveView=function(next){
      S.codeArchiveView=Boolean(next);
      var target=$('homeProjectCards');if(target){target._markup=null;homeRenderProjects(target,target._managed||[],target._sessions||[]);}
    };
    if($('homeActiveProjectsTab'))$('homeActiveProjectsTab').onclick=function(){setArchiveView(false);};
    if($('homeArchivedProjects'))$('homeArchivedProjects').onclick=function(){setArchiveView(true);};
    if($('homeNewChat'))$('homeNewChat').onclick=function(){
      homeCaptureDrafts();close();
      if(S.active==='home'){var g=$('goal');if(g)g.focus();}
      else openHome();
    };
    $('cwHomeBtn').onclick=function(){homeCaptureDrafts();if(S.active==='home')$('goal').focus();else openHome();};
    $('cwCurrentChat').onclick=function(){homeCaptureDrafts();cwEnterWorkspace('chat',cwEnsure().selectedAgentId);};
    if($('cwInfoBtn'))$('cwInfoBtn').onclick=function(){homeCaptureDrafts();close();var agent=cwProfileAgent()||cwEnsure().agents[0];cwEnterWorkspace(agent?'profile':'new',agent&&agent.id);};
    $('homeSettings').onclick=function(){homeCaptureDrafts();close();openSettings('overview');};
    var searchInput=$('homeSidebarSearch');
    if(searchInput){
      searchInput.value=S.homeSidebarFilter||'';
      searchInput.oninput=function(){
        S.homeSidebarFilter=searchInput.value;
        var sList=$('homeSessionList');if(sList)sList._markup=null;
        var pCards=$('homeProjectCards');if(pCards&&pCards.closest&&pCards.closest('.home-sidebar'))pCards._markup=null;
        if(S.homeSidebarFilter&&$('homeSessionsDropdown'))$('homeSessionsDropdown').open=true;
        homeRefreshSidebarProjects();
      };
    }
    var projectSearch=$('homeProjectSearch');
    if(projectSearch){
      projectSearch.value=S.homeProjectFilter||'';
      projectSearch.oninput=function(){
        S.homeProjectFilter=projectSearch.value;
        var pCards=$('homeProjectCards');if(pCards)pCards._markup=null;
        homeRefreshSidebarProjects();
      };
    }
    var timer=setInterval(function(){if(!root.isConnected){clearInterval(timer);return;}if(!document.hidden)homeLoadProjects();},5000);

    homeRenderSidebarAgentState();
  }
  async function homeLoadProjects() {
    var target=$('homeProjectCards');if(!target||target._loading)return;target._loading=true;
    var results=await Promise.allSettled([api('/api/projects'),api('/api/runs')]);target._loading=false;if(!target.isConnected)return;
    if(results.every(function(result){return result.status==='rejected';})) {
      target._markup=null;target.innerHTML='<div class="home-project-empty" role="alert"><strong>Could not load projects</strong><p>Please try again.</p><div class="home-project-empty-actions"><button type="button" class="home-action-btn is-primary" id="homeRetryProjects">Retry</button></div></div>';
      $('homeRetryProjects').onclick=homeLoadProjects;return;
    }
    var managed=results[0].status==='fulfilled'?results[0].value.projects||[]:[],sessions=results[1].status==='fulfilled'?results[1].value:[];
    homeRenderProjects(target,managed,sessions);
    if(results.some(function(result){return result.status==='rejected';})) {
      target._markup=null;target.insertAdjacentHTML('beforeend','<p class="home-project-summary" role="status">Some projects or conversations could not load. <button class="btn" id="homeRetryProjects">Retry</button></p>');$('homeRetryProjects').onclick=homeLoadProjects;
    }
  }
  async function homeLoadProfile() {
    var nav=$('cwCurrentChat');if(!nav)return;
    try {
      var results=await Promise.allSettled([api('/api/cowork/agents'),api('/api/cowork/conversations')]);
      if(!nav.isConnected)return;
      if(results[0].status!=='fulfilled')return;
      var data=results[0].value||{};
      var cw=cwEnsure();cw.agents=data.agents||[];cw.skills=data.availableSkills||[];
      if(results[1].status==='fulfilled'&&results[1].value&&Array.isArray(results[1].value.conversations))cw.convs=results[1].value.conversations;
      if(!cw.agents.some(function(agent){return agent.id===cw.selectedAgentId;})){
        cw.selectedAgentId=cw.agents[0]&&cw.agents[0].id;
        if(typeof cwSaveSelectedAgentId==='function')cwSaveSelectedAgentId(cw.selectedAgentId);
      }
      homeRenderSidebarAgentState();
      homeRefreshSidebarProjects();
    }catch(e){/* Profile access can retry when opened; it does not block projects. */}
  }
`;
export const HOME_CHARACTER_HTML = characterHtml('orb', '#60a5fa', 'home-character');

export const HOME_BLOB_HTML = '<svg class="home-blob" viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
  '<defs><radialGradient id="homeBlobFill" cx="30%" cy="20%" r="85%"><stop stop-color="#cbbdff"/><stop offset=".5" stop-color="#9580ff"/><stop offset="1" stop-color="#6550cf"/></radialGradient></defs>' +
  '<ellipse class="home-blob-shadow" cx="60" cy="108" rx="34" ry="5" fill="#7160cb" opacity=".18"/>' +
  '<g class="home-blob-body"><path d="M17 64C10 39 27 15 49 16C63 8 84 16 92 29C104 34 110 52 103 66C112 90 91 101 71 96C52 107 23 98 20 82C12 77 12 69 17 64Z" fill="url(#homeBlobFill)"/>' +
  '<ellipse cx="36" cy="33" rx="12" ry="6" fill="white" opacity=".22" transform="rotate(-32 36 33)"/>' +
  '<ellipse cx="33" cy="66" rx="8" ry="4" fill="#f4a4d2" opacity=".65"/><ellipse cx="87" cy="66" rx="8" ry="4" fill="#f4a4d2" opacity=".65"/>' +
  '<g class="home-blob-eye"><ellipse cx="44" cy="51" rx="6" ry="10" fill="#262144"/><circle cx="46" cy="48" r="2" fill="white"/></g>' +
  '<g class="home-blob-eye wink"><ellipse cx="77" cy="49" rx="6" ry="10" fill="#262144"/><circle cx="79" cy="46" r="2" fill="white"/></g>' +
  '<path d="M49 69Q60 85 72 67" fill="#36234e" stroke="#36234e" stroke-width="3" stroke-linecap="round"/>' +
  '<path class="home-blob-tongue" d="M58 74Q70 71 68 79Q64 90 59 81Z" fill="#ff91bd"/></g></svg>';

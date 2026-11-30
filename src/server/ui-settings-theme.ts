/**
 * Settings, dressed in the Cowork visual language: a quiet rail with eyebrow
 * sections and pill actions, floating pill chrome above the content, soft
 * surface cards with lifted hover, and pill controls.
 *
 * The live settings surface is the Astryx console (`.gitu-settings-console`);
 * sections that are still drawn by settings.js mount inside
 * `.gitu-astryx-legacy-host` within it. Both are skinned here, so the console
 * reads as one Cowork surface instead of two dialects.
 *
 * Loaded after every other stylesheet so it refines the existing layout and
 * markup instead of replacing either.
 */
export const SETTINGS_COWORK_CSS = String.raw`
  /* ---- Settings · Cowork surface ---- */
  .gitu-settings-console { --set-card-radius:18px; --set-el-radius:12px; background:var(--bg); }

  /* Chrome: transparent bar, floating pill breadcrumb, pill actions. */
  .gitu-settings-console .astryx-layout-header { height:58px; background:transparent!important; border-bottom:0!important; }
  .gitu-settings-crumbs { height:32px; padding:0 13px; gap:7px; border:1px solid var(--border); border-radius:999px; background:var(--card2); }
  .gitu-settings-crumbs .astryx-text { font-size:12px; }
  .gitu-settings-crumbs .astryx-heading { font-size:12.5px; font-weight:600; }
  .gitu-settings-actions { gap:7px; }
  .gitu-settings-actions .astryx-button { height:32px; min-height:32px; padding:0 13px; border:1px solid var(--border); border-radius:999px; background:var(--card2); font-size:12.5px; }
  .gitu-settings-actions .astryx-button:hover { border-color:var(--border2); background:var(--hover); }

  /* Rail: quiet sidebar, pill items, eyebrow group labels. */
  .gitu-settings-rail { background:transparent!important; border-right:0!important; padding-top:4px; }
  .gitu-settings-rail .astryx-list { gap:2px; }
  .gitu-settings-rail .astryx-list-item { min-height:34px; padding:0 10px; border-radius:10px; color:var(--muted); }
  .gitu-settings-rail .astryx-list-item:hover { background:var(--hover); color:var(--text); }
  .gitu-settings-rail .astryx-list-item[aria-current="true"] { background:var(--selected)!important; color:var(--text); }
  .gitu-settings-rail .astryx-list-item .astryx-text { font-size:13px; font-weight:500; }
  .gitu-settings-eyebrow { margin:14px 10px 4px; font-size:10px!important; font-weight:700!important; letter-spacing:.12em; text-transform:uppercase; color:var(--faint)!important; }
  .gitu-settings-account { border:1px solid var(--border); border-radius:14px!important; background:color-mix(in srgb,var(--card) 72%,transparent); }
  .gitu-settings-account .astryx-heading { font-size:12px; font-weight:600; }

  /* Content canvas. */
  .gitu-settings-content { padding:22px 34px 64px!important; }
  .gitu-settings-console .astryx-card { border:1px solid var(--border); border-radius:var(--set-card-radius); background:color-mix(in srgb,var(--card) 88%,transparent); box-shadow:0 16px 36px -32px rgba(0,0,0,.55); }
  .gitu-settings-stat .astryx-text { font-size:11px; letter-spacing:.02em; }
  .gitu-settings-stat .astryx-heading { font-size:17px; letter-spacing:-.02em; }
  .gitu-settings-tile { transition:border-color .15s ease,background-color .15s ease,transform .15s ease; }
  .gitu-settings-tile:hover { border-color:var(--border2); transform:translateY(-1px); }

  /* Legacy-hosted sections keep the console's typography. */
  .gitu-settings-console .gitu-astryx-legacy-host h1 { margin:0 0 18px; font-size:27px; font-weight:600; letter-spacing:-.03em; color:var(--text); }
  .gitu-settings-console .gitu-astryx-legacy-host h2 { margin:30px 0 10px; font-size:10.5px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:var(--faint); }
  .gitu-settings-console .gitu-astryx-legacy-host h2:first-child { margin-top:0; }

  /* Surfaces: soft tinted cards that lift slightly under the pointer. */
  .gitu-settings-console .setcard,
  .gitu-settings-console .appearance-card { border:1px solid var(--border); border-radius:var(--set-card-radius); background:color-mix(in srgb,var(--card) 88%,transparent); box-shadow:0 16px 36px -32px rgba(0,0,0,.55); }
  .gitu-settings-console .setrow { min-height:64px; padding:15px 18px; gap:16px; transition:background-color .14s ease; }
  .gitu-settings-console .setrow:hover { background:color-mix(in srgb,var(--hover) 65%,transparent); }
  .gitu-settings-console .setrow .t { font-size:13.5px; font-weight:600; letter-spacing:-.005em; }
  .gitu-settings-console .setrow .d { font-size:12.5px; line-height:1.5; color:var(--muted); }
  .gitu-settings-console .setlist { padding:8px 10px; }
  .gitu-settings-console .setlist .row { padding:9px 8px; border-radius:10px; font-size:12.5px; transition:background-color .14s ease; }
  .gitu-settings-console .setlist .row:hover { background:var(--hover); }
  .gitu-settings-console .set-disclosure { border-radius:14px; background:var(--card2); }
  .gitu-settings-console .skcard { padding:14px 18px; transition:background-color .14s ease; }
  .gitu-settings-console .skcard:hover { background:color-mix(in srgb,var(--hover) 65%,transparent); }
  .gitu-settings-console .ws-settings-grid { gap:16px; }
  .gitu-settings-console .ws-grid-card { border-radius:var(--set-card-radius); }

  /* Chips stay pills; status chips keep their own colours. */
  .gitu-settings-console .chip { padding:3px 10px; font-size:11px; font-weight:500; }
  .gitu-settings-console .setcard .chip:not(.ok):not(.bad):not(.info):not(.warn) { background:var(--card2); border-color:var(--border); }

  /* Controls: pill buttons, rounded fields with a soft accent focus ring. */
  .gitu-settings-console .btn { min-height:34px; padding:0 14px; border-radius:999px; font-size:12.5px; font-weight:600; }
  .gitu-settings-console .btn.ghost { border:1px solid var(--border); background:transparent; color:var(--muted); }
  .gitu-settings-console .btn.ghost:hover { border-color:var(--border2); background:var(--hover); color:var(--text); }
  .gitu-settings-console .btn.dark { border:1px solid transparent!important; background:var(--dark)!important; color:var(--bg)!important; }
  .gitu-settings-console .btn.dark:hover { filter:brightness(.94); }
  .gitu-settings-console .gitu-astryx-legacy-host :is(input:not([type=checkbox]):not([type=radio]),textarea,select) { min-height:36px; padding:7px 11px; border:1px solid var(--border2); border-radius:var(--set-el-radius); background:var(--card2); color:var(--text); font:inherit; font-size:12.5px; transition:border-color .14s ease,box-shadow .14s ease; }
  .gitu-settings-console .gitu-astryx-legacy-host :is(input:not([type=checkbox]):not([type=radio]),textarea,select):focus-visible { outline:none; border-color:var(--accent); box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 20%,transparent); }
  .gitu-settings-console .toggle { background:var(--border2); }
  .gitu-settings-console .toggle.on { background:var(--accent); }

  /* Appearance picker reads as three small Cowork preview tiles. */
  .gitu-settings-console .appearance-options { gap:14px; max-width:680px; margin-bottom:28px; }
  .gitu-settings-console .appearance-option > span { padding:9px; border:1px solid var(--border); border-radius:16px; background:var(--card2); transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease; }
  .gitu-settings-console .appearance-option:hover > span { border-color:var(--border2); transform:translateY(-1px); }
  .gitu-settings-console .appearance-option input:checked + span { border-color:var(--accent); box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 32%,transparent); }
  .gitu-settings-console .appearance-option input:focus-visible + span { outline:2px solid var(--accent); outline-offset:2px; }
  .gitu-settings-console .appearance-label { padding-top:8px; font-size:11.5px; font-weight:600; }
  .gitu-settings-console .appearance-option input:checked + span .appearance-label::after { background:var(--accent); }

  /* Phone: tighter chrome, one-column tiles, compact cards. */
  @media(max-width:720px) {
    .gitu-settings-console .astryx-layout-header { height:auto; min-height:52px; }
    .gitu-settings-crumbs { height:30px; padding:0 11px; }
    .gitu-settings-content { padding-top:10px; }
    .gitu-settings-console .gitu-astryx-legacy-host h1 { font-size:23px; }
    .gitu-settings-console .setcard,
    .gitu-settings-console .appearance-card,
    .gitu-settings-console .astryx-card { border-radius:16px; }
    .gitu-settings-console .setrow { min-height:58px; padding:13px 14px; gap:12px; }
  }
  @media(max-width:560px) { .gitu-settings-console .appearance-options { grid-template-columns:1fr; gap:10px; } }
`;

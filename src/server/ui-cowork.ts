import { PROACTIVITY_JS } from './ui-proactivity.js';
import { CHARACTER_CSS, CHARACTER_JS } from './ui-characters.js';
import { ACTIVITY_MARK_HTML, REASONING_STREAM_JS } from './ui-activity.js';
import { COWORK_PANELS_CSS, COWORK_PANELS_JS } from './ui-cowork-panels.js';
import { COWORK_COLORS_CSS, COWORK_COLORS_JS } from './ui-cowork-colors.js';
import { COWORK_NOW_CSS, COWORK_NOW_JS } from './ui-cowork-now.js';
import { COWORK_CLEAN_ACTIVITY_CSS, COWORK_CLEAN_ACTIVITY_JS } from './ui-cowork-activity.js';
import { COWORK_IMAGES_CSS, COWORK_IMAGES_JS } from './ui-cowork-images.js';
import { COWORK_COMPUTER_CSS, COWORK_COMPUTER_JS } from './ui-cowork-computer.js';
import { COWORK_CARD_REMOVAL_CSS, COWORK_CARD_REMOVAL_JS } from './ui-cowork-card-removal.js';
import { COWORK_WIDGETS_CSS, COWORK_WIDGETS_JS } from './ui-cowork-widgets.js';
import { WIDGET_APP_RUNTIME_JS } from './ui-widget-app-runtime.js';
import { COWORK_DIALOGS_JS } from './ui-cowork-dialogs.js';
import { COWORK_SESSIONS_CSS, COWORK_SESSIONS_JS } from './ui-cowork-sessions.js';
import { CHAT_QUESTION_CSS, CHAT_QUESTION_JS } from './ui-chat-questions.js';
import { COWORK_CODING_CSS, COWORK_CODING_JS } from './ui-cowork-coding.js';
import { COWORK_WORKBENCH_CSS, COWORK_WORKBENCH_JS } from './ui-cowork-workbench.js';

/**
 * Cowork mode UI: a messaging-app style surface (agent roster, DMs, group
 * chats, Telegram/schedule panels) rendered inside the existing web app.
 * Exported as CSS + JS snippets injected into UI_HTML. The JS runs inside the
 * app's main IIFE, so it reuses the helpers there ($, esc, api, toast, S).
 *
 * Visuals: all chrome icons are inline SVG (cwIcon). Teammates use locally
 * bundled OpenDots plush images with activity driven by real progress. Agent
 * names always come from the user — templates only prefill instructions.
 * Written as String.raw and ES5-style so no escape or interpolation surprises
 * leak into the injected markup.
 */

export const COWORK_CSS = String.raw`
  ${CHAT_QUESTION_CSS}
  .cw-credential-form .cw-browser-auth-term { display: flex; align-items: flex-start; gap: 8px; margin: 14px 0; font-size: 12.5px; line-height: 1.6; }
  .cw-credential-form .cw-browser-auth-term input[type=checkbox] { width: 15px; min-width: 15px; max-width: 15px; min-height: 0; flex: 0 0 15px; margin: 3px 0 0; }
  .cw-credential-form[data-cwbrowserauth] button[type=submit] { background: var(--dark, #2563eb); color: var(--on-accent, #fff); padding: 10px 16px; border: 0; border-radius: 9px; font-weight: 600; margin-top: 8px; }
  .cw-credential-form .hint { font-size: 12px; line-height: 1.65; color: var(--muted); }
  .cw-message-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .cw-message-more { position: absolute; top: 2px; right: 2px; width: 30px; height: 30px; border: 0; border-radius: 50%; background: transparent; color: var(--muted); font-size: 21px; line-height: 1; cursor: pointer; }
  .cw-message-more:hover, .cw-message-more:focus-visible { color: var(--text); background: var(--hover); }
  .cw-message-menu { position: fixed; margin: 0; padding: 6px; width: 164px; max-height: calc(100vh - 24px); overflow-y: auto; border: 1px solid var(--border); border-radius: 16px; background: var(--card); color: var(--text); box-shadow: 0 12px 40px rgba(0,0,0,.25); }
  .cw-message-menu button { display: block; width: 100%; text-align: left; font: inherit; font-size: 12px; color: var(--text); background: transparent; border: 0; border-radius: 10px; padding: 8px 10px; cursor: pointer; }
  .cw-message-menu button:hover, .cw-message-menu button:focus-visible { background: var(--hover); }
  .cw-message-menu button[data-cwaction="delete"] { color: var(--err); }
  .cw-message-menu button:disabled { opacity: .45; cursor: not-allowed; }
  .cw-message-status, .cw-message-refs { font-size: 11px; color: var(--muted); }
  .cw-message-status.failed { color: var(--err); }
  .cw-desktop-dialog .box { width: min(1320px, calc(100vw - 32px)); max-width: none; height: min(860px, calc(100dvh - 32px)); max-height: calc(100dvh - 32px); }
  .cw-desktop-screen { display: flex; flex: 1; align-items: center; justify-content: center; min-height: 0; background: #071127; overflow: hidden; }
  .cw-desktop-screen iframe { display: block; width: 100%; height: 100%; border: 0; }
  .cw-desktop-screen iframe[hidden] { display: none; }
  .cw-desktop-placeholder { padding: 48px 24px; text-align: center; color: #c3c6d1; max-width: 520px; }
  .cw-desktop-toolbar { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; }
  .cw-desktop-status { flex: 1; min-width: 180px; color: var(--muted); font-size: 12px; }
  .cw-desktop-handoff { padding: 10px 16px; background: var(--selected); border-bottom: 1px solid var(--border); color: var(--text); font-size: 13px; }
  .cw-desktop-handoff[hidden] { display: none; }
  .cw-desktop-handoff b { margin-right: 10px; }
  .cw-desktop-dialog .box:fullscreen { width: 100vw; height: 100dvh; max-height: none; border-radius: 0; }
  @media(max-width:720px),(pointer:coarse) { .cw-desktop-dialog { padding:0;align-items:stretch; }.cw-desktop-dialog .box { width:100%;height:var(--desktop-visible-height,100dvh);max-height:var(--desktop-visible-height,100dvh);max-width:none;margin:0;border:0;border-radius:0; }.cw-desktop-dialog .bar { padding:6px max(8px,env(safe-area-inset-right)) 6px max(8px,env(safe-area-inset-left));gap:6px; }.cw-desktop-dialog .bar b { min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px; }.cw-desktop-dialog .btn { min-height:44px;min-width:44px;font-size:13px;touch-action:manipulation; }.cw-desktop-toolbar { flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:6px 8px max(6px,env(safe-area-inset-bottom)); }.cw-desktop-toolbar::-webkit-scrollbar{display:none}.cw-desktop-toolbar > * { flex:none;white-space:nowrap; }.cw-desktop-status { min-width:0;max-width:180px;overflow:hidden;text-overflow:ellipsis; }.cw-desktop-dialog .chip { display:none; }.cw-desktop-handoff { font-size:12px;padding:6px 10px;max-height:64px;overflow:auto; } }
  .cw-message-refs { margin-top: 8px; padding: 5px 9px; border-radius: 8px; border-left: 2px solid var(--cw-agent-color, var(--accent)); background: color-mix(in srgb, var(--card2) 72%, transparent); overflow-wrap: anywhere; }
  .cw-learned-hint { margin-top: 6px; font-size: 11px; color: var(--muted); }
  .cw-learned-hint > summary { list-style: none; display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; margin-left: -7px; border-radius: 999px; cursor: pointer; user-select: none; color: var(--muted); transition: background .15s, color .15s; }
  .cw-learned-hint > summary::-webkit-details-marker { display: none; }
  .cw-learned-hint > summary:hover, .cw-learned-hint[open] > summary { background: color-mix(in srgb, #8b5cf6 12%, transparent); color: var(--text); }
  .cw-learned-hint[data-kind="skill_created"] > summary:hover, .cw-learned-hint[data-kind="skill_created"][open] > summary,
  .cw-learned-hint[data-kind="skill_updated"] > summary:hover, .cw-learned-hint[data-kind="skill_updated"][open] > summary { background: color-mix(in srgb, #10b981 12%, transparent); }
  .cw-learned-hint[data-kind="skill_staged"] > summary:hover, .cw-learned-hint[data-kind="skill_staged"][open] > summary { background: color-mix(in srgb, #f59e0b 12%, transparent); }
  .cw-learned-dot { width: 6px; height: 6px; border-radius: 999px; background: #8b5cf6; opacity: .75; flex: none; }
  .cw-learned-hint[data-kind="skill_created"] .cw-learned-dot, .cw-learned-hint[data-kind="skill_updated"] .cw-learned-dot { background: #10b981; }
  .cw-learned-hint[data-kind="skill_staged"] .cw-learned-dot { background: #f59e0b; }
  .cw-learned-chev { opacity: .65; font-size: 10px; transition: transform .15s; display: inline-block; }
  .cw-learned-hint[open] .cw-learned-chev { transform: rotate(90deg); }
  .cw-learned-body { margin-top: 5px; padding: 7px 10px; border-radius: 8px; border-left: 2px solid color-mix(in srgb, #8b5cf6 65%, transparent); background: color-mix(in srgb, #8b5cf6 8%, var(--card2)); display: flex; flex-direction: column; gap: 6px; }
  .cw-learned-hint[data-kind="skill_created"] .cw-learned-body, .cw-learned-hint[data-kind="skill_updated"] .cw-learned-body { border-left-color: color-mix(in srgb, #10b981 65%, transparent); background: color-mix(in srgb, #10b981 8%, var(--card2)); }
  .cw-learned-hint[data-kind="skill_staged"] .cw-learned-body { border-left-color: color-mix(in srgb, #f59e0b 65%, transparent); background: color-mix(in srgb, #f59e0b 8%, var(--card2)); }
  .cw-learned-entry { display: flex; flex-direction: column; gap: 2px; }
  .cw-learned-entry-head { display: flex; align-items: center; gap: 6px; font-size: 10px; }
  .cw-learned-entry-head strong { font-weight: 600; color: var(--text); }
  .cw-learned-entry-head span { color: var(--muted); }
  .cw-learned-entry-text { font-size: 11.5px; line-height: 1.45; color: var(--text); white-space: normal; overflow-wrap: anywhere; }
  .cw-references > span { max-width: 280px; }

  /* ---- Cowork mode ---- */
  body.cowork .sb, body.cowork .mobile-nav-btn, body.cowork .vresize, body.cowork .topbar { display: none !important; }
  body.cowork #mascotWrap, body.cowork .side-fab { display: none !important; }
  body.cowork .modal { z-index: 100; }
  .cw { position: relative; flex: 1; display: flex; min-height: 0; min-width: 0; width: 100%; overflow: hidden; background: var(--bg); }
  .cw-panel-backdrop, .cw-panel-close, .cw-mobile-only { display: none; }
  .cw-rail { width: var(--sbw, 264px); flex: none; border-right: 1px solid var(--border); display: flex; flex-direction: column; min-height: 0; background: var(--sidebar); }
  .cw-rail-head { display: flex; align-items: center; gap: 6px; padding: 12px 12px 8px; font-weight: 700; letter-spacing: .06em; font-size: 12px; color: var(--text); }
  .cw-rail-head .cw-brand { display: inline-flex; align-items: center; gap: 7px; }
  .cw-rail-head .cw-brand svg { color: var(--accent); }
  .cw-rail-head .spacer { flex: 1; }
  .cw-rail-head .iconbtn { width: 26px; height: 26px; flex: none; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--border2); border-radius: 7px; background: transparent; color: var(--muted); }
  .cw-rail-head .iconbtn svg { width: 14px; height: 14px; }
  .cw-rail-head .iconbtn:hover { color: var(--text); border-color: var(--accent); }
  .cw-learn { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--border2); border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-size: 10px; letter-spacing: .04em; padding: 3px 8px; cursor: pointer; white-space: nowrap; }
  .cw-learn:hover { color: var(--text); border-color: var(--accent); }
  .cw-rail-head .cw-learn { min-width: 0; overflow: hidden; }
  .cw-learn span:last-child { overflow: hidden; text-overflow: ellipsis; }
  .cw-learn .cw-learn-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); flex: none; }
  .cw-learn.cw-learn-on { color: var(--text); border-color: var(--accent); }
  .cw-learn.cw-learn-on .cw-learn-dot { background: var(--accent); }
  .cw-learn.cw-learn-off { opacity: .55; }
  .cw-rail-search { padding: 0 12px 8px; }
  .cw-rail-search input { width: 100%; box-sizing: border-box; background: var(--card2); border: 1px solid var(--border2); border-radius: 8px; color: var(--text); padding: 6px 10px; font: inherit; font-size: 12px; }
  .cw-rail-search input:focus { outline: none; border-color: var(--accent); }
  .cw-hit { display: block; width: 100%; text-align: left; background: transparent; border: 0; border-bottom: 1px solid var(--border); padding: 8px 6px; color: var(--text); font: inherit; cursor: pointer; }
  .cw-hit:hover { background: var(--card2); }
  .cw-hit .cw-hit-title { font-size: 12px; font-weight: 600; }
  .cw-hit .cw-hit-snippet { font-size: 11px; color: var(--muted); margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  @media (max-width: 720px) { .cw-learn span:last-child { display: none; } .cw-learn { padding: 3px 6px; } }
  .cw-rail-scroll { flex: 1; overflow-y: auto; padding: 4px 8px 12px; }
  .cw-sec { font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--faint); margin: 14px 8px 4px; }
  .cw-space-select { width: 100%; min-height: 34px; margin: 2px 0 4px; padding: 6px 28px 6px 10px; border-radius: 10px; border: 1px solid var(--border); background-color: var(--card); color: var(--text); font: inherit; font-size: 12.5px; font-weight: 550; appearance: none; -webkit-appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2385858f' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 9px center; cursor: pointer; transition: border-color .15s ease, box-shadow .15s ease; }
  .cw-space-select:hover { border-color: var(--border2); }
  .cw-space-select:focus { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent); outline: none; }
  .cw-sec:first-child { margin-top: 4px; }
  .cw-item { display: flex; align-items: center; gap: 9px; width: 100%; text-align: left; background: transparent; border: 1px solid transparent; border-radius: 10px; padding: 7px 8px; color: var(--text); margin-bottom: 2px; }
  .cw-item:hover { background: var(--hover); }
  .cw-item.cur { background: var(--selected); border-color: transparent; border-radius: var(--radius-el, 12px); }
  .cw-item-main { min-width: 0; flex: 1; }
  .cw-item-name { display: block; font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-item-sub { display: block; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-teammate { gap: 8px; padding: 10px 8px; min-height: 62px; }
  .cw-teammate .cw-ava { width: 48px; height: 48px; overflow: visible; }
  .cw-teammate .cw-item-name { margin-bottom: 5px; }
  .cw-persona-status { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--muted); font-size: 11px; }
  .cw-persona-status[hidden] { display: none; }
  .cw-persona-status::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--muted); flex: none; opacity: .65; }
  .cw-persona-status[data-active=true]::before { background: var(--accent); opacity: 1; }
  .cw-persona-status > span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-ava { width: 40px; height: 40px; flex: none; border-radius: 13px; overflow: hidden; display: inline-flex; align-items: center; justify-content: center; }
  .cw-ava img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .cw-ava svg { width: 100%; height: 100%; display: block; }
  .cw-row > .cw-ava { width: 46px; height: 46px; }
  .report-flat .cw-row > .cw-ava { width: 64px; height: 64px; }
  .cw-msgs .cw-row > .cw-ava { display: inline-flex; width: 40px; height: 40px; flex: none; margin-top: 2px; border-radius: 0; background: transparent; border: 0; padding: 0; box-sizing: border-box; box-shadow: none; overflow: visible; filter: drop-shadow(0 3px 8px rgba(0,0,0,.18)); }
  .cw-msgs .cw-row > .cw-ava:has(img.cw-custom-avatar) { border-radius: 12px; overflow: hidden; }
  .cw-chat-head .cw-ava { width: 76px; height: 76px; }
  .cw-item .cw-flag { flex: none; color: var(--muted); display: inline-flex; }
  .cw-item .cw-flag svg { width: 14px; height: 14px; }
  .cw-flag.gold { color: var(--evidence); }
  .cw-rail-foot { padding: 10px 12px; border-top: 1px solid var(--border); display: flex; gap: 8px; }
  .cw-rail-foot .btn { flex: 1; padding: 6px 10px; font-size: 12px; }
  .cw-empty-note { font-size: 11.5px; color: var(--muted); padding: 8px 6px 4px; line-height: 1.5; }
  .cw-chat { position: relative; flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .cw-teammate-switcher { display:none!important; }
  .cw-composer-wrap { flex-shrink: 0; }
  .cw-jump-latest { position:absolute; z-index:3; left:50%; bottom:90px; transform:translateX(-50%); display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; padding:0; border:1px solid var(--border2); border-radius:50%; color:var(--text); background:color-mix(in srgb,var(--bg) 85%,transparent); backdrop-filter:blur(12px); box-shadow:var(--shadow-float); }
  .cw-jump-latest[hidden] { display:none; }
  .cw-jump-latest svg { transform:rotate(180deg); width:18px; height:18px; }
  .cw-jump-latest:hover { color:var(--accent); background:var(--hover); }
  .cw-jump-latest:active { transform:translateX(-50%) scale(.92); }
  .cw-jump-latest:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
  .cw-chat-head { position: absolute; inset: 0 0 auto; z-index: 2; height: 0; background: transparent; border: 0; box-shadow: none; pointer-events: none; }
  .cw-chat-avatar { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); display: inline-flex; flex-direction: column; gap: 4px; align-items: center; justify-content: center; max-width: calc(100% - 150px); background: transparent; }
  .cw-chat-avatar .cw-persona-status { max-width: 100%; box-sizing: border-box; padding: 3px 10px; font-size: 11px; line-height: 16px; color: var(--text);
    border: 1px solid color-mix(in srgb, var(--border2) 65%, transparent); border-radius: 999px;
    background: linear-gradient(135deg, rgba(255,255,255,.12), rgba(255,255,255,.03)), color-mix(in srgb, var(--bg) 68%, transparent);
    backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
    box-shadow: 0 2px 12px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.12); }
  .cw-chat-avatar .cw-ava { overflow: visible; }
  #cwCharacterStatus[data-tool=true]::before { display: none; }
  .cw-persona-tool { display: inline-flex; flex: none; order: -1; font-style: normal; }
  .cw-persona-tool[hidden] { display: none; }
  .cw-chat-head button { pointer-events: auto; }
  .cw-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .cw-chat-head #cwBack { position: absolute; left: 12px; top: calc(12px + env(safe-area-inset-top, 0px)); }
  .cw-tools-menu { min-width: 190px; max-width: 260px; padding: 6px; border-radius: 16px; background: color-mix(in srgb, var(--card) 94%, transparent); border: 1px solid color-mix(in srgb, var(--border2) 80%, transparent); backdrop-filter: blur(24px) saturate(1.3); -webkit-backdrop-filter: blur(24px) saturate(1.3); box-shadow: 0 14px 40px rgba(0,0,0,.28), 0 2px 10px rgba(0,0,0,.12); z-index: 1000; }
  .cw-tools-menu .cw-tool-item { position: relative !important; inset: auto !important; display: flex !important; align-items: center !important; gap: 10px !important; width: 100% !important; height: auto !important; min-height: 38px !important; box-sizing: border-box !important; padding: 8px 12px !important; border: 0 !important; border-radius: 10px !important; background: transparent !important; color: var(--text) !important; font: inherit !important; font-size: 13px !important; font-weight: 500 !important; text-align: left !important; cursor: pointer !important; user-select: none !important; box-shadow: none !important; transform: none !important; transition: background .14s ease, color .14s ease; }
  .cw-tools-menu .cw-tool-item:hover, .cw-tools-menu .cw-tool-item:focus-visible { background: color-mix(in srgb, var(--text) 8%, transparent) !important; color: var(--text) !important; outline: none !important; }
  .cw-tools-menu .cw-tool-item svg { width: 16px !important; height: 16px !important; flex: none !important; color: var(--muted) !important; }
  .cw-tools-menu .cw-tool-item:hover svg { color: var(--accent) !important; }
  .cw-tools-menu .cw-tool-item[hidden] { display: none !important; }
  .cw-tools-menu .cw-widget-count { margin-left: auto; min-width: 18px; height: 18px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
  .cw-tools-menu .cw-tool-dot { margin-left: auto; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); display: none; }
  .cw-tools-menu .cw-computer-toggle[data-handoff=true] .cw-tool-dot { display: inline-block; background: #ff5252; box-shadow: 0 0 6px #ff5252; }
  .cw-chat-head .chip { flex: none; display: inline-flex; align-items: center; gap: 5px; }
  .cw-chat-head .chip svg { width: 12px; height: 12px; }
  .cw-info-toggle { border: 1px solid var(--border2); background: transparent; color: var(--muted); border-radius: 8px; padding: 4px 10px; font-size: 12px; flex: none; }
  .cw-info-toggle:hover { color: var(--text); border-color: var(--accent); }
  .cw-panel-toggle { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 8px; background: transparent; box-shadow: none; color: var(--muted); }
  .cw-panel-toggle svg { width: 20px; height: 20px; }
  .cw-panel-toggle:hover { color: var(--text); }
  .cw-panel-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .cw-chat-glyph { width: 40px; height: 40px; flex: none; border-radius: 13px; background: var(--card2); color: var(--muted); display: inline-flex; align-items: center; justify-content: center; }
  .cw-chat-glyph svg { width: 17px; height: 17px; }
  .cw-item.cur .cw-chat-glyph { color: var(--accent); background: var(--selected); }
  .cw-thread-row { display: flex; align-items: center; gap: 2px; margin-left: 14px; padding-left: 8px; border-left: 1px solid var(--border); }
  .cw-thread-row .cw-item { width: auto; min-width: 0; flex: 1; }
  .cw-thread-del { width: 24px; height: 28px; flex: none; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; padding: 5px; display: inline-flex; align-items: center; justify-content: center; }
  .cw-thread-del:hover { color: var(--err); background: var(--hover); }
  .cw-thread-del svg { width: 13px; height: 13px; }
  .cw-rail-sec-actions { display: inline-flex; align-items: center; gap: 4px; }
  .cw-rail-del-all { border: 1px solid transparent; background: transparent; color: var(--muted); border-radius: 8px; min-width: 22px; height: 22px; padding: 0 5px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: 11px; font-weight: 600; cursor: pointer; transition: color .14s ease, background .14s ease, border-color .14s ease; }
  .cw-rail-del-all svg { width: 12px; height: 12px; flex: none; }
  .cw-rail-del-all:hover { color: var(--err); background: color-mix(in srgb, var(--err) 10%, transparent); border-color: color-mix(in srgb, var(--err) 28%, transparent); }
  .cw-rail-del-all.armed { color: #fff; background: var(--err); border-color: var(--err); padding: 0 7px; }
  .cw-agent-row { display: flex; align-items: center; gap: 2px; }
  .cw-agent-row .cw-item { width: auto; min-width: 0; flex: 1; }
  .cw-agent-del { min-width: 24px; height: 28px; flex: none; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; padding: 0 5px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; opacity: 0; transition: opacity .14s ease, color .14s ease, background .14s ease; }
  .cw-agent-row:hover .cw-agent-del, .cw-agent-row:focus-within .cw-agent-del, .cw-agent-del.armed { opacity: 1; }
  @media (hover: none) { .cw-agent-del { opacity: .82; } }
  .cw-agent-del:hover { color: var(--err); background: color-mix(in srgb, var(--err) 10%, transparent); }
  .cw-agent-del.armed { color: #fff; background: var(--err); padding: 0 7px; }
  .cw-agent-del svg { width: 13px; height: 13px; flex: none; }
  .cw-chat-new { width: calc(100% - 14px); margin-left: 14px; padding-left: 8px; color: var(--muted); }
  .cw-chat-new svg { width: 17px; height: 17px; flex: none; }
  .cw-widget-ico { background: var(--selected); color: var(--accent); }
  .cw-widget-ico svg { width: 15px; height: 15px; }
  .cw-widget-body { display: flex; flex-direction: column; gap: 7px; }
  .cw-widget-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; border-bottom: 1px dashed var(--border); padding: 3px 0; }
  .cw-widget-row:last-child { border-bottom: 0; }
  .cw-widget-row .v { color: var(--text); font-weight: 600; }
  .cw-widget-row .l { color: var(--muted); }
  .cw-widget-row.done .l { text-decoration: line-through; opacity: .65; }
  .cw-widget-bar { height: 8px; border-radius: 999px; background: var(--card2); border: 1px solid var(--border); overflow: hidden; }
  .cw-widget-bar i { display: block; height: 100%; background: var(--accent); }
  .cw-widget-text { font-size: 12.5px; color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .cw-msgs { flex: 1; min-height: 0; margin-top: 0; overflow-y: auto; padding: 112px 22px 12px; display: flex; flex-direction: column; gap: 16px; }
  .cw-msgs > * { flex-shrink: 0; }
  .cw-row { display: flex; gap: 12px; max-width: min(92%, 820px); min-width: 0; }
  .cw-row:has(> .cw-bubble) { display: grid; grid-template-columns: minmax(0, 1fr); row-gap: 2px; column-gap: 0; align-items: start; justify-items: start; }
  .cw-row:has(> .cw-ava):has(> .cw-bubble) { grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; }
  .cw-row > .cw-ava { grid-column: 1; grid-row: 1; }
  .cw-row:has(> .cw-bubble) > .cw-bubble { grid-column: 1; grid-row: 1; max-width: 100%; }
  .cw-row:has(> .cw-ava):has(> .cw-bubble) > .cw-bubble { grid-column: 2; }
  .cw-row.me { align-self: flex-end; flex-direction: row-reverse; justify-items: end; max-width: min(74%, 680px); }
  /* Chat bubbles: tactile sculpted surfaces with layered depth, subtle
     sheen, per-agent tints, connected grouped corners, and prose rhythm. */
  .cw-bubble { position: relative; min-width: 0; overflow-wrap: anywhere; font-family: var(--sans); font-size: 14.5px; font-weight: 400; line-height: 1.5; letter-spacing: -.01em; color: var(--cw-body-ink, var(--text)); text-wrap: pretty; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
    background: var(--cw-bubble-bg, var(--card));
    border: 1px solid var(--cw-bubble-border, var(--border));
    border-radius: 6px 20px 20px 20px; padding: 13px 17px;
    box-shadow: var(--cw-bubble-shadow, var(--shadow));
    transition: border-color .18s ease, box-shadow .22s ease, background .18s ease; }
  .cw-bubble:hover { border-color: var(--cw-bubble-hover-border, color-mix(in srgb, var(--border2) 85%, transparent)); box-shadow: var(--cw-bubble-hover-shadow, var(--shadow)); }
  .cw-row[style*="--cw-agent-color"]:not(.me) > .cw-bubble:not(.cw-result-bubble):not(:has(>.chat-question)) {
    background: linear-gradient(180deg, color-mix(in srgb, var(--cw-agent-color) 6.5%, var(--cw-bubble-top, var(--card))) 0%, color-mix(in srgb, var(--cw-agent-color) 2.5%, var(--cw-bubble-bot, var(--card))) 100%);
    border-color: color-mix(in srgb, var(--cw-agent-color) 20%, var(--border));
  }
  .cw-row[style*="--cw-agent-color"]:not(.me) > .cw-bubble:not(.cw-result-bubble):not(:has(>.chat-question)):hover {
    border-color: color-mix(in srgb, var(--cw-agent-color) 36%, var(--border2));
  }
  .cw-row.me .cw-bubble { background: var(--chat-user-surface); font-size: 14.5px; font-weight: 500; line-height: 1.5; letter-spacing: -.01em;
    border-color: var(--chat-user-border, var(--border)); box-shadow: var(--chat-user-shadow);
    border-radius: 20px 20px 6px 20px; padding: 11px 16px; }
  .cw-row.me .cw-bubble:hover { border-color: var(--chat-user-hover-border, var(--border2)); box-shadow: var(--chat-user-hover-shadow, var(--chat-user-shadow)); }
  /* Rich reply content: one rhythm for headings, lists, quotes and code so a
     long agent answer reads like prose instead of a wall of text. */
  .cw-bubble .cw-h { margin: 14px 0 7px; font-weight: 600; color: var(--cw-strong-ink, var(--text)); letter-spacing: -.015em; }
  .cw-bubble .cw-h:first-child { margin-top: 0; }
  .cw-bubble p { margin: 0 0 11px; }
  .cw-bubble p:last-child { margin-bottom: 0; }
  .cw-bubble ul, .cw-bubble ol { margin: 8px 0 11px; padding-left: 20px; }
  .cw-bubble li { margin: 5px 0; }
  .cw-bubble li::marker { color: var(--cw-meta-ink, var(--muted)); }
  .cw-bubble blockquote { margin: 10px 0; padding: 8px 13px; border-left: 3px solid var(--cw-agent-color, var(--accent)); border-radius: 0 10px 10px 0; background: color-mix(in srgb, var(--cw-agent-color, var(--accent)) 6%, var(--card2)); color: var(--cw-body-ink, var(--text)); }
  .cw-bubble b, .cw-bubble strong { font-weight: 600; color: var(--cw-strong-ink, var(--text)); }
  .cw-row.me .cw-bubble b, .cw-row.me .cw-bubble strong { color: inherit; }
  .cw-row > .cw-message-actions { grid-column: 1; grid-row: 2; justify-self: start; flex: none; display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 0 2px; }
  .cw-row:has(> .cw-ava):has(> .cw-bubble) > .cw-message-actions { grid-column: 2; }
  .cw-row.me > .cw-message-actions { flex-direction: row-reverse; justify-self: end; align-items: center; margin: 0 2px 0 0; }
  .cw-row > .cw-message-actions .cw-message-more { position: static; flex: none; display: inline-flex; align-items: center; justify-content: center; padding: 0; width: 26px; height: 24px; font-size: 16px; border-radius: 999px; transition: opacity .15s ease, color .15s ease, background-color .15s ease; }
  .cw-row > .cw-message-actions .cw-message-status { max-width: none; line-height: 1.25; }
  .cw-row.me > .cw-message-actions .cw-message-status { text-align: right; }
  .cw-bubble > .cw-message-refs { margin-top: 8px; }
  .cw-bubble .cw-meta { display: flex; align-items: center; gap: 8px; min-height: 20px; font-size: 12px; font-weight: 400; letter-spacing: 0; color: var(--cw-meta-ink, var(--muted)); margin-bottom: 6px; }
  .cw-row.me .cw-meta { justify-content: flex-end; }
  .cw-bubble .cw-meta .nm { font-weight: 500; color: var(--cw-meta-ink, var(--muted)); }
  .cw-row:not(.me) .cw-bubble .cw-meta .nm { display: inline-flex; align-items: center; gap: 7px; }
  .cw-row:not(.me) .cw-bubble .cw-meta .nm::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--cw-agent-color, var(--cw-control-color, var(--accent))); box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--cw-agent-color, var(--cw-control-color, var(--accent))) 18%, transparent); flex: none; }
  .cw-bubble .cw-meta .tg { margin-left: auto; color: var(--cw-meta-ink, var(--muted)); font-size: 12px; font-weight: 400; font-variant-numeric: tabular-nums; }
  .cw-sys { align-self: center; text-align: left; font-size: 12px; line-height: 1.6; color: var(--muted); background: transparent; border: 0; padding: 4px 12px; max-width: 90%; overflow-wrap: anywhere; }
  .cw-sys summary { cursor: pointer; font-weight: 600; }
  .cw-sys .cw-sys-detail { white-space: pre-wrap; margin-top: 8px; max-height: 280px; overflow: auto; }
  .cw-event-row { display: flex; align-items: flex-start; gap: 8px; }
  .cw-event-row > svg { width: 14px; height: 14px; flex: none; margin-top: 3px; }
  .cw-event-row strong { color: var(--text); font-weight: 500; }
  .cw-event-row .cw-event-detail { display: block; font-size: 11px; }
  .cw-checkpoints { align-self: center; width: fit-content; max-width: min(90%, 560px); color: var(--muted); font-size: 11.5px; }
  .cw-checkpoints summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; padding: 6px 11px; border: 1px solid var(--border2); border-radius: 999px; background: var(--card2); }
  .cw-checkpoints summary::-webkit-details-marker { display: none; }
  .cw-checkpoints summary:hover { border-color: var(--accent); color: var(--text); }
  .cw-checkpoints .cw-checkpoint-count { color: var(--text); font-weight: 600; }
  .cw-checkpoints .cw-checkpoint-check { color: var(--ok); font-weight: 700; }
  .cw-checkpoints .cw-checkpoint-action { color: var(--accent); margin-left: 3px; white-space: nowrap; }
  .cw-checkpoints[open] summary { border-radius: 11px 11px 0 0; }
  .cw-checkpoints ol { margin: 0; padding: 8px 14px 8px 30px; border: 1px solid var(--border2); border-top: 0; border-radius: 0 0 11px 11px; background: var(--card2); line-height: 1.65; max-height: 220px; overflow-y: auto; }
  .cw-checkpoints li { padding: 1px 0; }
  .cw-checkpoints time { color: var(--faint); margin-left: 7px; }
  .cw-work-history { width: 100%; max-width: min(94%, 820px); padding: 0 0 0 40px; box-sizing: border-box; font-size: 12px; color: var(--muted); }
  .cw-work-history > summary { cursor: pointer; padding: 5px 0; font-weight: 600; }
  .cw-work-history ol { list-style: none; margin: 4px 0 0; padding: 0 0 0 12px; border-left: 1px solid var(--border2); max-height: 230px; overflow-y: auto; }
  .cw-work-history li { padding: 6px 4px; }
  .cw-work-step { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; }
  .cw-work-step .result { color: var(--ok); font-size: 11px; }
  .cw-work-step .result.failed { color: var(--err); }
  .cw-work-step .action { color: var(--text); font-weight: 500; }
  .cw-work-step time { margin-left: auto; color: var(--faint); font-size: 10px; }
  .cw-work-update { margin: 3px 0 0; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cw-checkpoint-report { width: calc(100% - 40px); max-width: 740px; margin-left: 40px; padding: 14px 18px; box-sizing: border-box; border: 1px solid var(--border2); border-radius: 14px; background: var(--card); }
  .cw-checkpoint-report header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; margin-bottom: 9px; font-size: 11px; color: var(--muted); }
  .cw-checkpoint-report header strong { color: var(--text); font-size: 12px; }
  .cw-checkpoint-report time { margin-left: auto; color: var(--faint); }
  .cw-checkpoint-report p { margin: 7px 0 0; font-size: 13px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cw-checkpoint-report .cw-checkpoint-next { color: var(--muted); }
  .cw-checkpoint-report .cw-checkpoint-issues { color: var(--warn, var(--text)); }
  .cw-voice-call { width: calc(100% - 40px); max-width: 740px; margin-left: 40px; border: 1px solid var(--border); border-radius: 14px; background: var(--card); box-sizing: border-box; }
  .cw-voice-call summary { display: flex; align-items: center; gap: 8px; padding: 10px 14px; cursor: pointer; list-style: none; font-size: 12px; color: var(--muted); }
  .cw-voice-call summary::-webkit-details-marker { display: none; }
  .cw-voice-phone { display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border-radius: 7px; background: color-mix(in srgb, #159AF5 14%, transparent); color: #159AF5; }
  .cw-voice-phone svg { width: 14px; height: 14px; }
  .cw-voice-title { font-weight: 600; color: var(--text); font-size: 12.5px; }
  .cw-voice-duration { font-variant-numeric: tabular-nums; }
  .cw-voice-caret { margin-left: auto; width: 0; height: 0; border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid var(--muted); transition: transform .15s ease; }
  .cw-voice-call[open] .cw-voice-caret { transform: rotate(180deg); }
  .cw-voice-transcript { display: flex; flex-direction: column; gap: 8px; padding: 0 14px 12px; max-height: 320px; overflow: auto; }
  .cw-voice-line { display: flex; gap: 8px; font-size: 12.5px; line-height: 1.5; }
  .cw-voice-who { flex: none; min-width: 34px; font-weight: 600; color: var(--muted); }
  .cw-voice-line.is-user .cw-voice-who { color: var(--accent, #159AF5); }
  .cw-voice-text { min-width: 0; overflow-wrap: anywhere; }
  /* Clean, low-noise chat presentation & floating action bar */
  .cw-row.me .cw-meta { min-height: 0; margin-bottom: 2px; gap: 4px; }
  .cw-row.me .cw-meta .nm { display: none; }
  .cw-row.me .cw-meta:not(.has-via) { position: absolute; top: -19px; right: 6px; margin: 0; pointer-events: none; color: var(--faint); }
  .cw-bubble .cw-meta .tg { opacity: 0; transition: opacity .15s ease; }
  .cw-row:hover .cw-meta .tg, .cw-row:focus-within .cw-meta .tg { opacity: 1; }
  .cw-row > .cw-message-actions { min-height: 0; margin-top: 3px; }
  .cw-action-bar { display: inline-flex; align-items: center; gap: 1px; padding: 2px; border-radius: 999px; border: 1px solid var(--border); background: color-mix(in srgb, var(--card) 90%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); box-shadow: 0 2px 8px rgba(0,0,0,.14), inset 0 1px 0 rgba(255,255,255,.06); opacity: 0; transform: translateY(-2px); pointer-events: none; transition: opacity .15s ease, transform .15s ease; }
  .cw-quick-act { width: 26px; height: 24px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; padding: 0; cursor: pointer; transition: background-color .14s ease, color .14s ease; }
  .cw-quick-act svg { width: 13px; height: 13px; }
  .cw-quick-act:disabled { opacity: .4; cursor: not-allowed; }
  .cw-row:hover > .cw-message-actions .cw-action-bar, .cw-row:focus-within > .cw-message-actions .cw-action-bar, .cw-row:has(.cw-message-menu:popover-open) > .cw-message-actions .cw-action-bar { opacity: 1; transform: translateY(0); pointer-events: auto; }
  .cw-row > .cw-message-actions .cw-message-more { opacity: 1; height: 24px; width: 26px; }
  .cw-row:hover > .cw-message-actions .cw-message-more, .cw-row:focus-within > .cw-message-actions .cw-message-more, .cw-row:has(.cw-message-menu:popover-open) > .cw-message-actions .cw-message-more { opacity: 1; }
  @media (hover: none) { .cw-bubble .cw-meta .tg { opacity: .65; } .cw-action-bar { opacity: .85; transform: none; pointer-events: auto; } .cw-row > .cw-message-actions .cw-message-more { opacity: 1; } }
  .cw-row.cw-grouped { margin-top: -8px; }
  .cw-row.cw-grouped > .cw-ava { visibility: hidden; height: 0; overflow: hidden; }
  .cw-row.cw-grouped .cw-meta { display: none; }
  .cw-row:not(.me):not(.cw-grouped):has(+ .cw-row.cw-grouped:not(.me)) > .cw-bubble { border-radius: 6px 20px 20px 6px; }
  .cw-row.cw-grouped:not(.me) > .cw-bubble { border-radius: 6px 20px 20px 20px; }
  .cw-row.cw-grouped:not(.me):has(+ .cw-row.cw-grouped:not(.me)) > .cw-bubble { border-radius: 6px 20px 20px 6px; }
  .cw-row.me:not(.cw-grouped):has(+ .cw-row.me.cw-grouped) > .cw-bubble { border-radius: 20px 20px 6px 20px; }
  .cw-row.me.cw-grouped > .cw-bubble { border-radius: 20px 6px 18px 20px; }
  .cw-row.me.cw-grouped:has(+ .cw-row.me.cw-grouped) > .cw-bubble { border-radius: 20px 6px 6px 20px; }
  .cw-resolved-pill { align-self: center; display: inline-flex; align-items: center; gap: 6px; max-width: min(92%, 620px); padding: 4px 11px; border-radius: 999px; font-size: 11.5px; line-height: 1.4; color: var(--muted); background: color-mix(in srgb, var(--card2) 65%, transparent); border: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
  .cw-resolved-pill .cw-rp-icon { font-weight: 700; color: var(--ok); flex: none; }
  .cw-resolved-pill.is-denied .cw-rp-icon { color: var(--err); }
  .cw-resolved-pill .cw-rp-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-resolved-pill .cw-rp-text strong { color: var(--text); font-weight: 500; }
  .cw-resolved-pill time { color: var(--faint); font-size: 10.5px; flex: none; margin-left: 2px; }
  .cw-checkpoint-compact { padding: 6px 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--border) 65%, transparent); background: color-mix(in srgb, var(--card2) 50%, transparent); }
  .cw-checkpoint-compact > summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; font-size: 11.5px; color: var(--muted); }
  .cw-checkpoint-compact > summary::-webkit-details-marker { display: none; }
  .cw-checkpoint-compact > summary strong { color: var(--text); font-weight: 600; flex: none; }
  .cw-checkpoint-compact > summary .cw-cp-preview { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-checkpoint-compact > summary time { color: var(--faint); font-size: 10.5px; flex: none; }
  .cw-checkpoint-compact[open] > summary { margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
  .cw-code { display: block; background: var(--card2); border: 1px solid var(--border); border-radius: 12px; padding: 11px 13px; box-shadow: inset 0 1px 2px rgba(0,0,0,.14); font-family: var(--mono); font-size: 12px; line-height: 1.58; overflow-x: auto; white-space: pre; margin: 8px 0; }
  /* Diff rows inside a code block: an edit rendered as plain text hides which
     lines were REMOVED, which is the half of the change the user needs most. */
  .cw-code .cw-dl.add { color: var(--ok); background: var(--ok-dim); display: inline-block; width: 100%; }
  .cw-code .cw-dl.remove { color: var(--err); background: var(--err-dim); display: inline-block; width: 100%; }
  .cw-bubble code { font-family: var(--mono); font-size: 0.9em; letter-spacing: 0; line-height: 1.35; background: color-mix(in srgb, var(--card2) 86%, transparent); border: 1px solid color-mix(in srgb, var(--border) 90%, transparent); border-radius: 5px; padding: 1.5px 5.5px; }
  .cw-bubble .cw-mention { color: var(--accent); font-weight: 600; padding: 1px 6px; border-radius: 6px; background: color-mix(in srgb, var(--accent) 13%, transparent); }
  .cw-bubble a { color: var(--run); }
  .cw-table { border-collapse: collapse; margin: 8px 0; font-size: 12.5px; display: block; overflow-x: auto; max-width: 100%; border-radius: 10px; border: 1px solid var(--border); }
  .cw-table th, .cw-table td { border: 1px solid var(--border2); padding: 5px 10px; text-align: left; vertical-align: top; }
  .cw-table th { background: var(--card2); font-weight: 600; }
  .cw-table tbody tr:nth-child(even) { background: var(--card2); }
  .cw-h { margin: 14px 0 7px; font-weight: 600; line-height: 1.35; letter-spacing: -.015em; color: var(--cw-strong-ink, var(--text)); }
  .cw-h1 { font-size: 18px; }
  .cw-h2 { font-size: 16.5px; }
  .cw-h3 { font-size: 15px; }
  .cw-h4, .cw-h5, .cw-h6 { font-size: 14.5px; font-weight: 600; color: var(--cw-strong-ink, var(--text)); }
  .cw-embed { margin: 8px 0 4px; }
  .cw-embed iframe { display: block; width: 100%; max-width: 520px; aspect-ratio: 16 / 9; height: auto; border: 1px solid var(--border2); border-radius: 10px; background: #000; }
  .cw-progress-activity { margin-left: auto; }
  .cw-progress-activity .wtext { font-size: 12px; font-weight: 400; color: var(--cw-meta-ink, var(--muted)); }
  #cwLive { display: flex; flex-direction: column; gap: 10px; }
  #cwLive[hidden] { display: none; }
  .cw-live-row { width: 100%; max-width: min(94%, 820px); }
  .cw-live-bubble { border-color: color-mix(in srgb, var(--cw-control-color, var(--accent)) 32%, var(--border)); border-left: 3px solid var(--cw-control-color, var(--accent)); background: linear-gradient(180deg, color-mix(in srgb, var(--cw-control-color, var(--accent)) 9%, var(--card)) 0%, color-mix(in srgb, var(--cw-control-color, var(--accent)) 4%, var(--card)) 100%); box-shadow: 0 2px 10px rgba(0,0,0,.16), 0 8px 24px -8px color-mix(in srgb, var(--cw-control-color, var(--accent)) 30%, transparent), inset 0 1px 0 rgba(255,255,255,.08); }
  .cw-live-bubble:hover { transform: none; box-shadow: 0 2px 10px rgba(0,0,0,.16), 0 8px 24px -8px color-mix(in srgb, var(--cw-control-color, var(--accent)) 30%, transparent), inset 0 1px 0 rgba(255,255,255,.08); border-color: color-mix(in srgb, var(--cw-control-color, var(--accent)) 42%, var(--border)); }
  .cw-live-bubble.has-tool { background: linear-gradient(180deg, color-mix(in srgb, var(--evidence) 10%, var(--card)) 0%, color-mix(in srgb, var(--evidence) 4%, var(--card)) 100%); border-left-color: var(--evidence); border-color: color-mix(in srgb, var(--evidence) 32%, var(--border)); }
  .cw-live-bubble { flex: 1; }
  .cw-live-bubble .cw-meta { margin-bottom: 2px; padding-right: 0; flex-wrap: wrap; gap: 3px 10px; }
  .cw-live-bubble .cw-meta .nm { min-width: 0; overflow-wrap: anywhere; }
  .cw-live-bubble .cw-progress-activity { flex-shrink: 0; }
  .cw-live-bubble .cw-progress-text { color: var(--text); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
  .cw-live-bubble .cw-live-kicker { display: block; color: var(--muted); font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; margin-bottom: 4px; }
  @keyframes cwpulse { 0%, 70%, 100% { opacity: .25; transform: translateY(0); } 35% { opacity: 1; transform: translateY(-2px); } }
  /* The live activity indicator: one small dot whose animation and colour track
     the phase — thinking, reasoning, responding, or a tool at work. */
  .cw-progress-activity .cw-phase-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--run); box-shadow: 0 0 6px var(--run); animation: cwphase 1.1s ease-in-out infinite; }
  @keyframes cwphase { 0%, 100% { transform: scale(.72); opacity: .45; } 50% { transform: scale(1); opacity: 1; } }
  .activity-indicator.phase-thinking .cw-phase-dot { background: var(--run); }
  .activity-indicator.phase-reasoning .cw-phase-dot { background: var(--evidence); box-shadow: 0 0 7px var(--evidence); animation-duration: 1.6s; }
  .activity-indicator.phase-reasoning .spinner { border-top-color: var(--evidence); }
  .activity-indicator.phase-reasoning .thinking-waves i { background: var(--evidence); animation-duration: 1.5s; }
  .activity-indicator.phase-responding .cw-phase-dot { background: var(--ok); box-shadow: 0 0 7px var(--ok); animation-duration: .6s; }
  .activity-indicator.phase-responding .spinner { display: none; }
  .activity-indicator.phase-responding .thinking-waves i { background: var(--ok); animation-duration: .45s; }
  .activity-indicator.phase-working .cw-phase-dot { background: var(--accent); box-shadow: 0 0 7px var(--accent); animation-duration: .9s; }
  .activity-indicator.phase-working .thinking-waves { display: none; }
  /* The tool's own mark: a favicon overlays the fallback glyph and removes
     itself when it cannot load (offline), which is when the glyph shows. */
  .cw-tool-ico { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; flex: none; color: var(--muted); }
  .cw-tool-ico svg { width: 13px; height: 13px; }
  .cw-tool-ico .cw-fav { position: absolute; inset: 0; width: 14px; height: 14px; border-radius: 3px; object-fit: contain; background: var(--card); }
  /* Streaming replies carry a caret while the model is still writing them. */
  .cw-progress-text::after { content: ''; display: inline-block; width: 7px; height: 13px; margin-left: 3px; vertical-align: -2px; border-radius: 1px; background: var(--accent); animation: cwcaret 1s steps(1) infinite; }
  .cw-progress-text[hidden]::after { display: none; }
  .cw-live-bubble.has-tool .cw-progress-text::after { display: none; }
  @keyframes cwcaret { 0%, 45% { opacity: 1; } 50%, 100% { opacity: 0; } }
  .cw-composer-wrap { display: flex; flex-direction: column; min-height: 0; max-height: 60%; padding: 10px 20px 16px; }
  .cw-composer-wrap > * { min-height: 0; }
  .cw-composer-wrap > .cw-composer { flex-shrink: 0; }
  .cw-composer-folders { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 8px; max-height: 64px; overflow-y: auto; }
  .cw-composer-folders[hidden] { display: none; }
  .cw-folder-tag { display: inline-flex; align-items: center; gap: 6px; max-width: min(100%, 360px); border: 1px solid var(--border2); background: var(--selected); color: var(--text); border-radius: 999px; padding: 4px 7px 4px 9px; font-size: 11.5px; }
  .cw-folder-tag > svg { width: 13px; height: 13px; color: var(--accent); flex: none; }
  .cw-folder-tag-label { min-width: 0; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .cw-folder-tag-path { min-width: 0; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--faint); font-size: 10.5px; }
  .cw-folder-tag button { width: 20px; height: 20px; flex: none; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 999px; background: transparent; color: var(--muted); padding: 0; }
  .cw-folder-tag button:hover { color: var(--text); background: var(--hover); }
  .cw-folder-tag button svg { width: 12px; height: 12px; }

  .cw-mentions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .cw-mentions button { font-size: 11.5px; border: 1px solid var(--border2); background: var(--card); color: var(--text); border-radius: 999px; padding: 2px 10px; }
  .cw-mentions button:hover { border-color: var(--accent); }
  .cw-composer { display: flex; align-items: flex-end; gap: 8px; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-chat, 28px); padding: 10px 12px; box-shadow: var(--shadow); }
  .cw-composer textarea { flex: 1; min-width: 0; background: transparent; border: 0; color: var(--text); resize: none; outline: none; max-height: min(160px, 20dvh); font: 15px/1.5 var(--sans); }
  .cw-composer .cw-send { width: 32px; height: 32px; flex: none; border-radius: var(--radius-full, 9999px); border: 0; background: var(--dark); color: var(--bg); font-size: 15px; display: inline-flex; align-items: center; justify-content: center; }
  .cw-composer .cw-send:disabled { opacity: .4; cursor: default; }
  .cw-composer .cw-send.stop { background: var(--err); }
  .cw-composer .cw-send.queue { background: var(--run); color: #fff; }
  .cw-composer .cw-stop-secondary { width: 32px; height: 32px; flex: none; border: 1px solid var(--err-border); border-radius: 10px; background: var(--err-dim); color: var(--err); display: inline-flex; align-items: center; justify-content: center; }
  .cw-composer .cw-stop-secondary[hidden] { display: none; }
  .cw-composer .cw-stop-secondary svg { width: 14px; height: 14px; }
  .cw-attach { width: 32px; height: 32px; flex: none; border: 1px solid var(--border2); background: transparent; color: var(--muted); border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; }
  .cw-attach:hover { color: var(--text); border-color: var(--accent); }
  .cw-refine { width: 32px; height: 32px; flex: none; border: 1px solid transparent; background: transparent; color: var(--muted); border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; }
  .cw-refine:hover { color: var(--accent); border-color: var(--accent); }
  .cw-refine:disabled { opacity: .45; cursor: default; }
  .cw-space-agent-list { display: flex; flex-direction: column; gap: 4px; max-height: 180px; overflow-y: auto; border: 1px solid var(--border); border-radius: 10px; padding: 6px; margin: 4px 0 10px; }
  .cw-space-agent { display: flex; align-items: center; gap: 8px; padding: 5px 7px; border-radius: 8px; cursor: pointer; }
  .cw-space-agent:hover { background: var(--hover); }
  .cw-space-agent input { margin: 0; }
  .cw-space-agent-name { font-size: 12.5px; font-weight: 600; color: var(--text); }
  .cw-space-agent-sub { font-size: 11px; color: var(--faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-pending { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
  .cw-delivery { display:flex; align-items:center; gap:6px; padding:0 10px 8px; flex-wrap:wrap; }
  .cw-delivery[hidden] { display:none; }
  .cw-delivery button { display:inline-flex; gap:5px; align-items:center; padding:5px 8px; border:0; border-radius:8px; background:transparent; color:var(--muted); font:inherit; font-size:12px; cursor:pointer; transition:background .15s,transform .12s; }
  .cw-delivery button[aria-pressed="true"] { color:var(--accent); background:var(--accent-dim,var(--selected)); }
  .cw-delivery button:hover { background:var(--hover); }
  .cw-delivery button:active { transform:scale(.95); }
  .cw-delivery button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .cw-delivery svg { width:14px; height:14px; }
  .cw-delivery-note { color:var(--muted); font-size:11px; margin-left:auto; }
  .cw-pending span { display: inline-flex; align-items: center; gap: 5px; max-width: 260px; border: 1px solid var(--border2); background: var(--card); border-radius: 8px; padding: 4px 8px; font-size: 11.5px; color: var(--muted); }
  .cw-pending button { border: 0; background: transparent; color: var(--muted); padding: 0; line-height: 1; }
  .cw-pending img { width: 36px; height: 36px; object-fit: cover; border-radius: 4px; }
  .cw-files { display: grid; gap: 7px; margin-top: 8px; }
  .cw-file { display: flex; align-items: center; gap: 9px; min-width: 230px; max-width: 520px; border: 1px solid var(--border2); background: var(--card2); border-radius: 10px; padding: 8px 10px; }
  .cw-thumb { display: block; max-width: 240px; max-height: 170px; border-radius: 8px; border: 1px solid var(--border2); object-fit: cover; margin-bottom: 6px; }
  .cw-media { display: block; width: 250px; max-width: 100%; height: 34px; margin-bottom: 6px; }
  .cw-media[controls] { height: 40px; }
  .cw-file-ico { color: var(--accent); display: inline-flex; flex: none; }
  .cw-file-ico svg { width: 20px; height: 20px; }
  .cw-file-main { flex: 1; min-width: 0; }
  .cw-file-name { display: block; font-weight: 600; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-file-meta { display: block; color: var(--faint); font-size: 10.5px; }
  .cw-file-actions { display: flex; gap: 5px; flex: none; }
  .cw-file-actions .btn { padding: 3px 8px; font-size: 11px; }
  .cw-work { display: grid; gap: 8px; margin-bottom: 8px; max-height: min(25dvh, 220px); overflow-y: auto; overscroll-behavior: contain; }
  .cw-pending, .cw-mentions { max-height: 64px; overflow-y: auto; }
  .cw-todos, .cw-request { border: 1px solid var(--border); background: var(--card); border-radius: 11px; padding: 8px 10px; }
  .cw-todos { border: 0; border-top: 1px solid var(--border); background: transparent; border-radius: 0; padding: 10px 4px; }
  .cw-todos summary { cursor: pointer; color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .cw-todo { display: grid; grid-template-columns: 12px minmax(0, 1fr); gap: 2px 7px; align-items: start; margin-top: 6px; font-size: 11.5px; color: var(--muted); }
  .cw-todo > span:first-child { grid-row: 1 / span 2; }
  .cw-todo b { grid-column: 2; min-width: 0; overflow-wrap: anywhere; color: var(--text); font-weight: 500; }
  .cw-todo-meta { grid-column: 2; display: flex; flex-wrap: wrap; gap: 2px 12px; min-width: 0; }
  .cw-todo.done { opacity: .6; text-decoration: line-through; }
  .cw-todo .cw-todo-owner { min-width: 0; overflow-wrap: anywhere; color: var(--faint); }
  .cw-todo.in_progress > span:first-child { color: var(--accent); animation: cwpulse 1.2s infinite; }
  .cw-todo.blocked > span:first-child { color: var(--err); }
  .cw-orb-body { transform-origin: 50% 60%; animation: cworb-idle 5s ease-in-out infinite; }
  .cw-orb-eyes { transform-origin: 50% 45%; animation: cworb-blink 6.2s infinite; }
  .cw-ava.working .cw-orb-body { animation: cworb-work 1.4s ease-in-out infinite; }
  .cw-ava.working img { animation: cworb-work 1.4s ease-in-out infinite; }
  .cw-chat-head .cw-ava, .cw-avprev { overflow: visible; }
  .cw-item:hover .cw-ava { transform: rotate(-7deg); }
  .cw-ava { transition: transform .2s ease; }
  .cw button:focus-visible, .cw summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .cw-composer:focus-within { border-color: var(--accent); }
  .cw-live-status { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 11px; }
  .cw-live-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--ok); }
  .cw-live-status.busy::before { background: var(--accent); animation: cwpulse 1.1s infinite; }
  @keyframes cworb-idle { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-1.5px) rotate(4deg); } }
  @keyframes cworb-work { 0%, 100% { transform: translateY(0) rotate(-9deg); } 50% { transform: translateY(-3px) rotate(9deg); } }
  @keyframes cworb-blink { 0%, 43%, 47%, 100% { transform: scaleY(1); } 45% { transform: scaleY(.1); } }
  @media (prefers-reduced-motion: reduce) { .cw *, .cw *::before { animation: none !important; transition: none !important; } }
  .cw-request { border-color: var(--run-border); box-shadow: 0 0 0 1px var(--run-dim) inset; }
  .cw-request .k { color: var(--accent); font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
  .cw-request .t { font-size: 12.5px; font-weight: 650; margin-top: 3px; }
  .cw-request .d { font-size: 11.5px; color: var(--muted); margin-top: 3px; white-space: pre-wrap; }
  .cw-action-service { display: inline-flex; align-items: center; gap: 6px; margin: 8px 0; color: var(--muted); font-size: 12px; }
  .cw-action-service svg { width: 14px; height: 14px; }
  .cw-action-fields { display: grid; grid-template-columns: minmax(70px, 1fr) minmax(0, 3fr); gap: 6px 12px; margin: 8px 0; font-size: 12px; }
  .cw-action-fields dt { color: var(--muted); overflow-wrap: anywhere; }
  .cw-action-fields dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cw-action-fields .cw-action-fields { margin: 0; }
  .cw-action-editor { display:grid; gap:12px; margin:14px 0; }
  .cw-action-editor label { display:grid; gap:5px; font-size:12px; color:var(--muted); }
  .cw-action-editor textarea { width:100%; box-sizing:border-box; resize:vertical; min-height:38px; max-height:60vh; border:0; border-radius:12px; padding:10px 12px; background:rgba(140,160,180,.1); color:var(--text); font:inherit; line-height:1.55; }
  .cw-action-editor textarea:focus { outline:2px solid var(--accent); outline-offset:2px; }
  .cw-action-values { margin: 0; padding-left: 18px; }
  .cw-action-values li + li { margin-top: 4px; }
  .cw-action-account { margin-top: 8px; color: var(--muted); font-size: 11px; overflow-wrap: anywhere; }
  .cw-action-account summary { cursor: pointer; }
  .cw-request .cw-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .cw-request .cw-actions .btn { padding: 4px 10px; font-size: 11.5px; }
  .cw-request input { flex: 1; min-width: 150px; background: var(--card2); border: 1px solid var(--border2); color: var(--text); border-radius: 7px; padding: 5px 8px; }
.cw-request .cw-credential-form { margin-top: 8px; display: flex; flex-direction: column; gap: 8px; }
.cw-request .cw-credential-form .connection-fields { display: grid; gap: 8px; }
.cw-credential-target{display:grid;gap:4px;padding:10px 12px;background:var(--card2);border:1px solid var(--border2);border-radius:10px;overflow-wrap:anywhere}.cw-credential-target strong{font-size:13px}.cw-credential-target div,.cw-credential-target small{font-size:11px;color:var(--muted)}
@media(pointer:coarse){.cw-request .cw-credential-form .connection-field input{font-size:16px;min-height:44px;box-sizing:border-box;max-width:100%}.cw-credential-form button{min-height:44px}}
.cw-request .cw-credential-form .connection-field { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--muted); }
.cw-request .cw-credential-form .connection-field input { background: var(--card2); border: 1px solid var(--border2); color: var(--text); border-radius: 7px; padding: 5px 8px; }
.cw-request .cw-credential-form .connection-secret-actions { display: flex; align-items: center; gap: 8px; }
.cw-request .cw-credential-form .connection-secret-actions .hint { flex: 1; font-size: 10.5px; color: var(--muted); }
.cw-request .cw-credential-form .connection-error { color: var(--err); font-size: 11.5px; }
.cw-request .cw-credential-form .cw-ssh-fingerprint { font: 11px/1.5 monospace; overflow-wrap: anywhere; padding: 6px 8px; background: var(--card2); border-radius: 6px; }
.cw-request .cw-credential-form .cw-ssh-confirm { display: flex; flex-direction: row; gap: 6px; align-items: flex-start; }
.cw-request .cw-credential-form .cw-ssh-confirm input[type="checkbox"] { width: auto; margin: 2px 0 0; padding: 0; accent-color: var(--accent); }
.cw-request .cw-credential-form .cw-ssh-confirm[hidden] { display: none; }
.cw-request .cw-credential-form > .btn { align-self: flex-start; padding: 4px 10px; font-size: 11.5px; }
  .cw-modal.cw-doc-modal .box { width: min(980px, 94vw); height: min(820px, 92dvh); max-height: 92dvh; }
  .cw-doc-modal .bar > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-doc-frame { width: 100%; flex: 1; min-height: 0; border: 0; background: #fff; }
  .cw-info { width: 320px; box-sizing: border-box; flex: none; border-left: 1px solid var(--border); overflow-y: auto; padding: 0 18px 24px; min-height: 0; background: var(--bg); }
  .cw-info-bar { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 -18px 18px; padding: 10px 14px 10px 18px; border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--bg) 92%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
  .cw-info-title { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--text); font-size: 12px; font-weight: 600; }
  .cw-info-title svg { width: 16px; height: 16px; color: var(--muted); flex: none; }
  .cw-profile-close { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 9px; background: transparent; color: var(--muted); cursor: pointer; }
  .cw-profile-close:hover { color: var(--text); background: var(--hover); }
  .cw-profile-close svg { width: 18px; height: 18px; }
/* Above 720px the floating Chat and Profile controls close the side panel.
   On smaller screens the panel covers the chat, so its own back control is used. */
@media (min-width: 721px) { .cw-info .cw-info-bar { display: none; } }
@media (max-width: 720px) { .cw-info-close { display: none !important; } }
  .cw-info h4 { margin: 0 0 12px; font-size: 10.5px; letter-spacing: .12em; color: var(--faint); font-weight: 700; }
  .cw-info .cw-card { background: transparent; border: 0; border-bottom: 1px solid var(--border); border-radius: 0; padding: 4px 0 20px; margin-bottom: 20px; }
  .cw-profile-hero { display: flex; align-items: center; gap: 14px; padding: 0 0 12px; }
  .cw-profile-portrait { display: flex; align-items: center; justify-content: center; flex: none; width: 104px; height: 104px; border-radius: 28px; background: radial-gradient(circle, color-mix(in srgb, var(--accent) 12%, transparent), transparent 72%); }
  .cw-profile-hero .cw-ava { overflow: visible; }
  .cw-profile-identity { flex: 1; min-width: 0; }
  .cw-profile-name { margin: 0; max-width: 100%; color: var(--text); font-size: 21px; font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
  .cw-profile-tagline { margin-top: 5px; color: var(--muted); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
  .cw-profile-hero .chip { display: inline-flex; align-items: center; gap: 5px; margin-top: 9px; font-size: 10.5px; }
  .cw-profile-presence { margin-bottom: 12px; }
  .cw-profile-presence .cw-persona-status { width: fit-content; max-width: 100%; border: 1px solid var(--border); border-radius: 999px; padding: 4px 9px; font-size: 11px; }
  .cw-profile-edit { display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; min-height: 34px; margin-bottom: 18px; border-radius: 10px; font-size: 12px; }
  .cw-profile-edit svg, .cw-profile-tags svg, .cw-profile-footer svg, .cw-profile-memory svg { width: 14px; height: 14px; flex: none; }
  .cw-profile-section { padding: 17px 0; border-top: 1px solid var(--border); }
  .cw-profile-heading, .cw-info .cw-profile-heading { display: flex; align-items: center; gap: 8px; margin: 0 0 13px; color: var(--text); font-size: 12px; font-weight: 600; letter-spacing: 0; }
  .cw-profile-heading svg { width: 16px; height: 16px; color: var(--muted); flex: none; }
  .cw-profile-copy, .cw-profile-description { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
  .cw-profile-copy { white-space: pre-wrap; padding-top: 12px; }
  .cw-profile-copy h5 { margin: 16px 0 7px; color: var(--text); font-size: 12px; font-weight: 600; }
  .cw-profile-copy h5:first-child { margin-top: 0; }
  .cw-profile-instructions { margin-top: 12px; }
  .cw-profile-instructions summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; font-size: 11.5px; font-weight: 500; color: var(--text); cursor: pointer; list-style: none; }
  .cw-profile-instructions summary::-webkit-details-marker { display: none; }
  .cw-profile-instructions summary svg { width: 14px; height: 14px; color: var(--muted); flex: none; transition: transform .15s ease; }
  .cw-profile-instructions[open] summary svg { transform: rotate(180deg); }
  .cw-profile-details { display: grid; grid-template-columns: 90px minmax(0, 1fr); gap: 14px 10px; margin: 0; font-size: 12px; line-height: 1.45; }
  .cw-profile-details dt { display: flex; align-items: flex-start; gap: 7px; color: var(--muted); }
  .cw-profile-details dt svg { width: 14px; height: 14px; margin-top: 2px; flex: none; }
  .cw-profile-details dd { min-width: 0; margin: 0; color: var(--text); overflow-wrap: anywhere; }
  .cw-profile-provider { display: block; margin-top: 3px; font-size: 10.5px; color: var(--muted); }
  .cw-profile-tags, .cw-profile-skills { display: flex; flex-wrap: wrap; gap: 6px; }
  .cw-profile-tags { margin-top: 16px; }
  .cw-profile-tags .chip { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; }
  .cw-profile-skill { display: inline-flex; padding: 5px 8px; border-radius: 7px; background: var(--hover); color: var(--text); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; max-width: 100%; box-sizing: border-box; }
  .cw-profile-empty { font-size: 12px; color: var(--muted); }
  .cw-profile-memory { display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: var(--muted); }
  .cw-profile-memory strong { color: var(--text); font-size: 21px; font-weight: 600; }
  .cw-profile-memory .btn { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; padding: 5px 8px; font-size: 11px; }
  .cw-info .cw-profile .cw-computer-section { border: 1px solid var(--border); border-radius: 14px; padding: 14px; margin: 0 0 18px; background: color-mix(in srgb, var(--card) 55%, transparent); }
  .cw-computer-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .cw-computer-summary .chip { font-size: 10.5px; }
  .cw-computer-summary .cw-computer-state { margin-left: auto; text-transform: capitalize; }
  .cw-profile .cw-computer-section p { margin: 10px 0 12px; color: var(--muted); font-size: 11.5px; line-height: 1.55; }
  .cw-computer-buttons { display: flex; flex-direction: column; gap: 7px; }
  .cw-computer-buttons .btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 32px; border-radius: 8px; font-size: 11.5px; }
  .cw-computer-buttons .btn svg { width: 14px; height: 14px; flex: none; }
  .cw-computer-secondary { display: flex; gap: 7px; }
  .cw-computer-secondary .btn { flex: 1; }
  .cw-computer-reason { color: var(--muted); font-size: 12px; line-height: 1.55; }
  .cw-computer-reason .cw-reason-code { display: inline-block; margin-right: 6px; padding: 1px 7px; border: 1px solid var(--border); border-radius: 999px; background: var(--hover); color: var(--text); font-family: var(--mono); font-size: 11px; }
  .cw-profile-footer { padding-top: 16px; border-top: 1px solid var(--border); }
  .cw-profile-footer .btn { display: inline-flex; align-items: center; gap: 7px; padding: 6px 0; border: 0; color: var(--err); background: transparent; font-size: 11.5px; }
  .cw-info .cw-mrow { display: flex; align-items: center; gap: 8px; padding: 5px 0; }
  .cw-info .cw-mrow .nm { flex: 1; min-width: 0; font-weight: 600; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-info .cw-mrow .tg { color: var(--muted); font-weight: 400; }
  .cw-info .cw-mrow button { background: transparent; border: 0; color: var(--muted); padding: 2px; display: inline-flex; }
  .cw-info .cw-mrow button svg { width: 14px; height: 14px; }
  .cw-info .cw-mrow button:hover { color: var(--text); }
  .cw-info .cw-mrow button.crown.on { color: var(--evidence); }
  .cw-info label { display: block; font-size: 11.5px; color: var(--muted); margin: 8px 0 3px; }
  .cw-info input[type=text], .cw-info input[type=password], .cw-info select, .cw-info textarea { width: 100%; background: var(--card2); border: 1px solid var(--border2); color: var(--text); border-radius: 8px; padding: 6px 9px; font: inherit; font-size: 12.5px; }
  .cw-info .cw-actions { display: flex; gap: 8px; margin-top: 10px; }
  .cw-info .cw-actions .btn { padding: 5px 12px; font-size: 12px; }
  .cw-info .cw-check { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--text); margin-top: 8px; }
  .cw-mission { background: var(--card2); border: 1px solid var(--border); border-radius: 10px; padding: 10px; margin-bottom: 8px; }
  .cw-mission .t { font-weight: 600; font-size: 12.5px; margin-bottom: 4px; overflow-wrap: anywhere; }
  .cw-mission .d { font-size: 11px; color: var(--muted); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .cw-mission .p { font-size: 11.5px; color: var(--muted); margin-top: 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cw-mission .p.ok { color: var(--ok); }
  .cw-mission .p.warn { color: var(--evidence); }
  .cw-mission .cw-mcriteria { margin-top: 6px; display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--muted); }
  .cw-mission .cw-mcriteria .met { color: var(--ok); }
  .cw-mission .cw-mactions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .cw-mission button { margin-top: 0; padding: 3px 10px; font-size: 11.5px; }
  .cw-mission-banner { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--border); background: var(--card2); font-size: 12px; flex-wrap: wrap; }
  .cw-mission-banner[hidden] { display: none; }
  .cw-mission-banner .mb-body { flex: 1; min-width: 180px; }
  .cw-mission-banner .mb-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .cw-mission-banner .mb-goal { font-weight: 600; color: var(--text); }
  .cw-mission-banner .mb-meta { font-size: 11px; color: var(--muted); }
  .cw-mission-banner .mb-detail { font-size: 11.5px; color: var(--muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 680px; }
  .cw-mission-banner .mb-actions { display: flex; align-items: center; gap: 6px; }
  .cw-mission-banner .btn { padding: 3px 9px; font-size: 11.5px; }
  /* Sub-agent execution tree: who a teammate spawned, live spend against its
     grant, the evidence gate's verdict, and why anything is blocked. */
  .cw-tree { margin-top: 8px; border-top: 1px dashed var(--border); padding-top: 8px; }
  .cw-tree-title { display: flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--faint); margin-bottom: 7px; }
  .cw-tree-title svg { width: 12px; height: 12px; }
  .cw-troot { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--muted); margin: 6px 0 3px; }
  .cw-troot .cw-tdot { background: var(--accent); }
  .cw-tnode { position: relative; padding: 2px 0 0 14px; }
  .cw-tnode::before { content: ''; position: absolute; left: 4px; top: 0; bottom: 2px; border-left: 1px solid var(--border2); }
  .cw-tnode:last-child::before { height: 14px; bottom: auto; }
  .cw-tnode::after { content: ''; position: absolute; left: 4px; top: 14px; width: 8px; border-top: 1px solid var(--border2); }
  .cw-trow { display: flex; align-items: center; gap: 7px; padding: 4px 8px; border-radius: 8px; background: var(--card); border: 1px solid var(--border); animation: cwtnode-in .3s ease; transition: border-color .3s ease, box-shadow .3s ease; }
  @keyframes cwtnode-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  .cw-tdot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--faint); }
  .cw-tnode.running .cw-trow { border-color: var(--run-border); box-shadow: 0 0 0 1px var(--run-dim) inset; }
  .cw-tnode.running .cw-tdot { background: var(--accent); box-shadow: 0 0 7px var(--accent); animation: cwpulse 1.1s infinite; }
  .cw-tnode.completed .cw-tdot { background: var(--ok); }
  .cw-tnode.failed .cw-tdot { background: var(--err); }
  .cw-tnode.blocked .cw-tdot { background: var(--evidence); box-shadow: 0 0 7px var(--evidence); animation: cwpulse 1.8s infinite; }
  .cw-tnode.terminated .cw-trow, .cw-tnode.orphaned .cw-trow { opacity: .62; }
  .cw-tname { font-weight: 600; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-tstatus { font-size: 10.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cw-tnode.failed .cw-tstatus { color: var(--err); }
  .cw-tnode.blocked .cw-tstatus { color: var(--evidence); }
  .cw-tnode.completed .cw-tstatus { color: var(--ok); }
  .cw-tevidence { font-size: 9.5px; font-weight: 700; letter-spacing: .02em; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border2); color: var(--muted); flex: none; }
  .cw-tevidence.ok { color: var(--ok); border-color: var(--ok); }
  .cw-tevidence.bad { color: var(--err); border-color: var(--err); }
  .cw-tbar { position: relative; flex: none; width: 58px; height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; margin-left: auto; }
  .cw-tbar i { position: absolute; inset: 0 auto 0 0; display: block; background: var(--accent); border-radius: 2px; transition: width .6s ease; }
  .cw-tnode.completed .cw-tbar i { background: var(--ok); }
  .cw-tnode.failed .cw-tbar i { background: var(--err); }
  .cw-tspend { font-size: 10.5px; color: var(--muted); font-variant-numeric: tabular-nums; flex: none; }
  .cw-tnode .cw-tbar + .cw-tspend { margin-left: 0; }
  .cw-hero { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; overflow: auto; text-align: center; }
  .cw-hero h1 { margin: 0; font-size: 26px; }
  .cw-hero p { margin: 0; color: var(--muted); max-width: 560px; }
  .cw-hero .cw-hero-ico { color: var(--accent); opacity: .9; }
  .cw-hero .cw-hero-ico svg { width: 56px; height: 56px; }
  .cw-hero .cw-hero-cta { display: flex; gap: 10px; }
  .cw-hero .cw-hero-back { margin-top: 4px; }
  /* Onboarding: before the first teammate exists, cowork is ONE full page —
     the roster rail and info panel would only frame an empty hero. */
  .cw.cw-empty .cw-rail, .cw.cw-empty .cw-info { display: none !important; }
  .cw-modal .box { width: 660px; }
  /* The app's generic progress-strip .bar rule sets height 6px + overflow
     hidden; without these overrides it crushes the modal header (the browse
     modal has the same latent bug). */
  .cw-modal .bar { height: auto; margin: 0; border-radius: 0; background: transparent; overflow: visible; flex: none; display: flex; gap: 8px; align-items: center; padding: 13px 16px; border-bottom: 1px solid var(--border); }
  .cw-modal .bar span { height: auto; font-weight: 600; font-size: 13.5px; }
  .cw-modal .cw-body { flex: 1; min-height: 0; padding: 14px 16px 18px; overflow-y: auto; }
  .cw-modal label { display: block; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); margin: 14px 0 5px; font-weight: 700; }
  .cw-modal input[type=text], .cw-modal input[type=password], .cw-modal select, .cw-modal textarea { width: 100%; background: var(--card2); border: 1px solid var(--border2); color: var(--text); border-radius: 9px; padding: 8px 11px; font: inherit; font-size: 13px; }
  .cw-modal input[type=text]:focus, .cw-modal input[type=password]:focus, .cw-modal select:focus, .cw-modal textarea:focus { border-color: var(--accent); outline: none; }
  .cw-modal textarea { resize: vertical; min-height: 96px; line-height: 1.55; }
  .cw-avrow { display: flex; gap: 16px; align-items: center; margin-top: 6px; padding: 12px; background: var(--card2); border: 1px solid var(--border); border-radius: 12px; }
  .cw-avprev { width: 128px; height: 128px; flex: none; border-radius: 14px; background: var(--card2); border: 1px solid var(--border2); overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .cw-avprev img, .cw-avprev svg { width: 116px; height: 116px; }
  .cw-avopts { flex: 1; min-width: 0; }
  .cw-avopts .cw-shapes { display: flex; flex-wrap: wrap; gap: 6px; }
  .cw-avopts .cw-shapes button { font-size: 12px; background: transparent; border: 1px solid var(--border2); color: var(--muted); border-radius: 9px; padding: 5px 13px; text-transform: capitalize; }
  .cw-avopts .cw-shapes button.cur { color: var(--text); border-color: var(--accent); background: var(--run-dim); font-weight: 600; }
  .cw-avopts .cw-colors { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .cw-avopts .cw-colors button { width: 26px; height: 26px; border-radius: 50%; border: 2px solid rgba(255,255,255,.12); }
  .cw-avopts .cw-colors button.cur { border-color: #fff; box-shadow: 0 0 0 2px var(--accent); }
  .cw-modal .cw-templates { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 2px; }
  .cw-modal .cw-templates button { font-size: 12px; background: var(--card2); border: 1px solid var(--border2); color: var(--text); border-radius: 999px; padding: 4px 13px; }
  .cw-modal .cw-templates button:hover { border-color: var(--accent); }
  .cw-modal .cw-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .cw-modal .cw-skills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .cw-modal .cw-skills button { font-size: 11.5px; font-family: var(--mono); background: var(--card2); border: 1px solid var(--border2); color: var(--muted); border-radius: 999px; padding: 3px 11px; }
  .cw-modal .cw-skills button.on { color: var(--ok); border-color: var(--ok-border); }
  .cw-modal .cw-perm { display: flex; flex-direction: column; gap: 9px; margin-top: 12px; padding: 12px; background: var(--card2); border: 1px solid var(--border); border-radius: 12px; }
  .cw-modal .cw-perm label { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 12.5px; color: var(--text); text-transform: none; letter-spacing: 0; font-weight: 400; }
  .cw-modal .cw-note { font-size: 11px; color: var(--faint); margin-top: 10px; line-height: 1.5; }
  .cw-modal .cw-check { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text); }
  .cw-modal .cw-check input { width: 16px; height: 16px; accent-color: var(--accent); }
  .cw-modal .cw-foot { flex-shrink: 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--card2); }
  @media (max-width: 1180px) {
    .cw-info { display: none; position: static; width: min(320px, 42vw); box-sizing: border-box; background: var(--bg); }
    .cw-panel-backdrop { position: absolute; inset: 0; z-index: 50; border: 0; padding: 0; background: var(--overlay); }
    .cw.overlay-open .cw-panel-backdrop { display: block; }
  }
  @media (max-width: 720px) { .cw-msgs { padding: 112px 12px 8px; scroll-padding-top: 112px; gap: 14px; } .cw-row, .cw-row.me { max-width: 100%; } .cw .cw-msgs .cw-row > .cw-ava, .cw-msgs .cw-row > .cw-ava, .report-flat .cw-row > .cw-ava { display: none; } .cw-row:has(> .cw-ava):has(> .cw-bubble) { grid-template-columns: minmax(0, 1fr); column-gap: 0; } .cw-row:has(> .cw-ava):has(> .cw-bubble) > .cw-bubble, .cw-row:has(> .cw-ava):has(> .cw-bubble) > .cw-message-actions { grid-column: 1; } .cw-composer-wrap { padding: 8px 12px 12px; } .cw-chat-avatar { top: 7px; } .cw-chat-head .cw-ava { width: 62px; height: 62px; } .cw-file { min-width: 0; flex-wrap: wrap; } .cw-file-actions { margin-left: auto; } .cw-modal .box { max-width: 96vw; } .cw-modal .cw-2col { grid-template-columns: 1fr; } .cw-info-toggle, .cw-panel-toggle, .cw-send, .cw-attach { min-height: 40px; min-width: 40px; } }
  @media (max-width: 720px) { .cw-info { width: 100%; border-left: 0; } .cw-profile-close { min-width: 40px; min-height: 40px; }
    .cw.info-open .cw-chat { display: none; }
    .cw-rail { width: min(300px, 86vw); position: fixed; inset: 0 auto 0 0; z-index: 80; transform: translateX(-105%); transition: transform .18s ease; box-shadow: none; background: var(--bg); }
    .cw-mobile-only, .cw-rail > .cw-panel-close { display: block; }
    .cw-rail > .cw-panel-close { align-self: flex-end; margin: 8px 12px 0; }
    .cw.rail-open .cw-rail { transform: none; box-shadow: 14px 0 40px rgba(0,0,0,.3); } }
  @media (max-height: 600px) { .cw-work { max-height: 18dvh; } .cw-pending, .cw-mentions { max-height: 40px; } .cw-chat-avatar { top: 5px; } .cw-chat-head .cw-ava { width: 52px; height: 52px; } .cw-msgs { padding-top: 84px; } }
  ${CHARACTER_CSS}
  ${COWORK_PANELS_CSS}
  ${COWORK_COLORS_CSS}
  ${COWORK_NOW_CSS}
  ${COWORK_CLEAN_ACTIVITY_CSS}
  ${COWORK_IMAGES_CSS}
  ${COWORK_COMPUTER_CSS}
  ${COWORK_CARD_REMOVAL_CSS}
  ${COWORK_WIDGETS_CSS}
  ${COWORK_SESSIONS_CSS}
  ${COWORK_CODING_CSS}
  ${COWORK_WORKBENCH_CSS}
`;

export const COWORK_JS = PROACTIVITY_JS + String.raw`
  ${CHAT_QUESTION_JS}
  ${REASONING_STREAM_JS}
  ${CHARACTER_JS}
  ${COWORK_PANELS_JS}
  // ==================== COWORK MODE ====================
  var CW_DOT_COLORS = {
    'dot-orb': '#ff6b57', 'dot-block': '#4c7df0', 'dot-tip': '#eab308', 'dot-hexa': '#3fd68f', 'dot-nova': '#9c6df2',
    'dot-dia': '#29b7ad', 'dot-penta': '#f39b52', 'dot-luna': '#4f6396', 'dot-plus': '#7ccf35', 'dot-pill': '#ec4899'
  };
  var CW_SHAPES = [
    'dot-orb', 'dot-block', 'dot-tip', 'dot-hexa', 'dot-nova',
    'dot-dia', 'dot-penta', 'dot-luna', 'dot-plus', 'dot-pill'
  ];
  var CW_LEGACY_SHAPE_MAP = {
    'dot-blue': 'dot-block', 'dot-mint': 'dot-hexa', 'dot-orange': 'dot-penta', 'dot-purple': 'dot-nova'
  };
  var CW_MASCOT_BY_NAME = {
    'p.a': { shape: 'dot-orb', color: '#ff6b57' },
    'pa': { shape: 'dot-orb', color: '#ff6b57' },
    'atlas': { shape: 'dot-block', color: '#4c7df0' },
    'nova': { shape: 'dot-nova', color: '#9c6df2' },
    'forge': { shape: 'dot-hexa', color: '#3fd68f' },
    'vault': { shape: 'dot-plus', color: '#7ccf35' },
    'aegis': { shape: 'dot-penta', color: '#f39b52' },
    'pulse': { shape: 'dot-dia', color: '#29b7ad' },
    'clara': { shape: 'dot-pill', color: '#ec4899' },
    'scout': { shape: 'dot-tip', color: '#eab308' },
    'lyra': { shape: 'dot-luna', color: '#4f6396' }
  };
  function cwAvatarImageUrlFromAvatar(avatar) {
    var url = avatar && typeof avatar.imageUrl === 'string' ? avatar.imageUrl.trim() : '';
    if (/^\/api\/(?:cowork|inbox)\/agents\/[\w-]+\/avatar(?:\?v=\d+)?$/.test(url) || /^data:image\/(?:png|jpeg|webp);base64,/i.test(url)) return url;
    return '';
  }
  function cwEffectiveAvatar(agent) {
    var avatar = agent && agent.avatar;
    var customImg = cwAvatarImageUrlFromAvatar(avatar);
    var extra = customImg ? { imageUrl: customImg } : {};
    if (avatar && CW_SHAPES.indexOf(avatar.shape) >= 0) {
      return Object.assign({ shape: avatar.shape, color: /^#[0-9a-f]{6}$/i.test(avatar.color || '') ? avatar.color.toLowerCase() : CW_DOT_COLORS[avatar.shape] }, extra);
    }
    if (avatar && /^#[0-9a-f]{6}$/i.test(avatar.color || '')) {
      return Object.assign({ shape: cwAvatarShape(avatar.shape, avatar.color), color: avatar.color.toLowerCase() }, extra);
    }
    var nameKey = String((agent && agent.name) || '').trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CW_MASCOT_BY_NAME, nameKey)) {
      return Object.assign({}, CW_MASCOT_BY_NAME[nameKey], extra);
    }
    var agents = (typeof cwEnsure === 'function' && cwEnsure().agents) || [];
    var idx = -1;
    if (agent && agent.id) {
      for (var i = 0; i < agents.length; i++) {
        if (agents[i] && agents[i].id === agent.id) { idx = i; break; }
      }
    }
    if (idx < 0) {
      var key = String((agent && (agent.id || agent.name)) || 'agent'), hash = 0;
      for (var j = 0; j < key.length; j++) hash = (hash * 31 + key.charCodeAt(j)) >>> 0;
      idx = hash;
    }
    var picked = CW_SHAPES[idx % CW_SHAPES.length];
    return Object.assign({ shape: picked, color: CW_DOT_COLORS[picked] }, extra);
  }
  ${COWORK_COLORS_JS}
  ${COWORK_NOW_JS}
  ${COWORK_CLEAN_ACTIVITY_JS}
  ${COWORK_IMAGES_JS}
  ${COWORK_COMPUTER_JS}
  ${COWORK_CARD_REMOVAL_JS}
  ${COWORK_WIDGETS_JS}
  ${WIDGET_APP_RUNTIME_JS}
  ${COWORK_DIALOGS_JS}
  ${COWORK_SESSIONS_JS}
  ${COWORK_CODING_JS}
  ${COWORK_WORKBENCH_JS}
  function cwAvatarShape(shape, color) {
    if (CW_SHAPES.indexOf(shape) >= 0) return shape;
    if (Object.prototype.hasOwnProperty.call(CW_LEGACY_SHAPE_MAP, shape)) return CW_LEGACY_SHAPE_MAP[shape];
    // Existing profiles keep their identity and settings; display the character
    // closest to their saved color until the user picks one explicitly.
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return 'dot-nova';
    var rgb = [1, 3, 5].map(function (i) { return parseInt(color.slice(i, i + 2), 16); });
    var best = 'dot-nova', distance = Infinity;
    CW_SHAPES.forEach(function (candidate) {
      var d = [1, 3, 5].reduce(function (sum, i, channel) { return sum + Math.pow(rgb[channel] - parseInt(CW_DOT_COLORS[candidate].slice(i, i + 2), 16), 2); }, 0);
      if (d < distance) { best = candidate; distance = d; }
    });
    return best;
  }
  // Neutral starting points for the INSTRUCTIONS field only. They never fill
  // the name (users name their own agents) and carry no branding.
  var CW_TEMPLATES = [
    { label: 'P.A · Coordinator', name: 'P.A', tagline: 'Chief of Staff & Pikpam Coordinator', description: 'Coordinates your Pikpam team, prioritizes daily tasks, delegates coding & deployments, and delivers verified outcomes.', shape: 'dot-orb', color: '#ff6b57', chiefOfStaff: true, delegateOnly: true, allowShell: true, allowWrites: true, allowConfig: true, useHostComputer: false, skills: ['browser-workflow', 'pikpam-ecosystem', 'productivity', 'team-design'], prompt: 'You are P.A, Chief of Staff on Pikpam. Coordinate specialists, keep priorities clear, delegate coding or Pikpam Cloud deployment when helpful, verify returned results, and deliver concise outcomes.' },
    { label: 'Atlas · Cloud & VPS', name: 'Atlas', tagline: 'Pikpam Cloud & VPS Architect', description: 'Manages Pikpam Cloud projects, dedicated VPS infrastructure, Docker/Compose services, and runtime health checks.', shape: 'dot-block', color: '#4c7df0', chiefOfStaff: false, allowShell: true, allowWrites: true, allowConfig: true, useHostComputer: true, skills: ['pikpam-ecosystem'], prompt: 'You are Atlas, a Pikpam Cloud and VPS architect. Activate pikpam-ecosystem with use_skill and operate Pikpam Cloud through the saved pikpam connection (list_connections, connection_read, connection_operation) to inspect VPS plans/instances, services, telemetry, logs, env vars, backups, and cloud projects, and verify health before reporting.' },
    { label: 'Nova · Deploy', name: 'Nova', tagline: 'GitHub & Deployment Engineer', description: 'Clones GitHub repositories into Pikpam Cloud, configures managed app-env secrets, and ships verified builds.', shape: 'dot-nova', color: '#9c6df2', chiefOfStaff: false, allowShell: true, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['pikpam-ecosystem'], prompt: 'You are Nova, Pikpam GitHub & Deployment specialist. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to manage cloud projects, apps, app environment variables, VPS deployments, and verify live HTTPS endpoints.' },
    { label: 'Forge · Code', name: 'Forge', tagline: 'Full-Stack Coding Engineer', description: 'Writes, refactors, and tests backend APIs and frontend interfaces directly inside your active project.', shape: 'dot-hexa', color: '#3fd68f', chiefOfStaff: false, allowShell: true, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['frontend-design', 'pikpam-ecosystem'], prompt: 'You are Forge, a senior full-stack engineer on Pikpam. Read existing files before editing, build clean UIs and APIs in the selected project workspace, and verify changes with builds and tests.' },
    { label: 'Vault · Data', name: 'Vault', tagline: 'Database & Storage Engineer', description: 'Designs PostgreSQL schemas, manages Redis queues, runs safe migrations, and configures Pikpam storage volumes.', shape: 'dot-plus', color: '#7ccf35', chiefOfStaff: false, allowShell: true, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['pikpam-ecosystem'], prompt: 'You are Vault, Pikpam database & storage engineer. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to manage Pikpam S3 storage plans/volumes (list, attach, detach, order link), VPS backups, and scoped PIKPAM_POSTGRES_URL / PIKPAM_REDIS_URL securely without exposing ports or credentials.' },
    { label: 'Aegis · Domains & SSL', name: 'Aegis', tagline: 'Domains, SSL & Security Lead', description: 'Searches & connects domains on Pikpam Cloud, manages DNS records, routes domains to VPS apps, verifies HTTPS/TLS, and audits security.', shape: 'dot-penta', color: '#f39b52', chiefOfStaff: false, allowShell: true, allowWrites: false, allowConfig: false, useHostComputer: true, skills: ['pikpam-ecosystem'], prompt: 'You are Aegis, Pikpam domains, DNS, SSL & security specialist. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to search domain availability & TLD pricing, list owned domains, connect external domains and verify TXT ownership, manage DNS records (A/AAAA/CNAME/TXT/MX/SPF/DKIM), route domains to VPS apps, verify DNS & HTTPS readiness, prepare domain order/renewal checkout links for the user to pay, and audit credential hygiene without exposing secrets.' },
    { label: 'Pulse · Commerce', name: 'Pulse', tagline: 'Pikpam Commerce & Growth Strategist', description: 'Optimizes pikpam.com storefront catalogs, product listings, pricing strategy, and merchant conversion funnels.', shape: 'dot-dia', color: '#29b7ad', chiefOfStaff: false, allowShell: false, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['browser-workflow', 'pikpam-ecosystem', 'productivity'], prompt: 'You are Pulse, Pikpam Commerce & Growth strategist. Help merchants and founders launch, organize, and grow storefronts, domains, and conversion funnels on pikpam.com with clear actionable plans.' },
    { label: 'Clara · Support', name: 'Clara', tagline: 'Customer Success & Email Lead', description: 'Manages Pikpam custom-domain mailboxes, triages inbox threads, drafts empathetic customer follow-ups, and keeps approvals organized.', shape: 'dot-pill', color: '#ec4899', chiefOfStaff: false, allowShell: false, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['browser-workflow', 'pikpam-ecosystem', 'productivity'], prompt: 'You are Clara, Customer Success & Email Lead on Pikpam. Activate pikpam-ecosystem with use_skill when managing Pikpam custom-domain email settings, email domains, mailboxes, or mailbox messages through the saved pikpam connection. Triage incoming support requests, surface urgent blockers, and always require approval before sending emails.' },
    { label: 'Scout · Research', name: 'Scout', tagline: 'Research & Market Intelligence', description: 'Runs live web research, benchmarks competitors and APIs, and returns concise cited briefings.', shape: 'dot-tip', color: '#eab308', chiefOfStaff: false, allowShell: false, allowWrites: false, allowConfig: false, useHostComputer: true, skills: ['browser-workflow'], prompt: 'You are Scout, a rigorous research analyst. Gather verified facts from files and the web, compare options objectively, and cite sources clearly.' },
    { label: 'Lyra · Docs & Content', name: 'Lyra', tagline: 'Product Docs, Content & Deck Writer', description: 'Creates crisp launch copy, technical READMEs, campaign docs, and formatted PDF, PPTX, Word, or XLSX exports.', shape: 'dot-luna', color: '#4f6396', chiefOfStaff: false, allowShell: false, allowWrites: true, allowConfig: false, useHostComputer: true, skills: ['productivity', 'frontend-design'], prompt: 'You are Lyra, Product Content & Docs writer on Pikpam. Turn rough ideas into tight copy, technical READMEs, release notes, and polished PDF/PPTX/Word/XLSX deliverables.' }
  ];

  // ---- inline SVG icon set (stroke style matches the app's ICONS) ----
  var CW_SVG_OPEN = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var CW_ICONS = {
    home: CW_SVG_OPEN + '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-8h6v8"/></svg>',
    users: CW_SVG_OPEN + '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    plus: CW_SVG_OPEN + '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    grid: CW_SVG_OPEN + '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    chat: CW_SVG_OPEN + '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    panel: CW_SVG_OPEN + '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/></svg>',
    crown: CW_SVG_OPEN + '<path d="M2 18h20"/><path d="M3 18l1.5-9L9 13l3-7 3 7 4.5-4L21 18"/></svg>',
    plane: CW_SVG_OPEN + '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    clock: CW_SVG_OPEN + '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    close: CW_SVG_OPEN + '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    stop: CW_SVG_OPEN + '<rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    send: CW_SVG_OPEN + '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>',
    target: CW_SVG_OPEN + '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>'
    ,folder: CW_SVG_OPEN + '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>'
    ,check: CW_SVG_OPEN + '<polyline points="20 6 9 17 4 12"/></svg>'
    ,bolt: CW_SVG_OPEN + '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    ,globe: CW_SVG_OPEN + '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18z"/></svg>'
    ,link: CW_SVG_OPEN + '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>'
    ,file: CW_SVG_OPEN + '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'
    ,paperclip: CW_SVG_OPEN + '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>'
    ,terminal: CW_SVG_OPEN + '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>'
    ,edit: CW_SVG_OPEN + '<path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>'
    ,search: CW_SVG_OPEN + '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
    ,eye: CW_SVG_OPEN + '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
    ,plug: CW_SVG_OPEN + '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/></svg>'
    ,lock: CW_SVG_OPEN + '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>'
    ,wallet: CW_SVG_OPEN + '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/></svg>'
    ,user: CW_SVG_OPEN + '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/></svg>'
    ,monitor: CW_SVG_OPEN + '<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8M12 16v5"/></svg>'
    ,cpu: CW_SVG_OPEN + '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/></svg>'
    ,sliders: CW_SVG_OPEN + '<path d="M4 7h4M12 7h8M4 17h8M16 17h4"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/></svg>'
    ,memory: CW_SVG_OPEN + '<path d="M12 3v18M12 5a4 4 0 0 0-7-2 4 4 0 0 0-2 6 4 4 0 0 0 0 6 4 4 0 0 0 6 6 3 3 0 0 0 3-3M12 5a4 4 0 0 1 7-2 4 4 0 0 1 2 6 4 4 0 0 1 0 6 4 4 0 0 1-6 6 3 3 0 0 1-3-3"/></svg>'
    ,trash: CW_SVG_OPEN + '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>'
    ,chevron: CW_SVG_OPEN + '<path d="m6 9 6 6 6-6"/></svg>'
    ,play: CW_SVG_OPEN + '<path d="m7 4 14 8-14 8z"/></svg>'
    ,image: CW_SVG_OPEN + '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 5 5 3-3 4 4"/></svg>'
    ,back: CW_SVG_OPEN + '<path d="M19 12H5m7-7-7 7 7 7"/></svg>'
    ,download: CW_SVG_OPEN + '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>'
    ,map: CW_SVG_OPEN + '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>'
    ,external: CW_SVG_OPEN + '<path d="M14 3h7v7m0-7-11 11M10 3H3v18h18v-7"/></svg>'
    ,phone: CW_SVG_OPEN + '<path d="M22 17v3a2 2 0 0 1-2.2 2A20 20 0 0 1 3 5.2 2 2 0 0 1 5 3h3l2 6-2 2a16 16 0 0 0 5 5l2-2 7 3z"/></svg>'
    ,mail: CW_SVG_OPEN + '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>'
    ,calendar: CW_SVG_OPEN + '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>'
    ,dots: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>'
    ,copy: CW_SVG_OPEN + '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>'
    ,quote: CW_SVG_OPEN + '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>'
    ,refine: CW_SVG_OPEN + '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8L16.5 17.5l1.8-.7z"/></svg>'
  };
  function cwIcon(name) { return CW_ICONS[name] || ''; }

  /**
   * Brand domains for well-known MCP servers, so their tool calls can wear the
   * server's own mark. Unknown servers fall back to the plug glyph.
   */
  var CW_MCP_DOMAINS = {
    github: 'github.com', gitlab: 'gitlab.com', bitbucket: 'bitbucket.org', slack: 'slack.com', discord: 'discord.com',
    notion: 'notion.so', linear: 'linear.app', figma: 'figma.com', atlassian: 'atlassian.com', jira: 'atlassian.com',
    confluence: 'atlassian.com', trello: 'trello.com', asana: 'asana.com', airtable: 'airtable.com', hubspot: 'hubspot.com',
    salesforce: 'salesforce.com', shopify: 'shopify.com', stripe: 'stripe.com', paypal: 'paypal.com', twilio: 'twilio.com',
    supabase: 'supabase.com', firebase: 'firebase.google.com', postgres: 'postgresql.org', postgresql: 'postgresql.org',
    mysql: 'mysql.com', sqlite: 'sqlite.org', mongodb: 'mongodb.com', redis: 'redis.io', docker: 'docker.com',
    kubernetes: 'kubernetes.io', cloudflare: 'cloudflare.com', sentry: 'sentry.io', vercel: 'vercel.com', netlify: 'netlify.com',
    aws: 'aws.amazon.com', azure: 'azure.microsoft.com', google: 'google.com', gdrive: 'drive.google.com', gmail: 'gmail.com',
    gcalendar: 'calendar.google.com', gmaps: 'maps.google.com', youtube: 'youtube.com', spotify: 'spotify.com',
    brave: 'brave.com', 'brave-search': 'brave.com', exa: 'exa.ai', firecrawl: 'firecrawl.dev', context7: 'context7.com',
    playwright: 'playwright.dev', puppeteer: 'pptr.dev', browserbase: 'browserbase.com', zapier: 'zapier.com', n8n: 'n8n.io',
    grafana: 'grafana.com', datadog: 'datadoghq.com', snowflake: 'snowflake.com', telegram: 'telegram.org', x: 'x.com',
    twitter: 'x.com', linkedin: 'linkedin.com', reddit: 'reddit.com', wordpress: 'wordpress.org', webflow: 'webflow.com',
    facebook: 'facebook.com', instagram: 'instagram.com', googledrive: 'drive.google.com',
    googlecalendar: 'calendar.google.com', googlesheets: 'sheets.google.com', outlook: 'outlook.com',
  };

  var CW_MCP_EXTRA_DOMAINS = {
    gmail: 'mail.google.com', googlemail: 'mail.google.com', googledocs: 'docs.google.com',
    googleslides: 'slides.google.com', googlemeet: 'meet.google.com', microsoftteams: 'teams.microsoft.com',
    teams: 'teams.microsoft.com', whatsapp: 'whatsapp.com', zoom: 'zoom.us', dropbox: 'dropbox.com',
    resend: 'resend.com', sendgrid: 'sendgrid.com', postmark: 'postmarkapp.com', hubspot: 'hubspot.com',
    salesforce: 'salesforce.com', jira: 'atlassian.com', confluence: 'atlassian.com', linear: 'linear.app',
    notion: 'notion.so', figma: 'figma.com', stripe: 'stripe.com', shopify: 'shopify.com',
    vercel: 'vercel.com', netlify: 'netlify.com', supabase: 'supabase.com', cloudflare: 'cloudflare.com',
    openai: 'openai.com', anthropic: 'anthropic.com', google: 'google.com', airtable: 'airtable.com',
    asana: 'asana.com', trello: 'trello.com', clickup: 'clickup.com', twilio: 'twilio.com',
    intercom: 'intercom.com', zendesk: 'zendesk.com', mailchimp: 'mailchimp.com', youtube: 'youtube.com',
    reddit: 'reddit.com', spotify: 'spotify.com', calendar: 'calendar.google.com',
    drive: 'drive.google.com', docs: 'docs.google.com', sheets: 'sheets.google.com',
  };

  function cwResolveServiceDomain(raw) {
    var key = String(raw || '').trim().toLowerCase();
    if (!key) return '';
    var variants = [
      key,
      key.replace(/-?mcp$/, '').replace(/-server$/, ''),
      key.replace(/[\s_-]+/g, ''),
      key.replace(/-?mcp$/, '').replace(/-server$/, '').replace(/[\s_-]+/g, ''),
    ];
    for (var i = 0; i < variants.length; i++) {
      var v = variants[i];
      if (!v) continue;
      if (CW_MCP_DOMAINS[v]) return CW_MCP_DOMAINS[v];
      if (CW_MCP_EXTRA_DOMAINS[v]) return CW_MCP_EXTRA_DOMAINS[v];
    }
    return '';
  }

  function cwServiceFallbackGlyph(raw, fallback) {
    var key = String(raw || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (/^(?:gmail|googlemail|mail|outlook|resend|sendgrid|postmark|protonmail)$/.test(key)) return 'mail';
    if (/^(?:calendar|googlecalendar|calendly)$/.test(key)) return 'calendar';
    return fallback || 'plug';
  }

  function cwCachedAppLogoUrl(raw) {
    var st = typeof cw === 'object' && cw ? cw : (typeof cwEnsure === 'function' ? cwEnsure() : null);
    var map = st && st.appLogos;
    if (!map) return '';
    var key = String(raw || '').trim().toLowerCase();
    var src = map[key] || map[key.replace(/[\s_-]+/g, '')] || '';
    return /^https:\/\/[^\s"'<>@]+$/i.test(src) ? src : '';
  }

  function cwBrandImgHtml(src, fallbackUrl) {
    if (!src) return '';
    var fbAttr = fallbackUrl && fallbackUrl !== src ? ' data-fb="' + esc(fallbackUrl) + '"' : '';
    var onErr = fbAttr
      ? "if(this.dataset.fb){var u=this.dataset.fb;this.dataset.fb='';this.src=u;}else{this.remove();}"
      : 'this.remove()';
    return '<img class="cw-fav" src="' + esc(src) + '"' + fbAttr + ' alt="" width="14" height="14" loading="lazy" referrerpolicy="no-referrer" onerror="' + onErr + '">';
  }

  /** A site/brand favicon that removes itself when it cannot load, revealing the glyph under it. */
  function cwFaviconHtml(domain) {
    var d = String(domain || '').trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return '';
    return cwBrandImgHtml('https://icons.duckduckgo.com/ip3/' + d + '.ico', '');
  }

  /**
   * The icon for the tool a teammate is using right now: the site favicon for
   * browsing, a terminal for commands, the file/eye/search set for file work,
   * and for MCP calls the server's own mark when the name is a known brand.
   * Hover titles stay generic for file/shell work — commands and paths never
   * leak into the live row; only a public web host or an MCP label is named.
   */
  function cwToolIconHtml(p) {
    var tool = p && p.tool;
    var service = String((p && p.appService) || '').trim().toLowerCase();
    var server = String((p && p.mcpServer) || '').trim().toLowerCase();
    var match = /^https?:\/\/([^/?#]+)/i.exec(String((p && p.webUrl) || ''));
    var host = match ? match[1].replace(/:\d+$/, '').toLowerCase() : '';
    if (!tool && !service && !server && !host) return '';
    if (tool === 'connected_apps' || service) {
      var domain = cwResolveServiceDomain(service) || host;
      var ddg = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ? 'https://icons.duckduckgo.com/ip3/' + domain + '.ico' : '';
      var logo = cwCachedAppLogoUrl(service);
      var glyph = cwServiceFallbackGlyph(service, 'plug');
      return '<span class="cw-tool-ico" title="' + esc(service ? cwActionWords(service) : 'Connected app') + '">' + cwIcon(glyph) + cwBrandImgHtml(logo || ddg, logo ? ddg : '') + '</span>';
    }
    if (tool === 'mcp_call' || server) {
      var mcpDomain = cwResolveServiceDomain(server) || host;
      var mcpDdg = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(mcpDomain) ? 'https://icons.duckduckgo.com/ip3/' + mcpDomain + '.ico' : '';
      var mcpLogo = cwCachedAppLogoUrl(server);
      var mcpGlyph = cwServiceFallbackGlyph(server, 'plug');
      return '<span class="cw-tool-ico" title="' + (server ? esc(server) + ' · MCP' : 'MCP tool') + '">' + cwIcon(mcpGlyph) + cwBrandImgHtml(mcpLogo || mcpDdg, mcpLogo ? mcpDdg : '') + '</span>';
    }
    if (['browse', 'web_fetch', 'web_search', 'search_web'].indexOf(tool) >= 0 || host) {
      var title = host ? (tool && tool.indexOf('connection') === 0 ? 'Using ' + esc(host) : 'Browsing ' + esc(host)) : 'Browsing the web';
      return '<span class="cw-tool-ico" title="' + title + '">' + cwIcon('globe') + cwFaviconHtml(host) + '</span>';
    }
    var byName = {
      run_command: ['terminal', 'Running a command'], ssh_exec: ['terminal', 'Checking a connected server'], computer_process: ['terminal', 'Computer process'], computer_status: ['terminal', 'Computer status'],
      read_file: ['eye', 'Reading a file'], lsp_diagnostics: ['eye', 'Checking diagnostics'], lsp_definition: ['eye', 'Looking up a definition'],
      lsp_references: ['eye', 'Finding references'], lsp_hover: ['eye', 'Inspecting a symbol'], lsp_symbols: ['eye', 'Listing symbols'],
      write_file: ['edit', 'Writing a file'], apply_edit: ['edit', 'Editing a file'], create_document: ['file', 'Creating a document'],
      list_files: ['folder', 'Listing files'], folder_manage: ['folder', 'Managing folders'], search_files: ['search', 'Searching files'],
      search_history: ['search', 'Searching history'], conversation_history: ['chat', 'Reading the conversation'],
      todo_manage: ['check', 'Updating the checklist'], message_teammate: ['chat', 'Messaging a teammate'], gitu_task: ['bolt', 'Engineering task'],
      spawn_sub_agent: ['users', 'Spawning a worker'], share_file: ['paperclip', 'Sharing a file'], receive_file: ['paperclip', 'Receiving a file'],
      schedule_followup: ['clock', 'Scheduling a follow-up'], schedule_manage: ['clock', 'Managing the schedule'],
      create_skill: ['bolt', 'Saving a skill'], update_skill: ['bolt', 'Improving a skill'], use_skill: ['bolt', 'Loading a skill'], list_skills: ['bolt', 'Listing skills'],
      widget_manage: ['bolt', 'Updating a widget'], agent_memory: ['search', 'Remembering'], user_profile: ['users', 'Updating the profile'],
      ask_user: ['chat', 'Asking you'], request_permission: ['eye', 'Requesting permission'], recommend: ['bolt', 'Recommending a step'],
      connection_read: ['plug', 'Reading connected service'], connection_execute: ['plug', 'Using connected service'],
      connection_test: ['plug', 'Checking connection'], update_connection: ['plug', 'Updating connection'],
      inspect_connection_response: ['eye', 'Inspecting response'], edit_file: ['edit', 'Editing a file'],
      request_credential: ['eye', 'Connecting account'], request_browser_auth: ['globe', 'Signing in'], computer_handoff: ['external', 'Desktop handoff'],
      vault_list: ['eye', 'Checking Vault'], vault_fill: ['globe', 'Autofilling from Vault'],
    };
    var entry = byName[tool] || ['bolt', 'Using a tool'];
    return '<span class="cw-tool-ico" title="' + esc(entry[1]) + '">' + cwIcon(entry[0]) + '</span>';
  }

  var CW_SELECTED_AGENT_KEY = 'hermes.cowork.selectedAgentId';
  function cwLoadSelectedAgentId() {
    try { return typeof localStorage !== 'undefined' ? (localStorage.getItem(CW_SELECTED_AGENT_KEY) || null) : null; } catch (e) { return null; }
  }
  function cwSaveSelectedAgentId(agentId) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (agentId) localStorage.setItem(CW_SELECTED_AGENT_KEY, String(agentId));
      else localStorage.removeItem(CW_SELECTED_AGENT_KEY);
    } catch (e) {}
  }
  function cwSetSelectedAgent(agentId) {
    var cw = cwEnsure();
    cw.selectedAgentId = agentId || null;
    cwSaveSelectedAgentId(cw.selectedAgentId);
    var nav = $('cwCurrentChat');
    if (nav) {
      var face = nav.querySelector('.cw-chat-face');
      var agent = (cw.agents || []).find(function (a) { return a.id === cw.selectedAgentId; }) || (cw.agents || [])[0];
      if (face && agent && typeof cwAva === 'function') face.innerHTML = cwAva(agent);
    }
    if (typeof homeRenderSidebarAgentState === 'function') homeRenderSidebarAgentState();
  }
  function cwSelectAgent(agentId) {
    if (!agentId) return;
    cwSetSelectedAgent(agentId);
    if (typeof S !== 'undefined' && S.active === 'cowork') return cwOpenDm(agentId);
    if (typeof homeRefreshSidebarProjects === 'function') homeRefreshSidebarProjects();
  }

  function cwEnsure() {
    if (!S.cw) S.cw = { agents: [], convs: [], skills: [], active: null, selectedAgentId: cwLoadSelectedAgentId(), msgs: [], lastSeq: 0, lastChange: 0, busy: false, working: null, progress: null, progresses: [], timer: null, computerStream: null, infoOpen: true, missions: [], artifacts: [], todos: [], requests: [], pendingFiles: [], threads: [], folders: [], widgets: [], threadId: null, learn: null, searchQuery: '', searchHits: [] };
    var cw = S.cw;
    if (cw.selectedAgentId === undefined) cw.selectedAgentId = cwLoadSelectedAgentId();
    if (!cw.lastChange) cw.lastChange = 0;
    if (!cw.outbox) cw.outbox = Object.create(null);
    if (!cw.messageLocks) cw.messageLocks = Object.create(null);
    if (!cw.removedMessages) cw.removedMessages = Object.create(null);
    if (!cw.referencedMessageIds) cw.referencedMessageIds = [];
    if (!cw.threads) cw.threads = [];
    if (!cw.folders) cw.folders = [];
    if (!cw.widgets) cw.widgets = [];
    if (cw.usage === undefined) cw.usage = null;
    if (cw.threadId === undefined) cw.threadId = null;
    return cw;
  }
  function cwChatKey() { var cw = cwEnsure(); return JSON.stringify([cw.active, cw.threadId || null]); }
  var CW_OFFLINE_ROSTER_KEY = 'hermes.cowork.offline.roster.v1';
  var CW_OFFLINE_CHAT_PREFIX = 'hermes.cowork.offline.chat.v1.';
  function cwOfflineChatKey(conversationId, threadId) {
    return CW_OFFLINE_CHAT_PREFIX + encodeURIComponent(JSON.stringify([conversationId, threadId || null]));
  }
  function cwPersistOfflineRoster() {
    var cw = cwEnsure();
    try { localStorage.setItem(CW_OFFLINE_ROSTER_KEY, JSON.stringify({ agents: cw.agents || [], conversations: cw.convs || [], active: cw.active || null })); } catch (error) {}
  }
  function cwPersistOfflineChat() {
    var cw = cwEnsure();
    if (!cw.active || !Array.isArray(cw.msgs)) return;
    try {
      var messages = cw.msgs.slice(-120), value = JSON.stringify(messages);
      while (value.length > 450000 && messages.length > 1) { messages.shift(); value = JSON.stringify(messages); }
      localStorage.setItem(cwOfflineChatKey(cw.active, cw.threadId), value);
      cwPersistOfflineRoster();
    } catch (error) {}
  }
  function cwRestoreOfflineChat() {
    var cw = cwEnsure();
    if (!cw.active) return;
    try {
      var cached = JSON.parse(localStorage.getItem(cwOfflineChatKey(cw.active, cw.threadId)) || '[]');
      if (!Array.isArray(cached)) return;
      var merged = cached.concat(cw.msgs || []), seen = Object.create(null);
      cw.msgs = merged.filter(function (message) {
        var key = message && (message.id || (message.seq ? 'seq:' + message.seq : ''));
        if (!key || seen[key]) return false;
        seen[key] = true; return true;
      }).sort(function (a, b) { return (a.seq || Infinity) - (b.seq || Infinity); });
    } catch (error) {}
  }
  function cwPurgeOfflineChat(conversationId) {
    try {
      for (var index = localStorage.length - 1; index >= 0; index--) {
        var key = localStorage.key(index);
        if (!key || key.indexOf(CW_OFFLINE_CHAT_PREFIX) !== 0) continue;
        var chat = JSON.parse(decodeURIComponent(key.slice(CW_OFFLINE_CHAT_PREFIX.length)));
        if (Array.isArray(chat) && chat[0] === conversationId) localStorage.removeItem(key);
      }
    } catch (error) {}
  }
  // Keep a small in-memory window of visited chats. The stream still refreshes
  // their state; this only avoids an empty transcript while the network responds.
  function cwRememberChat() {
    var cw = cwEnsure();
    if (!cw.active) return;
    var views = cw.chatViews || (cw.chatViews = new Map()), view = {};
    ['msgs', 'lastSeq', 'lastChange', 'workHistory', 'artifacts', 'todos', 'requests', 'subAgents', 'usage', 'threads', 'folders', 'widgets'].forEach(function (key) {
      view[key] = Array.isArray(cw[key]) ? cw[key].slice() : cw[key];
    });
    views.delete(cwChatKey()); views.set(cwChatKey(), view);
    if (views.size > 12) views.delete(views.keys().next().value);
  }
  function cwRestoreChat() {
    var cw = cwEnsure(), view = cw.chatViews && cw.chatViews.get(cwChatKey());
    cw.subAgents = { nodes: [] };
    if (view) Object.keys(view).forEach(function (key) { if (view[key] !== undefined) cw[key] = Array.isArray(view[key]) ? view[key].slice() : view[key]; });
    cwLocalMessages().forEach(function (message) {
      if (!cw.removedMessages[cw.active + '/' + message.id] && !cw.msgs.some(function (existing) { return existing.id === message.id; })) cw.msgs.push(message);
    });
    cwRestoreOfflineChat();
  }
  function cwScrollNodeKey(node) {
    return node.getAttribute('data-cwscroll-key') || node.getAttribute('data-cwworkhistory') || node.getAttribute('data-cwrequest-row') || node.getAttribute('data-cwcheckpoint') || node.getAttribute('data-cwsubagents') || node.getAttribute('data-cwmediagroup');
  }
  function cwCaptureScroll(wrap) {
    if (wrap.clientHeight === 0) return wrap._cwScrollState || { top: wrap.scrollTop, follow: true, key: null, offset: 0 };
    var state = { top: wrap.scrollTop, follow: wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 120, key: null, offset: 0 };
    if (wrap.getBoundingClientRect) {
      var top = wrap.getBoundingClientRect().top;
      Array.from(wrap.children).some(function (node) {
        var key = cwScrollNodeKey(node), rect = node.getBoundingClientRect();
        if (!key || rect.bottom <= top + 112) return false;
        state.key = key; state.offset = rect.top - top; return true;
      });
    }
    return state;
  }
  function cwRestoreScroll(wrap, state) {
    if (!wrap || !state) return;
    wrap._cwScrollState = state;
    if (wrap.clientHeight === 0) { cwUpdateJumpLatest(); return; }
    var anchor = state.key && Array.from(wrap.children).find(function (node) { return cwScrollNodeKey(node) === state.key; });
    wrap.scrollTop = state.follow ? wrap.scrollHeight : anchor ? wrap.scrollTop + anchor.getBoundingClientRect().top - wrap.getBoundingClientRect().top - state.offset : state.top;
    cwUpdateJumpLatest();
  }
  function cwUpdateJumpLatest() {
    var wrap = $('cwMsgs');
    if (wrap) wrap._cwScrollState = cwCaptureScroll(wrap);
  }
  function cwJumpLatest() {
    var wrap = $('cwMsgs');
    if (!wrap) return;
    wrap._cwScrollState = { top: wrap.scrollHeight, follow: true, key: null, offset: 0 };
    wrap.scrollTop = wrap.scrollHeight;
    cwUpdateJumpLatest();
  }
  function cwDraftKey() {
    var cw = cwEnsure();
    return cw.active ? 'hermes.cowork.draft.' + encodeURIComponent(cw.active) + '.' + encodeURIComponent(cw.threadId || 'main') : '';
  }
  function cwSaveDraft() {
    var input = $('cwInput'), key = cwDraftKey();
    if (!input || !key || typeof localStorage === 'undefined' || typeof credentialChatInput !== 'function') return;
    try {
      var safeText = credentialChatInput(input.value.slice(0, 20000)).safeText;
      if (safeText) localStorage.setItem(key, safeText);
      else localStorage.removeItem(key);
      if (cwEnsure().widgetRequest) localStorage.setItem(key + '.widget', JSON.stringify(cwEnsure().widgetRequest));
      else localStorage.removeItem(key + '.widget');
    } catch (e) {}
  }
  function cwRestoreDraft(input) {
    var key = cwDraftKey();
    if (!input || !key || typeof localStorage === 'undefined') return;
    cwEnsure().widgetRequest = null;
    try { input.value = localStorage.getItem(key) || ''; cwEnsure().widgetRequest = JSON.parse(localStorage.getItem(key + '.widget') || 'null'); } catch (e) {}
    input.style.height = 'auto';
    if (input.value) input.style.height = Math.min(160, input.scrollHeight) + 'px';
  }
  function cwStopPoll() {
    var cw = S.cw;
    if (!cw) return;
    cwDisposeSubagentOrbs();
    if (typeof cwStopCodingStream === 'function') cwStopCodingStream();
    if (cw.closeDesktop) cw.closeDesktop();
    cw.generation = (cw.generation || 0) + 1;
    if (cw.timer) { clearInterval(cw.timer); cw.timer = null; }
    if (cw.stream) { cw.stream.close(); cw.stream = null; }
    if (cw.computerStream) { cw.computerStream.close(); cw.computerStream = null; }
    cw.streamOpen = false;
    cw.streamStartedAt = 0;
    cw.pollPromise = null;
  }

  function cwStartComputerStream() {
    var cw = cwEnsure();
    if (typeof EventSource !== 'function' || cw.computerStream) return;
    var stream = cw.computerStream = new EventSource('/api/cowork/computers/stream');
    stream.onmessage = function (event) {
      if (cw.computerStream !== stream) return;
      var data; try { data = JSON.parse(event.data); } catch (e) { return; }
      if (!data || !Array.isArray(data.computers)) return;
      var nextComputers = data.computers.filter(Boolean);
      var changed = JSON.stringify(cw.computers || []) !== JSON.stringify(nextComputers);
      cw.computers = nextComputers;
      cw.computersChecked = Date.now();
      if (changed) cw.computerRevision = (cw.computerRevision || 0) + 1;
      if (!changed) return;
      if (S.active === 'cowork') cwRenderInfo();
      if (cw.desktopSession && cw.desktopSession.update) {
        var current = nextComputers.filter(function (computer) { return computer.agentId === cw.desktopSession.agentId; })[0];
        if (current) cw.desktopSession.update(current);
      }
    };
    stream.onerror = function () {
      // EventSource reconnects network drops itself. A closed stream (for
      // example after sign-in expiry) gets one fast retry on the next tick.
      if (cw.computerStream !== stream || stream.readyState !== 2) return;
      stream.close(); cw.computerStream = null;
      setTimeout(function () { if (S.active === 'cowork') cwStartComputerStream(); }, 1000);
    };
  }

  // Bundled transparent images share a browser cache across every surface.
  function cwAvaImg(avatar, identity) {
    var customImg = cwAvatarImageUrlFromAvatar(avatar);
    if (customImg) {
      return '<img class="cw-custom-avatar" src="' + esc(customImg) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block">';
    }
    var shape = cwAvatarShape(avatar && avatar.shape, avatar && avatar.color);
    return characterHtml(shape.slice(4), cwCharacterColor(avatar));
  }
  function cwAva(agent, size) {
    var style = size ? ' style="width:' + size + 'px;height:' + size + 'px;border-radius:' + Math.round(size * 0.32) + 'px"' : '';
    var cw = cwEnsure();
    var busy = agent && cw.busy && ((cw.progresses || []).some(function (p) { return p.agentId === agent.id; }) || cw.working === agent.name);
    var avatar = cwEffectiveAvatar(agent);
    return '<span class="cw-ava' + (busy ? ' working' : '') + '" data-cw-avatar="' + esc(agent && agent.id || '') + '"' + style + '>' + cwAvaImg(avatar, agent && agent.id) + '</span>';
  }
  function cwAgentById(id) { var cw = cwEnsure(), agents = cw.agents || []; for (var i = 0; i < agents.length; i++) if (agents[i].id === id) return agents[i]; return null; }
  function cwCharacterActivity(agentId) {
    var cw = cwEnsure();
    // Questions can stay open across turns. Show this agent's live work first,
    // without making a paused teammate appear busy when another agent works.
    if (cw.busy) {
      var ps = cw.progresses && cw.progresses.length ? cw.progresses : (cw.progress ? [cw.progress] : []);
      var progress = ps.find(function (p) { return !agentId || p.agentId === agentId; });
      if (progress) return cwActivityLabel(progress);
      var member = cwAgentById(agentId), conv = cwActiveConv();
      if (!agentId || member && cw.working === member.name || !ps.length && !cw.working && conv && conv.kind === 'dm' && conv.memberIds[0] === agentId) return 'Thinking…';
    }
    return (cw.requests || []).some(function (r) { return r.status === 'open' && !r.appConnection && (!agentId || r.agentId === agentId); }) ? 'Waiting for you' : 'Ready';
  }
  function cwCharacterStatusHtml(agent, rail) {
    var activity = cwCharacterActivity(agent && agent.id);
    var label = rail ? (activity === 'Ready' ? agent.tagline || '' : activity) : 'AI teammate · ' + activity;
    return '<span class="cw-persona-status"' + (!label ? ' hidden' : '') + ' data-cw-agent-status="' + esc(agent.id) + '" data-status-surface="' + (rail ? 'rail' : 'profile') + '" data-active="' + (activity !== 'Ready') + '"><span>' + esc(label) + '</span></span>';
  }
  function cwUpdateCharacterActivity() {
    var cw = cwEnsure();
    document.querySelectorAll('[data-cw-agent-status]').forEach(function (node) {
      var agent = cwAgentById(node.getAttribute('data-cw-agent-status'));
      if (!agent) return;
      var activity = cwCharacterActivity(agent.id);
      var label = node.getAttribute('data-status-surface') === 'rail' ? (activity === 'Ready' ? agent.tagline || '' : activity) : 'AI teammate · ' + activity;
      var text = node.querySelector('span');
      if (text && text.textContent !== label) text.textContent = label;
      node.hidden = !label;
      node.setAttribute('data-active', String(activity !== 'Ready'));
    });
    var profileAvatar=$('cwProfileAvatar');if(profileAvatar&&typeof cwProfileAgent==='function'){var profileAgent=cwProfileAgent();if(profileAgent)profileAvatar.setAttribute('data-active',String(cwCharacterActivity(profileAgent.id)!=='Ready'));}
    var header = $('cwCharacterStatus');
    if (header) {
      var conv = cwActiveConv(), activity = cwCharacterActivity(conv && conv.kind === 'dm' ? conv.memberIds[0] : null);
      var label = (conv && conv.kind === 'group' ? 'AI team' : 'AI teammate') + ' · ' + activity;
      if (cw.queued) label += ' · ' + cw.queued + ' queued';
      var text = header.querySelector('span');
      if (text && text.textContent !== label) text.textContent = label;
      header.title = label;
      header.setAttribute('data-active', String(activity !== 'Ready'));
      var icon = header.querySelector('.cw-persona-tool');
      if (icon) {
        var ps = cw.busy ? (cw.progresses && cw.progresses.length ? cw.progresses : (cw.progress ? [cw.progress] : [])) : [];
        var progress = ps.find(function (p) { return !conv || conv.kind !== 'dm' || p.agentId === conv.memberIds[0]; });
        var iconHtml = progress ? cwToolIconHtml(progress) : '';
        if (icon._iconHtml !== iconHtml) { icon._iconHtml = iconHtml; icon.innerHTML = iconHtml; }
        icon.hidden = !iconHtml;
        header.setAttribute('data-tool', String(Boolean(iconHtml)));
      }
    }
  }
  function cwActiveConv() { var cw = cwEnsure(); for (var i = 0; i < cw.convs.length; i++) if (cw.convs[i].id === cw.active) return cw.convs[i]; return null; }
  /** One row per entry in the sidebar, even if a roster refresh left duplicates in state. */
  function cwUniqueById(items) {
    var seen = {}, out = [];
    (items || []).forEach(function (item) {
      if (!item) return;
      var key = item.id || item.path || item.runId;
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(item);
    });
    return out;
  }
  function cwConvMembers(conv) { var out = []; for (var i = 0; i < conv.memberIds.length; i++) { var a = cwAgentById(conv.memberIds[i]); if (a) out.push(a); } return out; }

  function cwSidebarPreference() {
    try {
      var saved = localStorage.getItem('hermes.cowork.sidebar');
      if (saved === 'open' || saved === 'collapsed') return saved;
    } catch (e) {}
    return null;
  }
  function cwSaveSidebarPreference(open) {
    try { localStorage.setItem('hermes.cowork.sidebar', open ? 'open' : 'collapsed'); } catch (e) {}
  }
  function cwProfileInitials() {
    var cw = cwEnsure();
    var active = cwActiveConv();
    var agentId = cw.selectedAgentId || (active && (active.kind === 'dm' ? active.memberIds[0] : active.chiefId || active.memberIds[0]));
    var agent = cwAgentById(agentId) || (cw.agents && cw.agents[0]);
    var name = String((agent && agent.name) || 'G').trim();
    var parts = name.split(/[\s._-]+/).filter(Boolean);
    var initials = parts.length >= 2 ? (parts[0][0] + parts[1][0]) : name.slice(0, 2);
    return { label: (initials || 'G').toUpperCase(), name: (agent && agent.name) || 'Profile', accent: (agent && agent.avatar && agent.avatar.color) || '' };
  }
  function cwSyncProfileBadges() {
    var info = cwProfileInitials();
    ['cwSlimProfile', 'cwSidebarProfile'].forEach(function (id) {
      var btn = $(id);
      if (!btn) return;
      btn.textContent = info.label;
      btn.title = info.name + ' · Profile';
      btn.setAttribute('aria-label', info.name + ' profile');
    });
  }
  function cwFormatCreditsCompact(raw) {
    var n = Number(raw);
    if (!Number.isFinite(n)) return '—';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(Math.round(n));
  }
  function cwLoadRailCredits() {
    if (typeof api !== 'function') return;
    api('/api/usage').then(function (data) {
      var bal = data && data.credits && (data.credits.available !== undefined ? data.credits.available : data.credits.balance);
      var txt = bal !== undefined && bal !== null ? cwFormatCreditsCompact(bal) : '—';
      if (S) S.railCreditsLabel = txt;
      ['cwSlimCreditsVal', 'homeRailCreditsVal'].forEach(function (id) {
        var el = $(id);
        if (el) el.textContent = txt;
      });
    }).catch(function () {});
  }
  function cwSidebarHtml() {
    var info = cwProfileInitials();
    var credTxt = (S && S.railCreditsLabel) || '—';
    return '' +
      '<nav class="cw-slim-rail" id="cwSlimRail" aria-label="Primary workspace navigation">' +
        '<button type="button" class="cw-slim-logo" id="cwSlimToggle" title="Toggle sidebar" aria-label="Toggle sidebar" aria-controls="cwSidebar" aria-expanded="false"><img src="/brand/agent-gitu-icon.png" alt="Pikpam"></button>' +
        '<button type="button" id="cwSlimSessions" aria-current="page" title="AI Agents" aria-label="AI Agents">' + cwIcon('chat') + '</button>' +
        '<button type="button" id="cwSlimCode" title="Coding Agent" aria-label="Coding Agent">' + cwIcon('terminal') + '</button>' +
        '<button type="button" id="cwSlimScheduled" title="Schedule" aria-label="Schedule">' + cwIcon('calendar') + '</button>' +
        '<button type="button" id="cwSlimMail" title="Mail" aria-label="Mail">' + cwIcon('mail') + '</button>' +
        '<button type="button" id="cwSlimAgents" title="Agents &amp; Skills" aria-label="Agents &amp; Skills">' + cwIcon('grid') + '</button>' +
        '<button type="button" id="cwSlimGroups" title="Shared Inbox" aria-label="Shared Inbox">' + cwIcon('users') + '</button>' +
        '<button type="button" id="cwSlimLibrary" title="Library (Media &amp; Files)" aria-label="Library">' + cwIcon('image') + '</button>' +
        '<button type="button" id="cwSlimConn" title="Connections" aria-label="Connections">' + cwIcon('link') + '</button>' +
        '<button type="button" id="cwSlimVault" title="Vault" aria-label="Vault">' + cwIcon('lock') + '</button>' +
        '<button type="button" id="cwSlimNew" title="New Conversation" aria-label="New Conversation" hidden>' + cwIcon('plus') + '</button>' +
        '<span class="cw-slim-gap" aria-hidden="true"></span>' +
        '<button type="button" class="cw-slim-credits" id="cwSlimUsage" title="Usage &amp; credits" aria-label="Usage and credits"><span class="cw-slim-credits-ring"><span class="cw-slim-credits-dot"></span></span><span class="cw-slim-credits-val" id="cwSlimCreditsVal">' + esc(credTxt) + '</span></button>' +
        (typeof themeToggleHtml === 'function' ? themeToggleHtml() : '') +
        '<button type="button" id="cwSlimSettings" title="Settings" aria-label="Settings">' + cwIcon('sliders') + '</button>' +
        '<button type="button" id="cwSlimProfile" title="' + esc(info.name) + ' · Profile" aria-label="' + esc(info.name) + ' profile">' + esc(info.label) + '</button>' +
      '</nav>' +
      '<div class="cw-rail cw-sidebar" id="cwSidebar" role="navigation" aria-label="Cowork sidebar">' +
        '<div class="cw-rail-head">' +
          '<span class="cw-rail-brand"><img class="cw-rail-brand-mark" src="/brand/agent-gitu-icon.png" alt=""><span class="cw-rail-brand-copy"><span class="cw-rail-brand-title">Pikpam</span><span class="cw-rail-brand-sub">AI Agents</span></span></span>' +
          '<button type="button" class="iconbtn cw-rail-collapse" id="cwCollapseRail" title="Collapse sidebar" aria-label="Collapse sidebar">' + cwIcon('panel') + '</button>' +
          '<button type="button" class="iconbtn cw-panel-close" id="cwRailClose" title="Close sidebar" aria-label="Close sidebar">' + cwIcon('close') + '</button>' +
        '</div>' +
        '<button type="button" class="cw-rail-new-btn" id="cwSidebarNewSession" title="New Conversation" aria-label="New Conversation">' + cwIcon('plus') + '<span>New Conversation</span></button>' +
        '<div class="cw-rail-search"><label class="cw-rail-search-field" for="cwSearch">' + cwIcon('search') + '<input type="search" id="cwSearch" placeholder="Search conversations…" autocomplete="off" aria-label="Search agents and sessions"></label></div>' +
        '<div class="cw-rail-scroll" id="cwRail"></div>' +
        '<div class="gitu-sidebar-agent-slot" data-desktop-agent-slot="cowork"></div>' +
        '<div class="cw-rail-foot">' +
          '<button type="button" class="cw-rail-foot-icon" id="cwSidebarConn" title="Connections" aria-label="Connections">' + cwIcon('link') + '</button>' +
          '<button type="button" class="cw-rail-foot-icon" id="cwSidebarUsage" title="Usage &amp; credits" aria-label="Usage and credits">' + cwIcon('wallet') + '</button>' +
          '<button type="button" class="cw-rail-foot-icon" id="cwSidebarVault" title="Vault" aria-label="Vault">' + cwIcon('lock') + '</button>' +
          '<button type="button" class="cw-rail-foot-icon" id="cwSidebarSettings" title="Settings" aria-label="Settings">' + cwIcon('sliders') + '</button>' +
          '<button type="button" id="cwSidebarProfile" title="' + esc(info.name) + ' · Profile" aria-label="' + esc(info.name) + ' profile">' + esc(info.label) + '</button>' +
        '</div>' +
      '</div>';
  }
  function cwBindSidebar() {
    var cw = cwEnsure();
    var toggleSidebar = function () {
      cw.railCollapsed = !cw.railCollapsed;
      cwSavePanelPreferences();
      cwSaveSidebarPreference(!cw.railCollapsed);
      cwSyncPanels();
      if (!cw.railCollapsed) {
        var search = $('cwSearch');
        if (search && search.focus) search.focus();
      }
    };
    var openNew = function () {
      if ((cw.agents || []).length && typeof cwNewSessionModal === 'function') cwNewSessionModal();
      else cwAgentModal(null);
    };
    if ($('cwSlimToggle')) $('cwSlimToggle').onclick = toggleSidebar;
    if ($('cwSlimNew')) $('cwSlimNew').onclick = openNew;
    if ($('cwSidebarNewSession')) $('cwSidebarNewSession').onclick = openNew;
    if ($('cwSlimCode')) $('cwSlimCode').onclick = cwExit;
    if ($('cwSlimMail')) $('cwSlimMail').onclick = function () { cwOpenConnections(); };
    if ($('cwSlimLibrary')) $('cwSlimLibrary').onclick = function () { if (typeof cwOpenGallery === 'function') cwOpenGallery(); };
    if ($('cwSlimAgents')) $('cwSlimAgents').onclick = function () { if (typeof cwOpenAgentSwitcherModal === 'function') cwOpenAgentSwitcherModal(); else toggleSidebar(); };
    if ($('cwSlimSessions')) $('cwSlimSessions').onclick = function () { if (cw.railCollapsed) toggleSidebar(); else if (typeof cwSessionsModal === 'function') cwSessionsModal('sessions'); };
    if ($('cwSlimGroups')) $('cwSlimGroups').onclick = function () { if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.openInbox === 'function') window.__gituAstryx.openInbox(); else if (typeof cwSessionsModal === 'function') cwSessionsModal('groups'); };
    if ($('cwSlimScheduled')) $('cwSlimScheduled').onclick = function () { if (typeof openSettings === 'function') openSettings('cron'); };
    if ($('cwSlimConn')) $('cwSlimConn').onclick = function () { cwOpenConnections(); };
    if ($('cwSidebarConn')) $('cwSidebarConn').onclick = function () { cwOpenConnections(); };
    if ($('cwSlimUsage')) $('cwSlimUsage').onclick = function () { if (typeof openSettings === 'function') openSettings('usage'); };
    if ($('cwSidebarUsage')) $('cwSidebarUsage').onclick = function () { if (typeof openSettings === 'function') openSettings('usage'); };
    if ($('cwSlimVault')) $('cwSlimVault').onclick = function () { if (typeof openSettings === 'function') openSettings('vault'); };
    if ($('cwSidebarVault')) $('cwSidebarVault').onclick = function () { if (typeof openSettings === 'function') openSettings('vault'); };
    if ($('cwSlimSettings')) $('cwSlimSettings').onclick = function () { if (typeof openSettings === 'function') openSettings('overview'); };
    if ($('cwSidebarSettings')) $('cwSidebarSettings').onclick = function () { if (typeof openSettings === 'function') openSettings('overview'); };
    if ($('cwSlimProfile')) $('cwSlimProfile').onclick = function () { cwOpenProfile(); };
    if ($('cwSidebarProfile')) $('cwSidebarProfile').onclick = function () { cwOpenProfile(); };
    if ($('cwRailClose')) $('cwRailClose').onclick = cwClosePanels;
    cwLoadRailCredits();
    var search = $('cwSearch');
    if (search) {
      search.value = cw.searchQuery || '';
      var timer = null, seq = 0;
      search.oninput = function () {
        var q = String(search.value || '').trim();
        cw.searchQuery = q;
        clearTimeout(timer);
        if (!q) { cw.searchHits = []; cwRenderRail(); return; }
        var mySeq = ++seq;
        timer = setTimeout(function () {
          api('/api/cowork/search?q=' + encodeURIComponent(q) + '&limit=12').then(function (data) {
            if (mySeq !== seq) return;
            cw.searchHits = (data && data.hits) || [];
            cwRenderRail();
          }).catch(function () {
            if (mySeq !== seq) return;
            cw.searchHits = [];
            cwRenderRail();
          });
        }, 200);
      };
    }
  }

  function openCowork() {
    cwEnsure().profileOpen = false;
    cwEnsure().profileRevision = (cwEnsure().profileRevision || 0) + 1;
    cwEnsure().connectionsOpen = false;
    cwEnsure().connectionRevision = (cwEnsure().connectionRevision || 0) + 1;
    S.active = 'cowork';
    try { window.dispatchEvent(new CustomEvent('gitu:view-change', { detail: { active: 'cowork' } })); } catch (e) {}
    document.body.classList.add('cowork');
    try { localStorage.setItem('hermes.cowork', 'open'); } catch (e) {}
    toggleMobileNav(false);
    stopStreams();
    cwStopPoll();
    renderSidebar();
    var cw = cwEnsure();
    cw.infoNarrowOpen = false;
    $('view').innerHTML =
      '<div class="cw" id="cw">' +
        '<button class="cw-panel-backdrop" id="cwPanelBackdrop" aria-label="Close panel" hidden></button>' +
        cwSidebarHtml() +
        cwWidgetsShellHtml(false) +
        '<section class="cw-chat" id="cwChat"></section>' +
        '<aside class="cw-workbench" id="cwWorkbench" aria-label="Live Workbench" hidden></aside>' +
      '</div>';
    $('cwPanelBackdrop').onclick = cwClosePanels;
    cwBindPanelControls();
    var sbPref = cwSidebarPreference();
    cw.railCollapsed = sbPref ? sbPref === 'collapsed' : window.innerWidth <= 960;
    cwBindSidebar();
    cwSyncPanels();
    cwLearnLoad();
    // Paint the known teammate immediately when returning from the workspace.
    // The roster refresh must not leave the newly mounted chat blank.
    cwRenderRail();
    if (cwActiveConv()) cwOpenConv(cw.active, cw.threadId);
    else cwRenderChat();
    cwLoad(true);
    if (typeof cwLoadProjectsList === 'function') cwLoadProjectsList();
  }

  function cwExit() {
    cwEnsure().profileOpen = false;
    cwEnsure().profileRevision = (cwEnsure().profileRevision || 0) + 1;
    cwEnsure().connectionsOpen = false;
    cwEnsure().connectionRevision = (cwEnsure().connectionRevision || 0) + 1;
    cwSaveDraft();
    cwRememberChat();
    cwStopPoll();
    document.body.classList.remove('cowork');
    document.body.classList.remove('cw-resizing');
    S.active = 'home';
    try { localStorage.setItem('hermes.cowork', 'closed'); } catch (e) {}
    openHome();
  }

  function cwSyncPanels() {
    var root = $('cw'), panel = $('cwInfoPanel');
    if (!root) return;
    var messages = $('cwMsgs');
    var scroll = messages && cwCaptureScroll(messages);
    var cw = cwEnsure();
    cw.infoOpen = false; cw.infoNarrowOpen = false;
    var isEmpty = !cwActiveConv() && (!cw.agents || !cw.agents.length);
    cw.panelWidth = window.innerWidth;
    var railOpen = window.innerWidth <= 720 && root.classList.contains('rail-open');
    var pageOpen = !!(cw.profileOpen || cw.connectionsOpen);
    root.classList.toggle('page-open',pageOpen);
    root.classList.toggle('profile-open',!!cw.profileOpen);
    var infoOpen = false;
    var overlayOpen = railOpen;
    if (panel) { panel.style.display = 'none'; panel.inert = true; }
    root.classList.toggle('overlay-open', overlayOpen);
    root.classList.toggle('info-open', !!infoOpen);
    root.classList.toggle('rail-collapsed', window.innerWidth > 720 && !!cw.railCollapsed && !isEmpty);
    cwApplyPanelWidths();
    $('cwPanelBackdrop').hidden = !overlayOpen;
    $('cwChat').inert = overlayOpen || (window.innerWidth <= 720 && infoOpen);
    var rail = root.querySelector('.cw-rail');
    if(rail)rail.inert = window.innerWidth <= 720 ? !railOpen : (!!cw.railCollapsed || isEmpty);
    else {root.classList.remove('rail-open','rail-collapsed','overlay-open');$('cwPanelBackdrop').hidden=true;$('cwChat').inert=false;}
    var slim = $('cwSlimRail');
    if (slim) {
      var showSlim = window.innerWidth > 720 && !pageOpen && !isEmpty && !(root.classList && root.classList.contains('cw-empty'));
      slim.hidden = !showSlim;
      slim.inert = !showSlim;
      var slimToggle = $('cwSlimToggle');
      if (slimToggle) slimToggle.setAttribute('aria-expanded', String(!cw.railCollapsed));
    }
    var button = $('cwInfoBtn');
    if (button) { button.hidden = false; button.setAttribute('aria-expanded', String(infoOpen)); button.setAttribute('aria-pressed', String(!!cw.profileOpen)); }
    var currentChat = $('cwCurrentChat');
    if (currentChat) currentChat.setAttribute('aria-pressed', String(!pageOpen));
    var back = $('cwBack');
    if (back) { back.hidden=rail?window.innerWidth>720&&!cw.railCollapsed:false;back.setAttribute('aria-expanded',String(rail&&(window.innerWidth<=720?railOpen:!cw.railCollapsed))); }
    var closeInfo = $('cwCloseInfo');
    if (closeInfo) { var closeLabel = window.innerWidth <= 720 ? 'Back to chat' : 'Close panel'; closeInfo.setAttribute('aria-label', closeLabel); closeInfo.title = closeLabel; }
    cwRestoreScroll(messages, scroll);
    cwRenderComputerActivity();
  }

  function cwClosePanels() {
    var root = $('cw');
    if (!root) return;
    var wasRail = root.classList.contains('rail-open');
    root.classList.remove('rail-open');
    cwEnsure().infoNarrowOpen = false;
    cwSyncPanels();
    var trigger = $(wasRail ? 'cwBack' : 'cwInfoBtn');
    if (trigger) trigger.focus();
  }

  window.addEventListener('resize', function () {
    if (S.active !== 'cowork') return;
    var root = $('cw');
    if (root && window.innerWidth > 720) root.classList.remove('rail-open');
    var cw = cwEnsure();
    if (cw.panelWidth !== window.innerWidth) cw.infoNarrowOpen = false;
    cwSyncPanels();
    document.querySelectorAll('.cw-message-menu:popover-open').forEach(function (menu) { menu.hidePopover(); });
  });
  window.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || S.active !== 'cowork') return;
    if (document.querySelector('.modal:not([hidden]), .cw-message-menu:popover-open')) return;
    var root = $('cw');
    if (!root || (!root.classList.contains('overlay-open') && !(window.innerWidth <= 1180 && root.classList.contains('info-open')))) return;
    event.preventDefault(); event.stopPropagation(); cwClosePanels();
  }, true);

  /** Proactive learning badge: shows the current mode in the rail head and
   *  cycles reactive → proactive → off on click. The server is authoritative;
   *  the Settings select reads the same state. */
  function cwLearnMode() {
    var cw = cwEnsure();
    return (cw.learn && cw.learn.mode) || 'reactive';
  }
  function cwLearnLabel(mode) {
    return mode === 'proactive' ? 'proactive' : mode === 'off' ? 'off' : 'each task';
  }
  function cwLearnLoad() {
    var cw = cwEnsure();
    api('/api/cowork/learning').then(function (d) {
      cw.learn = d || { mode: 'reactive' };
      cwLearnRender();
    }).catch(function () {});
  }
  function cwLearnRender() {
    var cw = cwEnsure();
    var el = $('cwLearn');
    if (!el || !cw.learn) return;
    var mode = cwLearnMode();
    el.className = 'cw-learn' + (mode === 'proactive' ? ' cw-learn-on' : mode === 'off' ? ' cw-learn-off' : '');
    var jobTip = function (job, label) {
      if (!job) return '';
      return job.enabled ? '\n' + label + ': every ' + job.every : '\n' + label + ': off';
    };
    var jobs = cw.learn.jobs || [];
    var tip = 'Cowork learning: ' + cwLearnLabel(mode) +
      jobTip(jobs.filter(function (j) { return j.id === 'cowork_learn_consolidate'; })[0], 'Memory consolidation') +
      jobTip(jobs.filter(function (j) { return j.id === 'cowork_learn_review'; })[0], 'Learning review') +
      jobTip(jobs.filter(function (j) { return j.id === 'cowork_learn_distill'; })[0], 'Transcript distillation') +
      jobTip(jobs.filter(function (j) { return j.id === 'cowork_learn_apps'; })[0], 'Connected app reviews (Take initiative: hourly)') +
      '\nClick to change';
    el.setAttribute('title', tip);
    el.innerHTML = '<span class="cw-learn-dot"></span><span>' + esc('learn: ' + cwLearnLabel(mode)) + '</span>';
  }
  function cwLearnCycle() {
    var cw = cwEnsure();
    var mode = cwLearnMode();
    var next = mode === 'reactive' ? 'proactive' : mode === 'proactive' ? 'off' : 'reactive';
    api('/api/cowork/learning', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: next }) })
      .then(function (r) {
        cw.learn = cw.learn || {};
        cw.learn.mode = (r && r.mode) || next;
        if (S.settings) S.settings.cwLearn = cw.learn.mode;
        if (typeof persist === 'function') persist();
        cwLearnRender();
        toast('Cowork learning: ' + cwLearnLabel(cw.learn.mode));
      })
      .catch(function (e) { toast(e.message, true); });
  }

  /** Create a space by name. Electron has no window.prompt, so use the app modal. */
  function cwCreateSpaceModal() {
    var cw = cwEnsure();
    var candidates = cwUniqueById(cw.agents || []);
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','cwSpaceTitle');
    modal.innerHTML =
      '<div class="box"><div class="bar"><span id="cwSpaceTitle">New space</span><span style="flex:1"></span><button class="btn ghost" id="cwSpaceCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        '<label for="cwSpaceName">Space name</label><input type="text" id="cwSpaceName" placeholder="Work">' +
        '<label style="margin-top:14px">Bring teammates</label>' +
        (candidates.length
          ? '<div class="cw-space-agent-list" role="group" aria-label="Teammates to copy">' +
            candidates.map(function (agent) {
              return '<label class="cw-space-agent"><input type="checkbox" value="' + esc(agent.id) + '">' +
                '<span class="cw-space-agent-name">' + esc(agent.name) + '</span>' +
                '<span class="cw-space-agent-sub">' + esc(agent.tagline || '') + '</span></label>';
            }).join('') + '</div>'
          : '<div class="cw-note">No teammates in this space yet. You can create one right after switching.</div>') +
        '<div class="cw-note">Each space keeps its own agents, conversations and threads. Selected teammates are copied into the new space; the originals stay here. Leave all unchecked to start empty and create a new teammate.</div>' +
      '</div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwSpaceCreate">Create space</button></div></div>';
    document.body.appendChild(modal);
    var closeDialog = cwBindDialog(modal, '#cwSpaceName');
    var input = modal.querySelector('#cwSpaceName');
    var create = modal.querySelector('#cwSpaceCreate');
    modal.querySelector('#cwSpaceCancel').onclick = closeDialog;
    create.onclick = function () {
      if (create.disabled) return;
      var name = input.value.trim();
      if (!name) { toast('Give the space a name', true); return; }
      var picked = Array.prototype.slice.call(modal.querySelectorAll('.cw-space-agent input:checked')).map(function (box) { return box.value; });
      create.disabled = true;
      api('/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name, copyAgentIds: picked }) })
        .then(function (d) {
          closeDialog();
          return cwResetForSpace().then(function () {
            var copied = d && Array.isArray(d.copiedAgentIds) ? d.copiedAgentIds : [];
            // Land the user somewhere useful: the first copied teammate's chat,
            // or the new-teammate editor when the space starts empty.
            if (copied.length) cwOpenDm(copied[0]);
            else cwAgentModal(null);
          });
        })
        .catch(function (e) { create.disabled = false; toast(e.message, true); });
    };
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); create.click(); }
    });
  }

  /**
   * A space swap changes every agent, conversation and thread id. Drop all
   * view state bound to the previous space before loading the new document.
   * Roster and space lists are deliberately kept until the reload arrives.
   */
  function cwResetView() {
    var cw = cwEnsure();
    cwStopPoll();
    cw.active = null;
    cw.msgs = [];
    cw.lastSeq = 0;
    cw.lastChange = 0;
    cw.transcriptLoaded = false;
    cw.referencedMessageIds = [];
    cw.busy = false;
    cw.working = null;
    cw.progress = null;
    cw.progresses = [];
    cw.queued = 0;
    cw.threadId = null;
    cw.threads = [];
    cw.missions = [];
    cw.artifacts = [];
    cw.todos = [];
    cw.requests = [];
    cw.widgets = [];
    cw.folders = [];
    cw.usage = null;
    cw.searchQuery = '';
    cw.searchHits = [];
    cw.codingTasks = [];
    if (typeof cwStopCodingStream === 'function') cwStopCodingStream();
    if (cw.workbench) {
      cw.workbench.open = false;
      cw.workbench.items = [];
      cw.workbench.activeIndex = 0;
    }
    if (typeof cwRenderWorkbench === 'function') cwRenderWorkbench();
    cwSetSelectedAgent(null);
  }

  function cwResetForSpace() {
    cwResetView();
    return cwLoad(true);
  }

  function cwLoad(openFirst) {
    var cw = cwEnsure();
    cwStartComputerStream();
    var revision = cw.loadRevision = (cw.loadRevision || 0) + 1;
    var computerRevision = cw.computerRevision || 0;
    return Promise.all([api('/api/cowork/agents'), api('/api/cowork/conversations')]).then(function (results) {
      if (S.active !== 'cowork' || cw.loadRevision !== revision) return;
      var d = results[0];
      if (d.space && cw.space && cw.space.id !== d.space.id) cwResetView();
      cw.agents = d.agents || [];
      cw.skills = d.availableSkills || [];
      cw.memoryCounts = d.memoryCounts || {};
      if ((cw.computerRevision || 0) === computerRevision) cw.computers = (d.computers || []).filter(Boolean);
      cw.cloudServers = d.cloudServers || [];
      cw.profile = d.profile || {};
      cw.space = d.space || null;
      cw.spaces = Array.isArray(d.spaces) ? d.spaces : [];
      cw.convs = results[1].conversations || [];
      cwPersistOfflineRoster();
      cwRenderRail();
      if (openFirst && cw.convs.length > 0 && !cwActiveConv()) cwOpenConv(cw.convs[cw.convs.length - 1].id);
      else if (!cw.active) cwRenderChat();
      else { cwRenderMembers(); cwRenderTyping(); cwRenderInfo(); }
      if(cw.homeAction){
        var action=cw.homeAction;cw.homeAction=null;
        if(action.kind==='new')cwAgentModal(null);
        else if(action.kind==='profile')cwOpenProfile(action.agentId);
        else if(action.kind==='connections')cwOpenConnections(action.agentId);
        else if(action.kind==='conv'&&action.convId)cwOpenConv(action.convId,action.threadId||null);
        else if(action.kind==='chat'){
          if(action.agentId)cwOpenDm(action.agentId);
          else if(cw.active)cwOpenConv(cw.active);
          else if(cw.convs.length)cwOpenConv(cw.convs[cw.convs.length-1].id);
          else if(cw.selectedAgentId)cwOpenDm(cw.selectedAgentId);
          else if(cw.agents.length)cwOpenDm(cw.agents[0].id);
        } else if(action.agentId)cwOpenDm(action.agentId);
      }
    }).catch(function (e) {
      try {
        var cached = JSON.parse(localStorage.getItem(CW_OFFLINE_ROSTER_KEY) || 'null');
        if (cached && Array.isArray(cached.agents) && Array.isArray(cached.conversations) && S.active === 'cowork' && cw.loadRevision === revision) {
          cw.agents = cached.agents; cw.convs = cached.conversations;
          var active = cached.active && cw.convs.some(function (conversation) { return conversation.id === cached.active; })
            ? cached.active : cw.convs.length ? cw.convs[cw.convs.length - 1].id : null;
          cwRenderRail();
          if (active && openFirst) cwOpenConv(active);
          else if (!cw.active) cwRenderChat();
          if (cw.homeAction) {
            var action = cw.homeAction; cw.homeAction = null;
            if (action.kind === 'new') cwAgentModal(null);
            else if (action.kind === 'profile') cwOpenProfile(action.agentId);
            else if (action.kind === 'connections') cwOpenConnections(action.agentId);
            else if (action.kind === 'conv' && action.convId) cwOpenConv(action.convId, action.threadId || null);
            else if (action.kind === 'chat') {
              if (action.agentId) cwOpenDm(action.agentId);
              else if (active) cwOpenConv(active);
              else if (cw.selectedAgentId) cwOpenDm(cw.selectedAgentId);
              else if (cw.agents.length) cwOpenDm(cw.agents[0].id);
            } else if (action.agentId) cwOpenDm(action.agentId);
          }
          toast('Showing saved conversations offline. Reconnect to refresh.');
          return;
        }
      } catch (cacheError) {}
      toast(e.message, true);
    });
  }

  function cwRenderRail() {
    cwRenderNow();
    cwRenderWidgets();
    cwRenderTeammateSwitcher();
    var cw = cwEnsure();
    var agents = cwUniqueById(cw.agents);
    var el = $('cwRail');
    var cwRoot = $('cw');
    if (cwRoot) cwRoot.classList.toggle('cw-empty', agents.length === 0);
    if (typeof cwSyncProfileBadges === 'function') cwSyncProfileBadges();
    if (!el) return;
    var prevScroll = el.scrollTop || 0;
    // Active search: show cross-session recall results instead of the roster.
    if (cw.searchQuery) {
      var hits = cw.searchHits || [];
      var html = '<div class="cw-sec">RESULTS — "' + esc(cw.searchQuery) + '" (' + hits.length + ')</div>';
      if (!hits.length) html += '<div class="cw-empty-note">No past messages match. Related phrasing is included when an embedding provider is configured.</div>';
      hits.forEach(function (hit) {
        html += '<button class="cw-hit" data-conv="' + esc(hit.conversationId) + '">' +
          '<span class="cw-hit-title">' + esc(hit.conversationTitle) + ' · ' + esc(hit.role === 'agent' ? hit.agentName || 'agent' : hit.role) + '</span>' +
          '<span class="cw-hit-snippet">' + esc(hit.snippet) + '</span></button>';
      });
      html += '<button class="cw-item" id="cwSearchClear">← Back to the team</button>';
      el.innerHTML = html;
      el.querySelectorAll('[data-conv]').forEach(function (b) {
        b.onclick = function () { cw.searchQuery = ''; cw.searchHits = []; if ($('cwSearch')) $('cwSearch').value = ''; cwOpenConv(b.getAttribute('data-conv')); };
      });
      var clearBtn = $('cwSearchClear');
      if (clearBtn) clearBtn.onclick = function () { cw.searchQuery = ''; cw.searchHits = []; if ($('cwSearch')) $('cwSearch').value = ''; cwRenderRail(); };
      return;
    }
    var active = cwActiveConv();
    var selectedAgentId = cw.selectedAgentId || (active && (active.kind === 'dm' ? active.memberIds[0] : active.chiefId || active.memberIds[0]));
    var spaces = cwUniqueById(cw.spaces || []);
    var space = cw.space || null;
    var spaceHtml = spaces.length
      ? '<div class="cw-rail-sec-row"><div class="cw-sec" style="padding:0;">SPACE</div></div>' +
        '<select id="cwSpaceSelect" class="cw-space-select" aria-label="Switch space">' +
        spaces.map(function (entry) {
          return '<option value="' + esc(entry.id) + '"' + (space && space.id === entry.id ? ' selected' : '') + '>' + esc(entry.name) + '</option>';
        }).join('') +
        '<option value="__new__">+ New space</option></select>'
      : '';
    var html = spaceHtml + '<div class="cw-rail-sec-row"><div class="cw-sec" style="padding:0;">AGENTS</div><div class="cw-rail-sec-actions">' +
      (agents.length > 0 ? '<button type="button" class="cw-rail-del-all" id="cwRailDeleteAllAgents" title="Delete all agents (click twice to confirm)" aria-label="Delete all agents">' + cwIcon('trash') + '</button>' : '') +
      '<button type="button" class="cw-rail-add" id="cwRailNewAgent" title="Create new teammate" aria-label="Create new teammate">' + cwIcon('plus') + '</button></div></div>';
    if (agents.length === 0) html += '<div class="cw-empty-note">No teammates yet. Create the first profile — pick a name, a character and instructions.</div>';
    agents.forEach(function (a) {
      var selected = selectedAgentId === a.id;
      html += '<div class="cw-agent-row"><button class="cw-item cw-teammate' + (selected ? ' cur' : '') + '" data-agent="' + esc(a.id) + '">' + cwAva(a) +
        '<span class="cw-item-main"><span class="cw-item-name">' + esc(a.name) + '</span>' + cwCharacterStatusHtml(a, true) + '</span>' +
        (a.chiefOfStaff ? '<span class="cw-flag gold" title="Default chief of staff">' + cwIcon('crown') + '</span>' : '') + '</button>' +
        '<button type="button" class="cw-agent-del" data-delagent="' + esc(a.id) + '" data-delagent-name="' + esc(a.name) + '" title="Delete ' + esc(a.name) + ' (click twice)" aria-label="Delete ' + esc(a.name) + '">' + cwIcon('trash') + '</button></div>';
    });
    html += '<div class="cw-sec">THREADS' + (active && active.kind === 'group' ? ' · ' + esc(active.title) : '') + '</div>';
    if (!active || !selectedAgentId || !active.memberIds.includes(selectedAgentId)) {
      html += '<div class="cw-empty-note">Select a teammate to see their threads.</div>';
    } else {
      var flags = (active.telegram && active.telegram.enabled ? '<span class="cw-flag" title="Telegram gateway connected">' + cwIcon('plane') + '</span>' : '') +
        (active.schedule && active.schedule.enabled ? '<span class="cw-flag" title="Scheduled messages active">' + cwIcon('clock') + '</span>' : '');
      html += '<button class="cw-item' + (!cw.threadId ? ' cur' : '') + '" data-cwthread="" title="Main chat with ' + esc(active.title) + '">' +
        '<span class="cw-chat-glyph">' + cwIcon('chat') + '</span>' +
        '<span class="cw-item-main"><span class="cw-item-name">Main</span></span>' + flags + '</button>';
      cwUniqueById(cw.threads).forEach(function (thread) {
        html += '<div class="cw-thread-row"><button class="cw-item' + (cw.threadId === thread.id ? ' cur' : '') + '" data-cwthread="' + esc(thread.id) + '" title="' + esc(thread.topic || thread.title) + '">' +
          '<span class="cw-chat-glyph">' + cwIcon('chat') + '</span>' +
          '<span class="cw-item-main"><span class="cw-item-name">' + esc(thread.title) + '</span>' + (thread.topic ? '<span class="cw-item-sub">' + esc(thread.topic) + '</span>' : '') + '</span></button>' +
          (cw.threadId === thread.id ? '<button class="cw-thread-del" data-delthread="' + esc(thread.id) + '" title="Delete this thread" aria-label="Delete ' + esc(thread.title) + '">' + cwIcon('close') + '</button>' : '') + '</div>';
      });
      html += '<button class="cw-item cw-chat-new" id="cwNewThread">' + cwIcon('plus') + '<span class="cw-item-main"><span class="cw-item-name">New thread</span></span></button>';
    }
    var rooms = cwUniqueById(cw.convs.filter(function (conversation) { return conversation.kind === 'group' && conversation.memberIds.includes(selectedAgentId) && conversation.id !== cw.active; }));
    if (rooms.length) {
      html += '<div class="cw-sec">TEAM ROOMS</div>';
      rooms.forEach(function (room) {
        html += '<button class="cw-item" data-conv="' + esc(room.id) + '"><span class="cw-chat-glyph">' + cwIcon('users') + '</span>' +
          '<span class="cw-item-main"><span class="cw-item-name">' + esc(room.title) + '</span></span></button>';
      });
    }
    html += '<div class="cw-rail-sec-row"><div class="cw-sec" style="padding:0;">PROJECTS</div><button type="button" class="cw-rail-add" id="cwRailNewProject" title="Create new project" aria-label="Create new project">' + cwIcon('plus') + '</button></div>';
    html += '<div id="cwRailProjects"></div>';
    html += '<div class="cw-sec">CODING</div>';
    html += '<div id="cwRailCoding"></div>';
    html += '<div class="cw-sec">WIDGETS</div>';
    var widgets = cwUniqueById(cw.widgets);
    if (!widgets.length) html += '<div class="cw-empty-note">No widgets yet. Teammates pin live progress cards here; you can add one too.</div>';
    widgets.forEach(function (w) {
      html += '<button class="cw-item cw-widget" data-widget="' + esc(w.id) + '" title="' + esc(w.title) + '">' +
        '<span class="cw-ava cw-widget-ico">' + cwWidgetIcon(w) + '</span>' +
        '<span class="cw-item-main"><span class="cw-item-name">' + esc(w.title) + '</span><span class="cw-item-sub">' + esc(cwWidgetSummary(w)) + '</span></span></button>';
    });
    html += '<button class="cw-item" id="cwNewWidget" style="opacity:.85">' + cwIcon('plus') + '<span class="cw-item-main"><span class="cw-item-name">New widget</span><span class="cw-item-sub">a live card for the active chat</span></span></button>';
    el.innerHTML = html;
    var spaceSelect = $('cwSpaceSelect');
    if (spaceSelect) {
      spaceSelect.onchange = function () {
        var id = spaceSelect.value;
        if (!id) return;
        if (id === '__new__') {
          // Restore the visible value first; the modal owns the naming step.
          if (cw.space) spaceSelect.value = cw.space.id;
          cwCreateSpaceModal();
          return;
        }
        spaceSelect.disabled = true;
        api('/api/spaces/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id }) })
          .then(function () { return cwResetForSpace(); })
          .catch(function (e) { toast(e.message, true); cwRenderRail(); });
      };
    }
    el.querySelectorAll('[data-agent]').forEach(function (b) {
      b.onclick = function () { cwOpenDm(b.getAttribute('data-agent')); };
    });
    el.querySelectorAll('[data-delagent]').forEach(function (b) {
      var armTimer = null;
      b.onclick = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var id = b.getAttribute('data-delagent');
        var name = b.getAttribute('data-delagent-name') || 'agent';
        if (!b.classList.contains('armed')) {
          b.classList.add('armed');
          b.textContent = 'Sure?';
          armTimer = setTimeout(function () {
            b.classList.remove('armed');
            b.innerHTML = cwIcon('trash');
          }, 2500);
          return;
        }
        if (armTimer) clearTimeout(armTimer);
        b.disabled = true;
        var row = b.closest && b.closest('.cw-agent-row');
        if (row) row.style.opacity = '.4';
        cwQuickDeleteAgent(id, name).catch(function () {
          b.disabled = false;
          b.classList.remove('armed');
          b.innerHTML = cwIcon('trash');
          if (row) row.style.opacity = '';
        });
      };
    });
    var railDelAll = $('cwRailDeleteAllAgents');
    if (railDelAll) {
      var allTimer = null;
      railDelAll.onclick = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (!railDelAll.classList.contains('armed')) {
          railDelAll.classList.add('armed');
          railDelAll.textContent = 'Delete all?';
          allTimer = setTimeout(function () {
            railDelAll.classList.remove('armed');
            railDelAll.innerHTML = cwIcon('trash');
          }, 3000);
          return;
        }
        if (allTimer) clearTimeout(allTimer);
        railDelAll.disabled = true;
        cwDeleteAllAgents().catch(function () {
          railDelAll.disabled = false;
          railDelAll.classList.remove('armed');
          railDelAll.innerHTML = cwIcon('trash');
        });
      };
    }
    var railNewAgent = $('cwRailNewAgent');
    if (railNewAgent) railNewAgent.onclick = function () { cwAgentModal(null); };
    el.querySelectorAll('[data-conv]').forEach(function (b) {
      b.onclick = function () { cwOpenConv(b.getAttribute('data-conv')); };
    });
    el.querySelectorAll('[data-cwthread]').forEach(function (b) {
      b.onclick = function () { cwSwitchThread(b.getAttribute('data-cwthread') || null); };
    });
    el.querySelectorAll('[data-delthread]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-delthread');
        if (!confirm('Delete this thread and its messages?')) return;
        api('/api/cowork/conversations/' + encodeURIComponent(cw.active) + '/threads/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function () {
            cw.threads = (cw.threads || []).filter(function (thread) { return thread.id !== id; });
            cwSwitchThread(null);
            toast('Thread deleted');
          })
          .catch(function (e) { toast(e.message, true); });
      };
    });
    var addThread = $('cwNewThread');
    if (addThread) addThread.onclick = cwNewThreadModal;
    el.querySelectorAll('[data-widget]').forEach(function (b) {
      b.onclick = function () { cwWidgetModal(b.getAttribute('data-widget')); };
    });
    var newWidget = $('cwNewWidget');
    if (newWidget) {
      newWidget.onclick = function () {
        var conv = cwActiveConv();
        if (!conv) { toast('Open a chat first', true); return; }
        cwNewWidgetModal(conv);
      };
    }
    if (typeof cwRenderRailProjects === 'function') cwRenderRailProjects();
    if (typeof cwRenderRailCoding === 'function') cwRenderRailCoding();
    var railNewProject = $('cwRailNewProject');
    if (railNewProject) {
      railNewProject.onclick = function () {
        if (typeof newProject === 'function') newProject();
      };
    }
    if (typeof prevScroll === 'number' && prevScroll > 0) el.scrollTop = prevScroll;
  }

  function cwQuickDeleteAgent(agentId, agentName) {
    if (!agentId) return Promise.resolve();
    return api('/api/cowork/agents/' + encodeURIComponent(agentId), { method: 'DELETE' }).then(function () {
      var cw = cwEnsure();
      var activeConv = cwActiveConv();
      var deletedActive = Boolean(activeConv && activeConv.kind === 'dm' && activeConv.memberIds && activeConv.memberIds[0] === agentId);
      cw.agents = (cw.agents || []).filter(function (a) { return a.id !== agentId; });
      if (cw.selectedAgentId === agentId) cwSetSelectedAgent(cw.agents[0] ? cw.agents[0].id : null);
      if (deletedActive || cw.agents.length === 0) {
        cwStopPoll();
        cw.active = null;
        cw.msgs = [];
        cw.threadId = null;
        cw.threads = [];
      }
      if (cw.profileOpen && cw.profileAgentId === agentId && typeof cwReturnToChat === 'function') cwReturnToChat();
      if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.refreshAgents === 'function') window.__gituAstryx.refreshAgents();
      cwLoad(true);
      toast('Deleted ' + (agentName || 'agent'));
    }).catch(function (e) {
      toast((e && e.message) || 'Could not delete agent', true);
      throw e;
    });
  }

  function cwDeleteAllAgents() {
    var cw = cwEnsure();
    var count = (cw.agents || []).length;
    if (!count) return Promise.resolve();
    return api('/api/cowork/agents', { method: 'DELETE' }).then(function (d) {
      cwStopPoll();
      cw.agents = [];
      cw.convs = [];
      cw.active = null;
      cw.msgs = [];
      cw.threadId = null;
      cw.threads = [];
      cwSetSelectedAgent(null);
      if (cw.profileOpen && typeof cwReturnToChat === 'function') cwReturnToChat();
      if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.refreshAgents === 'function') window.__gituAstryx.refreshAgents();
      cwLoad(true);
      var deleted = (d && typeof d.deletedCount === 'number') ? d.deletedCount : count;
      toast(deleted === 1 ? 'Deleted 1 agent' : 'Deleted all ' + deleted + ' agents');
    }).catch(function (e) {
      toast((e && e.message) || 'Could not delete all agents', true);
      throw e;
    });
  }

  function cwRenderTeammateSwitcher() {
    var host=$('cwTeammateSwitcher'),chat=$('cwChat');
    if(host)host.hidden=true;
    if(chat)chat.classList.remove('has-teammate-switcher');
  }

  function cwOpenDm(agentId) {
    var cw = cwEnsure();
    cwSetSelectedAgent(agentId);
    var matches = cw.convs.filter(function (c) { return c.kind === 'dm' && c.memberIds[0] === agentId; });
    var existing = matches.find(function(c){return c.id===cw.active;}) || matches.sort(function(a,b){return String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||''));})[0];
    if (existing) { if (existing.id !== cw.active || cw.connectionsOpen || cw.profileOpen) cwOpenConv(existing.id); else cwRenderRail(); return; }
    return api('/api/cowork/conversations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'dm', memberIds: [agentId] }) })
      .then(function (d) { if (!cw.convs.some(function (c) { return c.id === d.conversation.id; })) cw.convs.push(d.conversation); cwRenderRail(); cwOpenConv(d.conversation.id); })
      .catch(function (e) { toast(e.message, true); });
  }

  function cwOpenConv(id, threadId) {
    var cw = cwEnsure();
    cw.profileOpen = false;
    cw.profileRevision = (cw.profileRevision || 0) + 1;
    cw.connectionsOpen = false;
    cw.connectionRevision = (cw.connectionRevision || 0) + 1;
    cwSaveDraft();
    cwRememberChat();
    cwStopPoll();
    cw.active = id;
    cw.codingTasks = [];
    if (cw.workbench && cw.workbench.open && cw.workbench.items && cw.workbench.items[cw.workbench.activeIndex] && cw.workbench.items[cw.workbench.activeIndex].runId) {
      cw.workbench.open = false;
      if (typeof cwRenderWorkbench === 'function') cwRenderWorkbench();
    }
    var conversation = cw.convs.find(function (item) { return item.id === id; });
    if (conversation) {
      if (conversation.kind === 'dm') cwSetSelectedAgent(conversation.memberIds[0]);
      else if (!conversation.memberIds.includes(cw.selectedAgentId)) cwSetSelectedAgent(conversation.chiefId || conversation.memberIds[0]);
    }
    cw.threadId = (threadId === undefined ? conversation && conversation.activeThreadId : threadId) || null;
    cw.threadActivationSeq = conversation && conversation.threadActivationSeq || 0;
    cw.threads = [];
    cw.folders = [];
    cw.widgets = [];
    cw.msgs = cwLocalMessages();
    cw.lastSeq = 0;
    cw.transcriptLoaded = false;
    cw.lastChange = 0;
    cw.referencedMessageIds = [];
    cw.busy = false;
    cw.working = null;
    cw.progress = null;
    cw.progresses = [];
    cw.workHistory = [];
    cw.queued = 0;
    cw.artifacts = [];
    cw.todos = [];
    cw.requests = [];
    cw.usage = null;
    cw.pendingFiles = [];
    cw.rosterRevision = -1;
    cwRestoreChat();
    var cwRoot = $('cw');
    if (cwRoot) cwRoot.classList.remove('rail-open');
    cwRenderRail();
    cwRenderChat();
    cwStartStream(id);
    cwPoll();
    cw.timer = setInterval(cwPoll, 2000);
    if(typeof cwFinishProfileTaskNavigation==='function')cwFinishProfileTaskNavigation();
  }

  /** Switch between the Main thread and a topic thread; restarts the stream. */
  function cwSwitchThread(threadId) {
    var cw = cwEnsure();
    if (cw.threadId === (threadId || null)) return;
    cwSaveDraft();
    cwRememberChat();
    cwStopPoll();
    cw.threadId = threadId || null;
    cw.codingTasks = [];
    cw.msgs = cwLocalMessages();
    cw.lastSeq = 0;
    cw.transcriptLoaded = false;
    cw.lastChange = 0;
    cw.referencedMessageIds = [];
    cw.busy = false;
    cw.working = null;
    cw.progress = null;
    cw.progresses = [];
    cw.workHistory = [];
    cw.queued = 0;
    cw.artifacts = [];
    cw.todos = [];
    cw.requests = [];
    cw.usage = null;
    cw.pendingFiles = [];
    cwRestoreChat();
    var cwRoot = $('cw');
    if (cwRoot) cwRoot.classList.remove('rail-open');
    cwRenderRail();
    cwRenderChat();
    cwStartStream(cw.active);
    cwPoll();
    cw.timer = setInterval(cwPoll, 2000);
  }

  function cwNewThreadModal() {
    var cw = cwEnsure();
    var conv = cwActiveConv();
    if (!conv) return;
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','cwThreadTitle');
    modal.innerHTML =
      '<div class="box"><div class="bar"><span id="cwThreadTitle">New thread</span><span style="flex:1"></span><button class="btn ghost" id="cwThCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        '<label for="cwThTitle">Thread title</label><input type="text" id="cwThTitle" placeholder="Launch copy">' +
        '<label for="cwThTopic">Topic / brief (optional)</label><textarea id="cwThTopic" rows="2" placeholder="Only landing-page copy; leave pricing alone"></textarea>' +
        '<div class="cw-note">Threads keep unrelated topics apart. This thread gets its own messages and its own reply from the team; the Main thread stays clean.</div>' +
      '</div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwThSave">Create thread</button></div></div>';
    document.body.appendChild(modal);
    var closeDialog = cwBindDialog(modal, '#cwThTitle');
    modal.querySelector('#cwThCancel').onclick = closeDialog;
    modal.querySelector('#cwThSave').onclick = function () {
      var save = modal.querySelector('#cwThSave');
      if (save.disabled) return;
      var title = modal.querySelector('#cwThTitle').value.trim();
      if (!title) { toast('Give the thread a title', true); return; }
      save.disabled = true;
      api('/api/cowork/conversations/' + encodeURIComponent(conv.id) + '/threads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: title, topic: modal.querySelector('#cwThTopic').value.trim() }) })
        .then(function (d) {
          closeDialog();
          if (cw.active !== conv.id) return;
          cw.threads = (cw.threads || []).concat([d.thread]);
          cwSwitchThread(d.thread.id);
        })
        .catch(function (e) { save.disabled = false; toast(e.message, true); });
    };
  }

  function cwRenderChat() {
    cwEnsure().galleryOpen = false;
    var cw = cwEnsure();
    if (cw.connectionsOpen || cw.profileOpen) return;
    var chat = $('cwChat');
    if (!chat) return;
    var previous = $('cwMsgs');
    var sameChat = chat.getAttribute('data-cwchat-key') === cwChatKey();
    var scroll = sameChat && previous ? cwCaptureScroll(previous) : null;
    chat.setAttribute('data-cwchat-key', cwChatKey());
    cwDisposeSubagentOrbs();
    var conv = cwActiveConv();
    document.title = conv ? conv.title + ' — Cowork' : 'Cowork — Agent Gitu';
    cwApplyCharacterTheme();
    if (!conv) {
      chat.innerHTML =
        cwPageNavHtml('chat',cwProfileAgent())+
        '<div class="cw-hero">' +
          '<span class="cw-hero-ico">' + cwIcon('users') + '</span>' +
          '<h1>Your team, in one place</h1>' +
          '<p>Give your teammates real work. They remember progress, use your tools and browser, and bring back finished files. Work on this computer or choose an optional private computer for each teammate.</p>' +
          '<div class="cw-hero-cta"><button class="btn dark" id="cwHeroAgent">New teammate</button><button class="btn ghost" id="cwHeroGroup">New group chat</button></div>' +
          (cw.agents.length === 0 ? '<div class="cw-hero-back"><button class="btn ghost" id="cwHeroBack">Back to workspace</button></div>' : '') +
        '</div>';
      $('cwHeroAgent').onclick = function () { cwAgentModal(null); };
      cwBindTopNav();
      $('cwHeroGroup').onclick = function () { cwGroupModal(); };
      var heroBack = $('cwHeroBack');
      if (heroBack) heroBack.onclick = cwExit;
      if ($('cwInfo')) $('cwInfo').innerHTML = '';
      cwSyncPanels();
      cwBindFloatingComposer();
      return;
    }
    var members = cwConvMembers(conv);
    var activeThread = cw.threadId ? (cw.threads || []).filter(function (t) { return t.id === cw.threadId; })[0] : null;
    var headAgent = conv.kind === 'group' ? members.find(function(member){return member.id===(cw.selectedAgentId||conv.chiefId);})||members[0] : members[0];
    var headAva = headAgent ? cwAva(headAgent) : '<span class="cw-ava">'+cwAvaImg({shape:'dot-orb',color:'#ff6b57'})+'</span>';
    var headAgentName = headAgent ? headAgent.name : 'Pikpam';
    var headTitle = activeThread ? activeThread.title : (conv.title || headAgentName);
    chat.innerHTML =
      '<div class="cw-chat-head">' +
        '<div class="cw-head-left">' +
          '<button class="cw-info-toggle" id="cwBack" aria-label="Open sidebar" title="Open sidebar">' + cwIcon('panel') + '</button>' +
          '<div class="cw-head-crumb">' +
            '<span class="cw-head-agent">' + esc(headAgentName) + '</span>' +
            '<span class="cw-head-sep" aria-hidden="true">/</span>' +
            '<span class="cw-head-title" id="cwHeadTitle">' + esc(headTitle) + '</span>' +
            '<span class="cw-status-pill" id="cwHeadWorking"' + (cw.busy ? '' : ' hidden') + '>Working</span>' +
          '</div>' +
        '</div>' +
        '<nav class="cw-top-nav" aria-label="App modes">' +
          '<button type="button" id="cwCurrentChat" aria-label="Cowork mode" title="Cowork mode" aria-pressed="true"><span class="cw-chat-face" id="cwChatAvatar" aria-hidden="true">' + headAva + '</span><span>Cowork</span></button>' +
          '<button type="button" id="cwHomeBtn" aria-label="Code mode" title="Code mode">' + cwIcon('home') + '<span>Code</span></button>' +
          '<button type="button" id="cwInboxBtn" aria-label="Inbox mode" title="Collaborative Inbox">' + cwIcon('users') + '<span>Inbox</span></button>' +
        '</nav>' +
        '<div class="cw-team-strip" id="cwTeamStrip" hidden aria-live="polite" aria-label="Team collaboration"></div>' +
        '<div class="cw-visually-hidden"><span id="cwChatTitle">' + esc(activeThread ? activeThread.title : conv.title) + '</span>' +
        '<span class="cw-persona-status" id="cwCharacterStatus" role="status" aria-live="polite" aria-atomic="true"><span>AI teammate · Ready</span><i class="cw-persona-tool" aria-hidden="true" hidden></i></span>' +
        '<span id="cwMemberNames">' + esc((activeThread ? conv.title + ' · ' : '') + members.map(function (m) { return '@' + m.name; }).join(' · ')) + '</span>' +
        '<span id="cwMissionBadge"' + ((cw.missions || []).some(function (m) { return m.conversationId === conv.id && m.status === 'running'; }) ? '' : ' hidden') + '>Mission running</span>' +
        (conv.telegram && conv.telegram.enabled ? '<span class="chip ok" title="Telegram gateway on">' + cwIcon('plane') + 'Telegram</span>' : '') +
        (conv.schedule && conv.schedule.enabled ? '<span class="chip" title="Scheduled messages on">' + cwIcon('clock') + esc(conv.schedule.every) + '</span>' : '') + '</div>' +
        '<div class="cw-head-right">' +
          '<button type="button" class="cw-head-btn" id="cwHeadNewBtn" aria-label="New conversation" title="New conversation">' + cwIcon('plus') + '</button>' +
          '<button type="button" class="cw-head-btn cw-head-computer" id="cwHeadComputerBtn" aria-label="Live computer" title="Open live computer">' + cwIcon('monitor') + '<span>Computer</span><span class="cw-comp-dot" aria-hidden="true"></span></button>' +
          '<button type="button" class="cw-tools-toggle" id="cwToolsBtn" aria-label="Tools and activities" title="Tools and activities" popovertarget="cwToolsMenu">' + cwIcon('dots') + '<span class="cw-tools-badge" id="cwToolsBadge" hidden></span></button>' +
        '</div>' +
        '<div class="cw-message-menu cw-tools-menu" id="cwToolsMenu" popover="auto" aria-label="Tools and activities">' +
          '<button type="button" class="cw-tool-item" id="cwGroupsMenuBtn" aria-label="Groups" title="Connected groups">' + cwIcon('users') + '<span>Groups</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwInfoBtn" aria-label="Agent profile" title="Agent profile" aria-controls="cwChat" aria-pressed="false">' + cwIcon('user') + '<span>Profile</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwConnectionsMenuBtn" aria-label="Connections" title="Connections">' + cwIcon('link') + '<span>Connections</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwSkillsMenuBtn" aria-label="Skills" title="Reusable agent skills">' + cwIcon('bolt') + '<span>Skills</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwScheduledMenuBtn" aria-label="Scheduled" title="Scheduled tasks and reminders">' + cwIcon('clock') + '<span>Scheduled</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwSettingsMenuBtn" aria-label="Settings" title="Workspace settings">' + cwIcon('sliders') + '<span>Settings</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwAssistantSettings" data-pa-settings aria-label="Personal assistant preferences" title="Personal assistant">' + cwIcon('crown') + '<span>Personal assistant</span></button>' +
          '<button type="button" class="cw-tool-item" id="cwChiefMenuBtn" aria-label="Chief of Staff authority and decision log" title="Chief of Staff">' + cwIcon('sliders') + '<span>Chief of Staff</span><span class="cw-tool-count" id="cwChiefRuleCount" hidden style="margin-left:auto;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--card2);border:1px solid var(--border);color:var(--muted)"></span></button>' +
          cwSessionNavHtml() +
          '<button type="button" class="cw-tool-item cw-computer-toggle" id="cwComputerBtn" aria-label="Computer activity" title="Computer activity" aria-controls="cwInlineComputer" hidden>' + cwIcon('monitor') + '<span>Computer</span><span class="cw-tool-dot" id="cwComputerDot" aria-hidden="true"></span></button>' +
          '<button type="button" class="cw-tool-item cw-gallery-toggle" id="cwMediaBtn" aria-label="Media and files" title="Media and files">' + cwIcon('image') + '<span>Media &amp; files</span></button>' +
          (typeof cwWidgetToggleHtml === 'function' ? cwWidgetToggleHtml() : '') +
        '</div>' +
      '</div>' +
      '<nav class="cw-teammate-switcher" id="cwTeammateSwitcher" aria-label="Switch teammate" hidden></nav>' +
      '<div class="cw-mission-banner" id="cwMissionBanner" hidden aria-live="polite"></div>' +
      '<div class="cw-msgs" id="cwMsgs"></div>' +
      '<div class="cw-composer-wrap" id="cwComposerWrap">' +
        '<div class="cw-slash-menu" id="cwSlashMenu" role="listbox" aria-label="Slash commands" hidden></div>' +
        '<div class="cw-context-bar" id="cwContextBar" hidden></div>' +
        '<div class="cw-clean-activity" id="cwCleanActivity" hidden><span class="cw-clean-status" id="cwCleanStatus" role="status" aria-live="polite" aria-atomic="true"><span class="cw-clean-icon" id="cwCleanIcon" aria-hidden="true" hidden></span><span id="cwCleanLabel"></span></span></div>' +
        '<div class="cw-delivery" id="cwDelivery" aria-label="Message delivery" hidden><button type="button" data-cwdelivery="steer" aria-pressed="true" title="Guide the current task at its next safe step">' + cwIcon('bolt') + 'Steer</button><button type="button" data-cwdelivery="queue" aria-pressed="false" title="Start this request after the current task finishes">' + cwIcon('clock') + 'Queue</button><button type="button" data-cwdelivery="question" aria-pressed="false" title="Ask a question while work continues">' + cwIcon('chat') + 'Ask</button><span class="cw-delivery-note" id="cwDeliveryNote"></span></div>' +
        '<div class="cw-work" id="cwWork"></div>' +
        '<div class="cw-composer-folders" id="cwComposerFolders" aria-label="Tagged folders" hidden></div>' +
        '<div class="cw-pending" id="cwPending"></div>' +
        '<div class="cw-pending cw-references" id="cwReferences" aria-label="Referenced messages"></div>' +
        cwWidgetIntentHtml() +
        '<div class="cw-mentions" id="cwMentions"' + (conv.memberIds.length > 1 ? '' : ' hidden') + '></div>' +
        '<div class="cw-composer-topline" id="cwComposerTopline">' +
          '<button type="button" class="cw-project-pill" id="cwProjectBtn" title="Switch or create coding project" aria-label="Switch or create coding project" popovertarget="cwProjectMenu">' + cwIcon('folder') + '<span class="cw-project-pill-name">' + esc(typeof cwActiveProjectName === 'function' ? cwActiveProjectName() : 'Project') + '</span><span class="cw-project-pill-caret" aria-hidden="true">&#9662;</span></button>' +
          '<div class="cw-message-menu cw-project-menu" id="cwProjectMenu" popover="auto" aria-label="Switch or create coding project"></div>' +
        '</div>' +
        '<div class="cw-composer"><input type="file" id="cwFile" multiple hidden>' +
        '<button class="cw-attach" id="cwPlus" title="Files, mission, folder or schedule" aria-label="Add files, mission, folder or schedule" popovertarget="cwPlusMenu">' + cwIcon('plus') + '</button>' +
        '<button class="cw-refine" id="cwRefine" title="Refine this message with the helper" aria-label="Refine message">' + cwIcon('refine') + '</button>' +
        '<textarea id="cwInput" rows="1" placeholder="' + (conv.memberIds.length > 1 ? 'Message the team — @Name targets one teammate' : 'Message ' + esc(conv.title)) + (activeThread ? ' — ' + esc(activeThread.title) : '') + '"></textarea>' +
        '<button type="button" class="voice-phone" id="cwVoiceCall" aria-label="Call this teammate" title="Talk live" aria-pressed="false">' + cwIcon('phone') + '</button>' +
        '<button class="cw-stop-secondary" id="cwStop" title="Stop the team" aria-label="Stop the team" hidden>' + cwIcon('stop') + '</button>' +
        '<button class="cw-send" id="cwSend" title="Send (Enter)" aria-label="Send message">' + cwIcon('send') + '</button>' +
        '<div class="cw-message-menu cw-plus-menu" id="cwPlusMenu" popover="auto" aria-label="Add to this chat">' +
          '<button type="button" data-cwplus="attach">' + cwIcon('paperclip') + ' Choose files</button>' +
          '<button type="button" data-cwplus="mission">' + cwIcon('target') + ' New mission</button>' +
          '<button type="button" data-cwplus="folder">' + cwIcon('folder') + ' Tag folder</button>' +
          '<button type="button" data-cwplus="new-project">' + cwIcon('plus') + ' New project</button>' +
          '<button type="button" data-cwplus="schedule">' + cwIcon('clock') + ' Schedule</button>' +
          '<button type="button" data-cwplus="workbench">' + cwIcon('panel') + ' Live Workbench</button>' +
          '<button type="button" data-cwplus="pulse">' + cwIcon('bolt') + ' Pulse Digest</button>' +
          '<button type="button" data-cwplus="compact">' + cwIcon('sliders') + ' Compact Context</button>' +
          '<button type="button" data-cwplus="palette">' + cwIcon('search') + ' Command Palette</button>' +
          '<div class="cw-plus-context" id="cwPlusContext"></div>' +
        '</div>' +
        '</div>' +
      '</div>';
    var mediaBtn = $('cwMediaBtn');
    if (mediaBtn) mediaBtn.onclick = function () { cwOpenGallery(); };
    var headNewBtn = $('cwHeadNewBtn');
    if (headNewBtn) headNewBtn.onclick = function () { if (typeof cwNewSessionModal === 'function') cwNewSessionModal(); else cwAgentModal(null); };
    var headCompBtn = $('cwHeadComputerBtn');
    if (headCompBtn) headCompBtn.onclick = function () {
      var hiddenComp = $('cwComputerBtn');
      if (hiddenComp && !hiddenComp.hidden && typeof hiddenComp.click === 'function') { hiddenComp.click(); return; }
      if (typeof cwToggleInlineComputer === 'function') cwToggleInlineComputer();
      else if (typeof cwOpenDesktopDialog === 'function') cwOpenDesktopDialog();
      else toast('Live computer starts automatically when your teammate opens a desktop or browser.');
    };
    var toolsBtn = $('cwToolsBtn');
    var toolsMenu = $('cwToolsMenu');
    if (toolsBtn && toolsMenu) {
      toolsBtn.onclick = function () {
        var rect = toolsBtn.getBoundingClientRect();
        toolsMenu.style.left = 'auto';
        toolsMenu.style.right = Math.max(12, Math.round(window.innerWidth - rect.right)) + 'px';
        toolsMenu.style.top = Math.round(rect.bottom + 8) + 'px';
        toolsMenu.style.bottom = 'auto';
      };
      toolsMenu.addEventListener('click', function (e) {
        var item = e.target && e.target.closest && e.target.closest('button');
        if (item && typeof toolsMenu.hidePopover === 'function') {
          try { toolsMenu.hidePopover(); } catch (err) {}
        }
      });
    }
    var groupsMenuBtn = $('cwGroupsMenuBtn'); if (groupsMenuBtn) groupsMenuBtn.onclick = function () { if (typeof cwSessionsModal === 'function') cwSessionsModal('groups'); else if (typeof cwGroupModal === 'function') cwGroupModal(); };
    var infoBtn = $('cwInfoBtn'); if (infoBtn) infoBtn.onclick = function () { cwOpenProfile(); };
    var connMenuBtn = $('cwConnectionsMenuBtn'); if (connMenuBtn) connMenuBtn.onclick = function () { cwOpenConnections(); };
    var skillsMenuBtn = $('cwSkillsMenuBtn'); if (skillsMenuBtn) skillsMenuBtn.onclick = function () { if (typeof openSettings === 'function') openSettings('skills'); };
    var schedMenuBtn = $('cwScheduledMenuBtn'); if (schedMenuBtn) schedMenuBtn.onclick = function () { if (typeof openSettings === 'function') openSettings('cron'); };
    var setMenuBtn = $('cwSettingsMenuBtn'); if (setMenuBtn) setMenuBtn.onclick = function () { if (typeof openSettings === 'function') openSettings('overview'); };
    var chiefMenuBtn = $('cwChiefMenuBtn');
    if (chiefMenuBtn) {
      chiefMenuBtn.onclick = function () {
        var tm = $('cwToolsMenu');
        if (tm && typeof tm.hidePopover === 'function') try { tm.hidePopover(); } catch (e) {}
        if (typeof cwChiefModal === 'function') cwChiefModal();
      };
      api('/api/chief/settings').then(function (data) {
        var badge = $('cwChiefRuleCount');
        if (!badge || !data || !data.settings) return;
        var st = data.settings;
        var count = (st.standingAnswers ? st.standingAnswers.length : 0) + (st.standingCommands ? st.standingCommands.length : 0);
        if (count > 0) { badge.textContent = String(count); badge.hidden = false; }
        else { badge.textContent = ''; badge.hidden = true; }
      }).catch(function () {});
    }
    cwBindTopNav();
    cwRenderTeammateSwitcher();
    $('cwVoiceCall').onclick=function(){if(typeof startGituVoice==='function')startGituVoice({kind:'cowork',conversationId:cw.active,threadId:cw.threadId||undefined,agentId:cw.selectedAgentId||(conv.kind==='dm'?conv.memberIds[0]:conv.chiefId||conv.memberIds[0])});};
    if(typeof voiceUpdateButtons==='function')voiceUpdateButtons();
    if(typeof voiceSyncComposerDock==='function')voiceSyncComposerDock();
    $('cwDelivery').querySelectorAll('[data-cwdelivery]').forEach(function(button){button.onclick=function(){cw.delivery=button.getAttribute('data-cwdelivery');cwRenderComposerAction();};});
    cwSyncPanels();
    cwRenderWidgets();
    var back = $('cwBack');
    if (back) back.onclick = function () {
      var root = $('cw'), rail = root && root.querySelector ? root.querySelector('.cw-rail') : null;
      if (rail) {
        if (window.innerWidth <= 720) root.classList.add('rail-open');
        else { cw.railCollapsed = false; cwSavePanelPreferences(); }
        cwSyncPanels();
      } else if (typeof cwSessionsModal === 'function') {
        cwSessionsModal('sessions');
      }
    };
    var input = $('cwInput');
    cwRestoreDraft(input);
    cwRenderWidgetIntent();
    input.addEventListener('paste', cwPasteImages);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); cwSend(); } });
    input.addEventListener('input', function () { input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight) + 'px'; cwSaveDraft(); cwRenderComposerAction(); cwUpdateJumpLatest(); if (typeof cwUpdateSlashMenu === 'function') cwUpdateSlashMenu(); });
    $('cwMsgs').addEventListener('toggle', function () { cwUpdateJumpLatest(); }, true);
    $('cwFile').onchange = function () { cwAddFiles(Array.prototype.slice.call($('cwFile').files || [])); $('cwFile').value = ''; };showFileLimitNear($('cwFile'));
    $('cwSend').onclick = cwSend;
    $('cwStop').onclick = cwStopRun;
    if ($('cwRefine')) $('cwRefine').onclick = cwRefineDraft;
    // "+" menu: Mission / Tag folder / Schedule. The popover toggles natively
    // via popovertarget; we only position it above the composer like the
    // per-message action menus.
    var plusBtn = $('cwPlus');
    var plusMenu = $('cwPlusMenu');
    if (plusBtn && plusMenu) {
      plusBtn.onclick = function () {
        var rect = plusBtn.getBoundingClientRect();
        plusMenu.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - 200)) + 'px';
        plusMenu.style.top = 'auto';
        plusMenu.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
      };
      plusMenu.querySelectorAll('[data-cwplus]').forEach(function (b) {
        b.onclick = function () {
          plusMenu.hidePopover();
          var action = b.getAttribute('data-cwplus');
          if (action === 'mission') cwMissionModal(conv);
          else if(action==='attach')$('cwFile').click();
          else if (action === 'folder') cwFolderModal(conv);
          else if (action === 'new-project' && typeof newProject === 'function') newProject();
          else if (action === 'schedule') cwScheduleModal(conv);
          else if (action === 'workbench' && typeof cwToggleWorkbench === 'function') cwToggleWorkbench();
          else if (action === 'pulse' && typeof cwOpenPulseModal === 'function') cwOpenPulseModal();
          else if (action === 'compact' && typeof cwRunSlashCommand === 'function') cwRunSlashCommand('/compact');
          else if (action === 'palette' && typeof cwOpenCommandPalette === 'function') cwOpenCommandPalette();
        };
      });
    }
    cwRenderMembers();
    cwRenderMissionBadge();
    cwRenderMsgs();
    cwRenderWork();
    cwRenderFolders();
    cwRenderPending();
    cwRenderReferences();
    cwRenderInfo();
    cwRenderTyping();
    if (typeof cwRenderContextMeter === 'function') cwRenderContextMeter();
    if (typeof cwRenderWorkbench === 'function') cwRenderWorkbench();
    cwBindFloatingComposer();
    var projBtn = $('cwProjectBtn'), projMenu = $('cwProjectMenu');
    if (projBtn && projMenu) {
      projBtn.onclick = function () {
        if (typeof projBtn.getBoundingClientRect === 'function' && typeof window !== 'undefined') {
          var rect = projBtn.getBoundingClientRect();
          projMenu.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - 260)) + 'px';
          projMenu.style.top = 'auto';
          projMenu.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
        }
      };
    }
    if (typeof cwRenderProjectPill === 'function') cwRenderProjectPill();
    if (scroll) cwRestoreScroll($('cwMsgs'), scroll);
    else cwJumpLatest();
  }

  // Updating the roster must preserve the user's draft and cursor.
  function cwRenderMembers() {
    var cw = cwEnsure();
    var conv = cwActiveConv();
    if (!conv) return;
    var members = cwConvMembers(conv);
    var navAvatar=$('cwChatAvatar'),navAgent=conv.kind==='group'?members.find(function(member){return member.id===(cw.selectedAgentId||conv.chiefId);})||members[0]:members[0];
    if(navAvatar&&navAgent){var avatarKey=JSON.stringify([navAgent.id,navAgent.avatar,cw.busy,cw.working]);if(navAvatar._avatarKey!==avatarKey){navAvatar._avatarKey=avatarKey;navAvatar.innerHTML=cwAva(navAgent);}}
    var activeThread = cw.threadId ? (cw.threads || []).filter(function (thread) { return thread.id === cw.threadId; })[0] : null;
    var title = $('cwChatTitle');
    if (title) title.textContent = activeThread ? activeThread.title : conv.title;
    var shellTitle = $('cwShellTitle');
    if (shellTitle) shellTitle.textContent = activeThread ? activeThread.title : conv.title;
    var names = $('cwMemberNames');
    if (names) names.textContent = (activeThread ? conv.title + ' · ' : '') + members.map(function (m) { return '@' + m.name; }).join(' · ');
    var input = $('cwInput');
    if (input && activeThread) input.placeholder = (conv.memberIds.length > 1 ? 'Message the team — @Name targets one teammate' : 'Message ' + conv.title) + ' — ' + activeThread.title;
    var men = $('cwMentions');
    if (men) men.innerHTML = '';
    if (conv.memberIds.length > 1 && men) {
      members.forEach(function (m) {
        var b = document.createElement('button');
        b.textContent = '@' + m.name;
        b.title = 'Insert @' + m.name;
        b.onclick = function () {
          var input = $('cwInput');
          if (!input) return;
          var at = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
          var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : at;
          var inserted = '@' + m.name + ' ';
          input.value = input.value.slice(0, at) + inserted + input.value.slice(end);
          var caret = at + inserted.length;
          cwSaveDraft();
          cwRenderComposerAction();
          input.focus();
          if (typeof input.setSelectionRange === 'function') input.setSelectionRange(caret, caret);
        };
        men.appendChild(b);
      });
    }
  }

  function cwMissionAction(id, action, body) {
    var path = action === 'cancel'
      ? '/api/cowork/missions/' + encodeURIComponent(id)
      : '/api/cowork/missions/' + encodeURIComponent(id) + '/' + action;
    var opts = action === 'cancel'
      ? { method: 'DELETE' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) };
    return api(path, opts).then(function () {
      if (action === 'pause') toast('Mission paused');
      else if (action === 'resume') toast('Mission resuming');
      else if (action === 'budget') toast('Budget raised — the mission is resuming');
      else if (action === 'cancel') toast('Mission cancelled');
      cwPoll();
    }).catch(function (e) { toast(e.message, true); });
  }

  function cwRenderMissionBadge() {
    var cw = cwEnsure();
    var active = (cw.missions || []).filter(function (mission) {
      return mission.conversationId === cw.active && (mission.status === 'running' || mission.status === 'blocked' || mission.status === 'paused' || (mission.status === 'failed' && mission.stoppedForBudget));
    });
    var primary = active.find(function (m) { return m.status === 'blocked'; })
      || active.find(function (m) { return m.status === 'running'; })
      || active.find(function (m) { return m.status === 'paused'; })
      || active[0];
    var badge = $('cwMissionBadge');
    if (badge) {
      badge.hidden = !primary || primary.status === 'failed';
      if (primary) {
        badge.textContent = primary.status === 'blocked' ? 'Mission needs input' : primary.status === 'paused' ? 'Mission paused' : 'Mission running';
      }
    }
    var banner = $('cwMissionBanner');
    if (!banner) return;
    if (!primary) {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }
    banner.hidden = false;
    var chip = primary.status === 'running' ? '<span class="chip ok">Running</span>'
      : primary.status === 'blocked' ? '<span class="chip" style="color:var(--evidence)">Needs input</span>'
      : primary.status === 'paused' ? '<span class="chip">Paused</span>'
      : '<span class="chip bad">Budget reached</span>';
    var criteriaTotal = Array.isArray(primary.criteria) ? primary.criteria.length : 0;
    var criteriaDone = Array.isArray(primary.criteriaMet) ? primary.criteriaMet.filter(Boolean).length : 0;
    var meta = 'Session ' + (primary.turns || 0) + '/' + (primary.maxTurns || 12) +
      (criteriaTotal > 0 ? ' · ' + criteriaDone + '/' + criteriaTotal + ' criteria' : '') +
      (primary.budgetSpentUsd !== undefined ? ' · $' + Number(primary.budgetSpentUsd).toFixed(2) + (primary.budget ? ' / $' + Number(primary.budget.maxCostUsd).toFixed(2) : '') : '');
    var detail = primary.status === 'blocked' && primary.blockers
      ? primary.blockers
      : primary.status === 'failed' && primary.result
        ? primary.result
        : (primary.progress || 'Working autonomously toward this goal…');
    var btns = '';
    if (primary.status === 'running') {
      btns += '<button type="button" class="btn ghost" data-mbpause="' + esc(primary.id) + '">Pause</button>';
      btns += '<button type="button" class="btn ghost" data-mbcancel="' + esc(primary.id) + '">Cancel</button>';
    } else if (primary.status === 'paused' || primary.status === 'blocked') {
      btns += '<button type="button" class="btn dark" data-mbresume="' + esc(primary.id) + '">Resume</button>';
      btns += '<button type="button" class="btn ghost" data-mbcancel="' + esc(primary.id) + '">Cancel</button>';
    } else if (primary.status === 'failed' && primary.stoppedForBudget) {
      btns += '<button type="button" class="btn dark" data-mbraise="' + esc(primary.id) + '">+$5 &amp; resume</button>';
    }
    banner.innerHTML =
      '<div class="mb-body">' +
        '<div class="mb-top">' + chip + '<span class="mb-goal">' + esc(primary.goal) + '</span><span class="mb-meta">' + esc(meta) + '</span></div>' +
        '<div class="mb-detail" title="' + esc(detail) + '">' + esc(detail) + '</div>' +
      '</div>' +
      '<div class="mb-actions">' + btns + '</div>';
    var pb = banner.querySelector('[data-mbpause]');
    if (pb) pb.onclick = function () { cwMissionAction(pb.getAttribute('data-mbpause'), 'pause'); };
    var rb = banner.querySelector('[data-mbresume]');
    if (rb) rb.onclick = function () { cwMissionAction(rb.getAttribute('data-mbresume'), 'resume'); };
    var cb = banner.querySelector('[data-mbcancel]');
    if (cb) cb.onclick = function () { if (confirm('Cancel this mission? Its progress is kept in the transcript.')) cwMissionAction(cb.getAttribute('data-mbcancel'), 'cancel'); };
    var bb = banner.querySelector('[data-mbraise]');
    if (bb) bb.onclick = function () {
      var from = Math.max(Number(primary.budget ? primary.budget.maxCostUsd : 0) || 0, Number(primary.budgetSpentUsd) || 0);
      cwMissionAction(bb.getAttribute('data-mbraise'), 'budget', { budgetUsd: Math.round((from + 5) * 100) / 100 });
    };
  }

  function cwArtifact(id) {
    var artifacts = cwEnsure().artifacts || [];
    for (var i = 0; i < artifacts.length; i++) if (artifacts[i].id === id) return artifacts[i];
    return null;
  }

  function cwBytes(size) {
    var value = Number(size) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1048576) return Math.round(value / 1024) + ' KB';
    return (value / 1048576).toFixed(1) + ' MB';
  }

  // Images appear directly in chat; other files keep a compact gallery link.
  function cwFilesHtml(ids, role, skipImages) {
    var files = (ids || []).map(cwArtifact).filter(Boolean);
    var images=files.filter(function(file){return /^image\//i.test(file.mime||'');});
    var photos=skipImages?'':cwPhotoCardsHtml(images,role);
    files=files.filter(function(file){return !/^image\//i.test(file.mime||'');});
    if (!files.length) return photos;
    var cw=cwEnsure(),seen=cw.mediaStackSeen||(cw.mediaStackSeen=new Set()),key=files.map(function(file){return file.id;}).join(':'),fresh=!seen.has(key);seen.add(key);
    var sheets=files.slice(0,3).map(function(file,index){var mime=file.mime||'',preview=/^image\//i.test(mime)?'<img src="/api/cowork/artifacts/'+encodeURIComponent(file.id)+'?inline=1" alt="" loading="lazy" decoding="async">':cwIcon(/^video\//i.test(mime)?'play':/^audio\//i.test(mime)?'play':'file');return '<span class="cw-stack-sheet" style="--stack-delay:'+index*55+'ms">'+preview+'</span>';}).join('');
    return photos + '<div class="cw-media-stack-row'+(role==='user'?' me':'')+'"><button class="cw-media-stack-trigger'+(fresh?' is-new':'')+'" data-cwgallery="' + esc(files[0].id) + '" aria-label="Open gallery: '+files.length+' shared '+(files.length===1?'file':'files')+'" title="' + esc(files.map(function(file){return file.name;}).join(', ')) + '"><span class="cw-media-stack" aria-hidden="true">'+sheets+'</span><span class="cw-media-stack-copy"><strong>'+(files.length===1?esc(files[0].name):files.length+' shared files')+'</strong><span>Open gallery '+cwIcon('back')+'</span></span></button></div>';
  }

  function cwBindFileCards(root) {
    cwBindPhotoMotion(root);
    if (!root) return;
    root.querySelectorAll('[data-cwphoto]').forEach(function (button) {
      button.onclick = function () {
        var linked=button.hasAttribute('data-cwphoto-url')?Array.from(button.parentElement.querySelectorAll('[data-cwphoto]')).map(function(card){return card.hasAttribute('data-cwphoto-url')?{id:card.getAttribute('data-cwphoto'),url:card.getAttribute('data-cwphoto-url'),name:card.querySelector('img').alt}:cwArtifact(card.getAttribute('data-cwphoto'));}).filter(Boolean):null;
        cwGalleryLightbox(button.getAttribute('data-cwphoto'), button, linked);
      };
    });
    root.querySelectorAll('[data-cwpreview]').forEach(function (button) {
      button.onclick = function () { cwPreviewFile(button.getAttribute('data-cwpreview')); };
    });
    root.querySelectorAll('[data-cwgallery]').forEach(function (button) { button.onclick = function () { cwOpenGallery(button.getAttribute('data-cwgallery')); }; });
    cwBindRichCards(root);
  }

  function cwPreviewFile(id) {
    var file = cwArtifact(id);
    if (!file) { toast('That file is no longer available', true); return; }
    // Only the trusted PDF canvas viewer needs scripts and same-origin fetches.
    // Other document previews remain inert under their stricter server policy.
    var isPdf = /^application\/pdf/i.test(file.mime || '') || /\.pdf$/i.test(file.name || '');
    var theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal cw-doc-modal';
    modal.innerHTML = '<div class="box" style="display:flex;flex-direction:column"><div class="bar"><span>' + esc(file.name) + '</span><span style="flex:1"></span>' +
      '<a class="btn ghost" href="/api/cowork/artifacts/' + encodeURIComponent(file.id) + '" download>Download</a><button class="btn ghost" data-close>Close</button></div>' +
      '<iframe class="cw-doc-frame" title="Document preview" sandbox="' + (isPdf ? 'allow-scripts allow-same-origin allow-downloads' : 'allow-downloads allow-popups allow-popups-to-escape-sandbox') + '" src="/api/cowork/artifacts/' + encodeURIComponent(file.id) + '/preview?theme=' + theme + '&amp;embedded=1"></iframe></div>';
    document.body.appendChild(modal);
    modal.querySelector('[data-close]').onclick = function () { modal.remove(); };
  }

  // The credential card composes the secure connection form from
  // ui-connections.ts (connectionInputHtml). The key is typed here only and
  // posted straight to /api/connections; the request is then resolved with the
  // saved connection id, so the secret never enters chat history or prompts.
  function cwCredentialFormHtml(request) {
    var cred = request.credential || {};
    if (String(cred.providerHint || '').toLowerCase() === 'ssh' || /^ssh:/i.test(cred.baseUrl || '')) {
      return '<form class="cw-credential-form connection-form" data-cwsshcredential="' + esc(request.id) + '">' +
        '<div class="connection-fields">' +
        '<label class="connection-field"><span>Connection name</span><input name="label" value="' + esc(cred.label || 'SSH server') + '" required autocomplete="off"></label>' +
        '<label class="connection-field"><span>SSH address</span><input name="baseUrl" type="url" value="' + esc(cred.baseUrl || '') + '" placeholder="ssh://user@host:22" required autocomplete="off" spellcheck="false"></label>' +
        '<label class="connection-field"><span>SSH password</span><input name="password" type="password" required autocomplete="new-password"></label>' +
        '</div>' +
        '<div class="connection-secret-actions"><span class="hint">Password stays on this device and never enters chat.</span><button class="btn ghost" type="button" data-cwshowsshpassword>Show password</button></div>' +
        '<button class="btn ghost" type="button" data-cwcheckssh>Check server key</button>' +
        '<div class="cw-ssh-fingerprint" hidden></div>' +
        '<label class="connection-field cw-ssh-confirm" hidden><input type="checkbox" name="confirmHost"> This fingerprint matches my hosting console or known SSH host key.</label>' +
        '<div class="connection-error" role="alert" hidden></div>' +
        '<button type="submit" class="btn dark" data-cwsavessh>Test password and continue</button></form>';
    }
    var reauth = !!cred.connectionId;
    return '<form class="cw-credential-form connection-form" data-cwcredential="' + esc(request.id) + '" data-cwcredential-setup="'+esc(JSON.stringify(cred))+'"' + (reauth ? ' data-cwreauth="' + esc(cred.connectionId) + '"' : '') + '>' +
      '<div class="cw-credential-target"><strong>'+esc(cred.label || cred.providerHint)+'</strong>'+(cred.baseUrl?'<div>'+esc(cred.baseUrl)+'</div>':'')+(cred.auth&&cred.auth.type==='oauth2'&&cred.auth.tokenUrl?'<small>Authentication service: '+esc(cred.auth.tokenUrl)+'</small>':'')+'<small>Connection settings prepared by your teammate.</small></div><div class="connection-fields">' +
      (cred.auth && Array.isArray(cred.auth.fields) ? cred.auth.fields.map(function(field){var type=field.secret!==false?'password':field.inputType==='email'?'email':'text';return '<label class="connection-field"><span>'+esc(field.label)+'</span><input data-credential-field="'+esc(field.id)+'" type="'+type+'" autocomplete="off"'+(field.required!==false?' required':'')+' spellcheck="false"></label>';}).join('') : connectionInputHtml('token', '', true)) +
      '</div>' +
      '<div class="connection-secret-actions"><span class="hint">Saved securely in Gitu. Never sent to the model or chat history.</span>'+(!(cred.auth&&cred.auth.fields)?'<button class="btn ghost" type="button" data-cwshowkey aria-pressed="false">Show key</button>':'')+'</div>' +
      '<div class="connection-error" role="alert" hidden></div>' +
      '<button type="submit" class="btn dark" data-cwsavecredential>' + (reauth ? 'Update credentials and continue' : 'Connect and continue') + '</button></form>';
  }

  function cwBindCredentialForms(el) {
    el.querySelectorAll('[data-cwsshcredential]').forEach(function (form) {
      if (form.dataset.cwBound) return;
      form.dataset.cwBound = '1';
      var id = form.getAttribute('data-cwsshcredential');
      var address = form.querySelector('[name="baseUrl"]');
      var password = form.querySelector('[name="password"]');
      var fingerprint = form.querySelector('.cw-ssh-fingerprint');
      var confirm = form.querySelector('.cw-ssh-confirm');
      var confirmed = form.querySelector('[name="confirmHost"]');
      var error = form.querySelector('.connection-error');
      var check = form.querySelector('[data-cwcheckssh]');
      var save = form.querySelector('[data-cwsavessh]');
      var currentFingerprint = '';
      var checkedAddress = '';
      var fail = function (message) { error.textContent = message; error.hidden = false; };
      address.oninput = function () { currentFingerprint = ''; checkedAddress = ''; fingerprint.hidden = true; confirm.hidden = true; confirmed.checked = false; };
      var show = form.querySelector('[data-cwshowsshpassword]');
      show.onclick = function () {
        var visible = password.type === 'text';
        password.type = visible ? 'password' : 'text';
        show.textContent = visible ? 'Show password' : 'Hide password';
      };
      check.onclick = function () {
        if (!address.value.trim()) { fail('Enter the SSH address first.'); return; }
        error.hidden = true;
        check.disabled = true; check.textContent = 'Checking server key…';
        api('/api/cowork/requests/' + encodeURIComponent(id) + '/ssh-host-key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseUrl: address.value.trim() }) })
          .then(function (result) {
            currentFingerprint = result.fingerprint;
            checkedAddress = address.value.trim();
            fingerprint.textContent = 'Server fingerprint: ' + currentFingerprint;
            fingerprint.hidden = false; confirm.hidden = false; confirmed.checked = false;
          }).catch(function (e) { fail((e && e.message) || 'Could not read the server key.'); })
          .finally(function () { check.disabled = false; check.textContent = 'Check server key'; });
      };
      form.onsubmit = function (event) {
        event.preventDefault();
        if (!form.reportValidity()) return;
        if (!currentFingerprint || checkedAddress !== address.value.trim() || !confirmed.checked) { fail('Check and confirm the SSH server fingerprint first.'); return; }
        error.hidden = true; save.disabled = true; save.textContent = 'Testing SSH…';
        api('/api/cowork/requests/' + encodeURIComponent(id) + '/ssh-save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: form.querySelector('[name="label"]').value.trim(), baseUrl: address.value.trim(), password: password.value, hostFingerprint: currentFingerprint }) })
          .then(function (result) {
            password.value = '';
            return api('/api/cowork/requests/' + encodeURIComponent(id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'provide', connectionId: result.connection.id }) });
          }).then(function (result) {
            var cw = cwEnsure();
            cw.requests = (cw.requests || []).map(function (request) { return request.id === id ? result.request : request; });
            cwRenderInfo(); cwRenderRail(); cwPoll();
            toast('SSH connection verified and saved');
          }).catch(function (e) { fail((e && e.message) || 'SSH connection failed.'); })
          .finally(function () { save.disabled = false; save.textContent = 'Test password and continue'; });
      };
    });
    el.querySelectorAll('[data-cwcredential]').forEach(function (form) {
      if (form.dataset.cwBound) return;
      form.dataset.cwBound = '1';
      if(typeof bindConnectionAuthSettings==='function')bindConnectionAuthSettings(form);
      var show = form.querySelector('[data-cwshowkey]');
      if (show) show.onclick = function () {
        var tokenInput = form.querySelector('[data-connection-field="token"]');
        if (!tokenInput) return;
        var visible = tokenInput.type === 'text';
        tokenInput.type = visible ? 'password' : 'text';
        show.textContent = visible ? 'Show key' : 'Hide key';
        show.setAttribute('aria-pressed', visible ? 'false' : 'true');
      };
      form.onsubmit = function (event) {
        event.preventDefault();
        var cw = cwEnsure();
        var id = form.getAttribute('data-cwcredential');
        var reauth = form.getAttribute('data-cwreauth') || '';
        var error = form.querySelector('.connection-error');
        var fail = function (message) { if (error) { error.textContent = message; error.hidden = false; } else toast(message, true); };
        var values = {};
        form.querySelectorAll('[data-connection-field]').forEach(function (input) { values[input.getAttribute('data-connection-field')] = input.value.trim(); });
        var namedFields=form.querySelectorAll('[data-credential-field]'),credentialValues={};
        namedFields.forEach(function(input){credentialValues[input.getAttribute('data-credential-field')]=input.value;});
        if (!namedFields.length && !values.token) { fail('Complete the requested credential fields first.'); return; }
        var submit = form.querySelector('[data-cwsavecredential]');
        if (submit) { submit.disabled = true; submit.textContent = 'Saving…'; }
        var resetSubmit = function () {
          if (!submit) return;
          submit.disabled = false;
          submit.textContent = reauth ? 'Update credentials and continue' : 'Connect and continue';
        };
        var key = values.token; values.token = '';
        var keyInput=form.querySelector('[data-connection-field="token"]');if(keyInput)keyInput.value='';
        namedFields.forEach(function(input){input.value='';});
        api('/api/cowork/requests/'+encodeURIComponent(id)+'/credential-save', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:namedFields.length?undefined:key,values:namedFields.length?credentialValues:undefined,setup:form.getAttribute('data-cwcredential-setup')})}).then(function (result) {
          // Only the saved connection id goes back to the request — never the key.
          values.token = '';
          var tokenInput = form.querySelector('[data-connection-field="token"]');
          if (tokenInput) tokenInput.value = '';
          return api('/api/cowork/requests/' + encodeURIComponent(id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'provide', connectionId: result.connection.id, setup:form.getAttribute('data-cwcredential-setup') }) });
        }).then(function (d) {
          cw.requests = (cw.requests || []).map(function (request) { return request.id === id ? d.request : request; });
          cwRenderInfo(); cwRenderRail(); cwPoll();
          toast('Credential saved securely');
        }).catch(function (e) { fail((e && e.message) || 'Could not save the credential'); }).finally(function () {
          key='';Object.keys(credentialValues).forEach(function(field){credentialValues[field]='';});
          resetSubmit();
        });
      };
    });
  }

  function cwActionWords(value) {
    var text = String(value).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  function cwAppActionName(tool, service) {
    var prefix = String(service).toUpperCase() + '_';
    return cwActionWords(String(tool).toUpperCase().indexOf(prefix) === 0 ? String(tool).slice(prefix.length) : tool);
  }
  function cwActionValueHtml(value) {
    if (value === null) return 'Not set';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) return value.length ? '<ul class="cw-action-values">' + value.map(function (item) { return '<li>' + cwActionValueHtml(item) + '</li>'; }).join('') + '</ul>' : 'None';
    if (typeof value === 'object') {
      var keys = Object.keys(value);
      return keys.length ? '<dl class="cw-action-fields">' + keys.map(function (key) { return '<dt>' + esc(cwActionWords(key)) + '</dt><dd>' + cwActionValueHtml(value[key]) + '</dd>'; }).join('') + '</dl>' : 'None';
    }
    return esc(value === '' ? '(empty)' : value);
  }
  function cwAppApprovalPresentation(request) {
    // Older saved cards carry the exact action in their detail text. Format it
    // for review without changing the payload or the approval's signature.
    var heading = request.kind === 'recommendation' && /^Review this ([\w-]+) action:\r?\n/.exec(request.detail || '');
    var title = /^Run ([\w-]+)$/.exec(request.title || '');
    if (!heading || !title) return null;
    var service = heading[1], tool = title[1];
    var names = { gmail: 'Gmail', gdrive: 'Google Drive', googledrive: 'Google Drive', gcalendar: 'Google Calendar', googlecalendar: 'Google Calendar', googlesheets: 'Google Sheets' };
    var serviceName = names[service.toLowerCase()] || cwActionWords(service);
    var actionName = cwAppActionName(tool, service);
    var payload = request.appAction;
    if (payload === undefined) try { payload = JSON.parse(request.detail.slice(heading[0].length).split(/\r?\n/)[0]); } catch (e) {}
    var valid = payload && payload.service === service && payload.tool === tool && typeof payload.accountId === 'string' && payload.accountId && payload.args && typeof payload.args === 'object' && !Array.isArray(payload.args);
    var messageReview = service === 'mail' ? tool === 'mail_send' || tool === 'mail_save_draft' : /^(gmail|outlook|outlookemail|outlook365|office365|microsoftoutlook)$/i.test(service) && /(?:SEND|REPLY|FORWARD|CREATE.*DRAFT|UPDATE.*DRAFT|DRAFT.*CREATE|DRAFT.*UPDATE)/i.test(tool);
    var nativeSend = service === 'mail' && tool === 'mail_send';
    var html = '<div class="cw-action-service">' + cwToolIconHtml({ tool: 'connected_apps', appService: service }) + '<span>' + esc(serviceName) + ' · Connected account</span></div>';
    if (valid) {
      var args = request.reviewedAction ? request.reviewedAction.args : payload.args;
      if (request.status === 'open') {
        var cw = cwEnsure(), drafts = cw.reviewDrafts || (cw.reviewDrafts = Object.create(null));
        var draft = drafts[request.id] || (drafts[request.id] = { values: Object.create(null), changed: false });
        var keys = Object.keys(args);
        if (service === 'mail' && messageReview) ['to', 'subject', 'text', 'cc', 'bcc'].forEach(function (key) { if (keys.indexOf(key) < 0) keys.push(key); });
        html += '<div class="cw-action-editor">' + keys.map(function (key) {
          var value = args[key], type = value === undefined || typeof value === 'string' ? 'string' : 'json';
          var text = Object.prototype.hasOwnProperty.call(draft.values, key) ? draft.values[key] : type === 'string' ? String(value === undefined ? '' : value) : JSON.stringify(value, null, 2);
          var field = '<label>' + esc(key === 'text' ? 'Message' : cwActionWords(key)) + (type === 'json' ? ' (JSON)' : '') + '<textarea data-cwreview="' + esc(request.id) + '" data-key="' + esc(key) + '" data-value-type="' + type + '" rows="' + (key === 'text' || key === 'body' || key === 'message_body' ? 7 : type === 'json' ? 3 : 1) + '" spellcheck="' + (type === 'string' ? 'true' : 'false') + '"' + (cw.requestPending && cw.requestPending[request.id] ? ' disabled' : '') + '>' + esc(text) + '</textarea></label>';
          if(type!=='json')return field;
          var important=/^(?:to|cc|bcc|recipients|recipient|subject|text|body|message_body)$/i.test(key);
          return (important?'<div><b>'+esc(cwActionWords(key))+'</b>'+cwActionValueHtml(value)+'</div>':'')+'<details data-card-details="'+esc(request.id+':'+key)+'"><summary>'+esc(cwActionWords(key))+' · Advanced details</summary>'+field+'</details>';
        }).join('') + '</div><div class="d">Edit before approving. Only your reviewed version will run.' + (nativeSend ? ' Save draft keeps it unsent in your mailbox.' : '') + '</div>';
      } else if (Object.keys(args).length) html += cwActionValueHtml(args);
      html += '<div class="d">' + (messageReview ? 'Email messages are reviewed each time.' : 'Accept once, or always allow this tool for this teammate and account. Manage saved permissions in Settings › Connections.') + '</div>' +
        '<details class="cw-action-account"><summary>Account details</summary><div>Connection: ' + esc(payload.accountId) + '</div></details>';
    } else html += '<div class="d">The action details are incomplete. Ask your teammate to create a fresh review.</div>';
    return { title: actionName, serviceName: serviceName, html: html, valid: Boolean(valid), messageReview: messageReview, nativeSend: nativeSend };
  }
  function cwBrowserAuthHtml(request) {
    var card=request.browserAuth||{},origin;
    try{origin=new URL(card.origin);if(origin.protocol!=='https:'||origin.username||origin.password||origin.origin!==card.origin)throw Error('Invalid website');}catch(e){return '';}
    var title=card.mode==='signup'?'Create account':card.mode==='verify'?'Verify account':'Sign in';
    var websiteIcon=origin.origin+'/favicon.ico';try{var candidateIcon=new URL(card.iconUrl);if(candidateIcon.origin===origin.origin&&!candidateIcon.username&&!candidateIcon.password)websiteIcon=candidateIcon.href;}catch(e){}
    var heading='<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px"><span style="display:grid;place-items:center;width:44px;height:44px;border-radius:12px;background:var(--card2);border:1px solid var(--border2);position:relative"><b aria-hidden="true">'+esc(origin.hostname.charAt(0).toUpperCase())+'</b><img src="'+esc(websiteIcon)+'" referrerpolicy="no-referrer" alt="" width="28" height="28" style="position:absolute;background:var(--card2);border-radius:5px" onerror="this.remove()"></span><span><strong>'+esc(title)+' · '+esc(origin.hostname)+'</strong><small style="display:block;margin-top:3px;overflow-wrap:anywhere">'+esc(origin.origin)+'</small></span></div>';
    var content;
    if(request.status!=='open')content='<span class="cw-request-result">'+esc(request.response||request.status)+'</span>';
    else{
      var expired=card.expiresAt<=Date.now();
      content='<form class="cw-credential-form connection-form" data-cwbrowserauth="'+esc(request.id)+'" data-cwbrowserauth-setup="'+esc(JSON.stringify(card))+'" autocomplete="off"><div class="connection-fields">'+(card.fields||[]).map(function(field){var type=['text','email','password','tel'].indexOf(field.type)>=0?field.type:'text';return '<label class="connection-field"><span>'+esc(field.label)+'</span><input data-authfield="'+esc(field.id)+'" type="'+type+'" autocomplete="off"'+(field.required?' required':'')+'></label>';}).join('')+'</div>'+(card.terms||[]).map(function(term){var link='';try{var u=new URL(term.url);if(u.protocol==='https:'&&!u.username&&!u.password)link=' <a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">Read terms</a>';}catch(e){}return '<label class="cw-browser-auth-term"><input type="checkbox" data-authterm="'+esc(term.id)+'"'+(term.required?' required':'')+'><span>'+esc(term.label)+link+'</span></label>';}).join('')+'<p class="hint">Submitted to this website in your agent’s private browser. Credentials never enter chat. The agent checks the result and continues.</p><div class="connection-error" role="alert" hidden></div><button class="btn dark" type="submit"'+(expired?' disabled':'')+'>'+(expired?'Card expired':title+' and continue')+'</button></form><button class="btn ghost" data-cwrequest="'+esc(request.id)+'" data-action="dismiss">Cancel</button>';
    }
    return '<div class="cw-row cw-request-row" data-cwrequest-row="'+esc(request.id)+'">'+cwAva(cwAgentById(request.agentId))+'<div class="cw-bubble"><div class="cw-request"><div class="k">Secure website '+(card.mode==='signup'?'sign-up':'sign-in')+'</div>'+heading+'<p>'+esc(request.detail||'')+'</p>'+content+'</div></div></div>';
  }
  function cwBindBrowserAuth(el){
    el.querySelectorAll('[data-cwbrowserauth]').forEach(function(form){form.onsubmit=function(event){
      event.preventDefault();var id=form.getAttribute('data-cwbrowserauth'),button=form.querySelector('button[type=submit]'),error=form.querySelector('.connection-error'),values={},terms=[];
      form.querySelectorAll('[data-authfield]').forEach(function(input){values[input.getAttribute('data-authfield')]=input.value;input.value='';});
      form.querySelectorAll('[data-authterm]:checked').forEach(function(input){terms.push(input.getAttribute('data-authterm'));});
      button.disabled=true;button.textContent='Submitting securely…';error.hidden=true;
      api('/api/cowork/requests/'+encodeURIComponent(id)+'/browser-auth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({setup:form.getAttribute('data-cwbrowserauth-setup'),values:values,terms:terms})}).then(function(data){var cw=cwEnsure();cw.requests=(cw.requests||[]).map(function(request){return request.id===id?data.request:request;});cwRenderMsgs();cwPoll();}).catch(function(e){error.textContent=e.message||'Could not submit this website form.';error.hidden=false;cwPoll();}).finally(function(){Object.keys(values).forEach(function(key){values[key]='';});button.disabled=false;button.textContent='Continue securely';});
    };});
  }

  function cwRequestHtml(request, opts) {
    if (request.hiddenAt) return '';
    if (request.kind === 'browser-auth') return cwBrowserAuthHtml(request);
    if (request.appConnection) return cwAppConnectionHtml(request);
    var cw = cwEnsure();
    var agent = cwAgentById(request.agentId);
    if(request.kind==='question'&&!request.appAction)return '<div class="cw-row cw-request-row'+(opts&&opts.grouped?' cw-grouped':'')+'" data-cwrequest-row="'+esc(request.id)+'">'+cwAva(agent)+'<div class="cw-bubble"><div class="cw-meta"><span class="nm">'+esc(agent?agent.name:'Teammate')+'</span><span class="tg">'+cwTime(request.createdAt)+'</span></div>'+chatQuestionHtml(request,cw,'cowork:'+(request.conversationId||cw.active),opts)+'</div></div>';
    var appApproval = cwAppApprovalPresentation(request), presentation = cardRequestPresentation(request);
    var isLocalPermission = request.kind === 'permission' && (
      request.permission === 'host' ||
      request.permission === 'local_computer' ||
      request.permission === 'local_screen' ||
      request.permission === 'local_writes' ||
      request.permission === 'local_commands' ||
      request.permission === 'local_files' ||
      request.permission === 'computer_switch' ||
      Boolean(request.localAccess)
    );
    var label = appApproval ? 'App approval' : isLocalPermission ? 'Local computer permission' : request.kind === 'permission' ? 'Permission request' : request.kind === 'question' ? 'Question' : request.kind === 'credential' ? 'Secure credential request' : 'Recommendation';
    var localScopeText = '';
    if (isLocalPermission && request.localAccess) {
      var scopeBits = [];
      if (request.localAccess.deviceName) scopeBits.push('PC: ' + request.localAccess.deviceName);
      else if (request.localAccess.scope === 'host_desktop') scopeBits.push('This computer');
      else if (request.localAccess.scope === 'local_pc') scopeBits.push('Linked Local PC');
      if (request.localAccess.folderPath) scopeBits.push('Folder: ' + request.localAccess.folderPath);
      if (scopeBits.length) localScopeText = '<div class="d" style="font-family:var(--mono);font-size:11px;margin-top:4px">' + esc(scopeBits.join(' · ')) + '</div>';
    }
    var controls = '';
    if (request.status !== 'open') controls = '<span class="cw-request-result">' + (appApproval && request.response === 'Always allowed' ? 'Always allowed' : esc(request.status.charAt(0).toUpperCase() + request.status.slice(1)) + (request.response ? ' · ' + esc(request.response) : '')) + '</span>';
    else if (request.kind === 'permission') controls = '<button class="btn dark" data-cwrequest="' + esc(request.id) + '" data-action="approve">Allow</button><button class="btn ghost" data-cwrequest="' + esc(request.id) + '" data-action="deny">Deny</button>' + (isLocalPermission && request.localAccess && request.localAccess.needsPairing ? '<button class="btn ghost" type="button" data-cwlocallink="1">Open Local PC Link</button>' : '');
    else if (request.kind === 'recommendation') controls = '<button class="btn dark" data-cwrequest="' + esc(request.id) + '" data-action="accept">Accept</button><button class="btn ghost" data-cwrequest="' + esc(request.id) + '" data-action="dismiss">Dismiss</button>';
    else if (request.kind === 'credential') controls = cwCredentialFormHtml(request);
    else controls = (request.options || []).map(function (option) { var isRec = Boolean(request.recommended && request.recommended === option); return '<button class="btn ' + (isRec ? 'dark' : 'ghost') + '" data-cwrequest="' + esc(request.id) + '" data-action="answer" data-response="' + esc(option) + '">' + (isRec ? '★ ' : '') + esc(option) + '</button>'; }).join('') + '<input data-cwanswer="' + esc(request.id) + '" aria-label="Answer: ' + esc(request.title) + '" placeholder="Type your answer"><button class="btn dark" data-cwrequest="' + esc(request.id) + '" data-action="answer">Send</button>';
    if (appApproval && !appApproval.valid && request.status === 'open') controls = controls.replace('data-action="accept"', 'data-action="accept" disabled');
    if (appApproval && appApproval.valid && request.status === 'open') {
      if (appApproval.nativeSend) controls = controls.replace('>Accept</button>', '>Approve send</button>').replace('<button class="btn ghost"', '<button class="btn ghost" data-cwrequest="' + esc(request.id) + '" data-action="save-draft">Save draft</button><button class="btn ghost"');
      else if (appApproval.messageReview) controls = controls.replace('>Accept</button>', '>Approve</button>');
      if (!appApproval.messageReview) controls = controls.replace('<button class="btn ghost"', '<button class="btn ghost" data-cwrequest="' + esc(request.id) + '" data-action="always-allow" title="Always allow this teammate to use this tool with this account. Revoke in Settings › Connections.">Always allow</button><button class="btn ghost"');
    }
    if (request.desktopHandoff && request.status === 'open') controls = '<button class="btn dark" data-cwhandoff="' + esc(request.agentId) + '">Open computer</button>' + controls;
    if (cw.requestPending && cw.requestPending[request.id]) controls = controls.replace(/<(button|input)\b/g, '<$1 disabled');
    return '<div class="cw-row cw-request-row" data-cwrequest-row="' + esc(request.id) + '">' + cwAva(agent) + '<div class="cw-bubble">' +
      '<div class="cw-meta"><span class="nm">' + esc(agent ? agent.name : 'Teammate') + '</span><span class="tg">' + cwTime(request.createdAt) + '</span></div>' +
      '<div class="cw-request"><div class="k">' + label + '</div><div class="t">' + esc(appApproval ? appApproval.title : presentation.title) + '</div>' +
      (appApproval ? appApproval.html : (presentation.detail ? '<div class="d">' + esc(presentation.detail) + '</div>' : '') + localScopeText + cardTechnicalDetails(presentation.technical, request.id)) + '<div class="cw-actions">' + controls + '</div></div></div></div>';
  }

  function cwRenderWork() {
    cwRenderNow();
    var cw = cwEnsure();
    var el = $('cwWork');
    if (!el) return;
    var messages = $('cwMsgs');
    var scroll = messages && cwCaptureScroll(messages);
    var todos = (cw.todos || []).filter(function (todo) { return todo.status !== 'cancelled'; });
    var active = todos.filter(function (todo) { return todo.status === 'pending' || todo.status === 'in_progress' || todo.status === 'blocked'; });
    var todoHtml = todos.length ? '<details class="cw-todos"' + (!!cw.todoOpen ? ' open' : '') + '><summary>' + active.length + ' active · ' + todos.length + ' total todo' + (todos.length === 1 ? '' : 's') + '</summary>' + todos.map(function (todo) {
      var owner = cwAgentById(todo.agentId);
      return '<div class="cw-todo ' + esc(todo.status) + '" title="' + esc(todo.note || '') + '"><span>' + (todo.status === 'done' ? '✓' : todo.status === 'blocked' ? '!' : '○') + '</span><b>' + esc(todo.text) + '</b><div class="cw-todo-meta"><span>' + esc(todo.status.replace('_', ' ')) + '</span><span class="cw-todo-owner">' + esc(owner ? '@' + owner.name : '') + '</span></div></div>';
    }).join('') + '</details>' : '';
    el.innerHTML = todoHtml;
    var checklist = el.querySelector('.cw-todos');
    if (checklist) checklist.ontoggle = function () { cw.todoOpen = checklist.open; };
    cwRestoreScroll(messages, scroll);
  }

  function cwBindRequests(el) {
    var cw = cwEnsure();
    if (typeof cwBindCardRemoval === 'function') cwBindCardRemoval(el);
    var questionConversation=cw.active;
    chatBindQuestions(el,cw,'cowork:'+questionConversation,async function(id,response,opts){
      var payload={action:'answer',response:response};
      if(opts&&opts.rememberForChief){
        payload.rememberForChief=true;
        if(opts.chiefPattern)payload.chiefPattern=opts.chiefPattern;
        if(opts.chiefScope)payload.chiefScope=opts.chiefScope;
      }
      var data=await api('/api/cowork/requests/'+encodeURIComponent(id),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
      if(data&&data.rememberError)toast(data.rememberError,true);
      else if(data&&data.rememberedRule)toast('Saved standing answer for Chief of Staff');
      if(cw.active!==questionConversation)return;
      cw.requests=(cw.requests||[]).map(function(request){return request.id===id?data.request:request;});
      if(data.agent)cw.agents=cw.agents.map(function(agent){return agent.id===data.agent.id?data.agent:agent;});
    },function(){if(cw.active===questionConversation){cwRenderMsgs();cwRenderInfo();cwRenderRail();cwPoll();}});
    el.querySelectorAll('[data-cwreview]').forEach(function (input) {
      input.oninput = function () {
        var draft = cw.reviewDrafts && cw.reviewDrafts[input.getAttribute('data-cwreview')];
        if (draft) { draft.values[input.getAttribute('data-key')] = input.value; draft.changed = true; }
      };
    });
    if (typeof cwBindAppConnections === 'function') cwBindAppConnections(el);
    if (typeof cwShowAppConnectionPrompt === 'function') cwShowAppConnectionPrompt();
    el.querySelectorAll('[data-cwhandoff]').forEach(function (button) {
      button.onclick = function () { cwOpenDesktop(button.getAttribute('data-cwhandoff')); };
    });
    el.querySelectorAll('[data-cwlocallink]').forEach(function (button) {
      button.onclick = function () { if (typeof openSettings === 'function') openSettings('local-link'); };
    });
    el.querySelectorAll('[data-cwrequest]').forEach(function (button) {
      button.onclick = function () {
        var id = button.getAttribute('data-cwrequest');
        var action = button.getAttribute('data-action');
        var response = button.getAttribute('data-response') || '';
        var input = el.querySelector('[data-cwanswer="' + id + '"]');
        if (!response && input) response = input.value.trim();
        if (action === 'answer' && !response) { toast('Type an answer first', true); return; }
        var reviewedArgs, draft = cw.reviewDrafts && cw.reviewDrafts[id];
        if (action === 'always-allow' && draft && draft.changed) { toast('Accept your edited version once first', true); return; }
        if (action === 'accept' || action === 'save-draft') {
          var fields = el.querySelectorAll('[data-cwreview="' + id + '"]');
          if (fields.length) {
            reviewedArgs = Object.create(null);
            try { fields.forEach(function (field) { reviewedArgs[field.getAttribute('data-key')] = field.getAttribute('data-value-type') === 'json' ? JSON.parse(field.value) : field.value; }); }
            catch (error) { toast('Check the JSON in the edited fields', true); return; }
          }
        }
        var pending = cw.requestPending || (cw.requestPending = {});
        if (pending[id]) return;
        pending[id] = true;
        var convId = cw.active;
        el.querySelectorAll('[data-cwrequest="' + id + '"], [data-cwreview="' + id + '"]').forEach(function (control) { control.disabled = true; });
        api('/api/cowork/requests/' + encodeURIComponent(id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: action, response: response, reviewedArgs: reviewedArgs }) })
          .then(function (d) {
            if (cw.reviewDrafts) delete cw.reviewDrafts[id];
            if (cw.active !== convId) return;
            cw.requests = (cw.requests || []).map(function (request) { return request.id === id ? d.request : request; });
            if (d.agent) cw.agents = cw.agents.map(function (agent) { return agent.id === d.agent.id ? d.agent : agent; });
            cwRenderInfo(); cwRenderRail(); cwPoll();
          }).catch(function (e) { toast(e.message, true); }).finally(function () {
            delete pending[id];
            if (cw.active === convId) cwRenderMsgs();
          });
      };
    });
    cwBindCredentialForms(el);
    cwBindBrowserAuth(el);
  }

  function cwRenderFolders() {
    var cw = cwEnsure(), el = $('cwComposerFolders');
    if (!el) return;
    var folders = cw.folders || [];
    el.hidden = folders.length === 0;
    el.innerHTML = folders.map(function (folder) {
      var label = folder.label || folder.path || 'Folder';
      return '<span class="cw-folder-tag" title="' + esc(folder.path || label) + '">' + cwIcon('folder') +
        '<span class="cw-folder-tag-label">' + esc(label) + '</span>' +
        (folder.label && folder.path ? '<span class="cw-folder-tag-path">' + esc(folder.path) + '</span>' : '') +
        '<button type="button" data-cwuntag="' + esc(folder.id) + '" aria-label="Untag folder: ' + esc(label) + '" title="Untag folder">' + cwIcon('close') + '</button></span>';
    }).join('');
    el.querySelectorAll('[data-cwuntag]').forEach(function (button) {
      button.onclick = function () {
        var conv = cwActiveConv(), convId = conv && conv.id, id = button.getAttribute('data-cwuntag');
        if (!convId || !id) return;
        button.disabled = true;
        api('/api/cowork/conversations/' + encodeURIComponent(convId) + '/folders/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function () {
            if (cwEnsure().active !== convId) return;
            var folders = (cwEnsure().folders || []).filter(function (folder) { return folder.id !== id; });
            cwEnsure().folders = folders;
            cwRenderFolders();
            toast('Folder untagged');
          })
          .catch(function (e) { toast(e.message, true); })
          .finally(function () { button.disabled = false; });
      };
    });
  }

  function cwRenderPending() {
    var cw = cwEnsure();
    var el = $('cwPending');
    if (!el) return;
    el.innerHTML = (cw.pendingFiles || []).map(function (file, i) {
      var preview = file.previewUrl ? '<img src="'+esc(file.previewUrl)+'" alt="'+esc(file.name)+'">' : /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(file.dataUrl || '') ? '<img src="' + esc(file.dataUrl) + '" alt="' + esc(file.name) + '">' : cwIcon('file');
      return '<span title="' + esc(file.name) + '">' + preview + '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(file.name) + (file.loading ? ' · '+Math.round((file.progress||0)*100)+'%' : file.error?' · Interrupted':'') + '</span>'+(file.error?'<button data-cwretryfile="'+i+'">Resume</button>':'')+'<button data-cwremovefile="' + i + '" title="Remove" aria-label="Remove ' + esc(file.name) + '">×</button></span>';
    }).join('');
    el.querySelectorAll('[data-cwremovefile]').forEach(function (button) { button.onclick = function () { var file=cw.pendingFiles.splice(Number(button.getAttribute('data-cwremovefile')), 1)[0];if(file&&file.cancel)file.cancel();cwRenderPending(); }; });
    el.querySelectorAll('[data-cwretryfile]').forEach(function(button){button.onclick=function(){var file=cw.pendingFiles[Number(button.dataset.cwretryfile)];if(file&&file.retry)file.retry();};});
    cwRenderComposerAction();
  }

  function cwPasteImages(event) {
    var clipboard = event.clipboardData;
    if (!clipboard) return;
    var images = Array.prototype.slice.call(clipboard.items || []).filter(function (item) {
      return item.kind === 'file' && /^image\//i.test(item.type);
    }).map(function (item) { return item.getAsFile(); }).filter(Boolean);
    if (!images.length) images = Array.prototype.slice.call(clipboard.files || []).filter(function (file) { return /^image\//i.test(file.type); });
    if (!images.length) return;
    // Preserve any accompanying text through the browser's normal paste action.
    if (!clipboard.getData('text/plain')) event.preventDefault();
    cwAddFiles(images);
  }

  function cwAddFiles(files) {
    var cw = cwEnsure();
    var pending = cw.pendingFiles || (cw.pendingFiles = []);
    var room = Math.max(0, 4 - pending.length);
    files.slice(0, room).forEach(function (file) {
      attachBinary(file,pending,'cowork:'+cw.active,cwRenderPending);
    });
    cwRenderPending();
    if (files.length > room) toast('You can attach up to 4 files at once', true);
  }

  function cwLocalMessages() {
    var cw = cwEnsure();
    return Object.keys(cw.outbox).map(function (id) { return cw.outbox[id]; }).filter(function (entry) {
      return entry.conversationId === cw.active && (entry.payload.threadId || null) === (cw.threadId || null);
    }).map(function (entry) { return entry.message; });
  }

  function cwMessage(id) {
    return cwEnsure().msgs.find(function (m) { return m.id === id; });
  }

  // A seq-only fallback keeps older servers/fixtures working. Real rows always
  // reconcile by logical id, including the optimistic row before POST returns.
  function cwMergeMessage(m, fromSnapshot) {
    var cw = cwEnsure();
    // Only snapshots cover every row up to the cursor. Mutation responses can
    // arrive before intervening rows, so must not advance the polling cursor.
    if (fromSnapshot) cw.lastSeq = Math.max(cw.lastSeq, m.seq || 0);
    if (m.id && cw.removedMessages[cw.active + '/' + m.id]) return false;
    var at = cw.msgs.findIndex(function (old) { return m.id ? old.id === m.id : !old.id && old.seq === m.seq; });
    var old = at >= 0 ? cw.msgs[at] : null;
    if (old && !old.localOnly && ((m.changeSeq || 0) < (old.changeSeq || 0) || (m.revision || 0) < (old.revision || 0) || (m.attempt || 0) < (old.attempt || 0))) return false;
    if (m.id) delete cw.outbox[m.id];
    // Streams can repeat unchanged rows. Avoid replacing the transcript and
    // dismissing an open message menu on every heartbeat.
    if (old && JSON.stringify(old) === JSON.stringify(m)) return false;
    if (at >= 0) cw.msgs[at] = m; else cw.msgs.push(m);
    cw.msgs.sort(function (a, b) { return (a.seq || Infinity) - (b.seq || Infinity); });
    return true;
  }

  function cwRemoveMessage(id) {
    var cw = cwEnsure();
    cw.removedMessages[cw.active + '/' + id] = true;
    delete cw.outbox[id];
    cw.msgs = cw.msgs.filter(function (m) { return m.id !== id; });
    cw.referencedMessageIds = cw.referencedMessageIds.filter(function (ref) { return ref !== id; });
    cwRenderReferences();
  }

  function cwReferenceLabel(id) {
    var m = cwMessage(id);
    return m ? (m.role === 'user' ? 'You' : m.agentName || 'Message') + ': ' + (m.text || 'Attachment').slice(0, 80) : 'Message ' + id;
  }

  function cwRenderReferences() {
    var cw = cwEnsure(), el = $('cwReferences');
    if (!el) return;
    el.innerHTML = cw.referencedMessageIds.map(function (id) {
      return '<span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(cwReferenceLabel(id)) + '</span><button data-cwunreference="' + esc(id) + '" aria-label="Remove reference" title="Remove reference">×</button></span>';
    }).join('');
    el.querySelectorAll('[data-cwunreference]').forEach(function (b) { b.onclick = function () {
      cw.referencedMessageIds = cw.referencedMessageIds.filter(function (id) { return id !== b.getAttribute('data-cwunreference'); });
      cwRenderReferences();
    }; });
  }

  function cwMessageActive(m) { return m.status === 'sending' || m.status === 'retrying' || !!cwEnsure().messageLocks[m.id]; }

  function cwMessageRefsHtml(m) {
    if (!m || !m.id) return '';
    var refs = (m.referencedMessageIds || []).map(function (id) { return esc(cwReferenceLabel(id)); });
    var html = refs.length ? '<div class="cw-message-refs">References: ' + refs.join(' · ') + '</div>' : '';
    if (m.localOnly && m.files && m.files.length) html += '<div class="cw-message-refs">Attachments: ' + m.files.map(function (f) { return esc(f.name); }).join(', ') + '</div>';
    return html;
  }

  function cwMessageActionsHtml(m, opts) {
    if (!m.id) return '';
    var active = cwMessageActive(m);
    function button(action, label, disabled) { return '<button data-cwmessage="' + esc(m.id) + '" data-cwaction="' + action + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>'; }
    var html = opts && opts.omitRefs ? '' : cwMessageRefsHtml(m);
    var menuId = 'cw-message-menu-' + m.id;
    var quickCopy = '<button class="cw-quick-act" type="button" data-cwmessage="' + esc(m.id) + '" data-cwaction="copy" aria-label="Copy message" title="Copy">' + (typeof cwIcon === 'function' ? cwIcon('copy') : 'Copy') + '</button>';
    var quickRef = '<button class="cw-quick-act" type="button" data-cwmessage="' + esc(m.id) + '" data-cwaction="reference" aria-label="Reference message" title="Reference"' + (m.localOnly ? ' disabled' : '') + '>' + (typeof cwIcon === 'function' ? cwIcon('quote') : 'Ref') + '</button>';
    html += '<div class="cw-message-actions"><span class="cw-action-bar">' + quickCopy + quickRef + '<button class="cw-message-more" type="button" popovertarget="' + esc(menuId) + '" aria-label="Message actions" title="Message actions">…</button></span><div class="cw-message-menu" id="' + esc(menuId) + '" popover="auto" aria-label="Message actions">' + button('copy', 'Copy', false);
    if (m.role !== 'user') {
      html += button('workbench', 'Open in Workbench', false);
    }
    if (m.role === 'user') {
      html += button('edit', 'Edit', active);
      if (m.status === 'failed') html += button('retry', 'Retry', active);
    }
    html += button('reference', 'Reference', !!m.localOnly) + button('delete', 'Delete', active);
    html += '</div>';
    if (m.role === 'user' && m.status === 'failed') {
      html += '<span role="status" class="cw-message-status failed">' + esc(m.localOnly ? 'Delivery unconfirmed' : 'Failed') + '</span>';
    } else if (m.role === 'user' && m.localOnly && m.status === 'sending') {
      html += '<span role="status" class="cw-message-status sending">Sending…</span>';
    }
    if (m.revision) html += '<span class="cw-message-status">Edited</span>';
    return html + '</div>';
  }

  function cwSystemEventHtml(message) {
    var cw = cwEnsure(), text = String(message.text || '');
    if (text.indexOf('NEW EMAIL NOTIFICATION.') === 0) {
      var email = {};try { email = JSON.parse(text.slice(text.indexOf('\n') + 1)); } catch (error) {}
      var emailDetail = [email.mailbox, email.from, email.subject].filter(function(value){return typeof value === 'string' && value;}).join(' · ').slice(0, 500);
      return '<div class="cw-sys cw-event-row">' + cwIcon('mail') + '<div><strong>New email received</strong><span class="cw-event-detail">' + esc(emailDetail) + '</span></div></div>';
    }
    var reminder = /^Follow-up reminder from @([^:\n]+): ([\s\S]+)\. Act on it with your tools and report the result to the user here\.$/.exec(text);
    var instruction = reminder ? reminder[2] : text;
    var decision = /^The user responded to your (recommendation|question|permission) "/.test(instruction);
    var confirmation = /^(Recommendation|Question|Permission) (accepted|dismissed|answered|approved|denied): ([\s\S]+)\.$/.exec(text);
    var request = (cw.requests || []).slice().reverse().find(function (r) {
      if (decision) return r.status !== 'open' && instruction.indexOf('The user responded to your ' + r.kind + ' "' + r.title + '": ' + String(r.response || r.status) + '.') === 0;
      return confirmation && r.kind === confirmation[1].toLowerCase() && r.status === confirmation[2] && String(r.response || r.status) === confirmation[3] && Math.abs(Date.parse(r.resolvedAt) - Date.parse(message.ts)) < 3000;
    });
    if (!request && !reminder && !decision) return null;
    var agent = request && cwAgentById(request.agentId), app = request && cwAppApprovalPresentation(request);
    var title, detail, icon = 'clock';
    if (request) {
      var action = app ? app.title : request.title;
      if (decision) { title = (reminder ? reminder[1] : agent ? agent.name : 'Your teammate') + ' resumed work'; detail = 'After your response · ' + action; icon = 'bolt'; }
      else { title = (request.response === 'Always allowed' ? 'You always allowed ' : request.status === 'accepted' || request.status === 'approved' ? 'You approved ' : request.status === 'dismissed' || request.status === 'denied' ? 'You declined ' : 'You answered ') + action; detail = agent ? agent.name : ''; icon = 'check'; }
      if (app) detail += (detail ? ' · ' : '') + app.serviceName;
    } else if (decision) { title = (reminder ? reminder[1] : message.agentName || 'Your teammate') + ' resumed work'; detail = 'After your response'; icon = 'bolt'; }
    else { title = 'Scheduled follow-up · ' + reminder[1]; detail = reminder[2]; }
    return '<div class="cw-sys cw-event-row">' + cwIcon(icon) + '<div><strong>' + esc(title) + '</strong><span class="cw-event-detail">' + esc(detail) + '</span>' + cwFilesHtml(message.artifactIds) + '</div></div>';
  }
  function cwBubbleHtml(m) {
    var conv = cwActiveConv();
    var members = conv ? cwConvMembers(conv) : [];
    var agent = m.agentId ? cwAgentById(m.agentId) : null;
    if (m.role === 'system') {
      var codingTask=/\[View task\]\(#run=([a-zA-Z0-9_-]+)\)/.exec(m.text);
      if(codingTask)return '<div class="cw-sys">'+esc(m.text.slice(0,codingTask.index))+' <button type="button" class="btn ghost" data-main-coding-task="'+codingTask[1]+'">View coding task</button></div>';
      var event = cwSystemEventHtml(m);
      if (event !== null) return event;
      return m.text.length > 240 ? '<details class="cw-sys"><summary>' + esc(m.text.slice(0, 110)) + '…</summary><div class="cw-sys-detail">' + esc(m.text) + '</div>' + cwFilesHtml(m.artifactIds) + '</details>' : '<div class="cw-sys">' + esc(m.text) + cwFilesHtml(m.artifactIds) + '</div>';
    }
    if (m.role === 'user') {
      var via = '';
      if (m.via === 'telegram') via = 'Telegram' + (m.from ? ' — ' + esc(m.from) : '');
      else if (m.via === 'schedule') via = 'schedule';
      var userImages=cwChatImageParts(m.text,m.artifactIds);
      var userRefs=typeof cwMessageRefsHtml==='function'?cwMessageRefsHtml(m):'';
      var userMetaText = (via ? via + ' · ' : '') + cwTime(m.ts);
      return '<div class="cw-row me" data-cwentrance="' + esc(m.id || '') + '"><div class="cw-bubble"><div class="cw-meta' + (via ? ' has-via' : '') + '"><span class="nm">You</span><span class="tg">' + userMetaText + '</span></div>' + cwBody(userImages.text, members, false) + userRefs + '</div>' + cwMessageActionsHtml(m, { omitRefs: true }) + '</div>' + cwPhotoCardsHtml(userImages.images,'user') + cwChatMediaHtml(m.text, 'user', m.id) + cwFilesHtml(m.artifactIds, 'user', true);
    }
    var reply=cwVisibleReply(m.text),replyImages=cwChatImageParts(reply,m.artifactIds);
    var citations=typeof cwCitationsHtml==='function'?cwCitationsHtml({role:m.role,text:reply,tools:m.tools}):'';
    var learnedHtml=cwLearnedHtml(m.learned);
    var replyRefs=typeof cwMessageRefsHtml==='function'?cwMessageRefsHtml(m):'';
    return cwReplyHtml(agent || { name: m.agentName || 'agent', avatar: { color: '#8f80ff', shape: 'cube' } }, cwTime(m.ts),
      cwBody(replyImages.text, members, false) + citations + learnedHtml + replyRefs, cwMessageActionsHtml(m, { omitRefs: true }), m.id) + cwPhotoCardsHtml(replyImages.images,'agent') + cwChatMediaHtml(reply, 'agent', m.id) + cwFilesHtml(m.artifactIds, 'agent', true);
  }

  function cwLearnedHtml(items) {
    if (!Array.isArray(items) || !items.length) return '';
    function labelFor(kind) {
      return kind === 'skill_created' ? 'Skill created'
        : kind === 'skill_updated' ? 'Skill improved'
        : kind === 'skill_staged' ? 'Skill staged'
        : kind === 'pattern_promoted' ? 'Pattern learned'
        : kind === 'pattern_recorded' ? 'Learned'
        : 'Remembered';
    }
    var notable = items.find(function (it) {
      var k = String(it && it.kind || '');
      return k === 'skill_created' || k === 'skill_updated' || k === 'skill_staged';
    }) || items[0];
    var primaryKind = String(notable && notable.kind || 'memory');
    var primaryTitle = String(notable && notable.title || '').trim();
    var extra = items.length - 1;
    var shortTitle = primaryTitle.length > 34 ? primaryTitle.slice(0, 33) + '…' : primaryTitle;
    var summaryText = primaryKind === 'skill_created' ? ('Skill created · ' + shortTitle + (extra > 0 ? ' (+' + extra + ')' : ''))
      : primaryKind === 'skill_updated' ? ('Skill improved · ' + shortTitle + (extra > 0 ? ' (+' + extra + ')' : ''))
      : primaryKind === 'skill_staged' ? ('Skill ready to review · ' + shortTitle + (extra > 0 ? ' (+' + extra + ')' : ''))
      : extra > 0 ? ('Learned ' + items.length + ' things')
      : primaryKind === 'pattern_promoted' ? 'Learned a reusable pattern'
      : primaryKind === 'pattern_recorded' ? 'Learned something new'
      : 'Saved to memory';
    var tip = items.map(function (it) {
      var lbl = labelFor(String(it && it.kind || 'memory'));
      var t = String(it && it.title || '').trim();
      var d = String(it && it.detail || '').trim();
      return lbl + ': ' + t + (d ? ' (' + d + ')' : '');
    }).join('\n');
    var body = items.map(function (it) {
      var lbl = labelFor(String(it && it.kind || 'memory'));
      var t = String(it && it.title || '').trim();
      var d = String(it && it.detail || '').trim();
      return '<div class="cw-learned-entry"><div class="cw-learned-entry-head"><strong>' + esc(lbl) + '</strong>' + (d ? '<span>' + esc(d) + '</span>' : '') + '</div><div class="cw-learned-entry-text">' + esc(t) + '</div></div>';
    }).join('');
    return '<details class="cw-learned-hint" data-kind="' + esc(primaryKind) + '"><summary title="' + esc(tip) + '"><span class="cw-learned-dot"></span><span>' + esc(summaryText) + '</span><span class="cw-learned-chev">&#8250;</span></summary><div class="cw-learned-body">' + body + '</div></details>';
  }

  // Shared by Cowork replies and the main agent's completion report.
  function cwReplyHtml(agent, meta, body, actions, messageId) {
    var resultOnly = /^<div class="out-card(?: |")/.test(body);
    var isCreditsErr = /(?:no credits|insufficient balance|insufficient credits|out of credits|purchase more credits|\b402\b)/i.test(body || '');
    var topupCta = isCreditsErr ? '<div style="margin-top:8px"><button type="button" class="btn dark" style="font-size:12px;padding:4px 10px;display:inline-flex;align-items:center;gap:6px" onclick="if(typeof openPikRouterTopup===\'function\')openPikRouterTopup();">Top Up PikRouter Credits</button></div>' : '';
    var rawAgentColor = typeof cwCharacterColor === 'function' ? cwCharacterColor(typeof cwEffectiveAvatar === 'function' ? cwEffectiveAvatar(agent) : agent && agent.avatar) : (agent && agent.avatar && agent.avatar.color);
    var agentStyle = /^#[0-9a-f]{6}$/i.test(rawAgentColor || '') ? ' style="--cw-agent-color:' + rawAgentColor.toLowerCase() + '"' : '';
    return '<div class="cw-row"' + (messageId ? ' data-cwentrance="' + esc(messageId) + '"' : '') + agentStyle + '>' + cwAva(agent) + '<div class="cw-bubble' + (resultOnly ? ' cw-result-bubble' : '') + '"><div class="cw-meta"><span class="nm">' + esc(agent.name) + '</span><span class="tg">' + esc(meta) + '</span></div>' + body + topupCta + '</div>' + (actions || '') + '</div>';
  }

  // Older stored replies can contain raw tool protocol text. Hide that display
  // noise without changing stored messages or code examples in the reply.
  function cwVisibleReply(text) {
    return String(text || '').split(/(\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)|\x60[^\x60\n]+\x60)/g).map(function (part, i) {
      if (i % 2) return part;
      var visible = part.replace(/\s*<cowork_state>[\s\S]*?(?:<\/cowork_state>\s*$|$)/gi, '')
        .replace(/<cowork_state>[\s\S]*?(?:<\/cowork_state>|$)/gi, '')
        .replace(/\s*<tool>[\s\S]*?<\/tool>\s*$/gi, '')
        .replace(/<tool>[\s\S]*?<\/tool>/gi, '')
        .replace(/\s*<(?:[|｜]\s*(?:DSML\s*[|｜]\s*)?(?:tool_calls?|tool_name|parameters|calls|invoke)\b|[|｜]+\s*DSML\b|tool(?:\s|>|$)|tool_calls?\b|invoke\s+name\s*=)[\s\S]*$/gi, '')
        .replace(/\s*<[|｜][^>]*$|\s*<t(?:o(?:o(?:l)?)?)?$/gi, '');
      var marker = '<cowork_state>', lower = visible.toLowerCase();
      for (var length = Math.min(visible.length, marker.length - 1); length > 0; length--) {
        if (lower.slice(-length) === marker.slice(0, length)) return visible.slice(0, -length).replace(/\s+$/, '');
      }
      return visible;
    }).join('').replace(/^\s+/, '');
  }

  function cwTime(ts) {
    var d = new Date(ts);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  // Small, safe rich-text renderer: escape first, then restore code fences,
  // inline code, bold, links, @mentions and markdown tables on the escaped
  // text. Backticks survive esc() unchanged, so \x60 matches them post-escape.
  // Tables are rebuilt from the raw (unescaped) source: each cell is escaped
  // individually, so no markup can smuggle through a pipe row.
  function cwTableHtml(block) {
    // A markdown table goes through the shared viewer whenever ui-outputs.js is
    // loaded, so the same pipe table renders identically on Coding and Cowork.
    // COWORK_JS is also evaluated standalone in its tests, and a table with no
    // body rows is rejected there, so the renderer below stays as the fallback.
    if (typeof outTableHtml === 'function') {
      var shared = outTableHtml(block);
      if (shared) return shared;
    }
    var rows = block.split('\n').map(function (line) { return line.trim(); }).filter(Boolean);
    if (rows.length < 2) return null;
    var isDivider = function (line) { return /^\|?[\s:|-]+\|?$/.test(line) && line.indexOf('-') >= 0; };
    if (!isDivider(rows[1])) return null;
    var cells = function (line) {
      var parts = line.replace(/^\|/, '').replace(/\|$/, '').split('|');
      return parts.map(function (cell) { return esc(cell.trim()); });
    };
    var head = cells(rows[0]);
    var body = rows.slice(2).map(cells);
    var html = '<table class="cw-table"><thead><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>';
    body.forEach(function (row) { html += '<tr>' + row.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; });
    return html + '</tbody></table>';
  }

  // A safe YouTube/Vimeo URL -> embeddable player URL; '' for anything else so
  // the link stays a plain anchor. Strict id charset — no query/fragment leaks in.
  /**
   * A fenced code block, with diff rows marked so a removal reads as a removal.
   * The text arrives ALREADY escaped by the caller, so it is never escaped again
   * here — only wrapped.
   */
  function cwCodeHtml(code) {
    var rows = String(code).replace(/^\n/, '').split('\n').map(function (row) {
      if (/^\+ /.test(row)) return '<span class="cw-dl add">' + row + '</span>';
      if (/^\u2212 |^- /.test(row)) return '<span class="cw-dl remove">' + row + '</span>';
      return row;
    }).join('\n');
    return '<span class="cw-code">' + rows + '</span>';
  }

  function cwVideoEmbed(destination) {
    var url;
    try { url = new URL(String(destination)); } catch (e) { return ''; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return '';
    var host = url.hostname.toLowerCase().replace(/^www\./, ''), id = '';
    if (host === 'youtu.be') id = url.pathname.replace(/^\//, '');
    else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
      else { var m = /^\/(embed|shorts|live)\/([^\/?#]+)/.exec(url.pathname); if (m) id = m[2]; }
    } else if (host === 'vimeo.com') { var v = /^\/(\d+)/.exec(url.pathname); if (v) id = v[1]; }
    id = String(id || '');
    if (host === 'vimeo.com') return /^\d{6,12}$/.test(id) ? 'https://player.vimeo.com/video/' + id : '';
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? 'https://www.youtube-nocookie.com/embed/' + id : '';
  }

  function cwMapLink(destination) {
    var url;try{url=new URL(destination);}catch(e){return null;}
    if(!/^https?:$/.test(url.protocol)||url.username||url.password)return null;
    var host=url.hostname.toLowerCase().replace(/^www\./,''),osm=host==='openstreetmap.org';
    if(!osm&&!(host==='maps.google.com'||host==='maps.app.goo.gl'||host==='goo.gl'&&/^\/maps(?:\/|$)/.test(url.pathname)||host==='google.com'&&/^\/maps(?:\/|$)/.test(url.pathname)))return null;
    var query=url.searchParams.get('q')||url.searchParams.get('query')||url.searchParams.get('ll')||'',coords=null;
    var pair=/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(query),path=/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.pathname),hash=/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(url.hash);
    if(pair||path||hash){var match=pair||path||hash;coords=[Number(match[1]),Number(match[2])];}
    if(osm&&url.searchParams.has('mlat')&&url.searchParams.has('mlon'))coords=[Number(url.searchParams.get('mlat')),Number(url.searchParams.get('mlon'))];
    if(coords&&(!Number.isFinite(coords[0])||!Number.isFinite(coords[1])||Math.abs(coords[0])>85||Math.abs(coords[1])>180))coords=null;
    var label=query&&!pair?query:'Map location',embed='';
    if(coords){var lat=coords[0],lon=coords[1],dx=.018,dy=.012;embed='https://www.openstreetmap.org/export/embed.html?bbox='+encodeURIComponent([Math.max(-180,lon-dx),lat-dy,Math.min(180,lon+dx),lat+dy].join(','))+'&layer=mapnik&marker='+encodeURIComponent(lat+','+lon);label=lat.toFixed(4)+', '+lon.toFixed(4);}
    return {kind:'map',url:url.href,key:'map:'+url.href,title:label,embed:embed,provider:osm?'OpenStreetMap':'Google Maps'};
  }
  function cwMarkdownImages(text, replace) {
    var source=String(text||''),pattern=/!\[([^\]\n]*)\]\(/g,result='',last=0,match;
    while((match=pattern.exec(source))){
      var start=pattern.lastIndex,index=start,depth=1,quote=false;
      for(;index<source.length;index++){
        var char=source[index];
        if(char==='\n'||char==='\r')break;
        if(char==='\\'){index++;continue;}
        if(char==='"'&&(quote||/\s/.test(source[index-1]||''))){quote=!quote;continue;}
        if(!quote){if(char==='(')depth++;else if(char===')'&&!--depth)break;}
      }
      if(depth)continue;
      var destination=/^\s*(\S+?)(?:\s+"([^"\n]*)")?\s*$/.exec(source.slice(start,index));
      if(!destination)continue;
      var url=destination[1].replace(/\\([()])/g,'$1');
      if(url[0]==='<'&&url[url.length-1]==='>')url=url.slice(1,-1);
      result+=source.slice(last,match.index)+replace(source.slice(match.index,index+1),match[1],url,destination[2]);
      last=index+1;pattern.lastIndex=last;
    }
    return result+source.slice(last);
  }
  function cwRichLinks(text) {
    var links=[],seen=new Set(),imageSources=new Set(),prose=String(text||'').replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\n]+\x60/g,'');
    prose=cwMarkdownImages(prose,function(_all,_alt,url){try{imageSources.add(new URL(url).href);}catch(e){}return '';});
    var labels={};prose.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,function(_all,label,url){labels[url]=label;return _all;});
    (prose.match(/https?:\/\/[^\s<>"\x60]+/g)||[]).forEach(function(raw){
      var destination=raw.replace(/[.,;!?\])}]+$/g,''),video=cwVideoEmbed(destination),item;
      if(video){var yt=video.indexOf('youtube-nocookie.com')>=0;item={kind:'video',url:destination,key:video,embed:video,title:labels[destination]||(yt?'Video on YouTube':'Video on Vimeo'),provider:yt?'YouTube':'Vimeo',thumbnail:yt?'https://i.ytimg.com/vi/'+video.split('/').pop()+'/hqdefault.jpg':''};}
      else item=cwMapLink(destination);
      if(!item&&typeof outUrlKind==='function'){
        var kind=outUrlKind({url:destination}),safe=typeof outSafeUrl==='function'?outSafeUrl(destination):'';
        if(kind&&safe){var parsed=new URL(safe),name=parsed.pathname.split('/').pop()||parsed.hostname;try{name=decodeURIComponent(name);}catch(e){}item={kind:kind,url:safe,key:kind+':'+safe,title:labels[destination]||name,provider:parsed.hostname};}
      }
      if(item&&item.kind==='image'&&imageSources.has(item.url))return;
      if(!item||seen.has(item.key))return;seen.add(item.key);if(labels[destination])item.title=labels[destination];links.push(item);
    });return links;
  }
  function cwRichCardHtml(item,index) {
    var cw=cwEnsure(),seen=cw.richMediaSeen||(cw.richMediaSeen=new Set()),fresh=!seen.has(item.key);seen.add(item.key);
    if(!item.embed&&item.kind!=='map'&&typeof outRenderBlock==='function'){
      var shared=outRenderBlock(item.kind,item);
      if(shared)return '<article class="cw-rich-card'+(fresh?' is-new':'')+'" data-rich-key="'+esc(item.key)+'" style="--media-delay:'+Math.min((index||0)*40,200)+'ms">'+shared+'</article>';
    }
    var map=item.kind==='map',preview;
    if(map)preview='<span class="cw-map-pin">'+cwIcon('map')+'<span>'+(item.embed?'View interactive map':'Open location')+'</span></span>';
    else preview=(item.thumbnail?'<img src="'+esc(item.thumbnail)+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'')+'<span class="cw-rich-play">'+cwIcon('play')+'</span>';
    var control=item.embed?'<button type="button" data-cwrichload="'+esc(item.embed)+'" data-rich-kind="'+item.kind+'" aria-label="'+esc((map?'View map: ':'Play video: ')+item.title)+'">'+preview+'</button>':'<a class="cw-rich-map-link" href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+preview+'</a>';
    return '<article class="cw-rich-card'+(fresh?' is-new':'')+'" data-rich-key="'+esc(item.key)+'" style="--media-delay:'+Math.min((index||0)*40,200)+'ms"><div class="cw-embed"><div class="cw-rich-visual'+(map?' cw-map-cover':'')+'">'+control+'</div></div><div class="cw-rich-copy"><div><strong>'+esc(item.title)+'</strong><small>'+esc(item.provider)+'</small></div><a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer" aria-label="Open '+esc(item.title)+' on '+esc(item.provider)+'">Open '+cwIcon('external')+'</a></div></article>';
  }
  function cwChatMediaHtml(text,role,messageId) {
    var links=cwRichLinks(text).filter(function(link){return link.kind!=='image';}),signature=JSON.stringify(links.map(function(link){return [link.key,link.title,link.url];}));
    return links.length?'<div class="cw-rich-grid cw-chat-media-grid'+(role==='user'?' me':'')+'" data-cwmediagroup="'+esc(messageId||'')+'" data-media-signature="'+esc(signature)+'" aria-label="Shared media and links">'+links.map(cwRichCardHtml).join('')+'</div>':'';
  }
  function cwChatImageParts(text,artifactIds) {
    var images=[],seen=new Set();
    function add(spec) {
      if(typeof outSafeUrl!=='function')return false;
      var url=outSafeUrl(typeof spec==='string'?spec:spec.url||spec.src||spec.href,'image');if(!url)return false;
      var artifact=null,key=url;
      try { var parsed=new URL(url,window.location.href),match=/^\/api\/cowork\/artifacts\/([^/]+)$/.exec(parsed.pathname);if(match&&parsed.origin===new URL(window.location.href).origin)artifact=cwArtifact(decodeURIComponent(match[1]));if(!artifact)key=parsed.href; } catch(e) {}
      if(artifact)key=artifact.id;
      if(!seen.has(key)){seen.add(key);images.push(artifact||{id:'url:'+key,url:url,name:spec.title||spec.alt||spec.caption||'Shared image',alt:spec.alt||spec.caption});}
      return true;
    }
    var prose=String(text||'').split(/(\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\n]+\x60)/g).map(function(part,index){
      if(index%2){
        var output=/^\x60{3,}[ \t]*output[ \t]+(image|map-image|map_image|images|gallery)[^\n]*\n([\s\S]*?)\n\x60{3,}$/i.exec(part);
        if(!output)return part;
        var input;try{input=JSON.parse(output[2]);}catch(e){input=output[2].trim();}
        var list=Array.isArray(input)?input:[input],valid=list.length&&typeof outSafeUrl==='function'&&list.every(function(item){return item&&outSafeUrl(typeof item==='string'?item:item.url||item.src||item.href,'image');});
        if(!valid)return part;list.forEach(add);return '';
      }
      return cwMarkdownImages(part,function(all,alt,url,title){return add({url:url,alt:alt,title:title||alt})?'':all;});
    }).join('');
    cwRichLinks(text).filter(function(link){return link.kind==='image';}).forEach(add);
    (artifactIds||[]).map(cwArtifact).filter(function(file){return file&&/^image\//i.test(file.mime||'');}).forEach(function(file){if(!seen.has(file.id)){seen.add(file.id);images.push(file);}});
    return {text:prose,images:images};
  }
  function cwChatImageLinksHtml(text,role) {
    return cwPhotoCardsHtml(cwChatImageParts(text).images,role);
  }
  function cwBindRichCards(root) {
    root.querySelectorAll('[data-cwrichload]').forEach(function(button){button.onclick=function(){
      var source=button.getAttribute('data-cwrichload'),url;try{url=new URL(source);}catch(e){return;}
      if(url.protocol!=='https:'||url.username||url.password||!((url.hostname==='www.youtube-nocookie.com'&&/^\/embed\/[A-Za-z0-9_-]{6,20}$/.test(url.pathname))||(url.hostname==='player.vimeo.com'&&/^\/video\/\d{6,12}$/.test(url.pathname))||(url.hostname==='www.openstreetmap.org'&&url.pathname==='/export/embed.html')))return;
      var frame=document.createElement('iframe');frame.src=source+(button.getAttribute('data-rich-kind')==='video'?'?autoplay=1&playsinline=1':'');frame.title=button.getAttribute('aria-label');frame.loading='lazy';frame.referrerPolicy='strict-origin-when-cross-origin';frame.allowFullscreen=true;frame.setAttribute('allow','autoplay; fullscreen; picture-in-picture');frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation allow-popups');
      var visual=button.closest('.cw-rich-visual');visual.replaceChildren(frame);
    };});
  }

  // Markdown block layout the bubble can actually render: heading lines become
  // real headings, and decorative rule lines (----, ****, ====, ____) vanish.
  // Left alone they are printed as raw symbols, which reads as a broken reply.
  // Fenced code is copied verbatim, so a '#' comment inside a snippet never
  // becomes a heading. Display only: stored messages, files and artifacts keep
  // their exact text.
  function cwProseLayout(text) {
    var fenced = false, kept = [];
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
      if (/^ {0,3}(?:\x60{3,}|~{3,})/.test(line)) { fenced = !fenced; kept.push(line); return; }
      if (fenced) { kept.push(line); return; }
      var heading = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*$/.exec(line);
      if (heading) { kept.push('\x00H' + heading[1].length + '\x00' + heading[2]); return; }
      // A bare hash banner ("####") carries no text at all; drop it like a rule.
      if (/^ {0,3}#+[ \t]*$/.test(line)) return;
      if (/^ {0,3}([-=*_~\u2010-\u2015\u2022\u00b7\u2500-\u257f])[ \t]*(?:\1[ \t]*){2,}$/.test(line)) return;
      kept.push(line);
    });
    return kept.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function cwBody(text, members, includeRich, streaming) {
    // Pull pipe tables out of the raw text before escaping; anything left
    // behind is still escaped and line-broken below.
    var tables = [];
    // Structured skill output (a \x60\x60\x60output chart fence) is rendered by the
    // shared viewers in ui-outputs.js, so one skill produces the same chart,
    // table or preview on both surfaces. Each block is rendered on its own and
    // replaced by a placeholder, because everything below assumes plain text
    // that still has to be escaped. COWORK_JS is also evaluated standalone by
    // the tests, where the shared helper is absent, so the guard keeps the
    // fence as ordinary code in that case.
    var outs = [];
    var laid = cwProseLayout(text).replace(/(^|\n)[ \t]{0,3}(\x60{3,}|~{3,})[ \t]*(?:output(?:[ \t:_-]+([a-z][a-z0-9_-]*))?[^\n]*|((?:suggestions?|choices?|quick[_-]?repl(?:y|ies)|next[_-]?steps?|follow[_-]?ups?|a2ui))(?:[ \t]+(?:json|jsonl))?[ \t]*)\n([\s\S]*?)(?:\n[ \t]*|[ \t]*)\2[ \t]*(?=\n|$)/gi, function (all, lead, _delim, outKind, soloKind, payload) {
      if (typeof outRenderBlocks !== 'function') return all;
      var kind = outKind || soloKind || 'chart';
      var fence = '\x60\x60\x60output ' + kind + '\n' + payload + '\n\x60\x60\x60';
      var html = outRenderBlocks(fence);
      if (!html || html === fence) return all;
      outs.push(html.trim());
      return lead + '\x00OUT' + (outs.length - 1) + '\x00';
    });
    if (streaming) {
      laid = laid.replace(/(?:^|\n)[ \t]{0,3}(\x60{3,}|~{3,})[ \t]*(?:output\b|(?:suggestions?|choices?|quick[_-]?repl(?:y|ies)|next[_-]?steps?|follow[_-]?ups?|a2ui)(?:[ \t]+(?:json|jsonl))?[ \t]*(?:\n|$))[\s\S]*$/i, function (tail, delim) {
        return new RegExp('\\n[ \\t]*' + delim.charAt(0) + '{' + delim.length + ',}[ \\t]*(?=\\n|$)').test(tail) ? tail : '';
      });
    }
    // Markdown images, including map snapshots, share the same image viewer as
    // structured outputs. Code samples stay literal and never load their URLs.
    laid = laid.split(/(\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\n]+\x60)/g).map(function(part,index){
      if(index%2||typeof outRenderBlock!=='function')return part;
      return cwMarkdownImages(part,function(all,alt,url,title){
        var html=outRenderBlock('image',{url:url,alt:alt,title:title||alt});
        if(!html)return all;outs.push(html);return '\x00OUT'+(outs.length-1)+'\x00';
      });
    }).join('');
    // A result on its own supplies its own soft surface. Avoid empty inline
    // wrappers and a second bubble around it.
    if (outs.length === 1 && laid.trim() === '\x00OUT0\x00') return outs[0];
    var stripped = laid.replace(/(^|\n)(\|[^\n]*\|\n\|[\s:|-]*\|(?:\n\|[^\n]*\|)+)/g, function (all, lead, block) {
      var html = cwTableHtml(block.replace(/^\n/, ''));
      if (!html) return all;
      tables.push(html);
      return lead + '\x00TABLE' + (tables.length - 1) + '\x00';
    });
    // One grid of trusted previews; loading a player/map is a deliberate click.
    var richLinks = cwRichLinks(text);
    var richAnchors=[];
    function richAnchor(destination) {
      var canonical;try{canonical=new URL(destination).href;}catch(e){return '';}
      var item=richLinks.find(function(link){return new URL(link.url).href===canonical;});if(!item)return '';
      richAnchors.push('<a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+esc(item.title)+'</a>');return '\x00RICH'+(richAnchors.length-1)+'\x00';
    }
    var linked=stripped.split(/(\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\n]+\x60)/g).map(function(part,index){if(index%2)return part;return part.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,function(all,_label,url){return richAnchor(url)||all;}).replace(/https?:\/\/[^\s<>"\x60]+/g,function(raw){
      var destination=raw.replace(/[.,;!?\])}]+$/g,''),anchor=richAnchor(destination),url;
      if(!anchor){try{url=new URL(destination);}catch(e){return raw;}if(!/^https?:$/.test(url.protocol)||url.username||url.password)return raw;richAnchors.push('<a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">'+esc(destination)+'</a>');anchor='\x00RICH'+(richAnchors.length-1)+'\x00';}
      return anchor+raw.slice(destination.length);
    });}).join('');
    var out = esc(linked).replace(/\[View task\]\(#run=([a-zA-Z0-9_-]+)\)/g, '<button type="button" class="btn ghost" data-main-coding-task="$1">View coding task</button>');
    out = out.replace(/\x60\x60\x60([\s\S]*?)\x60\x60\x60/g, function (all, code) { return '</span>' + cwCodeHtml(code) + '<span>'; });
    out = out.replace(/~{3}([\s\S]*?)~{3}/g, function (all, code) { return '</span>' + cwCodeHtml(code) + '<span>'; });
    out = out.replace(/\x60([^\x60\n]+)\x60/g, function (all, code) { return '<code>' + code + '</code>'; });
    // Emphasis the bubble can render. Bold-italic runs are handled first so a
    // '***…***' reply never leaves a stray asterisk behind. Italic markers must
    // be tight and word-bounded, so snake_case and "2 * 3 * 4" stay literal.
    out = out.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<b><i>$1</i></b>');
    out = out.replace(/___([^_\n]+)___/g, '<b><i>$1</i></b>');
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    out = out.replace(/(^|[^*\w])\*(\S(?:[^*\n]*[^*\s])?)\*(?!\*)/g, '$1<i>$2</i>');
    out = out.replace(/(^|[^_\w])_(\S(?:[^_\n]*[^_\s])?)_(?![\w_])/g, '$1<i>$2</i>');
    (members || []).forEach(function (m) {
      var safe = String(m.name).replace(new RegExp('[^A-Za-z0-9_.\\-]', 'g'), '');
      if (!safe) return;
      out = out.replace(new RegExp('@(' + safe + ')', 'gi'), '<span class="cw-mention">@$1</span>');
    });
    // Heading placeholders now carry the line's already-formatted inner HTML.
    out = out.replace(/\x00H([1-6])\x00([^\n]*)/g, function (all, level, label) {
      return '</span><div class="cw-h cw-h' + level + '">' + label + '</div><span>';
    });
    out = out.replace(/\x00OUT(\d+)\x00/g, function (all, i) { return '</span>' + outs[Number(i)] + '<span>'; });
    out = out.replace(/\x00TABLE(\d+)\x00/g, function (all, i) { return '</span>' + tables[Number(i)] + '<span>'; });
    out = out.replace(/\x00RICH(\d+)\x00/g, function (all,i) { return richAnchors[Number(i)]; });
    out = out.replace(/\n/g, '<br>');
    // Removed rules leave blank lines behind; a bubble never starts or ends on one.
    out = out.replace(/^(?:[ \t]*<br>)+/, '').replace(/(?:<br>[ \t]*)+$/, '');
    return '<span>' + out + '</span>' + (includeRich!==false&&richLinks.length ? '<div class="cw-rich-grid" aria-label="Shared media and links">' + richLinks.map(cwRichCardHtml).join('') + '</div>' : '');
  }

  function cwToolActivityTitle(tool) {
    var titles = { read_file: 'Read file', list_files: 'Listed files', search_files: 'Searched files', write_file: 'Wrote file', apply_edit: 'Edited file', run_command: 'Ran workspace command', ssh_exec: 'Ran server command', browse: 'Browser action', web_fetch: 'Fetched web page', mcp_call: 'Connected service action', create_document: 'Created document', share_file: 'Shared file', message_teammate: 'Contacted teammate', request_permission: 'Requested permission', ask_user: 'Asked a question', gitu_task: 'Engineering task', spawn_sub_agent: 'Delegated work' };
    return titles[tool] || String(tool || 'Action').replace(/_/g, ' ');
  }

  function cwWorkHistoryHtml(steps) {
    var cw = cwEnsure(), first = steps[0];
    var key = String(cw.active || '') + ':' + String(cw.threadId || 'main') + ':' + first.id;
    var previousUpdate = '';
    var rows = steps.slice().reverse().map(function (step, idx) {
      var update = cwVisibleReply(step.publicUpdate || '');
      var narration = update && update !== previousUpdate ? '<p class="cw-work-update">' + esc(update) + '</p>' : '';
      previousUpdate = update;
      return '<li><div class="cw-work-step"><span class="result' + (step.ok ? '' : ' failed') + '">' + (step.ok ? '✓ Completed' : '! Failed') + '</span><span class="action">' + esc(cwToolActivityTitle(step.tool)) + '</span><span>' + esc(step.agentName || '') + '</span><time datetime="' + esc(step.ts) + '">' + esc(cwTime(step.ts)) + '</time><button type="button" class="cw-branch-step-btn" data-cwbranch-step="' + idx + '" title="Branch or continue from this step">Branch</button></div>' + narration + '</li>';
    }).join('');
    return '<details class="cw-work-history" data-cwworkhistory="' + esc(key) + '"><summary>Work details · ' + steps.length + ' action' + (steps.length === 1 ? '' : 's') + '</summary><ol aria-label="Work details, newest first">' + rows + '</ol></details>';
  }

  function cwCheckpointReportHtml(message) {
    var checkpoint = message.checkpoint || {};
    var who = message.agentName || (cwAgentById(message.agentId) || {}).name || '';
    var preview = String(checkpoint.accomplished || '').replace(/\s+/g, ' ').trim();
    if (preview.length > 96) preview = preview.slice(0, 93).trimEnd() + '…';
    return '<details class="cw-checkpoint-report cw-checkpoint-compact" aria-label="Progress update"><summary><span class="cw-checkpoint-check" aria-hidden="true">✓</span><strong>Progress' + (who ? ' · ' + esc(who) : '') + '</strong>' + (preview ? '<span class="cw-cp-preview">' + esc(preview) + '</span>' : '') + '<time datetime="' + esc(message.ts) + '">' + esc(cwTime(message.ts)) + '</time></summary><p>' + esc(checkpoint.accomplished) + '</p>' + (checkpoint.issues ? '<p class="cw-checkpoint-issues"><strong>Needs attention:</strong> ' + esc(checkpoint.issues) + '</p>' : '') + (checkpoint.next ? '<p class="cw-checkpoint-next"><strong>Next:</strong> ' + esc(checkpoint.next) + '</p>' : '') + '</details>';
  }

  function cwVoiceCallHtml(message) {
    var call = message.voiceCall || {};
    var seconds = Math.max(0, Math.round(Number(call.durationSec) || 0));
    var duration = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    var lines = (call.transcript || []).map(function (line) {
      var user = line && line.role === 'user';
      return '<div class="cw-voice-line' + (user ? ' is-user' : '') + '"><span class="cw-voice-who">' + esc(user ? 'You' : (message.agentName || 'Agent')) + '</span><span class="cw-voice-text">' + esc(String(line && line.text || '')) + '</span></div>';
    }).join('');
    return '<details class="cw-voice-call" data-cwscroll-key="' + esc(message.id || 'seq:' + message.seq) + '"><summary><span class="cw-voice-phone" aria-hidden="true">' + cwIcon('phone') + '</span><span class="cw-voice-title">Phone call</span><span class="cw-voice-duration">' + esc(duration) + '</span><span class="cw-voice-caret" aria-hidden="true"></span></summary><div class="cw-voice-transcript">' + (lines || '<div class="cw-voice-line"><span class="cw-voice-text">No speech captured.</span></div>') + '</div></details>';
  }

  function cwHasAvailableCredits() {
    var cw = cwEnsure();
    if (cw && cw.usage && typeof cw.usage.creditsBalance === 'number' && cw.usage.creditsBalance > 0) return true;
    if (typeof window !== 'undefined' && window.__pikRouterCredits) {
      var c = window.__pikRouterCredits;
      if (typeof c.available === 'number' && c.available > 0) return true;
      if (typeof c.balance === 'number' && c.balance > 0) return true;
    }
    return false;
  }

  function cwIsActivelyWorkingOrRetrying() {
    var cw = cwEnsure();
    if (!cw) return false;
    if (cw.working || cw.progress) return true;
    var msgs = cw.msgs || [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (m && m.role === 'user' && (m.status === 'sending' || m.status === 'retrying')) return true;
    }
    return false;
  }

  function cwIsVoiceOnlyMessage(message) {
    return Boolean(message) && message.via === 'voice';
  }

  function cwIsNoisySystemMessage(message) {
    if (!message || message.role !== 'system') return false;
    if (message.checkpoint || message.voiceCall) return false;
    var text = String(message.text || '').trim();
    if (!text) return true;
    // Always preserve coding task handoffs and email arrival receipts.
    if (/\[View task\]\(#run=[a-zA-Z0-9_-]+\)/.test(text)) return false;
    if (text.indexOf('NEW EMAIL NOTIFICATION.') === 0) return false;
    // Hide model/rate-limit/free-tier/credit system error messages whenever the user has credits
    // or while a retry / active turn is in flight.
    if (/^Error:\s/i.test(text) && (cwHasAvailableCredits() || cwIsActivelyWorkingOrRetrying())) return true;
    // Hide duplicate card resolution receipts (the resolved card renders its own compact pill).
    if (/^(?:Recommendation|Question|Permission|Credential) (?:accepted|dismissed|answered|approved|denied|provided):/i.test(text)) return true;
    // Hide internal wake/trigger prompts and card-removal echoes.
    if (/^The user (?:responded to your|answered your|connected |removed the |saved the credential|dismissed )/i.test(text)) return true;
    if (/^Follow-up reminder from @[^:\n]+:\s*The user (?:responded to your|answered your)/i.test(text)) return true;
    if (/^Inbox\s*[—-]\s*task from @/i.test(text)) return true;
    if (/^(?:Mission unblocked|Engineering delegation\b.*\bstarted\b)/i.test(text)) return true;
    return false;
  }

  function cwResolvedRequestReceiptHtml(request) {
    if (!request || request.hiddenAt || request.status === 'dismissed') return '';
    var app = typeof cwAppApprovalPresentation === 'function' ? cwAppApprovalPresentation(request) : null;
    var title = app ? app.title : String(request.title || 'Request');
    var denied = request.status === 'denied';
    var verb = request.response === 'Always allowed'
      ? 'Always allowed'
      : request.status === 'approved' || request.status === 'accepted'
        ? 'Approved'
        : denied
          ? 'Declined'
          : request.status === 'provided'
            ? 'Saved'
            : 'Answered';
    var answer = request.response && request.response !== 'Always allowed' && request.response.toLowerCase() !== request.status.toLowerCase()
      ? String(request.response).replace(/\s+/g, ' ').trim()
      : '';
    if (answer.length > 90) answer = answer.slice(0, 87).trimEnd() + '…';
    var when = request.resolvedAt || request.createdAt;
    return '<div class="cw-resolved-pill' + (denied ? ' is-denied' : '') + '" data-cwresolved-request="' + esc(request.id) + '">' +
      '<span class="cw-rp-icon" aria-hidden="true">' + (denied ? '×' : '✓') + '</span>' +
      '<span class="cw-rp-text"><strong>' + esc(verb) + '</strong> · ' + esc(title) + (answer ? ': ' + esc(answer) : '') + '</span>' +
      (when ? '<time datetime="' + esc(when) + '">' + esc(cwTime(when)) + '</time>' : '') +
      '</div>';
  }

  function cwSubagentGroups() {
    var cw = cwEnsure(), groups = Object.create(null);
    function visit(nodes) {
      (nodes || []).forEach(function (node) {
        if ((node.threadId || null) === (cw.threadId || null)) {
          var parent = node.rootAgentId || node.parentAgentId;
          var time = Date.parse(node.createdAt) || 0, anchor = null;
          (cw.msgs || []).forEach(function (message) {
            var at = Date.parse(message.ts) || 0;
            if (at <= time && (message.role === 'user' || message.agentId === parent) && (!anchor || at >= Date.parse(anchor.ts))) anchor = message;
          });
          var key = JSON.stringify([cw.active, cw.threadId || null, parent, node.missionId || '', anchor && anchor.id || 'start']);
          if (!groups[key]) groups[key] = { key: key, parent: parent, time: anchor ? (Date.parse(anchor.ts) || 0) + .1 : time, nodes: [] };
          groups[key].nodes.push(node);
        }
        visit(node.children);
      });
    }
    visit(cw.subAgents && cw.subAgents.nodes);
    return Object.keys(groups).map(function (key) { return groups[key]; });
  }

  function cwSubagentLayoutKey() {
    return JSON.stringify(cwSubagentGroups().map(function (group) { return [group.key, group.nodes.map(function (node) { return node.id; })]; }));
  }

  function cwDisposeSubagentOrbs() {
    var cw = S.cw;
    if (!cw) return;
    Object.keys(cw.subagentPresences || {}).forEach(function (key) { cw.subagentPresences[key].view.dispose(); });
    cw.subagentPresences = Object.create(null);
  }

  function cwSubagentPhase(node) {
    // Completion is the host's evidence-gated lifecycle, never a tool result.
    var terminal = { completed: 'complete', failed: 'failed', blocked: 'blocked', terminated: 'cancelled', orphaned: 'failed', starting: 'waiting' };
    return Object.prototype.hasOwnProperty.call(terminal, node.status) ? terminal[node.status] : node.activity && node.activity.phase || 'working';
  }

  function cwSyncSubagentOrbs() {
    var cw = cwEnsure(), wrap = $('cwMsgs');
    if (!wrap || typeof createSubagentOrbs !== 'function') return;
    var views = cw.subagentPresences || (cw.subagentPresences = Object.create(null));
    var hosts = new Map();
    Array.from(wrap.children).forEach(function (host) { var key = host.getAttribute('data-cwsubagents'); if (key) hosts.set(key, host); });
    var retained = new Set();
    cwSubagentGroups().forEach(function (group) {
      var host = hosts.get(group.key);
      if (!host) return;
      retained.add(group.key);
      var presence = views[group.key];
      if (presence && presence.host !== host) { presence.view.dispose(); presence = null; }
      if (!presence) {
        presence = views[group.key] = { host: host, view: createSubagentOrbs(host) };
        var parent = cwAgentById(group.parent);
        host.querySelector('.subagent-caption span').textContent = (parent ? parent.name + ' · ' : '') + 'Subagents';
      }
      group.nodes.forEach(function (node) {
        var job = presence.view.jobs[node.id], phase = cwSubagentPhase(node);
        var restored = job ? job.button.dataset.restored === 'true' : phase === 'complete' || phase === 'failed';
        var terminalText = { complete: 'Report verified and returned to the parent.', failed: 'Worker failed; review the parent report.', cancelled: 'Worker stopped.', blocked: 'Worker needs attention.' };
        var data = { id: node.id, name: node.role, task: node.objective, phase: phase,
          current: terminalText[phase] || node.activity && node.activity.current || (phase === 'waiting' ? 'Waiting to start…' : 'Working on the assignment…'),
          startedAt: node.startedAt || node.createdAt, finishedAt: node.finishedAt,
          contextTokens: node.activity && node.activity.contextTokens };
        job = presence.view.upsert(data, restored);
        (node.activity && node.activity.entries || []).forEach(function (entry) {
          if (entry.seq <= (job.cwActivitySeq || 0)) return;
          presence.view.upsert({ id: node.id, name: node.role, activity: entry.text, at: entry.at }, restored);
          job.cwActivitySeq = entry.seq;
        });
        if (terminalText[phase] && job.cwTerminalPhase !== phase) {
          presence.view.upsert({ id: node.id, name: node.role, activity: terminalText[phase], at: node.finishedAt }, restored);
          job.cwTerminalPhase = phase;
        }
      });
    });
    Object.keys(views).forEach(function (key) { if (!retained.has(key)) { views[key].view.dispose(); delete views[key]; } });
  }

  function cwTranscriptHtml() {
    var cw = cwEnsure();
    var entries = cw.msgs
      .filter(function (message) { return !cwIsNoisySystemMessage(message) && !cwIsVoiceOnlyMessage(message); })
      .map(function (message) { return { time: Date.parse(message.ts) || 0, message: message }; });
    (cw.requests || []).forEach(function (request) {
      if (request.status !== 'open') {
        var pill = cwResolvedRequestReceiptHtml(request);
        if (pill) entries.push({ time: Date.parse(request.resolvedAt || request.createdAt) || 0, html: pill });
      }
    });
    (cw.workHistory || []).forEach(function (activity) {
      entries.push({ time: Date.parse(activity.ts) || 0, activity: activity });
    });
    cwSubagentGroups().forEach(function (group) {
      entries.push({ time: group.time, html: '<section data-cwsubagents="' + esc(group.key) + '" aria-label="Subagent activity"></section>' });
    });
    entries.sort(function (a, b) { return a.time - b.time; });
    var html = [];
    var prevSpeaker = null;
    for (var i = 0; i < entries.length;) {
      var entry = entries[i];
      if (entry.activity) {
        var steps = [];
        while (i < entries.length && entries[i].activity) { steps.push(entries[i].activity); i++; }
        var report = entries[i] && entries[i].message;
        if (report && report.role === 'system' && report.checkpoint) {
          html.push(cwCheckpointReportHtml(report));
          prevSpeaker = null;
          i++;
        }
        html.push(cwWorkHistoryHtml(steps));
        continue;
      }
      if (entry.message && entry.message.role === 'system' && entry.message.checkpoint) {
        html.push(cwCheckpointReportHtml(entry.message));
        prevSpeaker = null;
        i++;
        continue;
      }
      if (entry.message && entry.message.voiceCall) {
        html.push(cwVoiceCallHtml(entry.message));
        prevSpeaker = null;
        i++;
        continue;
      }
      var checkpoint = entry.message && /^(.+?) is continuing automatically after checkpoint (\d+)\.$/.exec(String(entry.message.text || ''));
      if (!checkpoint || entry.message.role !== 'system') {
        if (entry.message) {
          var rendered = cwBubbleHtml(entry.message).replace(/^<([a-z]+)(?=[ >])/, '<$1 data-cwscroll-key="' + esc(entry.message.id || 'seq:' + entry.message.seq) + '"');
          if (entry.message.role === 'user' || entry.message.role === 'agent') {
            var speakerKey = entry.message.role === 'user' ? 'user' : 'agent:' + String(entry.message.agentId || entry.message.agentName || '');
            var isGrouped = Boolean(prevSpeaker && prevSpeaker.key === speakerKey && (!entry.time || !prevSpeaker.time || Math.abs(entry.time - prevSpeaker.time) < 5 * 60 * 1000));
            if (isGrouped) rendered = rendered.replace(/(<div\b[^>]*\bclass="cw-row)\b/, '$1 cw-grouped');
            prevSpeaker = { key: speakerKey, time: entry.time, text: entry.message.role === 'agent' ? String(entry.message.text || '').trim() : '' };
          } else {
            prevSpeaker = null;
          }
          html.push(rendered);
        } else {
          prevSpeaker = null;
          html.push(entry.html);
        }
        i++;
        continue;
      }
      prevSpeaker = null;
      var group = [];
      var agentName = checkpoint[1];
      var first = entry.message;
      while (i < entries.length) {
        var next = entries[i].message;
        var match = next && next.role === 'system' && /^(.+?) is continuing automatically after checkpoint (\d+)\.$/.exec(String(next.text || ''));
        if (!match || match[1] !== agentName) break;
        group.push({ number: match[2], time: next.ts });
        i++;
      }
      var key = String(cw.active || '') + ':' + String(first.id || first.ts || entry.time);
      html.push('<details class="cw-checkpoints" data-cwcheckpoint="' + esc(key) + '"><summary><span class="cw-checkpoint-check" aria-hidden="true">✓</span><span class="cw-checkpoint-count">' + group.length + ' checkpoint' + (group.length === 1 ? '' : 's') + ' completed</span><span class="cw-checkpoint-action">View history</span></summary><ol>' + group.map(function (item) { return '<li>Checkpoint ' + esc(item.number) + '<time>' + esc(cwTime(item.time)) + '</time></li>'; }).join('') + '</ol></details>');
    }
    (cw.requests || []).filter(function(request){return request.status === 'open';}).forEach(function(request){
      var isQuickCandidate = request.kind === 'question' && !request.appAction && !request.appConnection && !request.desktopHandoff && !request.delegatedGate && !request.permission && (request.options || []).length > 0 && !/^(?:Approve\s|Review\s)/i.test(String(request.title || '')) && !/control over (the )?computer|return (desktop |computer )?control|take (desktop |computer )?control|computer control|desktop handoff/i.test(String(request.title || '') + ' ' + String(request.detail || ''));
      var opts;
      if (isQuickCandidate && prevSpeaker && prevSpeaker.key === 'agent:' + String(request.agentId || '')) {
        var normPrev = prevSpeaker.text.toLowerCase();
        var normTitle = String(request.title || '').trim().toLowerCase();
        var hideTitle = Boolean(normTitle && (normPrev === normTitle || (normPrev.length > normTitle.length && normPrev.slice(-normTitle.length) === normTitle)));
        opts = { grouped: true, hideTitle: hideTitle };
        prevSpeaker = null;
      }
      html.push(cwRequestHtml(request, opts));
    });
    return html.join('');
  }

  function cwRenderMsgs() {
    var wrap = $('cwMsgs');
    if (!wrap) return;
    var cw = cwEnsure();
    var scroll = cwCaptureScroll(wrap);
    // Incoming messages and request updates must preserve an in-progress answer.
    var drafts = {}, focused = null;
    // Keep the live form node across polls. Recreating it would erase a typed
    // password and hide a validation error while the user is still working.
    var credentialForms = {};
    var expandedCheckpoints = {}, expandedCards = {};
    wrap.querySelectorAll('details[data-card-details]').forEach(function(details){expandedCards[details.getAttribute('data-card-details')]=details.open;});
    var workHistoryState = {};
    wrap.querySelectorAll('details[data-cwworkhistory]').forEach(function (details) {
      workHistoryState[details.getAttribute('data-cwworkhistory')] = { open: details.open, scroll: details.querySelector('ol').scrollTop };
    });
    wrap.querySelectorAll('details[data-cwcheckpoint]').forEach(function (details) {
      if (details.open) expandedCheckpoints[details.getAttribute('data-cwcheckpoint')] = true;
    });
    wrap.querySelectorAll('[data-cwcredential], [data-cwsshcredential], [data-cwbrowserauth]').forEach(function (form) {
      var id = form.getAttribute('data-cwcredential') || form.getAttribute('data-cwsshcredential') || form.getAttribute('data-cwbrowserauth');
      if (id) credentialForms[id] = form;
    });
    wrap.querySelectorAll('[data-cwanswer]').forEach(function (input) {
      var id = input.getAttribute('data-cwanswer');
      drafts[id] = input.value;
      if (input === document.activeElement) focused = { id: id, start: input.selectionStart, end: input.selectionEnd };
    });
    var reviewFocus = null;
    wrap.querySelectorAll('[data-cwreview]').forEach(function (input) {
      var id = input.getAttribute('data-cwreview'), key = input.getAttribute('data-key');
      var draft = cw.reviewDrafts && cw.reviewDrafts[id];
      if (draft) draft.values[key] = input.value;
      if (input === document.activeElement) reviewFocus = { id: id, key: key, start: input.selectionStart, end: input.selectionEnd, scroll: input.scrollTop };
    });
    cwReplaceTranscript(wrap, cwTranscriptHtml() + '<section id="cwCodingActivity" class="cw-coding-activity" aria-label="Coding tasks" hidden></section><div class="cw-row cw-working-row" id="cwWorkingBubble" hidden><div class="cw-work-card"><div class="cw-working-head"><agent-avatar class="cw-work-avatar" id="cwWorkingAvatar" shape="blob" expression="thinking" accent="#60a5fa" size="30" track-cursor="false" aria-hidden="true" hidden></agent-avatar><img class="cw-work-avatar cw-work-avatar-img" id="cwWorkingAvatarImg" alt="" aria-hidden="true" hidden><div class="cw-work-lead" id="cwWorkingLead" hidden></div><div class="cw-working-bubble" role="status" aria-live="polite" aria-atomic="true"><span class="cw-work-icon" id="cwWorkingIcon" aria-hidden="true" hidden></span><span id="cwWorkingLabel"></span><span class="cw-work-elapsed" id="cwWorkingElapsed" hidden></span></div></div><div class="cw-work-stage" id="cwWorkingStage" hidden></div></div></div><div id="cwLive" hidden></div><div class="cw-row cw-receipt-row" id="cwWorkReceipt" hidden></div>');
    wrap.querySelectorAll('details[data-card-details]').forEach(function(details){details.open=!!expandedCards[details.getAttribute('data-card-details')];});
    wrap.querySelectorAll('details[data-cwworkhistory]').forEach(function (details) {
      var saved = workHistoryState[details.getAttribute('data-cwworkhistory')];
      if (saved) { details.open = saved.open; details.querySelector('ol').scrollTop = saved.scroll; }
    });
    wrap.querySelectorAll('details[data-cwcheckpoint]').forEach(function (details) {
      details.open = !!expandedCheckpoints[details.getAttribute('data-cwcheckpoint')];
    });
    wrap.querySelectorAll('[data-cwcredential], [data-cwsshcredential], [data-cwbrowserauth]').forEach(function (form) {
      var id = form.getAttribute('data-cwcredential') || form.getAttribute('data-cwsshcredential') || form.getAttribute('data-cwbrowserauth');
      if (credentialForms[id]) {
        if ((credentialForms[id].getAttribute('data-cwcredential-setup') || credentialForms[id].getAttribute('data-cwbrowserauth-setup')) === (form.getAttribute('data-cwcredential-setup') || form.getAttribute('data-cwbrowserauth-setup'))) form.replaceWith(credentialForms[id]);
        else credentialForms[id].querySelectorAll('input[type=password],input[data-connection-field=token]').forEach(function(input){input.value='';});
      }
    });
    wrap.querySelectorAll('[data-cwanswer]').forEach(function (input) {
      var id = input.getAttribute('data-cwanswer');
      if (drafts[id] !== undefined) input.value = drafts[id];
      if (focused && focused.id === id) { input.focus({ preventScroll: true }); input.setSelectionRange(focused.start, focused.end); }
    });
    wrap.querySelectorAll('[data-cwreview]').forEach(function (input) {
      if (reviewFocus && reviewFocus.id === input.getAttribute('data-cwreview') && reviewFocus.key === input.getAttribute('data-key')) {
        input.focus({ preventScroll: true }); input.setSelectionRange(reviewFocus.start, reviewFocus.end); input.scrollTop = reviewFocus.scroll;
      }
    });
    cwAnimateChatBubbles(wrap);
    cwBindFileCards(wrap);
    cwBindRequests(wrap);
    if (typeof cwBindCitations === 'function') cwBindCitations(wrap);
    if (typeof cwBindWorkHistoryBranching === 'function') cwBindWorkHistoryBranching(wrap);
    if (typeof cwRenderContextMeter === 'function') cwRenderContextMeter();
    wrap.querySelectorAll('.cw-message-more').forEach(function (b) { b.onclick = function () {
      var menu = document.getElementById(b.getAttribute('popovertarget'));
      // Native popovers provide outside-click/Escape dismissal and stay above
      // the scrolling transcript. Position beside the trigger within the viewport.
      var rect = b.getBoundingClientRect();
      var desiredLeft = rect.right > window.innerWidth / 2 ? rect.right - 178 : rect.left;
      menu.style.left = Math.max(12, Math.min(desiredLeft, window.innerWidth - 190)) + 'px';
      menu.style.top = 'auto';
      menu.style.bottom = 'auto';
      if (rect.bottom + 220 > window.innerHeight) menu.style.bottom = Math.max(12, window.innerHeight - rect.top + 4) + 'px';
      else menu.style.top = (rect.bottom + 4) + 'px';
    }; });
    wrap.querySelectorAll('[data-cwaction]').forEach(function (b) { b.onclick = function () {
      var menu = b.closest('.cw-message-menu');
      if (menu) menu.hidePopover();
      cwMessageAction(b.getAttribute('data-cwaction'), b.getAttribute('data-cwmessage'), b);
    }; });
    wrap.onscroll = function () {
      wrap.querySelectorAll('.cw-message-menu:popover-open').forEach(function (menu) { menu.hidePopover(); });
      cwUpdateJumpLatest();
    };
    if (focused) scroll.follow = false;
    cwRenderCodingActivity();
    cwRenderProgress(scroll);
  }

  function cwReplaceTranscript(wrap,html) {
    var holder=document.createElement('div');holder.innerHTML=html;
    var media=new Map(),messages=new Map(),workers=new Map(),next=Array.from(holder.children);
    Array.from(wrap.children).forEach(function(node){var id=node.getAttribute('data-cwmediagroup');if(id)media.set(id,node);var key=node.getAttribute('data-cwsubagents');if(key)workers.set(key,node);});
    Array.from(wrap.children).forEach(function(node){var id=node.getAttribute('data-cwentrance');if(id)messages.set(id,node);});
    var keep=new Set();
    next=next.map(function(node){
      var workerKey=node.getAttribute('data-cwsubagents'),worker=workerKey&&workers.get(workerKey);
      if(worker){keep.add(worker);return worker;}
      var id=node.getAttribute('data-cwmediagroup'),old=id&&media.get(id);
      if(old&&old.getAttribute('data-media-signature')===node.getAttribute('data-media-signature')){keep.add(old);return old;}
      var messageId=node.getAttribute('data-cwentrance'),previous=messageId&&messages.get(messageId),signature=node.outerHTML;
      if(previous){if(previous._cwTranscriptSignature!==signature){previous.innerHTML=node.innerHTML;previous.className=node.className;previous._cwTranscriptSignature=signature;}keep.add(previous);return previous;}
      if(messageId)node._cwTranscriptSignature=signature;
      if(node.id==='cwLive'||node.id==='cwWorkingBubble'||node.id==='cwCodingActivity'||node.id==='cwWorkReceipt'){var live=Array.from(wrap.children).find(function(item){return item.id===node.id;});if(live){keep.add(live);return live;}}
      return node;
    });
    // Leave live players connected. Inserting surrounding messages does not
    // reload their iframe or reset playback when an agent posts an update.
    Array.from(wrap.children).forEach(function(node){if(!keep.has(node))node.remove();});
    next.forEach(function(node,index){if(wrap.children[index]===node)return;var before=wrap.children[index]||null;if(node.parentElement===wrap&&typeof wrap.moveBefore==='function')wrap.moveBefore(node,before);else wrap.insertBefore(node,before);});
  }

  function cwActivityLabel(progress) {
    // Tools stay neutral on purpose: commands, file paths and tool names never
    // leak into the live row — the icon carries the "what", the label the phase.
    if (progress && progress.tool) return typeof progress.toolOk === 'boolean' ? (progress.toolOk ? 'Completed' : 'Failed') : 'Working…';
    var phase = progress && progress.phase;
    if (phase === 'reasoning') return 'Reasoning…';
    if (phase === 'responding') return 'Responding…';
    if (phase === 'working') return 'Working…';
    if (phase === 'thinking') return 'Thinking…';
    return progress && cwVisibleReply(progress.text) ? 'Working…' : 'Thinking…';
  }

  function cwRedactActivityDetail(raw) {
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    // Strip URL userinfo, queries, and hash fragments so tokens never appear in live text updates.
    s = s.replace(/https?:\/\/[^\s"'<>]+/gi, function (match) {
      var noCred = match.replace(/^(https?:\/\/)[^/@\s]+@/i, '$1');
      return noCred.split(/[?#]/)[0];
    });
    s = s.replace(/\b(authorization)\b(\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?([^\s"']+)/gi, '$1$2***');
    s = s.replace(/\b(bearer|token|password|passwd|secret|api[_-]?key|access[_-]?token)\b(\s*[:=]\s*|\s+)([^\s"']+)/gi, '$1$2***');
    s = s.replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, '***').replace(/\b(?:ghp|gho|github_pat|AIza)[A-Za-z0-9_-]{8,}\b/g, '***');
    if (s.length > 110) s = s.slice(0, 107).trimEnd() + '…';
    return s;
  }

  function cwShortActivityTarget(raw) {
    var s = cwRedactActivityDetail(raw);
    if (!s) return '';
    if (s.length <= 72) return s;
    var parts = s.replace(/\\/g, '/').split('/');
    return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : s.slice(0, 69) + '…';
  }

  function cwUrlHost(url) {
    var m = String(url || '').match(/^https?:\/\/(?:[^/@\s]+@)?([^/?#:\s]+)/i);
    return m ? m[1].replace(/^www\./i, '') : '';
  }

  function cwToolProgressText(progress) {
    var tool = progress && progress.tool;
    var detail = progress && progress.detail ? String(progress.detail).trim() : '';
    var text = progress && progress.text ? String(progress.text).trim() : '';
    var host = cwUrlHost(progress && progress.webUrl);
    if (tool === 'browse' || tool === 'browser' || tool === 'web_fetch') {
      if (host) return (tool === 'web_fetch' ? 'Fetching ' : 'Browsing ') + host + '…';
      if (detail.indexOf('browse ') === 0 && detail.length > 7) return 'Browsing: ' + cwRedactActivityDetail(detail.slice(7));
      if (detail.indexOf('fetch ') === 0 && detail.length > 6) {
        var fetchHost = cwUrlHost(detail.slice(6));
        return fetchHost ? 'Fetching ' + fetchHost + '…' : 'Fetching ' + cwRedactActivityDetail(detail.slice(6));
      }
      return 'Checking the web for the requested information…';
    }
    if (tool === 'search_web' || tool === 'web_search') {
      if (detail.indexOf('search web ') === 0 && detail.length > 11) return 'Searching web: ' + cwRedactActivityDetail(detail.slice(11));
      return 'Searching the web…';
    }
    if (tool === 'read_file') {
      return detail.indexOf('read ') === 0 && detail.length > 5 ? 'Reading ' + cwShortActivityTarget(detail.slice(5)) + '…' : 'Checking the relevant files…';
    }
    if (tool === 'list_files') {
      return detail.indexOf('list ') === 0 && detail.length > 5 ? 'Listing files in ' + cwShortActivityTarget(detail.slice(5)) + '…' : 'Checking the relevant files…';
    }
    if (tool === 'search_files') {
      return detail.indexOf('search ') === 0 && detail.length > 7 ? 'Searching ' + cwRedactActivityDetail(detail.slice(7)) + '…' : 'Checking the relevant files…';
    }
    if (tool === 'write_file') {
      if (text.indexOf('Wrote ') === 0) return cwRedactActivityDetail(text);
      return detail.indexOf('write ') === 0 && detail.length > 6 ? 'Writing ' + cwShortActivityTarget(detail.slice(6)) + '…' : 'Updating the requested files…';
    }
    if (tool === 'apply_edit') {
      if (text.indexOf('Edited ') === 0) return cwRedactActivityDetail(text);
      return detail.indexOf('edit ') === 0 && detail.length > 5 ? 'Editing ' + cwShortActivityTarget(detail.slice(5)) + '…' : 'Updating the requested files…';
    }
    if (tool === 'create_document') {
      return detail.indexOf('create ') === 0 && detail.length > 7 ? 'Preparing ' + cwRedactActivityDetail(detail.slice(7)) + '…' : 'Preparing the requested document…';
    }
    if (tool === 'share_file' || tool === 'receive_file') return 'Preparing the file preview…';
    if (tool === 'desktop_screenshot' || tool === 'desktop_input') return 'Working on the workspace desktop…';
    if (tool === 'ssh_exec') return detail ? 'Running on server: ' + cwRedactActivityDetail(detail) : 'Checking the connected server…';
    if (tool === 'run_command' || tool === 'computer_process') {
      if (detail.indexOf('$ ') === 0 && detail.length > 2) return 'Running: ' + cwRedactActivityDetail(detail.slice(2));
      if (detail.indexOf('command status ') === 0) return 'Checking command ' + cwRedactActivityDetail(detail.slice(15)) + '…';
      if (detail.indexOf('command stop ') === 0) return 'Stopping command ' + cwRedactActivityDetail(detail.slice(13)) + '…';
      return detail ? 'Running: ' + cwRedactActivityDetail(detail) : 'Running a check in the workspace…';
    }
    function cwPrettyServiceName(raw) {
      var key = String(raw || '').trim();
      if (!key) return '';
      var low = key.toLowerCase().replace(/[\s_-]+/g, '');
      var known = {
        gmail: 'Gmail', googlemail: 'Gmail', mail: 'Mail', github: 'GitHub', gitlab: 'GitLab',
        bitbucket: 'Bitbucket', youtube: 'YouTube', hubspot: 'HubSpot', openai: 'OpenAI',
        whatsapp: 'WhatsApp', googlecalendar: 'Google Calendar', googledrive: 'Google Drive',
        googledocs: 'Google Docs', googlesheets: 'Google Sheets', googleslides: 'Google Slides',
        googlemeet: 'Google Meet', microsoftteams: 'Microsoft Teams', linkedin: 'LinkedIn',
        sendgrid: 'SendGrid', cloudflare: 'Cloudflare', notion: 'Notion', slack: 'Slack',
        linear: 'Linear', jira: 'Jira', figma: 'Figma', stripe: 'Stripe', shopify: 'Shopify',
        dropbox: 'Dropbox', outlook: 'Outlook', resend: 'Resend', vercel: 'Vercel',
        netlify: 'Netlify', supabase: 'Supabase', airtable: 'Airtable', zoom: 'Zoom', mcp: 'MCP'
      };
      if (known[low]) return known[low];
      return cwRedactActivityDetail(key.replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, function(ch) { return ch.toUpperCase(); }));
    }
    function cwPrettyActionName(rawOp, rawSvc) {
      var op = String(rawOp || '').trim();
      if (!op) return '';
      if (op.indexOf('mcp:') === 0) {
        var parts = op.split(':');
        op = parts.slice(2).join(' ') || parts[parts.length - 1] || op;
      }
      var svc = String(rawSvc || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      var tokens = op.split(/[_:\s-]+/).filter(Boolean);
      var svcTokens = String(rawSvc || '').trim().toLowerCase().split(/[_:\s-]+/).filter(Boolean);
      if (svcTokens.length && tokens.length > svcTokens.length) {
        var matchTokens = true;
        for (var ti = 0; ti < svcTokens.length; ti++) {
          if (tokens[ti].toLowerCase() !== svcTokens[ti]) { matchTokens = false; break; }
        }
        if (matchTokens) op = tokens.slice(svcTokens.length).join(' ');
      } else if (svc && tokens.length > 1 && tokens[0].toLowerCase() === svc) {
        op = tokens.slice(1).join(' ');
      }
      var words = op.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!words) return '';
      return cwRedactActivityDetail(words.charAt(0).toUpperCase() + words.slice(1).toLowerCase());
    }
    if (tool === 'connection_read' || tool === 'connection_execute' || tool === 'connection_test' || tool === 'update_connection') {
      var connSvc = progress && progress.appService ? cwPrettyServiceName(progress.appService) : (progress && progress.webUrl ? cwUrlHost(progress.webUrl) : '');
      var connOp = detail.indexOf('conn ') === 0 ? cwPrettyActionName(detail.replace(/^conn\s+[^\s·]+\s*·?\s*/, ''), connSvc) : '';
      if (tool === 'connection_test') return 'Checking connection' + (connSvc ? ' to ' + connSvc : '') + '…';
      return 'Using ' + (connSvc || 'connected service') + (connOp ? ' (' + connOp + ')' : '') + '…';
    }
    if (tool === 'mcp_call' || (progress && progress.mcpServer)) {
      var rawSrv = progress && progress.mcpServer ? progress.mcpServer : '';
      var srv = rawSrv ? cwPrettyServiceName(rawSrv) : 'MCP';
      var rawMcpTool = detail.indexOf('mcp ') === 0 ? detail.slice(4) : '';
      var mcpTool = cwPrettyActionName(rawMcpTool, rawSrv);
      return 'Using ' + srv + (mcpTool ? ' (' + mcpTool + ')' : '') + '…';
    }
    if (tool === 'connected_apps' || (progress && progress.appService) || tool === 'query_connection') {
      var rawSvc = progress && progress.appService ? progress.appService : '';
      var svc = rawSvc ? cwPrettyServiceName(rawSvc) : 'connected service';
      var rawAction = detail.indexOf('app ') === 0 ? detail.replace(/^app\s+[^\s·]+\s*·?\s*/, '')
        : detail.indexOf('conn ') === 0 ? detail.replace(/^conn\s+[^\s·]+\s*·?\s*/, '') : '';
      var appAction = cwPrettyActionName(rawAction, rawSvc);
      return 'Using ' + svc + (appAction ? ' (' + appAction + ')' : '') + '…';
    }
    if (tool === 'inspect_connection_response') {
      return 'Reviewing response data…';
    }
    if (tool === 'ssh_exec') {
      return 'Running a command on your server…';
    }
    if (tool === 'gitu_task') {
      var goal = detail.indexOf('gitu ') === 0 ? cwRedactActivityDetail(detail.slice(5)) : '';
      return goal ? 'Working on coding task: ' + goal + '…' : 'Working with Agent Gitu…';
    }
    if (tool === 'spawn_sub_agent') {
      return 'Coordinating with a helper agent…';
    }
    if (tool === 'ask_user') {
      return 'Waiting for your answer…';
    }
    if (tool === 'request_credential') {
      return 'Waiting for account connection…';
    }
    if (tool === 'request_browser_auth') {
      return 'Waiting for website sign-in…';
    }
    if (tool === 'request_permission') {
      return 'Waiting for your approval…';
    }
    if (tool === 'computer_handoff') {
      return 'Waiting for you in the browser…';
    }
    if (tool === 'spawn_subagent') {
      return detail.indexOf('delegate ') === 0 ? 'Delegating: ' + cwRedactActivityDetail(detail.slice(9)) : 'Delegating to a teammate…';
    }
    if (tool === 'message_teammate') {
      return detail.indexOf('message ') === 0 ? 'Messaging ' + cwRedactActivityDetail(detail.slice(8)) + '…' : 'Coordinating with teammate…';
    }
    if (tool === 'todo_manage') {
      return detail.indexOf('todo ') === 0 ? 'Updating checklist: ' + cwRedactActivityDetail(detail.slice(5)) : 'Updating task checklist…';
    }
    if (tool === 'search_history') {
      return detail.indexOf('search history ') === 0 ? 'Searching history ' + cwRedactActivityDetail(detail.slice(15)) : 'Checking earlier conversation context…';
    }
    return tool ? (detail && detail.indexOf(tool + ' ') === 0 ? cwRedactActivityDetail(detail) : 'Running ' + String(tool).replace(/_/g, ' ') + (detail ? ': ' + cwRedactActivityDetail(detail) : '…')) : '';
  }

  /** thinking / reasoning / responding / working — drives the dot and waves. */
  function cwProgressPhase(progress) {
    if (progress && progress.tool) return 'working';
    var phase = progress && progress.phase;
    return phase === 'reasoning' || phase === 'responding' || phase === 'working' ? phase : 'thinking';
  }

  function cwRenderProgress(scroll) {
    cwRenderComputerActivity();
    cwRenderCleanActivity();
    var cw = cwEnsure();
    var wrap = $('cwMsgs');
    var live = $('cwLive');
    if (!wrap || !live) return;
    scroll = scroll || cwCaptureScroll(wrap);
    cwSyncSubagentOrbs();
    var ps = cw.busy ? ((cw.progresses && cw.progresses.length) ? cw.progresses : (cw.progress ? [cw.progress] : [])) : [];
    var workerIds = new Set();
    cwSubagentGroups().forEach(function (group) { group.nodes.forEach(function (node) { workerIds.add(node.id); }); });
    ps = ps.filter(function (progress) { return !workerIds.has(progress.agentId); });
    live.hidden = ps.length === 0;
    if (!ps.length) {
      if (typeof live.querySelectorAll === 'function') {
        live.querySelectorAll('agent-avatar').forEach(function (av) {
          if (typeof driveAgentAvatar === 'function') driveAgentAvatar(av, '', false, { keepVisible: true });
          else if (typeof av.stopMove === 'function') av.stopMove();
        });
      }
      live.innerHTML = ''; live._progressKey = null; cwRestoreScroll(wrap, scroll); return;
    }
    // Keep the avatar nodes alive across deltas so their animation never restarts.
    function resolveLiveAgent(p) {
      return cwAgentById(p.agentId) || (p.agentName ? ((cw.agents || []).find(function (m) { return m && m.name === p.agentName; }) || { id: p.agentId || '', name: p.agentName }) : null);
    }
    var key = JSON.stringify(ps.map(function (p) { var a = resolveLiveAgent(p); return [p.agentId, p.agentName, a && a.avatar]; }));
    if (live._progressKey !== key) {
      live.innerHTML = ps.map(function (p) {
        return '<div class="cw-row cw-live-row" hidden>' + cwAva(resolveLiveAgent(p)) + '<div class="cw-bubble cw-live-bubble"><div class="cw-meta"><span class="nm">' + esc(p.agentName) + '</span><span class="cw-progress-activity activity-indicator"><span class="cw-phase-dot"></span>${ACTIVITY_MARK_HTML}<span class="cw-tool-ico"></span><span class="wtext"></span></span></div><div class="reasoning-stream" aria-label="Model reasoning" hidden></div><div class="cw-progress-text"></div></div></div>';
      }).join('');
      live._progressKey = key;
    }
    var texts = live.querySelectorAll('.cw-progress-text');
    var labels = live.querySelectorAll('.cw-progress-activity .wtext');
    var indicators = live.querySelectorAll('.cw-progress-activity');
    var icons = live.querySelectorAll('.cw-progress-activity .cw-tool-ico');
    var bubbles = live.querySelectorAll('.cw-live-bubble');
    var reasoningStreams = live.querySelectorAll('.reasoning-stream');
    ps.forEach(function (p, i) {
      // Phase drives the animated dot: thinking, reasoning, responding, working.
      var indicator = indicators[i];
      var phase = cwProgressPhase(p);
      renderReasoningStream(reasoningStreams && reasoningStreams[i], '');
      if (indicator && indicator._phase !== phase) {
        indicator._phase = phase;
        indicator.className = String(indicator.className || '').replace(/\s*phase-\w+/g, '') + ' phase-' + phase;
      }
      // Tool activity wears the tool's own mark (favicon, terminal, file, MCP brand).
      var icon = icons[i];
      var iconHtml = cwToolIconHtml(p);
      if (icon && icon._ico !== iconHtml) { icon.innerHTML = iconHtml; icon._ico = iconHtml; }
      if (bubbles[i]) bubbles[i].classList.toggle('has-tool', !!p.tool);
      var label = cwActivityLabel(p);
      if (labels[i].textContent !== label) labels[i].textContent = label;
      var streamed = cwVisibleReply(p.text);
      if (/^(?:Continuing automatically \(checkpoint \d+\)|Working(?:\u2026|\.\.\.)$)/.test(streamed)) streamed = '';
      // Keep only public reply text in chat; tools belong in the activity line.
      var text = streamed;
      if (texts[i]._replyText !== text) {
        texts[i]._replyText = text;
        texts[i].innerHTML = text ? cwBody(text, [], false, true) : '';
      }
      texts[i].hidden = !text;
      var row = texts[i].closest && texts[i].closest('.cw-live-row');
      if (row) {
        var arriving=row.hidden&&text;
        row.hidden=!text;
        if(arriving)chatBubbleEntrance(row);
        var liveAvatar = typeof row.querySelector === 'function' ? row.querySelector('agent-avatar') : null;
        if (liveAvatar && typeof driveAgentAvatar === 'function') {
          if (liveAvatar.getAttribute && liveAvatar.getAttribute('track-cursor') !== 'false') {
            liveAvatar.setAttribute('track-cursor', 'false');
          }
          driveAgentAvatar(liveAvatar, {
            phase: p.tool ? 'working' : (text ? 'responding' : phase),
            tool: p.tool,
            detail: p.detail,
            webUrl: p.webUrl,
            mcpServer: p.mcpServer,
            appService: p.appService,
            toolOk: p.toolOk,
            text: text && !p.tool ? 'Responding…' : label,
          }, Boolean(text), { keepVisible: true });
        }
      }
    });
    cwRestoreScroll(wrap, scroll);
  }

  // Telegram + Discord gateways for an agent's DM, shown inside the
  // Edit-teammate modal. Saving writes to that agent's DM conversation.
  function cwAgentGatewayHtml(conv) {
    var tg = (conv && conv.telegram) || { enabled: false };
    var dc = (conv && conv.discord) || { enabled: false };
    var hint = 'Message your bot in a private Telegram chat (or add it to a group), send anything there, then press "Find chats". ' + esc(conv.title) + ' replies are mirrored back automatically.';
    return {
      html:
        '<label style="margin-top:16px">Messaging gateways — mirror this teammate\'s DM</label>' +
        '<div class="cw-card" style="border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:10px">' +
          '<div class="cw-check"><input type="checkbox" id="cwTgOn"' + (tg.enabled ? ' checked' : '') + '> <span>Telegram</span></div>' +
          '<label>Bot token (from @BotFather)</label><input type="password" id="cwTgToken" value="" placeholder="' + (tg.tokenSaved ? 'Saved in this local app — leave blank to keep' : '123456:ABC-DEF...') + '">' +
          '<label>Telegram user or group chat ID</label>' +
          '<input type="text" id="cwTgChatId" value="' + esc(tg.chatId || '') + '" placeholder="Private: 123456789 · Group: -1001234567890">' +
          '<label>Or choose a recent chat</label>' +
          '<div style="display:flex;gap:6px"><select id="cwTgChat"><option value="' + esc(tg.chatId || '') + '">' + esc(tg.chatTitle || tg.chatId || '— pick a chat —') + '</option></select>' +
          '<button class="btn ghost" id="cwTgFind" style="flex:none">Find chats</button></div>' +
          '<div style="font-size:11px;color:var(--faint);margin-top:6px">' + hint + '</div>' +
          '<div class="cw-actions"><button class="btn dark" id="cwTgSave">Save Telegram</button></div>' +
        '</div>' +
        '<div class="cw-card" style="border:1px solid var(--border);border-radius:10px;padding:10px">' +
          '<div class="cw-check"><input type="checkbox" id="cwDcOn"' + (dc.enabled ? ' checked' : '') + '> <span>Discord</span></div>' +
          '<label>Bot token (from the Discord developer portal)</label><input type="password" id="cwDcToken" value="" placeholder="' + (dc.tokenSaved ? 'Saved in this local app — leave blank to keep' : 'MTIzNDU2Nzg...') + '">' +
          '<label>Or pick a server the bot is in</label>' +
          '<div style="display:flex;gap:6px"><select id="cwDcGuild"><option value="">— pick a server —</option></select>' +
          '<button class="btn ghost" id="cwDcFindGuilds" style="flex:none">Find servers</button></div>' +
          '<label>Text channel</label>' +
          '<div style="display:flex;gap:6px"><select id="cwDcChan"><option value="' + esc(dc.channelId || '') + '">' + esc(dc.channelName || dc.channelId || '— pick a channel —') + '</option></select>' +
          '<button class="btn ghost" id="cwDcFindChans" style="flex:none">Find channels</button></div>' +
          '<label>Or paste a channel ID</label><input type="text" id="cwDcChanId" value="' + esc(dc.channelId || '') + '" placeholder="123456789012345678">' +
          '<div style="font-size:11px;color:var(--faint);margin-top:6px">The bot needs the Message Content intent enabled in the developer portal. Agent replies and request cards are mirrored to the channel; reply approve / deny / accept / dismiss there to answer a card.</div>' +
          '<div class="cw-actions"><button class="btn dark" id="cwDcSave">Save Discord</button></div>' +
        '</div>',
      bind: function () {
        var cw = cwEnsure();
        $('cwTgFind').onclick = function () {
          var token = $('cwTgToken').value.trim();
          if (!token && !tg.tokenSaved) { toast('Paste the bot token first', true); return; }
          api('/api/cowork/telegram/chats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token, conversationId: conv.id }) })
            .then(function (d) {
              var sel = $('cwTgChat');
              sel.innerHTML = (d.chats || []).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.title) + ' (' + esc(c.id) + ')</option>'; }).join('') || '<option value="">No chats found — message the bot first</option>';
              if (sel.value) $('cwTgChatId').value = sel.value;
            })
            .catch(function (e) { toast(e.message, true); });
        };
        $('cwTgChat').onchange = function () { if ($('cwTgChat').value) $('cwTgChatId').value = $('cwTgChat').value; };
        $('cwTgSave').onclick = function () {
          var sel = $('cwTgChat');
          var chatId = $('cwTgChatId').value.trim();
          var selectedTitle = sel && sel.value === chatId && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : chatId;
          var body = { telegram: { enabled: $('cwTgOn').checked, token: $('cwTgToken').value.trim(), chatId: chatId, chatTitle: selectedTitle } };
          api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
            .then(function (d) { cw.convs = cw.convs.map(function (c) { return c.id === d.conversation.id ? d.conversation : c; }); cwRenderChat(); cwRenderRail(); toast(d.conversation.telegram && d.conversation.telegram.enabled ? 'Telegram gateway connected' : 'Telegram gateway disabled'); })
            .catch(function (e) { toast(e.message, true); });
        };
        // Discord pairing: token stays local (sent once, then saved server-side).
        // Each node is optional in the DOM fixture; a missing node means the
        // card isn't rendered and the binding is skipped.
        var discordBody = function () {
          return { token: $('cwDcToken')?.value.trim() || undefined, guildId: $('cwDcGuild')?.value || undefined };
        };
        var cwDcFindGuilds = $('cwDcFindGuilds');
        if (cwDcFindGuilds) cwDcFindGuilds.onclick = function () {
          api('/api/cowork/discord/channels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(discordBody()) })
            .then(function (d) {
              var sel = $('cwDcGuild');
              if (!sel) return;
              sel.innerHTML = '<option value="">— pick a server —</option>' + (d.guilds || []).map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>'; }).join('');
              if (!(d.guilds || []).length) toast('No servers found — is the token valid and the bot invited somewhere?', true);
            })
            .catch(function (e) { toast(e.message, true); });
        };
        var cwDcFindChans = $('cwDcFindChans');
        if (cwDcFindChans) cwDcFindChans.onclick = function () {
          var guildId = $('cwDcGuild')?.value;
          if (!guildId) { toast('Pick a server first', true); return; }
          api('/api/cowork/discord/channels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(discordBody()) })
            .then(function (d) {
              var sel = $('cwDcChan');
              if (sel) sel.innerHTML = '<option value="">— pick a channel —</option>' + (d.channels || []).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
            })
            .catch(function (e) { toast(e.message, true); });
        };
        var cwDcSave = $('cwDcSave');
        if (cwDcSave) cwDcSave.onclick = function () {
          var channelId = $('cwDcChan')?.value || $('cwDcChanId')?.value.trim() || '';
          var body = { discord: { enabled: $('cwDcOn')?.checked === true, token: $('cwDcToken')?.value.trim() || undefined, channelId: channelId } };
          api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
            .then(function (d) {
              cw.convs = cw.convs.map(function (c) { return c.id === d.conversation.id ? d.conversation : c; });
              cwRenderChat(); cwRenderRail(); cwLearnLoad();
              toast(d.conversation.discord && d.conversation.discord.enabled ? 'Discord gateway connected' : 'Discord gateway disabled');
            })
            .catch(function (e) { toast(e.message, true); });
        };
      }
    };
  }

  // Schedule editor as a modal, opened from the composer "+" menu. It edits the
  // same per-conversation schedule the side panel used to host inline.
  function cwScheduleModal(conv) {
    var sched = conv.schedule || { every: '', goal: '', enabled: false };
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13px">Schedule this chat</span><span style="flex:1"></span><button class="btn ghost" id="cwScCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        '<label>Run every (e.g. 30m, 1h)</label><input type="text" id="cwScEvery" value="' + esc(sched.every || '') + '" placeholder="1h">' +
        '<label>Prompt to inject on schedule</label><textarea id="cwScGoal" rows="3" placeholder="Check the build and post a status update.">' + esc(sched.goal || '') + '</textarea>' +
        '<div class="cw-check"><input type="checkbox" id="cwScOn"' + (sched.enabled ? ' checked' : '') + '> <span>Enabled</span></div>' +
        (sched.lastRunAt ? '<div style="font-size:11px;color:var(--faint);margin-top:6px">Last run: ' + esc(shortDate(sched.lastRunAt)) + '</div>' : '') +
      '</div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwScSave">Save schedule</button></div></div>';
    document.body.appendChild(modal);
    modal.querySelector('#cwScCancel').onclick = function () { modal.remove(); };
    modal.querySelector('#cwScSave').onclick = function () {
      var body = { schedule: { every: $('cwScEvery').value, goal: $('cwScGoal').value, enabled: $('cwScOn').checked } };
      api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (d) {
          var cw = cwEnsure();
          cw.convs = cw.convs.map(function (c) { return c.id === d.conversation.id ? d.conversation : c; });
          modal.remove(); cwRenderChat(); cwRenderRail();
          toast(d.conversation.schedule && d.conversation.schedule.enabled ? 'Schedule saved' : 'Schedule disabled');
        })
        .catch(function (e) { toast(e.message, true); });
    };
    setTimeout(function () { var el = modal.querySelector('#cwScEvery'); if (el) el.focus(); }, 0);
  }


  function cwWidgetIcon(w) {
    var byKind = { stats: 'bolt', list: 'check', progress: 'target', links: 'globe', text: 'file' };
    return cwIcon(w && w.icon ? w.icon : byKind[(w && w.kind) || 'text'] || 'bolt');
  }

  function cwWidgetSummary(w) {
    var d = (w && w.data) || {};
    if (w.kind === 'stats') { var first = (d.items || [])[0]; return first ? first.label + ': ' + first.value + ((d.items || []).length > 1 ? ' +' + ((d.items || []).length - 1) : '') : 'no stats yet'; }
    if (w.kind === 'list') { var items = d.items || []; var done = items.filter(function (i) { return i.done; }).length; return items.length ? done + '/' + items.length + ' done' : 'empty list'; }
    if (w.kind === 'progress') return (Math.max(0, Math.min(100, Number(d.value) || 0))) + '%' + (d.label ? ' · ' + d.label : '');
    if (w.kind === 'links') { var links = d.items || []; return links.length + ' link' + (links.length === 1 ? '' : 's'); }
    var text = String(d.text || '');
    return text.length > 60 ? text.slice(0, 60) + '…' : (text || 'empty');
  }

  function cwWidgetBodyHtml(w) {
    return cwWidgetCardBodyHtml(w);
  }

  function cwWidgetModal(id) {
    var cw = cwEnsure();
    var widget = null;
    (cw.widgets || []).forEach(function (w) { if (w.id === id) widget = w; });
    if (!widget) { toast('Widget not found', true); return; }
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label',widget.title);
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13px">' + esc(widget.title) + '</span><span style="flex:1"></span><button class="btn ghost" id="cwWgClose">Close</button></div>' +
      '<div class="cw-body">' + cwWidgetBodyHtml(widget) +
        '<div class="cw-note">Updated ' + esc(shortDate(widget.updatedAt || widget.createdAt)) + (widget.createdByAgentId ? ' by ' + esc((cwAgentById(widget.createdByAgentId) || {}).name || 'a teammate') : '') + '. Teammates refresh this with widget_manage.</div>' +
      '</div>' +
      '<div class="cw-foot"><button class="btn red" id="cwWgDel">Delete widget</button><span style="flex:1"></span><button class="btn ghost" id="cwWgDone">Done</button></div></div>';
    document.body.appendChild(modal);
    var closeDialog = cwBindDialog(modal, '#cwWgClose');
    modal.querySelector('#cwWgClose').onclick = closeDialog;
    modal.querySelector('#cwWgDone').onclick = closeDialog;
    modal.querySelector('#cwWgDel').onclick = function () {
      if (!confirm('Delete widget "' + widget.title + '"?')) return;
      api('/api/cowork/widgets/' + encodeURIComponent(widget.id), { method: 'DELETE' })
        .then(function () { closeDialog(); cw.widgets = (cw.widgets || []).filter(function (w) { return w.id !== widget.id; }); cwRenderRail(); toast('Widget deleted'); })
        .catch(function (e) { toast(e.message, true); });
    };
  }

  function cwParseWidgetText(kind, text) {
    var lines = String(text || '').split('\n');
    if (kind === 'stats') return { items: lines.map(function (line) { var parts = line.split(/[:|]/); return { label: (parts[0] || '').trim(), value: (parts.slice(1).join(':') || '').trim() }; }).filter(function (item) { return item.label; }) };
    if (kind === 'list') return { items: lines.map(function (line) { var done = /^\s*(?:\[x\]|x\s+|✓\s*)/i.test(line); return { text: line.replace(/^\s*(?:\[x\]|x\s+|✓\s*)/i, '').trim(), done: done }; }).filter(function (item) { return item.text; }) };
    if (kind === 'progress') { var parts = String(text || '').split('|'); var value = parseInt(parts[parts.length - 1], 10); if (!isFinite(value)) value = parseInt(parts[0], 10); return { label: parts.length > 1 ? parts[0].trim() : 'Progress', value: isFinite(value) ? value : 0 }; }
    if (kind === 'links') return { items: lines.map(function (line) { var parts = line.split('|'); return parts.length > 1 ? { label: parts[0].trim(), url: parts.slice(1).join('|').trim() } : { label: line.trim(), url: line.trim() }; }).filter(function (item) { return item.label && /^https?:\/\//i.test(item.url); }) };
    return { text: String(text || '') };
  }

  function cwNewWidgetModal(conv) {
    cwBeginWidgetRequest('create');
  }

  function cwJoinChildPath(root, rel) {
    var r = String(root || '').trim();
    var c = String(rel || '').trim().replace(/^[/\\]+|[/\\]+$/g, '');
    if (!c) return r;
    var isWin = r.indexOf('\\') >= 0 || /^[a-zA-Z]:/.test(r);
    if (isWin) return r.replace(/[/\\]+$/, '') + '\\' + c.replace(/\//g, '\\');
    return (r === '/' ? '' : r.replace(/\/+$/, '')) + '/' + c.replace(/\\/g, '/');
  }
  function cwPathKey(raw) {
    return String(raw || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }
  function cwFolderModal(conv) {
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Tag a project or file');
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13.5px">Tag project, folder, or file</span><span style="flex:1"></span><button type="button" class="btn ghost" id="cwFdCancel">Close</button></div>' +
      '<div class="cw-body">' +
        '<div id="cwFdTabs" style="display:flex;gap:6px;margin-bottom:8px" hidden>' +
          '<button type="button" class="cw-fd-btn" id="cwFdTabOnline">Online folders</button>' +
          '<button type="button" class="cw-fd-btn" id="cwFdTabLocal">Local PC folders</button>' +
        '</div>' +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
          '<input type="search" id="cwFdSearch" placeholder="Filter projects or files…" aria-label="Filter projects or files" style="flex:1;margin:0">' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">' +
          '<div class="meta" id="cwFdCrumb" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Added projects</div>' +
          '<div style="display:flex;gap:6px;flex:none">' +
            '<button type="button" class="cw-fd-btn" id="cwFdBack" hidden>Back</button>' +
            '<button type="button" class="cw-fd-btn is-primary" id="cwFdTagCurrent" hidden>Tag this folder</button>' +
          '</div>' +
        '</div>' +
        '<div id="cwFdList" style="max-height:320px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:var(--card2)"></div>' +
        '<div class="cw-note">Only added projects and the folders or files inside them can be tagged for this conversation.</div>' +
      '</div></div>';
    document.body.appendChild(modal);
    var closeDialog = typeof cwBindDialog === 'function' ? cwBindDialog(modal, '#cwFdSearch') : function () { modal.remove(); };
    modal.querySelector('#cwFdCancel').onclick = closeDialog;
    var state = { projects: [], source: 'online', project: null, rel: '', entries: [], loading: true, error: '', query: '' };
    function taggedSet() {
      var s = Object.create(null);
      (cwEnsure().folders || []).forEach(function (f) { if (f && f.path) s[cwPathKey(f.path)] = true; });
      return s;
    }
    function tagPath(targetPath) {
      if (!targetPath) return;
      api('/api/cowork/conversations/' + encodeURIComponent(conv.id) + '/folders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: targetPath }),
      }).then(function (d) {
        if (cwEnsure().active === conv.id && d && d.folder) {
          cwEnsure().folders = (cwEnsure().folders || []).filter(function (folder) { return folder.id !== d.folder.id; }).concat([d.folder]);
          cwRenderFolders();
          cwRenderInfo();
        }
        toast('Tagged: ' + ((d && d.folder && d.folder.label) || targetPath));
        render();
      }).catch(function (e) { toast((e && e.message) || 'Could not tag item.', true); });
    }
    function openDir(proj, rel) {
      state.project = proj;
      state.rel = String(rel || '').replace(/^\/+|\/+$/g, '');
      state.loading = true;
      state.error = '';
      state.entries = [];
      state.query = '';
      var searchEl = modal.querySelector('#cwFdSearch');
      if (searchEl) searchEl.value = '';
      render();
      api('/api/mobile/files?root=' + encodeURIComponent(proj.path) + '&path=' + encodeURIComponent(state.rel))
        .then(function (d) {
          if (state.project !== proj) return;
          state.loading = false;
          state.entries = Array.isArray(d && d.entries) ? d.entries.slice() : [];
          state.entries.sort(function (a, b) {
            if (Boolean(b.directory) !== Boolean(a.directory)) return b.directory ? 1 : -1;
            return String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase());
          });
          render();
        })
        .catch(function (e) {
          if (state.project !== proj) return;
          state.loading = false;
          state.error = (e && e.message) || 'Could not list folder contents.';
          render();
        });
    }
    function render() {
      var listEl = modal.querySelector('#cwFdList');
      var crumbEl = modal.querySelector('#cwFdCrumb');
      var backEl = modal.querySelector('#cwFdBack');
      var tagCurEl = modal.querySelector('#cwFdTagCurrent');
      var tabsEl = modal.querySelector('#cwFdTabs');
      var tabOnline = modal.querySelector('#cwFdTabOnline');
      var tabLocal = modal.querySelector('#cwFdTabLocal');
      var tagged = taggedSet();
      var hasLocal = state.projects.some(function (p) { return Boolean(p && p.localPc); });
      var hasOnline = state.projects.some(function (p) { return p && !p.localPc; });
      if (tabsEl) tabsEl.hidden = Boolean(state.project) || !hasLocal;
      if (tabOnline && tabLocal) {
        tabOnline.className = 'cw-fd-btn' + (state.source === 'online' ? ' is-primary' : '');
        tabLocal.className = 'cw-fd-btn' + (state.source === 'local' ? ' is-primary' : '');
      }
      if (backEl) backEl.hidden = !state.project;
      if (tagCurEl) {
        if (state.project) {
          var curFull = cwJoinChildPath(state.project.path, state.rel);
          var curTagged = Boolean(tagged[cwPathKey(curFull)]);
          tagCurEl.hidden = false;
          tagCurEl.disabled = curTagged;
          tagCurEl.textContent = curTagged ? 'Tagged' : 'Tag this folder';
        } else {
          tagCurEl.hidden = true;
        }
      }
      var q = String(state.query || '').trim().toLowerCase();
      if (!state.project) {
        crumbEl.textContent = hasLocal ? (state.source === 'local' ? 'Local PC projects' : 'Online projects') : 'Added projects';
        if (state.loading) { listEl.innerHTML = '<div class="meta" style="padding:12px">Loading added projects…</div>'; return; }
        if (state.error) { listEl.innerHTML = '<div class="meta" style="padding:12px;color:var(--err)">' + esc(state.error) + '</div>'; return; }
        var filtered = state.projects.filter(function (p) {
          if (hasLocal && hasOnline) {
            if (state.source === 'local' && !p.localPc) return false;
            if (state.source === 'online' && p.localPc) return false;
          } else if (hasLocal && state.source === 'online' && p.localPc) {
            return false;
          } else if (hasLocal && state.source === 'local' && !p.localPc) {
            return false;
          }
          if (!q) return true;
          return String(p.name || '').toLowerCase().indexOf(q) >= 0 || String(p.path || '').toLowerCase().indexOf(q) >= 0;
        });
        if (!filtered.length) {
          listEl.innerHTML = '<div class="meta" style="padding:14px">No added projects here yet. Add a project first to tag it or browse its files.</div>';
          return;
        }
        listEl.innerHTML = filtered.map(function (p, idx) {
          var isTagged = Boolean(tagged[cwPathKey(p.path)]);
          return '<div class="frow" style="justify-content:space-between;gap:8px;padding:8px 10px">' +
            '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;cursor:pointer" data-fd-open="' + idx + '">' +
              '<span class="ico">' + cwIcon('folder') + '</span>' +
              '<span style="min-width:0"><strong style="display:block;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name || p.path) + '</strong><small style="display:block;font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.deviceName ? (p.deviceName + ' · ' + p.path) : p.path) + '</small></span>' +
            '</div>' +
            '<div style="display:flex;gap:6px;flex:none">' +
              '<button type="button" class="cw-fd-btn" data-fd-open="' + idx + '">Open</button>' +
              '<button type="button" class="cw-fd-btn' + (isTagged ? '' : ' is-primary') + '" data-fd-tag="' + idx + '"' + (isTagged ? ' disabled' : '') + '>' + (isTagged ? 'Tagged' : 'Tag') + '</button>' +
            '</div>' +
          '</div>';
        }).join('');
        listEl.querySelectorAll('[data-fd-open]').forEach(function (el) {
          el.onclick = function () { var proj = filtered[Number(el.getAttribute('data-fd-open'))]; if (proj) openDir(proj, ''); };
        });
        listEl.querySelectorAll('[data-fd-tag]').forEach(function (el) {
          el.onclick = function () { var proj = filtered[Number(el.getAttribute('data-fd-tag'))]; if (proj) tagPath(proj.path); };
        });
        return;
      }
      crumbEl.textContent = state.project.name + (state.rel ? ' / ' + state.rel : '');
      if (state.loading) { listEl.innerHTML = '<div class="meta" style="padding:12px">Loading files…</div>'; return; }
      if (state.error) { listEl.innerHTML = '<div class="meta" style="padding:12px;color:var(--err)">' + esc(state.error) + '</div>'; return; }
      var entries = state.entries.filter(function (e) {
        return !q || String(e.name || '').toLowerCase().indexOf(q) >= 0;
      });
      if (!entries.length) {
        listEl.innerHTML = '<div class="meta" style="padding:14px">No matching folders or files inside this folder.</div>';
        return;
      }
      listEl.innerHTML = entries.map(function (entry, idx) {
        var fullPath = cwJoinChildPath(state.project.path, entry.path || (state.rel ? state.rel + '/' + entry.name : entry.name));
        var isTagged = Boolean(tagged[cwPathKey(fullPath)]);
        return '<div class="frow" style="justify-content:space-between;gap:8px;padding:7px 10px">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;' + (entry.directory ? 'cursor:pointer' : '') + '"' + (entry.directory ? ' data-fd-sub="' + idx + '"' : '') + '>' +
            '<span class="ico">' + cwIcon(entry.directory ? 'folder' : 'file') + '</span>' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px">' + esc(entry.name) + '</span>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex:none">' +
            (entry.directory ? '<button type="button" class="cw-fd-btn" data-fd-sub="' + idx + '">Open</button>' : '') +
            '<button type="button" class="cw-fd-btn' + (isTagged ? '' : ' is-primary') + '" data-fd-tag-entry="' + idx + '"' + (isTagged ? ' disabled' : '') + '>' + (isTagged ? 'Tagged' : 'Tag') + '</button>' +
          '</div>' +
        '</div>';
      }).join('');
      listEl.querySelectorAll('[data-fd-sub]').forEach(function (el) {
        el.onclick = function () {
          var item = entries[Number(el.getAttribute('data-fd-sub'))];
          if (item && item.directory) openDir(state.project, item.path || (state.rel ? state.rel + '/' + item.name : item.name));
        };
      });
      listEl.querySelectorAll('[data-fd-tag-entry]').forEach(function (el) {
        el.onclick = function () {
          var item = entries[Number(el.getAttribute('data-fd-tag-entry'))];
          if (!item) return;
          var fullPath = cwJoinChildPath(state.project.path, item.path || (state.rel ? state.rel + '/' + item.name : item.name));
          tagPath(fullPath);
        };
      });
    }
    modal.querySelector('#cwFdTabOnline').onclick = function () { state.source = 'online'; render(); };
    modal.querySelector('#cwFdTabLocal').onclick = function () { state.source = 'local'; render(); };
    modal.querySelector('#cwFdSearch').oninput = function (e) { state.query = e.target.value || ''; render(); };
    modal.querySelector('#cwFdBack').onclick = function () {
      if (!state.project) return;
      if (!state.rel) { state.project = null; state.entries = []; render(); }
      else {
        var parentRel = state.rel.indexOf('/') >= 0 ? state.rel.slice(0, state.rel.lastIndexOf('/')) : '';
        openDir(state.project, parentRel);
      }
    };
    modal.querySelector('#cwFdTagCurrent').onclick = function () {
      if (!state.project) return;
      tagPath(cwJoinChildPath(state.project.path, state.rel));
    };
    render();
    api('/api/projects').then(function (d) {
      state.loading = false;
      state.projects = Array.isArray(d && d.projects) ? d.projects : [];
      var hasOnline = state.projects.some(function (p) { return p && !p.localPc; });
      var hasLocal = state.projects.some(function (p) { return Boolean(p && p.localPc); });
      if (!hasOnline && hasLocal) state.source = 'local';
      render();
    }).catch(function (e) {
      state.loading = false;
      state.error = (e && e.message) || 'Could not load projects.';
      render();
    });
  }

  /** One line describing what a worker is doing right now, as plainly as possible. */
  function cwTreeStatusLabel(node) {
    if (node.status === 'running') return 'working…';
    if (node.status === 'starting') return 'starting…';
    if (node.status === 'blocked') return 'blocked' + (node.statusReason ? ': ' + String(node.statusReason).slice(0, 60) : '');
    if (node.status === 'failed') return 'failed' + (node.statusReason ? ': ' + String(node.statusReason).slice(0, 60) : '');
    if (node.status === 'completed') return 'done ✓';
    return node.status;
  }

  /**
   * The live execution tree: who each teammate spawned, what every worker
   * costs against its grant, and whether the evidence gate accepted it.
   * Rendered under its mission card (or as ad-hoc workers when unscoped).
   */
  function cwSubAgentTreeHtml(conv, missionId) {
    var cw = cwEnsure();
    var tree = cw.subAgents;
    if (!tree || !tree.nodes || !tree.nodes.length) return '';
    var roots = tree.nodes.filter(function (node) { return (node.missionId || null) === (missionId || null); });
    if (!roots.length) return '';
    function subtreeSpend(node) {
      return (node.children || []).reduce(function (sum, child) { return sum + subtreeSpend(child); }, node.spend ? node.spend.costUsd : 0);
    }
    function nodeHtml(node) {
      var granted = node.grantedBudget && node.grantedBudget.maxCostUsd;
      var pct = granted ? Math.min(100, Math.round(((node.spend ? node.spend.costUsd : 0) / granted) * 100)) : null;
      var evidence = node.evidence
        ? '<span class="cw-tevidence ' + (node.evidence.accepted ? 'ok' : 'bad') + '" title="Evidence gate: ' + node.evidence.passed + ' of ' + node.evidence.total + ' record(s) passed">' + (node.evidence.accepted ? 'verified ' : 'rejected ') + node.evidence.passed + '/' + node.evidence.total + '</span>'
        : '';
      return '<div class="cw-tnode ' + esc(node.status) + '" title="' + esc(node.objective) + '">' +
        '<div class="cw-trow">' +
          '<span class="cw-tdot"></span>' +
          '<span class="cw-tname">' + esc(node.role) + '</span>' +
          '<span class="cw-tstatus">' + esc(cwTreeStatusLabel(node)) + '</span>' +
          evidence +
          (pct !== null ? '<span class="cw-tbar" title="' + pct + '% of the grant spent"><i style="width:' + pct + '%"></i></span>' : '') +
          '<span class="cw-tspend">$' + Number(node.spend ? node.spend.costUsd : 0).toFixed(2) + (granted ? ' / $' + Number(granted).toFixed(2) : '') + '</span>' +
        '</div>' +
        ((node.children && node.children.length) ? '<div class="cw-tchildren">' + node.children.map(nodeHtml).join('') + '</div>' : '') +
      '</div>';
    }
    var byParent = {};
    roots.forEach(function (node) { (byParent[node.parentAgentId] = byParent[node.parentAgentId] || []).push(node); });
    return Object.keys(byParent).map(function (parentId) {
      var parent = cwAgentById(parentId);
      var subs = byParent[parentId];
      var spent = subs.reduce(function (sum, node) { return sum + subtreeSpend(node); }, 0);
      return '<div class="cw-troot"><span class="cw-tdot"></span>' + esc(parent ? '@' + parent.name : 'worker') + ' spawned ' + subs.length + ' worker' + (subs.length === 1 ? '' : 's') + ' · $' + spent.toFixed(2) + '</div>' + subs.map(nodeHtml).join('');
    }).join('');
  }

  function cwMissionsHtml(conv) {
    var cw = cwEnsure();
    var missions = (cw.missions || []).filter(function (m) { return m.conversationId === conv.id; });
    var rows = missions.map(function (m) {
      var statusChip = m.status === 'running' ? '<span class="chip ok">running</span>'
        : m.status === 'blocked' ? '<span class="chip" style="color:var(--evidence)">needs input</span>'
        : m.status === 'paused' ? '<span class="chip">paused</span>'
        : m.status === 'done' ? '<span class="chip ok">done</span>'
        : m.status === 'failed' ? '<span class="chip bad">failed</span>'
        : '<span class="chip">cancelled</span>';
      var agent = cwAgentById(m.agentId);
      var tree = cwSubAgentTreeHtml(conv, m.id);
      var criteriaHtml = Array.isArray(m.criteria) && m.criteria.length
        ? '<div class="cw-mcriteria">' + m.criteria.map(function (c, i) {
            var met = Array.isArray(m.criteriaMet) && m.criteriaMet[i] === true;
            return '<div class="' + (met ? 'met' : '') + '">' + (met ? '✓ ' : '○ ') + esc(c) + '</div>';
          }).join('') + '</div>'
        : '';
      var actions = '';
      if (m.status === 'running') actions += '<button class="btn ghost" data-pausemission="' + esc(m.id) + '">Pause</button>';
      if (m.status === 'paused' || m.status === 'blocked') actions += '<button class="btn ghost" data-resumemission="' + esc(m.id) + '">Resume</button>';
      if (m.status === 'running' || m.status === 'paused' || m.status === 'blocked') actions += '<button class="btn ghost" data-cancelmission="' + esc(m.id) + '">Cancel</button>';
      if (m.status === 'failed' && m.stoppedForBudget) actions += '<button class="btn ghost" data-raisemission="' + esc(m.id) + '">Add $5 and resume</button>';
      return '<div class="cw-mission" data-mission="' + esc(m.id) + '">' +
        '<div class="t">' + esc(m.goal) + '</div>' +
        '<div class="d">' + statusChip + ' <span class="tg">' + (agent ? '@' + esc(agent.name) : '') + ' · session ' + m.turns + '/' + m.maxTurns + '</span>' +
        (m.budgetSpentUsd === undefined ? '' : ' <span class="tg">· $' + Number(m.budgetSpentUsd).toFixed(2) + (m.budget ? ' of $' + Number(m.budget.maxCostUsd).toFixed(2) : '') + ' spent</span>') +
        '</div>' +
        criteriaHtml +
        (m.progress ? '<div class="p">' + esc(m.progress.slice(0, 220)) + '</div>' : '') +
        (m.result ? '<div class="p ok">' + esc(m.result.slice(0, 300)) + '</div>' : '') +
        (m.blockers ? '<div class="p warn">' + esc(m.blockers.slice(0, 220)) + '</div>' : '') +
        (tree ? '<div class="cw-tree"><div class="cw-tree-title">' + cwIcon('target') + 'Worker tree</div>' + tree + '</div>' : '') +
        (actions ? '<div class="cw-mactions">' + actions + '</div>' : '') +
        '</div>';
    }).join('');
    // Workers spawned outside any mission still render — as their own card.
    var adhoc = cwSubAgentTreeHtml(conv, null);
    return '<h4>MISSIONS</h4>' +
      (rows ? rows : '<div class="cw-empty-note">No missions yet. Give a teammate a goal and it works autonomously in sessions until done, blocked, or out of budget.</div>') +
      (adhoc ? '<div class="cw-mission"><div class="cw-tree" style="border-top:0;margin-top:0;padding-top:0"><div class="cw-tree-title">' + cwIcon('target') + 'Workers</div>' + adhoc + '</div></div>' : '') +
      '<button class="btn ghost" id="cwNewMission" style="width:100%;margin-bottom:12px">New mission</button>';
  }

  function cwBindMissions(el, conv) {
    var btn = el.querySelector('#cwNewMission');
    if (btn) btn.onclick = function () { cwMissionModal(conv); };
    el.querySelectorAll('[data-pausemission]').forEach(function (b) {
      b.onclick = function () { cwMissionAction(b.getAttribute('data-pausemission'), 'pause'); };
    });
    el.querySelectorAll('[data-resumemission]').forEach(function (b) {
      b.onclick = function () { cwMissionAction(b.getAttribute('data-resumemission'), 'resume'); };
    });
    el.querySelectorAll('[data-cancelmission]').forEach(function (b) {
      b.onclick = function () {
        if (!confirm('Cancel this mission? Its progress is kept in the transcript.')) return;
        cwMissionAction(b.getAttribute('data-cancelmission'), 'cancel');
      };
    });
    el.querySelectorAll('[data-raisemission]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-raisemission');
        var mission = null;
        (cwEnsure().missions || []).forEach(function (m) { if (m.id === id) mission = m; });
        var from = Math.max(Number(mission && mission.budget ? mission.budget.maxCostUsd : 0) || 0, Number(mission && mission.budgetSpentUsd) || 0);
        cwMissionAction(id, 'budget', { budgetUsd: Math.round((from + 5) * 100) / 100 });
      };
    });
  }

  function cwMissionModal(conv) {
    var members = cwConvMembers(conv);
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13px">New autonomous mission</span><span style="flex:1"></span><button class="btn ghost" id="cwMmCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        (conv.kind === 'group'
          ? '<div class="cw-2col"><div><label>Assigned teammate</label><select id="cwMmAgent">' + members.map(function (m) { return '<option value="' + esc(m.id) + '">@' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
            '<div><label>Session budget</label><input type="text" id="cwMmTurns" value="12"></div></div>'
          : '<div class="cw-2col"><div><label>Assigned teammate</label><input type="text" value="' + esc(members[0] ? members[0].name : '') + '" disabled></div>' +
            '<div><label>Session budget</label><input type="text" id="cwMmTurns" value="12"></div></div>') +
        '<label>Mission goal — what done looks like</label><textarea id="cwMmGoal" rows="3" placeholder="Build a landing page in my workspace for the coffee brand. Verify it renders."></textarea>' +
        '<label>Acceptance criteria — one per line</label><textarea id="cwMmCriteria" rows="4" placeholder="index.html exists and opens&#10;All links work&#10;A screenshot was reviewed"></textarea>' +
        '<label>Spend budget in USD — optional</label><input type="text" id="cwMmCost" placeholder="5 — blank shares this chat\'s delegation budget">' +
        '<div class="cw-note">The teammate works in autonomous sessions (in its virtual computer, or on your machine per its permissions), posts progress here after each session, and stops when done, blocked (reply in this chat to unblock it), or out of budget. The spend budget covers its own model calls and any engineering it delegates; it is enforced, not advisory.</div>' +
      '</div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwMmSave">Start mission</button></div></div>';
    document.body.appendChild(modal);
    modal.querySelector('#cwMmCancel').onclick = function () { modal.remove(); };
    modal.querySelector('#cwMmSave').onclick = function () {
      var criteria = $('cwMmCriteria').value.split('\n').map(function (c) { return c.trim(); }).filter(Boolean);
      var body = { goal: $('cwMmGoal').value, criteria: criteria, maxTurns: Number($('cwMmTurns').value) || 12 };
      var spend = Number(String($('cwMmCost').value || '').replace(/[^0-9.]/g, ''));
      if (spend > 0) body.budgetUsd = spend;
      if (conv.kind === 'group') body.agentId = $('cwMmAgent').value;
      api('/api/cowork/conversations/' + encodeURIComponent(conv.id) + '/missions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (d) {
          modal.remove();
          cwEnsure().missions = (cwEnsure().missions || []).filter(function (mission) { return mission.id !== d.mission.id; }).concat([d.mission]);
          toast('Mission started — progress will appear in this chat');
          cwRenderInfo();
          cwRenderChat();
        })
        .catch(function (e) { toast(e.message, true); });
    };
    setTimeout(function () { var g = modal.querySelector('#cwMmGoal'); if (g) g.focus(); }, 0);
  }

  function cwProfileHeading(iconName, title) {
    return '<h4 class="cw-profile-heading">' + cwIcon(iconName) + '<span>' + esc(title) + '</span></h4>';
  }
  function cwProfileDescription(text) {
    var paragraphs = String(text || '').split(/\n\s*\n/).map(function (p) { return p.replace(/^\s*#{1,6}\s+.*$/gm, '').trim(); });
    var description = (paragraphs.find(function (p) { return p; }) || '').replace(/\*\*|\x60/g, '').replace(/^>\s*/gm, '').replace(/\s+/g, ' ').trim();
    if (description.length <= 200) return description;
    var end = description.lastIndexOf(' ', 200);
    return description.slice(0, end > 120 ? end : 200) + '…';
  }
  function cwProfileInstructionsHtml(text) {
    // Instructions are profile content, not executable markup or embeds.
    return esc(text || '').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').split('\n').map(function (line) {
      var heading = /^\s*#{1,6}\s+(.+)$/.exec(line);
      return heading ? '<h5>' + heading[1] + '</h5>' : line;
    }).join('\n');
  }
  function cwRenderInfo() {
    var cw = cwEnsure();
    var conv = cwActiveConv();
    var el = $('cwInfo');
    if (!el) { cwRenderComputerActivity(); return; }
    var profilePanel=$('cwInfoPanel'),profileScroll=profilePanel?profilePanel.scrollTop:0,focusedTool=document.activeElement&&typeof document.activeElement.getAttribute==='function'?document.activeElement.getAttribute('data-profile-tool'):null;
    if (!conv) { el.innerHTML = ''; return; }
    var members = cwConvMembers(conv);
    if (conv.kind === 'dm') {
      cwApplyCharacterTheme();
      var a = members[0];
      if (!a) { el.innerHTML = ''; return; }
      el.innerHTML =
        '<div class="cw-profile">' +
          '<div class="cw-profile-hero"><div class="cw-profile-portrait">' + cwAva(a, 112) + '</div><div class="cw-profile-identity">' +
            '<h2 class="cw-profile-name">' + esc(a.name) + '</h2>' +
            (a.tagline ? '<div class="cw-profile-tagline">' + esc(a.tagline) + '</div>' : '') +
            (a.chiefOfStaff ? '<span class="chip" title="Chief of staff">' + cwIcon('crown') + ' Chief of staff</span>' : '') +
            '<div class="cw-profile-presence">' + cwCharacterStatusHtml(a, false) + '</div></div></div>' +
          '<button class="btn ghost cw-profile-edit" id="cwEditAgent">' + cwIcon('edit') + '<span>Edit profile</span><span class="cw-profile-chevron">' + cwIcon('chevron') + '</span></button>' +
          cwProfileAppsHtml(a) +
          cwComputerHtml(a, true) +
          '<section class="cw-profile-section">' + cwProfileHeading('sliders', 'Configuration') + '<dl class="cw-profile-details">' +
            '<dt>' + cwIcon('cpu') + 'Model</dt><dd>' + esc(a.model || 'Default model') + (a.provider ? '<span class="cw-profile-provider">' + esc(a.provider) + '</span>' : '') + '</dd>' +
            (a.effort ? '<dt>' + cwIcon('bolt') + 'Reasoning</dt><dd>' + esc(a.effort) + '</dd>' : '') + '</dl>' +
            ((a.allowShell || a.allowWrites || a.allowConfig) ? '<div class="cw-profile-tags" aria-label="Permissions">' +
              (a.allowShell ? '<span class="chip">' + cwIcon('terminal') + 'Shell</span>' : '') +
              (a.allowWrites ? '<span class="chip">' + cwIcon('file') + 'File writes</span>' : '') +
              (a.allowConfig ? '<span class="chip">' + cwIcon('plug') + 'Tool setup</span>' : '') + '</div>' : '') + '</section>' +
          '<section class="cw-profile-section">' + cwProfileHeading('bolt', 'Skills') +
            (a.skills && a.skills.length ? '<div class="cw-profile-skills">' + a.skills.map(function (skill) { return '<span class="cw-profile-skill">' + esc(skill) + '</span>'; }).join('') + '</div>' : '<div class="cw-profile-empty">No skills assigned</div>') + '</section>' +
          '<section class="cw-profile-section">' + cwProfileHeading('memory', 'Memory') + '<div class="cw-profile-memory"><strong>' + ((cw.memoryCounts || {})[a.id] || 0) + '</strong><span>facts saved</span><button class="btn ghost" id="cwMemClear" title="Clear saved memory">' + cwIcon('trash') + 'Clear</button></div></section>' +
          '<section class="cw-profile-section">' + cwProfileHeading('user', 'About') + '<p class="cw-profile-description">' + esc(cwProfileDescription(a.systemPrompt)) + '</p><details class="cw-profile-instructions"><summary><span>Personality &amp; instructions</span>' + cwIcon('chevron') + '</summary><div class="cw-profile-copy">' + cwProfileInstructionsHtml(a.systemPrompt) + '</div></details></section>' +
          '<div class="cw-profile-footer"><button class="btn ghost" id="cwDelAgent">' + cwIcon('trash') + 'Delete teammate</button></div></div>';
      cwBindComputers(el);
      cwBindProfileTools(a);
      if(profilePanel)profilePanel.scrollTop=profileScroll;
      if(focusedTool){var previousTool=Array.from(el.querySelectorAll('[data-profile-tool]')).find(function(button){return button.getAttribute('data-profile-tool')===focusedTool;});if(previousTool)previousTool.focus({preventScroll:true});}
      $('cwMemClear').onclick = function () {
        if (!confirm('Erase everything ' + a.name + ' has remembered across conversations?')) return;
        api('/api/cowork/agents/' + encodeURIComponent(a.id) + '/memory', { method: 'DELETE' }).then(function () {
          cw.memoryCounts[a.id] = 0;
          cwRenderInfo();
          toast('Memory cleared');
        }).catch(function (e) { toast(e.message, true); });
      };
      $('cwEditAgent').onclick = function () { cwAgentModal(a); };
      $('cwAgentApps').onclick = function () { cwOpenConnections(a.id); };
      $('cwDelAgent').onclick = function () {
        if (!confirm('Delete ' + a.name + '? Their DM and profile are removed.')) return;
        api('/api/cowork/agents/' + encodeURIComponent(a.id), { method: 'DELETE' }).then(function () {
          cw.active = null; cw.msgs = []; cwLoad(true);
        }).catch(function (e) { toast(e.message, true); });
      };
      return;
    }
    // Group panel
    el.innerHTML =
      '<h4>MEMBERS</h4>' +
      '<div class="cw-card">' + members.map(function (m) {
        return '<div class="cw-mrow">' + cwAva(m, 40) + '<span class="nm">@' + esc(m.name) + ' <span class="tg">' + esc(m.tagline || '') + '</span></span>' +
          '<button class="crown' + (conv.chiefId === m.id ? ' on' : '') + '" data-chief="' + esc(m.id) + '" title="Make chief of staff">' + cwIcon('crown') + '</button>' +
          '<button data-remove="' + esc(m.id) + '" title="Remove from group">' + cwIcon('close') + '</button></div>';
      }).join('') +
      '<button class="btn ghost" id="cwAddMember" style="width:100%;margin-top:6px">Add member</button></div>' +
      members.map(function (member) { return cwComputerHtml(member, false); }).join('') +
      '<div class="cw-actions"><button class="btn red" id="cwDelConv">Delete chat</button></div>';
    el.querySelectorAll('[data-chief]').forEach(function (b) {
      b.onclick = function () {
        api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chiefId: b.getAttribute('data-chief') }) })
          .then(function (d) { cw.convs = cw.convs.map(function (c) { return c.id === d.conversation.id ? d.conversation : c; }); cwRenderChat(); cwRenderRail(); toast((cwAgentById(d.conversation.chiefId) || {}).name + ' is now chief of staff'); })
          .catch(function (e) { toast(e.message, true); });
      };
    });
    el.querySelectorAll('[data-remove]').forEach(function (b) {
      b.onclick = function () {
        var next = conv.memberIds.filter(function (id) { return id !== b.getAttribute('data-remove'); });
        api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memberIds: next }) })
          .then(function (d) { cw.convs = cw.convs.map(function (c) { return c.id === d.conversation.id ? d.conversation : c; }); cwRenderChat(); cwRenderRail(); })
          .catch(function (e) { toast(e.message, true); });
      };
    });
    $('cwAddMember').onclick = function () {
      cwAddMemberModal(conv);
    };
    cwBindComputers(el);
    $('cwDelConv').onclick = function () {
      if (!confirm('Delete this chat and its whole transcript?')) return;
      cwDeleteSession(conv.id).catch(function (e) { toast(e.message, true); });
    };
  }

  // Machine-readable failure reasons from the desktop service, each with the
  // operator action that clears it. Mirrors classifyUnavailable() in
  // src/cowork/computer.ts — keep both in sync when adding a code.
  var CW_COMPUTER_REASONS = {
    operation_not_supported: 'The desktop broker rejected this operation. Redeploy the broker so it runs the same build as this app.',
    runtime_not_installed: 'No container runtime is available. Install Docker on the server and restart the Gitu service.',
    browser_missing: 'The desktop image ships no Chromium. Rebuild the desktop image with a browser included.',
    display_start_failed: 'The display server (Xvfb/X11/VNC) did not start. Check the desktop image and its published ports.',
    timeout: 'The desktop did not answer in time. Retry, then check the broker logs.',
    unknown: 'The desktop service reported an unrecognised failure. Check the broker logs for the full error.'
  };

  function cwComputerReasonHtml(computer) {
    if (!computer || !computer.reason) return '';
    var code = String(computer.reason);
    var hint = CW_COMPUTER_REASONS[code] || 'The desktop service reported an unrecognised failure. Check the broker logs.';
    return '<p class="cw-computer-reason"><span class="cw-reason-code">' + esc(code) + '</span> ' + esc(hint) + '</p>';
  }

  function cwFindComputer(agentId) {
    return (cwEnsure().computers || []).find(function (item) { return item && item.agentId === agentId; });
  }
  function cwSetAgentComputer(agentId, computer) {
    var cw = cwEnsure();
    cw.computers = (cw.computers || []).filter(function (c) { return c && c.agentId !== agentId; }).concat(computer ? [computer] : []);
  }
  function cwComputerHtml(agent, profile) {
    var heading = cwProfileHeading('monitor', profile ? 'Computer' : agent.name + ' · Computer');
    if(profile) {
      var current=cwFindComputer(agent.id)||{state:'stopped'},host=agent.useHostComputer;
      var state=host?'Available':current.state,technical=current.error||current.reason;
      return '<section class="cw-card cw-computer-section"><div class="cw-profile-computer-head">'+heading+'<span class="chip'+(state==='running'||host?' ok':'')+'">'+esc(state)+'</span></div><div class="cw-computer-summary"><span class="chip">'+(host?'My computer':agent.cloudConnectionId?'Cloud computer':'Private computer')+'</span></div><p>'+(host?'Uses the workspace, files and apps on this computer.':'Your private desktop, browser and files stay saved when stopped.')+'</p><div class="cw-computer-buttons"><button class="btn dark" data-computer="'+esc(agent.id)+'" data-action="desktop">'+cwIcon('monitor')+'Open desktop</button>'+(!host?'<div class="cw-computer-secondary"><button class="btn ghost" data-computer="'+esc(agent.id)+'" data-action="start"'+(state==='starting'||state==='running'?' disabled':'')+'>'+cwIcon('play')+(state==='sleeping'?'Wake':'Start')+'</button><button class="btn ghost" data-computer="'+esc(agent.id)+'" data-action="stop"'+(['running','starting','sleeping'].indexOf(state)<0?' disabled':'')+'>'+cwIcon('stop')+'Stop</button></div>':'')+'</div>'+(technical?'<details class="cw-computer-technical"><summary>View technical details</summary>'+(current.error?'<p>'+esc(current.error)+'</p>':'')+cwComputerReasonHtml(current)+'</details>':'')+'</section>';
    }
    if (agent.useHostComputer) {
      return '<section class="cw-card cw-computer-section">' + heading + '<div class="cw-computer-summary"><span class="chip">My computer</span></div>' +
        '<p>Works with the workspace, files and apps on this computer.</p>' +
        '<div class="cw-computer-buttons"><button class="btn dark" data-computer="' + esc(agent.id) + '" data-action="desktop">' + cwIcon('monitor') + 'Open desktop</button></div></section>';
    }
    var computer = cwFindComputer(agent.id) || { state: 'stopped' };
    return '<section class="cw-card cw-computer-section">' + heading + '<div class="cw-computer-summary"><span class="chip">' + (agent.cloudConnectionId ? 'Cloud computer' : 'Private computer') + '</span><span class="chip cw-computer-state' + (computer.state === 'running' ? ' ok' : '') + '">' + esc(computer.state) + '</span></div>' +
      '<p>Shared desktop with a browser, files and terminal. Files and browser sessions stay saved when stopped.</p>' +
      (computer.error ? '<p style="font-size:11.5px;color:var(--err)">' + esc(computer.error) + '</p>' : '') +
      cwComputerReasonHtml(computer) +
      '<div class="cw-computer-buttons"><button class="btn dark" data-computer="' + esc(agent.id) + '" data-action="desktop">' + cwIcon('monitor') + 'Open desktop</button>' +
      '<div class="cw-computer-secondary"><button class="btn ghost" data-computer="' + esc(agent.id) + '" data-action="start">' + cwIcon('play') + 'Start</button>' +
      '<button class="btn ghost" data-computer="' + esc(agent.id) + '" data-action="stop">' + cwIcon('stop') + 'Stop</button></div></div>' +
      '<div data-screen="' + esc(agent.id) + '"></div></section>';
  }

  function cwAddMemberModal(conv) {
    var cw = cwEnsure();
    var outside = cw.agents.filter(function (agent) { return conv.memberIds.indexOf(agent.id) < 0; });
    if (!outside.length) { toast('Every teammate is already in this chat'); return; }
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML = '<div class="box"><div class="bar"><span>Add members to ' + esc(conv.title) + '</span><span style="flex:1"></span><button class="btn ghost" data-cancel>Cancel</button></div>' +
      '<div class="cw-body"><label>Available teammates</label><div class="cw-skills">' + outside.map(function (agent) { return '<button type="button" data-member="' + esc(agent.id) + '">' + esc(agent.name) + (agent.tagline ? ' · ' + esc(agent.tagline) : '') + '</button>'; }).join('') + '</div></div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" data-save disabled>Add selected</button></div></div>';
    document.body.appendChild(modal);
    var chosen = [];
    modal.querySelector('[data-cancel]').onclick = function () { modal.remove(); };
    modal.querySelectorAll('[data-member]').forEach(function (button) {
      button.onclick = function () {
        var id = button.getAttribute('data-member');
        var index = chosen.indexOf(id);
        if (index >= 0) { chosen.splice(index, 1); button.classList.remove('on'); } else { chosen.push(id); button.classList.add('on'); }
        modal.querySelector('[data-save]').disabled = !chosen.length;
      };
    });
    modal.querySelector('[data-save]').onclick = function () {
      var save = modal.querySelector('[data-save]');
      save.disabled = true;
      api('/api/cowork/conversations/' + encodeURIComponent(conv.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memberIds: conv.memberIds.concat(chosen) }) })
        .then(function (d) { modal.remove(); cw.convs = cw.convs.map(function (item) { return item.id === d.conversation.id ? d.conversation : item; }); cwRenderChat(); cwRenderRail(); })
        .catch(function (e) { toast(e.message, true); save.disabled = false; });
    };
  }

  function cwBindComputers(el) {
    el.querySelectorAll('[data-computer]').forEach(function (button) {
      button.onclick = function () {
        var id = button.getAttribute('data-computer');
        var action = button.getAttribute('data-action');
        if (action === 'desktop') { cwOpenDesktop(id); return; }
        button.disabled = true;
        api('/api/cowork/agents/' + encodeURIComponent(id) + '/computer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: action }) })
          .then(function (d) {
            cwSetAgentComputer(id, d && d.computer);
            if (d && d.pngBase64) {
              var target = el.querySelector('[data-screen="' + id + '"]');
              if (target) {
                var img = document.createElement('img');
                img.src = 'data:image/png;base64,' + d.pngBase64;
                img.alt = 'Private browser screenshot'; img.style.width = '100%';
                target.replaceChildren(img);
              }
            } else cwRenderInfo();
          }).catch(function (e) { toast(e.message, true); }).finally(function () { button.disabled = false; });
      };
    });
  }

  function cwOpenHostDesktop(agentId) {
    var cw = cwEnsure(), agent = cwAgentById(agentId);
    if (!agent) return;
    cw.computerDockDismissed = null;
    if (cw.desktopSession && cw.desktopSession.agentId === agentId) { cw.desktopSession.focus(); return; }
    if (cw.closeDesktop) cw.closeDesktop();
    var modal = document.createElement('div');
    modal.className = 'modal cw-desktop-dialog';
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', agent.name + ' laptop screen');
    var hudBridge = typeof window !== 'undefined' && window.gituDesktop && window.gituDesktop.hostHud;
    modal.innerHTML = '<div class="box"><div class="bar"><img class="cw-desktop-brand" src="/brand/agent-gitu-mark.svg" alt="" width="26" height="26"><div class="cw-desktop-title-wrap"><b>' + esc(agent.name) + ' · Laptop Screen</b><span class="cw-desktop-badge">My Computer · Zero Docker</span></div>' +
      '<span class="cw-desktop-scope-wrap"><select class="cw-desktop-scope-select" data-host-scope aria-label="Screen capture scope"><option value="screen">Full Screen</option></select><button class="btn ghost" data-refresh-windows title="Refresh open laptop windows"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg></button></span>' +
      '<button class="btn ghost" data-mini-hud title="' + (hudBridge ? 'Open floating Live Cursor & Pikpam Voice Bar on your laptop screen' : 'Floating Live Bar requires the desktop app') + '"' + (hudBridge ? '' : ' disabled') + '>' + cwIcon('panel') + '<span>Live Bar</span></button>' +
      '<button class="btn ghost" data-open-browser title="Open Playwright Agent Browser">' + cwIcon('globe') + '<span>Browser</span></button>' +
      '<button class="btn ghost" data-fullscreen>' + cwIcon('external') + '<span>Fullscreen</span></button>' +
      '<button class="btn ghost" data-close>' + cwIcon('close') + '<span>Close</span></button></div>' +
      '<div class="cw-desktop-handoff" data-handoff hidden><b>Paused</b><span data-handoff-reason></span><button class="btn" data-banner-resume>Resume agent</button></div>' +
      '<div class="cw-desktop-screen"><iframe data-desktop hidden title="' + esc(agent.name) + ' live laptop screen" allow="clipboard-read; clipboard-write"></iframe><div class="cw-desktop-standby" data-standby><div class="cw-desktop-standby-mark"><img src="/brand/agent-gitu-mark.svg" alt="" width="44" height="44"></div><strong>Live Laptop Screen · Zero Docker</strong><p class="cw-desktop-placeholder" data-placeholder>See and share your laptop desktop with ' + esc(agent.name) + '. Move your mouse anytime — the agent waits politely and resumes once you finish.</p></div></div>' +
      '<div class="cw-desktop-toolbar"><div class="cw-desktop-status-wrap"><span class="cw-desktop-status-dot" data-status-dot data-state="idle"></span><span class="cw-desktop-status" role="status" data-status>Ready · Laptop standby</span></div>' +
      '<span class="cw-desktop-group"><button class="btn" data-mouse-guard data-active="true" title="Automatically wait while you move your physical mouse and resume once idle">' + cwIcon('user') + '<span>Mouse yield: On</span></button><button class="btn" data-control>' + cwIcon('user') + '<span>Pause agent</span></button></span>' +
      '<span class="cw-desktop-group"><button class="btn" data-start>' + cwIcon('play') + '<span>Start live screen</span></button><button class="btn ghost" data-stop>' + cwIcon('stop') + '<span>Stop</span></button><button class="btn ghost" data-use-private title="Switch this teammate back to an isolated Docker Linux desktop">' + cwIcon('monitor') + '<span>Use Docker desktop</span></button></span></div></div>';
    var chatTheme = $('cwChat');
    if (chatTheme && typeof getComputedStyle === 'function') {
      var computed = getComputedStyle(chatTheme);
      ['--accent', '--selected', '--cw-sidebar-tint'].forEach(function (property) { modal.style.setProperty(property, computed.getPropertyValue(property)); });
    }
    cwThemeElement(modal, agent);
    document.body.appendChild(modal);
    var screen = modal.querySelector('[data-desktop]'), standby = modal.querySelector('[data-standby]'), placeholder = modal.querySelector('[data-placeholder]');
    var statusEl = modal.querySelector('[data-status]'), statusDot = modal.querySelector('[data-status-dot]');
    var startBtn = modal.querySelector('[data-start]'), stopBtn = modal.querySelector('[data-stop]'), controlBtn = modal.querySelector('[data-control]');
    var guardBtn = modal.querySelector('[data-mouse-guard]'), scopeSelect = modal.querySelector('[data-host-scope]');
    var handoffEl = modal.querySelector('[data-handoff]'), handoffReason = modal.querySelector('[data-handoff-reason]');
    var controller = new AbortController(), timer = null, closed = false, latestStatus = null;
    var endpoint = '/api/cowork/agents/' + encodeURIComponent(agentId) + '/computer';

    function setBtnLabel(btn, text) {
      if (!btn) return;
      var span = btn.querySelector('span');
      if (span) span.textContent = text;
      else btn.textContent = text;
    }
    function sizeDesktop() {
      var vw = window.visualViewport?.width || window.innerWidth;
      var vh = window.visualViewport?.height || window.innerHeight;
      if (vh > 0) modal.style.setProperty('--desktop-visible-height', Math.round(vh) + 'px');
      var box = modal.querySelector('.box');
      if (!box) return;
      if (document.fullscreenElement === box || vw <= 720) { box.style.width = ''; box.style.height = ''; return; }
      var bar = modal.querySelector('.bar'), toolbar = modal.querySelector('.cw-desktop-toolbar');
      function fit() {
        var availW = Math.max(320, Math.min(1360, vw - 32)), availH = Math.max(280, Math.min(920, vh - 32));
        var chromeH = (bar ? bar.offsetHeight : 0) + (handoffEl && !handoffEl.hidden ? handoffEl.offsetHeight : 0) + (toolbar ? toolbar.offsetHeight : 0) + 2;
        var maxScreenH = Math.max(200, availH - chromeH), maxScreenW = Math.max(320, availW - 2);
        var screenH = Math.min(maxScreenH, maxScreenW / 1.6), screenW = Math.round(screenH * 1.6);
        box.style.width = (screenW + 2) + 'px';
        box.style.height = Math.min(availH, Math.round(screenH + chromeH)) + 'px';
      }
      fit(); fit();
    }
    function close() {
      if (document.fullscreenElement === modal.querySelector('.box')) document.exitFullscreen().catch(function () {});
      closed = true; clearTimeout(timer); controller.abort();
      screen.hidden = true; screen.removeAttribute('src'); modal.remove();
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('fullscreenchange', sizeDesktop);
      window.removeEventListener('message', hostMsg);
      window.removeEventListener('resize', sizeDesktop);
      window.visualViewport?.removeEventListener('resize', sizeDesktop);
      if (cw.closeDesktop === close) cw.closeDesktop = null;
      if (cw.desktopSession?.agentId === agentId) cw.desktopSession = null;
      cwRenderComputerActivity();
    }
    function keydown(e) { if (e.key === 'Escape' && document.activeElement !== screen) { e.preventDefault(); close(); } }
    function hostMsg(e) {
      if (closed || e.origin !== window.location.origin || e.source !== screen.contentWindow || !e.data || e.data.type !== 'gitu-host-desktop') return;
      if (e.data.status) applyHostStatus(e.data.status);
    }
    function applyHostStatus(st) {
      if (!st || closed) return;
      latestStatus = st;
      var paused = st.control === 'user';
      var live = Boolean(st.active);
      statusDot.setAttribute('data-state', !st.supported ? 'idle' : paused ? 'handoff' : live ? 'live' : 'idle');
      var scopeText = st.scopeMode === 'window' && st.targetWindow ? ('Window: ' + st.targetWindow.title) : 'Full Screen';
      statusEl.textContent = !st.supported ? ('Native screen unavailable on ' + (st.platform || 'this OS')) : paused ? (st.pausedReason || 'Paused — user control') : live ? ('Live · ' + scopeText) : 'Standby · Zero Docker';
      handoffEl.hidden = !paused;
      if (paused) handoffReason.textContent = st.pausedReason || 'Agent paused. Click Resume agent when ready.';
      controlBtn.disabled = !st.supported || !live;
      controlBtn.setAttribute('data-active', String(paused));
      setBtnLabel(controlBtn, paused ? 'Resume agent' : 'Pause agent');
      guardBtn.disabled = !st.supported;
      guardBtn.setAttribute('data-active', String(st.mouseGuard !== false));
      setBtnLabel(guardBtn, 'Mouse yield: ' + (st.mouseGuard !== false ? 'On' : 'Off'));
      startBtn.disabled = !st.supported || live;
      stopBtn.disabled = !live;
      if (!st.supported || !live) {
        if (screen.getAttribute('src')) { screen.hidden = true; screen.removeAttribute('src'); }
        standby.hidden = false;
        placeholder.textContent = !st.supported
          ? ('Native laptop screen viewing currently supports Windows hosts (detected: ' + (st.platform || 'unknown') + '). You can switch this teammate to a Docker desktop anytime.')
          : (st.error || 'Click Start live screen to watch and co-drive your laptop without Docker.');
      } else {
        var viewUrl = '/api/host-desktop/view?agentId=' + encodeURIComponent(agentId);
        if (screen.getAttribute('src') !== viewUrl) screen.src = viewUrl;
        screen.hidden = false;
        standby.hidden = true;
      }
      if (scopeSelect) {
        scopeSelect.value = st.scopeMode === 'window' && st.targetWindow ? ('window:' + st.targetWindow.hwnd) : 'screen';
      }
      cwSetAgentComputer(agentId, { agentId: agentId, name: 'My Laptop', state: !st.supported ? 'unavailable' : live ? 'running' : 'stopped', control: st.control, ...(st.pausedReason ? { handoff: { reason: st.pausedReason, requestId: st.handoffRequestId } } : {}), workspace: 'My computer', useHostComputer: true, hostDesktop: st });
      sizeDesktop();
      cwRenderComputerActivity();
    }
    async function loadWindows() {
      try {
        var data = await api('/api/host-desktop/windows', { signal: controller.signal });
        if (closed || !scopeSelect) return;
        var prev = scopeSelect.value;
        scopeSelect.innerHTML = '<option value="screen">Full Screen</option>';
        (data.windows || []).forEach(function (w) {
          var opt = document.createElement('option');
          opt.value = 'window:' + w.hwnd;
          opt.textContent = (w.processName ? w.processName + ' — ' : '') + (w.title || ('Window ' + w.hwnd)).slice(0, 44);
          scopeSelect.appendChild(opt);
        });
        if (data.status) applyHostStatus(data.status);
        else if (prev) scopeSelect.value = prev;
      } catch {}
    }
    async function sendHostAction(payload) {
      if (closed) return;
      try {
        var res = await api('/api/host-desktop/control', { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
        if (res && res.status) applyHostStatus(res.status);
      } catch (e) {
        if (!closed) statusEl.textContent = e.message || 'Action failed';
      }
    }
    async function poll() {
      if (closed) return;
      if (document.hidden) { clearTimeout(timer); timer = setTimeout(poll, 2500); return; }
      try {
        var data = await api('/api/host-desktop/status', { signal: controller.signal });
        if (data && data.status) applyHostStatus(data.status);
      } catch {} finally {
        if (!closed) timer = setTimeout(poll, 2200);
      }
    }
    startBtn.onclick = function () { void sendHostAction({ action: 'start' }); };
    stopBtn.onclick = function () { void sendHostAction({ action: 'stop' }); };
    controlBtn.onclick = function () { void sendHostAction({ action: latestStatus?.control === 'user' ? 'resume' : 'pause' }); };
    modal.querySelector('[data-banner-resume]').onclick = function () { void sendHostAction({ action: 'resume' }); };
    guardBtn.onclick = function () { void sendHostAction({ action: 'mouse-guard', enabled: latestStatus?.mouseGuard === false }); };
    modal.querySelector('[data-refresh-windows]').onclick = function () { void loadWindows(); };
    scopeSelect.onchange = function () {
      var val = scopeSelect.value || 'screen';
      if (val.indexOf('window:') === 0) void sendHostAction({ action: 'scope', scopeMode: 'window', hwnd: Number(val.slice(7)) });
      else void sendHostAction({ action: 'scope', scopeMode: 'screen' });
    };
    modal.querySelector('[data-mini-hud]').onclick = async function () {
      if (!hudBridge) return;
      try {
        await sendHostAction({ action: 'start' });
        await hudBridge.open({ minimizeMain: true, agentId: agent.id, agentName: agent.name, conversationId: cw.active });
        close();
      } catch (e) { statusEl.textContent = e.message || 'Could not open Live Bar'; }
    };
    modal.querySelector('[data-open-browser]').onclick = function () { close(); cwOpenBrowser(agentId); };
    modal.querySelector('[data-use-private]').onclick = async function () {
      try {
        await api(endpoint, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'use-private' }) });
        close();
        var updated = cwAgentById(agentId);
        if (updated) updated.useHostComputer = false;
        cwOpenDesktop(agentId);
      } catch (e) { statusEl.textContent = e.message || 'Could not switch to Docker desktop'; }
    };
    modal.querySelector('[data-close]').onclick = close;
    modal.querySelector('[data-fullscreen]').onclick = function () {
      if (document.fullscreenElement) document.exitFullscreen();
      else modal.querySelector('.box').requestFullscreen?.();
    };
    cw.closeDesktop = close;
    cw.desktopSession = { agentId: agentId, focus: function () { screen.focus(); }, update: function (c) { if (c?.hostDesktop) applyHostStatus(c.hostDesktop); } };
    cwRenderComputerActivity();
    document.addEventListener('keydown', keydown);
    document.addEventListener('fullscreenchange', sizeDesktop);
    window.addEventListener('message', hostMsg);
    window.addEventListener('resize', sizeDesktop);
    window.visualViewport?.addEventListener('resize', sizeDesktop);
    sizeDesktop();
    void loadWindows();
    void poll();
    modal.querySelector('[data-close]').focus();
  }

  function cwOpenDesktop(agentId) {
    var cw = cwEnsure(), agent = cwAgentById(agentId);
    if (!agent) return;
    cw.computerDockDismissed = null;
    if (agent.useHostComputer) { cwOpenHostDesktop(agentId); return; }
    if (cw.desktopSession && cw.desktopSession.agentId === agentId) { cw.desktopSession.focus(); return; }
    if (cw.closeDesktop) cw.closeDesktop();
    var modal = document.createElement('div');
    modal.className = 'modal cw-desktop-dialog';
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', agent.name + ' desktop');
    modal.innerHTML = '<div class="box"><div class="bar"><img class="cw-desktop-brand" src="/brand/agent-gitu-mark.svg" alt="" width="26" height="26"><div class="cw-desktop-title-wrap"><b>' + esc(agent.name) + ' · Desktop</b><span class="cw-desktop-badge">Agent Gitu Computer</span></div><button class="btn ghost" data-fullscreen>' + cwIcon('external') + '<span>Fullscreen</span></button><button class="btn ghost" data-close>' + cwIcon('close') + '<span>Close</span></button></div>' +
      '<div class="cw-desktop-handoff" data-handoff hidden><b>Your turn</b><span data-handoff-reason></span></div>' +
      '<div class="cw-desktop-screen"><iframe data-desktop hidden title="' + esc(agent.name) + ' interactive Linux desktop" allow="clipboard-read; clipboard-write"></iframe><div class="cw-desktop-standby" data-standby><div class="cw-desktop-standby-mark"><img src="/brand/agent-gitu-mark.svg" alt="" width="44" height="44"></div><strong>Agent Gitu Private Desktop</strong><p class="cw-desktop-placeholder" data-placeholder>Connecting to this teammate’s desktop…</p></div></div>' +
      '<div class="cw-desktop-toolbar"><div class="cw-desktop-status-wrap"><span class="cw-desktop-status-dot" data-status-dot data-state="idle"></span><span class="cw-desktop-status" role="status" data-status>Checking computer…</span></div><span class="chip">Shared computer</span><span class="cw-desktop-group"><button class="btn" data-browser title="Regular Google Chrome for manual sign-in">' + cwIcon('globe') + '<span>Browser</span></button><button class="btn" data-agent_browser title="Browser used by the agent’s automated tools">' + cwIcon('panel') + '<span>Agent browser</span></button><button class="btn" data-files>' + cwIcon('folder') + '<span>Files</span></button><button class="btn" data-terminal>' + cwIcon('terminal') + '<span>Terminal</span></button></span><span class="cw-desktop-group"><button class="btn" data-control>' + cwIcon('user') + '<span>Take control</span></button><button class="btn" data-teach title="Record a demonstration so this teammate can learn it as a skill">' + cwIcon('bolt') + '<span>Teach me</span></button></span><span class="cw-desktop-group"><button class="btn" data-sleep title="Pause the desktop and preserve open windows">' + cwIcon('clock') + '<span>Sleep</span></button><button class="btn" data-lock title="Sign out of this workspace on this device">' + cwIcon('lock') + '<span>Sign out</span></button><button class="btn" data-start>' + cwIcon('play') + '<span>Start desktop</span></button><button class="btn ghost" data-stop>' + cwIcon('stop') + '<span>Stop</span></button></span></div></div>';
    var chatTheme=$('cwChat');
    if(chatTheme&&typeof getComputedStyle==='function'){var computed=getComputedStyle(chatTheme);['--accent','--selected','--cw-sidebar-tint'].forEach(function(property){modal.style.setProperty(property,computed.getPropertyValue(property));});}
    cwThemeElement(modal,agent);
    document.body.appendChild(modal);
    var screen = modal.querySelector('[data-desktop]'), standby = modal.querySelector('[data-standby]'), placeholder = modal.querySelector('[data-placeholder]');
    var status = modal.querySelector('[data-status]'), statusDot = modal.querySelector('[data-status-dot]'), start = modal.querySelector('[data-start]'), stop = modal.querySelector('[data-stop]'), controlBtn = modal.querySelector('[data-control]');
    var controller = new AbortController(), timer = null, closed = false, pending = false, queuedAction = null, host = agent.useHostComputer, userControl = false, controlPending = false, controlRevision = 0, lastComputer = null, streamState = 'Connecting to live desktop…';
    var endpoint = '/api/cowork/agents/' + encodeURIComponent(agentId) + '/computer';
    function setBtnLabel(btn, text) {
      if (!btn) return;
      var span = btn.querySelector('span');
      if (span) span.textContent = text;
      else btn.textContent = text;
    }
    function syncStatusDot(computer) {
      if (!statusDot) return;
      if (computer && computer.control === 'user') statusDot.setAttribute('data-state', 'handoff');
      else if (computer && computer.state === 'running') statusDot.setAttribute('data-state', 'live');
      else if (computer && computer.state === 'starting') statusDot.setAttribute('data-state', 'starting');
      else statusDot.setAttribute('data-state', 'idle');
    }
    function sizeDesktop() {
      var vw = window.visualViewport?.width || window.innerWidth;
      var vh = window.visualViewport?.height || window.innerHeight;
      if (vh > 0) modal.style.setProperty('--desktop-visible-height', Math.round(vh) + 'px');
      var box = modal.querySelector('.box');
      if (!box) return;
      if (document.fullscreenElement === box || vw <= 720) {
        box.style.width = '';
        box.style.height = '';
        return;
      }
      var bar = modal.querySelector('.bar');
      var handoff = modal.querySelector('[data-handoff]');
      var toolbar = modal.querySelector('.cw-desktop-toolbar');
      function fit() {
        var availW = Math.max(320, Math.min(1360, vw - 32));
        var availH = Math.max(280, Math.min(920, vh - 32));
        var chromeH = (bar ? bar.offsetHeight : 0) + (handoff && !handoff.hidden ? handoff.offsetHeight : 0) + (toolbar ? toolbar.offsetHeight : 0) + 2;
        var maxScreenH = Math.max(200, availH - chromeH);
        var maxScreenW = Math.max(320, availW - 2);
        var screenH = Math.min(maxScreenH, maxScreenW / 1.6);
        var screenW = Math.round(screenH * 1.6);
        box.style.width = (screenW + 2) + 'px';
        box.style.height = Math.min(availH, Math.round(screenH + chromeH)) + 'px';
      }
      fit();
      fit();
    }
    function disconnect() {
      screen.hidden = true; screen.removeAttribute('src'); streamState = 'Connecting to live desktop…';
    }
    function close() {
      if (document.fullscreenElement === modal.querySelector('.box')) document.exitFullscreen().catch(function () {});
      closed = true; clearTimeout(timer); controller.abort(); disconnect(); modal.remove();
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('fullscreenchange', sizeDesktop);
      window.removeEventListener('message', desktopMessage);
      window.removeEventListener('resize', sizeDesktop);
      window.visualViewport?.removeEventListener('resize', sizeDesktop);
      if (cw.closeDesktop === close) cw.closeDesktop = null;
      if (cw.desktopSession?.agentId === agentId) cw.desktopSession = null;
      cwRenderComputerActivity();
    }
    function keydown(e) { if (e.key === 'Escape' && document.activeElement !== screen) { e.preventDefault(); close(); } }
    function desktopMessage(e) {
      if (closed || screen.hidden || e.origin !== window.location.origin || e.source !== screen.contentWindow || !e.data || e.data.type !== 'gitu-desktop') return;
      if (['Live · Shared desktop', 'Reconnecting…', 'Desktop access was rejected.'].indexOf(e.data.state) < 0) return;
      streamState = e.data.state; status.textContent = streamState;
      if (userControl && streamState === 'Live · Shared desktop') focusDesktop();
    }
    function focusDesktop() {
      if (closed || screen.hidden) return;
      screen.focus();
      screen.contentWindow?.postMessage({ type: 'gitu-desktop-control', action: 'focus' }, window.location.origin);
    }
    // Ownership must not wait for a Docker status poll or reconnect the viewer.
    async function changeControl(action) {
      if (closed || host || controlPending) return false;
      controlPending = true; controlRevision++;
      controlBtn.disabled = true;
      status.textContent = action === 'take-control' ? 'Giving you control…' : 'Returning control to the agent…';
      if (action === 'return-control') screen.contentWindow?.postMessage({ type: 'gitu-desktop-control', action: 'privacy' }, window.location.origin);
      try {
        var d = await api(endpoint, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: action }) });
        if (closed) return false;
        cwSetAgentComputer(agentId, d && d.computer);
        if (d && d.computer) update(d.computer);
        if (action === 'take-control') focusDesktop();
        return true;
      } catch (e) {
        if (!closed) status.textContent = e.message || 'Could not change desktop control';
        return false;
      } finally {
        controlPending = false;
        if (!closed) controlBtn.disabled = host || lastComputer?.state !== 'running';
      }
    }
    async function launch(app) {
      if (closed || screen.hidden || host) return;
      try {
        if (app === 'browser' && !userControl && !await changeControl('take-control')) return;
        await api(endpoint, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'input', input: { action: 'launch', app: app } }) });
        focusDesktop();
      } catch (e) { if (!closed) status.textContent = e.message || 'Could not open application'; }
    }
    function update(computer) {
      lastComputer = computer;
      host = Boolean(computer.useHostComputer);
      ['browser', 'agent_browser', 'files', 'terminal', 'control', 'sleep'].forEach(function (app) { modal.querySelector('[data-' + app + ']').disabled = host || computer.state !== 'running'; });
      teachButton.disabled = !teaching && (host || computer.state !== 'running');
      userControl = computer.control === 'user';
      controlBtn.disabled = controlPending || host || computer.state !== 'running';
      controlBtn.setAttribute('data-active', String(userControl));
      setBtnLabel(controlBtn, userControl ? 'Return to agent' : 'Take control');
      modal.querySelector('[data-handoff]').hidden = !userControl;
      modal.querySelector('[data-handoff-reason]').textContent = computer.handoff?.reason || 'The agent is waiting while you use the computer. Return control when finished.';
      setBtnLabel(start, host ? 'Use private desktop' : computer.state === 'sleeping' ? 'Wake desktop' : computer.state === 'unavailable' ? 'Retry startup' : 'Start desktop');
      start.disabled = !host && (computer.state === 'starting' || computer.state === 'running');
      stop.disabled = host || (computer.state !== 'starting' && computer.state !== 'running' && computer.state !== 'sleeping');
      status.textContent = host ? 'Using My computer' : computer.state === 'running' ? streamState : computer.state;
      syncStatusDot(computer);
      if (host || computer.state !== 'running') {
        disconnect();
        if (standby) standby.hidden = false;
        placeholder.hidden = false;
        placeholder.textContent = host ? 'Give this teammate its own Linux desktop with a private browser and workspace. Its next tasks will use that private computer.' : computer.error || (computer.state === 'sleeping' ? 'Sleeping. Your apps and open windows are preserved. Wake the desktop to continue.' : computer.state === 'starting' ? 'Starting the private desktop. First startup may take several minutes.' : 'Start this teammate’s private desktop to view its screen.');
      } else {
        if (!screen.getAttribute('src')) screen.src = endpoint + '/view';
        screen.hidden = false;
        if (standby) standby.hidden = true;
        placeholder.hidden = true;
      }
      sizeDesktop();
      cwRenderComputerActivity();
    }
    async function refresh(action) {
      if (closed) return;
      if (document.hidden && !action) { clearTimeout(timer); timer = setTimeout(function () { refresh(); }, 3000); return; }
      if (pending) { if (action) queuedAction = action; return; }
      pending = true; clearTimeout(timer);
      var revision = controlRevision, computerRevision = cw.computerRevision || 0;
      try {
        var d = await api(endpoint, { signal: controller.signal, ...(action ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: action }) } : {}) });
        if (closed) return;
        if (!action && (revision !== controlRevision || controlPending || (cw.computerRevision || 0) !== computerRevision)) return;
        if (d.agent) { cw.agents = cw.agents.map(function (a) { return a.id === agentId ? d.agent : a; }); cwRenderRail(); cwRenderInfo(); }
        cwSetAgentComputer(agentId, d && d.computer);
        if (d && d.computer) update(d.computer);
      } catch (e) {
        if (!closed && (action || (revision === controlRevision && !controlPending))) { status.textContent = e.message || 'Desktop connection unavailable'; start.disabled = false; if (screen.hidden) { if (standby) standby.hidden = false; placeholder.hidden = false; placeholder.textContent = status.textContent; } }
      } finally {
        pending = false;
        if (!closed) { var nextAction = queuedAction; queuedAction = null; timer = setTimeout(function () { refresh(nextAction); }, nextAction ? 0 : 3000); }
      }
    }
    cw.closeDesktop = close;
    cw.desktopSession = { agentId: agentId, focus: focusDesktop, update: update };
    cwRenderComputerActivity();
    modal.querySelector('[data-close]').onclick = close;
    start.onclick = function () { refresh(host ? 'use-private' : 'start'); };
    stop.onclick = function () { disconnect(); refresh('stop'); };
    ['browser', 'agent_browser', 'files', 'terminal'].forEach(function (app) { modal.querySelector('[data-' + app + ']').onclick = function () { launch(app); }; });
    controlBtn.onclick = function () { return changeControl(userControl ? 'return-control' : 'take-control'); };
    // Teacher Mode: the user demonstrates on the live desktop while this panel
    // records. Done hands the recording to the agent for reflection.
    var teachButton = modal.querySelector('[data-teach]'), teaching = false, teachStarted = 0, teachTimer = null;
    teachButton.disabled = host || (cwFindComputer(agentId)?.state !== 'running');
    function teachLabel() {
      if (!teaching) return 'Teach me';
      var secs = Math.max(0, Math.round((Date.now() - teachStarted) / 1000));
      return 'Done · ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
    }
    function teachPost(action, extra) {
      return api(endpoint, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, extra || {})) });
    }
    async function teachToggle() {
      if (teaching) {
        teaching = false; clearInterval(teachTimer); teachTimer = null; teachButton.disabled = true; teachButton.setAttribute('data-recording', 'false'); setBtnLabel(teachButton, 'Learning…');
        // Flush the buffered packets BEFORE ending the episode. The view holds
        // events in a 400ms batch, so stopping first would drop the last click.
        // Await its acknowledgement, with a timeout so a stuck view cannot
        // block the Done button forever.
        await new Promise(function (resolve) {
          var done = false;
          function finish() { if (!done) { done = true; window.removeEventListener('message', onFlush); resolve(); } }
          function onFlush(event) { if (event.origin === window.location.origin && event.data && event.data.type === 'gitu-teach-flushed') finish(); }
          window.addEventListener('message', onFlush);
          screen.contentWindow?.postMessage({ type: 'gitu-desktop-control', action: 'teach-flush' }, window.location.origin);
          setTimeout(finish, 1200);
        });
        screen.contentWindow?.postMessage({ type: 'gitu-desktop-control', action: 'teach-stop' }, window.location.origin);
        try {
          var done = await teachPost('teach-stop');
          if (closed) return;
          cwSetAgentComputer(agentId, done && done.computer); if (done && done.computer) update(done.computer);
          toast('Learning from your demonstration…');
          status.textContent = 'Learning from your demonstration…';
        } catch (e) { if (!closed) status.textContent = e.message || 'Could not finish the demonstration'; }
        finally { teachButton.disabled = host || (lastComputer?.state !== 'running'); teachButton.setAttribute('data-recording', 'false'); setBtnLabel(teachButton, 'Teach me'); }
        return;
      }
      teachButton.disabled = true;
      try {
        var started = await teachPost('teach-start', { title: 'Demonstrated ' + new Date().toLocaleString() });
        if (closed) return;
        teaching = true; teachStarted = Date.now();
        cwSetAgentComputer(agentId, started && started.computer); if (started && started.computer) update(started.computer);
        screen.contentWindow?.postMessage({ type: 'gitu-desktop-control', action: 'teach-start' }, window.location.origin);
        teachButton.setAttribute('data-recording', 'true');
        setBtnLabel(teachButton, teachLabel());
        teachTimer = setInterval(function () {
          setBtnLabel(teachButton, teachLabel());
          // A quarter-hour demonstration is almost certainly forgotten.
          if (Date.now() - teachStarted > 15 * 60 * 1000) { clearInterval(teachTimer); teachTimer = null; void teachToggle(); }
        }, 1000);
        status.textContent = 'Recording — demonstrate the task, then click Done';
        focusDesktop();
      } catch (e) {
        if (!closed) status.textContent = e.message || 'Could not start recording';
      } finally { if (!teaching) { teachButton.disabled = host || (lastComputer?.state !== 'running'); teachButton.setAttribute('data-recording', 'false'); } }
    }
    teachButton.onclick = function () { return teachToggle(); };
    modal.querySelector('[data-sleep]').onclick = function () { disconnect(); refresh('sleep'); };
    modal.querySelector('[data-lock]').onclick = async function () {
      try { if (!host) await api(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'take-control' }) }); }
      finally { close(); cwLockApp(); }
    };
    modal.querySelector('[data-fullscreen]').onclick = function () {
      if (document.fullscreenElement) document.exitFullscreen();
      else modal.querySelector('.box').requestFullscreen?.();
    };
    document.addEventListener('keydown', keydown);
    document.addEventListener('fullscreenchange', sizeDesktop);
    window.addEventListener('message', desktopMessage);
    window.addEventListener('resize', sizeDesktop);
    window.visualViewport?.addEventListener('resize', sizeDesktop);
    sizeDesktop();
    var cached = cwFindComputer(agentId);
    if (cached?.state === 'running' && !agent.useHostComputer) update(cached);
    refresh(); modal.querySelector('[data-close]').focus();
  }

  function cwShowDesktopHandoffs() {
    if (S.active !== 'cowork' || document.hidden) return;
    cwRenderComputerActivity();
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', function () { if (!document.hidden) cwShowDesktopHandoffs(); });


  function cwStartStream(convId) {
    var cw = cwEnsure();
    if (typeof EventSource !== 'function') return;
    var generation = cw.generation;
    var stream = new EventSource('/api/cowork/conversations/' + encodeURIComponent(convId) + '/stream?after=' + cw.lastSeq + '&change=' + (cw.lastChange || 0) + '&thread=' + encodeURIComponent(cw.threadId || 'main') + '&compact=1');
    cw.stream = stream;
    cw.streamStartedAt = Date.now();
    function current() { return S.active === 'cowork' && cw.active === convId && cw.generation === generation && cw.stream === stream; }
    stream.onopen = function () { if (current()) cw.streamOpen = true; };
    stream.onmessage = function (event) {
      if (!current()) return;
      try { cwApplySnapshot(JSON.parse(event.data)); } catch (e) { cw.streamOpen = false; cw.streamStartedAt = 0; cwPoll(); }
    };
    stream.onerror = function () { if (current()) { cw.streamOpen = false; cw.streamStartedAt = 0; cwPoll(); } };
  }

  function cwApplySnapshot(d) {
    var cw = cwEnsure();
    if (d.progressOnly === true) {
      cw.busy = Boolean(d.busy);
      cw.working = d.working || null;
      cw.progress = d.progress || null;
      cw.progresses = d.progresses || (d.progress ? [d.progress] : []);
      cw.queued = d.queued || 0;
      cwRenderProgress();
      cwRenderTyping();
      cwRenderNow();
      return;
    }
    if (typeof d.messageChangeSeq === 'number' && d.messageChangeSeq < cw.lastChange) return;
    var rosterChanged = false;
    var spaceChanged = false;
    var switchedSpace = false;
    if (d.space) {
      switchedSpace = Boolean(cw.space && cw.space.id !== d.space.id);
      spaceChanged = !cw.space || cw.space.id !== d.space.id || cw.space.name !== d.space.name;
      cw.space = d.space;
    }
    if (Array.isArray(d.spaces)) {
      spaceChanged = spaceChanged || JSON.stringify(cw.spaces || []) !== JSON.stringify(d.spaces);
      cw.spaces = d.spaces;
    }
    // Another client (the desktop dock) switched spaces: every id in the
    // payload belongs to a new document, so reload instead of merging.
    if (switchedSpace) {
      toast('Switched to ' + (d.space && d.space.name ? d.space.name : 'another space') + '.');
      void cwLoad(true);
      return;
    }
    if (d.roster) {
      rosterChanged = JSON.stringify(cw.agents) !== JSON.stringify(d.roster.agents) || JSON.stringify(cw.convs) !== JSON.stringify(d.roster.conversations);
      cw.agents = d.roster.agents || [];
      cw.convs = d.roster.conversations || [];
    }
    if (d.rosterRevision !== undefined) cw.rosterRevision = d.rosterRevision;
    if (d.deleted) {
      cwStopPoll(); cw.active = null; cw.msgs = []; cw.busy = false; cw.progress = null; cw.progresses = [];
      cwRenderRail(); cwRenderChat(); return;
    }
    if(!cw.transcriptLoaded){cwPrimeChatBubbles((d.messages||[]).concat(d.messageUpdates||[]));cw.transcriptLoaded=true;}
    var added = false;
    // Ignore older change-feed payloads, but allow equal cursors (busy/progress
    // can change without a message mutation). Never move the cursor backwards.
    if (typeof d.messageChangeSeq !== 'number' || d.messageChangeSeq >= cw.lastChange) {
      (d.messages || []).concat(d.messageUpdates || []).forEach(function (m) {
        if (cwMergeMessage(m, true)) added = true;
      });
      (d.removedMessageIds || []).forEach(function (id) { cwRemoveMessage(id); added = true; });
      if (typeof d.messageChangeSeq === 'number') cw.lastChange = Math.max(cw.lastChange, d.messageChangeSeq);
    }
    if (added) cwRenderReferences();
    var wasBusy = Boolean(cw.busy);
    cw.busy = Boolean(d.busy);
    cw.working = d.working || null;
    cw.progress = d.progress || null;
    cw.progresses = d.progresses || (d.progress ? [d.progress] : []);
    var historyChanged = JSON.stringify(cw.workHistory || []) !== JSON.stringify(d.workHistory || []);
    cw.workHistory = d.workHistory || [];
    var codingChanged = JSON.stringify(cw.codingTasks || []) !== JSON.stringify(d.codingTasks || []);
    cw.codingTasks = d.codingTasks || [];
    cw.queued = d.queued || 0;
    var missionsChanged = JSON.stringify(cw.missions || []) !== JSON.stringify(d.missions || []);
    cw.missions = d.missions || [];
    var subAgentsChanged = JSON.stringify(cw.subAgents || null) !== JSON.stringify(d.subAgents || null);
    var previousWorkerLayout = cwSubagentLayoutKey();
    cw.subAgents = d.subAgents || null;
    var usageChanged = d.usage !== undefined && JSON.stringify(cw.usage || null) !== JSON.stringify(d.usage || null);
    if (d.usage !== undefined) cw.usage = d.usage;
    var workerLayoutChanged = previousWorkerLayout !== cwSubagentLayoutKey();
    var artifactsChanged = JSON.stringify(cw.artifacts || []) !== JSON.stringify(d.artifacts || []);
    var requestsChanged = JSON.stringify(cw.requests || []) !== JSON.stringify(d.requests || []);
    var workChanged = JSON.stringify(cw.todos || []) !== JSON.stringify(d.todos || []);
    var threadsChanged = JSON.stringify(cw.threads || []) !== JSON.stringify(d.threads || []);
    var foldersChanged = Array.isArray(d.folders) && JSON.stringify(cw.folders || []) !== JSON.stringify(d.folders);
    var widgetsChanged = JSON.stringify(cw.widgets || []) !== JSON.stringify(d.widgets || []);
    cw.artifacts = d.artifacts || [];
    cw.todos = d.todos || [];
    cw.requests = d.requests || [];
    if (d.threads) cw.threads = d.threads;
    if (Array.isArray(d.folders)) cw.folders = d.folders;
    if (d.widgets) cw.widgets = d.widgets;
    if (typeof d.threadActivationSeq === 'number' && d.threadActivationSeq > (cw.threadActivationSeq || 0)) {
      cw.threadActivationSeq = d.threadActivationSeq;
      if ((d.activeThreadId || null) !== cw.threadId && (!d.activeThreadId || cw.threads.some(function (thread) { return thread.id === d.activeThreadId; }))) {
        cwSwitchThread(d.activeThreadId || null);
        return;
      }
    }
    if (cw.threadId && d.threads && !cw.threads.some(function (thread) { return thread.id === cw.threadId; })) { cwSwitchThread(null); return; }
    if (rosterChanged) cwApplyCharacterTheme();
    if (rosterChanged || spaceChanged || widgetsChanged || threadsChanged) cwRenderRail();
    else if (codingChanged && typeof cwRenderRailCoding === 'function') cwRenderRailCoding();
    if (codingChanged && typeof cwSyncCodingWorkbenchStatus === 'function') cwSyncCodingWorkbenchStatus(cw.codingTasks);
    if (rosterChanged || threadsChanged) cwRenderMembers();
    if (cw.galleryOpen && typeof cwRenderGallery === 'function') cwRenderGallery();
    else if (added || rosterChanged || artifactsChanged || requestsChanged || historyChanged || workerLayoutChanged || wasBusy !== cw.busy) cwRenderMsgs(); else cwRenderProgress();
    cwRenderCodingActivity();
    if (workChanged || rosterChanged) cwRenderWork();
    if (foldersChanged) cwRenderFolders();
    if ((usageChanged || missionsChanged || subAgentsChanged || rosterChanged) && typeof cwRenderContextMeter === 'function') cwRenderContextMeter();
    cwRenderTyping();
    if (missionsChanged || subAgentsChanged) { cwRenderMissionBadge(); cwRenderInfo(); }
    if (rosterChanged || foldersChanged || (wasBusy && !cw.busy)) cwRenderInfo();
    cwRenderNow();
    cwShowDesktopHandoffs();
    if (added || rosterChanged || spaceChanged) cwPersistOfflineChat();
  }

  function cwPoll() {
    var cw = cwEnsure();
    var conv = cwActiveConv();
    if (!conv || S.active !== 'cowork') return Promise.resolve();
    if (typeof cwPollAppConnections === 'function') cwPollAppConnections();
    var convId = conv.id;
    var generation = cw.generation;
      var hasComputerStream = Boolean(cw.computerStream && cw.computerStream.readyState === 1);
      if (!hasComputerStream && (!cw.computersChecked || Date.now() - cw.computersChecked > 5000)) {
        cw.computersChecked = Date.now();
        var computerRevision = cw.computerRevision || 0;
        Promise.all(cwConvMembers(conv).map(function (a) {
          return api('/api/cowork/agents/' + encodeURIComponent(a.id) + '/computer').then(function (v) { return v && v.computer || null; });
        })).then(function (computers) {
          if (cw.active !== convId || cw.generation !== generation || S.active !== 'cowork' || (cw.computerRevision || 0) !== computerRevision) return;
          var clean = computers.filter(Boolean);
          if (JSON.stringify(cw.computers) !== JSON.stringify(clean)) { cw.computers = clean; cwRenderInfo(); }
        }).catch(function () {});
      }
    var connectingStream = Boolean(cw.stream && cw.stream.readyState === 0 && cw.streamStartedAt && Date.now() - cw.streamStartedAt < 1500);
    if (cw.streamOpen || connectingStream) return Promise.resolve();
    if (cw.pollPromise) return cw.pollPromise;
    var request = api('/api/cowork/conversations/' + encodeURIComponent(convId) + '/messages?after=' + cw.lastSeq + '&change=' + (cw.lastChange || 0) + '&rosterRevision=' + (cw.rosterRevision === undefined ? -1 : cw.rosterRevision) + '&thread=' + encodeURIComponent(cw.threadId || 'main')).then(function (d) {
      if (cw.active !== convId || cw.generation !== generation || S.active !== 'cowork' || cw.streamOpen) return;
      cwApplySnapshot(d);
    }).catch(function () {}).finally(function () { if (cw.pollPromise === request) cw.pollPromise = null; });
    cw.pollPromise = request;
    return request;
  }

  function cwRenderComposerAction() {
    var cw = cwEnsure(), input = $('cwInput'), send = $('cwSend'), stop = $('cwStop');
    if (!input || !send) return;
    var hasMessage = Boolean(input.value.trim() || (cw.pendingFiles || []).length);
    var stopMode = cw.busy && !hasMessage;
    var queueMode = cw.busy && hasMessage;
    var delivery = cw.delivery || 'steer', deliveryWrap = $('cwDelivery');
    if (deliveryWrap) {
      // Offer Steer/Queue/Ask as soon as you are typing; the choice only applies mid-run.
      deliveryWrap.hidden = !hasMessage;
      deliveryWrap.querySelectorAll('[data-cwdelivery]').forEach(function(button){button.setAttribute('aria-pressed',String(button.getAttribute('data-cwdelivery')===delivery));});
      $('cwDeliveryNote').textContent = cw.queued ? cw.queued + ' queued' : 'Work continues';
    }
    send.disabled = (!cw.busy && !hasMessage) || (cw.pendingFiles || []).some(function (file) { return file.loading; });
    send.classList.toggle('stop', stopMode);
    send.classList.toggle('queue', queueMode && delivery === 'queue');
    send.innerHTML = stopMode ? cwIcon('stop') : cwIcon('send');
    send.title = stopMode ? 'Stop the team' : queueMode ? delivery === 'queue' ? 'Queue this message' : delivery === 'question' ? 'Ask while the team works' : 'Steer the current task' : 'Send (Enter)';
    send.setAttribute('aria-label', stopMode ? 'Stop the team' : queueMode ? delivery === 'queue' ? 'Queue message' : delivery === 'question' ? 'Ask question' : 'Steer task' : 'Send message');
    send.onclick = stopMode ? cwStopRun : cwSend;
    if (stop) stop.hidden = !queueMode;
  }

  function cwRenderTyping() {
    cwRenderCleanActivity();
    var cw = cwEnsure();
    var headWorking = $('cwHeadWorking');
    if (headWorking) headWorking.hidden = !cw.busy;
    cwUpdateCharacterActivity();
    document.querySelectorAll('[data-cw-avatar]').forEach(function (node) {
      var id = node.getAttribute('data-cw-avatar');
      var member = cwAgentById(id);
      var psList = cw.progresses || (cw.progress ? [cw.progress] : []);
      var matchingProg = member ? psList.find(function (p) { return p && (p.agentId === id || p.agentName === member.name); }) : null;
      var isWork = Boolean(cw.busy && member && (matchingProg || cw.working === member.name));
      var hasOpenReq = Boolean(member && (cw.requests || []).some(function (r) { return r && r.status === 'open' && (!r.agentId || r.agentId === id); }));
      node.classList.toggle('working', isWork);
      if (node.closest && node.closest('#cwLive')) return;
      var av = typeof node.querySelector === 'function' ? node.querySelector('agent-avatar') : null;
      if (av && typeof driveAgentAvatar === 'function') {
        if (isWork) {
          var visReply = matchingProg && typeof cwVisibleReply === 'function' ? cwVisibleReply(matchingProg.text) : '';
          var isStreamReply = Boolean(visReply && !/^(?:Continuing automatically \(checkpoint \d+\)|Working(?:\u2026|\.\.\.)$)/.test(visReply));
          if (av.getAttribute && av.getAttribute('track-cursor') !== 'false') av.setAttribute('track-cursor', 'false');
          driveAgentAvatar(av, matchingProg ? {
            phase: matchingProg.tool ? 'working' : (isStreamReply ? 'responding' : (matchingProg.phase || 'thinking')),
            tool: matchingProg.tool,
            detail: matchingProg.detail,
            webUrl: matchingProg.webUrl,
            mcpServer: matchingProg.mcpServer,
            appService: matchingProg.appService,
            toolOk: matchingProg.toolOk,
            text: isStreamReply && !matchingProg.tool ? 'Responding…' : cwActivityLabel(matchingProg),
          } : 'Thinking…', true, { keepVisible: true });
        } else if (hasOpenReq) {
          if (av.getAttribute && av.getAttribute('track-cursor') !== 'false') av.setAttribute('track-cursor', 'false');
          driveAgentAvatar(av, { waiting: true, text: 'Waiting for your answers…' }, true, { keepVisible: true });
        } else {
          driveAgentAvatar(av, '', false, { keepVisible: true });
        }
      }
    });
    document.querySelectorAll('[data-quick-agent]').forEach(function (btn) {
      var qid = btn.getAttribute('data-quick-agent');
      var member = cwAgentById(qid);
      var subAgentsList = Array.isArray(cw.subAgents) ? cw.subAgents : (cw.subAgents && Array.isArray(cw.subAgents.nodes) ? cw.subAgents.nodes : []);
      var subWorking = Boolean(subAgentsList.some(function (sa) { return sa && sa.status === 'running' && (sa.agentId === qid || sa.agentName === (member && member.name)); }));
      var isWork = Boolean(member && (subWorking || (cw.busy && (
        cw.working === member.name ||
        (cw.progress && (cw.progress.agentId === qid || cw.progress.agentName === member.name)) ||
        (cw.progresses || []).some(function (p) { return p.agentId === qid || p.agentName === member.name; })
      ))));
      btn.classList.toggle('is-working', isWork);
      if (member) {
        var col = typeof cwCharacterColor === 'function' ? cwCharacterColor(typeof cwEffectiveAvatar === 'function' ? cwEffectiveAvatar(member) : member.avatar) : '';
        if (col && /^#[0-9a-f]{6}$/i.test(col)) btn.style.setProperty('--cw-agent-color', col);
      }
    });
    cwRenderComposerAction();
  }

  function cwStopRun() {
    var cw = cwEnsure();
    if (!cw.active) return;
    api('/api/cowork/conversations/' + encodeURIComponent(cw.active) + '/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      .then(function () { toast('Stopping the team…'); })
      .catch(function (e) { toast(e.message, true); });
  }

  function cwPostLocal(entry) {
    var cw = cwEnsure(), id = entry.payload.id;
    if (cw.messageLocks[id]) return Promise.resolve();
    cw.messageLocks[id] = true;
    entry.message.status = 'sending';
    cwRenderMsgs();
    function visible() { return cw.active === entry.conversationId && (cw.threadId || null) === (entry.payload.threadId || null); }
    return api('/api/cowork/conversations/' + encodeURIComponent(entry.conversationId) + '/messages', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry.payload)
    }).then(function (d) {
      if (d.message) {
        delete cw.outbox[id];
        if (visible()) { cwMergeMessage(d.message); cwPersistOfflineChat(); }
      }
    }).catch(function (e) {
      // A snapshot may already have confirmed storage despite a lost response.
      // Only an unconfirmed row replays POST; stored failures use /retry.
      if (cw.outbox[id] === entry) {
        entry.message.status = 'failed';
        if (visible()) {
          entry.payload.referencedMessageIds.forEach(function (ref) {
            if (!cw.removedMessages[entry.conversationId + '/' + ref] && cw.referencedMessageIds.indexOf(ref) < 0) cw.referencedMessageIds.push(ref);
          });
          cwRenderReferences();
        }
      }
      toast(e.message, true);
    }).finally(function () {
      delete cw.messageLocks[id];
      if (visible()) { cwRenderMsgs(); cwPoll(); }
    });
  }

  function cwSend() {
    var cw = cwEnsure(), input = $('cwInput');
    if (!input) return;
    var text = input.value.trim(), files = (cw.pendingFiles || []).slice();
    if (!files.length && /^\/(mission|workbench|pulse|compact|handoff|compare|connect|model)\b/i.test(text) && typeof cwRunSlashCommand === 'function') {
      if (cwRunSlashCommand(text)) return Promise.resolve();
    }
    if (files.some(function (file) { return file.loading||file.error; })) { toast('Finish or retry the attachments before sending'); return; }
    if (!text && !files.length) return;
    if (!cw.active) { toast('Open a chat first', true); return; }
    var id = crypto.randomUUID();
    var payload = { id: id, text: text, files: files, threadId: cw.threadId || null, referencedMessageIds: cw.referencedMessageIds.slice(), delivery: cw.busy ? (cw.delivery || 'steer') : undefined };
    if (cw.widgetRequest) payload.widgetRequest = cw.widgetRequest;
    if (cw.widgetRequest && cw.widgetRequest.mode === 'create') cw.widgetCreationPending = cw.active;
    var entry = { conversationId: cw.active, payload: payload, message: {
      id: id, text: text, role: 'user', via: 'web', ts: new Date().toISOString(),
      status: 'sending', revision: 0, attempt: 0, localOnly: true,
      threadId: payload.threadId, referencedMessageIds: payload.referencedMessageIds, files: files
    } };
    cw.outbox[id] = entry;
    cw.msgs.push(entry.message);
    cw.widgetRequest = null;
    cwRenderWidgetIntent();
    input.value = '';
    input.style.height = 'auto';
    cwSaveDraft();
    cw.pendingFiles = [];
    cw.referencedMessageIds = [];
    cwRenderPending();
    cwRenderReferences();
    return (typeof modelSelectionQueue!=='undefined'?modelSelectionQueue:Promise.resolve()).then(function(){return cwPostLocal(entry);});
  }
  function cwSendText(rawText) {
    var text = String(rawText == null ? '' : rawText).trim();
    if (!text || text.length > 4000) return false;
    var cw = cwEnsure();
    if (!cw.active) { toast('Open a chat first', true); return false; }
    var id = crypto.randomUUID();
    var payload = { id: id, text: text, files: [], threadId: cw.threadId || null, referencedMessageIds: [], delivery: cw.busy ? (cw.delivery || 'steer') : undefined };
    var entry = { conversationId: cw.active, payload: payload, message: {
      id: id, text: text, role: 'user', via: 'web', ts: new Date().toISOString(),
      status: 'sending', revision: 0, attempt: 0, localOnly: true,
      threadId: payload.threadId, referencedMessageIds: [], files: []
    } };
    cw.outbox[id] = entry;
    cw.msgs.push(entry.message);
    (typeof modelSelectionQueue!=='undefined'?modelSelectionQueue:Promise.resolve()).then(function(){return cwPostLocal(entry);});
    return true;
  }

  /** Tighten the draft with the helper before it is sent. */
  function cwRefineDraft() {
    var input = $('cwInput'), btn = $('cwRefine');
    if (!input) return;
    var text = input.value.trim();
    if (!text) { toast('Write the message first, then refine it', true); return; }
    if (btn) btn.disabled = true;
    api('/api/cowork/refine', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text, kind: 'prompt' }) })
      .then(function (d) {
        if (!d || typeof d.text !== 'string' || !d.text.trim()) return;
        input.value = d.text;
        input.dispatchEvent(new Event('input'));
        input.focus();
        toast('Refined — review it before sending.');
      })
      .catch(function (e) { toast(e.message, true); })
      .then(function () { if (btn) btn.disabled = false; });
  }

  // Mutation responses are scoped to their original view; late responses must
  // not inject a row into a different conversation/thread.
  function cwMutateMessage(m, method, suffix, body) {
    var cw = cwEnsure(), convId = cw.active, threadId = cw.threadId || null;
    if (cw.messageLocks[m.id]) return Promise.resolve(false);
    cw.messageLocks[m.id] = true;
    cwRenderMsgs();
    return api('/api/cowork/conversations/' + encodeURIComponent(convId) + '/messages/' + encodeURIComponent(m.id) + suffix, {
      method: method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (d) {
      if (method === 'DELETE') { cw.removedMessages[convId + '/' + m.id] = true; delete cw.outbox[m.id]; }
      if (cw.active === convId && (cw.threadId || null) === threadId) {
        if (method === 'DELETE') cwRemoveMessage(m.id);
        else if (d.message) cwMergeMessage(d.message);
      }
      return true;
    }).catch(function (e) {
      // A confirmed not-found is also a successful deletion of an unsent row;
      // network errors and active-message rejections must retain it.
      var missing = e.message === '404' || /^message not found$/i.test(e.message || '');
      try { missing = missing || /^message not found$/i.test(JSON.parse(e.message).error || ''); } catch (_) {}
      if (method === 'DELETE' && m.localOnly && missing) {
        delete cw.outbox[m.id];
        cw.removedMessages[convId + '/' + m.id] = true;
        if (cw.active === convId && (cw.threadId || null) === threadId) cwRemoveMessage(m.id);
        return true;
      }
      throw e;
    }).finally(function () {
      delete cw.messageLocks[m.id];
      if (cw.active === convId && (cw.threadId || null) === threadId) { cwRenderMsgs(); cwRenderReferences(); cwPoll(); }
    });
  }

  function cwMessageAction(action, id, trigger) {
    var cw = cwEnsure(), m = cwMessage(id);
    if (!m) return;
    if (action === 'copy') {
      if (typeof navigator === 'undefined' || !navigator.clipboard) { toast('Clipboard unavailable in this browser', true); return; }
      return navigator.clipboard.writeText(m.text || '').then(function () {
        if (trigger && trigger.classList && trigger.classList.contains('cw-quick-act')) {
          trigger.classList.add('is-copied');
          if (typeof cwIcon === 'function') trigger.innerHTML = cwIcon('check');
          setTimeout(function () {
            if (!trigger.isConnected) return;
            trigger.classList.remove('is-copied');
            if (typeof cwIcon === 'function') trigger.innerHTML = cwIcon('copy');
          }, 1400);
        }
        toast('Copied');
      }).catch(function (e) { toast(e.message, true); });
    }
    if (action === 'workbench') {
      if (typeof cwOpenWorkbench === 'function') {
        cwOpenWorkbench({ id: m.id, title: (m.agentName || 'Teammate') + ' reply', content: cwVisibleReply(m.text || '') });
      }
      return;
    }
    if (action === 'reference') {
      if (m.localOnly) return;
      if (cw.referencedMessageIds.indexOf(id) < 0) cw.referencedMessageIds.push(id);
      cwRenderReferences();
      var input = $('cwInput'); if (input) input.focus();
      return;
    }
    if (cwMessageActive(m)) return;
    if (action === 'edit' && m.role === 'user') return cwEditMessageModal(m);
    if (action === 'retry' && m.role === 'user' && m.status === 'failed') {
      if (cw.outbox[id]) return cwPostLocal(cw.outbox[id]);
      return cwMutateMessage(m, 'POST', '/retry', { attempt: m.attempt || 0 }).catch(function (e) { toast(e.message, true); });
    }
    if (action === 'delete' && confirm('Delete this message?')) {
      // Even an unconfirmed send may have reached the server. DELETE verifies
      // that it is not active before discarding the retained payload.
      return cwMutateMessage(m, 'DELETE', '').catch(function (e) { toast(e.message, true); });
    }
  }

  function cwEditMessageModal(m) {
    var cw = cwEnsure(), convId = cw.active, threadId = cw.threadId || null;
    var revision = m.revision || 0, local = !!m.localOnly;
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="cwEditTitle">' +
      '<div class="bar"><span id="cwEditTitle">Edit message</span><span style="flex:1"></span><button class="btn ghost" id="cwEditCancel">Cancel</button></div>' +
      '<div class="cw-body"><label for="cwEditText">Message</label><textarea id="cwEditText" rows="6"></textarea>' +
      '<div class="cw-note">Saving changes does not run the team. Attachments and references stay unchanged.</div></div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwEditSave">Save changes</button></div></div>';
    document.body.appendChild(modal);
    var input = modal.querySelector('#cwEditText'), save = modal.querySelector('#cwEditSave');
    input.value = m.text || '';
    function close() { modal.remove(); var composer = $('cwInput'); if (composer) composer.focus(); }
    modal.querySelector('#cwEditCancel').onclick = close;
    modal.onkeydown = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') {
        var first = modal.querySelector('#cwEditCancel'), last = save.disabled ? input : save;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    save.onclick = function () {
      var current = cwMessage(m.id), text = input.value.trim();
      if (cw.active !== convId || (cw.threadId || null) !== threadId || !current) { toast('This message is no longer open', true); close(); return; }
      if (cwMessageActive(current)) { toast('Wait until delivery finishes before editing', true); return; }
      if ((current.revision || 0) !== revision || !!current.localOnly !== local) { toast('Message changed. Reopen the editor for the latest version.', true); return; }
      if (!text && !(current.artifactIds || []).length && !(current.files || []).length) { toast('Enter a message', true); return; }
      if (local && cw.outbox[m.id]) {
        cw.outbox[m.id].payload.text = text;
        current.text = text;
        cwRenderMsgs(); close(); return;
      }
      save.disabled = true;
      return cwMutateMessage(current, 'PATCH', '', { text: text, revision: revision }).then(function (ok) {
        if (ok) close();
      }).catch(function (e) { toast(e.message, true); }).finally(function () { save.disabled = false; });
    };
    input.focus();
  }

  // ------------------- modals -------------------

  function cwCloudServerModal(onSaved) {
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML = '<div class="box" style="width:min(540px,calc(100vw - 32px))"><div class="bar"><strong>Add cloud server</strong><span style="flex:1"></span><button type="button" class="btn ghost" data-cancel>Cancel</button></div>' +
      '<form class="cw-body"><label style="display:block;margin-bottom:14px">Server name<input style="display:block;width:100%;margin-top:6px" name="label" required placeholder="My VPS" autocomplete="off"></label><label style="display:block;margin-bottom:14px">SSH address<input style="display:block;width:100%;margin-top:6px" name="address" type="url" required placeholder="ssh://user@host:22" autocomplete="off" spellcheck="false"></label><label style="display:block;margin-bottom:14px">SSH password<input style="display:block;width:100%;margin-top:6px" name="password" type="password" required autocomplete="new-password"></label>' +
      '<label style="display:block;margin-bottom:14px">Private computer quota directory<input style="display:block;width:100%;margin-top:6px" name="computerQuotaRoot" placeholder="/srv/gitu-computers" autocomplete="off"></label><p class="cw-note">Company computers require a Linux server with XFS project quotas, Node 22.22.3+, xfsprogs and quota administrator permissions. Leave this blank for existing Cowork computers without a disk quota.</p>' +
      '<button type="button" class="btn ghost" data-check>Check server identity</button><p class="cw-note" data-fingerprint hidden style="overflow-wrap:anywhere"></p><label data-confirm hidden><input name="confirm" type="checkbox" style="width:auto"> This fingerprint matches my hosting console or known server key.</label><p data-error role="alert" style="color:var(--err)" hidden></p><button type="submit" class="btn dark" data-connect disabled>Connect server</button></form></div>';
    document.body.appendChild(modal);
    var form = modal.querySelector('form'), address = form.elements.address, check = modal.querySelector('[data-check]'), connect = modal.querySelector('[data-connect]');
    var fingerprint = '', checkedAddress = '', busy = false;
    function update() { connect.disabled = busy || !fingerprint || !form.elements.confirm.checked || checkedAddress !== address.value.trim(); }
    function error(message) { var el = modal.querySelector('[data-error]'); el.textContent = message || ''; el.hidden = !message; }
    modal.querySelector('[data-cancel]').onclick = function () { modal.remove(); };
    address.oninput = function () { fingerprint = ''; checkedAddress = ''; form.elements.confirm.checked = false; modal.querySelector('[data-confirm]').hidden = true; modal.querySelector('[data-fingerprint]').hidden = true; update(); };
    form.elements.confirm.onchange = update;
    check.onclick = function () {
      if (!address.reportValidity()) return;
      var target = address.value.trim();
      check.disabled = true; fingerprint = ''; form.elements.confirm.checked = false; update(); error('');
      api('/api/cowork/cloud-servers/host-key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseUrl: target }) }).then(function (result) {
        if (!modal.isConnected || target !== address.value.trim()) return;
        checkedAddress = target; fingerprint = result.hostFingerprint;
        modal.querySelector('[data-fingerprint]').textContent = fingerprint; modal.querySelector('[data-fingerprint]').hidden = false; modal.querySelector('[data-confirm]').hidden = false;
      }).catch(function (e) { error(e.message); }).finally(function () { check.disabled = false; update(); });
    };
    form.onsubmit = function (event) {
      event.preventDefault();
      if (connect.disabled || !form.reportValidity()) return;
      busy = true; check.disabled = true; update(); error('');
      api('/api/cowork/cloud-servers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: form.elements.label.value.trim(), baseUrl: checkedAddress, password: form.elements.password.value, hostFingerprint: fingerprint, computerQuotaRoot: form.elements.computerQuotaRoot.value.trim() }) }).then(function (result) {
        form.elements.password.value = '';
        var cw = cwEnsure(); cw.cloudServers = (cw.cloudServers || []).filter(function (server) { return server.id !== result.server.id; }).concat([result.server]);
        modal.remove(); onSaved(result.server);
      }).catch(function (e) { error(e.message); }).finally(function () { busy = false; check.disabled = false; update(); });
    };
    form.elements.label.focus();
  }

  function cwCreatePikpamTeam(modal, triggerBtn) {
    var cw = cwEnsure();
    var specs = typeof PIKPAM_READY_AGENTS !== 'undefined' && Array.isArray(PIKPAM_READY_AGENTS) ? PIKPAM_READY_AGENTS : CW_TEMPLATES;
    if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = 'Creating 10 agents…'; }
    var existingByName = Object.create(null);
    (cw.agents || []).forEach(function (a) { if (a && a.name) existingByName[String(a.name).toLowerCase()] = a; });
    var selParts = String(S.sel && S.sel.model || '').split('::');
    var activeProv = selParts[0] || 'pikrouter';
    var activeModel = selParts[0] ? selParts.slice(1).join('::') : '';
    var memberIds = [];
    var chiefId = '';
    var failedCount = 0;
    var firstError = '';
    var pChain = Promise.resolve();
    specs.forEach(function (spec) {
      pChain = pChain.then(function () {
        var existing = existingByName[String(spec.name || '').toLowerCase()];
        if (existing && existing.id) {
          memberIds.push(existing.id);
          if (spec.chiefOfStaff && !chiefId) chiefId = existing.id;
          return null;
        }
        return api('/api/cowork/agents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: spec.name,
            tagline: spec.tagline || '',
            description: spec.description || '',
            systemPrompt: spec.systemPrompt || spec.prompt || '',
            avatar: spec.avatar || { shape: spec.shape || 'dot-orb', color: spec.color || '#ff6b57' },
            provider: activeProv,
            model: activeModel,
            skills: Array.isArray(spec.skills) ? spec.skills : [],
            allowShell: Boolean(spec.allowShell),
            allowWrites: spec.allowWrites !== false,
            allowConfig: Boolean(spec.allowConfig),
            useHostComputer: Boolean(spec.useHostComputer),
            chiefOfStaff: Boolean(spec.chiefOfStaff)
          })
        }).then(function (res) {
          if (res && res.agent && res.agent.id) {
            var existingAgent = cw.agents.some(function (a) { return a.id === res.agent.id; });
            cw.agents = existingAgent ? cw.agents.map(function (a) { return a.id === res.agent.id ? res.agent : a; }) : cw.agents.concat([res.agent]);
            if (res.conversation && !cw.convs.some(function (c) { return c.id === res.conversation.id; })) cw.convs.push(res.conversation);
            memberIds.push(res.agent.id);
            if (spec.chiefOfStaff && !chiefId) chiefId = res.agent.id;
          }
        }).catch(function (e) {
          failedCount += 1;
          if (!firstError) firstError = (e && e.message) || 'agent creation failed';
        });
      });
    });
    return pChain.then(function () {
      if (memberIds.length < 2) return null;
      return api('/api/cowork/conversations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'group', title: 'Pikpam Team', memberIds: memberIds, chiefId: chiefId || memberIds[0] })
      }).catch(function () { return null; });
    }).then(function (teamRes) {
      if (memberIds.length === 0) {
        if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = 'Create all 10 Pikpam agents'; }
        toast('Could not create the Pikpam team' + (firstError ? ': ' + firstError : ''), true);
        return;
      }
      if (modal && modal.isConnected) modal.remove();
      if (teamRes && teamRes.conversation) {
        if (!cw.convs.some(function (c) { return c.id === teamRes.conversation.id; })) cw.convs.push(teamRes.conversation);
        cwRenderRail();
        cwOpenConv(teamRes.conversation.id);
      } else {
        cwRenderRail();
        cwLoad(true);
      }
      if (memberIds.length >= specs.length) {
        toast('Created all ' + specs.length + ' Pikpam team agents');
      } else {
        toast('Created ' + memberIds.length + ' of ' + specs.length + ' Pikpam team agents' + (failedCount ? ' (' + failedCount + ' failed)' : ''));
      }
    }).catch(function (e) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = 'Create all 10 Pikpam agents'; }
      toast((e && e.message) || 'Could not create team', true);
    });
  }

  function cwAvatarImageUrl(shape) {
    var html = cwAvaImg({ shape: shape || 'dot-orb' });
    var match = /src="([^"]+)"/.exec(html);
    return match ? match[1] : '/characters/orb.png?v=opendots1';
  }

  function cwRegisterHostBridge() {
    if (typeof window === 'undefined') return;
    var host = window.__gituHost = window.__gituHost || {};
    host.ensureCowork = cwEnsure;
    host.selectAgent = cwSelectAgent;
    host.openDm = cwOpenDm;
    host.openConv = cwOpenConv;
    host.renderRail = cwRenderRail;
    host.applyCharacterTheme = function () { if (typeof cwApplyCharacterTheme === 'function') cwApplyCharacterTheme(); };
    host.renderInfo = cwRenderInfo;
    host.activeConv = cwActiveConv;
    host.getAvatarImageUrl = cwAvatarImageUrl;
    host.getCharacterColor = function (avatar) { return typeof cwCharacterColor === 'function' ? cwCharacterColor(avatar) : ''; };
    host.getCharacterFilter = function (avatar) { return typeof cwCharacterFilter === 'function' ? cwCharacterFilter(avatar) : ''; };
    host.getConstants = function () {
      return {
        shapes: CW_SHAPES || ['dot-orb'],
        characterNames: typeof CW_CHARACTER_NAMES !== 'undefined' ? CW_CHARACTER_NAMES : {},
        characterPalette: typeof CW_CHARACTER_PALETTE !== 'undefined' ? CW_CHARACTER_PALETTE : [],
        templates: CW_TEMPLATES || []
      };
    };
    host.openCloudServerModal = cwCloudServerModal;
    host.refreshCowork = function (force) { return cwLoad(Boolean(force)); };
    host.sendCoworkText = cwSendText;
    host.onProfileOpened = function (agentId, section) {
      var cw = cwEnsure();
      cw.profileAgentId = agentId;
      cw.profileOpen = true;
      cw.profileSection = section || 'personality';
      cw.profileRevision = (cw.profileRevision || 0) + 1;
      if (typeof cwApplyCharacterTheme === 'function') cwApplyCharacterTheme();
    };
    host.onProfileClosed = function () {
      var cw = cwEnsure();
      cw.profileOpen = false;
      cw.profileRevision = (cw.profileRevision || 0) + 1;
      if (typeof cwApplyCharacterTheme === 'function') cwApplyCharacterTheme();
      cwRenderRail();
      cwRenderInfo();
    };
  }
  cwRegisterHostBridge();

  function cwAgentModal(agent) {
    if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.openEditAgent === 'function') {
      window.__gituAstryx.openEditAgent(agent || null);
      return;
    }
    var cw = cwEnsure();
    var isEdit = Boolean(agent && agent.id);
    // Gateways (Telegram/Discord) live on the agent's DM conversation. Find it
    // so the Edit-teammate modal can mirror and save them without a schema change.
    var dmConv = null;
    if (isEdit) dmConv = cw.convs.find(function (c) { return c.kind === 'dm' && c.memberIds[0] === agent.id; }) || null;
    var dmGw = dmConv ? cwAgentGatewayHtml(dmConv) : null;
    var d = {
      name: agent ? agent.name : '',
      tagline: agent ? agent.tagline : '',
      systemPrompt: agent ? agent.systemPrompt : '',
      avatar: {
        color: agent && agent.avatar && agent.avatar.color ? agent.avatar.color : '#ff6b57',
        shape: agent ? cwAvatarShape(agent.avatar && agent.avatar.shape, agent.avatar && agent.avatar.color) : 'dot-orb',
        imageUrl: agent && agent.avatar && agent.avatar.imageUrl ? agent.avatar.imageUrl : ''
      },
      pendingAvatarDataUrl: '',
      removeAvatar: false,
      provider: agent ? (agent.provider || '') : ((S.sel.model || '').split('::')[0] || ((S.models || []).some(function (p) { return p && p.id === 'pikrouter'; }) ? 'pikrouter' : '')),
      model: agent ? (agent.model || '') : (S.sel.model || '').split('::').slice(1).join('::'),
      effort: agent ? (agent.effort || '') : '',
      skills: agent ? (agent.skills || []).slice() : ['browser-workflow'],
      allowShell: agent ? Boolean(agent.allowShell) : false,
      allowWrites: agent ? Boolean(agent.allowWrites) : false,
      allowConfig: agent ? Boolean(agent.allowConfig) : false,
      useHostComputer: agent ? Boolean(agent.useHostComputer) : true,
      computerMode: agent && agent.cloudConnectionId ? 'cloud' : agent && !agent.useHostComputer ? 'private' : 'local',
      cloudConnectionId: agent ? agent.cloudConnectionId || '' : '',
      chiefOfStaff: agent ? Boolean(agent.chiefOfStaff) : false,
      delegateOnly: agent ? Boolean(agent.delegateOnly) : false
    };
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal cw-agent-editor';
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13px">' + (isEdit ? 'Edit teammate' : 'New teammate') + '</span><span style="flex:1"></span><button class="btn ghost" id="cwAmCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        (!isEdit ? '<section class="cw-editor-section"><h2>Pikpam Ready-Made Agents &amp; Full Team</h2><p class="cw-note" style="margin-bottom:10px">Pick any of the 10 pikpam.com specialists to prefill this agent, launch all 10 as a team, or enter custom details below.</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><button type="button" class="btn dark" id="cwAmCreateTeam">Create all 10 Pikpam agents (Team)</button></div><div class="cw-templates">' + CW_TEMPLATES.map(function (t, i) { return '<button type="button" data-template="' + i + '" title="' + esc(t.tagline || t.label) + '">' + esc(t.label) + '</button>'; }).join('') + '</div></section>' : '') +
        '<section class="cw-editor-section"><h2>Identity &amp; character</h2>' +
        '<div class="cw-2col"><div><label>Name — yours to choose</label><input type="text" id="cwAmName" value="' + esc(d.name) + '" placeholder="e.g. Atlas, Vera, Rex…"></div>' +
        '<div><label>Role / tagline</label><input type="text" id="cwAmTag" value="' + esc(d.tagline) + '" placeholder="Backend engineer"></div></div>' +
        '<label for="cwAmDescription">Description</label><textarea id="cwAmDescription" placeholder="What will this teammate help you with?">'+esc(agent&&agent.description||'')+'</textarea><label>Character</label>' +
        '<div class="cw-avrow">' +
          '<span class="cw-avprev" id="cwAmAvaWrap">' + cwAvaImg(d.avatar) + '</span>' +
          '<div class="cw-avopts">' +
            '<div class="cw-shapes" id="cwAmShapes" role="group" aria-label="Teammate character">' + CW_SHAPES.map(function (s) { return '<button type="button" data-shape="' + s + '" aria-pressed="' + (s === d.avatar.shape) + '"' + (s === d.avatar.shape ? ' class="cur"' : '') + '><span class="cw-shape-preview">' + cwAvaImg({ shape: s }) + '</span>' + CW_CHARACTER_NAMES[s] + '</button>'; }).join('') + '</div>' +
            '<div class="cw-avhint">Choose a plush teammate. Its activity follows the work in your chat.</div>' +
            '<div class="cw-character-color"><label for="cwAmColor">Character &amp; chat color</label><input type="color" id="cwAmColor" value="'+cwCharacterColor(d.avatar)+'" aria-label="Character and chat color"><div class="cw-colors" role="group" aria-label="Character colors">'+CW_CHARACTER_PALETTE.map(function(choice){return '<button type="button" data-character-color="'+choice[1]+'" style="background:'+choice[1]+'" aria-label="'+choice[0]+' character color" title="'+choice[0]+'" aria-pressed="'+(d.avatar.color===choice[1])+'"></button>';}).join('')+'</div></div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">' +
              '<input type="file" id="cwAmAvatarFile" accept="image/png,image/jpeg,image/webp" hidden>' +
              '<button type="button" class="btn ghost" id="cwAmUploadPhoto">' + (d.avatar.imageUrl ? 'Change photo' : 'Upload custom photo') + '</button>' +
              '<button type="button" class="btn ghost" id="cwAmRemovePhoto"' + (d.avatar.imageUrl ? '' : ' hidden') + '>Use plush</button>' +
              '<button type="button" class="cw-preview-work" id="cwAmWork" aria-pressed="false">Preview working animation</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '</section><section class="cw-editor-section"><h2>Personality &amp; working style</h2>' +
        (!isEdit ? '<label>Quick templates — fill role, instructions &amp; permissions</label><div class="cw-templates">' + CW_TEMPLATES.map(function (t, i) { return '<button type="button" data-template="' + i + '">' + esc(t.label) + '</button>'; }).join('') + '</div>' : '') +
        '<label>Personality &amp; instructions (the system prompt)</label><textarea id="cwAmPrompt" placeholder="Who is this agent, how does it think and answer?">' + esc(d.systemPrompt) + '</textarea>' +
        '</section><section class="cw-editor-section"><h2>Model &amp; capabilities</h2>' +
        '<div class="cw-2col"><div><label>Model provider</label><select id="cwAmProv"><option value="">Server default</option>' + (S.models || []).slice().sort(function (a, b) { return Number(providerIsUsable(b)) - Number(providerIsUsable(a)); }).map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === d.provider ? ' selected' : '') + '>' + esc(p.label || p.id) + '</option>'; }).join('') + '</select></div>' +
        '<div><label for="cwAmModel">Model</label><input type="text" id="cwAmModelSearch" placeholder="Search models…" aria-label="Search models for the selected provider" aria-controls="cwAmModel" autocomplete="off" spellcheck="false" style="margin-bottom:6px"><select id="cwAmModel" aria-describedby="cwAmModelCount"><option value="">Provider default</option></select><div id="cwAmModelCount" class="meta" role="status" aria-live="polite"></div></div></div>' +
        '<div class="cw-2col"><div><label>Effort</label><select id="cwAmEffort"><option value="">default</option><option value="low"' + (d.effort === 'low' ? ' selected' : '') + '>low</option><option value="medium"' + (d.effort === 'medium' ? ' selected' : '') + '>medium</option><option value="high"' + (d.effort === 'high' ? ' selected' : '') + '>high</option><option value="max"' + (d.effort === 'max' ? ' selected' : '') + '>max</option></select></div>' +
        '<div><label>Chief of staff</label><div class="cw-check" style="margin-top:8px"><input type="checkbox" id="cwAmChief"' + (d.chiefOfStaff ? ' checked' : '') + '> <span>Preselect as chief in new groups</span></div><button type="button" class="btn ghost" id="cwAmChiefConfig" style="margin-top:6px;font-size:11.5px;padding:4px 8px">Authority &amp; decision log…</button></div></div>' +
        '<label>Skills (loaded from the shared skill library)</label><div class="cw-skills" id="cwAmSkills">' +
          (cw.skills.length ? cw.skills.map(function (s) { return '<button data-skill="' + esc(s.name) + '"' + (d.skills.indexOf(s.name) >= 0 ? ' class="on"' : '') + '>' + esc(s.name) + '</button>'; }).join('') : '<span style="font-size:11.5px;color:var(--faint)">No skills defined yet — create them in Settings or by asking Gitu in a task.</span>') + '</div>' +
        '</section><section class="cw-editor-section"><h2>Permissions &amp; computer</h2><p class="cw-note">Choose the access this teammate needs for its work.</p>' +
        '<div class="cw-perm">' +
          '<label><input type="checkbox" id="cwAmShell"' + (d.allowShell ? ' checked' : '') + '> Allow run_command</label>' +
          '<label><input type="checkbox" id="cwAmWrites"' + (d.allowWrites ? ' checked' : '') + '> Allow file writes</label>' +
          '<label><input type="checkbox" id="cwAmConfig"' + (d.allowConfig ? ' checked' : '') + '> Allow tool setup (add MCP servers, create skills, manage connections, create projects)</label>' +
          '<label><input type="checkbox" id="cwAmDeleg"' + (d.delegateOnly ? ' checked' : '') + '> Delegate work only (route files, commands, documents and app actions to capable teammates)</label>' +
        '</div>' +
        '<label for="cwAmComputer">Computer</label><select id="cwAmComputer"><option value="local"' + (d.computerMode === 'local' ? ' selected' : '') + '>My computer</option><option value="cloud"' + (d.computerMode === 'cloud' ? ' selected' : '') + '>Cloud computer</option><option value="private"' + (d.computerMode === 'private' ? ' selected' : '') + '>Private desktop on this computer</option></select>' +
        '<div id="cwAmCloud"' + (d.computerMode !== 'cloud' ? ' hidden' : '') + '><label for="cwAmCloudServer">Cloud server</label><select id="cwAmCloudServer"></select><button type="button" class="btn ghost" id="cwAmCloudAdd" style="margin-top:8px">Add cloud server</button></div>' +
        '<div class="cw-note" id="cwAmComputerNote"></div>' +
        '</section>' + (dmGw ? '<section class="cw-editor-section"><h2>Chat gateways</h2>'+dmGw.html+'</section>' : '') +
      '</div>' +
      '<div class="cw-foot"><button class="btn ghost" id="cwAmDel"' + (isEdit ? '' : ' hidden') + '>Delete</button><span style="flex:1"></span><button class="btn dark" id="cwAmSave">' + (isEdit ? 'Save changes' : 'Create teammate') + '</button></div></div>';
    document.body.appendChild(modal);
    var computerSel = modal.querySelector('#cwAmComputer');
    var cloudSel = modal.querySelector('#cwAmCloudServer');
    function renderCloudServers(selected) {
      var servers = cw.cloudServers || [];
      cloudSel.innerHTML = '<option value="">Choose a server…</option>' + servers.map(function (server) { return '<option value="' + esc(server.id) + '"' + (server.id === selected ? ' selected' : '') + (!server.hasCredential ? ' disabled' : '') + '>' + esc(server.label) + ' · ' + esc(server.host) + (!server.hasCredential ? ' (reconnect required)' : '') + '</option>'; }).join('');
      if (selected && !servers.some(function (server) { return server.id === selected; })) cloudSel.innerHTML += '<option value="' + esc(selected) + '" selected disabled>Saved server is missing — reconnect it</option>';
    }
    function updateComputerChoice() {
      modal.querySelector('#cwAmCloud').hidden = computerSel.value !== 'cloud';
      modal.querySelector('#cwAmComputerNote').textContent = computerSel.value === 'cloud' ? 'A private Linux desktop on your server. You and the teammate can use the same screen, hand off control, and share files. The server needs Docker. Cloud tasks stay on the selected server.' : computerSel.value === 'private' ? 'A separate Linux desktop on this computer. Requires Docker here. Files and browser sessions are kept when stopped.' : 'Uses this Gitu app’s local workspace and browser. Docker is not required. Shell and file changes follow the permissions above.';
    }
    computerSel.onchange = updateComputerChoice;
    renderCloudServers(d.cloudConnectionId);
    updateComputerChoice();
    modal.querySelector('#cwAmCloudAdd').onclick = function () { cwCloudServerModal(function (server) { renderCloudServers(server.id); }); };
    var chiefCfgBtn = modal.querySelector('#cwAmChiefConfig');
    if (chiefCfgBtn) chiefCfgBtn.onclick = function () { if (typeof cwChiefModal === 'function') cwChiefModal(); };
    if (dmGw) dmGw.bind();
    var customColorPicked = Boolean(isEdit && agent && agent.avatar && /^#[0-9a-f]{6}$/i.test(agent.avatar.color || '') && agent.avatar.color.toLowerCase() !== CW_DOT_COLORS[d.avatar.shape]);
    function refreshPreview() {
      var wrap = modal.querySelector('#cwAmAvaWrap');
      var previewAvatar = { shape: d.avatar.shape, color: d.avatar.color, imageUrl: d.removeAvatar ? '' : (d.pendingAvatarDataUrl || d.avatar.imageUrl || '') };
      if (wrap) wrap.innerHTML = cwAvaImg(previewAvatar);
      var upBtn = modal.querySelector('#cwAmUploadPhoto'), rmBtn = modal.querySelector('#cwAmRemovePhoto');
      if (upBtn) upBtn.textContent = previewAvatar.imageUrl ? 'Change photo' : 'Upload custom photo';
      if (rmBtn) rmBtn.hidden = !previewAvatar.imageUrl;
      modal.querySelectorAll('[data-shape]').forEach(function (x) {
        var cur = x.getAttribute('data-shape') === d.avatar.shape;
        x.classList.toggle('cur', cur);
        x.setAttribute('aria-pressed', String(cur));
      });
      modal.querySelector('#cwAmColor').value=cwCharacterColor(d.avatar);
      modal.querySelectorAll('[data-character-color]').forEach(function(button){button.setAttribute('aria-pressed',String(button.getAttribute('data-character-color')===d.avatar.color));});
    }
    var avatarFileInput = modal.querySelector('#cwAmAvatarFile');
    var uploadPhotoBtn = modal.querySelector('#cwAmUploadPhoto');
    var removePhotoBtn = modal.querySelector('#cwAmRemovePhoto');
    if (uploadPhotoBtn && avatarFileInput) {
      uploadPhotoBtn.onclick = function () { avatarFileInput.click(); };
      avatarFileInput.onchange = function () {
        var file = avatarFileInput.files && avatarFileInput.files[0];
        avatarFileInput.value = '';
        if (!file) return;
        if (['image/png', 'image/jpeg', 'image/webp'].indexOf(file.type) < 0) { toast('Please choose a PNG, JPEG, or WebP image.', true); return; }
        if (file.size > 4 * 1024 * 1024) { toast('Avatar image must be 4 MB or smaller.', true); return; }
        var reader = new FileReader();
        reader.onload = function () {
          if (typeof reader.result !== 'string') return;
          d.pendingAvatarDataUrl = reader.result;
          d.removeAvatar = false;
          refreshPreview();
        };
        reader.readAsDataURL(file);
      };
    }
    if (removePhotoBtn) {
      removePhotoBtn.onclick = function () {
        d.pendingAvatarDataUrl = '';
        d.removeAvatar = true;
        refreshPreview();
      };
    }
    modal.querySelector('#cwAmColor').oninput=function(){customColorPicked=true;d.avatar.color=cwCharacterColor({shape:d.avatar.shape,color:this.value});refreshPreview();};
    modal.querySelectorAll('[data-character-color]').forEach(function(button){button.onclick=function(){customColorPicked=true;d.avatar.color=button.getAttribute('data-character-color');refreshPreview();};});
    modal.querySelector('#cwAmWork').onclick = function () {
      var working = this.getAttribute('aria-pressed') !== 'true';
      this.setAttribute('aria-pressed', String(working));
      this.textContent = working ? 'Preview idle animation' : 'Preview working animation';
      modal.querySelector('#cwAmAvaWrap').classList.toggle('working', working);
    };
    modal.querySelectorAll('[data-shape]').forEach(function (b) {
      b.onclick = function () {
        d.avatar.shape = b.getAttribute('data-shape');
        if (!customColorPicked) d.avatar.color = CW_DOT_COLORS[d.avatar.shape];
        modal.querySelectorAll('[data-shape]').forEach(function (x) { x.classList.remove('cur'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('cur');
        b.setAttribute('aria-pressed', 'true');
        refreshPreview();
      };
    });
    var createTeamBtn = modal.querySelector('#cwAmCreateTeam');
    if (createTeamBtn) {
      createTeamBtn.onclick = function () { cwCreatePikpamTeam(modal, createTeamBtn); };
    }
    modal.querySelectorAll('[data-template]').forEach(function (b) {
      b.onclick = function () {
        var t = CW_TEMPLATES[Number(b.getAttribute('data-template'))];
        if (!t) return;
        $('cwAmPrompt').value = t.prompt;
        var nameInput = $('cwAmName');
        if (t.name && nameInput && (!nameInput.value.trim() || nameInput.value.trim() === d._autoFilledName)) {
          nameInput.value = t.name;
          d._autoFilledName = t.name;
        }
        if (t.tagline) $('cwAmTag').value = t.tagline;
        if (t.description && $('cwAmDescription')) $('cwAmDescription').value = t.description;
        if (t.shape) { d.avatar.shape = t.shape; d.avatar.color = t.color || CW_DOT_COLORS[t.shape] || d.avatar.color; refreshPreview(); }
        if (typeof t.allowShell === 'boolean') $('cwAmShell').checked = t.allowShell;
        if (typeof t.allowWrites === 'boolean') $('cwAmWrites').checked = t.allowWrites;
        if (typeof t.allowConfig === 'boolean') $('cwAmConfig').checked = t.allowConfig;
        $('cwAmDeleg').checked = Boolean(t.delegateOnly);
        $('cwAmChief').checked = Boolean(t.chiefOfStaff || t.label === 'Coordinator');
        if (Array.isArray(t.skills)) {
          d.skills = t.skills.slice();
          modal.querySelectorAll('[data-skill]').forEach(function (sb) {
            sb.classList.toggle('on', d.skills.indexOf(sb.getAttribute('data-skill')) >= 0);
          });
        }
      };
    });
    modal.querySelectorAll('[data-skill]').forEach(function (b) {
      b.onclick = function () {
        var s = b.getAttribute('data-skill');
        var i = d.skills.indexOf(s);
        if (i >= 0) { d.skills.splice(i, 1); b.classList.remove('on'); } else { d.skills.push(s); b.classList.add('on'); }
      };
    });
    var provSel = modal.querySelector('#cwAmProv');
    var modelSel = modal.querySelector('#cwAmModel');
    var modelSearch = modal.querySelector('#cwAmModelSearch');
    var modelCount = modal.querySelector('#cwAmModelCount');
    var fillModels = function () {
      var pid = provSel.value;
      var query = modelSearch.value;
      var group = catalogModelGroups(pid, query)[0];
      var matches = group ? group.models : [];
      var options = catalogSelectOptions(pid, d.model, query);
      // Filtering must not silently replace an existing choice with the default.
      if (d.model && !matches.some(function (m) { return m.id === d.model; })) {
        options = '<option value="' + esc(d.model) + '" selected>' + esc(d.model) + ' (current selection)</option>' + options;
      }
      modelSel.innerHTML = '<option value="">Provider default</option>' + options;
      modelSearch.disabled = !pid;
      modelCount.textContent = !pid ? 'Choose a provider to search models' :
        (matches.length ? matches.length + (matches.length === 1 ? ' model' : ' models') + (query.trim() ? ' match' : '') : 'No models match your search') +
        (d.model && !matches.some(function (m) { return m.id === d.model; }) ? ' · current selection kept' : '');
    };
    modelSearch.oninput = fillModels;
    provSel.onchange = function () { d.model = ''; modelSearch.value = ''; fillModels(); };
    modelSel.onchange = function () { d.model = modelSel.value; fillModels(); };
    fillModels();
    loadModelCatalog().then(function () {
      if (!modal.isConnected) return;
      var pid = provSel.value;
      d.model = modelSel.value || d.model;
      var provOptionsSource = S.models.slice().sort(function (a, b) { return Number(providerIsUsable(b)) - Number(providerIsUsable(a)); });
      provSel.innerHTML = '<option value="">Server default</option>' + provOptionsSource.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === pid ? ' selected' : '') + '>' + esc(p.label || p.id) + '</option>';
      }).join('');
      fillModels();
    }).catch(function () { if (modal.isConnected) toast('Could not refresh models; showing the last catalog', true); });
    modal.querySelector('#cwAmCancel').onclick = function () { modal.remove(); };
    modal.querySelector('#cwAmSave').onclick = function () {
      if (computerSel.value === 'cloud' && (!cloudSel.value || cloudSel.selectedOptions[0].disabled)) { toast('Choose a saved cloud server or add one first.', true); return; }
      var body = {
        id: isEdit ? agent.id : undefined,
        name: $('cwAmName').value,
        avatar: {
          shape: d.avatar.shape,
          color: d.avatar.color,
          imageUrl: d.removeAvatar ? '' : (d.avatar.imageUrl || undefined)
        },
        tagline: $('cwAmTag').value,
        description: $('cwAmDescription').value,
        systemPrompt: $('cwAmPrompt').value,
        provider: provSel.value,
        model: modelSel.value,
        effort: $('cwAmEffort').value,
        skills: d.skills,
        allowShell: $('cwAmShell').checked,
        allowWrites: $('cwAmWrites').checked,
        allowConfig: $('cwAmConfig').checked,
        useHostComputer: computerSel.value === 'local',
        cloudConnectionId: computerSel.value === 'cloud' ? cloudSel.value : '',
        chiefOfStaff: $('cwAmChief').checked,
        delegateOnly: $('cwAmDeleg').checked
      };
      api('/api/cowork/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (res) {
          var savedAgent = res.agent;
          var afterAvatar = Promise.resolve(savedAgent);
          if (d.pendingAvatarDataUrl && savedAgent && savedAgent.id) {
            afterAvatar = api('/api/cowork/agents/' + encodeURIComponent(savedAgent.id) + '/avatar', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ dataUrl: d.pendingAvatarDataUrl })
            }).then(function (up) { return (up && up.agent) || savedAgent; });
          } else if (d.removeAvatar && isEdit && savedAgent && savedAgent.id) {
            afterAvatar = api('/api/cowork/agents/' + encodeURIComponent(savedAgent.id) + '/avatar', { method: 'DELETE' })
              .then(function (rm) { return (rm && rm.agent) || savedAgent; });
          }
          return afterAvatar.then(function (finalAgent) {
            res.agent = finalAgent;
            return res;
          });
        })
        .then(function (res) {
          modal.remove();
          var cw2 = cwEnsure();
          var found = false;
          cw2.agents = cw2.agents.map(function (a) { if (a.id === res.agent.id) { found = true; return res.agent; } return a; });
          if (!found) cw2.agents.push(res.agent);
          if (res.conversation && !cw2.convs.some(function (c) { return c.id === res.conversation.id; })) cw2.convs.push(res.conversation);
          cwRenderRail();
          if(isEdit){if(cw2.profileOpen)cwRenderProfilePage();cwApplyCharacterTheme();cwRenderInfo();var active=cwActiveConv(),header=$('cwChatAvatar');if(header&&active&&active.kind==='dm'&&active.memberIds[0]===res.agent.id)header.innerHTML=cwAva(res.agent);}
          toast(isEdit ? 'Teammate updated' : res.agent.name + ' joined the team');
          if (!isEdit) cwOpenDm(res.agent.id);
        })
        .catch(function (e) { toast(e.message, true); });
    };
    var delBtn = modal.querySelector('#cwAmDel');
    if (isEdit && delBtn) {
      delBtn.onclick = function () {
        if (!confirm('Delete ' + agent.name + '?')) return;
        api('/api/cowork/agents/' + encodeURIComponent(agent.id), { method: 'DELETE' }).then(function () { modal.remove(); cwLoad(true); }).catch(function (e) { toast(e.message, true); });
      };
    }
    setTimeout(function () { var n = modal.querySelector('#cwAmName'); if (n && !isEdit) n.focus(); }, 0);
  }

  function cwGroupModal(preselectAgentId) {
    var cw = cwEnsure();
    if (cw.agents.length < 2) { toast('Create at least two teammates first — the + button in the rail.', true); cwAgentModal(null); return; }
    var chosen = [];
    var initialId = preselectAgentId || cw.selectedAgentId;
    if (initialId && cw.agents.some(function (a) { return a.id === initialId; })) chosen.push(initialId);
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13px">New group chat</span><span style="flex:1"></span><button class="btn ghost" id="cwGmCancel">Cancel</button></div>' +
      '<div class="cw-body">' +
        '<label>Group name</label><input type="text" id="cwGmTitle" placeholder="Product launch team">' +
        '<label>Members (pick at least two)</label>' +
        '<div class="cw-skills" id="cwGmMembers">' + cw.agents.map(function (a) { var on = chosen.indexOf(a.id) >= 0; return '<button type="button" data-id="' + esc(a.id) + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '">' + esc(a.name) + '</button>'; }).join('') + '</div>' +
        '<label>Chief of staff (optional — coordinates who answers)</label>' +
        '<select id="cwGmChief"></select>' +
      '</div>' +
      '<div class="cw-foot"><span style="flex:1"></span><button class="btn dark" id="cwGmSave">Create group</button></div></div>';
    document.body.appendChild(modal);
    var chiefSelect = modal.querySelector('#cwGmChief');
    var chiefChoice = '';
    var chiefTouched = false;
    function suggestedChief() {
      var candidate = cw.agents.filter(function (a) { return a.chiefOfStaff && chosen.indexOf(a.id) >= 0; })[0];
      return candidate ? candidate.id : '';
    }
    function renderChiefChoices() {
      if (!chiefTouched || (chiefChoice && chosen.indexOf(chiefChoice) < 0)) chiefChoice = suggestedChief();
      if (chiefChoice && chosen.indexOf(chiefChoice) < 0) chiefChoice = '';
      chiefSelect.innerHTML = '<option value="">No chief — default coordinator triages</option>' +
        cw.agents.filter(function (a) { return chosen.indexOf(a.id) >= 0; }).map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('');
      chiefSelect.value = chiefChoice;
    }
    modal.querySelectorAll('[data-id]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-id');
        var i = chosen.indexOf(id);
        if (i >= 0) { chosen.splice(i, 1); b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); } else { chosen.push(id); b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); }
        renderChiefChoices();
      };
    });
    chiefSelect.onchange = function () { chiefChoice = chiefSelect.value; chiefTouched = true; };
    renderChiefChoices();
    modal.querySelector('#cwGmCancel').onclick = function () { modal.remove(); };
    modal.querySelector('#cwGmSave').onclick = function () {
      if (chosen.length < 2) { toast('Pick at least two members', true); return; }
      var saveBtn = modal.querySelector('#cwGmSave');
      if (saveBtn.getAttribute('disabled')) return;
      saveBtn.setAttribute('disabled', 'disabled');
      api('/api/cowork/conversations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'group', title: $('cwGmTitle').value, memberIds: chosen, chiefId: chiefSelect.value }) })
        .then(function (d) {
          modal.remove();
          if (!cwEnsure().convs.some(function (c) { return c.id === d.conversation.id; })) cwEnsure().convs.push(d.conversation);
          if (typeof homeRenderSidebarAgentState === 'function') homeRenderSidebarAgentState();
          if (typeof S !== 'undefined' && S.active === 'cowork') { cwRenderRail(); cwOpenConv(d.conversation.id); }
          else if (typeof cwEnterWorkspace === 'function') { cwEnterWorkspace('conv', chosen[0], d.conversation.id); }
        })
        .catch(function (e) { saveBtn.removeAttribute('disabled'); toast(e.message, true); });
    };
    setTimeout(function () { var t = modal.querySelector('#cwGmTitle'); if (t) t.focus(); }, 0);
  }

  function cwChiefModal() {
    var existing = document.getElementById('cwChiefModalRoot');
    if (existing) existing.remove();
    var modal = document.createElement('div');
    modal.id = 'cwChiefModalRoot';
    modal.className = 'modal cw-modal';
    modal.innerHTML =
      '<div class="box" style="width:min(760px,94vw)">' +
        '<div class="bar"><span style="font-weight:600;font-size:13.5px">Chief of Staff · Authority &amp; Decision Log</span><span style="flex:1"></span><button type="button" class="btn ghost" id="cwChClose">Close</button></div>' +
        '<div style="display:flex;gap:6px;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--card2)">' +
          '<button type="button" class="btn dark" data-chtab="authority">Authority</button>' +
          '<button type="button" class="btn ghost" data-chtab="rules">Standing rules <span id="cwChRuleTabCount"></span></button>' +
          '<button type="button" class="btn ghost" data-chtab="decisions">Decision log <span id="cwChDecTabCount"></span></button>' +
        '</div>' +
        '<div class="cw-body" id="cwChBody"><div class="cw-note">Loading Chief of Staff settings…</div></div>' +
        '<div class="cw-foot"><span class="cw-note" style="margin:0;flex:1">High-impact actions (deploy, destructive commands, secrets, MCP/provider writes) always escalate.</span><button type="button" class="btn ghost" id="cwChRefresh">Refresh</button></div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.querySelector('#cwChClose').onclick = function () { modal.remove(); };
    var activeTab = 'authority';
    var state = { settings: null, presets: [], decisions: [] };

    function updateBadge() {
      var badge = document.getElementById('cwChiefRuleCount');
      if (!badge || !state.settings) return;
      var count = (state.settings.standingAnswers ? state.settings.standingAnswers.length : 0) + (state.settings.standingCommands ? state.settings.standingCommands.length : 0);
      if (count > 0) { badge.textContent = String(count); badge.hidden = false; }
      else { badge.textContent = ''; badge.hidden = true; }
    }

    function syncTabButtons() {
      modal.querySelectorAll('[data-chtab]').forEach(function (btn) {
        var on = btn.getAttribute('data-chtab') === activeTab;
        btn.className = 'btn ' + (on ? 'dark' : 'ghost');
      });
      var rc = modal.querySelector('#cwChRuleTabCount');
      var dc = modal.querySelector('#cwChDecTabCount');
      if (rc && state.settings) {
        var n = (state.settings.standingAnswers || []).length + (state.settings.standingCommands || []).length;
        rc.textContent = n > 0 ? '(' + n + ')' : '';
      }
      if (dc && state.decisions) {
        dc.textContent = state.decisions.length > 0 ? '(' + state.decisions.length + ')' : '';
      }
    }

    function renderTab() {
      syncTabButtons();
      var body = modal.querySelector('#cwChBody');
      if (!body || !state.settings) return;
      var st = state.settings;
      if (activeTab === 'authority') {
        var presets = state.presets.length ? state.presets : [
          { id: 'conservative', label: 'Conservative', description: 'Ask before running commands or approving plans.' },
          { id: 'balanced', label: 'Balanced', description: 'Auto-approve routine checks and verified short plans.' },
          { id: 'autonomous', label: 'Autonomous', description: 'Broader routine dev approvals; high-impact vetoes still escalate.' }
        ];
        var autoRevChecked = st.autoReviewPlans === false ? '' : ' checked';
        body.innerHTML =
          '<section class="cw-editor-section" style="margin-top:0"><h2>Authority preset</h2>' +
          '<div style="display:grid;gap:8px;margin-top:8px">' +
          presets.map(function (p) {
            var active = st.preset === p.id;
            return '<label style="display:flex;align-items:flex-start;gap:10px;margin:0;padding:10px 12px;border:1px solid ' + (active ? 'var(--accent)' : 'var(--border)') + ';border-radius:10px;background:var(--card2);text-transform:none;letter-spacing:0;font-weight:400;cursor:pointer">' +
              '<input type="radio" name="cwChPreset" value="' + esc(p.id) + '"' + (active ? ' checked' : '') + ' style="width:auto;margin:2px 0 0">' +
              '<span><strong style="display:block;font-size:13px;color:var(--text)">' + esc(p.label) + '</strong><span style="display:block;font-size:12px;color:var(--muted);margin-top:2px">' + esc(p.description) + '</span></span>' +
            '</label>';
          }).join('') +
          '</div></section>' +
          '<section class="cw-editor-section"><h2>Advisor &amp; Plan Limits</h2>' +
          '<div class="cw-perm">' +
            '<label><input type="checkbox" id="cwChAdvCoding"' + (st.advisorEnabled ? ' checked' : '') + '> Allow model advisor to answer delegated Coding questions when no rule applies</label>' +
            '<label><input type="checkbox" id="cwChAdvCowork"' + (st.coworkQuestionAdvisor ? ' checked' : '') + '> Allow model advisor to answer open Cowork question cards automatically</label>' +
            '<label><input type="checkbox" id="cwChAutoPlan"' + autoRevChecked + '> Automatically review verified plans (respecting step cap)</label>' +
          '</div>' +
          '<div class="cw-2col" style="margin-top:10px">' +
            '<div><label for="cwChMaxSteps">Max auto-reviewed plan steps</label><input type="text" id="cwChMaxSteps" value="' + esc(st.maxPlanSteps !== undefined ? String(st.maxPlanSteps) : '') + '" placeholder="Preset default (12 or 25)"></div>' +
            '<div><label for="cwChSpendFloor">Spend guard floor (USD)</label><input type="text" id="cwChSpendFloor" value="' + esc(st.spendFloorUsd !== undefined ? String(st.spendFloorUsd) : '') + '" placeholder="Preset default (e.g. 0.25)"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button type="button" class="btn dark" id="cwChSaveSettings">Save authority settings</button></div>' +
          '</section>';
        modal.querySelector('#cwChSaveSettings').onclick = function () {
          var sel = modal.querySelector('input[name="cwChPreset"]:checked');
          var stepsVal = modal.querySelector('#cwChMaxSteps').value.trim();
          var floorVal = modal.querySelector('#cwChSpendFloor').value.trim();
          var payload = {
            preset: sel ? sel.value : st.preset,
            advisorEnabled: Boolean(modal.querySelector('#cwChAdvCoding').checked),
            coworkQuestionAdvisor: Boolean(modal.querySelector('#cwChAdvCowork').checked),
            autoReviewPlans: Boolean(modal.querySelector('#cwChAutoPlan').checked),
            maxPlanSteps: stepsVal === '' ? null : Number(stepsVal),
            spendFloorUsd: floorVal === '' ? null : Number(floorVal)
          };
          api('/api/chief/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
            .then(function (r) { state.settings = r.settings; updateBadge(); toast('Chief of Staff settings saved'); renderTab(); })
            .catch(function (e) { toast(e.message, true); });
        };
        return;
      }

      if (activeTab === 'rules') {
        var ansRules = st.standingAnswers || [];
        var cmdRules = st.standingCommands || [];
        body.innerHTML =
          '<section class="cw-editor-section" style="margin-top:0"><h2>Standing question answers</h2>' +
          '<p class="cw-note" style="margin-top:2px">When a question matches one of these patterns, Chief of Staff answers automatically with your saved response.</p>' +
          (ansRules.length ? '<div style="display:grid;gap:6px;margin:10px 0">' + ansRules.map(function (r) {
            return '<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--card2)">' +
              '<div style="flex:1;min-width:0"><div style="font-size:12px;font-weight:600;color:var(--text);overflow-wrap:anywhere">' + esc(r.pattern) + '</div><div style="font-size:12px;color:var(--muted);overflow-wrap:anywhere">' + esc(r.answer) + '</div></div>' +
              '<button type="button" class="btn ghost" data-chdelans="' + esc(r.id) + '" style="font-size:11.5px;padding:4px 8px">Delete</button>' +
            '</div>';
          }).join('') + '</div>' : '<div class="cw-note" style="margin:8px 0">No standing answers saved yet. Check "Remember this answer for Chief of Staff" on any question card or add one below.</div>') +
          '<div class="cw-2col" style="margin-top:8px">' +
            '<div><label for="cwChAnsPat">Question pattern (text or /regex/)</label><input type="text" id="cwChAnsPat" placeholder="e.g. package manager"></div>' +
            '<div><label for="cwChAnsVal">Standing answer</label><input type="text" id="cwChAnsVal" placeholder="e.g. Use pnpm"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="btn dark" id="cwChAddAns">Add answer rule</button></div>' +
          '</section>' +
          '<section class="cw-editor-section"><h2>Standing routine commands</h2>' +
          '<p class="cw-note" style="margin-top:2px">Prefix-matched commands auto-approved during delegated runs. High-impact commands are blocked by safety vetoes.</p>' +
          (cmdRules.length ? '<div style="display:grid;gap:6px;margin:10px 0">' + cmdRules.map(function (r) {
            return '<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--card2)">' +
              '<div style="flex:1;min-width:0;font-family:var(--mono);font-size:12px;color:var(--text);overflow-wrap:anywhere">' + esc(r.prefix) + '</div>' +
              '<button type="button" class="btn ghost" data-chdelcmd="' + esc(r.id) + '" style="font-size:11.5px;padding:4px 8px">Delete</button>' +
            '</div>';
          }).join('') + '</div>' : '<div class="cw-note" style="margin:8px 0">No custom command prefixes saved yet.</div>') +
          '<div style="display:flex;gap:8px;align-items:flex-end;margin-top:8px">' +
            '<div style="flex:1"><label for="cwChCmdPrefix">Command prefix</label><input type="text" id="cwChCmdPrefix" placeholder="e.g. npm run verify"></div>' +
            '<button type="button" class="btn dark" id="cwChAddCmd">Add command rule</button>' +
          '</div>' +
          '</section>';
        body.querySelectorAll('[data-chdelans]').forEach(function (b) {
          b.onclick = function () {
            api('/api/chief/rules/answers/' + encodeURIComponent(b.getAttribute('data-chdelans')), { method: 'DELETE' })
              .then(function (r) { state.settings = r.settings; updateBadge(); toast('Answer rule removed'); renderTab(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
        body.querySelectorAll('[data-chdelcmd]').forEach(function (b) {
          b.onclick = function () {
            api('/api/chief/rules/commands/' + encodeURIComponent(b.getAttribute('data-chdelcmd')), { method: 'DELETE' })
              .then(function (r) { state.settings = r.settings; updateBadge(); toast('Command rule removed'); renderTab(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
        modal.querySelector('#cwChAddAns').onclick = function () {
          var pattern = modal.querySelector('#cwChAnsPat').value.trim();
          var answer = modal.querySelector('#cwChAnsVal').value.trim();
          api('/api/chief/rules/answers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pattern: pattern, answer: answer }) })
            .then(function (r) { state.settings = r.settings; updateBadge(); toast('Standing answer saved'); renderTab(); })
            .catch(function (e) { toast(e.message, true); });
        };
        modal.querySelector('#cwChAddCmd').onclick = function () {
          var prefix = modal.querySelector('#cwChCmdPrefix').value.trim();
          api('/api/chief/rules/commands', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefix: prefix }) })
            .then(function (r) { state.settings = r.settings; updateBadge(); toast('Standing command rule saved'); renderTab(); })
            .catch(function (e) { toast(e.message, true); });
        };
        return;
      }

      var decs = state.decisions || [];
      body.innerHTML =
        '<section class="cw-editor-section" style="margin-top:0"><h2>Recent Chief of Staff decisions</h2>' +
        (decs.length ? '<div style="display:grid;gap:8px;margin-top:10px">' + decs.map(function (d) {
          var action = d.decision && d.decision.action ? d.decision.action : 'unknown';
          var detail = d.decision && (d.decision.answer || d.decision.reason || d.decision.note) ? (d.decision.answer || d.decision.reason || d.decision.note) : '';
          var revoked = Boolean(d.revokedAt);
          return '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--card2)' + (revoked ? ';opacity:.65' : '') + '">' +
            '<div style="flex:1;min-width:0">' +
              '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:11px;color:var(--muted)">' +
                '<span class="chip">' + esc(d.surface) + '</span>' +
                '<span class="chip">' + esc(d.source) + '</span>' +
                '<span class="chip">' + esc(action) + '</span>' +
                (revoked ? '<span class="chip" style="color:var(--err,#c0392b)">Revoked</span>' : '') +
                '<span>' + esc(d.at ? d.at.replace('T', ' ').slice(0, 19) : '') + '</span>' +
              '</div>' +
              '<div style="font-size:12.5px;font-weight:600;color:var(--text);margin-top:5px;overflow-wrap:anywhere">' + esc(d.summary) + '</div>' +
              (detail ? '<div style="font-size:12px;color:var(--muted);margin-top:3px;overflow-wrap:anywhere">' + esc(detail) + '</div>' : '') +
            '</div>' +
            (!revoked ? '<button type="button" class="btn ghost" data-chrevoke="' + esc(d.id) + '" style="font-size:11.5px;padding:4px 8px">Revoke</button>' : '') +
          '</div>';
        }).join('') + '</div>' : '<div class="cw-note" style="margin-top:10px">No Chief of Staff decisions recorded yet.</div>') +
        '</section>';
      body.querySelectorAll('[data-chrevoke]').forEach(function (b) {
        b.onclick = function () {
          api('/api/chief/decisions/' + encodeURIComponent(b.getAttribute('data-chrevoke')) + '/revoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Revoked by user' }) })
            .then(function (r) {
              if (r.settings) state.settings = r.settings;
              state.decisions = state.decisions.map(function (item) { return item.id === r.decision.id ? r.decision : item; });
              updateBadge();
              toast('Decision revoked');
              renderTab();
            })
            .catch(function (e) { toast(e.message, true); });
        };
      });
    }

    function loadAll() {
      Promise.all([api('/api/chief/settings'), api('/api/chief/decisions?limit=50')])
        .then(function (res) {
          state.settings = res[0].settings;
          state.presets = res[0].presets || [];
          state.decisions = res[1].decisions || [];
          updateBadge();
          renderTab();
        })
        .catch(function (e) {
          var body = modal.querySelector('#cwChBody');
          if (body) body.innerHTML = '<div class="cw-note">' + esc(e.message || 'Could not load Chief of Staff state.') + '</div>';
        });
    }

    modal.querySelectorAll('[data-chtab]').forEach(function (btn) {
      btn.onclick = function () { activeTab = btn.getAttribute('data-chtab'); renderTab(); };
    });
    modal.querySelector('#cwChRefresh').onclick = loadAll;
    loadAll();
  }
  window.cwChiefModal = cwChiefModal;
`;

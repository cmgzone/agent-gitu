import { chromium } from 'playwright';
import { UI_HTML } from '../dist/server/ui.js';

const css = [...UI_HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
  .map((m) => m[1])
  .join('\n');

const markup = `
  <div class="run run-chat home-sky code-workspace"><div class="run-main"><div class="stream">
    <div class="usermsg" data-ubid="1"><div class="ub"><div class="umeta"><span class="nm">You</span><span class="tg">12:31</span></div>Please fix the left drawer offset and flatten the transcript.<div class="ubtns"></div></div></div>
    <div class="abubble"><span class="who">Agent Gitu</span><span class="txt">Working on the coding workspace.</span></div>
    <div class="tl-row tl-note-row"><div class="tl-body">Narration note row text.</div></div>
    <article class="agent-report"><header class="agent-report-heading"><b>Agent Gitu</b><span class="agent-report-status" data-status="complete">complete</span></header><div class="agent-report-body"><p>Finished the change.</p></div></article>
    <div class="working"><span class="wtext">Running tests</span></div>
    <details class="tool-group-details" open><summary><span class="tool-group-title">Edited 2 files</span></summary><div class="tool-group-list"></div></details>
  </div></div>
  <div class="cw-workbench-body is-coding"><div class="cw-wb-feed">
    <div class="cw-wb-msg is-user"><div class="cw-wb-msg-head"><span>You</span><span>12:32</span></div><div class="cw-wb-msg-body">Use one shell for coding.</div></div>
    <div class="cw-wb-msg is-agent"><div class="cw-wb-msg-head"><span>Agent Gitu</span><span>12:32</span></div><div class="cw-wb-msg-body">Investigating the drawer offset.</div></div>
    <div class="cw-wb-msg is-agent is-streaming"><div class="cw-wb-msg-head"><span>Agent Gitu</span></div><div class="cw-wb-msg-body">Streaming response.</div></div>
    <div class="cw-wb-step"><div class="cw-wb-step-row"><span class="cw-wb-step-ico">1</span><span class="cw-wb-step-title">Read files</span><span class="cw-wb-step-state">done</span></div><div class="cw-wb-step-why">Opened src/server/ui.ts</div></div>
  </div></div>
</div>`;

const html = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><style>${css}</style></head><body>${markup}</body></html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.setContent(html, { waitUntil: 'load' });

const report = await page.evaluate(() => {
  const read = (selector, props) => {
    const el = document.querySelector(selector);
    if (!el) return { selector, missing: true };
    const s = getComputedStyle(el);
    const out = { selector };
    for (const p of props) out[p] = s.getPropertyValue(p);
    return out;
  };
  return [
    read('.usermsg', ['display', 'justify-content']),
    read('.run-chat .usermsg .ub', ['background-color', 'border-radius', 'border-top-width', 'border-left-width', 'padding-left', 'font-size', 'max-width', 'box-shadow']),
    read('.run-chat .abubble', ['background-color', 'border-top-width', 'border-radius', 'box-shadow', 'font-size', 'line-height', 'padding-left']),
    read('.run-chat .tl-note-row .tl-body', ['font-size', 'line-height']),
    read('.run-chat .agent-report', ['background-color', 'border-top-width', 'box-shadow', 'font-size']),
    read('.run-chat .agent-report-body', ['font-size', 'line-height']),
    read('.run-chat .working', ['background-color', 'border-top-width', 'border-radius', 'box-shadow', 'font-size']),
    read('.run-chat .tool-group-details', ['background-color', 'border-top-width', 'box-shadow', 'padding-left']),
    read('.run-chat .stream', ['font-size']),
    read('.cw-wb-msg.is-user', ['background-color', 'border-top-width', 'border-left-width', 'border-radius', 'box-shadow', 'font-size', 'max-width']),
    read('.cw-wb-msg.is-agent', ['background-color', 'border-top-width', 'border-left-width', 'border-radius', 'box-shadow', 'font-size']),
    read('.cw-wb-msg-head', ['font-size', 'text-transform']),
    read('.cw-wb-step', ['background-color', 'border-radius', 'font-size', 'padding-top']),
  ];
});

console.log(JSON.stringify(report, null, 2));
await page.screenshot({ path: 'tmp-ui-verify/coding-flat-check.png', fullPage: true });
await browser.close();

/**
 * Interactive zero-Docker live laptop screen viewer served inside Cowork's
 * docked preview card and full Desktop modal (as well as mobile browsers).
 * Renders binary JPEG frames over WebSocket onto a high-DPI canvas, draws an
 * action overlay showing where the agent is clicking/typing, and forwards
 * human clicks/keys when control is active.
 */
/** Serialize a value for embedding in an inline script without allowing `</script>` breakout. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value ?? '').replace(/[<\u2028\u2029]/g, (ch) =>
    ch === '<' ? '\\u003c' : ch === '\u2028' ? '\\u2028' : '\\u2029',
  );
}

export function hostDesktopView(options: { agentId?: string; preview?: boolean } = {}): string {
  const agentId = scriptJson(options.agentId ?? '');
  const preview = JSON.stringify(Boolean(options.preview));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Agent Gitu · My Laptop</title><style>
html,body{width:100%;height:100%;margin:0;overflow:hidden;background:radial-gradient(90% 60% at 50% 0%,rgba(21,154,245,.14),transparent 55%),#071127;color:#eef4ff;font:13px/1.45 system-ui,-apple-system,sans-serif;user-select:none}
.hd-stage{position:relative;width:100%;height:100%;display:grid;place-items:center;overflow:hidden;outline:none}
.hd-wrap{position:relative;display:inline-flex;align-items:center;justify-content:center;max-width:100%;max-height:100%}
canvas#screen{display:block;max-width:100vw;max-height:100vh;width:auto;height:auto;object-fit:contain;background:#050b18;box-shadow:0 18px 50px rgba(0,0,0,.45)}
canvas#overlay{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#loading{position:fixed;inset:0;display:grid;place-items:center;padding:20px;background:radial-gradient(80% 55% at 50% 25%,rgba(25,216,244,.12),transparent 60%),#071127;z-index:5}
#loading[hidden]{display:none}
.hd-card{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;max-width:340px}
.hd-mark{width:52px;height:52px;border-radius:16px;padding:3px;background:linear-gradient(155deg,#142B62,#071127);border:1px solid rgba(58,120,255,.4);box-shadow:0 16px 36px -12px rgba(21,154,245,.55)}
.hd-mark svg{width:100%;height:100%;display:block}
.hd-title{font-size:15px;font-weight:600;color:#f4f8ff}
.hd-sub{font-size:12.5px;color:#9db2d4}
.hd-bar{width:140px;height:3px;border-radius:999px;background:rgba(58,120,255,.22);overflow:hidden;margin-top:4px}
.hd-bar i{display:block;width:45%;height:100%;border-radius:999px;background:linear-gradient(90deg,#19D8F4,#159AF5,#46E68A);animation:hdSlide 1.4s ease-in-out infinite}
@keyframes hdSlide{0%{transform:translateX(-110%)}100%{transform:translateX(240%)}}
.hd-pill{position:fixed;left:12px;bottom:12px;z-index:8;display:flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgba(7,17,39,.88);border:1px solid rgba(58,120,255,.4);color:#eaf2ff;font-size:12px;backdrop-filter:blur(8px);pointer-events:none;opacity:0;transform:translateY(6px);transition:opacity .18s ease,transform .18s ease;max-width:calc(100vw - 24px)}
.hd-pill[data-visible=true]{opacity:1;transform:none}
.hd-pill i{width:7px;height:7px;border-radius:50%;background:#19D8F4;box-shadow:0 0 8px #19D8F4;flex:none}
.hd-pill span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hd-pause-bar{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9;display:flex;align-items:center;gap:10px;padding:7px 14px;border-radius:999px;background:rgba(15,23,42,.92);border:1px solid rgba(245,158,11,.55);color:#fef3c7;font-size:12px;box-shadow:0 12px 30px rgba(0,0,0,.45);backdrop-filter:blur(8px);max-width:calc(100vw - 24px)}
.hd-pause-bar[hidden]{display:none}
.hd-pause-bar span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hd-pause-bar button{flex:none;border:0;border-radius:999px;padding:4px 11px;background:linear-gradient(135deg,#159AF5,#315CFF);color:#fff;font:inherit;font-weight:600;font-size:11.5px;cursor:pointer}
.hd-pause-bar button:hover{filter:brightness(1.08)}
.hd-scope-chip{position:fixed;right:12px;top:12px;z-index:7;padding:4px 10px;border-radius:999px;background:rgba(7,17,39,.78);border:1px solid rgba(58,120,255,.32);color:#b9d4ff;font-size:11px;pointer-events:none}
.hd-scope-chip[hidden]{display:none}
</style></head><body>
<div class="hd-stage" id="stage" tabindex="0">
  <div class="hd-wrap">
    <canvas id="screen" width="1280" height="720"></canvas>
    <canvas id="overlay" width="1280" height="720"></canvas>
  </div>
</div>
<div class="hd-scope-chip" id="scopeChip" hidden></div>
<div class="hd-pause-bar" id="pauseBar" hidden><span id="pauseText">Agent paused</span><button type="button" id="resumeBtn">Resume agent</button></div>
<div class="hd-pill" id="actionPill"><i></i><span id="actionText"></span></div>
<div id="loading"><div class="hd-card"><div class="hd-mark"><svg viewBox="0 0 256 256" aria-hidden="true"><defs><linearGradient id="hd-s" x1="24" y1="20" x2="232" y2="236" gradientUnits="userSpaceOnUse"><stop stop-color="#142B62"/><stop offset="1" stop-color="#071127"/></linearGradient><linearGradient id="hd-b" x1="68" y1="72" x2="194" y2="190" gradientUnits="userSpaceOnUse"><stop stop-color="#19D8F4"/><stop offset=".48" stop-color="#159AF5"/><stop offset="1" stop-color="#315CFF"/></linearGradient></defs><rect width="256" height="256" rx="56" fill="url(#hd-s)"/><path d="M190 68H105L68 105v46l37 37h85v-35h-61" fill="none" stroke="url(#hd-b)" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/><path d="m101 111 27 18-27 18" fill="none" stroke="#F4FCFF" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><circle cx="191" cy="153" r="10" fill="#46E68A"/></svg></div><strong class="hd-title">Live Laptop Screen</strong><span id="loadingText" class="hd-sub">Connecting to your computer…</span><span class="hd-bar" aria-hidden="true"><i></i></span></div></div>
<script>
const AGENT_ID = ${agentId};
const PREVIEW = ${preview};
const stage = document.getElementById('stage');
const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const octx = overlay.getContext('2d');
const loading = document.getElementById('loading');
const loadingText = document.getElementById('loadingText');
const actionPill = document.getElementById('actionPill');
const actionText = document.getElementById('actionText');
const pauseBar = document.getElementById('pauseBar');
const pauseText = document.getElementById('pauseText');
const resumeBtn = document.getElementById('resumeBtn');
const scopeChip = document.getElementById('scopeChip');

if (PREVIEW) resumeBtn.hidden = true;

let ws = null;
let closed = false;
let reconnectTimer = null;
let drawing = false;
let pendingBlob = null;
let metaWidth = 1280;
let metaHeight = 720;
let activeHighlight = null;
let pillTimer = null;

function notifyParent(payload) {
  try {
    if (parent && parent !== window) {
      parent.postMessage({ type: 'gitu-host-desktop', ...payload }, location.origin);
    }
  } catch {}
}

async function paintFrame(blob) {
  if (drawing) { pendingBlob = blob; return; }
  drawing = true;
  try {
    const bmp = await createImageBitmap(blob);
    if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      overlay.width = bmp.width;
      overlay.height = bmp.height;
      metaWidth = bmp.width;
      metaHeight = bmp.height;
    }
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    loading.hidden = true;
  } catch {} finally {
    drawing = false;
    if (pendingBlob) {
      const next = pendingBlob;
      pendingBlob = null;
      void paintFrame(next);
    }
  }
}

function renderOverlay() {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  if (!activeHighlight) return;
  const age = Date.now() - activeHighlight.at;
  if (age > 1700) { activeHighlight = null; return; }
  const t = age / 1700;
  const alpha = Math.max(0, 1 - t);
  if (typeof activeHighlight.x === 'number' && typeof activeHighlight.y === 'number') {
    const sx = activeHighlight.viewWidth ? (activeHighlight.x / activeHighlight.viewWidth) * overlay.width : activeHighlight.x;
    const sy = activeHighlight.viewHeight ? (activeHighlight.y / activeHighlight.viewHeight) * overlay.height : activeHighlight.y;
    const r = 14 + t * 28;
    octx.save();
    octx.strokeStyle = 'rgba(25,216,244,' + alpha.toFixed(3) + ')';
    octx.lineWidth = 3;
    octx.beginPath();
    octx.arc(sx, sy, r, 0, Math.PI * 2);
    octx.stroke();
    octx.fillStyle = 'rgba(70,230,138,' + alpha.toFixed(3) + ')';
    octx.beginPath();
    octx.arc(sx, sy, 5, 0, Math.PI * 2);
    octx.fill();
    octx.restore();
  }
  requestAnimationFrame(renderOverlay);
}

function showBubble(bubble) {
  if (!bubble || !bubble.text) return;
  const prefix = bubble.role === 'user' ? 'You: ' : bubble.agentName ? (bubble.agentName + ': ') : '';
  actionText.textContent = prefix + bubble.text;
  actionPill.setAttribute('data-visible', 'true');
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => actionPill.setAttribute('data-visible', 'false'), bubble.role === 'agent' ? 5000 : 2800);
}

function showAction(action) {
  if (!action) return;
  actionText.textContent = (action.agentName ? action.agentName + ' · ' : '') + (action.summary || action.action || 'Action');
  actionPill.setAttribute('data-visible', 'true');
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => actionPill.setAttribute('data-visible', 'false'), 2400);
  if (typeof action.x === 'number' && typeof action.y === 'number') {
    activeHighlight = { ...action, at: Date.now() };
    requestAnimationFrame(renderOverlay);
  }
}

function applyStatus(status) {
  if (!status) return;
  const paused = status.control === 'user';
  pauseBar.hidden = !paused;
  if (paused) pauseText.textContent = status.pausedReason || 'Agent paused — your turn';
  if (status.bubble) showBubble(status.bubble);
  if (!PREVIEW) {
    if (status.scopeMode === 'window' && status.targetWindow?.title) {
      scopeChip.hidden = false;
      scopeChip.textContent = 'Window: ' + status.targetWindow.title.slice(0, 36);
    } else {
      scopeChip.hidden = false;
      scopeChip.textContent = 'Full Screen';
    }
  }
  notifyParent({ status });
}

resumeBtn.addEventListener('click', () => {
  fetch('/api/host-desktop/control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'resume' }),
  }).catch(() => {});
});

function connect() {
  if (closed) return;
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const url = proto + location.host + '/api/host-desktop/stream?preview=' + (PREVIEW ? '1' : '0') + '&agentId=' + encodeURIComponent(AGENT_ID);
  ws = new WebSocket(url);
  ws.binaryType = 'blob';

  ws.addEventListener('open', () => {
    loadingText.textContent = 'Waiting for first screen frame…';
    notifyParent({ state: 'live' });
  });

  ws.addEventListener('message', (event) => {
    if (typeof event.data === 'string') {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'meta') {
          if (msg.width) metaWidth = msg.width;
          if (msg.height) metaHeight = msg.height;
        } else if (msg.type === 'action') {
          showAction(msg.action);
          if (msg.status) applyStatus(msg.status);
        } else if (msg.type === 'bubble') {
          showBubble(msg.bubble);
        } else if (msg.type === 'status') {
          applyStatus(msg.status);
        } else if (msg.type === 'error') {
          loading.hidden = false;
          loadingText.textContent = msg.message || 'Screen unavailable.';
        }
      } catch {}
      return;
    }
    if (event.data instanceof Blob) {
      void paintFrame(event.data);
    }
  });

  ws.addEventListener('close', () => {
    if (closed) return;
    loading.hidden = false;
    loadingText.textContent = 'Reconnecting live screen…';
    notifyParent({ state: 'reconnecting' });
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 1200);
  });
}

if (!PREVIEW) {
  function pointerCoords(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const x = Math.round(((event.clientX - rect.left) / rect.width) * (canvas.width || metaWidth));
    const y = Math.round(((event.clientY - rect.top) / rect.height) * (canvas.height || metaHeight));
    return { x: Math.max(0, x), y: Math.max(0, y), viewWidth: canvas.width || metaWidth, viewHeight: canvas.height || metaHeight };
  }
  function sendHuman(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'human-input', ...payload }));
  }
  let clickTimer = null;
  canvas.addEventListener('click', (event) => {
    stage.focus();
    const pt = pointerCoords(event);
    clearTimeout(clickTimer);
    if (event.detail >= 2) {
      sendHuman({ action: 'double_click', ...pt });
      return;
    }
    clickTimer = setTimeout(() => sendHuman({ action: 'click', button: 1, ...pt }), 150);
  });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    stage.focus();
    const pt = pointerCoords(event);
    sendHuman({ action: 'right_click', ...pt });
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const pt = pointerCoords(event);
    const delta = event.deltaY > 0 ? 3 : -3;
    sendHuman({ action: 'scroll', delta, ...pt });
  }, { passive: false });
  stage.addEventListener('keydown', (event) => {
    if (document.activeElement !== stage) return;
    event.preventDefault();
    const mods = [];
    if (event.ctrlKey) mods.push('ctrl');
    if (event.altKey) mods.push('alt');
    if (event.shiftKey && (mods.length > 0 || event.key.length > 1)) mods.push('shift');
    if (mods.length > 0) {
      const k = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
      if (!['control', 'shift', 'alt', 'meta'].includes(k)) {
        sendHuman({ action: 'key', key: [...mods, k].join('+') });
      }
      return;
    }
    const special = { Enter: 'enter', Escape: 'esc', Tab: 'tab', Backspace: 'backspace', Delete: 'delete', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', ' ': 'space' }[event.key];
    if (special) sendHuman({ action: 'key', key: special });
    else if (event.key.length === 1) sendHuman({ action: 'type', text: event.key });
  });
}

addEventListener('pagehide', () => {
  closed = true;
  clearTimeout(reconnectTimer);
  try { ws?.close(); } catch {}
});

connect();
</script></body></html>`;
}

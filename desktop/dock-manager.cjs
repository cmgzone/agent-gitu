const { BrowserWindow, Menu, dialog, screen, clipboard, globalShortcut, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const DEFAULT_EDGE = 'right';
const ALLOWED_EDGES = new Set(['right', 'bottom', 'left']);
const VALID_SHAPES = ['orb', 'block', 'tip', 'hexa', 'nova', 'dia', 'penta', 'luna', 'plus', 'pill'];
const VALID_SHAPE_SET = new Set(VALID_SHAPES);
const CHARACTER_SILHOUETTES = {
  orb: 'blob',
  block: 'squircle',
  tip: 'drop',
  hexa: 'cloud',
  nova: 'triangle',
  dia: 'pill',
  penta: 'blob',
  luna: 'cloud',
  plus: 'squircle',
  pill: 'pill',
};
const CHARACTER_DEFAULT_COLORS = {
  orb: '#ff6b57',
  block: '#4c7df0',
  tip: '#eab308',
  hexa: '#3fd68f',
  nova: '#9c6df2',
  dia: '#29b7ad',
  penta: '#f39b52',
  luna: '#4f6396',
  plus: '#7ccf35',
  pill: '#ec4899',
};
const MASCOT_BY_NAME = {
  'p.a': { character: 'orb', color: '#ff6b57' },
  pa: { character: 'orb', color: '#ff6b57' },
  atlas: { character: 'block', color: '#4c7df0' },
  nova: { character: 'nova', color: '#9c6df2' },
  forge: { character: 'hexa', color: '#3fd68f' },
  vault: { character: 'plus', color: '#7ccf35' },
  aegis: { character: 'penta', color: '#f39b52' },
  pulse: { character: 'dia', color: '#29b7ad' },
  clara: { character: 'pill', color: '#ec4899' },
  scout: { character: 'tip', color: '#eab308' },
  lyra: { character: 'luna', color: '#4f6396' },
};
const LEGACY_COLOR_SHAPES = {
  blue: 'block',
  mint: 'hexa',
  orange: 'penta',
  purple: 'nova',
  circle: 'orb',
  sphere: 'orb',
  'home-blob': 'orb',
  cat: 'orb',
  ufo: 'orb',
  jelly: 'orb',
  sprout: 'orb',
  box: 'block',
  square: 'block',
  cube: 'block',
  visor: 'block',
  antenna: 'block',
  bot: 'block',
  triangle: 'tip',
  cone: 'tip',
  pyramid: 'tip',
  hex: 'hexa',
  hexagon: 'hexa',
  star: 'nova',
  spark: 'nova',
  diamond: 'dia',
  shield: 'penta',
  pentagon: 'penta',
  moon: 'luna',
  crescent: 'luna',
  cross: 'plus',
  capsule: 'pill',
};
const CODING_CHARACTER = { character: 'orb', silhouette: 'blob', color: '#60a5fa' };
const CODING_SHORTCUT_ID = '__coding__';
const DOCK_THICKNESS = 68;
const DOCK_COLLAPSED_THICKNESS = 22;
const CHAT_WIDTH = 392;
const CHAT_HEIGHT = 560;
const DOCK_MARGIN = 12;

function normalizePrefs(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const edge = ALLOWED_EDGES.has(obj.edge) ? obj.edge : DEFAULT_EDGE;
  const pinnedAgentIds = Array.isArray(obj.pinnedAgentIds)
    ? [...new Set(obj.pinnedAgentIds.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 12)
    : null; // null = auto-pin first 4 agents until user customizes
  return {
    enabled: obj.enabled !== false,
    edge,
    collapsed: obj.collapsed === true,
    includeCodingShortcut: obj.includeCodingShortcut !== false,
    pinnedAgentIds,
    alwaysOnTopChat: obj.alwaysOnTopChat !== false,
  };
}

/**
 * Single source of truth for how many slots the dock needs. Previously this
 * math was duplicated in six call sites with slightly different defaults.
 */
function computeSlotCount(prefs, knownAgentIds = [], liveSlots = 0) {
  const p = normalizePrefs(prefs);
  const known = Array.isArray(knownAgentIds) ? knownAgentIds : [];
  let pinned;
  if (p.pinnedAgentIds === null) {
    pinned = Math.min(5, known.length || 4);
  } else if (known.length) {
    const knownSet = new Set(known);
    pinned = p.pinnedAgentIds.filter((id) => knownSet.has(id)).length;
  } else {
    pinned = p.pinnedAgentIds.length;
  }
  const live = Math.max(0, Math.min(2, Number(liveSlots) || 0));
  return pinned + (p.includeCodingShortcut ? 1 : 0) + live;
}

function loadDockPrefs(prefsPath) {
  if (!prefsPath || typeof prefsPath !== 'string') return normalizePrefs(null);
  try {
    if (!fs.existsSync(prefsPath)) return normalizePrefs(null);
    return normalizePrefs(JSON.parse(fs.readFileSync(prefsPath, 'utf8')));
  } catch {
    return normalizePrefs(null);
  }
}

function saveDockPrefs(prefsPath, prefs) {
  const next = normalizePrefs(prefs);
  if (!prefsPath || typeof prefsPath !== 'string') return next;
  let tempPath = '';
  try {
    const dir = path.dirname(prefsPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    tempPath = `${prefsPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, prefsPath);
  } catch {
    if (tempPath) {
      try { fs.unlinkSync(tempPath); } catch {}
    }
  }
  return next;
}

function spriteNameFromShape(shape, color) {
  const clean = String(shape || '').replace(/^dot-/, '').trim().toLowerCase();
  if (VALID_SHAPE_SET.has(clean)) return clean;
  if (Object.prototype.hasOwnProperty.call(LEGACY_COLOR_SHAPES, clean)) {
    return LEGACY_COLOR_SHAPES[clean];
  }
  if (/^#[0-9a-f]{6}$/i.test(String(color || ''))) {
    const rgb = [1, 3, 5].map((i) => parseInt(String(color).slice(i, i + 2), 16));
    let best = 'nova';
    let bestDist = Infinity;
    for (const candidate of VALID_SHAPES) {
      const hex = CHARACTER_DEFAULT_COLORS[candidate];
      const dist = [1, 3, 5].reduce((sum, i, ch) => sum + Math.pow(rgb[ch] - parseInt(hex.slice(i, i + 2), 16), 2), 0);
      if (dist < bestDist) {
        best = candidate;
        bestDist = dist;
      }
    }
    return best;
  }
  return 'orb';
}

function characterSilhouetteFromShape(shape, color) {
  const name = spriteNameFromShape(shape, color);
  return CHARACTER_SILHOUETTES[name] || 'blob';
}

function resolveAgentCharacter(agent, index = 0, allAgents = []) {
  const avatar = agent && agent.avatar ? agent.avatar : null;
  const rawShape = String(avatar?.shape || '').replace(/^dot-/, '').trim().toLowerCase();
  const validHex = /^#[0-9a-f]{6}$/i.test(String(avatar?.color || '')) ? String(avatar.color).toLowerCase() : '';
  const hasKnownShape = VALID_SHAPE_SET.has(rawShape) || Object.prototype.hasOwnProperty.call(LEGACY_COLOR_SHAPES, rawShape);

  let character;
  let color;
  if (hasKnownShape) {
    character = spriteNameFromShape(avatar.shape, validHex);
    color = validHex || CHARACTER_DEFAULT_COLORS[character];
  } else if (validHex) {
    character = spriteNameFromShape('', validHex);
    color = validHex;
  } else {
    const nameKey = String(agent?.name || '').trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(MASCOT_BY_NAME, nameKey)) {
      character = MASCOT_BY_NAME[nameKey].character;
      color = MASCOT_BY_NAME[nameKey].color;
    } else {
      let idx = typeof index === 'number' && index >= 0 ? index : -1;
      if (idx < 0 && Array.isArray(allAgents) && agent?.id) {
        idx = allAgents.findIndex((item) => item && item.id === agent.id);
      }
      if (idx < 0) {
        const key = String(agent?.id || agent?.name || 'agent');
        let hash = 0;
        for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
        idx = hash;
      }
      character = VALID_SHAPES[idx % VALID_SHAPES.length];
      color = CHARACTER_DEFAULT_COLORS[character];
    }
  }
  return {
    character,
    silhouette: CHARACTER_SILHOUETTES[character] || 'blob',
    color,
  };
}

function computeDockBounds(workArea, edge, itemCount, collapsed) {
  const count = Math.max(2, Math.min(14, Number(itemCount) || 4));
  // Each slot ~48px + padding + space button + add/open controls
  const length = collapsed ? 92 : Math.min(edge === 'bottom' ? workArea.width - 64 : workArea.height - 64, count * 52 + 166);
  const thick = collapsed ? DOCK_COLLAPSED_THICKNESS : DOCK_THICKNESS;
  if (edge === 'bottom') {
    const width = Math.max(220, length);
    const height = thick;
    return {
      x: Math.round(workArea.x + (workArea.width - width) / 2),
      y: Math.round(workArea.y + workArea.height - height - DOCK_MARGIN),
      width,
      height,
    };
  }
  if (edge === 'left') {
    const width = thick;
    const height = Math.max(200, length);
    return {
      x: Math.round(workArea.x + (collapsed ? 0 : DOCK_MARGIN)),
      y: Math.round(workArea.y + (workArea.height - height) / 2),
      width,
      height,
    };
  }
  // default: right
  const width = thick;
  const height = Math.max(200, length);
  return {
    x: Math.round(workArea.x + workArea.width - width - (collapsed ? 0 : DOCK_MARGIN)),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  };
}

/**
 * Work area of the display that best matches `preferredBounds` (usually the
 * main app window), falling back to the primary display and then to a
 * conservative default. Kept pure so it can be unit-tested without Electron.
 */
function workAreaFor(screenApi, preferredBounds) {
  try {
    if (screenApi && typeof screenApi.getPrimaryDisplay === 'function') {
      let display = null;
      if (preferredBounds && typeof screenApi.getDisplayMatching === 'function') {
        display = screenApi.getDisplayMatching(preferredBounds);
      }
      if (!display) display = screenApi.getPrimaryDisplay();
      if (display && display.workArea) return display.workArea;
    }
  } catch {
    /* fall through to the default work area */
  }
  return { x: 0, y: 0, width: 1440, height: 900 };
}

function computeChatBounds(workArea, dockBounds, edge) {
  const width = Math.min(CHAT_WIDTH, workArea.width - 24);
  const height = Math.min(CHAT_HEIGHT, workArea.height - 24);
  let x;
  let y;
  if (edge === 'bottom') {
    x = Math.round(dockBounds.x + (dockBounds.width - width) / 2);
    y = Math.round(dockBounds.y - height - 10);
  } else if (edge === 'left') {
    x = Math.round(dockBounds.x + dockBounds.width + 10);
    y = Math.round(dockBounds.y + (dockBounds.height - height) / 2);
  } else {
    x = Math.round(dockBounds.x - width - 10);
    y = Math.round(dockBounds.y + (dockBounds.height - height) / 2);
  }
  x = Math.max(workArea.x + 10, Math.min(workArea.x + workArea.width - width - 10, x));
  y = Math.max(workArea.y + 10, Math.min(workArea.y + workArea.height - height - 10, y));
  return { x, y, width, height };
}

function resolveSpriteDataUrl(assetsDir, shape, cache) {
  const name = spriteNameFromShape(shape);
  if (cache.has(name)) return cache.get(name);
  try {
    const file = path.join(assetsDir, 'cowork-dots', `${name}.png`);
    if (fs.existsSync(file)) {
      const b64 = fs.readFileSync(file).toString('base64');
      const dataUrl = `data:image/png;base64,${b64}`;
      cache.set(name, dataUrl);
      return dataUrl;
    }
  } catch {
    /* ignore missing sprite */
  }
  return '';
}

function createDockManager(options = {}) {
  const getActiveOrigin = typeof options.getActiveOrigin === 'function' ? options.getActiveOrigin : () => '';
  const getPrefsPath = typeof options.getPrefsPath === 'function' ? options.getPrefsPath : () => '';
  const getAnchorWindow = typeof options.getAnchorWindow === 'function' ? options.getAnchorWindow : () => null;
  const getSessionFetch = typeof options.getSessionFetch === 'function'
    ? options.getSessionFetch
    : () => (...args) => globalThis.fetch(...args);
  const showMainApp = typeof options.showMainApp === 'function' ? options.showMainApp : () => {};
  const openAgentInMainApp = typeof options.openAgentInMainApp === 'function' ? options.openAgentInMainApp : () => {};
  const isTrustedMainOrigin = typeof options.isTrustedMainOrigin === 'function' ? options.isTrustedMainOrigin : () => false;
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const onSpaceChanged = typeof options.onSpaceChanged === 'function' ? options.onSpaceChanged : () => {};
  const assetsDir = options.assetsDir || path.join(__dirname, '..', 'assets');
  const iconPath = options.iconPath || path.join(assetsDir, 'agent-gitu-icon.png');
  const log = typeof options.log === 'function' ? options.log : () => {};

  const spriteCache = new Map();
  let prefs = null;
  let theme = nativeTheme && nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  let dockWin = null;
  let chatWin = null;
  let activeChatTarget = { mode: 'chat', agentId: '' }; // mode: 'chat' | 'manage' | 'coding'
  let cachedAgents = [];
  let cachedCodingActive = false;
  let cachedCodingActivity = null;
  let shortcutRegistered = false;
  let hostDesktopStatus = null;
  let hostDesktopFingerprint = '';
  let cachedSpace = null;
  let cachedSpaces = [];
  let hostPollTimer = null;
  let liveShortcutRegistered = false;
  let wasHostActive = false;
  let displayListenersAttached = false;

  const EMERGENCY_SHORTCUT = 'CommandOrControl+Shift+Escape';
  const DISPLAY_EVENTS = ['display-metrics-changed', 'display-added', 'display-removed'];

  const dockFileUrl = pathToFileURL(path.join(__dirname, 'dock.html')).href;
  const chatFileUrl = pathToFileURL(path.join(__dirname, 'quick-chat.html')).href;

  function readPrefs() {
    if (!prefs) {
      // The engine (and its state directory) may not exist yet when the tray is
      // first drawn. Never cache defaults for an empty path: re-read once the
      // real per-user prefs file becomes available.
      const prefsPath = getPrefsPath();
      if (!prefsPath) return normalizePrefs(null);
      prefs = loadDockPrefs(prefsPath);
    }
    return prefs;
  }

  function writePrefs(patch) {
    const prefsPath = getPrefsPath();
    const merged = { ...readPrefs(), ...patch };
    if (!prefsPath) return normalizePrefs(merged);
    prefs = saveDockPrefs(prefsPath, merged);
    onChange(getStatus());
    broadcastState();
    return prefs;
  }

  function getWorkArea() {
    // Follow the display that hosts the main app window (or the dock itself),
    // so the dock is not stuck on the primary monitor in multi-display setups.
    let preferredBounds = null;
    try {
      const anchor = getAnchorWindow();
      if (anchor && !anchor.isDestroyed()) preferredBounds = anchor.getBounds();
    } catch {}
    if (!preferredBounds && dockWin && !dockWin.isDestroyed()) {
      try { preferredBounds = dockWin.getBounds(); } catch {}
    }
    return workAreaFor(screen, preferredBounds);
  }

  function getStatus() {
    const p = readPrefs();
    return {
      enabled: p.enabled,
      edge: p.edge,
      collapsed: p.collapsed,
      includeCodingShortcut: p.includeCodingShortcut,
      pinnedAgentIds: p.pinnedAgentIds,
      alwaysOnTopChat: p.alwaysOnTopChat,
      dockOpen: Boolean(dockWin && !dockWin.isDestroyed() && dockWin.isVisible()),
      chatOpen: Boolean(chatWin && !chatWin.isDestroyed() && chatWin.isVisible()),
      theme,
    };
  }

  async function apiRequest(apiPath, opts = {}) {
    const origin = getActiveOrigin();
    if (!origin) return { ok: false, status: 503, error: 'Agent Gitu server is starting…', data: {} };
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/api/')) {
      return { ok: false, status: 400, error: 'Invalid API route.', data: {} };
    }
    const fetchFn = getSessionFetch();
    const method = String(opts.method || 'GET').toUpperCase();
    const headers = {
      origin,
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
    };
    try {
      const res = await fetchFn(`${origin}${apiPath}`, {
        method,
        headers,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
      const text = await res.text().catch(() => '');
      let data = {};
      if (text) {
        try { data = JSON.parse(text); } catch { data = { raw: text }; }
      }
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          code: data.code || (res.status === 401 ? 'AUTH_REQUIRED' : undefined),
          error: data.error || `Request failed (${res.status})`,
          data,
        };
      }
      return { ok: true, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, error: err && err.message ? err.message : 'Network error', data: {} };
    }
  }

  function reportSpaceError(message) {
    if (!message) return;
    log(`space error: ${message}`);
    if (!dialog || typeof dialog.showMessageBox !== 'function') return;
    const options = { type: 'warning', message, buttons: ['OK'] };
    const parent = dockWin && !dockWin.isDestroyed() ? dockWin : undefined;
    try {
      const pending = parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {}
  }

  async function afterSpaceChange() {
    // The quick chat still points at an agent from the previous space.
    closeQuickChat();
    activeChatTarget = { mode: 'manage', agentId: '' };
    await fetchAgentsSnapshot();
    broadcastState();
    onSpaceChanged();
  }

  async function switchSpace(id) {
    if (!id) return { ok: false, error: 'Choose a space.' };
    const res = await apiRequest('/api/spaces/activate', { method: 'POST', body: { id } });
    if (res.ok) await afterSpaceChange();
    else reportSpaceError(res.error);
    return res;
  }

  async function createSpace(name) {
    const res = await apiRequest('/api/spaces', { method: 'POST', body: name ? { name } : {} });
    if (res.ok) await afterSpaceChange();
    else reportSpaceError(res.error);
    return res;
  }

  async function showSpaceMenu() {
    // Always refresh: spaces can be created from the web UI while this runs.
    const res = await apiRequest('/api/spaces');
    if (res.ok) {
      cachedSpaces = Array.isArray(res.data?.spaces) ? res.data.spaces.filter((space) => space && typeof space.id === 'string') : [];
      const active = cachedSpaces.find((space) => space.id === res.data?.activeSpaceId);
      cachedSpace = active || cachedSpace;
      broadcastState();
    } else if (!cachedSpaces.length) {
      reportSpaceError(res.error);
      return res;
    }
    const activeId = cachedSpace?.id || '';
    const items = cachedSpaces.map((space) => ({
      label: space.name,
      type: 'radio',
      checked: space.id === activeId,
      click: () => { void switchSpace(space.id); },
    }));
    if (items.length) items.push({ type: 'separator' });
    items.push({
      label: 'New space',
      click: () => { void createSpace(`Space ${cachedSpaces.length + 1}`); },
    });
    const target = dockWin && !dockWin.isDestroyed() ? dockWin : chatWin && !chatWin.isDestroyed() ? chatWin : null;
    try {
      Menu.buildFromTemplate(items).popup(target ? { window: target } : undefined);
    } catch {
      return { ok: false, error: 'Could not open the space menu.' };
    }
    return { ok: true, spaces: cachedSpaces, activeSpaceId: activeId };
  }

  async function decorateAgent(agent, index, allAgents, activityState = {}) {
    const charInfo = resolveAgentCharacter(agent, index, allAgents);
    const shape = `dot-${charInfo.character}`;
    const color = charInfo.color;
    const fallbackSprite = resolveSpriteDataUrl(assetsDir, charInfo.character, spriteCache);
    let customImageUrl = '';
    if (agent?.avatar?.imageUrl && typeof agent.avatar.imageUrl === 'string') {
      const origin = getActiveOrigin();
      const rawUrl = agent.avatar.imageUrl.trim();
      if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(rawUrl)) {
        customImageUrl = rawUrl;
      } else if (origin && /^\/api\/(?:cowork|inbox)\/agents\/[\w-]+\/avatar(?:\?v=\d+)?$/.test(rawUrl)) {
        try {
          const fetchFn = getSessionFetch();
          const r = await fetchFn(`${origin}${rawUrl}`, { method: 'GET', headers: { origin } });
          if (r.ok) {
            const ct = r.headers.get('content-type') || 'image/png';
            const buf = Buffer.from(await r.arrayBuffer());
            if (buf.length > 0 && buf.length < 2 * 1024 * 1024) {
              customImageUrl = `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
            }
          }
        } catch {
          /* fall back to clay character */
        }
      }
    }
    const id = String(agent.id || '');
    const hostWorking = Boolean(
      hostDesktopStatus &&
      hostDesktopStatus.active &&
      hostDesktopStatus.control !== 'user' &&
      hostDesktopStatus.lastAction?.agentId === id,
    );
    const isWorking = hostWorking || Boolean(activityState.busySet && activityState.busySet.has(id));
    const isWaiting = !isWorking && Boolean(activityState.waitingSet && activityState.waitingSet.has(id));
    const serverActivity = activityState.agentActivities && typeof activityState.agentActivities === 'object'
      ? activityState.agentActivities[id]
      : null;
    const activityMeta = hostWorking
      ? { tool: 'desktop_input', phase: 'working', text: hostDesktopStatus.lastAction?.summary || 'Controlling laptop' }
      : isWorking
        ? (serverActivity || { phase: 'thinking', text: 'Working…' })
        : isWaiting
          ? (serverActivity || { waiting: true, text: 'Waiting for you' })
          : null;
    return {
      id,
      name: String(agent.name || 'Agent'),
      tagline: String(agent.tagline || ''),
      chiefOfStaff: Boolean(agent.chiefOfStaff),
      activity: isWorking ? 'working' : isWaiting ? 'waiting' : 'ready',
      activityMeta,
      avatar: {
        shape,
        color,
        character: charInfo.character,
        silhouette: charInfo.silhouette,
        customImageUrl,
        imageDataUrl: customImageUrl || fallbackSprite,
      },
    };
  }

  async function fetchAgentsSnapshot() {
    const res = await apiRequest('/api/cowork/agents');
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        authRequired: res.status === 401 || res.code === 'APP_LOCKED',
        error: res.error,
        agents: cachedAgents,
        codingActive: cachedCodingActive,
        codingActivity: cachedCodingActivity,
        codingCharacter: CODING_CHARACTER,
        codingSprite: resolveSpriteDataUrl(assetsDir, CODING_CHARACTER.character, spriteCache),
      };
    }
    const rawAgents = Array.isArray(res.data?.agents) ? res.data.agents : [];
    const busySet = new Set(Array.isArray(res.data?.busyAgentIds) ? res.data.busyAgentIds.map(String) : []);
    const waitingSet = new Set(Array.isArray(res.data?.waitingAgentIds) ? res.data.waitingAgentIds.map(String) : []);
    const agentActivities = res.data?.agentActivities && typeof res.data.agentActivities === 'object' ? res.data.agentActivities : {};
    cachedCodingActivity = res.data?.codingActivity && typeof res.data.codingActivity === 'object' ? res.data.codingActivity : null;
    cachedCodingActive = Boolean(res.data?.codingActive);
    cachedAgents = await Promise.all(rawAgents.map((a, idx) => decorateAgent(a, idx, rawAgents, { busySet, waitingSet, agentActivities })));
    const p = readPrefs();
    const pinnedIds = p.pinnedAgentIds === null
      ? cachedAgents.slice(0, 5).map((a) => a.id)
      : p.pinnedAgentIds.filter((id) => cachedAgents.some((a) => a.id === id));
    const pinnedAgents = pinnedIds
      .map((id) => cachedAgents.find((a) => a.id === id))
      .filter(Boolean);
    resizeDockToFit(dockSlotCount(p));
    cachedSpace = res.data?.space && typeof res.data.space === 'object' ? res.data.space : null;
    cachedSpaces = Array.isArray(res.data?.spaces) ? res.data.spaces.filter((space) => space && typeof space.id === 'string') : [];
    return {
      ok: true,
      status: 200,
      authRequired: false,
      agents: cachedAgents,
      pinnedAgentIds: pinnedIds,
      pinnedAgents,
      prefs: p,
      theme,
      origin: getActiveOrigin(),
      hostDesktop: hostDesktopStatus,
      codingActive: cachedCodingActive,
      codingActivity: cachedCodingActivity,
      codingCharacter: CODING_CHARACTER,
      codingSprite: resolveSpriteDataUrl(assetsDir, CODING_CHARACTER.character, spriteCache),
      space: cachedSpace,
      spaces: cachedSpaces,
    };
  }

  function resizeDockToFit(shortcutCount) {
    if (!dockWin || dockWin.isDestroyed()) return;
    const p = readPrefs();
    const bounds = computeDockBounds(getWorkArea(), p.edge, shortcutCount, p.collapsed);
    try {
      const current = dockWin.getBounds();
      if (current.x === bounds.x && current.y === bounds.y && current.width === bounds.width && current.height === bounds.height) return;
      dockWin.setBounds(bounds, false);
    } catch {}
  }

  function liveSlotCount() {
    return hostDesktopStatus && (hostDesktopStatus.active || hostDesktopStatus.control === 'user') ? 2 : 0;
  }

  function dockSlotCount(prefsOverride) {
    const p = prefsOverride || readPrefs();
    return computeSlotCount(p, cachedAgents.map((agent) => agent.id), liveSlotCount());
  }

  function broadcastState() {
    const payload = {
      prefs: readPrefs(),
      theme,
      origin: getActiveOrigin(),
      target: activeChatTarget,
      hostDesktop: hostDesktopStatus,
      codingActive: cachedCodingActive,
      codingActivity: cachedCodingActivity,
      codingCharacter: CODING_CHARACTER,
      space: cachedSpace,
      spaces: cachedSpaces,
    };
    if (dockWin && !dockWin.isDestroyed()) {
      try { dockWin.webContents.send('gitu:dock:state', payload); } catch {}
    }
    if (chatWin && !chatWin.isDestroyed()) {
      try { chatWin.webContents.send('gitu:dock:state', payload); } catch {}
    }
  }

  function onDisplayLayoutChanged() {
    resizeDockToFit(dockSlotCount());
    repositionChatWindow();
  }

  function syncDisplayListeners() {
    if (displayListenersAttached || !screen || typeof screen.on !== 'function') return;
    displayListenersAttached = true;
    for (const name of DISPLAY_EVENTS) {
      try { screen.on(name, onDisplayLayoutChanged); } catch {}
    }
  }

  function detachDisplayListeners() {
    if (!displayListenersAttached) return;
    displayListenersAttached = false;
    if (!screen || typeof screen.removeListener !== 'function') return;
    for (const name of DISPLAY_EVENTS) {
      try { screen.removeListener(name, onDisplayLayoutChanged); } catch {}
    }
  }

  function syncEmergencyShortcut() {
    if (!globalShortcut || typeof globalShortcut.register !== 'function') return;
    const shouldRegister = Boolean(hostDesktopStatus && hostDesktopStatus.active && hostDesktopStatus.control === 'shared');
    if (shouldRegister && !liveShortcutRegistered) {
      try {
        liveShortcutRegistered = globalShortcut.register(EMERGENCY_SHORTCUT, () => {
          void apiRequest('/api/host-desktop/control', {
            method: 'POST',
            body: { action: 'pause', reason: 'Paused via emergency shortcut (Ctrl+Shift+Esc).' },
          }).then(() => pollHostDesktop());
        });
      } catch {
        liveShortcutRegistered = false;
      }
    } else if (!shouldRegister && liveShortcutRegistered) {
      liveShortcutRegistered = false;
      try { globalShortcut.unregister(EMERGENCY_SHORTCUT); } catch {}
    }
  }

  async function pollHostDesktop() {
    const origin = getActiveOrigin();
    if (!origin) return hostDesktopStatus;
    const res = await apiRequest('/api/host-desktop/status');
    if (!res.ok || !res.data || !res.data.status) return hostDesktopStatus;
    const next = res.data.status;
    const fp = JSON.stringify({
      active: Boolean(next.active),
      enabled: next.enabled !== false,
      autoOpenLiveBar: next.autoOpenLiveBar !== false,
      control: next.control || 'shared',
      yielding: Boolean(next.yielding),
      pausedReason: next.pausedReason || '',
      agentId: next.lastAction?.agentId || '',
      agentName: next.lastAction?.agentName || '',
      summary: next.lastAction?.summary || '',
    });
    const prevActive = wasHostActive;
    wasHostActive = Boolean(next.active);
    hostDesktopStatus = next;
    syncEmergencyShortcut();

    if (!prevActive && next.active && next.enabled !== false && next.autoOpenLiveBar !== false) {
      const p = readPrefs();
      if (p.enabled) {
        if (p.collapsed) writePrefs({ collapsed: false });
        const win = ensureDockWindow();
        if (win && !win.isDestroyed()) {
          try { win.showInactive ? win.showInactive() : win.show(); } catch {}
        }
      }
    }

    if (fp !== hostDesktopFingerprint) {
      hostDesktopFingerprint = fp;
      resizeDockToFit(dockSlotCount());
      broadcastState();
    }
    return hostDesktopStatus;
  }

  function sameLocalFile(frameUrl, expectedFilePath) {
    try {
      const parsed = new URL(String(frameUrl || ''));
      if (parsed.protocol !== 'file:') return false;
      const actual = path.resolve(fileURLToPath(parsed));
      const expected = path.resolve(expectedFilePath);
      return process.platform === 'win32'
        ? actual.toLowerCase() === expected.toLowerCase()
        : actual === expected;
    } catch {
      return false;
    }
  }

  function attachDockIpc(win, expectedFilePath) {
    const isTrusted = (event) => {
      if (!win || win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame) return false;
      return sameLocalFile(event.senderFrame.url, expectedFilePath);
    };

    const handle = (channel, fn) => {
      win.webContents.ipc.handle(channel, async (event, ...args) => {
        if (!isTrusted(event)) return { ok: false, error: 'Blocked untrusted dock frame.' };
        return fn(...args);
      });
    };

    handle('gitu:dock:snapshot', () => fetchAgentsSnapshot());
    handle('gitu:dock:get-state', () => ({ ...getStatus(), target: activeChatTarget, origin: getActiveOrigin(), hostDesktop: hostDesktopStatus }));
    handle('gitu:dock:open-chat', (payload) => {
      const mode = payload?.mode === 'manage' ? 'manage' : payload?.mode === 'coding' ? 'coding' : 'chat';
      const agentId = typeof payload?.agentId === 'string' ? payload.agentId : '';
      openQuickChat({
        mode,
        agentId,
        voice: Boolean(payload?.voice),
        focusInput: Boolean(payload?.focusInput),
      });
      return { ok: true };
    });
    handle('gitu:dock:host-control', async (payload) => {
      const action = String(payload?.action || '');
      if (!action) return { ok: false, error: 'Missing control action.' };
      const res = await apiRequest('/api/host-desktop/control', {
        method: 'POST',
        body: {
          action,
          ...(typeof payload?.reason === 'string' ? { reason: payload.reason } : {}),
        },
      });
      await pollHostDesktop();
      return res.ok ? { ok: true, status: res.data?.status || hostDesktopStatus } : res;
    });
    handle('gitu:dock:host-talk', async (payload) => {
      const res = await apiRequest('/api/host-desktop/talk', {
        method: 'POST',
        body: {
          text: String(payload?.text || ''),
          ...(payload?.agentId ? { agentId: String(payload.agentId) } : {}),
          ...(payload?.conversationId ? { conversationId: String(payload.conversationId) } : {}),
        },
      });
      await pollHostDesktop();
      return res.ok ? { ok: true, ...(res.data || {}) } : res;
    });
    handle('gitu:dock:host-stop', async (payload) => {
      const res = await apiRequest('/api/host-desktop/control', {
        method: 'POST',
        body: { action: 'stop' },
      });
      if (payload?.conversationId) {
        await apiRequest(`/api/cowork/conversations/${encodeURIComponent(String(payload.conversationId))}/stop`, {
          method: 'POST',
          body: {},
        });
      }
      if (payload?.runId) {
        await apiRequest(`/api/runs/${encodeURIComponent(String(payload.runId))}/stop`, {
          method: 'POST',
          body: {},
        });
      }
      await pollHostDesktop();
      return { ok: Boolean(res.ok), status: res.data?.status || hostDesktopStatus };
    });
    handle('gitu:dock:close-chat', () => {
      closeQuickChat();
      return { ok: true };
    });
    handle('gitu:dock:set-collapsed', (collapsed) => {
      writePrefs({ collapsed: Boolean(collapsed) });
      const p = readPrefs();
      resizeDockToFit(dockSlotCount(p));
      return { ok: true, prefs: p };
    });
    handle('gitu:dock:set-edge', (edge) => {
      if (!ALLOWED_EDGES.has(edge)) return { ok: false, error: 'Invalid dock edge.' };
      const next = writePrefs({ edge });
      resizeDockToFit(dockSlotCount(next));
      repositionChatWindow();
      return { ok: true, prefs: next };
    });
    handle('gitu:dock:set-pinned', (ids) => {
      const clean = Array.isArray(ids)
        ? [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 12)
        : [];
      const next = writePrefs({ pinnedAgentIds: clean });
      resizeDockToFit(dockSlotCount(next));
      return { ok: true, prefs: next };
    });
    handle('gitu:dock:set-coding-shortcut', (include) => {
      const next = writePrefs({ includeCodingShortcut: Boolean(include) });
      resizeDockToFit(dockSlotCount(next));
      return { ok: true, prefs: next };
    });
    handle('gitu:dock:set-chat-pinned', (alwaysOnTopChat) => {
      const next = writePrefs({ alwaysOnTopChat: Boolean(alwaysOnTopChat) });
      if (chatWin && !chatWin.isDestroyed()) {
        try { chatWin.setAlwaysOnTop(next.alwaysOnTopChat, 'floating'); } catch {}
      }
      return { ok: true, prefs: next };
    });
    handle('gitu:dock:space-menu', () => showSpaceMenu());
    handle('gitu:dock:activate-space', (id) => switchSpace(typeof id === 'string' ? id : ''));
    handle('gitu:dock:create-space', (name) => createSpace(typeof name === 'string' && name.trim() ? name.trim() : undefined));
    handle('gitu:dock:open-main', (payload) => {
      showMainApp();
      if (payload && typeof payload.agentId === 'string' && payload.agentId) {
        openAgentInMainApp(payload.agentId, payload.conversationId || '');
      }
      return { ok: true };
    });
    handle('gitu:dock:read-clipboard', () => ({
      ok: true,
      text: clipboard && typeof clipboard.readText === 'function' ? String(clipboard.readText() || '').slice(0, 4000) : '',
    }));
    handle('gitu:dock:api', (req) => apiRequest(req?.path, { method: req?.method, body: req?.body }));
    handle('gitu:dock:create-agent', async (payload) => {
      const name = String(payload?.name || '').trim().slice(0, 60);
      const tagline = String(payload?.tagline || '').trim().slice(0, 140);
      const systemPrompt = String(payload?.systemPrompt || '').trim() || `You are ${name || 'an AI teammate'}, helpful, concise, and proactive.`;
      const shape = `dot-${spriteNameFromShape(payload?.shape || 'orb')}`;
      const color = /^#[0-9a-f]{6}$/i.test(String(payload?.color || '')) ? String(payload.color) : '#ff6b57';
      if (!name) return { ok: false, error: 'Give your agent a name first.' };
      const res = await apiRequest('/api/cowork/agents', {
        method: 'POST',
        body: {
          name,
          tagline,
          systemPrompt,
          avatar: { shape, color },
          allowShell: true,
          allowWrites: true,
        },
      });
      if (!res.ok) return res;
      const createdId = res.data?.agent?.id;
      if (createdId) {
        const p = readPrefs();
        const base = p.pinnedAgentIds === null
          ? cachedAgents.slice(0, 5).map((a) => a.id)
          : p.pinnedAgentIds;
        writePrefs({ pinnedAgentIds: [...new Set([...base, createdId])].slice(0, 12) });
      }
      const snapshot = await fetchAgentsSnapshot();
      return { ok: true, agent: res.data?.agent, snapshot };
    });
  }

  function ensureDockWindow() {
    if (dockWin && !dockWin.isDestroyed()) return dockWin;
    const p = readPrefs();
    const bounds = computeDockBounds(getWorkArea(), p.edge, dockSlotCount(p), p.collapsed);
    dockWin = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      title: 'Agent Gitu Dock',
      icon: iconPath,
      webPreferences: {
        preload: path.join(__dirname, 'dock-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const dockFilePath = path.join(__dirname, 'dock.html');
    try {
      dockWin.setAlwaysOnTop(true, 'floating');
      if (typeof dockWin.setVisibleOnAllWorkspaces === 'function') {
        dockWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      }
    } catch {}
    attachDockIpc(dockWin, dockFilePath);
    let dockShown = false;
    const revealDock = (reason) => {
      if (dockShown || !dockWin || dockWin.isDestroyed() || !readPrefs().enabled) return;
      dockShown = true;
      try {
        dockWin.showInactive ? dockWin.showInactive() : dockWin.show();
        log(`dockWindow shown (${reason}) bounds=${JSON.stringify(dockWin.getBounds())}`);
      } catch (err) {
        log(`dockWindow show failed: ${err && err.message}`);
      }
    };
    dockWin.once('ready-to-show', () => revealDock('ready-to-show'));
    dockWin.webContents.once('did-finish-load', () => revealDock('did-finish-load'));
    setTimeout(() => revealDock('fallback-timer'), 900);
    dockWin.on('closed', () => {
      dockWin = null;
    });
    log(`dockWindow created bounds=${JSON.stringify(bounds)}`);
    void dockWin.loadFile(dockFilePath).catch((err) => {
      log(`dock loadFile failed: ${err && err.message}`);
    });
    return dockWin;
  }

  function repositionChatWindow() {
    if (!chatWin || chatWin.isDestroyed()) return;
    const p = readPrefs();
    const workArea = getWorkArea();
    const dockBounds = dockWin && !dockWin.isDestroyed()
      ? dockWin.getBounds()
      : computeDockBounds(workArea, p.edge, 4, false);
    const bounds = computeChatBounds(workArea, dockBounds, p.edge);
    try { chatWin.setBounds(bounds, false); } catch {}
  }

  function openQuickChat(target = {}) {
    const mode = target.mode === 'manage' ? 'manage' : target.mode === 'coding' ? 'coding' : 'chat';
    const agentId = typeof target.agentId === 'string' ? target.agentId : '';
    const forceShow = Boolean(target.voice || target.focusInput);
    const sameTarget = chatWin && !chatWin.isDestroyed() && chatWin.isVisible() &&
      activeChatTarget.mode === mode && activeChatTarget.agentId === agentId;
    if (sameTarget && !forceShow) {
      chatWin.hide();
      return;
    }
    activeChatTarget = {
      mode,
      agentId,
      ...(target.voice ? { voiceToken: Date.now() } : {}),
      ...(target.focusInput ? { focusToken: Date.now() } : {}),
    };
    const p = readPrefs();
    const workArea = getWorkArea();
    const dockBounds = dockWin && !dockWin.isDestroyed()
      ? dockWin.getBounds()
      : computeDockBounds(workArea, p.edge, 4, false);
    const bounds = computeChatBounds(workArea, dockBounds, p.edge);

    if (chatWin && !chatWin.isDestroyed()) {
      try {
        chatWin.setBounds(bounds, false);
        chatWin.show();
        chatWin.focus();
      } catch {}
      broadcastState();
      return;
    }

    chatWin = new BrowserWindow({
      ...bounds,
      minWidth: 340,
      minHeight: 420,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: true,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: p.alwaysOnTopChat,
      hasShadow: true,
      show: false,
      title: 'Agent Gitu Quick Chat',
      icon: iconPath,
      webPreferences: {
        preload: path.join(__dirname, 'dock-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const chatFilePath = path.join(__dirname, 'quick-chat.html');
    try {
      chatWin.setAlwaysOnTop(p.alwaysOnTopChat, 'floating');
      if (typeof chatWin.setVisibleOnAllWorkspaces === 'function') {
        chatWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      }
    } catch {}
    attachDockIpc(chatWin, chatFilePath);
    let chatShown = false;
    const revealChat = () => {
      if (chatShown || !chatWin || chatWin.isDestroyed()) return;
      chatShown = true;
      try {
        chatWin.show();
        chatWin.focus();
        broadcastState();
      } catch {}
    };
    chatWin.once('ready-to-show', revealChat);
    chatWin.webContents.once('did-finish-load', revealChat);
    setTimeout(revealChat, 800);
    chatWin.on('closed', () => {
      chatWin = null;
    });
    void chatWin.loadFile(chatFilePath).catch((err) => {
      log(`quick-chat loadFile failed: ${err && err.message}`);
    });
  }

  function closeQuickChat() {
    if (chatWin && !chatWin.isDestroyed()) {
      try { chatWin.hide(); } catch {}
    }
  }

  function setEnabled(enabled) {
    const next = writePrefs({ enabled: Boolean(enabled) });
    if (next.enabled) {
      const win = ensureDockWindow();
      if (win && !win.isDestroyed()) {
        try { win.showInactive ? win.showInactive() : win.show(); } catch {}
      }
      void fetchAgentsSnapshot();
    } else {
      closeQuickChat();
      if (dockWin && !dockWin.isDestroyed()) {
        try { dockWin.hide(); } catch {}
      }
    }
    return getStatus();
  }

  function setEdge(edge) {
    if (!ALLOWED_EDGES.has(edge)) return getStatus();
    const next = writePrefs({ edge });
    resizeDockToFit(dockSlotCount(next));
    repositionChatWindow();
    return getStatus();
  }

  function setTheme(nextTheme) {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return;
    theme = nextTheme;
    broadcastState();
  }

  function refresh() {
    broadcastState();
    return fetchAgentsSnapshot();
  }

  function openLiveControls(payload = {}) {
    const p = readPrefs();
    if (!p.enabled) setEnabled(true);
    else if (p.collapsed) writePrefs({ collapsed: false });
    const agentId = typeof payload.agentId === 'string' && payload.agentId
      ? payload.agentId
      : hostDesktopStatus?.lastAction?.agentId || (p.pinnedAgentIds || [])[0] || cachedAgents[0]?.id || '';
    openQuickChat({
      mode: 'chat',
      agentId,
      voice: Boolean(payload.voice),
      focusInput: payload.focusInput !== false,
    });
    return {
      open: true,
      agentId,
      status: hostDesktopStatus,
    };
  }

  function registerHostHudCompatIpc(webContents) {
    const isTrusted = (event) => {
      if (!webContents || webContents.isDestroyed() || event.senderFrame !== webContents.mainFrame) return false;
      try {
        return isTrustedMainOrigin(new URL(event.senderFrame.url).origin);
      } catch {
        return false;
      }
    };
    webContents.ipc.handle('gitu:host-hud:open', async (event, payload) => {
      if (!isTrusted(event)) throw new Error('Untrusted origin');
      await pollHostDesktop();
      return openLiveControls(payload || {});
    });
    webContents.ipc.handle('gitu:host-hud:close', async (event) => {
      if (!isTrusted(event)) throw new Error('Untrusted origin');
      closeQuickChat();
      return { open: false, status: hostDesktopStatus };
    });
    webContents.ipc.handle('gitu:host-hud:status', async (event) => {
      if (!isTrusted(event)) throw new Error('Untrusted origin');
      const st = await pollHostDesktop();
      return {
        open: Boolean(chatWin && !chatWin.isDestroyed() && chatWin.isVisible()),
        status: st,
      };
    });
  }

  function start() {
    syncDisplayListeners();
    const p = readPrefs();
    if (p.enabled) {
      ensureDockWindow();
      void fetchAgentsSnapshot();
    }
    if (!hostPollTimer) {
      void pollHostDesktop();
      hostPollTimer = setInterval(() => { void pollHostDesktop(); }, 1200);
      hostPollTimer.unref?.();
    }
    if (!shortcutRegistered && globalShortcut && typeof globalShortcut.register === 'function') {
      try {
        shortcutRegistered = globalShortcut.register('CommandOrControl+Shift+G', () => {
          if (!readPrefs().enabled) {
            setEnabled(true);
          }
          if (chatWin && !chatWin.isDestroyed() && chatWin.isVisible()) {
            closeQuickChat();
          } else {
            const firstId = (readPrefs().pinnedAgentIds || [])[0] || cachedAgents[0]?.id || '';
            openQuickChat({ mode: firstId ? 'chat' : 'manage', agentId: firstId });
          }
        });
      } catch {
        shortcutRegistered = false;
      }
    }
  }

  function destroy() {
    detachDisplayListeners();
    if (hostPollTimer) {
      clearInterval(hostPollTimer);
      hostPollTimer = null;
    }
    if (liveShortcutRegistered && globalShortcut && typeof globalShortcut.unregister === 'function') {
      try { globalShortcut.unregister(EMERGENCY_SHORTCUT); } catch {}
      liveShortcutRegistered = false;
    }
    if (shortcutRegistered && globalShortcut && typeof globalShortcut.unregister === 'function') {
      try { globalShortcut.unregister('CommandOrControl+Shift+G'); } catch {}
      shortcutRegistered = false;
    }
    if (chatWin && !chatWin.isDestroyed()) {
      try { chatWin.destroy(); } catch {}
      chatWin = null;
    }
    if (dockWin && !dockWin.isDestroyed()) {
      try { dockWin.destroy(); } catch {}
      dockWin = null;
    }
  }

  function registerMainWindowIpc(webContents) {
    const isTrusted = (event) => {
      if (!webContents || webContents.isDestroyed() || event.senderFrame !== webContents.mainFrame) return false;
      try {
        return isTrustedMainOrigin(new URL(event.senderFrame.url).origin);
      } catch {
        return false;
      }
    };
    const handle = (channel, fn) => {
      webContents.ipc.handle(channel, async (event, ...args) => {
        if (!isTrusted(event)) return { ok: false, error: 'Blocked untrusted frame.' };
        return fn(...args);
      });
    };
    handle('gitu:dock:status', () => getStatus());
    handle('gitu:dock:set-enabled', (enabled) => setEnabled(enabled));
    handle('gitu:dock:set-edge', (edge) => setEdge(edge));
    handle('gitu:dock:open-chat', (payload) => {
      if (!readPrefs().enabled) setEnabled(true);
      openQuickChat(payload || {});
      return getStatus();
    });
    handle('gitu:dock:refresh', () => refresh());
  }

  return {
    getStatus,
    setEnabled,
    setEdge,
    setTheme,
    openQuickChat,
    openLiveControls,
    closeQuickChat,
    refresh,
    start,
    destroy,
    registerMainWindowIpc,
    registerHostHudCompatIpc,
  };
}

module.exports = {
  CODING_SHORTCUT_ID,
  CODING_CHARACTER,
  CHARACTER_SILHOUETTES,
  CHARACTER_DEFAULT_COLORS,
  MASCOT_BY_NAME,
  normalizePrefs,
  computeSlotCount,
  workAreaFor,
  loadDockPrefs,
  saveDockPrefs,
  spriteNameFromShape,
  characterSilhouetteFromShape,
  resolveAgentCharacter,
  computeDockBounds,
  computeChatBounds,
  createDockManager,
};

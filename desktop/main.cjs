const { app, BrowserWindow, shell, nativeTheme,Tray,Menu,nativeImage,crashReporter,clipboard } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { phoneAddresses, registerPhoneAccess, ensurePhoneFirewall } = require('./phone-access.cjs');
const { createCloudAgentManager, registerCloudAgent } = require('./cloud-agent.cjs');
const { createDockManager } = require('./dock-manager.cjs');
const { enginePaths } = require('./engine-client.cjs');
const { createDesktopAuthStore, startDesktopPikpamOAuth, authenticateServerOrigin } = require('./pikpam-auth.cjs');
const { resolveInstalledServer, installLocalServer } = require('./server-installer.cjs');
const { createLocalPcBridge, registerLocalPcBridge } = require('./local-pc-bridge.cjs');

const APP_ICON_PATH = path.join(__dirname, '..', 'assets', 'agent-gitu-icon.png');
const STARTUP_HTML_PATH = path.join(__dirname, 'startup.html');
// Keep native crash dumps on this computer; never submit them to a service.
if (crashReporter) {
  try { crashReporter.start({ uploadToServer: false }); }
  catch { /* Diagnostics must not prevent startup. */ }
}
app.on('child-process-gone', (_event, details) => {
  log(`child-process-gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
});

let mainWindow = null;
let engine = null;
let engineStartup = null;
let boundPort = 0;
let startupWindow = null;
let starting = false;
let runtimeTray = null;
let quitting = false;
let runtimeStopped = false;
let stoppingEngine = false;
let keepEngineRunning = false;
let phoneFirewall = { allowed: false, pending: true };
let activeOAuthFlow = null;
let activeDownloadAbort = null;
let launcherPollingTimer = null;

function lazyElectronApi(name) {
  try {
    return require('electron')[name] || null;
  } catch {
    return null;
  }
}

function getAppVersion() {
  try {
    return require('../package.json').version || '';
  } catch {
    return '';
  }
}

function normalizeBrowserUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'about:blank';
  if (/^about:/i.test(trimmed)) return trimmed;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'about:') {
    throw new Error(`Unsupported browser URL protocol: ${parsed.protocol}`);
  }
  return parsed.href;
}

function resolveServerInfo() {
  return resolveInstalledServer({
    appRoot: path.join(__dirname, '..'),
    env: process.env,
    appVersion: getAppVersion(),
  });
}

async function readLegacyPikpamToken() {
  try {
    const info = resolveServerInfo();
    if (info.installed && info.serverRoot) {
      const keysPath = path.join(info.serverRoot, 'dist', 'llm', 'keys.js');
      const keysMod = await import(pathToFileURL(keysPath).href);
      const env = typeof keysMod.mergedEnv === 'function' ? keysMod.mergedEnv() : {};
      const legacy = String(env.PIKROUTER_API_KEY || env.HERMES_PIKROUTER_API_KEY || env.PIKROUTER_TOKEN || '').trim();
      if (legacy) return legacy;
    }
  } catch {}
  return String(process.env.PIKROUTER_API_KEY || process.env.HERMES_PIKROUTER_API_KEY || process.env.PIKROUTER_TOKEN || '').trim();
}

const desktopAuthStore = createDesktopAuthStore({
  getStorePath: () => path.join(enginePaths().dir, 'desktop-auth.json'),
  getSafeStorage: () => lazyElectronApi('safeStorage'),
  readLegacyToken: readLegacyPikpamToken,
  log,
});

async function readPikpamToken() {
  try {
    const auth = await desktopAuthStore.getAuth();
    return String(auth?.token || '').trim();
  } catch {
    return readLegacyPikpamToken();
  }
}

function getElectronSessionFetch() {
  const ses = mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && mainWindow.webContents.session
    ? mainWindow.webContents.session
    : lazyElectronApi('session')?.defaultSession || null;
  return ses && typeof ses.fetch === 'function'
    ? ses.fetch.bind(ses)
    : (...args) => globalThis.fetch(...args);
}

async function desktopFetch(...args) {
  const ses = mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && mainWindow.webContents.session
    ? mainWindow.webContents.session
    : lazyElectronApi('session')?.defaultSession || null;
  if (ses && typeof ses.fetch === 'function') {
    try {
      return await ses.fetch(...args);
    } catch (err) {
      log(`desktopFetch session.fetch fallback: ${err && err.message ? err.message : err}`);
    }
  }
  return await globalThis.fetch(...args);
}

const localPcBridge = createLocalPcBridge({
  getConfigPath: () => path.join(enginePaths().dir, 'desktop-local-pc-bridge.json'),
  getDefaultHome: () => enginePaths().home,
  getSessionFetch: getElectronSessionFetch,
  resourcesPath: process.resourcesPath,
  getElectron: () => require('electron'),
  onChange: () => updateRuntimeTray(),
});

function activeAppUrl() {
  const target = cloudAgentManager.getTarget();
  if (target && target.mode === 'cloud' && target.origin) return target.origin;
  return boundPort ? `http://127.0.0.1:${boundPort}` : '';
}

const cloudAgentManager = createCloudAgentManager({
  getLocalOrigin: () => (boundPort ? `http://127.0.0.1:${boundPort}` : ''),
  getPrefsPath: () => path.join(enginePaths().dir, 'desktop-cloud-agent.json'),
  getPikpamToken: readPikpamToken,
  getSessionFetch: getElectronSessionFetch,
  fetchImpl: desktopFetch,
  log,
  navigateToUrl: async (url) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow(url);
      return;
    }
    if (typeof mainWindow._gituPrepareNavigation === 'function') {
      mainWindow._gituPrepareNavigation(url);
    }
    await mainWindow.loadURL(url);
  },
  openExternal: (url) => shell.openExternal(url),
  onTargetChange: () => {
    updateRuntimeTray();
    if (dockManager) void dockManager.refresh();
  },
  onCloudConnected: async (target, sessionFetch) => {
    await localPcBridge.ensureAutoPaired(target.origin, sessionFetch).catch((err) => {
      log(`localPcBridge auto-pair warning: ${err && err.message}`);
    });
  },
  onLocalSwitched: async () => {
    localPcBridge.pause();
  },
  onSwitchToLocalRequested: async () => {
    return await startLocalMode({ fromCloudSwitch: true });
  },
  onOpenModePicker: async () => {
    await openLauncherView('choice');
    return { ok: true };
  },
  onSignOut: async () => {
    await signOutAndShowPicker();
    return { ok: true };
  },
  getServerStatus: () => resolveServerInfo(),
});

const dockManager = createDockManager({
  getActiveOrigin: () => {
    const target = cloudAgentManager.getTarget();
    if (target && target.mode === 'cloud' && target.origin) return target.origin;
    return boundPort ? `http://127.0.0.1:${boundPort}` : '';
  },
  getPrefsPath: () => path.join(enginePaths().dir, 'desktop-dock.json'),
  getAnchorWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  getSessionFetch: getElectronSessionFetch,
  showMainApp: () => showWorkspace(),
  openAgentInMainApp: (agentId, conversationId) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const payload = JSON.stringify({ agentId: String(agentId || ''), conversationId: String(conversationId || '') });
    void mainWindow.webContents.executeJavaScript(
      `(function(p){
        try {
          if (!window.__gituHost) return;
          if (p.conversationId && typeof window.__gituHost.openConv === 'function') {
            window.__gituHost.openConv(p.conversationId);
          } else if (p.agentId && typeof window.__gituHost.openDm === 'function') {
            window.__gituHost.openDm(p.agentId);
          }
        } catch {}
      })(${payload})`,
      true,
    ).catch(() => {});
  },
  isTrustedMainOrigin: (origin) => cloudAgentManager.isTrustedOrigin(origin),
  onChange: () => updateRuntimeTray(),
  onSpaceChanged: () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    void mainWindow.webContents.executeJavaScript(
      `(function(){
        try {
          if (window.__gituHost && typeof window.__gituHost.refreshCowork === 'function') window.__gituHost.refreshCowork(true);
        } catch {}
      })()`,
      true,
    ).catch(() => {});
  },
  iconPath: APP_ICON_PATH,
  log,
});

function phoneAccessStatus() {
  const enabled = process.env.AGENT_GITU_DESKTOP_PHONE_ACCESS !== '0';
  return { enabled, addresses: enabled && boundPort ? phoneAddresses(boundPort) : [], ...phoneFirewall };
}
async function allowPhoneAccess(force = false) {
  if (!boundPort || !engine || process.env.AGENT_GITU_DESKTOP_PHONE_ACCESS === '0') return { enabled: false, addresses: [] };
  phoneFirewall = { allowed: false, pending: true };
  const result = await ensurePhoneFirewall({ home: engine.paths.home, port: boundPort, force });
  phoneFirewall = { ...result, pending: false };
  updateRuntimeTray();
  return phoneAccessStatus();
}
function updateRuntimeTray() {
  if (!runtimeTray) return;
  const status = phoneAccessStatus();
  const phoneItems = status.addresses.map(address => ({ label: 'Copy ' + address, click: () => clipboard.writeText(address) }));
  if (!phoneItems.length) phoneItems.push({ label: status.enabled ? (boundPort ? 'Connect this computer to Wi-Fi' : 'Available in Local Server mode') : 'Phone access disabled', enabled: false });
  phoneItems.push({ label: 'Same Wi-Fi · use your Gitu email and password', enabled: false });
  if (status.enabled && boundPort && process.platform === 'win32') phoneItems.push({ label: 'Allow phone access through Windows Firewall', click: () => { void allowPhoneAccess(true); } });
  const cloudStatus = cloudAgentManager.getStatus();
  const activeTarget = cloudAgentManager.getTarget();
  const dockStatus = dockManager.getStatus();
  const pcStatus = localPcBridge.getStatus();
  const workspaceAgentItems = [
    {
      label: `${activeTarget.mode === 'local' ? '● ' : ''}Local Agent (This PC)`,
      click: () => {
        if (boundPort) {
          void cloudAgentManager.switchToLocal();
          showWorkspace();
        } else {
          void startLocalMode({ fromCloudSwitch: true });
        }
      },
    },
    ...(cloudStatus.instances || [])
      .filter((inst) => String(inst.status || '').toUpperCase() === 'ACTIVE')
      .map((inst) => ({
        label: `${activeTarget.mode === 'cloud' && activeTarget.vpsId === inst.id ? '● ' : ''}Cloud: ${inst.name || inst.domain || inst.id}`,
        click: () => {
          void cloudAgentManager.connectCloud(inst.id);
          showWorkspace();
        },
      })),
    { type: 'separator' },
    {
      label: 'Switch Local / Cloud…',
      click: () => { void openLauncherView('choice'); },
    },
  ];
  const localPcItems = [
    {
      label: pcStatus.connected ? 'Status: Connected to Cloud' : pcStatus.enabled ? 'Status: Standby / Reconnecting' : 'Status: Paused',
      enabled: false,
    },
    {
      label: pcStatus.enabled ? 'Pause Cloud access to this PC' : 'Enable Cloud access to this PC',
      click: () => {
        localPcBridge.updatePolicy({ enabled: !pcStatus.enabled });
      },
    },
    {
      label: pcStatus.policy?.allowScreenControl ? '✓ Screen, Mouse & Keyboard Control' : 'Screen, Mouse & Keyboard Control',
      click: () => {
        localPcBridge.updatePolicy({ allowScreenControl: !pcStatus.policy?.allowScreenControl });
      },
    },
  ];
  const dockItems = [
    {
      label: dockStatus.enabled ? 'Hide Floating Agent Dock' : 'Show Floating Agent Dock',
      click: () => { dockManager.setEnabled(!dockStatus.enabled); },
    },
    {
      label: 'Quick Chat / Manage Shortcuts',
      click: () => {
        if (!dockStatus.enabled) dockManager.setEnabled(true);
        dockManager.openQuickChat({ mode: 'manage' });
      },
    },
    { type: 'separator' },
    { label: `${dockStatus.edge === 'right' ? '● ' : ''}Dock on Right Edge`, click: () => { dockManager.setEnabled(true); dockManager.setEdge('right'); } },
    { label: `${dockStatus.edge === 'bottom' ? '● ' : ''}Dock on Bottom Edge`, click: () => { dockManager.setEnabled(true); dockManager.setEdge('bottom'); } },
    { label: `${dockStatus.edge === 'left' ? '● ' : ''}Dock on Left Edge`, click: () => { dockManager.setEnabled(true); dockManager.setEdge('left'); } },
  ];
  runtimeTray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Agent Gitu', click: showWorkspace },
    { label: 'Agent Dock (Ctrl+Shift+G)', submenu: dockItems },
    { label: 'Workspace Agent', submenu: workspaceAgentItems },
    { label: 'Local PC Control (Cloud)', submenu: localPcItems },
    { label: 'Connect Android phone', submenu: phoneItems },
    { type: 'separator' },
    { label: 'Exit interface (keep agents running)', click: () => { keepEngineRunning = true; app.quit(); } },
    { label: 'Quit Agent Gitu and stop agents', click: () => { keepEngineRunning = false; app.quit(); } },
  ]));
}
function showWorkspace(){const target=activeAppUrl();if(mainWindow&&!mainWindow.isDestroyed()){mainWindow.show();if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}else if(target){createMainWindow(target);}else{void openLauncherView('choice');}}
function createRuntimeTray(){if(runtimeTray)return;const icon=nativeImage.createFromPath(APP_ICON_PATH).resize({width:24,height:24});runtimeTray=new Tray(icon);runtimeTray.setToolTip('Agent Gitu — agent engine running independently');updateRuntimeTray();runtimeTray.on('right-click',updateRuntimeTray);runtimeTray.on('double-click',showWorkspace);}

function stopLauncherPolling() {
  if (launcherPollingTimer) {
    clearInterval(launcherPollingTimer);
    launcherPollingTimer = null;
  }
}

function sendLauncherState(payload) {
  if (!startupWindow || startupWindow.isDestroyed()) return;
  startupWindow.webContents.send('gitu:launcher:state', payload);
}

function resizeStartupWindow(width, height) {
  if (!startupWindow || startupWindow.isDestroyed() || typeof startupWindow.setSize !== 'function') return;
  const [curW, curH] = typeof startupWindow.getSize === 'function' ? startupWindow.getSize() : [width, height];
  if (curW !== width || curH !== height) {
    startupWindow.setResizable?.(true);
    startupWindow.setSize(width, height);
    startupWindow.center?.();
    startupWindow.setResizable?.(false);
  }
}

async function buildCloudLauncherPayload(extra = {}) {
  const auth = await desktopAuthStore.getAuth().catch(() => ({ token: '', user: null }));
  const state = await cloudAgentManager.refresh().catch((err) => ({
    signedIn: Boolean(auth && auth.token),
    authExpired: false,
    user: null,
    wallet: null,
    instances: [],
    plans: [],
    freeClaim: null,
    instancesError: err && err.message ? err.message : 'Could not refresh Cloud Servers.',
    error: err && err.message ? err.message : 'Could not refresh Cloud Servers.',
  }));
  log(
    `cloud launcher refresh: signedIn=${Boolean(state.signedIn)} authExpired=${Boolean(state.authExpired)} ` +
    `instances=${Array.isArray(state.instances) ? state.instances.length : 0} ` +
    `plans=${Array.isArray(state.plans) ? state.plans.length : 0}` +
    `${state.error ? ` err=${state.error}` : ''}`,
  );
  if (state.authExpired) {
    return {
      redirectSignIn: true,
      authExpired: true,
      error: 'Your Pikpam session expired. Please sign in with Pikpam again.',
    };
  }
  if (!state.signedIn) {
    return {
      redirectSignIn: true,
      authExpired: false,
      error: 'Sign in with Pikpam to view your Cloud Servers.',
    };
  }
  const pc = localPcBridge.getStatus();
  return {
    view: 'cloud',
    user: state.user || auth.user || null,
    wallet: state.wallet || null,
    instances: state.instances || [],
    plans: state.plans || [],
    freeClaim: state.freeClaim || null,
    pcEnabled: pc.enabled,
    pcPolicy: pc.policy,
    instancesError: state.instancesError || '',
    ...extra,
    error: extra.error || state.error || '',
  };
}

async function openLauncherView(view, extra = {}) {
  await showStartupWindow();
  stopLauncherPolling();
  if (view === 'splash') {
    resizeStartupWindow(520, 420);
    sendLauncherState({ view: 'splash', ...extra });
    return;
  }
  resizeStartupWindow(780, 620);
  if (view === 'signin') {
    sendLauncherState({ view: 'signin', ...extra });
    return;
  }
  if (view === 'choice') {
    const auth = await desktopAuthStore.getAuth().catch(() => ({ token: '', user: null }));
    const cloud = auth.token ? await cloudAgentManager.refresh().catch(() => null) : null;
    const pref = cloudAgentManager.getModePreference();
    sendLauncherState({
      view: 'choice',
      user: (cloud && cloud.user) || auth.user || null,
      wallet: (cloud && cloud.wallet) || null,
      serverStatus: resolveServerInfo(),
      rememberChoice: pref.rememberChoice,
      ...extra,
    });
    return;
  }
  if (view === 'cloud') {
    const payload = await buildCloudLauncherPayload(extra);
    if (payload.redirectSignIn) {
      if (payload.authExpired) desktopAuthStore.clearAuth();
      await openLauncherView('signin', { error: payload.error });
      return;
    }
    sendLauncherState(payload);
    if ((payload.instances || []).some((inst) => String(inst.status || '').toUpperCase() === 'PROVISIONING')) {
      launcherPollingTimer = setInterval(() => {
        if (!startupWindow || startupWindow.isDestroyed()) {
          stopLauncherPolling();
          return;
        }
        void buildCloudLauncherPayload().then((next) => {
          if (next.redirectSignIn) {
            stopLauncherPolling();
            if (next.authExpired) desktopAuthStore.clearAuth();
            void openLauncherView('signin', { error: next.error });
            return;
          }
          sendLauncherState(next);
          if (!(next.instances || []).some((inst) => String(inst.status || '').toUpperCase() === 'PROVISIONING')) {
            stopLauncherPolling();
          }
        }).catch(() => {});
      }, 10_000);
      if (launcherPollingTimer.unref) launcherPollingTimer.unref();
    }
    return;
  }
  if (view === 'download') {
    sendLauncherState({ view: 'download', ...extra });
  }
}

async function signOutAndShowPicker() {
  stopLauncherPolling();
  desktopAuthStore.clearAuth();
  cloudAgentManager.setModePreference({ rememberChoice: false });
  localPcBridge.pause();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
  await openLauncherView('signin');
}

function registerStartupLauncherIpc(win) {
  const isStartupSender = (event) => {
    try {
      return !win.isDestroyed() &&
        event.senderFrame === win.webContents.mainFrame &&
        event.senderFrame.url === pathToFileURL(STARTUP_HTML_PATH).href;
    } catch {
      return false;
    }
  };
  const handle = (channel, fn) => {
    win.webContents.ipc.handle(channel, async (event, ...args) => {
      if (!isStartupSender(event)) return { ok: false, error: 'Blocked untrusted frame.' };
      return fn(...args);
    });
  };

  win.webContents.ipc.on('gitu:startup-retry', (event) => {
    if (!isStartupSender(event) || starting) return;
    void start().catch(showStartupFailure);
  });

  handle('gitu:launcher:sign-in-pikpam', async () => {
    if (activeOAuthFlow) activeOAuthFlow.cancel();
    activeOAuthFlow = startDesktopPikpamOAuth({
      openExternal: (url) => shell.openExternal(url),
      fetchImpl: desktopFetch,
    });
    const result = await activeOAuthFlow.promise;
    activeOAuthFlow = null;
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
    if (!result || !result.ok) {
      return result || { ok: false, error: 'Sign-in failed.' };
    }
    desktopAuthStore.saveAuth({ token: result.token, user: result.user });
    await openLauncherView('choice');
    return { ok: true };
  });

  handle('gitu:launcher:cancel-sign-in', () => {
    if (activeOAuthFlow) {
      activeOAuthFlow.cancel();
      activeOAuthFlow = null;
    }
    return { ok: true };
  });

  handle('gitu:launcher:sign-out', async () => {
    await signOutAndShowPicker();
    return { ok: true };
  });

  handle('gitu:launcher:choose-mode', async (opts = {}) => {
    const auth = await desktopAuthStore.getAuth().catch(() => ({ token: '' }));
    if (!auth || !auth.token) {
      await openLauncherView('signin', { error: 'Sign in with Pikpam to continue.' });
      return { ok: false, error: 'Sign in with Pikpam to continue.' };
    }
    const mode = opts && opts.mode === 'cloud' ? 'cloud' : 'local';
    if (typeof opts?.rememberChoice === 'boolean') {
      cloudAgentManager.setModePreference({ chosenMode: mode, rememberChoice: opts.rememberChoice });
    } else {
      cloudAgentManager.setModePreference({ chosenMode: mode });
    }
    if (mode === 'cloud') {
      await openLauncherView('cloud');
      return { ok: true };
    }
    return await startLocalMode({ fromCloudSwitch: false });
  });

  handle('gitu:launcher:back-to-choice', async () => {
    await openLauncherView('choice');
    return { ok: true };
  });

  handle('gitu:launcher:refresh-cloud', async () => {
    await openLauncherView('cloud');
    return { ok: true };
  });

  handle('gitu:launcher:connect-cloud', async (vpsId) => {
    const res = await cloudAgentManager.connectCloud(vpsId);
    if (res && res.ok) {
      stopLauncherPolling();
      dockManager.start();
      updateRuntimeTray();
    }
    return res;
  });

  handle('gitu:launcher:claim-free', async (params) => {
    const res = await cloudAgentManager.claimFreeCloud(params);
    await openLauncherView('cloud', res && !res.ok && res.error ? { error: res.error } : {});
    return res;
  });

  handle('gitu:launcher:buy-cloud', async (params) => {
    const res = await cloudAgentManager.buyCloud(params);
    if (res && res.ok && !res.pendingPayment) {
      await openLauncherView('cloud');
    }
    return res;
  });

  handle('gitu:launcher:verify-order', async (reference) => {
    const res = await cloudAgentManager.verifyCloudOrder(reference);
    if (res && res.ok) {
      await openLauncherView('cloud');
    }
    return res;
  });

  handle('gitu:launcher:open-topup', () => cloudAgentManager.openTopup());

  handle('gitu:launcher:update-pc-policy', (patch) => {
    return { ok: true, ...localPcBridge.updatePolicy(patch || {}) };
  });

  handle('gitu:launcher:cancel-download', async () => {
    if (activeDownloadAbort) {
      activeDownloadAbort.abort();
      activeDownloadAbort = null;
    }
    const auth = await desktopAuthStore.getAuth().catch(() => ({ token: '' }));
    if (auth && auth.token) {
      await openLauncherView('choice');
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      closeStartupWindow();
      mainWindow.show();
    } else {
      await openLauncherView('signin');
    }
    return { ok: true };
  });
}

async function showStartupWindow() {
  if (startupWindow && !startupWindow.isDestroyed()) { startupWindow.show(); return; }
  const win = new BrowserWindow({
    width: 520, height: 420, resizable: false, show: false,
    title: 'Agent Gitu', icon: APP_ICON_PATH, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111111' : '#fafaf9',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: nativeTheme.shouldUseDarkColors ? '#111111' : '#fafaf9', symbolColor: nativeTheme.shouldUseDarkColors ? '#e8e8e8' : '#242422', height: 32 },
    webPreferences: { preload: path.join(__dirname, 'startup-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  startupWindow = win;
  win.on('closed', () => {
    stopLauncherPolling();
    if (activeOAuthFlow) {
      activeOAuthFlow.cancel();
      activeOAuthFlow = null;
    }
    if (startupWindow === win) startupWindow = null;
  });
  registerStartupLauncherIpc(win);
  try {
    await win.loadFile(STARTUP_HTML_PATH);
  } catch (err) {
    // A startup page that cannot load must not leave an invisible, unrecoverable
    // window behind: drop it so the failure path can quit or retry visibly.
    log(`startup window failed to load: ${err && err.message}`);
    startupWindow = null;
    if (!win.isDestroyed()) win.destroy();
    throw err;
  }
  if (!win.isDestroyed()) win.show();
}

function startupStatus(text, failed = false) {
  if (startupWindow && !startupWindow.isDestroyed()) startupWindow.webContents.send('gitu:startup-status', { text, failed });
}

function closeStartupWindow() {
  stopLauncherPolling();
  const win = startupWindow;
  startupWindow = null;
  if (win && !win.isDestroyed()) win.close();
}

function showStartupFailure(err) {
  log(`fatal: ${err && err.stack ? err.stack : err}`);
  if (startupWindow && !startupWindow.isDestroyed()) startupStatus('Your workspace could not start. Try again, or close and reopen Agent Gitu.', true);
  else app.quit();
}

let browserWin = null;
let driving = 0;
// Console warnings/errors from the driven page (newest last). Cleared on real
// navigations; screenshots surface the tail to the agent as grounding text.
let consoleLog = [];

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(path.join(os.tmpdir(), 'hermes-desktop.log'), line);
  } catch {}
  try {
    fs.appendFileSync(path.join(os.homedir(), '.hermes-desktop.log'), line);
  } catch {}
}

// Electron changed the console-message payload across versions: legacy builds
// pass (event, level:number, message, line, sourceId); newer ones pass a single
// event object with .level/.message/.lineNumber/.sourceId. Handle both.
function recordConsoleMessage(...args) {
  const event = args[0] ?? {};
  // Electron 32+ emits (event, details); older builds emit
  // (event, level:number, message, line, sourceId).
  const details = args[1] && typeof args[1] === 'object' ? args[1] : event;
  let level, message, line, sourceId;
  if (typeof args[1] === 'number') {
    level = args[1];
    message = args[2];
    line = args[3];
    sourceId = args[4];
  } else {
    level = details.level;
    message = details.message;
    line = details.lineNumber;
    sourceId = details.sourceId;
  }
  const numeric = typeof level === 'number' ? level : { verbose: 0, info: 1, warning: 2, error: 3 }[String(level)] ?? 1;
  if (numeric < 2) return;
  const label = numeric >= 3 ? 'error' : 'warn';
  const src = String(sourceId || '').split('/').pop() || '';
  consoleLog.push(`${label}: ${String(message).slice(0, 300)}${src ? ` (${src}${line ? ':' + line : ''})` : ''}`);
  if (consoleLog.length > 100) consoleLog.splice(0, consoleLog.length - 100);
}

function ensureBrowserWin() {
  if (browserWin && !browserWin.isDestroyed()) return browserWin;
  browserWin = new BrowserWindow({
    width: 1280,
    height: 900,
    title: 'Agent Gitu Browser',
    icon: APP_ICON_PATH,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      backgroundThrottling: false,
      // Agents are often asked to read a PDF on the web; the built-in viewer is a
      // plugin, so Chromium only renders it when plugins are enabled.
      plugins: true,
    },
  });
  consoleLog = [];
  browserWin.webContents.on('console-message', (...args) => {
    try {
      recordConsoleMessage(...args);
    } catch {
      /* never let logging break the page */
    }
  });
  // A fresh document starts with a clean console slate; SPA in-page routes
  // keep history so errors seen on route clicks still reach the agent.
  browserWin.webContents.on('did-navigate', () => {
    consoleLog = [];
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    const b = mainWindow.getBounds();
    browserWin.setPosition(b.x + 140, b.y + 90);
  }
  // This window keeps backgroundThrottling disabled so driven pages keep
  // rendering while the agent works; that can also leave it frame-evicted
  // after being hidden (electron/electron#42378), so repaint on reveal.
  const repaintBrowser = () => {
    if (browserWin && !browserWin.isDestroyed()) {
      try {
        browserWin.webContents.invalidate();
      } catch {
        /* best-effort repaint */
      }
    }
  };
  browserWin.on('show', repaintBrowser);
  browserWin.on('restore', repaintBrowser);
  browserWin.loadURL('about:blank').catch(() => {});
  browserWin.on('closed', () => {
    browserWin = null;
  });
  return browserWin;
}

function stateOf(win) {
  const wc = win.webContents;
  return {
    available: true,
    url: wc.getURL(),
    title: wc.getTitle(),
    canBack: wc.canGoBack(),
    canForward: wc.canGoForward(),
    loading: wc.isLoading(),
    driving: driving > 0,
  };
}

function blankState() {
  return { available: true, url: '', title: '', canBack: false, canForward: false, loading: false, driving: false };
}

function injectBanner(win) {
  return win.webContents
    .executeJavaScript(
      `(function(){
        var b = document.getElementById('hermes-drive-banner');
        if (!b) {
          b = document.createElement('div');
          b.id = 'hermes-drive-banner';
          b.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#7c6cf0;color:#fff;border-radius:999px;padding:7px 16px;font:600 12px system-ui,sans-serif;box-shadow:0 4px 16px rgba(124,108,240,.55);pointer-events:none';
          document.documentElement.appendChild(b);
        }
        b.textContent = '\\u26A1 Agent Gitu is driving the browser';
        b.style.display = 'block';
        clearTimeout(b._t);
        b._t = setTimeout(function(){ b.style.display = 'none'; }, 1600);
        return true;
      })()`,
    )
    .catch(() => {});
}

function injectCursor(win, x, y) {
  return win.webContents
    .executeJavaScript(
      `(function(x, y){
        var c = document.getElementById('hermes-drive-cursor');
        if (!c) {
          c = document.createElement('div');
          c.id = 'hermes-drive-cursor';
          c.style.cssText = 'position:fixed;z-index:2147483647;width:0;height:0;pointer-events:none;transition:left .45s cubic-bezier(.2,.7,.3,1),top .45s cubic-bezier(.2,.7,.3,1)';
          c.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))"><path d="M4 2l14 12-6 1 3.5 6.5-3 1.5L9 16l-5 4z" fill="#111" stroke="#fff" stroke-width="1"/></svg>';
          document.documentElement.appendChild(c);
        }
        c.style.left = x + 'px';
        c.style.top = y + 'px';
        var r = document.createElement('div');
        r.style.cssText = 'position:fixed;z-index:2147483646;left:' + x + 'px;top:' + y + 'px;width:26px;height:26px;margin:-13px 0 0 -13px;border:2px solid #7c6cf0;border-radius:50%;pointer-events:none;animation:hermesRipple .6s ease-out forwards';
        var st = document.createElement('style');
        st.textContent = '@keyframes hermesRipple{from{transform:scale(.4);opacity:.9}to{transform:scale(1.6);opacity:0}}';
        document.documentElement.appendChild(st);
        document.documentElement.appendChild(r);
        setTimeout(function(){ r.remove(); st.remove(); }, 700);
        return true;
      })(${Math.round(x)}, ${Math.round(y)})`,
    )
    .catch(() => {});
}

async function withDriving(win, fn) {
  driving += 1;
  if (win.isMinimized()) win.restore();
  win.show();
  await injectBanner(win);
  try {
    return await fn();
  } finally {
    driving = Math.max(0, driving - 1);
  }
}

const KEY_MAP = {
  enter: 'Return',
  return: 'Return',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  space: 'Space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function triggerAndWaitForLoad(win, trigger) {
  const wc = win.webContents;
  return new Promise((resolve) => {
    let settled = false;
    let quietTimer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      wc.removeListener('did-stop-loading', finish);
      if (quietTimer) clearTimeout(quietTimer);
      clearTimeout(timeout);
      resolve();
    };
    // History navigation and reload are asynchronous.  Wait for Electron's
    // completion signal so a follow-up screenshot observes the new document.
    const timeout = setTimeout(finish, 15_000);
    wc.once('did-stop-loading', finish);
    trigger();
    // A disabled history action does not emit loading events, so do not leave
    // the caller waiting for the full timeout in that case.
    if (!settled) {
      quietTimer = setTimeout(() => {
        if (!wc.isLoading()) finish();
      }, 150);
    }
  });
}

// Post-action verification: after a state-changing browser action (click,
// fill, press, ...), wait until the page finishes loading or stays quiet for
// `quietMs`, so the state returned to the agent reflects the settled page
// (new URL, new title, loading=false) instead of a mid-navigation snapshot.
async function settle(win, quietMs) {
  const wc = win.webContents;
  const deadline = Date.now() + 15_000;
  let quietStart = Date.now();
  for (;;) {
    if (Date.now() > deadline || wc.isDestroyed()) return;
    if (wc.isLoading()) {
      quietStart = Date.now();
      // The user can close the window mid-load: a destroyed webContents never
      // emits 'did-stop-loading', which would hang the caller (and the agent's
      // tool call) forever. Bound the wait and always clean up the listener.
      await new Promise((resolve) => {
        const timer = setTimeout(done, 15_000);
        function done() {
          clearTimeout(timer);
          if (!wc.isDestroyed()) wc.removeListener('did-stop-loading', done);
          resolve();
        }
        wc.once('did-stop-loading', done);
      });
      return;
    }
    await sleep(120);
    if (wc.isDestroyed()) return;
    if (!wc.isLoading() && Date.now() - quietStart >= (quietMs || 500)) return;
  }
}

function rectOfSelector(win, selector) {
  return win.webContents.executeJavaScript(
    `(function(sel){
      var el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      var r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })(${JSON.stringify(String(selector))})`,
  );
}

function realClick(win, x, y) {
  const wc = win.webContents;
  const px = Math.round(x);
  const py = Math.round(y);
  wc.sendInputEvent({ type: 'mouseMove', x: px, y: py });
  wc.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount: 1 });
}

function makeBrowserBridge(normalizeUrl) {
  return {
    available: () => true,
    state: () => (browserWin && !browserWin.isDestroyed() ? stateOf(browserWin) : blankState()),
    async navigate(url) {
      const win = ensureBrowserWin();
      const normalized = normalizeUrl(String(url ?? ''));
      await withDriving(win, () => win.loadURL(normalized));
      return stateOf(win);
    },
    async back() {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        if (win.webContents.canGoBack()) {
          await triggerAndWaitForLoad(win, () => win.webContents.goBack());
        }
      });
      return stateOf(win);
    },
    async forward() {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        if (win.webContents.canGoForward()) {
          await triggerAndWaitForLoad(win, () => win.webContents.goForward());
        }
      });
      return stateOf(win);
    },
    async reload() {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        await triggerAndWaitForLoad(win, () => win.webContents.reload());
      });
      return stateOf(win);
    },
    async click(x, y) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        await injectCursor(win, x, y);
        await sleep(500);
        realClick(win, x, y);
        await settle(win);
      });
      return stateOf(win);
    },
    async clickSelector(selector) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        const pos = await rectOfSelector(win, selector);
        if (!pos) throw new Error(`selector not found on page: ${selector}`);
        await injectCursor(win, pos.x, pos.y);
        await sleep(500);
        realClick(win, pos.x, pos.y);
        await settle(win);
      });
      return stateOf(win);
    },
    async hover(x, y) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        await injectCursor(win, x, y);
        await sleep(300);
        win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
      });
      return stateOf(win);
    },
    async scroll(x, y, deltaY) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        await injectCursor(win, x, y);
        const steps = Math.max(1, Math.min(10, Math.ceil(Math.abs(deltaY) / 120)));
        const per = Math.round(deltaY / steps);
        for (let i = 0; i < steps; i++) {
          win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY: per });
          await sleep(60);
        }
      });
      return stateOf(win);
    },
    async type(text) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        for (const ch of String(text)) {
          win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
          await sleep(25);
        }
      });
      return stateOf(win);
    },
    async fill(selector, text) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        const pos = await rectOfSelector(win, selector);
        if (!pos) throw new Error(`selector not found on page: ${selector}`);
        await injectCursor(win, pos.x, pos.y);
        const result = await win.webContents.executeJavaScript(
          `(function(sel, text){
            var el = document.querySelector(sel);
            if (!el) return { ok: false };
            el.focus();
            var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : (el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
            var desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(el, text); else el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true };
          })(${JSON.stringify(String(selector))}, ${JSON.stringify(String(text))})`,
        );
        if (!result || !result.ok) throw new Error(`could not fill ${selector}`);
        await settle(win);
      });
      return stateOf(win);
    },
    async select(selector, value) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        const result = await win.webContents.executeJavaScript(
          `(function(sel, val){
            var el = document.querySelector(sel);
            if (!el || el.tagName !== 'SELECT') return { ok: false };
            var opt = null;
            for (var i = 0; i < el.options.length; i++) {
              var o = el.options[i];
              if (o.value === val || (o.text || '').toLowerCase() === String(val).toLowerCase()) { opt = o; break; }
            }
            if (!opt) return { ok: false };
            el.value = opt.value;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, chosen: opt.value };
          })(${JSON.stringify(String(selector))}, ${JSON.stringify(String(value))})`,
        );
        if (!result || !result.ok) throw new Error(`could not select "${value}" in ${selector}`);
        await settle(win);
      });
      return stateOf(win);
    },
    async press(key) {
      const win = ensureBrowserWin();
      await withDriving(win, async () => {
        const mapped = KEY_MAP[String(key).toLowerCase()] ?? String(key);
        win.webContents.sendInputEvent({ type: 'rawKeyDown', keyCode: mapped });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: mapped });
        // Enter/Escape can navigate or dismiss dialogs; confirm the page state.
        await settle(win);
      });
      return stateOf(win);
    },
    async wait(ms) {
      const win = ensureBrowserWin();
      await sleep(Math.max(0, Math.min(10000, Number(ms) || 0)));
      return stateOf(win);
    },
    // Non-visual eyes: run a JS expression in the page for the evidence
    // collector (DOM counts, accessibility, layout geometry). Returns the
    // JSON-serializable result; throws propagate to the collector.
    async evaluate(expression) {
      const win = ensureBrowserWin();
      return withDriving(win, () => win.webContents.executeJavaScript(String(expression), true));
    },
    // Console warnings/errors since the last navigation — no image needed.
    consoleErrors() {
      return consoleLog.slice(-8);
    },
    // Responsive probing: resize the CONTENT area (chrome excluded) so the
    // page's innerWidth/innerHeight match the requested viewport.
    async setViewport(width, height) {
      const win = ensureBrowserWin();
      const w = Math.max(200, Math.min(4000, Math.round(Number(width) || 1280)));
      const h = Math.max(200, Math.min(4000, Math.round(Number(height) || 900)));
      win.setContentSize(w, h);
      await settle(win);
      return stateOf(win);
    },
    async screenshot() {
      const win = ensureBrowserWin();
      const image = await win.webContents.capturePage();
      // Ground the screenshot with page facts a text-only model can use:
      // visible-text digest plus console warnings/errors since last navigate.
      let textDigest;
      let readyState;
      try {
        const info = await win.webContents.executeJavaScript(
          `(function(){
            var t = (document.body && document.body.innerText) || '';
            t = t.replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 1500);
            return { text: t, ready: document.readyState };
          })()`,
        );
        if (info && typeof info.text === 'string') {
          textDigest = info.text;
          readyState = info.ready;
        }
      } catch {
        /* about:blank or crashed renderer — diagnostics are best-effort */
      }
      const consoleErrors = consoleLog.slice(-8);
      // Vision models bill by image size; downscale to a max edge and encode
      // JPEG for large captures before the payload enters model context.
      try {
        const MAX_DIM = 1280;
        const JPEG_QUALITY = 60;
        const COMPRESS_BYTES = 160 * 1024;
        const size = image.getSize();
        const longest = Math.max(size.width, size.height);
        let out = image;
        if (longest > MAX_DIM) {
          const scale = MAX_DIM / longest;
          out = image.resize({
            width: Math.max(1, Math.round(size.width * scale)),
            height: Math.max(1, Math.round(size.height * scale)),
          });
        }
        const pngBytes = out.toPNG();
        const payload =
          pngBytes.length > COMPRESS_BYTES
            ? { pngBase64: out.toJPEG(JPEG_QUALITY).toString('base64'), mime: 'image/jpeg' }
            : { pngBase64: pngBytes.toString('base64'), mime: 'image/png' };
        return {
          ...payload,
          state: stateOf(win),
          ...(consoleErrors.length ? { consoleErrors } : {}),
          ...(textDigest ? { textDigest } : {}),
          ...(readyState && readyState !== 'complete' ? { loadIncomplete: true } : {}),
        };
      } catch (err) {
        log(`screenshot optimization failed, falling back to raw PNG: ${err && err.message}`);
        return {
          pngBase64: image.toPNG().toString('base64'),
          mime: 'image/png',
          state: stateOf(win),
          ...(consoleErrors.length ? { consoleErrors } : {}),
          ...(textDigest ? { textDigest } : {}),
          ...(readyState && readyState !== 'complete' ? { loadIncomplete: true } : {}),
        };
      }
    },
    async focus() {
      const win = ensureBrowserWin();
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return stateOf(win);
    },
  };
}

function createMainWindow(initialUrl) {
  const windowColors = (theme) => theme === 'light'
    ? { color: '#fafaf9', symbolColor: '#242422' }
    : { color: '#111111', symbolColor: '#e8e8e8' };
  const initialColors = windowColors(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 900,
    minHeight: 600,
    // The desktop shell exists to show the web UI. Start maximized so the
    // workspace uses the available desktop area while retaining normal
    // window controls for people who prefer to restore or resize it.
    show: false,
    title: 'Agent Gitu',
    icon: APP_ICON_PATH,
    autoHideMenuBar: true,
    // Window controls share the app's resolved light or dark appearance.
    backgroundColor: initialColors.color,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      ...initialColors,
      height: 32,
    },
    // Do NOT set backgroundThrottling: false here. On Windows it triggers
    // electron/electron#42378: once the window is hidden/minimized, Chromium
    // evicts the compositor frame ~5 minutes later and the window renders
    // blank even though the DOM and renderer are perfectly healthy.
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Chromium draws PDFs with its internal viewer, which Electron treats as a
      // plugin and disables by default. Without this the cowork document modal
      // shows a blank frame for every PDF an agent generates. Isolation stays
      // on (contextIsolation + the preview page's own CSP).
      plugins: true,
    },
  });

  // Belt-and-braces for the same frame-eviction family of bugs: ask for a
  // fresh frame whenever the window becomes visible again. Without this a
  // minimized/occluded window can be restored to an empty surface until the
  // user resizes it.
  const forceRepaint = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.invalidate();
    } catch {
      /* the window can be gone mid-restore; repaint is best-effort */
    }
  };
  mainWindow.on('show', forceRepaint);
  mainWindow.on('restore', forceRepaint);
  mainWindow.on('maximize', forceRepaint);

  let revealed = false;
  const localOrigin = () => (boundPort ? `http://127.0.0.1:${boundPort}` : '');
  const appUrl = initialUrl || localOrigin();
  let currentUrl = appUrl;
  const themedWindow = mainWindow;
  // Allow microphone/audio permissions for LiveKit voice calls on trusted local & cloud Agent Gitu origins.
  try {
    const ses = mainWindow.webContents.session;
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      if (permission === 'media' || permission === 'audioCapture' || permission === 'microphone') {
        try { return cloudAgentManager.isTrustedOrigin(new URL(requestingOrigin).origin); } catch { return false; }
      }
      return false;
    });
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (permission === 'media' || permission === 'audioCapture' || permission === 'microphone') {
        const originUrl = (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
        try {
          if (cloudAgentManager.isTrustedOrigin(new URL(originUrl).origin)) {
            callback(true);
            return;
          }
        } catch {}
      }
      callback(false);
    });
  } catch { /* best-effort permission wiring */ }
  const pickLocalFolder = async () => {
    const dialog = lazyElectronApi('dialog');
    if (!dialog || typeof dialog.showOpenDialog !== 'function') return null;
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const result = await dialog.showOpenDialog(targetWin, {
      properties: ['openDirectory'],
      title: 'Choose folder to share with Cloud Agent',
    });
    if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) return null;
    return result.filePaths[0];
  };
  const pickCodingProjectFolder = async () => {
    const dialog = lazyElectronApi('dialog');
    if (!dialog || typeof dialog.showOpenDialog !== 'function') return null;
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const result = await dialog.showOpenDialog(targetWin, {
      properties: ['openDirectory'],
      title: 'Select a local project folder',
    });
    if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) return null;
    return result.filePaths[0];
  };
  require('./project-folder.cjs').registerProjectFolder(themedWindow.webContents, (origin) => Boolean(localOrigin() && origin === localOrigin()), (folderPath) => shell.openPath(folderPath), pickCodingProjectFolder);
  require('./app-sign-in.cjs').registerAppSignIn(themedWindow.webContents, (origin) => cloudAgentManager.isTrustedOrigin(origin), (url) => shell.openExternal(url));
  require('./app-sign-in.cjs').registerAuthBrowser(themedWindow.webContents, (origin) => cloudAgentManager.isTrustedOrigin(origin), (url) => shell.openExternal(url));
  registerPhoneAccess(themedWindow.webContents, (origin) => Boolean(localOrigin() && origin === localOrigin()), phoneAccessStatus, () => allowPhoneAccess(true));
  registerCloudAgent(themedWindow.webContents, cloudAgentManager);
  registerLocalPcBridge(themedWindow.webContents, localPcBridge, (origin) => cloudAgentManager.isTrustedOrigin(origin), pickLocalFolder);
  dockManager.registerMainWindowIpc(themedWindow.webContents);
  dockManager.registerHostHudCompatIpc(themedWindow.webContents);
  themedWindow.webContents.ipc.on('gitu:theme', (event, theme) => {
    if (themedWindow.isDestroyed() || event.senderFrame !== themedWindow.webContents.mainFrame) return;
    if (theme !== 'light' && theme !== 'dark') return;
    try {
      if (!cloudAgentManager.isTrustedOrigin(new URL(event.senderFrame.url).origin)) return;
      const colors = windowColors(theme);
      themedWindow.setBackgroundColor(colors.color);
      themedWindow.setTitleBarOverlay({ ...colors, height: 32 });
      dockManager.setTheme(theme);
    } catch { /* The window may close during a theme change. */ }
  });
  const revealWindow = () => {
    if (startupWindow && !loaded && !failureShown) return;
    if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
    revealed = true;
    log('revealing mainWindow');
    try {
      mainWindow.show();
      mainWindow.maximize();
      closeStartupWindow();
      log(`mainWindow revealed successfully, isVisible=${mainWindow.isVisible()}`);
    } catch (err) {
      log(`error showing mainWindow: ${err && err.message}`);
    }
  };

  mainWindow.webContents.on('console-message', (...args) => {
    try {
      const event = args[0] ?? {};
      const legacy = typeof args[1] === 'number';
      const details = !legacy && args[1] && typeof args[1] === 'object' ? args[1] : event;
      const level = legacy ? args[1] : details.level;
      const message = legacy ? args[2] : details.message;
      const numeric = typeof level === 'number' ? level : { verbose: 0, info: 1, warning: 2, error: 3 }[String(level)] ?? 1;
      if (numeric >= 3) log(`mainWindow console error: ${String(message).slice(0, 300)}`);
    } catch {
      /* never let logging break the page */
    }
  });

  // A stalled or failed first navigation must never leave the user with a
  // permanently blank window (seen under heavy disk load / first-run AV
  // scans). Retry the local UI, then replace the void with a real error page.
  let loaded = false;
  let loadAttempts = 0;
  let failureShown = false;
  let loadWatchdog;
  let retryTimer;
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
  const loadFailurePage = (reason) => {
    clearTimeout(loadWatchdog);
    clearTimeout(retryTimer);
    if (failureShown || !mainWindow || mainWindow.isDestroyed()) return;
    failureShown = true;
    const target = cloudAgentManager.getTarget();
    const isCloud = target && target.mode === 'cloud';
    const localUrl = localOrigin();
    const heading = isCloud
      ? `Could not connect to Cloud Agent (${escapeHtml(target.name || 'Cloud')})`
      : 'Agent Gitu could not load its interface';
    const detailLine = isCloud
      ? `Cloud server endpoint: ${escapeHtml(target.origin || currentUrl)}.`
      : `The local server is running at ${escapeHtml(localUrl)}.`;
    const actionsHtml = isCloud
      ? `<a href="${escapeHtml(localUrl || 'about:blank#gitu-switch-local')}">${localUrl ? 'Back to Local Agent' : 'Choose Local or Cloud'}</a><a class="alt" href="${escapeHtml(target.origin || currentUrl)}">Retry Cloud Agent</a>`
      : `<a href="${escapeHtml(localUrl)}">Try again</a>`;
    const html =
      '<!doctype html><html><head><meta charset="utf-8"><title>Agent Gitu</title>' +
      '<style>html,body{height:100%;margin:0;background:#111;color:#e8e8e8;font:15px/1.6 system-ui,sans-serif;display:flex;align-items:center;justify-content:center}' +
      'main{max-width:520px;padding:32px;text-align:center}h1{font-size:20px;margin:0 0 10px}p{color:#a3a3a3;margin:0 0 18px}' +
      '.actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}' +
      'a{display:inline-block;background:#dedede;color:#171717;text-decoration:none;border-radius:8px;padding:9px 18px;font-weight:600}' +
      'a.alt{background:transparent;color:#e8e8e8;border:1px solid #3f3f46}' +
      '@media(prefers-color-scheme:light){html,body{background:#fafaf9;color:#242422}p{color:#62625e}a{background:#30302e;color:#fff}a.alt{background:transparent;color:#242422;border-color:#d4d4d8}}</style></head>' +
      `<body><main id="gitu-fail"><h1>${heading}</h1><p>${escapeHtml(reason)}</p><p>${detailLine}</p><div class="actions">${actionsHtml}</div></main></body></html>`;
    log(`showing load failure page: ${reason}`);
    mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch((err) => {
      log(`load failure page could not be shown: ${err && err.message}`);
    });
    revealWindow();
  };
  const scheduleRetry = (reason) => {
    if (loaded || failureShown || !mainWindow || mainWindow.isDestroyed()) return;
    if (retryTimer) return;
    if (loadAttempts >= 2) {
      loadFailurePage(reason);
      return;
    }
    loadAttempts += 1;
    log(`retrying page load (${reason}; attempt ${loadAttempts})`);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (loaded || failureShown || !mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.reload();
      armLoadWatchdog();
    }, 1000);
  };
  const armLoadWatchdog = () => {
    clearTimeout(loadWatchdog);
    loadWatchdog = setTimeout(() => {
      if (loaded || !mainWindow || mainWindow.isDestroyed()) return;
      const wc = mainWindow.webContents;
      log(`page load watchdog fired (attempt=${loadAttempts}, url=${wc.getURL()}, loading=${wc.isLoading()})`);
      scheduleRetry('the page stalled');
    }, 20000);
  };
  mainWindow._gituPrepareNavigation = (nextUrl) => {
    currentUrl = nextUrl || appUrl;
    revealed = false;
    loaded = false;
    loadAttempts = 0;
    failureShown = false;
    clearTimeout(retryTimer);
    retryTimer = null;
    armLoadWatchdog();
  };
  const appShellProbe = `(function(){
    if (document.getElementById('gitu-fail')) return 'fail';
    if (document.getElementById('view') && document.getElementById('gearBtn')) return 'app';
    if ((document.querySelector('main.auth') && document.getElementById('authForm')) || (document.querySelector('main.auth-pane') && document.getElementById('pikOAuthBtn'))) return 'auth';
    return 'other';
  })()`;

  mainWindow.once('ready-to-show', () => {
    log('mainWindow ready-to-show fired');
    revealWindow();
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl === 'about:blank#gitu-switch-local') {
      event.preventDefault();
      void openLauncherView('choice');
    }
  });

  mainWindow.webContents.on('did-navigate', (_event, navigatedUrl) => {
    if (!failureShown || typeof navigatedUrl !== 'string') return;
    try {
      const localUrl = localOrigin();
      if (localUrl && new URL(navigatedUrl).origin === localUrl && cloudAgentManager.getTarget().mode === 'cloud') {
        cloudAgentManager.resetToLocalSync();
        currentUrl = localUrl;
        loaded = false;
        loadAttempts = 0;
        failureShown = false;
        armLoadWatchdog();
      }
    } catch {}
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // A Chromium error page also emits did-finish-load; only a document that
    // actually contains the app shell counts as a successful load.
    mainWindow.webContents
      .executeJavaScript(appShellProbe, true)
      .then((state) => {
        if (loaded || !mainWindow || mainWindow.isDestroyed()) return;
        if (state === 'app' || state === 'auth') {
          loaded = true;
          clearTimeout(loadWatchdog);
          log('mainWindow did-finish-load fired (' + (state === 'auth' ? 'sign-in page' : 'app shell present') + ')');
          revealWindow();
          if (state === 'app') {
            void dockManager.refresh();
          }
          const activeTarget = cloudAgentManager.getTarget();
          if (state === 'app' && activeTarget && activeTarget.mode === 'cloud') {
            const cloudLabel = `Cloud: ${activeTarget.name || 'Agent'}`;
            void mainWindow.webContents.executeJavaScript(
              `(function(label){
                try {
                  if (window.__gituAstryx && window.__gituAstryx.hasDesktopCloudSwitcher) return;
                  if (document.getElementById('gituDesktopCloudFallback')) return;
                  var bar = document.createElement('div');
                  bar.id = 'gituDesktopCloudFallback';
                  bar.style.cssText = 'position:fixed;top:12px;right:156px;z-index:2147483640;display:flex;align-items:center;gap:8px;padding:4px 10px;border-radius:999px;background:#1c1c1f;color:#f4f4f5;border:1px solid #3f3f46;font:600 12px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.28);-webkit-app-region:no-drag';
                  var tag = document.createElement('span');
                  tag.textContent = label;
                  var btn = document.createElement('button');
                  btn.type = 'button';
                  btn.textContent = 'Switch to Local';
                  btn.style.cssText = 'border:0;border-radius:999px;padding:3px 9px;background:#f4f4f5;color:#18181b;font:600 11px system-ui,sans-serif;cursor:pointer';
                  btn.onclick = function(){ if (window.gituDesktop && window.gituDesktop.cloudAgent) window.gituDesktop.cloudAgent.switchToLocal(); };
                  bar.appendChild(tag);
                  bar.appendChild(btn);
                  document.body.appendChild(bar);
                } catch {}
              })(${JSON.stringify(cloudLabel)})`,
              true,
            ).catch(() => {});
          }
        } else if (state === 'fail') {
          clearTimeout(loadWatchdog);
          revealWindow();
          log('mainWindow is showing the load failure page');
        } else {
          scheduleRetry('the loaded document was not the app shell');
        }
      })
      .catch((err) => scheduleRetry(`shell probe failed: ${err && err.message}`));
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    log(`mainWindow did-fail-load: ${errorCode} ${errorDescription} ${validatedURL}`);
    revealWindow();
    // -3 is ERR_ABORTED (navigation superseded by a reload), not a failure.
    if (loaded || isMainFrame === false || errorCode === -3) return;
    scheduleRetry(`the load failed (${errorDescription || errorCode})`);
  });

  mainWindow.on('unresponsive', () => log('mainWindow unresponsive'));
  mainWindow.on('responsive', () => log('mainWindow responsive again'));
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log(`mainWindow render-process-gone: ${details && details.reason} exitCode=${details && details.exitCode}`);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      log('reloading after renderer exit');
      loaded = false;
      try {
        mainWindow.webContents.reload();
        armLoadWatchdog();
      } catch (err) {
        log(`reload after renderer exit failed: ${err && err.message}`);
      }
    }, 700);
  });

  // Safety fallback: reveal the window even if first paint never happens. The
  // watchdog above retries the load and surfaces an error page if it keeps
  // failing, so the user is never left staring at an unexplained void.
  setTimeout(() => {
    if (!revealed && (!startupWindow || loaded || failureShown)) {
      log('fallback timer (1500ms) revealing window');
      revealWindow();
    }
  }, 1500);

  if (appUrl) {
    mainWindow.loadURL(appUrl).catch((err) => scheduleRetry(`navigation failed: ${err && err.message}`));
    armLoadWatchdog();
  }
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Compare parsed hosts, not string prefixes: startsWith('http://127.0.0.1')
    // also admits look-alike hosts like http://127.0.0.1.evil.com/.
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { action: 'deny' };
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
    ) {
      return { action: 'allow' };
    }
    // Only web URLs may leave the app: file:, smb: and custom schemes can
    // launch local handlers or executables from renderer-supplied input.
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('close', (e) => {
    log(`mainWindow close event fired! defaultPrevented=${e.defaultPrevented}`);
    if(!quitting&&runtimeTray){e.preventDefault();mainWindow.hide();}
  });
  mainWindow.on('closed', () => {
    log('mainWindow closed event fired!');
    mainWindow = null;
  });
}

async function startLocalEngine({ serverRoot, autoAuthenticate = true } = {}) {
  if (engine && boundPort) {
    const existingUrl = `http://127.0.0.1:${boundPort}`;
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow(existingUrl);
    } else {
      if (typeof mainWindow._gituPrepareNavigation === 'function') {
        mainWindow._gituPrepareNavigation(existingUrl);
      }
      await mainWindow.loadURL(existingUrl);
      showWorkspace();
      closeStartupWindow();
    }
    dockManager.start();
    updateRuntimeTray();
    return existingUrl;
  }
  await showStartupWindow();
  startupStatus('Opening your workspace…');
  engine?.disconnect();
  const appRoot = path.join(__dirname, '..');
  const resolvedServerRoot = serverRoot || resolveServerInfo().serverRoot || appRoot;
  const { connectEngine } = require('./engine-client.cjs');
  engineStartup = connectEngine({
    appRoot,
    serverRoot: resolvedServerRoot,
    onStatus: text => startupStatus(text),
  });
  engine = await engineStartup;
  runtimeStopped = false;
  if (quitting) return '';
  engine.attachBrowser(makeBrowserBridge(normalizeBrowserUrl), {
    onDisconnect: () => {
      log('engine connection lost; agent work belongs to the independent engine');
      const disconnected = engine;
      setTimeout(async () => {
        if (quitting || starting || engine !== disconnected) return;
        try { await disconnected.status(); } catch {
          if (quitting || starting || engine !== disconnected) return;
          await showStartupWindow();
          startupStatus('The agent engine disconnected. Your saved work is preserved. Retry to reconnect or restart it.', true);
        }
      }, 1_500);
    },
    onReconnect: () => log('desktop browser reconnected to the engine'),
  });
  boundPort = engine.port;
  log(`engine connected: pid=${engine.pid} port=${boundPort}`);
  console.log(`[hermes-desktop] UI ready on http://127.0.0.1:${boundPort}`);
  try {
    fs.writeFileSync(path.join(os.tmpdir(), 'hermes-desktop-port'), String(boundPort));
  } catch {
    /* best effort */
  }

  const localUrl = `http://127.0.0.1:${boundPort}`;
  if (autoAuthenticate) {
    const pikpamToken = await readPikpamToken();
    if (pikpamToken) {
      await authenticateServerOrigin(localUrl, pikpamToken, getElectronSessionFetch()).catch((err) => {
        log(`local server auto-auth warning: ${err && err.message}`);
      });
    }
  }

  startupStatus('Loading Agent Gitu…');
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow(localUrl);
  } else {
    if (typeof mainWindow._gituPrepareNavigation === 'function') {
      mainWindow._gituPrepareNavigation(localUrl);
    }
    await mainWindow.loadURL(localUrl);
  }
  log('main window ready for local server');
  dockManager.start();
  updateRuntimeTray();
  void allowPhoneAccess().catch(() => { phoneFirewall = { allowed: false, pending: false, message: 'Use Phone access in Settings to allow the Windows permission request.' }; });
  return localUrl;
}

async function startLocalMode({ fromCloudSwitch = false } = {}) {
  localPcBridge.pause();
  let info = resolveServerInfo();
  if (!info.installed) {
    await openLauncherView('download', { message: 'Preparing local server download…', percent: 0 });
    activeDownloadAbort = new AbortController();
    try {
      info = await installLocalServer({
        appVersion: getAppVersion(),
        signal: activeDownloadAbort.signal,
        onProgress: (progress) => {
          if (startupWindow && !startupWindow.isDestroyed()) {
            startupWindow.webContents.send('gitu:launcher:download-progress', progress);
          }
        },
      });
    } catch (err) {
      const msg = err && err.message ? err.message : 'Could not download the local server.';
      if (activeDownloadAbort && activeDownloadAbort.signal.aborted) {
        return { ok: false, cancelled: true, error: 'Download cancelled.' };
      }
      await openLauncherView('download', { message: 'Local server download failed.', error: msg });
      return { ok: false, error: msg };
    } finally {
      activeDownloadAbort = null;
    }
  }

  try {
    await openLauncherView('splash');
    await startLocalEngine({ serverRoot: info.serverRoot, autoAuthenticate: true });
    return { ok: true, mode: 'local' };
  } catch (err) {
    const msg = err && err.message ? err.message : 'Could not start the local server.';
    if (fromCloudSwitch) {
      await openLauncherView('choice', { error: msg });
    } else {
      showStartupFailure(err);
    }
    return { ok: false, error: msg };
  }
}

async function start() {
  if (starting) return;
  starting = true;
  log('start() begin');
  try {
    if (process.env.AGENT_GITU_DESKTOP_MODE === 'local') {
      await startLocalMode({ fromCloudSwitch: false });
      return;
    }

    await showStartupWindow();
    startupStatus('Checking your session…');

    const auth = await desktopAuthStore.getAuth();
    let signedIn = Boolean(auth && auth.token);
    let cloudState = null;

    if (signedIn) {
      cloudState = await cloudAgentManager.refresh().catch(() => null);
      if (cloudState && cloudState.authExpired) {
        desktopAuthStore.clearAuth();
        signedIn = false;
      }
    }

    if (!signedIn) {
      await openLauncherView('signin');
      return;
    }

    const pref = cloudAgentManager.getModePreference();
    if ((pref.rememberChoice && pref.chosenMode === 'cloud') || pref.autoConnectCloud) {
      const auto = await cloudAgentManager.tryAutoConnectOnLaunch().catch(() => ({ attempted: false }));
      if (auto && auto.ok) {
        dockManager.start();
        updateRuntimeTray();
        return;
      }
      await openLauncherView('cloud');
      return;
    }

    if (pref.rememberChoice && pref.chosenMode === 'local') {
      await startLocalMode({ fromCloudSwitch: false });
      return;
    }

    await openLauncherView('choice');
  } catch (err) {
    log(`start() fatal error: ${err && err.stack ? err.stack : err}`);
    throw err;
  } finally {
    starting = false;
    engineStartup = null;
  }
}

process.on('uncaughtException', (err) => {
  log(`uncaughtException: ${err && err.stack ? err.stack : err}`);
});
process.on('unhandledRejection', (reason) => {
  log(`unhandledRejection: ${reason && reason.stack ? reason.stack : reason}`);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  log('singleInstanceLock not acquired; quitting secondary process');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('second-instance triggered');
    if (startupWindow && !startupWindow.isDestroyed()) {
      startupWindow.show();
      startupWindow.focus();
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) {
        log('second-instance: window was hidden, showing now');
        mainWindow.show();
        mainWindow.maximize();
      }
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (activeAppUrl()) {
      log('second-instance: recreating main window');
      createMainWindow(activeAppUrl());
    }
  });
  app.whenReady().then(()=>{createRuntimeTray();return start();}).catch(showStartupFailure);
  app.on('activate', () => {
    const target = activeAppUrl();
    if (BrowserWindow.getAllWindows().length === 0) {
      if (target) createMainWindow(target);
      else void showStartupWindow();
    }
  });
  app.on('before-quit', (event) => {
    log('app before-quit event fired');
    quitting=true;
    stopLauncherPolling();
    if (activeDownloadAbort) { activeDownloadAbort.abort(); activeDownloadAbort = null; }
    if (activeOAuthFlow) { activeOAuthFlow.cancel(); activeOAuthFlow = null; }
    void localPcBridge.dispose().catch(() => {});
    dockManager.destroy();
    if (keepEngineRunning) {
      engine?.disconnect();
      log('interface exiting; independent engine retained');
      return;
    }
    if ((engine || engineStartup) && !runtimeStopped) {
      event.preventDefault();
      if (stoppingEngine) return;
      stoppingEngine = true;
      void (async () => {
        if (!engine && engineStartup) { try { engine = await engineStartup; } catch {} }
        await engine?.stop();
        runtimeStopped=true; runtimeTray?.destroy(); runtimeTray=null; app.quit();
      })().catch(async error => {
        stoppingEngine=false; quitting=false;
        log(`engine shutdown is incomplete: ${error.message}`);
        await showStartupWindow();
        startupStatus('The agent engine is still stopping. Your work is saved. Try quitting again shortly.', true);
      });
    }
  });
  app.on('will-quit', () => {
    log('app will-quit event fired');
    void localPcBridge.dispose().catch(() => {});
    dockManager.destroy();
    engine?.disconnect();
  });
  app.on('quit', (_e, exitCode) => {
    log(`app quit event fired with code ${exitCode}`);
  });
  app.on('window-all-closed', () => {
    log('app window-all-closed event fired');
    if(quitting||!runtimeTray)app.quit();
  });
}


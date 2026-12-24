const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { exec, execFile } = require('node:child_process');
const { WebSocket } = require('ws');
const { createLocalDesktopWorker } = require('./local-pc-desktop.cjs');

const LOCAL_LINK_PROTOCOL = 1;
const MAX_LOCAL_LINK_FILE_BYTES = 5 * 1024 * 1024;
const MAX_LOCAL_LINK_PAYLOAD_BYTES = 12 * 1024 * 1024;
const MAX_COMMAND_OUTPUT_CHARS = 32_768;
const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10_000, 30_000];
const LOCAL_HTTP_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const DEFAULT_COMPANION_POLICY = {
  allowReadFiles: true,
  allowWrites: true,
  allowCommands: true,
  allowOpenUrl: true,
  allowAgentChat: false,
  allowScreenControl: true,
  allowedFolders: [],
};

const MIME_BY_EXT = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.tsx': 'text/typescript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.csv', '.html', '.css', '.svg', '.yaml', '.yml', '.xml', '.sql',
  '.sh', '.ps1', '.go', '.rs', '.toml', '.log',
]);

function foldPath(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function isWithin(root, candidate) {
  const rel = path.relative(foldPath(root), foldPath(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function hasProtectedSegment(absPath) {
  return absPath
    .split(path.sep)
    .some((seg) => {
      const low = seg.toLowerCase();
      return low === '.hermes' || low === '.agent-gitu-engines';
    });
}

function canonicalExistingOrResolved(targetPath) {
  const abs = path.resolve(targetPath);
  if (fs.existsSync(abs)) {
    try { return fs.realpathSync(abs); } catch { return abs; }
  }
  return abs;
}

function canonicalProspective(targetPath) {
  let probe = path.resolve(targetPath);
  const tail = [];
  for (;;) {
    if (fs.existsSync(probe)) {
      let realBase = probe;
      try { realBase = fs.realpathSync(probe); } catch { realBase = path.resolve(probe); }
      return tail.length > 0 ? path.join(realBase, ...tail.reverse()) : realBase;
    }
    const parent = path.dirname(probe);
    if (parent === probe) return path.resolve(targetPath);
    tail.push(path.basename(probe));
    probe = parent;
  }
}

function validateCloudUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\0]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return null;
    const isLocalHttp = parsed.protocol === 'http:' && LOCAL_HTTP_HOSTS.has(parsed.hostname.toLowerCase());
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null;
    return { origin: parsed.origin, href: parsed.toString() };
  } catch {
    return null;
  }
}

function toWsUrl(cloudOrigin) {
  const validated = validateCloudUrl(cloudOrigin);
  if (!validated) throw new Error('Invalid Cloud Agent URL.');
  const url = new URL(validated.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/api/local-link/ws';
  url.search = '';
  url.hash = '';
  return url.toString();
}

function sanitizeDeviceName(raw, fallback = os.hostname() || 'This PC') {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 64);
  return clean || fallback;
}

function normalizePolicy(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const foldersRaw = Array.isArray(obj.allowedFolders) ? obj.allowedFolders : [];
  const seen = new Set();
  const allowedFolders = [];
  for (const item of foldersRaw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.includes('\0') || trimmed.length > 1024) continue;
    const key = foldPath(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    allowedFolders.push(trimmed);
    if (allowedFolders.length >= 32) break;
  }
  return {
    allowReadFiles: typeof obj.allowReadFiles === 'boolean' ? obj.allowReadFiles : DEFAULT_COMPANION_POLICY.allowReadFiles,
    allowWrites: typeof obj.allowWrites === 'boolean' ? obj.allowWrites : DEFAULT_COMPANION_POLICY.allowWrites,
    allowCommands: typeof obj.allowCommands === 'boolean' ? obj.allowCommands : DEFAULT_COMPANION_POLICY.allowCommands,
    allowOpenUrl: typeof obj.allowOpenUrl === 'boolean' ? obj.allowOpenUrl : DEFAULT_COMPANION_POLICY.allowOpenUrl,
    allowAgentChat: false,
    allowScreenControl: typeof obj.allowScreenControl === 'boolean' ? obj.allowScreenControl : DEFAULT_COMPANION_POLICY.allowScreenControl,
    allowedFolders,
  };
}

function capOutput(text) {
  if (text.length <= MAX_COMMAND_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_COMMAND_OUTPUT_CHARS)}\n[... output truncated at ${MAX_COMMAND_OUTPUT_CHARS} chars]`;
}

function defaultOpenUrl(url) {
  return new Promise((resolve, reject) => {
    let command = 'xdg-open';
    let args = [url];
    if (process.platform === 'win32') {
      command = 'rundll32.exe';
      args = ['url.dll,FileProtocolHandler', url];
    } else if (process.platform === 'darwin') {
      command = 'open';
      args = [url];
    }
    execFile(command, args, { windowsHide: true }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function listDirEntries(dirPath, maxEntries = 200) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.git')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(`${entry.name}/`);
    } else {
      let size = '';
      try { size = ` (${fs.statSync(full).size} bytes)`; } catch {}
      out.push(`${entry.name}${size}`);
    }
    if (out.length >= maxEntries) break;
  }
  return out.join('\n') || '(empty directory)';
}

function searchFilesRecursive(rootPath, pattern, maxResults = 60) {
  const needle = String(pattern || '').trim().toLowerCase();
  if (!needle) return '(empty search pattern)';
  const matches = [];
  const walk = (dir, depth) => {
    if (depth > 8 || matches.length >= maxResults) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (matches.length >= maxResults) break;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.hermes') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (entry.name.toLowerCase().includes(needle)) {
        matches.push(full);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > 512 * 1024) continue;
        const raw = fs.readFileSync(full, 'utf8');
        const lines = raw.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            matches.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
            break;
          }
        }
      } catch {}
    }
  };
  walk(rootPath, 0);
  return matches.join('\n') || '(no matches)';
}

function atomicWriteJson(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function createLocalPcBridge(options = {}) {
  const getConfigPath = typeof options.getConfigPath === 'function'
    ? options.getConfigPath
    : () => String(options.configPath || '');
  const getDefaultHome = typeof options.getDefaultHome === 'function'
    ? options.getDefaultHome
    : () => String(options.defaultHome || path.join(os.homedir(), 'AgentGitu'));
  const getSessionFetch = typeof options.getSessionFetch === 'function'
    ? options.getSessionFetch
    : () => (...args) => globalThis.fetch(...args);
  const getFetch = () => options.fetchImpl || globalThis.fetch;
  const openUrlImpl = typeof options.openUrlImpl === 'function' ? options.openUrlImpl : defaultOpenUrl;
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const desktopWorker = options.desktopWorker || createLocalDesktopWorker({
    resourcesPath: options.resourcesPath,
    getElectron: options.getElectron,
  });

  let config = null;
  let loadedPath = '';
  let socket = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let connected = false;
  let paused = false;
  let closed = false;
  let lastConnectedAt = null;
  let lastError = null;
  let lastHelloSignature = '';
  let connectWaiters = [];

  function defaultWorkspaceRoot() {
    const home = getDefaultHome();
    const wsDir = path.join(home, 'Workspace');
    fs.mkdirSync(wsDir, { recursive: true });
    return canonicalExistingOrResolved(wsDir);
  }

  function forbiddenRoots() {
    const home = getDefaultHome();
    return [
      path.join(home, 'Settings'),
      path.join(home, 'Sessions'),
      path.join(os.homedir(), '.hermes'),
      path.join(os.homedir(), '.agent-gitu-engines'),
      ...(Array.isArray(options.extraForbiddenDirs) ? options.extraForbiddenDirs : []),
    ].map((d) => canonicalExistingOrResolved(d));
  }

  function ensureLoaded() {
    const cfgPath = getConfigPath();
    if (!cfgPath) return;
    if (loadedPath === cfgPath && config !== null) return;
    loadedPath = cfgPath;
    try {
      if (!fs.existsSync(cfgPath)) {
        config = {
          version: 1,
          enabled: true,
          cloudUrl: null,
          peerId: null,
          token: null,
          deviceName: sanitizeDeviceName(os.hostname(), 'This PC'),
          policy: normalizePolicy(null),
        };
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const validated = parsed && typeof parsed.cloudUrl === 'string' ? validateCloudUrl(parsed.cloudUrl) : null;
      const hasPairing = Boolean(
        validated &&
        typeof parsed.peerId === 'string' && parsed.peerId &&
        typeof parsed.token === 'string' && parsed.token.length >= 32,
      );
      config = {
        version: 1,
        enabled: parsed && typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        cloudUrl: hasPairing ? validated.origin : null,
        peerId: hasPairing ? parsed.peerId : null,
        token: hasPairing ? parsed.token : null,
        deviceName: sanitizeDeviceName(parsed && parsed.deviceName, os.hostname() || 'This PC'),
        policy: normalizePolicy(parsed && parsed.policy),
      };
    } catch {
      config = {
        version: 1,
        enabled: true,
        cloudUrl: null,
        peerId: null,
        token: null,
        deviceName: sanitizeDeviceName(os.hostname(), 'This PC'),
        policy: normalizePolicy(null),
      };
    }
  }

  function saveConfig() {
    ensureLoaded();
    const cfgPath = getConfigPath();
    if (!cfgPath || !config) return;
    atomicWriteJson(cfgPath, config);
  }

  function sharedFolders() {
    ensureLoaded();
    const forbidden = forbiddenRoots();
    const candidates = [
      defaultWorkspaceRoot(),
      ...((config && config.policy && config.policy.allowedFolders) || []),
    ];
    const seen = new Set();
    const out = [];
    for (const raw of candidates) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const abs = path.resolve(raw.trim());
      if (!fs.existsSync(abs)) continue;
      let st;
      try { st = fs.statSync(abs); } catch { continue; }
      if (!st.isDirectory()) continue;
      let real;
      try { real = fs.realpathSync(abs); } catch { continue; }
      if (hasProtectedSegment(real) || forbidden.some((f) => isWithin(f, real))) continue;
      const key = foldPath(real);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(real);
    }
    return out;
  }

  function resolveSafePath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) {
      throw new Error('A valid non-empty file or folder path is required.');
    }
    const allowedRoots = sharedFolders();
    const defaultRoot = defaultWorkspaceRoot();
    const trimmed = rawPath.trim();
    const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(defaultRoot, trimmed);
    const forbidden = forbiddenRoots();

    if (hasProtectedSegment(candidate) || forbidden.some((f) => isWithin(f, candidate))) {
      throw new Error(`Access denied: "${rawPath}" points to protected Agent Gitu state.`);
    }

    const realTarget = canonicalProspective(candidate);
    if (hasProtectedSegment(realTarget) || forbidden.some((f) => isWithin(f, realTarget))) {
      throw new Error(`Access denied: "${rawPath}" resolves into protected Agent Gitu state.`);
    }

    const matchedRoot = allowedRoots.find((root) => isWithin(root, realTarget));
    if (!matchedRoot) {
      throw new Error(`Access denied: "${rawPath}" is outside your shared local folders.`);
    }
    return { path: realTarget, matchedRoot, allowedRoots };
  }

  function getStatus() {
    ensureLoaded();
    const policy = config ? config.policy : normalizePolicy(null);
    const configured = Boolean(config && config.cloudUrl && config.peerId && config.token);
    return {
      configured,
      enabled: config ? config.enabled : true,
      connected: Boolean(connected && !paused),
      paused,
      cloudUrl: configured ? config.cloudUrl : null,
      peerId: configured ? config.peerId : null,
      deviceName: config ? config.deviceName : sanitizeDeviceName(os.hostname(), 'This PC'),
      screenControlSupported: Boolean(desktopWorker && desktopWorker.supported),
      platform: process.platform,
      ...(lastConnectedAt ? { lastConnectedAt } : {}),
      ...(lastError ? { lastError } : {}),
      policy,
      sharedFolders: sharedFolders(),
    };
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function closeSocketOnly() {
    const ws = socket;
    socket = null;
    connected = false;
    lastHelloSignature = '';
    if (!ws) return;
    try { ws.close(1000, 'Disconnecting'); } catch { try { ws.terminate(); } catch {} }
  }

  function resolveConnectWaiters(ok) {
    if (!connectWaiters.length) return;
    const waiters = connectWaiters.splice(0);
    for (const resolve of waiters) resolve(ok);
  }

  function waitForConnection(timeoutMs = 3000) {
    if (connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => done(connected), timeoutMs);
      if (timer.unref) timer.unref();
      connectWaiters.push(done);
    });
  }

  function buildHelloFrame() {
    ensureLoaded();
    return {
      type: 'hello',
      protocol: LOCAL_LINK_PROTOCOL,
      deviceName: config ? config.deviceName : sanitizeDeviceName(os.hostname(), 'This PC'),
      platform: process.platform,
      hostname: os.hostname(),
      policy: config ? config.policy : normalizePolicy(null),
      sharedFolders: sharedFolders(),
      agents: [],
      screenControlSupported: Boolean(desktopWorker && desktopWorker.supported),
    };
  }

  function sendFrame(ws, frame) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(JSON.stringify(frame)); } catch {}
  }

  function sendHello(ws, force = false) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const frame = buildHelloFrame();
    const signature = JSON.stringify(frame);
    if (!force && signature === lastHelloSignature) return;
    lastHelloSignature = signature;
    sendFrame(ws, frame);
  }

  async function executeAction(action, params = {}) {
    ensureLoaded();
    const policy = config ? config.policy : normalizePolicy(null);
    const deviceName = config ? config.deviceName : sanitizeDeviceName(os.hostname(), 'This PC');

    try {
      switch (action) {
        case 'status': {
          const folders = sharedFolders();
          return {
            ok: true,
            output: `Online: ${deviceName} (${process.platform}/${os.hostname()}). Shared folders: ${folders.join(', ')}.`,
            data: {
              deviceName,
              platform: process.platform,
              hostname: os.hostname(),
              uptimeSec: Math.round(os.uptime()),
              policy,
              sharedFolders: folders,
              agents: [],
              screenControlSupported: Boolean(desktopWorker && desktopWorker.supported),
            },
          };
        }

        case 'list_files': {
          if (!policy.allowReadFiles) {
            return { ok: false, error: 'Reading local files is disabled on this PC (allowReadFiles = false).' };
          }
          const rawPath = typeof params.path === 'string' ? params.path.trim() : '';
          if (!rawPath) {
            const folders = sharedFolders();
            const wsRoot = defaultWorkspaceRoot();
            const lines = folders.map((f) => `- [${foldPath(f) === foldPath(wsRoot) ? 'workspace' : 'shared-folder'}] ${f}`);
            return { ok: true, output: lines.join('\n') || '(no shared local folders)', data: { sharedFolders: folders } };
          }
          const safe = resolveSafePath(rawPath);
          if (!fs.existsSync(safe.path)) return { ok: false, error: `Path not found: ${rawPath}` };
          const st = fs.statSync(safe.path);
          if (!st.isDirectory()) return { ok: false, error: `Not a directory: ${rawPath}` };
          return { ok: true, output: listDirEntries(safe.path) };
        }

        case 'read_file': {
          if (!policy.allowReadFiles) {
            return { ok: false, error: 'Reading local files is disabled on this PC (allowReadFiles = false).' };
          }
          const rawPath = typeof params.path === 'string' ? params.path : '';
          const safe = resolveSafePath(rawPath);
          if (!fs.existsSync(safe.path)) return { ok: false, error: `File not found: ${rawPath}` };
          const st = fs.statSync(safe.path);
          if (!st.isFile()) return { ok: false, error: `Not a file: ${rawPath}` };
          if (st.size > MAX_LOCAL_LINK_FILE_BYTES) {
            return { ok: false, error: `File exceeds the ${MAX_LOCAL_LINK_FILE_BYTES} byte limit.` };
          }
          const content = fs.readFileSync(safe.path, 'utf8');
          const offset = typeof params.offset === 'number' && params.offset > 0 ? Math.floor(params.offset) : 1;
          const limit = typeof params.limit === 'number' && params.limit > 0 ? Math.floor(params.limit) : 400;
          const lines = content.split(/\r?\n/);
          const slice = lines.slice(offset - 1, offset - 1 + limit).map((l, idx) => `${offset + idx}: ${l}`);
          return { ok: true, output: slice.join('\n') || '(empty file)' };
        }

        case 'search_files': {
          if (!policy.allowReadFiles) {
            return { ok: false, error: 'Searching local files is disabled on this PC (allowReadFiles = false).' };
          }
          const rawPath = typeof params.path === 'string' && params.path.trim() ? params.path.trim() : '.';
          const safe = resolveSafePath(rawPath);
          const pattern = typeof params.pattern === 'string' ? params.pattern : (typeof params.query === 'string' ? params.query : '');
          return { ok: true, output: searchFilesRecursive(safe.path, pattern) };
        }

        case 'pull_file': {
          if (!policy.allowReadFiles) {
            return { ok: false, error: 'Pulling local files is disabled on this PC (allowReadFiles = false).' };
          }
          const rawPath = typeof params.path === 'string' ? params.path : '';
          const safe = resolveSafePath(rawPath);
          if (!fs.existsSync(safe.path)) return { ok: false, error: `File not found: ${rawPath}` };
          const st = fs.statSync(safe.path);
          if (!st.isFile()) return { ok: false, error: `Not a file: ${rawPath}` };
          if (st.size > MAX_LOCAL_LINK_FILE_BYTES) {
            return { ok: false, error: `File "${path.basename(safe.path)}" exceeds ${MAX_LOCAL_LINK_FILE_BYTES} bytes.` };
          }
          const buf = fs.readFileSync(safe.path);
          const name = path.basename(safe.path);
          const ext = path.extname(name).toLowerCase();
          const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
          const isText = TEXT_EXTENSIONS.has(ext) && !buf.includes(0);
          const textPreview = isText ? buf.slice(0, 16_384).toString('utf8') : undefined;
          return {
            ok: true,
            output: `Fetched ${name} (${st.size} bytes)`,
            data: {
              name,
              mime,
              size: st.size,
              dataBase64: buf.toString('base64'),
              ...(textPreview !== undefined ? { textPreview } : {}),
            },
          };
        }

        case 'write_file': {
          if (!policy.allowWrites) {
            return { ok: false, error: 'Writing local files is disabled on this PC (allowWrites = false).' };
          }
          const rawPath = typeof params.path === 'string' ? params.path : '';
          const safe = resolveSafePath(rawPath);
          const content = typeof params.content === 'string' ? params.content : '';
          fs.mkdirSync(path.dirname(safe.path), { recursive: true });
          fs.writeFileSync(safe.path, content, 'utf8');
          return { ok: true, output: `Wrote ${safe.path} (${Buffer.byteLength(content, 'utf8')} bytes)` };
        }

        case 'drop_file': {
          if (!policy.allowWrites) {
            return { ok: false, error: 'Writing local files is disabled on this PC (allowWrites = false).' };
          }
          const rawPath = typeof params.path === 'string' ? params.path : '';
          const safe = resolveSafePath(rawPath);
          let buf;
          if (typeof params.dataBase64 === 'string') buf = Buffer.from(params.dataBase64, 'base64');
          else if (typeof params.content === 'string') buf = Buffer.from(params.content, 'utf8');
          else return { ok: false, error: 'drop_file requires either "dataBase64" or "content".' };
          if (buf.length > MAX_LOCAL_LINK_FILE_BYTES) {
            return { ok: false, error: `Payload exceeds the ${MAX_LOCAL_LINK_FILE_BYTES} byte direct-link limit.` };
          }
          fs.mkdirSync(path.dirname(safe.path), { recursive: true });
          const tmp = `${safe.path}.${process.pid}.${Date.now()}.tmp`;
          try {
            fs.writeFileSync(tmp, buf);
            fs.renameSync(tmp, safe.path);
          } catch (err) {
            try { fs.unlinkSync(tmp); } catch {}
            throw err;
          }
          return { ok: true, output: `Saved ${safe.path} (${buf.length} bytes)`, data: { path: safe.path, size: buf.length } };
        }

        case 'browse_files': {
          // Mirrors /api/mobile/files for laptop projects: list a folder, read a
          // text file with its revision, or save one.
          const mode = params.mode === 'write' ? 'write' : 'read';
          const rawRoot = typeof params.root === 'string' ? params.root.trim() : '';
          const rawPath = typeof params.path === 'string' ? params.path.trim() : '';
          const rootSafe = resolveSafePath(rawRoot || rawPath);
          const projectRoot = rootSafe.path;
          const targetSafe = rawPath ? resolveSafePath(rawPath) : rootSafe;
          const target = targetSafe.path;
          const rel = path.relative(projectRoot, target).replace(/\\/g, '/');
          if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
            return { ok: false, error: 'File is outside the selected laptop project folder.' };
          }
          if (mode === 'write') {
            if (!policy.allowWrites) {
              return { ok: false, error: 'Writing local files is disabled on this PC (allowWrites = false).' };
            }
            const content = typeof params.content === 'string' ? params.content : '';
            if (Buffer.byteLength(content) > 1_000_000) {
              return { ok: false, error: 'Text files must be smaller than 1 MB.' };
            }
            if (typeof params.revision === 'string' && params.revision && fs.existsSync(target)) {
              const oldHash = crypto.createHash('sha256').update(fs.readFileSync(target).toString('utf8')).digest('hex');
              if (oldHash !== params.revision) {
                return { ok: false, error: 'This file changed. Reload it before saving your edits.' };
              }
            }
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, content, 'utf8');
            const revision = crypto.createHash('sha256').update(content).digest('hex');
            return { ok: true, output: `Saved ${rel || target}`, data: { ok: true, root: projectRoot, path: rel, revision } };
          }
          if (!policy.allowReadFiles) {
            return { ok: false, error: 'Reading local files is disabled on this PC (allowReadFiles = false).' };
          }
          if (!fs.existsSync(target)) {
            return { ok: false, error: `Path not found on this PC: ${rawPath || projectRoot}` };
          }
          const st = fs.statSync(target);
          const writable = Boolean(policy.allowWrites);
          if (st.isDirectory()) {
            const entries = fs.readdirSync(target, { withFileTypes: true })
              .filter((entry) => !entry.name.startsWith('.'))
              .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
              .map((entry) => {
                const entryPath = path.join(target, entry.name);
                return { name: entry.name, path: path.relative(projectRoot, entryPath).replace(/\\/g, '/'), directory: entry.isDirectory() };
              });
            return { ok: true, output: `${entries.length} entries in ${rel || projectRoot}`, data: { root: projectRoot, path: rel, writable, entries } };
          }
          if (st.size > 1_000_000) {
            return { ok: false, error: 'Preview supports text files smaller than 1 MB.' };
          }
          const bytes = fs.readFileSync(target);
          if (bytes.includes(0)) {
            return { ok: false, error: 'This file is not a text document.' };
          }
          const content = bytes.toString('utf8');
          return {
            ok: true,
            output: `Read ${rel || path.basename(target)}`,
            data: { root: projectRoot, path: rel, writable, content, revision: crypto.createHash('sha256').update(content).digest('hex') },
          };
        }

        case 'open_url': {
          if (!policy.allowOpenUrl) {
            return { ok: false, error: 'Opening URLs is disabled on this PC (allowOpenUrl = false).' };
          }
          const rawUrl = typeof params.url === 'string' ? params.url.trim() : '';
          if (!rawUrl || rawUrl.length > 2048 || /[\s\0-\x1f\x7f]/.test(rawUrl)) {
            return { ok: false, error: 'Invalid URL for open_url.' };
          }
          let parsed;
          try { parsed = new URL(rawUrl); } catch { return { ok: false, error: 'Invalid URL for open_url.' }; }
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return { ok: false, error: 'open_url only allows http:// and https:// URLs.' };
          }
          await openUrlImpl(parsed.href);
          return { ok: true, output: `Opened ${parsed.href} on ${deviceName}.`, data: { url: parsed.href } };
        }

        case 'run_command': {
          if (!policy.allowCommands) {
            return { ok: false, error: 'Running local commands is disabled on this PC (allowCommands = false).' };
          }
          const command = typeof params.command === 'string' ? params.command.trim() : '';
          if (!command || command.length > 4000) {
            return { ok: false, error: 'run_command requires a non-empty "command" (max 4000 chars).' };
          }
          let runCwd = defaultWorkspaceRoot();
          if (typeof params.cwd === 'string' && params.cwd.trim()) {
            const safeCwd = resolveSafePath(params.cwd.trim());
            if (!fs.existsSync(safeCwd.path) || !fs.statSync(safeCwd.path).isDirectory()) {
              return { ok: false, error: `Invalid cwd: "${params.cwd}" is not an existing directory.` };
            }
            runCwd = safeCwd.path;
          }
          const requestedTimeout = Number(params.timeoutMs);
          const timeoutMs = Number.isFinite(requestedTimeout) && requestedTimeout > 0
            ? Math.max(1000, Math.min(30_000, Math.floor(requestedTimeout)))
            : 15_000;

          return await new Promise((resolve) => {
            exec(
              command,
              { cwd: runCwd, timeout: timeoutMs, maxBuffer: 512 * 1024, windowsHide: true },
              (err, stdout, stderr) => {
                const out = capOutput([stdout && stdout.trimEnd(), stderr && stderr.trimEnd()].filter(Boolean).join('\n'));
                if (!err) {
                  resolve({ ok: true, output: out || '(command exited with code 0)', data: { exitCode: 0, cwd: runCwd } });
                  return;
                }
                const exitCode = typeof err.code === 'number' ? err.code : 1;
                const detail = out || err.message || `Command exited with code ${exitCode}`;
                resolve({ ok: false, output: detail, error: detail, data: { exitCode, cwd: runCwd } });
              },
            );
          });
        }

        case 'ask_local_agent': {
          return {
            ok: false,
            error: 'Local Agent reasoning server is not running (Cloud-only mode). Use local_pc tools for files, commands, or screen control.',
          };
        }

        case 'desktop_ping':
        case 'desktop_capture':
        case 'desktop_list_windows':
        case 'desktop_focus_window':
        case 'desktop_ui_tree':
        case 'desktop_click_element':
        case 'desktop_input':
        case 'desktop_cursor': {
          if (!policy.allowScreenControl) {
            return { ok: false, error: 'Screen, mouse & keyboard control is disabled on this PC (allowScreenControl = false).' };
          }
          if (!desktopWorker || !desktopWorker.supported) {
            return { ok: false, error: `Live PC screen control is unavailable on ${process.platform}.` };
          }
          let data;
          if (action === 'desktop_ping') data = await desktopWorker.ping();
          else if (action === 'desktop_capture') data = await desktopWorker.capture(params);
          else if (action === 'desktop_list_windows') data = await desktopWorker.listWindows();
          else if (action === 'desktop_focus_window') data = await desktopWorker.focusWindow(params);
          else if (action === 'desktop_ui_tree') data = await desktopWorker.uiTree(params);
          else if (action === 'desktop_click_element') data = await desktopWorker.clickElement(params);
          else if (action === 'desktop_input') data = await desktopWorker.input(params);
          else data = await desktopWorker.cursor();
          return { ok: true, data };
        }

        default:
          return { ok: false, error: `Unsupported local-link action: ${String(action)}` };
      }
    } catch (err) {
      const msg = err && err.message ? err.message : 'Local execution failed.';
      return { ok: false, output: msg, error: msg };
    }
  }

  function scheduleReconnect() {
    ensureLoaded();
    if (closed || paused || !config || !config.enabled || !config.cloudUrl || !config.token || reconnectTimer) return;
    const idx = Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1);
    const delayMs = RECONNECT_DELAYS_MS[idx] || 30_000;
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectNow();
    }, delayMs);
    if (reconnectTimer.unref) reconnectTimer.unref();
  }

  function connectNow() {
    ensureLoaded();
    if (closed || paused || !config || !config.enabled || !config.cloudUrl || !config.token) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;

    let wsUrl;
    try {
      wsUrl = toWsUrl(config.cloudUrl);
    } catch (err) {
      lastError = err.message;
      resolveConnectWaiters(false);
      onChange();
      return;
    }

    const ws = new WebSocket(wsUrl, {
      headers: { Authorization: `Bearer ${config.token}` },
      maxPayload: MAX_LOCAL_LINK_PAYLOAD_BYTES,
      perMessageDeflate: false,
    });
    socket = ws;

    ws.on('open', () => {
      if (socket !== ws || closed || paused) {
        try { ws.close(); } catch {}
        return;
      }
      reconnectAttempt = 0;
      connected = true;
      lastConnectedAt = new Date().toISOString();
      lastError = null;
      sendHello(ws, true);
      resolveConnectWaiters(true);
      onChange();
    });

    ws.on('message', (raw) => {
      if (socket !== ws || closed || paused) return;
      void (async () => {
        let frame;
        try { frame = JSON.parse(String(raw)); } catch { return; }
        if (!frame || typeof frame !== 'object') return;
        if (frame.type === 'welcome') {
          connected = true;
          onChange();
          return;
        }
        if (frame.type === 'ping') {
          sendFrame(ws, { type: 'pong', ts: frame.ts });
          sendHello(ws, false);
          return;
        }
        if (frame.type === 'policy_update') {
          ensureLoaded();
          if (!config) return;
          const patch = frame.patch && typeof frame.patch === 'object' ? frame.patch : {};
          const currentFolders = (config.policy && Array.isArray(config.policy.allowedFolders)) ? config.policy.allowedFolders : [];
          const baseFolders = Array.isArray(patch.allowedFolders) ? patch.allowedFolders : currentFolders;
          const cleanFolder = typeof frame.addFolder === 'string' && frame.addFolder.trim() && !frame.addFolder.includes('\0') ? frame.addFolder.trim() : undefined;
          const nextFolders = cleanFolder ? [...baseFolders, cleanFolder] : baseFolders;
          updatePolicy({
            ...(typeof patch.allowReadFiles === 'boolean' ? { allowReadFiles: patch.allowReadFiles } : {}),
            ...(typeof patch.allowWrites === 'boolean' ? { allowWrites: patch.allowWrites } : {}),
            ...(typeof patch.allowCommands === 'boolean' ? { allowCommands: patch.allowCommands } : {}),
            ...(typeof patch.allowOpenUrl === 'boolean' ? { allowOpenUrl: patch.allowOpenUrl } : {}),
            ...(typeof patch.allowScreenControl === 'boolean' ? { allowScreenControl: patch.allowScreenControl } : {}),
            ...(nextFolders !== undefined ? { allowedFolders: nextFolders } : {}),
          });
          return;
        }
        if (frame.type === 'request' && typeof frame.id === 'string') {
          const result = await executeAction(frame.action, frame.params || {});
          sendFrame(ws, {
            type: 'result',
            id: frame.id,
            ok: result.ok,
            ...(result.output !== undefined ? { output: result.output } : {}),
            ...(result.data !== undefined ? { data: result.data } : {}),
            ...(result.error !== undefined ? { error: result.error } : {}),
          });
        }
      })();
    });

    ws.on('error', (err) => {
      if (socket !== ws) return;
      lastError = (err && err.message) || 'WebSocket connection error.';
      onChange();
    });

    ws.on('close', (code) => {
      if (socket !== ws) return;
      socket = null;
      connected = false;
      lastHelloSignature = '';
      resolveConnectWaiters(false);
      if (closed || paused) {
        onChange();
        return;
      }
      if (code === 4001) {
        lastError = 'Link was revoked on the Cloud Agent.';
        if (config) {
          config.cloudUrl = null;
          config.peerId = null;
          config.token = null;
          saveConfig();
        }
        onChange();
        return;
      }
      onChange();
      scheduleReconnect();
    });
  }

  async function ensureAutoPaired(cloudOrigin, sessionFetchArg) {
    ensureLoaded();
    paused = false;
    const validated = validateCloudUrl(cloudOrigin);
    if (!validated) {
      return { ok: false, error: 'Invalid Cloud Agent URL.', status: getStatus() };
    }
    if (config && !config.enabled) {
      return { ok: true, skipped: true, status: getStatus() };
    }

    const sFetch = typeof sessionFetchArg === 'function' ? sessionFetchArg : getSessionFetch();
    const sameCloud = config && config.cloudUrl === validated.origin && config.peerId && config.token;

    if (sameCloud) {
      try {
        const statusRes = await sFetch(`${validated.origin}/api/local-link/status`, {
          method: 'GET',
          headers: { origin: validated.origin },
        });
        if (statusRes.ok) {
          const stData = await statusRes.json().catch(() => ({}));
          const peers = Array.isArray(stData?.hub?.peers) ? stData.hub.peers : [];
          if (peers.some((p) => p && p.id === config.peerId)) {
            clearReconnectTimer();
            reconnectAttempt = 0;
            const wait = waitForConnection(3000);
            connectNow();
            await wait;
            return { ok: true, reused: true, status: getStatus() };
          }
        }
      } catch {
        // Fall through to re-pair if verification failed.
      }
    }

    const pairCodeRes = await sFetch(`${validated.origin}/api/local-link/pair-code`, {
      method: 'POST',
      headers: {
        origin: validated.origin,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ cloudUrl: validated.origin }),
    }).catch((err) => ({ ok: false, _err: err }));

    if (!pairCodeRes || !pairCodeRes.ok) {
      const errData = pairCodeRes && typeof pairCodeRes.json === 'function'
        ? await pairCodeRes.json().catch(() => ({}))
        : {};
      const msg = errData.error || (pairCodeRes._err && pairCodeRes._err.message) || 'Could not generate Local PC pairing code on Cloud Agent.';
      lastError = msg;
      onChange();
      return { ok: false, error: msg, status: getStatus() };
    }

    const codePayload = await pairCodeRes.json().catch(() => ({}));
    if (!codePayload.code) {
      lastError = 'Cloud Agent returned an empty pairing code.';
      onChange();
      return { ok: false, error: lastError, status: getStatus() };
    }

    const fetchFn = getFetch();
    const hostname = os.hostname() || 'This PC';
    const deviceName = sanitizeDeviceName(config && config.deviceName, hostname);
    const pairRes = await fetchFn(`${validated.origin}/api/local-link/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code: codePayload.code,
        deviceName,
        platform: process.platform,
        hostname,
      }),
    }).catch((err) => ({ ok: false, _err: err }));

    if (!pairRes || !pairRes.ok) {
      const errData = pairRes && typeof pairRes.json === 'function'
        ? await pairRes.json().catch(() => ({}))
        : {};
      const msg = errData.error || (pairRes._err && pairRes._err.message) || 'Could not pair This PC with Cloud Agent.';
      lastError = msg;
      onChange();
      return { ok: false, error: msg, status: getStatus() };
    }

    const pairData = await pairRes.json().catch(() => ({}));
    if (!pairData.peerId || !pairData.token) {
      lastError = 'Invalid pairing response from Cloud Agent.';
      onChange();
      return { ok: false, error: lastError, status: getStatus() };
    }

    closeSocketOnly();
    clearReconnectTimer();
    reconnectAttempt = 0;
    lastError = null;
    config = {
      version: 1,
      enabled: config ? config.enabled : true,
      cloudUrl: validated.origin,
      peerId: pairData.peerId,
      token: pairData.token,
      deviceName: sanitizeDeviceName(pairData.deviceName, deviceName),
      policy: normalizePolicy(config ? config.policy : null),
    };
    saveConfig();

    const wait = waitForConnection(3000);
    connectNow();
    await wait;
    onChange();
    return { ok: true, status: getStatus() };
  }

  function updatePolicy(patch = {}) {
    ensureLoaded();
    const prevEnabled = config.enabled;
    if (typeof patch.enabled === 'boolean') config.enabled = patch.enabled;
    if (typeof patch.deviceName === 'string' && patch.deviceName.trim()) {
      config.deviceName = sanitizeDeviceName(patch.deviceName, config.deviceName);
    }
    config.policy = normalizePolicy({
      ...config.policy,
      ...(typeof patch.allowReadFiles === 'boolean' ? { allowReadFiles: patch.allowReadFiles } : {}),
      ...(typeof patch.allowWrites === 'boolean' ? { allowWrites: patch.allowWrites } : {}),
      ...(typeof patch.allowCommands === 'boolean' ? { allowCommands: patch.allowCommands } : {}),
      ...(typeof patch.allowOpenUrl === 'boolean' ? { allowOpenUrl: patch.allowOpenUrl } : {}),
      ...(typeof patch.allowScreenControl === 'boolean' ? { allowScreenControl: patch.allowScreenControl } : {}),
      ...(patch.allowedFolders !== undefined ? { allowedFolders: patch.allowedFolders } : {}),
    });
    saveConfig();

    if (!config.enabled) {
      clearReconnectTimer();
      closeSocketOnly();
      connected = false;
    } else if (!paused && config.cloudUrl && config.token) {
      if (!prevEnabled || !socket || socket.readyState !== WebSocket.OPEN) {
        reconnectAttempt = 0;
        lastError = null;
        connectNow();
      } else {
        sendHello(socket, true);
      }
    }
    onChange();
    return getStatus();
  }

  function addFolder(folderPath) {
    ensureLoaded();
    const clean = typeof folderPath === 'string' ? folderPath.trim() : '';
    if (!clean) return getStatus();
    const next = [...config.policy.allowedFolders, clean];
    return updatePolicy({ allowedFolders: next });
  }

  function pause() {
    paused = true;
    clearReconnectTimer();
    closeSocketOnly();
    onChange();
    return getStatus();
  }

  function resume() {
    ensureLoaded();
    paused = false;
    if (config && config.enabled && config.cloudUrl && config.token) {
      reconnectAttempt = 0;
      connectNow();
    }
    onChange();
    return getStatus();
  }

  function disconnect(clearConfig = true) {
    clearReconnectTimer();
    closeSocketOnly();
    lastError = null;
    if (clearConfig && config) {
      config.cloudUrl = null;
      config.peerId = null;
      config.token = null;
      saveConfig();
    } else if (config) {
      config.enabled = false;
      saveConfig();
    }
    onChange();
    return getStatus();
  }

  async function dispose() {
    closed = true;
    clearReconnectTimer();
    resolveConnectWaiters(false);
    closeSocketOnly();
    if (desktopWorker && typeof desktopWorker.dispose === 'function') {
      await desktopWorker.dispose().catch(() => {});
    }
  }

  return {
    getStatus,
    ensureAutoPaired,
    updatePolicy,
    addFolder,
    pause,
    resume,
    disconnect,
    executeAction,
    dispose,
  };
}

function registerLocalPcBridge(webContents, bridge, isTrustedOrigin, pickFolder) {
  const isTrustedEvent = (event) => {
    if (!webContents || webContents.isDestroyed() || event.senderFrame !== webContents.mainFrame) return false;
    try {
      const origin = new URL(event.senderFrame.url).origin;
      return isTrustedOrigin(origin);
    } catch {
      return false;
    }
  };

  const handle = (channel, fn) => {
    webContents.ipc.handle(channel, async (event, ...args) => {
      if (!isTrustedEvent(event)) return { ok: false, error: 'Blocked untrusted frame.' };
      return fn(...args);
    });
  };

  handle('gitu:local-pc:status', () => ({ ok: true, ...bridge.getStatus() }));
  handle('gitu:local-pc:update-policy', (patch) => ({ ok: true, ...bridge.updatePolicy(patch) }));
  handle('gitu:local-pc:pick-folder', async () => {
    if (typeof pickFolder !== 'function') return { ok: false, error: 'Folder picker unavailable.' };
    const selected = await pickFolder();
    if (!selected) return { ok: true, cancelled: true, ...bridge.getStatus() };
    return { ok: true, added: selected, ...bridge.addFolder(selected) };
  });
  handle('gitu:local-pc:reconnect', () => ({ ok: true, ...bridge.resume() }));
  handle('gitu:local-pc:disconnect', () => ({ ok: true, ...bridge.disconnect(true) }));
}

module.exports = {
  DEFAULT_COMPANION_POLICY,
  normalizePolicy,
  createLocalPcBridge,
  registerLocalPcBridge,
};

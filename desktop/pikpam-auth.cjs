const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');

const DEFAULT_PIKPAM_API_BASE = 'https://pikpam.com';
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

function resolvePikpamBase(rawBase, env = process.env) {
  const candidate = typeof rawBase === 'string' && rawBase.trim()
    ? rawBase.trim()
    : (env && typeof env.PIKPAM_API_BASE_URL === 'string' ? env.PIKPAM_API_BASE_URL.trim() : '');
  if (!candidate) return DEFAULT_PIKPAM_API_BASE;
  try {
    const parsed = new URL(candidate);
    const isLocalHttp = parsed.protocol === 'http:' && LOCAL_HOSTNAMES.has(parsed.hostname);
    if ((parsed.protocol !== 'https:' && !isLocalHttp) || parsed.username || parsed.password) {
      return DEFAULT_PIKPAM_API_BASE;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_PIKPAM_API_BASE;
  }
}

function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function sanitizeUser(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const id = raw.id !== undefined && raw.id !== null ? String(raw.id).trim() : '';
  if (!email && !id && !name) return null;
  return {
    ...(id ? { id } : {}),
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
  };
}

function atomicWriteJson(filePath, payload) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

async function readJsonSafe(response) {
  const text = await response.text().catch(() => '');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

function createDesktopAuthStore(options = {}) {
  const getStorePath = typeof options.getStorePath === 'function'
    ? options.getStorePath
    : () => String(options.storePath || '');
  const log = typeof options.log === 'function' ? options.log : () => {};
  const getSafeStorage = () => {
    if (typeof options.getSafeStorage === 'function') {
      try { return options.getSafeStorage() || null; } catch { return null; }
    }
    if (options.safeStorage) return options.safeStorage;
    try {
      const electron = require('electron');
      return electron && electron.safeStorage ? electron.safeStorage : null;
    } catch {
      return null;
    }
  };
  const readLegacyToken = typeof options.readLegacyToken === 'function' ? options.readLegacyToken : async () => '';

  function canEncrypt(storage) {
    try {
      return Boolean(storage && typeof storage.isEncryptionAvailable === 'function' && storage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  function decodeStoredRecord(parsed) {
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null;
    let token = '';
    if (parsed.encrypted === true && typeof parsed.encryptedToken === 'string' && parsed.encryptedToken) {
      const storage = getSafeStorage();
      if (!storage || typeof storage.decryptString !== 'function') {
        log('desktopAuthStore: safeStorage unavailable while decoding encrypted Pikpam session');
        return null;
      }
      try {
        token = storage.decryptString(Buffer.from(parsed.encryptedToken, 'base64')).trim();
      } catch (err) {
        log(`desktopAuthStore: failed to decrypt Pikpam session: ${err && err.message ? err.message : err}`);
        return null;
      }
    } else if (typeof parsed.token === 'string') {
      token = parsed.token.trim();
    }
    if (!token) return null;
    return {
      token,
      user: sanitizeUser(parsed.user),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      source: 'desktop-store',
    };
  }

  async function getAuth() {
    const storePath = getStorePath();
    if (storePath && fs.existsSync(storePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        const decoded = decodeStoredRecord(parsed);
        if (decoded && decoded.token) return decoded;
      } catch {
        // Fall through to legacy token check.
      }
    }

    const legacy = String((await readLegacyToken()) || '').trim();
    if (legacy) {
      return {
        token: legacy,
        user: null,
        updatedAt: null,
        source: 'legacy',
      };
    }

    return { token: '', user: null, updatedAt: null, source: null };
  }

  function saveAuth({ token, user }) {
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) throw new Error('A valid Pikpam token is required.');
    const storePath = getStorePath();
    if (!storePath) throw new Error('Desktop auth store path is unavailable.');

    const cleanUser = sanitizeUser(user);
    const storage = getSafeStorage();
    const useEncryption = canEncrypt(storage);
    const record = {
      version: 1,
      encrypted: useEncryption,
      ...(useEncryption
        ? { encryptedToken: storage.encryptString(cleanToken).toString('base64') }
        : { token: cleanToken }),
      ...(cleanUser ? { user: cleanUser } : {}),
      updatedAt: new Date().toISOString(),
    };
    atomicWriteJson(storePath, record);
    return {
      token: cleanToken,
      user: cleanUser,
      updatedAt: record.updatedAt,
      source: 'desktop-store',
    };
  }

  function clearAuth() {
    const storePath = getStorePath();
    if (storePath && fs.existsSync(storePath)) {
      try { fs.unlinkSync(storePath); } catch {}
    }
  }

  return {
    getAuth,
    saveAuth,
    clearAuth,
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function callbackResultHtml({ ok, title, message }) {
  const accent = ok ? '#285eaa' : '#dc2626';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} — Agent Gitu</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,-apple-system,sans-serif;background:#111318;color:#eef2ff}
@media(prefers-color-scheme:light){:root{background:#fafaf9;color:#242422}}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}
main{max-width:420px;width:100%;padding:28px;border-radius:16px;border:1px solid rgba(128,128,128,.25);background:rgba(128,128,128,.08);text-align:center}
.dot{width:12px;height:12px;border-radius:999px;background:${accent};margin:0 auto 14px}
h1{margin:0 0 8px;font-size:20px}
p{margin:0;opacity:.8;font-size:14px;line-height:1.5}
</style></head><body><main><div class="dot"></div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`;
}

function startDesktopPikpamOAuth(options = {}) {
  const openExternal = typeof options.openExternal === 'function' ? options.openExternal : async () => {};
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const apiBase = resolvePikpamBase(options.apiBaseUrl, process.env);
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 10 * 60_000;
  const state = randomBytes(24).toString('base64url');

  let server = null;
  let timer = null;
  let settled = false;
  let resolveOuter;

  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (server) {
      try { server.closeAllConnections?.(); } catch {}
      try { server.close(); } catch {}
      server = null;
    }
  };

  const finish = (result) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveOuter(result);
  };

  const promise = new Promise((resolve) => {
    resolveOuter = resolve;
    server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (req.method !== 'GET' || reqUrl.pathname !== '/callback') {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
          res.end('Not found');
          return;
        }

        const returnedState = reqUrl.searchParams.get('state') || '';
        const returnedError = reqUrl.searchParams.get('error') || reqUrl.searchParams.get('error_description') || '';
        const token = (reqUrl.searchParams.get('token') || '').trim();

        if (!safeEqualStrings(returnedState, state)) {
          res.writeHead(403, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          res.end(callbackResultHtml({
            ok: false,
            title: 'Sign-in could not be verified',
            message: 'The sign-in state did not match this desktop request. Return to Agent Gitu and try again.',
          }), () => finish({ ok: false, error: 'OAuth state mismatch. Please start sign-in from Agent Gitu again.' }));
          return;
        }

        if (returnedError || !token) {
          const msg = returnedError || 'Sign-in did not return an account token.';
          res.writeHead(400, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          res.end(callbackResultHtml({
            ok: false,
            title: 'Sign-in cancelled',
            message: msg,
          }), () => finish({ ok: false, error: msg }));
          return;
        }

        let verifyRes;
        try {
          verifyRes = await fetchFn(`${apiBase}/api/user/credits`, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          });
        } catch {
          res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          res.end(callbackResultHtml({
            ok: false,
            title: 'Could not reach Pikpam',
            message: 'Check your internet connection and try signing in again from Agent Gitu.',
          }), () => finish({ ok: false, error: 'Could not reach Pikpam to verify your account.' }));
          return;
        }

        if (!verifyRes.ok) {
          res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          res.end(callbackResultHtml({
            ok: false,
            title: 'Account verification failed',
            message: 'Your Pikpam token could not be verified. Return to Agent Gitu and try again.',
          }), () => finish({ ok: false, error: 'Pikpam sign-in verification failed. Please try again.' }));
          return;
        }

        const data = await readJsonSafe(verifyRes);
        const user = sanitizeUser({
          id: data?.user?.id ?? reqUrl.searchParams.get('user_id') ?? undefined,
          email: data?.user?.email ?? reqUrl.searchParams.get('email') ?? undefined,
          name: data?.user?.name ?? undefined,
        });

        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
        res.end(callbackResultHtml({
          ok: true,
          title: 'Signed in to Agent Gitu',
          message: 'You can close this browser tab and return to the Agent Gitu desktop app.',
        }), () => finish({
          ok: true,
          token,
          user,
          credits: data?.credits && typeof data.credits === 'object' ? data.credits : null,
        }));
      } catch (err) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('Internal sign-in error');
        finish({ ok: false, error: err && err.message ? err.message : 'Sign-in failed.' });
      }
    });

    server.on('error', (err) => {
      finish({ ok: false, error: err && err.message ? err.message : 'Could not start local sign-in listener.' });
    });

    server.listen(0, '127.0.0.1', () => {
      if (settled || !server) return;
      const addr = server.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      if (!port) {
        finish({ ok: false, error: 'Could not allocate a local callback port.' });
        return;
      }
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      const authUrl = `${apiBase}/oauth/authorize?client_id=client_gitu_agent&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
      Promise.resolve(openExternal(authUrl)).catch((err) => {
        finish({ ok: false, error: err && err.message ? err.message : 'Could not open your browser for Pikpam sign-in.' });
      });
    });

    timer = setTimeout(() => {
      finish({ ok: false, error: 'Pikpam sign-in timed out. Please try again.' });
    }, timeoutMs);
    if (timer.unref) timer.unref();
  });

  return {
    promise,
    cancel: () => finish({ ok: false, cancelled: true, error: 'Sign-in cancelled.' }),
  };
}

async function authenticateServerOrigin(serverOrigin, pikpamToken, sessionFetch, registrationToken) {
  if (!serverOrigin || !pikpamToken) {
    return { ok: false, error: 'Server origin and Pikpam token are required.' };
  }
  const fetchFn = typeof sessionFetch === 'function' ? sessionFetch : (...args) => globalThis.fetch(...args);

  const statusRes = await fetchFn(`${serverOrigin}/api/auth/status`, {
    method: 'GET',
    headers: { origin: serverOrigin },
  }).catch(() => null);

  if (statusRes && statusRes.ok) {
    const statusData = await readJsonSafe(statusRes);
    if (statusData && statusData.authenticated === true) {
      return { ok: true };
    }
  }

  const startRes = await fetchFn(`${serverOrigin}/api/auth/pikrouter/start`, {
    method: 'POST',
    headers: {
      origin: serverOrigin,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ redirectPath: '/callback' }),
  }).catch(() => null);

  if (!startRes) {
    return { ok: false, error: 'Could not reach the Agent Gitu server to start sign-in.' };
  }
  const startData = await readJsonSafe(startRes);
  if (!startRes.ok || !startData.state) {
    return {
      ok: false,
      error: startData.error || 'Could not initialize Pikpam sign-in on this Agent Gitu server.',
    };
  }

  const loginBody = {
    token: pikpamToken,
    state: startData.state,
    ...(typeof registrationToken === 'string' && registrationToken.trim()
      ? { registrationToken: registrationToken.trim() }
      : {}),
  };

  const authRes = await fetchFn(`${serverOrigin}/api/auth/pikrouter`, {
    method: 'POST',
    headers: {
      origin: serverOrigin,
      'content-type': 'application/json',
    },
    body: JSON.stringify(loginBody),
  }).catch(() => null);

  if (!authRes) {
    return { ok: false, error: 'Could not reach the Agent Gitu server to complete sign-in.' };
  }
  const authData = await readJsonSafe(authRes);
  if (!authRes.ok || authData.ok === false) {
    return {
      ok: false,
      error: authData.error || 'Could not sign into your Agent Gitu server automatically.',
    };
  }

  return { ok: true };
}

module.exports = {
  DEFAULT_PIKPAM_API_BASE,
  resolvePikpamBase,
  createDesktopAuthStore,
  startDesktopPikpamOAuth,
  authenticateServerOrigin,
};

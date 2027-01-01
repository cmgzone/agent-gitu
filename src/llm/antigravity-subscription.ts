/**
 * Google Antigravity subscription, integrated via the official `agy` CLI.
 *
 * Uses documented `agy` CLI subcommands (`agy login`, `agy login --status`,
 * `agy logout`, and `agy -p ... --model ... --output-format json`).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const INFO_TTL_MS = 30_000;
const LOGIN_TIMEOUT_MS = 5 * 60_000;

export interface AntigravitySubscriptionModel {
  id: string;
  displayName?: string;
  vision: boolean;
  effortLevels: string[];
  isDefault: boolean;
  contextTokens?: number;
}

export interface AntigravitySubscriptionInfo {
  available: boolean;
  signedIn: boolean;
  models: AntigravitySubscriptionModel[];
  error?: string;
}

export interface AntigravityLoginStart {
  alreadySignedIn: boolean;
  authUrl?: string;
  loginId?: string;
  userCode?: string;
  needsCode?: boolean;
  instructions?: string;
}

export const DEFAULT_ANTIGRAVITY_MODELS: AntigravitySubscriptionModel[] = [
  {
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    vision: true,
    effortLevels: ['low', 'medium', 'high', 'max'],
    isDefault: false,
  },
  {
    id: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    vision: true,
    effortLevels: ['low', 'medium', 'high', 'max'],
    isDefault: true,
  },
  {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    vision: true,
    effortLevels: ['low', 'medium', 'high', 'max'],
    isDefault: false,
  },
];

export interface AgyExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface AntigravityDeps {
  findBinary: () => string | undefined;
  execAgy: (
    binary: string,
    args: string[],
    opts?: {
      timeoutMs?: number;
      signal?: AbortSignal;
      cwd?: string;
      stdin?: string;
      onStdoutChunk?: (chunk: string) => void;
    },
  ) => Promise<AgyExecResult>;
  spawnLogin: (binary: string, args: string[]) => ChildProcess;
}

export function findAgyBinary(): string | undefined {
  const override = process.env['AGENT_GITU_AGY_BIN']?.trim();
  if (override && existsSync(override)) return override;

  const names = process.platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy'] : ['agy'];
  const pathDirs = (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }

  const home = os.homedir();
  const extraDirs = [
    ...(process.platform === 'win32' && process.env['LOCALAPPDATA']
      ? [
          path.join(process.env['LOCALAPPDATA'], 'agy', 'bin'),
          path.join(process.env['LOCALAPPDATA'], 'Programs', 'Antigravity', 'bin'),
          path.join(process.env['LOCALAPPDATA'], 'Programs', 'Antigravity', 'resources', 'app', 'bin'),
          path.join(process.env['LOCALAPPDATA'], 'Programs', 'antigravity', 'bin'),
        ]
      : []),
    path.join(home, '.agy', 'bin'),
    path.join(home, '.local', 'bin'),
    path.join(home, '.antigravity', 'bin'),
    ...(process.platform === 'win32' && process.env['APPDATA']
      ? [path.join(process.env['APPDATA'], 'npm')]
      : []),
    ...(process.platform !== 'win32' ? ['/usr/local/bin', '/opt/homebrew/bin'] : []),
  ];
  for (const dir of extraDirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

function quoteWinCmd(arg: string): string {
  if (arg.length === 0) return '""';
  if (!/[\s"&|<>^()!%]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
}

function spawnAgyProcess(binary: string, args: string[], cwd?: string): ChildProcess {
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary)) {
    const cmdLine = `"${[quoteWinCmd(binary), ...args.map(quoteWinCmd)].join(' ')}"`;
    return spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/s', '/c', cmdLine], {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: true,
      ...(cwd ? { cwd } : {}),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
  return spawn(binary, args, {
    shell: false,
    windowsHide: true,
    ...(cwd ? { cwd } : {}),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function defaultExecAgy(
  binary: string,
  args: string[],
  opts: {
    timeoutMs?: number;
    signal?: AbortSignal;
    cwd?: string;
    stdin?: string;
    onStdoutChunk?: (chunk: string) => void;
  } = {},
): Promise<AgyExecResult> {
  return await new Promise<AgyExecResult>((resolve, reject) => {
    const child = spawnAgyProcess(binary, args, opts.cwd);
    if (child.stdin) {
      child.stdin.on('error', () => {
        /* ignore EPIPE if agy exits early */
      });
      if (opts.stdin !== undefined) {
        child.stdin.end(opts.stdin, 'utf8');
      } else {
        child.stdin.end();
      }
    }
    const stdout: string[] = [];
    const stderr: string[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* process already stopped */
      }
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('Aborted'));
      }
    };
    if (opts.signal?.aborted) {
      onAbort();
      return;
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    if (opts.timeoutMs && opts.timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          /* ignore */
        }
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(`agy timed out after ${opts.timeoutMs}ms`));
        }
      }, opts.timeoutMs);
      timer.unref?.();
    }

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout.push(chunk);
      opts.onStdoutChunk?.(chunk);
    });
    child.stderr?.on('data', (chunk: string) => stderr.push(chunk));
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    });
    child.once('exit', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ exitCode: code, stdout: stdout.join(''), stderr: stderr.join('') });
    });
  });
}

const defaultDeps: AntigravityDeps = {
  findBinary: findAgyBinary,
  execAgy: defaultExecAgy,
  spawnLogin: spawnAgyProcess,
};
let deps: AntigravityDeps = defaultDeps;

export function configureAntigravitySubscription(next?: Partial<AntigravityDeps>): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps;
  infoCache = undefined;
  infoPending = undefined;
  infoGeneration++;
  activeLogin?.abort.abort();
  activeLogin = undefined;
  loginStart = undefined;
}

export function getAntigravityDeps(): AntigravityDeps {
  return deps;
}

let infoCache: { expiresAt: number; value: AntigravitySubscriptionInfo } | undefined;
let infoPending: Promise<AntigravitySubscriptionInfo> | undefined;
let infoGeneration = 0;
let agyServerWarmed = false;
let agyServerWarmPromise: Promise<void> | undefined;
let loginStart: Promise<AntigravityLoginStart> | undefined;
let activeLogin:
  | {
      loginId: string;
      authUrl?: string;
      userCode?: string;
      needsCode: boolean;
      instructions?: string;
      child: ChildProcess;
      completion: Promise<boolean>;
      abort: AbortController;
      timeout: NodeJS.Timeout;
    }
  | undefined;

function invalidate(): void {
  infoCache = undefined;
  infoPending = undefined;
  agyServerWarmed = false;
  agyServerWarmPromise = undefined;
  infoGeneration++;
}

/**
 * Best-effort warmup of Antigravity's built-in shared local CLI server
 * (`agy server start`) so subsequent `agy -p` prompts attach to a warm daemon
 * instead of paying a cold startup penalty on every turn.
 */
export async function ensureAntigravityServerWarm(
  onStatus?: (message: string) => void,
): Promise<void> {
  if (agyServerWarmed) return;
  if (deps.execAgy !== defaultExecAgy) return;
  const binary = deps.findBinary();
  if (!binary) return;
  if (agyServerWarmPromise) {
    onStatus?.('Antigravity starting…');
    return agyServerWarmPromise;
  }
  onStatus?.('Antigravity starting…');
  agyServerWarmPromise = deps
    .execAgy(binary, ['server', 'start'], { timeoutMs: 12_000 })
    .then(() => {
      agyServerWarmed = true;
    })
    .catch(() => {
      // Mark attempted so an unsupported older CLI does not stall every turn.
      agyServerWarmed = true;
    })
    .finally(() => {
      agyServerWarmPromise = undefined;
    });
  return agyServerWarmPromise;
}

function parseAgyModelsOutput(raw: string): AntigravitySubscriptionModel[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { models?: unknown }).models)
        ? ((parsed as { models: unknown[] }).models)
        : [];
    const out: AntigravitySubscriptionModel[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (typeof row === 'string') {
        const id = row.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push({ id, vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: out.length === 0 });
      } else if (row && typeof row === 'object') {
        const rec = row as Record<string, unknown>;
        const id = String(rec['id'] ?? rec['name'] ?? rec['slug'] ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const displayName = String(rec['displayName'] ?? rec['display_name'] ?? rec['label'] ?? '').trim() || undefined;
        const limit = rec['limit'] && typeof rec['limit'] === 'object' ? (rec['limit'] as Record<string, unknown>) : undefined;
        const rawCtx = Number(rec['contextWindow'] ?? rec['context_window'] ?? rec['contextTokens'] ?? limit?.['context'] ?? Number.NaN);
        const contextTokens = Number.isFinite(rawCtx) && rawCtx > 0 ? Math.round(rawCtx) : undefined;
        out.push({
          id,
          ...(displayName && displayName !== id ? { displayName } : {}),
          vision: true,
          effortLevels: ['low', 'medium', 'high', 'max'],
          isDefault: Boolean(rec['default'] ?? rec['isDefault']),
          ...(contextTokens ? { contextTokens } : {}),
        });
      }
    }
    if (out.length > 0 && !out.some((m) => m.isDefault)) out[0]!.isDefault = true;
    return out;
  } catch {
    const out: AntigravitySubscriptionModel[] = [];
    const seen = new Set<string>();
    for (const rawLine of trimmed.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || /^(?:available|models|name|id|usage|error)\b/i.test(line)) continue;
      const token = line.replace(/^[*•-]\s*/, '').split(/\s+/)[0]?.trim() ?? '';
      if (!token || !/^[a-z0-9][a-z0-9._:/-]{2,}$/i.test(token) || seen.has(token)) continue;
      seen.add(token);
      out.push({
        id: token,
        vision: true,
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: out.length === 0,
      });
    }
    return out;
  }
}

export function peekCachedAntigravityModel(modelId: string): AntigravitySubscriptionModel | undefined {
  const hit = infoCache?.value.models;
  if (!hit || hit.length === 0) return undefined;
  return hit.find((m) => m.id === modelId);
}

export async function antigravitySubscriptionInfo(refresh = false): Promise<AntigravitySubscriptionInfo> {
  if (!refresh && infoCache && Date.now() < infoCache.expiresAt) return infoCache.value;
  if (!refresh && infoPending) return infoPending;
  const generation = ++infoGeneration;
  const work = readInfo(generation);
  infoPending = work;
  try {
    return await work;
  } finally {
    if (infoPending === work) infoPending = undefined;
  }
}

async function readInfo(generation: number): Promise<AntigravitySubscriptionInfo> {
  const binary = deps.findBinary();
  if (!binary) {
    const value: AntigravitySubscriptionInfo = {
      available: false,
      signedIn: false,
      models: DEFAULT_ANTIGRAVITY_MODELS,
      error: 'Install the Google Antigravity CLI (agy) to use your Antigravity subscription.',
    };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + 10_000, value };
    return value;
  }
  try {
    const res = await deps.execAgy(binary, ['login', '--status'], { timeoutMs: 5_000 });
    const signedIn = res.exitCode === 0;
    let models = DEFAULT_ANTIGRAVITY_MODELS;
    if (signedIn && deps.execAgy === defaultExecAgy) {
      const modelsRes = await deps.execAgy(binary, ['models'], { timeoutMs: 8_000 }).catch(() => undefined);
      if (modelsRes?.exitCode === 0 && modelsRes.stdout.trim()) {
        const parsed = parseAgyModelsOutput(modelsRes.stdout);
        if (parsed.length > 0) models = parsed;
      }
    }
    const value: AntigravitySubscriptionInfo = {
      available: true,
      signedIn,
      models,
    };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + INFO_TTL_MS, value };
    return value;
  } catch (error) {
    const value: AntigravitySubscriptionInfo = {
      available: true,
      signedIn: false,
      models: DEFAULT_ANTIGRAVITY_MODELS,
      error: (error as Error).message,
    };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + 5_000, value };
    return value;
  }
}

export function antigravityLoginPending(): boolean {
  return Boolean(activeLogin);
}

function describe(login: NonNullable<typeof activeLogin>): AntigravityLoginStart {
  return {
    alreadySignedIn: false,
    ...(login.authUrl ? { authUrl: login.authUrl } : {}),
    loginId: login.loginId,
    ...(login.userCode ? { userCode: login.userCode } : {}),
    needsCode: login.needsCode,
    ...(login.instructions ? { instructions: login.instructions } : {}),
  };
}

function parseAgyLoopbackCallback(raw: string): { port: number; pathname: string; search: string } | undefined {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (u.protocol !== 'http:') return undefined;
  const host = u.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]') return undefined;
  const port = Number(u.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return undefined;
  return { port, pathname: u.pathname, search: u.search };
}

function expectedAgyLoopbackTarget(authUrl?: string): { port: number; pathname: string } | undefined {
  if (!authUrl) return undefined;
  try {
    const u = new URL(authUrl);
    const redirect = u.searchParams.get('redirect_uri');
    if (!redirect) return undefined;
    const parsed = parseAgyLoopbackCallback(redirect);
    return parsed ? { port: parsed.port, pathname: parsed.pathname } : undefined;
  } catch {
    return undefined;
  }
}

export async function startAntigravityLogin(opts?: { remote?: boolean }): Promise<AntigravityLoginStart> {
  if (loginStart) return loginStart;
  const work = beginLogin(Boolean(opts?.remote));
  loginStart = work;
  try {
    return await work;
  } finally {
    if (loginStart === work) loginStart = undefined;
  }
}

async function beginLogin(remote = false): Promise<AntigravityLoginStart> {
  if (activeLogin) return describe(activeLogin);
  const current = await antigravitySubscriptionInfo(true);
  if (!current.available) {
    throw new Error(current.error || 'Install the Google Antigravity CLI (agy) first.');
  }
  if (current.signedIn) return { alreadySignedIn: true };

  const binary = deps.findBinary();
  if (!binary) throw new Error('Install the Google Antigravity CLI (agy) first.');

  const hosted = remote || Boolean(process.env['AGENT_GITU_PUBLIC_ORIGIN']);
  const args = hosted ? ['login', '--no-browser'] : ['login'];
  const child = deps.spawnLogin(binary, args);
  const abort = new AbortController();
  const loginId = randomUUID();

  let settledAnnounce = false;
  let announce: (info: { authUrl?: string; userCode?: string; alreadyDone?: boolean }) => void = () => {};
  let failAnnounce: (error: Error) => void = () => {};
  const announced = new Promise<{ authUrl?: string; userCode?: string; alreadyDone?: boolean }>((resolve, reject) => {
    announce = (info) => {
      if (settledAnnounce) return;
      settledAnnounce = true;
      resolve(info);
    };
    failAnnounce = (err) => {
      if (settledAnnounce) return;
      settledAnnounce = true;
      reject(err);
    };
  });

  const logs: string[] = [];
  const onOutput = (chunk: Buffer | string) => {
    const text = String(chunk);
    logs.push(text);
    const joined = logs.join('');
    const urlMatch = /https:\/\/[^\s"'<>]+/i.exec(joined);
    const codeMatch = /(?:code|enter(?:\s+code)?|user.?code)\s*[:=]\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,5}|[A-Z0-9]{6,9})/i.exec(joined);
    if (urlMatch || codeMatch) {
      announce({
        ...(urlMatch ? { authUrl: urlMatch[0] } : {}),
        ...(codeMatch?.[1] ? { userCode: codeMatch[1].toUpperCase() } : {}),
      });
    }
  };
  child.stdout?.on('data', onOutput);
  child.stderr?.on('data', onOutput);

  const completion = new Promise<boolean>((resolve, reject) => {
    child.once('error', (error) => {
      failAnnounce(error instanceof Error ? error : new Error(String(error)));
      reject(error);
    });
    child.once('exit', (code) => {
      if (code === 0) {
        announce({ alreadyDone: true });
        resolve(true);
      } else {
        const msg = logs.join('').trim() || `agy login exited with code ${code ?? 'unknown'}`;
        failAnnounce(new Error(msg));
        resolve(false);
      }
    });
  }).finally(() => {
    if (activeLogin?.loginId === loginId) {
      clearTimeout(activeLogin.timeout);
      activeLogin = undefined;
    }
    invalidate();
  });

  const onAbort = () => {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already stopped */
    }
  };
  abort.signal.addEventListener('abort', onAbort, { once: true });

  const timeout = setTimeout(() => abort.abort(), LOGIN_TIMEOUT_MS);
  timeout.unref?.();

  // If the CLI neither prints an auth URL nor exits immediately (e.g. desktop
  // opens the browser silently), proceed after a short grace period.
  const grace = setTimeout(() => announce({}), 1200);
  grace.unref?.();

  let initial: { authUrl?: string; userCode?: string; alreadyDone?: boolean };
  try {
    initial = await announced;
  } catch (error) {
    clearTimeout(grace);
    clearTimeout(timeout);
    abort.abort();
    throw new Error(`Antigravity sign-in could not start: ${(error as Error).message}`);
  }
  clearTimeout(grace);

  if (initial.alreadyDone) {
    clearTimeout(timeout);
    return { alreadySignedIn: true };
  }

  activeLogin = {
    loginId,
    ...(initial.authUrl ? { authUrl: initial.authUrl } : {}),
    ...(initial.userCode ? { userCode: initial.userCode } : {}),
    needsCode: hosted || !initial.userCode,
    instructions: initial.userCode
      ? `Open the sign-in link and enter verification code ${initial.userCode}.`
      : 'Finish signing in with Google in your browser, or paste the authorization code below if requested.',
    child,
    completion,
    abort,
    timeout,
  };
  return describe(activeLogin);
}

export async function submitAntigravityLoginCode(loginId: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error('Authorization code or callback URL is required.');
  const pending = activeLogin;
  if (!pending || (loginId && pending.loginId !== loginId)) {
    const info = await antigravitySubscriptionInfo(true);
    if (info.signedIn) return true;
    throw new Error('Antigravity sign-in session has expired. Start sign-in again.');
  }
  const loopback = parseAgyLoopbackCallback(trimmed);
  if (loopback) {
    const allowed = expectedAgyLoopbackTarget(pending.authUrl);
    if (!allowed || loopback.port !== allowed.port || loopback.pathname !== allowed.pathname) {
      throw new Error('Callback URL does not match the active Antigravity sign-in session.');
    }
    const relayUrl = `http://127.0.0.1:${loopback.port}${loopback.pathname}${loopback.search}`;
    const res = await fetch(relayUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 400) {
      const body = await res.text().catch(() => '');
      throw new Error(body.trim() || `Antigravity callback listener rejected sign-in (HTTP ${res.status}).`);
    }
    return pending.completion;
  }
  pending.child.stdin?.write(trimmed + '\n');
  return pending.completion;
}

export async function antigravityLogout(): Promise<void> {
  activeLogin?.abort.abort();
  const binary = deps.findBinary();
  if (binary) {
    await deps.execAgy(binary, ['logout'], { timeoutMs: 10_000 }).catch(() => undefined);
  }
  invalidate();
}

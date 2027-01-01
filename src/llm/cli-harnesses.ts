/**
 * External CLI harness providers (OpenCode CLI, OpenAI Codex CLI) + 1-click CLI
 * installation, attachment, and strictly dynamic model discovery.
 *
 * Subscription providers that pi supports natively (ChatGPT Plus/Pro, Claude
 * Pro/Max, GitHub Copilot) do NOT require downloading any CLI. CLI harnesses
 * execute through a local CLI binary and discover their models exclusively from
 * the local CLI or its on-disk cache — NEVER from hardcoded fallback lists.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LlmError, type LlmClient, type LlmDeltaHandler, type LlmErrorKind, type LlmMessage, type LlmOptions, type LlmUsage } from './llm.js';
import type { NativeTaskRuntime } from './native-task.js';
import { getAntigravityDeps } from './antigravity-subscription.js';
import { codexDaemon, openCodeDaemon, stopAllCliDaemons } from './cli-daemons.js';
import { ensureGituHome } from '../workspace/home.js';

export type CliHarnessId = 'opencode-cli' | 'codex-cli';

export interface CliHarnessModel {
  id: string;
  displayName?: string;
  vision: boolean;
  effortLevels: string[];
  isDefault: boolean;
  contextTokens?: number;
}

export interface CliHarnessDefinition {
  id: CliHarnessId;
  label: string;
  binaryNames: string[];
  npmPackage: string;
  installLabel: string;
  loginArgs: string[];
  stdinPrompt?: boolean;
  buildRunArgs: (model: string, prompt: string) => string[];
}

export const CLI_HARNESS_DEFINITIONS: Record<CliHarnessId, CliHarnessDefinition> = {
  'opencode-cli': {
    id: 'opencode-cli',
    label: 'OpenCode CLI harness',
    binaryNames: ['opencode'],
    npmPackage: 'opencode-ai',
    installLabel: 'Install OpenCode CLI',
    loginArgs: ['auth', 'login'],
    stdinPrompt: false,
    buildRunArgs: (model, prompt) => ['run', '--pure', '--title', 'gitu', '--model', model, '--format', 'json', '--', prompt],
  },
  'codex-cli': {
    id: 'codex-cli',
    label: 'OpenAI Codex CLI harness',
    binaryNames: ['codex'],
    npmPackage: '@openai/codex',
    installLabel: 'Install Codex CLI',
    loginArgs: ['login'],
    stdinPrompt: true,
    buildRunArgs: (model) => [
      'exec',
      '--model',
      model,
      '--skip-git-repo-check',
      '--ephemeral',
      '--sandbox',
      'read-only',
      '-c',
      'approval_policy="never"',
      '-c',
      'mcp_servers={}',
      '-c',
      'notify=[]',
      '--json',
      '-',
    ],
  },
};

export function isCliHarnessId(id: string): id is CliHarnessId {
  return id in CLI_HARNESS_DEFINITIONS;
}

export interface CliModelDiscoveryResult {
  models: CliHarnessModel[];
  live: boolean;
  signedIn: boolean;
  source?: 'cli' | 'cache';
  error?: string;
}

export interface CliHarnessInfo {
  id: CliHarnessId;
  available: boolean;
  signedIn: boolean;
  live: boolean;
  binaryPath?: string;
  cliCommand: string;
  cliInstallable: boolean;
  cliInstallLabel: string;
  models: CliHarnessModel[];
  source?: 'cli' | 'cache';
  error?: string;
}

export interface CliHarnessInstallResult {
  ok: boolean;
  installed: boolean;
  binaryPath?: string;
  output: string;
  error?: string;
}

export interface CliHarnessLoginStart {
  alreadySignedIn: boolean;
  authUrl?: string;
  loginId?: string;
  userCode?: string;
  needsCode?: boolean;
  instructions?: string;
}

export interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdin?: string;
  /** Optional real-time stdout chunk callback for live NDJSON streaming. */
  onStdoutChunk?: (chunk: string) => void;
}

export interface CliHarnessDeps {
  findBinary: (names: string[]) => string | undefined;
  execBinary: (binary: string, args: string[], opts?: ExecOptions) => Promise<ExecResult>;
  spawnBinary: (binary: string, args: string[]) => ChildProcess;
  codexHome?: () => string;
  env?: () => NodeJS.ProcessEnv;
}

const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;

function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '');
}

function cleanCliMessage(text: string): string {
  return stripAnsi(text)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^WARNING:\s+proceeding, even though we could not create PATH aliases/i.test(line))
    .join(' ')
    .trim();
}

export function resolveCodexHome(env: NodeJS.ProcessEnv = process.env, homeDir = os.homedir()): string {
  const configured = env['CODEX_HOME']?.trim();
  if (configured) return path.resolve(configured);
  return path.join(homeDir, '.codex');
}

function readCodexCliPathFromConfig(codexDir: string): string | undefined {
  const configPath = path.join(codexDir, 'config.toml');
  try {
    if (!existsSync(configPath)) return undefined;
    const toml = readFileSync(configPath, 'utf8');
    const match = /^\s*CODEX_CLI_PATH\s*=\s*['"]([^'"]+)['"]/m.exec(toml);
    const candidate = match?.[1]?.trim();
    if (candidate && existsSync(candidate)) return candidate;
  } catch {
    /* ignore config parse errors */
  }
  return undefined;
}

/**
 * Inspect a Windows `.cmd`/`.bat` wrapper shim:
 * - If it points directly to a concrete `.exe` (via `%dp0%`, `%~dp0`, or an
 *   absolute path) and that `.exe` exists, return the `.exe` directly so we
 *   avoid cmd.exe overhead and can terminate the process cleanly on timeout.
 * - If it points to a concrete `.exe` that no longer exists (e.g. a stale npm
 *   shim after an auto-update), return `undefined` so search skips it.
 * - Otherwise return the `.cmd` path as-is.
 */
function resolveWindowsCmdShim(cmdPath: string): string | undefined {
  if (process.platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(cmdPath)) return cmdPath;
  try {
    const st = statSync(cmdPath);
    if (!st.isFile() || st.size > 32_768) return cmdPath;
    const content = readFileSync(cmdPath, 'utf8');
    const dp0 = path.dirname(cmdPath);
    const directMatches = [...content.matchAll(/"([^"\r\n]+\.exe)"/gi)];
    if (directMatches.length === 0) return cmdPath;
    let sawTargetExe = false;
    for (const m of directMatches) {
      const rawTarget = m[1]?.trim();
      if (!rawTarget) continue;
      // Ignore generic node.exe references in npm shims; inspect concrete CLI binaries.
      if (/(?:^|[\\/])node\.exe$/i.test(rawTarget)) continue;
      sawTargetExe = true;
      const expanded = rawTarget
        .replace(/%~?dp0%?[\\/]?/gi, dp0 + path.sep)
        .replace(/%LOCALAPPDATA%/gi, process.env['LOCALAPPDATA'] ?? '')
        .replace(/%APPDATA%/gi, process.env['APPDATA'] ?? '')
        .replace(/%USERPROFILE%/gi, os.homedir());
      const resolved = path.normalize(expanded);
      if (existsSync(resolved)) return resolved;
    }
    return sawTargetExe ? undefined : cmdPath;
  } catch {
    return cmdPath;
  }
}

function findWindowsCodexBinaries(): string[] {
  if (process.platform !== 'win32') return [];
  const results: string[] = [];
  const localAppData = process.env['LOCALAPPDATA'];
  if (!localAppData) return results;
  const binRoot = path.join(localAppData, 'OpenAI', 'Codex', 'bin');
  if (!existsSync(binRoot)) return results;

  // Prefer the newest hashed runtime directory (e.g. OpenAI\Codex\bin\<hash>\codex.exe)
  // over the top-level legacy codex.exe when both exist.
  const hashedCandidates: Array<{ file: string; mtimeMs: number }> = [];
  try {
    for (const entry of readdirSync(binRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(binRoot, entry.name, 'codex.exe');
      if (!existsSync(candidate)) continue;
      try {
        hashedCandidates.push({ file: candidate, mtimeMs: statSync(candidate).mtimeMs });
      } catch {
        hashedCandidates.push({ file: candidate, mtimeMs: 0 });
      }
    }
  } catch {
    /* ignore */
  }
  hashedCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const item of hashedCandidates) results.push(item.file);

  const topLevel = path.join(binRoot, 'codex.exe');
  if (existsSync(topLevel)) results.push(topLevel);
  return results;
}

export function managedCliToolsDir(): string {
  return path.join(ensureGituHome().root, 'cli-tools');
}

function managedCliToolsSearchDirs(): string[] {
  try {
    const dir = managedCliToolsDir();
    return process.platform === 'win32' ? [dir, path.join(dir, 'bin')] : [path.join(dir, 'bin'), dir];
  } catch {
    return [];
  }
}

const binaryPathCache = new Map<string, { path?: string; expiresAt: number }>();
const BINARY_CACHE_TTL_MS = 60_000;

export function searchBinaryOnHost(names: string[]): string | undefined {
  const isCodex = names.includes('codex');
  const isOpenCode = names.includes('opencode');

  if (isCodex) {
    const envOverride = process.env['CODEX_CLI_PATH']?.trim();
    if (envOverride && existsSync(envOverride)) return envOverride;
    // Prefer the active Codex Desktop binary declared in ~/.codex/config.toml
    // (or the newest hashed runtime under %LOCALAPPDATA%\OpenAI\Codex\bin\)
    // BEFORE PATH npm shims, which are frequently stale and fail to parse newer
    // config.toml fields such as `service_tier = "default"`.
    const fromConfig = readCodexCliPathFromConfig(resolveCodexHome());
    if (fromConfig) return fromConfig;
    const winCodex = findWindowsCodexBinaries();
    if (winCodex.length > 0) return winCodex[0];
  }
  if (isOpenCode) {
    const envOverride = process.env['OPENCODE_CLI_PATH']?.trim();
    if (envOverride && existsSync(envOverride)) return envOverride;
  }

  const expanded =
    process.platform === 'win32'
      ? names.flatMap((n) => [`${n}.exe`, `${n}.cmd`, `${n}.bat`, `${n}.ps1`, n])
      : names;
  const pathDirs = (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const runtimeDir = path.dirname(process.execPath);
  const extraDirs = [
    ...managedCliToolsSearchDirs(),
    ...(process.platform === 'win32' && process.env['APPDATA'] ? [path.join(process.env['APPDATA'], 'npm')] : []),
    ...(process.platform === 'win32' && process.env['LOCALAPPDATA']
      ? [
          path.join(process.env['LOCALAPPDATA'], 'Programs'),
          path.join(process.env['LOCALAPPDATA'], 'Volta', 'bin'),
          ...(isOpenCode ? [path.join(process.env['LOCALAPPDATA'], 'Programs', 'ai.opencode.desktop', 'resources')] : []),
        ]
      : []),
    path.join(home, '.local', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.opencode', 'bin'),
    ...(process.platform !== 'win32' ? ['/usr/local/bin', '/opt/homebrew/bin'] : []),
    // Fall back to the Node/npm runtime shipped alongside Agent Gitu / Pikpam
    // so CLI auto-installs work even when system Node.js is not on PATH.
    runtimeDir,
  ];
  const seen = new Set<string>();
  for (const dir of [...pathDirs, ...extraDirs]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    for (const name of expanded) {
      const candidate = path.join(dir, name);
      if (!existsSync(candidate)) continue;
      const resolved = resolveWindowsCmdShim(candidate);
      if (resolved) return resolved;
    }
    if (isOpenCode && process.platform === 'win32') {
      const desktopCli = path.join(dir, 'opencode-cli.exe');
      if (existsSync(desktopCli)) return desktopCli;
    }
  }

  return undefined;
}

function resolveHarnessBinary(names: string[]): string | undefined {
  if (deps.findBinary !== searchBinaryOnHost) {
    return deps.findBinary(names);
  }
  const key = names.join('|');
  const cached = binaryPathCache.get(key);
  if (cached && Date.now() < cached.expiresAt && (!cached.path || existsSync(cached.path))) {
    return cached.path;
  }
  const found = searchBinaryOnHost(names);
  binaryPathCache.set(key, { path: found, expiresAt: Date.now() + (found ? BINARY_CACHE_TTL_MS : 10_000) });
  return found;
}

/**
 * Quote a single argument for Windows `cmd.exe /d /s /c` invoked with
 * `windowsVerbatimArguments: true`. Prevents `cmd.exe` from splitting paths
 * containing spaces (such as `C:\Program Files\nodejs\npm.cmd`).
 */
export function quoteWindowsCmdArg(arg: string): string {
  if (arg.length === 0) return '""';
  if (!/[\s"&|<>^()!%]/.test(arg)) return arg;
  const escaped = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  return `"${escaped}"`;
}

/**
 * Build the outer-quoted command line expected by `cmd.exe /d /s /c` when
 * `windowsVerbatimArguments: true` is set: `cmd.exe /s` strips the outermost
 * quotes and executes the inner quoted binary + arguments intact.
 */
export function buildWindowsCmdCommandLine(binary: string, args: string[]): string {
  return `"${[quoteWindowsCmdArg(binary), ...args.map(quoteWindowsCmdArg)].join(' ')}"`;
}

function spawnHarnessProcess(
  binary: string,
  args: string[],
  stdinMode: 'pipe' | 'ignore' = 'pipe',
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): ChildProcess {
  const spawnOpts = {
    shell: false as const,
    windowsHide: true,
    stdio: [stdinMode, 'pipe', 'pipe'] as ['pipe' | 'ignore', 'pipe', 'pipe'],
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(opts.env ? { env: opts.env } : {}),
  };
  if (process.platform === 'win32' && /\.ps1$/i.test(binary)) {
    return spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', binary, ...args], spawnOpts);
  }
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary)) {
    return spawn(
      process.env['ComSpec'] || 'cmd.exe',
      ['/d', '/s', '/c', buildWindowsCmdCommandLine(binary, args)],
      { ...spawnOpts, windowsVerbatimArguments: true },
    );
  }
  return spawn(binary, args, spawnOpts);
}

function terminateChildProcess(child: ChildProcess): void {
  try {
    child.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)], {
        shell: false,
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.unref?.();
    } catch {
      /* ignore */
    }
  }
}

async function execHarnessProcess(
  binary: string,
  args: string[],
  opts: ExecOptions = {},
): Promise<ExecResult> {
  return await new Promise<ExecResult>((resolve, reject) => {
    const validCwd = opts.cwd && existsSync(opts.cwd) ? opts.cwd : undefined;
    const child = spawnHarnessProcess(binary, args, opts.stdin !== undefined ? 'pipe' : 'ignore', {
      ...(validCwd ? { cwd: validCwd } : {}),
      ...(opts.env ? { env: opts.env } : {}),
    });
    const stdout: string[] = [];
    const stderr: string[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    if (opts.stdin !== undefined && child.stdin) {
      child.stdin.on('error', () => {
        /* ignore EPIPE if child exits before consuming stdin */
      });
      child.stdin.end(opts.stdin, 'utf8');
    }

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      terminateChildProcess(child);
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
        terminateChildProcess(child);
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(`${path.basename(binary)} timed out after ${opts.timeoutMs}ms`));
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
    child.once('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ exitCode: code, stdout: stdout.join(''), stderr: stderr.join('') });
    });
  });
}

const defaultDeps: CliHarnessDeps = {
  findBinary: searchBinaryOnHost,
  execBinary: execHarnessProcess,
  spawnBinary: (binary, args) => spawnHarnessProcess(binary, args, 'pipe'),
};
let deps: CliHarnessDeps = defaultDeps;

const infoCache = new Map<CliHarnessId, { expiresAt: number; value: CliHarnessInfo }>();
const infoPending = new Map<string, Promise<CliHarnessInfo>>();
let infoGeneration = 0;

const activeLogins = new Map<
  CliHarnessId,
  {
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
>();

export function configureCliHarnesses(next?: Partial<CliHarnessDeps>): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps;
  infoCache.clear();
  infoPending.clear();
  binaryPathCache.clear();
  diskModelPeekCache.clear();
  openCodeFastEnvCache = undefined;
  infoGeneration++;
  stopAllCliDaemons();
  for (const login of activeLogins.values()) login.abort.abort();
  activeLogins.clear();
}

export function invalidateCliHarnessCache(id?: CliHarnessId): void {
  infoGeneration++;
  binaryPathCache.clear();
  openCodeFastEnvCache = undefined;
  if (id) {
    infoCache.delete(id);
    infoPending.delete(`${id}:read`);
    infoPending.delete(`${id}:refresh`);
    diskModelPeekCache.delete(id);
  } else {
    infoCache.clear();
    infoPending.clear();
    diskModelPeekCache.clear();
  }
}

export function peekCachedCliHarnessDefaultModel(id: CliHarnessId): string | undefined {
  const hit = infoCache.get(id);
  if (!hit || hit.value.models.length === 0) return undefined;
  return hit.value.models.find((m) => m.isDefault)?.id ?? hit.value.models[0]?.id;
}

const diskModelPeekCache = new Map<CliHarnessId, { expiresAt: number; models: CliHarnessModel[] }>();

export function peekCachedCliHarnessModel(id: CliHarnessId, modelId: string): CliHarnessModel | undefined {
  const hit = infoCache.get(id);
  if (hit && hit.value.models.length > 0) {
    const found = hit.value.models.find((m) => m.id === modelId);
    if (found) return found;
  }
  const diskHit = diskModelPeekCache.get(id);
  if (diskHit && Date.now() < diskHit.expiresAt) {
    return diskHit.models.find((m) => m.id === modelId);
  }
  if (deps.execBinary !== execHarnessProcess) return undefined;
  const models = id === 'opencode-cli' ? discoverOpenCodeModelsFromDisk() : discoverCodexCliModelsFromDisk();
  diskModelPeekCache.set(id, { expiresAt: Date.now() + 60_000, models });
  return models.find((m) => m.id === modelId);
}

/**
 * Parse exact `provider/model` IDs emitted by `opencode models` stdout without
 * rewriting prefixes or synthesizing fallback entries.
 */
export function parseOpenCodeModelsOutput(stdout: string): CliHarnessModel[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const rawLine of stripAnsi(stdout).split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    if (!line || line.startsWith('#')) continue;
    const token = line.split(/\s+/)[0] ?? '';
    if (!/^[a-z0-9._-]+\/[a-z0-9._:/~@+-]+$/i.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    ids.push(token);
  }
  if (!ids.length) return [];
  const preferredIdx = ids.findIndex((id) => id.startsWith('opencode/'));
  const defaultIdx = preferredIdx >= 0 ? preferredIdx : 0;
  return ids.map((id, idx) => ({
    id,
    vision:
      /claude|gpt-5|gpt-6|gpt-4|o3|o4|gemini|vision|\bvl\b|pixtral|qwen.*vl|kimi-k2\.5|kimi-k3|subq/i.test(id) &&
      !/coder|codex/i.test(id),
    effortLevels: ['low', 'medium', 'high', 'max'],
    isDefault: idx === defaultIdx,
  }));
}

/**
 * Instant disk-cache discovery for OpenCode CLI: reads authenticated provider
 * IDs from `~/.local/share/opencode/auth.json` and matches their live model
 * definitions in `~/.cache/opencode/models.json`. Never reads secrets or
 * fabricates models when the user is signed out.
 */
export function discoverOpenCodeModelsFromDisk(homeDir = os.homedir()): CliHarnessModel[] {
  const authPath = path.join(homeDir, '.local', 'share', 'opencode', 'auth.json');
  const cachePath = path.join(homeDir, '.cache', 'opencode', 'models.json');
  if (!existsSync(authPath) || !existsSync(cachePath)) return [];
  let authedProviders: string[];
  try {
    const rawAuth = readFileSync(authPath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!rawAuth) return [];
    const parsedAuth = asRecord(JSON.parse(rawAuth));
    if (!parsedAuth) return [];
    authedProviders = Object.keys(parsedAuth).filter((k) => Boolean(k.trim()));
  } catch {
    return [];
  }
  if (authedProviders.length === 0) return [];

  let catalog: Record<string, unknown> | undefined;
  try {
    catalog = asRecord(JSON.parse(readFileSync(cachePath, 'utf8').replace(/^\uFEFF/, '')));
  } catch {
    return [];
  }
  if (!catalog) return [];

  // Prefer `opencode` models first, then the remaining signed-in providers.
  const orderedProviders = [
    ...authedProviders.filter((p) => p === 'opencode'),
    ...authedProviders.filter((p) => p !== 'opencode'),
  ];
  const models: CliHarnessModel[] = [];
  const seen = new Set<string>();
  for (const providerId of orderedProviders) {
    const prov = asRecord(catalog[providerId]);
    const provModels = asRecord(prov?.['models']);
    if (!provModels) continue;
    const sortedIds = Object.keys(provModels).sort((a, b) => a.localeCompare(b));
    for (const modelKey of sortedIds) {
      const rec = asRecord(provModels[modelKey]);
      if (String(rec?.['status'] ?? '').toLowerCase() === 'deprecated') continue;
      const mid = (typeof rec?.['id'] === 'string' && rec['id'].trim()) || modelKey.trim();
      if (!mid) continue;
      const fullId = `${providerId}/${mid}`;
      if (seen.has(fullId)) continue;
      seen.add(fullId);
      const displayName = typeof rec?.['name'] === 'string' && rec['name'].trim() ? rec['name'].trim() : undefined;
      const limit = asRecOrUndefined(rec?.['limit']);
      const contextTokens = typeof limit?.['context'] === 'number' && limit['context'] > 0 ? limit['context'] : undefined;
      const modalities = asRecOrUndefined(rec?.['modalities']);
      const inputs = Array.isArray(modalities?.['input'])
        ? (modalities['input'] as unknown[]).map((x) => String(x).toLowerCase())
        : [];
      const vision = inputs.length > 0 ? inputs.includes('image') : Boolean(rec?.['attachment'] ?? false);
      models.push({
        id: fullId,
        ...(displayName && displayName !== fullId ? { displayName } : {}),
        vision,
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: false,
        ...(contextTokens ? { contextTokens } : {}),
      });
    }
  }
  if (models.length > 0) {
    const preferredIdx = models.findIndex((m) => m.id.startsWith('opencode/'));
    models[preferredIdx >= 0 ? preferredIdx : 0]!.isDefault = true;
  }
  return models;
}

function asRecOrUndefined(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

export async function discoverOpenCodeModels(
  binary: string,
  opts: { refresh?: boolean; timeoutMs?: number } = {},
): Promise<CliModelDiscoveryResult> {
  const realRuntime = deps.execBinary === execHarnessProcess;
  const fastEnv = buildOpenCodeFastEnv(deps.env?.() ?? process.env);

  // 1. If the persistent OpenCode daemon is already warm, query it in milliseconds.
  if (realRuntime && !opts.refresh) {
    const warmModels = await openCodeDaemon.listModelsIfWarm(binary);
    if (warmModels && warmModels.length > 0) {
      return {
        models: warmModels,
        live: true,
        signedIn: true,
        source: 'cli',
      };
    }
    // 2. Instant disk-cache fast-path so OpenCode appears immediately in Coding
    //    and Cowork while `opencode serve` warms in the background.
    const diskModels = discoverOpenCodeModelsFromDisk();
    if (diskModels.length > 0) {
      openCodeDaemon.warmInBackground(binary, fastEnv);
      return {
        models: diskModels,
        live: true,
        signedIn: true,
        source: 'cache',
      };
    }
  }

  const baseArgs = opts.refresh ? ['models', '--refresh'] : ['models'];
  const args = realRuntime ? ['--pure', ...baseArgs] : baseArgs;
  const timeoutMs = opts.timeoutMs ?? (opts.refresh ? 45_000 : 35_000);
  try {
    let res = await deps.execBinary(binary, args, { timeoutMs, ...(realRuntime ? { env: fastEnv } : {}) });
    if (
      realRuntime &&
      res.exitCode !== 0 &&
      /unknown (?:option|flag|argument).*--pure/i.test(`${res.stderr}\n${res.stdout}`)
    ) {
      res = await deps.execBinary(binary, baseArgs, { timeoutMs, env: fastEnv });
    }
    if (
      opts.refresh &&
      res.exitCode !== 0 &&
      /unknown (?:option|flag|argument).*--refresh/i.test(`${res.stderr}\n${res.stdout}`)
    ) {
      res = await deps.execBinary(binary, ['models'], { timeoutMs: opts.timeoutMs ?? 30_000, ...(realRuntime ? { env: fastEnv } : {}) });
    }
    const errText = cleanCliMessage(res.stderr);
    const outText = cleanCliMessage(res.stdout);
    if (res.exitCode !== 0) {
      if (realRuntime) {
        const diskFallback = discoverOpenCodeModelsFromDisk();
        if (diskFallback.length > 0) {
          openCodeDaemon.warmInBackground(binary, fastEnv);
          return { models: diskFallback, live: true, signedIn: true, source: 'cache' };
        }
      }
      const detail = errText || outText;
      const isAuthErr = /not logged in|sign in|login required|unauthorized|unauthenticated|401|no credentials/i.test(detail);
      return {
        models: [],
        live: false,
        signedIn: false,
        error: isAuthErr ? (detail ? `Sign in required (${detail})` : 'Sign in required') : (detail || `opencode models exited with code ${res.exitCode ?? 'unknown'}`),
      };
    }
    const parsed = parseOpenCodeModelsOutput(res.stdout);
    if (parsed.length === 0) {
      return {
        models: [],
        live: false,
        signedIn: false,
        error: errText || 'Sign in required',
      };
    }
    if (realRuntime) openCodeDaemon.warmInBackground(binary, fastEnv);
    return {
      models: parsed,
      live: true,
      signedIn: true,
      source: 'cli',
    };
  } catch (err) {
    if (realRuntime) {
      const diskFallback = discoverOpenCodeModelsFromDisk();
      if (diskFallback.length > 0) {
        openCodeDaemon.warmInBackground(binary, fastEnv);
        return { models: diskFallback, live: true, signedIn: true, source: 'cache' };
      }
    }
    const msg = cleanCliMessage((err as Error)?.message || String(err));
    return {
      models: [],
      live: false,
      signedIn: false,
      error: msg || 'Failed to run opencode models',
    };
  }
}

export function readCodexConfiguredModel(codexDir: string): string | undefined {
  const configPath = path.join(codexDir, 'config.toml');
  try {
    if (!existsSync(configPath)) return undefined;
    const toml = readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
    // Prefer top-level `model = "..."` before the first [section] header.
    const topSection = toml.split(/^\s*\[/m)[0] ?? toml;
    const topMatch = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(topSection);
    if (topMatch?.[1]?.trim()) return topMatch[1].trim();
    const anyMatch = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(toml);
    if (anyMatch?.[1]?.trim()) return anyMatch[1].trim();
  } catch {
    /* ignore config parse errors */
  }
  return undefined;
}

interface RawCodexModelEntry {
  slug?: unknown;
  id?: unknown;
  display_name?: unknown;
  name?: unknown;
  visibility?: unknown;
  supported_in_api?: unknown;
  available?: unknown;
  enabled?: unknown;
  context_window?: unknown;
  input_modalities?: unknown;
  supported_reasoning_levels?: unknown;
}

/**
 * Parse JSON emitted by `codex debug models` or stored in `$CODEX_HOME/models_cache.json`.
 * Filters out hidden/unavailable models and never falls back to static slugs.
 */
export function parseCodexModelsJson(rawText: string, configuredModel?: string): CliHarnessModel[] {
  const cleaned = stripAnsi(rawText).replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Some CLI versions emit warning lines before the JSON object on stdout.
    const startIdx = cleaned.indexOf('{');
    if (startIdx <= 0) return [];
    try {
      parsed = JSON.parse(cleaned.slice(startIdx));
    } catch {
      return [];
    }
  }
  const rows: RawCodexModelEntry[] = Array.isArray(parsed)
    ? (parsed as RawCodexModelEntry[])
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { models?: unknown }).models)
      ? ((parsed as { models: RawCodexModelEntry[] }).models)
      : [];

  const models: CliHarnessModel[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    if (!entry || typeof entry !== 'object') continue;
    const slug = String(entry.slug ?? entry.id ?? '').trim();
    if (!slug || seen.has(slug)) continue;
    const vis = typeof entry.visibility === 'string' ? entry.visibility.trim().toLowerCase() : '';
    if (vis === 'hide' || vis === 'hidden' || vis === 'none') continue;
    if (entry.supported_in_api === false || entry.available === false || entry.enabled === false) continue;
    seen.add(slug);

    const rawLevels = Array.isArray(entry.supported_reasoning_levels) ? entry.supported_reasoning_levels : [];
    const levels = rawLevels
      .map((item) => (typeof item === 'string' ? item : String((item as { effort?: unknown })?.effort ?? '')).trim().toLowerCase())
      .filter((lv) => ['low', 'medium', 'high', 'max', 'xhigh'].includes(lv))
      .map((lv) => (lv === 'xhigh' ? 'max' : lv));
    const uniqueLevels = [...new Set(levels)];

    const modalities = Array.isArray(entry.input_modalities)
      ? entry.input_modalities.map((m) => String(m).toLowerCase())
      : [];
    const vision = modalities.length > 0 ? modalities.includes('image') : true;
    const displayName = String(entry.display_name ?? entry.name ?? '').trim() || undefined;
    const contextTokens = typeof entry.context_window === 'number' && entry.context_window > 0 ? entry.context_window : undefined;

    models.push({
      id: slug,
      ...(displayName && displayName !== slug ? { displayName } : {}),
      vision,
      effortLevels: uniqueLevels.length ? uniqueLevels : ['low', 'medium', 'high', 'max'],
      isDefault: configuredModel ? slug === configuredModel : false,
      ...(contextTokens ? { contextTokens } : {}),
    });
  }

  if (models.length > 0 && !models.some((m) => m.isDefault)) {
    models[0]!.isDefault = true;
  }
  return models;
}

function hasCodexAuthOnDisk(codexDir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env['OPENAI_API_KEY']?.trim()) return true;
  const authPath = path.join(codexDir, 'auth.json');
  try {
    if (!existsSync(authPath)) return false;
    const raw = readFileSync(authPath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Boolean(parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0);
  } catch {
    return false;
  }
}

/**
 * Fallback disk discovery: reads `$CODEX_HOME/models_cache.json` (default
 * `~/.codex/models_cache.json`) and the configured `model` in `config.toml`.
 * Returns `[]` if neither contains models — NEVER fabricates fallback slugs.
 */
export function discoverCodexCliModelsFromDisk(homeDir?: string, env?: NodeJS.ProcessEnv): CliHarnessModel[] {
  const effectiveEnv = env ?? deps.env?.() ?? process.env;
  const codexDir = homeDir
    ? (env?.['CODEX_HOME']?.trim() ? path.resolve(env['CODEX_HOME'].trim()) : path.join(homeDir, '.codex'))
    : (deps.codexHome?.() ?? resolveCodexHome(effectiveEnv, os.homedir()));

  const configuredModel = readCodexConfiguredModel(codexDir);
  const cachePath = path.join(codexDir, 'models_cache.json');
  let models: CliHarnessModel[] = [];
  try {
    if (existsSync(cachePath)) {
      models = parseCodexModelsJson(readFileSync(cachePath, 'utf8'), configuredModel);
    }
  } catch {
    models = [];
  }

  if (configuredModel && !models.some((m) => m.id === configuredModel)) {
    for (const m of models) m.isDefault = false;
    models.unshift({
      id: configuredModel,
      vision: true,
      effortLevels: ['low', 'medium', 'high', 'max'],
      isDefault: true,
    });
  }
  if (models.length > 0 && !models.some((m) => m.isDefault)) {
    models[0]!.isDefault = true;
  }
  return models;
}

export async function discoverCodexCliModels(
  binary: string,
  opts: { codexHome?: string; homeDir?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; refresh?: boolean } = {},
): Promise<CliModelDiscoveryResult> {
  const effectiveEnv = opts.env ?? deps.env?.() ?? process.env;
  const codexDir =
    opts.codexHome?.trim()
      ? path.resolve(opts.codexHome.trim())
      : opts.homeDir
        ? path.join(opts.homeDir, '.codex')
        : (deps.codexHome?.() ?? resolveCodexHome(effectiveEnv, os.homedir()));
  const configuredModel = readCodexConfiguredModel(codexDir);
  const realRuntime = deps.execBinary === execHarnessProcess;

  // Fast-path when not forced to refresh: if auth.json + models_cache.json are
  // already populated on disk, return in milliseconds and warm codex app-server
  // in the background so Coding & Cowork show Codex immediately.
  if (realRuntime && !opts.refresh && hasCodexAuthOnDisk(codexDir, effectiveEnv)) {
    const diskModels = discoverCodexCliModelsFromDisk(undefined, { ...effectiveEnv, CODEX_HOME: codexDir });
    if (diskModels.length > 0) {
      codexDaemon.warmInBackground(binary, effectiveEnv);
      return {
        models: diskModels,
        live: true,
        signedIn: true,
        source: 'cache',
      };
    }
  }

  // 1. Check auth state via `codex login status` so an unauthenticated CLI
  //    never appears "live" or "signed in" with a default catalog.
  let loginState: 'signed_in' | 'signed_out' | 'unknown' = 'unknown';
  let loginErr = '';
  try {
    const statusRes = await deps.execBinary(binary, ['login', 'status'], { timeoutMs: 8_000 });
    const combined = cleanCliMessage(`${statusRes.stdout}\n${statusRes.stderr}`);
    if (statusRes.exitCode === 0 && !/not logged in|logged out|unauthenticated/i.test(combined)) {
      loginState = 'signed_in';
    } else if (/not logged in|logged out|sign in|login required|unauthenticated|no credentials/i.test(combined)) {
      loginState = 'signed_out';
      loginErr = combined;
    } else if (!/unrecognized subcommand|unknown (?:sub)?command|unexpected argument/i.test(combined)) {
      loginErr = combined;
    }
  } catch (err) {
    loginErr = cleanCliMessage((err as Error)?.message || String(err));
  }

  if (loginState === 'signed_out') {
    return {
      models: [],
      live: false,
      signedIn: false,
      error: 'Sign in required',
    };
  }

  // 2. Primary discovery: `codex debug models` JSON output.
  let debugErr = '';
  try {
    const res = await deps.execBinary(binary, ['debug', 'models'], { timeoutMs: opts.timeoutMs ?? 15_000 });
    if (res.exitCode === 0 && res.stdout.trim()) {
      const parsed = parseCodexModelsJson(res.stdout, configuredModel);
      if (parsed.length > 0) {
        return {
          models: parsed,
          live: true,
          signedIn: true,
          source: 'cli',
        };
      }
      debugErr = cleanCliMessage(res.stderr) || 'No available models returned by codex debug models';
    } else {
      debugErr = cleanCliMessage(res.stderr) || cleanCliMessage(res.stdout) || `codex debug models exited with code ${res.exitCode ?? 'unknown'}`;
    }
  } catch (err) {
    debugErr = cleanCliMessage((err as Error)?.message || String(err));
  }

  if (/not logged in|logged out|sign in|login required|unauthorized|unauthenticated|401/i.test(debugErr)) {
    return {
      models: [],
      live: false,
      signedIn: false,
      error: 'Sign in required',
    };
  }

  // 3. Fallback when `codex debug models` is unavailable or failed: read
  //    `$CODEX_HOME/models_cache.json` and `$CODEX_HOME/config.toml`.
  const signedInViaDisk = loginState === 'signed_in' || hasCodexAuthOnDisk(codexDir, effectiveEnv);
  if (!signedInViaDisk) {
    return {
      models: [],
      live: false,
      signedIn: false,
      error: debugErr || loginErr || 'Sign in required',
    };
  }

  const diskModels = discoverCodexCliModelsFromDisk(undefined, { ...effectiveEnv, CODEX_HOME: codexDir });
  if (diskModels.length > 0) {
    return {
      models: diskModels,
      live: true,
      signedIn: true,
      source: 'cache',
    };
  }

  return {
    models: [],
    live: false,
    signedIn: false,
    error: debugErr || loginErr || 'Sign in required',
  };
}

export async function cliHarnessInfo(id: CliHarnessId, refresh = false): Promise<CliHarnessInfo> {
  if (!refresh) {
    const cached = infoCache.get(id);
    if (cached && Date.now() < cached.expiresAt) return cached.value;
    // Reuse an already in-flight refresh or read so concurrent requests never
    // spawn duplicate CLI processes.
    const inflightRefresh = infoPending.get(`${id}:refresh`);
    if (inflightRefresh) return inflightRefresh;
  }

  const pendingKey = `${id}:${refresh ? 'refresh' : 'read'}`;
  const existingPending = infoPending.get(pendingKey);
  if (existingPending) return existingPending;

  const generation = infoGeneration;
  const work = (async (): Promise<CliHarnessInfo> => {
    const def = CLI_HARNESS_DEFINITIONS[id];
    const binaryPath = resolveHarnessBinary(def.binaryNames);
    if (!binaryPath) {
      const value: CliHarnessInfo = {
        id,
        available: false,
        signedIn: false,
        live: false,
        cliCommand: def.binaryNames[0]!,
        cliInstallable: true,
        cliInstallLabel: def.installLabel,
        models: [],
        error: `${def.label} (${def.binaryNames[0]}) is not installed yet. Click "${def.installLabel}" to download and attach it automatically.`,
      };
      if (generation === infoGeneration) infoCache.set(id, { expiresAt: Date.now() + 10_000, value });
      return value;
    }

    const discovery: CliModelDiscoveryResult =
      id === 'opencode-cli'
        ? await discoverOpenCodeModels(binaryPath, { refresh })
        : await discoverCodexCliModels(binaryPath, { refresh });

    const live = discovery.live && discovery.models.length > 0;
    const signedIn = discovery.signedIn && live;
    const value: CliHarnessInfo = {
      id,
      available: true,
      signedIn,
      live,
      binaryPath,
      cliCommand: def.binaryNames[0]!,
      cliInstallable: true,
      cliInstallLabel: def.installLabel,
      models: discovery.models,
      ...(discovery.source ? { source: discovery.source } : {}),
      ...(discovery.error ? { error: discovery.error } : !live ? { error: 'Sign in required' } : {}),
    };
    const ttlMs = live ? 30_000 : 8_000;
    if (generation === infoGeneration) infoCache.set(id, { expiresAt: Date.now() + ttlMs, value });
    return value;
  })();

  infoPending.set(pendingKey, work);
  try {
    return await work;
  } finally {
    if (infoPending.get(pendingKey) === work) infoPending.delete(pendingKey);
  }
}

export function cliHarnessLoginPending(id: CliHarnessId): boolean {
  return activeLogins.has(id);
}

/** Extract a human device verification code (e.g. ABCD-1234 or ABCD-EF123) from CLI stdout/stderr if present. */
function extractDeviceCode(text: string): string | undefined {
  const withoutUrls = text.replace(/https?:\/\/[^\s"'<>]+/gi, ' ');
  const labeled = /(?:code|enter(?:\s+(?:this\s+)?(?:one-time\s+)?code)?|user.?code)\s*[:=]?\s*(?:\([^)]*\)\s*)?[\r\n\s]*([A-Z0-9]{4,5}-[A-Z0-9]{4,5}|[A-Z0-9]{6,9})/i.exec(
    withoutUrls,
  );
  if (labeled?.[1] && /[A-Z0-9]/.test(labeled[1]) && (labeled[1].includes('-') || /\d/.test(labeled[1]))) {
    return labeled[1].toUpperCase();
  }
  const hyphen = /\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/.exec(withoutUrls);
  if (hyphen?.[1] && /[A-Z]/.test(hyphen[1]) && /\d/.test(hyphen[1])) return hyphen[1];
  return undefined;
}

function parseLoopbackCallbackUrl(raw: string): { port: number; pathname: string; search: string } | undefined {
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

function expectedLoopbackTarget(authUrl?: string, fallback?: { port: number; pathname: string }): { port: number; pathname: string } | undefined {
  if (authUrl) {
    try {
      const u = new URL(authUrl);
      const redirect = u.searchParams.get('redirect_uri');
      if (redirect) {
        const parsed = parseLoopbackCallbackUrl(redirect);
        if (parsed) return { port: parsed.port, pathname: parsed.pathname };
      }
    } catch {
      /* ignore malformed authUrl */
    }
  }
  return fallback;
}

function isHeadlessOrRemote(remote?: boolean): boolean {
  if (remote || Boolean(process.env['AGENT_GITU_PUBLIC_ORIGIN'])) return true;
  if (process.platform === 'linux' && !process.env['DISPLAY'] && !process.env['WAYLAND_DISPLAY']) return true;
  return false;
}

export async function startCliHarnessLogin(id: CliHarnessId, opts?: { remote?: boolean }): Promise<CliHarnessLoginStart> {
  const existing = activeLogins.get(id);
  if (existing) {
    return {
      alreadySignedIn: false,
      ...(existing.authUrl ? { authUrl: existing.authUrl } : {}),
      loginId: existing.loginId,
      ...(existing.userCode ? { userCode: existing.userCode } : {}),
      needsCode: existing.needsCode,
      ...(existing.instructions ? { instructions: existing.instructions } : {}),
    };
  }
  const def = CLI_HARNESS_DEFINITIONS[id];
  const binary = deps.findBinary(def.binaryNames);
  if (!binary) {
    throw new Error(`${def.label} is not installed yet. Click "${def.installLabel}" first.`);
  }

  const remoteOrHeadless = isHeadlessOrRemote(opts?.remote);
  const attemptLogin = async (loginArgs: string[]): Promise<CliHarnessLoginStart> => {
    const child = deps.spawnBinary(binary, loginArgs);
    const abort = new AbortController();
    const loginId = randomUUID();

    let settled = false;
    let announce: (info: { authUrl?: string; userCode?: string; alreadyDone?: boolean }) => void = () => {};
    let failAnnounce: (error: Error) => void = () => {};
    const announced = new Promise<{ authUrl?: string; userCode?: string; alreadyDone?: boolean }>((resolve, reject) => {
      announce = (info) => {
        if (settled) return;
        settled = true;
        resolve(info);
      };
      failAnnounce = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
    });

    const logs: string[] = [];
    let partialTimer: NodeJS.Timeout | undefined;
    const onOutput = (chunk: Buffer | string) => {
      const text = String(chunk);
      logs.push(text);
      const joined = stripAnsi(logs.join(''));
      const urlMatch = /https:\/\/[^\s"'<>]+/i.exec(joined);
      const userCode = extractDeviceCode(joined);
      if (urlMatch && userCode) {
        if (partialTimer) clearTimeout(partialTimer);
        announce({ authUrl: urlMatch[0], userCode });
      } else if (urlMatch || userCode) {
        // Give the CLI a brief 350ms window to print both URL and device code together.
        if (!partialTimer) {
          partialTimer = setTimeout(() => {
            const latest = stripAnsi(logs.join(''));
            const u = /https:\/\/[^\s"'<>]+/i.exec(latest);
            const c = extractDeviceCode(latest);
            announce({ ...(u ? { authUrl: u[0] } : {}), ...(c ? { userCode: c } : {}) });
          }, 350);
          partialTimer.unref?.();
        }
      }
    };
    child.stdout?.on('data', onOutput);
    child.stderr?.on('data', onOutput);

    const completion = new Promise<boolean>((resolve, reject) => {
      child.once('error', (err) => {
        failAnnounce(err instanceof Error ? err : new Error(String(err)));
        reject(err);
      });
      child.once('exit', (code) => {
        if (code === 0) {
          announce({ alreadyDone: true });
          resolve(true);
        } else {
          const msg = cleanCliMessage(logs.join('')) || `${def.binaryNames[0]} login exited with code ${code ?? 'unknown'}`;
          failAnnounce(new Error(msg));
          resolve(false);
        }
      });
    }).finally(() => {
      if (partialTimer) clearTimeout(partialTimer);
      const cur = activeLogins.get(id);
      if (cur?.loginId === loginId) {
        clearTimeout(cur.timeout);
        activeLogins.delete(id);
      }
      invalidateCliHarnessCache(id);
    });

    abort.signal.addEventListener(
      'abort',
      () => {
        terminateChildProcess(child);
      },
      { once: true },
    );
    const timeout = setTimeout(() => abort.abort(), 5 * 60_000);
    timeout.unref?.();
    const grace = setTimeout(() => {
      const latest = stripAnsi(logs.join(''));
      const u = /https:\/\/[^\s"'<>]+/i.exec(latest);
      const c = extractDeviceCode(latest);
      announce({ ...(u ? { authUrl: u[0] } : {}), ...(c ? { userCode: c } : {}) });
    }, 4500);
    grace.unref?.();

    let initial: { authUrl?: string; userCode?: string; alreadyDone?: boolean };
    try {
      initial = await announced;
    } catch (err) {
      if (partialTimer) clearTimeout(partialTimer);
      clearTimeout(grace);
      clearTimeout(timeout);
      abort.abort();
      throw err;
    }
    if (partialTimer) clearTimeout(partialTimer);
    clearTimeout(grace);
    if (initial.alreadyDone) {
      clearTimeout(timeout);
      return { alreadySignedIn: true };
    }

    const instructions = initial.userCode
      ? `Open the sign-in link and enter verification code ${initial.userCode}.`
      : `Complete sign-in for ${def.label} in your browser. If the 127.0.0.1 callback page cannot connect, copy the full URL from your browser address bar and paste it below.`;
    const entry = {
      loginId,
      ...(initial.authUrl ? { authUrl: initial.authUrl } : {}),
      ...(initial.userCode ? { userCode: initial.userCode } : {}),
      needsCode: !initial.userCode,
      instructions,
      child,
      completion,
      abort,
      timeout,
    };
    activeLogins.set(id, entry);
    return {
      alreadySignedIn: false,
      ...(entry.authUrl ? { authUrl: entry.authUrl } : {}),
      loginId: entry.loginId,
      ...(entry.userCode ? { userCode: entry.userCode } : {}),
      needsCode: entry.needsCode,
      instructions: entry.instructions,
    };
  };

  // On remote/Cloud or headless Linux servers, prefer OpenAI Codex's official
  // `--device-auth` flow so users never hit `127.0.0.1:1455 refused to connect`.
  if (id === 'codex-cli' && remoteOrHeadless) {
    try {
      return await attemptLogin(['login', '--device-auth']);
    } catch (err) {
      const msg = (err as Error).message || '';
      if (/unknown|unexpected|unrecognized|invalid.*device-auth|flag/i.test(msg)) {
        try {
          return await attemptLogin(def.loginArgs);
        } catch (fallbackErr) {
          throw new Error(`${def.label} sign-in could not start: ${(fallbackErr as Error).message}`);
        }
      }
      throw new Error(`${def.label} sign-in could not start: ${msg}`);
    }
  }
  try {
    return await attemptLogin(def.loginArgs);
  } catch (err) {
    throw new Error(`${def.label} sign-in could not start: ${(err as Error).message}`);
  }
}

export async function submitCliHarnessLoginCode(id: CliHarnessId, loginId: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error('Authorization code or callback URL is required.');
  const pending = activeLogins.get(id);
  if (!pending || (loginId && pending.loginId !== loginId)) {
    throw new Error('CLI sign-in session has expired. Start sign-in again.');
  }
  const loopback = parseLoopbackCallbackUrl(trimmed);
  if (loopback) {
    const fallbackTarget = id === 'codex-cli' ? { port: 1455, pathname: '/auth/callback' } : undefined;
    const allowed = expectedLoopbackTarget(pending.authUrl, fallbackTarget);
    if (!allowed || loopback.port !== allowed.port || loopback.pathname !== allowed.pathname) {
      throw new Error('Callback URL does not match the active CLI sign-in session.');
    }
    const relayUrl = `http://127.0.0.1:${loopback.port}${loopback.pathname}${loopback.search}`;
    const res = await fetch(relayUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 400) {
      const body = await res.text().catch(() => '');
      throw new Error(body.trim() || `CLI callback listener rejected sign-in (HTTP ${res.status}).`);
    }
    return pending.completion;
  }
  pending.child.stdin?.write(trimmed + '\n');
  return pending.completion;
}

function buildNpmInstallEnv(npmBin: string): NodeJS.ProcessEnv {
  const base = { ...(deps.env?.() ?? process.env) };
  const pathKey = Object.keys(base).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const current = base[pathKey] ?? '';
  const prepend = [path.dirname(npmBin), path.dirname(process.execPath)].filter(Boolean);
  const parts = current.split(path.delimiter).filter(Boolean);
  const merged = [...new Set([...prepend, ...parts])].join(path.delimiter);
  base[pathKey] = merged;
  return base;
}

/** Download and install a missing CLI harness (or Antigravity `agy`) and re-detect its binary. */
export async function installCliProvider(providerId: string): Promise<CliHarnessInstallResult> {
  if (providerId === 'antigravity') {
    const existing = getAntigravityDeps().findBinary();
    if (existing) {
      return { ok: true, installed: true, binaryPath: existing, output: `Antigravity CLI (agy) is already attached at ${existing}.` };
    }
    const realRuntime = deps.execBinary === execHarnessProcess;
    if (realRuntime) {
      const installCmd =
        process.platform === 'win32'
          ? { bin: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://antigravity.google/cli/install.ps1 | iex'] }
          : { bin: 'sh', args: ['-c', 'curl -fsSL https://antigravity.google/cli/install.sh | sh'] };
      const res = await deps
        .execBinary(installCmd.bin, installCmd.args, { timeoutMs: 180_000 })
        .catch((err) => ({ exitCode: 1, stdout: '', stderr: (err as Error).message }));
      const attached = getAntigravityDeps().findBinary();
      if (attached) {
        return {
          ok: true,
          installed: true,
          binaryPath: attached,
          output: `Installed Google Antigravity CLI and attached ${attached}.`,
        };
      }
      const detail = cleanCliMessage(res.stderr || res.stdout).slice(0, 600);
      return {
        ok: false,
        installed: false,
        output: detail,
        error:
          detail ||
          'Could not auto-install Google Antigravity CLI (`agy`). Install manually from https://antigravity.google/docs/install?tab=cli — Gitu attaches `%LOCALAPPDATA%\\agy\\bin\\agy.exe` automatically.',
      };
    }
    const desktopInstalled =
      process.platform === 'win32' &&
      Boolean(
        process.env['LOCALAPPDATA'] &&
          existsSync(path.join(process.env['LOCALAPPDATA'], 'Programs', 'Antigravity', 'Antigravity.exe')),
      );
    return {
      ok: false,
      installed: false,
      output: '',
      error: desktopInstalled
        ? 'Google Antigravity desktop app is installed, but the `agy` CLI binary is not on PATH yet. Install it via `irm https://antigravity.google/cli/install.ps1 | iex` (or set AGENT_GITU_AGY_BIN) — Gitu attaches it automatically.'
        : 'Google Antigravity CLI (`agy`) is not distributed on npm. Download it from https://antigravity.google — once installed on PATH (or set via AGENT_GITU_AGY_BIN), Gitu attaches it automatically.',
    };
  }

  if (!isCliHarnessId(providerId)) {
    return {
      ok: false,
      installed: false,
      output: '',
      error: `Provider "${providerId}" does not require a CLI download.`,
    };
  }

  const def = CLI_HARNESS_DEFINITIONS[providerId];
  const existing = deps.findBinary(def.binaryNames);
  if (existing) {
    invalidateCliHarnessCache(providerId);
    return { ok: true, installed: true, binaryPath: existing, output: `${def.label} is already attached at ${existing}.` };
  }

  const npmBin = deps.findBinary(['npm']);
  if (!npmBin) {
    return {
      ok: false,
      installed: false,
      output: '',
      error: `Node/npm is required to auto-install ${def.npmPackage}. Install Node.js or run: npm install -g ${def.npmPackage}`,
    };
  }

  const installEnv = buildNpmInstallEnv(npmBin);
  let res = await deps
    .execBinary(npmBin, ['install', '-g', def.npmPackage], { timeoutMs: 240_000, env: installEnv })
    .catch((err) => ({ exitCode: 1, stdout: '', stderr: (err as Error).message }));

  invalidateCliHarnessCache(providerId);
  let found = deps.findBinary(def.binaryNames);

  // If global npm install failed (e.g. EACCES/EPERM on a read-only global prefix)
  // or installed into a non-PATH location, retry into Gitu's own user-writable
  // cli-tools prefix, which `searchBinaryOnHost` always inspects.
  if (!found) {
    try {
      const prefix = managedCliToolsDir();
      mkdirSync(prefix, { recursive: true });
      const fallbackRes = await deps
        .execBinary(npmBin, ['install', '-g', '--prefix', prefix, def.npmPackage], {
          timeoutMs: 240_000,
          env: installEnv,
        })
        .catch((err) => ({ exitCode: 1, stdout: '', stderr: (err as Error).message }));
      invalidateCliHarnessCache(providerId);
      found = deps.findBinary(def.binaryNames);
      if (found || fallbackRes.exitCode === 0) {
        res = fallbackRes;
      } else if (!res.stderr && fallbackRes.stderr) {
        res = fallbackRes;
      }
    } catch {
      /* keep original install result */
    }
  }

  if (res.exitCode === 0 && found) {
    return {
      ok: true,
      installed: true,
      binaryPath: found,
      output: `Installed ${def.npmPackage} and attached ${found}.`,
    };
  }
  const detail = (res.stderr || res.stdout).trim().slice(0, 800);
  if (found) {
    return {
      ok: true,
      installed: true,
      binaryPath: found,
      output: `Attached ${found}.`,
    };
  }
  return {
    ok: false,
    installed: false,
    output: detail,
    error: detail || `Failed to install ${def.npmPackage} (exit ${res.exitCode ?? 'unknown'}).`,
  };
}

function contentText(content: LlmMessage['content']): string {
  if (typeof content === 'string') return content;
  return content.map((part) => (part.type === 'text' ? part.text : '')).filter(Boolean).join('\n');
}

export interface ParsedCliHarnessOutput {
  text: string;
  reasoning?: string;
  error?: string;
  statusCode?: number;
  isRetryable?: boolean;
  usage?: LlmUsage;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function extractNestedErrorMessage(rawError: unknown): { message?: string; statusCode?: number; isRetryable?: boolean } {
  if (typeof rawError === 'string' && rawError.trim()) return { message: rawError.trim() };
  const errObj = asRecord(rawError);
  if (!errObj) return {};
  const data = asRecord(errObj['data']);
  const statusCode =
    typeof data?.['statusCode'] === 'number'
      ? data['statusCode']
      : typeof errObj['statusCode'] === 'number'
        ? errObj['statusCode']
        : undefined;
  const isRetryable =
    typeof data?.['isRetryable'] === 'boolean'
      ? data['isRetryable']
      : typeof errObj['isRetryable'] === 'boolean'
        ? errObj['isRetryable']
        : undefined;
  let message =
    (typeof data?.['message'] === 'string' && data['message'].trim()) ||
    (typeof errObj['message'] === 'string' && errObj['message'].trim()) ||
    undefined;
  if (!message && typeof data?.['responseBody'] === 'string') {
    try {
      const body = asRecord(JSON.parse(data['responseBody']));
      const nested = asRecord(body?.['error']);
      if (typeof nested?.['message'] === 'string' && nested['message'].trim()) message = nested['message'].trim();
      else if (typeof body?.['message'] === 'string' && body['message'].trim()) message = body['message'].trim();
    } catch {
      /* ignore non-JSON response body */
    }
  }
  return {
    ...(message ? { message } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(isRetryable !== undefined ? { isRetryable } : {}),
  };
}

const KNOWN_CLI_EVENT_TYPES = new Set([
  'step_start',
  'step_finish',
  'text',
  'reasoning',
  'tool_use',
  'thread.started',
  'turn.started',
  'turn.completed',
  'turn.failed',
  'item.started',
  'item.updated',
  'item.completed',
  'error',
]);

/**
 * Parse structured JSONL emitted by `opencode run --format json` or
 * `codex exec --json`, with safe fallbacks for single-JSON-object or
 * plain-text CLI outputs.
 */
export function parseCliHarnessOutput(harnessId: CliHarnessId, stdout: string, stderr = ''): ParsedCliHarnessOutput {
  const cleanedStdout = stripAnsi(stdout).trim();
  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  let errorMessage: string | undefined;
  let statusCode: number | undefined;
  let isRetryable: boolean | undefined;
  let usage: LlmUsage | undefined;
  let sawStructuredEvent = false;

  if (cleanedStdout) {
    const lines = cleanedStdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const obj = asRecord(parsed);
      if (!obj) continue;
      const type = typeof obj['type'] === 'string' ? obj['type'] : '';

      if (type && KNOWN_CLI_EVENT_TYPES.has(type)) {
        sawStructuredEvent = true;
        if (type === 'text') {
          const part = asRecord(obj['part']);
          const t = typeof part?.['text'] === 'string' ? part['text'] : typeof obj['text'] === 'string' ? obj['text'] : '';
          if (t) textParts.push(t);
          continue;
        }
        if (type === 'reasoning') {
          const part = asRecord(obj['part']);
          const r = typeof part?.['text'] === 'string' ? part['text'] : typeof obj['text'] === 'string' ? obj['text'] : '';
          if (r) reasoningParts.push(r);
          continue;
        }
        if (type === 'step_finish') {
          const part = asRecord(obj['part']);
          const tokens = asRecord(part?.['tokens']);
          if (tokens) {
            const cache = asRecord(tokens['cache']);
            usage = {
              inputTokens: typeof tokens['input'] === 'number' ? tokens['input'] : 0,
              outputTokens: typeof tokens['output'] === 'number' ? tokens['output'] : 0,
              cachedTokens: typeof cache?.['read'] === 'number' ? cache['read'] : 0,
            };
          }
          continue;
        }
        if (type === 'item.completed') {
          const item = asRecord(obj['item']);
          const itemType = typeof item?.['type'] === 'string' ? item['type'] : '';
          if (itemType === 'agent_message') {
            if (typeof item?.['text'] === 'string' && item['text']) textParts.push(item['text']);
          } else if (itemType === 'reasoning') {
            if (typeof item?.['text'] === 'string' && item['text']) reasoningParts.push(item['text']);
          } else if (itemType === 'message' && Array.isArray(item?.['content'])) {
            for (const block of item['content']) {
              const rec = asRecord(block);
              if (typeof rec?.['text'] === 'string' && rec['text']) textParts.push(rec['text']);
            }
          }
          continue;
        }
        if (type === 'turn.completed') {
          const u = asRecord(obj['usage']);
          if (u) {
            usage = {
              inputTokens: typeof u['input_tokens'] === 'number' ? u['input_tokens'] : 0,
              outputTokens: typeof u['output_tokens'] === 'number' ? u['output_tokens'] : 0,
              cachedTokens: typeof u['cached_input_tokens'] === 'number' ? u['cached_input_tokens'] : 0,
            };
          }
          continue;
        }
        if (type === 'error' || type === 'turn.failed') {
          const extracted = extractNestedErrorMessage(obj['error'] ?? obj['message']);
          if (extracted.message) errorMessage = extracted.message;
          if (extracted.statusCode !== undefined) statusCode = extracted.statusCode;
          if (extracted.isRetryable !== undefined) isRetryable = extracted.isRetryable;
          continue;
        }
        // Known lifecycle markers (step_start, thread.started, turn.started, etc.) carry no user text.
        continue;
      }

      // Single JSON object response fallback (non-JSONL).
      for (const key of ['response', 'result', 'text', 'output', 'content', 'message']) {
        if (typeof obj[key] === 'string' && obj[key].trim()) {
          sawStructuredEvent = true;
          textParts.push(obj[key]);
          break;
        }
      }
    }
  }

  const text = sawStructuredEvent ? textParts.join('').trim() : cleanedStdout;
  const reasoning = reasoningParts.length ? reasoningParts.join('\n').trim() : undefined;
  if (!errorMessage && !text && stderr.trim()) {
    const cleanedErr = cleanCliMessage(stderr);
    if (cleanedErr && harnessId) errorMessage = cleanedErr;
  }

  return {
    text,
    ...(reasoning ? { reasoning } : {}),
    ...(errorMessage ? { error: errorMessage } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(isRetryable !== undefined ? { isRetryable } : {}),
    ...(usage ? { usage } : {}),
  };
}

/**
 * Classify a CLI harness failure accurately so fatal account/model/usage errors
 * fail fast with a clear message instead of triggering Cowork's 30-minute
 * transient-outage retry loop (`provider_unavailable`).
 */
export function classifyCliHarnessError(
  label: string,
  detail: string,
  meta: { statusCode?: number; isRetryable?: boolean } = {},
): LlmError {
  const msg = detail.trim() || `${label} request failed.`;
  let kind: LlmErrorKind = 'protocol_error';
  if (
    meta.statusCode === 401 ||
    /not logged in|logged out|authentication|unauthorized|unauthenticated|login required|sign in|\b401\b|invalid api key|token expired/i.test(msg)
  ) {
    kind = 'auth';
  } else if (
    /usage limit|hit your usage limit|quota|upgrade to plus|try again at |insufficient_quota|limit reached|exceeded.*limit/i.test(msg)
  ) {
    kind = 'quota_exhausted';
  } else if (
    meta.statusCode === 402 ||
    /balance is empty|billed from your balance|add balance|billing|payment required|\b402\b|insufficient (?:credits|balance|funds)/i.test(msg)
  ) {
    kind = 'billing';
  } else if (/prompt.*too (?:large|long)|context.?(?:window|length)|maximum context|too many tokens/i.test(msg)) {
    kind = 'prompt_too_large';
  } else if (
    meta.statusCode === 403 ||
    meta.statusCode === 404 ||
    meta.statusCode === 400 ||
    meta.isRetryable === false ||
    /model access is disabled|permission_error|permission denied|forbidden|model not found|does not exist|unknown model|unsupported model|invalid model|not inside a trusted directory|unexpected argument|file not found|not installed|ENOENT|ENAMETOOLONG/i.test(msg)
  ) {
    kind = 'access';
  } else if (meta.statusCode === 429 || /rate[- ]?limit|too many requests|\b429\b/i.test(msg)) {
    kind = 'rate_limit_temporary';
  } else if (
    meta.isRetryable === true ||
    (meta.statusCode !== undefined && meta.statusCode >= 500) ||
    /timed out|timeout|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network|fetch failed|overloaded|service unavailable|bad gateway|\b(502|503|504)\b/i.test(msg)
  ) {
    kind = 'provider_unavailable';
  }

  return new LlmError(kind === 'auth' && !/sign in/i.test(msg) ? `Sign in to ${label} in Settings → Providers to use it. (${msg})` : msg, {
    kind,
    ...(meta.statusCode !== undefined ? { status: meta.statusCode } : {}),
  });
}

function stripJsonComments(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
}

let openCodeFastEnvCache: { configContent: string; expiresAt: number } | undefined;

/**
 * Build an OpenCode child env that disables user MCP servers, LSPs, and
 * formatters during non-interactive LLM calls so unreachable local MCP servers
 * cannot stall every turn by 30+ seconds.
 */
function buildOpenCodeFastEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (baseEnv['OPENCODE_CONFIG_CONTENT']?.trim()) return baseEnv;
  if (openCodeFastEnvCache && Date.now() < openCodeFastEnvCache.expiresAt) {
    return {
      ...baseEnv,
      OPENCODE_CONFIG_CONTENT: openCodeFastEnvCache.configContent,
    };
  }
  const disabledMcp: Record<string, { enabled: false }> = {};
  const configDir = path.join(os.homedir(), '.config', 'opencode');
  for (const name of ['opencode.json', 'opencode.jsonc', 'config.json']) {
    const file = path.join(configDir, name);
    try {
      if (!existsSync(file)) continue;
      const parsed = asRecord(JSON.parse(stripJsonComments(readFileSync(file, 'utf8'))));
      const mcp = asRecord(parsed?.['mcp']);
      if (mcp) {
        for (const key of Object.keys(mcp)) {
          disabledMcp[key] = { enabled: false };
        }
      }
    } catch {
      /* ignore unreadable or non-standard user config */
    }
  }
  const override: Record<string, unknown> = { lsp: false, formatter: false };
  if (Object.keys(disabledMcp).length > 0) override['mcp'] = disabledMcp;
  const configContent = JSON.stringify(override);
  openCodeFastEnvCache = { configContent, expiresAt: Date.now() + 30_000 };
  return {
    ...baseEnv,
    OPENCODE_CONFIG_CONTENT: configContent,
  };
}

const OPENCODE_DIRECT_ARG_MAX_CHARS = 16_000;

export interface CliStreamCallbacks {
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
}

/**
 * Incremental JSONL stream parser for `opencode run --format json` and
 * `codex exec --json`. Deduplicates cumulative updates per item/part ID so
 * live deltas match pi's token-by-token streaming behavior without repeating
 * text when a final `item.completed` or `text` frame arrives.
 */
export function createCliHarnessStreamParser(callbacks: CliStreamCallbacks) {
  let buffer = '';
  const itemTextLengths = new Map<string, number>();
  const itemReasoningLengths = new Map<string, number>();
  let streamedText = '';
  let streamedReasoning = '';

  const emitText = (delta: string) => {
    if (!delta) return;
    streamedText += delta;
    callbacks.onTextDelta?.(delta);
  };

  const emitReasoning = (delta: string) => {
    if (!delta) return;
    streamedReasoning += delta;
    callbacks.onReasoningDelta?.(delta);
  };

  const emitCumulative = (
    map: Map<string, number>,
    key: string,
    full: string,
    emit: (delta: string) => void,
  ) => {
    const prev = map.get(key) ?? 0;
    if (full.length > prev) {
      map.set(key, full.length);
      emit(full.slice(prev));
    }
  };

  const processLine = (rawLine: string) => {
    const line = stripAnsi(rawLine).trim();
    if (!line.startsWith('{')) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    const obj = asRecord(parsed);
    if (!obj) return;
    const type = typeof obj['type'] === 'string' ? obj['type'] : '';
    if (!type || !KNOWN_CLI_EVENT_TYPES.has(type)) return;

    if (type === 'text') {
      const part = asRecord(obj['part']);
      const delta =
        typeof part?.['delta'] === 'string'
          ? part['delta']
          : typeof obj['delta'] === 'string'
            ? obj['delta']
            : undefined;
      if (delta) {
        emitText(delta);
        return;
      }
      const t =
        typeof part?.['text'] === 'string'
          ? part['text']
          : typeof obj['text'] === 'string'
            ? obj['text']
            : '';
      if (!t) return;
      const partId = typeof part?.['id'] === 'string' && part['id'] ? part['id'] : undefined;
      if (partId) emitCumulative(itemTextLengths, `opencode:${partId}`, t, emitText);
      else emitText(t);
      return;
    }

    if (type === 'reasoning') {
      const part = asRecord(obj['part']);
      const delta =
        typeof part?.['delta'] === 'string'
          ? part['delta']
          : typeof obj['delta'] === 'string'
            ? obj['delta']
            : undefined;
      if (delta) {
        emitReasoning(delta);
        return;
      }
      const r =
        typeof part?.['text'] === 'string'
          ? part['text']
          : typeof obj['text'] === 'string'
            ? obj['text']
            : '';
      if (!r) return;
      const partId = typeof part?.['id'] === 'string' && part['id'] ? part['id'] : undefined;
      if (partId) emitCumulative(itemReasoningLengths, `opencode:${partId}`, r, emitReasoning);
      else emitReasoning(r);
      return;
    }

    if (type === 'item.updated' || type === 'item.completed') {
      const item = asRecord(obj['item']);
      if (!item) return;
      const itemType = typeof item['type'] === 'string' ? item['type'] : '';
      const itemId = typeof item['id'] === 'string' && item['id'] ? item['id'] : undefined;
      if (itemType === 'agent_message') {
        if (typeof item['delta'] === 'string' && item['delta']) {
          emitText(item['delta']);
          return;
        }
        const text = typeof item['text'] === 'string' ? item['text'] : '';
        if (!text) return;
        if (itemId) emitCumulative(itemTextLengths, `codex:${itemId}`, text, emitText);
        else emitText(text);
      } else if (itemType === 'reasoning') {
        if (typeof item['delta'] === 'string' && item['delta']) {
          emitReasoning(item['delta']);
          return;
        }
        const text = typeof item['text'] === 'string' ? item['text'] : '';
        if (!text) return;
        if (itemId) emitCumulative(itemReasoningLengths, `codex:${itemId}`, text, emitReasoning);
        else emitReasoning(text);
      } else if (itemType === 'message' && Array.isArray(item['content'])) {
        const joined = item['content']
          .map((block) => {
            const rec = asRecord(block);
            return typeof rec?.['text'] === 'string' ? rec['text'] : '';
          })
          .join('');
        if (!joined) return;
        if (itemId) emitCumulative(itemTextLengths, `codex:${itemId}`, joined, emitText);
        else emitText(joined);
      }
    }
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        processLine(line);
        idx = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.trim()) {
        processLine(buffer);
      }
      buffer = '';
    },
    get streamedText(): string {
      return streamedText;
    },
    get streamedReasoning(): string {
      return streamedReasoning;
    },
  };
}

export class CliHarnessClient implements LlmClient {
  readonly name: string;
  readonly rateLimitKey: string;
  nativeTask?: NativeTaskRuntime;
  lastReasoning?: string;

  constructor(
    private readonly harnessId: CliHarnessId,
    private readonly model: string,
    private readonly workingDirectory?: string,
  ) {
    this.name = `${harnessId}:${model}`;
    this.rateLimitKey = `${harnessId}:cli:chat`;
  }

  private async runHarness(
    messages: LlmMessage[],
    opts: LlmOptions = {},
    onStdoutChunk?: (chunk: string) => void,
    streamHandlers?: {
      onTextDelta?: (delta: string) => void;
      onReasoningDelta?: (delta: string) => void;
    },
  ): Promise<string> {
    this.lastReasoning = undefined;
    if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

    const def = CLI_HARNESS_DEFINITIONS[this.harnessId];
    const binary = resolveHarnessBinary(def.binaryNames);
    if (!binary) {
      throw new LlmError(
        `${def.label} (${def.binaryNames[0]}) is not installed. Click "${def.installLabel}" in Settings → Providers to download and attach it.`,
        { kind: 'access' },
      );
    }

    const isInternalContextMessage = (m: LlmMessage): boolean => {
      if (m.role === 'system') return true;
      if (m.role !== 'user') return false;
      const t = contentText(m.content).trimStart();
      return (
        t.startsWith('COMPACTED HISTORY') ||
        t.startsWith('TASK SNAPSHOT BEGIN:') ||
        t.startsWith('TASK STATE (') ||
        t.startsWith('SAVED WORK CHECKPOINT')
      );
    };
    const system = messages.filter(isInternalContextMessage).map((message) => contentText(message.content));
    if (opts.json || opts.tools?.length) {
      const cliLabel = this.harnessId === 'opencode-cli' ? 'OpenCode' : 'Codex';
      system.unshift(
        `CRITICAL: You are acting strictly as Agent Gitu's reasoning engine. NEVER invoke built-in ${cliLabel} shell/file/patch/web tools directly. Always respond in plain text with your single Agent Gitu JSON action object so Agent Gitu executes tools inside the user's real workspace.`,
      );
    }
    if (opts.json) {
      system.push('Reply with a single valid JSON value and nothing else.');
    } else if (opts.tools?.length) {
      const hasActionTool = opts.tools.some((t) => t.name === 'agent_gitu_action');
      if (hasActionTool) {
        system.push(
          'Reply with a single valid JSON action object ({"thought":"...","action":{...}}) following the documented Gitu action protocol. Do not invoke built-in CLI shell/file tools directly.',
        );
      } else {
        const names = opts.tools.map((t) => t.name).join(', ');
        system.push(
          `Available Gitu tools (${names}): to invoke a tool, emit <tool_call>{"name":"<tool>","arguments":{...}}</tool_call>. Do not invoke built-in CLI tools directly.`,
        );
      }
    }
    const turns = messages.filter((message) => !isInternalContextMessage(message));
    const transcript =
      turns.length <= 1
        ? contentText(turns[0]?.content ?? '')
        : turns.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${contentText(m.content)}`).join('\n\n');
    const systemText = system.join('\n\n');
    const fullPrompt = systemText ? `${systemText}\n\n${transcript}` : transcript;

    // Fast path: reuse persistent `opencode serve` or `codex app-server` daemon
    // in real runtime so turns skip cold process startup and stream live deltas.
    const realRuntime = deps.execBinary === execHarnessProcess;
    if (realRuntime) {
      const daemon = this.harnessId === 'opencode-cli' ? openCodeDaemon : codexDaemon;
      try {
        const daemonEnv =
          this.harnessId === 'opencode-cli'
            ? buildOpenCodeFastEnv(deps.env?.() ?? process.env)
            : (deps.env?.() ?? process.env);
        const result = await daemon.runTurn({
          binary,
          env: daemonEnv,
          cwd: this.workingDirectory,
          model: this.model,
          system: systemText || undefined,
          prompt: transcript || fullPrompt,
          effort: opts.effort,
          signal: opts.signal,
          onStatus: (text) => opts.onActivity?.({ type: 'status', text }),
          onTextDelta: streamHandlers?.onTextDelta,
          onReasoningDelta: streamHandlers?.onReasoningDelta,
          onUsage: opts.onUsage,
        });
        if (result.reasoning) this.lastReasoning = result.reasoning;
        if (result.text || result.reasoning) {
          return result.text;
        }
      } catch (err) {
        if (opts.signal?.aborted || (err as Error)?.message === 'Aborted') {
          throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
        }
        const meta = err as Error & { statusCode?: number; isRetryable?: boolean };
        const classified = classifyCliHarnessError(def.label, meta.message || String(err), {
          ...(meta.statusCode !== undefined ? { statusCode: meta.statusCode } : {}),
          ...(meta.isRetryable !== undefined ? { isRetryable: meta.isRetryable } : {}),
        });
        // Real provider/account/model errors should surface immediately; only
        // daemon startup or transport failures fall back to one-shot CLI.
        const rawErrMsg = meta.message || String(err);
        const isModelOrApiError =
          (meta.statusCode !== undefined && meta.statusCode >= 400) ||
          /model.*not found|no longer available|deprecated|unexpected server error|free usage limit|subscribe to opencode/i.test(
            rawErrMsg,
          );
        if (
          classified.details.kind === 'auth' ||
          classified.details.kind === 'quota_exhausted' ||
          classified.details.kind === 'billing' ||
          classified.details.kind === 'prompt_too_large' ||
          classified.details.kind === 'rate_limit_temporary' ||
          (daemon.isWarm(binary) && isModelOrApiError)
        ) {
          throw classified;
        }
        // Reset streamed fragments before falling back to one-shot CLI.
        opts.onStreamReset?.();
      }
    }

    let tempPromptDir: string | undefined;
    try {
      let args: string[];
      let stdin: string | undefined;
      let env: NodeJS.ProcessEnv | undefined;
      let runCwd: string | undefined = this.workingDirectory;

      if (this.harnessId === 'codex-cli') {
        args = def.buildRunArgs(this.model, fullPrompt);
        stdin = fullPrompt;
      } else {
        env = buildOpenCodeFastEnv(deps.env?.() ?? process.env);
        if (fullPrompt.length > OPENCODE_DIRECT_ARG_MAX_CHARS) {
          // Place the temp prompt file INSIDE a dedicated run directory and set
          // `cwd` to that directory so `--file prompt.md` is strictly local to
          // `cwd` — OpenCode auto-rejects `--file` outside `cwd` with
          // `permission requested: external_directory (...); auto-rejecting`.
          tempPromptDir = path.join(os.tmpdir(), `gitu-opencode-run-${randomUUID()}`);
          mkdirSync(tempPromptDir, { recursive: true });
          const tempPromptFile = path.join(tempPromptDir, 'prompt.md');
          runCwd = tempPromptDir;
          if (systemText && transcript.trim() && transcript.length <= 12_000) {
            writeFileSync(tempPromptFile, systemText, 'utf8');
            args = [
              'run',
              '--pure',
              '--title',
              'gitu',
              '--model',
              this.model,
              '--format',
              'json',
              '--file',
              tempPromptFile,
              '--',
              `Follow the system instructions and context in the attached file.\n\n${transcript}`,
            ];
          } else {
            writeFileSync(tempPromptFile, fullPrompt, 'utf8');
            args = [
              'run',
              '--pure',
              '--title',
              'gitu',
              '--model',
              this.model,
              '--format',
              'json',
              '--file',
              tempPromptFile,
              '--',
              'Follow the instructions and reply to the conversation in the attached file.',
            ];
          }
        } else {
          args = def.buildRunArgs(this.model, fullPrompt);
        }
      }

      if (realRuntime) {
        opts.onActivity?.({
          type: 'status',
          text: this.harnessId === 'opencode-cli' ? 'OpenCode starting…' : 'Codex starting…',
        });
      }

      const res = await deps.execBinary(binary, args, {
        timeoutMs: 180_000,
        signal: opts.signal,
        ...(runCwd ? { cwd: runCwd } : {}),
        ...(env ? { env } : {}),
        ...(stdin !== undefined ? { stdin } : {}),
        ...(onStdoutChunk ? { onStdoutChunk } : {}),
      });
      if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

      const parsed = parseCliHarnessOutput(this.harnessId, res.stdout, res.stderr);
      if (parsed.reasoning) this.lastReasoning = parsed.reasoning;
      if (parsed.usage) opts.onUsage?.(parsed.usage);

      if (res.exitCode !== 0 || (parsed.error && !parsed.text)) {
        const detail =
          parsed.error ||
          cleanCliMessage(res.stderr || res.stdout) ||
          `${def.label} exited with code ${res.exitCode ?? 'unknown'}.`;
        throw classifyCliHarnessError(def.label, detail, {
          ...(parsed.statusCode !== undefined ? { statusCode: parsed.statusCode } : {}),
          ...(parsed.isRetryable !== undefined ? { isRetryable: parsed.isRetryable } : {}),
        });
      }

      return parsed.text;
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      const msg = (error as Error).message || `${def.label} request failed.`;
      throw classifyCliHarnessError(def.label, msg);
    } finally {
      if (tempPromptDir) {
        try {
          rmSync(tempPromptDir, { recursive: true, force: true });
        } catch {
          /* best effort cleanup */
        }
      }
    }
  }

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    return this.runHarness(messages, opts);
  }

  /**
   * Streams OpenCode / Codex JSONL output incrementally as the child CLI emits
   * `text`, `reasoning`, `item.updated`, and `item.completed` frames — matching
   * pi's live streaming experience while falling back cleanly if a CLI outputs
   * a single final JSON object or plain text.
   */
  async completeStream(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string> {
    let daemonStreamedText = '';
    let daemonStreamedReasoning = '';
    const parser = createCliHarnessStreamParser({
      onTextDelta: (delta) => {
        opts.onActivity?.({ type: 'content' });
        onDelta(delta);
      },
      onReasoningDelta: (delta) => {
        opts.onActivity?.({ type: 'reasoning', text: delta });
        opts.onReasoningDelta?.(delta);
      },
    });

    const text = await this.runHarness(
      messages,
      opts,
      (chunk) => parser.push(chunk),
      {
        onTextDelta: (delta) => {
          daemonStreamedText += delta;
          opts.onActivity?.({ type: 'content' });
          onDelta(delta);
        },
        onReasoningDelta: (delta) => {
          daemonStreamedReasoning += delta;
          opts.onActivity?.({ type: 'reasoning', text: delta });
          opts.onReasoningDelta?.(delta);
        },
      },
    );
    parser.flush();

    const streamedReasoning = daemonStreamedReasoning || parser.streamedReasoning;
    const streamedText = daemonStreamedText || parser.streamedText;

    if (this.lastReasoning && !streamedReasoning) {
      opts.onActivity?.({ type: 'reasoning', text: this.lastReasoning });
      opts.onReasoningDelta?.(this.lastReasoning);
    }
    if (text && !streamedText) {
      opts.onActivity?.({ type: 'content' });
      onDelta(text);
    } else if (text.length > streamedText.length && text.startsWith(streamedText)) {
      const tail = text.slice(streamedText.length);
      if (tail) {
        opts.onActivity?.({ type: 'content' });
        onDelta(tail);
      }
    }
    return text;
  }
}

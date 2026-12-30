/**
 * External CLI harness providers (OpenCode CLI, Google Gemini CLI, Codex CLI,
 * Claude Code CLI) + 1-click CLI installation & attachment.
 *
 * Subscription providers that pi supports natively (ChatGPT Plus/Pro, Claude
 * Pro/Max, GitHub Copilot) do NOT require downloading any CLI. Harnesses that
 * execute through a local CLI binary can be auto-detected, downloaded/installed
 * via npm on demand, signed in (capturing any OAuth URL / device code), and
 * attached directly as an LLM provider.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LlmError, type LlmClient, type LlmDeltaHandler, type LlmMessage, type LlmOptions } from './llm.js';
import type { NativeTaskRuntime } from './native-task.js';
import { findAgyBinary } from './antigravity-subscription.js';
import { piModelRuntime } from './pi-chatgpt.js';

export type CliHarnessId = 'opencode-cli' | 'gemini-cli' | 'codex-cli' | 'claude-cli';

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
  defaultModel: string;
  models: CliHarnessModel[];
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
    defaultModel: 'opencode/claude-sonnet-4-5',
    models: [
      { id: 'opencode/claude-sonnet-4-5', displayName: 'Claude Sonnet 4.5 (OpenCode)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: true },
      { id: 'opencode/claude-opus-4-6', displayName: 'Claude Opus 4.6 (OpenCode)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
      { id: 'opencode/gpt-5.4', displayName: 'GPT-5.4 (OpenCode)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
      { id: 'opencode/gemini-3.6-flash', displayName: 'Gemini 3.6 Flash (OpenCode)', vision: true, effortLevels: ['low', 'medium', 'high'], isDefault: false },
      { id: 'opencode/deepseek-v4-pro', displayName: 'DeepSeek V4 Pro (OpenCode)', vision: false, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
    ],
    buildRunArgs: (model, prompt) => ['run', '--model', model, prompt],
  },
  'gemini-cli': {
    id: 'gemini-cli',
    label: 'Google Gemini CLI harness',
    binaryNames: ['gemini'],
    npmPackage: '@google/gemini-cli',
    installLabel: 'Install Gemini CLI',
    loginArgs: [],
    defaultModel: 'gemini-2.5-pro',
    models: [
      { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: true },
      { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash (CLI)', vision: true, effortLevels: ['low', 'medium', 'high'], isDefault: false },
      { id: 'gemini-3-pro', displayName: 'Gemini 3 Pro (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
    ],
    buildRunArgs: (model, prompt) => ['-p', prompt, '--model', model, '--output-format', 'json'],
  },
  'codex-cli': {
    id: 'codex-cli',
    label: 'OpenAI Codex CLI harness',
    binaryNames: ['codex'],
    npmPackage: '@openai/codex',
    installLabel: 'Install Codex CLI',
    loginArgs: ['login'],
    defaultModel: 'gpt-5.3-codex',
    models: [
      { id: 'gpt-5.3-codex', displayName: 'GPT-5.3 Codex (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: true },
      { id: 'gpt-5.2-codex', displayName: 'GPT-5.2 Codex (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
      { id: 'gpt-5.1-codex-max', displayName: 'GPT-5.1 Codex Max (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
    ],
    buildRunArgs: (model, prompt) => ['exec', '--model', model, prompt],
  },
  'claude-cli': {
    id: 'claude-cli',
    label: 'Claude Code CLI harness',
    binaryNames: ['claude'],
    npmPackage: '@anthropic-ai/claude-code',
    installLabel: 'Install Claude Code CLI',
    loginArgs: ['login'],
    defaultModel: 'claude-sonnet-4-5',
    models: [
      { id: 'claude-sonnet-4-5', displayName: 'Claude Sonnet 4.5 (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: true },
      { id: 'claude-opus-4-6', displayName: 'Claude Opus 4.6 (CLI)', vision: true, effortLevels: ['low', 'medium', 'high', 'max'], isDefault: false },
      { id: 'claude-haiku-4-5', displayName: 'Claude Haiku 4.5 (CLI)', vision: true, effortLevels: ['low', 'medium', 'high'], isDefault: false },
    ],
    buildRunArgs: (model, prompt) => ['-p', prompt, '--model', model, '--output-format', 'json'],
  },
};

export function isCliHarnessId(id: string): id is CliHarnessId {
  return id in CLI_HARNESS_DEFINITIONS;
}

export interface CliHarnessInfo {
  id: CliHarnessId;
  available: boolean;
  signedIn: boolean;
  binaryPath?: string;
  cliCommand: string;
  cliInstallable: boolean;
  cliInstallLabel: string;
  models: CliHarnessModel[];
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

interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface CliHarnessDeps {
  findBinary: (names: string[]) => string | undefined;
  execBinary: (binary: string, args: string[], opts?: { timeoutMs?: number; signal?: AbortSignal }) => Promise<ExecResult>;
  spawnBinary: (binary: string, args: string[]) => ChildProcess;
}

function searchBinaryOnHost(names: string[]): string | undefined {
  const expanded =
    process.platform === 'win32'
      ? names.flatMap((n) => [`${n}.cmd`, `${n}.exe`, `${n}.bat`, `${n}.ps1`, n])
      : names;
  const pathDirs = (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const extraDirs = [
    ...(process.platform === 'win32' && process.env['APPDATA'] ? [path.join(process.env['APPDATA'], 'npm')] : []),
    ...(process.platform === 'win32' && process.env['LOCALAPPDATA']
      ? [path.join(process.env['LOCALAPPDATA'], 'Programs'), path.join(process.env['LOCALAPPDATA'], 'Volta', 'bin')]
      : []),
    path.join(home, '.local', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.opencode', 'bin'),
    ...(process.platform !== 'win32' ? ['/usr/local/bin', '/opt/homebrew/bin'] : []),
  ];
  const seen = new Set<string>();
  for (const dir of [...pathDirs, ...extraDirs]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    for (const name of expanded) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

function spawnHarnessProcess(binary: string, args: string[]): ChildProcess {
  if (process.platform === 'win32' && /\.ps1$/i.test(binary)) {
    return spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', binary, ...args], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary)) {
    return spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/s', '/c', binary, ...args], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
  return spawn(binary, args, {
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function execHarnessProcess(
  binary: string,
  args: string[],
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ExecResult> {
  return await new Promise<ExecResult>((resolve, reject) => {
    const child = spawnHarnessProcess(binary, args);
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
        /* ignore */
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
          reject(new Error(`${path.basename(binary)} timed out after ${opts.timeoutMs}ms`));
        }
      }, opts.timeoutMs);
      timer.unref?.();
    }

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => stdout.push(chunk));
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

const defaultDeps: CliHarnessDeps = {
  findBinary: searchBinaryOnHost,
  execBinary: execHarnessProcess,
  spawnBinary: spawnHarnessProcess,
};
let deps: CliHarnessDeps = defaultDeps;

const infoCache = new Map<CliHarnessId, { expiresAt: number; value: CliHarnessInfo }>();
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
  for (const login of activeLogins.values()) login.abort.abort();
  activeLogins.clear();
}

export function invalidateCliHarnessCache(id?: CliHarnessId): void {
  if (id) infoCache.delete(id);
  else infoCache.clear();
}

function humanizeCliModelName(id: string): string {
  const leaf = id.includes('/') ? id.split('/').slice(1).join('/') : id;
  return leaf
    .replace(/[-_]+/g, ' ')
    .replace(/\b(gpt|glm|vl|ai|pro|max|mini|nano|lite|fast|flash|free|codex|opus|sonnet|haiku|fable|claude|gemini|deepseek|qwen|kimi|grok|llama|mistral|minimax|amazon|openai|anthropic|google)\b/gi, (m) => {
      const lc = m.toLowerCase();
      if (lc === 'gpt') return 'GPT';
      if (lc === 'glm') return 'GLM';
      if (lc === 'vl') return 'VL';
      if (lc === 'ai') return 'AI';
      if (lc === 'deepseek') return 'DeepSeek';
      if (lc === 'openai') return 'OpenAI';
      if (lc === 'minimax') return 'MiniMax';
      return lc.charAt(0).toUpperCase() + lc.slice(1);
    })
    .trim();
}

function parseOpenCodeModelsOutput(stdout: string): CliHarnessModel[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    if (!line || line.startsWith('#')) continue;
    const token = line.split(/\s+/)[0] ?? '';
    if (!/^[a-z0-9._-]+\/[a-z0-9._:/-]+$/i.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    ids.push(token);
  }
  if (!ids.length) return [];
  const defaultIdx = Math.max(
    0,
    ids.findIndex((id) => /claude-sonnet|gpt-5|gemini-2\.5-pro|gemini-3/i.test(id)),
  );
  return ids.map((id, idx) => ({
    id,
    displayName: humanizeCliModelName(id),
    vision: /claude|gpt-5|gpt-4|o3|o4|gemini|vision|vl|pixtral|qwen.*vl|kimi-k2\.5/i.test(id),
    effortLevels: ['low', 'medium', 'high', 'max'],
    isDefault: idx === defaultIdx,
  }));
}

async function discoverOpenCodeModels(binary: string): Promise<CliHarnessModel[]> {
  try {
    const res = await deps.execBinary(binary, ['models'], { timeoutMs: 12_000 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return CLI_HARNESS_DEFINITIONS['opencode-cli'].models;
    const parsed = parseOpenCodeModelsOutput(res.stdout);
    return parsed.length > 0 ? parsed : CLI_HARNESS_DEFINITIONS['opencode-cli'].models;
  } catch {
    return CLI_HARNESS_DEFINITIONS['opencode-cli'].models;
  }
}

export function discoverCodexCliModelsFromDisk(homeDir = os.homedir()): CliHarnessModel[] {
  const codexDir = path.join(homeDir, '.codex');
  const cachePath = path.join(codexDir, 'models_cache.json');
  const configPath = path.join(codexDir, 'config.toml');
  let configuredModel: string | undefined;
  try {
    if (existsSync(configPath)) {
      const toml = readFileSync(configPath, 'utf8');
      const m = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(toml);
      if (m?.[1]?.trim()) configuredModel = m[1].trim();
    }
  } catch {
    /* ignore config parse errors */
  }
  const models: CliHarnessModel[] = [];
  const seen = new Set<string>();
  try {
    if (existsSync(cachePath)) {
      const raw = JSON.parse(readFileSync(cachePath, 'utf8')) as {
        models?: Array<{
          slug?: string;
          id?: string;
          display_name?: string;
          name?: string;
          visibility?: string;
          context_window?: number;
          input_modalities?: string[];
          supported_reasoning_levels?: Array<{ effort?: string } | string>;
        }>;
      };
      for (const entry of raw.models ?? []) {
        const slug = String(entry.slug ?? entry.id ?? '').trim();
        if (!slug || seen.has(slug)) continue;
        if (entry.visibility === 'hide' || entry.visibility === 'hidden') continue;
        seen.add(slug);
        const levels = (entry.supported_reasoning_levels ?? [])
          .map((item) => (typeof item === 'string' ? item : String(item?.effort ?? '')).trim().toLowerCase())
          .filter((lv) => ['low', 'medium', 'high', 'max', 'xhigh'].includes(lv))
          .map((lv) => (lv === 'xhigh' ? 'max' : lv));
        const uniqueLevels = [...new Set(levels)];
        const modalities = (entry.input_modalities ?? []).map((m) => String(m).toLowerCase());
        const vision = modalities.length ? modalities.includes('image') : /gpt-|codex|o3|o4|vision/i.test(slug);
        models.push({
          id: slug,
          displayName: String(entry.display_name ?? entry.name ?? '').trim() || humanizeCliModelName(slug),
          vision,
          effortLevels: uniqueLevels.length ? uniqueLevels : ['low', 'medium', 'high', 'max'],
          isDefault: configuredModel ? slug === configuredModel : models.length === 0,
          ...(typeof entry.context_window === 'number' && entry.context_window > 0 ? { contextTokens: entry.context_window } : {}),
        });
      }
    }
  } catch {
    /* ignore cache errors */
  }
  if (configuredModel && !seen.has(configuredModel)) {
    models.unshift({
      id: configuredModel,
      displayName: humanizeCliModelName(configuredModel),
      vision: true,
      effortLevels: ['low', 'medium', 'high', 'max'],
      isDefault: true,
    });
  }
  if (models.length > 0 && !models.some((m) => m.isDefault)) {
    models[0]!.isDefault = true;
  }
  return models.length > 0 ? models : CLI_HARNESS_DEFINITIONS['codex-cli'].models;
}

async function discoverClaudeCliModels(homeDir = os.homedir()): Promise<CliHarnessModel[]> {
  const models: CliHarnessModel[] = [];
  const seen = new Set<string>();
  let configuredModel: string | undefined;
  for (const cfg of [path.join(homeDir, '.claude', 'settings.json'), path.join(homeDir, '.claude.json')]) {
    try {
      if (existsSync(cfg)) {
        const parsed = JSON.parse(readFileSync(cfg, 'utf8')) as { model?: string };
        if (typeof parsed.model === 'string' && parsed.model.trim()) {
          configuredModel = parsed.model.trim();
          break;
        }
      }
    } catch {
      /* ignore */
    }
  }
  try {
    const runtime = await piModelRuntime();
    const piModels = runtime.getModels?.('anthropic') ?? [];
    for (const m of piModels) {
      if (!m.id || seen.has(m.id)) continue;
      seen.add(m.id);
      models.push({
        id: m.id,
        displayName: m.name || humanizeCliModelName(m.id),
        vision: (m.input ?? ['text', 'image']).includes('image'),
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: configuredModel ? m.id === configuredModel : /claude-sonnet/i.test(m.id) && !models.some((x) => x.isDefault),
        ...(typeof m.contextWindow === 'number' && m.contextWindow > 0 ? { contextTokens: m.contextWindow } : {}),
      });
    }
  } catch {
    /* fall back to seeds */
  }
  for (const seed of CLI_HARNESS_DEFINITIONS['claude-cli'].models) {
    if (!seen.has(seed.id)) {
      seen.add(seed.id);
      models.push({ ...seed, isDefault: configuredModel ? seed.id === configuredModel : seed.isDefault && !models.some((x) => x.isDefault) });
    }
  }
  if (configuredModel && !seen.has(configuredModel)) {
    models.unshift({
      id: configuredModel,
      displayName: humanizeCliModelName(configuredModel),
      vision: true,
      effortLevels: ['low', 'medium', 'high', 'max'],
      isDefault: true,
    });
  }
  if (models.length > 0 && !models.some((m) => m.isDefault)) models[0]!.isDefault = true;
  return models;
}

async function discoverGeminiCliModels(homeDir = os.homedir()): Promise<CliHarnessModel[]> {
  const models: CliHarnessModel[] = [];
  const seen = new Set<string>();
  let configuredModel: string | undefined;
  try {
    const cfg = path.join(homeDir, '.gemini', 'settings.json');
    if (existsSync(cfg)) {
      const parsed = JSON.parse(readFileSync(cfg, 'utf8')) as { model?: string | { name?: string } };
      const raw = typeof parsed.model === 'string' ? parsed.model : parsed.model?.name;
      if (typeof raw === 'string' && raw.trim()) configuredModel = raw.trim();
    }
  } catch {
    /* ignore */
  }
  try {
    const runtime = await piModelRuntime();
    const piModels = runtime.getModels?.('google') ?? [];
    for (const m of piModels) {
      if (!m.id || !/^gemini-/i.test(m.id) || seen.has(m.id)) continue;
      seen.add(m.id);
      models.push({
        id: m.id,
        displayName: m.name || humanizeCliModelName(m.id),
        vision: (m.input ?? ['text', 'image']).includes('image'),
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: configuredModel ? m.id === configuredModel : /gemini-2\.5-pro|gemini-3/i.test(m.id) && !models.some((x) => x.isDefault),
        ...(typeof m.contextWindow === 'number' && m.contextWindow > 0 ? { contextTokens: m.contextWindow } : {}),
      });
    }
  } catch {
    /* fall back to seeds */
  }
  for (const seed of CLI_HARNESS_DEFINITIONS['gemini-cli'].models) {
    if (!seen.has(seed.id)) {
      seen.add(seed.id);
      models.push({ ...seed, isDefault: configuredModel ? seed.id === configuredModel : seed.isDefault && !models.some((x) => x.isDefault) });
    }
  }
  if (configuredModel && !seen.has(configuredModel)) {
    models.unshift({
      id: configuredModel,
      displayName: humanizeCliModelName(configuredModel),
      vision: true,
      effortLevels: ['low', 'medium', 'high', 'max'],
      isDefault: true,
    });
  }
  if (models.length > 0 && !models.some((m) => m.isDefault)) models[0]!.isDefault = true;
  return models;
}

export async function cliHarnessInfo(id: CliHarnessId, refresh = false): Promise<CliHarnessInfo> {
  const cached = infoCache.get(id);
  if (!refresh && cached && Date.now() < cached.expiresAt) return cached.value;

  const def = CLI_HARNESS_DEFINITIONS[id];
  const binaryPath = deps.findBinary(def.binaryNames);
  if (!binaryPath) {
    const value: CliHarnessInfo = {
      id,
      available: false,
      signedIn: false,
      cliCommand: def.binaryNames[0]!,
      cliInstallable: true,
      cliInstallLabel: def.installLabel,
      models: def.models,
      error: `${def.label} (${def.binaryNames[0]}) is not installed yet. Click "${def.installLabel}" to download and attach it automatically.`,
    };
    infoCache.set(id, { expiresAt: Date.now() + 10_000, value });
    return value;
  }

  const models =
    id === 'opencode-cli'
      ? await discoverOpenCodeModels(binaryPath)
      : id === 'codex-cli'
        ? discoverCodexCliModelsFromDisk()
        : id === 'claude-cli'
          ? await discoverClaudeCliModels()
          : id === 'gemini-cli'
            ? await discoverGeminiCliModels()
            : def.models;
  const value: CliHarnessInfo = {
    id,
    available: true,
    signedIn: true,
    binaryPath,
    cliCommand: def.binaryNames[0]!,
    cliInstallable: true,
    cliInstallLabel: def.installLabel,
    models,
  };
  infoCache.set(id, { expiresAt: Date.now() + 30_000, value });
  return value;
}

export function cliHarnessLoginPending(id: CliHarnessId): boolean {
  return activeLogins.has(id);
}

/** Extract a human device verification code (e.g. ABCD-1234) from CLI stdout/stderr if present. */
function extractDeviceCode(text: string): string | undefined {
  const labeled = /(?:code|enter(?:\s+code)?|user.?code)\s*[:=]\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,5}|[A-Z0-9]{6,9})/i.exec(text);
  if (labeled?.[1]) return labeled[1].toUpperCase();
  const hyphen = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(text);
  return hyphen?.[1];
}

export async function startCliHarnessLogin(id: CliHarnessId): Promise<CliHarnessLoginStart> {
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
  const child = deps.spawnBinary(binary, def.loginArgs);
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
  const onOutput = (chunk: Buffer | string) => {
    const text = String(chunk);
    logs.push(text);
    const joined = logs.join('');
    const urlMatch = /https:\/\/[^\s"'<>]+/i.exec(joined);
    const userCode = extractDeviceCode(joined);
    if (urlMatch || userCode) {
      announce({ ...(urlMatch ? { authUrl: urlMatch[0] } : {}), ...(userCode ? { userCode } : {}) });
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
        const msg = logs.join('').trim() || `${def.binaryNames[0]} login exited with code ${code ?? 'unknown'}`;
        failAnnounce(new Error(msg));
        resolve(false);
      }
    });
  }).finally(() => {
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
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    },
    { once: true },
  );
  const timeout = setTimeout(() => abort.abort(), 5 * 60_000);
  timeout.unref?.();
  const grace = setTimeout(() => announce({}), 1800);
  grace.unref?.();

  let initial: { authUrl?: string; userCode?: string; alreadyDone?: boolean };
  try {
    initial = await announced;
  } catch (err) {
    clearTimeout(grace);
    clearTimeout(timeout);
    abort.abort();
    throw new Error(`${def.label} sign-in could not start: ${(err as Error).message}`);
  }
  clearTimeout(grace);
  if (initial.alreadyDone) {
    clearTimeout(timeout);
    return { alreadySignedIn: true };
  }

  const instructions = initial.userCode
    ? `Open the sign-in link and enter verification code ${initial.userCode}.`
    : `Complete sign-in for ${def.label} in your browser, or paste the authorization code below if requested.`;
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
}

export async function submitCliHarnessLoginCode(id: CliHarnessId, loginId: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error('Authorization code is required.');
  const pending = activeLogins.get(id);
  if (!pending || (loginId && pending.loginId !== loginId)) {
    throw new Error('CLI sign-in session has expired. Start sign-in again.');
  }
  pending.child.stdin?.write(trimmed + '\n');
  return pending.completion;
}

/** Download and install a missing CLI harness (or Antigravity `agy`) and re-detect its binary. */
export async function installCliProvider(providerId: string): Promise<CliHarnessInstallResult> {
  if (providerId === 'antigravity') {
    const existing = findAgyBinary();
    if (existing) {
      return { ok: true, installed: true, binaryPath: existing, output: `Antigravity CLI (agy) is already attached at ${existing}.` };
    }
    const npmBin = deps.findBinary(['npm']);
    if (!npmBin) {
      return {
        ok: false,
        installed: false,
        output: '',
        error: 'npm is not on PATH. Install Google Antigravity CLI (agy) from https://antigravity.google and retry.',
      };
    }
    const res = await deps.execBinary(npmBin, ['install', '-g', '@google/antigravity'], { timeoutMs: 180_000 }).catch((e) => ({
      exitCode: 1,
      stdout: '',
      stderr: (e as Error).message,
    }));
    const found = findAgyBinary();
    if (found) {
      return { ok: true, installed: true, binaryPath: found, output: `Installed and attached agy at ${found}.` };
    }
    return {
      ok: false,
      installed: false,
      output: (res.stdout || res.stderr).trim().slice(0, 600),
      error:
        'Could not install agy via npm. Download the Google Antigravity app/CLI from https://antigravity.google — once installed, Gitu attaches it automatically.',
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

  const res = await deps
    .execBinary(npmBin, ['install', '-g', def.npmPackage], { timeoutMs: 240_000 })
    .catch((err) => ({ exitCode: 1, stdout: '', stderr: (err as Error).message }));

  invalidateCliHarnessCache(providerId);
  const found = deps.findBinary(def.binaryNames);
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

function extractCliResponse(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    for (const key of ['response', 'result', 'text', 'output', 'content', 'message']) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) return parsed[key];
    }
  } catch {
    // Plain-text or NDJSON fallback
  }
  return trimmed;
}

export class CliHarnessClient implements LlmClient {
  readonly name: string;
  readonly rateLimitKey: string;
  nativeTask?: NativeTaskRuntime;
  lastReasoning?: string;

  constructor(
    private readonly harnessId: CliHarnessId,
    private readonly model: string,
  ) {
    this.name = `${harnessId}:${model}`;
    this.rateLimitKey = `${harnessId}:cli:chat`;
  }

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    this.lastReasoning = undefined;
    if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

    const def = CLI_HARNESS_DEFINITIONS[this.harnessId];
    const binary = deps.findBinary(def.binaryNames);
    if (!binary) {
      throw new LlmError(`${def.label} (${def.binaryNames[0]}) is not installed. Click "${def.installLabel}" in Settings → Providers to download and attach it.`, {
        kind: 'provider_unavailable',
      });
    }

    const system = messages.filter((message) => message.role === 'system').map((message) => contentText(message.content));
    if (opts.json) system.push('Reply with a single valid JSON value and nothing else.');
    const turns = messages.filter((message) => message.role !== 'system');
    const transcript =
      turns.length <= 1
        ? contentText(turns[0]?.content ?? '')
        : turns.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${contentText(m.content)}`).join('\n\n');
    const fullPrompt = system.length ? `${system.join('\n\n')}\n\n${transcript}` : transcript;

    try {
      const args = def.buildRunArgs(this.model, fullPrompt);
      const res = await deps.execBinary(binary, args, { timeoutMs: 180_000, signal: opts.signal });
      if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      if (res.exitCode !== 0) {
        const detail = (res.stderr || res.stdout).trim();
        if (/not logged in|authentication|unauthorized|login required|401/i.test(detail)) {
          throw new LlmError(`Sign in to ${def.label} in Settings → Providers to use it.`, { kind: 'auth' });
        }
        throw new LlmError(detail || `${def.label} exited with code ${res.exitCode ?? 'unknown'}.`, {
          kind: 'provider_unavailable',
        });
      }
      return extractCliResponse(res.stdout);
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      throw new LlmError((error as Error).message || `${def.label} request failed.`, {
        kind: 'provider_unavailable',
      });
    }
  }

  async completeStream(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string> {
    const text = await this.complete(messages, opts);
    if (text) {
      opts.onActivity?.({ type: 'content' });
      onDelta(text);
    }
    return text;
  }
}

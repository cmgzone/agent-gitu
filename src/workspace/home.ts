import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readJson, sweepStaleTempFiles, writeJson } from '../util.js';

/** Primary Agent Gitu home layout. The on-disk layout remains stable so an
 * upgrade never strands existing projects, ledgers, or settings. */
export interface GituHome {
  root: string;
  projects: string;
  workspace: string;
  sessions: string;
  settings: string;
  cache: string;
}

export function homeEnvOverride(): string | undefined {
  return process.env['AGENT_GITU_HOME'] ?? process.env['HERMES_HOME_DIR'];
}

export function gituHomeRoot(): string {
  return homeEnvOverride() ?? path.join(os.homedir(), 'AgentGitu');
}

function mergeLegacyInto(root: string, legacy: string): void {
  for (const sub of ['Projects', 'Workspace', 'Settings', 'Cache']) {
    try {
      cpSync(path.join(legacy, sub), path.join(root, sub), { recursive: true, force: false });
    } catch {
      /* best effort */
    }
  }
  const destDb = path.join(root, 'Sessions', 'hermes.db');
  const oldDb = path.join(legacy, 'Sessions', 'hermes.db');
  try {
    if (!existsSync(destDb) && existsSync(oldDb)) {
      cpSync(oldDb, destDb);
    } else if (existsSync(destDb) && existsSync(oldDb)) {
      const d = new DatabaseSync(destDb);
      d.exec(`ATTACH DATABASE '${oldDb.replace(/'/g, "''")}' AS old`);
      d.exec(`INSERT OR IGNORE INTO main.sessions SELECT * FROM old.sessions`);
      d.exec(`INSERT OR IGNORE INTO main.events SELECT * FROM old.events`);
      d.exec(`DETACH DATABASE old`);
      healPaths(d, legacy, root);
      d.close();
    } else if (existsSync(destDb)) {
      const d = new DatabaseSync(destDb);
      healPaths(d, legacy, root);
      d.close();
    }
  } catch {
    /* best effort */
  }
}

function healPaths(d: DatabaseSync, legacy: string, root: string): void {
  // Match BOTH separators so a legacy Windows path recorded on one machine can
  // be healed when the store moves to another OS. LIKE wildcards in the path
  // (_ and %) must be escaped, or "C:\Users\jane_doe" would also match
  // "janeXdoe"-style unrelated directories.
  const esc = legacy.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const forward = `${esc}/%`;
  const back = `${esc}\\%`;
  for (const pattern of [forward, back]) {
    d.prepare(
      `UPDATE sessions SET projectPath = ? || substr(projectPath, ?) WHERE projectPath LIKE ? ESCAPE '\\'`,
    ).run(root, legacy.length + 1, pattern);
  }
}

const ensuredHomes = new Map<string, GituHome>();

export function ensureGituHome(): GituHome {
  const initialRoot = path.resolve(gituHomeRoot());
  const cached = ensuredHomes.get(initialRoot);
  if (cached && existsSync(path.join(cached.workspace, 'package.json'))) {
    return cached;
  }
  let root = gituHomeRoot();
  if (!homeEnvOverride()) {
    const legacies = [path.join(os.homedir(), 'Hermes'), process.env['HERMES_HOME']].filter(
      (c): c is string => Boolean(c && path.resolve(c) !== path.resolve(root)),
    );
    if (!existsSync(root)) {
      const first = legacies.find((c) => existsSync(c));
      if (first) {
        try {
          renameSync(first, root);
          const db = path.join(root, 'Sessions', 'hermes.db');
          if (existsSync(db)) {
            const d = new DatabaseSync(db);
            healPaths(d, first, root);
            d.close();
          }
        } catch {
          root = first;
        }
      }
    }
    for (const legacy of legacies) {
      if (existsSync(legacy) && path.resolve(legacy) !== path.resolve(root)) {
        mergeLegacyInto(root, legacy);
        try {
          renameSync(legacy, `${legacy}.migrated`);
        } catch {
          /* leave it */
        }
      }
    }
  }
  const home: GituHome = {
    root,
    projects: path.join(root, 'Projects'),
    workspace: path.join(root, 'Workspace'),
    sessions: path.join(root, 'Sessions'),
    settings: path.join(root, 'Settings'),
    cache: path.join(root, 'Cache'),
  };
  for (const dir of [home.root, home.projects, home.workspace, home.sessions, home.settings, home.cache]) {
    mkdirSync(dir, { recursive: true });
  }
  // Reclaim temporaries abandoned by a writer killed mid-publish. They are
  // never overwritten (each carries a pid/epoch suffix), so without this sweep
  // they accumulate in the settings directory forever.
  for (const dir of [home.settings, home.sessions, home.cache]) {
    const removed = sweepStaleTempFiles(dir);
    if (removed) console.error(`[hermes] removed ${removed} abandoned temporary file(s) from ${dir}`);
  }
  const marker = path.join(home.workspace, 'package.json');
  const fresh = !existsSync(marker);
  const existing = fresh ? undefined : readJson<Record<string, unknown>>(marker);
  let migrated = false;
  const pkg = existing
    ? (() => {
        if (existing['name'] === 'hermes-workspace') {
          existing['name'] = 'agent-gitu-workspace';
          existing['description'] = 'Default Agent Gitu scratch project';
          migrated = true;
        }
        return existing;
      })()
    : { name: 'agent-gitu-workspace', version: '0.1.0', private: true, description: 'Default Agent Gitu scratch project', scripts: { test: 'node --version' } };
  if (fresh || migrated) {
    // Hardened writer: this file is the project guard's detection marker, so a
    // torn write here silently disables project detection for the workspace.
    writeJson(marker, pkg);
  }
  ensuredHomes.set(initialRoot, home);
  ensuredHomes.set(path.resolve(home.root), home);
  return home;
}

export interface WorkspaceSettings {
  /** Owner-selected coding approval mode, shared by desktop, mobile and Cowork. */
  codingAccess?: 'ask' | 'full';
  projectsPath?: string;
  /** Ordered model fallbacks as 'provider::model' entries, tried top-down when
   *  a run fails on billing (HTTP 401 / no credits). User-configured — never
   *  hardcoded. */
  fallbackModels?: string[];
  /** Optional fast/cheap auxiliary model dedicated to context compaction
   *  summarization (falls back to the active model automatically if unset or
   *  unavailable). Can also be set via AGENT_GITU_COMPACTION_MODEL=provider/model. */
  compactionModel?: { provider: string; model: string };
  /** User-owned OpenAI-compatible endpoints. Credentials stay in keys.json under keyEnvVar. */
  customProviders?: CustomProviderProfile[];
  /**
   * Persistent autonomy for coding runs. `persistent` (default true) means a
   * run recovers from provider/protocol noise and keeps working; `maxCostUsd`
   * is the only spend ceiling, and it is off unless the user sets one.
   */
  autonomy?: { persistent?: boolean; maxCostUsd?: number };
  /** Proactive cowork learning loop. `mode` picks when coworkers learn:
   *  'reactive' = reflect after each completed turn (the original behavior),
   *  'proactive' = reflect only during the scheduled review wake,
   *  'off' = no cowork learning. consolidate (default on) is a safe curation
   *  sweep; review/reviewEvery remain as raw overrides for the API.
   *  skillApproval stages every cowork skill write for user review instead of
   *  applying it directly.
   *  teaching.captureKeys additionally records the literal characters typed
   *  during a Teacher Mode demonstration. Off by default: a password typed into
   *  the desktop would otherwise be written to disk and sent to the model. */
  coworkLearning?: { mode?: 'reactive' | 'proactive' | 'off'; consolidate?: boolean; review?: boolean; reviewEvery?: string; skillApproval?: boolean; teaching?: { captureKeys?: boolean } };
  /** Native laptop screen & cursor control preferences. */
  hostDesktop?: HostDesktopSettings;
  /** Maximum attachment/upload size in bytes, or null for Unlimited. */
  maxFileBytes?: number | null;
  /** User-defined project marker filenames or basename globs for future stacks/tools. */
  customProjectMarkers?: CustomProjectMarkerRule[];
  /** Existing local folders explicitly added as Coding projects outside `projectsDir()`. */
  registeredProjects?: RegisteredProjectEntry[];
}

export interface RegisteredProjectEntry {
  path: string;
  name?: string;
  /** Linked Local PC peer id when the folder lives on the user's laptop. */
  peerId?: string;
  deviceName?: string;
}

export interface CustomProjectMarkerRule {
  /** Exact filename/directory name (e.g. "flake.nix") or simple basename glob (e.g. "*.myproj", "project.*"). */
  marker: string;
  /** Optional tech stack labels attributed when this marker matches. */
  stack?: string[];
  /** Optional top-level ignore directory names added to `ProjectLock.ignorePaths`. */
  ignorePaths?: string[];
  /** Optional default commands for this marker when package.json scripts are absent. */
  testCommand?: string;
  buildCommand?: string;
  lintCommand?: string;
  typecheckCommand?: string;
}

export interface HostDesktopSettings {
  enabled?: boolean;
  autoOpenLiveBar?: boolean;
  mouseYield?: boolean;
}

export interface CustomProviderProfile {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  keyEnvVar: string;
  models?: string[];
  /** `auto` starts with native function tools and safely downgrades per run. */
  toolMode?: 'auto' | 'native' | 'structured_text' | 'text';
}

function settingsFile(): string {
  return path.join(ensureGituHome().settings, 'settings.json');
}

function sanitizeFallbackModels(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const entry = raw.trim();
    if (!entry || !/^[\w.-]+::[\w.\-/]+$/.test(entry)) continue;
    if (seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

function safeCustomBaseUrl(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    const localhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localhost)) return undefined;
    return url.toString().replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

function sanitizeSingleSegmentNames(value: unknown, maxLen = 64): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const item = raw.trim().slice(0, maxLen);
    if (!item || item === '.' || item === '..' || item.includes('/') || item.includes('\\') || item.includes('\0')) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeCommandField(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, 240);
  return trimmed || undefined;
}

export function sanitizeCustomProjectMarkers(value: unknown): CustomProjectMarkerRule[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: CustomProjectMarkerRule[] = [];
  for (const raw of value) {
    const src = typeof raw === 'string'
      ? { marker: raw }
      : raw && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : undefined;
    if (!src) continue;
    const marker = typeof src['marker'] === 'string' ? src['marker'].trim().slice(0, 80) : '';
    if (!marker || marker === '.' || marker === '..' || marker.includes('/') || marker.includes('\\') || marker.includes('\0')) {
      continue;
    }
    // Reject overly broad all-wildcard patterns that would match every folder.
    if (marker === '*' || marker === '*.*') continue;
    const key = marker.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const stack = Array.isArray(src['stack'])
      ? src['stack']
          .map((item) => (typeof item === 'string' ? item.trim().toLowerCase().slice(0, 48) : ''))
          .filter(Boolean)
          .filter((item, index, all) => all.indexOf(item) === index)
      : undefined;
    const ignorePaths = sanitizeSingleSegmentNames(src['ignorePaths']);
    const testCommand = sanitizeCommandField(src['testCommand']);
    const buildCommand = sanitizeCommandField(src['buildCommand']);
    const lintCommand = sanitizeCommandField(src['lintCommand']);
    const typecheckCommand = sanitizeCommandField(src['typecheckCommand']);
    out.push({
      marker,
      ...(stack?.length ? { stack } : {}),
      ...(ignorePaths?.length ? { ignorePaths } : {}),
      ...(testCommand ? { testCommand } : {}),
      ...(buildCommand ? { buildCommand } : {}),
      ...(lintCommand ? { lintCommand } : {}),
      ...(typecheckCommand ? { typecheckCommand } : {}),
    });
  }
  return out;
}

export function sanitizeCustomProviders(value: unknown): CustomProviderProfile[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: CustomProviderProfile[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const src = raw as Record<string, unknown>;
    const id = String(src['id'] ?? '').trim().toLowerCase();
    const label = String(src['label'] ?? '').trim();
    const baseUrl = safeCustomBaseUrl(String(src['baseUrl'] ?? ''));
    const defaultModel = String(src['defaultModel'] ?? '').trim();
    const keyEnvVar = String(src['keyEnvVar'] ?? '').trim().toUpperCase();
    if (!/^custom-[a-z0-9-]+$/.test(id) || seen.has(id) || !label || !baseUrl || !defaultModel || !/^HERMES_CUSTOM_[A-Z0-9_]+$/.test(keyEnvVar)) continue;
    const models = Array.isArray(src['models'])
      ? src['models'].map((model) => String(model).trim()).filter(Boolean).filter((model, index, all) => all.indexOf(model) === index)
      : undefined;
    const toolMode = src['toolMode'] === 'native' || src['toolMode'] === 'structured_text' || src['toolMode'] === 'text' || src['toolMode'] === 'auto'
      ? src['toolMode']
      : 'auto';
    seen.add(id);
    out.push({ id, label, baseUrl, defaultModel, keyEnvVar, ...(models?.length ? { models } : {}), toolMode });
  }
  return out;
}

function sanitizeAutonomy(value: unknown): WorkspaceSettings['autonomy'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const src = value as Record<string, unknown>;
  const out: NonNullable<WorkspaceSettings['autonomy']> = {};
  if (typeof src['persistent'] === 'boolean') out.persistent = src['persistent'];
  const ceiling = Number(src['maxCostUsd']);
  if (Number.isFinite(ceiling) && ceiling > 0) out.maxCostUsd = Math.round(ceiling * 100) / 100;
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeCoworkLearning(value: unknown): WorkspaceSettings['coworkLearning'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const src = value as Record<string, unknown>;
  const out: NonNullable<WorkspaceSettings['coworkLearning']> = {};
  if (src['mode'] === 'reactive' || src['mode'] === 'proactive' || src['mode'] === 'off') out.mode = src['mode'];
  if (typeof src['skillApproval'] === 'boolean') out.skillApproval = src['skillApproval'];
  if (typeof src['consolidate'] === 'boolean') out.consolidate = src['consolidate'];
  if (typeof src['review'] === 'boolean') out.review = src['review'];
  if (typeof src['reviewEvery'] === 'string' && src['reviewEvery'].trim()) out.reviewEvery = src['reviewEvery'].trim().slice(0, 16);
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeHostDesktop(value: unknown): HostDesktopSettings | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const src = value as Record<string, unknown>;
  const out: HostDesktopSettings = {};
  if (typeof src['enabled'] === 'boolean') out.enabled = src['enabled'];
  if (typeof src['autoOpenLiveBar'] === 'boolean') out.autoOpenLiveBar = src['autoOpenLiveBar'];
  if (typeof src['mouseYield'] === 'boolean') out.mouseYield = src['mouseYield'];
  return Object.keys(out).length > 0 ? out : undefined;
}

export function resolveHostDesktopSettings(value?: HostDesktopSettings): Required<HostDesktopSettings> {
  return {
    enabled: value?.enabled !== false,
    autoOpenLiveBar: value?.autoOpenLiveBar !== false,
    mouseYield: value?.mouseYield !== false,
  };
}

export function loadWorkspaceSettings(): WorkspaceSettings {
  const data = readJson<Record<string, unknown>>(settingsFile()) ?? {};
  const projectsPath = typeof data['projectsPath'] === 'string' && data['projectsPath'] ? String(data['projectsPath']) : undefined;
  const fallbackModels = sanitizeFallbackModels(data['fallbackModels']);
  const customProviders = sanitizeCustomProviders(data['customProviders']);
  const customProjectMarkers = sanitizeCustomProjectMarkers(data['customProjectMarkers']);
  const coworkLearning = sanitizeCoworkLearning(data['coworkLearning']);
  const autonomy = sanitizeAutonomy(data['autonomy']);
  const hostDesktop = sanitizeHostDesktop(data['hostDesktop']);
  const registeredProjects = sanitizeRegisteredProjects(data['registeredProjects']);
  const maxFileBytes =
    data['maxFileBytes'] === null
      ? null
      : typeof data['maxFileBytes'] === 'number' && Number.isSafeInteger(data['maxFileBytes']) && data['maxFileBytes'] >= 1
        ? data['maxFileBytes']
        : undefined;
  return {
    projectsPath,
    ...(data['codingAccess'] === 'ask' || data['codingAccess'] === 'full' ? { codingAccess: data['codingAccess'] } : {}),
    ...(fallbackModels ? { fallbackModels } : {}),
    ...(customProviders ? { customProviders } : {}),
    ...(customProjectMarkers?.length ? { customProjectMarkers } : {}),
    ...(coworkLearning ? { coworkLearning } : {}),
    ...(autonomy ? { autonomy } : {}),
    ...(hostDesktop ? { hostDesktop } : {}),
    ...(registeredProjects?.length ? { registeredProjects } : {}),
    ...(maxFileBytes !== undefined ? { maxFileBytes } : {}),
  };
}

/** Windows drive/UNC paths are absolute even when this server runs on Linux. */
export function isForeignAbsolutePath(value: string): boolean {
  const raw = String(value ?? '');
  return /^[a-zA-Z]:[\\/]/.test(raw) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(raw);
}

function isDriveRootAnyPlatform(value: string): boolean {
  const raw = String(value ?? '').trim();
  if (/^[a-zA-Z]:[\\/]?$/.test(raw)) return true;
  if (raw === '/' || raw === '\\') return true;
  return isDriveRoot(raw);
}

function isAbsoluteAnyPlatform(value: string): boolean {
  const raw = String(value ?? '').trim();
  return path.isAbsolute(raw) || isForeignAbsolutePath(raw);
}

function cleanLocalPcPath(value: string): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsoluteAnyPlatform(trimmed)) return '';
  let cleaned = trimmed;
  while (cleaned.length > 1 && /[\\/]$/.test(cleaned) && !/^[a-zA-Z]:[\\/]$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

function projectPathKey(p: string): string {
  const raw = String(p ?? '').trim();
  if (!raw) return '';
  if (isForeignAbsolutePath(raw)) {
    return raw.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }
  const normalized = path.resolve(raw).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function sanitizeRegisteredProjects(value: unknown): RegisteredProjectEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: RegisteredProjectEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const rawPath = typeof raw['path'] === 'string' ? raw['path'].trim() : '';
    if (!rawPath || rawPath.includes('\0') || isDriveRootAnyPlatform(rawPath)) continue;
    const rawPeerId = typeof raw['peerId'] === 'string' ? raw['peerId'].replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 120) : '';
    let resolved: string;
    if (rawPeerId) {
      resolved = cleanLocalPcPath(rawPath);
      if (!resolved) continue;
    } else {
      if (!path.isAbsolute(rawPath)) continue;
      resolved = path.resolve(rawPath);
    }
    const key = projectPathKey(resolved);
    if (seen.has(key)) continue;
    seen.add(key);
    const rawName = typeof raw['name'] === 'string' ? raw['name'].replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 120) : '';
    const rawDevice = typeof raw['deviceName'] === 'string' ? raw['deviceName'].replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 64) : '';
    out.push({
      path: resolved,
      ...(rawName ? { name: rawName } : {}),
      ...(rawPeerId ? { peerId: rawPeerId } : {}),
      ...(rawPeerId && rawDevice ? { deviceName: rawDevice } : {}),
    });
    if (out.length >= 200) break;
  }
  return out.length > 0 ? out : undefined;
}

export function updateWorkspaceSettings(patch: Partial<WorkspaceSettings>): WorkspaceSettings {
  const merged: WorkspaceSettings = { ...loadWorkspaceSettings() };
  if ('codingAccess' in patch) {
    if (patch.codingAccess !== 'ask' && patch.codingAccess !== 'full') throw Error('Choose ask or full coding access.');
    merged.codingAccess = patch.codingAccess;
  }
  if ('projectsPath' in patch) merged.projectsPath = patch.projectsPath;
  if ('fallbackModels' in patch) {
    const fallback = sanitizeFallbackModels(patch.fallbackModels ?? []);
    if (fallback && fallback.length > 0) merged.fallbackModels = fallback;
    else delete merged.fallbackModels;
  }
  if ('customProviders' in patch) {
    const providers = sanitizeCustomProviders(patch.customProviders ?? []);
    if (providers && providers.length > 0) merged.customProviders = providers;
    else delete merged.customProviders;
  }
  if ('customProjectMarkers' in patch) {
    const markers = sanitizeCustomProjectMarkers(patch.customProjectMarkers ?? []);
    if (markers && markers.length > 0) merged.customProjectMarkers = markers;
    else delete merged.customProjectMarkers;
  }
  if ('coworkLearning' in patch) {
    const learning = sanitizeCoworkLearning(patch.coworkLearning);
    if (learning) merged.coworkLearning = learning;
    else delete merged.coworkLearning;
  }
  if ('autonomy' in patch) {
    const autonomy = sanitizeAutonomy(patch.autonomy);
    if (autonomy) merged.autonomy = autonomy;
    else delete merged.autonomy;
  }
  if ('hostDesktop' in patch) {
    const hostDesktop = sanitizeHostDesktop(patch.hostDesktop);
    if (hostDesktop) merged.hostDesktop = hostDesktop;
    else delete merged.hostDesktop;
  }
  if ('registeredProjects' in patch) {
    const registeredProjects = sanitizeRegisteredProjects(patch.registeredProjects ?? []);
    if (registeredProjects && registeredProjects.length > 0) merged.registeredProjects = registeredProjects;
    else delete merged.registeredProjects;
  }
  if ('maxFileBytes' in patch) {
    if (patch.maxFileBytes === undefined) delete merged.maxFileBytes;
    else merged.maxFileBytes = fileLimit(patch.maxFileBytes);
  }
  saveWorkspaceSettings(merged);
  return merged;
}

export function saveWorkspaceSettings(settings: WorkspaceSettings): void {
  writeJson(settingsFile(), settings);
}

export function fileLimit(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error('Choose Unlimited or a positive file size in bytes.');
  }
  return value;
}

export function workspaceFileLimit(): number | null {
  return loadWorkspaceSettings().maxFileBytes ?? null;
}

export function setWorkspaceFileLimit(value: unknown): number | null {
  const limit = fileLimit(value);
  updateWorkspaceSettings({ maxFileBytes: limit });
  return limit;
}

export function isDriveRoot(p: string): boolean {
  const resolved = path.resolve(p);
  return resolved === path.parse(resolved).root;
}

export function projectsDir(): string {
  const custom = loadWorkspaceSettings().projectsPath;
  if (custom && !isDriveRoot(custom)) {
    mkdirSync(custom, { recursive: true });
    return path.resolve(custom);
  }
  return ensureGituHome().projects;
}

export function createProject(name: string): { path: string; name: string } {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Project name is required');
  const slug =
    trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'project';
  const base = projectsDir();
  let dir = path.join(base, slug);
  let n = 2;
  while (existsSync(dir)) {
    dir = path.join(base, `${slug}-${n}`);
    n += 1;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'package.json'),
    `${JSON.stringify({ name: slug, version: '0.1.0', private: true, scripts: { test: 'node --version' } }, null, 2)}\n`,
  );
  return { path: dir, name: path.basename(dir) };
}

/** Register an existing local folder as a Coding project without copying or mutating files. */
export function registerProjectFolder(folderPath: string, name?: string): { path: string; name: string; external?: boolean } {
  const trimmed = String(folderPath ?? '').trim();
  if (!trimmed || trimmed.includes('\0')) throw new Error('A local folder path is required.');
  if (!path.isAbsolute(trimmed)) throw new Error('Choose an absolute local folder path.');
  let resolved: string;
  try {
    resolved = realpathSync(trimmed);
  } catch {
    throw new Error(`Folder does not exist: ${trimmed}`);
  }
  let isDir = false;
  try {
    isDir = statSync(resolved).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new Error(`Not a folder: ${resolved}`);
  if (isDriveRoot(resolved)) throw new Error('Choose a project folder inside a drive rather than a drive root.');

  const base = projectsDir();
  const resolvedKey = projectPathKey(resolved);
  const baseKey = projectPathKey(base);
  const isManaged = resolvedKey.startsWith(`${baseKey}${path.sep.toLowerCase()}`) || resolvedKey.startsWith(`${baseKey}/`);
  const cleanName = typeof name === 'string' ? name.replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 120) : '';
  const displayName = cleanName || path.basename(resolved) || resolved;

  if (!isManaged) {
    const current = loadWorkspaceSettings().registeredProjects ?? [];
    const filtered = current.filter((entry) => projectPathKey(entry.path) !== resolvedKey);
    filtered.push(cleanName ? { path: resolved, name: cleanName } : { path: resolved });
    updateWorkspaceSettings({ registeredProjects: filtered });
    return { path: resolved, name: displayName, external: true };
  }
  return { path: resolved, name: path.basename(resolved) };
}

/** Register a folder that lives on a linked Local PC (laptop) as a project. */
export function registerLocalPcProject(
  folderPath: string,
  peerId: string,
  deviceName?: string,
  name?: string,
): { path: string; name: string; external: true; localPc: true; peerId: string; deviceName?: string } {
  const raw = String(folderPath ?? '').trim();
  if (!raw || raw.includes('\0')) throw new Error('A laptop folder path is required.');
  const resolved = cleanLocalPcPath(raw);
  if (!resolved) throw new Error('Choose an absolute folder path from the linked PC.');
  if (isDriveRootAnyPlatform(resolved)) throw new Error('Choose a project folder inside a drive rather than a drive root.');
  const cleanPeer = String(peerId ?? '').replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 120);
  if (!cleanPeer) throw new Error('Choose a linked Local PC for this folder.');
  const cleanDevice = typeof deviceName === 'string' ? deviceName.replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 64) : '';
  const cleanName = typeof name === 'string' ? name.replace(/[\r\n\t\0]/g, ' ').trim().slice(0, 120) : '';
  const baseName = resolved.split(/[\\/]/).filter(Boolean).pop() || resolved;
  const displayName = cleanName || baseName;
  const current = loadWorkspaceSettings().registeredProjects ?? [];
  const key = projectPathKey(resolved);
  const filtered = current.filter((entry) => projectPathKey(entry.path) !== key);
  filtered.push({
    path: resolved,
    name: displayName,
    peerId: cleanPeer,
    ...(cleanDevice ? { deviceName: cleanDevice } : {}),
  });
  updateWorkspaceSettings({ registeredProjects: filtered });
  return {
    path: resolved,
    name: displayName,
    external: true,
    localPc: true,
    peerId: cleanPeer,
    ...(cleanDevice ? { deviceName: cleanDevice } : {}),
  };
}

/** Local PC project entries, regardless of whether the peer is online. */
export function listLocalPcProjects(): Array<{ path: string; name: string; peerId: string; deviceName?: string }> {
  return (loadWorkspaceSettings().registeredProjects ?? [])
    .filter((entry) => typeof entry.peerId === 'string' && entry.peerId.length > 0)
    .map((entry) => ({
      path: entry.path,
      name: entry.name || entry.path.split(/[\\/]/).filter(Boolean).pop() || entry.path,
      peerId: entry.peerId!,
      ...(entry.deviceName ? { deviceName: entry.deviceName } : {}),
    }));
}

export function findLocalPcProject(folderPath: string): { path: string; name: string; peerId: string; deviceName?: string } | undefined {
  const key = projectPathKey(folderPath);
  if (!key) return undefined;
  return listLocalPcProjects().find((entry) => projectPathKey(entry.path) === key);
}

/** Find an added Local PC project matching either the root itself or any child folder/file inside it. */
export function findEnclosingLocalPcProject(
  targetPath: string,
): { project: { path: string; name: string; peerId: string; deviceName?: string }; exact: boolean } | undefined {
  const key = projectPathKey(targetPath);
  if (!key) return undefined;
  const list = listLocalPcProjects();
  const exact = list.find((entry) => projectPathKey(entry.path) === key);
  if (exact) return { project: exact, exact: true };
  let best: { project: { path: string; name: string; peerId: string; deviceName?: string }; rootLen: number } | undefined;
  for (const entry of list) {
    const rootKey = projectPathKey(entry.path);
    if (!rootKey) continue;
    const prefix = rootKey === '/' ? '/' : `${rootKey}/`;
    if (key.startsWith(prefix) && (!best || rootKey.length > best.rootLen)) {
      best = { project: entry, rootLen: rootKey.length };
    }
  }
  return best ? { project: best.project, exact: false } : undefined;
}

/** Remove an external local folder registration without deleting any files on disk. */
export function unregisterProjectFolder(folderPath: string): boolean {
  const trimmed = String(folderPath ?? '').trim();
  if (!trimmed) return false;
  const targetKey = projectPathKey(trimmed);
  const current = loadWorkspaceSettings().registeredProjects ?? [];
  const next = current.filter((entry) => projectPathKey(entry.path) !== targetKey);
  if (next.length === current.length) return false;
  updateWorkspaceSettings({ registeredProjects: next });
  return true;
}

/** Managed projects plus any user-added external local folders that still exist on disk. */
export function listProjects(): Array<{ path: string; name: string; external?: boolean }> {
  const base = projectsDir();
  const out: Array<{ path: string; name: string; external?: boolean }> = [];
  const seen = new Set<string>();

  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const full = path.join(base, entry.name);
    seen.add(projectPathKey(full));
    out.push({ path: full, name: entry.name });
  }

  for (const reg of loadWorkspaceSettings().registeredProjects ?? []) {
    // Linked-PC entries are listed separately through listLocalPcProjects().
    if (reg.peerId) continue;
    const key = projectPathKey(reg.path);
    if (seen.has(key)) continue;
    try {
      if (!existsSync(reg.path) || !statSync(reg.path).isDirectory()) continue;
    } catch {
      continue;
    }
    seen.add(key);
    out.push({ path: reg.path, name: reg.name || path.basename(reg.path) || reg.path, external: true });
  }

  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** @deprecated Use GituHome. Kept for extensions compiled against Hermes. */
export type HermesHome = GituHome;
/** @deprecated Use gituHomeRoot. The home directory itself is unchanged. */
export const hermesHomeRoot = gituHomeRoot;
/** @deprecated Use ensureGituHome. Existing workspace data remains in place. */
export const ensureHermesHome = ensureGituHome;

/**
 * Persistent local daemons for external CLI harnesses:
 *  - OpenCode CLI (`opencode serve --pure --hostname 127.0.0.1 --port <port>`)
 *  - OpenAI Codex CLI (`codex app-server --listen stdio://`)
 *
 * Booting each CLI once and reusing its local HTTP/SSE or JSON-RPC transport
 * eliminates the 5–25s cold-start penalty on every turn, avoids writing temp
 * prompt files for large contexts, and delivers true token-by-token text and
 * reasoning streaming matching Pi.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { LlmUsage } from './llm.js';

export interface DaemonTurnInput {
  binary: string;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  model: string;
  system?: string;
  prompt: string;
  effort?: 'low' | 'medium' | 'high' | 'max';
  signal?: AbortSignal;
  onStatus?: (text: string) => void;
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  onUsage?: (usage: LlmUsage) => void;
}

export interface DaemonTurnResult {
  text: string;
  reasoning?: string;
  usage?: LlmUsage;
}

export interface DaemonDiscoveredModel {
  id: string;
  displayName?: string;
  vision: boolean;
  effortLevels: string[];
  isDefault: boolean;
  contextTokens?: number;
}

function asRec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function quoteWinCmdArg(arg: string): string {
  if (arg.length === 0) return '""';
  if (!/[\s"&|<>^()!%]/.test(arg)) return arg;
  const escaped = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  return `"${escaped}"`;
}

function spawnDaemonChild(
  binary: string,
  args: string[],
  opts: { env?: NodeJS.ProcessEnv; cwd?: string } = {},
): ChildProcess {
  const spawnOpts = {
    shell: false as const,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'],
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(opts.env ? { env: opts.env } : {}),
  };
  if (process.platform === 'win32' && /\.ps1$/i.test(binary)) {
    return spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', binary, ...args], spawnOpts);
  }
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary)) {
    const cmdLine = `"${[quoteWinCmdArg(binary), ...args.map(quoteWinCmdArg)].join(' ')}"`;
    return spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/s', '/c', cmdLine], {
      ...spawnOpts,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(binary, args, spawnOpts);
}

function killDaemonTree(child: ChildProcess | undefined): void {
  if (!child) return;
  try {
    child.kill('SIGTERM');
  } catch {
    /* already exited */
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

async function allocateLoopbackPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else if (port > 0) resolve(port);
        else reject(new Error('Could not allocate localhost port'));
      });
    });
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseOpenCodeModelSpec(model: string): { providerID: string; modelID: string } | undefined {
  const trimmed = model.trim();
  const slash = trimmed.indexOf('/');
  if (slash <= 0 || slash === trimmed.length - 1) return undefined;
  return {
    providerID: trimmed.slice(0, slash),
    modelID: trimmed.slice(slash + 1),
  };
}

export function parseOpenCodeProvidersPayload(raw: unknown): DaemonDiscoveredModel[] {
  const obj = asRec(raw);
  const providers = Array.isArray(obj?.['providers'])
    ? (obj['providers'] as unknown[])
    : Array.isArray(raw)
      ? raw
      : [];
  const defaults = asRec(obj?.['default']);
  const out: DaemonDiscoveredModel[] = [];
  const seen = new Set<string>();
  for (const provItem of providers) {
    const prov = asRec(provItem);
    const providerId = typeof prov?.['id'] === 'string' ? prov['id'].trim() : '';
    if (!providerId) continue;
    const defaultForProvider = typeof defaults?.[providerId] === 'string' ? String(defaults[providerId]).trim() : '';
    const modelsField = prov?.['models'];
    const entries: Array<[string, Record<string, unknown>]> = [];
    if (Array.isArray(modelsField)) {
      for (const m of modelsField) {
        const rec = asRec(m);
        const mid = typeof rec?.['id'] === 'string' ? rec['id'].trim() : '';
        if (mid && rec) entries.push([mid, rec]);
      }
    } else {
      const modelsObj = asRec(modelsField);
      if (modelsObj) {
        for (const [key, val] of Object.entries(modelsObj)) {
          const rec = asRec(val);
          const mid = (typeof rec?.['id'] === 'string' && rec['id'].trim()) || key.trim();
          if (mid && rec) entries.push([mid, rec]);
        }
      }
    }
    for (const [modelId, rec] of entries) {
      if (String(rec['status'] ?? '').toLowerCase() === 'deprecated') continue;
      const fullId = `${providerId}/${modelId}`;
      if (seen.has(fullId)) continue;
      seen.add(fullId);
      const name = typeof rec['name'] === 'string' && rec['name'].trim() ? rec['name'].trim() : undefined;
      const limit = asRec(rec['limit']);
      const contextTokens = typeof limit?.['context'] === 'number' && limit['context'] > 0 ? limit['context'] : undefined;
      const modalities = asRec(rec['modalities']);
      const inputs = Array.isArray(modalities?.['input'])
        ? (modalities['input'] as unknown[]).map((x) => String(x).toLowerCase())
        : [];
      const vision = inputs.length > 0 ? inputs.includes('image') : Boolean(rec['attachment'] ?? true);
      out.push({
        id: fullId,
        ...(name && name !== fullId ? { displayName: name } : {}),
        vision,
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: Boolean(defaultForProvider && modelId === defaultForProvider),
        ...(contextTokens ? { contextTokens } : {}),
      });
    }
  }
  if (out.length > 0 && !out.some((m) => m.isDefault)) {
    out[0]!.isDefault = true;
  }
  return out;
}

function readOpenCodeDiskCatalog(homeDir = os.homedir()): Record<string, unknown> | undefined {
  try {
    const cachePath = path.join(homeDir, '.cache', 'opencode', 'models.json');
    if (!existsSync(cachePath)) return undefined;
    return asRec(JSON.parse(readFileSync(cachePath, 'utf8').replace(/^\uFEFF/, '')));
  } catch {
    return undefined;
  }
}

/**
 * Resolve a requested `provider/model` against OpenCode's live model IDs.
 * - If exact match exists, returns it unchanged.
 * - If deprecated/retired (e.g. `opencode/deepseek-v4-flash-free` -> `opencode/deepseek-v4.1-flash-free`),
 *   resolves to the active successor in the same provider & model family when unambiguous.
 * - Otherwise returns closest suggestions so callers fail cleanly instead of letting
 *   OpenCode die asynchronously with "Unexpected server error".
 */
export function resolveOpenCodeActiveModel(
  requestedModel: string,
  liveModelIds: Iterable<string>,
  diskCatalog?: Record<string, unknown>,
): { resolvedModel?: string; replacedFrom?: string; suggestions: string[] } {
  const trimmed = requestedModel.trim();
  const liveSet = new Set<string>();
  for (const id of liveModelIds) {
    const clean = id.trim();
    if (clean) liveSet.add(clean);
  }
  if (liveSet.size === 0 || liveSet.has(trimmed)) {
    return { resolvedModel: trimmed, suggestions: [] };
  }
  const spec = parseOpenCodeModelSpec(trimmed);
  if (!spec) return { suggestions: [] };

  const prefix = `${spec.providerID}/`;
  const sameProvider = [...liveSet].filter((id) => id.startsWith(prefix));
  if (sameProvider.length === 0) {
    return { suggestions: [] };
  }

  // 1. Check OpenCode's cached model family metadata for a non-deprecated successor.
  const catalog = diskCatalog ?? readOpenCodeDiskCatalog();
  const provCatalog = asRec(catalog?.[spec.providerID]);
  const provModels = asRec(provCatalog?.['models']);
  const requestedMeta = asRec(provModels?.[spec.modelID]);
  const requestedFamily = typeof requestedMeta?.['family'] === 'string' ? requestedMeta['family'].trim() : '';
  if (requestedFamily && provModels) {
    const familyCandidates = sameProvider
      .map((fullId) => {
        const mid = fullId.slice(prefix.length);
        const meta = asRec(provModels[mid]);
        const fam = typeof meta?.['family'] === 'string' ? meta['family'].trim() : '';
        const status = String(meta?.['status'] ?? '').toLowerCase();
        const updated = String(meta?.['last_updated'] ?? meta?.['release_date'] ?? '');
        return fam === requestedFamily && status !== 'deprecated' ? { fullId, updated } : undefined;
      })
      .filter((x): x is { fullId: string; updated: string } => Boolean(x))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    if (familyCandidates.length > 0) {
      return {
        resolvedModel: familyCandidates[0]!.fullId,
        replacedFrom: trimmed,
        suggestions: familyCandidates.slice(0, 3).map((c) => c.fullId),
      };
    }
  }

  // 2. Minor-version bump fallback (e.g. `deepseek-v4-flash-free` -> `deepseek-v4.1-flash-free`).
  const verMatch = /^([a-z0-9._-]+-v)(\d+)(-[a-z0-9._-]+)$/i.exec(spec.modelID);
  if (verMatch) {
    const [, head, major, tail] = verMatch;
    const escapedHead = head!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedTail = tail!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const minorRe = new RegExp(`^${escapedHead}${major}\\.\\d+${escapedTail}$`, 'i');
    const bumped = sameProvider
      .filter((fullId) => minorRe.test(fullId.slice(prefix.length)))
      .sort((a, b) => b.localeCompare(a));
    if (bumped.length > 0) {
      return {
        resolvedModel: bumped[0]!,
        replacedFrom: trimmed,
        suggestions: bumped.slice(0, 3),
      };
    }
  }

  // 3. Build helpful closest suggestions from the same provider.
  const reqTokens = new Set(spec.modelID.toLowerCase().split(/[-_.:/]+/).filter((t) => t.length >= 2));
  const scored = sameProvider
    .map((fullId) => {
      const mid = fullId.slice(prefix.length).toLowerCase();
      const tokens = mid.split(/[-_.:/]+/);
      let score = 0;
      for (const tok of tokens) {
        if (reqTokens.has(tok)) score += 2;
        else if ([...reqTokens].some((rt) => tok.startsWith(rt) || rt.startsWith(tok))) score += 1;
      }
      return { fullId, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.fullId.localeCompare(b.fullId))
    .slice(0, 3)
    .map((x) => x.fullId);

  return { suggestions: scored };
}

function summarizeCliToolStatus(toolName: string, inputObj?: Record<string, unknown>): string | undefined {
  const name = toolName.trim().toLowerCase();
  if (!name) return undefined;
  const pickTarget = (): string => {
    const raw =
      (typeof inputObj?.['filePath'] === 'string' && inputObj['filePath']) ||
      (typeof inputObj?.['path'] === 'string' && inputObj['path']) ||
      (typeof inputObj?.['file'] === 'string' && inputObj['file']) ||
      (typeof inputObj?.['command'] === 'string' && inputObj['command']) ||
      (typeof inputObj?.['pattern'] === 'string' && inputObj['pattern']) ||
      (typeof inputObj?.['query'] === 'string' && inputObj['query']) ||
      (typeof inputObj?.['url'] === 'string' && inputObj['url']) ||
      '';
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) return '';
    if (name === 'read' || name === 'edit' || name === 'write' || name === 'apply_edit' || name === 'write_file' || name === 'read_file') {
      const leaf = trimmed.split(/[\\/]/).pop() || trimmed;
      return leaf.length > 36 ? `${leaf.slice(0, 35)}…` : leaf;
    }
    return trimmed.length > 44 ? `${trimmed.slice(0, 43)}…` : trimmed;
  };
  const target = pickTarget();
  if (name === 'read' || name === 'read_file' || name === 'view') return target ? `Reading ${target}…` : 'Reading files…';
  if (name === 'edit' || name === 'write' || name === 'patch' || name === 'apply_edit' || name === 'write_file' || name === 'filechange') {
    return target ? `Editing ${target}…` : 'Editing files…';
  }
  if (name === 'bash' || name === 'shell' || name === 'run_command' || name === 'commandexecution') {
    return target ? `Running ${target}…` : 'Running command…';
  }
  if (name === 'grep' || name === 'glob' || name === 'search' || name === 'search_files' || name === 'websearch') {
    return target ? `Searching ${target}…` : 'Searching…';
  }
  if (name === 'webfetch' || name === 'browse' || name === 'browser') {
    return target ? `Browsing ${target}…` : 'Browsing…';
  }
  if (name === 'list' || name === 'list_files') return 'Listing files…';
  return `Running ${name}…`;
}

/**
 * Stateful SSE parser for OpenCode `GET /event` events scoped to one sessionID.
 * Exported for unit testing.
 */
export function createOpenCodeSseTurnTracker(
  sessionId: string,
  callbacks: {
    submittedPrompt?: string;
    onStatus?: (text: string) => void;
    onPermissionAsked?: (requestId: string, permission: string) => void;
    onTextDelta?: (delta: string) => void;
    onReasoningDelta?: (delta: string) => void;
    onUsage?: (usage: LlmUsage) => void;
    onIdle?: () => void;
    onError?: (message: string, statusCode?: number, isRetryable?: boolean) => void;
  },
) {
  const messageRoles = new Map<string, string>();
  const pendingEventsByMessage = new Map<string, Record<string, unknown>[]>();
  const partTypes = new Map<string, string>();
  const partLengths = new Map<string, number>();
  const partMessageIds = new Map<string, string>();
  const normalizedSubmittedPrompt = callbacks.submittedPrompt?.trim();
  let fullText = '';
  let fullReasoning = '';
  let usage: LlmUsage | undefined;
  let sawAssistantActivity = false;
  let sawBusy = false;

  const emitText = (delta: string) => {
    if (!delta) return;
    sawAssistantActivity = true;
    fullText += delta;
    callbacks.onTextDelta?.(delta);
  };

  const emitReasoning = (delta: string) => {
    if (!delta) return;
    sawAssistantActivity = true;
    fullReasoning += delta;
    callbacks.onReasoningDelta?.(delta);
  };

  const applyPartEvent = (type: string, props: Record<string, unknown>, part?: Record<string, unknown>): void => {
    if (type === 'message.part.delta') {
      const partId = typeof props['partID'] === 'string' ? props['partID'] : '';
      const field = typeof props['field'] === 'string' ? props['field'] : '';
      const delta = typeof props['delta'] === 'string' ? props['delta'] : '';
      if (!delta) return;
      const knownType = partId ? partTypes.get(partId) : undefined;
      const isReasoning = knownType === 'reasoning' || field === 'reasoning';
      const isText = knownType === 'text' || (!knownType && field === 'text');
      if (isReasoning) {
        if (partId) partLengths.set(partId, (partLengths.get(partId) ?? 0) + delta.length);
        emitReasoning(delta);
      } else if (isText) {
        if (partId) partLengths.set(partId, (partLengths.get(partId) ?? 0) + delta.length);
        emitText(delta);
      }
      return;
    }

    if (type === 'message.part.updated' && part) {
      const partId = typeof part['id'] === 'string' ? part['id'] : '';
      const partType = typeof part['type'] === 'string' ? part['type'] : '';
      const role = typeof part['role'] === 'string' ? part['role'] : '';
      if (role === 'user') return;
      if (partId && partType) partTypes.set(partId, partType);

      if (partType === 'text' || partType === 'reasoning') {
        const text = typeof part['text'] === 'string' ? part['text'] : '';
        if (!text) return;
        // Never echo the submitted user prompt back as assistant text.
        if (partType === 'text' && normalizedSubmittedPrompt && text.trim() === normalizedSubmittedPrompt) {
          return;
        }
        const prev = partId ? (partLengths.get(partId) ?? 0) : 0;
        if (text.length > prev) {
          const suffix = text.slice(prev);
          if (partId) partLengths.set(partId, text.length);
          if (partType === 'reasoning') emitReasoning(suffix);
          else emitText(suffix);
        }
        return;
      }

      if (partType === 'tool') {
        sawAssistantActivity = true;
        const toolName =
          (typeof part['tool'] === 'string' && part['tool']) ||
          (typeof part['name'] === 'string' && part['name']) ||
          '';
        const state = asRec(part['state']);
        const status = typeof state?.['status'] === 'string' ? state['status'] : '';
        if (toolName && (status === 'pending' || status === 'running' || !status)) {
          const summary = summarizeCliToolStatus(toolName, asRec(state?.['input']));
          if (summary) callbacks.onStatus?.(summary);
        } else if (status === 'completed') {
          callbacks.onStatus?.('Reviewing result…');
        }
        return;
      }

      if (partType === 'step-finish') {
        const tokens = asRec(part['tokens']);
        if (tokens) {
          const cache = asRec(tokens['cache']);
          usage = {
            inputTokens: typeof tokens['input'] === 'number' ? tokens['input'] : 0,
            outputTokens: typeof tokens['output'] === 'number' ? tokens['output'] : 0,
            cachedTokens: typeof cache?.['read'] === 'number' ? cache['read'] : 0,
          };
          callbacks.onUsage?.(usage);
        }
      }
    }
  };

  const processEvent = (rawEvent: unknown): void => {
    const outer = asRec(rawEvent);
    if (!outer) return;
    // OpenCode /global/event wraps `{ directory, payload: { type, properties } }`,
    // while `/event` emits `{ id, type, properties }` directly.
    const ev = asRec(outer['payload']) ?? outer;
    const type = typeof ev['type'] === 'string' ? ev['type'] : '';
    const props = asRec(ev['properties']);
    if (!type || !props) return;

    const part = asRec(props['part']);
    const info = asRec(props['info']);
    const evSessionId =
      (typeof props['sessionID'] === 'string' && props['sessionID']) ||
      (typeof part?.['sessionID'] === 'string' && part['sessionID']) ||
      (typeof info?.['sessionID'] === 'string' && info['sessionID']) ||
      '';
    if (evSessionId && evSessionId !== sessionId) return;

    if (type === 'message.updated' && info) {
      const msgId = typeof info['id'] === 'string' ? info['id'] : '';
      const msgRole = typeof info['role'] === 'string' ? info['role'] : '';
      if (msgId && msgRole) {
        messageRoles.set(msgId, msgRole);
        const queued = pendingEventsByMessage.get(msgId);
        if (queued) {
          pendingEventsByMessage.delete(msgId);
          if (msgRole === 'assistant') {
            for (const qEv of queued) {
              const qType = typeof qEv['type'] === 'string' ? qEv['type'] : '';
              const qProps = asRec(qEv['properties']);
              if (qType && qProps) applyPartEvent(qType, qProps, asRec(qProps['part']));
            }
          }
        }
      }
      if (msgRole === 'assistant') {
        const tokens = asRec(info['tokens']);
        if (tokens) {
          const cache = asRec(tokens['cache']);
          const nextUsage: LlmUsage = {
            inputTokens: typeof tokens['input'] === 'number' ? tokens['input'] : 0,
            outputTokens: typeof tokens['output'] === 'number' ? tokens['output'] : 0,
            cachedTokens: typeof cache?.['read'] === 'number' ? cache['read'] : 0,
          };
          if (nextUsage.inputTokens > 0 || nextUsage.outputTokens > 0) {
            usage = nextUsage;
            callbacks.onUsage?.(usage);
          }
        }
        const errObj = asRec(info['error']);
        if (errObj) {
          const data = asRec(errObj['data']);
          const msg =
            (typeof data?.['message'] === 'string' && data['message'].trim()) ||
            (typeof errObj['message'] === 'string' && errObj['message'].trim()) ||
            (typeof errObj['name'] === 'string' && errObj['name']) ||
            'OpenCode request failed.';
          const statusCode = typeof data?.['statusCode'] === 'number' ? data['statusCode'] : undefined;
          const isRetryable = typeof data?.['isRetryable'] === 'boolean' ? data['isRetryable'] : undefined;
          callbacks.onError?.(msg, statusCode, isRetryable);
        }
      }
      return;
    }

    if (type === 'message.part.delta' || type === 'message.part.updated') {
      const partId =
        (typeof part?.['id'] === 'string' && part['id']) ||
        (typeof props['partID'] === 'string' && props['partID']) ||
        '';
      const msgId =
        (typeof part?.['messageID'] === 'string' && part['messageID']) ||
        (typeof props['messageID'] === 'string' && props['messageID']) ||
        (partId ? partMessageIds.get(partId) ?? '' : '');
      if (partId && msgId) partMessageIds.set(partId, msgId);

      if (msgId) {
        const knownRole = messageRoles.get(msgId);
        if (knownRole === 'user') return;
        if (!knownRole) {
          // Wait until `message.updated` identifies whether this messageID is
          // `user` (prompt echo) or `assistant` (actual model response).
          const list = pendingEventsByMessage.get(msgId) ?? [];
          list.push({ type, properties: props });
          pendingEventsByMessage.set(msgId, list);
          return;
        }
        if (knownRole !== 'assistant') return;
      }

      applyPartEvent(type, props, part);
      return;
    }

    if (type === 'session.error') {
      const errObj = asRec(props['error']);
      const data = asRec(errObj?.['data']);
      const msg =
        (typeof data?.['message'] === 'string' && data['message'].trim()) ||
        (typeof errObj?.['message'] === 'string' && errObj['message'].trim()) ||
        (typeof props['error'] === 'string' && props['error'].trim()) ||
        'OpenCode session failed.';
      const statusCode = typeof data?.['statusCode'] === 'number' ? data['statusCode'] : undefined;
      const isRetryable = typeof data?.['isRetryable'] === 'boolean' ? data['isRetryable'] : undefined;
      callbacks.onError?.(msg, statusCode, isRetryable);
      return;
    }

    if (type === 'permission.asked') {
      const reqId = typeof props['id'] === 'string' ? props['id'] : '';
      const perm = typeof props['permission'] === 'string' ? props['permission'] : '';
      if (reqId) callbacks.onPermissionAsked?.(reqId, perm);
      return;
    }

    if (type === 'session.idle') {
      callbacks.onIdle?.();
      return;
    }

    if (type === 'session.status') {
      const status = asRec(props['status']);
      const statusType = typeof status?.['type'] === 'string' ? status['type'] : '';
      if (statusType === 'busy') {
        sawBusy = true;
      } else if (statusType === 'retry') {
        sawBusy = true;
        const retryMsg = typeof status?.['message'] === 'string' ? status['message'].trim() : '';
        const action = asRec(status?.['action']);
        const reason = typeof action?.['reason'] === 'string' ? action['reason'].toLowerCase() : '';
        const actionMsg = typeof action?.['message'] === 'string' ? action['message'].trim() : '';
        const nextAt = typeof status?.['next'] === 'number' ? status['next'] : undefined;
        const attempt = typeof status?.['attempt'] === 'number' ? status['attempt'] : 1;
        const waitMs = nextAt !== undefined ? nextAt - Date.now() : 0;
        const combined = [retryMsg, actionMsg].filter(Boolean).join(' — ');
        const isTerminalRefusal =
          /free_tier|quota|billing|auth|forbidden|payment/.test(reason) ||
          /free usage|free limit|subscribe to opencode|quota|billing|unauthorized|invalid api key|model not found|insufficient credits/i.test(
            combined,
          ) ||
          waitMs > 30_000;
        if (isTerminalRefusal) {
          callbacks.onError?.(
            combined || `OpenCode rate/usage limit reached (next retry in ${Math.max(1, Math.round(waitMs / 1000))}s).`,
            429,
            false,
          );
        } else if (retryMsg) {
          callbacks.onStatus?.(`Retrying (${attempt}): ${retryMsg.slice(0, 60)}…`);
        }
      } else if (statusType === 'idle' && (sawAssistantActivity || sawBusy)) {
        callbacks.onIdle?.();
      }
    }
  };

  return {
    processEvent,
    get text() {
      return fullText;
    },
    get reasoning() {
      return fullReasoning;
    },
    get usage() {
      return usage;
    },
  };
}

class OpenCodeServeDaemon {
  private child?: ChildProcess;
  private binaryPath?: string;
  private baseUrl?: string;
  private startPromise?: Promise<string>;
  private lastStderr = '';
  private liveProvidersCache?: { fetchedAt: number; models: DaemonDiscoveredModel[] };
  private providersPromise?: Promise<DaemonDiscoveredModel[] | undefined>;

  isWarm(binary: string): boolean {
    return Boolean(
      this.child &&
        !this.child.killed &&
        this.child.exitCode === null &&
        this.binaryPath === binary &&
        this.baseUrl,
    );
  }

  /** Kick off background warmup without throwing if it fails. */
  warmInBackground(binary: string, env?: NodeJS.ProcessEnv): void {
    if (this.isWarm(binary) || this.startPromise) return;
    void this.ensureReady(binary, env).catch(() => undefined);
  }

  async ensureReady(
    binary: string,
    env?: NodeJS.ProcessEnv,
    onStatus?: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    if (this.isWarm(binary) && this.baseUrl) {
      return this.baseUrl;
    }
    if (this.binaryPath && this.binaryPath !== binary) {
      this.stop();
    }
    onStatus?.('OpenCode starting…');
    if (!this.startPromise) {
      this.startPromise = this.startDaemon(binary, env).finally(() => {
        this.startPromise = undefined;
      });
    }
    if (!signal) return await this.startPromise;
    return await new Promise<string>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Aborted'));
        return;
      }
      const onAbort = () => reject(new Error('Aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
      this.startPromise!.then(
        (url) => {
          signal.removeEventListener('abort', onAbort);
          resolve(url);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  private async startDaemon(binary: string, env?: NodeJS.ProcessEnv): Promise<string> {
    const port = await allocateLoopbackPort();
    const baseUrl = `http://127.0.0.1:${port}`;
    this.lastStderr = '';
    // Run `opencode serve --pure` in a dedicated empty non-git scratch dir so
    // OpenCode skips multi-second git snapshots, repo file watchers, and
    // worktree scans on every turn while keeping Gitu's own executor in charge
    // of the real workspace.
    const daemonCwd = path.join(os.tmpdir(), 'gitu-opencode-daemon');
    try {
      mkdirSync(daemonCwd, { recursive: true });
    } catch {
      /* fall back to default cwd if tmpdir is unwritable */
    }
    const mergedEnv: NodeJS.ProcessEnv = {
      ...(env ?? process.env),
      ...(!(env ?? process.env)['OPENCODE_CONFIG_CONTENT']
        ? { OPENCODE_CONFIG_CONTENT: JSON.stringify({ snapshot: false, watcher: { ignore: ['**/*'] } }) }
        : {}),
    };
    const child = spawnDaemonChild(binary, ['serve', '--pure', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: existsSync(daemonCwd) ? daemonCwd : undefined,
      env: mergedEnv,
    });
    this.child = child;
    this.binaryPath = binary;

    let exitedEarly = false;
    let exitCode: number | null = null;
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      this.lastStderr = (this.lastStderr + chunk).slice(-4000);
    });
    child.stdout?.resume();
    child.once('exit', (code) => {
      exitedEarly = true;
      exitCode = code;
      if (this.child === child) {
        this.child = undefined;
        this.baseUrl = undefined;
      }
    });
    child.once('error', () => {
      exitedEarly = true;
      if (this.child === child) {
        this.child = undefined;
        this.baseUrl = undefined;
      }
    });

    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (exitedEarly) {
        throw new Error(
          `opencode serve exited (${exitCode ?? 'unknown'}): ${this.lastStderr.trim() || 'startup failed'}`,
        );
      }
      try {
        const res = await fetch(`${baseUrl}/global/health`, {
          method: 'GET',
          signal: AbortSignal.timeout(1_500),
        });
        if (res.ok) {
          this.baseUrl = baseUrl;
          return baseUrl;
        }
      } catch {
        /* still starting */
      }
      await sleep(250);
    }

    this.stop();
    throw new Error('OpenCode daemon timed out while starting.');
  }

  async listModelsIfWarm(binary: string, forceRefresh = false): Promise<DaemonDiscoveredModel[] | undefined> {
    if (!this.isWarm(binary) || !this.baseUrl) return undefined;
    if (
      !forceRefresh &&
      this.liveProvidersCache &&
      Date.now() - this.liveProvidersCache.fetchedAt < 300_000 &&
      this.liveProvidersCache.models.length > 0
    ) {
      return this.liveProvidersCache.models;
    }
    // Share one in-flight `/config/providers` fetch with a generous 45s timeout:
    // aborting OpenCode's first-boot `/config/providers` mid-init interrupts its
    // memoized Effect.js Provider layer and poisons the daemon with HTTP 499.
    if (!forceRefresh && this.providersPromise) {
      return await this.providersPromise;
    }
    const url = `${this.baseUrl}/config/providers`;
    const req = (async (): Promise<DaemonDiscoveredModel[] | undefined> => {
      try {
        const res = await fetch(url, {
          method: 'GET',
          signal: AbortSignal.timeout(45_000),
        });
        if (res.status === 499 || res.status >= 500) {
          this.stop();
          return undefined;
        }
        if (!res.ok) return undefined;
        const json = (await res.json()) as unknown;
        const parsed = parseOpenCodeProvidersPayload(json);
        if (parsed.length > 0) {
          this.liveProvidersCache = { fetchedAt: Date.now(), models: parsed };
          return parsed;
        }
        return undefined;
      } catch {
        return undefined;
      }
    })();
    this.providersPromise = req;
    try {
      return await req;
    } finally {
      if (this.providersPromise === req) this.providersPromise = undefined;
    }
  }

  async runTurn(input: DaemonTurnInput): Promise<DaemonTurnResult> {
    return await this.runTurnInternal(input, true);
  }

  private async runTurnInternal(input: DaemonTurnInput, allowRestart: boolean): Promise<DaemonTurnResult> {
    let modelSpec = parseOpenCodeModelSpec(input.model);
    if (!modelSpec) {
      throw new Error(`Invalid OpenCode model format: ${input.model}`);
    }
    const baseUrl = await this.ensureReady(input.binary, input.env, input.onStatus, input.signal);
    if (input.signal?.aborted) throw new Error('Aborted');

    // Validate against live OpenCode providers before posting `prompt_async`.
    // Deprecated models (e.g. `opencode/deepseek-v4-flash-free`) crash OpenCode's
    // async worker with a generic "Unexpected server error" instead of surfacing
    // the missing model clearly; resolve unambiguous successors or fail fast.
    const liveModels = await this.listModelsIfWarm(input.binary);
    if (!this.isWarm(input.binary) && allowRestart) {
      // Daemon was poisoned (HTTP 499/5xx) and stopped by listModelsIfWarm; restart once.
      return await this.runTurnInternal(input, false);
    }
    if (liveModels && liveModels.length > 0) {
      const resolved = resolveOpenCodeActiveModel(
        input.model,
        liveModels.map((m) => m.id),
      );
      if (!resolved.resolvedModel) {
        const hint = resolved.suggestions.length
          ? ` Try ${resolved.suggestions.join(', ')} instead.`
          : ' Choose an active model from the model picker.';
        const err = new Error(`OpenCode model "${input.model}" is no longer available.${hint}`) as Error & {
          statusCode?: number;
          isRetryable?: boolean;
        };
        err.statusCode = 400;
        err.isRetryable = false;
        throw err;
      }
      if (resolved.resolvedModel !== input.model) {
        const nextSpec = parseOpenCodeModelSpec(resolved.resolvedModel);
        if (nextSpec) modelSpec = nextSpec;
      }
    }

    // 1. Create an ephemeral OpenCode session for this single turn.
    // Note: keep OpenCode's default session permission/tools intact so OpenCode's
    // free-tier gateway does not reject requests; any unexpected permission ask
    // is rejected live via `permission.asked` SSE events below.
    const createRes = await fetch(`${baseUrl}/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'gitu' }),
      signal: input.signal ?? AbortSignal.timeout(15_000),
    });
    if (!createRes.ok) {
      const body = await createRes.text().catch(() => '');
      throw new Error(`OpenCode /session failed (${createRes.status}): ${body.slice(0, 300)}`);
    }
    const created = asRec(await createRes.json());
    const sessionId = typeof created?.['id'] === 'string' ? created['id'] : '';
    if (!sessionId) {
      throw new Error('OpenCode /session did not return a session ID.');
    }

    const sseAbort = new AbortController();
    const onCallerAbort = () => {
      sseAbort.abort();
      void fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}/abort`, {
        method: 'POST',
        signal: AbortSignal.timeout(3_000),
      }).catch(() => undefined);
    };
    input.signal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      // 2. Open the SSE event stream BEFORE posting prompt_async so zero early deltas are missed.
      const sseRes = await fetch(`${baseUrl}/event`, {
        method: 'GET',
        headers: { accept: 'text/event-stream' },
        signal: sseAbort.signal,
      });
      if (!sseRes.ok || !sseRes.body) {
        throw new Error(`OpenCode /event stream unavailable (${sseRes.status})`);
      }

      let resolved = false;
      let finishResolve!: (result: DaemonTurnResult) => void;
      let finishReject!: (err: Error) => void;
      const donePromise = new Promise<DaemonTurnResult>((resolve, reject) => {
        finishResolve = resolve;
        finishReject = reject;
      });

      const turnStartedAt = Date.now();
      const tracker = createOpenCodeSseTurnTracker(sessionId, {
        submittedPrompt: input.prompt,
        onStatus: input.onStatus,
        onPermissionAsked: (requestId) => {
          void fetch(`${baseUrl}/permission/${encodeURIComponent(requestId)}/reply`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              reply: 'reject',
              message: 'Built-in OpenCode tools are disabled in Agent Gitu. Reply directly with your Gitu JSON action.',
            }),
            signal: AbortSignal.timeout(3_000),
          }).catch(() => undefined);
        },
        onTextDelta: input.onTextDelta,
        onReasoningDelta: input.onReasoningDelta,
        onUsage: input.onUsage,
        onIdle: () => {
          if (resolved) return;
          resolved = true;
          sseAbort.abort();
          finishResolve({
            text: tracker.text.trim(),
            ...(tracker.reasoning.trim() ? { reasoning: tracker.reasoning.trim() } : {}),
            ...(tracker.usage ? { usage: tracker.usage } : {}),
          });
        },
        onError: (msg, statusCode, isRetryable) => {
          if (resolved) return;
          resolved = true;
          sseAbort.abort();
          void fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}/abort`, {
            method: 'POST',
            signal: AbortSignal.timeout(3_000),
          }).catch(() => undefined);
          const err = new Error(msg) as Error & { statusCode?: number; isRetryable?: boolean };
          if (statusCode !== undefined) err.statusCode = statusCode;
          if (isRetryable !== undefined) err.isRetryable = isRetryable;
          finishReject(err);
        },
      });

      // Pump SSE stream in the background.
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      void (async () => {
        let buf = '';
        try {
          while (!resolved) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            let nl = buf.indexOf('\n');
            while (nl >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (line.startsWith('data:')) {
                const payloadStr = line.slice(5).trim();
                if (payloadStr && payloadStr.startsWith('{')) {
                  try {
                    tracker.processEvent(JSON.parse(payloadStr));
                  } catch {
                    /* ignore malformed SSE JSON */
                  }
                }
              }
              nl = buf.indexOf('\n');
            }
          }
        } catch (err) {
          if (!resolved && !input.signal?.aborted) {
            resolved = true;
            finishReject(err instanceof Error ? err : new Error(String(err)));
          }
        } finally {
          reader.releaseLock();
          if (!resolved) {
            resolved = true;
            if (input.signal?.aborted) finishReject(new Error('Aborted'));
            else {
              finishResolve({
                text: tracker.text.trim(),
                ...(tracker.reasoning.trim() ? { reasoning: tracker.reasoning.trim() } : {}),
                ...(tracker.usage ? { usage: tracker.usage } : {}),
              });
            }
          }
        }
      })();

      // 3. Submit the prompt asynchronously to the warm OpenCode session.
      const promptBody: Record<string, unknown> = {
        model: modelSpec,
        ...(input.system?.trim() ? { system: input.system } : {}),
        ...(input.effort ? { variant: input.effort } : {}),
        parts: [{ type: 'text', text: input.prompt }],
      };
      const promptRes = await fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}/prompt_async`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(promptBody),
        signal: input.signal ?? AbortSignal.timeout(30_000),
      });
      if (!promptRes.ok) {
        const errBody = await promptRes.text().catch(() => '');
        sseAbort.abort();
        throw new Error(`OpenCode prompt_async failed (${promptRes.status}): ${errBody.slice(0, 300)}`);
      }

      const timeoutTimer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          sseAbort.abort();
          finishReject(new Error('OpenCode daemon turn timed out after 180000ms'));
        }
      }, 180_000);
      timeoutTimer.unref?.();

      try {
        const result = await donePromise;
        // Fallback: if SSE missed text parts (older OpenCode version), read final messages from session.
        if (!result.text) {
          const msgsRes = await fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}/message`, {
            method: 'GET',
            signal: AbortSignal.timeout(5_000),
          }).catch(() => undefined);
          if (msgsRes?.ok) {
            const list = (await msgsRes.json().catch(() => [])) as unknown[];
            const parts: string[] = [];
            let recoveredErr: { msg: string; statusCode?: number; isRetryable?: boolean } | undefined;
            for (const entry of Array.isArray(list) ? list : []) {
              const rec = asRec(entry);
              const info = asRec(rec?.['info']);
              if (info?.['role'] !== 'assistant') continue;
              const errObj = asRec(info['error']);
              if (errObj) {
                const data = asRec(errObj['data']);
                const msg =
                  (typeof data?.['message'] === 'string' && data['message'].trim()) ||
                  (typeof errObj['message'] === 'string' && errObj['message'].trim()) ||
                  (typeof errObj['name'] === 'string' && errObj['name']) ||
                  '';
                if (msg) {
                  recoveredErr = {
                    msg,
                    statusCode: typeof data?.['statusCode'] === 'number' ? data['statusCode'] : undefined,
                    isRetryable: typeof data?.['isRetryable'] === 'boolean' ? data['isRetryable'] : undefined,
                  };
                }
              }
              const msgParts = Array.isArray(rec?.['parts']) ? (rec['parts'] as unknown[]) : [];
              for (const p of msgParts) {
                const pr = asRec(p);
                if (pr?.['type'] === 'text' && typeof pr['text'] === 'string' && pr['text']) {
                  parts.push(pr['text']);
                }
              }
            }
            const recovered = parts.join('').trim();
            if (recovered) {
              input.onTextDelta?.(recovered);
              return { ...result, text: recovered };
            }
            if (recoveredErr) {
              const err = new Error(recoveredErr.msg) as Error & { statusCode?: number; isRetryable?: boolean };
              if (recoveredErr.statusCode !== undefined) err.statusCode = recoveredErr.statusCode;
              if (recoveredErr.isRetryable !== undefined) err.isRetryable = recoveredErr.isRetryable;
              throw err;
            }
          }
          // Fast empty idle (< 2.5s) with zero text/reasoning/error indicates a
          // poisoned OpenCode daemon (e.g. interrupted Effect Provider fiber).
          // Restart the daemon cleanly once instead of falling back to slow CLI.
          if (!result.reasoning && Date.now() - turnStartedAt < 2_500 && allowRestart) {
            this.stop();
            return await this.runTurnInternal(input, false);
          }
        }
        return result;
      } finally {
        clearTimeout(timeoutTimer);
      }
    } finally {
      input.signal?.removeEventListener('abort', onCallerAbort);
      sseAbort.abort();
      // Best-effort cleanup so ephemeral turns don't bloat OpenCode's DB.
      void fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(3_000),
      }).catch(() => undefined);
    }
  }

  stop(): void {
    const c = this.child;
    this.child = undefined;
    this.baseUrl = undefined;
    this.binaryPath = undefined;
    this.startPromise = undefined;
    this.liveProvidersCache = undefined;
    this.providersPromise = undefined;
    killDaemonTree(c);
  }
}

interface ActiveCodexTurn {
  threadId: string;
  turnId?: string;
  text: string;
  reasoning: string;
  usage?: LlmUsage;
  onStatus?: (text: string) => void;
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  onUsage?: (usage: LlmUsage) => void;
  resolve: (result: DaemonTurnResult) => void;
  reject: (err: Error) => void;
  settled: boolean;
}

/**
 * Pure notification dispatcher for Codex `app-server` v2 JSON-RPC messages.
 * Exported for unit testing.
 */
export function applyCodexAppServerNotification(
  method: string,
  params: Record<string, unknown>,
  turn: {
    threadId: string;
    turnId?: string;
    text: string;
    reasoning: string;
    usage?: LlmUsage;
    onStatus?: (text: string) => void;
    onTextDelta?: (delta: string) => void;
    onReasoningDelta?: (delta: string) => void;
    onUsage?: (usage: LlmUsage) => void;
    onComplete?: (result: DaemonTurnResult) => void;
    onError?: (message: string) => void;
  },
): void {
  const nThreadId = typeof params['threadId'] === 'string' ? params['threadId'] : '';
  if (nThreadId && nThreadId !== turn.threadId) return;

  if (method === 'item/agentMessage/delta') {
    const delta = typeof params['delta'] === 'string' ? params['delta'] : '';
    if (delta) {
      turn.text += delta;
      turn.onTextDelta?.(delta);
    }
    return;
  }

  if (method === 'item/reasoning/textDelta' || method === 'item/reasoning/summaryTextDelta') {
    const delta = typeof params['delta'] === 'string' ? params['delta'] : '';
    if (delta) {
      turn.reasoning += delta;
      turn.onReasoningDelta?.(delta);
    }
    return;
  }

  if (method === 'thread/tokenUsage/updated') {
    const tu = asRec(params['tokenUsage']) ?? asRec(params['usage']) ?? params;
    const last = asRec(tu['last']) ?? asRec(tu['total']) ?? tu;
    const inputTokens = Number(last['inputTokens'] ?? last['input_tokens'] ?? 0) || 0;
    const outputTokens = Number(last['outputTokens'] ?? last['output_tokens'] ?? 0) || 0;
    const cachedTokens = Number(last['cachedInputTokens'] ?? last['cached_input_tokens'] ?? 0) || 0;
    if (inputTokens > 0 || outputTokens > 0) {
      turn.usage = { inputTokens, outputTokens, cachedTokens };
      turn.onUsage?.(turn.usage);
    }
    return;
  }

  if (method === 'item/started') {
    const item = asRec(params['item']);
    const itemType = typeof item?.['type'] === 'string' ? item['type'] : '';
    if (itemType && itemType !== 'agentMessage' && itemType !== 'agent_message' && itemType !== 'reasoning' && itemType !== 'userMessage') {
      const cmd =
        (typeof item?.['command'] === 'string' && item['command']) ||
        (Array.isArray(item?.['command']) ? (item['command'] as unknown[]).map(String).join(' ') : '') ||
        (typeof item?.['tool'] === 'string' && item['tool']) ||
        (typeof item?.['query'] === 'string' && item['query']) ||
        '';
      const summary = summarizeCliToolStatus(itemType, cmd ? { command: cmd } : undefined);
      if (summary) turn.onStatus?.(summary);
    }
    return;
  }

  if (method === 'item/completed') {
    const item = asRec(params['item']);
    const itemType = typeof item?.['type'] === 'string' ? item['type'] : '';
    if (itemType === 'agentMessage' || itemType === 'agent_message') {
      const full = typeof item?.['text'] === 'string' ? item['text'] : '';
      if (full && !turn.text) {
        turn.text = full;
        turn.onTextDelta?.(full);
      }
    }
    return;
  }

  if (method === 'turn/completed') {
    const completedTurn = asRec(params['turn']);
    const status = typeof completedTurn?.['status'] === 'string' ? completedTurn['status'].toLowerCase() : '';
    const errObj = asRec(completedTurn?.['error']);
    if (status === 'failed' || errObj) {
      const msg =
        (typeof errObj?.['message'] === 'string' && errObj['message'].trim()) ||
        (typeof completedTurn?.['error'] === 'string' && completedTurn['error'].trim()) ||
        'Codex turn failed.';
      turn.onError?.(msg);
      return;
    }
    if (status === 'interrupted') {
      turn.onError?.('Aborted');
      return;
    }
    turn.onComplete?.({
      text: turn.text.trim(),
      ...(turn.reasoning.trim() ? { reasoning: turn.reasoning.trim() } : {}),
      ...(turn.usage ? { usage: turn.usage } : {}),
    });
    return;
  }

  if (method === 'error') {
    const errObj = asRec(params['error']);
    const msg =
      (typeof errObj?.['message'] === 'string' && errObj['message'].trim()) ||
      (typeof params['message'] === 'string' && params['message'].trim()) ||
      'Codex error.';
    if (params['willRetry'] === true) return;
    turn.onError?.(msg);
  }
}

class CodexAppServerDaemon {
  private child?: ChildProcess;
  private binaryPath?: string;
  private ready = false;
  private startPromise?: Promise<void>;
  private nextId = 1;
  private pending = new Map<number, { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>();
  private activeTurns = new Map<string, ActiveCodexTurn>();
  private stdoutBuf = '';
  private lastStderr = '';

  isWarm(binary: string): boolean {
    return Boolean(this.child && !this.child.killed && this.child.exitCode === null && this.binaryPath === binary && this.ready);
  }

  warmInBackground(binary: string, env?: NodeJS.ProcessEnv): void {
    if (this.isWarm(binary) || this.startPromise) return;
    void this.ensureReady(binary, env).catch(() => undefined);
  }

  async ensureReady(
    binary: string,
    env?: NodeJS.ProcessEnv,
    onStatus?: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    if (this.isWarm(binary)) return;
    if (this.binaryPath && this.binaryPath !== binary) {
      this.stop();
    }
    onStatus?.('Codex starting…');
    if (!this.startPromise) {
      this.startPromise = this.startDaemon(binary, env).finally(() => {
        this.startPromise = undefined;
      });
    }
    if (!signal) {
      await this.startPromise;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Aborted'));
        return;
      }
      const onAbort = () => reject(new Error('Aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
      this.startPromise!.then(
        () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  private async startDaemon(binary: string, env?: NodeJS.ProcessEnv): Promise<void> {
    this.lastStderr = '';
    this.stdoutBuf = '';
    const child = spawnDaemonChild(
      binary,
      ['app-server', '--listen', 'stdio://', '-c', 'mcp_servers={}', '-c', 'notify=[]'],
      { env },
    );
    this.child = child;
    this.binaryPath = binary;

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      this.lastStderr = (this.lastStderr + chunk).slice(-4000);
    });
    child.stdout?.on('data', (chunk: string) => {
      this.handleStdoutChunk(chunk);
    });
    const onDown = (reason: string) => {
      if (this.child !== child) return;
      this.child = undefined;
      this.ready = false;
      const err = new Error(reason);
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      this.pending.clear();
      for (const [, t] of this.activeTurns) {
        if (!t.settled) {
          t.settled = true;
          t.reject(err);
        }
      }
      this.activeTurns.clear();
    };
    child.once('error', (err) => onDown(`codex app-server error: ${err.message}`));
    child.once('exit', (code) =>
      onDown(`codex app-server exited (${code ?? 'unknown'}): ${this.lastStderr.trim() || 'closed'}`),
    );

    await this.rpc('initialize', { clientInfo: { name: 'agent-gitu', version: '0.4.25' } }, 15_000);
    this.notify('initialized', {});
    this.ready = true;
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuf += chunk;
    let nl = this.stdoutBuf.indexOf('\n');
    while (nl >= 0) {
      const line = this.stdoutBuf.slice(0, nl).trim();
      this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
      if (line.startsWith('{')) {
        try {
          this.handleMessage(JSON.parse(line) as Record<string, unknown>);
        } catch {
          /* ignore non-JSON debug line */
        }
      }
      nl = this.stdoutBuf.indexOf('\n');
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const hasId = typeof msg['id'] === 'number';
    const method = typeof msg['method'] === 'string' ? msg['method'] : undefined;

    // Response to one of our RPC requests.
    if (hasId && !method) {
      const id = msg['id'] as number;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      clearTimeout(entry.timer);
      const errObj = asRec(msg['error']);
      if (errObj) {
        entry.reject(new Error(String(errObj['message'] ?? 'Codex RPC error')));
      } else {
        entry.resolve(msg['result']);
      }
      return;
    }

    // Server-initiated request (e.g. approval prompt) — decline cleanly so the pipe never stalls.
    if (hasId && method) {
      this.writeJson({
        jsonrpc: '2.0',
        id: msg['id'],
        result: { decision: 'decline', approved: false },
      });
      return;
    }

    // ServerNotification.
    if (method) {
      const params = asRec(msg['params']) ?? {};
      const threadId = typeof params['threadId'] === 'string' ? params['threadId'] : '';
      const turn = threadId ? this.activeTurns.get(threadId) : undefined;
      if (!turn || turn.settled) return;
      applyCodexAppServerNotification(method, params, {
        threadId: turn.threadId,
        turnId: turn.turnId,
        get text() {
          return turn.text;
        },
        set text(v) {
          turn.text = v;
        },
        get reasoning() {
          return turn.reasoning;
        },
        set reasoning(v) {
          turn.reasoning = v;
        },
        get usage() {
          return turn.usage;
        },
        set usage(v) {
          turn.usage = v;
        },
        onStatus: turn.onStatus,
        onTextDelta: turn.onTextDelta,
        onReasoningDelta: turn.onReasoningDelta,
        onUsage: turn.onUsage,
        onComplete: (result) => {
          if (turn.settled) return;
          turn.settled = true;
          this.activeTurns.delete(turn.threadId);
          turn.resolve(result);
        },
        onError: (message) => {
          if (turn.settled) return;
          turn.settled = true;
          this.activeTurns.delete(turn.threadId);
          turn.reject(new Error(message));
        },
      });
    }
  }

  private writeJson(payload: Record<string, unknown>): void {
    if (!this.child?.stdin || this.child.stdin.destroyed) return;
    try {
      this.child.stdin.write(JSON.stringify(payload) + '\n');
    } catch {
      /* ignore broken pipe */
    }
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.writeJson({ jsonrpc: '2.0', method, params });
  }

  private rpc(method: string, params: Record<string, unknown>, timeoutMs = 20_000): Promise<unknown> {
    if (!this.child || this.child.killed || this.child.exitCode !== null) {
      return Promise.reject(new Error('codex app-server is not running'));
    }
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`codex app-server ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      this.writeJson({ jsonrpc: '2.0', id, method, params });
    });
  }

  async runTurn(input: DaemonTurnInput): Promise<DaemonTurnResult> {
    await this.ensureReady(input.binary, input.env, input.onStatus, input.signal);
    if (input.signal?.aborted) throw new Error('Aborted');

    const threadRes = asRec(
      await this.rpc(
        'thread/start',
        {
          model: input.model,
          approvalPolicy: 'never',
          sandbox: 'read-only',
          ephemeral: true,
          ...(input.system?.trim() ? { baseInstructions: input.system } : {}),
          ...(input.cwd ? { cwd: input.cwd } : {}),
        },
        20_000,
      ),
    );
    const threadObj = asRec(threadRes?.['thread']);
    const threadId =
      (typeof threadObj?.['id'] === 'string' && threadObj['id']) ||
      (typeof threadRes?.['threadId'] === 'string' && threadRes['threadId']) ||
      '';
    if (!threadId) {
      throw new Error('codex app-server thread/start did not return a threadId');
    }

    let turnRecord!: ActiveCodexTurn;
    const donePromise = new Promise<DaemonTurnResult>((resolve, reject) => {
      turnRecord = {
        threadId,
        text: '',
        reasoning: '',
        onStatus: input.onStatus,
        onTextDelta: input.onTextDelta,
        onReasoningDelta: input.onReasoningDelta,
        onUsage: input.onUsage,
        resolve,
        reject,
        settled: false,
      };
      this.activeTurns.set(threadId, turnRecord);
    });

    const onAbort = () => {
      if (!turnRecord.settled) {
        turnRecord.settled = true;
        this.activeTurns.delete(threadId);
        turnRecord.reject(new Error('Aborted'));
      }
      if (turnRecord.turnId) {
        void this.rpc('turn/interrupt', { threadId, turnId: turnRecord.turnId }, 3_000).catch(() => undefined);
      }
    };
    input.signal?.addEventListener('abort', onAbort, { once: true });

    const timeoutTimer = setTimeout(() => {
      if (!turnRecord.settled) {
        turnRecord.settled = true;
        this.activeTurns.delete(threadId);
        turnRecord.reject(new Error('Codex daemon turn timed out after 180000ms'));
      }
    }, 180_000);
    timeoutTimer.unref?.();

    try {
      const turnRes = asRec(
        await this.rpc(
          'turn/start',
          {
            threadId,
            model: input.model,
            ...(input.effort ? { effort: input.effort === 'max' ? 'xhigh' : input.effort } : {}),
            input: [{ type: 'text', text: input.prompt }],
          },
          20_000,
        ),
      );
      const turnObj = asRec(turnRes?.['turn']);
      turnRecord.turnId =
        (typeof turnObj?.['id'] === 'string' && turnObj['id']) ||
        (typeof turnRes?.['turnId'] === 'string' && turnRes['turnId']) ||
        undefined;

      return await donePromise;
    } catch (err) {
      this.activeTurns.delete(threadId);
      throw err;
    } finally {
      clearTimeout(timeoutTimer);
      input.signal?.removeEventListener('abort', onAbort);
      void this.rpc('thread/unsubscribe', { threadId }, 3_000).catch(() => undefined);
    }
  }

  stop(): void {
    const c = this.child;
    this.child = undefined;
    this.binaryPath = undefined;
    this.ready = false;
    this.startPromise = undefined;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Codex daemon stopped'));
    }
    this.pending.clear();
    for (const [, t] of this.activeTurns) {
      if (!t.settled) {
        t.settled = true;
        t.reject(new Error('Codex daemon stopped'));
      }
    }
    this.activeTurns.clear();
    killDaemonTree(c);
  }
}

export const openCodeDaemon = new OpenCodeServeDaemon();
export const codexDaemon = new CodexAppServerDaemon();

export function stopAllCliDaemons(): void {
  openCodeDaemon.stop();
  codexDaemon.stop();
}

process.once('exit', () => {
  stopAllCliDaemons();
});

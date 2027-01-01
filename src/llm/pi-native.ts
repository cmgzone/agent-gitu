/**
 * pi as Gitu's provider-owned agent loop.
 *
 * This is the OpenClaw shape from the migration plan: `createAgentSession()`
 * runs in-process, pi's built-in tools are disabled (`noTools: 'builtin'`, the
 * equivalent of OpenClaw's `builtInTools: []`), and every Gitu capability is
 * injected as a custom tool so one approval path governs all side effects.
 *
 * It attaches at Gitu's existing `NativeTaskRuntime` seam rather than beside
 * it. That is deliberate: the cowork runner, the coding supervisor, missions,
 * temporary workers and sub-agents already treat "the provider owns the loop"
 * as a supported case, so steering, question cards, budgets, loop detection,
 * admission, narration and usage reporting all keep working unchanged — and so
 * do cron and channel runs, which drive the same runners.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import type { AgentToolResult, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { LlmError, PLATFORM_SAFETY_MAX_CHARS, type LlmUsage } from './llm.js';
import type { NativeRecord, NativeTaskInput, NativeTaskResult, NativeTaskRuntime } from './native-task.js';
import {
  piCompactionExtension,
  type GituCompactionContext,
  type PiCompactionExtensionOptions,
} from './pi-compaction-extension.js';
import {
  loadPiSdk,
  type PiChatModelConfig,
  type PiImage,
  type PiProviderConfig,
  type PiSession,
  type PiSessionEvent,
  type PiSessionManager,
  type PiSdk,
  type PiThinkingLevel,
} from './pi/sdk.js';
import { peekCachedLiveModelInfo, peekCachedLiveModels, pickLiveDefaultModel, providerKey, PROVIDERS, providerSpec } from './providers.js';
import { createReasoningStreamSanitizer } from './reasoning-sanitize.js';
import { loadWorkspaceSettings } from '../workspace/home.js';

function record(value: unknown): NativeRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as NativeRecord) : {};
}

/**
 * pi registers Gitu's provider under a namespace (`gitu-<provider>`) so it can
 * never replace a pi built-in's own catalog. That namespace is an internal
 * registration detail: a message a user can read names the provider the way
 * Gitu does.
 */
function userFacingProviderId(providerId: string): string {
  return providerId.startsWith('gitu-') ? providerId.slice('gitu-'.length) : providerId;
}

/** Strip the internal namespace from text pi itself produced. */
function withoutProviderNamespace(text: string, providerId: string): string {
  const plain = userFacingProviderId(providerId);
  return plain === providerId ? text : text.split(providerId).join(plain);
}

/** Everything needed to reach one model through pi. */
export interface PiModelTarget {
  /** Namespaced so Gitu's catalog never replaces a pi built-in provider's own. */
  providerId: string;
  /**
   * The provider is one pi already ships (with its own models and sign-in), so
   * Gitu neither registers it nor supplies a key: the stored sign-in is used.
   */
  builtin?: boolean;
  label?: string;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  /** Wire protocol; Gitu's providers all speak OpenAI-compatible chat completions. */
  api?: string;
  vision?: boolean;
  /** Optional dynamic resolver called at turn start to reflect warm live /models metadata. */
  resolveVision?: () => boolean;
  reasoning?: boolean;
  /** Live /models flag indicating whether the model accepts `reasoning_effort`. */
  supportsReasoningEffort?: boolean;
  contextWindow?: number;
  /** Optional provider-published prompt character ceiling (e.g. `max_prompt_characters`). */
  maxPromptChars?: number;
  maxTokens?: number;
  /** Optional dynamic resolver called at turn start so warm live /models limits apply immediately. */
  resolveLiveLimits?: () =>
    | {
        reasoning?: boolean;
        supportsReasoningEffort?: boolean;
        contextWindow?: number;
        maxPromptChars?: number;
        maxTokens?: number;
      }
    | undefined;
  compat?: PiChatModelConfig['compat'];
}

/**
 * Default per-turn completion cap when a provider/catalog does not advertise one.
 * Reasoning models draw thinking + tool calls + text from the same `max_tokens`
 * pool; 8,192 routinely starves complex coding turns inside reasoning before any
 * tool call is emitted, whereas 32,768 gives real reasoning + edit headroom.
 */
export const DEFAULT_PI_MAX_TOKENS = 32_768;

/**
 * Effective context window pi plans compaction and output headroom against.
 * Uses the model's real advertised context window (falling back to 128k only
 * when unknown), bounded solely by the provider's actual `max_prompt_characters`
 * limit when one is published.
 */
export function piContextWindow(advertised?: number, maxPromptChars?: number): number {
  const window = typeof advertised === 'number' && Number.isFinite(advertised) && advertised > 0 ? Math.floor(advertised) : 128_000;
  if (typeof maxPromptChars === 'number' && Number.isFinite(maxPromptChars) && maxPromptChars > 0) {
    return Math.max(4_096, Math.min(window, Math.floor(maxPromptChars / 4)));
  }
  return window;
}

/**
 * Compaction reserve tokens for a model's real context window.
 * Triggers pi's automatic compaction when context is about to get full (~85%)
 * and strictly BEFORE `pi-ai`'s `clampMaxTokensToContext` (15% ratio margin +
 * 4,096 safety tokens) can squeeze `max_tokens` down toward 1 token.
 */
export function piCompactionReserveTokens(contextWindow: number, maxTokens: number): number {
  const window = Number.isFinite(contextWindow) && contextWindow > 0 ? Math.floor(contextWindow) : 128_000;
  const output = Number.isFinite(maxTokens) && maxTokens > 0 ? Math.floor(maxTokens) : DEFAULT_PI_MAX_TOKENS;
  const desired = Math.max(16_384, output + 8_192, Math.ceil(window * 0.15));
  return Math.min(desired, Math.floor(window * 0.5));
}

/**
 * Maximum serialized prompt/transcript character size before preflight refuses
 * or resets a transcript. Scales with the model's real context window (or the
 * provider's published `max_prompt_characters`) while keeping Gitu's floor for
 * default/small windows so compaction runs before transcripts get dropped.
 */
export function piMaxPromptChars(
  target: Pick<PiModelTarget, 'contextWindow' | 'maxPromptChars'>,
  resolvedContextWindow?: number,
): number {
  if (typeof target.maxPromptChars === 'number' && Number.isFinite(target.maxPromptChars) && target.maxPromptChars > 0) {
    return Math.floor(target.maxPromptChars);
  }
  const window = resolvedContextWindow ?? piContextWindow(target.contextWindow);
  return Math.max(PLATFORM_SAFETY_MAX_CHARS, window * 4);
}

/** A prompt at or past the provider ceiling is never fixed by resending it. */
const PROMPT_TOO_LARGE_MESSAGE = /total prompt length|exceeds platform safety limit|prompt (?:is )?too (?:large|long)|maximum context (?:length|window)|context.?(?:window|length)|too many tokens|reduce the length of the messages|input is too long/i;

/** Transcript bytes are an upper bound on its characters, and stat is cheap. */
function transcriptChars(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

/** Gitu provider spec → pi provider registration (pi's `custom-provider.md`). */
export function piProviderConfig(target: PiModelTarget): PiProviderConfig {
  const lowerProvider = target.providerId.toLowerCase();
  const lowerUrl = target.baseUrl.toLowerCase();
  const lowerModel = target.modelId.toLowerCase();
  const isDirectOpenAi = lowerProvider === 'openai' || lowerProvider === 'gitu-openai' || lowerUrl.includes('api.openai.com');
  const isOpenRouter = lowerProvider.includes('openrouter') || lowerUrl.includes('openrouter.ai');
  const isAnthropicGateway = lowerProvider.includes('anthropic') || lowerUrl.includes('anthropic.com');
  const isClaudeModel = lowerModel.startsWith('anthropic/') || lowerModel.includes('claude');
  const isDashScope = lowerProvider.includes('alibaba') || lowerProvider.includes('dashscope') || /aliyuncs|dashscope/.test(lowerUrl);
  const isPikRouter = lowerProvider.includes('pikrouter') || lowerProvider.includes('pikprovider') || lowerUrl.includes('pikrouter') || lowerUrl.includes('pikprovider') || /(?:^|\/\/)(?:www\.)?pikpam\.com(?:\/|$)/.test(lowerUrl);
  const isDirectDeepSeek = lowerProvider === 'deepseek' || lowerProvider === 'gitu-deepseek' || /api\.deepseek\.com(?:\/|$)/.test(lowerUrl);
  const isDeepSeekWire = isDirectDeepSeek || isPikRouter;
  const supportsDeveloperRole = target.compat?.supportsDeveloperRole ?? (isDirectOpenAi && !isOpenRouter && !isDeepSeekWire);

  // Only direct DeepSeek and Alibaba DashScope accept a distinct "max" wire effort.
  // Routers (PikRouter, OpenRouter, OpenCode, generic OpenAI-compatible proxies)
  // front arbitrary upstream models that reject "max" with HTTP 400 or exhaust
  // smaller output token budgets inside thinking — map max/xhigh cleanly to "high"
  // so selecting Max never breaks the agent.
  const thinkingLevelMap: Record<string, string | null> = isDirectDeepSeek
    ? {
        off: null,
        minimal: 'low',
        low: 'low',
        medium: 'high',
        high: 'high',
        xhigh: 'max',
        max: 'max',
      }
    : isDashScope
      ? {
          off: null,
          minimal: 'low',
          low: 'low',
          medium: 'medium',
          high: 'high',
          xhigh: 'max',
          max: 'max',
        }
      : {
          off: null,
          minimal: 'low',
          low: 'low',
          medium: 'medium',
          high: 'high',
          xhigh: 'high',
          max: 'high',
        };

  // Respect live /models capability flags (e.g. PikRouter models with
  // supports_reasoning_effort: false and capabilities.reasoning: false).
  const reasoningEnabled = target.reasoning ?? true;
  const explicitReasoningEffortCompat =
    target.supportsReasoningEffort === false ? { supportsReasoningEffort: false } : {};

  const resolvedContextWindow = piContextWindow(target.contextWindow, target.maxPromptChars);
  const rawMaxTokens =
    typeof target.maxTokens === 'number' && Number.isFinite(target.maxTokens) && target.maxTokens > 0
      ? Math.floor(target.maxTokens)
      : DEFAULT_PI_MAX_TOKENS;
  const resolvedMaxTokens = Math.min(rawMaxTokens, Math.max(4_096, Math.floor(resolvedContextWindow / 2)));

  return {
    name: target.label ?? target.providerId,
    baseUrl: target.baseUrl,
    apiKey: target.apiKey,
    api: target.api ?? 'openai-completions',
    models: [
      {
        type: 'chat',
        id: target.modelId,
        name: target.modelId,
        reasoning: reasoningEnabled,
        input: target.vision ? ['text', 'image'] : ['text'],
        thinkingLevelMap,
        compat: {
          supportsDeveloperRole,
          ...explicitReasoningEffortCompat,
          ...(isOpenRouter ? {
            thinkingFormat: 'openrouter' as const,
            sendSessionAffinityHeaders: true,
            sessionAffinityFormat: 'openrouter' as const,
            ...(isClaudeModel ? { cacheControlFormat: 'anthropic' as const } : {}),
          } : {}),
          ...(!isOpenRouter && isAnthropicGateway ? { cacheControlFormat: 'anthropic' as const } : {}),
          ...(isDashScope ? {
            thinkingFormat: 'qwen' as const,
            supportsDeveloperRole: false,
            supportsStore: false,
          } : {}),
          ...(isDeepSeekWire ? {
            thinkingFormat: 'deepseek' as const,
            requiresReasoningContentOnAssistantMessages: true,
            maxTokensField: 'max_tokens' as const,
            supportsDeveloperRole: false,
            supportsStore: false,
          } : {}),
          ...target.compat,
        },
        // Provider pricing is unknown here; leaving it zero keeps cost reporting
        // from inventing a number. Gitu's own budgets own spend accounting.
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: resolvedContextWindow,
        maxTokens: resolvedMaxTokens,
      },
    ],
  };
}

const EFFORT_TO_THINKING: Record<string, PiThinkingLevel> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'max',
};

/** Gitu effort level → pi thinking level. Unknown effort falls back to medium. */
export function thinkingLevelFor(effort: string | undefined): PiThinkingLevel {
  if (!effort) return 'medium';
  return EFFORT_TO_THINKING[effort.toLowerCase()] ?? 'medium';
}

function toImage(url: string): PiImage | undefined {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  if (match?.[1] && match[2] !== undefined) {
    const cleaned = match[2].replace(/\s+/g, '');
    return cleaned ? { type: 'image', mimeType: match[1], data: cleaned } : undefined;
  }
  const trimmed = url.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return undefined;
  // A bare base64 payload with no declared type is still usable as an image.
  return { type: 'image', mimeType: 'image/png', data: trimmed };
}

function toImages(urls: string[]): PiImage[] {
  return urls.map(toImage).filter((image): image is PiImage => image !== undefined);
}

/** The consumer's `{ success, contentItems }` answer → pi's tool result shape. */
export function toToolResult(answer: NativeRecord, allowImages = true): AgentToolResult {
  const content: ({ type: 'text'; text: string } | PiImage)[] = [];
  const items = Array.isArray(answer['contentItems']) ? answer['contentItems'] : [];
  for (const entry of items) {
    const item = record(entry);
    if (item['type'] === 'inputImage' && typeof item['imageUrl'] === 'string') {
      if (!allowImages) continue;
      const image = toImage(item['imageUrl']);
      if (image) content.push(image);
      continue;
    }
    if (item['type'] === 'inputText') content.push({ type: 'text', text: String(item['text'] ?? '') });
  }
  if (!content.length) {
    content.push({ type: 'text', text: answer['success'] === false ? 'The operation was refused.' : 'The operation completed.' });
  }
  return { content, details: undefined, isError: answer['success'] === false };
}

function toUsage(usage: NativeRecord): LlmUsage {
  const input = Number(usage['input'] ?? 0);
  const output = Number(usage['output'] ?? 0);
  return {
    inputTokens: Number.isFinite(input) ? input : 0,
    outputTokens: Number.isFinite(output) ? output : 0,
    cachedTokens: Number(usage['cacheRead'] ?? 0) + Number(usage['cacheWrite'] ?? 0),
  };
}

function messageHasToolCall(message: NativeRecord): boolean {
  const content = Array.isArray(message['content']) ? message['content'] : [];
  return content.some((part) => {
    const kind = String(record(part)['type'] ?? '');
    return kind === 'toolCall' || kind === 'tool_call';
  });
}

/** Prefer the streamed narration; fall back to the finalized message content. */
function assistantText(message: NativeRecord, narration: string): string {
  if (narration.trim()) return narration;
  const content = Array.isArray(message['content']) ? message['content'] : [];
  return content
    .map((part) => {
      const entry = record(part);
      return entry['type'] === 'text' ? String(entry['text'] ?? '') : '';
    })
    .join('');
}

/**
 * Fill Gitu's `FailureClass` from a pi failure, reusing Gitu's own taxonomy.
 * `providerId` is the namespaced registration id, scrubbed from the text so an
 * error the user reads never carries it.
 */
function formatOpenRouterErrorMessage(rawMessage: string): string {
  const jsonMatch = rawMessage.match(/(?:502|500|503|504):\s*(\{.*\})/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]!) as { message?: string; error?: { message?: string; metadata?: { provider_name?: string } }; metadata?: { provider_name?: string } };
      const provider = parsed.metadata?.provider_name || parsed.error?.metadata?.provider_name;
      const base = parsed.message || parsed.error?.message || 'Upstream provider error';
      return provider ? `502: ${base} (upstream provider: ${provider})` : `502: ${base}`;
    } catch {
      /* ignore */
    }
  }
  return rawMessage;
}

export function classifyPiError(error: unknown, providerId?: string): LlmError {
  if (error instanceof LlmError) return error;
  const raw = error instanceof Error ? error.message : String(error);
  const clean = formatOpenRouterErrorMessage(raw);
  const message = providerId ? withoutProviderNamespace(clean, providerId) : clean;
  const kind = PROMPT_TOO_LARGE_MESSAGE.test(message)
    ? 'prompt_too_large'
    : /abort|cancell?ed/i.test(message)
      ? 'aborted'
      : /401|403|unauthor|invalid.?api.?key|authentication/i.test(message)
        ? 'auth'
        : // A subscription usage window is not a temporary request-rate limit.
          /usage limit|usage cap|quota (?:exceeded|exhausted)|insufficient[_ -]quota/i.test(message)
          ? 'quota_exhausted'
          : /429|rate.?limit/i.test(message)
            ? 'rate_limit_temporary'
            : /quota|insufficient|billing|credit/i.test(message)
              ? 'quota_exhausted'
              : /ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|UND_ERR_|fetch failed|network|socket hang up|connection (?:error|reset|closed|refused|dropped)|request timed out|timed out/i.test(message)
                ? 'network'
                : 'provider_unavailable';
  return new LlmError(`The model turn failed: ${message}`, { kind });
}

/**
 * The `tool_call` policy hook (plan §6.3). Gitu's permission semantics stay in
 * the consumer's `item/tool/call` handler; this hook owns the two things that
 * must be impossible to route around: only declared tools may run, and every
 * admitted call is written to the audit sink.
 */
export function piAdmissionExtension(
  exposed: ReadonlySet<string>,
  onAdmission?: (entry: { tool: string; args: NativeRecord }) => void,
): (pi: { on(event: 'tool_call', handler: (event: NativeRecord) => Promise<{ block: true; reason: string } | undefined>): unknown }) => void {
  return (pi) => {
    pi.on('tool_call', async (event) => {
      const tool = String(event['toolName'] ?? '');
      if (!exposed.has(tool)) return { block: true, reason: `The function "${tool}" is not available to this task.` };
      onAdmission?.({ tool, args: record(event['input']) });
      return undefined;
    });
  };
}

export interface PiRuntimeOptions {
  /** State directory for pi (auth, models, sessions). Usually the Gitu home. */
  agentDir: string;
  target: PiModelTarget;
  /** Injected for tests; defaults to the cached real SDK loader. */
  loadSdk?: () => Promise<PiSdk>;
  /** Audit sink for admitted tool calls. */
  onAdmission?: (entry: { tool: string; args: NativeRecord }) => void;
  /** Context provider for Gitu-aware compaction summarization. */
  getCompactionContext?: (reason: string) => GituCompactionContext | undefined;
  /** Compaction notification hook. */
  onCompacted?: (result: { reason: string; tokensBefore: number; summary: string }) => void;
  /** Custom compactor injected for tests. */
  compactFn?: PiCompactionExtensionOptions['compactFn'];
  /** Optional auxiliary model resolver for fast/cheap compaction summaries. */
  resolveAuxCompactionModel?: PiCompactionExtensionOptions['resolveAuxCompactionModel'];
  /** Optional probe checking whether Pi's Photon image resizer can load. */
  probeImageResizer?: () => Promise<boolean>;
}

function parseCompactionModelSpec(raw: string | undefined): { provider: string; model: string } | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const sep = trimmed.includes('::') ? '::' : trimmed.includes('/') ? '/' : '';
  if (!sep) return undefined;
  const idx = trimmed.indexOf(sep);
  const provider = trimmed.slice(0, idx).trim();
  const model = trimmed.slice(idx + sep.length).trim();
  return provider && model ? { provider, model } : undefined;
}

/**
 * Resolves a configured auxiliary compaction model (`AGENT_GITU_COMPACTION_MODEL`
 * or `settings.compactionModel`). Returns undefined whenever unset, identical to
 * the active model, or missing credentials — so compaction safely falls back to
 * the active model.
 */
function resolveConfiguredAuxCompactionModel(
  modelRuntime: { registerProvider: (id: string, cfg: PiProviderConfig) => void; getModel: (provider: string, id: string) => unknown },
  activeProviderId: string,
  activeModelId: string,
): { model: unknown; apiKey?: string; headers?: Record<string, string> } | undefined {
  try {
    const configured =
      parseCompactionModelSpec(process.env['AGENT_GITU_COMPACTION_MODEL']) ??
      loadWorkspaceSettings().compactionModel;
    if (!configured?.provider || !configured?.model) return undefined;
    const provider = configured.provider.trim();
    const modelId = configured.model.trim();
    if (userFacingProviderId(activeProviderId) === provider && activeModelId === modelId) {
      return undefined;
    }
    const spec = providerSpec(provider);
    if (!spec || !spec.baseUrl) return undefined;
    const key = providerKey(spec)?.key;
    if (!key) return undefined;
    const live = peekCachedLiveModelInfo(spec, modelId);
    const auxProviderId = `gitu-aux-${spec.id}`;
    const cfg = piProviderConfig({
      providerId: auxProviderId,
      label: `${spec.label} (Compaction)`,
      baseUrl: spec.baseUrl,
      apiKey: key,
      modelId,
      vision: false,
      reasoning: live?.reasoning ?? false,
      supportsReasoningEffort: live?.supportsReasoningEffort,
      contextWindow: live?.contextWindow,
      maxPromptChars: live?.maxPromptChars,
      maxTokens: 8_192,
    });
    modelRuntime.registerProvider(auxProviderId, cfg);
    const model = modelRuntime.getModel(auxProviderId, modelId);
    if (!model) return undefined;
    return { model, apiKey: key };
  } catch {
    return undefined;
  }
}

let cachedPhotonAvailable: Promise<boolean> | undefined;
const PHOTON_PACKAGE = '@silvia-odwyer/photon-node';

/**
 * Checks whether Pi's WASM image resizer (`@silvia-odwyer/photon-node`) can be
 * imported at runtime. When it cannot (e.g. missing native/WASM package),
 * leaving `images.autoResize = true` causes Pi's `processImage()` to drop EVERY
 * attached image with `[Image omitted: could not be resized below the inline image size limit.]`.
 */
async function probePhotonResizer(): Promise<boolean> {
  if (!cachedPhotonAvailable) {
    cachedPhotonAvailable = import(PHOTON_PACKAGE)
      .then((mod) => Boolean(mod && typeof (mod as Record<string, unknown>)['PhotonImage'] === 'function'))
      .catch(() => false);
  }
  return cachedPhotonAvailable;
}

/** Pure read/inspection and parallelizable delegation tools that can run concurrently in one batch. */
const PARALLEL_SAFE_TOOLS: ReadonlySet<string> = new Set([
  'read_file',
  'list_files',
  'search_files',
  'gitu_read_file',
  'gitu_list_files',
  'gitu_search_files',
  'gitu_lsp_definition',
  'gitu_lsp_references',
  'gitu_lsp_hover',
  'gitu_lsp_symbols',
  'gitu_lsp_diagnostics',
  'spawn_sub_agent',
  'conversation_history',
  'search_history',
  'session_search',
  'gitu_session_search',
  'computer_status',
  'use_skill',
  'web_search',
  'web_fetch',
  'list_skills',
  'list_mcp',
  'list_connections',
  'vault_list',
  'agent_status',
  'search_history',
  'connection_read',
  'inspect_connection_response',
  'use_skill_reference',
]);

const MAX_SESSION_FILE_CACHE = 256;
const sessionFileCache = new Map<string, string>();

function rememberSessionFile(sessionsDir: string, sessionId: string, file: string | undefined): void {
  if (!file) return;
  const key = `${sessionsDir}\0${sessionId}`;
  sessionFileCache.delete(key);
  sessionFileCache.set(key, file);
  if (sessionFileCache.size > MAX_SESSION_FILE_CACHE) {
    const oldest = sessionFileCache.keys().next().value;
    if (oldest !== undefined) sessionFileCache.delete(oldest);
  }
}

/**
 * Fallback discovery by session id across `sessionsDir` without filtering on
 * the header's original `cwd`. When a new coding session switches the shared
 * repo branch and Gitu moves an older session into a linked git worktree, the
 * transcript header still holds the original repo path while `input.cwd` is the
 * worktree path; pi's `SessionManager.findById` skips it because of `filterCwd`.
 * Gitu already enforces workspace/worktree ownership before calling pi.
 */
function findSessionFileById(sessionsDir: string, threadId: string): string | undefined {
  let entries: string[];
  try {
    entries = readdirSync(sessionsDir);
  } catch {
    return undefined;
  }
  const buffer = Buffer.allocUnsafe(8192);
  for (const name of entries) {
    if (!name.endsWith('.jsonl')) continue;
    const filePath = path.join(sessionsDir, name);
    let fd: number | undefined;
    try {
      fd = openSync(filePath, 'r');
      const bytesRead = readSync(fd, buffer, 0, buffer.length, 0);
      if (bytesRead <= 0) continue;
      const head = buffer.toString('utf8', 0, bytesRead);
      const firstLine = head.split(/\r?\n/).find((line) => line.trim().length > 0);
      if (!firstLine) continue;
      const header = JSON.parse(firstLine) as { id?: unknown };
      if (header && typeof header === 'object' && header.id === threadId) {
        return filePath;
      }
    } catch {
      /* ignore unreadable or non-JSONL files */
    } finally {
      if (fd !== undefined) {
        try {
          closeSync(fd);
        } catch {
          /* ignore */
        }
      }
    }
  }
  return undefined;
}

/** One pi `AgentSession` owns every model and tool round of a turn. */
export class PiNativeRuntime implements NativeTaskRuntime {
  readonly mode = 'pi-native' as const;
  private running = false;
  private active?: { session: PiSession; sessionId: string; turnId: string };
  private turns = 0;
  /** Item ids stay unique across turns so event consumers can dedupe safely. */
  private messages = 0;

  constructor(private readonly options: PiRuntimeOptions) {}

  async steer(text: string): Promise<void> {
    const active = this.active;
    if (!active) throw new Error('There is no active turn to steer.');
    await active.session.steer(text);
  }

  async runTurn(input: NativeTaskInput): Promise<NativeTaskResult> {
    if (this.running) throw new Error('This task already has a turn in progress.');
    input.signal.throwIfAborted();
    this.running = true;
    let session: PiSession | undefined;
    let unsubscribe: (() => void) | undefined;
    let onAbort: (() => void) | undefined;
    /** Once a tool has run, retrying the same prompt could duplicate its side effects. */
    let toolExecuted = false;
    try {
      const liveLimits = this.options.target.resolveLiveLimits?.();
      const effectiveTarget: PiModelTarget = {
        ...this.options.target,
        ...(liveLimits?.reasoning !== undefined ? { reasoning: liveLimits.reasoning } : {}),
        ...(liveLimits?.supportsReasoningEffort !== undefined
          ? { supportsReasoningEffort: liveLimits.supportsReasoningEffort }
          : {}),
        contextWindow: liveLimits?.contextWindow ?? this.options.target.contextWindow,
        maxPromptChars: liveLimits?.maxPromptChars ?? this.options.target.maxPromptChars,
        maxTokens:
          typeof input.maxTokens === 'number' && Number.isFinite(input.maxTokens) && input.maxTokens > 0
            ? Math.max(input.maxTokens, liveLimits?.maxTokens ?? this.options.target.maxTokens ?? 0)
            : (liveLimits?.maxTokens ?? this.options.target.maxTokens),
      };
      const preflightMaxChars = piMaxPromptChars(effectiveTarget);
      const promptChars = input.text.length + input.instructions.length;
      if (promptChars > preflightMaxChars) {
        throw new LlmError(
          `The model turn was not sent: this prompt is ${promptChars.toLocaleString()} characters, above the model's ${preflightMaxChars.toLocaleString()} character ceiling. Completed work is saved. Start a new task or shorten the request.`,
          { kind: 'prompt_too_large' },
        );
      }
      const executeOnce = async (): Promise<NativeTaskResult> => {
        const sdk = await (this.options.loadSdk ?? loadPiSdk)();
        const agentDir = this.options.agentDir;
        const sessionsDir = path.join(agentDir, 'pi', 'sessions');
        mkdirSync(sessionsDir, { recursive: true });

        const settingsManager = sdk.SettingsManager.create(input.cwd, agentDir);
        const modelRuntime = await sdk.ModelRuntime.create({
          authPath: path.join(agentDir, 'pi', 'auth.json'),
          modelsPath: null,
          refreshOnCreate: false,
        });
        const dynamicVision = input.supportsImages ?? this.options.target.resolveVision?.() ?? this.options.target.vision;
        let registeredContextWindow: number | undefined;
        let registeredMaxTokens: number | undefined;
        if (this.options.target.builtin) {
          // A pi-owned provider (the ChatGPT subscription) brings its own models
          // and sign-in; registering Gitu's catalog over it would replace both.
          const signedIn = (await modelRuntime.listCredentials()).some((credential) => credential.providerId === this.options.target.providerId);
          if (!signedIn) {
            const label = this.options.target.providerId === 'anthropic' ? 'Claude Code' : 'ChatGPT';
            throw new LlmError(`Sign in to ${label} in Settings → Providers to use your subscription.`, { kind: 'auth' });
          }
        } else {
          const providerConfig = piProviderConfig({
            ...effectiveTarget,
            modelId: this.options.target.modelId,
            vision: dynamicVision,
          });
          registeredContextWindow = providerConfig.models?.[0]?.contextWindow;
          registeredMaxTokens = providerConfig.models?.[0]?.maxTokens;
          modelRuntime.registerProvider(this.options.target.providerId, providerConfig);
        }
        const model = modelRuntime.getModel(this.options.target.providerId, this.options.target.modelId);
        if (!model) {
          throw new LlmError(
            `The model "${this.options.target.modelId}" is not available from provider "${userFacingProviderId(this.options.target.providerId)}". Check the provider configuration.`,
            { kind: 'provider_unavailable' },
          );
        }
        const modelLimits = record(model);
        const effectiveContextWindow =
          registeredContextWindow ??
          (typeof modelLimits['contextWindow'] === 'number' && modelLimits['contextWindow'] > 0
            ? modelLimits['contextWindow']
            : piContextWindow(effectiveTarget.contextWindow, effectiveTarget.maxPromptChars));
        const effectiveMaxTokens =
          registeredMaxTokens ??
          (typeof modelLimits['maxTokens'] === 'number' && modelLimits['maxTokens'] > 0
            ? modelLimits['maxTokens']
            : DEFAULT_PI_MAX_TOKENS);
        const imageResizerAvailable = await (this.options.probeImageResizer ?? probePhotonResizer)();
        // Scale pi's automatic compaction threshold to the model's real context
        // window so compaction triggers cleanly when approaching full (~85%) and
        // before pi-ai's 15% safety margin can clamp max_tokens. If Pi's WASM
        // image resizer is unavailable, disable autoResize so valid images pass
        // through instead of being silently omitted.
        settingsManager.applyOverrides?.({
          compaction: {
            enabled: true,
            reserveTokens: piCompactionReserveTokens(effectiveContextWindow, effectiveMaxTokens),
          },
          ...(!imageResizerAvailable ? { images: { autoResize: false } } : {}),
        });
        const maxTranscriptChars = piMaxPromptChars(effectiveTarget, effectiveContextWindow);

        const resumed = input.threadId ? this.resumeSession(sdk, input.threadId, input.cwd, sessionsDir, maxTranscriptChars) : undefined;
        const sessionManager = resumed?.manager ?? sdk.SessionManager.create(input.cwd, sessionsDir);
        const sessionId = sessionManager.getSessionId();
        rememberSessionFile(sessionsDir, sessionId, sessionManager.getSessionFile());

        // The allowlist is exact: only tools this task declared are exposed.
        const declared = (input.tools ?? [])
          .map((tool) => record(tool))
          .filter((tool) => typeof tool['name'] === 'string' && tool['name'])
          .map((tool) => ({ name: String(tool['name']), description: String(tool['description'] ?? ''), schema: tool['inputSchema'] }));
        const exposed = new Set(declared.map((tool) => tool.name));
        const turnId = `pi-turn-${++this.turns}`;

        let events: Promise<void> = Promise.resolve();
        const emit = (method: string, params: NativeRecord): void => {
          events = events.then(() => input.onEvent(method, params)).catch(() => undefined);
        };

        const allowImages = dynamicVision !== false;
        const customTools: ToolDefinition[] = declared.map((tool) => ({
          name: tool.name,
          label: tool.name,
          description: tool.description,
          parameters: (tool.schema ?? { type: 'object', properties: {} }) as ToolDefinition['parameters'],
          // Read-only tools can run concurrently; side-effecting tools stay serial.
          executionMode: PARALLEL_SAFE_TOOLS.has(tool.name) ? 'parallel' : 'sequential',
          execute: async (toolCallId, params) => {
            toolExecuted = true;
            await events;
            const answer = await input.onRequest('item/tool/call', {
              callId: toolCallId,
              turnId,
              tool: tool.name,
              arguments: record(params),
            });
            return toToolResult(answer, allowImages);
          },
        }));

        const compactionExt = piCompactionExtension({
          getContext: (reason) => {
            const fromInput = input.config['compactionContext'] as GituCompactionContext | undefined;
            return fromInput ?? this.options.getCompactionContext?.(reason);
          },
          onCompacted: (result) => {
            this.options.onCompacted?.(result);
            emit('compaction/completed', result);
          },
          compactFn: this.options.compactFn,
          resolveAuxCompactionModel:
            this.options.resolveAuxCompactionModel ??
            (async () =>
              resolveConfiguredAuxCompactionModel(
                modelRuntime,
                this.options.target.providerId,
                this.options.target.modelId,
              )),
        });

        const resourceLoader = new sdk.DefaultResourceLoader({
          cwd: input.cwd,
          agentDir,
          settingsManager,
          // Gitu keeps building the prompt; this applies it as the session's own.
          systemPrompt: input.instructions,
          noExtensions: true,
          noSkills: true,
          noPromptTemplates: true,
          noThemes: true,
          noContextFiles: true,
          // Gitu owns MCP, so pi's built-in MCP extension must not also load one.
          disabledBuiltinExtensions: ['mcp'],
          extensionFactories: [
            piAdmissionExtension(exposed, this.options.onAdmission),
            compactionExt,
          ],
        });
        await resourceLoader.reload();

        const created = await sdk.createAgentSession({
          cwd: input.cwd,
          agentDir,
          modelRuntime,
          model,
          thinkingLevel: thinkingLevelFor(input.effort),
          noTools: 'builtin',
          tools: [...exposed],
          customTools,
          sessionManager,
          settingsManager,
          resourceLoader,
        });
        session = created.session;
        this.active = { session, sessionId, turnId };
        input.onThread(sessionId);
        input.onTurn(turnId);
        input.onSettings?.({ model: this.options.target.modelId, requestedEffort: input.effort, effectiveEffort: input.effort });

        let narration = '';
        let itemId = '';
        let lastError: unknown;
        const reasoningSanitizer = createReasoningStreamSanitizer();

        const flushReasoning = (): void => {
          const tail = reasoningSanitizer.flush();
          if (tail) emit('item/reasoning/delta', { itemId, delta: tail });
        };

        unsubscribe = session.subscribe((event: PiSessionEvent) => {
          const kind = String(event['type'] ?? '');
          if (kind === 'compaction_start') {
            emit('compaction/started', { reason: event['reason'] });
            return;
          }
          if (kind === 'compaction_end') {
            emit('compaction/completed', {
              reason: event['reason'],
              result: event['result'],
              aborted: event['aborted'],
              errorMessage: event['errorMessage'],
            });
            return;
          }
          if (kind === 'message_start') {
            const message = record(event['message']);
            if (message['role'] === 'assistant') {
              itemId = `pi-msg-${++this.messages}`;
              narration = '';
              reasoningSanitizer.reset();
              emit('item/started', { item: { type: 'agentMessage', id: itemId } });
            }
            return;
          }
          if (kind === 'message_update') {
            const update = record(event['assistantMessageEvent']);
            const updateType = String(update['type'] ?? '');
            if (updateType === 'thinking_start') {
              reasoningSanitizer.reset();
              emit('item/reasoning/started', { itemId });
              return;
            }
            if (updateType === 'thinking_end') {
              flushReasoning();
              emit('item/reasoning/completed', { itemId });
              return;
            }
            if (updateType === 'text_start' || updateType === 'toolcall_start') {
              flushReasoning();
              return;
            }
            const delta = typeof update['delta'] === 'string' ? update['delta'] : '';
            if (!delta) return;
            if (updateType === 'text_delta') {
              flushReasoning();
              narration += delta;
              emit('item/agentMessage/delta', { itemId, delta });
            } else if (updateType === 'thinking_delta') {
              const safeDelta = reasoningSanitizer.push(delta);
              if (safeDelta) emit('item/reasoning/delta', { itemId, delta: safeDelta });
            }
            return;
          }
          if (kind === 'message_end') {
            const message = record(event['message']);
            if (message['role'] !== 'assistant') return;
            flushReasoning();
            if (message['stopReason'] === 'error' && message['errorMessage']) {
              lastError = message['errorMessage'];
            }
            if (message['stopReason'] === 'aborted') {
              aborted = true;
            }
            // A message that called tools is commentary; the answer is the one
            // that did not. This is the same distinction Codex reported.
            emit('item/completed', {
              item: {
                type: 'agentMessage',
                id: itemId,
                text: assistantText(message, narration),
                phase: messageHasToolCall(message) ? 'commentary' : 'final_answer',
                ...(typeof message['stopReason'] === 'string' ? { stopReason: message['stopReason'] } : {}),
              },
            });
            if (message['usage']) input.onUsage?.(toUsage(record(message['usage'])));
            return;
          }
        });

        let aborted = false;
        onAbort = () => {
          aborted = true;
          void session?.abort().catch(() => {});
        };
        input.signal.addEventListener('abort', onAbort, { once: true });

        const images = allowImages ? toImages(input.images ?? []) : [];
        const resetNote = resumed?.droppedChars
          ? `CONTEXT RESET: the earlier transcript (${resumed.droppedChars.toLocaleString()} characters) was not resumed because sending it would exceed the provider's prompt limit. Continue from the task state in this message; completed work is saved.\n\n`
          : '';
        await session.prompt(resetNote + input.text, images.length ? { images } : undefined);
        await events;
        if (lastError) throw classifyPiError(lastError, this.options.target.providerId);
        return {
          threadId: sessionId,
          turnId,
          status: aborted || input.signal.aborted ? 'interrupted' : 'completed',
        };
      };

      try {
        return await executeOnce();
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        const isPikProvider =
          this.options.target.providerId === 'gitu-pikrouter' ||
          /pikrouter|pikprovider|(?:^|\/\/)(?:www\.)?pikpam\.com(?:\/|$)/i.test(this.options.target.baseUrl);
        const isFreeModelTarget = /(?:[:/-]free$|^big-pickle$)/i.test(this.options.target.modelId);
        if (
          isPikProvider &&
          isFreeModelTarget &&
          /429|rate[_ -]?limit|high demand|openrouter\/free/i.test(errText) &&
          !toolExecuted &&
          !input.signal.aborted
        ) {
          if (onAbort) {
            input.signal.removeEventListener('abort', onAbort);
            onAbort = undefined;
          }
          unsubscribe?.();
          unsubscribe = undefined;
          try {
            session?.dispose();
          } catch {
            /* ignore */
          }
          session = undefined;
          // Fall back to a model the router actually publishes, not a fixed id.
          const pikSpec = PROVIDERS['pikrouter'];
          const liveIds = pikSpec ? peekCachedLiveModels(pikSpec) : undefined;
          const fallback = pikSpec && liveIds?.length
            ? pickLiveDefaultModel(pikSpec, liveIds.map((id) => ({ id })))
            : '';
          if (!fallback || fallback === this.options.target.modelId) throw err;
          this.options.target.modelId = fallback;
          return await executeOnce();
        }
        throw err;
      }
    } catch (error) {
      if (input.signal.aborted) throw new LlmError('The model turn was stopped by the user.', { kind: 'aborted' });
      throw classifyPiError(error, this.options.target.providerId);
    } finally {
      if (onAbort) input.signal.removeEventListener('abort', onAbort);
      unsubscribe?.();
      this.active = undefined;
      try {
        session?.dispose();
      } catch {
        // The transcript is already on disk; a disposal failure must not mask
        // the turn's own outcome.
      }
      this.running = false;
    }
  }

  /** Resume the transcript recorded for this thread, never a fresh session —
   *  unless that transcript is already past the prompt ceiling, where resending
   *  it can only fail. Dropping it is the one request the provider accepts, and
   *  Gitu's saved task state carries the work forward. */
  private resumeSession(
    sdk: PiSdk,
    threadId: string,
    cwd: string,
    sessionsDir: string,
    maxTranscriptChars = PLATFORM_SAFETY_MAX_CHARS,
  ): { manager: PiSessionManager; droppedChars?: number } {
    const cacheKey = `${sessionsDir}\0${threadId}`;
    const cached = sessionFileCache.get(cacheKey);
    let file = cached && existsSync(cached) ? cached : undefined;
    if (!file) {
      if (cached) sessionFileCache.delete(cacheKey);
      file = sdk.SessionManager.findById(cwd, threadId, sessionsDir) ?? findSessionFileById(sessionsDir, threadId);
      if (file) rememberSessionFile(sessionsDir, threadId, file);
    }
    if (!file) {
      throw new LlmError('The saved session for this task no longer exists. Start an explicit new task.', { kind: 'protocol_error' });
    }
    const chars = transcriptChars(file);
    if (chars > maxTranscriptChars) {
      return { manager: sdk.SessionManager.create(cwd, sessionsDir), droppedChars: chars };
    }
    return { manager: sdk.SessionManager.open(file, sessionsDir, cwd) };
  }
}

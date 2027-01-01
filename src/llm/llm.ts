import { outputCapabilityFor, resolveOutputBudgetTokens, type OutputBudgetCapability } from './output-budget.js';
import type { ProviderCapabilities } from './providers.js';
import type { NativeTaskRuntime } from './native-task.js';
import { createReasoningStreamSanitizer, sanitizeVisibleReasoning } from './reasoning-sanitize.js';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | LlmContentPart[];
  /** Native calls and matching results stay associated across model rounds. */
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  /**
   * Provider-native reasoning trace that accompanied THIS assistant message.
   * DeepSeek's thinking mode requires the original `reasoning_content` to be
   * echoed back on every subsequent request that carries `tools`; suppressing
   * it makes the provider return HTTP 400. Adapters translate it to their own
   * wire field (e.g. `reasoning_content`) and only send it when the provider
   * actually supplied one — endpoints that do not use the field ignore it.
   */
  reasoningContent?: string;
}

export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type LlmActivityEvent =
  /**
   * `text` is the reasoning trace accumulated SO FAR, when the provider streams
   * one. Without it a reasoning model looked silent: the UI could show that
   * thinking had started but never what the model was working through, which is
   * exactly when a user most wants to see it.
   */
  | { type: 'reasoning'; text?: string }
  | { type: 'content' }
  | { type: 'tool' }
  | { type: 'status'; text: string };

export type LlmActivityHandler = (event: LlmActivityEvent) => void;

export interface LlmOptions {
  temperature?: number;
  json?: boolean;
  effort?: 'low' | 'medium' | 'high' | 'max';
  signal?: AbortSignal;
  /**
   * Max retries for a single transport call. The Agent Gitu resilience
   * coordinator owns production retries, so this deliberately defaults to 0.
   * It remains configurable for callers that use an LLM client directly.
   */
  retries?: number;
  /** Base backoff delay in ms between retries (doubles each attempt). Defaults to 1000. */
  retryDelayMs?: number;
  /** Called once per request with provider-reported token usage, when available. */
  onUsage?: (usage: LlmUsage) => void;
  /** Called when transport activity transitions (reasoning vs content vs tool deltas). */
  onActivity?: LlmActivityHandler;
  /** Provider-exposed thinking text or summaries, separate from answer deltas. */
  onReasoningDelta?: LlmDeltaHandler;
  /** Called before a mid-stream fallback to complete(): earlier partial deltas
   *  are void and the caller should reset any streamed-prose state. */
  onStreamReset?: () => void;
  /** A stable ID for one logical action-selection request. Never contains a secret. */
  logicalRequestId?: string;
  /** Absolute transport-attempt allowance left for this logical request. */
  maxTransportAttempts?: number;
  /** Preferred wire protocol. `native` is attempted only when tools are supplied. */
  protocolMode?: 'native' | 'structured_text' | 'text';
  /** Provider-neutral function definitions. Provider adapters own wire conversion. */
  tools?: LlmToolDefinition[];
  toolChoice?: 'auto' | 'required' | 'none';
  /**
   * Absolute output-budget request (pre-clamp) for the adaptive recovery path.
   * Ignored by transports that cannot express an output limit or that do not
   * know the model's ceiling — see src/llm/output-budget.ts.
   */
  outputBudgetTokens?: number;
  /** Enforce a caller's paid output reservation even when a model ceiling is unknown. */
  requireOutputLimit?:boolean;
  /** Enforce maximum context window token limit for provider-aware preflight. */
  maxContextTokens?: number;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

export type LlmDeltaHandler = (delta: string) => void;

/** A provider-neutral function tool offered by the Gitu harness. */
export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** A function call normalized from a provider response. */
export interface LlmToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmTurnMetadata {
  logicalRequestId?: string;
  providerRequestId?: string;
  retryAfterMs?: number;
  usage?: LlmUsage;
  reasoning?: string;
}

/**
 * The only shapes the agent is allowed to receive from a model. Keeping this
 * a discriminated union prevents ambiguous text + invalid-tool-call states
 * from reaching the executor.
 */
export type LlmTurnResult =
  | { kind: 'tool_calls'; calls: LlmToolCall[]; metadata: LlmTurnMetadata; preamble?: string }
  | { kind: 'text'; text: string; metadata: LlmTurnMetadata }
  | { kind: 'refusal'; reason: string; metadata: LlmTurnMetadata }
  | { kind: 'empty'; metadata: LlmTurnMetadata };

export interface LlmClient {
  readonly name: string;
  /** Present only when this provider owns the complete agent execution loop. */
  readonly nativeTask?: NativeTaskRuntime;
  /** Process-local cooldown bucket identifier. Never contains the credential itself. */
  readonly rateLimitKey?: string;
  /** Raw thinking trace from the last response, when the provider returns one. */
  lastReasoning?: string;
  complete(messages: LlmMessage[], opts?: LlmOptions): Promise<string>;
  completeStream(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string>;
  /** Optional structured turn API. Older/custom clients continue through the text adapter. */
  completeTurn?(messages: LlmMessage[], opts?: LlmOptions): Promise<LlmTurnResult>;
  completeTurnStream?(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<LlmTurnResult>;
}

export type LlmErrorKind =
  | 'rate_limit_temporary'
  | 'quota_exhausted'
  | 'billing'
  | 'auth'
  | 'access'
  | 'provider_unavailable'
  | 'streaming_incompatible'
  | 'network'
  | 'tool_protocol_incompatible'
  | 'protocol_error'
  | 'prompt_too_large'
  | 'aborted'
  | 'unknown';

export interface LlmErrorDetails {
  kind: LlmErrorKind;
  status?: number;
  retryAfterMs?: number;
  logicalRequestId?: string;
  providerRequestId?: string;
}

export class LlmError extends Error {
  readonly details: LlmErrorDetails;

  constructor(message: string, details: Partial<LlmErrorDetails> = {}) {
    super(message);
    this.name = 'LlmError';
    this.details = { kind: details.kind ?? 'unknown', ...details };
  }
}

/**
 * Adapt legacy text-only clients into the canonical turn protocol. This is
 * intentionally the one compatibility boundary: the executor only needs to
 * understand `LlmTurnResult`, regardless of model/provider response style.
 */
export async function requestLlmTurn(
  client: LlmClient,
  messages: LlmMessage[],
  opts: LlmOptions = {},
  onDelta?: LlmDeltaHandler,
): Promise<LlmTurnResult> {
  if (onDelta && client.completeTurnStream) return client.completeTurnStream(messages, opts, onDelta);
  if (!onDelta && client.completeTurn) return client.completeTurn(messages, opts);
  const text = onDelta
    ? await client.completeStream(messages, opts, onDelta)
    : await client.complete(messages, opts);
  return text.trim()
    ? { kind: 'text', text, metadata: { logicalRequestId: opts.logicalRequestId, reasoning: client.lastReasoning } }
    : { kind: 'empty', metadata: { logicalRequestId: opts.logicalRequestId, reasoning: client.lastReasoning } };
}

export type EffortLevel = 'low' | 'medium' | 'high' | 'max';

/**
 * DashScope's compatible mode exposes real effort budgets (thinking tokens),
 * so every level is genuinely distinct.  Generic OpenAI-compatible endpoints
 * only accept reasoning_effort low|medium|high; "max" collapses to "high"
 * there. DeepSeek's compatible API supports a distinct max effort and a
 * thinking-mode switch. Exported so the UI can label levels honestly per
 * provider.
 */
export type EffortStyle = 'dashscope' | 'deepseek' | 'openai';

export const DASHSCOPE_THINKING_BUDGETS: Record<EffortLevel, number> = {
  low: 1024,
  medium: 4096,
  high: 16384,
  max: 38912,
};

export function effortStyleFor(baseUrl: string): EffortStyle {
  if (/aliyuncs|dashscope/i.test(baseUrl)) return 'dashscope';
  if (/api\.deepseek\.com(?:\/|$)|pikrouter\.pikpam\.com|(?:^|\/\/)(?:www\.)?pikpam\.com(?:\/|$)|pikrouter/i.test(baseUrl)) return 'deepseek';
  return 'openai';
}

/** The wire-level value for an effort level on a given provider style. */
export function effortWireValue(effort: EffortLevel, style: EffortStyle): string {
  if (style === 'dashscope') return effort;
  // DeepSeek accepts low/high/max. Its API maps the compatibility value
  // "medium" to high, while max remains a distinct effort level.
  if (style === 'deepseek') return effort === 'medium' ? 'high' : effort;
  return effort === 'max' ? 'high' : effort;
}

export const PLATFORM_SAFETY_MAX_CHARS = 1_600_000;
export const PLATFORM_SAFETY_MAX_TOKENS = 400_000;
export const PROVIDER_SAFETY_LIMIT_CHARS = 2_000_000;

export interface PromptEstimateOptions {
  system?: string;
  tools?: LlmToolDefinition[];
  maxContextTokens?: number;
}

export function estimatePromptChars(
  messages: LlmMessage[],
  opts?: PromptEstimateOptions,
): number {
  let total = 0;
  if (typeof opts?.system === 'string') total += opts.system.length;
  if (Array.isArray(opts?.tools) && opts.tools.length > 0) total += JSON.stringify(opts.tools).length;
  for (const m of messages) {
    if (m.toolCalls?.length) total += JSON.stringify(m.toolCalls).length;
    if (typeof m.content === 'string') total += m.content.length;
    else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part.type === 'text') total += part.text.length;
        else if (part.type === 'image_url') total += Math.floor(part.image_url.url.length / 4);
      }
    }
    if (m.reasoningContent) total += m.reasoningContent.length;
    // Per-message framing overhead in serialized payload
    total += 30;
  }
  return total;
}

export function estimatePromptTokens(
  messages: LlmMessage[],
  opts?: PromptEstimateOptions,
): number {
  const chars = estimatePromptChars(messages, opts);
  const messageOverhead = messages.length * 4 + 3;
  const toolOverhead = opts?.tools?.length ? opts.tools.length * 15 : 0;
  return Math.ceil(chars / 3.5) + messageOverhead + toolOverhead;
}

const LLM_REQUEST_TIMEOUT_MS = 300_000;
const LLM_RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const LLM_DEFAULT_RETRIES = 0;
const LLM_RETRY_BASE_MS = 1_000;

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  const agg = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (agg) return agg([signal, timeout]);
  // Fallback for runtimes without AbortSignal.any (Node < 20.3): forward abort
  // manually so the hard request timeout ALWAYS applies instead of silently
  // degrading to socket timeouts.
  const controller = new AbortController();
  const forwardCallerAbort = (): void => controller.abort(signal.reason);
  if (signal.aborted) {
    controller.abort(signal.reason);
    return controller.signal;
  }
  signal.addEventListener('abort', forwardCallerAbort, { once: true });
  timeout.addEventListener(
    'abort',
    () => {
      signal.removeEventListener('abort', forwardCallerAbort);
      controller.abort(timeout.reason);
    },
    { once: true },
  );
  return controller.signal;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('LLM request aborted'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new Error('LLM request aborted'));
        },
        { once: true },
      );
    }
  });
}

/**
 * True only for a deliberate caller cancel (Stop). The per-request hard
 * timeout aborts with a TimeoutError whose message matches /abort/i — that
 * is a transport stall, retryable like any other network failure, and must
 * not be classified as an abort (which is fatal and never retried).
 */
function isCallerAbort(err: unknown, callerSignal: AbortSignal | undefined): boolean {
  const e = err as { name?: string; message?: string } | undefined;
  if (e?.name === 'TimeoutError' || /aborted due to timeout/i.test(e?.message ?? '')) return false;
  return Boolean(callerSignal?.aborted) || /abort/i.test(e?.message ?? '');
}

function usageNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

function parseUsage(value: unknown): LlmUsage | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const u = value as Record<string, unknown>;
  const input = usageNumber(u['prompt_tokens']) ?? usageNumber(u['input_tokens']);
  const output = usageNumber(u['completion_tokens']) ?? usageNumber(u['output_tokens']);
  if (input === undefined && output === undefined) return undefined;
  const details = u['prompt_tokens_details'];
  const cached =
    usageNumber(u['cached_tokens']) ??
    (typeof details === 'object' && details !== null ? usageNumber((details as Record<string, unknown>)['cached_tokens']) : undefined) ??
    usageNumber(u['prompt_cache_hit_tokens']);
  return { inputTokens: input ?? 0, outputTokens: output ?? 0, cachedTokens: cached ?? 0 };
}

function responseErrorParts(text: string): { message: string; type: string } {
  const trimmed = text.slice(0, 300);
  let message = trimmed;
  let type = '';
  try {
    const parsed = JSON.parse(text) as { error?: { type?: string; message?: string; metadata?: { provider_name?: string } }; message?: string; metadata?: { provider_name?: string } };
    const provider = parsed.error?.metadata?.provider_name || parsed.metadata?.provider_name;
    const baseMsg = parsed.error?.message || parsed.message;
    if (baseMsg) message = provider ? `${baseMsg} (upstream provider: ${provider})` : baseMsg;

    if (parsed.error?.type) type = parsed.error.type;
  } catch {
    /* keep raw text */
  }
  return { message, type };
}

function retryAfterMs(headers?: Headers): number | undefined {
  const raw = headers?.get('retry-after')?.trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(120_000, Math.round(seconds * 1000));
  const date = Date.parse(raw);
  return Number.isFinite(date) && date > Date.now() ? Math.min(120_000, date - Date.now()) : undefined;
}

/** Classify provider failures once, so retry/fallback policy never parses prose. */
export function classifyLlmHttpError(status: number, text: string, headers?: Headers): LlmError {
  const { message, type } = responseErrorParts(text);
  const retryAfter = retryAfterMs(headers);
  const lower = `${type} ${message}`.toLowerCase();
  const details = { status, retryAfterMs: retryAfter };
  if (
    type === 'FreeUsageLimitError' ||
    /free[- ]?(models?|usage)[- ]?(per|limit)|daily (?:quota|limit)|quota (?:exceeded|exhausted)|insufficient[_ -]quota/.test(lower)
  ) {
    return new LlmError(`LLM rate limited (HTTP ${status}): quota exhausted — ${message} — try again later, choose another configured model, or add capacity`, {
      ...details,
      kind: 'quota_exhausted',
    });
  }
  if (type === 'CreditsError' || /insufficient balance|no credits|billing|payment required/.test(lower)) {
    return new LlmError(`LLM HTTP ${status} (no credits): ${message} — this is a paid model; add credits or a subscription`, {
      ...details,
      kind: 'billing',
    });
  }
  if (status === 401 || /invalid[ _-]api[ _-]?key|unauthorized|authentication/.test(lower)) {
    return new LlmError(`LLM HTTP ${status} (authentication failed): ${message}`, { ...details, kind: 'auth' });
  }
  if (status === 403 || /access.*denied|not eligible|opt in|permission/.test(lower)) {
    return new LlmError(`LLM HTTP ${status} (model not available to you): ${message} — switch to a model your plan includes (free ones are marked "free")`, {
      ...details,
      kind: 'access',
    });
  }
  // Reasoning-state 400s (e.g. DeepSeek's thinking mode requires the previous
  // reasoning_content to be echoed when tools are carried) are NOT "tools are
  // unsupported": they mean the request state is wrong, not the protocol.
  // Classify them distinctly so the agent keeps native tool calling and
  // surfaces the fixable error instead of silently downgrading to JSON text.
  if (status === 400 && /reasoning_content|chain[- ]of[- ]thought/.test(lower)) {
    return new LlmError(`LLM protocol error (HTTP 400): ${message} — the provider rejected the thinking/tool state, not the tool protocol`, {
      ...details,
      kind: 'protocol_error',
    });
  }
  if (status === 400 || status === 413) {
    if (/2[,\s]?000[,\s]?000|safety limit|context.*(?:limit|length|exceeded)|prompt.*too (?:large|long)|maximum context/i.test(lower)) {
      return new LlmError(`LLM prompt exceeds provider safety limit (HTTP ${status}): ${message}`, {
        ...details,
        kind: 'prompt_too_large',
      });
    }
  }
  if (status === 400 && /(?:tool|function|schema|response_format|json schema|tool_choice)/.test(lower)) {
    return new LlmError(`LLM tool protocol is incompatible (HTTP 400): ${message}`, {
      ...details,
      kind: 'tool_protocol_incompatible',
    });
  }
  if (status === 429 || /rate[- ]limit|too many requests|overloaded/.test(lower)) {
    return new LlmError(`LLM rate limited (HTTP 429): ${message} — retrying is safe only after the provider cooldown`, {
      ...details,
      kind: 'rate_limit_temporary',
    });
  }
  if ([500, 502, 503, 504].includes(status) || type === 'server_error' || /unavailable|bad gateway|internal server error/.test(lower)) {
    return new LlmError(`LLM HTTP ${status} (upstream unavailable): ${message} — try again later or use a configured fallback`, { ...details, kind: 'provider_unavailable' });
  }
  return new LlmError(`LLM HTTP ${status}: ${message}`, details);
}

export function llmErrorMessage(status: number, text: string): string {
  const { message, type } = responseErrorParts(text);
  if (status === 429 || type === 'FreeUsageLimitError' || /rate limit/i.test(message)) {
    return `LLM rate limited (HTTP 429): ${message} — try again later or switch to a less busy model`;
  }
  if (type === 'CreditsError' || /insufficient balance/i.test(message)) {
    return `LLM HTTP ${status} (no credits): ${message} — this is a paid model; add credits or subscribe to use it`;
  }
  if (status === 403 || /access.*denied|not eligible|opt in/i.test(message)) {
    return `LLM HTTP 403 (model not available to you): ${message} — your plan/key can't use this model; switch to a model your plan includes (free ones are marked "free")`;
  }
  if (status === 503 || type === 'server_error' || /unavailable/i.test(message)) {
    return `LLM HTTP 503 (upstream unavailable): ${message} — try again later or pick a different model`;
  }
  return `LLM HTTP ${status}: ${message}`;
}

async function postChatCompletion(opts: {
  baseUrl: string;
  apiKey: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
  retries?: number;
  retryDelayMs?: number;
}): Promise<Response> {
  const maxRetries = opts.retries ?? LLM_DEFAULT_RETRIES;
  const baseDelay = opts.retryDelayMs ?? LLM_RETRY_BASE_MS;
  let res: Response | undefined;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let networkError: Error | undefined;
    try {
      res = await fetch(`${opts.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${opts.apiKey}`,
          ...(opts.baseUrl.includes('openrouter.ai') ? { 'HTTP-Referer': 'https://github.com/agent-gitu/agentgitu', 'X-Title': 'Agent Gitu' } : {}),
        },
        body: JSON.stringify(opts.body),
        signal: withTimeout(opts.signal, LLM_REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // Abort is a deliberate cancel — never retried.
      if (opts.signal?.aborted || /abort/i.test((err as Error)?.message ?? '')) throw err;
      networkError = err as Error;
    }
    if (!networkError) {
      if (!LLM_RETRYABLE_STATUS.has(res!.status) || attempt === maxRetries) return res!;
      // Respect server rate-limit hints when provided.
      const delay = computeBackoffMs(attempt, baseDelay, retryAfterMs(res!.headers));
      await sleep(delay, opts.signal);
      continue;
    }
    if (attempt === maxRetries) throw networkError;
    const delay = computeBackoffMs(attempt, baseDelay);
    await sleep(delay, opts.signal);
  }
  return res!;
}

/** Network-level failures worth retrying (vs auth/protocol errors). */
export function isRetryableNetworkError(err: Error | undefined): boolean {
  if (!err) return false;
  const code = (err as NodeJS.ErrnoException).code ?? '';
  return (
    ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code) ||
    /fetch failed|network|socket|timeout|timed out|premature close|connection (reset|refused|closed)|econnreset|econnrefused|etimedout|eai_again|enotfound|epipe|ehostunreach|enetunreach/i.test(err.message)
  );
}

/** Jittered exponential backoff; Retry-After is a minimum, never shortened. */
export function computeBackoffMs(attempt: number, baseDelayMs: number, retryAfterMs?: number): number {
  if (retryAfterMs !== undefined) {
    const minimum = Math.min(retryAfterMs, 120_000);
    return Math.max(250, Math.round(minimum * (1 + Math.random() * 0.25)));
  }
  const cap = Math.min(baseDelayMs * 2 ** attempt, 30_000);
  return Math.max(250, Math.round(cap * (0.75 + Math.random() * 0.5)));
}

export interface OpenAiCompatConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  rateLimitKey?: string;
  /** The model's known maximum output tokens (e.g. from the model catalog). */
  modelMaxOutputTokens?: number;
  capabilities?: ProviderCapabilities;
}

type CompatMessage = {
  content?: string | null;
  reasoning_content?: string;
  reasoning?: string;
  reasoning_details?: { type?: string; text?: string; summary?: string }[];
  refusal?: string;
  tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
};

function extractDeltaText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(part => typeof part === 'string' ? part : typeof (part as { text?: unknown })?.text === 'string' ? (part as { text: string }).text : '').join('');
  }
  return '';
}

/** Ignore encrypted blocks and signatures; aliases must not duplicate text. */
function compatReasoning(message: Pick<CompatMessage, 'reasoning_content' | 'reasoning' | 'reasoning_details'> | undefined): string {
  const details = message?.reasoning_details?.map(detail => detail.type === 'reasoning.text'
    ? detail.text ?? '' : detail.type === 'reasoning.summary' ? detail.summary ?? '' : '').join('');
  return details || message?.reasoning_content || message?.reasoning || '';
}

function objectArguments(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function normalizeCompatTurn(message: CompatMessage | undefined, opts: LlmOptions, usage?: LlmUsage): LlmTurnResult {
  const metadata: LlmTurnMetadata = {
    logicalRequestId: opts.logicalRequestId,
    usage,
    reasoning: compatReasoning(message) || undefined,
  };
  const calls = (message?.tool_calls ?? [])
    .map((call): LlmToolCall | undefined => {
      const name = call.function?.name;
      return typeof name === 'string' && name ? { id: call.id, name, arguments: objectArguments(call.function?.arguments) } : undefined;
    })
    .filter((call): call is LlmToolCall => Boolean(call));
  if (calls.length > 0) {
    const preamble = typeof message?.content === 'string' && message.content.trim() ? message.content : undefined;
    return { kind: 'tool_calls', calls, metadata, ...(preamble ? { preamble } : {}) };
  }
  if (typeof message?.refusal === 'string' && message.refusal.trim()) return { kind: 'refusal', reason: message.refusal, metadata };
  if (typeof message?.content === 'string' && message.content.trim()) return { kind: 'text', text: message.content, metadata };
  return { kind: 'empty', metadata };
}

function turnAsText(turn: LlmTurnResult): string {
  if (turn.kind === 'text') return turn.text;
  if (turn.kind === 'refusal') return turn.reason;
  if (turn.kind === 'tool_calls') return turn.preamble ?? '';
  return '';
}

export class OpenAiCompatClient implements LlmClient {
  readonly name: string;
  readonly rateLimitKey?: string;
  lastReasoning?: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly modelMaxOutputTokens: number | undefined;
  private readonly outputCapability: OutputBudgetCapability;
  private readonly capabilities?: ProviderCapabilities;

  constructor(config: OpenAiCompatConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.model = config.model ?? 'gpt-4.1-mini';
    this.name = `openai-compat:${this.model}`;
    this.rateLimitKey = config.rateLimitKey;
    this.modelMaxOutputTokens = config.modelMaxOutputTokens;
    this.outputCapability = outputCapabilityFor(effortStyleFor(this.baseUrl), this.model);
    this.capabilities = config.capabilities;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): OpenAiCompatClient | undefined {
    const apiKey = env['HERMES_API_KEY'] ?? env['OPENAI_API_KEY'];
    if (!apiKey) return undefined;
    return new OpenAiCompatClient({
      apiKey,
      baseUrl: env['HERMES_BASE_URL'] ?? env['OPENAI_BASE_URL'],
      model: env['HERMES_MODEL'] ?? env['OPENAI_MODEL'],
    });
  }

  async completeTurn(messages: LlmMessage[], opts: LlmOptions = {}): Promise<LlmTurnResult> {
    const promptChars = estimatePromptChars(messages);
    if (promptChars > PLATFORM_SAFETY_MAX_CHARS) {
      throw new LlmError(
        `Preflight check failed: model request (${promptChars.toLocaleString()} characters) exceeds safety limit (${PLATFORM_SAFETY_MAX_CHARS.toLocaleString()} characters). Request blocked before submission to protect provider safety.`,
        { kind: 'prompt_too_large', logicalRequestId: opts.logicalRequestId },
      );
    }
    opts.onActivity?.({ type: 'reasoning' });
    const body = this.buildBody(messages, opts, false);
    let res: Response;
    try {
      res = await postChatCompletion({
        baseUrl: this.baseUrl,
        apiKey: this.apiKey,
        body,
        signal: opts.signal,
        retries: opts.retries,
        retryDelayMs: opts.retryDelayMs,
      });
    } catch (err) {
      const aborted = isCallerAbort(err, opts.signal);
      throw new LlmError(`LLM request failed: ${(err as Error).message}`, { kind: aborted ? 'aborted' : 'network', logicalRequestId: opts.logicalRequestId });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const error = classifyLlmHttpError(res.status, text, res.headers);
      throw new LlmError(error.message, { ...error.details, logicalRequestId: opts.logicalRequestId, providerRequestId: res.headers.get('x-request-id') ?? undefined });
    }
    const data = (await res.json()) as { choices?: { message?: CompatMessage }[]; usage?: unknown; id?: string };
    const usage = parseUsage(data.usage);
    if (usage && opts.onUsage) opts.onUsage(usage);
    const turn = normalizeCompatTurn(data.choices?.[0]?.message, opts, usage);
    turn.metadata.providerRequestId = typeof data.id === 'string' ? data.id : undefined;
    this.lastReasoning = turn.metadata.reasoning;
    // Non-streaming turn: the trace is only known once, at the end.
    if (turn.metadata.reasoning) {
      opts.onReasoningDelta?.(turn.metadata.reasoning);
      opts.onActivity?.({ type: 'reasoning', text: turn.metadata.reasoning });
    }
    return turn;
  }

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    return turnAsText(await this.completeTurn(messages, opts));
  }

  private buildBody(messages: LlmMessage[], opts: LlmOptions, stream: boolean): Record<string, unknown> {
    const style = effortStyleFor(this.baseUrl);
    const nativeCallIds = new Set<string>();
    if (opts.protocolMode === 'native') {
      // A compacted or paused exchange may be incomplete. Replay only complete
      // groups; the remaining observations still reach the model as plain text.
      for (const [index, message] of messages.entries()) {
        if (!message.toolCalls?.length) continue;
        const results = messages.slice(index + 1, index + 1 + message.toolCalls.length);
        if (results.every(item => item.role === 'tool') && message.toolCalls.every(call => call.id && results.some(item => item.toolCallId === call.id))) {
          for (const call of message.toolCalls) nativeCallIds.add(call.id!);
        }
      }
    }
    const body: Record<string, unknown> = {
      model: this.model,
      messages: messages.map((message) => this.toWireMessage(message, nativeCallIds)),
      temperature: opts.temperature ?? 0.2,
    };
    if (stream) {
      body['stream'] = true;
      if (opts.onUsage) body['stream_options'] = { include_usage: true };
    }
    if (opts.json) body['response_format'] = { type: 'json_object' };
    if (/\/\/openrouter\.ai(?:\/|$)/i.test(this.baseUrl)) { body['provider'] = { allow_fallbacks: true, ...(typeof body['provider'] === 'object' && body['provider'] ? (body['provider'] as Record<string, unknown>) : {}) }; }
    if (opts.onReasoningDelta && /\/\/openrouter\.ai(?:\/|$)/i.test(this.baseUrl)) {
      body['reasoning'] = { exclude: false, ...(opts.effort ? { effort: effortWireValue(opts.effort, 'openai') } : { enabled: true }) };
    }
    if (opts.onReasoningDelta && /\/\/generativelanguage\.googleapis\.com(?:\/|$)/i.test(this.baseUrl) && /^gemini-(?:2\.5|[3-9])/.test(this.model)) {
      body['extra_body'] = { google: { thinking_config: { include_thoughts: true } } };
    }
    if (opts.protocolMode === 'native' && opts.tools && opts.tools.length > 0) {
      body['tools'] = opts.tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }));
      const requestedChoice = opts.toolChoice ?? 'auto';
      // DeepSeek returns HTTP 400 for tool_choice "required" while thinking
      // mode is on, and thinking cannot be disabled for this call without
      // losing the reasoning trace the loop depends on — so soften the choice
      // to "auto". The action prompt still asks for a tool call, and the
      // protocol-repair layer covers a prose reply.
      body['tool_choice'] = style === 'deepseek' && requestedChoice === 'required' ? 'auto' : requestedChoice;
    }
    if (opts.effort) {
      if (style === 'dashscope') {
        body['enable_thinking'] = opts.effort !== 'low';
        body['thinking_budget'] = DASHSCOPE_THINKING_BUDGETS[opts.effort];
      } else if (style === 'deepseek') {
        // DeepSeek thinking is enabled by default, but make it explicit so
        // direct-API requests retain the requested reasoning effort across
        // provider changes and compatible SDK implementations.
        body['thinking'] = { type: 'enabled' };
        // Only DeepSeek's own API documents a distinct "max" effort. Routers
        // (PikRouter and other compatible proxies) front arbitrary upstream
        // models that reject it with a 400, so they get the highest value
        // every OpenAI-compatible upstream accepts.
        body['reasoning_effort'] = effortWireValue(
          opts.effort,
          /api\.deepseek\.com(?:\/|$)/i.test(this.baseUrl) ? 'deepseek' : 'openai',
        );
      } else if (!body['reasoning']) {
        body['reasoning_effort'] = effortWireValue(opts.effort, 'openai');
      }
    }
    // UniversalOutputBudgetPolicy: reserve room for the final action when
    // reasoning shares the completion budget, clamped to the model's known
    // ceiling. Unknown ceiling → no field at all (never guess aggressively).
    const budgetTokens = resolveOutputBudgetTokens({
      effort: opts.effort,
      capability: this.outputCapability,
      overrideTokens: opts.outputBudgetTokens,
      modelMaxOutputTokens: this.modelMaxOutputTokens,
    })??(opts.requireOutputLimit?opts.outputBudgetTokens:undefined);
    if (budgetTokens !== undefined) {
      body[this.outputCapability.field] = budgetTokens;
    }
    return body;
  }

  /**
   * Translate internal message records into the provider's wire shape. The
   * internal carrier field (reasoningContent) is NOT a valid chat field —
   * without this mapping the raw object would leak a camelCase key onto the
   * wire and get rejected. Assistant history keeps its reasoning trace so
   * DeepSeek-style thinking loops receive the state they require across turns.
   *
   * Native exchanges are replayed only with all matching results. Text-only
   * endpoints and incomplete compacted groups receive the same actions and
   * observations as text, without orphaned call IDs.
   */
  private toWireMessage(message: LlmMessage, nativeCallIds: Set<string>): Record<string, unknown> {
    const nativeCalls = message.toolCalls?.length && message.toolCalls.every(call => call.id && nativeCallIds.has(call.id));
    const nativeResult = message.role === 'tool' && message.toolCallId && nativeCallIds.has(message.toolCallId);
    const callsAsText = message.toolCalls && !nativeCalls
      ? message.toolCalls.map(call => `<tool>${JSON.stringify({ name: call.name, params: call.arguments })}</tool>`).join('\n') : '';
    const textContent = (content: LlmMessage['content']): string =>
      typeof content === 'string' || content == null
        ? (content ?? '')
        : content.map(p => p.type === 'text' ? p.text : '').join('\n');
    // Image parts must stay on the wire as OpenAI-style content arrays; flattening
    // them to '' silently drops a screenshot the model was told to look at.
    const wireContent = (): string | Record<string, unknown>[] => {
      if (message.role !== 'user' || !Array.isArray(message.content)) return textContent(message.content);
      const parts: Record<string, unknown>[] = message.content.map(p =>
        p.type === 'text'
          ? { type: 'text', text: p.text }
          : { type: 'image_url', image_url: { url: p.image_url.url } });
      return parts.some(p => p['type'] === 'image_url') ? parts : textContent(message.content);
    };
    const wire: Record<string, unknown> = {
      role: message.role === 'tool' && !nativeResult ? 'user' : message.role,
      content: callsAsText ? `${textContent(message.content)}\n${callsAsText}` : wireContent(),
    };
    if (nativeCalls) wire['tool_calls'] = message.toolCalls!.map(call => ({ id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } }));
    if (nativeResult) wire['tool_call_id'] = message.toolCallId;
    if (message.role === 'assistant' && message.reasoningContent) {
      wire['reasoning_content'] = message.reasoningContent;
    }
    return wire;
  }

  async completeStream(
    messages: LlmMessage[],
    opts: LlmOptions = {},
    onDelta: LlmDeltaHandler,
  ): Promise<string> {
    const promptChars = estimatePromptChars(messages);
    if (promptChars > PLATFORM_SAFETY_MAX_CHARS) {
      throw new LlmError(
        `Preflight check failed: model request (${promptChars.toLocaleString()} characters) exceeds safety limit (${PLATFORM_SAFETY_MAX_CHARS.toLocaleString()} characters). Request blocked before submission to protect provider safety.`,
        { kind: 'prompt_too_large', logicalRequestId: opts.logicalRequestId },
      );
    }
    const body = this.buildBody(messages, opts, true);
    let res: Response;
    try {
      res = await postChatCompletion({
        baseUrl: this.baseUrl,
        apiKey: this.apiKey,
        body,
        signal: opts.signal,
        retries: opts.retries,
        retryDelayMs: opts.retryDelayMs,
      });
    } catch (err) {
      const aborted = isCallerAbort(err, opts.signal);
      throw new LlmError(`LLM request failed: ${(err as Error).message}`, { kind: aborted ? 'aborted' : 'network', logicalRequestId: opts.logicalRequestId });
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      if (!res.ok) {
        const error = classifyLlmHttpError(res.status, text, res.headers);
        throw new LlmError(error.message, { ...error.details, logicalRequestId: opts.logicalRequestId, providerRequestId: res.headers.get('x-request-id') ?? undefined });
      }
      // A logical request is governed by the shared resilience coordinator.
      // Do not hide another HTTP call here: doing so would make the coordinator
      // unable to enforce its absolute transport-attempt budget. The caller can
      // explicitly downgrade this one request to non-streaming mode instead.
      if (opts.logicalRequestId) {
        throw new LlmError('LLM streaming is not supported by this endpoint', {
          kind: 'streaming_incompatible',
          logicalRequestId: opts.logicalRequestId,
        });
      }
      // Direct legacy callers retain the historical convenience fallback.
      return this.complete(messages, opts);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let reasoning = '';
    let streamUsage: LlmUsage | undefined;
    let sawEvent = false;
    let streamFailed = false;
    let forwardedAnyDelta = false;
    const reasoningSanitizer = createReasoningStreamSanitizer();
    const flushVisibleReasoning = (): void => {
      const tail = reasoningSanitizer.flush();
      if (tail) {
        opts.onReasoningDelta?.(tail);
        opts.onActivity?.({ type: 'reasoning', text: sanitizeVisibleReasoning(reasoning) || undefined });
      }
    };
    // One SSE line = one `data:` event. Shared by the chunked loop and the
    // end-of-stream flush so the FINAL event is parsed even when the stream
    // closes without a trailing newline (proxies do this) — its bytes are the
    // tail of the response, e.g. the closing braces of a JSON action.
    const handleLine = (rawLine: string): void => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        sawEvent = true;
        return;
      }
      try {
        const json = JSON.parse(payload) as {
          choices?: { delta?: CompatMessage; message?: CompatMessage }[];
          usage?: unknown;
        };
        sawEvent = true;
        const delta = extractDeltaText(json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content);
        if (delta) {
          flushVisibleReasoning();
          full += delta;
          opts.onActivity?.({ type: 'content' });
          onDelta(delta);
          forwardedAnyDelta = true;
        }
        const reasonDelta = compatReasoning(json.choices?.[0]?.delta ?? json.choices?.[0]?.message);
        if (reasonDelta) {
          reasoning += reasonDelta;
          const safeDelta = reasoningSanitizer.push(reasonDelta);
          if (safeDelta) opts.onReasoningDelta?.(safeDelta);
          const visibleSoFar = sanitizeVisibleReasoning(reasoning);
          opts.onActivity?.({ type: 'reasoning', ...(visibleSoFar ? { text: visibleSoFar } : {}) });
        }
        const chunkUsage = parseUsage(json.usage);
        if (chunkUsage) streamUsage = chunkUsage;
      } catch {
        /* partial line */
      }
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          handleLine(line);
        }
      }
      // Flush the decoder's pending multi-byte sequence, then the final
      // unterminated line if any.
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
      flushVisibleReasoning();
    } catch {
      // The connection died mid-stream; the content we already forwarded is
      // unreliable, so retry as a single completion instead of returning a
      // truncated answer.
      streamFailed = true;
    }
    if (streamFailed || !sawEvent) {
      // Only fall back when the stream itself was broken or unsupported.  A
      // healthy stream that produced reasoning-only or empty content must NOT
      // trigger a second (paid) completion request.
      // If partial deltas were already delivered, tell the caller so it can
      // reset its streamed-prose state — otherwise the full text from the
      // fallback overlaps what the user already saw.
      if (forwardedAnyDelta || reasoning) opts.onStreamReset?.();
      if (opts.logicalRequestId) {
        throw new LlmError('LLM streaming response was incomplete or unsupported', {
          kind: 'streaming_incompatible',
          logicalRequestId: opts.logicalRequestId,
        });
      }
      return this.complete(messages, opts);
    }
    this.lastReasoning = reasoning || undefined;
    if (streamUsage && opts.onUsage) opts.onUsage(streamUsage);
    return full;
  }

  private async completeTurnStreamNative(
    messages: LlmMessage[],
    opts: LlmOptions = {},
    onDelta: LlmDeltaHandler,
  ): Promise<LlmTurnResult> {
    const body = this.buildBody(messages, opts, true);
    let res: Response;
    try {
      res = await postChatCompletion({
        baseUrl: this.baseUrl,
        apiKey: this.apiKey,
        body,
        signal: opts.signal,
        retries: opts.retries,
        retryDelayMs: opts.retryDelayMs,
      });
    } catch (err) {
      const aborted = isCallerAbort(err, opts.signal);
      throw new LlmError(`LLM request failed: ${(err as Error).message}`, { kind: aborted ? 'aborted' : 'network', logicalRequestId: opts.logicalRequestId });
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      if (!res.ok) {
        const error = classifyLlmHttpError(res.status, text, res.headers);
        throw new LlmError(error.message, { ...error.details, logicalRequestId: opts.logicalRequestId, providerRequestId: res.headers.get('x-request-id') ?? undefined });
      }
      if (opts.logicalRequestId) {
        throw new LlmError('LLM streaming is not supported by this endpoint', {
          kind: 'streaming_incompatible',
          logicalRequestId: opts.logicalRequestId,
        });
      }
      return this.completeTurn(messages, opts);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let reasoning = '';
    let refusal = '';
    let streamUsage: LlmUsage | undefined;
    let sawEvent = false;
    let streamFailed = false;
    let forwardedAnyDelta = false;
    let providerRequestId = res.headers.get('x-request-id') ?? undefined;
    const toolCallsMap = new Map<number, { id?: string; name?: string; arguments: string }>();
    const reasoningSanitizer = createReasoningStreamSanitizer();
    const flushVisibleReasoning = (): void => {
      const tail = reasoningSanitizer.flush();
      if (tail) {
        opts.onReasoningDelta?.(tail);
        opts.onActivity?.({ type: 'reasoning', text: sanitizeVisibleReasoning(reasoning) || undefined });
      }
    };

    const handleLine = (rawLine: string): void => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        sawEvent = true;
        return;
      }
      try {
        const json = JSON.parse(payload) as {
          id?: string;
          choices?: {
            delta?: {
              content?: string | null;
              reasoning_content?: string;
              reasoning?: string;
              reasoning_details?: CompatMessage['reasoning_details'];
              refusal?: string;
              tool_calls?: {
                index?: number;
                id?: string;
                type?: string;
                function?: { name?: string; arguments?: string };
              }[];
            };
            message?: {
              content?: string | null;
              reasoning_content?: string;
              reasoning?: string;
              reasoning_details?: CompatMessage['reasoning_details'];
              refusal?: string;
              tool_calls?: {
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }[];
            };
          }[];
          usage?: unknown;
        };
        sawEvent = true;
        if (typeof json.id === 'string') providerRequestId = json.id;
        const choice = json.choices?.[0];
        const reasonDelta = compatReasoning(choice?.delta ?? choice?.message);
        if (reasonDelta) {
          reasoning += reasonDelta;
          const safeDelta = reasoningSanitizer.push(reasonDelta);
          if (safeDelta) opts.onReasoningDelta?.(safeDelta);
          const visibleSoFar = sanitizeVisibleReasoning(reasoning);
          opts.onActivity?.({ type: 'reasoning', ...(visibleSoFar ? { text: visibleSoFar } : {}) });
        }
        const textDelta = extractDeltaText(choice?.delta?.content ?? choice?.message?.content);
        if (textDelta) {
          flushVisibleReasoning();
          full += textDelta;
          opts.onActivity?.({ type: 'content' });
          onDelta(textDelta);
          forwardedAnyDelta = true;
        }
        const refusalDelta = (choice?.delta as { refusal?: string })?.refusal ?? (choice?.message as { refusal?: string })?.refusal;
        if (refusalDelta) refusal += refusalDelta;

        const toolCalls = choice?.delta?.tool_calls ?? choice?.message?.tool_calls;
        if (Array.isArray(toolCalls) && toolCalls.length > 0) {
          flushVisibleReasoning();
          opts.onActivity?.({ type: 'tool' });
          for (let i = 0; i < toolCalls.length; i++) {
            const tc = toolCalls[i]!;
            const idx = tc.index ?? i;
            let current = toolCallsMap.get(idx);
            if (!current) {
              current = { id: tc.id, name: tc.function?.name, arguments: tc.function?.arguments ?? '' };
              toolCallsMap.set(idx, current);
            } else {
              if (tc.id) current.id = tc.id;
              if (tc.function?.name) current.name = (current.name ?? '') + tc.function.name;
              if (tc.function?.arguments) current.arguments += tc.function.arguments;
            }
          }
        }
        const chunkUsage = parseUsage(json.usage);
        if (chunkUsage) streamUsage = chunkUsage;
      } catch {
        /* partial line */
      }
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          handleLine(line);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
      flushVisibleReasoning();
    } catch {
      streamFailed = true;
    }

    if (streamFailed || !sawEvent) {
      if (forwardedAnyDelta || reasoning) opts.onStreamReset?.();
      if (opts.logicalRequestId) {
        throw new LlmError('LLM streaming response was incomplete or unsupported', {
          kind: 'streaming_incompatible',
          logicalRequestId: opts.logicalRequestId,
        });
      }
      return this.completeTurn(messages, opts);
    }

    this.lastReasoning = reasoning || undefined;
    if (streamUsage && opts.onUsage) opts.onUsage(streamUsage);

    const metadata: LlmTurnMetadata = {
      logicalRequestId: opts.logicalRequestId,
      providerRequestId,
      usage: streamUsage,
      reasoning: this.lastReasoning,
    };

    const sortedIndices = Array.from(toolCallsMap.keys()).sort((a, b) => a - b);
    const calls: LlmToolCall[] = [];
    for (const idx of sortedIndices) {
      const item = toolCallsMap.get(idx);
      if (item && item.name) {
        calls.push({
          ...(item.id ? { id: item.id } : {}),
          name: item.name,
          arguments: objectArguments(item.arguments),
        });
      }
    }

    if (calls.length > 0) {
      const preamble = full.trim() ? full : undefined;
      return { kind: 'tool_calls', calls, metadata, ...(preamble ? { preamble } : {}) };
    }
    if (refusal.trim()) return { kind: 'refusal', reason: refusal, metadata };
    if (full.trim()) return { kind: 'text', text: full, metadata };
    return { kind: 'empty', metadata };
  }

  async completeTurnStream(
    messages: LlmMessage[],
    opts: LlmOptions = {},
    onDelta: LlmDeltaHandler,
  ): Promise<LlmTurnResult> {
    // Chat-completions tool-call deltas vary materially between compatible
    // providers. When streamingTools capability is set, we stream native deltas.
    // Otherwise, a single non-stream native request gives the normalizer a
    // complete call object.
    if (opts.protocolMode === 'native' && opts.tools?.length) {
      if (this.capabilities?.streamingTools) {
        return this.completeTurnStreamNative(messages, opts, onDelta);
      }
      return this.completeTurn(messages, opts);
    }
    const text = await this.completeStream(messages, opts, onDelta);
    return text.trim()
      ? { kind: 'text', text, metadata: { logicalRequestId: opts.logicalRequestId, reasoning: this.lastReasoning } }
      : { kind: 'empty', metadata: { logicalRequestId: opts.logicalRequestId, reasoning: this.lastReasoning } };
  }
}

/**
 * Delegates to another client while observing token usage. The callback fires
 * once per request (with undefined when the provider reports no usage), so
 * callers can count messages and accumulate tokens without touching agents.
 */
export class UsageTrackingClient implements LlmClient {
  readonly name: string;

  constructor(
    private readonly inner: LlmClient,
    private readonly onCall: (usage: LlmUsage | undefined) => void,
  ) {
    this.name = inner.name;
  }

  get lastReasoning(): string | undefined {
    return this.inner.lastReasoning;
  }

  get rateLimitKey(): string | undefined {
    return this.inner.rateLimitKey;
  }

  get nativeTask(): NativeTaskRuntime | undefined {
    const runtime = this.inner.nativeTask;
    if (!runtime) return undefined;
    return {
      mode: runtime.mode,
      steer: runtime.steer?.bind(runtime),
      runTurn: input => runtime.runTurn({ ...input, onUsage: usage => { this.onCall(usage); input.onUsage?.(usage); } }),
    };
  }

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    let seen = false;
    const out = await this.inner.complete(messages, {
      ...opts,
      onUsage: (usage) => {
        seen = true;
        this.onCall(usage);
      },
    });
    if (!seen) this.onCall(undefined);
    return out;
  }

  async completeStream(messages: LlmMessage[], opts: LlmOptions = {}, onDelta: LlmDeltaHandler): Promise<string> {
    if (typeof this.inner.completeStream !== 'function') {
      const out = await this.complete(messages, opts);
      if (out) onDelta(out);
      return out;
    }
    let seen = false;
    const out = await this.inner.completeStream(
      messages,
      {
        ...opts,
        onUsage: (usage) => {
          seen = true;
          this.onCall(usage);
        },
      },
      onDelta,
    );
    if (!seen) this.onCall(undefined);
    return out;
  }

  async completeTurn(messages: LlmMessage[], opts: LlmOptions = {}): Promise<LlmTurnResult> {
    let seen = false;
    const tracked = {
      ...opts,
      onUsage: (usage: LlmUsage) => {
        seen = true;
        this.onCall(usage);
      },
    };
    const out = this.inner.completeTurn
      ? await this.inner.completeTurn(messages, tracked)
      : await requestLlmTurn(this.inner, messages, tracked);
    if (!seen) this.onCall(out.metadata.usage);
    return out;
  }

  async completeTurnStream(messages: LlmMessage[], opts: LlmOptions = {}, onDelta: LlmDeltaHandler): Promise<LlmTurnResult> {
    let seen = false;
    const tracked = {
      ...opts,
      onUsage: (usage: LlmUsage) => {
        seen = true;
        this.onCall(usage);
      },
    };
    const out = this.inner.completeTurnStream
      ? await this.inner.completeTurnStream(messages, tracked, onDelta)
      : await requestLlmTurn(this.inner, messages, tracked, onDelta);
    if (!seen) this.onCall(out.metadata.usage);
    return out;
  }
}

export class ScriptedMockLlm implements LlmClient {
  readonly name = 'mock';
  private call = 0;

  constructor(private readonly responses: ((call: number, messages: LlmMessage[]) => string)[]) {}

  private scripted(messages: LlmMessage[]): string {
    const fn = this.responses[Math.min(this.call, this.responses.length - 1)];
    this.call += 1;
    return fn ? fn(this.call - 1, messages) : JSON.stringify({ thought: 'nothing left', action: { type: 'request_block', reason: 'script exhausted' } });
  }

  async complete(messages: LlmMessage[]): Promise<string> {
    return this.scripted(messages);
  }

  async completeStream(messages: LlmMessage[], _opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string> {
    const full = this.scripted(messages);
    const chunk = 48;
    for (let i = 0; i < full.length; i += chunk) {
      onDelta(full.slice(i, i + chunk));
      await new Promise((r) => setTimeout(r, 5));
    }
    return full;
  }
}

/**
 * DeepSeek emits DSML both compact (`<|DSML|invoke>`) and spaced
 * (`<| DSML | invoke >`), and sometimes closes parameters as `<| DSML | parameter>`
 * without a slash. Normalize every dialect onto the compact, slash-closed form the
 * parsers below expect so one implementation understands all of them.
 */
export function compactDialectMarkers(text: string): string {
  return text
    .replace(
      /<\s*(\/)?\s*[|｜]+\s*([A-Za-z_]\w*)\s*[|｜]+\s*/g,
      (_match, slash: string | undefined, word: string) => `<${slash ?? ''}|${word}|`,
    )
    .replace(/<((?:\|[^|<>]*\|)?(?:[\w]+:)?)parameter\s*>/gi, '</$1parameter>');
}

const XML_CALL_MARKERS = [
  '<dots_function_call',
  '<function_calls',
  '<function_call',
  '<tool_calls',
  '<tool_call',
  '<antml:invoke',
  '<invoke',
  // DeepSeek V3.2 streams tool calls as DSML markup in the text channel:
  //   <|DSML|tool_calls>\n<|DSML|invoke name="x">…</|DSML|invoke>\n</|DSML|tool_calls>
  // Without these markers the markup was streamed verbatim to the user and
  // never parsed into an action.
  '<| DSML', // spaced dialect DeepSeek also renders: `<| DSML | invoke ...>`
  '<|DSML|calls', // shorter wrapper variant DeepSeek also emits
  '<|DSML|tool_calls',
  '<|DSML|tool_call',
  '<|DSML|function_calls',
  '<|DSML|function_call',
  '<|DSML|invoke',
  '<json>',
];

export function findXmlCallStart(text: string): number {
  let best = /<\s*\/?\s*[|｜]+\s*DSML\s*[|｜]+/i.exec(text)?.index ?? -1;
  for (const marker of XML_CALL_MARKERS) {
    const at = text.indexOf(marker);
    if (at >= 0 && (best < 0 || at < best)) best = at;
  }
  return best;
}

export function xmlMarkerHoldBack(text: string): number {
  let hold = text.match(/<\s*[|｜]+\s*[A-Za-z_]*\s*[|｜]*\s*$/)?.[0].length ?? 0;
  for (const marker of XML_CALL_MARKERS) {
    for (let prefix = 1; prefix < marker.length; prefix++) {
      if (text.endsWith(marker.slice(0, prefix))) hold = Math.max(hold, prefix);
    }
  }
  return hold;
}

export function parseXmlFunctionCall(text: string): Record<string, unknown> | undefined {
  text = compactDialectMarkers(text);
  const start = findXmlCallStart(text);
  if (start < 0) return undefined;
  const block = text.slice(start);
  // The tag name may carry a pipe-delimited dialect prefix (`<|DSML|invoke`),
  // an XML namespace (`<antml:invoke`) or neither (`<invoke`).
  const invoke = block.match(/<(?:\|[^|<>]*\|)?(?:[\w]+:)?(?:invoke|function|function_call|tool_call|tool)\s+name\s*=\s*"([^"]+)"[^>]*>([\s\S]*)/i);
  if (!invoke || !invoke[1] || invoke[2] === undefined) return undefined;
  const name = invoke[1];
  const body = (invoke[2] as string).split(/<\/(?:\|[^|<>]*\|)?(?:[\w]+:)?(?:invoke|function|function_call|tool_call|tool)\s*>/i)[0]!;
  const params: Record<string, unknown> = {};
  const paramRe = /<(?:\|[^|<>]*\|)?(?:[\w]+:)?parameter\s+name\s*=\s*"([^"]+)"([^>]*)>([\s\S]*?)<\/?(?:\|[^|<>]*\|)?(?:[\w]+:)?parameter\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = paramRe.exec(body))) {
    if (!match[1] || match[3] === undefined) continue;
    const key = match[1];
    const rawValue = (match[3] as string).trim();
    if (/\bstring\s*=\s*["']true["']/i.test(match[2] ?? '')) {
      params[key] = rawValue;
      continue;
    }
    try {
      params[key] = JSON.parse(rawValue);
    } catch {
      params[key] = rawValue;
    }
  }
  if (Object.keys(params).length === 0) {
    const bare = body.replace(/<\/(?:\|[^|<>]*\|)?(?:[\w]+:)?(?:invoke|function|function_call|tool_call|tool)\s*>[\s\S]*$/, '').trim();
    if (bare) {
      try {
        const parsed = JSON.parse(bare) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { ...(parsed as Record<string, unknown>), type: name };
        }
      } catch {
        return undefined;
      }
    }
    return bare ? undefined : { type: name };
  }
  const wrapped = params['params'];
  if (Object.keys(params).length === 1 && wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) return { ...wrapped as Record<string, unknown>, type: name };
  return { ...params, type: name };
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  // Fenced blocks win when present.
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      /* fall through */
    }
  }
  // Scan every opening brace and take the EARLIEST balanced, parseable
  // object. A naive first-{ to last-} slice breaks whenever prose mentions
  // braces ("config uses {a}: 1") before the real action object.
  for (let start = trimmed.indexOf('{'); start >= 0; start = trimmed.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const span = trimmed.slice(start, i + 1);
          try {
            return JSON.parse(span);
          } catch {
            // Lenient retry: models commonly emit a trailing comma before the
            // closing brace/bracket, which JSON.parse rejects outright.
            const cleaned = span.replace(/,\s*([}\]])/g, '$1');
            if (cleaned !== span) {
              try {
                return JSON.parse(cleaned);
              } catch {
                /* fall through — try the next opening brace */
              }
            }
            break; // this span is not JSON — try the next opening brace
          }
        }
      }
    }
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    // Same lenient retry for a whole-reply object with trailing commas.
    const cleaned = trimmed.replace(/,\s*([}\]])/g, '$1');
    if (cleaned !== trimmed) {
      try {
        return JSON.parse(cleaned);
      } catch {
        /* not recoverable */
      }
    }
    return undefined;
  }
}

/**
 * Aggressive fallback extraction for protocol-drifted replies: reasoning
 * models narrate with braces before the real action, so the action is the
 * structured object that CLOSES LAST. Scans every balanced span and keeps the
 * parseable one with the greatest end offset (outermost wins ties, because a
 * nested span always closes earlier than its parent).
 */
export function extractLastJsonObject(text: string): unknown {
  const trimmed = text.trim();
  let best: { end: number; value: unknown } | undefined;
  for (let start = trimmed.indexOf('{'); start >= 0; start = trimmed.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            const value = JSON.parse(trimmed.slice(start, i + 1));
            if (!best || i > best.end) best = { end: i, value };
          } catch {
            /* this span is not JSON */
          }
          break;
        }
      }
    }
  }
  return best?.value;
}

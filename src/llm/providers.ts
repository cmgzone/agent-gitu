import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OpenAiCompatClient, type LlmClient } from './llm.js';
import { PiNativeRuntime } from './pi-native.js';
import { CHATGPT_PI_PROVIDER, subscriptionModelContextWindow } from './pi-chatgpt.js';
import { CLAUDE_PI_PROVIDER } from './pi-claude.js';
import { GITHUB_COPILOT_PI_PROVIDER } from './pi-copilot.js';
import { AntigravitySubscriptionClient } from './antigravity-client.js';
import { peekCachedAntigravityModel } from './antigravity-subscription.js';
import { CliHarnessClient, isCliHarnessId, peekCachedCliHarnessDefaultModel, peekCachedCliHarnessModel } from './cli-harnesses.js';
import { PiSubscriptionClient } from './pi-subscription-client.js';
import { selectedRuntime } from './runtime-mode.js';
import type { NativeTaskRuntime } from './native-task.js';
import { mergedEnv } from './keys.js';
import { readRuntimeSelection } from '../workspace/runtime-selection.js';
import { createEmbedder, type Embedder } from '../context/embeddings.js';
import { ensureGituHome, loadWorkspaceSettings, type CustomProviderProfile } from '../workspace/home.js';

/**
 * Resolve an embeddings-capable client from the SAME provider configuration
 * the chat LLM uses. Entirely optional: returns undefined when no key/baseUrl
 * is configured, and memoizes endpoint failures so a provider without an
 * embeddings route disables semantic retrieval for the process instead of
 * retrying on every run.
 */
let embedderDisabled = false;
export function resolveEmbedder(): Embedder | undefined {
  if (embedderDisabled) return undefined;
  try {
    const env = mergedEnv();
    const baseUrl = env['HERMES_BASE_URL'] ?? env['OPENAI_BASE_URL'];
    const apiKey = env['HERMES_API_KEY'] ?? env['OPENAI_API_KEY'];
    if (!baseUrl || !apiKey) return undefined;
    const model = env['HERMES_EMBED_MODEL'] || 'text-embedding-3-small';
    const inner = createEmbedder({ baseUrl, apiKey, model });
    // Probe-once wrapper: the first failed call bricks the embedder for this
    // process (fail-quiet — callers fall back to lexical retrieval).
    const wrapped: Embedder = {
      model: inner.model,
      embed: async (texts) => {
        try {
          return await inner.embed(texts);
        } catch (err) {
          embedderDisabled = true;
          throw err;
        }
      },
    };
    return wrapped;
  } catch {
    return undefined;
  }
}

export interface ProviderCapabilities {
  /** Supports native function / tool calling on chat completions. */
  nativeTools?: boolean;
  /** Supports strict schema validation for tools. */
  strictTools?: boolean;
  /** Supports parallel tool calling. */
  parallelTools?: boolean;
  /** Supports streaming SSE deltas during tool calls. */
  streamingTools?: boolean;
  /** Supports structured output (json_object / json_schema). */
  structuredOutput?: boolean;
  /** Supports tool_choice: "required" without dropping reasoning tokens. */
  toolChoiceRequired?: boolean;
  /** Requires previous reasoning_content to be echoed back when tools are carried. */
  requiresReasoningEcho?: boolean;
}

export interface ProviderSpec {
  id: string;
  label: string;
  baseUrl: string;
  keyEnvVars: string[];
  defaultModel: string;
  models: string[];
  effortLevels: string[];
  /** Provider-specific wording for an effort level when its API aliases it. */
  effortLabels?: Partial<Record<string, string>>;
  /** Whether "max" effort is a genuinely distinct level on this provider. DashScope has real thinking budgets; generic OpenAI-compatible endpoints collapse max → high. */
  maxEffort?: 'distinct' | 'collapses-to-high';
  /** Model catalog is publicly fetchable without an API key (e.g. OpenCode Zen / Go). */
  publicModels?: boolean;
  /** Explicit `/models` catalog URL when live discovery lives outside `${baseUrl}/models`. */
  modelsUrl?: string;
  /** When true and live discovery succeeds, live models replace offline seeds and drive defaultModel. */
  authoritativeLiveModels?: boolean;
  /** This provider uses managed subscription sign-in (OAuth or CLI), never an API key. */
  auth?:
    | 'api-key'
    | 'chatgpt-subscription'
    | 'claude-subscription'
    | 'github-copilot-subscription'
    | 'antigravity-subscription'
    | 'cli-harness';
  /** Saved user profile, not a built-in catalog entry. */
  custom?: boolean;
  /** Hint for the first action protocol attempt. `auto` starts native. */
  toolMode?: 'auto' | 'native' | 'structured_text' | 'text';
  /** Specific capability flags for this provider. */
  capabilities?: ProviderCapabilities;
  /** Offline display names for ids the provider's endpoints publish no name for. Live names win. */
  modelLabels?: Record<string, string>;
}

export const PROVIDERS: Record<string, ProviderSpec> = {
  pikrouter: {
    id: 'pikrouter',
    label: 'PikRouter (pikpam.com, OpenAI-compatible)',
    baseUrl: 'https://pikpam.com/api',
    modelsUrl: 'https://pikpam.com/api/models',
    keyEnvVars: ['HERMES_PIKROUTER_API_KEY', 'PIKROUTER_API_KEY', 'PIKROUTER_TOKEN'],
    // PikRouter owns its model list; the live /models response is authoritative.
    // Keep no offline seeds: inventing ids here only offers models the router
    // cannot serve (503/400) when discovery is cold.
    defaultModel: '',
    models: [],
    // Routers proxy arbitrary upstream models: only low|medium|high is
    // universally accepted, so max collapses on the wire (see effortWireValue).
    effortLevels: ['low', 'medium', 'high'],
    effortLabels: { medium: 'medium (= high)' },
    maxEffort: 'collapses-to-high',
    toolMode: 'auto',
    publicModels: true,
    authoritativeLiveModels: true,
    capabilities: { streamingTools: true },
  },
  alibaba: {
    id: 'alibaba',
    label: 'Alibaba Cloud Model Studio (DashScope, OpenAI-compatible)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyEnvVars: ['HERMES_ALIBABA_API_KEY', 'DASHSCOPE_API_KEY', 'ALIBABA_API_KEY'],
    defaultModel: 'qwen3.8-max',
    models: [
      'qwen3.8-max',
      'qwen3.7-max',
      'qwen3.7-plus',
      'qwen3.7-flash',
      'qwen3.6-plus',
      'qwen3.6-flash',
      'qwen3.5-plus',
      'qwen3-max',
      'qwen3-coder-plus',
      'qwen3-coder-flash',
      'qwen3-coder-next',
      'qwen-max',
      'qwen-plus',
      'qwen-turbo',
      'qwen-flash',
      'deepseek-v4-pro',
      'deepseek-v4-flash',
      'deepseek-v3.2',
      'kimi-k2.7-code',
      'glm-5.2',
      'glm-5.1',
    ],
    effortLevels: ['low', 'medium', 'high', 'max'],
    maxEffort: 'distinct',
    capabilities: { streamingTools: true },
    modelLabels: {
      'deepseek-v4-flash': 'DeepSeek V4.1 Flash',
      'deepseek-v4-pro': 'DeepSeek V4 Pro',
    },
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyEnvVars: ['HERMES_OPENAI_API_KEY', 'OPENAI_API_KEY'],
    // OpenAI models are loaded dynamically from live /v1/models (and active
    // non-deprecated entries in live models.dev before a key is added) so
    // retired models like gpt-4.1-mini or gpt-4o are never hardcoded.
    defaultModel: '',
    models: [],
    effortLevels: ['low', 'medium', 'high'],
    authoritativeLiveModels: true,
    capabilities: { streamingTools: true },
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek (direct API, OpenAI-compatible)',
    baseUrl: 'https://api.deepseek.com',
    keyEnvVars: ['HERMES_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'],
    defaultModel: 'deepseek-flash',
    // Offline seed only — a configured key also loads the current /models
    // listing, so newly released DeepSeek models appear in the picker.
    // `deepseek-flash` (V4.1-Flash) is the current model; `deepseek-v4-pro`
    // is being retired and the v4-flash names are legacy aliases still
    // served by the latest Flash model.
    models: ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
    effortLevels: ['low', 'medium', 'high', 'max'],
    // DeepSeek accepts medium for compatibility but maps it to high internally.
    effortLabels: { medium: 'medium (= high)' },
    maxEffort: 'distinct',
    // Capability table (official docs): OpenAI-compatible chat completions:
    // YES; native function calling: YES with tool_choice auto ("required" is
    // rejected in thinking mode, which buildBody softens); thinking + tools:
    // YES (starting V3.2); streaming: YES, including tool-call deltas. Never
    // route official DeepSeek into the text-JSON compatibility protocol —
    // always start native, and only downgrade when the server itself rejects
    // the tool protocol.
    toolMode: 'auto',
    capabilities: { streamingTools: true },
    // DeepSeek's /models publishes ids only. `deepseek-flash` always serves the
    // newest Flash release (V4.1 today), and the older v4-flash names alias it.
    modelLabels: {
      'deepseek-flash': 'DeepSeek V4.1 Flash',
      'deepseek-v4-flash': 'DeepSeek V4.1 Flash',
      'deepseek-v4-flash-vision-exp': 'DeepSeek V4.1 Flash Vision',
      'deepseek-v4-pro': 'DeepSeek V4 Pro',
    },
  },
  gemini: {
    id: 'gemini',
    label: 'Google AI Studio (Gemini API, OpenAI-compatible)',
    // The documented OpenAI-compatibility layer: chat/completions and /models
    // under one Bearer-authenticated base URL (the AI Studio API key).
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyEnvVars: ['HERMES_GEMINI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    defaultModel: 'gemini-3.7-flash',
    // Offline seed only — a configured key also loads the live /models listing
    // through the compatibility layer, so new Gemini releases appear in the
    // picker without a Gitu update.
    models: [
      'gemini-3.7-flash',
      'gemini-3.7-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.6-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-pro',
      'gemini-3-pro',
    ],
    // The compatibility layer accepts reasoning_effort low|medium|high (mapped
    // to Gemini thinking budgets). There is no distinct max level.
    effortLevels: ['low', 'medium', 'high'],
    // Native function calling works through the compatibility layer; tool-call
    // DELTAS vary across compat providers, so tool turns use a single
    // non-streamed request (same proven shape as DeepSeek).
    toolMode: 'auto',
    capabilities: { streamingTools: false },
  },
  chatgpt: {
    id: 'chatgpt',
    label: 'ChatGPT subscription',
    // Served by pi's built-in ChatGPT sign-in; pi owns the endpoint for this provider.
    baseUrl: 'https://chatgpt.com/backend-api',
    keyEnvVars: [],
    // Offline fallback only: the picker is filled from pi's catalog for the plan,
    // so new plan models appear as soon as pi knows them. Keep this generation-accurate and
    // free of models the service has retired.
    defaultModel: 'gpt-6-astra',
    models: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'],
    effortLevels: ['low', 'medium', 'high', 'max'],
    maxEffort: 'distinct',
    auth: 'chatgpt-subscription',
  },
  'claude-code': {
    id: 'claude-code',
    label: 'Claude Code subscription (Claude Pro/Max)',
    baseUrl: 'https://api.anthropic.com',
    keyEnvVars: [],
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-opus-4-6', 'claude-haiku-4-5', 'claude-fable-5'],
    effortLevels: ['low', 'medium', 'high', 'max'],
    maxEffort: 'distinct',
    auth: 'claude-subscription',
  },
  antigravity: {
    id: 'antigravity',
    label: 'Google Antigravity subscription (agy CLI)',
    baseUrl: 'https://antigravity.google',
    keyEnvVars: [],
    defaultModel: 'gemini-4-carbon',
    models: ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen'],
    effortLevels: ['low', 'medium', 'high', 'max'],
    maxEffort: 'distinct',
    auth: 'antigravity-subscription',
    modelLabels: {
      'gemini-4-neon': 'Gemini 4 Neon',
      'gemini-4-carbon': 'Gemini 4 Carbon',
      'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
    },
  },
  'github-copilot': {
    id: 'github-copilot',
    label: 'GitHub Copilot subscription (built-in)',
    baseUrl: 'https://api.individual.githubcopilot.com',
    keyEnvVars: [],
    defaultModel: 'claude-sonnet-4.5',
    models: ['claude-sonnet-4.5', 'gpt-5', 'gpt-4.1', 'gemini-2.5-pro'],
    effortLevels: ['low', 'medium', 'high', 'max'],
    maxEffort: 'distinct',
    auth: 'github-copilot-subscription',
  },
  'opencode-cli': {
    id: 'opencode-cli',
    label: 'OpenCode CLI harness',
    baseUrl: 'cli://opencode',
    keyEnvVars: [],
    defaultModel: '',
    models: [],
    effortLevels: ['low', 'medium', 'high', 'max'],
    authoritativeLiveModels: true,
    auth: 'cli-harness',
  },
  'codex-cli': {
    id: 'codex-cli',
    label: 'OpenAI Codex CLI harness',
    baseUrl: 'cli://codex',
    keyEnvVars: [],
    defaultModel: '',
    models: [],
    effortLevels: ['low', 'medium', 'high', 'max'],
    authoritativeLiveModels: true,
    auth: 'cli-harness',
  },
  'opencode-zen': {
    id: 'opencode-zen',
    label: 'OpenCode Zen (pay-per-use, all flagship + open models)',
    baseUrl: 'https://opencode.ai/zen/v1',
    keyEnvVars: ['HERMES_OPENCODE_API_KEY', 'OPENCODE_API_KEY'],
    defaultModel: 'claude-sonnet-4-5',
    models: [
      'claude-fable-5',
      'claude-opus-5',
      'claude-opus-4-8',
      'claude-opus-4-7',
      'claude-opus-4-6',
      'claude-opus-4-5',
      'claude-sonnet-5',
      'claude-sonnet-4-6',
      'claude-sonnet-4-5',
      'claude-sonnet-4',
      'claude-haiku-4-5',
      'gemini-3.6-flash',
      'gemini-3.7-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.1-pro',
      'gemini-3-flash',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-5.6-luna',
      'gpt-5.5',
      'gpt-5.5-pro',
      'gpt-5.4',
      'gpt-5.4-pro',
      'gpt-5.4-mini',
      'gpt-5.4-nano',
      'gpt-5.2',
      'gpt-5.1',
      'gpt-5',
      'gpt-5-codex',
      'gpt-5-nano',
      'grok-build-0.1',
      'grok-4.6',
      'grok-4.5',
      'muse-spark-1.2',
      'deepseek-v4-pro',
      'deepseek-v4-flash',
      'glm-5.2',
      'glm-5.1',
      'glm-5',
      'minimax-m3',
      'minimax-m2.7',
      'minimax-m2.5',
      'kimi-k3',
      'kimi-k2.7-code',
      'kimi-k2.6',
      'kimi-k2.5',
      'qwen3.6-plus',
      'qwen3.5-plus',
      'big-pickle',
      'deepseek-v4.1-flash-free',
      'deepseek-v4-flash-free',
      'mimo-v2.5-free',
      'hy3-free',
      'nemotron-3-ultra-free',
      'nemotron-3.5-lightning-free',
      'laguna-s-2.1-free',
    ],
    effortLevels: ['low', 'medium', 'high', 'max'],
    publicModels: true,
    capabilities: { streamingTools: true },
  },
  'opencode-go': {
    id: 'opencode-go',
    label: 'OpenCode Go ($10/mo subscription, open models only)',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    keyEnvVars: ['HERMES_OPENCODE_API_KEY', 'OPENCODE_API_KEY'],
    defaultModel: 'qwen3.8-max',
    models: [
      'minimax-m3',
      'minimax-m2.7',
      'minimax-m2.5',
      'kimi-k3',
      'kimi-k2.7-code',
      'kimi-k2.6',
      'kimi-k2.5',
      'glm-5.2',
      'glm-5.3',
      'glm-5.1',
      'glm-5',
      'deepseek-v4-pro',
      'deepseek-v4-flash',
      'qwen3.7-max',
      'qwen3.8-max',
      'qwen3.7-plus',
      'qwen3.6-plus',
      'qwen3.5-plus',
      'mimo-v2-pro',
      'mimo-v2-omni',
      'mimo-v2.5-pro',
      'mimo-v2.5',
      'hy3',
      'hy3-preview',
      'gpt-5.6-luna',
      'grok-4.5',
    ],
    effortLevels: ['low', 'medium', 'high', 'max'],
    publicModels: true,
    capabilities: { streamingTools: true },
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (400+ models behind one API key)',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyEnvVars: ['HERMES_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'],
    defaultModel: 'anthropic/claude-sonnet-4.5',
    // Offline seed only — the live catalog replaces this list on first fetch
    // (OpenRouter's /models endpoint is public, so browsing works keyless).
    models: [
      'anthropic/claude-opus-4.5',
      'anthropic/claude-sonnet-4.5',
      'anthropic/claude-haiku-4.5',
      'openai/gpt-5.1',
      'openai/gpt-5-mini',
      'google/gemini-3-pro',
      'google/gemini-3-flash',
      'x-ai/grok-4.1',
      'deepseek/deepseek-v3.2-exp',
      'qwen/qwen3-max',
      'moonshotai/kimi-k2-thinking',
      'z-ai/glm-4.6',
      'meta-llama/llama-4-maverick',
      'mistralai/mistral-large-3',
      'deepseek/deepseek-v3.2-exp:free',
      'qwen/qwen3-coder:free',
      'meta-llama/llama-3.3-70b-instruct:free',
    ],
    effortLevels: ['low', 'medium', 'high'],
    publicModels: true,
    capabilities: { streamingTools: true },
  },
};

function customProfileSpec(profile: CustomProviderProfile): ProviderSpec {
  return {
    id: profile.id,
    label: profile.label,
    baseUrl: profile.baseUrl,
    keyEnvVars: [profile.keyEnvVar],
    defaultModel: profile.defaultModel,
    models: profile.models?.length ? profile.models : [profile.defaultModel],
    effortLevels: ['low', 'medium', 'high'],
    custom: true,
    toolMode: profile.toolMode ?? 'auto',
    capabilities: { streamingTools: true },
  };
}

/** Built-ins plus user-owned profiles; profile credentials are never included. */
export function allProviderSpecs(): Record<string, ProviderSpec> {
  const custom = loadWorkspaceSettings().customProviders ?? [];
  return {
    ...PROVIDERS,
    ...Object.fromEntries(custom.map((profile) => [profile.id, customProfileSpec(profile)])),
  };
}

export function providerSpec(providerId: string): ProviderSpec | undefined {
  const normalized = providerId.trim().toLowerCase();
  const key = normalized === 'pikprovider' || normalized === 'pik' ? 'pikrouter' : normalized;
  return allProviderSpecs()[key];
}

export interface ModelInfo {
  id: string;
  ownedBy?: string;
  /** Human-readable name published by the provider's own /models endpoint, when it has one. */
  name?: string;
  /** Image-input capability reported by the provider's own /models endpoint.
   *  `undefined` when the endpoint did not publish modality for this model. */
  vision?: boolean;
  reasoning?: boolean;
  supportsReasoningEffort?: boolean;
  contextWindow?: number;
  maxPromptChars?: number;
  maxOutputTokens?: number;
  maxReasoningTokens?: number;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  /** Optional Unix timestamp (seconds) reported by OpenAI-style /v1/models. */
  created?: number;
}

/** Provider-specific limits, USD prices per one million tokens, and live modality. */
export interface ModelMetadata {
  /** Publisher identity from the catalog, independent of the serving provider. */
  canonicalModelId?: string;
  /** Display name from the live models.dev catalog. */
  displayName?: string;
  /** Lifecycle status from models.dev (e.g. "deprecated"). */
  status?: string;
  /** Release date (YYYY-MM-DD) from models.dev for newest-first ordering. */
  releaseDate?: string;
  /** Whether the model supports tool calling in models.dev. */
  toolCall?: boolean;
  contextTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  cachedInputPricePerMillion?: number;
  /** Image input capability reported by the live catalog. `undefined` when the
   *  catalog did not publish modality info for this model. */
  vision?: boolean;
  source: 'models.dev' | 'pi-catalog';
}

export type ModelCatalog = Map<string, Map<string, ModelMetadata>>;

const MODEL_CATALOG_URL = 'https://models.dev/api.json';
const MODEL_CATALOG_TTL_MS = 10 * 60 * 1000;
const MODEL_CATALOG_RETRY_MS = 60 * 1000;
const CATALOG_PROVIDER_IDS: Record<string, string> = {
  'opencode-zen': 'opencode',
  'opencode-go': 'opencode-go',
  // models.dev catalogs Google's models under "google", not "gemini".
  gemini: 'google',
};

let catalogCache: ModelCatalog | undefined;
let catalogExpiresAt = 0;
let catalogRetryAt = 0;
let catalogPending: Promise<ModelCatalog | undefined> | undefined;

const VISION_PATTERNS: RegExp[] = [
  /\bvl\b/,
  /vision/,
  /gpt-4o/,
  /gpt-4\.1/,
  /gpt-5/,
  /gpt-6/,
  /\bo3\b/,
  /\bo4\b/,
  /qwen3\.\d+-(max|plus)/,
  /qwen3-max/,
  /qwen4/,
  /qwen-(max|plus|turbo)/,
  /kimi-k2/,
  /kimi-k3/,
  /glm-5/,
  /claude/,
  /gemini/,
  /grok/,
  /llama-4/,
  /pixtral/,
  /gemma-3/,
  /mistral-large-4/,
  /internvl/,
  /mimo/,
  // SubQ (Subquadratic) models accept image input; the public catalog does
  // not publish their modality, so the name is the only signal.
  /subq/,
];

const TEXT_ONLY_PATTERNS: RegExp[] = [/coder/, /codex/, /deepseek/];

/**
 * PikRouter serves plain-text models behind an OpenAI-compatible gateway that
 * rejects image input, so image delivery there is opt-in per model family.
 * These families are explicitly multimodal upstream (SubQ Savant accepts
 * image/png, image/jpeg and image/webp). Matched case-insensitively against
 * the model id; the picker, the run-time gate and the pi registration all use
 * this one list so they can never disagree.
 */
const PIKROUTER_VISION_MODEL_RE = /\bvl\b|vision|subq/i;

/** Whether a PikRouter-served model is explicitly multimodal by name. */
export function pikRouterModelVision(model: string): boolean {
  return PIKROUTER_VISION_MODEL_RE.test(model);
}

/** Live image-input capability from a models.dev-style model entry. */
function catalogModelVision(model: Record<string, unknown>): boolean | undefined {
  if (model['visual'] === true) return true;
  const modality = isRecord(model['modality']) ? model['modality'] : {};
  const modalities = isRecord(model['modalities']) ? model['modalities'] : {};
  const inputs = Array.isArray(modality['input'])
    ? modality['input']
    : Array.isArray(modalities['input'])
      ? modalities['input']
      : Array.isArray(model['input'])
        ? model['input']
        : [];
  const hasImage = inputs.some((v) => typeof v === 'string' && /image/i.test(v));
  if (hasImage) return true;
  // Explicitly text-only modality is authoritative too: a model whose input
  // modalities list text (and nothing image-like) does not accept images.
  if (inputs.length > 0) return false;
  return undefined;
}

/**
 * Name-based heuristic for image support, used only when neither the provider's
 * live /models endpoint nor the catalog has modality data (offline fallback).
 */
export function modelSupportsImages(model: string): boolean {
  const m = model.toLowerCase();
  // An explicit vision marker in the name wins even inside otherwise text-only
  // families ("deepseek-vl2" is vision-capable despite /deepseek/ below), while
  // plain "-coder"/"-codex" variants stay text-only.
  if (/\bvl/.test(m) || /vision/.test(m)) return true;
  // DeepSeek's Flash tier accepts images (deepseek-flash, plus the legacy
  // deepseek-v4-flash alias served by the same V4.1-Flash model); the Pro
  // tier does not. These names carry no generic vision marker, and neither
  // the live /models listing nor the models.dev catalog publishes modality
  // for DeepSeek, so the name rule is the only signal available.
  if (/deepseek-(?:v[\d.]+-)?flash/.test(m)) return true;
  if (TEXT_ONLY_PATTERNS.some((re) => re.test(m))) return false;
  return VISION_PATTERNS.some((re) => re.test(m));
}

/**
 * Resolve whether a model accepts image input. Prefers the LIVE catalog
 * modality data (so any provider — including future ones — is handled without
 * maintaining name patterns), and falls back to the offline heuristic when the
 * catalog is unavailable or does not report modality for this model.
 */
export function resolveSupportedImages(
  catalog: ModelCatalog | undefined,
  providerId: string,
  model: string,
  fallback: boolean = modelSupportsImages(model),
): boolean {
  const meta = modelMetadataFor(catalog, providerId, model);
  if (meta && meta.vision !== undefined) return meta.vision;
  return fallback;
}

/** Free promotional / community models (no credits needed) across providers. */
export function isFreeModel(model: string): boolean {
  return /-free$/i.test(model) || /:free$/i.test(model) || /\/free$/i.test(model) || model === 'big-pickle';
}

export type ModelCapabilityTier = 'low' | 'standard' | 'high';

/**
 * Rough capability tier used to size the TURN budget (not the per-call
 * reasoning effort, which is the provider's own `effort` parameter).
 * Lower-capability models — free/community tiers are the clearest signal —
 * get MORE turns, because each of their turns accomplishes less work; a
 * budget tuned for a frontier model stalls them mid-task. Price is the best
 * available proxy when the catalog publishes it.
 */
export function modelCapabilityTier(metadata: ModelMetadata | undefined, model: string): ModelCapabilityTier {
  if (isFreeModel(model)) return 'low';
  const out = metadata?.outputPricePerMillion;
  if (out === undefined) return 'standard';
  if (out >= 5) return 'high';
  return 'standard';
}

/**
 * Pick a free fallback from the SAME provider when the selected model cannot
 * be billed (HTTP 401 / no credits). Returns undefined when the model is
 * already free or the provider offers no free models — callers then surface
 * the billing error instead of silently switching.
 */
export function freeModelFallback(providerId: string, model: string): string | undefined {
  if (!providerId || isFreeModel(model)) return undefined;
  const spec = providerSpec(providerId);
  const candidate = (spec?.models ?? []).find((m) => isFreeModel(m));
  return candidate;
}

const MODEL_CATALOG_DISK_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LIVE_MODELS_DISK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function isTestRuntime(): boolean {
  return Boolean(process.env['VITEST'] || process.env['NODE_ENV'] === 'test');
}

function modelCatalogDiskPath(): string | undefined {
  if (isTestRuntime()) return undefined;
  try {
    return path.join(ensureGituHome().cache, 'models-dev-catalog.json');
  } catch {
    return undefined;
  }
}

function liveModelsDiskPath(): string | undefined {
  if (isTestRuntime()) return undefined;
  try {
    return path.join(ensureGituHome().cache, 'live-models-cache.json');
  } catch {
    return undefined;
  }
}

function atomicWriteJsonFile(filePath: string, payload: string): void {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, payload, 'utf8');
    renameSync(tmp, filePath);
  } catch {
    /* best-effort cache persistence must never break discovery */
  }
}

function hydrateModelCatalogFromDisk(diskPath = modelCatalogDiskPath()): { catalog: ModelCatalog; fresh: boolean } | undefined {
  if (!diskPath || !existsSync(diskPath)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(diskPath, 'utf8')) as { savedAt?: number; data?: unknown };
    const savedAt = typeof raw?.savedAt === 'number' ? raw.savedAt : 0;
    if (!savedAt || Date.now() - savedAt > MODEL_CATALOG_DISK_MAX_AGE_MS) return undefined;
    const catalog = parseModelCatalog(raw.data);
    if (catalog.size === 0) return undefined;
    return { catalog, fresh: Date.now() - savedAt < MODEL_CATALOG_TTL_MS };
  } catch {
    return undefined;
  }
}

function refreshModelCatalogFromNetwork(timeoutMs: number, diskPath = modelCatalogDiskPath()): Promise<ModelCatalog | undefined> {
  if (catalogPending) return catalogPending;
  catalogPending = (async (): Promise<ModelCatalog | undefined> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(MODEL_CATALOG_URL, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        // HTTP-level failures must back off too, or every resolution hammers
        // the catalog endpoint until it happens to succeed.
        catalogRetryAt = Date.now() + MODEL_CATALOG_RETRY_MS;
        return catalogCache;
      }
      const data = (await res.json()) as unknown;
      const catalog = parseModelCatalog(data);
      if (catalog.size === 0) return catalogCache;
      catalogCache = catalog;
      catalogExpiresAt = Date.now() + MODEL_CATALOG_TTL_MS;
      catalogRetryAt = 0;
      if (diskPath) {
        atomicWriteJsonFile(diskPath, JSON.stringify({ savedAt: Date.now(), data }));
      }
      return catalog;
    } catch {
      catalogRetryAt = Date.now() + MODEL_CATALOG_RETRY_MS;
      return catalogCache;
    } finally {
      catalogPending = undefined;
    }
  })();
  return catalogPending;
}

/**
 * Fetch provider-specific limits and token prices from Models.dev. Uses
 * stale-while-revalidate disk caching (outside tests) so restarts return
 * previously discovered live metadata immediately while refreshing in the
 * background — zero hardcoded model lists.
 */
export async function fetchModelCatalog(timeoutMs = 2500): Promise<ModelCatalog | undefined> {
  if (catalogCache && Date.now() < catalogExpiresAt) return catalogCache;
  if (!catalogCache) {
    const disk = hydrateModelCatalogFromDisk();
    if (disk) {
      catalogCache = disk.catalog;
      catalogExpiresAt = Date.now() + (disk.fresh ? MODEL_CATALOG_TTL_MS : 60_000);
      if (!disk.fresh && Date.now() >= catalogRetryAt) {
        void refreshModelCatalogFromNetwork(timeoutMs);
      }
      return catalogCache;
    }
  }
  if (Date.now() < catalogRetryAt) return catalogCache;
  return refreshModelCatalogFromNetwork(timeoutMs);
}

/** Return live metadata for a model served by one of Agent Gitu's providers. */
export function modelMetadataFor(catalog: ModelCatalog | undefined, providerId: string, model: string): ModelMetadata | undefined {
  const catalogProvider = CATALOG_PROVIDER_IDS[providerId] ?? providerId;
  let metadata = catalog?.get(catalogProvider)?.get(model);
  if (!metadata && providerId === 'opencode-cli') {
    const slash = model.indexOf('/');
    if (slash > 0 && slash < model.length - 1) {
      const subProvider = model.slice(0, slash);
      const subModel = model.slice(slash + 1);
      metadata = catalog?.get(subProvider)?.get(subModel);
    }
  }
  if (isCliHarnessId(providerId)) {
    const cached = peekCachedCliHarnessModel(providerId, model);
    if (cached?.contextTokens && !metadata?.contextTokens) {
      metadata = {
        ...metadata,
        contextTokens: cached.contextTokens,
        vision: metadata?.vision ?? cached.vision,
        ...(cached.displayName && !metadata?.displayName ? { displayName: cached.displayName } : {}),
        source: metadata?.source ?? 'models.dev',
      };
    }
  }
  if (providerId === 'antigravity') {
    if (!metadata) metadata = catalog?.get('google')?.get(model);
    const cached = peekCachedAntigravityModel(model);
    if (cached?.contextTokens && !metadata?.contextTokens) {
      metadata = {
        ...metadata,
        contextTokens: cached.contextTokens,
        vision: metadata?.vision ?? cached.vision,
        ...(cached.displayName && !metadata?.displayName ? { displayName: cached.displayName } : {}),
        source: metadata?.source ?? 'models.dev',
      };
    }
  }
  if (providerId === 'chatgpt') {
    const contextTokens = subscriptionModelContextWindow(model);
    if (contextTokens) return { ...metadata, contextTokens, source: 'pi-catalog' };
  }
  return metadata;
}

/** Synchronous view of the cached catalog (undefined when not fetched yet). */
export function peekModelCatalog(): ModelCatalog | undefined {
  return catalogCache && Date.now() < catalogExpiresAt ? catalogCache : undefined;
}

/** Estimate the USD cost of accumulated token usage from catalog prices. */
export function usageCostUsd(
  meta: ModelMetadata | undefined,
  usage: { inputTokens: number; outputTokens: number; cachedTokens: number },
): number | undefined {
  if (!meta) return undefined;
  const inputPrice = meta.inputPricePerMillion;
  const outputPrice = meta.outputPricePerMillion;
  if (inputPrice === undefined && outputPrice === undefined) return undefined;
  const cached = Math.min(usage.cachedTokens, usage.inputTokens);
  const cachedPrice = meta.cachedInputPricePerMillion ?? inputPrice ?? 0;
  return (
    ((usage.inputTokens - cached) / 1_000_000) * (inputPrice ?? 0) +
    (cached / 1_000_000) * cachedPrice +
    (usage.outputTokens / 1_000_000) * (outputPrice ?? 0)
  );
}

export function parseModelCatalog(value: unknown): ModelCatalog {
  const catalog = new Map<string, Map<string, ModelMetadata>>();
  if (!isRecord(value)) return catalog;
  for (const [providerId, provider] of Object.entries(value)) {
    if (!isRecord(provider) || !isRecord(provider['models'])) continue;
    const models = new Map<string, ModelMetadata>();
    for (const [modelId, model] of Object.entries(provider['models'])) {
      if (!isRecord(model)) continue;
      const limit = isRecord(model['limit']) ? model['limit'] : {};
      const cost = isRecord(model['cost']) ? model['cost'] : {};
      const metadata: ModelMetadata = {
        ...(typeof model['canonical_model_id'] === 'string' && /^[a-z0-9-]+\/[a-z0-9._:/-]+$/i.test(model['canonical_model_id']) ? { canonicalModelId: model['canonical_model_id'] } : {}),
        ...(modelNameFromRaw({ ...model, id: modelId }) ? { displayName: modelNameFromRaw({ ...model, id: modelId }) } : {}),
        ...(typeof model['status'] === 'string' && model['status'].trim() ? { status: model['status'].trim().toLowerCase() } : {}),
        ...(typeof model['release_date'] === 'string' && model['release_date'].trim() ? { releaseDate: model['release_date'].trim() } : {}),
        ...(typeof model['tool_call'] === 'boolean' ? { toolCall: model['tool_call'] } : {}),
        contextTokens: finiteNumber(limit['context']),
        inputTokens: finiteNumber(limit['input']),
        outputTokens: finiteNumber(limit['output']),
        inputPricePerMillion: finiteNumber(cost['input']),
        outputPricePerMillion: finiteNumber(cost['output']),
        cachedInputPricePerMillion: finiteNumber(cost['cache_read']),
        vision: catalogModelVision(model),
        source: 'models.dev',
      };
      if (
        Object.values(metadata).some((v) => typeof v === 'number') ||
        metadata.vision !== undefined ||
        metadata.canonicalModelId ||
        metadata.displayName ||
        metadata.status ||
        metadata.releaseDate ||
        metadata.toolCall !== undefined
      ) {
        models.set(modelId, metadata);
      }
    }
    if (models.size > 0) catalog.set(providerId, models);
  }
  return catalog;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Test/diagnostic hook: pin the cached catalog so policy wiring is deterministic. */
export function setModelCatalogForTest(catalog: ModelCatalog | undefined): void {
  catalogCache = catalog;
  catalogExpiresAt = catalog ? Date.now() + MODEL_CATALOG_TTL_MS : 0;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Decide a model's image-input capability from a raw /models entry, without
 * assuming any one provider's schema. Covers the shapes used across current
 * and future providers:
 *  - OpenRouter / OpenAI:  { architecture: { modality: "text+image->text" } }
 *  - OpenAI-compatible:    { input_modalities: ["text","image"] }
 *  - OpenCode / OpenAI-ish:{ modalities: { input: ["text","image/png"] } }
 *  - models.dev:           { visual: true } or { modality: { input: [...] } }
 *  - DashScope/ChatGLM-ish:{ capabilities: { support_vision: true } }
 * Returns undefined when the entry publishes no usable modality signal.
 */
export function modelVisionFromRaw(raw: Record<string, unknown>): boolean | undefined {
  if (!isRecord(raw)) return undefined;

  for (const key of ['visual', 'supports_vision', 'vision']) {
    if (typeof raw[key] === 'boolean') return raw[key];
  }

  const caps = isRecord(raw['capabilities']) ? raw['capabilities'] : {};
  const capVision = caps['support_vision'] ?? caps['vision'];
  if (capVision === true) return true;
  if (capVision === false) return false;

  // OpenAI / OpenRouter: input_modalities is a string array of accepted inputs.
  const inputModalities = Array.isArray(raw['input_modalities']) ? raw['input_modalities'] : [];
  if (inputModalities.length > 0) {
    return inputModalities.some((v) => typeof v === 'string' && /image|vision/i.test(v));
  }

  // OpenRouter: architecture.input_modalities or architecture.modality like "text+image->text"
  // — only the input (left) side decides whether images can be attached.
  const arch = isRecord(raw['architecture']) ? raw['architecture'] : {};
  const archInputs = Array.isArray(arch['input_modalities']) ? arch['input_modalities'] : [];
  if (archInputs.length > 0) {
    return archInputs.some((v) => typeof v === 'string' && /image|vision/i.test(v));
  }
  if (typeof arch['modality'] === 'string') {
    const inputSide = arch['modality'].split('->')[0] ?? '';
    if (/image|vision/i.test(inputSide)) return true;
    if (inputSide) return false;
  }

  // Catalog style: modality.input (models.dev) or modalities.input (OpenCode
  // and OpenAI-style listings, whose entries are concrete MIME types such as
  // "image/png"). Both describe what the model accepts as INPUT.
  const modality = isRecord(raw['modality']) ? raw['modality'] : {};
  const modalities = isRecord(raw['modalities']) ? raw['modalities'] : {};
  const modalityInputs = Array.isArray(modality['input'])
    ? modality['input']
    : Array.isArray(modalities['input'])
      ? modalities['input']
      : Array.isArray(raw['input'])
        ? raw['input']
        : [];
  if (modalityInputs.length > 0) {
    const hasImage = modalityInputs.some((v) => typeof v === 'string' && /image/i.test(v));
    if (hasImage) return true;
    return false;
  }

  return undefined;
}

/** A readable name from a raw /models or models.dev entry (never the raw id itself). */
export function modelNameFromRaw(raw: Record<string, unknown>): string | undefined {
  for (const key of ['display_name', 'displayName', 'name']) {
    const value = raw[key];
    if (typeof value !== 'string') continue;
    const name = value.trim();
    if (name && name.length <= 80 && name !== raw['id'] && !/[<>]/.test(name)) return name;
  }
  return undefined;
}

export function liveModelsCacheKey(opts: { baseUrl: string; modelsUrl?: string }): string {
  return (opts.modelsUrl?.trim() || opts.baseUrl).replace(/\/$/, '');
}

/** Pick a valid live default model for providers whose `/models` response is authoritative. */
export function pickLiveDefaultModel(
  spec: Pick<ProviderSpec, 'defaultModel' | 'models'>,
  liveModels: readonly Pick<ModelInfo, 'id'>[],
): string {
  const configured = spec.defaultModel.trim();
  if (configured && liveModels.some((m) => m.id === configured)) return configured;
  const preferredSeed = spec.models.find((seedId) => liveModels.some((m) => m.id === seedId));
  if (preferredSeed) return preferredSeed;
  const normalizedConfigured = configured.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalizedConfigured) {
    const fuzzy = liveModels.find((m) => m.id.toLowerCase().replace(/[^a-z0-9]/g, '').includes(normalizedConfigured));
    if (fuzzy) return fuzzy.id;
  }
  const nonFree = liveModels.find((m) => !isFreeModel(m.id));
  return nonFree?.id ?? liveModels[0]?.id ?? '';
}

const OPENAI_NON_CHAT_OR_LEGACY_RE =
  /^(?:text-embedding-|embedding-|whisper-|tts-|dall-e-|gpt-image-|sora-|omni-moderation|text-moderation|moderation-|babbage-|davinci-|ada\b|curie\b|gpt-3\.5|gpt-4-(?:0314|0613|32k|vision-preview|1106-preview|0125-preview|turbo-preview)|chatgpt-4o-latest|o1-preview|o1-mini|codex-mini-latest|ft:)|(?:-(?:realtime|audio|transcribe|tts|instruct)(?:-|$)|-search-preview)/i;
const DATED_SNAPSHOT_SUFFIX_RE = /-\d{4}-\d{2}-\d{2}$/;

/** Look up OpenAI metadata for an id or its undated alias (e.g. `gpt-4.1-mini-2025-04-14` -> `gpt-4.1-mini`). */
function openAiCatalogMetaFor(catalog: ModelCatalog | undefined, modelId: string): ModelMetadata | undefined {
  const map = catalog?.get('openai');
  if (!map) return undefined;
  const direct = map.get(modelId);
  if (direct) return direct;
  const base = modelId.replace(DATED_SNAPSHOT_SUFFIX_RE, '');
  return base !== modelId ? map.get(base) : undefined;
}

/** True when an OpenAI model id is an active chat/agent model (not deprecated, embedding, TTS, image, or retired legacy). */
export function isOpenAiAgentChatModel(modelId: string, meta?: ModelMetadata): boolean {
  const id = modelId.trim();
  if (!id) return false;
  if (meta?.status === 'deprecated') return false;
  if (meta?.toolCall === false) return false;
  if (OPENAI_NON_CHAT_OR_LEGACY_RE.test(id)) return false;
  return true;
}

/** Filter and sort OpenAI `/v1/models` results: drops deprecated/non-chat models and orders active releases newest-first. */
export function filterAndSortOpenAiLiveModels(
  models: readonly ModelInfo[],
  catalog: ModelCatalog | undefined,
): ModelInfo[] {
  const kept = models.filter((m) => isOpenAiAgentChatModel(m.id, openAiCatalogMetaFor(catalog, m.id)));
  return kept.sort((a, b) => {
    const aSnap = DATED_SNAPSHOT_SUFFIX_RE.test(a.id) ? 1 : 0;
    const bSnap = DATED_SNAPSHOT_SUFFIX_RE.test(b.id) ? 1 : 0;
    if (aSnap !== bSnap) return aSnap - bSnap;
    const aDate = openAiCatalogMetaFor(catalog, a.id)?.releaseDate ?? '';
    const bDate = openAiCatalogMetaFor(catalog, b.id)?.releaseDate ?? '';
    if (aDate !== bDate) return bDate.localeCompare(aDate);
    const aCreated = a.created ?? 0;
    const bCreated = b.created ?? 0;
    if (aCreated !== bCreated) return bCreated - aCreated;
    return b.id.localeCompare(a.id);
  });
}

/** Build active, non-deprecated model entries directly from the live `models.dev` catalog (zero hardcoded model ids). */
export function dynamicCatalogModelsForProvider(
  catalog: ModelCatalog | undefined,
  providerId: string,
): ModelInfo[] {
  const catalogProvider = CATALOG_PROVIDER_IDS[providerId] ?? providerId;
  const map = catalog?.get(catalogProvider);
  if (!map || map.size === 0) return [];
  const entries: { info: ModelInfo; releaseDate: string }[] = [];
  for (const [id, meta] of map.entries()) {
    if (meta.status === 'deprecated') continue;
    if (providerId === 'openai' && !isOpenAiAgentChatModel(id, meta)) continue;
    entries.push({
      info: {
        id,
        ...(meta.displayName ? { name: meta.displayName } : {}),
        ...(meta.vision !== undefined ? { vision: meta.vision } : {}),
        ...(meta.contextTokens ? { contextWindow: meta.contextTokens } : {}),
        ...(meta.outputTokens ? { maxOutputTokens: meta.outputTokens } : {}),
        ...(meta.inputPricePerMillion !== undefined ? { inputPricePerMillion: meta.inputPricePerMillion } : {}),
        ...(meta.outputPricePerMillion !== undefined ? { outputPricePerMillion: meta.outputPricePerMillion } : {}),
      },
      releaseDate: meta.releaseDate ?? '',
    });
  }
  entries.sort((a, b) => {
    const aSnap = DATED_SNAPSHOT_SUFFIX_RE.test(a.info.id) ? 1 : 0;
    const bSnap = DATED_SNAPSHOT_SUFFIX_RE.test(b.info.id) ? 1 : 0;
    if (aSnap !== bSnap) return aSnap - bSnap;
    if (a.releaseDate !== b.releaseDate) return b.releaseDate.localeCompare(a.releaseDate);
    return b.info.id.localeCompare(a.info.id);
  });
  return entries.map((e) => e.info);
}

export async function fetchLiveModels(opts: {
  baseUrl: string;
  modelsUrl?: string;
  apiKey: string;
  timeoutMs?: number;
}): Promise<ModelInfo[] | undefined> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);
    const url = opts.modelsUrl?.trim() || `${opts.baseUrl.replace(/\/$/, '')}/models`;
    const headers: Record<string, string> = {};
    if (opts.apiKey) headers['authorization'] = `Bearer ${opts.apiKey}`;
    const res = await fetch(url, {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return undefined;
    const raw = (await res.json()) as { data?: unknown; models?: unknown } | unknown[];
    const rows = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw['data'])
        ? raw['data']
        : isRecord(raw) && Array.isArray(raw['models'])
          ? raw['models']
          : undefined;
    if (!rows) return undefined;
    return rows
      .filter((m): m is Record<string, unknown> => {
        if (!isRecord(m) || typeof m['id'] !== 'string') return false;
        if (m['deprecated'] === true) return false;
        if (typeof m['status'] === 'string' && m['status'].trim().toLowerCase() === 'deprecated') return false;
        return true;
      })
      .map((m) => {
        const pricing = isRecord(m['pricing']) ? (m['pricing'] as Record<string, unknown>) : undefined;
        const promptPrice = typeof pricing?.['promptUsdPerM'] === 'number' ? pricing['promptUsdPerM'] : undefined;
        const completionPrice = typeof pricing?.['completionUsdPerM'] === 'number' ? pricing['completionUsdPerM'] : undefined;
        const contextWindow = typeof m['context_window'] === 'number' ? m['context_window'] : undefined;
        const maxPromptChars =
          typeof m['max_prompt_characters'] === 'number' && Number.isFinite(m['max_prompt_characters']) && m['max_prompt_characters'] > 0
            ? m['max_prompt_characters']
            : undefined;
        const maxOutputTokens = typeof m['max_output_tokens'] === 'number' ? m['max_output_tokens'] : undefined;
        const maxReasoningTokens =
          typeof m['max_reasoning_tokens'] === 'number' && Number.isFinite(m['max_reasoning_tokens']) && m['max_reasoning_tokens'] > 0
            ? m['max_reasoning_tokens']
            : undefined;
        const caps = isRecord(m['capabilities']) ? (m['capabilities'] as Record<string, unknown>) : undefined;
        const reasoning = typeof caps?.['reasoning'] === 'boolean' ? caps['reasoning'] : undefined;
        const supportsReasoningEffort =
          typeof m['supports_reasoning_effort'] === 'boolean' ? m['supports_reasoning_effort'] : undefined;
        const created = typeof m['created'] === 'number' && Number.isFinite(m['created']) ? m['created'] : undefined;
        return {
          id: m['id'] as string,
          ownedBy: typeof m['owned_by'] === 'string' ? (m['owned_by'] as string) : undefined,
          name: modelNameFromRaw(m),
          vision: modelVisionFromRaw(m),
          ...(reasoning !== undefined ? { reasoning } : {}),
          ...(supportsReasoningEffort !== undefined ? { supportsReasoningEffort } : {}),
          ...(contextWindow ? { contextWindow } : {}),
          ...(maxPromptChars ? { maxPromptChars } : {}),
          ...(maxOutputTokens ? { maxOutputTokens } : {}),
          ...(maxReasoningTokens ? { maxReasoningTokens } : {}),
          ...(promptPrice !== undefined ? { inputPricePerMillion: promptPrice } : {}),
          ...(completionPrice !== undefined ? { outputPricePerMillion: completionPrice } : {}),
          ...(created !== undefined ? { created } : {}),
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  } catch {
    return undefined;
  }
}

const liveModelsCache = new Map<string, { models: ModelInfo[]; expiresAt: number }>();
/** In-flight fetches per base URL so N concurrent callers share ONE request. */
const liveModelsPending = new Map<string, Promise<ModelInfo[] | undefined>>();
const LIVE_MODELS_TTL_MS = 10 * 60 * 1000;
const LIVE_MODELS_MISS_TTL_MS = 60 * 1000;
let liveModelsDiskHydrated = false;

interface LiveModelsDiskPayload {
  version: 1;
  entries: Record<string, { models: ModelInfo[]; savedAt: number }>;
}

/**
 * Hydrate RAM `liveModelsCache` from a previously saved live `/models` disk
 * snapshot (credential-free, URL-keyed only). Exported for unit testing.
 */
export function hydrateLiveModelsCacheFromDisk(diskPath = liveModelsDiskPath()): number {
  if (!diskPath || !existsSync(diskPath)) return 0;
  try {
    const raw = JSON.parse(readFileSync(diskPath, 'utf8')) as Partial<LiveModelsDiskPayload>;
    if (raw?.version !== 1 || !raw.entries || typeof raw.entries !== 'object') return 0;
    const now = Date.now();
    let count = 0;
    for (const [key, entry] of Object.entries(raw.entries)) {
      if (!entry || !Array.isArray(entry.models) || entry.models.length === 0) continue;
      const savedAt = typeof entry.savedAt === 'number' ? entry.savedAt : 0;
      if (!savedAt || now - savedAt > LIVE_MODELS_DISK_MAX_AGE_MS) continue;
      if (!liveModelsCache.has(key)) {
        // Fresh entries keep their remaining TTL; older-than-TTL entries stay
        // expired so SWR serves them immediately and refreshes in background.
        liveModelsCache.set(key, {
          models: entry.models,
          expiresAt: savedAt + LIVE_MODELS_TTL_MS,
        });
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

/** Persist non-empty live `/models` discoveries to disk (no secrets). Exported for unit testing. */
export function persistLiveModelsCacheToDisk(diskPath = liveModelsDiskPath()): void {
  if (!diskPath) return;
  const entries: LiveModelsDiskPayload['entries'] = {};
  const now = Date.now();
  for (const [key, entry] of liveModelsCache.entries()) {
    if (!entry.models.length) continue;
    const savedAt = Math.min(now, Math.max(0, entry.expiresAt - LIVE_MODELS_TTL_MS));
    entries[key] = { models: entry.models, savedAt: savedAt > 0 ? savedAt : now };
  }
  if (Object.keys(entries).length === 0) return;
  atomicWriteJsonFile(diskPath, JSON.stringify({ version: 1, entries }));
}

export function clearLiveModelsCache(opts?: { clearDisk?: boolean; diskPath?: string }): void {
  liveModelsCache.clear();
  liveModelsDiskHydrated = false;
  if (opts?.clearDisk) {
    const p = opts.diskPath ?? liveModelsDiskPath();
    if (p) {
      try {
        unlinkSync(p);
      } catch {
        /* ignore missing cache file */
      }
    }
  }
}

export function peekCachedLiveDefaultModel(
  spec: Pick<ProviderSpec, 'baseUrl' | 'modelsUrl' | 'defaultModel' | 'models' | 'authoritativeLiveModels'>,
): string | undefined {
  if (!spec.authoritativeLiveModels) return undefined;
  const hit = liveModelsCache.get(liveModelsCacheKey(spec));
  if (!hit || hit.models.length === 0 || Date.now() >= hit.expiresAt) return undefined;
  return pickLiveDefaultModel(spec, hit.models);
}

/**
 * The cached live model ids for a provider, when a previous discovery warmed
 * them. Lets callers validate a saved selection against what the provider
 * actually publishes without triggering a network call on the hot path.
 */
export function peekCachedLiveModels(
  spec: Pick<ProviderSpec, 'baseUrl' | 'modelsUrl' | 'authoritativeLiveModels'>,
): string[] | undefined {
  if (!spec.authoritativeLiveModels) return undefined;
  const hit = liveModelsCache.get(liveModelsCacheKey(spec));
  if (!hit || hit.models.length === 0 || Date.now() >= hit.expiresAt) return undefined;
  return hit.models.map((model) => model.id);
}

/** Return the cached live ModelInfo entry for any provider.
 *  Preserves last-known metadata stale-while-revalidate after TTL expiry so a
 *  running agent never silently drops back to a 128k fallback window mid-session. */
export function peekCachedLiveModelInfo(
  spec: Pick<ProviderSpec, 'baseUrl' | 'modelsUrl'>,
  modelId: string,
): ModelInfo | undefined {
  const hit = liveModelsCache.get(liveModelsCacheKey(spec));
  if (!hit || hit.models.length === 0) return undefined;
  return hit.models.find((m) => m.id === modelId);
}

/** True when a previously populated live /models entry is past its refresh TTL. */
export function isLiveModelsCacheExpired(spec: Pick<ProviderSpec, 'baseUrl' | 'modelsUrl'>): boolean {
  const hit = liveModelsCache.get(liveModelsCacheKey(spec));
  return Boolean(hit && hit.models.length > 0 && Date.now() >= hit.expiresAt);
}

/**
 * Resolve effective single-turn maxTokens for a pi model target.
 * On gateways where reasoning tokens share `max_tokens` with visible output
 * (indicated by `max_reasoning_tokens` alongside a small `max_output_tokens`,
 * e.g. 4096 + 4096 on PikRouter's SubQ Savant), sending only `max_output_tokens`
 * starves complex coding turns inside reasoning before any tool call is emitted.
 */
export function resolvePiMaxTokens(
  liveEntry: Pick<ModelInfo, 'maxOutputTokens' | 'maxReasoningTokens'> | undefined,
  catalogOutputTokens: number | undefined,
): number | undefined {
  const out = liveEntry?.maxOutputTokens;
  const reasoningBudget = liveEntry?.maxReasoningTokens;
  if (typeof out === 'number' && Number.isFinite(out) && out > 0) {
    if (typeof reasoningBudget === 'number' && Number.isFinite(reasoningBudget) && reasoningBudget > 0) {
      return Math.max(32_768, out + reasoningBudget);
    }
    return out;
  }
  return catalogOutputTokens;
}

/**
 * Fetch a provider's live /models list through a short-lived shared cache so
 * the model picker and run-time image-support resolution see the SAME data.
 * Successful listings are kept for ten minutes; empty/failed listings are
 * remembered for only one minute so an endpoint that publishes nothing useful
 * does not get re-hit on every chat turn.
 */
export async function cachedLiveModels(opts: {
  baseUrl: string;
  modelsUrl?: string;
  apiKey: string;
  timeoutMs?: number;
  forceRefresh?: boolean;
  diskPath?: string;
}): Promise<ModelInfo[] | undefined> {
  const key = liveModelsCacheKey(opts);
  if (!liveModelsDiskHydrated && !opts.forceRefresh) {
    liveModelsDiskHydrated = true;
    hydrateLiveModelsCacheFromDisk(opts.diskPath);
  }
  const runFetch = (): Promise<ModelInfo[] | undefined> => {
    const existing = liveModelsPending.get(key);
    if (existing) return existing;
    const task = (async (): Promise<ModelInfo[] | undefined> => {
      const fetched = await fetchLiveModels(opts);
      if (fetched && fetched.length > 0) {
        liveModelsCache.set(key, { models: fetched, expiresAt: Date.now() + LIVE_MODELS_TTL_MS });
        persistLiveModelsCacheToDisk(opts.diskPath);
      } else {
        const prior = liveModelsCache.get(key);
        // Preserve prior known metadata on transient refresh failure while backing off retries.
        liveModelsCache.set(key, {
          models: prior?.models.length ? prior.models : [],
          expiresAt: Date.now() + LIVE_MODELS_MISS_TTL_MS,
        });
      }
      return fetched && fetched.length > 0 ? fetched : undefined;
    })();
    void task.catch(() => {}).finally(() => {
      if (liveModelsPending.get(key) === task) liveModelsPending.delete(key);
    });
    liveModelsPending.set(key, task);
    return task;
  };

  if (opts.forceRefresh) {
    liveModelsCache.delete(key);
    return runFetch();
  }

  const hit = liveModelsCache.get(key);
  if (hit && Date.now() < hit.expiresAt) return hit.models.length > 0 ? hit.models : undefined;
  // Stale-while-revalidate: if we already have real models discovered earlier
  // (from RAM or disk snapshot), return them immediately and refresh live in
  // the background so the model picker opens instantaneously with zero hardcoding.
  if (hit && hit.models.length > 0) {
    void runFetch();
    return hit.models;
  }
  return runFetch();
}

/** Image-input flag from a cached live /models list; undefined when the list has no such entry or publishes no modality. */
export function liveModelVision(models: ModelInfo[] | undefined, model: string): boolean | undefined {
  return models?.find((m) => m.id === model)?.vision;
}

/** Synchronous lookup for a model's live-cached image capability without network I/O. */
export function peekCachedLiveModelVision(
  opts: { baseUrl: string; modelsUrl?: string },
  model: string,
): boolean | undefined {
  const hit = liveModelsCache.get(liveModelsCacheKey(opts));
  if (!hit || hit.models.length === 0 || Date.now() >= hit.expiresAt) return undefined;
  return liveModelVision(hit.models, model);
}

/**
 * Synchronous full-precedence image-input resolution using any warm live /models
 * cache first, then models.dev catalog metadata, then provider/name fallback.
 */
export function resolveCachedImageSupport(opts: {
  providerId?: string;
  model?: string;
  baseUrl?: string;
  modelsUrl?: string;
  catalog?: ModelCatalog;
  env?: NodeJS.ProcessEnv;
}): boolean {
  const providerId = opts.providerId?.toLowerCase().replace(/^gitu-/, '');
  const spec = providerId ? providerSpec(providerId) : undefined;
  if (spec?.auth === 'chatgpt-subscription' || spec?.auth === 'claude-subscription' || spec?.auth === 'antigravity-subscription') return true;
  const env = opts.env ?? mergedEnv();
  const baseUrl =
    opts.baseUrl ??
    spec?.baseUrl ??
    (providerId === 'custom' ? env['HERMES_BASE_URL'] ?? env['OPENAI_BASE_URL'] : undefined);
  const modelsUrl = opts.modelsUrl ?? spec?.modelsUrl;
  const model = opts.model ?? '';
  if (baseUrl && model) {
    const live = peekCachedLiveModelVision({ baseUrl, modelsUrl }, model);
    if (live !== undefined) return live;
  }
  const catalog = opts.catalog ?? peekModelCatalog();
  if (providerId === 'pikrouter' || (baseUrl && /pikrouter|pikprovider|(?:^|\/\/)(?:www\.)?pikpam\.com(?:\/|$)/i.test(baseUrl))) {
    const meta = modelMetadataFor(catalog, providerId ?? 'pikrouter', model);
    if (meta?.vision !== undefined) return meta.vision;
    return pikRouterModelVision(model);
  }
  return resolveSupportedImages(catalog, providerId ?? '', model);
}

/**
 * Full-precedence image-input resolution for a run about to start:
 * 1. the provider's own live /models modality (same source the model picker used),
 * 2. the models.dev catalog entry,
 * 3. the offline name heuristic.
 * Custom OpenAI-compatible endpoints (HERMES_API_KEY + HERMES_BASE_URL) are
 * covered too, so any vision-capable model — current or future — actually
 * receives attached images instead of having them silently dropped.
 */
export async function resolveImageSupport(opts: {
  providerId?: string;
  model?: string;
  catalog?: ModelCatalog;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}): Promise<boolean> {
  const providerId = opts.providerId?.toLowerCase();
  const provider = providerId ? providerSpec(providerId) : undefined;
  // Codex's subscription picker reports image support for every available
  // model. The local runtime receives those images directly rather than via a
  // provider /models endpoint.
  if (provider?.auth === 'chatgpt-subscription' || provider?.auth === 'claude-subscription' || provider?.auth === 'antigravity-subscription') return true;
  const env = opts.env ?? mergedEnv();
  const baseUrl =
    provider?.baseUrl ?? (providerId === 'custom' ? env['HERMES_BASE_URL'] ?? env['OPENAI_BASE_URL'] : undefined);
  if (baseUrl && opts.model) {
    const apiKey = provider ? (providerKey(provider, env)?.key ?? '') : (env['HERMES_API_KEY'] ?? env['OPENAI_API_KEY'] ?? '');
    const vision = liveModelVision(
      await cachedLiveModels({
        baseUrl,
        ...(provider?.modelsUrl ? { modelsUrl: provider.modelsUrl } : {}),
        apiKey,
        timeoutMs: opts.timeoutMs,
      }),
      opts.model,
    );
    if (vision !== undefined) return vision;
  }
  // PikRouter text endpoints/models (such as DeepSeek) do not accept image inputs.
  // Only explicitly vision-capable models (e.g. with explicit catalog vision: true,
  // a /vl|vision/ name, or the SubQ family) accept images.
  if (providerId === 'pikrouter' || (baseUrl && /pikrouter|pikprovider|(?:^|\/\/)(?:www\.)?pikpam\.com(?:\/|$)/i.test(baseUrl))) {
    const meta = modelMetadataFor(opts.catalog, providerId ?? 'pikrouter', opts.model ?? '');
    if (meta?.vision !== undefined) return meta.vision;
    return pikRouterModelVision(opts.model ?? '');
  }
  return resolveSupportedImages(opts.catalog, providerId ?? '', opts.model ?? '');
}

export function providerKey(spec: ProviderSpec, env: NodeJS.ProcessEnv = mergedEnv()): { key: string; envVar: string } | undefined {
  const envVar = spec.keyEnvVars.find((v) => env[v]);
  if (!envVar) return undefined;
  return { key: env[envVar]!, envVar };
}

export class ProviderError extends Error {}

export interface ResolveOptions {
  provider?: string;
  model?: string;
  baseUrl?: string;
  /** Workspace the model may inspect while responding. */
  workingDirectory?: string;
  env?: NodeJS.ProcessEnv;
}

export interface ResolvedLlm {
  client: LlmClient;
  providerId: string;
  baseUrl: string;
  model: string;
  keyEnvVar: string;
  toolMode?: 'auto' | 'native' | 'structured_text' | 'text';
  /** Credential-name + provider limit group; never includes a secret. */
  rateLimitKey?: string;
}

/**
 * Under the pi runtime, pi owns the agent loop for every API-key provider: pi
 * drives the model and tool rounds, and each Gitu capability runs as a pi
 * custom tool through the same permission path. `RUNTIME=codex` restores the
 * previous behavior (Codex loop, or Gitu's own loop for API-key providers).
 */
function piRuntimeFor(
  providerId: string,
  label: string | undefined,
  baseUrl: string,
  modelsUrl: string | undefined,
  apiKey: string,
  model: string,
  env: NodeJS.ProcessEnv,
): NativeTaskRuntime | undefined {
  if (selectedRuntime(env) !== 'pi') return undefined;
  const cacheSpec = { baseUrl, ...(modelsUrl ? { modelsUrl } : {}) };
  // Stale-while-revalidate: silently refresh an already-populated entry past its TTL
  // without issuing cold network probes during offline/unit-test resolution.
  if (isLiveModelsCacheExpired(cacheSpec)) {
    void cachedLiveModels({ ...cacheSpec, apiKey, timeoutMs: 6000 }).catch(() => undefined);
  }
  const resolveLiveLimits = () => {
    const catalogMeta = modelMetadataFor(peekModelCatalog(), providerId, model);
    const live = peekCachedLiveModelInfo(cacheSpec, model);
    if (!live && !catalogMeta) return undefined;
    const contextWindow = live?.contextWindow ?? catalogMeta?.contextTokens;
    const maxTokens = resolvePiMaxTokens(live, catalogMeta?.outputTokens);
    return {
      ...(live?.reasoning !== undefined ? { reasoning: live.reasoning } : {}),
      ...(live?.supportsReasoningEffort !== undefined
        ? { supportsReasoningEffort: live.supportsReasoningEffort }
        : {}),
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(live?.maxPromptChars !== undefined ? { maxPromptChars: live.maxPromptChars } : {}),
      ...(maxTokens !== undefined ? { maxTokens } : {}),
    };
  };
  const initialLimits = resolveLiveLimits();
  const computeVision = () =>
    resolveCachedImageSupport({
      providerId,
      model,
      baseUrl,
      modelsUrl,
      catalog: peekModelCatalog(),
      env,
    });
  return new PiNativeRuntime({
    agentDir: ensureGituHome().root,
    target: {
      // Namespaced so registering Gitu's catalog never replaces a pi built-in
      // provider's own model list.
      providerId: `gitu-${providerId}`,
      label,
      baseUrl,
      apiKey,
      modelId: model,
      vision: computeVision(),
      resolveVision: computeVision,
      resolveLiveLimits,
      ...(initialLimits?.reasoning !== undefined ? { reasoning: initialLimits.reasoning } : {}),
      ...(initialLimits?.supportsReasoningEffort !== undefined
        ? { supportsReasoningEffort: initialLimits.supportsReasoningEffort }
        : {}),
      contextWindow: initialLimits?.contextWindow,
      maxPromptChars: initialLimits?.maxPromptChars,
      maxTokens: initialLimits?.maxTokens,
    },
  });
}

function build(
  providerId: string,
  spec: { baseUrl: string; modelsUrl?: string; defaultModel: string; models?: string[]; authoritativeLiveModels?: boolean; label?: string; toolMode?: ProviderSpec['toolMode']; capabilities?: ProviderCapabilities } | undefined,
  apiKey: string,
  keyEnvVar: string,
  opts: ResolveOptions,
  env: NodeJS.ProcessEnv,
): ResolvedLlm {
  const baseUrl = opts.baseUrl ?? env['HERMES_BASE_URL'] ?? spec?.baseUrl ?? 'https://api.openai.com/v1';
  const requestedModel = opts.model?.trim() || undefined;
  // A provider that publishes the only valid ids cannot resolve cold. Warm the
  // cache first so the first chat turn names a real model instead of failing or
  // sending an invented id the router answers with 400/503.
  if (spec?.authoritativeLiveModels && !requestedModel && !env['HERMES_MODEL'] && !spec.defaultModel.trim()) {
    void cachedLiveModels({
      baseUrl: spec.baseUrl,
      ...(spec.modelsUrl ? { modelsUrl: spec.modelsUrl } : {}),
      apiKey,
      timeoutMs: 6000,
    }).catch(() => undefined);
  }
  const authoritativeSpec =
    spec?.authoritativeLiveModels && spec.models
      ? {
          baseUrl: spec.baseUrl,
          modelsUrl: spec.modelsUrl,
          defaultModel: spec.defaultModel,
          models: spec.models,
          authoritativeLiveModels: spec.authoritativeLiveModels,
        }
      : undefined;
  const cachedLiveDefault = !requestedModel && !env['HERMES_MODEL'] && authoritativeSpec
    ? peekCachedLiveDefaultModel(authoritativeSpec) ?? dynamicCatalogModelsForProvider(peekModelCatalog(), providerId)[0]?.id
    : undefined;
  const explicit = requestedModel ?? env['HERMES_MODEL'];
  // A provider that owns its model list may retire an id between runs. When the
  // live list is warm, never send a model it no longer publishes — that is how a
  // stale saved selection turned into an upstream 400/503 on every turn.
  const liveIds = authoritativeSpec ? peekCachedLiveModels(authoritativeSpec) : undefined;
  const validatedExplicit =
    explicit && liveIds && liveIds.length > 0 && !liveIds.includes(explicit)
      ? peekCachedLiveDefaultModel(authoritativeSpec!) ?? explicit
      : explicit;
  const model = validatedExplicit ?? cachedLiveDefault ?? spec?.defaultModel ?? 'gpt-4.1-mini';
  if (!model && spec?.authoritativeLiveModels) {
    // This provider publishes the only valid ids and discovery has not run yet.
    // Refusing beats sending an invented id that the router answers with 400.
    throw new ProviderError(
      `${providerId} publishes its model catalog from ${spec.modelsUrl ?? spec.baseUrl}; no model is known yet. ` +
        `Open the model picker once (or pass an explicit model) so the live catalog can load.`,
    );
  }
  // Output-budget policy input: the model's known ceiling from the live
  // catalog (warmed by the model picker / settings flows). Cold cache →
  // undefined → requests carry no output-limit field (conservative, never
  // guessed). A fire-and-forget fetch here would poison the shared catalog
  // backoff on failure, so warming is deliberately left to existing callers.
  const modelMaxOutputTokens = modelMetadataFor(peekModelCatalog(), providerId, model)?.outputTokens;
  const client = new OpenAiCompatClient({
    apiKey,
    baseUrl,
    model,
    rateLimitKey: `${providerId}:${keyEnvVar}:chat`,
    modelMaxOutputTokens,
    capabilities: spec?.capabilities,
  });
  const nativeTask = piRuntimeFor(providerId, spec?.label, baseUrl, spec?.modelsUrl, apiKey, model, env);
  return {
    client: nativeTask ? Object.assign(client, { nativeTask }) : client,
    providerId,
    baseUrl,
    model,
    keyEnvVar,
    toolMode: spec?.toolMode ?? 'auto',
    rateLimitKey: `${providerId}:${keyEnvVar}:chat`,
  };
}

export function resolveLlm(opts: ResolveOptions = {}): ResolvedLlm {
  if (!opts.env && !opts.provider && !opts.model) {
    const selected=readRuntimeSelection();
    if(selected.provider&&selected.model)return resolveLlm({...opts,provider:selected.provider,model:selected.model});
  }
  const env = opts.env ?? mergedEnv();

  if (opts.provider) {
    const spec = providerSpec(opts.provider);
    if (!spec) {
      throw new ProviderError(
        `Unknown provider "${opts.provider}". Available: ${Object.keys(allProviderSpecs()).join(', ')}`,
      );
    }
    if (spec.auth === 'chatgpt-subscription') {
      // The subscription is served by pi's own `openai-codex` sign-in: pi drives
      // the agent turn, and the text client answers single requests outside one.
      const model = opts.model ?? env['HERMES_MODEL'] ?? spec.defaultModel;
      const client = new PiSubscriptionClient(model);
      client.nativeTask = new PiNativeRuntime({
        agentDir: ensureGituHome().root,
        target: {
          providerId: CHATGPT_PI_PROVIDER,
          builtin: true,
          label: spec.label,
          baseUrl: spec.baseUrl,
          apiKey: '',
          modelId: model,
        },
      });
      return {
        client,
        providerId: spec.id,
        baseUrl: spec.baseUrl,
        model,
        keyEnvVar: 'CHATGPT_SUBSCRIPTION',
        toolMode: 'native',
        rateLimitKey: 'chatgpt:subscription:chat',
      };
    }
    if (spec.auth === 'claude-subscription') {
      const model = opts.model ?? env['HERMES_MODEL'] ?? spec.defaultModel;
      const client = new PiSubscriptionClient(model, CLAUDE_PI_PROVIDER, 'Claude Code');
      client.nativeTask = new PiNativeRuntime({
        agentDir: ensureGituHome().root,
        target: {
          providerId: CLAUDE_PI_PROVIDER,
          builtin: true,
          label: spec.label,
          baseUrl: spec.baseUrl,
          apiKey: '',
          modelId: model,
        },
      });
      return {
        client,
        providerId: spec.id,
        baseUrl: spec.baseUrl,
        model,
        keyEnvVar: 'CLAUDE_SUBSCRIPTION',
        toolMode: 'native',
        rateLimitKey: 'claude-code:subscription:chat',
      };
    }
    if (spec.auth === 'github-copilot-subscription') {
      const model = opts.model ?? env['HERMES_MODEL'] ?? spec.defaultModel;
      const client = new PiSubscriptionClient(model, GITHUB_COPILOT_PI_PROVIDER, 'GitHub Copilot');
      client.nativeTask = new PiNativeRuntime({
        agentDir: ensureGituHome().root,
        target: {
          providerId: GITHUB_COPILOT_PI_PROVIDER,
          builtin: true,
          label: spec.label,
          baseUrl: spec.baseUrl,
          apiKey: '',
          modelId: model,
        },
      });
      return {
        client,
        providerId: spec.id,
        baseUrl: spec.baseUrl,
        model,
        keyEnvVar: 'GITHUB_COPILOT_SUBSCRIPTION',
        toolMode: 'native',
        rateLimitKey: 'github-copilot:subscription:chat',
      };
    }
    if (spec.auth === 'cli-harness' && isCliHarnessId(spec.id)) {
      const model = (opts.model ?? env['HERMES_MODEL'] ?? peekCachedCliHarnessDefaultModel(spec.id) ?? '').trim();
      if (!model) {
        throw new ProviderError(
          `No model selected for "${spec.label}". Refresh or sign in under Settings → Providers & Models to discover available CLI models.`,
        );
      }
      const client = new CliHarnessClient(spec.id, model, opts.workingDirectory);
      return {
        client,
        providerId: spec.id,
        baseUrl: spec.baseUrl,
        model,
        keyEnvVar: `${spec.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_HARNESS`,
        toolMode: 'structured_text',
        rateLimitKey: `${spec.id}:cli:chat`,
      };
    }
    if (spec.auth === 'antigravity-subscription') {
      const model = opts.model ?? env['HERMES_MODEL'] ?? spec.defaultModel;
      const client = new AntigravitySubscriptionClient(model);
      return {
        client,
        providerId: spec.id,
        baseUrl: spec.baseUrl,
        model,
        keyEnvVar: 'ANTIGRAVITY_SUBSCRIPTION',
        toolMode: 'structured_text',
        rateLimitKey: 'antigravity:subscription:chat',
      };
    }
    const keyEnvVar = spec.keyEnvVars.find((v) => env[v]);
    if (!keyEnvVar) {
      throw new ProviderError(
        `Provider "${spec.id}" needs an API key. Set one of: ${spec.keyEnvVars.join(', ')}`,
      );
    }
    return build(spec.id, spec, env[keyEnvVar]!, keyEnvVar, opts, env);
  }

  const pikSpec = PROVIDERS['pikrouter'];
  const pikKeyEnvVar = pikSpec?.keyEnvVars.find((v) => env[v]);
  if (pikSpec && pikKeyEnvVar && !opts.baseUrl && !env['HERMES_BASE_URL'] && !env['HERMES_API_KEY']) {
    return build(pikSpec.id, pikSpec, env[pikKeyEnvVar]!, pikKeyEnvVar, opts, env);
  }

  const genericKey = env['HERMES_API_KEY'] ?? env['OPENAI_API_KEY'];
  if (genericKey) {
    const baseUrl = opts.baseUrl ?? env['HERMES_BASE_URL'] ?? env['OPENAI_BASE_URL'];
    const model = opts.model ?? env['HERMES_MODEL'] ?? env['OPENAI_MODEL'];
    const genericKeyEnvVar = env['HERMES_API_KEY'] ? 'HERMES_API_KEY' : 'OPENAI_API_KEY';
    const genericBaseUrl = baseUrl ?? 'https://api.openai.com/v1';
    const genericModel = model ?? 'gpt-4.1-mini';
    const genericNative = piRuntimeFor('custom', 'Custom OpenAI-compatible endpoint', genericBaseUrl, undefined, genericKey, genericModel, env);
    const genericClient = new OpenAiCompatClient({
      apiKey: genericKey,
      baseUrl,
      model,
      rateLimitKey: `custom:${genericKeyEnvVar}:chat`,
      capabilities: { streamingTools: true },
    });
    return {
      client: genericNative ? Object.assign(genericClient, { nativeTask: genericNative }) : genericClient,
      providerId: 'custom',
      baseUrl: genericBaseUrl,
      model: genericModel,
      keyEnvVar: genericKeyEnvVar,
      toolMode: 'auto',
      rateLimitKey: `custom:${genericKeyEnvVar}:chat`,
    };
  }

  for (const spec of Object.values(allProviderSpecs())) {
    if(spec.id==='alibaba')continue; // Available only when explicitly selected, never inferred from a stored key.
    const keyEnvVar = spec.keyEnvVars.find((v) => env[v]);
    if (keyEnvVar) {
      return build(spec.id, spec, env[keyEnvVar]!, keyEnvVar, opts, env);
    }
  }

  const providerHints = Object.values(allProviderSpecs())
    .map((p) => (p.auth && p.auth !== 'api-key')
      ? `  ${p.id}: sign in or attach through Agent Gitu Settings → Providers`
      : `  ${p.id}: set ${p.keyEnvVars.join(' or ')}`)
    .join('\n');
  throw new ProviderError(
    `No LLM configured. Options:\n${providerHints}\n  custom: set HERMES_API_KEY (optionally HERMES_BASE_URL, HERMES_MODEL)\nOr pass --provider <name> --model <model>.`,
  );
}

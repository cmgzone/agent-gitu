import type { ModelCatalog, ModelInfo } from './providers.js';

export interface ModelBrand {
  id: string;
  kind: 'lab' | 'provider';
  iconUrl: string;
}

const aliases: Record<string, string> = {
  qwen: 'alibaba',
  qwq: 'alibaba',
  dashscope: 'alibaba',
  'alibaba-cn': 'alibaba',
  'alibaba-token-plan': 'alibaba',
  gemini: 'google',
  gemma: 'google',
  antigravity: 'google',
  'gemini-cli': 'google',
  codex: 'openai',
  'codex-cli': 'openai',
  chatgpt: 'openai',
  'claude-code': 'anthropic',
  'claude-cli': 'anthropic',
  claude: 'anthropic',
  'opencode-cli': 'opencode',
  'opencode-zen': 'opencode',
  'opencode-go': 'opencode',
  'opencode-ai': 'opencode',
  mistralai: 'mistral',
  'meta-llama': 'meta',
  'x-ai': 'xai',
  'z-ai': 'zai',
  zhipu: 'zai',
  'moonshot-ai': 'moonshotai',
  moonshot: 'moonshotai',
  amazon: 'amazon-bedrock',
  bedrock: 'amazon-bedrock',
  subquadratic: 'subq',
  pikpam: 'pikrouter',
};

const routers = new Set([
  'openrouter',
  'pikrouter',
  'alibaba',
  'alibaba-cn',
  'alibaba-token-plan',
  'dashscope',
  'opencode',
  'opencode-cli',
  'opencode-zen',
  'opencode-go',
  'opencode-ai',
  'github-copilot',
  'groq',
  'together',
  'fireworks',
  'siliconflow',
  'antdigital',
  'nvidia',
  'azure',
  'bedrock',
  'vertex',
  'ollama',
]);

/** Generic `owned_by` placeholders returned by OpenAI-compatible gateways (e.g. DashScope returns `"system"`). */
const genericOwners = new Set([
  'system',
  'user',
  'default',
  'organization-owner',
  'organization',
  'org',
  'internal',
  'custom',
  'admin',
  'api',
  'library',
  'unknown',
  'none',
  'null',
  'root',
  'service',
]);

const offlineFamilies: Record<string, string> = {
  deepseek: 'deepseek',
  qwen: 'alibaba',
  qwq: 'alibaba',
  claude: 'anthropic',
  gpt: 'openai',
  chatgpt: 'openai',
  o: 'openai',
  gemini: 'google',
  gemma: 'google',
  glm: 'zai',
  kimi: 'moonshotai',
  grok: 'xai',
  llama: 'meta',
  minimax: 'minimax',
  mistral: 'mistral',
  codestral: 'mistral',
  pixtral: 'mistral',
  devstral: 'mistral',
  ministral: 'mistral',
  amazon: 'amazon-bedrock',
  nova: 'amazon-bedrock',
  command: 'cohere',
  subq: 'subq',
  nemotron: 'nvidia',
  mimo: 'xiaomi',
  step: 'stepfun',
};

const slug = (value: string | undefined): string | undefined => {
  const id = (value ?? '').trim().toLowerCase().replace(/^~+/, '');
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? (aliases[id] ?? id) : undefined;
};

const apiId = (value: string): string =>
  value.toLowerCase().replace(/:(?:free|tee|exacto|extended|nitro|online)$/i, '');

function inferFamilyBrand(leaf: string): string | undefined {
  if (/^o[134](?:[-.]|$)/.test(leaf)) return 'openai';
  if (/^gpt[-.]/.test(leaf) || /^chatgpt[-.]/.test(leaf) || /codex/.test(leaf)) return 'openai';
  if (/^claude[-.]/.test(leaf)) return 'anthropic';
  if (/^gemini[-.]/.test(leaf) || /^gemma[-.]/.test(leaf)) return 'google';
  if (/^deepseek[-.]/.test(leaf)) return 'deepseek';
  if (/^qwen|^qwq/.test(leaf)) return 'alibaba';
  if (/^glm[-.]/.test(leaf)) return 'zai';
  if (/^kimi[-.]/.test(leaf)) return 'moonshotai';
  if (/^grok[-.]/.test(leaf)) return 'xai';
  if (/^llama[-.]/.test(leaf)) return 'meta';
  if (/^(?:mistral|codestral|pixtral|devstral|ministral)/.test(leaf)) return 'mistral';
  if (/^minimax[-.]/.test(leaf)) return 'minimax';
  if (/^(?:amazon|nova)[-.]/.test(leaf)) return 'amazon-bedrock';
  if (/^subq[-.]/.test(leaf)) return 'subq';
  if (/^nemotron[-.]/.test(leaf)) return 'nvidia';
  if (/^mimo[-.]/.test(leaf)) return 'xiaomi';
  if (/^step[-.]/.test(leaf)) return 'stepfun';
  if (/^sonar(?:[-.]|$)/.test(leaf)) return 'perplexity';
  const family = leaf.match(/^[a-z]+/)?.[0];
  return family ? offlineFamilies[family] : undefined;
}

interface BrandIndex {
  exact: Map<string, Set<string>>;
  scoped: Map<string, string>;
  families: Map<string, Set<string>>;
}

const indexes = new WeakMap<ModelCatalog, BrandIndex>();

function brandIndex(catalog: ModelCatalog): BrandIndex {
  const cached = indexes.get(catalog);
  if (cached) return cached;
  const index: BrandIndex = { exact: new Map(), scoped: new Map(), families: new Map() };
  const add = (map: Map<string, Set<string>>, key: string, author: string) => {
    const entries = map.get(key) ?? new Set<string>();
    entries.add(author);
    map.set(key, entries);
  };
  for (const [host, models] of catalog) {
    for (const [key, meta] of models) {
      const canonical = meta.canonicalModelId;
      const author = canonical && slug(canonical.split('/')[0]);
      if (!canonical || !author) continue;
      const id = apiId(canonical);
      const leaf = id.split('/').at(-1)!;
      add(index.exact, id, author);
      add(index.exact, leaf, author);
      index.scoped.set(host + '\0' + apiId(key), author);
      const family = leaf.match(/^[a-z]+/)?.[0];
      if (family) add(index.families, family, author);
    }
  }
  indexes.set(catalog, index);
  return index;
}

/** True icon/brand metadata for a provider card or provider group header. */
export function providerBrandFor(providerId: string): ModelBrand {
  const id = slug(providerId) ?? 'custom';
  return { id, kind: 'provider', iconUrl: `/api/model-icons/provider/${id}.svg` };
}

/** Catalog author wins over routing host; identifiers remain opaque API values. */
export function modelBrandFor(
  catalog: ModelCatalog | undefined,
  providerId: string,
  model: ModelInfo,
  custom = false,
): ModelBrand {
  const id = apiId(model.id);
  const parts = id.split('/');
  const leaf = parts.at(-1) ?? id;
  const family = leaf.match(/^[a-z]+/)?.[0];
  const index = catalog && brandIndex(catalog);
  const exact = index?.exact.get(id) ?? index?.exact.get(leaf);
  const families = family && index?.families.get(family);

  // Walk namespace prefixes (e.g. `openrouter/~anthropic/claude-sonnet-latest` or
  // `alibaba-cn/MiniMax/MiniMax-M3`): skip routing host segments and resolve the
  // true model lab from the first non-router segment, or infer from the leaf name.
  let nsSlug: string | undefined;
  for (const rawSeg of parts.slice(0, -1)) {
    const cleanSeg = rawSeg.trim().toLowerCase().replace(/^~+/, '');
    if (!cleanSeg || routers.has(cleanSeg)) continue;
    const mapped = slug(cleanSeg);
    if (mapped && !routers.has(mapped)) {
      nsSlug = mapped;
      break;
    }
  }

  const rawOwner = (model.ownedBy ?? '').trim().toLowerCase();
  const owner = rawOwner && !genericOwners.has(rawOwner) ? slug(rawOwner) : undefined;
  const inferred = !custom
    ? (families && families.size === 1 ? [...families][0] : inferFamilyBrand(leaf))
    : inferFamilyBrand(leaf);
  const publisher =
    index?.scoped.get(providerId + '\0' + id) ??
    (exact?.size === 1 ? [...exact][0] : undefined) ??
    nsSlug ??
    inferred ??
    (owner && !routers.has(owner) && !genericOwners.has(owner) ? owner : undefined);

  const kind: 'lab' | 'provider' = publisher ? 'lab' : 'provider';
  const brand = publisher ?? slug(providerId) ?? 'custom';
  return { id: brand, kind, iconUrl: '/api/model-icons/' + kind + '/' + brand + '.svg' };
}

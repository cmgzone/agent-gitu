import { chatgptSubscriptionInfo } from './pi-chatgpt.js';
import { claudeSubscriptionInfo } from './pi-claude.js';
import { githubCopilotSubscriptionInfo } from './pi-copilot.js';
import { antigravitySubscriptionInfo } from './antigravity-subscription.js';
import { cliHarnessInfo, isCliHarnessId } from './cli-harnesses.js';
import { modelBrandFor, providerBrandFor } from './model-brand.js';
import {
  allProviderSpecs,
  cachedLiveModels,
  dynamicCatalogModelsForProvider,
  fetchModelCatalog,
  filterAndSortOpenAiLiveModels,
  isFreeModel,
  modelMetadataFor,
  pickLiveDefaultModel,
  pikRouterModelVision,
  providerKey,
  resolveSupportedImages,
  type ModelInfo,
  type ModelMetadata,
} from './providers.js';

/** Injectable discovery boundaries; enrichment uses the shared provider helpers. */
export interface ModelCatalogDependencies {
  allProviderSpecs: typeof allProviderSpecs;
  providerKey: typeof providerKey;
  cachedLiveModels: typeof cachedLiveModels;
  fetchModelCatalog: typeof fetchModelCatalog;
  chatgptSubscriptionInfo: typeof chatgptSubscriptionInfo;
  claudeSubscriptionInfo: typeof claudeSubscriptionInfo;
  githubCopilotSubscriptionInfo: typeof githubCopilotSubscriptionInfo;
  antigravitySubscriptionInfo: typeof antigravitySubscriptionInfo;
  cliHarnessInfo: typeof cliHarnessInfo;
}

export interface ResolveModelCatalogOptions extends Partial<ModelCatalogDependencies> {
  forceRefresh?: boolean;
}

/** Preserve source order and the first explicit modality, without mutating cached rows. */
function normalizeModels(models: readonly ModelInfo[]): ModelInfo[] {
  const unique = new Map<string, ModelInfo>();
  for (const model of models) {
    const id = model.id.trim();
    if (!id) continue;
    const existing = unique.get(id);
    if (!existing) unique.set(id, { id, vision: model.vision, ...(model.ownedBy ? { ownedBy: model.ownedBy } : {}), ...(model.name ? { name: model.name } : {}), ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}), ...(model.maxOutputTokens ? { maxOutputTokens: model.maxOutputTokens } : {}), ...(model.inputPricePerMillion !== undefined ? { inputPricePerMillion: model.inputPricePerMillion } : {}), ...(model.outputPricePerMillion !== undefined ? { outputPricePerMillion: model.outputPricePerMillion } : {}), ...(model.created !== undefined ? { created: model.created } : {}) });
    else {
      if (existing.vision === undefined) existing.vision = model.vision;
      if (!existing.ownedBy && model.ownedBy) existing.ownedBy = model.ownedBy;
      if (!existing.name && model.name) existing.name = model.name;
      if (!existing.contextWindow && model.contextWindow) existing.contextWindow = model.contextWindow;
      if (!existing.maxOutputTokens && model.maxOutputTokens) existing.maxOutputTokens = model.maxOutputTokens;
      if (existing.inputPricePerMillion === undefined && model.inputPricePerMillion !== undefined) existing.inputPricePerMillion = model.inputPricePerMillion;
      if (existing.outputPricePerMillion === undefined && model.outputPricePerMillion !== undefined) existing.outputPricePerMillion = model.outputPricePerMillion;
      if (existing.created === undefined && model.created !== undefined) existing.created = model.created;
    }
  }
  return [...unique.values()];
}

/**
 * Shared, credential-free catalog response for any client. A nonempty normalized
 * live list replaces offline seeds, keeping configured defaults unless the
 * provider's live catalog is marked authoritative (e.g. PikRouter / Pikpam).
 */
export async function resolveModelCatalog(deps: ResolveModelCatalogOptions = {}) {
  const forceRefresh = Boolean(deps.forceRefresh);
  const catalogPromise = (deps.fetchModelCatalog ?? fetchModelCatalog)();
  const chatgptSubPromise = (deps.chatgptSubscriptionInfo ?? chatgptSubscriptionInfo)(forceRefresh);
  const claudeSubPromise = (deps.claudeSubscriptionInfo ?? claudeSubscriptionInfo)(forceRefresh);
  const copilotSubPromise = (deps.githubCopilotSubscriptionInfo ?? githubCopilotSubscriptionInfo)(forceRefresh);
  const antigravitySubPromise = (deps.antigravitySubscriptionInfo ?? antigravitySubscriptionInfo)(forceRefresh);
  const resolveCliInfo = deps.cliHarnessInfo ?? cliHarnessInfo;
  const providerRowsPromise = Promise.all(
    Object.values((deps.allProviderSpecs ?? allProviderSpecs)()).map(async (spec) => {
      const isPiNativeSub =
        spec.auth === 'chatgpt-subscription' ||
        spec.auth === 'claude-subscription' ||
        spec.auth === 'github-copilot-subscription';
      const isCliHarness = spec.auth === 'cli-harness';
      const isCliProvider = spec.auth === 'antigravity-subscription' || isCliHarness;
      const isSub = isPiNativeSub || isCliProvider;
      const subscription:
        | {
            available: boolean;
            signedIn: boolean;
            live?: boolean;
            planType?: string;
            error?: string;
            cliCommand?: string;
            cliInstallable?: boolean;
            cliInstallLabel?: string;
            models: { id: string; displayName?: string; vision: boolean; isDefault: boolean; contextTokens?: number }[];
          }
        | undefined =
        spec.auth === 'chatgpt-subscription'
          ? await chatgptSubPromise
          : spec.auth === 'claude-subscription'
            ? await claudeSubPromise
            : spec.auth === 'github-copilot-subscription'
              ? await copilotSubPromise
              : spec.auth === 'antigravity-subscription'
                ? {
                    ...(await antigravitySubPromise),
                    cliCommand: 'agy',
                    cliInstallable: true,
                    cliInstallLabel: 'Download & Attach agy CLI',
                  }
                : isCliHarness && isCliHarnessId(spec.id)
                  ? await resolveCliInfo(spec.id, forceRefresh)
                  : undefined;
      // Subscription auth must never consult or expose API keys.
      const keyInfo = isSub ? undefined : (deps.providerKey ?? providerKey)(spec);
      let discovered: ModelInfo[] | undefined;
      if (subscription) {
        discovered = subscription.models.map((m) => ({
          id: m.id,
          ...(m.displayName ? { name: m.displayName } : {}),
          vision: m.vision,
          ...(m.contextTokens ? { contextWindow: m.contextTokens } : {}),
        }));
      } else if (keyInfo || spec.publicModels) {
        // Shared with run-time image resolution; do not introduce a second cache.
        discovered = await (deps.cachedLiveModels ?? cachedLiveModels)({
          baseUrl: spec.baseUrl,
          ...(spec.modelsUrl ? { modelsUrl: spec.modelsUrl } : {}),
          apiKey: keyInfo?.key ?? '',
          timeoutMs: 6000,
          ...(forceRefresh ? { forceRefresh: true } : {}),
        });
      }
      const liveModels = normalizeModels(discovered ?? []);
      // CLI harnesses must NEVER report "live" unless local CLI/cache discovery
      // actually succeeded and returned models — zero fabricated fallback lists.
      const live = isCliHarness
        ? Boolean(subscription?.live && liveModels.length > 0)
        : spec.auth === 'antigravity-subscription'
          ? Boolean(subscription?.signedIn && subscription?.available && liveModels.length > 0)
          : liveModels.length > 0;
      const authoritativeLive = live && Boolean(spec.authoritativeLiveModels);
      // Authoritative live catalogs and CLI harnesses supply their own models
      // and default without injecting offline seed models.
      const defaultModel = isCliHarness
        ? (subscription?.models.find((model) => model.isDefault)?.id ?? liveModels[0]?.id ?? '').trim()
        : (
            subscription?.models.find((model) => model.isDefault)?.id
            ?? (authoritativeLive ? pickLiveDefaultModel(spec, liveModels) : spec.defaultModel)
          ).trim();
      const models = isCliHarness
        ? (live ? liveModels : [])
        : authoritativeLive
          ? liveModels
          : normalizeModels([
              ...(live ? liveModels : spec.models.map((id) => ({ id }))),
              { id: defaultModel },
            ]);
      return { spec, keyInfo, subscription, models, live, defaultModel, isPiNativeSub, isCliHarness };
    }),
  );
  const [catalog, providerRows] = await Promise.all([catalogPromise, providerRowsPromise]);
  const providers = providerRows.map(({ spec, keyInfo, subscription, models: initialModels, live: initialLive, defaultModel: initialDefaultModel, isPiNativeSub, isCliHarness }) => {
    let models = initialModels;
    let live = initialLive;
    let defaultModel = initialDefaultModel;
    if (spec.id === 'openai') {
      const filteredLive = live ? filterAndSortOpenAiLiveModels(models, catalog) : [];
      if (filteredLive.length > 0) {
        models = filteredLive;
      } else {
        const dynamicOpenAi = dynamicCatalogModelsForProvider(catalog, 'openai');
        if (dynamicOpenAi.length > 0) {
          models = dynamicOpenAi;
          live = true;
        }
      }
      if (models.length > 0 && (!defaultModel || !models.some((m) => m.id === defaultModel))) {
        defaultModel = pickLiveDefaultModel(spec, models);
      }
    }
    return ({
    id: spec.id,
    label: spec.label,
    ...(spec.custom ? {} : { brand: providerBrandFor(spec.id) }),
    defaultModel,
    hasKey: Boolean(keyInfo),
    auth: spec.auth ?? 'api-key',
    signedIn: isCliHarness ? Boolean(subscription?.signedIn && live) : (subscription?.signedIn ?? false),
    planType: subscription?.planType,
    available: subscription?.available ?? true,
    ...(isPiNativeSub ? { piNativeSubscription: true } : {}),
    ...(subscription?.cliCommand ? { cliCommand: subscription.cliCommand } : {}),
    ...(subscription?.cliInstallable ? { cliInstallable: true, cliInstalled: subscription.available } : {}),
    ...(subscription?.cliInstallLabel ? { cliInstallLabel: subscription.cliInstallLabel } : {}),
    ...(subscription?.error ? { error: subscription.error } : {}),
    usable: isCliHarness
      ? Boolean(subscription?.signedIn && subscription?.available && live && models.length > 0)
      : Boolean(keyInfo) || (Boolean(subscription?.signedIn) && Boolean(subscription?.available ?? true)),
    publicModels: Boolean(spec.publicModels),
    live,
    models: models.map((mi) => {
      const liveMeta: ModelMetadata | undefined = (mi.contextWindow || mi.maxOutputTokens || mi.inputPricePerMillion !== undefined || mi.outputPricePerMillion !== undefined)
        ? {
            ...(mi.contextWindow ? { contextTokens: mi.contextWindow } : {}),
            ...(mi.maxOutputTokens ? { outputTokens: mi.maxOutputTokens } : {}),
            ...(mi.inputPricePerMillion !== undefined ? { inputPricePerMillion: mi.inputPricePerMillion } : {}),
            ...(mi.outputPricePerMillion !== undefined ? { outputPricePerMillion: mi.outputPricePerMillion } : {}),
            source: 'models.dev',
          }
        : undefined;
      const catalogMeta = modelMetadataFor(catalog, spec.id, mi.id);
      const metadata: ModelMetadata | undefined = spec.authoritativeLiveModels
        ? (liveMeta ? { ...catalogMeta, ...liveMeta } : catalogMeta)
        : (catalogMeta ?? liveMeta);
      // The provider's own published name wins, then Gitu's alias knowledge for
      // ids the provider names nothing for, then the live models.dev name. The
      // UI humanizes the raw id when none of these exist.
      const label = mi.name ?? spec.modelLabels?.[mi.id] ?? metadata?.displayName;
      return {
        id: mi.id,
        ...(label ? { label } : {}),
        ...(mi.ownedBy ? { ownedBy: mi.ownedBy } : {}),
        brand: modelBrandFor(catalog, spec.id, mi, spec.custom),
        // Explicit live modality (including false) wins over catalog and heuristic.
        // PikRouter is the exception: its text models reject image inputs even
        // when a third-party catalog lists the family as vision-capable, so only
        // an explicitly vision-named model may advertise the capability. This
        // mirrors resolveImageSupport(), which the runtime obeys.
        vision: mi.vision ?? (
          spec.id === 'pikrouter'
            ? (catalogMeta?.vision ?? pikRouterModelVision(mi.id))
            : resolveSupportedImages(catalog, spec.id, mi.id)
        ),
        free: isFreeModel(mi.id),
        metadata,
      };
    }),
    effortLevels: spec.effortLevels,
    effortLabels: spec.effortLabels,
    maxEffort: spec.maxEffort ?? 'collapses-to-high',
    keyEnvVars: spec.keyEnvVars,
    baseUrl: spec.baseUrl,
    custom: Boolean(spec.custom),
    toolMode: spec.toolMode ?? 'auto',
  });
  });
  return { providers, defaultProvider: providers.find((p) => p.usable)?.id ?? 'alibaba' };
}

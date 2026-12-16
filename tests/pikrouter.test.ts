import { createContext, Script } from 'node:vm';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_PIKROUTER_AUTH_URL,
  DEFAULT_PIKROUTER_REGISTER_URL,
  DEFAULT_PIKROUTER_AUTHORIZE_URL,
  DEFAULT_PIKROUTER_TOPUP_URL,
  DEFAULT_PIKROUTER_CREDITS_URL,
  DEFAULT_PIKROUTER_OAUTH_CLIENT_ID,
  DEFAULT_PIKROUTER_BASE_URL,
  DEFAULT_PIKROUTER_MODEL,
  PIKROUTER_CREDITS_PER_USD,
  buildPikRouterAuthorizeUrl,
  buildPikRouterTopupUrl,
  parsePikRouterOAuthCallback,
  createPikRouterClient,
  pikRouterPiTarget,
  loginPikRouter,
  registerPikRouter,
  streamPikRouterCompletion,
  fetchPikRouterCredits,
  usdToPikRouterCredits,
  formatPikRouterCredits,
} from '../src/llm/pikrouter.js';
import { clearLiveModelsCache, PROVIDERS, pickLiveDefaultModel, providerSpec, resolveLlm } from '../src/llm/providers.js';
import { effortStyleFor, PLATFORM_SAFETY_MAX_TOKENS } from '../src/llm/llm.js';
import { piProviderConfig } from '../src/llm/pi-native.js';
import { authPage } from '../src/server/ui-auth.js';
import { ONBOARDING_JS } from '../src/server/ui-onboarding.js';
import { UI_MODEL_CATALOG_JS } from '../src/server/ui-model-catalog.js';

describe('PikRouter integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('registers pikrouter in PROVIDERS registry', () => {
    const spec = PROVIDERS['pikrouter'];
    expect(spec).toBeDefined();
    expect(spec!.id).toBe('pikrouter');
    expect(spec!.baseUrl).toBe('https://pikpam.com/api');
    expect(DEFAULT_PIKROUTER_BASE_URL).toBe('https://pikpam.com/api');
    expect(DEFAULT_PIKROUTER_AUTH_URL).toBe('https://pikpam.com/api/auth/login');
    expect(DEFAULT_PIKROUTER_REGISTER_URL).toBe('https://pikpam.com/api/auth/register');
    expect(DEFAULT_PIKROUTER_CREDITS_URL).toBe('https://pikpam.com/api/user/credits');
    expect(effortStyleFor('https://pikpam.com/api')).toBe('deepseek');
    // PikRouter owns its catalog: no offline seed ids may be invented here,
    // because a retired id would be offered to the user and then rejected by
    // the router with 400/503 on every turn.
    expect(spec!.models).toEqual([]);
    expect(spec!.defaultModel).toBe('');
    expect(spec!.authoritativeLiveModels).toBe(true);
    expect(spec!.keyEnvVars).toContain('PIKROUTER_API_KEY');
    expect(spec!.publicModels).toBe(true);
    expect(spec!.capabilities?.streamingTools).toBe(true);
  });

  it('authenticates user and returns token and user info', async () => {
    const fakeToken = 'pikrouter_jwt_test_token_12345';
    const fakeUser = { id: 'usr_1', email: 'customer@app.com', name: 'Test User' };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: fakeToken, user: fakeUser }),
    } as unknown as Response);

    const result = await loginPikRouter({
      email: 'customer@app.com',
      password: 'password123',
      saveKey: false,
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      DEFAULT_PIKROUTER_AUTH_URL,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'customer@app.com', password: 'password123' }),
      }),
    );
    expect(result.token).toBe(fakeToken);
    expect(result.user).toEqual(fakeUser);
  });

  it('throws descriptive error on authentication failure', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Invalid credentials' }),
      text: async () => 'Invalid credentials',
    } as unknown as Response);

    await expect(
      loginPikRouter({
        email: 'customer@app.com',
        password: 'wrongpassword',
        saveKey: false,
      }),
    ).rejects.toThrow(/PikRouter authentication failed \(401\): Invalid credentials/);
  });

  it('creates an OpenAiCompatClient configured with PikRouter credentials', () => {
    const client = createPikRouterClient({
      token: 'test_token',
      model: 'gemini-1.5-flash',
    });
    expect(client).toBeDefined();
    expect(client.name).toBe('openai-compat:gemini-1.5-flash');
  });

  it('resolves pikrouter provider using resolveLlm when key is in env', () => {
    // Nothing is cached and PikRouter ships no seed ids, so resolution must
    // refuse with an actionable message instead of sending an invented model.
    expect(() =>
      resolveLlm({ provider: 'pikrouter', env: { PIKROUTER_API_KEY: 'test-token' } as NodeJS.ProcessEnv }),
    ).toThrow(/no model is known yet/);

    // Once a model is known (live catalog, or an explicit selection), it resolves.
    clearLiveModelsCache();
    const resolved = resolveLlm({
      provider: 'pikrouter',
      model: 'deepseek/deepseek-v4-flash',
      env: { PIKROUTER_API_KEY: 'test-token' } as NodeJS.ProcessEnv,
    });
    expect(resolved.providerId).toBe('pikrouter');
    expect(resolved.baseUrl).toBe('https://pikpam.com/api');
    expect(resolved.model).toBe('deepseek/deepseek-v4-flash');
  });

  it('streams completion deltas via streamPikRouterCompletion', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" from"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" PikRouter!"}}]}\n\n',
      'data: [DONE]\n\n',
    ];

    let chunkIdx = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (chunkIdx < chunks.length) {
          controller.enqueue(new TextEncoder().encode(chunks[chunkIdx++]));
        } else {
          controller.close();
        }
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
    } as unknown as Response);

    const received: string[] = [];
    for await (const delta of streamPikRouterCompletion({
      token: 'fake-token',
      messages: [{ role: 'user', content: 'Hi' }],
    })) {
      received.push(delta);
    }

    expect(received.join('')).toBe('Hello from PikRouter!');
  });

  it('applies deepseek effort style and flattens array messages to strings for PikRouter wire payloads', async () => {
    expect(effortStyleFor(DEFAULT_PIKROUTER_BASE_URL)).toBe('deepseek');

    let sentBody: Record<string, unknown> | undefined;
    globalThis.fetch = vi.fn().mockImplementation(async (_url, opts) => {
      sentBody = JSON.parse(opts.body);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n'));
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        body: stream,
      };
    });

    const client = createPikRouterClient({ token: 'test-token' });
    const messages = [
      { role: 'system', content: 'You are helpful' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          { type: 'text', text: 'world' },
        ],
      },
    ] as unknown as Parameters<typeof client.completeTurnStream>[0];

    let output = '';
    await client.completeTurnStream!(messages, {}, (delta) => {
      output += delta;
    });

    expect(output).toBe('ok');
    expect(sentBody).toBeDefined();
    // Verify that message content at index 1 is strictly a string (not an array)
    const wireMessages = sentBody!.messages as Array<{ role: string; content: unknown }>;
    expect(typeof wireMessages[1].content).toBe('string');
    expect(wireMessages[1].content).toBe('Hello\nworld');
  });

  it('registers the PikRouter client on pi with a bounded model window', () => {
    const target = pikRouterPiTarget(
      { contextWindow: 1_048_576 },
      'DeepSeek-V4.1-Flash',
      DEFAULT_PIKROUTER_BASE_URL,
      'test-token',
    );
    expect(target.providerId).toBe('gitu-pikrouter');
    expect(target.contextWindow).toBe(1_048_576);
    // Plain text models stay text-only behind the PikRouter gateway...
    expect(target.vision).toBe(false);
    // ...but SubQ Savant is multimodal upstream and advertises image input.
    const subq = pikRouterPiTarget({ contextWindow: 1_048_576 }, 'subq-savant-1.4', DEFAULT_PIKROUTER_BASE_URL, 'test-token');
    expect(subq.vision).toBe(true);
    expect(piProviderConfig(subq).models?.[0]?.input).toEqual(['text', 'image']);
    // The advertised 1M window is clamped to the budget pi must compact within.
    expect(piProviderConfig(target).models?.[0]?.contextWindow).toBe(PLATFORM_SAFETY_MAX_TOKENS);
  });

  it('supports pikprovider alias and configures piProviderConfig for PiNativeRuntime', () => {
    expect(providerSpec('pikprovider')?.id).toBe('pikrouter');
    expect(providerSpec('pik')?.id).toBe('pikrouter');

    const resolved = resolveLlm({
      provider: 'pikprovider',
      model: 'deepseek/deepseek-v4-flash',
      env: { PIKROUTER_API_KEY: 'test-token', HERMES_RUNTIME: 'pi' } as NodeJS.ProcessEnv,
    });
    expect(resolved.providerId).toBe('pikrouter');
    expect(resolved.client.nativeTask?.mode).toBe('pi-native');

    const piConfig = piProviderConfig({
      providerId: 'gitu-pikrouter',
      baseUrl: DEFAULT_PIKROUTER_BASE_URL,
      apiKey: 'test-token',
      modelId: 'deepseek-chat',
      vision: true,
    });
    const model = piConfig.models?.[0];
    // The PikRouter vision policy is decided when the target is built (plain
    // text models resolve text-only, SubQ-style families resolve vision), so
    // the registration trusts it: an image-capable target keeps image input.
    expect(model?.input).toEqual(['text', 'image']);
    expect(
      piProviderConfig({
        providerId: 'gitu-pikrouter',
        baseUrl: DEFAULT_PIKROUTER_BASE_URL,
        apiKey: 'test-token',
        modelId: 'deepseek-chat',
        vision: false,
      }).models?.[0]?.input,
    ).toEqual(['text']);
    expect(model?.thinkingLevelMap).toMatchObject({
      medium: 'high',
      high: 'high',
      max: 'max',
    });
    expect(model?.compat).toMatchObject({
      thinkingFormat: 'deepseek',
      requiresReasoningContentOnAssistantMessages: true,
      maxTokensField: 'max_tokens',
      supportsDeveloperRole: false,
      supportsStore: false,
    });
  });

  it('makes pikrouter the first main/default provider in PROVIDERS and resolveLlm', () => {
    expect(Object.keys(PROVIDERS)[0]).toBe('pikrouter');
    const resolved = resolveLlm({
      model: 'deepseek/deepseek-v4-flash',
      env: {
        PIKROUTER_API_KEY: 'pik-token',
        OPENAI_API_KEY: 'openai-token',
      } as NodeJS.ProcessEnv,
    });
    expect(resolved.providerId).toBe('pikrouter');
  });

  it('derives a pikrouter default from live models instead of a hardcoded id', () => {
    const spec = PROVIDERS['pikrouter']!;
    const live = [
      { id: 'openrouter/free' },
      { id: 'particle-ai/particle-1:free' },
      { id: 'deepseek/deepseek-v4-flash' },
    ];
    // A paid, published model is preferred over a free one.
    expect(pickLiveDefaultModel(spec, live)).toBe('deepseek/deepseek-v4-flash');
    // With only free models published, one of them is still a valid answer.
    expect(pickLiveDefaultModel(spec, live.slice(0, 2))).toBe('openrouter/free');
    // An empty catalog yields nothing rather than a fabricated id.
    expect(pickLiveDefaultModel(spec, [])).toBe('');
  });

  it('registers a new PikRouter account via registerPikRouter', async () => {
    const fakeToken = 'pikrouter_registered_jwt_999';
    const fakeUser = { id: 'usr_new', email: 'newuser@app.com', name: 'New User' };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: fakeToken, user: fakeUser }),
    } as unknown as Response);

    const result = await registerPikRouter({
      name: 'New User',
      email: 'newuser@app.com',
      password: 'password123',
      saveKey: false,
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      DEFAULT_PIKROUTER_REGISTER_URL,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'New User', email: 'newuser@app.com', password: 'password123' }),
      }),
    );
    expect(result.token).toBe(fakeToken);
    expect(result.user).toEqual(fakeUser);
  });

  it('builds the PikRouter Hosted OAuth authorize URL and parses callback tokens', () => {
    const url = buildPikRouterAuthorizeUrl({
      redirectUri: 'https://your-app.com/callback',
      state: 'random_state',
    });
    expect(url).toBe(
      `${DEFAULT_PIKROUTER_AUTHORIZE_URL}?client_id=${DEFAULT_PIKROUTER_OAUTH_CLIENT_ID}&redirect_uri=${encodeURIComponent('https://your-app.com/callback')}&state=random_state`,
    );

    const parsed = parsePikRouterOAuthCallback(
      '?token=jwt_abc_123&user_id=uuid-456&email=user%40pikpam.com&state=random_state',
      { saveKey: false },
    );
    expect(parsed).toEqual({
      token: 'jwt_abc_123',
      userId: 'uuid-456',
      email: 'user@pikpam.com',
      state: 'random_state',
    });

    const page = authPage(true, false, true, false, false, { pikrouterOAuth: true });
    // Auth page now initiates OAuth via /api/auth/pikrouter/start (server-bound state cookie)
    // rather than directly constructing the OAuth URL client-side.
    expect(page).toContain('/api/auth/pikrouter/start');
    // Token from callback URL is POSTed with echoed state to /api/auth/pikrouter for validation.
    expect(page).toContain('/api/auth/pikrouter');
    // Token is stripped from the URL immediately after callback to prevent link sharing.
    expect(page).toContain('history.replaceState');
    expect(page).toContain("localStorage.setItem('auth_token'");
    expect(page).toContain('Continue with Pikpam');
    // Verify custom sign-in and create account form fields are completely removed
    expect(page).not.toContain('<form');
    expect(page).not.toContain('name="password"');
    // Verify onboarding uses Pikpam OAuth flow and omits legacy password registration
    expect(ONBOARDING_JS).toContain("startPikRouterOAuth('/callback')");
    expect(ONBOARDING_JS).not.toContain('setupPikPassword');
    expect(ONBOARDING_JS).not.toContain('setupPikName');
    expect(ONBOARDING_JS).not.toContain('authSetupPikRouter');
  });

  it('converts USD to PikRouter credits accurately (100 credits = $1.00 USD)', () => {
    expect(PIKROUTER_CREDITS_PER_USD).toBe(100);
    expect(usdToPikRouterCredits(0)).toBe(0);
    expect(usdToPikRouterCredits(1)).toBe(100);
    expect(usdToPikRouterCredits(0.5)).toBe(50);
    expect(usdToPikRouterCredits(0.01)).toBe(1);
    expect(usdToPikRouterCredits(0.0015)).toBe(0.15);
    expect(usdToPikRouterCredits(0.00004)).toBe(0.004);
  });

  it('formats PikRouter credits cleanly for user display', () => {
    expect(formatPikRouterCredits(0)).toBe('0 credits');
    expect(formatPikRouterCredits(1)).toBe('1 credit');
    expect(formatPikRouterCredits(50)).toBe('50 credits');
    expect(formatPikRouterCredits(49.8)).toBe('49.8 credits');
    expect(formatPikRouterCredits(0.15)).toBe('0.15 credits');
    expect(formatPikRouterCredits(50, { includeUnit: false })).toBe('50');
    expect(formatPikRouterCredits(49.8, { includeUnit: false })).toBe('49.8');
  });

  it('fetches user credits balance and usage from PikRouter API', async () => {
    const fakeCreditsPayload = {
      credits: {
        balance: 50,
        available: 50,
        usdValue: 0.5,
        currencyFormatted: '$0.50',
        creditRate: '100 Credits = $1.00 USD',
      },
      usage: {
        lifetimeSpentCredits: 0.25,
        totalUsageCalls: 4,
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => fakeCreditsPayload,
    } as unknown as Response);

    const creditsRes = await fetchPikRouterCredits({ token: 'test-pik-token' });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      DEFAULT_PIKROUTER_CREDITS_URL,
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-pik-token',
        }),
      }),
    );
    expect(creditsRes.ok).toBe(true);
    expect(creditsRes.credits.balance).toBe(50);
    expect(creditsRes.credits.available).toBe(50);
    expect(creditsRes.credits.creditRate).toBe('100 Credits = $1.00 USD');
    expect(creditsRes.usage?.lifetimeSpentCredits).toBe(0.25);
  });

  it('builds the PikRouter topup URL with token and redirect URI', () => {
    expect(DEFAULT_PIKROUTER_TOPUP_URL).toBe('https://pikpam.com/oauth/topup');
    const url = buildPikRouterTopupUrl({
      clientId: 'client_gitu_agent',
      token: 'jwt_user_token_123',
      redirectUri: 'https://your-app.com/dashboard',
    });
    expect(url).toBe('https://pikpam.com/oauth/topup?client_id=client_gitu_agent&token=jwt_user_token_123&redirect_uri=https%3A%2F%2Fyour-app.com%2Fdashboard');
  });

  it('keeps all providers in UI catalog, preserves usable selections, and defaults to pikrouter when empty', async () => {
    const context = createContext({
      S: {
        sel: { model: 'openai::gpt-4.1-mini' },
        settings: {},
        models: [],
        modelsLoaded: false,
      },
      $: () => null,
      esc: String,
      providerIsUsable: (p: any) => Boolean(p && (p.usable || p.hasKey || p.signedIn)),
      persist: vi.fn(),
      syncModelLabel: vi.fn(),
      updateModelMeta: vi.fn(),
      modelOptionsHtml: () => '',
      modelSearchText: () => '',
      Date,
      api: async (url: string) => {
        if (url === '/api/models' || url === '/api/models?refresh=1') {
          return {
            providers: [
              { id: 'pikrouter', label: 'PikRouter', usable: true, hasKey: true, defaultModel: 'DeepSeek-V4.1-Flash', models: [{ id: 'DeepSeek-V4.1-Flash' }] },
              { id: 'openai', label: 'OpenAI', usable: true, hasKey: true, defaultModel: 'gpt-4.1-mini', models: [{ id: 'gpt-4.1-mini' }] },
              { id: 'alibaba', label: 'Alibaba', usable: true, hasKey: true, defaultModel: 'qwen3.8-max', models: [{ id: 'qwen3.8-max' }] },
            ],
            selection: { provider: 'openai', model: 'gpt-4.1-mini', updatedAt: '2026-11-14T12:00:00Z' },
          };
        }
        return {};
      },
    });
    const bootstrapSrc = readFileSync('src/server/ui-assets/scripts/bootstrap.js', 'utf8');
    const ensureStart = bootstrapSrc.indexOf('  function providerIsUsable');
    const ensureEnd = bootstrapSrc.indexOf('  function startPikRouterOAuth');
    new Script(bootstrapSrc.slice(ensureStart, ensureEnd) + '\n' + UI_MODEL_CATALOG_JS).runInContext(context);
    await context.loadModelCatalog(true);
    expect(context.S.models.map((p: any) => p.id)).toEqual(['pikrouter', 'openai', 'alibaba']);
    expect(context.S.sel.model).toBe('openai::gpt-4.1-mini');
    context.S.sel.model = '';
    context.ensureUsableModelSelection();
    expect(context.S.sel.model).toBe('pikrouter::DeepSeek-V4.1-Flash');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { piProviderConfig } from '../src/llm/pi-native.js';
import {
  buildWindowsCmdCommandLine,
  CLI_HARNESS_DEFINITIONS,
  CliHarnessClient,
  cliHarnessInfo,
  configureCliHarnesses,
  discoverCodexCliModelsFromDisk,
  installCliProvider,
  managedCliToolsDir,
  parseCliHarnessOutput,
  quoteWindowsCmdArg,
  type ExecOptions,
} from '../src/llm/cli-harnesses.js';
import { configureAntigravitySubscription } from '../src/llm/antigravity-subscription.js';
import { LlmError } from '../src/llm/llm.js';
import { isTransientLlmError } from '../src/llm/resilient.js';
import { PROVIDERS } from '../src/llm/providers.js';
import { modelBrandFor, providerBrandFor } from '../src/llm/model-brand.js';
import { modelIcon } from '../src/server/model-icons.js';
import {
  configurePiChatgpt,
  startChatgptLogin,
  submitChatgptLoginCode,
  waitForChatgptLogin,
} from '../src/llm/pi-chatgpt.js';
import {
  configurePiCopilot,
  GITHUB_COPILOT_PI_PROVIDER,
  githubCopilotSubscriptionInfo,
  startGithubCopilotLogin,
  waitForGithubCopilotLogin,
} from '../src/llm/pi-copilot.js';
import { resolveModelCatalog } from '../src/llm/resolved-model-catalog.js';
import { CoworkStore } from '../src/cowork/store.js';
import { executeCoworkTool, type CoworkToolPerms, type CoworkToolScope } from '../src/cowork/tools.js';
import type { ToolContext } from '../src/tools/tools.js';
import type { PiAuthInteraction, PiModelRuntime, PiSdk } from '../src/llm/pi/sdk.js';

const folders: string[] = [];
afterEach(() => {
  configurePiChatgpt();
  configurePiCopilot();
  configureCliHarnesses();
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  folders.push(dir);
  return dir;
}

describe('Max reasoning effort provider compatibility', () => {
  it('caps max -> high on PikRouter and respects supportsReasoningEffort: false and live maxTokens', () => {
    const cfg = piProviderConfig({
      providerId: 'gitu-pikrouter',
      baseUrl: 'https://pikpam.com/v1',
      apiKey: 'sk-test',
      modelId: 'subq-savant-1.4',
      reasoning: false,
      supportsReasoningEffort: false,
      contextWindow: 4_000_000,
      maxTokens: 4096,
    });
    const model = cfg.models[0]!;
    expect(model.reasoning).toBe(false);
    expect(model.maxTokens).toBe(4096);
    expect(model.contextWindow).toBe(4_000_000); // preserves real advertised context window
    expect(model.compat?.supportsReasoningEffort).toBe(false);
    expect(model.thinkingLevelMap?.max).toBe('high');
  });

  it('keeps distinct max reasoning on direct DeepSeek and Alibaba DashScope (thinkingFormat: qwen)', () => {
    const ds = piProviderConfig({
      providerId: 'gitu-deepseek',
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'sk-ds',
      modelId: 'deepseek-reasoner',
    });
    expect(ds.models[0]!.compat?.thinkingFormat).toBe('deepseek');
    expect(ds.models[0]!.thinkingLevelMap?.max).toBe('max');

    const qwen = piProviderConfig({
      providerId: 'gitu-alibaba',
      baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      apiKey: 'sk-qwen',
      modelId: 'qwen3.6-plus',
    });
    expect(qwen.models[0]!.compat?.thinkingFormat).toBe('qwen');
    expect(qwen.models[0]!.thinkingLevelMap?.max).toBe('max');
  });

  it('caps max -> high on generic OpenAI-compatible routers like OpenRouter', () => {
    const or = piProviderConfig({
      providerId: 'gitu-openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or',
      modelId: 'openai/o3',
    });
    expect(or.models[0]!.thinkingLevelMap?.max).toBe('high');
  });
});

describe('Universal OAuth code submission, Pi native subscriptions & CLI harnesses', () => {
  it('submits a pasted authorization code to resolve a pending ChatGPT browser login', async () => {
    const home = makeTempDir('gitu-chatgpt-code-');
    const credentials = new Map<string, { type: string; access: string }>();
    let capturedCode = '';

    const runtime: PiModelRuntime = {
      registerProvider: () => {},
      getModel: () => ({}),
      getModels: () => [{ id: 'gpt-5.4', name: 'GPT-5.4', contextWindow: 400_000, input: ['text', 'image'] }],
      listCredentials: async () => [...credentials].map(([providerId, c]) => ({ providerId, type: c.type })),
      getAuth: async () => undefined,
      login: async (providerId, _type, interaction: PiAuthInteraction) => {
        const method = await interaction.prompt({
          type: 'select',
          message: 'Select method',
          options: [{ id: 'browser' }, { id: 'device_code' }],
        });
        expect(method).toBe('browser');
        interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize?state=1' });
        capturedCode = await interaction.prompt({ type: 'input', message: 'Paste code or redirect URL' });
        credentials.set(providerId, { type: 'oauth', access: 'tok_ok' });
        return { type: 'oauth', access: 'tok_ok' };
      },
      logout: async () => {},
    };
    configurePiChatgpt({
      loadSdk: async () => ({ ModelRuntime: { create: async () => runtime } }) as unknown as PiSdk,
      authPath: () => path.join(home, 'pi', 'auth.json'),
    });

    const started = await startChatgptLogin();
    expect(started.authUrl).toContain('auth.openai.com');
    expect(started.needsCode).toBe(true);
    expect(started.loginId).toBeTruthy();

    const ok = await submitChatgptLoginCode(started.loginId!, 'code_12345');
    expect(ok).toBe(true);
    expect(capturedCode).toBe('code_12345');
    expect(await waitForChatgptLogin(started.loginId!)).toBe(true);
  });

  it('starts GitHub Copilot device-code OAuth natively via pi and surfaces userCode', async () => {
    const home = makeTempDir('gitu-copilot-');
    const credentials = new Map<string, { type: string; access: string }>();
    let approve!: () => void;

    const runtime: PiModelRuntime = {
      registerProvider: () => {},
      getModel: () => ({}),
      getModels: () => [{ id: 'gpt-4o', name: 'GPT-4o (Copilot)', contextWindow: 128_000, input: ['text', 'image'] }],
      listCredentials: async () => [...credentials].map(([providerId, c]) => ({ providerId, type: c.type })),
      getAuth: async () => undefined,
      login: async (providerId, _type, interaction: PiAuthInteraction) => {
        interaction.notify({
          type: 'device_code',
          userCode: 'GHCP-9988',
          verificationUri: 'https://github.com/login/device',
        });
        await new Promise<void>((resolve) => {
          approve = resolve;
        });
        credentials.set(providerId, { type: 'oauth', access: 'ghu_ok' });
        return { type: 'oauth', access: 'ghu_ok' };
      },
      logout: async () => {},
    };
    configurePiCopilot({
      loadSdk: async () => ({ ModelRuntime: { create: async () => runtime } }) as unknown as PiSdk,
      authPath: () => path.join(home, 'pi', 'auth.json'),
    });

    const started = await startGithubCopilotLogin();
    expect(started.userCode).toBe('GHCP-9988');
    expect(started.authUrl).toBe('https://github.com/login/device');
    expect(started.instructions).toContain('verification code');

    approve();
    expect(await waitForGithubCopilotLogin(started.loginId!)).toBe(true);
    const info = await githubCopilotSubscriptionInfo(true);
    expect(info.signedIn).toBe(true);
    expect(GITHUB_COPILOT_PI_PROVIDER).toBe('github-copilot');
  });

  it('marks Pi-native subscriptions as no-CLI-needed and CLI harnesses as cliInstallable in resolveModelCatalog', async () => {
    const catalog = await resolveModelCatalog({
      fetchModelCatalog: async () => new Map(),
      providerKey: () => undefined,
      cachedLiveModels: async () => undefined,
      chatgptSubscriptionInfo: async () => ({ available: true, signedIn: false, models: [{ id: 'gpt-5.4', vision: true, effortLevels: ['low', 'high'], isDefault: true }] }),
      claudeSubscriptionInfo: async () => ({ available: true, signedIn: false, models: [{ id: 'claude-sonnet-4-5', vision: true, effortLevels: ['low', 'high'], isDefault: true }] }),
      githubCopilotSubscriptionInfo: async () => ({ available: true, signedIn: false, models: [{ id: 'gpt-4o', vision: true, effortLevels: ['low', 'high'], isDefault: true }] }),
      antigravitySubscriptionInfo: async () => ({ available: false, signedIn: false, models: [{ id: 'gemini-3-pro', vision: true, effortLevels: ['low', 'high'], isDefault: true }] }),
      cliHarnessInfo: async (id) => ({
        id,
        available: id === 'opencode-cli',
        signedIn: id === 'opencode-cli',
        live: id === 'opencode-cli',
        cliCommand: id.replace('-cli', ''),
        cliInstallable: true,
        cliInstallLabel: `Install ${id}`,
        models: id === 'opencode-cli' ? [{ id: `${id}/discovered`, vision: true, effortLevels: ['low', 'high'], isDefault: true }] : [],
        ...(id === 'opencode-cli' ? {} : { error: 'Not installed' }),
      }),
    });

    const byId = new Map(catalog.providers.map((p) => [p.id, p]));
    expect(byId.get('chatgpt')?.piNativeSubscription).toBe(true);
    expect(byId.get('claude-code')?.piNativeSubscription).toBe(true);
    expect(byId.get('github-copilot')?.piNativeSubscription).toBe(true);
    expect(byId.get('antigravity')?.cliInstallable).toBe(true);
    expect(byId.get('antigravity')?.cliInstalled).toBe(false);
    expect(byId.get('opencode-cli')?.cliInstallable).toBe(true);
    expect(byId.get('opencode-cli')?.usable).toBe(true);
    expect(byId.get('opencode-cli')?.live).toBe(true);
    expect(byId.get('codex-cli')?.cliInstallable).toBe(true);
    expect(byId.get('codex-cli')?.usable).toBe(false);
    expect(byId.get('codex-cli')?.live).toBe(false);
    expect(byId.get('codex-cli')?.models).toEqual([]);
    // Duplicate CLI harnesses removed.
    expect(byId.has('claude-cli')).toBe(false);
    expect(byId.has('gemini-cli')).toBe(false);
  });
});

describe('Chief of Staff delegation tracking, live dispatch & oversight tools', () => {
  it('tracks delegations, dispatches immediately, and lets Chief inspect teammates & read cross-chat history', async () => {
    const dir = makeTempDir('gitu-chief-oversight-');
    const store = new CoworkStore(path.join(dir, 'cowork.json'));
    const chief = store.saveAgent({ name: 'P.A', tagline: 'Chief of Staff', chiefOfStaff: true, systemPrompt: 'Lead the team.' });
    const scout = store.saveAgent({ name: 'Scout', tagline: 'Researcher', systemPrompt: 'Research deeply.' });
    const chiefConv = store.saveConversation({ kind: 'dm', memberIds: [chief.id] });
    const scoutConv = store.saveConversation({ kind: 'dm', memberIds: [scout.id] });

    const dispatched: string[] = [];
    const chiefScope: CoworkToolScope = {
      agent: chief,
      store,
      conversationId: chiefConv.id,
      dispatchTeammateDelegation: (delegationId) => {
        dispatched.push(delegationId);
      },
    };
    const ctx: ToolContext = { cwd: dir };
    const chiefPerms: CoworkToolPerms = {
      allowWrites: true,
      allowShell: false,
      allowConfig: true,
      chief: true,
      browser: false,
    };
    const scoutPerms: CoworkToolPerms = {
      allowWrites: true,
      allowShell: false,
      allowConfig: false,
      chief: false,
      browser: false,
    };

    // 1. Chief delegates a task to Scout via message_teammate
    const msgRes = await executeCoworkTool(
      ctx,
      'message_teammate',
      { to: 'Scout', text: 'Compare Pikpam and Hermes architecture.' },
      chiefPerms,
      chiefScope,
    );
    expect(msgRes.ok).toBe(true);
    const idMatch = msgRes.output.match(/tracking id:\s*([a-z0-9-]+)/i);
    expect(idMatch?.[1]).toBeTruthy();
    const delegationId = idMatch![1]!;
    expect(dispatched).toEqual([delegationId]);

    // Verify delegation record was persisted in CoworkStore
    const record = store.getDelegation(delegationId);
    expect(record).toMatchObject({
      originConversationId: chiefConv.id,
      fromAgentId: chief.id,
      toAgentId: scout.id,
      status: 'queued',
    });

    // Simulate Scout replying in Scout's DM conversation
    store.appendMessage(scoutConv.id, {
      senderKind: 'agent',
      senderId: scout.id,
      senderName: scout.name,
      text: 'Comparison complete: Pikpam uses Pi native runtime with managed workspace.',
    });

    // 2. Chief checks team_manage action:"status"
    const statusRes = await executeCoworkTool(ctx, 'team_manage', { action: 'status' }, chiefPerms, chiefScope);
    expect(statusRes.ok).toBe(true);
    expect(statusRes.output).toContain(delegationId);
    expect(statusRes.output).toContain('Scout');

    // 3. Chief inspects Scout directly via team_manage action:"inspect"
    const inspectRes = await executeCoworkTool(ctx, 'team_manage', { action: 'inspect', name: 'Scout' }, chiefPerms, chiefScope);
    expect(inspectRes.ok).toBe(true);
    expect(inspectRes.output).toContain('Comparison complete: Pikpam uses Pi native runtime');

    // 4. Chief reads Scout's DM history directly via conversation_history({ teammate: 'Scout' })
    const histRes = await executeCoworkTool(ctx, 'conversation_history', { teammate: 'Scout', limit: 10 }, chiefPerms, chiefScope);
    expect(histRes.ok).toBe(true);
    expect(histRes.output).toContain('Comparison complete: Pikpam uses Pi native runtime');

    // 5. Non-Chief agent remains scoped to its own conversation and cannot read Chief's DM
    store.appendMessage(chiefConv.id, {
      senderKind: 'user',
      senderId: 'user',
      senderName: 'You',
      text: 'Private note for Chief only.',
    });
    const scoutScope: CoworkToolScope = { agent: scout, store, conversationId: scoutConv.id };
    const scoutHist = await executeCoworkTool(ctx, 'conversation_history', { teammate: 'P.A', limit: 10 }, scoutPerms, scoutScope);
    expect(scoutHist.ok).toBe(true);
    expect(scoutHist.output).not.toContain('Private note for Chief only.');
  });
});

describe('Dynamic CLI model discovery & true lab/provider brand icons', () => {
  it('has zero hardcoded model lists for CLI harnesses in PROVIDERS or CLI_HARNESS_DEFINITIONS', () => {
    expect(Object.keys(CLI_HARNESS_DEFINITIONS).sort()).toEqual(['codex-cli', 'opencode-cli']);
    expect(PROVIDERS['opencode-cli']?.models).toEqual([]);
    expect(PROVIDERS['opencode-cli']?.defaultModel).toBe('');
    expect(PROVIDERS['codex-cli']?.models).toEqual([]);
    expect(PROVIDERS['codex-cli']?.defaultModel).toBe('');
    expect('claude-cli' in PROVIDERS).toBe(false);
    expect('gemini-cli' in PROVIDERS).toBe(false);
  });

  it('discovers all models dynamically from opencode models, supports --refresh, preserves exact prefixes, and deduplicates concurrent runs', async () => {
    const many = Array.from({ length: 120 }, (_, i) => `opencode/model-${i + 1}`).concat([
      'alibaba/qwen3.8-max',
      'openrouter/~anthropic/claude-sonnet-latest',
      'openrouter/z-ai/glm-5.3:free',
    ]);
    const calls: string[][] = [];
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async (_bin, args) => {
        calls.push(args);
        await new Promise((r) => setTimeout(r, 15));
        return { exitCode: 0, stdout: many.join('\n'), stderr: '' };
      },
    });

    // Concurrent reads deduplicate into one CLI invocation.
    const [infoA, infoB] = await Promise.all([cliHarnessInfo('opencode-cli', false), cliHarnessInfo('opencode-cli', false)]);
    expect(calls).toEqual([['models']]);
    expect(infoA.available).toBe(true);
    expect(infoA.signedIn).toBe(true);
    expect(infoA.live).toBe(true);
    expect(infoA.models.length).toBe(123);
    expect(infoB.models.length).toBe(123);
    // Exact provider/model IDs preserved without rewriting prefixes.
    expect(infoA.models.map((m) => m.id)).toContain('alibaba/qwen3.8-max');
    expect(infoA.models.map((m) => m.id)).toContain('openrouter/~anthropic/claude-sonnet-latest');
    expect(infoA.models.map((m) => m.id)).toContain('openrouter/z-ai/glm-5.3:free');

    // Refresh passes --refresh.
    const refreshed = await cliHarnessInfo('opencode-cli', true);
    expect(calls).toEqual([['models'], ['models', '--refresh']]);
    expect(refreshed.live).toBe(true);
  });

  it('never fabricates OpenCode models or marks live when opencode models fails or returns empty', async () => {
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async () => ({ exitCode: 1, stdout: '', stderr: 'Error: not logged in to OpenCode' }),
    });
    const failed = await cliHarnessInfo('opencode-cli', true);
    expect(failed.available).toBe(true);
    expect(failed.signedIn).toBe(false);
    expect(failed.live).toBe(false);
    expect(failed.models).toEqual([]);
    expect(failed.error).toContain('Sign in required');

    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async () => ({ exitCode: 0, stdout: '\n', stderr: '' }),
    });
    const empty = await cliHarnessInfo('opencode-cli', true);
    expect(empty.live).toBe(false);
    expect(empty.signedIn).toBe(false);
    expect(empty.models).toEqual([]);
    expect(empty.error).toBe('Sign in required');
  });

  it('discovers Codex CLI models via codex debug models, filtering out hidden/unavailable entries', async () => {
    const fakeHome = makeTempDir('gitu-codex-debug-');
    const codexDir = path.join(fakeHome, '.codex');
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(path.join(codexDir, 'config.toml'), 'model = "gpt-6-luna"\n');

    const calls: string[][] = [];
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/codex',
      codexHome: () => codexDir,
      execBinary: async (_bin, args) => {
        calls.push(args);
        if (args[0] === 'login' && args[1] === 'status') {
          return { exitCode: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' };
        }
        if (args[0] === 'debug' && args[1] === 'models') {
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              models: [
                { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', supported_in_api: true },
                {
                  slug: 'gpt-6-luna',
                  display_name: 'GPT-6-Luna',
                  visibility: 'list',
                  supported_in_api: true,
                  context_window: 272000,
                  input_modalities: ['text', 'image'],
                  supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'xhigh' }],
                },
                { slug: 'gpt-disabled', display_name: 'Disabled', visibility: 'list', supported_in_api: false },
                { slug: 'gpt-5.6-luna', display_name: 'GPT-5.6-Luna', visibility: 'list', supported_in_api: true },
              ],
            }),
            stderr: '',
          };
        }
        return { exitCode: 1, stdout: '', stderr: 'unexpected command' };
      },
    });

    const info = await cliHarnessInfo('codex-cli', true);
    expect(calls).toEqual([
      ['login', 'status'],
      ['debug', 'models'],
    ]);
    expect(info.available).toBe(true);
    expect(info.signedIn).toBe(true);
    expect(info.live).toBe(true);
    expect(info.source).toBe('cli');
    expect(info.models.map((m) => m.id)).toEqual(['gpt-6-luna', 'gpt-5.6-luna']);
    expect(info.models.find((m) => m.id === 'gpt-6-luna')?.isDefault).toBe(true);
    expect(info.models.find((m) => m.id === 'gpt-6-luna')?.effortLevels).toContain('max');
  });

  it('reports Sign in required and empty models when Codex CLI is not signed in', async () => {
    const fakeHome = makeTempDir('gitu-codex-unauth-');
    const codexDir = path.join(fakeHome, '.codex');
    mkdirSync(codexDir, { recursive: true });
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/codex',
      codexHome: () => codexDir,
      execBinary: async (_bin, args) => {
        if (args[0] === 'login' && args[1] === 'status') {
          return { exitCode: 1, stdout: '', stderr: 'Not logged in\n' };
        }
        return {
          exitCode: 0,
          stdout: JSON.stringify({ models: [{ slug: 'unauth-catalog-model', visibility: 'list' }] }),
          stderr: '',
        };
      },
    });

    const info = await cliHarnessInfo('codex-cli', true);
    expect(info.available).toBe(true);
    expect(info.signedIn).toBe(false);
    expect(info.live).toBe(false);
    expect(info.models).toEqual([]);
    expect(info.error).toBe('Sign in required');
  });

  it('falls back to $CODEX_HOME/models_cache.json and config.toml when codex debug models is unavailable', async () => {
    const fakeHome = makeTempDir('gitu-codex-cache-');
    const codexDir = path.join(fakeHome, 'custom-codex-home');
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(path.join(codexDir, 'auth.json'), JSON.stringify({ access_token: 'tok' }));
    writeFileSync(path.join(codexDir, 'config.toml'), 'model = "gpt-6-luna"\n');
    writeFileSync(
      path.join(codexDir, 'models_cache.json'),
      JSON.stringify({
        models: [
          { slug: 'hidden-internal', visibility: 'hide' },
          {
            slug: 'gpt-6-luna',
            display_name: 'GPT-6-Luna',
            visibility: 'list',
            context_window: 272000,
            input_modalities: ['text', 'image'],
            supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'xhigh' }],
          },
          {
            slug: 'gpt-5.6-luna',
            display_name: 'GPT-5.6-Luna',
            visibility: 'list',
            context_window: 272000,
            input_modalities: ['text', 'image'],
          },
        ],
      }),
    );

    // Direct disk discovery honors CODEX_HOME and returns [] on empty dir (zero fallback slugs).
    const diskModels = discoverCodexCliModelsFromDisk(undefined, { CODEX_HOME: codexDir });
    expect(diskModels.map((m) => m.id)).toEqual(['gpt-6-luna', 'gpt-5.6-luna']);
    expect(diskModels.find((m) => m.id === 'gpt-6-luna')?.isDefault).toBe(true);
    expect(diskModels.find((m) => m.id === 'gpt-6-luna')?.effortLevels).toContain('max');
    expect(discoverCodexCliModelsFromDisk(makeTempDir('gitu-codex-empty-'))).toEqual([]);

    // Harness falls back to disk cache when `codex debug models` is unsupported.
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/codex',
      codexHome: () => codexDir,
      execBinary: async (_bin, args) => {
        if (args[0] === 'login' && args[1] === 'status') {
          return { exitCode: 2, stdout: '', stderr: 'error: unrecognized subcommand status' };
        }
        return { exitCode: 2, stdout: '', stderr: 'error: unrecognized subcommand debug' };
      },
    });
    const info = await cliHarnessInfo('codex-cli', true);
    expect(info.live).toBe(true);
    expect(info.signedIn).toBe(true);
    expect(info.source).toBe('cache');
    expect(info.models.map((m) => m.id)).toEqual(['gpt-6-luna', 'gpt-5.6-luna']);
  });

  it('resolves true lab icons for harness-prefixed models and true provider icons for every provider', async () => {
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/claude-opus-5-6' })).toMatchObject({
      id: 'anthropic',
      kind: 'lab',
      iconUrl: '/api/model-icons/lab/anthropic.svg',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/gpt-5-codex' })).toMatchObject({
      id: 'openai',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/gemini-4-neon' })).toMatchObject({
      id: 'google',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/deepseek-v4-pro' })).toMatchObject({
      id: 'deepseek',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'pikrouter', { id: 'subq-savant-1.4' })).toMatchObject({
      id: 'subq',
      kind: 'lab',
      iconUrl: '/api/model-icons/lab/subq.svg',
    });
    expect(modelBrandFor(undefined, 'alibaba', { id: 'ccai-pro', ownedBy: 'system' })).toMatchObject({
      id: 'alibaba',
      kind: 'provider',
      iconUrl: '/api/model-icons/provider/alibaba.svg',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'alibaba-cn/MiniMax/MiniMax-M3' })).toMatchObject({
      id: 'minimax',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'alibaba-token-plan/qwen3.8-max' })).toMatchObject({
      id: 'alibaba',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'openrouter/~anthropic/claude-sonnet-latest' })).toMatchObject({
      id: 'anthropic',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'openrouter/z-ai/glm-5.3:tee' })).toMatchObject({
      id: 'zai',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/nemotron-3.5-super-vl' })).toMatchObject({
      id: 'nvidia',
      kind: 'lab',
    });
    expect(modelBrandFor(undefined, 'opencode-cli', { id: 'opencode/mimo-v2.6-flash-free' })).toMatchObject({
      id: 'xiaomi',
      kind: 'lab',
    });

    expect(providerBrandFor('chatgpt')).toMatchObject({ id: 'openai', iconUrl: '/api/model-icons/provider/openai.svg' });
    expect(providerBrandFor('claude-code')).toMatchObject({ id: 'anthropic', iconUrl: '/api/model-icons/provider/anthropic.svg' });
    expect(providerBrandFor('codex-cli')).toMatchObject({ id: 'openai', iconUrl: '/api/model-icons/provider/openai.svg' });
    expect(providerBrandFor('opencode-cli')).toMatchObject({ id: 'opencode', iconUrl: '/api/model-icons/provider/opencode.svg' });
    expect(providerBrandFor('github-copilot')).toMatchObject({ id: 'github-copilot', iconUrl: '/api/model-icons/provider/github-copilot.svg' });

    const pikSvg = (await modelIcon('provider', 'pikrouter'))?.toString('utf8') ?? '';
    expect(pikSvg).toContain('<svg');
    expect(pikSvg).not.toContain('M9.8132 15.9038L9 18.75');
    expect(pikSvg).toContain('#19D8F4');
  });

  it('executes codex-cli via stdin with non-interactive flags, parses JSONL output, and fails fast on usage limits', async () => {
    const calls: Array<{ args: string[]; opts?: ExecOptions }> = [];
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/codex',
      execBinary: async (_bin, args, opts) => {
        calls.push({ args, opts });
        return {
          exitCode: 0,
          stdout: [
            JSON.stringify({ type: 'thread.started', thread_id: 'thr_1' }),
            JSON.stringify({ type: 'turn.started' }),
            JSON.stringify({ type: 'item.completed', item: { type: 'reasoning', text: 'Checking files' } }),
            JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'All good!' } }),
            JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 120, output_tokens: 15, cached_input_tokens: 40 } }),
          ].join('\n'),
          stderr: '',
        };
      },
    });

    const usages: Array<{ inputTokens: number; outputTokens: number; cachedTokens: number }> = [];
    const client = new CliHarnessClient('codex-cli', 'gpt-6-luna', process.cwd());
    const reply = await client.complete(
      [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Say hello.' },
      ],
      { onUsage: (u) => usages.push(u) },
    );

    expect(reply).toBe('All good!');
    expect(client.lastReasoning).toBe('Checking files');
    expect(usages).toEqual([{ inputTokens: 120, outputTokens: 15, cachedTokens: 40 }]);
    expect(calls[0]?.args).toEqual([
      'exec',
      '--model',
      'gpt-6-luna',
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
    ]);
    expect(calls[0]?.opts?.stdin).toContain('Be brief.');
    expect(calls[0]?.opts?.stdin).toContain('Say hello.');

    // Usage limit / quota error must fail fast (non-transient) instead of triggering 30-min Cowork retries.
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/codex',
      execBinary: async () => ({
        exitCode: 1,
        stdout: [
          JSON.stringify({ type: 'thread.started', thread_id: 'thr_2' }),
          JSON.stringify({
            type: 'turn.failed',
            error: { message: 'You’ve hit your usage limit. Upgrade to Plus to continue using Codex, or try again at Jan 3rd, 2027 2:20 PM.' },
          }),
        ].join('\n'),
        stderr: 'WARN codex_mcp_startup: skipped',
      }),
    });

    let caught: unknown;
    try {
      await new CliHarnessClient('codex-cli', 'gpt-6-luna').complete([{ role: 'user', content: 'hi' }]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(LlmError);
    expect((caught as LlmError).details.kind).toBe('quota_exhausted');
    expect((caught as LlmError).message).toContain('usage limit');
    expect(isTransientLlmError(caught as Error)).toBe(false);
  });

  it('executes opencode-cli with JSONL parsing, temp-file spillover for large prompts, and fatal error classification', async () => {
    const calls: Array<{ args: string[]; opts?: ExecOptions }> = [];
    let attachedFileDuringCall: string | undefined;
    let attachedFileExistedDuringCall = false;
    const { existsSync } = await import('node:fs');

    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async (_bin, args, opts) => {
        calls.push({ args, opts });
        const fileIdx = args.indexOf('--file');
        if (fileIdx >= 0 && args[fileIdx + 1]) {
          attachedFileDuringCall = args[fileIdx + 1];
          attachedFileExistedDuringCall = existsSync(attachedFileDuringCall);
        }
        return {
          exitCode: 0,
          stdout: [
            JSON.stringify({ type: 'step_start', sessionID: 'ses_1' }),
            JSON.stringify({ type: 'text', part: { type: 'text', text: 'PONG' } }),
            JSON.stringify({
              type: 'step_finish',
              part: { tokens: { input: 350, output: 12, cache: { read: 100 } } },
            }),
          ].join('\n'),
          stderr: '',
        };
      },
    });

    const client = new CliHarnessClient('opencode-cli', 'opencode/big-pickle');
    // 1. Short prompt goes directly after `--` with no stdin pipe.
    const smallReply = await client.complete([{ role: 'user', content: '- leading dash prompt' }]);
    expect(smallReply).toBe('PONG');
    expect(calls[0]?.args).toEqual([
      'run',
      '--pure',
      '--title',
      'gitu',
      '--model',
      'opencode/big-pickle',
      '--format',
      'json',
      '--',
      '- leading dash prompt',
    ]);
    expect(calls[0]?.opts?.stdin).toBeUndefined();
    expect(calls[0]?.opts?.env?.['OPENCODE_CONFIG_CONTENT']).toBeTruthy();

    // 2. Large (>16 KB) Cowork system prompt spills to `--file` and is cleaned up afterward.
    const bigSystem = 'System rules:\n' + 'rule '.repeat(4000);
    const bigReply = await client.complete([
      { role: 'system', content: bigSystem },
      { role: 'user', content: 'Hello there' },
    ]);
    expect(bigReply).toBe('PONG');
    expect(attachedFileDuringCall).toBeTruthy();
    expect(attachedFileExistedDuringCall).toBe(true);
    expect(existsSync(attachedFileDuringCall!)).toBe(false);
    expect(calls[1]?.args).toContain('--file');
    expect(calls[1]?.args.at(-1)).toContain('Hello there');

    // 3. Disabled workspace model (403, isRetryable: false) and empty balance fail fast (non-transient).
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async () => ({
        exitCode: 1,
        stdout: JSON.stringify({
          type: 'error',
          error: {
            name: 'APIError',
            data: {
              message: 'Model access is disabled for claude-sonnet-4-6 in this workspace.',
              statusCode: 403,
              isRetryable: false,
            },
          },
        }),
        stderr: '',
      }),
    });
    let accessErr: unknown;
    try {
      await new CliHarnessClient('opencode-cli', 'opencode/claude-sonnet-4-6').complete([{ role: 'user', content: 'hi' }]);
    } catch (err) {
      accessErr = err;
    }
    expect(accessErr).toBeInstanceOf(LlmError);
    expect((accessErr as LlmError).details.kind).toBe('access');
    expect((accessErr as LlmError).message).toContain('Model access is disabled');
    expect(isTransientLlmError(accessErr as Error)).toBe(false);

    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async () => ({
        exitCode: 1,
        stdout: JSON.stringify({
          type: 'error',
          error: {
            name: 'APIError',
            data: { message: 'Your balance is empty. Add balance or switch to a free model.' },
          },
        }),
        stderr: '',
      }),
    });
    let billingErr: unknown;
    try {
      await new CliHarnessClient('opencode-cli', 'opencode/claude-opus-4-6').complete([{ role: 'user', content: 'hi' }]);
    } catch (err) {
      billingErr = err;
    }
    expect(billingErr).toBeInstanceOf(LlmError);
    expect((billingErr as LlmError).details.kind).toBe('billing');
    expect(isTransientLlmError(billingErr as Error)).toBe(false);

    // 4. Missing binary fails fast with `access`, never `provider_unavailable`.
    configureCliHarnesses({ findBinary: () => undefined });
    let missingErr: unknown;
    try {
      await new CliHarnessClient('opencode-cli', 'opencode/big-pickle').complete([{ role: 'user', content: 'hi' }]);
    } catch (err) {
      missingErr = err;
    }
    expect(missingErr).toBeInstanceOf(LlmError);
    expect((missingErr as LlmError).details.kind).toBe('access');
    expect(isTransientLlmError(missingErr as Error)).toBe(false);

    // 5. Non-event JSON model output (e.g. `{"type":"feature","ok":true}`) is preserved verbatim.
    const rawJson = parseCliHarnessOutput('opencode-cli', '{"type":"feature","ok":true}');
    expect(rawJson.text).toBe('{"type":"feature","ok":true}');
  });

  it('quotes Windows .cmd paths containing spaces cleanly, falls back to managed prefix on EACCES, and avoids npm 404 for antigravity', async () => {
    expect(quoteWindowsCmdArg('C:\\Program Files\\nodejs\\npm.cmd')).toBe('"C:\\Program Files\\nodejs\\npm.cmd"');
    expect(buildWindowsCmdCommandLine('C:\\Program Files\\nodejs\\npm.cmd', ['install', '-g', 'opencode-ai'])).toBe(
      '""C:\\Program Files\\nodejs\\npm.cmd" install -g opencode-ai"',
    );

    // Fallback to user-writable --prefix when global `npm install -g` fails (e.g. EACCES).
    const execCalls: Array<{ bin: string; args: string[]; pathEnv?: string }> = [];
    let installedInManaged = false;
    configureCliHarnesses({
      findBinary: (names) => {
        if (names.includes('npm')) return 'C:\\Program Files\\nodejs\\npm.cmd';
        if (names.includes('opencode') && installedInManaged) return path.join(managedCliToolsDir(), 'opencode.cmd');
        return undefined;
      },
      execBinary: async (bin, args, opts) => {
        const pathKey = Object.keys(opts?.env ?? {}).find((k) => k.toLowerCase() === 'path');
        execCalls.push({ bin, args, pathEnv: pathKey ? opts?.env?.[pathKey] : undefined });
        if (args.includes('--prefix')) {
          installedInManaged = true;
          return { exitCode: 0, stdout: 'added 1 package', stderr: '' };
        }
        return { exitCode: 1, stdout: '', stderr: 'npm error code EACCES' };
      },
    });

    const installRes = await installCliProvider('opencode-cli');
    expect(installRes.ok).toBe(true);
    expect(installRes.installed).toBe(true);
    expect(execCalls).toHaveLength(2);
    expect(execCalls[0]?.args).toEqual(['install', '-g', 'opencode-ai']);
    expect(execCalls[1]?.args).toEqual(['install', '-g', '--prefix', managedCliToolsDir(), 'opencode-ai']);
    expect(execCalls[0]?.pathEnv).toContain('C:\\Program Files\\nodejs');

    // Antigravity must NOT invoke nonexistent `npm install -g @google/antigravity`.
    const agyExecSpy = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    configureAntigravitySubscription({ findBinary: () => undefined });
    configureCliHarnesses({
      findBinary: (names) => (names.includes('npm') ? 'C:\\Program Files\\nodejs\\npm.cmd' : undefined),
      execBinary: agyExecSpy,
    });
    try {
      const agyRes = await installCliProvider('antigravity');
      expect(agyRes.ok).toBe(false);
      expect(agyRes.error).toContain('agy');
      expect(agyExecSpy).not.toHaveBeenCalled();
    } finally {
      configureAntigravitySubscription();
    }

    // Real Windows end-to-end check: spawning a .cmd located under a folder WITH SPACES succeeds.
    if (process.platform === 'win32') {
      const tmp = makeTempDir('gitu-win-cmd-');
      const spacedDir = path.join(tmp, 'Program Files Mock', 'nodejs');
      mkdirSync(spacedDir, { recursive: true });
      const fakeNpm = path.join(spacedDir, 'npm.cmd');
      const fakeOut = path.join(spacedDir, 'opencode.cmd');
      writeFileSync(
        fakeNpm,
        `@echo off\r\nif "%1"=="install" (\r\n  echo @echo off> "${fakeOut}"\r\n  echo installed %*\r\n  exit /b 0\r\n)\r\nexit /b 1\r\n`,
      );
      const { existsSync } = await import('node:fs');
      configureCliHarnesses({
        findBinary: (names) => {
          if (names.includes('npm')) return fakeNpm;
          if (names.includes('opencode') && existsSync(fakeOut)) return fakeOut;
          return undefined;
        },
      });
      const realWinRes = await installCliProvider('opencode-cli');
      expect(realWinRes.ok, realWinRes.error).toBe(true);
      expect(realWinRes.binaryPath).toBe(fakeOut);
    }
  });
});

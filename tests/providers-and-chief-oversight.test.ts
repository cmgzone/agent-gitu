import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { piProviderConfig } from '../src/llm/pi-native.js';
import {
  cliHarnessInfo,
  configureCliHarnesses,
  discoverCodexCliModelsFromDisk,
} from '../src/llm/cli-harnesses.js';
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
    expect(model.contextWindow).toBe(400_000); // clamped to pi's MAX_CONTEXT_WINDOW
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
        cliCommand: id.replace('-cli', ''),
        cliInstallable: true,
        cliInstallLabel: `Install ${id}`,
        models: [{ id: `${id}-default`, vision: true, effortLevels: ['low', 'high'], isDefault: true }],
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
    expect(byId.get('gemini-cli')?.cliInstallable).toBe(true);
    expect(byId.get('codex-cli')?.cliInstallable).toBe(true);
    expect(byId.get('claude-cli')?.cliInstallable).toBe(true);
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
  it('discovers all models dynamically from opencode models without an 80-model cap', async () => {
    const many = Array.from({ length: 120 }, (_, i) => `opencode/claude-sonnet-${i + 1}`).concat([
      'opencode/gpt-5-codex',
      'opencode/gemini-4-neon',
      'opencode/deepseek-v4-pro',
    ]);
    configureCliHarnesses({
      findBinary: () => '/usr/local/bin/opencode',
      execBinary: async () => ({ exitCode: 0, stdout: many.join('\n'), stderr: '' }),
    });
    const info = await cliHarnessInfo('opencode-cli', true);
    expect(info.available).toBe(true);
    expect(info.models.length).toBe(123);
    expect(info.models.find((m) => m.id === 'opencode/gpt-5-codex')?.displayName).toContain('GPT');
  });

  it('discovers Codex CLI models dynamically from ~/.codex/models_cache.json and config.toml', () => {
    const fakeHome = makeTempDir('gitu-codex-cache-');
    const codexDir = path.join(fakeHome, '.codex');
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(path.join(codexDir, 'config.toml'), 'model = "gpt-5.4-codex"\n');
    writeFileSync(
      path.join(codexDir, 'models_cache.json'),
      JSON.stringify({
        models: [
          {
            slug: 'gpt-reserve',
            display_name: 'GPT-Reserve',
            context_window: 272000,
            input_modalities: ['text', 'image'],
            supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'xhigh' }],
          },
          {
            slug: 'gpt-5.4-codex',
            display_name: 'GPT-5.4 Codex',
            context_window: 400000,
            input_modalities: ['text', 'image'],
            supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }],
          },
        ],
      }),
    );
    const models = discoverCodexCliModelsFromDisk(fakeHome);
    expect(models.map((m) => m.id)).toEqual(['gpt-reserve', 'gpt-5.4-codex']);
    expect(models.find((m) => m.id === 'gpt-5.4-codex')?.isDefault).toBe(true);
    expect(models.find((m) => m.id === 'gpt-reserve')?.effortLevels).toContain('max');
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
      id: 'pikrouter',
      kind: 'lab',
    });

    expect(providerBrandFor('chatgpt')).toMatchObject({ id: 'openai', iconUrl: '/api/model-icons/provider/openai.svg' });
    expect(providerBrandFor('claude-code')).toMatchObject({ id: 'anthropic', iconUrl: '/api/model-icons/provider/anthropic.svg' });
    expect(providerBrandFor('gemini-cli')).toMatchObject({ id: 'google', iconUrl: '/api/model-icons/provider/google.svg' });
    expect(providerBrandFor('opencode-cli')).toMatchObject({ id: 'opencode', iconUrl: '/api/model-icons/provider/opencode.svg' });
    expect(providerBrandFor('github-copilot')).toMatchObject({ id: 'github-copilot', iconUrl: '/api/model-icons/provider/github-copilot.svg' });

    const pikSvg = await modelIcon('provider', 'pikrouter');
    expect(pikSvg?.toString('utf8')).toContain('<svg');
  });
});

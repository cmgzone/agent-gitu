import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLAUDE_PI_PROVIDER,
  claudeLoginPending,
  claudeLogout,
  claudeSubscriptionInfo,
  configurePiClaude,
  startClaudeLogin,
  submitClaudeLoginCode,
} from '../src/llm/pi-claude.js';
import {
  antigravityLoginPending,
  antigravityLogout,
  antigravitySubscriptionInfo,
  configureAntigravitySubscription,
  DEFAULT_ANTIGRAVITY_MODELS,
  startAntigravityLogin,
  submitAntigravityLoginCode,
} from '../src/llm/antigravity-subscription.js';
import { AntigravitySubscriptionClient } from '../src/llm/antigravity-client.js';
import { PiSubscriptionClient } from '../src/llm/pi-subscription-client.js';
import { resolveLlm } from '../src/llm/providers.js';
import { resolveModelCatalog } from '../src/llm/resolved-model-catalog.js';
import { GituServer } from '../src/server/server.js';
import type { PiAuthInteraction, PiModelRuntime, PiSdk } from '../src/llm/pi/sdk.js';

const folders: string[] = [];
const savedOrigin = process.env['AGENT_GITU_PUBLIC_ORIGIN'];

function fakeClaudeSdk() {
  const credentials = new Map<string, { type: string; access: string }>();
  const logins: { method?: string; code?: string }[] = [];
  const logouts: string[] = [];
  const runtime: PiModelRuntime = {
    registerProvider: () => {},
    getModel: (providerId, modelId) => ({ providerId, modelId }),
    getModels: () => [
      { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', contextWindow: 200_000, input: ['text', 'image'], thinkingLevelMap: { off: null, low: 'low', high: 'high', max: 'max' } },
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', contextWindow: 200_000, input: ['text', 'image'], thinkingLevelMap: { off: null, high: 'high' } },
    ],
    listCredentials: async () => [...credentials].map(([providerId, cred]) => ({ providerId, type: cred.type })),
    getAuth: async (providerId) => {
      const cred = credentials.get(providerId);
      return cred ? { auth: { apiKey: cred.access } } : undefined;
    },
    completeSimple: async () => ({ content: [{ type: 'text', text: 'claude ok' }], stopReason: 'stop' }),
    login: async (providerId, _type, interaction: PiAuthInteraction) => {
      const method = await interaction.prompt({
        type: 'select',
        message: 'Select Anthropic login method:',
        options: [{ id: 'browser' }, { id: 'copy_code' }],
      });
      interaction.notify({ type: 'auth_url', url: 'https://claude.ai/oauth/authorize?client_id=test' });
      const code = await interaction.prompt({
        type: 'manual_code',
        message: 'Paste code',
      });
      logins.push({ method, code });
      if (code !== 'valid-code#state') throw new Error('Invalid code');
      const cred = { type: 'oauth', access: 'claude-oauth-token' };
      credentials.set(providerId, cred);
      return cred;
    },
    logout: async (providerId) => {
      logouts.push(providerId);
      credentials.delete(providerId);
    },
  };
  return {
    sdk: { ModelRuntime: { create: async () => runtime } } as unknown as PiSdk,
    credentials,
    logins,
    logouts,
  };
}

function fakeAgyChild() {
  const proc = new EventEmitter() as unknown as ChildProcess & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: { write: (chunk: string) => void; chunks: string[] };
    kill: () => boolean;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  const chunks: string[] = [];
  proc.stdin = { write: (chunk: string) => { chunks.push(chunk); }, chunks };
  proc.kill = () => {
    proc.emit('exit', 1);
    return true;
  };
  return proc;
}

beforeEach(() => {
  delete process.env['AGENT_GITU_PUBLIC_ORIGIN'];
});

afterEach(() => {
  configurePiClaude();
  configureAntigravitySubscription();
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
  if (savedOrigin === undefined) delete process.env['AGENT_GITU_PUBLIC_ORIGIN'];
  else process.env['AGENT_GITU_PUBLIC_ORIGIN'] = savedOrigin;
});

describe('Claude Code subscription provider', () => {
  it('lists Anthropic models, handles hosted copy_code login + submitClaudeLoginCode, and logs out', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-claude-'));
    folders.push(home);
    const fake = fakeClaudeSdk();
    configurePiClaude({ loadSdk: async () => fake.sdk, authPath: () => path.join(home, 'pi', 'auth.json') });

    const before = await claudeSubscriptionInfo(true);
    expect(before).toMatchObject({ available: true, signedIn: false });
    expect(before.models.map((m) => m.id)).toEqual(['claude-sonnet-4-5', 'claude-opus-4-6']);

    process.env['AGENT_GITU_PUBLIC_ORIGIN'] = 'https://gitu.example.com';
    const start = await startClaudeLogin();
    expect(start).toMatchObject({
      alreadySignedIn: false,
      authUrl: 'https://claude.ai/oauth/authorize?client_id=test',
      needsCode: true,
    });
    expect(claudeLoginPending()).toBe(true);

    const finished = await submitClaudeLoginCode(start.loginId!, 'valid-code#state');
    expect(finished).toBe(true);
    expect(fake.logins).toEqual([{ method: 'copy_code', code: 'valid-code#state' }]);
    expect(claudeLoginPending()).toBe(false);
    expect((await claudeSubscriptionInfo(true)).signedIn).toBe(true);

    await claudeLogout();
    expect(fake.logouts).toEqual([CLAUDE_PI_PROVIDER]);
    expect((await claudeSubscriptionInfo(true)).signedIn).toBe(false);
  });
});

describe('Google Antigravity CLI subscription provider', () => {
  it('reports unavailable gracefully when agy binary is missing', async () => {
    configureAntigravitySubscription({ findBinary: () => undefined });
    const info = await antigravitySubscriptionInfo(true);
    expect(info.available).toBe(false);
    expect(info.signedIn).toBe(false);
    expect(info.models).toEqual(DEFAULT_ANTIGRAVITY_MODELS);
    expect(info.error).toContain('agy');

    const client = new AntigravitySubscriptionClient('gemini-4-carbon');
    await expect(client.complete([{ role: 'user', content: 'hi' }])).rejects.toThrow('agy');
  });

  it('checks status, completes login with authUrl + code, and runs agy -p JSON completions', async () => {
    let signedIn = false;
    const execCalls: string[][] = [];
    const child = fakeAgyChild();

    configureAntigravitySubscription({
      findBinary: () => '/usr/local/bin/agy',
      execAgy: async (_bin, args) => {
        execCalls.push(args);
        if (args[0] === 'login' && args[1] === '--status') {
          return { exitCode: signedIn ? 0 : 1, stdout: '', stderr: '' };
        }
        if (args[0] === 'logout') {
          signedIn = false;
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (args[0] === '-p') {
          if (!signedIn) return { exitCode: 1, stdout: '', stderr: 'authentication required' };
          return { exitCode: 0, stdout: JSON.stringify({ response: 'hello from antigravity' }), stderr: '' };
        }
        return { exitCode: 1, stdout: '', stderr: '' };
      },
      spawnLogin: () => {
        setTimeout(() => {
          child.stdout.emit('data', 'Open https://accounts.google.com/o/oauth2/v2/auth?client=agy to sign in\n');
        }, 10);
        return child;
      },
    });

    expect((await antigravitySubscriptionInfo(true)).signedIn).toBe(false);

    process.env['AGENT_GITU_PUBLIC_ORIGIN'] = 'https://gitu.example.com';
    const start = await startAntigravityLogin();
    expect(start.alreadySignedIn).toBe(false);
    expect(start.authUrl).toContain('https://accounts.google.com/');
    expect(start.needsCode).toBe(true);
    expect(antigravityLoginPending()).toBe(true);

    const submitPromise = submitAntigravityLoginCode(start.loginId!, 'auth-code-123');
    signedIn = true;
    child.emit('exit', 0);
    expect(await submitPromise).toBe(true);
    expect(child.stdin.chunks).toEqual(['auth-code-123\n']);
    expect((await antigravitySubscriptionInfo(true)).signedIn).toBe(true);

    const client = new AntigravitySubscriptionClient('gemini-4-neon');
    const answer = await client.complete([{ role: 'user', content: 'Say hi' }]);
    expect(answer).toBe('hello from antigravity');
    expect(execCalls.some((a) => a[0] === '-p' && a.includes('--model') && a.includes('gemini-4-neon') && a.includes('--output-format') && a.includes('json'))).toBe(true);

    await antigravityLogout();
    expect((await antigravitySubscriptionInfo(true)).signedIn).toBe(false);
  });
});

describe('provider routing and model catalog integration', () => {
  it('routes claude-code and antigravity providers without API keys', () => {
    const claude = resolveLlm({ provider: 'claude-code', model: 'claude-sonnet-4-5', env: {} });
    expect(claude.providerId).toBe('claude-code');
    expect(claude.keyEnvVar).toBe('CLAUDE_SUBSCRIPTION');
    expect(claude.client).toBeInstanceOf(PiSubscriptionClient);

    const antigravity = resolveLlm({ provider: 'antigravity', model: 'gemini-4-carbon', env: {} });
    expect(antigravity.providerId).toBe('antigravity');
    expect(antigravity.keyEnvVar).toBe('ANTIGRAVITY_SUBSCRIPTION');
    expect(antigravity.client).toBeInstanceOf(AntigravitySubscriptionClient);
  });

  it('exposes all three subscription providers in resolveModelCatalog without leaking keys', async () => {
    const catalog = await resolveModelCatalog({
      fetchModelCatalog: async () => new Map(),
      cachedLiveModels: async () => [],
      providerKey: () => undefined,
      chatgptSubscriptionInfo: async () => ({
        available: true,
        signedIn: true,
        planType: 'plus',
        models: [{ id: 'gpt-6-astra', vision: true, effortLevels: ['low', 'high'], isDefault: true }],
      }),
      claudeSubscriptionInfo: async () => ({
        available: true,
        signedIn: true,
        models: [{ id: 'claude-sonnet-4-5', vision: true, effortLevels: ['high'], isDefault: true }],
      }),
      antigravitySubscriptionInfo: async () => ({
        available: false,
        signedIn: false,
        models: DEFAULT_ANTIGRAVITY_MODELS,
        error: 'Install the Google Antigravity CLI (agy) to use your Antigravity subscription.',
      }),
      githubCopilotSubscriptionInfo: async () => ({ available: true, signedIn: false, models: [] }),
      cliHarnessInfo: async (id) => ({
        id,
        available: false,
        signedIn: false,
        live: false,
        cliCommand: id.replace('-cli', ''),
        cliInstallable: true,
        cliInstallLabel: `Install ${id}`,
        models: [],
      }),
    });

    const chatgpt = catalog.providers.find((p) => p.id === 'chatgpt');
    const claude = catalog.providers.find((p) => p.id === 'claude-code');
    const agy = catalog.providers.find((p) => p.id === 'antigravity');
    expect(chatgpt).toMatchObject({ auth: 'chatgpt-subscription', signedIn: true, usable: true, hasKey: false });
    expect(claude).toMatchObject({ auth: 'claude-subscription', signedIn: true, usable: true, hasKey: false });
    expect(agy).toMatchObject({ auth: 'antigravity-subscription', signedIn: false, usable: false, available: false });
  });

  it('serves authenticated HTTP auth/login/code/logout endpoints for Claude Code and Antigravity', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-sub-http-'));
    folders.push(home);
    let claudeSigned = false;
    let agySigned = false;
    const server = new GituServer({
      cwd: home,
      port: 0,
      autoInstallLsp: false,
      mailInboxWatching: false,
      claudeSubscriptionInfo: async () => ({ available: true, signedIn: claudeSigned, models: [] }),
      startClaudeLogin: async () => ({ alreadySignedIn: false, authUrl: 'https://claude.ai/oauth/test', loginId: 'c1', needsCode: true }),
      submitClaudeLoginCode: async (_id, code) => {
        if (code !== 'ok-claude') throw new Error('bad code');
        claudeSigned = true;
        return true;
      },
      claudeLogout: async () => { claudeSigned = false; },
      antigravitySubscriptionInfo: async () => ({ available: true, signedIn: agySigned, models: DEFAULT_ANTIGRAVITY_MODELS }),
      startAntigravityLogin: async () => ({ alreadySignedIn: false, authUrl: 'https://accounts.google.com/test', loginId: 'a1', needsCode: true }),
      submitAntigravityLoginCode: async (_id, code) => {
        if (code !== 'ok-agy') throw new Error('bad code');
        agySigned = true;
        return true;
      },
      antigravityLogout: async () => { agySigned = false; },
    });

    try {
      const base = 'http://127.0.0.1:' + (await server.start());
      const post = (route: string, body?: object, cookie = '') =>
        fetch(base + route, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
          body: JSON.stringify(body ?? {}),
        });

      const account = { name: 'Owner', email: 'owner@example.com', password: 'Disposable subscription test passphrase' };
      expect((await post('/api/auth/register', account)).status).toBe(201);
      const login = await post('/api/auth/login', account);
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

      expect((await fetch(base + '/api/claude-code/auth')).status).toBe(401);
      expect((await post('/api/claude-code/login', {}, cookie)).status).toBe(202);
      expect((await post('/api/claude-code/code', { loginId: 'c1', code: 'ok-claude' }, cookie)).status).toBe(200);
      expect(await (await fetch(base + '/api/claude-code/auth', { headers: { cookie } })).json()).toMatchObject({ loggedIn: true });
      expect((await fetch(base + '/api/claude-code/auth', { method: 'DELETE', headers: { origin: base, cookie } })).status).toBe(200);
      expect(claudeSigned).toBe(false);

      expect((await post('/api/antigravity/login', {}, cookie)).status).toBe(202);
      expect((await post('/api/antigravity/code', { loginId: 'a1', code: 'ok-agy' }, cookie)).status).toBe(200);
      expect(await (await fetch(base + '/api/antigravity/auth', { headers: { cookie } })).json()).toMatchObject({ loggedIn: true });
      expect((await fetch(base + '/api/antigravity/auth', { method: 'DELETE', headers: { origin: base, cookie } })).status).toBe(200);
      expect(agySigned).toBe(false);
    } finally {
      await server.stop();
    }
  }, 30_000);
});

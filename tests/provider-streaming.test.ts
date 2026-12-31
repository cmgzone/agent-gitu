import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AntigravitySubscriptionClient } from '../src/llm/antigravity-client.js';
import { configureAntigravitySubscription } from '../src/llm/antigravity-subscription.js';
import {
  applyCodexAppServerNotification,
  createOpenCodeSseTurnTracker,
  parseOpenCodeProvidersPayload,
  resolveOpenCodeActiveModel,
} from '../src/llm/cli-daemons.js';
import {
  CliHarnessClient,
  configureCliHarnesses,
  discoverOpenCodeModelsFromDisk,
} from '../src/llm/cli-harnesses.js';
import { createProseStreamer } from '../src/agent/action-parser.js';
import { visibleCoworkText } from '../src/cowork/visible-text.js';
import { toolBrowse, validateToolParams, type ToolContext } from '../src/tools/tools.js';
import type { BrowserBridge, BrowserState } from '../src/browser/browser.js';
import { CHATGPT_PI_PROVIDER, configurePiChatgpt } from '../src/llm/pi-chatgpt.js';
import { PiSubscriptionClient } from '../src/llm/pi-subscription-client.js';
import type { PiModelRuntime, PiSdk } from '../src/llm/pi/sdk.js';

afterEach(() => {
  configureCliHarnesses();
  configureAntigravitySubscription();
  configurePiChatgpt();
});

describe('Pi-style real-time streaming across non-OpenAI-compat providers', () => {
  it('streams OpenCode CLI reasoning and text JSONL chunks incrementally without duplicating cumulative part updates', async () => {
    configureCliHarnesses({
      findBinary: () => '/usr/bin/opencode',
      execBinary: async (_bin, _args, opts) => {
        const lines = [
          JSON.stringify({ type: 'reasoning', part: { id: 'r1', text: 'Check' } }) + '\n',
          JSON.stringify({ type: 'reasoning', part: { id: 'r1', text: 'Checking files' } }) + '\n',
          // Simulate a chunk split right in the middle of a JSON line.
          '{"type":"text","part":{"id":"t1","text":"Hel',
          'lo"}}\n',
          JSON.stringify({ type: 'text', part: { id: 't1', text: 'Hello world!' } }) + '\n',
          JSON.stringify({ type: 'step_finish', part: { tokens: { input: 12, output: 5, cache: { read: 2 } } } }) + '\n',
        ];
        for (const chunk of lines) {
          opts?.onStdoutChunk?.(chunk);
        }
        return { exitCode: 0, stdout: lines.join(''), stderr: '' };
      },
    });

    const deltas: string[] = [];
    const reasoningDeltas: string[] = [];
    const usages: unknown[] = [];
    const client = new CliHarnessClient('opencode-cli', 'opencode/demo');
    const text = await client.completeStream(
      [{ role: 'user', content: 'Say hello' }],
      {
        onReasoningDelta: (r) => reasoningDeltas.push(r),
        onUsage: (u) => usages.push(u),
      },
      (d) => deltas.push(d),
    );

    expect(deltas).toEqual(['Hello', ' world!']);
    expect(reasoningDeltas).toEqual(['Check', 'ing files']);
    expect(text).toContain('Hello world!');
    expect(usages).toEqual([{ inputTokens: 12, outputTokens: 5, cachedTokens: 2 }]);
  });

  it('streams Codex CLI item.updated deltas live and does not duplicate on item.completed', async () => {
    configureCliHarnesses({
      findBinary: () => '/usr/bin/codex',
      execBinary: async (_bin, _args, opts) => {
        const frames = [
          JSON.stringify({ type: 'item.updated', item: { id: 'm1', type: 'reasoning', text: 'Plan' } }) + '\n',
          JSON.stringify({ type: 'item.updated', item: { id: 'm2', type: 'agent_message', text: 'First' } }) + '\n',
          JSON.stringify({ type: 'item.updated', item: { id: 'm2', type: 'agent_message', text: 'First part' } }) + '\n',
          JSON.stringify({ type: 'item.completed', item: { id: 'm2', type: 'agent_message', text: 'First part done.' } }) + '\n',
          JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 8, cached_input_tokens: 4 } }) + '\n',
        ];
        for (const f of frames) opts?.onStdoutChunk?.(f);
        return { exitCode: 0, stdout: frames.join(''), stderr: '' };
      },
    });

    const deltas: string[] = [];
    const reasoningDeltas: string[] = [];
    const client = new CliHarnessClient('codex-cli', 'gpt-5.3-codex');
    const text = await client.completeStream(
      [{ role: 'user', content: 'Run check' }],
      { onReasoningDelta: (r) => reasoningDeltas.push(r) },
      (d) => deltas.push(d),
    );

    expect(reasoningDeltas).toEqual(['Plan']);
    expect(deltas).toEqual(['First', ' part', ' done.']);
    expect(text).toBe('First part done.');
  });

  it('streams PiSubscriptionClient thinking_delta and text_delta live via runtime.streamSimple', async () => {
    const fakeRuntime: PiModelRuntime = {
      registerProvider: () => {},
      getModel: (_pid, id) => ({ id }),
      getModels: () => [{ id: 'gpt-6-astra' }],
      listCredentials: async () => [{ providerId: CHATGPT_PI_PROVIDER, type: 'oauth' }],
      getAuth: async () => ({ auth: { apiKey: 'oauth-token' } }),
      completeSimple: async () => ({ content: [{ type: 'text', text: 'fallback' }], stopReason: 'stop' }),
      streamSimple: () => {
        const events = [
          { type: 'thinking_delta', delta: 'Step 1. ' },
          { type: 'thinking_delta', delta: 'Step 2.' },
          { type: 'text_delta', delta: 'Streamed ' },
          { type: 'text_delta', delta: 'live!' },
        ];
        return {
          async *[Symbol.asyncIterator]() {
            for (const ev of events) yield ev;
          },
          async result() {
            return {
              content: [
                { type: 'thinking', thinking: 'Step 1. Step 2.' },
                { type: 'text', text: 'Streamed live!' },
              ],
              stopReason: 'stop',
              usage: { input: 15, output: 6, cacheRead: 5, cacheWrite: 0 },
            };
          },
        };
      },
      login: async () => ({}),
      logout: async () => {},
    };
    configurePiChatgpt({
      loadSdk: async () =>
        ({
          ModelRuntime: { create: async () => fakeRuntime },
        }) as unknown as PiSdk,
    });

    const deltas: string[] = [];
    const reasoning: string[] = [];
    const usages: unknown[] = [];
    const client = new PiSubscriptionClient('gpt-6-astra');
    const text = await client.completeStream(
      [{ role: 'user', content: 'hi' }],
      {
        effort: 'high',
        onReasoningDelta: (r) => reasoning.push(r),
        onUsage: (u) => usages.push(u),
      },
      (d) => deltas.push(d),
    );

    expect(reasoning).toEqual(['Step 1. ', 'Step 2.']);
    expect(deltas).toEqual(['Streamed ', 'live!']);
    expect(text).toBe('Streamed live!');
    expect(client.lastReasoning).toBe('Step 1. Step 2.');
    expect(usages).toEqual([{ inputTokens: 15, outputTokens: 6, cachedTokens: 5 }]);
  });

  it('streams AntigravitySubscriptionClient JSONL deltas live when emitted by agy', async () => {
    configureAntigravitySubscription({
      findBinary: () => '/usr/bin/agy',
      execAgy: async (_bin, _args, opts) => {
        const lines = [
          JSON.stringify({ thinking_delta: 'Thinking...' }) + '\n',
          JSON.stringify({ delta: 'Live ' }) + '\n',
          JSON.stringify({ delta: 'reply' }) + '\n',
          JSON.stringify({ response: 'Live reply' }) + '\n',
        ];
        for (const l of lines) opts?.onStdoutChunk?.(l);
        return { exitCode: 0, stdout: lines.join(''), stderr: '' };
      },
    });

    const deltas: string[] = [];
    const reasoning: string[] = [];
    const client = new AntigravitySubscriptionClient('gemini-4-carbon');
    const text = await client.completeStream(
      [{ role: 'user', content: 'hello' }],
      { onReasoningDelta: (r) => reasoning.push(r) },
      (d) => deltas.push(d),
    );

    expect(reasoning).toEqual(['Thinking...']);
    expect(deltas).toEqual(['Live ', 'reply']);
    expect(text).toBe('Live reply');
  });

  it('tracks OpenCode daemon SSE message.part.delta and cumulative message.part.updated without duplicates', () => {
    const textDeltas: string[] = [];
    const reasoningDeltas: string[] = [];
    const usages: unknown[] = [];
    let idleCount = 0;

    const tracker = createOpenCodeSseTurnTracker('ses_abc', {
      onTextDelta: (d) => textDeltas.push(d),
      onReasoningDelta: (r) => reasoningDeltas.push(r),
      onUsage: (u) => usages.push(u),
      onIdle: () => {
        idleCount += 1;
      },
    });

    // Events for another session must be ignored.
    tracker.processEvent({
      type: 'message.part.updated',
      properties: { sessionID: 'ses_other', part: { id: 'p0', type: 'text', text: 'wrong session' } },
    });

    tracker.processEvent({
      type: 'message.part.updated',
      properties: { sessionID: 'ses_abc', part: { id: 'r1', type: 'reasoning', text: 'Plan' } },
    });
    tracker.processEvent({
      type: 'message.part.delta',
      properties: { sessionID: 'ses_abc', partID: 'r1', field: 'reasoning', delta: ' step' },
    });
    tracker.processEvent({
      type: 'message.part.updated',
      properties: { sessionID: 'ses_abc', part: { id: 'r1', type: 'reasoning', text: 'Plan step!' } },
    });
    tracker.processEvent({
      type: 'message.part.updated',
      properties: { sessionID: 'ses_abc', part: { id: 't1', type: 'text', text: 'Hi' } },
    });
    tracker.processEvent({
      type: 'message.part.delta',
      properties: { sessionID: 'ses_abc', partID: 't1', field: 'text', delta: ' there' },
    });
    tracker.processEvent({
      type: 'message.part.updated',
      properties: {
        sessionID: 'ses_abc',
        part: { id: 's1', type: 'step-finish', tokens: { input: 20, output: 8, cache: { read: 10 } } },
      },
    });
    tracker.processEvent({ type: 'session.idle', properties: { sessionID: 'ses_abc' } });

    expect(reasoningDeltas).toEqual(['Plan', ' step', '!']);
    expect(textDeltas).toEqual(['Hi', ' there']);
    expect(tracker.text).toBe('Hi there');
    expect(tracker.reasoning).toBe('Plan step!');
    expect(usages).toEqual([{ inputTokens: 20, outputTokens: 8, cachedTokens: 10 }]);
    expect(idleCount).toBe(1);
  });

  it('parses OpenCode daemon /config/providers and disk cache models accurately', () => {
    const parsed = parseOpenCodeProvidersPayload({
      providers: [
        {
          id: 'opencode',
          models: {
            'claude-sonnet-5': {
              id: 'claude-sonnet-5',
              name: 'Claude Sonnet 5',
              limit: { context: 200_000 },
              modalities: { input: ['text', 'image'] },
            },
          },
        },
      ],
      default: { opencode: 'claude-sonnet-5' },
    });
    expect(parsed).toEqual([
      {
        id: 'opencode/claude-sonnet-5',
        displayName: 'Claude Sonnet 5',
        vision: true,
        effortLevels: ['low', 'medium', 'high', 'max'],
        isDefault: true,
        contextTokens: 200_000,
      },
    ]);

    const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'gitu-oc-disk-'));
    try {
      mkdirSync(path.join(tmpHome, '.local', 'share', 'opencode'), { recursive: true });
      mkdirSync(path.join(tmpHome, '.cache', 'opencode'), { recursive: true });
      writeFileSync(
        path.join(tmpHome, '.local', 'share', 'opencode', 'auth.json'),
        JSON.stringify({ opencode: { type: 'api', key: 'redacted' } }),
      );
      writeFileSync(
        path.join(tmpHome, '.cache', 'opencode', 'models.json'),
        JSON.stringify({
          opencode: {
            id: 'opencode',
            models: {
              'big-pickle': {
                id: 'big-pickle',
                name: 'Big Pickle',
                limit: { context: 128_000 },
                modalities: { input: ['text'] },
              },
            },
          },
          unconfigured: {
            id: 'unconfigured',
            models: { 'secret-model': { id: 'secret-model' } },
          },
        }),
      );
      const disk = discoverOpenCodeModelsFromDisk(tmpHome);
      expect(disk.map((m) => m.id)).toEqual(['opencode/big-pickle']);
      expect(disk[0]?.displayName).toBe('Big Pickle');
      expect(disk[0]?.vision).toBe(false);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('dispatches Codex app-server v2 streaming notifications and turn completion', () => {
    const textDeltas: string[] = [];
    const reasoningDeltas: string[] = [];
    let completed: { text: string; reasoning?: string; usage?: unknown } | undefined;

    const turn = {
      threadId: 'thr_1',
      text: '',
      reasoning: '',
      onTextDelta: (d: string) => textDeltas.push(d),
      onReasoningDelta: (r: string) => reasoningDeltas.push(r),
      onComplete: (res: { text: string; reasoning?: string; usage?: unknown }) => {
        completed = res;
      },
    };

    applyCodexAppServerNotification('item/reasoning/textDelta', { threadId: 'thr_1', delta: 'Analyzing ' }, turn);
    applyCodexAppServerNotification('item/agentMessage/delta', { threadId: 'thr_1', delta: 'Done' }, turn);
    applyCodexAppServerNotification('item/agentMessage/delta', { threadId: 'thr_1', delta: '!' }, turn);
    applyCodexAppServerNotification(
      'thread/tokenUsage/updated',
      { threadId: 'thr_1', tokenUsage: { last: { inputTokens: 30, outputTokens: 12, cachedInputTokens: 15 } } },
      turn,
    );
    applyCodexAppServerNotification('turn/completed', { threadId: 'thr_1', turn: { status: 'completed' } }, turn);

    expect(reasoningDeltas).toEqual(['Analyzing ']);
    expect(textDeltas).toEqual(['Done', '!']);
    expect(completed).toEqual({
      text: 'Done!',
      reasoning: 'Analyzing',
      usage: { inputTokens: 30, outputTokens: 12, cachedTokens: 15 },
    });
  });

  it('suppresses OpenCode SSE user prompt echoes (in-order and out-of-order) and forwards tool status', () => {
    const textDeltas: string[] = [];
    const statuses: string[] = [];
    let idleCount = 0;

    const tracker = createOpenCodeSseTurnTracker('ses_echo', {
      submittedPrompt: 'User: COMPACTED HISTORY — 33 earlier messages',
      onTextDelta: (d) => textDeltas.push(d),
      onStatus: (s) => statuses.push(s),
      onIdle: () => {
        idleCount += 1;
      },
    });

    // Out-of-order user part arrives BEFORE message.updated identifies role='user'.
    tracker.processEvent({
      type: 'message.part.updated',
      properties: {
        sessionID: 'ses_echo',
        part: { id: 'p_u1', messageID: 'm_user', type: 'text', text: 'User: COMPACTED HISTORY — 33 earlier messages' },
      },
    });
    tracker.processEvent({
      type: 'message.updated',
      properties: { info: { id: 'm_user', sessionID: 'ses_echo', role: 'user' } },
    });

    // Out-of-order assistant part arrives BEFORE message.updated identifies role='assistant'.
    tracker.processEvent({
      type: 'message.part.updated',
      properties: {
        sessionID: 'ses_echo',
        part: { id: 'p_a1', messageID: 'm_asst', type: 'text', text: 'Real reply' },
      },
    });
    tracker.processEvent({
      type: 'message.updated',
      properties: { info: { id: 'm_asst', sessionID: 'ses_echo', role: 'assistant' } },
    });
    tracker.processEvent({
      type: 'message.part.updated',
      properties: {
        sessionID: 'ses_echo',
        part: {
          id: 'p_t1',
          messageID: 'm_asst',
          type: 'tool',
          tool: 'edit',
          state: { status: 'running', input: { filePath: 'src/app.ts' } },
        },
      },
    });
    tracker.processEvent({
      type: 'session.status',
      properties: { sessionID: 'ses_echo', status: { type: 'busy' } },
    });
    tracker.processEvent({
      type: 'session.status',
      properties: { sessionID: 'ses_echo', status: { type: 'idle' } },
    });

    expect(textDeltas).toEqual(['Real reply']);
    expect(tracker.text).toBe('Real reply');
    expect(statuses).toEqual(['Editing app.ts…']);
    expect(idleCount).toBe(1);
  });

  it('filters deprecated OpenCode models and auto-resolves deprecated family aliases', () => {
    const parsed = parseOpenCodeProvidersPayload({
      providers: [
        {
          id: 'opencode',
          models: {
            'deepseek-v4-flash-free': { id: 'deepseek-v4-flash-free', status: 'deprecated' },
            'deepseek-v4.1-flash-free': { id: 'deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash Free' },
          },
        },
      ],
    });
    expect(parsed.map((m) => m.id)).toEqual(['opencode/deepseek-v4.1-flash-free']);

    const resolved = resolveOpenCodeActiveModel(
      'opencode/deepseek-v4-flash-free',
      ['opencode/deepseek-v4.1-flash-free', 'opencode/deepseek-v4-pro'],
      {
        opencode: {
          models: {
            'deepseek-v4-flash-free': { family: 'deepseek-flash-free', status: 'deprecated', last_updated: '2026-07-31' },
            'deepseek-v4.1-flash-free': { family: 'deepseek-flash-free', last_updated: '2026-12-14' },
          },
        },
      },
    );
    expect(resolved.resolvedModel).toBe('opencode/deepseek-v4.1-flash-free');
    expect(resolved.replacedFrom).toBe('opencode/deepseek-v4-flash-free');

    const missing = resolveOpenCodeActiveModel('opencode/totally-gone-model', ['opencode/deepseek-v4.1-flash-free'], {});
    expect(missing.resolvedModel).toBeUndefined();
  });

  it('routes COMPACTED HISTORY into system instructions and strips leaked compaction text from visible Cowork output', async () => {
    let seenArgs: string[] = [];
    configureCliHarnesses({
      findBinary: () => '/usr/bin/opencode',
      execBinary: async (_bin, args) => {
        seenArgs = args;
        return { exitCode: 0, stdout: JSON.stringify({ type: 'text', part: { id: 't1', text: 'Continued cleanly.' } }) + '\n', stderr: '' };
      },
    });
    const client = new CliHarnessClient('opencode-cli', 'opencode/demo');
    await client.complete([
      { role: 'system', content: 'Base system prompt.' },
      { role: 'user', content: 'COMPACTED HISTORY — 10 earlier messages.\nTASK SNAPSHOT BEGIN:\nstate' },
      { role: 'user', content: 'yes do' },
    ]);
    const joinedPrompt = seenArgs[seenArgs.length - 1] ?? '';
    expect(joinedPrompt).not.toContain('User: COMPACTED HISTORY');
    expect(joinedPrompt).toContain('yes do');

    expect(visibleCoworkText('User: COMPACTED HISTORY — 33 earlier messages\nTASK SNAPSHOT BEGIN:\nfoo')).toBe('');
    expect(visibleCoworkText('Done!\n\nUser: COMPACTED HISTORY — 12 earlier messages')).toBe('Done!');
    expect(visibleCoworkText('Example:\n```\nCOMPACTED HISTORY — literal\n```')).toContain('COMPACTED HISTORY — literal');
  });

  it('emits live action status hints while streaming JSON coding actions for CLI harnesses', () => {
    const prose: string[] = [];
    const hints: string[] = [];
    const streamer = createProseStreamer(
      (c) => prose.push(c),
      (h) => hints.push(h),
    );
    const chunks = [
      'Checking the file now. ',
      '{"thought":"Inspect app",',
      '"action":{"type":"use_tool","tool":"apply_edit",',
      '"params":{"path":"src/ui/coding.rs","oldString":"a"}}}',
    ];
    for (const chunk of chunks) streamer(chunk);
    expect(prose.join('')).toBe('Checking the file now. ');
    expect(hints).toContain('Preparing action…');
    expect(hints).toContain('Editing file…');
    expect(hints).toContain('Editing coding.rs…');
  });

  it('supports browser tool viewport resize action with device presets and explicit dimensions', async () => {
    const resizedTo: Array<{ width: number; height: number }> = [];
    const state: BrowserState = {
      available: true,
      url: 'http://localhost:3000',
      title: 'Demo App',
      canBack: false,
      canForward: false,
      loading: false,
      viewport: { width: 1280, height: 800 },
    };
    const mockBrowser: BrowserBridge = {
      available: () => true,
      state: () => state,
      navigate: async (url) => ({ ...state, url }),
      back: async () => state,
      forward: async () => state,
      reload: async () => state,
      click: async () => state,
      type: async () => state,
      screenshot: async () => ({ pngBase64: Buffer.from('png').toString('base64'), state: { ...state } }),
      setViewport: async (width, height) => {
        resizedTo.push({ width, height });
        state.viewport = { width, height };
        return { ...state };
      },
    };
    const ctx = { browser: mockBrowser, cwd: process.cwd() } as unknown as ToolContext;

    expect(validateToolParams('browse', { action: 'resize', viewport: 'mobile' }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'viewport', width: 390, height: 844 }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'resize', width: 50, height: 50 }).valid).toBe(false);

    const r1 = await toolBrowse(ctx, { action: 'resize', viewport: 'mobile' });
    expect(r1.ok).toBe(true);
    expect(r1.output).toContain('375x812 (mobile)');

    const r2 = await toolBrowse(ctx, { action: 'set_viewport', width: 768, height: 1024 });
    expect(r2.ok).toBe(true);
    expect(r2.output).toContain('768x1024');

    const r3 = await toolBrowse(ctx, { action: 'screenshot', viewport: 'wide' });
    expect(r3.ok).toBe(true);
    expect(r3.output).toContain('1920x1080');

    expect(resizedTo).toEqual([
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1920, height: 1080 },
    ]);
  });
});

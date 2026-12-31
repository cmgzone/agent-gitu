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
} from '../src/llm/cli-daemons.js';
import {
  CliHarnessClient,
  configureCliHarnesses,
  discoverOpenCodeModelsFromDisk,
} from '../src/llm/cli-harnesses.js';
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
});

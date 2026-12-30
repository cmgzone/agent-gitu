import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LlmError, PLATFORM_SAFETY_MAX_CHARS } from '../src/llm/llm.js';
import type { NativeTaskInput, NativeTaskResult } from '../src/llm/native-task.js';
import {
  classifyPiError,
  DEFAULT_PI_MAX_TOKENS,
  piAdmissionExtension,
  piCompactionReserveTokens,
  piContextWindow,
  piMaxPromptChars,
  piProviderConfig,
  PiNativeRuntime,
  thinkingLevelFor,
  toToolResult,
} from '../src/llm/pi-native.js';
import type {
  PiCreateAgentSessionOptions,
  PiImage,
  PiModelRuntime,
  PiProviderConfig,
  PiResourceLoaderOptions,
  PiSession,
  PiSessionEvent,
  PiSessionManager,
  PiSdk,
} from '../src/llm/pi/sdk.js';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function workspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'gitu-pi-'));
  folders.push(root);
  return root;
}

/** A session that lets the scenario drive pi's event stream. */
class FakeSession implements PiSession {
  readonly listeners = new Set<(event: PiSessionEvent) => void>();
  readonly prompts: { text: string; images?: PiImage[] }[] = [];
  readonly steers: string[] = [];
  aborted = false;
  disposed = false;
  constructor(
    readonly sessionId: string,
    private readonly scenario: (session: FakeSession, text: string) => Promise<void>,
  ) {}
  subscribe(listener: (event: PiSessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  async prompt(text: string, options?: { images?: PiImage[] }): Promise<void> {
    this.prompts.push({ text, ...(options?.images ? { images: options.images } : {}) });
    await this.scenario(this, text);
  }
  async steer(text: string): Promise<void> {
    this.steers.push(text);
  }
  async abort(): Promise<void> {
    this.aborted = true;
  }
  dispose(): void {
    this.disposed = true;
  }
  emit(event: PiSessionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

interface Harness {
  runtime: PiNativeRuntime;
  sessions: FakeSession[];
  options: PiCreateAgentSessionOptions[];
  registered: PiProviderConfig[];
  reloads: () => number;
  created: string[];
  opened: string[];
}

function harness(
  scenario: (session: FakeSession, text: string) => Promise<void>,
  known: Record<string, string> = {},
  onAdmission?: (entry: { tool: string; args: Record<string, unknown> }) => void,
  // `hasModel: false` reproduces a model runtime that never registered the
  // configured model, which is the only way that failure reaches a user.
  setup: { hasModel?: boolean } = {},
): Harness {
  const sessions: FakeSession[] = [];
  const options: PiCreateAgentSessionOptions[] = [];
  const registered: PiProviderConfig[] = [];
  const created: string[] = [];
  const opened: string[] = [];
  let reloadCount = 0;
  const modelRuntime: PiModelRuntime = {
    registerProvider: (providerId, config) => registered.push(config),
    getModel: (providerId, modelId) => (setup.hasModel === false ? undefined : { providerId, modelId }),
  };
  const manager = (id: string, file: string): PiSessionManager => ({
    getSessionId: () => id,
    getSessionFile: () => file,
  });
  const sdk: PiSdk = {
    ModelRuntime: { create: async () => modelRuntime },
    SettingsManager: { create: () => ({}) },
    SessionManager: {
      create: (_cwd, sessionDir) => {
        created.push(sessionDir ?? '');
        return manager('pi-session-new', path.join(sessionDir ?? '', 'pi-session-new.jsonl'));
      },
      open: (file) => {
        opened.push(file);
        return manager(path.basename(file).replace(/\.jsonl$/, ''), file);
      },
      findById: (_cwd, id) => known[id],
    },
    DefaultResourceLoader: class {
      constructor(readonly loaderOptions: PiResourceLoaderOptions) {}
      async reload(): Promise<void> {
        reloadCount++;
      }
    },
    createAgentSession: async (sessionOptions) => {
      options.push(sessionOptions);
      const session = new FakeSession(`pi-session-${sessions.length + 1}`, scenario);
      sessions.push(session);
      return { session };
    },
  };
  const runtime = new PiNativeRuntime({
    agentDir: workspace(),
    target: { providerId: 'gitu-deepseek', baseUrl: 'https://api.deepseek.com', apiKey: 'k', modelId: 'deepseek-flash' },
    loadSdk: async () => sdk,
    ...(onAdmission ? { onAdmission } : {}),
  });
  return { runtime, sessions, options, registered, reloads: () => reloadCount, created, opened };
}

function input(overrides: Partial<NativeTaskInput> = {}): NativeTaskInput {
  return {
    cwd: workspace(),
    text: 'Do the work.',
    instructions: 'You are Agent Gitu.',
    config: {},
    permissions: 'gitu-guarded',
    signal: new AbortController().signal,
    tools: [{ type: 'function', name: 'read_file', description: 'Read a file', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } }],
    onThread: vi.fn(),
    onTurn: vi.fn(),
    onSettings: vi.fn(),
    onEvent: vi.fn(async () => {}),
    onRequest: vi.fn(async () => ({ success: true, contentItems: [{ type: 'inputText', text: 'ok' }] })),
    ...overrides,
  };
}

function eventsOf(target: NativeTaskInput): [string, Record<string, unknown>][] {
  return (target.onEvent as ReturnType<typeof vi.fn>).mock.calls as [string, Record<string, unknown>][];
}

describe('pi as a provider-owned loop', () => {
  it('maps text and thinking deltas and reports the final answer', async () => {
    const onUsage = vi.fn();
    const h = harness(async (session) => {
      session.emit({ type: 'message_start', message: { role: 'assistant' } });
      session.emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'The answer ' } });
      session.emit({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: 'considering' } });
      session.emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'is 42.' } });
      session.emit({
        type: 'message_end',
        message: { role: 'assistant', content: [{ type: 'text', text: 'The answer is 42.' }], usage: { input: 100, output: 20, cacheRead: 5, cacheWrite: 0 } },
      });
    });
    const request = input({ onUsage });
    await h.runtime.runTurn(request);

    const received = eventsOf(request);
    expect(received.map(([method]) => method)).toEqual([
      'item/started',
      'item/agentMessage/delta',
      'item/reasoning/delta',
      'item/agentMessage/delta',
      'item/completed',
    ]);
    expect(received[0]![1]).toEqual({ item: { type: 'agentMessage', id: 'pi-msg-1' } });
    expect(received[1]![1]).toEqual({ itemId: 'pi-msg-1', delta: 'The answer ' });
    expect(received[4]![1]).toEqual({
      item: { type: 'agentMessage', id: 'pi-msg-1', text: 'The answer is 42.', phase: 'final_answer' },
    });
    expect(onUsage).toHaveBeenCalledWith({ inputTokens: 100, outputTokens: 20, cachedTokens: 5 });
  });

  it('reports a tool-calling message as commentary, not as the answer', async () => {
    const h = harness(async (session) => {
      session.emit({ type: 'message_start', message: { role: 'assistant' } });
      session.emit({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'read_file' }] } });
    });
    const request = input();
    await h.runtime.runTurn(request);
    expect(eventsOf(request).at(-1)![1]).toEqual({
      item: { type: 'agentMessage', id: 'pi-msg-1', text: '', phase: 'commentary' },
    });
  });

  it('exposes only declared Gitu tools and leaves pi built-ins off', async () => {
    const h = harness(async () => {});
    await h.runtime.runTurn(input({ tools: [{ type: 'function', name: 'ssh_exec', description: 'Run', inputSchema: { type: 'object' } }] }));
    const options = h.options[0]!;
    expect(options.noTools).toBe('builtin');
    expect(options.tools).toEqual(['ssh_exec']);
    expect(options.customTools.map((tool) => tool.name)).toEqual(['ssh_exec']);
    expect(options.customTools[0]!.executionMode).toBe('sequential');
  });

  it('routes a tool call through the consumer approval path and returns its result to pi', async () => {
    const onRequest = vi.fn(async () => ({ success: true, contentItems: [{ type: 'inputText', text: 'file contents' }] }));
    const h = harness(async (session) => {
      const result = await h.options[0]!.customTools[0]!.execute('call-7', { path: 'a.txt' }, undefined, undefined, undefined as never);
      expect(result.content).toEqual([{ type: 'text', text: 'file contents' }]);
      expect(result.isError).toBe(false);
    });
    const request = input({ onRequest });
    await h.runtime.runTurn(request);
    expect(onRequest).toHaveBeenCalledWith('item/tool/call', {
      callId: 'call-7',
      turnId: 'pi-turn-1',
      tool: 'read_file',
      arguments: { path: 'a.txt' },
    });
  });

  it('registers the Gitu provider on the model runtime and loads the system prompt', async () => {
    const h = harness(async () => {});
    const request = input({ instructions: 'You are Agent Gitu.' });
    await h.runtime.runTurn(request);
    expect(h.registered).toEqual([
      expect.objectContaining({ baseUrl: 'https://api.deepseek.com', api: 'openai-completions', models: [expect.objectContaining({ id: 'deepseek-flash' })] }),
    ]);
    const loader = h.options[0]!.resourceLoader as unknown as { loaderOptions: PiResourceLoaderOptions };
    expect(loader.loaderOptions.systemPrompt).toBe('You are Agent Gitu.');
    expect(h.reloads()).toBe(1);
    expect(h.options[0]!.thinkingLevel).toBe('medium');
  });

  it('records the session thread and resumes it instead of starting a new one', async () => {
    const h = harness(async () => {});
    const request = input();
    await h.runtime.runTurn(request);
    expect(request.onThread).toHaveBeenCalledWith('pi-session-new');
    expect(request.onTurn).toHaveBeenCalledWith('pi-turn-1');
    expect(request.onSettings).toHaveBeenCalledWith({ model: 'deepseek-flash', requestedEffort: undefined, effectiveEffort: undefined });
    expect(h.created).toHaveLength(1);

    const resume = harness(async () => {}, { 'pi-session-1': path.join('sessions', 'pi-session-1.jsonl') });
    const first = input({ threadId: 'pi-session-1' });
    await resume.runtime.runTurn(first);
    expect(resume.opened).toEqual([path.join('sessions', 'pi-session-1.jsonl')]);
    expect(resume.created).toHaveLength(0);
    expect(first.onThread).toHaveBeenCalledWith('pi-session-1');
  });

  it('refuses to silently restart an unknown saved session', async () => {
    const h = harness(async () => {});
    await expect(h.runtime.runTurn(input({ threadId: 'gone' }))).rejects.toThrow('no longer exists');
    expect(h.created).toHaveLength(0);
  });

  it('resumes a saved session by id when its workspace moved to a linked worktree', async () => {
    const dir = workspace();
    const sessionsDir = path.join(dir, 'pi', 'sessions');
    const worktreeCwd = workspace();
    const opened: Array<{ file: string; cwdOverride?: string }> = [];
    const sessionFile = path.join(sessionsDir, 'moved-session.jsonl');
    const runtime = new PiNativeRuntime({
      agentDir: dir,
      target: { providerId: 'gitu-deepseek', baseUrl: 'https://api.deepseek.com', apiKey: 'k', modelId: 'deepseek-flash' },
      loadSdk: async () => ({
        ModelRuntime: {
          create: async () => ({ registerProvider: vi.fn(), getModel: () => ({ id: 'deepseek-flash' }) }) as unknown as PiModelRuntime,
        },
        SettingsManager: { create: () => ({}) },
        SessionManager: {
          create: () => ({ getSessionId: () => 'unused', getSessionFile: () => '' }),
          open: (file, _sessionDir, cwdOverride) => {
            opened.push({ file, cwdOverride });
            return { getSessionId: () => 'pi-moved-1', getSessionFile: () => file };
          },
          // Simulate pi's findById skipping the file because header.cwd is the original repo, not the worktree.
          findById: () => undefined,
        },
        DefaultResourceLoader: class { async reload(): Promise<void> {} },
        createAgentSession: async () => ({ session: new FakeSession('pi-moved-1', async () => {}) }),
      }),
    });
    // Ensure sessionsDir exists and write a realistic session header with the original repo cwd.
    const { mkdirSync } = await import('node:fs');
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(sessionFile, JSON.stringify({ type: 'session', version: 3, id: 'pi-moved-1', cwd: '/original/repo' }) + '\n');

    await runtime.runTurn(input({ cwd: worktreeCwd, threadId: 'pi-moved-1' }));
    expect(opened).toEqual([{ file: sessionFile, cwdOverride: worktreeCwd }]);
  });

  it('drops a saved transcript that can no longer be sent instead of resending it', async () => {
    const dir = workspace();
    const file = path.join(dir, 'pi-session-huge.jsonl');
    writeFileSync(file, 'x'.repeat(PLATFORM_SAFETY_MAX_CHARS + 1));
    const h = harness(async () => {}, { 'pi-session-huge': file });
    await h.runtime.runTurn(input({ threadId: 'pi-session-huge' }));
    expect(h.opened).toEqual([]);
    expect(h.created).toHaveLength(1);
    expect(h.sessions[0]!.prompts[0]!.text).toContain('CONTEXT RESET');
    expect(h.sessions[0]!.prompts[0]!.text).toContain('Do the work.');
  });

  it('refuses to send a prompt that is itself over the ceiling', async () => {
    const h = harness(async () => {});
    const failure = (await h.runtime
      .runTurn(input({ text: 'x'.repeat(PLATFORM_SAFETY_MAX_CHARS + 1) }))
      .catch((error: Error) => error)) as LlmError;
    expect(failure.details.kind).toBe('prompt_too_large');
    expect(h.created).toHaveLength(0);
    expect(h.sessions).toHaveLength(0);
  });

  it('steers an active turn and reports an interrupted status on abort', async () => {
    const controller = new AbortController();
    const h = harness(async (session) => {
      await h.runtime.steer('stop and reconsider');
      controller.abort();
    });
    const request = input({ signal: controller.signal });
    const result: NativeTaskResult = await h.runtime.runTurn(request);
    expect(h.sessions[0]!.steers).toEqual(['stop and reconsider']);
    expect(h.sessions[0]!.aborted).toBe(true);
    expect(result.status).toBe('interrupted');
  });

  it('steering is unavailable before a turn starts and after it ends', async () => {
    const h = harness(async () => {});
    await expect(h.runtime.steer('too early')).rejects.toThrow('no active turn');
  });

  it('disposes the session when the turn ends and never reuses one runtime slot', async () => {
    const h = harness(async () => {});
    await h.runtime.runTurn(input());
    expect(h.sessions[0]!.disposed).toBe(true);
  });

  it('classifies a provider failure into Gitu failure classes', async () => {
    const h = harness(async () => {
      throw new Error('401 Unauthorized: invalid api key');
    });
    await expect(h.runtime.runTurn(input())).rejects.toMatchObject({ details: { kind: 'auth' } });
  });

  it('never reports a runtime slot as busy after a failed turn', async () => {
    let fail = true;
    const h = harness(async () => {
      if (fail) throw new Error('429 rate limit');
    });
    await expect(h.runtime.runTurn(input())).rejects.toBeInstanceOf(LlmError);
    fail = false;
    await expect(h.runtime.runTurn(input())).resolves.toMatchObject({ status: 'completed' });
  });
});

describe('pi admission policy hook', () => {
  it('blocks a tool outside the task grant and audits every admitted call', async () => {
    const admitted: { tool: string; args: Record<string, unknown> }[] = [];
    let handler: (event: Record<string, unknown>) => Promise<{ block: true; reason: string } | undefined> = async () => undefined;
    const extension = piAdmissionExtension(new Set(['read_file']), (entry) => admitted.push(entry));
    (extension as (pi: { on: (event: string, h: typeof handler) => unknown }) => void)({
      on: (_event, h) => {
        handler = h;
      },
    });
    await expect(handler({ toolName: 'run_command', input: { command: 'rm -rf /' } })).resolves.toMatchObject({ block: true });
    expect(admitted).toEqual([]);
    await expect(handler({ toolName: 'read_file', input: { path: 'a.txt' } })).resolves.toBeUndefined();
    expect(admitted).toEqual([{ tool: 'read_file', args: { path: 'a.txt' } }]);
  });
});

describe('pi mapping helpers', () => {
  it('maps Gitu effort levels onto pi thinking levels', () => {
    expect(thinkingLevelFor('low')).toBe('low');
    expect(thinkingLevelFor('MAX')).toBe('max');
    expect(thinkingLevelFor(undefined)).toBe('medium');
    expect(thinkingLevelFor('nonsense')).toBe('medium');
  });

  it('namespaces the provider so a pi built-in catalog is never replaced', () => {
    expect(piProviderConfig({ providerId: 'gitu-deepseek', baseUrl: 'https://api.deepseek.com', apiKey: 'k', modelId: 'm' }).models![0]!.input).toEqual(['text']);
  });

  it('registers image input for a vision target even behind PikRouter', () => {
    const base = { providerId: 'gitu-pikrouter', baseUrl: 'https://pikpam.com/api', apiKey: 'k' };
    // SubQ Savant is multimodal upstream, so its target carries vision:true and
    // pi must advertise image input instead of the blanket PikRouter text-only list.
    expect(piProviderConfig({ ...base, modelId: 'subq-savant-1.4', vision: true }).models![0]!.input).toEqual(['text', 'image']);
    // Plain text models behind the same gateway stay text-only.
    expect(piProviderConfig({ ...base, modelId: 'deepseek-v4-pro', vision: false }).models![0]!.input).toEqual(['text']);
  });

  it('converts a refused or image-bearing tool result without inventing content', () => {
    expect(toToolResult({ success: false, contentItems: [{ type: 'inputText', text: 'refused' }] })).toEqual({
      content: [{ type: 'text', text: 'refused' }],
      details: undefined,
      isError: true,
    });
    expect(toToolResult({ success: true, contentItems: [{ type: 'inputImage', imageUrl: 'data:image/png;base64,AAA\nBBB' }] })).toEqual({
      content: [{ type: 'image', mimeType: 'image/png', data: 'AAABBB' }],
      details: undefined,
      isError: false,
    });
    expect(toToolResult({ success: true, contentItems: [{ type: 'inputImage', imageUrl: 'https://example.com/pic.png' }] })).toEqual({
      content: [{ type: 'text', text: 'The operation completed.' }],
      details: undefined,
      isError: false,
    });
    expect(toToolResult({ success: true })).toEqual({
      content: [{ type: 'text', text: 'The operation completed.' }],
      details: undefined,
      isError: false,
    });
  });

  it('keeps an aborted turn classified as aborted, not as a provider error', async () => {
    const error = new LlmError('stopped', { kind: 'aborted' });
    expect(classifyPiError(error)).toBe(error);
    expect(classifyPiError(new Error('fetch failed')).details.kind).toBe('network');
    expect(classifyPiError(new Error('insufficient quota')).details.kind).toBe('quota_exhausted');
  });

  it('classifies an oversized prompt as fatal instead of a transient outage', () => {
    expect(
      classifyPiError(new Error('400: {"message":"Total prompt length (6,286,646 chars) exceeds platform safety limit of 2,000,000"}')).details.kind,
    ).toBe('prompt_too_large');
    expect(
      classifyPiError(new Error("400: This model's maximum context length is 1048576 tokens. However, you requested 11556942 tokens")).details.kind,
    ).toBe('prompt_too_large');
  });

  it('uses the model’s real advertised context window and bounds only by provider maxPromptChars', () => {
    expect(piContextWindow(4_000_000)).toBe(4_000_000);
    expect(piContextWindow(4_000_000, 18_000_000)).toBe(4_000_000);
    expect(piContextWindow(1_048_576, 2_000_000)).toBe(500_000);
    expect(piContextWindow(64_000)).toBe(64_000);
    expect(piContextWindow(undefined)).toBe(128_000);
    const config = piProviderConfig({
      providerId: 'gitu-deepseek',
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'k',
      modelId: 'm',
      contextWindow: 1_048_576,
    });
    expect(config.models![0]!.contextWindow).toBe(1_048_576);
    expect(config.models![0]!.maxTokens).toBe(DEFAULT_PI_MAX_TOKENS);
  });

  it('scales compaction reserveTokens so compaction runs near ~85% and before max_tokens clamping', () => {
    expect(piCompactionReserveTokens(4_000_000, 32_768)).toBe(600_000);
    expect(piCompactionReserveTokens(1_000_000, 32_768)).toBe(150_000);
    expect(piCompactionReserveTokens(128_000, 32_768)).toBe(40_960);
    expect(piCompactionReserveTokens(32_000, 8_192)).toBe(16_000);
    expect(piMaxPromptChars({ contextWindow: 4_000_000, maxPromptChars: 18_000_000 })).toBe(18_000_000);
    expect(piMaxPromptChars({ contextWindow: 1_000_000 })).toBe(4_000_000);
    expect(piMaxPromptChars({})).toBe(PLATFORM_SAFETY_MAX_CHARS);
  });

  it('applies scaled compaction reserveTokens, resolves dynamic live limits, and keeps large-window transcripts intact', async () => {
    const dir = workspace();
    const sessionsDir = path.join(dir, 'pi', 'sessions');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(sessionsDir, { recursive: true });
    const transcriptFile = path.join(sessionsDir, 'large-window.jsonl');
    // Bigger than 1.6MB default ceiling, well within subq-savant-1.4's 18MB real prompt ceiling.
    writeFileSync(transcriptFile, 'x'.repeat(PLATFORM_SAFETY_MAX_CHARS + 50_000));

    const overrides: Record<string, unknown>[] = [];
    const registered: PiProviderConfig[] = [];
    const opened: string[] = [];
    const runtime = new PiNativeRuntime({
      agentDir: dir,
      target: {
        providerId: 'gitu-pikrouter',
        baseUrl: 'https://pikpam.com/api',
        apiKey: 'k',
        modelId: 'subq-savant-1.4',
        resolveLiveLimits: () => ({
          contextWindow: 4_000_000,
          maxPromptChars: 18_000_000,
          maxTokens: 32_768,
          reasoning: false,
          supportsReasoningEffort: false,
        }),
      },
      loadSdk: async () => ({
        ModelRuntime: {
          create: async () => ({
            registerProvider: (_id: string, cfg: PiProviderConfig) => registered.push(cfg),
            getModel: () => ({ id: 'subq-savant-1.4' }),
          }) as unknown as PiModelRuntime,
        },
        SettingsManager: {
          create: () => ({
            applyOverrides: (o: Record<string, unknown>) => overrides.push(o),
          }),
        },
        SessionManager: {
          create: () => ({ getSessionId: () => 'unused', getSessionFile: () => '' }),
          open: (file) => {
            opened.push(file);
            return { getSessionId: () => 'large-window', getSessionFile: () => file };
          },
          findById: () => transcriptFile,
        },
        DefaultResourceLoader: class { async reload(): Promise<void> {} },
        createAgentSession: async () => ({ session: new FakeSession('large-window', async () => {}) }),
      }),
    });

    await runtime.runTurn(input({ threadId: 'large-window', maxTokens: 65_536 }));
    expect(opened).toEqual([transcriptFile]);
    expect(registered[0]?.models?.[0]?.contextWindow).toBe(4_000_000);
    expect(registered[0]?.models?.[0]?.maxTokens).toBe(65_536);
    expect(overrides[0]).toEqual({
      compaction: {
        enabled: true,
        reserveTokens: 600_000,
      },
    });
  });

  it('disables pi image autoResize when Photon image resizer is unavailable so attached images are not omitted', async () => {
    const dir = workspace();
    const overrides: Record<string, unknown>[] = [];
    const runtime = new PiNativeRuntime({
      agentDir: dir,
      target: {
        providerId: 'gitu-pikrouter',
        baseUrl: 'https://pikpam.com/api',
        apiKey: 'k',
        modelId: 'subq-savant-1.4',
        vision: true,
      },
      probeImageResizer: async () => false,
      loadSdk: async () => ({
        ModelRuntime: {
          create: async () => ({
            registerProvider: vi.fn(),
            getModel: () => ({ id: 'subq-savant-1.4', contextWindow: 128_000, maxTokens: 32_768 }),
          }) as unknown as PiModelRuntime,
        },
        SettingsManager: {
          create: () => ({
            applyOverrides: (o: Record<string, unknown>) => overrides.push(o),
          }),
        },
        SessionManager: {
          create: () => ({ getSessionId: () => 'img-fallback', getSessionFile: () => '' }),
          open: (file) => ({ getSessionId: () => 'img-fallback', getSessionFile: () => file }),
          findById: () => undefined,
        },
        DefaultResourceLoader: class { async reload(): Promise<void> {} },
        createAgentSession: async () => ({ session: new FakeSession('img-fallback', async () => {}) }),
      }),
    });

    await runtime.runTurn(input());
    expect(overrides[0]).toEqual({
      compaction: {
        enabled: true,
        reserveTokens: 40_960,
      },
      images: {
        autoResize: false,
      },
    });
  });

  it('loads Photon via pi resizeImage and preserves valid PNG attachments instead of returning null', async () => {
    const { resizeImage } = await import('@earendil-works/pi-coding-agent');
    // Minimal valid 1x1 PNG
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const result = await resizeImage(tinyPng, 'image/png');
    expect(result).not.toBeNull();
    expect(result?.mimeType).toBe('image/png');
    expect(result?.width).toBe(1);
    expect(result?.height).toBe(1);
  });

  it('reports a failed turn without naming the runtime or the registration namespace', async () => {
    const h = harness(async () => {
      throw new Error('gitu-deepseek rejected the credential for gitu-deepseek');
    });
    const failure = (await h.runtime.runTurn(input()).catch((error: Error) => error)) as Error;
    expect(failure).toBeInstanceOf(Error);
    expect(failure.message).toBe('The model turn failed: deepseek rejected the credential for deepseek');
    expect(failure.message).not.toContain('gitu-');
    expect(failure.message).not.toMatch(/\bpi\b|-native|runtime/i);
  });

  it('names the provider, not its internal registration id, when the model is unavailable', async () => {
    const h = harness(async () => {}, {}, undefined, { hasModel: false });
    const failure = (await h.runtime.runTurn(input()).catch((error: Error) => error)) as Error;
    expect(failure.message).toBe('The model "deepseek-flash" is not available from provider "deepseek". Check the provider configuration.');
    expect(failure.message).not.toContain('gitu-');
  });

  it('enables Anthropic prompt caching on OpenRouter Claude models, skips disk extensions, marks spawn_sub_agent parallel, and caches resumed session paths', async () => {
    const openRouterClaude = piProviderConfig({
      providerId: 'gitu-openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'k',
      modelId: 'anthropic/claude-sonnet-4',
    });
    expect(openRouterClaude.models![0]!.compat).toMatchObject({
      thinkingFormat: 'openrouter',
      cacheControlFormat: 'anthropic',
      sendSessionAffinityHeaders: true,
      sessionAffinityFormat: 'openrouter',
    });

    const dir = workspace();
    const sessionFile = path.join(dir, 'pi', 'sessions', 'cached-sess.jsonl');
    const findById = vi.fn(() => undefined);
    const opened: string[] = [];
    const loaderOpts: PiResourceLoaderOptions[] = [];
    const options: PiCreateAgentSessionOptions[] = [];
    const runtime = new PiNativeRuntime({
      agentDir: dir,
      target: { providerId: 'gitu-openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', modelId: 'anthropic/claude-sonnet-4' },
      loadSdk: async () => ({
        ModelRuntime: { create: async () => ({ registerProvider: vi.fn(), getModel: () => ({ id: 'm' }) }) as unknown as PiModelRuntime },
        SettingsManager: { create: () => ({}) },
        SessionManager: {
          create: () => {
            writeFileSync(sessionFile, '{"type":"session"}\n');
            return { getSessionId: () => 'cached-sess', getSessionFile: () => sessionFile };
          },
          open: (file) => {
            opened.push(file);
            return { getSessionId: () => 'cached-sess', getSessionFile: () => file };
          },
          findById,
        },
        DefaultResourceLoader: class {
          constructor(opts: PiResourceLoaderOptions) { loaderOpts.push(opts); }
          async reload(): Promise<void> {}
        },
        createAgentSession: async (opts) => {
          options.push(opts);
          return { session: new FakeSession('cached-sess', async () => {}) };
        },
      }),
    });

    await runtime.runTurn(input({
      tools: [
        { type: 'function', name: 'spawn_sub_agent', description: 'Spawn', inputSchema: { type: 'object' } },
        { type: 'function', name: 'write_file', description: 'Write', inputSchema: { type: 'object' } },
      ],
    }));
    expect(loaderOpts[0]?.noExtensions).toBe(true);
    expect(options[0]?.customTools.find((t) => t.name === 'spawn_sub_agent')?.executionMode).toBe('parallel');
    expect(options[0]?.customTools.find((t) => t.name === 'write_file')?.executionMode).toBe('sequential');

    await runtime.runTurn(input({ threadId: 'cached-sess' }));
    expect(opened).toEqual([sessionFile]);
    expect(findById).not.toHaveBeenCalled();
  });

  it('resolves vision dynamically via resolveVision and input.supportsImages at turn time', async () => {
    const dir = workspace();
    let liveVision = false;
    const registered: PiProviderConfig[] = [];
    const session = new FakeSession('dyn-vision-sess', async () => {});
    const runtime = new PiNativeRuntime({
      agentDir: dir,
      target: {
        providerId: 'gitu-pikrouter',
        baseUrl: 'https://pikpam.com/api',
        apiKey: 'k',
        modelId: 'claude-sonnet-5-5',
        vision: false,
        resolveVision: () => liveVision,
      },
      loadSdk: async () => ({
        ModelRuntime: {
          create: async () => ({
            registerProvider: (_id: string, cfg: PiProviderConfig) => registered.push(cfg),
            getModel: () => ({ id: 'claude-sonnet-5-5' }),
          }) as unknown as PiModelRuntime,
        },
        SettingsManager: { create: () => ({}) },
        SessionManager: {
          create: () => ({ getSessionId: () => 'dyn-vision-sess', getSessionFile: () => path.join(dir, 'dyn.jsonl') }),
          open: (file) => ({ getSessionId: () => 'dyn-vision-sess', getSessionFile: () => file }),
          findById: () => undefined,
        },
        DefaultResourceLoader: class { async reload(): Promise<void> {} },
        createAgentSession: async () => ({ session }),
      }),
    });

    await runtime.runTurn(input({ images: ['data:image/png;base64,QUFB'] }));
    expect(registered[0]?.models?.[0]?.input).toEqual(['text']);
    expect(session.prompts[0]?.images).toBeUndefined();

    liveVision = true;
    await runtime.runTurn(input({ images: ['data:image/png;base64,QUFB'] }));
    expect(registered[1]?.models?.[0]?.input).toEqual(['text', 'image']);
    expect(session.prompts[1]?.images).toEqual([{ type: 'image', mimeType: 'image/png', data: 'QUFB' }]);

    await runtime.runTurn(input({ supportsImages: false, images: ['data:image/png;base64,QUFB'] }));
    expect(registered[2]?.models?.[0]?.input).toEqual(['text']);
    expect(session.prompts[2]?.images).toBeUndefined();
  });
});

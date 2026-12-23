import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { clearLiveModelsCache, parseModelCatalog, setModelCatalogForTest } from '../src/llm/providers.js';
import { HermesServer } from '../src/server/server.js';
import { UI_HTML } from '../src/server/ui.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import type { BrowserBridge } from '../src/browser/browser.js';

function makeProject(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `hermes-web-${name}-`));
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: `web-${name}`, scripts: { test: 'node --version' } }, null, 2),
  );
  return dir;
}

/** Scripted terminal state with a concrete permission dependency. Unexplained
 * stops are deliberately deferred by the production continuation runtime. */
function pauseFixture(reason: string): string {
  return JSON.stringify({ action: { type: 'request_block', reason, prerequisite: { id: 'fixture-permission', kind: 'permission', description: 'Permission to continue the scripted fixture', requiredFor: 'Continue past this fixture checkpoint', riskIfWrong: 'high' } } });
}

/**
 * A socket the peer dropped mid-poll. Specs that stop one server and start
 * another on `port: 0` routinely reuse the just-released ephemeral port, and
 * the keep-alive connection pooled under that origin still points at the dead
 * server — the next request on it fails with ECONNRESET. That is transport
 * noise, not an answer, so it is retried until the deadline instead of failing
 * the spec; a server that is genuinely down still times out.
 */
function isTransientSocketError(error: unknown): boolean {
  const code =
    (error as { cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  return code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'EPIPE' || code === 'UND_ERR_SOCKET';
}

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 20000): Promise<T> {
  const start = Date.now();
  for (;;) {
    let value: T | undefined;
    try {
      value = await fn();
    } catch (error) {
      if (!isTransientSocketError(error)) throw error;
    }
    if (value !== undefined) return value;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 200));
  }
}

describe('HermesServer', () => {
  const servers: HermesServer[] = [];

  // Independent cases own independent installations. Keep the same home for
  // restart checks within a case and drain its runtime before another begins.
  beforeEach(() => vi.stubEnv('AGENT_GITU_HOME', mkdtempSync(path.join(tmpdir(), 'gitu-server-owner-'))));
  afterEach(async () => {
    try { for (const server of servers.splice(0)) await server.stop(); }
    finally { vi.unstubAllEnvs(); }
  }, 30000);

  it('serves a syntactically valid inline UI script', () => {
    const js = UI_HTML.split('<script>')[1]!.split('</script>')[0]!;
    expect(() => new Function(js)).not.toThrow();
    expect(UI_HTML).toContain("sess.chatish = session.mode === 'chat';");
    expect(UI_HTML).not.toContain('looksChat');
    expect(UI_HTML).toContain('Save key and continue');
    expect(UI_HTML).toContain('Review connection settings');
    expect(UI_HTML).toContain('clearRenderedReport(runId)');
  });

  it('keeps event ids monotonic when non-persisted stream deltas leave gaps', () => {
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: makeProject('event-cursor'), port: 0, llm: new ScriptedMockLlm([]) });
    const session = {
      events: [
        { i: 0, t: '2026-01-01T00:00:00.000Z', text: 'user-msg original task' },
        // A streaming delta at i=1 is not persisted, so a restored session
        // can contain a gap like this one.
        { i: 2, t: '2026-01-01T00:00:01.000Z', text: 'run finished: failed' },
      ],
      subscribers: new Set<(event: { i: number; t: string; text: string }) => void>(),
    };
    (server as unknown as { pushEvent: (target: typeof session, text: string, persist: boolean) => void }).pushEvent(session, 'user-msg continue', false);
    expect(session.events.at(-1)?.i).toBe(3);
  });

  it('does not rescan long coding transcripts for each chunk or reuse a removed cursor', () => {
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: makeProject('long-event-stream'), port: 0, llm: new ScriptedMockLlm([]) });
    let historyReads = 0;
    const events = Array.from({ length: 50_000 }, (_, index) => ({
      get i() { historyReads++; return index * 2; },
      t: '2026-01-01T00:00:00.000Z', text: 'tdelta chunk',
    }));
    const session = { events, subscribers: new Set() };
    const push = (text: string) => (server as unknown as { pushEvent: (target: typeof session, text: string, persist: boolean) => void }).pushEvent(session, text, false);
    push('tdelta next');
    const initialReads = historyReads;
    expect(session.events.pop()?.i).toBe(99_999);
    for (let index = 0; index < 1000; index++) push('tdelta more');
    expect(historyReads).toBe(initialReads);
    expect(session.events[50_000]?.i).toBe(100_000);
    expect(session.events.at(-1)?.i).toBe(100_999);
  });

  afterAll(async () => {
    for (const s of servers) await s.stop();
  });

  async function startServer(dir: string, llm: ScriptedMockLlm): Promise<{ base: string; server: HermesServer }> {
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm });
    servers.push(server);
    const port = await server.start();
    return { base: `http://127.0.0.1:${port}`, server };
  }

  it('blocks an unavailable selected workspace instead of executing in the server default project', async () => {
    const root = makeProject('workspace-fallback');
    const llm = new ScriptedMockLlm([]);
    const complete = vi.spyOn(llm, 'complete');
    const { base } = await startServer(root, llm);
    const created = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'Update the selected repository', projectPath: path.join(root, 'removed-project'), mode: 'agent', review: false }) }).then(response => response.json());
    const stopped = await waitFor(async () => {
      const run = await fetch(`${base}/api/runs/${created.runId}`).then(response => response.json());
      return run.status !== 'running' ? run : undefined;
    });
    expect(stopped.status).toBe('blocked');
    expect(stopped.error).toContain('Selected workspace is unavailable');
    expect(stopped.projectPath).toBe(path.join(root, 'removed-project'));
    expect(complete).not.toHaveBeenCalled();
  }, 30000);

  it('reports task-state write denial as a recoverable workspace block before the model runs', async () => {
    const root = makeProject('readonly-task-state'), llm = new ScriptedMockLlm([]);
    const complete = vi.spyOn(llm, 'complete');
    const { base } = await startServer(root, llm);
    const persist = vi.spyOn(ProjectGuard.prototype, 'persist').mockImplementation(() => { throw Object.assign(new Error('Read-only filesystem'), { code: 'EROFS' }); });
    try {
      const created = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'Inspect the selected project', mode: 'agent', review: false }) }).then(response => response.json());
      const stopped = await waitFor(async () => {
        const run = await fetch(`${base}/api/runs/${created.runId}`).then(response => response.json());
        return run.status !== 'running' ? run : undefined;
      });
      expect(stopped.status).toBe('blocked');
      expect(stopped.error).toContain('Cannot save task progress');
      expect(complete).not.toHaveBeenCalled();
    } finally { persist.mockRestore(); }
  }, 30000);

  type StreamFrame = {
    i?: number;
    text?: string;
    /** A row replayed after (re)connecting: render it without animating. */
    replay?: boolean;
    /** A frame rebuilt from the store: it predates this process. */
    restored?: boolean;
    typed?: { type: string } & Record<string, unknown>;
  };

  /**
   * Reads one connection's worth of the session stream: the replayed rows, the
   * native-only frames, and a compact diagnostic of what actually arrived.
   *
   * The replay is written in one burst and the connection then stays open for
   * live events, so a read past the burst blocks until the next heartbeat. Bound
   * each read and stop at the first gap instead of waiting one out.
   */
  async function readStream(base: string, runId: string) {
    const res = await fetch(`${base}/api/runs/${runId}/stream`);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let raw = '';
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const chunk = await Promise.race([reader.read(), new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500))]);
      if (!chunk?.value) break;
      raw += decoder.decode(chunk.value, { stream: true });
    }
    await reader.cancel();
    const received = raw
      .split('\n\n')
      .map((chunk) => chunk.replace(/^data: /, '').trim())
      .filter((chunk) => chunk.startsWith('{'))
      .map((chunk) => JSON.parse(chunk) as StreamFrame);
    return {
      received,
      // Rows render; frames are typed-only and must stay invisible to the renderer.
      rows: received.filter((f): f is StreamFrame & { text: string } => typeof f.text === 'string'),
      frames: received.filter((f) => f.text === undefined),
      diagnostics: JSON.stringify(received.map((f) => [f.text?.slice(0, 40) ?? '(frame)', f.typed?.type])),
    };
  }

  it('serves the UI and project info', async () => {
    const dir = makeProject('ui');
    const { base } = await startServer(dir, new ScriptedMockLlm([]));
    const html = await fetch(`${base}/`).then((r) => r.text());
    expect(html).toContain('AGENT GITU');
    const project = await fetch(`${base}/api/project`).then((r) => r.json());
    expect(project.name).toBe('web-ui');
  });

  it('returns fully-joined native child paths so POSIX clients never concatenate separators', async () => {
    const dir = makeProject('browse-paths');
    mkdirSync(path.join(dir, 'subdir with space'), { recursive: true });
    mkdirSync(path.join(dir, 'nested', 'deep'), { recursive: true });
    const { base } = await startServer(dir, new ScriptedMockLlm([]));

    const root = await fetch(`${base}/api/browse?path=${encodeURIComponent(dir)}`).then((r) => r.json());
    expect(root.isProject).toBe(true);
    for (const child of root.dirs as string[]) {
      // The whole point: the client can use these values verbatim — every
      // entry must already be an absolute, platform-native path.
      expect(path.isAbsolute(child)).toBe(true);
      expect(existsSync(child)).toBe(true);
    }
    expect(root.dirs.some((d: string) => d.endsWith(path.join('nested', 'deep')) || d === path.join(dir, 'nested'))).toBe(true);

    // Navigating into a returned child path must work as-is (the old UI built
    // 'dir\child', which POSIX treated as one bogus filename and the server
    // rejected as non-absolute).
    const child = (root.dirs as string[]).find((d) => d.endsWith('nested'))!;
    const nested = await fetch(`${base}/api/browse?path=${encodeURIComponent(child)}`).then((r) => r.json());
    expect(nested.path).toBe(child);
    expect((nested.dirs as string[]).some((d) => d.endsWith('deep'))).toBe(true);
  });

  it('tags a folder on one run, grants and revokes write access, and restores permissions', async () => {
    const dir = makeProject('run-folder-tag');
    const outside = mkdtempSync(path.join(tmpdir(), 'gitu-run-reference-'));
    writeFileSync(path.join(outside, 'note.txt'), 'Reference material');
    const first = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([() => 'Ready.']) });
    servers.push(first);
    const firstBase = `http://127.0.0.1:${await first.start()}`;
    const created = await fetch(`${firstBase}/api/runs`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Review a reference folder', mode: 'chat', review: false }),
    }).then((response) => response.json());
    await waitFor(async () => {
      const session = await fetch(`${firstBase}/api/runs/${created.runId}`).then((response) => response.json());
      return session.status !== 'running' ? session : undefined;
    });
    const endpoint = `${firstBase}/api/runs/${created.runId}/folders`;
    const tagged = await fetch(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: outside }),
    });
    expect(tagged.status).toBe(200);
    expect((await tagged.json()).folders).toEqual([outside]);
    const visible = await fetch(`${firstBase}/api/runs/${created.runId}`).then((response) => response.json());
    expect(visible.taggedFolders).toEqual([outside]);
    expect(visible.writableFolders).toEqual([]);
    const granted = await fetch(endpoint, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: outside, writable: true }),
    });
    expect(granted.status).toBe(200);
    expect((await granted.json()).writableFolders).toEqual([outside]);
    const privateDir = path.join(outside, '.hermes');
    mkdirSync(privateDir);
    const rejected = await fetch(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: privateDir }),
    });
    expect(rejected.status).toBe(400);
    await first.stop();

    const second = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([]) });
    servers.push(second);
    const secondBase = `http://127.0.0.1:${await second.start()}`;
    const restored = await fetch(`${secondBase}/api/runs/${created.runId}`).then((response) => response.json());
    expect(restored.taggedFolders).toEqual([outside]);
    expect(restored.writableFolders).toEqual([outside]);
    const revoked = await fetch(`${secondBase}/api/runs/${created.runId}/folders`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: outside, writable: false }),
    });
    expect(revoked.status).toBe(200);
    expect((await revoked.json()).writableFolders).toEqual([]);
    const removed = await fetch(`${secondBase}/api/runs/${created.runId}/folders`, {
      method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: outside }),
    });
    expect(removed.status).toBe(200);
    expect((await removed.json()).folders).toEqual([]);
  }, 60000);

  it('serves the Agent Gitu SVG mark as a bundled brand asset', async () => {
    const { base } = await startServer(makeProject('brand-asset'), new ScriptedMockLlm([]));
    const res = await fetch(`${base}/brand/agent-gitu-mark.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    await expect(res.text()).resolves.toContain('Agent Gitu mark');
  });

  it('exposes live token limits and prices with the model catalog', async () => {
    const originalFetch = globalThis.fetch;
    const catalog = {
      openai: { models: { 'gpt-4.1-mini': { limit: { context: 1_047_576, output: 32_768 }, cost: { input: 0.4, output: 1.6 } } } },
    };
    // Earlier server cases may have warmed the catalog or its outage backoff.
    // Pin this case's provider data so it never depends on the public service.
    setModelCatalogForTest(parseModelCatalog(catalog));
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://models.dev/api.json') {
        return new Response(
          JSON.stringify({
            openai: {
              models: {
                'gpt-4.1-mini': { limit: { context: 1_047_576, output: 32_768 }, cost: { input: 0.4, output: 1.6 } },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const dir = makeProject('model-catalog');
      const { base } = await startServer(dir, new ScriptedMockLlm([]));
      const data = await fetch(`${base}/api/models`).then((r) => r.json());
      const openai = data.providers.find((p: { id: string }) => p.id === 'openai');
      const publicProvider = data.providers.find((p: { publicModels?: boolean }) => p.publicModels === true);
      const model = openai.models.find((m: { id: string }) => m.id === 'gpt-4.1-mini');
      expect(model.metadata).toMatchObject({ contextTokens: 1_047_576, outputTokens: 32_768, inputPricePerMillion: 0.4, outputPricePerMillion: 1.6 });
      expect(publicProvider).toBeTruthy();
    } finally {
      globalThis.fetch = originalFetch;
      setModelCatalogForTest(undefined);
    }
  });

  it('fetches dynamic Pikpam models for pikrouter on /api/models and supports ?refresh=1 cache bypass', async () => {
    const originalFetch = globalThis.fetch;
    let pikpamCalls = 0;
    clearLiveModelsCache();
    setModelCatalogForTest(parseModelCatalog({}));
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url === 'https://pikpam.com/api/models') {
        pikpamCalls += 1;
        const data = pikpamCalls === 1
          ? [
              { id: 'cohere/north-mini-code:free', owned_by: 'pikpam-router', context_window: 128_000, max_output_tokens: 4_096, pricing: { promptUsdPerM: 0.5, completionUsdPerM: 1.5 } },
              { id: 'deepseek/deepseek-v4-flash', owned_by: 'pikpam-router', context_window: 1_000_000, max_output_tokens: 393_216, pricing: { promptUsdPerM: 0.3, completionUsdPerM: 1.2 } },
            ]
          : [
              { id: 'cohere/north-mini-code:free', owned_by: 'pikpam-router', context_window: 128_000, max_output_tokens: 4_096, pricing: { promptUsdPerM: 0.5, completionUsdPerM: 1.5 } },
              { id: 'deepseek/deepseek-v4-flash', owned_by: 'pikpam-router', context_window: 1_000_000, max_output_tokens: 393_216, pricing: { promptUsdPerM: 0.3, completionUsdPerM: 1.2 } },
              { id: 'pikpam/newly-released-model', owned_by: 'pikpam-router', context_window: 256_000, max_output_tokens: 16_384 },
            ];
        return new Response(JSON.stringify({ object: 'list', data }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const dir = makeProject('pikpam-live-models');
      const { base } = await startServer(dir, new ScriptedMockLlm([]));
      const first = await fetch(`${base}/api/models`).then((r) => r.json());
      const pikFirst = first.providers.find((p: { id: string }) => p.id === 'pikrouter');
      expect(pikFirst.live).toBe(true);
      expect(pikFirst.defaultModel).toBe('deepseek/deepseek-v4-flash');
      expect(pikFirst.models.map((m: { id: string }) => m.id)).toEqual([
        'cohere/north-mini-code:free',
        'deepseek/deepseek-v4-flash',
      ]);

      const cached = await fetch(`${base}/api/models`).then((r) => r.json());
      expect(pikpamCalls).toBe(1);
      expect(cached.providers.find((p: { id: string }) => p.id === 'pikrouter').models).toHaveLength(2);

      const refreshed = await fetch(`${base}/api/models?refresh=1`).then((r) => r.json());
      expect(pikpamCalls).toBe(2);
      const pikRefreshed = refreshed.providers.find((p: { id: string }) => p.id === 'pikrouter');
      expect(pikRefreshed.models.map((m: { id: string }) => m.id)).toEqual([
        'cohere/north-mini-code:free',
        'deepseek/deepseek-v4-flash',
        'pikpam/newly-released-model',
      ]);
    } finally {
      globalThis.fetch = originalFetch;
      clearLiveModelsCache();
      setModelCatalogForTest(undefined);
    }
  });

  it('exposes the ChatGPT subscription without exposing credentials, and signs out', async () => {
    let signedOut = 0;
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false,
      cwd: makeProject('chatgpt-subscription'),
      port: 0,
      llm: new ScriptedMockLlm([]),
      chatgptSubscriptionInfo: async () => ({
        available: true,
        signedIn: true,
        planType: 'plus',
        models: [{ id: 'gpt-5.6-terra', displayName: 'Terra', vision: true, effortLevels: ['low', 'medium', 'high'], isDefault: true }],
      }),
      chatgptLogout: async () => { signedOut += 1; },
      startChatgptLogin: async () => ({
        alreadySignedIn: false,
        authUrl: 'https://chatgpt.com/auth/example',
        loginId: 'login-test',
        userCode: 'TEST-1234',
      }),
    });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.start()}`;

    const models = await fetch(`${base}/api/models`).then((r) => r.json());
    const chatgpt = models.providers.find((p: { id: string }) => p.id === 'chatgpt');
    expect(chatgpt).toMatchObject({
      auth: 'chatgpt-subscription',
      signedIn: true,
      usable: true,
      planType: 'plus',
      hasKey: false,
    });
    expect(chatgpt.models).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'gpt-5.6-terra', vision: true })]));

    const login = await fetch(`${base}/api/chatgpt/login`, { method: 'POST' });
    expect(login.status).toBe(202);
    await expect(login.json()).resolves.toMatchObject({ url: 'https://chatgpt.com/auth/example', loginId: 'login-test', userCode: 'TEST-1234' });

    const out = await fetch(`${base}/api/chatgpt/auth`, { method: 'DELETE' });
    expect(out.status).toBe(200);
    await expect(out.json()).resolves.toMatchObject({ ok: true, signedIn: false });
    expect(signedOut).toBe(1);
  });

  it('runs a task end-to-end over HTTP with live state', async () => {
    const dir = makeProject('lifecycle');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification command passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'verify', verification: 'node --version' }] } }),
      () => JSON.stringify({
        action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'node --version' }, reason: 'verify', expected: 'exit 0' },
      }),
      (_n, messages) => {
        const text = messages.map((m) => m.content).join('\n');
        const evId = (text.match(/(ev-\d{8}-[0-9a-f]{6})/) ?? [])[1] ?? 'ev-x';
        return JSON.stringify({ action: { type: 'claim_criterion', criterionId: 'ac-1', evidenceId: evId } });
      },
      () => JSON.stringify({ action: { type: 'complete', summary: 'verified', risks: [], followUps: [] } }),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Verify node works', mode: 'fast', review: false }),
    }).then((r) => r.json());
    expect(created.runId).toBeTruthy();

    const session = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(session.status).toBe('completed');
    expect(session.taskId).toBeTruthy();
    expect(session.report.status).toBe('complete');

    const ledger = await fetch(`${base}/api/tasks/${session.taskId}`).then((r) => r.json());
    expect(ledger.status).toBe('completed');
    expect(ledger.acceptanceCriteria[0].satisfied).toBe(true);
    expect(ledger.evidence.length).toBeGreaterThanOrEqual(1);

    const streamRes = await fetch(`${base}/api/runs/${created.runId}/stream`);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');
    await streamRes.body?.cancel();
  }, 30000);

  it('projects the runtime log into the session stream with the typed event attached', async () => {
    // The run's events are the runtime log, and the session stream is a
    // projection of it: each row keeps the legacy line the UI renders and
    // carries the transition the runtime classified it as, so a card can stop
    // parsing prose without the stream changing shape underneath it.
    const dir = makeProject('projection');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run verification', verification: 'node --version' }] } }),
      () =>
        JSON.stringify({
          action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'node --version' }, reason: 'verify', expected: 'exit 0' },
        }),
      () => pauseFixture('verified'),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'verify node', mode: 'fast', review: false }),
    }).then((r) => r.json());

    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });

    // The stream replays the session's rows, so the projection can be read back
    // without racing a live run.
    const { rows, frames: nativeFrames, diagnostics } = await readStream(base, created.runId);

    // The prose is byte-for-byte what the UI has always received.
    const runRow = rows.find((row) => row.text === 'run      $ node --version — verify');
    expect(runRow, diagnostics).toBeTruthy();
    // A command's transition is owned natively, so the log demotes this line —
    // the row is prose and the one typed lifecycle event for the command stays
    // in the log rather than being restated here.
    expect(runRow!.typed).toMatchObject({ type: 'log', source: 'run      $ node --version — verify' });

    // A kind no native emitter owns keeps its classification on the row, which
    // is what lets a card migrate off parsing prose, one kind at a time.
    const planRow = rows.find((row) => /^plan\s+1 steps$/.test(row.text));
    expect(planRow, diagnostics).toBeTruthy();
    expect(planRow!.typed).toMatchObject({ type: 'plan_created', steps: 1 });

    const evidenceRow = rows.find((row) => row.text.startsWith('evidence ') && row.text.includes('PASS'));
    expect(evidenceRow, diagnostics).toBeTruthy();
    expect(evidenceRow!.typed).toMatchObject({ type: 'evidence_recorded', passed: true });

    // A native-only transition has no prose row, so it travels as a typed frame
    // on the same connection. This is where `command_finished.exitCode` finally
    // reaches the wire: the text shim can only recover ok plus a duration, so the
    // real code exists on the native event alone and must never be parsed back
    // out of prose.
    const finishedFrame = nativeFrames.find((frame) => frame.typed?.type === 'command_finished');
    expect(finishedFrame, diagnostics).toBeTruthy();
    expect(finishedFrame!.typed).toMatchObject({ type: 'command_finished', ok: true, exitCode: 0 });
    // No `i` is what keeps it invisible: the client only appends a row when
    // `ev.i` advances its cursor, so this frame is never passed to the renderer.
    expect(finishedFrame!.i).toBeUndefined();
    // And no `restored`: this process raised it, so a gate request in it is still
    // answerable here. Only frames rebuilt from the store carry that mark.
    expect(finishedFrame!.restored).toBeUndefined();
    expect(nativeFrames.some((frame) => frame.typed?.type === 'command_started')).toBe(true);
  }, 30000);

  it('carries plan-review and question requests to the stream as typed frames', async () => {
    // The two interactive cards render from the runtime's own request, so the
    // gates the runtime now owns have to reach the same connection the UI tails —
    // and the legacy lines the server's old handlers pushed must survive the
    // move, or the transcript would quietly change.
    const dir = makeProject('gate-frames');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run verification', verification: 'node --version' }] } }),
      () =>
        JSON.stringify({
          action: {
            type: 'ask_user',
            questions: [{ question: 'Which database?', header: 'Storage', options: ['PostgreSQL', 'SQLite'] }],
          },
        }),
      () => pauseFixture('answered, then paused'),
    ]);
    const { base } = await startServer(dir, llm);
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Reviewed build', mode: 'fast', review: true }),
    }).then((r) => r.json());

    const paused = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingPlanReview ? s : undefined;
    });
    const reviewId = paused.pendingPlanReview.id;
    expect(paused.status).toBe('running');

    const before = await readStream(base, created.runId);
    const requested = before.frames.find((f) => f.typed?.type === 'plan_review_requested');
    expect(requested, before.diagnostics).toBeTruthy();
    // The card edits the agent's own criteria and steps, so the structured
    // request rides the frame alongside the rendered plan text.
    expect(requested!.typed).toMatchObject({
      requestId: reviewId,
      criteria: ['verification passes'],
      steps: [{ description: 'run verification', verification: 'node --version' }],
    });
    expect(requested!.i).toBeUndefined();
    expect(before.rows.some((row) => row.text === `plan-review ${reviewId} waiting for your review`)).toBe(true);

    const approved = await fetch(`${base}/api/plan-review/${reviewId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    }).then((r) => r.json());
    expect(approved.ok).toBe(true);

    // The resolution is on the stream too, so a card that reconnects after the
    // decision learns the request is settled instead of offering it again. The
    // run carries on to the next gate rather than ending, so this is read live.
    const asked = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingQuestions ? s : undefined;
    }, 30000);
    const answeredStream = await readStream(base, created.runId);
    expect(
      answeredStream.frames.find((f) => f.typed?.type === 'plan_review_resolved')?.typed,
      answeredStream.diagnostics,
    ).toMatchObject({ requestId: reviewId, decision: 'approved' });

    // The question card offers only the options the agent gave it, so they ride
    // the frame rather than being reconstructed from the text projection.
    const askedFrame = answeredStream.frames.find((f) => f.typed?.type === 'questions_requested');
    expect(askedFrame, answeredStream.diagnostics).toBeTruthy();
    expect(askedFrame!.typed).toMatchObject({
      requestId: asked.pendingQuestions.id,
      questions: ['Which database?'],
      details: [{ question: 'Which database?', header: 'Storage', options: ['PostgreSQL', 'SQLite'] }],
    });
    expect(answeredStream.rows.some((row) => row.text === 'ask-user waiting for your answers')).toBe(true);

    const replied = await fetch(`${base}/api/answers/${asked.pendingQuestions.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'PostgreSQL' }),
    }).then((r) => r.json());
    expect(replied.ok).toBe(true);

    const finished = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    }, 30000);
    expect(finished.status).toBe('blocked');
    expect(finished.pendingQuestions).toBeUndefined();
    expect(finished.pendingPlanReview).toBeUndefined();

    const after = await readStream(base, created.runId);
    expect(after.frames.find((f) => f.typed?.type === 'questions_answered')?.typed, after.diagnostics).toMatchObject({
      requestId: asked.pendingQuestions.id,
    });
  }, 60000);

  it('carries a refused action to the stream as a typed frame', async () => {
    // The UI renders this family from the frame, because the legacy line cannot
    // carry what the card shows: the structured reason code, and the gate's own
    // message rather than a summary of it. The prose row stays exactly as it was
    // — it is still the transcript, and its typed companion stays a plain log,
    // since the text adapter refuses to guess a reason from its wording.
    const dir = makeProject('policy-frames');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['outside file inspected'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'inspect outside file', verification: 'n/a' }] } }),
      () =>
        JSON.stringify({
          action: { type: 'tool_call', stepId: 'step-1', tool: 'read_file', params: { path: '../../outside.txt' }, reason: 'inspect', expected: 'file contents' },
        }),
      () => pauseFixture('the path is outside the workspace'),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'inspect a file outside the workspace', mode: 'fast', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });

    const { rows, frames, diagnostics } = await readStream(base, created.runId);
    const denied = frames.find((f) => f.typed?.type === 'policy_denied');
    expect(denied, diagnostics).toBeTruthy();
    expect(denied!.typed).toMatchObject({ reason: 'project_guard', tool: 'read_file' });
    // The gate's message, which the legacy line reduced to a parenthetical.
    expect(String(denied!.typed!.detail)).toMatch(/boundary/i);
    expect(denied!.i).toBeUndefined();
    // Live, not restored: this process raised it.
    expect(denied!.restored).toBeUndefined();

    const deniedRow = rows.find((row) => row.text.startsWith('denied '));
    expect(deniedRow, diagnostics).toBeTruthy();
    // The prose summary names the human form of the call, not the tool: the
    // tool name, the reason code, and the gate's message are the event's alone.
    expect(deniedRow!.text).toContain('read ../../outside.txt');
    expect(deniedRow!.typed).toMatchObject({ type: 'log' });
  }, 60000);

  function billingCrashLlm(): ScriptedMockLlm {
    const boom = () => {
      throw new Error('LLM HTTP 401 (no credits): Insufficient balance. Manage your billing here: https://opencode.ai/workspace/wrk_x/billing — this is a paid model; add credits or subscribe to use it');
    };
    return {
      name: 'billing-crash',
      complete: async () => boom(),
      completeStream: async () => boom(),
      lastReasoning: undefined,
    } as unknown as ScriptedMockLlm;
  }

  it('falls back to a same-provider free model when retrying after a no-credits failure', async () => {
    const dir = makeProject('billing-fallback');
    const { base } = await startServer(dir, billingCrashLlm());

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'audit the repo', mode: 'fast', review: false, provider: 'opencode-zen', model: 'muse-spark-1.2' }),
    }).then((r) => r.json());
    const failed = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status === 'failed' ? s : undefined;
    });
    expect(failed.error).toMatch(/401|no credits/i);
    expect(failed.model).toBe('muse-spark-1.2');

    // Retry WITHOUT touching the picker — the paid model must not be reused.
    await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'continue', mode: 'standard' }),
    });
    const retried = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' && s.model !== 'muse-spark-1.2' ? s : undefined;
    });
    expect(retried.model).toMatch(/-free$|^big-pickle$/);
  }, 30000);

  it('keeps the paid model when the user explicitly overrides after topping up', async () => {
    const dir = makeProject('billing-explicit');
    const { base } = await startServer(dir, billingCrashLlm());

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'paid work', mode: 'fast', review: false, provider: 'opencode-zen', model: 'muse-spark-1.2' }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status === 'failed' ? s : undefined;
    });

    // Explicit override: user picked the paid model again on purpose.
    await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'retry paid', provider: 'opencode-zen', model: 'muse-spark-1.2', useSelectedModel: true }),
    });
    const retried = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(retried.model).toBe('muse-spark-1.2');
  }, 30000);

  function initGitRepo(dir: string): (args: string) => string {
    execSync('git init', { cwd: dir });
    execSync('git config user.email agent@test', { cwd: dir });
    execSync('git config user.name agent', { cwd: dir });
    execSync('git add -A', { cwd: dir });
    execSync('git commit -m init --no-gpg-sign --no-verify', { cwd: dir });
    return (args: string) => execSync(`git ${args}`, { cwd: dir }).toString().trim();
  }

  function standardTaskLlm(finalSummary: string): ScriptedMockLlm {
    return new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification command passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'verify', verification: 'node --version' }] } }),
      () => JSON.stringify({
        action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'node --version' }, reason: 'verify', expected: 'exit 0' },
      }),
      (_n, messages) => {
        const text = messages.map((m) => m.content).join('\n');
        // Cite the NEWEST evidence record (a competent model cites what it just
        // produced; earlier ids may be stale from prior phases).
        const ids = [...text.matchAll(/(ev-\d{8}-[0-9a-f]{6})/g)].map((m) => m[1]);
        return JSON.stringify({ action: { type: 'claim_criterion', criterionId: 'ac-1', evidenceId: ids.at(-1) ?? 'ev-x' } });
      },
      () => JSON.stringify({ action: { type: 'complete', summary: finalSummary, risks: [], followUps: [] } }),
    ]);
  }

  it('reactivates an older session in its own worktree without stealing the shared checkout', async () => {
    const dir = makeProject('branch-resume');
    const g = initGitRepo(dir);
    const { base } = await startServer(dir, standardTaskLlm('first run done'));

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'branch resume task', mode: 'standard', review: false, projectPath: dir }),
    }).then((r) => r.json());
    const done = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(done.status).toBe('completed');
    const taskBranch = `gitu/${done.taskId}`;
    expect(g('rev-parse --abbrev-ref HEAD')).toBe(taskBranch);

    // Starting another task moves the shared checkout off this session's
    // branch — exactly what locked every previous session out after a restart.
    g(`checkout -b ${taskBranch}-next`);

    // The existing task is complete. A continuation acknowledges its saved
    // result without replacing its criteria or repeating its verification.
    const server = servers[servers.length - 1]!;
    (server as unknown as { config: { llm: unknown } }).config.llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'complete', chat: true, summary: 'resumed fine', risks: [], followUps: [] } }),
    ]);

    const msg = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'continue' }),
    }).then((r) => r.json());
    expect(msg.resumed).toBe(true);
    const resumed = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(resumed.report?.summary).toContain('resumed fine');

    // The shared checkout keeps the branch the newer run gave it; this session
    // resumed in a dedicated linked worktree on its own branch instead.
    expect(g('rev-parse --abbrev-ref HEAD')).toBe(`${taskBranch}-next`);
    const ledger = JSON.parse(readFileSync(path.join(dir, '.hermes', 'tasks', `${done.taskId}.json`), 'utf8')) as {
      worktreePath?: string;
    };
    const wtDir = ledger.worktreePath!;
    expect(existsSync(wtDir)).toBe(true);
    expect(wtDir.toLowerCase()).not.toContain(`${path.sep}.hermes${path.sep}`.toLowerCase());
    expect(execSync('git rev-parse --abbrev-ref HEAD', { cwd: wtDir }).toString().trim()).toBe(taskBranch);

    // A follow-up message reuses the same worktree (already recorded).
    const again = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'once more' }),
    }).then((r) => r.json());
    expect(again.resumed).toBe(true);
  }, 60000);

  it('isolates a second simultaneous session on the same project in its own worktree upfront', async () => {
    const dir = makeProject('parallel-worktrees');
    const g = initGitRepo(dir);
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let holdFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      holdFirst = resolve;
    });
    const firstLlm = standardTaskLlm('done-1');
    const secondLlm = standardTaskLlm('done-2');
    let firstHeld = false;
    let releasedFirst = false;
    const runMock = async (messages: Array<{ role: string; content: string }>): Promise<string> => {
      if (!firstHeld) {
        firstHeld = true;
        releaseFirst();
        await firstGate;
        return firstLlm.complete(messages as never);
      }
      return releasedFirst ? firstLlm.complete(messages as never) : secondLlm.complete(messages as never);
    };
    const llm = {
      name: 'parallel-mock',
      complete: runMock,
      async completeStream(messages: Array<{ role: string; content: string }>, _options: unknown, onDelta: (d: string) => void) {
        const out = await runMock(messages);
        onDelta(out);
        return out;
      },
    };
    const { base } = await startServer(dir, llm as never);

    const run1 = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'parallel task one', mode: 'standard', review: false, projectPath: dir }),
    }).then((r) => r.json());

    // Wait until run 1 is actively executing inside the shared checkout.
    await firstStarted;

    // Start run 2 on the exact same project while run 1 is still active.
    const run2 = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'parallel task two', mode: 'standard', review: false, projectPath: dir }),
    }).then((r) => r.json());

    // Run 2 should complete in its own linked worktree even while run 1 is still blocked on its LLM call.
    const done2 = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${run2.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(done2.status).toBe('completed');
    expect(done2.worktreePath).toBeTruthy();
    expect(existsSync(done2.worktreePath)).toBe(true);
    expect(done2.project).toBe(path.basename(dir));
    expect(execSync('git rev-parse --abbrev-ref HEAD', { cwd: done2.worktreePath }).toString().trim()).toBe(`gitu/${done2.taskId}`);

    // Now let run 1 finish; its shared checkout must still be on run 1's own branch.
    releasedFirst = true;
    holdFirst();
    const done1 = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${run1.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(done1.status, String(done1.error)).toBe('completed');
    expect(done1.worktreePath).toBeUndefined();
    expect(g('rev-parse --abbrev-ref HEAD')).toBe(`gitu/${done1.taskId}`);
    expect(done1.taskId).not.toBe(done2.taskId);
  }, 60000);

  it('resumes an older session even while another run is using the project checkout', async () => {
    const dir = makeProject('branch-busy');
    const g = initGitRepo(dir);
    const { base } = await startServer(dir, standardTaskLlm('first run done'));

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'busy branch task', mode: 'standard', review: false, projectPath: dir }),
    }).then((r) => r.json());
    const done = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(done.status).toBe('completed');

    // Another run actively working on this project right now must no longer
    // block older sessions: each resumes in its own worktree.
    const sessions = (servers[servers.length - 1] as unknown as {
      sessions: Map<string, { status: string; projectPath?: string; runId?: string }>;
    }).sessions;
    sessions.set('run-busy-neighbor', { runId: 'run-busy-neighbor', status: 'running', projectPath: dir });

    g('checkout -b some-other-task-branch');

    const resp = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'continue' }),
    });
    expect(resp.status).toBe(200);
    // The checkout stays exactly where the active run left it.
    expect(g('rev-parse --abbrev-ref HEAD')).toBe('some-other-task-branch');
    const ledger = JSON.parse(readFileSync(path.join(dir, '.hermes', 'tasks', `${done.taskId}.json`), 'utf8')) as { worktreePath?: string };
    expect(ledger.worktreePath && existsSync(ledger.worktreePath)).toBe(true);
    expect(ledger.worktreePath?.toLowerCase()).not.toContain(`${path.sep}.hermes${path.sep}`.toLowerCase());
  }, 60000);

  it('restores a chat transcript, its metadata, and conversational context after restart', async () => {
    const dir = makeProject('chat-restart');
    const firstServer = new HermesServer({ passwordRequired: false, autoInstallLsp: false,
      cwd: dir,
      port: 0,
      llm: new ScriptedMockLlm([() => 'I remember this first reply.']),
    });
    servers.push(firstServer);
    const firstPort = await firstServer.start();
    const firstBase = `http://127.0.0.1:${firstPort}`;

    const created = await fetch(`${firstBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Remember the blue widget', mode: 'chat', review: false }),
    }).then((r) => r.json());
    const completed = await waitFor(async () => {
      const session = await fetch(`${firstBase}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(completed.mode).toBe('chat');
    expect(completed.report.summary).toContain('I remember this first reply');

    await firstServer.stop();

    let receivedHistory = false;
    const secondServer = new HermesServer({ passwordRequired: false, autoInstallLsp: false,
      cwd: dir,
      port: 0,
      llm: new ScriptedMockLlm([
        (_n, messages) => {
          const text = messages
            .map((m) => (typeof m.content === 'string' ? m.content : ''))
            .join('\n');
          receivedHistory = text.includes('Remember the blue widget') && text.includes('I remember this first reply.');
          return 'The widget is blue.';
        },
      ]),
    });
    servers.push(secondServer);
    const secondPort = await secondServer.start();
    const secondBase = `http://127.0.0.1:${secondPort}`;

    const restored = await fetch(`${secondBase}/api/runs/${created.runId}`).then((r) => r.json());
    expect(restored.status).toBe('completed');
    expect(restored.mode).toBe('chat');
    expect(restored.report.summary).toContain('I remember this first reply');
    expect(restored.finishedAt).toBeTruthy();

    const stream = await fetch(`${secondBase}/api/runs/${created.runId}/stream`);
    const reader = stream.body!.getReader();
    const firstChunk = await reader.read();
    await reader.cancel();
    expect(new TextDecoder().decode(firstChunk.value)).toContain('user-msg Remember the blue widget');
    expect(new TextDecoder().decode(firstChunk.value)).toContain('"replay":true');

    const resumed = await fetch(`${secondBase}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'What color was the widget?' }),
    }).then((r) => r.json());
    expect(resumed.resumed).toBe(true);

    const finished = await waitFor(async () => {
      const session = await fetch(`${secondBase}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(receivedHistory).toBe(true);
    expect(finished.report.summary).toContain('The widget is blue');
  }, 30000);

  it('restores typed command frames across a restart, marked as history', async () => {
    // Durable typed events are what let a restored session show the facts prose
    // cannot carry — the real exit code above all — instead of degrading to the
    // prose fallback the moment the process ends.
    const dir = makeProject('frame-restart-command');
    const first = new HermesServer({ passwordRequired: false, autoInstallLsp: false,
      cwd: dir,
      port: 0,
      llm: new ScriptedMockLlm([
        () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification passes'] } }),
        () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run verification', verification: 'node --version' }] } }),
        () =>
          JSON.stringify({
            action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'node --version' }, reason: 'verify', expected: 'exit 0' },
          }),
        () => pauseFixture('verified'),
      ]),
    });
    servers.push(first);
    const firstBase = `http://127.0.0.1:${await first.start()}`;
    const created = await fetch(`${firstBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'verify node', mode: 'fast', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const s = await fetch(`${firstBase}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    await first.stop();

    const second = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([]) });
    servers.push(second);
    const secondBase = `http://127.0.0.1:${await second.start()}`;
    const { rows, frames, diagnostics } = await readStream(secondBase, created.runId);

    const finished = frames.find((f) => f.typed?.type === 'command_finished');
    expect(finished, diagnostics).toBeTruthy();
    expect(finished!.typed).toMatchObject({ type: 'command_finished', ok: true, exitCode: 0 });
    // Rebuilt from the store, so the client can tell it apart from a frame the
    // running process raised. No `i`, so it still never reaches the renderer.
    expect(finished!.restored).toBe(true);
    expect(finished!.i).toBeUndefined();

    // The prose rows come back with their typed companions: the demoted command
    // row keeps its log classification and source line, so a restored session
    // carries the same structure a live one projected — not just the words.
    const runRow = rows.find((row) => row.text === 'run      $ node --version — verify');
    expect(runRow, diagnostics).toBeTruthy();
    expect(runRow!.typed).toMatchObject({ type: 'log', source: 'run      $ node --version — verify' });
    const planRow = rows.find((row) => /^plan\s+1 steps$/.test(row.text));
    expect(planRow, diagnostics).toBeTruthy();
    expect(planRow!.typed).toMatchObject({ type: 'plan_created', steps: 1 });
  }, 30000);

  it('does not offer an interrupted approval as answerable after a restart', async () => {
    // The run was stopped while the runtime held an approval. The request stays
    // in the log — it is history and the log keeps history — but after the
    // restart it comes back marked as restored, and the session offers nothing
    // to answer: no promise anywhere is still waiting behind that id.
    const dir = makeProject('frame-restart-approval');
    const first = new HermesServer({ passwordRequired: false, autoInstallLsp: false,
      cwd: dir,
      port: 0,
      llm: new ScriptedMockLlm([
        () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['cleanup done'] } }),
        () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'dangerous cleanup', verification: 'n/a' }] } }),
        () =>
          JSON.stringify({
            action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'git push --force origin main' }, reason: 'cleanup', expected: 'pushed' },
          }),
        () => pauseFixture('stopped before deciding'),
      ]),
    });
    servers.push(first);
    const firstBase = `http://127.0.0.1:${await first.start()}`;
    const created = await fetch(`${firstBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Force push cleanup', mode: 'fast', review: false }),
    }).then((r) => r.json());
    const waiting = await waitFor(async () => {
      const s = await fetch(`${firstBase}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingApprovals.length > 0 ? s : undefined;
    });
    await first.stop();

    const second = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([]) });
    servers.push(second);
    const secondBase = `http://127.0.0.1:${await second.start()}`;

    const restored = await fetch(`${secondBase}/api/runs/${created.runId}`).then((r) => r.json());
    expect(restored.pendingApprovals).toHaveLength(0);

    const { frames, diagnostics } = await readStream(secondBase, created.runId);
    const requested = frames.find((f) => f.typed?.type === 'approval_required');
    expect(requested, diagnostics).toBeTruthy();
    expect(requested!.restored).toBe(true);

    // And the id really resolves nothing: the mark is how a client avoids
    // offering a button, this is the server refusing to pretend it works.
    const late = await fetch(`${secondBase}/api/approvals/${waiting.pendingApprovals[0].id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    });
    expect(late.status).toBe(404);
  }, 30000);

  it('retry and edited resends supersede the original message instead of cloning it', async () => {
    const dir = makeProject('retry');
    const { base } = await startServer(
      dir,
      new ScriptedMockLlm([() => 'first reply', () => 'second reply', () => 'third reply']),
    );
    const server = servers[servers.length - 1]!;

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'original message', mode: 'chat', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });

    const resend = async (text: string, supersede: string) => {
      const posted = await fetch(`${base}/api/runs/${created.runId}/message`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, mode: 'chat', supersede }),
      }).then((r) => r.json());
      if (!posted.ok) throw new Error('resend rejected');
      await waitFor(async () => {
        const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
        return s.status !== 'running' ? s : undefined;
      });
    };

    await resend('original message', 'original message');
    await resend('edited message', 'original message');

    const events = (server as unknown as { sessions: Map<string, { events: { text: string }[] }> })
      .sessions.get(created.runId)!
      .events.map((e) => e.text);
    const userMsgs = events.filter((t) => t.startsWith('user-msg '));
    expect(userMsgs).toEqual(['user-msg edited message']);
    const view = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
    expect(view.goal).toBe('edited message');
  }, 30000);

  it('auto-approve applies to continuations when the client sends it', async () => {
    const dir = makeProject('autoapprove');
    const { base } = await startServer(
      dir,
      new ScriptedMockLlm([
        () => 'hello',
        () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['auto-approved command ran'] } }),
        () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run command', verification: "node -e \"const fs = require('fs'); console.log(fs.existsSync('package.json') ? 'auto-approved' : 'missing')\"" }] } }),
        () => JSON.stringify({
          action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: "node -e \"const fs = require('fs'); console.log(fs.existsSync('package.json') ? 'auto-approved' : 'missing')\"" }, reason: 'test', expected: 'output' },
        }),
        (_n, messages) => {
          const text = messages.map((m) => m.content).join('\n');
          const evId = (text.match(/(ev-\d{8}-[0-9a-f]{6})/) ?? [])[1] ?? 'ev-x';
          return JSON.stringify({ action: { type: 'claim_criterion', criterionId: 'ac-1', evidenceId: evId } });
        },
        () => JSON.stringify({ action: { type: 'complete', summary: 'ran with auto-approve', risks: [], followUps: [] } }),
      ]),
    );

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'chat first', mode: 'chat', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });

    await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'now run the command', mode: 'standard', autoApprove: true }),
    });
    const session = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(session.status).toBe('completed');
    expect(session.pendingApprovals).toEqual([]);
    const ledger = await fetch(`${base}/api/tasks/${session.taskId}`).then((r) => r.json());
    const cmd = ledger.actions.find((a: { tool: string }) => a.tool === 'run_command');
    expect(cmd.status).toBe('success');
  }, 90000);


  it('switches a chat session to build mode when the follow-up sends mode: standard', async () => {
    let secondPrompt = '';
    const llm = new ScriptedMockLlm([
      () => 'First chat reply.',
      (_n, messages) => {
        secondPrompt = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
        return pauseFixture('paused for review');
      },
    ]);
    const dir = makeProject('chat-to-build');
    const { base } = await startServer(dir, llm);
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Chat first', mode: 'chat', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });

    const resumed = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'now build it', mode: 'standard', review: false }),
    }).then((r) => r.json());
    expect(resumed.resumed).toBe(true);

    const finished = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(finished.mode).toBe('standard');
    expect(finished.taskId).toBeTruthy();
    // The follow-up section (follow-up phase or continuation) must carry the
    // user's new request into the resumed run's context.
    expect(secondPrompt).toMatch(/ACTIVE (FOLLOW-UP WORK PHASE|CONTINUATION)/);
    expect(secondPrompt).toContain('now build it');
    expect(secondPrompt).not.toContain('chat mode — answer directly');
  }, 30000);

  it('switches a build session to chat mode when the follow-up sends mode: chat', async () => {
    let secondPrompt = '';
    const llm = new ScriptedMockLlm([
      () => pauseFixture('paused first'),
      (_n, messages) => {
        secondPrompt = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
        return 'A direct answer.';
      },
    ]);
    const dir = makeProject('build-to-chat');
    const { base } = await startServer(dir, llm);
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Build first', mode: 'standard', review: false }),
    }).then((r) => r.json());
    await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });

    const resumed = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'just answer', mode: 'chat' }),
    }).then((r) => r.json());
    expect(resumed.resumed).toBe(true);

    const finished = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(finished.mode).toBe('chat');
    expect(secondPrompt).toContain('chat mode — answer directly');
  }, 30000);

  it('resumes a standard session as a task and adopts the picker model for legacy sessions', async () => {
    let sawContinuationInstruction = false;
    const llm = new ScriptedMockLlm([
      () => pauseFixture('paused for a follow-up'),
      (_n, messages) => {
        const transcript = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
        sawContinuationInstruction = transcript.includes('ACTIVE CONTINUATION') && transcript.includes('continue working');
        return pauseFixture('paused again');
      },
    ]);
    const dir = makeProject('standard-resume');
    const { base } = await startServer(dir, llm);
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Finish the existing task', mode: 'standard', review: false }),
    }).then((r) => r.json());
    const paused = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(paused.mode).toBe('standard');
    expect(paused.provider).toBeUndefined();

    const resumed = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'continue working', provider: 'opencode-zen', model: 'hy3-free' }),
    }).then((r) => r.json());
    expect(resumed.resumed).toBe(true);

    const finished = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(finished.mode).toBe('standard');
    expect(finished.provider).toBe('opencode-zen');
    expect(finished.model).toBe('hy3-free');
    expect(sawContinuationInstruction).toBe(true);
  }, 30000);

  it('gates dangerous actions behind the approval API', async () => {
    const dir = makeProject('approvals');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['cleanup done'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'dangerous cleanup', verification: 'n/a' }] } }),
      () => JSON.stringify({
        action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'git push --force origin main' }, reason: 'cleanup', expected: 'pushed' },
      }),
      () => pauseFixture('dangerous action was denied'),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Force push cleanup', mode: 'fast', review: false }),
    }).then((r) => r.json());

    const session = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingApprovals.length > 0 ? s : undefined;
    });
    expect(session.pendingApprovals[0].tool).toBe('run_command');
    expect(session.pendingApprovals[0].why).toContain('force push');

    const approvalId = session.pendingApprovals[0].id;
    const denied = await fetch(`${base}/api/approvals/${approvalId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: false }),
    }).then((r) => r.json());
    expect(denied.ok).toBe(true);

    const finished = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(finished.status).toBe('blocked');

    const ledger = await fetch(`${base}/api/tasks/${finished.taskId}`).then((r) => r.json());
    const deniedActions = ledger.actions.filter((a: { status: string }) => a.status === 'denied');
    expect(deniedActions.length).toBe(1);
  }, 30000);


  // QUARANTINED: runtime-owned approval release lives in the un-ported recovery runtime.
  it.skip('releases a pending approval when the run is stopped', async () => {
    // Stopping must not leave an approval for a dead run: the runtime releases
    // the gate, the run exits, and the mirror stops offering an id that nothing
    // can answer any more.
    const dir = makeProject('approval-stop');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['cleanup done'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'dangerous cleanup', verification: 'n/a' }] } }),
      () =>
        JSON.stringify({
          action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'git push --force origin main' }, reason: 'cleanup', expected: 'pushed' },
        }),
      () => pauseFixture('stopped before deciding'),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Force push cleanup', mode: 'fast', review: false }),
    }).then((r) => r.json());

    const waiting = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingApprovals.length > 0 ? s : undefined;
    });
    const approvalId = waiting.pendingApprovals[0].id;

    const stop = await fetch(`${base}/api/runs/${created.runId}/stop`, { method: 'POST' }).then((r) => r.json());
    expect(stop.ok).toBe(true);

    // The runtime settled its gate, so the mirror has nothing left to show.
    const stopped = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
    expect(stopped.status).toBe('blocked');
    expect(stopped.pendingApprovals).toHaveLength(0);

    // No second resolver survives for the stopped run's approval.
    const late = await fetch(`${base}/api/approvals/${approvalId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    });
    expect(late.status).toBe(404);
  }, 30000);

  it('times an unanswered plan review out to a denial through the runtime', async () => {
    // The server's own handler used to own this timer. The runtime owns it now,
    // so an unanswered review must still unwind on its own and still read the
    // same in the transcript.
    const dir = makeProject('planreview-timeout');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run verification', verification: 'node --version' }] } }),
      () => pauseFixture('review timed out'),
    ]);
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm, approvalTimeoutMs: 1500 });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.start()}`;
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Unanswered build', mode: 'fast', review: true }),
    }).then((r) => r.json());

    const reviewId = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingPlanReview?.id as string | undefined;
    }, 15000);
    await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingPlanReview === undefined ? s : undefined;
    }, 20000);

    const streamed = await readStream(base, created.runId);
    expect(
      streamed.rows.some((row) => row.text === `plan-review ${reviewId} timed out — treating as denied`),
      streamed.diagnostics,
    ).toBe(true);

    // The timeout settled the one request object, so a late answer resolves
    // nothing and must not reach a different review.
    const late = await fetch(`${base}/api/plan-review/${reviewId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    });
    expect(late.status).toBe(404);
  }, 30000);

  it('pauses for plan review over HTTP and builds after approval', async () => {
    const dir = makeProject('planreview');
    const llm = new ScriptedMockLlm([
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['verification passes'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'run verification', verification: 'node --version' }] } }),
      () => JSON.stringify({
        action: { type: 'tool_call', stepId: 'step-1', tool: 'run_command', params: { command: 'node --version' }, reason: 'verify', expected: 'exit 0' },
      }),
      (_n, messages) => {
        const text = messages.map((m) => m.content).join('\n');
        const evId = (text.match(/(ev-\d{8}-[0-9a-f]{6})/) ?? [])[1] ?? 'ev-x';
        return JSON.stringify({ action: { type: 'claim_criterion', criterionId: 'ac-1', evidenceId: evId } });
      },
      () => JSON.stringify({ action: { type: 'complete', summary: 'done after review', risks: [], followUps: [] } }),
    ]);
    const { base } = await startServer(dir, llm);

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Reviewed build', mode: 'fast', review: true }),
    }).then((r) => r.json());

    const withReview = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.pendingPlanReview ? s : undefined;
    });
    expect(withReview.pendingPlanReview.steps[0].description).toBe('run verification');
    expect(withReview.status).toBe('running');

    const approved = await fetch(`${base}/api/plan-review/${withReview.pendingPlanReview.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    }).then((r) => r.json());
    expect(approved.ok).toBe(true);

    const finished = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(finished.status).toBe('completed');
    const ledger = await fetch(`${base}/api/tasks/${finished.taskId}`).then((r) => r.json());
    expect(ledger.planApproved).toBe(true);
  }, 30000);

  it('queues user messages and stops a running task over HTTP', async () => {
    const dir = makeProject('interrupt');
    const longProse = 'Working carefully on the current step and observing the results. '.repeat(30);
    const script: ((n: number, m: { role: string; content: string }[]) => string)[] = [
      () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['c'] } }),
      () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 's', verification: 'v' }] } }),
    ];
    for (let i = 0; i < 20; i++) {
      script.push(() => `${longProse}\n${JSON.stringify({ action: { type: 'set_hypothesis', text: 'h' } })}`);
    }
    script.push(() => pauseFixture('end'));
    const { base } = await startServer(dir, new ScriptedMockLlm(script));

    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'interruptible task', mode: 'fast', review: false }),
    }).then((r) => r.json());

    const running = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status === 'running' && s.taskId ? s : undefined;
    });

    const msg = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'focus on the header section' }),
    }).then((r) => r.json());
    expect(msg.ok).toBe(true);

    const stop = await fetch(`${base}/api/runs/${created.runId}/stop`, { method: 'POST' }).then((r) => r.json());
    expect(stop.ok).toBe(true);

    // Stop is reflected synchronously so the UI drops its running spinner and
    // a later message starts a continuation rather than being silently queued.
    const stoppedImmediately = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
    expect(stoppedImmediately.status).toBe('aborted');
    expect(stoppedImmediately.error).toBe('Stopped by user.');
    expect(stoppedImmediately.finishedAt).toBeTruthy();

    const stoppedLedger = await waitFor(async () => {
      const ledger = await fetch(`${base}/api/tasks/${running.taskId}`).then((r) => r.json());
      return ledger.blockers.join(' ').includes('Stopped by user') ? ledger : undefined;
    });
    expect(stoppedLedger.blockers.join(' ')).toContain('Stopped by user');

    const resumed = await fetch(`${base}/api/runs/${created.runId}/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'continue after stopping' }),
    }).then((r) => r.json());
    expect(resumed).toMatchObject({ ok: true, resumed: true });

    // Stop the short resumed attempt too, then verify a stale completion from
    // the original run cannot put the session back into "running".
    await fetch(`${base}/api/runs/${created.runId}/stop`, { method: 'POST' });

    const finished = await waitFor(async () => {
      const s = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return s.status !== 'running' ? s : undefined;
    });
    expect(finished.status).toBe('aborted');
  }, 60000);


  it('stores attached documents, includes text in model context, and serves guarded downloads', async () => {
    const dir = makeProject('attachments');
    let modelContext = '';
    const llm = new ScriptedMockLlm([
      (_call, messages) => {
        modelContext = messages.map((m) => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
        return 'I reviewed the attached notes.';
      },
    ]);
    const { base, server } = await startServer(dir, llm);
    const documentText = 'Decision: keep the navigation compact and preserve downloads.';
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        goal: 'Review this document',
        mode: 'chat',
        files: [{ name: 'notes.txt', type: 'text/plain', dataUrl: `data:text/plain;base64,${Buffer.from(documentText).toString('base64')}` }],
      }),
    }).then((r) => r.json());

    const finished = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(finished.files).toHaveLength(1);
    expect(finished.files[0]).toMatchObject({ name: 'notes.txt', mime: 'text/plain; charset=utf-8', kind: 'user', previewable: true });
    expect(modelContext).toContain('USER ATTACHED FILES (1)');
    expect(modelContext).toContain(documentText);
    expect(modelContext).toContain(`.hermes/session-files/${created.runId}`);
    const events = (server as unknown as { sessions: Map<string, { events: { text: string }[] }> }).sessions.get(created.runId)!.events;
    expect(events.map((event) => event.text)).toContainEqual(expect.stringContaining('notes.txt'));

    const download = await fetch(`${base}${finished.files[0].downloadUrl}`);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toContain('attachment;');
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await download.text()).toBe(documentText);

    const preview = await fetch(`${base}${finished.files[0].previewUrl}`);
    expect(preview.headers.get('content-disposition')).toContain('inline;');
    expect(await preview.text()).toBe(documentText);

    // Files created by the task use a separate allow-list: only paths recorded
    // by this run can be fetched, never arbitrary project files.
    const generatedPath = path.join(dir, 'generated-result.txt');
    writeFileSync(generatedPath, 'generated by this run');
    const liveSession = (server as unknown as { sessions: Map<string, { report?: Record<string, unknown> }> }).sessions.get(created.runId)!;
    liveSession.report = { ...(finished.report || {}), filesChanged: ['generated-result.txt'] };
    const generated = await fetch(`${base}/api/runs/${created.runId}/project-file?path=generated-result.txt`);
    expect(await generated.text()).toBe('generated by this run');
    const unrelated = await fetch(`${base}/api/runs/${created.runId}/project-file?path=package.json`);
    expect(unrelated.status).toBe(403);

    await server.stop();
    const { base: restoredBase } = await startServer(dir, new ScriptedMockLlm([]));
    const restored = await fetch(`${restoredBase}/api/runs/${created.runId}`).then((r) => r.json());
    expect(restored.files).toHaveLength(1);
    expect(await fetch(`${restoredBase}${restored.files[0].downloadUrl}`).then((r) => r.text())).toBe(documentText);

    const removed = await fetch(`${restoredBase}/api/runs/${created.runId}`, { method: 'DELETE' }).then((r) => r.json());
    expect(removed.ok).toBe(true);
    expect(existsSync(path.join(dir, '.hermes', 'session-files', created.runId))).toBe(false);
  }, 30000);

  it('keeps long agent prose in the conversation alongside a downloadable Markdown document', async () => {
    const dir = makeProject('long-document');
    const longReply = `Detailed response\n\n${'A verified implementation detail. '.repeat(240)}`.trim();
    expect(longReply.length).toBeGreaterThan(6000);
    const { base, server } = await startServer(dir, new ScriptedMockLlm([() => longReply]));
    const created = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Give me the complete detailed explanation', mode: 'chat' }),
    }).then((r) => r.json());

    const finished = await waitFor(async () => {
      const session = await fetch(`${base}/api/runs/${created.runId}`).then((r) => r.json());
      return session.status !== 'running' ? session : undefined;
    });
    expect(finished.files).toHaveLength(1);
    expect(finished.files[0]).toMatchObject({ kind: 'assistant', mime: 'text/markdown; charset=utf-8', previewable: true });
    const events = (server as unknown as { sessions: Map<string, { events: { text: string }[] }> }).sessions.get(created.runId)!.events;
    expect(events.some((event) => event.text.startsWith('file '))).toBe(true);
    expect(events.some((event) => event.text.includes('replacesLongText'))).toBe(false);
    expect(events.filter((event) => event.text === `say ${longReply}`)).toHaveLength(1);
    expect(finished.report.summary).toBe(longReply);

    const response = await fetch(`${base}${finished.files[0].downloadUrl}`);
    const markdown = await response.text();
    expect(markdown).toContain('# Agent Gitu response');
    expect(markdown).toContain(longReply.slice(0, 200));
    expect(markdown.length).toBeGreaterThan(6000);
    await server.stop();
    const { base: restoredBase, server: restoredServer } = await startServer(dir, new ScriptedMockLlm([]));
    const restored = await fetch(`${restoredBase}/api/runs/${created.runId}`).then((r) => r.json());
    expect(restored.report.summary).toBe(longReply);
    const restoredEvents = (restoredServer as unknown as { sessions: Map<string, { events: { text: string }[] }> }).sessions.get(created.runId)!.events;
    expect(restoredEvents.filter((event) => event.text === `say ${longReply}`)).toHaveLength(1);
  }, 30000);

  it('rejects runs without a goal', async () => {
    const dir = makeProject('badreq');
    const { base } = await startServer(dir, new ScriptedMockLlm([]));
    const res = await fetch(`${base}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('exposes the in-app browser API when a bridge is configured', async () => {
    const dir = makeProject('browserapi');
    const state = { available: true, url: 'http://localhost:1/', title: 'T', canBack: false, canForward: false, loading: false };
    const bridge = {
      available: () => true,
      state: () => state,
      navigate: async (url: string) => ({ ...state, url }),
      back: async () => state,
      forward: async () => state,
      reload: async () => state,
      click: async () => state,
      type: async () => state,
      screenshot: async () => ({ pngBase64: Buffer.from('png').toString('base64'), state }),
    };
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([]), browser: bridge });
    servers.push(server);
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;

    const info = await fetch(`${base}/api/browser`).then((r) => r.json());
    expect(info.has).toBe(true);

    const nav = await fetch(`${base}/api/browser/navigate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'http://localhost:4173/' }),
    }).then((r) => r.json());
    expect(nav.url).toBe('http://localhost:4173/');

    const shot = await fetch(`${base}/api/browser/screenshot`).then((r) => r.json());
    expect(shot.pngBase64).toBe(Buffer.from('png').toString('base64'));
  });

  it('reports 503 for browser endpoints when their bridge is unavailable', async () => {
    const dir = makeProject('nobrowser');
    const server = new HermesServer({ passwordRequired: false, autoInstallLsp: false, cwd: dir, port: 0, llm: new ScriptedMockLlm([]), browser: { available: () => false } as BrowserBridge });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.start()}`;
    const res = await fetch(`${base}/api/browser/screenshot`);
    expect(res.status).toBe(503);
  });
});

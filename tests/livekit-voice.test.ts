import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveKitCloudWorker } from '../src/voice/cloud-worker.js';
import { AgentDispatchClient, RoomServiceClient, TokenVerifier } from 'livekit-server-sdk';
import { GituVoiceCalls, cleanSpokenReply, pikpamVoiceBaseUrl, resolvePikpamVoiceToken, validateLiveKitConfiguration, decideVoiceTurn } from '../src/voice/livekit.js';
import type { LlmClient, LlmMessage } from '../src/llm/llm.js';
import { GituServer } from '../src/server/server.js';
import type { CoworkMessage } from '../src/cowork/store.js';

const secrets = vi.hoisted(() => ({ keys: {} as Record<string, string> }));
vi.mock('../src/llm/keys.js', async importOriginal => ({ ...await importOriginal<typeof import('../src/llm/keys.js')>(), loadStoredKeys: () => secrets.keys, setStoredKey: (key: string, value: string) => { secrets.keys[key] = value; } }));
const config = { url: 'wss://test-project.livekit.cloud', apiKey: 'test-key', apiSecret: 'test-secret-used-only-for-unit-tests', agentName: 'gitu-voice' };
beforeEach(() => { vi.spyOn(LiveKitCloudWorker.prototype, 'ensure').mockResolvedValue(undefined); });
afterEach(() => { vi.restoreAllMocks(); secrets.keys = {}; });

describe('LiveKit voice bridge', () => {
  it('validates the endpoint and keeps keys out of status and dispatch metadata', async () => {
    expect(() => validateLiveKitConfiguration({ ...config, url: 'https://example.com' })).toThrow();
    expect(() => validateLiveKitConfiguration({ ...config, url: 'wss://user:pass@example.com' })).toThrow();
    const rooms = vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    const dispatch = vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    const calls = new GituVoiceCalls(); await calls.configure(config);
    const result = await calls.start({ kind: 'cowork', conversationId: 'c', agentId: 'a' }, 'Atlas');
    expect(JSON.stringify(calls.status())).not.toContain(config.apiSecret);
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain(config.apiSecret);
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain('conversationId');
    const claims = await new TokenVerifier(config.apiKey, config.apiSecret).verify(result.token);
    expect(claims.video?.roomJoin).toBe(true);
    expect(claims.video?.roomAdmin).toBeUndefined();
    expect(claims.video?.room).toBe(rooms.mock.calls[0]?.[0]?.name);
    await calls.end(result.callId); expect(calls.get(result.callId)).toBeUndefined();
  });

  it('answers naturally without injecting routing format instructions into conversation', async () => {
    let seen: LlmMessage[] = [];
    const llm: LlmClient = { name: 'test', complete: async messages => { seen = messages; return 'The page is being tested.'; } };
    expect((await decideVoiceTurn(llm, { name: 'Atlas', instructions: 'Your role is software engineering.', state: 'Testing the page.', history: [{ role: 'user', content: 'Make a blue page' }], busy: true }, 'How is it going?')).reply).toBe('The page is being tested.');
    expect(JSON.stringify(seen)).toContain('Atlas'); expect(JSON.stringify(seen)).toContain('Make a blue page');
    expect(JSON.stringify(seen)).toContain('Testing the page');
    expect(JSON.stringify(seen)).not.toContain('Return JSON only');
  });
  it('routes a clear spoken work request immediately without a conversational model claiming it lacks tools', async () => {
    const llm: LlmClient = { name: 'test', complete: vi.fn(), completeTurn: vi.fn().mockResolvedValue({ kind: 'tool_calls', calls: [{ id: 'route', name: 'voice_turn', arguments: { kind: 'task', reply: 'Open Facebook.' } }], metadata: {} }) };
    const decision = await decideVoiceTurn(llm, { name: 'Atlas', instructions: 'Software engineer', state: 'Idle', history: [], busy: false }, 'Take me to Facebook using my computer.');
    expect(decision.kind).toBe('task');
    expect(llm.complete).not.toHaveBeenCalled();
    expect(llm.completeTurn).not.toHaveBeenCalled();
  });
  it('surfaces invalid ambiguous routing instead of silently dropping a request', async () => {
    const complete = vi.fn().mockResolvedValue('invalid');
    await expect(decideVoiceTurn({ name: 'test', complete }, { name: 'Atlas', instructions: '', state: '', history: [], busy: false }, 'Would a launch plan be possible?')).rejects.toThrow('No work was dispatched');
    expect(complete).toHaveBeenCalledOnce();
  });

  it('routes voice into the selected existing teammate, deduplicates turns, and leaves work running when the call ends', async () => {
    vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    secrets.keys.GITU_LIVEKIT_CONFIG = JSON.stringify(config);
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    let release!: (text: string) => void;
    const held = new Promise<string>(resolve => { release = resolve; });
    let started = false;
    const llm: LlmClient = { name: 'test', complete: async messages => {
      if (messages.some(message => typeof message.content === 'string' && message.content.includes('Return JSON only:'))) return JSON.stringify({ kind: 'question' });
      if (messages.some(message => typeof message.content === 'string' && message.content.includes('LIVE CONVERSATION:'))) return 'I’m Atlas, and your page is still in progress.';
      if (!started) { started = true; return held; } return 'Done.';
    } };
    const server = new GituServer({ cwd: home, port: 0, passwordRequired: false, llm, coworkCompletionProtocol: 'legacy' });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const request = async (route: string, method = 'GET', body?: unknown) => {
        const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: response.status, data: await response.json() };
      };
      const agent = (await request('/api/cowork/agents', 'POST', { name: 'Atlas', systemPrompt: 'Software engineer' })).data.agent;
      const conv = (await request('/api/cowork/conversations', 'POST', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const route = '/api/cowork/conversations/' + conv.id + '/messages';
      await request(route, 'POST', { text: 'Build my page' });
      for (let i = 0; i < 100 && !started; i++) await new Promise(resolve => setTimeout(resolve, 20));
      const call = (await request('/api/voice/calls', 'POST', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;
      expect(call.name).toBe('Atlas');
      const voiceRoute = '/api/voice/calls/' + call.callId;
      const payload = { id: 'utterance-1', text: 'What are you building for me?' };
      const first = await request(voiceRoute + '/reply', 'POST', payload);
      const replay = await request(voiceRoute + '/reply', 'POST', payload);
      expect(replay.data).toEqual(first.data);
      const view = (await request(route)).data;
      expect(view.busy).toBe(true);
      // Spoken Q&A belongs to the call transcript, never to normal chat.
      expect(view.messages.filter((message: CoworkMessage) => message.text === payload.text)).toHaveLength(0);
      expect(view.messages.some((message: CoworkMessage) => message.text === first.data.text)).toBe(false);
      expect(view.messages.some((message: CoworkMessage) => message.delivery === 'question' && message.role === 'agent')).toBe(false);
      const task = { id: 'utterance-2', text: 'Take me to Facebook using my computer.' };
      const dispatched = await request(voiceRoute + '/reply', 'POST', task);
      expect(dispatched.data.text).toContain('queued');
      expect((await request(voiceRoute + '/reply', 'POST', task)).data).toEqual(dispatched.data);
      expect((await request(route)).data.messages.filter((message: CoworkMessage) => message.text === task.text)).toHaveLength(0);
      // A late client transcript cannot overwrite or duplicate the server-recorded call transcript.
      await request(voiceRoute + '/transcript', 'POST', { transcript: [{ role: 'user', text: 'Hello' }, { role: 'agent', text: 'Hi there' }] });
      await request(voiceRoute, 'DELETE');
      const afterEnd = (await request(route)).data;
      const callCard = afterEnd.messages.find((message: CoworkMessage) => message.voiceCall);
      expect(callCard.text).toMatch(/^Phone call · 0:/);
      expect(callCard.voiceCall.transcript).toEqual([
        { role: 'user', text: payload.text },
        { role: 'agent', text: first.data.text },
        { role: 'user', text: task.text },
        { role: 'agent', text: dispatched.data.text },
      ]);
      expect(afterEnd.busy).toBe(true);
      expect((await request(voiceRoute + '/reply', 'POST', payload)).status).toBe(404);
      release('Done.');
      // The completed work itself still appears in normal chat.
      let finished: CoworkMessage | undefined;
      for (let i = 0; i < 100 && !finished; i++) {
        finished = (await request(route)).data.messages.find((message: CoworkMessage) => message.role === 'agent' && message.text === 'Done.');
        if (!finished) await new Promise(resolve => setTimeout(resolve, 20));
      }
      expect(finished?.via).not.toBe('voice');
    } finally { release('Done.'); await server.stop(); if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome; try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ } }
  }, 20_000);

  it('fast-paths natural conversational questions in one LLM call, strips markdown for TTS, and retries failed turns cleanly', async () => {
    const complete = vi.fn().mockResolvedValue('<think>internal</think>All checks passed in `src/auth.ts` with **zero errors** — check [report](https://example.com).');
    const decision = await decideVoiceTurn(
      { name: 'test', complete },
      { name: 'Atlas', instructions: 'Helper', state: 'Ready', history: [], busy: false },
      'Did the tests pass?',
    );
    expect(decision.kind).toBe('question');
    expect(decision.reply).toBe('All checks passed in src/auth.ts with zero errors — check report.');
    expect(complete).toHaveBeenCalledOnce();
    expect(cleanSpokenReply('## Title\n- **Done** with `foo.ts`')).toBe('Title Done with foo.ts');

    // Verify failed replies are not cached forever and empty mid-call turns do not re-greet
    vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    secrets.keys.GITU_LIVEKIT_CONFIG = JSON.stringify(config);
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-retry-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    let attempt = 0;
    let lastServerMessages: LlmMessage[] = [];
    const llm: LlmClient = {
      name: 'test',
      complete: async messages => {
        attempt++;
        lastServerMessages = messages;
        if (attempt === 1) throw new Error('temporary network drop');
        return 'Everything looks good.';
      },
    };
    const server = new GituServer({ cwd: home, port: 0, passwordRequired: false, llm });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const post = async (route: string, body?: unknown) => {
        const res = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json() };
      };
      const agent = (await post('/api/cowork/agents', { name: 'Atlas', systemPrompt: 'Engineer' })).data.agent;
      const conv = (await post('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const call = (await post('/api/voice/calls', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;
      const greeting = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'greeting', text: '' });
      expect(greeting.data.text).toContain('Atlas');
      const blankMid = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'turn-blank', text: '' });
      expect(blankMid.data.text).toBe('');
      const failed = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'turn-retry', text: 'What is the status?' });
      expect(failed.status).toBe(502);
      const recovered = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'turn-retry', text: 'What is the status?' });
      expect(recovered.status).toBe(200);
      expect(recovered.data.text).toBe('Everything looks good.');

      // Asking/discussing phrasing stays conversational without starting background work or repeating own name prefix
      let seenFollowup: LlmMessage[] = [];
      const captureLlm: LlmClient = { name: 'test', complete: async messages => { seenFollowup = messages; return 'Atlas: Let’s keep the current header and add dark mode second.'; } };
      const discussed = await decideVoiceTurn(captureLlm, { name: 'Atlas', instructions: 'Engineer', state: 'Idle', history: [{ role: 'assistant', content: 'Earlier reply' }], busy: false }, 'Can you check why the sidebar shows Thinking or should we fix CSS?');
      expect(discussed.kind).toBe('question');
      expect(discussed.reply).toBe('Let’s keep the current header and add dark mode second.');
      expect(String(seenFollowup[1]?.content)).toContain('never repeat, announce, or prefix "Atlas"');

      const goAhead = await decideVoiceTurn({ name: 'test', complete: vi.fn() }, { name: 'Atlas', instructions: 'Engineer', state: 'Idle', history: [], busy: false }, 'Go ahead and build the settings page.');
      expect(goAhead.kind).toBe('task');

      // Cowork follow-up call should not inject "Atlas: " prefixes into its own prior assistant turns
      const followup = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'turn-discuss', text: 'What if we change the layout first?' });
      expect(followup.status).toBe(200);
      expect(followup.data.text).toBe('Everything looks good.');
      const assistantHistory = lastServerMessages.filter(message => message.role === 'assistant').map(message => String(message.content));
      expect(assistantHistory).toContain('Everything looks good.');
      expect(assistantHistory.some(entry => entry.startsWith('Atlas:'))).toBe(false);
      expect(cleanSpokenReply('Assistant: Sure, let us simplify it.')).toBe('Sure, let us simplify it.');
      expect(cleanSpokenReply('Atlas: Here is the idea.', 'Atlas')).toBe('Here is the idea.');
      expect(cleanSpokenReply('[Atlas] Here is the idea.', 'Atlas')).toBe('Here is the idea.');
      expect(cleanSpokenReply('Atlas — sounds good.', 'Atlas')).toBe('sounds good.');
      const messagesRoute = base + '/api/cowork/conversations/' + conv.id + '/messages';
      const convView = await (await fetch(messagesRoute)).json() as { busy: boolean; messages: CoworkMessage[] };
      expect(convView.busy).toBe(false);
      expect(convView.messages).toHaveLength(0);

      // Server-recorded turns are authoritative for the phone-call card.
      await post('/api/voice/calls/' + call.callId + '/transcript', { transcript: [{ role: 'user', text: 'Client caption' }] });
      await fetch(base + '/api/voice/calls/' + call.callId, { method: 'DELETE' });
      const endedView = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      const callCard = endedView.messages.find(message => message.voiceCall);
      expect(callCard?.voiceCall?.transcript).toEqual([
        { role: 'agent', text: greeting.data.text },
        { role: 'user', text: 'What is the status?' },
        { role: 'agent', text: 'Everything looks good.' },
        { role: 'user', text: 'What if we change the layout first?' },
        { role: 'agent', text: 'Everything looks good.' },
      ]);

      // Calls with no server-observed turns fall back to the client-captured transcript.
      const secondCall = (await post('/api/voice/calls', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;
      await post('/api/voice/calls/' + secondCall.callId + '/transcript', { transcript: [{ role: 'user', text: 'Hello' }, { role: 'agent', text: 'Hi there' }] });
      await fetch(base + '/api/voice/calls/' + secondCall.callId, { method: 'DELETE' });
      const secondView = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      const secondCard = secondView.messages.filter(message => message.voiceCall).at(-1);
      expect(secondCard?.voiceCall?.transcript).toEqual([{ role: 'user', text: 'Hello' }, { role: 'agent', text: 'Hi there' }]);
    } finally {
      await server.stop();
      if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome;
      try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ }
    }
  }, 20_000);

  it('uses Pikpam Managed LiveKit API automatically when signed in with Pikpam and propagates credit errors', async () => {
    const requests: Array<{ url: string; method: string; auth: string | null; body: Record<string, unknown> | null }> = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
      requests.push({ url, method, auth: headers.get('authorization'), body });

      if (url.endsWith('/status') && method === 'GET') {
        return new Response(JSON.stringify({
          available: true,
          wsUrl: 'wss://pikpam-livekit.livekit.cloud',
          defaultAgentName: 'gitu-voice',
          wallet: { spendableCredits: 120, eligible: true },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.endsWith('/token') && method === 'POST') {
        return new Response(JSON.stringify({
          token: 'pikpam-lk-jwt-token',
          wsUrl: 'wss://pikpam-livekit.livekit.cloud',
          roomName: body?.roomName,
          livekitRoomName: `u_tenant123_${body?.roomName}`,
          identity: body?.identity,
          agentName: body?.agentName,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/rooms/') && method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });

    secrets.keys.PIKROUTER_API_KEY = 'pikpam-jwt-secret-token';
    const calls = new GituVoiceCalls(mockFetch as unknown as typeof fetch);

    const resolved = await calls.resolveStatus();
    expect(resolved.configured).toBe(true);
    expect(resolved.mode).toBe('pikpam');
    expect(resolved.url).toBe('wss://pikpam-livekit.livekit.cloud');
    expect(resolved.agentName).toBe('gitu-voice');
    expect(resolved.wallet?.eligible).toBe(true);

    const started = await calls.start({ kind: 'cowork', conversationId: 'conv-1', agentId: 'chief' }, 'Chief');
    expect(started.mode).toBe('pikpam');
    expect(started.url).toBe('wss://pikpam-livekit.livekit.cloud');
    expect(started.token).toBe('pikpam-lk-jwt-token');

    const tokenReq = requests.find(r => r.url.endsWith('/token'));
    expect(tokenReq?.auth).toBe('Bearer pikpam-jwt-secret-token');
    expect(tokenReq?.body?.agentName).toBe('gitu-voice');
    const agentMeta = JSON.parse(String(tokenReq?.body?.agentMetadata ?? '{}')) as { callId?: string; participantIdentity?: string };
    expect(agentMeta.callId).toBe(started.callId);
    expect(agentMeta.participantIdentity).toMatch(/^user-/);
    expect(String(tokenReq?.body?.agentMetadata)).not.toContain('conv-1');

    await calls.end(started.callId);
    const deleteReq = requests.find(r => r.method === 'DELETE');
    expect(deleteReq?.url).toContain('/rooms/u_tenant123_gitu-');

    // Verify 402 INSUFFICIENT_CREDITS surfaces cleanly
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Pikpam Realtime Voice requires at least 25 credits.', code: 'INSUFFICIENT_CREDITS' }), {
        status: 402,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(calls.start({ kind: 'main' }, 'Coder')).rejects.toMatchObject({
      statusCode: 402,
      code: 'INSUFFICIENT_CREDITS',
    });
  });

  it('auto-detects Pikpam Managed Voice from Pikpam Cloud VPS env vars (ROUTER_API_KEY / HERMES_API_KEY) without prompting for LiveKit keys', async () => {
    const savedEnv = {
      PIKROUTER_API_KEY: process.env.PIKROUTER_API_KEY,
      HERMES_PIKROUTER_API_KEY: process.env.HERMES_PIKROUTER_API_KEY,
      PIKROUTER_TOKEN: process.env.PIKROUTER_TOKEN,
      PIKPAM_API_KEY: process.env.PIKPAM_API_KEY,
      ROUTER_API_KEY: process.env.ROUTER_API_KEY,
      HERMES_API_KEY: process.env.HERMES_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ROUTER_BASE_URL: process.env.ROUTER_BASE_URL,
      HERMES_BASE_URL: process.env.HERMES_BASE_URL,
      OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
      PIKROUTER_BASE_URL: process.env.PIKROUTER_BASE_URL,
      PIKPAM_CLOUD_CONTEXT_URL: process.env.PIKPAM_CLOUD_CONTEXT_URL,
      PIKPAM_VOICE_TOKEN_URL: process.env.PIKPAM_VOICE_TOKEN_URL,
      PIKPAM_VOICE_ROOMS_URL: process.env.PIKPAM_VOICE_ROOMS_URL,
    };
    const clearVoiceEnv = () => {
      for (const key of Object.keys(savedEnv)) delete process.env[key];
    };
    try {
      clearVoiceEnv();
      // A standalone OpenAI key must NOT be treated as a Pikpam token.
      process.env.OPENAI_API_KEY = 'sk-proj-standalone-openai-key';
      expect(resolvePikpamVoiceToken()).toBeUndefined();

      // A Pikpam Cloud VPS injects ROUTER_API_KEY / HERMES_API_KEY + ROUTER_BASE_URL / PIKPAM_CLOUD_CONTEXT_URL.
      clearVoiceEnv();
      process.env.ROUTER_API_KEY = 'sk-live-vps_test_token_123';
      process.env.ROUTER_BASE_URL = 'https://cloud.pikpam.example/v1';
      process.env.PIKPAM_CLOUD_CONTEXT_URL = 'https://cloud.pikpam.example/api/cloud/agent/context';
      expect(resolvePikpamVoiceToken()).toBe('sk-live-vps_test_token_123');
      expect(pikpamVoiceBaseUrl()).toBe('https://cloud.pikpam.example/api/voice');

      const seen: Array<{ url: string; auth: string | null }> = [];
      const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        seen.push({ url, auth: headers.get('authorization') });
        if (url.endsWith('/api/voice/status')) {
          return new Response(JSON.stringify({
            available: true,
            wsUrl: 'wss://pikpam.livekit.cloud',
            defaultAgentName: 'pikpam-voice-agent',
            wallet: { spendableCredits: 500, eligible: true },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      });

      const calls = new GituVoiceCalls(mockFetch as unknown as typeof fetch);
      const status = await calls.resolveStatus();
      expect(status.configured).toBe(true);
      expect(status.mode).toBe('pikpam');
      expect(status.pikpamConnected).toBe(true);
      expect(status.pikpamAvailable).toBe(true);
      expect(status.agentName).toBe('pikpam-voice-agent');
      expect(seen[0]).toEqual({
        url: 'https://cloud.pikpam.example/api/voice/status',
        auth: 'Bearer sk-live-vps_test_token_123',
      });
    } finally {
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('routes natural polite spoken action requests to task execution and dispatches idle Cowork tasks', async () => {
    const mockLlm: LlmClient = { name: 'unused', complete: vi.fn() };
    const ctx = { name: 'Mae', instructions: 'Helper', state: 'Idle', history: [], busy: false };

    for (const spoken of [
      'Can you fix the login bug?',
      'Could you check my emails?',
      'Please send an email to John.',
      'Can you push this to GitHub?',
      'Search for the latest Vite release.',
      'I need you to create a landing page.',
    ]) {
      const decision = await decideVoiceTurn(mockLlm, ctx, spoken);
      expect(decision.kind, spoken).toBe('task');
    }
    expect(mockLlm.complete).not.toHaveBeenCalled();

    for (const chat of [
      'How is it going?',
      'What if we change the layout first?',
      'Can you check why the sidebar shows Thinking or should we fix CSS?',
      'Can you check on the status?',
    ]) {
      const decision = await decideVoiceTurn({ name: 'test', complete: async () => 'It is ready.' }, ctx, chat);
      expect(decision.kind, chat).toBe('question');
    }

    vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    secrets.keys.GITU_LIVEKIT_CONFIG = JSON.stringify(config);
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-action-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    let coworkerRan = false;
    const server = new GituServer({
      cwd: home,
      port: 0,
      passwordRequired: false,
      coworkCompletionProtocol: 'legacy',
      llm: {
        name: 'cowork-action-test',
        complete: async () => {
          coworkerRan = true;
          return 'Checked your inbox: 2 unread emails.';
        },
      },
    });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const post = async (route: string, body?: unknown) => {
        const res = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json() };
      };
      const agent = (await post('/api/cowork/agents', { name: 'Mae', systemPrompt: 'Helpful assistant' })).data.agent;
      const conv = (await post('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const call = (await post('/api/voice/calls', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;

      const reply = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'req-1', text: 'Can you check my emails?' });
      expect(reply.status).toBe(200);
      expect(reply.data.text).toBe('Checked your inbox: 2 unread emails.');
      for (let i = 0; i < 100 && !coworkerRan; i++) await new Promise(resolve => setTimeout(resolve, 20));
      expect(coworkerRan).toBe(true);
      const messagesRoute = base + '/api/cowork/conversations/' + conv.id + '/messages';
      const view = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      expect(view.messages.some(message => message.role === 'agent' && message.text === 'Checked your inbox: 2 unread emails.')).toBe(true);
      expect(view.messages.some(message => message.text === 'Can you check my emails?')).toBe(false);
      await fetch(base + '/api/voice/calls/' + call.callId, { method: 'DELETE' });
      const ended = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      const card = ended.messages.find(message => message.voiceCall);
      expect(card?.voiceCall?.transcript).toEqual([
        { role: 'user', text: 'Can you check my emails?' },
        { role: 'agent', text: 'Checked your inbox: 2 unread emails.' },
      ]);
    } finally {
      await server.stop();
      if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome;
      try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ }
    }
  }, 20_000);

  it('speaks live progress when a Cowork task outlasts the sync window and queues a completion announcement for /updates', async () => {
    vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    secrets.keys.GITU_LIVEKIT_CONFIG = JSON.stringify(config);
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-sync-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    let releaseTask!: (text: string) => void;
    const held = new Promise<string>(resolve => { releaseTask = resolve; });
    const server = new GituServer({
      cwd: home,
      port: 0,
      passwordRequired: false,
      coworkCompletionProtocol: 'legacy',
      voiceSyncWaitMs: 150,
      llm: {
        name: 'cowork-slow-test',
        complete: async () => held,
      },
    });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const post = async (route: string, body?: unknown) => {
        const res = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json() };
      };
      const agent = (await post('/api/cowork/agents', { name: 'Atlas', systemPrompt: 'Software engineer' })).data.agent;
      const conv = (await post('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const call = (await post('/api/voice/calls', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;

      const reply = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'slow-1', text: 'Audit the authentication flow.' });
      expect(reply.status).toBe(200);
      expect(reply.data.text).toMatch(/working on that|on it now/i);

      releaseTask('Finished auditing auth: token refresh now validates expiry.');
      let updates: Array<{ id: string; text: string }> = [];
      for (let i = 0; i < 60; i++) {
        const polled = await (await fetch(base + '/api/voice/calls/' + call.callId + '/updates')).json() as { announcements: Array<{ id: string; text: string }> };
        if (polled.announcements.length > 0) {
          updates = polled.announcements;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      expect(updates.length).toBe(1);
      expect(updates[0]?.text).toContain('Finished auditing auth');
      const secondPoll = await (await fetch(base + '/api/voice/calls/' + call.callId + '/updates')).json() as { announcements: unknown[] };
      expect(secondPoll.announcements).toEqual([]);
      const messagesRoute = base + '/api/cowork/conversations/' + conv.id + '/messages';
      const liveView = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      // Voice requests stay in the call; completed work is visible in normal chat.
      expect(liveView.messages.some(message => message.text === 'Audit the authentication flow.')).toBe(false);
      expect(liveView.messages.some(message => message.role === 'agent' && message.text.includes('Finished auditing auth'))).toBe(true);
      await fetch(base + '/api/voice/calls/' + call.callId, { method: 'DELETE' });
      const ended = await (await fetch(messagesRoute)).json() as { messages: CoworkMessage[] };
      const transcript = ended.messages.find(message => message.voiceCall)?.voiceCall?.transcript ?? [];
      expect(transcript[0]).toEqual({ role: 'user', text: 'Audit the authentication flow.' });
      expect(transcript.some(line => line.role === 'agent' && line.text.includes('Finished auditing auth'))).toBe(true);
    } finally {
      releaseTask('Done.');
      await server.stop();
      if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome;
      try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ }
    }
  }, 20_000);

  it('surfaces open Cowork permission cards in voice context and resolves them directly when approved by voice', async () => {
    vi.spyOn(RoomServiceClient.prototype, 'createRoom').mockResolvedValue({} as never);
    vi.spyOn(RoomServiceClient.prototype, 'deleteRoom').mockResolvedValue(undefined);
    vi.spyOn(AgentDispatchClient.prototype, 'createDispatch').mockResolvedValue({} as never);
    secrets.keys.GITU_LIVEKIT_CONFIG = JSON.stringify(config);
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-prompt-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    const server = new GituServer({
      cwd: home,
      port: 0,
      passwordRequired: false,
      coworkCompletionProtocol: 'legacy',
      voiceSyncWaitMs: 200,
      llm: {
        name: 'prompt-resolve-test',
        complete: async () => 'Shell permission received — command finished cleanly.',
      },
    });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const post = async (route: string, body?: unknown) => {
        const res = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json() };
      };
      const agent = (await post('/api/cowork/agents', { name: 'Atlas', systemPrompt: 'Engineer' })).data.agent;
      const conv = (await post('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const createdReq = (server as unknown as {
        cowork: () => {
          addRequest: (input: { conversationId: string; agentId: string; kind: 'permission'; title: string; detail: string; options: string[]; permission: 'shell' }) => { id: string };
          getRequest: (id: string) => { status: string; resolvedByLabel?: string } | undefined;
        };
      }).cowork().addRequest({
        conversationId: conv.id,
        agentId: agent.id,
        kind: 'permission',
        title: 'Run shell checks',
        detail: 'Need shell access to run vitest.',
        options: ['Approve', 'Deny'],
        permission: 'shell',
      });

      const ctx = (server as unknown as { voiceContext: (target: { kind: 'cowork'; conversationId: string; agentId: string }) => { openPrompts?: Array<{ id: string; title: string }> } })
        .voiceContext({ kind: 'cowork', conversationId: conv.id, agentId: agent.id });
      expect(ctx.openPrompts?.[0]?.id).toBe(createdReq.id);
      expect(ctx.openPrompts?.[0]?.title).toBe('Run shell checks');

      const call = (await post('/api/voice/calls', { kind: 'cowork', conversationId: conv.id, agentId: agent.id })).data;
      const greeting = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'greeting', text: '' });
      expect(greeting.data.text).toContain('Run shell checks');

      const approvedReply = await post('/api/voice/calls/' + call.callId + '/reply', { id: 'approve-1', text: 'Yes, approve it' });
      expect(approvedReply.status).toBe(200);
      expect(approvedReply.data.text).toMatch(/Approved|command finished/i);

      const resolved = (server as unknown as { cowork: () => { getRequest: (id: string) => { status: string; resolvedByLabel?: string } | undefined } })
        .cowork().getRequest(createdReq.id);
      expect(resolved?.status).toBe('approved');
      expect(resolved?.resolvedByLabel).toBe('Voice');
    } finally {
      await server.stop();
      if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome;
      try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ }
    }
  }, 20_000);

  it('shares Cowork profile roles, personality, work history, and 20-turn memory across voice and text', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-voice-context-'));
    const oldHome = process.env.AGENT_GITU_HOME; process.env.AGENT_GITU_HOME = home;
    const server = new GituServer({
      cwd: home,
      port: 0,
      passwordRequired: false,
      llm: { name: 'ctx-test', complete: async () => 'Ok.' },
    });
    try {
      const base = 'http://127.0.0.1:' + await server.start();
      const post = async (route: string, body?: unknown) => {
        const res = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json() };
      };
      const agent = (await post('/api/cowork/agents', {
        name: 'Lyra',
        systemPrompt: 'Security auditor.',
        roles: [{ id: 'sec', name: 'AppSec Lead', responsibilities: 'Audit auth flows and tokens.' }],
        primaryRoleId: 'sec',
        personality: { traits: ['calm', 'thorough'], communicationStyle: 'direct', proactivity: 'proactive' },
      })).data.agent;
      const conv = (await post('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).data.conversation;
      const store = (server as unknown as {
        cowork: () => {
          appendMessage: (convId: string, msg: { role: 'user' | 'agent'; text: string; via: 'web'; agentId?: string; agentName?: string }) => void;
          recordWork: (entry: { conversationId: string; agentId: string; tool: string; ok: boolean; output: string; publicUpdate?: string }) => void;
        };
      }).cowork();
      for (let i = 1; i <= 15; i++) {
        store.appendMessage(conv.id, { role: 'user', text: `Shared question ${i}`, via: 'web' });
      }
      store.recordWork({
        conversationId: conv.id,
        agentId: agent.id,
        tool: 'read_file',
        ok: true,
        publicUpdate: 'Inspected auth middleware',
        output: 'Verified JWT TTL check',
      });

      const ctx = (server as unknown as { voiceContext: (target: { kind: 'cowork'; conversationId: string; agentId: string }) => { instructions: string; state: string; history: Array<{ content: unknown }> } })
        .voiceContext({ kind: 'cowork', conversationId: conv.id, agentId: agent.id });
      expect(ctx.instructions).toContain('AppSec Lead');
      expect(ctx.instructions).toContain('calm, thorough');
      expect(ctx.state).toContain('Inspected auth middleware');
      expect(ctx.history.length).toBe(15);
      expect(String(ctx.history[0]?.content)).toBe('Shared question 1');
    } finally {
      await server.stop();
      if (oldHome === undefined) delete process.env.AGENT_GITU_HOME; else process.env.AGENT_GITU_HOME = oldHome;
      try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows can briefly hold temp handles */ }
    }
  }, 20_000);
});

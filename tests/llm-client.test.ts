import { afterEach, describe, expect, it } from 'vitest';
import {
  OpenAiCompatClient,
  classifyLlmHttpError,
  DASHSCOPE_THINKING_BUDGETS,
  effortStyleFor,
  effortWireValue,
  extractJson,
  findXmlCallStart,
  parseXmlFunctionCall,
  xmlMarkerHoldBack,
  type LlmActivityEvent,
  type LlmMessage,
} from '../src/llm/llm.js';

describe('OpenAiCompatClient retry behavior', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function mockFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): () => number {
    let calls = 0;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      calls++;
      return handler(String(input), init);
    }) as typeof fetch;
    return () => calls;
  }

  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  const client = () => new OpenAiCompatClient({ apiKey: 'sk-x', baseUrl: 'https://example.test/v1', model: 'm' });
  const msg = [{ role: 'user' as const, content: 'hi' }];

  it('keeps user image parts on the wire instead of flattening them to empty text', async () => {
    mockFetch(async (_url, init) => {
      const messages = JSON.parse(String(init?.body)).messages;
      expect(messages[0].content).toEqual([
        { type: 'text', text: 'What is in this screenshot?' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
      ]);
      return jsonResponse({ choices: [{ message: { content: 'A cat.' } }] });
    });
    await client().complete([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is in this screenshot?' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
        ],
      },
    ]);
  });

  it('replays native tool calls and matching results with their IDs and reasoning', async () => {
    mockFetch(async (_url, init) => {
      expect(JSON.parse(String(init?.body)).messages).toEqual([
        { role: 'user', content: 'Read the file.' },
        { role: 'assistant', content: '', reasoning_content: 'Read before editing.', tool_calls: [{ id: 'read-1', type: 'function', function: { name: 'read_file', arguments: '{"path":"notes.txt"}' } }] },
        { role: 'tool', content: 'Saved notes', tool_call_id: 'read-1' },
      ]);
      return jsonResponse({ choices: [{ message: { content: 'Read.' } }] });
    });
    await client().complete([
      { role: 'user', content: 'Read the file.' },
      { role: 'assistant', content: '', reasoningContent: 'Read before editing.', toolCalls: [{ id: 'read-1', name: 'read_file', arguments: { path: 'notes.txt' } }] },
      { role: 'tool', content: 'Saved notes', toolCallId: 'read-1' },
    ], { protocolMode: 'native' });
  });

  it.each(['text', 'native'] as const)('preserves incomplete tool observations as text without orphaned IDs (%s)', async protocolMode => {
    mockFetch(async (_url, init) => {
      const messages = JSON.parse(String(init?.body)).messages;
      expect(messages.every((message: Record<string, unknown>) => message.role !== 'tool' && !message.tool_calls && !message.tool_call_id)).toBe(true);
      expect(JSON.stringify(messages)).toContain('Saved notes');
      expect(messages[0].content).toContain('"name":"read_file"');
      return jsonResponse({ choices: [{ message: { content: 'Continue.' } }] });
    });
    const history: LlmMessage[] = [
      { role: 'assistant', content: '', toolCalls: [{ id: 'read-1', name: 'read_file', arguments: { path: 'notes.txt' } }, { id: 'list-2', name: 'list_files', arguments: {} }] },
      { role: 'tool', content: 'Saved notes', toolCallId: 'read-1' },
    ];
    await client().complete(history, { protocolMode });
  });

  it('requests Gemini thought summaries without overriding the selected effort', async () => {
    mockFetch(async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        reasoning_effort: 'medium', extra_body: { google: { thinking_config: { include_thoughts: true } } },
      });
      return jsonResponse({ choices: [{ message: { content: 'Answer', reasoning: 'Exposed summary' } }] });
    });
    const deltas: string[] = [];
    const gemini = new OpenAiCompatClient({ apiKey: 'test', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.1-pro' });
    await gemini.complete(msg, { effort: 'medium', onReasoningDelta: delta => deltas.push(delta) });
    expect(deltas).toEqual(['Exposed summary']);
  });

  it.each([false, true])('separates reasoning aliases and details from answer deltas (native=%s)', async native => {
    const frames = [
      { reasoning_content: 'First ' },
      { reasoning: 'check ' },
      { reasoning: 'duplicate', reasoning_details: [{ type: 'reasoning.summary', summary: 'the request.' }, { type: 'reasoning.encrypted', data: 'opaque-secret' }] },
      { content: 'Hello' },
    ];
    mockFetch(async (_url, init) => {
      expect(JSON.parse(String(init?.body)).reasoning).toEqual({ exclude: false, effort: 'high' });
      return new Response(frames.map(delta => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: [DONE]\n\n');
    });
    const reasoning: string[] = [], answers: string[] = [];
    const router = new OpenAiCompatClient({ apiKey: 'test', baseUrl: 'https://openrouter.ai/api/v1', model: 'test', capabilities: { streamingTools: true } });
    const opts = { effort: 'high' as const, onReasoningDelta: (delta: string) => reasoning.push(delta), ...(native ? {
      protocolMode: 'native' as const, tools: [{ name: 'test', description: 'Test', parameters: { type: 'object' } }],
    } : {}) };
    if (native) await router.completeTurnStream(msg, opts, delta => answers.push(delta));
    else await router.completeStream(msg, opts, delta => answers.push(delta));
    expect(reasoning.join('')).toBe('First check the request.');
    expect(answers).toEqual(['Hello']);
    expect(router.lastReasoning).toBe('First check the request.');
  });

  it('resets reasoning-only partial output before a broken stream falls back', async () => {
    let requests = 0;
    mockFetch(async () => ++requests === 1 ? new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"partial"}}]}\n\n'));
      },
      pull(controller) { controller.error(new Error('disconnected')); },
    })) : jsonResponse({ choices: [{ message: { content: 'Answer', reasoning_content: 'Final' } }] }));
    let reasoning = '';
    const result = await client().completeStream(msg, { onReasoningDelta: delta => { reasoning += delta; }, onStreamReset: () => { reasoning = ''; } }, () => {});
    expect(result).toBe('Answer');
    expect(reasoning).toBe('Final');
  });

  it('retries a transient 429 and succeeds', async () => {
    const calls = mockFetch(async () => {
      if (calls() === 1) {
        return jsonResponse(
          { error: { type: 'FreeUsageLimitError', message: 'Rate limit exceeded. Please try again later.' } },
          429,
        );
      }
      return jsonResponse({ choices: [{ message: { content: 'ok' } }] });
    });
    const out = await client().complete(msg, { retries: 1, retryDelayMs: 1 });
    expect(out).toBe('ok');
    expect(calls()).toBe(2);
  });

  it('gives up after retries and surfaces a friendly rate-limit message', async () => {
    const calls = mockFetch(
      async () =>
        jsonResponse(
          { error: { type: 'FreeUsageLimitError', message: 'Rate limit exceeded. Please try again later.' } },
          429,
        ),
    );
    const err = await client().complete(msg, { retries: 2, retryDelayMs: 1 }).catch((e) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('LLM rate limited (HTTP 429)');
    expect(err.message).toContain('try again later');
    expect(calls()).toBe(3); // initial + 2 retries
  });

  it('does not retry on 4xx client errors', async () => {
    const calls = mockFetch(async () => jsonResponse({ error: { message: 'bad model' } }, 400));
    await expect(client().complete(msg, { retries: 3, retryDelayMs: 1 })).rejects.toThrow(/LLM HTTP 400/);
    expect(calls()).toBe(1);
  });

  it('retries transient 503 in streaming mode', async () => {
    const calls = mockFetch(async () => {
      if (calls() === 1) return jsonResponse({ error: { message: 'upstream down' } }, 503);
      const body =
        'data: ' + JSON.stringify({ choices: [{ delta: { content: 'hi' } }] }) + '\n\ndata: [DONE]\n\n';
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const out = await client().completeStream(msg, { retries: 1, retryDelayMs: 1 }, () => {});
    expect(out).toBe('hi');
    expect(calls()).toBe(2);
  });

  it('does not issue a duplicate completion when a healthy stream yields reasoning-only content', async () => {
    const calls = mockFetch(async () => {
      const body = 'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking...' } }] }) + '\n\ndata: [DONE]\n\n';
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const out = await client().completeStream(msg, {}, () => {});
    expect(out).toBe('');
    expect(calls()).toBe(1);
  });

  it('parses the final event when the stream ends without a trailing newline', async () => {
    mockFetch(async () => {
      const body =
        'data: ' +
        JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking...' } }] }) +
        '\n\n' +
        'data: ' +
        JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] }) +
        '\n\n' +
        // Some proxies close the connection right after the last data line,
        // with no blank-line terminator. Its bytes are still part of the reply.
        'data: ' +
        JSON.stringify({ choices: [{ delta: { content: ' world' } }] });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const out = await client().completeStream(msg, {}, () => {});
    expect(out).toBe('Hello world');
  });

  it('falls back to a single completion only when the stream is broken or unsupported', async () => {
    const calls = mockFetch(async () => {
      if (calls() === 1) return new Response('not an sse stream at all', { status: 200, headers: { 'content-type': 'text/html' } });
      return jsonResponse({ choices: [{ message: { content: 'plain json' } }] });
    });
    const out = await client().completeStream(msg, {}, () => {});
    expect(out).toBe('plain json');
    expect(calls()).toBe(2);
  });

  it('does not hide a second HTTP request when a coordinated stream is unsupported', async () => {
    const calls = mockFetch(async () => new Response('not an sse stream at all', { status: 200, headers: { 'content-type': 'text/html' } }));
    const err = await client().completeStream(msg, { logicalRequestId: 'task:main:1' }, () => {}).catch((e) => e as Error);
    expect(err.message).toContain('streaming response was incomplete or unsupported');
    expect(calls()).toBe(1);
  });

  it('does not retry internally by default; the shared coordinator owns retries', async () => {
    const calls = mockFetch(async () => {
      if (calls() === 1) return jsonResponse({ error: { message: 'busy' } }, 429);
      return jsonResponse({ choices: [{ message: { content: 'recovered' } }] });
    });
    await expect(client().complete(msg)).rejects.toThrow(/rate limited/);
    expect(calls()).toBe(1);
  });

  it('surfaces a clear message when the account has no credits', async () => {
    const calls = mockFetch(
      async () =>
        jsonResponse(
          { error: { type: 'CreditsError', message: 'Insufficient balance. Manage your billing here: https://opencode.ai' } },
          401,
        ),
    );
    const err = await client().complete(msg, { retries: 0 }).catch((e) => e as Error);
    expect(err.message).toContain('no credits');
    expect(err.message).toContain('paid model');
    expect(calls()).toBe(1);
  });

  it('surfaces a clear message when the plan cannot access the model', async () => {
    const calls = mockFetch(
      async () =>
        jsonResponse(
          { error: { type: 'AccessError', message: 'Access to model denied. Please make sure you are eligible for using the model.' } },
          403,
        ),
    );
    const err = await client().complete(msg, { retries: 0 }).catch((e) => e as Error);
    expect(err.message).toContain('model not available to you');
    expect(err.message).toContain('free');
    expect(calls()).toBe(1);
  });

  it('surfaces a clear message when the upstream endpoint is unavailable', async () => {
    const calls = mockFetch(
      async () =>
        jsonResponse(
          { error: { type: 'server_error', message: 'Upstream request failed: Endpoint is unavailable.' } },
          503,
        ),
    );
    const err = await client().complete(msg, { retries: 0 }).catch((e) => e as Error);
    expect(err.message).toContain('upstream unavailable');
    expect(err.message).toContain('try again later');
    expect(calls()).toBe(1);
  });

  it('normalizes native function calls into one discriminated tool-call turn', async () => {
    let requestBody: Record<string, unknown> | undefined;
    mockFetch(async (_url, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        id: 'req-native',
        choices: [
          {
            message: {
              content: 'I will inspect the files.',
              tool_calls: [{ id: 'call-1', function: { name: 'agent_gitu_action', arguments: '{"action":{"type":"show_plan"}}' } }],
            },
          },
        ],
      });
    });
    const turn = await client().completeTurn(msg, {
      protocolMode: 'native',
      tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
      toolChoice: 'required',
    });
    expect(requestBody).toMatchObject({ tool_choice: 'required' });
    expect(requestBody?.['tools']).toEqual([
      { type: 'function', function: { name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } } },
    ]);
    expect(turn).toEqual({
      kind: 'tool_calls',
      calls: [{ id: 'call-1', name: 'agent_gitu_action', arguments: { action: { type: 'show_plan' } } }],
      preamble: 'I will inspect the files.',
      metadata: { providerRequestId: 'req-native', reasoning: undefined, usage: undefined, logicalRequestId: undefined },
    });
  });

  it('classifies unsupported tool schemas separately from malformed model output', () => {
    const error = classifyLlmHttpError(400, JSON.stringify({ error: { message: 'tools are not supported for this model' } }));
    expect(error.details.kind).toBe('tool_protocol_incompatible');
  });

  it('classifies a missing-reasoning-echo 400 as a protocol error, NOT tool incompatibility', () => {
    const error = classifyLlmHttpError(
      400,
      JSON.stringify({ error: { message: "Invalid 'reasoning_content': reasoning content must be passed back for tool-call turns" } }),
    );
    expect(error.details.kind).toBe('protocol_error');
    expect(error.message).toContain('thinking/tool state');
  });

  it('echoes the assistant reasoning trace but never replays tool calls without tool results', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;
      const deepseek = new OpenAiCompatClient({ apiKey: 'ds-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' });
      const messages = [
        { role: 'user' as const, content: 'read the source' },
        {
          role: 'assistant' as const,
          content: 'I will inspect the files.',
          reasoningContent: 'First I need file.txt.',
        },
      ];
      await expect(deepseek.completeTurn(messages, { retries: 0 })).resolves.toMatchObject({ kind: 'text' });
      const wireMessages = requestBody?.['messages'] as Record<string, unknown>[];
      expect(wireMessages).toEqual([
        { role: 'user', content: 'read the source' },
        {
          role: 'assistant',
          content: 'I will inspect the files.',
          reasoning_content: 'First I need file.txt.',
        },
      ]);
      expect(JSON.stringify(wireMessages)).not.toContain('tool_calls');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('softens tool_choice "required" to "auto" for DeepSeek thinking requests', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;
      const deepseek = new OpenAiCompatClient({ apiKey: 'ds-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' });
      await deepseek.completeTurn([{ role: 'user', content: 'hi' }], {
        protocolMode: 'native',
        tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
        toolChoice: 'required',
        effort: 'high',
        retries: 0,
      });
      expect(requestBody).toMatchObject({ tool_choice: 'auto', thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('normalizes a DeepSeek-style tool-call turn with its reasoning trace', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        return new Response(
          JSON.stringify({
            id: 'req-ds',
            usage: { prompt_tokens: 40, completion_tokens: 12 },
            choices: [
              {
                message: {
                  content: '',
                  reasoning_content: 'The user wants the weather; I must call the tool first.',
                  tool_calls: [{ id: 'call_ab1', function: { name: 'agent_gitu_action', arguments: '{"action":{"type":"tool_call","tool":"read_file","params":{"path":"src/App.tsx"}}}' } }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch;
      const deepseek = new OpenAiCompatClient({ apiKey: 'ds-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-flash' });
      const turn = await deepseek.completeTurn([{ role: 'user', content: 'hi' }], {
        protocolMode: 'native',
        tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
        toolChoice: 'required',
        retries: 0,
      });
      expect(turn.kind).toBe('tool_calls');
      expect(deepseek.lastReasoning).toContain('must call the tool first');
      if (turn.kind === 'tool_calls') {
        expect(turn.calls[0]).toEqual({
          id: 'call_ab1',
          name: 'agent_gitu_action',
          arguments: { action: { type: 'tool_call', tool: 'read_file', params: { path: 'src/App.tsx' } } },
        });
      }
      expect(turn.metadata.reasoning).toContain('must call the tool first');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('emits onActivity reasoning and content events during streaming', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        const body =
          'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking step 1' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking step 2' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { content: ' world' } }] }) + '\n\n' +
          'data: [DONE]\n\n';
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch;

      const activities: LlmActivityEvent[] = [];
      const client = new OpenAiCompatClient({ apiKey: 'sk-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro' });
      const out = await client.completeStream(
        [{ role: 'user', content: 'hi' }],
        { onActivity: (act) => activities.push(act) },
        () => {},
      );
      expect(out).toBe('Hello world');
      expect(activities).toEqual([
        // The reasoning events CARRY the trace: a UI that only learns "thinking
        // started" cannot show the user anything, which is why it was invisible.
        { type: 'reasoning', text: 'thinking step 1' },
        { type: 'reasoning', text: 'thinking step 1thinking step 2' },
        { type: 'content' },
        { type: 'content' },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('emits onActivity reasoning when starting completeTurn', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ choices: [{ message: { content: 'done' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;

      const activities: LlmActivityEvent[] = [];
      const client = new OpenAiCompatClient({ apiKey: 'sk-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro' });
      await client.completeTurn([{ role: 'user', content: 'hi' }], {
        onActivity: (act) => activities.push(act),
      });
      expect(activities).toEqual([{ type: 'reasoning' }]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('streams native tool calls with reasoning, chunked arguments, and preamble', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        const body =
          'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'Deciding to run tool' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Calling ' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { content: 'the tool now.' } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'agent_gitu_action', arguments: '{"action":' } }] } }] }) + '\n\n' +
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"type":"show_plan"}}' } }] } }] }) + '\n\n' +
          'data: [DONE]';
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch;

      const activities: LlmActivityEvent[] = [];
      const deltas: string[] = [];
      const client = new OpenAiCompatClient({
        apiKey: 'sk-x',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        capabilities: { streamingTools: true },
      });

      const turn = await client.completeTurnStream(
        [{ role: 'user', content: 'show me plan' }],
        {
          protocolMode: 'native',
          tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
          toolChoice: 'required',
          onActivity: (act) => activities.push(act),
        },
        (delta) => deltas.push(delta),
      );

      expect(turn.kind).toBe('tool_calls');
      if (turn.kind === 'tool_calls') {
        expect(turn.calls).toEqual([
          { id: 'call_1', name: 'agent_gitu_action', arguments: { action: { type: 'show_plan' } } },
        ]);
        expect(turn.preamble).toBe('Calling the tool now.');
        expect(turn.metadata.reasoning).toBe('Deciding to run tool');
      }
      expect(deltas.join('')).toBe('Calling the tool now.');
      expect(activities).toEqual([
        { type: 'reasoning', text: 'Deciding to run tool' },
        { type: 'content' },
        { type: 'content' },
        { type: 'tool' },
        { type: 'tool' },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('falls back to non-streaming completeTurn when streamingTools capability is disabled', async () => {
    let calledStreaming = false;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body['stream']) calledStreaming = true;
        return new Response(JSON.stringify({
          choices: [{ message: { tool_calls: [{ id: 'call_2', function: { name: 'agent_gitu_action', arguments: '{"action":{"type":"run"}}' } }] } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as typeof fetch;

      const client = new OpenAiCompatClient({
        apiKey: 'sk-x',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-v4-pro',
        capabilities: { streamingTools: false },
      });

      const turn = await client.completeTurnStream(
        [{ role: 'user', content: 'act' }],
        {
          protocolMode: 'native',
          tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
          toolChoice: 'required',
        },
        () => {},
      );

      expect(calledStreaming).toBe(false);
      expect(turn.kind).toBe('tool_calls');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles tool arguments split across many small chunks and missing trailing newline', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        const chunks = [
          'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'step 1' } }] }) + '\n\n',
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_99', function: { name: 'agent_gitu_action', arguments: '{' } }] } }] }) + '\n\n',
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"action":' } }] } }] }) + '\n\n',
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"type":' } }] } }] }) + '\n\n',
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"run_command",' } }] } }] }) + '\n\n',
          'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"command":"git status"}}' } }] } }] }) + '\n\n',
          // Trailing line without trailing newline
          'data: [DONE]',
        ];
        const stream = new ReadableStream({
          start(controller) {
            for (const chunk of chunks) {
              controller.enqueue(new TextEncoder().encode(chunk));
            }
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch;

      const client = new OpenAiCompatClient({
        apiKey: 'sk-x',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        capabilities: { streamingTools: true },
      });

      const turn = await client.completeTurnStream(
        [{ role: 'user', content: 'run git status' }],
        {
          protocolMode: 'native',
          tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
          toolChoice: 'required',
        },
        () => {},
      );

      expect(turn.kind).toBe('tool_calls');
      if (turn.kind === 'tool_calls') {
        expect(turn.calls).toEqual([
          { id: 'call_99', name: 'agent_gitu_action', arguments: { action: { type: 'run_command', command: 'git status' } } },
        ]);
        expect(turn.metadata.reasoning).toBe('step 1');
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles multi-byte UTF-8 split across SSE byte chunks in streamed tool calls', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        const fullPayload =
          'data: ' +
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_utf8',
                      function: { name: 'agent_gitu_action', arguments: JSON.stringify({ action: { type: 'say', text: 'hello 🌟 world' } }) },
                    },
                  ],
                },
              },
            ],
          }) +
          '\n\ndata: [DONE]\n\n';

        const encoded = new TextEncoder().encode(fullPayload);
        const mid = Math.floor(encoded.length / 2);
        const chunk1 = encoded.slice(0, mid);
        const chunk2 = encoded.slice(mid);

        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(chunk1);
            controller.enqueue(chunk2);
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch;

      const client = new OpenAiCompatClient({
        apiKey: 'sk-x',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        capabilities: { streamingTools: true },
      });

      const turn = await client.completeTurnStream(
        [{ role: 'user', content: 'say star' }],
        {
          protocolMode: 'native',
          tools: [{ name: 'agent_gitu_action', description: 'submit an action', parameters: { type: 'object' } }],
          toolChoice: 'required',
        },
        () => {},
      );

      expect(turn.kind).toBe('tool_calls');
      if (turn.kind === 'tool_calls') {
        expect(turn.calls[0]?.arguments).toEqual({
          action: { type: 'say', text: 'hello 🌟 world' },
        });
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('effort semantics', () => {
  it('detects the DashScope effort style from the base URL', () => {
    expect(effortStyleFor('https://dashscope-intl.aliyuncs.com/compatible-mode/v1')).toBe('dashscope');
    expect(effortStyleFor('https://api.deepseek.com')).toBe('deepseek');
    expect(effortStyleFor('https://api.openai.com/v1')).toBe('openai');
  });

  it('keeps max distinct on DashScope via thinking budgets', () => {
    expect(DASHSCOPE_THINKING_BUDGETS['max']).toBeGreaterThan(DASHSCOPE_THINKING_BUDGETS['high']);
    expect(DASHSCOPE_THINKING_BUDGETS['high']).toBeGreaterThan(DASHSCOPE_THINKING_BUDGETS['medium']);
    expect(DASHSCOPE_THINKING_BUDGETS['medium']).toBeGreaterThan(DASHSCOPE_THINKING_BUDGETS['low']);
    expect(effortWireValue('max', 'dashscope')).toBe('max');
  });

  it('collapses max to high for generic OpenAI-compatible endpoints', () => {
    expect(effortWireValue('max', 'openai')).toBe('high');
    expect(effortWireValue('low', 'openai')).toBe('low');
    expect(effortWireValue('high', 'openai')).toBe('high');
  });

  it('preserves DeepSeek max effort and maps its compatibility medium level', () => {
    expect(effortWireValue('low', 'deepseek')).toBe('low');
    expect(effortWireValue('medium', 'deepseek')).toBe('high');
    expect(effortWireValue('max', 'deepseek')).toBe('max');
  });

  it('sends DeepSeek thinking controls with its native effort value', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;
      const deepseek = new OpenAiCompatClient({ apiKey: 'ds-x', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro' });
      await expect(deepseek.complete([{ role: 'user', content: 'hi' }], { effort: 'max', retries: 0 })).resolves.toBe('ok');
      expect(requestBody).toMatchObject({ reasoning_effort: 'max', thinking: { type: 'enabled' } });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('caps max effort at high for routed models instead of forwarding an unsupported value', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;
      const routed = new OpenAiCompatClient({ apiKey: 'pk-x', baseUrl: 'https://pikrouter.pikpam.com/v1', model: 'routed-model' });
      await expect(routed.complete([{ role: 'user', content: 'hi' }], { effort: 'max', retries: 0 })).resolves.toBe('ok');
      // PikRouter fronts arbitrary upstreams: high is the highest universal value.
      expect(requestBody).toMatchObject({ reasoning_effort: 'high', thinking: { type: 'enabled' } });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('extractJson', () => {
  it('extracts a JSON object embedded in prose', () => {
    expect(extractJson('I will now act.\n{"action":{"type":"complete","summary":"done"}}')).toEqual({
      action: { type: 'complete', summary: 'done' },
    });
  });
  it('extracts a fenced json block', () => {
    expect(extractJson('```\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('returns undefined when there is no JSON', () => {
    expect(extractJson('just plain text')).toBeUndefined();
  });
});

describe('parseXmlFunctionCall', () => {
  it('parses a dots_function_call block with a JSON-array parameter', () => {
    const text =
      'I will start by setting the acceptance criteria.\n' +
      '<dots_function_call>\n<invoke name="set_criteria">\n<parameter name="criteria">\n' +
      '["hello.ts exists", "tests pass"]\n</parameter>\n</invoke>\n</dots_function_call>';
    const out = parseXmlFunctionCall(text);
    expect(out).toEqual({ type: 'set_criteria', criteria: ['hello.ts exists', 'tests pass'] });
  });
  it('parses DeepSeek |DSML| tool_calls markup (streamed as text)', () => {
    const text =
      'Let me read that file.\n<|DSML|tool_calls>\n<|DSML|invoke name="read_file">\n' +
      '<|DSML|parameter name="path" string="true">src/index.ts</|DSML|parameter>\n' +
      '</|DSML|invoke>\n</|DSML|tool_calls>';
    const out = parseXmlFunctionCall(text);
    expect(out).toEqual({ type: 'read_file', path: 'src/index.ts' });
  });
  it('parses |DSML| markup without the tool_calls wrapper', () => {
    const text =
      '<|DSML|invoke name="run_command">\n' +
      '<|DSML|parameter name="command">npm test</|DSML|parameter>\n' +
      '</|DSML|invoke>';
    const out = parseXmlFunctionCall(text);
    expect(out).toEqual({ type: 'run_command', command: 'npm test' });
  });
  it('finds the DSML call start so prose is not streamed with the markup', () => {
    const text = 'Checking now.\n<|DSML|tool_calls>\n<|DSML|invoke name="x">';
    expect(findXmlCallStart(text)).toBe('Checking now.\n'.length);
  });
  it('holds back a partial DSML marker during streaming', () => {
    expect(xmlMarkerHoldBack('waiting <|DSM')).toBe('<|DSM'.length);
    expect(xmlMarkerHoldBack('waiting <|DSML|invo')).toBe('<|DSML|invo'.length);
    expect(xmlMarkerHoldBack('plain prose')).toBe(0);
  });
  it('parses a tool call with object params (dots format)', () => {
    const text =
      '<dots_function_call>\n<invoke name="write_file">\n<parameter name="path">src/a.ts</parameter>\n' +
      '<parameter name="content">export const a = 1;</parameter>\n</invoke>\n</dots_function_call>';
    const out = parseXmlFunctionCall(text);
    expect(out).toEqual({ type: 'write_file', path: 'src/a.ts', content: 'export const a = 1;' });
  });
  it('parses a generic <function_call> variant', () => {
    const text = '<function_call name="run_command"><parameter name="command">node --version</parameter></function_call>';
    expect(parseXmlFunctionCall(text)).toEqual({ type: 'run_command', command: 'node --version' });
  });
  it('returns undefined when no invoke is present', () => {
    expect(parseXmlFunctionCall('just thinking out loud')).toBeUndefined();
  });
});

describe('findXmlCallStart', () => {
  it('locates the first marker', () => {
    const text = 'prose <dots_function_call>...';
    expect(findXmlCallStart(text)).toBe(6);
  });
  it('returns -1 when no marker is present', () => {
    expect(findXmlCallStart('no markers here')).toBe(-1);
  });
});

describe('xmlMarkerHoldBack', () => {
  it('holds back a partial marker at the tail', () => {
    expect(xmlMarkerHoldBack('thinking <dots_func')).toBe(10); // length of '<dots_func'
  });
  it('returns 0 when the tail cannot start a marker', () => {
    expect(xmlMarkerHoldBack('plain text ')).toBe(0);
  });
});

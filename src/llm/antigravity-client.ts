/**
 * LLM client backed by the official Google Antigravity CLI (`agy`).
 */
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LlmError, type LlmClient, type LlmDeltaHandler, type LlmMessage, type LlmOptions, type LlmUsage } from './llm.js';
import type { NativeTaskRuntime } from './native-task.js';
import { ensureAntigravityServerWarm, getAntigravityDeps } from './antigravity-subscription.js';
import { subscriptionUserTurn } from './pi-subscription-client.js';

const AGY_DIRECT_ARG_MAX_CHARS = 6_000;

function contentText(content: LlmMessage['content']): string {
  if (typeof content === 'string') return content;
  return content.map((part) => (part.type === 'text' ? part.text : '')).filter(Boolean).join('\n');
}

function asRec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function extractAgyUsage(raw: unknown): LlmUsage | undefined {
  const u = asRec(raw);
  if (!u) return undefined;
  const inputTokens = Number(u['input_tokens'] ?? u['inputTokens'] ?? 0) || 0;
  const outputTokens = Number(u['output_tokens'] ?? u['outputTokens'] ?? 0) || 0;
  const cachedTokens = Number(u['cache_read_tokens'] ?? u['cached_tokens'] ?? u['cachedTokens'] ?? 0) || 0;
  if (inputTokens <= 0 && outputTokens <= 0) return undefined;
  return { inputTokens, outputTokens, cachedTokens };
}

function summarizeAgyToolStatus(toolName: string, toolInfo?: Record<string, unknown>): string {
  const name = toolName.trim().toLowerCase();
  const params = asRec(toolInfo?.['parameters']);
  const rawTarget =
    (typeof params?.['Path'] === 'string' && params['Path']) ||
    (typeof params?.['path'] === 'string' && params['path']) ||
    (typeof params?.['CommandLine'] === 'string' && params['CommandLine']) ||
    (typeof params?.['command'] === 'string' && params['command']) ||
    (typeof params?.['query'] === 'string' && params['query']) ||
    '';
  const clean = rawTarget.replace(/\s+/g, ' ').trim();
  const clip = (v: string, max: number) => (v.length > max ? `${v.slice(0, max - 1)}…` : v);
  const leaf = (p: string) => clip(p.split(/[\\/]/).pop() || p, 36);
  if (/read|view/.test(name)) return clean ? `Reading ${leaf(clean)}…` : 'Reading files…';
  if (/write|edit|patch|replace/.test(name)) return clean ? `Editing ${leaf(clean)}…` : 'Editing files…';
  if (/command|shell|exec|bash/.test(name)) return clean ? `Running ${clip(clean, 44)}…` : 'Running command…';
  if (/search|grep|find|glob/.test(name)) return clean ? `Searching ${clip(clean, 40)}…` : 'Searching…';
  if (/brows|fetch|web/.test(name)) return 'Browsing…';
  return name ? `Running ${name}…` : 'Working…';
}

function classifyAgyError(detail: string): LlmError {
  const msg = detail.trim() || 'Antigravity CLI request failed.';
  if (/authentication required|not signed in|agy login|unauthorized|\b401\b/i.test(msg)) {
    return new LlmError('Sign in to Google Antigravity (agy login) in Settings → Providers to use your subscription.', {
      kind: 'auth',
    });
  }
  if (/quota|usage limit|exhausted|credits|upgrade|plan/i.test(msg)) {
    return new LlmError(msg, { kind: 'quota_exhausted' });
  }
  if (/rate limit|too many requests|\b429\b/i.test(msg)) {
    return new LlmError(msg, { kind: 'rate_limit_temporary', status: 429 });
  }
  if (/billing|payment required|\b402\b/i.test(msg)) {
    return new LlmError(msg, { kind: 'billing', status: 402 });
  }
  if (/context length|token limit|prompt.*too (?:long|large)/i.test(msg)) {
    return new LlmError(msg, { kind: 'prompt_too_large' });
  }
  return new LlmError(msg, { kind: 'provider_unavailable' });
}

function parseAgyEnvelope(stdout: string): { text: string; error?: string; usage?: LlmUsage } {
  const trimmed = stdout.trim();
  if (!trimmed) return { text: '' };
  try {
    const parsed = asRec(JSON.parse(trimmed));
    if (parsed) {
      const resultObj = asRec(parsed['result']) ?? parsed;
      const usage = extractAgyUsage(resultObj['usage']);
      const status = typeof resultObj['status'] === 'string' ? resultObj['status'].toUpperCase() : '';
      const errStr = typeof resultObj['error'] === 'string' && resultObj['error'].trim() ? resultObj['error'].trim() : undefined;
      for (const key of ['response', 'text', 'output', 'content', 'result', 'message']) {
        if (typeof resultObj[key] === 'string' && resultObj[key]) {
          return { text: resultObj[key] as string, ...(errStr ? { error: errStr } : {}), ...(usage ? { usage } : {}) };
        }
      }
      if (status === 'ERROR' || errStr) {
        return { text: '', error: errStr || 'Antigravity CLI returned an error.', ...(usage ? { usage } : {}) };
      }
    }
  } catch {
    // Handle NDJSON / JSONL streaming lines emitted by `agy --output-format stream-json`.
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const deltas: string[] = [];
    let finalResponse: string | undefined;
    let finalError: string | undefined;
    let finalUsage: LlmUsage | undefined;
    let sawJson = false;
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        const obj = asRec(JSON.parse(line));
        if (!obj) continue;
        sawJson = true;
        // Official agy stream-json: {"event":"result","result":{"status":"SUCCESS","response":"...","usage":{...}}}
        const resObj = asRec(obj['result']);
        if (obj['event'] === 'result' && resObj) {
          const u = extractAgyUsage(resObj['usage']);
          if (u) finalUsage = u;
          if (typeof resObj['error'] === 'string' && resObj['error'].trim()) finalError = resObj['error'].trim();
          if (typeof resObj['response'] === 'string' && resObj['response']) finalResponse = resObj['response'];
          continue;
        }
        // Official agy stream-json: {"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"..."}}
        const step = asRec(obj['step_update']);
        if (obj['event'] === 'step_update' && step) {
          const u = extractAgyUsage(step['usage']);
          if (u) finalUsage = u;
          if (typeof step['text_delta'] === 'string' && step['text_delta']) {
            deltas.push(step['text_delta']);
          }
          continue;
        }
        // Legacy / simplified JSONL shape
        const u = extractAgyUsage(obj['usage']);
        if (u) finalUsage = u;
        if (typeof obj['error'] === 'string' && obj['error'].trim()) finalError = obj['error'].trim();
        for (const key of ['response', 'text', 'output', 'content', 'result', 'message']) {
          if (typeof obj[key] === 'string' && obj[key]) {
            finalResponse = obj[key] as string;
            break;
          }
        }
        const delta =
          typeof obj['delta'] === 'string'
            ? obj['delta']
            : typeof obj['text_delta'] === 'string'
              ? obj['text_delta']
              : undefined;
        if (delta) deltas.push(delta);
      } catch {
        /* ignore malformed line */
      }
    }
    if (sawJson) {
      return {
        text: (finalResponse ?? deltas.join('')).trim(),
        ...(finalError ? { error: finalError } : {}),
        ...(finalUsage ? { usage: finalUsage } : {}),
      };
    }
  }
  return { text: trimmed };
}

export class AntigravitySubscriptionClient implements LlmClient {
  readonly name: string;
  readonly rateLimitKey = 'antigravity:subscription:chat';
  nativeTask?: NativeTaskRuntime;
  lastReasoning?: string;

  constructor(private readonly model: string) {
    this.name = `antigravity-subscription:${model}`;
  }

  private async runAgy(
    messages: LlmMessage[],
    opts: LlmOptions = {},
    onStdoutChunk?: (chunk: string) => void,
    streamOutput = false,
  ): Promise<string> {
    this.lastReasoning = undefined;
    if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

    const deps = getAntigravityDeps();
    const binary = deps.findBinary();
    if (!binary) {
      throw new LlmError('Install the Google Antigravity CLI (agy) to use your Antigravity subscription.', {
        kind: 'provider_unavailable',
      });
    }

    await ensureAntigravityServerWarm((status) => {
      opts.onActivity?.({ type: 'status', text: status });
    });
    if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

    const isInternalContextMessage = (m: LlmMessage): boolean => {
      if (m.role === 'system') return true;
      if (m.role !== 'user') return false;
      const t = contentText(m.content).trimStart();
      return (
        t.startsWith('COMPACTED HISTORY') ||
        t.startsWith('TASK SNAPSHOT BEGIN:') ||
        t.startsWith('TASK STATE (') ||
        t.startsWith('SAVED WORK CHECKPOINT')
      );
    };
    const system = messages.filter(isInternalContextMessage).map((message) => contentText(message.content));
    if (opts.json || opts.tools?.length) {
      system.unshift(
        'CRITICAL: You are acting strictly as Agent Gitu\'s reasoning engine. NEVER invoke built-in Antigravity shell/file/browser tools directly. Always respond in plain text with your single Agent Gitu JSON action object so Agent Gitu executes tools inside the user\'s real workspace.',
      );
    }
    if (opts.json) {
      system.push('Reply with a single valid JSON value and nothing else.');
    } else if (opts.tools?.length) {
      const hasActionTool = opts.tools.some((t) => t.name === 'agent_gitu_action');
      if (hasActionTool) {
        system.push(
          'Reply with a single valid JSON action object ({"thought":"...","action":{...}}) following the documented Gitu action protocol.',
        );
      } else {
        const names = opts.tools.map((t) => t.name).join(', ');
        system.push(
          `Available Gitu tools (${names}): to invoke a tool, emit <tool_call>{"name":"<tool>","arguments":{...}}</tool_call>.`,
        );
      }
    }
    const turn = subscriptionUserTurn(messages.filter((m) => !isInternalContextMessage(m)));
    const fullPrompt = system.length ? `${system.join('\n\n')}\n\n${turn.text}` : turn.text;
    const outputFormat = streamOutput ? 'stream-json' : 'json';
    const effortArgs = opts.effort ? ['--effort', opts.effort === 'max' ? 'xhigh' : opts.effort] : [];

    // Use an isolated empty scratch directory so `agy` does not scan or mutate
    // the user's repo behind Gitu's back.
    const scratchDir = path.join(os.tmpdir(), 'gitu-agy-scratch');
    try {
      mkdirSync(scratchDir, { recursive: true });
    } catch {
      /* optional */
    }
    const runCwd = existsSync(scratchDir) ? scratchDir : undefined;

    // On Windows, CLI arguments over ~8KB (`.cmd`) / 32KB (`.exe`) fail with
    // command-line length errors. Use `agy --input-format stream-json --output-format stream-json`
    // over stdin whenever prompts are large so Coding Agent contexts never hit arg limits.
    const useStdinStream = fullPrompt.length > AGY_DIRECT_ARG_MAX_CHARS;

    try {
      let res = useStdinStream
        ? await deps.execAgy(
            binary,
            ['--input-format', 'stream-json', '--output-format', 'stream-json', '--model', this.model, ...effortArgs],
            {
              timeoutMs: 180_000,
              signal: opts.signal,
              ...(runCwd ? { cwd: runCwd } : {}),
              stdin: JSON.stringify({ event: 'user', message: { content: fullPrompt } }) + '\n',
              ...(onStdoutChunk ? { onStdoutChunk } : {}),
            },
          )
        : await deps.execAgy(
            binary,
            ['-p', fullPrompt, '--model', this.model, ...effortArgs, '--output-format', outputFormat],
            {
              timeoutMs: 180_000,
              signal: opts.signal,
              ...(runCwd ? { cwd: runCwd } : {}),
              ...(onStdoutChunk ? { onStdoutChunk } : {}),
            },
          );

      // Graceful fallback if an older agy binary rejects `--effort` or `stream-json`.
      if (
        res.exitCode !== 0 &&
        /unknown|invalid|unsupported.*(?:effort|input-format|output-format|stream-json)/i.test(`${res.stderr}\n${res.stdout}`)
      ) {
        opts.onStreamReset?.();
        res = await deps.execAgy(binary, ['-p', fullPrompt, '--model', this.model, '--output-format', 'json'], {
          timeoutMs: 180_000,
          signal: opts.signal,
          ...(runCwd ? { cwd: runCwd } : {}),
          ...(onStdoutChunk ? { onStdoutChunk } : {}),
        });
      }
      if (opts.signal?.aborted) {
        throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      }
      const parsed = parseAgyEnvelope(res.stdout);
      if (parsed.usage) opts.onUsage?.(parsed.usage);
      if (res.exitCode !== 0 || (parsed.error && !parsed.text)) {
        const detail = parsed.error || (res.stderr || res.stdout).trim() || `Antigravity CLI exited with code ${res.exitCode ?? 'unknown'}.`;
        throw classifyAgyError(detail);
      }
      return parsed.text;
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (opts.signal?.aborted) {
        throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      }
      throw classifyAgyError((error as Error).message || 'Antigravity CLI request failed.');
    }
  }

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    return this.runAgy(messages, opts);
  }

  async completeStream(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string> {
    let buffer = '';
    let streamedText = '';
    const emitLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('{')) return;
      try {
        const obj = asRec(JSON.parse(line));
        if (!obj) return;

        // Official agy stream-json event: `step_update`
        const step = obj['event'] === 'step_update' ? asRec(obj['step_update']) : undefined;
        if (step) {
          const stepType = typeof step['step_type'] === 'string' ? step['step_type'] : '';
          const state = typeof step['state'] === 'string' ? step['state'].toUpperCase() : '';
          if (stepType === 'tool') {
            const toolName = typeof step['tool_name'] === 'string' ? step['tool_name'] : '';
            if (state === 'ACTIVE' && toolName) {
              opts.onActivity?.({ type: 'status', text: summarizeAgyToolStatus(toolName, asRec(step['tool_info'])) });
            } else if (state === 'DONE') {
              opts.onActivity?.({ type: 'status', text: 'Reviewing result…' });
            }
          }
          const stepDelta = typeof step['text_delta'] === 'string' ? step['text_delta'] : '';
          if (stepDelta) {
            streamedText += stepDelta;
            opts.onActivity?.({ type: 'content' });
            onDelta(stepDelta);
          }
          const stepThinking =
            typeof step['thinking_delta'] === 'string'
              ? step['thinking_delta']
              : typeof step['reasoning'] === 'string'
                ? step['reasoning']
                : '';
          if (stepThinking) {
            this.lastReasoning = (this.lastReasoning ?? '') + stepThinking;
            opts.onActivity?.({ type: 'reasoning', text: stepThinking });
            opts.onReasoningDelta?.(stepThinking);
          }
          return;
        }

        // Legacy / direct JSONL event shapes
        const delta =
          typeof obj['delta'] === 'string'
            ? obj['delta']
            : typeof obj['text_delta'] === 'string'
              ? obj['text_delta']
              : undefined;
        const thinking =
          typeof obj['thinking_delta'] === 'string'
            ? obj['thinking_delta']
            : typeof obj['reasoning'] === 'string'
              ? obj['reasoning']
              : undefined;
        if (thinking) {
          this.lastReasoning = (this.lastReasoning ?? '') + thinking;
          opts.onActivity?.({ type: 'reasoning', text: thinking });
          opts.onReasoningDelta?.(thinking);
        }
        if (delta) {
          streamedText += delta;
          opts.onActivity?.({ type: 'content' });
          onDelta(delta);
        }
      } catch {
        /* ignore non-JSONL or partial JSON */
      }
    };

    const text = await this.runAgy(
      messages,
      opts,
      (chunk) => {
        buffer += chunk;
        let idx = buffer.indexOf('\n');
        while (idx >= 0) {
          emitLine(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 1);
          idx = buffer.indexOf('\n');
        }
      },
      true,
    );
    if (buffer.trim()) emitLine(buffer);

    if (text && !streamedText) {
      opts.onActivity?.({ type: 'content' });
      onDelta(text);
    } else if (text.length > streamedText.length && text.startsWith(streamedText)) {
      const tail = text.slice(streamedText.length);
      if (tail) {
        opts.onActivity?.({ type: 'content' });
        onDelta(tail);
      }
    }
    return text;
  }
}

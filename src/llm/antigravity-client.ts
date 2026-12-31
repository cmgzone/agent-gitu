/**
 * LLM client backed by the official Google Antigravity CLI (`agy`).
 */
import { LlmError, type LlmClient, type LlmDeltaHandler, type LlmMessage, type LlmOptions } from './llm.js';
import type { NativeTaskRuntime } from './native-task.js';
import { ensureAntigravityServerWarm, getAntigravityDeps } from './antigravity-subscription.js';
import { subscriptionUserTurn } from './pi-subscription-client.js';

function contentText(content: LlmMessage['content']): string {
  if (typeof content === 'string') return content;
  return content.map((part) => (part.type === 'text' ? part.text : '')).filter(Boolean).join('\n');
}

function extractAgyResponse(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    for (const key of ['response', 'text', 'output', 'content', 'result']) {
      if (typeof parsed[key] === 'string') return parsed[key];
    }
    if (typeof parsed['message'] === 'string') return parsed['message'];
  } catch {
    // Handle NDJSON / JSONL streaming lines emitted by agy.
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const deltas: string[] = [];
    let finalResponse: string | undefined;
    let sawJson = false;
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        const obj = JSON.parse(line) as Record<string, unknown>;
        sawJson = true;
        for (const key of ['response', 'text', 'output', 'content', 'result', 'message']) {
          if (typeof obj[key] === 'string' && obj[key]) {
            finalResponse = obj[key];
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
      return (finalResponse ?? deltas.join('')).trim();
    }
  }
  return trimmed;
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

    try {
      let res = await deps.execAgy(binary, ['-p', fullPrompt, '--model', this.model, '--output-format', outputFormat], {
        timeoutMs: 120_000,
        signal: opts.signal,
        ...(onStdoutChunk ? { onStdoutChunk } : {}),
      });
      if (
        streamOutput &&
        res.exitCode !== 0 &&
        /unknown|invalid|unsupported.*output-format|stream-json/i.test(`${res.stderr}\n${res.stdout}`)
      ) {
        res = await deps.execAgy(binary, ['-p', fullPrompt, '--model', this.model, '--output-format', 'json'], {
          timeoutMs: 120_000,
          signal: opts.signal,
          ...(onStdoutChunk ? { onStdoutChunk } : {}),
        });
      }
      if (opts.signal?.aborted) {
        throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      }
      if (res.exitCode !== 0) {
        const detail = (res.stderr || res.stdout).trim();
        if (/authentication required|not signed in|agy login|unauthorized|401/i.test(detail)) {
          throw new LlmError('Sign in to Google Antigravity (agy login) in Settings → Providers to use your subscription.', {
            kind: 'auth',
          });
        }
        throw new LlmError(detail || `Antigravity CLI exited with code ${res.exitCode ?? 'unknown'}.`, {
          kind: 'provider_unavailable',
        });
      }
      return extractAgyResponse(res.stdout);
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (opts.signal?.aborted) {
        throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });
      }
      throw new LlmError((error as Error).message || 'Antigravity CLI request failed.', {
        kind: 'provider_unavailable',
      });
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
        const obj = JSON.parse(line) as Record<string, unknown>;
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

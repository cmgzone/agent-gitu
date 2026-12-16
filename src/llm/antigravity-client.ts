/**
 * LLM client backed by the official Google Antigravity CLI (`agy`).
 */
import { LlmError, type LlmClient, type LlmDeltaHandler, type LlmMessage, type LlmOptions } from './llm.js';
import type { NativeTaskRuntime } from './native-task.js';
import { getAntigravityDeps } from './antigravity-subscription.js';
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
    // Plain-text fallback when the CLI returns non-JSON output.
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

  async complete(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
    this.lastReasoning = undefined;
    if (opts.signal?.aborted) throw new LlmError('The model request was stopped by the user.', { kind: 'aborted' });

    const deps = getAntigravityDeps();
    const binary = deps.findBinary();
    if (!binary) {
      throw new LlmError('Install the Google Antigravity CLI (agy) to use your Antigravity subscription.', {
        kind: 'provider_unavailable',
      });
    }

    const system = messages.filter((message) => message.role === 'system').map((message) => contentText(message.content));
    if (opts.json) system.push('Reply with a single valid JSON value and nothing else.');
    const turn = subscriptionUserTurn(messages);
    const fullPrompt = system.length ? `${system.join('\n\n')}\n\n${turn.text}` : turn.text;

    try {
      const res = await deps.execAgy(binary, ['-p', fullPrompt, '--model', this.model, '--output-format', 'json'], {
        timeoutMs: 120_000,
        signal: opts.signal,
      });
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

  async completeStream(messages: LlmMessage[], opts: LlmOptions, onDelta: LlmDeltaHandler): Promise<string> {
    const text = await this.complete(messages, opts);
    if (text) {
      opts.onActivity?.({ type: 'content' });
      onDelta(text);
    }
    return text;
  }
}

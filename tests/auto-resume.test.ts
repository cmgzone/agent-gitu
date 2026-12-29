import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GituServer } from '../src/server/server.js';
import { CoworkStore } from '../src/cowork/store.js';
import type { LlmClient } from '../src/llm/llm.js';

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), '{"name":"auto-resume-test"}');
  return dir;
}

describe('crash and reboot automatic task resume', () => {
  it('automatically resumes an in-flight Cowork user message after a crash/restart', async () => {
    const home = tempDir('gitu-resume-cowork-');
    const coworkPath = path.join(home, 'cowork.json');

    // Simulate a process crash right after the user sent a message (status stayed 'sending').
    const preCrash = new CoworkStore(coworkPath);
    const agent = preCrash.saveAgent({ name: 'Scout', systemPrompt: 'Answer concisely.' });
    const conv = preCrash.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const inflight = preCrash.appendMessage(conv.id, { role: 'user', via: 'web', text: 'Finish the comparison report' });
    expect(inflight.status).toBe('sending');

    // Boot a fresh GituServer pointing at the same persisted cowork store.
    const complete = vi.fn(async () => 'Here is the completed comparison report.');
    const llm = { name: 'stub', complete, completeStream: complete } as unknown as LlmClient;
    const server = new GituServer({
      passwordRequired: false,
      cwd: home,
      port: 0,
      llm,
      coworkStorePath: coworkPath,
      coworkCompletionProtocol: 'legacy',
      mailInboxWatching: false,
    });
    try {
      await server.start();
      // Wait for the ~1.5s startup auto-resume timer to fire and complete the turn.
      const store = (server as unknown as { cowork: () => CoworkStore }).cowork();
      await vi.waitFor(
        () => {
          const msgs = store.messages(conv.id);
          expect(msgs.some((m) => m.role === 'agent' && m.text.includes('completed comparison report'))).toBe(true);
        },
        { timeout: 10_000, interval: 100 },
      );
      const updatedUser = store.getMessage(conv.id, inflight.id)!;
      expect(updatedUser.status).toBe('sent');
      expect(updatedUser.attempt).toBe(1);
    } finally {
      await server.stop();
    }
  }, 20_000);

  it('schedules automatic wake for persisted active missions when the server restarts', async () => {
    const home = tempDir('gitu-resume-mission-');
    const coworkPath = path.join(home, 'cowork.json');

    const preCrash = new CoworkStore(coworkPath);
    const agent = preCrash.saveAgent({ name: 'Coordinator', systemPrompt: 'Coordinate missions.' });
    const conv = preCrash.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const mission = preCrash.createMission({
      conversationId: conv.id,
      agentId: agent.id,
      goal: 'Gather market data and summarize findings',
      criteria: ['Collect sources', 'Write summary'],
    });

    const llm = { name: 'stub', complete: async () => 'Continuing mission.', completeStream: async () => 'Continuing mission.' } as unknown as LlmClient;
    const server = new GituServer({
      passwordRequired: false,
      cwd: home,
      port: 0,
      llm,
      coworkStorePath: coworkPath,
      coworkCompletionProtocol: 'legacy',
      mailInboxWatching: false,
    });
    try {
      await server.start();
      const timers = (server as unknown as { missionWakeTimers: Map<string, ReturnType<typeof setTimeout>> }).missionWakeTimers;
      expect(timers.has(mission.id)).toBe(true);
    } finally {
      await server.stop();
    }
  }, 15_000);
});

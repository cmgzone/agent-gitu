import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoworkMemory } from '../src/cowork/memory.js';
import { normalizeQuestionOptions } from '../src/cowork/question-cards.js';
import { runConversationTurn } from '../src/cowork/runner.js';
import { CoworkStore } from '../src/cowork/store.js';
import { ScriptedMockLlm, type LlmClient } from '../src/llm/llm.js';
import { GituServer } from '../src/server/server.js';
import type { ToolContext } from '../src/tools/tools.js';

const roots: string[] = [];
const servers: GituServer[] = [];
const previousHome = process.env['AGENT_GITU_HOME'];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    try { await server.stop(); } catch { /* closed */ }
  }
  for (const root of roots.splice(0)) {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ }
  }
  if (previousHome === undefined) delete process.env['AGENT_GITU_HOME'];
  else process.env['AGENT_GITU_HOME'] = previousHome;
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'gitu-question-card-'));
  roots.push(root);
  const store = new CoworkStore(path.join(root, 'cowork.json'));
  const agent = store.saveAgent({ name: 'Agent', systemPrompt: 'Help' });
  const chat = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
  const memory = CoworkMemory.forWorkspace(root);
  return { root, store, agent, chat, memory };
}

describe('Option A cowork questions', () => {
  it('normalizes options, removes markers, puts recommended first, and caps length/count', () => {
    const withRec = normalizeQuestionOptions(['MySQL', ' Postgres (recommended) ', 'mysql', 'SQLite', 'DuckDB', 'ClickHouse', 'Extra']);
    expect(withRec.options).toEqual(['Postgres', 'MySQL', 'SQLite', 'DuckDB', 'ClickHouse']);
    expect(withRec.recommended).toBe('Postgres');

    const plain = normalizeQuestionOptions(['AWS', 'GCP', ' '.padEnd(120, 'x')]);
    expect(plain.options).toEqual(['AWS', 'GCP']);
    expect(plain.recommended).toBeUndefined();
  });

  it('does not auto-create question cards from plain-prose questions in runner replies', async () => {
    const f = fixture();
    const llm = new ScriptedMockLlm([
      () => 'Would you like me to push this?\n<cowork_state>done</cowork_state>',
      () => 'Which region should I use?\n- Europe\n- Africa\n<cowork_state>done</cowork_state>',
    ]);
    for (const prompt of ['Push status?', 'Deploy where?']) {
      const trigger = f.store.appendMessage(f.chat.id, { role: 'user', text: prompt, via: 'web' });
      await runConversationTurn({
        conversation: f.chat,
        trigger,
        history: f.store.messages(f.chat.id),
        deps: {
          agents: [f.agent],
          resolveLlm: () => llm as unknown as LlmClient,
          toolContext: () => ({} as ToolContext),
          memory: f.memory,
          store: f.store,
          requireCompletionState: false,
        },
        append: (m) => f.store.appendMessage(f.chat.id, m),
      });
    }
    expect(f.store.requests(f.chat.id)).toHaveLength(0);
  });

  it('auto-resolves ordinary open question cards when replying in normal chat while keeping handoffs, permissions, and delegated gates open', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'gitu-question-srv-'));
    roots.push(home);
    const workspace = path.join(home, 'Workspace');
    mkdirSync(workspace, { recursive: true });
    process.env['AGENT_GITU_HOME'] = home;
    const server = new GituServer({
      passwordRequired: false,
      cwd: workspace,
      port: 0,
      llm: new ScriptedMockLlm([() => 'Deploying to EU now.']),
      coworkCompletionProtocol: 'legacy',
    });
    servers.push(server);
    const port = await server.start();
    const store = (server as unknown as { cowork: () => CoworkStore }).cowork();
    const agent = store.saveAgent({ name: 'Mae', systemPrompt: 'Help.' });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    const ordinary = store.addRequest({
      conversationId: conv.id,
      agentId: agent.id,
      kind: 'question',
      title: 'Which region?',
      detail: 'Which region?',
      options: ['EU', 'US'],
    });
    const handoff = store.addRequest({
      conversationId: conv.id,
      agentId: agent.id,
      kind: 'question',
      title: 'Your turn on desktop',
      detail: 'Finish sign-in.',
      desktopHandoff: true,
      options: ['Done'],
    });
    const permission = store.addRequest({
      conversationId: conv.id,
      agentId: agent.id,
      kind: 'permission',
      permission: 'shell',
      title: 'Allow shell',
      detail: 'Run tests',
    });
    const delegated = store.addRequest({
      conversationId: conv.id,
      agentId: agent.id,
      kind: 'question',
      delegatedGate: 'plan_review',
      title: 'Review plan',
      detail: 'Check steps',
      options: ['Approve', 'Request changes'],
    });

    const response = await fetch(`http://127.0.0.1:${port}/api/cowork/conversations/${conv.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Use EU please' }),
    });
    expect(response.status).toBe(202);
    expect(store.getRequest(ordinary.id)?.status).toBe('answered');
    expect(store.getRequest(ordinary.id)?.response).toBe('Use EU please');
    expect(store.getRequest(handoff.id)?.status).toBe('open');
    expect(store.getRequest(permission.id)?.status).toBe('open');
    expect(store.getRequest(delegated.id)?.status).toBe('open');
  });
});

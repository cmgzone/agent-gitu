import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GituServer } from '../src/server/server.js';
import { ScriptedMockLlm, type LlmClient } from '../src/llm/llm.js';

async function withServer(
  llm: LlmClient,
  run: (request: (route: string, body?: unknown) => Promise<any>, base: string) => Promise<void>,
): Promise<void> {
  const home = mkdtempSync(path.join(tmpdir(), 'cw-widget-'));
  const previousHome = process.env.AGENT_GITU_HOME;
  process.env.AGENT_GITU_HOME = home;
  const workspace = path.join(home, 'Workspace');
  mkdirSync(workspace, { recursive: true });
  const server = new GituServer({ passwordRequired: false, cwd: workspace, port: 0, coworkCompletionProtocol: 'legacy', llm });
  try {
    const base = `http://127.0.0.1:${await server.start()}`;
    const request = async (route: string, body?: unknown) => {
      const response = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(response.ok).toBe(true);
      return response.json();
    };
    await run(request, base);
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.AGENT_GITU_HOME;
    else process.env.AGENT_GITU_HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  }
}

it('lists every teammate, its direct chat, and idle status for the Android widget', async () => {
  await withServer(new ScriptedMockLlm([() => 'OK']), async (request, base) => {
    const { agent: chief } = await request('/api/cowork/agents', {
      name: 'P.A',
      tagline: 'Personal assistant',
      chiefOfStaff: true,
      avatar: { color: '#F97316', shape: 'orb' },
      systemPrompt: 'Help with personal tasks.',
      useHostComputer: true,
    });
    const { agent: scout } = await request('/api/cowork/agents', { name: 'Scout', tagline: 'Researcher', systemPrompt: 'Research.', useHostComputer: true });
    const { conversations } = await request('/api/cowork/conversations');
    const chiefDm = conversations.find((conv: { kind: string; memberIds: string[] }) => conv.kind === 'dm' && conv.memberIds.length === 1 && conv.memberIds[0] === chief.id);
    const first = await request('/api/mobile/widget');
    expect(first.attentionCount).toBe(0);
    expect(first.workingCount).toBe(0);
    expect(first.agents).toHaveLength(2);
    expect(first.agents[0]).toMatchObject({
      id: chief.id,
      name: 'P.A',
      tagline: 'Personal assistant',
      chiefOfStaff: true,
      avatar: { color: '#f97316', shape: 'orb' },
      conversationId: chiefDm?.id ?? '',
      status: 'idle',
      statusText: '',
    });
    expect(first.agents[1]).toMatchObject({ id: scout.id, name: 'Scout', status: 'idle', statusText: '' });
    expect(typeof first.agents[1].conversationId).toBe('string');
    expect(first.generatedAt).toEqual(expect.any(String));

    // Creating a new direct chat for the same teammate resolves to the newest DM.
    const { conversation } = await request('/api/cowork/conversations', { kind: 'dm', memberIds: [chief.id] });
    const second = await request('/api/mobile/widget');
    expect(second.agents.find((agent: { id: string }) => agent.id === chief.id)).toMatchObject({
      conversationId: conversation.id,
      status: 'idle',
    });

    const raw = await fetch(`${base}/api/mobile/widget`, { headers: { accept: 'application/json' } });
    expect(raw.headers.get('cache-control')).toBe('no-store');
    const wrongMethod = await fetch(`${base}/api/mobile/widget`, { method: 'PUT' });
    expect(wrongMethod.status).toBe(405);
  });
});

it('reports a teammate as working while its task is still running', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const llm: LlmClient = {
    name: 'widget-blocking',
    async complete() {
      return 'Done.';
    },
    async completeStream(_messages, _opts, onDelta) {
      calls += 1;
      if (calls === 1) await gate;
      onDelta('Done.');
      return 'Done.';
    },
  };
  await withServer(llm, async (request) => {
    const { agent } = await request('/api/cowork/agents', { name: 'Forge', systemPrompt: 'Build things.', useHostComputer: true });
    const { conversation } = await request('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] });
    await request(`/api/cowork/conversations/${conversation.id}/messages`, { text: 'Build the feature.' });
    await expect
      .poll(async () => (await request('/api/mobile/widget')).agents.find((item: { id: string }) => item.id === agent.id), { timeout: 10000 })
      .toMatchObject({ status: 'working', conversationId: conversation.id, statusText: 'Working…' });
    expect((await request('/api/mobile/widget')).workingCount).toBe(1);
    release();
    await expect.poll(async () => (await request(`/api/cowork/conversations/${conversation.id}/messages`)).busy, { timeout: 10000 }).toBe(false);
    await expect
      .poll(async () => (await request('/api/mobile/widget')).agents.find((item: { id: string }) => item.id === agent.id), { timeout: 10000 })
      .toMatchObject({ status: 'idle', statusText: '' });
    expect((await request('/api/mobile/widget')).workingCount).toBe(0);
  });
});

it('marks a teammate needing attention when its question is open, ahead of idle teammates', async () => {
  const llm = new ScriptedMockLlm([
    () => '<tool>{"name":"ask_user","params":{"question":"Deploy where?","options":["EU","US"]}}</tool>',
    () => 'I am waiting for your answer.',
    () => 'Finished.',
  ]);
  await withServer(llm, async (request) => {
    const { agent } = await request('/api/cowork/agents', { name: 'Guide', systemPrompt: 'Help deploy.', useHostComputer: true });
    const { agent: idle } = await request('/api/cowork/agents', { name: 'Idle', systemPrompt: 'Wait.', useHostComputer: true });
    const { conversation } = await request('/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] });
    await request(`/api/cowork/conversations/${conversation.id}/messages`, { text: 'Deploy the app.' });
    await expect
      .poll(async () => (await request('/api/mobile/widget')).agents[0], { timeout: 10000 })
      .toMatchObject({
        id: agent.id,
        conversationId: conversation.id,
        status: 'attention',
        statusText: 'Deploy where?',
      });
    await expect.poll(async () => (await request(`/api/cowork/conversations/${conversation.id}/messages`)).busy, { timeout: 10000 }).toBe(false);
    const snapshot = await request('/api/mobile/widget');
    expect(snapshot.attentionCount).toBe(1);
    expect(snapshot.agents.map((item: { id: string }) => item.id)).toEqual([agent.id, idle.id]);
    expect(snapshot.agents[1]).toMatchObject({ id: idle.id, status: 'idle' });
  });
});

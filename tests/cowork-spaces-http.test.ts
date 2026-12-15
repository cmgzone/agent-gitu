import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { HermesServer } from '../src/server/server.js';
import { DEFAULT_SPACE_ID } from '../src/cowork/spaces.js';

// Never read or write the real home directory.
const home = mkdtempSync(path.join(tmpdir(), 'cowork-spaces-http-'));
process.env['AGENT_GITU_HOME'] = home;

interface SpaceSummary {
  id: string;
  name: string;
}

/** Private server internals the space test inspects directly. */
interface SpaceInternals {
  db(): {
    upsertSession(session: { runId: string; goal: string; startedAt: string; status: string }): void;
    listSessions(): { runId: string }[];
  };
  proactivity(): { file: string };
}

describe('spaces over HTTP', () => {
  let server: HermesServer;
  let base = '';

  beforeAll(async () => {
    server = new HermesServer({
      passwordRequired: false,
      cwd: path.join(home, 'Workspace'),
      port: 0,
      llm: new ScriptedMockLlm([() => 'Not needed for this test.']),
      coworkCompletionProtocol: 'legacy',
    });
    base = `http://127.0.0.1:${await server.start()}`;
  });

  afterAll(async () => {
    await server.stop();
    delete process.env['AGENT_GITU_HOME'];
    rmSync(home, { recursive: true, force: true });
  });

  async function json<T>(p: string, init?: RequestInit): Promise<{ status: number; body: T }> {
    const response = await fetch(`${base}${p}`, init);
    return { status: response.status, body: (await response.json()) as T };
  }

  function post<T>(p: string, body: unknown): Promise<{ status: number; body: T }> {
    return json<T>(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  it('creates, switches, renames and deletes spaces with fully isolated teams', async () => {
    const createdAgent = await post<{ agent: { id: string } }>('/api/cowork/agents', {
      name: 'Maya',
      systemPrompt: 'Personal assistant.',
      allowWrites: false,
    });
    expect(createdAgent.status).toBe(200);

    const personal = await json<{ spaces: SpaceSummary[]; activeSpaceId: string }>('/api/spaces');
    expect(personal.status).toBe(200);
    expect(personal.body.activeSpaceId).toBe(DEFAULT_SPACE_ID);
    expect(personal.body.spaces.map((space) => space.name)).toEqual(['Personal']);

    const withSpace = await json<{ space: SpaceSummary; spaces: SpaceSummary[] }>('/api/cowork/agents');
    expect(withSpace.body.space).toMatchObject({ id: DEFAULT_SPACE_ID, name: 'Personal' });
    expect(withSpace.body.spaces).toHaveLength(1);

    // Creating a space switches to it and starts from a blank team.
    const work = await post<{ space: SpaceSummary; activeSpaceId: string }>('/api/spaces', { name: 'Work' });
    expect(work.status).toBe(201);
    expect(work.body.space.name).toBe('Work');
    expect(work.body.activeSpaceId).toBe(work.body.space.id);

    const workAgents = await json<{ agents: unknown[] }>('/api/cowork/agents');
    expect(workAgents.body.agents).toEqual([]);
    const workConversationsEmpty = await json<{ conversations: unknown[] }>('/api/cowork/conversations');
    expect(workConversationsEmpty.body.conversations).toEqual([]);

    const forge = await post<{ agent: { id: string } }>('/api/cowork/agents', {
      name: 'Forge',
      systemPrompt: 'Ship production code.',
      allowWrites: true,
    });
    expect(forge.status).toBe(200);
    const conversation = await post<{ conversation: { id: string } }>('/api/cowork/conversations', {
      kind: 'dm',
      memberIds: [forge.body.agent.id],
    });
    expect(conversation.status).toBe(200);

    // Switching back restores the original team, and the new space keeps its own.
    const back = await post<{ space: SpaceSummary }>('/api/spaces/activate', { id: DEFAULT_SPACE_ID });
    expect(back.status).toBe(200);
    const personalAgents = await json<{ agents: { name: string }[] }>('/api/cowork/agents');
    expect(personalAgents.body.agents.map((agent) => agent.name)).toEqual(['Maya']);

    const renamed = await post<{ space: SpaceSummary; spaces: SpaceSummary[] }>('/api/spaces/rename', {
      id: work.body.space.id,
      name: 'Studio',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.space.name).toBe('Studio');
    expect(renamed.body.spaces.map((space) => space.name)).toEqual(['Personal', 'Studio']);

    const workAgain = await post<{ space: SpaceSummary }>('/api/spaces/activate', { id: work.body.space.id });
    expect(workAgain.status).toBe(200);
    expect(workAgain.body.space.name).toBe('Studio');
    const workAgentsAgain = await json<{ agents: { name: string }[] }>('/api/cowork/agents');
    expect(workAgentsAgain.body.agents.map((agent) => agent.name)).toEqual(['Forge']);
    const workConversations = await json<{ conversations: { id: string }[] }>('/api/cowork/conversations');
    expect(workConversations.body.conversations.map((entry) => entry.id)).toEqual([conversation.body.conversation.id]);

    // Each space really owns a separate document.
    expect(existsSync(path.join(home, 'Cowork', 'cowork.json'))).toBe(true);
    expect(existsSync(path.join(home, 'Cowork', 'spaces', work.body.space.id, 'cowork.json'))).toBe(true);

    const unknown = await post<{ error: string }>('/api/spaces/activate', { id: 'sp-missing' });
    expect(unknown.status).toBe(400);

    // The original space is permanent; a created space can be deleted.
    const refused = await json<{ error: string }>('/api/spaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: DEFAULT_SPACE_ID }),
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/original/i);

    const removed = await json<{ spaces: SpaceSummary[]; activeSpaceId: string }>('/api/spaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: work.body.space.id }),
    });
    expect(removed.status).toBe(200);
    expect(removed.body.activeSpaceId).toBe(DEFAULT_SPACE_ID);
    expect(removed.body.spaces.map((space) => space.name)).toEqual(['Personal']);
    expect(existsSync(path.join(home, 'Cowork', 'spaces', work.body.space.id))).toBe(false);
  });

  it('keeps coding sessions, the proactivity ledger and learning jobs inside their space', async () => {
    const internals = server as unknown as SpaceInternals;
    const work = await post<{ space: SpaceSummary }>('/api/spaces', { name: 'Studio' });
    expect(work.status).toBe(201);
    const workId = work.body.space.id;

    internals.db().upsertSession({
      runId: 'run-studio-only',
      goal: 'Studio space task',
      startedAt: new Date().toISOString(),
      status: 'completed',
    });
    expect(internals.db().listSessions().map((session) => session.runId)).toContain('run-studio-only');
    const studioProactivity = internals.proactivity().file;
    expect(studioProactivity).toContain(path.join('spaces', workId));
    expect(existsSync(path.join(home, 'Workspace', 'spaces', workId, '.hermes', 'cron.json'))).toBe(true);

    await post('/api/spaces/activate', { id: DEFAULT_SPACE_ID });
    expect(internals.db().listSessions().map((session) => session.runId)).not.toContain('run-studio-only');
    expect(internals.proactivity().file).toBe(path.join(home, 'Settings', 'proactivity.json'));
    expect(existsSync(path.join(home, 'Workspace', '.hermes', 'cron.json'))).toBe(true);

    await post('/api/spaces/activate', { id: workId });
    expect(internals.db().listSessions().map((session) => session.runId)).toContain('run-studio-only');
    expect(internals.proactivity().file).toBe(studioProactivity);

    await json('/api/spaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: workId }),
    });
  });

  it('copies chosen teammates into a new space and leaves the originals alone', async () => {
    const personal = await json<{ agents: { id: string; name: string; systemPrompt: string }[] }>('/api/cowork/agents');
    const maya = personal.body.agents.find((agent) => agent.name === 'Maya');
    expect(maya).toBeTruthy();

    const created = await post<{ space: SpaceSummary; copiedAgentIds: string[] }>('/api/spaces', {
      name: 'Copies',
      copyAgentIds: [maya!.id],
    });
    expect(created.status).toBe(201);
    expect(created.body.copiedAgentIds).toHaveLength(1);
    expect(created.body.copiedAgentIds[0]).not.toBe(maya!.id);

    const copied = await json<{ agents: { id: string; name: string; systemPrompt: string }[] }>('/api/cowork/agents');
    expect(copied.body.agents.map((agent) => agent.name)).toEqual(['Maya']);
    expect(copied.body.agents[0]!.id).toBe(created.body.copiedAgentIds[0]);
    expect(copied.body.agents[0]!.systemPrompt).toBe(maya!.systemPrompt);

    // The source space still owns the original teammate.
    await post('/api/spaces/activate', { id: DEFAULT_SPACE_ID });
    const back = await json<{ agents: { id: string }[] }>('/api/cowork/agents');
    expect(back.body.agents.map((agent) => agent.id)).toContain(maya!.id);

    await json('/api/spaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: created.body.space.id }),
    });
  });

  it('refines a draft through the helper and rejects an empty draft', async () => {
    const empty = await post<{ error: string }>('/api/cowork/refine', { text: '   ' });
    expect(empty.status).toBe(400);

    const refined = await post<{ ok: boolean; text: string }>('/api/cowork/refine', {
      text: 'fix the thing',
      kind: 'prompt',
    });
    expect(refined.status).toBe(200);
    expect(refined.body.ok).toBe(true);
    expect(refined.body.text).toBe('Not needed for this test.');
  });

  it('clears delegation and coding notice caches when switching spaces', async () => {
    const internals = server as unknown as SpaceInternals & {
      delegationServices: Map<string, unknown>;
      codingOutcomeNotices: Map<string, string>;
      delegation: () => unknown;
    };
    internals.delegation();
    internals.codingOutcomeNotices.set('run-stale', 'outcome');
    expect(internals.delegationServices.size).toBeGreaterThan(0);

    const work = await post<{ space: SpaceSummary }>('/api/spaces', { name: 'CleanCache' });
    expect(work.status).toBe(201);
    expect(internals.delegationServices.size).toBe(0);
    expect(internals.codingOutcomeNotices.size).toBe(0);

    await post('/api/spaces/activate', { id: DEFAULT_SPACE_ID });
    await json('/api/spaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: work.body.space.id }),
    });
  });
});

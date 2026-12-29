import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ScriptedMockLlm, type LlmClient } from '../src/llm/llm.js';
import { CoworkStore, MAX_ARTIFACT_BYTES, type CoworkConversation, type CoworkMission, type CoworkRequest } from '../src/cowork/store.js';
import type { BudgetAccount } from '../src/coding/budget.js';
import { buildCoworkMessages, runConversationTurn, runMissionSession, type CoworkRunnerDeps } from '../src/cowork/runner.js';
import { parseToolCalls, stripToolMarkers } from '../src/cowork/tools.js';
import { escapeTelegramHtml, recentTelegramChats, sendTelegramMessage, telegramRequestCardText, telegramRequestReplyMarkup, TelegramPoller, type TelegramFetch } from '../src/cowork/telegram.js';
import { discordRequestText, parseDiscordRequestReply } from '../src/cowork/discord.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { McpManager } from '../src/mcp/client.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { SkillStore } from '../src/skills/skills.js';
import { ensureGituHome } from '../src/workspace/home.js';
import { HermesServer } from '../src/server/server.js';
import type { ToolContext } from '../src/tools/tools.js';
import { executeCoworkTool } from '../src/cowork/tools.js';
import { CoworkComputer, type ComputerExec } from '../src/cowork/computer.js';
import type { CoworkDelegation } from '../src/cowork/delegation.js';

// Cowork data must never touch a real user home during tests.
const TEST_HOME = mkdtempSync(path.join(tmpdir(), 'cowork-home-'));
process.env['AGENT_GITU_HOME'] = TEST_HOME;

function realToolContext(): ToolContext {
  const workspace = ensureGituHome().workspace;
  return { guard: ProjectGuard.detect(workspace), cwd: workspace, skills: SkillStore.forProject(workspace) };
}

function tempHome(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), `cowork-${prefix}-`));
}

function makeAgentInput(name: string, extra: Record<string, unknown> = {}) {
  return { name, systemPrompt: `You are ${name}.`, avatar: { color: '#8f80ff', shape: 'cube' }, tagline: `${name} specialist`, ...extra };
}

describe('CoworkStore', () => {
  it('persists agents, conversations and messages across instances', () => {
    const file = path.join(tempHome('store'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('ada', { avatar: { color: '#3fd68f', shape: 'antenna' } }));
    expect(agent.avatar).toEqual({ color: '#3fd68f', shape: 'cube' });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const m1 = store.appendMessage(conv.id, { role: 'user', text: 'hello', via: 'web' });
    const m2 = store.appendMessage(conv.id, { role: 'agent', agentId: agent.id, agentName: 'ada', text: 'hi', via: 'web' });

    const reloaded = new CoworkStore(file);
    expect(reloaded.listAgents().map((a) => a.name)).toEqual(['ada']);
    expect(reloaded.listAgents()[0]!.avatar).toEqual({ color: '#3fd68f', shape: 'cube' });
    expect(reloaded.listConversations()).toHaveLength(1);
    expect(reloaded.messages(conv.id).map((m) => m.seq)).toEqual([m1.seq, m2.seq]);
    expect(m2.seq).toBeGreaterThan(m1.seq);
    expect(reloaded.messages(conv.id, m1.seq)).toHaveLength(1);
  });

  it('stores media far above the old 2 MB ceiling', () => {
    const file = path.join(tempHome('large-artifact'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('media-owner'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    expect(MAX_ARTIFACT_BYTES).toBe(Infinity);
    const bytes = Buffer.alloc(3_000_000, 7);
    const artifact = store.addArtifact({ conversationId: conv.id, name: 'clip.mp4', mime: 'video/mp4', dataBase64: bytes.toString('base64') });
    expect(artifact.size).toBe(3_000_000);
    expect(store.artifactPath(artifact.id)).toBeTruthy();
  });

  it('persists shared artifacts, todos and user decision requests', () => {
    const file = path.join(tempHome('work-state'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('worker', { useHostComputer: true }));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const artifact = store.addArtifact({ conversationId: conv.id, agentId: agent.id, name: '../report.md', mime: 'text/markdown', dataBase64: Buffer.from('# Ready').toString('base64') });
    const todo = store.addTodo({ conversationId: conv.id, agentId: agent.id, text: 'Review report' });
    const request = store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'permission', title: 'Allow host', detail: 'Edit the shared workspace', permission: 'host' });

    const reloaded = new CoworkStore(file);
    expect(reloaded.listAgents()[0]!.useHostComputer).toBe(true);
    expect(reloaded.artifacts(conv.id)[0]!.name).toBe('report.md');
    expect(readFileSync(reloaded.artifactPath(artifact.id)!, 'utf8')).toBe('# Ready');
    expect(reloaded.updateTodo(todo.id, agent.id, { status: 'done' })?.status).toBe('done');
    expect(reloaded.resolveRequest(request.id, 'approved')?.status).toBe('approved');
  });

  it('validates credential requests and stores metadata only, never a secret', () => {
    const file = path.join(tempHome('credential-request'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('cred-agent'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    // A credential request needs a provider hint plus a base URL or an existing connection to re-authorize.
    expect(() => store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'credential', title: 'Need key', detail: 'd', credential: { providerHint: ' ', baseUrl: 'https://api.github.com' } })).toThrow(/provider/i);
    expect(() => store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'credential', title: 'Need key', detail: 'd', credential: { providerHint: 'github' } })).toThrow(/base URL|re-authorize/i);
    expect(() => store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'credential', title: 'Need key', detail: 'd' })).toThrow();

    const request = store.addRequest({
      conversationId: conv.id, agentId: agent.id, kind: 'credential',
      title: 'GitHub API key', detail: 'Needed to call the GitHub API',
      credential: { providerHint: '  github  ', label: 'GitHub', baseUrl: 'https://api.github.com', validationPath: '/user' },
    });
    expect(request.status).toBe('open');
    expect(request.credential).toEqual({ providerHint: 'github', label: 'GitHub', baseUrl: 'https://api.github.com', validationPath: '/user' });
    // Nothing on the request object can hold the secret itself.
    expect(JSON.stringify(request)).not.toContain('ghp_');

    // Re-auth requests carry only the existing connection id.
    const reauth = store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'credential', title: 'Re-auth GitHub', detail: 'The saved token expired', credential: { providerHint: 'github', connectionId: 'github' } });
    expect(reauth.credential).toEqual({ providerHint: 'github', connectionId: 'github' });

    // Other request kinds never carry credential metadata.
    const question = store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'question', title: 'q', detail: 'd', credential: { providerHint: 'github', baseUrl: 'https://api.github.com' } });
    expect(question.credential).toBeUndefined();

    // Metadata survives a reload, still trimmed and capped.
    const reloaded = new CoworkStore(file);
    expect(reloaded.getRequest(request.id)?.credential).toEqual(request.credential);
    expect(reloaded.getRequest(reauth.id)?.status).toBe('open');
  });

  it('sanitizes avatar configs and rejects junk', () => {
    const store = new CoworkStore(path.join(tempHome('avatar'), 'cowork.json'));
    const bad = store.saveAgent(makeAgentInput('junky', { avatar: { color: 'javascript:alert(1)', shape: 'explosion' } }));
    expect(bad.avatar).toEqual({ color: '#8f80ff', shape: 'orb' });
    const partial = store.saveAgent({ name: 'partial', systemPrompt: 'x', avatar: { shape: 'visor' } });
    expect(partial.avatar).toEqual({ color: '#8f80ff', shape: 'cube' });
  });

  it('keeps per-agent memory in the shared MemoryStore, typed and isolated', () => {
    // Same architecture as the main agent: MemoryStore with agent-visibility
    // isolation, typed entries, and a dedupe/lifecycle — not a private format.
    const memory = new CoworkMemory(MemoryStore.forProject(ensureGituHome().workspace), 'agent-gitu-workspace');
    const agent = { name: 'memo-agent' } as never;
    const other = { name: 'other-agent' } as never;
    memory.remember(agent, 'User prefers concise answers');
    memory.remember(agent, 'The API key lives in .env');
    memory.remember(agent, 'User prefers concise answers'); // dedupe bumps confidence
    expect(memory.count(agent)).toBe(2);
    // Isolation: the other agent sees none of these private entries.
    expect(memory.count(other)).toBe(0);
    expect(memory.recall(other)).toContain('memory is empty');
    // Typed, lifecycle-bearing entries in the underlying store.
    const raw = MemoryStore.forProject(ensureGituHome().workspace).query({ limit: 50 }).filter((e) => e.agentId === 'memo-agent');
    expect(raw.length).toBe(2);
    expect(raw.every((e) => e.status === 'verified')).toBe(true);
    expect(raw.every((e) => e.visibility === 'agent')).toBe(true);
    expect(raw.some((e) => e.type === 'preference')).toBe(true);
    // Prompt block shows own memories and hides them from other agents.
    expect(memory.promptBlock(agent)).toContain('concise');
    expect(memory.promptBlock(other)).toBe('');
    // Forgetting archives only matching own entries.
    expect(memory.forget(agent, '.env')).toBe(1);
    expect(memory.count(agent)).toBe(1);
    expect(memory.clear(agent)).toBe(1);
    expect(memory.count(agent)).toBe(0);
  });

  it('saves and reloads the shared user profile', () => {
    const file = path.join(tempHome('profile'), 'cowork.json');
    const store = new CoworkStore(file);
    store.saveUserProfile({ name: 'Ada', about: 'Building a mobile app', preferences: 'Short answers' });
    const reloaded = new CoworkStore(file);
    expect(reloaded.userProfile()).toEqual({ name: 'Ada', about: 'Building a mobile app', preferences: 'Short answers' });
  });

  it('tags folders, scopes threads, and pins sanitized widgets', () => {
    const file = path.join(tempHome('workspace-features'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('curator'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    const folderDir = mkdtempSync(path.join(tmpdir(), 'cowork-folder-'));
    const folder = store.addFolder({ conversationId: conv.id, path: folderDir, label: 'site', agentId: agent.id });
    expect(folder.label).toBe('site');
    expect(store.folders(conv.id)).toHaveLength(1);
    // Tagging the same path twice is idempotent (case-insensitive on Windows).
    expect(store.addFolder({ conversationId: conv.id, path: folderDir }).id).toBe(folder.id);
    expect(store.removeFolder(conv.id, folder.id)).toBe(true);
    expect(store.folders(conv.id)).toHaveLength(0);
    // An empty path must not silently tag the process working directory.
    expect(() => store.addFolder({ conversationId: conv.id, path: '   ' })).toThrow('Folder path is required');
    expect(store.folders(conv.id)).toHaveLength(0);

    const thread = store.addThread({ conversationId: conv.id, title: 'Launch copy', topic: 'Copy only' });
    expect(store.addThread({ conversationId: conv.id, title: 'launch copy' }).id).toBe(thread.id);
    const main = store.appendMessage(conv.id, { role: 'user', text: 'main work', via: 'web' });
    const inThread = store.appendMessage(conv.id, { role: 'user', text: 'thread work', via: 'web', threadId: thread.id });
    expect(main.seq).toBe(1);
    expect(inThread.seq).toBe(2);
    expect(store.messages(conv.id, 0, null).map((m) => m.text)).toEqual(['main work']);
    expect(store.messages(conv.id, 0, thread.id).map((m) => m.text)).toEqual(['thread work']);
    expect(store.messages(conv.id)).toHaveLength(2);
    expect(store.deleteThread(conv.id, thread.id)).toBe(true);
    expect(store.messages(conv.id)).toHaveLength(1);

    const widget = store.saveWidget({ conversationId: conv.id, title: 'Deploy', kind: 'progress', data: { label: 'Files', value: 140 } });
    expect(widget.data).toEqual({ label: 'Files', value: 100 });
    const updated = store.saveWidget({ conversationId: conv.id, title: 'deploy', kind: 'list', data: { items: [{ text: 'Draft', done: true }, { text: '' }, { text: '<b>x</b>' }] } });
    expect(updated.id).toBe(widget.id);
    expect(updated.data).toEqual({ items: [{ text: 'Draft', done: true }, { text: '<b>x</b>', done: false }] });
    expect(store.deleteWidget(widget.id)).toBe(true);

    // Raw HTML-ish text stays inert data; the sidebar renders it escaped.
    const safe = store.saveWidget({ conversationId: conv.id, title: '<img src=x onerror=1>', kind: 'text', data: { text: '<script>alert(1)</script>' } });
    expect(safe.data).toEqual({ text: '<script>alert(1)</script>' });
    const reloaded = new CoworkStore(file);
    expect(reloaded.widgets(conv.id)).toHaveLength(1);
    expect(reloaded.getWidget(safe.id)!.title).toBe('<img src=x onerror=1>');
  });

  it('enforces conversation member rules', () => {
    const store = new CoworkStore(path.join(tempHome('rules'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('solo'));
    expect(() => store.saveConversation({ kind: 'group', memberIds: [agent.id] })).toThrow(/at least two/i);
    expect(() => store.saveConversation({ kind: 'dm', memberIds: ['ghost'] })).toThrow(/at least one/i);
  });

  it('deleting an agent removes DMs and strips it from groups', () => {
    const store = new CoworkStore(path.join(tempHome('delete'), 'cowork.json'));
    const a = store.saveAgent(makeAgentInput('leaver'));
    const b = store.saveAgent(makeAgentInput('stayer'));
    const dm = store.saveConversation({ kind: 'dm', memberIds: [a.id] });
    const group = store.saveConversation({ kind: 'group', memberIds: [a.id, b.id], chiefId: a.id });
    expect(store.deleteAgent(a.id)).toBe(true);
    expect(store.getConversation(dm.id)).toBeUndefined();
    const after = store.getConversation(group.id)!;
    expect(after.memberIds).toEqual([b.id]);
    expect(after.chiefId).toBeUndefined();
  });

  it('preserves the complete stored transcript across later messages', () => {
    const file = path.join(tempHome('cap'), 'cowork.json');
    const seed = new CoworkStore(file);
    const agent = seed.saveAgent(makeAgentInput('cap'));
    const conv = seed.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    // Write an over-long history directly so the test stays fast.
    const history = Array.from({ length: 2_050 }, (_, i) => ({ seq: i + 1, id: `m${i}`, role: 'user', text: `m${i}`, via: 'web', ts: new Date().toISOString() }));
    writeFileSync(file, JSON.stringify({ agents: [], conversations: [conv], messages: { [conv.id]: history } }));
    const store = new CoworkStore(file);
    expect(store.messages(conv.id)).toHaveLength(2_050);
    store.appendMessage(conv.id, { role: 'user', text: 'one more', via: 'web' });
    expect(store.messages(conv.id)).toHaveLength(2_051);
    expect(store.messages(conv.id).at(-1)!.text).toBe('one more');
    void readFileSync;
  });
});

describe('cowork tool parsing', () => {
  it('extracts tool calls and strips markers from prose', () => {
    const reply = 'Let me check. <tool>{"name":"read_file","params":{"path":"src/x.ts"}}</tool> Done thinking.';
    expect(parseToolCalls(reply)).toEqual([{ tool: 'read_file', params: { path: 'src/x.ts' } }]);
    expect(stripToolMarkers(reply)).toBe('Let me check.  Done thinking.');
  });

  it('ignores malformed tool markers', () => {
    expect(parseToolCalls('<tool>{broken}</tool>')).toEqual([]);
    expect(parseToolCalls('no tools here')).toEqual([]);
  });
});

describe('cowork runner', () => {
  const store = new CoworkStore(path.join(tempHome('runner'), 'cowork.json'));

  function depsFor(script: string[], overrides: Partial<CoworkRunnerDeps> = {}): CoworkRunnerDeps {
    let call = 0;
    return {
      agents: store.listAgents(),
      resolveLlm: () => ({ complete: async () => script[Math.min(call++, script.length - 1)] } as never),
      toolContext: () => ({ computerContext: () => '' } as never),
      ...overrides,
    };
  }

  it('runs a direct-message turn with the agent identity', async () => {
    const agent = store.saveAgent(makeAgentInput('dm-agent'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'hello there', via: 'web' });
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor(['Hi! I am dm-agent.']),
      append: (m) => store.appendMessage(conv.id, m),
    });
    expect(result.error).toBeUndefined();
    const last = store.messages(conv.id).at(-1)!;
    expect(last.role).toBe('agent');
    expect(last.agentName).toBe('dm-agent');
    expect(last.text).toContain('Hi!');
  });

  it('executes tool calls then answers, recording what it used', async () => {
    const agent = store.saveAgent(makeAgentInput('tool-user', { allowWrites: false }));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'list files', via: 'web' });
    const script = [
      'Checking… <tool>{"name":"list_files","params":{"path":"."}}</tool>',
      'The workspace has files.',
    ];
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor(script, { toolContext: realToolContext }),
      append: (m) => store.appendMessage(conv.id, m),
    });
    void result;
    const last = store.messages(conv.id).at(-1)!;
    expect(last.text).toContain('workspace has files');
    expect(last.tools).toBeDefined();
    expect(last.tools![0]!.name).toBe('list_files');
    expect(last.tools![0]!.ok).toBe(true);
  });

  it('hands a gitu_task call to the delegation service', async () => {
    const agent = store.saveAgent(makeAgentInput('delegator', { allowWrites: true }));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'fix the failing build', via: 'web' });
    const delegated: Record<string, unknown>[] = [];
    const delegation = {
      run: async (_scope: unknown, params: Record<string, unknown>) => {
        delegated.push(params);
        return { ok: true, output: 'Engineering task completed (session run_1, task task-1).' };
      },
    } as unknown as CoworkDelegation;
    const script = [
      'On it — giving this to an engineer. <tool>{"name":"gitu_task","params":{"goal":"fix the failing build"}}</tool>',
      'The engineer finished; I will verify the changes.',
    ];
    await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor(script, { store, memory: CoworkMemory.forWorkspace(), delegation, toolContext: () => ({ cwd: '.' } as ToolContext) }),
      append: (m) => store.appendMessage(conv.id, m),
    });
    expect(delegated).toEqual([{ goal: 'fix the failing build' }]);
    const last = store.messages(conv.id).at(-1)!;
    expect(last.tools![0]).toEqual({ name: 'gitu_task', ok: true });
  });

  it('chains group turns through @mentions and stops at the budget', async () => {
    const chief = store.saveAgent(makeAgentInput('chief', { chiefOfStaff: true }));
    const writer = store.saveAgent(makeAgentInput('writer'));
    const conv = store.saveConversation({ kind: 'group', memberIds: [chief.id, writer.id], chiefId: chief.id, title: 'room' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: '@chief plan the announcement', via: 'web' });
    const script = ['I will bring in @writer to draft it.', 'Draft ready: "Hello world".', 'Final announcement: Hello world.'];
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor(script),
      append: (m) => store.appendMessage(conv.id, m),
    });
    expect(result.messages.map((m) => m.agentName)).toEqual(['chief', 'writer', 'chief']);
    expect(result.messages[2]!.text).toContain('Final announcement');
    expect(result.messages[1]!.text).toContain('Draft ready');
  });

  it('lets a newly hired group member answer in the same trigger', async () => {
    const chief = store.saveAgent(makeAgentInput('hiring-chief', { chiefOfStaff: true }));
    const other = store.saveAgent(makeAgentInput('existing-member'));
    const conv = store.saveConversation({ kind: 'group', memberIds: [chief.id, other.id], chiefId: chief.id });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: '@hiring-chief hire a scout and ask for a report.', via: 'web' });
    const result = await runConversationTurn({
      conversation: conv, trigger, history: [trigger], append: m => store.appendMessage(conv.id, m),
      deps: depsFor([
        '<tool>{"name":"team_manage","params":{"action":"create","name":"new-scout","instructions":"Research."}}</tool>',
        '@new-scout please report.',
        'Here is my report.',
        'I have reviewed the scout report.',
      ], { store, memory: CoworkMemory.forWorkspace(), toolContext: () => ({ cwd: '.' } as ToolContext) }),
    });
    expect(result.error).toBeUndefined();
    expect(result.messages.map(m => m.agentName)).toEqual(['hiring-chief', 'new-scout', 'hiring-chief']);
    expect(store.getConversation(conv.id)!.memberIds).toContain(store.listAgents().find(a => a.name === 'new-scout')!.id);
  });

  it('moves a chief-created topic and every teammate reply into the same thread', async () => {
    const chief = store.saveAgent(makeAgentInput('topic-chief', { chiefOfStaff: true }));
    const workers = Array.from({ length: 5 }, (_, index) => store.saveAgent(makeAgentInput(`topic-worker-${index}`)));
    const conv = store.saveConversation({ kind: 'group', memberIds: [chief.id, ...workers.map(worker => worker.id)], chiefId: chief.id });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'Prepare a launch update together.', via: 'web' });
    const seen = new Set<string>();
    let chiefCalls = 0;
    const result = await runConversationTurn({
      conversation: conv, trigger, history: [trigger], append: message => store.appendMessage(conv.id, message),
      deps: depsFor([], {
        store, memory: CoworkMemory.forWorkspace(), toolContext: () => ({ cwd: '.' } as ToolContext),
        resolveLlm: member => ({ complete: async (messages: unknown[]) => {
          if (member.id === chief.id) {
            chiefCalls++;
            if (chiefCalls === 1) return '<tool>{"name":"team_manage","params":{"action":"create_thread","title":"Launch update","topic":"Draft and review the launch update"}}</tool>';
            return chiefCalls === 2 ? 'Team, work on the launch update.' : 'Here is the combined launch update.';
          }
          seen.add(member.id);
          expect(JSON.stringify(messages)).toContain('Launch update');
          return `${member.name} contribution.`;
        } } as never),
      }),
    });
    const thread = store.threads(conv.id)[0]!;
    expect(result.error).toBeUndefined();
    expect(store.getConversation(conv.id)!.activeThreadId).toBe(thread.id);
    expect(store.getConversation(conv.id)!.threadActivationSeq).toBe(1);
    expect(seen).toEqual(new Set(workers.map(worker => worker.id)));
    expect(result.messages.every(message => message.threadId === thread.id)).toBe(true);
    expect(store.messages(conv.id).filter(message => message.threadId === thread.id)).toHaveLength(result.messages.length);
  });

  it('triages an unmentioned group message through the chief alone when no teammate is needed', async () => {
    const agent = store.saveAgent(makeAgentInput('solo2'));
    const other = store.saveAgent(makeAgentInput('bystander'));
    const chief = store.saveAgent(makeAgentInput('broadcast-chief', { chiefOfStaff: true }));
    const conv = store.saveConversation({ kind: 'group', memberIds: [agent.id, chief.id, other.id], chiefId: chief.id, title: 'broadcast-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'hello', via: 'web' });
    const seen: Record<string, string> = {};
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor([], {
        resolveLlm: (member) => ({
          complete: async (messages: unknown[]) => {
            seen[member.name] = JSON.stringify(messages);
            if (member.id !== chief.id) throw new Error(`${member.name} should not have run`);
            return 'I can handle this myself.';
          },
        } as never),
      }),
      append: (m) => store.appendMessage(conv.id, m),
    });
    // The chief triages: nobody was summoned, so no worker runs and there is no
    // duplicate synthesis — the triage reply IS the group's answer.
    expect(result.messages.map((m) => m.agentName)).toEqual(['broadcast-chief']);
    expect(result.messages[0]!.text).toBe('I can handle this myself.');
    expect(seen['bystander']).toBeUndefined();
    expect(seen['solo2']).toBeUndefined();
    expect(seen['broadcast-chief']).toContain('TEAM TRIAGE');
    expect(seen['broadcast-chief']).toContain('never the whole team');
  });

  it('answers a large team in waves when the chief summons everyone', async () => {
    const workers = Array.from({ length: 6 }, (_, index) => store.saveAgent(makeAgentInput(`wave-${index}`)));
    const chief = store.saveAgent(makeAgentInput('wave-chief', { chiefOfStaff: true }));
    const conv = store.saveConversation({ kind: 'group', memberIds: [...workers.map((w) => w.id), chief.id], chiefId: chief.id, title: 'wave-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'status?', via: 'web' });
    let activeWorkers = 0;
    let maxActiveWorkers = 0;
    let startedWorkers = 0;
    let chiefCalls = 0;
    let releaseWorkers!: () => void;
    const firstWaveStarted = new Promise<void>((resolve) => { releaseWorkers = resolve; });
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor([], {
        resolveLlm: (member) => ({
          complete: async () => {
            if (member.id === chief.id) {
              chiefCalls += 1;
              return chiefCalls === 1
                ? `${workers.map((w) => `@${w.name}`).join(' ')} please report your status.`
                : 'Combined answer.';
            }
            activeWorkers += 1;
            startedWorkers += 1;
            maxActiveWorkers = Math.max(maxActiveWorkers, activeWorkers);
            if (startedWorkers === 4) releaseWorkers();
            await firstWaveStarted;
            activeWorkers -= 1;
            return `${member.name} view.`;
          },
        } as never),
      }),
      append: (m) => store.appendMessage(conv.id, m),
    });
    expect(maxActiveWorkers).toBe(6);
    expect(startedWorkers).toBe(6);
    const replies = result.messages.map((message) => message.agentName);
    expect(replies[0]).toBe('wave-chief');
    expect(new Set(replies.slice(1, -1))).toEqual(new Set(workers.map((w) => w.name)));
    expect(replies.at(-1)).toBe('wave-chief');
    expect(result.messages.at(-1)!.text).toBe('Combined answer.');
  });

  it('summons only the teammates the chief mentions and closes with a synthesis', async () => {
    const worker = store.saveAgent(makeAgentInput('scope-worker'));
    const other = store.saveAgent(makeAgentInput('scope-other'));
    const chief = store.saveAgent(makeAgentInput('scope-chief', { chiefOfStaff: true }));
    const conv = store.saveConversation({ kind: 'group', memberIds: [worker.id, other.id, chief.id], chiefId: chief.id, title: 'scope-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'summarize the launch status', via: 'web' });
    const seen: Record<string, string[]> = {};
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor([], {
        resolveLlm: (member) => ({
          complete: async (messages: unknown[]) => {
            (seen[member.name] ??= []).push(JSON.stringify(messages));
            if (member.id === chief.id) return seen[member.name]!.length === 1 ? '@scope-worker check the numbers.' : 'Merged answer.';
            return 'Numbers are on track.';
          },
        } as never),
      }),
      append: (m) => store.appendMessage(conv.id, m),
    });
    const names = result.messages.map((m) => m.agentName);
    expect(names).toEqual(['scope-chief', 'scope-worker', 'scope-chief']);
    // The triage note frames the chief's first turn; the unmentioned teammate is
    // never woken, and the chief's synthesis closes the cascade.
    expect(seen['scope-chief']![0]).toContain('TEAM TRIAGE');
    expect(seen['scope-chief']![0]).toContain('smallest set');
    expect(seen['scope-chief']![1]).toContain('Synthesize the team findings');
    expect(seen['scope-other']).toBeUndefined();
  });

  it('keeps mentioned group messages targeted', async () => {
    const agent = store.saveAgent(makeAgentInput('target-one'));
    const other = store.saveAgent(makeAgentInput('target-two'));
    const conv = store.saveConversation({ kind: 'group', memberIds: [agent.id, other.id], title: 'mention-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: '@target-two answer this', via: 'web' });
    const result = await runConversationTurn({ conversation: conv, history: [trigger], trigger, deps: depsFor(['Only me.']), append: (message) => store.appendMessage(conv.id, message) });
    expect(result.messages.map((message) => message.agentName)).toEqual(['target-two']);
  });

  it('does not treat an email address as a teammate mention', async () => {
    const writer = store.saveAgent(makeAgentInput('mail-writer'));
    const chief = store.saveAgent(makeAgentInput('mail-chief', { chiefOfStaff: true }));
    const conv = store.saveConversation({ kind: 'group', memberIds: [writer.id, chief.id], chiefId: chief.id, title: 'email-mention-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: 'Send the invoice to billing@mail-writer.com today.', via: 'web' });
    const seen: string[] = [];
    const result = await runConversationTurn({
      conversation: conv,
      history: store.messages(conv.id),
      trigger,
      deps: depsFor([], {
        resolveLlm: (member) => ({
          complete: async () => {
            seen.push(member.name);
            return member.id === chief.id ? 'I will handle the invoice.' : 'The writer should not have run.';
          },
        } as never),
      }),
      append: (message) => store.appendMessage(conv.id, message),
    });
    expect(result.messages.map((message) => message.agentName)).toEqual(['mail-chief']);
    expect(seen).toEqual(['mail-chief']);
  });

  it('routes a teammate permission card through the Chief of Staff without granting it', async () => {
    const worker = store.saveAgent(makeAgentInput('approval-worker'));
    const chief = store.saveAgent(makeAgentInput('approval-chief', { chiefOfStaff: true }));
    const conv = store.saveConversation({ kind: 'group', memberIds: [worker.id, chief.id], chiefId: chief.id, title: 'approval-routing-test' });
    const trigger = store.appendMessage(conv.id, { role: 'user', text: '@approval-worker update the project', via: 'web' });
    let chiefSawRequest = false;
    const deps: CoworkRunnerDeps = {
      agents: [worker, chief],
      resolveLlm: (member) => ({
        complete: async (messages) => {
          if (member.id === worker.id) {
            return 'I need workspace write access. <tool>{"name":"request_permission","params":{"permission":"writes","reason":"Update the requested project files"}}</tool>';
          }
          const prompt = String(messages[0]?.content ?? '');
          chiefSawRequest = prompt.includes('OPEN TEAM REQUEST CARDS') && prompt.includes('Update the requested project files');
          return 'The worker’s write request is shown as an approval card for you. I have left it open.';
        },
      } as LlmClient),
      toolContext: () => ({ cwd: '.' } as ToolContext),
      store,
      memory: CoworkMemory.forWorkspace(),
      autoLearn: false,
    };
    const result = await runConversationTurn({
      conversation: conv, trigger, history: store.messages(conv.id), deps,
      append: (message) => store.appendMessage(conv.id, message),
    });
    const request = store.requests(conv.id)[0];
    expect(result.error).toBeUndefined();
    expect(result.messages.map((message) => message.agentName)).toEqual(['approval-worker', 'approval-chief']);
    expect(chiefSawRequest).toBe(true);
    expect(request).toMatchObject({ kind: 'permission', agentId: worker.id, permission: 'writes', status: 'open' });
    expect(worker.allowWrites).toBe(false);
  });

  it('builds a system prompt that includes identity, roster and chief role', () => {
    const a = store.saveAgent(makeAgentInput('p-chief'));
    const b = store.saveAgent(makeAgentInput('p-writer'));
    const conv = store.saveConversation({ kind: 'group', memberIds: [a.id, b.id], chiefId: a.id, title: 'p-room' });
    const members = [a, b];
    const messages = buildCoworkMessages(a, conv, members, []);
    const system = messages[0]!.content as string;
    expect(system).toContain('"p-chief"');
    expect(system).toContain('@p-writer');
    expect(system).toContain('CHIEF OF STAFF');
    const writerMessages = buildCoworkMessages(b, conv, members, []);
    expect(writerMessages[0]!.content as string).not.toContain('CHIEF OF STAFF');
    const dmConv = store.saveConversation({ kind: 'dm', memberIds: [b.id] });
    const dmMessages = buildCoworkMessages(b, dmConv, [b], []);
    expect(dmMessages[0]!.content as string).not.toContain('CHIEF OF STAFF');
    expect(dmMessages[0]!.content as string).not.toContain('TEAM DESIGN CONSULTATION');

    const chiefAgent = store.saveAgent(makeAgentInput('p-pa-chief', { chiefOfStaff: true }));
    const chiefDm = store.saveConversation({ kind: 'dm', memberIds: [chiefAgent.id] });
    const chiefDmSystem = buildCoworkMessages(chiefAgent, chiefDm, [chiefAgent], [])[0]!.content as string;
    expect(chiefDmSystem).toContain('TEAM DESIGN CONSULTATION');
    expect(chiefDmSystem).toContain('- team-design:');
  });
});

describe('telegram gateway helpers', () => {
  it('credential request cards point to the secure web form on every transport', () => {
    const request: CoworkRequest = {
      id: 'cr-1', conversationId: 'conv', agentId: 'a1', kind: 'credential',
      title: 'GitHub API key', detail: 'Needed to call the GitHub API', options: [], status: 'open',
      credential: { providerHint: 'github', baseUrl: 'https://api.github.com' },
      createdAt: new Date().toISOString(),
    };
    const tg = telegramRequestCardText(request, 'ada');
    expect(tg).toContain('Credential needed');
    expect(tg).toContain('secure credential form');
    expect(telegramRequestReplyMarkup(request)).toBeUndefined();
    const dc = discordRequestText(request, 'ada');
    expect(dc).toContain('Credential needed');
    expect(dc).toContain('secure credential form');
    // A chat reply can never resolve a credential request on Discord.
    const note = parseDiscordRequestReply('approve', [request], () => ({ ok: true }));
    expect(note).toMatch(/no open approval/i);
  });

  it('formats computer control request cards with handoff guidance on Telegram and Discord', () => {
    const handoffRequest: CoworkRequest = {
      id: 'cr-handoff', conversationId: 'conv', agentId: 'a1', kind: 'question',
      desktopHandoff: true,
      title: 'Your turn on the desktop', detail: 'Please sign in to the site', options: ['Done — continue'], status: 'open',
      createdAt: new Date().toISOString(),
    };
    const tg = telegramRequestCardText(handoffRequest, 'atlas');
    expect(tg).toContain('Computer control needed');
    expect(tg).toContain('Open the computer in the Agent Gitu app');
    const dc = discordRequestText(handoffRequest, 'atlas');
    expect(dc).toContain('Computer control needed');
    expect(dc).toContain('Open the computer in the Agent Gitu web app');
  });

  it('escapes HTML for Telegram', () => {
    expect(escapeTelegramHtml('<b>me & you</b>')).toBe('&lt;b&gt;me &amp; you&lt;/b&gt;');
  });

  it('lists recent chats from getUpdates', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: [
            { update_id: 1, message: { message_id: 1, date: 1, chat: { id: -100123, title: 'Team room' }, from: { first_name: 'Kim' }, text: 'hi' } },
            { update_id: 2, message: { message_id: 2, date: 1, chat: { id: 42 }, from: { first_name: 'Ana' }, text: 'hello' } },
          ],
        }),
      };
    };
    const chats = await recentTelegramChats(fetchImpl, '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(calls[0]).toContain('/getUpdates');
    expect(chats).toEqual([
      { id: '-100123', title: 'Team room' },
      { id: '42', title: 'Ana' },
    ]);
  });

  it('rejects malformed tokens before any network call', async () => {
    await expect(recentTelegramChats(async () => { throw new Error('should not fetch'); }, 'nope')).rejects.toThrow(/bot token/i);
  });

  it('sends and splits long messages', async () => {
    const sent: string[] = [];
    const fetchImpl = async (_url: string, init?: { body?: string }) => {
      sent.push(String(init?.body));
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: {} }) };
    };
    const long = 'x'.repeat(9_000);
    await sendTelegramMessage(fetchImpl, '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', '42', long);
    expect(sent.length).toBe(3);
    for (const body of sent) expect((JSON.parse(body) as { text: string }).text.length).toBeLessThanOrEqual(4_000);
  });

  it('polls updates and forwards only messages from the linked chat', async () => {
    const received: string[] = [];
    let call = 0;
    let signal: AbortSignal | undefined;
    const fetchImpl = async (_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      call += 1;
      if (call === 1) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            ok: true,
            result: [
              { update_id: 10, message: { message_id: 1, date: Math.floor(Date.now() / 1000) - 5, chat: { id: 7, title: 'G' }, from: { first_name: 'Kim' }, text: 'hello team' } },
              { update_id: 11, message: { message_id: 2, date: Math.floor(Date.now() / 1000) - 5, chat: { id: 999 }, from: { first_name: 'Other' }, text: 'wrong chat' } },
            ],
          }),
        };
      }
      return new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }) as never;
    };
    const poller = new TelegramPoller({
      token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      chatId: '7',
      fetchImpl,
      onMessage: (from, text) => received.push(`${from}:${text}`),
    });
    poller.start();
    for (let i = 0; i < 100 && received.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    poller.stop();
    expect(received).toEqual(['Kim:hello team']);
  });
});

describe('cowork capability tools', () => {
  const store = new CoworkStore(path.join(tempHome('tools'), 'cowork.json'));
  const memory = CoworkMemory.forWorkspace();
  const noopCtx = { cwd: '.' } as unknown as ToolContext;
  const scope = (saved: { id: string; name: string }) => ({ store, agent: saved, memory });

  it('lets any agent persist and recall memories', async () => {
    const agent = store.saveAgent(makeAgentInput('memory-user'));
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const result = await executeCoworkTool(noopCtx, 'agent_memory', { action: 'remember', text: 'User hates long emails' }, perms, scope(agent));
    expect(result.ok).toBe(true);
    const recall = await executeCoworkTool(noopCtx, 'agent_memory', { action: 'recall' }, perms, scope(agent));
    expect(recall.output).toContain('User hates long emails');
    expect(memory.count(agent)).toBe(1);
  });

  it('recovers unknown tools with suggestions and escalation guidance instead of a dead end', async () => {
    const agent = store.saveAgent(makeAgentInput('lost-tool'));
    const noPerms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    // A typo gets a did-you-mean suggestion plus the recovery ladder.
    const typo = await executeCoworkTool(noopCtx, 'read_files', {}, noPerms, scope(agent));
    expect(typo.ok).toBe(false);
    expect(typo.output).toContain('unknown tool "read_files"');
    expect(typo.output).toContain('Did you mean: read_file');
    // The recovery ladder ends at request_credential: a missing key is never a dead end.
    expect(typo.output).toContain('request_credential');
    // Shell-enabled agents are pointed at the run_command fallback...
    const shellPerms = { ...noPerms, allowShell: true };
    const invented = await executeCoworkTool(noopCtx, 'send_slack_message', { channel: '#ops' }, shellPerms, scope(agent));
    expect(invented.ok).toBe(false);
    expect(invented.output).toContain('run_command');
    // ...while shell-disabled agents are pointed at request_permission.
    const locked = await executeCoworkTool(noopCtx, 'send_slack_message', { channel: '#ops' }, noPerms, scope(agent));
    expect(locked.output).toContain('request_permission');
    // MCP-qualified names are redirected to mcp_call, never executed directly.
    const mcpStyle = await executeCoworkTool(noopCtx, 'mcp:github:create_issue', {}, shellPerms, scope(agent));
    expect(mcpStyle.ok).toBe(false);
    expect(mcpStyle.output).toContain('mcp_call');
    // Sub-agents cannot ask the user: they must report the missing key upward.
    const child = await executeCoworkTool(noopCtx, 'send_slack_message', { channel: '#ops' }, shellPerms, { ...scope(agent), isSubAgent: true });
    expect(child.ok).toBe(false);
    expect(child.output).not.toContain('ask_user');
    expect(child.output).toContain('report');
  });

  it('lets agents view and merge-update the shared user context', async () => {
    const agent = store.saveAgent(makeAgentInput('profile-user'));
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const view1 = await executeCoworkTool(noopCtx, 'user_profile', { action: 'view' }, perms, scope(agent));
    expect(view1.output).toContain('empty');
    const update = await executeCoworkTool(noopCtx, 'user_profile', { action: 'update', about: 'Shipping a mobile app' }, perms, scope(agent));
    expect(update.ok).toBe(true);
    // Partial update merges: an later name change must not wipe the about text.
    const update2 = await executeCoworkTool(noopCtx, 'user_profile', { action: 'update', name: 'Ada' }, perms, scope(agent));
    expect(update2.ok).toBe(true);
    const saved = store.userProfile();
    expect(saved.name).toBe('Ada');
    expect(saved.about).toBe('Shipping a mobile app');
    const view2 = await executeCoworkTool(noopCtx, 'user_profile', { action: 'view' }, perms, scope(agent));
    expect(view2.output).toContain('Shipping a mobile app');
  });

  it('restricts team management to chiefs of staff', async () => {
    const chief = store.saveAgent(makeAgentInput('chief-tool', { chiefOfStaff: true }));
    const plain = store.saveAgent(makeAgentInput('plain-tool'));
    const chiefPerms = { allowShell: false, allowWrites: false, allowConfig: false, chief: true, browser: false };
    const plainPerms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const created = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create', name: 'Scout', instructions: 'Research assistant.' }, chiefPerms, scope(chief));
    expect(created.ok).toBe(true);
    expect(store.listAgents().some((a) => a.name.toLowerCase() === 'scout')).toBe(true);
    const denied = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create', name: 'Rogue' }, plainPerms, scope(plain));
    expect(denied.ok).toBe(false);
    const removed = await executeCoworkTool(noopCtx, 'team_manage', { action: 'delete', name: 'scout' }, chiefPerms, scope(chief));
    expect(removed.ok).toBe(true);
    expect(store.listAgents().some((a) => a.name.toLowerCase() === 'scout')).toBe(false);
    const selfDelete = await executeCoworkTool(noopCtx, 'team_manage', { action: 'delete', name: 'chief-tool' }, chiefPerms, scope(chief));
    expect(selfDelete.ok).toBe(false);
  });

  it('lets chief scope permissions/skills, configure teammates, and propose app assignments without self-granting', async () => {
    const teamStore = new CoworkStore(path.join(tempHome('chief-tools-apps'), 'cowork.json'));
    const chief = teamStore.saveAgent(makeAgentInput('chief-caps', {
      chiefOfStaff: true,
      allowShell: false,
      allowWrites: true,
      allowConfig: false,
      useHostComputer: true,
      skills: ['productivity'],
    }));
    const otherChief = teamStore.saveAgent(makeAgentInput('co-chief', { chiefOfStaff: true }));
    const conv = teamStore.saveConversation({ kind: 'group', memberIds: [chief.id, otherChief.id], chiefId: chief.id });
    const perms = { allowShell: false, allowWrites: true, allowConfig: false, chief: true, browser: false };
    const teamScope = { store: teamStore, agent: chief, memory: CoworkMemory.forWorkspace(), conversationId: conv.id };

    const created = await executeCoworkTool(noopCtx, 'team_manage', {
      action: 'create',
      name: 'DevBot',
      tagline: 'Release Engineer',
      instructions: 'Inspect PRs and send status updates.',
      allowShell: true,
      allowWrites: true,
      allowConfig: true,
      useHostComputer: false,
      skills: ['productivity', 'deploy-check'],
      apps: ['github', 'mail'],
      reason: 'Access repository and release notifications.',
    }, perms, teamScope);
    expect(created.ok).toBe(true);
    expect(created.output).toContain('Capped permission(s) (allowShell, allowConfig)');
    expect(created.output).toContain('Posted app approval cards in chat for DevBot');

    const devBot = teamStore.listAgents().find(a => a.name === 'DevBot')!;
    expect(devBot).toBeDefined();
    expect(devBot.allowShell).toBe(false);
    expect(devBot.allowWrites).toBe(true);
    expect(devBot.allowConfig).toBe(false);
    expect(devBot.useHostComputer).toBe(false);
    expect(devBot.skills).toEqual(['browser-workflow', 'productivity', 'deploy-check']);
    // Security invariant: apps are proposed via cards, never self-assigned
    expect(teamStore.appConnections(devBot.id)).toEqual([]);
    const cards = teamStore.requests(conv.id).filter(r => r.agentId === devBot.id && r.appConnection);
    expect(cards.map(c => c.appConnection!.service)).toEqual(['github', 'mail']);

    // Configure existing teammate within Chief's grants
    const configured = await executeCoworkTool(noopCtx, 'team_manage', {
      action: 'configure',
      name: 'DevBot',
      allowWrites: false,
      useHostComputer: true,
      allowShell: true,
      skills: ['custom-skill'],
    }, perms, teamScope);
    expect(configured.ok).toBe(true);
    expect(configured.output).toContain('Capped permission(s) (allowShell)');
    const updatedDevBot = teamStore.getAgent(devBot.id)!;
    expect(updatedDevBot.allowWrites).toBe(false);
    expect(updatedDevBot.useHostComputer).toBe(true);
    expect(updatedDevBot.allowShell).toBe(false);
    expect(updatedDevBot.skills).toEqual(['browser-workflow', 'custom-skill']);

    // Cannot configure another chief of staff
    const blockedChief = await executeCoworkTool(noopCtx, 'team_manage', {
      action: 'configure',
      name: 'co-chief',
      allowWrites: false,
    }, perms, teamScope);
    expect(blockedChief.ok).toBe(false);

    // assign_apps detects already assigned, rejects unknown slugs, and never self-assigns
    teamStore.assignAppAccount(devBot.id, 'github', 'gh-acc-1');
    const assignedReq = await executeCoworkTool(noopCtx, 'team_manage', {
      action: 'assign_apps',
      name: 'DevBot',
      apps: ['github', 'slack', 'nonexistent-app-xyz'],
      reason: 'Team updates.',
    }, perms, teamScope);
    expect(assignedReq.ok).toBe(true);
    expect(assignedReq.output).toContain('Already assigned: github');
    expect(assignedReq.output).toContain('Slack');
    expect(assignedReq.output).toContain('Unknown or unavailable app slug(s): nonexistent-app-xyz');
    expect(teamStore.appConnections(devBot.id).map(c => c.service)).toEqual(['github']);

    const badOnly = await executeCoworkTool(noopCtx, 'team_manage', {
      action: 'assign_apps',
      name: 'DevBot',
      apps: ['nonexistent-app-xyz'],
    }, perms, teamScope);
    expect(badOnly.ok).toBe(false);

    // Non-chief cannot run assign_apps or configure
    const plain = teamStore.saveAgent(makeAgentInput('plain-worker'));
    const plainPerms = { allowShell: false, allowWrites: true, allowConfig: false, chief: false, browser: false };
    const plainScope = { store: teamStore, agent: plain, memory: CoworkMemory.forWorkspace(), conversationId: conv.id };
    expect((await executeCoworkTool(noopCtx, 'team_manage', { action: 'assign_apps', name: 'DevBot', apps: ['slack'] }, plainPerms, plainScope)).ok).toBe(false);
    expect((await executeCoworkTool(noopCtx, 'team_manage', { action: 'configure', name: 'DevBot', allowWrites: false }, plainPerms, plainScope)).ok).toBe(false);

    // list returns permissions, skills, and assignedApps
    const listed = await executeCoworkTool(noopCtx, 'team_manage', { action: 'list' }, perms, teamScope);
    const listData = JSON.parse(listed.output) as Array<{ name: string; permissions: Record<string, boolean>; skills: string[]; assignedApps: string[] }>;
    const listedDevBot = listData.find(item => item.name === 'DevBot')!;
    expect(listedDevBot.permissions).toEqual({ allowShell: false, allowWrites: false, allowConfig: false, useHostComputer: true });
    expect(listedDevBot.assignedApps).toEqual(['github']);
  });

  it('gives chief-hired teammates different shapes and colors in the chief chat', async () => {
    const teamStore = new CoworkStore(path.join(tempHome('hired-avatars'), 'cowork.json'));
    const chief = teamStore.saveAgent(makeAgentInput('avatar-chief', { chiefOfStaff: true }));
    const conversation = teamStore.saveConversation({ kind: 'dm', memberIds: [chief.id] });
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: true, browser: false };
    const teamScope = { store: teamStore, agent: chief, memory: CoworkMemory.forWorkspace(), conversationId: conversation.id };
    for (const name of ['Avatar One', 'Avatar Two']) {
      const result = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create', name }, perms, teamScope);
      expect(result.ok).toBe(true);
    }
    const hires = teamStore.listAgents().filter(agent => agent.id !== chief.id);
    expect(new Set(hires.map(agent => agent.avatar.shape)).size).toBe(2);
    expect(new Set(hires.map(agent => agent.avatar.color)).size).toBe(2);
    expect(hires.every(agent => agent.avatar.color !== chief.avatar.color && agent.avatar.shape !== chief.avatar.shape)).toBe(true);
    // A hire made from a 1-on-1 chat keeps that chat private: the teammate works
    // in its own chat, not in the user's.
    expect(teamStore.getConversation(conversation.id)!.memberIds).toEqual([chief.id]);
    teamStore.deleteAgent(hires[0]!.id);
    expect(teamStore.getConversation(conversation.id)!.memberIds).toEqual([chief.id]);
  });

  it('keeps a hired teammate private and sends the brief to its own chat when the current chat is not a group', async () => {
    const teamStore = new CoworkStore(path.join(tempHome('private-hire'), 'cowork.json'));
    const pa = teamStore.saveAgent(makeAgentInput('private-pa', { chiefOfStaff: true }));
    const dm = teamStore.saveConversation({ kind: 'dm', memberIds: [pa.id] });
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: true, browser: false };
    const teamScope = { store: teamStore, agent: pa, memory: CoworkMemory.forWorkspace(), conversationId: dm.id };

    const hired = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create', name: 'private-scout' }, perms, teamScope);
    expect(hired.ok).toBe(true);
    expect(hired.output).toContain('private');
    expect(teamStore.getConversation(dm.id)!.memberIds).toEqual([pa.id]);

    // Even when the teammate is listed as a member, a 1-on-1 chat must not turn
    // a private brief into a visible in-chat turn.
    const scout = teamStore.listAgents().find(a => a.name === 'private-scout')!;
    const summoned: string[] = [];
    const mail = await executeCoworkTool(noopCtx, 'message_teammate', { to: 'private-scout', text: 'Draft the launch note' }, perms, {
      ...teamScope,
      groupMemberIds: [pa.id, scout.id],
      summonInGroup: (agentId: string) => summoned.push(agentId),
    });
    expect(mail.ok).toBe(true);
    expect(summoned).toEqual([]);
    expect(teamStore.inboxFor(scout.id)).toHaveLength(1);
    expect(teamStore.getConversation(dm.id)!.memberIds).toEqual([pa.id]);
  });

  it('folder_manage, widget_manage and chief groups/threads work end to end', async () => {
    const featureStore = new CoworkStore(path.join(tempHome('tools-workspace'), 'cowork.json'));
    const featureMemory = CoworkMemory.forWorkspace();
    const chief = featureStore.saveAgent(makeAgentInput('chief-ws', { chiefOfStaff: true }));
    const writer = featureStore.saveAgent(makeAgentInput('writer-ws'));
    const conv = featureStore.saveConversation({ kind: 'group', memberIds: [chief.id, writer.id], chiefId: chief.id });
    const workspaceScope = { store: featureStore, agent: chief, memory: featureMemory, conversationId: conv.id };
    const chiefPerms = { allowShell: false, allowWrites: false, allowConfig: false, chief: true, browser: false };

    const folderDir = mkdtempSync(path.join(tmpdir(), 'cowork-tool-folder-'));
    const added = await executeCoworkTool(noopCtx, 'folder_manage', { action: 'add', path: folderDir, label: 'site' }, chiefPerms, workspaceScope);
    expect(added.ok).toBe(true);
    expect(featureStore.folders(conv.id)).toHaveLength(1);
    const listed = await executeCoworkTool(noopCtx, 'folder_manage', { action: 'list' }, chiefPerms, workspaceScope);
    expect(listed.output).toContain('site');
    const missing = await executeCoworkTool(noopCtx, 'folder_manage', { action: 'add', path: path.join(folderDir, 'nope') }, chiefPerms, workspaceScope);
    expect(missing.ok).toBe(false);

    const widget = await executeCoworkTool(noopCtx, 'widget_manage', { action: 'create', title: 'Status', kind: 'stats', data: { items: [{ label: 'Tests', value: '12/12' }] } }, chiefPerms, workspaceScope);
    expect(widget.ok).toBe(true);
    expect(featureStore.widgets(conv.id)[0]!.data).toEqual({ items: [{ label: 'Tests', value: '12/12' }] });
    const deleted = await executeCoworkTool(noopCtx, 'widget_manage', { action: 'delete', title: 'status' }, chiefPerms, workspaceScope);
    expect(deleted.ok).toBe(true);
    expect(featureStore.widgets(conv.id)).toHaveLength(0);

    const group = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create_group', title: 'Launch room', members: ['writer-ws'] }, chiefPerms, workspaceScope);
    expect(group.ok).toBe(true);
    const createdGroup = featureStore.listConversations().find((c) => c.title === 'Launch room');
    expect(createdGroup?.memberIds).toEqual(expect.arrayContaining([chief.id, writer.id]));
    const thread = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create_thread', title: 'Launch copy' }, chiefPerms, workspaceScope);
    expect(thread.ok).toBe(true);
    expect(featureStore.threads(conv.id)[0]!.title).toBe('Launch copy');

    // create with addToCurrentChat:false leaves current conversation untouched, and send_to_group kicks off work
    const solo = await executeCoworkTool(noopCtx, 'team_manage', { action: 'create', name: 'designer-ws', addToCurrentChat: false }, chiefPerms, workspaceScope);
    expect(solo.ok).toBe(true);
    const designer = featureStore.listAgents().find(a => a.name === 'designer-ws')!;
    expect(featureStore.getConversation(conv.id)!.memberIds).not.toContain(designer.id);
    const sentDispatches: Array<{ conversationId: string; triggerText: string }> = [];
    const sendScope = {
      ...workspaceScope,
      handedOffToGroupAgentIds: new Set<string>(),
      dispatchGroupTurn: (cid: string, msg: { text: string }) => { sentDispatches.push({ conversationId: cid, triggerText: msg.text }); return { ok: true }; },
    };
    const sentGroup = await executeCoworkTool(noopCtx, 'team_manage', { action: 'send_to_group', group: 'Launch room', brief: 'Draft the hero tagline' }, chiefPerms, sendScope);
    expect(sentGroup.ok).toBe(true);
    expect(sentDispatches).toHaveLength(1);
    expect(sentDispatches[0]!.conversationId).toBe(createdGroup!.id);
    expect(sentDispatches[0]!.triggerText).toContain('@writer-ws');
    expect(sentDispatches[0]!.triggerText).toContain('Draft the hero tagline');
  });

  it('starts work inside the new group and keeps P.A DM isolated when hiring teammates and creating a group', async () => {
    const teamStore = new CoworkStore(path.join(tempHome('pa-group-handoff'), 'cowork.json'));
    const memory = CoworkMemory.forWorkspace();
    const pa = teamStore.saveAgent(makeAgentInput('P.A', { chiefOfStaff: true }));
    const dm = teamStore.saveConversation({ kind: 'dm', memberIds: [pa.id] });
    const trigger = teamStore.appendMessage(dm.id, { role: 'user', text: 'Create Scout and Writer, make a group called Launch Team, and have them draft our launch plan.', via: 'web' });

    const dispatched: Array<{ conversationId: string; kickoff: ReturnType<CoworkStore['appendMessage']> }> = [];
    const ranAgents: Array<{ conversationId: string; agentName: string; promptText: string }> = [];
    let paCalls = 0;

    const resolveLlm = (actingAgent: { id: string; name: string }): LlmClient => ({
      name: actingAgent.name,
      async complete(messages) {
        const flat = messages.map(m => typeof m.content === 'string' ? m.content : '').join('\n');
        if (actingAgent.id === pa.id) {
          paCalls += 1;
          if (paCalls === 1) {
            return [
              '<tool>{"name":"team_manage","params":{"action":"create","name":"Scout","tagline":"Researcher","instructions":"Research market."}}</tool>',
              '<tool>{"name":"team_manage","params":{"action":"create","name":"Writer","tagline":"Copywriter","instructions":"Write launch plan."}}</tool>',
              '<tool>{"name":"team_manage","params":{"action":"create_group","title":"Launch Team","members":["Scout","Writer"],"brief":"Research and draft the launch plan"}}</tool>',
            ].join('\n');
          }
          if (paCalls === 2) {
            // Even if P.A mentions @Scout and @Writer in the closing DM reply, neither should run in the DM.
            return 'Created Launch Team and sent @Scout and @Writer to work there.';
          }
          ranAgents.push({ conversationId: 'group-synth', agentName: actingAgent.name, promptText: flat });
          return 'Launch Team summary complete.';
        }
        ranAgents.push({ conversationId: 'group', agentName: actingAgent.name, promptText: flat });
        return `${actingAgent.name} completed part of the launch plan.`;
      },
    });

    const dmResult = await runConversationTurn({
      conversation: dm,
      history: [trigger],
      trigger,
      deps: {
        agents: teamStore.listAgents(),
        resolveLlm,
        toolContext: () => noopCtx,
        store: teamStore,
        memory,
        autoLearn: false,
        dispatchGroupTurn: (conversationId, kickoff) => {
          dispatched.push({ conversationId, kickoff });
          return { ok: true };
        },
      },
      append: message => teamStore.appendMessage(dm.id, message),
    });

    const scout = teamStore.listAgents().find(a => a.name === 'Scout')!;
    const writer = teamStore.listAgents().find(a => a.name === 'Writer')!;
    expect(scout).toBeDefined();
    expect(writer).toBeDefined();

    // 1. P.A's DM stays 1-on-1 and only P.A spoke there (Scout/Writer never ran in DM).
    expect(teamStore.getConversation(dm.id)!.memberIds).toEqual([pa.id]);
    expect(dmResult.messages.map(m => m.agentId)).toEqual([pa.id]);
    expect(ranAgents).toEqual([]);

    // 2. Launch Team group was created with kickoff brief targeting Scout & Writer, and dispatchGroupTurn fired.
    const launchGroup = teamStore.listConversations().find(c => c.kind === 'group' && c.title === 'Launch Team')!;
    expect(launchGroup).toBeDefined();
    expect(launchGroup.memberIds).toEqual([pa.id, scout.id, writer.id]);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]!.conversationId).toBe(launchGroup.id);
    expect(dispatched[0]!.kickoff.mentionedAgentIds).toEqual([scout.id, writer.id]);
    expect(dispatched[0]!.kickoff.text).toContain('@Scout @Writer');
    expect(dispatched[0]!.kickoff.text).toContain('Research and draft the launch plan');

    // 3. Running that dispatched trigger inside Launch Team executes Scout, Writer, and P.A synthesis in the group!
    const kickoff = dispatched[0]!.kickoff;
    const groupTurn = await runConversationTurn({
      conversation: launchGroup,
      history: teamStore.messages(launchGroup.id),
      trigger: kickoff,
      deps: {
        agents: teamStore.listAgents(),
        resolveLlm,
        toolContext: () => noopCtx,
        store: teamStore,
        memory,
        autoLearn: false,
      },
      append: message => teamStore.appendMessage(launchGroup.id, message),
    });
    expect(groupTurn.messages.map(m => m.agentName)).toEqual(expect.arrayContaining(['Scout', 'Writer', 'P.A']));
    const scoutRun = ranAgents.find(r => r.agentName === 'Scout')!;
    const writerRun = ranAgents.find(r => r.agentName === 'Writer')!;
    expect(scoutRun.promptText).toContain('GROUP BRIEF FROM @P.A:');
    expect(writerRun.promptText).toContain('GROUP BRIEF FROM @P.A:');
  });

  it('lets host tools work inside a tagged folder outside the agent workspace', async () => {
    const guardStore = new CoworkStore(path.join(tempHome('tools-guard'), 'cowork.json'));
    const agent = guardStore.saveAgent(makeAgentInput('host-ws', { useHostComputer: true }));
    const conv = guardStore.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const outside = mkdtempSync(path.join(tmpdir(), 'cowork-outside-'));
    const perms = { allowShell: false, allowWrites: true, allowConfig: false, chief: false, browser: false };
    const baseScope = { store: guardStore, agent, memory: CoworkMemory.forWorkspace(), conversationId: conv.id };
    const target = path.join(outside, 'notes.md');

    const blocked = await executeCoworkTool(realToolContext(), 'write_file', { path: target, content: 'hi' }, perms, { ...baseScope, taggedFolders: [] });
    expect(blocked.ok).toBe(false);
    const allowed = await executeCoworkTool(realToolContext(), 'write_file', { path: target, content: 'hi' }, perms, { ...baseScope, taggedFolders: [outside] });
    expect(allowed.ok).toBe(true);
    expect(readFileSync(target, 'utf8')).toBe('hi');
  });

  it('gates MCP/skill/connection setup behind allowConfig', async () => {
    const agent = store.saveAgent(makeAgentInput('config-user'));
    const no = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const yes = { allowShell: false, allowWrites: false, allowConfig: true, chief: false, browser: false };
    const denied = await executeCoworkTool(noopCtx, 'configure_mcp', { name: 'x', command: 'npx' }, no, scope(agent));
    expect(denied.ok).toBe(false);
    const mcpCtx = { cwd: '.', mcp: McpManager.forProject(ensureGituHome().workspace) } as unknown as ToolContext;
    const allowed = await executeCoworkTool(mcpCtx, 'configure_mcp', { name: 'x', command: 'npx', args: ['-y', 'pkg'] }, yes, scope(agent));
    expect(allowed.ok).toBe(true);
    expect(allowed.output).toContain('added');
  });

  it('creates visible todos, questions, permissions and recommendations', async () => {
    const agent = store.saveAgent(makeAgentInput('decision-user'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const sharedScope = { ...scope(agent), conversationId: conv.id };
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const added = await executeCoworkTool(noopCtx, 'todo_manage', { action: 'add', text: 'Prepare release' }, perms, sharedScope);
    expect(added.ok).toBe(true);
    const todo = store.todos(conv.id)[0]!;
    await executeCoworkTool(noopCtx, 'todo_manage', { action: 'complete', id: todo.id }, perms, sharedScope);
    expect(store.todos(conv.id)[0]!.status).toBe('done');
    await executeCoworkTool(noopCtx, 'ask_user', { question: 'Which region?', options: ['EU', 'US'] }, perms, sharedScope);
    await executeCoworkTool(noopCtx, 'request_permission', { permission: 'host', reason: 'Edit the shared workspace' }, perms, sharedScope);
    await executeCoworkTool(noopCtx, 'recommend', { title: 'Use SQLite', reason: 'Local and durable', action: 'Create the schema' }, perms, sharedScope);
    expect(store.requests(conv.id).map((request) => request.kind)).toEqual(['question', 'permission', 'recommendation']);
    expect(store.requests(conv.id)[1]!.permission).toBe('host');
  });

  it('injects user context and agent memory into the system prompt', () => {
    const agent = store.saveAgent(makeAgentInput('aware'));
    const other = store.saveAgent(makeAgentInput('aware2'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const deps = {
      agents: store.listAgents(),
      resolveLlm: () => { throw new Error('unused'); },
      toolContext: () => ({ computerContext: () => '' }) as never,
      userContext: 'Name: Ada\nAbout: building a mobile app',
      memoryFor: (a: { id: string }) => (a.id === agent.id ? '- Prefers short answers' : ''),
    };
    const messages = buildCoworkMessages(agent, conv, [agent, other], [], deps as never);
    const system = messages[0]!.content as string;
    expect(system).toContain('ABOUT THE USER');
    expect(system).toContain('building a mobile app');
    expect(system).toContain('YOUR PERSISTED MEMORY');
    expect(system).toContain('Prefers short answers');
  });
});

describe('host fallback without a virtual computer', () => {
  it('runs tools on the user computer, translates /workspace paths, and gates perms', async () => {
    const failExec: ComputerExec = async () => {
      throw new Error('docker not found');
    };
    const computer = new CoworkComputer('fallback-agent', tempHome('fallback'), failExec);
    const store = new CoworkStore(path.join(tempHome('fallback'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('fallback-user', { allowShell: true, useHostComputer: false }));
    const memory = CoworkMemory.forWorkspace();
    const scope = { store, agent, memory, computerFor: () => computer };
    const perms = { allowShell: true, allowWrites: false, allowConfig: false, chief: false, browser: false };

    const first = await executeCoworkTool(realToolContext(), 'list_files', { path: '/workspace' }, perms, scope);
    expect(first.ok).toBe(true);
    expect(first.output).toContain('VIRTUAL COMPUTER UNAVAILABLE');

    // Later calls in the same turn run on the host without repeating the notice.
    const second = await executeCoworkTool(realToolContext(), 'list_files', { path: '/workspace' }, perms, scope);
    expect(second.ok).toBe(true);
    expect(second.output).not.toContain('VIRTUAL COMPUTER UNAVAILABLE');

    // Permission gates still apply to host fallback execution.
    const denied = await executeCoworkTool(realToolContext(), 'write_file', { path: '/workspace/x.md', content: 'hi' }, { ...perms, allowWrites: false }, scope);
    expect(denied.ok).toBe(false);
  });
});


describe('cowork autonomy layer', () => {
  it('schedules follow-ups with the tool and delivers them when due', async () => {
    const store = new CoworkStore(path.join(tempHome('autonomy'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('planner'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const scope = { store, agent, memory: CoworkMemory.forWorkspace(), conversationId: conv.id };
    const ctx = { cwd: '.' } as unknown as ToolContext;
    const perms = { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false };
    const result = await executeCoworkTool(ctx, 'schedule_followup', { inMinutes: 5, note: 'verify the build output' }, perms, scope);
    expect(result.ok).toBe(true);
    const due = store.dueFollowUps(Date.now() + 6 * 60_000);
    expect(due).toHaveLength(1);
    expect(due[0]!.note).toBe('verify the build output');
    expect(store.dueFollowUps(Date.now())).toHaveLength(0);
    const taken = store.takeFollowUp(due[0]!.id);
    expect(taken?.note).toBe('verify the build output');
    expect(store.dueFollowUps(Date.now() + 6 * 60_000)).toHaveLength(0);
  });

  it('delivers teammate mail through the inbox on wake', async () => {
    const store = new CoworkStore(path.join(tempHome('inbox'), 'cowork.json'));
    const sender = store.saveAgent(makeAgentInput('sender'));
    const receiver = store.saveAgent(makeAgentInput('receiver'));
    const conv = store.saveConversation({ kind: 'group', memberIds: [sender.id, receiver.id] });
    const scope = { store, agent: sender, memory: CoworkMemory.forWorkspace(), conversationId: conv.id };
    const ctx = { cwd: '.' } as unknown as ToolContext;
    const result = await executeCoworkTool(ctx, 'message_teammate', { to: 'receiver', text: 'draft the announcement' }, { allowShell: false, allowWrites: false, allowConfig: false, chief: false, browser: false }, scope);
    expect(result.ok).toBe(true);
    const pending = store.inboxFor('receiver');
    expect(pending).toHaveLength(1);
    expect(pending[0]!.text).toBe('draft the announcement');
    // The inbox reaches the recipient's system prompt until delivered.
    const members = [sender, receiver];
    const messages = buildCoworkMessages(receiver, conv, members, [], { agents: store.listAgents(), resolveLlm: () => { throw new Error('x'); }, toolContext: () => ({ computerContext: () => '' }) as never, store } as never);
    expect(messages[0]!.content as string).toContain('INBOX');
    store.markInboxDelivered(pending.map((m) => m.id));
    expect(store.inboxFor('receiver')).toHaveLength(0);
    const built = buildCoworkMessages(receiver, conv, members, [], { agents: store.listAgents(), resolveLlm: () => { throw new Error('x'); }, toolContext: () => ({ computerContext: () => '' }) as never, store } as never);
    expect(built[0]!.content as string).not.toContain('INBOX');
  });

  it('keeps a mission running when an agent claims done before meeting every criterion', async () => {
    const store = new CoworkStore(path.join(tempHome('mission-criteria'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('criteria-worker'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const mission = store.createMission({ conversationId: conv.id, agentId: agent.id, goal: 'Ship the report', criteria: ['file exists', 'tests pass'] });
    const result = await runMissionSession({
      mission,
      agent,
      deps: {
        agents: [agent],
        resolveLlm: () => new ScriptedMockLlm([() => '{"status":"done","progress":"wrote the file","criteriaMet":[true,false],"result":"finished"}']),
        toolContext: () => realToolContext(),
      },
      append: (message) => store.appendMessage(conv.id, message),
    });
    expect(result.status).toBe('working');
    expect(result.progress).toContain('Acceptance criteria remain incomplete');
  });

  it('gives a mission a cost envelope, and none when it asked for no budget', () => {
    const store = new CoworkStore(path.join(tempHome('mission-envelope'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('budget-worker'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const create = (extra: Record<string, unknown>) =>
      store.createMission({ conversationId: conv.id, agentId: agent.id, goal: 'Ship it', criteria: [], ...extra });
    // Cents precision: a mission is a spend ceiling, not a budget plan.
    expect(create({ budgetUsd: 2.5, reserveUsd: 0.5 }).budget).toEqual({ maxCostUsd: 2.5, reserveUsd: 0.5 });
    expect(create({ budgetUsd: 1.239 }).budget).toEqual({ maxCostUsd: 1.24 });
    // No budget is not "unlimited": the mission draws from the pool instead.
    expect(create({}).budget).toBeUndefined();
    expect(create({ budgetUsd: 0 }).budget).toBeUndefined();
    expect(create({ budgetUsd: -5 }).budget).toBeUndefined();
    expect(create({ budgetUsd: Number.NaN }).budget).toBeUndefined();
  });

  it('persists spend envelopes, and drops them with the scope they belonged to', () => {
    const file = path.join(tempHome('budget-records'), 'cowork.json');
    const store = new CoworkStore(file);
    const agent = store.saveAgent(makeAgentInput('budget-keeper'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const mission = store.createMission({ conversationId: conv.id, agentId: agent.id, goal: 'Spend it', criteria: [] });
    store.saveBudgetRecords({
      pools: { [conv.id]: { budget: { maxCostUsd: 5 }, spend: { costUsd: 1.25, turns: 3, subagents: 0 } } },
      missions: { [mission.id]: { budget: { maxCostUsd: 2 }, spend: { costUsd: 2, turns: 4, subagents: 0 } } },
    });

    const reloaded = new CoworkStore(file);
    expect(reloaded.budgetRecords().pools[conv.id]).toEqual({ budget: { maxCostUsd: 5 }, spend: { costUsd: 1.25, turns: 3, subagents: 0 } });
    expect(reloaded.budgetRecords().missions[mission.id]!.spend.costUsd).toBe(2);

    // A deleted chat takes its pool and its missions' envelopes with it, so a
    // future id could never inherit someone else's history.
    reloaded.deleteConversation(conv.id);
    expect(reloaded.budgetRecords().pools[conv.id]).toBeUndefined();
    expect(reloaded.budgetRecords().missions[mission.id]).toBeUndefined();
  });

  it('ignores a damaged spend envelope rather than granting it', () => {
    const file = path.join(tempHome('bad-budget'), 'cowork.json');
    writeFileSync(file, JSON.stringify({ budgets: { pools: { chat_1: { budget: { maxCostUsd: 'free' }, spend: { costUsd: -5, turns: 2 } } } } }));
    const pool = new CoworkStore(file).budgetRecords().pools['chat_1'];
    // An unusable grant is dropped, not reinterpreted, and impossible spend
    // cannot become negative headroom.
    expect(pool).toBeDefined();
    expect(pool!.budget.maxCostUsd).toBeUndefined();
    expect(pool!.spend.costUsd).toBe(0);
    expect(pool!.spend.turns).toBe(2);
  });

  it('lets a mission work turn delegate engineering with the mission attached', async () => {
    const store = new CoworkStore(path.join(tempHome('mission-delegation'), 'cowork.json'));
    const agent = store.saveAgent(makeAgentInput('mission-delegator', { allowWrites: true }));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const mission = store.createMission({ conversationId: conv.id, agentId: agent.id, goal: 'Ship the fix', criteria: [], budgetUsd: 3 });
    const scopes: { missionId?: string }[] = [];
    const delegated: Record<string, unknown>[] = [];
    const delegation = {
      run: async (scope: { missionId?: string }, params: Record<string, unknown>) => {
        scopes.push(scope);
        delegated.push(params);
        return { ok: true, output: 'Engineering task completed (session run_1).' };
      },
    } as unknown as CoworkDelegation;
    await runMissionSession({
      mission,
      agent,
      deps: {
        agents: [agent],
        resolveLlm: () =>
          new ScriptedMockLlm([
            () => 'Delegating. <tool>{"name":"gitu_task","params":{"goal":"fix the failing build"}}</tool>',
            () => '{"status":"working","progress":"handed the fix to an engineer","criteriaMet":[]}',
          ]),
        toolContext: () => realToolContext(),
        store,
        memory: CoworkMemory.forWorkspace(),
        delegation,
      },
      append: (message) => store.appendMessage(conv.id, message),
    });
    expect(delegated).toEqual([{ goal: 'fix the failing build' }]);
    // The mission id is what makes the delegation draw from the mission's own
    // envelope rather than the conversation's pool.
    expect(scopes).toHaveLength(1);
    expect(scopes[0]!.missionId).toBe(mission.id);
  });

});

describe('cowork server routes', () => {
  let home: string;
  const servers: HermesServer[] = [];

  beforeAll(() => {
    home = tempHome('server');
    process.env['AGENT_GITU_HOME'] = home;
  });

  afterAll(async () => {
    for (const s of servers) await s.stop();
    delete process.env['AGENT_GITU_HOME'];
    rmSync(home, { recursive: true, force: true });
  });

  let serverInstance: HermesServer | undefined;
  async function startServer(llm: LlmClient, extra: Partial<ConstructorParameters<typeof HermesServer>[0]> = {}): Promise<string> {
    const server = new HermesServer({ passwordRequired: false, cwd: path.join(home, 'Workspace'), port: 0, llm, coworkCompletionProtocol: 'legacy', ...extra });
    servers.push(server);
    serverInstance = server;
    const port = await server.start();
    return `http://127.0.0.1:${port}`;
  }

  /** Wait until the conversation has no turn or mission session in flight. */
  async function missionIdle(base: string, conversationId: string): Promise<void> {
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conversationId}/messages`).then((r) => r.json())) as { busy: boolean };
      return !d.busy ? true : undefined;
    });
  }

  async function missionView(base: string, conversationId: string) {
    return (await fetch(`${base}/api/cowork/conversations/${conversationId}/messages`).then((r) => r.json())) as {
      messages: { text: string }[];
      missions: { id: string; status: string; result?: string; nextWakeAt?: string; budgetSpentUsd?: number; stoppedForBudget?: boolean }[];
    };
  }

  async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const value = await fn();
      if (value !== undefined) return value;
      if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async function post(base: string, p: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  }

  it('serves the full cowork CRUD + chat flow over HTTP', async () => {
    const llm = new ScriptedMockLlm([() => 'Hello, I am the mock teammate.']);
    const base = await startServer(llm);

    const created = await post(base, '/api/cowork/agents', makeAgentInput('http-agent'));
    expect(created.status).toBe(200);
    const agent = created.json['agent'] as { id: string; name: string };

    const agents = await fetch(`${base}/api/cowork/agents`).then((r) => r.json()) as { agents: unknown[]; availableSkills: unknown[] };
    expect(agents.agents).toHaveLength(1);
    expect(Array.isArray(agents.availableSkills)).toBe(true);

    const convRes = await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] });
    expect(convRes.status).toBe(200);
    const conv = convRes.json['conversation'] as { id: string };

    const send = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'hi team' });
    expect(send.status).toBe(202);

    const view = await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { role: string; text: string }[]; busy: boolean };
      return d.messages.some((m) => m.role === 'agent') ? d : undefined;
    });
    expect(view.messages.at(-1)!.text).toContain('mock teammate');
    expect(view.busy).toBe(false);

    // When idle again, another send works and the transcript keeps growing.
    await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'again' });
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { role: string }[] };
      return d.messages.filter((m) => m.role === 'agent').length >= 2 ? true : undefined;
    });

    const stop = await post(base, `/api/cowork/conversations/${conv.id}/stop`, {});
    expect(stop.status).toBe(200);

    const del = await fetch(`${base}/api/cowork/conversations/${conv.id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    const gone = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json()) as { messages: unknown[] };
    expect(gone.messages).toHaveLength(0);
  });

  it('continues a Cowork status reply on the server without another user message', async () => {
    let prompt = '';
    const llm = new ScriptedMockLlm([
      (_call, messages) => {
        prompt = String(messages[0]?.content ?? '');
        return 'Auditing the channel sources now.\n<cowork_state>working</cowork_state>';
      },
      () => '<tool>{"name":"list_files","params":{"path":"."}}</tool>',
      () => 'The channel audit is complete.\n<cowork_state>done</cowork_state>',
      () => JSON.stringify({ state: 'done', reason: 'The requested channel listing was checked.' }),
    ]);
    const server = new HermesServer({ passwordRequired: false, cwd: path.join(home, 'Workspace'), port: 0, llm });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.start()}`;
    const created = await post(base, '/api/cowork/agents', makeAgentInput('status-agent'));
    const agent = created.json['agent'] as { id: string };
    const conversation = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    await post(base, `/api/cowork/conversations/${conversation.id}/messages`, { text: 'Audit the channel' });
    const view = await waitFor(async () => {
      const state = await fetch(`${base}/api/cowork/conversations/${conversation.id}/messages`).then(r => r.json()) as {
        busy: boolean;
        messages: { role: string; status: string; text: string }[];
      };
      return !state.busy && state.messages.some(message => message.role === 'agent') ? state : undefined;
    });
    expect(prompt).toContain('COMPLETION STATE:');
    expect(view.messages.filter(message => message.role === 'agent').map(message => message.text)).toEqual(['The channel audit is complete.']);
    expect(view.messages.find(message => message.role === 'user')?.status).toBe('sent');
    expect(view.messages.every(message => !message.text.includes('cowork_state'))).toBe(true);
  });

  it('tags folders, isolates threads, and exposes widgets over HTTP', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'Working on it.']));
    const created = await post(base, '/api/cowork/agents', makeAgentInput('http-widget'));
    const agent = created.json['agent'] as { id: string };
    const convRes = await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] });
    const conv = convRes.json['conversation'] as { id: string };

    const folderDir = mkdtempSync(path.join(tmpdir(), 'cowork-http-folder-'));
    const folder = await post(base, `/api/cowork/conversations/${conv.id}/folders`, { path: folderDir, label: 'site' });
    expect(folder.status).toBe(200);
    const folders = (await fetch(`${base}/api/cowork/conversations/${conv.id}/folders`).then((r) => r.json())) as { folders: { label: string }[] };
    expect(folders.folders[0]!.label).toBe('site');

    const thread = await post(base, `/api/cowork/conversations/${conv.id}/threads`, { title: 'Launch copy', topic: 'copy only' });
    expect(thread.status).toBe(200);
    const threadId = (thread.json['thread'] as { id: string }).id;
    const sendMain = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'main topic' });
    expect(sendMain.status).toBe(202);
    const sendThread = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'thread topic', threadId });
    expect(sendThread.status).toBe(202);
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages?thread=${threadId}`).then((r) => r.json())) as { messages: { role: string }[] };
      return d.messages.some((m) => m.role === 'agent') ? d : undefined;
    });
    const mainView = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { text: string }[] };
    expect(mainView.messages.some((m) => m.text.includes('main topic'))).toBe(true);
    expect(mainView.messages.some((m) => m.text.includes('thread topic'))).toBe(false);
    const threadView = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages?thread=${threadId}`).then((r) => r.json())) as { messages: { text: string }[]; threads: { id: string }[] };
    expect(threadView.messages.some((m) => m.text.includes('thread topic'))).toBe(true);
    expect(threadView.threads[0]!.id).toBe(threadId);

    const widget = await post(base, `/api/cowork/conversations/${conv.id}/widgets`, { title: 'Build', kind: 'progress', data: { label: 'Build', value: 30 } });
    expect(widget.status).toBe(200);
    const widgetId = (widget.json['widget'] as { id: string }).id;
    const widgets = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { widgets: { id: string; title: string }[] };
    expect(widgets.widgets.some((w) => w.id === widgetId)).toBe(true);
    const widgetDelete = await fetch(`${base}/api/cowork/widgets/${widgetId}`, { method: 'DELETE' });
    expect(widgetDelete.status).toBe(200);
  });

  it('serves attachments, hides Telegram tokens and applies interactive host permission', async () => {
    const llmPrompts: unknown[][] = [];
    const base = await startServer(new ScriptedMockLlm([(_call, messages) => { llmPrompts.push(messages); return 'I reviewed the attached file.'; }]));
    const created = await post(base, '/api/cowork/agents', makeAgentInput('artifact-agent'));
    const agent = created.json['agent'] as { id: string; useHostComputer: boolean };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const updated = await post(base, `/api/cowork/conversations/${conv.id}`, {
      telegram: { enabled: false, token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', chatId: '', chatTitle: '' },
    });
    expect((updated.json['conversation'] as { telegram: Record<string, unknown> }).telegram).toEqual(expect.objectContaining({ tokenSaved: true }));
    expect(JSON.stringify(updated.json)).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ');

    const upload = await post(base, `/api/cowork/conversations/${conv.id}/messages`, {
      text: 'Review this',
      files: [
        { name: 'brief.md', type: 'text/markdown', dataUrl: `data:text/markdown;base64,${Buffer.from('# Brief').toString('base64')}` },
        { name: 'report.pdf', type: 'application/pdf', dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64')}` },
        { name: 'bundle.zip', type: 'application/zip', dataUrl: `data:application/zip;base64,${Buffer.from('PK\u0003\u0004').toString('base64')}` },
        { name: 'photo.png', type: 'image/png', dataUrl: `data:image/png;base64,${Buffer.from('fakepng').toString('base64')}` },
      ],
    });
    expect(upload.status).toBe(202);
    const view = await waitFor(async () => {
      const data = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as { busy: boolean; artifacts: { id: string; name: string }[]; messages: { artifactIds?: string[] }[] };
      return !data.busy && data.artifacts.length === 4 ? data : undefined;
    });
    const brief = view.artifacts.find((artifact) => artifact.name === 'brief.md')!;
    const report = view.artifacts.find((artifact) => artifact.name === 'report.pdf')!;
    const bundle = view.artifacts.find((artifact) => artifact.name === 'bundle.zip')!;
    expect(view.messages.some((message) => message.artifactIds?.includes(brief.id))).toBe(true);
    const preview = await fetch(`${base}/api/cowork/artifacts/${brief.id}/preview`);
    expect(preview.status).toBe(200);
    expect(await preview.text()).toContain('<h1>Brief</h1>');
    const embeddedPreview = await fetch(`${base}/api/cowork/artifacts/${brief.id}/preview?theme=light&embedded=1`);
    const embeddedHtml = await embeddedPreview.text();
    expect(embeddedHtml).toContain('<html data-theme="light">');
    expect(embeddedHtml).not.toContain('<header>');
    expect(embeddedPreview.headers.get('content-security-policy')).toContain("default-src 'none'");

    // PDFs use the bundled viewer even when no native browser plugin exists.
    const pdfPreview = await fetch(`${base}/api/cowork/artifacts/${report.id}/preview`);
    expect(pdfPreview.status).toBe(200);
    expect(pdfPreview.headers.get('content-type')).toContain('text/html');
    expect(await pdfPreview.text()).toContain('/vendor/gitu-pdf-preview.js');

    // Files the previewer cannot render still answer 200 with a download card.
    const zipPreview = await fetch(`${base}/api/cowork/artifacts/${bundle.id}/preview`);
    expect(zipPreview.status).toBe(200);
    expect(zipPreview.headers.get('content-type')).toContain('text/html');
    expect(await zipPreview.text()).toContain('Archive');

    const store = (serverInstance as unknown as { cowork: () => CoworkStore }).cowork();
    // Audio goes straight to the browser's player, and uploads reach the model:
    // images as vision parts, text files inline, binaries named only.
    const audio = store.addArtifact({ conversationId: conv.id, name: 'clip.mp3', mime: 'audio/mpeg', dataBase64: Buffer.from('id3').toString('base64') });
    const audioPreview = await fetch(`${base}/api/cowork/artifacts/${audio.id}/preview`);
    expect(audioPreview.status).toBe(200);
    expect(audioPreview.headers.get('content-type')).toContain('audio/mpeg');
    expect(audioPreview.headers.get('content-disposition')).toContain('inline');
    const prompt = JSON.stringify(llmPrompts.at(-1));
    expect(prompt).toContain('ATTACHED MEDIA');
    expect(prompt).toContain('# Brief');
    expect(prompt).toContain('data:image/png;base64,');
    expect(prompt).toContain('report.pdf');
    expect(prompt).toContain('bundle.zip');
    expect(prompt).not.toContain('%PDF-1.4');
    const request = store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'permission', title: 'Allow host', detail: 'Work in Agent Gitu workspace', permission: 'host' });
    const approved = await post(base, `/api/cowork/requests/${request.id}`, { action: 'approve' });
    expect(approved.status).toBe(200);
    expect((approved.json['agent'] as { useHostComputer: boolean }).useHostComputer).toBe(true);
    // Resolved prompts now belong to the transcript and must survive past a day.
    store.getRequest(request.id)!.resolvedAt = '2020-01-01T00:00:00.000Z';
    const history = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as { requests: { id: string; status: string }[] };
    expect(history.requests).toContainEqual(expect.objectContaining({ id: request.id, status: 'approved' }));
  });

  it('resolves credential requests only through the secure connection form', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'Done.']));
    const created = await post(base, '/api/cowork/agents', makeAgentInput('cred-http-agent'));
    const agent = created.json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const store = (serverInstance as unknown as { cowork: () => CoworkStore }).cowork();
    const request = store.addRequest({
      conversationId: conv.id, agentId: agent.id, kind: 'credential',
      title: 'GitHub API key', detail: 'Needed to call the GitHub API',
      credential: { providerHint: 'github', baseUrl: 'https://api.github.com', validationPath: '/user' },
    });

    // Chat-style actions cannot resolve a credential request over HTTP.
    const wrongAction = await post(base, `/api/cowork/requests/${request.id}`, { action: 'answer', response: 'ghp_notasecretvalue1234567890' });
    expect(wrongAction.status).toBe(400);
    const missingId = await post(base, `/api/cowork/requests/${request.id}`, { action: 'provide' });
    expect(missingId.status).toBe(400);
    const unknownId = await post(base, `/api/cowork/requests/${request.id}`, { action: 'provide', connectionId: 'nope' });
    expect(unknownId.status).toBe(400);

    // The Chief/chat resolver rejects credential requests outright.
    const chief = (serverInstance as unknown as { resolveCoworkRequestAction: (id: string, action: string, response?: string) => { ok: boolean; error?: string } })
      .resolveCoworkRequestAction(request.id, 'answer', 'ghp_notasecretvalue1234567890');
    expect(chief.ok).toBe(false);
    expect(chief.error).toMatch(/secure form/i);
    expect(store.getRequest(request.id)?.status).toBe('open');

    // The key goes to the connection store; only the connection id comes back.
    const saved = await post(base, '/api/connections', {
      label: 'GitHub', provider: 'github', baseUrl: 'https://api.github.com',
      capabilities: ['connection.discover'],
      operations: [{ id: 'validate', label: 'Validate saved connection', capability: 'connection.discover', method: 'GET', path: '/user', risk: 'read' }],
      token: 'ghp_notasecretvalue1234567890',
    });
    expect(saved.status).toBe(200);
    const connection = saved.json['connection'] as { id: string };
    const originalFetch = globalThis.fetch;
    let providerStatus = 401;
    let provided: Awaited<ReturnType<typeof post>>;
    try {
      globalThis.fetch = (async (input, options) => {
        if (String(input) === 'https://api.github.com/user') return new Response(JSON.stringify(providerStatus === 200 ? { login: 'fixture' } : { message: 'Unauthenticated' }), { status: providerStatus });
        return originalFetch(input, options);
      }) as typeof fetch;
      const rejected = await post(base, `/api/cowork/requests/${request.id}`, { action: 'provide', connectionId: connection.id });
      expect(rejected.status).toBe(400);
      expect(store.getRequest(request.id)?.status).toBe('open');
      providerStatus = 200;
      provided = await post(base, `/api/cowork/requests/${request.id}`, { action: 'provide', connectionId: connection.id });
    } finally { globalThis.fetch = originalFetch; }
    expect(provided.status).toBe(200);
    expect(provided.json['answer']).toBe(`Credential saved as connection "GitHub" (id: ${connection.id})`);
    const resolved = store.getRequest(request.id)!;
    expect(resolved.status).toBe('provided');
    expect(resolved.response).toContain(connection.id);
    // The transcript references the saved connection but never the token.
    const transcript = JSON.stringify(store.messages(conv.id));
    expect(transcript).toContain(connection.id);
    expect(transcript).not.toContain('ghp_notasecretvalue1234567890');
  });

  it('scrubs pasted credentials from cowork chat history', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'Noted.']));
    const created = await post(base, '/api/cowork/agents', makeAgentInput('scrub-agent'));
    const agent = created.json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const send = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'here is the key: ghp_AAAAbbbbCCCCddddEEEEffff1111' });
    expect(send.status).toBe(202);
    await missionIdle(base, conv.id);
    const store = (serverInstance as unknown as { cowork: () => CoworkStore }).cowork();
    const transcript = JSON.stringify(store.messages(conv.id));
    expect(transcript).not.toContain('ghp_AAAAbbbbCCCCddddEEEEffff1111');
    expect(transcript).toContain('[credential removed');
  });

  it('accepts a large attachment body instead of the 1 MB route default', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'Stored it.']));
    const created = await post(base, '/api/cowork/agents', makeAgentInput('big-file-agent'));
    const agent = created.json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    // base64 inflates by 4/3, so this body is ~1.6 MB: above the 1 MB default.
    const big = Buffer.alloc(1_200_000, 3).toString('base64');
    const upload = await post(base, `/api/cowork/conversations/${conv.id}/messages`, {
      text: 'recorded a take',
      files: [{ name: 'take.wav', type: 'audio/wav', dataUrl: `data:audio/wav;base64,${big}` }],
    });
    expect(upload.status).toBe(202);
    const view = await waitFor(async () => {
      const data = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as { busy: boolean; artifacts: { name: string; size: number }[] };
      return !data.busy && data.artifacts.length ? data : undefined;
    });
    expect(view.artifacts[0]!.name).toBe('take.wav');
    expect(view.artifacts[0]!.size).toBe(1_200_000);
  });

  it('mirrors cowork questions and approvals to Telegram and accepts Telegram responses', async () => {
    const telegramCalls: { method: string; body: Record<string, unknown> }[] = [];
    const telegramFetch: TelegramFetch = async (url, init) => {
      const method = url.split('/').at(-1)!;
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
      telegramCalls.push({ method, body });
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { message_id: telegramCalls.length } }) };
    };
    const llm = new ScriptedMockLlm([
      () => 'Need a region. <tool>{"name":"ask_user","params":{"question":"Which region?","detail":"Pick a deployment target.","options":["EU","US"]}}</tool>',
      () => 'Using EU now.',
      () => 'Writes enabled now.',
    ]);
    const base = await startServer(llm, { telegramFetch });
    const created = await post(base, '/api/cowork/agents', makeAgentInput('telegram-card-agent', { allowWrites: false }));
    const agent = created.json['agent'] as { id: string; allowWrites: boolean };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const internals = serverInstance as unknown as {
      cowork: () => CoworkStore;
      handleCoworkTelegramRequestText: (conversation: CoworkConversation, text: string) => Promise<boolean>;
      sendCoworkRequestCards: (conversation: CoworkConversation) => Promise<void>;
      resolveCoworkTelegramCallback: (conversationId: string, data: string) => string;
    };
    const store = internals.cowork();
    const telegramConversation = store.updateConversation(conv.id, {
      telegram: { enabled: true, token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', chatId: '42', chatTitle: 'Ops' },
    })!;

    const sent = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'ask me before choosing' });
    expect(sent.status).toBe(202);
    const question = await waitFor(async () => {
      const request = store.requests(conv.id).find((candidate) => candidate.kind === 'question');
      const card = telegramCalls.find((call) => call.method === 'sendMessage' && String(call.body['text']).includes('Which region?') && call.body['reply_markup']);
      return request && card ? { request, card } : undefined;
    });
    expect(question.card.body['text']).toContain('Question');
    expect(question.card.body['text']).not.toContain('<tool>');
    expect(question.card.body['reply_markup']).toEqual({
      inline_keyboard: [
        [{ text: 'EU', callback_data: `cwreq:${question.request.id}:answer:0` }],
        [{ text: 'US', callback_data: `cwreq:${question.request.id}:answer:1` }],
      ],
    });
    expect(store.getRequest(question.request.id)?.telegramNotifiedAt).toBeTruthy();

    expect(await internals.handleCoworkTelegramRequestText(telegramConversation, '1')).toBe(true);
    expect(store.getRequest(question.request.id)?.status).toBe('answered');
    expect(store.getRequest(question.request.id)?.response).toBe('EU');
    await waitFor(async () => {
      const view = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as { busy: boolean; messages: { role: string; text: string }[] };
      return !view.busy && view.messages.some((message) => message.text === 'Using EU now.') ? true : undefined;
    });
    expect(telegramCalls.some((call) => call.method === 'sendMessage' && call.body['text'] === 'Recorded: EU.')).toBe(true);

    const permission = store.addRequest({ conversationId: conv.id, agentId: agent.id, kind: 'permission', title: 'Allow writes', detail: 'Edit files in the workspace.', permission: 'writes' });
    await internals.sendCoworkRequestCards(telegramConversation);
    const approvalCard = telegramCalls.find((call) => call.method === 'sendMessage' && String(call.body['text']).includes('Approval needed') && String(call.body['text']).includes('Allow writes'));
    expect(approvalCard?.body['reply_markup']).toEqual({
      inline_keyboard: [[
        { text: 'Allow', callback_data: `cwreq:${permission.id}:approve` },
        { text: 'Deny', callback_data: `cwreq:${permission.id}:deny` },
      ]],
    });
    expect(internals.resolveCoworkTelegramCallback(conv.id, `cwreq:${permission.id}:approve`)).toBe('Recorded: approved.');
    expect(store.getRequest(permission.id)?.status).toBe('approved');
    expect(store.getAgent(agent.id)?.allowWrites).toBe(true);
    await waitFor(async () => {
      const view = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as { busy: boolean; messages: { role: string; text: string }[] };
      return !view.busy && view.messages.some((message) => message.text === 'Writes enabled now.') ? true : undefined;
    });
  });

  it('pushes open request cards for a second chat that reuses the same bot token', async () => {
    const telegramCalls: { method: string; body: Record<string, unknown> }[] = [];
    const telegramFetch: TelegramFetch = async (url, init) => {
      const method = url.split('/').at(-1)!;
      // Fail polling so the single poller backs off instead of hammering a mock.
      if (method === 'getUpdates') throw new Error('offline in tests');
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
      telegramCalls.push({ method, body });
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { message_id: telegramCalls.length } }) };
    };
    const base = await startServer(new ScriptedMockLlm([() => 'noted']), { telegramFetch });
    const createdOne = await post(base, '/api/cowork/agents', makeAgentInput('ops-lead'));
    const createdTwo = await post(base, '/api/cowork/agents', makeAgentInput('ops-helper'));
    const lead = createdOne.json['agent'] as { id: string };
    const helper = createdTwo.json['agent'] as { id: string };
    const convOne = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [lead.id] })).json['conversation'] as { id: string };
    const convTwo = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [helper.id] })).json['conversation'] as { id: string };

    // The first chat claims the bot; one poller serves every linked chat.
    await post(base, `/api/cowork/conversations/${convOne.id}`, { telegram: { enabled: true, token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', chatId: '42', chatTitle: 'Ops' } });

    const store = (serverInstance as unknown as { cowork: () => CoworkStore }).cowork();
    const question = store.addRequest({ conversationId: convTwo.id, agentId: helper.id, kind: 'question', title: 'Which mirror?', detail: 'Pick a download mirror.', options: ['EU', 'US'] });

    // Linking the second chat to the same bot must still push its open cards.
    await post(base, `/api/cowork/conversations/${convTwo.id}`, { telegram: { enabled: true, token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', chatId: '43', chatTitle: 'Ops 2' } });
    await waitFor(async () => {
      const card = telegramCalls.find((call) => call.method === 'sendMessage' && String(call.body['text']).includes('Which mirror?') && call.body['reply_markup']);
      return card ? true : undefined;
    });
    const card = telegramCalls.find((call) => call.method === 'sendMessage' && String(call.body['text']).includes('Which mirror?') && call.body['reply_markup'])!;
    expect(card.body['chat_id']).toBe('43');
    expect(card.body['reply_markup']).toEqual({
      inline_keyboard: [
        [{ text: 'EU', callback_data: `cwreq:${question.id}:answer:0` }],
        [{ text: 'US', callback_data: `cwreq:${question.id}:answer:1` }],
      ],
    });
    expect(store.getRequest(question.id)?.telegramNotifiedAt).toBeTruthy();
  });

  it('accepts and actually answers a second send after the current turn', async () => {
    // First reply is delayed so the busy window is observable; the group
    // chain only produces one message.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const llm = new ScriptedMockLlm([
      // The mock's reply function may return a Promise — complete() awaits it.
      () => gate.then(() => 'finally replying') as unknown as string,
      () => 'answer to the queued message',
    ]);
    const base = await startServer(llm);
    const a = await post(base, '/api/cowork/agents', makeAgentInput('slow'));
    const b = await post(base, '/api/cowork/agents', makeAgentInput('other'));
    const agentA = a.json['agent'] as { id: string };
    const agentB = b.json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'group', memberIds: [agentA.id, agentB.id], chiefId: agentA.id })).json['conversation'] as { id: string };

    const first = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'start' });
    expect(first.status).toBe(202);
    await new Promise((r) => setTimeout(r, 150));
    const second = await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'while busy' });
    expect(second.status).toBe(202);
    expect(second.json['queued']).toBe(true);

    release();
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { role: string; text: string }[]; busy: boolean };
      return !d.busy && d.messages.some((m) => m.text === 'answer to the queued message') ? d : undefined;
    });
    // The queued message stays in the transcript.
    const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { text: string }[] };
    expect(d.messages.some((m) => m.text === 'while busy')).toBe(true);
  });

  it('cancels a turn waiting for the same agent in another chat without releasing that agent early', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const llm = new ScriptedMockLlm([
      () => { calls++; return gate.then(() => 'first finished') as unknown as string; },
      () => { calls++; return 'next finished'; },
    ]);
    const base = await startServer(llm);
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('locked-agent'))).json['agent'] as { id: string };
    const create = async () => (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const first = await create();
    const second = await create();
    try {
      await post(base, `/api/cowork/conversations/${first.id}/messages`, { text: 'first' });
      await waitFor(async () => calls === 1 ? true : undefined);
      await post(base, `/api/cowork/conversations/${second.id}/messages`, { text: 'wait for agent' });
      await post(base, `/api/cowork/conversations/${second.id}/messages`, { text: 'queued and cancelled' });
      await post(base, `/api/cowork/conversations/${second.id}/stop`, {});
      await waitFor(async () => {
        const view = await fetch(`${base}/api/cowork/conversations/${second.id}/messages`).then(r => r.json()) as { busy: boolean; queued: number };
        return !view.busy && view.queued === 0 ? true : undefined;
      });
      expect(calls).toBe(1);
      await post(base, `/api/cowork/conversations/${second.id}/messages`, { text: 'try again' });
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(calls).toBe(1);
    } finally { release(); }
    await waitFor(async () => calls === 2 ? true : undefined);
  });

  it('stores user profile and clears agent memory over HTTP', async () => {
    const llm = new ScriptedMockLlm([() => 'reply']);
    const base = await startServer(llm);
    const saved = await post(base, '/api/cowork/profile', { name: 'Ada', about: 'shipping an app', preferences: 'be brief' });
    expect(saved.status).toBe(200);
    const got = await fetch(`${base}/api/cowork/profile`).then((r) => r.json()) as { profile: Record<string, string> };
    expect(got.profile.name).toBe('Ada');
    const agents = await fetch(`${base}/api/cowork/agents`).then((r) => r.json()) as { agents: { id: string }[]; memoryCounts: Record<string, number> };
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('mem-http'))).json['agent'] as { id: string };
    void agents;
    const clear = await fetch(`${base}/api/cowork/agents/${agent.id}/memory`, { method: 'DELETE' });
    expect(clear.status).toBe(200);
    const facts = await fetch(`${base}/api/cowork/agents/${agent.id}/memory`).then((r) => r.json()) as { count: number };
    expect(facts.count).toBe(0);
  });

  it('streams partial replies and agent-created roster changes before the turn finishes', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let round = 0;
    const llm: LlmClient = {
      name: 'cowork-stream-test',
      complete: async () => 'unused',
      completeStream: async (_messages, _options, delta) => {
        if (round++ === 0) {
          const text = 'Hiring now. <tool>{"name":"team_manage","params":{"action":"create","name":"Live Scout","instructions":"Research assistant."}}</tool>';
          delta(text);
          return text;
        }
        delta('The new teammate');
        await gate;
        delta(' is ready.');
        return 'The new teammate is ready.';
      },
    };
    const base = await startServer(llm);
    const chief = (await post(base, '/api/cowork/agents', makeAgentInput('live-chief', { chiefOfStaff: true }))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [chief.id] })).json['conversation'] as { id: string };
    const controller = new AbortController();
    const response = await fetch(`${base}/api/cowork/conversations/${conv.id}/stream`, { signal: controller.signal });
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    const snapshots: any[] = [];
    const consume = (async () => {
      const decoder = new TextDecoder();
      let pending = '';
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        pending += decoder.decode(chunk.value, { stream: true });
        let boundary: number;
        while ((boundary = pending.indexOf('\n\n')) >= 0) {
          const frame = pending.slice(0, boundary); pending = pending.slice(boundary + 2);
          if (frame.startsWith('data: ')) snapshots.push(JSON.parse(frame.slice(6)));
        }
      }
    })().catch(() => {});
    try {
      await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'Hire a research teammate.' });
      await waitFor(async () => snapshots.some(s => s.progress?.text === 'The new teammate') ? true : undefined);
      expect(snapshots.some(s => s.roster?.agents.some((a: any) => a.name === 'Live Scout'))).toBe(true);
      expect(snapshots.flatMap(s => s.messages).some((m: any) => m.role === 'agent')).toBe(false);
      expect(snapshots.every(s => !s.progress || !s.progress.text.includes('<tool>'))).toBe(true);
      release();
      await waitFor(async () => snapshots.some(s => !s.busy && !s.progress && snapshots.flatMap(v => v.messages).some((m: any) => m.text === 'The new teammate is ready.')) ? true : undefined);
      const final = snapshots.flatMap(s => s.messages).filter((m: any) => m.role === 'agent');
      expect(final).toHaveLength(1);
      // The polling fallback returns the same roster changes for older clients.
      const fallback = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages?rosterRevision=-1`).then(r => r.json());
      expect(fallback.roster.agents.some((a: any) => a.name === 'Live Scout')).toBe(true);
      const unchanged = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages?rosterRevision=${fallback.rosterRevision}`).then(r => r.json());
      expect(unchanged.roster).toBeUndefined();
    } finally { release(); controller.abort(); await reader.cancel().catch(() => {}); await consume; }
  });

  it('streams incremental message pages with the after cursor', async () => {
    const llm = new ScriptedMockLlm([() => 'one reply']);
    const base = await startServer(llm);
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('cursor-agent'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'poll me' });
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { seq: number; role: string }[]; busy: boolean };
      return !d.busy && d.messages.length >= 2 ? d : undefined;
    });
    const view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { seq: number; role: string }[]; busy: boolean };
    expect(view.messages.length).toBeGreaterThanOrEqual(2);
    expect(view.busy).toBe(false);
    const after = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages?after=${view.messages[0]!.seq}`).then((r) => r.json())) as { messages: unknown[] };
    expect(after.messages.length).toBe(view.messages.length - 1);
  });

  it('wakes due follow-ups and routes teammate inbox work to the recipient chat', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'Autonomous wake handled.']));
    const sender = (await post(base, '/api/cowork/agents', makeAgentInput('wake-sender'))).json['agent'] as { id: string };
    const receiver = (await post(base, '/api/cowork/agents', makeAgentInput('wake-receiver'))).json['agent'] as { id: string };
    const senderChat = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [sender.id] })).json['conversation'] as { id: string };
    const receiverChat = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [receiver.id] })).json['conversation'] as { id: string };
    const groupChat = (await post(base, '/api/cowork/conversations', { kind: 'group', memberIds: [sender.id, receiver.id], chiefId: sender.id, title: 'Private inbox test' })).json['conversation'] as { id: string };
    const internals = serverInstance as unknown as {
      cowork: () => CoworkStore;
      coworkAutonomyTick: () => void;
      coworkRuns: Map<string, { busy: boolean; abort: AbortController; queue: never[] }>;
    };
    const store = internals.cowork();
    store.addFollowUp({ conversationId: senderChat.id, agentId: sender.id, note: 'check the finished build', dueAt: new Date(Date.now() - 1_000).toISOString() });
    const mail = store.addInbox({ fromAgentId: sender.id, toAgentId: receiver.id, conversationId: groupChat.id, text: 'review the release notes' });
    mail.createdAt = new Date(Date.now() - 30_000).toISOString();

    // A due reminder remains queued while its conversation is occupied.
    internals.coworkRuns.set(senderChat.id, { busy: true, abort: new AbortController(), queue: [] });
    internals.coworkAutonomyTick();
    expect(store.dueFollowUps()).toHaveLength(1);
    internals.coworkRuns.delete(senderChat.id);
    internals.coworkAutonomyTick();
    await waitFor(async () => {
      const senderView = await fetch(`${base}/api/cowork/conversations/${senderChat.id}/messages`).then((r) => r.json()) as { busy: boolean; messages: { role: string; text: string }[] };
      const receiverView = await fetch(`${base}/api/cowork/conversations/${receiverChat.id}/messages`).then((r) => r.json()) as { busy: boolean; messages: { role: string; text: string }[] };
      return !senderView.busy && !receiverView.busy && senderView.messages.some((message) => message.role === 'agent') && receiverView.messages.some((message) => message.role === 'agent')
        ? { senderView, receiverView }
        : undefined;
    });
    expect(store.dueFollowUps()).toHaveLength(0);
    expect(store.inboxFor(receiver.id)).toHaveLength(0);
    const recipientMessages = await fetch(`${base}/api/cowork/conversations/${receiverChat.id}/messages`).then((r) => r.json()) as { messages: { text: string }[] };
    expect(recipientMessages.messages.some((message) => message.text.includes('review the release notes'))).toBe(true);
    const groupMessages = await fetch(`${base}/api/cowork/conversations/${groupChat.id}/messages`).then((r) => r.json()) as { messages: { text: string }[] };
    expect(groupMessages.messages.some((message) => message.text.includes('review the release notes'))).toBe(false);
  });

  it('runs a mission to completion over HTTP, and unblocks a paused one', async () => {
    const llm = new ScriptedMockLlm([
      // Session 1: memory tool round, then a working status.
      () => 'Starting. <tool>{"name":"agent_memory","params":{"action":"remember","text":"mission kickoff"}}</tool>',
      () => 'Draft written. {"status":"working","progress":"created the draft document","criteriaMet":[false]}',
      // Session 2 (forced by direct call): done.
      () => 'Everything verified. {"status":"done","progress":"all criteria checked","criteriaMet":[true,true],"result":"The report is complete and saved."}',
      // Session 3 (second mission): blocked.
      () => 'Cannot continue. {"status":"blocked","progress":"looked everywhere","blocker":"need the API key"}',
      // Chat turn replying to the user's guidance.
      () => 'Thanks — I will use it.',
      // Session 4: done after guidance.
      () => 'Done with the key. {"status":"done","progress":"used the key","criteriaMet":[true],"result":"Unblocked and finished."}',
    ]);
    const base = await startServer(llm);

    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('mission-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const mission = (await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write the weekly report', criteria: ['report exists', 'numbers verified'] })).json['mission'] as { id: string; status: string };
    expect(mission.status).toBe('running');

    const runSession = (id: string): Promise<void> =>
      (serverInstance as unknown as { executeMissionSession: (id: string) => Promise<void> }).executeMissionSession(id);

    await runSession(mission.id);
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { busy: boolean };
      return !d.busy ? true : undefined;
    });
    let view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { text: string }[]; missions: { id: string; status: string; progress: string; result?: string }[] };
    const running = view.missions.find((m) => m.status === 'running');
    await runSession(running!.id);
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { busy: boolean };
      return !d.busy ? true : undefined;
    });
    view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { messages: { text: string }[]; missions: { id: string; status: string; result?: string; progress: string }[] };
    const done = view.missions.find((m) => m.id === mission.id)!;
    expect(done.status).toBe('done');
    expect(done.result).toContain('report is complete');
    expect(view.messages.some((m) => m.text.startsWith('[mission]'))).toBe(true);
    expect(view.messages.some((m) => m.text.startsWith('Mission complete'))).toBe(true);

    // A blocked mission pauses and is unblocked by a user reply.
    const blockedMission = (await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Call the weather API', criteria: ['response parsed'] })).json['mission'] as { id: string };
    await runSession(blockedMission.id);
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { busy: boolean };
      return !d.busy ? true : undefined;
    });
    let view2 = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { missions: { id: string; status: string; blockers?: string }[] };
    expect(view2.missions.find((m) => m.id === blockedMission.id)!.status).toBe('blocked');
    expect(view2.missions.find((m) => m.id === blockedMission.id)!.blockers).toContain('API key');
    await post(base, `/api/cowork/conversations/${conv.id}/messages`, { text: 'the API key is in .env' });
    await waitFor(async () => {
      const d = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { busy: boolean };
      return !d.busy ? true : undefined;
    });
    view2 = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as { missions: { id: string; status: string; guidance: string[] }[] };
    const unblocked = view2.missions.find((m) => m.id === blockedMission.id)!;
    expect(unblocked.status).toBe('running');
    expect(unblocked.guidance.some((g) => g.includes('.env'))).toBe(true);
  });

  it('stops a mission when its envelope is spent, and refuses the next one', async () => {
    let calls = 0;
    const script = [
      'Working. <tool>{"name":"agent_memory","params":{"action":"remember","text":"mission spend"}}</tool>',
      'Draft written. {"status":"working","progress":"created the draft","criteriaMet":[false]}',
    ];
    const llm: LlmClient = {
      name: 'mission-budget-mock',
      complete: async () => {
        const text = script[Math.min(calls, script.length - 1)]!;
        calls += 1;
        return text;
      },
      completeStream: async (_messages, _options, delta) => {
        const text = script[Math.min(calls, script.length - 1)]!;
        calls += 1;
        delta(text);
        return text;
      },
    };
    // An injected client has no catalog price, so the enforceable bound here is
    // charged model calls — the pool's turn ceiling stands in for money.
    const base = await startServer(llm, { coworkDelegationMaxTurns: 2 });
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('budget-mission-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const mission = (
      await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write the report', criteria: ['report exists'], budgetUsd: 1 })
    ).json['mission'] as { id: string; budget?: { maxCostUsd: number } };
    expect(mission.budget).toEqual({ maxCostUsd: 1 });

    const runSession = (id: string): Promise<void> =>
      (serverInstance as unknown as { executeMissionSession: (id: string) => Promise<void> }).executeMissionSession(id);
    const idle = () => missionIdle(base, conv.id);
    const view = () => missionView(base, conv.id);

    await runSession(mission.id);
    await idle();
    let seen = await view();
    const stopped = seen.missions.find((m) => m.id === mission.id)!;
    expect(stopped.status).toBe('failed');
    expect(stopped.result).toContain('Mission stopped');
    expect(stopped.nextWakeAt).toBeUndefined();
    expect(seen.messages.some((m) => m.text.includes('Mission stopped'))).toBe(true);
    // The envelope is live: the card can show what the mission actually spent.
    expect(typeof stopped.budgetSpentUsd).toBe('number');
    expect(calls).toBe(2);

    // The envelope lives inside the conversation's pool, so a sibling mission is
    // refused before it can spend anything of its own.
    const second = (await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write more', criteria: [], budgetUsd: 1 })).json[
      'mission'
    ] as { id: string };
    await runSession(second.id);
    await idle();
    seen = await view();
    const refused = seen.missions.find((m) => m.id === second.id)!;
    expect(refused.status).toBe('failed');
    expect(refused.result).toContain('budget');
    expect(calls).toBe(2);

    // Money cannot move a delegated-work limit that was never about money.
    const capped = await post(base, `/api/cowork/missions/${mission.id}/budget`, { budgetUsd: 5 });
    expect(capped.status).toBe(400);
    expect(String(capped.json['error'])).toContain('not about money');
    expect((await view()).missions.find((m) => m.id === mission.id)!.status).toBe('failed');
  });

  it('serves the sub-agent execution tree for a conversation', async () => {
    const base = await startServer(new ScriptedMockLlm([() => 'ok']));
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('tree-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    // The tree endpoint is a read model: any recorded worker shows up with its
    // live state, whoever recorded it.
    const internals = serverInstance as unknown as { cowork(): CoworkStore };
    internals.cowork().createSubAgent({
      conversationId: conv.id,
      parentAgentId: agent.id,
      rootAgentId: agent.id,
      spawnedBy: { agentId: agent.id, reason: 'test spawn' },
      depth: 2,
      maxDepth: 2,
      permissions: { allowShell: false, allowWrites: false, allowConfig: false, browser: false },
      skills: [],
      role: 'competitor-researcher',
      objective: 'Compare Piki POS with five competitors',
    });
    const response = await fetch(`${base}/api/cowork/conversations/${conv.id}/subagents`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { tree: { conversationId: string; nodes: { role: string; status: string; objective: string; statusReason?: string }[]; totals: { active: number; orphaned: number } } };
    expect(body.tree.conversationId).toBe(conv.id);
    expect(body.tree.nodes).toHaveLength(1);
    // The first tree read constructs the runner, whose startup sweep marks a
    // recorded-but-never-run worker orphaned — a restarted host's honest view.
    expect(body.tree.nodes[0]).toMatchObject({ role: 'competitor-researcher', status: 'orphaned', objective: 'Compare Piki POS with five competitors', statusReason: expect.stringContaining('restart') });
    expect(body.tree.totals).toMatchObject({ active: 0, orphaned: 1 });
    // Unknown conversations 404 like every other cowork route.
    const missing = await fetch(`${base}/api/cowork/conversations/nope/subagents`);
    expect(missing.status).toBe(404);
  });

  it('keeps the spent envelope of a chat across a restart', async () => {
    // Every instance in this suite shares one home. A restart means the old
    // process is gone, so stop the live instances first: a still-running server
    // keeps its own in-memory document and its background ticks write the whole
    // file back, which can erase the mission this test has just spent.
    for (const instance of servers.splice(0)) await instance.stop();
    let calls = 0;
    const llm: LlmClient = {
      name: 'restart-budget-mock',
      complete: async () => {
        calls += 1;
        return 'Still working. {"status":"working","progress":"kept going","criteriaMet":[false]}';
      },
      completeStream: async (_messages, _options, delta) => {
        calls += 1;
        const text = 'Still working. {"status":"working","progress":"kept going","criteriaMet":[false]}';
        delta(text);
        return text;
      },
    };
    const internalsOf = () =>
      serverInstance as unknown as {
        executeMissionSession: (id: string) => Promise<void>;
        cowork: () => CoworkStore;
        missionAccountFor: (mission: CoworkMission) => BudgetAccount;
      };
    const base = await startServer(llm, { coworkDelegationMaxCostUsd: 1 });
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('restart-mission-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const mission = (
      await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write the report', criteria: [], budgetUsd: 1 })
    ).json['mission'] as { id: string };
    // An injected client has no catalog price, so spend the mission's dollar the
    // way a priced call would have.
    internalsOf().missionAccountFor(internalsOf().cowork().getMission(mission.id)!).charge({ costUsd: 1 });
    // A settled session is what writes the envelope down.
    await internalsOf().executeMissionSession(mission.id);
    await missionIdle(base, conv.id);
    expect((await missionView(base, conv.id)).missions.find((m) => m.id === mission.id)!.budgetSpentUsd).toBe(1);

    // Restart: a new server over the same home, with a *larger* configured
    // default. The saved grant and its spend win — a restart must not hand the
    // chat a fresh allowance, and a config change must not reopen a spent one.
    const restarted = await startServer(llm, { coworkDelegationMaxCostUsd: 100 });
    const after = await missionView(restarted, conv.id);
    expect(after.missions.find((m) => m.id === mission.id)!.budgetSpentUsd).toBe(1);
    const second = (await post(restarted, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write more', criteria: [] })).json[
      'mission'
    ] as { id: string };
    await internalsOf().executeMissionSession(second.id);
    await missionIdle(restarted, conv.id);
    const refused = (await missionView(restarted, conv.id)).missions.find((m) => m.id === second.id)!;
    expect(refused.status).toBe('failed');
    expect(refused.result).toContain('budget');
    expect(calls).toBe(0);

    // And the mission's own spend came back with it: re-granting exactly what it
    // already spent is refused, which only holds if the restored account carries
    // the dollar rather than merely displaying it.
    const sameMoney = await post(restarted, `/api/cowork/missions/${mission.id}/budget`, { budgetUsd: 1 });
    expect(sameMoney.status).toBe(400);
    expect(String(sameMoney.json['error'])).toContain('would not buy another turn');
  });

  it('lets a spent mission be given more money and resume', async () => {
    let calls = 0;
    const script = [
      'Working. <tool>{"name":"agent_memory","params":{"action":"remember","text":"after the raise"}}</tool>',
      'Draft written. {"status":"working","progress":"created the draft","criteriaMet":[false]}',
    ];
    const llm: LlmClient = {
      name: 'mission-raise-mock',
      complete: async () => {
        const text = script[Math.min(calls, script.length - 1)]!;
        calls += 1;
        return text;
      },
      completeStream: async (_messages, _options, delta) => {
        const text = script[Math.min(calls, script.length - 1)]!;
        calls += 1;
        delta(text);
        return text;
      },
    };
    // A pool of exactly the mission's grant, so the raise has to reach the pool
    // too — a grant the pool could not cover would refuse the next session.
    const base = await startServer(llm, { coworkDelegationMaxCostUsd: 1 });
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('raised-mission-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const mission = (
      await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Write the report', criteria: [], budgetUsd: 1 })
    ).json['mission'] as { id: string };

    const internals = serverInstance as unknown as {
      executeMissionSession: (id: string) => Promise<void>;
      cowork: () => CoworkStore;
      missionAccountFor: (mission: CoworkMission) => BudgetAccount;
    };
    // An injected client has no catalog price, so put the envelope exactly where
    // a real dollar of spend leaves it: the mission's own ceiling (and, through
    // it, the pool above).
    internals.missionAccountFor(internals.cowork().getMission(mission.id)!).charge({ costUsd: 1 });

    await internals.executeMissionSession(mission.id);
    await missionIdle(base, conv.id);
    let seen = await missionView(base, conv.id);
    const stopped = seen.missions.find((m) => m.id === mission.id)!;
    expect(stopped.status).toBe('failed');
    expect(stopped.stoppedForBudget).toBe(true);
    expect(calls).toBe(0);

    // A ceiling that does not clear what it already spent buys nothing.
    const tooSmall = await post(base, `/api/cowork/missions/${mission.id}/budget`, { budgetUsd: 1 });
    expect(tooSmall.status).toBe(400);
    expect(String(tooSmall.json['error'])).toContain('would not buy another turn');
    expect((await missionView(base, conv.id)).missions.find((m) => m.id === mission.id)!.status).toBe('failed');

    const raised = await post(base, `/api/cowork/missions/${mission.id}/budget`, { budgetUsd: 2 });
    expect(raised.status).toBe(200);
    expect((raised.json['mission'] as { status: string; budget?: { maxCostUsd: number } }).status).toBe('running');
    expect((raised.json['mission'] as { budget: { maxCostUsd: number } }).budget.maxCostUsd).toBe(2);
    expect(raised.json['poolRaisedUsd']).toBeCloseTo(1);

    // The resume is real: the next session runs instead of refusing again.
    await internals.executeMissionSession(mission.id);
    await missionIdle(base, conv.id);
    seen = await missionView(base, conv.id);
    const resumed = seen.missions.find((m) => m.id === mission.id)!;
    expect(calls).toBe(2);
    expect(resumed.status).toBe('running');
    expect(resumed.stoppedForBudget).toBe(false);
    expect(seen.messages.some((m) => m.text.includes('Budget raised to $2.00'))).toBe(true);
    expect(seen.messages.some((m) => m.text.startsWith('[mission]'))).toBe(true);
  });

  it('aborts an active mission when it is cancelled and does not schedule a retry', async () => {
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    let observedAbort = false;
    const llm: LlmClient = {
      name: 'cancel-mission-test',
      complete: async () => 'unused',
      completeStream: async (_messages, options, delta) => {
        delta('Working on the mission…');
        entered();
        await new Promise<void>((_resolve, reject) => {
          const abort = () => {
            observedAbort = true;
            reject(options.signal?.reason ?? new Error('aborted'));
          };
          if (options.signal?.aborted) abort();
          else options.signal?.addEventListener('abort', abort, { once: true });
        });
        return 'unreachable';
      },
    };
    const base = await startServer(llm);
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('mission-cancel-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const mission = (await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Wait for cancellation', criteria: ['never reached'] })).json['mission'] as { id: string };
    const run = (serverInstance as unknown as { executeMissionSession: (id: string) => Promise<void> }).executeMissionSession(mission.id);

    await started;
    const cancelled = await fetch(`${base}/api/cowork/missions/${mission.id}`, { method: 'DELETE' });
    expect(cancelled.status).toBe(200);
    await run;

    const view = await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((response) => response.json()) as {
      busy: boolean;
      missions: { id: string; status: string; nextWakeAt?: string }[];
      messages: { text: string }[];
    };
    const saved = view.missions.find((item) => item.id === mission.id)!;
    expect(observedAbort).toBe(true);
    expect(view.busy).toBe(false);
    expect(saved.status).toBe('cancelled');
    expect(saved.nextWakeAt).toBeUndefined();
    expect(view.messages.some((message) => message.text === 'Mission cancelled by the user.')).toBe(true);
  });

  it('keeps nativeTask mission working across sessions and preserves conversation context', async () => {
    const store = new CoworkStore(path.join(tempHome('mission-native-ctx'), 'cowork.json'));
    const memory = new CoworkMemory(path.join(tempHome('mission-native-mem'), 'memory'));
    const agent = store.saveAgent(makeAgentInput('native-mission-worker'));
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const taggedDir = tempHome('mission-tagged-folder');
    store.addFolder({ conversationId: conv.id, path: taggedDir, label: 'ClientRepo' });
    store.addTodo({ conversationId: conv.id, agentId: agent.id, text: 'Verify API contract' });
    const mission = store.createMission({ conversationId: conv.id, agentId: agent.id, goal: 'Build API integration', criteria: ['schema valid', 'tests green'] });

    let capturedInstructions = '';
    const nativeClient: LlmClient = {
      name: 'native-mission-mock',
      complete: async () => { throw new Error('should use nativeTask'); },
      nativeTask: {
        runTurn: async (turnInput) => {
          capturedInstructions = turnInput.instructions ?? '';
          await turnInput.onThread?.('thr-mission-1');
          await turnInput.onTurn?.('turn-1');
          await turnInput.onEvent?.('item/completed', {
            item: {
              type: 'agentMessage',
              id: 'msg-1',
              text: 'Schema validated. {"status":"working","progress":"validated schema, next run tests","criteriaMet":[true,false]}',
            },
          });
          return { status: 'completed', threadId: 'thr-mission-1', turnId: 'turn-1' };
        },
      },
    };
    const result = await runMissionSession({
      mission,
      agent,
      deps: {
        agents: [agent],
        store,
        memory,
        resolveLlm: () => nativeClient,
        toolContext: () => ({ guard: { activeWritableRoot: taggedDir } }) as unknown as ToolContext,
        autoLearn: false,
      },
      append: (m) => store.appendMessage(conv.id, m),
    });

    expect(result.status).toBe('working');
    expect(result.criteriaMet).toEqual([true, false]);
    expect(capturedInstructions).toContain('ClientRepo');
    expect(capturedInstructions).toContain('Verify API contract');
    expect(capturedInstructions).toContain('MUST end your final reply with the exact single-line JSON status object');
  });

  it('pauses and resumes missions over HTTP, unblocks via request card, and avoids double replies', async () => {
    let llmCalls = 0;
    const llm = new ScriptedMockLlm([
      () => {
        llmCalls++;
        return 'Need permission first. <tool>{"name":"ask_user","params":{"question":"Deploy to staging or prod?","options":["staging","prod"]}}</tool>';
      },
      () => {
        llmCalls++;
        return 'Finished after guidance. {"status":"done","progress":"deployed to staging","criteriaMet":[true],"result":"Deployed to staging."}';
      },
    ]);
    const base = await startServer(llm);
    const agent = (await post(base, '/api/cowork/agents', makeAgentInput('mission-card-worker'))).json['agent'] as { id: string };
    const conv = (await post(base, '/api/cowork/conversations', { kind: 'dm', memberIds: [agent.id] })).json['conversation'] as { id: string };
    const created = (await post(base, `/api/cowork/conversations/${conv.id}/missions`, { goal: 'Deploy service', criteria: ['deployed'] })).json['mission'] as { id: string; status: string };
    expect(created.status).toBe('running');

    // Pause and resume over HTTP.
    const paused = await post(base, `/api/cowork/missions/${created.id}/pause`, {});
    expect(paused.status).toBe(200);
    expect((paused.json['mission'] as { status: string }).status).toBe('paused');

    const resumed = await post(base, `/api/cowork/missions/${created.id}/resume`, { guidance: 'prefer staging' });
    expect(resumed.status).toBe(200);
    expect((resumed.json['mission'] as { status: string; guidance: string[] }).status).toBe('running');
    expect((resumed.json['mission'] as { guidance: string[] }).guidance).toContain('prefer staging');

    // Run session 1 -> posts ask_user card and pauses mission as blocked.
    const runSession = (id: string): Promise<void> =>
      (serverInstance as unknown as { executeMissionSession: (id: string) => Promise<void> }).executeMissionSession(id);
    await runSession(created.id);
    await missionIdle(base, conv.id);
    let view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as {
      missions: { id: string; status: string; guidance: string[] }[];
      requests: { id: string; kind: string; status: string }[];
    };
    expect(view.missions.find((m) => m.id === created.id)!.status).toBe('blocked');
    const card = view.requests.find((r) => r.kind === 'question' && r.status === 'open')!;
    expect(card).toBeTruthy();

    // Resolving the card unblocks the mission directly without triggering a normal chat turn.
    const callsBeforeResolve = llmCalls;
    const resolved = await post(base, `/api/cowork/requests/${card.id}`, { action: 'answer', response: 'staging' });
    expect(resolved.status).toBe(200);
    view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as typeof view;
    const afterResolve = view.missions.find((m) => m.id === created.id)!;
    expect(afterResolve.status).toBe('running');
    expect(afterResolve.guidance.some((g) => g.includes('staging'))).toBe(true);
    expect(llmCalls).toBe(callsBeforeResolve);

    // Next session completes the mission cleanly.
    await runSession(created.id);
    await missionIdle(base, conv.id);
    view = (await fetch(`${base}/api/cowork/conversations/${conv.id}/messages`).then((r) => r.json())) as typeof view;
    expect(view.missions.find((m) => m.id === created.id)!.status).toBe('done');
  });
});

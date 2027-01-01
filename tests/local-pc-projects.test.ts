import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoworkMemory } from '../src/cowork/memory.js';
import { runConversationTurn } from '../src/cowork/runner.js';
import type { CoworkStore } from '../src/cowork/store.js';
import { LlmError, type LlmClient, type LlmMessage, type LlmOptions, type LlmTurnResult } from '../src/llm/llm.js';
import type { LocalLinkHub } from '../src/peer/local-link-hub.js';
import { GituServer } from '../src/server/server.js';

interface TestNode {
  root: string;
  settingsDir: string;
  workspaceDir: string;
  sessionsDir: string;
  cwdDir: string;
  server: GituServer;
  origin: string;
}

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

async function createNode(name: string, llm?: LlmClient): Promise<TestNode> {
  const root = makeTempDir(`gitu-laptop-${name}-`);
  const settingsDir = path.join(root, 'Settings');
  const workspaceDir = path.join(root, 'Workspace');
  const sessionsDir = path.join(root, 'Sessions');
  const cwdDir = path.join(root, 'Project');
  const coworkPath = path.join(root, 'Cowork', 'cowork.json');
  mkdirSync(settingsDir, { recursive: true });
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(sessionsDir, { recursive: true });
  mkdirSync(cwdDir, { recursive: true });
  writeFileSync(path.join(cwdDir, 'package.json'), JSON.stringify({ name: `test-${name}`, private: true }));

  const server = new GituServer({
    host: '127.0.0.1',
    port: 0,
    cwd: cwdDir,
    passwordRequired: false,
    autoInstallLsp: false,
    localLinkSettingsDir: settingsDir,
    localLinkWorkspaceDir: workspaceDir,
    localLinkForbiddenDirs: [settingsDir, sessionsDir],
    localLinkAutoStart: true,
    coworkStorePath: coworkPath,
    ...(llm ? { llm } : {}),
  });

  const port = await server.start();
  return {
    root,
    settingsDir,
    workspaceDir,
    sessionsDir,
    cwdDir,
    server,
    origin: `http://127.0.0.1:${port}`,
  };
}

async function apiJson<T = Record<string, unknown>>(
  origin: string,
  route: string,
  init: RequestInit = {},
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${origin}${route}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

async function pairNodes(cloud: TestNode, local: TestNode, deviceName = 'My Laptop'): Promise<string> {
  const codeRes = await apiJson<{ ok: boolean; bundle: string }>(cloud.origin, '/api/local-link/pair-code', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  expect(codeRes.status).toBe(200);
  expect(codeRes.data.ok).toBe(true);

  const connRes = await apiJson<{ ok: boolean; client: { connected: boolean; peerId?: string } }>(
    local.origin,
    '/api/local-link/connect',
    {
      method: 'POST',
      body: JSON.stringify({ bundle: codeRes.data.bundle, deviceName }),
    },
  );
  expect(connRes.status).toBe(200);
  expect(connRes.data.ok).toBe(true);
  expect(connRes.data.client.connected).toBe(true);
  return connRes.data.client.peerId!;
}

describe('Local PC (laptop) cloud projects', () => {
  const cleanupNodes: TestNode[] = [];

  afterEach(async () => {
    for (const node of cleanupNodes.splice(0)) {
      await node.server.stop().catch(() => {});
      try {
        rmSync(node.root, { recursive: true, force: true });
      } catch {
        /* ignore transient locks in temp dir cleanup */
      }
    }
  }, 30_000);

  it('registers a laptop folder as a cloud project, shares it via Local Link, and browses/edits files through the cloud server', { timeout: 60_000 }, async () => {
    const cloud = await createNode('cloud');
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(path.join(laptopFolder, 'src'), { recursive: true });
    writeFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'export const answer = 41;\n');

    const peerId = await pairNodes(cloud, local, 'My Laptop');

    // Register the laptop folder as a project on the cloud server.
    const addRes = await apiJson<{
      path: string;
      name: string;
      external: boolean;
      localPc: boolean;
      peerId: string;
      deviceName: string;
      online: boolean;
    }>(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });
    expect(addRes.status).toBe(200);
    expect(addRes.data.path).toBe(laptopFolder);
    expect(addRes.data.name).toBe('LaptopApp');
    expect(addRes.data.external).toBe(true);
    expect(addRes.data.localPc).toBe(true);
    expect(addRes.data.peerId).toBe(peerId);
    expect(addRes.data.deviceName).toBe('My Laptop');
    expect(addRes.data.online).toBe(true);

    // The folder was pushed into the laptop's shared folders over Local Link.
    await expect
      .poll(
        async () => {
          const st = await apiJson<{ client: { sharedFolders: string[] } }>(local.origin, '/api/local-link/status');
          return st.data.client.sharedFolders.some((f) => f.toLowerCase() === laptopFolder.toLowerCase());
        },
        { timeout: 8000 },
      )
      .toBe(true);

    // It appears in the cloud project list with laptop metadata.
    const listRes = await apiJson<{ projects: Array<Record<string, unknown>> }>(cloud.origin, '/api/projects');
    const listed = listRes.data.projects.find((p) => String(p['path']).toLowerCase() === laptopFolder.toLowerCase());
    expect(listed).toMatchObject({
      name: 'LaptopApp',
      external: true,
      localPc: true,
      peerId,
      deviceName: 'My Laptop',
      online: true,
    });

    // File browser through the cloud server is proxied to the laptop.
    const rootRes = await apiJson<{
      root: string;
      path: string;
      writable: boolean;
      entries: Array<{ name: string; path: string; directory: boolean }>;
    }>(cloud.origin, `/api/mobile/files?root=${encodeURIComponent(laptopFolder)}&path=`);
    expect(rootRes.status).toBe(200);
    expect(rootRes.data.root).toBe(laptopFolder);
    expect(rootRes.data.entries.map((e) => e.name)).toEqual(['src']);
    expect(rootRes.data.entries[0]!.directory).toBe(true);
    expect(rootRes.data.writable).toBe(false);

    const fileRes = await apiJson<{ path: string; content: string; revision: string; writable: boolean }>(
      cloud.origin,
      `/api/mobile/files?root=${encodeURIComponent(laptopFolder)}&path=${encodeURIComponent('src/index.ts')}`,
    );
    expect(fileRes.status).toBe(200);
    expect(fileRes.data.path).toBe('src/index.ts');
    expect(fileRes.data.content).toBe('export const answer = 41;\n');
    expect(fileRes.data.writable).toBe(false);
    expect(fileRes.data.revision).toMatch(/^[a-f0-9]{64}$/);

    // Writes are refused until the laptop allows them.
    const blockedWrite = await apiJson<{ error?: string }>(cloud.origin, '/api/mobile/files', {
      method: 'PUT',
      body: JSON.stringify({
        root: laptopFolder,
        path: 'src/index.ts',
        content: 'export const answer = 0;\n',
        revision: fileRes.data.revision,
        approved: true,
      }),
    });
    expect(blockedWrite.status).toBe(400);
    expect(String(blockedWrite.data.error)).toContain('allowWrites');
    expect(readFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 41;\n');

    // Allow writes on the laptop, then save through the cloud server.
    const policyRes = await apiJson(local.origin, '/api/local-link/policy', {
      method: 'PATCH',
      body: JSON.stringify({ allowWrites: true }),
    });
    expect(policyRes.status).toBe(200);

    const saveRes = await apiJson<{ ok: boolean; revision: string }>(cloud.origin, '/api/mobile/files', {
      method: 'PUT',
      body: JSON.stringify({
        root: laptopFolder,
        path: 'src/index.ts',
        content: 'export const answer = 42;\n',
        revision: fileRes.data.revision,
        approved: true,
      }),
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.data.ok).toBe(true);
    expect(readFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 42;\n');

    // A stale revision is rejected instead of overwriting newer edits.
    const staleRes = await apiJson<{ error?: string }>(cloud.origin, '/api/mobile/files', {
      method: 'PUT',
      body: JSON.stringify({
        root: laptopFolder,
        path: 'src/index.ts',
        content: 'stale',
        revision: fileRes.data.revision,
        approved: true,
      }),
    });
    expect(staleRes.status).toBe(400);
    expect(String(staleRes.data.error)).toContain('changed');

    // The cloud coding runtime now executes on an online linked laptop folder over Local Link
    // (returns 202 with remotePeer when an LLM is available, or 400 only if no model provider is configured).
    const runRes = await apiJson<{ runId?: string; remotePeer?: string; error?: string }>(cloud.origin, '/api/runs', {
      method: 'POST',
      body: JSON.stringify({ goal: 'Edit index.ts', projectPath: laptopFolder }),
    });
    expect(String(runRes.data.error ?? '')).not.toContain('can only execute on the cloud server');
    if (runRes.status === 202) {
      expect(runRes.data.runId).toBeTruthy();
      expect(runRes.data.remotePeer).toBe('My Laptop');
    }

    // Removing the project unregisters it without touching the laptop files.
    const delRes = await apiJson(cloud.origin, '/api/projects', {
      method: 'DELETE',
      body: JSON.stringify({ path: laptopFolder }),
    });
    expect(delRes.status).toBe(200);
    expect(readFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 42;\n');
    const afterDel = await apiJson<{ projects: Array<Record<string, unknown>> }>(cloud.origin, '/api/projects');
    expect(afterDel.data.projects.some((p) => String(p['path']).toLowerCase() === laptopFolder.toLowerCase())).toBe(false);
  });

  it('rejects a laptop folder when no Local PC is linked and lists offline peers as offline', { timeout: 60_000 }, async () => {
    const cloud = await createNode('cloud');
    cleanupNodes.push(cloud);

    const unmatched = await apiJson<{ error?: string }>(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: 'C:\\Users\\Nobody\\LaptopApp' }),
    });
    expect(unmatched.status).toBe(400);
    expect(String(unmatched.data.error)).toContain('Local PC');

    const local = await createNode('local');
    cleanupNodes.push(local);
    const peerId = await pairNodes(cloud, local, 'Offline Soon');
    const laptopFolder = path.join(local.root, 'OfflineApp');
    mkdirSync(laptopFolder, { recursive: true });
    const added = await apiJson<{ localPc: boolean }>(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });
    expect(added.status).toBe(200);
    expect(added.data.localPc).toBe(true);

    // Disconnect the laptop: the saved project stays listed but marked offline.
    await apiJson(local.origin, '/api/local-link/disconnect', {
      method: 'POST',
      body: JSON.stringify({ clearConfig: true }),
    });
    await expect
      .poll(
        async () => {
          const list = await apiJson<{ projects: Array<Record<string, unknown>> }>(cloud.origin, '/api/projects');
          const found = list.data.projects.find((p) => String(p['path']).toLowerCase() === laptopFolder.toLowerCase());
          return found ? found['online'] : undefined;
        },
        { timeout: 8000 },
      )
      .toBe(false);

    // Asking for the folder on the now-offline peer explains the state.
    const offlineAdd = await apiJson<{ error?: string }>(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: path.join(local.root, 'OtherLaptopFolder'), peerId }),
    });
    expect(offlineAdd.status).toBe(400);
    expect(String(offlineAdd.data.error)).toContain('offline');
  });

  it('briefs the Cloud Agent about laptop projects and serves local_pc reads through the link', { timeout: 60_000 }, async () => {
    const cloud = await createNode('cloud');
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(path.join(laptopFolder, 'src'), { recursive: true });
    writeFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'export const answer = 41;\n');
    const peerId = await pairNodes(cloud, local, 'My Laptop');
    const addRes = await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });
    expect(addRes.status).toBe(200);

    const svc = cloud.server as unknown as {
      cowork: () => CoworkStore;
      coworkToolContext: (agent: unknown) => unknown;
      coworkMemory: () => CoworkMemory;
      localLinkHub: LocalLinkHub;
      linkedLaptopProjects: () => Array<{ name: string; path: string; deviceName?: string; online: boolean }>;
    };
    const store = svc.cowork();
    const agent = store.saveAgent({
      name: 'CloudCoder',
      systemPrompt: 'You are a Cloud Agent.',
      allowShell: true,
      allowWrites: true,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const trigger = store.appendMessage(conv.id, { role: 'user', via: 'web', text: 'Inspect my laptop project.' });

    // Tagging a laptop folder to the conversation is accepted and stored with a laptop label.
    const folderRes = await apiJson<{ ok: boolean; folder: { path: string; label: string } }>(
      cloud.origin,
      `/api/cowork/conversations/${conv.id}/folders`,
      { method: 'POST', body: JSON.stringify({ path: laptopFolder }) },
    );
    expect(folderRes.status).toBe(200);
    expect(folderRes.data.ok).toBe(true);
    expect(folderRes.data.folder.path.toLowerCase()).toBe(laptopFolder.toLowerCase());
    expect(folderRes.data.folder.label).toContain('My Laptop');

    let round = 0;
    const seenRequests: string[] = [];
    const llm: LlmClient = {
      name: 'mock-laptop',
      complete: async () => '',
      completeTurn: async (messages): Promise<LlmTurnResult> => {
        round += 1;
        const joined = messages
          .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
          .join('\n');
        seenRequests.push(joined);
        if (round === 1) {
          expect(joined).toContain('LOCAL PC PROJECTS');
          expect(joined).toContain(laptopFolder);
          expect(joined).toContain('My Laptop');
          expect(joined).toContain('TAGGED LAPTOP FOLDERS');
          // local_pc is offered because a Local PC peer is paired.
          return {
            kind: 'tool_calls',
            calls: [
              {
                id: 'c1',
                name: 'local_pc',
                arguments: { action: 'read_file', path: path.join(laptopFolder, 'src', 'index.ts'), peer: peerId },
              },
            ],
            metadata: {},
          };
        }
        expect(joined).toContain('export const answer = 41;');
        return {
          kind: 'text',
          text: 'Read the laptop file.\n<cowork_state>done</cowork_state>',
          metadata: {},
        };
      },
    };

    await runConversationTurn({
      conversation: conv,
      history: [trigger],
      trigger,
      append: (m) => store.appendMessage(conv.id, m),
      deps: {
        agents: store.listAgents(),
        resolveLlm: () => llm,
        toolContext: (a) => svc.coworkToolContext(a) as never,
        store,
        memory: svc.coworkMemory(),
        browser: false,
        autoLearn: false,
        localLink: svc.localLinkHub.asBridge(),
        localPcProjects: () => svc.linkedLaptopProjects(),
      },
    });

    expect(seenRequests).toHaveLength(2);
  });

  it('tags nested files inside an added Local PC project without duplicating projects', { timeout: 60_000 }, async () => {
    const cloud = await createNode('cloud');
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'AppSuite');
    mkdirSync(path.join(laptopFolder, 'docs'), { recursive: true });
    const nestedFile = path.join(laptopFolder, 'docs', 'spec.md');
    writeFileSync(nestedFile, '# Spec\n');
    const peerId = await pairNodes(cloud, local, 'Work Laptop');
    await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });

    const svc = cloud.server as unknown as { cowork: () => CoworkStore };
    const store = svc.cowork();
    const agent = store.saveAgent({ name: 'DocsLead', systemPrompt: 'Docs.' });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    const tagRes = await apiJson<{ ok: boolean; folder: { path: string; label: string } }>(
      cloud.origin,
      `/api/cowork/conversations/${conv.id}/folders`,
      { method: 'POST', body: JSON.stringify({ path: nestedFile }) },
    );
    expect(tagRes.status).toBe(200);
    expect(tagRes.data.ok).toBe(true);
    expect(tagRes.data.folder.path.toLowerCase()).toBe(nestedFile.toLowerCase());
    expect(tagRes.data.folder.label).toContain('spec.md');
    expect(tagRes.data.folder.label).toContain('Work Laptop');

    const projRes = await apiJson<{ projects: Array<{ path: string }> }>(cloud.origin, '/api/projects');
    expect(projRes.status).toBe(200);
    expect(projRes.data.projects.filter((p) => p.path.toLowerCase().includes('spec.md'))).toHaveLength(0);
  });

  async function waitForRun(
    origin: string,
    runId: string,
    timeoutMs = 20_000,
  ): Promise<{ status: string; events: Array<{ text: string }>; session: Record<string, unknown> }> {
    const deadline = Date.now() + timeoutMs;
    let last: { status: string; events: Array<{ text: string }>; session: Record<string, unknown> } = {
      status: 'running',
      events: [],
      session: {},
    };
    while (Date.now() < deadline) {
      const page = await apiJson<{
        session: Record<string, unknown>;
        events: Array<{ text: string }>;
      }>(origin, `/api/mobile/runs/${runId}/events?after=-1&framesAfter=-1`);
      expect(page.status).toBe(200);
      last = {
        status: String(page.data.session?.['status'] ?? ''),
        events: page.data.events ?? [],
        session: page.data.session ?? {},
      };
      if (last.status && last.status !== 'running' && last.status !== 'waiting_for_model') return last;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return last;
  }

  it('runs cloud coding turns on a linked laptop with native tools and maps file/search params', { timeout: 60_000 }, async () => {
    const seenMessageSnapshots: LlmMessage[][] = [];
    const seenOpts: LlmOptions[] = [];
    let round = 0;
    const llm: LlmClient = {
      name: 'mock-native',
      complete: async () => '',
      completeTurnStream: async (messages, opts, onDelta): Promise<LlmTurnResult> => {
        round += 1;
        seenMessageSnapshots.push(messages.map((m) => ({ ...m })));
        seenOpts.push(opts);
        if (round === 1) {
          expect(opts.protocolMode).toBe('native');
          expect(opts.toolChoice).toBe('auto');
          expect((opts.tools ?? []).map((tool) => tool.name)).toEqual([
            'list_files',
            'read_file',
            'search_files',
            'write_file',
            'edit_file',
            'run_command',
          ]);
          return {
            kind: 'tool_calls',
            calls: [{ id: 'c1', name: 'list_files', arguments: { path: '.' } }],
            metadata: {},
          };
        }
        if (round === 2) {
          return {
            kind: 'tool_calls',
            calls: [
              // Numeric args may arrive as strings from text-parsed calls; the
              // server must coerce startLine/endLine into the peer's offset/limit.
              { id: 'c2', name: 'read_file', arguments: { path: 'src/index.ts', startLine: '1', endLine: '2' } },
              { id: 'c3', name: 'search_files', arguments: { query: 'answer', path: '.' } },
            ],
            metadata: {},
          };
        }
        if (round === 3) {
          return {
            kind: 'tool_calls',
            calls: [
              {
                id: 'c4',
                name: 'edit_file',
                arguments: { path: 'src/index.ts', oldText: 'answer = 41', newText: 'answer = 42' },
              },
              { id: 'c5', name: 'write_file', arguments: { path: 'notes/out.txt', content: 'hello laptop' } },
              { id: 'c6', name: 'run_command', arguments: { command: 'echo remote-ok', cwd: '.' } },
            ],
            metadata: {},
          };
        }
        const final = 'Updated src/index.ts on your laptop.';
        onDelta(final);
        return { kind: 'text', text: final, metadata: {} };
      },
    };

    const cloud = await createNode('cloud', llm);
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(path.join(laptopFolder, 'src'), { recursive: true });
    writeFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'export const answer = 41;\n');
    writeFileSync(path.join(laptopFolder, 'README.md'), '# LaptopApp\nThis is the answer key.\n');

    const peerId = await pairNodes(cloud, local, 'My Laptop');
    const addRes = await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });
    expect(addRes.status).toBe(200);

    const policyRes = await apiJson(local.origin, '/api/local-link/policy', {
      method: 'PATCH',
      body: JSON.stringify({ allowWrites: true, allowCommands: true }),
    });
    expect(policyRes.status).toBe(200);

    const runRes = await apiJson<{ runId?: string; remotePeer?: string }>(cloud.origin, '/api/runs', {
      method: 'POST',
      body: JSON.stringify({ goal: 'Fix the answer on my laptop', projectPath: laptopFolder, mode: 'agent' }),
    });
    expect(runRes.status).toBe(202);
    expect(runRes.data.remotePeer).toBe('My Laptop');
    const runId = runRes.data.runId!;

    const finished = await waitForRun(cloud.origin, runId);
    expect(finished.status).toBe('completed');
    const eventTexts = finished.events.map((event) => event.text);
    expect(eventTexts.join('\n')).not.toContain('DSML');
    expect(eventTexts.some((text) => text.startsWith('run list '))).toBe(true);
    expect(eventTexts.some((text) => text.startsWith('run read '))).toBe(true);
    expect(eventTexts.some((text) => text.startsWith('run edit '))).toBe(true);
    expect(eventTexts.some((text) => /^lines\s+src\/index\.ts\s+\+1\s+-1\s+lines/.test(text))).toBe(true);
    expect(eventTexts.some((text) => /^ok edit src\/index\.ts \(\d+ms\)$/.test(text))).toBe(true);
    expect(eventTexts.some((text) => text.startsWith('out '))).toBe(true);
    expect(eventTexts.some((text) => text.startsWith('error '))).toBe(false);
    expect(eventTexts.some((text) => text === 'say Updated src/index.ts on your laptop.')).toBe(true);

    // Tool outputs from the laptop actually reached the model.
    const afterList = seenMessageSnapshots[1]!;
    const lastAfterList = afterList[afterList.length - 1]!;
    expect(lastAfterList.role).toBe('tool');
    expect(String(lastAfterList.content)).toContain('src');
    expect(String(lastAfterList.content)).toContain('README.md');

    // `query` is forwarded as `pattern`, string line numbers map to offset/limit.
    const afterReadSearch = seenMessageSnapshots[2]!;
    const toolResults = afterReadSearch
      .filter((m) => m.role === 'tool')
      .map((m) => String(m.content))
      .join('\n---\n');
    expect(toolResults).toContain('export const answer = 41;');
    expect(toolResults).not.toContain('offset must');
    expect(toolResults).toMatch(/index\.ts|README\.md/);

    const afterEdits = seenMessageSnapshots[3]!
      .filter((m) => m.role === 'tool')
      .map((m) => String(m.content))
      .join('\n---\n');
    expect(afterEdits).toContain('remote-ok');
    expect(afterEdits).not.toContain('ERROR:');

    // The edits and write landed on the laptop's real filesystem.
    expect(readFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 42;\n');
    expect(readFileSync(path.join(laptopFolder, 'notes', 'out.txt'), 'utf8')).toBe('hello laptop');
    expect(seenOpts.every((opts) => opts.protocolMode === 'native')).toBe(true);
  });

  it('executes spaced DSML tool calls from a text reply on the laptop without leaking markup', { timeout: 60_000 }, async () => {
    const seenMessageSnapshots: LlmMessage[][] = [];
    const dsml =
      'Let me look at your laptop files first.\n' +
      '< | DSML | calls>\n' +
      '< | DSML | invoke name="list_files">\n' +
      '  < | DSML | parameter name="path" string="true">.</ | DSML | parameter>\n' +
      '</ | DSML | invoke>\n' +
      '</ | DSML | calls>';
    let round = 0;
    const llm: LlmClient = {
      name: 'mock-dsml',
      complete: async () => '',
      completeTurnStream: async (messages, opts, onDelta): Promise<LlmTurnResult> => {
        round += 1;
        seenMessageSnapshots.push(messages.map((m) => ({ ...m })));
        if (round === 1) {
          expect(opts.protocolMode).toBe('native');
          for (let i = 0; i < dsml.length; i += 5) onDelta(dsml.slice(i, i + 5));
          return { kind: 'text', text: dsml, metadata: {} };
        }
        onDelta('Listed ');
        onDelta('the laptop folder.');
        return { kind: 'text', text: 'Listed the laptop folder.', metadata: {} };
      },
    };

    const cloud = await createNode('cloud', llm);
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(path.join(laptopFolder, 'src'), { recursive: true });
    writeFileSync(path.join(laptopFolder, 'src', 'index.ts'), 'export const answer = 41;\n');
    const peerId = await pairNodes(cloud, local, 'My Laptop');
    const addRes = await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });
    expect(addRes.status).toBe(200);

    const runRes = await apiJson<{ runId?: string }>(cloud.origin, '/api/runs', {
      method: 'POST',
      body: JSON.stringify({ goal: 'What files are on my laptop?', projectPath: laptopFolder, mode: 'agent' }),
    });
    expect(runRes.status).toBe(202);
    const finished = await waitForRun(cloud.origin, runRes.data.runId!);
    expect(finished.status).toBe('completed');

    const eventTexts = finished.events.map((event) => event.text);
    expect(eventTexts.join('\n')).not.toMatch(/DSML/i);
    expect(eventTexts.join('\n')).not.toContain('<');
    expect(eventTexts.some((text) => text.startsWith('run list '))).toBe(true);
    expect(eventTexts.some((text) => /^ok list .* \(\d+ms\)$/.test(text))).toBe(true);
    expect(eventTexts.some((text) => text === 'say Listed the laptop folder.')).toBe(true);
    const streamed = eventTexts
      .filter((text) => text.startsWith('tdelta '))
      .map((text) => text.slice('tdelta '.length))
      .join('');
    expect(streamed).toContain('Let me look at your laptop files first.');
    expect(streamed).not.toMatch(/DSML/i);

    // The tool ran on the laptop and its output was fed back cleanly.
    const afterTool = seenMessageSnapshots[1]!;
    const nonSystemAfterTool = afterTool.filter((m) => m.role !== 'system');
    const joinedAfterTool = nonSystemAfterTool
      .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
      .join('\n');
    expect(joinedAfterTool).not.toMatch(/<\s*[|｜]\s*DSML/i);
    expect(joinedAfterTool).not.toContain('< | DSML');
    expect(joinedAfterTool).toContain('index.ts');
    const assistantAfterTool = nonSystemAfterTool.find((m) => m.role === 'assistant');
    expect(assistantAfterTool?.content).toBe('Let me look at your laptop files first.');
    expect(nonSystemAfterTool[nonSystemAfterTool.length - 1]?.role).toBe('user');
  });

  it('falls back to text tool protocol when a provider rejects native tools, and parses tool_call JSON', { timeout: 60_000 }, async () => {
    const seenOpts: LlmOptions[] = [];
    let round = 0;
    const llm: LlmClient = {
      name: 'mock-reject-native',
      complete: async () => '',
      completeTurnStream: async (_messages, opts, onDelta): Promise<LlmTurnResult> => {
        round += 1;
        seenOpts.push(opts);
        if (round === 1) {
          throw new LlmError('tools are not supported by this model', { status: 400, kind: 'bad_request' });
        }
        if (round === 2) {
          expect(opts.protocolMode).toBe('text');
          expect(opts.tools).toBeUndefined();
          const text =
            'Sure.\n<tool_call>{"name":"search_files","arguments":{"query":"answer","path":"."}}</tool_call>';
          for (let i = 0; i < text.length; i += 9) onDelta(text.slice(i, i + 9));
          return { kind: 'text', text, metadata: {} };
        }
        const final = 'Found the answer in the laptop project.';
        onDelta(final);
        return { kind: 'text', text: final, metadata: {} };
      },
    };

    const cloud = await createNode('cloud', llm);
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(laptopFolder, { recursive: true });
    writeFileSync(path.join(laptopFolder, 'app.ts'), 'export const answer = 41;\n');
    const peerId = await pairNodes(cloud, local, 'My Laptop');
    await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });

    const runRes = await apiJson<{ runId?: string }>(cloud.origin, '/api/runs', {
      method: 'POST',
      body: JSON.stringify({ goal: 'Find the answer', projectPath: laptopFolder, mode: 'agent' }),
    });
    expect(runRes.status).toBe(202);
    const finished = await waitForRun(cloud.origin, runRes.data.runId!);
    expect(finished.status).toBe('completed');
    const eventTexts = finished.events.map((event) => event.text);
    expect(eventTexts.some((text) => text.startsWith('warn native tool calling was rejected'))).toBe(true);
    expect(eventTexts.some((text) => text.startsWith('run search '))).toBe(true);
    expect(eventTexts.some((text) => /^ok search .* \(\d+ms\)$/.test(text))).toBe(true);
    expect(eventTexts.some((text) => text === 'say Found the answer in the laptop project.')).toBe(true);
    expect(eventTexts.join('\n')).not.toContain('<tool_call>');
    expect(eventTexts.join('\n')).not.toContain('"arguments"');
    expect(seenOpts[0]?.protocolMode).toBe('native');
    expect(seenOpts[1]?.protocolMode).toBe('text');
  });

  it('accepts file attachments on linked-laptop run follow-ups, even without text', { timeout: 60_000 }, async () => {
    const seenMessages: LlmMessage[][] = [];
    let round = 0;
    const llm: LlmClient = {
      name: 'mock-attachments',
      complete: async () => '',
      completeTurnStream: async (messages): Promise<LlmTurnResult> => {
        round += 1;
        seenMessages.push(messages.map((m) => ({ ...m })));
        if (round === 1) return { kind: 'text', text: 'Ready for your laptop project.', metadata: {} };
        return { kind: 'text', text: 'I received the attached notes.txt.', metadata: {} };
      },
    };

    const cloud = await createNode('cloud', llm);
    const local = await createNode('local');
    cleanupNodes.push(cloud, local);

    const laptopFolder = path.join(local.root, 'LaptopApp');
    mkdirSync(laptopFolder, { recursive: true });
    writeFileSync(path.join(laptopFolder, 'index.ts'), 'export const value = 1;\n');
    const peerId = await pairNodes(cloud, local, 'My Laptop');
    await apiJson(cloud.origin, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path: laptopFolder, peerId }),
    });

    const runRes = await apiJson<{ runId?: string }>(cloud.origin, '/api/runs', {
      method: 'POST',
      body: JSON.stringify({ goal: 'Look at my laptop project', projectPath: laptopFolder, mode: 'agent' }),
    });
    expect(runRes.status).toBe(202);
    const runId = runRes.data.runId!;
    expect((await waitForRun(cloud.origin, runId)).status).toBe('completed');

    // A follow-up carrying only a file attachment must not be rejected with "text is required".
    const followRes = await apiJson<{ ok?: boolean; resumed?: boolean; error?: string }>(
      cloud.origin,
      `/api/runs/${runId}/message`,
      {
        method: 'POST',
        body: JSON.stringify({
          text: '',
          files: [
            {
              name: 'notes.txt',
              type: 'text/plain',
              dataUrl: `data:text/plain;base64,${Buffer.from('hello from attachment').toString('base64')}`,
            },
          ],
        }),
      },
    );
    expect(followRes.status).toBe(200);
    expect(followRes.data.resumed).toBe(true);

    const finished = await waitForRun(cloud.origin, runId);
    expect(finished.status).toBe('completed');
    const eventTexts = finished.events.map((event) => event.text);
    expect(eventTexts.some((text) => text.startsWith('file '))).toBe(true);
    expect(eventTexts.some((text) => text === 'say I received the attached notes.txt.')).toBe(true);

    const followUpMessages = seenMessages[1]!;
    const lastMessage = followUpMessages[followUpMessages.length - 1]!;
    const lastText = typeof lastMessage.content === 'string' ? lastMessage.content : JSON.stringify(lastMessage.content);
    expect(lastText).toContain('Please review the attached file or document.');
    expect(lastText).toContain('USER ATTACHED FILES');
    expect(lastText).toContain('notes.txt');
    expect(lastText).toContain('hello from attachment');
  });
});

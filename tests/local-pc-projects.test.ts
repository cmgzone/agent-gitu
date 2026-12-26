import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoworkMemory } from '../src/cowork/memory.js';
import { runConversationTurn } from '../src/cowork/runner.js';
import type { CoworkStore } from '../src/cowork/store.js';
import type { LlmClient, LlmTurnResult } from '../src/llm/llm.js';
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

async function createNode(name: string): Promise<TestNode> {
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
});

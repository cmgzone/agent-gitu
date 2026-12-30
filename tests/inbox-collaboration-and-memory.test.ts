import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INBOX_MEMBER_COOKIE,
  InboxStore,
  sanitizeInboxRoomForMember,
} from '../src/cowork/inbox-store.js';
import {
  buildInboxProjectSnapshot,
  inspectInboxProject,
  runInboxAgentReply,
} from '../src/cowork/inbox-runtime.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import type { CoworkAgent } from '../src/cowork/store.js';
import { ScriptedMockLlm, type LlmClient, type LlmMessage, type LlmTurnResult } from '../src/llm/llm.js';
import { HermesServer } from '../src/server/server.js';

const dirs: string[] = [];
const servers: HermesServer[] = [];

function tempDir(prefix = 'gitu-inbox-collab-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function fakeAgent(id: string, name: string, overrides: Partial<CoworkAgent> = {}): CoworkAgent {
  return {
    id,
    name,
    avatar: '🤖',
    tagline: 'Builder',
    systemPrompt: 'Help collaborate on projects.',
    skills: [],
    allowShell: true,
    allowWrites: true,
    allowConfig: false,
    chiefOfStaff: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function createSampleProject(root: string): void {
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'demo-shop',
      description: 'Coffee shop storefront',
      scripts: { dev: 'vite', test: 'vitest' },
      dependencies: { react: '^19.0.0' },
    }),
  );
  writeFileSync(path.join(root, 'README.md'), '# Demo Shop\n\nA cozy neighborhood coffee shop web app.');
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><body><h1>Demo Shop</h1></body></html>');
  writeFileSync(path.join(root, 'styles.css'), 'body { color: #222; }');
  writeFileSync(path.join(root, 'src', 'app.js'), 'export const greeting = "Hello coffee";\n');
  writeFileSync(path.join(root, '.env'), 'SECRET_TOKEN=super-secret-value\n');
}

afterEach(async () => {
  vi.unstubAllEnvs();
  while (servers.length) {
    await servers.pop()!.stop().catch(() => undefined);
  }
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('Shared Inbox project snapshot & jailed inspection', () => {
  it('builds project snapshot with stack, README, preview entry, and strips local OS path on guest turns', () => {
    const projectDir = tempDir('gitu-demo-proj-');
    createSampleProject(projectDir);

    const ownerSnap = buildInboxProjectSnapshot(projectDir, true);
    expect(ownerSnap).toContain(path.basename(projectDir));
    expect(ownerSnap).toContain(projectDir);
    expect(ownerSnap).toContain('index.html');
    expect(ownerSnap).toContain('react');
    expect(ownerSnap).toContain('cozy neighborhood coffee shop');
    expect(ownerSnap).not.toContain('.env');

    const guestSnap = buildInboxProjectSnapshot(projectDir, false);
    expect(guestSnap).toContain(path.basename(projectDir));
    expect(guestSnap).not.toContain(projectDir);
    expect(guestSnap).toContain('Live visual preview entry detected: index.html');
    expect(guestSnap).not.toContain('.env');
  });

  it('inspects files safely inside project root and blocks traversal or secret files', () => {
    const projectDir = tempDir('gitu-inspect-proj-');
    createSampleProject(projectDir);

    const listed = inspectInboxProject(projectDir, { action: 'list' });
    expect(listed.ok).toBe(true);
    expect(listed.output).toContain('index.html');
    expect(listed.output).toContain('src/');
    expect(listed.output).not.toContain('.env');

    const readOk = inspectInboxProject(projectDir, { action: 'read', path: 'src/app.js' });
    expect(readOk.ok).toBe(true);
    expect(readOk.output).toContain('Hello coffee');

    const searchOk = inspectInboxProject(projectDir, { action: 'search', query: 'coffee' });
    expect(searchOk.ok).toBe(true);
    expect(searchOk.output).toContain('src/app.js:1');

    const secretRead = inspectInboxProject(projectDir, { action: 'read', path: '.env' });
    expect(secretRead.ok).toBe(false);

    const traversal = inspectInboxProject(projectDir, { action: 'read', path: '../secret.txt' });
    expect(traversal.ok).toBe(false);
  });
});

describe('Shared Inbox native tool calling, coding delegation & Cowork memory modes', () => {
  it('supports native tool calls for project inspection and gitu_task delegation with guest permission gating', async () => {
    const dir = tempDir();
    const projectDir = tempDir('gitu-collab-proj-');
    createSampleProject(projectDir);
    const store = new InboxStore(path.join(dir, 'inbox.json'));
    const agent = fakeAgent('ag-dev', 'Nova');

    const member = store.upsertMemberFromPikpam({
      pikpamUserId: 'pik-guest-1',
      email: 'client@example.com',
      name: 'Client',
      allowedAgentIds: ['ag-dev'],
      toolPolicy: 'standard',
    });

    // 1. Room with projectCollaboration=true, guestCanRunCode=false -> guest coding request queues pending_approval
    const roomNoGuestCode = store.createRoom({
      kind: 'group',
      title: 'Client Review',
      memberIds: [member.id],
      activeAgentIds: ['ag-dev'],
      agentTriggerMode: 'auto',
      projectPath: projectDir,
      projectCollaboration: true,
      guestCanRunCode: false,
    });
    store.appendMessage(roomNoGuestCode.id, {
      senderType: 'member',
      senderId: member.id,
      senderName: member.name,
      text: 'Please update the hero headline in index.html',
    });

    const startCodingRun = vi.fn(async () => ({ runId: 'run-demo-1', projectPath: projectDir }));
    let turnCount = 0;
    const mockLlm: LlmClient = {
      name: 'mock-native-inbox',
      complete: async () => 'fallback',
      completeStream: async () => 'fallback',
      completeTurn: async (_msgs: LlmMessage[]): Promise<LlmTurnResult> => {
        turnCount += 1;
        if (turnCount === 1) {
          return {
            kind: 'tool_calls',
            metadata: {},
            calls: [{ id: 'c1', name: 'inbox_inspect_project', arguments: { action: 'read', path: 'index.html' } }],
          };
        }
        if (turnCount === 2) {
          return {
            kind: 'tool_calls',
            metadata: {},
            calls: [{ id: 'c2', name: 'gitu_task', arguments: { title: 'Update hero', goal: 'Update the hero headline in index.html' } }],
          };
        }
        return { kind: 'text', text: 'I logged your headline update for owner approval.', metadata: {} };
      },
    };

    const reply1 = await runInboxAgentReply({
      store,
      room: roomNoGuestCode,
      agent,
      senderType: 'member',
      member,
      resolveLlm: () => mockLlm,
      startCodingRun,
    });
    expect(reply1?.text).toContain('owner approval');
    expect(startCodingRun).not.toHaveBeenCalled();
    expect(store.listTasks(roomNoGuestCode.id)[0]?.status).toBe('pending_approval');

    // 2. Enable guestCanRunCode=true -> guest request triggers live coding run directly!
    const updatedRoom = store.updateRoom(roomNoGuestCode.id, { guestCanRunCode: true })!;
    expect(sanitizeInboxRoomForMember(updatedRoom).guestCanRunCode).toBe(true);
    turnCount = 1; // skip straight to gitu_task on next call
    const reply2 = await runInboxAgentReply({
      store,
      room: updatedRoom,
      agent,
      senderType: 'member',
      member,
      resolveLlm: () => mockLlm,
      startCodingRun,
    });
    expect(reply2).toBeDefined();
    expect(startCodingRun).toHaveBeenCalledTimes(1);
    expect(startCodingRun).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: updatedRoom.id,
        projectPath: projectDir,
        title: 'Update hero',
      }),
    );
  });

  it('obeys room memoryMode (cowork vs isolated) and gives owner whispers access to Cowork memory', async () => {
    const dir = tempDir();
    const store = new InboxStore(path.join(dir, 'inbox.json'));
    const coworkMemory = CoworkMemory.forWorkspace(path.join(dir, 'cowork-memory'));
    const agent = fakeAgent('ag-pa', 'Chief');
    coworkMemory.remember(agent, 'Owner prefers minimalist Scandinavian typography.', 'preference');

    const isolatedRoom = store.createRoom({
      kind: 'group',
      title: 'Public Client Room',
      activeAgentIds: ['ag-pa'],
      agentTriggerMode: 'auto',
      memoryMode: 'isolated',
    });
    store.appendMessage(isolatedRoom.id, {
      senderType: 'owner',
      senderId: 'owner',
      senderName: 'Owner',
      text: 'What typography do we use?',
    });

    const capturedSystems: string[] = [];
    const spyLlm: LlmClient = {
      name: 'spy-memory-llm',
      complete: async () => 'ok',
      completeStream: async () => 'ok',
      completeTurn: async (msgs: LlmMessage[]): Promise<LlmTurnResult> => {
        capturedSystems.push(String(msgs[0]?.content ?? ''));
        return { kind: 'text', text: 'Noted.', metadata: {} };
      },
    };

    // Public turn in isolated room must NOT receive Cowork memory
    await runInboxAgentReply({
      store,
      room: isolatedRoom,
      agent,
      senderType: 'owner',
      visibility: 'public',
      coworkMemory,
      resolveLlm: () => spyLlm,
    });
    expect(capturedSystems[0]).not.toContain('Scandinavian typography');

    // Private owner whisper in isolated room DOES receive Cowork memory
    await runInboxAgentReply({
      store,
      room: isolatedRoom,
      agent,
      senderType: 'owner',
      visibility: 'owner_only',
      coworkMemory,
      resolveLlm: () => spyLlm,
    });
    expect(capturedSystems[1]).toContain('Scandinavian typography');

    // Public turn in memoryMode='cowork' room DOES receive Cowork memory
    const coworkRoom = store.updateRoom(isolatedRoom.id, { memoryMode: 'cowork' })!;
    await runInboxAgentReply({
      store,
      room: coworkRoom,
      agent,
      senderType: 'owner',
      visibility: 'public',
      coworkMemory,
      resolveLlm: () => spyLlm,
    });
    expect(capturedSystems[2]).toContain('Scandinavian typography');
  });
});

describe('Shared Inbox HTTP preview, files & workspace endpoints', () => {
  it('serves live HTML preview, jailed project files, and enforces room settings', async () => {
    const homeDir = tempDir('gitu-http-home-');
    const projectDir = tempDir('gitu-http-proj-');
    vi.stubEnv('AGENT_GITU_HOME', homeDir);
    createSampleProject(projectDir);

    const server = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      cwd: projectDir,
      port: 0,
      llm: new ScriptedMockLlm([]),
    });
    servers.push(server);
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;

    // Create collaborative room with memoryMode='cowork' & guestCanViewFiles=true
    const createRes = await fetch(`${base}/api/inbox/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        kind: 'group',
        title: 'Storefront Collab',
        projectPath: projectDir,
        projectCollaboration: true,
        memoryMode: 'cowork',
        guestCanRunCode: true,
        guestCanViewFiles: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { room: { id: string; memoryMode: string; guestCanRunCode: boolean; guestCanViewFiles: boolean } };
    const roomId = created.room.id;
    expect(created.room.memoryMode).toBe('cowork');
    expect(created.room.guestCanRunCode).toBe(true);
    expect(created.room.guestCanViewFiles).toBe(true);

    // Workspace exposes hasWebPreview, previewUrl, canViewFiles, canRunCode
    const wsRes = await fetch(`${base}/api/inbox/rooms/${roomId}/workspace`);
    expect(wsRes.status).toBe(200);
    const ws = (await wsRes.json()) as {
      hasWebPreview: boolean;
      previewUrl: string | null;
      canViewFiles: boolean;
      canRunCode: boolean;
      memoryMode: string;
    };
    expect(ws.hasWebPreview).toBe(true);
    expect(ws.previewUrl).toContain(`/api/inbox/rooms/${roomId}/preview/`);
    expect(ws.canViewFiles).toBe(true);
    expect(ws.canRunCode).toBe(true);
    expect(ws.memoryMode).toBe('cowork');

    // Live Preview serves index.html + styles.css and blocks .env
    const htmlRes = await fetch(`${base}/api/inbox/rooms/${roomId}/preview/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(await htmlRes.text()).toContain('Demo Shop');

    const cssRes = await fetch(`${base}/api/inbox/rooms/${roomId}/preview/styles.css`);
    expect(cssRes.status).toBe(200);
    expect(await cssRes.text()).toContain('#222');

    const envPreviewRes = await fetch(`${base}/api/inbox/rooms/${roomId}/preview/.env`);
    expect(envPreviewRes.status).toBe(404);

    // Project Files endpoint lists safe files, reads src/app.js, and blocks .env
    const filesRes = await fetch(`${base}/api/inbox/rooms/${roomId}/files`);
    expect(filesRes.status).toBe(200);
    const filesData = (await filesRes.json()) as { entries: Array<{ name: string; kind: string }> };
    expect(filesData.entries.some((e) => e.name === 'index.html')).toBe(true);
    expect(filesData.entries.some((e) => e.name === '.env')).toBe(false);

    const fileRes = await fetch(`${base}/api/inbox/rooms/${roomId}/file?path=src/app.js`);
    expect(fileRes.status).toBe(200);
    const fileData = (await fileRes.json()) as { content: string };
    expect(fileData.content).toContain('Hello coffee');

    const secretFileRes = await fetch(`${base}/api/inbox/rooms/${roomId}/file?path=.env`);
    expect(secretFileRes.status).toBe(400);
  });
});

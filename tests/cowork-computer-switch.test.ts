import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SshConnectionRegistry } from '../src/connections/ssh-connections.js';
import { HostDesktopManager, RemoteLocalLinkHostDesktopBackend } from '../src/cowork/host-desktop.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { runConversationTurn } from '../src/cowork/runner.js';
import type { CoworkStore } from '../src/cowork/store.js';
import { executeCoworkTool, type CoworkComputerSwitchBridge, type CoworkToolPerms, type CoworkToolScope } from '../src/cowork/tools.js';
import type { LlmClient, LlmTurnResult } from '../src/llm/llm.js';
import { LocalLinkClient } from '../src/peer/local-link-client.js';
import { LocalLinkExecutor } from '../src/peer/local-link-executor.js';
import { LocalLinkHub } from '../src/peer/local-link-hub.js';
import type { LocalLinkAction } from '../src/peer/local-link-protocol.js';
import { GituServer } from '../src/server/server.js';

function createTestLocalPcClient(options: {
  homeDir: string;
  deviceName?: string;
  desktopWorker: ReturnType<typeof makeMockDesktopWorker>;
}) {
  let deviceName = options.deviceName ?? (os.hostname() || 'Local PC');
  let client!: LocalLinkClient;
  const executor = new LocalLinkExecutor({
    getPolicy: () => client.getPolicy(),
    getDeviceName: () => deviceName,
    getDefaultWorkspace: () => path.join(options.homeDir, 'Workspace'),
    getForbiddenDirs: () => [],
    listAgents: () => [],
    askLocalAgent: async () => ({ ok: false, error: 'Not implemented in test' }),
    screenControlSupported: () => Boolean(options.desktopWorker?.supported),
    desktopRpc: async (action: LocalLinkAction, params: Record<string, unknown>) => {
      const w = options.desktopWorker;
      const data =
        action === 'desktop_ping'
          ? await w.ping()
          : action === 'desktop_capture'
            ? await w.capture()
            : action === 'desktop_list_windows'
              ? await w.listWindows()
              : action === 'desktop_focus_window'
                ? await w.focusWindow()
                : action === 'desktop_ui_tree'
                  ? await w.uiTree()
                  : action === 'desktop_click_element'
                    ? await w.clickElement()
                    : action === 'desktop_input'
                      ? await w.input()
                      : await w.cursor();
      void params;
      return { ok: true, output: `${action} completed`, data };
    },
  });
  client = new LocalLinkClient({
    settingsDir: options.homeDir,
    executor,
    listAgents: () => [],
    screenControlSupported: () => Boolean(options.desktopWorker?.supported),
  });
  return {
    async pairWithOrigin(cloudOrigin: string, policy?: Record<string, unknown>) {
      const codeRes = await fetch(`${cloudOrigin}/api/local-link/pair-code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      const codeBody = (await codeRes.json()) as { ok: boolean; bundle: string };
      expect(codeBody.ok).toBe(true);
      const paired = await client.pairAndConnect({
        bundle: codeBody.bundle,
        deviceName,
        policy: {
          allowReadFiles: true,
          allowWrites: true,
          allowCommands: true,
          allowOpenUrl: true,
          allowScreenControl: true,
          ...(policy ?? {}),
        },
      });
      expect(paired.ok).toBe(true);
    },
    updateDeviceName(nextName: string) {
      deviceName = nextName;
      client.updatePolicy({ deviceName: nextName });
    },
    dispose() {
      client.close();
    },
  };
}

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function createServerNode(name: string) {
  const root = mkdtempSync(path.join(os.tmpdir(), `gitu-cswitch-${name}-`));
  tempDirs.push(root);
  const settingsDir = path.join(root, 'Settings');
  const workspaceDir = path.join(root, 'Workspace');
  const sessionsDir = path.join(root, 'Sessions');
  const cwdDir = path.join(root, 'Project');
  const coworkPath = path.join(root, 'Cowork', 'cowork.json');
  for (const d of [settingsDir, workspaceDir, sessionsDir, cwdDir]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(cwdDir, 'package.json'), JSON.stringify({ name: `cswitch-${name}`, private: true }));

  const server = new GituServer({
    host: '127.0.0.1',
    port: 0,
    cwd: cwdDir,
    passwordRequired: false,
    autoInstallLsp: false,
    localLinkSettingsDir: settingsDir,
    localLinkWorkspaceDir: workspaceDir,
    localLinkForbiddenDirs: [settingsDir, sessionsDir],
    localLinkAutoStart: false,
    coworkStorePath: coworkPath,
  });
  const port = await server.start();
  cleanups.push(() => server.stop());
  const svc = server as unknown as {
    cowork: () => CoworkStore;
    coworkToolContext: (agent: unknown) => ReturnType<typeof Object>;
    coworkMemory: () => CoworkMemory;
    localLinkHub: LocalLinkHub;
    createCoworkComputerSwitch: (agentId: string) => CoworkComputerSwitchBridge;
    hostDesktop: HostDesktopManager;
  };
  return { root, settingsDir, workspaceDir, cwdDir, server, svc, origin: `http://127.0.0.1:${port}` };
}

function makeMockDesktopWorker(tag: string) {
  return {
    supported: true,
    platform: process.platform,
    ping: vi.fn(async () => ({
      ready: true,
      monitors: [{ index: 0, primary: true, deviceName: `${tag}-DISP`, x: 0, y: 0, width: 1280, height: 720 }],
      cursor: { x: 10, y: 20, escDown: false },
    })),
    capture: vi.fn(async () => ({
      originX: 0,
      originY: 0,
      captureWidth: 1280,
      captureHeight: 720,
      width: 1280,
      height: 720,
      scaleX: 1,
      scaleY: 1,
      mode: 'screen' as const,
      base64: Buffer.from(`shot-${tag}`).toString('base64'),
      mimeType: 'image/jpeg',
      cursor: { x: 10, y: 20, escDown: false },
      monitors: [{ index: 0, primary: true, deviceName: `${tag}-DISP`, x: 0, y: 0, width: 1280, height: 720 }],
    })),
    listWindows: vi.fn(async () => ({ windows: [], monitors: [] })),
    focusWindow: vi.fn(async () => ({ window: null, cursor: { x: 10, y: 20, escDown: false } })),
    uiTree: vi.fn(async () => ({ window: null, count: 0, truncated: false, elements: [] })),
    clickElement: vi.fn(async () => { throw new Error('use coords'); }),
    input: vi.fn(async () => ({ cursor: { x: 50, y: 60, escDown: false } })),
    cursor: vi.fn(async () => ({ cursor: { x: 10, y: 20, escDown: false }, activeWindow: null })),
    dispose: vi.fn(async () => {}),
  };
}

describe('autonomous agent computer switching', () => {
  it('discovers host, private, authorized cloud servers, and paired local_pc peers, and switches mid-turn', async () => {
    const cloud = await createServerNode('cloud');
    const pcHome = mkdtempSync(path.join(os.tmpdir(), 'gitu-cswitch-pc-'));
    tempDirs.push(pcHome);
    const pcWorkspace = path.join(pcHome, 'Workspace');
    mkdirSync(pcWorkspace, { recursive: true });

    vi.spyOn(SshConnectionRegistry.prototype, 'list').mockReturnValue([
      {
        id: 'ssh-prod',
        label: 'Prod VPS',
        host: 'prod.invalid',
        port: 22,
        username: 'ubuntu',
        hostFingerprint: 'fp',
        createdAt: '',
        updatedAt: '',
        hasCredential: true,
      },
    ]);

    const pcClient = createTestLocalPcClient({
      homeDir: pcHome,
      desktopWorker: makeMockDesktopWorker('WorkLaptop'),
    });
    cleanups.push(() => pcClient.dispose());
    await pcClient.pairWithOrigin(cloud.origin);

    const store = cloud.svc.cowork();
    const agent = store.saveAgent({
      name: 'Switcher',
      systemPrompt: 'Switch computers as needed.',
      allowShell: true,
      allowWrites: true,
      useHostComputer: true,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const trigger = store.appendMessage(conv.id, { role: 'user', via: 'web', text: 'Work across PCs.' });

    const progressUpdates: string[] = [];
    let round = 0;
    const llm: LlmClient = {
      name: 'mock-switcher',
      complete: async () => '',
      completeTurn: async (messages): Promise<LlmTurnResult> => {
        round += 1;
        if (round === 1) {
          return {
            kind: 'tool_calls',
            calls: [{ id: 'c1', name: 'switch_computer', arguments: { action: 'list' } }],
            metadata: {},
          };
        }
        if (round === 2) {
          const listing = JSON.stringify(messages);
          expect(listing).toContain('host:host');
          expect(listing).toContain('private:private');
          expect(listing).toContain('cloud:ssh-prod');
          expect(listing).toContain('local_pc:');
          return {
            kind: 'tool_calls',
            calls: [{ id: 'c2', name: 'switch_computer', arguments: { action: 'switch', target: 'local_pc', reason: 'Inspect user PC' } }],
            metadata: {},
          };
        }
        if (round === 3) {
          return {
            kind: 'tool_calls',
            calls: [
              { id: 'c3', name: 'write_file', arguments: { path: 'pc-note.txt', content: 'from-cloud-to-pc' } },
              { id: 'c4', name: 'read_file', arguments: { path: 'pc-note.txt' } },
              { id: 'c5', name: 'run_command', arguments: { command: 'echo switched-pc-cmd' } },
              { id: 'c6', name: 'share_file', arguments: { path: 'pc-note.txt' } },
            ],
            metadata: {},
          };
        }
        if (round === 4) {
          const evidence = JSON.stringify(messages);
          expect(evidence).toContain('from-cloud-to-pc');
          expect(evidence).toContain('switched-pc-cmd');
          expect(evidence).toContain('Shared pc-note.txt');
          return {
            kind: 'tool_calls',
            calls: [{ id: 'c7', name: 'switch_computer', arguments: { action: 'switch', target: 'cloud', connectionId: 'ssh-prod', reason: 'Move to cloud server' } }],
            metadata: {},
          };
        }
        if (round === 5) {
          expect(store.getAgent(agent.id)?.useHostComputer).toBe(false);
          expect(store.getAgent(agent.id)?.cloudConnectionId).toBe('ssh-prod');
          return {
            kind: 'tool_calls',
            calls: [{ id: 'c8', name: 'switch_computer', arguments: { action: 'switch', target: 'host', reason: 'Return to host' } }],
            metadata: {},
          };
        }
        return {
          kind: 'text',
          text: 'Completed tasks on Local PC, Cloud VPS, and Host.\n<cowork_state>done</cowork_state>',
          metadata: {},
        };
      },
    };

    const computerSwitch = cloud.svc.createCoworkComputerSwitch(agent.id);
    await runConversationTurn({
      conversation: conv,
      history: [trigger],
      trigger,
      append: (m) => store.appendMessage(conv.id, m),
      deps: {
        agents: store.listAgents(),
        resolveLlm: () => llm,
        toolContext: (a) => cloud.svc.coworkToolContext(a) as never,
        store,
        memory: cloud.svc.coworkMemory(),
        browser: false,
        autoLearn: false,
        localLink: cloud.svc.localLinkHub.asBridge(),
        computerSwitch,
        onProgress: (p) => { if (p.text) progressUpdates.push(p.text); },
      },
    });

    expect(readFileSync(path.join(pcWorkspace, 'pc-note.txt'), 'utf8')).toBe('from-cloud-to-pc');
    expect(store.artifacts(conv.id).some((a) => a.name === 'pc-note.txt')).toBe(true);
    expect(store.getAgent(agent.id)?.useHostComputer).toBe(true);
    expect(store.getAgent(agent.id)?.cloudConnectionId).toBeUndefined();
    expect(progressUpdates.some((t) => t.includes('Switched computer to'))).toBe(true);
  });

  it('routes screen control to the selected peer when multiple PCs are linked and enforces security blocks', async () => {
    const cloud = await createServerNode('multi');
    const pcHomeA = mkdtempSync(path.join(os.tmpdir(), 'gitu-pc-a-'));
    const pcHomeB = mkdtempSync(path.join(os.tmpdir(), 'gitu-pc-b-'));
    tempDirs.push(pcHomeA, pcHomeB);
    mkdirSync(path.join(pcHomeA, 'Workspace'), { recursive: true });
    mkdirSync(path.join(pcHomeB, 'Workspace'), { recursive: true });

    const workerA = makeMockDesktopWorker('PC-Alpha');
    const workerB = makeMockDesktopWorker('PC-Beta');

    const bridgeA = createTestLocalPcClient({
      homeDir: pcHomeA,
      deviceName: 'PC-Alpha',
      desktopWorker: workerA,
    });
    const bridgeB = createTestLocalPcClient({
      homeDir: pcHomeB,
      deviceName: 'PC-Beta',
      desktopWorker: workerB,
    });
    cleanups.push(() => bridgeA.dispose(), () => bridgeB.dispose());

    await bridgeA.pairWithOrigin(cloud.origin);
    await bridgeB.pairWithOrigin(cloud.origin);
    bridgeA.updateDeviceName('PC-Alpha');
    bridgeB.updateDeviceName('PC-Beta');

    await vi.waitFor(() => {
      const peers = cloud.svc.localLinkHub.status().peers;
      expect(
        peers.some((p) => p.online && p.deviceName === 'PC-Alpha' && p.policy?.allowScreenControl),
      ).toBe(true);
      expect(
        peers.some((p) => p.online && p.deviceName === 'PC-Beta' && p.policy?.allowScreenControl),
      ).toBe(true);
    });

    const store = cloud.svc.cowork();
    const agent = store.saveAgent({
      name: 'ScreenSwitcher',
      systemPrompt: 'Help.',
      allowShell: true,
      allowWrites: true,
      useHostComputer: true,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
    const computerSwitch = cloud.svc.createCoworkComputerSwitch(agent.id);
    const remoteDesktop = new HostDesktopManager(new RemoteLocalLinkHostDesktopBackend(cloud.svc.localLinkHub), process.pid, { mouseGuard: false });
    cleanups.push(() => remoteDesktop.dispose());

    const baseCtx = cloud.svc.coworkToolContext(agent) as unknown as { cwd: string; guard: unknown };
    const ctx = { ...baseCtx, hostDesktop: remoteDesktop } as never;
    const perms: CoworkToolPerms = { allowShell: true, allowWrites: true, allowConfig: false, chief: false, browser: true };
    const scope: CoworkToolScope = {
      store,
      agent,
      memory: cloud.svc.coworkMemory(),
      conversationId: conv.id,
      localLink: cloud.svc.localLinkHub.asBridge(),
      computerSwitch,
    };

    // Switch specifically to PC-Alpha and verify screenshot hits workerA
    const swAlpha = await executeCoworkTool(ctx, 'switch_computer', { action: 'switch', target: 'local_pc', peer: 'PC-Alpha' }, perms, scope);
    expect(swAlpha.ok).toBe(true);
    const shotAlpha = await executeCoworkTool(ctx, 'desktop_screenshot', {}, perms, scope);
    expect(shotAlpha.ok).toBe(true);
    expect(shotAlpha.image).toBe(`data:image/jpeg;base64,${Buffer.from('shot-PC-Alpha').toString('base64')}`);

    // Switch specifically to PC-Beta and verify screenshot hits workerB
    const swBeta = await executeCoworkTool(ctx, 'switch_computer', { action: 'switch', target: 'local_pc', peer: 'PC-Beta' }, perms, scope);
    expect(swBeta.ok).toBe(true);
    const shotBeta = await executeCoworkTool(ctx, 'desktop_screenshot', {}, perms, scope);
    expect(shotBeta.ok).toBe(true);
    expect(shotBeta.image).toBe(`data:image/jpeg;base64,${Buffer.from('shot-PC-Beta').toString('base64')}`);

    // Permission checks remain enforced on the switched PC
    const blockedWrite = await executeCoworkTool(ctx, 'write_file', { path: 'blocked.txt', content: 'nope' }, { ...perms, allowWrites: false }, scope);
    expect(blockedWrite.ok).toBe(false);
    const blockedCmd = await executeCoworkTool(ctx, 'run_command', { command: 'echo nope' }, { ...perms, allowShell: false }, scope);
    expect(blockedCmd.ok).toBe(false);

    // Sub-agents cannot switch computers
    const subBlocked = await executeCoworkTool(ctx, 'switch_computer', { action: 'switch', target: 'host' }, perms, { ...scope, isSubAgent: true });
    expect(subBlocked.ok).toBe(false);
    expect(subBlocked.output).toContain('unavailable to a sub-agent');

    // Unauthorized cloud server rejected
    const badCloud = await executeCoworkTool(ctx, 'switch_computer', { action: 'switch', target: 'cloud', connectionId: 'unknown-ssh' }, perms, scope);
    expect(badCloud.ok).toBe(false);
    expect(badCloud.output).toContain('not an authorized saved server');

    // Agent with allowComputerSwitch: false cannot switch
    const lockedAgent = store.saveAgent({ ...agent, allowComputerSwitch: false });
    scope.agent = lockedAgent;
    const lockedRes = await executeCoworkTool(ctx, 'switch_computer', { action: 'switch', target: 'private' }, perms, scope);
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.output).toContain('disabled');
  });
});

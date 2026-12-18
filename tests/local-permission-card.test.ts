import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoworkMemory } from '../src/cowork/memory.js';
import { CoworkStore } from '../src/cowork/store.js';
import { executeCoworkTool, type CoworkToolPerms, type CoworkToolScope } from '../src/cowork/tools.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { GituServer } from '../src/server/server.js';
import { SkillStore } from '../src/skills/skills.js';
import type { ToolContext } from '../src/tools/tools.js';
import { loadWorkspaceSettings, resolveHostDesktopSettings, updateWorkspaceSettings } from '../src/workspace/home.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup lock */
    }
  }
});

function createScopeFixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'gitu-local-perm-'));
  tempDirs.push(root);
  vi.stubEnv('AGENT_GITU_HOME', root);
  const projectDir = path.join(root, 'Project');
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(path.join(projectDir, 'package.json'), JSON.stringify({ name: 'perm-test', private: true }));

  const store = new CoworkStore(path.join(root, 'Cowork', 'cowork.json'));
  const agent = store.saveAgent({
    name: 'Helper',
    tagline: 'Test assistant',
    systemPrompt: 'Help the user.',
    allowShell: false,
    allowWrites: false,
    allowConfig: false,
    useHostComputer: true,
    allowComputerSwitch: false,
  });
  const conv = store.saveConversation({ kind: 'dm', title: 'Local perm test', memberIds: [agent.id] });
  const memory = new CoworkMemory(path.join(root, 'Cowork', 'memory.json'));
  const skills = new SkillStore(projectDir);
  const guard = new ProjectGuard(projectDir);

  const scope: CoworkToolScope = {
    agent,
    conversationId: conv.id,
    store,
    memory,
    localLink: {
      hasPairedPeer: () => true,
      hasOnlinePeer: () => true,
      promptSummary: () => '',
      request: async () => ({ ok: false, error: 'Access denied: "D:\\Projects\\app\\src\\index.ts" is outside your shared local folders.' }),
    },
  };
  const perms: CoworkToolPerms = {
    allowShell: false,
    allowWrites: false,
    allowConfig: false,
    chief: false,
    browser: false,
  };
  const ctx: ToolContext = {
    cwd: projectDir,
    guard,
    skills,
    hostDesktop: {
      supported: true,
      enabled: false,
      status: () => ({ supported: true, enabled: false, active: false, platform: 'win32', control: 'idle', yielding: false, scopeMode: 'desktop', mouseGuard: true }),
      listWindows: async () => ({ windows: [], monitors: [] }),
      agentScreenshot: async () => ({ ok: true, output: 'shot' }),
      agentInput: async () => ({ ok: true, output: 'input' }),
    } as unknown as NonNullable<ToolContext['hostDesktop']>,
  };

  return { root, store, agent, conv, scope, perms, ctx };
}

describe('Local Computer / Local PC inline permission cards', () => {
  it('posts inline deduplicated permission cards instead of sending users to Agent Profile', async () => {
    const f = createScopeFixture();

    const switchRes = await executeCoworkTool(f.ctx, 'switch_computer', { action: 'switch', target: 'local_pc' }, f.perms, f.scope);
    expect(switchRes.ok).toBe(false);
    expect(switchRes.output).toContain('Permission request');
    expect(switchRes.output).not.toContain('Agent Profile');

    const switchResAgain = await executeCoworkTool(f.ctx, 'switch_computer', { action: 'switch', target: 'local_pc' }, f.perms, f.scope);
    expect(switchResAgain.ok).toBe(false);
    expect(f.store.requests(f.conv.id).filter((r) => r.permission === 'computer_switch')).toHaveLength(1);

    const screenRes = await executeCoworkTool(f.ctx, 'desktop_screenshot', {}, f.perms, f.scope);
    expect(screenRes.ok).toBe(false);
    expect(screenRes.output).toContain('Permission request');
    const screenReq = f.store.requests(f.conv.id).find((r) => r.permission === 'local_screen');
    expect(screenReq?.localAccess).toEqual({ scope: 'host_desktop' });

    const localPcFolderRes = await executeCoworkTool(
      f.ctx,
      'local_pc',
      { action: 'read_file', path: 'D:\\Projects\\app\\src\\index.ts' },
      f.perms,
      f.scope,
    );
    expect(localPcFolderRes.ok).toBe(false);
    expect(localPcFolderRes.output).toContain('Permission request');
    const folderReq = f.store.requests(f.conv.id).find((r) => r.permission === 'local_files');
    expect(folderReq?.localAccess).toEqual({ scope: 'local_pc', folderPath: 'D:\\Projects\\app\\src' });

    const localPcWriteRes = await executeCoworkTool(
      f.ctx,
      'local_pc',
      { action: 'write_file', path: 'D:\\Projects\\app\\README.md', content: 'hi' },
      f.perms,
      f.scope,
    );
    expect(localPcWriteRes.ok).toBe(false);
    expect(localPcWriteRes.output).toContain('Permission request');
    const writeReq = f.store.requests(f.conv.id).find((r) => r.permission === 'local_writes');
    expect(writeReq?.localAccess).toEqual({ scope: 'local_pc', folderPath: 'D:\\Projects\\app' });
  });

  it('approving local_screen, computer_switch, and local_writes updates agent capabilities and host settings', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'gitu-local-perm-srv-'));
    tempDirs.push(root);
    vi.stubEnv('AGENT_GITU_HOME', root);
    const cwdDir = path.join(root, 'Project');
    mkdirSync(cwdDir, { recursive: true });
    writeFileSync(path.join(cwdDir, 'package.json'), JSON.stringify({ name: 'srv-perm-test', private: true }));
    updateWorkspaceSettings({ hostDesktop: { enabled: false, autoOpenLiveBar: true, mouseYield: true } });

    const server = new GituServer({
      host: '127.0.0.1',
      port: 0,
      cwd: cwdDir,
      passwordRequired: false,
      autoInstallLsp: false,
      llm: new ScriptedMockLlm([]),
    });
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;
    try {
      const store = (server as unknown as { cowork: () => CoworkStore }).cowork();
      const agent = store.saveAgent({
        name: 'Operator',
        tagline: 'Local operator',
        systemPrompt: 'Operate locally.',
        allowShell: false,
        allowWrites: false,
        allowConfig: false,
        useHostComputer: false,
        allowComputerSwitch: false,
      });
      const conv = store.saveConversation({ kind: 'dm', title: 'Approvals', memberIds: [agent.id] });

      const reqSwitch = store.addRequest({
        conversationId: conv.id,
        agentId: agent.id,
        kind: 'permission',
        title: 'Allow automatic computer switching',
        detail: 'Switch to local PC',
        permission: 'computer_switch',
        localAccess: { scope: 'agent_host' },
      });
      const reqScreen = store.addRequest({
        conversationId: conv.id,
        agentId: agent.id,
        kind: 'permission',
        title: 'Allow local screen & input control',
        detail: 'Inspect screen',
        permission: 'local_screen',
        localAccess: { scope: 'host_desktop' },
      });
      const reqWrites = store.addRequest({
        conversationId: conv.id,
        agentId: agent.id,
        kind: 'permission',
        title: 'Allow writing local PC files',
        detail: 'Write file',
        permission: 'local_writes',
        localAccess: { scope: 'local_pc', folderPath: cwdDir },
      });

      for (const reqId of [reqSwitch.id, reqScreen.id, reqWrites.id]) {
        const res = await fetch(`${base}/api/cowork/requests/${reqId}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'approve' }),
        });
        expect(res.status).toBe(200);
      }

      const updatedAgent = store.getAgent(agent.id)!;
      expect(updatedAgent.allowComputerSwitch).toBe(true);
      expect(updatedAgent.useHostComputer).toBe(true);
      expect(updatedAgent.allowWrites).toBe(true);
      expect(resolveHostDesktopSettings(loadWorkspaceSettings().hostDesktop).enabled).toBe(true);
    } finally {
      await server.stop();
    }
  });
});

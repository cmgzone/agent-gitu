import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CoworkStore, delegatesWorkOnly } from '../src/cowork/store.js';
import { executeCoworkTool } from '../src/cowork/tools.js';
import { buildCoworkMessages } from '../src/cowork/runner.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { SkillStore } from '../src/skills/skills.js';
import { ensureGituHome } from '../src/workspace/home.js';
import type { ToolContext } from '../src/tools/tools.js';

// Cowork data must never touch a real user home during tests.
const TEST_HOME = mkdtempSync(path.join(tmpdir(), 'cowork-delegate-home-'));
process.env['AGENT_GITU_HOME'] = TEST_HOME;

function workspaceCtx(): ToolContext {
  const workspace = ensureGituHome().workspace;
  return { guard: ProjectGuard.detect(workspace), cwd: workspace, skills: SkillStore.forProject(workspace) };
}

describe('delegate-only chief', () => {
  const store = new CoworkStore(
    path.join(mkdtempSync(path.join(tmpdir(), 'cowork-delegate-store-')), 'cowork.json'),
  );
  const chief = store.saveAgent({
    name: 'Chief',
    systemPrompt: 'Coordinate the team.',
    chiefOfStaff: true,
    allowWrites: true,
    delegateOnly: true,
  });
  const writer = store.saveAgent({ name: 'Writer', systemPrompt: 'Write.', allowWrites: true });
  const reader = store.saveAgent({ name: 'Reader', systemPrompt: 'Read.', allowWrites: false });
  const room = store.saveConversation({
    kind: 'group',
    memberIds: [chief.id, writer.id],
    chiefId: chief.id,
    title: 'ship it',
  });
  const perms = {
    allowShell: true,
    allowWrites: true,
    allowConfig: true,
    chief: true,
    browser: false,
    delegateOnly: true,
  };
  const scope = {
    store,
    agent: chief,
    memory: CoworkMemory.forWorkspace(),
    conversationId: room.id,
  };

  it('persists the role flag', () => {
    expect(store.getAgent(chief.id)?.delegateOnly).toBe(true);
    expect(store.getAgent(writer.id)?.delegateOnly).toBe(false);
  });

  it('refuses mutating work and routes it to a teammate', async () => {
    const ctx = { cwd: '.' } as unknown as ToolContext;
    const refusals: Array<[string, Record<string, unknown>]> = [
      ['write_file', { path: 'notes.md', content: 'x' }],
      ['apply_edit', { path: 'notes.md', oldString: 'a', newString: 'b' }],
      ['create_document', { path: 'report.pdf', title: 'Report' }],
      ['receive_file', { artifactId: 'artifact-1' }],
      ['connection_execute', { connectionId: 'coolify', operationId: 'deploy' }],
      ['ssh_exec', { command: 'ls' }],
      ['create_skill', { name: 'release-check' }],
      ['update_skill', { name: 'release-check' }],
      ['desktop_input', { action: 'type', text: 'hello' }],
      ['run_command', { command: 'echo hi' }],
    ];
    for (const [tool, params] of refusals) {
      const result = await executeCoworkTool(ctx, tool, params, perms, scope);
      expect(result.ok, tool).toBe(false);
      expect(result.output, tool).toContain('delegating chief of staff');
      expect(result.output, tool).toContain('@Name');
      expect(result.output, tool).toContain('team_manage configure');
    }
  });

  it('keeps read-only inspection and coordination available', async () => {
    const ctx = workspaceCtx();
    writeFileSync(path.join(ctx.cwd, 'delegate-read.txt'), 'hello from the workspace');

    const read = await executeCoworkTool(ctx, 'read_file', { path: 'delegate-read.txt' }, perms, scope);
    expect(read.ok).toBe(true);
    expect(read.output).toContain('hello from the workspace');

    const status = await executeCoworkTool(ctx, 'run_command', { action: 'status', id: 'cmd-missing' }, perms, scope);
    expect(status.output).not.toContain('delegating chief of staff');

    const roster = await executeCoworkTool(ctx, 'team_manage', { action: 'list' }, perms, scope);
    expect(roster.ok).toBe(true);
    expect(roster.output).toContain('Writer');
  });

  it('gates only when the work can reach a capable or promotable teammate', async () => {
    expect(delegatesWorkOnly(chief, [chief, writer])).toBe(true);
    // The chief holds writes, so it can grant them to a read-only teammate.
    expect(delegatesWorkOnly(chief, [chief, reader])).toBe(true);
    // Without writes (or without the chief role) it cannot grant them: gating would deadlock.
    expect(delegatesWorkOnly({ ...chief, allowWrites: false }, [chief, reader])).toBe(false);
    expect(delegatesWorkOnly({ ...chief, chiefOfStaff: false }, [chief, reader])).toBe(false);
    expect(delegatesWorkOnly(chief, [chief])).toBe(false);
    expect(delegatesWorkOnly({ ...chief, delegateOnly: false }, [writer, chief])).toBe(false);

    const ctx = workspaceCtx();
    const allowed = await executeCoworkTool(
      ctx,
      'write_file',
      { path: 'delegate-allowed.txt', content: 'ok' },
      { ...perms, delegateOnly: false },
      { ...scope, agent: writer },
    );
    expect(allowed.ok).toBe(true);
  });

  it('tells the active chief to delegate in the group prompt', () => {
    const active = String(buildCoworkMessages(chief, room, [chief, writer], [])[0]!.content);
    expect(active).toContain('DELEGATE the work instead of doing it yourself');
    expect(active).toContain('Read-only inspection IS yours');

    const soloRoom = { ...room, memberIds: [chief.id] };
    const solo = String(buildCoworkMessages(chief, soloRoom, [chief], [])[0]!.content);
    expect(solo).not.toContain('DELEGATE the work instead of doing it yourself');
    expect(solo).toContain('YOU ARE THE CHIEF OF STAFF');
  });
});

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  extractInTurnLearnedItem,
  parseLearningReflection,
} from '../src/learning/reflection.js';
import { CoworkStore } from '../src/cowork/store.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import { SkillStore } from '../src/skills/skills.js';
import { PendingSkillStore } from '../src/skills/pending.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { agentProfileInstructions, sanitizeAgentProfile } from '../src/cowork/profile-config.js';
import { runConversationTurn, type CoworkRunnerDeps } from '../src/cowork/runner.js';
import { ensureGituHome, updateWorkspaceSettings } from '../src/workspace/home.js';
import type { ToolContext } from '../src/tools/tools.js';
import type { NativeTaskInput } from '../src/llm/native-task.js';
import { runNativeCodexTask } from '../src/coding/native-codex-supervisor.js';
import { TaskLedger } from '../src/ledger/task-ledger.js';
import { PolicyEngine } from '../src/policy/policy.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';

const ROOT = mkdtempSync(path.join(tmpdir(), 'learning-fix-'));
const WORKSPACE = path.join(ROOT, 'workspace');
mkdirSync(WORKSPACE, { recursive: true });
writeFileSync(path.join(WORKSPACE, 'package.json'), '{"name":"learning-fix-test"}');

describe('learning reflection parser & extraction', () => {
  it('parses canonical Gitu JSON, flat JSON, and fenced JSON reflections', () => {
    const canonical = JSON.stringify({
      thought: 'repeatable',
      action: {
        type: 'tool_call',
        tool: 'create_skill',
        params: { name: 'deploy-flow', description: 'Deploy checklist', instructions: '1. build 2. verify', global: true },
      },
    });
    expect(parseLearningReflection(canonical)).toMatchObject({
      tool: 'create_skill',
      name: 'deploy-flow',
      global: true,
    });

    const flatFenced = '```json\n{"tool":"create_skill","params":{"name":"inbox-triage","description":"Triage mail","instructions":"1. fetch 2. flag","global":false}}\n```';
    expect(parseLearningReflection(flatFenced)).toMatchObject({
      tool: 'create_skill',
      name: 'inbox-triage',
      global: false,
    });

    const flatPattern = '{"action":"record_pattern","subject":"run tsc before vitest","evidence":"caught type bug"}';
    expect(parseLearningReflection(flatPattern)).toMatchObject({
      tool: 'record_pattern',
      subject: 'run tsc before vitest',
    });

    expect(parseLearningReflection('{"thought":"none","action":{"type":"complete","summary":"nothing to learn","chat":true}}')).toBeUndefined();
  });

  it('extracts in-turn created/staged skills and memories', () => {
    expect(
      extractInTurnLearnedItem(
        'create_skill',
        { name: 'release-check', description: 'Pre-release verification', global: true },
        { ok: true, output: 'Created skill "release-check".' },
      ),
    ).toMatchObject({ kind: 'skill_created', title: 'release-check', scope: 'global' });

    expect(
      extractInTurnLearnedItem(
        'create_skill',
        { name: 'staged-flow', description: 'Needs approval' },
        { ok: true, output: 'Skill creation for "staged-flow" is STAGED for approval (id psk-123).' },
      ),
    ).toMatchObject({ kind: 'skill_staged', title: 'staged-flow', stagedId: 'psk-123' });

    expect(
      extractInTurnLearnedItem(
        'agent_memory',
        { action: 'remember', claim: 'Always deploy on Friday mornings' },
        { ok: true, output: 'Remembered.' },
      ),
    ).toMatchObject({ kind: 'memory', title: 'Always deploy on Friday mornings' });
  });
});

describe('agent profile tone, habits, and role title persistence', () => {
  it('preserves tone, working habits, and role title and injects them into agent instructions', () => {
    const profile = sanitizeAgentProfile({
      description: 'Research specialist',
      roles: [{ id: 'r1', name: 'Lead Researcher', title: 'Principal Analyst', responsibilities: 'Verify competitor pricing' }],
      primaryRoleId: 'r1',
      personality: {
        tone: 'executive',
        proactivity: 'proactive',
        communicationStyle: 'Bullet-first briefings.',
        habits: 'Always cite sources with dates.',
        traits: ['Analytical', 'Thorough'],
      },
    });
    expect(profile.personality?.tone).toBe('executive');
    expect(profile.personality?.habits).toBe('Always cite sources with dates.');
    expect(profile.roles?.[0]?.title).toBe('Principal Analyst');

    const prompt = agentProfileInstructions(profile);
    expect(prompt).toContain('Tone: executive.');
    expect(prompt).toContain('Working habits: Always cite sources with dates.');
    expect(prompt).toContain('Lead Researcher — Principal Analyst (primary)');

    // Explicitly passing an empty roles array deletes the last role.
    const cleared = sanitizeAgentProfile({ roles: [] }, profile);
    expect(cleared.roles).toEqual([]);
  });

  it('stores agent memory with explicit UI kinds mapped cleanly to MemoryType', () => {
    const mem = new CoworkMemory(MemoryStore.forProject(WORKSPACE), 'learning-fix-test');
    const fakeAgent = { id: 'a-1', name: 'PA' } as never;
    mem.remember(fakeAgent, 'Never force-push main', 'rule');
    mem.remember(fakeAgent, 'Prefers dark mode charts', 'preference');
    const entries = mem.entries(fakeAgent);
    expect(entries.some((e) => e.claim === 'Never force-push main' && e.type === 'constraint')).toBe(true);
    expect(entries.some((e) => e.claim === 'Prefers dark mode charts' && e.type === 'preference')).toBe(true);
  });
});

describe('native Codex auto-learn and reporting', () => {
  it('runs coworkAutoLearn after a native Codex cowork turn, honors skillApproval, and attaches learned items to the message', async () => {
    updateWorkspaceSettings({ coworkLearning: { mode: 'reactive', skillApproval: true } });
    try {
      const store = new CoworkStore(path.join(ROOT, 'native-cowork-learn.json'));
      const agent = store.saveAgent({ name: 'Scout', systemPrompt: 'Research carefully.', allowConfig: true });
      const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });
      const trigger = store.appendMessage(conv.id, { role: 'user', text: 'Inspect project files', via: 'web' });

      const reflectionJson = JSON.stringify({
        tool: 'create_skill',
        params: {
          name: 'native-project-audit',
          description: 'Audit project structure',
          instructions: '1. list files 2. check package.json',
          global: true,
        },
      });
      const complete = vi.fn(async () => reflectionJson);
      const runTurn = vi.fn(async (input: NativeTaskInput) => {
        input.onThread('th-1');
        input.onTurn('t-1');
        const call = await input.onRequest('item/tool/call', {
          turnId: 't-1',
          callId: 'c-1',
          tool: 'read_file',
          arguments: { path: 'package.json' },
        });
        expect(call['success']).toBe(true);
        await input.onEvent('item/completed', {
          turnId: 't-1',
          item: { id: 'msg-1', type: 'agentMessage', phase: 'final_answer', text: 'Checked the workspace files.' },
        });
        return { threadId: 'th-1', turnId: 't-1', status: 'completed' as const };
      });
      const client = {
        name: 'mock-native',
        complete,
        nativeTask: { mode: 'codex-native' as const, runTurn },
      };

      const detached: Promise<void>[] = [];
      const deps: CoworkRunnerDeps = {
        agents: store.listAgents(),
        store,
        memory: new CoworkMemory(MemoryStore.forProject(WORKSPACE), 'learning-fix-test'),
        resolveLlm: () => client as never,
        toolContext: () => ({ cwd: WORKSPACE, guard: ProjectGuard.detect(WORKSPACE), skills: SkillStore.forProject(WORKSPACE) }) as unknown as ToolContext,
        background: (work) => detached.push(work),
      };

      const turnResult = await runConversationTurn({
        conversation: conv,
        history: store.messages(conv.id),
        trigger,
        deps,
        append: (m) => store.appendMessage(conv.id, m),
      });
      await Promise.allSettled(detached);

      expect(turnResult.error).toBeUndefined();
      expect(runTurn).toHaveBeenCalledOnce();
      expect(complete).toHaveBeenCalledOnce();
      const pending = PendingSkillStore.forHome().pending();
      expect(pending.some((p) => p.name === 'native-project-audit')).toBe(true);
      const lastMsg = store.messages(conv.id).at(-1)!;
      expect(lastMsg.text).toContain('Checked the workspace files.');
      expect(lastMsg.learned?.some((it) => it.kind === 'skill_staged' && it.title === 'native-project-audit')).toBe(true);
      expect(store.recentLearning(10).some((it) => it.title === 'native-project-audit')).toBe(true);
    } finally {
      updateWorkspaceSettings({ coworkLearning: undefined });
    }
  });

  it('runs post-run autoLearn for native Codex Coding Agent and attaches created skills onto report.learned', async () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'native-coding-learn-'));
    writeFileSync(path.join(repo, 'package.json'), '{"name":"native-coding-learn"}');
    writeFileSync(path.join(repo, 'app.txt'), 'v1\n');
    const guard = ProjectGuard.detect(repo);
    const ledger = TaskLedger.create({
      repoRoot: repo,
      project: guard.lock,
      goal: 'Update app.txt and learn pattern',
      mode: 'agent',
    });
    ledger.ensureInitialWorkPhase(ledger.data.goal);
    const memory = MemoryStore.forProject(repo);
    const skills = SkillStore.forProject(repo);
    const events: string[] = [];

    const reflectionJson = JSON.stringify({
      thought: 'repeatable workflow',
      action: {
        type: 'tool_call',
        tool: 'create_skill',
        params: {
          name: 'app-txt-update',
          description: 'How to update app.txt cleanly',
          instructions: '1. edit app.txt 2. verify contents',
          global: false,
        },
      },
    });
    const runTurn = vi.fn(async (input: NativeTaskInput) => {
      input.onThread('thread-1');
      input.onTurn('turn-1');
      await input.onRequest('item/tool/call', {
        turnId: 'turn-1',
        callId: 'call-1',
        tool: 'gitu_write_file',
        arguments: { path: 'app.txt', content: 'v2\n' },
      });
      await input.onEvent('item/completed', {
        turnId: 'turn-1',
        item: { id: 'ans-1', type: 'agentMessage', phase: 'final_answer', text: 'Updated app.txt to v2.' },
      });
      return { threadId: 'thread-1', turnId: 'turn-1', status: 'completed' as const };
    });
    const llm = Object.assign(new ScriptedMockLlm([() => reflectionJson]), {
      nativeTask: { mode: 'codex-native' as const, runTurn },
    });

    const result = await runNativeCodexTask({
      goal: 'Update app.txt and learn pattern',
      message: 'Update app.txt and learn pattern',
      config: {
        cwd: repo,
        llm,
        mode: 'agent',
        requirePlanReview: false,
        autoLearn: true,
        skills,
        onEvent: (line) => events.push(line),
        approvalHandler: async () => true,
      },
      guard,
      ledger,
      policy: new PolicyEngine({ autoApprove: true }),
      memory,
      signal: new AbortController().signal,
    });

    expect(result.report.status).toBe('complete');
    expect(skills.get('app-txt-update'), events.join('\n')).toBeTruthy();
    expect(result.report.learned?.some((it) => it.kind === 'skill_created' && it.title === 'app-txt-update')).toBe(true);
    expect(events.some((e) => e.includes('auto-saved skill "app-txt-update"'))).toBe(true);
  });
});

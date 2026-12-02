import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import { builtinSkillByName, builtinSkills } from '../src/skills/builtin.js';
import { renderSkillContract, SkillStore } from '../src/skills/skills.js';
import { buildSystemPrompt } from '../src/agent/prompt.js';
import { buildTaskStrategySection, strategySkillFor } from '../src/agent/task-strategy.js';

function makeProject(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hermes-builtin-skills-'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'builtin-skills-test' }));
  return dir;
}

describe('built-in skill tier', () => {
  it('ships strategy + UI expertise as skills, visible through forProject', () => {
    const store = SkillStore.forProject(makeProject());
    const names = store.list().map((s) => s.name);
    for (const expected of ['strategy-bug-fix', 'strategy-refactor', 'strategy-test-failure', 'strategy-explore', 'strategy-feature', 'frontend-quality-bar', 'browser']) {
      expect(names).toContain(expected);
    }
    expect(store.get('strategy-bug-fix')?.scope).toBe('builtin');
    expect(store.get('browser')?.scope).toBe('builtin');
  });

  it('does not add builtins when constructed with the 2-arg form (isolation for embedders)', () => {
    const dir = makeProject();
    const scoped = new SkillStore(SkillStore.projectSkillsDir(dir), tmpdir());
    expect(scoped.list()).toEqual([]);
  });

  it('lets a user skill shadow a built-in by name without touching it', () => {
    const dir = makeProject();
    const store = SkillStore.forProject(dir);
    store.create({ name: 'strategy-bug-fix', description: 'team custom', instructions: 'TEAM CUSTOM STRATEGY: use our internal reproducer script first.' });

    const shadowed = store.get('strategy-bug-fix')!;
    expect(shadowed.scope).toBe('project');
    expect(shadowed.instructions).toContain('TEAM CUSTOM STRATEGY');

    // The activation mechanism picks up the shadowed content.
    expect(strategySkillFor('bug-fix', store).instructions).toContain('TEAM CUSTOM STRATEGY');
    expect(buildTaskStrategySection('Fix the crash', true, store)).toContain('TEAM CUSTOM STRATEGY');

    // Without a store, the built-in content is used.
    expect(buildTaskStrategySection('Fix the crash', true)).toContain('shortest evidence path');

    // Removing the user copy reveals the built-in again.
    expect(store.remove('strategy-bug-fix')).toBe(true);
    expect(store.get('strategy-bug-fix')?.scope).toBe('builtin');
  });

  it('keeps every strategy skill aligned with its task kind', () => {
    for (const skill of builtinSkills()) {
      if (!skill.taskKind) continue;
      expect(skill.name).toBe(`strategy-${skill.taskKind}`);
      expect(skill.instructions).toContain('TASK STRATEGY');
    }
  });

  it('exposes builtins to the resolver so use_skill can load them', () => {
    const store = SkillStore.forProject(makeProject());
    const resolution = store.resolver().resolve('strategy-bug-fix');
    expect(resolution.highConfidence.some((s) => s.name === 'strategy-bug-fix')).toBe(true);
  });
});

describe('frontend quality bar as a skill', () => {
  it('exists as a built-in and injects into the system prompt for UI tasks', () => {
    const skill = builtinSkillByName('frontend-quality-bar');
    expect(skill).toBeTruthy();
    const dir = makeProject();
    const guard = ProjectGuard.detect(dir);
    const memory = { renderForPrompt: () => '' } as unknown as MemoryStore;
    const prompt = buildSystemPrompt(guard, memory, { uiTask: true });
    expect(prompt).toContain('FRONTEND QUALITY BAR');
    expect(prompt).toContain('intent map');
    expect(prompt).toContain('Do not invent buttons');

    const plain = buildSystemPrompt(guard, memory, { uiTask: false });
    expect(plain).not.toContain('FRONTEND QUALITY BAR');
  });

  it('accepts a shadowing override via uiQualityInstructions', () => {
    const dir = makeProject();
    const guard = ProjectGuard.detect(dir);
    const memory = { renderForPrompt: () => '' } as unknown as MemoryStore;
    const store = SkillStore.forProject(dir);
    store.create({ name: 'frontend-quality-bar', description: 'team bar', instructions: 'TEAM UI RULES: 8px grid only.' });
    const prompt = buildSystemPrompt(guard, memory, {
      uiTask: true,
      uiQualityInstructions: store.get('frontend-quality-bar')?.instructions,
    });
    expect(prompt).toContain('TEAM UI RULES');
    expect(prompt).not.toContain('intent map');
  });

  it('uses a small durable contract while keeping the full procedure in the skill store', () => {
    const skill = builtinSkillByName('frontend-quality-bar')!;
    const contract = renderSkillContract(skill, 260);
    expect(contract.length).toBeLessThanOrEqual(260);
    expect(contract).toContain('frontend-quality-bar');
    expect(contract).toContain('intent map');
    expect(contract).toContain('Every interactive control');
    expect(skill.instructions.length).toBeGreaterThan(contract.length);
  });

  it('caps the per-turn skill catalog while keeping active skills first', () => {
    const store = SkillStore.forProject(makeProject());
    for (let i = 0; i < 12; i++) {
      store.create({ name: `playbook-${i}`, description: `Long description ${'d'.repeat(300)}`, instructions: `Do the thing ${i}.` });
    }
    const prompt = store.renderForPrompt(['playbook-11'], { maxSkills: 4, descriptionMaxChars: 80 });
    expect(prompt).toContain('playbook-11');
    expect(prompt).toContain('[ACTIVE IN CURRENT TASK]');
    expect(prompt).toContain('more skill(s) available via list_skills');
    expect(prompt.length).toBeLessThan(700);
  });
});

describe('pikpam-ecosystem skill states its real capability boundary', () => {
  it('points agents at the real Pikpam Cloud HTTP API, not just an absent CLI', () => {
    const skill = builtinSkillByName('pikpam-ecosystem')!;
    expect(skill).toBeTruthy();
    // The CLI exists only inside a Pikpam customer VPS, so the skill must name
    // the HTTP surface agents can actually reach through a saved connection.
    expect(skill.instructions).toContain('/api/cloud/vps/my-instances');
    expect(skill.instructions).toContain('/api/cloud/domains/search');
    expect(skill.instructions).toContain('connection_read');
    expect(skill.instructions).toContain('connection_operation');
    expect(skill.description).toContain('only inside a Pikpam customer VPS');
    // A saved SSH connection is generic shell, not Pikpam platform access.
    expect(skill.instructions).toContain('generic remote shell, not Pikpam platform access');
  });

  it('forbids claiming a purchase completed, because checkout needs a human', () => {
    const skill = builtinSkillByName('pikpam-ecosystem')!;
    expect(skill.instructions).toContain('You cannot buy a domain or a VPS');
    expect(skill.instructions).toContain('Paystack');
    expect(skill.instructions).toContain('Never state that a domain is registered');
    // An ambiguous order can create a second invoice.
    expect(skill.instructions).toContain('Do not retry an order');
  });
});

describe('browser workflow as a capability-gated skill', () => {
  it('loads only when the host provides the browser capability', () => {
    const store = SkillStore.forProject(makeProject());

    const unavailable = store.activate('browser', { availableTools: ['read_file'] });
    expect(unavailable.ok).toBe(false);
    expect(unavailable.code).toBe('SKILL_REQUIREMENTS_UNMET');

    const available = store.activate('browser', { availableTools: ['read_file', 'browser'] });
    expect(available.ok).toBe(true);
    expect(available.skill?.instructions).toContain('browse');
  });

  it('accepts the versioned reference emitted by list_skills', () => {
    const store = SkillStore.forProject(makeProject());

    expect(store.get('browser@1')?.name).toBe('browser');
    expect(store.activate('browser@1', { availableTools: ['browser'] }).ok).toBe(true);
    expect(store.get('browser@2')).toBeUndefined();
  });
});

describe('team-design consultative hiring skill', () => {
  it('registers as a built-in skill and instructs consulting with interactive choices before hiring', () => {
    const store = SkillStore.forProject(makeProject());
    const entry = store.get('team-design');
    expect(entry?.scope).toBe('builtin');

    const skill = builtinSkillByName('team-design')!;
    expect(skill).toBeTruthy();
    expect(skill.instructions).toContain('team_manage');
    expect(skill.instructions).toContain('output form');
    expect(skill.instructions).toContain('ask_user');
    expect(skill.instructions).toContain('create_group');
    expect(skill.instructions).toContain('addToCurrentChat:false');
  });
});

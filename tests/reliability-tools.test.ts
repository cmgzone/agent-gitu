import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Executor } from '../src/executor/executor.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { TaskLedger } from '../src/ledger/task-ledger.js';
import { LoopDetector } from '../src/loop/loop-detector.js';
import { PolicyEngine } from '../src/policy/policy.js';
import { formatToolValidationError, toolListFiles, toolSearchFiles, validateToolParams } from '../src/tools/tools.js';

function makeProject(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hermes-rtools-'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'rtools-test' }));
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
  return dir;
}

function makeExecutor(): {
  executor: Executor;
  guard: ProjectGuard;
  ledger: TaskLedger;
  policyCalls: () => number;
  loopCalls: () => number;
} {
  const dir = makeProject();
  const guard = ProjectGuard.detect(dir);
  const ledger = TaskLedger.create({ repoRoot: path.resolve(dir), goal: 'tools reliability', project: guard.lock, mode: 'fast' });
  let policyCalls = 0;
  let loopCalls = 0;
  const policy = {
    evaluate: async () => {
      policyCalls += 1;
      return { allowed: true, tier: 'safe' as const, reason: 'stub' };
    },
  } as unknown as PolicyEngine;
  const loopDetector = {
    evaluate: () => {
      loopCalls += 1;
      return { allowed: true, reason: undefined, errorSig: undefined };
    },
    fileEditPressure: () => ({ blocked: false, edits: 0, evidence: 0 }),
  } as unknown as LoopDetector;
  const executor = new Executor(guard, ledger, policy, loopDetector);
  return { executor, guard, ledger, policyCalls: () => policyCalls, loopCalls: () => loopCalls };
}

describe('validateToolParams — schema boundary', () => {
  it('rejects read_file(undefined)', () => {
    const v = validateToolParams('read_file', { path: undefined });
    expect(v.valid).toBe(false);
    expect(v.error).toContain('Missing required parameter "path"');
  });

  it('rejects read_file with no params object at all', () => {
    const v = validateToolParams('read_file', undefined);
    expect(v.valid).toBe(false);
    expect(v.error).toContain('must be a JSON object');
  });

  it('rejects read_file with a non-string path', () => {
    const v = validateToolParams('read_file', { path: 42 });
    expect(v.valid).toBe(false);
    expect(v.error).toContain('must be a string');
  });

  it('requires a boolean for an explicit read refresh', () => {
    expect(validateToolParams('read_file', { path: 'src/a.ts', refresh: true }).valid).toBe(true);
    expect(validateToolParams('read_file', { path: 'src/a.ts', refresh: 'true' }).valid).toBe(false);
  });

  it('rejects a missing write_file path', () => {
    const v = validateToolParams('write_file', { content: 'hello' });
    expect(v.valid).toBe(false);
    expect(v.error).toContain('"path"');
  });

  it('rejects write_file with non-string content', () => {
    const v = validateToolParams('write_file', { path: 'src/x.ts', content: { not: 'a string' } });
    expect(v.valid).toBe(false);
    expect(v.error).toContain('"content"');
  });

  it('rejects apply_edit with empty oldString', () => {
    const v = validateToolParams('apply_edit', { path: 'src/x.ts', oldString: '', newString: 'y' });
    expect(v.valid).toBe(false);
    expect(v.error).toContain('"oldString"');
  });

  it('rejects an empty search pattern', () => {
    expect(validateToolParams('search_files', { pattern: '' }).valid).toBe(false);
    expect(validateToolParams('search_files', { pattern: '   ' }).valid).toBe(false);
    expect(validateToolParams('search_files', { pattern: 'undefined' }).valid).toBe(false);
    expect(validateToolParams('search_files', {}).valid).toBe(false);
  });

  it('rejects run_command with a missing command', () => {
    const v = validateToolParams('run_command', {});
    expect(v.valid).toBe(false);
    expect(v.error).toContain('"command"');
  });

  it('rejects web_fetch with a missing url', () => {
    const v = validateToolParams('web_fetch', {});
    expect(v.valid).toBe(false);
    expect(v.error).toContain('"url"');
  });

  it('accepts well-formed calls', () => {
    expect(validateToolParams('read_file', { path: 'src/a.ts' }).valid).toBe(true);
    expect(validateToolParams('search_files', { pattern: 'export', path: 'src' }).valid).toBe(true);
    expect(validateToolParams('run_command', { command: 'npm test' }).valid).toBe(true);
    expect(validateToolParams('write_file', { path: 'src/x.ts', content: 'x' }).valid).toBe(true);
    expect(validateToolParams('list_files', { path: 'src' }).valid).toBe(true);
  });

  it('validates browse actions and parameters', () => {
    expect(validateToolParams('browse', { action: 'navigate', url: 'https://example.com' }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'navigate' }).valid).toBe(false);
    expect(validateToolParams('browse', { action: 'fly' }).valid).toBe(false);
    expect(validateToolParams('browse', { action: 'type', text: 'hello' }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'type' }).valid).toBe(false);
    expect(validateToolParams('browse', { action: 'fill', selector: '#a', text: 'v' }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'fill', text: 'v' }).valid).toBe(false);
    expect(validateToolParams('browse', { action: 'click', selector: '#a' }).valid).toBe(true);
    expect(validateToolParams('browse', { action: 'click' }).valid).toBe(false);
  });

  it('validates delegate tasks', () => {
    expect(validateToolParams('delegate', { agent: 'explore', task: 'scan the repo' }).valid).toBe(true);
    expect(validateToolParams('delegate', { tasks: [{ agent: 'explore', task: 'scan' }] }).valid).toBe(true);
    expect(validateToolParams('delegate', { tasks: [] }).valid).toBe(false);
    expect(validateToolParams('delegate', { tasks: [{ agent: '', task: 'scan' }] }).valid).toBe(false);
    expect(validateToolParams('delegate', { tasks: [{ agent: 'explore' }] }).valid).toBe(false);
    expect(validateToolParams('delegate', {}).valid).toBe(false);
  });

  it('validates agent_status ids', () => {
    expect(validateToolParams('agent_status', {}).valid).toBe(true);
    expect(validateToolParams('agent_status', { id: 'sub-abc' }).valid).toBe(true);
    expect(validateToolParams('agent_status', { id: 42 }).valid).toBe(false);
  });
});

describe('Executor schema boundary — validation before guard/policy', () => {
  it('rejects read_file(undefined) without touching the policy or loop detector', async () => {
    const { executor, policyCalls, loopCalls } = makeExecutor();
    const outcome = await executor.execute({
      tool: 'read_file',
      params: { path: undefined },
      reason: 'test',
      expected: 'content',
    });
    expect(outcome.result.ok).toBe(false);
    expect(outcome.result.output).toContain('INVALID TOOL CALL');
    expect(outcome.result.output).toContain('Tool: read_file');
    expect(policyCalls()).toBe(0);
    expect(loopCalls()).toBe(0);
  });

  it('rejects an empty search pattern before resolving any project path', async () => {
    const { executor, policyCalls, loopCalls } = makeExecutor();
    const outcome = await executor.execute({
      tool: 'search_files',
      params: { pattern: '   ' },
      reason: 'test',
      expected: 'matches',
    });
    expect(outcome.result.ok).toBe(false);
    expect(outcome.result.output).toContain('INVALID TOOL CALL');
    expect(policyCalls()).toBe(0);
    expect(loopCalls()).toBe(0);
  });

  it('rejects non-string write_file content at the boundary (never writes a file)', async () => {
    const { executor, ledger, guard } = makeExecutor();
    const outcome = await executor.execute({
      tool: 'write_file',
      params: { path: 'src/injected.ts', content: { sneaky: true } },
      reason: 'test',
      expected: 'file written',
    });
    expect(outcome.result.ok).toBe(false);
    expect(outcome.result.output).toContain('INVALID TOOL CALL');
    const action = ledger.data.actions.at(-1);
    expect(action?.errorSignature).toBe('invalid-tool-params');
    // The file must never have been created.
    expect(existsSync(path.join(guard.lock.repoRoot, 'src', 'injected.ts'))).toBe(false);
  });

  it('produces a deterministic recovery prompt', () => {
    const params = { path: undefined };
    const v = validateToolParams('read_file', params);
    const first = formatToolValidationError('read_file', params, v);
    const second = formatToolValidationError('read_file', params, v);
    expect(first).toBe(second);
    expect(first).toContain('INVALID TOOL CALL');
    expect(first).toContain('Tool: read_file');
    expect(first).toContain('Problem:');
    expect(first).toContain('Required Schema:');
    expect(first).toContain('Received:');
    expect(first).toContain('Correction:');
  });

  it('lets valid calls through to the policy (boundary is not a blanket block)', async () => {
    const { executor, policyCalls } = makeExecutor();
    const outcome = await executor.execute({
      tool: 'list_files',
      params: { path: 'src' },
      reason: 'test',
      expected: 'files listed',
    });
    expect(outcome.result.ok).toBe(true);
    expect(policyCalls()).toBe(1);
  });
});

describe('Executor enforcement pipeline order', () => {
  it('enforces the project boundary BEFORE instruction, policy, and loop judgment', async () => {
    const { executor, guard, ledger, policyCalls, loopCalls } = makeExecutor();
    // Even a hard instruction that would forbid the write must not win over
    // the boundary — the boundary gate runs first.
    ledger.addInstruction({ text: 'only edit inside.ts', type: 'constraint', enforcement: 'hard', status: 'active', source: 'follow-up' });

    const outcome = await executor.execute({
      tool: 'write_file',
      params: { path: '../escaped.ts', content: 'x' },
      reason: 'test',
      expected: 'file written',
    });

    expect(outcome.result.ok).toBe(false);
    expect(outcome.deniedByPolicy).toContain('DENIED by project boundary');
    expect(outcome.blockedByLoop).toBeUndefined();
    expect(ledger.data.actions.at(-1)?.status).toBe('denied');
    expect(policyCalls()).toBe(0);
    expect(loopCalls()).toBe(0);
    expect(existsSync(path.join(guard.lock.repoRoot, '..', 'escaped.ts'))).toBe(false);
  });

  it('runs the user InstructionPolicy BEFORE the normal policy and loop protection', async () => {
    const { executor, ledger, policyCalls, loopCalls } = makeExecutor();
    ledger.addInstruction({ text: 'no npm install', type: 'constraint', enforcement: 'hard', status: 'active', source: 'follow-up' });

    const outcome = await executor.execute({
      tool: 'run_command',
      params: { command: 'npm install left-pad' },
      reason: 'test',
      expected: 'installed',
    });

    expect(outcome.result.ok).toBe(false);
    expect(outcome.deniedByPolicy).toContain('USER INSTRUCTION VIOLATION');
    expect(outcome.blockedByLoop).toBeUndefined();
    expect(ledger.data.actions.at(-1)?.status).toBe('denied');
    // Under the pipeline order schema > boundary > instruction > policy > loop,
    // neither the safety policy nor the loop detector is consulted on an
    // instruction denial.
    expect(policyCalls()).toBe(0);
    expect(loopCalls()).toBe(0);
  });

  it('still blocks repeated identical failing calls — loop protection survives the reorder', async () => {
    // Real LoopDetector: the shared helper's stub never blocks.
    const dir = makeProject();
    const guard = ProjectGuard.detect(dir);
    const ledger = TaskLedger.create({ repoRoot: path.resolve(dir), goal: 'loop reorder', project: guard.lock, mode: 'fast' });
    const executor = new Executor(guard, ledger, new PolicyEngine(true), new LoopDetector());

    await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });
    await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });
    const outcome = await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });

    expect(outcome.result.ok).toBe(false);
    expect(outcome.blockedByLoop).toBeTruthy();
    expect(ledger.data.actions.at(-1)?.status).toBe('blocked');
  });

  it('runs the loop guard BEFORE the normal safety/approval policy', async () => {
    // Real LoopDetector + counting policy: a repeated failing call must be
    // blocked by loop heuristics without ever reaching the approval policy.
    const dir = makeProject();
    const guard = ProjectGuard.detect(dir);
    const ledger = TaskLedger.create({ repoRoot: path.resolve(dir), goal: 'loop before policy', project: guard.lock, mode: 'fast' });
    let policyCalls = 0;
    const countingPolicy = {
      evaluate: async () => {
        policyCalls += 1;
        return { tier: 'safe' as const, allowed: true, requiresApproval: false, reason: 'stub' };
      },
    } as unknown as PolicyEngine;
    const executor = new Executor(guard, ledger, countingPolicy, new LoopDetector());

    await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });
    await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });
    const outcome = await executor.execute({ tool: 'read_file', params: { path: 'src/missing.ts' }, reason: 'test', expected: 'content' });

    expect(outcome.blockedByLoop).toBeTruthy();
    // Only the two earlier (loop-allowed) calls consulted the policy — the
    // blocked third call never reached the approval layer.
    expect(policyCalls).toBe(2);
  });
});

describe('toolSearchFiles — language-agnostic search engine', async () => {
  function searchProject(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'hermes-search-'));
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'search-test' }));
    writeFileSync(
      path.join(dir, 'enum.ts'),
      ['export const ActivityKind =', '  | "project_created"', '  | "task_created"', '  | "document_created"'].join('\n'),
    );
    writeFileSync(path.join(dir, 'util.py'), 'def connect(a, b):\n    return a.b  # a dot call\n');
    mkdirSync(path.join(dir, 'vendor'), { recursive: true });
    writeFileSync(path.join(dir, 'vendor', 'gen.py'), 'def connect(a, b):\n    return 1\n');
    writeFileSync(path.join(dir, 'README.md'), 'connect the dots\n');
    return dir;
  }
  const search = (dir: string, params: Record<string, unknown>) => {
    const guard = ProjectGuard.detect(dir);
    return toolSearchFiles({ guard } as unknown as Parameters<typeof toolSearchFiles>[0], params);
  };

  it('literal mode matches plain text without regex escaping traps', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'a.b', mode: 'literal', include: ['**/*.py'] });
    expect(r.ok).toBe(true);
    expect(r.output).toContain('util.py');
    expect(r.output).toContain('return a.b');
    expect(r.output).toContain('mode=literal');
  });

  it('default regex mode keeps the classic path:line: text behavior', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'export const' });
    expect(r.ok).toBe(true);
    expect(r.output).toContain('enum.ts:1: export const ActivityKind =');
    expect(r.output).toContain('matches=1');
  });

  it('regex matches across lines in any language (multiline span)', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'ActivityKind[\\s\\S]{0,120}?document_created' });
    expect(r.ok).toBe(true);
    const matchLine = r.output.split('\n').find((l) => l.startsWith('enum.ts:'));
    expect(matchLine).toBeTruthy();
    // The full matched text is shown with visible line breaks.
    expect(matchLine).toContain('ActivityKind');
    expect(matchLine).toContain('document_created');
    expect(matchLine).toContain('⏎');
    expect(r.output).toContain('multiline=true');
  });

  it('dotall flag (s) lets the dot cross lines', async () => {
    const dir = searchProject();
    const noS = await search(dir, { pattern: 'ActivityKind.{0,40}task_created' });
    const withS = await search(dir, { pattern: 'ActivityKind.{0,40}task_created', flags: 's' });
    expect(noS.output).toContain('(no matches)');
    expect(withS.output).toContain('task_created');
    expect(withS.output).toContain('multiline=true');
  });

  it('rejects unsupported flags instead of silently ignoring them', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'x', flags: 'igx' });
    expect(r.ok).toBe(false);
    expect(r.output).toContain('unsupported flags');
  });

  it('include filters by glob, exclude removes subtrees', async () => {
    const dir = searchProject();
    const py = await search(dir, { pattern: 'connect', include: ['**/*.py'] });
    expect(py.output).toContain('util.py');
    expect(py.output).toContain('vendor/gen.py'); // include is extension-only; vendor needs exclude
    const notVendor = await search(dir, { pattern: 'connect', exclude: ['vendor/**'] });
    expect(notVendor.output).toContain('util.py');
    expect(notVendor.output).not.toContain('vendor');
    const mdOnly = await search(dir, { pattern: 'connect', include: ['*.md'] });
    expect(mdOnly.output).toContain('README.md');
    expect(mdOnly.output).not.toContain('.py');
  });

  it('contextLines emits neighboring lines with their numbers', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'task_created', contextLines: 1 });
    expect(r.ok).toBe(true);
    expect(r.output).toContain('project_created');
    expect(r.output).toContain('document_created');
    expect(r.output).toMatch(/    2: /);
  });

  it('maxResults caps matches and reports truncated=true', async () => {
    const dir = searchProject();
    const big = mkdirSync(path.join(dir, 'bulk'), { recursive: true });
    for (let i = 0; i < 10; i++) writeFileSync(path.join(big, `f${i}.txt`), 'needle here\n');
    const r = await search(dir, { pattern: 'needle', include: ['bulk/**'], maxResults: 3 });
    expect(r.ok).toBe(true);
    expect(r.output).toContain('matches=3');
    expect(r.output).toContain('truncated=true');
  });

  it('reports capabilities on empty results so the caller knows what ran', async () => {
    const dir = searchProject();
    const r = await search(dir, { pattern: 'definitely-not-present-xyz' });
    expect(r.ok).toBe(true);
    expect(r.output).toContain('(no matches)');
    expect(r.output).toContain('languageAware=false');
    expect(r.output).toContain('matches=0');
  });

  it('skips binary content instead of matching garbage', async () => {
    const dir = searchProject();
    // Contains the literal needle text but a NUL byte marks it binary.
    writeFileSync(path.join(dir, 'blob.bin'), Buffer.concat([Buffer.from('needle'), Buffer.from([0x00]), Buffer.from('needle')]));
    const r = await search(dir, { pattern: 'needle', include: ['**/*.bin'] });
    expect(r.output).toContain('(no matches)');
  });
  it('prunes packaged build copies before checking their contents, while preserving explicit access', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir), checked: string[] = [];
    const build = path.join(dir, 'dist-build8', 'mail-win32-x64', 'resources', 'app.asar.unpacked');
    mkdirSync(build, { recursive: true });
    writeFileSync(path.join(build, 'copy.ts'), 'generated needle');
    writeFileSync(path.join(dir, 'source.ts'), 'source needle');
    // A source file called "build" is not a generated directory.
    writeFileSync(path.join(dir, 'build'), 'build script needle');
    const readable = guard.assertReadableAsync.bind(guard);
    guard.assertReadableAsync = async file => { checked.push(file); await readable(file); };
    const defaults = await toolSearchFiles({ guard } as Parameters<typeof toolSearchFiles>[0], { pattern: 'needle' });
    expect(defaults.output).toContain('source.ts');
    expect(defaults.output).toContain('build:1:');
    expect(defaults.output).not.toContain('copy.ts');
    expect(checked.some(file => file.includes('dist-build8'))).toBe(false);
    const explicit = await search(dir, { pattern: 'needle', path: 'dist-build8' });
    expect(explicit.output).toContain('copy.ts');
    const selectedRoot = await search(dir, { pattern: 'needle', path: 'dist-build8/mail-win32-x64/resources/app.asar.unpacked' });
    expect(selectedRoot.output).toContain('copy.ts');
    const included = await search(dir, { pattern: 'needle', includeGenerated: true });
    expect(included.output).toContain('copy.ts');
  });
  it('honors compiler output paths while retaining source libraries with the same directory name', async () => {
    const dir = searchProject();
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { outDir: 'lib' } }));
    mkdirSync(path.join(dir, 'lib'));
    writeFileSync(path.join(dir, 'lib', 'compiled.js'), 'generated needle');
    mkdirSync(path.join(dir, 'src', 'lib'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'lib', 'source.ts'), 'source needle');
    const result = await search(dir, { pattern: 'needle' });
    expect(result.output).toContain('src/lib/source.ts');
    expect(result.output).not.toContain('compiled.js');
    expect((await search(dir, { pattern: 'needle', path: 'lib' })).output).toContain('compiled.js');
    expect((await search(dir, { pattern: 'needle', includeGenerated: true })).output).toContain('compiled.js');
  });
  it('services cancellation while a directory search is running', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir), controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 0);
    try {
      const r = await toolSearchFiles({ guard, signal: controller.signal } as Parameters<typeof toolSearchFiles>[0], { pattern: 'absent' });
      expect(r.ok).toBe(false);
      expect(r.output).toContain('cancelled');
    } finally { clearTimeout(timer); }
  });
  it('stops reading additional files as soon as the match limit is reached', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir), checked: string[] = [];
    writeFileSync(path.join(dir, 'a-match.txt'), 'needle');
    for (let i = 0; i < 30; i++) writeFileSync(path.join(dir, `zz-other-${i}.txt`), 'needle');
    const readable = guard.assertReadableAsync.bind(guard);
    guard.assertReadableAsync = async file => { checked.push(file); await readable(file); };
    const r = await toolSearchFiles({ guard } as Parameters<typeof toolSearchFiles>[0], { pattern: 'needle', maxResults: 1 });
    expect(r.output).toContain('matches=1');
    expect(r.output).toContain('results are partial');
    expect(checked.some(file => path.basename(file).startsWith('zz-other-'))).toBe(false);
  });
  it('prunes excluded build trees before walking or checking their files', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir), checked: string[] = [];
    const build = path.join(dir, 'packed-app'); mkdirSync(build); writeFileSync(path.join(build, 'bundle.js'), 'needle');
    const readable = guard.assertReadableAsync.bind(guard);
    guard.assertReadableAsync = async file => { checked.push(file); await readable(file); };
    const r = await toolSearchFiles({ guard } as Parameters<typeof toolSearchFiles>[0], { pattern: 'needle', exclude: ['packed-app/**'] });
    expect(r.output).toContain('(no matches)');
    expect(checked.some(file => file.includes('packed-app'))).toBe(false);
  });
  it('searches deeply nested source without a fixed elapsed-time cutoff', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir);
    const nested = path.join(dir, ...Array.from({ length: 14 }, (_, i) => `level-${i}`));
    mkdirSync(nested, { recursive: true }); writeFileSync(path.join(nested, 'source.txt'), 'deep needle');
    const clock = vi.spyOn(Date, 'now'); let elapsed = 0;
    clock.mockImplementation(() => elapsed += 1000);
    try {
      const r = await toolSearchFiles({ guard } as Parameters<typeof toolSearchFiles>[0], { pattern: 'deep needle' });
      expect(r.ok).toBe(true);
      expect(r.output).toContain('source.txt');
      expect(r.output).toContain('truncated=false');
    } finally { clock.mockRestore(); }
  });
  it('does not recurse forever through an in-project directory link', async () => {
    const dir = searchProject();
    symlinkSync(dir, path.join(dir, 'vendor', 'loop'), process.platform === 'win32' ? 'junction' : 'dir');
    const r = await search(dir, { pattern: 'definitely-not-present' });
    expect(r.ok).toBe(true); expect(r.output).toContain('truncated=false');
  });
  it('keeps the app event loop and Stop responsive during a pathological regex', async () => {
    const dir = searchProject(), guard = ProjectGuard.detect(dir), controller = new AbortController();
    writeFileSync(path.join(dir, 'slow.txt'), 'a'.repeat(80) + '!');
    let heartbeats = 0;
    const pulse = setInterval(() => heartbeats++, 20);
    const cancel = setTimeout(() => controller.abort(), 1000);
    const start = performance.now();
    try {
      const r = await toolSearchFiles({ guard, signal: controller.signal } as Parameters<typeof toolSearchFiles>[0],
        { pattern: '(a+)+$', include: ['slow.txt'] });
      expect(r.ok).toBe(false); expect(r.output).toContain('cancelled');
      expect(heartbeats).toBeGreaterThan(5);
      expect(performance.now() - start).toBeLessThan(3000);
    } finally { clearInterval(pulse); clearTimeout(cancel); }
  });

  it('honors list_files recursive/limit and search_files limit/caseSensitive parameters', async () => {
    const dir = searchProject();
    mkdirSync(path.join(dir, 'nested', 'deep'), { recursive: true });
    writeFileSync(path.join(dir, 'nested', 'deep', 'child.ts'), 'export const CamelCase = 1;\n');
    const guard = ProjectGuard.detect(dir);

    const flat = toolListFiles({ guard } as unknown as Parameters<typeof toolListFiles>[0], { path: '.', recursive: false });
    expect(flat.ok).toBe(true);
    expect(flat.output).toContain('nested/');
    expect(flat.output).not.toContain('child.ts');

    const cappedList = toolListFiles({ guard } as unknown as Parameters<typeof toolListFiles>[0], { path: '.', limit: 2 });
    expect(cappedList.output.split('\n')).toHaveLength(2);

    const csMiss = await search(dir, { pattern: 'camelcase', mode: 'literal', caseSensitive: true });
    expect(csMiss.output).toContain('matches=0');
    const csHit = await search(dir, { pattern: 'CamelCase', mode: 'literal', caseSensitive: true, limit: 1 });
    expect(csHit.output).toContain('child.ts:1:');
    expect(csHit.output).toContain('matches=1');
  });
});

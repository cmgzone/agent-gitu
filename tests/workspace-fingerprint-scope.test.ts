import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getWorkspaceFingerprint, invalidateWorkspaceFingerprint, runWithFingerprintScope } from '../src/git/git.js';

const dirs: string[] = [];

function makeGitRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'fingerprint-scope-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  writeFileSync(path.join(dir, 'a.txt'), 'alpha\n');
  writeFileSync(path.join(dir, 'b.txt'), 'beta\n');
  return dir;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('workspace fingerprint scope', () => {
  it('reuses one fingerprint inside a scope and recomputes after invalidation', async () => {
    const dir = makeGitRepo();
    const checks: number[] = [];
    const count = (): number => checks.push(1);
    await runWithFingerprintScope(async () => {
      const first = await getWorkspaceFingerprint(dir, { onProgress: count });
      const cached = await getWorkspaceFingerprint(dir, { onProgress: count });
      expect(cached).toBe(first);
      const afterFirst = checks.length;
      expect(afterFirst).toBeGreaterThan(0);
      // A memoized call never reports progress: it never scanned anything.
      await getWorkspaceFingerprint(dir, { onProgress: count });
      expect(checks.length).toBe(afterFirst);
      // Invalidation (what the executor does after every tool) drops it.
      invalidateWorkspaceFingerprint();
      await getWorkspaceFingerprint(dir, { onProgress: count });
      expect(checks.length).toBeGreaterThan(afterFirst);
    });
  });

  it('scopes by dependency paths', async () => {
    const dir = makeGitRepo();
    const checks: number[] = [];
    const count = (): number => checks.push(1);
    await runWithFingerprintScope(async () => {
      const a = await getWorkspaceFingerprint(dir, { paths: ['a.txt'], onProgress: count });
      const scoped = checks.length;
      const b = await getWorkspaceFingerprint(dir, { paths: ['b.txt'], onProgress: count });
      expect(b).not.toBe(a);
      expect(checks.length).toBeGreaterThan(scoped);
      // Repeating the same scope is the cached case.
      const beforeRepeat = checks.length;
      expect(await getWorkspaceFingerprint(dir, { paths: ['a.txt'], onProgress: count })).toBe(a);
      expect(checks.length).toBe(beforeRepeat);
    });
  });

  it('never shares a memo between scopes', async () => {
    const dir = makeGitRepo();
    const checks: number[] = [];
    const count = (): number => checks.push(1);
    const first = await runWithFingerprintScope(() => getWorkspaceFingerprint(dir, { onProgress: count }));
    const afterFirst = checks.length;
    const second = await runWithFingerprintScope(() => getWorkspaceFingerprint(dir, { onProgress: count }));
    expect(second).toBe(first);
    expect(checks.length).toBeGreaterThan(afterFirst);
  });

  it('does not memoize outside a scope', async () => {
    const dir = makeGitRepo();
    const checks: number[] = [];
    const count = (): number => checks.push(1);
    await getWorkspaceFingerprint(dir, { onProgress: count });
    const afterFirst = checks.length;
    await getWorkspaceFingerprint(dir, { onProgress: count });
    expect(checks.length).toBeGreaterThan(afterFirst);
    // Invalidation outside a scope is a harmless no-op.
    invalidateWorkspaceFingerprint();
  });
});

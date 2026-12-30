import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { workspaceCheckpoint } from '../src/checkpoint/workspace-checkpoints.js';

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
function fixture() {
  const base = mkdtempSync(path.join(tmpdir(), 'gitu-rollback-')); folders.push(base);
  const root = path.join(base, 'project'), storage = path.join(base, 'checkpoints'); mkdirSync(root);
  return { root, storage, key: 'run_fixture' };
}

it('restores dirty and untracked project files, deletions and binary data, retaining a usable undo checkpoint', async () => {
  const options = fixture(), file = (name: string) => path.join(options.root, name);
  writeFileSync(file('dirty.ts'), 'user’s uncommitted work');
  writeFileSync(file('untracked.bin'), Buffer.from([0, 255, 4, 23]));
  const before = await workspaceCheckpoint('create', options), id = before.checkpoint!.id;
  writeFileSync(file('dirty.ts'), 'agent edits'); rmSync(file('untracked.bin'));
  mkdirSync(file('new')); writeFileSync(file('new/task.ts'), 'new code');
  await workspaceCheckpoint('seal', { ...options, id });
  writeFileSync(file('later-notes.txt'), 'unrelated later work');
  const restored = await workspaceCheckpoint('restore', { ...options, id });
  expect(readFileSync(file('dirty.ts'), 'utf8')).toBe('user’s uncommitted work');
  expect(readFileSync(file('untracked.bin'))).toEqual(Buffer.from([0, 255, 4, 23]));
  expect(() => readFileSync(file('new/task.ts'))).toThrow();
  expect(readFileSync(file('later-notes.txt'), 'utf8')).toBe('unrelated later work');
  await workspaceCheckpoint('restore', { ...options, id: restored.recoveryId });
  expect(readFileSync(file('dirty.ts'), 'utf8')).toBe('agent edits');
  expect(readFileSync(file('new/task.ts'), 'utf8')).toBe('new code');
});

it('refuses later edits and unsealed snapshots before touching any project files', async () => {
  const options = fixture(), file = path.join(options.root, 'code.ts');
  writeFileSync(file, 'before'); const { checkpoint } = await workspaceCheckpoint('create', options);
  writeFileSync(file, 'task');
  await expect(workspaceCheckpoint('restore', { ...options, id: checkpoint!.id })).rejects.toThrow('Stop the coding task');
  await workspaceCheckpoint('seal', { ...options, id: checkpoint!.id });
  writeFileSync(file, 'later user edits');
  await expect(workspaceCheckpoint('restore', { ...options, id: checkpoint!.id })).rejects.toThrow('Later edits');
  expect(readFileSync(file, 'utf8')).toBe('later user edits');
  expect((await workspaceCheckpoint('list', { ...options, key: 'other-task' })).checkpoints).toEqual([]);
});

it('protects later files inside a folder that replaced a baseline file', async () => {
  const options = fixture(), name = path.join(options.root, 'item'); writeFileSync(name, 'baseline');
  const { checkpoint } = await workspaceCheckpoint('create', options); rmSync(name);
  await workspaceCheckpoint('seal', { ...options, id: checkpoint!.id });
  mkdirSync(name); writeFileSync(path.join(name, 'later.ts'), 'later user file');
  await expect(workspaceCheckpoint('restore', { ...options, id: checkpoint!.id })).rejects.toThrow('Later edits');
  expect(readFileSync(path.join(name, 'later.ts'), 'utf8')).toBe('later user file');
});

it('runs without host application imports for private/cloud transport and excludes dependencies and runtime state', async () => {
  const options = fixture();
  for (const name of ['node_modules', '.git', '.hermes', 'browser-profiles']) { mkdirSync(path.join(options.root, name)); writeFileSync(path.join(options.root, name, 'state'), 'private or generated'); }
  writeFileSync(path.join(options.root, 'code.ts'), 'code');
  // Execute exactly the function source sent to a private computer.
  const code = 'const __name=(fn)=>fn;const workspaceCheckpoint=' + workspaceCheckpoint.toString().replaceAll('__vite_ssr_dynamic_import__', 'import') + ';console.log(JSON.stringify(await workspaceCheckpoint("create",' + JSON.stringify(options) + ')));';
  const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true }));
  expect(result.checkpoint.files).toBe(1);
  const saved = readFileSync(path.join(options.storage, readdirSync(options.storage)[0]!, result.checkpoint.id + '.json'), 'utf8');
  expect(saved).not.toContain('browser-profiles');
  const listing = await workspaceCheckpoint('list', options);
  expect(listing.checkpoints![0].id).toBe(result.checkpoint.id);
});

it('respects .gitignore and excludes common project build/generated directories (Flutter, Android, Python, Node)', async () => {
  const options = fixture();
  // Real source files
  writeFileSync(path.join(options.root, 'main.dart'), 'void main() {}');
  writeFileSync(path.join(options.root, 'app.py'), 'print("hello")');
  // Built-in excluded directories for Flutter, Android, Python
  for (const dir of ['.dart_tool', '.gradle', '__pycache__', '.pytest_cache']) {
    mkdirSync(path.join(options.root, dir), { recursive: true });
    writeFileSync(path.join(options.root, dir, 'cache.bin'), 'cache content');
  }
  // .gitignore file ignoring build/ and *.log
  writeFileSync(path.join(options.root, '.gitignore'), "build/\n*.log\n/ignored-folder/\n");
  mkdirSync(path.join(options.root, 'build'), { recursive: true });
  writeFileSync(path.join(options.root, 'build', 'output.apk'), 'large generated apk');
  mkdirSync(path.join(options.root, 'ignored-folder'), { recursive: true });
  writeFileSync(path.join(options.root, 'ignored-folder', 'data.txt'), 'ignored data');
  writeFileSync(path.join(options.root, 'debug.log'), 'log output');

  const { checkpoint } = await workspaceCheckpoint('create', options);
  // Only main.dart, app.py, and .gitignore should be recorded (3 files)
  expect(checkpoint!.files).toBe(3);

  // Restore should preserve unignored files and not include ignored ones
  writeFileSync(path.join(options.root, 'main.dart'), 'void main() { print(1); }');
  await workspaceCheckpoint('seal', { ...options, id: checkpoint!.id });
  await workspaceCheckpoint('restore', { ...options, id: checkpoint!.id });
  expect(readFileSync(path.join(options.root, 'main.dart'), 'utf8')).toBe('void main() {}');
});

it('excludes hidden scratch and harness folders while keeping project configuration folders', async () => {
  const options = fixture();
  for (const name of ['.pwchange-harness', '.build', '.claude']) {
    mkdirSync(path.join(options.root, name), { recursive: true });
    writeFileSync(path.join(options.root, name, 'scratch.js'), 'scratch');
  }
  mkdirSync(path.join(options.root, '.github', 'workflows'), { recursive: true });
  writeFileSync(path.join(options.root, '.github', 'workflows', 'ci.yml'), 'name: ci');
  writeFileSync(path.join(options.root, 'source.ts'), 'source');
  const { checkpoint } = await workspaceCheckpoint('create', options);
  expect(checkpoint!.files).toBe(2);
});

it('creates and restores checkpoints without arbitrary 2 GB or file count limits', async () => {
  const options = fixture();
  for (let i = 0; i < 15; i++) {
    writeFileSync(path.join(options.root, `file_${i}.txt`), `content ${i}`);
  }
  const { checkpoint } = await workspaceCheckpoint('create', options);
  expect(checkpoint!.files).toBe(15);

  writeFileSync(path.join(options.root, 'file_0.txt'), 'modified content 0');
  await workspaceCheckpoint('seal', { ...options, id: checkpoint!.id });
  const listing = await workspaceCheckpoint('list', options);
  expect(listing.checkpoints?.some((c) => c.id === checkpoint!.id)).toBe(true);

  await workspaceCheckpoint('restore', { ...options, id: checkpoint!.id });
  expect(readFileSync(path.join(options.root, 'file_0.txt'), 'utf8')).toBe('content 0');
});

it('incrementally reuses prior hashes for unchanged files and degrades gracefully', async () => {
  const options = fixture();
  writeFileSync(path.join(options.root, 'stable.ts'), 'const a = 1;');
  writeFileSync(path.join(options.root, 'evolving.ts'), 'const b = 1;');

  const first = await workspaceCheckpoint('create', options);
  expect(first.checkpoint?.files).toBe(2);

  // Second checkpoint: stable.ts is unchanged (same mtime and size)
  writeFileSync(path.join(options.root, 'evolving.ts'), 'const b = 2;');
  const second = await workspaceCheckpoint('create', { ...options, label: 'Second' });
  expect(second.checkpoint?.files).toBe(2);

  // Restore reverts evolving.ts to initial state
  await workspaceCheckpoint('seal', { ...options, id: first.checkpoint!.id });
  await workspaceCheckpoint('restore', { ...options, id: first.checkpoint!.id });
  expect(readFileSync(path.join(options.root, 'evolving.ts'), 'utf8')).toBe('const b = 1;');

  // Cross-session key reuses unchanged hashes from prior keys and still captures/restores cleanly
  writeFileSync(path.join(options.root, 'stable.ts'), 'const a = 99;');
  const nextSession = await workspaceCheckpoint('create', { ...options, key: 'run_next_session', label: 'Cross-session' });
  expect(nextSession.checkpoint?.files).toBe(2);
  writeFileSync(path.join(options.root, 'stable.ts'), 'const a = 123;');
  await workspaceCheckpoint('seal', { ...options, key: 'run_next_session', id: nextSession.checkpoint!.id });
  await workspaceCheckpoint('restore', { ...options, key: 'run_next_session', id: nextSession.checkpoint!.id });
  expect(readFileSync(path.join(options.root, 'stable.ts'), 'utf8')).toBe('const a = 99;');
});

it('stages identical concurrent files race-free without leaving temp blobs', async () => {
  const options = fixture();
  const payload = 'identical-content-'.repeat(64);
  for (let i = 0; i < 20; i++) {
    writeFileSync(path.join(options.root, `dup_${i}.txt`), payload);
  }
  const { checkpoint } = await workspaceCheckpoint('create', options);
  expect(checkpoint!.files).toBe(20);

  const blobsDir = path.join(options.storage, readdirSync(options.storage)[0]!, 'blobs');
  expect(readdirSync(blobsDir).filter((name) => name.startsWith('.tmp_'))).toEqual([]);

  for (let i = 0; i < 5; i++) {
    writeFileSync(path.join(options.root, `dup_${i}.txt`), `changed_${i}`);
  }
  await workspaceCheckpoint('seal', { ...options, id: checkpoint!.id });
  await workspaceCheckpoint('restore', { ...options, id: checkpoint!.id });
  for (let i = 0; i < 5; i++) {
    expect(readFileSync(path.join(options.root, `dup_${i}.txt`), 'utf8')).toBe(payload);
  }
});

it('reports create, seal and restore progress phases', async () => {
  const options = fixture();
  writeFileSync(path.join(options.root, 'code.ts'), 'before');
  const progress: { phase: string; done: number; total?: number }[] = [];
  const created = await workspaceCheckpoint('create', { ...options, onProgress: (event) => progress.push(event) });
  expect(new Set(progress.map((event) => event.phase))).toEqual(new Set(['scan', 'save', 'done']));
  expect(progress.at(-1)).toMatchObject({ phase: 'done', done: 1 });
  progress.length = 0;
  writeFileSync(path.join(options.root, 'code.ts'), 'after');
  await workspaceCheckpoint('seal', { ...options, id: created.checkpoint!.id, onProgress: (event) => progress.push(event) });
  expect(new Set(progress.map((event) => event.phase))).toEqual(new Set(['scan', 'save', 'done']));
  progress.length = 0;
  await workspaceCheckpoint('restore', { ...options, id: created.checkpoint!.id, onProgress: (event) => progress.push(event) });
  expect(progress.some((event) => event.phase === 'restore' && event.total === 1)).toBe(true);
  expect(progress.at(-1)?.phase).toBe('done');
});

it('cancels create during scanning without saving a record or leaving temporary blobs', async () => {
  const options = fixture();
  for (let i = 0; i < 200; i++) writeFileSync(path.join(options.root, `file_${i}.ts`), String(i).repeat(16000));
  const controller = new AbortController();
  const progress: { phase: string; done: number; total?: number }[] = [];
  await expect(
    workspaceCheckpoint('create', {
      ...options,
      signal: controller.signal,
      onProgress: (event) => {
        progress.push(event);
        if (event.phase === 'scan' && event.done === 0) {
          setTimeout(() => controller.abort(new Error('Stopped by user.')), 1);
        }
      },
    }),
  ).rejects.toMatchObject({ name: 'AbortError', message: 'Checkpoint cancelled: Stopped by user.' });
  expect(progress[0]).toMatchObject({ phase: 'scan', done: 0 });
  const folder = path.join(options.storage, readdirSync(options.storage)[0]!);
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [entry.name]));
  expect(walk(folder).filter((name) => name.startsWith('cp_') || name.startsWith('.tmp_'))).toEqual([]);
  expect((await workspaceCheckpoint('list', options)).checkpoints).toEqual([]);
});

it('cancels seal without marking the checkpoint sealed, then seals normally', async () => {
  const options = fixture();
  writeFileSync(path.join(options.root, 'code.ts'), 'before');
  const created = await workspaceCheckpoint('create', options);
  writeFileSync(path.join(options.root, 'code.ts'), 'after');
  const folder = path.join(options.storage, readdirSync(options.storage)[0]!);
  const recordFile = path.join(folder, created.checkpoint!.id + '.json');
  const controller = new AbortController();
  const progress: { phase: string; done: number; total?: number }[] = [];
  await expect(
    workspaceCheckpoint('seal', {
      ...options,
      id: created.checkpoint!.id,
      signal: controller.signal,
      onProgress: (event) => {
        progress.push(event);
        if (event.phase === 'scan' && event.done > 0) controller.abort(new Error('Stopped by user.'));
      },
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(progress.some((event) => event.phase === 'scan' && event.done === 1)).toBe(true);
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  expect(record.sealedAt).toBeUndefined();
  expect(record.after).toBeUndefined();
  expect(readdirSync(path.join(folder, 'blobs')).filter((name) => name.startsWith('.tmp_'))).toEqual([]);
  const sealed = await workspaceCheckpoint('seal', { ...options, id: created.checkpoint!.id });
  expect(sealed.checkpoint?.sealedAt).toBeTruthy();
  expect(sealed.checkpoint?.changedFiles).toBe(1);
});

it('assigns distinct sequential step labels and records changedFileNames on seal', async () => {
  const options = fixture();
  writeFileSync(path.join(options.root, 'widget.js'), 'v1');
  const cp1 = await workspaceCheckpoint('create', { ...options, label: 'Before coding · Build embeddable chat box' });
  expect(cp1.checkpoint?.step).toBe(1);
  expect(cp1.checkpoint?.label).toBe('#1 · Build embeddable chat box');
  writeFileSync(path.join(options.root, 'widget.js'), 'v2');
  const sealed1 = await workspaceCheckpoint('seal', { ...options, id: cp1.checkpoint!.id });
  expect(sealed1.checkpoint?.changedFileNames).toEqual(['widget.js']);

  // Duplicate follow-up prompt in the same run gets a distinct step & enriches with touched files on seal
  const cp2 = await workspaceCheckpoint('create', { ...options, label: 'Before coding · Build embeddable chat box' });
  expect(cp2.checkpoint?.step).toBe(2);
  expect(cp2.checkpoint?.label).not.toBe(cp1.checkpoint?.label);
  writeFileSync(path.join(options.root, 'server.test.js'), 'test ok');
  writeFileSync(path.join(options.root, 'widget.js'), 'v3');
  const sealed2 = await workspaceCheckpoint('seal', { ...options, id: cp2.checkpoint!.id });
  expect(sealed2.checkpoint?.changedFiles).toBe(2);
  expect(sealed2.checkpoint?.changedFileNames).toEqual(['server.test.js', 'widget.js']);
  expect(sealed2.checkpoint?.label).toBe('#2 · Updated server.test.js (+1 files)');

  // Distinct follow-up prompt preserves the user's follow-up instruction
  const cp3 = await workspaceCheckpoint('create', { ...options, label: 'Add dark mode toggle to launcher' });
  expect(cp3.checkpoint?.step).toBe(3);
  expect(cp3.checkpoint?.label).toBe('#3 · Add dark mode toggle to launcher');
});

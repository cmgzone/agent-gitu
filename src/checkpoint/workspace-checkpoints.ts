export interface WorkspaceCheckpoint {
  id: string;
  key: string;
  root: string;
  label: string;
  step?: number;
  createdAt: string;
  sealedAt?: string;
  restoredAt?: string;
  files: number;
  changedFiles?: number;
  changedFileNames?: string[];
}

/** Self-contained so the same implementation runs on a private/cloud computer.
 * Never changes Git's HEAD, index, branches or the user's existing commits. */
export async function workspaceCheckpoint(
  operation: 'create' | 'seal' | 'list' | 'restore',
  options: {
    root: string;
    storage: string;
    key: string;
    id?: string;
    label?: string;
    signal?: AbortSignal;
    onProgress?: (progress: { phase: string; done: number; total?: number }) => void;
  },
): Promise<{ checkpoints?: WorkspaceCheckpoint[]; checkpoint?: WorkspaceCheckpoint; recoveryId?: string }> {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const crypto = await import('node:crypto');
  const { createReadStream } = await import('node:fs');
  type Entry = { hash?: string; mode: number; link?: string; size?: number; mtimeMs?: number };
  type Record = WorkspaceCheckpoint & { before: { [name: string]: Entry }; after?: { [name: string]: Entry } };
  const root = await fs.realpath(options.root);
  const storage = path.resolve(options.storage);
  const folder = path.join(storage, crypto.createHash('sha256').update(root).digest('hex'));
  const blobs = path.join(folder, 'blobs');
  const signal = options.signal;
  let progressPhase = '';
  let progressDone = -1;
  let progressTotal: number | undefined;
  let progressAt = 0;
  const report = (phase: string, done: number, total?: number, force = false) => {
    if (!options.onProgress) return;
    const now = Date.now();
    if (!force && phase === progressPhase && done > 1 && now - progressAt < 200) return;
    if (phase === progressPhase && done === progressDone && total === progressTotal) return;
    progressPhase = phase; progressDone = done; progressTotal = total; progressAt = now;
    try { options.onProgress({ phase, done, ...(total !== undefined ? { total } : {}) }); } catch { /* progress is advisory */ }
  };
  const abortError = () => {
    const reason = signal?.reason as unknown;
    const message = reason && typeof reason === 'object' && 'message' in reason
      ? String((reason as { message?: unknown }).message ?? '')
      : typeof reason === 'string' ? reason : '';
    const error = new Error(message ? 'Checkpoint cancelled: ' + message : 'Checkpoint cancelled.');
    error.name = 'AbortError';
    return error;
  };
  const checkAborted = () => { if (signal?.aborted) throw abortError(); };
  // Embedded-browser profiles are live runtime state, not project source. They
  // contain locked databases and must never be copied into rollback snapshots.
  // Common dependency, cache and generated build directories across Node, Python,
  // Android, Flutter, Rust, iOS, and Web frameworks are excluded by default.
  const skipped = new Set([
    // Version control
    '.git', '.svn', '.hg',
    // Agent Gitu / Hermes runtime state & caches
    '.hermes', '.qa', '.release', 'browser-profiles',
    // Node / Web dependencies & caches
    'node_modules', '.next', '.turbo', '.nuxt', '.svelte-kit', '.output', '.cache', 'coverage', '.parcel-cache', '.rollup.cache',
    // Python
    '.venv', 'venv', 'env', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', 'htmlcov',
    // Android & Java
    '.gradle', '.cxx', 'captures',
    // Flutter & Dart
    '.dart_tool', '.flutter-plugins', '.flutter-plugins-dependencies', 'ephemeral',
    // Build artifacts & compiled targets
    'target', 'DerivedData', 'Pods',
    // OS caches
    '.DS_Store'
  ]);
  type GitignoreRule = {
    negated: boolean;
    dirOnly: boolean;
    regex: RegExp;
    prefix: string;
  };
  const gitignoreRules: GitignoreRule[] = [];
  const parseGitignoreContent = (content: string, dirRel: string) => {
    for (let line of content.split(/\r?\n/)) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;
      let negated = false;
      if (line.startsWith('!')) {
        negated = true;
        line = line.slice(1).trim();
      }
      const dirOnly = line.endsWith('/');
      if (dirOnly) line = line.slice(0, -1);
      const anchored = line.startsWith('/') || line.includes('/');
      if (line.startsWith('/')) line = line.slice(1);
      let re = '';
      for (let i = 0; i < line.length; i++) {
        const c = line.charAt(i);
        if (c === '*') {
          if (line.charAt(i + 1) === '*') {
            if (line.charAt(i + 2) === '/') { re += '(?:.*/)?'; i += 2; }
            else { re += '.*'; i++; }
          } else { re += '[^/]*'; }
        } else if (c === '?') { re += '[^/]'; }
        else if ('.+()[]{}^$|\\'.includes(c)) { re += '\\' + c; }
        else { re += c; }
      }
      const regex = new RegExp(anchored ? '^' + re + '$' : '(?:^|/)' + re + '$');
      gitignoreRules.push({
        negated,
        dirOnly,
        regex,
        prefix: dirRel ? dirRel + '/' : '',
      });
    }
  };
  const isIgnored = (relPath: string, isDirectory: boolean): boolean => {
    let ignored = false;
    for (const rule of gitignoreRules) {
      if (rule.prefix && !relPath.startsWith(rule.prefix)) continue;
      if (rule.dirOnly && !isDirectory) continue;
      const testPath = rule.prefix ? relPath.slice(rule.prefix.length) : relPath;
      if (rule.regex.test(testPath)) {
        ignored = !rule.negated;
      }
    }
    return ignored;
  };
  const same = (a?: Entry, b?: Entry) => a?.hash === b?.hash && a?.link === b?.link && a?.mode === b?.mode;
  const digest = async (file: string) => {
    checkAborted();
    const hash = crypto.createHash('sha256');
    try {
      for await (const chunk of createReadStream(file, signal ? { signal } : {})) hash.update(chunk);
    } catch (error) {
      checkAborted();
      throw new Error('Checkpoint could not read ' + JSON.stringify(path.relative(root, file)) + ': ' + (error as Error).message + '. Close the program locking this project file and retry.', { cause: error });
    }
    checkAborted();
    return hash.digest('hex');
  };
  const save = async (record: Record, guard?: () => void) => {
    guard?.();
    const target = path.join(folder, record.id + '.json'), temporary = target + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
      guard?.();
      await fs.rename(temporary, target);
    } catch (error) {
      try { await fs.unlink(temporary); } catch { /* best effort */ }
      throw error;
    }
  };
  const loadRecord = async (id: string): Promise<Record | undefined> => {
    if (!/^cp_[a-f0-9-]+$/.test(id)) return undefined;
    try {
      const record = JSON.parse(await fs.readFile(path.join(folder, id + '.json'), 'utf8')) as Record;
      return record.root === root && record.key === options.key ? record : undefined;
    } catch {
      return undefined;
    }
  };
  const view = ({ before: _before, after: _after, ...record }: Record): WorkspaceCheckpoint => record;
  const records = async (): Promise<Record[]> => {
    let files: string[];
    try { files = await fs.readdir(folder); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
    const cpFiles = files.filter(file => /^cp_[a-f0-9-]+\.json$/.test(file));
    const loaded = await Promise.all(
      cpFiles.map(async (file) => {
        try {
          const record = JSON.parse(await fs.readFile(path.join(folder, file), 'utf8')) as Record;
          return record.root === root && record.key === options.key ? record : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    return loaded.filter((r): r is Record => Boolean(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };
  const latestPriorEntries = async (): Promise<{ [name: string]: Entry }> => {
    let files: string[];
    try { files = await fs.readdir(folder); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
    const cpFiles = files.filter(file => /^cp_[a-f0-9-]+\.json$/.test(file));
    if (cpFiles.length === 0) return {};
    const withMtime = (await Promise.all(
      cpFiles.map(async (file) => {
        try {
          const st = await fs.stat(path.join(folder, file));
          return { file, mtimeMs: st.mtimeMs };
        } catch {
          return undefined;
        }
      }),
    )).filter((x): x is { file: string; mtimeMs: number } => Boolean(x)).sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const candidate of withMtime) {
      try {
        const record = JSON.parse(await fs.readFile(path.join(folder, candidate.file), 'utf8')) as Record;
        if (record.root !== root) continue;
        return record.after ?? record.before ?? {};
      } catch {
        /* ignore unreadable checkpoint */
      }
    }
    return {};
  };
  const digestAndStage = async (file: string, known?: Set<string>): Promise<string> => {
    checkAborted();
    const hash = crypto.createHash('sha256');
    const tmpBlob = path.join(blobs, '.tmp_' + crypto.randomUUID());
    const out = await fs.open(tmpBlob, 'w', 0o600);
    let closed = false;
    let moved = false;
    try {
      try {
        for await (const chunk of createReadStream(file, signal ? { signal } : {})) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          hash.update(buf);
          let written = 0;
          while (written < buf.length) {
            const result = await out.write(buf, written, buf.length - written);
            written += result.bytesWritten;
          }
        }
      } catch (error) {
        checkAborted();
        throw new Error('Checkpoint could not read ' + JSON.stringify(path.relative(root, file)) + ': ' + (error as Error).message + '. Close the program locking this project file and retry.', { cause: error });
      }
      checkAborted();
      await out.close();
      closed = true;
      const hex = hash.digest('hex');
      if (known?.has(hex)) return hex;
      const targetBlob = path.join(blobs, hex);
      checkAborted();
      try {
        // Content-addressed: replacing an identical concurrent copy is harmless.
        await fs.rename(tmpBlob, targetBlob);
        moved = true;
        known?.add(hex);
      } catch (renameError) {
        try {
          await fs.access(targetBlob);
          known?.add(hex);
        } catch {
          throw renameError;
        }
      }
      return hex;
    } finally {
      if (!closed) { try { await out.close(); } catch { /* already closed */ } }
      if (!moved) { try { await fs.unlink(tmpBlob); } catch { /* best effort */ } }
    }
  };
  let knownBlobs: Set<string> | undefined;
  let loadingBlobs: Promise<Set<string>> | undefined;
  const blobSet = async (): Promise<Set<string>> => {
    if (knownBlobs) return knownBlobs;
    loadingBlobs ??= fs.readdir(blobs).then((files) => new Set(files)).catch(() => new Set<string>());
    knownBlobs = await loadingBlobs;
    return knownBlobs;
  };
  // Hidden tooling, build and test-harness folders are scratch state, like the
  // skipped build directories above. Hidden folders holding project
  // configuration remain part of the rollback snapshot.
  const keptHiddenDirectories = new Set(['.github', '.gitlab', '.vscode', '.devcontainer', '.husky', '.storybook', '.changeset', '.circleci']);
  const isHiddenScratchDirectory = (name: string) => name.startsWith('.') && name !== '.' && name !== '..' && !keptHiddenDirectories.has(name.toLowerCase());
  const scan = async (copy: boolean) => {
    checkAborted();
    const entries: { [name: string]: Entry } = {};
    const priorEntries = await latestPriorEntries();
    checkAborted();
    try {
      const rootGitignore = path.join(root, '.gitignore');
      const content = await fs.readFile(rootGitignore, 'utf8');
      parseGitignoreContent(content, '');
    } catch {
      /* no root .gitignore */
    }
    let processed = 0;
    report('scan', 0, undefined, true);
    const mark = () => { processed++; report('scan', processed); };
    const visit = async (directory: string) => {
      checkAborted();
      let dirChildren;
      try {
        dirChildren = await fs.readdir(directory, { withFileTypes: true });
      } catch {
        return; // directory unreadable or disappeared - skip gracefully
      }
      checkAborted();
      // If directory contains a nested .gitignore, parse it first before filtering other files
      for (const child of dirChildren) {
        if (child.name === '.gitignore' && directory !== root) {
          try {
            const rel = path.relative(root, directory).split(path.sep).join('/');
            const content = await fs.readFile(path.join(directory, child.name), 'utf8');
            parseGitignoreContent(content, rel);
          } catch {
            /* ignore unreadable nested .gitignore */
          }
        }
      }
      const subdirs: string[] = [];
      const workItems = dirChildren.filter((child) => {
        if (skipped.has(child.name) || (child.isDirectory() && isHiddenScratchDirectory(child.name))) return false;
        const file = path.join(directory, child.name);
        return file !== storage && file !== folder;
      });
      const workerCount = Math.min(16, Math.max(1, workItems.length));
      let nextIdx = 0;
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          for (;;) {
            if (signal?.aborted) return;
            const idx = nextIdx++;
            if (idx >= workItems.length) return;
            const child = workItems[idx]!;
            const file = path.join(directory, child.name);
            const name = path.relative(root, file).split(path.sep).join('/');
            let stat;
            try {
              stat = await fs.lstat(file);
            } catch {
              mark();
              continue; // unreadable/locked/transient file, skip gracefully
            }
            if (signal?.aborted) return;
            if (isIgnored(name, stat.isDirectory())) { if (!stat.isDirectory()) mark(); continue; }
            if (stat.isSymbolicLink()) {
              try {
                entries[name] = { link: await fs.readlink(file), mode: stat.mode & 0o777 };
              } catch { /* unreadable link */ }
              mark();
            } else if (stat.isDirectory()) {
              subdirs.push(file);
            } else if (stat.isFile()) {
              const prior = priorEntries[name];
              const hitPrior = Boolean(prior?.hash && prior.size === stat.size && prior.mtimeMs === stat.mtimeMs);
              let hash: string | undefined;
              if (hitPrior) {
                hash = prior!.hash!;
                if (copy) {
                  try {
                    const known = await blobSet();
                    if (!known.has(hash)) {
                      const staged = await digestAndStage(file, known);
                      if (staged !== hash) { mark(); continue; }
                      known.add(staged);
                    }
                  } catch (error) {
                    if (signal?.aborted) return;
                    mark();
                    continue;
                  }
                }
              } else if (copy) {
                try {
                  hash = await digestAndStage(file, await blobSet());
                } catch (error) {
                  if (signal?.aborted) return;
                  mark();
                  continue; // file unreadable or disappeared during digest/stage
                }
              } else {
                try {
                  hash = await digest(file);
                } catch (error) {
                  if (signal?.aborted) return;
                  mark();
                  continue;
                }
              }
              if (hash) entries[name] = { hash, mode: stat.mode & 0o777, size: stat.size, mtimeMs: stat.mtimeMs };
              mark();
            } else {
              mark();
            }
          }
        }),
      );
      checkAborted();
      for (const subdir of subdirs) {
        checkAborted();
        await visit(subdir);
      }
    };
    await visit(root);
    checkAborted();
    report('scan', processed, undefined, true);
    return entries;
  };
  if (operation === 'list') return { checkpoints: (await records()).map(view) };
  checkAborted();
  await fs.mkdir(blobs, { recursive: true, mode: 0o700 });
  if (operation === 'create') {
    const existing = await records();
    const step = existing.reduce((max, r) => Math.max(max, typeof r.step === 'number' ? r.step : 0), existing.length) + 1;
    const rawLabel = (options.label || '')
      .replace(/^Before coding\s*[·:-]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanBase = rawLabel.slice(0, 120);
    const hasDuplicateBase = Boolean(
      cleanBase &&
        existing.some((r) => {
          const prevClean = r.label
            .replace(/^(?:Before coding|Checkpoint #\d+|Turn #\d+|#\d+)\s*[·:-]\s*/i, '')
            .replace(/^Follow-up\s*[·:-]\s*/i, '')
            .trim()
            .toLowerCase();
          return prevClean === cleanBase.toLowerCase();
        }),
    );
    const finalLabel = cleanBase
      ? hasDuplicateBase
        ? `#${step} · Follow-up: ${cleanBase}`
        : `#${step} · ${cleanBase}`
      : `Checkpoint #${step}`;
    const before = await scan(true);
    checkAborted();
    const checkpoint: Record = { id: 'cp_' + crypto.randomUUID(), key: options.key, root, label: finalLabel.slice(0, 160), step, createdAt: new Date().toISOString(), files: Object.keys(before).length, before };
    report('save', checkpoint.files, undefined, true);
    try {
      await save(checkpoint, checkAborted);
      checkAborted();
    } catch (error) {
      try { await fs.unlink(path.join(folder, checkpoint.id + '.json')); } catch { /* nothing was saved */ }
      throw error;
    }
    report('done', checkpoint.files, undefined, true);
    return { checkpoint: view(checkpoint) };
  }
  if (!options.id || !/^cp_[a-f0-9-]+$/.test(options.id)) throw Error('Choose a saved checkpoint.');
  const record = await loadRecord(options.id);
  if (!record) throw Error('Checkpoint not found for this task and project.');
  if (operation === 'seal') {
    if (!record.sealedAt) {
      checkAborted();
      record.after = await scan(false);
      checkAborted();
      const changedList = [...new Set([...Object.keys(record.before), ...Object.keys(record.after)])]
        .filter(name => !same(record.before[name], record.after![name]))
        .sort();
      record.changedFiles = changedList.length;
      record.changedFileNames = changedList.slice(0, 12);
      // If this checkpoint had a generic or duplicate follow-up label, enrich it with the files touched
      // so every checkpoint in the history is immediately distinguishable at a glance.
      if (
        changedList.length > 0 &&
        (/^#\d+\s*·\s*Follow-up:/i.test(record.label) ||
          /^#\d+\s*·\s*(?:continue|retry|resume|fix it|yes|ok|go ahead)$/i.test(record.label) ||
          /^Checkpoint #\d+$/i.test(record.label))
      ) {
        const firstFile = path.basename(changedList[0]!);
        const extra = changedList.length > 1 ? ` (+${changedList.length - 1} files)` : '';
        const stepTag = typeof record.step === 'number' ? `#${record.step}` : 'Checkpoint';
        record.label = `${stepTag} · Updated ${firstFile}${extra}`.slice(0, 160);
      }
      record.sealedAt = new Date().toISOString();
      report('save', Object.keys(record.after).length, undefined, true);
      await save(record, checkAborted);
    }
    report('done', Object.keys(record.after ?? record.before).length, undefined, true);
    return { checkpoint: view(record) };
  }
  if (!record.after || !record.sealedAt) throw Error('Stop the coding task before rolling back its checkpoint.');
  if (record.restoredAt) throw Error('This checkpoint has already been restored. Use its recovery checkpoint to undo the rollback.');
  checkAborted();
  const changed = [...new Set([...Object.keys(record.before), ...Object.keys(record.after)])].filter(name => !same(record.before[name], record.after![name]));
  const current = await scan(false);
  checkAborted();
  const conflicts = changed.filter(name => !same(current[name], record.after![name]));
  const changing = new Set(changed);
  for (const name of changed) if (record.before[name] && Object.keys(current).some(file => file.startsWith(name + '/') && !changing.has(file))) conflicts.push(name);
  if (conflicts.length) throw Error('Later edits would be overwritten. Rollback stopped for: ' + conflicts.slice(0, 8).join(', '));
  // Verify paths, ancestor links and recovery blobs before changing any project file.
  const target = async (name: string) => {
    const file = path.resolve(root, ...name.split('/')), relative = path.relative(root, file);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('Checkpoint path escaped its project.');
    let parent = path.dirname(file);
    while (parent !== root) {
      try { if ((await fs.lstat(parent)).isSymbolicLink()) throw Error('A checkpoint folder was replaced with a symbolic link.'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      parent = path.dirname(parent);
    }
    return file;
  };
  let verified = 0;
  report('restore', 0, changed.length, true);
  for (const name of changed) {
    checkAborted();
    await target(name);
    const hash = record.before[name]?.hash;
    if (hash && (!/^[a-f0-9]{64}$/.test(hash) || await digest(path.join(blobs, hash)) !== hash)) throw Error('Checkpoint recovery file is missing or damaged. Project files were preserved.');
    verified++;
    report('restore', verified, changed.length);
  }
  checkAborted();
  const recovery = await workspaceCheckpoint('create', { ...options, label: 'Before rollback · ' + record.label });
  try {
  const directories = new Set<string>();
  let restored = 0;
  // Remove only files changed by this task. Never recursively delete a project folder.
  for (const name of changed.sort((a, b) => b.split('/').length - a.split('/').length)) {
    const file = await target(name);
    try { const stat = await fs.lstat(file); if (stat.isDirectory()) await fs.rmdir(file); else await fs.unlink(file); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    let parent = path.dirname(file);
    while (parent !== root) { directories.add(parent); parent = path.dirname(parent); }
  }
  for (const directory of [...directories].sort((a, b) => b.length - a.length)) {
    try { await fs.rmdir(directory); } catch (error) { if (!['ENOENT', 'ENOTDIR', 'ENOTEMPTY', 'EEXIST'].includes((error as NodeJS.ErrnoException).code || '')) throw error; }
  }
  for (const name of changed) {
    const entry = record.before[name];
    if (!entry) continue;
    const file = await target(name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    if (entry.link !== undefined) await fs.symlink(entry.link, file);
    else { await fs.copyFile(path.join(blobs, entry.hash!), file); await fs.chmod(file, entry.mode); }
    restored++;
    report('restore', restored, changed.length);
  }
  // Once project files are being changed, finish the rollback even if a cancel
  // arrives; the recovery checkpoint keeps the result reversible.
  record.restoredAt = new Date().toISOString();
  await save(record);
  report('done', changed.length, changed.length, true);
  return { checkpoint: view(record), recoveryId: recovery.checkpoint!.id };
  } finally {
    await workspaceCheckpoint('seal', { root: options.root, storage: options.storage, key: options.key, id: recovery.checkpoint!.id });
  }
}

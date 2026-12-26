import { existsSync, readdirSync, readFileSync, lstatSync, rmSync, statSync, watch, type FSWatcher } from 'node:fs';
import { readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FileRole } from '../types.js';
import { ensureGituHome } from '../workspace/home.js';
import { classifyRole, isContextConfigDotfile, tokenize } from './context-engine.js';
import { EMBED_BATCH, EMBED_MAX_CHARS, cosineSimilarity, decodeVector, type Embedder } from './embeddings.js';
import { isGeneratedIndexDirectory } from './generated-directory.js';
export { isGeneratedIndexDirectory } from './generated-directory.js';

/** Bump when tokenize() changes shape so existing indexes rebuild once. */
const TOKENIZER_VERSION = 3;
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rs', '.go'];
const MAX_INDEX_CONTENT_BYTES = 512 * 1024;
const MAX_CACHE_WAL_BYTES = 256 * 1024 * 1024;
const MAX_CACHE_DB_BYTES = 512 * 1024 * 1024;

function resetOversizedCacheDb(dbPath: string): void {
  if (!dbPath || dbPath === ':memory:') return;
  try {
    const walPath = `${dbPath}-wal`;
    const walBytes = existsSync(walPath) ? statSync(walPath).size : 0;
    const dbBytes = existsSync(dbPath) ? statSync(dbPath).size : 0;
    if (walBytes > MAX_CACHE_WAL_BYTES || dbBytes > MAX_CACHE_DB_BYTES) {
      rmSync(walPath, { force: true });
      rmSync(`${dbPath}-shm`, { force: true });
      rmSync(dbPath, { force: true });
    }
  } catch {
    /* ignore cache cleanup errors — SQLite will open or rebuild below */
  }
}

// Serialize writers to the shared cache without waiting on SQLite locks on
// the desktop thread. Each refresh itself runs entirely in a worker.
let refreshQueue: Promise<unknown> = Promise.resolve();

/** Extract only static, relative module specifiers. Package imports and
 * dynamic expressions are deliberately not treated as repository edges. */
export function localImportSpecifiers(source: string): string[] {
  const specs = new Set<string>();
  const add = (value: string): void => {
    const spec = value.trim();
    if (spec.startsWith('./') || spec.startsWith('../')) specs.add(spec);
  };
  const jsRe = /(?:\b(?:import|export)\s+(?:[^'";]*?\s+from\s+)?|\brequire\s*\(|\bimport\s*\()(['"])([^'"\r\n]+)\1/g;
  for (const match of source.matchAll(jsRe)) add(match[2] ?? '');
  const pyRe = /^\s*from\s+(\.{1,}[A-Za-z0-9_./]*)\s+import\b/gm;
  for (const match of source.matchAll(pyRe)) add(match[1] ?? '');
  return [...specs];
}

/** Resolve a relative import only when it maps to another indexed source. */
export function resolveLocalImport(sourcePath: string, specifier: string, files: Set<string>): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), specifier));
  if (!base || base === '.' || base === '..' || base.startsWith('../')) return undefined;
  const candidates = new Set<string>([base]);
  if (/\.(?:[cm]?js)$/i.test(base)) candidates.add(base.replace(/\.(?:[cm]?js)$/i, '.ts'));
  for (const ext of SOURCE_EXTENSIONS) {
    candidates.add(`${base}${ext}`);
    candidates.add(`${base}/index${ext}`);
  }
  for (const candidate of candidates) if (files.has(candidate)) return candidate;
  return undefined;
}

export interface IndexedFile {
  path: string;
  role: FileRole;
  size: number;
  mtimeMs: number;
}

export interface RefreshStats {
  scanned: number;
  added: number;
  updated: number;
  removed: number;
}

export function defaultIndexPath(): string {
  return path.join(ensureGituHome().cache, 'code-index.db');
}

/**
 * Persistent inverted index of a repository, backed by SQLite.
 *
 * File metadata lives in `files`, and token -> file term counts in `terms`, so
 * content matching and ranking are instant on later runs: `refresh()` only
 * re-tokenizes files whose size or mtime changed, and it prunes deleted files.
 * The DB lives in the app cache dir and can hold many repos at once.
 */
export class CodeIndex {
  private readonly db: DatabaseSync;
  private readonly root: string;
  private readonly repo: string;
  private ignores = new Set<string>();
  private watcher?: FSWatcher;
  private sweepTimer?: NodeJS.Timeout;
  private debounceTimer?: NodeJS.Timeout;
  private watching = false;
  private watchVersion = 0;
  private refreshedWatchVersion = -1;
  private lastRefreshStats?: RefreshStats;
  private watchedFiles = new Map<string, IndexedFile>();
  private unidentifiedChange = false;
  private pendingMetadataCheck?: Promise<void>;
  /** True until the stored tokenizer version matches (forces one full rebuild). */
  private rebuildTerms = false;
  private pendingRefresh?: Promise<RefreshStats>;
  private refreshWorker?: Worker;
  private closed = false;

  constructor(
    repoRoot: string,
    private readonly dbPath: string = defaultIndexPath(),
  ) {
    this.root = path.resolve(repoRoot);
    this.repo = this.root.replace(/\\/g, '/').replace(/\/+$/, '');
    resetOversizedCacheDb(dbPath);
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA journal_size_limit = 67108864;');
    this.db.exec('PRAGMA wal_autocheckpoint = 1000;');
    this.db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
    const verRow = this.db.prepare("SELECT value FROM meta WHERE key = 'tokenizer_version'").get() as { value?: string } | undefined;
    this.rebuildTerms = verRow?.value !== String(TOKENIZER_VERSION);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS files (
        repo TEXT NOT NULL,
        path TEXT NOT NULL,
        role TEXT NOT NULL,
        size INTEGER NOT NULL,
        mtime_ms INTEGER NOT NULL,
        PRIMARY KEY (repo, path)
      );
      CREATE TABLE IF NOT EXISTS terms (
        repo TEXT NOT NULL,
        term TEXT NOT NULL,
        path TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (repo, term, path)
      );
      CREATE INDEX IF NOT EXISTS idx_files_repo ON files(repo);
      CREATE TABLE IF NOT EXISTS vectors (
        repo TEXT NOT NULL,
        path TEXT NOT NULL,
        model TEXT NOT NULL,
        mtime_ms INTEGER NOT NULL,
        vec BLOB NOT NULL,
        PRIMARY KEY (repo, path)
      );
      CREATE TABLE IF NOT EXISTS imports (
        repo TEXT NOT NULL,
        source TEXT NOT NULL,
        target TEXT NOT NULL,
        PRIMARY KEY (repo, source, target)
      );
      CREATE INDEX IF NOT EXISTS idx_imports_source ON imports(repo, source);
      CREATE INDEX IF NOT EXISTS idx_imports_target ON imports(repo, target);
    `);
  }

  /** Heavy schema maintenance belongs to refresh, which the UI runs in a worker. */
  private prepareRefresh(): void {
    // This cache is rebuildable. Keep the active B-tree pages in memory while
    // bulk indexing instead of repeatedly spilling a 2 MB default page cache.
    this.db.exec('PRAGMA cache_size = -65536; PRAGMA synchronous = NORMAL;');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_terms_file ON terms(repo, path)');
    const version = this.db.prepare("SELECT value FROM meta WHERE key = 'tokenizer_version'").get() as { value?: string } | undefined;
    this.rebuildTerms = version?.value !== String(TOKENIZER_VERSION);
    if (this.rebuildTerms) {
      // Clear legacy rows so queries never mix token schemes (after DDL so a
      // fresh database has the tables to clean).
      this.db.prepare('DELETE FROM terms WHERE repo = ?').run(this.repo);
      this.db.prepare('DELETE FROM files WHERE repo = ?').run(this.repo);
      this.db.prepare('DELETE FROM imports WHERE repo = ?').run(this.repo);
    }
    this.pruneOrphans();
  }

  /** Drop rows for repos whose directory no longer exists (deleted projects, dead temp dirs). */
  private pruneOrphans(): void {
    const repos = this.db.prepare('SELECT DISTINCT repo FROM files').all() as { repo: string }[];
    for (const { repo } of repos) {
      let exists = false;
      try {
        exists = statSync(repo).isDirectory();
      } catch {
        exists = false;
      }
      if (exists) continue;
      this.db.prepare('DELETE FROM terms WHERE repo = ?').run(repo);
      this.db.prepare('DELETE FROM files WHERE repo = ?').run(repo);
      this.db.prepare('DELETE FROM vectors WHERE repo = ?').run(repo);
      this.db.prepare('DELETE FROM imports WHERE repo = ?').run(repo);
    }
  }

  /**
   * Walk the repo, tokenize new/changed files, and prune deleted ones.
   * Mirrors the ContextEngine walker's exclusions and safe dotfile rules.
   */
  refresh(root: string, ignores: Iterable<string>): RefreshStats {
    this.prepareRefresh();
    this.ignores = new Set(ignores);
    const ignoreSet = this.ignores;
    const walked: { rel: string; role: FileRole; size: number; mtimeMs: number }[] = [];

    const walk = (dir: string, depth: number): void => {
      let entries: string[];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const name of entries) {
        // Keep private VCS/agent state out even for callers that do not pass
        // ProjectGuard's default ignores. Other dotfiles are considered below:
        // config dotfiles such as .eslintrc are useful context, while unknown
        // dotfiles (including .env) classify as unknown and are never read.
        if (ignoreSet.has(name) || name === '.git' || name === '.hermes' || (name.startsWith('.') && name !== '.github' && !isContextConfigDotfile(name))) continue;
        const full = path.join(dir, name);
        let st;
        try {
          st = lstatSync(full);
        } catch {
          continue;
        }
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          if (isGeneratedIndexDirectory(name)) continue;
          // Do not traverse arbitrary hidden directories, which can contain
          // local credentials. GitHub workflow files are project config and
          // are the one useful exception.
          if (name.startsWith('.') && name !== '.github') continue;
          walk(full, depth + 1);
        } else if (st.isFile()) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          const role = classifyRole(rel);
          if (role === 'artifact' || role === 'unknown') continue;
          walked.push({ rel, role, size: st.size, mtimeMs: st.mtimeMs });
        }
      }
    };
    walk(root, 0);

    const existing = new Map<string, { size: number; mtimeMs: number }>();
    const rows = this.db.prepare('SELECT path, size, mtime_ms FROM files WHERE repo = ?').all(this.repo) as { path: string; size: number; mtime_ms: number }[];
    for (const r of rows) existing.set(r.path, { size: r.size, mtimeMs: r.mtime_ms });

    const stats: RefreshStats = { scanned: walked.length, added: 0, updated: 0, removed: 0 };
    const seen = new Set(walked.map((f) => f.rel));

    const upsertFile = this.db.prepare('INSERT OR REPLACE INTO files (repo, path, role, size, mtime_ms) VALUES (?, ?, ?, ?, ?)');
    const deleteTerms = this.db.prepare('DELETE FROM terms WHERE repo = ? AND path = ?');
    const insertTerm = this.db.prepare('INSERT OR REPLACE INTO terms (repo, term, path, count) VALUES (?, ?, ?, ?)');
    const deleteFile = this.db.prepare('DELETE FROM files WHERE repo = ? AND path = ?');
    const deleteVector = this.db.prepare('DELETE FROM vectors WHERE repo = ? AND path = ?');
    const deleteImportsForFile = this.db.prepare('DELETE FROM imports WHERE repo = ? AND (source = ? OR target = ?)');
    const deleteImportsFrom = this.db.prepare('DELETE FROM imports WHERE repo = ? AND source = ?');
    const insertImport = this.db.prepare('INSERT OR REPLACE INTO imports (repo, source, target) VALUES (?, ?, ?)');
    const changedSources = new Map<string, string>();

    this.db.exec('BEGIN');
    try {
      for (const f of walked) {
        const prev = existing.get(f.rel);
        // Tokenizer version changed → the mtime shortcut would leave stale
        // term rows from the old scheme; reindex everything exactly once.
        if (!this.rebuildTerms && prev && prev.size === f.size && prev.mtimeMs === f.mtimeMs) continue;

        const counts = new Map<string, number>();
        let content = '';
        if (f.role !== 'generated' && f.size <= MAX_INDEX_CONTENT_BYTES) {
          try {
            content = readFileSync(path.join(root, f.rel), 'utf8');
            for (const t of tokenize(content)) {
              counts.set(t, (counts.get(t) ?? 0) + 1);
            }
          } catch {
            /* unreadable file -> index as empty */
          }
        }
        deleteTerms.run(this.repo, f.rel);
        for (const [term, count] of counts) insertTerm.run(this.repo, term, f.rel, count);
        upsertFile.run(this.repo, f.rel, f.role, f.size, f.mtimeMs);
        if (content) changedSources.set(f.rel, content);
        if (prev) stats.updated += 1;
        else stats.added += 1;
      }

      for (const stale of existing.keys()) {
        if (seen.has(stale)) continue;
        deleteTerms.run(this.repo, stale);
        deleteFile.run(this.repo, stale);
        deleteVector.run(this.repo, stale);
        deleteImportsForFile.run(this.repo, stale, stale);
        stats.removed += 1;
      }

      // Graph edges are updated after the full current file set is known, so
      // extensionless and TypeScript `.js` imports resolve even when their
      // target was created in this same refresh.
      for (const [source, content] of changedSources) {
        deleteImportsFrom.run(this.repo, source);
        for (const specifier of localImportSpecifiers(content)) {
          const target = resolveLocalImport(source, specifier, seen);
          if (target && target !== source) insertImport.run(this.repo, source, target);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    if (this.rebuildTerms) {
      // Persist the version only after a fully successful rebuild.
      this.db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
      this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('tokenizer_version', String(TOKENIZER_VERSION));
      this.rebuildTerms = false;
    }
    if (stats.added + stats.updated + stats.removed > 0) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
      } catch {
        /* best-effort WAL maintenance */
      }
    }
    return stats;
  }

  /** Refresh without executing filesystem scans, tokenization or SQL writes on the UI thread. */
  refreshAsync(root: string, ignores: Iterable<string>, requireFresh = false): Promise<RefreshStats> {
    if (this.closed) return Promise.reject(new Error('Code index is closed'));
    if (this.pendingRefresh) {
      // A refresh already scanning the tree may have passed a file just edited
      // by this caller. Context retrieval needs a scan begun after its request.
      if (requireFresh) return this.pendingRefresh.then(() => this.refreshAsync(root, ignores));
      return this.pendingRefresh;
    }
    if (this.dbPath === ':memory:') return Promise.reject(new Error('Background indexing requires a file-backed database'));
    const ignorePaths = [...ignores];
    const watchVersion = this.watchVersion;
    const work = refreshQueue.then(
      () =>
        new Promise<RefreshStats>((resolve, reject) => {
          if (this.closed) {
            reject(new Error('Code index is closed'));
            return;
          }
          const currentUrl = import.meta.url;
          const siblingCodeIndexUrl = new URL('../context/code-index.js', currentUrl);
          const moduleUrl = !currentUrl.endsWith('.ts') && existsSync(fileURLToPath(siblingCodeIndexUrl))
            ? siblingCodeIndexUrl.href
            : currentUrl;
          const worker = new Worker(
            `
        const { workerData, parentPort } = require('node:worker_threads');
        (async () => {
          if (workerData.loader) { const { register } = await import(workerData.loader); register(); }
          const { CodeIndex } = await import(workerData.moduleUrl);
          const index = new CodeIndex(workerData.root, workerData.dbPath);
          try { parentPort.postMessage({ stats: index.refresh(workerData.root, workerData.ignores) }); }
          finally { index.close(); }
        })().catch(error => { parentPort.postMessage({ error: error.message }); });
      `,
            {
              eval: true,
              workerData: {
                moduleUrl,
                root,
                dbPath: this.dbPath,
                ignores: ignorePaths,
                loader: moduleUrl.endsWith('.ts') ? pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href : undefined,
              },
            },
          );
          this.refreshWorker = worker;
          const cleanup = (): void => {
            if (this.refreshWorker === worker) this.refreshWorker = undefined;
          };
          worker.once('message', (message: { stats?: RefreshStats; error?: string }) => {
            cleanup();
            if (message.stats) resolve(message.stats);
            else reject(new Error(message.error ?? 'Project indexing failed'));
          });
          worker.once('error', (error) => {
            cleanup();
            reject(error);
          });
          worker.once('exit', () => {
            cleanup();
            reject(new Error('Project indexing stopped'));
          });
        }),
    );
    refreshQueue = work.catch(() => undefined);
    this.pendingRefresh = work
      .then((stats) => {
        this.lastRefreshStats = stats;
        this.refreshedWatchVersion = watchVersion;
        if (!this.closed) this.watchedFiles = new Map(this.fileList().map((file) => [file.path, file]));
        return stats;
      })
      .finally(() => {
        this.pendingRefresh = undefined;
      });
    return this.pendingRefresh;
  }

  /** A live watcher makes an unchanged snapshot reusable across follow-ups. */
  isFresh(): boolean {
    return Boolean(this.watcher && this.lastRefreshStats && this.refreshedWatchVersion === this.watchVersion);
  }

  async ensureFreshAsync(root: string, ignores: Iterable<string>): Promise<RefreshStats> {
    const ignorePaths = [...ignores];
    const sameIgnores = ignorePaths.length === this.ignores.size && ignorePaths.every((name) => this.ignores.has(name));
    if (!this.watcher || path.resolve(root) !== this.root || !sameIgnores) return this.refreshAsync(root, ignorePaths, true);
    // Let queued filesystem notifications invalidate the snapshot before reuse.
    await new Promise<void>((resolve) => setImmediate(resolve));
    await this.checkUnidentifiedChanges();
    while (!this.isFresh()) {
      if (this.pendingRefresh) await this.pendingRefresh;
      else await this.refreshAsync(root, ignorePaths);
      if (!this.watcher) return this.refreshAsync(root, ignorePaths, true);
      await this.checkUnidentifiedChanges();
    }
    return this.lastRefreshStats!;
  }

  /** Windows may report private task writes without a filename. Validate
   * source metadata before treating those notifications as index changes. */
  private checkUnidentifiedChanges(): Promise<void> {
    if (this.pendingMetadataCheck) return this.pendingMetadataCheck;
    if (!this.unidentifiedChange || !this.lastRefreshStats) return Promise.resolve();
    this.pendingMetadataCheck = (async () => {
      while (this.unidentifiedChange && !this.closed) {
        this.unidentifiedChange = false;
        const current = new Map<string, { size: number; mtimeMs: number }>();
        let detectedChange = false;
        const walk = async (dir: string): Promise<void> => {
          if (detectedChange || this.closed) return;
          let entries;
          try {
            entries = await readdir(dir, { withFileTypes: true });
          } catch {
            return;
          }
          for (const entry of entries) {
            if (detectedChange || this.closed) return;
            const name = entry.name;
            if (
              this.ignores.has(name) ||
              name === '.git' ||
              name === '.hermes' ||
              isGeneratedIndexDirectory(name) ||
              (name.startsWith('.') && name !== '.github' && !isContextConfigDotfile(name)) ||
              entry.isSymbolicLink()
            )
              continue;
            const full = path.join(dir, name);
            if (entry.isDirectory()) await walk(full);
            else if (entry.isFile()) {
              const relative = path.relative(this.root, full).replace(/\\/g, '/');
              const role = classifyRole(relative);
              if (role === 'artifact' || role === 'unknown') continue;
              try {
                const info = await lstat(full);
                if (info.isFile() && !info.isSymbolicLink()) {
                  const previous = this.watchedFiles.get(relative);
                  if (!previous || previous.size !== info.size || previous.mtimeMs !== info.mtimeMs) {
                    detectedChange = true;
                    return;
                  }
                  current.set(relative, { size: info.size, mtimeMs: info.mtimeMs });
                }
              } catch {
                /* a disappearing source is detected by the map comparison */
              }
            }
          }
        };
        await walk(this.root);
        if (detectedChange || current.size !== this.watchedFiles.size) {
          this.watchVersion++;
        }
      }
    })().finally(() => {
      this.pendingMetadataCheck = undefined;
    });
    return this.pendingMetadataCheck;
  }

  /** All indexed files for this repo (path, role, size, mtime). */
  fileList(): IndexedFile[] {
    const rows = this.db.prepare('SELECT path, role, size, mtime_ms FROM files WHERE repo = ?').all(this.repo) as { path: string; role: string; size: number; mtime_ms: number }[];
    return rows.map((r) => ({ path: r.path, role: r.role as FileRole, size: r.size, mtimeMs: r.mtime_ms }));
  }

  /**
   * For each file, the set of goal terms that appear in its content.
   * Used to add content awareness to path-based ranking.
   */
  contentMatches(goalTokens: Iterable<string>): Map<string, Set<string>> {
    const terms = [...goalTokens];
    const out = new Map<string, Set<string>>();
    if (terms.length === 0) return out;
    const placeholders = terms.map(() => '?').join(', ');
    const rows = this.db.prepare(`SELECT term, path FROM terms WHERE repo = ? AND term IN (${placeholders})`).all(this.repo, ...terms) as { term: string; path: string }[];
    for (const row of rows) {
      let set = out.get(row.path);
      if (!set) {
        set = new Set();
        out.set(row.path, set);
      }
      set.add(row.term);
    }
    return out;
  }

  /**
   * IDF-weighted content recall per file, normalized to 0..1. Rare terms
   * (specific identifiers) count far more than ubiquitous ones like "data",
   * which the raw overlap metric treated identically — drowning relevant
   * files in a sea of generic matches.
   */
  contentMatchScores(goalTokens: Iterable<string>): Map<string, number> {
    const terms = [...new Set(goalTokens)];
    const out = new Map<string, number>();
    if (terms.length === 0) return out;
    const nRow = this.db.prepare('SELECT COUNT(DISTINCT path) AS n FROM terms WHERE repo = ?').get(this.repo) as { n: number };
    const total = Math.max(1, nRow.n);
    // Document frequency for the queried terms (others are unseen → max IDF).
    const ph = terms.map(() => '?').join(', ');
    const dfRows = this.db.prepare(`SELECT term, COUNT(DISTINCT path) AS df FROM terms WHERE repo = ? AND term IN (${ph}) GROUP BY term`).all(this.repo, ...terms) as {
      term: string;
      df: number;
    }[];
    const idf = new Map<string, number>();
    let denom = 0;
    for (const t of terms) {
      const df = dfRows.find((r) => r.term === t)?.df ?? 0;
      const w = Math.log(1 + total / Math.max(1, df));
      idf.set(t, w);
      denom += w;
    }
    if (denom <= 0) return out;
    const rows = this.db.prepare(`SELECT term, path FROM terms WHERE repo = ? AND term IN (${ph})`).all(this.repo, ...terms) as { term: string; path: string }[];
    const weighted = new Map<string, number>();
    for (const row of rows) {
      weighted.set(row.path, (weighted.get(row.path) ?? 0) + (idf.get(row.term) ?? 0));
    }
    for (const [path, sum] of weighted) out.set(path, Math.min(1, sum / denom));
    return out;
  }

  /**
   * Score local source files connected to the given roots in the import graph.
   * Direct callers/callees get the strongest signal and two-hop neighbours a
   * smaller one. The result is a retrieval tie-breaker, never a substitute for
   * lexical relevance.
   */
  dependencyScores(seedPaths: Iterable<string>, maxDepth = 2): Map<string, number> {
    const depthLimit = Math.max(1, maxDepth);
    const roots = [...new Set(seedPaths)].filter(Boolean);
    if (roots.length === 0) return new Map();
    const out = new Map<string, number>();
    const seenDepth = new Map<string, number>();
    let frontier = roots;
    for (const root of roots) seenDepth.set(root, 0);
    for (let depth = 1; depth <= depthLimit && frontier.length > 0; depth += 1) {
      const placeholders = frontier.map(() => '?').join(', ');
      const forward = this.db.prepare(`SELECT source, target FROM imports WHERE repo = ? AND source IN (${placeholders})`).all(this.repo, ...frontier) as {
        source: string;
        target: string;
      }[];
      const reverse = this.db.prepare(`SELECT source, target FROM imports WHERE repo = ? AND target IN (${placeholders})`).all(this.repo, ...frontier) as {
        source: string;
        target: string;
      }[];
      const next = new Set<string>();
      const add = (file: string, directionalWeight: number): void => {
        if (seenDepth.has(file)) return;
        seenDepth.set(file, depth);
        next.add(file);
        const distanceWeight = depth === 1 ? 1 : 0.55;
        out.set(file, Math.max(out.get(file) ?? 0, directionalWeight * distanceWeight));
      };
      for (const edge of forward) add(edge.target, 1);
      for (const edge of reverse) add(edge.source, 0.85);
      frontier = [...next];
    }
    return out;
  }

  /**
   * Ensure every indexed file has a fresh embedding vector for this model.
   * Embeds at most `budget` files per call (the rest catch up on later runs)
   * so a first run never stalls on a huge repo. Returns how many were embedded.
   */
  async updateVectors(embedder: Embedder, budget = Infinity): Promise<number> {
    const files = this.db.prepare('SELECT path, mtime_ms FROM files WHERE repo = ?').all(this.repo) as { path: string; mtime_ms: number }[];
    if (files.length === 0) return 0;
    const existing = new Map<string, { mtimeMs: number; model: string }>();
    const rows = this.db.prepare('SELECT path, mtime_ms, model FROM vectors WHERE repo = ?').all(this.repo) as { path: string; mtime_ms: number; model: string }[];
    for (const r of rows) existing.set(r.path, { mtimeMs: r.mtime_ms, model: r.model });

    const stale: { path: string; mtime_ms: number }[] = [];
    for (const f of files) {
      const prev = existing.get(f.path);
      if (prev && prev.model === embedder.model && Math.abs(prev.mtimeMs - f.mtime_ms) < 1) continue;
      stale.push(f);
      if (stale.length >= budget) break;
    }
    let done = 0;
    for (let i = 0; i < stale.length; i += EMBED_BATCH) {
      const batch = stale.slice(i, i + EMBED_BATCH);
      const texts = batch.map((f) => {
        let body = '';
        try {
          body = readFileSync(path.join(this.root, f.path), 'utf8').slice(0, EMBED_MAX_CHARS);
        } catch {
          /* unreadable → embed the path alone */
        }
        return `${f.path}\n${body}`;
      });
      const vectors = await embedder.embed(texts);
      const upsert = this.db.prepare('INSERT OR REPLACE INTO vectors (repo, path, model, mtime_ms, vec) VALUES (?, ?, ?, ?, ?)');
      this.db.exec('BEGIN');
      try {
        for (let j = 0; j < batch.length; j++) {
          const vec = vectors[j]!;
          upsert.run(this.repo, batch[j]!.path, embedder.model, batch[j]!.mtime_ms, Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength));
        }
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      done += batch.length;
    }
    return done;
  }

  /** Cosine similarity of the query against every stored vector, normalized to 0..1. */
  async semanticSearch(embedder: Embedder, query: string): Promise<Map<string, number>> {
    const rows = this.db.prepare('SELECT path, vec FROM vectors WHERE repo = ? AND model = ?').all(this.repo, embedder.model) as { path: string; vec: Uint8Array }[];
    const out = new Map<string, number>();
    if (rows.length === 0) return out;
    const [qv] = await embedder.embed([query]);
    if (!qv) return out;
    for (const row of rows) {
      const sim = cosineSimilarity(qv, decodeVector(row.vec));
      // Map cosine [-1,1] → [0,1].
      out.set(row.path, Math.max(0, Math.min(1, (sim + 1) / 2)));
    }
    return out;
  }

  stats(): { files: number; terms: number; imports: number } {
    const f = this.db.prepare('SELECT COUNT(*) AS n FROM files WHERE repo = ?').get(this.repo) as { n: number };
    const t = this.db.prepare('SELECT COUNT(*) AS n FROM terms WHERE repo = ?').get(this.repo) as { n: number };
    const i = this.db.prepare('SELECT COUNT(*) AS n FROM imports WHERE repo = ?').get(this.repo) as { n: number };
    return { files: f.n, terms: t.n, imports: i.n };
  }

  /**
   * Keep the index fresh in the background: builds immediately, then refreshes
   * on filesystem events (debounced) plus a periodic safety sweep. Falls back
   * to sweep-only on platforms without recursive fs.watch support.
   */
  startWatch(ignores?: Iterable<string>, opts: { debounceMs?: number; sweepMs?: number } = {}): void {
    if (this.watching) return;
    this.watching = true;
    if (ignores) this.ignores = new Set(ignores);
    const debounceMs = opts.debounceMs ?? 500;
    const sweepMs = opts.sweepMs ?? 120_000;

    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, filename) => {
        // Task ledgers and generated output change constantly during a run;
        // they are excluded from indexing and must not trigger source scans.
        if (
          filename &&
          filename
            .toString()
            .split(/[\\/]/)
            .some(
              (name) =>
                this.ignores.has(name) ||
                name === '.git' ||
                name === '.hermes' ||
                isGeneratedIndexDirectory(name) ||
                (name.startsWith('.') && name !== '.github' && !isContextConfigDotfile(name)),
            )
        )
          return;
        if (!filename) {
          this.unidentifiedChange = true;
          this.scheduleRefresh(debounceMs);
          return;
        }
        if (filename) {
          const relative = filename.toString().replace(/\\/g, '/');
          try {
            const info = lstatSync(path.join(this.root, relative));
            if (info.isSymbolicLink()) return;
            if (info.isFile()) {
              const role = classifyRole(relative);
              if (role === 'artifact' || role === 'unknown') return;
              const previous = this.watchedFiles.get(relative);
              if (previous?.size === info.size && previous.mtimeMs === info.mtimeMs) return;
            }
          } catch {
            // A deletion still invalidates the snapshot when it was indexed.
            if (!this.watchedFiles.has(relative)) return;
          }
        }
        this.watchVersion++;
        this.scheduleRefresh(debounceMs);
      });
      this.watcher.on('error', () => {
        try {
          this.watcher?.close();
        } catch {
          /* ignore */
        }
        this.watcher = undefined;
      });
    } catch {
      this.watcher = undefined; // recursive watch unsupported -> sweep only
    }
    void this.refreshAsync(this.root, this.ignores).catch(() => undefined);
    this.sweepTimer = setInterval(() => {
      if (this.pendingRefresh || this.pendingMetadataCheck) return;
      if (this.watcher) {
        this.unidentifiedChange = true;
        void this.ensureFreshAsync(this.root, this.ignores).catch(() => undefined);
      } else void this.refreshAsync(this.root, this.ignores).catch(() => undefined);
    }, sweepMs);
    this.sweepTimer.unref?.();
  }

  private scheduleRefresh(debounceMs: number): void {
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      if (!this.isFresh() || this.unidentifiedChange) void this.ensureFreshAsync(this.root, this.ignores).catch(() => undefined);
    }, debounceMs);
  }

  stopWatch(): void {
    this.watching = false;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        /* ignore */
      }
      this.watcher = undefined;
    }
  }

  isWatched(): boolean {
    return this.watching;
  }

  close(): void {
    this.closed = true;
    this.stopWatch();
    void this.refreshWorker?.terminate();
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }
}

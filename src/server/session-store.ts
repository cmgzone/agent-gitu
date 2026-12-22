import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CompletionReport, ProjectIdentity } from '../types.js';
import { ensureGituHome, homeEnvOverride } from '../workspace/home.js';

export interface SessionUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  messages: number;
  /** Most recent main-agent prompt plus reply, rather than cumulative billed tokens. */
  contextTokens?: number;
  contextWindowTokens?: number;
  /** Accumulated using the price of each calling model; survives catalog expiry. */
  costUsd?: number;
  /** True if some calls had no pricing metadata. */
  costIncomplete?: boolean;
}

/**
 * Read a stored project identity. A row written before identities existed, or one
 * whose payload is unreadable, simply has no identity — never a failed read.
 */
function parseStoredIdentity(raw: string | null | undefined): ProjectIdentity | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as ProjectIdentity;
    return parsed && typeof parsed.root === 'string' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export interface StoredSession {
  coworkTask?: { agentId: string; agentName: string; conversationId: string; missionId?: string; execution: 'host' | 'private'; workspacePath?: string; recoveryAttempts?:number; previousFailure?:string; recoveryRunId?:string; reviewRootId?:string };
  modelRecovery?: { attempt: number; nextRetryAt: string };
  /** How many times a live run was automatically resumed after an app restart without finishing. */
  restartRecoveries?: number;
  runId: string;
  taskId?: string;
  goal: string;
  project?: string;
  projectPath?: string;
  taggedFolders?: string[];
  writableFolders?: string[];
  branch?: string;
  worktreePath?: string;
  /** Repository root the task's coding checkpoints were recorded against. */
  checkpointRoot?: string;
  /**
   * Identity of the project this session is bound to (root, remote, root-commit
   * fingerprint). Additive: rows written before it existed simply have none, and
   * resolution then falls back to the task id alone.
   */
  projectIdentity?: ProjectIdentity;
  startedAt: string;
  status: string;
  finishedAt?: string;
  mode?: 'agent' | 'fast' | 'standard' | 'chat';
  provider?: string;
  model?: string;
  /** The model the user selected when the run began. Never overwritten by fallback. */
  requestedProvider?: string;
  requestedModel?: string;
  /** The model currently executing the run; mirrors provider/model for legacy clients. */
  activeProvider?: string;
  activeModel?: string;
  report?: CompletionReport;
  error?: string;
  /**
   * Which failure ended the turn, in Gitu's own taxonomy (`LlmErrorKind`, or a
   * local class such as `verification`). Recorded so the failure rate and its
   * mix can be measured instead of guessed at.
   */
  failureClass?: string;
  usage?: SessionUsage;
}

export interface StoredEvent {
  i: number;
  t: string;
  text: string;
  /** The runtime event this prose line was projected from, when it had one.
   *  Untyped at the store boundary: the caller owns the payload schema. */
  typed?: unknown;
}

/**
 * A typed runtime event kept beside the prose rows.
 *
 * Rows are keyed by `idx` (the rendered-row cursor); frames are keyed by their
 * own `fid` because `seq` restarts at 1 in every new process. Without that
 * separation a restored frame would collide with an unrelated later one.
 */
export interface StoredFrame {
  fid: number;
  t: string;
  /** The whole `CodingEvent` as JSON; it repeats its own `seq` and `at`. */
  typed: unknown;
}

export interface StoredSessionFile {
  runId: string;
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'user' | 'assistant';
  path: string;
  createdAt: string;
}

export class SessionStore {
  private readonly db: DatabaseSync;

  constructor(file?: string) {
    const home = ensureGituHome();
    const primary = path.join(home.sessions, 'hermes.db');
    const legacy = path.join(os.homedir(), '.hermes', 'hermes.db');
    let target = file ?? primary;
    // An explicitly overridden home (tests, scratch instances) stays isolated
    // and must never inherit the user's real session history.
    if (!file && !existsSync(primary) && existsSync(legacy) && !homeEnvOverride()) {
      try {
        copyFileSync(legacy, primary);
      } catch {
        target = legacy;
      }
    }
    mkdirSync(path.dirname(target), { recursive: true });
    this.db = new DatabaseSync(target);
    // A history reader must not abort a coding turn when its next event is
    // persisted. WAL permits concurrent readers; short competing writes wait.
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS sessions (
         runId TEXT PRIMARY KEY,
         taskId TEXT,
         goal TEXT,
         project TEXT,
         projectPath TEXT,
         taggedFolders TEXT,
         writableFolders TEXT,
         branch TEXT,
         worktreePath TEXT,
         checkpointRoot TEXT,
         projectIdentity TEXT,
         startedAt TEXT,
         status TEXT,
         finishedAt TEXT,
         mode TEXT,
         provider TEXT,
         model TEXT,
         requestedProvider TEXT,
         requestedModel TEXT,
         activeProvider TEXT,
         activeModel TEXT,
         report TEXT,
         error TEXT,
         usage TEXT,
         failureClass TEXT,
         updatedAt TEXT,
         restartRecoveries INTEGER
       );
       CREATE TABLE IF NOT EXISTS events (
         runId TEXT,
         idx INTEGER,
         t TEXT,
         text TEXT,
         PRIMARY KEY (runId, idx)
       );
       CREATE TABLE IF NOT EXISTS session_files (
         runId TEXT,
         id TEXT,
         name TEXT,
         mime TEXT,
         size INTEGER,
         kind TEXT,
         path TEXT,
         createdAt TEXT,
         PRIMARY KEY (runId, id)
       );
       CREATE TABLE IF NOT EXISTS native_frames (
         runId TEXT,
         fid INTEGER,
         t TEXT,
         typed TEXT,
         PRIMARY KEY (runId, fid)
       );`,
    );
    // Existing installations created the sessions table before these fields
    // existed, and the events table before rows carried their typed companion.
    // SQLite has no ADD COLUMN IF NOT EXISTS, so ignore the harmless
    // duplicate-column error on an already-migrated database.
    for (const [table, column] of [
      ['sessions', 'finishedAt TEXT'],
      ['sessions', 'mode TEXT'],
      ['sessions', 'provider TEXT'],
      ['sessions', 'model TEXT'],
      ['sessions', 'requestedProvider TEXT'],
      ['sessions', 'requestedModel TEXT'],
      ['sessions', 'activeProvider TEXT'],
      ['sessions', 'activeModel TEXT'],
      ['sessions', 'report TEXT'],
      ['sessions', 'error TEXT'],
      ['sessions', 'usage TEXT'],
      ['sessions', 'modelRecovery TEXT'],
      ['sessions', 'coworkTask TEXT'],
      ['sessions', 'branch TEXT'],
      ['sessions', 'worktreePath TEXT'],
      ['sessions', 'checkpointRoot TEXT'],
      ['sessions', 'projectIdentity TEXT'],
      ['sessions', 'taggedFolders TEXT'],
      ['sessions', 'writableFolders TEXT'],
      // Per-turn failure taxonomy. Operator-facing only: no board or gate reads
      // it, so an old row without one behaves exactly as it always did.
      ['sessions', 'failureClass TEXT'],
      ['sessions', 'restartRecoveries INTEGER'],
      // The typed companion on a prose row. Older rows simply have none and
      // restore as prose-only, exactly as they always have.
      ['events', 'typed TEXT'],
    ]) {
      try {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`);
      } catch {
        /* column already exists */
      }
    }
  }

  upsertSession(s: StoredSession): void {
    this.db
      .prepare(
        `INSERT INTO sessions (runId, taskId, goal, project, projectPath, taggedFolders, writableFolders, branch, worktreePath, checkpointRoot, startedAt, status, finishedAt, mode, provider, model, requestedProvider, requestedModel, activeProvider, activeModel, report, error, usage, modelRecovery, updatedAt, coworkTask, failureClass, projectIdentity, restartRecoveries)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(runId) DO UPDATE SET
           taskId = excluded.taskId,
           goal = excluded.goal,
           project = excluded.project,
           projectPath = excluded.projectPath,
           taggedFolders = excluded.taggedFolders,
           writableFolders = excluded.writableFolders,
           branch = excluded.branch,
           worktreePath = excluded.worktreePath,
           checkpointRoot = excluded.checkpointRoot,
           projectIdentity = excluded.projectIdentity,
           status = excluded.status,
           finishedAt = excluded.finishedAt,
           mode = excluded.mode,
           provider = excluded.provider,
           model = excluded.model,
           requestedProvider = excluded.requestedProvider,
           requestedModel = excluded.requestedModel,
           activeProvider = excluded.activeProvider,
           activeModel = excluded.activeModel,
           report = excluded.report,
           error = excluded.error,
           usage = excluded.usage,
           modelRecovery = excluded.modelRecovery,
           coworkTask = excluded.coworkTask,
           failureClass = excluded.failureClass,
           restartRecoveries = excluded.restartRecoveries,
           updatedAt = excluded.updatedAt`,
      )
      .run(
        s.runId,
        s.taskId ?? null,
        s.goal ?? null,
        s.project ?? null,
        s.projectPath ?? null,
        JSON.stringify(s.taggedFolders ?? []),
        JSON.stringify(s.writableFolders ?? []),
        s.branch ?? null,
        s.worktreePath ?? null,
        s.checkpointRoot ?? null,
        s.startedAt ?? null,
        s.status,
        s.finishedAt ?? null,
        s.mode ?? null,
        s.provider ?? null,
        s.model ?? null,
        s.requestedProvider ?? null,
        s.requestedModel ?? null,
        s.activeProvider ?? s.provider ?? null,
        s.activeModel ?? s.model ?? null,
        s.report ? JSON.stringify(s.report) : null,
        s.error ?? null,
        s.usage ? JSON.stringify(s.usage) : null,
        s.modelRecovery ? JSON.stringify(s.modelRecovery) : null,
        new Date().toISOString(),
        s.coworkTask ? JSON.stringify(s.coworkTask) : null,
        s.failureClass ?? null,
        s.projectIdentity ? JSON.stringify(s.projectIdentity) : null,
        s.restartRecoveries ?? null,
      );
  }

  addEvent(runId: string, ev: StoredEvent, keep = 5_000): void {
    // `typed` rides beside the prose so a restored row keeps the structured
    // event it was projected from, not just the words. Best-effort parse on the
    // way out: an unreadable companion degrades that row to prose, never fails
    // the read.
    this.db
      .prepare(`INSERT OR REPLACE INTO events (runId, idx, t, text, typed) VALUES (?, ?, ?, ?, ?)`)
      .run(runId, ev.i, ev.t, ev.text, ev.typed === undefined ? null : JSON.stringify(ev.typed));
    if (keep > 0 && ev.i > keep && ev.i % 50 === 0) {
      // Long-term storage growth policy: periodically prune verbose intermediate events
      // older than the retention window while preserving durable conversation history (user-msg, say, file)
      this.db
        .prepare(`DELETE FROM events WHERE runId = ? AND idx <= ? AND text NOT LIKE 'user-msg%' AND text NOT LIKE 'say%' AND text NOT LIKE 'file%'`)
        .run(runId, ev.i - keep);
    }
  }

  /**
   * Append one typed frame and keep only the newest `keep` for the run.
   *
   * Trimmed on write rather than on read so a long-lived session cannot grow
   * the table without bound, mirroring the in-memory frame buffer's bound.
   */
  addNativeFrame(runId: string, frame: { t: string; typed: unknown }, keep: number): number {
    const row = this.db.prepare(`SELECT IFNULL(MAX(fid), -1) + 1 AS next FROM native_frames WHERE runId = ?`).get(runId) as
      | { next: number }
      | undefined;
    const fid = row ? Number(row.next) : 0;
    this.db.prepare(`INSERT INTO native_frames (runId, fid, t, typed) VALUES (?, ?, ?, ?)`).run(runId, fid, frame.t, JSON.stringify(frame.typed));
    if (keep > 0) this.db.prepare(`DELETE FROM native_frames WHERE runId = ? AND fid <= ?`).run(runId, fid - keep);
    return fid;
  }

  nativeFramesFor(runId: string): StoredFrame[] {
    const rows = this.db.prepare(`SELECT fid, t, typed FROM native_frames WHERE runId = ? ORDER BY fid ASC`).all(runId) as {
      fid: number;
      t: string;
      typed: string | null;
    }[];
    const frames: StoredFrame[] = [];
    for (const row of rows) {
      if (!row.typed) continue;
      try {
        frames.push({ fid: Number(row.fid), t: row.t, typed: JSON.parse(row.typed) });
      } catch {
        /* an unreadable frame is history we cannot use; the prose rows remain */
      }
    }
    return frames;
  }

  deleteEvent(runId: string, idx: number): void {
    this.db.prepare(`DELETE FROM events WHERE runId = ? AND idx = ?`).run(runId, idx);
  }

  addSessionFile(file: StoredSessionFile): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO session_files (runId, id, name, mime, size, kind, path, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(file.runId, file.id, file.name, file.mime, file.size, file.kind, file.path, file.createdAt);
  }

  filesFor(runId: string): StoredSessionFile[] {
    return this.db
      .prepare(`SELECT runId, id, name, mime, size, kind, path, createdAt FROM session_files WHERE runId = ? ORDER BY createdAt ASC`)
      .all(runId)
      .map((row) => {
        const file = row as Record<string, unknown>;
        return {
          runId: String(file['runId'] ?? runId),
          id: String(file['id'] ?? ''),
          name: String(file['name'] ?? 'file'),
          mime: String(file['mime'] ?? 'application/octet-stream'),
          size: Number(file['size'] ?? 0),
          kind: file['kind'] === 'assistant' ? 'assistant' : 'user',
          path: String(file['path'] ?? ''),
          createdAt: String(file['createdAt'] ?? ''),
        } satisfies StoredSessionFile;
      });
  }

  listSessions(): StoredSession[] {
    const rows = this.db
      .prepare(`SELECT * FROM sessions ORDER BY startedAt DESC`)
      .all() as {
        runId: string;
        taskId: string | null;
        goal: string;
        project: string | null;
        projectPath: string | null;
        taggedFolders: string | null;
        writableFolders: string | null;
        branch: string | null;
        worktreePath: string | null;
        checkpointRoot: string | null;
        projectIdentity: string | null;
        startedAt: string;
        status: string;
        finishedAt: string | null;
        mode: string | null;
        provider: string | null;
        model: string | null;
        requestedProvider: string | null;
        requestedModel: string | null;
        activeProvider: string | null;
        activeModel: string | null;
        report: string | null;
        error: string | null;
        usage: string | null;
        failureClass: string | null;
        modelRecovery: string | null;
        coworkTask: string | null;
        restartRecoveries: number | null;
      }[];
    return rows.map((r) => ({
      runId: r.runId,
      taskId: r.taskId ?? undefined,
      goal: r.goal,
      project: r.project ?? undefined,
      projectPath: r.projectPath ?? undefined,
      taggedFolders: parseTaggedFolders(r.taggedFolders),
      writableFolders: parseTaggedFolders(r.writableFolders),
      branch: r.branch ?? undefined,
      worktreePath: r.worktreePath ?? undefined,
      checkpointRoot: r.checkpointRoot ?? undefined,
      projectIdentity: parseStoredIdentity(r.projectIdentity),
      startedAt: r.startedAt,
      status: r.status,
      finishedAt: r.finishedAt ?? undefined,
      mode: r.mode === 'agent' || r.mode === 'fast' || r.mode === 'standard' || r.mode === 'chat' ? r.mode : undefined,
      provider: r.provider ?? undefined,
      model: r.model ?? undefined,
      requestedProvider: r.requestedProvider ?? r.provider ?? undefined,
      requestedModel: r.requestedModel ?? r.model ?? undefined,
      activeProvider: r.activeProvider ?? r.provider ?? undefined,
      activeModel: r.activeModel ?? r.model ?? undefined,
      report: parseReport(r.report),
      error: r.error ?? undefined,
      failureClass: r.failureClass ?? undefined,
      usage: parseUsage(r.usage),
      modelRecovery: parseModelRecovery(r.modelRecovery),
      coworkTask: parseCoworkTask(r.coworkTask),
      restartRecoveries: r.restartRecoveries ?? undefined,
    }));
  }

  getSessionByTaskId(taskId: string): StoredSession | undefined {
    const r = this.db
      .prepare(`SELECT * FROM sessions WHERE taskId = ? ORDER BY startedAt DESC LIMIT 1`)
      .get(taskId) as {
        runId: string;
        taskId: string | null;
        goal: string;
        project: string | null;
        projectPath: string | null;
        taggedFolders: string | null;
        writableFolders: string | null;
        branch: string | null;
        worktreePath: string | null;
        checkpointRoot: string | null;
        projectIdentity: string | null;
        startedAt: string;
        status: string;
        finishedAt: string | null;
        mode: string | null;
        provider: string | null;
        model: string | null;
        requestedProvider: string | null;
        requestedModel: string | null;
        activeProvider: string | null;
        activeModel: string | null;
        report: string | null;
        error: string | null;
        usage: string | null;
        failureClass: string | null;
        modelRecovery: string | null;
        coworkTask: string | null;
        restartRecoveries: number | null;
      } | undefined;
    if (!r) return undefined;
    return {
      runId: r.runId,
      taskId: r.taskId ?? undefined,
      goal: r.goal,
      project: r.project ?? undefined,
      projectPath: r.projectPath ?? undefined,
      taggedFolders: parseTaggedFolders(r.taggedFolders),
      writableFolders: parseTaggedFolders(r.writableFolders),
      branch: r.branch ?? undefined,
      worktreePath: r.worktreePath ?? undefined,
      checkpointRoot: r.checkpointRoot ?? undefined,
      projectIdentity: parseStoredIdentity(r.projectIdentity),
      startedAt: r.startedAt,
      status: r.status,
      finishedAt: r.finishedAt ?? undefined,
      mode: r.mode === 'agent' || r.mode === 'fast' || r.mode === 'standard' || r.mode === 'chat' ? r.mode : undefined,
      provider: r.provider ?? undefined,
      model: r.model ?? undefined,
      requestedProvider: r.requestedProvider ?? r.provider ?? undefined,
      requestedModel: r.requestedModel ?? r.model ?? undefined,
      activeProvider: r.activeProvider ?? r.provider ?? undefined,
      activeModel: r.activeModel ?? r.model ?? undefined,
      report: parseReport(r.report),
      error: r.error ?? undefined,
      failureClass: r.failureClass ?? undefined,
      usage: parseUsage(r.usage),
      modelRecovery: parseModelRecovery(r.modelRecovery),
      coworkTask: parseCoworkTask(r.coworkTask),
      restartRecoveries: r.restartRecoveries ?? undefined,
    };
  }

  eventsFor(runId: string): StoredEvent[] {
    const rows = this.db.prepare(`SELECT idx AS i, t, text, typed FROM events WHERE runId = ? ORDER BY idx ASC`).all(runId) as {
      i: number;
      t: string;
      text: string;
      typed: string | null;
    }[];
    return rows.map((row) => {
      if (!row.typed) return { i: row.i, t: row.t, text: row.text };
      try {
        return { i: row.i, t: row.t, text: row.text, typed: JSON.parse(row.typed) };
      } catch {
        return { i: row.i, t: row.t, text: row.text };
      }
    });
  }

  deleteSessionsForProject(filter: { path?: string; name?: string }): number {
    const rows = this.db
      .prepare(`SELECT runId FROM sessions WHERE (?1 IS NOT NULL AND projectPath = ?1) OR (?2 IS NOT NULL AND project = ?2)`)
      .all(filter.path ?? null, filter.name ?? null) as { runId: string }[];
    for (const r of rows) {
      this.db.prepare(`DELETE FROM events WHERE runId = ?`).run(r.runId);
      this.db.prepare(`DELETE FROM native_frames WHERE runId = ?`).run(r.runId);
      this.db.prepare(`DELETE FROM session_files WHERE runId = ?`).run(r.runId);
      this.db.prepare(`DELETE FROM sessions WHERE runId = ?`).run(r.runId);
    }
    return rows.length;
  }

  deleteSession(runId: string): boolean {
    this.db.prepare(`DELETE FROM events WHERE runId = ?`).run(runId);
    this.db.prepare(`DELETE FROM native_frames WHERE runId = ?`).run(runId);
    this.db.prepare(`DELETE FROM session_files WHERE runId = ?`).run(runId);
    const res = this.db.prepare(`DELETE FROM sessions WHERE runId = ?`).run(runId);
    return Number(res.changes) > 0;
  }

  close(): void {
    this.db.close();
  }
}

function parseCoworkTask(value: string | null): StoredSession['coworkTask'] {
  try {
    const parsed = JSON.parse(value ?? 'null') as StoredSession['coworkTask'];
    return parsed && typeof parsed.agentId === 'string' && typeof parsed.agentName === 'string' && typeof parsed.conversationId === 'string' && ['host', 'private'].includes(parsed.execution) ? parsed : undefined;
  } catch { return undefined; }
}

function parseTaggedFolders(value: string | null): string[] {
  if (!value) return [];
  try {
    const folders: unknown = JSON.parse(value);
    return Array.isArray(folders) ? folders.filter((folder): folder is string => typeof folder === 'string' && path.isAbsolute(folder)) : [];
  } catch { return []; }
}

function parseUsage(value: string | null): SessionUsage | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<SessionUsage>;
    const usage: SessionUsage = {
      inputTokens: Number(parsed.inputTokens) || 0,
      outputTokens: Number(parsed.outputTokens) || 0,
      cachedTokens: Number(parsed.cachedTokens) || 0,
      messages: Number(parsed.messages) || 0,
      ...(typeof parsed.contextTokens === 'number' && Number.isFinite(parsed.contextTokens) && parsed.contextTokens >= 0 ? { contextTokens: parsed.contextTokens } : {}),
      ...(typeof parsed.contextWindowTokens === 'number' && Number.isFinite(parsed.contextWindowTokens) && parsed.contextWindowTokens > 0 ? { contextWindowTokens: parsed.contextWindowTokens } : {}),
      ...(Number.isFinite(Number(parsed.costUsd)) ? { costUsd: Number(parsed.costUsd) } : {}),
      ...(parsed.costIncomplete === true ? { costIncomplete: true } : {}),
    };
    return usage.inputTokens || usage.outputTokens || usage.cachedTokens || usage.messages ? usage : undefined;
  } catch {
    return undefined;
  }
}

function parseModelRecovery(value: string | null): StoredSession['modelRecovery'] {
  try {
    const parsed = JSON.parse(value ?? 'null') as StoredSession['modelRecovery'];
    return parsed && Number.isInteger(parsed.attempt) && parsed.attempt > 0 && Number.isFinite(Date.parse(parsed.nextRetryAt)) ? parsed : undefined;
  } catch { return undefined; }
}

function parseReport(value: string | null): CompletionReport | undefined {
  if (!value) return undefined;
  try {
    const report = JSON.parse(value) as CompletionReport;
    return report && typeof report.summary === 'string' ? report : undefined;
  } catch {
    return undefined;
  }
}

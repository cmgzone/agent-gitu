/**
 * Zero-LLM SQLite FTS5 cross-session transcript search.
 *
 * Indexes both Coding/Pi JSONL transcripts (`<gituHome>/pi/sessions/*.jsonl`)
 * and Cowork conversations into a local SQLite FTS5 database with incremental
 * sync cursors. Supports four bounded read shapes in one tool (`session_search`):
 *   - BROWSE (`{}`): recent sessions across coding & cowork
 *   - DISCOVER (`{ query }`): FTS5 BM25 search deduped by session, with
 *     automated/cron demotion so scheduled jobs never starve interactive recall
 *   - SEARCH-IN-SESSION (`{ query, sessionId }`): FTS5 scoped to one session
 *   - SCROLL (`{ sessionId, aroundSeq, window? }`) / READ (`{ sessionId }`):
 *     bounded message windows with strict per-message character caps so a giant
 *     archived tool dump can never blow up context.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CoworkStore } from '../cowork/store.js';
import { ensureGituHome } from '../workspace/home.js';

const SCHEMA_VERSION = '1';
const DISCOVER_SCAN_LIMIT = 300;
const AUTOMATED_DEMOTION_FACTOR = 0.35;
const MAX_INDEXED_MESSAGE_CHARS = 12_000;
const READ_MAX_CONTENT_CHARS = 2_000;
const SCROLL_TEXT_MAX_CHARS = 2_500;
const SCROLL_TOOL_MAX_CHARS = 1_200;
const SNIPPET_RADIUS = 140;

export type SessionSearchSource = 'coding' | 'cowork' | 'all';

export interface SessionSearchQuery {
  query?: string;
  sessionId?: string;
  source?: SessionSearchSource;
  aroundSeq?: number;
  window?: number;
  since?: string;
  limit?: number;
}

export interface SessionBrowseItem {
  sessionId: string;
  source: 'coding' | 'cowork';
  title: string;
  cwd?: string;
  startedAt: string;
  updatedAt: string;
  messageCount: number;
  automated: boolean;
}

export interface SessionDiscoveryHit {
  sessionId: string;
  source: 'coding' | 'cowork';
  title: string;
  seq: number;
  role: string;
  author?: string;
  ts: string;
  snippet: string;
  score: number;
  automated: boolean;
}

export interface SessionMessageView {
  seq: number;
  role: string;
  author?: string;
  ts: string;
  isTool: boolean;
  text: string;
  truncated?: boolean;
}

export interface SessionSearchResult {
  mode: 'browse' | 'discover' | 'search_in_session' | 'scroll' | 'read';
  sessions?: SessionBrowseItem[];
  hits?: SessionDiscoveryHit[];
  session?: SessionBrowseItem;
  messages?: SessionMessageView[];
  totalMessages?: number;
  note?: string;
}

const AUTOMATED_TEXT_RE =
  /^(?:\[cron\b|AUTOMATIC CODING REVIEW\b|SCHEDULED\b|What matters now\b|\[scheduled\b)/i;

/** Detect cron / automated background noise so BM25 demotes (not hides) it. */
export function isAutomatedSessionMessage(input: {
  id?: string;
  role?: string;
  text?: string;
  title?: string;
}): boolean {
  if (input.role === 'system') return true;
  if (input.id && /^(?:background-|cron-|pa-[a-f0-9]+)/i.test(input.id)) return true;
  const text = (input.text ?? '').trim();
  if (text && AUTOMATED_TEXT_RE.test(text)) return true;
  const title = (input.title ?? '').trim();
  if (title && /^\[cron\b/i.test(title)) return true;
  return false;
}

/** Parse relative (`24h`, `7d`, `2w`) or ISO-8601 `since` filter into epoch ms. */
export function parseSinceTimestamp(raw: string | undefined, nowMs = Date.now()): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const rel = /^(\d+)\s*(h|d|w)$/i.exec(trimmed);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2]!.toLowerCase();
    const mult = unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 604_800_000;
    return nowMs - n * mult;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function safeFtsMatchExpression(query: string): string {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]+/gu, ''))
    .filter((t) => t.length > 1);
  return terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND ');
}

function buildSnippet(text: string, query: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= SNIPPET_RADIUS * 2) return clean;
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]+/gu, ''))
    .filter((t) => t.length > 1);
  const lower = clean.toLowerCase();
  const idx = terms.map((t) => lower.indexOf(t)).find((pos) => pos >= 0) ?? 0;
  const start = Math.max(0, idx - SNIPPET_RADIUS);
  const end = Math.min(clean.length, idx + SNIPPET_RADIUS);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

function capMessageText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  return {
    text: `${text.slice(0, maxChars)}\n…[truncated from ${text.length.toLocaleString()} chars]`,
    truncated: true,
  };
}

interface ParsedPiMessage {
  seq: number;
  role: string;
  author?: string;
  ts: string;
  sortTs: number;
  isTool: boolean;
  isAutomated: boolean;
  text: string;
}

function extractPiMessageText(message: Record<string, unknown>): { text: string; isTool: boolean } {
  const role = String(message['role'] ?? '');
  const isTool = role === 'toolResult' || role === 'tool';
  const content = message['content'];
  if (typeof content === 'string') {
    return { text: content.trim(), isTool };
  }
  if (!Array.isArray(content)) return { text: '', isTool };
  const pieces: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const block = part as Record<string, unknown>;
    const type = String(block['type'] ?? '');
    if (type === 'text' && typeof block['text'] === 'string' && block['text'].trim()) {
      pieces.push(block['text'].trim());
    } else if (type === 'toolCall' || type === 'tool_call') {
      const name = String(block['name'] ?? 'tool');
      const args = block['arguments'] && typeof block['arguments'] === 'object' ? (block['arguments'] as Record<string, unknown>) : {};
      const argHint =
        typeof args['path'] === 'string'
          ? ` path=${args['path']}`
          : typeof args['command'] === 'string'
            ? ` cmd=${String(args['command']).slice(0, 80)}`
            : typeof args['query'] === 'string'
              ? ` query=${String(args['query']).slice(0, 80)}`
              : '';
      pieces.push(`[tool:${name}${argHint}]`);
    }
    // Intentionally skip base64 `image` payloads and encrypted `thinking` blocks.
  }
  return { text: pieces.join('\n').trim(), isTool };
}

function parsePiSessionFile(filePath: string): {
  sessionId: string;
  title: string;
  cwd?: string;
  startedAt: string;
  updatedAt: string;
  sortTs: number;
  isAutomated: boolean;
  messages: ParsedPiMessage[];
} | undefined {
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    return undefined;
  }
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return undefined;

  let sessionId = path.basename(filePath, '.jsonl');
  let cwd: string | undefined;
  let startedAt = '';
  let updatedAt = '';
  const messages: ParsedPiMessage[] = [];
  let seq = 0;

  for (const line of lines) {
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const ts = typeof entry['timestamp'] === 'string' ? entry['timestamp'] : '';
    if (entry['type'] === 'session') {
      if (typeof entry['id'] === 'string' && entry['id'].trim()) sessionId = entry['id'].trim();
      if (typeof entry['cwd'] === 'string' && entry['cwd'].trim()) cwd = entry['cwd'].trim();
      if (ts) startedAt = startedAt || ts;
      continue;
    }
    if (entry['type'] === 'compaction' && typeof entry['summary'] === 'string' && entry['summary'].trim()) {
      seq += 1;
      const summaryTs = ts || updatedAt || startedAt;
      if (summaryTs) updatedAt = summaryTs;
      messages.push({
        seq,
        role: 'compaction',
        ts: summaryTs,
        sortTs: Date.parse(summaryTs) || 0,
        isTool: false,
        isAutomated: false,
        text: `[compaction summary]\n${entry['summary'].trim().slice(0, MAX_INDEXED_MESSAGE_CHARS)}`,
      });
      continue;
    }
    if (entry['type'] !== 'message' || !entry['message'] || typeof entry['message'] !== 'object') continue;
    const msg = entry['message'] as Record<string, unknown>;
    const role = String(msg['role'] ?? 'unknown');
    if (role === 'system') continue;
    const { text, isTool } = extractPiMessageText(msg);
    if (!text) continue;
    seq += 1;
    const msgTs =
      typeof msg['timestamp'] === 'number'
        ? new Date(msg['timestamp']).toISOString()
        : ts || updatedAt || startedAt;
    if (!startedAt && msgTs) startedAt = msgTs;
    if (msgTs) updatedAt = msgTs;
    const author = typeof msg['model'] === 'string' ? msg['model'] : undefined;
    const clipped = text.slice(0, MAX_INDEXED_MESSAGE_CHARS);
    messages.push({
      seq,
      role,
      ...(author ? { author } : {}),
      ts: msgTs,
      sortTs: Date.parse(msgTs) || 0,
      isTool,
      isAutomated: isAutomatedSessionMessage({ role, text: clipped }),
      text: clipped,
    });
  }

  if (messages.length === 0) return undefined;
  const firstUser = messages.find((m) => m.role === 'user');
  const firstLine = (firstUser?.text ?? messages[0]!.text).split(/\r?\n/)[0]?.trim() ?? sessionId;
  const title = firstLine.length > 96 ? `${firstLine.slice(0, 95)}…` : firstLine;
  const isAutomated = Boolean(firstUser && isAutomatedSessionMessage({ role: firstUser.role, text: firstUser.text, title }));
  const stat = statSync(filePath);
  const fallbackIso = new Date(stat.mtimeMs).toISOString();
  const finalStarted = startedAt || fallbackIso;
  const finalUpdated = updatedAt || fallbackIso;
  return {
    sessionId,
    title,
    ...(cwd ? { cwd } : {}),
    startedAt: finalStarted,
    updatedAt: finalUpdated,
    sortTs: Date.parse(finalUpdated) || stat.mtimeMs,
    isAutomated,
    messages,
  };
}

export class SessionSearchIndex {
  private readonly db: DatabaseSync;
  private ftsAvailable = true;

  constructor(
    readonly dbPath: string,
    private readonly options: {
      piSessionsDir?: string;
      coworkStore?: CoworkStore;
    } = {},
  ) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
    if (this.readMeta('schema') !== SCHEMA_VERSION) {
      this.db.exec('DROP TABLE IF EXISTS fts');
      this.db.exec('DROP TABLE IF EXISTS messages');
      this.db.exec('DROP TABLE IF EXISTS sessions');
      this.db.exec('DELETE FROM meta');
      this.setMeta('schema', SCHEMA_VERSION);
    }
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS sessions (session_id TEXT PRIMARY KEY, source TEXT, title TEXT, cwd TEXT, started_at TEXT, updated_at TEXT, sort_ts INTEGER, message_count INTEGER, is_automated INTEGER)',
    );
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, seq INTEGER, role TEXT, author TEXT, ts TEXT, sort_ts INTEGER, is_tool INTEGER, is_automated INTEGER, text TEXT)',
    );
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_messages_session_seq ON messages (session_id, seq)');
    try {
      this.db.exec(
        'CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(body, session_id UNINDEXED, seq UNINDEXED, role UNINDEXED, author UNINDEXED, ts UNINDEXED, is_automated UNINDEXED)',
      );
    } catch {
      this.ftsAvailable = false;
    }
  }

  static forHome(opts: { coworkStore?: CoworkStore; dbFileName?: string } = {}): SessionSearchIndex {
    const home = ensureGituHome();
    return new SessionSearchIndex(path.join(home.cache, opts.dbFileName ?? 'session-search.db'), {
      piSessionsDir: path.join(home.root, 'pi', 'sessions'),
      coworkStore: opts.coworkStore,
    });
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }

  private readMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value?: string } | undefined;
    return row?.value;
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  private removeSession(sessionId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
    this.db.prepare('DELETE FROM messages WHERE session_id = ?').run(sessionId);
    if (this.ftsAvailable) {
      this.db.prepare('DELETE FROM fts WHERE session_id = ?').run(sessionId);
    }
  }

  private writeSession(input: {
    sessionId: string;
    source: 'coding' | 'cowork';
    title: string;
    cwd?: string;
    startedAt: string;
    updatedAt: string;
    sortTs: number;
    isAutomated: boolean;
    messages: ParsedPiMessage[];
  }): void {
    this.removeSession(input.sessionId);
    this.db
      .prepare(
        'INSERT INTO sessions (session_id, source, title, cwd, started_at, updated_at, sort_ts, message_count, is_automated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        input.sessionId,
        input.source,
        input.title,
        input.cwd ?? '',
        input.startedAt,
        input.updatedAt,
        input.sortTs,
        input.messages.length,
        input.isAutomated ? 1 : 0,
      );
    const insertMsg = this.db.prepare(
      'INSERT INTO messages (session_id, seq, role, author, ts, sort_ts, is_tool, is_automated, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const insertFts = this.ftsAvailable
      ? this.db.prepare(
          'INSERT INTO fts (body, session_id, seq, role, author, ts, is_automated) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
      : undefined;
    for (const m of input.messages) {
      insertMsg.run(
        input.sessionId,
        m.seq,
        m.role,
        m.author ?? '',
        m.ts,
        m.sortTs,
        m.isTool ? 1 : 0,
        m.isAutomated ? 1 : 0,
        m.text,
      );
      insertFts?.run(m.text, input.sessionId, m.seq, m.role, m.author ?? '', m.ts, m.isAutomated ? 1 : 0);
    }
  }

  /** Incrementally sync Pi JSONL sessions and Cowork chats. */
  sync(): { sessionsIndexed: number } {
    let sessionsIndexed = 0;

    // 1. Sync Pi JSONL session files
    const piDir = this.options.piSessionsDir;
    if (piDir && existsSync(piDir)) {
      let files: string[] = [];
      try {
        files = readdirSync(piDir).filter((f) => f.endsWith('.jsonl'));
      } catch {
        files = [];
      }
      const seenKeys = new Set<string>();
      for (const file of files) {
        const full = path.join(piDir, file);
        const metaKey = `pi:${file}`;
        seenKeys.add(metaKey);
        let st: ReturnType<typeof statSync>;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        const sig = `${Math.floor(st.mtimeMs)}:${st.size}`;
        if (this.readMeta(metaKey) === sig) continue;
        const parsed = parsePiSessionFile(full);
        if (parsed) {
          this.writeSession({ ...parsed, source: 'coding' });
          this.setMeta(`pi-id:${file}`, parsed.sessionId);
          sessionsIndexed += 1;
        }
        this.setMeta(metaKey, sig);
      }
      // Clean up deleted session files
      const storedKeys = this.db
        .prepare("SELECT key FROM meta WHERE key LIKE 'pi:%'")
        .all() as { key: string }[];
      for (const row of storedKeys) {
        if (!seenKeys.has(row.key)) {
          const file = row.key.slice('pi:'.length);
          const oldId = this.readMeta(`pi-id:${file}`);
          if (oldId) this.removeSession(oldId);
          this.db.prepare('DELETE FROM meta WHERE key = ? OR key = ?').run(row.key, `pi-id:${file}`);
        }
      }
    }

    // 2. Sync Cowork conversations
    const store = this.options.coworkStore;
    if (store) {
      const conversations = store.listConversations();
      const liveIds = new Set(conversations.map((c) => c.id));
      const storedConvKeys = this.db
        .prepare("SELECT key FROM meta WHERE key LIKE 'cowork:%'")
        .all() as { key: string }[];
      for (const row of storedConvKeys) {
        const id = row.key.slice('cowork:'.length);
        if (!liveIds.has(id)) {
          this.removeSession(id);
          this.db.prepare('DELETE FROM meta WHERE key = ?').run(row.key);
        }
      }
      for (const conv of conversations) {
        const cursor = String(store.messageChangeCursor(conv.id));
        const metaKey = `cowork:${conv.id}`;
        if (this.readMeta(metaKey) === cursor) continue;
        const rawMsgs = store.messages(conv.id);
        const parsedMsgs: ParsedPiMessage[] = [];
        for (const m of rawMsgs) {
          if (!m.text?.trim()) continue;
          const clipped = m.text.trim().slice(0, MAX_INDEXED_MESSAGE_CHARS);
          parsedMsgs.push({
            seq: m.seq,
            role: m.role,
            ...(m.agentName ? { author: m.agentName } : {}),
            ts: m.ts,
            sortTs: Date.parse(m.ts) || 0,
            isTool: false,
            isAutomated: isAutomatedSessionMessage({ id: m.id, role: m.role, text: clipped, title: conv.title }),
            text: clipped,
          });
        }
        if (parsedMsgs.length > 0) {
          const startedAt = parsedMsgs[0]!.ts || conv.createdAt;
          const updatedAt = parsedMsgs[parsedMsgs.length - 1]!.ts || conv.updatedAt;
          const allAutomated = parsedMsgs.every((m) => m.isAutomated);
          this.writeSession({
            sessionId: conv.id,
            source: 'cowork',
            title: conv.title,
            startedAt,
            updatedAt,
            sortTs: Date.parse(updatedAt) || Date.parse(conv.updatedAt) || 0,
            isAutomated: allAutomated,
            messages: parsedMsgs,
          });
          sessionsIndexed += 1;
        }
        this.setMeta(metaKey, cursor);
      }
    }

    return { sessionsIndexed };
  }

  private getSessionMeta(sessionId: string): SessionBrowseItem | undefined {
    const row = this.db
      .prepare(
        'SELECT session_id, source, title, cwd, started_at, updated_at, message_count, is_automated FROM sessions WHERE session_id = ?',
      )
      .get(sessionId) as
      | {
          session_id: string;
          source: 'coding' | 'cowork';
          title: string;
          cwd: string;
          started_at: string;
          updated_at: string;
          message_count: number;
          is_automated: number;
        }
      | undefined;
    if (!row) return undefined;
    return {
      sessionId: row.session_id,
      source: row.source,
      title: row.title,
      ...(row.cwd ? { cwd: row.cwd } : {}),
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
      automated: row.is_automated === 1,
    };
  }

  search(params: SessionSearchQuery = {}): SessionSearchResult {
    this.sync();
    const query = params.query?.trim() ?? '';
    const sessionId = params.sessionId?.trim() ?? '';
    const source: SessionSearchSource = params.source ?? 'all';
    const sinceMs = parseSinceTimestamp(params.since);
    const limit = Math.max(1, Math.min(40, Math.floor(params.limit ?? 12)));

    // Mode 1: SCROLL around an anchor message sequence in one session
    if (sessionId && typeof params.aroundSeq === 'number' && Number.isFinite(params.aroundSeq)) {
      const session = this.getSessionMeta(sessionId);
      if (!session) {
        return { mode: 'scroll', messages: [], note: `Session "${sessionId}" not found.` };
      }
      const win = Math.max(1, Math.min(10, Math.floor(params.window ?? 4)));
      const anchor = Math.floor(params.aroundSeq);
      const rows = this.db
        .prepare(
          'SELECT seq, role, author, ts, is_tool, text FROM messages WHERE session_id = ? AND seq BETWEEN ? AND ? ORDER BY seq ASC',
        )
        .all(sessionId, anchor - win, anchor + win) as Array<{
        seq: number;
        role: string;
        author: string;
        ts: string;
        is_tool: number;
        text: string;
      }>;
      return {
        mode: 'scroll',
        session,
        totalMessages: session.messageCount,
        messages: rows.map((r) => {
          const cap = r.is_tool ? SCROLL_TOOL_MAX_CHARS : SCROLL_TEXT_MAX_CHARS;
          const capped = capMessageText(r.text, cap);
          return {
            seq: r.seq,
            role: r.role,
            ...(r.author ? { author: r.author } : {}),
            ts: r.ts,
            isTool: r.is_tool === 1,
            text: capped.text,
            ...(capped.truncated ? { truncated: true } : {}),
          };
        }),
      };
    }

    // Mode 2: SEARCH-IN-SESSION
    if (sessionId && query) {
      const session = this.getSessionMeta(sessionId);
      if (!session) {
        return { mode: 'search_in_session', hits: [], note: `Session "${sessionId}" not found.` };
      }
      const hits = this.runFtsDiscovery(query, { source: 'all', sessionId, sinceMs, limit, dedupeBySession: false });
      return { mode: 'search_in_session', session, hits };
    }

    // Mode 3: READ head + tail preview of one session
    if (sessionId) {
      const session = this.getSessionMeta(sessionId);
      if (!session) {
        return { mode: 'read', messages: [], note: `Session "${sessionId}" not found.` };
      }
      const allRows = this.db
        .prepare('SELECT seq, role, author, ts, is_tool, text FROM messages WHERE session_id = ? ORDER BY seq ASC')
        .all(sessionId) as Array<{
        seq: number;
        role: string;
        author: string;
        ts: string;
        is_tool: number;
        text: string;
      }>;
      const headCount = 6;
      const tailCount = 10;
      const selected =
        allRows.length <= headCount + tailCount
          ? allRows
          : [...allRows.slice(0, headCount), ...allRows.slice(-tailCount)];
      const omitted = Math.max(0, allRows.length - selected.length);
      return {
        mode: 'read',
        session,
        totalMessages: allRows.length,
        ...(omitted > 0
          ? { note: `${omitted} middle messages omitted. Use { sessionId, aroundSeq, window } or { sessionId, query } to inspect them.` }
          : {}),
        messages: selected.map((r) => {
          const capped = capMessageText(r.text, READ_MAX_CONTENT_CHARS);
          return {
            seq: r.seq,
            role: r.role,
            ...(r.author ? { author: r.author } : {}),
            ts: r.ts,
            isTool: r.is_tool === 1,
            text: capped.text,
            ...(capped.truncated ? { truncated: true } : {}),
          };
        }),
      };
    }

    // Mode 4: DISCOVER across all sessions (with cron/background demotion)
    if (query) {
      const hits = this.runFtsDiscovery(query, { source, sinceMs, limit, dedupeBySession: true });
      return { mode: 'discover', hits };
    }

    // Mode 5: BROWSE recent sessions
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    if (source !== 'all') {
      clauses.push('source = ?');
      args.push(source);
    }
    if (sinceMs !== undefined) {
      clauses.push('sort_ts >= ?');
      args.push(sinceMs);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT session_id, source, title, cwd, started_at, updated_at, message_count, is_automated FROM sessions ${where} ORDER BY is_automated ASC, sort_ts DESC LIMIT ?`,
      )
      .all(...args, limit) as Array<{
      session_id: string;
      source: 'coding' | 'cowork';
      title: string;
      cwd: string;
      started_at: string;
      updated_at: string;
      message_count: number;
      is_automated: number;
    }>;
    return {
      mode: 'browse',
      sessions: rows.map((r) => ({
        sessionId: r.session_id,
        source: r.source,
        title: r.title,
        ...(r.cwd ? { cwd: r.cwd } : {}),
        startedAt: r.started_at,
        updatedAt: r.updated_at,
        messageCount: r.message_count,
        automated: r.is_automated === 1,
      })),
    };
  }

  private runFtsDiscovery(
    query: string,
    opts: {
      source: SessionSearchSource;
      sessionId?: string;
      sinceMs?: number;
      limit: number;
      dedupeBySession: boolean;
    },
  ): SessionDiscoveryHit[] {
    const match = safeFtsMatchExpression(query);
    if (!match) return [];

    type RawCandidate = {
      session_id: string;
      seq: number;
      role: string;
      author: string;
      ts: string;
      is_automated: number;
      body: string;
      rankOrder: number;
    };

    let candidates: RawCandidate[] = [];
    if (this.ftsAvailable) {
      const sql = opts.sessionId
        ? 'SELECT session_id, seq, role, author, ts, is_automated, body FROM fts WHERE fts MATCH ? AND session_id = ? ORDER BY rank LIMIT ?'
        : 'SELECT session_id, seq, role, author, ts, is_automated, body FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT ?';
      const rows = (opts.sessionId
        ? this.db.prepare(sql).all(match, opts.sessionId, DISCOVER_SCAN_LIMIT)
        : this.db.prepare(sql).all(match, DISCOVER_SCAN_LIMIT)) as Array<Omit<RawCandidate, 'rankOrder'>>;
      candidates = rows.map((r, i) => ({ ...r, rankOrder: i }));
    } else {
      const like = `%${query.toLowerCase()}%`;
      const sql = opts.sessionId
        ? 'SELECT session_id, seq, role, author, ts, is_automated, text AS body FROM messages WHERE session_id = ? AND lower(text) LIKE ? ORDER BY sort_ts DESC LIMIT ?'
        : 'SELECT session_id, seq, role, author, ts, is_automated, text AS body FROM messages WHERE lower(text) LIKE ? ORDER BY sort_ts DESC LIMIT ?';
      const rows = (opts.sessionId
        ? this.db.prepare(sql).all(opts.sessionId, like, DISCOVER_SCAN_LIMIT)
        : this.db.prepare(sql).all(like, DISCOVER_SCAN_LIMIT)) as Array<Omit<RawCandidate, 'rankOrder'>>;
      candidates = rows.map((r, i) => ({ ...r, rankOrder: i }));
    }

    if (candidates.length === 0) return [];

    const sessionMetaCache = new Map<string, SessionBrowseItem | undefined>();
    const metaFor = (id: string): SessionBrowseItem | undefined => {
      if (!sessionMetaCache.has(id)) sessionMetaCache.set(id, this.getSessionMeta(id));
      return sessionMetaCache.get(id);
    };

    const scored: Array<SessionDiscoveryHit & { sortTs: number }> = [];
    for (const c of candidates) {
      const meta = metaFor(c.session_id);
      if (!meta) continue;
      if (opts.source !== 'all' && meta.source !== opts.source) continue;
      const sortTs = Date.parse(c.ts) || 0;
      if (opts.sinceMs !== undefined && sortTs > 0 && sortTs < opts.sinceMs) continue;
      const automated = c.is_automated === 1 || meta.automated;
      const baseScore = 1 / (1 + c.rankOrder);
      // Demote automated/cron matches below interactive human conversations
      // (still reachable when they are the only match).
      const score = automated ? baseScore * AUTOMATED_DEMOTION_FACTOR : baseScore;
      scored.push({
        sessionId: c.session_id,
        source: meta.source,
        title: meta.title,
        seq: c.seq,
        role: c.role,
        ...(c.author ? { author: c.author } : {}),
        ts: c.ts,
        snippet: buildSnippet(c.body, query),
        score,
        automated,
        sortTs,
      });
    }

    scored.sort((a, b) => b.score - a.score || b.sortTs - a.sortTs);

    const out: SessionDiscoveryHit[] = [];
    const seenSessions = new Set<string>();
    for (const item of scored) {
      if (opts.dedupeBySession) {
        if (seenSessions.has(item.sessionId)) continue;
        seenSessions.add(item.sessionId);
      }
      const { sortTs: _sortTs, ...hit } = item;
      out.push(hit);
      if (out.length >= opts.limit) break;
    }
    return out;
  }
}

export function formatSessionSearchResult(result: SessionSearchResult): string {
  switch (result.mode) {
    case 'browse': {
      const list = result.sessions ?? [];
      if (list.length === 0) return 'No indexed sessions found.';
      return (
        `Recent sessions (${list.length}):\n` +
        list
          .map(
            (s) =>
              `- [${s.source}${s.automated ? ', auto' : ''}] ${s.sessionId} (${s.updatedAt}, ${s.messageCount} msgs): ${s.title}`,
          )
          .join('\n')
      );
    }
    case 'discover':
    case 'search_in_session': {
      const hits = result.hits ?? [];
      if (hits.length === 0) return result.note ?? 'No matching session messages found.';
      return (
        hits
          .map(
            (h) =>
              `[${h.source}${h.automated ? ', auto' : ''}] session=${h.sessionId} seq=${h.seq} (${h.ts}) ${h.role}${h.author ? `/${h.author}` : ''} — "${h.title}":\n  ${h.snippet}`,
          )
          .join('\n\n') +
        '\n\nTip: call session_search({ sessionId, aroundSeq: <seq>, window: 4 }) to inspect surrounding messages.'
      );
    }
    case 'scroll':
    case 'read': {
      const msgs = result.messages ?? [];
      if (msgs.length === 0) return result.note ?? 'No messages in requested range.';
      const header = result.session
        ? `Session ${result.session.sessionId} [${result.session.source}] "${result.session.title}" (${result.totalMessages ?? msgs.length} total msgs)`
        : 'Session messages';
      const body = msgs
        .map((m) => `#${m.seq} [${m.role}${m.author ? `/${m.author}` : ''} ${m.ts}]: ${m.text}`)
        .join('\n\n');
      return result.note ? `${header}\n${result.note}\n\n${body}` : `${header}\n\n${body}`;
    }
  }
}

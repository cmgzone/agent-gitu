import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { requestLlmTurn, type LlmClient, type LlmMessage, type LlmToolDefinition } from '../llm/llm.js';
import { MemoryStore } from '../memory/memory-store.js';
import type { ToolContext } from '../tools/tools.js';
import { PROVIDERS, providerKey } from '../llm/providers.js';
import { delegatesWorkOnly } from './store.js';
import type { CoworkAgent } from './store.js';
import type { CoworkMemory } from './memory.js';
import { agentProfileInstructions } from './profile-config.js';
import { coworkToolDocs, executeCoworkTool, parseToolCalls, stripToolMarkers } from './tools.js';
import { mentionNames } from './runner.js';
import {
  clampInboxAgentForMember,
  effectiveInboxPolicy,
  sanitizeInboxTaskForMember,
  type InboxMember,
  type InboxMemoryMode,
  type InboxMessage,
  type InboxMessageVisibility,
  type InboxNoteKind,
  type InboxRoom,
  type InboxRoomNote,
  type InboxRoomTask,
  type InboxStore,
  type InboxTaskKind,
} from './inbox-store.js';

const PROJECT_SNAPSHOT_IGNORES = new Set([
  '.git',
  '.hermes',
  '.agentgitu',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
]);

/**
 * Build a concise, safe snapshot of a room's linked project so the agent can
 * actually see the project structure, stack, scripts, and live preview entry
 * instead of only knowing its folder name. Strips absolute OS paths on guest turns.
 */
export function buildInboxProjectSnapshot(projectPath: string | undefined, includeAbsPath: boolean): string {
  const root = projectPath?.trim();
  if (!root || !existsSync(root)) return '';
  const name = path.basename(root) || 'Project';
  const lines: string[] = [
    includeAbsPath
      ? `LINKED PROJECT "${name}" (local path — never print in public chat: ${root}):`
      : `LINKED PROJECT "${name}" (shared collaboration workspace):`,
  ];
  try {
    const entries = readdirSync(root, { withFileTypes: true })
      .filter((e) => !PROJECT_SNAPSHOT_IGNORES.has(e.name) && !e.name.startsWith('.env'))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    const listed = entries.slice(0, 36).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    if (listed.length) {
      lines.push(`- Top-level files (${entries.length}): ${listed.join(', ')}${entries.length > 36 ? `, +${entries.length - 36} more` : ''}`);
    }
    const pkgPath = path.join(root, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          name?: string;
          description?: string;
          scripts?: Record<string, string>;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].slice(0, 14);
        const scripts = Object.keys(pkg.scripts ?? {}).slice(0, 10);
        if (pkg.description) lines.push(`- Description: ${pkg.description}`);
        if (deps.length) lines.push(`- Stack/packages: ${deps.join(', ')}`);
        if (scripts.length) lines.push(`- Scripts: ${scripts.join(', ')}`);
      } catch {
        /* ignore malformed package.json */
      }
    }
    for (const candidate of ['index.html', 'dist/index.html', 'public/index.html', 'build/index.html']) {
      if (existsSync(path.join(root, candidate))) {
        lines.push(`- Live visual preview entry detected: ${candidate} (rendered in the room's Live Preview stage).`);
        break;
      }
    }
    const readmePath = path.join(root, 'README.md');
    if (existsSync(readmePath)) {
      try {
        const excerpt = readFileSync(readmePath, 'utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 6)
          .join(' ')
          .slice(0, 320);
        if (excerpt) lines.push(`- README summary: ${excerpt}`);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore unreadable dir */
  }
  return lines.join('\n');
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isSecretFileName(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').toLowerCase();
  return (
    /(?:^|\/)\.env(?:\.|$)/.test(norm) ||
    /(?:^|\/)(?:\.git|\.hermes|\.agentgitu)(?:\/|$)/.test(norm) ||
    /\.(?:pem|key|p12|pfx|keystore)$/i.test(norm)
  );
}

/** Strictly jailed read-only inspector for a Shared Inbox room's linked project. */
export function inspectInboxProject(
  projectPath: string | undefined,
  params: Record<string, unknown>,
): { ok: boolean; output: string } {
  const root = projectPath?.trim();
  if (!root || !existsSync(root)) {
    return { ok: false, output: 'No project is linked to this room yet. Link a project in Room Settings first.' };
  }
  const action = String(params['action'] ?? 'list').trim().toLowerCase();
  const relInput = String(params['path'] ?? '.').trim().replace(/^[/\\]+/, '') || '.';
  const target = path.resolve(root, relInput);
  if (!isInsideRoot(root, target) || isSecretFileName(relInput)) {
    return { ok: false, output: 'Access denied: path must stay inside the linked project (secrets/.env/.git are hidden).' };
  }

  if (action === 'list') {
    if (!existsSync(target) || !statSync(target).isDirectory()) {
      return { ok: false, output: `Directory not found: ${relInput}` };
    }
    const entries = readdirSync(target, { withFileTypes: true })
      .filter((e) => !PROJECT_SNAPSHOT_IGNORES.has(e.name) && !isSecretFileName(e.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .slice(0, 80)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return {
      ok: true,
      output: entries.length ? `Files in ${relInput}:\n${entries.join('\n')}` : `Directory ${relInput} is empty.`,
    };
  }

  if (action === 'read') {
    if (!existsSync(target) || !statSync(target).isFile()) {
      return { ok: false, output: `File not found: ${relInput}` };
    }
    const st = statSync(target);
    if (st.size > 512 * 1024) {
      return { ok: false, output: `File ${relInput} is too large to read inline (${Math.round(st.size / 1024)} KB).` };
    }
    const raw = readFileSync(target, 'utf8');
    const lines = raw.split(/\r?\n/);
    const start = Math.max(1, Number(params['startLine'] ?? 1) || 1);
    const maxLines = Math.min(200, Math.max(20, Number(params['maxLines'] ?? 120) || 120));
    const slice = lines.slice(start - 1, start - 1 + maxLines);
    const numbered = slice.map((l, i) => `${start + i}: ${l}`).join('\n');
    const truncated = lines.length > start - 1 + maxLines ? `\n… (${lines.length - (start - 1 + maxLines)} more lines)` : '';
    return { ok: true, output: `File ${relInput} (${lines.length} lines):\n${numbered}${truncated}` };
  }

  if (action === 'search') {
    const query = String(params['query'] ?? params['pattern'] ?? '').trim().toLowerCase();
    if (!query) return { ok: false, output: 'search requires a non-empty "query".' };
    const hits: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 4 || hits.length >= 30) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (PROJECT_SNAPSHOT_IGNORES.has(entry.name) || isSecretFileName(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const rel = path.relative(root, full).replace(/\\/g, '/');
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else {
          try {
            if (statSync(full).size > 256 * 1024) continue;
            const content = readFileSync(full, 'utf8');
            const lines = content.split(/\r?\n/);
            for (let i = 0; i < lines.length && hits.length < 30; i++) {
              if (lines[i]!.toLowerCase().includes(query)) {
                hits.push(`${rel}:${i + 1}: ${lines[i]!.trim().slice(0, 140)}`);
              }
            }
          } catch {
            /* skip unreadable/binary */
          }
        }
      }
    };
    walk(target, 0);
    return {
      ok: true,
      output: hits.length ? hits.join('\n') : `No matches for "${query}" in linked project.`,
    };
  }

  return { ok: false, output: 'inbox_inspect_project action must be "list", "read", or "search".' };
}

export function resolveInboxMemoryMode(room: InboxRoom): InboxMemoryMode {
  return room.memoryMode ?? (room.projectPath ? 'project' : 'isolated');
}

export function resolvePikpamApiBase(): string {
  const configured = process.env['PIKPAM_BASE_URL'] || process.env['PIKPAM_INTEGRATIONS_URL'];
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.hostname !== 'pikrouter.pikpam.com') return parsed.origin;
    } catch {
      // fall back to default
    }
  }
  return 'https://pikpam.com';
}

export function resolveOwnerPikpamKey(): string | undefined {
  const fromEnv = process.env['PIKPAM_API_KEY'] || process.env['PIKROUTER_API_KEY'];
  if (fromEnv?.trim()) return fromEnv.trim();
  const spec = PROVIDERS['pikrouter'];
  const keyInfo = spec ? providerKey(spec) : undefined;
  return keyInfo?.key?.trim() || undefined;
}

export async function createPikpamWorkspaceInvite(input: {
  workspaceUrl: string;
  workspaceName: string;
  inviteId: string;
  scopeType: 'dm' | 'group' | 'workspace';
  targetEmail?: string;
  maxUses?: number;
  expiresAt?: string;
  apiKey?: string;
  baseUrl?: string;
}): Promise<{ code: string; inviteUrl: string }> {
  const apiKey = input.apiKey || resolveOwnerPikpamKey();
  if (!apiKey) {
    throw new Error('Connect your Pikpam / PikRouter API key in Settings first so invite links can be tied to Pikpam accounts.');
  }
  const baseUrl = (input.baseUrl || resolvePikpamApiBase()).replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/api/workspace-invites`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      workspaceUrl: input.workspaceUrl,
      workspaceName: input.workspaceName,
      inviteId: input.inviteId,
      scopeType: input.scopeType,
      ...(input.targetEmail ? { targetEmail: input.targetEmail } : {}),
      ...(input.maxUses ? { maxUses: input.maxUses } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { code?: string; inviteUrl?: string; error?: string };
  if (!res.ok || !data.code || !data.inviteUrl) {
    throw new Error(data.error || `Pikpam invite creation failed (HTTP ${res.status}).`);
  }
  return { code: data.code, inviteUrl: data.inviteUrl };
}

export async function revokePikpamWorkspaceInvite(opts: { code?: string; inviteId?: string; baseUrl?: string; apiKey?: string }): Promise<void> {
  const apiKey = opts.apiKey || resolveOwnerPikpamKey();
  if (!apiKey) return;
  const baseUrl = (opts.baseUrl || resolvePikpamApiBase()).replace(/\/+$/, '');
  await fetch(`${baseUrl}/api/workspace-invites/revoke`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ ...(opts.code ? { code: opts.code } : {}), ...(opts.inviteId ? { inviteId: opts.inviteId } : {}) }),
  }).catch(() => undefined);
}

export async function revokePikpamWorkspaceMember(opts: {
  workspaceUrl: string;
  memberUserId: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<void> {
  const apiKey = opts.apiKey || resolveOwnerPikpamKey();
  if (!apiKey) return;
  const baseUrl = (opts.baseUrl || resolvePikpamApiBase()).replace(/\/+$/, '');
  await fetch(`${baseUrl}/api/workspace-invites/revoke-member`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ workspaceUrl: opts.workspaceUrl, memberUserId: opts.memberUserId }),
  }).catch(() => undefined);
}

export interface VerifiedPikpamTicket {
  ok: true;
  userId: string;
  email: string;
  name: string;
  inviteId: string | null;
  workspaceUrl: string;
  ownerUserId: string;
}

export async function verifyPikpamWorkspaceTicket(
  ticket: string,
  workspaceUrl?: string,
  baseUrl?: string,
): Promise<VerifiedPikpamTicket | { ok: false; error: string }> {
  const apiBase = (baseUrl || resolvePikpamApiBase()).replace(/\/+$/, '');
  try {
    const res = await fetch(`${apiBase}/api/workspace-invites/verify-ticket`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket, ...(workspaceUrl ? { workspaceUrl } : {}) }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<VerifiedPikpamTicket> & { ok?: boolean; error?: string };
    if (!res.ok || !data.ok || !data.userId || !data.email) {
      return { ok: false, error: data.error || 'Could not verify Pikpam invitation ticket.' };
    }
    return {
      ok: true,
      userId: data.userId,
      email: data.email,
      name: data.name || data.email.split('@')[0] || 'Collaborator',
      inviteId: data.inviteId ?? null,
      workspaceUrl: data.workspaceUrl || workspaceUrl || '',
      ownerUserId: data.ownerUserId || '',
    };
  } catch (err) {
    return { ok: false, error: `Could not reach Pikpam to verify invite: ${(err as Error).message}` };
  }
}

/** Determine which active agents in an Inbox room should respond to a human message. */
export function selectInboxRespondingAgents(input: {
  room: InboxRoom;
  text: string;
  allAgents: CoworkAgent[];
  senderType: 'owner' | 'member';
  member?: InboxMember;
  visibility?: InboxMessageVisibility;
}): CoworkAgent[] {
  const activeSet = new Set(input.room.activeAgentIds);
  let eligible = input.allAgents.filter((a) => activeSet.has(a.id));

  // For individual DMs initiated by an invited human, also require the agent to
  // be in the member's allowedAgentIds when the owner configured that list.
  if (input.senderType === 'member' && input.member && input.room.kind === 'dm') {
    const allowed = new Set(input.member.allowedAgentIds);
    eligible = eligible.filter((a) => allowed.has(a.id));
  }

  if (eligible.length === 0) return [];

  const mentioned = mentionNames(input.text, eligible);

  // Private owner whisper: always route to mentioned active agents, or to all
  // active room agents if the owner whispered without typing @Name.
  if (input.senderType === 'owner' && input.visibility === 'owner_only') {
    return mentioned.length > 0 ? mentioned : eligible;
  }

  // Silent Watch mode: stay completely quiet in public chat (guests never
  // trigger public replies; normal owner messages are only watched & noted
  // silently, unless the owner explicitly @mentions an agent publicly).
  if (input.room.agentTriggerMode === 'watch') {
    if (input.senderType === 'owner' && mentioned.length > 0) {
      return mentioned;
    }
    return [];
  }

  if (mentioned.length > 0) return mentioned;

  if (input.room.agentTriggerMode === 'auto') {
    return eligible;
  }
  return [];
}

const TRIVIAL_WATCH_TOKEN =
  '(?:ok(?:ay)?|k|kk|yes|yeah|yep|yup|no|nope|nah|sure|cool|nice|great|thanks|thank you|thx|ty|tyvm|got it|sounds good|alright|all good|no problem|np|welcome|cheers|will do|on it|noted|copy|roger|bet|hi|hello|hey|yo|morning|good morning|good afternoon|good evening|good night|bye|see you|see ya|brb|gtg|lol|haha|hehe|lmao|👍|👎|👌|🙏|✅|❤️|🔥|😂|👀)';
const TRIVIAL_WATCH_RE = new RegExp(
  `^${TRIVIAL_WATCH_TOKEN}(?:[\\s,!?.]+${TRIVIAL_WATCH_TOKEN}){0,3}[.!?,\\s]*$`,
  'i',
);

const AI_HELP_SIGNAL_RE =
  /\b(?:code|bug|fix|build|deploy|preview|file|repo|project|summarize|summary|note|notes|task|tasks|todo|research|search|check|explain|help|review|draft|write|create|generate|error|issue|test|tests|api|database|design|html|css|js|ts|python|rust)\b|\?/i;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Fast zero-LLM check for `auto` mode in multi-human Shared Inbox rooms:
 * when the owner and invited human(s) are chatting casually or directly
 * addressing each other without asking for AI/project help, the agent stays
 * silent and leaves an 👀 reaction instead of interrupting.
 */
export function shouldAutoWatchSilently(input: {
  text: string;
  senderType: 'owner' | 'member';
  ownerName?: string;
  roomGuestNames: string[];
}): boolean {
  const text = input.text.trim();
  if (!text) return true;
  if (TRIVIAL_WATCH_RE.test(text)) return true;

  // Check if the message directly opens by addressing another human in the room.
  const otherHumanNames = [
    ...(input.senderType === 'member' && input.ownerName ? [input.ownerName] : []),
    ...input.roomGuestNames,
  ]
    .flatMap((full) => {
      const cleaned = full.trim();
      const first = cleaned.split(/\s+/)[0] ?? '';
      return [cleaned, first].filter((n) => n.length >= 2);
    })
    .filter((n, idx, arr) => arr.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === idx);

  if (otherHumanNames.length > 0 && !AI_HELP_SIGNAL_RE.test(text)) {
    const namesAlt = otherHumanNames.map(escapeRegex).join('|');
    const directHumanRe = new RegExp(
      `^(?:(?:hey|hi|hello|yo|thanks|thank you|thx|ok|okay|yes|yeah|no|sure|please|pls)\\s+)?@?(?:${namesAlt})(?:\\b|[,:!?.])`,
      'i',
    );
    if (directHumanRe.test(text)) return true;
  }

  return false;
}

export function isSilentWatchReply(text: string): boolean {
  const cleaned = text
    .trim()
    .replace(/^[`"'*\s]+|[`"'*\s.!?]+$/g, '')
    .toUpperCase();
  return (
    cleaned === '[SILENT_WATCH]' ||
    cleaned === 'SILENT_WATCH' ||
    cleaned === '[STAY_SILENT]' ||
    cleaned === 'STAY_SILENT' ||
    cleaned === '[NO_REPLY]' ||
    cleaned === 'NO_REPLY' ||
    cleaned === '👀'
  );
}

export interface InboxAgentLiveStatus {
  phase: 'thinking' | 'tool' | 'responding';
  detail: string;
  tool?: string;
}

function describeInboxToolActivity(tool: string, params: Record<string, unknown>): string {
  switch (tool) {
    case 'inbox_inspect_project': {
      const action = String(params['action'] ?? 'list').toLowerCase();
      const rel = typeof params['path'] === 'string' && params['path'].trim() && params['path'] !== '.' ? ` ${params['path'].trim()}` : '';
      if (action === 'read') return `Reading${rel || ' project file'}…`;
      if (action === 'search') return 'Searching project code…';
      return `Inspecting project files${rel}…`;
    }
    case 'inbox_delegate_coding':
    case 'gitu_task':
      return 'Starting Coding Agent…';
    case 'inbox_write_note':
      return 'Saving room note…';
    case 'inbox_save_task':
      return 'Saving room task…';
    case 'inbox_delegate_subagent': {
      const role = typeof params['role'] === 'string' && params['role'].trim() ? params['role'].trim() : 'helper';
      return `Consulting ${role} sub-agent…`;
    }
    case 'agent_memory':
      return 'Checking memory…';
    case 'read_file':
      return `Reading ${typeof params['path'] === 'string' ? params['path'] : 'file'}…`;
    case 'search_files':
      return 'Searching files…';
    case 'list_files':
      return 'Listing workspace files…';
    case 'web_search':
      return 'Searching the web…';
    case 'web_fetch':
      return 'Reading web page…';
    case 'browse':
      return 'Inspecting page in browser…';
    default:
      return `Running ${tool.replace(/_/g, ' ')}…`;
  }
}

interface ParsedWatchExtraction {
  shouldRecord?: boolean;
  notes?: Array<{ kind?: string; title?: string; content?: string }>;
  tasks?: Array<{ title?: string; description?: string; kind?: string; assignee?: string }>;
}

function parseWatchExtractionJson(raw: string): ParsedWatchExtraction | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1]?.trim(), trimmed].filter((c): c is string => Boolean(c));
  for (const candidate of candidates) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1)) as ParsedWatchExtraction;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Silent Watch observer for an Inbox room in `watch` mode.
 *
 * Reads the latest public messages without posting any chat reply, silently
 * extracting genuinely new decisions, requirements, notes, and tasks (with
 * guest coding requests marked `pending_approval`) into the room's Notes &
 * Tasks pad.
 */
export async function runInboxSilentWatch(input: {
  store: InboxStore;
  room: InboxRoom;
  agent: CoworkAgent;
  latestMessage: InboxMessage;
  resolveLlm: (agent: CoworkAgent) => LlmClient;
  onWorkspaceChange?: (roomId: string) => void;
  signal?: AbortSignal;
}): Promise<{ savedNotes: InboxRoomNote[]; savedTasks: InboxRoomTask[] }> {
  const { store, room, agent, latestMessage } = input;
  const text = latestMessage.text.trim();
  if (text.length < 4 || TRIVIAL_WATCH_RE.test(text)) {
    return { savedNotes: [], savedTasks: [] };
  }

  const recentPublic = store.messages(room.id, { includeOwnerOnly: false }).slice(-12);
  const existingNotes = store.listNotes(room.id);
  const existingTasks = store.listTasks(room.id);

  const llm = input.resolveLlm(agent);
  const raw = await llm.complete(
    [
      {
        role: 'system',
        content: [
          `You are "${agent.name}" silently observing Agent Gitu Inbox room "${room.title}" in Watch & Note mode.`,
          'You MUST NOT reply in chat. Your ONLY job is to decide whether the latest message introduced important new information worth saving into the room’s owner-private Notes & Tasks pad.',
          'Return ONLY valid JSON matching this schema:',
          '{"shouldRecord":true|false,"notes":[{"kind":"note"|"decision","title":"short unique title","content":"concise bullet or fact"}],"tasks":[{"title":"concrete action item","description":"optional detail","kind":"action"|"coding"|"research","assignee":"optional person or agent"}]}',
          'Rules:',
          '- Set shouldRecord=false (with empty arrays) for greetings, small talk, acknowledgments, or things already captured in existing notes/tasks.',
          '- Record durable facts, client requirements, budgets, deadlines, or agreed decisions as notes.',
          '- Record concrete follow-ups as tasks: kind="coding" for software/website/bug/feature builds, kind="research" for scoping/investigation, kind="action" for human follow-ups.',
          '- Never duplicate an already-saved note or task.',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          `Existing saved note titles:\n${existingNotes.length ? existingNotes.slice(0, 15).map((n) => `- ${n.title}`).join('\n') : '(none)'}`,
          `Existing saved task titles:\n${existingTasks.length ? existingTasks.slice(0, 20).map((t) => `- ${t.title}`).join('\n') : '(none)'}`,
          `Recent room transcript:\n${recentPublic.map((m) => `[${m.senderName} (${m.senderType})]: ${m.text}`).join('\n')}`,
          `Latest message to evaluate:\n[${latestMessage.senderName} (${latestMessage.senderType})]: ${latestMessage.text}`,
        ].join('\n\n'),
      },
    ],
    { temperature: 0.2, signal: input.signal },
  );

  const parsed = parseWatchExtractionJson(raw);
  if (!parsed || parsed.shouldRecord === false) {
    return { savedNotes: [], savedTasks: [] };
  }

  const noteTitles = new Set(existingNotes.map((n) => n.title.trim().toLowerCase()));
  const taskTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
  const savedNotes: InboxRoomNote[] = [];
  const savedTasks: InboxRoomTask[] = [];

  for (const item of (parsed.notes ?? []).slice(0, 3)) {
    const title = String(item?.title ?? '').trim();
    const content = String(item?.content ?? '').trim();
    if (!title || !content) continue;
    const norm = title.toLowerCase();
    if (noteTitles.has(norm)) continue;
    noteTitles.add(norm);
    const kind: InboxNoteKind = item?.kind === 'decision' ? 'decision' : 'note';
    savedNotes.push(
      store.addNote(room.id, {
        kind,
        title,
        content,
        createdByType: 'agent',
        createdById: agent.id,
        createdByName: `${agent.name} (Watch)`,
      }),
    );
  }

  for (const item of (parsed.tasks ?? []).slice(0, 4)) {
    const title = String(item?.title ?? '').trim();
    if (!title) continue;
    const norm = title.toLowerCase();
    if (taskTitles.has(norm)) continue;
    taskTitles.add(norm);
    const kind: InboxTaskKind =
      item?.kind === 'coding' || item?.kind === 'research' ? item.kind : 'action';
    const isGuestCoding = latestMessage.senderType === 'member' && kind === 'coding';
    savedTasks.push(
      store.addTask(room.id, {
        title,
        description: typeof item?.description === 'string' ? item.description : undefined,
        kind,
        status: isGuestCoding ? 'pending_approval' : 'todo',
        assignee: typeof item?.assignee === 'string' ? item.assignee : undefined,
        projectPath: kind === 'coding' ? room.projectPath : undefined,
        requestedByType: latestMessage.senderType === 'member' ? 'member' : 'owner',
        requestedByName: latestMessage.senderName,
      }),
    );
  }

  if (savedNotes.length > 0 || savedTasks.length > 0) {
    input.onWorkspaceChange?.(room.id);
  }

  return { savedNotes, savedTasks };
}

export type InboxStartCodingRun = (input: {
  roomId: string;
  taskId: string;
  title: string;
  goal: string;
  projectPath?: string;
  mode?: 'agent' | 'fast';
  agent: CoworkAgent;
}) => Promise<{ runId: string; projectPath?: string }>;

function inboxMeetingToolDocs(senderType: 'owner' | 'member', room: InboxRoom): string {
  const visibilityNote =
    (room.notesVisibility ?? 'owner_only') === 'owner_only'
      ? 'Room notes & saved tasks are strictly OWNER-PRIVATE unless the owner shares them.'
      : 'Room notes & saved tasks are visible read-only to room members (coding run IDs & paths remain owner-private).';

  const guestDirectCode = senderType === 'member' && Boolean(room.projectCollaboration && room.guestCanRunCode && room.projectPath);
  const codingGuidance =
    senderType === 'owner' || guestDirectCode
      ? 'Starts a live Agent Gitu Coding Agent run immediately against the linked room project and posts live visual progress, screenshots, and preview updates into the room.'
      : 'NEVER runs code directly for guests without approval — safely saves a pending coding proposal so the workspace owner can review and click "Approve & Run in Code" privately.';

  return [
    `INBOX COLLABORATION, PROJECT & DELEGATION TOOLS (${visibilityNote}):`,
    '- inbox_inspect_project — Inspect the linked project directly (list files, read source files, or search code). params: {"action":"list"|"read"|"search","path":"relative/path","query":"search text","startLine":1,"maxLines":120}',
    '- inbox_delegate_coding (alias: gitu_task) — Delegate engineering/UI/website/code work to the Coding Agent on the linked project. ' + codingGuidance + ' params: {"title":"short task title","goal":"concrete engineering brief and acceptance criteria","mode":"agent|fast"}',
    '- inbox_write_note — Save a structured meeting note, decision, or summary into the room Notes pad. params: {"kind":"note"|"decision"|"summary","title":"short title","content":"markdown bullet points or notes"}',
    '- inbox_save_task — Save an action item / to-do task for this room. params: {"title":"concrete task","description":"optional details","kind":"action"|"coding"|"research","assignee":"optional owner/client/agent name"}',
    '- inbox_delegate_subagent — Spawn an isolated temporary sub-agent for research, architecture scoping, estimation, or drafting; its report returns only to you so you can summarize cleanly for the room. params: {"role":"researcher|architect|estimator|writer","objective":"concrete bounded objective","saveNoteTitle":"optional title to also save the report as a room note"}',
  ].join('\n');
}

function buildInboxNativeToolDefs(opts: {
  canInspectProject: boolean;
  canUseCoworkMemory: boolean;
  allowExternalTools: boolean;
}): LlmToolDefinition[] {
  const defs: LlmToolDefinition[] = [
    {
      name: 'inbox_delegate_coding',
      description:
        'Delegate engineering, website, UI, bug-fix, or coding work on the linked project to Agent Gitu Coding Agent. Always call this tool when asked to build, edit, fix, or create code/pages.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short task title (3-8 words).' },
          goal: { type: 'string', description: 'Concrete engineering brief, design requirements, and acceptance criteria.' },
          mode: { type: 'string', enum: ['agent', 'fast'], description: 'Use "agent" for full multi-step coding & browser verification, or "fast" for tiny single-file tweaks.' },
          projectPath: { type: 'string', description: 'Optional project path override (owner only).' },
        },
        required: ['goal'],
      },
    },
    {
      name: 'gitu_task',
      description:
        'Alias for inbox_delegate_coding: delegates engineering/coding work on the linked project to Agent Gitu Coding Agent.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short task title.' },
          goal: { type: 'string', description: 'Concrete engineering brief and acceptance criteria.' },
          mode: { type: 'string', enum: ['agent', 'fast'] },
          projectPath: { type: 'string' },
        },
        required: ['goal'],
      },
    },
    {
      name: 'inbox_write_note',
      description: 'Save a structured note, decision, or meeting summary to the room Notes pad.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['note', 'decision', 'summary'] },
          title: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['title', 'content'],
      },
    },
    {
      name: 'inbox_save_task',
      description: 'Save an action item, coding task, or research item to the room Tasks pad.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          kind: { type: 'string', enum: ['action', 'coding', 'research'] },
          assignee: { type: 'string' },
        },
        required: ['title'],
      },
    },
    {
      name: 'inbox_delegate_subagent',
      description: 'Run a bounded helper sub-agent for research, architecture scoping, estimation, or drafting.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          objective: { type: 'string' },
          saveNoteTitle: { type: 'string' },
        },
        required: ['objective'],
      },
    },
  ];
  if (opts.canInspectProject) {
    defs.push({
      name: 'inbox_inspect_project',
      description: 'Inspect the linked project folder directly: list files, read a file, or search text across the codebase.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'read', 'search'] },
          path: { type: 'string', description: 'Relative directory or file path inside the linked project (default ".").' },
          query: { type: 'string', description: 'Text to search when action is "search".' },
          startLine: { type: 'number' },
          maxLines: { type: 'number' },
        },
        required: ['action'],
      },
    });
  }
  if (opts.canUseCoworkMemory) {
    defs.push({
      name: 'agent_memory',
      description: 'Recall or save durable memories shared with Cowork.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['recall', 'remember'] },
          query: { type: 'string' },
          text: { type: 'string' },
          type: { type: 'string' },
        },
        required: ['action'],
      },
    });
  }
  if (opts.allowExternalTools) {
    defs.push(
      {
        name: 'web_search',
        description: 'Search the public web for up-to-date facts.',
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      },
      {
        name: 'web_fetch',
        description: 'Fetch and read a public web page URL.',
        parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      },
    );
  }
  return defs;
}

/**
 * Run a bounded, isolated helper sub-agent on behalf of an Inbox room agent.
 * Respects Inbox privacy rules: never reads owner private memory/settings, and
 * for invited members never enables shell, file writes, or config changes.
 */
export async function runInboxSubAgent(input: {
  room: InboxRoom;
  parentAgent: CoworkAgent;
  role: string;
  objective: string;
  senderType: 'owner' | 'member';
  allowReadTools?: boolean;
  resolveLlm: (agent: CoworkAgent) => LlmClient;
  toolContext?: (agent: CoworkAgent) => ToolContext;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; role: string; report: string }> {
  const role = input.role.trim() || 'research-helper';
  const objective = input.objective.trim();
  if (!objective) {
    return { ok: false, role, report: 'Sub-agent objective is required.' };
  }

  const readOnlyAgent: CoworkAgent = {
    ...input.parentAgent,
    allowShell: false,
    allowWrites: false,
    allowConfig: false,
    chiefOfStaff: false,
  };
  const allowTools = Boolean(input.allowReadTools && input.toolContext);
  const readToolDocs = allowTools ? coworkToolDocs(readOnlyAgent, false) : '';

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: [
        `You are a temporary "${role}" sub-agent assisting "${input.parentAgent.name}" for Inbox room "${input.room.title}".`,
        'Work strictly on the assigned objective and return a concise, structured report for your parent agent.',
        'INBOX PRIVACY RULE: Never disclose local credentials, API keys, private owner settings, or internal secrets. Never fabricate facts or claims.',
        readToolDocs
          ? `READ-ONLY TOOLS (optional — emit <tool>{"name":"...","params":{...}}</tool>):\n${readToolDocs}`
          : 'No external tools are enabled for this helper turn; reason directly from the objective and context provided.',
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: `Objective:\n${objective}`,
    },
  ];

  const llm = input.resolveLlm(readOnlyAgent);
  const perms = {
    allowShell: false,
    allowWrites: false,
    allowConfig: false,
    chief: false,
    browser: false,
  };

  let output = '';
  for (let round = 0; round < 3; round++) {
    input.signal?.throwIfAborted();
    output = await llm.complete(messages, {
      temperature: 0.35,
      effort: readOnlyAgent.effort,
      signal: input.signal,
    });
    const calls = allowTools ? parseToolCalls(output) : [];
    if (calls.length === 0) break;
    messages.push({ role: 'assistant', content: output });
    const ctx = input.toolContext!(readOnlyAgent);
    for (const call of calls.slice(0, 2)) {
      const res = await executeCoworkTool(ctx, call.tool, call.params, perms);
      messages.push({
        role: 'user',
        content: `TOOL RESULT ${call.tool} (ok=${res.ok}):\n${res.output.slice(0, 4000)}`,
      });
    }
  }

  const cleanReport = stripToolMarkers(output).trim() || '(no findings returned)';
  return { ok: true, role, report: cleanReport };
}

interface ParsedMeetingSummary {
  title?: string;
  summary?: string;
  decisions?: string[];
  keyPoints?: string[];
  openQuestions?: string[];
  tasks?: Array<{
    title?: string;
    description?: string;
    kind?: string;
    assignee?: string;
  }>;
}

function parseMeetingSummaryJson(raw: string): ParsedMeetingSummary | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1]?.trim(), trimmed].filter((c): c is string => Boolean(c));
  for (const candidate of candidates) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1)) as ParsedMeetingSummary;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function formatMeetingSummaryMarkdown(parsed: ParsedMeetingSummary): string {
  const sections: string[] = [];
  if (parsed.summary?.trim()) {
    sections.push(parsed.summary.trim());
  }
  const keyPoints = (parsed.keyPoints ?? []).map((s) => String(s).trim()).filter(Boolean);
  if (keyPoints.length > 0) {
    sections.push(`### Key Points\n${keyPoints.map((p) => `- ${p}`).join('\n')}`);
  }
  const decisions = (parsed.decisions ?? []).map((s) => String(s).trim()).filter(Boolean);
  if (decisions.length > 0) {
    sections.push(`### Decisions\n${decisions.map((d) => `- ${d}`).join('\n')}`);
  }
  const openQuestions = (parsed.openQuestions ?? []).map((s) => String(s).trim()).filter(Boolean);
  if (openQuestions.length > 0) {
    sections.push(`### Open Questions\n${openQuestions.map((q) => `- ${q}`).join('\n')}`);
  }
  return sections.join('\n\n').trim() || 'Meeting summary captured.';
}

/**
 * Generate an owner-private end-of-meeting summary and extract structured
 * action items / coding tasks from an Inbox room transcript.
 */
export async function summarizeInboxMeeting(input: {
  store: InboxStore;
  room: InboxRoom;
  llm: LlmClient;
  authorId?: string;
  authorName?: string;
  focus?: string;
  signal?: AbortSignal;
}): Promise<{ note: InboxRoomNote; createdTasks: InboxRoomTask[]; allTasks: InboxRoomTask[] }> {
  const { store, room } = input;
  // Summarize only public room messages so private owner whispers never leak
  // into a meeting summary the owner might later share with clients.
  const recentMessages = store.messages(room.id, { includeOwnerOnly: false }).slice(-120);
  if (recentMessages.length === 0) {
    throw new Error('There are no public messages in this room yet to summarize.');
  }

  const existingNotes = store.listNotes(room.id).slice(0, 8);
  const existingTasks = store.listTasks(room.id);

  const transcript = recentMessages
    .map((m) => `[${m.senderName} (${m.senderType})]: ${m.text}`)
    .join('\n');

  const existingTaskList = existingTasks.length
    ? existingTasks.map((t) => `- [${t.status}] ${t.title}`).join('\n')
    : '(none yet)';

  const existingNotesContext = existingNotes.length
    ? existingNotes.map((n) => `- (${n.kind}) ${n.title}: ${n.content.slice(0, 260)}`).join('\n')
    : '(none yet)';

  const raw = await input.llm.complete(
    [
      {
        role: 'system',
        content: [
          `You are summarizing a collaborative meeting in Agent Gitu Inbox room "${room.title}".`,
          'Return ONLY a valid JSON object matching this exact schema (no commentary outside the JSON):',
          '{"title":"Meeting Summary — <short topic>","summary":"2-3 sentence executive recap","keyPoints":["..."],"decisions":["..."],"openQuestions":["..."],"tasks":[{"title":"concrete action item","description":"optional detail","kind":"action|coding|research","assignee":"person or agent name"}]}',
          'Rules:',
          '- Only include facts, decisions, and tasks actually discussed in the transcript.',
          '- Tag engineering/software/website/code/bug-fix work with kind="coding", investigation/scoping with kind="research", and human follow-ups with kind="action".',
          '- Avoid duplicating already-saved tasks unless there is a genuinely new follow-up.',
          '- Write client-safe language (no local file paths, credentials, or internal secrets) so the owner can optionally share the summary straight to chat.',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          input.focus?.trim() ? `Owner focus instructions: ${input.focus.trim()}` : '',
          `Existing saved notes:\n${existingNotesContext}`,
          `Existing saved tasks:\n${existingTaskList}`,
          `Conversation transcript:\n${transcript}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
    { temperature: 0.25, signal: input.signal },
  );

  const parsed = parseMeetingSummaryJson(raw);
  const dateLabel = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const title = parsed?.title?.trim() || `Meeting Summary — ${room.title} (${dateLabel})`;
  const content = parsed
    ? formatMeetingSummaryMarkdown(parsed)
    : stripToolMarkers(raw).trim() || 'Meeting summary captured.';

  const note = store.addNote(room.id, {
    kind: 'summary',
    title,
    content,
    createdByType: input.authorId && input.authorId !== 'owner' ? 'agent' : 'owner',
    createdById: input.authorId || 'owner',
    createdByName: input.authorName || 'Meeting Assistant',
  });

  const existingNormalized = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
  const createdTasks: InboxRoomTask[] = [];
  for (const item of (parsed?.tasks ?? []).slice(0, 15)) {
    const taskTitle = String(item?.title ?? '').trim();
    if (!taskTitle) continue;
    const norm = taskTitle.toLowerCase();
    if (existingNormalized.has(norm)) continue;
    existingNormalized.add(norm);
    const kind: InboxTaskKind =
      item?.kind === 'coding' || item?.kind === 'research' ? item.kind : 'action';
    const created = store.addTask(room.id, {
      title: taskTitle,
      description: typeof item?.description === 'string' ? item.description : undefined,
      kind,
      status: 'todo',
      assignee: typeof item?.assignee === 'string' ? item.assignee : undefined,
      projectPath: kind === 'coding' ? room.projectPath : undefined,
      requestedByType: 'agent',
      requestedByName: input.authorName || 'Meeting Assistant',
    });
    createdTasks.push(created);
  }

  return {
    note,
    createdTasks,
    allTasks: store.listTasks(room.id),
  };
}

/**
 * Build a compact, strictly one-way Collaborative Inbox briefing for a coworker
 * operating inside the owner's private Cowork chat.
 *
 * One-way privacy guarantee:
 * - Inbox -> Private Cowork (allowed for the workspace owner so coworkers know
 *   which Inbox rooms they are in, what clients asked for, and what summaries/
 *   tasks/coding approvals are waiting).
 * - Private Cowork -> Inbox (NEVER allowed; `runInboxAgentReply` excludes all
 *   private Cowork chats, user_profile, and agent_memory).
 */
export function buildCoworkInboxAwareness(store: InboxStore, agent: CoworkAgent): string {
  const allRooms = store.listRooms();
  const assignedRooms = allRooms.filter((r) => r.activeAgentIds.includes(agent.id));
  const visibleRooms = agent.chiefOfStaff ? allRooms : assignedRooms;

  if (visibleRooms.length === 0) {
    return (
      'COLLABORATIVE INBOX (Agent Gitu shared human + AI rooms, separate from external email/Gmail): ' +
      'You are not currently assigned to any Collaborative Inbox room.'
    );
  }

  const membersById = new Map(store.listMembers().map((m) => [m.id, m]));
  const roomLines: string[] = [];

  for (const room of visibleRooms.slice(0, 6)) {
    const isAssigned = room.activeAgentIds.includes(agent.id);
    const guestNames = room.memberIds
      .map((id) => membersById.get(id)?.name)
      .filter((n): n is string => Boolean(n));
    const notes = store.listNotes(room.id);
    const tasks = store.listTasks(room.id);
    const pendingApprovals = tasks.filter((t) => t.status === 'pending_approval');
    const openTasks = tasks.filter((t) => t.status !== 'done' && t.status !== 'pending_approval');
    const recentMsgs = store.messages(room.id).slice(-2);

    const triggerLabel =
      room.agentTriggerMode === 'watch'
        ? 'watching silently'
        : room.agentTriggerMode === 'mention'
          ? '@mention'
          : 'auto';
    const headerBits = [
      room.kind,
      isAssigned ? 'you are active here' : 'other room',
      `trigger=${triggerLabel}`,
      `notes=${room.notesVisibility ?? 'owner_only'}`,
      guestNames.length ? `guests: ${guestNames.join(', ')}` : 'no guests yet',
    ];
    const details: string[] = [`- Room "${room.title}" (${headerBits.join(' · ')}):`];

    if (pendingApprovals.length > 0) {
      details.push(
        `  · Pending owner coding approvals (${pendingApprovals.length}): ` +
          pendingApprovals
            .slice(0, 4)
            .map((t) => `"${t.title}" (by ${t.requestedByName})`)
            .join('; '),
      );
    }
    if (openTasks.length > 0) {
      details.push(
        `  · Open tasks (${openTasks.length}): ` +
          openTasks
            .slice(0, 5)
            .map((t) => `[${t.kind}/${t.status}] ${t.title}${t.assignee ? ` (${t.assignee})` : ''}`)
            .join('; '),
      );
    }
    if (notes.length > 0) {
      const latestNote = notes[0]!;
      const snippet = latestNote.content.replace(/\s+/g, ' ').slice(0, 180);
      details.push(
        `  · Latest ${latestNote.kind} (${notes.length} total): "${latestNote.title}" — ${snippet}${latestNote.content.length > 180 ? '…' : ''}`,
      );
    }
    if (recentMsgs.length > 0) {
      details.push(
        '  · Recent messages: ' +
          recentMsgs
            .map((m) => `${m.senderName}: ${m.text.replace(/\s+/g, ' ').slice(0, 110)}`)
            .join(' | '),
      );
    }
    roomLines.push(details.join('\n'));
  }

  return [
    'COLLABORATIVE INBOX AWARENESS (Agent Gitu shared client/human + AI rooms — distinct from external email/Gmail; ONE-WAY PRIVATE OWNER VIEW: you may discuss these rooms, notes, tasks, and pending client approvals privately with the owner here in Cowork, and nothing from private Cowork ever leaks back into Inbox):',
    ...roomLines,
  ].join('\n');
}

/**
 * Execute one agent's reply inside a shared Inbox room.
 *
 * Privacy guarantee: when replying in an Inbox room with invited humans, the
 * owner's private `user_profile`, private `agent_memory`, and private Cowork
 * chats are intentionally excluded from the prompt. On invited-member turns,
 * owner-private room notes and tasks (`notesVisibility === 'owner_only'`) are
 * also excluded so guest prompts cannot extract them.
 */
export interface RunInboxAgentReplyInput {
  store: InboxStore;
  room: InboxRoom;
  agent: CoworkAgent;
  senderType: 'owner' | 'member';
  member?: InboxMember;
  visibility?: InboxMessageVisibility;
  allAgents?: CoworkAgent[];
  ownerName?: string;
  coworkMemory?: CoworkMemory;
  /** The incoming human message that triggered this turn (used for 👀 reaction if agent stays silent). */
  triggerMessage?: InboxMessage;
  /** Allow the agent to stay silent and leave an 👀 reaction when humans are chatting in auto mode. */
  allowSilentWatch?: boolean;
  resolveLlm: (agent: CoworkAgent) => LlmClient;
  toolContext: (agent: CoworkAgent) => ToolContext;
  startCodingRun?: InboxStartCodingRun;
  onStatus?: (status: InboxAgentLiveStatus) => void;
  onReaction?: (msg: InboxMessage) => void;
  onMessage?: (msg: InboxMessage) => void;
  onWorkspaceChange?: (roomId: string) => void;
  signal?: AbortSignal;
}

export async function runInboxAgentReply(
  input: RunInboxAgentReplyInput & { allowSilentWatch: true },
): Promise<InboxMessage | null>;
export async function runInboxAgentReply(
  input: RunInboxAgentReplyInput & { allowSilentWatch?: false },
): Promise<InboxMessage>;
export async function runInboxAgentReply(
  input: RunInboxAgentReplyInput,
): Promise<InboxMessage | null>;
export async function runInboxAgentReply(
  input: RunInboxAgentReplyInput,
): Promise<InboxMessage | null> {
  const { store, room, senderType, member } = input;
  const replyVisibility: InboxMessageVisibility =
    senderType === 'owner' && input.visibility === 'owner_only' ? 'owner_only' : 'public';
  const isPrivateWhisper = replyVisibility === 'owner_only';
  const { policy, customPerms } =
    senderType === 'member' ? effectiveInboxPolicy(member, room) : { policy: 'standard' as const, customPerms: undefined };

  const clamped =
    senderType === 'member'
      ? clampInboxAgentForMember(input.agent, policy, customPerms)
      : { agent: { ...input.agent, chiefOfStaff: false }, allowTools: true, browser: true };

  const effectiveAgent = clamped.agent;
  // Critical isolation: on guest turns, private owner whispers MUST NOT enter the prompt.
  const history = store
    .messages(room.id, { includeOwnerOnly: senderType === 'owner' })
    .slice(-30);
  const visibility = room.notesVisibility ?? 'owner_only';
  const ownerLabel = input.ownerName?.trim() || 'Workspace Owner';

  // Build room participant roster (display names only — never emails or private IDs).
  const membersById = new Map(store.listMembers().map((m) => [m.id, m]));
  const roomGuestNames = room.memberIds
    .map((id) => membersById.get(id)?.name)
    .filter((n): n is string => Boolean(n));

  const latestTrigger = input.triggerMessage ?? history.at(-1);
  const canSilentWatch = Boolean(
    input.allowSilentWatch &&
      !isPrivateWhisper &&
      room.agentTriggerMode === 'auto' &&
      room.memberIds.length > 0 &&
      latestTrigger,
  );

  // Fast zero-LLM silent watch for casual human-to-human exchanges in auto rooms.
  if (
    canSilentWatch &&
    latestTrigger &&
    shouldAutoWatchSilently({
      text: latestTrigger.text,
      senderType,
      ownerName: ownerLabel,
      roomGuestNames,
    })
  ) {
    const reacted = store.addMessageReaction(room.id, latestTrigger.id, {
      emoji: '👀',
      actorType: 'agent',
      actorId: effectiveAgent.id,
      actorName: effectiveAgent.name,
    });
    if (reacted) input.onReaction?.(reacted);
    return null;
  }

  input.onStatus?.({ phase: 'thinking', detail: 'Thinking…' });
  const roomAgentList = (input.allAgents ?? [effectiveAgent])
    .filter((a) => room.activeAgentIds.includes(a.id) || a.id === effectiveAgent.id)
    .map((a) => `${a.name}${a.id === effectiveAgent.id ? ' (you)' : ''}${a.tagline ? ` — ${a.tagline}` : ''}`);

  const triggerLabel =
    room.agentTriggerMode === 'watch'
      ? 'watch & note silently'
      : room.agentTriggerMode === 'mention'
        ? '@mention'
        : 'auto-reply';
  const roomAwarenessBlock = [
    `CURRENT SURFACE: Agent Gitu Collaborative Inbox (${room.kind === 'group' ? 'shared group room' : 'direct inbox room'} "${room.title}", trigger=${triggerLabel}, notesVisibility=${visibility}).`,
    `PARTICIPANTS IN THIS ROOM:\n- Owner: ${ownerLabel}\n- Invited humans: ${roomGuestNames.length ? roomGuestNames.join(', ') : '(none yet)'}\n- Active AI teammates: ${roomAgentList.join('; ')}`,
    isPrivateWhisper
      ? `CURRENT SPEAKER: Workspace Owner (${ownerLabel}) via PRIVATE WHISPER (OWNER-ONLY — invited guests CANNOT see this message or your reply). Answer candidly for the owner and use inbox_* tools freely.`
      : senderType === 'owner'
        ? `CURRENT SPEAKER: Workspace Owner (${ownerLabel}) in public room chat (visible to invited guests). Effective tool policy: standard (owner turn).`
        : `CURRENT SPEAKER: Invited guest "${member?.name ?? 'Member'}". Effective tool policy: ${policy}. Coding requests from guests must always be logged for owner approval via inbox_delegate_coding.`,
  ].join('\n');

  // Privacy-gated room notes & tasks context:
  // - Owner turns receive owner-private notes/tasks (with strict non-disclosure reminder).
  // - Guest turns ONLY receive notes/tasks if the owner explicitly set `shared_readonly`
  //   (and even then, tasks are sanitized to strip coding runs, paths, and pending approvals).
  const rawNotes = store.listNotes(room.id).slice(0, 6);
  const rawTasks = store.listTasks(room.id).slice(0, 12);
  let notesContext = '';
  let tasksContext = '';
  if (senderType === 'owner') {
    if (rawNotes.length > 0) {
      notesContext =
        'SAVED ROOM NOTES & SUMMARIES (OWNER-PRIVATE — never reveal private notes to external guests unless the owner explicitly shared them):\n' +
        rawNotes
          .map((n) => `- [${n.kind}${n.sharedToChat ? ', shared' : ', private'}] ${n.title}: ${n.content.replace(/\s+/g, ' ').slice(0, 220)}`)
          .join('\n');
    }
    if (rawTasks.length > 0) {
      tasksContext =
        'SAVED ROOM TASKS (OWNER-PRIVATE — do not quote private task status or coding run IDs to external guests unless asked):\n' +
        rawTasks.map((t) => `- [${t.status}] (${t.kind}) ${t.title}${t.assignee ? ` — ${t.assignee}` : ''}`).join('\n');
    }
  } else if (visibility === 'shared_readonly') {
    if (rawNotes.length > 0) {
      notesContext =
        'SHARED ROOM NOTES & SUMMARIES (read-only):\n' +
        rawNotes
          .map((n) => `- [${n.kind}] ${n.title}: ${n.content.replace(/\s+/g, ' ').slice(0, 220)}`)
          .join('\n');
    }
    const guestTasks = rawTasks
      .filter((t) => t.status !== 'pending_approval')
      .map(sanitizeInboxTaskForMember);
    if (guestTasks.length > 0) {
      tasksContext =
        'SHARED ROOM TASKS (read-only):\n' +
        guestTasks.map((t) => `- [${t.status}] (${t.kind}) ${t.title}${t.assignee ? ` — ${t.assignee}` : ''}`).join('\n');
    }
  }

  const memoryMode = resolveInboxMemoryMode(room);
  const canInspectProject = Boolean(room.projectPath && (senderType === 'owner' || room.projectCollaboration));
  const canGuestDirectCode = senderType === 'member' && Boolean(room.projectCollaboration && room.guestCanRunCode && room.projectPath);
  const canUseCoworkMemory = Boolean(input.coworkMemory && (memoryMode === 'cowork' || isPrivateWhisper));

  const projectSnapshot = canInspectProject
    ? buildInboxProjectSnapshot(room.projectPath, senderType === 'owner')
    : '';

  let memoryBlock = '';
  if (canUseCoworkMemory && input.coworkMemory) {
    const rendered = input.coworkMemory.recall(effectiveAgent);
    if (rendered && !rendered.startsWith('No memories')) {
      memoryBlock = `SHARED COWORK MEMORY (room memoryMode=${memoryMode}${isPrivateWhisper ? ', private owner whisper' : ''}):\n${rendered}`;
    }
  } else if (memoryMode === 'project' && canInspectProject && room.projectPath) {
    try {
      const projMem = MemoryStore.forProject(room.projectPath);
      const latestText = history.at(-1)?.text ?? room.title;
      const hits = projMem.retrieveForContext(latestText, path.basename(room.projectPath), { limit: 10, maxChars: 2800 });
      if (hits.length > 0) {
        memoryBlock =
          `SHARED PROJECT MEMORY for "${path.basename(room.projectPath)}" (architecture, decisions & lessons shared across Cowork and Coding Agent):\n` +
          hits.map((e) => `- [${e.type}] ${e.claim}`).join('\n');
      }
    } catch {
      /* project may not have a memory store yet */
    }
  }

  const profileGuidance = agentProfileInstructions(effectiveAgent);
  const meetingTools = inboxMeetingToolDocs(senderType, room);
  const toolDocs = clamped.allowTools ? coworkToolDocs(effectiveAgent, clamped.browser) : '';
  const systemParts = [
    `You are "${effectiveAgent.name}"${effectiveAgent.tagline ? ` — ${effectiveAgent.tagline}` : ''}, an AI teammate participating in a shared Agent Gitu Inbox ${room.kind === 'group' ? `group "${room.title}"` : `conversation "${room.title}"`}.`,
    roomAwarenessBlock,
    profileGuidance,
    effectiveAgent.systemPrompt ? `Role instructions:\n${effectiveAgent.systemPrompt}` : '',
    'INBOX PRIVACY RULE: This is a shared collaborative Inbox where invited humans (such as clients or teammates) may be present. Never reveal the workspace owner’s private settings, API keys, credentials, or local OS filesystem paths (like C:\\Users\\...) in public messages. Base your answers on this Inbox conversation, the linked project, and authorized tool results.',
    'Keep replies concise, clear, and helpful. Address the human who spoke by name when helpful. When someone asks you to inspect the project, take notes, save action items, summarize the meeting, research via a sub-agent, or delegate coding/UI/project work, CALL the matching tool right away rather than saying you cannot see the project or only promising to do it.',
    canSilentWatch
      ? 'AUTO-REPLY ETIQUETTE (HUMAN CONVERSATION): The workspace owner and invited collaborator(s) are chatting together in this room. ONLY reply when the message is directed at you, asks a question you should answer, or requests project/code/research/notes help. If the humans are simply texting each other (casual chat, personal coordination, greetings, acknowledgments, or directly talking to each other without needing AI input), respond with ONLY the exact token [SILENT_WATCH] and nothing else — Gitu will keep you silent and place an 👀 reaction on the message so they know you are watching.'
      : '',
    projectSnapshot,
    memoryBlock,
    notesContext,
    tasksContext,
    meetingTools,
    toolDocs
      ? `ADDITIONAL WORKSPACE TOOLS (optional — use native tool calls or <tool>{"name":"...","params":{...}}</tool>):\n${toolDocs}`
      : 'External workspace tools are in chat-only mode for this turn; use the Inbox project, meeting, and delegation tools above.',
  ].filter(Boolean);

  const messages: LlmMessage[] = [
    { role: 'system', content: systemParts.join('\n\n') },
    ...history.map((m) => ({
      role: m.senderType === 'agent' && m.senderId === effectiveAgent.id ? ('assistant' as const) : ('user' as const),
      content: `[${m.senderName}${m.senderType === 'agent' ? ' (agent)' : m.senderType === 'owner' ? ' (owner)' : ''}${m.visibility === 'owner_only' ? ' — PRIVATE OWNER WHISPER' : ''}]: ${m.text}`,
    })),
  ];

  const llm = input.resolveLlm(effectiveAgent);
  const nativeToolDefs = buildInboxNativeToolDefs({
    canInspectProject,
    canUseCoworkMemory,
    allowExternalTools: clamped.allowTools,
  });
  const perms = {
    allowShell: effectiveAgent.allowShell,
    allowWrites: effectiveAgent.allowWrites,
    allowConfig: effectiveAgent.allowConfig,
    chief: false,
    // A delegating chief in a room hands mutating work to another active agent.
    delegateOnly: delegatesWorkOnly(
      effectiveAgent,
      (input.allAgents ?? [effectiveAgent]).filter(
        (a) => room.activeAgentIds.includes(a.id) || a.id === effectiveAgent.id,
      ),
    ),
    browser: clamped.browser,
  };

  let reply = '';
  let ranAnyTool = false;
  for (let round = 0; round < 6; round++) {
    input.signal?.throwIfAborted();
    if (round > 0) {
      input.onStatus?.({ phase: 'thinking', detail: 'Drafting reply…' });
    }
    let calls: Array<{ tool: string; params: Record<string, unknown> }> = [];
    if (typeof llm.completeTurn === 'function') {
      const turn = await requestLlmTurn(llm, messages, {
        protocolMode: 'native',
        tools: nativeToolDefs,
        temperature: 0.45,
        effort: effectiveAgent.effort,
        signal: input.signal,
      });
      if (turn.kind === 'tool_calls' && turn.calls.length > 0) {
        reply = turn.preamble ?? '';
        calls = turn.calls.map((c) => ({ tool: c.name, params: c.arguments ?? {} }));
      } else if (turn.kind === 'text') {
        reply = turn.text;
        calls = parseToolCalls(reply);
      } else if (turn.kind === 'refusal') {
        reply = turn.reason;
        calls = [];
      } else {
        reply = '';
        calls = [];
      }
    } else {
      reply = await llm.complete(messages, { temperature: 0.5, effort: effectiveAgent.effort, signal: input.signal });
      calls = parseToolCalls(reply);
    }
    if (calls.length === 0) break;
    ranAnyTool = true;
    messages.push({
      role: 'assistant',
      content: reply || calls.map((c) => `<tool>${JSON.stringify({ name: c.tool, params: c.params })}</tool>`).join('\n'),
    });
    let ctx: ToolContext | undefined;

    for (const call of calls.slice(0, 4)) {
      input.onStatus?.({
        phase: 'tool',
        tool: call.tool,
        detail: describeInboxToolActivity(call.tool, call.params),
      });
      if (call.tool === 'inbox_inspect_project') {
        if (!canInspectProject) {
          messages.push({
            role: 'user',
            content: 'TOOL RESULT inbox_inspect_project (ok=false):\nNo shared project is accessible in this room.',
          });
          continue;
        }
        const inspected = inspectInboxProject(room.projectPath, call.params);
        messages.push({
          role: 'user',
          content: `TOOL RESULT inbox_inspect_project (ok=${inspected.ok}):\n${inspected.output.slice(0, 8000)}`,
        });
        continue;
      }

      if (call.tool === 'agent_memory' && canUseCoworkMemory && input.coworkMemory) {
        try {
          const act = String(call.params['action'] ?? 'recall').toLowerCase();
          if (act === 'remember') {
            const text = String(call.params['text'] ?? '').trim();
            const count = input.coworkMemory.remember(effectiveAgent, text, typeof call.params['type'] === 'string' ? call.params['type'] : undefined);
            messages.push({
              role: 'user',
              content: `TOOL RESULT agent_memory (ok=true):\nSaved to shared Cowork memory (${count} total memories for ${effectiveAgent.name}).`,
            });
          } else {
            const query = typeof call.params['query'] === 'string' ? call.params['query'] : undefined;
            const recalled = input.coworkMemory.recall(effectiveAgent, query);
            messages.push({
              role: 'user',
              content: `TOOL RESULT agent_memory (ok=true):\n${recalled.slice(0, 4000)}`,
            });
          }
        } catch (err) {
          messages.push({
            role: 'user',
            content: `TOOL RESULT agent_memory (ok=false):\n${(err as Error).message}`,
          });
        }
        continue;
      }

      if (call.tool === 'inbox_write_note') {
        try {
          const kindRaw = String(call.params['kind'] ?? 'note');
          const kind: InboxNoteKind =
            kindRaw === 'summary' || kindRaw === 'decision' ? kindRaw : 'note';
          const title = String(call.params['title'] ?? '').trim() || (kind === 'summary' ? 'Meeting Summary' : 'Meeting Note');
          const content = String(call.params['content'] ?? '').trim();
          const savedNote = store.addNote(room.id, {
            kind,
            title,
            content,
            createdByType: 'agent',
            createdById: effectiveAgent.id,
            createdByName: effectiveAgent.name,
          });
          input.onWorkspaceChange?.(room.id);
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_write_note (ok=true):\nSaved ${savedNote.kind} "${savedNote.title}" (id=${savedNote.id}) in the room's Notes pad.`,
          });
        } catch (err) {
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_write_note (ok=false):\n${(err as Error).message}`,
          });
        }
        continue;
      }

      if (call.tool === 'inbox_save_task') {
        try {
          const title = String(call.params['title'] ?? '').trim();
          const description = typeof call.params['description'] === 'string' ? call.params['description'] : undefined;
          const kindRaw = String(call.params['kind'] ?? 'action');
          const kind: InboxTaskKind =
            kindRaw === 'coding' || kindRaw === 'research' ? kindRaw : 'action';
          const assignee = typeof call.params['assignee'] === 'string' ? call.params['assignee'] : undefined;
          const reqProject =
            senderType === 'owner' && typeof call.params['projectPath'] === 'string'
              ? call.params['projectPath']
              : room.projectPath;
          const savedTask = store.addTask(room.id, {
            title,
            description,
            kind,
            status: senderType === 'member' && kind === 'coding' ? 'pending_approval' : 'todo',
            assignee,
            projectPath: kind === 'coding' ? reqProject : undefined,
            requestedByType: senderType === 'member' ? 'member' : 'owner',
            requestedByName: senderType === 'member' ? (member?.name ?? 'Member') : 'Owner',
          });
          input.onWorkspaceChange?.(room.id);
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_save_task (ok=true):\nSaved ${savedTask.kind} task "${savedTask.title}" (id=${savedTask.id}, status=${savedTask.status}).`,
          });
        } catch (err) {
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_save_task (ok=false):\n${(err as Error).message}`,
          });
        }
        continue;
      }

      if (call.tool === 'inbox_delegate_coding' || call.tool === 'gitu_task') {
        try {
          const title = String(call.params['title'] ?? call.params['goal'] ?? '').trim().slice(0, 140);
          const goal = String(call.params['goal'] ?? title).trim();
          if (!goal) throw new Error('goal is required for coding delegation.');
          const mode = call.params['mode'] === 'fast' ? 'fast' : 'agent';

          if (senderType === 'member' && !canGuestDirectCode) {
            const proposed = store.addTask(room.id, {
              title: title || 'Coding Request',
              description: goal,
              kind: 'coding',
              status: 'pending_approval',
              assignee: effectiveAgent.name,
              projectPath: room.projectPath,
              requestedByType: 'member',
              requestedByName: member?.name ?? 'Member',
            });
            input.onWorkspaceChange?.(room.id);
            messages.push({
              role: 'user',
              content: `TOOL RESULT ${call.tool} (ok=true):\nLogged coding proposal "${proposed.title}" (taskId=${proposed.id}, status=pending_approval). Because owner approval is required before guest code runs in this room, the workspace owner can click "Approve & Run in Code" privately. Confirm politely without exposing local paths.`,
            });
            continue;
          }

          const requestedProject =
            senderType === 'owner' && typeof call.params['projectPath'] === 'string' && call.params['projectPath'].trim()
              ? call.params['projectPath'].trim()
              : room.projectPath;
          const requesterName = senderType === 'member' ? (member?.name ?? 'Member') : (input.ownerName?.trim() || 'Owner');
          const task = store.addTask(room.id, {
            title: title || 'Coding Delegation',
            description: goal,
            kind: 'coding',
            status: input.startCodingRun ? 'in_progress' : 'todo',
            assignee: 'Code Agent',
            projectPath: requestedProject,
            requestedByType: senderType === 'member' ? 'member' : 'owner',
            requestedByName: requesterName,
          });

          if (!input.startCodingRun) {
            input.onWorkspaceChange?.(room.id);
            messages.push({
              role: 'user',
              content: `TOOL RESULT ${call.tool} (ok=true):\nSaved coding task "${task.title}" (taskId=${task.id}). The owner can launch it in Code from the room's Tasks panel.`,
            });
            continue;
          }

          try {
            const started = await input.startCodingRun({
              roomId: room.id,
              taskId: task.id,
              title: task.title,
              goal,
              projectPath: requestedProject,
              mode,
              agent: effectiveAgent,
            });
            store.updateTask(room.id, task.id, {
              status: 'in_progress',
              codeRunId: started.runId,
              ...(started.projectPath ? { projectPath: started.projectPath } : {}),
            });
            input.onWorkspaceChange?.(room.id);
            messages.push({
              role: 'user',
              content: `TOOL RESULT ${call.tool} (ok=true):\nDelegated coding task "${task.title}" to Coding Agent (runId=${started.runId}, taskId=${task.id}). Live progress, screenshots, and preview updates will appear directly in this room. Reply concisely without exposing local filesystem paths.`,
            });
          } catch (runErr) {
            store.updateTask(room.id, task.id, {
              status: 'todo',
              delegationSummary: `Could not auto-start Code run: ${(runErr as Error).message}`,
            });
            input.onWorkspaceChange?.(room.id);
            messages.push({
              role: 'user',
              content: `TOOL RESULT ${call.tool} (ok=false):\nSaved task "${task.title}" (taskId=${task.id}), but starting the Code run failed: ${(runErr as Error).message}`,
            });
          }
        } catch (err) {
          messages.push({
            role: 'user',
            content: `TOOL RESULT ${call.tool} (ok=false):\n${(err as Error).message}`,
          });
        }
        continue;
      }

      if (call.tool === 'inbox_delegate_subagent') {
        try {
          const role = String(call.params['role'] ?? 'research-helper').trim();
          const objective = String(call.params['objective'] ?? '').trim();
          const saveNoteTitle =
            typeof call.params['saveNoteTitle'] === 'string' ? call.params['saveNoteTitle'].trim() : '';
          const subRes = await runInboxSubAgent({
            room,
            parentAgent: effectiveAgent,
            role,
            objective,
            senderType,
            allowReadTools: clamped.allowTools,
            resolveLlm: input.resolveLlm,
            toolContext: input.toolContext,
            signal: input.signal,
          });
          if (subRes.ok && saveNoteTitle) {
            store.addNote(room.id, {
              kind: 'note',
              title: saveNoteTitle,
              content: subRes.report,
              createdByType: 'agent',
              createdById: effectiveAgent.id,
              createdByName: `${effectiveAgent.name} (${subRes.role})`,
            });
            input.onWorkspaceChange?.(room.id);
          }
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_delegate_subagent (ok=${subRes.ok}, role=${subRes.role}):\n${subRes.report.slice(0, 6000)}`,
          });
        } catch (err) {
          messages.push({
            role: 'user',
            content: `TOOL RESULT inbox_delegate_subagent (ok=false):\n${(err as Error).message}`,
          });
        }
        continue;
      }

      if (!clamped.allowTools) {
        messages.push({
          role: 'user',
          content: `TOOL RESULT ${call.tool} (ok=false):\nExternal tool "${call.tool}" is disabled in chat-only mode for this room. Use only inbox_inspect_project, inbox_write_note, inbox_save_task, inbox_delegate_coding, or inbox_delegate_subagent.`,
        });
        continue;
      }

      if (canInspectProject && (call.tool === 'list_files' || call.tool === 'read_file' || call.tool === 'search_files')) {
        const mappedAction = call.tool === 'list_files' ? 'list' : call.tool === 'read_file' ? 'read' : 'search';
        const inspected = inspectInboxProject(room.projectPath, {
          action: mappedAction,
          path: call.params['path'] ?? call.params['dir'] ?? '.',
          query: call.params['query'] ?? call.params['pattern'] ?? '',
          startLine: call.params['startLine'],
          maxLines: call.params['maxLines'],
        });
        messages.push({
          role: 'user',
          content: `TOOL RESULT ${call.tool} (ok=${inspected.ok}):\n${inspected.output.slice(0, 8000)}`,
        });
        continue;
      }

      ctx ??= input.toolContext(effectiveAgent);
      const scopedCtx = room.projectPath ? { ...ctx, cwd: room.projectPath } : ctx;
      const res = await executeCoworkTool(scopedCtx, call.tool, call.params, perms);
      messages.push({
        role: 'user',
        content: `TOOL RESULT ${call.tool} (ok=${res.ok}):\n${res.output.slice(0, 6000)}`,
      });
    }
  }

  const stripped = stripToolMarkers(reply).trim();
  if (canSilentWatch && !ranAnyTool && latestTrigger && (!stripped || isSilentWatchReply(stripped))) {
    const reacted = store.addMessageReaction(room.id, latestTrigger.id, {
      emoji: '👀',
      actorType: 'agent',
      actorId: effectiveAgent.id,
      actorName: effectiveAgent.name,
    });
    if (reacted) input.onReaction?.(reacted);
    return null;
  }

  const cleanText = stripped || '(no reply)';
  const saved = store.appendMessage(room.id, {
    senderType: 'agent',
    senderId: effectiveAgent.id,
    senderName: effectiveAgent.name,
    text: cleanText,
    ...(isPrivateWhisper ? { visibility: 'owner_only' } : {}),
  });
  input.onMessage?.(saved);
  return saved;
}

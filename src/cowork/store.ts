import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sanitizeBrowserAuth, type BrowserAuthCard } from './browser-auth.js';
import { sanitizeWidgetApp, widgetState } from './widget-app.js';
import { ensureGituHome } from '../workspace/home.js';
import { roleAppSuggestions, type AppSuggestion } from './app-recommendations.js';
import { buildAgentWelcomeSpec, isAgentWelcomeTitle } from './agent-welcome.js';
import { sanitizeAgentProfile, type AgentProfileSettings } from './profile-config.js';
import { requiresMessageReview } from '../connections/provider.js';
import { normalizeConnectionAuth, type ConnectionAuth } from '../connections/connections.js';
import {
  defaultEveryForRecurrence,
  sanitizeCalendarFields,
  type CalendarScheduleFields,
} from '../cron/calendar-schedule.js';
import { DEFAULT_SPACE_ID, SpaceRegistry, spaceDocumentPath, type CoworkSpace } from './spaces.js';
import { sanitizeLearnedItems, type LearnedItem } from '../learning/reflection.js';

/** Foreign (Windows) absolute paths stay intact when this server runs on another OS. */
function isForeignTaggedPath(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(value);
}
function normalizeTaggedFolderPath(value: string): string {
  const trimmed = value.trim();
  if (isForeignTaggedPath(trimmed)) return trimmed.replace(/[\\/]+$/, '') || trimmed;
  return path.resolve(trimmed);
}
function taggedFolderKey(value: string): string {
  return normalizeTaggedFolderPath(String(value ?? '')).replace(/\\/g, '/').toLowerCase();
}
function taggedFolderLabel(value: string): string {
  const segments = value.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] || value;
}

/**
 * Cowork mode: a small team of named agent profiles the user chats with
 * directly (DMs) and assemblies into group chats. Everything persists in one
 * JSON document under the Agent Gitu home so a desktop restart keeps the
 * whole team, every transcript, and gateway settings.
 */

/** Saved plush character choice, retaining legacy avatar styles on disk. */
export interface CoworkAvatar {
  /** Hex accent color, also used to match legacy avatars to a character. */
  color: string;
  /** Character style rendered consistently throughout the UI. */
  shape: 'orb' | 'cube' | 'home-blob' | 'diamond' | 'pyramid' | 'dot-orb' | 'dot-block' | 'dot-tip' | 'dot-hexa' | 'dot-nova' | 'dot-dia' | 'dot-penta' | 'dot-luna' | 'dot-plus' | 'dot-pill';
  /** Optional user-uploaded portrait URL served by Gitu (e.g. /api/cowork/agents/<id>/avatar?v=<ts>). */
  imageUrl?: string;
}

export interface CoworkAgent extends AgentProfileSettings {
  id: string;
  name: string;
  /** Saved character and accent color. */
  avatar: CoworkAvatar;
  /** One-line title shown under the name (e.g. "Backend engineer"). */
  tagline: string;
  /** Personality + operating instructions injected as the system prompt. */
  systemPrompt: string;
  provider?: string;
  model?: string;
  effort?: 'low' | 'medium' | 'high' | 'max';
  /** Global skill names this agent is allowed to activate. */
  skills: string[];
  /** Allow `run_command`. Off by default — chat agents start read-only. */
  allowShell: boolean;
  /** Allow write_file / apply_edit inside the cowork workspace. */
  allowWrites: boolean;
  /** Allow self-serve tooling: add MCP servers, create/update skills, manage
   *  connections, create projects. Off by default. */
  allowConfig: boolean;
  /** Route file, shell and browser tools directly to the shared user workspace. */
  useHostComputer: boolean;
  /** Saved, host-key-pinned SSH server for a remote private desktop. */
  cloudConnectionId?: string;
  /** Allow this agent to switch between available computers during a task (default true when omitted). */
  allowComputerSwitch?: boolean;
  /** Default chief-of-staff suggestion when assembling new groups. */
  chiefOfStaff: boolean;
  /** Delegating chief: route work to capable teammates instead of doing it.
   *  Optional so existing profiles and fixtures stay valid; saveAgent always
   *  persists an explicit boolean. */
  delegateOnly?: boolean;
  createdAt: string;
}

/**
 * Whether a turn must refuse mutating work and route it to a teammate.
 *
 * Active while another team member can do that work, or while the chief can
 * grant the missing write capability itself: `team_manage configure` is capped
 * at the chief's own grants, so a chief holding writes can equip a read-only
 * teammate instead of silently taking the work back. With neither route the
 * role would deadlock, so the gate stays open.
 */
export function delegatesWorkOnly(
  agent: Pick<CoworkAgent, 'id' | 'allowWrites' | 'chiefOfStaff' | 'delegateOnly'>,
  members: Pick<CoworkAgent, 'id' | 'allowWrites'>[],
): boolean {
  if (!agent.delegateOnly) return false;
  const canGrantWrites = Boolean(agent.chiefOfStaff && agent.allowWrites);
  return members.some(
    (member) => member.id !== agent.id && (member.allowWrites || canGrantWrites),
  );
}

/** Delivery state of one logical message. */
export type CoworkMessageStatus = 'sending' | 'sent' | 'failed' | 'retrying';

export interface CoworkMessage {
  /** Stable conversation scope, supplied by the store. */
  conversationId: string;
  /** Monotonic per-conversation append sequence; edits keep this position. */
  seq: number;
  id: string;
  role: 'user' | 'agent' | 'system';
  agentId?: string;
  agentName?: string;
  /** Host-attributed mission session/outcome; ordinary chat cannot supply this provenance. */
  missionId?: string;
  text: string;
  /** Voice-originated messages stay in the conversation context but not the normal chat transcript. */
  via: 'web' | 'telegram' | 'discord' | 'schedule' | 'agent' | 'voice';
  /** Explicit composer mode; never inferred from widget or webpage content. */
  widgetRequest?: { mode: 'create' | 'edit' | 'action'; widgetId?: string; action?: string; input?: Record<string, unknown> };
  /** Telegram author name / schedule label, for display. */
  from?: string;
  /** Tool calls the agent made while composing this message. */
  tools?: { name: string; ok: boolean }[];
  /** Durable skills or patterns learned/created during or after this turn. */
  learned?: LearnedItem[];
  /** Durable public outcome at a continuation checkpoint. */
  checkpoint?: { number: number; accomplished: string; issues?: string; next: string };
  /** Finished voice call, rendered as an expandable phone-call transcript card. */
  voiceCall?: { durationSec: number; transcript: { role: 'user' | 'agent'; text: string }[] };
  /** Files attached by the user or explicitly presented by an agent. */
  artifactIds?: string[];
  /** Thread this message belongs to; absent means the Main thread. */
  threadId?: string;
  ts: string;
  /**
   * Stable logical identity. An edit produces the SAME message with
   * `revision + 1`; a retry/resend produces the SAME message with
   * `attempt + 1`. Neither ever inserts a second message.
   */
  revision: number;
  attempt: number;
  /** Delivery state of this logical message. */
  status: CoworkMessageStatus;
  /** Prior messages this message cites — a structured edge, never pasted text. */
  referencedMessageIds?: string[];
  /** Agents explicitly addressed by this message (@mention). */
  mentionedAgentIds?: string[];
  /** User-selected delivery path, shared by text and voice. */
  delivery?: 'queue' | 'steer' | 'question';
  /** Per-conversation change sequence: appends and every mutation bump it, so
   *  a live client can update rows in place instead of refetching them. */
  changeSeq: number;
}

/** Append input. Counters are accepted for compatibility but never trusted. */
export type CoworkMessageInput = Omit<CoworkMessage, 'conversationId' | 'seq' | 'id' | 'ts' | 'revision' | 'attempt' | 'status' | 'changeSeq'> & {
  id?: string;
  ts?: string;
  revision?: number;
  attempt?: number;
  status?: CoworkMessageStatus;
};

/** A deleted message and the change cursor at deletion time. Live clients use
 *  it to drop exactly those rows without refetching the whole transcript. */
export interface CoworkMessageTombstone {
  id: string;
  changeSeq: number;
  threadId?: string;
}

export interface CoworkTelegramConfig {
  enabled: boolean;
  /** Bot token from BotFather. Local-only file, never sent anywhere else. */
  token?: string;
  chatId?: string;
  chatTitle?: string;
  /** Durable getUpdates cursor so a restart neither replays nor drops queued messages. */
  offset?: number;
}

/** Second channel (Discord): a bot token plus the one channel it serves. */
export interface CoworkDiscordConfig {
  enabled: boolean;
  /** Bot token from the Discord developer portal. Local-only, like Telegram's. */
  token?: string;
  channelId?: string;
  channelName?: string;
}

export interface CoworkSchedule extends CalendarScheduleFields {
  every: string;
  goal: string;
  enabled: boolean;
  lastRunAt?: string;
  createdAt?: string;
}

/** A folder the user or a teammate tagged for this conversation. Tagged
 *  folders become part of the shared working context: host-mode tools may
 *  read/write inside them, and the prompt lists them for every teammate. */
export interface CoworkFolderTag {
  id: string;
  /** Absolute folder path on the user's computer. */
  path: string;
  /** Short display name (defaults to the basename). */
  label: string;
  /** Teammate that tagged it; empty when the user tagged it. */
  agentId?: string;
  createdAt: string;
}

/** A topic-scoped thread inside a conversation. Messages without a threadId
 *  belong to the implicit "Main" thread. */
export interface CoworkThread {
  id: string;
  title: string;
  /** Optional goal/briefing that steers this thread. */
  topic?: string;
  createdByAgentId?: string;
  createdAt: string;
}

/** A persisted agent-authored card in the cowork panel and mobile widget tray. */
export type CoworkWidgetKind = 'stats' | 'list' | 'progress' | 'links' | 'text' | 'rich' | 'app';

export const COWORK_WIDGET_KINDS: readonly CoworkWidgetKind[] = ['stats', 'list', 'progress', 'links', 'text', 'rich', 'app'];

export interface CoworkWidget {
  id: string;
  conversationId: string;
  title: string;
  icon?: string;
  kind: CoworkWidgetKind;
  /** App HTML runs only in an opaque-origin sandbox, never in the host DOM. */
  data: Record<string, unknown>;
  shared?: boolean;
  order?: number;
  archivedAt?: string;
  stateRevision?: number;
  createdByAgentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoworkConversation {
  id: string;
  kind: 'dm' | 'group';
  title: string;
  memberIds: string[];
  /** Chief of staff for group chats: coordinates who answers. */
  chiefId?: string;
  telegram?: CoworkTelegramConfig;
  /** Second channel: a Discord bot + the one channel it serves. */
  discord?: CoworkDiscordConfig;
  schedule?: CoworkSchedule;
  /** Folders tagged for this conversation (user or teammate). */
  folders?: CoworkFolderTag[];
  /** Topic threads; messages without a threadId live in the Main thread. */
  threads?: CoworkThread[];
  /** Topic selected by the team coordinator; revision lets clients follow a new topic once. */
  activeThreadId?: string;
  threadActivationSeq?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CoworkUserProfile {
  name?: string;
  /** Free-form context the user wants every teammate to know. */
  about?: string;
  /** Working preferences (tone, hours, tools to prefer, etc.). */
  preferences?: string;
}

/** A long-running autonomous job: an agent keeps working toward a goal in
 *  bounded work sessions until its criteria are met, it gets blocked, or the
 *  turn budget runs out. Progress is posted into the conversation. */
export interface CoworkMission {
  id: string;
  conversationId: string;
  agentId: string;
  goal: string;
  criteria: string[];
  criteriaMet?: boolean[];
  status: 'running' | 'paused' | 'done' | 'blocked' | 'failed' | 'cancelled';
  progress: string;
  result?: string;
  blockers?: string;
  /** User guidance collected while blocked (fed into the next session). */
  guidance: string[];
  turns: number;
  maxTurns: number;
  /**
   * The mission's spend envelope.
   *
   * `maxTurns` above counts work sessions; this bounds what the mission may
   * *cost* — the mission agent's own model calls and every `gitu_task` it
   * delegates draw from one allocation. Structurally a `RunBudget` (cost plus
   * recovery reserve); stated inline so the store stays self-contained.
   */
  budget?: { maxCostUsd: number; reserveUsd?: number };
  /**
   * Set when the mission stopped because its envelope ran out, so a host can
   * offer to raise it and the mission can be resumed rather than restarted.
   * Unlike being blocked on input, this is the one stop that more money fixes.
   */
  stoppedForBudget?: boolean;
  nextWakeAt?: string;
  createdAt: string;
  finishedAt?: string;
}

/**
 * A sub-agent's permission snapshot, restated structurally from
 * `CoworkToolPerms` (tools.ts) so this module never imports its consumers —
 * and with `chief` deliberately absent, so no sub-agent can ever hold
 * teammate-management authority, however its parent is configured.
 */
export interface SubAgentPermissions {
  allowShell: boolean;
  allowWrites: boolean;
  allowConfig: boolean;
  browser: boolean;
}

export type SubAgentStatus = 'starting' | 'running' | 'blocked' | 'completed' | 'failed' | 'terminated' | 'orphaned';

/** One piece of evidence a sub-agent recorded: a real tool execution, host-captured. */
export interface SubAgentEvidenceDetail {
  id: string;
  tool: string;
  /** For command-shaped evidence, the command that ran. */
  command?: string;
  kind: 'tool_result' | 'command';
  passed: boolean;
  outputExcerpt: string;
}

/**
 * The evidence report a sub-agent's run hands back to its parent.
 *
 * Built by the HOST from the child's actual tool trail — never authored by the
 * model — and attributed to its exact slot in the tree, so a report cannot be
 * replayed into a different parent or depth, and a child cannot mark its own
 * work verified: the parent's gate revalidates it independently.
 */
export interface SubAgentEvidenceReport {
  instanceId: string;
  parentAgentId: string;
  depth: number;
  role: string;
  /** The child's own words, kept for the parent to judge. */
  reportSummary: string;
  evidence: SubAgentEvidenceDetail[];
}

/**
 * A temporary, mission-scoped worker a cowork agent spawned.
 *
 * This is deliberately NOT a `CoworkAgent`: a profile is a durable employee
 * the user configures, while an instance is a disposable worker process —
 * created by the host at spawn time, terminated when it reports, and swept to
 * `orphaned` when a restart finds it without a live runtime. Everything
 * authority-shaped on it (depth, budget, permissions) is host-assigned; the
 * record exists so the audit trail can always answer "why does this agent
 * exist?" after the process that ran it is gone.
 */
export interface SubAgentInstance {
  id: string;
  conversationId: string;
  /** Host-bound chat thread; absent for the main conversation. */
  threadId?: string;
  /** The mission this worker belongs to, when it is mission work. */
  missionId?: string;
  /** Whoever spawned it: a durable agent id, or a parent instance id. */
  parentAgentId: string;
  /** The durable agent at the root of this tree (depth 1). */
  rootAgentId: string;
  /** The spawn provenance: who asked, why, and which request it was. */
  spawnedBy: { agentId: string; reason: string; requestId?: string };
  /** Host-assigned: chief 0, durable cowork agent 1, its sub-agent 2. */
  depth: number;
  maxDepth: number;
  /**
   * The envelope the host granted after clamping — what the child sees. Like
   * the mission budget it is stated inline so the store stays self-contained;
   * the live account tree (`src/coding/budget.ts`) is process-local.
   */
  grantedBudget?: { maxCostUsd?: number; maxTurns?: number; reserveUsd?: number };
  /** Spend snapshot, written when the instance reaches a terminal status. */
  spend?: { costUsd?: number; turns?: number; subagents?: number };
  permissions: SubAgentPermissions;
  skills: string[];
  role: string;
  objective: string;
  /** True when launched detached in the background so the parent turn stays free. */
  background?: boolean;
  /** Optional provider/model/effort chosen for this sub-agent (falls back to parent). */
  provider?: string;
  model?: string;
  effort?: CoworkAgent['effort'];
  maxRuntimeMinutes?: number;
  status: SubAgentStatus;
  /** Why it is blocked, failed, terminated or orphaned, when it is. */
  statusReason?: string;
  /** The parent's-facing result, written on completion. */
  resultSummary?: string;
  /** The evidence report the gate validated, persisted for the audit trail. */
  evidence?: SubAgentEvidenceReport;
  createdAt: string;
  startedAt?: string;
  /** Public runtime milestones, never provider reasoning or tool parameters. */
  activity?: SubAgentActivity;
  finishedAt?: string;
}

export interface SubAgentActivity {
  phase: 'working' | 'reasoning' | 'tool' | 'waiting';
  current: string;
  contextTokens?: number;
  entries: { seq: number; at: string; text: string }[];
}

/** An agent's own reminder: wake me up at <dueAt> to do <note>. */
export interface CoworkFollowUp {
  id: string;
  conversationId: string;
  agentId: string;
  note: string;
  dueAt: string;
  createdAt: string;
}

/** Agent-to-agent mail: delivered when the recipient next wakes up. */
export interface CoworkInboxMessage {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  conversationId: string;
  text: string;
  createdAt: string;
  deliveredAt?: string;
}

export interface CoworkArtifact {
  id: string;
  conversationId: string;
  /** Empty for files received directly from the user or Telegram. */
  agentId?: string;
  name: string;
  mime: string;
  size: number;
  /** Generated server-owned name below Cowork/artifacts/<conversation>. */
  storageName: string;
  createdAt: string;
}

export interface CoworkTodo {
  id: string;
  conversationId: string;
  agentId: string;
  text: string;
  status: 'pending' | 'in_progress' | 'done' | 'blocked' | 'cancelled';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Metadata for a credential request: everything the secure form needs to save
 * a connection — and nothing more. The secret itself is NEVER stored on the
 * request; it goes straight from the form to the local connection store.
 */
export interface CoworkRequestCredential {
  /** Provider slug the credential is for (e.g. "github"). */
  providerHint: string;
  label?: string;
  baseUrl?: string;
  validationPath?: string;
  documentationUrl?: string;
  auth?: ConnectionAuth;
  /** Existing saved connection to re-authorize instead of creating a new one. */
  connectionId?: string;
}

export interface CoworkAppAction {
  service: string;
  accountId: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface CoworkAppPermission {
  id: string;
  agentId: string;
  service: string;
  accountId: string;
  tool: string;
  createdAt: string;
}

export interface CoworkAppConnection {
  agentId: string;
  service: string;
  accountId: string;
  createdAt: string;
}

function sanitizeAppAction(value: unknown): CoworkAppAction | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const action = value as Partial<CoworkAppAction>;
  if (typeof action.service !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/i.test(action.service) || typeof action.tool !== 'string' || !/^[\w-]{1,180}$/.test(action.tool) || typeof action.accountId !== 'string' || !action.accountId || action.accountId.length > 512 || !action.args || typeof action.args !== 'object' || Array.isArray(action.args)) return undefined;
  const text = JSON.stringify({ service: action.service, accountId: action.accountId, tool: action.tool, args: action.args });
  return text.length <= 262144 ? JSON.parse(text) as CoworkAppAction : undefined;
}

/** Also understands saved cards created before structured action metadata. */
export function coworkRequestAppAction(request: CoworkRequest): CoworkAppAction | undefined {
  if (request.kind !== 'recommendation') return undefined;
  try {
    if (request.appAction !== undefined) return sanitizeAppAction(request.appAction);
    const heading = /^Review this ([\w-]+) action:\r?\n/.exec(request.detail);
    if (!heading) return undefined;
    const action = sanitizeAppAction(JSON.parse(request.detail.slice(heading[0].length).split(/\r?\n/)[0]!));
    return action && action.service === heading[1] && request.title === `Run ${action.tool}` ? action : undefined;
  } catch { return undefined; }
}

export type CoworkPermissionKind =
  | 'shell'
  | 'writes'
  | 'config'
  | 'host'
  | 'local_computer'
  | 'local_screen'
  | 'local_writes'
  | 'local_commands'
  | 'local_files'
  | 'computer_switch';

export interface CoworkLocalAccessMeta {
  scope: 'host_desktop' | 'local_pc' | 'agent_host';
  peerId?: string;
  deviceName?: string;
  folderPath?: string;
  needsPairing?: boolean;
}

function sanitizeLocalAccessMeta(value: unknown): CoworkLocalAccessMeta | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const src = value as Record<string, unknown>;
  const scope = src['scope'] === 'host_desktop' || src['scope'] === 'local_pc' || src['scope'] === 'agent_host'
    ? src['scope']
    : undefined;
  if (!scope) return undefined;
  const cleanStr = (raw: unknown, max = 512): string | undefined => {
    if (typeof raw !== 'string') return undefined;
    const t = raw.replace(/[\r\n\0]/g, ' ').trim();
    return t ? t.slice(0, max) : undefined;
  };
  const peerId = cleanStr(src['peerId'], 120);
  const deviceName = cleanStr(src['deviceName'], 120);
  const folderPath = cleanStr(src['folderPath'], 1024);
  return {
    scope,
    ...(peerId ? { peerId } : {}),
    ...(deviceName ? { deviceName } : {}),
    ...(folderPath ? { folderPath } : {}),
    ...(src['needsPairing'] === true ? { needsPairing: true } : {}),
  };
}

export interface CoworkRequest {
  id: string;
  conversationId: string;
  agentId: string;
  kind: 'permission' | 'question' | 'recommendation' | 'credential' | 'browser-auth';
  browserAuth?: BrowserAuthCard;
  title: string;
  detail: string;
  /** Full review payload, separate from the bounded description. */
  appAction?: CoworkAppAction;
  /** Authenticated user edits; the original proposal remains bound to its approval. */
  reviewedAction?: CoworkAppAction;
  /** Optional app suggestion, not a blocking question or an execution grant. */
  appConnection?: AppSuggestion;
  options: string[];
  /** The suggested answer the agent recommends; always one of `options`. */
  recommended?: string;
  /** Permission requests enable an agent capability, local computer control, or Local PC access. */
  permission?: CoworkPermissionKind;
  /** Structured metadata for local computer / Local PC permission cards. */
  localAccess?: CoworkLocalAccessMeta;
  /** Credential requests carry connection metadata only — never the secret. */
  credential?: CoworkRequestCredential;
  /** A desktop handoff opens the requesting teammate's computer in the UI. */
  desktopHandoff?: boolean;
  /** Present when this card stands for a Coding runtime gate (approval, plan review, or questions). */
  delegatedGate?: 'approval' | 'plan_review' | 'questions';
  status: 'open' | 'approved' | 'denied' | 'answered' | 'accepted' | 'dismissed' | 'provided';
  response?: string;
  /** Who settled the request (defaults to the human user when omitted). */
  resolvedBy?: 'user' | 'chief';
  /** Display label for automated attribution (e.g. "Chief of Staff" or agent name). */
  resolvedByLabel?: string;
  telegramNotifiedAt?: string;
  /** Same marker as telegramNotifiedAt, for the Discord channel. */
  discordNotifiedAt?: string;
  createdAt: string;
  resolvedAt?: string;
  /** Removed from chat by the owner; keep the decision for audit/history. */
  hiddenAt?: string;
}

/**
 * A spend envelope as it survives a restart: the grant, and what it has spent.
 *
 * Spend is the reason this is durable at all — a ceiling that resets when the
 * process restarts is not a ceiling, it is a suggestion, and unattended work is
 * exactly what keeps running across restarts.
 */
export interface CoworkBudgetRecord {
  budget: { maxCostUsd?: number; maxTurns?: number; maxSubagents?: number; reserveUsd?: number };
  spend: { costUsd: number; turns: number; subagents: number };
}

/** Envelopes by scope: a conversation's pool, and each mission's allocation. */
export interface CoworkBudgetData {
  pools: Record<string, CoworkBudgetRecord>;
  missions: Record<string, CoworkBudgetRecord>;
}

export interface AppReviewState {
  checkedAt: string;
  findings: {key:string;fingerprint:string;widgetId:string}[];
  lastAttemptAt?: string; lastSuccessAt?: string; nextRetryAt?: string;
  status?: 'running'|'healthy'|'blocked'|'failed'; error?: string; failures?: number;
}

export interface CoworkData {
  /** Native Codex session ownership; task data, never credentials. */
  nativeCodexSessions?: Record<string, CoworkNativeSession>;
  agents: CoworkAgent[];
  conversations: CoworkConversation[];
  /** Messages are keyed by conversation id to keep the document navigable. */
  messages: Record<string, CoworkMessage[]>;
  /** Deleted/evicted ids retained durably for replay protection and reconciliation. */
  messageTombstones: Record<string, CoworkMessageTombstone[]>;
  /** Shared "about the user" context injected into every teammate. */
  userProfile?: CoworkUserProfile;
  missions: CoworkMission[];
  /** Ephemeral sub-agent instances, kept after settling for the audit trail. */
  subAgents: SubAgentInstance[];
  followUps: CoworkFollowUp[];
  inbox: CoworkInboxMessage[];
  artifacts: CoworkArtifact[];
  todos: CoworkTodo[];
  requests: CoworkRequest[];
  appPermissions?: CoworkAppPermission[];
  appConnections?: CoworkAppConnection[];
  workLog: CoworkWorkEntry[];
  /** Agent-authored sidebar widgets, scoped to their conversation. */
  widgets: CoworkWidget[];
  /** Spend envelopes, so ceilings survive a restart with their spend. */
  budgets?: CoworkBudgetData;
  contextCheckpoints?: CoworkContextCheckpoint[];
  appReviewState?: Record<string, AppReviewState>;
  /** Recent workspace learning & skill-creation events surfaced in Learning settings. */
  learningLog?: LearnedItem[];
  /** Durable Chief-to-teammate delegations tracked until settled & reported back. */
  delegations?: CoworkDelegationRecord[];
}

export type CoworkDelegationStatus = 'queued' | 'running' | 'waiting_user' | 'completed' | 'failed';

export interface CoworkDelegationRecord {
  id: string;
  fromAgentId: string;
  originConversationId: string;
  toAgentId: string;
  targetConversationId: string;
  brief: string;
  status: CoworkDelegationStatus;
  createdAt: string;
  updatedAt: string;
  settledAt?: string;
  resultSummary?: string;
  artifactIds?: string[];
  openRequestId?: string;
  error?: string;
  inboxId?: string;
  reportedToChiefAt?: string;
  retryCount?: number;
}

export interface CoworkWorkEntry {
  conversationId: string;
  agentId: string;
  threadId?: string;
  /** Public narration supplied with the action, never private reasoning. */
  publicUpdate?: string;
  tool: string;
  ok: boolean;
  output: string;
  ts: string;
}

/** Bounded model context; original messages remain available through history. */
export interface CoworkContextCheckpoint {
  conversationId: string;
  agentId: string;
  threadId?: string;
  throughSeq: number;
  summary: string;
  updatedAt: string;
}

export interface CoworkNativeSession {
  conversationId: string;
  agentId: string;
  threadId: string;
  cwd: string;
  turnId?: string;
  historyKeys: string[];
  admittedCalls: string[];
  /** System instructions frozen at session start so mid-session memory/state
   *  writes never mutate the prompt prefix and bust provider prompt caches. */
  frozenInstructions?: string;
  /** Hash of the agent's authored profile (name/tagline/systemPrompt) when
   *  `frozenInstructions` was captured; an explicit profile edit refreshes it. */
  frozenProfileHash?: string;
  /** Tool names active when `frozenInstructions` was captured, used to emit a
   *  concise user-turn delta if permissions expand mid-session. */
  frozenPermittedTools?: string[];
}

export const EMPTY_COWORK_DATA: CoworkData = { agents: [], conversations: [], messages: {}, messageTombstones: {}, missions: [], subAgents: [], followUps: [], inbox: [], artifacts: [], todos: [], requests: [], workLog: [], widgets: [] };

/** A hostile or hand-edited document can hold `null`/scalars inside an array;
 *  one bad element must not abort load() and blank the whole team. */
function objectArray<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is T => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
    : [];
}

/** Accept only a well-formed envelope; a damaged record must not become a grant. */
function sanitizeBudgetRecord(value: unknown): CoworkBudgetRecord | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as { budget?: unknown; spend?: unknown };
  const rawBudget = record.budget && typeof record.budget === 'object' ? (record.budget as Record<string, unknown>) : {};
  const rawSpend = record.spend && typeof record.spend === 'object' ? (record.spend as Record<string, unknown>) : {};
  const amount = (input: unknown): number | undefined => (typeof input === 'number' && Number.isFinite(input) && input >= 0 ? input : undefined);
  const spent = (input: unknown): number => amount(input) ?? 0;
  const budget = {
    maxCostUsd: amount(rawBudget['maxCostUsd']),
    maxTurns: amount(rawBudget['maxTurns']),
    maxSubagents: amount(rawBudget['maxSubagents']),
    reserveUsd: amount(rawBudget['reserveUsd']),
  };
  return { budget, spend: { costUsd: spent(rawSpend['costUsd']), turns: spent(rawSpend['turns']), subagents: spent(rawSpend['subagents']) } };
}

function sanitizeBudgets(value: unknown): CoworkBudgetData | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as { pools?: unknown; missions?: unknown };
  const records = (input: unknown): Record<string, CoworkBudgetRecord> => {
    if (!input || typeof input !== 'object') return {};
    const out: Record<string, CoworkBudgetRecord> = {};
    for (const [id, entry] of Object.entries(input as Record<string, unknown>)) {
      const record = sanitizeBudgetRecord(entry);
      if (record) out[id] = record;
    }
    return out;
  };
  return { pools: records(source.pools), missions: records(source.missions) };
}

/** Drop envelopes whose scope is gone, so a deleted chat or teammate cannot
 *  leave a spend record behind that a future id could inherit. */
function pruneBudgets(budgets: CoworkBudgetData | undefined, conversationIds: Set<string>, missionIds: Set<string>): CoworkBudgetData | undefined {
  if (!budgets) return budgets;
  const keep = (source: Record<string, CoworkBudgetRecord>, ids: Set<string>) => Object.fromEntries(Object.entries(source).filter(([id]) => ids.has(id)));
  return { pools: keep(budgets.pools, conversationIds), missions: keep(budgets.missions, missionIds) };
}

function taskKey(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
}

function emptyCoworkData(): CoworkData {
  return structuredClone(EMPTY_COWORK_DATA);
}

const MAX_MESSAGES_PER_CONVERSATION = Infinity;
const MESSAGE_STATUSES = new Set<CoworkMessageStatus>(['sending', 'sent', 'failed', 'retrying']);
/** A message may cite a bounded set of prior messages and address a bounded
 *  set of teammates; the limits keep one message from flooding the prompt. */
const MAX_REFERENCED_MESSAGES = Infinity;
const MAX_MENTIONED_AGENTS = Infinity;

/** Legacy JSON control payload / Telegram download bound. Binary web uploads
 * use the owner's file policy instead. Kept for existing channel callers. */
export const MAX_ARTIFACT_BYTES = Infinity;

/** Trim + cap credential request metadata; undefined when unusable. Secrets never pass through here. */
function sanitizeCredentialMeta(input: CoworkRequestCredential | undefined): CoworkRequestCredential | undefined {
  const providerHint = String(input?.providerHint ?? '').trim();
  if (!providerHint) return undefined;
  const connectionId = String(input?.connectionId ?? '').trim() || undefined;
  const baseUrl = String(input?.baseUrl ?? '').trim() || undefined;
  if (!connectionId && !baseUrl) return undefined;
  const label = String(input?.label ?? '').trim() || undefined;
  const validationPath = String(input?.validationPath ?? '').trim() || undefined;
  const documentationUrl = String(input?.documentationUrl ?? '').trim() || undefined;
  const auth = normalizeConnectionAuth(input?.auth);
  return { providerHint, ...(label ? { label } : {}), ...(baseUrl ? { baseUrl } : {}), ...(validationPath ? { validationPath } : {}), ...(connectionId ? { connectionId } : {}), ...(documentationUrl ? { documentationUrl } : {}), ...(auth ? { auth } : {}) };
}

export class CoworkStore {
  private data: CoworkData = emptyCoworkData();
  private loaded = false;
  /** Highest per-conversation change sequence handed out in this process; the
   *  durable floor is re-derived from stored messages and tombstones. */
  private changeSeqs = new Map<string, number>();
  /** User messages found in-flight (`sending`/`retrying`) on startup load after
   *  a crash or PC shutdown, eligible for bounded automatic resume. */
  private interruptedMessages: Array<{ conversationId: string; messageId: string; threadId?: string }> = [];
  /** Process-local roster version; message appends do not change it. */
  private localRosterRevision = 0;
  get rosterRevision(): number { return this.localRosterRevision; }

  constructor(private readonly filePath?: string, private readonly onRosterChange?: () => void, private readonly options?: { persistence?: { read(): string | undefined; write(data: string): void }; maxFileBytes?: () => number | null; missionSessions?: () => number; onNotification?: (conversationId: string) => void; spacesRegistryPath?: string }) {}

  private spaceRegistryInstance: SpaceRegistry | null = null;

  /** Spaces need real files; an injected persistence object keeps the legacy single-document mode. */
  private spaceRegistry(): SpaceRegistry | undefined {
    if (!this.options?.spacesRegistryPath || this.options.persistence) return undefined;
    this.spaceRegistryInstance ??= new SpaceRegistry(this.options.spacesRegistryPath);
    return this.spaceRegistryInstance;
  }

  /** Every space owns a whole cowork document (agents, threads, missions, …). */
  listSpaces(): CoworkSpace[] {
    return this.spaceRegistry()?.list() ?? [];
  }

  activeSpace(): CoworkSpace | undefined {
    return this.spaceRegistry()?.active();
  }

  createSpace(name?: unknown): CoworkSpace {
    const registry = this.spaceRegistry();
    if (!registry) throw new Error('Spaces are unavailable for this store.');
    return registry.create(name);
  }

  renameSpace(id: string, name: unknown): CoworkSpace {
    const registry = this.spaceRegistry();
    if (!registry) throw new Error('Spaces are unavailable for this store.');
    return registry.rename(id, name);
  }

  /**
   * Point the store at another space. Unsaved data is flushed first, then the
   * in-memory document and change cursors are reset so every read comes from
   * the new space's file.
   */
  switchSpace(id: string): CoworkSpace {
    const registry = this.spaceRegistry();
    if (!registry) throw new Error('Spaces are unavailable for this store.');
    const space = registry.get(id);
    if (!space) throw new Error('Space not found.');
    if (registry.active().id === id && this.loaded) return space;
    if (this.loaded) this.save();
    this.loaded = false;
    this.data = emptyCoworkData();
    this.changeSeqs.clear();
    this.interruptedMessages = [];
    registry.setActive(id);
    this.localRosterRevision += 1;
    this.onRosterChange?.();
    return space;
  }

  /** Delete a space and its document; the active space moves to the first survivor. */
  deleteSpace(id: string): CoworkSpace {
    const registry = this.spaceRegistry();
    if (!registry) throw new Error('Spaces are unavailable for this store.');
    const target = registry.get(id);
    if (!target) throw new Error('Space not found.');
    const wasActive = registry.active().id === id;
    if (id === DEFAULT_SPACE_ID) throw new Error('The original space cannot be deleted.');
    if (registry.list().length <= 1) throw new Error('Keep at least one space.');
    if (wasActive) this.switchSpace(registry.list().find((space) => space.id !== id)!.id);
    registry.remove(id);
    try {
      rmSync(path.dirname(spaceDocumentPath(this.baseDir(), id)), { recursive: true, force: true });
    } catch {
      /* a locked file can be cleaned up by the next install */
    }
    return registry.active();
  }

  private baseDir(): string {
    return this.filePath ? path.dirname(this.filePath) : path.join(ensureGituHome().root, 'Cowork');
  }

  private file(): string {
    const registry = this.spaceRegistry();
    if (registry) {
      const active = registry.active().id;
      if (active === DEFAULT_SPACE_ID && this.filePath) return this.filePath;
      return spaceDocumentPath(this.baseDir(), active);
    }
    if (this.filePath) return this.filePath;
    return path.join(ensureGituHome().root, 'Cowork', 'cowork.json');
  }

  private load(): CoworkData {
    if (this.loaded) return this.data;
    const file = this.file();
    this.loaded = true;
    const saved = this.options?.persistence?.read();
    if (!saved && this.options?.persistence && !this.filePath) return this.data;
    if (!saved && !existsSync(file)) return this.data;
    try {
      const parsed = JSON.parse(saved ?? readFileSync(file, 'utf8')) as Partial<CoworkData>;
      this.data = {
        nativeCodexSessions: parsed.nativeCodexSessions && typeof parsed.nativeCodexSessions === 'object' && !Array.isArray(parsed.nativeCodexSessions) ? parsed.nativeCodexSessions : {},
        agents: objectArray(parsed.agents),
        conversations: objectArray(parsed.conversations),
        messages: parsed.messages && typeof parsed.messages === 'object' ? parsed.messages : {},
        messageTombstones: parsed.messageTombstones && typeof parsed.messageTombstones === 'object' ? parsed.messageTombstones : {},
        userProfile: parsed.userProfile && typeof parsed.userProfile === 'object'
          ? {
              name: typeof parsed.userProfile.name === 'string' ? parsed.userProfile.name : undefined,
              about: typeof parsed.userProfile.about === 'string' ? parsed.userProfile.about : undefined,
              preferences: typeof parsed.userProfile.preferences === 'string' ? parsed.userProfile.preferences : undefined,
            }
          : undefined,
        missions: objectArray(parsed.missions),
        subAgents: objectArray(parsed.subAgents),
        followUps: objectArray(parsed.followUps),
        inbox: objectArray(parsed.inbox),
        artifacts: objectArray(parsed.artifacts),
        todos: objectArray(parsed.todos),
        requests: objectArray(parsed.requests),
        appPermissions: Array.isArray(parsed.appPermissions) ? parsed.appPermissions.filter(permission => permission && typeof permission.id === 'string' && typeof permission.agentId === 'string' && Boolean(sanitizeAppAction({ ...permission, args: {} }))) : [],
        appConnections: Array.isArray(parsed.appConnections) ? parsed.appConnections.filter(connection => connection && typeof connection.agentId === 'string' && Boolean(sanitizeAppAction({ ...connection, tool: 'connection', args: {} }))) : [],
        workLog: objectArray(parsed.workLog),
        widgets: Array.isArray(parsed.widgets) ? parsed.widgets.map(sanitizeWidget).filter((widget): widget is CoworkWidget => Boolean(widget)) : [],
        budgets: sanitizeBudgets(parsed.budgets),
        contextCheckpoints: Array.isArray(parsed.contextCheckpoints) ? parsed.contextCheckpoints.filter(entry => entry && typeof entry.conversationId === 'string' && typeof entry.agentId === 'string' && Number.isSafeInteger(entry.throughSeq) && entry.throughSeq > 0 && typeof entry.summary === 'string').map(entry => ({ ...entry, summary: entry.summary })) : [],
        appReviewState: parsed.appReviewState && typeof parsed.appReviewState === 'object' && !Array.isArray(parsed.appReviewState) ? parsed.appReviewState : {},
        learningLog: sanitizeLearnedItems(parsed.learningLog) ?? [],
      };
      // Repair older documents: conversations gain well-formed folders/threads.
      for (const conversation of this.data.conversations) {
        conversation.folders = Array.isArray(conversation.folders) ? conversation.folders.map(sanitizeFolderTag).filter((tag): tag is CoworkFolderTag => Boolean(tag)) : undefined;
        conversation.threads = Array.isArray(conversation.threads) ? conversation.threads.map(sanitizeThread).filter((thread): thread is CoworkThread => Boolean(thread)) : undefined;
        if (!conversation.threads?.some(thread => thread.id === conversation.activeThreadId)) delete conversation.activeThreadId;
        conversation.threadActivationSeq = Number.isSafeInteger(conversation.threadActivationSeq) && conversation.threadActivationSeq! >= 0 ? conversation.threadActivationSeq : 0;
      }
      // Repair exact legacy duplicates without reopening completed work.
      const unique = new Map<string, CoworkTodo>();
      for (const todo of this.data.todos) {
        const key = `${todo.conversationId}:${todo.agentId}:${taskKey(todo.text)}`;
        const prior = unique.get(key);
        if (!prior) unique.set(key, todo);
        else if (todo.status === 'done' || (prior.status !== 'done' && todo.updatedAt > prior.updatedAt)) Object.assign(prior, { status: todo.status, note: todo.note, updatedAt: todo.updatedAt });
      }
      this.data.todos = [...unique.values()];
      let avatarsChanged = false;
      for (const agent of this.data.agents) {
        agent.skills = [...new Set(['browser-workflow', ...(agent.skills ?? [])])];
        const previousAvatar = JSON.stringify(agent.avatar);
        agent.avatar = sanitizeAvatar(agent.avatar, undefined);
        avatarsChanged ||= previousAvatar !== JSON.stringify(agent.avatar);
      }
      // Preserve existing mutation cursors: array order is append order, not
      // change order. Assign only missing cursors above the durable high-water.
      for (const [conversationId, tombstones] of Object.entries(this.data.messageTombstones)) {
        this.data.messageTombstones[conversationId] = Array.isArray(tombstones)
          ? tombstones.filter((entry) => entry && typeof entry.id === 'string' && Number.isSafeInteger(entry.changeSeq) && entry.changeSeq > 0)
          : [];
      }
      let identityChanged = avatarsChanged;
      for (const [conversationId, rawList] of Object.entries(this.data.messages)) {
        if (!Array.isArray(rawList)) { this.data.messages[conversationId] = []; continue; }
        const list = rawList.filter((message) => Boolean(message) && typeof message === 'object' && !Array.isArray(message));
        this.data.messages[conversationId] = list;
        let change = this.messageChangeCursor(conversationId);
        for (let idx = 0; idx < list.length; idx++) {
          const message = list[idx]!;
          const before = JSON.stringify(message);
          message.conversationId = conversationId;
          message.revision = Number.isFinite(message.revision) ? Math.max(0, Math.trunc(message.revision)) : 0;
          message.attempt = Number.isFinite(message.attempt) ? Math.max(0, Math.trunc(message.attempt)) : 0;
          message.status = MESSAGE_STATUSES.has(message.status) ? message.status : 'sent';
          if (!Number.isSafeInteger(message.changeSeq) || message.changeSeq <= 0) message.changeSeq = ++change;
          if (message.status === 'sending' || message.status === 'retrying') {
            message.status = 'failed';
            message.changeSeq = ++change;
            const hasLaterAgentReply = list
              .slice(idx + 1)
              .some((later) => later.role === 'agent' && (later.threadId ?? null) === (message.threadId ?? null));
            if (message.role === 'user' && message.attempt < 3 && !hasLaterAgentReply) {
              this.interruptedMessages.push({
                conversationId,
                messageId: message.id,
                ...(message.threadId ? { threadId: message.threadId } : {}),
              });
            }
          }
          identityChanged ||= before !== JSON.stringify(message);
        }
        this.changeSeqs.set(conversationId, change);
      }
      if (identityChanged) this.save();
    } catch {
      // A corrupt file must not wipe the team silently: keep defaults in
      // memory; the next successful save replaces the damaged document.
      this.data = emptyCoworkData();
    }
    return this.data;
  }

  private save(rosterChanged = false): void {
    if (this.options?.persistence) {
      this.options.persistence.write(JSON.stringify(this.data));
      if (rosterChanged) { this.localRosterRevision += 1; this.onRosterChange?.(); }
      return;
    }
    const file = this.file();
    mkdirSync(path.dirname(file), { recursive: true });
    // Write-then-rename so a crash mid-write cannot truncate the document.
    const payload = JSON.stringify(this.data);
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, payload, 'utf8');
    try {
      renameSync(temporary, file);
    } catch {
      // Windows can refuse the rename while another handle holds the file;
      // fall back to a direct overwrite rather than losing the update.
      writeFileSync(file, payload, 'utf8');
      try {
        rmSync(temporary, { force: true });
      } catch {
        /* best effort */
      }
    }
    if (rosterChanged) {
      this.localRosterRevision += 1;
      this.onRosterChange?.();
    }
  }

  // ---------------------------------------------------------------- agents

  listAgents(): CoworkAgent[] {
    return [...this.load().agents];
  }

  getAgent(id: string): CoworkAgent | undefined {
    return this.listAgents().find((a) => a.id === id);
  }

  saveAgent(input: Partial<Omit<CoworkAgent, 'avatar'>> & { name: string; systemPrompt: string; avatar?: unknown }): CoworkAgent {
    const data = this.load();
    const name = input.name.trim();
    if (!name) throw new Error('Agent name is required');
    if (!input.systemPrompt.trim()) throw new Error('Agent instructions are required');
    const existing = input.id ? data.agents.find((a) => a.id === input.id) : undefined;
    if (input.cloudConnectionId && !/^[a-zA-Z0-9_-]{1,120}$/.test(input.cloudConnectionId)) throw new Error('Cloud server selection is invalid.');
    if (data.agents.some((a) => a.id !== existing?.id && a.name.toLowerCase() === name.toLowerCase())) throw new Error('Agent names must be unique so mentions identify one teammate.');
    const agent: CoworkAgent = {
      id: existing?.id ?? (input.id && /^[\w-]+$/.test(input.id) ? input.id : `ca-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`),
      name,
      ...sanitizeAgentProfile(input, existing),
      avatar: sanitizeAvatar(input.avatar, existing?.avatar),
      tagline: (input.tagline ?? existing?.tagline ?? '').trim(),
      systemPrompt: input.systemPrompt.trim(),
      provider: input.provider === undefined ? existing?.provider : input.provider.trim() || undefined,
      model: input.model === undefined ? existing?.model : input.model.trim() || undefined,
      effort: input.effort ?? existing?.effort,
      skills: sanitizeNames(['browser-workflow', ...(input.skills ?? existing?.skills ?? [])]),
      allowShell: input.allowShell ?? existing?.allowShell ?? false,
      allowWrites: input.allowWrites ?? existing?.allowWrites ?? false,
      allowConfig: input.allowConfig ?? existing?.allowConfig ?? false,
      useHostComputer: input.useHostComputer ?? existing?.useHostComputer ?? true,
      cloudConnectionId: (input.useHostComputer ?? existing?.useHostComputer ?? true) ? undefined : (input.cloudConnectionId !== undefined ? input.cloudConnectionId.trim() || undefined : existing?.cloudConnectionId),
      ...(input.allowComputerSwitch !== undefined
        ? { allowComputerSwitch: input.allowComputerSwitch }
        : existing?.allowComputerSwitch !== undefined
          ? { allowComputerSwitch: existing.allowComputerSwitch }
          : {}),
      chiefOfStaff: input.chiefOfStaff ?? existing?.chiefOfStaff ?? false,
      delegateOnly: input.delegateOnly ?? existing?.delegateOnly ?? false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    data.agents = existing ? data.agents.map((a) => (a.id === agent.id ? agent : a)) : [...data.agents, agent];
    this.save(true);
    return agent;
  }

  /** The persisted spend envelopes: conversation pools and mission allocations. */
  budgetRecords(): CoworkBudgetData {
    const data = this.load();
    return { pools: { ...(data.budgets?.pools ?? {}) }, missions: { ...(data.budgets?.missions ?? {}) } };
  }

  /**
   * Replace the persisted envelopes.
   *
   * The host owns the live accounts and writes the whole section at once — the
   * store cannot charge or re-grant, and a field-level update could leave a
   * ceiling disagreeing with its spend. Merging what it holds over what it
   * loaded is therefore the caller's job.
   */
  saveBudgetRecords(records: CoworkBudgetData): void {
    this.load().budgets = records;
    this.save();
  }

  private avatarDir(): string {
    return path.join(path.dirname(this.file()), 'avatars');
  }

  private removeAgentAvatarFiles(agentId: string): void {
    if (!/^[\w-]+$/.test(agentId)) return;
    const dir = this.avatarDir();
    for (const ext of ['.png', '.jpg', '.webp']) {
      try {
        rmSync(path.join(dir, `${agentId}${ext}`), { force: true });
      } catch {
        /* best effort */
      }
    }
  }

  saveAgentAvatar(agentId: string, bytes: Buffer, mime: 'image/png' | 'image/jpeg' | 'image/webp'): CoworkAgent {
    const data = this.load();
    const agent = data.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error('Agent not found.');
    if (!/^[\w-]+$/.test(agentId)) throw new Error('Invalid agent id.');
    const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
    const dir = this.avatarDir();
    mkdirSync(dir, { recursive: true });
    this.removeAgentAvatarFiles(agentId);
    const dest = path.join(dir, `${agentId}${ext}`);
    const tmp = `${dest}.${process.pid}.tmp`;
    writeFileSync(tmp, bytes);
    try {
      renameSync(tmp, dest);
    } catch {
      writeFileSync(dest, bytes);
      try { rmSync(tmp, { force: true }); } catch { /* best effort */ }
    }
    agent.avatar = {
      ...agent.avatar,
      imageUrl: `/api/cowork/agents/${encodeURIComponent(agentId)}/avatar?v=${Date.now()}`,
    };
    this.save(true);
    return agent;
  }

  agentAvatarFile(agentId: string): { filePath: string; mime: string } | undefined {
    if (!/^[\w-]+$/.test(agentId)) return undefined;
    const dir = this.avatarDir();
    const candidates: Array<{ ext: string; mime: string }> = [
      { ext: '.png', mime: 'image/png' },
      { ext: '.jpg', mime: 'image/jpeg' },
      { ext: '.webp', mime: 'image/webp' },
    ];
    for (const c of candidates) {
      const candidatePath = path.join(dir, `${agentId}${c.ext}`);
      if (existsSync(candidatePath)) return { filePath: candidatePath, mime: c.mime };
    }
    return undefined;
  }

  deleteAgentAvatar(agentId: string): CoworkAgent | undefined {
    const data = this.load();
    const agent = data.agents.find((a) => a.id === agentId);
    if (!agent) return undefined;
    this.removeAgentAvatarFiles(agentId);
    if (agent.avatar?.imageUrl) {
      const { imageUrl: _removed, ...rest } = agent.avatar;
      agent.avatar = rest;
      this.save(true);
    }
    return agent;
  }

  deleteAgent(id: string): boolean {
    const data = this.load();
    if (!data.agents.some((a) => a.id === id)) return false;
    this.removeAgentAvatarFiles(id);
    const previousConversationIds = new Set(data.conversations.map((conversation) => conversation.id));
    data.agents = data.agents.filter((a) => a.id !== id);
    // Remove the agent from every group; delete DMs that were only with them.
    data.conversations = data.conversations.filter((c) => {
      if (!c.memberIds.includes(id)) return true;
      if (c.kind === 'dm' && c.memberIds[0] === id) return false;
      c.memberIds = c.memberIds.filter((m) => m !== id);
      if (c.chiefId === id) delete c.chiefId;
      return c.memberIds.length > 0;
    });
    const conversationIds = new Set(data.conversations.map((conversation) => conversation.id));
    for (const conversationId of previousConversationIds) {
      if (conversationIds.has(conversationId)) continue;
      rmSync(this.artifactDir(conversationId), { recursive: true, force: true });
      // The conversation itself is gone: its message log, tombstones and
      // widgets must not linger in cowork.json (and then be re-saved forever).
      delete data.messages[conversationId];
      delete data.messageTombstones[conversationId];
    }
    data.widgets = data.widgets.filter((widget) => conversationIds.has(widget.conversationId));
    data.missions = data.missions.filter((mission) => mission.agentId !== id && conversationIds.has(mission.conversationId));
    data.subAgents = data.subAgents.filter((instance) => instance.parentAgentId !== id && instance.rootAgentId !== id && conversationIds.has(instance.conversationId));
    data.followUps = data.followUps.filter((followUp) => followUp.agentId !== id && conversationIds.has(followUp.conversationId));
    data.inbox = data.inbox.filter((message) => message.fromAgentId !== id && message.toAgentId !== id && conversationIds.has(message.conversationId));
    data.todos = data.todos.filter((todo) => todo.agentId !== id && conversationIds.has(todo.conversationId));
    data.requests = data.requests.filter((request) => request.agentId !== id && conversationIds.has(request.conversationId));
    data.appPermissions = data.appPermissions?.filter(permission => permission.agentId !== id);
    data.appConnections = data.appConnections?.filter(connection => connection.agentId !== id);
    data.workLog = data.workLog.filter((entry) => entry.agentId !== id && conversationIds.has(entry.conversationId));
    data.contextCheckpoints = data.contextCheckpoints?.filter(entry => entry.agentId !== id && conversationIds.has(entry.conversationId));
    data.nativeCodexSessions = Object.fromEntries(Object.entries(data.nativeCodexSessions ?? {}).filter(([, session]) => session.agentId !== id && conversationIds.has(session.conversationId)));
    data.artifacts = data.artifacts.filter((artifact) => conversationIds.has(artifact.conversationId));
    data.budgets = pruneBudgets(data.budgets, conversationIds, new Set(data.missions.map((mission) => mission.id)));
    this.save(true);
    return true;
  }

  // ---------------------------------------------------------- conversations

  listConversations(): CoworkConversation[] {
    return [...this.load().conversations];
  }

  getConversation(id: string): CoworkConversation | undefined {
    return this.load().conversations.find((c) => c.id === id);
  }

  saveConversation(input: {
    id?: string;
    kind: 'dm' | 'group';
    title?: string;
    memberIds: string[];
    chiefId?: string;
    telegram?: CoworkTelegramConfig;
    discord?: CoworkDiscordConfig;
    schedule?: CoworkSchedule;
  }): CoworkConversation {
    const data = this.load();
    const memberIds = [...new Set(input.memberIds)].filter((id) => data.agents.some((a) => a.id === id));
    if (memberIds.length === 0) throw new Error('A conversation needs at least one team member');
    if (input.kind === 'group' && memberIds.length < 2) throw new Error('A group chat needs at least two team members');
    const existing = input.id ? data.conversations.find((c) => c.id === input.id) : undefined;
    const now = new Date().toISOString();
    const title = (input.title ?? existing?.title ?? '').trim();
    const conv: CoworkConversation = {
      id: existing?.id ?? `cc-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      kind: input.kind,
      title: title || (input.kind === 'group' ? 'Team room' : data.agents.find((a) => a.id === memberIds[0])?.name ?? 'Chat'),
      memberIds,
      chiefId: input.chiefId && memberIds.includes(input.chiefId) ? input.chiefId : existing?.chiefId,
      telegram: input.telegram ?? existing?.telegram,
      discord: input.discord ?? existing?.discord,
      schedule: input.schedule ?? existing?.schedule,
      folders: existing?.folders,
      threads: existing?.threads,
      activeThreadId: existing?.activeThreadId,
      threadActivationSeq: existing?.threadActivationSeq,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    data.conversations = existing ? data.conversations.map((c) => (c.id === conv.id ? conv : c)) : [...data.conversations, conv];
    this.save(true);
    return conv;
  }

  updateConversation(id: string, patch: Partial<Pick<CoworkConversation, 'title' | 'memberIds' | 'chiefId' | 'telegram' | 'discord' | 'schedule'>>): CoworkConversation | undefined {
    const data = this.load();
    const existing = data.conversations.find((c) => c.id === id);
    if (!existing) return undefined;
    if (patch.memberIds) {
      const memberIds = [...new Set(patch.memberIds)].filter((m) => data.agents.some((a) => a.id === m));
      if (existing.kind === 'group' && memberIds.length < 2) throw new Error('A group chat needs at least two team members');
      existing.memberIds = memberIds;
      if (existing.chiefId && !memberIds.includes(existing.chiefId)) delete existing.chiefId;
    }
    if (patch.title !== undefined) existing.title = patch.title.trim() || existing.title;
    if (patch.chiefId !== undefined) {
      if (patch.chiefId && existing.memberIds.includes(patch.chiefId)) existing.chiefId = patch.chiefId;
      else if (!patch.chiefId) delete existing.chiefId;
    }
    if (patch.telegram !== undefined) existing.telegram = sanitizeTelegram(patch.telegram);
    if (patch.discord !== undefined) existing.discord = sanitizeDiscord(patch.discord);
    if (patch.schedule !== undefined) existing.schedule = sanitizeSchedule(patch.schedule);
    existing.updatedAt = new Date().toISOString();
    this.save(true);
    return existing;
  }

  updateTelegramOffset(token: string, offset: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0) return;
    let changed = false;
    for (const conversation of this.load().conversations) {
      if (conversation.telegram?.token !== token || conversation.telegram.offset === offset) continue;
      conversation.telegram.offset = offset;
      changed = true;
    }
    if (changed) this.save();
  }

  // ------------------------------------------------------- tagged folders

  folders(conversationId: string): CoworkFolderTag[] {
    return [...(this.getConversation(conversationId)?.folders ?? [])];
  }

  /** Tag a folder for the conversation. Adding the same path twice is a no-op. */
  addFolder(input: { conversationId: string; path: string; label?: string; agentId?: string }): CoworkFolderTag {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation) throw new Error('Conversation not found');
    if (input.agentId && !data.agents.some((agent) => agent.id === input.agentId)) throw new Error('Tagging agent not found');
    const requestedPath = String(input.path ?? '').trim();
    if (!requestedPath) throw new Error('Folder path is required');
    const folderPath = normalizeTaggedFolderPath(requestedPath);
    const folderKey = taggedFolderKey(folderPath);
    const existing = (conversation.folders ?? []).find((tag) => taggedFolderKey(tag.path) === folderKey);
    if (existing) return existing;
    const label = (input.label ?? '').trim() || taggedFolderLabel(folderPath);
    const tag: CoworkFolderTag = {
      id: `cfd-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      path: folderPath,
      label,
      agentId: input.agentId,
      createdAt: new Date().toISOString(),
    };
    conversation.folders = [...(conversation.folders ?? []), tag];
    conversation.updatedAt = tag.createdAt;
    this.save(true);
    return tag;
  }

  removeFolder(conversationId: string, folderId: string): boolean {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === conversationId);
    if (!conversation?.folders) return false;
    const before = conversation.folders.length;
    conversation.folders = conversation.folders.filter((tag) => tag.id !== folderId);
    if (conversation.folders.length === before) return false;
    conversation.updatedAt = new Date().toISOString();
    this.save(true);
    return true;
  }

  // ------------------------------------------------------------- threads

  threads(conversationId: string): CoworkThread[] {
    return [...(this.getConversation(conversationId)?.threads ?? [])];
  }

  getThread(conversationId: string, threadId: string): CoworkThread | undefined {
    return (this.getConversation(conversationId)?.threads ?? []).find((thread) => thread.id === threadId);
  }

  addThread(input: { conversationId: string; title: string; topic?: string; createdByAgentId?: string }): CoworkThread {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation) throw new Error('Conversation not found');
    if (input.createdByAgentId && !data.agents.some((agent) => agent.id === input.createdByAgentId)) throw new Error('Thread author not found');
    const title = String(input.title ?? '').trim();
    if (!title) throw new Error('Thread title is required');
    const duplicate = (conversation.threads ?? []).find((thread) => taskKey(thread.title) === taskKey(title));
    if (duplicate) return duplicate;
    const thread: CoworkThread = {
      id: `cth-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      title,
      topic: typeof input.topic === 'string' && input.topic.trim() ? input.topic.trim() : undefined,
      createdByAgentId: input.createdByAgentId,
      createdAt: new Date().toISOString(),
    };
    conversation.threads = [...(conversation.threads ?? []), thread];
    conversation.updatedAt = thread.createdAt;
    this.save(true);
    return thread;
  }

  updateThread(conversationId: string, threadId: string, patch: { title?: string; topic?: string }): CoworkThread | undefined {
    const conversation = this.load().conversations.find((candidate) => candidate.id === conversationId);
    const thread = conversation?.threads?.find((candidate) => candidate.id === threadId);
    if (!conversation || !thread) return undefined;
    if (patch.title !== undefined) {
      const title = patch.title.trim();
      if (title) thread.title = title;
    }
    if (patch.topic !== undefined) thread.topic = patch.topic.trim() || undefined;
    conversation.updatedAt = new Date().toISOString();
    this.save(true);
    return thread;
  }

  activateThread(conversationId: string, threadId: string): void {
    const conversation = this.getConversation(conversationId);
    if (!conversation || !this.getThread(conversationId, threadId)) throw new Error('Thread not found');
    if (conversation.activeThreadId === threadId) return;
    conversation.activeThreadId = threadId;
    conversation.threadActivationSeq = (conversation.threadActivationSeq ?? 0) + 1;
    conversation.updatedAt = new Date().toISOString();
    this.save(true);
  }

  /** Deleting a thread removes its messages; the Main thread cannot be deleted. */
  deleteThread(conversationId: string, threadId: string): boolean {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === conversationId);
    if (!conversation?.threads?.some((thread) => thread.id === threadId)) return false;
    conversation.threads = conversation.threads.filter((thread) => thread.id !== threadId);
    data.contextCheckpoints = data.contextCheckpoints?.filter(entry => entry.conversationId !== conversationId || entry.threadId !== threadId);
    if (conversation.activeThreadId === threadId) {
      delete conversation.activeThreadId;
      conversation.threadActivationSeq = (conversation.threadActivationSeq ?? 0) + 1;
    }
    const list = data.messages[conversationId];
    if (list) {
      const tombstones = (data.messageTombstones[conversationId] ??= []);
      for (const message of list.filter((entry) => entry.threadId === threadId)) {
        tombstones.push({ id: message.id, threadId, changeSeq: this.nextChangeSeq(conversationId) });
      }
      data.messages[conversationId] = list.filter((message) => message.threadId !== threadId);
    }
    conversation.updatedAt = new Date().toISOString();
    this.save(true);
    return true;
  }

  deleteConversation(id: string): boolean {
    const data = this.load();
    if (!data.conversations.some((c) => c.id === id)) return false;
    data.conversations = data.conversations.filter((c) => c.id !== id);
    delete data.messages[id];
    data.nativeCodexSessions = Object.fromEntries(Object.entries(data.nativeCodexSessions ?? {}).filter(([, session]) => session.conversationId !== id));
    data.contextCheckpoints = data.contextCheckpoints?.filter(entry => entry.conversationId !== id);
    data.missions = data.missions.filter((mission) => mission.conversationId !== id);
    data.subAgents = data.subAgents.filter((instance) => instance.conversationId !== id);
    data.followUps = data.followUps.filter((followUp) => followUp.conversationId !== id);
    data.inbox = data.inbox.filter((message) => message.conversationId !== id);
    data.todos = data.todos.filter((todo) => todo.conversationId !== id);
    data.workLog = data.workLog.filter((entry) => entry.conversationId !== id);
    data.requests = data.requests.filter((request) => request.conversationId !== id);
    data.artifacts = data.artifacts.filter((artifact) => artifact.conversationId !== id);
    data.widgets = data.widgets.filter((widget) => widget.conversationId !== id);
    data.budgets = pruneBudgets(data.budgets, new Set(data.conversations.map((conversation) => conversation.id)), new Set(data.missions.map((mission) => mission.id)));
    rmSync(this.artifactDir(id), { recursive: true, force: true });
    this.save(true);
    return true;
  }

  // -------------------------------------------------------------- messages

  /** Messages in a conversation. `threadId` undefined returns every thread;
   *  null selects the Main thread; a string selects that thread. */
  messages(conversationId: string, afterSeq = 0, threadId?: string | null): CoworkMessage[] {
    const all = this.load().messages[conversationId] ?? [];
    const scoped = threadId === undefined ? all : all.filter((m) => (threadId === null ? !m.threadId : m.threadId === threadId));
    return afterSeq > 0 ? scoped.filter((m) => m.seq > afterSeq) : [...scoped];
  }

  /** One message by id. Identity survives edits, retries and status changes. */
  getMessage(conversationId: string, messageId: string): CoworkMessage | undefined {
    return (this.load().messages[conversationId] ?? []).find((message) => message.id === messageId);
  }

  /**
   * Cross-session search over EVERY conversation's messages (user, agent and
   * system) — the teammate-facing "what did we already figure out" recall.
   * Case-insensitive term match: every term must appear in the text. Returns
   * the newest matches first with a bounded snippet and conversation context.
   */
  searchMessages(query: string, opts: { limit?: number; conversationId?: string } = {}): { conversationId: string; conversationTitle: string; seq: number; id: string; role: string; agentName?: string; ts: string; snippet: string }[] {
    const terms = query.toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
    if (terms.length === 0) return [];
    const limit = Math.max(1, opts.limit ?? Infinity);
    const conversations = this.load().conversations
      .filter((c) => !opts.conversationId || c.id === opts.conversationId);
    const hits: { conversationId: string; conversationTitle: string; seq: number; id: string; role: string; agentName?: string; sortTs: number; ts: string; text: string }[] = [];
    for (const conversation of conversations) {
      for (const message of this.load().messages[conversation.id] ?? []) {
        const text = message.text.toLowerCase();
        if (!terms.every((term) => text.includes(term))) continue;
        hits.push({ conversationId: conversation.id, conversationTitle: conversation.title, seq: message.seq, sortTs: Date.parse(message.ts) || 0, id: message.id, role: message.role, agentName: message.agentName, ts: message.ts, text: message.text });
      }
    }
    hits.sort((a, b) => b.sortTs - a.sortTs || b.seq - a.seq);
    return hits.slice(0, limit).map((hit) => {
      // Snippet centered on the first matching term, bounded for the prompt.
      const lower = hit.text.toLowerCase();
      const at = lower.indexOf(terms[0]!);
      const start = Math.max(0, at - 80);
      const end = Math.min(hit.text.length, start + 220);
      const snippet = `${start > 0 ? '…' : ''}${hit.text.slice(start, end)}${end < hit.text.length ? '…' : ''}`;
      return { conversationId: hit.conversationId, conversationTitle: hit.conversationTitle, seq: hit.seq, id: hit.id, role: hit.role, agentName: hit.agentName, ts: hit.ts, snippet };
    });
  }

  /** Highest change sequence handed out for a conversation so far. */
  messageChangeCursor(conversationId: string): number {
    const data = this.load();
    let highest = this.changeSeqs.get(conversationId) ?? 0;
    for (const message of data.messages[conversationId] ?? []) {
      if (Number.isSafeInteger(message.changeSeq) && message.changeSeq > highest) highest = message.changeSeq;
      if (Number.isSafeInteger(message.seq) && message.seq > highest) highest = message.seq;
    }
    for (const tombstone of data.messageTombstones[conversationId] ?? []) {
      if (tombstone.changeSeq > highest) highest = tombstone.changeSeq;
    }
    return highest;
  }

  /**
   * Messages a live client already knows that changed since its cursor, plus the
   * ids it must drop. Appended messages stay in `messages(afterSeq)`; mutations
   * (edit, retry, status) and deletions travel here instead, so an edit updates
   * the existing row rather than arriving as a second message.
   */
  messageChanges(conversationId: string, afterSeq = 0, sinceChange = 0, threadId?: string | null): { updates: CoworkMessage[]; removed: string[]; changeSeq: number } {
    const data = this.load();
    const changeSeq = this.messageChangeCursor(conversationId);
    sinceChange = Number.isFinite(sinceChange) && sinceChange >= 0 && sinceChange <= changeSeq ? sinceChange : 0;
    const inThread = (value: { threadId?: string }): boolean => (threadId === undefined ? true : threadId === null ? !value.threadId : value.threadId === threadId);
    const known = afterSeq > 0 ? (data.messages[conversationId] ?? []).filter((message) => message.seq <= afterSeq) : [];
    return {
      updates: known.filter((message) => message.changeSeq > sinceChange && inThread(message)).map((message) => ({ ...message })),
      removed: (data.messageTombstones[conversationId] ?? [])
        .filter((tombstone) => tombstone.changeSeq > sinceChange && inThread(tombstone))
        .map((tombstone) => tombstone.id),
      changeSeq,
    };
  }

  /**
   * Edit: the SAME message id gains a revision. Text and citation edges change;
   * identity, position and conversation history do not.
   */
  reviseMessage(
    conversationId: string,
    messageId: string,
    patch: { text?: string; referencedMessageIds?: string[]; mentionedAgentIds?: string[] },
  ): CoworkMessage | undefined {
    const list = this.load().messages[conversationId] ?? [];
    const message = list.find((entry) => entry.id === messageId);
    if (!message) return undefined;
    if (patch.text !== undefined) {
      const text = patch.text.trim();
      if (!text) throw new Error('text is required');
      message.text = text;
    }
    if (patch.referencedMessageIds !== undefined) {
      const references = this.resolveReferences(list, message.id, patch.referencedMessageIds);
      if (references) message.referencedMessageIds = references;
      else delete message.referencedMessageIds;
    }
    if (patch.mentionedAgentIds !== undefined) {
      message.mentionedAgentIds = this.resolveMentions(conversationId, patch.mentionedAgentIds) ?? [];
    }
    message.revision += 1;
    this.invalidateContext(conversationId, message.threadId, message.seq);
    message.changeSeq = this.nextChangeSeq(conversationId);
    this.save();
    return message;
  }

  /** Retry: the SAME message id gains an attempt. The delivery attempt changes,
   *  never the message identity — and citation edges are preserved. */
  retryMessage(conversationId: string, messageId: string): CoworkMessage | undefined {
    const message = this.getMessage(conversationId, messageId);
    if (!message) return undefined;
    message.attempt += 1;
    message.status = 'retrying';
    message.changeSeq = this.nextChangeSeq(conversationId);
    this.save();
    return message;
  }

  /** Drain user messages that were in-flight when the previous process crashed
   *  or the computer shut down, so the server can automatically resume them. */
  takeInterruptedMessages(): Array<{ conversationId: string; messageId: string; threadId?: string }> {
    this.load();
    const out = this.interruptedMessages.slice();
    this.interruptedMessages = [];
    return out;
  }

  /** Delivery state only: never a revision, never a second message. */
  setMessageStatus(conversationId: string, messageId: string, status: CoworkMessageStatus): CoworkMessage | undefined {
    const message = this.getMessage(conversationId, messageId);
    if (!message || message.status === status) return message;
    message.status = status;
    message.changeSeq = this.nextChangeSeq(conversationId);
    this.save();
    return message;
  }

  /** Attach learned patterns/skills to an existing message in place (bumping
   *  `changeSeq` so live clients update the row without inserting a second message)
   *  and mirror them into the workspace learning activity log. */
  attachMessageLearning(conversationId: string, messageId: string, items: LearnedItem[]): CoworkMessage | undefined {
    const clean = sanitizeLearnedItems(items);
    if (!clean?.length) return this.getMessage(conversationId, messageId);
    const data = this.load();
    const message = this.getMessage(conversationId, messageId);
    this.pushLearningLog(data, clean.map((item) => ({ ...item, conversationId: item.conversationId ?? conversationId })));
    if (!message) {
      this.save();
      return undefined;
    }
    const existing = message.learned ?? [];
    const merged = [...existing];
    let changed = false;
    for (const item of clean) {
      const dup = merged.some(
        (cur) => cur.kind === item.kind && cur.title.toLowerCase() === item.title.toLowerCase(),
      );
      if (!dup) {
        merged.push(item);
        changed = true;
      }
    }
    if (changed) {
      message.learned = merged;
      message.changeSeq = this.nextChangeSeq(conversationId);
    }
    this.save();
    return message;
  }

  /** Record workspace learning activity not tied to a single chat message
   *  (e.g. background distillation, scheduled reviews, or Teacher Mode). */
  recordLearning(items: LearnedItem[]): void {
    const clean = sanitizeLearnedItems(items);
    if (!clean?.length) return;
    const data = this.load();
    this.pushLearningLog(data, clean);
    this.save();
  }

  /** Most recent learned items and created/staged skills across the workspace. */
  recentLearning(limit = 30): LearnedItem[] {
    const list = this.load().learningLog ?? [];
    return list.slice(0, Math.max(0, limit)).map((item) => ({ ...item }));
  }

  private pushLearningLog(data: CoworkData, items: LearnedItem[]): void {
    const log = (data.learningLog ??= []);
    for (const item of items) {
      const ts = item.ts ?? new Date().toISOString();
      const normalized: LearnedItem = { ...item, ts };
      const existingIdx = log.findIndex(
        (cur) =>
          cur.kind === normalized.kind &&
          cur.title.toLowerCase() === normalized.title.toLowerCase() &&
          (cur.agentName ?? '') === (normalized.agentName ?? ''),
      );
      if (existingIdx >= 0) log.splice(existingIdx, 1);
      log.unshift(normalized);
    }
    if (log.length > 60) log.length = 60;
  }

  /** Remove one logical message and record a tombstone for live clients. */
  deleteMessage(conversationId: string, messageId: string): boolean {
    const data = this.load();
    const list = data.messages[conversationId];
    if (!list) return false;
    const index = list.findIndex((entry) => entry.id === messageId);
    if (index < 0) return false;
    const removed = list[index]!;
    const changeSeq = this.nextChangeSeq(conversationId);
    list.splice(index, 1);
    this.invalidateContext(conversationId, removed.threadId, removed.seq);
    const tombstones = (data.messageTombstones[conversationId] ??= []);
    tombstones.push({ id: removed.id, changeSeq, threadId: removed.threadId });
    this.save();
    return true;
  }

  private nextChangeSeq(conversationId: string): number {
    const next = this.messageChangeCursor(conversationId) + 1;
    this.changeSeqs.set(conversationId, next);
    return next;
  }

  /** Citation edges must point at messages that exist in THIS conversation. */
  private resolveReferences(list: CoworkMessage[], selfId: string, ids: string[] | undefined): string[] | undefined {
    if (!ids || ids.length === 0) return undefined;
    const known = new Set(list.map((message) => message.id));
    const out: string[] = [];
    for (const id of ids) {
      const value = String(id).trim();
      if (!value || value === selfId || !known.has(value) || out.includes(value)) continue;
      out.push(value);
      if (out.length >= MAX_REFERENCED_MESSAGES) break;
    }
    return out.length > 0 ? out : undefined;
  }

  /** Mentions must name members of THIS conversation. */
  private resolveMentions(conversationId: string, ids: string[] | undefined): string[] | undefined {
    if (!ids || ids.length === 0) return undefined;
    const members = new Set(this.load().conversations.find((conversation) => conversation.id === conversationId)?.memberIds ?? []);
    const out: string[] = [];
    for (const id of ids) {
      const value = String(id).trim();
      if (!value || !members.has(value) || out.includes(value)) continue;
      out.push(value);
      if (out.length >= MAX_MENTIONED_AGENTS) break;
    }
    return out.length > 0 ? out : undefined;
  }

  // ------------------------------------------------------------ user profile

  userProfile(): CoworkUserProfile {
    return { ...(this.load().userProfile ?? {}) };
  }

  saveUserProfile(patch: CoworkUserProfile): CoworkUserProfile {
    const data = this.load();
    const clean = (value: unknown, max: number): string | undefined => {
      if (typeof value !== 'string' || !value.trim()) return undefined;
      const s = value.trim();
      return s.length > max ? s.slice(0, max) : s;
    };
    data.userProfile = {
      name: clean(patch.name, 80),
      about: clean(patch.about, 2_000),
      preferences: clean(patch.preferences, 2_000),
    };
    this.save();
    return { ...data.userProfile };
  }

  // ------------------------------------------------------- autonomy layer

  // Missions: long-running autonomous jobs worked in bounded sessions.

  missions(conversationId?: string): CoworkMission[] {
    const all = [...this.load().missions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return conversationId ? all.filter((m) => m.conversationId === conversationId) : all;
  }

  getMission(id: string): CoworkMission | undefined {
    return this.load().missions.find((m) => m.id === id);
  }

  createMission(input: { conversationId: string; agentId: string; goal: string; criteria: string[]; maxTurns?: number; budgetUsd?: number; reserveUsd?: number }): CoworkMission {
    const data = this.load();
    if (!data.conversations.some((c) => c.id === input.conversationId)) throw new Error('Conversation not found');
    if (!data.agents.some((a) => a.id === input.agentId)) throw new Error('Unknown agent for mission');
    const goal = input.goal.trim();
    if (!goal) throw new Error('Mission goal is required');
    const criteria = Array.isArray(input.criteria) ? input.criteria.map((c) => String(c).trim()).filter(Boolean) : [];
    const mission: CoworkMission = {
      id: `cm-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      conversationId: input.conversationId,
      agentId: input.agentId,
      goal: goal,
      criteria,
      ...(criteria.length > 0 ? { criteriaMet: criteria.map(() => false) } : {}),
      status: 'running',
      progress: '',
      guidance: [],
      turns: 0,
      maxTurns: Math.max(1, Math.min(this.options?.missionSessions?.() ?? Number.MAX_SAFE_INTEGER, Math.floor(input.maxTurns ?? this.options?.missionSessions?.() ?? Number.MAX_SAFE_INTEGER))),
      // Absent means "draw from the conversation pool without its own ceiling",
      // not "unlimited": the pool the mission draws from is finite either way.
      budget:
        input.budgetUsd !== undefined && Number.isFinite(input.budgetUsd) && input.budgetUsd > 0
          ? {
              maxCostUsd: Math.max(0.01, Math.round(input.budgetUsd * 100) / 100),
              ...(input.reserveUsd !== undefined && Number.isFinite(input.reserveUsd) && input.reserveUsd > 0
                ? { reserveUsd: Math.round(input.reserveUsd * 100) / 100 }
                : {}),
            }
          : undefined,
      nextWakeAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    data.missions.push(mission);
    this.save();
    return mission;
  }

  updateMission(id: string, patch: Partial<Omit<CoworkMission, 'id' | 'createdAt'>>): CoworkMission | undefined {
    const data = this.load();
    const mission = data.missions.find((m) => m.id === id);
    if (!mission) return undefined;
    Object.assign(mission, patch);
    this.save();
    return mission;
  }

  /** Pause an active or blocked mission until the user explicitly resumes it. */
  pauseMission(id: string): CoworkMission | undefined {
    const mission = this.getMission(id);
    if (!mission || (mission.status !== 'running' && mission.status !== 'blocked')) return undefined;
    return this.updateMission(id, { status: 'paused', nextWakeAt: undefined });
  }

  /** Resume a paused or blocked mission, optionally attaching new user guidance. */
  resumeMission(id: string, guidance?: string): CoworkMission | undefined {
    const mission = this.getMission(id);
    if (!mission || (mission.status !== 'paused' && mission.status !== 'blocked')) return undefined;
    const clean = guidance?.trim();
    return this.updateMission(id, {
      status: 'running',
      blockers: undefined,
      guidance: clean ? [...mission.guidance, clean] : mission.guidance,
      nextWakeAt: new Date().toISOString(),
    });
  }

  /** Cancel = terminal; finished missions stay for the transcript/history. */
  cancelMission(id: string): boolean {
    const mission = this.getMission(id);
    if (!mission || (mission.status !== 'running' && mission.status !== 'paused' && mission.status !== 'blocked')) return false;
    this.updateMission(id, { status: 'cancelled', finishedAt: new Date().toISOString(), nextWakeAt: undefined });
    return true;
  }

  // Sub-agents: ephemeral, mission-scoped workers spawned by a cowork agent.

  subAgents(filter?: { conversationId?: string; missionId?: string }): SubAgentInstance[] {
    let all = [...this.load().subAgents].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (filter?.conversationId) all = all.filter((instance) => instance.conversationId === filter.conversationId);
    if (filter?.missionId) all = all.filter((instance) => instance.missionId === filter.missionId);
    return all;
  }

  getSubAgent(id: string): SubAgentInstance | undefined {
    return this.load().subAgents.find((instance) => instance.id === id);
  }

  /**
   * Record a spawned sub-agent. Authority fields (depth, granted budget,
   * permissions) are trusted as given because only the host's spawn path
   * computes them — this method validates provenance, never authority.
   */
  createSubAgent(input: {
    conversationId: string;
    threadId?: string;
    missionId?: string;
    parentAgentId: string;
    rootAgentId: string;
    spawnedBy: { agentId: string; reason: string; requestId?: string };
    depth: number;
    maxDepth: number;
    grantedBudget?: SubAgentInstance['grantedBudget'];
    permissions: SubAgentPermissions;
    skills: string[];
    role: string;
    objective: string;
    background?: boolean;
    provider?: string;
    model?: string;
    effort?: CoworkAgent['effort'];
    maxRuntimeMinutes?: number;
  }): SubAgentInstance {
    const data = this.load();
    if (!data.conversations.some((c) => c.id === input.conversationId)) throw new Error('Conversation not found');
    if (input.missionId !== undefined && !data.missions.some((m) => m.id === input.missionId)) throw new Error('Mission not found');
    const parentKnown = data.agents.some((a) => a.id === input.parentAgentId) || data.subAgents.some((instance) => instance.id === input.parentAgentId);
    if (!parentKnown) throw new Error('Unknown parent for sub-agent');
    const role = input.role.trim();
    const objective = input.objective.trim();
    if (!role || !objective) throw new Error('Sub-agent role and objective are required');
    const reason = input.spawnedBy.reason.trim();
    if (!reason) throw new Error('Sub-agent spawn reason is required');
    const instance: SubAgentInstance = {
      id: `csa-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      conversationId: input.conversationId,
      ...(input.threadId ? { threadId: input.threadId } : {}),
      ...(input.missionId !== undefined ? { missionId: input.missionId } : {}),
      parentAgentId: input.parentAgentId,
      rootAgentId: input.rootAgentId,
      spawnedBy: { agentId: input.spawnedBy.agentId, reason: reason, ...(input.spawnedBy.requestId ? { requestId: input.spawnedBy.requestId } : {}) },
      depth: input.depth,
      maxDepth: input.maxDepth,
      ...(input.grantedBudget !== undefined ? { grantedBudget: input.grantedBudget } : {}),
      permissions: { ...input.permissions },
      skills: [...new Set(input.skills.map((skill) => String(skill).trim()).filter(Boolean))],
      role: role,
      objective: objective,
      ...(input.background ? { background: true } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.effort ? { effort: input.effort } : {}),
      ...(input.maxRuntimeMinutes !== undefined ? { maxRuntimeMinutes: input.maxRuntimeMinutes } : {}),
      status: 'starting',
      createdAt: new Date().toISOString(),
    };
    data.subAgents.push(instance);
    this.save();
    return instance;
  }

  updateSubAgent(id: string, patch: Partial<Omit<SubAgentInstance, 'id' | 'createdAt'>>): SubAgentInstance | undefined {
    const data = this.load();
    const instance = data.subAgents.find((candidate) => candidate.id === id);
    if (!instance) return undefined;
    Object.assign(instance, patch);
    this.save();
    return instance;
  }

  // Follow-ups: an agent's own scheduled wake-ups.

  appReviewState(agentId: string): AppReviewState {
    const state = this.load().appReviewState?.[agentId];
    return {
      ...state,
      checkedAt: typeof state?.checkedAt === 'string' && Number.isFinite(Date.parse(state.checkedAt)) ? state.checkedAt : '',
      findings: Array.isArray(state?.findings) ? state.findings.filter(item => item && typeof item.key === 'string' && typeof item.fingerprint === 'string' && typeof item.widgetId === 'string') : [],
    };
  }

  saveAppReviewState(agentId: string, state: AppReviewState): void {
    if (!this.getAgent(agentId)) return;
    (this.load().appReviewState ??= {})[agentId] = { ...state, findings: [...state.findings] };
    this.save();
  }

  addFollowUp(input: { conversationId: string; agentId: string; note: string; dueAt: string }): CoworkFollowUp {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation || !conversation.memberIds.includes(input.agentId)) throw new Error('Follow-up agent is not in this conversation');
    const note = input.note.trim();
    if (!note) throw new Error('Follow-up note is required');
    if (!Number.isFinite(Date.parse(input.dueAt))) throw new Error('Follow-up due date is invalid');
    const existing = data.followUps.find((item) => item.conversationId === input.conversationId && item.agentId === input.agentId && taskKey(item.note) === taskKey(note));
    if (existing) return existing;
    const followUp: CoworkFollowUp = {
      id: `cf-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      conversationId: input.conversationId,
      agentId: input.agentId,
      note: note,
      dueAt: input.dueAt,
      createdAt: new Date().toISOString(),
    };
    data.followUps.push(followUp);
    this.save();
    return followUp;
  }

  listFollowUps(): CoworkFollowUp[] {
    return [...this.load().followUps];
  }

  dueFollowUps(now = Date.now()): CoworkFollowUp[] {
    return this.load().followUps.filter((f) => Date.parse(f.dueAt) <= now);
  }

  takeFollowUp(id: string): CoworkFollowUp | undefined {
    const data = this.load();
    const followUp = data.followUps.find((f) => f.id === id);
    if (!followUp) return undefined;
    data.followUps = data.followUps.filter((f) => f.id !== id);
    this.save();
    return followUp;
  }

  // Inbox: agent-to-agent mail, delivered on the recipient's next wake-up.

  addInbox(input: { fromAgentId: string; toAgentId: string; conversationId: string; text: string }): CoworkInboxMessage {
    const data = this.load();
    if (!data.agents.some((agent) => agent.id === input.fromAgentId)) throw new Error('Unknown inbox sender');
    if (!data.agents.some((agent) => agent.id === input.toAgentId)) throw new Error('Unknown inbox recipient');
    if (!data.conversations.some((conversation) => conversation.id === input.conversationId)) throw new Error('Unknown inbox conversation');
    const text = input.text.trim();
    if (!text) throw new Error('Inbox message is required');
    const existing = data.inbox.find((item) => !item.deliveredAt && item.fromAgentId === input.fromAgentId && item.toAgentId === input.toAgentId && item.conversationId === input.conversationId && taskKey(item.text) === taskKey(text));
    if (existing) return existing;
    const message: CoworkInboxMessage = {
      id: `ci-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      fromAgentId: input.fromAgentId,
      toAgentId: input.toAgentId,
      conversationId: input.conversationId,
      text: text,
      createdAt: new Date().toISOString(),
    };
    data.inbox.push(message);
    this.save();
    return message;
  }

  /** Undelivered mail for one agent. Accepts the id or the display name. */
  inboxFor(agentIdOrName: string): CoworkInboxMessage[] {
    const data = this.load();
    const agentId = data.agents.find((agent) => agent.id === agentIdOrName || agent.name.toLowerCase() === agentIdOrName.toLowerCase())?.id ?? agentIdOrName;
    return data.inbox.filter((message) => !message.deliveredAt && message.toAgentId === agentId);
  }

  markInboxDelivered(ids: string[]): void {
    const data = this.load();
    const now = new Date().toISOString();
    for (const message of data.inbox) {
      if (ids.includes(message.id) && !message.deliveredAt) message.deliveredAt = now;
    }
    this.save();
  }

  /** Inbox mail old enough to deliver proactively by the ticker. */
  dueInbox(now = Date.now(), graceMs = 20_000): CoworkInboxMessage[] {
    return this.load().inbox.filter((m) => !m.deliveredAt && now - Date.parse(m.createdAt) >= graceMs);
  }

  // Chief-to-teammate delegation tracking: durable oversight + automatic report-back.

  addDelegation(input: {
    fromAgentId: string;
    originConversationId: string;
    toAgentId: string;
    targetConversationId: string;
    brief: string;
    inboxId?: string;
  }): CoworkDelegationRecord {
    const data = this.load();
    const list = (data.delegations ??= []);
    const now = new Date().toISOString();
    const record: CoworkDelegationRecord = {
      id: `cd-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      fromAgentId: input.fromAgentId,
      originConversationId: input.originConversationId,
      toAgentId: input.toAgentId,
      targetConversationId: input.targetConversationId,
      brief: input.brief.trim().slice(0, 2000),
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      ...(input.inboxId ? { inboxId: input.inboxId } : {}),
    };
    list.push(record);
    if (list.length > 200) list.splice(0, list.length - 200);
    this.save();
    return record;
  }

  getDelegation(id: string): CoworkDelegationRecord | undefined {
    return (this.load().delegations ?? []).find((d) => d.id === id);
  }

  updateDelegation(
    id: string,
    patch: Partial<
      Pick<
        CoworkDelegationRecord,
        'status' | 'settledAt' | 'resultSummary' | 'artifactIds' | 'openRequestId' | 'error' | 'reportedToChiefAt' | 'retryCount'
      >
    >,
  ): CoworkDelegationRecord | undefined {
    const data = this.load();
    const rec = (data.delegations ?? []).find((d) => d.id === id);
    if (!rec) return undefined;
    Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
    this.save();
    return rec;
  }

  delegations(filter?: {
    fromAgentId?: string;
    toAgentId?: string;
    originConversationId?: string;
    targetConversationId?: string;
    activeOnly?: boolean;
  }): CoworkDelegationRecord[] {
    const list = this.load().delegations ?? [];
    return list.filter((d) => {
      if (filter?.fromAgentId && d.fromAgentId !== filter.fromAgentId) return false;
      if (filter?.toAgentId && d.toAgentId !== filter.toAgentId) return false;
      if (filter?.originConversationId && d.originConversationId !== filter.originConversationId) return false;
      if (filter?.targetConversationId && d.targetConversationId !== filter.targetConversationId) return false;
      if (filter?.activeOnly && !['queued', 'running', 'waiting_user'].includes(d.status)) return false;
      return true;
    });
  }

  // Files: durable, server-owned copies shown in Cowork and delivered to Telegram.

  private artifactDir(conversationId: string): string {
    return path.join(path.dirname(this.file()), 'artifacts', conversationId);
  }

  addArtifact(input: { id?: string; conversationId: string; agentId?: string; name: string; mime?: string; dataBase64: string }): CoworkArtifact {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation) throw new Error('Artifact conversation not found');
    if (input.agentId && !data.agents.some((agent) => agent.id === input.agentId)) throw new Error('Artifact agent not found');
    const name = safeArtifactName(input.name);
    const bytes = Buffer.from(String(input.dataBase64 ?? '').replace(/\s+/g, ''), 'base64');
    if (bytes.length === 0) throw new Error('Artifact is empty');
    const limit = this.options?.maxFileBytes?.() ?? null;
    if (limit !== null && bytes.length > limit) throw new Error('Artifact exceeds your selected file-size limit.');
    const id = input.id && /^[a-z0-9-]{8,80}$/i.test(input.id) ? input.id : `cf-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    const storageName = `${id}-${name}`;
    const dir = this.artifactDir(conversation.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, storageName), bytes);
    // Keep the existing private-computer exchange format so receive_file can
    // import files attached by the user or Telegram as well as agent exports.
    const artifact: CoworkArtifact = {
      id,
      conversationId: conversation.id,
      agentId: input.agentId,
      name,
      mime: artifactMime(name, input.mime),
      size: bytes.length,
      storageName,
      createdAt: new Date().toISOString(),
    };
    data.artifacts = data.artifacts.filter((candidate) => candidate.id !== id);
    data.artifacts.push(artifact);
    this.save();
    return artifact;
  }

  artifacts(conversationId: string): CoworkArtifact[] {
    return this.load().artifacts.filter((artifact) => artifact.conversationId === conversationId);
  }

  addArtifactFile(input: { id?: string; conversationId: string; agentId?: string; name: string; mime?: string; sourcePath: string }): CoworkArtifact {
    const data=this.load();
    if (!this.getConversation(input.conversationId)) throw new Error('Artifact conversation not found.');
    if (input.agentId && !this.getAgent(input.agentId)) throw new Error('Artifact agent not found.');
    const size=statSync(input.sourcePath).size, limit=this.options?.maxFileBytes?.() ?? null;
    if (limit!==null && size>limit) throw new Error('Artifact exceeds your selected file-size limit.');
    const id=input.id && /^[\w-]{8,100}$/.test(input.id)?input.id:`cf-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    const prior=this.getArtifact(id); if (prior) { if(prior.conversationId!==input.conversationId)throw new Error('Artifact belongs to another conversation.');return prior; }
    const name=safeArtifactName(input.name), storageName=`${id}-${name}`,dir=this.artifactDir(input.conversationId);
    mkdirSync(dir,{recursive:true});copyFileSync(input.sourcePath,path.join(dir,storageName));
    const artifact:CoworkArtifact={id,conversationId:input.conversationId,agentId:input.agentId,name,mime:artifactMime(name,input.mime),size,storageName,createdAt:new Date().toISOString()};
    data.artifacts.push(artifact);this.save();return artifact;
  }
  assertArtifactSize(size:number):void{const limit=this.options?.maxFileBytes?.()??null;if(limit!==null&&size>limit)throw new Error('File exceeds your selected file-size limit.');}

  getArtifact(id: string): CoworkArtifact | undefined {
    return this.load().artifacts.find((artifact) => artifact.id === id);
  }

  artifactPath(id: string): string | undefined {
    const artifact = this.getArtifact(id);
    // Generated names keep the user's readable filename, including spaces and Unicode.
    // Reject path separators, Windows device/stream syntax and escapes, rather than
    // rejecting ordinary names that addArtifact already safely stored.
    if (!artifact || !/^[\w-]+$/.test(artifact.conversationId) || !artifact.storageName || /[\x00-\x1f<>:"/\\|?*]/.test(artifact.storageName)) return undefined;
    const directory = path.resolve(this.artifactDir(artifact.conversationId));
    const candidate = path.resolve(directory, artifact.storageName);
    if (path.dirname(candidate) !== directory) return undefined;
    return existsSync(candidate) ? candidate : undefined;
  }

  // Widgets: small persisted cards the team pins to the cowork panel.

  widgets(conversationId: string): CoworkWidget[] {
    return this.load().widgets
      .filter((widget) => !widget.archivedAt && (widget.conversationId === conversationId || widget.shared))
      .sort((a, b) => (a.order ?? Date.parse(a.createdAt)) - (b.order ?? Date.parse(b.createdAt)) || a.createdAt.localeCompare(b.createdAt));
  }

  getWidget(id: string): CoworkWidget | undefined {
    return this.load().widgets.find((widget) => widget.id === id);
  }

  /** Create or update a widget. Updating matches by id or by case-insensitive title. */
  saveWidget(input: { id?: string; createNew?: boolean; conversationId: string; title: string; icon?: string; kind: CoworkWidgetKind; data: unknown; shared?: boolean; order?: number; createdByAgentId?: string; allowOtherAuthors?: boolean }): CoworkWidget {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation) throw new Error('Widget conversation not found');
    if (input.createdByAgentId && !data.agents.some((agent) => agent.id === input.createdByAgentId)) throw new Error('Widget author not found');
    if (input.createdByAgentId && !conversation.memberIds.includes(input.createdByAgentId)) throw new Error('Widget author is not in this conversation');
    const title = String(input.title ?? '').trim();
    if (!title) throw new Error('Widget title is required');
    const kind: CoworkWidgetKind = COWORK_WIDGET_KINDS.includes(input.kind) ? input.kind : 'text';
    const existing = data.widgets.find((widget) => widget.conversationId === input.conversationId && (input.id ? widget.id === input.id : !input.createNew && taskKey(widget.title) === taskKey(title)));
    if (input.id && !existing) throw new Error('Widget not found in this conversation');
    if (existing && input.createdByAgentId && existing.createdByAgentId !== input.createdByAgentId && !input.allowOtherAuthors) throw new Error('Widget belongs to another teammate');
    const appInput = kind === 'app' && existing?.kind === 'app' ? { ...existing.data, ...(input.data as Record<string, unknown>) } : input.data;
    const sanitized = sanitizeWidgetData(kind, appInput);
    const now = new Date().toISOString();
    if (existing) {
      existing.title = title;
      existing.icon = typeof input.icon === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(input.icon) ? input.icon : existing.icon;
      existing.kind = kind;
      existing.data = sanitized;
      if (input.shared !== undefined) existing.shared = input.shared;
      if (Number.isFinite(input.order)) existing.order = input.order;
      existing.archivedAt = undefined;
      existing.stateRevision = (existing.stateRevision ?? 0) + 1;
      // The author is durable provenance. A chief or the user may refresh a
      // card, but that must not silently transfer its ownership.
      existing.updatedAt = now;
      this.save(true);
      return existing;
    }
    const widget: CoworkWidget = {
      id: `cw-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      conversationId: input.conversationId,
      title,
      icon: typeof input.icon === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(input.icon) ? input.icon : undefined,
      kind,
      data: sanitized,
      shared: input.shared === true,
      order: Number.isFinite(input.order) ? input.order : undefined,
      stateRevision: 0,
      createdByAgentId: input.createdByAgentId,
      createdAt: now,
      updatedAt: now,
    };
    data.widgets.push(widget);
    this.save(true);
    return widget;
  }

  /** Delete a widget. `agentId` restricts deletion to the author's own widgets. */
  deleteWidget(id: string, agentId?: string): boolean {
    const data = this.load();
    const before = data.widgets.length;
    data.widgets = data.widgets.filter((widget) => widget.id !== id || (agentId !== undefined && widget.createdByAgentId !== agentId));
    if (data.widgets.length === before) return false;
    this.save(true);
    return true;
  }

  archiveWidget(id: string, restore = false): CoworkWidget {
    const widget = this.getWidget(id);
    if (!widget) throw new Error('Widget not found');
    widget.archivedAt = restore ? undefined : new Date().toISOString();
    this.save(true);
    return widget;
  }

  updateWidgetState(id: string, patch: unknown, revision?: number): CoworkWidget {
    const widget = this.getWidget(id);
    if (!widget || widget.archivedAt || widget.kind !== 'app') throw new Error('Widget app not found');
    if (revision !== undefined && revision !== (widget.stateRevision ?? 0)) throw new Error('Widget state changed; try again');
    widget.data['state'] = widgetState({ ...(widget.data['state'] as Record<string, unknown>), ...widgetState(patch) });
    widget.stateRevision = (widget.stateRevision ?? 0) + 1;
    widget.updatedAt = new Date().toISOString();
    this.save(true);
    return widget;
  }

  // To-do list: one shared checklist per conversation, owned item-by-item.

  todos(conversationId: string): CoworkTodo[] {
    return this.load().todos.filter((todo) => todo.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  addTodo(input: { conversationId: string; agentId: string; text: string }): CoworkTodo {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation?.memberIds.includes(input.agentId)) throw new Error('Todo owner is not in this conversation');
    const text = input.text.trim();
    if (!text) throw new Error('Todo text is required');
    const existing = data.todos.find((todo) => todo.conversationId === input.conversationId && todo.agentId === input.agentId && taskKey(todo.text) === taskKey(text));
    if (existing) return existing;
    const now = new Date().toISOString();
    const todo: CoworkTodo = { id: `ct-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`, conversationId: input.conversationId, agentId: input.agentId, text: text, status: 'pending', createdAt: now, updatedAt: now };
    data.todos.push(todo);
    this.save();
    return todo;
  }

  updateTodo(id: string, agentId: string, patch: { status?: CoworkTodo['status']; note?: string }): CoworkTodo | undefined {
    const todo = this.load().todos.find((candidate) => candidate.id === id && candidate.agentId === agentId);
    if (!todo) return undefined;
    if (patch.status) todo.status = patch.status;
    if (patch.note !== undefined) todo.note = patch.note.trim() || undefined;
    todo.updatedAt = new Date().toISOString();
    this.save();
    return todo;
  }

  removeTodo(id: string, agentId: string): boolean {
    const data = this.load();
    const before = data.todos.length;
    data.todos = data.todos.filter((todo) => todo.id !== id || todo.agentId !== agentId);
    if (data.todos.length === before) return false;
    this.save();
    return true;
  }

  recordWork(input: Omit<CoworkWorkEntry, 'ts'>): void {
    const data = this.load();
    const output = input.output.length > 16_000 ? `${input.output.slice(0, 16_000)}\n…[truncated]` : input.output;
    data.workLog.push({ ...input, output, ts: new Date().toISOString() });
    let total = 0;
    for (const entry of data.workLog) {
      if (entry.conversationId === input.conversationId) total++;
    }
    if (total > 200) {
      let drop = total - 200;
      data.workLog = data.workLog.filter((entry) => {
        if (entry.conversationId !== input.conversationId || drop <= 0) return true;
        drop--;
        return false;
      });
    }
    this.save();
  }

  workLog(conversationId: string, agentId: string): CoworkWorkEntry[] {
    return this.load().workLog.filter((entry) => entry.conversationId === conversationId && entry.agentId === agentId);
  }

  workHistory(conversationId: string, threadId: string | null = null): CoworkWorkEntry[] {
    return this.load().workLog.filter((entry) => entry.conversationId === conversationId && (entry.threadId ?? null) === threadId);
  }

  contextCheckpoint(conversationId: string, agentId: string, threadId?: string): CoworkContextCheckpoint | undefined {
    const entry = this.load().contextCheckpoints?.find(item => item.conversationId === conversationId && item.agentId === agentId && item.threadId === threadId);
    return entry ? { ...entry } : undefined;
  }

  nativeCodexSession(key: string): CoworkNativeSession | undefined {
    const session = this.load().nativeCodexSessions?.[key];
    return session && typeof session.threadId === 'string' && typeof session.cwd === 'string' && Array.isArray(session.admittedCalls) && Array.isArray(session.historyKeys) ? structuredClone(session) : undefined;
  }

  saveNativeCodexSession(key: string, session: CoworkNativeSession): void {
    (this.load().nativeCodexSessions ??= {})[key] = structuredClone(session);
    this.save();
  }

  clearNativeCodexSession(key: string): void {
    const sessions = this.load().nativeCodexSessions;
    if (sessions && key in sessions) {
      delete sessions[key];
      this.save();
    }
  }

  saveContextCheckpoint(input: Omit<CoworkContextCheckpoint, 'updatedAt'>): void {
    const data = this.load();
    if (!data.conversations.some(item => item.id === input.conversationId) || !data.agents.some(item => item.id === input.agentId)) return;
    const entries = data.contextCheckpoints ??= [];
    const index = entries.findIndex(item => item.conversationId === input.conversationId && item.agentId === input.agentId && item.threadId === input.threadId);
    if (index >= 0 && entries[index]!.throughSeq > input.throughSeq) return;
    const entry = { ...input, summary: input.summary, updatedAt: new Date().toISOString() };
    if (index >= 0) entries[index] = entry;
    else entries.push(entry);
    this.save();
  }

  private invalidateContext(conversationId: string, threadId: string | undefined, seq: number): void {
    const data = this.load();
    data.contextCheckpoints = data.contextCheckpoints?.filter(entry => entry.conversationId !== conversationId || entry.threadId !== threadId || entry.throughSeq < seq);
  }

  // Interactive cards: user questions, capability permission, recommendations.

  requests(conversationId: string): CoworkRequest[] {
    return this.load().requests.filter((request) => request.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  getRequest(id: string): CoworkRequest | undefined {
    return this.load().requests.find((request) => request.id === id);
  }

  addRequest(input: { conversationId: string; agentId: string; kind: CoworkRequest['kind']; title: string; detail: string; browserAuth?: BrowserAuthCard; appAction?: CoworkAppAction; appConnection?: AppSuggestion; options?: string[]; recommended?: string; permission?: CoworkRequest['permission']; localAccess?: CoworkLocalAccessMeta; credential?: CoworkRequestCredential; desktopHandoff?: boolean; delegatedGate?: CoworkRequest['delegatedGate'] }): CoworkRequest {
    const data = this.load();
    const conversation = data.conversations.find((candidate) => candidate.id === input.conversationId);
    if (!conversation?.memberIds.includes(input.agentId)) throw new Error('Requesting agent is not in this conversation');
    const title = input.title.trim();
    const detail = input.detail.trim();
    if (!title || !detail) throw new Error('Request title and detail are required');
    if (input.kind === 'permission' && !input.permission) throw new Error('Permission type is required');
    const browserAuth = input.kind === 'browser-auth' ? sanitizeBrowserAuth(input.browserAuth) : undefined;
    if (input.kind === 'browser-auth' && !browserAuth) throw new Error('A verified website form is required.');
    const credential = input.kind === 'credential' ? sanitizeCredentialMeta(input.credential) : undefined;
    if (input.kind === 'credential' && !credential) throw new Error('Credential requests need a provider and a base URL (or an existing connection to re-authorize)');
    const appAction = input.appAction === undefined ? undefined : sanitizeAppAction(input.appAction);
    if (input.appAction !== undefined && (input.kind !== 'recommendation' || !appAction)) throw new Error('Invalid app action review');
    const localAccess = input.kind === 'permission' ? sanitizeLocalAccessMeta(input.localAccess) : undefined;
    const requestOptions = [...new Set((input.options ?? []).map((option) => String(option).trim()).filter(Boolean))];
    const recommended = input.kind === 'question' && input.recommended !== undefined && requestOptions.includes(String(input.recommended).trim()) ? String(input.recommended).trim() : undefined;
    const request: CoworkRequest = {
      id: `cr-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
      conversationId: input.conversationId,
      agentId: input.agentId,
      kind: input.kind,
      title: title,
      detail: detail,
      appAction,
      appConnection: input.appConnection,
      options: requestOptions,
      ...(recommended ? { recommended } : {}),
      permission: input.permission,
      ...(localAccess ? { localAccess } : {}),
      credential,
      browserAuth,
      desktopHandoff: input.kind === 'question' && input.desktopHandoff === true ? true : undefined,
      ...(input.delegatedGate ? { delegatedGate: input.delegatedGate } : {}),
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    data.requests.push(request);
    this.save();
    // Wake background phones even when no foreground stream is subscribed.
    try { this.options?.onNotification?.(request.conversationId); } catch { /* notification failure cannot undo a saved request */ }
    return request;
  }

  updateCredentialRequest(id: string, agentId: string, conversationId: string, input: { title: string; detail: string; credential: CoworkRequestCredential }): CoworkRequest {
    const request = this.getRequest(id);
    if (!request || request.agentId !== agentId || request.conversationId !== conversationId || request.kind !== 'credential' || request.status !== 'open' || request.hiddenAt)
      throw Error('Select an open credential card belonging to this teammate and conversation.');
    const credential = sanitizeCredentialMeta(input.credential);
    if (!credential || !input.title.trim() || !input.detail.trim()) throw Error('Complete the connection settings before updating its card.');
    request.title = input.title.trim(); request.detail = input.detail.trim(); request.credential = credential;
    this.save();
    return request;
  }

  appPermissions(): CoworkAppPermission[] {
    return [...(this.load().appPermissions ?? [])];
  }

  appConnections(agentId: string): CoworkAppConnection[] {
    return (this.load().appConnections ?? []).filter(connection => connection.agentId === agentId);
  }

  appAccountAssigned(agentId: string, service: string, accountId: string): boolean {
    return this.appConnections(agentId).some(connection => connection.service === service && connection.accountId === accountId);
  }

  /** Called only after an authenticated user connects or assigns an owned account. */
  assignAppAccount(agentId: string, service: string, accountId: string): void {
    if (!this.getAgent(agentId) || !sanitizeAppAction({ service, accountId, tool: 'connection', args: {} })) throw new Error('Invalid teammate app connection.');
    if (this.appAccountAssigned(agentId, service, accountId)) return;
    (this.load().appConnections ??= []).push({ agentId, service, accountId, createdAt: new Date().toISOString() });
    this.save();
  }

  unassignAppAccount(agentId: string, accountId: string): void {
    const data = this.load();
    data.appConnections = data.appConnections?.filter(connection => connection.agentId !== agentId || connection.accountId !== accountId);
    data.appPermissions = data.appPermissions?.filter(permission => permission.agentId !== agentId || permission.accountId !== accountId);
    this.save();
  }

  recommendAppConnection(conversationId: string, agentId: string, suggestion: AppSuggestion): CoworkRequest {
    if (!/^[a-z0-9_-]{1,100}$/.test(suggestion.service) || !suggestion.name.trim() || !suggestion.reason.trim()) throw new Error('Choose an app and explain why it helps.');
    const existing = this.requests(conversationId).find(request => request.agentId === agentId && request.appConnection?.service === suggestion.service);
    if (existing) {
      if (existing.status === 'open' && suggestion.resumeWork && existing.appConnection && !existing.appConnection.resumeWork) {
        existing.appConnection.resumeWork = true;
        this.save();
      }
      return existing;
    }
    let logo: string | undefined;
    try { const url = new URL(suggestion.logo ?? ''); if (url.protocol === 'https:' && !url.username && !url.password) logo = url.href; } catch { /* use the built-in icon */ }
    const appConnection = { service: suggestion.service, name: suggestion.name, reason: suggestion.reason, logo, resumeWork: suggestion.resumeWork === true };
    return this.addRequest({ conversationId, agentId, kind: 'recommendation', title: `Connect ${appConnection.name}`, detail: appConnection.reason, appConnection });
  }

  recommendRoleApps(agentId: string): CoworkConversation | undefined {
    const agent = this.getAgent(agentId);
    if (!agent) return undefined;
    const suggestions = roleAppSuggestions(agent.tagline || agent.systemPrompt);
    if (!suggestions.length) return undefined;
    const conversation = this.listConversations().find(conv => conv.kind === 'dm' && conv.memberIds[0] === agentId) ?? this.saveConversation({ kind: 'dm', memberIds: [agentId] });
    for (const suggestion of suggestions) {
      if (!this.appConnections(agentId).some(connection => connection.service === suggestion.service)) this.recommendAppConnection(conversation.id, agentId, suggestion);
    }
    return conversation;
  }

  /** Seed a proactive welcome question card in a newly created agent's DM so
   *  the teammate immediately introduces itself with concrete A/B/C starting
   *  options instead of sitting silently in an empty chat. */
  seedAgentWelcome(agentId: string): CoworkConversation | undefined {
    const agent = this.getAgent(agentId);
    if (!agent) return undefined;
    const spec = buildAgentWelcomeSpec(agent);
    if (!spec) return undefined;
    const conversation =
      this.listConversations().find((conv) => conv.kind === 'dm' && conv.memberIds[0] === agentId) ??
      this.saveConversation({ kind: 'dm', memberIds: [agentId] });
    if (this.messages(conversation.id).some((m) => m.role === 'user')) return conversation;
    if (this.requests(conversation.id).some((r) => r.kind === 'question' && isAgentWelcomeTitle(r.title))) {
      return conversation;
    }
    this.addRequest({
      conversationId: conversation.id,
      agentId,
      kind: 'question',
      title: spec.title,
      detail: spec.detail,
      options: spec.options,
      recommended: spec.recommended,
    });
    return conversation;
  }

  appActionAllowed(agentId: string, action: Omit<CoworkAppAction, 'args'>): boolean {
    return this.appPermissions().some(permission => permission.agentId === agentId && permission.service === action.service && permission.accountId === action.accountId && permission.tool === action.tool);
  }

  /** Only the authenticated user's Always allow card action calls this. */
  allowAppActionForRequest(requestId: string): CoworkAppPermission {
    const request = this.getRequest(requestId);
    const action = request && coworkRequestAppAction(request);
    if (action && requiresMessageReview(action.service, action.tool)) throw new Error('Email messages require review each time');
    if (!request || request.status !== 'open' || !action || !this.getAgent(request.agentId) || !this.appAccountAssigned(request.agentId, action.service, action.accountId)) throw new Error('A complete open review for an assigned app is required');
    const data = this.load();
    const permissions = data.appPermissions ??= [];
    const existing = permissions.find(permission => permission.agentId === request.agentId && permission.service === action.service && permission.accountId === action.accountId && permission.tool === action.tool);
    if (existing) return existing;
    const permission: CoworkAppPermission = { id: `cap-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`, agentId: request.agentId, service: action.service, accountId: action.accountId, tool: action.tool, createdAt: new Date().toISOString() };
    permissions.push(permission);
    this.save();
    return permission;
  }

  revokeAppPermission(id: string): boolean {
    const data = this.load();
    const before = data.appPermissions?.length ?? 0;
    data.appPermissions = data.appPermissions?.filter(permission => permission.id !== id);
    if (before === (data.appPermissions?.length ?? 0)) return false;
    this.save();
    return true;
  }

  revokeAppAccountPermissions(accountId: string): void {
    const data = this.load();
    data.appPermissions = data.appPermissions?.filter(permission => permission.accountId !== accountId);
    data.appConnections = data.appConnections?.filter(connection => connection.accountId !== accountId);
    this.save();
  }

  resolveRequest(
    id: string,
    status: Exclude<CoworkRequest['status'], 'open'>,
    response?: string,
    review?: { args?: unknown; saveDraft?: boolean },
    meta?: { resolvedBy?: 'user' | 'chief'; resolvedByLabel?: string },
  ): CoworkRequest | undefined {
    const request = this.getRequest(id);
    if (!request || request.status !== 'open') return undefined;
    if (review) {
      const original = coworkRequestAppAction(request);
      if (!original || status !== 'accepted') throw new Error('Only an accepted app action can be edited');
      if (review.saveDraft && (original.service !== 'mail' || original.tool !== 'mail_send')) throw new Error('Save draft requires a native mailbox send proposal');
      const reviewed = sanitizeAppAction({ ...original, args: review.args === undefined ? original.args : review.args, tool: review.saveDraft ? 'mail_save_draft' : original.tool });
      if (!reviewed) throw new Error('Provide valid action fields (maximum 256 KiB)');
      request.reviewedAction = reviewed;
    }
    request.status = status;
    request.response = response?.trim() || undefined;
    if (meta?.resolvedBy) request.resolvedBy = meta.resolvedBy;
    if (meta?.resolvedByLabel?.trim()) request.resolvedByLabel = meta.resolvedByLabel.trim();
    request.resolvedAt = new Date().toISOString();
    this.save();
    return request;
  }

  removeRequestCard(id: string): CoworkRequest | undefined {
    const request = this.getRequest(id);
    if (!request || request.hiddenAt) return request;
    const now = new Date().toISOString();
    if (request.status === 'open') {
      request.status = 'dismissed';
      request.response = 'Cancelled by the user.';
      request.resolvedAt = now;
    }
    request.hiddenAt = now;
    this.save();
    return request;
  }

  markRequestTelegramNotified(id: string): CoworkRequest | undefined {
    const request = this.getRequest(id);
    if (!request || request.status !== 'open') return undefined;
    request.telegramNotifiedAt = new Date().toISOString();
    this.save();
    return request;
  }

  markRequestDiscordNotified(id: string): CoworkRequest | undefined {
    const request = this.getRequest(id);
    if (!request || request.status !== 'open') return undefined;
    request.discordNotifiedAt = new Date().toISOString();
    this.save();
    return request;
  }

  /** Open requests for a conversation, oldest first (Telegram/Discord pick the
   *  newest question to answer). */
  openRequests(conversationId: string): CoworkRequest[] {
    return this.load().requests.filter((r) => r.conversationId === conversationId && r.status === 'open');
  }

  // ------------------------------------------------- per-agent memory
  // Memory now lives in the shared MemoryStore (same architecture as the main
  // agent — typed entries, lifecycle, isolation). See cowork/memory.ts.

  appendMessage(conversationId: string, message: CoworkMessageInput): CoworkMessage {
    const data = this.load();
    if (!data.conversations.some((c) => c.id === conversationId)) throw new Error(`Conversation ${conversationId} not found`);
    const list = (data.messages[conversationId] ??= []);
    const id = message.id ?? `cm-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    if ((data.messageTombstones[conversationId] ?? []).some((entry) => entry.id === id)) {
      throw new Error(`Message ${id} was deleted`);
    }
    const existing = list.find((entry) => entry.id === id);
    if (existing) return existing;
    const changeSeq = this.nextChangeSeq(conversationId);
    // Citation edges and mentions are resolved, never trusted: the spread must
    // not carry unvalidated ids onto the stored message.
    const { referencedMessageIds: rawReferences, mentionedAgentIds: rawMentions, ...rest } = message;
    const stored: CoworkMessage = {
      ...rest,
      id,
      conversationId,
      seq: changeSeq,
      ts: message.ts ?? new Date().toISOString(),
      // A fresh send starts at revision 0 / attempt 0; only a real edit or retry
      // advances those counters, so the logical message is never duplicated.
      revision: 0,
      attempt: 0,
      status: message.status ?? (message.role === 'user' ? 'sending' : 'sent'),
      changeSeq,
    };
    const references = this.resolveReferences(list, id, rawReferences);
    if (references) stored.referencedMessageIds = references;
    const mentions = this.resolveMentions(conversationId, rawMentions);
    if (rawMentions !== undefined) stored.mentionedAgentIds = mentions ?? [];
    list.push(stored);
    if (list.length > MAX_MESSAGES_PER_CONVERSATION) {
      const tombstones = (data.messageTombstones[conversationId] ??= []);
      for (const evicted of list.splice(0, list.length - MAX_MESSAGES_PER_CONVERSATION)) {
        tombstones.push({ id: evicted.id, threadId: evicted.threadId, changeSeq });
      }
    }
    const conv = data.conversations.find((c) => c.id === conversationId);
    if (conv) conv.updatedAt = stored.ts;
    this.save();
    if (stored.role === 'agent') {
      try { this.options?.onNotification?.(conversationId); } catch { /* notification failure cannot undo a saved reply */ }
    }
    return stored;
  }
}

function sanitizeNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
}

function safeArtifactName(value: string): string {
  return (path.basename(String(value || 'file')).replace(/[\x00-\x1f<>:"/\\|?*]+/g, '-').trim() || 'file');
}

function artifactMime(name: string, supplied?: string): string {
  const known: Record<string, string> = {
    '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
    '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg',
    '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
    '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return known[path.extname(name).toLowerCase()] ?? (typeof supplied === 'string' && /^[\w.+-]+\/[\w.+-]+(?:;.*)?$/.test(supplied) ? supplied : 'application/octet-stream');
}

const AVATAR_SHAPES = new Set(['orb', 'cube', 'home-blob', 'diamond', 'pyramid', 'dot-orb', 'dot-block', 'dot-tip', 'dot-hexa', 'dot-nova', 'dot-dia', 'dot-penta', 'dot-luna', 'dot-plus', 'dot-pill']);
const LEGACY_AVATAR_SHAPES = new Map<string, CoworkAvatar['shape']>([
  ['jelly', 'orb'], ['cat', 'orb'], ['sprout', 'orb'], ['ufo', 'orb'],
  ['visor', 'cube'], ['antenna', 'cube'], ['bot', 'cube'],
  ['dot-blue', 'dot-block'], ['dot-mint', 'dot-hexa'], ['dot-orange', 'dot-penta'], ['dot-purple', 'dot-nova'],
]);
function sanitizeAvatar(value: unknown, fallback: CoworkAvatar | undefined): CoworkAvatar {
  // Legacy rosters stored avatars as bare strings/emoji: only a real object
  // can carry fields, and `in` on a primitive would throw.
  const raw: Record<string, unknown> = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const color = typeof raw['color'] === 'string' && /^#[0-9a-f]{6}$/i.test(raw['color']) ? raw['color'].toLowerCase() : fallback?.color ?? '#8f80ff';
  const suppliedShape = typeof raw['shape'] === 'string' ? raw['shape'] : '';
  const shape = AVATAR_SHAPES.has(suppliedShape) ? suppliedShape as CoworkAvatar['shape'] : LEGACY_AVATAR_SHAPES.get(suppliedShape) ?? fallback?.shape ?? 'orb';
  let imageUrl: string | undefined;
  if ('imageUrl' in raw) {
    const candidate = typeof raw['imageUrl'] === 'string' ? raw['imageUrl'].trim() : '';
    if (/^\/api\/cowork\/agents\/[\w-]+\/avatar(?:\?v=\d+)?$/.test(candidate)) {
      imageUrl = candidate;
    } else {
      imageUrl = undefined;
    }
  } else if (fallback?.imageUrl && /^\/api\/cowork\/agents\/[\w-]+\/avatar(?:\?v=\d+)?$/.test(fallback.imageUrl)) {
    imageUrl = fallback.imageUrl;
  }
  return imageUrl ? { color, shape, imageUrl } : { color, shape };
}

function sanitizeTelegram(value: unknown): CoworkTelegramConfig {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    enabled: raw['enabled'] === true,
    token: typeof raw['token'] === 'string' && raw['token'].trim() ? raw['token'].trim() : undefined,
    chatId: raw['chatId'] !== undefined && raw['chatId'] !== '' ? String(raw['chatId']) : undefined,
    chatTitle: typeof raw['chatTitle'] === 'string' ? raw['chatTitle'] : undefined,
    offset: Number.isSafeInteger(raw['offset']) && Number(raw['offset']) >= 0 ? Number(raw['offset']) : undefined,
  };
}

function sanitizeDiscord(value: unknown): CoworkDiscordConfig {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    enabled: raw['enabled'] === true,
    token: typeof raw['token'] === 'string' && raw['token'].trim() ? raw['token'].trim() : undefined,
    channelId: raw['channelId'] !== undefined && raw['channelId'] !== '' ? String(raw['channelId']) : undefined,
    channelName: typeof raw['channelName'] === 'string' ? raw['channelName'] : undefined,
  };
}

function sanitizeSchedule(value: unknown): CoworkSchedule | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const goal = String(raw['goal'] ?? '').trim();
  const calendarFields = sanitizeCalendarFields(raw);
  const every = defaultEveryForRecurrence(calendarFields, typeof raw['every'] === 'string' ? raw['every'] : undefined);
  if (!goal || (!every && !calendarFields.recurrence)) return undefined;
  return {
    every,
    goal,
    enabled: raw['enabled'] !== false,
    lastRunAt: typeof raw['lastRunAt'] === 'string' ? raw['lastRunAt'] : undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date().toISOString(),
    ...calendarFields,
  };
}

function randomId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
}

function cleanString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeFolderTag(value: unknown): CoworkFolderTag | undefined {
  const raw = (value ?? {}) as Record<string, unknown>;
  const folderPath = cleanString(raw['path'], 500);
  if (!folderPath) return undefined;
  return {
    id: typeof raw['id'] === 'string' && /^[\w-]{3,80}$/.test(raw['id']) ? raw['id'] : randomId('cfd'),
    path: folderPath,
    label: cleanString(raw['label'], 80) || path.basename(folderPath) || folderPath,
    agentId: cleanString(raw['agentId'], 80) || undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date().toISOString(),
  };
}

function sanitizeThread(value: unknown): CoworkThread | undefined {
  const raw = (value ?? {}) as Record<string, unknown>;
  const title = cleanString(raw['title'], 120);
  if (!title) return undefined;
  return {
    id: typeof raw['id'] === 'string' && /^[\w-]{3,80}$/.test(raw['id']) ? raw['id'] : randomId('cth'),
    title,
    topic: cleanString(raw['topic'], 1_000) || undefined,
    createdByAgentId: cleanString(raw['createdByAgentId'], 80) || undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date().toISOString(),
  };
}

/** Widget payloads are strict per kind: the UI renders them without HTML. */
function sanitizeWidgetData(kind: CoworkWidgetKind, value: unknown): Record<string, unknown> {
  if (kind === 'app') return sanitizeWidgetApp(value);
  const raw = (value ?? {}) as Record<string, unknown>;
  if (kind === 'stats') {
    const items = (Array.isArray(raw['items']) ? raw['items'] : []);
    return {
      items: items
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          return { label: cleanString(row['label'], 60), value: cleanString(row['value'], 120) };
        })
        .filter((row) => row.label),
    };
  }
  if (kind === 'list') {
    const items = (Array.isArray(raw['items']) ? raw['items'] : []);
    return {
      items: items
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          return { text: cleanString(row['text'], 200), done: row['done'] === true };
        })
        .filter((row) => row.text),
    };
  }
  if (kind === 'progress') {
    const percent = Math.round(Number(raw['value']));
    return { label: cleanString(raw['label'], 120), value: Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0 };
  }
  if (kind === 'links') {
    const items = (Array.isArray(raw['items']) ? raw['items'] : []);
    return {
      items: items
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          const url = sanitizeWidgetUrl(row['url']);
          const label = cleanString(row['label'], 80);
          if (!label || !/^https?:\/\//i.test(url)) return null;
          return { label, url };
        })
        .filter((row): row is { label: string; url: string } => Boolean(row)),
    };
  }
  if (kind === 'rich') {
    const items = (Array.isArray(raw['items']) ? raw['items'] : []).map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      const type = cleanString(row['type'], 16).toLowerCase();
      if (!['image', 'video', 'audio', 'file', 'link', 'map'].includes(type)) return null;
      const url = sanitizeWidgetUrl(row['url'] ?? row['src'] ?? row['href']);
      if (type === 'map') {
        const lat = sanitizeWidgetCoordinate(row['lat'], 85);
        const lon = sanitizeWidgetCoordinate(row['lon'] ?? row['lng'], 180);
        const q = cleanString(row['q'], 300);
        const imageUrl = sanitizeWidgetUrl(row['imageUrl']);
        const coordinates = lat !== undefined && lon !== undefined;
        if (!url && !coordinates && !q && !imageUrl) return null;
        const zoom = Number(row['zoom']);
        return {
          type, url,
          title: cleanString(row['title'] ?? row['name'] ?? row['label'], 120),
          caption: cleanString(row['caption'] ?? row['description'], 300),
          ...(coordinates ? { lat, lon } : {}),
          ...(Number.isFinite(zoom) && row['zoom'] !== null && row['zoom'] !== '' ? { zoom: Math.max(1, Math.min(19, Math.round(zoom))) } : {}),
          ...(q ? { q } : {}),
          ...(imageUrl ? { imageUrl } : {}),
        };
      }
      if (!url) return null;
      const size = Number(row['size']);
      return {
        type, url,
        title: cleanString(row['title'] ?? row['name'] ?? row['label'], 120),
        caption: cleanString(row['caption'] ?? row['description'], 300),
        mime: cleanString(row['mime'], 80),
        ...(type === 'video' && sanitizeWidgetUrl(row['poster']) ? { poster: sanitizeWidgetUrl(row['poster']) } : {}),
        ...(Number.isSafeInteger(size) && size >= 0 ? { size } : {}),
      };
    }).filter((item) => item !== null);
    const stats = (Array.isArray(raw['stats']) ? raw['stats'] : []).map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return { label: cleanString(row['label'], 60), value: cleanString(row['value'], 120) };
    }).filter((row) => row.label);
    const schedule = (Array.isArray(raw['schedule']) ? raw['schedule'] : []).map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return { label: cleanString(row['label'], 120), when: cleanString(row['when'], 120), note: cleanString(row['note'], 300), url: sanitizeWidgetUrl(row['url']) };
    }).filter((row) => row.label);
    return { text: cleanString(raw['text'], 64_000), items, stats, schedule };
  }
  return { text: cleanString(raw['text'], 64_000) };
}

function sanitizeWidgetCoordinate(value: unknown, limit: number): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && Math.abs(coordinate) <= limit ? coordinate : undefined;
}

/** Public HTTP media and existing artifact routes only; never executable URLs. */
function sanitizeWidgetUrl(value: unknown): string {
  const url = cleanString(value, 2_000);
  if (/^\/api\/cowork\/artifacts\/[\w-]+(?:\/preview)?(?:\?[^#\s]*)?(?:#[^\s]*)?$/.test(url)) return url;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password ? parsed.href : '';
  } catch { return ''; }
}

function sanitizeWidget(value: unknown): CoworkWidget | undefined {
  const raw = (value ?? {}) as Record<string, unknown>;
  const conversationId = cleanString(raw['conversationId'], 80);
  const title = cleanString(raw['title'], 120);
  if (!conversationId || !title) return undefined;
  const kind: CoworkWidgetKind = COWORK_WIDGET_KINDS.includes(raw['kind'] as CoworkWidgetKind) ? (raw['kind'] as CoworkWidgetKind) : 'text';
  return {
    id: typeof raw['id'] === 'string' && /^[\w-]{3,80}$/.test(raw['id']) ? raw['id'] : randomId('cw'),
    conversationId,
    title,
    icon: typeof raw['icon'] === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(raw['icon']) ? raw['icon'] : undefined,
    kind,
    data: sanitizeWidgetData(kind, raw['data']),
    shared: raw['shared'] === true,
    order: typeof raw['order'] === 'number' && Number.isFinite(raw['order']) ? raw['order'] : undefined,
    archivedAt: typeof raw['archivedAt'] === 'string' ? raw['archivedAt'] : undefined,
    stateRevision: typeof raw['stateRevision'] === 'number' ? raw['stateRevision'] : 0,
    createdByAgentId: cleanString(raw['createdByAgentId'], 80) || undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date().toISOString(),
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : new Date().toISOString(),
  };
}

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import type { ConnectedAppsProvider } from '../connections/provider.js';
import { isNativeMailRead } from '../connections/provider.js';
import { isBackgroundRead } from '../cowork/proactive-apps.js';

export type WorkflowTriggerType =
  | 'schedule'
  | 'manual'
  | 'app_event'
  | 'mail_received'
  | 'webhook'
  | 'inbox_message'
  | 'coding_finished';

export interface WorkflowAppEventPreset {
  id: string;
  appSlug: string;
  appName: string;
  eventKey: string;
  label: string;
  description: string;
  toolHints: string[];
  defaultArgs?: Record<string, unknown>;
}

/**
 * Curated read-only event presets for popular Connected Apps.
 * Any other connected Composio/Pikpam app also works via dynamic read-only
 * tool discovery (`eventKey: 'custom'` or `'new_item'`).
 */
export const WORKFLOW_APP_EVENT_PRESETS: WorkflowAppEventPreset[] = [
  {
    id: 'gmail:new_email',
    appSlug: 'gmail',
    appName: 'Gmail',
    eventKey: 'new_email',
    label: 'New email received',
    description: 'Fires when a new message arrives in Gmail.',
    toolHints: ['GMAIL_FETCH_EMAILS', 'GMAIL_LIST_MESSAGES', 'fetch_emails', 'list_messages'],
    defaultArgs: { max_results: 10 },
  },
  {
    id: 'slack:new_message',
    appSlug: 'slack',
    appName: 'Slack',
    eventKey: 'new_message',
    label: 'New channel message',
    description: 'Fires when a new message is posted in Slack.',
    toolHints: ['SLACK_FETCH_CONVERSATION_HISTORY', 'SLACK_LIST_MESSAGES', 'SLACK_SEARCH_MESSAGES', 'conversation_history'],
    defaultArgs: { limit: 15 },
  },
  {
    id: 'github:new_issue',
    appSlug: 'github',
    appName: 'GitHub',
    eventKey: 'new_issue',
    label: 'New issue opened',
    description: 'Fires when a new issue appears in your GitHub repositories.',
    toolHints: ['GITHUB_LIST_ISSUES', 'GITHUB_LIST_REPOSITORY_ISSUES', 'GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS', 'list_issues'],
    defaultArgs: { per_page: 10 },
  },
  {
    id: 'github:new_pr',
    appSlug: 'github',
    appName: 'GitHub',
    eventKey: 'new_pr',
    label: 'New pull request',
    description: 'Fires when a pull request is opened or updated.',
    toolHints: ['GITHUB_LIST_PULL_REQUESTS', 'list_pull_requests'],
    defaultArgs: { per_page: 10 },
  },
  {
    id: 'googlecalendar:new_event',
    appSlug: 'googlecalendar',
    appName: 'Google Calendar',
    eventKey: 'new_event',
    label: 'New or upcoming calendar event',
    description: 'Fires when a new calendar event is created or scheduled.',
    toolHints: ['GOOGLECALENDAR_EVENTS_LIST', 'GOOGLECALENDAR_FIND_EVENT', 'events_list', 'list_events'],
    defaultArgs: { maxResults: 10 },
  },
  {
    id: 'notion:page_updated',
    appSlug: 'notion',
    appName: 'Notion',
    eventKey: 'page_updated',
    label: 'Page or database updated',
    description: 'Fires when a Notion page or database item is created or edited.',
    toolHints: ['NOTION_SEARCH_NOTION_PAGE', 'NOTION_QUERY_DATABASE', 'search'],
    defaultArgs: { page_size: 10 },
  },
  {
    id: 'linear:new_issue',
    appSlug: 'linear',
    appName: 'Linear',
    eventKey: 'new_issue',
    label: 'New Linear issue',
    description: 'Fires when a new issue is created in Linear.',
    toolHints: ['LINEAR_LIST_LINEAR_ISSUES', 'LINEAR_GET_ALL_LINEAR_ISSUES', 'list_issues'],
    defaultArgs: { first: 10 },
  },
  {
    id: 'shopify:new_order',
    appSlug: 'shopify',
    appName: 'Shopify',
    eventKey: 'new_order',
    label: 'New store order',
    description: 'Fires when a new order is placed in Shopify.',
    toolHints: ['SHOPIFY_LIST_ORDERS', 'SHOPIFY_GET_ORDERS', 'list_orders'],
    defaultArgs: { limit: 10 },
  },
  {
    id: 'hubspot:new_contact',
    appSlug: 'hubspot',
    appName: 'HubSpot',
    eventKey: 'new_contact',
    label: 'New CRM contact / lead',
    description: 'Fires when a new contact or deal appears in HubSpot.',
    toolHints: ['HUBSPOT_LIST_CONTACTS', 'HUBSPOT_GET_CONTACTS', 'list_contacts'],
    defaultArgs: { limit: 10 },
  },
  {
    id: 'discord:new_message',
    appSlug: 'discord',
    appName: 'Discord',
    eventKey: 'new_message',
    label: 'New Discord message',
    description: 'Fires when a new message is posted in Discord.',
    toolHints: ['DISCORD_LIST_MESSAGES', 'DISCORD_GET_CHANNEL_MESSAGES', 'list_messages'],
    defaultArgs: { limit: 15 },
  },
  {
    id: 'googledrive:new_file',
    appSlug: 'googledrive',
    appName: 'Google Drive',
    eventKey: 'new_file',
    label: 'New or updated Drive file',
    description: 'Fires when a file is uploaded or changed in Google Drive.',
    toolHints: ['GOOGLEDRIVE_FIND_FILE', 'GOOGLEDRIVE_LIST_FILES', 'list_files'],
    defaultArgs: { pageSize: 10 },
  },
  {
    id: 'mail:new_email',
    appSlug: 'mail',
    appName: 'Mailbox',
    eventKey: 'new_email',
    label: 'New mailbox email',
    description: 'Fires when a new email arrives in your connected IMAP/Mailcow mailbox.',
    toolHints: ['mail_list'],
    defaultArgs: { limit: 10 },
  },
];

export interface WorkflowTriggerRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerType: WorkflowTriggerType;
  enabled: boolean;
  // App event config
  appSlug?: string;
  appName?: string;
  accountId?: string;
  appEvent?: string;
  toolSlug?: string;
  toolArgs?: Record<string, unknown>;
  pollIntervalMinutes: number;
  // Native trigger targets
  mailAccountId?: string;
  inboxRoomId?: string;
  projectPath?: string;
  // Webhook secret token
  webhookToken?: string;
  // Optional case-insensitive text/keyword filter
  filterText?: string;
  // Optional server-side autonomous fallback (when desktop app is closed)
  agentId?: string;
  goal?: string;
  // Runtime cursor & telemetry
  initialized?: boolean;
  seenIds?: string[];
  lastCheckedAt?: string;
  lastTriggeredAt?: string;
  lastError?: string;
  triggerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowTriggerEvent {
  id: string;
  triggerId: string;
  workflowId: string;
  workflowName: string;
  triggerType: WorkflowTriggerType;
  sourceLabel: string;
  summary: string;
  payloadText: string;
  firedAt: string;
}

export interface UpsertWorkflowTriggerInput {
  workflowId: string;
  workflowName: string;
  triggerType: WorkflowTriggerType;
  enabled: boolean;
  appSlug?: string;
  appName?: string;
  accountId?: string;
  appEvent?: string;
  toolSlug?: string;
  toolArgs?: Record<string, unknown>;
  pollIntervalMinutes?: number;
  mailAccountId?: string;
  inboxRoomId?: string;
  projectPath?: string;
  filterText?: string;
  agentId?: string;
  goal?: string;
}

interface StoredWorkflowTriggers {
  version: 1;
  triggers: WorkflowTriggerRecord[];
  events: WorkflowTriggerEvent[];
}

function emptyStore(): StoredWorkflowTriggers {
  return { version: 1, triggers: [], events: [] };
}

function shortToken(prefix: string, bytes = 18): string {
  return `${prefix}_${randomBytes(bytes).toString('hex')}`;
}

export function normalizeTriggerType(raw: string | undefined): WorkflowTriggerType {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'app_event' || s === 'app event' || s === 'connected app' || s === 'app') return 'app_event';
  if (s === 'mail_received' || s === 'email received' || s === 'email' || s === 'mail') return 'mail_received';
  if (s === 'webhook' || s === 'incoming webhook') return 'webhook';
  if (s === 'inbox_message' || s === 'shared inbox' || s === 'inbox') return 'inbox_message';
  if (s === 'coding_finished' || s === 'coding run' || s === 'coding') return 'coding_finished';
  if (s === 'manual') return 'manual';
  return 'schedule';
}

export function matchesTriggerFilter(filterText: string | undefined, haystacks: Array<string | undefined>): boolean {
  const needle = (filterText ?? '').trim().toLowerCase();
  if (!needle) return true;
  const combined = haystacks.filter(Boolean).join('\n').toLowerCase();
  // Support comma- or pipe-separated OR terms (e.g. "invoice, receipt | billing")
  const clauses = needle
    .split(/[|,]/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length === 0) return true;
  return clauses.some((clause) => combined.includes(clause));
}

export class WorkflowTriggerStore {
  private data: StoredWorkflowTriggers;

  constructor(private readonly filePath: string) {
    this.data = this.load();
  }

  private load(): StoredWorkflowTriggers {
    if (!existsSync(this.filePath)) return emptyStore();
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<StoredWorkflowTriggers>;
      return {
        version: 1,
        triggers: Array.isArray(parsed.triggers) ? parsed.triggers : [],
        events: Array.isArray(parsed.events) ? parsed.events.slice(-60) : [],
      };
    } catch {
      return emptyStore();
    }
  }

  private save(): void {
    mkdirSync(nodePath.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
  }

  listTriggers(): WorkflowTriggerRecord[] {
    return this.data.triggers.map((t) => ({ ...t }));
  }

  listEvents(limit = 30): WorkflowTriggerEvent[] {
    return this.data.events.slice(-limit).reverse().map((e) => ({ ...e }));
  }

  getById(id: string): WorkflowTriggerRecord | undefined {
    const found = this.data.triggers.find((t) => t.id === id);
    return found ? { ...found } : undefined;
  }

  getByWorkflowId(workflowId: string): WorkflowTriggerRecord | undefined {
    const found = this.data.triggers.find((t) => t.workflowId === workflowId);
    return found ? { ...found } : undefined;
  }

  findByWebhookToken(token: string): WorkflowTriggerRecord | undefined {
    const cleaned = token.trim();
    if (!cleaned) return undefined;
    const candidateBuf = Buffer.from(cleaned, 'utf8');
    for (const t of this.data.triggers) {
      if (t.triggerType !== 'webhook' || !t.webhookToken) continue;
      const storedBuf = Buffer.from(t.webhookToken, 'utf8');
      if (storedBuf.length === candidateBuf.length && timingSafeEqual(storedBuf, candidateBuf)) {
        return { ...t };
      }
    }
    return undefined;
  }

  upsertByWorkflow(input: UpsertWorkflowTriggerInput): WorkflowTriggerRecord {
    const now = new Date().toISOString();
    const existingIdx = this.data.triggers.findIndex((t) => t.workflowId === input.workflowId);
    const existing = existingIdx >= 0 ? this.data.triggers[existingIdx]! : undefined;
    const triggerType = normalizeTriggerType(input.triggerType);
    const pollMinutes = Math.max(1, Math.min(1440, Math.round(Number(input.pollIntervalMinutes) || 5)));

    // Reset baseline cursor if the watched app, account, event, or tool changed
    const appTargetChanged = Boolean(
      existing &&
        (existing.triggerType !== triggerType ||
          (existing.appSlug ?? '') !== (input.appSlug ?? '') ||
          (existing.accountId ?? '') !== (input.accountId ?? '') ||
          (existing.appEvent ?? '') !== (input.appEvent ?? '') ||
          (existing.toolSlug ?? '') !== (input.toolSlug ?? '')),
    );

    const webhookToken =
      triggerType === 'webhook'
        ? existing?.webhookToken || shortToken('whk', 18)
        : existing?.webhookToken;

    const record: WorkflowTriggerRecord = {
      id: existing?.id ?? shortToken('wft', 8),
      workflowId: input.workflowId.trim(),
      workflowName: input.workflowName.trim() || 'Workflow',
      triggerType,
      enabled: Boolean(input.enabled),
      ...(input.appSlug?.trim() ? { appSlug: input.appSlug.trim().toLowerCase() } : {}),
      ...(input.appName?.trim() ? { appName: input.appName.trim() } : {}),
      ...(input.accountId?.trim() ? { accountId: input.accountId.trim() } : {}),
      ...(input.appEvent?.trim() ? { appEvent: input.appEvent.trim() } : {}),
      ...(input.toolSlug?.trim() ? { toolSlug: input.toolSlug.trim() } : {}),
      ...(input.toolArgs && Object.keys(input.toolArgs).length > 0 ? { toolArgs: input.toolArgs } : {}),
      pollIntervalMinutes: pollMinutes,
      ...(input.mailAccountId?.trim() ? { mailAccountId: input.mailAccountId.trim() } : {}),
      ...(input.inboxRoomId?.trim() ? { inboxRoomId: input.inboxRoomId.trim() } : {}),
      ...(input.projectPath?.trim() ? { projectPath: input.projectPath.trim() } : {}),
      ...(webhookToken ? { webhookToken } : {}),
      ...(input.filterText?.trim() ? { filterText: input.filterText.trim() } : {}),
      ...(input.agentId?.trim() ? { agentId: input.agentId.trim() } : {}),
      ...(input.goal?.trim() ? { goal: input.goal.trim() } : {}),
      initialized: appTargetChanged ? false : Boolean(existing?.initialized),
      seenIds: appTargetChanged ? [] : (existing?.seenIds ?? []),
      ...(existing?.lastCheckedAt && !appTargetChanged ? { lastCheckedAt: existing.lastCheckedAt } : {}),
      ...(existing?.lastTriggeredAt ? { lastTriggeredAt: existing.lastTriggeredAt } : {}),
      ...(appTargetChanged ? {} : existing?.lastError ? { lastError: existing.lastError } : {}),
      triggerCount: existing?.triggerCount ?? 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      this.data.triggers[existingIdx] = record;
    } else {
      this.data.triggers.unshift(record);
    }
    this.save();
    return { ...record };
  }

  updateRuntime(
    id: string,
    patch: Partial<
      Pick<
        WorkflowTriggerRecord,
        'enabled' | 'initialized' | 'seenIds' | 'lastCheckedAt' | 'lastTriggeredAt' | 'lastError' | 'triggerCount'
      >
    >,
  ): WorkflowTriggerRecord | undefined {
    const target = this.data.triggers.find((t) => t.id === id);
    if (!target) return undefined;
    if (typeof patch.enabled === 'boolean') target.enabled = patch.enabled;
    if (typeof patch.initialized === 'boolean') target.initialized = patch.initialized;
    if (Array.isArray(patch.seenIds)) target.seenIds = patch.seenIds.slice(-160);
    if ('lastCheckedAt' in patch) target.lastCheckedAt = patch.lastCheckedAt;
    if ('lastTriggeredAt' in patch) target.lastTriggeredAt = patch.lastTriggeredAt;
    if ('lastError' in patch) target.lastError = patch.lastError;
    if (typeof patch.triggerCount === 'number') target.triggerCount = patch.triggerCount;
    target.updatedAt = new Date().toISOString();
    this.save();
    return { ...target };
  }

  delete(idOrWorkflowId: string): boolean {
    const before = this.data.triggers.length;
    this.data.triggers = this.data.triggers.filter(
      (t) => t.id !== idOrWorkflowId && t.workflowId !== idOrWorkflowId,
    );
    if (this.data.triggers.length === before) return false;
    this.save();
    return true;
  }

  recordEvent(input: Omit<WorkflowTriggerEvent, 'id' | 'firedAt'>): WorkflowTriggerEvent {
    const now = new Date().toISOString();
    const event: WorkflowTriggerEvent = {
      id: shortToken('wfe', 8),
      ...input,
      firedAt: now,
    };
    this.data.events.push(event);
    if (this.data.events.length > 60) {
      this.data.events = this.data.events.slice(-60);
    }
    const trig = this.data.triggers.find((t) => t.id === input.triggerId);
    if (trig) {
      trig.lastTriggeredAt = now;
      trig.triggerCount = (trig.triggerCount || 0) + 1;
      trig.lastError = undefined;
      trig.updatedAt = now;
    }
    this.save();
    return { ...event };
  }
}

export interface ExtractedAppEventItem {
  itemId: string;
  title: string;
  summary: string;
  payloadText: string;
}

function stableHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 20);
}

function pickFirstString(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
}

function findItemArray(raw: unknown, depth = 0): unknown[] {
  if (depth > 4 || raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'object') return [];
  const rec = raw as Record<string, unknown>;
  const preferredKeys = [
    'messages',
    'emails',
    'items',
    'issues',
    'pull_requests',
    'events',
    'orders',
    'results',
    'records',
    'files',
    'pages',
    'contacts',
    'threads',
    'data',
  ];
  for (const key of preferredKeys) {
    const val = rec[key];
    if (Array.isArray(val) && val.length > 0) return val;
  }
  for (const key of preferredKeys) {
    const val = rec[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const nested = findItemArray(val, depth + 1);
      if (nested.length > 0) return nested;
    }
  }
  for (const val of Object.values(rec)) {
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
      return val;
    }
  }
  return [];
}

/**
 * Normalize raw output from any connected app's read tool into discrete,
 * deduplicable items with a clean human summary + structured payload for `{{input}}`.
 */
export function extractAppEventItems(appLabel: string, raw: unknown): ExtractedAppEventItem[] {
  const arr = findItemArray(raw);
  const rows = arr.length > 0 ? arr.slice(0, 20) : raw && typeof raw === 'object' ? [raw] : [];
  const out: ExtractedAppEventItem[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const explicitId = pickFirstString(rec, [
      'id',
      'uid',
      'messageId',
      'message_id',
      'ts',
      'number',
      'key',
      'issueId',
      'order_number',
      'threadId',
      'url',
      'html_url',
    ]);
    const title =
      pickFirstString(rec, ['subject', 'title', 'summary', 'name', 'headline', 'channel', 'email']) ||
      `${appLabel} event`;
    const sender = pickFirstString(rec, ['from', 'sender', 'author', 'user', 'creator', 'email', 'customer']);
    const snippet = pickFirstString(rec, ['snippet', 'body', 'text', 'description', 'preview', 'content', 'message']);
    const url = pickFirstString(rec, ['html_url', 'url', 'link', 'permalink', 'webViewLink']);
    const timestamp = pickFirstString(rec, ['date', 'created_at', 'updated_at', 'createdAt', 'updatedAt', 'ts', 'start']);

    const compactJson = JSON.stringify(rec).slice(0, 2400);
    const itemId = explicitId ? `${appLabel.toLowerCase()}:${explicitId}` : `${appLabel.toLowerCase()}:${stableHash(compactJson)}`;
    if (seen.has(itemId)) continue;
    seen.add(itemId);

    const lines = [
      `Connected App Event — ${appLabel}`,
      `Title: ${title}`,
      ...(sender ? [`From / Author: ${sender}`] : []),
      ...(timestamp ? [`Time: ${timestamp}`] : []),
      ...(url ? [`Link: ${url}`] : []),
      ...(snippet ? [`\n${snippet.slice(0, 1400)}`] : []),
      `\nRaw payload:\n${compactJson}`,
    ];
    const summary = sender ? `${title} (${sender})` : title;
    out.push({
      itemId,
      title,
      summary: summary.slice(0, 180),
      payloadText: lines.join('\n'),
    });
  }
  return out;
}

/**
 * Pick a safe read-only tool for polling a connected app event trigger.
 * Strictly rejects any mutating/write tool so app polling can never cause side effects.
 */
export async function resolveReadOnlyAppTriggerTool(
  apps: ConnectedAppsProvider,
  trigger: Pick<WorkflowTriggerRecord, 'appSlug' | 'appEvent' | 'toolSlug'>,
): Promise<{ toolSlug: string; defaultArgs: Record<string, unknown> } | null> {
  const service = (trigger.appSlug ?? '').trim().toLowerCase();
  if (!service) return null;

  const preset = WORKFLOW_APP_EVENT_PRESETS.find(
    (p) =>
      p.appSlug === service &&
      (!trigger.appEvent || p.eventKey === trigger.appEvent || p.id === trigger.appEvent),
  );
  const queryHint = trigger.toolSlug || preset?.label || trigger.appEvent || 'list recent';
  const available = await apps.tools(service, queryHint, trigger.toolSlug || undefined).catch(() => []);
  const readOnly = available.filter(
    (t) => isNativeMailRead(service, t.slug) || isBackgroundRead(t.slug),
  );

  // 1. Explicit tool override (must still pass read-only safety check!)
  if (trigger.toolSlug?.trim()) {
    const requested = trigger.toolSlug.trim();
    const matched = readOnly.find((t) => t.slug.toLowerCase() === requested.toLowerCase());
    if (matched) return { toolSlug: matched.slug, defaultArgs: preset?.defaultArgs ?? {} };
    if (isNativeMailRead(service, requested) || isBackgroundRead(requested)) {
      return { toolSlug: requested, defaultArgs: preset?.defaultArgs ?? {} };
    }
    return null;
  }

  // 2. Match preset tool hints
  if (preset) {
    for (const hint of preset.toolHints) {
      const exact = readOnly.find((t) => t.slug.toLowerCase() === hint.toLowerCase());
      if (exact) return { toolSlug: exact.slug, defaultArgs: preset.defaultArgs ?? {} };
    }
    for (const hint of preset.toolHints) {
      const partial = readOnly.find((t) => t.slug.toLowerCase().includes(hint.toLowerCase()));
      if (partial) return { toolSlug: partial.slug, defaultArgs: preset.defaultArgs ?? {} };
    }
  }

  // 3. Fallback: first available read-only list/fetch/get tool on the connected app
  if (readOnly.length > 0) {
    return { toolSlug: readOnly[0]!.slug, defaultArgs: preset?.defaultArgs ?? {} };
  }
  return null;
}

/**
 * Poll one `app_event` trigger safely against `ConnectedAppsProvider`.
 * On first poll (`!trigger.initialized`), captures baseline IDs without firing
 * historical events unless `forceLatestForTest` is true.
 */
export async function pollConnectedAppTrigger(input: {
  store: WorkflowTriggerStore;
  trigger: WorkflowTriggerRecord;
  apps: ConnectedAppsProvider;
  forceLatestForTest?: boolean;
}): Promise<{
  ok: boolean;
  firedEvents: WorkflowTriggerEvent[];
  baselineCaptured?: boolean;
  error?: string;
}> {
  const { store, trigger, apps, forceLatestForTest } = input;
  const service = (trigger.appSlug ?? '').trim().toLowerCase();
  if (!service) {
    return { ok: false, firedEvents: [], error: 'No connected app selected for this trigger.' };
  }

  const accounts = await apps.accounts().catch(() => []);
  const matchingAccount = trigger.accountId
    ? accounts.find((a) => a.id === trigger.accountId && !a.disabled)
    : accounts.find(
        (a) =>
          a.toolkit.toLowerCase() === service &&
          !a.disabled &&
          a.status.toUpperCase() === 'ACTIVE',
      ) ?? accounts.find((a) => a.toolkit.toLowerCase() === service && !a.disabled);

  if (!matchingAccount) {
    const err = `Connected app "${trigger.appName || service}" is not connected or inactive. Connect it in Connected Apps first.`;
    store.updateRuntime(trigger.id, { lastCheckedAt: new Date().toISOString(), lastError: err });
    return { ok: false, firedEvents: [], error: err };
  }

  const resolved = await resolveReadOnlyAppTriggerTool(apps, trigger);
  if (!resolved) {
    const err = `No safe read-only polling tool found for "${trigger.appName || service}".`;
    store.updateRuntime(trigger.id, { lastCheckedAt: new Date().toISOString(), lastError: err });
    return { ok: false, firedEvents: [], error: err };
  }

  const nowIso = new Date().toISOString();
  const args: Record<string, unknown> = {
    ...resolved.defaultArgs,
    ...(trigger.toolArgs ?? {}),
  };

  let rawResult: unknown;
  try {
    rawResult = await apps.execute(service, resolved.toolSlug, args, matchingAccount.id);
  } catch (err) {
    const msg = (err as Error).message || 'App trigger check failed.';
    store.updateRuntime(trigger.id, { lastCheckedAt: nowIso, lastError: msg.slice(0, 280) });
    return { ok: false, firedEvents: [], error: msg };
  }

  const appLabel = trigger.appName || matchingAccount.label || service;
  const items = extractAppEventItems(appLabel, rawResult);
  const seen = new Set(trigger.seenIds ?? []);

  // Test mode: immediately emit the latest matching item (or synthetic confirmation if app returned empty)
  if (forceLatestForTest) {
    const matched =
      items.find((it) => matchesTriggerFilter(trigger.filterText, [it.title, it.summary, it.payloadText])) ??
      items[0];
    const event = store.recordEvent({
      triggerId: trigger.id,
      workflowId: trigger.workflowId,
      workflowName: trigger.workflowName,
      triggerType: 'app_event',
      sourceLabel: `${appLabel} (test)`,
      summary: matched ? matched.summary : `Live connection check OK (${resolved.toolSlug})`,
      payloadText: matched
        ? matched.payloadText
        : `Connected App Test — ${appLabel}\nTool: ${resolved.toolSlug}\nNo recent items returned by app.`,
    });
    const nextSeen = [...new Set([...seen, ...items.map((i) => i.itemId)])].slice(-160);
    store.updateRuntime(trigger.id, {
      initialized: true,
      seenIds: nextSeen,
      lastCheckedAt: nowIso,
      lastError: undefined,
    });
    return { ok: true, firedEvents: [event] };
  }

  // First live poll: capture baseline IDs silently so existing emails/issues don't flood the workflow!
  if (!trigger.initialized) {
    const baseline = [...new Set([...seen, ...items.map((i) => i.itemId)])].slice(-160);
    store.updateRuntime(trigger.id, {
      initialized: true,
      seenIds: baseline,
      lastCheckedAt: nowIso,
      lastError: undefined,
    });
    return { ok: true, firedEvents: [], baselineCaptured: true };
  }

  const fresh = items.filter((it) => !seen.has(it.itemId));
  const nextSeen = [...new Set([...seen, ...items.map((i) => i.itemId)])].slice(-160);
  store.updateRuntime(trigger.id, {
    initialized: true,
    seenIds: nextSeen,
    lastCheckedAt: nowIso,
    lastError: undefined,
  });

  const firedEvents: WorkflowTriggerEvent[] = [];
  // Fire at most 5 newest items per poll cycle to prevent runaway bursts
  for (const item of fresh.slice(0, 5)) {
    if (!matchesTriggerFilter(trigger.filterText, [item.title, item.summary, item.payloadText])) {
      continue;
    }
    firedEvents.push(
      store.recordEvent({
        triggerId: trigger.id,
        workflowId: trigger.workflowId,
        workflowName: trigger.workflowName,
        triggerType: 'app_event',
        sourceLabel: `${appLabel} · ${trigger.appEvent || 'event'}`,
        summary: item.summary,
        payloadText: item.payloadText,
      }),
    );
  }
  return { ok: true, firedEvents };
}

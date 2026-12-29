import { parseReplyAction } from '../agent/action-parser.js';
import { extractLastJsonObject } from '../llm/llm.js';
import { nowIso } from '../util.js';

export type LearnedItemKind =
  | 'skill_created'
  | 'skill_updated'
  | 'skill_staged'
  | 'pattern_promoted'
  | 'pattern_recorded'
  | 'memory';

export interface LearnedItem {
  kind: LearnedItemKind;
  title: string;
  detail?: string;
  scope?: 'global' | 'project';
  stagedId?: string;
  agentId?: string;
  agentName?: string;
  conversationId?: string;
  ts?: string;
}

export type ParsedLearningAction =
  | {
      tool: 'create_skill';
      name: string;
      description: string;
      instructions: string;
      global: boolean;
    }
  | {
      tool: 'update_skill';
      name: string;
      description?: string;
      instructions?: string;
    }
  | {
      tool: 'record_pattern';
      subject: string;
      evidence?: string;
    };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function cleanText(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function fromToolAndParams(tool: string, params: Record<string, unknown>): ParsedLearningAction | undefined {
  const normalized = tool.trim().toLowerCase();
  if (normalized === 'create_skill') {
    const name = cleanText(params['name'], 120);
    const description = cleanText(params['description'], 400);
    const instructions = cleanText(params['instructions'], 16_000);
    if (!name || !instructions) return undefined;
    return {
      tool: 'create_skill',
      name,
      description: description || `Reusable workflow for ${name}`,
      instructions,
      global: params['global'] !== false,
    };
  }
  if (normalized === 'update_skill') {
    const name = cleanText(params['name'], 120);
    const description = cleanText(params['description'], 400) || undefined;
    const instructions = cleanText(params['instructions'], 16_000) || undefined;
    if (!name || (!description && !instructions)) return undefined;
    return {
      tool: 'update_skill',
      name,
      ...(description ? { description } : {}),
      ...(instructions ? { instructions } : {}),
    };
  }
  if (
    normalized === 'record_pattern' ||
    (normalized === 'memory' && String(params['action'] ?? '').trim().toLowerCase() === 'record_pattern') ||
    (normalized === 'agent_memory' && ['record_pattern', 'remember'].includes(String(params['action'] ?? '').trim().toLowerCase()))
  ) {
    const subject = cleanText(params['subject'] ?? params['claim'], 160).replace(/\s+/g, ' ');
    if (!subject) return undefined;
    const evidence = cleanText(params['evidence'], 400) || undefined;
    return { tool: 'record_pattern', subject, ...(evidence ? { evidence } : {}) };
  }
  return undefined;
}

/**
 * Resilient parser for post-turn / post-run learning reflections.
 * Accepts the canonical Gitu action JSON (`parseReplyAction`) as well as
 * simplified flat or fenced JSON shapes that modern chat/native models emit,
 * while returning `undefined` cleanly for "nothing reusable" / complete replies.
 */
export function parseLearningReflection(reply: string): ParsedLearningAction | undefined {
  const trimmed = String(reply ?? '').trim();
  if (!trimmed) return undefined;

  const parsed = parseReplyAction(trimmed);
  if (parsed?.type === 'tool_call') {
    return fromToolAndParams(parsed.tool, parsed.params);
  }
  if (parsed?.type === 'complete') {
    return undefined;
  }

  const raw = asRecord(extractLastJsonObject(trimmed));
  if (!raw) return undefined;

  const actionObj = asRecord(raw['action']);
  if (actionObj) {
    const actionType = String(actionObj['type'] ?? '').trim().toLowerCase();
    if (actionType === 'complete' || actionType === 'none' || actionType === 'skip') return undefined;
    const tool = String(actionObj['tool'] ?? actionObj['name'] ?? actionType);
    const params = asRecord(actionObj['params'] ?? actionObj['arguments']) ?? actionObj;
    const extracted = fromToolAndParams(tool, params);
    if (extracted) return extracted;
  }

  if (typeof raw['action'] === 'string') {
    const act = raw['action'].trim().toLowerCase();
    if (act === 'complete' || act === 'none' || act === 'skip') return undefined;
    const params = asRecord(raw['params']) ?? raw;
    const extracted = fromToolAndParams(act, params);
    if (extracted) return extracted;
  }

  if (typeof raw['tool'] === 'string') {
    const params = asRecord(raw['params'] ?? raw['arguments']) ?? raw;
    const extracted = fromToolAndParams(raw['tool'], params);
    if (extracted) return extracted;
  }

  const skillObj = asRecord(raw['skill']);
  if (skillObj) {
    const extracted = fromToolAndParams('create_skill', skillObj);
    if (extracted) return extracted;
  }

  if (typeof raw['subject'] === 'string' && raw['subject'].trim()) {
    return fromToolAndParams('record_pattern', raw);
  }

  return undefined;
}

/**
 * Extract a user-visible `LearnedItem` when an agent explicitly creates/updates
 * a skill or saves a durable memory/pattern during a normal turn.
 */
export function extractInTurnLearnedItem(
  tool: string,
  params: Record<string, unknown>,
  result: { ok: boolean; output: string },
  meta?: { agentId?: string; agentName?: string; conversationId?: string },
): LearnedItem | undefined {
  if (!result.ok) return undefined;
  const normalized = tool.trim().toLowerCase();
  const base = {
    ...(meta?.agentId ? { agentId: meta.agentId } : {}),
    ...(meta?.agentName ? { agentName: meta.agentName } : {}),
    ...(meta?.conversationId ? { conversationId: meta.conversationId } : {}),
    ts: nowIso(),
  };

  if (normalized === 'create_skill' || normalized === 'update_skill') {
    const name = cleanText(params['name'], 120) || 'skill';
    const description = cleanText(params['description'], 240) || undefined;
    const stagedMatch = /STAGED for approval \(id ([\w-]+)\)/i.exec(result.output);
    if (stagedMatch) {
      return {
        kind: 'skill_staged',
        title: name,
        ...(description ? { detail: description } : {}),
        stagedId: stagedMatch[1],
        ...base,
      };
    }
    return {
      kind: normalized === 'create_skill' ? 'skill_created' : 'skill_updated',
      title: name,
      ...(description ? { detail: description } : {}),
      ...(normalized === 'create_skill' ? { scope: params['global'] === true ? 'global' : 'project' } : {}),
      ...base,
    };
  }

  if (normalized === 'agent_memory') {
    const action = String(params['action'] ?? '').trim().toLowerCase();
    if (action === 'remember' || action === 'record_pattern') {
      const claim = cleanText(params['claim'] ?? params['subject'] ?? params['text'], 200);
      if (!claim) return undefined;
      return {
        kind: action === 'record_pattern' ? 'pattern_recorded' : 'memory',
        title: claim,
        ...base,
      };
    }
  }

  if (normalized === 'memory') {
    const action = String(params['action'] ?? '').trim().toLowerCase();
    if (action === 'record_pattern' || action === 'record_verified') {
      const claim = cleanText(params['subject'] ?? params['claim'], 200);
      if (!claim) return undefined;
      return {
        kind: /promoted/i.test(result.output) ? 'pattern_promoted' : action === 'record_pattern' ? 'pattern_recorded' : 'memory',
        title: claim,
        ...base,
      };
    }
  }

  return undefined;
}

export function formatLearnedItemText(item: LearnedItem): string {
  switch (item.kind) {
    case 'skill_created':
      return `Saved skill "${item.title}"${item.scope ? ` (${item.scope})` : ''}`;
    case 'skill_updated':
      return `Improved skill "${item.title}"`;
    case 'skill_staged':
      return `Staged skill "${item.title}" for approval`;
    case 'pattern_promoted':
      return `Promoted pattern: ${item.title}`;
    case 'pattern_recorded':
      return `Learned pattern: ${item.title}`;
    case 'memory':
      return `Remembered: ${item.title}`;
  }
}

export function sanitizeLearnedItems(value: unknown): LearnedItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const allowed = new Set<LearnedItemKind>([
    'skill_created',
    'skill_updated',
    'skill_staged',
    'pattern_promoted',
    'pattern_recorded',
    'memory',
  ]);
  const out: LearnedItem[] = [];
  for (const entry of value) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const kind = String(rec['kind'] ?? '') as LearnedItemKind;
    const title = cleanText(rec['title'], 240);
    if (!allowed.has(kind) || !title) continue;
    const detail = cleanText(rec['detail'], 400) || undefined;
    const scope = rec['scope'] === 'global' || rec['scope'] === 'project' ? rec['scope'] : undefined;
    const stagedId = cleanText(rec['stagedId'], 80) || undefined;
    const agentId = cleanText(rec['agentId'], 80) || undefined;
    const agentName = cleanText(rec['agentName'], 80) || undefined;
    const conversationId = cleanText(rec['conversationId'], 80) || undefined;
    const ts = cleanText(rec['ts'], 64) || undefined;
    out.push({
      kind,
      title,
      ...(detail ? { detail } : {}),
      ...(scope ? { scope } : {}),
      ...(stagedId ? { stagedId } : {}),
      ...(agentId ? { agentId } : {}),
      ...(agentName ? { agentName } : {}),
      ...(conversationId ? { conversationId } : {}),
      ...(ts ? { ts } : {}),
    });
  }
  return out.length ? out : undefined;
}

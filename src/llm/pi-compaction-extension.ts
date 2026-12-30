/**
 * Pi context compaction extension with Agent Gitu task awareness.
 *
 * Pi 1.4.0 provides built-in context compaction: automatic threshold-based
 * compaction when context tokens exceed (contextWindow - reserveTokens),
 * automatic overflow recovery with turn retry, and manual /compact.
 *
 * This extension hooks into Pi's supported `session_before_compact` extension event
 * to guide conversation summarization. It ensures the resulting summary focuses
 * on the active goal, acceptance criteria, architectural constraints, key decisions,
 * remaining plan, unresolved blockers, and touched files — preserving working context
 * without replacing Gitu's authoritative TaskLedger or persistent MemoryStore.
 *
 * API CONTRACT COMPLIANCE:
 * 1. We call Pi's lower-level exported `compact()` summarization function imported from
 *    `@earendil-works/pi-coding-agent` (which resolves to `core/compaction/index.ts`).
 *    We NEVER call `AgentSession.compact()` recursively inside this hook.
 * 2. We preserve file-history metadata (`details: { readFiles, modifiedFiles }` and XML
 *    blocks in the summary text) since extension-provided summaries manage their own details.
 */
import type {
  compact as CompactFn,
  CompactionResult,
  SessionBeforeCompactEvent,
  SessionBeforeCompactResult,
} from '@earendil-works/pi-coding-agent';
import type { NativeRecord } from './native-task.js';
import type { PiThinkingLevel } from './pi/sdk.js';

export type CompactionPreparation = SessionBeforeCompactEvent['preparation'];

/** Context supplied by Gitu to focus the compaction summary. */
export interface GituCompactionContext {
  /** The overarching objective of the current task. */
  goal?: string;
  /** Active criteria that must be satisfied before task completion. */
  criteria?: string[];
  /** Inviolable constraints, conventions, or guidelines. */
  constraints?: string[];
  /** Architectural or implementation decisions made during this task. */
  decisions?: string[];
  /** Remaining steps in the execution plan. */
  remainingPlan?: string[];
  /** Unresolved blockers, questions, or pending user input. */
  unresolvedQuestions?: string[];
  /** Critical files read, edited, or produced. */
  relevantFiles?: string[];
  /** Additional custom focus instructions. */
  customFocus?: string;
}

/** Details stored on compaction entries to track read and modified files. */
export interface CompactionFileDetails {
  readFiles: string[];
  modifiedFiles: string[];
  [key: string]: unknown;
}

/**
 * Format Gitu task context into structured summary guidance for Pi's compactor.
 */
export function buildGituCompactionInstructions(ctx?: GituCompactionContext): string {
  const parts: string[] = [
    'Preserve the following critical task context in the compaction summary:',
    '- Active task objective and primary goal',
    '- Explicit constraints and architectural decisions',
    '- Progress achieved and remaining plan/work',
    '- Relevant file paths and modified resources',
    '- Any unresolved questions, blockers, or pending user input',
    'Do not hallucinate completed steps or discard unverified requirements.',
  ];

  if (!ctx) return parts.join('\n');

  if (ctx.goal?.trim()) {
    parts.push(`\nActive Goal: ${ctx.goal.trim()}`);
  }
  if (ctx.criteria && ctx.criteria.length > 0) {
    parts.push('\nAcceptance Criteria to Preserve:');
    for (const c of ctx.criteria) parts.push(`- ${c}`);
  }
  if (ctx.constraints && ctx.constraints.length > 0) {
    parts.push('\nConstraints & Guidelines:');
    for (const c of ctx.constraints) parts.push(`- ${c}`);
  }
  if (ctx.decisions && ctx.decisions.length > 0) {
    parts.push('\nKey Architectural Decisions:');
    for (const d of ctx.decisions) parts.push(`- ${d}`);
  }
  if (ctx.remainingPlan && ctx.remainingPlan.length > 0) {
    parts.push('\nRemaining Plan:');
    for (const p of ctx.remainingPlan) parts.push(`- ${p}`);
  }
  if (ctx.unresolvedQuestions && ctx.unresolvedQuestions.length > 0) {
    parts.push('\nUnresolved Blockers / Questions:');
    for (const q of ctx.unresolvedQuestions) parts.push(`- ${q}`);
  }
  if (ctx.relevantFiles && ctx.relevantFiles.length > 0) {
    parts.push('\nKey Files:');
    for (const f of ctx.relevantFiles) parts.push(`- ${f}`);
  }
  if (ctx.customFocus?.trim()) {
    parts.push(`\nAdditional Focus: ${ctx.customFocus.trim()}`);
  }

  return parts.join('\n');
}

/**
 * Extract cumulative read and modified file paths from:
 * 1. Pi's pre-computed fileOps (from Pi tool calls: read, write, edit)
 * 2. Gitu tool calls in messagesToSummarize (read_file, write_file, apply_edit)
 * 3. Gitu task context relevantFiles (filesChanged)
 */
export function extractCumulativeFileOps(
  preparation: CompactionPreparation,
  ctx?: GituCompactionContext,
): CompactionFileDetails {
  const readSet = new Set<string>();
  const modifiedSet = new Set<string>();

  // 1. Previous compaction details / Pi fileOps
  if (preparation.fileOps) {
    const ops = preparation.fileOps as { read?: Set<string>; written?: Set<string>; edited?: Set<string> };
    if (ops.read) {
      for (const f of ops.read) readSet.add(f);
    }
    if (ops.written) {
      for (const f of ops.written) modifiedSet.add(f);
    }
    if (ops.edited) {
      for (const f of ops.edited) modifiedSet.add(f);
    }
  }

  // 2. Gitu task context relevant files
  if (ctx?.relevantFiles) {
    for (const f of ctx.relevantFiles) {
      if (typeof f === 'string' && f.trim()) modifiedSet.add(f.trim());
    }
  }

  // 3. Scan messages to summarize for Gitu tool calls
  const allMessages = [
    ...(preparation.messagesToSummarize ?? []),
    ...(preparation.turnPrefixMessages ?? []),
  ];

  for (const msg of allMessages) {
    if (!msg || typeof msg !== 'object') continue;
    const content = (msg as { content?: unknown[] }).content;
    if (!Array.isArray(content)) continue;

    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      const block = part as { type?: string; name?: string; arguments?: Record<string, unknown> };
      if (block.type !== 'toolCall' && block.type !== 'tool_call') continue;
      const toolName = String(block.name ?? '');
      const args = block.arguments && typeof block.arguments === 'object' ? block.arguments : {};
      const targetPath = typeof args['path'] === 'string' ? args['path'] : undefined;
      if (!targetPath) continue;

      if (toolName === 'read_file' || toolName === 'read' || toolName === 'gitu_read_file') {
        readSet.add(targetPath);
      } else if (toolName === 'write_file' || toolName === 'write' || toolName === 'gitu_write_file') {
        modifiedSet.add(targetPath);
      } else if (toolName === 'apply_edit' || toolName === 'edit' || toolName === 'gitu_apply_edit') {
        modifiedSet.add(targetPath);
      }
    }
  }

  // Files modified take precedence over read-only
  for (const m of modifiedSet) {
    readSet.delete(m);
  }

  return {
    readFiles: [...readSet].sort(),
    modifiedFiles: [...modifiedSet].sort(),
  };
}

/** Summary of deterministic pre-compaction pruning applied before calling the summarizer LLM. */
export interface CompactionPruneStats {
  mediaPruned: number;
  toolOutputsPruned: number;
  thinkingPruned: number;
  charsSaved: number;
}

export interface CompactionPruneOptions {
  /** Max characters kept verbatim in historical tool results before head+tail elision. */
  maxToolResultChars?: number;
  /** Head characters kept when eliding oversized tool results. */
  toolResultHeadChars?: number;
  /** Tail characters kept when eliding oversized tool results. */
  toolResultTailChars?: number;
  /** Max characters kept verbatim in historical thinking/reasoning blocks. */
  maxThinkingChars?: number;
}

const DEFAULT_PRUNE_OPTIONS: Required<CompactionPruneOptions> = {
  maxToolResultChars: 3_000,
  toolResultHeadChars: 1_200,
  toolResultTailChars: 1_200,
  maxThinkingChars: 1_500,
};

function elideHeadTail(text: string, headChars: number, tailChars: number, label: string): { text: string; saved: number } {
  const keepTotal = headChars + tailChars;
  if (text.length <= keepTotal) return { text, saved: 0 };
  const omitted = text.length - keepTotal;
  const marker = `\n\n[... ${omitted.toLocaleString()} chars ${label} ...]\n\n`;
  if (marker.length >= omitted) return { text, saved: 0 };
  const next = `${text.slice(0, headChars)}${marker}${text.slice(-tailChars)}`;
  return { text: next, saved: Math.max(0, text.length - next.length) };
}

function estimateMediaKb(part: Record<string, unknown>): number | undefined {
  const raw =
    typeof part['data'] === 'string'
      ? part['data']
      : typeof (part['image_url'] as { url?: unknown } | undefined)?.url === 'string'
        ? String((part['image_url'] as { url: string }).url)
        : undefined;
  if (!raw) return undefined;
  const bytes = Math.floor((raw.length * 3) / 4);
  return Math.max(1, Math.round(bytes / 1024));
}

function pruneMessageForCompaction(
  msg: unknown,
  opts: Required<CompactionPruneOptions>,
  stats: CompactionPruneStats,
): unknown {
  if (!msg || typeof msg !== 'object') return msg;
  const record = msg as Record<string, unknown>;
  const role = String(record['role'] ?? '');
  const isToolResult = role === 'toolResult' || role === 'tool';
  const content = record['content'];

  if (typeof content === 'string') {
    if (isToolResult && content.length > opts.maxToolResultChars) {
      const elided = elideHeadTail(content, opts.toolResultHeadChars, opts.toolResultTailChars, 'pruned before compaction');
      if (elided.saved > 0) {
        stats.toolOutputsPruned += 1;
        stats.charsSaved += elided.saved;
        return { ...record, content: elided.text };
      }
    }
    return msg;
  }

  if (!Array.isArray(content)) return msg;

  let changed = false;
  const nextContent = content.map((part) => {
    if (!part || typeof part !== 'object') return part;
    const block = part as Record<string, unknown>;
    const type = String(block['type'] ?? '');

    // Strip historical images/audio/video so compaction never burns vision
    // tokens or breaks non-vision auxiliary summarizer models.
    if (type === 'image' || type === 'image_url' || type === 'audio' || type === 'input_audio' || type === 'video') {
      const mime =
        typeof block['mimeType'] === 'string'
          ? block['mimeType']
          : type.includes('audio')
            ? 'audio'
            : type === 'video'
              ? 'video'
              : 'image';
      const kb = estimateMediaKb(block);
      const placeholder = `[Historical ${type.includes('audio') ? 'audio' : type === 'video' ? 'video' : 'image'} omitted during compaction (${mime}${kb ? `, ~${kb} KB` : ''})]`;
      const rawLen = typeof block['data'] === 'string' ? block['data'].length : JSON.stringify(block).length;
      stats.mediaPruned += 1;
      stats.charsSaved += Math.max(0, rawLen - placeholder.length);
      changed = true;
      return { type: 'text', text: placeholder };
    }

    // Prune oversized historical tool results with head+tail preservation so
    // command headers and trailing verdicts/errors remain visible.
    if (isToolResult && type === 'text' && typeof block['text'] === 'string' && block['text'].length > opts.maxToolResultChars) {
      const elided = elideHeadTail(block['text'], opts.toolResultHeadChars, opts.toolResultTailChars, 'pruned before compaction');
      if (elided.saved > 0) {
        stats.toolOutputsPruned += 1;
        stats.charsSaved += elided.saved;
        changed = true;
        return { ...block, text: elided.text };
      }
    }

    // Trim bulky historical thinking/reasoning blocks (and strip opaque
    // encrypted thinking signatures) so the compactor focuses on actions/results.
    if (type === 'thinking' || type === 'reasoning') {
      const textField = typeof block['thinking'] === 'string' ? 'thinking' : typeof block['text'] === 'string' ? 'text' : undefined;
      const rawText = textField ? String(block[textField]) : '';
      const hasOpaqueSig = typeof block['thinkingSignature'] === 'string' && block['thinkingSignature'].length > 256;
      if (rawText.length > opts.maxThinkingChars || hasOpaqueSig) {
        const nextBlock: Record<string, unknown> = { ...block };
        if (hasOpaqueSig) {
          stats.charsSaved += String(block['thinkingSignature']).length;
          delete nextBlock['thinkingSignature'];
        }
        if (textField && rawText.length > opts.maxThinkingChars) {
          const half = Math.max(200, Math.floor(opts.maxThinkingChars / 2));
          const elided = elideHeadTail(rawText, half, half, 'reasoning pruned before compaction');
          nextBlock[textField] = elided.text;
          stats.charsSaved += elided.saved;
        }
        stats.thinkingPruned += 1;
        changed = true;
        return nextBlock;
      }
    }

    return part;
  });

  return changed ? { ...record, content: nextContent } : msg;
}

/**
 * Pure pre-compaction pruner: strips historical base64 media, head+tail elides
 * oversized tool results, and trims huge thinking blocks in a cloned
 * `CompactionPreparation` without mutating Pi's live session messages.
 */
export function pruneMessagesForCompaction(
  preparation: CompactionPreparation,
  options?: CompactionPruneOptions,
): { preparation: CompactionPreparation; stats: CompactionPruneStats } {
  const opts: Required<CompactionPruneOptions> = {
    maxToolResultChars: options?.maxToolResultChars ?? DEFAULT_PRUNE_OPTIONS.maxToolResultChars,
    toolResultHeadChars: options?.toolResultHeadChars ?? DEFAULT_PRUNE_OPTIONS.toolResultHeadChars,
    toolResultTailChars: options?.toolResultTailChars ?? DEFAULT_PRUNE_OPTIONS.toolResultTailChars,
    maxThinkingChars: options?.maxThinkingChars ?? DEFAULT_PRUNE_OPTIONS.maxThinkingChars,
  };
  const stats: CompactionPruneStats = {
    mediaPruned: 0,
    toolOutputsPruned: 0,
    thinkingPruned: 0,
    charsSaved: 0,
  };
  const messagesToSummarize = Array.isArray(preparation.messagesToSummarize)
    ? (preparation.messagesToSummarize.map((m) => pruneMessageForCompaction(m, opts, stats)) as CompactionPreparation['messagesToSummarize'])
    : preparation.messagesToSummarize;
  const turnPrefixMessages = Array.isArray(preparation.turnPrefixMessages)
    ? (preparation.turnPrefixMessages.map((m) => pruneMessageForCompaction(m, opts, stats)) as CompactionPreparation['turnPrefixMessages'])
    : preparation.turnPrefixMessages;

  return {
    preparation: {
      ...preparation,
      messagesToSummarize,
      turnPrefixMessages,
    },
    stats,
  };
}

export interface AuxCompactionTarget {
  model: unknown;
  apiKey?: string;
  headers?: Record<string, string>;
  baseUrl?: string;
  env?: Record<string, string>;
}

export interface PiCompactionExtensionOptions {
  /** Supplier for Gitu task context when compaction triggers. */
  getContext?: (reason: string) => GituCompactionContext | undefined;
  /** Notification callback when a compaction cycle completes successfully. */
  onCompacted?: (result: {
    reason: string;
    tokensBefore: number;
    summary: string;
    pruneStats?: CompactionPruneStats;
    usedAuxModel?: boolean;
  }) => void;
  /** Injected compactor function, e.g. for unit tests or custom models. */
  compactFn?: typeof CompactFn;
  /** Optional policy hook to cancel compaction early. */
  shouldCancel?: (event: { reason: string; willRetry: boolean }) => boolean;
  /** Optional pre-compaction pruning tuning (enabled by default). */
  pruneOptions?: CompactionPruneOptions | false;
  /** Optional fast/cheap auxiliary model resolver for summarization (falls back
   *  to the active model automatically if unset or if summarization fails). */
  resolveAuxCompactionModel?: (ctx: {
    activeModel: unknown;
    reason: string;
  }) => Promise<AuxCompactionTarget | undefined>;
}

interface PiCompactionAuthResult {
  ok?: boolean;
  error?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  baseUrl?: string;
  env?: Record<string, string>;
}

interface PiCompactionExtensionContext {
  model?: unknown;
  modelRegistry?: {
    getApiKeyAndHeaders(model: unknown): Promise<PiCompactionAuthResult>;
  };
  thinkingLevel?: PiThinkingLevel;
}

/** Cap summarization thinking to `'low'` so compaction stays fast and avoids
 *  burning the summary's output budget inside high/max reasoning. */
export function compactionThinkingLevel(level?: PiThinkingLevel): PiThinkingLevel | undefined {
  if (!level) return undefined;
  if (level === 'off' || level === 'minimal' || level === 'low') return level;
  return 'low';
}

/**
 * Pi extension factory that registers Gitu-aware compaction handling.
 */
export function piCompactionExtension(options: PiCompactionExtensionOptions = {}) {
  return (pi: unknown) => {
    const ext = pi as PiCompactionExtensionContext & {
      on(
        event: 'session_before_compact',
        handler: (event: NativeRecord, ctx?: PiCompactionExtensionContext) => Promise<SessionBeforeCompactResult | undefined>,
      ): void;
    };

    ext.on('session_before_compact', async (event: NativeRecord, ctx?: PiCompactionExtensionContext): Promise<SessionBeforeCompactResult | undefined> => {
      const reason = String(event['reason'] ?? 'threshold');
      const willRetry = Boolean(event['willRetry']);

      if (options.shouldCancel?.({ reason, willRetry })) {
        return { cancel: true };
      }

      const preparation = event['preparation'] as CompactionPreparation | undefined;
      if (!preparation) return undefined;

      // Pi's ExtensionRunner passes model, modelRegistry, and thinkingLevel on
      // the second argument `ctx`; fall back to `ext` for legacy mock harnesses.
      const activeModel = ctx?.model ?? ext.model;
      const modelRegistry = ctx?.modelRegistry ?? ext.modelRegistry;
      const thinkingLevel = compactionThinkingLevel(ctx?.thinkingLevel ?? ext.thinkingLevel);

      const ctxInfo = options.getContext?.(reason);
      const customInstructions = buildGituCompactionInstructions(ctxInfo);
      // Extract cumulative file operations BEFORE pruning so every touched file
      // path is preserved verbatim.
      const fileMetadata = extractCumulativeFileOps(preparation, ctxInfo);
      const pruned =
        options.pruneOptions === false
          ? { preparation, stats: { mediaPruned: 0, toolOutputsPruned: 0, thinkingPruned: 0, charsSaved: 0 } }
          : pruneMessagesForCompaction(preparation, options.pruneOptions);
      const effectivePreparation = pruned.preparation;
      const pruneStats = pruned.stats;

      const enrichResult = (raw: CompactionResult): CompactionResult => {
        let summary = raw.summary;
        if (fileMetadata.modifiedFiles.length > 0 && !summary.includes('<modified-files>')) {
          summary += `\n\n<modified-files>\n${fileMetadata.modifiedFiles.join('\n')}\n</modified-files>`;
        }
        if (fileMetadata.readFiles.length > 0 && !finalContainsReadFiles(summary)) {
          summary += `\n\n<read-files>\n${fileMetadata.readFiles.join('\n')}\n</read-files>`;
        }

        const existingDetails = (raw.details && typeof raw.details === 'object') ? (raw.details as Record<string, unknown>) : {};
        return {
          ...raw,
          summary,
          details: {
            ...existingDetails,
            readFiles: fileMetadata.readFiles,
            modifiedFiles: fileMetadata.modifiedFiles,
            pruneStats,
          },
        };
      };

      const resolveAuth = async (): Promise<PiCompactionAuthResult | undefined> => {
        if (!activeModel || !modelRegistry) return undefined;
        try {
          return await modelRegistry.getApiKeyAndHeaders(activeModel);
        } catch {
          return undefined;
        }
      };

      const resolveAux = async (): Promise<AuxCompactionTarget | undefined> => {
        if (!options.resolveAuxCompactionModel) return undefined;
        try {
          return await options.resolveAuxCompactionModel({ activeModel, reason });
        } catch {
          return undefined;
        }
      };

      const signal = event['signal'] as AbortSignal | undefined;

      const runWithCompactor = async (
        compactor: typeof CompactFn,
        target: AuxCompactionTarget,
      ): Promise<CompactionResult> => {
        const effectiveModel =
          target.baseUrl && target.model && typeof target.model === 'object'
            ? { ...(target.model as Record<string, unknown>), baseUrl: target.baseUrl }
            : target.model;
        return await compactor(
          effectivePreparation,
          effectiveModel as Parameters<typeof CompactFn>[1],
          target.apiKey,
          target.headers,
          customInstructions,
          signal as AbortSignal,
          thinkingLevel as Parameters<typeof CompactFn>[6],
          undefined,
          target.env,
        );
      };

      // If a custom compactFn is supplied (tests or specialized runner), use it.
      if (options.compactFn) {
        const compactor = options.compactFn;
        const aux = await resolveAux();
        let rawResult: CompactionResult | undefined;
        let usedAuxModel = false;
        if (aux) {
          try {
            rawResult = await runWithCompactor(compactor, aux);
            usedAuxModel = true;
          } catch (err) {
            if (signal?.aborted) throw err;
          }
        }
        if (!rawResult) {
          const auth = (await resolveAuth()) ?? {};
          rawResult = await runWithCompactor(compactor, {
            model: activeModel,
            apiKey: auth.apiKey,
            headers: auth.headers,
            baseUrl: auth.baseUrl,
            env: auth.env,
          });
        }
        const enriched = enrichResult(rawResult);
        options.onCompacted?.({
          reason,
          tokensBefore: preparation.tokensBefore,
          summary: enriched.summary,
          ...(pruneStats.charsSaved > 0 ? { pruneStats } : {}),
          ...(options.resolveAuxCompactionModel ? { usedAuxModel } : {}),
        });
        return { compaction: enriched };
      }

      // In real runtime with an active model and registry:
      // We invoke Pi's lower-level exported `compact()` summarization function (pure function).
      // We NEVER invoke `AgentSession.compact()` recursively.
      if (activeModel && modelRegistry) {
        const [{ compact }, aux] = await Promise.all([
          import('@earendil-works/pi-coding-agent'),
          resolveAux(),
        ]);
        let rawResult: CompactionResult | undefined;
        let usedAuxModel = false;
        if (aux) {
          try {
            rawResult = await runWithCompactor(compact, aux);
            usedAuxModel = true;
          } catch (err) {
            if (signal?.aborted) throw err;
          }
        }
        if (!rawResult) {
          const auth = await resolveAuth();
          if (!auth || auth.ok === false) {
            return undefined;
          }
          rawResult = await runWithCompactor(compact, {
            model: activeModel,
            apiKey: auth.apiKey,
            headers: auth.headers,
            baseUrl: auth.baseUrl,
            env: auth.env,
          });
        }
        const enriched = enrichResult(rawResult);
        options.onCompacted?.({
          reason,
          tokensBefore: preparation.tokensBefore,
          summary: enriched.summary,
          ...(pruneStats.charsSaved > 0 ? { pruneStats } : {}),
          ...(options.resolveAuxCompactionModel ? { usedAuxModel } : {}),
        });
        return { compaction: enriched };
      }

      // Default fallback: let Pi's default compactor handle it.
      return undefined;
    });
  };
}

function finalContainsReadFiles(text: string): boolean {
  return text.includes('<read-files>');
}

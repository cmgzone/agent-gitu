import { CheckpointManager } from '../checkpoint/checkpoint.js';
import { VerificationAttempts, completionDisposition } from './task-recovery.js';
import type { CodingEventSink } from '../coding/events.js';
import { runNativeCodexTask } from '../coding/native-codex-supervisor.js';
import { CodeIndex } from '../context/code-index.js';
import { ContextEngine } from '../context/context-engine.js';
import { EvidenceEngine, classifyEvidenceKind, commandsMatch, evidenceMatchesWorkspace, hasRegressionProof, isWeakEvidenceLink, verificationFailureSignature } from '../evidence/evidence.js';
import { captureVerificationScope, refreshScopedVerification } from '../evidence/verification-scope.js';
import { verifiedDocumentationWrites } from '../evidence/verification-policy.js';
import { parentReverifyCriterion, type OracleRunner } from '../evidence/reverify.js';
import { bindCriterionVerification, inspectVerificationCommand } from '../evidence/verification-command.js';
import { MissionGraph } from '../execution/mission.js';
import { Executor } from '../executor/executor.js';
import { generateSmartCommitMessage, getWorkspaceFingerprint, gitExec, gitInfo, invalidateWorkspaceFingerprint, runWithFingerprintScope } from '../git/git.js';
import { ProjectGuard, ProjectGuardError } from '../guard/project-guard.js';
import { TaskLedger } from '../ledger/task-ledger.js';
import { parseLearningReflection, type LearnedItem } from '../learning/reflection.js';
import { nowIso } from '../util.js';
import { DEFAULT_LOOP_POLICY, LoopDetector } from '../loop/loop-detector.js';
import { MalformedCallTracker, malformedIntervention, malformedKindFor } from '../loop/malformed-tracker.js';
import {
  extractLastJsonObject,
  LlmError,
  requestLlmTurn,
  type LlmActivityEvent,
  type LlmClient,
  type LlmContentPart,
  type LlmMessage,
  type LlmToolDefinition,
  type LlmTurnResult,
  type LlmUsage,
  estimatePromptChars,
  estimatePromptTokens,
  PLATFORM_SAFETY_MAX_CHARS,
} from '../llm/llm.js';
import { resolveEmbedder } from '../llm/providers.js';
import { recoveryBudgetTokens, reduceEffortOneLevel, type EffortLevel } from '../llm/output-budget.js';
import { isNativeExecutionMode } from '../llm/native-task.js';
import { createReasoningStreamSanitizer, sanitizeVisibleReasoning } from '../llm/reasoning-sanitize.js';
import { computeResilientDelay, resilientLlm, sleepWithSignal } from '../llm/resilient.js';
import { recoveringLlm } from './task-recovery.js';
import {
  EMPTY_REPLY_RETRY_BASE_MS,
  EMPTY_REPLY_RETRY_MAX_MS,
  MAX_EMPTY_LADDER_CYCLES,
  MAX_EMPTY_REPLY_RETRIES,
  malformedPolicyFor,
  mayExtendBudget,
  resolveAutonomy,
  turnCeilingFor,
  type AutonomyPolicy,
} from './autonomy.js';
import { KNOWN_TOOL_NAMES, commandResultSource, isCommandPending } from '../tools/tools.js';
import { LspManager } from '../lsp/manager.js';
import { MemoryStore } from '../memory/memory-store.js';
import type { McpManager } from '../mcp/client.js';
import type { ConnectionRegistry } from '../connections/connections.js';
import type { ApprovalHandler } from '../policy/policy.js';
import { PolicyEngine } from '../policy/policy.js';
import { Reporter } from '../report/reporter.js';
import type {
  ConnectionOperationProposal,
  ConnectionRecoveryDecision,
} from '../connections/connections.js';
import type { DiscoveryRequest, DiscoveryResult, DiscoveryIntent } from '../connections/discovery-engine.js';
import { catalogOperation } from '../connections/catalog.js';
import { CapabilityAwareResolver, formatBlockedPrerequisite, inferMissingPrerequisite, type PrerequisiteRecoveryOptions } from '../recovery/prerequisites.js';
import { inspectWorkspace, isWorkspacePath, isWorkspacePrerequisite, isWorkspaceQuestion, isWorkspaceIdentityQuestion, matchesSelectedWorkspace, workspaceAccessSummary, workspaceQuestionOptions, workspaceReady, workspaceUserDetail } from '../recovery/workspace.js';
import { answerQuestionsOnce } from './question-memory.js';
import { renderSkillContract, SkillStore, type SkillIdentity } from '../skills/skills.js';
import type { BrowserBridge } from '../browser/browser.js';
import type { SubAgentResult, SubAgentRunner } from './subagent.js';
import { validateSpecialistEvidence } from './specialist-evidence.js';
import { VERIFIER_AGENT, buildVerifierContract, verdictForFinding } from './findings.js';
import {
  RecoveryRisk,
  type AcceptanceCriterion,
  type CompletionReport,
  type ContextPack,
  type CriterionEvidenceType,
  type CriterionSpec,
  type DecisionBasis,
  type EvidenceKind,
  type MemoryRetrievalContext,
  type MissingPrerequisite,
  type PlanArea,
  type PlanStep,
  type SpecialistHandoff,
  type TaskFinding,
  type TaskLedgerData,
  type VerifiedDiffSnapshot,
} from '../types.js';
import { buildStateMessage, buildSystemPrompt, renderFullPlanMessage } from './prompt.js';
import { applyOutputHygiene } from './output-style.js';
import { formatToolOutput, DEFAULT_MAX_TOOL_OUTPUT_CHARS, storeLargeToolOutput } from './tool-output.js';
import { buildTaskStrategySection, classifyTaskKind, determineInvestigationDepth } from './task-strategy.js';
import { agentCompletionReady, agentVerificationGate, agentWorkflowPrompt, asksOnlyForVerificationChoice, FINALIZATION_ACTION_BUDGET, FINALIZATION_ERROR_CODE, finalizationRejection, isFinalizationAction, isObservationTool } from './agent-workflow.js';
import { applyFollowUpToLedger, classifyFollowUp, conversationIntent, persistVisualAssets, evaluateInstructionGate, recoverProgressNudgeGoal } from './follow-up.js';
import { rehydrateVisualReferences, markUnavailableVisualReferences, restoreVisualReferencesAfterCompaction, isDurableVisualReferenceMessage } from './visual-assets.js';
import { analyzeChangeImpact } from './impact.js';
import { planEffort, isFrontendGoal, escalationFor, type EffortPlan } from './effort-planner.js';
import { uiVisualGate, isUiTask } from './ui-gate.js';
import { buildPlanNote, planRisk } from './risk-planner.js';
import { auditArchitecture, decisionConflicts, detectExplicitTechnologies, normalizeDecisionDraft } from './architecture.js';
import { RunTelemetry, estimatePlanningArtifactTokens, renderTelemetry, computeBehaviorMetrics } from './telemetry.js';
import { buildContextSnapshot, renderContextSnapshot } from '../context/snapshot.js';
import { buildModelContext, type ModelContextAttachment } from '../context/model-context.js';
import { FileKnowledgeStore } from '../context/file-knowledge.js';
import { ProviderReadCache } from '../connections/runtime/provider-cache.js';
import { UniversalCapabilityRegistry } from '../connections/runtime/universal-registry.js';
import {
  buildSpecialistHandoff,
  specialistHandoffTerms,
  specialistHandoffOverlap,
} from './specialist-handoff.js';
import {
  synthesizeExecutableRecovery,
  parseMissingPrerequisite,
  connectionResultDisclosure,
  asksForResourceIdentifier,
  connectionEventReason,
  PROVIDER_TRUNCATED_GUIDANCE,
  type AskUserQuestion,
  type ExecutableRecoveryInput,
} from './recovery-synthesizer.js';
import {
  collectQualityReviewDiff,
  isVerifiedDiffSnapshotCurrent,
  shouldRunFinalQualityReview,
  buildQualityReviewMessages,
  parseReviewVerdict,
  findLastScreenshotUrl,
  findLastBrowserEvidence,
  type QualityReviewInput,
} from './quality-review.js';
import {
  COMPACT_KEEP_RECENT,
  COMPACT_TRIGGER,
  COMPACT_CHAR_BUDGET,
  COMPACT_MIN_RECENT,
  COMPACT_RECENT_MESSAGE_MAX_CHARS,
  estimateMessageChars,
  KEEP_RECENT_SCREENSHOTS,
  stripStaleImages,
  shiftPrefixEndAfterCompaction,
  compactRecentMessage,
  extractFailureDigest,
  compactHistory,
  compactFollowUpConversation,
  compactionPolicyForWindow,
  type CompactionOptions,
} from './compaction.js';
import {
  type PlanActionStep,
  PLAN_AREAS,
  parseArea,
  parseSubtasks,
  type ParsedAction,
  visibleActionSummary,
  parseAction,
  KNOWN_ACTION_TYPES,
  GITU_ACTION_TOOL,
  actionReplyFromTurn,
  parseReplyAction,
  braceBalance,
  type BadReplyKind,
  classifyBadReply,
  logParseFailure,
  ACTION_BRACE_RE,
  proseCutIndex,
  createProseStreamer,
  MAX_PROTOCOL_REPAIRS,
  PROTOCOL_REPAIR_INSTRUCTION,
} from './action-parser.js';

export interface GituConfig {
  /** Host-owned deployment authority, checked live rather than supplied by a teammate brief. */
  deploymentAllowed?: () => boolean;
  cwd: string;
  llm: LlmClient;
  /** Host-owned folders the user tagged in this run; readable, never writable. */
  taggedReadFolders?: () => readonly string[];
  taggedWriteFolders?: () => readonly string[];
  /** Read cache for provider evidence, remote state epochs, and retrieval-before-fetch. */
  providerCache?: ProviderReadCache;
  /** Universal capability registry across Native connections, MCP tools, and plugins. */
  universalRegistry?: UniversalCapabilityRegistry;
  /** Constrained model used exclusively for protocol repair calls. */
  protocolRepairLlm?: LlmClient;
  /** Shared code index to reuse (e.g. a watched one owned by the server). */
  index?: CodeIndex;
  mode?: 'agent' | 'fast' | 'standard' | 'chat';
  autoApprove?: boolean;
  /**
   * Host-owned live Full Access authority, resolved from the owner's saved
   * setting. When omitted, the run's `autoApprove` grant is the authority.
   * Never populated from model output or tool parameters.
   */
  fullAccess?: () => boolean;
  /** Allow locking onto an explicitly user-selected directory even without a marker file. */
  allowUnmarked?: boolean;
  /** Never auto-approve dangerous commands, even with autoApprove — the
   *  unattended-but-cautious middle ground. */
  safeMode?: boolean;
  approvalHandler?: ApprovalHandler;
  /** Generic capability-aware recovery before a task can become BLOCKED. */
  prerequisiteRecovery?: PrerequisiteRecoveryOptions;
  /** Host-owned secure connection form. The model only supplies a structured
   * prerequisite; it never receives a credential value. */
  connectionRequestHandler?: (prerequisite: MissingPrerequisite) => Promise<boolean>;
  /**
   * Host-side recovery routing decision for an exhausted prerequisite:
   * 'reauth' (positive auth failure — secure reauthorization), 
   * 'capability-resolution' (valid saved connection, missing operation — NEVER
   * prompt for a credential), or 'setup-new' (no saved connection yet).
   */
  connectionRecoveryCheck?: (prerequisite: MissingPrerequisite) => Promise<ConnectionRecoveryDecision> | ConnectionRecoveryDecision;
  /** User-saved connection metadata that is safe to provide after recovery. */
  connectionContext?: () => string;
  /** Executes only a registered, read-only provider operation. URLs and
   * authorization headers stay inside the host adapter. */
  connectionActionHandler?: (input: { connectionId: string; operationId: string }) => Promise<{ message: string; data?: unknown }>;
  /** Executes a multi-intent bounded discovery graph across a saved connection. */
  connectionDiscoveryHandler?: (request: DiscoveryRequest) => Promise<DiscoveryResult>;
  /** Selects the safest information-gathering action for the recovery
   * controller: a registered read-only operation, preferring the connection
   * named by the caller (usually the one that just failed). */
  safestProviderRead?: (preferredConnectionId?: string) => { connectionId: string; operationId: string } | undefined;
  /** Proposes one documented provider operation. The host validates it,
   * requests user approval for writes, then invokes only the approved entry. */
  connectionOperationHandler?: (input: ConnectionOperationProposal) => Promise<{ message: string; data?: unknown }>;
  criteria?: string[] | CriterionSpec[];
  requirePlanReview?: boolean;
  planReviewHandler?: PlanReviewHandler;
  askUserHandler?: AskUserHandler;
  scopeFiles?: string[];
  extraConstraints?: string[];
  effort?: 'low' | 'medium' | 'high' | 'max';
  /** Provider profile preference; `auto` starts native and safely downgrades. */
  actionProtocolMode?: 'auto' | 'native' | 'structured_text' | 'text';
  skills?: SkillStore;
  mcp?: McpManager;
  /** Host-owned saved connections exposed through metadata-only management tools. */
  connections?: ConnectionRegistry;
  browser?: BrowserBridge;
  /** Optional LSP intelligence layer. When omitted, one is created lazily for the repo. */
  lsp?: LspManager;
  /** Bootstrap trusted built-in language servers when the LSP layer is first used. */
  autoInstallLsp?: boolean;
  subagents?: SubAgentRunner;
  /** Registered specialist agents (name + role). Used by the risk planner to
   *  recommend a right-sized roster that actually exists in the registry. */
  specialists?: { name: string; role: string }[];
  agentsSection?: string;
  images?: { name: string; dataUrl: string }[];
  attachments?: ModelContextAttachment[];
  supportsImages?: boolean;
  /** Live context-window metadata for the selected provider/model. */
  contextWindowTokens?: number;
  /** Capability tier of the selected model — scales the TURN budget only
   *  (lower-capability models get more turns). The per-call reasoning effort
   *  at the provider stays a separate dial (config.effort / llmEffort). */
  modelCapability?: 'low' | 'standard' | 'high';
  /** Compaction thresholds — configurable instead of model-specific constants. */
  compaction?: { charBudget?: number; keepRecent?: number; triggerMessages?: number };
  /**
   * When this run may end on its own. Defaults to persistent: the engine
   * recovers from provider/protocol noise and keeps working, bounded only by
   * an explicit user ceiling. See `./autonomy.ts`.
   */
  autonomy?: Partial<AutonomyPolicy>;
  /**
   * Wait before re-asking a provider that returned no content. Injectable for
   * the same reason the transport's retry delay is: a test must be able to
   * exercise the recovery ladder without waiting out real backoff.
   */
  recoverySleep?: (ms: number) => Promise<void>;
  /**
   * Wait before re-entering a native turn that failed before it executed
   * anything. Same reason as `recoverySleep`: a test must not wait out real
   * backoff. Defaults to the shared provider-recovery delay.
   */
  providerRecoveryDelayMs?: number;
  /** Static-context budget for the unified buildModelContext gate (chars).
   *  Over-budget contexts trim the context pack, then oldest history. */
  contextBudget?: { maxChars?: number };
  /** Memory retrieval isolation (review Phase 3): who is asking. Scoped
   *  memories are filtered BEFORE ranking; the main agent typically has
   *  project+global visibility (no agentId → private agent memories of
   *  specialists are invisible to it too). */
  memoryRetrieval?: MemoryRetrievalContext;
  resume?: { taskId: string; message: string; newTask?: boolean };
  /** Task id a host already reserved for this run (write-once adoption). */
  taskId?: string;
  /** Prior user/assistant turns for a resumed server session. */
  conversationHistory?: LlmMessage[];
  autoLearn?: boolean;
  onEvent?: (event: string) => void;
  /**
   * Typed guarantee events — policy denials, loop blocks, and the like — emitted
   * natively by the gate that made the decision (project boundary, user
   * instruction, risk policy, loop detector).
   *
   * Deliberately separate from `onEvent`: that stream is prose for a live log,
   * while these are the authoritative record of a control-system decision, each
   * with a machine-readable reason code. Both are emitted; neither replaces the
   * other until the text stream is retired.
   */
  onCodingEvent?: CodingEventSink;
}

export type AskUserHandler = (questions: AskUserQuestion[]) => Promise<string>;

export interface PlanReviewInput {
  criteria: string[];
  steps: { description: string; verification: string }[];
}

export interface PlanReviewDecision {
  approved: boolean;
  note?: string;
  criteria?: string[];
  steps?: { description: string; verification: string }[];
}

export type PlanReviewHandler = (input: PlanReviewInput) => Promise<PlanReviewDecision>;

export interface GituRunResult {
  ledger: TaskLedger;
  report: CompletionReport;
}
/** @deprecated Use Gitu. Kept so existing integrations can upgrade safely. */
export { Gitu as Hermes };
/** @deprecated Use GituConfig. */
export type HermesConfig = GituConfig;
/** @deprecated Use GituRunResult. */
export type HermesRunResult = GituRunResult;

export {
  buildSpecialistHandoff,
  specialistHandoffTerms,
  specialistHandoffOverlap,
  synthesizeExecutableRecovery,
  parseMissingPrerequisite,
  connectionResultDisclosure,
  asksForResourceIdentifier,
  connectionEventReason,
  PROVIDER_TRUNCATED_GUIDANCE,
  type AskUserQuestion,
  type ExecutableRecoveryInput,
  collectQualityReviewDiff,
  isVerifiedDiffSnapshotCurrent,
  shouldRunFinalQualityReview,
  buildQualityReviewMessages,
  parseReviewVerdict,
  findLastScreenshotUrl,
  findLastBrowserEvidence,
  type QualityReviewInput,
  COMPACT_KEEP_RECENT,
  COMPACT_TRIGGER,
  COMPACT_CHAR_BUDGET,
  COMPACT_MIN_RECENT,
  COMPACT_RECENT_MESSAGE_MAX_CHARS,
  estimateMessageChars,
  KEEP_RECENT_SCREENSHOTS,
  stripStaleImages,
  shiftPrefixEndAfterCompaction,
  compactRecentMessage,
  extractFailureDigest,
  compactHistory,
  compactFollowUpConversation,
  type CompactionOptions,
  type PlanActionStep,
  PLAN_AREAS,
  parseArea,
  parseSubtasks,
  type ParsedAction,
  visibleActionSummary,
  parseAction,
  KNOWN_ACTION_TYPES,
  GITU_ACTION_TOOL,
  actionReplyFromTurn,
  parseReplyAction,
  braceBalance,
  type BadReplyKind,
  classifyBadReply,
  logParseFailure,
  ACTION_BRACE_RE,
  proseCutIndex,
  createProseStreamer,
  MAX_PROTOCOL_REPAIRS,
  PROTOCOL_REPAIR_INSTRUCTION,
};

export class Gitu {
  private readonly config: GituConfig;
  public readonly providerCache: ProviderReadCache;
  public readonly universalRegistry: UniversalCapabilityRegistry;
  private readonly emit: (event: string) => void;
  private readonly inbox: { text: string; attachmentContext?: string }[] = [];
  private readonly taggedFolderNotices: string[] = [];
  private aborted = false;
  private abortController?: AbortController;
  private nativeRunning = false;
  private admitNativeSteering?: (text: string) => void;
  private nativeConversationControl?: 'pause' | 'question';
  /** Last reasoning text published, so a streaming trace is not re-announced. */
  private lastReasoning = '';

  constructor(config: GituConfig) {
    this.config = config;
    this.providerCache = config.providerCache ?? new ProviderReadCache();
    this.universalRegistry = config.universalRegistry ?? new UniversalCapabilityRegistry();
    this.emit = config.onEvent ?? (() => {});
  }

  queueMessage(text: string, attachmentContext?: string): void {
    if (this.nativeRunning && this.config.llm.nativeTask?.steer) {
      this.admitNativeSteering?.(text);
      void this.config.llm.nativeTask.steer([text, attachmentContext].filter(Boolean).join('\n\n')).catch(error => {
        this.emit(`error    Could not steer the running task: ${(error as Error).message}. The guidance is preserved for continuation.`);
        this.inbox.push({ text, attachmentContext });
      });
      return;
    }
    this.inbox.push({ text, attachmentContext });
  }

  /** A host-side scope update, not a new user task or plan change. */
  noteTaggedFolderChange(message: string): void {
    this.taggedFolderNotices.push(message);
    if (this.nativeRunning) void this.config.llm.nativeTask?.steer?.(message).catch(() => {});
  }

  stop(): void {
    this.aborted = true;
    this.abortController?.abort();
    // A delegate may currently be awaiting its own model response rather than
    // the parent agent's response. Propagate Stop to those workers too so a
    // foreground delegation cannot keep the task alive indefinitely.
    this.config.subagents?.stop('Parent task stopped by user.');
  }

  /**
   * Publish the model's reasoning trace as a typed event so the surfaces can
   * SHOW it. A provider that streams `reasoning_content` re-publishes the
   * accumulated text on every delta, so this is throttled to growth and bounded:
   * a reasoning turn is display data, not model context, and must never grow
   * without limit.
   */
  private publishReasoning(text?: string): void {
    const trimmed = sanitizeVisibleReasoning(text);
    if (!trimmed || trimmed === this.lastReasoning) return;
    this.lastReasoning = trimmed;
    this.config.onCodingEvent?.({ type: 'reasoning', text: trimmed.length > 4000 ? `…${trimmed.slice(-4000)}` : trimmed });
  }

  run(goal: string): Promise<GituRunResult> {
    // One fingerprint memo per run: repeated verification of the same
    // workspace is reused within the run and dropped after every tool call,
    // and nothing survives into the next run.
    return runWithFingerprintScope(() => this.runInner(goal));
  }

  private async runInner(goal: string): Promise<GituRunResult> {
    const { cwd } = this.config;
    /**
     * Re-read at every decision. The user's saved access choice is the only
     * authority; a model cannot flip a tool parameter, task context, or
     * workspace path to obtain Full Access.
     */
    const fullAccess = (): boolean => {
      try {
        return this.config.fullAccess ? this.config.fullAccess() : this.config.autoApprove === true;
      } catch {
        return false;
      }
    };
    // Dynamic auto-retry: network blips and provider outages delay the run
    // (with visible events) instead of failing it.
    const llm = recoveringLlm(
      resilientLlm(this.config.llm, {
        label: 'main agent',
        onRetry: ({ attempt, maxRetries, delayMs, error }) =>
          this.emit(`recover  ${error.message.slice(0, 120)} — retry ${attempt}/${maxRetries} in ${(delayMs / 1000).toFixed(1)}s`),
      }),
      {
        onWait: (delay) => this.emit(`recover  Model temporarily unavailable. Waiting ${Math.ceil(delay / 1000)}s…`),
        onGiveUp: ({ attempt }) =>
          this.emit(`recover  Model still unavailable after ${attempt} attempt(s). Stopping this turn so the saved task can resume later.`),
      },
    );

    let guard: ProjectGuard;
    try {
      guard = await ProjectGuard.detectAsync(cwd, {
        accessMode: () => (fullAccess() ? 'full' : 'workspace'),
        ...(this.config.allowUnmarked ? { allowUnmarked: true } : {}),
      });
    } catch (err) {
      if (err instanceof ProjectGuardError) throw err;
      throw err;
    }
    if (this.config.taggedReadFolders) guard.setTaggedReadFolders(this.config.taggedReadFolders);
    if (this.config.taggedWriteFolders) guard.setTaggedWriteFolders(this.config.taggedWriteFolders);
    const selectedWorkspace = await inspectWorkspace(guard.activeWritableRoot, guard);
    if (!selectedWorkspace.exists || !selectedWorkspace.readable) throw new ProjectGuardError(`Selected project cannot be read: ${guard.activeWritableRoot}. Restore folder access and resume this task.`);
    try { guard.persist(); } catch (error) {
      if (['EACCES', 'EPERM', 'EROFS'].includes(String((error as NodeJS.ErrnoException).code))) {
        throw new ProjectGuardError(`Cannot save task progress in the selected project: ${guard.activeWritableRoot}. Restore write access to its task data folder and resume.`, { cause: error });
      }
      throw error;
    }
    this.emit(
      `project  locked: ${guard.lock.name} @ ${guard.activeWritableRoot} (${guard.lock.branch ?? 'no branch'}) ` +
        `[repo=${guard.workspace.repositoryRoot}; worktree=${guard.workspace.worktreeRoot}; writable=${guard.workspace.writableRoot}]`,
    );
    if (guard.fullAccess) {
      this.emit('access   Full Access enabled by the owner: project-only filesystem restrictions are lifted; Gitu and Git private state stay protected.');
    }
    const initialGit = await gitInfo(guard.lock.repoRoot, { timeoutMs: 3000 }).catch(() => undefined);
    if (initialGit?.available && (initialGit.files?.length ?? 0) > 0) {
      this.emit(`workspace uncommitted changes detected before task start (${initialGit.files!.length} modified/untracked files) — preserving existing changes`);
    }

    const memory = MemoryStore.forProject(guard.lock.repoRoot);
    // A pattern can be encountered again when compaction replays the same
    // failure history (or when a session is continued). Keep the notice
    // idempotent without suppressing genuinely different patterns.
    const memoryPatternKey = (scope: string, claim: string): string =>
      `${scope}|${claim
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()}`;
    const announcedMemoryPatterns = new Set(memory.query({ type: 'pattern', scope: guard.lock.name }).map((entry) => memoryPatternKey(entry.scope, entry.claim)));
    let ledger: TaskLedger;
    let resumeNote: string | undefined;
    let resumedCompletedScope = false;
    if (this.config.resume) {
      const loaded = TaskLedger.load(guard.lock.repoRoot, this.config.resume.taskId);
      if (!loaded) {
        throw new ProjectGuardError(`Cannot resume: task not found: ${this.config.resume.taskId}`);
      }
      ledger = loaded;
      if (recoverProgressNudgeGoal(ledger)) this.emit('resume   restored engineering goal after a progress-only follow-up');
      resumedCompletedScope = ledger.data.status === 'completed';
      // An explicit mode change from the caller (e.g. the UI's workflow
      // dropdown) switches this continuation to the newly chosen mode instead
      // of being locked into the mode the session was created with.
      if (this.config.mode && this.config.mode !== ledger.data.mode) {
        ledger.data.mode = this.config.mode;
        this.emit(`mode     switched to ${this.config.mode} for this continuation`);
      }
      // Keep approved plans from earlier completed work. A new user request
      // gets its own phase instead of forcing a review of the old task.
      ledger.data.blockers = [];
      ledger.data.completedAt = undefined;
      ledger.data.report = undefined;
      ledger.data.startedAt = undefined;
      resumeNote = this.config.resume.message;
      this.emit(`ledger   resumed: ${ledger.data.taskId}`);
      // Exempt already-accepted history from future staleness: criteria gated
      // complete under an earlier workspace stay complete through follow-up
      // phases. Git projects get this implicitly (checkpoint commits collapse
      // the fingerprint to a stable "clean" hash); here we opt those evidence
      // records out explicitly. Fresh evidence from THIS phase stays strict.
      try {
        // Interrupted work still needs proof bound to the current workspace.
        // Only an actually completed scope may carry historical acceptance.
        const acceptedIds = new Set(resumedCompletedScope
          ? ledger.data.acceptanceCriteria.filter((c) => c.satisfied).flatMap((c) => c.evidenceIds)
          : []);
        let rebased = 0;
        for (const ev of ledger.data.evidence) {
          if (ev.passed && acceptedIds.has(ev.id) && ev.workspaceFingerprint !== undefined) {
            ev.workspaceFingerprint = undefined;
            ev.stale = false;
            rebased += 1;
          }
        }
        if (rebased > 0) {
          ledger.save();
          this.emit(`resume   ${rebased} accepted evidence record(s) exempted from staleness (prior completed phase)`);
        }
      } catch {
        /* diagnostics must never block a resume */
      }
    } else {
      // A run never begins without a ledger. The host may have reserved one
      // before this engine was built (write-once), so adopt that id instead of
      // creating a second, orphaned task for the same run.
      const reserved = TaskLedger.ensure({
        repoRoot: guard.lock.repoRoot,
        taskId: this.config.taskId,
        goal,
        project: guard.lock,
        mode: this.config.mode ?? 'standard',
      });
      ledger = reserved.ledger;
      if (this.config.extraConstraints && this.config.extraConstraints.length > 0) {
        const known = new Set(ledger.data.constraints);
        for (const constraint of this.config.extraConstraints) {
          if (!known.has(constraint)) {
            known.add(constraint);
            ledger.data.constraints.push(constraint);
          }
        }
      }
      this.emit(`ledger   created: ${ledger.data.taskId}`);
    }

    // Milestone 3/4: Restore ProviderReadCache from durable ledger state
    if (ledger.data.providerEvidence || ledger.data.remoteStateEpochs) {
      this.providerCache.restore({
        evidence: ledger.data.providerEvidence,
        epochs: ledger.data.remoteStateEpochs,
      });
    }

    const checkpoints = new CheckpointManager(guard);
    const branchInfo = await checkpoints.ensureTaskBranch(ledger.data.taskId);
    if (branchInfo.branch) {
      ledger.data.gitBranch = branchInfo.branch;
      ledger.save();
    }
    this.emit(`branch   ${branchInfo.message}`);

    // Follow-up work must not overwrite or re-review a completed task. Phase
    // boundaries retain the history but give the new request a clean baseline
    // for planning, context selection, verification, and reporting.
    const phaseBaseRef = (await gitExec(guard.activeWritableRoot, ['rev-parse', 'HEAD']).catch(() => '')).trim() || undefined;
    // The server retains the original goal as the session title. Intake must
    // admit the actual resume message and restore the latest active phase.
    const intakeMessage = resumeNote ?? (this.config.resume ? 'continue' : goal);
    const intakeKind = this.config.resume?.newTask ? 'NEW_TASK' : classifyFollowUp(intakeMessage).kind;
    let activeWorkPhase = ledger.activeWorkPhase() ?? ledger.ensureInitialWorkPhase(ledger.data.goal, phaseBaseRef);
    if (resumedCompletedScope || (this.config.resume && intakeKind === 'NEW_TASK')) {
      if (resumedCompletedScope) ledger.completeActiveWorkPhase();
      activeWorkPhase = ledger.startWorkPhase({
        kind: 'follow_up',
        goal: intakeKind === 'CONTINUE' ? ledger.ensureTaskAuthority().currentGoal : intakeMessage,
        baseRef: phaseBaseRef,
      });
      this.emit(`phase    follow-up started — prior work preserved; new scope: ${activeWorkPhase.goal.slice(0, 160)}`);
    }
    let isFollowUpPhase = activeWorkPhase.kind === 'follow_up';

    // Rehydrate earlier references before registering today's attachments, so
    // a newly persisted image is not also attached as a historical reference.
    const rehydratedVisuals = rehydrateVisualReferences(ledger, guard.lock.repoRoot);
    if (rehydratedVisuals.unavailable.length > 0) {
      markUnavailableVisualReferences(ledger, rehydratedVisuals.unavailable);
      this.emit(`visual-ref ${rehydratedVisuals.unavailable.length} durable visual reference(s) unavailable: ${rehydratedVisuals.unavailable.map((u) => `${u.path} (${u.reason})`).join('; ')}`);
    }
    const effectiveImages = [...rehydratedVisuals.images, ...(this.config.images ?? [])];
    if (rehydratedVisuals.images.length > 0) {
      this.emit(`images   rehydrated ${rehydratedVisuals.images.length} durable visual reference(s) from .hermes/task-assets/${ledger.data.taskId}/`);
    }

    const durableVisualRefs = persistVisualAssets(this.config.images ?? [], ledger, guard.lock.repoRoot, this.emit);
    applyFollowUpToLedger(ledger, intakeMessage, Boolean(durableVisualRefs.length || this.config.images?.length), durableVisualRefs);
    let activeGoal = ledger.ensureTaskAuthority().currentGoal;
    const agentWorkflow = ledger.data.mode === 'agent';
    const agentBaselineFingerprint = agentWorkflow && !this.config.llm.nativeTask ? await getWorkspaceFingerprint(guard.activeWritableRoot) : '';
    let temporaryPlanPending = agentWorkflow && Boolean(this.config.requirePlanReview);

    // Investigation depth is computed ONCE at intake from the goal plus the
    // Task Authority target hints, and recorded in the ledger. Escalation is
    // explicit and evidence-driven — one ladder level at a time.
    const investigationDepth = determineInvestigationDepth(activeGoal, ledger.data.taskAuthority?.targetHints);
    ledger.setInvestigationDepth(investigationDepth);
    this.emit(`depth    investigation depth: ${investigationDepth}${investigationDepth === 'direct' ? ' — targeted context fast path active' : ''}`);

    // Shell execution follows the same authority as the filesystem gate: an
    // explicit Full Access grant auto-approves commands (safe mode still
    // refuses dangerous ones), and revocation applies to the next command.
    const policy = new PolicyEngine(
      () => this.config.autoApprove === true || fullAccess(),
      this.config.approvalHandler,
      this.config.safeMode ?? false,
    );
    if (this.config.llm.nativeTask) {
      this.abortController = new AbortController();
      if (this.aborted) this.abortController.abort();
      this.nativeRunning = true;
      try {
        this.admitNativeSteering = text => { applyFollowUpToLedger(ledger, text, false, []); this.nativeConversationControl = conversationIntent(text); };
        const queued = this.inbox.splice(0);
        for (const message of queued) this.admitNativeSteering(message.text);
        const buffered = queued.map(message => [message.text, message.attachmentContext].filter(Boolean).join('\n\n')).join('\n\n');
        return await runNativeCodexTask({ config: { ...this.config, images: effectiveImages, providerCache: this.providerCache, universalRegistry: this.universalRegistry }, guard, ledger, memory, policy, signal: this.abortController.signal, goal: ledger.ensureTaskAuthority().currentGoal, message: [intakeMessage, buffered].filter(Boolean).join('\n\n'), initialGit, conversationControl: () => this.nativeConversationControl });
      } finally { this.nativeRunning = false; this.admitNativeSteering = undefined; this.nativeConversationControl = undefined; }
    }
    if (isNativeExecutionMode(ledger.data.execution?.mode) && !this.config.resume) throw new Error('Changing a native task runner requires an explicit continuation.');
    ledger.data.execution = { ...ledger.data.execution, mode: 'gitu' };
    ledger.save();
    const prerequisiteResolver = new CapabilityAwareResolver(this.config.prerequisiteRecovery);
    // Successful reads remain valid progress for the orchestrator's dynamic
    // budget (v0.2.1 contract), so repetition is no longer FATAL: the third
    // request for the same unchanged evidence is served from the cached
    // observation (ok, zero filesystem cost, still recorded as progress) and
    // only a repeat of that replay is hard-blocked as drift. The limits stay
    // finite because re-reading unchanged files is the dominant time sink of
    // real runs (one audit measured 210 of 229 reads as exact duplicates).
    const loopDetector = new LoopDetector({
      maxSameSuccessfulRead: DEFAULT_LOOP_POLICY.maxSameSuccessfulRead,
      maxInvestigationReadsPerFailureEpisode: DEFAULT_LOOP_POLICY.maxInvestigationReadsPerFailureEpisode,
    });
    const evidence = new EvidenceEngine();
    const skills = this.config.skills ?? SkillStore.forProject(guard.lock.repoRoot);
    const lsp =
      this.config.lsp ??
      new LspManager(guard.lock.repoRoot, undefined, {
        autoInstall: this.config.autoInstallLsp === true,
        onEvent: this.emit,
      });
    const executor = new Executor(
      guard,
      ledger,
      policy,
      loopDetector,
      this.emit,
      skills,
      this.config.mcp,
      this.config.browser,
      lsp,
      this.config.subagents ? (specs) => this.config.subagents!.runMany(specs) : undefined,
      this.config.subagents ? (specs) => this.config.subagents!.startMany(specs) : undefined,
      this.config.subagents ? (ids) => this.config.subagents!.status(ids) : undefined,
      // A connection can be securely saved after the executor is created.
      // Supply its capabilities at action time so its generated skill alias is
      // accepted immediately, while the host remains the sole authority that
      // can grant those capabilities.
      () => prerequisiteResolver.capabilities().map((capability) => capability.id),
      this.config.connections,
      // The agent-facing memory tool: reads are scoped to this project, so
      // specialist-private memories stay invisible to the main agent.
      { memory, memoryContext: { projectId: guard.lock.name }, signal: () => this.abortController?.signal, onCodingEvent: this.config.onCodingEvent, deploymentAllowed: this.config.deploymentAllowed },
    );
    // The server owns and reuses its index. A direct Gitu run owns the index
    // it creates, so it must close it even when the run exits early or fails.
    // Leaking this native SQLite handle kept a single-fork Vitest worker alive
    // after the suite had finished.
    const ownedIndex = this.config.index ? undefined : new CodeIndex(guard.lock.repoRoot);
    const context = new ContextEngine(guard, this.config.index ?? ownedIndex);
    const reporter = new Reporter();

    /**
     * Durable implementation knowledge: facts learned from files this run
     * read, ordered by what the active work most recently touched. Stale
     * entries (file changed since learning) are omitted by the store, so the
     * model is never handed outdated signatures. Used for BOTH the initial
     * protected assembly (restart survival — the store persists on disk across
     * runs) and the per-turn state message.
     */
    const fileKnowledgeSection = (): string =>
      executor.fileKnowledge.render({
        candidates: FileKnowledgeStore.recentCandidatePaths(ledger.data.actions, ledger.data.filesChanged),
      });

    try {
      const userCriteriaProvided = Boolean(this.config.criteria && this.config.criteria.length > 0);
      if (userCriteriaProvided) {
        const raw = this.config.criteria!;
        const hasSpecs = raw.some((c) => typeof c === 'object');
        if (isFollowUpPhase && hasSpecs) {
          const specs = EvidenceEngine.normalizeCriteria(raw as (string | CriterionSpec)[]);
          ledger.appendCriteriaFromSpecs(specs);
        } else if (isFollowUpPhase) {
          ledger.appendCriteria(raw as string[]);
        } else if (hasSpecs) {
          const specs = EvidenceEngine.normalizeCriteria(raw as (string | CriterionSpec)[]);
          ledger.setCriteriaFromSpecs(specs);
        } else {
          ledger.setCriteria(raw as string[]);
        }
        for (const criterion of ledger.data.acceptanceCriteria) if (criterion.verification && raw.some((spec) => typeof spec !== 'string' && spec.text === criterion.text && spec.verification)) criterion.verificationUserPinned = true;
        ledger.save();
        this.emit(`criteria ${isFollowUpPhase ? 'added for follow-up' : 'provided by user'} (${raw.length})`);
      }

      // Discovery stays metadata-only. Loading a full procedure happens only
      // after selection/explicit use_skill, never for the whole installed set.
      const skillContext = {
        task: activeGoal,
        repositorySignals: guard.lock.techStack,
        activeSkills: ledger.data.activeSkills,
        priorUsedSkills: ledger.data.usedSkills,
        availableTools: [...KNOWN_TOOL_NAMES, ...(this.config.browser ? ['browser', 'screenshot'] : [])],
        availableCapabilities: prerequisiteResolver.capabilities().map((capability) => capability.id),
      };
      const skillResolution = skills.resolver().resolve(activeGoal, skillContext);
      for (const match of skillResolution.allMatches.slice(0, 12)) {
        ledger.recordSkillEvent({
          stage: 'discovered',
          name: match.skill.name,
          version: String(match.skill.version ?? '1'),
          scope: match.skill.scope,
          selectionScore: match.score,
          reason: match.reason,
        });
      }
      const activeSkills = new Set(ledger.data.activeSkills ?? []);
      const identities = new Map<string, SkillIdentity>();
      const savedIdentities = new Map((ledger.data.selectedSkills ?? []).map((identity) => [identity.name.toLowerCase(), identity]));
      for (const name of [...activeSkills]) {
        const current = skills.identity(name);
        const saved = savedIdentities.get(name.toLowerCase());
        if (saved && (!current || current.version !== saved.version || current.contentHash !== saved.contentHash || current.scope !== saved.scope)) {
          activeSkills.delete(name);
          ledger.recordSkillEvent({
            stage: 'rejected',
            name: saved.name,
            version: saved.version,
            contentHash: saved.contentHash,
            scope: saved.scope,
            failureCode: current ? 'SKILL_STATE_CHANGED' : 'SKILL_STATE_MISSING',
            reason: 'Persisted active skill identity no longer matches; it was not silently substituted.',
          });
          this.emit(`skill    ${current ? 'SKILL_STATE_CHANGED' : 'SKILL_STATE_MISSING'} — "${saved.name}" requires explicit recovery`);
        } else if (current) {
          identities.set(current.name.toLowerCase(), current);
        }
      }
      for (const match of skillResolution.highConfidence) {
        // Built-in investigation strategies remain owned by the existing
        // LSP-first gate below. The generic selector must not bypass that gate
        // merely because a bug-fix goal shares their descriptive keywords.
        if (match.scope === 'builtin' && match.name.startsWith('strategy-')) continue;
        if (activeSkills.size >= 6 || activeSkills.has(match.name)) continue;
        const activation = skills.activate(match.name, skillContext);
        if (!activation.ok || !activation.skill || !activation.identity) {
          ledger.recordSkillEvent({
            stage: 'rejected',
            name: match.name,
            version: String(match.version ?? '1'),
            scope: match.scope,
            selectionScore: skillResolution.allMatches.find((item) => item.skill.name === match.name)?.score,
            failureCode: activation.code,
            reason: activation.message,
          });
          this.emit(`skill    ${activation.code ?? 'rejected'} — "${match.name}" not activated`);
          continue;
        }
        activeSkills.add(activation.skill.name);
        identities.set(activation.identity.name.toLowerCase(), activation.identity);
        ledger.recordSkillEvent({
          stage: 'selected',
          name: activation.identity.name,
          version: activation.identity.version,
          contentHash: activation.identity.contentHash,
          scope: activation.identity.scope,
          selectionScore: skillResolution.allMatches.find((item) => item.skill.name === match.name)?.score,
          reason: 'contextual high-confidence selection',
          loadChars: activation.skill.instructions.length,
        });
        this.emit(`skill    auto-activated high-confidence skill "${activation.identity.name}" (${activation.skill.description})`);
      }
      // The frontend quality bar is a real active skill, not merely a large
      // system-prompt appendix. This gives it a durable contract every turn and
      // lets the full procedure be reloaded after compaction.
      if (isFrontendGoal(activeGoal)) {
        const frontendSkill = skills.get('frontend-quality-bar');
        if (frontendSkill && !activeSkills.has(frontendSkill.name) && activeSkills.size < 6) {
          const activation = skills.activate(frontendSkill.name, skillContext);
          if (activation.ok && activation.identity) {
            activeSkills.add(frontendSkill.name);
            identities.set(activation.identity.name.toLowerCase(), activation.identity);
            ledger.recordSkillEvent({
              stage: 'selected',
              name: activation.identity.name,
              version: activation.identity.version,
              contentHash: activation.identity.contentHash,
              scope: activation.identity.scope,
              reason: 'frontend task quality bar',
              loadChars: activation.skill?.instructions.length,
            });
            this.emit(`skill    selected frontend-quality-bar for UI task`);
          }
        }
      }
      ledger.setSelectedSkills([...identities.values()].filter((identity) => activeSkills.has(identity.name)));

      // Autonomy policy in force for this run: whether the engine may end a run
      // on its own, and under which explicit ceilings. Resolved before the
      // effort plan so the budget it produces is interpreted consistently.
      const autonomy = resolveAutonomy(this.config.autonomy);

      const effortPlan = planEffort(activeGoal, {
        scopeFiles: this.config.scopeFiles,
        criteriaCount: isFollowUpPhase
          ? ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)).length
          : ledger.data.acceptanceCriteria.length,
        mode: ledger.data.mode,
        explicitEffort: this.config.effort,
        contextWindowTokens: this.config.contextWindowTokens,
        modelCapability: this.config.modelCapability,
      });
      ledger.data.effortPlan = effortPlan;
      ledger.save();

      const riskPlan = planRisk(activeGoal, {
        complexity: effortPlan.complexity,
        specialists: this.config.specialists,
        maxSpecialists: effortPlan.maxSpecialists,
      });
      ledger.data.riskPlan = riskPlan;
      ledger.save();
      this.emit(
        `risk    ${riskPlan.risk} - ${riskPlan.reason}${
          riskPlan.recommendedSpecialists.length > 0 ? ` (relevant specialists: ${riskPlan.recommendedSpecialists.map((r) => r.agent).join(', ')})` : ' (no specialists needed)'
        }`,
      );
      this.emit(
        `effort   ${effortPlan.complexity} — ${effortPlan.reason} (budget: ${effortPlan.maxTurns} turns, ${effortPlan.maxSpecialists} specialists, ${effortPlan.contextBudget.maxBytes} bytes context${effortPlan.requireReview ? ', review required' : ''})`,
      );

      // Every active skill carries a small contract each turn. Full procedures
      // are delivered on activation and re-delivered after compaction, so they
      // stay recoverable without paying their full token cost forever.
      const deliveredSkillVersions = new Map<string, string>();
      const activeSkillsSection = (): string | undefined => {
        const names = ledger.data.activeSkills ?? [];
        if (names.length === 0) return undefined;
        // A task with an accidentally broad activation set must not turn skills
        // into a giant hidden prompt. The complete active set remains durable in
        // the ledger and can be inspected through list_skills.
        const visibleNames = names.slice(0, isFollowUpPhase ? 3 : 6);
        let loadedChars = 0;
        const parts = visibleNames.map((name) => {
          const s = skills.get(name);
          if (!s) return `✓ ${name}`;
          const version = s.contentHash ?? s.instructions;
          const contract = renderSkillContract(s);
          if (deliveredSkillVersions.get(s.name) === version) return contract;
          deliveredSkillVersions.set(s.name, version);
          const remaining = Math.max(0, (isFollowUpPhase ? 6_000 : 24_000) - loadedChars);
          const body = s.instructions.slice(0, remaining);
          loadedChars += body.length;
          return `${contract}\n  ACTIVE SKILL ${s.name}@${String(s.version ?? '1')}\n  Full instructions (loaded now):\n  ${body}${body.length < s.instructions.length ? '\n  [instruction body clipped by task skill-context limit]' : ''}`;
        });
        if (names.length > visibleNames.length) {
          parts.push(`… ${names.length - visibleNames.length} additional active skill(s) are recorded in the task ledger; use list_skills to inspect or reload one.`);
        }
        return parts.join('\n\n');
      };
      const reloadActiveSkillInstructions = (): void => deliveredSkillVersions.clear();

      let contextNote = '';
      if (ledger.data.mode === 'standard' || agentWorkflow) {
        // A completed task already has its durable ledger and plan. Retrieve
        // only enough source to address the new request instead of re-sending a
        // broad project pack to every follow-up turn.
        const contextBudget = isFollowUpPhase
          ? {
              maxFiles: Math.min(4, effortPlan.contextBudget.maxFiles),
              maxBytes: Math.min(12_000, effortPlan.contextBudget.maxBytes),
            }
          : effortPlan.contextBudget;
        // Incremental SEMANTIC memory consolidation (review semantic phase):
        // runs ONCE per intake, never per model call. Embeddings find
        // candidates; only strong duplicates merge; possible duplicates and
        // possible contradictions are flagged (advisory). Embedding failure
        // degrades silently to the lexical path.
        // Semantic consolidation and decay are advisory: with an embeddings
        // endpoint they cost HTTP round trips, so they never gate intake. The
        // embedder itself is still installed synchronously (retrieval uses it).
        const embedder = resolveEmbedder();
        memory.setEmbedder(embedder);
        const maintainMemory = async (): Promise<void> => {
          try {
            const consolidation = await memory.consolidateSemantic({ scope: guard.lock.name, maxPool: 40 });
            if (consolidation.merged.length > 0) {
              this.emit(`memory   semantic consolidation merged ${consolidation.merged.length} duplicate group(s)`);
            }
            for (const flag of consolidation.flagged.filter((f) => f.relationship === 'possible-contradiction').slice(0, 3)) {
              this.emit(`memory   possible contradiction flagged (${flag.relationship}, score ${flag.hybrid.toFixed(2)}) — advisory, needs evaluation`);
            }
          } catch {
            /* consolidation is advisory — memory keeps working without it */
          }
          // Conservative decay (review Phase 7): archive stale, never-used,
          // low-confidence observations so memory.json stays meaningful for the
          // project's lifetime. Decisions/constraints/lessons never decay.
          try {
            const decayed = memory.decay();
            if (decayed.length > 0) this.emit(`memory   decayed ${decayed.length} stale memory(ies) to archived`);
          } catch {
            /* decay is advisory */
          }
        };
        // Without an embedder this is a fast lexical pass; keep it ordered.
        if (embedder) void maintainMemory();
        else await maintainMemory();
        // Retrieval sees the criteria and their pinned verification commands,
        // not just the one-line goal — they name concrete APIs/files the goal
        // wording often omits.
        const retrievalTexts = [...ledger.data.acceptanceCriteria.map((c) => c.text), ...ledger.data.acceptanceCriteria.map((c) => c.verification ?? '')].filter(Boolean);
        // Hybrid retrieval: lexical/IDF + embedding cosine when an embeddings
        // endpoint is configured; silent fallback otherwise. DIRECT-depth
        // tasks with concrete file hints skip repository-wide scoring entirely:
        // the targeted pack reads the hinted file(s) plus their nearest test.
        const hintFiles = ledger.data.taskAuthority?.targetHints.files ?? [];
        let pack: import('../types.js').ContextPack | undefined;
        let semantic = false;
        if (investigationDepth === 'direct' && hintFiles.length > 0) {
          pack = context.buildTargetedPack(activeGoal, hintFiles, contextBudget);
          if (pack) {
            this.emit(
              `context  targeted fast path: reading ${pack.primaryFiles.length} hinted target file(s)` +
                `${pack.testFiles.length ? ` + ${pack.testFiles.length} nearest test` : ''} — repository-wide scoring skipped`,
            );
          }
        }
        if (!pack) {
          // Only a bounded slice of files is embedded before the first model
          // call; the rest warms in the background when the index outlives this
          // run (a watched server index), so a cold repo does not stall intake.
          const hybrid = await context.buildPackHybrid(activeGoal, contextBudget, retrievalTexts, resolveEmbedder(), {
            foregroundEmbedBudget: 32,
            warmRemainder: Boolean(this.config.index),
          });
          pack = hybrid.pack;
          semantic = hybrid.semantic;
        }
        if (semantic) this.emit('context  semantic retrieval active (embeddings + lexical blend)');
        ledger.data.contextPack = pack;
        contextNote = `CONTEXT PACK (ranked, role-labeled, budgeted):\n${context.renderPackWithContent(pack)}`;
        this.emit(
          `context  ${pack.primaryFiles.length} primary, ${pack.testFiles.length} test files selected ` +
            `(${this.config.contextWindowTokens ? `${this.config.contextWindowTokens} token model window; ` : ''}${pack.budget.maxBytes} character source budget)`,
        );
      }

      // Ranked long-term memory retrieval (review Phase 8/9): budgeted,
      // verification-preferring candidates for THIS goal. Injection happens
      // exclusively through buildModelContext — retrieval never touches the
      // model request directly.
      const memoryEntries = memory.retrieveForContext(activeGoal, guard.lock.name, {
        limit: isFollowUpPhase ? 4 : 8,
        maxChars: isFollowUpPhase ? 1_000 : 2_000,
        ctx: this.config.memoryRetrieval,
      });
      if (memoryEntries.length > 0) {
        const byScope: Record<string, number> = {};
        for (const m of memoryEntries) {
          const v = m.visibility ?? 'project';
          byScope[v] = (byScope[v] ?? 0) + 1;
        }
        this.emit(
          `memory   retrieved ${memoryEntries.length} scoped memory(ies) — ${Object.entries(byScope)
            .map(([k, n]) => `${k}=${n}`)
            .join(' ')}`,
        );
      }
      const memorySection = (() => {
        if (memoryEntries.length === 0) return undefined;
        const isFailureLesson = (m: (typeof memoryEntries)[number]) => m.type === 'failure' || (m.type === 'pattern' && /repeated failure/i.test(m.claim));
        const background = memoryEntries.filter((m) => !isFailureLesson(m));
        const lessons = memoryEntries.filter(isFailureLesson);
        const lines: string[] = [];
        if (background.length) {
          lines.push('RELEVANT MEMORY (ranked; verified knowledge first — superseded entries excluded):');
          lines.push(...background.map((m) => `- [${m.type}${m.status ? `/${m.status}` : ''}] ${m.claim}`));
        }
        if (lessons.length) {
          lines.push('PRE-FLIGHT FAILURE LESSONS (before repeating any action listed below, verify the known failure cause has been resolved; if resolved you may safely retry):');
          for (const m of lessons) {
            lines.push(`- [${m.type}${m.status ? `/${m.status}` : ''}] ${m.claim}`);
            lines.push('  → Confirm the failure condition above is fixed BEFORE repeating the action; otherwise choose a different verification path.');
          }
        }
        return lines.join('\n');
      })();
      // Tier 1 protected/active memory (review two-tier model): durable guidance
      // — decisions, constraints, conventions, pinned + critical failure lessons
      // — surfaced regardless of lexical relevance to the goal, and re-injected
      // after every compaction so it never silently disappears under pressure.
      const protectedSection = memory.renderProtected(guard.lock.name, 12, this.config.memoryRetrieval);

      const systemPrompt = buildSystemPrompt(guard, memory, {
        workspaceAccess: workspaceAccessSummary(selectedWorkspace),
        scopeFiles: this.config.scopeFiles,
        taggedReadFolders: this.config.taggedReadFolders?.(),
        taggedWriteFolders: this.config.taggedWriteFolders?.(),
        extraConstraints: this.config.extraConstraints,
        // Ranked memory retrieval: memories relevant to THIS goal surface
        // first (relevance + scope + confidence + recency + usage).
        memorySection,
        protectedSection,
        skillsSection: skills.renderForPrompt(ledger.data.activeSkills),
        agentsSection: this.config.agentsSection,
        mcpSection: this.config.mcp
          ? this.config.mcp
              .servers()
              .map((s) => `- mcp server "${s.name}" (${s.command})`)
              .join('\n') || undefined
          : undefined,
        lspSection: lsp.hasServers()
          ? lsp
              .status()
              .filter((s) => s.configured)
              .map((s) => `- ${s.server} server → lsp tools for: ${s.languageIds.join(', ')}`)
              .join('\n')
          : undefined,
        vision: this.config.supportsImages ?? false,
        hasBrowser: this.config.browser ? this.config.browser.available() : false,
        autoLearn: this.config.autoLearn ?? true,
        uiTask: isFrontendGoal(activeGoal),
        agentWorkflow,
        planRequested: temporaryPlanPending,
        // Keep only the quality bar's non-negotiable contract in the stable
        // system prefix. Its full procedure is supplied by the active-skill
        // state block on activation and after every compaction.
        uiQualityContract: skills.get('frontend-quality-bar') ? renderSkillContract(skills.get('frontend-quality-bar')!, 440) : undefined,
      });
      // Strategy CONTENT comes from the skill layer (shadowable); the
      // classify-and-inject mechanism stays here in core.
      const strategySection = ledger.data.mode !== 'chat' && !(agentWorkflow && effortPlan.complexity === 'low') ? buildTaskStrategySection(activeGoal, lsp.hasServers(), skills) : undefined;
      const followUpSection =
        resumeNote && ledger.data.mode !== 'chat'
          ? isFollowUpPhase
            ? `ACTIVE FOLLOW-UP WORK PHASE — user request:\n"${resumeNote}"\nCurrent engineering goal:\n"${activeGoal}"\n` +
              `Earlier work is preserved outside the active scope. Work ONLY on this request. Do not reread, re-plan, or re-verify the old phase unless this request changes one of its files or contracts. ${agentWorkflow ? 'Formal criteria and plans remain optional; quick edits can proceed directly.' : 'Add only the needed criteria and append only the needed plan steps.'} ` +
              `Only when this is purely a comment, thanks, opinion, or question with no request to continue work may you answer directly with the detail needed to address it and end with {"type":"complete","summary":"<your complete conversational reply>","chat":true}.`
            : `ACTIVE CONTINUATION — the user wrote:\n"${resumeNote}"\n` +
              `The task is unfinished. Continue from the durable ledger and take the next useful action; do not restart discovery or planning unless the evidence requires it. ` +
              `Only when this is purely a comment, thanks, opinion, or question with no request to continue work may you answer directly with the detail needed to address it and end with {"type":"complete","summary":"<your complete conversational reply>","chat":true}.`
          : undefined;
      // Unified context authority: EVERYTHING that reaches the model before
      // the per-turn loop is assembled by buildModelContext — one priority
      // order, one budget, visible trims. Subsystems contribute content; they
      // no longer push model context around this gate.
      // Static startup context is bounded by the task effort. The model still
      // gets a focused source pack, while lower-effort work no longer inherits
      // the old 60K-character default unnecessarily.
      const defaultModelContextBudget = this.config.contextBudget ?? {
        maxChars: Math.max(28_000, Math.min(48_000, effortPlan.contextBudget.maxBytes + 12_000)),
      };
      const modelContextBudget = isFollowUpPhase ? { maxChars: Math.min(26_000, defaultModelContextBudget.maxChars ?? 26_000) } : defaultModelContextBudget;
      const assembled = buildModelContext({
        system: systemPrompt,
        strategy: strategySection,
        memory: memorySection,
        protectedMemory: protectedSection,
        fileKnowledge: fileKnowledgeSection() || undefined,
        contextPack: contextNote || undefined,
        conversationHistory: isFollowUpPhase ? compactFollowUpConversation(this.config.conversationHistory) : this.config.conversationHistory,
        images: effectiveImages,
        attachments: this.config.attachments,
        supportsImages: this.config.supportsImages,
        followUp: followUpSection,
        budget: modelContextBudget,
        onTrim: (info) => this.emit(`context  trimmed ${info.section} (-${info.charsRemoved} chars) to fit the model window`),
      });
      for (const trim of assembled.trims) {
        this.emit(`context  ${trim.section} trimmed (-${trim.charsRemoved} chars) to fit the model window`);
      }
      if (assembled.imagesAttached > 0) this.emit(`images   ${assembled.imagesAttached} user image(s) attached`);
      if (assembled.imagesSkipped) this.emit('images   skipped — model does not support images');
      const messages = assembled.messages;

      if (resumeNote && ledger.data.mode !== 'chat' && ledger.data.acceptanceCriteria.length > 0 && ledger.data.acceptanceCriteria.every((criterion) => criterion.satisfied)) {
        messages.push({
          role: 'user',
          content:
            agentWorkflow ? 'Earlier work is preserved. Address and verify only the new request. Formal criteria and plans are optional for quick edits.' : 'The earlier scope is complete and preserved. Work only on the active follow-up request: add only new criteria, append only new plan steps, and verify only the new delta unless it changes prior behavior.',
        });
      }

      // Provider-resource verification rules ride with the connection list so
      // the model verifies through the provider's own reads from turn one:
      // DNS/port probes against internal identifiers and premature BLOCKED
      // declarations were the failure modes of real provider deployments.
      const providerContext = ledger.data.mode === 'chat' ? undefined : this.config.connectionContext?.();
      if (providerContext) {
        messages.push({
          role: 'user',
          content:
            'PROVIDER RESOURCE VERIFICATION RULES (apply whenever the task touches a resource managed by a saved connection):\n' +
            '- Verify provider-managed resources through the REGISTERED READ OPERATIONS (read back actual state) — not through DNS, ping, or port probes.\n' +
            '- Every verification has SEMANTIC PRECONDITIONS. Before treating a failed check as proof of failure, ask: where is this hostname/port SUPPOSED to resolve, from which machine, on which network? A provider resource identifier (UUID or internal hostname) is not a public DNS name — probing it from the host machine is an invalid test, not a failed deployment.\n' +
            '- Probe public endpoints (DNS, database ports like 5432, HTTP) ONLY when the architecture explicitly exposes the resource externally; internal app-to-database traffic runs on the provider private network.\n' +
            '- Keep criteria SEPARATE: (a) resource exists and is running — proven by provider read-back; (b) migration/configuration succeeded — proven by that application own command or logs. Never satisfy one of them with the other evidence.\n' +
            '- One failed verification method does NOT block the task: switch to a different valid verification path (provider read-back, provider logs, application health) before declaring anything blocked.\n' +
            `REGISTERED SAVED CONNECTIONS (metadata only):\n${providerContext}`,
        });
      }

      if (ledger.data.mode === 'chat') {
        ledger.setStatus('executing');
        this.emit('think  composing answer');
        this.emit('activity reasoning-reset');
        messages.push({
          role: 'user',
          content: `User request (chat mode — answer directly and helpfully without tools or action JSON envelopes; you may include fenced output suggestions, output form, or output ui blocks when clickable choices or structured UI help): ${activeGoal}`,
        });
        // Chat mode used to call the model with no signal, so Stop could not
        // cancel the stream. Mirror the native and loop paths: a per-run
        // controller that stop() aborts.
        this.abortController = new AbortController();
        if (this.aborted) this.abortController.abort();
        const chatReasoningSanitizer = createReasoningStreamSanitizer();
        const flushChatReasoning = () => {
          const tail = chatReasoningSanitizer.flush();
          if (tail) this.emit(`activity reasoning-delta ${JSON.stringify(tail)}`);
        };
        const reply = await llm.completeStream(
          messages,
          {
            effort: effortPlan.llmEffort ?? this.config.effort,
            signal: this.abortController.signal,
            onReasoningDelta: (delta: string) => {
              const safe = chatReasoningSanitizer.push(delta);
              if (safe) this.emit(`activity reasoning-delta ${JSON.stringify(safe)}`);
            },
            onStreamReset: () => {
              chatReasoningSanitizer.reset();
              this.emit('activity reasoning-reset');
            },
            onActivity: (activity: LlmActivityEvent) => {
              if (activity.type === 'reasoning') {
                this.emit('activity reasoning');
                this.publishReasoning(activity.text);
              } else if (activity.type === 'content') {
                flushChatReasoning();
                this.emit('activity content');
              } else if (activity.type === 'status' && activity.text) this.emit(`activity status ${activity.text}`);
            },
          },
          createProseStreamer((chunk) => this.emit(`tdelta ${chunk}`)),
        );
        flushChatReasoning();
        const parsedReply = parseReplyAction(reply);
        const cutAt = proseCutIndex(reply);
        const prose = applyOutputHygiene((parsedReply && cutAt >= 0 ? reply.slice(0, cutAt) : reply).trim());
        if (prose) this.emit(`say ${prose}`);
        ledger.setStatus('completed');
        ledger.completeActiveWorkPhase();
        const report = reporter.build(
          ledger,
          'complete',
          {
            summary: prose || 'Answered.',
            risks: [],
            followUps: [],
          },
          await getWorkspaceFingerprint(guard.activeWritableRoot),
          {
            goal: activeGoal,
            phase: { id: activeWorkPhase.id, kind: activeWorkPhase.kind, startedAt: activeWorkPhase.startedAt },
            evidenceStartIndex: activeWorkPhase.evidenceStartIndex,
            actionStartIndex: activeWorkPhase.actionStartIndex,
            criterionIds: ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)).map((criterion) => criterion.id),
          },
        );
        ledger.data.report = report;
        ledger.save();
        this.emit('done     completed — chat answer delivered');
        return { ledger, report };
      }

      ledger.setStatus('planning');

      // Token telemetry: attribute every call's input to its source so token
      // spend can be diagnosed. Everything pushed so far (system prompt,
      // strategy, context pack, resumed conversation, user images) forms the
      // byte-stable prefix that providers can prefix-cache across turns.
      const telemetry = new RunTelemetry();
      let prefixEnd = messages.length;
      if (ledger.data.contextPack) {
        telemetry.filesInContextPack =
          ledger.data.contextPack.primaryFiles.length +
          ledger.data.contextPack.testFiles.length +
          ledger.data.contextPack.relatedFiles.length +
          ledger.data.contextPack.configFiles.length;
      }
      // Explicit technology requirements bound this whole run: decisions and
      // their audits are checked against them.
      const explicitTech = detectExplicitTechnologies([activeGoal, ...ledger.data.acceptanceCriteria.map((c) => c.text), ...ledger.data.constraints]);

      // This counter belongs only to the main execution lane. Specialists have
      // their own trackers, so a weak reviewer cannot trip the parent breaker.
      let invalidStreak = 0;
      // Set when the rejected reply was an EMPTY turn that still carried a
      // reasoning trace: the thinking phase consumed the whole output budget.
      // Recovery advice differs from generic malformed replies (provider-neutral:
      // any model that reports reasoning_content/reasoning).
      let thinkingOnlyNoAction = false;
      // The most recent refused/unconfirmed provider write, preserved verbatim
      // (bounded): the anti-loop recovery controller hands it back to the model
      // so a reasoning-only spiral still converts into a concrete fix.
      let lastProviderRejection: { text: string; connectionId: string } | undefined;
      // The recovery controller may execute ONE safe provider read itself
      // (reasoning-only #2) so the next turn reasons over fresh facts.
      let recoveryReadExecuted = false;
      // Constrained protocol-repair budget (see MAX_PROTOCOL_REPAIRS).
      let protocolRepairsUsed = 0;
      // Set when a reply arrives without an executable action: the very next
      // observe() forces a compaction pass (long context correlates with
      // protocol drift), regardless of the normal compaction triggers.
      let driftCompactionRequested = false;
      // Provider-reported input tokens of the most recent model request (real
      // token counts, not chars/4). Emergency compaction reads this to shed
      // history BEFORE the next request when the working window is nearly full.
      let lastRequestInputTokens: number | undefined;
      interface ConnectionCallRecord {
        consecutiveCalls: number;
        consecutiveFailures: number;
        lastDataDigest?: string;
        lastProgressAt: { evidence: number; files: number; actions: number };
      }
      const connectionCallTracker = new Map<string, ConnectionCallRecord>();
      /** Consecutive saved-connection failures; drives dynamic reasoning-effort escalation. */
      let connectionFailureStreak = 0;
      /** Stable provider reads promoted to project memory this run (deduped per operation). */
      const promotedConnectionFacts = new Set<string>();
      const connectionOperationAttempts = new Map<string, number>();
      let lastExecutedActionTag: string | undefined;
      // Capability-resolution must be followed by a concrete action; a model
      // that re-requests the same missing capability instead of proposing the
      // documented operation gets blocked rather than looping forever.
      const capabilityResolutionNotes = new Map<string, number>();
      // Resource-id questions are held once while provider discovery is
      // available, so the model tries narrower reads before asking the user.
      const heldResourceIdQuestions = new Map<string, number>();
      // A successful provider read proves the connection works; allow the
      // reasoning-only recovery to fire again after real progress instead of
      // once per entire run.
      let concreteActionSinceLastAsk = false;      let followUpCriteriaAdded = false;
      let followUpPlanReviewHandled = false;
      let architectureAuditRejections = 0;
      let planningNudged = false;
      const malformed = new MalformedCallTracker(malformedPolicyFor(autonomy));
      let actionLaneHalted = false;
      // Protocol resets forced by unusable replies (persistent autonomy). Each
      // one re-arms the repair budget, downgrades the action protocol when it
      // can, and sheds the drift tail before the model is asked again.
      let protocolResets = 0;
      // True when the turn produced no final content at all (a contentless or
      // reasoning-only completion). That is a provider condition, never a
      // malformed reply, so it never counts as a strike.
      let lastEmptyReply = false;
      // Fail-fast keeps the original ONE-SHOT reasoning-only recovery: the
      // escalation may run once per run, and only for a reply that streamed
      // reasoning. Persistent autonomy is what makes it a repeating ladder.
      let emptyEscalationUsed = false;
      // CONSECUTIVE contentless-reply ladders. Any content resets it; once it
      // passes MAX_EMPTY_LADDER_CYCLES the provider is genuinely not answering
      // and the run reports that instead of looping forever.
      let emptyLadderCycles = 0;
      let emptyProviderGaveUp = false;
      let logicalRequestSequence = 0;
      let actionProtocolMode: 'native' | 'structured_text' | 'text' =
        this.config.actionProtocolMode === 'structured_text' || this.config.actionProtocolMode === 'text' ? this.config.actionProtocolMode : 'native';
      const actionsAtStart = ledger.data.actions.length;
      let conversationControl = conversationIntent(resumeNote ?? activeGoal);
      let preservePausedWork = Boolean(conversationControl && this.config.resume && !resumedCompletedScope);
      let conversationCompleted = false;
      let exitReason: 'complete' | 'blocked' | 'stalled' = 'stalled';
      let completionInput: { summary: string; risks: string[]; followUps: string[] } | undefined;

      // Adaptive effort enforcement (P1 — effort planner): the plan sets a turn
      // budget and a specialist budget. The turn budget is DYNAMIC: it extends
      // itself whenever the run keeps producing verified progress (evidence,
      // satisfied criteria, completed steps, changed files) and only stalls when
      // turns are being spent without any of those moving.
      const effortMaxTurns = effortPlan?.maxTurns ?? Number.MAX_SAFE_INTEGER;
      let effortMaxSpecialists = autonomy.persistent ? Number.MAX_SAFE_INTEGER : (effortPlan?.maxSpecialists ?? Number.MAX_SAFE_INTEGER);
      const BUDGET_EXTENSIONS_MAX = 4;
      // A user-set ceiling outranks everything below; without one, persistent
      // autonomy extends the estimate for as long as the work keeps moving.
      const userTurnCeiling = turnCeilingFor(autonomy);
      const budgetExtensionTurns = Number.isFinite(effortMaxTurns) ? Math.max(10, Math.ceil(effortMaxTurns / 2)) : 0;
      let budgetCap = effortMaxTurns;
      let budgetExtensions = 0;
      const progressSnapshot = (): { evidence: number; satisfied: number; files: number; todos: number; browses: number; distinctOk: number } => ({
        evidence: new Set(ledger.data.evidence.filter(e => e.passed && !e.stale).map(e => `${e.command ?? e.label}:${e.workspaceFingerprint}`)).size,
        satisfied: ledger.data.acceptanceCriteria.filter((c) => c.satisfied).length,
        files: ledger.data.filesChanged?.length ?? 0,
        // Checked todos are real execution progress — they let fine-grained
        // breakdowns keep the dynamic budget alive without new evidence records.
        todos: ledger.data.plan.reduce((n, s) => n + (s.subtasks?.filter((t) => t.done).length ?? 0), 0),
        // Visual-verification turns are real progress on UI work: screenshot /
        // click-through inspection produces no new commands or diffs, but a run
        // that is actively LOOKING at what it built must not be killed mid-QA.
        browses: new Set(ledger.data.actions.filter((a) => a.tool === 'browse' && a.status === 'success')
          .map(a => `${a.paramsHash}:${a.verifiedWorkspaceFingerprint ?? a.observation ?? ''}`)).size,
        // Distinct successful actions = genuinely new work (a repeated identical
        // call does not grow the set). Diagnosis/reading turns used to register
        // ZERO progress and stalled runs that were actively making new attempts.
        distinctOk: new Set(ledger.data.actions.filter((a) => a.status === 'success').map((a) => a.paramsHash)).size,
      });
      let lastProgress = progressSnapshot();
      let turns = 0;
      let budgetWarned = false;
      let delegateSlotsUsed = 0;
      const verificationAttempts = new VerificationAttempts();
      const commandVerificationScopes = new Map<string, unknown>();
      let verificationRecoveryExhausted = false;
      const deferredBlocks = new Map<string, number>();
      // Freeze ordinary execution only after current proof and contracted work
      // are ready. Required gate failures and new user input reopen recovery.
      let finalization = { active: false, remaining: FINALIZATION_ACTION_BUDGET };
      let finalizationRecoveryFingerprint: string | undefined;
      let finalizationSuspended = false;
      const rejectCompletion = (gate: string, reason: string, fingerprint: string): void => {
        finalization.active = false;
        // Timestamps and evidence IDs are excluded: repeating the same check
        // must not reset recovery, but a repair or changed outcome must.
        const latestChecks = new Map(ledger.data.evidence.map(e => [e.command ?? e.label, [e.passed, e.stale, e.workspaceFingerprint, e.passed ? '' : verificationFailureSignature(e.outputExcerpt)]]));
        const signature = JSON.stringify([fingerprint, [...latestChecks].sort(([a], [b]) => String(a).localeCompare(String(b))),
          ledger.data.plan.map(step => [step.id, step.status, step.subtasks?.map(todo => todo.done)]),
          ledger.data.acceptanceCriteria.map(criterion => [criterion.id, criterion.satisfied]), ledger.data.blockers]);
        const attempts = verificationAttempts.reject(gate, signature);
        if ((gate === 'visual-verification' || gate === 'visual-reference') && !this.config.browser?.available()) {
          ledger.addBlocker(`Final UI verification requires a browser, but this host has no browser available: ${reason}`);
          exitReason = 'blocked';
          observe(reason);
        } else if (attempts >= 6) {
          const stalled = `The agent repeatedly requested completion without resolving ${gate}, even after an alternative recovery prompt: ${reason}. Work and evidence are preserved for continuation.`;
          ledger.addBlocker(stalled);
          exitReason = 'stalled';
          verificationRecoveryExhausted = true;
          observe(stalled);
        } else if (attempts >= 3) {
          observe(`TRY AN ALTERNATIVE for ${gate}: ${reason}. Diagnose the failing method and use a different valid check, fix the environment, or repair the actual failure. Reuse unchanged passing evidence; do not restart the task. A repeated completion claim is not a recovery attempt. Use request_block with the concrete prerequisite only if authorized alternatives are unavailable.`);
        } else {
          observe(`COMPLETION REJECTED by ${gate} gate — ${reason}. Continue with a concrete repair or verification; request_block if a dependency prevents progress.`);
        }
      };
      let instructionGateRejections = 0;
      let qualityReviewRejections = 0;
      let completionAttempts = 0;
      let specialistOrVerificationUncertain = false;
      // A strict-risk task (security, payments, or data integrity) must not
      // silently complete after the reviewer has exhausted its automatic repair
      // rounds. Keep the last concrete concern for an explicit release decision.
      let unresolvedQualityReview: string | undefined;
      let unresolvedQualityReviewFingerprint: string | undefined;
      let planReconcileRejections = 0;
      let isBugTask = classifyTaskKind(activeGoal) === 'bug-fix';
      const effortNote = buildPlanNote(effortPlan, riskPlan);
      const activePhaseStateScope = () => ({
        goal: activeGoal,
        criterionIds: ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)).map((criterion) => criterion.id),
        planStepIds: ledger.data.plan.filter((step) => !activeWorkPhase.priorPlanStepIds.includes(step.id)).map((step) => step.id),
        evidenceStartIndex: activeWorkPhase.evidenceStartIndex,
        ...(isFollowUpPhase ? { files: ledger.data.filesChanged.slice(activeWorkPhase.fileStartIndex ?? 0) } : {}),
      });
      const activePhaseData = (): TaskLedgerData => ({
        ...ledger.data,
        acceptanceCriteria: ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)),
        plan: ledger.data.plan.filter((step) => !activeWorkPhase.priorPlanStepIds.includes(step.id)),
        evidence: ledger.data.evidence.slice(activeWorkPhase.evidenceStartIndex),
        actions: ledger.data.actions.slice(activeWorkPhase.actionStartIndex),
        // Include new files and re-edits from this phase, without inheriting
        // UI work from an unrelated earlier request. Non-git workspaces also
        // need this: a Git diff cannot enumerate their changed files.
        filesChanged: isFollowUpPhase
          ? ledger.data.filesChanged.filter((file, index) => index >= (activeWorkPhase.fileStartIndex ?? 0) || ledger.data.actions.slice(activeWorkPhase.actionStartIndex).some(a => a.status === 'success' && (a.paramsSummary === `write ${file}` || a.paramsSummary === `edit ${file}`)))
          : ledger.data.filesChanged,
        planDesign: isFollowUpPhase ? undefined : ledger.data.planDesign,
      });

      const ask = async (note?: string): Promise<ParsedAction | undefined> => {
        const conversationNote = conversationControl
          ? `USER CONVERSATION REQUEST: ${conversationControl === 'pause' ? 'Execution is paused. Discuss or answer first; do not run tools or change the plan.' : 'Answer the user question first; only read-only inspection needed for that answer is allowed.'} Use complete with chat:true and a natural response, or ask_user when their input is needed. Preserve unfinished work and wait for a new instruction before continuing it.`
          : '';
        const liveConnections = this.config.connectionContext?.();
        const liveContext = liveConnections ? `CURRENT REGISTERED CONNECTIONS AND CAPABILITIES (refresh, metadata only):\n${liveConnections}` : '';
        const stateMsgContent = buildStateMessage(ledger, [note, conversationNote, liveContext].filter(Boolean).join('\n\n'), activeSkillsSection(), activePhaseStateScope(), fileKnowledgeSection());
        const lastMsg = messages[messages.length - 1];
        if (lastMsg && lastMsg.role === 'user' && typeof lastMsg.content === 'string' && (lastMsg.content.startsWith('TASK AUTHORITY') || lastMsg.content.includes('TASK AUTHORITY (Precedence:'))) {
          lastMsg.content = stateMsgContent;
        } else {
          messages.push({ role: 'user', content: stateMsgContent });
        }
        const compactionPolicy = compactionPolicyForWindow(this.config.contextWindowTokens, this.config.compaction);
        const estChars = estimatePromptChars(messages);
        const estTokens = estimatePromptTokens(messages);
        const maxTokensAllowed = this.config.contextWindowTokens
          ? Math.floor(this.config.contextWindowTokens * 0.85)
          : 350_000;
        const maxCharsAllowed = Math.min(
          1_200_000,
          this.config.contextWindowTokens ? Math.floor(this.config.contextWindowTokens * 3.5 * 0.85) : 1_200_000,
        );

        if (estChars > maxCharsAllowed || estTokens > maxTokensAllowed) {
          this.emit('activity status Compacting…');
          compactHistory(messages, (t) => this.emit(t), {
            force: true,
            keepRecent: 2,
            charBudget: Math.min(compactionPolicy.charBudget, 800_000),
            snapshot: renderContextSnapshot(buildContextSnapshot(ledger.data)),
          });
          this.emit('activity status Thinking');
        }
        this.emit('think  reviewing task state and choosing the next action');
        let pending = '';
        let lastFlush = Date.now();
        let flushTimer: ReturnType<typeof setTimeout> | undefined;
        const flush = (): void => {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = undefined;
          }
          if (pending) this.emit(`tdelta ${pending}`);
          pending = '';
          lastFlush = Date.now();
        };
        const sink = (chunk: string): void => {
          pending += chunk;
          // Flush a small threshold immediately; otherwise queue a short timer.
          // Providers stall for seconds between deltas, and waiting for the NEXT
          // delta left narration invisible until the turn ended.
          if (pending.length >= 24 || Date.now() - lastFlush > 50) {
            flush();
            return;
          }
          if (!flushTimer) flushTimer = setTimeout(flush, 25);
        };
        let streamingAction = false;
        const onActionHint = (status: string): void => {
          streamingAction = true;
          this.emit(`activity status ${status}`);
        };
        let streamer = createProseStreamer(sink, onActionHint);
        const resetProse = (): void => {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = undefined;
          }
          pending = '';
          streamingAction = false;
          streamer = createProseStreamer(sink, onActionHint);
        };
        // One lane down the compatibility ladder. Native function tools are the
        // most capable and the most likely to be rejected, so a provider that
        // keeps producing unusable replies gets the plainest protocol left.
        const downgradeActionProtocol = (): boolean => {
          if (actionProtocolMode === 'native') {
            actionProtocolMode = 'structured_text';
            return true;
          }
          if (actionProtocolMode === 'structured_text') {
            actionProtocolMode = 'text';
            return true;
          }
          return false;
        };
        this.abortController = new AbortController();
        let callUsage: LlmUsage | undefined;
        const phase = ledger.data.status === 'intake' || ledger.data.status === 'planning' || ledger.data.status === 'review' ? 'planning' : 'execution';
        const logicalRequestId = `${ledger.data.taskId}:main:${++logicalRequestSequence}`;
        const callOpts = (
          protocolMode: 'native' | 'structured_text' | 'text',
          maxTransportAttempts: number,
          override?: { effort?: EffortLevel; outputBudgetTokens?: number },
        ) => ({
          // Dynamic effort escalation: after repeated saved-connection
          // failures the next turn reasons harder (the provider interaction
          // is clearly non-trivial) unless an explicit per-call override
          // already pins the effort.
          effort:
            connectionFailureStreak >= 2 && override?.effort === undefined
              ? 'high'
              : override?.effort ?? effortPlan.llmEffort ?? this.config.effort,
          signal: this.abortController!.signal,
          logicalRequestId,
          maxTransportAttempts,
          protocolMode,
          maxContextTokens: this.config.contextWindowTokens,
          ...(override?.outputBudgetTokens !== undefined ? { outputBudgetTokens: override.outputBudgetTokens } : {}),
          ...(protocolMode === 'native' ? { tools: [GITU_ACTION_TOOL], toolChoice: 'required' as const } : protocolMode === 'structured_text' ? { json: true } : {}),
          onUsage: (u: LlmUsage) => {
            callUsage = u;
            lastRequestInputTokens = u.inputTokens;
          },
          onActivity: (activity: LlmActivityEvent) => {
            if (activity.type === 'reasoning') {
              this.emit('activity reasoning');
              this.publishReasoning(activity.text);
            } else if (activity.type === 'content') {
              flushLoopReasoning();
              if (!streamingAction) this.emit('activity content');
            } else if (activity.type === 'tool') {
              flushLoopReasoning();
              streamingAction = true;
              this.emit('activity tool');
            } else if (activity.type === 'status' && activity.text) {
              this.emit(`activity status ${activity.text}`);
            }
          },
          onStreamReset: () => {
            // The connection died after partial deltas went out and the LLM
            // client fell back to a full completion. Discard streamed state so
            // the authoritative final text is not overlaid on stale fragments.
            resetProse();
            loopReasoningSanitizer.reset();
            this.emit('activity reasoning-reset');
          },
          onReasoningDelta: (delta: string) => {
            const safe = loopReasoningSanitizer.push(delta);
            if (safe) this.emit(`activity reasoning-delta ${JSON.stringify(safe)}`);
          },
        });
        const loopReasoningSanitizer = createReasoningStreamSanitizer();
        const flushLoopReasoning = () => {
          const tail = loopReasoningSanitizer.flush();
          if (tail) this.emit(`activity reasoning-delta ${JSON.stringify(tail)}`);
        };
        const callOnce = async (
          protocolMode: 'native' | 'structured_text' | 'text',
          maxTransportAttempts: number,
          override?: { effort?: EffortLevel; outputBudgetTokens?: number },
        ): Promise<LlmTurnResult> => {
          loopReasoningSanitizer.reset();
          this.emit('activity reasoning-reset');
          this.emit('activity reasoning');
          let r: LlmTurnResult;
          try {
            r = await requestLlmTurn(llm, messages, callOpts(protocolMode, maxTransportAttempts, override), (delta) => streamer(delta));
          } catch (err) {
            // A compatible endpoint may accept ordinary completions while not
            // supporting SSE. Downgrade explicitly to the non-streaming turn
            // API, retaining the same logical request ID and only the unused
            // transport budget. This keeps a stream failure from hiding a
            // second HTTP attempt inside the client, and applies to native
            // tool requests too — a broken stream must not fail the run.
            if (err instanceof LlmError && err.details.kind === 'streaming_incompatible') {
              r = await requestLlmTurn(llm, messages, callOpts(protocolMode, Math.max(1, maxTransportAttempts - 1), override));
            } else {
              throw err;
            }
          }
          flushLoopReasoning();
          flush();
          telemetry.recordCall(messages, callUsage, prefixEnd, phase);
          return r;
        };
        const finishParse = (r: string): ParsedAction | undefined => {
          let parsed = parseReplyAction(r);
          if (!parsed) {
            // Protocol drift: reasoning models narrate with braces before the
            // real action — try the structured object that CLOSES LAST.
            parsed = parseAction(extractLastJsonObject(r));
          }
          if (!parsed && /```(?:json)?\s*([\s\S]*?)```/i.test(r)) {
            const match = /```(?:json)?\s*([\s\S]*?)```/i.exec(r);
            if (match && match[1]) {
              parsed = parseReplyAction(match[1]) ?? parseAction(extractLastJsonObject(match[1]));
            }
          }
          if (!parsed) {
            // in the reasoning trace and only emit commentary as visible content.
            const reasoning = llm.lastReasoning;
            if (reasoning) parsed = parseReplyAction(reasoning) ?? parseAction(extractLastJsonObject(reasoning));
          }
          return parsed;
        };
        /**
         * Re-ask after a completion with no final content. Provider 502s,
         * truncated streams, and reasoning models that spend the whole
         * completion budget on the trace all surface identically: an empty
         * visible reply. The ladder escalates in place — backoff retries, then
         * less reasoning effort with a larger reserved output budget, then a
         * protocol downgrade with a forced compaction and a patient pause — so
         * three provider hiccups can never end a task. The last turn observed
         * is returned either way; the caller decides what to say about it.
         */
        const recoverEmptyCompletion = async (
          first: LlmTurnResult,
        ): Promise<{ turn: LlmTurnResult; reply: string; parsed: ParsedAction | undefined }> => {
          let turn = first;
          let reply = actionReplyFromTurn(turn);
          let parsed = finishParse(reply);
          const settle = async (next: LlmTurnResult): Promise<boolean> => {
            turn = next;
            reply = actionReplyFromTurn(next);
            parsed = finishParse(reply);
            return Boolean(parsed) || Boolean(reply.trim());
          };

          const persistent = autonomy.persistent;
          const wait = this.config.recoverySleep ?? ((ms: number) => sleepWithSignal(ms, this.abortController?.signal));
          const retries = persistent ? MAX_EMPTY_REPLY_RETRIES : 2;
          for (let attempt = 1; attempt <= retries; attempt += 1) {
            if (this.aborted) return { turn, reply, parsed };
            const delayMs = computeResilientDelay(attempt - 1, EMPTY_REPLY_RETRY_BASE_MS, EMPTY_REPLY_RETRY_MAX_MS);
            this.emit(`recover  empty completion from provider — retry ${attempt}/${retries} in ${Math.round(delayMs / 1000)}s`);
            const compactionPolicy = compactionPolicyForWindow(this.config.contextWindowTokens, this.config.compaction);
            const retryChars = estimatePromptChars(messages);
            const retryTokens = estimatePromptTokens(messages);
            const retryMaxTokens = this.config.contextWindowTokens ? Math.floor(this.config.contextWindowTokens * 0.85) : 350_000;
            const retryMaxChars = Math.min(1_200_000, this.config.contextWindowTokens ? Math.floor(this.config.contextWindowTokens * 3.5 * 0.85) : 1_200_000);
            if (retryChars > retryMaxChars || retryTokens > retryMaxTokens) {
              this.emit('activity status Compacting…');
              compactHistory(messages, (t) => this.emit(t), {
                force: true,
                keepRecent: 2,
                charBudget: Math.min(compactionPolicy.charBudget, 800_000),
                snapshot: renderContextSnapshot(buildContextSnapshot(ledger.data)),
              });
              this.emit('activity status Thinking');
            }
            await wait(delayMs);
            if (this.aborted) return { turn, reply, parsed };
            resetProse();
            if (await settle(await callOnce(actionProtocolMode, 2))) return { turn, reply, parsed };
          }

          if (!persistent && emptyEscalationUsed) {
            return { turn, reply, parsed };
          }
          emptyEscalationUsed = true;

          // The reasoning trace most likely consumed the shared completion
          // budget: reason one step less and reserve more room for the action.
          // This escalation is the original reasoning-only recovery, so it runs
          // under BOTH policies — only the repeats and the cooldown below belong
          // to persistent autonomy.
          const baseEffort = effortPlan.llmEffort ?? this.config.effort;
          const lowerEffort = reduceEffortOneLevel(baseEffort);
          this.emit(
            `recover  no final content from provider — re-asking with ${lowerEffort ? `effort ${baseEffort} → ${lowerEffort}` : 'a larger reserved output budget'}`,
          );
          resetProse();
          if (
            await settle(
              await callOnce(actionProtocolMode, 2, {
                effort: lowerEffort ?? baseEffort,
                outputBudgetTokens: recoveryBudgetTokens(baseEffort),
              }),
            )
          ) {
            return { turn, reply, parsed };
          }
          if (!persistent) return { turn, reply, parsed };

          // Still nothing: change lanes and shed the drift tail. A consecutive
          // ladder count past the limit ends the run with a provider failure —
          // an engine cannot manufacture content a provider refuses to send,
          // and pretending otherwise would spin forever.
          const downgraded = downgradeActionProtocol();
          emptyLadderCycles += 1;
          if (emptyLadderCycles > MAX_EMPTY_LADDER_CYCLES) {
            emptyProviderGaveUp = true;
            this.emit(
              `recover  provider returned no content across ${emptyLadderCycles} consecutive recovery ladders — reporting the provider failure`,
            );
            return { turn, reply, parsed };
          }
          driftCompactionRequested = true;
          const cooldownMs = computeResilientDelay(emptyLadderCycles, EMPTY_REPLY_RETRY_BASE_MS, EMPTY_REPLY_RETRY_MAX_MS);
          this.emit(
            `recover  provider returned no final content again — ${downgraded ? `switching to ${actionProtocolMode} compatibility, ` : ''}compacting context, pausing ${Math.round(cooldownMs / 1000)}s before the next attempt (cycle ${emptyLadderCycles})`,
          );
          if (this.aborted) return { turn, reply, parsed };
          await wait(cooldownMs);
          return { turn, reply, parsed };
        };

        let turn: LlmTurnResult;
        if (actionProtocolMode === 'native') {
          try {
            turn = await callOnce('native', 3);
          } catch (err) {
            // A provider that rejects our function schema is not a malformed
            // model reply. Cache the downgrade for this execution lane and spend
            // only the two remaining transport attempts on compatibility.
            if (!(err instanceof LlmError) || err.details.kind !== 'tool_protocol_incompatible') throw err;
            actionProtocolMode = 'structured_text';
            this.emit('protocol native tools unsupported by this provider — using structured action compatibility');
            resetProse();
            try {
              turn = await callOnce('structured_text', 2);
            } catch (fallbackErr) {
              if (!(fallbackErr instanceof LlmError) || fallbackErr.details.kind !== 'tool_protocol_incompatible') throw fallbackErr;
              actionProtocolMode = 'text';
              this.emit('protocol JSON mode unsupported by this provider — using text action compatibility');
              resetProse();
              turn = await callOnce('text', 1);
            }
          }
        } else {
          try {
            turn = await callOnce(actionProtocolMode, 3);
          } catch (err) {
            if (actionProtocolMode !== 'structured_text' || !(err instanceof LlmError) || err.details.kind !== 'tool_protocol_incompatible') throw err;
            actionProtocolMode = 'text';
            this.emit('protocol JSON mode unsupported by this provider — using text action compatibility');
            resetProse();
            turn = await callOnce('text', 2);
          }
        }
        let reply = actionReplyFromTurn(turn);
        let parsed = finishParse(reply);
        // A completion with no final content is a PROVIDER condition, not a
        // model mistake. Upstream 5xx replies, truncated streams, and reasoning
        // models that spend the whole completion budget on the trace all
        // surface the same way — an empty visible reply — so it goes through
        // the ladder before anything else can count against the model.
        lastEmptyReply = false;
        if (!parsed && !reply.trim()) {
          const recovered = await recoverEmptyCompletion(turn);
          turn = recovered.turn;
          reply = recovered.reply;
          parsed = recovered.parsed;
          if (!parsed) {
            lastEmptyReply = true;
            thinkingOnlyNoAction = Boolean(turn.metadata.reasoning);
          }
        }
        if (!parsed && reply.trim() && !thinkingOnlyNoAction && protocolRepairsUsed < MAX_PROTOCOL_REPAIRS) {
          // Protocol-repair layer: the reply carried content but no usable
          // action (the model drifted into prose). One constrained call — the
          // repair model when the host provides one, else the same model —
          // asking for EXACTLY the action object. A repair only PRODUCES a
          // candidate action: policy, the executor, and the evidence gates
          // still own everything else.
          protocolRepairsUsed += 1;
          this.emit(`repair  protocol-repair call ${protocolRepairsUsed}/${MAX_PROTOCOL_REPAIRS} — requesting exactly one executable action`);
          try {
            const repairTurn = await requestLlmTurn(
              this.config.protocolRepairLlm ?? llm,
              [...messages, { role: 'user', content: PROTOCOL_REPAIR_INSTRUCTION }],
              callOpts(actionProtocolMode, 2, { effort: 'low' }),
            );
            const repairedReply = actionReplyFromTurn(repairTurn);
            const repaired = finishParse(repairedReply);
            if (repaired) {
              this.emit('repair  recovered an executable action from the repair call');
              reply = repairedReply;
              parsed = repaired;
              turn = repairTurn;
            }
          } catch {
            /* repair is best-effort — the reply counts as malformed below */
          }
        }
        const cutAt = proseCutIndex(reply);
        const prose = (cutAt >= 0 ? reply.slice(0, cutAt) : '').trim();
        if (prose) this.emit(`say ${prose}`);
        else if (parsed) {
          const summary = visibleActionSummary(parsed);
          if (summary) this.emit(`say ${summary}`);
        }
        // Assistant history is echoed on the wire with its reasoning trace.
        // DeepSeek's thinking loop REQUIRES the prior reasoning_content to be
        // sent back on every tools-carrying request — dropping it makes the
        // provider reject the request with HTTP 400 and look like "native
        // tools unsupported". Tool calls are NOT replayed: the harness
        // executes them itself and answers with a user observation, so a
        // tool_calls message without matching tool results would be invalid.
        messages.push({
          role: 'assistant',
          content: reply,
          ...(turn.metadata.reasoning ? { reasoningContent: turn.metadata.reasoning } : {}),
        });
        if (!parsed && lastEmptyReply && autonomy.persistent) {
          // Already carried through the empty-completion ladder. It is waste
          // worth recording, but it is not a model strike: a run must not end
          // because a provider hiccupped. (A host that explicitly asked for
          // fail-fast limits still counts it, exactly as it used to.)
          telemetry.noteWastedCall();
        } else if (!parsed) {
          invalidStreak += 1;
          telemetry.noteWastedCall();
          driftCompactionRequested = true;
          const verdict = malformed.note('unparseable');
          logParseFailure(ledger.data.taskId, reply, llm.lastReasoning);
          this.emit(
            thinkingOnlyNoAction
              ? `warn    reply contained only reasoning with no final content (streak ${invalidStreak}) — thinking likely consumed the entire output budget`
              : `warn    response had no executable action (streak ${invalidStreak}) — raw reply saved to logs/parse-failures.log`,
          );
          if (verdict.halt) {
            if (autonomy.persistent) {
              // Last rung of the ladder, deliberately NOT the end of the run:
              // force the strongest change of approach available and ask again.
              protocolResets += 1;
              malformed.reset();
              protocolRepairsUsed = 0;
              driftCompactionRequested = true;
              const downgraded = downgradeActionProtocol();
              this.emit(
                `recover  protocol reset ${protocolResets} — ${verdict.streak} unusable replies, re-arming repair${downgraded ? ` and using ${actionProtocolMode} compatibility` : ''}`,
              );
              this.emit(
                `say     Recovered from ${verdict.streak} unusable replies —${downgraded ? ` switched to ${actionProtocolMode} compatibility,` : ''} re-armed protocol repair, compacted context, and continuing (protocol reset ${protocolResets}).`,
              );
            } else {
              actionLaneHalted = true;
              ledger.addBlocker(`Main execution lane stopped after ${verdict.streak} consecutive responses without an executable action.`);
              this.emit(`halt    main execution lane stopped after ${verdict.streak} malformed/no-action replies`);
            }
          }
        } else {
          invalidStreak = 0;
          // Real content arrived: the provider is answering again, so the
          // consecutive-empty count starts over.
          if (reply.trim()) emptyLadderCycles = 0;
          // A syntactically valid high-level action is real recovery. Tool calls
          // reset only after executor validation below, so malformed parameters
          // still accumulate across turns.
          if (parsed.type !== 'tool_call' && parsed.type !== 'parallel') malformed.reset();
        }
        return parsed;
      };

      // Called only after a successful run_command. An explicit stepId limits
      // completion to that step; untagged checks cover every exact match.
      const completeVerifiedPlanSteps = async (command: string, stepId?: string): Promise<void> => {
        if (!command.trim()) return;
        const steps = stepId ? [ledger.step(stepId)] : ledger.data.plan;
        for (const step of steps) {
          // 'cancelled' must stay terminal: a passing command that happens to
          // match a cancelled step's verification must not resurrect it to done.
          if (!step || step.status === 'done' || step.status === 'cancelled' || !step.verification || !commandsMatch(step.verification, command)) continue;
          ledger.updateStep(step.id, { status: 'done' });
          await checkpoints.snapshot(ledger, step.id, step.description.slice(0, 60));
          this.emit(`step     ${step.id} done — verification "${command}" passed`);
        }
      };

      const observe = (content: string | LlmContentPart[]): void => {
        if (typeof content === 'string' && messages.length > 0) {
          const last = messages[messages.length - 1];
          if (last && last.role === 'user' && typeof last.content === 'string' && last.content === content) {
            return;
          }
        }
        messages.push({ role: 'user', content });
        const lengthBefore = messages.length;
        // Protocol-drift hygiene: a reply without an executable action forces
        // the very next compaction pass regardless of the normal triggers —
        // long context correlates with protocol drift, so the tail gets shed
        // before the model is asked again.
        const driftCompaction = driftCompactionRequested;
        driftCompactionRequested = false;
        // Model-aware compaction: thresholds derive from the selected model's
        // actual context window (explicit config.compaction overrides win).
        // When provider usage reports the LAST request already near the
        // working ceiling, the next turn compacts before asking the model —
        // real token counts are authoritative, chars/4 is only the fallback.
        const compactionPolicy = compactionPolicyForWindow(this.config.contextWindowTokens, this.config.compaction);
        const usageEmergency =
          compactionPolicy.emergencyInputTokens !== undefined &&
          typeof lastRequestInputTokens === 'number' &&
          lastRequestInputTokens > compactionPolicy.emergencyInputTokens;
        if (usageEmergency) {
          this.emit(`context  last request used ${lastRequestInputTokens} input tokens (emergency threshold ${compactionPolicy.emergencyInputTokens}) — compacting before the next turn`);
        }
        const compactionOpts = {
          charBudget: compactionPolicy.charBudget,
          keepRecent: compactionPolicy.keepRecent,
          triggerMessages: compactionPolicy.triggerMessages,
          ...(usageEmergency ? { force: true, keepRecent: Math.min(compactionPolicy.keepRecent, 6) } : {}),
          ...(driftCompaction ? { force: true, keepRecent: 3, triggerMessages: 4 } : {}),
          // Memory-aware compaction: the canonical snapshot rides in the digest
          // and durable failure lessons are extracted into project memory
          // (deduped) before the verbose history is dropped.
          snapshot: renderContextSnapshot(buildContextSnapshot(ledger.data)),
          onExtract: ({ failures }: { failures: string[] }): void => {
            // Normalize the FORMATTED lesson claim the same way the store's
            // dedupe does — raw failure text never matches "FAILURE: … | CAUSE: …"
            // claims verbatim, so the previous exact-match set never fired.
            const normalizeClaim = (s: string): string =>
              s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
            const known = new Set(memory.query({ type: 'failure' }).map((m) => normalizeClaim(m.claim)));
            for (const failure of failures.slice(-3)) {
              const claim = failure.replace(/^RESULT \[error\]\s*/, '').slice(0, 200);
              const [action, cause] = claim.split(' | ');
              const lessonKey = normalizeClaim(
                `FAILURE: ${action ?? claim} | CAUSE: ${cause ?? 'cause not captured — diagnose on recurrence'}`,
              );
              if (!claim.trim() || known.has(lessonKey)) continue;
              known.add(lessonKey);
              // Structured failure lesson (review Phase 12): action + observed
              // failure in one retrievable record; the diagnostic cause is the
              // part after the '|' separator when present.
              const added = memory.addFailureLesson({
                action: action ?? claim,
                cause: cause ?? 'cause not captured — diagnose on recurrence',
                scope: guard.lock.name,
                confidence: 0.75,
              });
              // Learned patterns (review Phase 13): repeated verified failures
              // earn a pattern memory — never a single speculative observation.
              if (!added.created) {
                const pattern = memory.maybePromotePattern({
                  entryId: added.entry.id,
                  patternClaim: `Repeated failure pattern — ${claim.slice(0, 140)}. Check for this before retrying similar work.`,
                  scope: guard.lock.name,
                });
                if (pattern) {
                  const key = memoryPatternKey(pattern.scope, pattern.claim);
                  if (!announcedMemoryPatterns.has(key)) {
                    announcedMemoryPatterns.add(key);
                    this.emit(`memory   pattern promoted from repeated failures (${pattern.claim.slice(0, 90)})`);
                  }
                }
              }
            }
          },
        };
        if (compactHistory(messages, (t) => this.emit(t), compactionOpts)) {
          this.emit('activity status Compacting…');
          telemetry.noteCompaction();
          const lastAction = ledger.data.actions.at(-1);
          executor.noteCompaction(lastAction?.id);
          // Durable user-reference images must survive compaction: if the
          // image-bearing message was digested away, splice the active visual
          // references back in so the model never loses what the user showed it.
          if (restoreVisualReferencesAfterCompaction(messages, rehydratedVisuals, this.config.supportsImages ?? false)) {
            this.emit('visual-ref durable user-reference image(s) restored into model context after compaction');
          }
          // A compact state message is always authoritative; make full skill
          // instructions available again on the next turn if their one-time
          // copy was absorbed into the digest.
          reloadActiveSkillInstructions();
          // Protected-state reconstruction (review two-tier model): compaction
          // digests the intake-era memory messages along with the old history.
          // Long missions must not lose durable guidance exactly when compaction
          // makes it most needed — re-inject BOTH the Tier 1 protected section
          // and the Tier 2 relevant-memory section right after the fresh digest
          // so they survive every compaction generation.
          if (protectedSection) {
            messages.splice(2, 0, { role: 'user', content: protectedSection });
          }
          if (memorySection) {
            messages.splice(protectedSection ? 3 : 2, 0, { role: 'user', content: memorySection });
          }
          // Compaction removes messages[1..keepFrom) and inserts the digest at
          // index 1, shifting every retained message. The prefix boundary must
          // move with it — otherwise later calls misattribute live history as a
          // stable cached prefix and stripStaleImages silently skips.
          prefixEnd = shiftPrefixEndAfterCompaction(prefixEnd, lengthBefore - COMPACT_KEEP_RECENT);
          this.emit('activity status Thinking');
        }
      };

      /**
       * A repeated-action guard reached its limit. Under persistent autonomy the
       * engine changes approach and continues: the guard's window is reset so
       * the next repetition is measured fresh, and the model is told what to do
       * instead of what just failed. Only an explicit fail-fast policy still
       * lets a repeated call end the run.
       */
      const recoverFromRepeatedAction = (
        blocker: string,
        guidance: string,
        reset: () => void,
      ): 'continue' | 'stop' => {
        if (!autonomy.persistent) {
          ledger.addBlocker(blocker);
          exitReason = 'stalled';
          return 'stop';
        }
        reset();
        this.emit(`recover  ${blocker} — continuing with a change of approach`);
        observe(`${blocker} Do not repeat it — ${guidance}`);
        return 'continue';
      };

      const admitQueuedMessages = (): boolean => {
        const hadMessages = this.inbox.length > 0 || this.taggedFolderNotices.length > 0;
        if (hadMessages) {
          finalization = { active: false, remaining: FINALIZATION_ACTION_BUDGET };
          finalizationRecoveryFingerprint = undefined;
          // Old criteria cannot freeze newly requested work before the model
          // has incorporated that request into its contract.
          finalizationSuspended = true;
        }
        while (this.taggedFolderNotices.length > 0) observe(`REFERENCE FOLDER UPDATE: ${this.taggedFolderNotices.shift()}`);
        while (this.inbox.length > 0) {
          const queued = this.inbox.shift()!;
          this.emit(`user-msg ${queued.text}`);
          const steered = classifyFollowUp(queued.text);
          const intent = conversationIntent(queued.text);
          if (intent) {
            conversationControl = intent;
            preservePausedWork = true;
            this.config.subagents?.stop('User requested discussion before continuing.');
          } else if (conversationControl && steered.kind === 'CONTINUE') {
            // Only an explicit continuation clears a pause inside the same
            // admission batch. Extra requirements sent after "stop first"
            // must remain on hold until the user actually says to continue.
            conversationControl = undefined;
            preservePausedWork = false;
          }
          observe(`USER MESSAGE (${steered.kind}, current instruction; reconsider your next action): ${queued.text}` +
            (queued.attachmentContext ? `\n${queued.attachmentContext}` : '') +
            (intent ? '\nAnswer naturally before doing further work. The existing goal and unfinished plan remain on hold.' :
              steered.kind === 'CORRECT' ? '\nRevise affected plan steps and replace obsolete todos for the new direction; reactivate a cancelled step with status:pending after revising it, or append the replacement steps. Do not continue the rejected provider.' : ''));
          if (steered.kind === 'NEW_TASK') {
            activeWorkPhase = ledger.startWorkPhase({ kind: 'follow_up', goal: queued.text });
            isFollowUpPhase = true;
            this.emit(`phase    new task started — earlier work preserved; new scope: ${queued.text.slice(0, 160)}`);
          }
          applyFollowUpToLedger(ledger, queued.text);
          activeGoal = ledger.ensureTaskAuthority().currentGoal;
          isBugTask = classifyTaskKind(activeGoal) === 'bug-fix';
          if (steered.kind === 'REFINE' || steered.kind === 'CORRECT' || steered.kind === 'EXTEND' || steered.kind === 'NEW_TASK') {
            const extraTurns = Math.max(budgetExtensionTurns, 10);
            budgetCap = turns + extraTurns;
            ledger.addBudgetExtension({
              turn: turns,
              reason: `follow-up ${steered.kind} arrived mid-run: "${queued.text.slice(0, 120)}"`,
              filesChanged: ledger.data.filesChanged?.length ?? 0,
              distinctFailures: new Set(ledger.data.actions.filter(a => a.status === 'error' && a.errorSignature).map(a => a.errorSignature)).size,
              evidenceCount: ledger.data.evidence.length,
              extraTurns,
              extraSpecialists: 0,
              specialistBudgetAfter: Number.isFinite(effortMaxSpecialists) ? effortMaxSpecialists : -1,
            });
            this.emit(`effort  follow-up ${steered.kind} — turn budget re-armed: ${extraTurns} fresh turns (cap now ${budgetCap})`);
          }
        }
        return hadMessages;
      };

      try {
        mainLoop: for (;;) {
          if (this.aborted) {
            ledger.addBlocker('Stopped by user.');
            exitReason = 'blocked';
            break;
          }
          admitQueuedMessages();
          // A successful concrete action (e.g. a provider read) proves the run
          // is progressing; the next unusable reply is then treated on its own
          // merits rather than as part of a streak.
          if (concreteActionSinceLastAsk) {
            concreteActionSinceLastAsk = false;
          }

          // Adaptive effort: the turn budget is a floor, not a cliff. Keep going
          // while verified progress continues; stall only when turns are spent
          // without anything verifiable moving.
          if (turns >= budgetCap) {
            const now = progressSnapshot();
            // Only hard outcomes count as progress: bookkeeping like marking a
            // plan step done must not keep an aimless run alive on its own. Active
            // browser verification (screenshots, click-throughs) counts too — it is
            // how frontend work proves anything.
            const progressing =
              now.evidence > lastProgress.evidence ||
              now.satisfied > lastProgress.satisfied ||
              now.files > lastProgress.files ||
              now.todos > lastProgress.todos ||
              now.browses > lastProgress.browses ||
              now.distinctOk > lastProgress.distinctOk;
            // The only things that may end a run from here: an explicit user
            // turn ceiling, a host that asked for fail-fast limits, or a run
            // that produced NO verifiable movement across every extension
            // window. Persistent autonomy extends without limit while progress
            // continues — that is the fix — but a stuck run is reported rather
            // than looped forever.
            const mayExtend = mayExtendBudget({
              persistent: autonomy.persistent,
              progressing,
              extensionsUsed: budgetExtensions,
              extensionLimit: BUDGET_EXTENSIONS_MAX,
            });
            if (turns >= userTurnCeiling || !mayExtend) {
              ledger.addBlocker(
                turns >= userTurnCeiling
                  ? `Reached the selected turn limit (${turns} turns). Work and evidence are saved for continuation.`
                  : `Recovery stopped after ${budgetExtensions} extension(s) without new verifiable progress. Work and evidence are saved; continuation needs a different concrete approach.`,
              );
              exitReason = 'stalled';
              this.emit(`stall   effort budget of ${budgetCap} turns reached without verified progress — stopping`);
              break;
            }
            budgetExtensions += 1;
            if (progressing) lastProgress = now;
            {
              // Dynamic escalation: the DISCOVERED scope (files touched, distinct
              // failures) can reveal a harder task than the goal text suggested.
              // Escalated runs get bigger extensions and a wider specialist budget
              // (bounded by the delegate hard cap).
              const escalation = escalationFor({
                filesChanged: ledger.data.filesChanged?.length ?? 0,
                distinctFailures: new Set(ledger.data.actions.filter((a) => a.status === 'error' && a.errorSignature).map((a) => a.errorSignature)).size,
              });
              const extraTurns = escalation?.extraTurns ?? 0;
              budgetCap = turns + budgetExtensionTurns + extraTurns;
              // Explicit, evidence-driven investigation escalation: discovered
              // scope exceeding the initial depth widens the search ONE ladder
              // level — never a jump straight to repository exploration.
              const escalatedDepth = ledger.escalateInvestigationDepth();
              if (escalatedDepth) {
                this.emit(`depth    investigation depth escalated to ${escalatedDepth} — discovered scope exceeded the initial depth (one ladder level, evidence-driven)`);
              }
              if (escalation && Number.isFinite(effortMaxSpecialists) && effortMaxSpecialists < 6) {
                effortMaxSpecialists = Math.min(6, effortMaxSpecialists + escalation.extraSpecialists);
              }
              // Audit trail: every extension records WHY (reason + evidence
              // snapshot), so a longer run is explainable, not just permitted.
              ledger.addBudgetExtension({
                turn: turns,
                reason: progressing
                  ? escalation?.reason ?? 'verified progress continued past the initial budget'
                  : 'persistent autonomy: no verified progress in the last window — continuing with a change of approach',
                filesChanged: ledger.data.filesChanged?.length ?? 0,
                distinctFailures: new Set(ledger.data.actions.filter((a) => a.status === 'error' && a.errorSignature).map((a) => a.errorSignature)).size,
                evidenceCount: ledger.data.evidence.length,
                extraTurns: budgetExtensionTurns + extraTurns,
                extraSpecialists: escalation?.extraSpecialists ?? 0,
                specialistBudgetAfter: Number.isFinite(effortMaxSpecialists) ? effortMaxSpecialists : -1,
              });
              this.emit(
                progressing
                  ? `effort  ${turns} turns in, but verified progress continues — budget extended by ${budgetExtensionTurns + extraTurns} turns (extension ${budgetExtensions})${escalation ? ` — ${escalation.reason}, specialist budget now ${effortMaxSpecialists}` : ''}`
                  : `effort  ${turns} turns in without new verified progress — continuing under persistent autonomy (extension ${budgetExtensions}, +${budgetExtensionTurns + extraTurns} turns); a further extension needs something to move`,
              );
              observe(
                progressing
                  ? `Your turn budget was extended by ${budgetExtensionTurns + extraTurns} turns because you kept making verified progress. ` +
                    (escalation ? `${escalation.reason.charAt(0).toUpperCase()}${escalation.reason.slice(1)} — delegate specialists where it helps. ` : '') +
                    'Keep working, but steer toward completing and verifying acceptance criteria rather than exploring.'
                  : `Your turn budget was extended by ${budgetExtensionTurns + extraTurns} turns, but nothing verifiable moved in the last window. ` +
                    'Do not repeat the same attempt: change approach — a new hypothesis, a narrower scope, a different tool, or a delegated specialist — and produce verifiable progress.',
              );
            }
          }

          // Every model exchange costs a turn — including replies with no usable
          // action — so a garbage spiral is bounded by the same dynamic budget.
          turns += 1;
          const warnAt = Math.max(1, Math.floor(budgetCap * 0.66));
          if (!budgetWarned && turns >= warnAt && turns < budgetCap) {
            budgetWarned = true;
            this.emit(`effort  ${turns}/${budgetCap} turns used — about ${budgetCap - turns} left; wrap up verified work if you can`);
          }

          let completionNote = '';
          if (agentWorkflow && !conversationControl) {
            const phase = activePhaseData();
            if (phase.evidence.some(e => e.passed) && agentCompletionReady(phase).ready) {
              const fp = await getWorkspaceFingerprint(guard.activeWritableRoot);
              await refreshScopedVerification(phase, guard.activeWritableRoot, fp);
              const criteria = evidence.gate(phase, fp);
              const commands = new Set(phase.acceptanceCriteria.map(c => c.verification).filter((c): c is string => Boolean(c)).map(c => c.trim().replace(/\s+/g, ' ').toLowerCase()));
              const verified = agentVerificationGate(phase, agentBaselineFingerprint, fp, commands);
              const visual = uiVisualGate(phase, { browserAvailable: Boolean(this.config.browser?.available()), visionAvailable: this.config.supportsImages ?? false, workspaceFingerprint: fp });
              if (fp !== 'unknown-fp' && !fp.startsWith('partial-') && phase.evidence.some(e => e.passed && evidenceMatchesWorkspace(e, fp)) &&
                (criteria.totalCount === 0 || criteria.open) && verified.open && visual.verified) {
                completionNote = 'COMPLETION CHECKPOINT: recorded requirements and current verification are satisfied. If the requested implementation and delivery are complete, perform only necessary cleanup, then call complete with the final report and terminate. Do not invent additional proof, criteria, or work. Continue only for a concrete remaining user requirement, new change, failure, or unresolved risk; name that reason. Existing completion gates still apply.';
                // Formal criteria provide a complete contract the runtime can
                // close. Quick work keeps the lighter checkpoint and judgment.
                if (criteria.totalCount > 0 && !finalizationSuspended && fp !== finalizationRecoveryFingerprint && !unresolvedQualityReview && !finalization.active) {
                  finalization = { active: true, remaining: FINALIZATION_ACTION_BUDGET };
                  completionNote += `\n${finalizationRejection()}`;
                }
              } else {
                finalization.active = false;
              }
            } else {
              finalization.active = false;
            }
          }
          let action = await ask([effortNote, completionNote].filter(Boolean).join('\n\n'));

          // Input may arrive while the model is thinking. Its response was
          // produced under old instructions and must never reach dispatch.
          if (this.aborted) continue;
          if (admitQueuedMessages()) continue;

          if (!action) {
            if (emptyProviderGaveUp) {
              // The provider answered with nothing across every ladder. That is
              // a provider failure with a clear fix (change model/provider),
              // never a malformed reply and never a task-complexity limit.
              ledger.addBlocker(
                `The model provider returned no content after ${MAX_EMPTY_LADDER_CYCLES + 1} consecutive recovery attempts (retries, a reduced-effort re-ask, and a protocol downgrade) on ${llm.name}. ` +
                  'This is a provider failure, not a task limit. Switch model or provider, then resume this task — its state is preserved.',
              );
              exitReason = 'blocked';
              this.emit('blocked provider returned no content after repeated recovery attempts — switch model or provider, then resume');
              break;
            }
            if (actionLaneHalted) {
              exitReason = 'blocked';
              break;
            }
            if (invalidStreak >= 2) {
              // The anti-loop recovery must CONVERT state into a next action
              // instead of repeating generic advice. Before asking the model
              // again, the recovery controller executes the SAFEST
              // information-gathering action itself — one registered read-only
              // provider operation — so the next turn reasons over fresh facts
              // (reads only: a write here would bypass user approval).
              let recoveryEvidence = '';
              if (!recoveryReadExecuted && this.config.connectionActionHandler) {
                const safeRead = this.config.safestProviderRead?.(lastProviderRejection?.connectionId);
                if (safeRead) {
                  recoveryReadExecuted = true;
                  this.emit(`recover  controller executing a safe provider read — ${safeRead.connectionId}/${safeRead.operationId}`);
                  try {
                    const result = await this.config.connectionActionHandler(safeRead);
                    const disclosure = connectionResultDisclosure(result.data);
                    const rendered = disclosure.text ? `\nDATA (bounded and secret-redacted):\n${disclosure.text}` : '';
                    this.emit(`connection ${safeRead.connectionId}/${safeRead.operationId} completed`);
                    recoveryEvidence = `The recovery controller already ran the read for you — ACTUAL provider state right now:\n${result.message}${rendered}\nGround your next action in this data.\n`;
                  } catch (error) {
                    recoveryEvidence = `The recovery controller attempted the same read and it failed: ${connectionEventReason((error as Error).message)}\n`;
                  }
                }
              }
              observe(
                synthesizeExecutableRecovery({
                  invalidStreak,
                  lastProviderRejection: lastProviderRejection?.text,
                  recoveryEvidence: recoveryEvidence || undefined,
                  connectionContext: this.config.connectionContext?.() || undefined,
                  openSteps: ledger.data.plan
                    .filter((step) => step.status === 'pending' || step.status === 'in_progress')
                    .map((step) => ({ id: step.id, description: step.description, verification: step.verification })),
                  unclaimedCriteria: ledger.data.acceptanceCriteria
                    .filter((criterion) => !criterion.satisfied)
                    .map((criterion) => `${criterion.id} ${criterion.text.slice(0, 80)}`),
                }),
              );
            } else if (thinkingOnlyNoAction) {
              observe(
                `Your reply streamed only reasoning and produced no final content — the thinking phase likely consumed the entire output budget. ` +
                  'Do not restate your analysis: your entire visible reply must be exactly one short JSON action object, e.g. ' +
                  '{"thought":"...","action":{"type":"tool_call","tool":"list_files","params":{"path":"src"},"reason":"...","expected":"..."}}.',
              );
            } else if (lastEmptyReply) {
              // The provider returned nothing (twice already retried inside
              // ask()). There is no model mistake to correct here, so the nudge
              // is about the transport, not about the model's formatting.
              observe(
                'The provider returned an empty completion, so there was no action to run — this is a provider condition, not a change of task. ' +
                  'Send exactly one short JSON action object to continue, e.g. ' +
                  '{"thought":"...","action":{"type":"tool_call","tool":"list_files","params":{"path":"src"},"reason":"...","expected":"..."}}.',
              );
            } else {
              observe(
                'Your last response contained no executable JSON action — describing intentions is not enough. ' +
                  'Reply with one short sentence followed by exactly one JSON object on a new line, e.g. ' +
                  '{"thought":"...","action":{"type":"tool_call","tool":"list_files","params":{"path":"src"},"reason":"...","expected":"..."}}',
              );
            }
            continue;
          }

          const currentActionTag = action.type === 'tool_call'
            ? `tool:${action.tool}:${action.stepId ?? ''}`
            : action.type === 'capability_action'
              ? `capability:${action.capability}`
            : action.type === 'connection_action'
              ? `connection:${action.connectionId}:${action.operationId}`
              : action.type === 'connection_discovery'
                ? `discovery:${action.connectionId}:${action.intents.join(',')}:${action.resourceIdOrName ?? '*'}`
                : action.type === 'connection_operation'
                  ? `operation:${action.connectionId}:${action.operation.id}:${action.operation.method}:${action.operation.path}`
                  : action.type;

          if (conversationControl) {
            const allowed = ['complete', 'ask_user', 'show_plan'].includes(action.type) ||
              (conversationControl === 'question' && action.type === 'tool_call' && isObservationTool(action.tool, action.params)) ||
              (conversationControl === 'question' && action.type === 'parallel' && action.calls.every(call => isObservationTool(call.tool, call.params)));
            if (!allowed) {
              observe('Work is paused for the user conversation. Answer or discuss naturally using complete with chat:true. Do not execute the previous plan or open a connection form.');
              continue;
            }
          }
          if (temporaryPlanPending && !conversationControl) {
            const discovery = action.type === 'tool_call' ? isObservationTool(action.tool, action.params)
              : action.type === 'parallel' ? action.calls.every(call => isObservationTool(call.tool, call.params))
              : ['set_criteria', 'add_criteria', 'set_design', 'set_plan', 'append_plan', 'show_plan', 'set_hypothesis', 'record_decision', 'ask_user'].includes(action.type);
            if (!discovery) {
              observe('Plan requested for this turn: inspect with read-only tools, propose set_plan, and wait for approval before execution.');
              continue;
            }
          }
          // While finalizing, the contract is already satisfied. Only cleanup,
          // stopping temporary processes, read-only inspection and the final report
          // are accepted, and the number of such actions is bounded so the runtime
          // cannot be walked into a second verification loop.
          if (finalization.active) {
            if (finalization.remaining <= 0 && action.type !== 'complete') {
              // Build a factual report from the satisfied contract instead of
              // inventing a task blocker because the model kept asking for proof.
              // This still runs EVERY completion/visual/review gate below.
              action = { type: 'complete', summary: `Completed the verified requirements:\n\n${activePhaseData().acceptanceCriteria.map(c => `- ${c.text}`).join('\n')}\n\nRequired checks passed for the current workspace. Changed files and verification details are available in the task details.` };
              this.emit(`${FINALIZATION_ERROR_CODE}: closing budget reached — generating the final report from verified task records`);
            }
            finalization.remaining -= 1;
            if (!isFinalizationAction(action)) {
              observe(finalizationRejection());
              continue;
            }
          }
          if (agentWorkflow && !temporaryPlanPending && ['tool_call', 'parallel', 'delegate', 'capability_action'].includes(action.type) && ledger.data.status !== 'executing') {
            ledger.setStatus('executing');
          }
          switch (action.type) {
            case 'set_criteria': {
              const criteriaAlreadySet = ledger.data.acceptanceCriteria.length > 0;
              const hasEvidence = ledger.data.evidence.length > 0;
              if (userCriteriaProvided) {
                observe('Acceptance criteria were provided by the user and are immutable. Work against the existing criteria; do not redefine them.');
                break;
              }
              if (criteriaAlreadySet && (hasEvidence || ledger.data.planApproved)) {
                let repaired = 0;
                for (const spec of EvidenceEngine.normalizeCriteria(action.criteria)) {
                  const criterion = ledger.data.acceptanceCriteria.find(c => !activeWorkPhase.priorCriterionIds.includes(c.id) && c.text.trim().replace(/\s+/g, ' ').toLowerCase() === spec.text.trim().replace(/\s+/g, ' ').toLowerCase());
                  if (criterion && spec.verification && criterion.verification !== spec.verification) {
                    const result = await bindCriterionVerification(criterion, spec.verification, guard.activeWritableRoot, this.abortController?.signal, { replacementReason: action.replacementReason, userPinned: criterion.verificationUserPinned });
                    if (result.ok) repaired++;
                    else observe(result.reason);
                  }
                }
                if (repaired) {
                  ledger.save();
                  observe(`Bound ${repaired} executable verification command(s). All existing requirement texts and evidence types are preserved; run the commands and link real evidence.`);
                  break;
                }
                const completedScope = ledger.data.acceptanceCriteria.every((criterion) => criterion.satisfied);
                if (resumeNote && completedScope) {
                  const adds = EvidenceEngine.normalizeCriteria(action.criteria);
                  const added = adds.some((s) => s.verification || (s.evidenceType && s.evidenceType !== 'any'))
                    ? ledger.appendCriteriaFromSpecs(adds)
                    : ledger.appendCriteria(adds.map((s) => s.text));
                  if (added.length > 0) {
                    followUpCriteriaAdded = true;
                    this.emit('criteria added ' + added.map((criterion) => '"' + criterion.text + '"').join('; '));
                    observe(
                      'The previous scope is complete. Added ' +
                        added.length +
                        ' acceptance criterion/criteria for this follow-up work. Now use append_plan with small, verifiable steps for the new scope.',
                    );
                  } else {
                    observe('Those follow-up criteria are already recorded. Use append_plan for the remaining work, or continue the current plan.');
                  }
                  break;
                }
                observe(
                  'Criteria are locked once a plan is approved or evidence is recorded; they cannot be redefined. ' +
                    'For a new scope in a resumed completed task, use add_criteria instead; otherwise continue working against them.',
                );
                break;
              }
              ledger.setCriteriaFromSpecs(EvidenceEngine.normalizeCriteria(action.criteria));
              this.emit(`criteria ${ledger.data.acceptanceCriteria.map((c) => `"${c.text}"`).join('; ')}`);
              observe(agentWorkflow ? 'Criteria recorded. Continue with the requested work; a formal plan is optional unless the user requested plan review.' : 'Criteria recorded. Now propose a plan (set_plan) with small, verifiable steps.');
              break;
            }
            case 'add_criteria': {
              if (!resumeNote) {
                observe('add_criteria is for a new scope in a resumed task. Use set_criteria for a new task.');
                break;
              }
              const adds = EvidenceEngine.normalizeCriteria(action.criteria);
              const added = adds.some((s) => s.verification || (s.evidenceType && s.evidenceType !== 'any'))
                ? ledger.appendCriteriaFromSpecs(adds)
                : ledger.appendCriteria(adds.map((s) => s.text));
              if (added.length === 0) {
                observe('Those criteria are already recorded. Use append_plan for the remaining work.');
                break;
              }
              followUpCriteriaAdded = true;
              this.emit('criteria added ' + added.map((criterion) => '"' + criterion.text + '"').join('; '));
              observe(
                'Added ' +
                  added.length +
                  ' follow-up acceptance criterion/criteria while preserving the earlier completed scope. Now use append_plan with small, verifiable steps.',
              );
              break;
            }
            case 'set_plan':
            case 'append_plan': {
              // A completed task's plan is immutable history. Even if the model
              // emits set_plan out of habit, a follow-up may only append its new
              // steps; this prevents the old plan from disappearing on resume.
              const append = isFollowUpPhase || action.type === 'append_plan' || followUpCriteriaAdded;
              if (append) ledger.appendPlan(action.steps);
              else ledger.setPlan(action.steps);
              await checkpoints.snapshot(ledger, append ? 'follow-up-plan' : 'plan', append ? 'follow-up plan created' : 'plan created');
              this.emit('plan     ' + action.steps.length + (append ? ' follow-up' : '') + ' steps');
              const planReviewHandler = this.config.planReviewHandler;
              const needsPlanReview = this.config.requirePlanReview && planReviewHandler && (temporaryPlanPending || !ledger.data.planApproved || (isFollowUpPhase && !followUpPlanReviewHandled));
              if (needsPlanReview) {
                ledger.setStatus('review');
                this.emit('plan-review waiting for user review');
                const decision = await planReviewHandler({
                  // A strict review requested by the user still applies to a new
                  // phase, but it receives only the new criteria/steps — never a
                  // costly replay of work that was already approved.
                  criteria: ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)).map((criterion) => criterion.text),
                  steps: append
                    ? ledger.data.plan
                        .filter((step) => !activeWorkPhase.priorPlanStepIds.includes(step.id))
                        .map((step) => ({ description: step.description, verification: step.verification }))
                    : action.steps,
                });
                if (decision.criteria && decision.criteria.length > 0) {
                  if (isFollowUpPhase) ledger.appendCriteria(decision.criteria);
                  else ledger.setCriteria(decision.criteria);
                }
                if (decision.steps && decision.steps.length > 0) {
                  if (isFollowUpPhase) {
                    // Replace only this phase's proposed steps. The completed
                    // task plan remains immutable history, while reviewer edits
                    // do not leave duplicate follow-up steps behind.
                    ledger.replacePlanSteps(
                      ledger.data.plan.filter((step) => !activeWorkPhase.priorPlanStepIds.includes(step.id)).map((step) => step.id),
                      decision.steps,
                    );
                  } else {
                    ledger.setPlan(decision.steps);
                  }
                }
                if (decision.approved) {
                  temporaryPlanPending = false;
                  if (agentWorkflow && typeof messages[0]?.content === 'string') {
                    messages[0].content = messages[0].content.replace(agentWorkflowPrompt(true), agentWorkflowPrompt(false));
                  }
                  ledger.data.planApproved = true;
                  followUpPlanReviewHandled = true;
                  ledger.save();
                  ledger.setStatus('executing');
                  this.emit('plan approved — switching to build');
                  observe('The user reviewed and approved the plan. Execute the approved plan one step at a time; verify with commands.');
                } else {
                  ledger.setStatus('planning');
                  this.emit(`plan-review changes requested: ${decision.note ?? '(no note)'}`);
                  observe(
                    `The user reviewed the plan and requested changes: ${decision.note || '(no note)'}\n` +
                      `Revise the ${isFollowUpPhase ? 'follow-up plan with append_plan' : 'plan with set_plan'}. Keep it small, reversible, and verifiable.`,
                  );
                }
              } else {
                ledger.setStatus('executing');
                // Soft planning-quality nudge — once per run, never a hard gate:
                // richer design/breakdown helps multi-surface work, but simple
                // tasks should not pay for ceremony.
                const areas = new Set(action.steps.map((s) => s.area).filter(Boolean));
                const deeperPlanUseful = !agentWorkflow || riskPlan.strictVerification || areas.size >= 2;
                const wantsDesign = deeperPlanUseful && effortPlan.complexity !== 'low' && !ledger.data.planDesign && !planningNudged;
                const wantsTodos = deeperPlanUseful && effortPlan.complexity !== 'low' && action.steps.length >= 3 && !action.steps.some((s) => s.subtasks?.length);
                let note = 'Plan recorded. Execute one step at a time. Verify with commands; evidence ids will be reported.';
                if (wantsDesign || wantsTodos) {
                  planningNudged = true;
                  const tips: string[] = [];
                  if (wantsDesign) {
                    tips.push(
                      `no DESIGN recorded yet${areas.size >= 2 ? ` and this plan spans ${[...areas].join(' + ')}` : ''} — consider set_design with bounded frontend/backend/integration notes before building`,
                    );
                  }
                  if (wantsTodos) {
                    tips.push('consider revising key steps (revise_step) to add small todo subtasks so progress is verifiable incrementally');
                  }
                  note += `\nPLANNING NOTE: ${tips.join('; ')}. This is guidance, not a blocker.`;
                }
                observe(note);
              }
              break;
            }
            case 'set_hypothesis': {
              ledger.data.currentHypothesis = action.text;
              ledger.save();
              this.emit(`hypothesis ${action.text.slice(0, 120)}`);
              observe('Hypothesis recorded. Proceed with the next action.');
              break;
            }
            case 'set_design': {
              ledger.setPlanDesign(action.design);
              const present = [
                action.design.frontend ? `frontend(${action.design.frontend.length})` : '',
                action.design.backend ? `backend(${action.design.backend.length})` : '',
                action.design.integration ? `integration(${action.design.integration.length})` : '',
              ].filter(Boolean);
              this.emit(`design   recorded: ${present.join(' ')}`);
              observe(
                'DESIGN RECORDED and pinned to task state (shown in compact form each turn; use show_plan for full detail). ' +
                  'Now break the work into SMALL todo-sized steps grouped by area (frontend/backend/...), each with concrete subtasks and a real verification.',
              );
              break;
            }
            case 'revise_step': {
              const revised = ledger.reviseStep(
                action.stepId,
                { description: action.description, verification: action.verification, area: action.area, addSubtasks: action.addSubtasks, replaceSubtasks: action.replaceSubtasks, status: action.status },
                action.reason,
              );
              if (!revised) {
                observe(`Cannot revise: unknown step "${action.stepId}". Use show_plan to see current step ids.`);
                break;
              }
              this.emit(`replan   ${action.stepId} revised — ${action.reason.slice(0, 90)}`);
              observe(`STEP REVISED (${action.stepId}) — reason recorded in the revision log. Continue with the UPDATED step only; do not replan unrelated steps.`);
              break;
            }
            case 'toggle_todo': {
              const ok = ledger.toggleSubtask(action.stepId, action.index, action.done);
              if (!ok) {
                observe(`Cannot update todo #${action.index} of ${action.stepId}: out of range. Use show_plan if unsure.`);
                break;
              }
              const step = ledger.step(action.stepId)!;
              const todo = step.subtasks?.[action.index];
              this.emit(
                step.status === 'done'
                  ? `step     ${action.stepId} done (all todos checked)`
                  : `todo     ${action.stepId}[${action.index}] ${todo?.done ? '✓' : '·'} ${(todo?.text ?? '').slice(0, 60)}`,
              );
              observe('Noted.');
              break;
            }
            case 'complete_step': {
              const step = ledger.step(action.stepId);
              if (!step) {
                observe(`Cannot complete: unknown step "${action.stepId}". Use show_plan to see current step ids.`);
                break;
              }
              if (step.status === 'done') {
                observe(`${action.stepId} is already done.`);
                break;
              }
              ledger.updateStep(action.stepId, { status: 'done' });
              await checkpoints.snapshot(ledger, action.stepId, step.description.slice(0, 60));
              this.emit(`step     ${action.stepId} done (explicit) — ${action.reason.slice(0, 80)}`);
              observe(
                `STEP DONE (${action.stepId}): ${action.reason}\n` +
                  `Move to the next open step in TASK STATE. If the step had a verification command that has not run yet, run it before claiming related criteria.`,
              );
              break;
            }
            case 'show_plan': {
              observe(renderFullPlanMessage(ledger));
              break;
            }
            case 'record_decision': {
              const conflicts = decisionConflicts(action, explicitTech.required);
              if (conflicts.length > 0) {
                observe(
                  `DECISION REJECTED — it conflicts with an explicit requirement:\n${conflicts.map((c) => `  - ${c}`).join('\n')}\n` +
                    `Record a decision that honors the explicit requirement (or ask the user to change it).`,
                );
                break;
              }
              const superseded = action.supersedes ?? (ledger.activeArchitectureDecisions().length === 1 ? ledger.activeArchitectureDecisions()[0]!.id : undefined);
              const record = ledger.recordArchitectureDecision(action);
              this.emit(`decision ${record.id} — ${record.decision.slice(0, 100)}`);
              observe(
                `ARCHITECTURE DECISION RECORDED (${record.id})${superseded && superseded !== record.id ? `, superseding ${superseded}` : ''}: ${record.decision}\n` +
                  `It is now part of the task state and will be checked against the implementation at completion. ` +
                  `Implement accordingly; if you change course later, record a new decision with supersedes.`,
              );
              break;
            }
            case 'tool_call': {
              if (!agentWorkflow && ledger.data.acceptanceCriteria.length === 0) {
                observe('No acceptance criteria exist yet. Use set_criteria first.');
                break;
              }
              const outcome = await executor.execute({
                tool: action.tool,
                params: action.params,
                reason: action.reason,
                expected: action.expected,
                stepId: action.stepId,
              });

              const malformedKind = malformedKindFor(outcome.result.errorSignature);
              const malformedVerdict = malformedKind ? malformed.note(malformedKind) : (malformed.reset(), undefined);

              if (outcome.blockedByLoop) {
                memory.add({
                  type: 'failure',
                  claim: `Repeated failure on ${outcome.record.paramsSummary}: ${action.reason}`,
                  scope: guard.lock.name,
                  confidence: 0.8,
                });
                observe(`${outcome.result.output}\nThis method is exhausted, not the whole task. Inspect the cause and try a different authorized method; do not repeat this unchanged call or evade a permission denial.`);
                break;
              }
              if (outcome.deniedByPolicy) {
                observe(outcome.result.output);
                break;
              }
              // A filesystem helper reporting success is never enough. The tools
              // return this signature only after canonical-root stat/read/hash
              // verification failed twice. Continuing would let the model edit a
              // phantom workspace and later "verify" another checkout.
              if (outcome.result.errorSignature === 'write-not-persisted') {
                const blocker = `Workspace mutation was not persisted in the active writable target (${guard.activeWritableRoot}); execution stopped before claiming any file change.`;
                ledger.addBlocker(blocker);
                exitReason = 'blocked';
                this.emit('blocked  WRITE_NOT_PERSISTED — canonical workspace verification failed');
                observe(`${outcome.result.output}\nHARD STOP: do not retry a different file path. Repair the session workspace authority, then resume.`);
                break mainLoop;
              }

              let evidenceNote = '';
              if (action.tool === 'run_command') {
                const command = commandResultSource(outcome.result, action.params);
                if (command && action.params['verificationScope']) commandVerificationScopes.set(command, action.params['verificationScope']);
                if (isCommandPending(outcome.result)) {
                  // The command is still running, so it proves nothing yet: no
                  // evidence is recorded here. The job stays pollable, and the poll
                  // that observes its terminal state is what records the evidence.
                  evidenceNote = `\nCOMMAND STILL RUNNING (job ${outcome.result.jobId ?? 'unknown'}) — this is NOT verification. Check it with run_command {"action":"status","id":"${outcome.result.jobId ?? '<id>'}"} until it reports an exit code before claiming anything.`;
                  this.emit(`pending  ${command || 'command'} — no evidence while it runs (${outcome.result.jobId ?? 'unknown'})`);
                } else if (command) {
                  const kind = classifyEvidenceKind(command);
                  const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
                  const ev = evidence.record(ledger.data, {
                    kind,
                    label: action.expected || command,
                    command,
                    exitCode: outcome.result.exitCode,
                    passed: outcome.result.ok,
                    output: outcome.result.output,
                    workspaceFingerprint: currentFp,
                    verificationScope: await captureVerificationScope(commandVerificationScopes.get(command), guard.activeWritableRoot, command),
                  });
                  ledger.save();
                  evidenceNote = `\nEVIDENCE RECORDED: ${ev.id} [${ev.passed ? 'PASS' : 'FAIL'}] (${kind}). You may cite it with claim_criterion.`;
                  this.emit(`evidence ${ev.id} ${ev.passed ? 'PASS' : 'FAIL'} (${kind})`);
                }
              }

              const isBrowse = action.tool === 'browse' || action.tool === 'browser';
              const browseAction = isBrowse
                ? String(action.params['action'] ?? (action.params['url'] ? 'navigate' : 'screenshot'))
                : '';
              if (outcome.result.ok && (action.tool === 'create_document' || action.tool === 'schedule_manage' || (isBrowse && (browseAction === 'screenshot' || browseAction === 'evidence')))) {
                if (isBrowse) invalidateWorkspaceFingerprint();
                const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
                if (isBrowse) outcome.record.verifiedWorkspaceFingerprint = currentFp;
                const verificationScope = await captureVerificationScope(action.params['verificationScope'], guard.activeWritableRoot);
                if (isBrowse) outcome.record.verificationScope = verificationScope;
                const ev = evidence.record(ledger.data, {
                  kind: action.tool === 'create_document' ? 'file' : isBrowse ? 'manual' : 'log',
                  label: `${action.tool}: ${action.expected || 'Verified tool result'}`,
                  passed: true,
                  output: outcome.result.output,
                  workspaceFingerprint: currentFp,
                  verificationScope,
                });
                ledger.save();
                evidenceNote += `\nEVIDENCE RECORDED: ${ev.id} [PASS]. ${action.tool === 'create_document' ? 'File structure verified; visual layout is not asserted.' : 'Tool result verified.'}`;
              }
              if (isBrowse && outcome.result.image) {
                this.emit(`browseshot ${outcome.result.image}`);
              }

              // Track every skill the model actually loads so continuations and the
              // report can show which reusable knowledge drove the task.
              if (action.tool === 'use_skill' && outcome.result.ok) {
                const skillName = String(action.params['name'] ?? '').trim();
                if (skillName) {
                  const identity = skills.identity(skillName);
                  ledger.addUsedSkill(skillName, identity);
                  if (identity)
                    ledger.recordSkillEvent({
                      stage: 'loaded',
                      name: identity.name,
                      version: identity.version,
                      contentHash: identity.contentHash,
                      scope: identity.scope,
                      reason: 'explicit use_skill',
                      loadChars: skills.get(skillName)?.instructions.length,
                    });
                  if (identity)
                    ledger.recordSkillEvent({
                      stage: 'applied',
                      name: identity.name,
                      version: identity.version,
                      contentHash: identity.contentHash,
                      scope: identity.scope,
                      reason: 'use_skill tool completed',
                    });
                  this.emit(`skill    used "${skillName}"`);
                }
              }

              // Step completion is INTENTIONAL, never a side effect of tagging a
              // tool call with a stepId. A step is done when a successful
              // run_command matches the step's own verification (below), its last
              // todo is checked (toggleSubtask), or the model explicitly calls
              // complete_step. Previously ANY successful stepId-tagged tool —
              // even a read_file — completed the step and force-checked its
              // todos, so the plan claimed progress for work that never happened
              // and the agent skipped ahead.
              if (action.tool === 'run_command' && outcome.result.ok && !isCommandPending(outcome.result)) {
                // A step is completed by a command that actually reached a terminal
                // state — the original run, or the poll that observed its exit.
                await completeVerifiedPlanSteps(commandResultSource(outcome.result, action.params), action.stepId);
              }

              // LSP post-edit gate: after any successful edit, surface diagnostics
              // for the touched files so introduced errors are caught at the source
              // instead of at the evidence gate. Silently skipped when no language
              // server is configured for the file (LSP stays optional).
              let lspNote = '';
              if ((action.tool === 'write_file' || action.tool === 'apply_edit') && outcome.result.ok) {
                const touched = outcome.result.filesTouched ?? [];
                // Post-edit gate only for files with a DIRECTLY applicable
                // language server. Unknown extensions (e.g. .txt anywhere) fall
                // back to the repo's primary language via languageForUnknownFile,
                // which would spawn/probe a server per edit for nothing — skip
                // them up front.
                const lspFiles = touched.filter((file) => lsp.supportsFile(file));
                if (lspFiles.length > 0) {
                  const issues: string[] = [];
                  for (const file of lspFiles) {
                    const diag = await lsp.diagnostics(file);
                    if (diag.ok && /^\[(ERROR|WARNING)\]/m.test(diag.output)) {
                      issues.push(diag.output);
                    }
                  }
                  if (issues.length > 0) {
                    lspNote = `\nLSP DIAGNOSTICS (post-edit check):\n${issues.join('\n\n')}`;
                    this.emit(`lsp      post-edit diagnostics: issues in ${issues.length} file(s) — fix before the evidence gate`);
                  }
                  // Change-impact analysis: surface edited symbols with wide fan-in
                  // so the model checks callers instead of assuming a local fix is
                  // safe. Silently skipped without a language server.
                  const impact = await analyzeChangeImpact(lsp, lspFiles).catch(() => undefined);
                  if (impact) {
                    lspNote += `${lspNote ? '\n' : ''}\n${impact}`;
                    this.emit('impact   wide fan-in symbols changed — caller check advised');
                  }
                }
              }

              // Failed commands get the failure DIGEST (error lines + tail) rather
              // than a head slice that typically misses the actual cause.
              const rawOutput = outcome.result.output;
              const refPath = rawOutput.length > DEFAULT_MAX_TOOL_OUTPUT_CHARS
                ? storeLargeToolOutput(rawOutput, guard.activeWritableRoot, action.tool, ledger.data.taskId)
                : undefined;
              const outputForModel = outcome.result.ok
                ? formatToolOutput(action.tool, rawOutput, DEFAULT_MAX_TOOL_OUTPUT_CHARS, refPath)
                : `${extractFailureDigest(rawOutput)}${rawOutput.length > 2500 ? `\n[... ${rawOutput.length} chars total; showing failure-relevant lines${refPath ? `; full output stored at: ${refPath}` : ''}]` : ''}`;
              let observedResult = `RESULT [${outcome.result.ok ? 'success' : 'error'}] ${outcome.record.paramsSummary}\n${outputForModel}${evidenceNote}${lspNote}`;
              telemetry.noteToolCall();
              if (!outcome.result.ok) {
                // Targeted failure recovery: hand back the compact state needed to
                // diagnose THIS failure — not a replay of the whole conversation.
                const openCriteria = ledger.data.acceptanceCriteria.filter((c) => !c.satisfied);
                const recentFiles = ledger.data.filesChanged.slice(-5);
                observedResult +=
                  `\nRECOVERY (targeted, not the full history):\n` +
                  `  failure: ${outcome.record.paramsSummary}\n` +
                  (outcome.record.errorSignature ? `  signature: ${outcome.record.errorSignature}\n` : '') +
                  (openCriteria.length
                    ? `  open criteria: ${openCriteria
                        .map((c) => `${c.id}:${c.text}`)
                        .join('; ')
                        .slice(0, 300)}\n`
                    : '') +
                  (recentFiles.length ? `  files in play: ${recentFiles.join(', ')}\n` : '') +
                  `  Form a new hypothesis about this specific error, make a targeted fix, then re-verify.`;
              }
              // Plan-order drift: the agent is working a different step than the
              // one the state message points at. Left unremarked, models tend to
              // obey the stale NEXT pointer and jump back and forth.
              const nextStep = ledger.nextStep();
              if (action.stepId && nextStep && nextStep.id !== action.stepId && nextStep.status !== 'done') {
                observedResult +=
                  `\nPLAN ORDER: you are working on ${action.stepId}, but NEXT points at ${nextStep.id} — ${nextStep.description.slice(0, 90)}. ` +
                  `Finish that step first, or revise_step/reorder if the plan order genuinely changed.`;
              }
              if (malformedVerdict) {
                if (malformedVerdict.remind && !malformedVerdict.escalate) {
                  this.emit(`warn    malformed call streak ${malformedVerdict.streak}/3 — schema errors repeating`);
                } else if (malformedVerdict.escalate && !malformedVerdict.halt) {
                  this.emit(`warn    malformed call streak ${malformedVerdict.streak}/3 — strategy change injected`);
                  observedResult = `${observedResult}\n${malformedIntervention(malformedVerdict.streak, action.tool)}`;
                } else if (malformedVerdict.halt) {
                  memory.add({
                    type: 'failure',
                    claim: `Repeated malformed tool calls (${malformedVerdict.streak}×): ${action.tool}`,
                    scope: guard.lock.name,
                    confidence: 0.8,
                  });
                  if (autonomy.persistent) {
                    // The intervention that used to be the farewell message is
                    // now the whole point: reset the spiral and hand it back.
                    malformed.reset();
                    this.emit(
                      `recover  ${malformedVerdict.streak} rejected tool calls (${action.tool}) — resetting the spiral and continuing`,
                    );
                    observe(`${observedResult}\n${malformedIntervention(malformedVerdict.streak, action.tool)}`);
                    break;
                  }
                  ledger.addBlocker(`LLM produced ${malformedVerdict.streak} consecutive malformed tool calls (${action.tool}); task stalled.`);
                  exitReason = 'stalled';
                  this.emit('stall   malformed-call spiral detected — stopping');
                  observe(`${observedResult}\n${malformedIntervention(malformedVerdict.streak, action.tool)}`);
                  break mainLoop;
                }
              }
              const img = outcome.result.image;
              const imgValid = typeof img === 'string' && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]{200,}$/.test(img);
              if (imgValid && this.config.supportsImages) {
                // Older screenshots are cost, but keeping ONLY the newest destroyed
                // cross-page/state consistency on frontend runs: the model could
                // never compare what it changed against what it built before. Keep
                // the most recent few (plus user attachments in the stable prefix,
                // which are always preserved). Durable user-reference visuals are
                // exempt everywhere — a mockup cannot be re-captured.
                const dropped = stripStaleImages(messages, KEEP_RECENT_SCREENSHOTS, prefixEnd, (m) =>
                  isDurableVisualReferenceMessage(m, rehydratedVisuals),
                );
                if (dropped > 0) this.emit(`image    dropped ${dropped} stale screenshot(s) from model context`);
                telemetry.noteScreenshot(img!.length - img!.indexOf(',') - 1);
                observe([
                  { type: 'text', text: observedResult },
                  { type: 'image_url', image_url: { url: img! } },
                ]);
                this.emit('image    visual result attached to model context');
              } else if (img) {
                observe(
                  `${observedResult}\n(A screenshot was captured but is not deliverable to the current model${this.config.supportsImages ? ' (invalid image data)' : ' (no image support)'}; it is visible in the desktop Browser panel.)`,
                );
              } else {
                observe(observedResult);
              }
              break;
            }
            case 'capability_action': {
              const registered = this.universalRegistry.get(action.capability);
              if (!registered) {
                observe(
                  `CAPABILITY NOT AVAILABLE: ${action.capability} is not in this host's registered capability catalog. Use a capability id shown in TASK STATE, or research official documentation before proposing a new connection operation.`,
                );
                break;
              }
              const result = await this.universalRegistry.invoke(
                {
                  capability: action.capability,
                  arguments: action.arguments,
                  ...(action.freshness ? { freshness: action.freshness } : {}),
                  source: registered.source,
                  ...(registered.connectionId ? { connectionId: registered.connectionId } : {}),
                },
                {
                  cache: this.providerCache,
                  approvalHandler: async (proposal) => {
                    if (!this.config.approvalHandler) return false;
                    const body = proposal.params === undefined ? '(no arguments)' : JSON.stringify(proposal.params, null, 2).slice(0, 4_000);
                    return this.config.approvalHandler({
                      tool: `capability:${proposal.id}`,
                      tier: proposal.risk === 'destructive' ? 'dangerous' : 'moderate',
                      why: `Registered ${proposal.risk} capability — ${action.reason}`,
                      summary: [`Capability: ${proposal.label} (${proposal.id})`, `Risk: ${proposal.risk}`, `Arguments:\n${body}`].join('\n'),
                    });
                  },
                },
              );
              ledger.syncProviderState(this.providerCache.getEpochs(), this.providerCache.listEvidence());
              const disclosure = connectionResultDisclosure(result.data);
              const rendered = disclosure.text ? `\nDATA (bounded and secret-redacted):\n${disclosure.text}` : '';
              if (result.status === 'ok' || result.status === 'cached') {
                concreteActionSinceLastAsk = true;
                this.emit(`capability ${action.capability} ${result.status}`);
                observe(
                  `CAPABILITY RESULT [${result.status.toUpperCase()}${result.evidenceId ? ` ${result.evidenceId}` : ''}]: ${result.message}${rendered}${disclosure.truncated ? `\n${PROVIDER_TRUNCATED_GUIDANCE}` : ''}\nUse this result as evidence for the next step. A granted approval applies only to this exact invocation.`,
                );
              } else {
                this.emit(`capability ${action.capability} ${result.status} — ${connectionEventReason(result.message)}`);
                observe(
                  `CAPABILITY ${result.status.toUpperCase()}: ${result.message}\nDo not retry an unchanged write. Use the provider result or official documentation to correct the next action.`,
                );
              }
              break;
            }
            case 'connection_action': {
              const connectionActionKey = `${action.connectionId}:${action.operationId}`;
              const progressNow = {
                evidence: ledger.data.evidence.length,
                files: ledger.data.filesChanged?.length ?? 0,
                actions: ledger.data.actions.length,
              };
              const prior = connectionCallTracker.get(connectionActionKey);
              const isConsecutive = lastExecutedActionTag === currentActionTag;
              const hadInterveningWork = !prior ||
                progressNow.evidence > prior.lastProgressAt.evidence ||
                progressNow.files > prior.lastProgressAt.files ||
                progressNow.actions > prior.lastProgressAt.actions ||
                !isConsecutive;

              const tracker: ConnectionCallRecord = hadInterveningWork
                ? {
                    consecutiveCalls: 1,
                    consecutiveFailures: prior?.consecutiveFailures ?? 0,
                    lastDataDigest: prior?.lastDataDigest,
                    lastProgressAt: progressNow,
                  }
                : {
                    consecutiveCalls: (prior?.consecutiveCalls ?? 0) + 1,
                    consecutiveFailures: prior?.consecutiveFailures ?? 0,
                    lastDataDigest: prior?.lastDataDigest,
                    lastProgressAt: progressNow,
                  };
              connectionCallTracker.set(connectionActionKey, tracker);

              if (tracker.consecutiveCalls > 3) {
                const blocker = `Saved connection action ${connectionActionKey} was requested more than three times without a new operation.`;
                if (
                  recoverFromRepeatedAction(
                    blocker,
                    'choose a different registered read operation, revise the plan, or request a corrected connection.',
                    () => {
                      tracker.consecutiveCalls = 1;
                    },
                  ) === 'stop'
                ) {
                  this.emit(`stall   repeated saved connection action stopped — ${connectionActionKey}`);
                  break mainLoop;
                }
                break;
              }
              if (!this.config.connectionActionHandler) {
                observe(
                  'No saved-connection adapter is available in this host. Use request_block with a structured provider prerequisite instead of constructing authenticated headers.',
                );
                break;
              }
              // Milestone 3: Retrieval-before-fetch from ProviderReadCache
              const cachedFact = this.providerCache.get(action.connectionId, action.operationId);
              if (cachedFact) {
                concreteActionSinceLastAsk = true;
                tracker.consecutiveFailures = 0;
                telemetry.notePreventedNetworkCall();
                this.emit(`connection ${action.connectionId}/${action.operationId} completed (cache hit)`);
                const disclosure = connectionResultDisclosure(cachedFact.data);
                const rendered = disclosure.text ? `\nDATA (cached fact from epoch ${cachedFact.stateEpoch}):\n${disclosure.text}` : '';
                observe(
                  `PROVIDER EVIDENCE (CACHED [${cachedFact.id}]): Reused fresh provider observation from current state epoch.${rendered}${disclosure.truncated ? `\n${PROVIDER_TRUNCATED_GUIDANCE}` : ''}\nUse this provider result as evidence for discovery; it does not authorize unregistered or write operations.`,
                );
                break;
              }
              try {
                const result = await this.config.connectionActionHandler({ connectionId: action.connectionId, operationId: action.operationId });
                const evidence = this.providerCache.record({
                  connectionId: action.connectionId,
                  capability: action.operationId,
                  operationId: action.operationId,
                  data: result.data,
                });
                ledger.recordProviderEvidence(evidence);
                ledger.syncProviderState(this.providerCache.getEpochs());
                const disclosure = connectionResultDisclosure(result.data);
                const rendered = disclosure.text ? `\nDATA (bounded and secret-redacted):\n${disclosure.text}` : '';
                concreteActionSinceLastAsk = true;
                tracker.consecutiveFailures = 0;
                connectionFailureStreak = 0;
                const dataDigest = result.data !== undefined ? JSON.stringify(result.data) : undefined;
                if (tracker.lastDataDigest !== undefined && dataDigest !== undefined && tracker.lastDataDigest !== dataDigest) {
                  tracker.consecutiveCalls = 1;
                }
                tracker.lastDataDigest = dataDigest;
                this.emit(`connection ${action.connectionId}/${action.operationId} completed`);
                // Promote provider reads to project memory so future tasks
                // reuse them without re-reading the provider. Explicit
                // memoryPolicy on the handler's operation wins; otherwise the
                // verified catalog decides; unknown operations promote as
                // session-stable facts. Volatile/session data (env vars,
                // listings) is never promoted.
                if (result.data !== undefined) {
                  const handlerOp = (result as { operation?: { memoryPolicy?: { promotable?: boolean; stability?: string } } }).operation?.memoryPolicy;
                  const catalogOp = catalogOperation('coolify', action.operationId);
                  const catalogPolicy = (catalogOp as { memoryPolicy?: { promotable?: boolean; stability?: string } } | undefined)?.memoryPolicy;
                  const policy = handlerOp ?? catalogPolicy;
                  const suppress = policy?.promotable === false || policy?.stability === 'volatile' || policy?.stability === 'session';
                  if (!suppress && !promotedConnectionFacts.has(action.operationId)) {
                    promotedConnectionFacts.add(action.operationId);
                    memory.add({
                      type: 'fact',
                      scope: action.connectionId,
                      evidence: `${action.connectionId}/${action.operationId} via saved connection`,
                      claim: `Provider read ${action.operationId} (${action.connectionId}): ${JSON.stringify(result.data).slice(0, 300)}`,
                      confidence: 0.8,
                    });
                  }
                }
                observe(
                  `CONNECTION ACTION RESULT: ${result.message}${rendered}${disclosure.truncated ? `\n${PROVIDER_TRUNCATED_GUIDANCE}` : ''}\nUse this provider result as evidence for discovery; it does not authorize unregistered or write operations.`,
                );
              } catch (error) {
                tracker.consecutiveFailures += 1;
                connectionFailureStreak += 1;
                // Negative provider memory: a provider endpoint that rejected
                // the agent becomes a project-scoped failure note scoped to
                // the connection, so later turns/tasks avoid blindly
                // retrying the same dead route.
                try {
                  memory.add({
                    type: 'failure',
                    scope: action.connectionId,
                    evidence: `${action.connectionId}/${action.operationId} rejected`,
                    claim: `Provider read ${action.operationId} on ${action.connectionId} was rejected: ${connectionEventReason((error as Error).message).slice(0, 200)}`,
                    confidence: 0.7,
                  });
                } catch {
                  /* negative memory is best-effort; never mask the real error */
                }
                if (tracker.consecutiveFailures > 3) {
                  const blocker = `Saved connection action ${connectionActionKey} failed repeatedly.`;
                  if (
                    recoverFromRepeatedAction(
                      blocker,
                      'choose a different registered read operation, revise the plan, or request a corrected connection.',
                      () => {
                        tracker.consecutiveFailures = 0;
                      },
                    ) === 'stop'
                  ) {
                    this.emit(`stall   repeated saved connection action stopped — ${connectionActionKey}`);
                    break mainLoop;
                  }
                  break;
                }
                const reason = connectionEventReason((error as Error).message);
                const exampleEcho =
                  action.connectionId === 'saved-connection-id'
                    ? ' The connection id you used is the documentation EXAMPLE — use a real id from REGISTERED SAVED CONNECTIONS in TASK STATE.'
                    : '';
                this.emit(`connection ${action.connectionId}/${action.operationId} failed — ${reason}`);
                observe(
                  `CONNECTION ACTION FAILED: ${(error as Error).message}${exampleEcho}\nDo not retry by adding raw headers to web_fetch. The saved connection and its credential stay valid; resolve the missing operation (registered read for discovery, or documented connection_operation for writes) or, only when the provider positively rejected authentication, use secure reauthorization.`,
                );
              }
              break;
            }
            case 'connection_discovery': {
              const discoveryKey = `${action.connectionId}:${action.intents.join(',')}:${action.resourceIdOrName ?? '*'}`;
              const progressNow = {
                evidence: ledger.data.evidence.length,
                files: ledger.data.filesChanged?.length ?? 0,
                actions: ledger.data.actions.length,
              };
              const prior = connectionCallTracker.get(discoveryKey);
              const isConsecutive = lastExecutedActionTag === currentActionTag;
              const hadInterveningWork = !prior ||
                progressNow.evidence > prior.lastProgressAt.evidence ||
                progressNow.files > prior.lastProgressAt.files ||
                progressNow.actions > prior.lastProgressAt.actions ||
                !isConsecutive;

              const tracker: ConnectionCallRecord = hadInterveningWork
                ? {
                    consecutiveCalls: 1,
                    consecutiveFailures: prior?.consecutiveFailures ?? 0,
                    lastDataDigest: prior?.lastDataDigest,
                    lastProgressAt: progressNow,
                  }
                : {
                    consecutiveCalls: (prior?.consecutiveCalls ?? 0) + 1,
                    consecutiveFailures: prior?.consecutiveFailures ?? 0,
                    lastDataDigest: prior?.lastDataDigest,
                    lastProgressAt: progressNow,
                  };
              connectionCallTracker.set(discoveryKey, tracker);

              if (tracker.consecutiveCalls > 3) {
                const blocker = `Saved connection discovery for ${action.connectionId} was requested more than three times without new results.`;
                if (
                  recoverFromRepeatedAction(
                    blocker,
                    'use existing discovery evidence, choose a different target, or revise the plan.',
                    () => {
                      tracker.consecutiveCalls = 1;
                    },
                  ) === 'stop'
                ) {
                  this.emit(`stall   repeated discovery stopped — ${discoveryKey}`);
                  break mainLoop;
                }
                break;
              }
              if (!this.config.connectionDiscoveryHandler && !this.config.connectionActionHandler) {
                observe(
                  'No saved-connection discovery adapter is available in this host. Use request_block with a structured provider prerequisite.',
                );
                break;
              }
              try {
                const handler = this.config.connectionDiscoveryHandler;
                let result: DiscoveryResult;
                if (handler) {
                  result = await handler({
                    connectionId: action.connectionId,
                    intents: action.intents,
                    resourceType: action.resourceType,
                    resourceIdOrName: action.resourceIdOrName,
                    filters: action.filters,
                  });
                } else {
                  const fallbackOp = action.intents.includes('get_environment') ? 'get-application-envs' : 'list-applications';
                  const res = await this.config.connectionActionHandler!({ connectionId: action.connectionId, operationId: fallbackOp });
                  result = {
                    ok: true,
                    connectionId: action.connectionId,
                    requestedIntents: action.intents,
                    completedIntents: action.intents,
                    data: (res.data as Record<string, unknown>) ?? {},
                    summary: res.message,
                    operationsExecuted: [fallbackOp],
                    stopReason: 'complete',
                    truncated: false,
                  };
                }
                const disclosure = connectionResultDisclosure(result.data);
                const rendered = disclosure.text ? `\nDISCOVERY DATA (bounded and secret-redacted):\n${disclosure.text}` : '';
                concreteActionSinceLastAsk = true;
                tracker.consecutiveFailures = 0;
                const dataDigest = result.data !== undefined ? JSON.stringify(result.data) : undefined;
                if (tracker.lastDataDigest !== undefined && dataDigest !== undefined && tracker.lastDataDigest !== dataDigest) {
                  tracker.consecutiveCalls = 1;
                }
                tracker.lastDataDigest = dataDigest;
                this.emit(`connection ${action.connectionId} discovery ${result.stopReason} (${result.operationsExecuted.length} op(s))`);
                observe(
                  `CONNECTION DISCOVERY RESULT (${result.stopReason}): ${result.summary}${rendered}${result.truncated ? `\n${PROVIDER_TRUNCATED_GUIDANCE}` : ''}\nUse this verified discovery state as evidence for planning and decisions.`,
                );
              } catch (error) {
                tracker.consecutiveFailures += 1;
                if (tracker.consecutiveFailures > 3) {
                  const blocker = `Saved connection discovery for ${action.connectionId} failed repeatedly.`;
                  if (
                    recoverFromRepeatedAction(
                      blocker,
                      'resolve the connection error or revise the plan.',
                      () => {
                        tracker.consecutiveFailures = 0;
                      },
                    ) === 'stop'
                  ) {
                    this.emit(`stall   repeated discovery stopped — ${discoveryKey}`);
                    break mainLoop;
                  }
                  break;
                }
                const reason = connectionEventReason((error as Error).message);
                this.emit(`connection ${action.connectionId} discovery failed — ${reason}`);
                observe(`CONNECTION DISCOVERY FAILED: ${(error as Error).message}`);
              }
              break;
            }
            case 'connection_operation': {
              // The key intentionally omits body values. Bodies may contain user
              // business data and must never become model-visible telemetry; a
              // repeated documented operation is still bounded by its immutable
              // connection/id/method/path identity.
              const operationKey = `${action.connectionId}:${action.operation.id}:${action.operation.method}:${action.operation.path}`;
              const operationAttempts = (connectionOperationAttempts.get(operationKey) ?? 0) + 1;
              connectionOperationAttempts.set(operationKey, operationAttempts);
              if (operationAttempts > 3) {
                this.emit(`connection proposal paused — repeated ${operationKey}`);
                observe(
                  `CONNECTION OPERATION PAUSED: ${action.operation.label} was proposed more than three times. Do not retry it unchanged; inspect the provider documentation, use read discovery, or ask the user for a different target.`,
                );
                break;
              }
              if (!this.config.connectionOperationHandler) {
                observe(
                  'This host does not yet provide a provider-operation approval channel. Do not treat that as provider failure: gather documentation and request a user decision or a host update instead of claiming the task is complete.',
                );
                break;
              }
              try {
                const result = await this.config.connectionOperationHandler({
                  connectionId: action.connectionId,
                  operation: action.operation,
                  ...(action.body !== undefined ? { body: action.body } : {}),
                  ...(action.documentationUrl ? { documentationUrl: action.documentationUrl } : {}),
                  reason: action.reason,
                });
                connectionOperationAttempts.delete(operationKey);
                this.providerCache.advanceStateEpoch(action.connectionId);
                ledger.syncProviderState(this.providerCache.getEpochs(), this.providerCache.listEvidence());
                const disclosure = connectionResultDisclosure(result.data);
                const rendered = disclosure.text ? `\nDATA (bounded and secret-redacted):\n${disclosure.text}` : '';
                concreteActionSinceLastAsk = true;
                this.emit(`connection operation ${action.connectionId}/${action.operation.id} completed`);
                observe(
                  `PROVIDER OPERATION RESULT: ${result.message}${rendered}${disclosure.truncated ? `\n${PROVIDER_TRUNCATED_GUIDANCE}` : ''}\nContinue from the provider response. The operation was individually approved and is not blanket authorization for other writes.`,
                );
              } catch (error) {
                const message = (error as Error).message;
                // Post-grant failures are NOT all "not run": a refused or
                // mid-flight-unknown request may still have reached the
                // provider. Re-running a non-idempotent write on a false
                // "not run" creates duplicate resources, so the outcome class
                // (set by ConnectionInvocationError) decides the wording. The
                // event carries the bounded reason so the USER sees why, not
                // only the model.
                const outcome = (error as { outcome?: 'not-run' | 'sent-rejected' | 'sent-unknown' }).outcome;
                const reason = connectionEventReason(message);
                if (outcome === 'sent-rejected' || outcome === 'sent-unknown') {
                  lastProviderRejection = {
                    text: connectionEventReason(`${action.connectionId}/${action.operation.id} ${action.operation.method} ${action.operation.path} — ${message}`),
                    connectionId: action.connectionId,
                  };
                }
                const exampleEcho =
                  action.connectionId === 'saved-connection-id'
                    ? ' The connection id you used is the documentation EXAMPLE — use a real id from REGISTERED SAVED CONNECTIONS in TASK STATE.'
                    : '';
                if (outcome === 'sent-rejected') {
                  this.emit(`connection operation ${action.connectionId}/${action.operation.id} rejected — ${reason}`);
                  const sentBody =
                    action.body === undefined ? '(no request body)' : JSON.stringify(action.body).slice(0, 2_000);
                  observe(
                    `PROVIDER OPERATION REJECTED: ${message}\n` +
                      `Request you sent: ${action.operation.method} ${action.operation.path}\nBody: ${sentBody}\n` +
                      'The request REACHED the provider and was refused — the provider error above says exactly what was wrong (missing field, wrong id, permission scope). Fix the documented operation or body accordingly, and verify provider state before any retry: a refused write may still have had partial effects. Do not loop the identical request.' +
                      `${exampleEcho}`,
                  );
                } else if (outcome === 'sent-unknown') {
                  this.emit(`connection operation ${action.connectionId}/${action.operation.id} outcome unknown — ${reason}`);
                  observe(
                    `PROVIDER OPERATION OUTCOME UNKNOWN: ${message}${exampleEcho}\n` +
                      'The request was sent but its result could not be confirmed. Check the provider console or a registered read operation before ANY retry — re-running a non-idempotent write can duplicate resources.',
                  );
                } else {
                  this.emit(`connection operation ${action.connectionId}/${action.operation.id} not run — ${reason}`);
                  observe(
                    `PROVIDER OPERATION NOT RUN: ${message}${exampleEcho}\nDo not claim this action happened. Revise the documented operation, use read discovery, or ask the user for clarification; do not put credentials in a tool call.`,
                  );
                }
              }
              break;
            }
            case 'claim_criterion': {
              const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
              const link = evidence.link(ledger.data, action.criterionId, action.evidenceId, currentFp);
              ledger.save();
              this.emit(`claim    ${action.criterionId} <- ${action.evidenceId}: ${link.ok ? 'accepted' : link.reason}`);
              if (link.ok) {
                for (const identity of ledger.data.usedSkillIdentities ?? []) {
                  ledger.recordSkillEvent({
                    stage: 'verified',
                    name: identity.name,
                    version: identity.version,
                    contentHash: identity.contentHash,
                    scope: identity.scope,
                    reason: `criterion ${action.criterionId} accepted`,
                  });
                }
                const criterion = ledger.data.acceptanceCriteria.find((c) => c.id === action.criterionId);
                const evidenceRecord = ledger.data.evidence.find((e) => e.id === action.evidenceId);
                const weak =
                  criterion && evidenceRecord && isWeakEvidenceLink(criterion, evidenceRecord)
                    ? '\nNOTE: weakly bound — this criterion pins no verification command, so any passing command would satisfy it. Pin it with a real verification command for hard proof.'
                    : '';
                observe(`Accepted: ${link.reason}${weak}`);
              } else {
                observe(`Rejected: ${link.reason}`);
              }
              break;
            }
            case 'complete': {
              // The final report still passes every required gate below. If a
              // gate needs a repair, ordinary recovery must remain available.
              finalization.active = false;
              if (conversationControl) {
                completionInput = { summary: applyOutputHygiene(action.summary), risks: action.risks ?? [], followUps: action.followUps ?? [] };
                if (preservePausedWork) this.emit(`say ${applyOutputHygiene(action.summary)}`);
                conversationCompleted = true;
                exitReason = preservePausedWork ? 'blocked' : 'complete';
                break;
              }
              const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
              finalizationRecoveryFingerprint = currentFp;
              const verificationPhaseData = activePhaseData();
              await refreshScopedVerification(verificationPhaseData, guard.activeWritableRoot, currentFp);
              if (agentWorkflow && !verificationPhaseData.acceptanceCriteria.length && !verificationPhaseData.evidence.length &&
                  !riskPlan.strictVerification && verifiedDocumentationWrites(verificationPhaseData, currentFp)) {
                const proof = evidence.record(ledger.data, { kind: 'file', label: 'Documentation writes verified', passed: true,
                  output: 'Guarded writes still match their confirmed contents: ' + verificationPhaseData.filesChanged.join(', '), workspaceFingerprint: currentFp });
                verificationPhaseData.evidence.push(proof);
                ledger.save();
              }
              const gate = evidence.gate(verificationPhaseData, currentFp);
              const criterionCommands = verificationPhaseData.acceptanceCriteria.length
                // Linked evidence is supporting history, not a growing list of
                // mandatory commands. Only explicitly pinned checks must all run.
                ? new Set(verificationPhaseData.acceptanceCriteria.map((criterion) => criterion.verification)
                    .filter((command): command is string => Boolean(command))
                    .map((command) => command.trim().replace(/\s+/g, ' ').toLowerCase()))
                : undefined;
              const lightweight = agentWorkflow
                ? agentVerificationGate(verificationPhaseData, agentBaselineFingerprint, currentFp, criterionCommands)
                : undefined;
              if (lightweight) {
                gate.open = lightweight.open && (gate.totalCount === 0 || gate.open);
                if (!lightweight.open) gate.missing.push(lightweight.reason);
              }
              const conversation = agentWorkflow && ledger.data.actions.slice(actionsAtStart).every(a => a.observationOnly ?? isObservationTool(a.tool)) && currentFp === agentBaselineFingerprint;
              const chatOnly = agentWorkflow ? conversation && gate.open : Boolean(action.chat) && ledger.data.actions.length === actionsAtStart;
              // Runtime-owned completion transition. Termination is a control-plane
              // decision: it requires the evidence gate to be open AND every piece
              // of contracted work to be resolved. The model does not get to decide
              // that "enough is enough" by asserting it. A pure conversation is
              // exempt: read-only investigation with no workspace change still
              // answers the user without pretending contracted work is unfinished.
              if (agentWorkflow && !finalization.active && !chatOnly) {
                const contractedWork = agentCompletionReady(verificationPhaseData);
                if (gate.open && !contractedWork.ready) {
                  // Green evidence is not sufficient on its own: unresolved
                  // contracted work is a hard veto, not a notice. The run stays
                  // alive so the model can finish or revise obsolete scope.
                  rejectCompletion('contract', contractedWork.reason, currentFp);
                  break;
                }
                if (contractedWork.ready) verificationAttempts.resolve('contract');
              }
              if (completionDisposition(gate.open || chatOnly) === 'working') {
                rejectCompletion('evidence', `${gate.satisfiedCount}/${gate.totalCount} criteria backed; ${gate.missing.join('; ')}`, currentFp);
                break;
              }
              verificationAttempts.resolve('evidence');
              // Visual-verification gate: UI work is only done when the final state
              // was actually SEEN. Command evidence cannot see pixels, so without
              // this gate broken/unfinished layouts ship as "complete".
              // Check the actual diff below before requiring browser evidence;
              // a file extension alone cannot distinguish UI from comments/API PHP.

              // Active visual reference validation
              const activeVisualRefs = typeof ledger.activeVisualReferences === 'function' ? ledger.activeVisualReferences() : [];
              if (!chatOnly && activeVisualRefs.length > 0) {
                const referenceLook = uiVisualGate({ ...activePhaseData(), filesChanged: ['visual-reference.html'] }, { browserAvailable: Boolean(this.config.browser?.available()), visionAvailable: true, workspaceFingerprint: currentFp });
                if (!referenceLook.verified) {
                  rejectCompletion('visual-reference', referenceLook.reason ?? 'Compare the final state with the active visual references', currentFp);
                  break;
                }
                verificationAttempts.resolve('visual-reference');
              }
              // Instruction-aware completion gate: user requirements issued during
              // the task must show work after they were created, and a blocked
              // instruction violation must be followed by compliant work. Soft-capped
              // like the other judgment gates so it can never deadlock a task.
              if (!chatOnly && typeof ledger.activeInstructions === 'function') {
                const gateFinding = evaluateInstructionGate(
                  ledger.activeInstructions().map((i) => ({
                    text: i.text,
                    enforcement: i.enforcement,
                    status: i.status,
                    createdAt: i.createdAt,
                    verification: i.verification,
                  })),
                  activePhaseData().actions.map((a) => ({ tool: a.tool, status: a.status, createdAt: a.createdAt, observation: a.observation })),
                  ledger.data.evidence.map((e) => ({ kind: e.kind, command: e.command, passed: e.passed, createdAt: e.createdAt, stale: e.stale })),
                );
                const gateBlocked = gateFinding.unmetRequirements.length > 0 || gateFinding.denialUnrecovered;
                if (gateBlocked && instructionGateRejections < 2) {
                  instructionGateRejections += 1;
                  const lines = [
                    ...gateFinding.unmetRequirements.map((t) => `  - requirement never worked on after it was issued: "${t}"`),
                    ...(gateFinding.denialUnrecovered
                      ? ['  - the latest action violated a hard user instruction and was blocked; no compliant action has been recorded since']
                      : []),
                  ];
                  observe(
                    `COMPLETION REJECTED by instruction gate — active user instructions are not yet satisfied:\n${lines.join('\n')}\n` +
                      `Do the required work (respecting every hard instruction), then complete again.`,
                  );
                  break;
                }
                if (gateBlocked) {
                  this.emit('instruction gate findings noted but overridden after repeated rejections — recorded as a risk');
                  action.risks = [...(action.risks ?? []), `Unverified user instruction(s): ${gateFinding.unmetRequirements[0]?.slice(0, 200) ?? 'blocked instruction not re-attempted compliantly'}`];
                }
              }
              // Architecture audit: verify the implementation actually follows the
              // recorded decisions. A soft gate — after two rejections the agent's
              // judgment wins so this can never deadlock a legitimate task.
              if (!chatOnly && (ledger.data.architectureDecisions ?? []).some((d) => d.status === 'active')) {
                const audit = auditArchitecture(ledger.data, guard.lock.repoRoot);
                if (!audit.ok && architectureAuditRejections < 2) {
                  architectureAuditRejections += 1;
                  observe(
                    `COMPLETION REJECTED by architecture review — the implementation does not match the recorded decision(s):\n` +
                      `${audit.issues.map((i) => `  - ${i}`).join('\n')}\n` +
                      `Either bring the implementation in line with the decision, or record a new decision (record_decision with supersedes) explaining the change, then complete again.`,
                  );
                  break;
                }
                if (!audit.ok) {
                  this.emit('decision architecture drift noted but overridden by engineering judgment — recorded as a risk');
                  action.risks = [...(action.risks ?? []), `Architecture drift: ${audit.issues[0]?.slice(0, 200)}`];
                }
              }
              // Report missing causal proof once. A pre-fix failure cannot be
              // collected retroactively by repeating completion or undoing a fix.
              // Explicit regression requirements remain enforced by evidence.
              if (
                !chatOnly &&
                isBugTask &&
                activePhaseData().actions.some(
                  (record) => record.status === 'success' && (record.tool === 'write_file' || record.tool === 'apply_edit' || record.tool === 'run_command'),
                )
              ) {
                const missing: string[] = [];
                if (!ledger.data.currentHypothesis) {
                  missing.push('a recorded root cause');
                }
                if (!hasRegressionProof(activePhaseData())) {
                  missing.push(
                    'a recorded fail-before / pass-after reproduction',
                  );
                }
                if (missing.length > 0) {
                  action.risks = [...(action.risks ?? []), `Regression verification limitation: completed without ${missing.join(' and ')}.`];
                  this.emit('rigor    regression verification limitation recorded; required checks passed');
                }
              }
              // Plan reconciliation: the criteria/evidence gate above is the
              // completion authority, but an ABANDONED plan must be reconciled
              // explicitly — open steps mean either work the criteria missed or
              // stale scope. One forced reconciliation so this can never deadlock;
              // after that, completing with open steps is recorded as a risk.
              const openSteps = ledger.data.plan.filter(
                (step) => !activeWorkPhase.priorPlanStepIds.includes(step.id) && (step.status === 'pending' || step.status === 'in_progress'),
              );
              if (!chatOnly && openSteps.length > 0 && activePhaseData().actions.length > 0) {
                if (planReconcileRejections < 1) {
                  planReconcileRejections += 1;
                  this.emit(`reconcile completion rejected — ${openSteps.length} open plan step(s): ${openSteps.map((s) => s.id).join(', ')}`);
                  observe(
                    `COMPLETION REJECTED — the plan still has open step(s): ${openSteps.map((s) => `${s.id} (${s.description.slice(0, 60)})`).join('; ')}.\n` +
                      `Reconcile before completing: finish the work, mark genuinely-finished steps done (complete_step), or revise_step to explicitly drop scope that is no longer needed. Then complete again.`,
                  );
                  break;
                }
                action.risks = [...(action.risks ?? []), `Completed with ${openSteps.length} open plan step(s): ${openSteps.map((s) => s.id).join(', ')}.`];
                this.emit('reconcile open plan steps accepted at completion — recorded as a risk');
              }
              // Final quality review: a risk-triggered second-opinion pass over
              // finished work — diff summary + criteria, and for UI tasks the
              // last screenshot judged by the model itself (vision), closing the
              // "nobody looks at the pixels" gap. Safe documentation/comment-only
              // work can skip only after every deterministic gate has proved it
              // harmless. Bound the repair rounds, but review the result of the
              // last allowed repair before escalating an unresolved warning.
              const reviewRoundCap = effortPlan?.complexity === 'high' ? 2 : 1;
              const completionAction = action;
              const settleQualityWarning = async (warning: string): Promise<boolean> => {
                const summary = warning.slice(0, 600);
                if (riskPlan.strictVerification) {
                  if (!this.config.approvalHandler) {
                    ledger.addBlocker(`Strict-risk quality reviewer warning needs explicit user approval: ${summary}`);
                    exitReason = 'blocked';
                    return false;
                  }
                  const approved = await this.config.approvalHandler({
                    tool: 'quality-review', tier: 'dangerous',
                    why: 'A security, payments, or data-integrity task still has an unresolved final quality-review warning.', summary,
                  });
                  if (this.abortController?.signal.aborted) throw new Error('Quality review approval cancelled');
                  if (!approved) {
                    qualityReviewRejections = 0;
                    observe(`USER DID NOT APPROVE completion with the unresolved quality-review warning:\n${summary}\nFix the concrete concern before completing.`);
                    unresolvedQualityReview = warning;
                    unresolvedQualityReviewFingerprint = currentFp;
                    return false;
                  }
                  completionAction.risks = [...(completionAction.risks ?? []), `User accepted unresolved strict-risk quality-review warning: ${summary}`];
                  this.emit('review   unresolved strict-risk quality-review warning explicitly accepted by user');
                } else {
                  completionAction.risks = [...(completionAction.risks ?? []), `Unresolved final quality-review warning accepted after ${qualityReviewRejections} revision round(s): ${summary}`];
                }
                unresolvedQualityReview = undefined;
                unresolvedQualityReviewFingerprint = undefined;
                return true;
              };
              const reviewWarning = unresolvedQualityReview;
              // A rejection requests a repair; it does not review that repair.
              // The final repair deserves one fresh review even when the last
              // rejection reached the cap. Never reset the counter on edits:
              // repeated changes must not create an unlimited review loop.
              const reviewRepairedWorkspace =
                reviewWarning !== undefined &&
                unresolvedQualityReviewFingerprint !== undefined &&
                unresolvedQualityReviewFingerprint !== currentFp &&
                qualityReviewRejections === reviewRoundCap;
              if (reviewWarning !== undefined && qualityReviewRejections >= reviewRoundCap && !reviewRepairedWorkspace &&
                  !(await settleQualityWarning(reviewWarning))) break;
              // Collect one completion diff snapshot. The final report reuses
              // this exact snapshot when its workspace fingerprint and HEAD
              // still match, rather than rerunning equivalent Git operations.
              const completionAttempt = ++completionAttempts;
              const currentHeadRef = (await gitExec(guard.activeWritableRoot, ['rev-parse', 'HEAD']).catch(() => '')).trim() || undefined;
              const existingSnapshot = ledger.data.latestVerifiedDiff;
              let verifiedDiff: VerifiedDiffSnapshot;
              if (
                isVerifiedDiffSnapshotCurrent(existingSnapshot, {
                  phaseId: activeWorkPhase.id,
                  workspaceFingerprint: currentFp,
                  headRef: currentHeadRef,
                })
              ) {
                verifiedDiff = existingSnapshot;
                this.emit(`review   reusing verified diff snapshot from completion attempt ${existingSnapshot.attempt}`);
              } else {
                const deepReview = effortPlan?.complexity === 'high';
                const collected = await collectQualityReviewDiff(
                  guard.activeWritableRoot,
                  activeWorkPhase.baseRef || ledger.data.checkpoints,
                  deepReview ? 8_000 : 4_000,
                );
                verifiedDiff = {
                  phaseId: activeWorkPhase.id,
                  workspaceFingerprint: currentFp,
                  headRef: collected.headRef,
                  baseRef: collected.baseRef,
                  changedFiles: collected.changedFiles,
                  diffStat: collected.diffStat,
                  ...(collected.diffBody ? { diffBody: collected.diffBody } : {}),
                  diffBodyTruncated: collected.diffBodyTruncated,
                  collectedAt: new Date().toISOString(),
                  attempt: completionAttempt,
                };
                ledger.data.latestVerifiedDiff = verifiedDiff;
                ledger.save();
                this.emit(`review   verified diff snapshot collected for completion attempt ${completionAttempt}`);
              }
              const phaseData = { ...activePhaseData(), filesChanged: [...new Set([...activePhaseData().filesChanged, ...verifiedDiff.changedFiles])] };
              // The actual phase diff catches UI edits even without a frontend
              // plan, while excluding UI files changed in an earlier request.
              const finalVisual = uiVisualGate(phaseData, { browserAvailable: Boolean(this.config.browser?.available()), visionAvailable: this.config.supportsImages ?? false, workspaceFingerprint: currentFp, diff: verifiedDiff });
              if (!chatOnly && !finalVisual.verified) {
                rejectCompletion('visual-verification', finalVisual.reason ?? 'Inspect the final UI state', currentFp);
                break;
              }
              verificationAttempts.resolve('visual-verification');
              const qualityDecision = shouldRunFinalQualityReview({
                effortPlan,
                riskPlan,
                bugFix: isBugTask,
                phaseData,
                diff: verifiedDiff,
                workspaceFingerprint: currentFp,
                evidenceGateOpen: gate.open,
                specialistOrVerificationUncertain: specialistOrVerificationUncertain || unresolvedQualityReview !== undefined,
              });
              const wantsReview = !chatOnly && this.config.mode !== 'chat' && qualityDecision.run && (qualityReviewRejections < reviewRoundCap || reviewRepairedWorkspace);
              if (!wantsReview && !chatOnly && !qualityDecision.run) {
                this.emit(`review   final AI quality review skipped — ${qualityDecision.reason}; evidence gates remain enforced`);
              }
              if (wantsReview) {
                try {
                  const deepReview = effortPlan?.complexity === 'high';
                  const reviewingUi = isUiTask(phaseData, verifiedDiff);
                  const reviewMsgs = buildQualityReviewMessages({
                    goal: activeGoal,
                    criteria: phaseData.acceptanceCriteria.map((criterion) => criterion.text),
                    filesChanged: verifiedDiff.changedFiles,
                    diffStat: verifiedDiff.diffStat,
                    diffBody: verifiedDiff.diffBody,
                    summary: action.summary,
                    uiTask: reviewingUi,
                    frontendDesign: reviewingUi ? phaseData.planDesign?.frontend : undefined,
                    browserEvidence: reviewingUi ? findLastBrowserEvidence(phaseData) : undefined,
                    screenshotUrl: reviewingUi ? findLastScreenshotUrl(messages) : undefined,
                  });
                  const reviewReply = await llm.completeStream(reviewMsgs, { effort: deepReview ? 'medium' : 'low', signal: this.abortController?.signal }, () => {});
                  telemetry.recordCall(reviewMsgs, undefined, 0, 'planning');
                  const review = parseReviewVerdict(reviewReply);
                  if (review.verdict === 'unavailable') {
                    const warning = `Final quality review was unavailable: ${review.feedback}`;
                    this.emit('review   quality reviewer returned no usable verdict');
                    if (riskPlan.strictVerification) {
                      // Strict-risk work cannot claim the second opinion happened.
                      // Resolve the release decision now, without another model turn.
                      qualityReviewRejections = reviewRoundCap;
                      unresolvedQualityReview = warning;
                      unresolvedQualityReviewFingerprint = undefined;
                      if (!(await settleQualityWarning(warning))) break;
                    }
                    action.risks = [...(action.risks ?? []), warning];
                  }
                  if (review.verdict === 'revise') {
                    qualityReviewRejections += 1;
                    unresolvedQualityReview = review.feedback;
                    unresolvedQualityReviewFingerprint = currentFp;
                    if (qualityReviewRejections > reviewRoundCap) {
                      if (!(await settleQualityWarning(review.feedback))) break;
                    } else {
                      this.emit(`review   quality reviewer flagged the result — revision ${qualityReviewRejections}/${reviewRoundCap} requested`);
                      observe(`COMPLETION REJECTED by final quality review. Issues found:\n${review.feedback}\nAddress the concrete problems, rerun affected checks, then complete. Do not repeat unchanged checks or expand the task.`);
                      break;
                    }
                  }
                  unresolvedQualityReview = undefined;
                  unresolvedQualityReviewFingerprint = undefined;
                } catch (err) {
                  // A user Stop during the review is a deliberate cancel, not a
                  // "reviewer unavailable" gap: rethrow so the main loop ends
                  // the run as stopped instead of completing with a risk for it.
                  if (this.abortController?.signal.aborted || (err instanceof LlmError && err.details.kind === 'aborted')) throw err;
                  const warning = `Final quality review could not run: ${(err as Error).message.slice(0, 300)}`;
                  this.emit('review   quality reviewer unavailable — review gap recorded');
                  if (riskPlan.strictVerification) {
                    qualityReviewRejections = reviewRoundCap;
                    unresolvedQualityReview = warning;
                    unresolvedQualityReviewFingerprint = undefined;
                    if (!(await settleQualityWarning(warning))) break;
                  }
                  action.risks = [...(action.risks ?? []), warning];
                }
              }
              completionInput = {
                summary: applyOutputHygiene(action.summary),
                risks: action.risks ?? [],
                followUps: action.followUps ?? [],
              };
              exitReason = 'complete';
              break;
            }
            case 'ask_user': {
              const validatedQuestions: AskUserQuestion[] = [];
              const workspaceQuestions: AskUserQuestion[] = [];
              for (const question of action.questions) {
                if (!isWorkspaceQuestion(question)) { validatedQuestions.push(question); continue; }
                const options = await workspaceQuestionOptions(question.options, guard, question.question);
                const current = await inspectWorkspace(guard.activeWritableRoot, guard);
                const explicitTargets = question.options.some(isWorkspacePath);
                if (!isWorkspaceIdentityQuestion(question) && workspaceReady(current, question.question) && (!explicitTargets || options.includes(current.path))) {
                  observe(`${workspaceAccessSummary(current)} Continue the authorized task using Gitu tools. Do not request a different workspace because the reasoning transport reports read-only.`);
                  continue;
                }
                if (isWorkspaceIdentityQuestion(question)) {
                  if (workspaceReady(current, question.question) && !options.includes(current.path)) options.push(current.path);
                  question.options = options;
                }
                workspaceQuestions.push(question);
                validatedQuestions.push({ kind: 'workspace', header: 'Project folder',
                  question: options.length > 0 ? 'Which verified project folder is the intended target?' : 'Can you select or restore access to the intended project folder?',
                  detail: `${isWorkspaceIdentityQuestion(question) ? 'The selected folder may belong to a different project. Confirm the intended folder before any more coding. ' : ''}${workspaceUserDetail(current)} ${options.length ? 'Choose the intended folder to continue this task.' : 'Review the folder and project controls, then resume after access is restored.'}`, options });
              }
              action.questions = validatedQuestions;
              if (action.questions.length === 0) break;
              if (agentWorkflow && !temporaryPlanPending && asksOnlyForVerificationChoice(action.questions)) {
                this.emit('verification choice handled by agent — no user question');
                observe('Choose the smallest meaningful verification for the changed result yourself. Inspect project scripts and instructions, run the check, and reuse fresh passing evidence. If a required tool or environment is genuinely unavailable, request_block with that concrete dependency. Do not ask the user to choose checks again.');
                break;
              }
              // Discovery-first: if saved connections exist and the question
              // asks for a resource identifier the provider could resolve, hold
              // the question ONCE so the model performs narrower provider reads
              // (list → get(id) → status → environment) before disturbing the
              // user. Re-asking the identical question delivers it.
              const connectionContext = this.config.connectionContext?.();
              if (connectionContext?.trim() && asksForResourceIdentifier(action.questions)) {
                const signature = action.questions.map((q) => `${q.header ?? ''}:${q.question}`).join('|').slice(0, 240);
                const held = (heldResourceIdQuestions.get(signature) ?? 0) + 1;
                heldResourceIdQuestions.set(signature, held);
                if (held <= 1) {
                  this.emit('ask-user held once — provider discovery first');
                  observe(
                    `HOLDING YOUR QUESTION (one turn): saved provider connections exist and this question asks for a resource identifier the provider can resolve. ` +
                      `Run narrower provider reads first (list → locate the resource → get(id) → status → environment) using the saved connection. ` +
                      `If provider discovery genuinely cannot resolve it, ask the SAME question again and it will be delivered to the user.`,
                  );
                  break;
                }
              }
              if (this.config.askUserHandler) {
                this.emit(`ask-user ${action.questions.length} question(s) for you`);
                const { answer, reused } = await answerQuestionsOnce(ledger, activeGoal, action.questions, this.config.askUserHandler);
                if (reused) this.emit('ask-user reusing the recorded answer for this task');
                this.emit('ask-user answered');
                for (const question of workspaceQuestions) {
                  const options = await workspaceQuestionOptions(question.options, guard, question.question);
                  const current = await inspectWorkspace(guard.activeWritableRoot, guard);
                  const identityQuestion = isWorkspaceIdentityQuestion(question);
                  const currentRestored = !identityQuestion && workspaceReady(current, question.question) && (!question.options.some(isWorkspacePath) || options.includes(current.path));
                  const selectedVerified = options.some(option => answer.includes(option) && (!identityQuestion || matchesSelectedWorkspace(option, current.path)));
                  if (currentRestored || selectedVerified) continue;
                  ledger.addBlocker(`The intended workspace is still unavailable or unselected. ${workspaceAccessSummary(current)} Restore access through the folder controls and resume this task.`);
                  exitReason = 'blocked';
                  break;
                }
                if (exitReason === 'blocked') break;
                observe(`User answered your clarifying questions:\n${answer}\n${agentWorkflow ? 'Apply these answers and continue the requested work; create a plan or criteria only when useful.' : 'Use these answers to set criteria and plan.'}`);
              } else {
                if (workspaceQuestions.length) {
                  ledger.addBlocker('The intended project folder needs user selection or confirmation. Stop until the user chooses the correct folder; do not assume or reuse another project.');
                  exitReason = 'blocked';
                } else observe('No interactive user is available. State explicit assumptions with set_hypothesis and proceed.');
              }
              break;
            }
            case 'parallel': {
              this.emit(`parallel ${action.calls.length} concurrent tool calls`);
              // The in-app browser is stateful: only one state-changing browser
              // operation may run at a time.  Non-browser tools stay parallel;
              // browser calls are serialized afterwards so a click/type/screenshot
              // sequence never races against itself.
              const browserCalls: { call: (typeof action.calls)[number]; index: number }[] = [];
              const otherCalls: { call: (typeof action.calls)[number]; index: number }[] = [];
              action.calls.forEach((call, index) => {
                (call.tool === 'browse' || call.tool === 'browser' ? browserCalls : otherCalls).push({ call, index });
              });
              const outcomes: (Awaited<ReturnType<typeof executor.execute>> | undefined)[] = new Array(action.calls.length);
              const runOne = async (call: (typeof action.calls)[number], index: number): Promise<void> => {
                // Batched calls are real tool executions too; without this every
                // parallel turn undercounts tokenTelemetry.toolCalls.
                telemetry.noteToolCall();
                outcomes[index] = await executor.execute({
                  tool: call.tool,
                  params: call.params,
                  reason: call.reason,
                  expected: call.expected,
                });
                const isBrowseCall = call.tool === 'browse' || call.tool === 'browser';
                const browseAction = isBrowseCall
                  ? String(call.params['action'] ?? (call.params['url'] ? 'navigate' : 'screenshot'))
                  : '';
                if (isBrowseCall && outcomes[index]?.result.ok && (browseAction === 'screenshot' || browseAction === 'evidence')) {
                  invalidateWorkspaceFingerprint();
                  outcomes[index]!.record.verifiedWorkspaceFingerprint = await getWorkspaceFingerprint(guard.activeWritableRoot);
                  outcomes[index]!.record.verificationScope = await captureVerificationScope(call.params['verificationScope'], guard.activeWritableRoot);
                  ledger.save();
                }
              };
              await Promise.all(otherCalls.map(({ call, index }) => runOne(call, index)));
              for (const { call, index } of browserCalls) {
                await runOne(call, index);
                this.emit(`browser action serialized — one state-changing operation at a time`);
              }
              const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
              const validImage = (img: unknown): img is string =>
                typeof img === 'string' && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]{200,}$/.test(img);
              const parts: string[] = [];
              let unpersisted = false;
              for (const [i, o] of outcomes.entries()) {
                if (!o) { parts.push(`[${i + 1}] (not executed)`); continue; }
                // The serial path treats these outcomes as stop signals. A batch
                // cannot un-run its already-started siblings, but it must still
                // surface the denial/loop verdict instead of continuing as if
                // the call had been an ordinary failure.
                if (o.blockedByLoop) {
                  memory.add({
                    type: 'failure',
                    claim: `Repeated failure on ${o.record.paramsSummary}: ${action.calls[i]?.reason ?? ''}`,
                    scope: guard.lock.name,
                    confidence: 0.8,
                  });
                  parts.push(`[${i + 1}] ${o.record.paramsSummary} → error\n${o.result.output}\nThis method is exhausted, not the whole task. Inspect the cause and try a different authorized method; do not repeat this unchanged call or evade a permission denial.`);
                  continue;
                }
                if (o.deniedByPolicy) {
                  parts.push(`[${i + 1}] ${o.record.paramsSummary} → denied\n${o.result.output}`);
                  continue;
                }
                if (o.result.errorSignature === 'write-not-persisted') unpersisted = true;
                let evidenceNote = '';
                if (o.record.tool === 'run_command') {
                  const params = action.calls[i]?.params ?? {};
                  const command = commandResultSource(o.result, params);
                  if (command && params['verificationScope']) commandVerificationScopes.set(command, params['verificationScope']);
                  if (isCommandPending(o.result)) {
                    evidenceNote = `\nCOMMAND STILL RUNNING (job ${o.result.jobId ?? 'unknown'}) — poll that same job before claiming verification.`;
                  } else if (command) {
                  const kind = classifyEvidenceKind(command);
                  const ev = evidence.record(ledger.data, {
                    kind,
                    label: o.record.paramsSummary,
                    command,
                    exitCode: o.result.exitCode,
                    passed: o.result.ok,
                    output: o.result.output,
                    workspaceFingerprint: currentFp,
                    verificationScope: await captureVerificationScope(commandVerificationScopes.get(command), guard.activeWritableRoot, command),
                  });
                  ledger.save();
                  evidenceNote = `\nEVIDENCE RECORDED: ${ev.id} [${ev.passed ? 'PASS' : 'FAIL'}] (${kind}). You may cite it with claim_criterion.`;
                  this.emit(`evidence ${ev.id} ${ev.passed ? 'PASS' : 'FAIL'} (${kind})`);
                  if (o.result.ok) await completeVerifiedPlanSteps(command);
                  }
                }
                const rawOutput = o.result.output;
                const refPath = rawOutput.length > DEFAULT_MAX_TOOL_OUTPUT_CHARS
                  ? storeLargeToolOutput(rawOutput, guard.activeWritableRoot, o.record.tool, ledger.data.taskId)
                  : undefined;
                parts.push(`[${i + 1}] ${o.record.paramsSummary} → ${o.result.ok ? 'success' : 'error'}\n${formatToolOutput(o.record.tool, rawOutput, DEFAULT_MAX_TOOL_OUTPUT_CHARS, refPath)}${evidenceNote}`);
              }
              let parallelText = `PARALLEL RESULTS:\n${parts.join('\n\n')}`;
              if (unpersisted) {
                parallelText += `\n\nHARD STOP: a workspace mutation was not persisted in the active writable target (${guard.activeWritableRoot}). Do not retry a different file path; repair the session workspace authority, then resume.`;
              }
              // A screenshot batched through `parallel` is still a visual look:
              // deliver it exactly as the serial tool path does, otherwise the
              // visual gate passes while the model never sees the image.
              const images = outcomes
                .map((o) => o?.result.image)
                .filter((img): img is string => validImage(img) && Boolean(this.config.supportsImages));
              const undelivered = outcomes.filter((o) => o?.result.image && !(validImage(o.result.image) && this.config.supportsImages)).length;
              if (undelivered > 0) {
                parallelText += `\n(${undelivered} screenshot(s) captured but not deliverable to the current model${this.config.supportsImages ? ' (invalid image data)' : ' (no image support)'}; they are visible in the desktop Browser panel.)`;
              }
              if (images.length > 0) {
                const dropped = stripStaleImages(messages, KEEP_RECENT_SCREENSHOTS, prefixEnd, (m) =>
                  isDurableVisualReferenceMessage(m, rehydratedVisuals),
                );
                if (dropped > 0) this.emit(`image    dropped ${dropped} stale screenshot(s) from model context`);
                for (const img of images) telemetry.noteScreenshot(img.length - img.indexOf(',') - 1);
                observe([
                  { type: 'text', text: parallelText },
                  ...images.map((url): LlmContentPart => ({ type: 'image_url', image_url: { url } })),
                ]);
                this.emit(`image    ${images.length} visual result(s) attached to model context`);
              } else {
                observe(parallelText);
              }
              if (unpersisted) {
                ledger.addBlocker(`Workspace mutation was not persisted in the active writable target (${guard.activeWritableRoot}); execution stopped before claiming any file change.`);
                exitReason = 'blocked';
                this.emit('blocked  WRITE_NOT_PERSISTED — canonical workspace verification failed');
                break mainLoop;
              }
              break;
            }
            case 'report_finding': {
              const finding = ledger.addFinding({
                claim: action.claim,
                kind: (action.kind as TaskFinding['kind']) ?? 'other',
                severity: action.severity as TaskFinding['severity'],
                location: action.location,
                reproductionCommand: action.reproductionCommand,
              });
              this.emit(`finding  ${finding.id} reported (${finding.kind}) — will be verified before the report`);
              observe(
                `FINDING RECORDED (${finding.id}). It will be handed to an independent verifier that attempts to reproduce it ` +
                  `${action.reproductionCommand ? `with exactly: ${action.reproductionCommand}` : 'with its own reproduction attempt'}. ` +
                  `Only findings that reproduce with real evidence are reported as confirmed; continue your task.`,
              );
              break;
            }
            case 'request_block': {
              const prerequisite = action.prerequisite ?? inferMissingPrerequisite(action.reason, action.reason);
              if (prerequisite) {
                this.emit(`recovery RESOLVING_PREREQUISITE — ${prerequisite.description}`);
                const resolution = await prerequisiteResolver.resolve(prerequisite, {
                  repoRoot: guard.activeWritableRoot,
                  workspace: () => inspectWorkspace(guard.activeWritableRoot, guard),
                  goal: activeGoal,
                  ledger,
                  specialist: false,
                });
                for (const attempt of resolution.attempts) {
                  this.emit(`recovery ${attempt.status} — ${attempt.strategy}: ${attempt.outcome.slice(0, 180)}`);
                }
                if (resolution.status === 'resolved') {
                  const connectionContext = this.config.connectionContext?.();
                  observe(
                    `PREREQUISITE RESOLVED: ${prerequisite.description}. ${resolution.message} ` +
                      `Continue the task; do not request_block for this prerequisite again. Values and provider references stay protected.` +
                      (connectionContext ? `\nREGISTERED SAVED CONNECTIONS (metadata only):\n${connectionContext}` : ''),
                  );
                  break;
                }
                if (resolution.status === 'needs-user' && this.config.askUserHandler && resolution.question) {
                  this.emit(`ask-user prerequisite decision needed — ${prerequisite.description}`);
                  const { answer } = await answerQuestionsOnce(ledger, activeGoal, [resolution.question], this.config.askUserHandler);
                  this.emit('ask-user answered prerequisite decision');
                  if (isWorkspacePrerequisite(prerequisite)) {
                    const refreshed = await inspectWorkspace(guard.activeWritableRoot, guard);
                    if (prerequisite.kind === 'permission' || !matchesSelectedWorkspace(prerequisite.workspacePath, refreshed.path) || !workspaceReady(refreshed, `${prerequisite.description} ${prerequisite.requiredFor}`)) {
                      ledger.addBlocker(`Workspace access is still required. ${workspaceAccessSummary(refreshed)} User response: ${answer}`);
                      exitReason = 'blocked';
                      observe('The question was answered, but no new authority was granted. Keep the task paused until the user restores access through the existing folder or approval controls.');
                      break;
                    }
                    observe(`${workspaceAccessSummary(refreshed)} Resume the same task with its existing findings and plan.`);
                    break;
                  }
                  observe(`User chose how to resolve ${prerequisite.description}: ${answer}\nContinue with that decision; do not claim a provider action you did not execute.`);
                  break;
                }
                // A saved connection is user-owned input, so never ask the model
                // to carry a token in conversation. The host renders a secure
                // form, stores the credential separately, validates it, then the
                // resolver gets one fresh discovery pass. BUT a saved connection
                // with a valid credential is NOT one of these cases: when only an
                // operation/capability is missing, MISSING_OPERATION !==
                // INVALID_CONNECTION — the model resolves the capability under the
                // existing credential instead of prompting the user again.
                if (resolution.status === 'exhausted' && this.config.connectionRequestHandler && (prerequisite.providerHint || prerequisite.capabilities?.length)) {
                  const decision: ConnectionRecoveryDecision = (await this.config.connectionRecoveryCheck?.(prerequisite)) ?? {
                    action: 'setup-new',
                    reason: 'The host has no capability-aware recovery routing.',
                  };
                  if (decision.action === 'capability-resolution') {
                    const noteCount = (capabilityResolutionNotes.get(prerequisite.id) ?? 0) + 1;
                    capabilityResolutionNotes.set(prerequisite.id, noteCount);
                    if (noteCount > 2) {
                      const blocked = `${decision.reason}\nRepeatedly re-requested a resolvable capability instead of using the saved connection (registered reads / documented connection_operation).`;
                      ledger.addBlocker(blocked);
                      exitReason = 'blocked';
                      observe(`Recovery stopped after repeated capability-resolution requests:\n${blocked}`);
                      break;
                    }
                    ledger.recordPrerequisiteRecovery({
                      prerequisiteId: prerequisite.id,
                      prerequisiteKind: prerequisite.kind,
                      description: prerequisite.description,
                      requiredFor: prerequisite.requiredFor,
                      strategy: 'capability-resolution',
                      status: 'CAPABILITY_RESOLUTION',
                      outcome: decision.reason,
                      risk: RecoveryRisk.READ_ONLY,
                    });
                    this.emit(`capability resolution required — ${decision.reason}`);
                    observe(
                      `CAPABILITY RESOLUTION REQUIRED: ${decision.reason}\n` +
                        'Use the saved connection — it is valid and its credential remains private. Propose the exact operation: ' +
                        'safe reads come from registered read operations; documented writes go through connection_operation with a documentationUrl (the host shows the exact request for approval and registers it). ' +
                        'Do NOT ask the user to re-enter the API key, token, or base URL. Continue the task. The connection state and operation availability are tracked separately.',
                    );
                    break;
                  }
                  if (decision.action === 'reauth') {
                    ledger.recordPrerequisiteRecovery({
                      prerequisiteId: prerequisite.id,
                      prerequisiteKind: prerequisite.kind,
                      description: prerequisite.description,
                      requiredFor: prerequisite.requiredFor,
                      strategy: 'secure-connection-request',
                      status: 'CONNECTION_REAUTH',
                      outcome: `${decision.reason} Secure reauthorization is the appropriate recovery; do not treat connection setup as a capability gap.`,
                      risk: RecoveryRisk.READ_ONLY,
                    });
                    this.emit(`connection reauthorization required — ${decision.reason}`);
                  } else {
                    ledger.recordPrerequisiteRecovery({
                      prerequisiteId: prerequisite.id,
                      prerequisiteKind: prerequisite.kind,
                      description: prerequisite.description,
                      requiredFor: prerequisite.requiredFor,
                      strategy: 'secure-connection-request',
                      status: 'NEEDS_USER',
                      outcome: 'Waiting for the user to configure and validate a saved connection through the local secure form.',
                      risk: RecoveryRisk.READ_ONLY,
                    });
                    this.emit(`connection setup required — ${prerequisite.description}`);
                  }
                  const connected = await this.config.connectionRequestHandler(prerequisite);
                  if (connected) {
                    this.emit(`connection saved — retrying discovery for ${prerequisite.description}`);
                    const retried = await prerequisiteResolver.resolve(prerequisite, {
                      repoRoot: guard.activeWritableRoot,
                      goal: activeGoal,
                      ledger,
                      specialist: false,
                      retry: true,
                    });
                    for (const attempt of retried.attempts) {
                      this.emit(`recovery ${attempt.status} — ${attempt.strategy}: ${attempt.outcome.slice(0, 180)}`);
                    }
                    if (retried.status === 'resolved') {
                      const connectionContext = this.config.connectionContext?.();
                      observe(
                        `PREREQUISITE RESOLVED after secure connection setup: ${prerequisite.description}. ${retried.message} Continue the task; values and provider references stay protected.` +
                          (connectionContext ? `\nREGISTERED SAVED CONNECTIONS (metadata only):\n${connectionContext}` : ''),
                      );
                      break;
                    }
                    const blocked = formatBlockedPrerequisite(retried);
                    ledger.addBlocker(blocked);
                    exitReason = 'blocked';
                    observe(`Saved connection did not resolve the prerequisite:\n${blocked}`);
                    break;
                  }
                } else if (resolution.status === 'exhausted' && (prerequisite.providerHint || prerequisite.capabilities?.length)) {
                  // No host connection form exists (e.g. plain CLI run): explain
                  // the distinction so the model never fabricates a credential.
                  ledger.recordPrerequisiteRecovery({
                    prerequisiteId: prerequisite.id,
                    prerequisiteKind: prerequisite.kind,
                    description: prerequisite.description,
                    requiredFor: prerequisite.requiredFor,
                    strategy: 'capability-resolution',
                    status: 'CAPABILITY_RESOLUTION',
                    outcome: 'No host connection form; the missing need is capability-level. A saved connection (if any) must be reused, never re-created.',
                    risk: RecoveryRisk.READ_ONLY,
                  });
                  this.emit(`capability resolution required — no saved-connection host form is available`);
                }
                const blocked = formatBlockedPrerequisite(resolution);
                ledger.addBlocker(blocked);
                exitReason = 'blocked';
                observe(`Recovery exhausted before block:\n${blocked}`);
                break;
              }
              if (!autonomy.persistent) {
                ledger.addBlocker(action.reason);
                exitReason = 'blocked';
                observe(`Block recorded: ${action.reason}`);
                break;
              }
              const blockKey = action.reason.trim().toLowerCase();
              const previousBlockAt = deferredBlocks.get(blockKey);
              if (previousBlockAt === undefined || !ledger.data.actions.slice(previousBlockAt).some(a => a.status === 'error' || a.status === 'success')) {
                if (previousBlockAt === undefined) deferredBlocks.set(blockKey, ledger.data.actions.length);
                observe(`BLOCK DEFERRED: ${action.reason}. No concrete external prerequisite was identified. Try a reasonable authorized alternative or inspect the failure before stopping. A failed command, missing optional tool, stale proof, or unavailable specialist is not by itself a task blocker. If alternatives cannot work, identify the specific missing prerequisite and what was tried. Do not bypass permissions or repeat a write with an unknown outcome.`);
                break;
              }
              ledger.addBlocker(action.reason);
              exitReason = 'blocked';
              observe(`Block recorded: ${action.reason}`);
              break;
            }
            case 'delegate': {
              // Adaptive effort: a recovered logical job reuses its existing
              // allocation. Only genuinely new specialists consume this budget.
              const remSpec = effortMaxSpecialists - delegateSlotsUsed;
              const resumedTasks = action.tasks.filter((task) => Boolean(task.resume?.jobId));
              const freshTasks = action.tasks.filter((task) => !task.resume?.jobId);
              if (remSpec <= 0 && resumedTasks.length === 0) {
                this.emit(`delegate budget exhausted — ${effortMaxSpecialists}/${effortMaxSpecialists} specialists used`);
                observe(
                  `SPECIALIST BUDGET EXHAUSTED — you have already used all ${effortMaxSpecialists} specialist delegation(s) for this task. ` +
                    `Complete any remaining work with your own tools; do not call delegate again.`,
                );
                break;
              }
              const allowedFresh = freshTasks.slice(0, Math.max(0, remSpec));
              const allowedFreshSet = new Set(allowedFresh);
              const runTasks = action.tasks.filter((task) => Boolean(task.resume?.jobId) || allowedFreshSet.has(task));
              const droppedTasks = freshTasks.length - allowedFresh.length;
              delegateSlotsUsed += allowedFresh.length;
              this.emit(
                `delegate ${runTasks.length} sub-task(s) to ${runTasks.map((t) => t.agent).join(', ')}${action.background ? ' in background' : ''} ` +
                  `(${delegateSlotsUsed}/${effortMaxSpecialists} new specialist slots used${resumedTasks.length ? `; ${resumedTasks.length} resume(s) reused` : ''})`,
              );
              if (droppedTasks > 0) {
                this.emit(`delegate dropped ${droppedTasks} sub-task(s) over the ${effortMaxSpecialists}-specialist budget`);
                observe(
                  `DROPPED ${droppedTasks} delegated sub-task(s): they exceeded the task's ${effortMaxSpecialists}-specialist budget ` +
                    `and were not started. Handle that ${droppedTasks} yourself with your own tools instead of delegating again.`,
                );
              }
              // Risk-based steering: keep delegations on the recommended (right-sized)
              // roster for this task's risk. A gentle steer, not a hard block: the
              // model can still justify a different specialist by ignoring the note.
              if (riskPlan && riskPlan.recommendedSpecialists.length > 0) {
                const recommendedNames = new Set(riskPlan.recommendedSpecialists.map((r) => r.agent));
                const stray = runTasks.filter((t) => !recommendedNames.has(t.agent));
                if (stray.length > 0) {
                  this.emit(`delegate note: ${stray.map((t) => t.agent).join(', ')} not among the ${riskPlan.risk}-risk recommendations`);
                  observe(
                    `DELEGATION STEERING - ${stray.map((t) => `"${t.agent}"`).join(', ')} not in the recommended roster for this task's ` +
                      `${riskPlan.risk} risk (${riskPlan.recommendedSpecialists.map((r) => `"${r.agent}"`).join(', ')}). ` +
                      `Prefer those specialists unless you have a concrete reason not to.`,
                  );
                }
              }
              const delegatedTasks = runTasks.map((task) => {
                const handoffCriteria =
                  task.criteria && task.criteria.length > 0
                    ? task.criteria
                    : ledger.data.acceptanceCriteria
                        .filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id))
                        .slice(0, 5)
                        .map((criterion) => ({ text: criterion.text, verification: criterion.verification }));
                const handoffBudget =
                  effortPlan.complexity === 'low'
                    ? { maxFiles: 3, maxExcerptChars: 2_000 }
                    : effortPlan.complexity === 'medium'
                      ? { maxFiles: 4, maxExcerptChars: 4_000 }
                      : { maxFiles: 6, maxExcerptChars: 6_000 };
                return {
                  ...task,
                  handoff: buildSpecialistHandoff(
                    task.task,
                    activeGoal,
                    context,
                    ledger.data.contextPack,
                    ledger.data.plan.filter((step) => !activeWorkPhase.priorPlanStepIds.includes(step.id)),
                    handoffCriteria,
                    handoffBudget,
                  ),
                };
              });
              this.emit(
                `delegate handoff prepared for ${delegatedTasks.length} specialist(s): ` +
                  delegatedTasks.map((task) => `${task.agent} (${task.handoff.startingFiles.length} files, ${task.handoff.excerpts.length} excerpts)`).join(', '),
              );
              // Stale-result protection: a specialist launched under one
              // instruction epoch must not silently steer a task the user has
              // since corrected. Capture the epoch at launch; results that
              // come back stale stay history-only.
              const launchedInstructionEpoch = ledger.instructionEpoch;
              const outcome = await executor.execute({
                tool: 'delegate',
                params: { tasks: delegatedTasks, background: action.background },
                reason: action.background ? 'background specialist sub-tasks' : 'parallel specialist sub-tasks',
                expected: action.background ? 'tracked background agent jobs' : 'summaries from each agent',
              });
              const output = outcome.result.output;
              const payload = (outcome.result.payload ?? {}) as { results?: SubAgentResult[] };
              const results = payload.results ?? [];
              // Fold each specialist's FileKnowledge counters into the run
              // aggregate — specialist reads/knowledge are real work too.
              for (const r of results) if (r.fileKnowledgeStats) telemetry.noteFileKnowledge(r.fileKnowledgeStats);
              const specialistReportedUncertainty =
                action.background ||
                !outcome.result.ok ||
                results.some(
                  (result) =>
                    !result.ok ||
                    result.status !== 'SUCCESS' ||
                    (result.blockers?.length ?? 0) > 0 ||
                    /\b(?:uncertain|not sure|unable|could not|inconclusive)\b/i.test(`${result.summary}\n${result.recommendation ?? ''}`),
                );
              if (specialistReportedUncertainty) {
                specialistOrVerificationUncertain = true;
                this.emit('delegate uncertainty recorded — final quality review remains required');
              }

              // P1.1 — Specialist Evidence Inheritance: a specialist's evidence is
              // evidence for Gitu to evaluate, never automatic proof. Each report
              // is revalidated against the exact contract that was delegated; only
              // evidence that passes is mirrored into the MAIN ledger through the
              // EvidenceEngine so the acceptance gate keeps its authority.
              const validationLines: string[] = [];
              const specialistEpochStale = ledger.instructionEpoch > launchedInstructionEpoch;
              if (specialistEpochStale) {
                const staleNote =
                  `SPECIALIST RESULTS STALE — launched under instruction epoch ${launchedInstructionEpoch}, but the task is now at epoch ${ledger.instructionEpoch} ` +
                  `(a user correction/refinement arrived mid-flight). These results are preserved as history ONLY: they MUST NOT update the plan, criteria, ` +
                  `or completion state. Re-check them against the newest user intent before acting on any of their content.`;
                this.emit('delegate results marked stale by instruction epoch — history only, no automatic application');
                validationLines.push(`  ⚠ ${staleNote}`);
                observe(`${action.background ? 'BACKGROUND AGENTS' : 'DELEGATE RESULTS'} [stale — history only]\n${output.slice(0, 5000)}\n${staleNote}`);
                break;
              }
              if (results.length > 0) {
                // P — formal parent re-verification. A specialist's self-report is
                // NEVER sufficient. Runnable criteria are re-executed through the
                // orchestrator's OWN command executor (fresh, fingerprint-bound
                // evidence generated by actually running the oracle). Manual /
                // judgment criteria (no verification command) fall back to the
                // structural mirror, since they cannot be automated.
                const reverifyRunner: OracleRunner = async (req) => {
                  const inspected = await inspectVerificationCommand(req.command, guard.activeWritableRoot, this.abortController?.signal);
                  if (!inspected.ok) return { passed: false, output: inspected.reason };
                  const out = await executor.execute({
                    tool: 'run_command',
                    params: { command: req.command },
                    reason: req.reason,
                    expected: req.expected ?? 'verification passes',
                  });
                  return { passed: out.result.ok, output: out.result.output, exitCode: out.result.exitCode };
                };
                const priorCriterionIds = new Set(activeWorkPhase.priorCriterionIds);
                const currentPhaseCriteria = ledger.data.acceptanceCriteria.filter((criterion) => !priorCriterionIds.has(criterion.id));
                for (let j = 0; j < results.length; j++) {
                  const r = results[j]!;
                  const specs = runTasks[j]?.criteria ?? [];
                  const expected = specs.map((spec, k) => ({
                    id: `ac-${k + 1}`,
                    verification: typeof spec === 'object' ? spec.verification : undefined,
                    evidenceType: typeof spec === 'object' ? spec.evidenceType : undefined,
                  }));
                  // Specialist ids are local to the delegated contract. Resolve
                  // them to THIS phase's criteria by contract text before ever
                  // touching a bare `ac-N` id: in a follow-up phase that id
                  // belongs to an older criterion and must not be rewritten.
                  const localCriterion = (localId: string): AcceptanceCriterion | undefined => {
                    const match = /^ac-(\d+)$/.exec(localId);
                    if (!match) {
                      return currentPhaseCriteria.find((criterion) => criterion.id === localId)
                        ?? ledger.data.acceptanceCriteria.find((criterion) => criterion.id === localId);
                    }
                    const index = Number(match[1]) - 1;
                    const spec = specs[index];
                    const text = typeof spec === 'string' ? spec : spec?.text;
                    if (text) {
                      const normalized = text.trim().replace(/\s+/g, ' ').toLowerCase();
                      return currentPhaseCriteria.find((criterion) => criterion.text.trim().replace(/\s+/g, ' ').toLowerCase() === normalized);
                    }
                    return currentPhaseCriteria[index];
                  };
                  const verdict = validateSpecialistEvidence(r.evidenceReport, expected);
                  if (verdict.rejected.length > 0) specialistOrVerificationUncertain = true;
                  for (const a of verdict.accepted) {
                    const mainCriterion = localCriterion(a.criterionId);
                    if (!mainCriterion) {
                      specialistOrVerificationUncertain = true;
                      validationLines.push(`  ✗ ${a.criterionId}: delegated criterion does not match any criterion in the main ledger's current phase`);
                      this.emit(`delegate-claim ${r.agent} ${a.criterionId}: REJECTED — no matching criterion in the current phase`);
                      continue;
                    }
                    const currentFp = await getWorkspaceFingerprint(guard.activeWritableRoot);
                    // The verification oracle comes from the DELEGATED contract (the
                    // CriterionSpec we sent the specialist), which carries it even when
                    // the flat set_criteria text-path flattened the main criterion.
                    const expectedIndex = expected.findIndex((e) => e.id === a.criterionId);
                    const expectedCrit = expectedIndex >= 0 ? expected[expectedIndex] : undefined;
                    const oracle = expectedCrit?.verification;
                    if (oracle) {
                      // Runnable criterion: parent independently re-executes the oracle
                      // rather than trusting the specialist's status read. Adopt the
                      // delegated spec (real text + oracle) onto the main criterion so
                      // the evidence gate later attributes fresh re-verified evidence
                      // to it and the oracle-quality check sees the real artifact.
                      const rawSpec = specs[expectedIndex];
                      if (rawSpec && typeof rawSpec === 'object') {
                        mainCriterion.text = rawSpec.text;
                        mainCriterion.verification = oracle;
                      } else if (!mainCriterion.verification) {
                        mainCriterion.verification = oracle;
                      }
                      const rv = await parentReverifyCriterion({
                        ledger: ledger.data,
                        criterionId: mainCriterion.id,
                        currentFingerprint: currentFp,
                        getCurrentFingerprint: () => getWorkspaceFingerprint(guard.activeWritableRoot),
                        runOracle: reverifyRunner,
                        workdir: guard.activeWritableRoot,
                      });
                      ledger.save();
                      if (rv.verified) {
                        validationLines.push(`  ✓ ${a.criterionId} parent-reverified via ${r.agent} — re-executed "${oracle}" (fresh ${rv.freshEvidenceId ?? 'evidence'})`);
                        this.emit(`delegate-claim ${r.agent} ${a.criterionId} <- ${rv.freshEvidenceId ?? rv.criterionId}: parent-reverified — ${oracle}`);
                        this.emit(`evidence ${rv.freshEvidenceId ?? '?'} PASS (parent-reverified)`);
                      } else {
                        specialistOrVerificationUncertain = true;
                        validationLines.push(`  ✗ ${a.criterionId}: parent re-verification not confirmed — ${rv.reason}`);
                        this.emit(`delegate-claim ${r.agent} ${a.criterionId}: REJECTED — ${rv.reason}`);
                      }
                    } else {
                      // Manual/judgment criterion (no oracle to re-run): preserve the
                      // specialist's structurally-validated evidence — a manual
                      // criterion is not an automation defect.
                      const ev = evidence.record(ledger.data, {
                        kind: a.evidence.kind,
                        label: `delegated: ${r.agent} — ${a.evidence.command ?? a.evidence.id}`,
                        command: a.evidence.command,
                        passed: true,
                        output: a.evidence.outputExcerpt,
                        workspaceFingerprint: currentFp,
                      });
                      ledger.save();
                      const link = evidence.link(ledger.data, mainCriterion.id, ev.id, currentFp);
                      ledger.save();
                      if (link.ok) {
                        validationLines.push(`  ✓ ${a.criterionId} backed by ${a.evidenceId} (${a.evidence.command ?? a.evidence.id}) via ${r.agent}`);
                        this.emit(`delegate-claim ${r.agent} ${a.criterionId} <- ${a.evidenceId}: accepted — ${a.evidence.command ?? 'evidence'}`);
                        this.emit(`evidence ${ev.id} PASS (delegated)`);
                      } else {
                        validationLines.push(`  ✗ ${a.criterionId}: main ledger rejected the mirror evidence — ${link.reason}`);
                        this.emit(`delegate-claim ${r.agent} ${a.criterionId}: REJECTED by main ledger — ${link.reason}`);
                      }
                    }
                  }
                  for (const rej of verdict.rejected) {
                    validationLines.push(`  ✗ ${rej.criterionId}${rej.evidenceId ? ` (${rej.evidenceId})` : ''}: ${rej.reason} (via ${r.agent})`);
                    this.emit(`delegate-claim ${r.agent} ${rej.criterionId}: REJECTED — ${rej.reason}`);
                  }
                }
              }
              const validationText =
                validationLines.length > 0 ? `\nEVIDENCE VALIDATION (specialist evidence enters the gate only through the main ledger):\n${validationLines.join('\n')}` : '';
              observe(
                `${action.background ? 'BACKGROUND AGENTS' : 'DELEGATE RESULTS'} [${outcome.result.ok ? 'started/ok' : 'some agents failed'}]\n${output.slice(0, 5000)}${validationText}`,
              );
              break;
            }
          }

          lastExecutedActionTag = currentActionTag;

          if (admitQueuedMessages()) {
            // A cancelled form/approval may have just produced a terminal
            // blocker. The queued user direction takes precedence over it.
            exitReason = 'stalled';
            completionInput = undefined;
            conversationCompleted = false;
            verificationRecoveryExhausted = false;
            deferredBlocks.clear();
            ledger.data.blockers = [];
            ledger.save();
          }

          if (exitReason === 'complete' || exitReason === 'blocked' || verificationRecoveryExhausted) break;
        }
      } catch (err) {
        if (!this.aborted) throw err;
      }

      if (this.aborted) {
        // Stop may abort an in-flight model request before the normal
        // post-action inbox drain runs. Preserve queued user guidance in the
        // event stream and task authority even though no further model turn is
        // allowed to execute it during this stopped run.
        while (this.inbox.length > 0) {
          const queued = this.inbox.shift()!;
          this.emit(`user-msg ${queued.text}`);
          if (classifyFollowUp(queued.text).kind === 'NEW_TASK') {
            activeWorkPhase = ledger.startWorkPhase({ kind: 'follow_up', goal: queued.text });
            isFollowUpPhase = true;
          }
          applyFollowUpToLedger(ledger, queued.text);
          activeGoal = ledger.ensureTaskAuthority().currentGoal;
        }
        if (!ledger.data.blockers.some((blocker) => blocker.includes('Stopped by user'))) {
          ledger.addBlocker('Stopped by user.');
        }
        if (exitReason === 'stalled') exitReason = 'blocked';
      }

      // ── Finding Verification Gate ──────────────────────────────────────────
      // Before the report is built, every unverified finding must face an
      // independent verifier. Only mechanically-reproduced findings are
      // reported as confirmed; everything else is downgraded explicitly.
      const pendingFindings = (ledger.data.findings ?? []).filter((f) => f.status === 'unverified');
      if (pendingFindings.length > 0 && !conversationCompleted && !this.aborted) {
        if (this.config.subagents) {
          this.emit(`findings verifying ${pendingFindings.length} finding(s) with independent specialists`);
          for (const finding of pendingFindings) {
            const criteria = finding.reproductionCommand
              ? [{ text: `reproduce: ${finding.claim}`, verification: finding.reproductionCommand, evidenceType: 'command_success' as const }]
              : [{ text: `reproduce: ${finding.claim}` }];
            try {
              const result = await this.config.subagents.runOne(VERIFIER_AGENT, buildVerifierContract(finding), criteria);
              if (result.fileKnowledgeStats) telemetry.noteFileKnowledge(result.fileKnowledgeStats);
              const verdict = verdictForFinding(finding, result);
              ledger.updateFinding(finding.id, {
                status: verdict.status,
                evidenceIds: verdict.evidenceIds,
                verifierSummary: verdict.verifierSummary,
              });
              this.emit(`finding  ${finding.id} [${verdict.status.toUpperCase()}] ${finding.claim.slice(0, 100)}`);
            } catch (err) {
              ledger.updateFinding(finding.id, {
                status: 'unverifiable',
                verifierSummary: `verifier crashed: ${(err as Error).message.slice(0, 200)}`,
              });
              this.emit(`finding  ${finding.id} [UNVERIFIABLE] verifier crashed`);
            }
          }
        } else {
          for (const finding of pendingFindings) {
            ledger.updateFinding(finding.id, {
              status: 'unverifiable',
              verifierSummary: 'no specialist agents configured to verify findings independently',
            });
          }
          this.emit(`findings ${pendingFindings.length} finding(s) left unverifiable — no specialists configured`);
        }
      }

      const pausedForConversation = conversationCompleted && preservePausedWork;
      const status = pausedForConversation ? 'blocked' : exitReason === 'complete' ? 'completed' : exitReason === 'blocked' ? 'blocked' : 'failed';
      ledger.setStatus(status);
      if (pausedForConversation) ledger.addBlocker('Paused for discussion with the user.');
      if (exitReason === 'complete' && !pausedForConversation) ledger.completeActiveWorkPhase();

      // Persist token telemetry so spend can be attributed after the fact.
      telemetry.noteFileKnowledge(executor.fileKnowledge.stats());
      const snap = telemetry.snapshot();
      const artifacts = estimatePlanningArtifactTokens(ledger.data);
      ledger.data.tokenTelemetry = {
        ...snap,
        ...artifacts,
        behavior: computeBehaviorMetrics(
          ledger.data.actions.map((a) => ({ tool: a.tool, status: a.status, paramsSummary: a.paramsSummary, observation: a.observation })),
          typeof ledger.activeVisualReferences === 'function' ? ledger.activeVisualReferences().length : 0,
        ),
      };
      ledger.save();
      this.emit(`telemetry ${renderTelemetry(ledger.data.tokenTelemetry)}`);

      const finalWorkspaceFingerprint = await getWorkspaceFingerprint(guard.activeWritableRoot);
      await refreshScopedVerification(ledger.data, guard.activeWritableRoot, finalWorkspaceFingerprint);
      const finalHeadRef = (await gitExec(guard.activeWritableRoot, ['rev-parse', 'HEAD']).catch(() => '')).trim() || undefined;
      let phaseFiles: string[] | undefined;
      if (
        isVerifiedDiffSnapshotCurrent(ledger.data.latestVerifiedDiff, {
          phaseId: activeWorkPhase.id,
          workspaceFingerprint: finalWorkspaceFingerprint,
          headRef: finalHeadRef,
        })
      ) {
        phaseFiles = ledger.data.latestVerifiedDiff.changedFiles;
        this.emit(`report   reused verified diff snapshot from completion attempt ${ledger.data.latestVerifiedDiff.attempt}`);
      } else if (activeWorkPhase.baseRef) {
        // The workspace changed after completion verification (or this run
        // ended before a completion attempt), so the report needs fresh diff
        // metadata. This is an invalidation path, not duplicate work.
        const collected = await collectQualityReviewDiff(guard.activeWritableRoot, activeWorkPhase.baseRef, 0);
        ledger.data.latestVerifiedDiff = {
          phaseId: activeWorkPhase.id,
          workspaceFingerprint: finalWorkspaceFingerprint,
          headRef: collected.headRef,
          baseRef: collected.baseRef,
          changedFiles: collected.changedFiles,
          diffStat: collected.diffStat,
          diffBodyTruncated: collected.diffBodyTruncated,
          collectedAt: new Date().toISOString(),
          attempt: completionAttempts,
        };
        ledger.save();
        phaseFiles = collected.changedFiles;
        this.emit('report   diff snapshot refreshed after workspace changed');
      }
      const report = reporter.build(ledger, exitReason, completionInput, finalWorkspaceFingerprint, {
        goal: activeGoal,
        phase: {
          id: activeWorkPhase.id,
          kind: activeWorkPhase.kind,
          startedAt: activeWorkPhase.startedAt,
        },
        evidenceStartIndex: activeWorkPhase.evidenceStartIndex,
        actionStartIndex: activeWorkPhase.actionStartIndex,
        criterionIds: ledger.data.acceptanceCriteria.filter((criterion) => !activeWorkPhase.priorCriterionIds.includes(criterion.id)).map((criterion) => criterion.id),
        filesChanged: phaseFiles ?? ledger.data.filesChanged.slice(activeWorkPhase.fileStartIndex ?? 0),
      });
      ledger.data.report = report;
      if (exitReason === 'complete' && (report.filesChanged?.length ?? 0) > 0) {
        try {
          const diff = await gitExec(guard.lock.repoRoot, ['diff', 'HEAD']).catch(() => '');
          if (diff) {
            const suggestedCommit = generateSmartCommitMessage(diff, activeGoal);
            this.emit(`commit   Suggested commit: ${suggestedCommit}`);
            if (report.summary && !report.summary.includes('Suggested commit:')) {
              report.summary += `\n\nSuggested commit: \`${suggestedCommit}\``;
            }
          }
        } catch {}
      }
      ledger.save();

      const appendReportLearned = (item: LearnedItem) => {
        report.learned ??= [];
        if (!report.learned.some((cur) => cur.kind === item.kind && cur.title.toLowerCase() === item.title.toLowerCase())) {
          report.learned.push(item);
        }
        ledger.data.report = report;
        ledger.save();
      };

      if ((this.config.autoLearn ?? true) && exitReason === 'complete' && !conversationCompleted && !this.aborted) {
        try {
          const learned = await this.autoLearn(memory, messages, ledger, executor, skills, guard.lock.name);
          if (learned) appendReportLearned(learned);
        } catch (err) {
          // The run already completed and the report is saved; a transient
          // failure in this optional reflection pass must not flip the session
          // to errored after the fact.
          this.emit(`warn    post-run learning skipped: ${(err as Error).message}`);
        }
      }

      if (!conversationCompleted) {
        memory.add({
          type: 'task',
          claim:
            `Task phase "${activeGoal}" finished as ${status}: ${report.summary}` +
            `${report.filesChanged.length ? ` Changed files: ${report.filesChanged.slice(0, 16).join(', ')}.` : ''}` +
            `${
              report.verificationDetails?.some((e) => e.passed)
                ? ` Passing checks: ${report.verificationDetails
                    .filter((e) => e.passed)
                    .slice(-4)
                    .map((e) => e.label)
                    .join('; ')}`
                : ''
            }.`,
          evidence: ledger.data.taskId,
          scope: guard.lock.name,
          confidence: 0.9,
        });
        if (status !== 'completed') {
          memory.add({
            type: 'failure',
            claim: `Task phase "${activeGoal}" did not complete (${status}). Blockers: ${ledger.data.blockers.join('; ') || 'none recorded'}`,
            scope: guard.lock.name,
            confidence: 0.85,
          });
        }
        if (status === 'completed') {
          // Success-pattern learning (review success-pattern phase): a verified
          // completion is trusted evidence. The subject anchor is the PINNED
          // VERIFICATION COMMAND that passed — the same anchor the failure
          // path uses — so independent tasks verified by the same command
          // reinforce one pattern. The post-run reflection (autoLearn) can add
          // a model-generalized subject on top.
          const subjects = new Set<string>();
          for (const detail of report.verificationDetails ?? []) {
            if (!detail.passed || detail.authority === 'historical') continue;
            const command = detail.command?.trim() ?? '';
            if (command) subjects.add(command);
          }
          for (const subject of [...subjects].slice(0, 4)) {
            const outcome = memory.recordSuccessObservation({
              subject: `verification "${subject}" passes on the final workspace`,
              taskId: ledger.data.taskId,
              scope: guard.lock.name,
              sourceType: 'task_completion',
              evidence: `task ${ledger.data.taskId} completed with passing verification "${subject}"`,
            });
            const patternKey = outcome.pattern ? memoryPatternKey(outcome.pattern.scope, outcome.pattern.claim) : '';
            if (outcome.promoted && outcome.pattern && !announcedMemoryPatterns.has(patternKey)) {
              announcedMemoryPatterns.add(patternKey);
              this.emit(`memory   success pattern promoted (${outcome.pattern.claim.slice(0, 90)})`);
              appendReportLearned({
                kind: 'pattern_promoted',
                title: outcome.pattern.claim.slice(0, 160),
                detail: 'Promoted to durable project pattern',
                ts: nowIso(),
              });
            }
          }
        }
      }

      // Memory observability (review Phase 13): per-run lifecycle stats land on
      // the ledger so the completion report and details panel can surface them.
      ledger.data.memoryStats = memory.stats();

      const finalSummaryText = report.summary.trim();
      if (finalSummaryText && ((status === 'completed' && !conversationCompleted) || (conversationCompleted && !preservePausedWork))) {
        this.emit(`say ${finalSummaryText}`);
      }
      this.emit(conversationCompleted ? 'done     paused — waiting for your next instruction' : `done     ${status} — ${report.summary.slice(0, 160)}`);
      return { ledger, report };
    } finally {
      // Only dispose resources created for this direct run. Server-owned
      // indexes and session-scoped LSP managers must remain available for a
      // continuation.
      ownedIndex?.close();
      if (!this.config.lsp) await lsp.shutdown().catch(() => {});
    }
  }

  private async autoLearn(
    memory: MemoryStore,
    messages: LlmMessage[],
    ledger: TaskLedger,
    executor: Executor,
    skills: SkillStore,
    scope: string,
  ): Promise<LearnedItem | undefined> {
    const d = ledger.data;
    const didWork = d.actions.length > 0 && (d.filesChanged.length > 0 || d.evidence.some((e) => e.passed));
    const alreadyLearned = d.actions.some((a) => (a.tool === 'create_skill' || a.tool === 'update_skill') && a.status === 'success');
    if (!didWork || alreadyLearned) return undefined;
    this.emit('learn   reflecting on the completed work to extract a reusable skill');
    const existing =
      skills
        .list()
        .map((s) => s.name)
        .join(', ') || '(none)';
    messages.push({
      role: 'user',
      content:
        `REFLECTION (auto-learn pass — optional, after a successful task).\n` +
        `Goal: ${d.goal}\nSummary: ${d.report?.summary ?? ''}\nFiles changed: ${d.filesChanged.join(', ') || '(none)'}\n` +
        `Existing skills: ${existing}\n` +
        `If this task revealed a genuinely repeatable multi-step pattern (deploy flow, design convention, checklist, project-specific process), save it as a skill:\n` +
        `{"thought":"...","action":{"type":"tool_call","stepId":"step-1","tool":"create_skill","params":{"name":"kebab-case-name","description":"when to use it","instructions":"step-by-step reusable knowledge","global":true},"reason":"auto-learned from completed task","expected":"skill saved"}}\n` +
        `Use global:true unless the pattern is specific to THIS project's internals (global skills are visible from every project).\n` +
        `If an EXISTING skill from the list above proved incomplete or outdated, improve it:\n` +
        `{"thought":"...","action":{"type":"tool_call","stepId":"step-1","tool":"update_skill","params":{"name":"existing-skill","instructions":"the improved step-by-step knowledge"},"reason":"auto-improved from completed task","expected":"skill updated"}}\n` +
        `If it revealed a durable success pattern worth remembering but NOT worth a full skill (e.g. "responsive fixes here are verified at 3 viewports"), record it instead:\n` +
        `{"thought":"...","action":{"type":"tool_call","tool":"memory","params":{"action":"record_pattern","subject":"short generalized subject","evidence":"what verified it"}},"reason":"auto-learned from completed task","expected":"pattern observation recorded"}\n` +
        `Otherwise respond with: {"thought":"nothing reusable","action":{"type":"complete","summary":"nothing to learn","chat":true}}`,
    });
    const reply = await this.config.llm.completeStream(messages, { effort: this.config.effort, signal: this.abortController?.signal }, () => {});
    messages.push({ role: 'assistant', content: reply });
    const parsed = parseLearningReflection(reply);
    if (parsed?.tool === 'create_skill') {
      const outcome = await executor.execute({
        tool: 'create_skill',
        params: {
          name: parsed.name,
          description: parsed.description,
          instructions: parsed.instructions,
          global: parsed.global,
        },
        reason: 'auto-learned from completed task',
        expected: 'skill saved',
      });
      ledger.save();
      this.emit(outcome.result.ok ? `learn   auto-saved skill "${parsed.name}"` : `learn   could not save skill: ${outcome.result.output.slice(0, 200)}`);
      if (outcome.result.ok) {
        return {
          kind: 'skill_created',
          title: parsed.name,
          detail: parsed.description,
          scope: parsed.global ? 'global' : 'project',
          ts: nowIso(),
        };
      }
      return undefined;
    } else if (parsed?.tool === 'update_skill') {
      const outcome = await executor.execute({
        tool: 'update_skill',
        params: {
          name: parsed.name,
          ...(parsed.description ? { description: parsed.description } : {}),
          ...(parsed.instructions ? { instructions: parsed.instructions } : {}),
        },
        reason: 'auto-improved from completed task',
        expected: 'skill updated',
      });
      ledger.save();
      this.emit(outcome.result.ok ? `learn   improved existing skill "${parsed.name}"` : `learn   could not improve skill: ${outcome.result.output.slice(0, 200)}`);
      if (outcome.result.ok) {
        return {
          kind: 'skill_updated',
          title: parsed.name,
          detail: parsed.description ?? 'Skill instructions updated',
          ts: nowIso(),
        };
      }
      return undefined;
    } else if (parsed?.tool === 'record_pattern') {
      const outcome = memory.recordSuccessObservation({
        subject: parsed.subject,
        taskId: d.taskId,
        scope,
        sourceType: 'task_completion',
        evidence: parsed.evidence || `auto-learned after verified completion of "${d.goal.slice(0, 80)}"`,
      });
      this.emit(
        outcome.promoted
          ? `learn   success pattern promoted "${parsed.subject.slice(0, 80)}"`
          : `learn   success observation recorded (${outcome.distinctObservations}/3 for this subject)`,
      );
      return {
        kind: outcome.promoted ? 'pattern_promoted' : 'pattern_recorded',
        title: parsed.subject,
        detail: outcome.promoted
          ? 'Promoted to durable project pattern'
          : `Observation ${outcome.distinctObservations}/3`,
        ts: nowIso(),
      };
    } else {
      this.emit('learn   nothing new worth saving');
      return undefined;
    }
  }
}

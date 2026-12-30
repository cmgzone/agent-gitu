import type { LearnedItem } from './learning/reflection.js';

export type TaskStatus = 'intake' | 'planning' | 'review' | 'executing' | 'verifying' | 'blocked' | 'completed' | 'failed' | 'aborted';

export interface ProjectLock {
  name: string;
  repoRoot: string;
  /**
   * Immutable identity of the filesystem target this run is allowed to
   * mutate. `repoRoot` predates linked worktrees and remains the compatible
   * name for `writableRoot`; new code must use this explicit record whenever
   * it needs to distinguish the common repository from the active worktree.
   */
  workspace?: WorkspaceAuthority;
  branch?: string;
  techStack: string[];
  entrypoints: string[];
  testCommand?: string;
  buildCommand?: string;
  lintCommand?: string;
  typecheckCommand?: string;
  ignorePaths: string[];
  lockedAt: string;
}

export interface WorkspaceAuthority {
  /** The common/main checkout root when Git can identify one. */
  repositoryRoot: string;
  /** The current linked Git worktree, or the project root for non-Git work. */
  worktreeRoot: string;
  /** The only project root tools may resolve writes beneath. */
  writableRoot: string;
}

export type CriterionEvidenceType = 'command_success' | 'test_success' | 'build_success' | 'lint_success' | 'typecheck_success' | 'any';

/**
 * What a task is bound to, independent of where the folder currently lives.
 *
 * A path is not an identity: a renamed folder, a restored backup, or a fresh
 * clone of the same repository all move a project legitimately. Recording the
 * remote and a content-derived fingerprint lets a task be found again by
 * identity when its old path is gone.
 */
export interface ProjectIdentity {
  /** Absolute project root at the moment the identity was recorded. */
  root: string;
  /** `remote.origin.url` from the local Git config, when the project has one. */
  remoteUrl?: string;
  /** Root commit sha (or git directory) — stable across a move and a re-clone. */
  fingerprint?: string;
  recordedAt: string;
  /** Set when the task was relocated from a path that no longer existed. */
  relocatedFrom?: string;
  relocatedAt?: string;
}

export interface CriterionSpec {
  text: string;
  verification?: string;
  evidenceType?: CriterionEvidenceType;
}

export interface AcceptanceCriterion {
  id: string;
  text: string;
  /** When set, the criterion can ONLY be satisfied by evidence from this exact command. */
  verification?: string;
  /** Earlier descriptive guidance retained when an executable oracle is bound. */
  verificationInstructions?: string;
  /** Audited changes to model-selected checks; user-pinned checks stay fixed. */
  verificationHistory?: { command: string; reason: string }[];
  verificationUserPinned?: boolean;
  /** Expected evidence type. Default: 'any' (any passing evidence). */
  evidenceType?: CriterionEvidenceType;
  evidenceIds: string[];
  satisfied: boolean;
}

export type EvidenceKind = 'test' | 'build' | 'lint' | 'typecheck' | 'command' | 'diff' | 'manual' | 'log' | 'file';

export interface VerificationScope {
  paths: string[];
  reason: string;
  /** Host-computed identity of the declared inputs and project configuration. */
  fingerprint: string;
  /** Full workspace version for which the host last confirmed those inputs. */
  validatedFor?: string;
}

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  label: string;
  command?: string;
  exitCode?: number;
  passed: boolean;
  outputExcerpt: string;
  artifactPath?: string;
  createdAt: string;
  workspaceFingerprint?: string;
  verificationScope?: VerificationScope;
  stale?: boolean;
  /** Identity hash of the evidence itself (command + outcome + workspace +
   *  time + output). Lets a parent detect replayed / recycled evidence. */
  fingerprint?: string;
}

export type StepStatus = 'pending' | 'in_progress' | 'done' | 'failed' | 'blocked' | 'cancelled';

/** Which surface a plan step touches — drives richer frontend/backend design
 *  output and lets the state message summarize progress per area. */
export type PlanArea = 'frontend' | 'backend' | 'integration' | 'shared' | 'database' | 'infra' | 'tests' | 'docs';

/** A todo-level breakdown item under a plan step (small, verifiable, cheap). */
export interface PlanSubtask {
  text: string;
  done: boolean;
}

export interface PlanStep {
  id: string;
  description: string;
  verification: string;
  status: StepStatus;
  attempts: number;
  /** Surface this step belongs to (optional; tagged at plan time). */
  area?: PlanArea;
  /** Todo breakdown of this step into smaller tasks. */
  subtasks?: PlanSubtask[];
}

/** Compact design notes recorded before/at plan time for feature work.
 *  Hard-bounded: they ride along in every state message (compact form), so
 *  verbosity here taxes every model call.
 *  Caps: frontend ≤1200, backend ≤1200, integration ≤800, total ≤3200. */
export interface PlanDesign {
  /** Pages/views, layout & components, interactions, state/data flow,
   *  responsive + loading/empty/error states, accessibility (≤1200 chars). */
  frontend?: string;
  /** API routes & contracts, schema changes, authz, validation, business
   *  logic, integrations, error handling (≤1200 chars). */
  backend?: string;
  /** Frontend↔backend data contracts, shared types, realtime/SSE behavior,
   *  persistence flow — the integration glue (≤800 chars). */
  integration?: string;
}

/** Why a plan step was revised during execution (dynamic replanning audit). */
export interface PlanRevision {
  stepId: string;
  reason: string;
  createdAt: string;
}

export type ActionStatus = 'success' | 'error' | 'denied' | 'blocked' | 'skipped';

export interface ActionRecord {
  /** Host-computed from actual parameters, never model-assigned. */
  observationOnly?: boolean;
  /** Host-computed workspace version inspected by a successful browser look. */
  verifiedWorkspaceFingerprint?: string;
  verificationScope?: VerificationScope;
  id: string;
  stepId?: string;
  tool: string;
  paramsHash: string;
  paramsSummary: string;
  status: ActionStatus;
  /** Exact read request and file version, even if the compact observation is incomplete. */
  contextFingerprint?: string;
  /** Whether the compact ledger observation contains the entire read result. */
  readObservationComplete?: boolean;
  /** A deliberate on-disk reconfirmation requested with read_file refresh:true. */
  readRefresh?: boolean;
  errorSignature?: string;
  exitCode?: number;
  reason: string;
  expected: string;
  observation?: string;
  durationMs: number;
  createdAt: string;
}

export type MemoryType =
  | 'project'
  | 'architecture'
  | 'decision'
  | 'task'
  | 'failure'
  | 'preference'
  | 'fact'
  | 'constraint'
  | 'lesson'
  | 'pattern'
  | 'task_result'
  | 'project_convention'
  | 'evidence'
  | 'observation';

/** Memory lifecycle: candidates must be EARNED into durable knowledge.
 *  candidate → verified → durable; superseded/archived are terminal-ish. */
export type MemoryStatus = 'candidate' | 'verified' | 'durable' | 'superseded' | 'archived';

/** Where a memory came from. model_inference memories are NOT authoritative:
 *  they stay candidates until verified against source/tests/evidence. */
export type MemorySourceType = 'user_statement' | 'source_code' | 'test' | 'browser_evidence' | 'tool_result' | 'model_inference' | 'task_completion' | 'failure_analysis';

/** Visibility scope (review: ONE store, FOUR scopes). Distinct from the
 *  lexical `scope` string: this controls WHO may retrieve the memory.
 *  Legacy entries without visibility are migrated to 'project'. */
export type MemoryVisibility = 'agent' | 'mission' | 'project' | 'global';

/** Retrieval isolation context (review Phase 3): enforced BEFORE ranking. */
export interface MemoryRetrievalContext {
  requestingAgentId?: string;
  missionId?: string;
  projectId?: string;
  allowedScopes?: MemoryVisibility[];
}

/** Structured audit event (review Phase 14) — bounded in-memory ring. */
export interface MemoryAuditEvent {
  at: string;
  event: 'created' | 'verified' | 'rejected' | 'promoted' | 'consolidated' | 'superseded' | 'archived' | 'retrieved' | 'flagged' | 'owner_updated';
  memoryId?: string;
  agentId?: string;
  missionId?: string;
  projectId?: string;
  oldVisibility?: MemoryVisibility;
  newVisibility?: MemoryVisibility;
  reason?: string;
  source?: string;
}

export interface MemoryEntry {
  id: string;
  type: MemoryType;
  claim: string;
  evidence?: string;
  scope: string;
  confidence: number;
  createdAt: string;
  /** Ranking weight (0-1): how much this memory matters, independent of confidence. */
  importance?: number;
  /** Retrieval lifecycle: how often this memory proved worth surfacing. */
  accessCount?: number;
  lastUsedAt?: string;
  /** Lifecycle state (default: 'candidate' for new entries). */
  status?: MemoryStatus;
  /** Provenance: free-text origin note + structured source classification. */
  source?: string;
  sourceType?: MemorySourceType;
  updatedAt?: string;
  lastVerifiedAt?: string;
  /** When superseded: the id of the memory that replaced this one. */
  supersededBy?: string;
  /** Visibility scope (default/migrated: 'project'). */
  visibility?: MemoryVisibility;
  /** Ownership — required per visibility: agent→agentId, mission→missionId+projectId, project→projectId. */
  agentId?: string;
  missionId?: string;
  projectId?: string;
  /** Promotion provenance trail (oldest first). */
  promotedFrom?: { visibility: MemoryVisibility; at: string; reason?: string }[];
  /** Success-pattern observations: the distinct taskIds that observed this subject. */
  observations?: string[];
  /** How many times this memory has been re-observed (dedupe bumps) beyond its
   *  creation — the explicit occurrence count behind pattern promotion. */
  reobservations?: number;
  /** Tier 1 pin: explicitly promotes any memory into the protected/active tier
   *  (durable guidance that survives compaction regardless of lexical relevance). */
  pinned?: boolean;
}

export type FileRole = 'entrypoint' | 'implementation' | 'interface' | 'test' | 'config' | 'docs' | 'generated' | 'legacy' | 'dependency' | 'artifact' | 'unknown';

export interface FileRef {
  path: string;
  role: FileRole;
  score: number;
  note?: string;
}

export interface ContextPack {
  taskSummary: string;
  primaryFiles: FileRef[];
  relatedFiles: FileRef[];
  testFiles: FileRef[];
  configFiles: FileRef[];
  excludedPaths: string[];
  budget: { maxFiles: number; maxBytes: number };
}

/**
 * Bounded parent-to-specialist briefing.  A delegated model has no access to
 * the parent agent's conversation, plan, or retrieval state, so this carries
 * the small amount of concrete context it needs to begin work without first
 * rediscovering the repository.
 */
export interface SpecialistHandoff {
  /** The user's overall objective, kept separate from the specialist's task. */
  parentGoal: string;
  /** Ranked files the parent selected for this exact delegated task. */
  startingFiles: FileRef[];
  /** Small source excerpts from the starting files; never a repository dump. */
  excerpts: { path: string; content: string }[];
  /** Relevant parent-plan steps, including their intended verification. */
  planSteps: { description: string; verification: string }[];
  /** Acceptance/verification targets the specialist should preserve. */
  verificationTargets: string[];
}

export type TaskComplexity = 'low' | 'medium' | 'high';

export interface EffortPlan {
  complexity: TaskComplexity;
  reason: string;
  /** Recommended LLM reasoning effort */
  llmEffort: 'low' | 'medium' | 'high' | 'max';
  /** Max orchestrator turn budget for this task */
  maxTurns: number;
  /** Max specialist agents that may be delegated to for this task */
  maxSpecialists: number;
  /** Context pack file & byte budget */
  contextBudget: { maxFiles: number; maxBytes: number };
  /** Whether plan review is recommended before executing */
  requireReview: boolean;
  /** Verification rigor expected */
  verificationDepth: 'light' | 'standard' | 'thorough';
}

/** The dominant risk categories a task can carry. Drives which specialists get
 *  recommended and whether a domain review pass is required before completion. */
export type RiskDomain = 'security' | 'payments' | 'data' | 'performance' | 'frontend' | 'refactor' | 'bug' | 'unknown';

export interface RecommendedSpecialist {
  /** Exact registered agent name to use in the delegate tool. */
  agent: string;
  /** The agent's registered role. */
  role: string;
  /** Why this specialist was chosen for this task's risk. */
  rationale: string;
  /** Risk domain this specialist covers. */
  domain: RiskDomain;
}

export interface RiskPlan {
  /** Primary (highest-priority) risk domain, or 'unknown'. */
  risk: RiskDomain;
  /** Every risk domain detected in the goal. */
  domains: RiskDomain[];
  /** Human-readable justification, persisted so continuation knows why. */
  reason: string;
  /** Whether any strict (security/data/payments) risk was detected. */
  strictVerification: boolean;
  /** Right-sized specialist roster for this task (bounded by the effort budget). Empty when the task is low-risk/trivial. */
  recommendedSpecialists: RecommendedSpecialist[];
  /** Domain that must be covered by a review pass before completion (undefined when not required). */
  requiredReview?: RiskDomain;
}

export interface CompletionReport {
  /** File/check evidence is in a scoped execution report, rather than host ledger arrays. */
  executionReportOnly?: boolean;
  taskId: string;
  goal: string;
  /** A discussion reply can pause an unfinished task without failing its answer. */
  responseKind?: 'discussion';
  /** Present when this report covers a scoped continuation, rather than the
   * entire historical task. */
  phase?: { id: string; kind: WorkPhaseKind; startedAt: string };
  status: 'complete' | 'blocked' | 'failed' | 'aborted';
  summary: string;
  /** Deterministic runtime stop cause for failed runs. Unlike blockers, this
   * does not imply that the user must provide anything. */
  failureReason?: string;
  changes: string[];
  filesChanged: string[];
  verification: string[];
  /** Per-run memory lifecycle stats (review Phase 13). */
  memoryStats?: MemoryStatsSnapshot;
  /** Skills created/updated and durable patterns learned during or after this run. */
  learned?: LearnedItem[];
  /** Structured evidence for the UI. `verification` remains for text/CLI reports. */
  verificationDetails?: VerificationReportItem[];
  /** Browser work recorded during the task, when visual verification was used. */
  browserActivity?: BrowserActivity;
  effortPlan?: EffortPlan;
  /** Findings discovered during the task, with independent verification status. */
  findings?: TaskFinding[];
  /** Architecture/technology decisions recorded during the task. */
  architectureDecisions?: ArchitectureDecision[];
  /** Where the run's tokens were spent. */
  tokenTelemetry?: TokenTelemetrySnapshot;
  /** Evidence-based outcome quality and token efficiency for this run. */
  qualityMetrics?: RunQualityMetrics;
  evidence: string[];
  remainingRisks: string[];
  followUps: string[];
  generatedAt: string;
}

export interface VerificationReportItem {
  id: string;
  kind: EvidenceKind;
  label: string;
  passed: boolean;
  exitCode?: number;
  command?: string;
  outputExcerpt?: string;
  /** Evidence run against the final workspace state, or retained history. */
  authority?: 'latest' | 'historical';
}

export interface RunQualityMetrics {
  score: number;
  criteria: { total: number; satisfied: number; coverage: number };
  verification: { authoritative: number; passing: number; failing: number; passRate: number };
  tokensPerVerifiedCriterion?: number;
  wastedCallRate?: number;
}

export interface BrowserActivity {
  total: number;
  successful: number;
  screenshots: number;
}

/** What kind of authority a requirement or constraint carries. Ordering matters:
 *  explicit user requirements outrank repository constraints, which outrank
 *  recommendations, which outrank optional preferences. */
export type DecisionBasis = 'explicit-requirement' | 'repository-constraint' | 'recommendation' | 'preference';

/** A compact, persisted architecture/technology decision. Kept small on
 *  purpose: it is re-emitted in the per-turn state message, so verbosity here
 *  taxes every model call. */
export interface ArchitectureDecision {
  id: string;
  /** The chosen approach, one line (e.g. "Vanilla JS SPA, no framework"). */
  decision: string;
  /** Alternatives that were actually evaluated. */
  alternatives: string[];
  /** What in THIS repository supports the choice (files, stack, constraints). */
  repoEvidence: string;
  /** Requirements considered (explicit + repository constraints). */
  requirements: string[];
  /** Why each rejected alternative lost. */
  rejected: { alternative: string; reason: string }[];
  /** Conditions that would justify reconsidering this decision. */
  reconsiderIf?: string;
  /** The strongest kind of authority backing the decision. */
  basis: DecisionBasis;
  status: 'active' | 'superseded';
  /** Set when a later decision replaces this one (drift must be explicit). */
  supersededReason?: string;
  createdAt: string;
}

/** Per-run token accounting, persisted so token spend can be attributed to
 *  its actual sources instead of guessed at. */
export interface TokenTelemetrySnapshot {
  /** Model calls made by the orchestrator (excludes specialist sub-agents). */
  calls: number;
  /** Provider-reported usage totals (0 when the provider reports nothing). */
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** Cumulative char-based estimate (chars/4) of everything sent as input. */
  estimatedInputTokens: number;
  /** Estimated input tokens attributed by source, summed across all calls.
   *  `history` = digest + strategy + conversation (coarse bucket kept for
   *  reports); the finer keys split it so context spend is diagnosable. */
  estimatedBySource: {
    system: number;
    contextPack: number;
    history: number;
    state: number;
    images: number;
    digest: number;
    strategy: number;
    conversation: number;
    memory: number;
  };
  /** Planning vs execution cost attribution. */
  planningCalls: number;
  executionCalls: number;
  estimatedPlanningInput: number;
  estimatedExecutionInput: number;
  planningOutputTokens: number;
  executionOutputTokens: number;
  /** Token cost of planning artifacts at end-of-run (optional, set post-run). */
  designTokens?: number;
  planTokens?: number;
  todoTokens?: number;
  compactions: number;
  screenshots: number;
  /** Total base64 payload size of screenshots attached to model context. */
  screenshotBytes: number;
  toolCalls: number;
  /** Provider network calls prevented via retrieval-before-fetch caching. */
  preventedNetworkCalls?: number;
  /** Problem recovery runtime metrics. */
  problemsDetected?: number;
  planInterruptions?: number;
  hypothesesTested?: number;
  recoveryAttempts?: number;
  strategyRepeatsPrevented?: number;
  redundantInvestigationsPrevented?: number;
  successfulRecoveries?: number;
  failedRecoveries?: number;
  resumedMissions?: number;
  /** Hardened runtime telemetry (AC-20+): decision sufficiency, ACT_NOW, drift, nesting. */
  materialEvidenceChanges?: number;
  nonMaterialEvidenceIgnored?: number;
  actionsAfterDiagnosisBeforeRepair?: number;
  readsAfterDiagnosisBeforeRepair?: number;
  investigationActionsSinceProgress?: number;
  strategySemanticDuplicatesPrevented?: number;
  staleParallelActionsCancelled?: number;
  interruptEpochChanges?: number;
  nestedProblemsCreated?: number;
  nestedProblemsResolved?: number;
  actNowTransitions?: number;
  verificationContractFailures?: number;
  verificationContractPasses?: number;
  /** Recovery-control telemetry: failure episodes, read dedup, state replay. */
  problemEpisodes?: number;
  episodeSupersessions?: number;
  staleHypothesisReopens?: number;
  investigationDriftBlocks?: number;
  noDecisionImpactRejections?: number;
  mootProblemSupersessions?: number;
  semanticDuplicateReadsPrevented?: number;
  cachedObservationHits?: number;
  /** Chars of superseded TASK STATE messages removed before they could accumulate. */
  stateReplayCharsAvoided?: number;
  /** Prompt-architecture composition: core system contract vs capability contracts. */
  coreSystemChars?: number;
  capabilityContractChars?: number;
  /** Largest single model-call prompt size (chars). */
  maxPromptChars?: number;
  /** Auto-learn reflection: LLM calls spent vs skipped by the eligibility gate. */
  autoLearnCalls?: number;
  autoLearnSkipped?: number;
  /** Queued user messages drained and applied at an action boundary. */
  userSteersHandled?: number;
  /** Model calls that produced no executable action (wasted spend). */
  wastedCalls: number;
  filesInContextPack: number;
  /** FileKnowledge feature counters — did durable facts actually reduce
   *  rereads, and why do the remaining ones happen? Optional: absent on
   *  snapshots recorded before the feature existed. */
  fileKnowledge?: FileKnowledgeStats;
  /** Behavior metrics for the target-first & instruction-reliability model
   *  (computed end-of-run from the ledger; `turnsBeforeFirstEdit` is undefined
   *  when the run never successfully edited a file). */
  behavior?: {
    filesReadBeforeFirstEdit?: number;
    turnsBeforeFirstEdit?: number;
    specialistsBeforeFirstEdit?: number;
    instructionViolationsBlocked?: number;
    imagesRetained?: number;
  };
}

/** A bounded unit of work inside one durable task. A new user follow-up starts
 * a new phase instead of resetting the completed task that preceded it. */
export type WorkPhaseKind = 'initial' | 'follow_up';

export interface WorkPhase {
  id: string;
  kind: WorkPhaseKind;
  /** The exact user-facing scope for this phase. */
  goal: string;
  startedAt: string;
  completedAt?: string;
  /** Git state before this phase began, used to scope review and reporting. */
  baseRef?: string;
  /** Ledger slices belonging to this phase. */
  evidenceStartIndex: number;
  actionStartIndex: number;
  fileStartIndex?: number;
  /** Criteria and plan steps that belonged to earlier phases. */
  priorCriterionIds: string[];
  priorPlanStepIds: string[];
}

/** A Git diff collected during completion verification. It is reusable only
 * when the workspace and commit identity still match exactly. */
export interface VerifiedDiffSnapshot {
  phaseId?: string;
  workspaceFingerprint: string;
  /** HEAD identity at collection time (undefined outside a Git repository). */
  headRef?: string;
  baseRef?: string;
  changedFiles: string[];
  diffStat: string;
  diffBody?: string;
  diffBodyTruncated?: boolean;
  collectedAt: string;
  /** Completion attempt that produced this snapshot. */
  attempt: number;
}

export type InstructionType = 'requirement' | 'constraint' | 'preference' | 'correction';
export type InstructionEnforcement = 'hard' | 'completion' | 'advisory';
export type InstructionStatus = 'active' | 'superseded' | 'completed';
export type InstructionSource = 'initial' | 'follow-up' | 'attachment';

/** Verification semantics for a completion-enforced requirement: what counts
 *  as proof. Parsed at admission time when the wording is concrete. */
export interface InstructionVerification {
  type: 'command' | 'file_change' | 'browser' | 'visual' | 'specialist' | 'user_approval';
  /** For type 'command': the exact command that must pass after the instruction's epoch. */
  command?: string;
}

/** Machine-readable form of a hard user constraint. Parsed ONCE at
 *  admission time from the user's wording; execution evaluates this
 *  structured form instead of re-guessing natural language per call. */
export interface InstructionConstraint {
  kind:
    | 'file_scope'
    | 'deny_paths'
    | 'delegate'
    | 'network'
    | 'package_install'
    | 'file_delete'
    | 'command';
  /** For file_scope: the only paths (prefixes/basenames) that may be touched. */
  allow?: string[];
  /** For deny_paths: paths or conventional module roots that must not be touched. */
  deny?: string[];
  /** For 'command': the exact command prefix the constraint governs. */
  command?: string;
  /** Disabled constraints stay recorded but are not enforced. */
  enabled?: boolean;
}

export interface UserInstruction {
  id: string;
  text: string;
  type: InstructionType;
  enforcement: InstructionEnforcement;
  status: InstructionStatus;
  source: InstructionSource;
  supersedes?: string[];
  /** Structured form when the wording resolved cleanly at admission time. */
  constraint?: InstructionConstraint;
  /** Completion proof requirements for enforcement:'completion' instructions. */
  verification?: InstructionVerification;
  /** The Task Authority epoch this instruction became active in. */
  instructionEpoch?: number;
  createdAt: string;
}

export type VisualReferenceKind = 'user-reference' | 'browser-screenshot';
export type VisualReferenceStatus = 'active' | 'superseded' | 'expired' | 'unavailable';

export interface VisualReference {
  id: string;
  path: string;
  sourceMessageId?: string;
  kind: VisualReferenceKind;
  status: VisualReferenceStatus;
  createdAt: string;
  pinned?: boolean;
}

export type FollowUpClassificationKind =
  | 'CONTINUE'
  | 'REFINE'
  | 'CORRECT'
  | 'CONSTRAIN'
  | 'EXTEND'
  | 'VISUAL_REFERENCE'
  | 'NEW_TASK';

export interface FollowUpRecord {
  id: string;
  kind: FollowUpClassificationKind;
  rawMessage: string;
  extractedGoalDelta?: string;
  addedInstructions?: string[];
  supersededInstructions?: string[];
  timestamp: string;
}

export interface TargetHints {
  files: string[];
  symbols: string[];
  errors: string[];
}

export interface TaskAuthority {
  originalGoal: string;
  currentGoal: string;
  /** Bumped whenever a meaningful user correction/refinement/constraint
   *  changes active authority. Results produced under an older epoch are
   *  stale: they may be kept as history/evidence but cannot drive the
   *  current plan, criteria, or completion state. */
  instructionEpoch: number;
  instructions: UserInstruction[];
  followUps: FollowUpRecord[];
  visualReferences: VisualReference[];
  targetHints: TargetHints;
}

export type InvestigationDepth =
  | 'direct'
  | 'local'
  | 'dependency'
  | 'subsystem'
  | 'repository';

export interface TaskLedgerData {
  schemaVersion: 1;
  /** Durable execution ownership; changing providers requires an explicit continuation. */
  execution?: {
    mode: 'gitu' | NativeExecutionMode | 'codex-legacy';
    native?: { threadId?: string; turnId?: string; cwd: string; toolExecution?: 'gitu-guarded'; phaseId?: string; status: 'starting' | 'running' | 'completed' | 'interrupted' | 'failed'; planStepIds?: string[]; processedItems: string[]; model?: string; requestedEffort?: string; effectiveEffort?: string; frozenInstructions?: string };
  };
  taskId: string;
  goal: string;
  status: TaskStatus;
  mode: 'agent' | 'fast' | 'standard' | 'chat';
  project: ProjectLock;
  /**
   * Who this task belongs to, recorded beside the path so a moved project can
   * be recognised instead of abandoned. Additive: ledgers written before this
   * field existed simply have no identity and are matched by task id alone.
   */
  projectIdentity?: ProjectIdentity;
  /**
   * Set when this ledger was rebuilt from session metadata because the original
   * ledger file was gone. Additive: an ordinary ledger simply has no flag.
   */
  recovered?: boolean;
  recoveredAt?: string;
  /** One line saying what the recovery was based on, for the transcript. */
  recoveryNote?: string;
  gitBranch?: string;
  worktreePath?: string;
  activeSkills?: string[];
  usedSkills?: string[];
  /** Exact loaded instructions governing the current logical task. */
  selectedSkills?: SkillIdentity[];
  /** Exact skills that were successfully loaded through use_skill. */
  usedSkillIdentities?: SkillIdentity[];
  /** Bounded lifecycle telemetry; detail stays out of the main UI. */
  skillEvents?: SkillLifecycleEvent[];
  /** Durable audit trail for prerequisite discovery/reuse/provisioning. */
  prerequisiteRecoveries?: PrerequisiteRecoveryRecord[];
  /** Clarifications are task-scoped data, never permission grants. */
  answeredQuestions?: { signature: string; scope: string; answer: string; createdAt: string }[];
  taskAuthority?: TaskAuthority;
  acceptanceCriteria: AcceptanceCriterion[];
  constraints: string[];
  nonGoals: string[];
  contextPack?: ContextPack;
  effortPlan?: EffortPlan;
  riskPlan?: RiskPlan;
  /** Computed once at intake from the goal + Task Authority target hints.
   *  Escalation is explicit and one level at a time, never a jump to
   *  repository-wide exploration because one local hypothesis failed. */
  investigationDepth?: InvestigationDepth;
  findings?: TaskFinding[];
  architectureDecisions?: ArchitectureDecision[];
  tokenTelemetry?: TokenTelemetrySnapshot;
  /** Design notes (frontend/backend/data model) recorded at plan time. */
  planDesign?: PlanDesign;
  /** Audit trail of dynamic replanning: why a step was revised mid-run (cap 20). */
  planRevisions?: PlanRevision[];
  /** Audit trail of budget extensions: why the run needed more room (cap 10). */
  budgetExtensions?: BudgetExtensionRecord[];
  plan: PlanStep[];
  planApproved?: boolean;
  /** Completed work remains auditable; continuations add a phase instead of
   * replacing the prior plan, proof, or report. */
  workPhases?: WorkPhase[];
  activeWorkPhaseId?: string;
  /** Most recent completion-verification diff. Reused by the final report
   * only after fingerprint and HEAD identity validation. */
  latestVerifiedDiff?: VerifiedDiffSnapshot;
  currentHypothesis?: string;
  actions: ActionRecord[];
  evidence: Evidence[];
  /** Durable provider evidence observed across connections / MCP / capabilities. */
  providerEvidence?: import('./connections/runtime/provider-cache.js').ProviderEvidence[];
  /** Remote state epochs per connection/provider. */
  remoteStateEpochs?: Record<string, number>;
  filesChanged: string[];
  checkpoints: { stepId: string; ref: string; createdAt: string }[];
  blockers: string[];
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  report?: CompletionReport;
  /** Per-run memory lifecycle stats for the report/telemetry panel. */
  memoryStats?: MemoryStatsSnapshot;
}

export type SkillLifecycleStage = 'discovered' | 'selected' | 'loaded' | 'applied' | 'verified' | 'rejected';

export interface SkillLifecycleEvent {
  stage: SkillLifecycleStage;
  name: string;
  version?: string;
  contentHash?: string;
  scope?: SkillIdentity['scope'];
  selectionScore?: number;
  reason?: string;
  specialist?: string;
  loadChars?: number;
  failureCode?: string;
  createdAt: string;
}

/** A concrete thing the task cannot safely continue without. */
export type PrerequisiteKind = 'credential' | 'connection' | 'resource' | 'configuration' | 'dependency' | 'service' | 'target' | 'permission' | 'workspace';

/** Safe, non-secret connection details Gitu learned from an official provider
 * document or an existing saved profile. They prefill the secure form so the
 * user can provide only a credential when no configuration choice remains. */
export interface ConnectionSetupHint {
  label?: string;
  baseUrl?: string;
  documentationUrl?: string;
  validationPath?: string;
  validationCapability?: string;
}

export interface MissingPrerequisite {
  id: string;
  kind: PrerequisiteKind;
  description: string;
  requiredFor: string;
  /** A requested local directory, never an access grant or a replacement cwd. */
  workspacePath?: string;
  /** Optional provider identifier such as "coolify" or "internal-cloud".
   * It selects a user-saved connection without putting a URL or token in the
   * model protocol. */
  providerHint?: string;
  /** Provider-neutral capabilities needed from the selected connection. */
  capabilities?: string[];
  /** Optional, host-validated non-secret defaults for the secure connection
   * form. They never contain a header, token, or request body. */
  connectionSetup?: ConnectionSetupHint;
  hints?: string[];
  riskIfWrong?: 'low' | 'medium' | 'high';
}

/** Provider-declared capability. The provider remains behind an adapter. */
export interface Capability {
  id: string;
  provider: string;
  actions: string[];
  riskClass: 'read' | 'reversible-write' | 'destructive';
}

/** Separate recovery risk from ordinary command/tool tiers. */
export enum RecoveryRisk {
  READ_ONLY = 'READ_ONLY',
  REVERSIBLE = 'REVERSIBLE',
  DESTRUCTIVE = 'DESTRUCTIVE',
  COSTLY = 'COSTLY',
  PRODUCTION_CRITICAL = 'PRODUCTION_CRITICAL',
}

export type PrerequisiteRecoveryStatus =
  | 'RESOLVING_PREREQUISITE'
  | 'RESOURCE_DISCOVERY'
  | 'RESOURCE_REUSED'
  | 'RESOURCE_PROVISIONED'
  | 'RECOVERY_EXHAUSTED'
  | 'NEEDS_USER'
  /** A capability is missing from a VALID saved connection: never a
   * credential prompt — resolve the documented operation instead. */
  | 'CAPABILITY_RESOLUTION'
  /** Only reached after positively confirmed authentication failure. */
  | 'CONNECTION_REAUTH';

/** No secret values are stored here: only source, policy and outcome facts. */
export interface PrerequisiteRecoveryRecord {
  prerequisiteId: string;
  prerequisiteKind: PrerequisiteKind;
  description: string;
  requiredFor: string;
  strategy: string;
  status: PrerequisiteRecoveryStatus;
  outcome: string;
  risk: RecoveryRisk;
  provider?: string;
  createdAt: string;
}

/** Memory observability snapshot (review Phase 13/16). */
export interface MemoryStatsSnapshot {
  total: number;
  retrieved: number;
  injected: number;
  supersededSkipped: number;
  byVisibility: Record<string, number>;
  byStatus: Record<string, number>;
  promotions: number;
  auditEvents: number;
  /** Semantic layer counters (review semantic phase). */
  semantic?: {
    semanticCandidates: number;
    semanticDuplicates: number;
    semanticRelated: number;
    semanticContradictions: number;
    semanticMerged: number;
    embeddingCacheHits: number;
    embeddingCacheMisses: number;
    embeddingFallbacks: number;
    successObservations: number;
    successPatternsPromoted: number;
    possibleContradictions: number;
  };
}

/** One granted budget extension, with the evidence that justified it. */
export interface BudgetExtensionRecord {
  at: string;
  /** Turn number when the extension was granted. */
  turn: number;
  /** Why: e.g. "wide change surface: 11 files changed". */
  reason: string;
  /** Evidence snapshot at grant time. */
  filesChanged: number;
  distinctFailures: number;
  evidenceCount: number;
  extraTurns: number;
  extraSpecialists: number;
  /** Specialist budget after this extension. */
  specialistBudgetAfter: number;
}

export type SpecialistStatus = 'SUCCESS' | 'PARTIAL_SUCCESS' | 'BLOCKED' | 'FAILED' | 'CANCELLED';

export interface StructuredSpecialistReport {
  agent: string;
  task: string;
  ok: boolean;
  status: SpecialistStatus;
  summary: string;
  turnsUsed: number;
  turnsBudgeted: number;
  filesInspected: string[];
  filesChanged: string[];
  criteriaStatus?: { id: string; text: string; satisfied: boolean }[];
  evidenceIds: string[];
  blockers?: string[];
  recommendation?: string;
}

export type RiskTier = 'safe' | 'moderate' | 'dangerous';

/** ── Finding Verification Gate ────────────────────────────────────────────
 *  A finding is a problem the agent claims to have discovered (vulnerability,
 *  bug, data-integrity issue...). It is NOT reported to the user as fact until
 *  an independent verifier specialist has reproduced it with real evidence.
 */
export type FindingKind = 'security' | 'bug' | 'performance' | 'data' | 'other';

export type FindingStatus = 'unverified' | 'confirmed' | 'false-positive' | 'unverifiable';

export interface TaskFinding {
  id: string;
  claim: string;
  kind: FindingKind;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  location?: string;
  /** The exact command an independent verifier must run to reproduce the finding. */
  reproductionCommand?: string;
  status: FindingStatus;
  evidenceIds: string[];
  verifierSummary?: string;
  createdAt: string;
}

export interface ToolResult {
  ok: boolean;
  output: string;
  exitCode?: number;
  errorSignature?: string;
  filesTouched?: string[];
  linesAdded?: number;
  /** Lines the change DELETED. Without it a rewrite looks like a pure addition. */
  linesRemoved?: number;
  image?: string;
  /**
   * Terminal state of a managed command. `running` means the process is still
   * alive: the call returned a status instead of blocking the turn, so nothing
   * may be derived from this result yet (no evidence, no step completion).
   * Absent for tools that do not manage processes.
   */
  status?: 'running' | 'exited' | 'stopped';
  /** Job handle for a managed command, pollable with run_command action:status. */
  jobId?: string;
  /** How long the command itself ran (a poll reports the job's own elapsed time,
   *  not the polling call's). */
  durationMs?: number;
  /** Optional structured data that rides along in-memory (never serialized to the model). */
  payload?: unknown;
}
import type { SkillIdentity } from './skills/skills.js';
import type { FileKnowledgeStats } from './context/file-knowledge.js';
import type { NativeExecutionMode } from './llm/native-task.js';
export type {
  ProblemState,
  ProblemStatus,
  RepairSurface,
  Hypothesis,
  RecoveryAttempt,
  DiagnosisDecision,
  VerificationContract,
  OutcomeVerdict,
  OutcomeEvaluation,
  DetectedContradiction,
} from './recovery/problem-state.js';

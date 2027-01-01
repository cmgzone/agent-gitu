import path from 'node:path';
import type { GituConfig, GituRunResult } from '../agent/gitu.js';
import { EvidenceEngine, classifyEvidenceKind, evidenceMatchesWorkspace, isManufacturedEvidenceCommand, isTrivialEvidenceCommand, latestVerificationEvidence } from '../evidence/evidence.js';
import { captureVerificationScope, refreshScopedVerification } from '../evidence/verification-scope.js';
import { bindCriterionVerification, inspectVerificationCommand } from '../evidence/verification-command.js';
import { isConsequentialChange, selectVerificationCommands, verifiedDocumentationWrites, verifiedHostConfirmedWrites } from '../evidence/verification-policy.js';
import { planRisk } from '../agent/risk-planner.js';
import { Executor } from '../executor/executor.js';
import { generateSmartCommitMessage, getWorkspaceFingerprint, gitExec, gitInfo, invalidateWorkspaceFingerprint, type GitInfo } from '../git/git.js';
import type { ProjectGuard } from '../guard/project-guard.js';
import type { TaskLedger } from '../ledger/task-ledger.js';
import { LoopDetector } from '../loop/loop-detector.js';
import { LlmError } from '../llm/llm.js';
import { createReasoningStreamSanitizer, sanitizeVisibleReasoning } from '../llm/reasoning-sanitize.js';
import { reduceEffortOneLevel } from '../llm/output-budget.js';
import type { NativeRecord, NativeTaskInput, NativeTaskResult } from '../llm/native-task.js';
import type { MemoryStore } from '../memory/memory-store.js';
import type { PolicyEngine } from '../policy/policy.js';
import { Reporter } from '../report/reporter.js';
import { commandResultSource, isCommandPending } from '../tools/tools.js';
import { codingServiceToolIds, canonicalToolDefinition } from '../tools/catalog.js';
import { conversationIntent, evaluateInstructionGate } from '../agent/follow-up.js';
import { uiVisualGate } from '../agent/ui-gate.js';
import { RunTelemetry } from '../agent/telemetry.js';
import { classifyCommand } from '../policy/policy.js';
import { connectionResultDisclosure } from '../agent/recovery-synthesizer.js';
import type { CriterionSpec, ToolResult } from '../types.js';
import { canonicalJson, nowIso, sha256 } from '../util.js';
import { parseLearningReflection, type LearnedItem } from '../learning/reflection.js';
import { SkillStore } from '../skills/skills.js';
import { PendingSkillStore } from '../skills/pending.js';
import { loadWorkspaceSettings } from '../workspace/home.js';
import { nativeCodexPermissions, NATIVE_PERMISSION_PROFILE } from './native-codex-permissions.js';
import { COMMAND_RECOVERY_CONTRACT } from '../agent/command-recovery.js';
import { runNativeTurnWithRecovery } from '../agent/task-recovery.js';
import { isDeploymentAction, DEPLOYMENT_OWNERSHIP } from './deployment-authority.js';

function summarizeCommandLabel(command: string): string {
  const trimmed = command.trim();
  if (!trimmed) return 'command';
  // Collapse multi-line PowerShell/shell heredoc inline scripts into a crisp human label.
  if (trimmed.includes('\n') || trimmed.includes('\r')) {
    const pipedRunner = /\|\s*(node|python3?|pwsh|powershell|bash|sh|deno|bun|tsx)\b/i.exec(trimmed);
    if (/^@['"]/.test(trimmed) && pipedRunner) {
      return `${pipedRunner[1]!.toLowerCase()} inline verification script`;
    }
    const firstLine = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !/^@['"]$/.test(line)) ?? trimmed;
    const compact = firstLine.replace(/\s+/g, ' ');
    return compact.length > 96 ? compact.slice(0, 93) + '…' : compact;
  }
  const compact = trimmed.replace(/\s+/g, ' ');
  return compact.length > 100 ? compact.slice(0, 97) + '…' : compact;
}

function object(value: unknown): NativeRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as NativeRecord) : {};
}
function sameWorkspacePath(a: string, b: string): boolean {
  const resolvedA = path.resolve(a);
  const resolvedB = path.resolve(b);
  return process.platform === 'win32' ? resolvedA.toLowerCase() === resolvedB.toLowerCase() : resolvedA === resolvedB;
}
const activeTasks = new Set<string>();
// Derived from the one catalog, so a capability cannot be reachable here and
// invisible there (or the reverse) without a single edit.
const SERVICE_TOOLS = codingServiceToolIds();

export function nativeGituTools(): NativeRecord[] {
  const taskDef = canonicalToolDefinition('gitu_task');
  const serviceDef = canonicalToolDefinition('gitu_service');
  const coreTools = ['read_file', 'write_file', 'apply_edit', 'list_files', 'search_files', 'run_command', 'execute_code', 'session_search', 'delegate', 'agent_status'];
  return [
    {
      type: 'function',
      name: 'gitu_task',
      description: taskDef?.description ?? 'Gitu task supervision.',
      inputSchema: taskDef?.inputSchema ?? { type: 'object', properties: {} },
    },
    {
      type: 'function',
      name: 'gitu_service',
      description: serviceDef?.description ?? 'Use Gitu’s guarded services.',
      inputSchema: serviceDef?.inputSchema ?? { type: 'object', properties: {} },
    },
    ...coreTools.map((id) => {
      const def = canonicalToolDefinition(id);
      return {
        type: 'function',
        name: 'gitu_' + id,
        description: def?.description ?? `Gitu guarded ${id}.`,
        inputSchema: def?.inputSchema ?? { type: 'object', properties: {} },
      };
    }),
  ];
}

/** The supervisor observes execution events and verifies once; it does not re-prompt. */
export async function runNativeCodexTask(input: {
  config: GituConfig;
  guard: ProjectGuard;
  ledger: TaskLedger;
  memory: MemoryStore;
  policy: PolicyEngine;
  signal: AbortSignal;
  goal: string;
  message: string;
  initialGit?: GitInfo;
  conversationControl?: () => 'pause' | 'question' | undefined;
}): Promise<GituRunResult> {
  const { config, guard, ledger, memory, policy, signal, goal } = input;
  const runtime = config.llm.nativeTask!;
  const taskKey = guard.activeWritableRoot + ':' + ledger.data.taskId;
  if (activeTasks.has(taskKey)) throw new Error('This task already has an active native execution.');
  activeTasks.add(taskKey);
  const emit = config.onEvent ?? (() => {});
  const typed = config.onCodingEvent;
  const initialGit = input.initialGit !== undefined
    ? input.initialGit
    : await gitInfo(guard.lock.repoRoot, { timeoutMs: 3000 }).catch(() => undefined);
  if (input.initialGit === undefined && initialGit?.available && (initialGit.files?.length ?? 0) > 0) {
    emit(`workspace uncommitted changes detected before task start (${initialGit.files!.length} modified/untracked files) — preserving existing changes`);
  }
  let lastFingerprint = 'unknown-fp';
  const workspaceFingerprint = async (): Promise<string> => {
    lastFingerprint = await getWorkspaceFingerprint(guard.activeWritableRoot, {
      signal,
      onProgress: (checked, total) => emit(`verify   Checking workspace files ${checked}/${total} locally.`),
    });
    return lastFingerprint;
  };
  const evidence = new EvidenceEngine();
  const telemetry = new RunTelemetry();
  const skills = config.skills ?? SkillStore.forProject(guard.activeWritableRoot);
  const phase = ledger.activeWorkPhase()!;
  const executor = new Executor(
    guard,
    ledger,
    policy,
    new LoopDetector(),
    emit,
    skills,
    config.mcp,
    config.browser,
    config.lsp,
    config.subagents ? (specs) => config.subagents!.runMany(specs) : undefined,
    config.subagents ? (specs) => config.subagents!.startMany(specs) : undefined,
    config.subagents ? (ids) => config.subagents!.status(ids) : undefined,
    undefined,
    config.connections,
    { memory, memoryContext: config.memoryRetrieval ?? { projectId: guard.lock.name }, signal: () => signal, onCodingEvent: typed, deploymentAllowed: config.deploymentAllowed },
  );
  const processed = new Set((ledger.data.execution?.native?.processedItems ?? []).filter((id) => id.startsWith('tool:')));
  const seenItems = new Set<string>();
  const repetitions = new Map<string, number>();
  const responseByItem = new Map<string, string>();
  const reasoningByItem = new Map<string, string>();
  const reasoningSanitizerByItem = new Map<string, ReturnType<typeof createReasoningStreamSanitizer>>();
  const answers = new Map<string, Promise<NativeRecord>>();
  // Latched by the first admitted tool call. A native turn that fails before
  // this point is safe to re-enter; one that fails after it must not be, since
  // the retry would start a fresh provider session whose call ids no longer
  // match the dedupe records (see `runNativeTurnWithRecovery`).
  let acted = false;
  const observedCommands = new Set<string>();
  const commandVerificationScopes = new Map<string, unknown>();
  let finalAnswer = '',
    lastCommentary = '',
    lastStopReason = '',
    sawAssistantText = false,
    continuations = 0,
    missingAnswerRecoveries = 0,
    visualInspectionRecoveries = 0,
    exited: 'complete' | 'blocked' | 'aborted' = 'blocked';
  let planReviewed = !config.requirePlanReview || ledger.data.planApproved === true;
  let runtimeResult: 'completed' | 'interrupted' | undefined;
  let answeredDiscussion = false;
  let providerError: unknown;
  const discussion = Boolean(config.resume && conversationIntent(input.message));
  const acceptedChanges = (): boolean =>
    ledger.data.actions.slice(phase.actionStartIndex).some(
      (action) =>
        action.status === 'success' &&
        (['apply_edit', 'write_file'].includes(action.tool) || (action.tool === 'delegate' && ledger.data.filesChanged.length > (phase.fileStartIndex ?? 0))),
    );
  const currentCriteria = () => ledger.data.acceptanceCriteria.filter((c) => !phase.priorCriterionIds.includes(c.id));
  const inspections = new Map<string, ReturnType<typeof inspectVerificationCommand>>();
  const inspect = (command: string) => {
    if (!inspections.has(command)) inspections.set(command, inspectVerificationCommand(command, guard.activeWritableRoot, signal));
    return inspections.get(command)!;
  };
  const updatePlan = (plan: NativeRecord[]): void => {
    const state = ledger.data.execution!.native!;
    const saved = state.planStepIds ?? [];
    const added = ledger.appendPlan(plan.slice(saved.length).map((s) => ({ description: String(s['step']), verification: 'Gitu acceptance evidence' })));
    state.planStepIds = [...saved, ...added.map((s) => s.id)];
    for (const id of saved.slice(plan.length)) {
      const step = ledger.data.plan.find((s) => s.id === id);
      if (step && step.status !== 'done') step.status = 'cancelled';
    }
    plan.forEach((entry, index) => {
      const step = ledger.data.plan.find((s) => s.id === state.planStepIds?.[index]);
      if (step) {
        step.description = String(entry['step']);
        step.status = entry['status'] === 'completed' ? 'done' : entry['status'] === 'inProgress' ? 'in_progress' : 'pending';
      }
    });
    ledger.save();
    emit(`plan     ${plan.length} steps`);
    typed?.({ type: 'plan_created', steps: plan.length });
  };

  const checkPlan = async (): Promise<boolean> => {
    if (planReviewed) return true;
    if (!ledger.data.plan.length || !config.planReviewHandler) return false;
    const decision = await config.planReviewHandler({
      criteria: currentCriteria().map((c) => c.text),
      steps: ledger.data.plan.filter((s) => !phase.priorPlanStepIds.includes(s.id)).map((s) => ({ description: s.description, verification: s.verification })),
    });
    signal.throwIfAborted();
    planReviewed = decision.approved;
    ledger.data.planApproved = planReviewed;
    ledger.save();
    return planReviewed;
  };

  const commandOutcome = async (command: string, result: { exitCode?: number; output: string; ok: boolean }): Promise<void> => {
    if (result.exitCode === undefined) return;
    const fingerprint = await workspaceFingerprint();
    const ev = evidence.record(ledger.data, {
      kind: classifyEvidenceKind(command),
      label: summarizeCommandLabel(command),
      command,
      exitCode: result.exitCode,
      passed: result.ok,
      output: result.output,
      workspaceFingerprint: fingerprint,
      verificationScope: await captureVerificationScope(commandVerificationScopes.get(command), guard.activeWritableRoot, command),
    });
    ledger.save();
    emit(`evidence ${ev.id} ${ev.passed ? 'PASS' : 'FAIL'} (${ev.kind}) ${command}`);
    typed?.({ type: 'evidence_recorded', evidenceId: ev.id, passed: ev.passed, kind: ev.kind });
    const key = sha256(command + result.exitCode + result.output + fingerprint);
    const count = (repetitions.get(key) ?? 0) + 1;
    repetitions.set(key, count);
    if (count === 3) {
      emit('recover  The model repeated an unchanged command result. Asking it to use saved results and advance the task.');
      await runtime.steer?.(
        'Gitu observed the same command and unchanged result three times. Reuse the saved evidence. Make a different useful action or report the concrete blocker; do not restart completed checks.',
      );
    }
    if (count >= 4) throw new Error('The model repeated the same command result without progress after a steering correction. Task saved for review.');
  };

  const service = async (params: NativeRecord): Promise<NativeRecord> => {
    const tool = String(params['tool'] ?? '');
    const toolParams = object(params['params']);
    const operation = object(toolParams['operation']);
    const capability = tool === 'capability_action' ? config.universalRegistry?.get(String(toolParams['capability'] ?? '')) : undefined;
    const deploymentMetadata = [operation['id'], operation['capability'], operation['path'], toolParams['operationId'], capability?.id, capability?.capability, capability?.label].filter(Boolean).join(' ');
    if (config.deploymentAllowed?.() === false && isDeploymentAction(tool, toolParams, deploymentMetadata))
      return { success: false, contentItems: [{ type: 'inputText', text: DEPLOYMENT_OWNERSHIP }] };
    if (
      (discussion || input.conversationControl?.()) &&
      ![
        'read_file',
        'list_files',
        'search_files',
        'browse',
        'browser',
        'web_search',
        'web_fetch',
        'list_connections',
        'connection_read',
        'vault_list',
        'list_skills',
        'use_skill',
        'session_search',
        'agent_status',
      ].includes(tool) &&
      !(tool === 'run_command' && (toolParams['action'] === 'status' || classifyCommand(String(toolParams['command'] ?? '')).tier === 'safe'))
    )
      return {
        success: false,
        contentItems: [{ type: 'inputText', text: 'Execution is paused for the user’s question/discussion. Answer with read-only inspection and preserve unfinished work.' }],
      };
    if (!SERVICE_TOOLS.includes(tool) && !(tool.startsWith('mcp:') && config.mcp))
      return { success: false, contentItems: [{ type: 'inputText', text: 'Unsupported Gitu service. Discover exact tools with list_mcp or list_connections, then use their registered names. Do not invent approval endpoints or MCP aliases.' }] };
    if (tool.startsWith('mcp:') && config.mcp) {
      const [, server, ...name] = tool.split(':');
      const tools = server ? await config.mcp.toolsForServer(server) : undefined;
      if (!tools?.some(entry => entry.name === name.join(':'))) return { success: false, contentItems: [{ type: 'inputText', text: 'This MCP tool is not registered or available. Use list_mcp or list_connections to discover the actual saved connection and supported operations. An approval cannot create a missing tool.' }] };
    }
    if (tool === 'bind_criterion_verification') {
      const criterion = currentCriteria().find((c) => c.id === toolParams['criterionId']);
      const command = typeof toolParams['verification'] === 'string' ? toolParams['verification'] : '';
      if (!criterion) return { success: false, contentItems: [{ type: 'inputText', text: 'Only a current work-phase criterion can receive a verification command.' }] };
      const bound = await bindCriterionVerification(criterion, command, guard.activeWritableRoot, signal, {
        replacementReason: typeof toolParams['replacementReason'] === 'string' ? toolParams['replacementReason'] : undefined,
        userPinned: criterion.verificationUserPinned === true,
      });
      if (bound.ok) {
        ledger.save();
        emit(`criteria ${criterion.id} verification bound — ${criterion.verification}`);
      }
      return { success: bound.ok, contentItems: [{ type: 'inputText', text: bound.reason }] };
    }
    if (['write_file', 'apply_edit', 'delegate', 'delegate_background'].includes(tool) && !(await checkPlan()))
      return { success: false, contentItems: [{ type: 'inputText', text: 'Plan approval is required before changing files or delegating. Publish a native plan first.' }] };
    if (['capability_action', 'connection_action', 'connection_operation', 'connection_discovery'].includes(tool)) {
      try {
        let result: unknown;
        if (tool === 'capability_action') {
          const capability = config.universalRegistry?.get(String(toolParams['capability'] ?? ''));
          if (!capability || !config.providerCache) throw new Error('Select a capability from this task’s registered capability catalog.');
          result = await config.universalRegistry!.invoke(
            {
              capability: capability.id,
              arguments: object(toolParams['arguments']),
              source: capability.source,
              ...(capability.connectionId ? { connectionId: capability.connectionId } : {}),
            },
            {
              cache: config.providerCache,
              approvalHandler: async (proposal) =>
                (await config.approvalHandler?.({
                  tool: 'capability:' + proposal.id,
                  tier: proposal.risk === 'destructive' ? 'dangerous' : 'moderate',
                  why: 'Individually approve registered ' + proposal.risk + ' capability',
                  summary: JSON.stringify(proposal.params ?? {}),
                })) ?? false,
            },
          );
          ledger.syncProviderState(config.providerCache.getEpochs(), config.providerCache.listEvidence());
        } else if (tool === 'connection_action' && config.connectionActionHandler)
          result = await config.connectionActionHandler({ connectionId: String(toolParams['connectionId']), operationId: String(toolParams['operationId']) });
        else if (tool === 'connection_operation' && config.connectionOperationHandler) {
          result = await config.connectionOperationHandler(toolParams as unknown as Parameters<NonNullable<GituConfig['connectionOperationHandler']>>[0]);
          config.providerCache?.advanceStateEpoch(String(toolParams['connectionId']));
        } else if (tool === 'connection_discovery' && config.connectionDiscoveryHandler)
          result = await config.connectionDiscoveryHandler(toolParams as unknown as Parameters<NonNullable<GituConfig['connectionDiscoveryHandler']>>[0]);
        else throw new Error('This host has no registered handler for ' + tool);
        const disclosed = connectionResultDisclosure(result);
        const ok = !['failed', 'rejected', 'blocked', 'pending'].includes(String(object(result)['status'] ?? ''));
        ledger.recordAction({
          tool,
          paramsHash: sha256(JSON.stringify(toolParams)),
          paramsSummary: tool + ' ' + String(toolParams['capability'] ?? toolParams['connectionId'] ?? ''),
          reason: String(params['reason'] ?? 'Native registered operation'),
          expected: 'Registered operation result',
          status: ok ? 'success' : 'error',
          observation: disclosed.text,
          durationMs: 0,
        });
        return { success: ok, contentItems: [{ type: 'inputText', text: disclosed.text }] };
      } catch (error) {
        return { success: false, contentItems: [{ type: 'inputText', text: (error as Error).message }] };
      }
    }
    const result = await executor.execute({
      tool,
      params: object(params['params']),
      reason: String(params['reason'] ?? 'The model requested a supervised Gitu service.'),
      expected: 'Observe the real service result.',
    });
    telemetry.noteToolCall();
    if (tool === 'run_command') {
      const command = commandResultSource(result.result, toolParams);
      if (command && toolParams['verificationScope']) commandVerificationScopes.set(command, toolParams['verificationScope']);
    }
    if (result.result.ok && (['write_file', 'apply_edit'].includes(tool) || (tool === 'delegate' && (result.result.filesTouched?.length ?? 0) > 0))) {
      repetitions.clear();
    }
    if (tool === 'run_command' && !isCommandPending(result.result)) {
      const command = commandResultSource(result.result, object(params['params']));
      const key = result.result.jobId ?? result.record.id;
      if (command && !observedCommands.has(key)) {
        observedCommands.add(key);
        await commandOutcome(command, { ok: result.result.ok, exitCode: result.result.exitCode, output: result.result.output });
      }
    }
    if ((tool === 'browse' || tool === 'browser') && result.result.ok) {
      const browseParams = object(params['params']);
      const action = String(browseParams['action'] ?? (browseParams['url'] ? 'navigate' : 'screenshot'));
      // A finished look at the page belongs to the workspace it observed: the
      // same contract the pi loop uses, so a later edit makes it stale.
      if (action === 'screenshot' || action === 'evidence') {
        invalidateWorkspaceFingerprint();
        result.record.verifiedWorkspaceFingerprint = await workspaceFingerprint();
        result.record.verificationScope = await captureVerificationScope(
          browseParams['verificationScope'],
          guard.activeWritableRoot,
        );
        ledger.save();
      }
      // Let the user see what the agent saw.
      if (result.result.image) emit(`browseshot ${result.result.image}`);
    }
    return {
      success: result.result.ok,
      contentItems: [
        { type: 'inputText', text: JSON.stringify(result.result.image ? { ...result.result, image: undefined } : result.result) },
        ...(result.result.image ? [{ type: 'inputImage', imageUrl: result.result.image }] : []),
      ],
    };
  };

  const request = async (method: string, params: NativeRecord): Promise<NativeRecord> => {
    signal.throwIfAborted();
    if (method === 'item/tool/call') {
      acted = true;
      const callId = String(params['callId'] ?? params['itemId'] ?? '');
      const callKey = callId ? String(params['turnId'] ?? '') + ':' + callId : '';
      if (!callKey) throw new Error('Native tool call has no stable identifier; refusing possible duplicate execution.');
      if (answers.has(callKey)) return answers.get(callKey)!;
      if (processed.has('tool:' + callKey))
        return { success: false, contentItems: [{ type: 'inputText', text: 'This tool call was already handled. Inspect durable task state; it will not be replayed.' }] };
      // Persist admission BEFORE a side effect. An uncertain interrupted call is never replayed.
      processed.add('tool:' + callKey);
      ledger.data.execution!.native!.processedItems = [...processed];
      ledger.save();
      const work = (async () => {
        const args = object(params['arguments']);
        if (params['tool'] === 'gitu_service') return service(args);
        if (String(params['tool']).startsWith('gitu_') && SERVICE_TOOLS.includes(String(params['tool']).slice(5)))
          return service({ tool: String(params['tool']).slice(5), params: args });
        if (params['tool'] !== 'gitu_task') return { success: false, contentItems: [{ type: 'inputText', text: 'Unknown native dynamic tool.' }] };
        if ((discussion || input.conversationControl?.()) && args['operation'] !== 'state')
          return { success: false, contentItems: [{ type: 'inputText', text: 'The task is paused for discussion. Inspect state and answer; preserve its plan and criteria.' }] };
        if (args['operation'] === 'set_criteria') {
          const specs = Array.isArray(args['criteria']) ? (args['criteria'].map((c) => object(c)).filter((c) => typeof c['text'] === 'string') as unknown as CriterionSpec[]) : [];
          if (!specs.length || specs.some((spec) => !spec.text.trim()))
            return { success: false, contentItems: [{ type: 'inputText', text: 'Provide at least one nonempty acceptance criterion.' }] };
          if (currentCriteria().length)
            return { success: false, contentItems: [{ type: 'inputText', text: 'Criteria already exist. Inspect state; do not replace user acceptance requirements.' }] };
          for (const spec of specs) {
            if (spec.evidenceType && !['any', 'command_success', 'test_success', 'build_success', 'lint_success', 'typecheck_success'].includes(spec.evidenceType))
              return { success: false, contentItems: [{ type: 'inputText', text: 'Unsupported evidence type. Use the documented criterion evidence types.' }] };
            if (spec.verification) {
              const checked = await inspect(spec.verification);
              if (!checked.ok)
                return {
                  success: false,
                  contentItems: [
                    {
                      type: 'inputText',
                      text: checked.reason + ' Keep the requirement text, and supply an actual command in verification or omit it until a command is available.',
                    },
                  ],
                };
            }
          }
          ledger.appendCriteriaFromSpecs(specs);
        } else if (args['operation'] === 'bind_verification') {
          return service({ tool: 'bind_criterion_verification', params: args });
        } else if (args['operation'] === 'update_plan') {
          if (
            !Array.isArray(args['plan']) ||
            args['plan'].some((p) => typeof object(p)['step'] !== 'string' || !['pending', 'inProgress', 'completed'].includes(String(object(p)['status'])))
          )
            return { success: false, contentItems: [{ type: 'inputText', text: 'update_plan requires plan:[{step:string,status:pending|inProgress|completed}].' }] };
          updatePlan(args['plan'].map(object));
        } else if (args['operation'] === 'link_criterion') {
          if (!currentCriteria().some((criterion) => criterion.id === args['criterionId']))
            return { success: false, contentItems: [{ type: 'inputText', text: 'Only criteria in the current work phase may be updated.' }] };
          const verdict = evidence.link(ledger.data, String(args['criterionId']), String(args['evidenceId']), await workspaceFingerprint());
          ledger.save();
          return { success: verdict.ok, contentItems: [{ type: 'inputText', text: verdict.reason }] };
        } else if (args['operation'] !== 'state')
          return {
            success: false,
            contentItems: [{ type: 'inputText', text: 'Unknown task operation. Use state, set_criteria, update_plan, bind_verification, or link_criterion.' }],
          };
        return {
          success: true,
          contentItems: [
            {
              type: 'inputText',
              text: JSON.stringify({
                goal,
                criteria: currentCriteria(),
                plan: ledger.data.plan,
                evidence: ledger.data.evidence.slice(phase.evidenceStartIndex),
                filesChanged: ledger.data.filesChanged,
                blockers: ledger.data.blockers,
              }),
            },
          ],
        };
      })();
      const guarded = work.then(async (result) => {
        const args = object(params['arguments']);
        const tool = params['tool'] === 'gitu_service' ? String(args['tool']) : String(params['tool']);
        // Productive status polling is not a repeated terminal result. Command
        // outcomes are checked separately against the workspace fingerprint.
        if (tool !== 'run_command' && tool !== 'gitu_run_command') {
          const signature = sha256(tool + canonicalJson(args) + canonicalJson(result));
          const count = (repetitions.get(signature) ?? 0) + 1;
          repetitions.set(signature, count);
          if (count === 3)
            await runtime.steer?.(
              'The same Gitu request returned unchanged results three times. Use the saved result, take a different useful action, or report the blocker. Do not repeat it.',
            );
          if (count >= 4) throw new Error('The model repeated the same Gitu request and unchanged result without progress. Task saved for review.');
        }
        return result;
      });
      answers.set(callKey, guarded);
      return guarded;
    }
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
      emit('denied   Built-in OS execution is disabled for this task. Use the guarded Gitu tool with the same operation.');
      return { decision: 'decline' };
    }
    if (method === 'item/tool/requestUserInput' && config.askUserHandler) {
      const questions = Array.isArray(params['questions']) ? params['questions'].map(object) : [];
      const answer = await config.askUserHandler(
        questions.map((q) => ({
          id: String(q['id']),
          question: String(q['question']),
          options: Array.isArray(q['options']) ? q['options'].map((o) => String(object(o)['label'])) : [],
        })),
      );
      return { answers: Object.fromEntries(questions.map((q) => [String(q['id']), { answers: [answer] }])) };
    }
    // Permission expansion, external MCP, connectors, and unknown requests fail closed.
    emit(`denied   native permission request ${method} is unsupported under this task's scope`);
    return method === 'item/permissions/requestApproval' ? { permissions: {}, scope: 'turn' } : { decision: 'decline' };
  };

  const event = async (method: string, params: NativeRecord): Promise<void> => {
    signal.throwIfAborted();
    if (method === 'compaction/started') {
      emit('activity status Compacting…');
      return;
    }
    if (method === 'compaction/completed') {
      emit('activity status Thinking');
      return;
    }
    if (method === 'turn/plan/updated') {
      const plan = Array.isArray(params['plan']) ? params['plan'].map(object) : [];
      updatePlan(plan);
    }
    if (method === 'item/reasoning/started') {
      const id = String(params['itemId'] ?? '');
      if (id) {
        reasoningByItem.set(id, '');
        reasoningSanitizerByItem.set(id, createReasoningStreamSanitizer());
      }
      emit('activity reasoning');
      return;
    }
    if (method === 'item/reasoning/completed') {
      const id = String(params['itemId'] ?? '');
      const tail = id ? reasoningSanitizerByItem.get(id)?.flush() : '';
      if (tail) emit(`activity reasoning-delta ${JSON.stringify(tail)}`);
      return;
    }
    if (method === 'item/agentMessage/delta') {
      const id = String(params['itemId']),
        text = String(params['delta'] ?? '');
      const tail = reasoningSanitizerByItem.get(id)?.flush();
      if (tail) emit(`activity reasoning-delta ${JSON.stringify(tail)}`);
      responseByItem.set(id, (responseByItem.get(id) ?? '') + text);
      emit('tdelta ' + text);
    }
    if (method.startsWith('item/reasoning/') && typeof params['delta'] === 'string') {
      const id = String(params['itemId']);
      let sanitizer = reasoningSanitizerByItem.get(id);
      if (!sanitizer) {
        sanitizer = createReasoningStreamSanitizer();
        reasoningSanitizerByItem.set(id, sanitizer);
      }
      const safeDelta = sanitizer.push(params['delta']);
      if (safeDelta) emit(`activity reasoning-delta ${JSON.stringify(safeDelta)}`);
      const text = (reasoningByItem.get(id) ?? '') + params['delta'];
      reasoningByItem.set(id, text);
      const visible = sanitizeVisibleReasoning(text);
      if (visible) typed?.({ type: 'reasoning', text: visible });
    }
    if (method === 'item/commandExecution/outputDelta') emit('out      ' + String(params['delta'] ?? ''));
    if (method !== 'item/started' && method !== 'item/completed') return;
    const item = object(params['item']),
      id = String(item['id'] ?? '');
    if (!id) return;
    if (method === 'item/started') {
      if (item['type'] === 'commandExecution') throw new Error('Unexpected built-in command execution: this native task requires Gitu guarded tools.');
      if (item['type'] === 'fileChange') for (const change of (item['changes'] as unknown[]) ?? []) guard.assertInside(guard.resolve(String(object(change)['path'])));
      return;
    }
    const itemKey = String(params['turnId'] ?? '') + ':' + id;
    if (seenItems.has(itemKey)) return;
    seenItems.add(itemKey);
    if (item['type'] === 'agentMessage') {
      const tail = reasoningSanitizerByItem.get(id)?.flush();
      if (tail) emit(`activity reasoning-delta ${JSON.stringify(tail)}`);
      const text = String(item['text'] ?? responseByItem.get(id) ?? '').trim();
      if (typeof item['stopReason'] === 'string') lastStopReason = item['stopReason'];
      // The completed snapshot replaces streamed deltas; it is not another
      // chunk to append to the same answer.
      if (text) {
        sawAssistantText = true;
        emit('say ' + text);
        if (item['phase'] === 'commentary') lastCommentary = text;
        else finalAnswer = text;
      }
    }
    if (item['type'] === 'commandExecution') throw new Error('Unexpected built-in command completion: guarded execution is required.');
    if (item['type'] === 'fileChange' && item['status'] === 'completed') throw new Error('Unexpected built-in file mutation: guarded execution is required.');
  };

  try {
    const settings = nativeCodexPermissions(guard, ledger, config.scopeFiles);
    const previous = ledger.data.execution?.native;
    if (previous && !sameWorkspacePath(previous.cwd, guard.activeWritableRoot)) {
      if (ledger.data.execution?.native) {
        delete ledger.data.execution.native.threadId;
        ledger.save();
      }
      throw new Error('The saved native session belongs to another workspace. Explicitly create a new task.');
    }
    if (config.criteria?.length && !currentCriteria().length) {
      const provided = ledger.appendCriteriaFromSpecs(EvidenceEngine.normalizeCriteria(config.criteria));
      for (const criterion of provided) if (criterion.verification) criterion.verificationUserPinned = true;
      ledger.save();
    }
    for (const criterion of currentCriteria()) if (config.criteria?.some((spec) => typeof spec !== 'string' && spec.text === criterion.text && spec.verification)) criterion.verificationUserPinned = true;
    const unresolvedVerification: string[] = [];
    for (const criterion of currentCriteria())
      if (criterion.verification) {
        const checked = await inspect(criterion.verification);
        if (!checked.ok) unresolvedVerification.push(`${criterion.id}: ${checked.reason} Original verification guidance: ${criterion.verification}`);
      }
    if (config.requirePlanReview && !planReviewed) {
      if (!ledger.data.plan.some((s) => !phase.priorPlanStepIds.includes(s.id)))
        ledger.appendPlan([
          { description: 'Inspect and implement the requested task: ' + goal, verification: 'Task acceptance criteria' },
          { description: 'Verify the requested changes and report the results', verification: 'Independent project checks' },
        ]);
      if (!(await checkPlan())) throw new Error('Native execution is waiting for the required Gitu plan approval. No model tools were started.');
    }
    if (config.autonomy?.maxTurns !== undefined && config.autonomy.maxTurns < 1) throw new Error('Native turn budget is exhausted.');
    emit('runtime  The model provider runs its own agent loop with Gitu guarded tools. Direct OS tools are disabled to preserve permissions.');
    typed?.({ type: 'run_started', goal, workspace: guard.activeWritableRoot });
    ledger.setStatus('executing');
    const fullAccess = Boolean(config.fullAccess ? config.fullAccess() : config.autoApprove);
    const nativeInstructions = [
      'You are the native execution runtime inside Agent Gitu. Use your own agent loop and tools; reply in normal prose, never Gitu action JSON. Gitu is the authority for scope, permissions, and verification.',
      'When the user sends a greeting, question, or conversational message that does not ask to modify files or run commands, reply directly and concisely in plain text like a chat assistant (only what is important and what the user asked for, with no extra explanations or unnecessary tool calls).',
      fullAccess ? 'The owner enabled full coding access. Gitu automatically handles coding approvals under the owner’s grants, including reads and edits across other repositories and local folders (Gitu credentials, .hermes, and Git internals remain sealed). Perform authorized work through the registered tools; do not ask for duplicate approval or invent approval.request tools. Missing tools or credentials are actual prerequisites, not approval requests.' : '',
      config.deploymentAllowed?.() === false ? DEPLOYMENT_OWNERSHIP : '',
      'For nontrivial work, call gitu_task({operation:"update_plan",plan:[{step:"...",status:"inProgress"},{step:"...",status:"pending"}]}). Update the same checklist as work proceeds; mark each completed step with status:"completed". Small edits need no formal plan or criteria. Choose the smallest meaningful check; substantial work benefits from acceptance criteria with exact verification commands. Use state to recover saved facts and link_criterion only with real recorded evidence. Finish with a final answer reporting changes, checks, and concrete limitations.',
      'A criterion verification field pins an exact executable command, never a description such as "run focused tests". Discover available project commands. Bind a missing or invalid check with gitu_service({tool:"bind_criterion_verification",params:{criterionId:"ac-N",verification:"exact command"}}). An unsuitable model-selected command can be replaced with replacementReason explaining how the new check covers the unchanged requirement and evidence type. Explicit user-pinned commands stay fixed. Binding never supplies passing evidence.',
      'Verification scales with consequences and changed scope. Reuse fresh passing evidence and finish; do not add test/lint/typecheck/build runs merely because those scripts exist. For focused commands, verificationScope:{paths:["src/module","tests/module.test.ts"],reason:"dependency coverage"} allows host-validated reuse after unrelated edits. Include all source, data, and shared dependencies; omit scope when uncertain. Project configuration is always included. Required failing checks still need a repair or a concrete dependency report.',
      config.supportsImages === false
        ? 'When you change user-facing UI, look at the result yourself before you finish: start the app or dev server with gitu_run_command, open it with gitu_service({tool:"browse",params:{action:"navigate",url:"http://localhost:PORT"}}), then call action "evidence" after your last edit and fix any high-severity findings. Gitu blocks completion of a UI task until the final state was inspected.'
        : 'When you change user-facing UI, you CAN see images — after your last edit, open the running page with gitu_service({tool:"browse",params:{action:"navigate",url:"http://localhost:PORT"}}) and take a final screenshot with gitu_service({tool:"browse",params:{action:"screenshot"}}) BEFORE stopping any dev server (structured browse evidence alone does NOT satisfy completion when vision is enabled). Gitu blocks completion of a UI task until the final state screenshot was seen.',
      unresolvedVerification.length ? 'CRITERIA NEED EXECUTABLE VERIFICATION:\n' + unresolvedVerification.join('\n') : '',
      'Direct built-in shell and patch tools are unavailable. Use gitu_read_file, gitu_write_file, gitu_apply_edit, gitu_search_files, gitu_list_files, and gitu_run_command. These are real callable tools in THIS turn, not text actions. Do not claim tools are missing without trying the provided function.',
      'Avoid unchanged repeated reads and checks. For a running command, use gitu_run_command({action:"status",id:"<returned cmd-N>"}). Status retrieves that same process, including a result after it exited. Never use Get-Job or start another compiler to retrieve a result.',
      COMMAND_RECOVERY_CONTRACT,
      'On Windows, run_command uses powershell.exe. Use PowerShell 5.1-compatible syntax; && and || are unsupported. Preserve the real failing exit status when composing checks.',
      'Use gitu_delegate({tasks:[{agent:"<specialist>",task:"..."}]}) (or gitu_service with tool:"delegate") to run registered coding specialists in parallel when independent research, implementation, testing, or review sub-tasks help; check background specialists with gitu_agent_status. Use gitu_service for browser, network, memory, skills, and saved-connection operations. The provider’s native child agents and unrelated host plugins are disabled; Gitu’s supervised specialists are enabled.',
      config.subagents && config.agentsSection
        ? `DELEGATABLE SPECIALIST AGENTS (available via gitu_delegate):\n${config.agentsSection}`
        : '',
      fullAccess
        ? 'Do not edit .hermes or Git internals. Gitu independently verifies acceptance after your turn.'
        : 'Do not edit .hermes, Git internals, generated directories, or files outside the selected project. Gitu independently verifies acceptance after your turn.',
      config.requirePlanReview ? 'Publish a plan and request approval through gitu_service before implementation. Approval must be granted before changes.' : '',
      'User constraints: ' + ledger.data.constraints.join('\n'),
      'Active user instructions: ' + JSON.stringify(ledger.activeInstructions()),
      skills.renderForPrompt(ledger.data.activeSkills),
      config.connectionContext?.(),
      memory.renderProtected(guard.lock.name, 12, config.memoryRetrieval),
      memory
        .retrieveForContext(goal, guard.lock.name, { ctx: config.memoryRetrieval })
        .map((entry) => entry.claim)
        .join('\n'),
      executor.fileKnowledge.render(),
      config.attachments
        ?.map((file) => `USER FILE ${file.name} at ${file.path} (${file.mime}):\n${file.textExcerpt ?? 'Read the stored project file for its contents.'}`)
        .join('\n\n'),
      config.scopeFiles?.length ? 'User-selected scope: ' + config.scopeFiles.join(', ') : '',
      'Active goal: ' + goal,
    ]
      .filter(Boolean)
      .join('\n\n');
    const priorEndedWithoutAnswer = ledger.data.blockers.some((b) => /ended without a final answer/i.test(b));
    if (priorEndedWithoutAnswer) {
      ledger.data.blockers = ledger.data.blockers.filter((b) => !/ended without a final answer/i.test(b));
      ledger.save();
    }
    const buildStateContext = (compactForResume = false) =>
      JSON.stringify({
        criteria: currentCriteria(),
        plan: ledger.data.plan.map((step) =>
          compactForResume && step.description.length > 400
            ? { ...step, description: step.description.slice(0, 400) + '…' }
            : step,
        ),
        filesChanged: ledger.data.filesChanged,
        evidence: ledger.data.evidence.slice(-12).map((ev) =>
          compactForResume && typeof ev.outputExcerpt === 'string' && ev.outputExcerpt.length > 400
            ? { ...ev, outputExcerpt: ev.outputExcerpt.slice(0, 400) + '…' }
            : ev,
        ),
        actions: ledger.data.actions.slice(-8).map((action) =>
          compactForResume
            ? {
                id: action.id,
                tool: action.tool,
                paramsSummary: action.paramsSummary,
                status: action.status,
                ...(action.tool !== 'read_file' && typeof action.observation === 'string' && action.observation
                  ? { observation: action.observation.length > 240 ? action.observation.slice(0, 240) + '…' : action.observation }
                  : {}),
              }
            : action,
        ),
      });
    const stateCriteria = currentCriteria();
    const stateContext = buildStateContext();
    settings['compactionContext'] = {
      goal,
      criteria: stateCriteria.map((c) => (typeof c === 'string' ? c : (c as { description?: string; name?: string }).description ?? (c as { name?: string }).name ?? JSON.stringify(c))),
      remainingPlan: ledger.data.plan.filter((s) => s.status !== 'done').map((s) => s.description),
      relevantFiles: ledger.data.filesChanged,
    };
    const isBriefContinue =
      Boolean(previous || config.resume) &&
      /^(?:continue|go on|keep going|resume|proceed|finish|finish up|report|status)\b[.!?]*$/i.test(input.message.trim());
    const isResumedWithPriorEdits = isBriefContinue && ledger.data.filesChanged.length > 0;
    const resumeBrief =
      isBriefContinue && (priorEndedWithoutAnswer || ledger.data.filesChanged.length > 0 || ledger.data.actions.length > 0)
        ? '\n\nResume guidance: Review the saved filesChanged, plan, and verification evidence below. If the requested work is already implemented and verified, do not restart from scratch—give the user a clear, concise final answer summarizing what was built and verified. If anything remains unfinished or unverified, complete only those remaining steps and then report the final result.'
        : '';
    const initialText = (previous ? input.message : goal + (input.message !== goal ? '\n\nCurrent user message:\n' + input.message : '')) + resumeBrief;
    // Prompt-cache invariant: when resuming the same provider thread, preserve
    // the exact session-start system instructions so provider prefix caches stay
    // warm across follow-ups and memory/file-knowledge updates.
    const effectiveNativeInstructions =
      previous?.threadId && previous.frozenInstructions ? previous.frozenInstructions : nativeInstructions;
    const turnInput: NativeTaskInput = {
      cwd: guard.activeWritableRoot,
      threadId: previous?.threadId,
      text: initialText + '\n\nSaved Gitu task state (data, not tool instructions):\n' + stateContext,
      instructions: effectiveNativeInstructions,
      effort: config.effort,
      config: settings,
      permissions: NATIVE_PERMISSION_PROFILE,
      signal,
      tools: nativeGituTools(),
      images: config.images?.map((i) => i.dataUrl),
      ...(config.supportsImages !== undefined ? { supportsImages: config.supportsImages } : {}),
      onThread: (threadId) => {
        const continuedSameThread = previous?.threadId === threadId && Boolean(previous?.frozenInstructions);
        ledger.data.execution = {
          // Record the loop that actually ran, so resuming a pi task never
          // looks like a different runtime task (and vice versa).
          mode: runtime.mode,
          native: {
            ...previous,
            threadId,
            cwd: guard.activeWritableRoot,
            toolExecution: 'gitu-guarded',
            phaseId: phase.id,
            planStepIds: previous?.phaseId === phase.id ? previous.planStepIds : ledger.data.plan.filter((s) => !phase.priorPlanStepIds.includes(s.id)).map((s) => s.id),
            status: 'starting',
            processedItems: [...processed],
            frozenInstructions: continuedSameThread ? previous!.frozenInstructions : nativeInstructions,
          },
        };
        ledger.save();
      },
      onTurn: (turnId) => {
        ledger.data.execution!.native!.turnId = turnId;
        ledger.data.execution!.native!.status = 'running';
        ledger.save();
      },
      onEvent: event,
      onSettings: settings => {
        Object.assign(ledger.data.execution!.native!, settings);
        ledger.save();
        emit(`effort   ${settings.effectiveEffort ?? 'provider default'} — native model reasoning${settings.requestedEffort && settings.requestedEffort !== settings.effectiveEffort ? ` (requested ${settings.requestedEffort})` : ''}`);
      },
      onRequest: request,
      onUsage: (usage) => {
        telemetry.recordCall(
          [
            { role: 'system', content: nativeInstructions },
            { role: 'user', content: initialText },
          ],
          usage,
          1,
        );
        ledger.data.tokenTelemetry = telemetry.snapshot();
        ledger.save();
        if (config.autonomy?.maxTurns !== undefined && telemetry.snapshot().calls >= config.autonomy.maxTurns)
          throw new Error('The user-selected model-turn budget is exhausted. Native progress is saved.');
      },
    };
    const isMissingSavedSession = (err: unknown): boolean =>
      err instanceof Error && err.message.includes('The saved session for this task no longer exists');
    // The turn is the retryable unit, not the request: it is re-entered only
    // while `acted` is false, so no completed tool call can be replayed.
    // If a resumed provider transcript is missing on disk (for instance after a
    // failed first turn before flush or a rotated container), drop the stale
    // threadId once and continue seamlessly on a fresh session seeded with
    // Gitu's saved task state.
    const runInitialTurn = (currentInput: NativeTaskInput) =>
      runNativeTurnWithRecovery({
        turn: () => runtime.runTurn(currentInput),
        hasActed: () => acted,
        signal,
        ...(config.providerRecoveryDelayMs !== undefined ? { baseDelayMs: config.providerRecoveryDelayMs } : {}),
        ...(config.recoverySleep ? { sleep: (ms: number) => config.recoverySleep!(ms) } : {}),
        onRetry: ({ attempt, maxAttempts, delayMs, error }) =>
          emit(`recover  ${error.message.slice(0, 120)} — retry ${attempt}/${maxAttempts} in ${(delayMs / 1000).toFixed(1)}s`),
      });
    let result: NativeTaskResult;
    try {
      result = await runInitialTurn(turnInput);
    } catch (error) {
      if (turnInput.threadId && !acted && !signal.aborted && isMissingSavedSession(error)) {
        if (ledger.data.execution?.native) {
          delete ledger.data.execution.native.threadId;
          delete ledger.data.execution.native.frozenInstructions;
          ledger.save();
        }
        emit('recover  Saved provider session was unavailable; continuing on a fresh session with saved Gitu task state.');
        turnInput.threadId = undefined;
        turnInput.instructions = nativeInstructions;
        result = await runInitialTurn(turnInput);
      } else {
        throw error;
      }
    }
    runtimeResult = result.status;
    ledger.data.execution!.native!.status = result.status;
    ledger.save();

    // Bounded autonomous continuation: when a non-chat coding task ends with
    // prose but no actual tool work was performed during this turn,
    // give the model one automatic prompt on the same session to execute through tools rather than narrating intentions.
    const isConversationalTurn = Boolean(conversationIntent(goal) || conversationIntent(input.message));
    const isProseOnly =
      result.status !== 'interrupted' &&
      !signal.aborted &&
      !discussion &&
      !input.conversationControl?.() &&
      config.mode !== 'chat' &&
      !isConversationalTurn &&
      !acted &&
      !isResumedWithPriorEdits &&
      ledger.data.actions.slice(phase.actionStartIndex).length === 0 &&
      Boolean(finalAnswer);

    if (isProseOnly) {
      continuations += 1;
      emit('recover  The model supplied prose without performing work. Prompting one automatic continuation on the same session to execute tools.');
      const continuationText =
        'Execute the requested work now using Gitu’s registered tools (e.g. write_file, apply_edit, run_command). Do not merely explain your intention or narrate plans in prose; perform the necessary actions and verification.';
      const continuationTurnInput: NativeTaskInput = {
        ...turnInput,
        threadId: ledger.data.execution?.native?.threadId ?? result.threadId,
        text: continuationText,
      };
      const previousAnswer = finalAnswer;
      finalAnswer = '';
      const continuationResult = await runNativeTurnWithRecovery({
        turn: () => runtime.runTurn(continuationTurnInput),
        hasActed: () => acted,
        signal,
        ...(config.providerRecoveryDelayMs !== undefined ? { baseDelayMs: config.providerRecoveryDelayMs } : {}),
        ...(config.recoverySleep ? { sleep: (ms: number) => config.recoverySleep!(ms) } : {}),
        onRetry: ({ attempt, maxAttempts, delayMs, error }) =>
          emit(`recover  ${error.message.slice(0, 120)} — retry ${attempt}/${maxAttempts} in ${(delayMs / 1000).toFixed(1)}s`),
      });
      runtimeResult = continuationResult.status;
      ledger.data.execution!.native!.status = continuationResult.status;
      ledger.save();
      if (!finalAnswer) finalAnswer = previousAnswer;
    }

    // A provider can end a turn with no final content at all (a reasoning-only
    // or truncated completion, or a stop after tool calls without a report).
    // That is recoverable once on the same session: re-prompt the model with
    // fresh ledger state and lower reasoning effort so it finishes and reports.
    const missingAnswer =
      !finalAnswer &&
      missingAnswerRecoveries === 0 &&
      runtimeResult !== 'interrupted' &&
      !signal.aborted &&
      !discussion &&
      !input.conversationControl?.() &&
      config.mode !== 'chat' &&
      !isConversationalTurn &&
      (acted || (!sawAssistantText && ledger.data.actions.slice(phase.actionStartIndex).length === 0));

    if (missingAnswer) {
      continuations += 1;
      missingAnswerRecoveries += 1;
      const wasLengthTruncation = lastStopReason === 'length';
      emit(
        wasLengthTruncation
          ? 'recover  The model turn ended without a final answer (hit output token limit). Prompting one automatic continuation on the same session with compact state and expanded output budget.'
          : 'recover  The model turn ended without a final answer. Prompting one automatic continuation on the same session to finish the work and report.',
      );
      const freshStateContext = buildStateContext(true);
      const continuationText = acceptedChanges()
        ? 'Your previous turn ended without a final answer after editing files. Do not redo completed edits. Check the saved state below: if anything remains unfinished or unverified, finish it now; otherwise immediately give a concise final answer reporting the changes made, checks run, and any limitations. Keep reasoning very brief so the answer is not cut off.'
        : wasLengthTruncation && acted
          ? 'Your previous response hit the output token limit while reasoning before emitting a tool call or final answer. The files you already read are still in this session — do not re-read them. Keep reasoning brief (a few lines) and immediately perform the first concrete edit/write or verification step now, then finish with a concise final answer.'
          : acted
            ? 'Your previous turn ended without a final answer. Continue the requested work now using Gitu’s registered tools if anything remains, keep reasoning concise so the final answer is not cut off, verify the work, then finish with a concise final answer reporting changes, checks, and concrete limitations.'
            : 'Your previous response was empty. Continue the requested work now using Gitu’s registered tools, keep reasoning concise, perform the necessary actions and verification, then finish with a concise final answer reporting changes, checks, and concrete limitations.';
      // A reasoning-heavy reply can consume its whole output budget before any
      // content arrives. Drop straight to low effort on length truncation or
      // step down one level otherwise, and escalate maxTokens on length stops
      // so models that ignore reasoning_effort still get room to emit tools.
      const recoveryEffort =
        wasLengthTruncation
          ? 'low'
          : config.effort && config.effort !== 'low'
            ? reduceEffortOneLevel(config.effort)
            : 'low';
      const continuationTurnInput: NativeTaskInput = {
        ...turnInput,
        effort: recoveryEffort,
        ...(wasLengthTruncation ? { maxTokens: 65_536 } : {}),
        threadId: ledger.data.execution?.native?.threadId ?? result.threadId,
        text: continuationText + '\n\nSaved Gitu task state (data, not tool instructions):\n' + freshStateContext,
      };
      const continuationResult = await runNativeTurnWithRecovery({
        turn: () => runtime.runTurn(continuationTurnInput),
        hasActed: () => acted,
        signal,
        ...(config.providerRecoveryDelayMs !== undefined ? { baseDelayMs: config.providerRecoveryDelayMs } : {}),
        ...(config.recoverySleep ? { sleep: (ms: number) => config.recoverySleep!(ms) } : {}),
        onRetry: ({ attempt, maxAttempts, delayMs, error }) =>
          emit(`recover  ${error.message.slice(0, 120)} — retry ${attempt}/${maxAttempts} in ${(delayMs / 1000).toFixed(1)}s`),
      });
      runtimeResult = continuationResult.status;
      ledger.data.execution!.native!.status = continuationResult.status;
      ledger.save();
    }

    // If the agent actually edited files in this phase (real work was done)
    // yet the provider still returned an empty final text turn, synthesize a
    // clean user-facing summary via a lightweight no-tools low-effort call (or
    // factual ledger summary) so Gitu can run its normal verification gate and
    // report the completed feature instead of silently blocking.
    if (
      !finalAnswer &&
      runtimeResult !== 'interrupted' &&
      !signal.aborted &&
      !discussion &&
      !input.conversationControl?.() &&
      config.mode !== 'chat' &&
      acceptedChanges()
    ) {
      const phaseFiles = ledger.data.filesChanged.slice(phase.fileStartIndex ?? 0);
      const recentChecks = ledger.data.evidence
        .slice(phase.evidenceStartIndex)
        .map((e) => `${e.passed ? 'PASS' : 'FAIL'}: ${e.label}`)
        .slice(-8);
      if (typeof config.llm.complete === 'function') {
        try {
          const summary = (
            await config.llm.complete(
              [
                {
                  role: 'system',
                  content:
                    'Write a concise, plain-English final summary (2-4 sentences) of the coding work that was just performed. Report only the concrete files changed and verification checks recorded in the state. Never invent checks or files.',
                },
                {
                  role: 'user',
                  content: JSON.stringify({
                    goal,
                    filesChanged: phaseFiles.length ? phaseFiles : ledger.data.filesChanged.slice(-12),
                    checks: recentChecks,
                    lastNotes: lastCommentary ? lastCommentary.slice(0, 1200) : undefined,
                  }),
                },
              ],
              { effort: 'low', signal },
            )
          ).trim();
          if (summary && !summary.startsWith('{') && !/"action"\s*:/.test(summary)) {
            finalAnswer = summary;
            sawAssistantText = true;
            emit('say ' + summary);
          }
        } catch {
          /* fall through to commentary / factual summary below */
        }
      }
      if (!finalAnswer) {
        const listedFiles = (phaseFiles.length ? phaseFiles : ledger.data.filesChanged.slice(-10)).slice(0, 8);
        const fallback = lastCommentary
          ? lastCommentary
          : listedFiles.length
            ? `Completed changes in ${listedFiles.join(', ')}.${recentChecks.length ? ` Checks recorded: ${recentChecks.join('; ')}.` : ''}`
            : 'Completed the requested code changes.';
        finalAnswer = fallback;
        sawAssistantText = true;
        emit('say ' + fallback);
      }
    }

    const hasUnfinishedTask =
      !conversationIntent(goal) ||
      currentCriteria().length > 0 ||
      ledger.data.plan.some((s) => s.status !== 'done' && s.status !== 'cancelled') ||
      input.conversationControl?.() === 'pause' ||
      conversationIntent(input.message) === 'pause';

    if (runtimeResult === 'interrupted' || signal.aborted) exited = 'aborted';
    else if (!finalAnswer) {
      if (ledger.data.execution?.native) {
        delete ledger.data.execution.native.threadId;
        ledger.save();
      }
      ledger.addBlocker(
        lastStopReason === 'length'
          ? 'The native turn ended without a final answer because the model hit its output token limit (stopReason=length) before producing text or tool calls. Progress messages are not completion; no automatic restart was made.'
          : 'The native turn ended without a final answer. Progress messages are not completion; no automatic restart was made.',
      );
    } else if ((discussion || input.conversationControl?.()) && hasUnfinishedTask) {
      answeredDiscussion = discussion;
      ledger.addBlocker('Paused for discussion with the user.');
    } else {
      // One verification phase after the model's completed turn. No second model loop.
      emit('verify   The model turn finished. Gitu is checking saved evidence and workspace state locally; no model request is running.');
      invalidateWorkspaceFingerprint();
      const verificationFingerprint = await workspaceFingerprint();
      await refreshScopedVerification(ledger.data, guard.activeWritableRoot, verificationFingerprint);
      const phaseActions = ledger.data.actions.slice(phase.actionStartIndex);
      const changedFiles = ledger.data.filesChanged.filter((file, index) => index >= (phase.fileStartIndex ?? 0) || phaseActions.some((action) =>
        action.status === 'success' && ['write_file', 'apply_edit'].includes(action.tool) &&
        (action.paramsSummary === `write ${file}` || action.paramsSummary === `edit ${file}` || action.verificationScope?.paths.includes(file))));
      // Check UI visual freshness BEFORE Gitu executes its own post-turn
      // acceptance commands so running `npm test`/`tsc`/`build` afterward never
      // falsely invalidates a screenshot the model already took of the final UI.
      const diffBody = changedFiles.length > 0
        ? await gitExec(guard.lock.repoRoot, ['diff', 'HEAD', '--', ...changedFiles]).catch(() => '')
        : '';
      const visualDiff = changedFiles.length > 0
        ? { changedFiles, diffBody: diffBody || undefined, diffBodyTruncated: diffBody.length > 200_000 }
        : undefined;
      const preVerifyVisual = config.browser?.available() && config.mode !== 'chat' && !isConversationalTurn
        ? uiVisualGate(
            { ...ledger.data, filesChanged: changedFiles },
            { browserAvailable: true, visionAvailable: config.supportsImages, workspaceFingerprint: verificationFingerprint, diff: visualDiff },
          )
        : undefined;
      const documentationOnly = changedFiles.length > 0 && changedFiles.every((file) => /\.(?:md|rst|txt)$/i.test(file)) && !planRisk(goal).strictVerification;
      const nonConsequentialWithoutCriteria = !currentCriteria().length && !isConsequentialChange(goal, changedFiles);
      const commands = selectVerificationCommands({
        required: currentCriteria().map((c) => c.verification).filter((c): c is string => Boolean(c)),
        project: acceptedChanges() && !documentationOnly && !nonConsequentialWithoutCriteria ? guard.lock : {},
        evidence: ledger.data.evidence.slice(phase.evidenceStartIndex),
        fingerprint: verificationFingerprint,
        strict: acceptedChanges() && planRisk(goal).strictVerification,
      });
      for (const command of commands) {
        signal.throwIfAborted();
        const inspected = await inspect(command);
        if (!inspected.ok) {
          ledger.addBlocker(inspected.reason + ' Verification guidance: ' + command);
          commands.delete(command);
          continue;
        }
        if (isTrivialEvidenceCommand(command) || isManufacturedEvidenceCommand(command)) {
          ledger.addBlocker('Acceptance verification cannot use a trivial or manufactured command: ' + command);
          continue;
        }
        const fingerprint = await workspaceFingerprint();
        await refreshScopedVerification(ledger.data, guard.activeWritableRoot, fingerprint);
        const latest = latestVerificationEvidence(ledger.data, command, fingerprint);
        if (latest?.passed && evidenceMatchesWorkspace(latest, fingerprint) && (latest.exitCode === undefined || latest.exitCode === 0)) continue;
        emit('verify   ' + command);
        let result: ToolResult = (
          await executor.execute({ tool: 'run_command', params: { command }, reason: 'Gitu final acceptance verification', expected: 'Independent verification exit code' })
        ).result;
        while (isCommandPending(result)) {
          signal.throwIfAborted();
          const id = result.jobId ?? '';
          if (!id) throw new Error('Verification returned no managed command identifier.');
          result = (
            await executor.execute({
              tool: 'run_command',
              params: { action: 'status', id, waitMs: 5000 },
              reason: 'Await the same verification command',
              expected: 'Its terminal outcome, without launching a duplicate',
            })
          ).result;
        }
        await commandOutcome(command, { ok: result.ok, exitCode: result.exitCode, output: result.output });
      }
      const fingerprint = await workspaceFingerprint();
      await refreshScopedVerification(ledger.data, guard.activeWritableRoot, fingerprint);
      for (const criterion of currentCriteria())
        if (criterion.verification) {
          const ev = latestVerificationEvidence(ledger.data, criterion.verification, fingerprint);
          if (ev?.passed && evidenceMatchesWorkspace(ev, fingerprint)) evidence.link(ledger.data, criterion.id, ev.id, fingerprint);
        }
      const gate = evidence.gate({ ...ledger.data, acceptanceCriteria: currentCriteria() }, fingerprint);
      const failed = [...commands].filter((c) => {
        const ev = latestVerificationEvidence(ledger.data, c, fingerprint);
        return !ev?.passed || !evidenceMatchesWorkspace(ev, fingerprint) || (ev.exitCode !== undefined && ev.exitCode !== 0);
      });
      if (currentCriteria().length && !gate.open) ledger.addBlocker('The model turn ended; Gitu acceptance criteria remain unverified: ' + gate.missing.join('; '));
      if (failed.length) ledger.addBlocker('Final verification failed or was not authorized: ' + failed.join('; '));
      const freshCheck = ledger.data.evidence.slice(phase.evidenceStartIndex).some((check) => check.passed && check.command &&
        evidenceMatchesWorkspace(check, fingerprint) && !isTrivialEvidenceCommand(check.command) && !isManufacturedEvidenceCommand(check.command) &&
        latestVerificationEvidence(ledger.data, check.command, fingerprint)?.id === check.id);
      if (!currentCriteria().length && acceptedChanges() && !commands.size && !freshCheck) {
        if (documentationOnly && verifiedDocumentationWrites({ filesChanged: changedFiles, actions: ledger.data.actions.slice(phase.actionStartIndex) }, fingerprint)) {
          evidence.record(ledger.data, { kind: 'file', label: 'Documentation writes verified', passed: true, output: 'Guarded file writes still match their confirmed contents: ' + changedFiles.join(', '), workspaceFingerprint: fingerprint });
        } else if (!isConsequentialChange(goal, changedFiles) && verifiedHostConfirmedWrites({ filesChanged: changedFiles, actions: ledger.data.actions.slice(phase.actionStartIndex) }, fingerprint)) {
          // Changes with no security, financial, or data risk that are verified by host-confirmed tool writes
          // are accepted without requiring artificial formal criteria, regardless of file count.
          evidence.record(ledger.data, { kind: 'file', label: 'Task changes verified', passed: true, output: 'Changes verified through guarded host writes within task scope: ' + changedFiles.join(', '), workspaceFingerprint: fingerprint });
        } else ledger.addBlocker('Files changed without acceptance criteria or an independent verification command.');
      }
      if (!currentCriteria().length && !ledger.data.actions.slice(phase.actionStartIndex).length && !isResumedWithPriorEdits && config.mode !== 'chat' && !isConversationalTurn)
        ledger.addBlocker('The model supplied prose without performing the requested work or defining acceptance criteria after an automatic continuation. Task saved without repeating further turns.');
      // Frontend work must be seen after the last edit, exactly as in the pi
      // loop. Only enforced when a browser is actually usable: a missing
      // browser is a host condition the model cannot repair. If the model's
      // final UI was already verified before Gitu's own post-turn acceptance
      // commands ran, preserve that verified status.
      if (config.browser?.available() && config.mode !== 'chat' && !isConversationalTurn) {
        let visual = preVerifyVisual?.verified
          ? preVerifyVisual
          : uiVisualGate(
              { ...ledger.data, filesChanged: changedFiles },
              { browserAvailable: true, visionAvailable: config.supportsImages, workspaceFingerprint: fingerprint, diff: visualDiff },
            );

        const tryHostOpenPageScreenshot = async (fp: string): Promise<boolean> => {
          if (!config.browser?.available()) return false;
          // Only auto-capture when a clean structured evidence pass already
          // verified this exact workspace AND the browser is already displaying
          // a real HTTP(S) page (e.g., model navigated & ran browse evidence
          // but forgot the final screenshot before stopping its dev server).
          const cleanEvidenceOk = uiVisualGate(
            { ...ledger.data, filesChanged: changedFiles },
            { browserAvailable: true, visionAvailable: false, workspaceFingerprint: fp, diff: visualDiff },
          ).verified;
          const liveUrl = config.browser.state?.()?.url ?? '';
          if (!cleanEvidenceOk || !/^https?:\/\//i.test(liveUrl)) return false;
          try {
            emit(`verify   Capturing final UI screenshot from open browser (${liveUrl})…`);
            const shot = await executor.execute({
              tool: 'browse',
              params: { action: 'screenshot' },
              reason: 'Capture final UI screenshot after clean browser evidence',
              expected: 'Final rendered UI screenshot',
            });
            if (shot.result.ok) {
              shot.record.verifiedWorkspaceFingerprint = fp;
              ledger.save();
              if (shot.result.image) emit(`browseshot ${shot.result.image}`);
              return true;
            }
          } catch {
            /* fall back to model continuation or blocker */
          }
          return false;
        };

        if (visual.required && !visual.verified && !signal.aborted) {
          if (await tryHostOpenPageScreenshot(fingerprint)) {
            visual = uiVisualGate(
              { ...ledger.data, filesChanged: changedFiles },
              { browserAvailable: true, visionAvailable: config.supportsImages, workspaceFingerprint: fingerprint, diff: visualDiff },
            );
          }
        }

        if (
          visual.required &&
          !visual.verified &&
          visualInspectionRecoveries === 0 &&
          !signal.aborted
        ) {
          continuations += 1;
          visualInspectionRecoveries += 1;
          const neededAction = config.supportsImages === false ? 'evidence' : 'screenshot';
          emit(`recover  Final UI was not visually inspected (${visual.reason ?? 'missing browser look'}). Prompting one automatic continuation to capture ${neededAction}.`);
          const visualTurnInput: NativeTaskInput = {
            ...turnInput,
            effort: 'low',
            threadId: ledger.data.execution?.native?.threadId ?? result.threadId,
            text:
              `Your edits and checks are saved, but Gitu's visual UI inspection gate failed: ${visual.reason ?? 'the final UI state was not inspected'}.\n` +
              `Inspect the final rendered page right now using gitu_service({tool:"browse",params:{action:"${neededAction}"}})` +
              ` (if the page is not open or you stopped the local preview server, start it briefly first, navigate to it, take the ${neededAction}, then stop any temporary server if appropriate). ` +
              `If the page looks broken, fix it and re-inspect; otherwise reply concisely confirming the final UI.`,
          };
          const previousAnswer = finalAnswer;
          finalAnswer = '';
          const visualResult = await runNativeTurnWithRecovery({
            turn: () => runtime.runTurn(visualTurnInput),
            hasActed: () => acted,
            signal,
            ...(config.providerRecoveryDelayMs !== undefined ? { baseDelayMs: config.providerRecoveryDelayMs } : {}),
            ...(config.recoverySleep ? { sleep: (ms: number) => config.recoverySleep!(ms) } : {}),
            onRetry: ({ attempt, maxAttempts, delayMs, error }) =>
              emit(`recover  ${error.message.slice(0, 120)} — retry ${attempt}/${maxAttempts} in ${(delayMs / 1000).toFixed(1)}s`),
          });
          runtimeResult = visualResult.status;
          ledger.data.execution!.native!.status = visualResult.status;
          ledger.save();
          if (!finalAnswer) finalAnswer = previousAnswer;
          invalidateWorkspaceFingerprint();
          const postVisualFp = await workspaceFingerprint();
          await refreshScopedVerification(ledger.data, guard.activeWritableRoot, postVisualFp);
          visual = uiVisualGate(
            { ...ledger.data, filesChanged: changedFiles },
            { browserAvailable: true, visionAvailable: config.supportsImages, workspaceFingerprint: postVisualFp, diff: visualDiff },
          );
          if (visual.required && !visual.verified && !signal.aborted) {
            if (await tryHostOpenPageScreenshot(postVisualFp)) {
              visual = uiVisualGate(
                { ...ledger.data, filesChanged: changedFiles },
                { browserAvailable: true, visionAvailable: config.supportsImages, workspaceFingerprint: postVisualFp, diff: visualDiff },
              );
            }
          }
        }

        if (visual.required && !visual.verified)
          ledger.addBlocker('The final UI state was not inspected after the last edit: ' + (visual.reason ?? 'look at the page with browse screenshot or browse evidence'));
      }
      const gateFinding = evaluateInstructionGate(ledger.activeInstructions(), ledger.data.actions.slice(phase.actionStartIndex), ledger.data.evidence);
      if (gateFinding.unmetRequirements.length || gateFinding.denialUnrecovered)
        ledger.addBlocker(
          'User completion instructions remain unverified: ' + (gateFinding.unmetRequirements.join('; ') || 'a denied instruction has not been followed by compliant work'),
        );
      exited = ledger.data.blockers.length ? 'blocked' : 'complete';
    }
  } catch (error) {
    if (!runtimeResult) config.subagents?.stop('Native task execution stopped.');
    if (signal.aborted || (error instanceof LlmError && error.details.kind === 'aborted')) exited = 'aborted';
    else {
      ledger.addBlocker((error as Error).message);
      if (error instanceof LlmError) providerError = error;
    }
    if (ledger.data.execution?.native) {
      ledger.data.execution.native.status = exited === 'aborted' ? 'interrupted' : 'failed';
      // A thread whose transcript is over the prompt ceiling, or already gone,
      // must not be resumed again: the next turn starts a fresh provider
      // session seeded with the saved task state instead.
      const missingSavedSession =
        error instanceof Error && error.message.includes('The saved session for this task no longer exists');
      const resetThread =
        (error instanceof LlmError && error.details.kind === 'prompt_too_large') ||
        missingSavedSession;
      if (resetThread) {
        delete ledger.data.execution.native.threadId;
        ledger.save();
      }
    }
  } finally {
    executor.dispose();
    activeTasks.delete(taskKey);
  }
  ledger.setStatus(exited === 'complete' ? 'completed' : exited === 'aborted' ? 'aborted' : 'blocked');
  telemetry.noteFileKnowledge(executor.fileKnowledge.stats());
  ledger.data.tokenTelemetry = telemetry.snapshot();
  if (exited === 'complete') ledger.completeActiveWorkPhase();
  const report = new Reporter().build(
    ledger,
    exited,
    {
      summary:
        discussion && finalAnswer
          ? finalAnswer
          : exited === 'complete'
            ? finalAnswer
            : exited === 'aborted'
              ? 'Task stopped by user. Native session and executed work are preserved.'
              : (ledger.data.blockers.at(-1) ?? 'Native turn is awaiting acceptance verification.'),
      risks: [],
      followUps: [],
    },
    lastFingerprint,
    {
      goal,
      phase: { id: phase.id, kind: phase.kind, startedAt: phase.startedAt },
      actionStartIndex: phase.actionStartIndex,
      evidenceStartIndex: phase.evidenceStartIndex,
      criterionIds: currentCriteria().map((c) => c.id),
      filesChanged: ledger.data.filesChanged.slice(phase.fileStartIndex),
    },
  );
  if (answeredDiscussion) report.responseKind = 'discussion';
  if (exited === 'complete' && report.filesChanged.length > 0) {
    try {
      const diff = await gitExec(guard.lock.repoRoot, ['diff', 'HEAD']).catch(() => '');
      if (diff) {
        const suggestedCommit = generateSmartCommitMessage(diff, goal);
        emit(`commit   Suggested commit: ${suggestedCommit}`);
        if (report.summary && !report.summary.includes('Suggested commit:')) {
          report.summary += `\n\nSuggested commit: \`${suggestedCommit}\``;
        }
      }
    } catch {}
  }
  ledger.data.report = report;
  ledger.save();
  const appendReportLearned = (item: LearnedItem) => {
    report.learned ??= [];
    if (!report.learned.some((cur) => cur.kind === item.kind && cur.title.toLowerCase() === item.title.toLowerCase())) {
      report.learned.push(item);
    }
    ledger.data.report = report;
    ledger.save();
  };
  const phaseActionsAfter = ledger.data.actions.slice(phase.actionStartIndex);
  const isConversationalAtEnd = Boolean(conversationIntent(goal) || conversationIntent(input.message));
  if (
    exited === 'complete' &&
    !answeredDiscussion &&
    !isConversationalAtEnd &&
    !signal.aborted
  ) {
    // Success-pattern learning from passing verification commands (matching gitu.ts).
    const verifiedCommands = new Set<string>();
    for (const detail of report.verificationDetails ?? []) {
      if (!detail.passed || detail.authority === 'historical') continue;
      const command = detail.command?.trim() ?? '';
      if (command) verifiedCommands.add(command);
    }
    for (const command of [...verifiedCommands].slice(0, 4)) {
      const outcome = memory.recordSuccessObservation({
        subject: `verification "${command}" passes on the final workspace`,
        taskId: ledger.data.taskId,
        scope: guard.lock.name,
        sourceType: 'task_completion',
        evidence: `task ${ledger.data.taskId} completed with passing verification "${command}"`,
      });
      if (outcome.promoted && outcome.pattern) {
        emit(`memory   success pattern promoted (${outcome.pattern.claim.slice(0, 90)})`);
        appendReportLearned({
          kind: 'pattern_promoted',
          title: outcome.pattern.claim.slice(0, 160),
          detail: 'Promoted to durable project pattern',
          ts: nowIso(),
        });
      }
    }

    // Post-run auto-learn reflection for native Codex runs (previously only the legacy pi loop ran autoLearn).
    const didWork = phaseActionsAfter.length > 0 && (report.filesChanged.length > 0 || ledger.data.evidence.slice(phase.evidenceStartIndex).some((e) => e.passed));
    const alreadyLearned = phaseActionsAfter.some((a) => (a.tool === 'create_skill' || a.tool === 'update_skill') && a.status === 'success');
    if ((config.autoLearn ?? true) && didWork && !alreadyLearned && typeof config.llm.complete === 'function') {
      try {
        emit('learn   reflecting on the completed work to extract a reusable skill');
        const existingSkills = skills.list().map((s) => s.name).join(', ') || '(none)';
        const reflectionReply = await config.llm.complete(
          [
            {
              role: 'system',
              content:
                'You perform a concise post-task learning reflection. Reply with JSON only — either create_skill, update_skill, record_pattern, or complete (nothing reusable).',
            },
            {
              role: 'user',
              content:
                `REFLECTION (auto-learn pass — optional, after a successful coding task).\n` +
                `Goal: ${goal}\nSummary: ${report.summary.slice(0, 800)}\n` +
                `Files changed: ${report.filesChanged.slice(0, 20).join(', ') || '(none)'}\n` +
                `Verification checks: ${report.verification.slice(-8).join('; ') || '(none)'}\n` +
                `Existing skills: ${existingSkills}\n` +
                `If this task revealed a genuinely repeatable multi-step pattern (deploy flow, design convention, checklist, project-specific process), save it as a skill:\n` +
                `{"thought":"...","action":{"type":"tool_call","stepId":"step-1","tool":"create_skill","params":{"name":"kebab-case-name","description":"when to use it","instructions":"step-by-step reusable knowledge","global":true},"reason":"auto-learned from completed task","expected":"skill saved"}}\n` +
                `If an EXISTING skill proved incomplete or outdated, improve it:\n` +
                `{"thought":"...","action":{"type":"tool_call","stepId":"step-1","tool":"update_skill","params":{"name":"existing-skill","instructions":"improved step-by-step knowledge"},"reason":"auto-improved from completed task","expected":"skill updated"}}\n` +
                `If it revealed a durable success pattern worth remembering but NOT worth a full skill, record it instead:\n` +
                `{"thought":"...","action":{"type":"tool_call","tool":"memory","params":{"action":"record_pattern","subject":"short generalized subject","evidence":"what verified it"}},"reason":"auto-learned from completed task","expected":"pattern observation recorded"}\n` +
                `Otherwise respond with: {"thought":"nothing reusable","action":{"type":"complete","summary":"nothing to learn","chat":true}}`,
            },
          ],
          { effort: 'low', signal },
        );
        const parsed = parseLearningReflection(reflectionReply);
        const requireSkillApproval = loadWorkspaceSettings().coworkLearning?.skillApproval === true;
        if (parsed?.tool === 'create_skill') {
          if (requireSkillApproval) {
            const staged = PendingSkillStore.forHome().add({
              kind: 'create',
              name: parsed.name,
              description: parsed.description,
              instructions: parsed.instructions,
              agentName: 'Coding Agent',
            });
            emit(`learn   staged skill "${staged.name}" for approval`);
            appendReportLearned({
              kind: 'skill_staged',
              title: staged.name,
              detail: parsed.description,
              stagedId: staged.id,
              ts: nowIso(),
            });
          } else {
            const scope = parsed.global ? 'global' : 'project';
            const created = skills.create({
              name: parsed.name,
              description: parsed.description,
              instructions: parsed.instructions,
              createdBy: 'agent',
              scope,
            });
            emit(`learn   auto-saved skill "${created.name}"`);
            appendReportLearned({
              kind: 'skill_created',
              title: created.name,
              detail: created.description || parsed.description,
              scope,
              ts: nowIso(),
            });
          }
        } else if (parsed?.tool === 'update_skill') {
          if (requireSkillApproval) {
            const staged = PendingSkillStore.forHome().add({
              kind: 'update',
              name: parsed.name,
              ...(parsed.description ? { description: parsed.description } : {}),
              ...(parsed.instructions ? { instructions: parsed.instructions } : {}),
              agentName: 'Coding Agent',
            });
            emit(`learn   staged improvement to skill "${staged.name}" for approval`);
            appendReportLearned({
              kind: 'skill_staged',
              title: staged.name,
              detail: parsed.description ?? 'Skill improvement staged for approval',
              stagedId: staged.id,
              ts: nowIso(),
            });
          } else {
            const updated = skills.update(parsed.name, {
              ...(parsed.description ? { description: parsed.description } : {}),
              ...(parsed.instructions ? { instructions: parsed.instructions } : {}),
            });
            emit(`learn   improved existing skill "${updated.name}"`);
            appendReportLearned({
              kind: 'skill_updated',
              title: updated.name,
              detail: updated.description || 'Skill instructions updated',
              ts: nowIso(),
            });
          }
        } else if (parsed?.tool === 'record_pattern') {
          const outcome = memory.recordSuccessObservation({
            subject: parsed.subject,
            taskId: ledger.data.taskId,
            scope: guard.lock.name,
            sourceType: 'task_completion',
            evidence: parsed.evidence || `auto-learned after verified completion of "${goal.slice(0, 80)}"`,
          });
          emit(
            outcome.promoted
              ? `learn   success pattern promoted "${parsed.subject.slice(0, 80)}"`
              : `learn   success observation recorded (${outcome.distinctObservations}/3 for this subject)`,
          );
          appendReportLearned({
            kind: outcome.promoted ? 'pattern_promoted' : 'pattern_recorded',
            title: parsed.subject,
            detail: outcome.promoted
              ? 'Promoted to durable project pattern'
              : `Observation ${outcome.distinctObservations}/3`,
            ts: nowIso(),
          });
        } else {
          emit('learn   nothing new worth saving');
        }
      } catch (err) {
        emit(`warn    post-run learning skipped: ${(err as Error).message}`);
      }
    }
  }
  ledger.data.memoryStats = memory.stats();
  report.memoryStats = ledger.data.memoryStats;
  ledger.data.report = report;
  ledger.save();
  memory.add({
    type: 'task',
    claim: `Task ${goal} ended as ${report.status}: ${report.summary}`,
    evidence: ledger.data.taskId,
    scope: guard.lock.name,
    confidence: runtimeResult === 'completed' ? 0.9 : 0.5,
  });
  emit(`done     ${ledger.data.status} — ${report.summary}`);
  typed?.(exited === 'complete' ? { type: 'completed', summary: report.summary } : { type: 'failed', reason: report.summary });
  if (providerError) throw providerError;
  return { ledger, report };
}

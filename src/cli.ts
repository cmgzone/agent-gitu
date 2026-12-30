#!/usr/bin/env node
import './config/bootstrap.js';
import { createInterface } from 'node:readline';
import { isMainThread } from 'node:worker_threads';
import { Gitu } from './agent/gitu.js';
import { SubAgentRunner } from './agent/subagent.js';
import { AgentStore } from './agents/registry.js';
import { createCliPresenter } from './cli/presenter.js';
import { ProjectGuard, ProjectGuardError } from './guard/project-guard.js';
import { TaskLedger } from './ledger/task-ledger.js';
import { LlmError } from './llm/llm.js';
import {
  PROVIDERS,
  ProviderError,
  fetchLiveModels,
  fetchModelCatalog,
  modelCapabilityTier,
  modelMetadataFor,
  pickLiveDefaultModel,
  providerKey,
  resolveLlm,
  type ProviderSpec,
} from './llm/providers.js';
import { chatgptLogout, chatgptSubscriptionInfo, startChatgptLogin, waitForChatgptLogin } from './llm/pi-chatgpt.js';
import { claudeSubscriptionInfo } from './llm/pi-claude.js';
import { antigravitySubscriptionInfo } from './llm/antigravity-subscription.js';
import { cliHarnessInfo, isCliHarnessId } from './llm/cli-harnesses.js';
import { loginPikRouter, registerPikRouter } from './llm/pikrouter.js';
import { mergedEnv } from './llm/keys.js';
import { getVault } from './vault/vault.js';
import { MemoryStore } from './memory/memory-store.js';
import { Reporter } from './report/reporter.js';
import { GituServer } from './server/server.js';
import { manageService, type ServiceAction } from './service/service.js';
import { SkillStore } from './skills/skills.js';
import type { MemoryStatus, MemoryType, MemoryVisibility } from './types.js';

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  // Flags that take an explicit value. Anything else is boolean — and the
  // literal tokens false/no/off/0 DISABLE it instead of truthy-enabling it.
  const VALUE_FLAGS = new Set(['provider', 'model', 'base-url', 'port', 'host', 'type', 'criteria', 'limit', 'scope', 'visibility', 'agent', 'project', 'status', 'email', 'password', 'name']);
  const FALSEY = new Set(['false', 'no', 'off', '0']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (VALUE_FLAGS.has(key) && next !== undefined && !next.startsWith('--')) {
        flags.set(key, next);
        i += 1;
      } else if (next !== undefined && !next.startsWith('--') && FALSEY.has(next.trim().toLowerCase())) {
        flags.set(key, false);
        i += 1;
      } else {
        flags.set(key, true);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function usage(): string {
  return `Agent Gitu — autonomous engineering agent (cli: gitu; hermes is a legacy alias)

Usage:
  gitu init                            Detect and lock the current project
  gitu run "<goal>" [options]          Run a task end-to-end
  gitu providers                       List LLM providers and key status
  gitu login [pikrouter]               Sign in with ChatGPT or PikRouter (no raw API key needed)
  gitu logout                          Sign out of ChatGPT
  gitu models [--provider <name>]      List models (live from endpoint when a key is set)
  gitu models --pick [provider]        Interactive model chooser
  gitu ui [--port 8321] [--host ADDRESS] Start the Web UI (agent state viewer)
  gitu status [--json]                 Show a compact developer-workspace overview
  gitu tasks                           List task ledgers
  gitu show <taskId> [--json]          Show a focused task view (or its raw ledger)
  gitu report <taskId>                 Show the completion report for a task
  gitu memory [--type <type>] [--json] Show stored memory
  gitu memory search <query>           Ranked search (--limit --scope --visibility --agent --project --type --status --json)
  gitu skill export <name> [--out D]   Export a skill as agentskills.io SKILL.md
  gitu skill import <path> [--global]  Import a SKILL.md folder (or file) into the skill store
  gitu serve [--port 8321] [--host ADDRESS] Headless server: cowork, schedules and learning run with no UI
  gitu service install|start|stop|status|uninstall [--data-dir DIR] Manage the background runtime
  gitu vault [list|set|get|delete]     Manage encrypted secrets in the secure vault

Run options:
  --fast                 Skip context-pack ceremony (small tasks)
  --criteria "<a>|<b>"   Pipe-separated acceptance criteria (skip LLM intake)
  --yes                  Auto-approve dangerous actions (use with care)
  --provider <name>      LLM provider: ${Object.keys(PROVIDERS).join(', ')} (default: auto-detect from env)
  --model <name>         Override model (env: HERMES_MODEL)
  --base-url <url>       Override provider endpoint
  --review               Pause after planning for an interactive plan review before building
  --json                 Return structured JSON for inspection commands
  --no-color             Disable terminal colour

Providers:
  chatgpt   ChatGPT subscription — run \`gitu login\` (uses the models in your
            ChatGPT plan; no API key)
  alibaba   Alibaba Cloud Model Studio / DashScope (OpenAI-compatible)
            keys: HERMES_ALIBABA_API_KEY | DASHSCOPE_API_KEY | ALIBABA_API_KEY
            models: run \`gitu models --provider alibaba\` (default: qwen3.8-max)
  deepseek  DeepSeek direct API (OpenAI-compatible)
            keys: HERMES_DEEPSEEK_API_KEY | DEEPSEEK_API_KEY
            models: run \`gitu models --provider deepseek\` (default: deepseek-flash)
  openai    OpenAI — keys: HERMES_OPENAI_API_KEY | OPENAI_API_KEY
  custom    HERMES_API_KEY (+ optional HERMES_BASE_URL, HERMES_MODEL)`;
}

function askApproval(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let answered = false;
    // stdin EOF (piped script, CI) closes readline without invoking the
    // question callback — resolve with the safe default instead of hanging.
    rl.on('close', () => {
      if (!answered) {
        answered = true;
        resolve(false);
      }
    });
    rl.question(question, (answer) => {
      if (answered) return;
      answered = true;
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

function askLine(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let answered = false;
    rl.on('close', () => {
      if (!answered) {
        answered = true;
        resolve('');
      }
    });
    rl.question(question, (answer) => {
      if (answered) return;
      answered = true;
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function listProviderModels(spec: ProviderSpec, pick: boolean): Promise<void> {
  if (spec.auth === 'cli-harness' && isCliHarnessId(spec.id)) {
    const status = await cliHarnessInfo(spec.id, true);
    const ids = status.models.map((model) => model.id);
    const defaultId = status.models.find((m) => m.isDefault)?.id ?? ids[0] ?? '';
    console.log(`\n${spec.id} — ${spec.label}`);
    if (!status.live || ids.length === 0) {
      console.log(`source: unavailable (${status.error || 'Sign in required'})`);
      return;
    }
    console.log(`source: live from local ${status.cliCommand} CLI${status.source === 'cache' ? ' cache' : ''}`);
    ids.forEach((id, i) => {
      const marker = id === defaultId ? '  (default)' : '';
      console.log(`  ${String(i + 1).padStart(3)}. ${id}${marker}`);
    });
    if (pick) {
      for (;;) {
        const answer = await askLine(`Choose a model [1-${ids.length}] (or type a model id, empty to cancel): `);
        if (!answer) return;
        const asNumber = Number(answer);
        if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= ids.length) {
          console.log(ids[asNumber - 1]);
          return;
        }
        if (ids.includes(answer)) {
          console.log(answer);
          return;
        }
        console.log('Invalid choice, try again.');
      }
    }
    return;
  }
  if (spec.auth === 'chatgpt-subscription' || spec.auth === 'claude-subscription' || spec.auth === 'antigravity-subscription') {
    const status =
      spec.auth === 'chatgpt-subscription'
        ? await chatgptSubscriptionInfo()
        : spec.auth === 'claude-subscription'
          ? await claudeSubscriptionInfo()
          : await antigravitySubscriptionInfo();
    const ids = status.models.length > 0 ? status.models.map((model) => model.id) : [...spec.models];
    console.log(`\n${spec.id} — ${spec.label}`);
    console.log(
      `source: ${status.signedIn ? 'models available through your subscription sign-in' : 'built-in list (sign in via Settings → Providers to use this provider)'}`,
    );
    ids.forEach((id, i) => {
      const marker = id === spec.defaultModel ? '  (default)' : '';
      console.log(`  ${String(i + 1).padStart(3)}. ${id}${marker}`);
    });
    if (pick) {
      for (;;) {
        const answer = await askLine(`Choose a model [1-${ids.length}] (or type a model id, empty to cancel): `);
        if (!answer) return;
        const asNumber = Number(answer);
        if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= ids.length) {
          console.log(ids[asNumber - 1]);
          return;
        }
        if (ids.includes(answer)) {
          console.log(answer);
          return;
        }
        console.log('Invalid choice, try again.');
      }
    }
    return;
  }
  const keyInfo = providerKey(spec);
  let ids: string[] | undefined;
  let source = 'built-in list (set a key to fetch the live list)';
  const catalogTarget = spec.modelsUrl ?? spec.baseUrl;
  if (keyInfo || spec.publicModels) {
    const live = await fetchLiveModels({
      baseUrl: spec.baseUrl,
      ...(spec.modelsUrl ? { modelsUrl: spec.modelsUrl } : {}),
      apiKey: keyInfo?.key ?? '',
    });
    if (live && live.length > 0) {
      ids = live.map((m) => m.id);
      source = `live from ${catalogTarget}${keyInfo ? ` (${keyInfo.envVar})` : ' (public catalog)'}`;
    } else {
      source = `built-in list (live fetch from ${catalogTarget} failed)`;
    }
  }
  const effectiveDefault =
    spec.authoritativeLiveModels && ids && ids.length > 0
      ? pickLiveDefaultModel(spec, ids.map((id) => ({ id })))
      : spec.defaultModel;
  if (!ids) ids = [...spec.models];

  console.log(`\n${spec.id} — ${spec.label}`);
  console.log(`source: ${source}`);
  ids.forEach((id, i) => {
    const marker = id === effectiveDefault ? '  (default)' : '';
    console.log(`  ${String(i + 1).padStart(3)}. ${id}${marker}`);
  });

  if (pick) {
    for (;;) {
      const answer = await askLine(`Choose a model [1-${ids.length}] (or type a model id, empty to cancel): `);
      if (!answer) return;
      const asNumber = Number(answer);
      if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= ids.length) {
        console.log(ids[asNumber - 1]);
        return;
      }
      if (ids.includes(answer)) {
        console.log(answer);
        return;
      }
      console.log('Invalid choice, try again.');
    }
  }
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0];
  const cwd = process.cwd();
  const json = flags.get('json') === true;
  const noColor = flags.get('no-color') === true;
  const plain = flags.get('plain') === true;
  const ascii = flags.get('ascii') === true;
  const presenter = createCliPresenter({
    color: Boolean(process.stdout.isTTY) && !noColor && !plain && !('NO_COLOR' in process.env),
    unicode: process.env['TERM'] !== 'dumb' && !ascii,
    width: typeof process.stdout.columns === 'number' ? process.stdout.columns : undefined,
  });

  switch (command) {
    case 'init': {
      const guard = ProjectGuard.detect(cwd);
      guard.persist();
      if (json) console.log(JSON.stringify(guard.lock, null, 2));
      else console.log(presenter.projectLocked(guard.lock));
      return;
    }

    case 'status': {
      let guard: ProjectGuard;
      try {
        guard = ProjectGuard.detect(cwd);
      } catch {
        console.log('No project detected here. Run `gitu init` inside a project.');
        return;
      }
      const tasks = TaskLedger.list(guard.lock.repoRoot).map((task) => task.data);
      const memory = MemoryStore.forProject(guard.lock.repoRoot).stats();
      if (json) console.log(JSON.stringify({ project: guard.lock, tasks, memory }, null, 2));
      else console.log(presenter.workspaceStatus(guard.lock, tasks, memory));
      return;
    }

    case 'tasks': {
      let guard: ProjectGuard;
      try {
        guard = ProjectGuard.detect(cwd);
      } catch {
        console.log('No project detected here. Run `gitu init` inside a project.');
        return;
      }
      const tasks = TaskLedger.list(guard.lock.repoRoot);
      if (tasks.length === 0) {
        console.log('No tasks yet.');
        return;
      }
      if (json)
        console.log(
          JSON.stringify(
            tasks.map((task) => task.data),
            null,
            2,
          ),
        );
      else console.log(presenter.taskList(tasks.map((task) => task.data)));
      return;
    }

    case 'show': {
      const taskId = positional[1];
      if (!taskId) throw new Error('Usage: gitu show <taskId>');
      const guard = ProjectGuard.detect(cwd);
      const ledger = TaskLedger.load(guard.lock.repoRoot, taskId);
      if (!ledger) throw new Error(`Task not found: ${taskId}`);
      if (json) console.log(JSON.stringify(ledger.data, null, 2));
      else console.log(presenter.taskDetails(ledger.data));
      return;
    }

    case 'report': {
      const taskId = positional[1];
      if (!taskId) throw new Error('Usage: gitu report <taskId>');
      const guard = ProjectGuard.detect(cwd);
      const ledger = TaskLedger.load(guard.lock.repoRoot, taskId);
      if (!ledger) throw new Error(`Task not found: ${taskId}`);
      if (!ledger.data.report) {
        console.log('No completion report for this task yet.');
        return;
      }
      if (json) console.log(JSON.stringify(ledger.data.report, null, 2));
      else console.log(`${presenter.completion(ledger.data.report)}\n\n${new Reporter().render(ledger.data.report)}`);
      return;
    }

    case 'memory': {
      const guard = ProjectGuard.detect(cwd);
      const memory = MemoryStore.forProject(guard.lock.repoRoot);
      if (positional[1] === 'search') {
        const query = positional.slice(2).join(' ').trim();
        if (!query) {
          console.log('Usage: gitu memory search <query> [--limit N] [--scope S] [--visibility V] [--agent A] [--project P] [--type T] [--status S]');
          return;
        }
        const str = (k: string): string | undefined => (typeof flags.get(k) === 'string' ? (flags.get(k) as string) : undefined);
        const limitRaw = str('limit');
        const results = await memory.search(query, {
          limit: limitRaw !== undefined && Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : undefined,
          scope: str('scope'),
          visibility: str('visibility') as MemoryVisibility | undefined,
          agentId: str('agent'),
          projectId: str('project'),
          type: str('type') as MemoryType | undefined,
          status: str('status') as MemoryStatus | undefined,
        });
        if (results.length === 0) {
          console.log('(no matching memories)');
          return;
        }
        if (json) console.log(JSON.stringify(results, null, 2));
        else console.log(presenter.memorySearch(results));
        return;
      }
      const type = flags.get('type') as MemoryType | undefined;
      const entries = memory.query({ type, limit: 100 });
      if (entries.length === 0) {
        console.log('(no memory entries)');
        return;
      }
      if (json) console.log(JSON.stringify(entries, null, 2));
      else console.log(presenter.memoryList(entries));
      return;
    }

    case 'providers': {
      const env = mergedEnv();
      for (const spec of Object.values(PROVIDERS)) {
        if (spec.id === 'chatgpt') {
          const status = await chatgptSubscriptionInfo();
          const statusText = status.signedIn ? `ready (ChatGPT${status.planType ? ` · ${status.planType}` : ''})` : 'not signed in — run `gitu login`';
          console.log(`${spec.id.padEnd(9)} ${statusText.padEnd(40)} ${spec.label}`);
          console.log(`          base: ${spec.baseUrl}`);
          console.log(`          auth: ChatGPT sign-in (no API key) — run \`gitu login\``);
          console.log(`          models: ${spec.models.length} known (default: ${spec.defaultModel}) — run \`gitu models --provider ${spec.id}\``);
          continue;
        }
        const keyEnvVar = spec.keyEnvVars.find((v) => env[v]);
        const status = keyEnvVar ? `ready (${keyEnvVar})` : 'no key';
        console.log(`${spec.id.padEnd(9)} ${status.padEnd(28)} ${spec.label}`);
        console.log(`          base: ${spec.baseUrl}`);
        console.log(`          keys: ${spec.keyEnvVars.join(' | ')}`);
        const modelSummary = spec.authoritativeLiveModels
          ? 'live catalog only (discovered from the provider)'
          : `${spec.models.length} known${spec.defaultModel ? ` (default: ${spec.defaultModel})` : ''}`;
        console.log(`          models: ${modelSummary} — run \`gitu models --provider ${spec.id}\``);
      }
      const generic = env['HERMES_API_KEY'] ?? env['OPENAI_API_KEY'];
      console.log(`${'custom'.padEnd(9)} ${generic ? 'ready (HERMES_API_KEY/OPENAI_API_KEY)' : 'no key'}`);
      return;
    }

    case 'models': {
      const strFlag = (key: string): string | undefined => {
        const v = flags.get(key);
        return typeof v === 'string' ? v : undefined;
      };
      const providerId = strFlag('provider');
      const pick = Boolean(flags.get('pick'));
      if (providerId) {
        const spec = PROVIDERS[providerId.toLowerCase()];
        if (!spec) throw new ProviderError(`Unknown provider "${providerId}". Available: ${Object.keys(PROVIDERS).join(', ')}`);
        await listProviderModels(spec, pick);
        return;
      }
      if (pick) {
        const pickProvider = positional[1]?.toLowerCase();
        const pickSpec = pickProvider ? PROVIDERS[pickProvider] : undefined;
        if (pickProvider && !pickSpec) {
          throw new ProviderError(`Unknown provider "${pickProvider}". Available: ${Object.keys(PROVIDERS).join(', ')}`);
        }
        await listProviderModels(pickSpec ?? PROVIDERS['alibaba']!, true);
        return;
      }
      for (const spec of Object.values(PROVIDERS)) {
        await listProviderModels(spec, false);
      }
      console.log('\nPick one for a run: gitu run "<goal>" --provider <name> --model <model-id>');
      return;
    }

    case 'ui': {
      const portRaw = flags.get('port') ?? process.env['PORT'];
      const port = typeof portRaw === 'string' ? Number(portRaw) : 8321;
      // Integer 0..65535 for both server commands: fractions previously passed
      // this check and crashed in Node's listen(), and 0 (ephemeral, resolved
      // by start()) is as valid here as it is for `serve`.
      if (!Number.isInteger(port) || port < 0 || port > 65535 || (portRaw !== undefined && !/^\d+$/.test(String(portRaw)))) throw new Error('Invalid --port');
      const host = typeof flags.get('host') === 'string' ? String(flags.get('host')) : undefined;
      const server = new GituServer({ cwd, port, host });
      const bound = await server.start();
      console.log(`Agent Gitu Web UI running: http://localhost:${bound}`);
      console.log('Project scope: detected from the current directory at request time.');
      console.log('Press Ctrl+C to stop.');
      const shutdown = (): void => {
        // stop() can reject (server already closed) and previously waited on
        // long-lived SSE connections; catch and force-exit either way.
        server
          .stop()
          .catch(() => {})
          .finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      return;
    }

    // Headless server: the same control plane (cowork, schedules, learning
    // loop, sessions) with no UI attached — the "always on" mode for agents
    // that live on a machine, not in a tab.
    case 'serve': {
      const portRaw = flags.get('port') ?? process.env['PORT'];
      const port = typeof portRaw === 'string' ? Number(portRaw) : 8321;
      if (!Number.isInteger(port) || port < 0 || port > 65535 || (portRaw !== undefined && !/^\d+$/.test(String(portRaw)))) throw new Error('Invalid --port');
      const host = typeof flags.get('host') === 'string' ? String(flags.get('host')) : undefined;
      const server = new GituServer({ cwd, port, host });
      const bound = await server.start();
      console.log(`Agent Gitu headless server running: http://localhost:${bound}`);
      console.log('Cowork teams, scheduled jobs and the learning loop stay active; the Web UI is still served at the same port.');
      console.log('Press Ctrl+C to stop.');
      const shutdown = (): void => {
        server
          .stop()
          .catch(() => {})
          .finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      return;
    }

    case 'service': {
      console.log(await manageService(positional[1] as ServiceAction, flags));
      return;
    }

    case 'skill': {
      const sub = positional[1];
      const guard = ProjectGuard.detect(cwd);
      const skills = SkillStore.forProject(guard.lock.repoRoot);
      if (sub === 'export') {
        const name = positional[2];
        if (!name) throw new Error('Usage: gitu skill export <name> [--out <dir>]');
        const out = typeof flags.get('out') === 'string' ? String(flags.get('out')) : process.cwd();
        const file = skills.exportSkillMd(name, out);
        console.log(`Exported "${name}" → ${file} (agentskills.io SKILL.md)`);
        return;
      }
      if (sub === 'import') {
        const source = positional[2];
        if (!source) throw new Error('Usage: gitu skill import <path-to-SKILL.md-or-folder> [--global]');
        const scope = flags.get('global') === true ? 'global' : 'project';
        const imported = skills.importSkillDir(source, { scope });
        console.log(`Imported "${imported.name}" (${scope} skills) → ${imported.target}`);
        return;
      }
      throw new Error('Usage: gitu skill export <name> [--out <dir>] | gitu skill import <path> [--global]');
    }

    case 'run': {
      const goal = positional[1];
      if (!goal) throw new Error('Usage: gitu run "<goal>" [options]');

      let resolved;
      try {
        const strFlag = (key: string): string | undefined => {
          const v = flags.get(key);
          return typeof v === 'string' ? v : undefined;
        };
        resolved = resolveLlm({
          provider: strFlag('provider'),
          model: strFlag('model'),
          baseUrl: strFlag('base-url'),
          workingDirectory: cwd,
        });
      } catch (err) {
        if (err instanceof ProviderError) {
          console.error(err.message);
          process.exitCode = 2;
          return;
        }
        throw err;
      }
      const llm = resolved.client;
      const catalog = await fetchModelCatalog();
      const modelMeta = modelMetadataFor(catalog, resolved.providerId, resolved.model);
      const contextWindowTokens = modelMeta?.contextTokens;
      const modelCapability = modelCapabilityTier(modelMeta, resolved.model);

      const criteriaFlag = flags.get('criteria');
      const criteria =
        typeof criteriaFlag === 'string'
          ? criteriaFlag
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      const runProject = ProjectGuard.detect(cwd).lock;
      console.error(
        presenter.runHeader({
          project: runProject.name,
          branch: runProject.branch,
          provider: resolved.providerId,
          model: resolved.model,
          mode: flags.get('fast') ? 'fast' : 'standard',
          goal,
          criteriaCount: criteria?.length,
        }),
      );
      if (contextWindowTokens) console.error(presenter.event(`context  ${contextWindowTokens.toLocaleString()} token model window`));

      const agentStore = new AgentStore();
      const subagents =
        agentStore.list().length > 0
          ? new SubAgentRunner({
              cwd,
              resolveLlm: (name) => {
                const def = agentStore.get(name);
                if (!def) {
                  const available = agentStore
                    .list()
                    .map((a) => `"${a.name}"`)
                    .join(', ');
                  throw new Error(
                    `unknown specialist agent "${name}". Available agents: [${available || 'none'}]. Note: "agent" must be a registered specialist name, NOT a model/provider identifier.`,
                  );
                }
                return resolveLlm({ provider: def.provider, model: def.model, workingDirectory: cwd }).client;
              },
              agentRole: (name) => agentStore.get(name)?.role,
              agentEffort: (name) => agentStore.get(name)?.effort,
              // Mirror the run's explicit --yes grant for delegated lanes.
              fullAccess: () => Boolean(flags.get('yes')),
              onEvent: (e) => {
                // The web UI consumes this metadata alongside the readable lifecycle.
                if (!e.startsWith('subagent-state ')) console.error(presenter.event(e));
              },
            })
          : undefined;

      const gitu = new Gitu({
        cwd,
        llm,
        mode: flags.get('fast') ? 'fast' : 'standard',
        contextWindowTokens,
        modelCapability,
        autoApprove: Boolean(flags.get('yes')),
        // Safe mode: even with --yes, dangerous-tier commands still require a
        // human. Opt in with --safe-mode or HERMES_SAFE_MODE=1.
        safeMode: Boolean(flags.get('safe-mode')) || /^(1|true|yes)$/i.test(process.env['HERMES_SAFE_MODE'] ?? ''),
        criteria,
        autoInstallLsp: true,
        subagents,
        agentsSection: agentStore.renderForPrompt() || undefined,
        specialists: agentStore.list().map((a) => ({ name: a.name, role: a.role })),
        requirePlanReview: Boolean(flags.get('review')),
        planReviewHandler: async ({ criteria: crits, steps }) => {
          console.log('\nPLAN REVIEW');
          console.log('Criteria:');
          crits.forEach((c, i) => console.log(`  ${i + 1}. ${c}`));
          console.log('Steps:');
          steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.description}  (verify: ${s.verification})`));
          const answer = await askApproval('Approve and switch to build mode? (y/N) ');
          if (answer) return { approved: true };
          const note = await askLine('Describe the changes you want (sent back to the agent): ');
          return { approved: false, note };
        },
        approvalHandler: async ({ tool, why, summary }) => askApproval(`\nAPPROVAL REQUIRED [${tool}] (${why})\n${summary}\nApprove? (y/N) `),
        askUserHandler: async (questions) => {
          const answers: string[] = [];
          for (const q of questions) {
            console.log(`\nQUESTION${q.header ? ` [${q.header}]` : ''}: ${q.question}`);
            q.options.forEach((o, i) => console.log(`  ${i + 1}. ${o}`));
            const reply = await askLine(q.options.length > 0 ? 'Your answer (number or text): ' : 'Your answer: ');
            answers.push(reply || '(no answer)');
          }
          return answers.join('\n');
        },
        onEvent: (e) => console.error(presenter.event(e.startsWith('browseshot ') ? 'image  browser screenshot attached to the agent context' : e)),
      });

      try {
        const { report } = await gitu.run(goal);
        console.log(`\n${presenter.completion(report)}\n\n${new Reporter().render(report)}`);
        process.exitCode = report.status === 'complete' ? 0 : 1;
      } catch (err) {
        if (err instanceof LlmError) {
          console.error(`LLM error: ${err.message}`);
          process.exitCode = 2;
          return;
        }
        throw err;
      }
      return;
    }

    case 'login': {
      const targetProvider = (positional[1] || flags.get('provider') || 'pikrouter').toString().toLowerCase();
      if (targetProvider === 'pikrouter' || targetProvider === 'pikprovider') {
        const isRegister = Boolean(flags.get('register'));
        const name = isRegister
          ? (typeof flags.get('name') === 'string' ? String(flags.get('name')).trim() : await askLine('Your Name: '))
          : '';
        const email = typeof flags.get('email') === 'string' ? String(flags.get('email')).trim() : await askLine('PikRouter Email: ');
        const password = typeof flags.get('password') === 'string' ? String(flags.get('password')) : await askLine('PikRouter Password: ');
        if (!email || !password) {
          console.error('Email and password are required to authenticate with PikRouter.');
          process.exitCode = 1;
          return;
        }
        try {
          const res = isRegister
            ? await registerPikRouter({ name: name || email.split('@')[0] || 'User', email, password })
            : await loginPikRouter({ email, password });
          console.log(`Connected to PikRouter (${res.user?.email || email}). Token stored locally as default provider.`);
          console.log('Use it with: gitu run "<goal>"');
        } catch (err) {
          console.error(`PikRouter authentication failed: ${(err as Error).message}`);
          process.exitCode = 2;
        }
        return;
      }

      const started = await startChatgptLogin();
      if (started.alreadySignedIn) {
        const status = await chatgptSubscriptionInfo(true);
        console.log(`Already connected to ChatGPT${status.planType ? ` (${status.planType})` : ''}.`);
        return;
      }
      console.log('Open this secure ChatGPT sign-in link in a browser:');
      console.log(`  ${started.authUrl}`);
      if (started.userCode) console.log(`Enter this one-time code on that page: ${started.userCode}`);
      console.log('\nWaiting up to five minutes for sign-in to complete…');
      const completed = started.loginId ? await waitForChatgptLogin(started.loginId) : false;
      if (!completed) {
        console.log('Sign-in was not completed. Run `gitu login` again when you are ready.');
        process.exitCode = 2;
        return;
      }
      const status = await chatgptSubscriptionInfo(true);
      console.log(`Connected to ChatGPT${status.planType ? ` (${status.planType})` : ''}.`);
      console.log('Use it with: gitu run "<goal>" --provider chatgpt');
      return;
    }

    case 'logout': {
      const status = await chatgptSubscriptionInfo(true);
      if (!status.signedIn) {
        console.log('You are not signed in to ChatGPT.');
        return;
      }
      await chatgptLogout();
      console.log('Signed out of ChatGPT. Run `gitu login` to connect again.');
      return;
    }

    case 'vault': {
      const sub = positional[1]?.toLowerCase();
      const vault = getVault();
      const json = Boolean(flags.get('json'));

      if (!sub || sub === 'list') {
        const list = vault.list();
        if (json) {
          console.log(JSON.stringify(list, null, 2));
          return;
        }
        if (list.length === 0) {
          console.log('(no secrets stored in vault — use `gitu vault set <NAME> <VALUE>` to add one)');
          return;
        }
        console.log(`\nSecrets Vault (${list.length} secret${list.length === 1 ? '' : 's'}):`);
        console.log(`${'NAME'.padEnd(25)} ${'UPDATED'.padEnd(24)} DESCRIPTION`);
        console.log('-'.repeat(70));
        for (const item of list) {
          const desc = item.description || (item.tags?.length ? `[${item.tags.join(', ')}]` : '');
          console.log(`${item.name.padEnd(25)} ${item.updatedAt.slice(0, 19).padEnd(24)} ${desc}`);
        }
        return;
      }

      if (sub === 'set') {
        const name = positional[2];
        if (!name) {
          console.error('Error: Secret name is required. Usage: gitu vault set <NAME> [VALUE]');
          process.exitCode = 1;
          return;
        }
        let value = positional[3];
        if (!value) {
          value = await askLine(`Enter secret value for "${name}": `);
        }
        if (!value) {
          console.error('Error: Secret value cannot be empty.');
          process.exitCode = 1;
          return;
        }
        const description = typeof flags.get('description') === 'string' ? String(flags.get('description')) : undefined;
        const tags = typeof flags.get('tags') === 'string' ? String(flags.get('tags')).split(',').map((t) => t.trim()).filter(Boolean) : undefined;
        const saved = vault.set(name, value, { description, tags });
        if (json) {
          console.log(JSON.stringify({ ok: true, secret: saved }, null, 2));
        } else {
          console.log(`Secret "${saved.name}" securely saved in vault.`);
        }
        return;
      }

      if (sub === 'get') {
        const name = positional[2];
        if (!name) {
          console.error('Error: Secret name is required. Usage: gitu vault get <NAME> [--reveal]');
          process.exitCode = 1;
          return;
        }
        const entry = vault.get(name);
        if (!entry) {
          console.error(`Error: Secret "${name}" not found in vault.`);
          process.exitCode = 1;
          return;
        }
        const reveal = Boolean(flags.get('reveal'));
        if (json) {
          console.log(
            JSON.stringify(
              {
                name: entry.name,
                description: entry.description,
                tags: entry.tags,
                createdAt: entry.createdAt,
                updatedAt: entry.updatedAt,
                ...(reveal ? { value: entry.value } : { value: '********' }),
              },
              null,
              2,
            ),
          );
          return;
        }
        console.log(`\nSecret:      ${entry.name}`);
        console.log(`Description: ${entry.description || '(none)'}`);
        console.log(`Tags:        ${entry.tags?.length ? entry.tags.join(', ') : '(none)'}`);
        console.log(`Created:     ${entry.createdAt}`);
        console.log(`Updated:     ${entry.updatedAt}`);
        console.log(`Value:       ${reveal ? entry.value : '******** (use --reveal to display)'}`);
        return;
      }

      if (sub === 'delete' || sub === 'remove' || sub === 'rm') {
        const name = positional[2];
        if (!name) {
          console.error('Error: Secret name is required. Usage: gitu vault delete <NAME>');
          process.exitCode = 1;
          return;
        }
        const ok = vault.delete(name);
        if (!ok) {
          console.error(`Error: Secret "${name}" not found in vault.`);
          process.exitCode = 1;
          return;
        }
        if (json) {
          console.log(JSON.stringify({ ok: true, deleted: name }, null, 2));
        } else {
          console.log(`Secret "${name}" removed from vault.`);
        }
        return;
      }

      console.error(`Unknown vault subcommand "${sub}". Available: list, set, get, delete`);
      process.exitCode = 1;
      return;
    }

    default:
      console.log(usage());
  }
}

if (isMainThread) {
  main().catch((err: unknown) => {
    if (err instanceof ProjectGuardError || err instanceof ProviderError) {
      console.error(err instanceof ProjectGuardError ? `Project guard: ${err.message}` : err.message);
      process.exit(2);
    }
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  });
}

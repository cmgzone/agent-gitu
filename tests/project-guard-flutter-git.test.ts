import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProjectGuard,
  clearRegisteredProjectMarkerRules,
  hasProjectMarker,
  registerProjectMarkerRule,
} from '../src/guard/project-guard.js';
import { projectForCoding } from '../src/coding/project-selection.js';
import { TaskLedger } from '../src/ledger/task-ledger.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { classifyPiError } from '../src/llm/pi-native.js';
import { parseModelCatalog, setModelCatalogForTest } from '../src/llm/providers.js';
import { HermesServer } from '../src/server/server.js';
import { saveCodingPermissions } from '../src/workspace/coding-permissions.js';
import { loadWorkspaceSettings, sanitizeCustomProjectMarkers, updateWorkspaceSettings } from '../src/workspace/home.js';

function pauseFixture(reason: string): string {
  return JSON.stringify({
    action: {
      type: 'request_block',
      reason,
      prerequisite: {
        id: 'fixture-permission',
        kind: 'permission',
        description: reason,
        requiredFor: 'Continue past this fixture checkpoint',
        riskIfWrong: 'high',
      },
    },
  });
}

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 15000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      const value = await fn();
      if (value !== undefined) return value;
    } catch {
      /* server socket might still be shutting down or restarting */
    }
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 150));
  }
}

describe('ProjectGuard Flutter, Git, unmarked workspaces, and Pi network errors', () => {
  const tempDirs: string[] = [];
  const servers: HermesServer[] = [];

  const makeTempDir = (prefix: string): string => {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  beforeEach(() => {
    const home = makeTempDir('gitu-home-');
    vi.stubEnv('AGENT_GITU_HOME', home);
    setModelCatalogForTest(parseModelCatalog({}));
  });

  afterEach(async () => {
    clearRegisteredProjectMarkerRules();
    for (const server of servers.splice(0)) {
      await server.stop();
    }
    setModelCatalogForTest(undefined);
    vi.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects Flutter and Dart projects from pubspec.yaml without assuming package.json or forcing flutter CLI verification', async () => {
    const flutterDir = makeTempDir('flutter-app-');
    mkdirSync(path.join(flutterDir, 'lib', 'features'), { recursive: true });
    writeFileSync(
      path.join(flutterDir, 'pubspec.yaml'),
      'name: pikpos\ndependencies:\n  flutter:\n    sdk: flutter\n',
    );
    writeFileSync(path.join(flutterDir, 'lib', 'main.dart'), 'void main() {}\n');

    expect(hasProjectMarker(flutterDir)).toBe(true);
    const guard = await ProjectGuard.detectAsync(path.join(flutterDir, 'lib', 'features'));
    expect(guard.lock.repoRoot).toBe(realpathSync(flutterDir));
    expect(guard.lock.techStack).toEqual(expect.arrayContaining(['flutter', 'dart']));
    expect(guard.lock.entrypoints).toContain('lib/main.dart');
    expect(guard.lock.ignorePaths).toContain('.dart_tool');
    expect(guard.lock.testCommand).toBeUndefined();

    const dartDir = makeTempDir('dart-pkg-');
    writeFileSync(path.join(dartDir, 'pubspec.yaml'), 'name: pure_dart_pkg\n');
    const dartGuard = ProjectGuard.detect(dartDir);
    expect(dartGuard.lock.techStack).toContain('dart');
    expect(dartGuard.lock.techStack).not.toContain('flutter');
  });

  it('detects .git-only repositories and expanded polyglot manifest files', async () => {
    const gitOnlyDir = makeTempDir('git-only-');
    mkdirSync(path.join(gitOnlyDir, '.git'), { recursive: true });
    mkdirSync(path.join(gitOnlyDir, 'backend', 'api'), { recursive: true });

    expect(hasProjectMarker(gitOnlyDir)).toBe(true);
    const detectedSync = ProjectGuard.detect(path.join(gitOnlyDir, 'backend', 'api'));
    const detectedAsync = await ProjectGuard.detectAsync(path.join(gitOnlyDir, 'backend', 'api'));
    expect(detectedSync.lock.repoRoot).toBe(realpathSync(gitOnlyDir));
    expect(detectedAsync.lock.repoRoot).toBe(realpathSync(gitOnlyDir));

    for (const [manifest, expectedStack] of [
      ['Cargo.toml', 'rust'],
      ['build.gradle.kts', 'java'],
      ['composer.json', 'php'],
      ['Gemfile', 'ruby'],
      ['Package.swift', 'swift'],
      ['CMakeLists.txt', 'cpp'],
      ['deno.json', 'deno'],
    ] as const) {
      const dir = makeTempDir(`manifest-${expectedStack}-`);
      writeFileSync(path.join(dir, manifest), '');
      expect(hasProjectMarker(dir)).toBe(true);
      expect(ProjectGuard.detect(dir).lock.techStack).toContain(expectedStack);
    }
  });

  it('supports allowUnmarked and Full Access consistently in both detect and detectAsync', async () => {
    const unmarked = makeTempDir('unmarked-');
    expect(() => ProjectGuard.detect(unmarked)).toThrow(/No project marker found/);
    await expect(ProjectGuard.detectAsync(unmarked)).rejects.toThrow(/No project marker found/);

    const allowed = await ProjectGuard.detectAsync(unmarked, { allowUnmarked: true });
    expect(allowed.lock.repoRoot).toBe(realpathSync(unmarked));

    const full = await ProjectGuard.detectAsync(unmarked, { accessMode: () => 'full' });
    expect(full.lock.repoRoot).toBe(realpathSync(unmarked));
    expect(full.fullAccess).toBe(true);
  });

  it('classifies Pi connection resets and timeouts as transient network errors', () => {
    for (const msg of [
      'Connection error.',
      'Request timed out.',
      'read ECONNRESET',
      'getaddrinfo EAI_AGAIN api.example.com',
      'UND_ERR_CONNECT_TIMEOUT',
    ]) {
      expect(classifyPiError(new Error(msg)).details.kind).toBe('network');
    }
  });

  it('allows HermesServer browse, project metadata, and /api/runs on Flutter, git-only, unmarked explicit, and Full Access workspaces', async () => {
    const defaultNodeDir = makeTempDir('default-node-');
    writeFileSync(path.join(defaultNodeDir, 'package.json'), JSON.stringify({ name: 'default-node' }));

    const flutterDir = makeTempDir('server-flutter-');
    mkdirSync(path.join(flutterDir, '.git'), { recursive: true });
    mkdirSync(path.join(flutterDir, 'lib'), { recursive: true });
    writeFileSync(
      path.join(flutterDir, 'pubspec.yaml'),
      'name: pikpos\ndependencies:\n  flutter:\n    sdk: flutter\n',
    );
    writeFileSync(path.join(flutterDir, 'lib', 'main.dart'), 'void main() {}\n');

    const gitOnlyDir = makeTempDir('server-git-only-');
    mkdirSync(path.join(gitOnlyDir, '.git'), { recursive: true });

    const unmarkedDir = makeTempDir('server-unmarked-');

    const flutterServer = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      localLinkAutoStart: false,
      cwd: flutterDir,
      port: 0,
      llm: new ScriptedMockLlm([]),
    });
    servers.push(flutterServer);
    const flutterBase = `http://127.0.0.1:${await flutterServer.start()}`;

    const projectInfo = await fetch(`${flutterBase}/api/project`).then((r) => r.json());
    expect(projectInfo.error).toBeUndefined();
    expect(projectInfo.repoRoot).toBe(realpathSync(flutterDir));
    expect(projectInfo.techStack).toEqual(expect.arrayContaining(['flutter', 'dart']));

    const browseFlutter = await fetch(`${flutterBase}/api/browse?path=${encodeURIComponent(flutterDir)}`).then((r) =>
      r.json(),
    );
    expect(browseFlutter.isProject).toBe(true);

    const browseGitOnly = await fetch(`${flutterBase}/api/browse?path=${encodeURIComponent(gitOnlyDir)}`).then((r) =>
      r.json(),
    );
    expect(browseGitOnly.isProject).toBe(true);

    const hostServer = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      localLinkAutoStart: false,
      cwd: defaultNodeDir,
      port: 0,
      llm: new ScriptedMockLlm([
        () => pauseFixture('Paused after locking Flutter project'),
        () => pauseFixture('Paused after locking explicit unmarked folder'),
      ]),
    });
    servers.push(hostServer);
    const hostBase = `http://127.0.0.1:${await hostServer.start()}`;

    const flutterCreated = await fetch(`${hostBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        goal: 'Inspect the Flutter POS app',
        projectPath: flutterDir,
        mode: 'agent',
        review: false,
      }),
    }).then((r) => r.json());

    const flutterRun = await waitFor(async () => {
      const r = await fetch(`${hostBase}/api/runs/${flutterCreated.runId}`).then((res) => res.json());
      return r.status !== 'running' ? r : undefined;
    });
    expect({ status: flutterRun.status, error: flutterRun.error }).toMatchObject({
      status: 'blocked',
      error: expect.stringContaining('Paused after locking Flutter project'),
    });
    expect(flutterRun.error).not.toContain('No project marker found');
    expect(flutterRun.taskId).toBeTruthy();
    const flutterLedger = TaskLedger.load(flutterDir, flutterRun.taskId);
    expect(flutterLedger?.data.project.techStack).toEqual(expect.arrayContaining(['flutter', 'dart']));

    const unmarkedCreated = await fetch(`${hostBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        goal: 'Scaffold inside empty folder',
        projectPath: unmarkedDir,
        mode: 'agent',
        review: false,
      }),
    }).then((r) => r.json());

    const unmarkedRun = await waitFor(async () => {
      const r = await fetch(`${hostBase}/api/runs/${unmarkedCreated.runId}`).then((res) => res.json());
      return r.status !== 'running' ? r : undefined;
    });
    expect({ status: unmarkedRun.status, error: unmarkedRun.error }).toMatchObject({
      status: 'blocked',
      error: expect.stringContaining('Paused after locking explicit unmarked folder'),
    });
    expect(unmarkedRun.error).not.toContain('No project marker found');

    saveCodingPermissions('full');
    const fullAccessDir = makeTempDir('server-full-access-unmarked-');
    const fullAccessServer = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      localLinkAutoStart: false,
      cwd: fullAccessDir,
      port: 0,
      llm: new ScriptedMockLlm([
        () => JSON.stringify({ action: { type: 'set_criteria', criteria: ['workspace is accessible'] } }),
        () => JSON.stringify({ action: { type: 'set_plan', steps: [{ description: 'verify', verification: 'node --version' }] } }),
        () =>
          JSON.stringify({
            action: {
              type: 'tool_call',
              stepId: 'step-1',
              tool: 'run_command',
              params: { command: 'node --version' },
              reason: 'verify',
              expected: 'exit 0',
            },
          }),
        (_n, messages) => {
          const text = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
          const evId = (text.match(/(ev-\d{8}-[0-9a-f]{6})/) ?? [])[1] ?? 'ev-x';
          return JSON.stringify({ action: { type: 'claim_criterion', criterionId: 'ac-1', evidenceId: evId } });
        },
        () =>
          JSON.stringify({
            action: {
              type: 'complete',
              summary: 'verified in Full Access unmarked workspace',
              risks: [],
              followUps: [],
            },
          }),
      ]),
    });
    servers.push(fullAccessServer);
    const fullBase = `http://127.0.0.1:${await fullAccessServer.start()}`;

    const fullCreated = await fetch(`${fullBase}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        goal: 'Work in Full Access workspace',
        mode: 'fast',
        review: false,
      }),
    }).then((r) => r.json());

    const fullRun = await waitFor(async () => {
      const r = await fetch(`${fullBase}/api/runs/${fullCreated.runId}`).then((res) => res.json());
      return r.status !== 'running' ? r : undefined;
    });
    expect({ status: fullRun.status, error: fullRun.error }).toMatchObject({ status: 'completed' });
    expect(fullRun.report?.summary).toContain('verified in Full Access unmarked workspace');
  }, 45000);

  it('dynamically detects pattern markers, multi-VCS roots, two-pass task runners, .gitu-project config, and persisted locks', async () => {
    for (const [filename, expectedStack] of [
      ['Billing.csproj', 'dotnet'],
      ['Suite.sln', 'dotnet'],
      ['Runner.xcodeproj', 'swift'],
      ['tool.nimble', 'nim'],
      ['future.manifest', 'future'],
    ] as const) {
      const dir = makeTempDir(`pattern-${expectedStack}-`);
      writeFileSync(path.join(dir, filename), '');
      expect(hasProjectMarker(dir)).toBe(true);
      const guard = await ProjectGuard.detectAsync(dir);
      expect(guard.lock.repoRoot).toBe(realpathSync(dir));
      expect(guard.lock.techStack).toContain(expectedStack);
    }

    const jjRepo = makeTempDir('vcs-jj-');
    mkdirSync(path.join(jjRepo, '.jj', 'store'), { recursive: true });
    mkdirSync(path.join(jjRepo, 'pkg', 'sub'), { recursive: true });
    expect(hasProjectMarker(jjRepo)).toBe(true);
    expect(ProjectGuard.detect(path.join(jjRepo, 'pkg', 'sub')).lock.repoRoot).toBe(realpathSync(jjRepo));

    const mono = makeTempDir('two-pass-makefile-');
    mkdirSync(path.join(mono, '.git'), { recursive: true });
    mkdirSync(path.join(mono, 'docs'), { recursive: true });
    writeFileSync(path.join(mono, 'docs', 'Makefile'), 'all:\n\techo docs\n');
    expect(ProjectGuard.detect(path.join(mono, 'docs')).lock.repoRoot).toBe(realpathSync(mono));

    const makeOnly = makeTempDir('standalone-makefile-');
    writeFileSync(path.join(makeOnly, 'Makefile'), 'all:\n\techo hi\n');
    expect(ProjectGuard.detect(makeOnly).lock.repoRoot).toBe(realpathSync(makeOnly));
    expect(ProjectGuard.detect(makeOnly).lock.techStack).toContain('make');

    const localCfg = makeTempDir('gitu-project-local-');
    mkdirSync(path.join(localCfg, 'src'), { recursive: true });
    writeFileSync(path.join(localCfg, 'src', 'main.mojo'), 'fn main(): pass\n');
    writeFileSync(
      path.join(localCfg, '.gitu-project.json'),
      JSON.stringify({ name: 'Mojo App', stack: ['mojo'], entrypoints: ['src/main.mojo'], ignorePaths: ['.mojo-cache'] }),
    );
    const localGuard = ProjectGuard.detect(localCfg);
    expect(localGuard.lock.name).toBe('Mojo App');
    expect(localGuard.lock.techStack).toContain('mojo');
    expect(localGuard.lock.entrypoints).toContain('src/main.mojo');
    expect(localGuard.lock.ignorePaths).toContain('.mojo-cache');

    // Persisting a lock makes an otherwise unmarked project recognizable automatically on later runs.
    const lockedOnce = makeTempDir('persisted-lock-');
    const initial = ProjectGuard.detect(lockedOnce, { allowUnmarked: true });
    initial.persist();
    expect(hasProjectMarker(lockedOnce)).toBe(true);
    expect(ProjectGuard.detect(lockedOnce).lock.repoRoot).toBe(realpathSync(lockedOnce));
  });

  it('supports user and plugin extensible customProjectMarkers safely across settings, HTTP API, browse, and coding selection', async () => {
    expect(
      sanitizeCustomProjectMarkers([
        { marker: '../escape' },
        { marker: 'sub/dir' },
        { marker: '*.*' },
        { marker: '*' },
        { marker: '*.futlang', stack: ['FutLang'], ignorePaths: ['.fut-cache', '../bad'], testCommand: 'fut test' },
      ]),
    ).toEqual([
      {
        marker: '*.futlang',
        stack: ['futlang'],
        ignorePaths: ['.fut-cache'],
        testCommand: 'fut test',
      },
    ]);

    const projectsBase = makeTempDir('custom-projects-base-');
    const futDir = path.join(projectsBase, 'nova-app');
    mkdirSync(path.join(futDir, 'src'), { recursive: true });
    writeFileSync(path.join(futDir, 'nova.futlang'), 'edition = 1\n');
    writeFileSync(path.join(futDir, 'src', 'main.fut'), 'main() {}\n');

    expect(hasProjectMarker(futDir)).toBe(false);

    const serverDir = makeTempDir('marker-server-');
    writeFileSync(path.join(serverDir, 'package.json'), JSON.stringify({ name: 'marker-host' }));
    const server = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      localLinkAutoStart: false,
      cwd: serverDir,
      port: 0,
      llm: new ScriptedMockLlm([]),
    });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.start()}`;

    const bad = await fetch(`${base}/api/project-markers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customProjectMarkers: 'not-an-array' }),
    });
    expect(bad.status).toBe(400);

    const savedRes = await fetch(`${base}/api/project-markers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        customProjectMarkers: [{ marker: '*.futlang', stack: ['futlang'], ignorePaths: ['.fut-cache'], testCommand: 'fut test' }],
      }),
    }).then((r) => r.json());
    expect(savedRes.ok).toBe(true);
    expect(loadWorkspaceSettings().customProjectMarkers).toHaveLength(1);

    expect(hasProjectMarker(futDir)).toBe(true);
    const browse = await fetch(`${base}/api/browse?path=${encodeURIComponent(futDir)}`).then((r) => r.json());
    expect(browse.isProject).toBe(true);
    expect(projectForCoding(projectsBase, 'update nova-app')).toBe(realpathSync(futDir));

    const futGuard = await ProjectGuard.detectAsync(futDir);
    expect(futGuard.lock.techStack).toContain('futlang');
    expect(futGuard.lock.ignorePaths).toContain('.fut-cache');
    expect(futGuard.lock.testCommand).toBe('fut test');
    expect(futGuard.lock.entrypoints).toContain('src/main.fut');

    updateWorkspaceSettings({ customProjectMarkers: [] });
    registerProjectMarkerRule({ marker: 'future-plugin.lock', stack: ['pluglang'] });
    const pluginDir = makeTempDir('plugin-marker-');
    writeFileSync(path.join(pluginDir, 'future-plugin.lock'), '');
    expect(ProjectGuard.detect(pluginDir).lock.techStack).toContain('pluglang');
  });
});

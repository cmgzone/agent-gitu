import { existsSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { HermesServer } from '../src/server/server.js';
import { createProject, ensureHermesHome, isDriveRoot, listProjects, projectsDir, registerProjectFolder, unregisterProjectFolder } from '../src/workspace/home.js';

let homeDir: string;

beforeEach(() => {
  homeDir = mkdtempSync(path.join(tmpdir(), 'hermes-home-'));
  // This suite verifies the legacy alias even when a test launcher provides
  // the preferred home variable to keep other tests away from owner data.
  vi.stubEnv('AGENT_GITU_HOME', undefined);
  vi.stubEnv('HERMES_HOME_DIR', homeDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Hermes home', () => {
  it('creates the full folder tree on first launch', () => {
    const home = ensureHermesHome();
    expect(home.root).toBe(homeDir);
    for (const dir of [home.root, home.projects, home.workspace, home.sessions, home.settings, home.cache]) {
      expect(existsSync(dir)).toBe(true);
    }
    expect(existsSync(path.join(homeDir, 'Projects'))).toBe(true);
    expect(existsSync(path.join(homeDir, 'Settings'))).toBe(true);
    expect(existsSync(path.join(homeDir, 'Workspace', 'package.json'))).toBe(true);
    expect(ProjectGuard.detect(home.workspace).lock.repoRoot).toBe(home.workspace);
  });

  it('memoizes repeated calls and does not rewrite Workspace/package.json unnecessarily', () => {
    const first = ensureHermesHome();
    const marker = path.join(first.workspace, 'package.json');
    utimesSync(marker, 1000, 1000);
    const stamped = statSync(marker).mtimeMs;
    const second = ensureHermesHome();
    expect(second).toEqual(first);
    expect(statSync(marker).mtimeMs).toBe(stamped);
  });

  it('creates new projects under Projects with a detectable package.json', () => {
    const first = createProject('My Cool Project');
    expect(first.path).toBe(path.join(homeDir, 'Projects', 'my-cool-project'));
    expect(existsSync(path.join(first.path, 'package.json'))).toBe(true);
    const lock = ProjectGuard.detect(first.path).lock;
    expect(lock.repoRoot).toBe(first.path);

    const second = createProject('My Cool Project');
    expect(second.name).toBe('my-cool-project-2');
  });

  it('defaults the projects dir to <home>/Projects and rejects drive roots', () => {
    expect(projectsDir()).toBe(path.join(homeDir, 'Projects'));
    expect(isDriveRoot('C:\\')).toBe(true);
    expect(isDriveRoot(path.join(homeDir, 'Projects'))).toBe(false);
  });

  it('lists real project folders even before their first session, excluding files and hidden folders', () => {
    const second = createProject('second'), first = createProject('first');
    mkdirSync(path.join(projectsDir(), '.metadata'));
    writeFileSync(path.join(projectsDir(), 'notes.txt'), 'Not a project');
    expect(listProjects()).toEqual([first, second]);
  });
});

describe('home API', () => {
  it('creates projects over HTTP and manages the workspace location', async () => {
    const server = new HermesServer({ passwordRequired: false, cwd: homeDir, port: 0, llm: new ScriptedMockLlm([]) });
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;
    try {
      const home = await fetch(`${base}/api/home`).then((r) => r.json());
      expect(home.projectsPath).toBe(path.join(homeDir, 'Projects'));

      const created = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'demo app' }),
      }).then((r) => r.json());
      expect(created.path).toBe(path.join(homeDir, 'Projects', 'demo-app'));
      expect(existsSync(path.join(created.path, 'package.json'))).toBe(true);
      const listed = await fetch(`${base}/api/projects`).then((r) => r.json());
      expect(listed.projects).toEqual([created]);

      const bad = await fetch(`${base}/api/home/workspace`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectsPath: 'C:\\' }),
      });
      expect(bad.status).toBe(400);

      const custom = path.join(homeDir, 'MyProjects');
      const moved = await fetch(`${base}/api/home/workspace`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectsPath: custom }),
      }).then((r) => r.json());
      expect(moved.projectsPath).toBe(custom);
      expect(existsSync(custom)).toBe(true);
      const customProject = createProject('new location');
      const customList = await fetch(`${base}/api/projects`).then((r) => r.json());
      expect(customList.projects).toEqual([customProject]);

      const localRepo = path.join(homeDir, 'existing-local-app');
      mkdirSync(localRepo, { recursive: true });
      writeFileSync(path.join(localRepo, 'README.md'), '# local');
      const registeredRes = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: localRepo, name: 'Local Repo' }),
      });
      expect(registeredRes.status).toBe(200);
      const registered = await registeredRes.json();
      expect(registered).toEqual({ path: localRepo, name: 'Local Repo', external: true });
      const withLocal = await fetch(`${base}/api/projects`).then((r) => r.json());
      expect(withLocal.projects).toContainEqual(registered);

      // Deleting an external registered project removes registration but never deletes user files
      const delRes = await fetch(`${base}/api/projects`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: localRepo, deleteFiles: false }),
      });
      expect(delRes.status).toBe(200);
      expect(existsSync(path.join(localRepo, 'README.md'))).toBe(true);
      const afterDel = await fetch(`${base}/api/projects`).then((r) => r.json());
      expect(afterDel.projects).not.toContainEqual(registered);

      expect(() => registerProjectFolder('relative/path')).toThrow();
      expect(() => registerProjectFolder('C:\\')).toThrow();
      expect(unregisterProjectFolder(localRepo)).toBe(false);
    } finally {
      await server.stop();
    }
  });
});

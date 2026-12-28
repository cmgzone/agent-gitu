import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ConnectionRegistry } from '../src/connections/connections.js';
import { BackgroundCommandRegistry } from '../src/tools/tools.js';

const oldHome = process.env.AGENT_GITU_HOME;
const homes: string[] = [];

afterEach(() => {
  if (oldHome === undefined) delete process.env.AGENT_GITU_HOME;
  else process.env.AGENT_GITU_HOME = oldHome;
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

it('injects a saved GitHub token into shell commands as GITHUB_TOKEN and GH_TOKEN', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'gitu-github-shell-'));
  homes.push(home);
  process.env.AGENT_GITU_HOME = home;

  const registry = new ConnectionRegistry();
  registry.save({
    label: 'GitHub',
    provider: 'github',
    baseUrl: 'https://api.github.com',
    capabilities: ['repositories.read'],
    operations: [{ id: 'validate', label: 'Validate', capability: 'repositories.read', method: 'GET', path: '/user', risk: 'read' }],
    token: 'ghp_shell_test_1234567890',
  });

  const probe = path.join(home, 'print-github-token.cjs');
  writeFileSync(
    probe,
    "process.stdout.write((process.env.GITHUB_TOKEN || '') + '|' + (process.env.GH_TOKEN || ''));",
  );
  const command = process.platform === 'win32'
    ? `& "${process.execPath}" "${probe}"`
    : `"${process.execPath}" "${probe}"`;
  const result = await new BackgroundCommandRegistry().run(command, home, { waitMs: 5000, timeoutMs: 15000 });

  expect(result.ok, result.output).toBe(true);
  expect(result.output).toContain('ghp_shell_test_1234567890|ghp_shell_test_1234567890');
}, 30000);

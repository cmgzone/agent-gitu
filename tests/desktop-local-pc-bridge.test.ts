import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostDesktopManager, RemoteLocalLinkHostDesktopBackend } from '../src/cowork/host-desktop.js';
import { LocalLinkHub } from '../src/peer/local-link-hub.js';
import { GituServer } from '../src/server/server.js';

const { createLocalPcBridge } = createRequire(import.meta.url)('../desktop/local-pc-bridge.cjs');

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeMockDesktopWorker() {
  const inputCalls: Array<Record<string, unknown>> = [];
  return {
    supported: true,
    platform: process.platform,
    inputCalls,
    ping: vi.fn(async () => ({
      ready: true,
      monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
      cursor: { x: 100, y: 200, escDown: false },
    })),
    capture: vi.fn(async () => ({
      originX: 0,
      originY: 0,
      captureWidth: 1920,
      captureHeight: 1080,
      width: 1280,
      height: 720,
      scaleX: 1.5,
      scaleY: 1.5,
      mode: 'screen' as const,
      base64: Buffer.from('fake-jpeg').toString('base64'),
      mimeType: 'image/jpeg',
      cursor: { x: 100, y: 200, escDown: false },
      monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
    })),
    listWindows: vi.fn(async () => ({
      windows: [{ hwnd: 101, title: 'Editor', className: 'Win', pid: 999, processName: 'code', minimized: false, active: true, bounds: { x: 0, y: 0, width: 800, height: 600 } }],
      monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
    })),
    focusWindow: vi.fn(async () => ({
      window: { hwnd: 101, title: 'Editor', className: 'Win', pid: 999, processName: 'code', minimized: false, active: true, bounds: { x: 0, y: 0, width: 800, height: 600 } },
      cursor: { x: 120, y: 220, escDown: false },
    })),
    uiTree: vi.fn(async () => ({ window: null, count: 0, truncated: false, elements: [] })),
    clickElement: vi.fn(async () => { throw new Error('use coordinates'); }),
    input: vi.fn(async (opts: Record<string, unknown>) => {
      inputCalls.push(opts);
      return { cursor: { x: 300, y: 400, escDown: false } };
    }),
    cursor: vi.fn(async () => ({ cursor: { x: 100, y: 200, escDown: false }, activeWindow: null })),
    dispose: vi.fn(async () => {}),
  };
}

describe('desktop local-pc companion bridge', () => {
  it('auto-pairs with a Cloud GituServer and executes files, commands, URLs, and security boundaries', async () => {
    const cloudRoot = mkdtempSync(path.join(os.tmpdir(), 'gitu-cloud-srv-'));
    const pcRoot = mkdtempSync(path.join(os.tmpdir(), 'gitu-pc-home-'));
    tempDirs.push(cloudRoot, pcRoot);

    const cloudSettings = path.join(cloudRoot, 'Settings');
    const cloudWorkspace = path.join(cloudRoot, 'Workspace');
    const cloudSessions = path.join(cloudRoot, 'Sessions');
    const cloudCwd = path.join(cloudRoot, 'Project');
    const cloudCowork = path.join(cloudRoot, 'Cowork', 'cowork.json');
    for (const d of [cloudSettings, cloudWorkspace, cloudSessions, cloudCwd]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(cloudCwd, 'package.json'), JSON.stringify({ name: 'cloud-test', private: true }));

    const server = new GituServer({
      host: '127.0.0.1',
      port: 0,
      cwd: cloudCwd,
      passwordRequired: false,
      autoInstallLsp: false,
      localLinkSettingsDir: cloudSettings,
      localLinkWorkspaceDir: cloudWorkspace,
      localLinkForbiddenDirs: [cloudSettings, cloudSessions],
      localLinkAutoStart: false,
      coworkStorePath: cloudCowork,
    });
    const port = await server.start();
    cleanups.push(() => server.stop());
    const cloudOrigin = `http://127.0.0.1:${port}`;

    const openedUrls: string[] = [];
    const mockWorker = makeMockDesktopWorker();
    const pcWorkspace = path.join(pcRoot, 'Workspace');
    const pcExtraFolder = path.join(pcRoot, 'Docs');
    const pcSettings = path.join(pcRoot, 'Settings');
    mkdirSync(pcWorkspace, { recursive: true });
    mkdirSync(pcExtraFolder, { recursive: true });
    mkdirSync(pcSettings, { recursive: true });
    writeFileSync(path.join(pcSettings, 'secret.json'), '{"secret":"no"}');

    const bridge = createLocalPcBridge({
      getConfigPath: () => path.join(pcRoot, 'desktop-local-pc-bridge.json'),
      getDefaultHome: () => pcRoot,
      openUrlImpl: async (url: string) => { openedUrls.push(url); },
      desktopWorker: mockWorker,
    });
    cleanups.push(() => bridge.dispose());

    const pairRes = await bridge.ensureAutoPaired(cloudOrigin, (...args: Parameters<typeof fetch>) => fetch(...args));
    expect(pairRes.ok).toBe(true);
    expect(pairRes.status.connected).toBe(true);
    expect(pairRes.status.policy.allowScreenControl).toBe(true);

    // Re-running ensureAutoPaired reuses existing peer cleanly.
    const reuseRes = await bridge.ensureAutoPaired(cloudOrigin, (...args: Parameters<typeof fetch>) => fetch(...args));
    expect(reuseRes.ok).toBe(true);
    expect(reuseRes.reused).toBe(true);

    const statusRes = await fetch(`${cloudOrigin}/api/local-link/status`);
    const statusJson = await statusRes.json() as { hub: { peers: Array<{ id: string; online: boolean; policy?: { allowScreenControl?: boolean } }> } };
    expect(statusJson.hub.peers).toHaveLength(1);
    expect(statusJson.hub.peers[0]?.online).toBe(true);
    expect(statusJson.hub.peers[0]?.policy?.allowScreenControl).toBe(true);

    const testRes = await fetch(`${cloudOrigin}/api/local-link/test`, {
      method: 'POST',
      headers: { origin: cloudOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    const testJson = await testRes.json() as { ok: boolean; data?: { screenControlSupported?: boolean } };
    expect(testJson.ok).toBe(true);
    expect(testJson.data?.screenControlSupported).toBe(true);

    // Write & read in workspace, add extra folder, open URL, run command, deny protected settings
    const writeOut = await bridge.executeAction('write_file', { path: 'hello.txt', content: 'hello cloud' });
    expect(writeOut.ok).toBe(true);
    expect(readFileSync(path.join(pcWorkspace, 'hello.txt'), 'utf8')).toBe('hello cloud');

    const readOut = await bridge.executeAction('read_file', { path: 'hello.txt' });
    expect(readOut.ok).toBe(true);
    expect(readOut.output).toContain('hello cloud');

    bridge.addFolder(pcExtraFolder);
    const dropOut = await bridge.executeAction('drop_file', {
      path: path.join(pcExtraFolder, 'note.md'),
      content: 'dropped note',
    });
    expect(dropOut.ok).toBe(true);
    const pullOut = await bridge.executeAction('pull_file', {
      path: path.join(pcExtraFolder, 'note.md'),
    });
    expect(pullOut.ok).toBe(true);
    expect(pullOut.data?.textPreview).toBe('dropped note');

    const deniedSecret = await bridge.executeAction('read_file', {
      path: path.join(pcSettings, 'secret.json'),
    });
    expect(deniedSecret.ok).toBe(false);
    expect(deniedSecret.error).toContain('Access denied');

    const urlOut = await bridge.executeAction('open_url', { url: 'https://example.com' });
    expect(urlOut.ok).toBe(true);
    expect(openedUrls).toEqual(['https://example.com/']);

    const cmdOut = await bridge.executeAction('run_command', { command: 'echo companion-ok' });
    expect(cmdOut.ok).toBe(true);
    expect(cmdOut.output).toContain('companion-ok');
  });

  it('routes Cloud HostDesktopManager screen/mouse/keyboard calls through RemoteLocalLinkHostDesktopBackend', async () => {
    const hubDir = mkdtempSync(path.join(os.tmpdir(), 'gitu-hub-remote-'));
    const pcRoot = mkdtempSync(path.join(os.tmpdir(), 'gitu-pc-remote-'));
    tempDirs.push(hubDir, pcRoot);
    mkdirSync(path.join(pcRoot, 'Workspace'), { recursive: true });

    const hub = new LocalLinkHub(hubDir);
    cleanups.push(() => hub.close());

    const httpServer = createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/api/local-link/status' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ hub: hub.status() }));
        return;
      }
      if (url.pathname === '/api/local-link/pair-code' && req.method === 'POST') {
        const hostOrigin = `http://127.0.0.1:${(httpServer.address() as { port: number }).port}`;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...hub.createPairCode(hostOrigin) }));
        return;
      }
      if (url.pathname === '/api/local-link/pair' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const redeemed = hub.redeemPairCode(body, '127.0.0.1');
        res.writeHead(redeemed.ok ? 200 : redeemed.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(redeemed));
        return;
      }
      res.writeHead(404).end();
    });
    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== '/api/local-link/ws') {
        socket.destroy();
        return;
      }
      const peer = hub.authenticateUpgrade(req);
      if (!peer) {
        socket.destroy();
        return;
      }
      hub.handleUpgrade(req, socket, head, peer);
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise<void>((resolve) => httpServer.close(() => resolve())));

    const cloudOrigin = `http://127.0.0.1:${(httpServer.address() as { port: number }).port}`;
    const mockWorker = makeMockDesktopWorker();
    const bridge = createLocalPcBridge({
      getConfigPath: () => path.join(pcRoot, 'desktop-local-pc-bridge.json'),
      getDefaultHome: () => pcRoot,
      desktopWorker: mockWorker,
    });
    cleanups.push(() => bridge.dispose());

    const remoteBackend = new RemoteLocalLinkHostDesktopBackend(hub);
    const hostDesktop = new HostDesktopManager(remoteBackend, process.pid, { mouseGuard: false });
    cleanups.push(() => hostDesktop.dispose());

    expect(hostDesktop.supported).toBe(false);

    await bridge.ensureAutoPaired(cloudOrigin, (...args: Parameters<typeof fetch>) => fetch(...args));
    await vi.waitFor(() => expect(hub.hasScreenControlPeer()).toBe(true));
    expect(hostDesktop.supported).toBe(true);

    const shot = await hostDesktop.agentScreenshot('agent-1', {}, undefined, 'Coder');
    expect(shot.ok).toBe(true);
    expect(shot.image).toContain('data:image/jpeg;base64,');
    expect(mockWorker.capture).toHaveBeenCalled();

    const clickOut = await hostDesktop.agentInput('agent-1', 'Coder', { action: 'click', x: 100, y: 120 });
    expect(clickOut.ok).toBe(true);
    expect(mockWorker.inputCalls.length).toBeGreaterThan(0);

    // Disabling allowScreenControl dynamically disables remote HostDesktop support.
    bridge.updatePolicy({ allowScreenControl: false });
    await vi.waitFor(() => expect(hub.hasScreenControlPeer()).toBe(false));
    expect(hostDesktop.supported).toBe(false);
  });
});

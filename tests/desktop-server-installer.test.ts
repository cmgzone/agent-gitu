import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const {
  resolveInstalledServer,
  installLocalServer,
} = createRequire(import.meta.url)('../desktop/server-installer.cjs');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function createSampleServerArchive(version: string) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'gitu-srv-pkg-'));
  tempDirs.push(work);
  const label = `agent-gitu-${version}-${process.platform}-${process.arch}`;
  const root = path.join(work, label);
  mkdirSync(path.join(root, 'app', 'dist', 'server'), { recursive: true });
  mkdirSync(path.join(root, 'runtime', process.platform === 'win32' ? '.' : 'bin'), { recursive: true });
  writeFileSync(path.join(root, 'app', 'dist', 'server', 'server.js'), 'export class GituServer {}\n');
  writeFileSync(path.join(root, 'app', 'package.json'), JSON.stringify({ name: 'agent-gitu', version }));
  const nodePlaceholder = process.platform === 'win32'
    ? path.join(root, 'runtime', 'node.exe')
    : path.join(root, 'runtime', 'bin', 'node');
  writeFileSync(nodePlaceholder, 'stub');

  const archivePath = path.join(work, `${label}.tar.gz`);
  execFileSync('tar', ['-czf', archivePath, '-C', work, label], { windowsHide: true });

  const hash = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
  return { label, archivePath, hash };
}

describe('desktop on-demand server installer', () => {
  it('prefers bundled server when dist/server/server.js exists unless forced to download', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gitu-srv-resolve-'));
    tempDirs.push(dir);
    const appRoot = path.join(dir, 'app');
    const installDir = path.join(dir, 'ServerInstall');
    mkdirSync(path.join(appRoot, 'dist', 'server'), { recursive: true });
    writeFileSync(path.join(appRoot, 'dist', 'server', 'server.js'), '// bundled');

    const bundled = resolveInstalledServer({
      appRoot,
      env: { AGENT_GITU_SERVER_DIR: installDir },
      appVersion: '0.4.18',
    });
    expect(bundled).toMatchObject({
      installed: true,
      source: 'bundled',
      serverRoot: path.resolve(appRoot),
    });

    const forcedMissing = resolveInstalledServer({
      appRoot,
      env: { AGENT_GITU_SERVER_DIR: installDir, AGENT_GITU_FORCE_DOWNLOAD_SERVER: '1' },
      appVersion: '0.4.18',
    });
    expect(forcedMissing).toMatchObject({
      installed: false,
      installDir: path.resolve(installDir),
    });
  });

  it('downloads, verifies SHA-256, extracts, and records current.json', async () => {
    const { label, archivePath, hash } = await createSampleServerArchive('0.4.18');
    const installDir = mkdtempSync(path.join(os.tmpdir(), 'gitu-srv-inst-'));
    tempDirs.push(installDir);

    const server = createServer((req, res) => {
      if (req.url === '/server.tar.gz') {
        const bytes = readFileSync(archivePath);
        res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': String(bytes.length) });
        createReadStream(archivePath).pipe(res);
        return;
      }
      if (req.url === '/server.tar.gz.sha256') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(`${hash}  ${label}.tar.gz\n`);
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const stages: string[] = [];
      const installed = await installLocalServer({
        appVersion: '0.4.18',
        installDir,
        env: {
          AGENT_GITU_SERVER_DIR: installDir,
          AGENT_GITU_SERVER_ARCHIVE_URL: `http://127.0.0.1:${port}/server.tar.gz`,
          AGENT_GITU_SERVER_SHA256_URL: `http://127.0.0.1:${port}/server.tar.gz.sha256`,
        },
        onProgress: (p: { stage: string }) => { stages.push(p.stage); },
      });

      expect(installed.installed).toBe(true);
      expect(installed.source).toBe('downloaded');
      expect(installed.version).toBe('0.4.18');
      expect(existsSync(path.join(installed.serverRoot, 'dist', 'server', 'server.js'))).toBe(true);
      expect(stages).toContain('downloading');
      expect(stages).toContain('verifying');
      expect(stages).toContain('extracting');
      expect(stages).toContain('ready');

      const resolved = resolveInstalledServer({
        appRoot: path.join(installDir, 'nonexistent-thin-app'),
        env: { AGENT_GITU_SERVER_DIR: installDir },
      });
      expect(resolved).toMatchObject({
        installed: true,
        source: 'downloaded',
        serverRoot: installed.serverRoot,
        version: '0.4.18',
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects checksum mismatches and supports AbortSignal cancellation', async () => {
    const { archivePath } = await createSampleServerArchive('0.4.18');
    const installDir = mkdtempSync(path.join(os.tmpdir(), 'gitu-srv-bad-'));
    tempDirs.push(installDir);

    const server = createServer((req, res) => {
      if (req.url === '/server.tar.gz') {
        res.writeHead(200, { 'content-type': 'application/gzip' });
        createReadStream(archivePath).pipe(res);
        return;
      }
      if (req.url === '/server.tar.gz.sha256') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(`${'0'.repeat(64)}  bad.tar.gz\n`);
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      await expect(
        installLocalServer({
          appVersion: '0.4.18',
          installDir,
          env: {
            AGENT_GITU_SERVER_ARCHIVE_URL: `http://127.0.0.1:${port}/server.tar.gz`,
            AGENT_GITU_SERVER_SHA256_URL: `http://127.0.0.1:${port}/server.tar.gz.sha256`,
          },
        }),
      ).rejects.toThrow(/checksum mismatch/i);

      const abort = new AbortController();
      abort.abort();
      await expect(
        installLocalServer({
          appVersion: '0.4.18',
          installDir,
          signal: abort.signal,
          env: {
            AGENT_GITU_SERVER_ARCHIVE_URL: `http://127.0.0.1:${port}/server.tar.gz`,
            AGENT_GITU_SERVER_SHA256_URL: `http://127.0.0.1:${port}/server.tar.gz.sha256`,
          },
        }),
      ).rejects.toThrow(/cancelled/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

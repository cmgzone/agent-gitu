import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProjectThumbnail, inspectProjectPreview, readProjectPreviewAsset } from '../src/server/project-preview.js';

const tempDirs: string[] = [];

function makeTempProject(name: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), `gitu-preview-${name}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('project-preview', () => {
  it('prefers the latest agent-captured output screenshot from project sessions', () => {
    const dir = makeTempProject('shot');
    const shotPath = path.join(dir, 'captured.png');
    writeFileSync(shotPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    const info = inspectProjectPreview(dir, [
      {
        runId: 'run-123',
        projectPath: dir,
        updatedAt: '2026-12-22T12:00:00Z',
        files: [
          {
            id: 'file-9',
            runId: 'run-123',
            name: 'browser-shot.png',
            mime: 'image/png',
            kind: 'output',
            createdAt: '2026-12-22T12:00:00Z',
            path: shotPath,
          },
        ],
      },
    ]);

    expect(info.previewKind).toBe('screenshot');
    expect(info.previewUrl).toBe('/api/runs/run-123/files/file-9?inline=1');

    const thumb = buildProjectThumbnail(dir, [
      {
        runId: 'run-123',
        projectPath: dir,
        files: [
          {
            id: 'file-9',
            runId: 'run-123',
            name: 'browser-shot.png',
            mime: 'image/png',
            kind: 'output',
            createdAt: '2026-12-22T12:00:00Z',
            path: shotPath,
          },
        ],
      },
    ]);
    expect(thumb.mime).toBe('image/png');
    expect(thumb.body.length).toBe(8);
  });

  it('extracts HTML site metadata and serves sanitized sandbox preview HTML', () => {
    const dir = makeTempProject('site');
    writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head><title>Pikpam Landing</title><meta name="theme-color" content="#ff6b35"><link rel="stylesheet" href="./styles.css"></head><body><nav><a href="#home">Home</a><a href="#pricing">Pricing</a></nav><h1>Build apps fast</h1><script>alert(1)</script></body></html>`,
    );
    writeFileSync(path.join(dir, 'styles.css'), `body { background: #ffffff; }`);

    const info = inspectProjectPreview(dir, []);
    expect(info.previewKind).toBe('html');
    expect(info.appTitle).toBe('Pikpam Landing');
    expect(info.livePreviewUrl).toContain('/api/projects/preview?path=');

    const svg = buildProjectThumbnail(dir, []);
    expect(svg.mime).toContain('image/svg+xml');
    expect(svg.body.toString('utf8')).toContain('Pikpam Landing');
    expect(svg.body.toString('utf8')).toContain('#ff6b35');

    const htmlAsset = readProjectPreviewAsset(dir);
    expect(htmlAsset?.isHtml).toBe(true);
    const htmlStr = htmlAsset?.body.toString('utf8') ?? '';
    expect(htmlStr).not.toContain('<script>');
    expect(htmlStr).toContain('/api/projects/preview?path=');
    expect(htmlStr).toContain('asset=styles.css');

    const cssAsset = readProjectPreviewAsset(dir, 'styles.css');
    expect(cssAsset?.mime).toContain('text/css');
    expect(readProjectPreviewAsset(dir, '../secret.css')).toBeNull();
  });

  it('renders a mobile phone preview card for Flutter/Expo/Android projects', () => {
    const dir = makeTempProject('mobile');
    mkdirSync(path.join(dir, 'app'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'shop-app', description: 'Mobile storefront', dependencies: { expo: '^52.0.0' } }));

    const info = inspectProjectPreview(dir, []);
    expect(info.previewKind).toBe('card');
    expect(info.stackLabel).toBe('Expo / React Native');

    const svg = buildProjectThumbnail(dir, []);
    expect(svg.mime).toContain('image/svg+xml');
    expect(svg.body.toString('utf8')).toContain('Expo / React Native');
    expect(svg.body.toString('utf8')).toContain('Mobile storefront');
  });

  it('uses latest browseshot data URL from session events as project screenshot thumbnail', () => {
    const dir = makeTempProject('browseshot');
    const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const sessions = [
      {
        runId: 'run-shot',
        projectPath: dir,
        updatedAt: '2026-12-22T15:00:00Z',
        events: [{ text: `browseshot data:image/png;base64,${pngBase64}`, t: '2026-12-22T15:00:00Z' }],
      },
    ];
    const info = inspectProjectPreview(dir, sessions);
    expect(info.previewKind).toBe('screenshot');
    expect(info.previewUrl).toContain('/api/projects/thumbnail?path=');

    const thumb = buildProjectThumbnail(dir, sessions);
    expect(thumb.mime).toBe('image/png');
    expect(thumb.body.length).toBe(8);
  });
});

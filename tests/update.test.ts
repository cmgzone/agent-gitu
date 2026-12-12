import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import {
  buildUpdateInfo,
  classifyUpdateAsset,
  compareVersions,
  createUpdateRoute,
  isNewerVersion,
  normalizeVersion,
  releaseFromGitHubPayload,
} from '../src/server/routes/update.js';

function createRequest(method = 'GET'): IncomingMessage {
  return { method } as IncomingMessage;
}

function createResponse() {
  const headers: Record<string, string> = {};
  let status = 0;
  let body = '';
  const res = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
    },
    writeHead(nextStatus: number, nextHeaders?: Record<string, string>) {
      status = nextStatus;
      if (nextHeaders) {
        for (const [key, value] of Object.entries(nextHeaders)) {
          headers[key.toLowerCase()] = value;
        }
      }
      return res;
    },
    end(chunk?: string) {
      body = chunk ?? '';
    },
  };
  return {
    res: res as unknown as ServerResponse,
    get status() {
      return status;
    },
    get body() {
      return body;
    },
    headers,
  };
}

function parseBody(response: { body: string }) {
  return JSON.parse(response.body) as {
    currentVersion: string;
    latestVersion: string | null;
    updateAvailable: boolean;
    releaseUrl: string | null;
    assets: unknown[];
    error?: string;
  };
}

describe('version comparison', () => {
  it('orders semantic versions numerically', () => {
    expect(compareVersions('0.4.16', '0.4.15')).toBe(1);
    expect(compareVersions('0.4.15', '0.4.16')).toBe(-1);
    expect(compareVersions('v0.4.15', '0.4.15')).toBe(0);
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0-beta.2')).toBe(1);
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1);
  });

  it('only flags a genuinely newer version', () => {
    expect(isNewerVersion('0.4.16', '0.4.15')).toBe(true);
    expect(isNewerVersion('0.4.15', '0.4.15')).toBe(false);
    expect(isNewerVersion('0.4.14', '0.4.15')).toBe(false);
    expect(normalizeVersion('v0.5.0')).toBe('0.5.0');
  });
});

describe('release asset classification', () => {
  it('maps installer names to platform and kind', () => {
    expect(classifyUpdateAsset('Agent-Gitu-Setup-0.4.16.exe')).toEqual({
      platform: 'windows',
      kind: 'installer',
    });
    expect(classifyUpdateAsset('Agent-Gitu-Portable-0.4.16.exe')).toEqual({
      platform: 'windows',
      kind: 'portable',
    });
    expect(classifyUpdateAsset('Agent-Gitu-0.4.16-x86_64.AppImage')).toEqual({
      platform: 'linux',
      kind: 'appimage',
    });
    expect(classifyUpdateAsset('agent-gitu_0.4.16_amd64.deb')).toEqual({
      platform: 'linux',
      kind: 'package',
    });
    expect(classifyUpdateAsset('Agent-Gitu-0.4.16.dmg')).toEqual({
      platform: 'macos',
      kind: 'installer',
    });
  });
});

describe('GitHub release parsing', () => {
  it('keeps valid assets and ignores malformed entries', () => {
    const release = releaseFromGitHubPayload({
      tag_name: 'v0.4.16',
      name: 'Agent Gitu 0.4.16',
      html_url: 'https://github.com/cmgzone/agent-gitu/releases/tag/v0.4.16',
      body: '- Faster updates',
      published_at: '2026-12-12T00:00:00Z',
      assets: [
        {
          name: 'Agent-Gitu-Setup-0.4.16.exe',
          browser_download_url: 'https://example.com/setup.exe',
          size: 10,
        },
        {
          name: 'Agent-Gitu-0.4.16-x86_64.AppImage',
          browser_download_url: 'https://example.com/app.AppImage',
          size: 20,
        },
        { name: '', browser_download_url: 'https://example.com/nope' },
        { name: 'notes.txt' },
      ],
    });
    expect(release?.tag).toBe('v0.4.16');
    expect(release?.name).toBe('Agent Gitu 0.4.16');
    expect(release?.assets).toHaveLength(2);
    expect(release?.assets.map(asset => asset.platform)).toEqual([
      'windows',
      'linux',
    ]);
  });

  it('rejects payloads without a tag', () => {
    expect(releaseFromGitHubPayload(null)).toBeNull();
    expect(releaseFromGitHubPayload({})).toBeNull();
  });
});

describe('update info', () => {
  it('reports an update only when the release is newer', () => {
    const release = {
      tag: 'v0.4.16',
      url: 'https://github.com/cmgzone/agent-gitu/releases/tag/v0.4.16',
      assets: [],
    };
    const available = buildUpdateInfo('0.4.15', release);
    expect(available.updateAvailable).toBe(true);
    expect(available.latestVersion).toBe('0.4.16');

    const current = buildUpdateInfo('0.4.16', release);
    expect(current.updateAvailable).toBe(false);

    const failed = buildUpdateInfo('0.4.15', null, 'offline');
    expect(failed.updateAvailable).toBe(false);
    expect(failed.latestVersion).toBeNull();
    expect(failed.error).toBe('offline');
  });
});

describe('update route', () => {
  it('serves the payload and caches release lookups', async () => {
    const fetchLatestRelease = vi.fn(async () => ({
      release: {
        tag: 'v0.4.16',
        url: 'https://github.com/cmgzone/agent-gitu/releases/tag/v0.4.16',
        assets: [],
      },
    }));
    const route = createUpdateRoute({
      currentVersion: '0.4.15',
      fetchLatestRelease,
    });

    const first = createResponse();
    expect(
      await route(
        createRequest(),
        first.res,
        new URL('http://localhost/api/app/update'),
      ),
    ).toBe(true);
    expect(first.status).toBe(200);
    const payload = parseBody(first);
    expect(payload.currentVersion).toBe('0.4.15');
    expect(payload.latestVersion).toBe('0.4.16');
    expect(payload.updateAvailable).toBe(true);

    const second = createResponse();
    await route(
      createRequest(),
      second.res,
      new URL('http://localhost/api/app/update'),
    );
    expect(fetchLatestRelease).toHaveBeenCalledTimes(1);

    const forced = createResponse();
    await route(
      createRequest(),
      forced.res,
      new URL('http://localhost/api/app/update?refresh=1'),
    );
    expect(fetchLatestRelease).toHaveBeenCalledTimes(2);
  });

  it('reports an unreachable update service without failing the request', async () => {
    const route = createUpdateRoute({
      currentVersion: '0.4.15',
      fetchLatestRelease: async () => ({
        release: null,
        error: 'Could not reach the update service.',
      }),
    });
    const response = createResponse();
    await route(
      createRequest(),
      response.res,
      new URL('http://localhost/api/app/update'),
    );
    expect(response.status).toBe(200);
    const payload = parseBody(response);
    expect(payload.updateAvailable).toBe(false);
    expect(payload.latestVersion).toBeNull();
    expect(payload.error).toBe('Could not reach the update service.');
  });

  it('ignores unrelated paths', async () => {
    const fetchLatestRelease = vi.fn(async () => ({ release: null }));
    const route = createUpdateRoute({
      currentVersion: '0.4.15',
      fetchLatestRelease,
    });
    const response = createResponse();
    expect(
      await route(
        createRequest(),
        response.res,
        new URL('http://localhost/healthz'),
      ),
    ).toBe(false);
    expect(fetchLatestRelease).not.toHaveBeenCalled();
  });

  it('rejects non-read methods', async () => {
    const route = createUpdateRoute({
      currentVersion: '0.4.15',
      fetchLatestRelease: async () => ({ release: null }),
    });
    const response = createResponse();
    expect(
      await route(
        createRequest('POST'),
        response.res,
        new URL('http://localhost/api/app/update'),
      ),
    ).toBe(true);
    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe('GET, HEAD');
  });
});

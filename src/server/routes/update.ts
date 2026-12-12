import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { UpdateAssetInfo, UpdateAssetKind, UpdateAssetPlatform, UpdateCheckInfo } from '../../shared/update-info.js';

/**
 * Update check for the desktop/UI app.
 *
 * The server compares the running package version with the latest GitHub
 * release and exposes the result at GET /api/app/update. The in-app prompt
 * polls that endpoint and links the user to the matching download asset.
 */

export const UPDATE_REPOSITORY = 'cmgzone/agent-gitu';
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPOSITORY}/releases`;

const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`;
const LATEST_RELEASE_PAGE_URL = `https://github.com/${UPDATE_REPOSITORY}/releases/latest`;
const REQUEST_TIMEOUT_MS = 8_000;

export interface LatestRelease {
  tag: string;
  url: string;
  assets: UpdateAssetInfo[];
  name?: string;
  notes?: string;
  publishedAt?: string;
}

export interface LatestReleaseResult {
  release: LatestRelease | null;
  error?: string;
}

export interface UpdateRouteDeps {
  currentVersion?: string;
  fetchLatestRelease?: () => Promise<LatestReleaseResult>;
  now?: () => number;
  successCacheMs?: number;
  failureCacheMs?: number;
}

export interface UpdateRouteHandler {
  (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  clearCache(): void;
}

interface ParsedVersion {
  core: number[];
  prerelease: string[];
}

interface GitHubReleasePayload {
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  body?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

function readAppVersion(): string {
  try {
    const raw = readFileSync(new URL('../../../package.json', import.meta.url), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version ? parsed.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function normalizeVersion(tag: string): string {
  return tag.trim().replace(/^v/i, '');
}

export function parseVersion(value: string): ParsedVersion | null {
  const withoutBuild = value.trim().replace(/^v/i, '').split('+')[0] ?? '';
  const match = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/.exec(withoutBuild);
  const corePart = match?.[1];
  if (!corePart) return null;
  const prereleasePart = match?.[2];
  return {
    core: corePart.split('.').map(part => Number(part)),
    prerelease: prereleasePart ? prereleasePart.split('.') : [],
  };
}

/** Standard semver ordering: negative, zero, or positive. */
export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return 0;
  const coreLength = Math.max(a.core.length, b.core.length);
  for (let index = 0; index < coreLength; index += 1) {
    const diff = (a.core[index] ?? 0) - (b.core[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const prereleaseLength = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < prereleaseLength; index += 1) {
    const partA = a.prerelease[index];
    const partB = b.prerelease[index];
    if (partA === undefined) return -1;
    if (partB === undefined) return 1;
    if (partA === partB) continue;
    const numericA = /^\d+$/.test(partA);
    const numericB = /^\d+$/.test(partB);
    if (numericA && numericB) return Number(partA) > Number(partB) ? 1 : -1;
    if (numericA) return -1;
    if (numericB) return 1;
    return partA > partB ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export function classifyUpdateAsset(name: string): { platform: UpdateAssetPlatform; kind: UpdateAssetKind } {
  const lower = name.toLowerCase();
  if (lower.endsWith('.appimage')) return { platform: 'linux', kind: 'appimage' };
  if (lower.endsWith('.deb') || lower.endsWith('.rpm') || lower.endsWith('.snap')) {
    return { platform: 'linux', kind: 'package' };
  }
  if (lower.endsWith('.dmg') || lower.endsWith('.pkg')) return { platform: 'macos', kind: 'installer' };
  if (lower.endsWith('.exe') || lower.endsWith('.msi')) {
    return { platform: 'windows', kind: lower.includes('portable') ? 'portable' : 'installer' };
  }
  if (lower.endsWith('.zip')) {
    if (lower.includes('mac') || lower.includes('darwin')) return { platform: 'macos', kind: 'archive' };
    if (lower.includes('linux')) return { platform: 'linux', kind: 'archive' };
    return { platform: 'windows', kind: 'archive' };
  }
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return { platform: 'linux', kind: 'archive' };
  return { platform: 'other', kind: 'other' };
}

export function releaseFromGitHubPayload(payload: unknown): LatestRelease | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as GitHubReleasePayload;
  const tag = typeof record.tag_name === 'string' ? record.tag_name.trim() : '';
  if (!tag) return null;
  const url =
    typeof record.html_url === 'string' && record.html_url
      ? record.html_url
      : `https://github.com/${UPDATE_REPOSITORY}/releases/tag/${encodeURIComponent(tag)}`;
  const assets: UpdateAssetInfo[] = [];
  if (Array.isArray(record.assets)) {
    for (const raw of record.assets) {
      if (!raw || typeof raw !== 'object') continue;
      const asset = raw as Record<string, unknown>;
      const name = typeof asset.name === 'string' ? asset.name : '';
      const downloadUrl = typeof asset.browser_download_url === 'string' ? asset.browser_download_url : '';
      if (!name || !downloadUrl) continue;
      assets.push({
        name,
        url: downloadUrl,
        size: typeof asset.size === 'number' ? asset.size : 0,
        ...classifyUpdateAsset(name),
      });
    }
  }
  return {
    tag,
    url,
    assets,
    name: typeof record.name === 'string' ? record.name : undefined,
    notes: typeof record.body === 'string' ? record.body : undefined,
    publishedAt: typeof record.published_at === 'string' ? record.published_at : undefined,
  };
}

export function buildUpdateInfo(
  currentVersion: string,
  release: LatestRelease | null,
  error?: string,
): UpdateCheckInfo {
  const latestVersion = release ? normalizeVersion(release.tag) : null;
  return {
    currentVersion,
    latestVersion,
    updateAvailable: latestVersion ? isNewerVersion(latestVersion, currentVersion) : false,
    releaseUrl: release?.url ?? null,
    releaseName: release?.name ?? null,
    notes: release?.notes ?? null,
    publishedAt: release?.publishedAt ?? null,
    assets: release?.assets ?? [],
    checkedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Agent-Gitu-Update-Check',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub responded with ${response.status}`);
  return await response.json();
}

async function fetchLatestRelease(): Promise<LatestReleaseResult> {
  try {
    const release = releaseFromGitHubPayload(await fetchJson(LATEST_RELEASE_API_URL));
    if (release) return { release };
  } catch {
    // Rate limited or offline API: fall back to the release page redirect.
  }
  try {
    const response = await fetch(LATEST_RELEASE_PAGE_URL, {
      headers: { 'User-Agent': 'Agent-Gitu-Update-Check' },
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const match = /\/releases\/tag\/([^/?#]+)/.exec(response.url);
    const tag = match?.[1] ? decodeURIComponent(match[1]) : '';
    if (tag) {
      return {
        release: {
          tag,
          url: `https://github.com/${UPDATE_REPOSITORY}/releases/tag/${encodeURIComponent(tag)}`,
          assets: [],
        },
      };
    }
  } catch {
    // Reported below.
  }
  return { release: null, error: 'Could not reach the update service.' };
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

export function createUpdateRoute(deps: UpdateRouteDeps = {}): UpdateRouteHandler {
  const now = deps.now ?? (() => Date.now());
  const currentVersion = deps.currentVersion ?? readAppVersion();
  const loadLatest = deps.fetchLatestRelease ?? fetchLatestRelease;
  const successCacheMs = deps.successCacheMs ?? 10 * 60_000;
  const failureCacheMs = deps.failureCacheMs ?? 60_000;
  let cached: { at: number; release: LatestRelease | null; error?: string } | null = null;
  let pending: Promise<LatestReleaseResult> | null = null;

  const load = async (force: boolean): Promise<LatestReleaseResult> => {
    const ttl = cached?.release ? successCacheMs : failureCacheMs;
    if (!force && cached && now() - cached.at < ttl) return cached;
    pending ??= loadLatest().finally(() => {
      pending = null;
    });
    const result = await pending;
    cached = { at: now(), release: result.release, ...(result.error ? { error: result.error } : {}) };
    return cached;
  };

  const handler = (async (req, res, url) => {
    if (url.pathname !== '/api/app/update') return false;
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
      return true;
    }
    const result = await load(url.searchParams.get('refresh') === '1');
    const info = buildUpdateInfo(currentVersion, result.release, result.error);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.writeHead(200);
    res.end(method === 'HEAD' ? undefined : JSON.stringify(info));
    return true;
  }) as UpdateRouteHandler;

  handler.clearCache = () => {
    cached = null;
  };
  return handler;
}

export const updateRoute = createUpdateRoute();

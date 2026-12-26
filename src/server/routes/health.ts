import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveServerVersion(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  for (const rel of ['../../package.json', '../../../package.json', '../package.json']) {
    try {
      const parsed = JSON.parse(readFileSync(path.resolve(dir, rel), 'utf8')) as {
        name?: unknown;
        version?: unknown;
      };
      if (parsed.name === 'agent-gitu' && typeof parsed.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      /* try next relative location */
    }
  }
  return '';
}

const SERVER_VERSION = resolveServerVersion();

/** Public liveness probe: intentionally excludes configuration and account data. */
export function healthRoute(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  if (path !== '/healthz') return false;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (SERVER_VERSION) {
    res.setHeader('X-Agent-Gitu-Version', SERVER_VERSION);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.writeHead(405);
    res.end(JSON.stringify({ error: 'Method not allowed.' }));
    return true;
  }
  res.writeHead(200);
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ status: 'ok', uptime: process.uptime() }));
  return true;
}

/**
 * Programmatic Tool Calling (`execute_code`) sandbox.
 *
 * Lets the model run an async JavaScript script in an isolated, env-scrubbed
 * Node child process that invokes Gitu's guarded tools via loopback JSON-RPC
 * (`await gitu.read_file(...)`, `await gitu.search_files(...)`, etc.).
 * Multi-step inspection or batch-processing loops collapse into ONE inference
 * turn while only the script's distilled stdout enters the conversation.
 *
 * Security invariants:
 *  1. Every RPC tool call routes through the host's guarded dispatcher
 *     (ProjectGuard, PolicyEngine, Cowork capability switches). The sandbox
 *     never widens permissions.
 *  2. The child process receives a strict allowlist of OS env vars — never
 *     API keys, tokens, or Gitu secrets.
 *  3. The loopback RPC server binds strictly to 127.0.0.1 on an ephemeral port
 *     and requires a per-invocation 256-bit bearer token.
 *  4. Execution is bounded by timeout, AbortSignal, max RPC calls, and
 *     head+tail stdout truncation (with spill-to-cache for full recovery).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { ToolResult } from '../types.js';
import { ensureGituHome } from '../workspace/home.js';

export const SANDBOX_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'read_file',
  'list_files',
  'search_files',
  'write_file',
  'apply_edit',
  'web_search',
  'web_fetch',
  'session_search',
  'run_command',
]);

export const DEFAULT_EXECUTE_CODE_TIMEOUT_MS = 60_000;
export const MAX_EXECUTE_CODE_TIMEOUT_MS = 300_000;
export const DEFAULT_MAX_RPC_CALLS = 50;
export const MAX_RPC_CALLS_CAP = 100;
export const MAX_STDOUT_BYTES = 40_000;
export const MAX_STDERR_BYTES = 10_000;
export const MAX_SPILLED_STDOUT_BYTES = 5_000_000;
const MAX_RPC_BODY_BYTES = 2 * 1024 * 1024;

const SAFE_CHILD_ENV_KEYS = [
  'PATH',
  'Path',
  'PATHEXT',
  'SYSTEMROOT',
  'SystemRoot',
  'WINDIR',
  'COMSPEC',
  'ComSpec',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'LANG',
  'LC_ALL',
  'TZ',
  'NODE_OPTIONS',
] as const;

export interface ExecuteCodeOptions {
  code: string;
  cwd: string;
  /** Tools permitted for this invocation (intersected with SANDBOX_ALLOWED_TOOLS). */
  allowedTools: Iterable<string>;
  /** Host-side guarded tool dispatcher for RPC calls. */
  dispatchTool: (tool: string, params: Record<string, unknown>) => Promise<ToolResult>;
  timeoutMs?: number;
  maxToolCalls?: number;
  signal?: AbortSignal;
  /** Optional spill cache directory (defaults to `<gituHome>/Cache/exec`). */
  spillDir?: string;
}

export interface ExecuteCodeOutcome {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stdoutTotalBytes: number;
  stdoutSpillPath?: string;
  toolCallCount: number;
  toolCalls: Array<{ tool: string; ok: boolean }>;
  durationMs: number;
}

/** Build a scrubbed child environment containing zero secrets or provider keys. */
export function buildScrubbedChildEnv(
  baseEnv: NodeJS.ProcessEnv,
  extra: Record<string, string>,
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const key of SAFE_CHILD_ENV_KEYS) {
    const val = baseEnv[key];
    if (val !== undefined) clean[key] = val;
  }
  return { ...clean, ...extra };
}

function redactLikelySecrets(text: string): string {
  return text
    .replace(/\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{24,}/gi, '$1[REDACTED]');
}

function capOutputHeadTail(
  raw: string,
  maxBytes: number,
  spillDir?: string,
): { text: string; truncated: boolean; totalBytes: number; spillPath?: string } {
  const sanitized = redactLikelySecrets(raw);
  const buf = Buffer.from(sanitized, 'utf8');
  const totalBytes = buf.byteLength;
  if (totalBytes <= maxBytes) {
    return { text: sanitized, truncated: false, totalBytes };
  }
  const headBytes = Math.floor(maxBytes * 0.4);
  const tailBytes = maxBytes - headBytes;
  const omitted = totalBytes - maxBytes;
  let spillPath: string | undefined;
  if (spillDir) {
    try {
      mkdirSync(spillDir, { recursive: true });
      const cappedSpill =
        totalBytes > MAX_SPILLED_STDOUT_BYTES
          ? buf.subarray(0, MAX_SPILLED_STDOUT_BYTES).toString('utf8') +
            `\n\n[... spill capped at ${MAX_SPILLED_STDOUT_BYTES.toLocaleString()} bytes ...]`
          : sanitized;
      const digest = createHash('sha256').update(cappedSpill).digest('hex').slice(0, 12);
      const target = path.join(spillDir, `stdout-${digest}.txt`);
      writeFileSync(target, cappedSpill, { encoding: 'utf8', mode: 0o600 });
      spillPath = target;
    } catch {
      /* best-effort spill */
    }
  }
  const head = buf.subarray(0, headBytes).toString('utf8');
  const tail = buf.subarray(totalBytes - tailBytes).toString('utf8');
  const notice =
    `\n\n[... ${omitted.toLocaleString()} of ${totalBytes.toLocaleString()} bytes omitted` +
    `${spillPath ? `; full output saved to ${spillPath}` : ''} ...]\n\n`;
  return {
    text: `${head}${notice}${tail}`,
    truncated: true,
    totalBytes,
    ...(spillPath ? { spillPath } : {}),
  };
}

function buildBootstrapScript(userCode: string, allowedList: string[]): string {
  const allowedJson = JSON.stringify(allowedList);
  // Keep userCode isolated via AsyncFunction so syntax errors report cleanly
  // and `gitu` stays frozen & non-writable.
  const userCodeJson = JSON.stringify(userCode);
  return `
const RPC_URL = process.env.GITU_RPC_URL;
const RPC_TOKEN = process.env.GITU_RPC_TOKEN;
const ALLOWED = new Set(${allowedJson});

async function __rpc(tool, params = {}) {
  if (!ALLOWED.has(tool)) {
    throw new Error('Tool "' + tool + '" is not permitted in this execute_code session.');
  }
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gitu-rpc-token': RPC_TOKEN,
    },
    body: JSON.stringify({ tool, params }),
  });
  const data = await res.json();
  if (!res.ok || data.rpcError) {
    throw new Error(data.rpcError || ('RPC HTTP ' + res.status));
  }
  return data.result;
}

const gitu = Object.freeze({
  call: (tool, params = {}) => __rpc(String(tool), params || {}),
  read_file: (filePath, opts = {}) => __rpc('read_file', { path: filePath, ...(opts || {}) }),
  list_files: (dirPath = '.') => __rpc('list_files', { path: dirPath }),
  search_files: (pattern, opts = {}) => __rpc('search_files', { pattern, ...(opts || {}) }),
  write_file: (filePath, content) => __rpc('write_file', { path: filePath, content }),
  apply_edit: (filePath, oldString, newString, opts = {}) => __rpc('apply_edit', { path: filePath, oldString, newString, ...(opts || {}) }),
  web_search: (query, opts = {}) => __rpc('web_search', { query, ...(opts || {}) }),
  web_fetch: (url) => __rpc('web_fetch', { url }),
  session_search: (queryOrParams) =>
    __rpc('session_search', typeof queryOrParams === 'string' ? { query: queryOrParams } : (queryOrParams || {})),
  run_command: (command, opts = {}) => __rpc('run_command', { command, ...(opts || {}) }),
});

globalThis.gitu = gitu;

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const fn = new AsyncFunction('gitu', ${userCodeJson});
const returned = await fn(gitu);
if (returned !== undefined) {
  console.log(typeof returned === 'string' ? returned : JSON.stringify(returned, null, 2));
}
`;
}

export async function runExecuteCode(options: ExecuteCodeOptions): Promise<ExecuteCodeOutcome> {
  const started = Date.now();
  const code = options.code.trim();
  if (!code) {
    return {
      ok: false,
      exitCode: 1,
      timedOut: false,
      aborted: false,
      stdout: '',
      stderr: 'execute_code: "code" must be a non-empty JavaScript body.',
      stdoutTruncated: false,
      stdoutTotalBytes: 0,
      toolCallCount: 0,
      toolCalls: [],
      durationMs: 0,
    };
  }

  const allowedSet = new Set(
    [...options.allowedTools].filter((name) => SANDBOX_ALLOWED_TOOLS.has(name)),
  );
  const maxToolCalls = Math.max(
    1,
    Math.min(MAX_RPC_CALLS_CAP, Math.floor(options.maxToolCalls ?? DEFAULT_MAX_RPC_CALLS)),
  );
  const timeoutMs = Math.max(
    1_000,
    Math.min(MAX_EXECUTE_CODE_TIMEOUT_MS, Math.floor(options.timeoutMs ?? DEFAULT_EXECUTE_CODE_TIMEOUT_MS)),
  );
  const token = randomBytes(32).toString('hex');
  const toolCalls: Array<{ tool: string; ok: boolean }> = [];

  // Start ephemeral loopback-only JSON-RPC server.
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/rpc') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ rpcError: 'Not found' }));
      return;
    }
    if (req.headers['x-gitu-rpc-token'] !== token) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ rpcError: 'Forbidden' }));
      return;
    }
    const chunks: Buffer[] = [];
    let bodyBytes = 0;
    let failed = false;
    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      bodyBytes += chunk.length;
      if (bodyBytes > MAX_RPC_BODY_BYTES) {
        failed = true;
        res.writeHead(413, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ rpcError: 'RPC payload exceeds 2 MB limit.' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      void (async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            tool?: unknown;
            params?: unknown;
          };
          const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
          if (!allowedSet.has(tool)) {
            res.writeHead(403, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ rpcError: `Tool "${tool}" is not permitted in this execute_code call.` }));
            return;
          }
          if (toolCalls.length >= maxToolCalls) {
            res.writeHead(429, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                rpcError: `execute_code exceeded the maximum of ${maxToolCalls} RPC tool calls.`,
              }),
            );
            return;
          }
          const params =
            body.params && typeof body.params === 'object' && !Array.isArray(body.params)
              ? (body.params as Record<string, unknown>)
              : {};
          // Reserve a slot before async dispatch so concurrent Promise.all calls
          // cannot race past `maxToolCalls`.
          const slotIndex = toolCalls.length;
          toolCalls.push({ tool, ok: false });
          const result = await options.dispatchTool(tool, params);
          toolCalls[slotIndex] = { tool, ok: Boolean(result.ok) };
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              result: {
                ok: result.ok,
                output: result.output,
                ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
                ...(result.filesTouched ? { filesTouched: result.filesTouched } : {}),
              },
            }),
          );
        } catch (err) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ rpcError: (err as Error).message }));
        }
      })();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const rpcUrl = `http://127.0.0.1:${addr.port}/rpc`;
  const bootstrap = buildBootstrapScript(code, [...allowedSet]);
  const childEnv = buildScrubbedChildEnv(process.env, {
    GITU_RPC_URL: rpcUrl,
    GITU_RPC_TOKEN: token,
  });

  let stdoutRaw = '';
  let stderrRaw = '';
  let timedOut = false;
  let aborted = false;
  let exitCode: number | null = null;

  try {
    await new Promise<void>((resolve) => {
      const child = spawn(process.execPath, ['--input-type=module', '-'], {
        cwd: options.cwd,
        env: childEnv,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const killChild = (): void => {
        try {
          child.kill('SIGTERM');
          setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              /* exited */
            }
          }, 1500).unref();
        } catch {
          /* already exited */
        }
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killChild();
      }, timeoutMs);

      const onAbort = (): void => {
        aborted = true;
        killChild();
      };
      if (options.signal) {
        if (options.signal.aborted) {
          onAbort();
        } else {
          options.signal.addEventListener('abort', onAbort, { once: true });
        }
      }

      const maxCaptureBytes = MAX_SPILLED_STDOUT_BYTES + 64_000;
      child.stdout.on('data', (chunk: Buffer) => {
        if (stdoutRaw.length < maxCaptureBytes) {
          stdoutRaw += chunk.toString('utf8');
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderrRaw.length < MAX_STDERR_BYTES * 2) {
          stderrRaw += chunk.toString('utf8');
        }
      });
      child.on('error', (err) => {
        stderrRaw += `\nFailed to spawn sandbox runtime: ${err.message}`;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        resolve();
      });
      child.on('close', (codeNum) => {
        exitCode = codeNum;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        resolve();
      });

      child.stdin.on('error', () => {});
      child.stdin.end(bootstrap, 'utf8');
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const spillDir = options.spillDir ?? path.join(ensureGituHome().cache, 'exec');
  const cappedStdout = capOutputHeadTail(stdoutRaw, MAX_STDOUT_BYTES, spillDir);
  const cappedStderr = capOutputHeadTail(stderrRaw, MAX_STDERR_BYTES);

  return {
    ok: !timedOut && !aborted && exitCode === 0,
    exitCode,
    timedOut,
    aborted,
    stdout: cappedStdout.text,
    stderr: cappedStderr.text,
    stdoutTruncated: cappedStdout.truncated,
    stdoutTotalBytes: cappedStdout.totalBytes,
    ...(cappedStdout.spillPath ? { stdoutSpillPath: cappedStdout.spillPath } : {}),
    toolCallCount: toolCalls.length,
    toolCalls,
    durationMs: Date.now() - started,
  };
}

export function formatExecuteCodeResult(outcome: ExecuteCodeOutcome): ToolResult {
  const parts: string[] = [];
  if (outcome.timedOut) {
    parts.push(`[execute_code timed out after ${outcome.durationMs} ms]`);
  } else if (outcome.aborted) {
    parts.push('[execute_code aborted]');
  }
  if (outcome.stdout.trim()) {
    parts.push(outcome.stdout.trimEnd());
  }
  if (outcome.stderr.trim()) {
    parts.push(`STDERR:\n${outcome.stderr.trimEnd()}`);
  }
  if (outcome.stdoutTruncated && outcome.stdoutSpillPath) {
    parts.push(
      `Note: stdout was truncated (${outcome.stdoutTotalBytes.toLocaleString()} bytes total). Full output saved to ${outcome.stdoutSpillPath}.`,
    );
  }
  if (parts.length === 0) {
    parts.push(
      outcome.ok
        ? `(execute_code completed with no output; ${outcome.toolCallCount} RPC tool call(s))`
        : `(execute_code failed with exit code ${outcome.exitCode ?? 'unknown'})`,
    );
  }
  return {
    ok: outcome.ok,
    output: parts.join('\n\n'),
    ...(outcome.exitCode !== undefined && outcome.exitCode !== null ? { exitCode: outcome.exitCode } : {}),
    payload: {
      toolCallCount: outcome.toolCallCount,
      durationMs: outcome.durationMs,
      stdoutTruncated: outcome.stdoutTruncated,
      ...(outcome.stdoutSpillPath ? { stdoutSpillPath: outcome.stdoutSpillPath } : {}),
    },
  };
}

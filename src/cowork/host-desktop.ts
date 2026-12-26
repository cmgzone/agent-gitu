import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createInterface, type Interface as ReadlineInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ComputerStatus } from './computer.js';
import type { ToolResult } from '../types.js';

export interface HostDesktopBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HostWindowInfo {
  hwnd: number;
  title: string;
  className: string;
  pid: number;
  processName: string;
  minimized: boolean;
  active?: boolean;
  hasOwner?: boolean;
  bounds: HostDesktopBounds;
}

export interface HostMonitorInfo {
  index: number;
  primary: boolean;
  deviceName: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HostCursorState {
  x: number;
  y: number;
  escDown: boolean;
}

export interface HostCaptureGeometry {
  originX: number;
  originY: number;
  captureWidth: number;
  captureHeight: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  mode: 'screen' | 'window';
  hwnd?: number;
}

export interface HostCaptureResult extends HostCaptureGeometry {
  base64: string;
  mimeType: string;
  targetWindow?: HostWindowInfo | null;
  activeWindow?: HostWindowInfo | null;
  cursor: HostCursorState;
  monitors: HostMonitorInfo[];
}

export interface HostUiElement {
  index: number;
  controlType: string;
  name: string;
  automationId: string;
  value?: string;
  enabled: boolean;
  bounds: HostDesktopBounds;
  center: { x: number; y: number };
}

export interface HostUiTreeResult {
  window: HostWindowInfo | null;
  count: number;
  truncated: boolean;
  elements: HostUiElement[];
}

export interface HostDesktopActionEvent {
  agentId?: string;
  agentName?: string;
  action: string;
  summary: string;
  /** Image-space X coordinate for visual overlay highlight, when spatial. */
  x?: number;
  /** Image-space Y coordinate for visual overlay highlight, when spatial. */
  y?: number;
  /** Latest image dimensions corresponding to (x, y). */
  viewWidth?: number;
  viewHeight?: number;
  at: number;
}

export interface HostJarvisBubble {
  id: string;
  text: string;
  role: 'agent' | 'user' | 'status';
  agentName?: string;
  speaking?: boolean;
  listening?: boolean;
  at: number;
}

export interface HostDesktopStatus {
  supported: boolean;
  enabled: boolean;
  autoOpenLiveBar: boolean;
  platform: string;
  active: boolean;
  control: 'shared' | 'user';
  yielding: boolean;
  autoOpenAt?: number;
  pausedReason?: string;
  handoffRequestId?: string;
  scopeMode: 'screen' | 'window';
  targetWindow?: HostWindowInfo;
  monitorIndex: number;
  mouseGuard: boolean;
  hudActive: boolean;
  jarvisActive: boolean;
  lastAction?: HostDesktopActionEvent;
  bubble?: HostJarvisBubble;
  error?: string;
}

export type HostDesktopEvent =
  | { type: 'status'; status: HostDesktopStatus }
  | { type: 'action'; status: HostDesktopStatus; action: HostDesktopActionEvent }
  | { type: 'bubble'; status: HostDesktopStatus; bubble: HostJarvisBubble };

export interface HostCaptureOptions {
  mode?: 'screen' | 'window';
  hwnd?: number;
  monitorIndex?: number;
  maxWidth?: number;
  quality?: number;
  format?: 'jpeg' | 'png';
}

export interface HostDesktopBackend {
  readonly supported: boolean;
  readonly platform: string;
  readonly isRemote?: boolean;
  ping(signal?: AbortSignal): Promise<{ ready: boolean; monitors: HostMonitorInfo[]; cursor: HostCursorState }>;
  capture(options?: HostCaptureOptions, signal?: AbortSignal): Promise<HostCaptureResult>;
  listWindows(signal?: AbortSignal): Promise<{ windows: HostWindowInfo[]; monitors: HostMonitorInfo[] }>;
  focusWindow(options: { hwnd?: number; title?: string; app?: string }, signal?: AbortSignal): Promise<{ window: HostWindowInfo; cursor: HostCursorState }>;
  uiTree(options?: { hwnd?: number; search?: string; maxDepth?: number; maxNodes?: number; budgetMs?: number }, signal?: AbortSignal): Promise<HostUiTreeResult>;
  clickElement(options: { hwnd?: number; automationId?: string; name?: string; controlType?: string; index?: number; preferInvoke?: boolean; smooth?: boolean }, signal?: AbortSignal): Promise<{ clicked: HostUiElement; x: number; y: number; abortedByUser?: boolean; cursor: HostCursorState }>;
  input(options: Record<string, unknown>, signal?: AbortSignal): Promise<{ cursor: HostCursorState; abortedByUser?: boolean; launched?: { launched: string; pid: number } }>;
  cursor(signal?: AbortSignal): Promise<{ cursor: HostCursorState; activeWindow?: HostWindowInfo | null }>;
  dispose(): Promise<void>;
}

/**
 * Resolve the PowerShell desktop worker, preferring a bundled copy alongside runtime
 * resources when packaged outside the source tree.
 */
export function hostDesktopWorkerPath(
  importMetaUrl: string = import.meta.url,
  resourcesPath: string | undefined = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
): string {
  const candidates: string[] = [];
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'host-desktop', 'win-worker.ps1'));
  }
  const source = fileURLToPath(new URL('../../assets/host-desktop/win-worker.ps1', importMetaUrl));
  candidates.push(source);
  for (const rel of ['../assets/host-desktop/win-worker.ps1', './assets/host-desktop/win-worker.ps1']) {
    try {
      candidates.push(fileURLToPath(new URL(rel, importMetaUrl)));
    } catch {
      // Ignore invalid relative URL.
    }
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return source;
}

const DEFAULT_WORKER_PATH = hostDesktopWorkerPath();

/** Reject worker paths PowerShell cannot launch: asar-packed scripts, or genuinely missing files. */
export function assertHostWorkerPath(workerPath: string): string {
  if (/\.asar([\\/]|$)/i.test(workerPath)) {
    throw new Error(`Windows desktop helper script is inside an asar archive and cannot be executed by PowerShell: ${workerPath}`);
  }
  if (!existsSync(workerPath)) {
    throw new Error(`Windows desktop helper script missing: ${workerPath}`);
  }
  return workerPath;
}
const SENSITIVE_PROCESS_RE = /^(consent|credentialuibroker|logonui|lockapp|1password|bitwarden|keepass|keepassxc|dashlane|lastpass|nordpass|enpass|roboform)$/i;
const SENSITIVE_TITLE_RE = /(windows security|user account control|credential manager|enter network credentials|unlock vault|master password|security key)/i;

/** Convert markdown/tool replies into crisp single-bubble text for the JARVIS cursor overlay. */
export function sanitizeJarvisBubbleText(raw: string, maxChars = 180): string {
  const cleaned = String(raw || '')
    .replace(/<cowork_state>[\s\S]*?<\/cowork_state>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`>#~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  return cleaned.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
}

/** Map image-space pixel coordinates (from a captured frame) onto physical screen pixels. */
export function mapImagePointToScreen(
  x: number,
  y: number,
  geo: Pick<HostCaptureGeometry, 'originX' | 'originY' | 'scaleX' | 'scaleY'>,
): { x: number; y: number } {
  const sx = Number.isFinite(geo.scaleX) && geo.scaleX > 0 ? geo.scaleX : 1;
  const sy = Number.isFinite(geo.scaleY) && geo.scaleY > 0 ? geo.scaleY : 1;
  return {
    x: Math.round((geo.originX || 0) + x * sx),
    y: Math.round((geo.originY || 0) + y * sy),
  };
}

/** Map physical screen coordinates back into image-space coordinates for live HUD rings. */
export function mapScreenPointToImage(
  x: number,
  y: number,
  geo: Pick<HostCaptureGeometry, 'originX' | 'originY' | 'scaleX' | 'scaleY' | 'width' | 'height'>,
): { x: number; y: number } {
  const sx = Number.isFinite(geo.scaleX) && geo.scaleX > 0 ? geo.scaleX : 1;
  const sy = Number.isFinite(geo.scaleY) && geo.scaleY > 0 ? geo.scaleY : 1;
  const ix = Math.round((x - (geo.originX || 0)) / sx);
  const iy = Math.round((y - (geo.originY || 0)) / sy);
  return {
    x: Math.max(0, Math.min(geo.width || ix, ix)),
    y: Math.max(0, Math.min(geo.height || iy, iy)),
  };
}

/** Return true when physical coordinates fall inside a window's bounding rectangle. */
export function isPointInBounds(x: number, y: number, bounds: HostDesktopBounds): boolean {
  if (bounds.width <= 0 || bounds.height <= 0) return false;
  return x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height;
}

/** Detect UAC prompts, OS credential dialogs, and password managers that agents must not automate directly. */
export function isSensitiveWindow(win: Pick<HostWindowInfo, 'title' | 'processName'> | null | undefined): boolean {
  if (!win) return false;
  const proc = String(win.processName || '').trim();
  const title = String(win.title || '').trim();
  if (proc && SENSITIVE_PROCESS_RE.test(proc)) return true;
  if (title && SENSITIVE_TITLE_RE.test(title)) return true;
  return false;
}

/**
 * Normalize scroll arguments (`delta`, `deltaY`, `deltaX`, `clicks`, `direction`)
 * into signed wheel notch counts where positive `delta` scrolls down and
 * positive `deltaX` scrolls right.
 */
export function normalizeScrollDelta(params: Record<string, unknown>): { delta: number; deltaX: number } {
  const dir = typeof params['direction'] === 'string' ? params['direction'].trim().toLowerCase() : '';
  const toNotches = (raw: unknown): number | undefined => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n === 0) return undefined;
    const scaled = Math.abs(n) >= 40 ? Math.round(n / 100) : Math.round(n);
    const nonZero = scaled === 0 ? (n > 0 ? 1 : -1) : scaled;
    return Math.max(-24, Math.min(24, nonZero));
  };

  let delta = toNotches(params['delta']) ?? toNotches(params['deltaY']) ?? toNotches(params['clicks']);
  let deltaX = toNotches(params['deltaX']) ?? 0;

  if (delta === undefined && deltaX === 0) delta = 4;
  if (delta === undefined) delta = 0;

  if (dir === 'up') {
    delta = -Math.max(1, Math.abs(delta || 4));
  } else if (dir === 'down') {
    delta = Math.max(1, Math.abs(delta || 4));
  } else if (dir === 'left') {
    deltaX = -Math.max(1, Math.abs(deltaX || delta || 4));
    delta = 0;
  } else if (dir === 'right') {
    deltaX = Math.max(1, Math.abs(deltaX || delta || 4));
    delta = 0;
  }

  return { delta, deltaX };
}

/** Detect physical user mouse movement away from the last agent-expected cursor coordinates. */
export function detectMouseHijack(
  actual: Pick<HostCursorState, 'x' | 'y'>,
  expected: Pick<HostCursorState, 'x' | 'y'> | null | undefined,
  thresholdPx = 35,
): boolean {
  if (!expected) return false;
  const dx = actual.x - expected.x;
  const dy = actual.y - expected.y;
  return Math.hypot(dx, dy) > thresholdPx;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Persistent Windows desktop automation worker backed by PowerShell + .NET UI Automation + Win32 SendInput. */
export class WindowsHostDesktopBackend implements HostDesktopBackend {
  readonly supported = process.platform === 'win32';
  readonly platform = process.platform;
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: ReadlineInterface | null = null;
  private readonly pending = new Map<string, PendingRpc>();
  private seq = 0;
  private stderrTail = '';
  private disposed = false;

  constructor(private readonly workerPath: string = DEFAULT_WORKER_PATH) {}

  private ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.disposed) throw new Error('Host desktop backend has been stopped.');
    if (!this.supported) throw new Error('Native laptop screen control requires Windows on this host.');
    if (this.child && !this.child.killed && this.child.exitCode === null) return this.child;
    assertHostWorkerPath(this.workerPath);

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', this.workerPath],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.child = child;
    this.stderrTail = '';

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.rl = rl;
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg: { id?: string; ok?: boolean; data?: unknown; error?: string };
      try {
        msg = JSON.parse(trimmed) as { id?: string; ok?: boolean; data?: unknown; error?: string };
      } catch {
        return;
      }
      const entry = msg.id ? this.pending.get(msg.id) : undefined;
      if (!entry) return;
      this.pending.delete(msg.id!);
      clearTimeout(entry.timer);
      if (msg.ok) entry.resolve(msg.data);
      else entry.reject(new Error(msg.error || 'Windows desktop operation failed.'));
    });

    child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-2000);
    });
    child.stdin.on('error', () => {});

    const failAll = (reason: string) => {
      if (this.child === child) this.child = null;
      if (this.rl === rl) {
        try { rl.close(); } catch {}
        this.rl = null;
      }
      for (const [id, entry] of this.pending) {
        this.pending.delete(id);
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
    };

    child.on('error', (err) => failAll(err.message || 'Windows desktop worker failed.'));
    child.on('close', (code) => {
      const suffix = this.stderrTail.trim() ? `: ${this.stderrTail.trim().slice(-240)}` : '';
      failAll(`Windows desktop worker exited (${code ?? 'terminated'})${suffix}`);
    });

    return child;
  }

  private call<T>(cmd: string, params: Record<string, unknown> = {}, timeoutMs = 15_000, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(new Error('Operation cancelled.'));
    const child = this.ensureWorker();
    const id = String(++this.seq);
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        reject(new Error('Operation cancelled.'));
      };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error(`Windows desktop ${cmd} timed out.`));
      }, timeoutMs);
      timer.unref?.();
      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: (val) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(val as T);
        },
        reject: (err) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
        timer,
      });
      try {
        child.stdin.write(JSON.stringify({ id, cmd, params }) + '\n', 'utf8');
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err instanceof Error ? err : new Error('Failed to write to Windows desktop worker.'));
      }
    });
  }

  ping(signal?: AbortSignal) {
    return this.call<{ ready: boolean; monitors: HostMonitorInfo[]; cursor: HostCursorState }>('ping', {}, 25_000, signal);
  }

  capture(options: HostCaptureOptions = {}, signal?: AbortSignal) {
    return this.call<HostCaptureResult>('capture', options as Record<string, unknown>, 15_000, signal);
  }

  listWindows(signal?: AbortSignal) {
    return this.call<{ windows: HostWindowInfo[]; monitors: HostMonitorInfo[] }>('windows', {}, 10_000, signal);
  }

  focusWindow(options: { hwnd?: number; title?: string; app?: string }, signal?: AbortSignal) {
    return this.call<{ window: HostWindowInfo; cursor: HostCursorState }>('focus_window', options, 10_000, signal);
  }

  uiTree(options: { hwnd?: number; search?: string; maxDepth?: number; maxNodes?: number; budgetMs?: number } = {}, signal?: AbortSignal) {
    return this.call<HostUiTreeResult>('ui_tree', options, 12_000, signal);
  }

  clickElement(
    options: { hwnd?: number; automationId?: string; name?: string; controlType?: string; index?: number; preferInvoke?: boolean; smooth?: boolean },
    signal?: AbortSignal,
  ) {
    return this.call<{ clicked: HostUiElement; x: number; y: number; abortedByUser?: boolean; cursor: HostCursorState }>('click_element', options, 12_000, signal);
  }

  input(options: Record<string, unknown>, signal?: AbortSignal) {
    return this.call<{ cursor: HostCursorState; abortedByUser?: boolean; launched?: { launched: string; pid: number } }>('input', options, 12_000, signal);
  }

  cursor(signal?: AbortSignal) {
    return this.call<{ cursor: HostCursorState; activeWindow?: HostWindowInfo | null }>('cursor', {}, 4_000, signal);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const child = this.child;
    if (!child) return;
    try {
      child.stdin.write(JSON.stringify({ id: String(++this.seq), cmd: 'shutdown', params: {} }) + '\n', 'utf8');
      await new Promise((r) => setTimeout(r, 120));
    } catch {}
    if (!child.killed && child.exitCode === null) {
      try { child.kill(); } catch {}
    }
    this.child = null;
    try { this.rl?.close(); } catch {}
    this.rl = null;
  }
}

export class UnsupportedHostDesktopBackend implements HostDesktopBackend {
  readonly supported = false;
  readonly platform = process.platform;
  private fail(): never {
    throw new Error(`Native laptop desktop viewing and control is currently implemented for Windows (host is ${this.platform}).`);
  }
  async ping(): Promise<never> { this.fail(); }
  async capture(): Promise<never> { this.fail(); }
  async listWindows(): Promise<never> { this.fail(); }
  async focusWindow(): Promise<never> { this.fail(); }
  async uiTree(): Promise<never> { this.fail(); }
  async clickElement(): Promise<never> { this.fail(); }
  async input(): Promise<never> { this.fail(); }
  async cursor(): Promise<never> { this.fail(); }
  async dispose(): Promise<void> {}
}

export function createHostDesktopBackend(): HostDesktopBackend {
  return process.platform === 'win32' ? new WindowsHostDesktopBackend() : new UnsupportedHostDesktopBackend();
}

export interface RemoteHostDesktopHub {
  hasScreenControlPeer(): boolean;
  onlineScreenControlPeer(): { peerId: string; deviceName: string; platform: string } | null;
  request(
    action:
      | 'desktop_ping'
      | 'desktop_capture'
      | 'desktop_list_windows'
      | 'desktop_focus_window'
      | 'desktop_ui_tree'
      | 'desktop_click_element'
      | 'desktop_input'
      | 'desktop_cursor',
    params: Record<string, unknown>,
    opts?: { peer?: string; timeoutMs?: number; signal?: AbortSignal },
  ): Promise<{ ok: boolean; output?: string; data?: Record<string, unknown>; error?: string }>;
}

/**
 * HostDesktopBackend backed by an online Desktop App peer over Direct Local PC Link.
 * Lets a Linux/Cloud server control the user's Windows or Linux PC screen, mouse,
 * keyboard, and windows whenever the Desktop App companion is connected with
 * `allowScreenControl: true`.
 */
export class RemoteLocalLinkHostDesktopBackend implements HostDesktopBackend {
  readonly isRemote = true;
  constructor(private readonly hub: RemoteHostDesktopHub) {}

  get supported(): boolean {
    return this.hub.hasScreenControlPeer();
  }

  get platform(): string {
    return this.hub.onlineScreenControlPeer()?.platform ?? process.platform;
  }

  private async rpc<T>(
    action: Parameters<RemoteHostDesktopHub['request']>[0],
    params: Record<string, unknown>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<T> {
    const peer = this.hub.onlineScreenControlPeer();
    if (!peer) {
      throw new Error('No Desktop App with screen control enabled is currently connected.');
    }
    const res = await this.hub.request(action, params, { peer: peer.peerId, timeoutMs, signal });
    if (!res.ok || !res.data) {
      throw new Error(res.error || res.output || `Remote PC ${action} failed.`);
    }
    return res.data as T;
  }

  ping(signal?: AbortSignal) {
    return this.rpc<{ ready: boolean; monitors: HostMonitorInfo[]; cursor: HostCursorState }>(
      'desktop_ping',
      {},
      20_000,
      signal,
    );
  }

  capture(options: HostCaptureOptions = {}, signal?: AbortSignal) {
    return this.rpc<HostCaptureResult>('desktop_capture', options as Record<string, unknown>, 15_000, signal);
  }

  listWindows(signal?: AbortSignal) {
    return this.rpc<{ windows: HostWindowInfo[]; monitors: HostMonitorInfo[] }>('desktop_list_windows', {}, 10_000, signal);
  }

  focusWindow(options: { hwnd?: number; title?: string; app?: string }, signal?: AbortSignal) {
    return this.rpc<{ window: HostWindowInfo; cursor: HostCursorState }>('desktop_focus_window', options, 10_000, signal);
  }

  uiTree(
    options: { hwnd?: number; search?: string; maxDepth?: number; maxNodes?: number; budgetMs?: number } = {},
    signal?: AbortSignal,
  ) {
    return this.rpc<HostUiTreeResult>('desktop_ui_tree', options, 12_000, signal);
  }

  clickElement(
    options: { hwnd?: number; automationId?: string; name?: string; controlType?: string; index?: number; preferInvoke?: boolean; smooth?: boolean },
    signal?: AbortSignal,
  ) {
    return this.rpc<{ clicked: HostUiElement; x: number; y: number; abortedByUser?: boolean; cursor: HostCursorState }>(
      'desktop_click_element',
      options,
      12_000,
      signal,
    );
  }

  input(options: Record<string, unknown>, signal?: AbortSignal) {
    return this.rpc<{ cursor: HostCursorState; abortedByUser?: boolean; launched?: { launched: string; pid: number } }>(
      'desktop_input',
      options,
      12_000,
      signal,
    );
  }

  cursor(signal?: AbortSignal) {
    return this.rpc<{ cursor: HostCursorState; activeWindow?: HostWindowInfo | null }>('desktop_cursor', {}, 5_000, signal);
  }

  async dispose(): Promise<void> {}
}

/** Coordinates live laptop screen streaming, hybrid UI Automation + click execution, and human-priority safety controls. */
export class HostDesktopManager {
  private _enabled = true;
  private _autoOpenLiveBar = true;
  private _active = false;
  private _control: 'shared' | 'user' = 'shared';
  private _pausedReason: string | undefined;
  private _handoffRequestId: string | undefined;
  private _scopeMode: 'screen' | 'window' = 'screen';
  private _targetWindow: HostWindowInfo | undefined;
  private _monitorIndex = 0;
  private _mouseGuard = true;
  private _hudActive = false;
  private _jarvisActive = false;
  private _yielding = false;
  private _autoOpenAt: number | undefined;
  private _lastAction: HostDesktopActionEvent | undefined;
  private _bubble: HostJarvisBubble | undefined;
  private _error: string | undefined;

  private lastAgentGeo: HostCaptureGeometry | undefined;
  private lastStreamGeo: HostCaptureGeometry | undefined;
  private expectedCursor: HostCursorState | undefined;
  private lastObservedCursor: HostCursorState | undefined;
  private lastUserMoveAt = 0;
  private ignoreMouseUntil = 0;
  private escWasDown = false;
  private escTimestamps: number[] = [];
  private watchdogTimer: ReturnType<typeof setInterval> | undefined;
  private watchdogBusy = false;
  private readonly userYieldIdleMs: number;
  private readonly yieldWaiters = new Set<() => void>();
  private readonly activeAbort = new Set<AbortController>();
  private readonly listeners = new Set<(event: HostDesktopEvent) => void>();

  constructor(
    private readonly backend: HostDesktopBackend = createHostDesktopBackend(),
    private readonly ownPid: number = process.pid,
    options?: { userYieldIdleMs?: number; enabled?: boolean; autoOpenLiveBar?: boolean; mouseGuard?: boolean },
  ) {
    this.userYieldIdleMs = Math.max(200, options?.userYieldIdleMs ?? 1200);
    this._enabled = options?.enabled !== false;
    this._autoOpenLiveBar = options?.autoOpenLiveBar !== false;
    this._mouseGuard = options?.mouseGuard !== false;
  }

  get supported(): boolean {
    return this.backend.supported;
  }

  get enabled(): boolean {
    return this._enabled;
  }

  get autoOpenLiveBar(): boolean {
    return this._autoOpenLiveBar;
  }

  status(): HostDesktopStatus {
    return {
      supported: this.backend.supported,
      enabled: this._enabled,
      autoOpenLiveBar: this._autoOpenLiveBar,
      platform: this.backend.platform,
      active: this._active,
      control: this._control,
      yielding: this._yielding,
      ...(this._autoOpenAt !== undefined ? { autoOpenAt: this._autoOpenAt } : {}),
      ...(this._pausedReason ? { pausedReason: this._pausedReason } : {}),
      ...(this._handoffRequestId ? { handoffRequestId: this._handoffRequestId } : {}),
      scopeMode: this._scopeMode,
      ...(this._targetWindow ? { targetWindow: this._targetWindow } : {}),
      monitorIndex: this._monitorIndex,
      mouseGuard: this._mouseGuard,
      hudActive: this._hudActive,
      jarvisActive: this._jarvisActive,
      ...(this._lastAction ? { lastAction: this._lastAction } : {}),
      ...(this._bubble ? { bubble: this._bubble } : {}),
      ...(this._error ? { error: this._error } : {}),
    };
  }

  /** Map host laptop state onto Cowork's ComputerStatus shape for existing UI/SSE surfaces. */
  asComputerStatus(agentId: string): ComputerStatus & { useHostComputer: true; hostDesktop: HostDesktopStatus } {
    const st = this.status();
    const disabledError = !st.enabled ? 'Turned off in Settings' : undefined;
    return {
      agentId,
      name: 'My Laptop',
      state: !st.supported ? 'unavailable' : !st.enabled ? 'stopped' : st.active ? 'running' : 'stopped',
      control: st.control,
      ...(st.pausedReason || st.handoffRequestId ? { handoff: { reason: st.pausedReason || 'Paused by user', requestId: st.handoffRequestId } } : {}),
      workspace: 'My computer',
      ...((disabledError || st.error) ? { error: disabledError || st.error } : {}),
      ...(st.supported ? {} : { reason: 'operation_not_supported' }),
      useHostComputer: true,
      hostDesktop: st,
    };
  }

  subscribe(listener: (event: HostDesktopEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: HostDesktopEvent): void {
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch {}
    }
  }

  private emitStatus(): void {
    this.emit({ type: 'status', status: this.status() });
  }

  private recordAction(action: Omit<HostDesktopActionEvent, 'at'>): void {
    const full: HostDesktopActionEvent = { ...action, at: Date.now() };
    this._lastAction = full;
    const cleaned = sanitizeJarvisBubbleText(action.summary, 120);
    if (cleaned) {
      this._bubble = {
        id: randomUUID(),
        text: cleaned,
        role: 'status',
        ...(action.agentName ? { agentName: action.agentName } : {}),
        at: full.at,
      };
    }
    this.emit({ type: 'action', status: this.status(), action: full });
  }

  setBubble(input: Omit<HostJarvisBubble, 'id' | 'at'>): HostJarvisBubble | undefined {
    const cleaned = input.role === 'status' ? sanitizeJarvisBubbleText(input.text, 120) : sanitizeJarvisBubbleText(input.text, 190);
    if (!cleaned) return undefined;
    const bubble: HostJarvisBubble = {
      id: randomUUID(),
      text: cleaned,
      role: input.role,
      ...(input.agentName ? { agentName: input.agentName } : {}),
      ...(input.speaking !== undefined ? { speaking: input.speaking } : {}),
      ...(input.listening !== undefined ? { listening: input.listening } : {}),
      at: Date.now(),
    };
    this._bubble = bubble;
    this.emit({ type: 'bubble', status: this.status(), bubble });
    return bubble;
  }

  setJarvisActive(active: boolean): HostDesktopStatus {
    this._jarvisActive = active;
    if (!active && !this._hudActive) this._bubble = undefined;
    this.emitStatus();
    return this.status();
  }

  async start(): Promise<HostDesktopStatus> {
    if (!this.backend.supported) {
      this._error = `Native laptop screen control is not supported on ${this.backend.platform}.`;
      this.emitStatus();
      throw new Error(this._error);
    }
    if (!this._enabled) {
      this._error = 'Laptop computer control is turned off in Settings.';
      this.emitStatus();
      throw new Error(this._error);
    }
    this._error = undefined;
    const ping = await this.backend.ping();
    this._active = true;
    this.expectedCursor = ping.cursor;
    this.syncWatchdog();
    this.emitStatus();
    return this.status();
  }

  private resolveYieldWaiters(): void {
    for (const resolve of [...this.yieldWaiters]) {
      this.yieldWaiters.delete(resolve);
      try { resolve(); } catch {}
    }
  }

  private beginUserYield(cursor?: HostCursorState, reasonText = 'Waiting while you use the mouse…'): void {
    const already = this._yielding;
    this._yielding = true;
    this.lastUserMoveAt = Date.now();
    if (cursor) this.lastObservedCursor = cursor;
    if (!already) {
      this.emitStatus();
      this.setBubble({ role: 'status', text: reasonText });
    }
  }

  private clearUserYield(cursor?: HostCursorState): void {
    const wasYielding = this._yielding;
    this._yielding = false;
    this.lastObservedCursor = cursor;
    if (cursor) this.updateExpectedCursor(cursor);
    if (wasYielding) {
      this.emitStatus();
      this.resolveYieldWaiters();
    }
  }

  private async waitUntilUserIdle(signal?: AbortSignal): Promise<boolean> {
    if (!this._yielding) return this._control === 'shared';
    return await new Promise<boolean>((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', done);
        this.yieldWaiters.delete(done);
        resolve(this._active && this._control === 'shared' && !signal?.aborted && !this._yielding);
      };
      const timeout = setTimeout(done, 60_000);
      timeout.unref?.();
      this.yieldWaiters.add(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

  private requestAutoOpen(): void {
    if (!this._enabled || !this._autoOpenLiveBar || this._hudActive) return;
    const now = Date.now();
    if (this._autoOpenAt !== undefined && now - this._autoOpenAt < 2500) return;
    this._autoOpenAt = now;
    this.emitStatus();
  }

  stop(): HostDesktopStatus {
    this._active = false;
    this._control = 'shared';
    this._yielding = false;
    this._pausedReason = undefined;
    this._handoffRequestId = undefined;
    this.expectedCursor = undefined;
    this.lastObservedCursor = undefined;
    this.resolveYieldWaiters();
    this.abortInFlight('Laptop screen sharing stopped.');
    this.stopWatchdog();
    this.emitStatus();
    return this.status();
  }

  pause(reason = 'Paused by you. Click Resume agent when ready.', requestId?: string): HostDesktopStatus {
    this._control = 'user';
    this._yielding = false;
    this._pausedReason = reason.slice(0, 500);
    if (requestId !== undefined) this._handoffRequestId = requestId;
    this.resolveYieldWaiters();
    this.abortInFlight(this._pausedReason);
    this.stopWatchdog();
    this.emitStatus();
    return this.status();
  }

  resume(): { status: HostDesktopStatus; resolvedRequestId?: string } {
    const resolvedRequestId = this._handoffRequestId;
    this._control = 'shared';
    this._yielding = false;
    this._pausedReason = undefined;
    this._handoffRequestId = undefined;
    this.expectedCursor = undefined;
    this.lastObservedCursor = undefined;
    this.escTimestamps = [];
    this.resolveYieldWaiters();
    this.syncWatchdog();
    this.emitStatus();
    return { status: this.status(), resolvedRequestId };
  }

  setMouseGuard(enabled: boolean): HostDesktopStatus {
    this._mouseGuard = enabled;
    this.syncWatchdog();
    this.emitStatus();
    return this.status();
  }

  setHudActive(active: boolean): HostDesktopStatus {
    this._hudActive = active;
    this.emitStatus();
    return this.status();
  }

  setEnabled(enabled: boolean): HostDesktopStatus {
    this._enabled = enabled;
    if (!enabled) {
      this._autoOpenAt = undefined;
      this._hudActive = false;
      this._jarvisActive = false;
      this._bubble = undefined;
      return this.stop();
    }
    this._error = undefined;
    this.emitStatus();
    return this.status();
  }

  setAutoOpenLiveBar(enabled: boolean): HostDesktopStatus {
    this._autoOpenLiveBar = enabled;
    if (!enabled) this._autoOpenAt = undefined;
    this.emitStatus();
    return this.status();
  }

  async listWindows(signal?: AbortSignal): Promise<{ windows: HostWindowInfo[]; monitors: HostMonitorInfo[] }> {
    if (!this.backend.supported) return { windows: [], monitors: [] };
    const result = await this.backend.listWindows(signal);
    const windows = result.windows.filter((win) => win.pid !== this.ownPid || /chrome|edge|firefox|code|explorer|notepad/i.test(win.processName));
    return { windows, monitors: result.monitors };
  }

  async focusWindow(options: { hwnd?: number; title?: string; app?: string }): Promise<HostDesktopStatus> {
    if (!this.backend.supported) throw new Error('Native laptop screen control requires Windows.');
    const focused = await this.backend.focusWindow(options);
    if (this._scopeMode === 'window') this._targetWindow = focused.window;
    this.updateExpectedCursor(focused.cursor);
    this.emitStatus();
    return this.status();
  }

  /** Direct desktop RPC for Direct Local PC Link. Lets a paired Cloud Agent view
   *  this Windows host and send mouse/keyboard input when the owner enabled
   *  screen control on the link. */
  async linkRpc(
    action: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<{ ok: boolean; output?: string; data?: Record<string, unknown>; error?: string }> {
    if (!this.backend.supported) {
      return {
        ok: false,
        error: `Screen control is not available on this host (host is ${this.backend.platform}).`,
      };
    }
    try {
      if (this._control === 'user') {
        return {
          ok: false,
          error: `Laptop control is paused (${this._pausedReason || 'user control'}).`,
        };
      }
      let data: unknown;
      switch (action) {
        case 'desktop_ping':
          data = await this.backend.ping(signal);
          break;
        case 'desktop_capture':
          data = await this.backend.capture(params as HostCaptureOptions, signal);
          break;
        case 'desktop_list_windows':
          data = await this.backend.listWindows(signal);
          break;
        case 'desktop_focus_window':
          data = await this.backend.focusWindow(params as { hwnd?: number; title?: string; app?: string }, signal);
          break;
        case 'desktop_ui_tree':
          data = await this.backend.uiTree(
            params as { hwnd?: number; search?: string; maxDepth?: number; maxNodes?: number; budgetMs?: number },
            signal,
          );
          break;
        case 'desktop_click_element':
          data = await this.backend.clickElement(
            params as { hwnd?: number; automationId?: string; name?: string; controlType?: string; index?: number; preferInvoke?: boolean; smooth?: boolean },
            signal,
          );
          break;
        case 'desktop_input':
          if (!this._enabled) {
            return { ok: false, error: 'Laptop computer control is turned off in Settings.' };
          }
          data = await this.backend.input(params, signal);
          break;
        case 'desktop_cursor':
          data = await this.backend.cursor(signal);
          break;
        default:
          return { ok: false, error: `Unsupported desktop action: ${action}` };
      }
      return { ok: true, data: (data ?? {}) as Record<string, unknown> };
    } catch (error) {
      return { ok: false, error: (error as Error).message || 'Desktop operation failed.' };
    }
  }

  async setScope(options: { scopeMode: 'screen' | 'window'; hwnd?: number; monitorIndex?: number }): Promise<HostDesktopStatus> {
    if (options.scopeMode === 'window') {
      const { windows } = await this.listWindows();
      const target = options.hwnd ? windows.find((w) => w.hwnd === options.hwnd) : windows.find((w) => w.active) ?? windows[0];
      if (!target) throw new Error('Choose an open desktop window to scope to.');
      this._scopeMode = 'window';
      this._targetWindow = target;
    } else {
      this._scopeMode = 'screen';
      this._targetWindow = undefined;
      if (typeof options.monitorIndex === 'number' && options.monitorIndex >= 0) {
        this._monitorIndex = options.monitorIndex;
      }
    }
    this.lastAgentGeo = undefined;
    this.lastStreamGeo = undefined;
    this.emitStatus();
    return this.status();
  }

  private abortInFlight(reason: string): void {
    for (const controller of this.activeAbort) {
      try { controller.abort(new Error(reason)); } catch {}
    }
  }

  private syncWatchdog(): void {
    if (this._active && this._control === 'shared' && this._mouseGuard && this.backend.supported) {
      if (this.watchdogTimer) return;
      const intervalMs = this.backend.isRemote ? 500 : 180;
      this.watchdogTimer = setInterval(() => {
        void this.pollWatchdog();
      }, intervalMs);
      this.watchdogTimer.unref?.();
    } else {
      this.stopWatchdog();
    }
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = undefined;
    }
    this.escWasDown = false;
    this.escTimestamps = [];
  }

  /** Exposed for deterministic testing and periodic interval checks. */
  async pollWatchdog(): Promise<void> {
    if (this.watchdogBusy || !this._active || this._control !== 'shared' || !this._mouseGuard || !this.backend.supported) return;
    this.watchdogBusy = true;
    try {
      const { cursor, activeWindow } = await this.backend.cursor();
      if (!this._active || this._control !== 'shared') return;

      // Double-Esc emergency pause.
      if (cursor.escDown && !this.escWasDown) {
        const now = Date.now();
        this.escTimestamps = this.escTimestamps.filter((ts) => now - ts < 700);
        this.escTimestamps.push(now);
        if (this.escTimestamps.length >= 2) {
          this.pause('Emergency stop (Esc × 2). Agent paused.');
          return;
        }
      }
      this.escWasDown = cursor.escDown;

      if (isSensitiveWindow(activeWindow)) {
        this.pause('Paused — sensitive security or password window detected. Complete it yourself, then resume.');
        return;
      }

      if (this._yielding) {
        if (this.lastObservedCursor && detectMouseHijack(cursor, this.lastObservedCursor, 6)) {
          this.lastObservedCursor = cursor;
          this.lastUserMoveAt = Date.now();
        } else if (Date.now() - this.lastUserMoveAt >= this.userYieldIdleMs) {
          this.clearUserYield(cursor);
          this.setBubble({ role: 'status', text: 'Continuing where you left off…' });
        }
        return;
      }

      if (this.expectedCursor && Date.now() >= this.ignoreMouseUntil && detectMouseHijack(cursor, this.expectedCursor)) {
        this.beginUserYield(cursor);
      }
    } catch {
      /* ignore transient cursor probe errors */
    } finally {
      this.watchdogBusy = false;
    }
  }

  private updateExpectedCursor(cursor: HostCursorState | undefined): void {
    if (!cursor) return;
    this.expectedCursor = cursor;
    this.ignoreMouseUntil = Date.now() + 140;
  }

  private captureOpts(extra: HostCaptureOptions = {}): HostCaptureOptions {
    return {
      mode: this._scopeMode,
      ...(this._scopeMode === 'window' && this._targetWindow ? { hwnd: this._targetWindow.hwnd } : { monitorIndex: this._monitorIndex }),
      ...extra,
    };
  }

  async captureStreamFrame(options: { maxWidth?: number; quality?: number } = {}): Promise<HostCaptureResult> {
    if (!this.backend.supported) throw new Error('Native laptop screen stream requires Windows.');
    try {
      const shot = await this.backend.capture(this.captureOpts({ maxWidth: options.maxWidth ?? 1280, quality: options.quality ?? 70, format: 'jpeg' }));
      this.lastStreamGeo = shot;
      if (shot.targetWindow && this._scopeMode === 'window') this._targetWindow = shot.targetWindow;
      this._error = undefined;
      return shot;
    } catch (error) {
      const message = (error as Error).message;
      if (this._scopeMode === 'window' && /closed|hidden|not found/i.test(message)) {
        this._scopeMode = 'screen';
        this._targetWindow = undefined;
        this.emitStatus();
        return this.captureStreamFrame(options);
      }
      this._error = message;
      throw error;
    }
  }

  async agentScreenshot(
    _agentId: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
    agentName?: string,
  ): Promise<ToolResult & { geometry?: HostCaptureGeometry }> {
    if (!this.backend.supported) {
      return { ok: false, output: `Native laptop screen capture is not yet available on ${this.backend.platform}.` };
    }
    if (!this._enabled) {
      return { ok: false, output: 'Laptop computer control is turned off in Settings. Turn on "Allow agents to control my computer" in Settings -> General or Permissions.' };
    }
    if (!this._active) await this.start();
    this.requestAutoOpen();
    if (agentName || this._jarvisActive || this._hudActive) {
      this.setBubble({ role: 'status', agentName: agentName || 'Agent', text: 'Looking at your screen…' });
    }
    const shot = await this.backend.capture(
      this.captureOpts({
        maxWidth: 1280,
        quality: 78,
        format: 'jpeg',
      }),
      signal,
    );
    this.lastAgentGeo = shot;
    this.lastStreamGeo = shot;
    this.updateExpectedCursor(shot.cursor);

    const lines = [
      `Captured laptop ${shot.mode === 'window' ? 'window' : 'screen'} (${shot.width}x${shot.height} image; physical origin (${shot.originX},${shot.originY}), size ${shot.captureWidth}x${shot.captureHeight}).`,
    ];
    if (shot.targetWindow) lines.push(`Scoped window: "${shot.targetWindow.title}" (${shot.targetWindow.processName}, hwnd=${shot.targetWindow.hwnd}).`);
    if (shot.activeWindow) lines.push(`Active foreground window: "${shot.activeWindow.title}" (${shot.activeWindow.processName}, hwnd=${shot.activeWindow.hwnd}).`);
    lines.push(`Safety state: ${this._control === 'user' ? `PAUSED (${this._pausedReason || 'user control'})` : 'active (mouse-move auto-pause enabled)'}.`);

    if (params['includeUiTree']) {
      try {
        const tree = await this.backend.uiTree(
          {
            hwnd: this._scopeMode === 'window' ? this._targetWindow?.hwnd : shot.activeWindow?.hwnd,
            maxDepth: typeof params['maxDepth'] === 'number' ? params['maxDepth'] : 5,
            maxNodes: 80,
          },
          signal,
        );
        if (tree.elements.length > 0) {
          lines.push('UI elements (top match list):');
          for (const el of tree.elements.slice(0, 60)) {
            const label = el.name || el.automationId || '(unnamed)';
            const imgCenter = mapScreenPointToImage(el.center.x, el.center.y, shot);
            lines.push(`- [${el.controlType}] "${label}"${el.automationId ? ` id="${el.automationId}"` : ''} @ (${imgCenter.x},${imgCenter.y})${el.value ? ` val="${el.value}"` : ''}`);
          }
        }
      } catch {
        /* UI tree enrichment is best-effort alongside the image */
      }
    }

    return {
      ok: true,
      output: lines.join('\n'),
      image: `data:${shot.mimeType};base64,${shot.base64}`,
      geometry: shot,
    };
  }

  private async ensureScopedBounds(): Promise<HostDesktopBounds | undefined> {
    if (this._scopeMode !== 'window' || !this._targetWindow) return undefined;
    const { windows } = await this.backend.listWindows();
    const fresh = windows.find((w) => w.hwnd === this._targetWindow!.hwnd);
    if (!fresh) throw new Error(`Scoped window "${this._targetWindow.title}" is closed.`);
    this._targetWindow = fresh;
    return fresh.bounds;
  }

  private async ensureGeometry(signal?: AbortSignal): Promise<HostCaptureGeometry> {
    if (this.lastAgentGeo) return this.lastAgentGeo;
    const shot = await this.backend.capture(this.captureOpts({ maxWidth: 1280, quality: 70 }), signal);
    this.lastAgentGeo = shot;
    return shot;
  }

  async agentInput(
    agentId: string,
    agentName: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<ToolResult> {
    if (!this.backend.supported) {
      return { ok: false, output: `Native laptop input is not yet available on ${this.backend.platform}.` };
    }
    if (!this._enabled) {
      return { ok: false, output: 'Laptop computer control is turned off in Settings. Turn on "Allow agents to control my computer" in Settings -> General or Permissions.' };
    }
    if (!this._active) await this.start();
    this.requestAutoOpen();
    if (this._control === 'user') {
      return {
        ok: false,
        output: `Laptop control is paused (${this._pausedReason || 'user control'}). Wait for the user to click Resume agent before interacting again.`,
      };
    }

    const action = String(params['action'] ?? '').trim();
    if (!action) return { ok: false, output: 'Specify an action for desktop_input.' };

    const localAbort = new AbortController();
    this.activeAbort.add(localAbort);
    const onParentAbort = () => localAbort.abort(new Error('Cancelled.'));
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const combinedSignal = localAbort.signal;

    try {
      // Read-only inspections work without modifying windows or input.
      if (action === 'list_windows') {
        const { windows, monitors } = await this.listWindows(combinedSignal);
        const lines = windows.map((w) => `- hwnd=${w.hwnd} ${w.active ? '[ACTIVE] ' : ''}"${w.title}" (${w.processName}) bounds=${w.bounds.x},${w.bounds.y} ${w.bounds.width}x${w.bounds.height}`);
        return {
          ok: true,
          output: `Open windows (${windows.length}), monitors (${monitors.length}):\n${lines.join('\n') || '(none)'}`,
        };
      }

      if (action === 'ui_tree') {
        const hwnd = typeof params['hwnd'] === 'number'
          ? params['hwnd']
          : this._scopeMode === 'window' ? this._targetWindow?.hwnd : undefined;
        const tree = await this.backend.uiTree(
          {
            hwnd,
            search: typeof params['search'] === 'string' ? params['search'] : undefined,
            maxDepth: typeof params['maxDepth'] === 'number' ? params['maxDepth'] : 6,
            maxNodes: 120,
          },
          combinedSignal,
        );
        const geo = await this.ensureGeometry(combinedSignal);
        const rows = tree.elements.map((el) => {
          const pt = mapScreenPointToImage(el.center.x, el.center.y, geo);
          return `[${el.controlType}] "${el.name || el.automationId || '(unnamed)'}"${el.automationId ? ` id="${el.automationId}"` : ''} @ image(${pt.x},${pt.y}) enabled=${el.enabled}${el.value ? ` val="${el.value}"` : ''}`;
        });
        return {
          ok: true,
          output: `UI elements in "${tree.window?.title || 'foreground'}" (${tree.count}${tree.truncated ? ', truncated' : ''}):\n${rows.join('\n') || '(no matching elements)'}`,
        };
      }

      // If the user is actively moving their mouse, wait politely until they settle.
      if (this._yielding) {
        const ready = await this.waitUntilUserIdle(combinedSignal);
        if (!ready) {
          const st = this.status();
          return {
            ok: false,
            output: st.control === 'user'
              ? `Laptop control is paused (${st.pausedReason || 'user control'}).`
              : 'Timed out waiting for the user to finish moving the mouse.',
          };
        }
      }

      // Guard against sensitive system / password manager windows before sending any input.
      const cursorProbe = await this.backend.cursor(combinedSignal);
      if (isSensitiveWindow(cursorProbe.activeWindow)) {
        this.pause('Paused — sensitive security or password window detected. Complete it yourself, then resume.');
        return { ok: false, output: 'Paused automatically because a sensitive security/password window is active.' };
      }

      if (action === 'launch') {
        if (this._scopeMode === 'window') {
          return { ok: false, output: `Laptop control is currently locked to window "${this._targetWindow?.title}". Ask the user to switch scope to Full Screen before launching a new app.` };
        }
        const app = String(params['app'] ?? '').trim();
        const res = await this.backend.input({ action: 'launch', app }, combinedSignal);
        this.updateExpectedCursor(res.cursor);
        this.recordAction({ agentId, agentName, action: 'launch', summary: `Launched ${app}` });
        return { ok: true, output: `Launched ${app}.` };
      }

      if (action === 'focus_window') {
        if (this._scopeMode === 'window' && this._targetWindow && typeof params['hwnd'] === 'number' && params['hwnd'] !== this._targetWindow.hwnd) {
          return { ok: false, output: `Laptop scope is locked to "${this._targetWindow.title}" (hwnd=${this._targetWindow.hwnd}).` };
        }
        const focused = await this.backend.focusWindow(
          {
            hwnd: this._scopeMode === 'window' && this._targetWindow ? this._targetWindow.hwnd : (typeof params['hwnd'] === 'number' ? params['hwnd'] : undefined),
            title: typeof params['title'] === 'string' ? params['title'] : undefined,
            app: typeof params['app'] === 'string' ? params['app'] : undefined,
          },
          combinedSignal,
        );
        this.updateExpectedCursor(focused.cursor);
        this.recordAction({ agentId, agentName, action: 'focus_window', summary: `Focused "${focused.window.title}"` });
        return { ok: true, output: `Focused window "${focused.window.title}" (${focused.window.processName}, hwnd=${focused.window.hwnd}).` };
      }

      if (action === 'click_element') {
        const hwnd = this._scopeMode === 'window' && this._targetWindow
          ? this._targetWindow.hwnd
          : typeof params['hwnd'] === 'number' ? params['hwnd'] : undefined;
        const clickArgs = {
          hwnd,
          automationId: typeof params['automationId'] === 'string' ? params['automationId'] : undefined,
          name: typeof params['name'] === 'string' ? params['name'] : undefined,
          controlType: typeof params['controlType'] === 'string' ? params['controlType'] : undefined,
          index: typeof params['index'] === 'number' ? params['index'] : 0,
          smooth: true,
        };
        let clicked = await this.backend.clickElement(clickArgs, combinedSignal);
        if (clicked.abortedByUser) {
          if (!this._mouseGuard) {
            this.pause('Paused — you grabbed the mouse.');
            return { ok: false, output: 'Paused automatically because you moved the mouse mid-action.' };
          }
          this.beginUserYield(clicked.cursor);
          const resumed = await this.waitUntilUserIdle(combinedSignal);
          if (!resumed) return { ok: false, output: 'Paused while waiting for you to finish with the mouse.' };
          const recheck = await this.backend.cursor(combinedSignal);
          if (isSensitiveWindow(recheck.activeWindow)) {
            this.pause('Paused — sensitive security or password window detected. Complete it yourself, then resume.');
            return { ok: false, output: 'Paused automatically because a sensitive security/password window is active.' };
          }
          clicked = await this.backend.clickElement(clickArgs, combinedSignal);
          if (clicked.abortedByUser) {
            this.beginUserYield(clicked.cursor);
            return { ok: false, output: 'Yielded to user cursor again before completing click.' };
          }
        }
        this.updateExpectedCursor(clicked.cursor);
        const geo = this.lastAgentGeo ?? this.lastStreamGeo;
        const imgPt = geo ? mapScreenPointToImage(clicked.x, clicked.y, geo) : undefined;
        const label = clicked.clicked.name || clicked.clicked.automationId || clicked.clicked.controlType;
        const summary = `Clicked [${clicked.clicked.controlType}] "${label}"`;
        this.recordAction({
          agentId,
          agentName,
          action: 'click_element',
          summary,
          ...(imgPt ? { x: imgPt.x, y: imgPt.y, viewWidth: geo!.width, viewHeight: geo!.height } : {}),
        });
        return { ok: true, output: `Clicked [${clicked.clicked.controlType}] "${label}" at screen (${clicked.x},${clicked.y}).` };
      }

      // Ensure scoped window is active and get bounds when window-locked.
      const windowBounds = await this.ensureScopedBounds();
      if (this._scopeMode === 'window' && this._targetWindow) {
        await this.backend.focusWindow({ hwnd: this._targetWindow.hwnd }, combinedSignal);
      }

      const spatial = ['click', 'double_click', 'right_click', 'drag', 'scroll', 'move'].includes(action);
      const forward: Record<string, unknown> = { action, smooth: true };
      let imgX: number | undefined;
      let imgY: number | undefined;
      let geo: HostCaptureGeometry | undefined;

      if (spatial) {
        geo = await this.ensureGeometry(combinedSignal);
        const rawXParam = Number(params['x']);
        const rawYParam = Number(params['y']);
        const rawX = action === 'scroll' && !Number.isFinite(rawXParam) ? Math.round(geo.width / 2) : rawXParam;
        const rawY = action === 'scroll' && !Number.isFinite(rawYParam) ? Math.round(geo.height / 2) : rawYParam;
        if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
          return { ok: false, output: `Action "${action}" requires numeric x and y coordinates.` };
        }
        imgX = rawX;
        imgY = rawY;
        const screenPt = mapImagePointToScreen(rawX, rawY, geo);
        if (windowBounds && !isPointInBounds(screenPt.x, screenPt.y, windowBounds)) {
          return {
            ok: false,
            output: `Blocked: (${rawX},${rawY}) falls outside scoped window "${this._targetWindow?.title}". Switch scope to Full Screen or stay inside the window.`,
          };
        }
        forward['x'] = screenPt.x;
        forward['y'] = screenPt.y;
        if (action === 'drag') {
          const endX = Number(params['endX']);
          const endY = Number(params['endY']);
          if (!Number.isFinite(endX) || !Number.isFinite(endY)) {
            return { ok: false, output: 'drag requires endX and endY coordinates.' };
          }
          const endPt = mapImagePointToScreen(endX, endY, geo);
          if (windowBounds && !isPointInBounds(endPt.x, endPt.y, windowBounds)) {
            return { ok: false, output: 'Blocked: drag end coordinates fall outside the scoped window.' };
          }
          forward['endX'] = endPt.x;
          forward['endY'] = endPt.y;
        }
        if (typeof params['button'] === 'number') forward['button'] = params['button'];
        if (action === 'scroll') {
          const scroll = normalizeScrollDelta(params);
          forward['delta'] = scroll.delta;
          if (scroll.deltaX) forward['deltaX'] = scroll.deltaX;
        } else if (typeof params['delta'] === 'number') {
          forward['delta'] = params['delta'];
        }
      } else if (action === 'type') {
        forward['text'] = String(params['text'] ?? '');
      } else if (action === 'key') {
        forward['key'] = String(params['key'] ?? '');
      } else {
        return { ok: false, output: `Unsupported desktop_input action "${action}".` };
      }

      let result = await this.backend.input(forward, combinedSignal);
      if (result.abortedByUser) {
        if (!this._mouseGuard) {
          this.pause('Paused — you grabbed the mouse.');
          return { ok: false, output: 'Paused automatically because you moved the mouse mid-action.' };
        }
        this.beginUserYield(result.cursor);
        const resumed = await this.waitUntilUserIdle(combinedSignal);
        if (!resumed) return { ok: false, output: 'Paused while waiting for you to finish with the mouse.' };
        const recheck = await this.backend.cursor(combinedSignal);
        if (isSensitiveWindow(recheck.activeWindow)) {
          this.pause('Paused — sensitive security or password window detected. Complete it yourself, then resume.');
          return { ok: false, output: 'Paused automatically because a sensitive security/password window is active.' };
        }
        if (this._scopeMode === 'window' && this._targetWindow) {
          await this.backend.focusWindow({ hwnd: this._targetWindow.hwnd }, combinedSignal);
        }
        result = await this.backend.input(forward, combinedSignal);
        if (result.abortedByUser) {
          this.beginUserYield(result.cursor);
          return { ok: false, output: 'Yielded to user cursor again before completing input.' };
        }
      }
      this.updateExpectedCursor(result.cursor);

      const summary = action === 'type'
        ? `Typed ${String(params['text'] ?? '').length} chars`
        : action === 'key'
          ? `Pressed ${String(params['key'] ?? '')}`
          : action === 'scroll'
            ? (() => {
                const dy = Number(forward['delta'] ?? 0);
                const dx = Number(forward['deltaX'] ?? 0);
                const dirLabel = dy !== 0
                  ? `${dy > 0 ? 'down' : 'up'} ${Math.abs(dy)}`
                  : `${dx > 0 ? 'right' : 'left'} ${Math.abs(dx)}`;
                return `scroll ${dirLabel} at (${Math.round(imgX ?? 0)}, ${Math.round(imgY ?? 0)})`;
              })()
            : `${action.replace('_', ' ')} (${Math.round(imgX ?? 0)}, ${Math.round(imgY ?? 0)})`;

      this.recordAction({
        agentId,
        agentName,
        action,
        summary,
        ...(imgX !== undefined && imgY !== undefined && geo ? { x: imgX, y: imgY, viewWidth: geo.width, viewHeight: geo.height } : {}),
      });
      return { ok: true, output: `Executed ${summary}.` };
    } catch (error) {
      return { ok: false, output: (error as Error).message };
    } finally {
      signal?.removeEventListener('abort', onParentAbort);
      this.activeAbort.delete(localAbort);
    }
  }

  /** Forward manual user pointer/key events coming from the live web viewer or mobile touch panel. */
  async humanInput(params: Record<string, unknown>): Promise<void> {
    if (!this.backend.supported) return;
    if (!this._active) await this.start();
    const action = String(params['action'] ?? '').trim();
    const forward: Record<string, unknown> = { action, smooth: false };
    if (['click', 'double_click', 'right_click', 'scroll', 'move', 'drag'].includes(action)) {
      const viewW = Number(params['viewWidth']);
      const viewH = Number(params['viewHeight']);
      const geo = this.lastStreamGeo ?? this.lastAgentGeo ?? (await this.captureStreamFrame());
      const scaleGeo = viewW > 0 && viewH > 0
        ? { originX: geo.originX, originY: geo.originY, scaleX: geo.captureWidth / viewW, scaleY: geo.captureHeight / viewH }
        : geo;
      const pt = mapImagePointToScreen(Number(params['x'] ?? 0), Number(params['y'] ?? 0), scaleGeo);
      forward['x'] = pt.x;
      forward['y'] = pt.y;
      if (action === 'drag') {
        const endPt = mapImagePointToScreen(Number(params['endX'] ?? 0), Number(params['endY'] ?? 0), scaleGeo);
        forward['endX'] = endPt.x;
        forward['endY'] = endPt.y;
      }
      if (typeof params['button'] === 'number') forward['button'] = params['button'];
      if (action === 'scroll') {
        const scroll = normalizeScrollDelta(params);
        forward['delta'] = scroll.delta;
        if (scroll.deltaX) forward['deltaX'] = scroll.deltaX;
      } else if (typeof params['delta'] === 'number') {
        forward['delta'] = params['delta'];
      }
    } else if (action === 'type') {
      forward['text'] = String(params['text'] ?? '');
    } else if (action === 'key') {
      forward['key'] = String(params['key'] ?? '');
    } else if (action === 'launch') {
      forward['app'] = String(params['app'] ?? '');
    } else {
      throw new Error(`Unsupported human input action: ${action}`);
    }
    const res = await this.backend.input(forward);
    this.updateExpectedCursor(res.cursor);
  }

  async dispose(): Promise<void> {
    this._active = false;
    this._yielding = false;
    this.resolveYieldWaiters();
    this.stopWatchdog();
    this.abortInFlight('Server shutting down.');
    await this.backend.dispose();
  }
}

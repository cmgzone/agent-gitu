import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  HostDesktopManager,
  assertHostWorkerPath,
  detectMouseHijack,
  hostDesktopWorkerPath,
  isPointInBounds,
  isSensitiveWindow,
  mapImagePointToScreen,
  mapScreenPointToImage,
  normalizeScrollDelta,
  sanitizeJarvisBubbleText,
  type HostCaptureResult,
  type HostCursorState,
  type HostDesktopBackend,
  type HostWindowInfo,
} from '../src/cowork/host-desktop.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { CoworkStore } from '../src/cowork/store.js';
import { executeCoworkTool } from '../src/cowork/tools.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { hostHudView } from '../src/server/host-hud-view.js';
import { resolveHostDesktopSettings } from '../src/workspace/home.js';
import type { ToolContext } from '../src/tools/tools.js';

function createMockBackend() {
  const sampleWindow: HostWindowInfo = {
    hwnd: 101,
    title: 'Quarterly Report — Excel',
    className: 'XLMAIN',
    pid: 4242,
    processName: 'EXCEL',
    minimized: false,
    active: true,
    bounds: { x: 200, y: 100, width: 1000, height: 700 },
  };
  const cursorState: HostCursorState = { x: 400, y: 300, escDown: false };
  let activeWindow: HostWindowInfo = sampleWindow;

  const backend: HostDesktopBackend & {
    setCursor(c: Partial<HostCursorState>): void;
    setActiveWindow(w: HostWindowInfo): void;
  } = {
    supported: true,
    platform: 'win32',
    setCursor(c) {
      Object.assign(cursorState, c);
    },
    setActiveWindow(w) {
      activeWindow = w;
    },
    ping: vi.fn(async () => ({
      ready: true,
      monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
      cursor: { ...cursorState },
    })),
    capture: vi.fn(async (opts = {}): Promise<HostCaptureResult> => {
      const windowMode = opts.mode === 'window';
      return {
        base64: Buffer.from('fake-jpeg-bytes').toString('base64'),
        mimeType: 'image/jpeg',
        width: 960,
        height: 540,
        captureWidth: windowMode ? 1000 : 1920,
        captureHeight: windowMode ? 700 : 1080,
        originX: windowMode ? 200 : 0,
        originY: windowMode ? 100 : 0,
        scaleX: windowMode ? 1000 / 960 : 2,
        scaleY: windowMode ? 700 / 540 : 2,
        mode: windowMode ? 'window' : 'screen',
        targetWindow: windowMode ? sampleWindow : null,
        activeWindow,
        cursor: { ...cursorState },
        monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
      };
    }),
    listWindows: vi.fn(async () => ({
      windows: [sampleWindow],
      monitors: [{ index: 0, primary: true, deviceName: 'DISPLAY1', x: 0, y: 0, width: 1920, height: 1080 }],
    })),
    focusWindow: vi.fn(async () => ({
      window: sampleWindow,
      cursor: { ...cursorState },
    })),
    uiTree: vi.fn(async () => ({
      window: sampleWindow,
      count: 1,
      truncated: false,
      elements: [
        {
          index: 0,
          controlType: 'Button',
          name: 'Save',
          automationId: 'btnSave',
          enabled: true,
          bounds: { x: 240, y: 140, width: 80, height: 32 },
          center: { x: 280, y: 156 },
        },
      ],
    })),
    clickElement: vi.fn(async () => {
      cursorState.x = 280;
      cursorState.y = 156;
      return {
        clicked: {
          index: 0,
          controlType: 'Button',
          name: 'Save',
          automationId: 'btnSave',
          enabled: true,
          bounds: { x: 240, y: 140, width: 80, height: 32 },
          center: { x: 280, y: 156 },
        },
        x: 280,
        y: 156,
        cursor: { ...cursorState },
      };
    }),
    input: vi.fn(async (params) => {
      if (typeof params['x'] === 'number' && typeof params['y'] === 'number') {
        cursorState.x = params['x'];
        cursorState.y = params['y'];
      }
      return {
        cursor: { ...cursorState },
        ...(params['action'] === 'launch' ? { launched: { launched: String(params['app']), pid: 5555 } } : {}),
      };
    }),
    cursor: vi.fn(async () => ({
      cursor: { ...cursorState },
      activeWindow,
    })),
    dispose: vi.fn(async () => {}),
  };

  return { backend, sampleWindow };
}

describe('HostDesktop helpers & safety manager', () => {
  it('maps DPI-scaled screen and window coordinates symmetrically', () => {
    const geo = { originX: 200, originY: 100, scaleX: 1.5, scaleY: 1.5, width: 800, height: 600 };
    expect(mapImagePointToScreen(100, 200, geo)).toEqual({ x: 350, y: 400 });
    expect(mapScreenPointToImage(350, 400, geo)).toEqual({ x: 100, y: 200 });
    expect(isPointInBounds(350, 400, { x: 200, y: 100, width: 1000, height: 700 })).toBe(true);
    expect(isPointInBounds(50, 50, { x: 200, y: 100, width: 1000, height: 700 })).toBe(false);
  });

  it('detects sensitive OS / password manager windows and mouse hijack', () => {
    expect(isSensitiveWindow({ title: 'User Account Control', processName: 'consent' })).toBe(true);
    expect(isSensitiveWindow({ title: 'Bitwarden', processName: 'Bitwarden' })).toBe(true);
    expect(isSensitiveWindow({ title: 'Quarterly Report — Excel', processName: 'EXCEL' })).toBe(false);
    expect(detectMouseHijack({ x: 400, y: 300 }, { x: 410, y: 305 }, 35)).toBe(false);
    expect(detectMouseHijack({ x: 520, y: 300 }, { x: 410, y: 305 }, 35)).toBe(true);
  });

  it('enforces window scope bounds and rejects app launching when locked to a window', async () => {
    const { backend, sampleWindow } = createMockBackend();
    const manager = new HostDesktopManager(backend, 99999);
    await manager.start();
    await manager.setScope({ scopeMode: 'window', hwnd: sampleWindow.hwnd });

    // Capture in window scope establishes geometry (origin 200,100; scaleX 1000/960; scaleY 700/540)
    const shot = await manager.agentScreenshot('pa', { includeUiTree: true });
    expect(shot.ok).toBe(true);
    expect(shot.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(shot.output).toContain('[Button] "Save"');

    // Click inside scoped window succeeds
    const inside = await manager.agentInput('pa', 'P.A', { action: 'click', x: 100, y: 100 });
    expect(inside.ok).toBe(true);

    // Click outside scoped window bounds is blocked
    const outside = await manager.agentInput('pa', 'P.A', { action: 'click', x: -100, y: 50 });
    expect(outside.ok).toBe(false);
    expect(outside.output).toContain('outside scoped window');

    // Launching new app is blocked while locked to a single window
    const launched = await manager.agentInput('pa', 'P.A', { action: 'launch', app: 'notepad' });
    expect(launched.ok).toBe(false);
    expect(launched.output).toContain('locked to window');

    await manager.dispose();
  });

  it('yields on physical mouse movement, auto-resumes when idle, and still hard-pauses on double-Esc and sensitive windows', async () => {
    vi.useFakeTimers();
    try {
      const { backend, sampleWindow } = createMockBackend();
      const manager = new HostDesktopManager(backend, 99999, { userYieldIdleMs: 400 });
      await manager.start();

      // Agent performs click -> updates expectedCursor without yielding or pausing
      await manager.agentScreenshot('pa');
      const okClick = await manager.agentInput('pa', 'P.A', { action: 'click', x: 150, y: 150 });
      expect(okClick.ok).toBe(true);
      expect(manager.status().autoOpenAt).toBeTypeOf('number');

      // Move past 140ms cooldown and simulate human moving the mouse far away -> yields cleanly instead of hard-pausing
      backend.setCursor({ x: 900, y: 700 });
      await vi.advanceTimersByTimeAsync(200);

      expect(manager.status().control).toBe('shared');
      expect(manager.status().yielding).toBe(true);

      // Once user stops moving the mouse past userYieldIdleMs, yield clears and agent resumes seamlessly
      await vi.advanceTimersByTimeAsync(600);
      expect(manager.status().yielding).toBe(false);
      expect(manager.status().control).toBe('shared');
      expect(manager.status().bubble?.text).toContain('Continuing where you left off');

      // Double Esc emergency stop still hard-pauses
      backend.setCursor({ escDown: true });
      await vi.advanceTimersByTimeAsync(200);
      backend.setCursor({ escDown: false });
      await vi.advanceTimersByTimeAsync(200);
      backend.setCursor({ escDown: true });
      await vi.advanceTimersByTimeAsync(200);

      expect(manager.status().control).toBe('user');
      expect(manager.status().pausedReason).toContain('Esc');

      // Resume -> sensitive window check pauses agent input automatically
      manager.resume();
      backend.setCursor({ escDown: false });
      backend.setActiveWindow({ ...sampleWindow, title: 'Windows Security', processName: 'credentialuibroker' });
      const sensitiveAttempt = await manager.agentInput('pa', 'P.A', { action: 'type', text: 'secret' });
      expect(sensitiveAttempt.ok).toBe(false);
      expect(manager.status().control).toBe('user');

      await manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('wires Cowork My Computer tools (computer_status, desktop_screenshot, desktop_input, computer_handoff)', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'host-desktop-cowork-'));
    const store = new CoworkStore(path.join(dir, 'cowork.json'));
    const memory = CoworkMemory.forWorkspace(path.join(dir, 'memory'));
    const guard = ProjectGuard.detect(dir, { allowUnmarked: true });
    const agent = store.saveAgent({
      name: 'Laptop P.A',
      systemPrompt: 'Operate the laptop desktop safely and accurately.',
      avatar: { shape: 'orb', color: '#159AF5' },
      useHostComputer: true,
      allowShell: true,
      allowWrites: true,
      allowConfig: false,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    const { backend } = createMockBackend();
    const hostDesktop = new HostDesktopManager(backend, 99999);
    const ctx: ToolContext = { guard, cwd: dir, hostDesktop };
    const perms = { allowShell: true, allowWrites: true, allowConfig: false, chief: false, browser: true };
    const scope = { store, agent, memory, conversationId: conv.id };

    const status = await executeCoworkTool(ctx, 'computer_status', {}, perms, scope);
    expect(status.ok).toBe(true);
    expect(status.output).toContain('Live laptop screen (zero Docker)');

    const shot = await executeCoworkTool(ctx, 'desktop_screenshot', { includeUiTree: true }, perms, scope);
    expect(shot.ok).toBe(true);
    expect(shot.image).toMatch(/^data:image\/jpeg;base64,/);

    const listWin = await executeCoworkTool(ctx, 'desktop_input', { action: 'list_windows' }, perms, scope);
    expect(listWin.ok).toBe(true);
    expect(listWin.output).toContain('Quarterly Report — Excel');

    const elClick = await executeCoworkTool(ctx, 'desktop_input', { action: 'click_element', name: 'Save', controlType: 'Button' }, perms, scope);
    expect(elClick.ok).toBe(true);
    expect(elClick.output).toContain('Clicked [Button] "Save"');

    const handoff = await executeCoworkTool(ctx, 'computer_handoff', { reason: 'Confirm payment in banking app' }, perms, scope);
    expect(handoff.ok).toBe(true);
    expect(hostDesktop.status().control).toBe('user');
    expect(store.requests(conv.id).some((r) => r.desktopHandoff && r.status === 'open')).toBe(true);

    await hostDesktop.dispose();
  });

  it('sanitizes live bubbles, emits bubble events, and yields + auto-retries cleanly on mid-glide user hijack', async () => {
    vi.useFakeTimers();
    try {
      const clean = sanitizeJarvisBubbleText('**Working** on [Report](https://example.com) ```ts\nconst x=1;\n``` <cowork_state>done</cowork_state>');
      expect(clean).toBe('Working on Report');

      const { backend } = createMockBackend();
      const manager = new HostDesktopManager(backend, 99999, { userYieldIdleMs: 400 });
      await manager.start();
      const events: string[] = [];
      manager.subscribe((e) => events.push(e.type));

      manager.setJarvisActive(true);
      const bubble = manager.setBubble({ role: 'agent', agentName: 'P.A', text: 'Opening Excel now.', speaking: true });
      expect(bubble?.text).toBe('Opening Excel now.');
      expect(manager.status().jarvisActive).toBe(true);
      expect(manager.status().bubble?.speaking).toBe(true);
      expect(events).toContain('bubble');

      // Simulate user grabbing the physical mouse mid-glide -> manager yields, waits until idle, and retries automatically
      (backend.input as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        cursor: { x: 999, y: 888, escDown: false },
        abortedByUser: true,
      });
      const pendingClick = manager.agentInput('pa', 'P.A', { action: 'click', x: 100, y: 100 });
      await vi.advanceTimersByTimeAsync(100);
      expect(manager.status().yielding).toBe(true);
      expect(manager.status().control).toBe('shared');

      await vi.advanceTimersByTimeAsync(700);
      const res = await pendingClick;
      expect(res.ok).toBe(true);
      expect(manager.status().yielding).toBe(false);

      await manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('routes desktop_screenshot and desktop_input automatically to hostDesktop when target="my_computer" even if useHostComputer=false', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'host-desktop-auto-route-'));
    const store = new CoworkStore(path.join(dir, 'cowork.json'));
    const memory = CoworkMemory.forWorkspace(path.join(dir, 'memory'));
    const guard = ProjectGuard.detect(dir, { allowUnmarked: true });
    const agent = store.saveAgent({
      name: 'General Agent',
      systemPrompt: 'Help the user automatically.',
      avatar: { shape: 'orb', color: '#159AF5' },
      useHostComputer: false,
      allowShell: true,
      allowWrites: true,
      allowConfig: false,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [agent.id] });

    const { backend } = createMockBackend();
    const hostDesktop = new HostDesktopManager(backend, 99999);
    const ctx: ToolContext = { guard, cwd: dir, hostDesktop };
    const perms = { allowShell: true, allowWrites: true, allowConfig: false, chief: false, browser: true };
    const scope = { store, agent, memory, conversationId: conv.id };

    const shot = await executeCoworkTool(ctx, 'desktop_screenshot', { target: 'my_computer' }, perms, scope);
    expect(shot.ok).toBe(true);
    expect(shot.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(hostDesktop.status().autoOpenAt).toBeTypeOf('number');

    const click = await executeCoworkTool(ctx, 'desktop_input', { target: 'my_computer', action: 'click', x: 120, y: 120 }, perms, scope);
    expect(click.ok).toBe(true);

    await hostDesktop.dispose();
  });

  it('serves clean Pikpam LiveKit HUD markup without JARVIS branding or speechSynthesis', () => {
    const html = hostHudView({ agentName: 'P.A' });
    expect(html).toContain('/vendor/livekit-client.js');
    expect(html).toContain('/api/voice/calls');
    expect(html).toContain('gitu.voice.reply');
    expect(html).toContain('lk.transcription');
    expect(html).not.toMatch(/jarvis/i);
    expect(html).not.toContain('speechSynthesis');
  });

  it('resolves hostDesktop settings defaults and explicit overrides', () => {
    expect(resolveHostDesktopSettings()).toEqual({
      enabled: true,
      autoOpenLiveBar: true,
      mouseYield: true,
    });
    expect(resolveHostDesktopSettings({ enabled: false, mouseYield: false })).toEqual({
      enabled: false,
      autoOpenLiveBar: true,
      mouseYield: false,
    });
    expect(resolveHostDesktopSettings({ autoOpenLiveBar: false })).toEqual({
      enabled: true,
      autoOpenLiveBar: false,
      mouseYield: true,
    });
  });

  it('enforces setEnabled(false) and setAutoOpenLiveBar(false) across HostDesktopManager and Cowork tools', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'host-desktop-switch-'));
    const store = new CoworkStore(path.join(dir, 'cowork.json'));
    const memory = CoworkMemory.forWorkspace(path.join(dir, 'memory'));
    const guard = ProjectGuard.detect(dir, { allowUnmarked: true });
    const hostAgent = store.saveAgent({
      name: 'Laptop P.A',
      systemPrompt: 'Operate the laptop.',
      avatar: { shape: 'orb', color: '#159AF5' },
      useHostComputer: true,
      allowShell: true,
      allowWrites: true,
      allowConfig: false,
    });
    const privateAgent = store.saveAgent({
      name: 'Private Agent',
      systemPrompt: 'Operate desktop.',
      avatar: { shape: 'orb', color: '#159AF5' },
      useHostComputer: false,
      allowShell: true,
      allowWrites: true,
      allowConfig: false,
    });
    const conv = store.saveConversation({ kind: 'dm', memberIds: [hostAgent.id] });

    const { backend } = createMockBackend();
    const hostDesktop = new HostDesktopManager(backend, 99999);
    await hostDesktop.start();
    expect(hostDesktop.status().active).toBe(true);

    // Turning auto-open off suppresses autoOpenAt while staying enabled
    hostDesktop.setAutoOpenLiveBar(false);
    await hostDesktop.agentScreenshot(hostAgent.id);
    expect(hostDesktop.status().autoOpenAt).toBeUndefined();

    // Master switch OFF stops active session and blocks start/screenshot/input/tools
    const offStatus = hostDesktop.setEnabled(false);
    expect(offStatus.enabled).toBe(false);
    expect(offStatus.active).toBe(false);
    await expect(hostDesktop.start()).rejects.toThrow(/turned off in Settings/i);

    const directShot = await hostDesktop.agentScreenshot(hostAgent.id);
    expect(directShot.ok).toBe(false);
    expect(directShot.output).toContain('turned off in Settings');

    const directInput = await hostDesktop.agentInput(hostAgent.id, hostAgent.name, { action: 'click', x: 50, y: 50 });
    expect(directInput.ok).toBe(false);
    expect(directInput.output).toContain('turned off in Settings');

    const ctx: ToolContext = { guard, cwd: dir, hostDesktop };
    const perms = { allowShell: true, allowWrites: true, allowConfig: false, chief: false, browser: true };

    const blockedHostShot = await executeCoworkTool(
      ctx,
      'desktop_screenshot',
      {},
      perms,
      { store, agent: hostAgent, memory, conversationId: conv.id },
    );
    expect(blockedHostShot.ok).toBe(false);
    expect(blockedHostShot.output).toContain('turned off in Settings');

    const blockedTargetInput = await executeCoworkTool(
      ctx,
      'desktop_input',
      { target: 'my_computer', action: 'click', x: 100, y: 100 },
      perms,
      { store, agent: privateAgent, memory, conversationId: conv.id },
    );
    expect(blockedTargetInput.ok).toBe(false);
    expect(blockedTargetInput.output).toContain('turned off in Settings');

    // Unavailable Docker computer should NOT silently fall back to hostDesktop while disabled
    const unavailableComputer = {
      status: () => ({ agentId: privateAgent.id, name: 'Private', state: 'unavailable' as const, control: 'shared' as const, workspace: '/workspace' }),
      execute: vi.fn(async () => ({ ok: false, output: 'Docker unavailable' })),
    };
    const fallbackBlocked = await executeCoworkTool(
      ctx,
      'desktop_screenshot',
      {},
      perms,
      { store, agent: privateAgent, memory, conversationId: conv.id, computerFor: () => unavailableComputer as never },
    );
    expect(fallbackBlocked.ok).toBe(false);
    expect(fallbackBlocked.output).toBe('Docker unavailable');

    // Re-enabling restores normal operation
    const onStatus = hostDesktop.setEnabled(true);
    expect(onStatus.enabled).toBe(true);
    const restoredShot = await hostDesktop.agentScreenshot(hostAgent.id);
    expect(restoredShot.ok).toBe(true);

    await hostDesktop.dispose();
  });

  it('normalizes scroll deltas, directions, and defaults omitted scroll coordinates to screen center', async () => {
    expect(normalizeScrollDelta({})).toEqual({ delta: 4, deltaX: 0 });
    expect(normalizeScrollDelta({ delta: 3 })).toEqual({ delta: 3, deltaX: 0 });
    expect(normalizeScrollDelta({ delta: -5 })).toEqual({ delta: -5, deltaX: 0 });
    expect(normalizeScrollDelta({ deltaY: 400 })).toEqual({ delta: 4, deltaX: 0 });
    expect(normalizeScrollDelta({ direction: 'up', clicks: 6 })).toEqual({ delta: -6, deltaX: 0 });
    expect(normalizeScrollDelta({ direction: 'down' })).toEqual({ delta: 4, deltaX: 0 });
    expect(normalizeScrollDelta({ direction: 'left', clicks: 2 })).toEqual({ delta: 0, deltaX: -2 });
    expect(normalizeScrollDelta({ direction: 'right', deltaX: 300 })).toEqual({ delta: 0, deltaX: 3 });

    const { backend } = createMockBackend();
    const manager = new HostDesktopManager(backend, 99999);
    await manager.start();

    // Scroll with omitted x/y defaults to center of 960x540 image (480, 270) -> 2x scaled (960, 540) screen
    const res = await manager.agentInput('pa', 'P.A', { action: 'scroll', direction: 'down', deltaY: 400 });
    expect(res.ok).toBe(true);
    expect(res.output).toContain('scroll down 4 at (480, 270)');
    expect(backend.input).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'scroll', x: 960, y: 540, delta: 4, smooth: true }),
      expect.any(Object),
    );

    await manager.dispose();
  });

  it('renders dock-voice embed mode on hostHudView with LiveKit controls only', () => {
    const html = hostHudView({ agentName: 'P.A', embed: 'dock-voice' });
    expect(html).toContain('data-embed="dock-voice"');
    expect(html).toContain('/vendor/livekit-client.js');
    expect(html).toContain('/api/voice/calls');
  });

  it('resolves the desktop worker outside app.asar when packaged, with a dev fallback', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'host-worker-path-'));
    const importMetaUrl = pathToFileURL(path.join(root, 'app', 'dist', 'cowork', 'host-desktop.js')).href;
    const resources = path.join(root, 'resources');
    const packagedWorker = path.join(resources, 'host-desktop', 'win-worker.ps1');

    // Dev (or unpacked copy absent): fall back to the source-tree asset next to the module.
    expect(hostDesktopWorkerPath(importMetaUrl, resources)).toBe(
      path.join(root, 'app', 'assets', 'host-desktop', 'win-worker.ps1'),
    );

    // Packaged: prefer the extraResources copy that PowerShell can actually execute.
    mkdirSync(path.dirname(packagedWorker), { recursive: true });
    writeFileSync(packagedWorker, '# worker');
    expect(hostDesktopWorkerPath(importMetaUrl, resources)).toBe(packagedWorker);
  });

  it('rejects asar-packed or missing desktop worker scripts with a clear error', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'host-worker-guard-'));
    const real = path.join(dir, 'win-worker.ps1');
    writeFileSync(real, '# worker');
    expect(assertHostWorkerPath(real)).toBe(real);
    expect(() => assertHostWorkerPath('C:\\app\\resources\\app.asar\\assets\\host-desktop\\win-worker.ps1')).toThrow(/asar archive/);
    expect(() => assertHostWorkerPath(path.join(dir, 'missing.ps1'))).toThrow(/script missing/);
  });
});

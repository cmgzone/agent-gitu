import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const dock = require('../desktop/dock-manager.cjs');

describe('desktop floating agent dock manager', () => {
  it('normalizes and persists dock preferences safely', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-dock-'));
    const prefsFile = path.join(dir, 'desktop-dock.json');

    const defaults = dock.loadDockPrefs(prefsFile);
    expect(defaults).toEqual({
      enabled: true,
      edge: 'right',
      collapsed: false,
      includeCodingShortcut: true,
      pinnedAgentIds: null,
      alwaysOnTopChat: true,
    });

    const saved = dock.saveDockPrefs(prefsFile, {
      enabled: true,
      edge: 'bottom',
      collapsed: false,
      includeCodingShortcut: false,
      pinnedAgentIds: ['ag-1', 'ag-2', 'ag-1', '  '],
      alwaysOnTopChat: false,
    });
    expect(saved.edge).toBe('bottom');
    expect(saved.includeCodingShortcut).toBe(false);
    expect(saved.pinnedAgentIds).toEqual(['ag-1', 'ag-2']);
    expect(saved.alwaysOnTopChat).toBe(false);

    const reloaded = dock.loadDockPrefs(prefsFile);
    expect(reloaded).toEqual(saved);
    expect(JSON.parse(readFileSync(prefsFile, 'utf8')).edge).toBe('bottom');
  });

  it('computes screen-clamped dock and quick-chat bounds for right, left, and bottom edges', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

    const rightDock = dock.computeDockBounds(workArea, 'right', 5, false);
    expect(rightDock.x + rightDock.width).toBeLessThanOrEqual(workArea.width);
    const rightChat = dock.computeChatBounds(workArea, rightDock, 'right');
    expect(rightChat.x + rightChat.width).toBeLessThan(rightDock.x);
    expect(rightChat.y).toBeGreaterThanOrEqual(10);

    const leftDock = dock.computeDockBounds(workArea, 'left', 4, false);
    expect(leftDock.x).toBeGreaterThanOrEqual(0);
    const leftChat = dock.computeChatBounds(workArea, leftDock, 'left');
    expect(leftChat.x).toBeGreaterThan(leftDock.x + leftDock.width);

    const bottomDock = dock.computeDockBounds(workArea, 'bottom', 6, false);
    expect(bottomDock.width).toBeGreaterThan(bottomDock.height);
    const bottomChat = dock.computeChatBounds(workArea, bottomDock, 'bottom');
    expect(bottomChat.y + bottomChat.height).toBeLessThan(bottomDock.y);

    const collapsedDock = dock.computeDockBounds(workArea, 'right', 5, true);
    expect(collapsedDock.width).toBeLessThan(30);
  });

  it('maps character shapes, silhouettes, and app teammate defaults identically to the main UI', () => {
    expect(dock.spriteNameFromShape('dot-orb')).toBe('orb');
    expect(dock.spriteNameFromShape('dot-hexa')).toBe('hexa');
    expect(dock.spriteNameFromShape('star')).toBe('nova');
    expect(dock.spriteNameFromShape('cube')).toBe('block');
    expect(dock.spriteNameFromShape('dot-blue')).toBe('block');
    expect(dock.spriteNameFromShape('dot-mint')).toBe('hexa');
    expect(dock.spriteNameFromShape('unknown')).toBe('orb');

    expect(dock.characterSilhouetteFromShape('dot-orb')).toBe('blob');
    expect(dock.characterSilhouetteFromShape('dot-block')).toBe('squircle');
    expect(dock.characterSilhouetteFromShape('dot-hexa')).toBe('cloud');
    expect(dock.characterSilhouetteFromShape('dot-nova')).toBe('triangle');
    expect(dock.characterSilhouetteFromShape('dot-tip')).toBe('drop');
    expect(dock.characterSilhouetteFromShape('dot-dia')).toBe('pill');

    expect(dock.resolveAgentCharacter({ id: 'pa', name: 'P.A' })).toEqual({
      character: 'orb',
      silhouette: 'blob',
      color: '#ff6b57',
    });
    expect(dock.resolveAgentCharacter({ id: 'forge', name: 'Forge' })).toEqual({
      character: 'hexa',
      silhouette: 'cloud',
      color: '#3fd68f',
    });
    expect(dock.resolveAgentCharacter({ id: 'custom', name: 'Maya', avatar: { shape: 'dot-luna', color: '#9C6DF2' } })).toEqual({
      character: 'luna',
      silhouette: 'cloud',
      color: '#9c6df2',
    });
    expect(dock.CODING_CHARACTER).toEqual({
      character: 'orb',
      silhouette: 'blob',
      color: '#60a5fa',
    });
  });

  it('counts dock slots from one shared rule', () => {
    const base = {
      enabled: true,
      edge: 'right',
      collapsed: false,
      includeCodingShortcut: true,
      pinnedAgentIds: null,
      alwaysOnTopChat: true,
    };
    // No agents known yet: default preview of four agent slots + coding.
    expect(dock.computeSlotCount(base)).toBe(5);
    expect(dock.computeSlotCount(base, ['a', 'b', 'c'])).toBe(4);
    // Auto-pin is capped at five agents.
    expect(dock.computeSlotCount(base, ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe(6);

    // Explicit pins are intersected with known agents once a snapshot exists,
    // but trusted as-is before the first fetch.
    const pinned = { ...base, pinnedAgentIds: ['a', 'b', 'gone'] };
    expect(dock.computeSlotCount(pinned, ['a', 'b', 'c'])).toBe(3);
    expect(dock.computeSlotCount(pinned)).toBe(4);

    // Live controls add at most two slots; the coding shortcut is optional.
    const noCoding = { ...base, includeCodingShortcut: false };
    expect(dock.computeSlotCount(noCoding, [], 1)).toBe(5);
    expect(dock.computeSlotCount(noCoding, [], 9)).toBe(6);
    expect(dock.computeSlotCount({ ...noCoding, pinnedAgentIds: [] }, [])).toBe(0);
  });

  it('picks the work area of the display holding the main app window', () => {
    const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
    const secondary = { workArea: { x: 1920, y: 0, width: 1280, height: 984 } };
    const screenApi = {
      getPrimaryDisplay: () => primary,
      getDisplayMatching: (bounds: { x: number }) => (bounds.x >= 1920 ? secondary : primary),
    };

    expect(dock.workAreaFor(screenApi, { x: 0, y: 0, width: 800, height: 600 })).toEqual(primary.workArea);
    expect(dock.workAreaFor(screenApi, { x: 2000, y: 100, width: 800, height: 600 })).toEqual(secondary.workArea);
    // No anchor window: keep the primary display.
    expect(dock.workAreaFor(screenApi, null)).toEqual(primary.workArea);
    // A broken screen API must never crash the dock.
    expect(dock.workAreaFor({ getPrimaryDisplay: () => { throw new Error('boom'); } }, null)).toEqual({
      x: 0,
      y: 0,
      width: 1440,
      height: 900,
    });
    expect(dock.workAreaFor(null, null)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  });

  it('ships valid dock & quick-chat HTML synced with the main <agent-avatar> component', () => {
    const srcAvatar = readFileSync(path.resolve('src/server/ui-assets/scripts/agent-avatar.js'), 'utf8');
    const dockAvatar = readFileSync(path.resolve('desktop/agent-avatar.js'), 'utf8');
    expect(dockAvatar).toBe(srcAvatar);

    for (const file of ['desktop/dock.html', 'desktop/quick-chat.html']) {
      const html = readFileSync(path.resolve(file), 'utf8');
      expect(html).toContain('<script src="./agent-avatar.js"></script>');
      expect(html).toContain('agent-avatar');
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
      expect(scripts.length).toBeGreaterThanOrEqual(1);
      for (const body of scripts) {
        expect(() => new Function(body)).not.toThrow();
      }
    }
  });

  it('caches codingActivity and broadcasts state on setTheme and refresh without throwing', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-dock-mgr-'));
    const prefsFile = path.join(dir, 'desktop-dock.json');
    let failAgentsFetch = false;
    const mockFetch = async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/api/cowork/agents')) {
        if (failAgentsFetch) {
          return new Response(JSON.stringify({ error: 'Offline' }), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            agents: [{ id: 'pa', name: 'P.A' }],
            busyAgentIds: [],
            waitingAgentIds: [],
            agentActivities: {},
            codingActive: true,
            codingActivity: { tool: 'terminal', text: 'Running tests' },
            space: { id: 'sp-1', name: 'Default' },
            spaces: [{ id: 'sp-1', name: 'Default' }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const mgr = dock.createDockManager({
      getActiveOrigin: () => 'http://127.0.0.1:8321',
      getPrefsPath: () => prefsFile,
      getSessionFetch: () => mockFetch as unknown as typeof fetch,
    });

    expect(() => mgr.setTheme('dark')).not.toThrow();
    const first = await mgr.refresh();
    expect(first.ok).toBe(true);
    expect(first.codingActive).toBe(true);
    expect(first.codingActivity).toEqual({ tool: 'terminal', text: 'Running tests' });

    failAgentsFetch = true;
    const fallback = await mgr.refresh();
    expect(fallback.ok).toBe(false);
    expect(fallback.codingActivity).toEqual({ tool: 'terminal', text: 'Running tests' });
    expect(() => mgr.setTheme('light')).not.toThrow();
  });
});

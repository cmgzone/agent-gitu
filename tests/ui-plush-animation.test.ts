import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createContext, Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_CSS, CHARACTER_JS, characterHtml } from '../src/server/ui-characters.js';
import { UI_HTML } from '../src/server/ui.js';

const AVATAR_SCRIPT = readFileSync(path.resolve('src/server/ui-assets/scripts/agent-avatar.js'), 'utf8');
const NARRATION_SCRIPT = readFileSync(path.resolve('src/server/ui-assets/scripts/narration.js'), 'utf8');
const EVENTS_SCRIPT = readFileSync(path.resolve('src/server/ui-assets/scripts/events.js'), 'utf8');

describe('shared agent character rendering', () => {
  it('uses the same clay renderer in server-built and browser-rendered surfaces', () => {
    const context = createContext({}); new Script(CHARACTER_JS).runInContext(context);
    for (const name of ['orb', 'block', 'tip', 'hexa', 'nova', 'dia', 'penta', 'luna', 'plus', 'pill']) {
      const html = context.characterHtml(name, '#e66ca9');
      expect(html).toBe(characterHtml(name, '#e66ca9'));
      expect(html).toContain('<agent-avatar');
      expect(html).toContain('shape="');
      expect(html).toContain('accent="#e66ca9"');
      expect(html).toContain('data-character="' + name + '"');
      expect(html).not.toMatch(/<script|onload|setInterval|data:/);
    }
  });
  it('maps legacy character names onto clay silhouettes and drops unsafe attributes', () => {
    expect(characterHtml('orb', '#E66CA9')).toBe(characterHtml('orb', '#e66ca9'));
    expect(characterHtml('orb')).toContain('shape="blob"');
    expect(characterHtml('luna')).toContain('shape="cloud"');
    expect(characterHtml('constructor')).toContain('shape="blob"');
    expect(characterHtml('orb', 'javascript:alert(1)')).not.toContain('javascript');
    expect(characterHtml('orb', '#e66ca9', '" onload="bad')).not.toMatch(/onload|bad/);
    expect(CHARACTER_CSS).toContain('prefers-reduced-motion: reduce');
    expect(CHARACTER_CSS).toContain('.subagent-orb > .cw-char { animation:none; transform:none; }');
  });
  it('uses Agent Gitu blob silhouette on the Code mode working indicator matching home and mascot', () => {
    expect(UI_HTML).toContain('<agent-avatar id="workingAvatar" shape="blob" expression="thinking" accent="#60a5fa"');
    expect(UI_HTML).toContain('<agent-avatar id="mascotAvatar" shape="blob" expression="idle" accent="#60a5fa"');
  });

  it('maps different agent actions to distinct expressions and movements without stopping during response', () => {
    const context = createContext({
      window: {},
      clearTimeout,
      setTimeout,
    });
    new Script(AVATAR_SCRIPT).runInContext(context);

    const expected: Array<[unknown, { expression: string; move: string; action: string }]> = [
      [{ phase: 'responding', text: 'Responding…' }, { expression: 'speaking', move: 'speak', action: 'responding' }],
      [{ phase: 'reasoning', text: 'Thinking…' }, { expression: 'thinking', move: 'ponder', action: 'thinking' }],
      [{ tool: 'read_file', detail: 'read src/index.ts' }, { expression: 'focused', move: 'read', action: 'reading' }],
      [{ tool: 'search_files', detail: 'search auth' }, { expression: 'focused', move: 'search', action: 'searching' }],
      [{ tool: 'write_file', detail: 'write app.ts' }, { expression: 'focused', move: 'type', action: 'coding' }],
      [{ tool: 'run_command', detail: '$ npm test' }, { expression: 'focused', move: 'run', action: 'shell' }],
      [{ tool: 'browse', webUrl: 'https://example.com' }, { expression: 'focused', move: 'orbit', action: 'browsing' }],
      [{ tool: 'desktop_screenshot' }, { expression: 'focused', move: 'pilot', action: 'desktop' }],
      [{ tool: 'switch_computer' }, { expression: 'happy', move: 'hop', action: 'switch' }],
      [{ tool: 'message_teammate' }, { expression: 'speaking', move: 'wave', action: 'coordinating' }],
      [{ waiting: true, text: 'Waiting for your answers…' }, { expression: 'surprised', move: 'nod', action: 'waiting' }],
      [{ tool: 'read_file', toolOk: false }, { expression: 'surprised', move: 'shake', action: 'error' }],
    ];
    for (const [input, want] of expected) {
      expect(context.resolveAgentAvatarAction(input)).toEqual(want);
    }

    const attrs: Record<string, string> = {};
    const avatarEl: any = {
      hidden: false,
      getAttribute: (k: string) => attrs[k] ?? null,
      setAttribute: (k: string, v: string) => { attrs[k] = String(v); },
      removeAttribute: (k: string) => { delete attrs[k]; },
      playMove: vi.fn(),
      stopMove: vi.fn(),
    };

    context.driveAgentAvatar(avatarEl, { phase: 'responding', text: 'Responding…' }, true, { keepVisible: true });
    expect(avatarEl.hidden).toBe(false);
    expect(attrs.expression).toBe('speaking');
    expect(attrs['data-action']).toBe('responding');
    expect(avatarEl.playMove).toHaveBeenCalledWith('speak', true);

    context.driveAgentAvatar(avatarEl, '', false, { keepVisible: true });
    expect(avatarEl.hidden).toBe(false);
    expect(attrs.expression).toBe('idle');
    expect(attrs['data-action']).toBeUndefined();
    expect(avatarEl.stopMove).toHaveBeenCalledTimes(1);
  });

  it('keeps #workingAvatar animating with speak movement while Code mode streams a response', () => {
    const workingAttrs: Record<string, string> = {};
    const workingAvatar: any = {
      hidden: true,
      getAttribute: (k: string) => workingAttrs[k] ?? null,
      setAttribute: (k: string, v: string) => { workingAttrs[k] = String(v); },
      removeAttribute: (k: string) => { delete workingAttrs[k]; },
      playMove: vi.fn(),
      stopMove: vi.fn(),
    };
    const workingBox: any = {
      style: { display: 'none' },
      classList: { remove: vi.fn(), add: vi.fn() },
      querySelector: (sel: string) => (sel === 'agent-avatar' ? workingAvatar : null),
    };
    const elements: Record<string, any> = {
      working: workingBox,
      workingText: { textContent: '' },
      workingToolIcon: { hidden: true, innerHTML: '', _sig: '' },
      workingElapsed: { textContent: '' },
      workingReasoning: { textContent: '', hidden: true, scrollHeight: 0, scrollTop: 0, clientHeight: 0 },
      stream: { querySelectorAll: () => [], scrollHeight: 0, scrollTop: 0, clientHeight: 0 },
    };
    const mascotMode = vi.fn();
    const sess: any = {
      chatish: true,
      replaying: false,
      session: { status: 'running' },
      nodes: {},
    };
    const makeNode = (tag: string) => {
      const txtAttrs: Record<string, string> = {};
      const txtEl: any = {
        textContent: '',
        innerHTML: '',
        classList: { add: vi.fn() },
        getAttribute: (k: string) => txtAttrs[k] ?? null,
        setAttribute: (k: string, v: string) => { txtAttrs[k] = String(v); },
        querySelector: () => null,
      };
      return {
        tagName: tag,
        className: '',
        dataset: {},
        innerHTML: '',
        textContent: '',
        children: [],
        querySelector: (s: string) => (s === '.txt' ? txtEl : null),
        remove: vi.fn(),
      };
    };
    const context = createContext({
      window: {},
      document: {
        hidden: false,
        createElement: makeNode,
        createTextNode: (t: string) => t,
        querySelectorAll: () => [],
        querySelector: () => null,
      },
      S: { active: 'r1', sessions: { r1: sess } },
      $: (id: string) => elements[id] || null,
      esc: (v: unknown) => String(v ?? ''),
      shortText: (v: unknown) => String(v ?? ''),
      devMode: () => false,
      renderResponseText: (v: string) => v,
      renderReasoningStream: vi.fn(),
      reportRepeatsReply: () => false,
      clearRenderedReport: vi.fn(),
      queueStreamText: (el: any, chunk: string) => { if (el) el.textContent += chunk; },
      flushStreamText: vi.fn(),
      appendLive: vi.fn(),
      insertTimelineNode: vi.fn(),
      followActiveToolActivity: vi.fn(),
      stickScroll: vi.fn(),
      updateApproach: vi.fn(),
      toolActivityBoundary: () => false,
      sealToolActivityGroup: vi.fn(),
      mascotState: mascotMode,
      mascotPulse: vi.fn(),
      credentialChatInput: (t: string) => ({ safeText: t }),
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    });
    new Script(AVATAR_SCRIPT).runInContext(context);
    new Script(NARRATION_SCRIPT).runInContext(context);
    new Script(EVENTS_SCRIPT).runInContext(context);

    context.appendEvent('r1', { i: 1, text: 'run read src/app.ts' });
    expect(workingBox.style.display).toBe('flex');
    expect(workingAttrs.expression).toBe('focused');
    expect(workingAvatar.playMove).toHaveBeenLastCalledWith('read', true);

    context.appendEvent('r1', { i: 2, text: 'activity content' });
    expect(mascotMode).toHaveBeenCalledWith('speaking');
    expect(workingBox.style.display).toBe('flex');
    expect(workingAttrs.expression).toBe('speaking');
    expect(workingAvatar.playMove).toHaveBeenLastCalledWith('speak', true);

    context.appendEvent('r1', { i: 3, text: 'tdelta Hello!' });
    expect(workingBox.style.display).toBe('flex');
    expect(workingAttrs.expression).toBe('speaking');
    expect(workingAvatar.hidden).toBe(false);

    context.appendEvent('r1', { i: 4, text: 'say Hello!' });
    expect(workingBox.style.display).toBe('none');
    expect(workingAvatar.hidden).toBe(true);
    expect(workingAvatar.stopMove).toHaveBeenCalled();
  });
});

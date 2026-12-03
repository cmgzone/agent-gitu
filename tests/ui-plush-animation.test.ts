import { createContext, Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { CHARACTER_CSS, CHARACTER_JS, characterHtml } from '../src/server/ui-characters.js';
import { UI_HTML } from '../src/server/ui.js';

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
});

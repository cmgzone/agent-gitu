import { createContext, Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { UI_BUTTON_CSS, UI_BUTTON_JS } from '../src/server/ui-buttons.js';

function controls() {
  const context = createContext({
    document: { body: { nodeType: 1, matches: () => false, querySelectorAll: () => [] } },
    MutationObserver: class { observe() {} }, icon: (name: string) => `<svg data-icon="${name}"></svg>`,
  });
  new Script(UI_BUTTON_JS).runInContext(context);
  function button(text: string, existing = false, closestMatch = false) {
    return { textContent: text, matches: () => false, closest: () => closestMatch ? {} : null, querySelector: () => existing ? { tagName: 'svg', setAttribute: vi.fn() } : null,
      getAttribute: () => null, setAttribute: vi.fn(), insertAdjacentHTML: vi.fn() };
  }
  return { context, button };
}

describe('Button icon decoration', () => {
  it('leaves plain labels and model names alone instead of adding a generic arrow', () => {
    const f = controls();
    for (const label of ['Chat', 'Qwen3.8-Max', 'Personality', 'Preferences']) {
      const button = f.button(label); f.context.decorateActionButton(button);
      expect(button.insertAdjacentHTML).not.toHaveBeenCalled();
      expect(button.textContent).toBe(label);
    }
  });

  it('retains useful action icons and does not duplicate an explicit icon', () => {
    const f = controls(), save = f.button('Save'), cancel = f.button('Cancel'), explicit = f.button('Chat', true);
    f.context.decorateActionButton(save); f.context.decorateActionButton(cancel); f.context.decorateActionButton(explicit);
    expect(save.insertAdjacentHTML).toHaveBeenCalledWith('afterbegin', expect.stringContaining('data-icon="check"'));
    expect(cancel.insertAdjacentHTML).toHaveBeenCalledWith('afterbegin', expect.stringContaining('data-icon="x"'));
    expect(explicit.insertAdjacentHTML).not.toHaveBeenCalled();
  });

  it('keeps the widget focus backdrop and onboarding cards visually empty of auto-glyphs', () => {
    const f = controls(), backdrop = f.button('');
    backdrop.matches = (...selectors: string[]) => selectors[0]?.split(',').includes('.cw-widget-backdrop') ?? false;
    backdrop.getAttribute = () => 'Close widgets';
    f.context.decorateActionButton(backdrop);
    expect(backdrop.insertAdjacentHTML).not.toHaveBeenCalled();

    for (const cls of ['.setup-agent-mode', '.setup-agent-card', '.setup-char-pick', '.out-suggestion-chip']) {
      const card = f.button('Create Custom Agent');
      card.matches = (...selectors: string[]) => selectors[0]?.split(',').includes(cls) ?? false;
      f.context.decorateActionButton(card);
      expect(card.insertAdjacentHTML).not.toHaveBeenCalled();
    }
  });

  it('preserves styled buttons inside the Computer UI, Desktop dialog, Browser expand control, and suggestion chips', () => {
    expect(UI_BUTTON_CSS).toContain('.cw-desktop-dialog *');
    expect(UI_BUTTON_CSS).toContain('.cw-computer-dock *');
    expect(UI_BUTTON_CSS).toContain('#toolPanel .tool-panel-expand');
    expect(UI_BUTTON_CSS).toContain(':not(.out-suggestion-chip)');

    const f = controls();
    const controlBtn = f.button('Return to agent');
    controlBtn.closest = (selector: string) =>
      selector.includes('.cw-desktop-dialog') && selector.includes('.cw-computer-dock') ? {} : null;
    f.context.decorateActionButton(controlBtn);
    expect(controlBtn.insertAdjacentHTML).not.toHaveBeenCalled();
  });
});

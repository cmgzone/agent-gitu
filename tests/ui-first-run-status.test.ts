import { describe, expect, it } from 'vitest';
import { createContext, Script } from 'node:vm';
import { UI_HTML } from '../src/server/ui.js';

const STATUS_JS = UI_HTML.slice(
  UI_HTML.indexOf('  function failureSummary('),
  UI_HTML.indexOf('  function pollRun('),
);
const LOW_RISK_JS = UI_HTML.slice(
  UI_HTML.indexOf('  var LOW_RISK_APPROVAL_TOOLS'),
  UI_HTML.indexOf('  // The runtime holds one approval'),
);

function statusContext() {
  const context = createContext({
    shortText: (text: string, limit: number) => {
      const value = String(text || '').replace(/\s+/g, ' ').trim();
      return value.length > limit ? value.slice(0, limit - 1).trim() + '…' : value;
    },
    waitingFor: (session: any) => (session && session.pendingApprovals && session.pendingApprovals.length ? 'approval' : null),
    S: { sel: { spendCeilingUsd: '' } },
  });
  new Script(STATUS_JS).runInContext(context);
  return context as any;
}

describe('UI — first run and four-state recovery', () => {
  it('keeps provider setup on the home screen and offers sample tasks', () => {
    expect(UI_HTML).toContain('id="homeSetupCard"');
    expect(UI_HTML).toContain('id="homeSetupConnect"');
    expect(UI_HTML).toContain('id="homeSetupKey"');
    expect(UI_HTML).toContain('data-home-sample');
    expect(UI_HTML).not.toContain('id="keylessCta"');
  });

  it('renders live run status, spend, and a switch-model recovery action', () => {
    expect(UI_HTML).toContain('id="runStatus"');
    expect(UI_HTML).toContain('id="runStateLabel"');
    expect(UI_HTML).toContain('id="runSpend"');
    expect(UI_HTML).toContain('id="runRetry"');
  });

  it('maps runtime status to working, waiting, stuck, and done', () => {
    const c = statusContext();
    const working = c.runStatusFor(
      { status: 'running' },
      { ledger: { plan: [{ status: 'in_progress', description: 'Run the failing test' }] } },
    );
    expect(working.state).toBe('working');
    expect(working.sentence).toContain('Run the failing test');

    const waiting = c.runStatusFor({ status: 'running', pendingApprovals: [{ id: 'a' }] }, {});
    expect(waiting.state).toBe('waiting');
    expect(waiting.label).toBe('Waiting on you');
    expect(waiting.sentence).toContain('approval');

    const stuck = c.runStatusFor(
      { status: 'waiting_for_model', modelRecovery: { attempt: 2, nextRetryAt: new Date(Date.now() + 9000).toISOString() } },
      {},
    );
    expect(stuck.state).toBe('stuck');
    expect(stuck.retry).toBe(true);
    expect(stuck.sentence).toContain('retrying automatically');

    const done = c.runStatusFor({ status: 'completed', report: { summary: 'Tests pass' } }, {});
    expect(done.state).toBe('done');
    expect(done.label).toBe('Done');
    expect(done.sentence).toContain('Tests pass');
  });

  it('shows spend and limits without opening the context card', () => {
    const c = statusContext();
    const credits = c.runSpendInfo({
      provider: 'pikrouter',
      usage: { creditsUsed: 3.5, creditsBalance: 10, inputTokens: 1000, outputTokens: 200, cachedTokens: 0, messages: 2 },
    });
    expect(credits.text).toContain('3.5 credits');
    expect(credits.text).toContain('10 credits left');

    c.S.sel.spendCeilingUsd = '5';
    const dollars = c.runSpendInfo({
      usage: { costUsd: 0.25, costIncomplete: true, inputTokens: 1000, outputTokens: 200, cachedTokens: 0, messages: 2 },
    });
    expect(dollars.text).toContain('~$0.2500');
    expect(dollars.text).toContain('$5.00');
  });

  it('pre-approves only read-only checks, never commands or writes', () => {
    const context = createContext({});
    new Script(LOW_RISK_JS).runInContext(context);
    const lowRisk = context.approvalLowRisk as (approval: any) => boolean;
    expect(lowRisk({ tool: 'read_file', tier: 'moderate' })).toBe(true);
    expect(lowRisk({ tool: 'lsp_diagnostics' })).toBe(true);
    expect(lowRisk({ tool: 'run_command', tier: 'safe' })).toBe(false);
    expect(lowRisk({ tool: 'write_file', tier: 'moderate' })).toBe(false);
    expect(lowRisk({ tool: 'read_file', tier: 'dangerous' })).toBe(false);
    expect(UI_HTML).toContain('data-keep-going');
    expect(UI_HTML).toContain('id="runLowRisk"');
  });
});

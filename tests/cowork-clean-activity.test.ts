import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createContext, Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { COWORK_CLEAN_ACTIVITY_CSS, COWORK_CLEAN_ACTIVITY_JS } from '../src/server/ui-cowork-activity.js';
import { COWORK_JS } from '../src/server/ui-cowork.js';
import { summarizeParams } from '../src/util.js';

const AVATAR_SCRIPT = readFileSync(path.resolve('src/server/ui-assets/scripts/agent-avatar.js'), 'utf8');

function activity(withWorkingBubble = false) {
  const state = { busy: true, progresses: [] as Record<string, unknown>[], requests: [] as Record<string, unknown>[], workHistory: [] as unknown[] };
  const summary = { focus: vi.fn() };
  const history = { open: false, scrollIntoView: vi.fn(), querySelector: () => summary };
  const elements: Record<string, any> = {
    cwCleanActivity: { hidden: true }, cwCleanStatus: { hidden: true },
    cwCleanLabel: { textContent: '' },
    cwMsgs: { querySelectorAll: () => [history], scrollHeight: 1000, scrollTop: 100, clientHeight: 500 },
  };
  if (withWorkingBubble) { elements.cwWorkingBubble = { hidden: true }; elements.cwWorkingLabel = { textContent: '' }; }
  const context = createContext({ cwEnsure: () => state, $: (id: string) => elements[id], cwToolProgressText: () => 'Checking the relevant files…', cwVisibleReply: (text: string) => text || '' });
  new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);
  return { state, elements, context, history, summary };
}

describe('Cowork clean activity', () => {
  it('updates the translucent bubble from live tool activity without exposing private details', () => {
    const u = activity(true);
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingBubble.hidden).toBe(false);
    expect(u.elements.cwWorkingLabel.textContent).toBe('Working on your request…');
    expect(u.elements.cwCleanActivity.hidden).toBe(true);
    u.state.progresses = [{ tool: 'read_file', params: 'private-path', reasoning: 'private reasoning' }];
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingLabel.textContent).toBe('Checking the relevant files…');
    u.context.cwToolProgressText = () => 'Updating the requested files…';
    u.state.progresses = [{ tool: 'write_file', params: 'private-path' }];
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingLabel.textContent).toBe('Updating the requested files…');
    expect(u.elements.cwMsgs.scrollTop).toBe(100);
  });

  it('gives way to public streamed replies and disappears when work stops', () => {
    const u = activity(true);
    u.state.progresses = [{ phase: 'responding', text: '' }];
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingLabel.textContent).toBe('Writing a reply…');
    u.state.progresses[0].text = 'Here is the comparison.';
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingBubble.hidden).toBe(true);
    expect(u.elements.cwWorkingLabel.textContent).toBe('');
    u.state.busy = false;
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwCleanActivity.hidden).toBe(true);
  });

  it('keeps failures truthful and puts unanswered requests near the input', () => {
    const u = activity(true);
    u.state.progresses = [{ tool: 'read_file', toolOk: false }];
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingLabel.textContent).toBe('A step failed');
    u.state.requests = [{ status: 'open' }];
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwWorkingBubble.hidden).toBe(true);
    expect(u.elements.cwCleanStatus.hidden).toBe(false);
    expect(u.elements.cwCleanLabel.textContent).toBe('Waiting for your response');
  });

  it('shows a short fallback before the first progress event and disappears when idle', () => {
    const u = activity();
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwCleanActivity.hidden).toBe(false);
    expect(u.elements.cwCleanLabel.textContent).toBe('Working on your request…');
    u.state.busy = false;
    u.context.cwRenderCleanActivity();
    expect(u.elements.cwCleanActivity.hidden).toBe(true);
  });

  it('uses a public tool category without exposing parameters, reasoning, or live reply text', () => {
    const u = activity();
    u.state.progresses = [{ agentId: 'one', tool: 'read_file', params: 'secret-path', reasoning: 'private reasoning', text: 'Long reply' }, { agentId: 'two', tool: 'read_file' }, { agentId: 'one', tool: 'read_file' }];
    expect(u.context.cwCleanActivityText()).toBe('Checking the relevant files… · 2 teammates');
  });

  it('makes an unresolved question visible even when the agent is idle', () => {
    const u = activity();
    u.state.busy = false;
    u.state.requests = [{ status: 'open' }];
    expect(u.context.cwCleanActivityText()).toBe('Waiting for your response');
    u.state.requests = [{ status: 'accepted' }];
    expect(u.context.cwCleanActivityText()).toBe('');
  });

  it('reports a failed step without claiming the task succeeded', () => {
    const u = activity();
    u.state.progresses = [{ agentId: 'one', tool: 'read_file', toolOk: false }];
    expect(u.context.cwCleanActivityText()).toBe('A step failed');
  });

  it('keeps the fallback working bubble hidden while streamed status text is visible during tool execution', () => {
    const u = activity();
    const working = { hidden: false, textContent: '' };
    const workingLabel = { hidden: false, textContent: '' };
    const msgs = { scrollHeight: 100, scrollTop: 100, clientHeight: 100 };
    Object.assign(u.elements, { cwWorkingBubble: working, cwWorkingLabel: workingLabel, cwMsgs: msgs });
    u.context.cwVisibleReply = (raw: string) => String(raw ?? '').trim();

    u.state.progresses = [{ agentId: 'one', phase: 'working', text: 'Working…' }];
    u.context.cwRenderCleanActivity();
    expect(working.hidden).toBe(false);
    expect(workingLabel.textContent).toBe('Working on your request…');

    u.state.progresses = [{ agentId: 'one', phase: 'working', tool: 'read_file', text: 'Checking package.json to inspect the build scripts…' }];
    u.context.cwRenderCleanActivity();
    expect(working.hidden).toBe(true);
    expect(u.elements.cwCleanStatus.hidden).toBe(false);
    expect(u.elements.cwCleanLabel.textContent).toBe('Checking the relevant files…');
  });

  it('renders escaped, redacted text updates without working animations or secret leaks', () => {
    const state = {
      active: 'c1',
      activeThreadId: 't1',
      busy: true,
      agents: [{ id: 'a1', name: 'P.A<script>', avatar: { shape: 'dot-orb', color: '#ff6b57' } }],
      todos: [{ agentId: 'a1', status: 'in_progress', text: 'Verify pull request status' }],
      progresses: [] as Record<string, unknown>[],
      requests: [],
      workHistory: [],
    };
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true }, cwCleanStatus: { hidden: true }, cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true }, cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: false, innerHTML: 'stale', _cwSig: 'stale' },
      cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: false, innerHTML: 'stale', _cwSig: 'stale', onclick: null },
      cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
    };
    const context = createContext({
      document: {},
      cwEnsure: () => state,
      $: (id: string) => elements[id],
      cwAgentById: (id: string) => state.agents.find((a) => a.id === id),
      cwVisibleReply: (text: string) => text || '',
    });
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [{ agentId: 'a1', agentName: 'P.A<script>', phase: 'thinking' }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingBubble.hidden).toBe(false);
    expect(elements.cwWorkingLabel.textContent).toBe('Working on: Verify pull request status');
    expect(elements.cwWorkingLead.hidden).toBe(true);
    expect(elements.cwWorkingLead.innerHTML).toBe('');
    expect(elements.cwTeamStrip.hidden).toBe(true);
    expect(elements.cwWorkingStage.hidden).toBe(true);

    state.progresses = [{ agentId: 'a1', agentName: 'P.A<script>', tool: 'github_list_prs', appService: 'github', detail: 'src/secret-token.ts && cat .env' }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Using github…');
    expect(elements.cwWorkingStage.hidden).toBe(false);
    expect(elements.cwWorkingStage.innerHTML).toContain('Working on: Verify pull request status');
    expect(elements.cwWorkingStage.innerHTML).toContain('Using github…');

    state.progresses = [{ agentId: 'a1', agentName: 'P.A<script>', tool: 'web_fetch', webUrl: 'https://docs.github.com/en/private/repo?token=supersecret' }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Fetching docs.github.com…');
    expect(elements.cwWorkingStage.hidden).toBe(false);
    expect(elements.cwWorkingStage.innerHTML).toContain('P.A&lt;script&gt;');
    expect(elements.cwWorkingStage.innerHTML).toContain('Using github…');
    expect(elements.cwWorkingStage.innerHTML).toContain('docs.github.com');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('cw-conn-packet');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('cw-conn-bridge');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('cw-stage-ava');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('<script>');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('secret-token');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('.env');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('supersecret');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('/en/private');

    state.progresses = [{ agentId: 'a1', agentName: 'P.A<script>', tool: 'run_command', detail: '$ curl -H "Authorization: Bearer my-secret" https://api.example.com?token=abc' }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toContain('Running:');
    expect(elements.cwWorkingLabel.textContent).toContain('https://api.example.com');
    expect(elements.cwWorkingLabel.textContent).not.toContain('my-secret');
    expect(elements.cwWorkingLabel.textContent).not.toContain('abc');

    state.progresses = [{ agentId: 'a1', agentName: 'P.A<script>', tool: 'mcp_notion_search', mcpServer: 'Notion<img onerror=1>' }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingStage.innerHTML).toContain('Notion&lt;img onerror=1&gt;');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('<img onerror=1>');
  });

  it('formats real Cowork tool summaries into readable live text updates via cwToolProgressText', () => {
    const fnStart = COWORK_JS.indexOf('  function cwRedactActivityDetail(');
    const fnEnd = COWORK_JS.indexOf('\n\n  /** thinking / reasoning', fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);

    const state = { active: 'c1', activeThreadId: 'main', busy: true, progresses: [] as Record<string, unknown>[], requests: [], workHistory: [] };
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true }, cwCleanStatus: { hidden: true }, cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true }, cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: true, innerHTML: '', _cwSig: '' }, cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' }, cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: true, innerHTML: '', _cwSig: '', onclick: null }, cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
    };
    const context = createContext({ cwEnsure: () => state, $: (id: string) => elements[id], cwVisibleReply: (text: string) => text || '' });
    new Script(COWORK_JS.slice(fnStart, fnEnd)).runInContext(context);
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [{ agentId: 'a1', agentName: 'Jelly', tool: 'read_file', detail: summarizeParams('read_file', { path: 'src/server/ui-cowork.ts' }) }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Reading src/server/ui-cowork.ts…');

    state.progresses = [{ agentId: 'a1', agentName: 'Jelly', tool: 'run_command', detail: summarizeParams('run_command', { command: 'npm test' }) }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Running: npm test');

    state.progresses = [{ agentId: 'a1', agentName: 'Jelly', tool: 'search_web', detail: summarizeParams('search_web', { query: 'pikpam oauth docs' }) }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Searching web: "pikpam oauth docs"');

    expect(elements.cwWorkingStage.innerHTML).toContain('✓');
    expect(elements.cwWorkingStage.innerHTML).toContain('Reading src/server/ui-cowork.ts…');
    expect(elements.cwWorkingStage.innerHTML).toContain('Searching web: &quot;pikpam oauth docs&quot;');
  });

  it('renders plain-text multi-agent updates inline and shows a static completion receipt', () => {
    const state = {
      active: 'g1',
      activeThreadId: 'main',
      busy: true,
      agents: [
        { id: 'pa', name: 'P.A' },
        { id: 'forge', name: 'Forge' },
      ],
      progresses: [] as Record<string, unknown>[],
      requests: [],
      workHistory: [],
    };
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true }, cwCleanStatus: { hidden: true }, cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true }, cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: true, innerHTML: '', _cwSig: '' }, cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' }, cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: true, innerHTML: '', _cwSig: '', onclick: null }, cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
    };
    const context = createContext({
      document: {},
      cwEnsure: () => state,
      $: (id: string) => elements[id],
      cwActiveConv: () => ({ id: 'g1', kind: 'group', memberIds: ['pa', 'forge'] }),
      cwAgentById: (id: string) => state.agents.find((a) => a.id === id),
      cwToolProgressText: (p: any) => (p.tool === 'message_teammate' ? 'Coordinating with Forge…' : 'Editing src/server.ts…'),
      cwVisibleReply: (text: string) => text || '',
    });
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [
      { agentId: 'pa', agentName: 'P.A', tool: 'message_teammate' },
      { agentId: 'forge', agentName: 'Forge', tool: 'write_file', detail: 'write src/server.ts' },
    ];
    context.cwRenderCleanActivity();
    expect(elements.cwTeamStrip.hidden).toBe(true);
    expect(elements.cwWorkingStage.hidden).toBe(false);
    expect(elements.cwWorkingStage.innerHTML).toContain('P.A');
    expect(elements.cwWorkingStage.innerHTML).toContain('Coordinating with Forge…');
    expect(elements.cwWorkingStage.innerHTML).toContain('Forge');
    expect(elements.cwWorkingStage.innerHTML).toContain('Editing src/server.ts…');
    expect(elements.cwWorkingStage.innerHTML).not.toContain('cw-collab-arrow');
    expect(elements.cwWorkReceipt.hidden).toBe(true);

    state.busy = false;
    state.progresses = [];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingBubble.hidden).toBe(true);
    expect(elements.cwWorkReceipt.hidden).toBe(false);
    expect(elements.cwWorkReceipt.innerHTML).toContain('2 teammates finished');

    elements.cwWorkReceipt.onclick({ target: { closest: (sel: string) => sel === '[data-cw-receipt-toggle]' } });
    expect(elements.cwWorkReceipt.innerHTML).toContain('Hide steps');
    elements.cwWorkReceipt.onclick({ target: { closest: (sel: string) => sel === '[data-cw-receipt-dismiss]' } });
    expect(elements.cwWorkReceipt.hidden).toBe(true);
  });

  it('exports calm text-update styles without keyframe working animations', () => {
    expect(COWORK_CLEAN_ACTIVITY_CSS).toContain('.cw .cw-live-row .cw-meta { display:flex;');
    expect(COWORK_CLEAN_ACTIVITY_CSS).toContain('.cw .cw-live-row .cw-progress-activity :is(.cw-phase-dot,.spinner,.thinking-waves) { display:none; }');
    expect(COWORK_CLEAN_ACTIVITY_CSS).toContain('.cw .cw-live-row .cw-progress-text:not(:empty)::after { display:none; }');
    expect(COWORK_CLEAN_ACTIVITY_CSS).toContain('.cw-work-lead, .cw-working-dot, .cw-team-strip { display:none; }');
    expect(COWORK_CLEAN_ACTIVITY_CSS).not.toContain('@keyframes');
  });

  it('shows service favicons, website icons, and plain-English labels side by side without flicker', () => {
    const esc = (v: unknown) => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const state: any = { active: 'c1', activeThreadId: 'main', busy: true, agents: [{ id: 'a1', name: 'Jelly' }], progresses: [], requests: [], workHistory: [] };
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true },
      cwCleanStatus: { hidden: true },
      cwCleanIcon: { hidden: true, innerHTML: '' },
      cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true },
      cwWorkingIcon: { hidden: true, innerHTML: '' },
      cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
    };
    const context = createContext({
      window: { addEventListener() {} },
      document: { addEventListener() {}, querySelectorAll: () => [] },
      S: { cw: state },
      esc,
      URL,
      $: (id: string) => elements[id] || null,
    });
    new Script(COWORK_JS).runInContext(context);
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [{
      agentId: 'a1',
      agentName: 'Jelly',
      tool: 'connected_apps',
      appService: 'gmail',
      detail: summarizeParams('connected_apps', { service: 'gmail', action: 'execute', tool: 'GMAIL_FETCH_EMAILS' }),
    }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Using Gmail (Fetch emails)…');
    expect(elements.cwWorkingIcon.hidden).toBe(false);
    expect(elements.cwWorkingIcon.innerHTML).toContain('gmail.com.ico');
    expect(elements.cwWorkingIcon.innerHTML).toContain('<svg');
    expect(elements.cwWorkingIcon.innerHTML).toContain('onerror="this.remove()"');

    // Re-rendering with the exact same icon keeps the existing element content intact (no favicon reload flicker).
    let innerWrites = 0;
    const rawIcon = elements.cwWorkingIcon.innerHTML;
    Object.defineProperty(elements.cwWorkingIcon, 'innerHTML', {
      get: () => rawIcon,
      set: () => { innerWrites++; },
    });
    context.cwRenderCleanActivity();
    expect(innerWrites).toBe(0);

    // Replace cwWorkingIcon with a fresh node for subsequent steps and exercise MCP, REST connection, and top status bar.
    elements.cwWorkingIcon = { hidden: true, innerHTML: '' };
    state.progresses = [{
      agentId: 'a1',
      agentName: 'Jelly',
      tool: 'mcp_call',
      mcpServer: 'github',
      detail: summarizeParams('mcp_call', { tool: 'mcp:github:create_issue' }),
    }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Using GitHub (Create issue)…');
    expect(elements.cwWorkingIcon.innerHTML).toContain('github.com.ico');

    state.progresses = [{
      agentId: 'a1',
      agentName: 'Jelly',
      tool: 'connection_read',
      appService: 'stripe',
      webUrl: 'https://api.stripe.com',
      detail: summarizeParams('connection_read', { connectionId: 'stripe_prod', operationId: 'list_customers', query: { api_key: 'sk_live_secret' } }),
    }];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkingLabel.textContent).toBe('Using Stripe (List customers)…');
    expect(elements.cwWorkingLabel.textContent).not.toContain('sk_live_secret');
    expect(elements.cwWorkingIcon.innerHTML).toContain('stripe.com.ico');

    // When inline chat bubble is absent (e.g. compact header bar), #cwCleanIcon gets the same icon beside #cwCleanLabel.
    const savedBubble = elements.cwWorkingBubble;
    delete elements.cwWorkingBubble;
    context.cwRenderCleanActivity();
    expect(elements.cwCleanStatus.hidden).toBe(false);
    expect(elements.cwCleanIcon.hidden).toBe(false);
    expect(elements.cwCleanIcon.innerHTML).toContain('stripe.com.ico');
    expect(elements.cwCleanLabel.textContent).toBe('Using Stripe (List customers)…');

    // While streaming reply text with no active tool, tool icon hides cleanly.
    state.progresses = [{ agentId: 'a1', agentName: 'Jelly', phase: 'responding', text: 'Here are the invoices.' }];
    context.cwRenderCleanActivity();
    expect(elements.cwCleanIcon.hidden).toBe(true);
    elements.cwWorkingBubble = savedBubble;

    // Completion receipt preserves the tool icons inside expandable step rows.
    state.busy = false;
    state.progresses = [];
    context.cwRenderCleanActivity();
    expect(elements.cwWorkReceipt.hidden).toBe(false);
    expect(elements.cwWorkReceipt.innerHTML).toContain('cw-step-ico');
    expect(elements.cwWorkReceipt.innerHTML).toContain('gmail.com.ico');
    expect(elements.cwWorkReceipt.innerHTML).toContain('Using Gmail (Fetch emails)…');
  });

  it('matches #cwWorkingAvatar shape, color, and custom photo to the active working teammate', () => {
    const esc = (v: unknown) => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const makeEl = (attrs: Record<string, string> = {}) => ({
      hidden: true,
      attributes: { ...attrs },
      getAttribute(k: string) { return this.attributes[k] ?? null; },
      setAttribute(k: string, v: string) { this.attributes[k] = String(v); },
      playMove: vi.fn(),
      stopMove: vi.fn(),
    });
    const state: any = {
      active: 'g1',
      activeThreadId: 'main',
      busy: true,
      agents: [
        { id: 'forge', name: 'Forge', avatar: { shape: 'dot-hexa', color: '#3fd68f' } },
        { id: 'nova', name: 'Nova', avatar: { shape: 'dot-nova', color: '#9c6df2' } },
        { id: 'custom', name: 'Custom', avatar: { shape: 'dot-orb', color: '#ff6b57', imageUrl: '/api/cowork/agents/custom/avatar?v=2' } },
      ],
      progresses: [],
      requests: [],
      workHistory: [],
      subAgents: {
        nodes: [{ id: 'worker-1', rootAgentId: 'nova', parentAgentId: 'nova', role: 'Helper', status: 'running' }],
      },
    };
    const workingAvatar = makeEl({ shape: 'blob', accent: '#60a5fa', expression: 'thinking' });
    const workingAvatarImg = makeEl({ src: '' });
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true },
      cwCleanStatus: { hidden: true },
      cwCleanIcon: { hidden: true, innerHTML: '' },
      cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true },
      cwWorkingAvatar: workingAvatar,
      cwWorkingAvatarImg: workingAvatarImg,
      cwWorkingIcon: { hidden: true, innerHTML: '' },
      cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
    };
    const context = createContext({
      window: { addEventListener() {} },
      document: { addEventListener() {}, querySelectorAll: () => [] },
      S: { cw: state },
      esc,
      URL,
      $: (id: string) => elements[id] || null,
    });
    new Script(COWORK_JS).runInContext(context);
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [{ agentId: 'forge', agentName: 'Forge', tool: 'read_file', detail: 'read src/index.ts' }];
    context.cwRenderCleanActivity();
    expect(workingAvatar.hidden).toBe(false);
    expect(workingAvatarImg.hidden).toBe(true);
    expect(workingAvatar.getAttribute('shape')).toBe('cloud');
    expect(workingAvatar.getAttribute('accent')).toBe('#3fd68f');
    expect(workingAvatar.getAttribute('data-character')).toBe('hexa');

    // When only a subagent worker progress is active, resolve its parent teammate character rather than defaulting to blue blob.
    state.progresses = [{ agentId: 'worker-1', agentName: 'Helper', phase: 'thinking' }];
    context.cwRenderCleanActivity();
    expect(workingAvatar.getAttribute('shape')).toBe('triangle');
    expect(workingAvatar.getAttribute('accent')).toBe('#9c6df2');
    expect(workingAvatar.getAttribute('data-character')).toBe('nova');

    // Custom uploaded image hides <agent-avatar> and shows #cwWorkingAvatarImg with the custom photo.
    state.progresses = [{ agentId: 'custom', agentName: 'Custom', phase: 'thinking' }];
    context.cwRenderCleanActivity();
    expect(workingAvatar.hidden).toBe(true);
    expect(workingAvatarImg.hidden).toBe(false);
    expect(workingAvatarImg.getAttribute('src')).toBe('/api/cowork/agents/custom/avatar?v=2');

    // Clearing busy hides both elements cleanly.
    state.busy = false;
    state.progresses = [];
    context.cwRenderCleanActivity();
    expect(workingAvatar.hidden).toBe(true);
    expect(workingAvatarImg.hidden).toBe(true);
  });

  it('animates the live response row character with speak movement when replying and matches distinct tool moves', () => {
    const esc = (v: unknown) => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const makeAvatar = (attrs: Record<string, string> = {}) => ({
      hidden: false,
      attributes: { ...attrs },
      getAttribute(k: string) { return this.attributes[k] ?? null; },
      setAttribute(k: string, v: string) { this.attributes[k] = String(v); },
      removeAttribute(k: string) { delete this.attributes[k]; },
      playMove: vi.fn(),
      stopMove: vi.fn(),
    });
    const workingAvatar = makeAvatar({ shape: 'blob', accent: '#60a5fa', expression: 'thinking' });
    const liveAvatar = makeAvatar({ shape: 'cloud', accent: '#3fd68f', expression: 'idle' });
    const liveRow = {
      hidden: true,
      querySelector: (sel: string) => (sel === 'agent-avatar' ? liveAvatar : null),
    };
    const progressText = {
      hidden: true,
      innerHTML: '',
      _replyText: '',
      closest: (sel: string) => (sel === '.cw-live-row' ? liveRow : null),
    };
    const activityDot = { className: 'cw-progress-activity', _phase: '' };
    const activityText = { textContent: '' };
    const liveEl: any = {
      hidden: true,
      innerHTML: '',
      _progressKey: null as string | null,
      querySelectorAll(sel: string) {
        if (sel === '.cw-progress-text') return [progressText];
        if (sel === '.cw-progress-activity .wtext') return [activityText];
        if (sel === '.cw-progress-activity') return [activityDot];
        if (sel === '.cw-progress-activity .cw-tool-ico') return [{ innerHTML: '', _ico: '' }];
        if (sel === '.cw-live-bubble') return [{ classList: { toggle: vi.fn() } }];
        if (sel === '.reasoning-stream') return [];
        if (sel === 'agent-avatar') return [liveAvatar];
        return [];
      },
    };
    const state: any = {
      active: 'g1',
      activeThreadId: 'main',
      busy: true,
      agents: [{ id: 'forge', name: 'Forge', avatar: { shape: 'dot-hexa', color: '#3fd68f' } }],
      progresses: [],
      requests: [],
      workHistory: [],
      subAgents: { nodes: [] },
    };
    const elements: Record<string, any> = {
      cwCleanActivity: { hidden: true },
      cwCleanStatus: { hidden: true },
      cwCleanIcon: { hidden: true, innerHTML: '' },
      cwCleanLabel: { textContent: '' },
      cwWorkingBubble: { hidden: true },
      cwWorkingAvatar: workingAvatar,
      cwWorkingAvatarImg: { hidden: true, getAttribute: () => '', setAttribute: vi.fn() },
      cwWorkingIcon: { hidden: true, innerHTML: '' },
      cwWorkingLabel: { textContent: '' },
      cwWorkingLead: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingStage: { hidden: true, innerHTML: '', _cwSig: '' },
      cwWorkingElapsed: { hidden: true, textContent: '' },
      cwTeamStrip: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwWorkReceipt: { hidden: true, innerHTML: '', _cwSig: '', onclick: null },
      cwMsgs: { scrollHeight: 100, scrollTop: 100, clientHeight: 100 },
      cwLive: liveEl,
    };
    const context = createContext({
      window: { addEventListener() {} },
      document: { addEventListener() {}, querySelectorAll: () => [] },
      S: { cw: state },
      esc,
      URL,
      renderReasoningStream: vi.fn(),
      chatBubbleEntrance: vi.fn(),
      cwRenderComputerActivity: vi.fn(),
      cwCaptureScroll: () => ({}),
      cwRestoreScroll: vi.fn(),
      cwSyncSubagentOrbs: vi.fn(),
      cwSubagentGroups: () => [],
      cwBody: (t: string) => t,
      $: (id: string) => elements[id] || null,
    });
    new Script(AVATAR_SCRIPT).runInContext(context);
    new Script(COWORK_JS).runInContext(context);
    new Script(COWORK_CLEAN_ACTIVITY_JS).runInContext(context);

    state.progresses = [{ agentId: 'forge', agentName: 'Forge', tool: 'read_file', detail: 'read src/index.ts' }];
    context.cwRenderCleanActivity();
    expect(workingAvatar.playMove).toHaveBeenLastCalledWith('read', true);
    expect(workingAvatar.getAttribute('expression')).toBe('focused');

    // Once streamed reply text arrives, #cwWorkingBubble steps aside and .cw-live-row keeps Forge animating as speaking.
    state.progresses = [{ agentId: 'forge', agentName: 'Forge', phase: 'responding', text: 'Here is what I found.' }];
    context.cwRenderProgress();
    expect(workingAvatar.hidden).toBe(true);
    expect(liveRow.hidden).toBe(false);
    expect(liveAvatar.getAttribute('expression')).toBe('speaking');
    expect(liveAvatar.getAttribute('data-action')).toBe('responding');
    expect(liveAvatar.playMove).toHaveBeenLastCalledWith('speak', true);

    // Clearing busy resets the live avatar move cleanly.
    state.busy = false;
    state.progresses = [];
    context.cwRenderProgress();
    expect(liveAvatar.stopMove).toHaveBeenCalled();
  });
});

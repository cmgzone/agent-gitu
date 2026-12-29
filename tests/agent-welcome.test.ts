import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GituServer } from '../src/server/server.js';
import type { LlmClient } from '../src/llm/llm.js';

const servers: GituServer[] = [];
let oldHome: string | undefined;
let home: string;
let project: string;

beforeEach(() => {
  oldHome = process.env['AGENT_GITU_HOME'];
  home = mkdtempSync(path.join(tmpdir(), 'agent-welcome-'));
  process.env['AGENT_GITU_HOME'] = home;
  project = path.join(home, 'project');
  mkdirSync(project, { recursive: true });
});

afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop();
  if (oldHome === undefined) delete process.env['AGENT_GITU_HOME'];
  else process.env['AGENT_GITU_HOME'] = oldHome;
});

function stubClient(onCall?: () => void): LlmClient {
  return {
    name: 'welcome-test',
    complete: async () => {
      onCall?.();
      return 'Great! Tell me which company or competitor you want me to research first.';
    },
    completeStream: async (_m, _o, delta) => {
      onCall?.();
      const text = 'Great! Tell me which company or competitor you want me to research first.';
      delta(text);
      return text;
    },
  };
}

describe('proactive new-bot welcome question card', () => {
  it('seeds a role-tailored A/B/C welcome card immediately when a new agent is created and lets the user skip or answer', async () => {
    let llmCalls = 0;
    const server = new GituServer({
      passwordRequired: false,
      cwd: project,
      port: 0,
      llm: stubClient(() => { llmCalls++; }),
      autoInstallLsp: false,
    });
    servers.push(server);
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;

    // 1. Create a research agent ("Scout")
    const createRes = await fetch(`${base}/api/cowork/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Scout',
        tagline: 'Research analyst · web research, competitors, source verification',
        systemPrompt: 'You are Scout, a thorough research analyst who verifies facts and summarizes key findings clearly.',
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      ok: boolean;
      agent: { id: string; name: string };
      conversation?: { id: string; openRequestCount?: number; openRequestTitle?: string };
    };
    expect(created.ok).toBe(true);
    expect(created.conversation?.id).toBeTruthy();
    expect(created.conversation?.openRequestCount).toBe(1);
    expect(created.conversation?.openRequestTitle).toMatch(/Hi, I'm Scout, your research analyst/i);

    const convId = created.conversation!.id;
    const viewRes = await fetch(`${base}/api/cowork/conversations/${convId}/messages`);
    const view = (await viewRes.json()) as {
      requests: Array<{ id: string; kind: string; status: string; title: string; options: string[] }>;
    };
    const welcomeReq = view.requests.find((r) => r.kind === 'question' && r.status === 'open');
    expect(welcomeReq).toBeDefined();
    expect(welcomeReq!.options).toHaveLength(3);
    expect(welcomeReq!.options[0]).toContain('Research a company or competitor');

    // 2. Skipping dismisses cleanly with HTTP 200 and does NOT wake the model
    const skipRes = await fetch(`${base}/api/cowork/requests/${welcomeReq!.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'skip' }),
    });
    expect(skipRes.status).toBe(200);
    const skipped = (await skipRes.json()) as { ok: boolean; request: { status: string } };
    expect(skipped.ok).toBe(true);
    expect(skipped.request.status).toBe('dismissed');
    await new Promise((r) => setTimeout(r, 150));
    expect(llmCalls).toBe(0);

    // 3. Create a second agent ("Forge", software engineer) and ANSWER option A
    const create2 = await fetch(`${base}/api/cowork/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Forge',
        tagline: 'Software engineer · debugging & full-stack features',
        systemPrompt: 'You are Forge, a pragmatic software engineer who inspects code, fixes bugs, and verifies changes.',
      }),
    });
    const created2 = (await create2.json()) as {
      conversation?: { id: string; openRequestTitle?: string };
    };
    expect(created2.conversation?.openRequestTitle).toMatch(/Hi, I'm Forge, your software engineer/i);

    const view2Res = await fetch(`${base}/api/cowork/conversations/${created2.conversation!.id}/messages`);
    const view2 = (await view2Res.json()) as {
      requests: Array<{ id: string; kind: string; status: string; options: string[] }>;
    };
    const q2 = view2.requests.find((r) => r.kind === 'question' && r.status === 'open')!;

    const ansRes = await fetch(`${base}/api/cowork/requests/${q2.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'answer', response: q2.options[0] }),
    });
    expect(ansRes.status).toBe(200);

    // Wait for agent to wake and reply
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && llmCalls === 0) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(llmCalls).toBeGreaterThanOrEqual(1);
  }, 20000);
});

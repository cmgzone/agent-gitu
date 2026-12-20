import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GituServer } from '../src/server/server.js';
import { ScriptedMockLlm, type LlmClient } from '../src/llm/llm.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withServer(
  llm: LlmClient,
  run: (request: (route: string, body?: unknown, method?: string) => Promise<any>, base: string) => Promise<void>,
): Promise<void> {
  const home = mkdtempSync(path.join(tmpdir(), 'cw-widget-'));
  const previousHome = process.env.AGENT_GITU_HOME;
  process.env.AGENT_GITU_HOME = home;
  const workspace = path.join(home, 'Workspace');
  mkdirSync(workspace, { recursive: true });
  const server = new GituServer({ passwordRequired: false, cwd: workspace, port: 0, coworkCompletionProtocol: 'legacy', llm });
  try {
    const base = `http://127.0.0.1:${await server.start()}`;
    const request = async (route: string, body?: unknown, method?: string) => {
      const response = await fetch(base + route, {
        method: method ?? (body ? 'POST' : 'GET'),
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(response.ok).toBe(true);
      return response.json();
    };
    await run(request, base);
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.AGENT_GITU_HOME;
    else process.env.AGENT_GITU_HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  }
}

it('returns an empty widget snapshot before any widget exists', async () => {
  await withServer(new ScriptedMockLlm([() => 'OK']), async (request, base) => {
    const snapshot = await request('/api/mobile/widget');
    expect(snapshot).toMatchObject({ widgets: [], widgetCount: 0, callAgent: null });
    expect(snapshot.generatedAt).toEqual(expect.any(String));

    const raw = await fetch(`${base}/api/mobile/widget`, { headers: { accept: 'application/json' } });
    expect(raw.headers.get('cache-control')).toBe('no-store');
    const wrongMethod = await fetch(`${base}/api/mobile/widget`, { method: 'PUT' });
    expect(wrongMethod.status).toBe(405);
  });
});

it('lists agent-built widgets newest first, previews their content, and skips archived ones', async () => {
  await withServer(new ScriptedMockLlm([() => 'OK']), async (request) => {
    const { agent: chief } = await request('/api/cowork/agents', {
      name: 'P.A',
      tagline: 'Personal assistant',
      chiefOfStaff: true,
      avatar: { color: '#F97316', shape: 'orb' },
      systemPrompt: 'Help with personal tasks.',
      useHostComputer: true,
    });
    const { agent: scout } = await request('/api/cowork/agents', {
      name: 'Scout',
      tagline: 'Researcher',
      systemPrompt: 'Research.',
      useHostComputer: true,
    });
    const { conversation: chiefDm } = await request('/api/cowork/conversations', { kind: 'dm', memberIds: [chief.id] });
    const { conversation: scoutDm } = await request('/api/cowork/conversations', { kind: 'dm', memberIds: [scout.id] });

    const { widget: plan } = await request(`/api/cowork/conversations/${chiefDm.id}/widgets`, {
      title: 'Deploy plan',
      kind: 'list',
      data: { items: [{ text: 'Build', done: true }, { text: 'Ship', done: false }] },
    });
    await pause(10);
    const { widget: usage } = await request(`/api/cowork/conversations/${chiefDm.id}/widgets`, {
      title: 'Usage',
      kind: 'stats',
      data: { items: [{ label: 'Requests', value: '42' }, { label: 'Errors', value: '0' }] },
    });
    await pause(10);
    const { widget: tracker } = await request(`/api/cowork/conversations/${scoutDm.id}/widgets`, {
      title: 'Tracker',
      kind: 'app',
      shared: true,
      data: { html: '<div>tracker</div>', actions: [{ name: 'refresh', label: 'Refresh report', prompt: 'Refresh the tracker' }] },
    });
    await pause(10);
    const { widget: archived } = await request(`/api/cowork/conversations/${chiefDm.id}/widgets`, {
      title: 'Old note',
      kind: 'text',
      data: { text: 'stale' },
    });
    await request(`/api/cowork/widgets/${archived.id}`, undefined, 'DELETE');

    const snapshot = await request('/api/mobile/widget');
    expect(snapshot.callAgent).toEqual({ name: 'P.A', conversationId: chiefDm.id });
    expect(snapshot.widgetCount).toBe(3);
    expect(snapshot.widgets.map((widget: { id: string }) => widget.id)).toEqual([tracker.id, usage.id, plan.id]);

    const trackerRow = snapshot.widgets[0];
    expect(trackerRow).toMatchObject({
      id: tracker.id,
      conversationId: scoutDm.id,
      title: 'Tracker',
      kind: 'app',
      authorName: 'You',
      preview: { appActions: ['Refresh report'] },
    });
    expect(trackerRow.updatedAt).toEqual(expect.any(String));

    // A shared widget appears even when several conversations are scanned, but only once.
    expect(snapshot.widgets.filter((widget: { id: string }) => widget.id === tracker.id)).toHaveLength(1);

    expect(snapshot.widgets[1]).toMatchObject({
      id: usage.id,
      title: 'Usage',
      preview: { stats: [{ label: 'Requests', value: '42' }, { label: 'Errors', value: '0' }] },
    });
    expect(snapshot.widgets[2]).toMatchObject({
      id: plan.id,
      title: 'Deploy plan',
      preview: { items: [{ text: 'Build', done: true }, { text: 'Ship', done: false }] },
    });
    expect(snapshot.widgets.some((widget: { id: string }) => widget.id === archived.id)).toBe(false);
  });
});

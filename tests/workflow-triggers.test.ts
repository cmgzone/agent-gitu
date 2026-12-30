import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectedAppsProvider } from '../src/connections/provider.js';
import {
  WorkflowTriggerStore,
  extractAppEventItems,
  matchesTriggerFilter,
  pollConnectedAppTrigger,
  resolveReadOnlyAppTriggerTool,
} from '../src/workflows/triggers.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { HermesServer } from '../src/server/server.js';

const dirs: string[] = [];
const servers: HermesServer[] = [];

function tempDir(prefix = 'gitu-wf-trig-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  while (servers.length) {
    await servers.pop()!.stop().catch(() => undefined);
  }
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('WorkflowTriggerStore & Connected App Event polling', () => {
  it('captures baseline on first poll and fires only new matching items on subsequent polls', async () => {
    const dir = tempDir();
    const store = new WorkflowTriggerStore(path.join(dir, 'workflow-triggers.json'));
    const trig = store.upsertByWorkflow({
      workflowId: 'wf-gmail-1',
      workflowName: 'Invoice Triage',
      triggerType: 'app_event',
      enabled: true,
      appSlug: 'gmail',
      appName: 'Gmail',
      appEvent: 'new_email',
      filterText: 'invoice, receipt',
      pollIntervalMinutes: 5,
    });

    let messages = [
      { id: 'msg-1', subject: 'Old Invoice #100', from: 'billing@old.com', snippet: 'Paid last month' },
      { id: 'msg-2', subject: 'Team lunch', from: 'alex@co.com', snippet: 'Pizza at noon' },
    ];

    const fakeApps: ConnectedAppsProvider = {
      configured: true,
      setup: { canConfigure: true, keyStorage: 'test' },
      catalog: async () => ({ services: [] }),
      accounts: async () => [
        { id: 'acc-gmail-1', toolkit: 'gmail', status: 'ACTIVE', disabled: false, label: 'Work Gmail' },
      ],
      tools: async () => [
        { slug: 'GMAIL_SEND_EMAIL', name: 'Send Email' },
        { slug: 'GMAIL_FETCH_EMAILS', name: 'Fetch Emails' },
      ],
      execute: async (_svc, tool) => {
        expect(tool).toBe('GMAIL_FETCH_EMAILS');
        return { messages };
      },
    };

    // Poll 1: baseline capture only — must NOT fire old emails
    const r1 = await pollConnectedAppTrigger({ store, trigger: store.getById(trig.id)!, apps: fakeApps });
    expect(r1.ok).toBe(true);
    expect(r1.baselineCaptured).toBe(true);
    expect(r1.firedEvents).toHaveLength(0);

    // Add 2 new emails: one matches "invoice", one does not
    messages = [
      { id: 'msg-4', subject: 'Invoice #204 Due', from: 'vendor@acme.com', snippet: 'Total $450' },
      { id: 'msg-3', subject: 'Random newsletter', from: 'news@example.com', snippet: 'Weekly digest' },
      ...messages,
    ];

    // Poll 2: fires ONLY msg-4 (matches filter "invoice, receipt")
    const r2 = await pollConnectedAppTrigger({ store, trigger: store.getById(trig.id)!, apps: fakeApps });
    expect(r2.ok).toBe(true);
    expect(r2.firedEvents).toHaveLength(1);
    expect(r2.firedEvents[0]!.summary).toContain('Invoice #204 Due');
    expect(r2.firedEvents[0]!.payloadText).toContain('vendor@acme.com');

    // Poll 3 with no new items: fires 0 events (deduped)
    const r3 = await pollConnectedAppTrigger({ store, trigger: store.getById(trig.id)!, apps: fakeApps });
    expect(r3.ok).toBe(true);
    expect(r3.firedEvents).toHaveLength(0);

    // Test mode immediately emits latest matching event
    const rTest = await pollConnectedAppTrigger({
      store,
      trigger: store.getById(trig.id)!,
      apps: fakeApps,
      forceLatestForTest: true,
    });
    expect(rTest.ok).toBe(true);
    expect(rTest.firedEvents).toHaveLength(1);
    expect(rTest.firedEvents[0]!.sourceLabel).toContain('(test)');
  });

  it('rejects mutating/write tool overrides in resolveReadOnlyAppTriggerTool', async () => {
    const fakeApps: ConnectedAppsProvider = {
      configured: true,
      setup: { canConfigure: true, keyStorage: 'test' },
      catalog: async () => ({ services: [] }),
      accounts: async () => [],
      tools: async () => [
        { slug: 'GMAIL_SEND_EMAIL', name: 'Send Email' },
        { slug: 'GITHUB_DELETE_REPO', name: 'Delete Repo' },
      ],
      execute: async () => ({}),
    };

    const blocked = await resolveReadOnlyAppTriggerTool(fakeApps, {
      appSlug: 'gmail',
      toolSlug: 'GMAIL_SEND_EMAIL',
    });
    expect(blocked).toBeNull();
  });

  it('matches OR-clause keyword filters and extracts generic items cleanly', () => {
    expect(matchesTriggerFilter('invoice, receipt | billing', ['Monthly Billing Statement'])).toBe(true);
    expect(matchesTriggerFilter('invoice, receipt', ['Hello world'])).toBe(false);
    const items = extractAppEventItems('GitHub', {
      issues: [{ id: 42, title: 'Fix crash on boot', author: 'octocat', html_url: 'https://github.com/org/repo/issues/42' }],
    });
    expect(items).toHaveLength(1);
    expect(items[0]!.itemId).toBe('github:42');
    expect(items[0]!.payloadText).toContain('Fix crash on boot');
  });
});

describe('Workflow Event Trigger HTTP API, Webhooks & Shared Inbox hook', () => {
  it('supports webhook URL creation, public POST firing with filtering, pause gating, and Shared Inbox message triggers', async () => {
    const homeDir = tempDir('gitu-wf-http-home-');
    const projDir = tempDir('gitu-wf-http-proj-');
    vi.stubEnv('AGENT_GITU_HOME', homeDir);

    const server = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      cwd: projDir,
      port: 0,
      llm: new ScriptedMockLlm([]),
    });
    servers.push(server);
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;

    // 1. Register a webhook trigger
    const putHook = await fetch(`${base}/api/workflows/triggers/wf-hook-1`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        workflowName: 'Stripe Order Hook',
        triggerType: 'webhook',
        enabled: true,
        filterText: 'paid',
      }),
    });
    expect(putHook.status).toBe(200);
    const hookData = (await putHook.json()) as {
      trigger: { id: string; webhookToken: string; webhookUrl: string };
    };
    expect(hookData.trigger.webhookToken).toMatch(/^whk_/);
    expect(hookData.trigger.webhookUrl).toContain(`/api/workflows/hooks/${hookData.trigger.webhookToken}`);

    // Invalid token -> 404
    const badHook = await fetch(`${base}/api/workflows/hooks/whk_invalidtoken12345`, {
      method: 'POST',
      body: JSON.stringify({ status: 'paid' }),
    });
    expect(badHook.status).toBe(404);

    // Filtered out payload -> triggered: false
    const filteredHook = await fetch(hookData.trigger.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'order.pending', amount: 50 }),
    });
    expect(filteredHook.status).toBe(200);
    expect(((await filteredHook.json()) as { triggered: boolean }).triggered).toBe(false);

    // Matching payload -> triggered: true
    const okHook = await fetch(hookData.trigger.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'order.paid', customer: 'Ada', amount: 120 }),
    });
    expect(okHook.status).toBe(200);
    const okBody = (await okHook.json()) as { ok: boolean; triggered: boolean; eventId: string };
    expect(okBody.ok).toBe(true);
    expect(okBody.triggered).toBe(true);
    expect(okBody.eventId).toMatch(/^wfe_/);

    // Pause trigger -> webhook returns 409
    await fetch(`${base}/api/workflows/triggers/${hookData.trigger.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ enabled: false }),
    });
    const pausedHook = await fetch(hookData.trigger.webhookUrl, {
      method: 'POST',
      body: JSON.stringify({ event: 'order.paid' }),
    });
    expect(pausedHook.status).toBe(409);

    // 2. Register a Shared Inbox message trigger and verify posting a room message fires it!
    const roomRes = await fetch(`${base}/api/inbox/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ kind: 'group', title: 'Support Desk' }),
    });
    const roomId = ((await roomRes.json()) as { room: { id: string } }).room.id;

    const putInboxTrig = await fetch(`${base}/api/workflows/triggers/wf-inbox-1`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        workflowName: 'Escalate Urgent Support',
        triggerType: 'inbox_message',
        enabled: true,
        inboxRoomId: roomId,
        filterText: 'urgent',
      }),
    });
    expect(putInboxTrig.status).toBe(200);

    const postMsg = await fetch(`${base}/api/inbox/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ text: 'URGENT: checkout page is returning 502' }),
    });
    expect(postMsg.status).toBe(201);

    // Check recorded events include both webhook & Shared Inbox triggers
    const listRes = await fetch(`${base}/api/workflows/triggers`);
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      triggers: Array<{ id: string; workflowId: string }>;
      events: Array<{ workflowId: string; triggerType: string; summary: string }>;
      presets: Array<{ appSlug: string }>;
    };
    expect(listData.presets.some((p) => p.appSlug === 'gmail')).toBe(true);
    expect(listData.events.some((e) => e.workflowId === 'wf-hook-1' && e.triggerType === 'webhook')).toBe(true);
    expect(listData.events.some((e) => e.workflowId === 'wf-inbox-1' && e.triggerType === 'inbox_message')).toBe(true);

    // Test endpoint & Delete endpoint
    const testRes = await fetch(`${base}/api/workflows/triggers/wf-inbox-1/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ sampleInput: 'Manual test urgent ticket' }),
    });
    expect(testRes.status).toBe(200);
    expect(((await testRes.json()) as { ok: boolean }).ok).toBe(true);

    const delRes = await fetch(`${base}/api/workflows/triggers/wf-hook-1`, {
      method: 'DELETE',
      headers: { origin: base },
    });
    expect(delRes.status).toBe(200);
  });
});

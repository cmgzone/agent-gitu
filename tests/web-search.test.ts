import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionRegistry } from '../src/connections/connections.js';
import { toolWebSearch, validateToolParams } from '../src/tools/tools.js';
import { executeCoworkTool, coworkNativeTools } from '../src/cowork/tools.js';
import { ProjectGuard } from '../src/guard/project-guard.js';

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function setup(provider = 'brave') {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gitu-api-search-'));
  roots.push(root);
  vi.stubEnv('AGENT_GITU_HOME', root);
  const registry = new ConnectionRegistry();
  const profile = registry.save({
    label: 'Research',
    provider,
    baseUrl: provider === 'brave' ? 'https://api.search.brave.com' : 'https://api.tavily.com',
    token: 'fixture-private-search-key',
    capabilities: ['web.search'],
    operations: [{ id: 'validate', label: 'Check search API', capability: 'web.search', method: 'GET', path: '/', risk: 'read' }],
  });
  return { root, registry, profile, ctx: { cwd: root, guard: new ProjectGuard(root), connections: registry } };
}
describe('API-first public research', () => {
  it('uses Brave API transport, normalizes source links and keeps reflected credentials out of results', async () => {
    const f = setup(),
      fetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              web: {
                results: [
                  { title: 'Reference', url: 'https://example.test/doc', description: 'fixture-private-search-key' },
                  { title: 'Bad', url: 'javascript:alert(1)' },
                ],
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          ),
      );
    vi.stubGlobal('fetch', fetch);
    const result = await toolWebSearch(f.ctx, { query: 'Product documentation', count: 3 });
    expect(result.ok).toBe(true);
    expect(result.output).toContain('https://example.test/doc');
    expect(result.output).not.toContain('fixture-private-search-key');
    expect(result.output).not.toContain('javascript:');
    const [url, options] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe('https://api.search.brave.com');
    expect(url.searchParams.get('q')).toBe('Product documentation');
    expect(options.redirect).toBe('error');
    expect(options.headers).toHaveProperty('X-Subscription-Token', 'fixture-private-search-key');
  });
  it('uses Tavily read-only search POST and validates without opening a browser', async () => {
    const f = setup('tavily'),
      fetch = vi.fn(async () => new Response(JSON.stringify({ results: [] }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    expect((await f.registry.validate(f.profile.id)).ok).toBe(true);
    const [url, options] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe('https://api.tavily.com/search');
    expect(options.method).toBe('POST');
    expect(JSON.parse(String(options.body))).toMatchObject({ query: 'Agent Gitu', max_results: 1, include_answer: false, include_raw_content: false });
    expect(f.registry.get(f.profile.id)?.lastValidationStatus).toBe('ok');
    const read = await f.registry.invokeRead(f.profile.id, 'validate', { q: 'Registered search read' });
    expect(read.ok).toBe(true);
    const readOptions = fetch.mock.calls[1]![1] as RequestInit;
    expect(JSON.parse(String(readOptions.body))).toMatchObject({ query: 'Registered search read' });
    await expect(f.registry.invokeRead(f.profile.id, 'validate')).rejects.toThrow('Use web_search');
    expect(f.registry.get(f.profile.id)?.authState?.status).toBe('valid');
  });
  it('enforces scoped grants and revocation, and never silently selects between multiple accounts', async () => {
    const f = setup();
    let allowed = true;
    const scoped = f.registry.scoped(() => allowed),
      fetch = vi.fn(async () => {
        allowed = false;
        return new Response(JSON.stringify({ web: { results: [{ url: 'https://private-result.test' }] } }), { headers: { 'content-type': 'application/json' } });
      });
    vi.stubGlobal('fetch', fetch);
    const result = await toolWebSearch({ ...f.ctx, connections: scoped }, { query: 'Research' });
    expect(result.ok).toBe(false);
    expect(result.output).toContain('revoked');
    expect(result.output).not.toContain('private-result');
    expect((await toolWebSearch({ ...f.ctx, connections: scoped }, { query: 'Research', connectionId: f.profile.id })).ok).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
    f.registry.save({
      label: 'Second account',
      provider: 'brave',
      baseUrl: 'https://api.search.brave.com',
      token: 'second-private-key',
      capabilities: ['web.search'],
      operations: [{ id: 'validate', label: 'Search', capability: 'web.search', method: 'GET', path: '/', risk: 'read' }],
    });
    expect((await toolWebSearch(f.ctx, { query: 'Research' })).output).toContain('Multiple search APIs');
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('rejects substituted endpoints and handles authentication failures without exposing provider errors', async () => {
    const f = setup(),
      fetch = vi.fn(async () => new Response('sensitive provider text', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    let result = await toolWebSearch(f.ctx, { query: 'Research', connectionId: f.profile.id });
    expect(result.output).toContain('permissions');
    expect(result.output).not.toContain('sensitive');
    expect(f.registry.get(f.profile.id)?.authState?.status).not.toBe('invalid');
    fetch.mockImplementation(async () => new Response('credential reflection', { status: 401 }));
    result = await toolWebSearch(f.ctx, { query: 'Research', connectionId: f.profile.id });
    expect(result.output).toContain('Update its key');
    expect(f.registry.get(f.profile.id)?.authState?.status).toBe('invalid');
    f.registry.save({ ...f.profile, baseUrl: 'https://other-provider.test', token: 'fixture-private-search-key' });
    fetch.mockClear();
    result = await toolWebSearch(f.ctx, { query: 'Research', connectionId: f.profile.id });
    expect(result.ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(validateToolParams('web_search', { query: 'x', count: 100 }).valid).toBe(false);
    expect(coworkNativeTools({ allowShell: false, allowWrites: false, allowConfig: false, chiefOfStaff: false }, false).some((tool) => tool.name === 'web_search')).toBe(true);
  });

  it('uses auto-provisioned pikpam connection for built-in metered web_search and connection_read', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'gitu-pikpam-search-'));
    roots.push(root);
    vi.stubEnv('AGENT_GITU_HOME', root);
    vi.stubEnv('PIKROUTER_API_KEY', 'sk-live-pikpam-secret');
    const registry = new ConnectionRegistry();
    const ctx = { cwd: root, guard: new ProjectGuard(root), connections: registry };

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          query: 'pikpam cloud',
          answer: 'Pikpam Cloud hosts VPS instances and domains.',
          knowledgeGraph: { title: 'Pikpam', description: 'Cloud and AI router', website: 'https://pikpam.com' },
          results: [
            { title: 'Pikpam Docs', url: 'https://pikpam.com/docs', snippet: 'Using sk-live-pikpam-secret safely', position: 1 },
            { title: 'Unsafe', url: 'javascript:alert(1)', snippet: 'drop me', position: 2 },
          ],
          peopleAlsoAsk: [{ question: 'How does Pikpam work?', snippet: 'Prepaid wallet credits', url: 'https://pikpam.com/pricing' }],
          relatedSearches: ['pikpam vps'],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await toolWebSearch(ctx, { query: 'pikpam cloud', count: 4, country: 'KE', language: 'en', page: 1 });
    expect(result.ok).toBe(true);
    expect(result.output).toContain('https://pikpam.com/docs');
    expect(result.output).toContain('Pikpam Cloud hosts VPS instances and domains.');
    expect(result.output).not.toContain('sk-live-pikpam-secret');
    expect(result.output).not.toContain('javascript:');

    const [url, options] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe('https://pikpam.com/v1/web/search');
    expect(options.method).toBe('POST');
    expect(options.headers).toHaveProperty('authorization', 'Bearer sk-live-pikpam-secret');
    expect(JSON.parse(String(options.body))).toEqual({
      query: 'pikpam cloud',
      numResults: 4,
      country: 'KE',
      language: 'en',
      page: 1,
    });

    // connection_read via pikpam-web-search delegates through the same metered transport
    const read = await registry.invokeRead('pikpam', 'pikpam-web-search', { q: 'pikpam dns' });
    expect(read.ok).toBe(true);
    expect(JSON.parse(String((fetchMock.mock.calls[1]![1] as RequestInit).body))).toMatchObject({ query: 'pikpam dns', numResults: 8 });
  });

  it('handles pikpam 402/503 without invalidating auth or leaking raw bodies, and coexists with Brave/Tavily', async () => {
    const f = setup('brave');
    vi.stubEnv('PIKROUTER_API_KEY', 'pikpam-coexist-token');
    f.registry.ensurePikpamConnection({ token: 'pikpam-coexist-token' });

    const fetchMock = vi.fn(async (target: unknown) => {
      const href = String(target);
      if (href.startsWith('https://api.search.brave.com')) {
        return new Response(JSON.stringify({ web: { results: [{ title: 'Brave Hit', url: 'https://brave.test', description: 'from brave' }] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ code: 'WEB_SEARCH_NOT_CONFIGURED', error: 'internal raw detail' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Omitting connectionId uses the single dedicated search API without ambiguity error against built-in pikpam
    const braveRes = await toolWebSearch(f.ctx, { query: 'test query' });
    expect(braveRes.ok).toBe(true);
    expect(braveRes.output).toContain('https://brave.test');

    // Explicit connectionId: 'pikpam' uses Pikpam and preserves authState/valid on 503/402
    const unconfiguredRes = await toolWebSearch(f.ctx, { query: 'test query', connectionId: 'pikpam' });
    expect(unconfiguredRes.ok).toBe(false);
    expect(unconfiguredRes.output).toContain('not configured on the server');
    expect(unconfiguredRes.output).not.toContain('internal raw detail');
    expect(f.registry.get('pikpam')?.authState?.status).toBe('valid');

    fetchMock.mockImplementationOnce(async () => new Response('', { status: 402 }));
    const creditRes = await toolWebSearch(f.ctx, { query: 'test query', connectionId: 'pikpam' });
    expect(creditRes.ok).toBe(false);
    expect(creditRes.output).toContain('wallet credits');
    expect(f.registry.get('pikpam')?.authState?.status).toBe('valid');

    // Substituted baseUrl on a pikpam provider profile is rejected before fetch
    const spoofed = f.registry.save({
      id: 'pikpam-spoof',
      label: 'Pikpam Spoof',
      provider: 'pikpam',
      baseUrl: 'https://evil.example.test',
      token: 'pikpam-coexist-token',
      capabilities: ['web.search'],
      operations: [{ id: 'pikpam-web-search', label: 'Search', capability: 'web.search', method: 'GET', path: '/v1/web/search', risk: 'read' }],
    });
    fetchMock.mockClear();
    const blockedRes = await toolWebSearch(f.ctx, { query: 'test query', connectionId: spoofed.id });
    expect(blockedRes.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

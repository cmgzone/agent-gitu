import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserBridge, BrowserScreenshot, BrowserState } from '../src/browser/browser.js';
import { collectBrowserEvidence } from '../src/browser/evidence.js';
import { executeCoworkTool, type CoworkToolPerms } from '../src/cowork/tools.js';
import { ProjectGuard } from '../src/guard/project-guard.js';
import { mergedEnv } from '../src/llm/keys.js';
import { ScriptedMockLlm } from '../src/llm/llm.js';
import { HermesServer } from '../src/server/server.js';
import { toolVaultFill, toolVaultList, type ToolContext } from '../src/tools/tools.js';
import {
  detectCardBrand,
  cardLast4,
  getPersonalVault,
  isSafeFillUrl,
  resetPersonalVaultForTest,
  siteMatchesUrl,
} from '../src/vault/personal-vault.js';
import { resetVaultForTest } from '../src/vault/vault.js';

const ALL_PERMS: CoworkToolPerms = {
  allowShell: true,
  allowWrites: true,
  allowConfig: true,
  chief: true,
  browser: true,
};

function makeBrowserMock(initialUrl = 'https://shop.example.com/checkout') {
  let state: BrowserState = {
    available: true,
    url: initialUrl,
    title: 'Checkout',
    canBack: false,
    canForward: false,
    loading: false,
  };
  const fills: Array<{ selector: string; value: string }> = [];
  const typed: string[] = [];
  const evaluated: string[] = [];
  const clickedSelectors: string[] = [];
  let textDigest = '';

  const bridge: BrowserBridge = {
    available: () => true,
    state: () => state,
    navigate: async (url) => {
      state = { ...state, url };
      return state;
    },
    back: async () => state,
    forward: async () => state,
    reload: async () => state,
    click: async () => state,
    type: async (text) => {
      typed.push(text);
      return state;
    },
    screenshot: async (): Promise<BrowserScreenshot> => ({
      pngBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      mime: 'image/png',
      state,
      textDigest,
    }),
    fill: async (selector, text) => {
      fills.push({ selector, value: text });
      return state;
    },
    clickSelector: async (selector) => {
      clickedSelectors.push(selector);
      return state;
    },
    evaluate: async (expr) => {
      evaluated.push(expr);
      return undefined;
    },
  };

  return {
    bridge,
    setUrl(url: string) {
      state = { ...state, url };
    },
    setTextDigest(digest: string) {
      textDigest = digest;
    },
    fills,
    typed,
    evaluated,
    clickedSelectors,
  };
}

describe('PersonalVault', () => {
  const dirs: string[] = [];
  const servers: HermesServer[] = [];
  const prevHome = process.env['AGENT_GITU_HOME'];
  const prevKey = process.env['AGENT_GITU_SECRETS_KEY'];

  beforeEach(() => {
    process.env['AGENT_GITU_SECRETS_KEY'] = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'gitu-personal-vault-'));
    dirs.push(tmp);
    process.env['AGENT_GITU_HOME'] = tmp;
    resetPersonalVaultForTest();
    resetVaultForTest();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const s of servers.splice(0)) {
      try {
        await s.stop();
      } catch {
        // ignore
      }
    }
    if (prevHome !== undefined) process.env['AGENT_GITU_HOME'] = prevHome;
    else delete process.env['AGENT_GITU_HOME'];
    if (prevKey !== undefined) process.env['AGENT_GITU_SECRETS_KEY'] = prevKey;
    else delete process.env['AGENT_GITU_SECRETS_KEY'];
    resetPersonalVaultForTest();
    resetVaultForTest();
    for (const d of dirs.splice(0)) {
      try {
        rmSync(d, { recursive: true, force: true });
      } catch {
        // cleanup
      }
    }
  });

  it('stores logins, cards, identities, and notes without exposing secrets in list() or mergedEnv()', () => {
    const pv = getPersonalVault();

    const loginMeta = pv.create({
      category: 'login',
      label: 'Acme Portal',
      sites: ['https://app.acme.com/login'],
      fields: {
        email: 'alice@acme.com',
        username: 'alice',
        password: 'SuperSecretLoginPass!99',
        customFields: [
          { key: 'recovery_pin', label: 'Recovery PIN', value: '987654', secret: true },
          { key: 'workspace', label: 'Workspace', value: 'acme-prod', secret: false },
        ],
      },
    });

    const cardMeta = pv.create({
      category: 'card',
      label: 'Corporate Visa',
      sites: ['shop.example.com'],
      fields: {
        cardholderName: 'Alice Example',
        cardNumber: '4111 2222 3333 4444',
        expMonth: '08',
        expYear: '2029',
        cvv: '731',
        billingZip: '94107',
      },
    });

    const identityMeta = pv.create({
      category: 'identity',
      label: 'Alice Identity',
      fields: {
        fullName: 'Alice Example',
        email: 'alice@example.com',
        city: 'San Francisco',
      },
    });

    const noteMeta = pv.create({
      category: 'note',
      label: 'Bank Backup Codes',
      fields: {
        notes: 'TOP-SECRET-RECOVERY-CODE-1234',
      },
    });

    expect(loginMeta.sites).toEqual(['app.acme.com']);
    expect(cardMeta.cardBrand).toBe('Visa');
    expect(cardMeta.cardLast4).toBe('4444');
    expect(cardMeta.summary).toContain('Visa');
    expect(cardMeta.summary).toContain('4444');
    expect(identityMeta.summary).toContain('Alice Example');
    expect(noteMeta.summary).toBe('Encrypted note');

    expect(detectCardBrand('5500000000000004')).toBe('Mastercard');
    expect(detectCardBrand('378282246310005')).toBe('Amex');
    expect(cardLast4('4111-2222-3333-4444')).toBe('4444');

    const listed = pv.list();
    expect(listed.length).toBe(4);
    const dumped = JSON.stringify(listed);
    expect(dumped).not.toContain('SuperSecretLoginPass!99');
    expect(dumped).not.toContain('987654');
    expect(dumped).not.toContain('4111 2222 3333 4444');
    expect(dumped).not.toContain('4111222233334444');
    expect(dumped).not.toContain('TOP-SECRET-RECOVERY-CODE-1234');
    const cvvField = cardMeta.fields.find((f) => f.field === 'cvv');
    expect(cvvField?.hasValue).toBe(true);
    expect(cvvField?.secret).toBe(true);
    expect(cvvField?.preview).toBeUndefined();
    // Non-secret previews ARE safe to expose
    expect(dumped).toContain('alice@acme.com');
    expect(dumped).toContain('acme-prod');
    expect(dumped).toContain('4444');

    // Partial update with blank secret fields must preserve existing encrypted secrets
    const updatedLogin = pv.update(loginMeta.id, {
      label: 'Acme Portal Updated',
      sites: ['acme.com'],
      fields: {
        email: 'alice.new@acme.com',
        password: '',
      },
    });
    expect(updatedLogin?.label).toBe('Acme Portal Updated');
    expect(pv.getFull(loginMeta.id)?.fields.password).toBe('SuperSecretLoginPass!99');
    expect(pv.getFull(loginMeta.id)?.fields.email).toBe('alice.new@acme.com');

    // Redaction covers passwords, notes, and card number variants, without corrupting 3-digit CVVs
    const noisyText = [
      'Password leaked: SuperSecretLoginPass!99',
      'Raw card: 4111222233334444',
      'Spaced card: 4111 2222 3333 4444',
      'Dashed card: 4111-2222-3333-4444',
      'HTTP status 731 OK',
    ].join(' | ');
    const redacted = pv.redact(noisyText);
    expect(redacted).not.toContain('SuperSecretLoginPass!99');
    expect(redacted).not.toContain('4111222233334444');
    expect(redacted).not.toContain('4111 2222 3333 4444');
    expect(redacted).not.toContain('4111-2222-3333-4444');
    expect(redacted).toContain('[REDACTED_VAULT]');
    // 3-digit numbers should not be blindly redacted as CVV
    expect(redacted).toContain('HTTP status 731 OK');

    // URL and site-matching helpers
    expect(siteMatchesUrl(['acme.com'], 'https://app.acme.com/dashboard')).toBe(true);
    expect(siteMatchesUrl(['acme.com'], 'https://www.acme.com')).toBe(true);
    expect(siteMatchesUrl(['acme.com'], 'https://evil-acme.com')).toBe(false);
    expect(isSafeFillUrl('https://shop.example.com/pay', true).ok).toBe(true);
    expect(isSafeFillUrl('http://localhost:3000/login', true).ok).toBe(true);
    expect(isSafeFillUrl('http://127.0.0.1:8080/login', true).ok).toBe(true);
    expect(isSafeFillUrl('http://shop.example.com/pay', true).ok).toBe(false);
    expect(isSafeFillUrl('http://shop.example.com/pay', false).ok).toBe(true);

    // Personal Vault secrets must NEVER leak into mergedEnv()
    const envJson = JSON.stringify(mergedEnv());
    expect(envJson).not.toContain('SuperSecretLoginPass!99');
    expect(envJson).not.toContain('4111222233334444');
    expect(envJson).not.toContain('TOP-SECRET-RECOVERY-CODE-1234');

    // Delete removes item completely
    expect(pv.delete(noteMeta.id)).toBe(true);
    expect(pv.getMeta(noteMeta.id)).toBeUndefined();
    expect(pv.getFull(noteMeta.id)).toBeUndefined();
    expect(pv.delete(noteMeta.id)).toBe(false);
  });

  it('supports REST API routes (/api/vault/items and /api/vault/policy) with owner-only reveal', async () => {
    const projectDir = mkdtempSync(path.join(os.tmpdir(), 'gitu-pv-api-'));
    writeFileSync(path.join(projectDir, 'package.json'), JSON.stringify({ name: 'pv-api-test' }));
    dirs.push(projectDir);

    const server = new HermesServer({
      passwordRequired: false,
      autoInstallLsp: false,
      cwd: projectDir,
      port: 0,
      llm: new ScriptedMockLlm([]),
    });
    servers.push(server);
    const port = await server.start();
    const base = `http://127.0.0.1:${port}`;

    // 1. Create login item
    const createRes = await fetch(`${base}/api/vault/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        category: 'login',
        label: 'GitHub',
        sites: ['github.com'],
        fields: { username: 'octocat', password: 'gh-secret-pass-42' },
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { ok: boolean; item: { id: string; label: string } };
    expect(created.ok).toBe(true);
    expect(JSON.stringify(created)).not.toContain('gh-secret-pass-42');
    const itemId = created.item.id;

    // 2. List items — masked metadata only
    const listRes = await fetch(`${base}/api/vault/items`);
    expect(listRes.status).toBe(200);
    const listedText = await listRes.text();
    expect(listedText).toContain('GitHub');
    expect(listedText).not.toContain('gh-secret-pass-42');

    // 3. Get single item without reveal — masked
    const maskedRes = await fetch(`${base}/api/vault/items/${itemId}`);
    expect(maskedRes.status).toBe(200);
    expect(await maskedRes.text()).not.toContain('gh-secret-pass-42');

    // 4. Get single item with ?reveal=1 — owner reveal
    const revealRes = await fetch(`${base}/api/vault/items/${itemId}?reveal=1`);
    expect(revealRes.status).toBe(200);
    const revealed = (await revealRes.json()) as { item: { fields: { password?: string; username?: string } } };
    expect(revealed.item.fields.password).toBe('gh-secret-pass-42');
    expect(revealed.item.fields.username).toBe('octocat');

    // 5. Partial PUT update keeping blank password preserves encrypted secret
    const putRes = await fetch(`${base}/api/vault/items/${itemId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        label: 'GitHub Work',
        sites: ['github.com'],
        fields: { username: 'octo-work', password: '' },
      }),
    });
    expect(putRes.status).toBe(200);
    const revealAfterPut = await (await fetch(`${base}/api/vault/items/${itemId}?reveal=1`)).json();
    expect(revealAfterPut.item.fields.username).toBe('octo-work');
    expect(revealAfterPut.item.fields.password).toBe('gh-secret-pass-42');

    // 6. Policy GET / POST
    const polGet = await (await fetch(`${base}/api/vault/policy`)).json();
    expect(polGet.policy.agentAccessEnabled).toBe(true);
    const polPost = await fetch(`${base}/api/vault/policy`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enforceSiteMatch: true, blockInsecureHttp: false }),
    });
    expect(polPost.status).toBe(200);
    const polUpdated = await polPost.json();
    expect(polUpdated.policy).toEqual({
      agentAccessEnabled: true,
      enforceSiteMatch: true,
      blockInsecureHttp: false,
    });

    // 7. DELETE item and verify 404 afterwards
    const delRes = await fetch(`${base}/api/vault/items/${itemId}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    const notFoundRes = await fetch(`${base}/api/vault/items/${itemId}`);
    expect(notFoundRes.status).toBe(404);
  });

  it('blind-fills login and card fields into the browser without returning secret values to the agent', async () => {
    const pv = getPersonalVault();
    const login = pv.create({
      category: 'login',
      label: 'Shop Login',
      sites: ['shop.example.com'],
      fields: {
        email: 'buyer@example.com',
        password: 'CheckoutPassword!77',
      },
    });
    const card = pv.create({
      category: 'card',
      label: 'Checkout Visa',
      sites: ['shop.example.com'],
      fields: {
        cardholderName: 'Buyer Name',
        cardNumber: '4242 4242 4242 4242',
        expMonth: '12',
        expYear: '2028',
        cvv: '842',
      },
    });

    const listRes = toolVaultList({});
    expect(listRes.ok).toBe(true);
    expect(listRes.output).toContain('Shop Login');
    expect(listRes.output).toContain('Checkout Visa');
    expect(listRes.output).not.toContain('CheckoutPassword!77');
    expect(listRes.output).not.toContain('4242 4242 4242 4242');
    expect(listRes.output).not.toContain('842');

    const browserMock = makeBrowserMock('https://shop.example.com/checkout');
    const root = dirs[0]!;
    const ctx: ToolContext = {
      cwd: root,
      guard: new ProjectGuard(root),
      browser: browserMock.bridge,
    };

    // Fill login email & password
    const loginFill = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [
        { field: 'email', selector: '#email' },
        { field: 'password', selector: '#password' },
      ],
      submitSelector: '#login-btn',
    });
    expect(loginFill.ok).toBe(true);
    expect(loginFill.output).not.toContain('CheckoutPassword!77');
    expect(browserMock.fills).toEqual([
      { selector: '#email', value: 'buyer@example.com' },
      { selector: '#password', value: 'CheckoutPassword!77' },
    ]);
    expect(browserMock.clickedSelectors).toEqual(['#login-btn']);
    // Password field evaluated -webkit-text-security masking
    expect(browserMock.evaluated.some((s) => s.includes('-webkit-text-security') && s.includes('#password'))).toBe(true);

    // Fill card number + cvv
    browserMock.fills.length = 0;
    browserMock.evaluated.length = 0;
    browserMock.clickedSelectors.length = 0;
    const cardFill = await toolVaultFill(ctx, {
      itemId: card.id,
      fields: [
        { field: 'cardNumber', selector: '#cc-num' },
        { field: 'cvv', selector: '#cc-cvv' },
      ],
      submitSelector: '#pay',
    });
    expect(cardFill.ok).toBe(true);
    expect(cardFill.output).not.toContain('4242');
    expect(cardFill.output).toContain('[secret]');
    expect(browserMock.fills).toEqual([
      { selector: '#cc-num', value: '4242 4242 4242 4242' },
      { selector: '#cc-cvv', value: '842' },
    ]);
    expect(browserMock.evaluated.some((s) => s.includes('-webkit-text-security') && s.includes('#cc-num'))).toBe(true);
    expect(browserMock.evaluated.some((s) => s.includes('-webkit-text-security') && s.includes('#cc-cvv'))).toBe(true);
    expect(browserMock.clickedSelectors).toEqual(['#pay']);

    // Policy: blockInsecureHttp refuses plain http:// except localhost/127.0.0.1
    browserMock.setUrl('http://shop.example.com/checkout');
    const httpBlocked = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [{ field: 'password', selector: '#password' }],
    });
    expect(httpBlocked.ok).toBe(false);
    expect(httpBlocked.output).toMatch(/https/i);

    browserMock.setUrl('http://localhost:3000/login');
    const localhostAllowed = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [{ field: 'password', selector: '#password' }],
    });
    expect(localhostAllowed.ok).toBe(true);

    // Policy: enforceSiteMatch blocks mismatched domains when enabled, allows when disabled
    browserMock.setUrl('https://other.example.com/checkout');
    pv.setPolicy({ enforceSiteMatch: true });
    const siteMismatch = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [{ field: 'password', selector: '#password' }],
    });
    expect(siteMismatch.ok).toBe(false);
    expect(siteMismatch.output).toContain('shop.example.com');

    pv.setPolicy({ enforceSiteMatch: false });
    const siteAllowed = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [{ field: 'password', selector: '#password' }],
    });
    expect(siteAllowed.ok).toBe(true);

    // Policy: agentAccessEnabled = false disables both vault_list and vault_fill
    pv.setPolicy({ agentAccessEnabled: false });
    const disabledList = toolVaultList({});
    expect(disabledList.ok).toBe(true);
    expect(JSON.parse(disabledList.output).agentAccessEnabled).toBe(false);
    expect(JSON.parse(disabledList.output).items).toEqual([]);
    const disabledFill = await toolVaultFill(ctx, {
      itemId: login.id,
      fields: [{ field: 'password', selector: '#password' }],
    });
    expect(disabledFill.ok).toBe(false);
    expect(disabledFill.output).toContain('disabled');

    // Re-enable and verify executeCoworkTool redacts leaked personal secrets from browse output
    pv.setPolicy({ agentAccessEnabled: true });
    browserMock.setUrl('https://shop.example.com/receipt');
    browserMock.setTextDigest('Logged in with CheckoutPassword!77 and paid with 4242 4242 4242 4242.');
    const browseRes = await executeCoworkTool(ctx, 'browse', { action: 'screenshot' }, ALL_PERMS);
    expect(browseRes.ok).toBe(true);
    expect(browseRes.output).toContain('[REDACTED_VAULT]');
    expect(browseRes.output).not.toContain('CheckoutPassword!77');
    expect(browseRes.output).not.toContain('4242 4242 4242 4242');
  });

  it('never leaks text or password input values in collectBrowserEvidence DOM probes', async () => {
    let capturedProbe = '';
    const bridge: BrowserBridge = {
      available: () => true,
      state: () => ({
        available: true,
        url: 'https://shop.example.com/login',
        title: 'Login',
        canBack: false,
        canForward: false,
        loading: false,
      }),
      navigate: async () => bridge.state(),
      back: async () => bridge.state(),
      forward: async () => bridge.state(),
      reload: async () => bridge.state(),
      click: async () => bridge.state(),
      type: async () => bridge.state(),
      screenshot: async () => ({ pngBase64: '', state: bridge.state() }),
      evaluate: async (expr) => {
        capturedProbe = expr;
        const makeEl = (tag: string, type: string, value: string, extra: Record<string, string> = {}) => ({
          tagName: tag,
          type,
          value,
          id: extra['id'] ?? '',
          className: '',
          textContent: extra['textContent'] ?? '',
          labels: [],
          children: [],
          scrollWidth: 100,
          clientWidth: 100,
          form: null,
          closest: () => null,
          getAttribute: (k: string) => {
            if (k === 'type') return type;
            if (k === 'aria-label') return extra['ariaLabel'] ?? '';
            if (k === 'placeholder') return extra['placeholder'] ?? '';
            return null;
          },
          hasAttribute: () => false,
          getBoundingClientRect: () => ({ left: 10, top: 10, width: 120, height: 32 }),
        });
        const inputs = [
          makeEl('INPUT', 'text', 'secret-username-val', { id: 'user', placeholder: 'Email' }),
          makeEl('INPUT', 'password', 'secret-password-val', { id: 'pass', ariaLabel: 'Password' }),
          makeEl('INPUT', 'submit', 'Sign In', { id: 'submit-btn' }),
        ];
        const fakeWindow = {
          innerWidth: 1280,
          innerHeight: 800,
          getComputedStyle: () => ({
            display: 'block',
            visibility: 'visible',
            opacity: '1',
            overflowX: 'visible',
            overflow: 'visible',
          }),
        };
        const fakeDocument = {
          readyState: 'complete',
          body: { tagName: 'BODY' },
          documentElement: { tagName: 'HTML', scrollWidth: 1280 },
          querySelectorAll: (sel: string) => {
            if (sel.includes('button, input')) return inputs;
            if (sel === 'input, select, textarea') return inputs;
            return [];
          },
          querySelector: () => null,
          elementFromPoint: () => null,
        };
        const fn = new Function('document', 'window', `return ${expr}`);
        return fn(fakeDocument, fakeWindow);
      },
    };

    const evidence = await collectBrowserEvidence(bridge);
    expect(evidence.collected).toBe(true);
    expect(capturedProbe.length).toBeGreaterThan(0);
    const dumped = JSON.stringify(evidence);
    expect(dumped).not.toContain('secret-username-val');
    expect(dumped).not.toContain('secret-password-val');
    expect(dumped).toContain('Sign In');
  });
});

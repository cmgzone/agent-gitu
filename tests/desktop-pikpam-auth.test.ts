import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  createDesktopAuthStore,
  startDesktopPikpamOAuth,
} = createRequire(import.meta.url)('../desktop/pikpam-auth.cjs');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('desktop pikpam auth', () => {
  it('saves, loads, clears, and supports legacy token fallback + safeStorage encryption', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gitu-pik-auth-'));
    tempDirs.push(dir);
    const storePath = path.join(dir, 'desktop-auth.json');

    let legacyToken = 'legacy_pik_token_123';
    const plainStore = createDesktopAuthStore({
      getStorePath: () => storePath,
      safeStorage: { isEncryptionAvailable: () => false },
      readLegacyToken: async () => legacyToken,
    });

    expect(await plainStore.getAuth()).toEqual({
      token: 'legacy_pik_token_123',
      user: null,
      updatedAt: null,
      source: 'legacy',
    });

    plainStore.saveAuth({
      token: 'fresh_pik_token_456',
      user: { id: 'usr_1', email: 'user@example.com', name: 'Alex' },
    });

    expect(existsSync(storePath)).toBe(true);
    expect(await plainStore.getAuth()).toMatchObject({
      token: 'fresh_pik_token_456',
      user: { id: 'usr_1', email: 'user@example.com', name: 'Alex' },
      source: 'desktop-store',
    });

    plainStore.clearAuth();
    legacyToken = '';
    expect(await plainStore.getAuth()).toEqual({
      token: '',
      user: null,
      updatedAt: null,
      source: null,
    });

    const encStorePath = path.join(dir, 'desktop-auth-enc.json');
    const encStore = createDesktopAuthStore({
      getStorePath: () => encStorePath,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (val: string) => Buffer.from(`enc:${val}`, 'utf8'),
        decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/, ''),
      },
      readLegacyToken: async () => '',
    });

    encStore.saveAuth({
      token: 'secret_jwt_token',
      user: { id: 'usr_2', email: 'enc@example.com', name: 'Encrypted' },
    });
    const rawDisk = JSON.parse(readFileSync(encStorePath, 'utf8'));
    expect(rawDisk.encrypted).toBe(true);
    expect(rawDisk.token).toBeUndefined();
    expect(await encStore.getAuth()).toMatchObject({
      token: 'secret_jwt_token',
      user: { id: 'usr_2', email: 'enc@example.com', name: 'Encrypted' },
    });

    let storageReady = false;
    const lazyStore = createDesktopAuthStore({
      getStorePath: () => encStorePath,
      getSafeStorage: () => (storageReady
        ? {
            isEncryptionAvailable: () => true,
            encryptString: (val: string) => Buffer.from(`enc:${val}`, 'utf8'),
            decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/, ''),
          }
        : null),
      readLegacyToken: async () => '',
    });
    expect((await lazyStore.getAuth()).token).toBe('');
    storageReady = true;
    expect(await lazyStore.getAuth()).toMatchObject({
      token: 'secret_jwt_token',
      user: { id: 'usr_2', email: 'enc@example.com', name: 'Encrypted' },
    });
  });

  it('completes loopback OAuth when state matches and verifies token against Pikpam credits API', async () => {
    let openedAuthUrl = '';
    let callbackStatus = 0;
    let resolveCbDone!: () => void;
    const cbDone = new Promise<void>((r) => { resolveCbDone = r; });
    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url) === 'https://pikpam.com/api/user/credits') {
        const headers = init?.headers as Record<string, string>;
        expect(headers.Authorization).toBe('Bearer pik_live_token_xyz');
        return new Response(
          JSON.stringify({
            user: { id: 42, email: 'owner@pikpam.com', name: 'Owner' },
            credits: { balance: 900, paidAvailableUsd: 9 },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const flow = startDesktopPikpamOAuth({
      apiBaseUrl: 'https://pikpam.com',
      fetchImpl: mockFetch as unknown as typeof fetch,
      openExternal: async (url: string) => {
        openedAuthUrl = url;
        const parsed = new URL(url);
        const redirectUri = parsed.searchParams.get('redirect_uri')!;
        const state = parsed.searchParams.get('state')!;
        const callbackUrl = `${redirectUri}?token=pik_live_token_xyz&state=${encodeURIComponent(state)}`;
        try {
          const cbRes = await fetch(callbackUrl);
          callbackStatus = cbRes.status;
        } finally {
          resolveCbDone();
        }
      },
    });

    const [result] = await Promise.all([flow.promise, cbDone]);
    expect(callbackStatus).toBe(200);
    expect(openedAuthUrl).toContain('https://pikpam.com/oauth/authorize?');
    expect(result).toMatchObject({
      ok: true,
      token: 'pik_live_token_xyz',
      user: { id: '42', email: 'owner@pikpam.com', name: 'Owner' },
    });
  });

  it('rejects mismatched OAuth state and supports cancellation', async () => {
    let callbackStatus = 0;
    let resolveCbDone!: () => void;
    const cbDone = new Promise<void>((r) => { resolveCbDone = r; });
    const flowMismatch = startDesktopPikpamOAuth({
      apiBaseUrl: 'https://pikpam.com',
      openExternal: async (url: string) => {
        const parsed = new URL(url);
        const redirectUri = parsed.searchParams.get('redirect_uri')!;
        try {
          const res = await fetch(`${redirectUri}?token=evil_token&state=wrong_state`);
          callbackStatus = res.status;
        } finally {
          resolveCbDone();
        }
      },
    });
    const [mismatchResult] = await Promise.all([flowMismatch.promise, cbDone]);
    expect(callbackStatus).toBe(403);
    expect(mismatchResult.ok).toBe(false);
    expect(mismatchResult.error).toContain('state mismatch');

    const flowCancel = startDesktopPikpamOAuth({
      apiBaseUrl: 'https://pikpam.com',
      openExternal: async () => {},
    });
    flowCancel.cancel();
    const cancelResult = await flowCancel.promise;
    expect(cancelResult).toMatchObject({ ok: false, cancelled: true });
  });
});

/**
 * Claude Code / Claude Pro & Max subscription, served by pi.
 *
 * pi ships an `anthropic` provider with its own Claude Pro/Max OAuth sign-in
 * and model catalog. Credentials live in pi's own `auth.json` under Gitu home
 * alongside ChatGPT credentials.
 */
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ensureGituHome } from '../workspace/home.js';
import { piModelRuntime } from './pi-chatgpt.js';
import type { PiAuthInteraction, PiCatalogModel, PiModelRuntime, PiSdk } from './pi/sdk.js';
import { loadPiSdk } from './pi/sdk.js';

export const CLAUDE_PI_PROVIDER = 'anthropic';

const INFO_TTL_MS = 30_000;
const LOGIN_TIMEOUT_MS = 5 * 60_000;

export interface ClaudeSubscriptionModel {
  id: string;
  displayName?: string;
  vision: boolean;
  effortLevels: string[];
  isDefault: boolean;
  contextTokens?: number;
}

export interface ClaudeSubscriptionInfo {
  available: boolean;
  signedIn: boolean;
  models: ClaudeSubscriptionModel[];
  error?: string;
}

export interface ClaudeLoginStart {
  alreadySignedIn: boolean;
  authUrl?: string;
  loginId?: string;
  needsCode?: boolean;
  instructions?: string;
}

export interface PiClaudeDeps {
  loadSdk: () => Promise<PiSdk>;
  authPath: () => string;
}

const defaultDeps: PiClaudeDeps = {
  loadSdk: loadPiSdk,
  authPath: () => path.join(ensureGituHome().root, 'pi', 'auth.json'),
};
let deps: PiClaudeDeps = defaultDeps;
let customDepsSet = false;

export function configurePiClaude(next?: Partial<PiClaudeDeps>): void {
  if (!next) {
    deps = defaultDeps;
    customDepsSet = false;
  } else {
    deps = { ...defaultDeps, ...next };
    customDepsSet = true;
  }
  infoCache = undefined;
  infoPending = undefined;
  infoGeneration++;
  activeLogin?.abort.abort();
  activeLogin = undefined;
  loginStart = undefined;
}

async function runtimeForClaude(): Promise<PiModelRuntime> {
  if (!customDepsSet) return piModelRuntime();
  const authPath = deps.authPath();
  mkdirSync(path.dirname(authPath), { recursive: true });
  const sdk = await deps.loadSdk();
  return sdk.ModelRuntime.create({ authPath, modelsPath: null, refreshOnCreate: false });
}

let infoCache: { expiresAt: number; value: ClaudeSubscriptionInfo } | undefined;
let infoPending: Promise<ClaudeSubscriptionInfo> | undefined;
let infoGeneration = 0;
let loginStart: Promise<ClaudeLoginStart> | undefined;
let activeLogin:
  | {
      loginId: string;
      authUrl: string;
      needsCode: boolean;
      instructions?: string;
      submitCode?: (code: string) => void;
      completion: Promise<boolean>;
      abort: AbortController;
      timeout: NodeJS.Timeout;
    }
  | undefined;

function invalidate(): void {
  infoCache = undefined;
  infoPending = undefined;
  infoGeneration++;
}

function effortLevelsOf(model: PiCatalogModel): string[] {
  const map = model.thinkingLevelMap;
  if (!map) return [];
  return Object.entries(map)
    .filter(([level, mapped]) => level !== 'off' && mapped !== null)
    .map(([level]) => level);
}

function toModel(model: PiCatalogModel): ClaudeSubscriptionModel {
  const contextTokens = typeof model.contextWindow === 'number' && model.contextWindow > 0 ? model.contextWindow : undefined;
  return {
    id: model.id,
    ...(model.name ? { displayName: model.name } : {}),
    vision: (model.input ?? []).includes('image'),
    effortLevels: effortLevelsOf(model),
    isDefault: false,
    ...(contextTokens ? { contextTokens } : {}),
  };
}

export async function claudeSubscriptionInfo(refresh = false): Promise<ClaudeSubscriptionInfo> {
  if (!refresh && infoCache && Date.now() < infoCache.expiresAt) return infoCache.value;
  if (!refresh && infoPending) return infoPending;
  const generation = ++infoGeneration;
  const work = readInfo(generation);
  infoPending = work;
  try {
    return await work;
  } finally {
    if (infoPending === work) infoPending = undefined;
  }
}

async function readInfo(generation: number): Promise<ClaudeSubscriptionInfo> {
  try {
    const runtime = await runtimeForClaude();
    const models = runtime
      .getModels(CLAUDE_PI_PROVIDER)
      .map(toModel)
      .sort((a, b) => b.id.localeCompare(a.id));
    const signedIn = (await runtime.listCredentials()).some(
      (credential) => credential.providerId === CLAUDE_PI_PROVIDER && credential.type === 'oauth',
    );
    const value: ClaudeSubscriptionInfo = { available: true, signedIn, models };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + INFO_TTL_MS, value };
    return value;
  } catch (error) {
    const value: ClaudeSubscriptionInfo = { available: true, signedIn: false, models: [], error: (error as Error).message };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + 5_000, value };
    return value;
  }
}

export function claudeLoginPending(): boolean {
  return Boolean(activeLogin);
}

function describe(login: NonNullable<typeof activeLogin>): ClaudeLoginStart {
  return {
    alreadySignedIn: false,
    authUrl: login.authUrl,
    loginId: login.loginId,
    needsCode: login.needsCode,
    ...(login.instructions ? { instructions: login.instructions } : {}),
  };
}

export async function startClaudeLogin(opts?: { remote?: boolean }): Promise<ClaudeLoginStart> {
  if (loginStart) return loginStart;
  const work = beginLogin(Boolean(opts?.remote));
  loginStart = work;
  try {
    return await work;
  } finally {
    if (loginStart === work) loginStart = undefined;
  }
}

async function beginLogin(remote = false): Promise<ClaudeLoginStart> {
  if (activeLogin) return describe(activeLogin);
  if ((await claudeSubscriptionInfo(true)).signedIn) return { alreadySignedIn: true };

  const runtime = await runtimeForClaude();
  const hosted = remote || Boolean(process.env['AGENT_GITU_PUBLIC_ORIGIN']);
  const abort = new AbortController();
  const loginId = randomUUID();

  let settledAnnounce = false;
  let announce: (instructions: { authUrl: string }) => void = () => {};
  let failBeforeAnnounce: (error: Error) => void = () => {};
  const announced = new Promise<{ authUrl: string }>((resolve, reject) => {
    announce = (info) => {
      if (settledAnnounce) return;
      settledAnnounce = true;
      resolve(info);
    };
    failBeforeAnnounce = (err) => {
      if (settledAnnounce) return;
      settledAnnounce = true;
      reject(err);
    };
  });

  let pendingCodeResolver: ((code: string) => void) | undefined;
  let queuedCode: string | undefined;

  const interaction: PiAuthInteraction = {
    signal: abort.signal,
    prompt: (request) => {
      if (request.type === 'select') {
        const wanted = hosted ? 'copy_code' : 'browser';
        const offered = request.options?.map((option) => option.id) ?? [];
        return Promise.resolve(offered.includes(wanted) ? wanted : (offered[0] ?? wanted));
      }
      if (queuedCode !== undefined) {
        const value = queuedCode;
        queuedCode = undefined;
        return Promise.resolve(value);
      }
      return new Promise<string>((resolve, reject) => {
        const cancel = (): void => {
          pendingCodeResolver = undefined;
          reject(new Error('Login cancelled'));
        };
        if (abort.signal.aborted || request.signal?.aborted) return cancel();
        pendingCodeResolver = (code: string) => {
          pendingCodeResolver = undefined;
          resolve(code);
        };
        abort.signal.addEventListener('abort', cancel, { once: true });
        request.signal?.addEventListener('abort', cancel, { once: true });
      });
    },
    notify: (event) => {
      if (event.type === 'auth_url' && typeof event['url'] === 'string') {
        announce({ authUrl: event['url'] });
      }
    },
  };

  let completionError: Error | undefined;
  const completion = runtime
    .login(CLAUDE_PI_PROVIDER, 'oauth', interaction, { agentName: 'agent_gitu' })
    .then(() => true)
    .catch((error: unknown) => {
      const err = error instanceof Error ? error : new Error(String(error));
      completionError = err;
      failBeforeAnnounce(err);
      return false;
    })
    .finally(() => {
      if (activeLogin?.loginId === loginId) {
        clearTimeout(activeLogin.timeout);
        activeLogin = undefined;
      }
      invalidate();
    });

  const timeout = setTimeout(() => abort.abort(), LOGIN_TIMEOUT_MS);
  timeout.unref?.();
  let instructions: { authUrl: string };
  try {
    instructions = await announced;
  } catch (error) {
    clearTimeout(timeout);
    abort.abort();
    throw new Error(`Claude Code sign-in could not start: ${(error as Error).message}`);
  }

  activeLogin = {
    loginId,
    authUrl: instructions.authUrl,
    needsCode: true,
    instructions: hosted
      ? 'Sign in with Claude in your browser, copy the code shown after approval, and paste it below.'
      : 'Sign in with Claude in your browser. If the callback page cannot connect, copy the code or redirect URL and paste it below.',
    submitCode: (code: string) => {
      if (pendingCodeResolver) pendingCodeResolver(code);
      else queuedCode = code;
    },
    completion: completion.then((ok) => {
      if (!ok && completionError) throw completionError;
      return ok;
    }),
    abort,
    timeout,
  };
  return describe(activeLogin);
}

export async function submitClaudeLoginCode(loginId: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error('Authorization code is required.');
  const pending = activeLogin;
  if (!pending || (loginId && pending.loginId !== loginId)) {
    const info = await claudeSubscriptionInfo(true);
    if (info.signedIn) return true;
    throw new Error('Claude Code sign-in session has expired. Start sign-in again.');
  }
  pending.submitCode?.(trimmed);
  return pending.completion;
}

export async function claudeLogout(): Promise<void> {
  activeLogin?.abort.abort();
  const runtime = await runtimeForClaude();
  await runtime.logout(CLAUDE_PI_PROVIDER);
  invalidate();
}

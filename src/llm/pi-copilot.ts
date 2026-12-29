/**
 * GitHub Copilot subscription, served natively by pi.
 *
 * pi ships a `github-copilot` OAuth device-code provider and model catalog,
 * so connecting a GitHub Copilot subscription needs no separate CLI download.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { ensureGituHome } from '../workspace/home.js';
import { piModelRuntime } from './pi-chatgpt.js';
import { loadPiSdk, type PiAuthInteraction, type PiCatalogModel, type PiModelRuntime, type PiSdk } from './pi/sdk.js';

export const GITHUB_COPILOT_PI_PROVIDER = 'github-copilot';

const INFO_TTL_MS = 30_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;

export interface CopilotSubscriptionModel {
  id: string;
  displayName?: string;
  vision: boolean;
  effortLevels: string[];
  isDefault: boolean;
  contextTokens?: number;
}

export interface CopilotSubscriptionInfo {
  available: boolean;
  signedIn: boolean;
  models: CopilotSubscriptionModel[];
  error?: string;
}

export interface CopilotLoginStart {
  alreadySignedIn: boolean;
  authUrl?: string;
  loginId?: string;
  userCode?: string;
  needsCode?: boolean;
  instructions?: string;
}

export interface PiCopilotDeps {
  loadSdk: () => Promise<PiSdk>;
  authPath: () => string;
}

const defaultDeps: PiCopilotDeps = {
  loadSdk: loadPiSdk,
  authPath: () => path.join(ensureGituHome().root, 'pi', 'auth.json'),
};
let deps: PiCopilotDeps = defaultDeps;
let customDepsSet = false;

export function configurePiCopilot(next?: Partial<PiCopilotDeps>): void {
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

async function runtimeForCopilot(): Promise<PiModelRuntime> {
  if (!customDepsSet) return piModelRuntime();
  const authPath = deps.authPath();
  mkdirSync(path.dirname(authPath), { recursive: true });
  const sdk = await deps.loadSdk();
  return sdk.ModelRuntime.create({ authPath, modelsPath: null, refreshOnCreate: false });
}

let infoCache: { expiresAt: number; value: CopilotSubscriptionInfo } | undefined;
let infoPending: Promise<CopilotSubscriptionInfo> | undefined;
let infoGeneration = 0;
let loginStart: Promise<CopilotLoginStart> | undefined;
let activeLogin:
  | {
      loginId: string;
      authUrl?: string;
      userCode?: string;
      needsCode: boolean;
      instructions?: string;
      submitCode?: (code: string) => void;
      getError?: () => Error | undefined;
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
  if (!map) return ['low', 'medium', 'high'];
  const levels = Object.entries(map)
    .filter(([level, mapped]) => level !== 'off' && mapped !== null)
    .map(([level]) => level);
  return levels.length ? levels : ['low', 'medium', 'high'];
}

function toModel(model: PiCatalogModel): CopilotSubscriptionModel {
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

export async function githubCopilotSubscriptionInfo(refresh = false): Promise<CopilotSubscriptionInfo> {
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

async function readInfo(generation: number): Promise<CopilotSubscriptionInfo> {
  try {
    const runtime = await runtimeForCopilot();
    const models = runtime
      .getModels(GITHUB_COPILOT_PI_PROVIDER)
      .map(toModel)
      .sort((a, b) => b.id.localeCompare(a.id));
    const signedIn = (await runtime.listCredentials()).some(
      (credential) => credential.providerId === GITHUB_COPILOT_PI_PROVIDER && credential.type === 'oauth',
    );
    const value: CopilotSubscriptionInfo = { available: true, signedIn, models };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + INFO_TTL_MS, value };
    return value;
  } catch (error) {
    const value: CopilotSubscriptionInfo = { available: true, signedIn: false, models: [], error: (error as Error).message };
    if (generation === infoGeneration) infoCache = { expiresAt: Date.now() + 5_000, value };
    return value;
  }
}

export function githubCopilotLoginPending(): boolean {
  return Boolean(activeLogin);
}

function describe(login: NonNullable<typeof activeLogin>): CopilotLoginStart {
  return {
    alreadySignedIn: false,
    ...(login.authUrl ? { authUrl: login.authUrl } : {}),
    loginId: login.loginId,
    ...(login.userCode ? { userCode: login.userCode } : {}),
    needsCode: login.needsCode,
    ...(login.instructions ? { instructions: login.instructions } : {}),
  };
}

export async function startGithubCopilotLogin(): Promise<CopilotLoginStart> {
  if (loginStart) return loginStart;
  const work = beginLogin();
  loginStart = work;
  try {
    return await work;
  } finally {
    if (loginStart === work) loginStart = undefined;
  }
}

async function beginLogin(): Promise<CopilotLoginStart> {
  if (activeLogin) return describe(activeLogin);
  if ((await githubCopilotSubscriptionInfo(true)).signedIn) return { alreadySignedIn: true };

  const runtime = await runtimeForCopilot();
  const abort = new AbortController();
  const loginId = randomUUID();

  let settledAnnounce = false;
  let announce: (info: { authUrl?: string; userCode?: string; needsCode: boolean; instructions?: string }) => void = () => {};
  let failBeforeAnnounce: (error: Error) => void = () => {};
  const announced = new Promise<{ authUrl?: string; userCode?: string; needsCode: boolean; instructions?: string }>((resolve, reject) => {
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
      // GitHub Copilot asks for optional GitHub Enterprise domain; blank = github.com.
      if (request.type === 'text' && /enterprise|domain/i.test(request.message)) {
        return Promise.resolve('');
      }
      if (request.type === 'select') {
        const offered = request.options?.map((option) => option.id) ?? [];
        return Promise.resolve(offered[0] ?? 'github.com');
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
      if (event.type === 'device_code' && typeof event['userCode'] === 'string' && typeof event['verificationUri'] === 'string') {
        announce({
          authUrl: event['verificationUri'],
          userCode: event['userCode'],
          needsCode: false,
          instructions: 'Open GitHub and enter this verification code to connect Copilot.',
        });
        return;
      }
      if (event.type === 'auth_url' && typeof event['url'] === 'string') {
        const userCode = typeof event['userCode'] === 'string' ? event['userCode'] : undefined;
        announce({
          authUrl: event['url'],
          ...(userCode ? { userCode } : {}),
          needsCode: !userCode,
          instructions: userCode
            ? 'Open the link and enter this verification code to connect Copilot.'
            : 'Complete GitHub sign-in in your browser.',
        });
      }
    },
  };

  let completionError: Error | undefined;
  const completion = runtime
    .login(GITHUB_COPILOT_PI_PROVIDER, 'oauth', interaction, { agentName: 'agent_gitu' })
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
  let instructions: { authUrl?: string; userCode?: string; needsCode: boolean; instructions?: string };
  try {
    instructions = await announced;
  } catch (error) {
    clearTimeout(timeout);
    abort.abort();
    throw new Error(`GitHub Copilot sign-in could not start: ${(error as Error).message}`);
  }
  activeLogin = {
    loginId,
    ...instructions,
    submitCode: (code: string) => {
      if (pendingCodeResolver) pendingCodeResolver(code);
      else queuedCode = code;
    },
    getError: () => completionError,
    completion,
    abort,
    timeout,
  };
  return describe(activeLogin);
}

export async function submitGithubCopilotLoginCode(loginId: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error('Authorization code is required.');
  const pending = activeLogin;
  if (!pending || (loginId && pending.loginId !== loginId)) {
    const info = await githubCopilotSubscriptionInfo(true);
    if (info.signedIn) return true;
    throw new Error('GitHub Copilot sign-in session has expired. Start sign-in again.');
  }
  pending.submitCode?.(trimmed);
  const ok = await pending.completion;
  if (!ok) {
    const err = pending.getError?.();
    if (err) throw err;
  }
  return ok;
}

export async function waitForGithubCopilotLogin(loginId: string): Promise<boolean> {
  const pending = activeLogin;
  if (pending?.loginId === loginId) return pending.completion;
  return (await githubCopilotSubscriptionInfo(true)).signedIn;
}

export async function githubCopilotLogout(): Promise<void> {
  activeLogin?.abort.abort();
  const runtime = await runtimeForCopilot();
  await runtime.logout(GITHUB_COPILOT_PI_PROVIDER);
  invalidate();
}

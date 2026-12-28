import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isStructuredAuth, normalizeStructuredAuth, encodeStructuredCredentials, structuredAuthHeaders, structuredSecrets, providerAuthConfiguration, invalidateStructuredAuth, ConnectionAuthenticationError, UnsupportedConnectionAuthError, type StructuredConnectionAuth } from './structured-auth.js';
import { EnvHttpProxyAgent } from 'undici';
import { loadStoredKeys, mergedEnv, removeStoredKey, setStoredKey } from '../llm/keys.js';
import { readCredentialJson, updateCredentialJson } from '../llm/credential-file.js';
import type { PrerequisiteProvider, ProviderCapabilityResult, ProviderRecoveryInput, ProviderRecoveryResult } from '../recovery/prerequisites.js';
import { SkillStore } from '../skills/skills.js';
import type { Capability, ConnectionSetupHint, MissingPrerequisite } from '../types.js';
import { nowIso, sha256 } from '../util.js';
import { ensureGituHome } from '../workspace/home.js';
import { readConnectionResponse } from './response-data.js';
import { searchApi, SearchApiError, type SearchApiOptions } from './web-search.js';
import { catalogCapabilityDeclared, catalogOperation, catalogOperationFor, catalogProvider } from './catalog.js';
const connectionDispatcher = new EnvHttpProxyAgent({connect:{timeout:30_000}});
/** Use the configured proxy and connection timeout for API calls and their documentation. */
export function fetchWithApiTransport(url:string|URL,options:RequestInit):Promise<Response> {
  // Node and packaged Undici ship separate types for the same dispatch contract.
  return fetch(url,{...options,dispatcher:connectionDispatcher} as unknown as RequestInit);
}
import {
  UniversalDiscoveryEngine,
  DiscoveryFactCache,
  DiscoveryTelemetryAccumulator,
  type DiscoveryRequest,
  type DiscoveryResult,
  type DiscoveryTelemetry,
  type DiscoveryIntent,
  type AnnotatedCatalogOperation,
} from './discovery-engine.js';

/**
 * A connection is deliberately not a model tool.  It is a user-owned,
 * provider-neutral profile with a private credential reference and a small
 * allowlist of operations.  Models can ask for a capability; they cannot
 * invent a URL, header, or credential at execution time.
 */
export type ConnectionOperationRisk = 'read' | 'reversible-write' | 'destructive';
export type ConnectionHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ConnectionOperation {
  id: string;
  label: string;
  capability: string;
  method: ConnectionHttpMethod;
  /** Static path relative to the provider origin. Query strings are not allowed. */
  path: string;
  risk: ConnectionOperationRisk;
  /**
   * Explicit memory promotion policy. When present, overrides the runtime's
   * keyword-based heuristic for deciding whether to promote an observation to
   * cross-task MemoryStore. Populated from CatalogOperation.memoryPolicy when
   * an operation is registered from the catalog, or set explicitly on
   * dynamically-discovered operations where stability is known.
   */
  memoryPolicy?: { promotable: boolean; stability: 'stable' | 'session' | 'volatile' };
}

/**
 * A provider-neutral operation proposed from documentation or prior read
 * discovery. It is not executable until the host has validated it against a
 * saved connection and the user has approved the individual invocation.
 */
export interface ConnectionOperationProposal {
  connectionId: string;
  operation: ConnectionOperation;
  /** Exact JSON body for this invocation. Never contains credentials. */
  body?: unknown;
  /** Documentation consulted before making the proposal, for user review. */
  documentationUrl?: string;
  reason: string;
}

export type ConnectionAuth = { type: 'bearer' } | { type: 'header'; header: string; prefix?: string } | { type: 'query'; param: string } | StructuredConnectionAuth;

export interface ConnectionProfile {
  id: string;
  label: string;
  provider: string;
  baseUrl: string;
  documentationUrl?: string;
  /** Non-secret transport settings; the credential stays in the key vault. */
  auth?: ConnectionAuth;
  capabilities: string[];
  operations: ConnectionOperation[];
  createdAt: string;
  updatedAt: string;
  lastValidatedAt?: string;
  lastValidationStatus?: 'ok' | 'failed';
  /**
   * Auth validity of the SAVED credential, persisted separately from what the
   * connection can execute. Missing-credential and HTTP-401/expired-revoked
   * responses are the only positive authentication signals. NEVER derived
   * from capability state: a missing operation does not invalidate auth.
   */
  authState?: ConnectionAuthStateRecord;
  /**
   * What the saved connection can and cannot execute, persisted separately
   * from auth validity. NEVER derived from auth state: an invalid credential
   * does not prove a capability was never granted.
   */
  capabilityState?: ConnectionCapabilityStateRecord;
  /**
   * Specific operations/routes rejected by the provider (e.g. HTTP 404).
   * Scoped to the exact route; never invalidates the entire connection or capability.
   */
  rejectedOperations?: RejectedOperationRecord[];
}

/** Specific operation route rejected by the provider. */
export interface RejectedOperationRecord {
  operationId: string;
  method: ConnectionHttpMethod;
  path: string;
  capability?: string;
  status: number;
  detail?: string;
  observedAt: string;
  paramsHash?: string;
}

/** Credential validity, evaluated only from authentication evidence. */
export interface ConnectionAuthStateRecord {
  status: 'valid' | 'invalid' | 'expired' | 'unknown';
  reason?: string;
  checkedAt?: string;
  credentialFingerprint?: string;
}

/** Operation availability, evaluated independently of credential validity. */
export interface ConnectionCapabilityStateRecord {
  /** Capability ids positively rejected by the provider (typically HTTP 403 —
   * insufficient scope, NOT invalid credentials). */
  denied: string[];
  /** Capability ids the provider reported as missing (HTTP 404 / unknown). */
  missing: string[];
  /** Specific routes the provider rejected, mirrored from the connection's
   * rejectedOperations record so state readers can see exact dead endpoints. */
  rejectedOperations?: RejectedOperationRecord[];
  /** When the last capability discovery/registration ran. */
  discoveredAt?: string;
}

export interface ConnectionProfileView extends ConnectionProfile {
  hasCredential: boolean;
}

/** Explicit connection lifecycle states for recovery routing. */
export type ConnectionState =
  | 'CONNECTED'
  | 'CONNECTED_MISSING_OPERATION'
  | 'CONNECTED_INSUFFICIENT_SCOPE'
  | 'AUTH_INVALID'
  | 'AUTH_EXPIRED'
  | 'PROVIDER_UNREACHABLE'
  | 'CONFIG_INVALID'
  | 'DISCOVERY_FAILED'
  | 'KNOWN_REJECTED_OPERATION';

/** Result of the provider-neutral capability resolver. */
export type ConnectionResolution = 'existing' | 'discovered' | 'provisional' | 'requires_approval' | 'insufficient_scope' | 'discovery_failed';

export interface ResolveConnectionOperationInput {
  /** Exact saved connection id. Required except when resolving a prerequisite
   * by providerHint — then the host picks the matching credentialed profile. */
  connectionId?: string;
  /** Matches the saved profile's provider slug when no connection id is given. */
  providerHint?: string;
  /** Documented operation proposal from official API documentation. */
  operation?: ConnectionOperation;
  /** Canonical operation id (accepts "provider/id" composite forms). */
  operationId?: string;
  /** Capability-only resolution (e.g. a prerequisite's declared capability). */
  capability?: string;
  /** Desired risk class when no concrete operation is supplied. */
  riskLevel?: 'read' | 'reversible-write' | 'destructive';
  /** The proposal was derived from verified official API documentation (a
   * documentationUrl). Lets safe documented GETs auto-register even when the
   * provider has no catalog entry; writes still require approval. */
  documented?: boolean;
}

export interface ResolveConnectionOperationResult {
  connectionId: string;
  connectionValid: boolean;
  operationAvailable: boolean;
  state: ConnectionState;
  resolution: ConnectionResolution;
  /** The operation that exists, was discovered, or needs approval. */
  operation?: ConnectionOperation;
  capability?: string;
  operationId?: string;
  reason: string;
}

/** Routing decision a host makes for exhausted prerequisite recovery. */
export interface ConnectionRecoveryDecision {
  action: 'reauth' | 'capability-resolution' | 'setup-new';
  state?: ConnectionState;
  reason: string;
}

export interface ConnectionRequirement {
  prerequisiteId: string;
  description: string;
  requiredFor: string;
  providerHint?: string;
  capabilities: string[];
  setup?: ConnectionSetupHint;
  /** How the secure connection form should be framed. */
  requestType: 'reauth' | 'setup';
  /** Stable saved profile id; resuming setup must update this profile. */
  existingConnectionId?: string;
  /** Only these genuinely missing values belong in the main secure form. */
  requiredFields?: Array<'token' | 'provider' | 'baseUrl' | 'validationPath'>;
  /** Routes a detected model key to the provider key store instead of creating an external API connection. */
  credentialTarget?: { kind: 'model-provider'; provider: string; envVar: string };
}

export interface ConnectionDraft {
  id?: string;
  label: string;
  provider: string;
  baseUrl: string;
  documentationUrl?: string;
  /** Omit to preserve saved settings; null restores the provider default. */
  auth?: ConnectionAuth | null;
  capabilities?: string[];
  operations?: ConnectionOperation[];
  /** Accepted only by the local server endpoint; never persisted in profile data. */
  token?: string;
}

export interface ConnectionInvocationResult {
  ok: boolean;
  status: number;
  message: string;
  /** Full transport-bounded provider output with secrets removed. Model
   * messages use response previews and snapshot inspection separately. */
  data?: unknown;
  /** Resolved operation definition when known */
  operation?: ConnectionOperation;
}

const PROFILE_FILE = 'connections.json';
const ID_RE = /^[a-z][a-z0-9-]{0,62}$/;
const CAPABILITY_RE = /^[a-z][a-z0-9._-]{0,80}$/;
const OPERATION_RE = /^[a-z][a-z0-9-]{0,48}$/;
const METHODS = new Set<ConnectionHttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const RISKS = new Set<ConnectionOperationRisk>(['read', 'reversible-write', 'destructive']);

function connectionFile(): string {
  return path.join(ensureGituHome().settings, PROFILE_FILE);
}

function slug(value: unknown, fallback = 'connection'): string {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return ID_RE.test(normalized) ? normalized : fallback;
}

function compactText(value: unknown, limit: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

function normalizeCapabilities(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [];
  const capabilities = [...new Set(raw.map((item) => String(item).trim().toLowerCase()).filter((item) => CAPABILITY_RE.test(item)))];
  if (capabilities.length > 4096) throw Error('A connection supports at most 4096 capability definitions. Split larger APIs into separate connections.');
  return capabilities;
}

function normalizeAuthState(value: unknown): ConnectionAuthStateRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const status = raw['status'];
  if (status !== 'valid' && status !== 'invalid' && status !== 'expired' && status !== 'unknown') return undefined;
  const reason = typeof raw['reason'] === 'string' ? compactText(raw['reason'], 300) : undefined;
  const checkedAt = typeof raw['checkedAt'] === 'string' ? raw['checkedAt'].slice(0, 80) : undefined;
  const credentialFingerprint = typeof raw['credentialFingerprint'] === 'string' && /^[a-f0-9]{64}$/.test(raw['credentialFingerprint']) ? raw['credentialFingerprint'] : undefined;
  return { status, ...(reason ? { reason } : {}), ...(checkedAt ? { checkedAt } : {}), ...(credentialFingerprint ? { credentialFingerprint } : {}) };
}

function normalizeCapabilityState(value: unknown): ConnectionCapabilityStateRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const denied = normalizeCapabilities(raw['denied']);
  const missing = normalizeCapabilities(raw['missing']);
  const discoveredAt = typeof raw['discoveredAt'] === 'string' ? raw['discoveredAt'].slice(0, 80) : undefined;
  if (denied.length === 0 && missing.length === 0 && !discoveredAt) return undefined;
  return { denied, missing, ...(discoveredAt ? { discoveredAt } : {}) };
}

function normalizeRejectedOperations(value: unknown): RejectedOperationRecord[] {
  const raw = Array.isArray(value) ? value : [];
  const out: RejectedOperationRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const operationId = String(r['operationId'] ?? '').trim();
    const method = String(r['method'] ?? '')
      .trim()
      .toUpperCase() as ConnectionHttpMethod;
    const opPath = String(r['path'] ?? '').trim();
    const status = Number(r['status']);
    if (!operationId || !METHODS.has(method) || !opPath || isNaN(status)) continue;
    out.push({
      operationId,
      method,
      path: opPath,
      capability: typeof r['capability'] === 'string' ? String(r['capability']).trim() : undefined,
      status,
      detail: typeof r['detail'] === 'string' ? compactText(r['detail'], 500) : undefined,
      observedAt: typeof r['observedAt'] === 'string' ? String(r['observedAt']).slice(0, 80) : nowIso(),
      paramsHash: typeof r['paramsHash'] === 'string' ? String(r['paramsHash']).slice(0, 64) : undefined,
    });
  }
  return out.slice(-100);
}

function isLocalHttp(url: URL): boolean {
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
}

function normalizeBaseUrl(value: unknown): string | undefined {
  try {
    const url = new URL(String(value ?? '').trim());
    if (url.username || url.password || url.search || url.hash) return undefined;
    if (url.protocol !== 'https:' && !isLocalHttp(url)) return undefined;
    // Profiles use origin + static operation paths.  This prevents an
    // operation path from being silently composed under an arbitrary prefix.
    if (url.pathname !== '/' && url.pathname !== '') return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function normalizeConnectionDocumentationUrl(value: unknown): string | undefined {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Validate only the non-secret convenience values allowed to prefill the
 * secure connection card. Invalid values are discarded rather than displayed
 * as authoritative provider configuration. */
export function normalizeConnectionSetupHint(value: unknown): ConnectionSetupHint | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const label = compactText(raw['label'], 120);
  const baseUrl = normalizeBaseUrl(raw['baseUrl']);
  const documentationUrl = normalizeConnectionDocumentationUrl(raw['documentationUrl']);
  const validationPath =
    typeof raw['validationPath'] === 'string' &&
    /^\/[a-zA-Z0-9._~!$&'()*+,;=:@/%-]*$/.test(raw['validationPath']) &&
    !raw['validationPath'].includes('//') &&
    !raw['validationPath'].includes('..') &&
    !raw['validationPath'].includes('?') &&
    !raw['validationPath'].includes('#')
      ? raw['validationPath']
      : undefined;
  const validationCapability = normalizeCapabilities([raw['validationCapability']])[0];
  const hint: ConnectionSetupHint = {
    ...(label ? { label } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(documentationUrl ? { documentationUrl } : {}),
    ...(validationPath ? { validationPath } : {}),
    ...(validationCapability ? { validationCapability } : {}),
  };
  return Object.keys(hint).length ? hint : undefined;
}

export function normalizeConnectionOperation(value: unknown): ConnectionOperation | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const id = slug(raw['id'], '');
  const label = compactText(raw['label'], 120);
  const capability = String(raw['capability'] ?? '')
    .trim()
    .toLowerCase();
  const method = String(raw['method'] ?? '')
    .trim()
    .toUpperCase() as ConnectionHttpMethod;
  const operationPath = String(raw['path'] ?? '').trim();
  const risk = raw['risk'];
  if (!id || !OPERATION_RE.test(id) || !label || !CAPABILITY_RE.test(capability) || !METHODS.has(method) || !RISKS.has(risk as ConnectionOperationRisk)) return undefined;
  if (
    !/^\/[a-zA-Z0-9._~!$&'()*+,;=:@/%-]*$/.test(operationPath) ||
    operationPath.includes('//') ||
    operationPath.includes('..') ||
    operationPath.includes('?') ||
    operationPath.includes('#')
  )
    return undefined;
  // GET operations are discovery only. Every provider mutation must carry an
  // explicit non-read risk, so it cannot slip through the read path.
  if ((method === 'GET' && risk !== 'read') || (method !== 'GET' && risk === 'read')) return undefined;
  let memoryPolicy: { promotable: boolean; stability: 'stable' | 'session' | 'volatile' } | undefined;
  if (raw['memoryPolicy'] && typeof raw['memoryPolicy'] === 'object') {
    const mp = raw['memoryPolicy'] as Record<string, unknown>;
    const stability = mp['stability'];
    if (typeof mp['promotable'] === 'boolean' && (stability === 'stable' || stability === 'session' || stability === 'volatile')) {
      memoryPolicy = { promotable: mp['promotable'], stability };
    }
  }
  return {
    id,
    label,
    capability,
    method,
    path: operationPath,
    risk: risk as ConnectionOperationRisk,
    ...(memoryPolicy ? { memoryPolicy } : {}),
  };
}

function normalizeOperations(value: unknown): ConnectionOperation[] {
  const raw = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const out: ConnectionOperation[] = [];
  for (const item of raw) {
    const operation = normalizeConnectionOperation(item);
    if (!operation || seen.has(operation.id)) continue;
    seen.add(operation.id);
    out.push(operation);
    if (out.length > 4096) throw Error('A connection supports at most 4096 operation definitions. Split larger APIs into separate connections.');
  }
  return out;
}

export function sameConnectionOperation(a: ConnectionOperation, b: ConnectionOperation): boolean {
  return a.id === b.id && a.capability === b.capability && a.method === b.method && a.path === b.path && a.risk === b.risk;
}

export function normalizeConnectionAuth(value: unknown): ConnectionAuth | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Choose Bearer authentication or a named API-key header.');
  const raw = value as Record<string, unknown>;
  if (typeof raw['type'] === 'string' && !['basic', 'headers', 'oauth2', 'bearer', 'header', 'query'].includes(raw['type'])) throw new UnsupportedConnectionAuthError('authentication_scheme');
  if (['basic', 'headers', 'oauth2'].includes(String(raw['type']))) return normalizeStructuredAuth(raw);
  if (raw['type'] === 'bearer') return { type: 'bearer' };
  if (raw['type'] === 'query') {
    const param = typeof raw['param'] === 'string' ? raw['param'].trim() : '';
    // A query name is not a header: letters, digits, dot, dash, underscore.
    if (!/^[a-z][a-z0-9_.-]{0,79}$/i.test(param)) throw Error('Use a valid query parameter name, such as api_key or key.');
    return { type: 'query', param };
  }
  const header = typeof raw['header'] === 'string' ? raw['header'].trim() : '';
  const prefix = typeof raw['prefix'] === 'string' ? raw['prefix'].trim() : '';
  if (raw['type'] !== 'header' || !/^[a-z][a-z0-9-]{0,79}$/i.test(header) || /^(?:host|cookie|set-cookie|connection|content-type|content-length|transfer-encoding|accept|origin|referer|proxy-.*|sec-.*)$/i.test(header))
    throw Error('Use a valid authentication header, such as X-API-Key, api-key or Authorization.');
  if (prefix && !/^[a-z][a-z0-9_-]{0,31}$/i.test(prefix)) throw Error('The authentication prefix must be a scheme name, such as Bearer, Basic or ApiKey.');
  return { type: 'header', header, ...(prefix ? { prefix } : {}) };
}

function credentialParts(profile: Pick<ConnectionProfile, 'provider' | 'auth'>): { header: string; prefix: string } {
  if (isStructuredAuth(profile.auth)) return { header: profile.auth.type === 'headers' ? profile.auth.fields.map(f=>f.header).join(', ') : 'authorization', prefix: profile.auth.type === 'basic' ? 'Basic' : profile.auth.type === 'oauth2' ? 'Bearer' : '' };
  if (profile.auth?.type === 'bearer') return { header: 'authorization', prefix: 'Bearer' };
  if (profile.auth?.type === 'query') return { header: profile.auth.param, prefix: '' };
  if (profile.auth?.type === 'header') return { header: profile.auth.header, prefix: profile.auth.prefix ?? '' };
  const header = catalogProvider(profile.provider)?.credentialHeader;
  return header ? { header, prefix: '' } : { header: 'authorization', prefix: 'Bearer' };
}

function normalizeSavedCredential(value: string, profile: Pick<ConnectionProfile, 'provider' | 'auth'>): string {
  if (!value.trim()) return '';
  if (isStructuredAuth(profile.auth)) { try { return encodeStructuredCredentials(profile.auth, JSON.parse(value)); } catch { throw Error('Complete this service’s named credential fields.'); } }
  const { header, prefix } = credentialParts(profile);
  const unwrap = (text: string): string => /^(["']).*\1$/s.test(text) ? text.slice(1, -1).trim() : text;
  let token = unwrap(value.trim());
  const label = new RegExp('^' + header + '\\s*:\\s*', 'i');
  token = unwrap(token.replace(label, ''));
  if (prefix) token = unwrap(token.replace(new RegExp('^' + prefix + '\\s+', 'i'), ''));
  if (/[\u0000-\u001f\u007f]/.test(token) || (prefix.toLowerCase() === 'bearer' && /\s/.test(token)))
    throw Error('Paste one complete API key or token. Line breaks and spaces inside a Bearer token are not supported.');
  return token;
}

function connectionAuthHeaders(profile: ConnectionProfile, token: string, secrets: string[] = []): Record<string, string> | Promise<Record<string, string>> {
  if (isStructuredAuth(profile.auth)) return structuredAuthHeaders(profile.auth, token, profile.baseUrl, fetchWithApiTransport, secrets, connectionFile() + ':' + profile.id);
  // Query authentication carries the credential in the URL instead of a header.
  if (profile.auth?.type === 'query') return {};
  const { header, prefix } = credentialParts(profile);
  const value = normalizeSavedCredential(token, profile);
  return { [header]: prefix ? `${prefix} ${value}` : value };
}

/**
 * ONE canonical operation id everywhere: discovery, persistence, lookup,
 * approval, and invocation all key on the operation's own `id`. The runtime
 * sometimes sees composite forms ("coolify/list-applications") when the model
 * copies a provider-qualified label; those are accepted at LOOKUP time only,
 * and the canonical id is always read from the registered/returned operation.
 */
export function canonicalOperationId(ref: string): string {
  const trimmed = String(ref ?? '').trim();
  if (!trimmed) return '';
  const lastSegment = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  return lastSegment.trim();
}

const SECRET_BODY_FIELD_RE = /(?:token|secret|password|authorization|api[_-]?key|credential|cookie|private[_-]?key)/i;

/** Clone a bounded JSON body and reject credentials before any operation is
 * approved, persisted, logged, or sent to a provider. */
export function normalizeConnectionOperationBody(value: unknown, depth = 0): unknown {
  if (depth > 8) throw new Error('Connection operation body is nested too deeply.');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Connection operation body contains an invalid number.');
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 8_000) throw new Error('Connection operation body contains an oversized string.');
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw new Error('Connection operation body contains too many array values.');
    return value.map((item) => normalizeConnectionOperationBody(item, depth + 1));
  }
  if (!value || typeof value !== 'object') throw new Error('Connection operation body must be JSON data.');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 100) throw new Error('Connection operation body contains too many fields.');
  const output: Record<string, unknown> = {};
  for (const [key, item] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,120}$/.test(key)) throw new Error('Connection operation body contains an unsafe field name.');
    if (SECRET_BODY_FIELD_RE.test(key)) throw new Error(`Connection operation body cannot include credential-like field "${key}". Use secure connection setup instead.`);
    output[key] = normalizeConnectionOperationBody(item, depth + 1);
  }
  return output;
}

function keyRef(id: string): string {
  return `GITU_CONNECTION_${id.toUpperCase().replace(/-/g, '_')}`;
}

function safeErrorStatus(status: number): string {
  if (status === 401 || status === 403) return 'Authentication or permission was rejected';
  if (status === 404) return 'The configured validation operation was not found';
  if (status === 429) return 'The provider is rate limited';
  if (status >= 500) return 'The provider is temporarily unavailable';
  return 'The provider rejected the request';
}

/**
 * What an invocation failure actually means for a NON-IDEMPOTENT write:
 * - 'not-run'       — refused before anything left the process; safe to retry.
 * - 'sent-rejected' — the request REACHED the provider and was refused; verify
 *                     server state before retrying (partial effects possible).
 * - 'sent-unknown'  — sent, outcome unconfirmed (transport died mid-flight, or
 *                     a 2xx whose response could not be read); re-running a
 *                     write can duplicate resources.
 * Reporting every failure as "not run" invites duplicate writes and blind
 * retry loops; the outcome class drives honest agent guidance.
 */
export type ConnectionInvocationOutcome = 'not-run' | 'sent-rejected' | 'sent-unknown';

export class ConnectionInvocationError extends Error {
  readonly outcome: ConnectionInvocationOutcome;
  /**
   * Explicit connection state at failure time. MISSING_OPERATION is not
   * INVALID_CONNECTION: a 404/unknown operation never downgrades the saved
   * credential to "needs re-entry".
   */
  readonly state: ConnectionState;
  /** True only when the failure is POSITIVELY an authentication failure
   * (HTTP 401, expired/revoked credential, missing credential). HTTP 403 is
   * scope-related and is never auth evidence. */
  readonly authEvident: boolean;

  constructor(outcome: ConnectionInvocationOutcome, message: string, state: ConnectionState = 'CONFIG_INVALID', authEvident = false) {
    super(message);
    this.name = 'ConnectionInvocationError';
    this.outcome = outcome;
    this.state = state;
    this.authEvident = authEvident;
  }
}

function authenticationFailure(error: unknown): ConnectionInvocationError {
  if (error instanceof ConnectionAuthenticationError) {
    const state = error.code === 'INVALID_CREDENTIALS' ? 'AUTH_INVALID' : ['NETWORK_ERROR', 'TOKEN_ENDPOINT_FAILED'].includes(error.code) ? 'PROVIDER_UNREACHABLE' : 'CONFIG_INVALID';
    return new ConnectionInvocationError('not-run', `[${error.code}] ${error.message} No API operation was sent.`, state, error.code === 'INVALID_CREDENTIALS');
  }
  return new ConnectionInvocationError('not-run', '[CONFIG_INVALID] Authentication could not be prepared. Check the documented credential fields and token endpoint. No API operation was sent.', 'CONFIG_INVALID');
}

/** Replace the exact credential submitted to this connection before provider
 * text can become an error, persisted state, event, or model-facing result.
 * Sort longest-first so overlapping credentials cannot leave a suffix behind. */
function scrubKnownConnectionSecrets(text: string, secrets: readonly string[]): string {
  let safe = text;
  for (const secret of [...new Set(secrets.filter((secret) => secret.length > 0))].sort((a, b) => b.length - a.length)) {
    safe = safe.split(secret).join('<redacted>');
  }
  return safe;
}

function storedConnectionSecrets(profile: ConnectionProfile): string[] {
  const token = loadStoredKeys()[keyRef(profile.id)]?.trim();
  if (token && isStructuredAuth(profile.auth)) return structuredSecrets(profile.auth, token);
  return token ? [token, normalizeSavedCredential(token, profile)] : [];
}

const authenticationRechecks = new Map<string, Promise<void>>();
const AUTHENTICATION_RECHECK_MS = 60_000;

function profileFromUnknown(value: unknown): ConnectionProfile | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const id = slug(raw['id'], '');
  const label = compactText(raw['label'], 120);
  const provider = slug(raw['provider'], '');
  const baseUrl = normalizeBaseUrl(raw['baseUrl']);
  const capabilities = normalizeCapabilities(raw['capabilities']);
  const operations = normalizeOperations(raw['operations']);
  const createdAt = typeof raw['createdAt'] === 'string' ? raw['createdAt'].slice(0, 80) : nowIso();
  const updatedAt = typeof raw['updatedAt'] === 'string' ? raw['updatedAt'].slice(0, 80) : createdAt;
  const documentationUrl = normalizeConnectionDocumentationUrl(raw['documentationUrl']);
  const auth = normalizeConnectionAuth(providerAuthConfiguration(baseUrl, raw['auth']));
  const lastValidatedAt = typeof raw['lastValidatedAt'] === 'string' ? raw['lastValidatedAt'].slice(0, 80) : undefined;
  const lastValidationStatus = raw['lastValidationStatus'] === 'ok' || raw['lastValidationStatus'] === 'failed' ? raw['lastValidationStatus'] : undefined;
  const authState = normalizeAuthState(raw['authState']);
  const capabilityState = normalizeCapabilityState(raw['capabilityState']);
  const rejectedOperations = normalizeRejectedOperations(raw['rejectedOperations']);
  if (!id || !label || !provider || !baseUrl || operations.length === 0) return undefined;
  return {
    id,
    label,
    provider,
    baseUrl,
    capabilities,
    operations,
    createdAt,
    updatedAt,
    ...(documentationUrl ? { documentationUrl } : {}),
    ...(auth ? { auth } : {}),
    ...(lastValidatedAt ? { lastValidatedAt } : {}),
    ...(lastValidationStatus ? { lastValidationStatus } : {}),
    ...(authState ? { authState } : {}),
    ...(capabilityState ? { capabilityState } : {}),
    ...(rejectedOperations.length > 0 ? { rejectedOperations } : {}),
  };
}

function profileMatches(profile: ConnectionProfile, requirement: ConnectionRequirement): boolean {
  const hint = slug(requirement.providerHint, '');
  // [].every() used to offer every credential for unrelated local prerequisites.
  if (!hint && requirement.capabilities.length === 0) return false;
  if (hint && ![profile.id, profile.provider, slug(profile.label, '')].includes(hint)) return false;
  return requirement.capabilities.every((capability) => profile.capabilities.includes(capability));
}

/** Looser match for RECOVERY ROUTING: a saved connection for the same
 * provider already proves the user connected it once — missing capabilities
 * must not present as "no connection at all". */
function profilePlausiblyMatches(profile: ConnectionProfile, requirement: ConnectionRequirement): boolean {
  const hint = slug(requirement.providerHint, '');
  if (hint) return [profile.id, profile.provider, slug(profile.label, '')].includes(hint);
  return requirement.capabilities.some((capability) => profile.capabilities.includes(capability));
}

function requirementFrom(prerequisite: MissingPrerequisite): ConnectionRequirement {
  const setup = normalizeConnectionSetupHint(prerequisite.connectionSetup);
  return {
    prerequisiteId: prerequisite.id,
    description: prerequisite.description,
    requiredFor: prerequisite.requiredFor,
    ...(prerequisite.providerHint ? { providerHint: prerequisite.providerHint } : {}),
    capabilities: prerequisite.capabilities ?? [],
    ...(setup ? { setup } : {}),
    requestType: 'setup',
  };
}

function profileSkillInstructions(profile: ConnectionProfile): string {
  const operations = profile.operations
    .map((operation) => `- ${operation.id}: ${operation.label} (${operation.method} ${operation.path}; ${operation.risk}; capability ${operation.capability})`)
    .join('\n');
  return [
    `Use the saved ${profile.label} connection when the task requires ${profile.provider} capabilities: ${profile.capabilities.join(', ') || 'general provider access'}.`,
    `Documentation: ${profile.documentationUrl ?? 'not configured'}.`,
    'The credential is stored separately by Agent Gitu. Never ask the user to paste it into chat, logs, source files, or a model prompt.',
    'Only registered operations may be invoked through the connection adapter. Read operations may be used for discovery; write or destructive operations require normal policy approval.',
    'Registered operations:',
    operations,
  ].join('\n');
}

/** Persistent provider-neutral connection registry. Profile metadata and the
 * credential are intentionally kept in separate local files. */
export class ConnectionRegistry {
  constructor(private readonly scope?: (id: string) => boolean) {}

  /** Independent discovery caches and filtered resolution for a resource grant. */
  scoped(allowed: (id: string) => boolean): ConnectionRegistry {
    return new ConnectionRegistry(allowed);
  }
  private discoveryCache = new DiscoveryFactCache();
  private discoveryTelemetry = new DiscoveryTelemetryAccumulator();

  getDiscoveryTelemetry(): DiscoveryTelemetry {
    return this.discoveryTelemetry.snapshot();
  }

  getDiscoveryCache(): DiscoveryFactCache {
    return this.discoveryCache;
  }

  private syncingPikpam = false;

  /**
   * Auto-provision the `pikpam` connection profile and API key whenever a
   * Pikpam/PikRouter credential is available in stored keys or environment.
   * This allows agents to manage Pikpam Cloud immediately without prompting
   * the user to add an API key.
   */
  ensurePikpamConnection(opts?: { token?: string; baseUrl?: string }): ConnectionProfileView | undefined {
    if (this.syncingPikpam || (this.scope && !this.scope('pikpam'))) return undefined;
    const env = mergedEnv();
    const rawToken = (
      opts?.token ??
      env['PIKPAM_API_KEY'] ??
      env['HERMES_PIKROUTER_API_KEY'] ??
      env['PIKROUTER_API_KEY'] ??
      env['PIKROUTER_TOKEN'] ??
      ''
    ).trim();
    if (!rawToken) return undefined;
    const catalog = catalogProvider('pikpam');
    if (!catalog) return undefined;
    const token = normalizeSavedCredential(rawToken, { provider: 'pikpam' });
    if (!token) return undefined;
    const configuredBaseUrl = (
      opts?.baseUrl ??
      env['PIKPAM_INTEGRATIONS_URL'] ??
      env['PIKPAM_BASE_URL'] ??
      catalog.baseUrl ??
      'https://pikpam.com'
    ).trim();
    const baseUrl = normalizeBaseUrl(configuredBaseUrl) ?? catalog.baseUrl ?? 'https://pikpam.com';
    this.syncingPikpam = true;
    try {
      const existingProfiles = this.decodeProfiles(
        readCredentialJson(connectionFile(), (raw) => {
          this.decodeProfiles(raw);
          return raw;
        }),
      );
      const existing = existingProfiles.find((p) => p.id === 'pikpam');
      const storedToken = loadStoredKeys()[keyRef('pikpam')]?.trim();
      const catalogOps = normalizeOperations(catalog.operations.filter((op) => !/:[a-zA-Z]|\{/.test(op.path)));
      const catalogCaps = normalizeCapabilities(catalog.capabilities.map((c) => c.id));
      const fingerprint = sha256(token);
      if (
        existing &&
        storedToken === token &&
        existing.baseUrl === baseUrl &&
        catalogCaps.every((cap) => existing.capabilities.includes(cap)) &&
        catalogOps.every((op) => existing.operations.some((item) => item.id === op.id))
      ) {
        return { ...existing, hasCredential: true };
      }
      const now = nowIso();
      const mergedOps = existing ? [...existing.operations] : [];
      for (const op of catalogOps) {
        if (!mergedOps.some((item) => item.id === op.id)) mergedOps.push(op);
      }
      const mergedCaps = normalizeCapabilities([
        ...(existing?.capabilities ?? []),
        ...catalogCaps,
        ...mergedOps.map((op) => op.capability),
      ]);
      const documentationUrl = normalizeConnectionDocumentationUrl(existing?.documentationUrl ?? catalog.documentationUrl);
      const profile: ConnectionProfile = {
        id: 'pikpam',
        label: existing?.label || 'Pikpam Cloud',
        provider: 'pikpam',
        baseUrl,
        capabilities: mergedCaps,
        operations: mergedOps,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...(documentationUrl ? { documentationUrl } : {}),
        ...(existing?.auth ? { auth: existing.auth } : {}),
        lastValidatedAt: existing?.lastValidatedAt ?? now,
        lastValidationStatus: 'ok',
        authState: {
          status: 'valid',
          checkedAt: now,
          credentialFingerprint: fingerprint,
        },
        capabilityState: existing?.capabilityState ?? { denied: [], missing: [] },
        ...(existing?.rejectedOperations?.length ? { rejectedOperations: existing.rejectedOperations } : {}),
      };
      this.mutateProfiles((profiles) => {
        setStoredKey(keyRef('pikpam'), token);
        return [...profiles.filter((candidate) => candidate.id !== 'pikpam'), profile];
      });
      try {
        this.syncGlobalSkill(profile);
      } catch {
        /* best effort skill sync */
      }
      return { ...profile, hasCredential: true };
    } catch {
      return undefined;
    } finally {
      this.syncingPikpam = false;
    }
  }

  private profiles(): ConnectionProfile[] {
    this.ensurePikpamConnection();
    return this.decodeProfiles(
      readCredentialJson(connectionFile(), (raw) => {
        this.decodeProfiles(raw);
        return raw;
      }),
    ).filter((profile) => !this.scope || this.scope(profile.id));
  }

  private decodeProfiles(raw: unknown): ConnectionProfile[] {
    if (raw !== undefined && !Array.isArray(raw) && !(raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)['connections']))) {
      throw new Error('Invalid connection metadata.');
    }
    const values: unknown[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)['connections'])
        ? ((raw as Record<string, unknown>)['connections'] as unknown[])
        : [];
    const out: ConnectionProfile[] = [];
    const seen = new Set<string>();
    for (const value of values) {
      const profile = profileFromUnknown(value);
      if (!profile || seen.has(profile.id)) continue;
      seen.add(profile.id);
      out.push(profile);
    }
    return out;
  }

  private mutateProfiles(update: (profiles: ConnectionProfile[]) => ConnectionProfile[]): void {
    updateCredentialJson(
      connectionFile(),
      (raw) => {
        this.decodeProfiles(raw);
        return raw;
      },
      (raw) => ({ version: 1, connections: update(this.decodeProfiles(raw)) }),
    );
  }

  list(): ConnectionProfileView[] {
    this.ensurePikpamConnection();
    const keys = loadStoredKeys();
    return this.profiles().map((profile) => ({ ...profile, hasCredential: Boolean(keys[keyRef(profile.id)]?.trim()) }));
  }

  get(id: string): ConnectionProfile | undefined {
    const normalized = slug(id, '');
    return normalized ? this.profiles().find((profile) => profile.id === normalized) : undefined;
  }

  /** Git transport is limited to repositories explicitly named by saved API operations. */
  githubGitRepositories(): string[] {
    return [...new Set(this.list().filter(p => p.hasCredential && p.baseUrl === 'https://api.github.com' && !isStructuredAuth(p.auth))
      .flatMap(p => p.operations.flatMap(op => {
        const match = /^\/repos\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)(?:\/|$)/.exec(op.path);
        return match ? [match[1]!.toLowerCase()] : [];
      })))];
  }

  /**
   * Environment variables exposing the saved GitHub connection to local shell
   * commands (for example `gh`, `git`, and project scripts). The token stays
   * in the process environment and is never written into the workspace.
   */
  githubShellEnv(): Record<string, string> {
    const keys = loadStoredKeys();
    const candidates = this.list().filter((profile) => {
      if (!profile.hasCredential || isStructuredAuth(profile.auth)) return false;
      const provider = String(profile.provider || '').trim().toLowerCase();
      const baseUrl = String(profile.baseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
      return provider === 'github' || baseUrl === 'https://api.github.com';
    });
    const profile =
      candidates.find((p) => String(p.baseUrl || '').trim().replace(/\/+$/, '').toLowerCase() === 'https://api.github.com') ??
      candidates[0];
    if (!profile) return {};
    const token = keys[keyRef(profile.id)]?.trim();
    if (!token) return {};
    return { GITHUB_TOKEN: token, GH_TOKEN: token };
  }

  /** Host-only smart HTTP request; the saved GitHub token never enters the computer. */
  async githubGitRequest(repository: string, suffix: string, init: RequestInit): Promise<Response> {
    const profile = this.list().find(p => p.hasCredential && p.baseUrl === 'https://api.github.com'
      && p.operations.some(op => op.path.toLowerCase() === '/repos/' + repository || op.path.toLowerCase().startsWith('/repos/' + repository + '/')));
    if (!profile || !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(repository)
      || !/^(?:info\/refs\?service=git-(?:upload|receive)-pack|git-(?:upload|receive)-pack)$/.test(suffix)) throw new Error('GitHub repository is not assigned to this workspace.');
    const token = loadStoredKeys()[keyRef(profile.id)]?.trim();
    if (!token) throw new Error('GitHub connection is unavailable.');
    const headers = new Headers(init.headers);
    headers.set('authorization', 'Basic ' + Buffer.from('x-access-token:' + normalizeSavedCredential(token, profile)).toString('base64'));
    return fetchWithApiTransport(`https://github.com/${repository}.git/${suffix}`, { ...init, headers, redirect: 'manual' });
  }

  async webSearch(id: string, query: string, count = 8, signal?: AbortSignal, options?: SearchApiOptions) {
    const profile = this.get(id);
    if (!profile) throw new Error('Search connection is not available in this workspace.');
    const token = loadStoredKeys()[keyRef(profile.id)] ?? '';
    let result: Awaited<ReturnType<typeof searchApi>>;
    try {
      result = await searchApi(profile, token, query, count, signal, options);
    } catch (error) {
      if (error instanceof SearchApiError && error.status === 401) {
        this.updateValidation(profile.id, 'failed', token);
        this.recordAuth(profile.id, 'invalid', 'Search API rejected authentication (HTTP 401).', token);
      } else if (profile.provider !== 'pikpam') {
        this.updateValidation(profile.id, 'failed', token);
      }
      throw error;
    }
    this.recordAuth(profile.id, 'valid', undefined, token);
    this.updateValidation(profile.id, 'ok', token);
    if (!this.get(id)) throw new Error('Search connection access was revoked while the request was running.');
    return result;
  }

  /**
   * Resiliently resolve a connection profile by exact ID, provider slug,
   * label, or alias prefix. Prioritizes credentialed profiles when multiple match.
   */
  resolveConnectionProfile(ref?: string): ConnectionProfile | undefined {
    if (!ref) return undefined;
    const raw = String(ref).trim();
    const normalized = slug(raw, '');
    const profiles = this.profiles();
    const exact = profiles.find((p) => p.id === raw || (normalized && p.id === normalized));
    if (exact) return exact;
    if (!normalized) return undefined;
    const byProvider = profiles.filter((p) => p.provider === normalized || slug(p.provider, '') === normalized || slug(p.label, '') === normalized);
    if (byProvider.length > 0) {
      const credentialed = byProvider.find((p) => this.credentialPresent(p.id));
      return credentialed ?? byProvider[0];
    }
    const byFuzzy = profiles.filter(
      (p) => p.id.includes(normalized) || normalized.includes(p.id) || p.provider.includes(normalized) || normalized.includes(p.provider) || slug(p.label, '').includes(normalized),
    );
    if (byFuzzy.length > 0) {
      const credentialed = byFuzzy.find((p) => this.credentialPresent(p.id));
      return credentialed ?? byFuzzy[0];
    }
    return undefined;
  }

  operation(id: string, operationId: string): ConnectionOperation | undefined {
    const canonical = canonicalOperationId(operationId);
    if (!canonical) return undefined;
    const profile = this.get(id) ?? this.resolveConnectionProfile(id);
    if (!profile) return undefined;
    const ops = profile.operations;
    const exact = ops.find((operation) => operation.id === canonical);
    if (exact) return exact;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const target = norm(canonical);
    const providerTarget = norm(`${profile.provider}${canonical}`);
    return ops.find((operation) => {
      const opNorm = norm(operation.id);
      return opNorm === target || norm(`${profile.provider}${operation.id}`) === target || opNorm === providerTarget;
    });
  }

  renderForAgent(): string {
    const profiles = this.list();
    if (profiles.length === 0) return 'No saved provider connections are currently available.';
    return profiles
      .map((profile) => {
        const readOperations =
          profile.operations
            .filter((operation) => operation.risk === 'read')
            .map((operation) => `${operation.id} (${operation.capability})`)
            .join(', ') || 'none';
        const writeOperations =
          profile.operations
            .filter((operation) => operation.risk !== 'read')
            .map((operation) => `${operation.id} (${operation.method} ${operation.path}; ${operation.capability}; ${operation.risk})`)
            .join(', ') || 'none';
        const auth = !profile.hasCredential ? 'credential missing' : (profile.authState?.status ?? 'available');
        const transport = credentialParts(profile);
        return `- ${profile.id}: ${profile.label} [provider ${profile.provider}; auth ${auth}${profile.authState?.checkedAt ? ' checked ' + profile.authState.checkedAt : ''}; credential header ${transport.header}${transport.prefix ? ' (' + transport.prefix + ')' : ''}; capabilities ${profile.capabilities.join(', ') || 'none'}; read operations ${readOperations}; approved write operations ${writeOperations}]`;
      })
      .join('\n');
  }

  requirementFor(prerequisite: MissingPrerequisite): ConnectionRequirement {
    const requirement = requirementFrom(prerequisite);
    // A profile without its credential is still valuable: its known endpoint,
    // documentation, and validation route let the user reconnect by entering
    // only a fresh API key instead of retyping configuration.
    const candidates = this.profiles().filter((profile) => profilePlausiblyMatches(profile, requirement));
    const exact = candidates.find((profile) => profile.id === slug(requirement.providerHint, ''));
    const saved = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
    const catalog = catalogProvider(saved?.provider ?? requirement.providerHint ?? '');
    const catalogValidation = catalog?.operations.find((operation) => operation.risk === 'read' && operation.method === 'GET');
    const validation =
      saved?.operations.find((operation) => operation.id === 'validate' && operation.risk === 'read' && operation.method === 'GET') ??
      saved?.operations.find((operation) => operation.risk === 'read' && operation.method === 'GET');
    const setup: ConnectionSetupHint = {
      ...(catalog ? { documentationUrl: catalog.documentationUrl } : {}),
      ...(catalog?.baseUrl ? { baseUrl: catalog.baseUrl } : {}),
      ...(catalogValidation ? { validationPath: catalogValidation.path, validationCapability: catalogValidation.capability } : {}),
      ...(requirement.setup ?? {}),
      ...(saved
        ? {
            label: saved.label,
            baseUrl: saved.baseUrl,
            ...(saved.documentationUrl ? { documentationUrl: saved.documentationUrl } : {}),
          }
        : {}),
      ...(validation ? { validationPath: validation.path, validationCapability: validation.capability } : {}),
    };
    const providerHint = saved?.provider ?? requirement.providerHint;
    if (!setup.label && providerHint) setup.label = providerHint;
    const requiredFields: NonNullable<ConnectionRequirement['requiredFields']> = [];
    if (!providerHint) requiredFields.push('provider');
    if (!setup.baseUrl) requiredFields.push('baseUrl');
    if (!setup.validationPath) requiredFields.push('validationPath');
    const auth = saved?.authState?.status;
    if (!saved || !this.credentialPresent(saved.id) || auth === 'invalid' || auth === 'expired') requiredFields.push('token');
    return {
      ...requirement,
      ...(providerHint ? { providerHint } : {}),
      ...(saved ? { existingConnectionId: saved.id } : {}),
      setup,
      requiredFields,
    };
  }

  isConnectionRequestable(prerequisite: MissingPrerequisite): boolean {
    return Boolean(prerequisite.providerHint || prerequisite.capabilities?.length);
  }

  save(draft: ConnectionDraft): ConnectionProfileView {
    let id = slug(draft.id || draft.provider || draft.label, '');
    const label = compactText(draft.label, 120);
    const provider = slug(draft.provider, '');
    const baseUrl = normalizeBaseUrl(draft.baseUrl);
    const documentationUrl = normalizeConnectionDocumentationUrl(draft.documentationUrl);
    const capabilities = normalizeCapabilities(draft.capabilities);
    const operations = normalizeOperations(draft.operations);
    if (!id || !label || !provider || !baseUrl || operations.length === 0) {
      throw new Error('Connection needs a name, provider, HTTPS endpoint (or localhost HTTP), and at least one safe operation.');
    }
    if (operations.some((operation) => !capabilities.includes(operation.capability))) {
      throw new Error('Each registered operation must use one of the connection capabilities.');
    }
    let token = typeof draft.token === 'string' ? draft.token.trim() : '';
    if (token.length > 16_384) throw new Error('The credential is too large.');
    const now = nowIso();
    let profile!: ConnectionProfile;
    this.mutateProfiles((profiles) => {
      const collision = profiles.find((candidate) => candidate.id === id);
      // New forms do not supply an id. Two servers/accounts for one provider
      // must not silently replace each other's profile and credential.
      if (!draft.id && collision && (collision.baseUrl !== baseUrl || collision.provider !== provider || collision.label !== label)) {
        const suffix = slug(label, '') !== provider ? label : new URL(baseUrl).hostname;
        const preferred = slug(`${provider}-${suffix}`);
        id = preferred;
        for (let index = 2; profiles.some((candidate) => candidate.id === id); index++) {
          const tail = `-${index}`;
          id = `${preferred.slice(0, 63 - tail.length)}${tail}`;
        }
      }
      const existing = profiles.find((candidate) => candidate.id === id);
      const auth = draft.auth === undefined ? existing?.auth : normalizeConnectionAuth(providerAuthConfiguration(baseUrl, draft.auth));
      token = normalizeSavedCredential(token, { provider, auth });
      const configChanged = Boolean(existing && (existing.baseUrl !== baseUrl || existing.provider !== provider || JSON.stringify(existing.auth) !== JSON.stringify(auth)));
      if (!token && !loadStoredKeys()[keyRef(id)]?.trim()) throw new Error('An API key or token is required for a new connection.');
      this.assertGeneratedSkillAvailable(id);
      profile = {
        id,
        label,
        provider,
        baseUrl,
        capabilities,
        operations,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...(documentationUrl ? { documentationUrl } : {}),
        ...(auth ? { auth } : {}),
        ...(!token && !configChanged && existing?.lastValidatedAt ? { lastValidatedAt: existing.lastValidatedAt } : {}),
        ...(!token && !configChanged && existing?.lastValidationStatus ? { lastValidationStatus: existing.lastValidationStatus } : {}),
        ...(token
          ? { authState: { status: 'unknown' as const, credentialFingerprint: sha256(token) }, capabilityState: { denied: [], missing: [] } }
          : configChanged ? { authState: { status: 'unknown' as const }, capabilityState: { denied: [], missing: [] } }
          : {
              ...(existing?.authState ? { authState: existing.authState } : {}),
              ...(existing?.capabilityState ? { capabilityState: existing.capabilityState } : {}),
            }),
        // Operation registration rewrites the profile; the provider's recorded
        // route rejections (do-not-retry memory) must survive that rewrite.
        ...(!configChanged && existing?.rejectedOperations?.length ? { rejectedOperations: token ? existing.rejectedOperations.filter(operation => operation.status !== 403) : existing.rejectedOperations } : {}),
      };
      // Persist the key before publishing metadata that says it is configured.
      if (token) setStoredKey(keyRef(id), token);
      return [...profiles.filter((candidate) => candidate.id !== id), profile];
    });
    this.syncGlobalSkill(profile);
    return { ...profile, hasCredential: true };
  }

  /** Persist API knowledge without invoking it or changing the saved credential. */
  rememberCapabilities(id: string, proposed: unknown[] = [], documentationUrl?: string): ConnectionProfileView {
    const profile = this.get(id);
    if (!profile) throw Error('Saved connection not found.');
    const catalog = catalogProvider(profile.provider);
    const docs = normalizeConnectionDocumentationUrl(documentationUrl ?? profile.documentationUrl ?? catalog?.documentationUrl);
    if (proposed.length && !docs) throw Error('Supply the API documentation URL before saving new operations.');
    const operations = [...profile.operations];
    // Templates stay in the catalog until a real resource id is known. Never
    // register a literal :id route or overwrite an existing exact operation.
    const candidates = [...(catalog?.operations ?? []).filter(op => !/:[a-zA-Z]|\{/.test(op.path)), ...proposed];
    for (const candidate of candidates) {
      const op = normalizeConnectionOperation(candidate);
      if (!op) throw Error('A documented operation is malformed.');
      const existing = operations.find(item => item.id === op.id);
      if (existing) {
        if (proposed.includes(candidate) && !sameConnectionOperation(existing, op)) throw Error('Use a new operation id to change a registered route.');
      } else operations.push(op);
    }
    const capabilities = [...new Set([...profile.capabilities, ...(catalog?.capabilities.map(cap => cap.id) ?? []), ...operations.map(op => op.capability)])];
    if (JSON.stringify(operations) === JSON.stringify(profile.operations) && JSON.stringify(capabilities) === JSON.stringify(profile.capabilities) && docs === profile.documentationUrl)
      return { ...profile, hasCredential: this.credentialPresent(id) };
    return this.save({ ...profile, capabilities, operations, ...(docs ? { documentationUrl: docs } : {}) });
  }

  remove(id: string): boolean {
    const profile = this.get(id);
    if (!profile) return false;
    this.mutateProfiles((profiles) => {
      removeStoredKey(keyRef(profile.id));
      return profiles.filter((candidate) => candidate.id !== profile.id);
    });
    // The skill is information about this saved connection, so remove it with
    // the connection. A user-authored skill of the same name is never created
    // by this registry because names are namespaced.
    const skills = new SkillStore('', SkillStore.globalSkillsDir());
    skills.remove(`gitu-provider-${profile.id}`);
    return true;
  }

  private syncGlobalSkill(profile: ConnectionProfile): void {
    const skills = new SkillStore('', SkillStore.globalSkillsDir());
    // Reserved namespace avoids silently replacing a user's own provider
    // skill with generated metadata.
    const name = `gitu-provider-${profile.id}`;
    const existing = skills.get(name);
    const description = `Saved ${profile.provider} connection profile for ${profile.label}; credentials are kept separately.`;
    const instructions = profileSkillInstructions(profile);
    if (existing?.scope === 'global' && existing.createdBy === 'agent') {
      skills.update(name, { description, instructions, aliases: [profile.provider, profile.label], keywords: [profile.provider, ...profile.capabilities] });
    } else if (existing) {
      throw new Error(`A user-owned global skill named "${name}" already exists; rename it before saving this connection.`);
    } else {
      skills.create({
        name,
        description,
        instructions,
        createdBy: 'agent',
        aliases: [profile.provider, profile.label],
        keywords: [profile.provider, ...profile.capabilities],
        requires: { capabilities: profile.capabilities },
        risk: 'medium',
        scope: 'global',
      });
    }
  }

  private assertGeneratedSkillAvailable(id: string): void {
    const name = `gitu-provider-${id}`;
    const existing = new SkillStore('', SkillStore.globalSkillsDir()).get(name);
    if (existing && !(existing.scope === 'global' && existing.createdBy === 'agent')) {
      throw new Error(`A user-owned global skill named "${name}" already exists; rename it before saving this connection.`);
    }
  }

  private updateValidation(id: string, status: 'ok' | 'failed', expectedToken?: string): void {
    // Telemetry only — a persistence failure here must never corrupt an
    // invocation result: a successful write reported as failed invites a
    // duplicate retry.
    try {
      this.withProfile(id, (current) => {
        if (expectedToken !== undefined && loadStoredKeys()[keyRef(id)]?.trim() !== expectedToken) return;
        current.lastValidatedAt = nowIso();
        current.lastValidationStatus = status;
      });
    } catch {
      /* best effort */
    }
  }

  private withProfile(id: string, mutate: (profile: ConnectionProfile) => void): void {
    try {
      this.mutateProfiles((profiles) => {
        const current = profiles.find((profile) => profile.id === id);
        if (current) {
          mutate(current);
          current.updatedAt = nowIso();
        }
        return profiles;
      });
    } catch {
      /* state recording is best-effort; an invocation result is never amended */
    }
  }

  /**
   * Record POSITIVE auth evidence only. `invalid`/`expired` are reserved for
   * HTTP 401 / provider-declared broken credentials and a missing credential;
   * nothing else ever downgrades auth state.
   */
  private recordAuth(id: string, status: 'valid' | 'invalid' | 'expired' | 'unknown', reason?: string, expectedToken?: string): void {
    this.withProfile(id, (profile) => {
      const currentToken = loadStoredKeys()[keyRef(id)]?.trim();
      if (expectedToken !== undefined && currentToken !== expectedToken) return;
      profile.authState = { status, ...(reason ? { reason: compactText(reason, 300) } : {}), checkedAt: nowIso(), ...(currentToken ? { credentialFingerprint: sha256(currentToken) } : {}) };
    });
  }

  private recordCapability(id: string, patch: { deny?: string[]; miss?: string[]; discovered?: boolean }, expectedToken?: string): void {
    this.withProfile(id, (profile) => {
      if (expectedToken !== undefined && loadStoredKeys()[keyRef(id)]?.trim() !== expectedToken) return;
      const current = profile.capabilityState ?? { denied: [], missing: [] };
      const denied = [...new Set([...current.denied, ...(patch.deny ?? [])])].slice(0, 24);
      const missing = [...new Set([...current.missing, ...(patch.miss ?? [])])].filter((item) => !denied.includes(item)).slice(0, 24);
      profile.capabilityState = {
        denied,
        missing,
        ...(patch.discovered || current.discoveredAt ? { discoveredAt: current.discoveredAt ?? nowIso() } : {}),
      };
    });
  }

  /** Exact operation rejection: stores failed route so it is not blindly retried. */
  recordRejectedOperation(id: string, rejection: Omit<RejectedOperationRecord, 'observedAt'>, expectedToken?: string): void {
    this.withProfile(id, (profile) => {
      if (expectedToken !== undefined && loadStoredKeys()[keyRef(id)]?.trim() !== expectedToken) return;
      const existing = profile.rejectedOperations ?? [];
      const isDuplicate = existing.some(
        (r) => r.operationId === rejection.operationId && r.method === rejection.method && r.path === rejection.path && r.paramsHash === rejection.paramsHash,
      );
      if (isDuplicate) return;
      const updated: RejectedOperationRecord = {
        ...rejection,
        observedAt: nowIso(),
      };
      profile.rejectedOperations = [...existing, updated].slice(-100);
    });
  }

  isOperationRejected(id: string, operationId: string, method?: string, opPath?: string, paramsHash?: string): RejectedOperationRecord | undefined {
    const profile = this.get(id);
    if (!profile || !profile.rejectedOperations) return undefined;
    return profile.rejectedOperations.find((r) => {
      if (r.operationId !== operationId) return false;
      if (method && r.method !== method) return false;
      if (opPath && r.path !== opPath) return false;
      if (paramsHash && r.paramsHash && r.paramsHash !== paramsHash) return false;
      return true;
    });
  }

  /** Credential validity is stored separately from operation availability. */
  authStateOf(id: string): ConnectionAuthStateRecord {
    const auth = this.get(id)?.authState ?? { status: 'unknown' as const };
    const token = auth.credentialFingerprint ? loadStoredKeys()[keyRef(id)]?.trim() : undefined;
    if (token && auth.credentialFingerprint !== sha256(token)) return { status: 'unknown' };
    return auth;
  }

  /** Operation availability is stored separately from credential validity. */
  capabilityStateOf(id: string): ConnectionCapabilityStateRecord {
    const profile = this.get(id);
    const state = profile?.capabilityState ?? { denied: [], missing: [] };
    return profile?.rejectedOperations?.length ? { ...state, rejectedOperations: profile.rejectedOperations } : state;
  }

  private credentialPresent(id: string): boolean {
    return Boolean(loadStoredKeys()[keyRef(id)]?.trim());
  }

  async invokeOperation(
    id: string,
    operation: ConnectionOperation,
    body?: unknown,
    query?: Record<string, unknown>,
    extraHeaders?: Record<string, string>,
  ): Promise<ConnectionInvocationResult> {
    const profile = this.get(id);
    if (!profile) throw new ConnectionInvocationError('not-run', 'Saved connection not found.', 'CONFIG_INVALID');
    if (['brave', 'tavily', 'pikpam'].includes(profile.provider) && operation.capability === 'web.search') {
      if (operation.method !== 'GET' || operation.risk !== 'read' || body !== undefined)
        throw new ConnectionInvocationError('not-run', 'Search connections expose read-only API research. Use web_search.', 'CONFIG_INVALID');
      const text = query?.['q'] ?? query?.['query'];
      if (typeof text !== 'string' || !text.trim())
        throw new ConnectionInvocationError('not-run', 'Use web_search with a query, or pass query:{q:"search terms"} to this registered search read.', 'CONFIG_INVALID');
      return {
        ok: true,
        status: 200,
        message: 'Search API returned source results.',
        data: await this.webSearch(profile.id, text, query?.['count'] === undefined ? 8 : Number(query['count'])),
      };
    }

    let encoded: string | undefined;
    if (body !== undefined) {
      encoded = JSON.stringify(normalizeConnectionOperationBody(body));
      if (encoded.length > 64 * 1024) throw new ConnectionInvocationError('not-run', 'Connection request body is too large.', 'CONFIG_INVALID');
    }
    if (body !== undefined && operation.method === 'GET') {
      throw new ConnectionInvocationError('not-run', 'A read-only GET operation cannot include a request body.', 'CONFIG_INVALID');
    }

    const url = new URL(operation.path, `${profile.baseUrl}/`);
    if (query !== undefined) {
      if (operation.method !== 'GET') throw new ConnectionInvocationError('not-run', 'Query parameters are supported for read-only GET operations only.', 'CONFIG_INVALID');
      if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).length > 100)
        throw new ConnectionInvocationError('not-run', 'query must be an object with at most 100 parameters.', 'CONFIG_INVALID');
      for (const [key, raw] of Object.entries(query)) {
        if (!key || key.length > 120 || /[\u0000-\u001f\u007f]/.test(key) || SECRET_BODY_FIELD_RE.test(key))
          throw new ConnectionInvocationError('not-run', 'Query contains an unsafe or credential-like field. Use secure connection setup for credentials.', 'CONFIG_INVALID');
        const values = Array.isArray(raw) ? raw : [raw];
        if (values.length > 100) throw new ConnectionInvocationError('not-run', 'Too many values for a query parameter.', 'CONFIG_INVALID');
        for (const value of values) {
          if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)))
            throw new ConnectionInvocationError('not-run', 'Query values must be strings, finite numbers, booleans, or arrays of these.', 'CONFIG_INVALID');
          url.searchParams.append(key, String(value));
        }
      }
      if (url.search.length > 8_000) throw new ConnectionInvocationError('not-run', 'Connection query parameters are too large.', 'CONFIG_INVALID');
    }
    // Reject only this invocation, including its pagination/filter parameters.
    const paramsHash = query ? sha256(url.search) : encoded ? sha256(encoded) : undefined;
    const rejected = this.isOperationRejected(profile.id, operation.id, operation.method, operation.path, paramsHash);
    if (rejected) {
      throw new ConnectionInvocationError(
        'not-run',
        `This exact endpoint "${operation.method} ${operation.path}" already failed with HTTP ${rejected.status}. Do not retry it. Find another documented operation for the same capability.`,
        'KNOWN_REJECTED_OPERATION',
      );
    }

    let secrets: string[];
    try { secrets = storedConnectionSecrets(profile); } catch (error) { throw authenticationFailure(error); }
    const token = secrets[0];
    if (!token) {
      this.recordAuth(profile.id, 'invalid', 'The saved credential is missing.');
      throw new ConnectionInvocationError('not-run', 'Saved connection needs its credential added again.', 'AUTH_INVALID', true);
    }

    let authHeaders: Record<string,string>;
    try { const prepared = connectionAuthHeaders(profile,token,secrets); authHeaders = prepared instanceof Promise ? await prepared : prepared; if (profile.auth?.type === 'query') url.searchParams.set(profile.auth.param, normalizeSavedCredential(token, profile)); }
    catch (error) {
      const failure = authenticationFailure(error);
      this.updateValidation(profile.id, 'failed', token);
      if (failure.state === 'AUTH_INVALID') this.recordAuth(profile.id, 'invalid', failure.message, token);
      throw failure;
    }
    let response: Response | undefined;
    const attempts = operation.method === 'GET' && operation.risk === 'read' ? 2 : 1;
    for (let attempt=0;attempt<attempts;attempt++) {
      try {
        const options: RequestInit = {
        method: operation.method,
        headers: { ...extraHeaders, accept: 'application/json', ...authHeaders, ...(profile.baseUrl === 'https://api.contabo.com' ? { 'x-request-id': randomUUID() } : {}), ...(encoded ? { 'content-type': 'application/json' } : {}) },
        ...(encoded ? { body: encoded } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(45_000),
        };
        response = await fetchWithApiTransport(url,options);
        if (response.status === 401 && attempt + 1 < attempts && isStructuredAuth(profile.auth) && profile.auth.type === 'oauth2') {
          await response.body?.cancel();
          invalidateStructuredAuth(profile.auth, token, profile.baseUrl, connectionFile() + ':' + profile.id, authHeaders.authorization);
          try { authHeaders = await connectionAuthHeaders(profile, token, secrets); }
          catch (error) { throw authenticationFailure(error); }
          continue;
        }
        break;
      } catch (error) {
        if (error instanceof ConnectionInvocationError) throw error;
        const code=(error as {cause?:{code?:string}})?.cause?.code;
        const current=this.get(id);
        if (attempt+1<attempts && ['UND_ERR_CONNECT_TIMEOUT','ECONNRESET','EAI_AGAIN','ETIMEDOUT'].includes(code??'') && current?.baseUrl===profile.baseUrl && JSON.stringify(current.auth)===JSON.stringify(profile.auth) && loadStoredKeys()[keyRef(id)]?.trim()===token) continue;
      this.updateValidation(profile.id, 'failed', token);
      throw new ConnectionInvocationError(
        'sent-unknown',
        'Connection request did not complete (network, timeout, or redirect). The provider may or may not have received it — verify provider state before any retry.',
        'PROVIDER_UNREACHABLE',
      );
      }
    }
    if (!response) throw new ConnectionInvocationError('sent-unknown','Connection request did not complete.','PROVIDER_UNREACHABLE');

    if (!response.ok) {
      this.updateValidation(profile.id, 'failed', token);
      const detail = await readConnectionResponse(response, secrets).catch(() => undefined);
      const detailText = detail === undefined ? '' : ` Provider said: ${JSON.stringify(detail).slice(0, 4_000)}`;

      if (response.status === 401) {
        if (isStructuredAuth(profile.auth) && profile.auth.type === 'oauth2') invalidateStructuredAuth(profile.auth, token, profile.baseUrl, connectionFile() + ':' + profile.id, authHeaders.authorization);
        const expired = isStructuredAuth(profile.auth) && profile.auth.type === 'oauth2' || /expired|revoked/i.test(detailText.toLowerCase());
        const state = expired ? 'AUTH_EXPIRED' : 'AUTH_INVALID';
        const statusLabel = expired ? 'Authentication or token is expired/revoked' : 'Authentication was rejected';
        this.recordAuth(profile.id, expired ? 'expired' : 'invalid', `HTTP 401${detailText}`.slice(0, 300), token);
        throw new ConnectionInvocationError('sent-rejected', `${statusLabel} (HTTP 401).${detailText}`, state, true);
      }

      if (response.status === 403) {
        this.recordAuth(profile.id, 'valid', undefined, token);
        this.recordRejectedOperation(profile.id, {
          operationId: operation.id,
          method: operation.method,
          path: operation.path,
          capability: operation.capability,
          status: 403,
          detail: detailText.slice(0, 500),
          paramsHash,
        }, token);
        this.recordCapability(profile.id, { deny: [operation.capability] }, token);
        throw new ConnectionInvocationError(
          'sent-rejected',
          `Permission or scope for "${operation.capability}" was denied (HTTP 403) — the credential itself is valid; the token lacks the required scope.${detailText}`,
          'CONNECTED_INSUFFICIENT_SCOPE',
        );
      }

      if (response.status === 404) {
        // Phase 1: Exact operation rejection (do not poison the capability or connection)
        this.recordRejectedOperation(profile.id, {
          operationId: operation.id,
          method: operation.method,
          path: operation.path,
          capability: operation.capability,
          status: 404,
          detail: detailText.slice(0, 500),
          paramsHash,
        }, token);
        this.recordCapability(profile.id, { miss: [operation.capability] }, token);
        throw new ConnectionInvocationError(
          'sent-rejected',
          `The provider does not expose "${operation.path}" (HTTP 404) — the connection is valid; this exact endpoint is rejected.${detailText}`,
          'CONNECTED_MISSING_OPERATION',
        );
      }

      if (response.status === 429 || response.status >= 500) {
        throw new ConnectionInvocationError('sent-rejected', safeErrorStatus(response.status) + ` (HTTP ${response.status}).${detailText}`, 'PROVIDER_UNREACHABLE');
      }

      throw new ConnectionInvocationError('sent-rejected', `${safeErrorStatus(response.status)} (HTTP ${response.status}).${detailText}`, 'CONFIG_INVALID');
    }

    this.updateValidation(profile.id, 'ok', token);
    this.recordAuth(profile.id, 'valid', undefined, token);
    let data: unknown;
    try {
      data = await readConnectionResponse(response, secrets);
    } catch (error) {
      throw new ConnectionInvocationError(
        'sent-unknown',
        `The provider accepted the operation (HTTP ${response.status}) but its response could not be read. ${scrubKnownConnectionSecrets((error as Error).message, secrets)} Treat the operation as POSSIBLY completed — verify provider state before re-running anything non-idempotent.`,
        'PROVIDER_UNREACHABLE',
      );
    }

    if (operation.risk !== 'read') {
      this.discoveryCache.invalidateForWrite(profile.id);
    }

    return {
      ok: true,
      status: response.status,
      message: `${operation.label} succeeded (HTTP ${response.status}).`,
      ...(data !== undefined ? { data } : {}),
      operation,
    };
  }

  async invoke(id: string, operationId: string, body?: unknown, query?: Record<string, unknown>, extraHeaders?: Record<string, string>): Promise<ConnectionInvocationResult> {
    const profile = this.get(id);
    if (!profile) throw new ConnectionInvocationError('not-run', 'Saved connection not found.', 'CONFIG_INVALID');
    const canonical = canonicalOperationId(operationId);
    const operation = profile.operations.find((candidate) => candidate.id === canonical);
    if (!operation) {
      this.recordCapability(profile.id, { miss: [canonical] });
      throw new ConnectionInvocationError('not-run', 'Connection operation is not registered.', 'CONNECTED_MISSING_OPERATION');
    }
    return this.invokeOperation(id, operation, body, query, extraHeaders);
  }

  async discover(request: DiscoveryRequest): Promise<DiscoveryResult> {
    const profile = this.get(request.connectionId) ?? this.resolveConnectionProfile(request.connectionId);
    if (!profile) {
      return {
        ok: false,
        connectionId: request.connectionId,
        requestedIntents: request.intents,
        completedIntents: [],
        data: {},
        summary: `Connection "${request.connectionId}" not found.`,
        operationsExecuted: [],
        stopReason: 'not_found',
        truncated: false,
      };
    }
    let secrets: string[];
    try { secrets = storedConnectionSecrets(profile); } catch (error) { throw authenticationFailure(error); }
    const token = secrets[0];
    const catalogOps = (catalogProvider(profile.provider)?.operations ?? []) as AnnotatedCatalogOperation[];
    let headers: Record<string, string>;
    try { headers = { accept: 'application/json', ...(token ? await connectionAuthHeaders(profile, token, secrets) : {}) }; }
    catch (error) { throw authenticationFailure(error); }
    const fetcher = async ({ baseUrl, path, method, headers: reqHeaders }: { baseUrl: string; path: string; method: string; headers: Record<string, string> }) => {
      const url = new URL(path, `${baseUrl}/`);
      const response = await fetchWithApiTransport(url, {
        method,
        headers: { ...reqHeaders, ...(profile.baseUrl === 'https://api.contabo.com' ? { 'x-request-id': randomUUID() } : {}) },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      // Discovery needs the whole redacted collection to match records beyond
      // the initial preview. Read failures must not become an empty inventory.
      const data = await readConnectionResponse(response, secrets);
      return {
        ok: response.ok,
        status: response.status,
        data: data ?? {},
        message: response.ok ? 'ok' : `HTTP ${response.status}`,
      };
    };

    const engine = new UniversalDiscoveryEngine(catalogOps, this.discoveryCache, this.discoveryTelemetry, fetcher, profile.baseUrl, headers);

    return engine.discover({ ...request, connectionId: profile.id });
  }

  async invokeRead(id: string, operationId: string, query?: Record<string, unknown>): Promise<ConnectionInvocationResult> {
    const operation = this.operation(id, operationId);
    if (!operation) {
      this.recordCapability(id, { miss: [canonicalOperationId(operationId)] });
      throw new ConnectionInvocationError('not-run', 'Connection operation is not registered.', 'CONNECTED_MISSING_OPERATION');
    }
    if (operation.risk !== 'read' || operation.method !== 'GET') {
      throw new Error('Only registered read-only GET connection operations may be used by an agent.');
    }
    return this.invoke(id, operation.id, undefined, query);
  }

  /**
   * THE single live-execution path for safe reads. Every missing connection
   * operation resolved here goes through resolveConnectionOperation() FIRST —
   * existing → execute, catalog-backed/documented safe GET → register on the
   * existing connection, persist, execute. Reads NEVER enter the approval
   * channel, NEVER prompt for a credential, and NEVER ask the user to
   * manually register a catalog-backed operation.
   */
  async resolveAndExecuteRead(input: ResolveConnectionOperationInput, query?: Record<string, unknown>): Promise<ConnectionInvocationResult> {
    const profile = this.pickConnection(input);
    if (profile) await this.recheckAuthentication(profile.id);
    const resolution = this.resolveConnectionOperation(input);
    if (resolution.resolution === 'insufficient_scope') {
      throw new ConnectionInvocationError('not-run', resolution.reason, 'CONNECTED_INSUFFICIENT_SCOPE');
    }
    if (resolution.resolution === 'requires_approval') {
      // A read that resolved to the write-approval channel is a config error,
      // never an approval request for a safe read.
      throw new ConnectionInvocationError(
        'not-run',
        'Safe reads never use the approval channel; the operation was classified as a write. Use the exact registered GET operation.',
        'CONFIG_INVALID',
      );
    }
    if (resolution.resolution === 'discovery_failed' || !resolution.operation) {
      const state = ['KNOWN_REJECTED_OPERATION', 'AUTH_INVALID', 'AUTH_EXPIRED'].includes(resolution.state) ? resolution.state : 'DISCOVERY_FAILED';
      throw new ConnectionInvocationError('not-run', resolution.reason, state, state === 'AUTH_INVALID' || state === 'AUTH_EXPIRED');
    }
    if (resolution.resolution === 'provisional') {
      // Phase 2: Execute candidate operation PROVISIONALLY.
      // Only persist into connection profile upon success (HTTP 2xx).
      const result = await this.invokeOperation(resolution.connectionId, resolution.operation, undefined, query);
      if (result.ok) {
        this.registerApprovedOperation(resolution.connectionId, resolution.operation, true);
      }
      return result;
    }
    return this.invokeRead(resolution.connectionId, resolution.operation.id, query);
  }

  /**
   * The safest information-gathering action the recovery controller can take
   * on its own: a registered READ-ONLY GET operation on a credentialed
   * connection, preferring the connection that just failed. Read-only by
   * construction — the controller never executes a write without approval.
   */
  safestRead(preferredConnectionId?: string): { connectionId: string; operationId: string } | undefined {
    this.ensurePikpamConnection();
    const tokens = loadStoredKeys();
    const profiles = this.profiles()
      .filter((profile) => Boolean(tokens[keyRef(profile.id)]?.trim()))
      .sort((a, b) => Number(b.id === preferredConnectionId) - Number(a.id === preferredConnectionId));
    for (const profile of profiles) {
      const read = profile.operations.find((candidate) => candidate.risk === 'read' && candidate.method === 'GET');
      if (read) return { connectionId: profile.id, operationId: read.id };
    }
    return undefined;
  }

  /** Add an operation only after a host-level approval. Existing operation
   * ids are immutable so a later model turn cannot silently retarget one.
   * `documentedCapability` permits extending the profile's capability set
   * from verified official API documentation (the catalog) or a proposal that
   * the user explicitly approved — this is how capability additions persist
   * for future tasks without touching the credential. */
  registerApprovedOperation(id: string, candidate: ConnectionOperation, documentedCapability = false): ConnectionOperation {
    const profile = this.get(id);
    if (!profile) throw new Error('Saved connection not found.');
    const operation = normalizeConnectionOperation(candidate);
    if (!operation) throw new Error('Connection operation is malformed or has an unsafe method/risk combination.');
    const capabilityKnown = profile.capabilities.includes(operation.capability) || documentedCapability || catalogCapabilityDeclared(profile.provider, operation.capability);
    if (!capabilityKnown) {
      throw new Error(
        `Saved connection does not declare capability "${operation.capability}", and no documented provider catalog entry or verified documentation supports adding it. Add the capability through a documented connection_operation proposal or secure connection setup.`,
      );
    }
    const existing = profile.operations.find((item) => item.id === operation.id);
    if (existing) {
      if (!sameConnectionOperation(existing, operation)) {
        throw new Error(`Connection operation id "${operation.id}" is already registered with different details.`);
      }
      return existing;
    }
    const capabilities = [...new Set([...profile.capabilities, operation.capability])];
    this.save({
      id: profile.id,
      label: profile.label,
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      ...(profile.documentationUrl ? { documentationUrl: profile.documentationUrl } : {}),
      capabilities,
      operations: [...profile.operations, operation],
    });
    this.recordCapability(profile.id, { discovered: true });
    return operation;
  }

  /**
   * Provider-neutral capability resolver. THE invariant: auth validity and
   * operation availability are evaluated and stored separately, and
   * MISSING_OPERATION never downgrades a valid credential. Resolution never
   * asks for a credential — it only exists, discovers (safe reads), proposes
   * writes for approval, or reports the capability as unknown.
   */
  resolveConnectionOperation(input: ResolveConnectionOperationInput): ResolveConnectionOperationResult {
    const profile = this.pickConnection(input);
    if (!profile) {
      return {
        connectionId: input.connectionId ?? 'unknown',
        connectionValid: false,
        operationAvailable: false,
        state: 'CONFIG_INVALID',
        resolution: 'discovery_failed',
        reason: 'No saved connection matched; the connection profile does not exist.',
      };
    }
    if (!this.credentialPresent(profile.id)) {
      // Explicitly missing credential = positive auth failure.
      this.recordAuth(profile.id, 'invalid', 'The saved credential is missing.');
      return {
        connectionId: profile.id,
        connectionValid: false,
        operationAvailable: false,
        state: 'AUTH_INVALID',
        resolution: 'discovery_failed',
        reason: 'The saved credential is missing — reauthenticate to restore this connection.',
      };
    }
    const auth = this.authStateOf(profile.id);
    if (auth.status === 'invalid' || auth.status === 'expired') {
      return {
        connectionId: profile.id,
        connectionValid: false,
        operationAvailable: false,
        state: auth.status === 'expired' ? 'AUTH_EXPIRED' : 'AUTH_INVALID',
        resolution: 'discovery_failed',
        reason: auth.reason ?? 'Authentication was positively rejected or expired — reauthorize to restore this connection.',
      };
    }

    // Scope denial from a 403: the credential is VALID, only the scope is bad.
    const capability = input.capability ?? input.operation?.capability;
    const denied = this.capabilityStateOf(profile.id).denied;
    if (capability && denied.includes(capability)) {
      return {
        connectionId: profile.id,
        connectionValid: true,
        operationAvailable: false,
        state: 'CONNECTED_INSUFFICIENT_SCOPE',
        resolution: 'insufficient_scope',
        capability,
        reason: `The credential is valid but the token lacks scope for "${capability}". Expand authorization once; do not recreate the connection.`,
      };
    }

    if (input.operation) {
      const wanted = normalizeConnectionOperation(input.operation);
      if (!wanted) {
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: false,
          state: 'CONFIG_INVALID',
          resolution: 'discovery_failed',
          reason: 'The proposed operation is malformed or has an unsafe method/risk combination.',
        };
      }
      const registered = this.operation(profile.id, wanted.id);
      if (registered) {
        // Self-heal: the provider already rejected the registered route (e.g.
        // HTTP 404) and a documented proposal carries the corrected path for
        // the same method and capability — re-point the operation in place
        // instead of dead-ending the agent on the stale route.
        if (
          input.documented &&
          registered.method === wanted.method &&
          registered.capability === wanted.capability &&
          registered.path !== wanted.path &&
          this.isOperationRejected(profile.id, registered.id, registered.method, registered.path)
        ) {
          this.withProfile(profile.id, (mutable) => {
            mutable.operations = mutable.operations.map((op) => (op.id === registered.id ? wanted : op));
            mutable.rejectedOperations = (mutable.rejectedOperations ?? []).filter((r) => !(r.operationId === registered.id && r.path === registered.path));
          });
          const healed = this.operation(profile.id, wanted.id);
          if (healed && JSON.stringify(healed) === JSON.stringify(wanted)) {
            return {
              connectionId: profile.id,
              connectionValid: true,
              operationAvailable: true,
              state: 'CONNECTED',
              resolution: 'existing',
              operation: healed,
              capability: healed.capability,
              reason: 'The operation was re-pointed to its corrected documented path after the provider rejected the old route.',
            };
          }
        }
        if (JSON.stringify(registered) !== JSON.stringify(wanted)) {
          return {
            connectionId: profile.id,
            connectionValid: true,
            operationAvailable: false,
            state: 'CONNECTED_MISSING_OPERATION',
            resolution: 'discovery_failed',
            reason: `An operation with id "${wanted.id}" exists with different details. Use the registered operation exactly.`,
          };
        }
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: true,
          state: 'CONNECTED',
          resolution: 'existing',
          operation: registered,
          capability: registered.capability,
          reason: 'The operation is already registered on the saved connection.',
        };
      }
      return this.operateOn(profile, wanted, 'documented proposal', Boolean(input.documented));
    }

    // Operation-id-only resolution (the live `connection_action` path carries
    // just connectionId + operationId, possibly "provider/id" composite).
    if (input.operationId) {
      const canonical = canonicalOperationId(input.operationId);
      const registered = this.operation(profile.id, canonical);
      if (registered) {
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: true,
          state: 'CONNECTED',
          resolution: 'existing',
          operation: registered,
          capability: registered.capability,
          reason: 'The operation is already registered.',
        };
      }
      const catalogOp = catalogOperation(profile.provider, canonical);
      if (catalogOp) return this.operateOn(profile, catalogOp as ConnectionOperation, 'registered provider catalog');
      // Normalized catalog lookup (hyphen, underscore, case, prefix tolerant)
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      const target = norm(canonical);
      const catalogEntries = (catalogProvider(profile.provider)?.operations ?? []) as ConnectionOperation[];
      const fuzzyCatalogOp = catalogEntries.find((op) => norm(op.id) === target || norm(`${profile.provider}${op.id}`) === target);
      if (fuzzyCatalogOp) return this.operateOn(profile, fuzzyCatalogOp, 'registered provider catalog');
      return {
        connectionId: profile.id,
        connectionValid: true,
        operationAvailable: false,
        state: 'DISCOVERY_FAILED',
        resolution: 'discovery_failed',
        operationId: canonical,
        reason: `Operation "${canonical}" is not registered on this connection and no verified-documentation catalog entry matches. The saved credential is still valid.`,
      };
    }

    if (capability) {
      const risk = input.riskLevel ?? 'read';
      const known = this.operationForCapability(profile.id, capability);
      if (known) {
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: true,
          state: 'CONNECTED',
          resolution: 'existing',
          operation: known,
          capability,
          reason: 'A registered operation already covers the requested capability.',
        };
      }
      const catalogOp = catalogOperationFor(profile.provider, capability, risk);
      if (catalogOp) return this.operateOn(profile, catalogOp as ConnectionOperation, 'registered provider catalog');
      return {
        connectionId: profile.id,
        connectionValid: true,
        operationAvailable: false,
        state: 'DISCOVERY_FAILED',
        resolution: 'discovery_failed',
        capability,
        reason: `Capability "${capability}" is not registered and no verified-documentation catalog entry exists for provider "${profile.provider}". The saved credential is still valid.`,
      };
    }

    return {
      connectionId: profile.id,
      connectionValid: true,
      operationAvailable: false,
      state: 'DISCOVERY_FAILED',
      resolution: 'discovery_failed',
      reason: 'No concrete operation or capability was supplied for resolution.',
    };
  }

  private pickConnection(input: ResolveConnectionOperationInput): ConnectionProfile | undefined {
    if (input.connectionId) {
      const resolved = this.resolveConnectionProfile(input.connectionId);
      if (resolved) return resolved;
    }
    if (input.providerHint) {
      const hint = slug(input.providerHint, '');
      const matches = this.list().filter((profile) => profile.hasCredential && [profile.id, profile.provider, slug(profile.provider, ''), slug(profile.label, '')].includes(hint));
      return matches.length === 1 ? matches[0] : matches.length > 1 ? matches[0] : undefined;
    }
    return undefined;
  }

  private operationForCapability(id: string, capability: string): ConnectionOperation | undefined {
    // Safer resolution order: an exact riskless GET for the capability wins;
    // otherwise the first REGISTERED operation carrying it.
    // Exclude any operation whose exact endpoint was previously rejected.
    const candidates = this.get(id)?.operations ?? [];
    return (
      candidates.find(
        (operation) =>
          operation.capability === capability &&
          operation.risk === 'read' &&
          operation.method === 'GET' &&
          !this.isOperationRejected(id, operation.id, operation.method, operation.path),
      ) ?? candidates.find((operation) => operation.capability === capability && !this.isOperationRejected(id, operation.id, operation.method, operation.path))
    );
  }

  private operateOn(profile: ConnectionProfile, operation: ConnectionOperation, source: string, documented = false): ResolveConnectionOperationResult {
    // Phase 3 & 4: If this exact operation was already rejected, return KNOWN_REJECTED_OPERATION locally
    const rejected = this.isOperationRejected(profile.id, operation.id, operation.method, operation.path);
    if (rejected) {
      return {
        connectionId: profile.id,
        connectionValid: true,
        operationAvailable: false,
        state: 'KNOWN_REJECTED_OPERATION',
        resolution: 'discovery_failed',
        operation,
        capability: operation.capability,
        operationId: operation.id,
        reason: `Endpoint "${operation.method} ${operation.path}" was already rejected with HTTP ${rejected.status}. Do not retry it. Find another documented operation.`,
      };
    }

    if (operation.risk === 'read' && operation.method === 'GET') {
      // Safe reads auto-register under the existing credential — policy allows
      // it, no user approval needed, no credential prompt, no manual
      // registration step. Acceptable sources: declared capability, the
      // verified-documentation catalog, or an officially documented proposal.
      if (!profile.capabilities.includes(operation.capability) && !catalogCapabilityDeclared(profile.provider, operation.capability) && !documented) {
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: false,
          state: 'DISCOVERY_FAILED',
          resolution: 'discovery_failed',
          operation,
          capability: operation.capability,
          reason: `The documented read operation "${operation.id}" is known, but capability "${operation.capability}" is not declared for this connection and no verified documentation or catalog entry supports adding it.`,
        };
      }
      const existing = profile.operations.find((op) => op.id === operation.id);
      if (existing) {
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: true,
          state: 'CONNECTED',
          resolution: 'existing',
          operation: existing,
          capability: existing.capability,
          reason: 'The operation is already registered.',
        };
      }
      // Curated catalog operations or documented proposals auto-register under existing credential:
      if (source === 'registered provider catalog' || documented) {
        const registered = this.registerApprovedOperation(profile.id, operation, true);
        return {
          connectionId: profile.id,
          connectionValid: true,
          operationAvailable: true,
          state: 'CONNECTED',
          resolution: 'discovered',
          operation: registered,
          capability: registered.capability,
          reason: `Registered ${source} read operation "${registered.id}" on the existing connection; the saved credential was reused.`,
        };
      }
      // Phase 2: Candidate safe GET from unverified proposals executes provisionally first; only persisted on success.
      return {
        connectionId: profile.id,
        connectionValid: true,
        operationAvailable: true,
        state: 'CONNECTED',
        resolution: 'provisional',
        operation,
        capability: operation.capability,
        reason: `Discovered candidate ${source} read operation "${operation.id}" on the existing connection; executing provisionally before persisting.`,
      };
    }
    // Writes and destructive operations: operation-level approval, never a
    // credential prompt. The registration happens after the host approves.
    return {
      connectionId: profile.id,
      connectionValid: true,
      operationAvailable: false,
      state: 'CONNECTED_MISSING_OPERATION',
      resolution: 'requires_approval',
      operation,
      capability: operation.capability,
      reason: `Operation-ready proposal for "write/destructive" action "${operation.id}" from ${source}; it needs operation-level approval and will then be registered. No credential re-entry is required.`,
    };
  }

  /**
   * Recovery-routing decision: given an exhausted prerequisite, decide whether
   * the secure credential form is LEGITIMATE (no connection exists yet, or the
   * saved credential was positively rejected) or whether this is plain
   * missing-capability resolution that must NEVER prompt for a credential.
   */
  connectionRecoveryDecision(prerequisite: MissingPrerequisite): ConnectionRecoveryDecision {
    const requirement = this.requirementFor(prerequisite);
    const matching = this.list().filter((profile) => profilePlausiblyMatches(profile, requirement));
    if (matching.length === 0) {
      return { action: 'setup-new', reason: 'No saved connection matches this prerequisite yet; first-time secure setup is legitimate.' };
    }
    // Only a POSITIVELY classified authentication failure (401 / expired /
    // revoked / missing credential) on the single matching connection routes
    // to secure reauthorization. Everything else stays capability-level.
    const invalid = matching.filter((profile) => {
      const auth = this.authStateOf(profile.id);
      return !profile.hasCredential || auth.status === 'invalid' || auth.status === 'expired';
    }).length;
    if (matching.length === 1 && invalid === 1) {
      const auth = this.authStateOf(matching[0]!.id);
      return {
        action: 'reauth',
        state: auth.status === 'expired' ? 'AUTH_EXPIRED' : 'AUTH_INVALID',
        reason: auth.reason ?? 'The saved credential was positively rejected (or expired) by the provider.',
      };
    }
    const missing = requirement.capabilities.filter((capability) => !matching.some((profile) => profile.capabilities.includes(capability)));
    return {
      action: 'capability-resolution',
      state: missing.length > 0 ? 'CONNECTED_MISSING_OPERATION' : 'DISCOVERY_FAILED',
      reason:
        missing.length > 0
          ? `A saved connection matches, but capability${missing.length > 1 ? 'ies' : ''} ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not registered. Resolve the operation (safe reads auto-register; writes need operation approval) — do NOT re-enter the credential.`
          : 'A saved connection matches and validates; the unresolved need is capability-level. Resolve the documented operation — do NOT re-enter the credential.',
    };
  }

  private rememberValidationTest(profile:ConnectionProfile,operation:ConnectionOperation,validationToken:string|undefined):void {
    if(operation.id==='validate')return;
    this.withProfile(profile.id,current=>{
      if(loadStoredKeys()[keyRef(profile.id)]?.trim()!==validationToken||current.baseUrl!==profile.baseUrl||JSON.stringify(current.auth)!==JSON.stringify(profile.auth))return;
      const initial=profile.operations.find(op=>op.id==='validate'),currentTest=current.operations.find(op=>op.id==='validate');
      if(JSON.stringify(initial)!==JSON.stringify(currentTest))return;
      current.operations=[...current.operations.filter(op=>op.id!=='validate'),{...operation,id:'validate',label:'Test connection'}];
    });
    try{const current=this.get(profile.id);if(current)this.syncGlobalSkill(current);}catch{/* The request outcome is already known. */}
  }

  async validate(id: string): Promise<ConnectionInvocationResult> {
    const profile = this.get(id);
    const validationToken = loadStoredKeys()[keyRef(id)]?.trim();
    if (!profile) throw new Error('Saved connection not found.');
    if (['brave', 'tavily'].includes(profile.provider) && profile.capabilities.includes('web.search')) {
      await this.webSearch(profile.id, 'Agent Gitu', 1);
      return { ok: true, status: 200, message: 'Search API is connected.' };
    }
    const candidates = profile.operations.filter(candidate => candidate.risk === 'read' && candidate.method === 'GET' && candidate.path !== '/' && !/(?:^|\/)(?:health|healthz|ready|version)(?:\/|$)/i.test(candidate.path));
    const ordered = [...candidates.filter(candidate => candidate.id === 'validate'),...candidates.filter(candidate => candidate.id !== 'validate')];
    const paths = new Set<string>();
    const usable = ordered.filter(candidate => {
      if (paths.has(candidate.path) || /[:{}]/.test(candidate.path)) return false;
      paths.add(candidate.path);
      return !profile.rejectedOperations?.some(rejected => rejected.method === 'GET' && rejected.path === candidate.path && !rejected.paramsHash);
    });
    if (!usable.length) throw new ConnectionInvocationError('not-run','Configure a documented authenticated API GET endpoint to verify this connection. Homepage, health and rejected routes cannot verify credentials. Correct the test with update_connection and validationOperationId; reuse the saved key.','CONFIG_INVALID');
    let result: ConnectionInvocationResult | undefined;
    let operation: ConnectionOperation | undefined;
    let rejectedAuthentication: ConnectionInvocationError | undefined;
    const attempts=usable.slice(0,3);
    for (const candidate of attempts) {
      try { result = await this.invoke(profile.id,candidate.id); operation = candidate; break; }
      catch (error) {
        if (!(error instanceof ConnectionInvocationError)) throw error;
        if (error.state === 'AUTH_INVALID' && error.outcome === 'sent-rejected') {
          // Verification endpoints can reject a token type that resource APIs
          // accept (for example, Cloudflare account tokens on the user API).
          // Try a different registered authenticated GET, never the same route.
          rejectedAuthentication ??= error;
          if (candidate !== attempts.at(-1)) {
            this.recordAuth(id, 'unknown', 'One API route rejected authentication; checking another registered authenticated read before requesting a replacement key.', validationToken);
            continue;
          }
        }
        if (error.authEvident) this.rememberValidationTest(profile,candidate,validationToken);
        if (error.state !== 'CONNECTED_MISSING_OPERATION' || candidate === attempts.at(-1)) {
          if (error.state === 'CONNECTED_MISSING_OPERATION' && rejectedAuthentication) {
            this.recordAuth(id, 'invalid', rejectedAuthentication.message, validationToken);
            throw rejectedAuthentication;
          }
          throw error;
        }
      }
    }
    if (!result || !operation) throw new Error('No registered API test succeeded.');
    if (typeof result.data === 'string' && /<(?:!doctype\s+html|html|head|body|form)\b/i.test(result.data)) {
      this.recordAuth(id, 'unknown', 'Validation returned a web/login page; an authenticated API endpoint is required.', validationToken);
      this.updateValidation(id, 'failed', validationToken);
      throw new ConnectionInvocationError('sent-rejected', 'Validation returned a web/login page. Configure an authenticated API GET endpoint; the credential has not been verified.', 'CONFIG_INVALID');
    }
    this.rememberValidationTest(profile,operation,validationToken);
    return result;
  }

  setValidationOperation(id: string, operationId: string): ConnectionProfileView {
    const profile=this.get(id), operation=profile?.operations.find(op=>op.id===operationId);
    if (!profile || !operation || operation.method!=='GET' || operation.risk!=='read' || operation.path==='/' || /[:{}]/.test(operation.path) || /(?:^|\/)(?:health|healthz|ready|version)(?:\/|$)/i.test(operation.path)) throw Error('Select a registered authenticated GET operation as the connection test.');
    if (profile.rejectedOperations?.some(rejected=>rejected.method==='GET'&&rejected.path===operation.path&&!rejected.paramsHash)) throw Error('This route was rejected. Register the corrected documented route before selecting it as the test.');
    return this.save({...profile,operations:[...profile.operations.filter(op=>op.id!=='validate'),{...operation,id:'validate',label:'Test connection'}]});
  }

  /** Retry stale negative evidence once, coalescing concurrent readers. Never replays a write. */
  async recheckAuthentication(id: string): Promise<void> {
    const profile = this.get(id), token = loadStoredKeys()[keyRef(id)]?.trim();
    if (!profile || !token || !['invalid', 'expired'].includes(profile.authState?.status ?? '')) return;
    const fingerprint = sha256(token), key = connectionFile() + ':' + id + ':' + fingerprint;
    const pending = authenticationRechecks.get(key);
    if (pending) return pending;
    const auth = profile.authState!;
    if ((!auth.credentialFingerprint || auth.credentialFingerprint === fingerprint) && Date.now() - Date.parse(auth.checkedAt ?? '') < AUTHENTICATION_RECHECK_MS) return;
    const work = this.validate(id).then(() => undefined).catch(error => {
      if (!(error instanceof ConnectionInvocationError) || !error.authEvident) throw error;
    });
    authenticationRechecks.set(key, work);
    try { await work; } finally { if (authenticationRechecks.get(key) === work) authenticationRechecks.delete(key); }
  }

  asPrerequisiteProvider(): PrerequisiteProvider {
    const registry = this;
    return {
      id: 'saved-connections',
      get capabilities(): Capability[] {
        return registry.list().flatMap((profile) =>
          profile.capabilities.map((capability) => ({
            id: capability,
            provider: profile.provider,
            actions: ['discover'],
            riskClass: 'read' as const,
          })),
        );
      },
      async resolveCapability(input: { providerHint?: string; capabilities: string[] }): Promise<ProviderCapabilityResult> {
        if (input.capabilities.length === 0) {
          return { status: 'unresolved', registeredReads: 0, awaitingApproval: [], summary: 'No capability was requested for resolution.' };
        }
        const hint = slug(input.providerHint ?? '', '');
        const candidates = registry
          .list()
          .filter(
            (profile) =>
              profile.hasCredential &&
              (hint ? [profile.id, profile.provider, slug(profile.label, '')].includes(hint) : input.capabilities.some((capability) => profile.capabilities.includes(capability))),
          );
        if (candidates.length === 0) {
          return { status: 'unresolved', registeredReads: 0, awaitingApproval: [], summary: 'No saved connection with a credential matches these capabilities.' };
        }
        if (candidates.length > 1) {
          return { status: 'needs-user', registeredReads: 0, awaitingApproval: [], summary: 'Multiple saved connections can meet this capability; the host routes the choice.' };
        }
        const profile = candidates[0]!;
        await registry.recheckAuthentication(profile.id);
        const check = registry.resolveConnectionOperation({
          connectionId: profile.id,
          capability: input.capabilities[0],
          riskLevel: 'read',
        });
        if (check.connectionValid === false && (check.state === 'AUTH_INVALID' || check.state === 'AUTH_EXPIRED')) {
          return {
            status: 'unresolved',
            registeredReads: 0,
            awaitingApproval: [],
            healthyConnection: false,
            summary: `Saved connection "${profile.label}" was positively rejected by the provider — reauthorization is required.`,
          };
        }
        let registeredReads = 0;
        const awaitingApproval: string[] = [];
        for (const capability of input.capabilities) {
          const outcome = check.capability === capability ? check : registry.resolveConnectionOperation({ connectionId: profile.id, capability, riskLevel: 'read' });
          if (outcome.resolution === 'discovered') registeredReads += 1;
          if (outcome.resolution === 'requires_approval') awaitingApproval.push(capability);
          if (outcome.resolution === 'insufficient_scope') awaitingApproval.push(`${capability}:insufficient-scope` as string);
        }
        return {
          status: 'resolved',
          healthyConnection: true,
          registeredReads,
          awaitingApproval,
          summary: `Validated saved connection "${profile.label}" for ${input.capabilities.join(', ')}${registeredReads > 0 ? `; registered ${registeredReads} documented read operation(s) under the existing credential.` : ''}${awaitingApproval.length > 0 ? `; ${awaitingApproval.length} write capability(ies) still need operation approval.` : ''} Its credential remains private.`,
        };
      },
      async discover(input: ProviderRecoveryInput): Promise<ProviderRecoveryResult> {
        const requirement = registry.requirementFor(input.prerequisite);
        const matches = registry.list().filter((profile) => profile.hasCredential && profileMatches(profile, requirement));
        if (matches.length === 0) return { status: 'unresolved', summary: 'No compatible saved connection is configured.' };
        if (matches.length > 1) {
          const checks = await Promise.allSettled(
            matches.slice(0, 6).map(async (profile) => {
              await registry.validate(profile.id);
              return profile;
            }),
          );
          const usable = checks.flatMap((check) => (check.status === 'fulfilled' ? [check.value] : []));
          if (usable.length === 0) return { status: 'unresolved', summary: 'Matching saved connections could not be validated.' };
          if (usable.length === 1)
            return {
              status: 'resolved',
              source: 'existing-resource',
              reference: usable[0]!.id,
              summary: `Validated saved connection "${usable[0]!.label}"; other matching accounts were unavailable. Its credential remains private.`,
            };
          return {
            status: 'needs-user',
            summary: 'More than one validated saved connection can meet this prerequisite.',
            candidates: usable.map((profile) => ({ id: profile.id, label: profile.label })),
          };
        }
        const profile = matches[0]!;
        try {
          await registry.validate(profile.id);
          return {
            status: 'resolved',
            source: 'existing-resource',
            reference: profile.id,
            summary: `Validated saved connection "${profile.label}" for ${requirement.description}; its credential remains private.`,
          };
        } catch (error) {
          return { status: 'unresolved', summary: `Saved connection "${profile.label}" could not be validated: ${(error as Error).message}` };
        }
      },
    };
  }
}

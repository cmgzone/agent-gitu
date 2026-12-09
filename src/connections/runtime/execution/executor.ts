import { randomBytes } from 'node:crypto';
import type { Capability, CapabilityInput } from '../model/capability.js';
import { normalizeHttpFailure, normalizeTransportError, type SemanticError } from '../model/errors.js';
import type { ExecutionOutcome } from '../model/verification.js';
import { deepScrub, scrub, type CredentialBroker } from '../credentials/credential-broker.js';
import { operationFingerprint, type FingerprintContext } from './fingerprint.js';

/**
 * The UniversalExecutor. It receives a capability (never a protocol object),
 * a connection id, and resolved semantic parameters. Credentials come ONLY
 * from the mandatory broker; the executor filters parameters to the
 * capability's declared inputs so invented fields never reach the wire.
 * Every byte the external system returns is scrubbed against the broker's
 * secret list BEFORE it becomes model-visible data, trace or error detail —
 * a hostile provider that echoes the credential cannot leak it.
 */

export interface McpTransport {
  callTool(tool: string, args: Record<string, unknown>): Promise<{ status: number; data: unknown }>;
}

export interface ExecutorOptions {
  connectionId: string;
  baseUrl: string;
  /** Mandatory: the only component allowed to touch credentials. */
  broker: CredentialBroker;
  fetchImpl?: typeof fetch;
  graphqlEndpoint?: string;
  mcpTransport?: McpTransport;
}

function randomSuffix(): string {
  return randomBytes(3).toString('hex');
}

/** Providers that accept the TCP connection but never respond must not hang
 * the invocation (and its verification read-back) indefinitely; every other
 * network path in the codebase uses ~15 s caps. */
const HTTP_TIMEOUT_MS = 15_000;

/** GraphQL field/input names must match [_A-Za-z][_0-9A-Za-z]*. */
function safeGraphQlName(name: string): string {
  const sanitized = name.replace(/[^_A-Za-z0-9]/g, '_').replace(/^([^_A-Za-z])/, '_$1');
  return /^[A-Za-z_]/.test(sanitized) ? sanitized : `_${sanitized}`;
}

/** Inline a value as a syntactically valid GraphQL input literal. The old
 * implementation inlined raw JSON.stringify output — String literals where an
 * enum input is expected and quoted-key object literals are both parse
 * errors, so capabilities with enum/object inputs could never execute. */
function graphqlLiteral(value: unknown, input?: CapabilityInput): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string') {
    // Schema-declared enums arrive as strings and must be inlined unquoted.
    if (input?.enumValues && input.enumValues.includes(value)) return value;
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => graphqlLiteral(item)).join(', ')}]`;
  if (typeof value === 'object') {
    return `{ ${Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${safeGraphQlName(key)}: ${graphqlLiteral(item)}`)
      .join(', ')} }`;
  }
  return 'null';
}

export class UniversalExecutor {
  constructor(private options: ExecutorOptions) {
    if (!options.broker) throw new Error('UniversalExecutor requires a CredentialBroker — execution without broker-mediated credentials is forbidden.');
  }

  /**
   * Fill generated inputs (e.g. resource names) that the planner left open,
   * and drop any parameter the capability does not declare.
   */
  static prepareParams(capability: Capability, params: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const input of capability.inputs) {
      let value = params[input.externalName];
      if ((value === undefined || value === '') && input.required && input.resolution === 'generated') {
        value = `gitu-${capability.semanticTarget?.id ?? 'resource'}-${randomSuffix()}`;
      }
      if (value !== undefined && value !== '') out[input.externalName] = value;
    }
    return out;
  }

  static missingRequired(capability: Capability, params: Record<string, unknown>): CapabilityInput[] {
    return capability.inputs.filter((input) => {
      if (!input.required) return false;
      if (input.resolution === 'generated') return false;
      const value = params[input.externalName];
      return value === undefined || value === '';
    });
  }

  async execute(capability: Capability, params: Record<string, unknown>, ctx: FingerprintContext): Promise<ExecutionOutcome> {
    const fingerprint = operationFingerprint(capability, params, ctx);
    const prepared = UniversalExecutor.prepareParams(capability, params);
    const missing = UniversalExecutor.missingRequired(capability, prepared);
    if (missing.length > 0) {
      return {
        ok: false,
        status: 0,
        executionConfidence: 0,
        fingerprint,
        trace: `capability ${capability.id} not executed — missing required inputs: ${missing.map((m) => m.externalName).join(', ')}`,
        error: { category: 'VALIDATION', retryable: false, operationValid: 'unknown', suspectedCause: ['prerequisite resolution incomplete — resolve missing inputs first'], detail: `missing: ${missing.map((m) => m.externalName).join(', ')}` },
      };
    }
    const operation = capability.externalOperation;
    try {
      if (operation.protocol === 'rest') return await this.executeRest(capability, operation, prepared, fingerprint);
      if (operation.protocol === 'graphql') return await this.executeGraphQl(capability, operation, prepared, fingerprint);
      return await this.executeMcp(capability, prepared, fingerprint);
    } catch (error) {
      const semantic = normalizeTransportError((error as Error).message);
      return { ok: false, status: 0, executionConfidence: 0, fingerprint, trace: `capability ${capability.id} transport failure`, error: semantic };
    }
  }

  private async authenticatedHeaders(): Promise<{ headers: Record<string, string>; secrets: string[] }> {
    const auth = await this.options.broker.authFor(this.options.connectionId);
    return { headers: { ...auth.headers, 'content-type': 'application/json' }, secrets: auth.secrets };
  }

  private buildUrl(capability: Capability, pathTemplate: string, params: Record<string, unknown>): { url: string; query: Record<string, unknown>; body: Record<string, unknown> } {
    const query: Record<string, unknown> = {};
    const body: Record<string, unknown> = {};
    const filled = pathTemplate.replace(/\{([^}]+)\}/g, (_match, name: string) => {
      const input = capability.inputs.find((i) => i.externalName === name);
      const value = input ? params[name] : undefined;
      if (value === undefined) throw new Error(`Path parameter "${name}" has no resolved value.`);
      return encodeURIComponent(String(value));
    });
    for (const input of capability.inputs) {
      const value = params[input.externalName];
      if (value === undefined) continue;
      if (input.location === 'query') query[input.externalName] = value;
      if (input.location === 'body') body[input.externalName] = value;
    }
    const search = new URLSearchParams(Object.entries(query).map(([k, v]): [string, string] => [k, String(v)]));
    const url = `${this.options.baseUrl.replace(/\/+$/, '')}${filled}${search.size > 0 ? `?${search.toString()}` : ''}`;
    return { url, query, body };
  }

  private async executeRest(capability: Capability, operation: Extract<Capability['externalOperation'], { protocol: 'rest' }>, params: Record<string, unknown>, fingerprint: string): Promise<ExecutionOutcome> {
    const { url, body } = this.buildUrl(capability, operation.pathTemplate, params);
    const { headers, secrets } = await this.authenticatedHeaders();
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(url, { method: operation.method, headers, body: operation.method === 'GET' || operation.method === 'DELETE' || Object.keys(body).length === 0 ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const text = await response.text();
    const safeText = scrub(text, secrets);
    let data: unknown;
    try {
      data = safeText ? JSON.parse(safeText) : undefined;
    } catch {
      data = safeText.slice(0, 2000);
    }
    const trace = scrub(`REST ${operation.method} ${url}${Object.keys(body).length > 0 ? ` body=${JSON.stringify(body)}` : ''}`, secrets);
    if (response.ok) return { ok: true, status: response.status, executionConfidence: 1.0, data, fingerprint, trace };
    const error = normalizeHttpFailure(response.status, safeText);
    return { ok: false, status: response.status, executionConfidence: 0, data, fingerprint, trace, error };
  }

  private async executeGraphQl(capability: Capability, operation: Extract<Capability['externalOperation'], { protocol: 'graphql' }>, params: Record<string, unknown>, fingerprint: string): Promise<ExecutionOutcome> {
    const endpoint = this.options.graphqlEndpoint ?? this.options.baseUrl;
    const { headers, secrets } = await this.authenticatedHeaders();
    const args = Object.entries(params)
      .map(([name, value]) => `${safeGraphQlName(name)}: ${graphqlLiteral(value, capability.inputs.find((input) => input.externalName === name))}`)
      .join(', ');
    const selections = capability.outputs.length > 0 ? capability.outputs.map((o) => o.externalName).join(' ') : '__typename';
    const query = `${operation.operationType} { ${operation.field}${args ? `(${args})` : ''} { ${selections} } }`;
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(endpoint, { method: 'POST', headers, body: JSON.stringify({ query, variables: {} }), redirect: 'error', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const text = await response.text();
    const safeText = scrub(text, secrets);
    let payload: { data?: unknown; errors?: { message?: string }[] } | undefined;
    try {
      payload = JSON.parse(safeText) as typeof payload;
    } catch {
      payload = undefined;
    }
    const trace = scrub(`GraphQL ${operation.operationType} ${operation.field} endpoint=${endpoint}`, secrets);
    if (response.ok && payload?.data && (!payload.errors || payload.errors.length === 0)) {
      return { ok: true, status: response.status, executionConfidence: 1.0, data: payload.data, fingerprint, trace };
    }
    const error = payload?.errors?.length ? normalizeHttpFailure(response.status || 500, payload.errors.map((e) => e.message ?? '').join('; ')) : normalizeHttpFailure(response.status, safeText);
    return { ok: false, status: response.status, executionConfidence: 0, data: payload?.data, fingerprint, trace, error };
  }

  private async executeMcp(capability: Capability, params: Record<string, unknown>, fingerprint: string): Promise<ExecutionOutcome> {
    const operation = capability.externalOperation as Extract<Capability['externalOperation'], { protocol: 'mcp' }>;
    if (!this.options.mcpTransport) {
      return { ok: false, status: 0, executionConfidence: 0, fingerprint, trace: `MCP tool ${operation.tool} not executed — no MCP transport configured`, error: { category: 'TRANSPORT', retryable: false, operationValid: 'yes', suspectedCause: ['no MCP transport bound to this connection'] } };
    }
    // The broker stays mandatory even for self-authenticating transports: its
    // secret list redacts anything the tool result echoes back.
    const { secrets } = await this.authenticatedHeaders();
    const result = await this.options.mcpTransport.callTool(operation.tool, params);
    const data = deepScrub(result.data, secrets);
    if (result.status >= 200 && result.status < 300) {
      return { ok: true, status: result.status, executionConfidence: 1.0, data, fingerprint, trace: `MCP tool ${operation.tool}` };
    }
    const error = normalizeHttpFailure(result.status);
    return { ok: false, status: result.status, executionConfidence: 0, data, fingerprint, trace: `MCP tool ${operation.tool}`, error };
  }
}

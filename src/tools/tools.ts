import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { SubAgentJob } from '../agent/subagent.js';
import type { ProjectGuard } from '../guard/project-guard.js';
import type { LspManager } from '../lsp/manager.js';
import type { McpManager } from '../mcp/client.js';
import type { MemoryStore } from '../memory/memory-store.js';
import type { SkillSelectionContext, SkillStore } from '../skills/skills.js';
import type { CriterionSpec, MemoryRetrievalContext, SpecialistHandoff, ToolResult } from '../types.js';
import { errorSignature, excerpt, sha256 } from '../util.js';
import { normalizeUrl, type BrowserBridge } from '../browser/browser.js';
import { collectBrowserEvidence, collectViewportEvidence, formatBrowserEvidence, formatResponsiveEvidence, resolveSingleViewport, resolveViewports, VIEWPORT_PRESETS } from '../browser/evidence.js';
import { ConnectionRegistry, normalizeConnectionDocumentationUrl, fetchWithApiTransport, type ConnectionOperation } from '../connections/connections.js';
import { connectionResponses, type ConnectionResponseQuery } from '../connections/response-data.js';
import type { ConnectedAppsProvider } from '../connections/provider.js';
import { commandTimeout, commandWaitMs, deadline, pollWaitMs } from './command-timeout.js';
import { diffFileContents, formatDiffBlock, formatLineCounts } from './diff.js';
import { SearchMatcher } from './search-matcher.js';
import { readSearchText } from './search-text.js';
import { isGeneratedIndexDirectory } from '../context/generated-directory.js';
import { readRuntimeSelection } from '../workspace/runtime-selection.js';
import { getVault } from '../vault/vault.js';
import { formatSessionSearchResult, SessionSearchIndex, type SessionSearchSource } from '../memory/session-search.js';
import { formatExecuteCodeResult, runExecuteCode, type ExecuteCodeOptions } from './code-execution.js';
import type { CoworkStore } from '../cowork/store.js';
import {
  getPersonalVault,
  isSafeFillUrl,
  siteMatchesUrl,
  type PersonalVaultCategory,
  type PersonalVaultPolicy,
} from '../vault/personal-vault.js';

export interface ToolContext {
  appManagement?: (params: Record<string, unknown>, actor: { agentId: string; conversationId?: string }) => Promise<ToolResult>;
  onComputerLocation?: (location: 'host' | 'private') => void;
  connectionResponseScope?: string;
  authorizeTool?: (tool: string, params: Record<string, unknown>) => Promise<ToolResult | undefined>;
  toolDidExecute?: (tool: string, params: Record<string, unknown>, result: ToolResult) => void;
  externalHeaders?: (tool: string, params: Record<string, unknown>) => Record<string, string>;
  externalArguments?: (tool: string, params: Record<string, unknown>) => Record<string, unknown>;
  missionSessionLimit?: () => number;
  signal?: AbortSignal;
  guard: ProjectGuard;
  cwd: string;
  skills?: SkillStore;
  /** Project memory store — lets the agent inspect and manage what it has learned. */
  memory?: MemoryStore;
  /** Visibility/isolation context applied to every memory read through the tool
   *  (the main agent never sees specialist-private memories and vice versa). */
  memoryContext?: MemoryRetrievalContext;
  /** Runtime capabilities available to skill requirement validation. */
  skillContext?: SkillSelectionContext;
  mcp?: McpManager;
  connections?: ConnectionRegistry;
  connectedApps?: ConnectedAppsProvider;
  browser?: BrowserBridge;
  /** Safe runtime identity only; never page contents, cookies or profile access. */
  computerContext?: (conversationId?: string) => string;
  /** Zero-Docker native laptop screen viewer & input engine when running on the user's computer. */
  hostDesktop?: import('../cowork/host-desktop.js').HostDesktopManager;
  /** Optional owner-authorized GUI handoff; undefined keeps the assigned desktop. */
  sharedBrowserTool?: (tool: string, params: Record<string, unknown>, signal?: AbortSignal, conversationId?: string) => Promise<ToolResult | undefined>;
  lsp?: LspManager;
  delegate?: DelegateFn;
  delegateBackground?: BackgroundDelegateFn;
  backgroundAgentStatus?: BackgroundAgentStatusFn;
  backgroundCommands?: BackgroundCommandRegistry;
}

export interface DelegateSpec {
  agent: string;
  task: string;
  criteria?: (string | CriterionSpec)[];
  /** Parent-generated, bounded starting context for a specialist. */
  handoff?: SpecialistHandoff;
  /** Wake a paused specialist in its preserved worktree. */
  resume?: { jobId: string; note?: string; allowSkillRecovery?: boolean };
}
export type DelegateFn = (specs: DelegateSpec[]) => Promise<{ agent: string; task: string; ok: boolean; summary: string; filesChanged?: string[] }[]>;
export type BackgroundDelegateFn = (specs: DelegateSpec[]) => SubAgentJob[];
export type BackgroundAgentStatusFn = (ids?: string[]) => SubAgentJob[];

export const KNOWN_TOOL_NAMES = new Set([
  'create_document',
  'schedule_manage',
  'read_file',
  'write_file',
  'apply_edit',
  'list_files',
  'search_files',
  'web_fetch',
  'web_search',
  'browse',
  // Compatibility alias used by the bundled browser skill and by models that
  // naturally call the capability by its advertised name.
  'browser',
  'delegate',
  'agent_status',
  'list_skills',
  'create_skill',
  'update_skill',
  'memory',
  'list_mcp',
  'configure_mcp',
  'list_connections',
  'connection_read',
  'inspect_connection_response',
  'update_connection',
  'vault_list',
  'vault_fill',
  'use_skill',
  'use_skill_reference',
  'run_command',
  'execute_code',
  'session_search',
  'lsp_diagnostics',
  'lsp_definition',
  'lsp_references',
  'lsp_hover',
  'lsp_symbols',
]);

const BROWSER_TOOL_NAMES = new Set(['browse', 'browser']);

/**
 * Parser-known tools are not necessarily provisioned by the current host.
 * Keep capability advertising derived from the same registry that dispatches
 * actions so a skill can never be declared usable while its tool is absent.
 */
export function runtimeToolNames(browserAvailable: boolean): string[] {
  return [...KNOWN_TOOL_NAMES].filter((name) => browserAvailable || !BROWSER_TOOL_NAMES.has(name));
}

export const MAX_FILE_BYTES = Infinity;
const MAX_LIST_ENTRIES = Infinity;
const MAX_SEARCH_MATCHES = Infinity;
/** Reads are unrestricted unless the caller requests a range or maxChars. */
export const MAX_READ_OUTPUT_CHARS = Infinity;

const STDERR_FAIL_RE =
  /(is not recognized as|not recognized as the name of|CommandNotFoundException|ItemNotFoundException|The term ['"].*['"] is not recognized|No such file or directory|Permission denied|Access is denied|cannot find path)/i;

function fail(output: string): ToolResult {
  return { ok: false, output, errorSignature: errorSignature(output) };
}

export interface ToolValidationResult {
  valid: boolean;
  error?: string;
  schema?: string;
  correction?: string;
}

/** Compatibility for an unambiguous managed-job query. A job id plus the
 * single word "status" identifies runner management, not shell source. Keep
 * explicit action:run and every other shell command unchanged. */
export function normalizeCommandParams(params: Record<string, unknown>): Record<string, unknown> {
  if (params['action'] !== undefined || typeof params['command'] !== 'string' || params['command'].trim().toLowerCase() !== 'status' || typeof params['id'] !== 'string' || !/^cmd-\d+$/.test(params['id'].trim())) return params;
  const normalized: Record<string, unknown> = { ...params, action: 'status', id: params['id'].trim() };
  delete normalized['command'];
  return normalized;
}

export function validateToolParams(tool: string, params: unknown): ToolValidationResult {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return {
      valid: false,
      error: `Parameters must be a JSON object, but received ${params === null ? 'null' : typeof params}.`,
      schema: `${tool}({ ... })`,
      correction: `Provide a valid JSON object of named parameters.`,
    };
  }
  const p = tool === 'run_command' ? normalizeCommandParams(params as Record<string, unknown>) : params as Record<string, unknown>;

  const checkNonEmptyString = (name: string): string | undefined => {
    const val = p[name];
    if (val === undefined || val === null) return `Missing required parameter "${name}".`;
    if (typeof val !== 'string') return `Parameter "${name}" must be a string, but received ${typeof val}.`;
    if (val.trim() === '' || val.trim() === 'undefined' || val.trim() === 'null') {
      return `Parameter "${name}" cannot be empty or "undefined". Provide a real value.`;
    }
    return undefined;
  };

  switch (tool) {
    case 'read_file': {
      const err = checkNonEmptyString('path');
      if (err) {
        return {
          valid: false,
          error: err,
          schema: `read_file({ path: string, offset?: number, limit?: number, refresh?: boolean })`,
          correction: `Provide a valid file path string relative to the project root, e.g. read_file({ "path": "src/index.ts" }).`,
        };
      }
      if (p['refresh'] !== undefined && typeof p['refresh'] !== 'boolean') {
        return {
          valid: false,
          error: `Invalid "refresh" parameter (must be a boolean).`,
          schema: `read_file({ path: string, offset?: number, limit?: number, refresh?: boolean })`,
          correction: `Set "refresh": true only for a deliberate fresh confirmation of unchanged file content.`,
        };
      }
      return { valid: true };
    }
    case 'write_file': {
      const pathErr = checkNonEmptyString('path');
      if (pathErr) {
        return {
          valid: false,
          error: pathErr,
          schema: `write_file({ path: string, content: string, scratch?: boolean })`,
          correction: `Provide a valid file path string relative to the project root, e.g. write_file({ "path": "src/file.ts", "content": "..." }).`,
        };
      }
      if (typeof p['content'] !== 'string') {
        return {
          valid: false,
          error: `Missing or invalid "content" parameter (must be a string).`,
          schema: `write_file({ path: string, content: string, scratch?: boolean })`,
          correction: `Provide the full file content as a string.`,
        };
      }
      if (p['scratch'] !== undefined && typeof p['scratch'] !== 'boolean') {
        return {
          valid: false,
          error: `Invalid "scratch" parameter (must be a boolean).`,
          schema: `write_file({ path: string, content: string, scratch?: boolean })`,
          correction: `Set "scratch": true only for throwaway diagnostic files; omit it for real project files.`,
        };
      }
      return { valid: true };
    }
    case 'apply_edit': {
      const pathErr = checkNonEmptyString('path');
      if (pathErr) {
        return {
          valid: false,
          error: pathErr,
          schema: `apply_edit({ path: string, oldString: string, newString: string, replaceAll?: boolean })`,
          correction: `Provide a valid file path string relative to the project root.`,
        };
      }
      if (typeof p['oldString'] !== 'string' || !p['oldString']) {
        return {
          valid: false,
          error: `Missing or empty "oldString" parameter.`,
          schema: `apply_edit({ path: string, oldString: string, newString: string, replaceAll?: boolean })`,
          correction: `Provide the exact existing substring to replace.`,
        };
      }
      if (typeof p['newString'] !== 'string') {
        return {
          valid: false,
          error: `Missing or invalid "newString" parameter (must be a string).`,
          schema: `apply_edit({ path: string, oldString: string, newString: string, replaceAll?: boolean })`,
          correction: `Provide the replacement text as a string.`,
        };
      }
      return { valid: true };
    }
    case 'search_files': {
      const patternErr = checkNonEmptyString('pattern');
      if (patternErr) {
        return {
          valid: false,
          error: patternErr,
          schema: `search_files({ pattern: string, mode?: 'literal'|'regex', flags?: string, path?: string, include?: string[], exclude?: string[], maxResults?: number, contextLines?: number })`,
          correction: `Provide a non-empty search pattern, e.g. search_files({ "pattern": "export function" }) or search_files({ "pattern": "a.b", "mode": "literal" }).`,
        };
      }
      if (p['mode'] !== undefined && p['mode'] !== 'literal' && p['mode'] !== 'regex') {
        return {
          valid: false,
          error: 'mode must be "literal" or "regex"',
          schema: `search_files({ pattern: string, mode?: 'literal'|'regex', ... })`,
          correction: `Use mode "literal" for plain text or "regex" for patterns.`,
        };
      }
      if (p['flags'] !== undefined) {
        const f = String(p['flags']);
        if (f.replace(/[ims]/g, '') !== '') {
          return {
            valid: false,
            error: 'flags supports only the characters i, m, s',
            schema: `search_files({ pattern: string, flags?: string /* i, m, s */ })`,
            correction: `e.g. flags "i" (ignore case), "s" (dot crosses lines), "im".`,
          };
        }
      }
      for (const key of ['include', 'exclude'] as const) {
        if (p[key] !== undefined && (!Array.isArray(p[key]) || (p[key] as unknown[]).some((g) => typeof g !== 'string'))) {
          return {
            valid: false,
            error: `${key} must be an array of glob strings`,
            schema: `search_files({ pattern: string, ${key}?: string[] })`,
            correction: `e.g. ${key}: ["**/*.py", "*.md"].`,
          };
        }
      }
      if (p['includeGenerated'] !== undefined && typeof p['includeGenerated'] !== 'boolean') {
        return { valid: false, error: 'includeGenerated must be a boolean', schema: 'search_files({ pattern: string, includeGenerated?: boolean })', correction: 'Set includeGenerated:true only when generated application packages are part of the requested search.' };
      }
      for (const key of ['maxResults', 'contextLines'] as const) {
        if (p[key] !== undefined && (typeof p[key] !== 'number' || !Number.isFinite(p[key] as number))) {
          return {
            valid: false,
            error: `${key} must be a number`,
            schema: `search_files({ pattern: string, ${key}?: number })`,
            correction: `e.g. ${key}: 10.`,
          };
        }
      }
      return { valid: true };
    }
    case 'list_files': {
      return { valid: true };
    }
    case 'run_command': {
      const action = p['action'] === undefined ? 'run' : String(p['action']);
      const schema = `run_command({ action?: "run"|"status"|"stop", command?: string, cwd?: string, timeoutMs?: number, waitMs?: number, background?: boolean, startupWaitMs?: number, id?: string })`;
      if (!['run', 'status', 'stop'].includes(action)) {
        return {
          valid: false,
          error: `Parameter "action" must be "run", "status" or "stop".`,
          schema,
          correction: `Run with {"command":"npm test"}, check with {"action":"status","id":"cmd-3"}, stop with {"action":"stop","id":"cmd-3"}.`,
        };
      }
      if (action === 'run') {
        const cmdErr = checkNonEmptyString('command');
        if (cmdErr) {
          return {
            valid: false,
            error: cmdErr,
            schema,
            correction: `Provide a valid command string to run, e.g. run_command({ "command": "npm test" }).`,
          };
        }
      }
      if (action === 'stop') {
        const idErr = checkNonEmptyString('id');
        if (idErr) {
          return {
            valid: false,
            error: idErr,
            schema,
            correction: `Use the job id from a RUNNING result, e.g. run_command({ "action": "stop", "id": "cmd-3" }).`,
          };
        }
      }
      if (p['background'] !== undefined && typeof p['background'] !== 'boolean') {
        return {
          valid: false,
          error: `Parameter "background" must be a boolean.`,
          schema,
          correction: `Use background:true only for a long-running server or watcher.`,
        };
      }
      if (p['startupWaitMs'] !== undefined && (typeof p['startupWaitMs'] !== 'number' || !Number.isFinite(p['startupWaitMs'] as number))) {
        return {
          valid: false,
          error: `Parameter "startupWaitMs" must be a finite number.`,
          schema,
          correction: `Provide a startup grace period in milliseconds, e.g. 1500.`,
        };
      }
      if (p['waitMs'] !== undefined && (typeof p['waitMs'] !== 'number' || !Number.isFinite(p['waitMs'] as number))) {
        return {
          valid: false,
          error: `Parameter "waitMs" must be a finite number.`,
          schema,
          correction: `waitMs is how long the call waits for a terminal state before answering with a RUNNING status; 0 waits for it (or, for a status poll, answers immediately).`,
        };
      }
      return { valid: true };
    }
    case 'web_search': {
      const error = checkNonEmptyString('query');
      if (error) return { valid: false, error, schema: 'web_search({query:string,count?:number,connectionId?:string,country?:string,language?:string,page?:number})' };
      if (p['count'] !== undefined && (!Number.isInteger(p['count']) || Number(p['count']) < 1 || Number(p['count']) > 20))
        return { valid: false, error: 'count must be an integer from 1 to 20.' };
      if (p['page'] !== undefined && (!Number.isInteger(p['page']) || Number(p['page']) < 1))
        return { valid: false, error: 'page must be a positive integer.' };
      if (p['country'] !== undefined && typeof p['country'] !== 'string')
        return { valid: false, error: 'country must be a string (e.g. "us" or "ke").' };
      if (p['language'] !== undefined && typeof p['language'] !== 'string')
        return { valid: false, error: 'language must be a string (e.g. "en").' };
      return { valid: true };
    }
    case 'web_fetch': {
      const urlErr = checkNonEmptyString('url');
      if (urlErr) {
        return {
          valid: false,
          error: urlErr,
          schema: `web_fetch({ url: string, maxChars?: number, render?: boolean })`,
          correction: `Provide a valid http:// or https:// URL.`,
        };
      }
      return { valid: true };
    }
    case 'create_skill': {
      const nameErr = checkNonEmptyString('name');
      const instErr = checkNonEmptyString('instructions');
      const descriptionErr = checkNonEmptyString('description');
      if (nameErr || instErr || descriptionErr) {
        return {
          valid: false,
          error: nameErr ?? instErr ?? descriptionErr,
          schema: `create_skill({ name: string, description: string, instructions: string, global?: boolean })`,
          correction: `Provide a non-empty name, description, and instructions for the skill.`,
        };
      }
      return { valid: true };
    }
    case 'memory': {
      const MEMORY_ACTIONS = ['list', 'search', 'promote', 'verify', 'archive', 'record_verified', 'promote_scope'] as const;
      const action = String(p['action'] ?? '');
      if (!(MEMORY_ACTIONS as readonly string[]).includes(action)) {
        return {
          valid: false,
          error: `memory action must be one of: ${MEMORY_ACTIONS.join(', ')}.`,
          schema: `memory({ action: 'list'|'search'|'promote'|'verify'|'archive'|'record_verified'|'promote_scope', ... })`,
          correction: `Inspect memories first with action "list" or "search". Success patterns are NOT agent-callable — they form only from verified task completions.`,
        };
      }
      const idActions = ['promote', 'verify', 'archive', 'promote_scope'];
      if (idActions.includes(action)) {
        const idErr = checkNonEmptyString('id');
        if (idErr) {
          return {
            valid: false,
            error: idErr,
            schema: `memory({ action: '${action}', id: string, ... })`,
            correction: `Inspect memories with action "list" first to get their ids.`,
          };
        }
      }
      if (action === 'promote') {
        const to = String(p['to'] ?? 'verified');
        if (to !== 'verified' && to !== 'durable') {
          return {
            valid: false,
            error: `promote "to" must be "verified" or "durable" (received "${to}").`,
            schema: `memory({ action: 'promote', id: string, to: 'verified'|'durable', evidence?: string })`,
          };
        }
        const durableEvidenceErr = to === 'durable' ? checkNonEmptyString('evidence') : undefined;
        if (durableEvidenceErr) {
          return {
            valid: false,
            error: 'promoting to durable requires evidence — durable knowledge must carry its support.',
            schema: `memory({ action: 'promote', id: string, to: 'durable', evidence: string })`,
          };
        }
      }
      if (action === 'promote_scope') {
        const to = String(p['to'] ?? '');
        if (!['agent', 'mission', 'project', 'global'].includes(to)) {
          return {
            valid: false,
            error: `promote_scope "to" must be one of: agent, mission, project, global.`,
            schema: `memory({ action: 'promote_scope', id: string, to: 'agent'|'mission'|'project'|'global', reason?: string })`,
          };
        }
      }
      if (action === 'search' && checkNonEmptyString('query')) {
        return {
          valid: false,
          error: 'query is required.',
          schema: `memory({ action: 'search', query: string, limit?: number })`,
        };
      }
      if (action === 'record_verified') {
        const claimErr = checkNonEmptyString('claim');
        const scopeErr = checkNonEmptyString('scope');
        const typeErr = checkNonEmptyString('type');
        const evErr = checkNonEmptyString('evidence');
        if (claimErr || scopeErr || typeErr || evErr) {
          return {
            valid: false,
            error: claimErr ?? scopeErr ?? typeErr ?? evErr,
            schema: `memory({ action: 'record_verified', type: string, claim: string, scope: string, evidence: string, replaces?: string[] })`,
            correction: `A verified replacement requires evidence — unsupported model claims can never replace an existing memory.`,
          };
        }
        if (p['replaces'] !== undefined && (!Array.isArray(p['replaces']) || p['replaces'].some((r) => typeof r !== 'string' || !r.trim()))) {
          return { valid: false, error: 'replaces must be an array of memory ids.', schema: `memory({ action: 'record_verified', ..., replaces: string[] })` };
        }
      }
      return { valid: true };
    }
    case 'update_skill':
    case 'configure_mcp':
    case 'update_connection': {
      const identity = tool === 'update_connection' ? 'connectionId' : 'name';
      const nameErr = checkNonEmptyString(identity);
      if (nameErr)
        return {
          valid: false,
          error: nameErr,
          correction: `Use ${tool === 'update_connection' ? 'list_connections' : tool === 'update_skill' ? 'list_skills' : 'list_mcp'} to inspect existing names and values first.`,
        };
      const fields = tool === 'update_skill' ? ['description', 'instructions'] : tool === 'configure_mcp' ? ['command'] : ['label', 'documentationUrl'];
      for (const field of fields) {
        if (p[field] !== undefined) {
          const err = checkNonEmptyString(field);
          if (err) return { valid: false, error: err };
        }
      }
      if (tool === 'configure_mcp') {
        if (p['args'] !== undefined && (!Array.isArray(p['args']) || p['args'].some((arg) => typeof arg !== 'string')))
          return { valid: false, error: 'args must be an array of strings.' };
        if (p['global'] !== undefined && typeof p['global'] !== 'boolean') return { valid: false, error: 'global must be a boolean.' };
        if (p['env'] !== undefined)
          return { valid: false, error: 'Configure credentials through secure settings. configure_mcp preserves the saved environment without exposing it.' };
      }
      if (tool === 'update_connection' && Object.keys(p).some((key) => !['connectionId', 'label', 'documentationUrl', 'operations', 'discoverCapabilities', 'validationOperationId'].includes(key)))
        return {
          valid: false,
          error:
            'Update label, documentationUrl, documented operations or discoverCapabilities. Endpoint and credentials use the secure connection form.',
        };
      if (tool === 'update_connection' && p['operations'] !== undefined && !Array.isArray(p['operations'])) return { valid: false, error: 'operations must be an array.' };
      if (tool === 'update_connection' && p['discoverCapabilities'] !== undefined && typeof p['discoverCapabilities'] !== 'boolean') return { valid: false, error: 'discoverCapabilities must be a boolean.' };
      if (tool === 'update_connection' && p['validationOperationId'] !== undefined && (typeof p['validationOperationId'] !== 'string' || !p['validationOperationId'].trim())) return {valid:false,error:'validationOperationId must name a registered GET operation.'};
      if (tool !== 'configure_mcp' && !fields.some((field) => p[field] !== undefined) && !(tool === 'update_connection' && (p['operations'] !== undefined || p['discoverCapabilities'] === true || p['validationOperationId'] !== undefined)))
        return { valid: false, error: `Provide at least one field to update: ${fields.join(', ')}.` };
      return { valid: true };
    }
    case 'use_skill': {
      const nameErr = checkNonEmptyString('name');
      if (nameErr) {
        return {
          valid: false,
          error: nameErr,
          schema: `use_skill({ name: string })`,
          correction: `Provide the name of an existing skill to use.`,
        };
      }
      return { valid: true };
    }
    case 'use_skill_reference': {
      const skillErr = checkNonEmptyString('skill');
      const pathErr = checkNonEmptyString('path');
      if (skillErr || pathErr) {
        return {
          valid: false,
          error: skillErr ?? pathErr ?? 'skill and path are required',
          schema: `use_skill_reference({ skill: string, path: string })`,
          correction: `Provide a loaded skill name and a relative path below its references directory.`,
        };
      }
      return { valid: true };
    }
    case 'browse':
    case 'browser': {
      const BROWSER_ACTIONS = ['navigate', 'back', 'forward', 'reload', 'screenshot', 'evidence', 'resize', 'viewport', 'set_viewport', 'click', 'hover', 'scroll', 'type', 'fill', 'select', 'press', 'wait'] as const;
      const action = p['action'] === undefined ? (p['url'] !== undefined ? 'navigate' : 'screenshot') : String(p['action']);
      if (!BROWSER_ACTIONS.includes(action as (typeof BROWSER_ACTIONS)[number])) {
        return {
          valid: false,
          error: `Unknown browse action "${action}".`,
          schema: `browse({ action: string, url?: string, selector?: string, viewport?: string, width?: number, height?: number, x?: number, y?: number, ... })`,
          correction: `Use one of: ${BROWSER_ACTIONS.join(', ')}.`,
        };
      }
      if (action === 'resize' || action === 'viewport' || action === 'set_viewport') {
        if (!resolveSingleViewport(p)) {
          const presetNames = Object.keys(VIEWPORT_PRESETS).join('|');
          return {
            valid: false,
            error: `browse ${action} requires a valid device preset ("viewport"/${presetNames} or "WxH") or numeric "width" (240–3840) and "height" (240–2160).`,
            schema: `browse({ action: "resize", viewport?: "${presetNames}" | "390x844", width?: number, height?: number })`,
            correction: `Pass e.g. browse({ "action": "resize", "viewport": "mobile" }) or browse({ "action": "resize", "width": 390, "height": 844 }).`,
          };
        }
      }
      if (action === 'navigate') {
        const urlErr = checkNonEmptyString('url');
        if (urlErr) {
          return {
            valid: false,
            error: urlErr,
            schema: `browse({ action: "navigate", url: string })`,
            correction: `Provide the URL to navigate to, e.g. browse({ "action": "navigate", "url": "https://example.com" }).`,
          };
        }
      }
      if (action === 'type' || action === 'fill') {
        const textErr = checkNonEmptyString('text');
        if (textErr) {
          return {
            valid: false,
            error: textErr,
            schema: `browse({ action: "${action}", ${action === 'fill' ? 'selector: string, ' : ''}text: string })`,
            correction: `Provide the text to type as a non-empty string.`,
          };
        }
        if (action === 'fill') {
          const selErr = checkNonEmptyString('selector');
          if (selErr) {
            return {
              valid: false,
              error: selErr,
              schema: `browse({ action: "fill", selector: string, text: string })`,
              correction: `Provide the CSS selector of the field to fill.`,
            };
          }
        }
      }
      if (action === 'click' && p['selector'] === undefined) {
        const x = Number(p['x'] ?? Number.NaN);
        const y = Number(p['y'] ?? Number.NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          return {
            valid: false,
            error: `browse click requires a "selector" or numeric "x" and "y".`,
            schema: `browse({ action: "click", selector?: string, x?: number, y?: number })`,
            correction: `Provide either a CSS selector or numeric coordinates.`,
          };
        }
      }
      return { valid: true };
    }
    case 'delegate': {
      const tasks = p['tasks'];
      if (Array.isArray(tasks)) {
        if (tasks.length === 0) {
          return {
            valid: false,
            error: `"tasks" array cannot be empty.`,
            schema: `delegate({ tasks: [{ agent: string, task: string }] })`,
            correction: `Provide at least one { agent, task } entry.`,
          };
        }
        for (const t of tasks) {
          const entry = (t ?? {}) as Record<string, unknown>;
          if (typeof entry['agent'] !== 'string' || !entry['agent'].trim() || typeof entry['task'] !== 'string' || !entry['task'].trim()) {
            return {
              valid: false,
              error: `Each delegate task needs non-empty string "agent" and "task" fields.`,
              schema: `delegate({ tasks: [{ agent: string, task: string }] })`,
              correction: `Provide a registered specialist agent name and a task description for every entry.`,
            };
          }
        }
        return { valid: true };
      }
      const agentErr = checkNonEmptyString('agent');
      const taskErr = checkNonEmptyString('task');
      if (agentErr || taskErr) {
        return {
          valid: false,
          error: agentErr ?? taskErr,
          schema: `delegate({ agent: string, task: string }) or delegate({ tasks: [{ agent: string, task: string }] })`,
          correction: `Provide a registered specialist agent name and a task description.`,
        };
      }
      return { valid: true };
    }
    case 'agent_status': {
      if (p['id'] !== undefined && typeof p['id'] !== 'string') {
        return {
          valid: false,
          error: `Parameter "id" must be a string when provided.`,
          schema: `agent_status({ id?: string })`,
          correction: `Provide a background agent job id string, or omit it to list all agents.`,
        };
      }
      return { valid: true };
    }
    case 'list_skills':
    case 'list_mcp':
    case 'list_connections':
    case 'vault_list':
    case 'session_search':
      return { valid: true };
    case 'execute_code': {
      const codeErr = checkNonEmptyString('code');
      if (codeErr) {
        return {
          valid: false,
          error: codeErr,
          schema: `execute_code({ code: string, timeoutMs?: number, maxToolCalls?: number })`,
          correction: 'Provide a non-empty async JavaScript snippet using `await gitu.read_file(...)` etc.',
        };
      }
      return { valid: true };
    }
    case 'vault_fill': {
      const idErr = checkNonEmptyString('itemId');
      if (idErr) {
        return {
          valid: false,
          error: idErr,
          schema: `vault_fill({ itemId: string, field?: string, selector?: string, fields?: [{ field: string, selector?: string, mode?: 'fill'|'type' }], submitSelector?: string, target?: 'browser'|'desktop' })`,
          correction: 'Call vault_list first to get the exact itemId and available field names.',
        };
      }
      const hasSingle = typeof p['field'] === 'string' && p['field'].trim().length > 0;
      const fieldsArr = Array.isArray(p['fields']) ? p['fields'] : undefined;
      if (!hasSingle && (!fieldsArr || fieldsArr.length === 0)) {
        return {
          valid: false,
          error: 'Provide "field" or a non-empty "fields" array.',
          schema: `vault_fill({ itemId: string, field: string, selector?: string })`,
          correction: 'Pass either field (e.g. "password") or fields: [{ field: "username", selector: "#user" }, { field: "password", selector: "#pass" }].',
        };
      }
      if (fieldsArr) {
        for (const item of fieldsArr) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            return { valid: false, error: 'Each entry in "fields" must be an object with a non-empty "field" string.' };
          }
          const f = (item as Record<string, unknown>)['field'];
          if (typeof f !== 'string' || !f.trim()) {
            return { valid: false, error: 'Each entry in "fields" must include a non-empty "field" name.' };
          }
        }
      }
      return { valid: true };
    }
    case 'connection_read': {
      const err = checkNonEmptyString('connectionId');
      if (err) return { valid: false, error: err };
      if (typeof p['operationId'] !== 'string' && (!p['operation'] || typeof p['operation'] !== 'object' || Array.isArray(p['operation'])))
        return { valid: false, error: 'Use an operationId from list_connections or an operation derived from official documentation.' };
      if (p['query'] !== undefined && (!p['query'] || typeof p['query'] !== 'object' || Array.isArray(p['query'])))
        return { valid: false, error: 'query must be an object of documented pagination/filter parameters.' };
      return { valid: true };
    }
    case 'inspect_connection_response': {
      const err = checkNonEmptyString('responseId');
      if (err) return { valid: false, error: err };
      for (const key of ['path', 'search']) if (p[key] !== undefined && typeof p[key] !== 'string') return { valid: false, error: `${key} must be a string.` };
      return { valid: true };
    }
    case 'lsp_diagnostics':
    case 'lsp_symbols': {
      const err = checkNonEmptyString('path');
      if (err) {
        return {
          valid: false,
          error: err,
          schema: `${tool}({ path: string })`,
          correction: `Provide a file path relative to the project root, e.g. ${tool}({ "path": "src/auth.ts" }).`,
        };
      }
      return { valid: true };
    }
    case 'lsp_definition':
    case 'lsp_references':
    case 'lsp_hover': {
      const pathErr = checkNonEmptyString('path');
      if (pathErr) {
        return {
          valid: false,
          error: pathErr,
          schema: `${tool}({ path: string, line: number, column: number })`,
          correction: `Provide a file path and a 1-based line/column position, e.g. ${tool}({ "path": "src/auth.ts", "line": 42, "column": 17 }).`,
        };
      }
      const line = Number(p['line']);
      const column = Number(p['column']);
      if (!Number.isInteger(line) || line < 1) {
        return {
          valid: false,
          error: `Missing or invalid "line" parameter (must be a positive integer).`,
          schema: `${tool}({ path: string, line: number, column: number })`,
          correction: `Provide the 1-based line number, e.g. ${tool}({ "path": "src/auth.ts", "line": 42, "column": 17 }).`,
        };
      }
      if (!Number.isInteger(column) || column < 1) {
        return {
          valid: false,
          error: `Missing or invalid "column" parameter (must be a positive integer).`,
          schema: `${tool}({ path: string, line: number, column: number })`,
          correction: `Provide the 1-based column number, e.g. ${tool}({ "path": "src/auth.ts", "line": 42, "column": 17 }).`,
        };
      }
      return { valid: true };
    }
    default:
      return { valid: true };
  }
}

export function formatToolValidationError(tool: string, params: unknown, validation: ToolValidationResult): string {
  return [
    `INVALID TOOL CALL`,
    `Tool: ${tool}`,
    `Problem: ${validation.error}`,
    `Required Schema:`,
    `  ${validation.schema ?? `${tool}({ ... })`}`,
    `Received:`,
    `  ${JSON.stringify(params)}`,
    validation.correction ? `Correction: ${validation.correction}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Shared by execution and cache identity so different requested ranges cannot collide. */
export function readFileOptions(params: Record<string, unknown>): { offset: number; limit: number; maxChars: number } {
  const rawOffset = Number(params['offset'] ?? 1);
  const rawLimit = Number(params['limit']);
  const requestedChars = Number(params['maxChars']);
  return {
    offset: Number.isFinite(rawOffset) ? Math.max(1, Math.floor(rawOffset)) : 1,
    limit: Number.isFinite(rawLimit) && rawLimit > 0 ? Math.max(1, Math.floor(rawLimit)) : Infinity,
    maxChars: Number.isFinite(requestedChars) && requestedChars > 0 ? Math.max(1, Math.floor(requestedChars)) : Infinity,
  };
}

export function toolReadFile(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  const val = validateToolParams('read_file', params);
  if (!val.valid) return fail(formatToolValidationError('read_file', params, val));
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertReadable(abs);
  try {
    const st = statSync(abs);
    if (st.isDirectory()) return fail(`read_file: ${rel} is a directory`);
    if (st.size > MAX_FILE_BYTES) return fail(`read_file: ${rel} is ${st.size} bytes (limit ${MAX_FILE_BYTES})`);
    const content = readFileSync(abs, 'utf8');
    const lines = content.split('\n');
    const { offset, limit, maxChars } = readFileOptions(params);
    const slice = lines.slice(offset - 1, offset - 1 + limit);
    const numbered = slice.map((l, i) => `${offset + i}: ${l}`).join('\n');
    const note = lines.length > offset - 1 + limit ? `\n[... ${lines.length - (offset - 1) - slice.length} more lines]` : '';
    // Honor an explicitly requested preview and tell the caller how to continue.
    let body = numbered + note;
    if (body.length > maxChars) {
      const cut = body.lastIndexOf('\n', maxChars);
      const kept = body.slice(0, cut > 0 ? cut : maxChars);
      const keptLines = kept.split('\n').length;
      body =
        kept +
        `\n[... output capped at ${maxChars} chars (file has ${content.length} chars, ${lines.length} lines). ` +
        `Read the rest with offset=${offset + keptLines - 1} or narrow with search_files.]`;
    }
    return { ok: true, output: body };
  } catch (err) {
    return fail(`read_file failed: ${(err as Error).message}`);
  }
}

/**
 * Rough bracket-balance scan (string/comment aware enough for a heuristic).
 * A large imbalance in a freshly written file is the signature of a model
 * hitting its own output limit mid-file — worth surfacing immediately.
 */
function bracketImbalance(content: string): { curly: number; paren: number; bracket: number } {
  const stripped = content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
  const count = (re: RegExp): number => (stripped.match(re) ?? []).length;
  return {
    curly: Math.abs(count(/\{/g) - count(/\}/g)),
    paren: Math.abs(count(/\(/g) - count(/\)/g)),
    bracket: Math.abs(count(/\[/g) - count(/\]/g)),
  };
}

/** The file's content before an edit, or '' for a new file. A read failure is not
 *  an error: the diff is display data, and the write is verified separately. */
function readIfPresent(abs: string): string {
  try {
    return statSync(abs).isFile() ? readFileSync(abs, 'utf8') : '';
  } catch {
    return '';
  }
}

export function toolWriteFile(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  const rel = String(params['path'] ?? '');
  const content = params['content'];
  if (!rel) return fail('write_file: missing "path"');
  if (typeof content !== 'string') return fail('write_file: missing string "content"');
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  try {
    mkdirSync(path.dirname(abs), { recursive: true });
    const previous = readIfPresent(abs);
    const persisted = writeAndVerify(ctx, abs, content);
    if (!persisted.ok) return persisted.result;
    let output = `Wrote ${content.length} chars to ${rel}`;
    // Truncation guard: models with long outputs sometimes stop mid-file.
    // Surface the suspicion instead of letting broken code look "done".
    const imbalance = bracketImbalance(content);
    const total = imbalance.curly + imbalance.paren + imbalance.bracket;
    if (total >= 3 && content.length > 500) {
      output +=
        `\n[WARN] possible TRUNCATED write — unbalanced brackets: {${imbalance.curly}} (${imbalance.paren}) [${imbalance.bracket}]. ` +
        `Re-read the file tail and rewrite completely if it was cut off.`;
    }
    const diff = diffFileContents(previous, content);
    const body = formatDiffBlock(diff);
    return {
      ok: true,
      output:
        `${output} ${formatLineCounts(diff.added, diff.removed)}\n` +
        `[verified persisted content at ${ctx.guard.toRelative(abs)}${persisted.recovered ? ' after one recovery write' : ''}]\n` +
        (body ? `${body}\n` : '') +
        '[read the file to confirm the result]',
      filesTouched: [ctx.guard.toRelative(abs)],
      // Real counts against the file's previous content: a rewrite that replaced
      // code must report the lines it removed, not the size of the new file.
      linesAdded: diff.added,
      linesRemoved: diff.removed,
      payload: { diff },
    };
  } catch (err) {
    return fail(`write_file failed: ${(err as Error).message}`);
  }
}

/**
 * A mutation is successful only after the same canonical workspace root that
 * authorized it can stat and re-read exactly the bytes we intended to write.
 * The retry is deliberately one bounded recovery attempt: a provider/tool
 * path that keeps acknowledging non-persistent writes must stop the lane,
 * not create an infinite edit loop.
 */
function writeAndVerify(ctx: ToolContext, abs: string, expected: string): { ok: true; recovered: boolean } | { ok: false; result: ToolResult } {
  let lastReason = 'unknown persistence mismatch';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      // Resolve and authorize again on every attempt so a changed/symlinked
      // path cannot turn a recovery write into a write to another workspace.
      const canonicalTarget = ctx.guard.resolve(abs);
      ctx.guard.assertInside(canonicalTarget);
      writeFileSync(canonicalTarget, expected, 'utf8');
      const verified = verifyPersistedContent(ctx, canonicalTarget, expected);
      if (verified.ok) return { ok: true, recovered: attempt === 2 };
      lastReason = verified.reason;
    } catch (err) {
      lastReason = (err as Error).message;
    }
  }
  return {
    ok: false,
    result: {
      ok: false,
      errorSignature: 'write-not-persisted',
      output:
        `WRITE_NOT_PERSISTED: ${ctx.guard.toRelative(abs)} did not match the requested content after write plus one recovery attempt. ` +
        `Active writable workspace: ${ctx.guard.activeWritableRoot}. Reason: ${lastReason}. ` +
        `No mutation was recorded as successful; stop this execution lane and repair workspace authority before retrying.`,
    },
  };
}

/** Exported for regression tests and non-tool mutation adapters. */
export function verifyPersistedContent(ctx: Pick<ToolContext, 'guard'>, abs: string, expected: string): { ok: true; hash: string } | { ok: false; reason: string } {
  try {
    const canonicalTarget = ctx.guard.resolve(abs);
    ctx.guard.assertInside(canonicalTarget);
    const st = statSync(canonicalTarget);
    if (!st.isFile()) return { ok: false, reason: 'target is not a regular file after write' };
    const actual = readFileSync(canonicalTarget, 'utf8');
    const expectedHash = sha256(expected);
    const actualHash = sha256(actual);
    if (actualHash !== expectedHash || actual !== expected) {
      return { ok: false, reason: `content hash mismatch (expected ${expectedHash.slice(0, 12)}, got ${actualHash.slice(0, 12)})` };
    }
    return { ok: true, hash: actualHash };
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
}

export function toolApplyEdit(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  const rel = String(params['path'] ?? '');
  const oldStr = params['oldString'];
  const newStr = params['newString'];
  // Opt-in multi-site edit: without it a repeated pattern costs one turn per
  // occurrence and invites drift between near-identical hand edits.
  const replaceAll = params['replaceAll'] === true;
  if (!rel) return fail('apply_edit: missing "path"');
  if (typeof oldStr !== 'string' || typeof newStr !== 'string') {
    return fail('apply_edit: "oldString" and "newString" must be strings');
  }
  if (oldStr === newStr) return fail('apply_edit: oldString and newString are identical');
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  try {
    const content = readFileSync(abs, 'utf8');
    const count = content.split(oldStr).length - 1;
    if (!replaceAll && count > 1)
      return fail(`apply_edit: oldString matches ${count} locations in ${rel}; provide more context, or pass replaceAll:true to change every occurrence`);

    if (count >= 1) {
      // split/join instead of String.replace: the latter interprets $&, $`,
      // $', $$ sequences in newStr as replacement patterns, silently corrupting
      // files that legitimately contain them (shell scripts, regexes, prices).
      const updated = content.split(oldStr).join(newStr);
      const persisted = writeAndVerify(ctx, abs, updated);
      if (!persisted.ok) return persisted.result;
      return editSuccess(ctx, abs, rel, content, updated, replaceAll ? ` (replaced ${count} occurrence${count === 1 ? '' : 's'})` : '');
    }

    // Exact match failed — retry line-ending-tolerantly. Models emit \n while
    // Windows files often use \r\n; without this fallback every such edit
    // fails until the loop detector blocks the whole task.
    const hadCRLF = /\r\n/.test(content);
    const normFile = content.replace(/\r\n/g, '\n');
    const normOld = oldStr.replace(/\r\n/g, '\n');
    const normNew = newStr.replace(/\r\n/g, '\n');
    const normCount = normFile.split(normOld).length - 1;
    if (normCount === 0) return fail(`apply_edit: oldString not found in ${rel}`);
    if (!replaceAll && normCount > 1)
      return fail(`apply_edit: oldString matches ${normCount} locations in ${rel}; provide more context, or pass replaceAll:true to change every occurrence`);
    const normUpdated = normFile.split(normOld).join(normNew);
    const finalContent = hadCRLF ? normUpdated.replace(/\n/g, '\r\n') : normUpdated;
    const persisted = writeAndVerify(ctx, abs, finalContent);
    if (!persisted.ok) return persisted.result;
    return editSuccess(
      ctx,
      abs,
      rel,
      content,
      finalContent,
      replaceAll ? ` (replaced ${normCount} occurrence${normCount === 1 ? '' : 's'}, normalized line endings)` : ' (matched with normalized line endings)',
    );
  } catch (err) {
    return fail(`apply_edit failed: ${(err as Error).message}`);
  }
}

function editSuccess(ctx: ToolContext, abs: string, rel: string, before: string, after: string, note: string): ToolResult {
  const diff = diffFileContents(before, after);
  const body = formatDiffBlock(diff);
  return {
    ok: true,
    // The counts AND the rows travel in the text: cowork, the CLI and Telegram
    // have no diff panel, and a deletion that only exists in a runtime field is
    // a deletion the user cannot see.
    output:
      `Edited ${rel} ${formatLineCounts(diff.added, diff.removed)}${note}\n` +
      `[verified persisted content at ${ctx.guard.toRelative(abs)}]\n` +
      (body ? `${body}\n` : '') +
      '[read the file to confirm the result]',
    filesTouched: [ctx.guard.toRelative(abs)],
    linesAdded: diff.added,
    linesRemoved: diff.removed,
    payload: { diff },
  };
}

export function toolListFiles(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  const rel = String(params['path'] ?? '.');
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertReadable(abs);
  const recursive = params['recursive'] !== false;
  const rawLimit = Number(params['limit']);
  const maxEntries = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.max(1, Math.floor(rawLimit)) : MAX_LIST_ENTRIES;
  const ignores = new Set(ctx.guard.lock.ignorePaths);
  const out: string[] = [];
  const visited = new Set<string>();

  const walk = (dir: string, depth: number): void => {
    if (out.length >= maxEntries) return;
    const canonical = realpathSync(dir);
    if (visited.has(canonical)) return;
    visited.add(canonical);
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxEntries) return;
      const name = entry.name;
      if (ignores.has(name) || name.startsWith('.hermes')) continue;
      const full = path.join(dir, name);
      let isDir = entry.isDirectory();
      try {
        ctx.guard.assertReadable(full);
        if (entry.isSymbolicLink()) isDir = statSync(full).isDirectory();
      } catch {
        continue;
      }
      const display = ctx.guard.toRelative(full);
      if (isDir) {
        out.push(`${display}/`);
        if (recursive) walk(full, depth + 1);
      } else {
        out.push(display);
      }
    }
  };

  try {
    if (!statSync(abs).isDirectory()) return fail(`list_files: ${rel} is not a directory`);
    walk(abs, 0);
    return { ok: true, output: out.join('\n') || '(empty)' };
  } catch (err) {
    return fail(`list_files failed: ${(err as Error).message}`);
  }
}

/**
 * Language-agnostic repository search engine.
 *
 * Operates on raw file CONTENT — no per-language code paths. Literal and
 * regex modes both scan whole-file text, so patterns can match ACROSS lines
 * (`ActivityKind[\s\S]{0,300}`, dotall, embedded \n) in any language or an
 * unknown/custom one. Language-aware structural search stays the LSP layer's
 * job; this engine only reports whether it is in play (languageAware=false).
 */
export interface SearchOptions {
  pattern: string;
  mode?: 'literal' | 'regex';
  /** Subset of i, m, s (i = case-insensitive default). */
  flags?: string;
  path?: string;
  include?: string[];
  exclude?: string[];
  maxResults?: number;
  contextLines?: number;
}

// Glob with star / double-star / question-mark, matched against the
// repo-relative posix path. A pattern without a slash also matches the
// basename (so "*.py" hits src/x.py); a leading double-star segment makes
// the directory prefix optional (star-star-slash-star.py hits both util.py
// and vendor/x/util.py).
function globToRegExp(glob: string): RegExp {
  const esc = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '\u0001')
    // Wildcard expansion first; the \u0000 placeholder is expanded LAST so
    // its own regex characters are never re-mangled by the steps above.
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '(?:[^/]+/)*')
    .replace(/\u0001/g, '.*');
  const hasSlash = glob.includes('/');
  return new RegExp(hasSlash ? `^${esc}$` : `(^|/)${esc}$`, 'i');
}

function compileGlobs(globs: string[]): Array<{ re: RegExp; hasSlash: boolean }> {
  return globs.map((g) => ({ re: globToRegExp(g), hasSlash: g.includes('/') }));
}

function matchesCompiledGlobs(rel: string, compiled: Array<{ re: RegExp; hasSlash: boolean }>): boolean {
  if (compiled.length === 0) return false;
  const base = path.basename(rel);
  return compiled.some(({ re, hasSlash }) => re.test(rel) || (!hasSlash && re.test(base)));
}

function matchLiteralText(content: string, needle: string, ignoreCase: boolean, limit: number): Array<{ start: number; end: number }> {
  const hay = ignoreCase ? content.toLowerCase() : content;
  const pat = ignoreCase ? needle.toLowerCase() : needle;
  const out: Array<{ start: number; end: number }> = [];
  if (!pat) return out;
  let pos = 0;
  while (out.length < limit) {
    const idx = hay.indexOf(pat, pos);
    if (idx === -1) break;
    out.push({ start: idx, end: idx + pat.length });
    pos = idx + Math.max(1, pat.length);
  }
  return out;
}

/** Offset -> 1-based line number via the file's line-start table. */
function lineOf(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

export async function toolSearchFiles(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  if (ctx.signal?.aborted) return fail('search_files: cancelled before scanning.');
  const pattern = String(params['pattern'] ?? '');
  if (!pattern) return fail('search_files: missing "pattern"');
  const mode: 'literal' | 'regex' = params['mode'] === 'literal' ? 'literal' : 'regex';
  const defaultFlags = params['flags'] === undefined && params['caseSensitive'] === true ? '' : 'i';
  const rawFlags = String(params['flags'] ?? defaultFlags);
  const flags = rawFlags.replace(/[^ims]/g, '');
  if (rawFlags.replace(/[ims]/g, '') !== '') {
    return fail('search_files: unsupported flags — only i (ignore case), m (multiline anchors), s (dotall) are supported');
  }
  const rel = String(params['path'] ?? '.');
  const abs = ctx.guard.resolve(rel);
  await ctx.guard.assertReadableAsync(abs);
  const include = compileGlobs(Array.isArray(params['include']) ? (params['include'] as unknown[]).map(String) : []);
  const exclude = compileGlobs(Array.isArray(params['exclude']) ? (params['exclude'] as unknown[]).map(String) : []);
  const includeGenerated = params['includeGenerated'] === true || rel.split(/[\\/]/).some(isGeneratedIndexDirectory);
  const maxResults = Math.max(1, Number(params['maxResults'] ?? params['limit']) || MAX_SEARCH_MATCHES);
  const contextLines = Math.max(0, Math.floor(Number(params['contextLines']) || 0));

  // Validate before traversing, and use a worker only for regex matching.
  try {
    if (mode === 'regex') new RegExp(pattern, flags + 'g');
  } catch (err) {
    return fail(`search_files: invalid regex: ${(err as Error).message}`);
  }
  const crossLineCapable = mode === 'literal' ? pattern.includes('\n') : flags.includes('s') || flags.includes('m') || /\\s|\\n|\[\s\S|\[\^[^\]]*\s/.test(pattern);
  let matcher: SearchMatcher | undefined;

  const ignores = new Set(ctx.guard.lock.ignorePaths);
  const visitedDirectories = new Set<string>();
  const declaredOutputs = new Set<string>();
  const lines: string[] = [];
  let filesHit = 0;
  let truncated = false;
  let matches = 0;
  let stopReason = '';
  const stopped = (): boolean => {
    if (ctx.signal?.aborted) throw new Error('search_files: cancelled.');
    if (matches >= maxResults) {
      truncated = true;
      stopReason = 'result limit';
      return true;
    }
    return false;
  };

  const recordMatches = (relPath: string, content: string, found: Array<{ start: number; end: number }>): void => {
    if (found.length === 0) return;
    filesHit += 1;
    // Line-start table once per matching file: whole-content search makes
    // cross-line matches first-class; offsets map back to line numbers.
    const lineStarts = [0];
    for (let i = 0; i < content.length; i++) if (content[i] === '\n') lineStarts.push(i + 1);
    const fileLines = content.split('\n');
    for (const hit of found) {
      if (matches >= maxResults) {
        truncated = true;
        stopReason = 'result limit';
        break;
      }
      matches++;
      const lineNo = lineOf(lineStarts, hit.start);
      const spanLines = content.slice(hit.start, hit.end).split('\n').length;
      if (spanLines > 1) {
        // Multiline match: show the whole matched text with line breaks
        // made visible, so the agent sees what actually spanned lines.
        const excerpt = content.slice(hit.start, hit.end).replace(/\n/g, ' ⏎ ').replace(/\s+/g, ' ').trim();
        lines.push(`${relPath}:${lineNo}: ${excerpt}`);
      } else {
        lines.push(`${relPath}:${lineNo}: ${(fileLines[lineNo - 1] ?? '').trim()}`);
      }
      for (let c = Math.max(1, lineNo - contextLines); c <= Math.min(fileLines.length, lineNo + contextLines); c++) {
        if (c === lineNo) continue;
        lines.push(`    ${c}: ${(fileLines[c - 1] ?? '').trim()}`);
      }
    }
  };

  const walk = async (dir: string): Promise<void> => {
    if (stopped()) return;
    let entries: import('node:fs').Dirent[];
    try {
      await ctx.guard.assertReadableAsync(dir);
      const canonical = await realpath(dir);
      if (visitedDirectories.has(canonical)) return;
      visitedDirectories.add(canonical);
      entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch {
      return;
    }
    if (!includeGenerated) {
      for (const entry of entries) {
        if (!/^tsconfig(?:\.[\w-]+)*\.json$/i.test(entry.name)) continue;
        try {
          const configPath = path.join(dir, entry.name);
          await ctx.guard.assertReadableAsync(configPath);
          const configText = await readSearchText(configPath, ctx.signal);
          if (!configText) continue;
          const config = JSON.parse(configText.replace(/^\uFEFF/, '')) as { compilerOptions?: { outDir?: unknown } };
          const outDir = config.compilerOptions?.outDir;
          if (typeof outDir !== 'string' || !outDir.trim()) continue;
          const output = path.resolve(dir, outDir), within = path.relative(abs, output);
          if (within && within !== '..' && !within.startsWith(`..${path.sep}`) && !path.isAbsolute(within)) declaredOutputs.add(output);
        } catch {
          // Optional discovery never prevents a source search. Explicit paths
          // and includeGenerated remain available for compiler output.
        }
      }
    }
    const candidateFiles: Array<{ full: string; relPath: string }> = [];
    const subdirs: string[] = [];
    for (const entry of entries) {
      const name = entry.name;
      if (stopped()) return;
      const full = path.join(dir, name);
      if (!includeGenerated && entry.isDirectory() && declaredOutputs.has(full)) continue;
      const relPath = ctx.guard.toRelative(full).replace(/\\/g, '/');
      if (matchesCompiledGlobs(relPath, exclude) || matchesCompiledGlobs(relPath + '/', exclude)) continue;
      // Prune before stat/realpath as well as before reads. Electron may treat
      // app.asar as a directory, exposing entire packaged copies of the app.
      // An explicitly selected generated root is still walked; this only
      // excludes generated children from ordinary source searches.
      if (!includeGenerated && isGeneratedIndexDirectory(name) &&
          (entry.isDirectory() || entry.isSymbolicLink() || /\.asar(?:\.unpacked)?$/i.test(name))) continue;
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink() || (!isDir && !isFile)) {
        try {
          await ctx.guard.assertReadableAsync(full);
          const st = await stat(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
        if (isDir) {
          if ((ignores.has(name) && !(includeGenerated && isGeneratedIndexDirectory(name))) || name.startsWith('.')) continue;
          subdirs.push(full);
          continue;
        }
      } else if (isDir) {
        if ((ignores.has(name) && !(includeGenerated && isGeneratedIndexDirectory(name))) || name.startsWith('.')) continue;
        try {
          await ctx.guard.assertReadableAsync(full);
          subdirs.push(full);
        } catch {
          continue;
        }
        continue;
      }
      if (!isFile) continue;
      if (include.length > 0 && !matchesCompiledGlobs(relPath, include)) continue;
      candidateFiles.push({ full, relPath });
    }

    for (let i = 0; i < candidateFiles.length; ) {
      if (stopped()) return;
      const budget = Number.isFinite(maxResults) ? Math.max(1, maxResults - matches) : 16;
      const batchSize = Math.min(16, budget);
      const batch = candidateFiles.slice(i, i + batchSize);
      i += batch.length;
      const loaded = await Promise.all(
        batch.map(async (item) => {
          try {
            await ctx.guard.assertReadableAsync(item.full);
            const content = await readSearchText(item.full, ctx.signal);
            return content !== undefined ? { ...item, content } : undefined;
          } catch (error) {
            if (ctx.signal?.aborted) throw error;
            return undefined;
          }
        }),
      );
      if (stopped()) return;
      for (const item of loaded) {
        if (!item || stopped()) return;
        const remaining = Number.isFinite(maxResults) ? maxResults - matches : Infinity;
        const found = mode === 'literal'
          ? matchLiteralText(item.content, pattern, flags.includes('i'), remaining)
          : await (matcher ??= new SearchMatcher(ctx.signal)).match({ content: item.content, pattern, mode, flags, maxResults: remaining });
        if (stopped()) return;
        recordMatches(item.relPath, item.content, found);
      }
    }

    for (const sub of subdirs) {
      if (stopped()) return;
      await walk(sub);
    }
  };

  try {
    await walk(abs);
    stopped();
  } catch (error) {
    return fail((error as Error).message);
  } finally {
    if (matcher) await matcher.close();
  }
  const capability =
    `[search mode=${mode} flags=${flags || 'none'} multiline=${crossLineCapable} files=${filesHit} ` + `matches=${matches} truncated=${truncated} languageAware=false]`;
  const hint = truncated ? `\nSearch stopped at the ${stopReason}; results are partial. Narrow path/include/exclude and search again.` : '';
  return { ok: true, output: (lines.length ? `${lines.join('\n')}\n${capability}` : `${truncated ? '(no matches in scanned files)' : '(no matches)'}\n${capability}`) + hint };
}

function lspUnavailable(output: string): ToolResult {
  return fail(output);
}

export async function toolLspDiagnostics(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const val = validateToolParams('lsp_diagnostics', params);
  if (!val.valid) return fail(formatToolValidationError('lsp_diagnostics', params, val));
  if (!ctx.lsp) return lspUnavailable('lsp_diagnostics: no LSP layer available in this session. Use read_file/search_files instead.');
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  const call = await ctx.lsp.diagnostics(ctx.guard.toRelative(abs));
  return call.ok ? { ok: true, output: call.output, payload: call.payload } : lspUnavailable(call.output);
}

export async function toolLspDefinition(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const val = validateToolParams('lsp_definition', params);
  if (!val.valid) return fail(formatToolValidationError('lsp_definition', params, val));
  if (!ctx.lsp) return lspUnavailable('lsp_definition: no LSP layer available in this session. Use search_files instead.');
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  const call = await ctx.lsp.definition(ctx.guard.toRelative(abs), Number(params['line']), Number(params['column']));
  return call.ok ? { ok: true, output: call.output, payload: call.payload } : lspUnavailable(call.output);
}

export async function toolLspReferences(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const val = validateToolParams('lsp_references', params);
  if (!val.valid) return fail(formatToolValidationError('lsp_references', params, val));
  if (!ctx.lsp) return lspUnavailable('lsp_references: no LSP layer available in this session. Use search_files instead.');
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  const call = await ctx.lsp.references(ctx.guard.toRelative(abs), Number(params['line']), Number(params['column']));
  return call.ok ? { ok: true, output: call.output, payload: call.payload } : lspUnavailable(call.output);
}

export async function toolLspHover(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const val = validateToolParams('lsp_hover', params);
  if (!val.valid) return fail(formatToolValidationError('lsp_hover', params, val));
  if (!ctx.lsp) return lspUnavailable('lsp_hover: no LSP layer available in this session. Use read_file instead.');
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  const call = await ctx.lsp.hover(ctx.guard.toRelative(abs), Number(params['line']), Number(params['column']));
  return call.ok ? { ok: true, output: call.output, payload: call.payload } : lspUnavailable(call.output);
}

export async function toolLspSymbols(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const val = validateToolParams('lsp_symbols', params);
  if (!val.valid) return fail(formatToolValidationError('lsp_symbols', params, val));
  if (!ctx.lsp) return lspUnavailable('lsp_symbols: no LSP layer available in this session. Use read_file/search_files instead.');
  const rel = String(params['path']);
  const abs = ctx.guard.resolve(rel);
  ctx.guard.assertInside(abs);
  const call = await ctx.lsp.symbols(ctx.guard.toRelative(abs));
  return call.ok ? { ok: true, output: call.output, payload: call.payload } : lspUnavailable(call.output);
}

/** Keep command output available for subsequent status reads. */
const MAX_CAPTURED_OUTPUT = Infinity;
/** Finished jobs stay readable this long, so a poll can still report an exit
 *  code that arrived after the call that started it had already answered. */
const COMMAND_HISTORY_LIMIT = Infinity;
/**
 * After the shell exits, how long its pipes may take to drain before the result
 * is reported anyway. A descendant that inherited our stdout (a `.cmd` shim's
 * real process, a GUI app, a dev server) holds that handle open indefinitely;
 * the command itself is already over, so `close` may never arrive — and waiting
 * for it is what used to wedge the whole turn.
 */
const DRAIN_GRACE_MS = 300;
/** Backstop after a deliberate kill: the tool always answers, even if the OS
 *  never reports the death. */
const KILL_BACKSTOP_MS = 5_000;

export type CommandJobStatus = 'running' | 'exited' | 'stopped';

/**
 * One managed command. The record outlives the promise that reported it, so a
 * later status poll can still answer with the exit code and the output tail.
 */
export interface CommandJob {
  id: string;
  command: string;
  cwd: string;
  background: boolean;
  status: CommandJobStatus;
  startedAt: number;
  lastOutputAt: number;
  outputBytes: number;
  endedAt?: number;
  pid?: number;
  /** Only ever an OS-reported code. A kill leaves it absent, never invented. */
  exitCode?: number;
  signal?: string;
  reason?: 'timeout' | 'cancel' | 'stop' | 'spawn-failed';
  /** The shell exited but a descendant still holds our stdio. */
  stdioHeldOpen?: boolean;
  /** Hard kill deadline in ms (0 = none); kept for the timeout wording. */
  hardDeadlineMs: number;
  stdout: string;
  stderr: string;
}

const delayMs = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The combined capture, formatted exactly as the legacy result always was. */
function jobBody(job: CommandJob): string {
  const combined = [job.stdout, job.stderr].filter(Boolean).join('\n--- stderr ---\n');
  return getVault().redact(combined);
}

function commandProgress(job: CommandJob) {
  const now = job.endedAt ?? Date.now();
  return {
    command: job.command,
    elapsedMs: Math.max(0, now - job.startedAt),
    quietForMs: Math.max(0, now - job.lastOutputAt),
    outputBytes: job.outputBytes,
    timeoutMs: job.hardDeadlineMs,
  };
}

function commandProgressNote(job: CommandJob): string {
  const progress = commandProgress(job);
  return `[Output: ${progress.outputBytes} bytes; quiet for ${(progress.quietForMs / 1000).toFixed(1)}s. Silence alone does not prove a hang. ` +
    (progress.timeoutMs ? `Explicit kill deadline: ${progress.timeoutMs}ms.]` : 'No hard kill deadline.]');
}

/**
 * Managed commands: dev servers/watchers started with `background:true`, plus any
 * foreground command that outlives its call window. Scoped to one Executor.
 *
 * The registry — not the caller — owns the outcome: a job is settled by its own
 * `exit`, its output is buffered, and it stays pollable afterwards. That is what
 * lets `run_command` answer with a status instead of blocking a turn on output
 * that may never come.
 */
export class BackgroundCommandRegistry {
  private readonly jobs = new Map<string, CommandJob>();
  private readonly children = new Map<string, ReturnType<typeof spawn>>();
  private sequence = 0;
  /**
   * Background command: answer as soon as it survives its startup window, or
   * report the early exit that proves the launch failed.
   */
  start(command: string, cwd: string, startupWaitMs = 1500): Promise<ToolResult> {
    const waitMs = Math.min(10_000, Math.max(100, Number.isFinite(startupWaitMs) ? startupWaitMs : 1500));
    const { job, child } = this.launch(command, cwd, true);

    return new Promise<ToolResult>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = (result: ToolResult): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      };
      timer = setTimeout(() => {
        if (!job.pid) {
          answer({ ok: false, output: 'Background command failed to obtain a process id.', errorSignature: 'background-process-start-failed' });
          return;
        }
        const startup = jobBody(job).trim();
        answer({
          ok: true,
          status: 'running',
          jobId: job.id,
          exitCode: 0,
          durationMs: Date.now() - job.startedAt,
          payload: commandProgress(job),
          output:
            `BACKGROUND PROCESS STARTED (${job.id}, pid ${job.pid}); it is still running after ${waitMs}ms. ` +
            `Verify readiness separately (for example with browse or a health request); read its output later with ` +
            `run_command {"action":"status","id":"${job.id}"} and stop it with {"action":"stop","id":"${job.id}"}.` +
            (startup ? `\nSTARTUP OUTPUT:\n${excerpt(startup, 2500)}` : '') + `\n${commandProgressNote(job)}`,
        });
      }, waitMs);

      child.once('error', (err) => {
        this.settle(job, 'stopped', { reason: 'spawn-failed' });
        answer({ ok: false, status: 'stopped', jobId: job.id, output: `Background command failed to start: ${err.message}`, errorSignature: 'background-process-start-failed' });
      });
      child.once('exit', (code, signal) => {
        this.settle(job, 'exited', { exitCode: code ?? undefined, signal: signal ?? undefined });
        const startup = jobBody(job).trim();
        answer({
          ok: false,
          status: 'exited',
          jobId: job.id,
          ...(job.exitCode !== undefined ? { exitCode: job.exitCode } : {}),
          output:
            `Background command exited during its ${waitMs}ms startup window (exit ${code ?? 'unknown'}${signal ? `, signal ${signal}` : ''}).` +
            (startup ? `\n${excerpt(startup, 3000)}` : ''),
          errorSignature: 'background-process-exited',
        });
      });
    });
  }
  /**
   * Foreground command that never blocks the turn: the call answers as soon as
   * the process reaches a terminal state, or with a RUNNING status once `waitMs`
   * elapses. Settlement is driven by the process's own `exit`, never by the stdio
   * pipes closing, so a command that crashed still reports its failure.
   */
  run(command: string, cwd: string, opts: { waitMs: number; timeoutMs: number; signal?: AbortSignal }): Promise<ToolResult> {
    const { job, child } = this.launch(command, cwd, false);
    job.hardDeadlineMs = opts.timeoutMs;

    return new Promise<ToolResult>((resolve) => {
      let answered = false;
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      let killBackstop: ReturnType<typeof setTimeout> | undefined;
      let waitTimer: ReturnType<typeof setTimeout> | undefined;
      let cancelDeadline = (): void => {};
      let onAbort = (): void => {};

      const answer = (result: ToolResult): void => {
        if (answered) return;
        answered = true;
        if (waitTimer) clearTimeout(waitTimer);
        if (drainTimer) clearTimeout(drainTimer);
        resolve(result);
      };
      const finalize = (): void => {
        cancelDeadline();
        if (killBackstop) clearTimeout(killBackstop);
        opts.signal?.removeEventListener('abort', onAbort);
        answer(this.terminalResult(job));
      };
      const kill = (reason: 'timeout' | 'cancel'): void => {
        if (job.status !== 'running') return;
        job.reason ??= reason;
        this.killTree(child);
        // The OS reports the death through 'exit'; if it never does, the tool
        // still answers instead of wedging the turn on a process we killed.
        killBackstop = setTimeout(() => {
          this.settle(job, 'stopped', { reason });
          finalize();
        }, KILL_BACKSTOP_MS);
      };
      child.once('error', (err) => {
        job.stderr = `${job.stderr}\n${err.message}`;
        this.settle(job, 'stopped', { reason: 'spawn-failed' });
        finalize();
      });
      child.once('exit', (code, signal) => {
        // The command is over the moment it exits: a descendant holding the pipe
        // must not keep the turn waiting on stdio that will never close.
        job.exitCode = code ?? undefined;
        job.signal = signal ?? undefined;
        if (job.reason) {
          this.settle(job, 'stopped', { reason: job.reason });
          finalize();
          return;
        }
        drainTimer = setTimeout(() => {
          job.stdioHeldOpen = true;
          this.settle(job, 'exited', { reason: job.reason });
          finalize();
        }, DRAIN_GRACE_MS);
      });
      child.once('close', () => {
        if (drainTimer) clearTimeout(drainTimer);
        job.stdioHeldOpen = false;
        this.settle(job, job.reason ? 'stopped' : 'exited', { reason: job.reason });
        finalize();
      });

      cancelDeadline = deadline(opts.timeoutMs, () => kill('timeout'));
      onAbort = (): void => kill('cancel');
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      if (opts.signal?.aborted) kill('cancel');

      // `waitMs: 0` means "wait for the terminal state": the pre-status
      // behaviour, reachable only by asking for it.
      if (opts.waitMs > 0) {
        waitTimer = setTimeout(() => {
          answer({
            ok: true,
            status: 'running',
            jobId: job.id,
            durationMs: Date.now() - job.startedAt,
            payload: commandProgress(job),
            output:
              `${excerpt(jobBody(job), 2500) || '(no output yet)'}\n${commandProgressNote(job)}\n` +
              `[STILL RUNNING after ${Date.now() - job.startedAt}ms — job ${job.id}${job.pid ? `, pid ${job.pid}` : ''}. Nothing is verified yet: ` +
              `check it with run_command {"action":"status","id":"${job.id}"} and stop it with {"action":"stop","id":"${job.id}"} if it is not needed.]`,
          });
        }, opts.waitMs);
      }
    });
  }
  /**
   * Read the state of managed commands. A poll with an id blocks briefly (never
   * past `waitMs`) so it usually observes the terminal state in one call instead
   * of making the agent loop spin on a process that has not moved.
   */
  async status(id?: string, waitMs = 0): Promise<ToolResult> {
    if (id) {
      const job = this.jobs.get(id);
      if (!job) return fail(this.unknownJob(id));
      if (job.status === 'running' && waitMs > 0) await this.awaitTerminal(job, waitMs);
      return this.snapshot(job);
    }
    const jobs = [...this.jobs.values()];
    if (jobs.length === 0) return { ok: true, output: 'No managed commands on this host: nothing has been started here yet.' };
    return {
      ok: true,
      output:
        `${jobs.map((job) => this.summaryLine(job)).join('\n')}\n` + `Poll one with run_command {"action":"status","id":"<id>"}; stop one with {"action":"stop","id":"<id>"}.`,
    };
  }

  /** Stop a managed command and confirm the death rather than assuming it. */
  async stop(id: string, waitMs = 2_000): Promise<ToolResult> {
    const job = this.jobs.get(id);
    if (!job) return fail(this.unknownJob(id));
    if (job.status === 'running') {
      job.reason = 'stop';
      const child = this.children.get(id);
      if (child) this.killTree(child);
      await this.awaitTerminal(job, waitMs);
      if (job.status === 'running') this.settle(job, 'stopped', { reason: 'stop' });
      return this.snapshot(job);
    }
    return {
      ...this.snapshot(job),
      output: `${this.summaryLine(job)}\nNothing to stop: the command already ${job.status}${job.exitCode !== undefined ? ` with exit ${job.exitCode}` : ''}.`,
    };
  }
  private unknownJob(id: string): string {
    return `run_command: no managed command "${id}". Use {"action":"status"} to list the jobs this host is tracking; a command that ran inside the private computer is inspected with computer_process.`;
  }

  private launch(command: string, cwd: string, background: boolean): { job: CommandJob; child: ReturnType<typeof spawn> } {
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'powershell.exe' : '/bin/sh';
    const args = isWindows ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command];
    // Connected GitHub credentials are exposed to shell commands as
    // GITHUB_TOKEN / GH_TOKEN (same place the Personal Vault secrets enter).
    let githubEnv: Record<string, string> = {};
    try {
      githubEnv = new ConnectionRegistry().githubShellEnv();
    } catch {
      /* a damaged connection store must not break shell commands */
    }
    const child = spawn(shell, args, {
      cwd,
      env: { ...process.env, ...getVault().getAllValues(), ...githubEnv },
      windowsHide: true,
      // POSIX: own process group, so the whole tree can be signalled on timeout.
      detached: !isWindows,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.sequence += 1;
    const job: CommandJob = {
      id: `cmd-${this.sequence}`,
      command,
      cwd,

      background,
      status: 'running',
      startedAt: Date.now(),
      lastOutputAt: Date.now(),
      outputBytes: 0,
      pid: child.pid,
      hardDeadlineMs: 0,
      stdout: '',
      stderr: '',
    };
    this.jobs.set(job.id, job);
    this.children.set(job.id, child);
    const capture =
      (stream: 'stdout' | 'stderr') =>
      (chunk: unknown): void => {
        const incoming = String(chunk);
        job.outputBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(incoming);
        if (incoming.length) job.lastOutputAt = Date.now();
        const text = `${job[stream]}${incoming}`;
        // A dev server's log must not grow the harness without bound.
        job[stream] = text.length > MAX_CAPTURED_OUTPUT ? text.slice(text.length - MAX_CAPTURED_OUTPUT) : text;
      };
    child.stdout?.on('data', capture('stdout'));
    child.stderr?.on('data', capture('stderr'));
    this.trimHistory();
    return { job, child };
  }

  /** Idempotent: the first terminal transition wins, later events are ignored. */
  private settle(job: CommandJob, status: CommandJobStatus, opts: { exitCode?: number; signal?: string; reason?: CommandJob['reason'] } = {}): void {
    if (job.status !== 'running') return;
    job.status = status;
    job.endedAt = Date.now();
    if (opts.reason) job.reason ??= opts.reason;
    if (opts.signal) job.signal = opts.signal;
    if (opts.exitCode !== undefined) job.exitCode = opts.exitCode;
    // A deliberate kill publishes no exit code: the status a taskkill produces is
    // an artifact of the kill, not the command's own outcome.
    if (job.reason) job.exitCode = undefined;
    this.children.delete(job.id);
    this.trimHistory();
  }
  /** Wait — bounded — for a job to leave the running state. */
  private async awaitTerminal(job: CommandJob, waitMs: number): Promise<void> {
    const until = Date.now() + waitMs;
    while (job.status === 'running' && Date.now() < until) await delayMs(50);
  }

  /** Keep only the most recent finished jobs; live ones are never evicted. */
  private trimHistory(): void {
    const finished = [...this.jobs.values()].filter((job) => job.status !== 'running');
    for (const job of finished.slice(0, Math.max(0, finished.length - COMMAND_HISTORY_LIMIT))) this.jobs.delete(job.id);
  }

  private summaryLine(job: CommandJob): string {
    const seconds = ((job.endedAt ?? Date.now()) - job.startedAt) / 1000;
    const state = job.status === 'running' ? 'RUNNING' : job.status === 'exited' ? `EXITED ${job.exitCode ?? '?'}` : 'STOPPED';
    return `[${state} ${seconds.toFixed(1)}s] ${job.id}${job.pid ? ` (pid ${job.pid})` : ''} $ ${job.command}`;
  }
  /** The result for a job that reached a terminal state. */
  private terminalResult(job: CommandJob): ToolResult {
    const body = jobBody(job);
    const output = excerpt(body || '(no output)', 4000);
    const durationMs = (job.endedAt ?? Date.now()) - job.startedAt;
    const payload = commandProgress(job);
    const note =
      job.reason === 'timeout'
        ? ` (timeout after ${job.hardDeadlineMs}ms; process tree terminated)`
        : job.reason === 'cancel'
          ? ' (cancelled; process tree terminated)'
          : job.reason === 'stop'
            ? ' (stopped by the agent; process tree terminated)'
            : job.reason === 'spawn-failed'
              ? ' (command failed to start)'
              : '';
    const held = (job.stdioHeldOpen ? "\n[a descendant process still holds this command's output pipe; it outlived the shell]" : '') +
      (job.reason === 'timeout' ? '\n[The explicit deadline stopped this command; this is not a source diagnostic. Inspect tool/environment health before choosing one justified retry or an alternative check. Do not repeat the same timeout unchanged.]' : '');
    if (job.reason === 'spawn-failed') {
      return {
        ok: false,
        status: job.status,
        jobId: job.id,
        durationMs,
        payload,
        output: `${output}\n[exit 1${note}]${held}`,
        errorSignature: errorSignature(body || 'command failed to start'),
      };
    }
    if (job.reason || (job.exitCode ?? 0) !== 0) {
      return {
        ok: false,
        status: job.status,
        jobId: job.id,
        durationMs,
        payload,
        ...(job.exitCode !== undefined ? { exitCode: job.exitCode } : {}),
        output: `${output}\n[exit ${job.exitCode ?? 1}${note}]${held}`,
        errorSignature: errorSignature(body || `command ${job.reason ?? 'failed'}`),
      };
    }
    const stderrFailed = !job.stdout.trim() && job.stderr.trim().length > 0 && STDERR_FAIL_RE.test(job.stderr);
    if (stderrFailed) {
      return {
        ok: false,
        // The process did exit 0; calling this a failure is this layer's reading
        // of its stderr, so the raw fact is still reported as 0.
        exitCode: 0,
        status: 'exited',
        jobId: job.id,
        durationMs,
        payload,
        output: `${output}\n[exit 0 but stderr indicates failure]`,
        errorSignature: errorSignature(job.stderr),
      };
    }
    return { ok: true, exitCode: 0, status: 'exited', jobId: job.id, durationMs, payload, output: excerpt(body || '(ok)', 4000) };
  }
  /** The result for one job, running or finished. */
  private snapshot(job: CommandJob): ToolResult {
    if (job.status === 'running') {
      return {
        ok: true,
        status: 'running',
        jobId: job.id,
        durationMs: Date.now() - job.startedAt,
        payload: commandProgress(job),
        output:
          `${this.summaryLine(job)}\n${excerpt(jobBody(job), 2500) || '(no output yet)'}\n${commandProgressNote(job)}\n` +
          `[Not finished — nothing is verified yet. Poll again with {"action":"status","id":"${job.id}"}, or stop it with {"action":"stop","id":"${job.id}"}.]`,
      };
    }
    const terminal = this.terminalResult(job);
    return { ...terminal, output: `${this.summaryLine(job)}\n${terminal.output}` };
  }

  /** Kill the whole process tree: a shell wrapper must not leave grandchildren
   *  (servers, watchers, GUI apps) behind. */
  private killTree(child: ReturnType<typeof spawn>, signal: 'SIGKILL' | 'SIGTERM' = 'SIGKILL'): void {
    const isWindows = process.platform === 'win32';
    const directKill = (): void => {
      try {
        if (child.exitCode == null && child.signalCode == null) child.kill(signal);
      } catch { /* already gone */ }
    };
    try {
      if (isWindows && child.pid) {
        // Never block Electron's main event loop while Windows tears down a
        // compiler tree. Status, cancellation, and the UI must keep responding.
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, directKill);
        return;
      } else if (child.pid) {
        try {
          process.kill(-child.pid, signal);
        } catch {
          child.kill(signal);
        }
      }
    } catch {
      /* best effort — the direct kill below is the backstop */
    }
    directKill();
  }
  dispose(): void {
    for (const [id, child] of this.children) {
      const job = this.jobs.get(id);
      this.killTree(child, 'SIGTERM');
      if (job) this.settle(job, 'stopped', { reason: 'stop' });
    }
    this.children.clear();
    this.jobs.clear();
  }
}

/**
 * Registry for hosts that own none (cowork chat agents have no Executor). Every
 * command path needs a home for the jobs it reports, even when the caller never
 * passes a registry.
 */
const hostCommands = new BackgroundCommandRegistry();

/**
 * Commands are never a blocking wait for output. Every call answers with a
 * STATUS: `exited`/`stopped` with an exit code, or `running` with a job id that
 * stays pollable. A process that crashed — or that left a descendant holding the
 * inherited stdio pipes — therefore always reports instead of wedging the turn.
 */
export function toolRunCommand(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  params = normalizeCommandParams(params);
  const registry = ctx.backgroundCommands ?? hostCommands;
  const action = String(params['action'] ?? 'run');

  if (action === 'status') {
    const raw = typeof params['id'] === 'string' ? params['id'].trim() : '';
    let waitMs: number;
    try {
      waitMs = pollWaitMs(params['waitMs']);
    } catch (err) {
      return Promise.resolve(fail((err as Error).message));
    }
    return registry.status(raw || undefined, waitMs);
  }
  if (action === 'stop') {
    const id = typeof params['id'] === 'string' ? params['id'].trim() : '';
    if (!id) return Promise.resolve(fail('run_command stop: provide the "id" of the managed command to stop.'));
    return registry.stop(id);
  }

  const command = String(params['command'] ?? '');
  if (!command) return Promise.resolve(fail('run_command: missing "command"'));
  if (ctx.signal?.aborted) return Promise.resolve(fail('Command cancelled before launch.'));
  let runCwd = ctx.cwd;
  const rawCwd = typeof params['cwd'] === 'string' && params['cwd'].trim() ? params['cwd'].trim() : undefined;
  if (rawCwd) {
    try {
      const resolved = ctx.guard ? ctx.guard.resolve(rawCwd) : path.resolve(ctx.cwd, rawCwd);
      if (ctx.guard) {
        try {
          ctx.guard.assertInside(resolved);
        } catch {
          ctx.guard.assertReadable(resolved);
        }
      }
      runCwd = resolved;
    } catch (err) {
      return Promise.resolve(fail(`run_command: invalid cwd "${rawCwd}": ${(err as Error).message}`));
    }
  } else if (/^\s*git\b/i.test(command) && !existsSync(path.join(ctx.cwd, '.git'))) {
    try {
      const preferred = readRuntimeSelection().projectPath;
      if (preferred && existsSync(path.join(preferred, '.git'))) {
        runCwd = preferred;
      }
    } catch { /* ignore */ }
  }

  if (params['background'] === true) return registry.start(command, runCwd, Number(params['startupWaitMs'] ?? 1500));

  let timeoutMs: number;
  let waitMs: number;
  try {
    timeoutMs = commandTimeout(params['timeoutMs']);
    waitMs = commandWaitMs(params['waitMs']);
  } catch (err) {
    return Promise.resolve(fail((err as Error).message));
  }
  return registry.run(command, runCwd, { timeoutMs, waitMs, signal: ctx.signal });
}

/**
 * A command that has not finished yet. Nothing may be derived from such a
 * result — no evidence, no plan-step completion, no "verification passed".
 */
export function isCommandPending(result: ToolResult): boolean {
  return result.status === 'running';
}

/**
 * The command a command-tool result belongs to. A status poll carries the job's
 * own command, so a long verification that finished while the agent was polling
 * can still be recorded as evidence.
 */
export function commandResultSource(result: ToolResult, params: Record<string, unknown>): string {
  const own = typeof params['command'] === 'string' ? params['command'].trim() : '';
  if (own) return own;
  const payload = result.payload as { command?: unknown } | undefined;
  return typeof payload?.command === 'string' ? payload.command : '';
}
export function toolListSkills(ctx: ToolContext): ToolResult {
  if (!ctx.skills) return fail('skills not available');
  const skills = ctx.skills.list();
  if (skills.length === 0) return { ok: true, output: '(no skills yet)' };
  return {
    ok: true,
    output: skills
      .map(
        (s) =>
          `${s.name}@${String(s.version ?? '1')} — ${s.description} (${s.createdBy}${s.scope ? `, ${s.scope}` : ''}${s.specialists?.length ? `; specialists: ${s.specialists.join(', ')}` : ''})`,
      )
      .join('\n'),
  };
}

export function toolCreateSkill(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.skills) return fail('skills not available');
  try {
    const global = params['global'] === true;
    const skill = ctx.skills.create({
      name: String(params['name'] ?? ''),
      description: String(params['description'] ?? ''),
      instructions: String(params['instructions'] ?? ''),
      createdBy: 'agent',
      scope: global ? 'global' : 'project',
    });
    return {
      ok: true,
      output: `Skill "${skill.name}" saved ${global ? 'GLOBALLY (available in every project)' : 'in this project'}. It will be available in future tasks.`,
    };
  } catch (err) {
    return fail(`create_skill failed: ${(err as Error).message}`);
  }
}

const MEMORY_TYPE_VALUES = new Set([
  'project',
  'architecture',
  'decision',
  'task',
  'failure',
  'preference',
  'fact',
  'constraint',
  'lesson',
  'pattern',
  'task_result',
  'project_convention',
  'evidence',
  'observation',
]);

/**
 * Agent-facing memory tool: inspect what has been learned (list/search) and
 * drive the learning lifecycle (promote/verify/archive/record_verified/
 * promote_scope) under the store's own trust rules — a candidate only becomes
 * verified with real evidence, and only verified memories become durable.
 * Reads and writes are visibility-filtered through ctx.memoryContext, so the
 * main agent never sees specialist-private memories and vice versa.
 * Success-pattern recording is deliberately NOT agent-callable: patterns form
 * only from verified task completions (the completion path and the post-run
 * reflection pass call recordSuccessObservation directly).
 */
export async function toolMemory(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  if (!ctx.memory) return fail('memory: no memory store is available in this session.');
  const memory = ctx.memory;
  const action = String(params['action'] ?? '');
  const optString = (name: string): string | undefined => {
    const v = params[name];
    const s = typeof v === 'string' ? v.trim() : '';
    return s || undefined;
  };
  const id = String(params['id'] ?? '');
  try {
    switch (action) {
      case 'list': {
        const entries = memory.query(
          { type: optString('type') as never, scope: optString('scope'), limit: Math.max(1, Number(params['limit']) || Infinity) },
          ctx.memoryContext,
        );
        if (entries.length === 0) return { ok: true, output: '(no memories match — nothing recorded yet for this scope)' };
        const body = entries.map((e) => `${e.id} [${e.type}] (${e.status ?? 'candidate'}, confidence ${e.confidence.toFixed(2)}) ${e.claim}`).join('\n');
        return { ok: true, output: `${entries.length} memory(ies):\n${body}\nUse these ids with memory promote/verify/archive/promote_scope.` };
      }
      case 'search': {
        const results = await memory.search(String(params['query'] ?? ''), {
          limit: Math.max(1, Number(params['limit']) || Infinity),
          ctx: ctx.memoryContext,
        });
        if (results.length === 0) return { ok: true, output: '(no matching memories)' };
        const body = results.map((r) => `${r.id} [${r.type}] (${r.status}, score ${r.score.toFixed(2)}) ${r.claim}`).join('\n');
        return { ok: true, output: `${results.length} match(es):\n${body}` };
      }
      case 'promote': {
        const to = String(params['to'] ?? 'verified') as 'verified' | 'durable';
        const e = memory.promote(id, { to, evidence: optString('evidence'), verifiedBy: 'agent' });
        if (!e) return fail(`memory promote: no memory with id "${id}". Inspect with action "list" first.`);
        return { ok: true, output: `Memory ${e.id} promoted to ${e.status}.` };
      }
      case 'verify': {
        const e = memory.verify(id, { evidence: optString('evidence'), by: 'agent' });
        if (!e) return fail(`memory verify: no memory with id "${id}". Inspect with action "list" first.`);
        return { ok: true, output: `Memory ${e.id} re-verified (status: ${e.status ?? 'verified'}).` };
      }
      case 'archive': {
        const archived = memory.archive(id);
        if (!archived) return fail(`memory archive: no memory with id "${id}". Inspect with action "list" first.`);
        return { ok: true, output: `Memory ${id} archived — history preserved, excluded from retrieval.` };
      }
      case 'record_verified': {
        const type = String(params['type'] ?? '');
        if (!MEMORY_TYPE_VALUES.has(type)) {
          return fail(`memory record_verified: unknown type "${type}". Use one of: ${[...MEMORY_TYPE_VALUES].join(', ')}.`);
        }
        const { entry, supersededIds } = memory.recordVerified({
          type: type as never,
          claim: String(params['claim'] ?? ''),
          scope: String(params['scope'] ?? ctx.guard.lock.name),
          evidence: String(params['evidence'] ?? ''),
          sourceType: 'model_inference',
          replaces: Array.isArray(params['replaces']) ? (params['replaces'] as unknown[]).map(String) : undefined,
        });
        return {
          ok: true,
          output: `Verified memory ${entry.id} recorded.${supersededIds.length ? ` Superseded: ${supersededIds.join(', ')}.` : ''}`,
        };
      }
      case 'promote_scope': {
        const e = memory.promoteScope(id, String(params['to'] ?? '') as never, { reason: optString('reason'), by: 'agent' });
        if (!e) return fail(`memory promote_scope: no memory with id "${id}". Inspect with action "list" first.`);
        return { ok: true, output: `Memory ${e.id} visibility promoted to ${e.visibility ?? 'project'}.` };
      }
      default:
        return fail(`memory: unknown action "${action}".`);
    }
  } catch (err) {
    return fail(`memory ${action} failed: ${(err as Error).message}`);
  }
}

export function toolUpdateSkill(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.skills) return fail('skills not available');
  try {
    const skill = ctx.skills.update(String(params['name'] ?? ''), {
      ...(typeof params['description'] === 'string' ? { description: params['description'] } : {}),
      ...(typeof params['instructions'] === 'string' ? { instructions: params['instructions'] } : {}),
    });
    return { ok: true, output: `Skill "${skill.name}" updated. Use use_skill to load its updated instructions.` };
  } catch (error) {
    return fail(`update_skill failed: ${(error as Error).message}`);
  }
}

export async function toolListMcp(ctx: ToolContext): Promise<ToolResult> {
  if (!ctx.mcp) return fail('MCP support is not available in this session.');
  const tools = await ctx.mcp.listAllTools();
  const scopes = ctx.mcp.serverScopes();
  return {
    ok: true,
    output: JSON.stringify(
      {
        servers: ctx.mcp.servers().map((server) => ({ name: server.name, scope: scopes[server.name] })),
        tools: tools.map((tool) => ({ name: `mcp:${tool.server}:${tool.name}`, description: tool.description, inputSchema: tool.inputSchema })),
        errors: ctx.mcp.discoveryFailures(),
      },
      null,
      2,
    ),
  };
}

export function toolConfigureMcp(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.mcp) return fail('MCP support is not available in this session.');
  try {
    const name = String(params['name'] ?? '');
    const existing = ctx.mcp.servers().find((server) => server.name === name);
    const existingScope = ctx.mcp.serverScopes()[name];
    const scope = typeof params['global'] === 'boolean' ? (params['global'] ? 'global' : 'project') : (existingScope ?? 'project');
    if (existing?.env && existingScope && existingScope !== scope) {
      return fail(
        `MCP server "${name}" has saved credentials. Move it between project and global settings through secure settings so its credentials are not copied into the wrong scope.`,
      );
    }
    ctx.mcp.addServer(
      {
        ...existing,
        name,
        command: typeof params['command'] === 'string' ? params['command'] : (existing?.command ?? ''),
        ...(Array.isArray(params['args']) ? { args: params['args'] as string[] } : {}),
      },
      scope,
    );
    return { ok: true, output: `MCP server "${name}" ${existing ? 'updated' : 'added'} in ${scope} settings. Call list_mcp now to discover its tools and exact input schemas.` };
  } catch (error) {
    return fail(`configure_mcp failed: ${(error as Error).message}`);
  }
}

export function toolListConnections(ctx: ToolContext): ToolResult {
  const registry = ctx.connections ?? new ConnectionRegistry();
  return { ok: true, output: registry.renderForAgent() };
}

export async function toolWebSearch(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  try {
    const registry = ctx.connections ?? new ConnectionRegistry();
    let id = typeof params['connectionId'] === 'string' ? params['connectionId'] : '';
    if (!id) {
      const allSearch = registry
        .list()
        .filter((c) => ['brave', 'tavily', 'pikpam'].includes(c.provider) && c.capabilities.includes('web.search') && c.hasCredential);
      const dedicated = allSearch.filter((c) => c.provider === 'brave' || c.provider === 'tavily');
      const choices = dedicated.length > 0 ? dedicated : allSearch;
      if (choices.length !== 1)
        return fail(
          choices.length
            ? 'Multiple search APIs are available. Use list_connections and choose an exact connectionId for web_search.'
            : 'Sign in to Pikpam / PikRouter for built-in web search, or connect a Brave or Tavily Search API in Connections → Custom APIs, or use an already-granted API/MCP search tool. A browser is not required for API research.',
        );
      id = choices[0]!.id;
    }
    const result = await registry.webSearch(
      id,
      String(params['query'] ?? ''),
      params['count'] === undefined ? 8 : Number(params['count']),
      ctx.signal,
      {
        ...(typeof params['country'] === 'string' && params['country'].trim() ? { country: params['country'].trim() } : {}),
        ...(typeof params['language'] === 'string' && params['language'].trim() ? { language: params['language'].trim() } : {}),
        ...(typeof params['page'] === 'number' && Number.isInteger(params['page']) ? { page: params['page'] } : {}),
      },
    );
    return { ok: true, output: JSON.stringify(result) };
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Search API failed. Check its connection.');
  }
}

export async function toolConnectionRead(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  try {
    const registry = ctx.connections ?? new ConnectionRegistry();
    const operation = params['operation'] as ConnectionOperation | undefined;
    const documentationUrl = normalizeConnectionDocumentationUrl(params['documentationUrl']);
    if (operation && (operation.method !== 'GET' || operation.risk !== 'read'))
      return fail('connection_read accepts read-only GET operations. Use the normal write approval flow for mutations.');
    if (operation && !documentationUrl) return fail('A new read operation needs an official HTTPS documentationUrl. Read the provider documentation first.');
    const result = await registry.resolveAndExecuteRead(
      {
        connectionId: String(params['connectionId'] ?? ''),
        ...(typeof params['operationId'] === 'string' ? { operationId: params['operationId'] } : {}),
        ...(operation ? { operation, documented: true } : {}),
      },
      params['query'] as Record<string, unknown> | undefined,
    );
    const store = connectionResponses(ctx.connectionResponseScope);
    const view = store.inspect({ responseId: store.put(result.data) });
    return { ok: true, output: `${result.message}\n${JSON.stringify(view)}` };
  } catch (error) {
    return fail(`connection_read failed: ${(error as Error).message}`);
  }
}

export function toolInspectConnectionResponse(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  try {
    return { ok: true, output: JSON.stringify(connectionResponses(ctx.connectionResponseScope).inspect(params as unknown as ConnectionResponseQuery)) };
  } catch (error) {
    return fail(`inspect_connection_response failed: ${(error as Error).message}`);
  }
}

export function toolUpdateConnection(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  try {
    const registry = ctx.connections ?? new ConnectionRegistry();
    const profile = registry.get(String(params['connectionId'] ?? ''));
    if (!profile) return fail('Saved connection not found. Call list_connections and use its exact connection id.');
    const remembered = registry.rememberCapabilities(profile.id, params['operations'] as unknown[] | undefined, typeof params['documentationUrl'] === 'string' ? params['documentationUrl'] : undefined);
    let saved = registry.save({
      ...remembered,
      ...(typeof params['label'] === 'string' ? { label: params['label'] } : {}),
      ...(typeof params['documentationUrl'] === 'string' ? { documentationUrl: params['documentationUrl'] } : {}),
    });
    if (typeof params['validationOperationId'] === 'string') saved=registry.setValidationOperation(saved.id,params['validationOperationId']);
    return { ok: true, output: JSON.stringify({ id: saved.id, label: saved.label, capabilities: saved.capabilities, operations: saved.operations, message: 'Connection knowledge saved for future tasks. No API operation was executed.' }) };
  } catch (error) {
    return fail(`update_connection failed: ${(error as Error).message}`);
  }
}

export function toolUseSkill(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.skills) return { ok: false, output: 'skills not available', errorSignature: 'skills-unavailable' };
  const activation = ctx.skills.activate(String(params['name'] ?? ''), ctx.skillContext);
  if (!activation.ok || !activation.skill || !activation.identity) {
    const output = activation.message ?? `Unknown skill: ${params['name']}. Use list_skills to see existing ones, or create it yourself with create_skill.`;
    return {
      ok: false,
      output,
      errorSignature: activation.code === 'SKILL_REQUIREMENTS_UNMET' ? 'skill-requirements-unmet' : 'unknown-skill',
    };
  }
  const { skill, identity } = activation;
  return { ok: true, output: `SKILL ${skill.name}@${identity.version} [${identity.scope}, ${identity.contentHash.slice(0, 12)}]: ${skill.description}\n${skill.instructions}` };
}

export function toolUseSkillReference(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.skills) return fail('skills not available');
  const reference = ctx.skills.readReference(String(params['skill'] ?? ''), String(params['path'] ?? ''));
  if (!reference.ok) return { ok: false, output: `${reference.code}: ${reference.message}`, errorSignature: 'skill-reference-denied' };
  return { ok: true, output: `SKILL REFERENCE ${String(params['skill'])}/${String(params['path'])}\n${reference.content}` };
}

export async function toolWebFetch(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const url = String(params['url'] ?? '');
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return fail('web_fetch: url must start with http(s)://');
  }
  const requestedChars = Number(params['maxChars']);
  const maxChars = Number.isFinite(requestedChars) && requestedChars > 0 ? Math.min(requestedChars, 120_000) : 40_000;
  // render:true loads the URL in the in-app browser and returns the RENDERED
  // DOM text — the only way to see JS-built pages (SPAs) that static fetch
  // cannot. The session's previous page is restored afterwards.
  if (params['render'] === true) {
    const bridge = ctx.browser;
    if (!bridge || !bridge.available()) {
      return fail('web_fetch render:true needs the in-app browser (desktop app). Use plain web_fetch or browse instead.');
    }
    try {
      const prevUrl = bridge.state().url;
      await bridge.navigate(url);
      const shot = await bridge.screenshot();
      let text = (shot.textDigest ?? '').replace(/\s+/g, ' ').trim();
      if (!prevUrl || bridge.state().url !== prevUrl) {
        await bridge.navigate(prevUrl || 'about:blank').catch(() => {});
      }
      if (!text) return fail(`web_fetch render: ${url} produced no readable text`);
      return { ok: true, output: excerpt(text, maxChars) };
    } catch (err) {
      return fail(`web_fetch render failed: ${(err as Error).message}`);
    }
  }
  const timeoutMs = 20_000;
  const maxBodyBytes = 4 * 1024 * 1024;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
  return fetchWithApiTransport(url, { headers: { 'user-agent': 'hermes-agent/0.1' }, redirect: 'follow', signal: controller.signal })
    .then(async (res) => {
      if (!res.ok) return fail(`web_fetch: HTTP ${res.status} for ${url}`);
      const type = res.headers.get('content-type') ?? '';
      let text = '';
      // Stream with a byte cap so a huge or lying Content-Length response can
      // never exhaust memory; only the first maxBodyBytes is ever buffered.
      const reader = res.body?.getReader();
      if (reader) {
        const decoder = new TextDecoder();
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          text += decoder.decode(value, { stream: true });
          if (received >= maxBodyBytes) {
            void reader.cancel().catch(() => {});
            break;
          }
        }
        text += decoder.decode();
      }
      if (type.includes('html')) {
        text = text
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&#39;|&quot;/g, '"');
      }
      text = text.replace(/\s+/g, ' ').trim();
      return { ok: true, output: excerpt(text || '(empty page)', maxChars) };
    })
    .catch((err) => fail(`web_fetch failed: ${(err as Error).message}`))
    .finally(() => clearTimeout(timer));
}

/**
 * Render page facts captured alongside a screenshot into bounded tool output.
 * Gives text-only models (and lazy vision models) real grounding: whether the
 * console is clean, what the page actually says, and if loading had finished.
 */
export function formatPageDiagnostics(shot: { consoleErrors?: string[]; textDigest?: string; loadIncomplete?: boolean }): string {
  const parts: string[] = [];
  if (Array.isArray(shot.consoleErrors)) {
    const errors = shot.consoleErrors.filter(Boolean).slice(-8);
    parts.push(errors.length > 0 ? `CONSOLE PROBLEMS (${errors.length}):\n${errors.map((e) => `  - ${e}`).join('\n')}` : 'CONSOLE PROBLEMS: none');
  }
  if (shot.loadIncomplete) parts.push('PAGE LOAD: incomplete — the document was still loading; wait and screenshot again before judging the render');
  const text = (shot.textDigest ?? '').trim();
  if (text) parts.push(`PAGE TEXT (digest):\n${text}`);
  return parts.join('\n');
}

export async function toolBrowse(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const redactOut = (res: ToolResult): ToolResult => ({
    ...res,
    output: getPersonalVault().redact(getVault().redact(res.output)),
  });
  if (!ctx.browser || !ctx.browser.available()) {
    return {
      ok: false,
      output: 'browse: no in-app browser connected (run the desktop app: npm run app)',
      errorSignature: 'browser-unavailable',
    };
  }
  const action = String(params['action'] ?? (params['url'] ? 'navigate' : 'screenshot'));
  try {
    switch (action) {
      case 'navigate': {
        const url = normalizeUrl(String(params['url'] ?? ''));
        const st = await ctx.browser.navigate(url);
        // Non-visual evidence rides along with every navigation when the
        // bridge supports page probes — the default "look", cheaper than vision.
        const evidence = await collectBrowserEvidence(ctx.browser).catch(() => undefined);
        return redactOut({
          ok: true,
          output: `navigated to ${st.url} — "${st.title}"${evidence && evidence.collected ? `\n${formatBrowserEvidence(evidence)}` : ''}`,
        });
      }
      case 'evidence': {
        // Structured non-visual verification pass: DOM, accessibility,
        // layout, styles, console — no screenshot. With "viewports", the
        // page is re-probed at each size (mobile/tablet/desktop or WxH) for
        // responsive verification. The escalation to a screenshot is for
        // genuinely visual criteria only.
        const viewports = resolveViewports(params['viewports']);
        if (viewports && viewports.length > 1) {
          const responsive = await collectViewportEvidence(ctx.browser, viewports);
          return redactOut({ ok: true, output: formatResponsiveEvidence(responsive) });
        }
        const evidence = await collectBrowserEvidence(ctx.browser);
        return redactOut({ ok: true, output: formatBrowserEvidence(evidence) });
      }
      case 'back': {
        const st = await ctx.browser.back();
        return redactOut({ ok: true, output: `back to ${st.url} — "${st.title}"` });
      }
      case 'forward': {
        const st = await ctx.browser.forward();
        return redactOut({ ok: true, output: `forward to ${st.url} — "${st.title}"` });
      }
      case 'reload': {
        const st = await ctx.browser.reload();
        return redactOut({ ok: true, output: `reloaded ${st.url} — "${st.title}"` });
      }
      case 'click': {
        const selector = typeof params['selector'] === 'string' && params['selector'] ? String(params['selector']) : undefined;
        if (selector) {
          if (!ctx.browser.clickSelector) return fail('browse click by selector is not supported by this browser');
          const st = await ctx.browser.clickSelector(selector);
          return redactOut({ ok: true, output: `clicked element "${selector}" on ${st.url}` });
        }
        const x = Number(params['x'] ?? 0);
        const y = Number(params['y'] ?? 0);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return fail('browse click: x and y must be numbers (or use "selector")');
        const st = await ctx.browser.click(x, y);
        return redactOut({ ok: true, output: `clicked (${x}, ${y}) on ${st.url}` });
      }
      case 'hover': {
        if (!ctx.browser.hover) return fail('browse hover is not supported by this browser');
        const st = await ctx.browser.hover(Number(params['x'] ?? 0), Number(params['y'] ?? 0));
        return redactOut({ ok: true, output: `hovered (${params['x']}, ${params['y']}) on ${st.url}` });
      }
      case 'scroll': {
        if (!ctx.browser.scroll) return fail('browse scroll is not supported by this browser');
        const st = await ctx.browser.scroll(Number(params['x'] ?? 640), Number(params['y'] ?? 450), Number(params['deltaY'] ?? 300));
        const position = await ctx.browser.evaluate?.('({x:window.scrollX,y:window.scrollY,height:document.documentElement.scrollHeight,viewport:window.innerHeight})').catch(() => undefined);
        const state = position && typeof position === 'object' ? position as Record<string, unknown> : undefined;
        return redactOut({ ok: true, output: `scrolled ${Number(params['deltaY'] ?? 300)}px on ${st.url}` + (typeof state?.['y'] === 'number' ? `; position x=${state['x']}, y=${state['y']}, page height=${state['height']}, viewport=${state['viewport']}` : ''), ...(state ? { payload: { browserPosition: state } } : {}) });
      }
      case 'fill': {
        if (!ctx.browser.fill) return fail('browse fill is not supported by this browser');
        const sel = String(params['selector'] ?? '');
        if (!sel) return fail('browse fill: "selector" is required');
        const st = await ctx.browser.fill(sel, String(params['text'] ?? ''));
        return redactOut({ ok: true, output: `filled "${sel}" with ${String(params['text'] ?? '').length} character(s) on ${st.url}` });
      }
      case 'select': {
        if (!ctx.browser.select) return fail('browse select is not supported by this browser');
        const st = await ctx.browser.select(String(params['selector'] ?? ''), String(params['value'] ?? ''));
        return redactOut({ ok: true, output: `selected "${params['value']}" in "${params['selector']}" on ${st.url}` });
      }
      case 'press': {
        if (!ctx.browser.press) return fail('browse press is not supported by this browser');
        const st = await ctx.browser.press(String(params['key'] ?? 'Enter'));
        return redactOut({ ok: true, output: `pressed key "${params['key'] ?? 'Enter'}" on ${st.url}` });
      }
      case 'wait': {
        if (!ctx.browser.wait) return fail('browse wait is not supported by this browser');
        const rawMs = Number(params['ms'] ?? 1000);
        const ms = Number.isFinite(rawMs) ? Math.max(0, rawMs) : 1000;
        const st = await ctx.browser.wait(ms);
        return redactOut({ ok: true, output: `waited ${ms}ms on ${st.url}` });
      }
      case 'type': {
        const text = String(params['text'] ?? '');
        if (!text) return fail('browse type: "text" is required');
        const st = await ctx.browser.type(text);
        return redactOut({ ok: true, output: `typed ${text.length} character(s) on ${st.url}` });
      }
      case 'resize':
      case 'viewport':
      case 'set_viewport': {
        if (!ctx.browser.setViewport) return fail('browse resize is not supported by this browser');
        const target = resolveSingleViewport(params);
        if (!target) {
          return fail(
            `browse ${action}: provide a valid preset (${Object.keys(VIEWPORT_PRESETS).join(', ')}), "WxH" string, or numeric width (240-3840) and height (240-2160)`,
          );
        }
        const st = await ctx.browser.setViewport(target.width, target.height);
        const label = target.preset ? ` (${target.preset})` : '';
        return redactOut({
          ok: true,
          output: `resized browser viewport to ${target.width}x${target.height}${label} on ${st.url || '(blank page)'}`,
          payload: {
            viewport: {
              width: target.width,
              height: target.height,
              ...(target.preset ? { preset: target.preset } : {}),
            },
          },
        });
      }
      case 'screenshot': {
        const optionalSize = resolveSingleViewport(params);
        if (optionalSize && ctx.browser.setViewport) {
          await ctx.browser.setViewport(optionalSize.width, optionalSize.height);
        }
        const shot = await ctx.browser.screenshot();
        if (!shot.pngBase64) return fail('browse: screenshot was empty — the browser surface is not ready yet');
        const mime = shot.mime ?? 'image/png';
        const ext = mime === 'image/jpeg' ? 'jpeg' : mime === 'image/webp' ? 'webp' : 'png';
        const diagnostics = formatPageDiagnostics(shot);
        const vpTag = shot.state.viewport
          ? ` at ${shot.state.viewport.width}x${shot.state.viewport.height}`
          : optionalSize
            ? ` at ${optionalSize.width}x${optionalSize.height}`
            : '';
        return redactOut({
          ok: true,
          output:
            `screenshot of ${shot.state.url} — "${shot.state.title}"${vpTag} (${Math.round((shot.pngBase64.length * 3) / 4 / 1024)} KB ${ext} attached)` +
            (diagnostics ? `\n${diagnostics}` : ''),
          image: `data:${mime};base64,${shot.pngBase64}`,
        });
      }
      default:
        return fail(`browse: unknown action "${action}" (navigate|screenshot|evidence|resize|viewport|back|forward|reload|click|hover|scroll|type|fill|select|press|wait)`);
    }
  } catch (err) {
    return redactOut(fail(`browse failed: ${(err as Error).message}`));
  }
}

export function toolVaultList(params: Record<string, unknown>): ToolResult {
  const pv = getPersonalVault();
  const policy = pv.getPolicy();
  if (!policy.agentAccessEnabled) {
    return {
      ok: true,
      output: JSON.stringify({
        agentAccessEnabled: false,
        items: [],
        message: 'Personal Vault agent autofill is currently disabled in Settings -> Vault.',
      }),
    };
  }
  const rawCat = typeof params['category'] === 'string' ? params['category'].trim().toLowerCase() : '';
  const category =
    rawCat === 'login' || rawCat === 'card' || rawCat === 'identity' || rawCat === 'note'
      ? (rawCat as PersonalVaultCategory)
      : undefined;
  const query = typeof params['query'] === 'string' ? params['query'] : undefined;
  const site = typeof params['site'] === 'string' ? params['site'] : undefined;
  return {
    ok: true,
    output: JSON.stringify({
      agentAccessEnabled: true,
      enforceSiteMatch: policy.enforceSiteMatch,
      blockInsecureHttp: policy.blockInsecureHttp,
      items: pv.list({ category, query, site }),
    }),
  };
}

export interface PreparedVaultFillEntry {
  field: string;
  label: string;
  selector?: string;
  mode?: 'fill' | 'type';
  value: string;
  secret: boolean;
}

export function prepareVaultFillEntries(
  params: Record<string, unknown>,
):
  | {
      ok: true;
      itemLabel: string;
      sites: string[];
      policy: PersonalVaultPolicy;
      entries: PreparedVaultFillEntry[];
      submitSelector?: string;
      target: 'browser' | 'desktop';
    }
  | { ok: false; output: string } {
  const pv = getPersonalVault();
  const policy = pv.getPolicy();
  if (!policy.agentAccessEnabled) {
    return {
      ok: false,
      output: 'Personal Vault agent autofill is disabled in Settings -> Vault. Ask the user to enable it if they want you to autofill saved credentials.',
    };
  }
  const itemId = String(params['itemId'] ?? '').trim();
  if (!itemId) {
    return { ok: false, output: 'vault_fill: itemId is required. Call vault_list first.' };
  }
  const meta = pv.getMeta(itemId);
  if (!meta) {
    return { ok: false, output: `vault_fill: Vault item "${itemId}" not found. Call vault_list to see available items.` };
  }

  const rawRequests: Array<{ field: string; selector?: string; mode?: 'fill' | 'type' }> = [];
  if (Array.isArray(params['fields']) && params['fields'].length > 0) {
    for (const row of params['fields']) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const fName = String(r['field'] ?? '').trim();
      if (!fName) continue;
      rawRequests.push({
        field: fName,
        selector: typeof r['selector'] === 'string' && r['selector'].trim() ? r['selector'].trim() : undefined,
        mode: r['mode'] === 'type' ? 'type' : 'fill',
      });
    }
  } else if (typeof params['field'] === 'string' && params['field'].trim()) {
    rawRequests.push({
      field: params['field'].trim(),
      selector: typeof params['selector'] === 'string' && params['selector'].trim() ? params['selector'].trim() : undefined,
      mode: params['mode'] === 'type' ? 'type' : 'fill',
    });
  }

  if (rawRequests.length === 0) {
    return { ok: false, output: 'vault_fill: Specify a field or fields list to fill.' };
  }

  const entries: PreparedVaultFillEntry[] = [];
  for (const req of rawRequests) {
    const resolved = pv.resolveField(itemId, req.field);
    if (!resolved || !resolved.value) {
      const available = meta.fields.map((f) => f.field).join(', ');
      return {
        ok: false,
        output: `vault_fill: Field "${req.field}" is not available on "${meta.label}". Available fields: ${available || '(none)'}.`,
      };
    }
    entries.push({
      field: resolved.field,
      label: resolved.label,
      selector: req.selector,
      mode: req.mode,
      value: resolved.value,
      secret: resolved.secret,
    });
  }

  const submitSelector = typeof params['submitSelector'] === 'string' && params['submitSelector'].trim()
    ? params['submitSelector'].trim()
    : undefined;
  const target = params['target'] === 'desktop' ? 'desktop' : 'browser';

  return {
    ok: true,
    itemLabel: meta.label,
    sites: meta.sites,
    policy,
    entries,
    submitSelector,
    target,
  };
}

export async function toolVaultFill(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  const prepared = prepareVaultFillEntries(params);
  if (!prepared.ok) return fail(prepared.output);

  if (!ctx.browser || !ctx.browser.available()) {
    return {
      ok: false,
      output: 'vault_fill: no in-app browser connected (navigate to the target page first with browse).',
      errorSignature: 'browser-unavailable',
    };
  }

  const currentUrl = ctx.browser.state().url;
  const hasSecret = prepared.entries.some((e) => e.secret);
  if (hasSecret) {
    const safety = isSafeFillUrl(currentUrl, prepared.policy.blockInsecureHttp);
    if (!safety.ok) return fail(safety.reason ?? 'Unsafe browser URL for vault fill.');
  }
  if (prepared.policy.enforceSiteMatch && prepared.sites.length > 0 && !siteMatchesUrl(prepared.sites, currentUrl)) {
    return fail(`vault_fill: "${prepared.itemLabel}" is restricted to ${prepared.sites.join(', ')}. Current page is ${currentUrl || '(unknown)'}.`);
  }

  let originLabel = currentUrl;
  try {
    originLabel = new URL(currentUrl).origin;
  } catch {
    // Keep raw label when non-standard
  }

  const filledLabels: string[] = [];
  try {
    for (const entry of prepared.entries) {
      if (entry.selector && entry.mode !== 'type') {
        if (!ctx.browser.fill) return fail('vault_fill: browser fill by selector is not supported by this browser.');
        if (entry.secret && ctx.browser.evaluate) {
          await ctx.browser
            .evaluate(
              `(function(sel){var el=document.querySelector(sel);if(el&&el.tagName==='INPUT'&&el.type!=='password'){el.style.setProperty('-webkit-text-security','disc','important');}})(${JSON.stringify(entry.selector)})`,
            )
            .catch(() => {});
        }
        await ctx.browser.fill(entry.selector, entry.value);
      } else {
        await ctx.browser.type(entry.value);
      }
      filledLabels.push(`${entry.label}${entry.secret ? ' [secret]' : ''}`);
    }
    if (prepared.submitSelector) {
      if (!ctx.browser.clickSelector) return fail('vault_fill: submitSelector requires selector click support on this browser.');
      await ctx.browser.clickSelector(prepared.submitSelector);
    }
    return {
      ok: true,
      output: `Filled ${filledLabels.length} vault field(s) from "${prepared.itemLabel}" (${filledLabels.join(', ')}) on ${originLabel} without exposing secret values.${prepared.submitSelector ? ' Clicked submit.' : ''}`,
    };
  } catch (err) {
    const safeMsg = getPersonalVault().redact(getVault().redact((err as Error).message));
    return fail(`vault_fill failed: ${safeMsg}`);
  }
}

export async function toolDelegate(ctx: ToolContext, params: Record<string, unknown>): Promise<ToolResult> {
  let specs: DelegateSpec[] = [];
  const parseResume = (raw: unknown): DelegateSpec['resume'] | undefined => {
    if (!raw || typeof raw !== 'object') return undefined;
    const jobId = String((raw as Record<string, unknown>)['jobId'] ?? '').trim();
    if (!jobId) return undefined;
    return {
      jobId,
      note: typeof (raw as Record<string, unknown>)['note'] === 'string' ? String((raw as Record<string, unknown>)['note']) : undefined,
      allowSkillRecovery: (raw as Record<string, unknown>)['allowSkillRecovery'] === true,
    };
  };
  const parseHandoff = (raw: unknown): SpecialistHandoff | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const source = raw as Record<string, unknown>;
    const parentGoal = typeof source['parentGoal'] === 'string' ? source['parentGoal'].trim() : '';
    if (!parentGoal) return undefined;
    const startingFiles = Array.isArray(source['startingFiles'])
      ? source['startingFiles']
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            path: String(item['path'] ?? '').trim(),
            role: String(item['role'] ?? 'unknown').trim() as SpecialistHandoff['startingFiles'][number]['role'],
            score: Number.isFinite(Number(item['score'])) ? Number(item['score']) : 0,
            ...(typeof item['note'] === 'string' && item['note'].trim() ? { note: item['note'].trim() } : {}),
          }))
          .filter((item) => Boolean(item.path))
      : [];
    const excerpts = Array.isArray(source['excerpts'])
      ? source['excerpts']
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            path: String(item['path'] ?? '').trim(),
            content: String(item['content'] ?? ''),
          }))
          .filter((item) => Boolean(item.path) && Boolean(item.content))
      : [];
    const planSteps = Array.isArray(source['planSteps'])
      ? source['planSteps']
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            description: String(item['description'] ?? '').trim(),
            verification: String(item['verification'] ?? '').trim(),
          }))
          .filter((item) => Boolean(item.description))
      : [];
    const verificationTargets = Array.isArray(source['verificationTargets'])
      ? source['verificationTargets']
          .map((item) => String(item).trim())
          .filter(Boolean)
      : [];
    return { parentGoal, startingFiles, excerpts, planSteps, verificationTargets };
  };
  if (Array.isArray(params['tasks'])) {
    specs = (params['tasks'] as Record<string, unknown>[])
      .map((t) => ({
        agent: String(t['agent'] ?? ''),
        task: String(t['task'] ?? ''),
        criteria: Array.isArray(t['criteria']) ? (t['criteria'] as DelegateSpec['criteria']) : undefined,
        handoff: parseHandoff(t['handoff']),
        resume: parseResume(t['resume']),
      }))
      .filter((t) => t.agent && t.task);
  } else if (params['agent'] && params['task']) {
    specs = [
      {
        agent: String(params['agent']),
        task: String(params['task']),
        criteria: Array.isArray(params['criteria']) ? (params['criteria'] as DelegateSpec['criteria']) : undefined,
        handoff: parseHandoff(params['handoff']),
        resume: parseResume(params['resume']),
      },
    ];
  }
  if (specs.length === 0) return fail('delegate: provide {"tasks":[{"agent":"name","task":"..."}]} — or resume a paused attempt with "resume":{"jobId":"sub-…"}');
  if (params['background'] === true) {
    if (!ctx.delegateBackground) return fail('delegate: no specialist agents configured — create them in Settings → Agents');
    const jobs = ctx.delegateBackground(specs);
    return {
      ok: true,
      output:
        `Started ${jobs.length} background agent(s). Continue independent work, then call agent_status before relying on their results.\n` +
        jobs.map((job) => `[${job.id}] ${job.agent} — ${job.status}`).join('\n'),
    };
  }
  if (!ctx.delegate) return fail('delegate: no specialist agents configured — create them in Settings → Agents');
  const results = await ctx.delegate(specs);
  const filesTouched = [...new Set(results.filter((r) => r.ok).flatMap((r) => r.filesChanged ?? []))];
  const output = results.map((r) => `[${r.agent}] ${r.ok ? 'OK' : 'FAILED'} — task: ${r.task}\n${r.summary}`).join('\n\n');
  return { ok: results.every((r) => r.ok), output: output, ...(filesTouched.length > 0 ? { filesTouched } : {}), payload: { results } };
}

export function toolAgentStatus(ctx: ToolContext, params: Record<string, unknown>): ToolResult {
  if (!ctx.backgroundAgentStatus) return fail('agent_status: no specialist agents configured — create them in Settings → Agents');
  const id = typeof params['id'] === 'string' && params['id'] ? params['id'] : undefined;
  const jobs = ctx.backgroundAgentStatus(id ? [id] : undefined);
  if (jobs.length === 0) return { ok: true, output: id ? `No background agent found for ${id}.` : 'No background agents have been started.' };
  return {
    ok: true,
    output: jobs
      .map((job) => {
        const detail = job.summary ? `\n${job.summary}` : '';
        const identity =
          job.logicalJobId && job.logicalJobId !== job.id
            ? `${job.id}; logical ${job.logicalJobId}; attempt ${job.executionAttempt ?? 1}`
            : job.executionAttempt && job.executionAttempt > 1
              ? `${job.id}; attempt ${job.executionAttempt}`
              : job.id;
        return `[${job.status.toUpperCase()}] ${job.agent} (${identity}) — ${job.task}${detail}`;
      })
      .join('\n\n'),
  };
}

export function toolSessionSearch(
  params: Record<string, unknown>,
  opts: { coworkStore?: CoworkStore; index?: SessionSearchIndex } = {},
): ToolResult {
  const index = opts.index ?? SessionSearchIndex.forHome({ coworkStore: opts.coworkStore });
  const ownsIndex = !opts.index;
  try {
    const rawSource = typeof params['source'] === 'string' ? params['source'].trim().toLowerCase() : 'all';
    const source: SessionSearchSource =
      rawSource === 'coding' || rawSource === 'cowork' ? rawSource : 'all';
    const result = index.search({
      ...(typeof params['query'] === 'string' ? { query: params['query'] } : {}),
      ...(typeof params['sessionId'] === 'string' ? { sessionId: params['sessionId'] } : {}),
      source,
      ...(typeof params['aroundSeq'] === 'number' && Number.isFinite(params['aroundSeq'])
        ? { aroundSeq: params['aroundSeq'] }
        : {}),
      ...(typeof params['window'] === 'number' && Number.isFinite(params['window'])
        ? { window: params['window'] }
        : {}),
      ...(typeof params['since'] === 'string' ? { since: params['since'] } : {}),
      ...(typeof params['limit'] === 'number' && Number.isFinite(params['limit'])
        ? { limit: params['limit'] }
        : {}),
    });
    return {
      ok: true,
      output: formatSessionSearchResult(result),
      payload: result,
    };
  } catch (err) {
    return fail(`session_search failed: ${(err as Error).message}`);
  } finally {
    if (ownsIndex) index.close();
  }
}

export async function toolExecuteCode(
  ctx: ToolContext,
  params: Record<string, unknown>,
  opts: {
    allowedTools: Iterable<string>;
    dispatchTool: ExecuteCodeOptions['dispatchTool'];
    spillDir?: string;
  },
): Promise<ToolResult> {
  const code = typeof params['code'] === 'string' ? params['code'] : '';
  if (!code.trim()) return fail('execute_code: "code" must be a non-empty JavaScript string.');
  const timeoutMs =
    typeof params['timeoutMs'] === 'number' && Number.isFinite(params['timeoutMs'])
      ? params['timeoutMs']
      : undefined;
  const maxToolCalls =
    typeof params['maxToolCalls'] === 'number' && Number.isFinite(params['maxToolCalls'])
      ? params['maxToolCalls']
      : undefined;
  const outcome = await runExecuteCode({
    code,
    cwd: ctx.guard.activeWritableRoot,
    allowedTools: opts.allowedTools,
    dispatchTool: opts.dispatchTool,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(maxToolCalls !== undefined ? { maxToolCalls } : {}),
    signal: ctx.signal,
    ...(opts.spillDir ? { spillDir: opts.spillDir } : {}),
  });
  return formatExecuteCodeResult(outcome);
}

export const TOOL_NAMES = [
  'read_file',
  'write_file',
  'apply_edit',
  'list_files',
  'search_files',
  'run_command',
  'web_search',
  'web_fetch',
  'browse',
  'delegate',
  'agent_status',
  'lsp_diagnostics',
  'lsp_definition',
  'lsp_references',
  'lsp_hover',
  'lsp_symbols',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

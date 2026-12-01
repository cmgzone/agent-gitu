/** Model-facing guidance; execution retains the existing capability checks. */
const text = { type: 'string' };
const number = { type: 'number' };
const boolean = { type: 'boolean' };
const object = { type: 'object', additionalProperties: true };
const strings = { type: 'array', items: text };
type Fields = Record<string, Record<string, unknown>>;
const schemas: Record<string, { fields: Fields; required?: string[] }> = {
  app_manage:{fields:{action:{type:'string',enum:['read_settings','list_repositories','record_coding_review','set_model','set_project','set_settings','list_models','list_tasks','get_task','stop_task','send_task','delete_task','list_checkpoints','rollback_task','list_conversations','send_message','delete_conversation','list_agents','delete_agent','set_agent_model']},provider:text,model:text,projectPath:text,runId:text,checkpointId:text,reviewStatus:text,evidence:strings,conversationId:text,agentId:text,text,input:object},required:['action']},
  mission_manage: { fields: { action: text, id: text, goal: text, agentId: text, criteria: strings, maxSessions: number }, required: ['action'] },
  connection_execute: { fields: { connectionId: text, operationId: text, args: object, query: object, body: object }, required: ['connectionId', 'operationId'] },
  computer_status: { fields: {} },
  computer_handoff: { fields: { reason: text }, required: ['reason'] },
  request_browser_auth: { fields: { mode: { type: 'string', enum: ['signin', 'signup', 'verify'] }, reason: text }, required: ['mode', 'reason'] },
  desktop_screenshot: { fields: {} },
  desktop_input: { fields: { action: text, x: number, y: number, endX: number, endY: number, button: number, text, key: text, delta: number, app: text }, required: ['action'] },
  computer_process: { fields: { action: text, id: text }, required: ['action', 'id'] },
  list_files: { fields: { path: text } },
  read_file: { fields: { path: text, offset: number, limit: number, refresh: boolean }, required: ['path'] },
  search_files: {
    fields: { pattern: text, path: text, mode: text, flags: text, include: strings, exclude: strings, maxResults: number, contextLines: number },
    required: ['pattern'],
  },
  write_file: { fields: { path: text, content: text }, required: ['path', 'content'] },
  apply_edit: { fields: { path: text, oldString: text, newString: text, replaceAll: boolean }, required: ['path', 'oldString', 'newString'] },
  run_command: { fields: { command: text, cwd: text, action: text, id: text, waitMs: number, timeoutMs: number, background: boolean, startupWaitMs: number } },
  browse: { fields: { action: text, url: text, selector: text, text, key: text, path: text, direction: text, timeoutMs: number }, required: ['action'] },
  share_file: { fields: { path: text }, required: ['path'] },
  receive_file: { fields: { artifactId: text, path: text }, required: ['artifactId', 'path'] },
  create_document: {
    fields: {
      path: text,
      title: text,
      subtitle: text,
      style: object,
      sections: { type: 'array', items: object },
      rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null', 'object'] } } },
      columns: { type: 'array', items: object },
      sheets: { type: 'array', items: object },
      image: object,
    },
    required: ['path'],
  },
  gitu_task: { fields: { goal: text, retryOf:text,reviewOf:text, projectPath: text, mode: text, effort: text, timeoutMinutes: number, maxCostUsd: number }, required: ['goal'] },
  spawn_sub_agent: {
    fields: { role: text, objective: text, reason: text, budget: object, permissions: object, skills: strings, background: boolean, provider: text, model: text, effort: text, maxRuntimeMinutes: number },
    required: ['role', 'objective', 'reason'],
  },
  conversation_history: { fields: { query: text, limit: number } },
  search_history: { fields: { query: text, limit: number }, required: ['query'] },
  web_search: { fields: { query: text, count: number, connectionId: text }, required: ['query'] },
  web_fetch: { fields: { url: text }, required: ['url'] },
  agent_memory: { fields: { action: text, text, query: text }, required: ['action'] },
  user_profile: { fields: { action: text, name: text, about: text, preferences: text }, required: ['action'] },
  list_skills: { fields: {} },
  use_skill: { fields: { name: text }, required: ['name'] },
  create_skill: { fields: { name: text, description: text, instructions: text, global: boolean }, required: ['name', 'description', 'instructions'] },
  update_skill: { fields: { name: text, description: text, instructions: text }, required: ['name'] },
  list_mcp: { fields: {} },
  mcp_call: { fields: { tool: text, args: object }, required: ['tool'] },
  configure_mcp: { fields: { name: text, command: text, args: strings, global: boolean }, required: ['name', 'command'] },
  list_connections: { fields: {} },
  connection_read: { fields: { connectionId: text, operationId: text, operation: object, documentationUrl: text, query: object }, required: ['connectionId'] },
  connection_test: { fields: { connectionId: text }, required: ['connectionId'] },
  inspect_connection_response: { fields: { responseId: text, path: text, offset: number, limit: number, fields: strings, search: text, mode: text }, required: ['responseId'] },
  connected_apps: {
    fields: { action: text, service: text, query: text, cursor: text, reason: text, tool: text, args: object, accountId: text, approvalId: text },
    required: ['action'],
  },
  ssh_exec: { fields: { connectionId: text, command: text }, required: ['connectionId', 'command'] },
  update_connection: { fields: { connectionId: text, label: text, documentationUrl: text, operations:{type:'array',items:object}, discoverCapabilities:boolean, validationOperationId:text }, required: ['connectionId'] },
  vault_list: { fields: { category: text, query: text, site: text } },
  vault_fill: {
    fields: {
      itemId: text,
      field: text,
      selector: text,
      mode: text,
      fields: { type: 'array', items: object },
      submitSelector: text,
      target: text,
    },
    required: ['itemId'],
  },
  create_project: { fields: { name: text }, required: ['name'] },
  schedule_manage: { fields: { action: text, id: text, every: text, goal: text, enabled: boolean }, required: ['action'] },
  schedule_followup: { fields: { inMinutes: number, note: text }, required: ['inMinutes', 'note'] },
  message_teammate: { fields: { to: text, text }, required: ['to', 'text'] },
  todo_manage: { fields: { action: text, text, id: text, note: text }, required: ['action'] },
  folder_manage: { fields: { action: text, path: text, label: text, id: text }, required: ['action'] },
  widget_manage: { fields: { action: text, id: text, title: text, kind: text, icon: text, data: object }, required: ['action'] },
  ask_user: { fields: { question: text, detail: text, options: strings, recommended: text }, required: ['question'] },
  request_credential: { fields: { prompt: text, provider: text, requestId: text, connectionId: text, baseUrl: text, label: text, validationPath: text, documentationUrl: text, auth: object }, required: ['prompt', 'provider'] },
  request_permission: { fields: { permission: text, reason: text }, required: ['permission', 'reason'] },
  recommend: { fields: { title: text, reason: text, action: text }, required: ['title', 'reason', 'action'] },
  team_manage: { fields: { action: text, name: text, tagline: text, instructions: text, title: text, topic: text, members: strings, chief: text }, required: ['action'] },
  local_pc: {
    fields: {
      action: {
        type: 'string',
        enum: ['status', 'list_files', 'read_file', 'search_files', 'write_file', 'pull_file', 'drop_file', 'open_url', 'run_command'],
      },
      peer: text,
      path: text,
      pattern: text,
      content: text,
      dataBase64: text,
      url: text,
      command: text,
      cwd: text,
      offset: number,
      limit: number,
      recursive: boolean,
      mode: text,
      include: strings,
      timeoutMs: number,
    },
    required: ['action'],
  },
  ask_local_agent: { fields: { prompt: text, peer: text, agent: text }, required: ['prompt'] },
};

export function coworkToolSchema(name: string): Record<string, unknown> {
  const schema = schemas[name];
  if (!schema) throw new Error(`Missing Cowork tool schema: ${name}`);
  // Optional extensions remain usable: schemas guide correct parameters but
  // do not invent a second permission policy or restrict routine decisions.
  return { type: 'object', properties: schema.fields, required: schema.required ?? [], additionalProperties: true };
}

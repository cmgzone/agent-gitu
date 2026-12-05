import type { ToolResult } from '../types.js';

/** Work a delegating chief must hand to a teammate, never perform itself. */
const DELEGATED_WORK = new Set([
  'write_file',
  'apply_edit',
  'create_document',
  'receive_file',
  'connection_execute',
  'ssh_exec',
  'create_skill',
  'update_skill',
  'desktop_input',
]);

/**
 * A refusal that routes instead of dead-ending: the chief is told exactly how
 * to hand the part over, and that read-only inspection remains its own.
 *
 * Kept dependency-free so the policy can be exercised on its own; the caller
 * applies it only while a capable teammate is present.
 */
export function delegatedWorkRefusal(
  tool: string,
  params: Record<string, unknown>,
): ToolResult | undefined {
  const mutatingCommand =
    tool === 'run_command' && !['status', 'stop'].includes(String(params['action'] ?? 'run'));
  if (!DELEGATED_WORK.has(tool) && !mutatingCommand) return undefined;
  return {
    ok: false,
    output:
      `${tool} is not yours to perform: this teammate is a delegating chief of staff, and the work belongs to the team. ` +
      `Hand it to the teammate who owns it with an @Name mention in this group, or team_manage send_to_group ` +
      `(create_group first when there is no room) and a concrete brief. If that teammate lacks the needed ` +
      `capability, grant it first with team_manage configure — you can grant only what you hold yourself — ` +
      `then send the brief. Then verify their evidence and report the outcome. ` +
      `Read-only inspection stays available: read_file, search_files, list_files, run_command action "status", ` +
      `list_connections, connection_read, conversation_history.`,
  };
}

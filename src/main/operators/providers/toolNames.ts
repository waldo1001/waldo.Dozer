/**
 * Slice 222: the names of an operator's tools on Codex and Copilot, in the order of `operatorToolTable` (a test compares them). A file of its own,
 * without imports, so that the Copilot replay can hide their arguments without the memory and reach modules of `tools.ts`.
 */
export const OPERATOR_TOOL_NAMES: readonly string[] = [
  'save_note',
  'rename_note',
  'read_note',
  'list_notes',
  'remove_note',
  'add_log',
  'list_inbox',
  'read_inbox_item',
  'file_inbox_item',
  'get_operator',
  'list_my_spaces',
  'start_in_space',
  'schedule_prompt',
  'list_schedules',
  'update_schedule',
  'rename_operator',
  'set_instructions',
  'add_space',
  'remove_space',
  'set_always_allow'
]

/** Colours of the Context bar by the stable row id (never the English name); an id this table does not know is neutral grey. */
const NEUTRAL = '#9a978f'

const BY_ID: Readonly<Record<string, string>> = {
  system_prompt: '#8e7cc3',
  system_tools: '#6d9eeb',
  mcp_tools: '#3fb5a8',
  mcp_instructions: '#7fcdc4',
  custom_agents: '#e6a23c',
  memory_files: '#c9a227',
  skills: '#c27ba0',
  messages: '#c96442',
  autocompact_buffer: '#c9c6bd',
  compact_buffer: '#c9c6bd',
  mcp_tools_deferred: '#b3b0a7',
  system_tools_deferred: '#b3b0a7',
  free_space: 'transparent'
}

export function contextColor(id: string | null): string {
  return (id !== null && Object.hasOwn(BY_ID, id) ? BY_ID[id] : undefined) ?? NEUTRAL
}

/** Slice 221 (B1.2, P2-P4): what Dozer's own tools do, in words, for the permission card. */
export interface DozerToolCard {
  /** Follows `<agent> wants to `. */
  action: string
  /** The answered line. */
  answered: string
}

const plain = (action: string, answered: string): (() => DozerToolCard) => () => ({ action, answered })

const createSchedule = plain('create a schedule', 'Create a schedule')
const changeSchedule = plain('change a schedule', 'Change a schedule')
const startInSpace = plain('start a session in a space', 'Start a session in a space')

const CARDS: Record<string, (title: string) => DozerToolCard> = {
  'mcp__dozer-links__schedule_prompt': createSchedule,
  'mcp__dozer-operator__schedule_prompt': createSchedule,
  'mcp__dozer-assistant__schedule_prompt': createSchedule,
  'mcp__dozer-links__update_schedule': changeSchedule,
  'mcp__dozer-operator__update_schedule': changeSchedule,
  'mcp__dozer-assistant__update_schedule': changeSchedule,
  'mcp__dozer-operator__start_in_space': startInSpace,
  'mcp__dozer-assistant__start_session': startInSpace,
  'mcp__dozer-operator__set_instructions': plain('replace its instructions', 'Replace the instructions'),
  'mcp__dozer-operator__add_space': plain('add a space', 'Add a space'),
  'mcp__dozer-operator__set_always_allow': plain('always allow a space', 'Always allow a space'),
  'mcp__dozer-links__send_to_session': (title) => ({ action: `send a message to "${title}"`, answered: `Send a message to "${title}"` }),
  'mcp__dozer-links__start_session': (title) => {
    const named = title === '' ? '' : ` "${title}"`
    return { action: `start a nested session${named}`, answered: `Start a nested session${named}` }
  }
}

/** null for any other tool: its card keeps the generic title. */
export function dozerToolCard(toolName: string, input: Record<string, unknown>): DozerToolCard | null {
  if (!Object.hasOwn(CARDS, toolName)) return null
  const title = typeof input['title'] === 'string' ? input['title'].trim() : ''
  return CARDS[toolName]!(title)
}

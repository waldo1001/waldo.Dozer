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

/** Slice 258h (B11.1): the other computer a card's input names, on one line; `''` for this one. */
export function computerOf(input: Record<string, unknown>): string {
  const name = input['computer']
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : ''
}

export function onComputer(input: Record<string, unknown>): string {
  const name = computerOf(input)
  return name === '' ? '' : ` on ${name}`
}

/** Slice 258h (B11.1): with `input.computer` a send and every start name the computer; a start there is a linked session. */
const SEND = 'mcp__dozer-links__send_to_session'
const STARTS: ReadonlySet<string> = new Set(['mcp__dozer-links__start_session', 'mcp__dozer-assistant__start_session', 'mcp__dozer-operator__start_in_space'])

function elsewhere(toolName: string, title: string, computer: string): DozerToolCard | null {
  const named = title === '' ? '' : ` "${title}"`
  if (toolName === SEND) return { action: `send a message to "${title}" on ${computer}`, answered: `Send a message to "${title}" on ${computer}` }
  if (!STARTS.has(toolName)) return null
  return { action: `start the linked session${named} on ${computer}`, answered: `Start the linked session${named} on ${computer}` }
}

/** null for any other tool: its card keeps the generic title. */
export function dozerToolCard(toolName: string, input: Record<string, unknown>): DozerToolCard | null {
  if (!Object.hasOwn(CARDS, toolName)) return null
  const title = typeof input['title'] === 'string' ? input['title'].trim() : ''
  const computer = computerOf(input)
  return (computer === '' ? null : elsewhere(toolName, title, computer)) ?? CARDS[toolName]!(title)
}

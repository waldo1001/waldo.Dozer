import type { Operator, OperatorSpace, ScheduleView } from './contracts'
import { operatorOfPath } from './operators'

/** Slice 212 (B1, B2, B5.7, B6, B7): what every side shares about the reach of an operator. Pure. */
export const OPERATOR_SERVER = 'dozer-operator'

/** B2.4 (P22): the eleven tools, in this order. */
export const OPERATOR_TOOL_NAMES = [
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
] as const
export const OPERATOR_TOOLS: string[] = OPERATOR_TOOL_NAMES.map((name) => `mcp__${OPERATOR_SERVER}__${name}`)

export const OPERATOR_SPACES_MAX = 20
export const OPERATOR_MAX_OPEN = { default: 5, min: 1, max: 20 } as const
export const OPERATOR_MAX_SCHEDULES = { default: 20, min: 1, max: 50 } as const

/** B1.1: a path without its trailing separators (the root stays); two paths are the same space when their keys are equal. */
export function pathKey(path: string): string {
  const cut = path.replace(/[\\/]+$/, '')
  return cut === '' ? path : cut
}

/** B2.4: the last segment of a path. */
export function spaceNameOf(path: string): string {
  const key = pathKey(path)
  return key.split(/[\\/]/).pop() || key
}

/** B1.1: the list of an operator, `[]` for a record without one. */
export function spacesOf(op: Pick<Operator, 'spaces'>): OperatorSpace[] {
  return Array.isArray(op.spaces) ? op.spaces : []
}

/** B5.7: the operator a schedule belongs to: by `operatorId`, else by its folder; a removed operator owns nothing. */
export function scheduleOperatorOf<T extends Pick<Operator, 'id' | 'homePath' | 'removedAt'>>(schedule: Pick<ScheduleView, 'operatorId' | 'projectPath'>, operators: readonly T[]): T | undefined {
  if (schedule.operatorId) {
    const own = operators.find((o) => o.removedAt === null && o.id === schedule.operatorId)
    if (own) return own
  }
  return operatorOfPath(operators, schedule.projectPath)
}

/** B6.1: the block `# Your reach` of the system prompt. */
export function reachAppend(spaces: readonly OperatorSpace[]): string {
  const lines = [
    '# Your reach',
    "You work in your own folder. You do not change files in the user's spaces yourself: to get work done in a space, start a session there with start_in_space and read its result with read_session.",
    'When the user asks, change your own name, instructions, spaces and schedules with the dozer-operator tools. The user approves what gives you more reach.'
  ]
  if (spaces.length === 0) lines.push('You have no spaces yet. add_space asks the user for one.')
  else {
    lines.push('Your spaces at the start of this conversation:')
    for (const s of spaces) lines.push(`- ${spaceNameOf(s.path)} (${s.path})${s.alwaysAllow ? ', always allowed' : ''}`)
  }
  return lines.join('\n')
}

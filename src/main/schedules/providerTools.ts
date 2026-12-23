import type { DynamicToolSpec } from '../sessions/codex/linkTools'
import { REPORT_DESCRIPTION, SCHEDULE_DESCRIPTION, UPDATE_DESCRIPTION, type ScheduleFlags } from './tools'

/**
 * Slice 213a (B2.2, B3.1, decisions 1001, 1013, 1006, P1 to P4): the schedule tools of a Codex and a Copilot session and the run modes of
 * their schedules. Pure: the handlers behind the tools are those of `tools.ts`.
 */

export const SCHEDULE_TOOL_NAMES = ['schedule_prompt', 'update_schedule', 'report_run'] as const

/** No plan mode in a run (decision 1013). */
export const CODEX_RUN_MODES = ['workspace', 'readOnly'] as const
export const COPILOT_RUN_MODES = ['ask', 'acceptEdits', 'autopilot'] as const

const MODES = { codex: CODEX_RUN_MODES, copilot: COPILOT_RUN_MODES } as const
const DEFAULT_MODE = { codex: 'workspace', copilot: 'ask' } as const

/** B2.2: the wanted mode when it is a run mode of the provider (an error naming the list when it is not), else the source session's, else the provider's default. */
export function providerModeOf(provider: 'codex' | 'copilot', wanted: string, sourceMode: string | null | undefined): { ok: true; mode: string } | { ok: false; error: string } {
  const list: readonly string[] = MODES[provider]
  if (wanted !== '') return list.includes(wanted) ? { ok: true, mode: wanted } : { ok: false, error: `The mode must be one of ${list.join(', ')}.` }
  return { ok: true, mode: sourceMode != null && list.includes(sourceMode) ? sourceMode : DEFAULT_MODE[provider] }
}

const str = { type: 'string' }

/** B3.1: the flagged tools as dynamic tool specs (Codex) and, through `copilotLinkTools`, Copilot tools. */
export function scheduleToolSpecs(flags: ScheduleFlags | undefined, provider: 'codex' | 'copilot'): DynamicToolSpec[] {
  if (!flags) return []
  const specs: DynamicToolSpec[] = []
  if (flags.create) {
    specs.push({
      type: 'function',
      name: 'schedule_prompt',
      description: SCHEDULE_DESCRIPTION.replace('Mode (default, acceptEdits, auto, dontAsk)', `Mode (${MODES[provider].join(', ')})`),
      inputSchema: { type: 'object', properties: { name: str, prompt: str, cron: str, mode: str, model: str }, required: ['name', 'prompt', 'cron'], additionalProperties: false }
    })
  }
  if (flags.update) {
    specs.push({
      type: 'function',
      name: 'update_schedule',
      description: UPDATE_DESCRIPTION,
      inputSchema: { type: 'object', properties: { id: str, name: str, prompt: str, cron: str, paused: { type: 'boolean' } }, additionalProperties: false }
    })
  }
  if (flags.report) {
    specs.push({
      type: 'function',
      name: 'report_run',
      description: REPORT_DESCRIPTION,
      inputSchema: { type: 'object', properties: { news: { type: 'boolean' }, summary: str }, required: ['news'], additionalProperties: false }
    })
  }
  return specs
}

/** B3.1: the two sentences of `sessionLinks/server.ts` (B4.5) for a session with these flags. */
export function scheduleInstruction(flags: ScheduleFlags | undefined): string {
  if (!flags) return ''
  return `${flags.create ? ' Use schedule_prompt when the user asks to run a prompt on a schedule; each run is a new session.' : ''}${flags.report ? ' This is a scheduled run: call report_run before you finish.' : ''}`
}

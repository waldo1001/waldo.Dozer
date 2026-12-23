import { randomUUID } from 'node:crypto'
import { tool, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { ScheduleRunMode, SessionSummary } from '../../shared/contracts'
import type { LinkResult } from '../sessionLinks/service'
import { describeCron, nextAfter, parseCron } from './cron'
import { formatSlot } from './format'
import type { ScheduleRecord, ScheduleStore } from './store'
import { providerModeOf } from './providerTools'
import { validateSchedule } from './validate'

/** Slice 88b (B4, B5, B5b, B5c, decisions 993-1027): the three schedule tools of the `dozer-links` server and the logic behind them. */

export const SCHEDULE_TOOL = 'mcp__dozer-links__schedule_prompt'
export const UPDATE_SCHEDULE_TOOL = 'mcp__dozer-links__update_schedule'
export const REPORT_RUN_TOOL = 'mcp__dozer-links__report_run'

export interface ScheduleHandlers {
  schedule(readerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  update(readerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  report(readerId: string, input: unknown): Promise<LinkResult>
}

export interface ScheduleFlags {
  create: boolean
  update: boolean
  report: boolean
}

/** The names a session with these flags is offered, in a fixed order. */
export function scheduleToolNames(flags: ScheduleFlags): string[] {
  return [...(flags.create ? [SCHEDULE_TOOL] : []), ...(flags.update ? [UPDATE_SCHEDULE_TOOL] : []), ...(flags.report ? [REPORT_RUN_TOOL] : [])]
}

export const SCHEDULE_DESCRIPTION =
  "Create a schedule: while Dozer runs, each slot of the cron timing (5 fields, local time, at most every 30 minutes) starts a new session on this profile, in this folder, with the prompt. Mode (default, acceptEdits, auto, dontAsk) and model default to this session's. The user approves it first."
export const UPDATE_DESCRIPTION =
  'Change a schedule this session created, or the schedule of this run: name, prompt, cron or paused. id is optional in a run. The user approves it first.'
export const REPORT_DESCRIPTION =
  'Report the outcome of this scheduled run: news false when nothing changed since the previous run (the run then closes by itself), otherwise news true with a one-line summary.'

const asContent = (result: LinkResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })
const signalOf = (extra: unknown): AbortSignal | undefined => (extra as { signal?: AbortSignal } | undefined)?.signal

/** The tool definitions for one launch; the reader is fixed here. Only the tools whose flag is set (and whose handler exists) are built. */
export function scheduleTools(readerId: string, flags: ScheduleFlags, handlers: ScheduleHandlers): SdkMcpToolDefinition[] {
  const out: SdkMcpToolDefinition[] = []
  if (flags.create) {
    out.push(
      tool(
        'schedule_prompt',
        SCHEDULE_DESCRIPTION,
        { name: z.string(), prompt: z.string(), cron: z.string(), mode: z.string().optional(), model: z.string().optional() },
        async (args, extra) => asContent(await handlers.schedule(readerId, args, signalOf(extra))),
        { searchHint: 'dozer schedule recurring prompt cron' }
      ) as unknown as SdkMcpToolDefinition
    )
  }
  if (flags.update) {
    out.push(
      tool(
        'update_schedule',
        UPDATE_DESCRIPTION,
        { id: z.string().optional(), name: z.string().optional(), prompt: z.string().optional(), cron: z.string().optional(), paused: z.boolean().optional() },
        async (args, extra) => asContent(await handlers.update(readerId, args, signalOf(extra))),
        { searchHint: 'dozer schedule change pause resume' }
      ) as unknown as SdkMcpToolDefinition
    )
  }
  if (flags.report) {
    out.push(
      tool('report_run', REPORT_DESCRIPTION, { news: z.boolean(), summary: z.string().optional() }, async (args) => asContent(await handlers.report(readerId, args)), {
        searchHint: 'dozer scheduled run report news'
      }) as unknown as SdkMcpToolDefinition
    )
  }
  return out
}

/** What the tools need from the app, injected so a test drives them with a temp store. */
export interface ScheduleToolDeps {
  store: ScheduleStore
  now(): Date
  /** The stored or live summary of a session. */
  summaryOf(id: string): SessionSummary | undefined
  /** `manager.askCard`: raises a permission card on the session and waits for the answer. */
  ask(sessionId: string, toolName: string, input: Record<string, unknown>, opts: { signal?: AbortSignal; decisionReason?: string }): Promise<{ behavior: string; message?: string }>
  /** `manager.setRunReport`: false when the run's scheduled turn is not open. */
  setRunReport(sessionId: string, news: boolean, summary: string | null): boolean
  onChanged(): void
  newId?(): string
  /** Slice 213a (B2.3): the provider of a session's account; absent counts as `claude`. */
  providerOf?(sessionId: string): 'claude' | 'codex' | 'copilot' | 'local'
}

const refuse = (text: string): LinkResult => ({ text, isError: true })
const ok = (text: string): LinkResult => ({ text, isError: false })

/** What the broker says when the user answers Deny without a note, or the call is cancelled: not a note of the user. */
const BROKER_DEFAULTS = ['Denied by the user', 'Cancelled', 'Stopped by the user']
export const noteOf = (message: string | undefined): string => (message !== undefined && message.trim() !== '' && !BROKER_DEFAULTS.includes(message) ? ` Note: ${message}` : '')

const MODES: readonly string[] = ['default', 'acceptEdits', 'auto', 'dontAsk']
const NOT_YOURS = 'You can only change a schedule this session created, or the schedule of this run.'
const SUMMARY_MAX = 200

export function nextRun(cron: string, now: Date): Date | null {
  const parsed = parseCron(cron)
  return parsed.ok ? nextAfter(parsed.spec, now) : null
}
export const when = (date: Date | null): string => (date === null ? 'never' : formatSlot(date))

/** What `updateSchedule` needs of the app: the store, the clock, the summaries, the card and the change signal. */
export type UpdateScheduleDeps = Pick<ScheduleToolDeps, 'store' | 'now' | 'summaryOf' | 'ask' | 'onChanged'>

/** Which schedules a caller may change, the tool the card is raised for, and the refusal for any other. */
export interface UpdateRule {
  toolName: string
  allowed(s: ScheduleRecord, reader: SessionSummary): boolean
  notAllowed: string
  /** Slice 212 (B5.4, P8): when the only change is `paused` from false to true, no card is asked (pausing narrows reach). */
  pauseWithoutCard?: boolean
}

/**
 * Slice 152d (D6): the body of `update_schedule`, with the rule of who may change which schedule as a parameter. The `dozer-links` tool passes
 * `mine`; the Assistant's tool passes any schedule that is not deleted.
 */
export async function updateSchedule(deps: UpdateScheduleDeps, readerId: string, rawInput: unknown, signal: AbortSignal | undefined, rule: UpdateRule): Promise<LinkResult> {
  const { store } = deps
  const reader = deps.summaryOf(readerId)
  if (!reader) return refuse(`Unknown session ${readerId}`)
  const input = (typeof rawInput === 'object' && rawInput !== null ? rawInput : {}) as Record<string, unknown>
  const id = typeof input['id'] === 'string' && input['id'] !== '' ? (input['id'] as string) : (reader.scheduleId ?? '')
  if (id === '') return refuse('Give the id of the schedule to change.')
  const mine = (s: ScheduleRecord | null): s is ScheduleRecord => s !== null && rule.allowed(s, reader)
  const stored = store.get(id)
  if (!mine(stored)) return refuse(rule.notAllowed)
  const given = ['name', 'prompt', 'cron', 'paused'].filter((key) => input[key] !== undefined)
  if (given.length === 0) return refuse('Nothing to change.')

  const merged = validateSchedule(
    {
      name: typeof input['name'] === 'string' ? input['name'] : stored.name,
      prompt: typeof input['prompt'] === 'string' ? input['prompt'] : stored.prompt,
      cron: typeof input['cron'] === 'string' ? input['cron'] : stored.cron,
      permissionMode: stored.permissionMode,
      model: stored.model
    },
    { activeCount: store.activeCount(), isUpdate: true, now: deps.now() }
  )
  if (!merged.ok) return refuse(merged.error)
  const v = merged.value
  const cronChanged = v.cron !== stored.cron
  const pausedWanted = typeof input['paused'] === 'boolean' ? (input['paused'] as boolean) : stored.paused
  const changes: string[] = []
  if (v.name !== stored.name) changes.push(`name "${stored.name}" to "${v.name}"`)
  if (cronChanged) changes.push(`timing ${describeCron(stored.cron)} to ${describeCron(v.cron)}`)
  if (v.prompt !== stored.prompt) changes.push('prompt changed (see Details)')
  if (pausedWanted !== stored.paused) changes.push(pausedWanted ? 'paused' : 'resumed')
  if (changes.length === 0) return refuse('Nothing to change.')

  const onlyPausing = rule.pauseWithoutCard === true && changes.length === 1 && pausedWanted && !stored.paused
  if (!onlyPausing) {
    const cardInput: Record<string, unknown> = { id }
    for (const key of given) cardInput[key] = input[key]
    const answer = await deps.ask(readerId, rule.toolName, cardInput, { signal, decisionReason: `Changes the schedule "${stored.name}": ${changes.join('; ')}` })
    if (answer.behavior !== 'allow') return refuse(`The user did not allow this change.${noteOf(answer.message)}`)
  }

  const fresh = store.get(id)
  if (!mine(fresh)) return refuse(rule.notAllowed) // deleted while the card waited
  const now = deps.now().toISOString()
  const resumed = fresh.paused && !pausedWanted
  const record = store.patch(id, {
    name: v.name,
    prompt: v.prompt,
    cron: v.cron,
    paused: pausedWanted,
    // B5b.6: no catch-up for the slots before a new timing or a resume.
    ...(v.cron !== fresh.cron || resumed ? { lastSlotAt: now } : {})
  })
  deps.onChanged()
  if (record.paused) return ok(pausedWanted && !fresh.paused ? `Paused "${record.name}".` : `Updated "${record.name}". It stays paused.`)
  return ok(`Updated "${record.name}". Next run ${when(nextRun(record.cron, deps.now()))}.`)
}

export function createScheduleHandlers(deps: ScheduleToolDeps): ScheduleHandlers {
  const { store } = deps
  const newId = deps.newId ?? randomUUID

  return {
    async schedule(readerId, rawInput, signal) {
      const reader = deps.summaryOf(readerId)
      if (!reader) return refuse(`Unknown session ${readerId}`)
      const input = (typeof rawInput === 'object' && rawInput !== null ? rawInput : {}) as Record<string, unknown>
      const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string) : '')
      // B5.1: the source session's mode (`default` for plan and bypass) and model are the defaults.
      const provider = deps.providerOf?.(readerId) ?? 'claude'
      const providerRun = provider === 'codex' || provider === 'copilot' ? provider : null
      // Slice 213a (B2.3): a Codex or Copilot reader stores `default` as its Claude mode and its own mode of the provider beside it.
      let providerMode: string | null = null
      if (providerRun) {
        const picked = providerModeOf(providerRun, text('mode'), providerRun === 'codex' ? reader.codexMode : reader.copilotMode)
        if (!picked.ok) return refuse(picked.error)
        providerMode = picked.mode
      }
      const sourceMode: ScheduleRunMode = MODES.includes(reader.permissionMode) ? (reader.permissionMode as ScheduleRunMode) : 'default'
      const mode = providerRun ? 'default' : text('mode') !== '' ? text('mode') : sourceMode
      const model = text('model') !== '' ? text('model') : (reader.model ?? null)
      const modeWords = providerMode ?? undefined
      const check = (): ReturnType<typeof validateSchedule> =>
        validateSchedule({ name: text('name'), prompt: text('prompt'), cron: text('cron'), permissionMode: mode, model }, { activeCount: store.activeCount(), isUpdate: false, now: deps.now() })
      const first = check()
      if (!first.ok) return refuse(first.error)
      const v = first.value
      const next = nextRun(v.cron, deps.now())
      const answer = await deps.ask(
        readerId,
        SCHEDULE_TOOL,
        { name: v.name, cron: v.cron, prompt: v.prompt, mode: modeWords ?? v.permissionMode, model: v.model },
        {
          signal,
          decisionReason: `Creates the schedule "${v.name}": ${describeCron(v.cron)} (next run ${when(next)}), in ${modeWords ?? v.permissionMode} mode on ${v.model ?? 'the default model'}. Each run is a new session on this profile, in this folder, while Dozer is running.`
        }
      )
      if (answer.behavior !== 'allow') return refuse(`The user did not allow this schedule.${noteOf(answer.message)}`)
      const again = check() // the count may have changed while the card waited
      if (!again.ok) return refuse(again.error)
      const id = newId()
      const stamp = deps.now().toISOString()
      store.insert({
        id,
        name: again.value.name,
        prompt: again.value.prompt,
        cron: again.value.cron,
        permissionMode: again.value.permissionMode as ScheduleRunMode,
        model: again.value.model,
        providerMode,
        profileId: reader.profileId,
        projectPath: reader.projectPath,
        sourceSessionId: readerId,
        paused: false,
        deletedAt: null,
        lastSlotAt: null,
        attention: null,
        createdAt: stamp,
        updatedAt: stamp
      })
      deps.onChanged()
      return ok(`Scheduled "${again.value.name}" (id ${id}): ${describeCron(again.value.cron)}. Next run ${when(nextRun(again.value.cron, deps.now()))}. Each run starts a new session in the Scheduled section.`)
    },

    update: (readerId, rawInput, signal) =>
      updateSchedule(deps, readerId, rawInput, signal, {
        toolName: UPDATE_SCHEDULE_TOOL,
        allowed: (s, reader) => s.deletedAt === null && (s.sourceSessionId === readerId || reader.scheduleId === s.id),
        notAllowed: NOT_YOURS
      }),

    async report(readerId, rawInput) {
      const input = (typeof rawInput === 'object' && rawInput !== null ? rawInput : {}) as Record<string, unknown>
      if (typeof input['news'] !== 'boolean') return refuse('Give news as true or false.')
      const news = input['news']
      const given = typeof input['summary'] === 'string' ? (input['summary'] as string).trim().slice(0, SUMMARY_MAX).trim() : ''
      if (news && given === '') return refuse('Give a one-line summary when there is news.')
      if (!deps.setRunReport(readerId, news, given === '' ? null : given)) return refuse('report_run only counts in the scheduled turn of a run.')
      return ok('Reported.')
    }
  }
}

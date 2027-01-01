import { randomUUID } from 'node:crypto'
import type { ScheduleRunMode, SessionSummary } from '../../shared/contracts'
import { describeCron } from '../schedules/cron'
import type { ScheduleStore } from '../schedules/store'
import { nextRun, noteOf, updateSchedule, when, type ScheduleToolDeps } from '../schedules/tools'
import { validateSchedule } from '../schedules/validate'
import type { LinkResult } from '../sessionLinks/service'
import { listProfilesText, listSpacesText, resolveTarget, type TargetDeps } from './targets'

/** Slice 152d (D4 to D7): the schedule actions of the Assistant and the glue to its other two. Everything outside is injected. */

export const ASSISTANT_SCHEDULE_TOOL = 'mcp__dozer-assistant__schedule_prompt'
export const ASSISTANT_UPDATE_TOOL = 'mcp__dozer-assistant__update_schedule'

export interface AssistantActionDeps {
  targets: TargetDeps
  store: ScheduleStore
  now(): Date
  summaryOf(id: string): SessionSummary | undefined
  /** `manager.askCard`. */
  ask: ScheduleToolDeps['ask']
  onChanged(): void
  /** `manager.startFromAssistant`: the checks, the card and the start of a session. */
  startFromAssistant(assistantId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 258g (B10.6): `manager.otherSpacesLine` and `manager.listOn`. Absent: no other computer. */
  otherSpacesLine?(): string
  listOn?(method: 'spaces' | 'profiles', computer: string, signal?: AbortSignal): Promise<LinkResult>
  newId?(): string
}

/** The caller is the first argument of each action that changes something; the server fixes it when it is built. */
export interface AssistantActions {
  listSpaces(computer?: string, signal?: AbortSignal): Promise<LinkResult>
  listProfiles(computer?: string, signal?: AbortSignal): Promise<LinkResult>
  start(assistantId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  schedule(assistantId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  listSchedules(): Promise<LinkResult>
  update(assistantId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
}

const refuse = (text: string): LinkResult => ({ text, isError: true })
const ok = (text: string): LinkResult => ({ text, isError: false })
const ONLY_ASSISTANT = 'Only the Dozer Assistant can use this tool.'
const NO_SUCH_SCHEDULE = 'No schedule has that id. Call list_schedules.'
const noComputer = (name: string): string => `No computer called "${name}" is connected. Call list_sessions to see the connected computers.`

const byName = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0)
const folderName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path

export function createAssistantActions(deps: AssistantActionDeps): AssistantActions {
  const { store } = deps
  const newId = deps.newId ?? randomUUID
  const isAssistant = (id: string): boolean => deps.summaryOf(id)?.assistant === true

  return {
    // Slice 258g (B10.6): the lists of slice 258e (B8.2).
    listSpaces: async (computer, signal) => {
      const there = computer?.trim()
      if (there) return deps.listOn ? deps.listOn('spaces', there, signal) : refuse(noComputer(there))
      return ok(`${listSpacesText(deps.targets)}${deps.otherSpacesLine?.() ?? ''}`)
    },
    listProfiles: async (computer, signal) => {
      const there = computer?.trim()
      if (there) return deps.listOn ? deps.listOn('profiles', there, signal) : refuse(noComputer(there))
      return ok(listProfilesText(deps.targets))
    },

    async start(assistantId, input, signal) {
      return deps.startFromAssistant(assistantId, input, signal)
    },

    async schedule(assistantId, rawInput, signal) {
      if (!isAssistant(assistantId)) return refuse(ONLY_ASSISTANT)
      const input = (typeof rawInput === 'object' && rawInput !== null ? rawInput : {}) as Record<string, unknown>
      const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string) : '')
      const target = resolveTarget(deps.targets, { space: text('space'), ...(text('profile') !== '' ? { profile: text('profile') } : {}) })
      if (!target.ok) return refuse(target.error)
      const mode = text('mode') !== '' ? text('mode') : 'default'
      const check = (): ReturnType<typeof validateSchedule> =>
        validateSchedule({ name: text('name'), prompt: text('prompt'), cron: text('cron'), permissionMode: mode, model: null }, { activeCount: store.activeCount(), isUpdate: false, now: deps.now() })
      const first = check()
      if (!first.ok) return refuse(first.error)
      const v = first.value
      const next = nextRun(v.cron, deps.now())
      const answer = await deps.ask(
        assistantId,
        ASSISTANT_SCHEDULE_TOOL,
        { name: v.name, cron: v.cron, prompt: v.prompt, mode: v.permissionMode, space: target.space.path, profile: target.profile.name },
        {
          signal,
          decisionReason: `Creates the schedule "${v.name}": ${describeCron(v.cron)} (next run ${when(next)}), in ${v.permissionMode} mode on the profile's model. Each run is a new session on the profile ${target.profile.name} (${target.account.label}), in ${target.space.path}, while Dozer is running.`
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
        model: null,
        profileId: target.profile.id,
        projectPath: target.space.path,
        sourceSessionId: assistantId,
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

    async listSchedules() {
      const profiles = deps.targets.profiles()
      const rows = store
        .list()
        .filter((s) => s.deletedAt === null)
        .sort((a, b) => byName(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((s, i) => {
          const profile = profiles.find((p) => p.id === s.profileId && !p.deletedAt)
          const state = s.paused ? 'paused' : `next run ${when(nextRun(s.cron, deps.now()))}`
          return `${i + 1}. ${s.name} | id ${s.id} | ${describeCron(s.cron)} | ${state} | ${folderName(s.projectPath)} | profile: ${profile ? profile.name : '(deleted)'}`
        })
      return ok(rows.length === 0 ? 'There are no schedules.' : rows.join('\n'))
    },

    update: (assistantId, rawInput, signal) =>
      updateSchedule(deps, assistantId, rawInput, signal, { toolName: ASSISTANT_UPDATE_TOOL, allowed: (s) => s.deletedAt === null, notAllowed: NO_SUCH_SCHEDULE })
  }
}

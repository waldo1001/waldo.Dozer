import { randomUUID } from 'node:crypto'
import type { Account, AppSettings, DozerApi, Operator, Profile, ScheduleRunMode, SessionSummary } from '../../../shared/contracts'
import { pathKey, sameSpace, spaceNameOf, spacesOf } from '../../../shared/operatorReach'
import { isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { resolveTarget, type TargetDeps } from '../../assistant/targets'
import { describeCron } from '../../schedules/cron'
import type { ScheduleStore } from '../../schedules/store'
import { providerModeOf } from '../../schedules/providerTools'
import { nextRun, noteOf, updateSchedule, when, type ScheduleToolDeps } from '../../schedules/tools'
import { validateSchedule } from '../../schedules/validate'
import type { LinkResult } from '../../sessionLinks/service'
import { validateInstructions } from '../validate'
import { checkAddSpace, checkRemoteSpace } from './spaces'

/** Slice 212 (B2 to B5): what the eleven tools of `dozer-operator` do. Everything outside is injected; the caller (a session) is the first argument. */

export const OPERATOR_SCHEDULE_TOOL = 'mcp__dozer-operator__schedule_prompt'
export const OPERATOR_UPDATE_TOOL = 'mcp__dozer-operator__update_schedule'
export const OPERATOR_START_TOOL = 'mcp__dozer-operator__start_in_space'
const SET_INSTRUCTIONS_TOOL = 'mcp__dozer-operator__set_instructions'
const ADD_SPACE_TOOL = 'mcp__dozer-operator__add_space'
const ALWAYS_TOOL = 'mcp__dozer-operator__set_always_allow'

export interface ReachActionDeps {
  operators: { ofSession(sessionId: string): Operator | undefined; service: DozerApi['operators'] }
  targets: TargetDeps
  store: ScheduleStore
  now(): Date
  summaryOf(id: string): SessionSummary | undefined
  /** `manager.askCard`. */
  ask: ScheduleToolDeps['ask']
  onSchedulesChanged(): void
  settings(): Pick<AppSettings, 'operatorMaxOpen' | 'operatorMaxSchedules'>
  /** The sessions the operator started that are not Done (`manager.openStartedByOperator`). */
  openStarted(operatorId: string): number
  startFromOperator(starterId: string, operatorId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 258g: the name of a connected computer, or null. Absent: no other computer. */
  findComputer?(name: string): string | null
  /** Slice 258g: `manager.targetOn`: what a space of another computer would start with, its refusal, or null after a Stop. */
  targetOn?(computer: string, space: string, signal?: AbortSignal): Promise<{ path: string; profile: string; accountLabel: string } | LinkResult | null>
  newId?(): string
}

export interface ReachActions {
  getOperator(callerId: string): Promise<LinkResult>
  listMySpaces(callerId: string, signal?: AbortSignal): Promise<LinkResult>
  startInSpace(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  schedulePrompt(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  listSchedules(callerId: string): Promise<LinkResult>
  updateSchedule(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  renameOperator(callerId: string, input: unknown): Promise<LinkResult>
  setInstructions(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  addSpace(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
  removeSpace(callerId: string, input: unknown): Promise<LinkResult>
  setAlwaysAllow(callerId: string, input: unknown, signal?: AbortSignal): Promise<LinkResult>
}

const refuse = (text: string): LinkResult => ({ text, isError: true })
const ok = (text: string): LinkResult => ({ text, isError: false })
const REMOVED = 'This operator was removed.'
const NOT_YOURS = 'No schedule of yours has that id. Call list_schedules.'
const ONLY_HERE = 'Schedules run only on this computer.'
const ADD_STOPPED = 'The space was not added: it was stopped.'
const NOT_READABLE = 'The answer could not be read.'
const notConnected = (computer: string): string => `No computer called "${computer}" is connected. Call list_sessions to see the connected computers.`

const byName = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0)
const objectOf = (raw: unknown): Record<string, unknown> => (typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {})
const textOf = (input: Record<string, unknown>, key: string): string => (typeof input[key] === 'string' ? (input[key] as string) : '')
/** Slice 258g (B10.2): the optional `computer` of a tool call; `''` is this computer. */
const computerOf = (input: Record<string, unknown>): { computer: string | undefined } | LinkResult => {
  const value = input['computer']
  if (value === undefined || value === null || value === '') return { computer: undefined }
  return typeof value === 'string' ? { computer: value } : refuse('computer is text.')
}
const on = (computer: string | undefined): string => (computer ? ` on ${computer}` : '')

export function createReachActions(deps: ReachActionDeps): ReachActions {
  const { store } = deps
  const newId = deps.newId ?? randomUUID

  /** The profile of an operator and its account, when both are there and not deleted. */
  const profileOf = (op: Operator): { profile: Profile; account: Account } | undefined => {
    const profile = deps.targets.profiles().find((p) => p.id === op.profileId && !p.deletedAt)
    const account = profile?.accountId ? deps.targets.getAccount(profile.accountId) : undefined
    return profile && account && !account.deletedAt ? { profile, account } : undefined
  }
  const listed = (op: Operator, path: unknown, computer?: string) => (typeof path === 'string' ? spacesOf(op).find((s) => sameSpace(s, path, computer)) : undefined)
  const notListed = (path: string): string => `${path} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`
  const limitText = (op: Operator): string => `${op.name} already has ${deps.settings().operatorMaxSchedules} schedules. Delete one first.`
  const limitReached = (op: Operator): boolean => store.activeCountOf(op.id) >= deps.settings().operatorMaxSchedules

  /** Slice 258g (B10.2): `add_space` for a space of another computer: checked there before the card and again after it. */
  const addRemoteSpace = async (callerId: string, op: Operator, space: string, wanted: string, signal?: AbortSignal): Promise<LinkResult> => {
    const computer = deps.findComputer?.(wanted) ?? null
    if (computer === null || !deps.targetOn) return refuse(notConnected(wanted))
    const first = checkRemoteSpace(op, space, computer)
    if (!first.ok) return refuse(first.error)
    /** The path the computer names for the space, which must be the one asked for: the card names exactly what is added. */
    const there = async (asked: string): Promise<string | LinkResult> => {
      const found = await deps.targetOn!(computer, asked, signal)
      if (found === null || signal?.aborted) return refuse(ADD_STOPPED)
      if ('text' in found) return found
      return pathKey(found.path) === pathKey(asked) ? found.path : refuse(NOT_READABLE)
    }
    const path = await there(first.path)
    if (typeof path !== 'string') return path
    const name = spaceNameOf(path)
    const answer = await deps.ask(
      callerId,
      ADD_SPACE_TOOL,
      { space: path, computer },
      { signal, decisionReason: `Adds the space ${name} (${path}) on ${computer} to ${op.name}. ${op.name} can then ask to start sessions there.` }
    )
    if (answer.behavior !== 'allow') return refuse(`The user did not allow this space.${noteOf(answer.message)}`)
    const still = await there(path)
    if (typeof still !== 'string') return still
    const fresh = deps.operators.ofSession(callerId)
    if (!fresh) return refuse(REMOVED)
    const result = await deps.operators.service.addSpace(fresh.id, still, computer)
    return result.ok ? ok(`Added ${name} on ${computer}. Starting a session there still asks the user each time.`) : refuse(result.error)
  }

  /** Runs `body` with the operator of the caller, or answers B2.3. */
  const withOperator = async (callerId: string, body: (op: Operator) => Promise<LinkResult> | LinkResult): Promise<LinkResult> => {
    const op = deps.operators.ofSession(callerId)
    return op ? body(op) : refuse(REMOVED)
  }

  return {
    getOperator: (callerId) =>
      withOperator(callerId, (op) => {
        const profile = profileOf(op)
        return ok(
          [
            `Name: ${op.name}`,
            profile ? `Profile: ${profile.profile.name} (${profile.account.label})` : 'Profile: (deleted)',
            `Instructions: ${op.instructions.length} characters`,
            `Spaces: ${spacesOf(op).length}`,
            `Schedules: ${store.activeCountOf(op.id)} of ${deps.settings().operatorMaxSchedules}`,
            `Open sessions you started: ${deps.openStarted(op.id)} of ${deps.settings().operatorMaxOpen}`
          ].join('\n')
        )
      }),

    listMySpaces: (callerId, signal) =>
      withOperator(callerId, async (op) => {
        const spaces = spacesOf(op)
        if (spaces.length === 0) return ok('You have no spaces. You work only in your own folder. add_space asks the user for one.')
        // Slice 258g (B10.3): the profile of a space elsewhere is what that computer says now; all are asked at once.
        const profileOfSpace = async (s: (typeof spaces)[number]): Promise<string> => {
          if (!s.computer) {
            const target = resolveTarget(deps.targets, { space: s.path })
            return target.ok ? `${target.profile.name} (${target.account.label})` : 'none'
          }
          if ((deps.findComputer?.(s.computer) ?? null) === null || !deps.targetOn) return 'not connected'
          const found = await deps.targetOn(s.computer, s.path, signal)
          return found === null || 'text' in found ? 'none' : `${found.profile} (${found.accountLabel})`
        }
        const profiles = await Promise.all(spaces.map(profileOfSpace))
        if (signal?.aborted) return refuse('List cancelled.')
        return ok(
          spaces
            .map((s, i) => `${i + 1}. ${spaceNameOf(s.path)} | ${s.path} | profile: ${profiles[i]} | ${s.alwaysAllow ? 'always allowed' : 'asks each time'}${s.computer ? ` | on ${s.computer}` : ''}`)
            .join('\n')
        )
      }),

    startInSpace: (callerId, input, signal) => withOperator(callerId, (op) => deps.startFromOperator(callerId, op.id, input, signal)),

    schedulePrompt: (callerId, rawInput, signal) =>
      withOperator(callerId, async (op) => {
        const input = objectOf(rawInput)
        const text = (key: string): string => textOf(input, key)
        // B5.3: the target is the operator's own folder on its profile, or a listed space on that space's profile.
        let path: string
        let profile: Profile
        let account: Account
        // Slice 214a (B5.2): an operator on a Codex or Copilot profile schedules in its own folder with the modes of that provider.
        let providerMode: string | null = null
        const wanted = text('space')
        if (wanted !== '') {
          const entry = listed(op, wanted)
          // Slice 258g (B10.4): a space that is only on the list with a computer.
          if (!entry) return refuse(spacesOf(op).some((s) => s.computer && pathKey(s.path) === pathKey(wanted)) ? ONLY_HERE : notListed(wanted))
          const target = resolveTarget(deps.targets, { space: entry.path })
          if (!target.ok) return refuse(target.error)
          ;({ profile, account } = target)
          path = target.space.path
        } else {
          const own = profileOf(op)
          if (!own) return refuse('Profile not found.')
          ;({ profile, account } = own)
          path = op.homePath
          const provider = isCodexAccount(account) ? 'codex' : isCopilotAccount(account) ? 'copilot' : null
          if (provider) {
            const picked = providerModeOf(provider, text('mode'), null)
            if (!picked.ok) return refuse(picked.error)
            providerMode = picked.mode
          }
        }
        const mode = providerMode !== null ? 'default' : text('mode') !== '' ? text('mode') : 'default'
        const check = (): { ok: true; value: { name: string; prompt: string; cron: string; permissionMode: string } } | { ok: false; error: string } => {
          const checked = validateSchedule({ name: text('name'), prompt: text('prompt'), cron: text('cron'), permissionMode: mode, model: null }, { activeCount: 0, isUpdate: false, now: deps.now() })
          if (!checked.ok) return checked
          return limitReached(op) ? { ok: false, error: limitText(op) } : checked
        }
        const first = check()
        if (!first.ok) return refuse(first.error)
        const v = first.value
        const next = nextRun(v.cron, deps.now())
        const where = wanted !== '' ? `in ${path}` : 'in its own folder'
        const answer = await deps.ask(
          callerId,
          OPERATOR_SCHEDULE_TOOL,
          { name: v.name, cron: v.cron, prompt: v.prompt, mode: providerMode ?? v.permissionMode, space: path, profile: profile.name },
          {
            signal,
            decisionReason: `Creates the schedule "${v.name}" for ${op.name}: ${describeCron(v.cron)} (next run ${when(next)}), in ${providerMode ?? v.permissionMode} mode on the profile's model. Each run is a new session on the profile ${profile.name} (${account.label}), ${where}, while Dozer is running.`
          }
        )
        if (answer.behavior !== 'allow') return refuse(`The user did not allow this schedule.${noteOf(answer.message)}`)
        // The card may have waited: the operator, the space and the count may have changed.
        const fresh = deps.operators.ofSession(callerId)
        if (!fresh) return refuse(REMOVED)
        if (wanted !== '') {
          // The space may have been hidden or gone, or its profile moved to another account, while the card waited.
          const entry = listed(fresh, wanted)
          if (!entry) return refuse(notListed(wanted))
          const target = resolveTarget(deps.targets, { space: entry.path })
          if (!target.ok) return refuse(target.error)
          if (target.profile.id !== profile.id || target.account.id !== account.id) return refuse('The profile changed while the card was open. Call list_profiles and try again.')
        }
        const again = check()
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
          ...(providerMode !== null ? { providerMode } : {}),
          operatorId: op.id,
          profileId: profile.id,
          projectPath: path,
          sourceSessionId: callerId,
          paused: false,
          deletedAt: null,
          lastSlotAt: null,
          attention: null,
          createdAt: stamp,
          updatedAt: stamp
        })
        deps.onSchedulesChanged()
        return ok(`Scheduled "${again.value.name}" (id ${id}): ${describeCron(again.value.cron)}. Next run ${when(nextRun(again.value.cron, deps.now()))}. Each run starts a new session in the Scheduled section.`)
      }),

    listSchedules: (callerId) =>
      withOperator(callerId, (op) => {
        const rows = store
          .list()
          .filter((s) => s.deletedAt === null && s.operatorId === op.id)
          .sort((a, b) => byName(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((s, i) => {
            const state = s.paused ? 'paused' : `next run ${when(nextRun(s.cron, deps.now()))}`
            const place = pathKey(s.projectPath) === pathKey(op.homePath) ? 'own folder' : spaceNameOf(s.projectPath)
            return `${i + 1}. ${s.name} | id ${s.id} | ${describeCron(s.cron)} | ${state} | ${place}`
          })
        return ok(rows.length === 0 ? 'You have no schedules.' : rows.join('\n'))
      }),

    updateSchedule: (callerId, rawInput, signal) =>
      withOperator(callerId, (op) =>
        updateSchedule({ store, now: deps.now, summaryOf: deps.summaryOf, ask: deps.ask, onChanged: deps.onSchedulesChanged }, callerId, rawInput, signal, {
          toolName: OPERATOR_UPDATE_TOOL,
          allowed: (s) => s.deletedAt === null && s.operatorId === op.id,
          notAllowed: NOT_YOURS,
          pauseWithoutCard: true
        })
      ),

    renameOperator: (callerId, rawInput) =>
      withOperator(callerId, async (op) => {
        const result = await deps.operators.service.update(op.id, { name: textOf(objectOf(rawInput), 'name') })
        return result.ok ? ok(`You are now called ${result.operator.name}.`) : refuse(result.error)
      }),

    setInstructions: (callerId, rawInput, signal) =>
      withOperator(callerId, async (op) => {
        const text = textOf(objectOf(rawInput), 'text')
        const checked = validateInstructions(text)
        if (!checked.ok) return refuse(checked.error)
        const answer = await deps.ask(
          callerId,
          SET_INSTRUCTIONS_TOOL,
          { instructions: text },
          { signal, decisionReason: `Replaces the instructions of ${op.name} (${op.instructions.length} characters) with a text of ${text.length} characters. New conversations use them.` }
        )
        if (answer.behavior !== 'allow') return refuse(`The user did not allow this change.${noteOf(answer.message)}`)
        const fresh = deps.operators.ofSession(callerId)
        if (!fresh) return refuse(REMOVED)
        const result = await deps.operators.service.update(fresh.id, { instructions: text })
        return result.ok ? ok('Instructions saved. New conversations use them.') : refuse(result.error)
      }),

    addSpace: (callerId, rawInput, signal) =>
      withOperator(callerId, async (op) => {
        const space = textOf(objectOf(rawInput), 'space')
        const asked = computerOf(objectOf(rawInput))
        if ('text' in asked) return asked
        if (asked.computer !== undefined) return addRemoteSpace(callerId, op, space, asked.computer, signal)
        const spaces = (): ReturnType<TargetDeps['spaces']> => deps.targets.spaces()
        const first = checkAddSpace(op, space, spaces())
        if (!first.ok) return refuse(first.error)
        const name = spaceNameOf(first.path)
        const answer = await deps.ask(
          callerId,
          ADD_SPACE_TOOL,
          { space: first.path },
          { signal, decisionReason: `Adds the space ${name} (${first.path}) to ${op.name}. ${op.name} can then ask to start sessions and make schedules there.` }
        )
        if (answer.behavior !== 'allow') return refuse(`The user did not allow this space.${noteOf(answer.message)}`)
        const fresh = deps.operators.ofSession(callerId)
        if (!fresh) return refuse(REMOVED)
        const again = checkAddSpace(fresh, space, spaces())
        if (!again.ok) return refuse(again.error)
        const result = await deps.operators.service.addSpace(fresh.id, again.path)
        return result.ok ? ok(`Added ${name}. Starting a session there still asks the user each time.`) : refuse(result.error)
      }),

    removeSpace: (callerId, rawInput) =>
      withOperator(callerId, async (op) => {
        const space = textOf(objectOf(rawInput), 'space')
        const asked = computerOf(objectOf(rawInput))
        if ('text' in asked) return asked
        // Removing gives no reach, so the computer need not be connected.
        const there = listed(op, space, asked.computer)?.computer
        const result = await deps.operators.service.removeSpace(op.id, space, asked.computer)
        return result.ok ? ok(`Removed ${spaceNameOf(space)}${on(there)} from your spaces.`) : refuse(result.error)
      }),

    setAlwaysAllow: (callerId, rawInput, signal) =>
      withOperator(callerId, async (op) => {
        const input = objectOf(rawInput)
        const space = textOf(input, 'space')
        if (typeof input['on'] !== 'boolean') return refuse('Give on as true or false.')
        const asked = computerOf(input)
        if ('text' in asked) return asked
        const entry = listed(op, space, asked.computer)
        if (!entry) return refuse(`${op.name} does not have this space.`)
        const name = spaceNameOf(entry.path)
        if (input['on'] === false) {
          const result = await deps.operators.service.setAlwaysAllow(op.id, entry.path, false, entry.computer)
          return result.ok ? ok(`Sessions in ${name}${on(entry.computer)} ask the user again.`) : refuse(result.error)
        }
        const answer = await deps.ask(
          callerId,
          ALWAYS_TOOL,
          { space: entry.path, ...(entry.computer ? { computer: entry.computer } : {}) },
          { signal, decisionReason: `Lets ${op.name} start sessions in ${name} (${entry.path})${on(entry.computer)} without asking, until you switch it off on the operator's screen.` }
        )
        if (answer.behavior !== 'allow') return refuse(`The user did not allow this.${noteOf(answer.message)}`)
        const fresh = deps.operators.ofSession(callerId)
        if (!fresh) return refuse(REMOVED)
        const result = await deps.operators.service.setAlwaysAllow(fresh.id, entry.path, true, entry.computer)
        return result.ok ? ok(`Sessions in ${name}${on(entry.computer)} start without asking.`) : refuse(result.error)
      })
  }
}

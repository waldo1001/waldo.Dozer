import { statSync } from 'node:fs'
import { BrowserWindow, powerMonitor } from 'electron'
import type { AccountProvider, AccountStatus, DozerApi, Profile, ScheduleDetail, ScheduleRunMode, ScheduleRunRow, ScheduleView, SessionSummary } from '../../shared/contracts'
import { getDb, sessionsRepo } from '../db'
import { getAuthService } from '../ipc/auth'
import { emitEvent } from '../ipc/registry'
import { log } from '../platform/log'
import { getProfileStore } from '../profiles/instance'
import { sessionManager } from '../sessions/singleton'
import { providerOf as providerOfAccount } from '../../shared/provider'
import { describeCron, nextAfter, parseCron } from './cron'
import { providerModeOf } from './providerTools'
import { createScheduler, type Scheduler } from './scheduler'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from './store'
import { createScheduleHandlers, type ScheduleHandlers } from './tools'
import { validateSchedule } from './validate'

/** Slice 88b (B8, B9, decisions 993-1027): the pieces of the schedule runtime that main wires together, and its singleton. */

// ---- check (B8.4) ------------------------------------------------------------------------------------------------

export interface ScheduleCheckDeps {
  /** The live profile, or undefined when there is none. */
  getProfile(id: string): Profile | undefined
  getLastStatus(accountId: string): Pick<AccountStatus, 'state'> | null
  isDirectory(path: string): boolean
}

/** The reasons a run cannot start, in order. No CLI call: the last known login state is read. */
export function createScheduleChecker(deps: ScheduleCheckDeps): (s: ScheduleRecord) => string | null {
  return (s) => {
    const profile = deps.getProfile(s.profileId)
    if (!profile || profile.deletedAt) return 'Profile deleted'
    if (profile.accountId && deps.getLastStatus(profile.accountId)?.state === 'needs_login') return 'Account needs login'
    if (!deps.isDirectory(s.projectPath)) return 'Folder not found'
    return null
  }
}

// ---- the schedules API (B9, the IPC group) -----------------------------------------------------------------------

export interface ScheduleApiDeps {
  store: ScheduleStore
  now(): Date
  summaryOf(id: string): SessionSummary | undefined
  runNow(id: string): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }>
  reopen(sessionId: string): Promise<void>
  onChanged(): void
  /** Slice 213a (B2.5): the provider of a profile's account; absent counts as `claude`. */
  providerOfProfile?(profileId: string): AccountProvider
}

const RUNS_SHOWN = 20
const NOT_FOUND = 'Schedule not found.'

function parseId(value: unknown, what = 'schedule id'): string {
  if (typeof value !== 'string' || value === '' || value.length > 200) throw new Error(`Invalid ${what}`)
  return value
}

export function createScheduleApi(deps: ScheduleApiDeps): { api: DozerApi['schedules']; views(): ScheduleView[] } {
  const { store } = deps

  function view(r: ScheduleRecord): ScheduleView {
    const parsed = parseCron(r.cron)
    const live = r.deletedAt === null && !r.paused
    const last = store.runs(r.id, 1)[0]
    return {
      id: r.id,
      name: r.name,
      prompt: r.prompt,
      cron: r.cron,
      timing: describeCron(r.cron),
      permissionMode: r.permissionMode,
      model: r.model,
      providerMode: r.providerMode ?? null,
      operatorId: r.operatorId ?? null,
      profileId: r.profileId,
      projectPath: r.projectPath,
      sourceSessionId: r.sourceSessionId,
      paused: r.paused,
      deleted: r.deletedAt !== null,
      nextRunAt: live && parsed.ok ? (nextAfter(parsed.spec, deps.now())?.toISOString() ?? null) : null,
      attention: r.attention,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      // Slice 209: the newest run row; the session's news is joined in the renderer.
      lastRun: last ? { slotAt: last.slotAt, kind: last.kind, outcome: last.outcome, reason: last.reason, sessionId: last.sessionId } : null
    }
  }

  const need = (id: unknown): ScheduleRecord => {
    const r = store.get(parseId(id))
    if (!r) throw new Error(NOT_FOUND)
    return r
  }

  const views = (): ScheduleView[] => store.list().map(view)

  const api: DozerApi['schedules'] = {
    list: async () => views(),

    async get(id) {
      const r = need(id)
      const runs: ScheduleRunRow[] = store.runs(r.id, RUNS_SHOWN).map((row) => {
        const session = row.sessionId ? deps.summaryOf(row.sessionId) : undefined
        return {
          id: row.id,
          slotAt: row.slotAt,
          kind: row.kind,
          outcome: row.outcome,
          reason: row.reason,
          sessionId: row.sessionId,
          news: session?.runNews ?? null,
          summary: session?.runSummary ?? null,
          sessionDone: session?.status === 'done'
        }
      })
      const detail: ScheduleDetail = { schedule: view(r), runs }
      return detail
    },

    async update(id, rawPatch) {
      const stored = store.get(parseId(id))
      if (!stored || stored.deletedAt !== null) return { ok: false, error: NOT_FOUND }
      const patch = (typeof rawPatch === 'object' && rawPatch !== null ? rawPatch : {}) as Record<string, unknown>
      // Slice 213a (B2.5): `providerMode` only for a schedule whose profile is Codex or Copilot, by the lists of `providerTools.ts`.
      let providerMode: string | undefined
      if (patch['providerMode'] !== undefined) {
        const provider = deps.providerOfProfile?.(stored.profileId) ?? 'claude'
        if (provider !== 'codex' && provider !== 'copilot') return { ok: false, error: 'This schedule has no provider mode.' }
        const wanted = typeof patch['providerMode'] === 'string' ? patch['providerMode'] : ''
        const picked = providerModeOf(provider, wanted === '' ? 'none' : wanted, null) // an empty or non-text value is not a mode of the list either
        if (!picked.ok) return { ok: false, error: picked.error }
        providerMode = picked.mode
      }
      const checked = validateSchedule(
        {
          name: (patch['name'] ?? stored.name) as string,
          prompt: (patch['prompt'] ?? stored.prompt) as string,
          cron: (patch['cron'] ?? stored.cron) as string,
          permissionMode: (patch['permissionMode'] ?? stored.permissionMode) as string,
          model: patch['model'] === undefined ? stored.model : (patch['model'] as string | null)
        },
        { activeCount: store.activeCount(), isUpdate: true, now: deps.now() }
      )
      if (!checked.ok) return { ok: false, error: checked.error }
      const v = checked.value
      const record = store.patch(stored.id, {
        name: v.name,
        prompt: v.prompt,
        cron: v.cron,
        permissionMode: v.permissionMode as ScheduleRunMode,
        model: v.model,
        ...(providerMode !== undefined ? { providerMode } : {}),
        // As for update_schedule (B5b.6): a new timing does not catch up on the slots it would have had.
        ...(v.cron !== stored.cron ? { lastSlotAt: deps.now().toISOString() } : {})
      })
      deps.onChanged()
      return { ok: true, schedule: view(record) }
    },

    async setPaused(id, paused) {
      const r = need(id)
      if (typeof paused !== 'boolean') throw new Error('Invalid paused')
      if (r.deletedAt !== null) throw new Error(NOT_FOUND)
      // B8.6: pause sets the flag; resume also forgets the slots that passed meanwhile.
      const record = store.patch(r.id, paused ? { paused: true } : { paused: false, lastSlotAt: deps.now().toISOString() })
      deps.onChanged()
      return view(record)
    },

    runNow: async (id) => deps.runNow(parseId(id)),

    async remove(id) {
      const r = need(id)
      if (r.deletedAt === null) store.patch(r.id, { deletedAt: deps.now().toISOString() })
      deps.onChanged()
    },

    async markSeen(id) {
      const r = need(id)
      if (r.attention !== null) {
        store.patch(r.id, { attention: null })
        deps.onChanged()
      }
    },

    reopenRun: async (sessionId) => {
      await deps.reopen(parseId(sessionId, 'session id'))
      deps.onChanged()
    }
  }
  return { api, views }
}

// ---- the singleton -----------------------------------------------------------------------------------------------

export interface ScheduleRuntime {
  store: ScheduleStore
  scheduler: Scheduler
  handlers: ScheduleHandlers
  api: DozerApi['schedules']
  /** True between the Mac's 'suspend' and 'resume': the interval does not evaluate then (the reviewer's note on a tick before 'resume'). */
  suspended: boolean
}

let runtime: ScheduleRuntime | undefined

const busy = (s: SessionSummary | undefined): boolean => s?.status === 'working' || s?.status === 'waiting'

/** Slice 167a (B5.3, P9): a run is busy while it works or waits, or while one of its nested sessions does. */
export function runIsBusy(run: SessionSummary | undefined, sessions: readonly SessionSummary[]): boolean {
  return busy(run) || (run !== undefined && sessions.some((s) => s.parentSessionId === run.id && busy(s)))
}

/** Lazy: the first session launch (which asks for the tool handlers) or the first IPC call builds it. */
export function scheduleRuntime(): ScheduleRuntime {
  if (runtime) return runtime
  const store = createScheduleStore(getDb().db)
  const now = (): Date => new Date()
  const summaryOf = (id: string): SessionSummary | undefined => sessionsRepo.get(id)
  const state = { suspended: false }
  let views: () => ScheduleView[] = () => []
  const onChanged = (): void => emitEvent(() => BrowserWindow.getAllWindows(), 'schedules:changed', views())
  const scheduler = createScheduler({
    store,
    now,
    setInterval: (fn, ms) => setInterval(() => (state.suspended ? undefined : fn()), ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    isBusy: (sessionId) => runIsBusy(summaryOf(sessionId), sessionsRepo.list()),
    check: createScheduleChecker({
      getProfile: (id) => getProfileStore().get(id) ?? undefined,
      getLastStatus: (accountId) => getAuthService()?.getLastStatus(accountId) ?? null,
      isDirectory: (path) => {
        try {
          return statSync(path).isDirectory()
        } catch {
          return false
        }
      }
    }),
    startRun: async (s, previousRunId, slotAt) => (await sessionManager().startScheduledRun(s, previousRunId, slotAt)).id,
    onChanged: () => onChanged()
  })
  const providerOfProfile = (profileId: string): AccountProvider => {
    const profile = getProfileStore().get(profileId)
    return providerOfAccount(profile?.accountId ? getProfileStore().getAccount(profile.accountId) : undefined)
  }
  const built = createScheduleApi({ store, now, summaryOf, providerOfProfile, runNow: (id) => scheduler.runNow(id), reopen: (id) => sessionManager().reopenRun(id), onChanged })
  views = built.views
  const handlers = createScheduleHandlers({
    store,
    now,
    summaryOf,
    ask: (sessionId, toolName, input, opts) => sessionManager().askCard(sessionId, toolName, input, opts),
    setRunReport: (id, news, text) => sessionManager().setRunReport(id, news, text),
    // Slice 213a (B2.3): a Codex or Copilot reader stores a provider mode.
    providerOf: (id) => {
      const accountId = summaryOf(id)?.accountId
      return providerOfAccount(accountId ? getProfileStore().getAccount(accountId) : undefined)
    },
    onChanged
  })
  runtime = { store, scheduler, handlers, api: built.api, get suspended() { return state.suspended }, set suspended(v: boolean) { state.suspended = v } }
  return runtime
}

const onSuspend = (): void => {
  if (runtime) runtime.suspended = true
}
const onResume = (): void => {
  if (!runtime) return
  runtime.suspended = false
  runtime.scheduler.onWake() // P31: nothing starts in the first 2 minutes after a wake
}

/** After `startOverview`: the scheduler ticks while the app runs (P15: nothing keeps the Mac awake for a slot). */
export function startSchedules(): void {
  const r = scheduleRuntime()
  r.scheduler.start()
  try {
    powerMonitor.on('suspend', onSuspend)
    powerMonitor.on('resume', onResume)
  } catch (error) {
    log('warn', 'schedules', 'power events unavailable', { error: String(error) })
  }
}

/** On `will-quit`. */
export function stopSchedules(): void {
  if (!runtime) return
  runtime.scheduler.stop()
  try {
    powerMonitor.removeListener('suspend', onSuspend)
    powerMonitor.removeListener('resume', onResume)
  } catch {
    // nothing to remove
  }
}

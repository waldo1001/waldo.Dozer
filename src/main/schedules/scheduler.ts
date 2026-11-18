import { randomUUID } from 'node:crypto'
import type { ScheduleRunKind } from '../../shared/contracts'
import { nextAfter, parseCron, type CronSpec } from './cron'
import type { ScheduleRecord, ScheduleStore } from './store'

/** Slice 88a (B8). Everything the scheduler touches comes in through `deps`, so a test drives it with a fake clock. */
export interface SchedulerDeps {
  store: ScheduleStore
  now(): Date
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(h: unknown): void
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(h: unknown): void
  /** True while the session is working or waiting. */
  isBusy(sessionId: string): boolean
  /** A reason the run cannot start (`Profile deleted`, `Account needs login`, `Folder not found`), else null. */
  check(s: ScheduleRecord): string | null
  /** Starts the run session; resolves with its id. */
  startRun(s: ScheduleRecord, previousRunId: string | null, slotAt: Date): Promise<string>
  onChanged(): void
}

export interface Scheduler {
  start(): void
  stop(): void
  onWake(): void
  evaluate(): void
  runNow(id: string): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }>
}

const TICK_MS = 60_000
const HOLD_MS = 120_000
const GAP_MS = 30_000
const FRESH_MS = 120_000
const MAX_STEPS = 10_000

interface Entry {
  scheduleId: string
  first: Date
  latest: Date
  kind: ScheduleRunKind
}

/** The first slot after `from` and the latest slot at or before `now` (by repeating `nextAfter`), with how many were passed. */
function dueSlots(spec: CronSpec, from: Date, now: Date): { first: Date; latest: Date; passed: number } | null {
  const first = nextAfter(spec, from)
  if (first === null || first.getTime() > now.getTime()) return null
  let latest = first
  let passed = 1
  for (let i = 0; i < MAX_STEPS; i++) {
    const next = nextAfter(spec, latest)
    if (next === null || next.getTime() > now.getTime()) break
    latest = next
    passed++
  }
  return { first, latest, passed }
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const { store } = deps
  let holdUntil = 0
  let interval: unknown = null
  let timer: unknown = null
  let lastStartAt = Number.NEGATIVE_INFINITY
  let queue: Entry[] = []
  /** Schedules with a run being started right now (the session id is only stored once `startRun` resolves). */
  const inFlight = new Set<string>()

  const nowIso = (): string => deps.now().toISOString()

  function addRow(s: ScheduleRecord, slotAt: Date, kind: ScheduleRunKind, outcome: 'started' | 'skipped_busy' | 'failed', reason: string | null, sessionId: string | null): void {
    store.addRun({ id: randomUUID(), scheduleId: s.id, slotAt: slotAt.toISOString(), kind, outcome, reason, sessionId, createdAt: nowIso() })
  }

  function fail(s: ScheduleRecord, slotAt: Date, kind: ScheduleRunKind, reason: string): void {
    addRow(s, slotAt, kind, 'failed', reason, null)
    store.patch(s.id, { attention: reason })
    deps.onChanged()
  }

  /** The checks and the start of one run (B8.4 and B8.5), shared by a slot and by Run now. */
  async function begin(s: ScheduleRecord, slotAt: Date, kind: ScheduleRunKind): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }> {
    inFlight.add(s.id)
    try {
      const previous = store.latestStartedRun(s.id)
      const reason = deps.check(s)
      if (reason !== null) {
        fail(s, slotAt, kind, reason)
        return { ok: false, reason }
      }
      const sessionId = await deps.startRun(s, previous, slotAt)
      addRow(s, slotAt, kind, 'started', null, sessionId)
      store.patch(s.id, { attention: null })
      deps.onChanged()
      return { ok: true, sessionId }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const text = `Could not start: ${message.slice(0, 200)}`
      fail(s, slotAt, kind, text)
      return { ok: false, reason: text }
    } finally {
      inFlight.delete(s.id)
    }
  }

  function previousIsBusy(id: string): boolean {
    if (inFlight.has(id)) return true
    const previous = store.latestStartedRun(id)
    return previous !== null && deps.isBusy(previous)
  }

  async function startEntry(entry: Entry): Promise<void> {
    const s = store.get(entry.scheduleId)
    if (!s || s.paused || s.deletedAt !== null) return
    store.patch(s.id, { lastSlotAt: entry.latest.toISOString() })
    if (previousIsBusy(s.id)) {
      addRow(s, entry.latest, entry.kind, 'skipped_busy', 'Previous run still busy', null)
      deps.onChanged()
      return
    }
    await begin(s, entry.latest, entry.kind)
  }

  function drain(): void {
    timer = null
    if (queue.length === 0) return
    // P31: entries still queued when the Mac sleeps wait out the hold after the wake.
    const held = holdUntil - deps.now().getTime()
    if (held > 0) {
      timer = deps.setTimeout(drain, held)
      return
    }
    const entry = queue.shift()!
    lastStartAt = deps.now().getTime()
    void startEntry(entry)
    if (queue.length > 0) timer = deps.setTimeout(drain, GAP_MS)
  }

  function scheduleDrain(): void {
    if (timer !== null || queue.length === 0) return
    const wait = Math.max(0, lastStartAt + GAP_MS - deps.now().getTime())
    if (wait === 0) drain()
    else timer = deps.setTimeout(drain, wait)
  }

  function evaluate(): void {
    const now = deps.now()
    if (now.getTime() < holdUntil) return
    for (const s of store.list()) {
      if (s.paused || s.deletedAt !== null) continue
      if (queue.some((e) => e.scheduleId === s.id)) continue
      const parsed = parseCron(s.cron)
      if (!parsed.ok) continue
      const due = dueSlots(parsed.spec, new Date(s.lastSlotAt ?? s.createdAt), now)
      if (due === null) continue
      const stale = now.getTime() - due.latest.getTime() > FRESH_MS
      // P4: one entry per schedule, however many slots were missed.
      queue.push({ scheduleId: s.id, first: due.first, latest: due.latest, kind: due.passed > 1 || stale ? 'catch_up' : 'scheduled' })
    }
    queue.sort((a, b) => a.first.getTime() - b.first.getTime())
    scheduleDrain()
  }

  return {
    start() {
      holdUntil = deps.now().getTime() + HOLD_MS
      if (interval === null) interval = deps.setInterval(evaluate, TICK_MS)
    },
    stop() {
      if (interval !== null) deps.clearInterval(interval)
      if (timer !== null) deps.clearTimeout(timer)
      interval = null
      timer = null
      queue = []
    },
    onWake() {
      holdUntil = deps.now().getTime() + HOLD_MS
    },
    evaluate,
    async runNow(id) {
      const s = store.get(id)
      if (!s || s.deletedAt !== null) return { ok: false, reason: 'Schedule not found.' }
      if (previousIsBusy(id)) return { ok: false, reason: 'The previous run is still busy.' }
      return begin(s, deps.now(), 'manual')
    }
  }
}

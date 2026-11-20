import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { createScheduler, type Scheduler, type SchedulerDeps } from '../src/main/schedules/scheduler'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'

let dir: string
let cdb: ClaunesDb
let store: ScheduleStore

const T0 = new Date(2026, 10, 18, 10, 0, 0).getTime()

interface Timer { id: number; due: number; fn: () => void; every: number | null }

class Harness {
  t = T0
  timers: Timer[] = []
  nextTimer = 1
  starts: Array<{ scheduleId: string; previousRunId: string | null; slotAt: Date; at: number }> = []
  busy = new Set<string>()
  checkResult: string | null = null
  checkError: Error | null = null
  gate: Promise<void> | null = null
  startError: Error | null = null
  changed = 0
  counter = 0
  scheduler: Scheduler

  constructor() {
    const deps: SchedulerDeps = {
      store,
      now: () => new Date(this.t),
      setInterval: (fn, ms) => this.add(fn, ms, ms),
      clearInterval: (h) => this.remove(h as number),
      setTimeout: (fn, ms) => this.add(fn, ms, null),
      clearTimeout: (h) => this.remove(h as number),
      isBusy: (id) => this.busy.has(id),
      check: () => {
        if (this.checkError) throw this.checkError
        return this.checkResult
      },
      startRun: async (s, previousRunId, slotAt) => {
        if (this.startError) throw this.startError
        this.starts.push({ scheduleId: s.id, previousRunId, slotAt, at: this.t })
        if (this.gate) await this.gate
        return `sess-${++this.counter}`
      },
      onChanged: () => {
        this.changed++
      }
    }
    this.scheduler = createScheduler(deps)
  }

  private add(fn: () => void, ms: number, every: number | null): number {
    const id = this.nextTimer++
    this.timers.push({ id, due: this.t + ms, fn, every })
    return id
  }
  private remove(id: number): void {
    this.timers = this.timers.filter((t) => t.id !== id)
  }
  async flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  }
  async advance(ms: number): Promise<void> {
    const target = this.t + ms
    for (;;) {
      const next = this.timers.filter((t) => t.due <= target).sort((a, b) => a.due - b.due || a.id - b.id)[0]
      if (!next) break
      this.t = Math.max(this.t, next.due)
      if (next.every === null) this.remove(next.id)
      else next.due += next.every
      next.fn()
      await this.flush()
    }
    this.t = target
    await this.flush()
  }
  async at(date: Date): Promise<void> {
    this.t = date.getTime()
    await this.flush()
  }
}

const iso = (d: Date): string => d.toISOString()
const record = (id: string, over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id,
  name: `Name ${id}`,
  prompt: 'say hi',
  cron: '*/30 * * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p1',
  projectPath: '/work/a',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: iso(new Date(T0)),
  updatedAt: iso(new Date(T0)),
  ...over
})

let h: Harness
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-scheduler-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
  h = new Harness()
})
afterEach(() => {
  h.scheduler.stop()
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const lastRow = (id: string) => store.runs(id, 1)[0]

describe('the hold after launch and wake', () => {
  it('start(): nothing starts in the first 2 minutes, then the first tick starts the due slot once', async () => {
    store.insert(record('a', { cron: '1 10 * * *' })) // due at 10:01
    h.scheduler.start()
    await h.advance(60_000)
    expect(h.starts).toHaveLength(0)
    await h.advance(59_000)
    expect(h.starts).toHaveLength(0)
    await h.advance(61_000)
    expect(h.starts).toHaveLength(1)
    expect(h.starts[0]!.at).toBeGreaterThanOrEqual(T0 + 120_000)
    expect(h.starts[0]!.slotAt).toEqual(new Date(2026, 10, 18, 10, 1))
    await h.advance(600_000)
    expect(h.starts).toHaveLength(1)
  })

  it('onWake() holds 120 seconds again', async () => {
    store.insert(record('a')) // */30, created 10:00, next slot 10:30
    h.scheduler.start()
    await h.advance(29 * 60_000 + 30_000) // 10:29:30
    h.scheduler.onWake()
    await h.advance(90_000) // 10:31:00, ticks at 10:30 and 10:31 are held
    expect(h.starts).toHaveLength(0)
    await h.advance(59_000) // 10:31:59
    expect(h.starts).toHaveLength(0)
    await h.advance(2_000) // 10:32:01
    expect(h.starts).toHaveLength(1)
  })

  it('stop() clears the timers', async () => {
    store.insert(record('a'))
    h.scheduler.start()
    h.scheduler.stop()
    expect(h.timers).toHaveLength(0)
  })
})

describe('evaluate', () => {
  it('3 slots in the past start exactly one run, kind catch_up, last_slot_at = the latest slot', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 9, 0)) }))
    await h.at(new Date(2026, 10, 18, 10, 35)) // slots 09:30, 10:00, 10:30 passed
    h.scheduler.evaluate()
    await h.flush()
    await h.advance(90_000) // extra entries per passed slot would start at +30 s and +60 s
    expect(h.starts).toHaveLength(1)
    expect(h.starts[0]!.slotAt).toEqual(new Date(2026, 10, 18, 10, 30))
    expect(lastRow('a')).toMatchObject({ kind: 'catch_up', outcome: 'started', sessionId: 'sess-1' })
    expect(store.get('a')!.lastSlotAt).toBe(iso(new Date(2026, 10, 18, 10, 30)))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(1)
  })

  it('a slot due 30 seconds ago is kind scheduled and passes the previous run', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    store.addRun({ id: 'old', scheduleId: 'a', slotAt: iso(new Date(2026, 10, 18, 10, 0)), kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'prev-session', createdAt: iso(new Date(2026, 10, 18, 10, 0)) })
    await h.at(new Date(2026, 10, 18, 10, 30, 30))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(1)
    expect(h.starts[0]).toMatchObject({ previousRunId: 'prev-session' })
    expect(lastRow('a')).toMatchObject({ kind: 'scheduled', outcome: 'started' })
  })

  it('a first run without any previous one passes null', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    await h.at(new Date(2026, 10, 18, 10, 30, 5))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts[0]!.previousRunId).toBeNull()
  })

  it('a slot not yet due starts nothing', async () => {
    store.insert(record('a'))
    await h.at(new Date(2026, 10, 18, 10, 29))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(0)
    expect(store.runs('a', 5)).toHaveLength(0)
  })

  it('three due schedules start at +0, +30 s, +60 s, oldest first', async () => {
    store.insert(record('late', { cron: '5 10 * * *' }))
    store.insert(record('early', { cron: '3 10 * * *' }))
    store.insert(record('mid', { cron: '4 10 * * *' }))
    await h.at(new Date(2026, 10, 18, 10, 6))
    const base = h.t
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['early'])
    await h.advance(29_000)
    expect(h.starts).toHaveLength(1)
    await h.advance(1_000)
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['early', 'mid'])
    await h.advance(30_000)
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['early', 'mid', 'late'])
    expect(h.starts.map((s) => s.at - base)).toEqual([0, 30_000, 60_000])
  })

  it('a newest run that is busy records skipped_busy and starts nothing', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)), attention: 'keep me' }))
    store.addRun({ id: 'old', scheduleId: 'a', slotAt: iso(new Date(2026, 10, 18, 10, 0)), kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'busy-session', createdAt: iso(new Date(2026, 10, 18, 10, 0)) })
    h.busy.add('busy-session')
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(0)
    expect(lastRow('a')).toMatchObject({ outcome: 'skipped_busy', reason: 'Previous run still busy', sessionId: null })
    expect(store.get('a')).toMatchObject({ lastSlotAt: iso(new Date(2026, 10, 18, 10, 30)), attention: 'keep me' })
    expect(h.changed).toBeGreaterThan(0)
  })

  it('a failed check records the reason, sets attention, and the next success clears it', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    h.checkResult = 'Account needs login'
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(0)
    expect(lastRow('a')).toMatchObject({ outcome: 'failed', reason: 'Account needs login', sessionId: null })
    expect(store.get('a')!.attention).toBe('Account needs login')
    h.checkResult = null
    await h.at(new Date(2026, 10, 18, 11, 0, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(1)
    expect(lastRow('a')).toMatchObject({ outcome: 'started' })
    expect(store.get('a')!.attention).toBeNull()
  })

  it('a startRun that throws records "Could not start: <message>" and sets attention', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    h.startError = new Error('boom')
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(lastRow('a')).toMatchObject({ outcome: 'failed', reason: 'Could not start: boom' })
    expect(store.get('a')!.attention).toBe('Could not start: boom')
  })

  it('cuts a long error message at 200 characters', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    h.startError = new Error('x'.repeat(300))
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(lastRow('a')!.reason).toBe(`Could not start: ${'x'.repeat(200)}`)
  })

  it('paused and deleted schedules never start', async () => {
    store.insert(record('p', { paused: true, lastSlotAt: iso(new Date(2026, 10, 18, 9, 0)) }))
    store.insert(record('d', { deletedAt: iso(new Date(2026, 10, 18, 9, 30)), lastSlotAt: iso(new Date(2026, 10, 18, 9, 0)) }))
    await h.at(new Date(2026, 10, 18, 10, 35))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(0)
    expect(store.runs('p', 5)).toHaveLength(0)
    expect(store.runs('d', 5)).toHaveLength(0)
  })

  it('a schedule paused while queued does not start', async () => {
    store.insert(record('first', { cron: '3 10 * * *' }))
    store.insert(record('second', { cron: '4 10 * * *' }))
    await h.at(new Date(2026, 10, 18, 10, 6))
    h.scheduler.evaluate()
    await h.flush()
    store.patch('second', { paused: true })
    await h.advance(31_000)
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['first'])
  })
})

describe('the queue and the hold, the checks, runs in flight', () => {
  it('entries still queued when the Mac wakes wait out the 2-minute hold (P31)', async () => {
    store.insert(record('first', { cron: '3 10 * * *' }))
    store.insert(record('second', { cron: '4 10 * * *' }))
    await h.at(new Date(2026, 10, 18, 10, 6))
    const base = h.t
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['first'])
    await h.advance(10_000)
    h.scheduler.onWake() // the Mac slept; hold until base + 130 s
    await h.advance(100_000) // the 30 s timer fired inside the hold and must not start the second
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['first'])
    await h.advance(21_000)
    expect(h.starts.map((s) => s.scheduleId)).toEqual(['first', 'second'])
    expect(h.starts[1]!.at - base).toBeGreaterThanOrEqual(130_000)
  })

  it('a check that throws records a failed run and sets attention', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    h.checkError = new Error('bad check')
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(0)
    expect(lastRow('a')).toMatchObject({ outcome: 'failed', reason: 'Could not start: bad check' })
    expect(store.get('a')!.attention).toBe('Could not start: bad check')
    expect(await h.scheduler.runNow('a')).toEqual({ ok: false, reason: 'Could not start: bad check' })
  })

  it('a run being started counts as busy: Run now is refused and a slot is skipped', async () => {
    store.insert(record('a', { lastSlotAt: iso(new Date(2026, 10, 18, 10, 0)) }))
    let release!: () => void
    h.gate = new Promise<void>((r) => {
      release = r
    })
    await h.at(new Date(2026, 10, 18, 10, 30, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(1) // in flight, no row yet
    expect(store.runs('a', 5)).toHaveLength(0)
    expect(await h.scheduler.runNow('a')).toEqual({ ok: false, reason: 'The previous run is still busy.' })
    await h.at(new Date(2026, 10, 18, 11, 0, 10))
    h.scheduler.evaluate()
    await h.flush()
    expect(h.starts).toHaveLength(1)
    expect(lastRow('a')).toMatchObject({ outcome: 'skipped_busy', reason: 'Previous run still busy' })
    release()
    await h.flush()
    expect(store.runs('a', 5).map((r) => r.outcome)).toEqual(['started', 'skipped_busy'])
    // once it has finished, Run now is allowed again (the started session is not busy for the fake)
    expect(await h.scheduler.runNow('a')).toMatchObject({ ok: true })
  })
})

describe('runNow', () => {
  it('refuses while the newest run is busy, without a row', async () => {
    store.insert(record('a'))
    store.addRun({ id: 'old', scheduleId: 'a', slotAt: iso(new Date(T0)), kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'busy-session', createdAt: iso(new Date(T0)) })
    h.busy.add('busy-session')
    expect(await h.scheduler.runNow('a')).toEqual({ ok: false, reason: 'The previous run is still busy.' })
    expect(store.runs('a', 5)).toHaveLength(1)
    expect(h.starts).toHaveLength(0)
  })

  it('starts a paused, idle schedule as kind manual and leaves last_slot_at alone', async () => {
    store.insert(record('a', { paused: true, lastSlotAt: iso(new Date(2026, 10, 18, 9, 0)) }))
    const result = await h.scheduler.runNow('a')
    expect(result).toEqual({ ok: true, sessionId: 'sess-1' })
    expect(lastRow('a')).toMatchObject({ kind: 'manual', outcome: 'started', sessionId: 'sess-1', slotAt: iso(new Date(T0)) })
    expect(store.get('a')!.lastSlotAt).toBe(iso(new Date(2026, 10, 18, 9, 0)))
  })

  it('a failing check returns the reason, records it and sets attention', async () => {
    store.insert(record('a'))
    h.checkResult = 'Folder not found'
    expect(await h.scheduler.runNow('a')).toEqual({ ok: false, reason: 'Folder not found' })
    expect(lastRow('a')).toMatchObject({ kind: 'manual', outcome: 'failed', reason: 'Folder not found' })
    expect(store.get('a')!.attention).toBe('Folder not found')
  })

  it('a startRun that throws returns the "Could not start" reason', async () => {
    store.insert(record('a'))
    h.startError = new Error('boom')
    expect(await h.scheduler.runNow('a')).toEqual({ ok: false, reason: 'Could not start: boom' })
    expect(lastRow('a')).toMatchObject({ outcome: 'failed', reason: 'Could not start: boom' })
  })

  it('an unknown or deleted schedule is refused', async () => {
    store.insert(record('d', { deletedAt: iso(new Date(T0)) }))
    expect(await h.scheduler.runNow('nope')).toEqual({ ok: false, reason: 'Schedule not found.' })
    expect(await h.scheduler.runNow('d')).toEqual({ ok: false, reason: 'Schedule not found.' })
  })
})

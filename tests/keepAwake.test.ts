import { describe, expect, it } from 'vitest'
import { BLOCKER_TYPE, KeepAwake, RELEASE_DELAY_MS, type KeepAwakeDeps } from '../src/main/keepAwake/hold'
import type { TaskView } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

interface Fake {
  deps: KeepAwakeDeps
  starts: () => number
  stops: number[]
  timers: Map<number, { fn: () => void; ms: number }>
  failStart: { count: number }
  failStop: { on: boolean }
}

function fake(): Fake {
  let started = 0
  let nextTimer = 0
  const stops: number[] = []
  const timers = new Map<number, { fn: () => void; ms: number }>()
  const failStart = { count: 0 }
  const failStop = { on: false }
  const deps: KeepAwakeDeps = {
    start: () => {
      started += 1
      if (failStart.count > 0) {
        failStart.count -= 1
        throw new Error('start boom')
      }
      return started
    },
    stop: (id) => {
      if (failStop.on) throw new Error('stop boom')
      stops.push(id)
    },
    setTimer: (fn, ms) => {
      nextTimer += 1
      timers.set(nextTimer, { fn, ms })
      return nextTimer
    },
    clearTimer: (timer) => {
      timers.delete(timer as number)
    }
  }
  return { deps, starts: () => started, stops, timers, failStart, failStop }
}

const task = (overrides: Partial<TaskView> = {}): TaskView => ({
  id: 't1',
  description: 'work',
  state: 'running',
  startedAt: '2026-11-06T10:00:00.000Z',
  endedAt: null,
  parentTaskId: null,
  toolUseId: null,
  subagentType: 'general-purpose',
  lastToolName: null,
  summary: null,
  usage: null,
  ...overrides
})

const fire = (f: Fake): void => {
  const [entry] = [...f.timers.values()]
  entry?.fn()
}

describe('KeepAwake (slice 46)', () => {
  it('T1: two working sessions take one blocker', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'b', status: 'working' }))
    expect(f.starts()).toBe(1)
    expect(k.isHolding()).toBe(true)
  })

  it.each(['waiting', 'idle'] as const)('T2/T3: working then %s sets a 30 s timer, firing stops id 1', (status) => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'a', status, waitingKind: status === 'waiting' ? 'permission' : null }))
    expect(f.stops).toEqual([])
    expect(f.timers.size).toBe(1)
    expect([...f.timers.values()][0]?.ms).toBe(30000)
    fire(f)
    expect(f.stops).toEqual([1])
    expect(k.isHolding()).toBe(false)
  })

  it('T4: a waiting session alone takes no hold', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'waiting' }))
    expect(f.starts()).toBe(0)
    expect(f.timers.size).toBe(0)
  })

  it('T5: new work inside the delay cancels the timer and keeps the blocker', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    expect(f.timers.size).toBe(1)
    k.onSummary(summary({ id: 'b', status: 'working' }))
    expect(f.timers.size).toBe(0)
    expect(f.stops).toEqual([])
    expect(f.starts()).toBe(1)
    k.onSummary(summary({ id: 'b', status: 'idle' }))
    expect(f.timers.size).toBe(1)
    expect([...f.timers.values()][0]?.ms).toBe(30000)
  })

  it('T6: a running subagent holds in an idle session and releases when it completes', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    k.onTasks('a', [task()])
    expect(f.starts()).toBe(1)
    k.onTasks('a', [task({ state: 'completed' })])
    expect(f.timers.size).toBe(1)
    fire(f)
    expect(f.stops).toEqual([1])
  })

  it('T7: a running subagent holds in a waiting session', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'waiting', waitingKind: 'permission' }))
    k.onTasks('a', [task()])
    expect(f.starts()).toBe(1)
  })

  it('T8: a running task without subagentType does not hold', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    k.onTasks('a', [task({ subagentType: null })])
    expect(f.starts()).toBe(0)
  })

  it.each(['completed', 'failed', 'stopped', 'ended_with_session'] as const)('T9: a %s subagent does not hold', (state) => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    k.onTasks('a', [task({ state })])
    expect(f.starts()).toBe(0)
  })

  it('T10: an external session does not hold', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working', origin: 'external' }))
    expect(f.starts()).toBe(0)
  })

  it('T11: a waiting session does not stop the release', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'b', status: 'waiting', waitingKind: 'permission' }))
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    expect(f.timers.size).toBe(1)
    fire(f)
    expect(f.stops).toEqual([1])
  })

  it('T12: switching off stops at once, with no timer, and later work takes no hold', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.setEnabled(false)
    expect(f.stops).toEqual([1])
    expect(f.timers.size).toBe(0)
    k.onSummary(summary({ id: 'b', status: 'working' }))
    expect(f.starts()).toBe(1)
  })

  it('T13: disabled takes no hold; enabling takes it only when work runs', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, false)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    expect(f.starts()).toBe(0)
    k.setEnabled(true)
    expect(f.starts()).toBe(1)
    const g = fake()
    const idle = new KeepAwake(g.deps, false)
    idle.setEnabled(true)
    expect(g.starts()).toBe(0)
  })

  it('T14: switching off with a pending timer clears it and stops at once', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    expect(f.timers.size).toBe(1)
    k.setEnabled(false)
    expect(f.timers.size).toBe(0)
    expect(f.stops).toEqual([1])
  })

  it('T15: stop() releases and makes every later call a no-op', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.stop()
    expect(f.stops).toEqual([1])
    k.onSummary(summary({ id: 'b', status: 'working' }))
    k.setEnabled(true)
    expect(f.starts()).toBe(1)
    k.stop()
    expect(f.stops).toEqual([1])
  })

  it('T16: a failing start never escapes and the next update tries again', () => {
    const f = fake()
    f.failStart.count = 1
    const k = new KeepAwake(f.deps, true)
    expect(() => k.onSummary(summary({ id: 'a', status: 'working' }))).not.toThrow()
    expect(k.isHolding()).toBe(false)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    expect(f.starts()).toBe(2)
    expect(k.isHolding()).toBe(true)
  })

  it('T17: a failing stop never escapes and drops the id', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    f.failStop.on = true
    expect(() => fire(f)).not.toThrow()
    expect(k.isHolding()).toBe(false)
  })

  it('T18: status and task updates combine per session', () => {
    const f = fake()
    const k = new KeepAwake(f.deps, true)
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    k.onTasks('a', [task()])
    k.onSummary(summary({ id: 'a', status: 'working' }))
    k.onTasks('a', [])
    expect(f.starts()).toBe(1)
    expect(f.timers.size).toBe(0)
    k.onSummary(summary({ id: 'a', status: 'idle' }))
    expect(f.starts()).toBe(1)
    expect(f.timers.size).toBe(1)
  })

  it('T19: the constants', () => {
    expect(RELEASE_DELAY_MS).toBe(30000)
    expect(BLOCKER_TYPE).toBe('prevent-app-suspension')
  })
})

import { describe, expect, it } from 'vitest'
import { runIsBusy } from '../src/main/schedules/instance'
import { summary } from './overviewHelpers'

// Slice 167a (B5.3, P9): the slot skip and Run now also count the busy children of the previous run.

describe('runIsBusy', () => {
  const run = summary({ id: 'run1', scheduleId: 'sch1', status: 'idle' })

  it('a run with a working child is busy, even when the run itself is idle', () => {
    expect(runIsBusy(run, [run, summary({ id: 'c1', parentSessionId: 'run1', status: 'working' })])).toBe(true)
  })

  it('a run with a waiting child is busy', () => {
    expect(runIsBusy(run, [run, summary({ id: 'c1', parentSessionId: 'run1', status: 'waiting' })])).toBe(true)
  })

  it('with the child idle it is not busy', () => {
    expect(runIsBusy(run, [run, summary({ id: 'c1', parentSessionId: 'run1', status: 'idle' })])).toBe(false)
  })

  it('a working run is busy with no children', () => {
    const working = summary({ id: 'run1', scheduleId: 'sch1', status: 'working' })
    expect(runIsBusy(working, [working])).toBe(true)
  })

  it('no run is not busy', () => {
    expect(runIsBusy(undefined, [])).toBe(false)
  })

  it('a working session whose parent is another run does not count', () => {
    const other = summary({ id: 'run2', scheduleId: 'sch1', status: 'idle' })
    expect(runIsBusy(run, [run, other, summary({ id: 'c1', parentSessionId: 'run2', status: 'working' })])).toBe(false)
  })
})

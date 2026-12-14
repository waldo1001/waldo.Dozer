import { describe, expect, it } from 'vitest'
import { attentionOf, openRunCount, runLabel, runSub, scheduledOf, scheduleRoute } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { runRow, schedule } from './schedulesHelpers'

const run = (id: string, scheduleId: string, startedAt: string, over: Parameters<typeof summary>[0] = {}) =>
  summary({ id, scheduleId, startedAt, title: `Watch · ${id}`, ...over })

describe('scheduledOf: children of a run (slice 167b, B7.1)', () => {
  const kid = (id: string, parent: string, startedAt: string, over: Parameters<typeof summary>[0] = {}) => summary({ id, parentSessionId: parent, startedAt, title: `Kid ${id}`, ...over })

  it('puts the non-Done children of a run in children, startedAt ascending, then id', () => {
    const entries = scheduledOf(
      [schedule({ id: 'a' })],
      [
        run('r1', 'a', '2026-11-18T08:00:00.000Z'),
        kid('k3', 'r1', '2026-11-18T08:03:00.000Z'),
        kid('k2', 'r1', '2026-11-18T08:01:00.000Z'),
        kid('k1', 'r1', '2026-11-18T08:01:00.000Z'),
        kid('kd', 'r1', '2026-11-18T08:02:00.000Z', { status: 'done' }),
        kid('other', 'zzz', '2026-11-18T08:04:00.000Z')
      ]
    )
    expect(entries[0]!.children.get('r1')!.map((s) => s.id)).toEqual(['k1', 'k2', 'k3'])
    expect(entries[0]!.children.has('zzz')).toBe(false)
  })

  it('a Done run with a non-Done child is in openRuns, not in doneRuns or doneCount', () => {
    const entries = scheduledOf(
      [schedule({ id: 'a' })],
      [
        run('r1', 'a', '2026-11-18T08:00:00.000Z', { status: 'done', endedAt: '2026-11-18T08:10:00.000Z' }),
        run('r2', 'a', '2026-11-18T09:00:00.000Z', { status: 'done', endedAt: '2026-11-18T09:10:00.000Z' }),
        run('r3', 'a', '2026-11-18T10:00:00.000Z'),
        kid('k1', 'r1', '2026-11-18T08:01:00.000Z', { status: 'working' })
      ]
    )
    const [entry] = entries
    expect(entry!.openRuns.map((s) => s.id)).toEqual(['r3', 'r1'])
    expect(entry!.doneRuns.map((s) => s.id)).toEqual(['r2'])
    expect(entry!.doneCount).toBe(1)
  })

  it('a Done run whose children are all Done stays in doneRuns', () => {
    const entries = scheduledOf([schedule({ id: 'a' })], [run('r1', 'a', '2026-11-18T08:00:00.000Z', { status: 'done' }), kid('k1', 'r1', '2026-11-18T08:01:00.000Z', { status: 'done' })])
    expect(entries[0]!.openRuns).toEqual([])
    expect(entries[0]!.doneRuns.map((s) => s.id)).toEqual(['r1'])
  })

  it('openRunCount does not count children', () => {
    const entries = scheduledOf([schedule({ id: 'a' })], [run('r1', 'a', '2026-11-18T08:00:00.000Z'), kid('k1', 'r1', '2026-11-18T08:01:00.000Z'), kid('k2', 'r1', '2026-11-18T08:02:00.000Z')])
    expect(openRunCount(entries)).toBe(1)
  })

  it('a deleted schedule whose only run is Done but has an open child stays listed', () => {
    const entries = scheduledOf([schedule({ id: 'a', deleted: true })], [run('r1', 'a', '2026-11-18T08:00:00.000Z', { status: 'done' }), kid('k1', 'r1', '2026-11-18T08:01:00.000Z', { status: 'working' })])
    expect(entries).toHaveLength(1)
  })
})

describe('scheduledOf (slice 88c, B9.1 and B9.2)', () => {
  it('hides a deleted schedule without an open run and keeps one with an open run, marked deleted', () => {
    const list = [schedule({ id: 'a', name: 'Alive' }), schedule({ id: 'b', name: 'Gone', deleted: true }), schedule({ id: 'c', name: 'Going', deleted: true })]
    const entries = scheduledOf(list, [run('r1', 'c', '2026-11-18T09:00:00.000Z'), run('r2', 'b', '2026-11-18T09:00:00.000Z', { status: 'done' })])
    expect(entries.map((e) => e.label)).toEqual(['Alive', 'Going (deleted)'])
  })

  it('lists open runs newest first and never a closed one (lists open runs)', () => {
    const entries = scheduledOf(
      [schedule({ id: 'a' })],
      [
        run('old', 'a', '2026-11-18T08:00:00.000Z'),
        run('new', 'a', '2026-11-18T10:00:00.000Z'),
        run('closed', 'a', '2026-11-18T11:00:00.000Z', { status: 'done' }),
        run('other', 'zzz', '2026-11-18T12:00:00.000Z'),
        summary({ id: 'plain', startedAt: '2026-11-18T13:00:00.000Z' })
      ]
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]!.openRuns.map((s) => s.id)).toEqual(['new', 'old'])
  })

  it('sorts by name, without caring about case', () => {
    const list = [schedule({ id: 'a', name: 'zeta' }), schedule({ id: 'b', name: 'Alpha' })]
    expect(scheduledOf(list, []).map((e) => e.label)).toEqual(['Alpha', 'zeta'])
  })
})

describe('runLabel (slice 88c, B9.5)', () => {
  it('started with news / no change / open / closed', () => {
    expect(runLabel(runRow({ news: true }))).toBe('News')
    expect(runLabel(runRow({ news: false }))).toBe('No change')
    expect(runLabel(runRow({ news: null, sessionDone: false }))).toBe('Open')
    expect(runLabel(runRow({ news: null, sessionDone: true }))).toBe('Closed')
  })

  it('skipped and failed', () => {
    expect(runLabel(runRow({ outcome: 'skipped_busy', sessionId: null }))).toBe('Skipped: previous run still busy')
    expect(runLabel(runRow({ outcome: 'failed', reason: 'Folder not found', sessionId: null }))).toBe('Failed: Folder not found')
  })

  it('catch-up and run now add a suffix', () => {
    expect(runLabel(runRow({ kind: 'catch_up', news: true }))).toBe('News (catch-up)')
    expect(runLabel(runRow({ kind: 'manual', news: false }))).toBe('No change (run now)')
    expect(runLabel(runRow({ kind: 'manual', outcome: 'failed', reason: 'Profile deleted', sessionId: null }))).toBe('Failed: Profile deleted (run now)')
  })
})

describe('runSub and attentionOf (slice 88c, B9.6)', () => {
  it('a run reads Scheduled with its summary, else with the reason', () => {
    expect(runSub(run('r', 'a', '2026-11-18T09:00:00.000Z', { runSummary: 'Edge build moved' }), 'finished')).toBe('Scheduled · Edge build moved')
    expect(runSub(run('r', 'a', '2026-11-18T09:00:00.000Z', { runSummary: null }), 'needs permission')).toBe('Scheduled · needs permission')
  })

  it('one entry per live schedule with attention', () => {
    const list = [schedule({ id: 'a', attention: 'Folder not found' }), schedule({ id: 'b' }), schedule({ id: 'c', attention: 'x', deleted: true })]
    expect(attentionOf(list).map((s) => s.id)).toEqual(['a'])
  })

  it('the route of a schedule', () => {
    expect(scheduleRoute('a')).toEqual({ kind: 'schedule', scheduleId: 'a' })
  })
})

import { describe, expect, it } from 'vitest'
import { attentionOf, runLabel, runSub, scheduledOf, scheduleRoute } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { profile, runRow, schedule } from './schedulesHelpers'

const profiles = [profile({ id: 'p1', accountId: 'acc1' }), profile({ id: 'p2', accountId: 'acc2' })]
const run = (id: string, scheduleId: string, startedAt: string, over: Parameters<typeof summary>[0] = {}) =>
  summary({ id, scheduleId, startedAt, title: `Watch · ${id}`, ...over })

describe('scheduledOf (slice 88c, B9.1 and B9.2)', () => {
  it('hides a deleted schedule without an open run and keeps one with an open run, marked deleted', () => {
    const list = [schedule({ id: 'a', name: 'Alive' }), schedule({ id: 'b', name: 'Gone', deleted: true }), schedule({ id: 'c', name: 'Going', deleted: true })]
    const entries = scheduledOf(list, [run('r1', 'c', '2026-11-18T09:00:00.000Z'), run('r2', 'b', '2026-11-18T09:00:00.000Z', { status: 'done' })], null, profiles)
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
      ],
      null,
      profiles
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]!.openRuns.map((s) => s.id)).toEqual(['new', 'old'])
  })

  it('a profile filter keeps the schedules of that profile', () => {
    const list = [schedule({ id: 'a', name: 'A', profileId: 'p1' }), schedule({ id: 'b', name: 'B', profileId: 'p2' })]
    expect(scheduledOf(list, [], { kind: 'profile', profileId: 'p2' }, profiles).map((e) => e.schedule.id)).toEqual(['b'])
  })

  it('an account filter keeps the schedules whose profile is on that account', () => {
    const list = [schedule({ id: 'a', name: 'A', profileId: 'p1' }), schedule({ id: 'b', name: 'B', profileId: 'p2' })]
    expect(scheduledOf(list, [], { kind: 'account', accountId: 'acc1' }, profiles).map((e) => e.schedule.id)).toEqual(['a'])
    expect(scheduledOf(list, [], { kind: 'account', accountId: 'nobody' }, profiles)).toEqual([])
  })

  it('sorts by name, without caring about case', () => {
    const list = [schedule({ id: 'a', name: 'zeta' }), schedule({ id: 'b', name: 'Alpha' })]
    expect(scheduledOf(list, [], null, profiles).map((e) => e.label)).toEqual(['Alpha', 'zeta'])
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

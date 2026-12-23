import { describe, expect, it } from 'vitest'
import { formatSlot } from '../src/main/schedules/format'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import {
  lastRunLine,
  lastRunRow,
  needsAttention,
  newScheduleState,
  NEW_SCHEDULE_PREFIX,
  prefillDraft,
  scheduleCount,
  spaceEntries,
  tabLabel,
  timingLine
} from '../src/renderer/src/schedules/panelModel'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

// Slice 209 (B4): the pure rules of the Schedules tab.

const CLAUDE_ONLY = 'Schedules are made from a Claude session.'

describe('spaceEntries', () => {
  it('keeps the schedules of the space, a worktree counted as its repo, in the given order', () => {
    const list = [
      schedule({ id: 'a', name: 'A', projectPath: '/a/repo' }),
      schedule({ id: 'b', name: 'B', projectPath: '/a/repo/.claude/worktrees/w1' }),
      schedule({ id: 'c', name: 'C', projectPath: '/a/other' })
    ]
    const out = spaceEntries(scheduledOf(list, []), '/a/repo/')
    expect(out.map((e) => e.schedule.id)).toEqual(['a', 'b'])
  })
})

describe('scheduleCount', () => {
  it('counts live and paused schedules, not a deleted one with an open run', () => {
    const list = [schedule({ id: 'a', name: 'A' }), schedule({ id: 'b', name: 'B', paused: true }), schedule({ id: 'c', name: 'C', deleted: true })]
    const entries = scheduledOf(list, [summary({ id: 'r1', scheduleId: 'c', status: 'idle' })])
    expect(entries).toHaveLength(3)
    expect(scheduleCount(entries)).toBe(2)
  })
})

describe('tabLabel', () => {
  it('has the count only above zero', () => {
    expect(tabLabel(0)).toBe('Schedules')
    expect(tabLabel(3)).toBe('Schedules (3)')
  })
})

describe('needsAttention', () => {
  it('is true for a live schedule with attention', () => {
    expect(needsAttention(scheduledOf([schedule({ attention: 'Account needs login' })], []))).toBe(true)
  })
  it('is false for an empty attention', () => {
    expect(needsAttention(scheduledOf([schedule({ attention: '' })], []))).toBe(false)
  })
  it('is true while an open run waits, false while it works', () => {
    const waiting = scheduledOf([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'waiting' })])
    const working = scheduledOf([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'working' })])
    expect(needsAttention(waiting)).toBe(true)
    expect(needsAttention(working)).toBe(false)
  })
  it('is false for a deleted schedule with attention and no waiting run', () => {
    const entries = scheduledOf([schedule({ id: 'a', deleted: true, attention: 'Folder not found' })], [summary({ id: 'r1', scheduleId: 'a', status: 'idle' })])
    expect(entries).toHaveLength(1)
    expect(needsAttention(entries)).toBe(false)
  })
})

describe('lastRunRow', () => {
  const lastRun = { slotAt: '2026-11-18T10:07:00.000Z', kind: 'scheduled' as const, outcome: 'started' as const, reason: null, sessionId: 'run1' }
  it('is null without a last run', () => {
    expect(lastRunRow(null, [])).toBeNull()
    expect(lastRunRow(undefined, [])).toBeNull()
  })
  it('joins the news and the done state of the run session', () => {
    const row = lastRunRow(lastRun, [summary({ id: 'run1', runNews: true, status: 'done', runSummary: 'All fine' })])
    expect(row).toMatchObject({ id: '', news: true, summary: 'All fine', sessionDone: true, sessionId: 'run1', outcome: 'started' })
  })
  it('has no news and is not done without a matching summary', () => {
    const row = lastRunRow(lastRun, [summary({ id: 'other' })])
    expect(row).toMatchObject({ news: null, sessionDone: false })
  })
})

describe('timingLine', () => {
  it('adds Paused for a paused schedule', () => {
    expect(timingLine(schedule({ timing: 'Every 30 minutes', paused: true, nextRunAt: null }))).toBe('Every 30 minutes · Paused')
  })
  it('adds the next run when there is one', () => {
    const nextRunAt = new Date(2026, 10, 18, 10, 30).toISOString()
    expect(timingLine(schedule({ timing: 'Every 30 minutes', nextRunAt }))).toBe(`Every 30 minutes · Next run ${formatSlot(new Date(nextRunAt))}`)
  })
  it('is the timing alone without a next run', () => {
    expect(timingLine(schedule({ timing: 'Every 30 minutes', nextRunAt: null }))).toBe('Every 30 minutes')
  })
})

describe('lastRunLine', () => {
  it('says Not run yet without a run', () => {
    expect(lastRunLine(null, [])).toBe('Not run yet')
  })
  it('names the failure and the local time', () => {
    const slotAt = new Date(2026, 10, 18, 10, 7).toISOString()
    expect(lastRunLine({ slotAt, kind: 'scheduled', outcome: 'failed', reason: 'Folder not found', sessionId: null }, [])).toBe('Last run: Failed: Folder not found · 18 Nov 2026 10:07')
  })
})

describe('newScheduleState', () => {
  it('is enabled when nothing applies', () => {
    expect(newScheduleState({ codex: false, copilot: false, scheduledRun: false })).toEqual({ enabled: true, reason: null })
  })
  it('is off in a Codex or Copilot session', () => {
    expect(newScheduleState({ codex: true, copilot: false, scheduledRun: false })).toEqual({ enabled: false, reason: CLAUDE_ONLY })
    expect(newScheduleState({ codex: false, copilot: true, scheduledRun: false })).toEqual({ enabled: false, reason: CLAUDE_ONLY })
  })
  it('is off in a scheduled run', () => {
    expect(newScheduleState({ codex: false, copilot: false, scheduledRun: true })).toEqual({ enabled: false, reason: 'A scheduled run cannot make a schedule.' })
  })
  it('names the Claude reason first when both apply', () => {
    expect(newScheduleState({ codex: true, copilot: false, scheduledRun: true })).toEqual({ enabled: false, reason: CLAUDE_ONLY })
  })
})

describe('prefillDraft', () => {
  it('puts the prefix in front of what is typed', () => {
    expect(NEW_SCHEDULE_PREFIX).toBe('Run this on a schedule: ')
    expect(prefillDraft('')).toBe('Run this on a schedule: ')
    expect(prefillDraft('check the build')).toBe('Run this on a schedule: check the build')
  })
})

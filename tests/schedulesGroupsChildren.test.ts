import { describe, expect, it } from 'vitest'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { groupOfSelection, scheduledGroups } from '../src/renderer/src/schedules/groups'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

/** Slice 168: selecting a listed run child unfolds its space group (decision 1909, slice 166 B8/P9; decisions 1927-1929). */
const groupsOf = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[] = []) => scheduledGroups(scheduledOf(list, runs))

const a = schedule({ id: 'a', name: 'A', projectPath: '/w/p' })
const b = schedule({ id: 'b', name: 'B', projectPath: '/w/q' })
const run = (id: string, scheduleId: string, path: string, extra: Partial<ReturnType<typeof summary>> = {}) =>
  summary({ id, scheduleId, projectPath: path, startedAt: '2026-12-14T08:00:00.000Z', ...extra })
const kid = (id: string, parentSessionId: string, path: string, extra: Partial<ReturnType<typeof summary>> = {}) =>
  summary({ id, parentSessionId, projectPath: path, startedAt: '2026-12-14T08:05:00.000Z', ...extra })

const r1 = run('r1', 'a', '/w/p', { status: 'idle' })
const r2 = run('r2', 'b', '/w/q', { status: 'idle' })
const r3 = run('r3', 'b', '/w/q', { status: 'done', endedAt: '2026-12-14T08:30:00.000Z' })
const k1 = kid('k1', 'r1', '/w/p', { status: 'idle' })
const k2 = kid('k2', 'r2', '/w/q', { status: 'working' })
const k3 = kid('k3', 'r3', '/w/q', { status: 'idle' })
const k4 = kid('k4', 'r1', '/w/p', { status: 'done', endedAt: '2026-12-14T08:20:00.000Z' })
const proj = summary({ id: 'proj', projectPath: '/w/p' })
const p1 = kid('p1', 'proj', '/w/p', { status: 'idle' })
const groups = groupsOf([a, b], [r1, r2, r3, k1, k2, k3, k4, proj, p1])

describe('groupOfSelection and run children (slice 168)', () => {
  it('a listed child of an idle run selects its group', () => {
    expect(groupOfSelection(groups, 'k1', null)).toBe('/w/p')
  })

  it('a working child of a run of another space selects that group', () => {
    expect(groupOfSelection(groups, 'k2', null)).toBe('/w/q')
  })

  it('a listed child of a closed run that stays among the open runs selects its group', () => {
    expect(groups.find((g) => g.key === '/w/q')!.entries[0]!.openRuns.map((s) => s.id)).toContain('r3')
    expect(groupOfSelection(groups, 'k3', null)).toBe('/w/q')
  })

  it('a Done child has no row and selects nothing (P2)', () => {
    expect(groupOfSelection(groups, 'k4', null)).toBeNull()
  })

  it('a child of a project session (no schedule) selects nothing', () => {
    expect(groupOfSelection(groups, 'p1', null)).toBeNull()
  })

  it('regression: the schedule screen and a run still select their group', () => {
    expect(groupOfSelection(groups, null, 'b')).toBe('/w/q')
    expect(groupOfSelection(groups, 'r1', null)).toBe('/w/p')
  })
})

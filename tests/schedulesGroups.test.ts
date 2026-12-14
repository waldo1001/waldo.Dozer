import { describe, expect, it } from 'vitest'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { SCHEDULED_OPEN_KEY, groupLabelText, groupOfSelection, parseOpenGroups, scheduledGroups, serializeOpenGroups, spaceKeyOf } from '../src/renderer/src/schedules/groups'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

const groupsOf = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[] = []) => scheduledGroups(scheduledOf(list, runs))

describe('scheduled groups (slice 166)', () => {
  it('spaceKeyOf strips trailing separators and cuts a Claude worktree to its repo', () => {
    expect(spaceKeyOf('/Users/w/repo/')).toBe('/Users/w/repo')
    expect(spaceKeyOf('/Users/w/repo/.claude/worktrees/x')).toBe('/Users/w/repo')
    expect(spaceKeyOf('C:\\src\\repo\\.claude\\worktrees\\x')).toBe('C:\\src\\repo')
    expect(spaceKeyOf('/')).toBe('/')
  })

  it('worktree joins repo: one group, key the repo, both entries', () => {
    const groups = groupsOf([schedule({ id: 'a', name: 'A', projectPath: '/a/repo' }), schedule({ id: 'b', name: 'B', projectPath: '/a/repo/.claude/worktrees/w1' })])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.key).toBe('/a/repo')
    expect(groups[0]!.entries.map((e) => e.schedule.id)).toEqual(['a', 'b'])
  })

  it('groups are sorted by label A-Z; entries keep the input order', () => {
    const groups = groupsOf([
      schedule({ id: 'a', name: 'A', projectPath: '/w/zeta' }),
      schedule({ id: 'b', name: 'B', projectPath: '/w/Alpha' }),
      schedule({ id: 'c', name: 'C', projectPath: '/w/beta' }),
      schedule({ id: 'd', name: 'D', projectPath: '/w/Alpha' })
    ])
    expect(groups.map((g) => g.label)).toEqual(['Alpha', 'beta', 'zeta'])
    expect(groups[0]!.entries.map((e) => e.schedule.id)).toEqual(['b', 'd'])
  })

  it('a clash of folder names gets parent/name; a lone name stays', () => {
    const groups = groupsOf([
      schedule({ id: 'a', name: 'A', projectPath: '/x/one/app' }),
      schedule({ id: 'b', name: 'B', projectPath: '/y/two/app' }),
      schedule({ id: 'c', name: 'C', projectPath: '/z/web' })
    ])
    expect(groups.map((g) => g.label).sort()).toEqual(['one/app', 'two/app', 'web'])
  })

  it('openRuns sums the open runs of the entries', () => {
    const list = [schedule({ id: 'a', name: 'A', projectPath: '/w/p' }), schedule({ id: 'b', name: 'B', projectPath: '/w/p' }), schedule({ id: 'c', name: 'C', projectPath: '/w/q' })]
    const runs = [summary({ id: 'r1', scheduleId: 'a' }), summary({ id: 'r2', scheduleId: 'a' }), summary({ id: 'r3', scheduleId: 'b' })]
    const groups = groupsOf(list, runs)
    expect(groups.find((g) => g.key === '/w/p')!.openRuns).toBe(3)
    expect(groups.find((g) => g.key === '/w/q')!.openRuns).toBe(0)
  })

  it('warnings: one line per entry with attention, label first; an empty attention adds nothing', () => {
    const groups = groupsOf([schedule({ id: 'a', name: 'Nightly', attention: 'Folder not found' }), schedule({ id: 'b', name: 'Quiet', attention: '' })])
    expect(groups[0]!.warnings).toEqual(['Nightly: Folder not found'])
  })

  it('parseOpenGroups and serializeOpenGroups', () => {
    expect(SCHEDULED_OPEN_KEY).toBe('claunes.sidebar.scheduledOpen')
    expect(parseOpenGroups(null).size).toBe(0)
    expect(parseOpenGroups('nope').size).toBe(0)
    expect(parseOpenGroups('{"a":1}').size).toBe(0)
    expect([...parseOpenGroups('[1,"a"]')]).toEqual(['a'])
    expect(serializeOpenGroups(new Set(['b', 'a']))).toBe('["a","b"]')
  })

  it('groupOfSelection finds the group by schedule, open run or done run; unknown is null', () => {
    const list = [schedule({ id: 'a', name: 'A', projectPath: '/w/p' }), schedule({ id: 'b', name: 'B', projectPath: '/w/q' })]
    const runs = [summary({ id: 'open1', scheduleId: 'a' }), summary({ id: 'done1', scheduleId: 'b', status: 'done', endedAt: '2026-11-05T11:00:00.000Z' })]
    const groups = groupsOf(list, runs)
    expect(groupOfSelection(groups, null, 'b')).toBe('/w/q')
    expect(groupOfSelection(groups, 'open1', null)).toBe('/w/p')
    expect(groupOfSelection(groups, 'done1', null)).toBe('/w/q')
    expect(groupOfSelection(groups, 'nope', 'nope2')).toBeNull()
    expect(groupOfSelection(groups, null, null)).toBeNull()
  })

  it('groupLabelText', () => {
    expect(groupLabelText('repo', true)).toBe('Collapse repo')
    expect(groupLabelText('repo', false)).toBe('Expand repo')
  })
})

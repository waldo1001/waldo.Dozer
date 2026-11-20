import { describe, expect, it } from 'vitest'
import { buildSpaces } from '../src/main/spaces/buildSpaces'
import { isTab, routeTarget } from '../src/renderer/src/workspace/layout'
import { summary } from './overviewHelpers'

const run = summary({ id: 'run1', projectPath: '/p', scheduleId: 'sch1', status: 'idle', unread: true })

describe('runs never mingle (B7)', () => {
  it('buildSpaces leaves a run out of every space, active and done, and does not make a space of its own', () => {
    const normal = summary({ id: 'n1', projectPath: '/p' })
    const doneRun = summary({ id: 'run2', projectPath: '/p', scheduleId: 'sch1', status: 'done', endedAt: '2026-11-18T10:00:00.000Z' })
    const spaces = buildSpaces([normal, run, doneRun], [], [])
    expect(spaces).toHaveLength(1)
    const space = spaces[0]!
    expect(space.active.map((s) => s.id)).toEqual(['n1'])
    expect(space.done.map((s) => s.id)).toEqual([])
    expect(space.historyCount).toBe(0)
    expect(buildSpaces([run, doneRun], [], [])).toEqual([])
  })

  it('a run is never a tab and opens full width', () => {
    expect(isTab(run)).toBe(false)
    expect(isTab(summary({ id: 'n1', projectPath: '/p' }))).toBe(true)
    expect(routeTarget({ kind: 'session', sessionId: 'run1' } as never, [run], [])).toEqual({ kind: 'single', sessionId: 'run1' })
  })
})

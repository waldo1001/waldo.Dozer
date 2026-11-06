import { describe, expect, it } from 'vitest'
import { buildTaskTree, taskMetaParts, toolLabel, type TaskNode } from '../src/renderer/src/panel/overview/TasksModel'
import { formatTokens } from '../src/renderer/src/panel/overview/ContextFormat'
import type { TaskView } from '../src/shared/contracts'

const iso = (s: number): string => new Date(Date.parse('2026-11-06T10:00:00.000Z') + s * 1000).toISOString()
const tv = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  description: id,
  state: 'running',
  startedAt: iso(0),
  endedAt: null,
  parentTaskId: null,
  toolUseId: null,
  subagentType: null,
  lastToolName: null,
  summary: null,
  usage: null,
  ...over
})
const fin = (id: string, endedAt: number, over: Partial<TaskView> = {}): TaskView => tv(id, { state: 'completed', endedAt: iso(endedAt), ...over })
const count = (nodes: TaskNode[]): number => nodes.reduce((sum, n) => sum + 1 + count(n.children), 0)
const ids = (nodes: TaskNode[]): string[] => nodes.map((n) => n.task.id)

describe('buildTaskTree', () => {
  it('nests by parent: A, B(parent A), C(parent B) is one root with depths 0, 1, 2', () => {
    const tree = buildTaskTree([tv('A'), tv('B', { parentTaskId: 'A' }), tv('C', { parentTaskId: 'B' })])
    expect(tree.running).toHaveLength(1)
    const a = tree.running[0]!
    expect([a.depth, a.children[0]!.depth, a.children[0]!.children[0]!.depth]).toEqual([0, 1, 2])
    expect(ids([a, ...a.children, ...a.children[0]!.children])).toEqual(['A', 'B', 'C'])
  })

  it('unknown parent is a root: no task is lost', () => {
    const tasks = [tv('B', { parentTaskId: 'gone' }), tv('C')]
    const tree = buildTaskTree(tasks)
    expect(ids(tree.running).sort()).toEqual(['B', 'C'])
    expect(count(tree.running) + count(tree.finished)).toBe(tasks.length)
  })

  it('self and cycle are roots, and nothing hangs', () => {
    const tasks = [tv('A', { parentTaskId: 'A' }), tv('B', { parentTaskId: 'C' }), tv('C', { parentTaskId: 'B' })]
    const tree = buildTaskTree(tasks)
    expect(ids(tree.running).sort()).toEqual(['A', 'B', 'C'])
    expect(count(tree.running)).toBe(3)
  })

  it('a child of a cycle member hangs under that root', () => {
    const tasks = [tv('B', { parentTaskId: 'C' }), tv('C', { parentTaskId: 'B' }), tv('D', { parentTaskId: 'B' })]
    const tree = buildTaskTree(tasks)
    expect(count(tree.running)).toBe(3)
    expect(ids(tree.running).sort()).toEqual(['B', 'C'])
  })

  it('running parent groups: a finished root with a running child is in running; a finished child stays under its running parent', () => {
    const tree = buildTaskTree([
      fin('R', 10),
      tv('RC', { parentTaskId: 'R' }),
      tv('P'),
      fin('PC', 20, { parentTaskId: 'P' }),
      fin('Z', 5)
    ])
    expect(ids(tree.running).sort()).toEqual(['P', 'R'])
    const p = tree.running.find((n) => n.task.id === 'P')!
    expect(ids(p.children)).toEqual(['PC'])
    const r = tree.running.find((n) => n.task.id === 'R')!
    expect(ids(r.children)).toEqual(['RC'])
    expect(ids(tree.finished)).toEqual(['Z'])
    expect(tree.finishedCount).toBe(1)
  })

  it('orders: running roots oldest first, finished roots newest endedAt first, children by startedAt, finishedCount counts tasks', () => {
    const tree = buildTaskTree([
      tv('late', { startedAt: iso(30) }),
      tv('early', { startedAt: iso(10) }),
      fin('old', 100),
      fin('new', 200),
      fin('newChild', 150, { parentTaskId: 'new', startedAt: iso(60) }),
      fin('newChild0', 150, { parentTaskId: 'new', startedAt: iso(20) }),
      fin('nullEnd', 0, { endedAt: null })
    ])
    expect(ids(tree.running)).toEqual(['early', 'late'])
    expect(ids(tree.finished)).toEqual(['new', 'old', 'nullEnd'])
    expect(ids(tree.finished[0]!.children)).toEqual(['newChild0', 'newChild'])
    expect(tree.finishedCount).toBe(5)
  })

  it('ties break by id', () => {
    const tree = buildTaskTree([tv('b'), tv('a')])
    expect(ids(tree.running)).toEqual(['a', 'b'])
  })

  it('nothing in, nothing out', () => {
    expect(buildTaskTree([])).toEqual({ running: [], finished: [], finishedCount: 0 })
  })
})

describe('taskMetaParts', () => {
  it('meta: failed, inner, last: MCP, 12.6k tokens, 1 tool', () => {
    const task = tv('A', { state: 'failed', subagentType: 'inner', lastToolName: 'mcp__x__y', usage: { totalTokens: 12600, toolUses: 1, durationMs: 1 } })
    expect(taskMetaParts(task)).toEqual(['Failed', 'inner', 'last: MCP', '12.6k tokens', '1 tool'])
  })
  it('a bare running task has no parts; completed shows no state text', () => {
    expect(taskMetaParts(tv('A'))).toEqual([])
    expect(taskMetaParts(tv('A', { state: 'completed' }))).toEqual([])
  })
  it('stopped, ended with session, and tool counts', () => {
    expect(taskMetaParts(tv('A', { state: 'stopped' }))).toEqual(['Stopped'])
    expect(taskMetaParts(tv('A', { state: 'ended_with_session', lastToolName: 'Bash', usage: { totalTokens: 900, toolUses: 3, durationMs: 1 } }))).toEqual(['Ended with session', 'last: Bash', '900 tokens', '3 tools'])
  })
  it('toolLabel: MCP names fold to MCP', () => {
    expect(toolLabel('mcp__a__b')).toBe('MCP')
    expect(toolLabel('Bash')).toBe('Bash')
  })
})

describe('formatTokens', () => {
  it('below 1000 as is; below a million one decimal and k; above one decimal and M, 1M when whole', () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(999)).toBe('999')
    expect(formatTokens(1000)).toBe('1.0k')
    expect(formatTokens(12600)).toBe('12.6k')
    expect(formatTokens(1_000_000)).toBe('1M')
    expect(formatTokens(1_500_000)).toBe('1.5M')
  })
})

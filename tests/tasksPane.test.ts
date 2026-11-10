import { describe, expect, it } from 'vitest'
import type { TaskView } from '../src/shared/contracts'
import { buildTaskTree, collapsedParts, scrollCapPx, taskCountsText, visibleRows, type TaskNode } from '../src/renderer/src/panel/overview/TasksModel'
import { parseTasksFold, TASKS_FOLD_KEY } from '../src/renderer/src/panel/overview/tasksFold'

const AT = '2026-11-10T10:00:00.000Z'
const task = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  description: id,
  state: 'running',
  startedAt: AT,
  endedAt: null,
  parentTaskId: null,
  toolUseId: null,
  subagentType: null,
  lastToolName: null,
  summary: null,
  usage: null,
  ...over
})
const done = (id: string, parent: string | null = null): TaskView => task(id, { state: 'completed', endedAt: AT, parentTaskId: parent })
const ids = (nodes: TaskNode[]): string[] => nodes.map((n) => n.task.id)

describe('tasksFold (slice 60a B5)', () => {
  it('uses its own key', () => expect(TASKS_FOLD_KEY).toBe('claunes.tasksSection'))
  it('parseTasksFold: null and garbage fold, a stored false opens', () => {
    expect(parseTasksFold(null)).toBe(true)
    expect(parseTasksFold('{"folded":false}')).toBe(false)
    expect(parseTasksFold('{"folded":true}')).toBe(true)
    for (const bad of ['x', '1', '{"folded":"no"}']) expect(parseTasksFold(bad)).toBe(true)
  })
})

describe('taskCountsText (B4)', () => {
  it('counts tasks, leaves out a 0 part', () => {
    const many = [...Array(2).fill(0).map((_, i) => task(`r${i}`)), done('a'), done('b'), task('c', { state: 'failed' }), task('d', { state: 'stopped' }), task('e', { state: 'ended_with_session' })]
    expect(taskCountsText(many)).toBe('2 running · 5 finished')
    expect(taskCountsText(many.slice(2))).toBe('5 finished')
    expect(taskCountsText([task('x')])).toBe('1 running')
    expect(taskCountsText([])).toBe('')
  })
})

describe('visibleRows (B8)', () => {
  // A(B(C)), D
  const tree = buildTaskTree([task('A'), task('B', { parentTaskId: 'A' }), task('C', { parentTaskId: 'B' }), task('D')]).running
  it('collapsed by default', () => expect(ids(visibleRows(tree, new Set()))).toEqual(['A', 'D']))
  it('expanding A shows B only', () => expect(ids(visibleRows(tree, new Set(['A'])))).toEqual(['A', 'B', 'D']))
  it('expanding A and B shows C', () => expect(ids(visibleRows(tree, new Set(['A', 'B'])))).toEqual(['A', 'B', 'C', 'D']))
  it('expanding only B changes nothing while A is collapsed', () => expect(ids(visibleRows(tree, new Set(['B'])))).toEqual(['A', 'D']))
})

describe('collapsedParts (B9)', () => {
  it('counts all descendants and the running ones', () => {
    const tree = buildTaskTree([task('A'), task('B', { parentTaskId: 'A' }), task('C', { parentTaskId: 'A', state: 'completed', endedAt: AT }), done('E', 'C')]).running
    expect(collapsedParts(tree[0]!)).toEqual(['3 subtasks', '1 running'])
  })
  it('singular, and no running part', () => {
    const tree = buildTaskTree([task('A'), done('B', 'A')]).running
    expect(collapsedParts(tree[0]!)).toEqual(['1 subtask'])
  })
  it('a leaf has none', () => expect(collapsedParts(buildTaskTree([task('A')]).running[0]!)).toEqual([]))
})

describe('scrollCapPx (B10)', () => {
  it('no cap up to 3 rows, else the bottom of the third rounded up', () => {
    expect(scrollCapPx([])).toBeNull()
    expect(scrollCapPx([20, 40, 60])).toBeNull()
    expect(scrollCapPx([44, 66, 110.4, 132])).toBe(111)
  })
})

import { describe, expect, it } from 'vitest'
import type { Operator, ScheduleView } from '../src/shared/contracts'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { byLine, operatorScheduleEntries, placeLine, reachAttention, withReachAttention } from '../src/renderer/src/operators/reach/model'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

// Slice 212b (B9, B10): the pure rules of the operator's schedules and its badge.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const tank = op()
const other = op({ id: 'o2', name: 'Other', homePath: '/h/other' })
const sch = (over: Partial<ScheduleView>): ScheduleView => schedule(over)

describe('operatorScheduleEntries (B9.1)', () => {
  it('keeps a schedule with the operator id and one in its folder, and drops another operator\'s', () => {
    const list = [
      sch({ id: 'a', name: 'A', projectPath: '/work/space', operatorId: 'o1' }),
      sch({ id: 'b', name: 'B', projectPath: '/h/tank', operatorId: null }),
      sch({ id: 'c', name: 'C', projectPath: '/work/space', operatorId: 'o2' }),
      sch({ id: 'd', name: 'D', projectPath: '/work/space' })
    ]
    const entries = scheduledOf(list, [])
    expect(operatorScheduleEntries(entries, tank, [tank, other]).map((e) => e.schedule.id)).toEqual(['a', 'b'])
  })

  it('a schedule of a removed operator id in the folder of this operator still shows for this operator', () => {
    const gone = op({ id: 'o9', name: 'Gone', homePath: '/h/gone', removedAt: '2026-12-22T00:00:00.000Z' })
    const entries = scheduledOf([sch({ id: 'x', projectPath: '/h/tank', operatorId: 'o9' })], [])
    expect(operatorScheduleEntries(entries, tank, [tank, gone]).map((e) => e.schedule.id)).toEqual(['x'])
  })
})

describe('placeLine and byLine (B9.2)', () => {
  it('placeLine reads In its own folder, or In <last segment>', () => {
    expect(placeLine(sch({ projectPath: '/h/tank' }), tank)).toBe('In its own folder')
    expect(placeLine(sch({ projectPath: '/h/tank/' }), tank)).toBe('In its own folder')
    expect(placeLine(sch({ projectPath: '/work/Test-Space' }), tank)).toBe('In Test-Space')
  })

  it('byLine reads By <name> or null', () => {
    expect(byLine(sch({ operatorId: 'o1', projectPath: '/work/s' }), [tank, other])).toBe('By Tank')
    expect(byLine(sch({ projectPath: '/h/other' }), [tank, other])).toBe('By Other')
    expect(byLine(sch({ projectPath: '/work/s' }), [tank, other])).toBeNull()
  })
})

describe('reachAttention (B10)', () => {
  const run = (over: Partial<ReturnType<typeof summary>>) => summary({ projectPath: '/work/space', scheduleId: 'a', ...over })
  const schedules = [sch({ id: 'a', projectPath: '/work/space', operatorId: 'o1' })]

  it('counts a waiting run in a space and a waiting started session, and ignores a Done one', () => {
    const convo = summary({ id: 'c1', projectPath: '/h/tank', status: 'idle' })
    const started = summary({ id: 'st', projectPath: '/work/space', linkedFromSessionId: 'c1', status: 'waiting' })
    const summaries = [convo, run({ id: 'r1', status: 'waiting' }), run({ id: 'r2', status: 'done' }), started, summary({ id: 'st2', projectPath: '/work/space', linkedFromSessionId: 'c1', status: 'done' })]
    expect(reachAttention(tank, [tank], schedules, summaries)).toEqual({ waiting: 2, unread: false })
  })

  it('does not count a session of another operator, or a session started by nobody of this operator', () => {
    const summaries = [summary({ id: 'z', projectPath: '/work/space', linkedFromSessionId: 'nope', status: 'waiting' }), run({ id: 'r1', status: 'waiting', scheduleId: 'zz' })]
    expect(reachAttention(tank, [tank], schedules, summaries)).toEqual({ waiting: 0, unread: false })
  })

  it('a waiting session in the operator folder is not counted twice (210 counts it already)', () => {
    const convo = summary({ id: 'c1', projectPath: '/h/tank', status: 'idle' })
    const nested = summary({ id: 'n', projectPath: '/h/tank', linkedFromSessionId: 'c1', status: 'waiting' })
    expect(reachAttention(tank, [tank], schedules, [convo, nested])).toEqual({ waiting: 0, unread: false })
  })

  it('is unread for an unread run, or for a schedule with attention', () => {
    expect(reachAttention(tank, [tank], schedules, [run({ id: 'r1', status: 'idle', unread: true })]).unread).toBe(true)
    const attention = [sch({ id: 'a', projectPath: '/work/space', operatorId: 'o1', attention: 'Profile not found.' })]
    expect(reachAttention(tank, [tank], attention, [])).toEqual({ waiting: 0, unread: true })
    const deleted = [sch({ id: 'a', projectPath: '/work/space', operatorId: 'o1', attention: 'x', deleted: true })]
    expect(reachAttention(tank, [tank], deleted, []).unread).toBe(false)
  })
})

describe('withReachAttention (B10)', () => {
  it('adds the waiting count to an entry and ORs the dot', () => {
    const entry = { operator: tank, icon: null, color: null, live: [], done: [], doneCount: 0, waiting: 1, unread: false, warning: null }
    const schedules = [sch({ id: 'a', projectPath: '/work/space', operatorId: 'o1' })]
    const summaries = [summary({ id: 'r1', projectPath: '/work/space', scheduleId: 'a', status: 'waiting', unread: true })]
    const [out] = withReachAttention([entry], [tank], schedules, summaries)
    expect(out?.waiting).toBe(2)
    expect(out?.unread).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import type { Space } from '../src/shared/contracts'
import type { BrainNeuron } from '../src/renderer/src/brain/model'
import { cellKey, layoutLines, linesGroups, type LineLayout, type LineTrain } from '../src/renderer/src/brain/lenses/lines/lines'
import { summary } from './overviewHelpers'

// Slice 179 B1: the layout of the Lines picture, pure, in pixels.
const neuron = (id: string, accountId: string, over: Partial<BrainNeuron> = {}): BrainNeuron =>
  ({ id, title: `Test-${id}`, accountId, look: 'idle', kind: 'Last output', tasks: 0, quietSince: null, parentId: null, needsMe: false, whole: null, aria: `Test-${id}, idle`, ...over }) as BrainNeuron
const groupsOf = (n: number): { id: string; label: string }[] => Array.from({ length: n }, (_, i) => ({ id: `space:/r/${i}`, label: `S${i}` }))
const place = (neurons: BrainNeuron[], groupIds: string[]): Map<string, string> => new Map(neurons.map((n, i) => [n.id, groupIds[i]!]))
const run = (neurons: BrainNeuron[], groupIds: string[], nGroups: number, over: { accountIds?: string[]; width?: number; height?: number; unfolded?: Set<string> } = {}): LineLayout =>
  layoutLines({ neurons, groupOfId: place(neurons, groupIds), groups: groupsOf(nGroups), accountIds: over.accountIds ?? ['a1', 'a2'], width: over.width ?? 1280, height: over.height ?? 700, unfolded: over.unfolded ?? new Set() })
const overlap = (a: LineTrain, b: LineTrain): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const sessionTrains = (l: LineLayout): LineTrain[] => l.trains.filter((t) => t.kind === 'session')

describe('layoutLines platforms and rows', () => {
  it('2 accounts, 3 spaces, 1280 x 700: 3 platforms of (1280 - 176 - 264) / 3, 2 rows, no overlap', () => {
    const ns = [neuron('s1', 'a1'), neuron('s2', 'a1', { look: 'working' }), neuron('s3', 'a1'), neuron('s4', 'a2'), neuron('s5', 'a2'), neuron('s6', 'a2', { look: 'working' }), neuron('s7', 'a2')]
    const l = run(ns, ['space:/r/0', 'space:/r/0', 'space:/r/1', 'space:/r/1', 'space:/r/2', 'space:/r/0', 'space:/r/2'], 3)
    expect(l.cols).toHaveLength(3)
    for (const c of l.cols) expect(c.w).toBeCloseTo((1280 - 176 - 264) / 3, 5)
    expect(l.L).toBe(176)
    expect(l.R).toBe(1280 - 264)
    expect(l.rows.map((r) => r.accountId)).toEqual(['a1', 'a2'])
    const trains = l.trains
    for (let i = 0; i < trains.length; i++) for (let j = i + 1; j < trains.length; j++) expect(overlap(trains[i]!, trains[j]!)).toBe(false)
  })

  it('6 spaces, one with only idle sessions: that one is 76 wide and L is 156; with 5 spaces nothing folds', () => {
    const six = Array.from({ length: 6 }, (_, i) => neuron(`s${i}`, 'a1', { look: i === 5 ? 'idle' : 'working' }))
    const l6 = run(six, six.map((_, i) => `space:/r/${i}`), 6)
    expect(l6.L).toBe(156)
    expect(l6.cols.map((c) => c.folded)).toEqual([false, false, false, false, false, true])
    expect(l6.cols[5]!.w).toBe(76)
    expect(l6.trains.find((t) => t.folded)!.w).toBe(32)
    const five = Array.from({ length: 5 }, (_, i) => neuron(`s${i}`, 'a1', { look: i === 4 ? 'idle' : 'working' }))
    const l5 = run(five, five.map((_, i) => `space:/r/${i}`), 5)
    expect(l5.L).toBe(176)
    expect(l5.cols.every((c) => !c.folded)).toBe(true)
    expect(l5.trains.every((t) => !t.folded)).toBe(true)
  })

  it('a platform counts the sessions that wait for an answer', () => {
    const ns = [neuron('s1', 'a1', { look: 'waiting', needsMe: true }), neuron('s2', 'a1', { look: 'error', needsMe: true }), neuron('s3', 'a1')]
    const l = run(ns, ['space:/r/0', 'space:/r/0', 'space:/r/0'], 1)
    expect(l.cols[0]!.waiting).toBe(2)
  })
})

describe('layoutLines trains', () => {
  it('a held train is 90 high, an idle one 28, a working one 34; the train is the platform less 52 wide', () => {
    const ns = [neuron('h', 'a1', { look: 'waiting', needsMe: true }), neuron('i', 'a1'), neuron('w', 'a1', { look: 'working' })]
    const l = run(ns, ['space:/r/0', 'space:/r/0', 'space:/r/0'], 1)
    const by = (id: string): LineTrain => l.trains.find((t) => t.id === id)!
    expect(by('h').h).toBe(90)
    expect(by('i').h).toBe(28)
    expect(by('w').h).toBe(34)
    expect(by('h').state).toBe('waiting')
    expect(by('h').w).toBe(l.cols[0]!.w - 52)
    expect(by('h').x).toBe(l.cols[0]!.x + 26)
    expect(by('i').y).toBe(by('h').y + 90 + 8)
    expect(by('w').y).toBe(by('i').y + 28 + 8)
  })

  it('a nested session sits right below its parent, 22 further in', () => {
    const ns = [neuron('p', 'a1', { look: 'working' }), neuron('o', 'a1', { look: 'working' }), neuron('c', 'a1', { look: 'working', parentId: 'p' })]
    const l = run(ns, ['space:/r/0', 'space:/r/0', 'space:/r/0'], 1)
    const p = l.trains.find((t) => t.id === 'p')!
    const c = l.trains.find((t) => t.id === 'c')!
    expect(l.trains.map((t) => t.id)).toEqual(['p', 'c', 'o'])
    expect(c.y).toBe(p.y + p.h + 8)
    expect(c.x).toBe(p.x + 22)
    expect(c.w).toBe(p.w - 22)
  })

  it('a train under 160 wide is tight', () => {
    const ns = [neuron('a', 'a1', { look: 'working' })]
    const wide = run(ns, ['space:/r/0'], 1)
    expect(wide.trains[0]!.tight).toBe(false)
    const eight = Array.from({ length: 8 }, (_, i) => neuron(`s${i}`, 'a1', { look: 'working' }))
    const narrow = run(eight, eight.map((_, i) => `space:/r/${i}`), 8, { width: 900 })
    expect(narrow.trains.every((t) => t.tight)).toBe(true)
  })
})

describe('layoutLines parking and size', () => {
  const crowded = (): BrainNeuron[] => [
    neuron('i1', 'a1'),
    neuron('i2', 'a1'),
    neuron('i3', 'a1', { look: 'done' }),
    neuron('i4', 'a1', { look: 'interrupted' }),
    neuron('b', 'a2', { look: 'working' }),
    neuron('c', 'a3', { look: 'working' })
  ]
  const ids = ['space:/r/0', 'space:/r/0', 'space:/r/0', 'space:/r/0', 'space:/r/0', 'space:/r/0']

  it('height 300, 4 idle sessions in one cell: one train that says 4 parked; with the cell unfolded: 4 trains', () => {
    const l = run(crowded(), ids, 1, { accountIds: ['a1', 'a2', 'a3'], height: 300 })
    const parked = l.trains.filter((t) => t.kind === 'parked')
    expect(parked).toHaveLength(1)
    expect(parked[0]!.parkedIds).toEqual(['i1', 'i2', 'i3', 'i4'])
    expect(parked[0]!.h).toBe(28)
    expect(parked[0]!.neuron).toBeNull()
    const open = run(crowded(), ids, 1, { accountIds: ['a1', 'a2', 'a3'], height: 300, unfolded: new Set([cellKey('a1', 'space:/r/0')]) })
    expect(open.trains.filter((t) => t.kind === 'parked')).toHaveLength(0)
    expect(sessionTrains(open).filter((t) => t.id.startsWith('i'))).toHaveLength(4)
  })

  it('nothing parks while the rows fit', () => {
    const l = run(crowded(), ids, 1, { accountIds: ['a1', 'a2', 'a3'], height: 700 })
    expect(l.trains.some((t) => t.kind === 'parked')).toBe(false)
  })

  it('12 rows in 400 px grow the content past 400; 8 spaces in 900 px grow it sideways', () => {
    const rows = Array.from({ length: 12 }, (_, i) => neuron(`s${i}`, `a${i}`, { look: 'working' }))
    const tall = run(rows, rows.map(() => 'space:/r/0'), 1, { accountIds: rows.map((_, i) => `a${i}`), height: 400 })
    expect(tall.rows).toHaveLength(12)
    expect(tall.contentH).toBeGreaterThan(400)
    const eight = Array.from({ length: 8 }, (_, i) => neuron(`s${i}`, 'a1', { look: 'working' }))
    const wide = run(eight, eight.map((_, i) => `space:/r/${i}`), 8, { width: 900 })
    expect(wide.contentW).toBeGreaterThan(900)
    for (const c of wide.cols) expect(c.w).toBeGreaterThanOrEqual(160)
  })

  it('the content is as big as the stage when everything fits; the gap between rows is 12 to 60', () => {
    const ns = [neuron('s1', 'a1', { look: 'working' }), neuron('s2', 'a2', { look: 'working' })]
    const l = run(ns, ['space:/r/0', 'space:/r/0'], 1)
    expect(l.contentW).toBe(1280)
    expect(l.contentH).toBe(700)
    const first = l.rows[0]!
    expect(first.mid - first.h / 2).toBeGreaterThanOrEqual(66 + 6)
  })

  it('no sessions: no platforms and no trains, one row for every live account', () => {
    const l = run([], [], 0)
    expect(l.cols).toEqual([])
    expect(l.trains).toEqual([])
    expect(l.rows.map((r) => r.accountId)).toEqual(['a1', 'a2'])
  })
})

describe('linesGroups and unknown accounts', () => {
  const space = (path: string): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false })

  it('a ninth space is in other; a plain chat in chats', () => {
    const spaces = Array.from({ length: 9 }, (_, i) => space(`/r/p${i}`))
    const ns = [...spaces.map((s, i) => neuron(`s${i}`, 'a1', { look: 'working' })), neuron('chat', 'a1')]
    const summaries = [...spaces.map((s, i) => summary({ id: `s${i}`, projectPath: s.path })), summary({ id: 'chat', projectPath: '/scratch/chat-cwd' })]
    const { groupOfId, groups } = linesGroups(ns, summaries, spaces, '/scratch/chat-cwd')
    expect(groupOfId.get('s8')).toBe('other')
    expect(groupOfId.get('chat')).toBe('chats')
    expect(groups.map((g) => g.id).slice(-2)).toEqual(['other', 'chats'])
    expect(groups).toHaveLength(10)
  })

  it('a session on an unknown account is in the last row', () => {
    const ns = [neuron('s1', 'ghost', { look: 'working' }), neuron('s2', 'a2', { look: 'working' }), neuron('s3', 'a1', { look: 'working' })]
    const l = run(ns, ['space:/r/0', 'space:/r/0', 'space:/r/0'], 1)
    expect(l.rows.map((r) => r.accountId)).toEqual(['a1', 'a2', 'ghost'])
  })
})

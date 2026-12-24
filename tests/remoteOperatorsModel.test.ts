import { describe, expect, it, vi } from 'vitest'
import type { Operator, SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup, RemoteOperatorGroup } from '../src/shared/remote'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { remote: {}, on: () => () => undefined } }))

import { createRemoteStarter, fileDropReason, remoteOperatorEntries, remoteRowTitle, shownRemoteGroups, type RemoteOperatorEntry } from '../src/renderer/src/operators/remote/model'
import { summary } from './overviewHelpers'

// Slice 215b (B5.2, B5.7): the pure rules of the remote rows in the Operators section.
const op = (id: string, name: string, over: Partial<Operator> = {}): Operator => ({
  id,
  name,
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: `/mini/${name.toLowerCase()}`,
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const group = (hostId: string, name: string, operators: Operator[], state: RemoteOperatorGroup['state'] = 'open'): RemoteOperatorGroup => ({ hostId, name, state, operators })
const open = (hostId: string, name: string, sessions: SessionSummary[]): RemoteOpenGroup => ({ hostId, name, state: 'open', sessions, more: 0 })
const inOp = (id: string, path: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, projectPath: path, ...over })

describe('remoteOperatorEntries (B5.2)', () => {
  it('puts a session whose folder is the operator home under it and leaves a plain space session out', () => {
    const tank = op('o1', 'Tank')
    const entries = remoteOperatorEntries([group('h1', 'Mini', [tank])], [open('h1', 'Mini', [inOp('a', '/mini/tank'), inOp('b', '/work/plain-space')])])
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ hostId: 'h1', hostName: 'Mini', state: 'open', operator: tank })
    expect(entries[0]!.live.map((s) => s.id)).toEqual(['a'])
  })

  it('keeps the hosts order, then the operators order of each host, and the order of the open group', () => {
    const entries = remoteOperatorEntries(
      [group('h2', 'Studio', [op('o9', 'Zed')]), group('h1', 'Mini', [op('o2', 'Beta'), op('o1', 'Alpha')])],
      [open('h1', 'Mini', [inOp('x', '/mini/alpha'), inOp('y', '/mini/alpha')])]
    )
    expect(entries.map((e) => `${e.hostName}/${e.operator.name}`)).toEqual(['Studio/Zed', 'Mini/Beta', 'Mini/Alpha'])
    expect(entries[2]!.live.map((s) => s.id)).toEqual(['x', 'y'])
  })

  it('a host without an open group has no live conversations; a session of another host does not count', () => {
    const entries = remoteOperatorEntries([group('h1', 'Mini', [op('o1', 'Tank')])], [open('h2', 'Studio', [inOp('a', '/mini/tank')])])
    expect(entries[0]!.live).toEqual([])
  })

  it('the same name on two Macs gives two entries', () => {
    const entries = remoteOperatorEntries([group('h1', 'Mini', [op('o1', 'Tank')]), group('h2', 'Studio', [op('o7', 'Tank', { homePath: '/studio/tank' })])], [])
    expect(entries.map((e) => e.hostName)).toEqual(['Mini', 'Studio'])
  })
})

describe('remoteRowTitle (B5.7)', () => {
  const entry = (state: RemoteOperatorEntry['state']): RemoteOperatorEntry => ({ hostId: 'h1', hostName: 'Mini', state, operator: op('o1', 'Tank'), live: [] })
  it('is null for open, the reach line for unreachable and the connecting line for connecting (three dots)', () => {
    expect(remoteRowTitle(entry('open'))).toBeNull()
    expect(remoteRowTitle(entry('unreachable'))).toBe('Mini is not reachable.')
    expect(remoteRowTitle(entry('connecting'))).toBe('Connecting to Mini...')
  })
})

describe('shownRemoteGroups (B5.1)', () => {
  it('is empty while the window shows a host', () => {
    const groups = [group('h1', 'Mini', [op('o1', 'Tank')])]
    expect(shownRemoteGroups(groups, true)).toEqual([])
    expect(shownRemoteGroups(groups, false)).toBe(groups)
  })
})

describe('fileDropReason (B2.3)', () => {
  it('is Not available on <name>. while a host is shown, else null', () => {
    expect(fileDropReason(true, 'Mini')).toBe('Not available on Mini.')
    expect(fileDropReason(false, 'Mini')).toBeNull()
    expect(fileDropReason(true, null)).toBe('Not available on this Mac.')
  })
})

describe('createRemoteStarter (B5.5, 215a review: a double click)', () => {
  const made = summary({ id: 'new1' })
  function setup(start: () => Promise<SessionSummary>) {
    const startFn = vi.fn(start)
    const opened = vi.fn()
    const states: Array<{ pending: string[]; errors: Array<[string, string]> }> = []
    const starter = createRemoteStarter({ start: startFn, opened, changed: (pending, errors) => states.push({ pending: [...pending], errors: [...errors] }) })
    return { starter, startFn, opened, states }
  }

  it('a second click while the first call is pending starts nothing and the key is pending until it ends', async () => {
    let finish: (s: SessionSummary) => void = () => undefined
    const { starter, startFn, opened, states } = setup(() => new Promise<SessionSummary>((resolve) => (finish = resolve)))
    const first = starter.run('h1', 'o1')
    const second = starter.run('h1', 'o1')
    expect(startFn).toHaveBeenCalledTimes(1)
    expect(startFn).toHaveBeenCalledWith('h1', 'o1')
    expect(states.at(-1)!.pending).toEqual(['h1:o1'])
    finish(made)
    await Promise.all([first, second])
    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened).toHaveBeenCalledWith(made, 'h1')
    expect(states.at(-1)!.pending).toEqual([])
  })

  it('a second row click (another operator, even another host) while one start is pending starts nothing: the start dialog of main is one object', async () => {
    let finish: (s: SessionSummary) => void = () => undefined
    const { starter, startFn, opened, states } = setup(() => new Promise<SessionSummary>((resolve) => (finish = resolve)))
    const first = starter.run('h1', 'o1')
    void starter.run('h1', 'o2')
    void starter.run('h2', 'o3')
    expect(startFn).toHaveBeenCalledTimes(1)
    expect(states.at(-1)!.pending).toEqual(['h1:o1'])
    finish(made)
    await first
    expect(opened).toHaveBeenCalledTimes(1)
    const next = starter.run('h1', 'o2')
    expect(startFn).toHaveBeenCalledTimes(2)
    finish(made)
    await next
  })

  it('a failure is kept under the row without the ipc prefix, ends the pending state and a later click works again', async () => {
    let fail = true
    const { starter, startFn, opened, states } = setup(async () => {
      if (fail) throw new Error("Error invoking remote method 'remote:startOperatorConversation': Error: Mini is not reachable.")
      return made
    })
    await starter.run('h1', 'o1')
    expect(opened).not.toHaveBeenCalled()
    expect(states.at(-1)).toEqual({ pending: [], errors: [['h1:o1', 'Mini is not reachable.']] })
    fail = false
    await starter.run('h1', 'o1')
    expect(startFn).toHaveBeenCalledTimes(2)
    expect(opened).toHaveBeenCalledWith(made, 'h1')
    expect(states.at(-1)!.errors).toEqual([])
  })
})

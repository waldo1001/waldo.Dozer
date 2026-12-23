import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRemoteWatch, type RemoteWatch } from '../src/main/remote/watch'
import type { Operator } from '../src/shared/contracts'
import type { RemoteHostEntry } from '../src/shared/remote'
import { fakeChild, flush, helloFrom, type FakeChild } from './remoteFakeChild'

/** Slice 215a (B3.2, B3.3): the watch connection also asks `operators:list` and keeps the list per host in memory. */
const A: RemoteHostEntry = { id: 'a', name: 'Mini', target: 'test@mini' }
const B: RemoteHostEntry = { id: 'b', name: 'Studio', target: 'test@studio' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const op = (id: string, over: Partial<Operator> = {}): Operator => ({
  id,
  name: `Op-${id}`,
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: `/ops/${id}`,
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-20T10:00:00.000Z',
  removedAt: null,
  ...over
})

function rig(): { watch: RemoteWatch; children: FakeChild[]; changes: { count: number } } {
  const children: FakeChild[] = []
  const changes = { count: 0 }
  const watch = createRemoteWatch({
    spawn: () => {
      const c = fakeChild()
      children.push(c)
      return c.child
    },
    appVersion: '0.1.0',
    name: 'laptop',
    testCopy: false,
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    now: () => Date.now(),
    onChange: () => void changes.count++
  })
  return { watch, children, changes }
}

const invokeOf = (c: FakeChild, channel: string): { id: number } => {
  const f = c.written.find((x) => x.t === 'invoke' && x.channel === channel)
  expect(f, channel).toBeDefined()
  return f as { id: number }
}

/** hello, then answers to both calls the watch sends. */
async function goOpen(c: FakeChild, operators: Operator[] | null): Promise<void> {
  await c.reply(helloFrom())
  await c.reply({ t: 'result', id: invokeOf(c, 'sessions:listOpen').id, ok: true, value: { sessions: [], more: 0 } })
  if (operators !== null) await c.reply({ t: 'result', id: invokeOf(c, 'operators:list').id, ok: true, value: operators })
}

describe('remote watch: operators (215a, B3)', () => {
  it('after hello the host sees sessions:listOpen and operators:list; the answer fills one open group without removed operators', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await r.children[0]!.reply(helloFrom())
    expect(r.children[0]!.written.filter((f) => f.t === 'invoke').map((f) => (f as { channel: string }).channel)).toEqual(['sessions:listOpen', 'operators:list'])
    const before = r.changes.count
    await r.children[0]!.reply({ t: 'result', id: invokeOf(r.children[0]!, 'sessions:listOpen').id, ok: true, value: { sessions: [], more: 0 } })
    await r.children[0]!.reply({ t: 'result', id: invokeOf(r.children[0]!, 'operators:list').id, ok: true, value: [op('o1'), op('o2', { removedAt: '2026-12-21T10:00:00.000Z' })] })
    expect(r.watch.operatorGroups()).toEqual([{ hostId: 'a', name: 'Mini', state: 'open', operators: [op('o1')] }])
    expect(r.changes.count).toBeGreaterThan(before)
  })

  it('an operators:list answer alone (before the open list) fires onChange and gives a group', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await r.children[0]!.reply(helloFrom())
    const before = r.changes.count
    await r.children[0]!.reply({ t: 'result', id: invokeOf(r.children[0]!, 'operators:list').id, ok: true, value: [op('o1')] })
    expect(r.changes.count).toBeGreaterThan(before)
    expect(r.watch.operatorGroups()).toHaveLength(1)
  })

  it('an operators:changed event replaces the list and fires onChange', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [op('o1')])
    const before = r.changes.count
    await r.children[0]!.reply({ t: 'event', event: 'operators:changed', payload: [op('o3'), op('o4', { removedAt: '2026-12-21T10:00:00.000Z' })] })
    expect(r.watch.operatorGroups()[0]!.operators.map((o) => o.id)).toEqual(['o3'])
    expect(r.changes.count).toBeGreaterThan(before)
  })

  it('an operators:changed event that is not a list is ignored', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [op('o1')])
    await r.children[0]!.reply({ t: 'event', event: 'operators:changed', payload: { nope: true } })
    expect(r.watch.operatorGroups()[0]!.operators.map((o) => o.id)).toEqual(['o1'])
  })

  it('a lost connection keeps the list with state unreachable; a new answer after the reconnect replaces it', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [op('o1')])
    r.children[0]!.exit(255)
    expect(r.watch.operatorGroups()).toEqual([{ hostId: 'a', name: 'Mini', state: 'unreachable', operators: [op('o1')] }])
    await vi.advanceTimersByTimeAsync(1_500)
    await goOpen(r.children[1]!, [op('o9')])
    expect(r.watch.operatorGroups()).toEqual([{ hostId: 'a', name: 'Mini', state: 'open', operators: [op('o9')] }])
  })

  it('a host that never answered has no group; the groups follow the order of the hosts list', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    expect(r.watch.operatorGroups()).toEqual([])
    await goOpen(r.children[1]!, [op('s1')])
    expect(r.watch.operatorGroups().map((g) => g.hostId)).toEqual(['b'])
    await goOpen(r.children[0]!, [])
    expect(r.watch.operatorGroups().map((g) => g.hostId)).toEqual(['a', 'b'])
  })

  it('an error answer to operators:list gives no group and does not end the connection', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await r.children[0]!.reply(helloFrom())
    await r.children[0]!.reply({ t: 'result', id: invokeOf(r.children[0]!, 'sessions:listOpen').id, ok: true, value: { sessions: [], more: 0 } })
    await r.children[0]!.reply({ t: 'result', id: invokeOf(r.children[0]!, 'operators:list').id, ok: false, error: 'no' })
    expect(r.watch.operatorGroups()).toEqual([])
    expect(r.watch.groups(null)[0]).toMatchObject({ state: 'open' })
  })

  it('the shown host has no watch connection and no group; a removed host loses its group', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    await goOpen(r.children[0]!, [op('o1')])
    await goOpen(r.children[1]!, [op('o2')])
    r.watch.sync([A, B], 'a')
    expect(r.watch.operatorGroups().map((g) => g.hostId)).toEqual(['b'])
    r.watch.sync([B], null)
    expect(r.watch.operatorGroups().map((g) => g.hostId)).toEqual(['b'])
  })

  it('the list of a full connection reaches the group too', async () => {
    const r = rig()
    r.watch.setFull('a')
    r.watch.sync([A], null)
    await flush()
    expect(r.children[0]!.written[0]).toMatchObject({ t: 'hello' })
    expect((r.children[0]!.written[0] as { role?: string }).role).toBeUndefined()
    await goOpen(r.children[0]!, [op('o1')])
    expect(r.watch.operatorGroups().map((g) => g.hostId)).toEqual(['a'])
  })
})

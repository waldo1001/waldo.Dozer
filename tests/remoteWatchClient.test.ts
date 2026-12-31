import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRemoteWatch, type RemoteWatch, type RemoteWatchDeps } from '../src/main/remote/watch'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteHostEntry } from '../src/shared/remote'
import { fakeChild, flush, helloFrom, type FakeChild } from './remoteFakeChild'
import { summary } from './overviewHelpers'

/** Slice 127b (decisions 1493, 1497): one watch connection per host over a fake ssh child; the fake clock never lands on a retry time. */
const A: RemoteHostEntry = { id: 'a', name: 'Mini', target: 'test@mini' }
const B: RemoteHostEntry = { id: 'b', name: 'Studio', target: 'test@studio' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

interface Rig {
  watch: RemoteWatch
  children: FakeChild[]
  spawn: ReturnType<typeof vi.fn>
  changes: { count: number }
  seen: Array<{ hostId: string; previous: SessionSummary | undefined; next: SessionSummary }>
}

function rig(over: Partial<RemoteWatchDeps> = {}): Rig {
  const children: FakeChild[] = []
  const changes = { count: 0 }
  const seen: Rig['seen'] = []
  const spawn = vi.fn(() => {
    const c = fakeChild()
    children.push(c)
    return c.child
  })
  const watch = createRemoteWatch({
    spawn,
    appVersion: '0.1.0',
    name: 'laptop',
    testCopy: false,
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    now: () => Date.now(),
    onChange: () => void changes.count++,
    onSummary: (host, previous, next) => void seen.push({ hostId: host.id, previous, next }),
    ...over
  })
  return { watch, children, spawn, changes, seen }
}

const row = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `T-${id}`, ...over })

/** hello, then the answer to the `sessions:listOpen` the watch sends. */
async function goOpen(c: FakeChild, sessions: SessionSummary[] = [], more = 0): Promise<void> {
  await c.reply(helloFrom())
  const invoke = c.written.find((f) => f.t === 'invoke')
  expect(invoke).toMatchObject({ t: 'invoke', channel: 'sessions:listOpen', args: [] })
  await c.reply({ t: 'result', id: (invoke as { id: number }).id, ok: true, value: { sessions, more } })
}

const stateOf = (r: Rig, hostId: string): string | undefined => r.watch.groups(null).find((g) => g.hostId === hostId)?.state

describe('remote watch: start (127b, P4)', () => {
  it('opens one connection per host, hello role watch; connecting, then open with the listOpen answer', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(2)
    expect(r.children[0]!.written[0]).toMatchObject({ t: 'hello', role: 'watch', appVersion: '0.1.0', name: 'laptop', testCopy: false })
    expect(r.watch.groups(null).map((g) => [g.hostId, g.name, g.state])).toEqual([['a', 'Mini', 'connecting'], ['b', 'Studio', 'connecting']])
    await goOpen(r.children[0]!, [row('s1'), row('s2')], 3)
    expect(r.watch.groups(null)[0]).toEqual({ hostId: 'a', name: 'Mini', state: 'open', sessions: [row('s1'), row('s2')], more: 3 })
    expect(stateOf(r, 'b')).toBe('connecting')
    expect(r.changes.count).toBeGreaterThan(0)
    expect(r.watch.groups(null).map((g) => g.hostId)).toEqual(['a', 'b'])
  })

  it('a second sync with the same hosts opens nothing new', async () => {
    const r = rig()
    r.watch.sync([A], null)
    r.watch.sync([A], null)
    expect(r.spawn).toHaveBeenCalledTimes(1)
  })

  it('no hosts: the list is empty, also with a This Mac list', () => {
    const r = rig()
    r.watch.sync([], null)
    expect(r.watch.groups(null)).toEqual([])
    expect(r.watch.groups([row('x')])).toEqual([])
  })
})

describe('remote watch: events (127b)', () => {
  it('a session:summary updates a row; a done session leaves; the list is not asked again', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    const c = r.children[0]!
    await goOpen(c, [row('s1', { status: 'working' })])
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'waiting', waitingKind: 'question' }) })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s2', { status: 'working' }) })
    const group = r.watch.groups(null)[0]!
    expect(group.sessions.map((s) => [s.id, s.status])).toEqual([['s1', 'waiting'], ['s2', 'working']])
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'done' }) })
    expect(r.watch.groups(null)[0]!.sessions.map((s) => s.id)).toEqual(['s2'])
    expect(c.written.filter((f) => f.t === 'invoke' && f.channel === 'sessions:listOpen')).toHaveLength(1) // slice 215: operators:list is asked beside it
    expect(r.seen.map((x) => [x.next.id, x.previous?.status])).toEqual([['s1', 'working'], ['s2', undefined], ['s1', 'waiting']])
    expect(r.watch.sessions().map((s) => s.id)).toEqual(['s2'])
  })

  it('an event that arrives before the list answer is applied after it, with the listed row as its previous', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    const c = r.children[0]!
    await c.reply(helloFrom())
    const id = (c.written.find((f) => f.t === 'invoke') as { id: number }).id
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'waiting' }) })
    expect(r.seen).toEqual([])
    await c.reply({ t: 'result', id, ok: true, value: { sessions: [row('s1', { status: 'working' })], more: 0 } })
    expect(r.seen.map((x) => [x.next.status, x.previous?.status])).toEqual([['waiting', 'working']])
    expect(r.watch.groups(null)[0]!.sessions[0]!.status).toBe('waiting')
  })

  it('other events and imported sessions are ignored', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    const c = r.children[0]!
    await goOpen(c, [])
    await c.reply({ t: 'event', event: 'settings:changed', payload: {} })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('imp', { origin: 'import' }) })
    expect(r.watch.groups(null)[0]!.sessions).toEqual([])
  })
})

describe('remote watch: lost connection and refusal (127b, 122f delays)', () => {
  it('the child exits: unreachable; spawns follow after 1, 2 and 5 s', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.children[0]!.exit(255)
    expect(r.watch.groups(null)[0]).toMatchObject({ state: 'unreachable', sessions: [] })
    await vi.advanceTimersByTimeAsync(500)
    expect(r.spawn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.spawn).toHaveBeenCalledTimes(2)
    expect(stateOf(r, 'a')).toBe('unreachable')
    r.children[1]!.exit(255)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.spawn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.spawn).toHaveBeenCalledTimes(3)
    r.children[2]!.exit(255)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(r.spawn).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(r.spawn).toHaveBeenCalledTimes(4)
  })

  it('a try that gets hello and the list is open again', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [])
    r.children[0]!.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    await goOpen(r.children[1]!, [row('s9')])
    expect(r.watch.groups(null)[0]).toMatchObject({ state: 'open' })
    expect(r.watch.groups(null)[0]!.sessions.map((s) => s.id)).toEqual(['s9'])
  })

  it('a first try that fails makes the group unreachable and retries', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    r.children[0]!.exit(255)
    expect(stateOf(r, 'a')).toBe('unreachable')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(r.spawn).toHaveBeenCalledTimes(2)
  })

  it.each(['versions differ', 'test copy', 'too many clients'] as const)('refused %s: unreachable and no more tries; retry tries at once', async (reason) => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await r.children[0]!.reply({ t: 'refused', reason, appVersion: '0.2.0' })
    expect(stateOf(r, 'a')).toBe('unreachable')
    expect(r.children[0]!.kills).toContain('SIGTERM')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(r.spawn).toHaveBeenCalledTimes(1)
    r.watch.retry('a')
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(2)
    expect(stateOf(r, 'a')).toBe('connecting')
    await goOpen(r.children[1]!, [row('s1')])
    expect(stateOf(r, 'a')).toBe('open')
  })

  it('retry while waiting 30 s tries at once; retry while connected does nothing', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    for (const wait of [0, 1_500, 2_500, 5_500, 10_500]) {
      if (wait > 0) await vi.advanceTimersByTimeAsync(wait)
      r.children[r.children.length - 1]!.exit(255)
    }
    expect(r.spawn).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(r.spawn).toHaveBeenCalledTimes(5)
    r.watch.retry('a')
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(6)
    await goOpen(r.children[5]!, [])
    r.watch.retry('a')
    expect(r.spawn).toHaveBeenCalledTimes(6)
  })

  it('45 s of silence counts as a lost connection', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [])
    await vi.advanceTimersByTimeAsync(70_000)
    expect(r.spawn.mock.calls.length).toBeGreaterThan(1)
    expect(r.children[0]!.kills).toContain('SIGTERM')
  })

  it('a spawn that throws ends the retries for that host (unreachable)', async () => {
    const r = rig({
      spawn: () => {
        throw new Error('A test copy attaches only through a fake ssh.')
      }
    })
    r.watch.sync([A], null)
    expect(stateOf(r, 'a')).toBe('unreachable')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(stateOf(r, 'a')).toBe('unreachable')
  })
})

describe('remote watch: the attached host, hosts, quit (127b, P6)', () => {
  it('no connection to the attached host; its group is left out and This Mac comes first', async () => {
    const r = rig()
    r.watch.sync([A, B], 'a')
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(1)
    const mine = [row('m1', { status: 'waiting' })]
    const groups = r.watch.groups(mine)
    expect(groups.map((g) => [g.hostId, g.name, g.state])).toEqual([[null, 'This Mac', 'open'], ['b', 'Studio', 'connecting']])
    expect(groups[0]!.sessions.map((s) => s.id)).toEqual(['m1'])
    expect(groups[0]!.more).toBe(0)
  })

  it('attaching to a watched host ends its watch connection; detaching starts one again', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.watch.sync([A], 'a')
    expect(r.children[0]!.kills).toEqual(['SIGTERM'])
    expect(r.watch.groups(null)).toEqual([])
    r.watch.sync([A], null)
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(2)
    expect(stateOf(r, 'a')).toBe('connecting')
  })

  it('removing a host ends its child and its retries; adding one starts a connection', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    await goOpen(r.children[0]!, [])
    r.children[1]!.exit(255) // b waits for a retry
    r.watch.sync([A], null)
    expect(r.watch.groups(null).map((g) => g.hostId)).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(r.spawn).toHaveBeenCalledTimes(2)
    r.watch.sync([B, A], null)
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(3)
    expect(r.watch.groups(null).map((g) => g.hostId)).toEqual(['b', 'a'])
    r.watch.sync([], null)
    expect(r.children[0]!.kills).toEqual(['SIGTERM'])
    expect(r.children[2]!.kills).toEqual(['SIGTERM'])
    expect(r.watch.groups(null)).toEqual([])
  })

  it('stop ends every child, SIGKILL after 3 s when one does not exit, and ends the retries', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    await goOpen(r.children[0]!, [])
    r.children[1]!.exit(255)
    let done = false
    const stopped = r.watch.stop().then(() => void (done = true))
    expect(r.children[0]!.kills).toEqual(['SIGTERM'])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1_500)
    await stopped
    expect(r.children[0]!.kills).toEqual(['SIGTERM', 'SIGKILL'])
    await vi.advanceTimersByTimeAsync(120_000)
    expect(r.spawn).toHaveBeenCalledTimes(2)
  })
})

describe('remote watch: wake (127b fix 1, 122f B6.2)', () => {
  it('on wake an entry waiting 30 s for its retry tries at once', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    for (const wait of [0, 1_500, 2_500, 5_500, 10_500]) {
      if (wait > 0) await vi.advanceTimersByTimeAsync(wait)
      r.children[r.children.length - 1]!.exit(255)
    }
    expect(r.spawn).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(r.spawn).toHaveBeenCalledTimes(5)
    r.watch.wake()
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(6)
  })

  it('a refused host does not try again on wake, and a retry-less entry stays quiet', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    await r.children[0]!.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    r.watch.wake()
    await flush()
    expect(r.spawn).toHaveBeenCalledTimes(2) // only the connecting one of B, no new try for A
    expect(stateOf(r, 'a')).toBe('unreachable')
    r.watch.retry('a') // an explicit retry still works
    expect(r.spawn).toHaveBeenCalledTimes(3)
  })

  it('on wake a live connection gets a ping at once; a host that says nothing within 5 s is lost, one that answers stays', async () => {
    const r = rig()
    r.watch.sync([A, B], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    await goOpen(r.children[1]!, [row('s2')])
    const pings = (c: FakeChild): number => c.written.filter((f) => f.t === 'ping').length
    r.watch.wake()
    await flush()
    expect(pings(r.children[0]!)).toBe(1)
    await vi.advanceTimersByTimeAsync(2_000)
    await r.children[0]!.reply({ t: 'ping' }) // the host answers
    await vi.advanceTimersByTimeAsync(4_000)
    expect(r.children[0]!.kills).toEqual([])
    expect(r.children[1]!.kills).toEqual(['SIGTERM']) // silent for 6 s since the wake
    expect(stateOf(r, 'b')).toBe('unreachable')
    expect(stateOf(r, 'a')).toBe('open')
  })
})

describe('remote watch: more counts once (127b fix 2)', () => {
  it('25 open on the host: 20 listed, more 5; the summary of a session that was cut does not add a sixth', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    const c = r.children[0]!
    const listed = Array.from({ length: 20 }, (_, i) => row(`s${String(i).padStart(2, '0')}`, { status: 'working' }))
    await goOpen(c, listed, 5)
    expect(r.watch.groups(null)[0]).toMatchObject({ more: 5 })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('cut1', { status: 'working', startedAt: '2026-11-04T10:00:00.000Z' }) })
    const group = r.watch.groups(null)[0]!
    expect(group.sessions).toHaveLength(20)
    expect(group.more).toBe(5) // 25 open, 20 shown
    // a second summary of the same id lowers nothing more
    await c.reply({ t: 'event', event: 'session:summary', payload: row('cut1', { status: 'waiting', startedAt: '2026-11-04T10:00:00.000Z' }) })
    expect(r.watch.groups(null)[0]!.more).toBe(5)
    // never below 0
    const r2 = rig()
    r2.watch.sync([A], null)
    await flush()
    await goOpen(r2.children[0]!, [row('x')], 0)
    await r2.children[0]!.reply({ t: 'event', event: 'session:summary', payload: row('y') })
    expect(r2.watch.groups(null)[0]!.more).toBe(0)
  })
})

describe('remote watch: queued events repeat no notice (127b fix 3)', () => {
  it('list says waiting, queued [working, waiting]: the notice planner sees waiting after waiting, once', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    const c = r.children[0]!
    await c.reply(helloFrom())
    const id = (c.written.find((f) => f.t === 'invoke') as { id: number }).id
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'working' }) })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'waiting' }) })
    await c.reply({ t: 'result', id, ok: true, value: { sessions: [row('s1', { status: 'waiting' })], more: 0 } })
    expect(r.seen.map((x) => [x.previous?.status, x.next.status])).toEqual([['waiting', 'waiting']])
    expect(r.watch.groups(null)[0]!.sessions[0]!.status).toBe('waiting')
  })
})

describe('the name a host announces (258b, B4.9)', () => {
  it('is cleaned', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await r.children[0]!.reply(helloFrom(' Mac\nmini\u0007 '))
    const id = (r.children[0]!.written.find((f) => f.t === 'invoke') as { id: number }).id
    await r.children[0]!.reply({ t: 'result', id, ok: true, value: { sessions: [], more: 0 } })
    expect(r.watch.announced(A.id)).toBe('Macmini')
  })
})

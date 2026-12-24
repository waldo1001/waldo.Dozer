import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInline, type Inline, type InlineState } from '../src/main/remote/inline'
import { createRemoteWatch, type RemoteWatch } from '../src/main/remote/watch'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteHostEntry } from '../src/shared/remote'
import { fakeChild, flush, helloFrom, type FakeChild } from './remoteFakeChild'
import { summary } from './overviewHelpers'

/**
 * Slice 128a (decisions 1502, 1510): the promotion of a host's background connection to a full client, over fake ssh children.
 * The fake clock never lands on a retry time.
 */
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
  inline: Inline
  children: FakeChild[]
  /** The host each child was spawned for, by index. */
  hosts: string[]
  spawn: ReturnType<typeof vi.fn>
  states: InlineState[]
  sent: Array<[string, unknown]>
}

function rig(): Rig {
  const children: FakeChild[] = []
  const hosts: string[] = []
  const states: InlineState[] = []
  const sent: Array<[string, unknown]> = []
  const spawn = vi.fn((host: RemoteHostEntry) => {
    const c = fakeChild()
    children.push(c)
    hosts.push(host.id)
    return c.child
  })
  let inline: Inline | null = null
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
    onChange: () => undefined,
    onFull: (host, state, error) => inline?.onFull(host, state, error),
    onFullEvent: (host, event, payload) => inline?.onFullEvent(host, event, payload)
  })
  inline = createInline({
    watch,
    hostName: (id) => [A, B].find((h) => h.id === id)?.name ?? '?',
    emit: (s) => void states.push(s),
    send: (e, p) => void sent.push([e, p]),
    shownHostId: () => null
  })
  return { watch, inline, children, hosts, spawn, states, sent }
}

const row = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `T-${id}`, ...over })

async function goOpen(c: FakeChild, sessions: SessionSummary[] = [], more = 0): Promise<void> {
  await c.reply(helloFrom())
  const invoke = c.written.find((f) => f.t === 'invoke')
  expect(invoke).toMatchObject({ t: 'invoke', channel: 'sessions:listOpen', args: [] })
  await c.reply({ t: 'result', id: (invoke as { id: number }).id, ok: true, value: { sessions, more } })
}

const group = (r: Rig, hostId: string) => r.watch.groups(null).find((g) => g.hostId === hostId)

/** Two hosts watched and open; returns the children of a and b. */
async function twoOpen(r: Rig): Promise<void> {
  r.watch.sync([A, B], null)
  await flush()
  await goOpen(r.children[0]!, [row('s1', { status: 'waiting', waitingKind: 'permission' }), row('s2')])
  await goOpen(r.children[1]!, [row('t1')])
}

describe('promotion (128a, P1, decision 1502)', () => {
  it('setting the inline target ends the watch child and opens a full one (hello without role) while the group stays open', async () => {
    const r = rig()
    await twoOpen(r)
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    expect(r.children[0]!.kills).toContain('SIGTERM')
    expect(r.spawn).toHaveBeenCalledTimes(3)
    expect(r.hosts[2]).toBe('a')
    expect(r.children[2]!.written[0]).toMatchObject({ t: 'hello', name: 'laptop' })
    expect(r.children[2]!.written[0]).not.toHaveProperty('role')
    // the swap: rows and state stay, never `connecting`
    expect(group(r, 'a')).toMatchObject({ state: 'open' })
    expect(group(r, 'a')!.sessions.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(r.states).toEqual([{ state: 'reconnecting', hostId: 'a', name: 'Mini', error: null }])
    await goOpen(r.children[2]!, [row('s1'), row('s2'), row('s3')])
    expect(group(r, 'a')!.state).toBe('open')
    expect(group(r, 'a')!.sessions.map((s) => s.id)).toEqual(['s1', 's2', 's3'])
    expect(r.states.at(-1)).toEqual({ state: 'open', hostId: 'a', name: 'Mini', error: null })
    // the other host stays a watch connection
    expect(r.children[1]!.kills).toEqual([])
  })

  it('clearing the target goes back to watch (hello role watch), the group stays open', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await goOpen(r.children[1]!, [row('s1')])
    r.inline.set(null)
    expect(r.children[1]!.kills).toContain('SIGTERM')
    expect(r.children[2]!.written[0]).toMatchObject({ t: 'hello', role: 'watch' })
    expect(group(r, 'a')).toMatchObject({ state: 'open' })
    await goOpen(r.children[2]!, [row('s1')])
    expect(group(r, 'a')).toMatchObject({ state: 'open' })
  })

  it('moving the target from a to b promotes b and demotes a', async () => {
    const r = rig()
    await twoOpen(r)
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await goOpen(r.children[2]!, [row('s1')])
    r.inline.set({ hostId: 'b', sessionId: 't1' })
    expect(r.children[2]!.kills).toContain('SIGTERM') // a's full child ends
    expect(r.children[1]!.kills).toContain('SIGTERM') // b's watch child ends
    const hello = (host: string): Array<Record<string, unknown>> => r.children.filter((_, i) => r.hosts[i] === host).map((c) => c.written[0] as Record<string, unknown>)
    expect(hello('a').map((h) => h['role'])).toEqual(['watch', undefined, 'watch'])
    expect(hello('b').map((h) => h['role'])).toEqual(['watch', undefined])
    expect(group(r, 'a')!.state).toBe('open')
    expect(group(r, 'b')!.state).toBe('open')
  })

  it('too many clients: the inline view fails with that text and the host stays on a watch connection', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await r.children[1]!.reply({ t: 'refused', reason: 'too many clients', appVersion: '0.1.0' })
    expect(r.states.at(-1)).toEqual({ state: 'failed', hostId: 'a', name: 'Mini', error: 'Mini already has 4 computers attached.' })
    expect(r.spawn).toHaveBeenCalledTimes(3)
    expect(r.children[2]!.written[0]).toMatchObject({ t: 'hello', role: 'watch' })
    expect(group(r, 'a')!.state).toBe('open')
    await goOpen(r.children[2]!, [row('s1')])
    expect(group(r, 'a')!.state).toBe('open')
    // no tries as a full client again (the host is quiet for less than its 15 s ping)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(r.spawn).toHaveBeenCalledTimes(3)
    // a call is refused: the connection is not a full one
    await expect(r.watch.invoke('a', 'sessions:send', ['s1'])).rejects.toThrow('Not connected to Mini.')
  })

  it('Retry (retryWatch) after the refusal tries the promotion again', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await r.children[1]!.reply({ t: 'refused', reason: 'too many clients', appVersion: '0.1.0' })
    await goOpen(r.children[2]!, [row('s1')])
    r.watch.retry('a')
    await flush()
    expect(r.children[2]!.kills).toContain('SIGTERM')
    expect(r.children[3]!.written[0]).not.toHaveProperty('role')
    await goOpen(r.children[3]!, [row('s1')])
    expect(r.states.at(-1)).toMatchObject({ state: 'open' })
  })

  it('a lost full connection says reconnecting, the tries follow 1 s later, then open and the session answers calls again', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await goOpen(r.children[1]!, [row('s1')])
    expect(r.states.at(-1)!.state).toBe('open')
    r.children[1]!.exit(255)
    expect(r.states.at(-1)).toEqual({ state: 'reconnecting', hostId: 'a', name: 'Mini', error: null })
    await expect(r.watch.invoke('a', 'sessions:events', ['s1'])).rejects.toThrow('Not connected to Mini.')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(r.spawn).toHaveBeenCalledTimes(3)
    expect(r.children[2]!.written[0]).not.toHaveProperty('role') // the retry is a full client again
    await goOpen(r.children[2]!, [row('s1')])
    expect(r.states.at(-1)).toEqual({ state: 'open', hostId: 'a', name: 'Mini', error: null })
    // the log is taken again over the new connection
    const call = r.watch.invoke('a', 'sessions:events', ['s1'])
    const frame = r.children[2]!.written.filter((f) => f.t === 'invoke').at(-1) as { id: number; channel: string; args: unknown[] }
    expect(frame).toMatchObject({ channel: 'sessions:events', args: ['s1'] })
    await r.children[2]!.reply({ t: 'result', id: frame.id, ok: true, value: [{ type: 'status' }] })
    await expect(call).resolves.toEqual([{ type: 'status' }])
  })

  it('after four tries in a row that fail, the inline view is failed with <name> is not reachable.; a good try ends it', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    for (const wait of [0, 1_500, 2_500, 5_500]) {
      if (wait > 0) await vi.advanceTimersByTimeAsync(wait)
      r.children[r.children.length - 1]!.exit(255)
    }
    expect(r.states.at(-1)).toEqual({ state: 'failed', hostId: 'a', name: 'Mini', error: 'Mini is not reachable.' })
    expect(r.states.filter((s) => s.state === 'reconnecting').length).toBeGreaterThan(1)
    await vi.advanceTimersByTimeAsync(10_500)
    await goOpen(r.children[r.children.length - 1]!, [row('s1')])
    expect(r.states.at(-1)).toMatchObject({ state: 'open', error: null })
  })

  it('a spawn that throws for the full connection fails the view', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.spawn.mockImplementation(() => {
      throw new Error('A test copy attaches only through a fake ssh.')
    })
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    expect(r.states.at(-1)).toMatchObject({ state: 'failed', error: 'A test copy attaches only through a fake ssh.' })
  })
})

describe('events and calls over the promoted connection (128a, P1, P7)', () => {
  it('only the inline session events reach the windows; the group still follows every summary', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1'), row('s2')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    const c = r.children[1]!
    await goOpen(c, [row('s1'), row('s2')])
    await c.reply({ t: 'event', event: 'session:event', payload: { sessionId: 's1', event: { type: 'status' } } })
    await c.reply({ t: 'event', event: 'session:event', payload: { sessionId: 's2', event: { type: 'status' } } })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s1', { status: 'working' }) })
    await c.reply({ t: 'event', event: 'session:summary', payload: row('s2', { status: 'waiting', waitingKind: 'question' }) })
    await c.reply({ t: 'event', event: 'settings:changed', payload: {} })
    await c.reply({ t: 'event', event: 'usage:changed', payload: { accountId: 'x', usage: null } })
    expect(r.sent.map(([e, p]) => `${e}:${(p as { sessionId?: string; id?: string }).sessionId ?? (p as { id?: string }).id}`)).toEqual(['session:event:s1', 'remote:inline-summary:s1']) // 128b rule 12: the summary never travels as session:summary
    expect(group(r, 'a')!.sessions.map((s) => [s.id, s.status])).toEqual([['s2', 'waiting'], ['s1', 'working']]) // the open list puts the sessions that need you first
  })

  it('a watch connection never passes events to the windows', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    await r.children[0]!.reply({ t: 'event', event: 'session:event', payload: { sessionId: 's1', event: {} } })
    expect(r.sent).toEqual([])
  })

  it('invoke sends an invoke frame and resolves with the result; an error result rejects; a result in parts joins', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    const c = r.children[1]!
    await goOpen(c, [row('s1')])
    const ok = r.watch.invoke('a', 'sessions:answer', ['s1', 'req', { behavior: 'allow' }])
    const bad = r.watch.invoke('a', 'sessions:stop', ['s1'])
    const big = r.watch.invoke('a', 'sessions:events', ['s1'])
    const badSettled = expect(bad).rejects.toThrow('No such session.')
    const frames = c.written.filter((f) => f.t === 'invoke' && f.channel !== 'operators:list') as Array<{ id: number; channel: string; args: unknown[] }> // slice 215: operators:list is asked beside the open list
    expect(frames.slice(1).map((f) => [f.channel, f.args])).toEqual([['sessions:answer', ['s1', 'req', { behavior: 'allow' }]], ['sessions:stop', ['s1']], ['sessions:events', ['s1']]])
    expect(new Set(c.written.filter((f) => f.t === 'invoke').map((f) => (f as { id: number }).id)).size).toBe(5) // every invoke frame, operators:list included
    await c.reply({ t: 'result', id: frames[2]!.id, ok: false, error: 'No such session.' })
    await c.reply({ t: 'result', id: frames[1]!.id, ok: true, value: null })
    const whole = JSON.stringify({ t: 'result', id: frames[3]!.id, ok: true, value: ['abcdef'] })
    await c.reply({ t: 'result-part', id: frames[3]!.id, seq: 0, total: 2, data: whole.slice(0, 10) })
    await c.reply({ t: 'result-part', id: frames[3]!.id, seq: 1, total: 2, data: whole.slice(10) })
    await expect(ok).resolves.toBeNull()
    await badSettled
    await expect(big).resolves.toEqual(['abcdef'])
  })

  it('a pending call rejects when the connection is lost; a call to a host without a full connection rejects Not connected', async () => {
    const r = rig()
    r.watch.sync([A], null)
    await flush()
    await goOpen(r.children[0]!, [row('s1')])
    await expect(r.watch.invoke('a', 'sessions:send', ['s1'])).rejects.toThrow('Not connected to Mini.')
    await expect(r.watch.invoke('zzz', 'sessions:send', ['s1'])).rejects.toThrow('Not connected to the host.')
    r.inline.set({ hostId: 'a', sessionId: 's1' })
    await goOpen(r.children[1]!, [row('s1')])
    const call = r.watch.invoke('a', 'sessions:send', ['s1'])
    r.children[1]!.exit(255)
    await expect(call).rejects.toThrow('The connection to Mini was lost.')
  })

  it('a host that is not watched yet gets its full connection when it appears', async () => {
    const r = rig()
    r.watch.setFull('a')
    r.watch.sync([A], null)
    await flush()
    expect(r.children[0]!.written[0]).not.toHaveProperty('role')
  })
})

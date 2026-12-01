import { describe, expect, it, vi } from 'vitest'
import { forwarderFor } from '../src/main/remote/clientInstance'
import type { RemoteClient } from '../src/main/remote/client'
import { createInline, parseInlineTarget, sessionIdOf, windowGateFor, type Inline, type InlineState } from '../src/main/remote/inline'
import type { RemoteStatus } from '../src/shared/remote'

/** Slice 128a (decisions 1502, 1504, 1508): the calls of the session open inline are routed by its id. Fake clients, no ssh. */
const MINI = { id: 'h1', name: 'Mini', target: 'test@mini' }
const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0, ...over })
const onStudio = status({ state: 'attached', showsHost: true, hostId: 'h2', name: 'Studio' })

interface Rig {
  inline: Inline
  forward: ReturnType<typeof forwarderFor>
  watchInvoke: ReturnType<typeof vi.fn>
  setFull: ReturnType<typeof vi.fn>
  clientInvoke: ReturnType<typeof vi.fn>
  states: InlineState[]
  sent: Array<[string, unknown]>
  setStatus(s: RemoteStatus): void
  inlineVariant: ReturnType<typeof vi.fn>
}

function rig(initial: RemoteStatus = status()): Rig {
  let current = initial
  const watchInvoke = vi.fn(async (hostId: string, channel: string) => `${hostId}:${channel}`)
  const setFull = vi.fn()
  const clientInvoke = vi.fn(async () => 'shown')
  const states: InlineState[] = []
  const sent: Array<[string, unknown]> = []
  const client = { status: () => current, invoke: clientInvoke } as unknown as RemoteClient
  const inline = createInline({
    watch: { setFull, invoke: watchInvoke },
    hostName: (id) => (id === 'h1' ? 'Mini' : 'Studio'),
    emit: (s) => void states.push(s),
    send: (e, p) => void sent.push([e, p]),
    shownHostId: () => (current.showsHost ? current.hostId : null)
  })
  const inlineVariant = vi.fn(async (...args: unknown[]) => `variant ${String(args[0])}`)
  const forward = forwarderFor(client, {}, inline, { 'archive:saveExport': inlineVariant })
  return { inline, forward, watchInvoke, setFull, clientInvoke, states, sent, setStatus: (s) => void (current = s), inlineVariant }
}

describe('routing by session id (128a, P1)', () => {
  it('the call of the inline session goes to its Mac; another session follows the old rules (M-a)', async () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    await expect(r.forward('sessions:send', ['s1', 'hi'])).resolves.toBe('h1:sessions:send')
    expect(r.watchInvoke).toHaveBeenCalledWith('h1', 'sessions:send', ['s1', 'hi'])
    // the window shows This Mac: the other session is left to the local handler
    expect(r.forward('sessions:send', ['s2', 'hi'])).toBeUndefined()
    expect(r.watchInvoke).toHaveBeenCalledTimes(1)
  })

  it('while the window shows another Mac, another session still goes to the shown host', async () => {
    const r = rig(onStudio)
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    await expect(r.forward('sessions:send', ['s1'])).resolves.toBe('h1:sessions:send')
    await expect(r.forward('sessions:send', ['s2'])).resolves.toBe('shown')
    expect(r.clientInvoke).toHaveBeenCalledTimes(1)
    expect(r.watchInvoke).toHaveBeenCalledTimes(1)
  })

  it('a call whose first argument is not a string, or no argument, is never routed', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    expect(r.forward('sessions:list', [])).toBeUndefined()
    expect(r.forward('sessions:list', [{ id: 's1' }])).toBeUndefined()
    expect(r.watchInvoke).not.toHaveBeenCalled()
  })

  it('the class still counts: off rejects Not available on Mini., local stays here, a variant runs the inline variant', async () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    await expect(r.forward('files:open', ['s1', 'a.txt'])).rejects.toThrow('Not available on Mini.')
    await expect(r.forward('browser:navigate', ['s1'])).rejects.toThrow('Not available on Mini.')
    await expect(r.forward('accounts:login', ['s1'])).rejects.toThrow('Not available on Mini.')
    expect(r.forward('sessions:setViewed', ['s1'])).toBeUndefined()
    await expect(r.forward('archive:saveExport', ['s1'])).resolves.toBe('variant s1')
    await expect(r.forward('sessions:savePicture', ['s1'])).rejects.toThrow('Not available on Mini.')
    expect(r.watchInvoke).not.toHaveBeenCalled()
  })

  it('a routed call while the connection is not live rejects with what the watch says', async () => {
    const r = rig()
    r.watchInvoke.mockRejectedValueOnce(new Error('Not connected to Mini.'))
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    await expect(r.forward('sessions:send', ['s1'])).rejects.toThrow('Not connected to Mini.')
  })

  it('an unlisted channel with the inline id becomes a rejection, not a throw', async () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    await expect(r.forward('nope:x', ['s1'])).rejects.toThrow('No remote class for nope:x')
  })

  it('setInline(null) stops all routing and demotes', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.set(null)
    expect(r.setFull).toHaveBeenLastCalledWith(null)
    expect(r.inline.target()).toBeNull()
    expect(r.forward('sessions:send', ['s1'])).toBeUndefined()
    expect(r.watchInvoke).not.toHaveBeenCalled()
  })
})

describe('This Mac inline while attached (128a, P7, decision 1508)', () => {
  it('its calls stay local, also the ones of class off; another session still goes to the host', async () => {
    const r = rig(onStudio)
    r.inline.set({ hostId: null, sessionId: 'l1' })
    expect(r.forward('sessions:send', ['l1', 'hi'])).toBeUndefined()
    expect(r.forward('files:open', ['l1', 'a'])).toBeUndefined()
    expect(r.forward('browser:navigate', ['l1'])).toBeUndefined()
    await expect(r.forward('sessions:send', ['h-session', 'hi'])).resolves.toBe('shown')
    expect(r.clientInvoke).toHaveBeenCalledTimes(1)
    expect(r.watchInvoke).not.toHaveBeenCalled()
    expect(r.states).toEqual([{ state: 'open', hostId: null, name: 'This Mac', error: null }])
  })

  it('it needs no connection: no promotion', () => {
    const r = rig(onStudio)
    r.inline.set({ hostId: null, sessionId: 'l1' })
    expect(r.setFull).toHaveBeenCalledWith(null)
    expect(r.setFull).not.toHaveBeenCalledWith('h1')
  })

  it('the payload-aware gate passes the events of l1 while attached and drops other ids', () => {
    const r = rig(onStudio)
    r.inline.set({ hostId: null, sessionId: 'l1' })
    const gate = windowGateFor(() => true, () => r.inline)
    expect(gate('session:event', { sessionId: 'l1', event: { type: 'status' } })).toBe(true)
    // 128b rule 12: its summary reaches the window as remote:inline-summary (onLocalSummary), never through the gate as itself
    expect(gate('session:summary', { id: 'l1' })).toBe(false)
    expect(gate('session:event', { sessionId: 'l2', event: {} })).toBe(false)
    expect(gate('session:summary', { id: 'l2' })).toBe(false)
    expect(gate('session:event', undefined)).toBe(false)
    expect(gate('remote:status', {})).toBe(true)
    // not showing a host: everything passes; a target on another Mac gives no pass
    expect(windowGateFor(() => false, () => r.inline)('session:event', { sessionId: 'l2' })).toBe(true)
    r.inline.set({ hostId: 'h1', sessionId: 'l1' })
    expect(gate('session:event', { sessionId: 'l1' })).toBe(false)
    r.inline.set(null)
    expect(gate('session:event', { sessionId: 'l1' })).toBe(false)
    expect(windowGateFor(() => true, () => null)('session:event', { sessionId: 'l1' })).toBe(false)
  })

  it('while the window does not show a host, a This Mac target routes nothing', () => {
    const r = rig()
    r.inline.set({ hostId: null, sessionId: 'l1' })
    expect(r.forward('sessions:send', ['l1'])).toBeUndefined()
  })
})

describe('the registry (128a)', () => {
  it('a session of the side the window shows is never inline: nothing is stored', () => {
    const r = rig(status({ state: 'attached', showsHost: true, hostId: 'h1', name: 'Mini' }))
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    expect(r.inline.target()).toBeNull()
    expect(r.setFull).not.toHaveBeenCalled()
  })

  it('setting a host target tells reconnecting first, then promotes; the host says open', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    expect(r.states).toEqual([{ state: 'reconnecting', hostId: 'h1', name: 'Mini', error: null }])
    expect(r.setFull).toHaveBeenCalledWith('h1')
    r.inline.onFull(MINI, 'open', null)
    r.inline.onFull({ id: 'h2', name: 'Studio', target: 'x' }, 'failed', 'other host')
    expect(r.states.at(-1)).toEqual({ state: 'open', hostId: 'h1', name: 'Mini', error: null })
    expect(r.states).toHaveLength(2)
    // another session of the same host: still open, no flicker
    r.inline.set({ hostId: 'h1', sessionId: 's9' })
    expect(r.states.at(-1)).toEqual({ state: 'open', hostId: 'h1', name: 'Mini', error: null })
    expect(r.states).toHaveLength(3)
  })

  it('only the events of the inline session of that host reach the windows', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.onFullEvent(MINI, 'session:event', { sessionId: 's1', event: { type: 'status' } })
    r.inline.onFullEvent(MINI, 'session:event', { sessionId: 's2', event: { type: 'status' } })
    r.inline.onFullEvent(MINI, 'session:summary', { id: 's1' })
    r.inline.onFullEvent(MINI, 'session:summary', { id: 's2' })
    r.inline.onFullEvent(MINI, 'usage:changed', { accountId: 'a' })
    r.inline.onFullEvent({ id: 'h2', name: 'Studio', target: 'x' }, 'session:event', { sessionId: 's1', event: {} })
    expect(r.sent.map(([e, p]) => [e, e === 'remote:inline-summary' ? (p as { id: string }).id : sessionIdOf(e, p)])).toEqual([['session:event', 's1'], ['remote:inline-summary', 's1']])
  })

  it('prune ends a target whose host is gone, became the shown side, or whose This Mac window shows none', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.prune(['h1'], { showsHost: false, hostId: null })
    expect(r.inline.target()).not.toBeNull()
    r.inline.prune(['h1'], { showsHost: true, hostId: 'h1' })
    expect(r.inline.target()).toBeNull()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.prune([], { showsHost: false, hostId: null })
    expect(r.inline.target()).toBeNull()
    r.inline.set({ hostId: null, sessionId: 'l1' })
    r.inline.prune(['h1'], { showsHost: false, hostId: null })
    expect(r.inline.target()).toBeNull()
    r.inline.set({ hostId: null, sessionId: 'l1' })
    r.inline.prune(['h1'], { showsHost: true, hostId: 'h1' })
    expect(r.inline.target()).not.toBeNull()
  })

  it('parseInlineTarget accepts null and a well-formed target, and rejects the rest', () => {
    expect(parseInlineTarget(null)).toBeNull()
    expect(parseInlineTarget({ hostId: null, sessionId: 'l1', extra: 1 })).toEqual({ hostId: null, sessionId: 'l1' })
    expect(parseInlineTarget({ hostId: 'h1', sessionId: 's1' })).toEqual({ hostId: 'h1', sessionId: 's1' })
    for (const bad of [undefined, 'x', 5, {}, { hostId: 1, sessionId: 's' }, { hostId: 'h', sessionId: '' }, { hostId: 'h', sessionId: 4 }, { sessionId: 's' }]) {
      expect(() => parseInlineTarget(bad), String(JSON.stringify(bad))).toThrow('Unknown session.')
    }
  })
})

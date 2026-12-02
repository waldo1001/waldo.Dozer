import { describe, expect, it, vi } from 'vitest'
import { createInline, type InlineState, type InlineTarget } from '../src/main/remote/inline'
import { createStartDialog } from '../src/main/remote/startDialog'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteHostEntry } from '../src/shared/remote'
import { summary } from './overviewHelpers'

/** Slice 135a (P5, P9): the start dialog's hold on the one full connection, over fakes. */
const H1: RemoteHostEntry = { id: 'h1', name: 'MacMini1', target: 'test@mini1' }
const H2: RemoteHostEntry = { id: 'h2', name: 'MacMini2', target: 'test@mini2' }

function rig(target: InlineTarget | null = null, invoke: (hostId: string, channel: string, args: unknown[]) => Promise<unknown> = async () => summary({ id: 's1' })) {
  const setFull = vi.fn()
  const inlineInvoke = vi.fn(invoke)
  const suspend = vi.fn()
  const set = vi.fn()
  const dialog = createStartDialog({
    watch: { setFull, invoke: inlineInvoke },
    inline: { target: () => target, suspend },
    hostName: (id) => (id === 'h1' ? 'MacMini1' : id === 'h2' ? 'MacMini2' : 'the host'),
    links: { set },
    now: () => 'NOW'
  })
  return { dialog, setFull, invoke: inlineInvoke, suspend, set }
}

describe('startDialog', () => {
  it('D1: open takes the full connection and resolves when it is open', async () => {
    const r = rig()
    let done = false
    const p = r.dialog.open('h1').then(() => (done = true))
    expect(r.setFull).toHaveBeenCalledWith('h1')
    await Promise.resolve()
    expect(done).toBe(false)
    r.dialog.onFull(H1, 'open', null)
    await p
    expect(done).toBe(true)
  })

  it('D2: a failed full connection rejects open with its text', async () => {
    const r = rig()
    const p = r.dialog.open('h1')
    r.dialog.onFull(H1, 'failed', 'MacMini1 is not reachable.')
    await expect(p).rejects.toThrow('MacMini1 is not reachable.')
  })

  it('D3: an inline target on another host is suspended once; on the same host it is not', () => {
    const other = rig({ hostId: 'h2', sessionId: 's' })
    void other.dialog.open('h1').catch(() => undefined)
    expect(other.suspend).toHaveBeenCalledTimes(1)
    const same = rig({ hostId: 'h1', sessionId: 's' })
    void same.dialog.open('h1').catch(() => undefined)
    expect(same.suspend).not.toHaveBeenCalled()
  })

  it('D4: the inline session is on h1 and h1 was last seen open: open resolves without a new onFull', async () => {
    const r = rig({ hostId: 'h1', sessionId: 's' })
    r.dialog.onFull(H1, 'open', null)
    await expect(r.dialog.open('h1')).resolves.toBeUndefined()
  })

  it('D5: call to a host the dialog does not hold rejects', async () => {
    const r = rig()
    void r.dialog.open('h1').catch(() => undefined)
    await expect(r.dialog.call('h2', 'sessions:spaces', [])).rejects.toThrow('Not connected to MacMini2.')
    expect(r.invoke).not.toHaveBeenCalled()
  })

  it('D6: start invokes sessions:start and remembers the folder; a failure stores nothing', async () => {
    const ok = rig()
    const p = ok.dialog.open('h1')
    ok.dialog.onFull(H1, 'open', null)
    await p
    const got = await ok.dialog.start('h1', { spacePath: '/l/x', profileId: 'p', projectPath: '/r/x' })
    expect(ok.invoke).toHaveBeenCalledWith('h1', 'sessions:start', [{ profileId: 'p', projectPath: '/r/x' }])
    expect(ok.set).toHaveBeenCalledWith('/l/x', 'h1', '/r/x', 'NOW')
    expect((got as SessionSummary).id).toBe('s1')

    const bad = rig(null, async () => {
      throw new Error('boom')
    })
    const q = bad.dialog.open('h1')
    bad.dialog.onFull(H1, 'open', null)
    await q
    await expect(bad.dialog.start('h1', { spacePath: '/l/x', profileId: 'p', projectPath: '/r/x' })).rejects.toThrow('boom')
    expect(bad.set).not.toHaveBeenCalled()
  })

  it('D7: end gives the full connection back to the inline session Mac, or to none', () => {
    const onH2 = rig({ hostId: 'h2', sessionId: 's' })
    onH2.dialog.end()
    expect(onH2.setFull).toHaveBeenLastCalledWith('h2')
    const onThis = rig({ hostId: null, sessionId: 's' })
    onThis.dialog.end()
    expect(onThis.setFull).toHaveBeenLastCalledWith(null)
    const none = rig(null)
    none.dialog.end()
    expect(none.setFull).toHaveBeenLastCalledWith(null)
  })

  it('D8: a second open while the first waits rejects the first with Cancelled.', async () => {
    const r = rig()
    const first = r.dialog.open('h1')
    const second = r.dialog.open('h1')
    await expect(first).rejects.toThrow('Cancelled.')
    r.dialog.onFull(H1, 'open', null)
    await expect(second).resolves.toBeUndefined()
  })

  it('D10: a stale open of a demoted host does not resolve a later open', async () => {
    const r = rig({ hostId: 'h1', sessionId: 's' })
    r.dialog.onFull(H1, 'open', null)
    const toH2 = r.dialog.open('h2')
    const cancelled = expect(toH2).rejects.toThrow('Cancelled.')
    r.dialog.end() // the inline session is still on h1: the full connection goes back to it
    await cancelled
    let done = false
    const again = r.dialog.open('h1').then(() => (done = true))
    await Promise.resolve()
    await Promise.resolve()
    expect(done).toBe(false)
    r.dialog.onFull(H1, 'open', null)
    await again
    expect(done).toBe(true)
  })

  it('D9: inline.suspend emits reconnecting for a host target and nothing for This Mac', () => {
    const states: InlineState[] = []
    const inline = createInline({
      watch: { setFull: vi.fn(), invoke: vi.fn() },
      hostName: () => 'MacMini1',
      emit: (s) => states.push(s),
      send: vi.fn(),
      shownHostId: () => null
    })
    inline.set({ hostId: 'h1', sessionId: 's' })
    states.length = 0
    inline.suspend()
    expect(states).toEqual([{ state: 'reconnecting', hostId: 'h1', name: 'MacMini1', error: null }])
    inline.set({ hostId: null, sessionId: 's' })
    states.length = 0
    inline.suspend()
    expect(states).toEqual([])
  })
})

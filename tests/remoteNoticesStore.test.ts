import { describe, expect, it, vi } from 'vitest'
import { createRemoteNoticeStore } from '../src/main/sessionLinks/remoteNotices'
import { REMOTE_NOTICES_MAX, type RemoteNotice } from '../src/shared/remoteLinks'

/** Slice 258b (B4.6): the notices that wait for another computer. */
const notice = (id: string): RemoteNotice => ({ id, senderId: 's1', kind: 'turn', text: `text ${id}` })
const flush = (): Promise<void> => new Promise((r) => setImmediate(r))
const takeAll = async (_name: string, _method: unknown, payload: unknown): Promise<unknown> => ({ taken: (payload as { notices: RemoteNotice[] }).notices.map((n) => n.id) })

describe('the remote notice store', () => {
  it('push calls links:notices once, and what was taken is gone', async () => {
    const call = vi.fn(takeAll)
    const store = createRemoteNoticeStore({ call, log: vi.fn() })
    store.push('Laptop', notice('n1'))
    await flush()
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('Laptop', 'notices', { notices: [notice('n1')] })
    expect(store.waiting('laptop')).toBe(0)
    await store.flush('Laptop')
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('a rejected call keeps the notice and the next flush sends it', async () => {
    const call = vi.fn(takeAll).mockRejectedValueOnce(new Error('Laptop did not answer.'))
    const store = createRemoteNoticeStore({ call, log: vi.fn() })
    store.push('Laptop', notice('n1'))
    await flush()
    expect(store.waiting('Laptop')).toBe(1)
    await store.flush('Laptop')
    expect(call).toHaveBeenLastCalledWith('Laptop', 'notices', { notices: [notice('n1')] })
    expect(store.waiting('Laptop')).toBe(0)
  })

  it('an answer without taken keeps everything', async () => {
    const store = createRemoteNoticeStore({ call: async () => ({ text: 'Not available yet.', isError: true }), log: vi.fn() })
    store.push('Laptop', notice('n1'))
    await flush()
    expect(store.waiting('Laptop')).toBe(1)
  })

  it('201 pushes with a failing call leave 200, the oldest dropped, and one warn line', async () => {
    const sent: RemoteNotice[][] = []
    let fail = true
    const log = vi.fn()
    const store = createRemoteNoticeStore({
      call: async (name, method, payload) => {
        if (fail) throw new Error('away')
        sent.push((payload as { notices: RemoteNotice[] }).notices)
        return takeAll(name, method, payload)
      },
      log
    })
    for (let i = 0; i <= REMOTE_NOTICES_MAX; i++) store.push('Laptop', notice(`n${i}`))
    await flush()
    await flush()
    expect(store.waiting('Laptop')).toBe(200)
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('warn', 'remote', 'a notice for another computer was dropped', { peer: 'Laptop' })
    fail = false
    await store.flush('Laptop')
    expect(sent.at(-1)![0]!.id).toBe('n1')
    expect(sent.at(-1)).toHaveLength(200)
  })

  it('a flush asked for while the call of one still runs, and that call then fails, runs once more when it ends', async () => {
    let reject!: (e: Error) => void
    const call = vi.fn(takeAll).mockImplementationOnce(() => new Promise((_done, fail) => (reject = fail)))
    const store = createRemoteNoticeStore({ call, log: vi.fn() })
    store.push('Laptop', notice('n1'))
    await flush()
    void store.flush('Laptop')
    void store.flush('Laptop')
    expect(call).toHaveBeenCalledTimes(1)
    reject(new Error('The connection to Laptop was lost.'))
    await flush()
    await flush()
    expect(call).toHaveBeenCalledTimes(2)
    expect(call).toHaveBeenLastCalledWith('Laptop', 'notices', { notices: [notice('n1')] })
    expect(store.waiting('Laptop')).toBe(0)
  })

  describe('after a switch of the connection (decision 2819)', () => {
    /** Each call waits until the test answers it. */
    function held() {
      const calls: Array<{ ids: string[]; take(): void; fail(): void }> = []
      const call = vi.fn(
        (_name: string, _method: unknown, payload: unknown) =>
          new Promise<unknown>((done, fail) => {
            const ids = (payload as { notices: RemoteNotice[] }).notices.map((n) => n.id)
            calls.push({ ids, take: () => done({ taken: ids }), fail: () => fail(new Error('Laptop did not answer.')) })
          })
      )
      return { calls, store: createRemoteNoticeStore({ call, log: vi.fn() }) }
    }

    it('a call that hangs on the old connection does not delay the notices', async () => {
      const { calls, store } = held()
      store.push('Laptop', notice('n1'))
      store.push('Laptop', notice('n2'))
      void store.flush('Laptop', true)
      expect(calls.map((c) => c.ids)).toEqual([['n1'], ['n1', 'n2']])
      calls[1]!.take()
      await flush()
      expect(store.waiting('Laptop')).toBe(0)
      calls[0]!.fail()
      await flush()
      expect(calls).toHaveLength(2)
      expect(store.waiting('Laptop')).toBe(0)
    })

    it('a late failure of the old call starts nothing, also with a flush remembered for it', async () => {
      const { calls, store } = held()
      store.push('Laptop', notice('n1'))
      store.push('Laptop', notice('n2')) // remembered for the old call
      void store.flush('Laptop', true)
      calls[1]!.fail()
      await flush()
      calls[0]!.fail()
      await flush()
      expect(calls).toHaveLength(2)
      expect(store.waiting('Laptop')).toBe(2)
      void store.flush('Laptop')
      expect(calls[2]!.ids).toEqual(['n1', 'n2'])
    })

    it('a late answer of the old call removes only what it took, and the new call stays the running one', async () => {
      const { calls, store } = held()
      store.push('Laptop', notice('n1'))
      void store.flush('Laptop', true)
      store.push('Laptop', notice('n2')) // the running call is now the new one: remembered for it
      calls[0]!.take()
      await flush()
      expect(store.waiting('Laptop')).toBe(1)
      void store.flush('Laptop')
      expect(calls).toHaveLength(2)
      calls[1]!.take()
      await flush()
      expect(calls.map((c) => c.ids)).toEqual([['n1'], ['n1'], ['n2']])
      calls[2]!.take()
      await flush()
      expect(store.waiting('Laptop')).toBe(0)
      expect(calls).toHaveLength(3)
    })
  })
})

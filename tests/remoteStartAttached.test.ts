import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, helloFrom, MINI, setup } from './remoteFakeChild'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('remote client, start attached (122f, B6.3)', () => {
  it('started with initialHost: reconnecting, showsHost, one spawn without a timer, and no switch', () => {
    const s = setup({ initialHost: MINI })
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true, hostId: 'h1', name: 'Mini' })
    expect(s.spawn).toHaveBeenCalledTimes(1)
    expect(s.onSwitch).not.toHaveBeenCalled()
    expect(s.saved).toEqual([])
  })

  it('hello then attaches; the window loaded before it did, so it reloads once (loadedAttached false)', async () => {
    const s = setup({ initialHost: MINI, loadedAttached: () => false })
    await flush()
    await s.children[0]!.reply(helloFrom())
    expect(s.client.status()).toMatchObject({ state: 'attached', showsHost: true })
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
  })

  it('a first try that fails keeps reconnecting; the second try follows after 1 s', async () => {
    const s = setup({ initialHost: MINI })
    s.children[0]!.exit(255)
    expect(s.client.status().state).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(s.spawn).toHaveBeenCalledTimes(2)
  })

  it('a refused first try ends it: failed, back on this Mac', async () => {
    const s = setup({ initialHost: MINI })
    await flush()
    await s.children[0]!.reply({ t: 'refused', reason: 'too many clients', appVersion: '0.1.0' })
    expect(s.client.status()).toMatchObject({ state: 'failed', showsHost: false, error: 'Mini already has 4 computers attached.' })
    expect(s.saved).toEqual([null])
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
  })
})

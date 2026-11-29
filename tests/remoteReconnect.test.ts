import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryDelay } from '../src/main/remote/reconnect'
import { attached, flush, helloFrom, MINI, setup } from './remoteFakeChild'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('retryDelay (122f, B6.2)', () => {
  it('is 1, 2, 5, 10, 30 s, then 30 s without end', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(retryDelay)).toEqual([1000, 2000, 5000, 10000, 30000, 30000, 30000])
  })
})

describe('remote client, lost connection (122f, B6.1, B6.2)', () => {
  it('the child exits: reconnecting, still showsHost, no switch; spawns follow after 1, 2 and 5 s', async () => {
    const s = setup()
    const c = await attached(s)
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
    const call = s.client.invoke('sessions:list', [])
    await flush()
    c.exit(255)
    await expect(call).rejects.toThrow('The connection to Mini was lost.')
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true, hostId: 'h1', name: 'Mini' })
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
    expect(s.saved).toEqual(['h1'])
    // New forwarded calls are refused while reconnecting.
    await expect(s.client.invoke('sessions:list', [])).rejects.toThrow('Not connected to Mini.')

    expect(s.spawn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(s.spawn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000) // 1.5 s after the loss
    expect(s.spawn).toHaveBeenCalledTimes(2)
    s.children[1]!.exit(255)
    await vi.advanceTimersByTimeAsync(1_000) // 1 s after the failed try: the next is due after 2 s
    expect(s.spawn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(s.spawn).toHaveBeenCalledTimes(3)
    s.children[2]!.exit(255)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(s.spawn).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(s.spawn).toHaveBeenCalledTimes(4)
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true })
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
  })

  it('a bye of the host, a bad frame and 45 s of silence all start the retries', async () => {
    const a = setup()
    const ca = await attached(a)
    await ca.reply({ t: 'bye', reason: 'host quit' })
    expect(a.client.status().state).toBe('reconnecting')
    expect(ca.kills).toContain('SIGTERM')

    const silent = setup()
    await attached(silent)
    await vi.advanceTimersByTimeAsync(70_000)
    expect(silent.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true })
    expect(silent.spawn.mock.calls.length).toBeGreaterThan(1)
  })

  it('a try that gets hello makes the client attached again and resets the delays', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(s.spawn).toHaveBeenCalledTimes(2)
    await s.children[1]!.reply(helloFrom())
    expect(s.client.status()).toMatchObject({ state: 'attached', showsHost: true })
    // Lost again: the first retry is after 1 s again.
    s.children[1]!.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(s.spawn).toHaveBeenCalledTimes(3)
  })

  it('while waiting 30 s, retryNow spawns at once; detach stops every further spawn', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    // Fail four tries so the next wait is 30 s.
    for (const wait of [1_500, 2_500, 5_500, 10_500]) {
      await vi.advanceTimersByTimeAsync(wait)
      s.children[s.children.length - 1]!.exit(255)
    }
    expect(s.spawn).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.spawn).toHaveBeenCalledTimes(5)
    s.client.retryNow()
    await flush()
    expect(s.spawn).toHaveBeenCalledTimes(6)
    s.children[5]!.exit(255)
    await s.client.detach()
    expect(s.client.status()).toMatchObject({ state: 'detached', showsHost: false })
    expect(s.saved[s.saved.length - 1]).toBeNull()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.spawn).toHaveBeenCalledTimes(6)
  })

  it('retryNow does nothing while attached or detached', async () => {
    const s = setup()
    s.client.retryNow()
    expect(s.spawn).not.toHaveBeenCalled()
    await attached(s)
    s.client.retryNow()
    expect(s.spawn).toHaveBeenCalledTimes(1)
  })

  it('a retry answered refused, versions differ ends the retries: failed, showsHost false, the id cleared', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    await s.children[1]!.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    expect(s.client.status()).toMatchObject({
      state: 'failed',
      showsHost: false,
      hostId: null,
      error: 'This Mac runs Claunes 0.1.0, Mini runs 0.2.0. Update both to the same version.'
    })
    expect(s.saved[s.saved.length - 1]).toBeNull()
    expect(s.onSwitch).toHaveBeenCalledTimes(2) // the window goes back to this Mac
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.spawn).toHaveBeenCalledTimes(2)
  })

  it('stop ends the retries without changing the state or the stored id', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    await s.client.stop()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.spawn).toHaveBeenCalledTimes(1)
    expect(s.client.status().state).toBe('reconnecting')
    expect(s.saved).toEqual(['h1'])
  })

  it('a try that never answers fails after 15 s and the retries go on', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(s.spawn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(20_000) // the try times out at 15 s of its own, the next is due 2 s later
    expect(s.spawn).toHaveBeenCalledTimes(3)
    expect(s.client.status().state).toBe('reconnecting')
  })

  it('attach of the same host while reconnecting is retry now: a try at once, state stays reconnecting, the stored id stays, no switch (FIX 1)', async () => {
    const s = setup({ loadedAttached: () => true })
    const c = await attached(s)
    c.exit(255)
    for (const wait of [1_500, 2_500, 5_500, 10_500]) {
      await vi.advanceTimersByTimeAsync(wait)
      s.children[s.children.length - 1]!.exit(255)
    }
    expect(s.spawn).toHaveBeenCalledTimes(5) // now waiting 30 s
    s.statuses.length = 0
    const status = await s.client.attach(MINI)
    expect(status).toMatchObject({ state: 'reconnecting', showsHost: true, hostId: 'h1' })
    expect(s.spawn).toHaveBeenCalledTimes(6)
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true })
    expect(s.saved).toEqual(['h1'])
    expect(s.statuses.some((x) => x.state === 'connecting')).toBe(false)
    // The try that gets hello catches up in place.
    await s.children[5]!.reply(helloFrom())
    await flush()
    const call = s.children[5]!.written.find((f) => f.t === 'invoke')
    expect(call).toMatchObject({ channel: 'sessions:list' })
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
  })

  it('attach of the same host while a try is in flight changes nothing; of another host it still replaces the retries', async () => {
    const s = setup()
    const c = await attached(s)
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(s.spawn).toHaveBeenCalledTimes(2)
    await s.client.attach(MINI)
    expect(s.spawn).toHaveBeenCalledTimes(2)
    expect(s.client.status().state).toBe('reconnecting')
    const other = { id: 'h2', name: 'Studio', target: 'test@studio' }
    const pending = s.client.attach(other)
    expect(s.client.status().state).toBe('connecting')
    expect(s.spawn).toHaveBeenCalledTimes(3)
    await s.client.detach()
    await pending
  })
})

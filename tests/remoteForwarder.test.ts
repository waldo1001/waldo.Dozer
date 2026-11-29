import { describe, expect, it, vi } from 'vitest'
import { forwarderFor } from '../src/main/remote/clientInstance'
import type { RemoteClient } from '../src/main/remote/client'
import { createApiRouter } from '../src/main/ipc/router'
import type { RemoteStatus } from '../src/shared/remote'

const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'attached', showsHost: true, hostId: 'h1', name: 'Mini', error: null, detail: null, localWaiting: 0, ...over })

function stub(s: RemoteStatus | (() => RemoteStatus)): { client: RemoteClient; invoke: ReturnType<typeof vi.fn> } {
  const invoke = vi.fn(async () => 'far')
  const client = { status: typeof s === 'function' ? s : () => s, invoke } as unknown as RemoteClient
  return { client, invoke }
}

describe('forwarder (122d, B3.8)', () => {
  it('not showing a host: every call is left to the local handler', () => {
    const { client, invoke } = stub(status({ state: 'detached', showsHost: false, hostId: null, name: null }))
    const f = forwarderFor(client)
    expect(f('sessions:list', [])).toBeUndefined()
    expect(f('files:open', [])).toBeUndefined()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('connecting and failed show this Mac: calls stay local', () => {
    for (const state of ['connecting', 'failed'] as const) {
      const { client } = stub(status({ state, showsHost: false }))
      expect(forwarderFor(client)('sessions:list', [])).toBeUndefined()
    }
  })

  it('showing a host: local class stays local, off rejects, forwarded goes to invoke', async () => {
    const { client, invoke } = stub(status())
    const f = forwarderFor(client)
    expect(f('settings:get', [])).toBeUndefined()
    expect(f('remote:status', [])).toBeUndefined()
    await expect(f('files:open', [])).rejects.toThrow('Not available on Mini.')
    await expect(f('browser:navigate', [])).rejects.toThrow('Not available on Mini.')
    await expect(f('sessions:list', [1])).resolves.toBe('far')
    expect(invoke).toHaveBeenCalledWith('sessions:list', [1])
  })

  it('a variant without a handler rejects; with one it runs that handler', async () => {
    const { client, invoke } = stub(status())
    await expect(forwarderFor(client)('archive:saveExport', ['s'])).rejects.toThrow('Not available on Mini.')
    const handler = vi.fn(async (...args: unknown[]) => `variant ${String(args[0])}`)
    await expect(forwarderFor(client, { 'archive:saveExport': handler })('archive:saveExport', ['s'])).resolves.toBe('variant s')
    expect(handler).toHaveBeenCalledWith('s')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('showing a host but not attached rejects Not connected', async () => {
    const { client, invoke } = stub(status({ state: 'reconnecting' }))
    await expect(forwarderFor(client)('sessions:list', [])).rejects.toThrow('Not connected to Mini.')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('a synchronous throw (an unlisted channel, a broken client) becomes a rejection, also through the router', async () => {
    const { client } = stub(status())
    const f = forwarderFor(client)
    const taken = f('nope:x', [])
    expect(taken).toBeInstanceOf(Promise)
    await expect(taken).rejects.toThrow('No remote class for nope:x')

    const broken = stub(() => {
      throw new Error('status broke')
    })
    const router = createApiRouter()
    router.register('sessions:list', () => ['local'])
    router.setForwarder(forwarderFor(broken.client))
    let call: Promise<unknown> | undefined
    expect(() => {
      call = router.fromWindow('sessions:list', [])
    }).not.toThrow()
    await expect(call).rejects.toThrow('status broke')
  })

  it('through the router: local while detached, the host while attached', async () => {
    let s = status({ state: 'detached', showsHost: false, hostId: null, name: null })
    const { client } = stub(() => s)
    const router = createApiRouter()
    router.register('sessions:list', () => ['local'])
    router.setForwarder(forwarderFor(client))
    await expect(router.fromWindow('sessions:list', [])).resolves.toEqual(['local'])
    s = status()
    await expect(router.fromWindow('sessions:list', [])).resolves.toBe('far')
    await expect(router.dispatch('sessions:list', [])).resolves.toEqual(['local'])
  })
})

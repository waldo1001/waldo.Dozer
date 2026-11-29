import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApiRouter } from '../src/main/ipc/router'

describe('api router (122b, B1.1-B1.2)', () => {
  it('dispatch runs the registered handler', async () => {
    const router = createApiRouter()
    router.register('profiles:list', () => [1])
    expect(router.has('profiles:list')).toBe(true)
    await expect(router.dispatch('profiles:list', [])).resolves.toEqual([1])
  })

  it('passes the arguments to the handler and awaits an async handler', async () => {
    const router = createApiRouter()
    router.register('profiles:get', async (id, more) => `${String(id)}/${String(more)}`)
    await expect(router.dispatch('profiles:get', ['a', 'b'])).resolves.toBe('a/b')
  })

  it('rejects a channel outside the API and a channel without handler', async () => {
    const router = createApiRouter()
    await expect(router.dispatch('evil', [])).rejects.toThrow('Not an API channel: evil')
    await expect(router.dispatch('profiles:nope', [])).rejects.toThrow('No handler for profiles:nope')
    expect(router.has('profiles:nope')).toBe(false)
  })

  it('a handler that throws synchronously becomes a rejection', async () => {
    const router = createApiRouter()
    router.register('profiles:list', () => {
      throw new Error('boom')
    })
    await expect(router.dispatch('profiles:list', [])).rejects.toThrow('boom')
  })

  it('registering a channel twice throws', () => {
    const router = createApiRouter()
    router.register('profiles:list', () => [1])
    expect(() => router.register('profiles:list', () => [2])).toThrow('Handler registered twice: profiles:list')
  })

  it('fromWindow takes the forwarder when it answers and dispatch otherwise; setForwarder(null) goes back to local', async () => {
    const router = createApiRouter()
    router.register('sessions:list', () => 'local-sessions')
    router.register('profiles:list', () => 'local-profiles')
    router.setForwarder((channel) => (channel === 'sessions:list' ? Promise.resolve('far') : undefined))
    await expect(router.fromWindow('sessions:list', [])).resolves.toBe('far')
    await expect(router.fromWindow('profiles:list', [])).resolves.toBe('local-profiles')
    await expect(router.dispatch('sessions:list', [])).resolves.toBe('local-sessions')
    router.setForwarder(null)
    await expect(router.fromWindow('sessions:list', [])).resolves.toBe('local-sessions')
    await expect(router.fromWindow('profiles:list', [])).resolves.toBe('local-profiles')
  })

  it('the forwarder gets the channel and the arguments', async () => {
    const router = createApiRouter()
    const seen: unknown[] = []
    router.setForwarder((channel, args) => {
      seen.push(channel, args)
      return Promise.resolve(null)
    })
    await router.fromWindow('sessions:send', ['id', 'text'])
    expect(seen).toEqual(['sessions:send', ['id', 'text']])
  })

  it('panel.ts, browser.ts and files.ts register through registerMethod and never touch ipcMain', () => {
    for (const file of ['panel.ts', 'browser.ts', 'files.ts']) {
      const text = readFileSync(join(__dirname, '..', 'src', 'main', 'ipc', file), 'utf8')
      expect(text, file).not.toContain('ipcMain')
      expect(text, file).toContain('registerMethod(')
    }
  })
})

import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createApiRouter } from '../src/main/ipc/router'
import { createRemoteClient, type RemoteClient, type SshChild } from '../src/main/remote/client'
import { createRemoteHost, type RemoteHost } from '../src/main/remote/host'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'
import type { RemoteHostEntry } from '../src/shared/remote'
import { createHarness } from './fakes/sessionsHarness'

// Remote access is Mac-only (slice 122 P23): the host socket needs POSIX modes 0700/0600. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

const folders: string[] = []
const hosts: RemoteHost[] = []
const clients: RemoteClient[] = []
afterEach(async () => {
  for (const c of clients.splice(0)) await c.stop()
  for (const h of hosts.splice(0)) await h.stop()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

/** A net socket to the host's socket, shaped like the ssh child (what `ssh ... nc -U` is). */
function socketChild(path: string): SshChild {
  const socket = net.connect(path)
  socket.on('error', () => undefined)
  return {
    stdin: socket,
    stdout: socket,
    stderr: new PassThrough(),
    kill: () => void socket.destroy(),
    on: (event, listener) => {
      if (event === 'exit') socket.on('close', () => listener(0))
      else socket.on('error', listener)
    }
  }
}

const MINI: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }

describe.skipIf(macOnly)('client against a real host (122d)', () => {
  it('invoke runs the host router; a host event arrives at onEvent; a refused class never runs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-rt-'))
    folders.push(dir)
    const socketPath = join(dir, 'host.sock')
    const h = createHarness()
    const started = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const router = createApiRouter()
    router.register('sessions:list', () => h.manager.list())
    router.register('updates:restart', () => 'restarted')
    const host = createRemoteHost({
      socketPath,
      appVersion: '0.1.0',
      name: 'Mini',
      testCopy: false,
      dispatch: (channel, args) => router.dispatch(channel, args),
      classOf,
      eventClassOf,
      onClients: () => undefined,
      now: () => Date.now()
    })
    hosts.push(host)
    await host.start()

    const events: Array<[string, unknown]> = []
    const client = createRemoteClient({
      spawn: () => socketChild(socketPath),
      appVersion: '0.1.0',
      name: 'laptop',
      testCopy: false,
      onEvent: (e, p) => void events.push([e, p]),
      onStatus: () => undefined,
      onSwitch: () => undefined,
      saveAttached: () => undefined,
      localWaiting: () => 0,
      setTimer: (fn, ms) => {
        const t = setTimeout(fn, ms)
        return () => clearTimeout(t)
      },
      now: () => Date.now()
    })
    clients.push(client)

    const status = await client.attach(MINI)
    expect(status.state).toBe('attached')
    expect(host.clients()).toBe(1)

    const list = (await client.invoke('sessions:list', [])) as unknown[]
    expect(list).toEqual(JSON.parse(JSON.stringify(h.manager.list())))
    expect(list).toHaveLength(1)

    await expect(client.invoke('updates:restart', [])).rejects.toThrow('Not available from another computer.')

    const summary = h.manager.list()[0]!
    host.send('session:summary', summary)
    host.send('settings:changed', {})
    await new Promise((r) => setTimeout(r, 100))
    expect(events).toEqual([['session:summary', JSON.parse(JSON.stringify(summary))]])
    expect(started.id).toBe(summary.id)

    await client.detach()
    await new Promise((r) => setTimeout(r, 100))
    expect(host.clients()).toBe(0)
  })

  it('a host on another version refuses and the client reports both versions', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-rt-'))
    folders.push(dir)
    const socketPath = join(dir, 'host.sock')
    const host = createRemoteHost({ socketPath, appVersion: '0.2.0', name: 'Mini', testCopy: false, dispatch: async () => null, classOf, eventClassOf, onClients: () => undefined, now: () => Date.now() })
    hosts.push(host)
    await host.start()
    const client = createRemoteClient({
      spawn: () => socketChild(socketPath),
      appVersion: '0.1.0',
      name: 'laptop',
      testCopy: false,
      onEvent: () => undefined,
      onStatus: () => undefined,
      onSwitch: () => undefined,
      saveAttached: () => undefined,
      localWaiting: () => 0,
      setTimer: (fn, ms) => {
        const t = setTimeout(fn, ms)
        return () => clearTimeout(t)
      },
      now: () => Date.now()
    })
    clients.push(client)
    expect((await client.attach(MINI)).error).toBe('This Mac runs Claunes 0.1.0, Mini runs 0.2.0. Update both to the same version.')
  })
})

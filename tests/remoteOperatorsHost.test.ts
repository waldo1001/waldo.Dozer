import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createApiRouter } from '../src/main/ipc/router'
import { createRemoteClient, type RemoteClient, type SshChild } from '../src/main/remote/client'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { createRemoteHost, WATCH_CHANNELS, type RemoteHost } from '../src/main/remote/host'
import { REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry } from '../src/shared/remote'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

// The host socket needs POSIX modes 0700/0600 and a unix socket: Mac-only (slice 122 P23), skipped on Windows.
const macOnly = process.platform === 'win32'

const folders: string[] = []
const hosts: RemoteHost[] = []
const sockets: net.Socket[] = []
const clients: RemoteClient[] = []
afterEach(async () => {
  for (const c of clients.splice(0)) await c.stop()
  for (const s of sockets.splice(0)) s.destroy()
  for (const h of hosts.splice(0)) await h.stop()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const OPERATORS = [{ id: 'o1', name: 'Mini-Op', removedAt: null }]
const created: unknown[] = []

async function startHost(): Promise<{ host: RemoteHost; path: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'dozer-ro-'))
  folders.push(dir)
  const path = join(dir, 'host.sock')
  const router = createApiRouter()
  router.register('operators:list', () => OPERATORS)
  router.register('operators:create', (input) => void created.push(input))
  const host = createRemoteHost({
    socketPath: path,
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
  return { host, path }
}

interface Peer {
  frames: RemoteFrame[]
  send(frame: RemoteFrame): void
  next(match: (f: RemoteFrame) => boolean, ms?: number): Promise<RemoteFrame>
}

async function connect(path: string, role?: 'watch'): Promise<Peer> {
  const socket = net.connect(path)
  socket.on('error', () => undefined)
  sockets.push(socket)
  const frames: RemoteFrame[] = []
  const waiters: Array<() => void> = []
  const decoder = createFrameDecoder(
    (f) => {
      frames.push(f)
      for (const w of waiters.splice(0)) w()
    },
    () => undefined
  )
  socket.on('data', (c) => decoder.push(c))
  const peer: Peer = {
    frames,
    send: (f) => void socket.write(encodeFrame(f)),
    next: (match, ms = 2000) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no frame')), ms)
        const check = (): void => {
          const hit = frames.find(match)
          if (hit) {
            clearTimeout(timer)
            resolve(hit)
          } else waiters.push(check)
        }
        check()
      })
  }
  peer.send({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.1.0', name: 'laptop', testCopy: false, ...(role ? { role } : {}) } as RemoteFrame)
  await peer.next((f) => f.t === 'hello' || f.t === 'refused')
  return peer
}

let nextId = 1
async function invoke(peer: Peer, channel: string, args: unknown[] = []): Promise<Extract<RemoteFrame, { t: 'result' }>> {
  const id = nextId++
  peer.send({ t: 'invoke', id, channel, args })
  return (await peer.next((f) => f.t === 'result' && f.id === id)) as Extract<RemoteFrame, { t: 'result' }>
}

const eventsOf = (p: Peer): string[] => p.frames.filter((f) => f.t === 'event').map((f) => (f as { event: string }).event)
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 100))

describe('the watch role of the host and the operators (215a, B3.1)', () => {
  it('WATCH_CHANNELS is sessions:listOpen and operators:list', () => {
    expect([...WATCH_CHANNELS]).toEqual(['sessions:listOpen', 'operators:list'])
  })
})

describe.skipIf(macOnly)('a host with operators (215a)', () => {
  it('a watch client operators:list is answered with the list of the host', async () => {
    const { path } = await startHost()
    const peer = await connect(path, 'watch')
    expect(await invoke(peer, 'operators:list')).toMatchObject({ ok: true, value: OPERATORS })
  })

  it('a watch client operators:create is refused with Not available to a watch connection.', async () => {
    const { path } = await startHost()
    const peer = await connect(path, 'watch')
    const before = created.length
    expect(await invoke(peer, 'operators:create', [{ name: 'X' }])).toMatchObject({ ok: false, error: 'Not available to a watch connection.' })
    expect(created.length).toBe(before)
  })

  it('a full client operators:create runs on the host', async () => {
    const { path } = await startHost()
    const peer = await connect(path)
    const before = created.length
    expect(await invoke(peer, 'operators:create', [{ name: 'X' }])).toMatchObject({ ok: true })
    expect(created.length).toBe(before + 1)
  })

  it('operators:changed reaches a watch client and a full client; operators:memory-changed only the full client', async () => {
    const { host, path } = await startHost()
    const watch = await connect(path, 'watch')
    const full = await connect(path)
    host.send('operators:changed', OPERATORS)
    host.send('operators:memory-changed', { operatorId: 'o1' })
    await settle()
    expect(eventsOf(watch)).toEqual(['operators:changed'])
    expect(eventsOf(full)).toEqual(['operators:changed', 'operators:memory-changed'])
  })

  it('a client attached to a host with one operator gets it from invoke(operators:list)', async () => {
    const { path } = await startHost()
    const child: SshChild = (() => {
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
    })()
    const client = createRemoteClient({
      spawn: () => child,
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
    const mini: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }
    expect((await client.attach(mini)).state).toBe('attached')
    expect(await client.invoke('operators:list', [])).toEqual(OPERATORS)
  })
})

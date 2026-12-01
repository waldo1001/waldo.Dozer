import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' }, ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/appSettings/instance', () => ({ appSettings: () => ({ remoteHost: false }) }))
import { hostClientCount, startRemoteHost, stopRemoteHost } from '../src/main/remote/hostInstance'
import { createRemoteHost, type RemoteHost } from '../src/main/remote/host'
import { openSessions } from '../src/main/remote/openList'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { MAX_REMOTE_CLIENTS, MAX_WATCH_CLIENTS, REMOTE_PROTOCOL, type RemoteFrame } from '../src/shared/remote'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'
import { summary } from './overviewHelpers'

// The host socket needs POSIX modes 0700/0600 and a unix socket: Mac-only (slice 122 P23), skipped on Windows.
const macOnly = process.platform === 'win32'

const folders: string[] = []
const hosts: RemoteHost[] = []
const sockets: net.Socket[] = []
afterEach(async () => {
  for (const s of sockets.splice(0)) s.destroy()
  for (const h of hosts.splice(0)) await h.stop()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const CLAUNES = ['c1', 'c2', 'c3'].map((id) => summary({ id, status: 'idle' }))
const IMPORTED = ['i1', 'i2', 'i3', 'i4', 'i5'].map((id) => summary({ id, origin: 'import', status: 'done' }))

async function startHost(): Promise<RemoteHost> {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-wh-'))
  folders.push(dir)
  const host = createRemoteHost({
    socketPath: join(dir, 'host.sock'),
    appVersion: '0.1.0',
    name: 'Mini',
    testCopy: false,
    dispatch: async (channel) => {
      if (channel === 'sessions:list') return [...CLAUNES, ...IMPORTED]
      if (channel === 'sessions:listOpen') return openSessions([...CLAUNES, ...IMPORTED])
      if (channel === 'sessions:start') return 'started'
      throw new Error(`no ${channel}`)
    },
    classOf,
    eventClassOf,
    onClients: () => undefined,
    now: () => Date.now()
  })
  hosts.push(host)
  await host.start()
  ;(host as RemoteHost & { path: string }).path = join(dir, 'host.sock')
  return host
}
const pathOf = (host: RemoteHost): string => (host as RemoteHost & { path: string }).path

interface Peer {
  socket: net.Socket
  frames: RemoteFrame[]
  send(frame: RemoteFrame): void
  next(match: (f: RemoteFrame) => boolean, ms?: number): Promise<RemoteFrame>
}

/** A raw socket speaking the frames by hand. `hello` resolves with the host's answer (hello or refused). */
async function connect(host: RemoteHost, role?: 'watch'): Promise<{ peer: Peer; answer: RemoteFrame }> {
  const socket = net.connect(pathOf(host))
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
    socket,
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
  const hello = { t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.1.0', name: 'laptop', testCopy: false, ...(role ? { role } : {}) } as RemoteFrame
  peer.send(hello)
  const answer = await peer.next((f) => f.t === 'hello' || f.t === 'refused')
  return { peer, answer }
}

let nextId = 1
async function invoke(peer: Peer, channel: string, args: unknown[] = []): Promise<Extract<RemoteFrame, { t: 'result' }>> {
  const id = nextId++
  peer.send({ t: 'invoke', id, channel, args })
  return (await peer.next((f) => f.t === 'result' && f.id === id)) as Extract<RemoteFrame, { t: 'result' }>
}

describe.skipIf(macOnly)('the host serves small lists and a watch role (127a)', () => {
  it('an attached client sessions:list returns only the Claunes sessions of 3 Claunes and 5 imported', async () => {
    const host = await startHost()
    const { peer } = await connect(host)
    const result = await invoke(peer, 'sessions:list')
    expect(result.ok).toBe(true)
    const list = (result as { value: Array<{ id: string; origin: string }> }).value
    expect(list.map((s) => s.id)).toEqual(['c1', 'c2', 'c3'])
    expect(list.every((s) => s.origin === 'claunes')).toBe(true)
  })

  it('a watch client may call sessions:listOpen and ping; sessions:start is refused', async () => {
    const host = await startHost()
    const { peer, answer } = await connect(host, 'watch')
    expect(answer.t).toBe('hello')
    const open = await invoke(peer, 'sessions:listOpen')
    expect(open).toMatchObject({ ok: true, value: { more: 0 } })
    expect((open as { value: { sessions: unknown[] } }).value.sessions).toHaveLength(3)
    const refused = await invoke(peer, 'sessions:start', [{}])
    expect(refused).toMatchObject({ ok: false, error: 'Not available to a watch connection.' })
    const list = await invoke(peer, 'sessions:list')
    expect(list).toMatchObject({ ok: false, error: 'Not available to a watch connection.' })
    peer.send({ t: 'ping' })
    await peer.next((f) => f.t === 'ping')
  })

  it('a watch client gets session:summary of a Claunes session, not of an imported one, and no other event', async () => {
    const host = await startHost()
    const { peer } = await connect(host, 'watch')
    host.send('settings:changed', {})
    host.send('session:event', { sessionId: 'c1' })
    host.send('session:summary', IMPORTED[0])
    host.send('session:summary', CLAUNES[0])
    await peer.next((f) => f.t === 'event')
    await new Promise((r) => setTimeout(r, 100))
    const events = peer.frames.filter((f) => f.t === 'event')
    expect(events).toEqual([{ t: 'event', event: 'session:summary', payload: JSON.parse(JSON.stringify(CLAUNES[0])) }])
  })

  it('an attached client still gets every forwarded event', async () => {
    const host = await startHost()
    const { peer } = await connect(host)
    host.send('session:summary', IMPORTED[0])
    host.send('session:event', { sessionId: 'c1' })
    await new Promise((r) => setTimeout(r, 100))
    expect(peer.frames.filter((f) => f.t === 'event').map((f) => (f as { event: string }).event)).toEqual(['session:summary', 'session:event'])
  })

  it('8 watch clients attach and the ninth is refused too many clients, while 4 full clients still fit', async () => {
    expect(MAX_WATCH_CLIENTS).toBe(8)
    const host = await startHost()
    for (let i = 0; i < MAX_WATCH_CLIENTS; i++) expect((await connect(host, 'watch')).answer.t).toBe('hello')
    const ninth = await connect(host, 'watch')
    expect(ninth.answer).toMatchObject({ t: 'refused', reason: 'too many clients' })
    for (let i = 0; i < MAX_REMOTE_CLIENTS; i++) expect((await connect(host)).answer.t).toBe('hello')
    expect((await connect(host)).answer).toMatchObject({ t: 'refused', reason: 'too many clients' })
    expect(host.clients()).toBe(MAX_REMOTE_CLIENTS)
  })

  it('connected() counts a watch client and clients() does not', async () => {
    const host = await startHost()
    expect(host.connected()).toBe(0)
    const { peer } = await connect(host, 'watch')
    expect(host.connected()).toBe(1)
    expect(host.clients()).toBe(0)
    await connect(host)
    expect(host.connected()).toBe(2)
    expect(host.clients()).toBe(1)
    peer.socket.destroy()
    await new Promise((r) => setTimeout(r, 100))
    expect(host.connected()).toBe(1)
  })

  it('hostClientCount() of the running instance counts a watch client, so the host stays silent for it', async () => {
    const home = mkdtempSync(join('/tmp', 'cl-wh-'))
    folders.push(home)
    const saved = { home: process.env['CLAUNES_HOME'], copy: process.env['CLAUNES_TEST_COPY'], serve: process.env['CLAUNES_REMOTE_HOST'] }
    process.env['CLAUNES_HOME'] = home
    process.env['CLAUNES_TEST_COPY'] = '1'
    process.env['CLAUNES_REMOTE_HOST'] = '1'
    try {
      expect(hostClientCount()).toBe(0)
      startRemoteHost()
      const socketPath = join(home, 'remote', 'host.sock')
      for (let i = 0; i < 50 && !existsSync(socketPath); i++) await new Promise((r) => setTimeout(r, 20))
      const socket = net.connect(socketPath)
      socket.on('error', () => undefined)
      sockets.push(socket)
      socket.write(encodeFrame({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.0.0', name: 'laptop', testCopy: true, role: 'watch' }))
      for (let i = 0; i < 50 && hostClientCount() === 0; i++) await new Promise((r) => setTimeout(r, 20))
      expect(hostClientCount()).toBe(1)
    } finally {
      await stopRemoteHost()
      for (const [key, value] of [['CLAUNES_HOME', saved.home], ['CLAUNES_TEST_COPY', saved.copy], ['CLAUNES_REMOTE_HOST', saved.serve]] as const) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })
})

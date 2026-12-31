import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { createRemoteHost, type RemoteHost, type RemoteHostDeps } from '../src/main/remote/host'
import { REMOTE_PROTOCOL, type RemoteFrame } from '../src/shared/remote'
import { encodeComputer } from '../src/shared/sessionLinks'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

// Remote access is Mac-only (slice 122 P23): the host socket needs POSIX modes 0700/0600. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

const hello = (over: Partial<Extract<RemoteFrame, { t: 'hello' }>> = {}): RemoteFrame => ({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.2.0', name: 'laptop', testCopy: false, ...over })

interface TestClient {
  socket: net.Socket
  frames: RemoteFrame[]
  send(frame: RemoteFrame): void
  next(): Promise<RemoteFrame>
  closed: Promise<void>
  isClosed(): boolean
}

function connect(path: string): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(path)
    const frames: RemoteFrame[] = []
    const waiting: Array<(f: RemoteFrame) => void> = []
    let closedNow = false
    const decoder = createFrameDecoder(
      (f) => {
        const w = waiting.shift()
        if (w) w(f)
        else frames.push(f)
      },
      () => undefined
    )
    socket.on('data', (d) => decoder.push(d))
    socket.on('error', () => undefined)
    const closed = new Promise<void>((r) => socket.on('close', () => ((closedNow = true), r())))
    socket.once('error', reject)
    socket.once('connect', () =>
      resolve({
        socket,
        frames,
        send: (f) => void socket.write(encodeFrame(f)),
        next: () => (frames.length > 0 ? Promise.resolve(frames.shift()!) : new Promise((r) => waiting.push(r))),
        closed,
        isClosed: () => closedNow
      })
    )
  })
}

const folders: string[] = []
const hosts: RemoteHost[] = []
const clients: TestClient[] = []
afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.destroy()
  for (const h of hosts.splice(0)) await h.stop()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

async function startHost(over: Partial<RemoteHostDeps> = {}) {
  const dir = mkdtempSync('/tmp/dozer-rh-')
  folders.push(dir)
  const socketPath = join(dir, 'remote', 'host.sock')
  const dispatch = vi.fn(async (_channel: string, _args: unknown[]): Promise<unknown> => undefined)
  const onClients = vi.fn()
  const deps: RemoteHostDeps = { socketPath, appVersion: '0.2.0', name: 'mini', testCopy: false, dispatch, classOf, eventClassOf, onClients, now: () => Date.now(), ...over }
  const host = createRemoteHost(deps)
  hosts.push(host)
  await host.start()
  const attach = async (frame: RemoteFrame = hello()): Promise<TestClient> => {
    const c = await connect(socketPath)
    clients.push(c)
    c.send(frame)
    return c
  }
  return { host, dispatch: deps.dispatch as typeof dispatch, onClients, socketPath, attach }
}

describe.skipIf(macOnly)('remote host (122c, B2.4-B2.8)', () => {
  it('a first frame that is not hello closes the connection and runs nothing', async () => {
    const { socketPath, dispatch } = await startHost()
    const c = await connect(socketPath)
    clients.push(c)
    c.send({ t: 'ping' })
    await c.closed
    expect(c.frames).toEqual([])
    expect(dispatch).not.toHaveBeenCalled()
    const d = await connect(socketPath)
    clients.push(d)
    d.send({ t: 'invoke', id: 1, channel: 'sessions:spaces', args: [] })
    await d.closed
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('a bad line closes the connection', async () => {
    const { socketPath } = await startHost()
    const c = await connect(socketPath)
    clients.push(c)
    c.socket.write('{"t":"nope"}\n')
    await c.closed
  })

  it('versions differ: refused with the host version, then close', async () => {
    const { attach } = await startHost()
    const c = await attach(hello({ appVersion: '0.1.0' }))
    expect(await c.next()).toEqual({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    await c.closed
  })

  it('another protocol number is refused as versions differ', async () => {
    const { attach } = await startHost()
    const c = await attach(hello({ protocol: REMOTE_PROTOCOL + 1 }))
    expect(await c.next()).toEqual({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    await c.closed
  })

  it('test copy differs: refused, test copy (checked before the versions), in both directions', async () => {
    const real = await startHost()
    const c = await real.attach(hello({ testCopy: true, appVersion: '9.9.9' }))
    expect(await c.next()).toEqual({ t: 'refused', reason: 'test copy', appVersion: '0.2.0' })
    await c.closed
    const test = await startHost({ testCopy: true })
    const d = await test.attach(hello({ testCopy: false }))
    expect(await d.next()).toEqual({ t: 'refused', reason: 'test copy', appVersion: '0.2.0' })
  })

  it('a good hello is answered with the host hello', async () => {
    const { attach, onClients, host } = await startHost()
    const c = await attach()
    expect(await c.next()).toEqual({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.2.0', name: 'mini', testCopy: false })
    expect(host.clients()).toBe(1)
    expect(onClients).toHaveBeenLastCalledWith(1)
    c.socket.destroy()
    await c.closed
    await vi.waitFor(() => expect(host.clients()).toBe(0))
    expect(onClients).toHaveBeenLastCalledWith(0)
  })

  it('invoke of a channel that is not forwarded is refused and runs nothing', async () => {
    const { attach, dispatch } = await startHost()
    const c = await attach()
    await c.next()
    c.send({ t: 'invoke', id: 1, channel: 'updates:restart', args: [] })
    expect(await c.next()).toEqual({ t: 'result', id: 1, ok: false, error: 'Not available from another computer.' })
    c.send({ t: 'invoke', id: 2, channel: 'settings:update', args: [{ keepAwake: false }] })
    expect(await c.next()).toEqual({ t: 'result', id: 2, ok: false, error: 'Not available from another computer.' })
    c.send({ t: 'invoke', id: 3, channel: 'nope:x', args: [] })
    expect(await c.next()).toMatchObject({ t: 'result', id: 3, ok: false })
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('invoke runs dispatch and answers the value, or the message of the error', async () => {
    const { attach, dispatch } = await startHost()
    dispatch.mockResolvedValueOnce([1]).mockRejectedValueOnce(new Error('boom'))
    const c = await attach()
    await c.next()
    c.send({ t: 'invoke', id: 4, channel: 'sessions:spaces', args: ['a'] })
    expect(await c.next()).toEqual({ t: 'result', id: 4, ok: true, value: [1] })
    expect(dispatch).toHaveBeenCalledWith('sessions:spaces', ['a'])
    c.send({ t: 'invoke', id: 5, channel: 'sessions:spaces', args: [] })
    expect(await c.next()).toEqual({ t: 'result', id: 5, ok: false, error: 'boom' })
  })

  it('an answer that cannot be sent is an error result, not a dead connection', async () => {
    const { attach, dispatch } = await startHost()
    dispatch.mockResolvedValueOnce(10n)
    const c = await attach()
    await c.next()
    c.send({ t: 'invoke', id: 6, channel: 'sessions:spaces', args: [] })
    expect(await c.next()).toMatchObject({ t: 'result', id: 6, ok: false })
    c.send({ t: 'ping' })
    expect(await c.next()).toEqual({ t: 'ping' })
  })

  it('the fifth client is refused, too many clients; clients() stays 4', async () => {
    const { attach, host } = await startHost()
    const attached: TestClient[] = []
    for (let i = 0; i < 4; i++) {
      const c = await attach()
      expect((await c.next()).t).toBe('hello')
      attached.push(c)
    }
    const fifth = await attach()
    expect(await fifth.next()).toEqual({ t: 'refused', reason: 'too many clients', appVersion: '0.2.0' })
    await fifth.closed
    expect(host.clients()).toBe(4)
    expect(attached.every((c) => !c.isClosed())).toBe(true)
  })

  it('send reaches every attached client for forwarded events only', async () => {
    const { attach, host } = await startHost()
    const a = await attach()
    const b = await attach()
    await a.next()
    await b.next()
    const s = { id: 's1' }
    host.send('settings:changed', s)
    host.send('browser:state', s)
    host.send('remote:serving', s)
    host.send('session:summary', s)
    expect(await a.next()).toEqual({ t: 'event', event: 'session:summary', payload: s })
    expect(await b.next()).toEqual({ t: 'event', event: 'session:summary', payload: s })
    a.send({ t: 'ping' })
    expect(await a.next()).toEqual({ t: 'ping' }) // nothing else was queued before the pong
  })

  it('a client that has not said hello gets no events', async () => {
    const { host, socketPath } = await startHost()
    const c = await connect(socketPath)
    clients.push(c)
    host.send('session:summary', {})
    await new Promise((r) => setTimeout(r, 50))
    expect(c.frames).toEqual([])
  })

  it('a second hello closes the connection', async () => {
    const { attach } = await startHost()
    const c = await attach()
    await c.next()
    c.send(hello())
    await c.closed
  })

  it('a client silent for 45 s is closed; one that pings every 15 s is not, and each ping is answered', async () => {
    let now = 1_000_000
    const { attach } = await startHost({ now: () => now, checkEveryMs: 20 })
    const quiet = await attach()
    const chatty = await attach()
    await quiet.next()
    await chatty.next()
    // Every step stays clear of the 45 s boundary (the host checks every 20 ms), so no step races the check.
    for (let i = 0; i < 3; i++) {
      now += 14_000
      chatty.send({ t: 'ping' })
      expect(await chatty.next()).toEqual({ t: 'ping' })
    }
    await new Promise((r) => setTimeout(r, 80)) // 42 s of silence for quiet: a few checks ran, it is still open
    expect(quiet.isClosed()).toBe(false)
    now += 4_000 // 46 s of silence for quiet, 4 s for chatty
    await quiet.closed
    await new Promise((r) => setTimeout(r, 80))
    expect(chatty.isClosed()).toBe(false)
    chatty.send({ t: 'ping' })
    expect(await chatty.next()).toEqual({ t: 'ping' })
    now += 43_000 // 43 s since chatty's last ping
    await new Promise((r) => setTimeout(r, 80))
    expect(chatty.isClosed()).toBe(false)
    chatty.send({ t: 'ping' })
    expect(await chatty.next()).toEqual({ t: 'ping' })
  })

  it('a client whose unsent bytes pass 64 MiB gets bye, slow client, and is closed', async () => {
    const { attach, host } = await startHost({ slowClientGraceMs: 20_000 }) // a loaded CI machine needs more than 2 s to read 64 MiB
    const c = await attach()
    await c.next()
    c.socket.pause()
    const big = 'x'.repeat(4 * 1024 * 1024)
    for (let i = 0; i < 40; i++) host.send('session:summary', big)
    c.socket.resume()
    const frames: RemoteFrame[] = []
    for (let i = 0; i < 80; i++) {
      const f = await Promise.race([c.next(), c.closed.then(() => null)])
      if (f === null) break
      frames.push(f)
    }
    expect(frames.some((f) => f.t === 'bye' && f.reason === 'slow client')).toBe(true)
    await c.closed
    expect(host.clients()).toBe(0)
  }, 30_000)

  it('stop sends bye, host quit to every client and closes them', async () => {
    const { attach, host } = await startHost()
    const c = await attach()
    await c.next()
    await host.stop()
    expect(await c.next()).toEqual({ t: 'bye', reason: 'host quit' })
    await c.closed
  })
})

describe.skipIf(macOnly)('the name a client announces (258b, B4.9)', () => {
  async function nameOf(name: string): Promise<string> {
    const h = await startHost()
    const c = await h.attach(hello({ name }))
    await c.next()
    return h.host.peers()[0]!.name
  }

  it('loses its control characters and surrounding spaces, is cut to 40, and is Unnamed computer when empty', async () => {
    expect(await nameOf(' Mac\nmini\u0007 ')).toBe('Macmini')
    expect(await nameOf('x'.repeat(50))).toBe('x'.repeat(40))
    expect(await nameOf('')).toBe('Unnamed computer')
    expect(await nameOf('\u0001\u0002\n')).toBe('Unnamed computer')
  })

  it('is cut between characters, never inside one', async () => {
    const name = await nameOf(`${'a'.repeat(39)}\u{1F600}b`)
    expect(name).toBe(`${'a'.repeat(39)}\u{1F600}`)
    expect(() => encodeComputer(name)).not.toThrow()
  })
})

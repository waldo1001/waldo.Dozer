import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRemoteClient, type RemoteClient, type SshChild } from '../src/main/remote/client'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { createRemoteHost, type RemoteHost } from '../src/main/remote/host'
import { RESULT_PART_BYTES, type RemoteFrame, type RemoteHostEntry, type RemoteStatus } from '../src/shared/remote'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

// Slice 126a (decisions 1483-1486): a big answer crosses in `result-part` frames. Unix sockets and POSIX modes: Mac only (as 122d).
const macOnly = process.platform === 'win32'

const MINI: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }
const folders: string[] = []
const hosts: RemoteHost[] = []
const clients: RemoteClient[] = []
const servers: net.Server[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const c of clients.splice(0)) await c.stop()
  for (const h of hosts.splice(0)) await h.stop()
  for (const s of servers.splice(0)) s.close()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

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

const tempSocket = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-rp-'))
  folders.push(dir)
  return join(dir, 'host.sock')
}

/** The value whose `result` frame with this id is exactly `bytes` bytes (newline included). */
function valueOfFrameSize(id: number, bytes: number): string[] {
  const base = Buffer.byteLength(encodeFrame({ t: 'result', id, ok: true, value: [''] }))
  return ['x'.repeat(bytes - base)]
}

async function startHost(socketPath: string, dispatch: (channel: string, args: unknown[]) => Promise<unknown>, extra: { maxAnswerBytes?: number } = {}): Promise<RemoteHost> {
  const host = createRemoteHost({ socketPath, appVersion: '0.1.0', name: 'Mini', testCopy: false, dispatch, classOf, eventClassOf, onClients: () => undefined, now: () => Date.now(), ...extra })
  hosts.push(host)
  await host.start()
  return host
}

interface Probe {
  client: RemoteClient
  events: Array<[string, unknown]>
  statuses: RemoteStatus[]
  logs: unknown[][]
}
async function attach(spawn: () => SshChild, extra: { maxAnswerBytes?: number } = {}, onEvent?: (e: string) => void): Promise<Probe> {
  const probe: Probe = { client: null as unknown as RemoteClient, events: [], statuses: [], logs: [] }
  probe.client = createRemoteClient({
    spawn,
    appVersion: '0.1.0',
    name: 'laptop',
    testCopy: false,
    onEvent: (e, p) => {
      probe.events.push([e, p])
      onEvent?.(e)
    },
    onStatus: (s) => void probe.statuses.push(s),
    onSwitch: () => undefined,
    saveAttached: () => undefined,
    localWaiting: () => 0,
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    now: () => Date.now(),
    log: (...args: unknown[]) => void probe.logs.push(args),
    ...extra
  })
  clients.push(probe.client)
  const st = await probe.client.attach(MINI)
  expect(st.state, JSON.stringify(st)).toBe('attached')
  return probe
}

/** Counts the `result-part` and `result` frames net sockets write (the host's answers; the strings start with the frame's type). */
function countWrites(): { parts(): number; whole(): number; onFirstPart(fn: () => void): void } {
  const real = net.Socket.prototype.write as (this: net.Socket, ...a: unknown[]) => boolean
  let parts = 0
  let whole = 0
  let first: (() => void) | null = null
  vi.spyOn(net.Socket.prototype, 'write').mockImplementation(function (this: net.Socket, ...args: unknown[]) {
    const ok = real.apply(this, args)
    const head = typeof args[0] === 'string' ? args[0] : ''
    if (head.startsWith('{"t":"result",')) whole++
    if (head.startsWith('{"t":"result-part"')) {
      parts++
      if (parts === 1 && first) first()
    }
    return ok
  } as never)
  return { parts: () => parts, whole: () => whole, onFirstPart: (fn) => void (first = fn) }
}

/** A hand-made host: replies hello, then calls `onInvoke` for each invoke. */
async function fakeHost(onInvoke: (write: (f: RemoteFrame) => void, invoke: Extract<RemoteFrame, { t: 'invoke' }>) => void): Promise<string> {
  const path = tempSocket()
  const server = net.createServer((socket) => {
    socket.on('error', () => undefined)
    const write = (f: RemoteFrame): void => void socket.write(encodeFrame(f))
    const decoder = createFrameDecoder(
      (frame) => {
        if (frame.t === 'hello') write({ t: 'hello', protocol: 1, appVersion: '0.1.0', name: 'Mini', testCopy: false })
        else if (frame.t === 'invoke') onInvoke(write, frame)
      },
      () => undefined
    )
    socket.on('data', (c) => decoder.push(c))
  })
  servers.push(server)
  await new Promise<void>((r) => server.listen(path, r))
  return path
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe.skipIf(macOnly)('result parts (126a)', () => {
  it('an answer of 3.5 MiB arrives whole in 4 parts', async () => {
    const path = tempSocket()
    const value = valueOfFrameSize(1, 3.5 * 1024 * 1024)
    await startHost(path, async () => value)
    const wire = countWrites()
    const { client } = await attach(() => socketChild(path))
    expect(await client.invoke('sessions:spaces', [])).toEqual(value)
    expect(wire.parts()).toBe(4)
    expect(wire.whole()).toBe(0)
  })

  it('an answer of exactly 1 MiB stays one result frame', async () => {
    const path = tempSocket()
    const value = valueOfFrameSize(1, RESULT_PART_BYTES)
    await startHost(path, async () => value)
    const wire = countWrites()
    const { client } = await attach(() => socketChild(path))
    expect(await client.invoke('sessions:spaces', [])).toEqual(value)
    expect(wire.parts()).toBe(0)
    expect(wire.whole()).toBe(1)
  })

  it('an answer over the ceiling is too large (host side, injected maxAnswerBytes)', async () => {
    const path = tempSocket()
    await startHost(path, async () => valueOfFrameSize(1, 3.5 * 1024 * 1024), { maxAnswerBytes: 2 * 1024 * 1024 })
    const { client } = await attach(() => socketChild(path))
    await expect(client.invoke('sessions:spaces', [])).rejects.toThrow('The answer is too large.')
  })

  it('joined parts over the ceiling reject the call and the rest of the parts are ignored (client side)', async () => {
    const path = await fakeHost((write, invoke) => {
      for (let seq = 0; seq < 5; seq++) write({ t: 'result-part', id: invoke.id, seq, total: 5, data: 'a'.repeat(400) })
    })
    const probe = await attach(() => socketChild(path), { maxAnswerBytes: 1000 })
    await expect(probe.client.invoke('sessions:spaces', [])).rejects.toThrow('The answer is too large.')
    await sleep(100)
    expect(probe.client.status().state).toBe('attached')
  })

  it('the host waits for drain between parts', async () => {
    const path = tempSocket()
    const value = valueOfFrameSize(1, 3.5 * 1024 * 1024)
    await startHost(path, async () => value)
    const wire = countWrites()
    // A raw client that stops reading after hello: its socket never drains, so the host may not write a second part.
    const raw = net.connect(path)
    raw.on('error', () => undefined)
    const got: RemoteFrame[] = []
    const decoder = createFrameDecoder((f) => got.push(f), () => undefined)
    raw.on('data', (c) => decoder.push(c))
    raw.write(encodeFrame({ t: 'hello', protocol: 1, appVersion: '0.1.0', name: 'laptop', testCopy: false }))
    await vi.waitFor(() => expect(got.map((f) => f.t)).toEqual(['hello']))
    raw.pause()
    raw.write(encodeFrame({ t: 'invoke', id: 1, channel: 'sessions:spaces', args: [] }))
    await sleep(400)
    expect(wire.parts()).toBe(1)
    raw.resume()
    await vi.waitFor(() => expect(got.filter((f) => f.t === 'result-part')).toHaveLength(4), { timeout: 5000 })
    expect(wire.parts()).toBe(4)
    raw.destroy()
  })

  it('an event emitted while parts are pending reaches the client before the call resolves', async () => {
    const path = tempSocket()
    const value = valueOfFrameSize(1, 3.5 * 1024 * 1024)
    const host = await startHost(path, async () => value)
    const wire = countWrites()
    wire.onFirstPart(() => host.send('session:summary', { id: 's1' }))
    const order: string[] = []
    const { client } = await attach(() => socketChild(path), {}, (e) => order.push(e))
    await client.invoke('sessions:spaces', [])
    order.push('resolved')
    expect(order).toEqual(['session:summary', 'resolved'])
  })

  it('a part out of order is a bad frame: the connection ends', async () => {
    const path = await fakeHost((write, invoke) => {
      write({ t: 'result-part', id: invoke.id, seq: 0, total: 3, data: 'a' })
      write({ t: 'result-part', id: invoke.id, seq: 2, total: 3, data: 'b' })
    })
    const probe = await attach(() => socketChild(path))
    await expect(probe.client.invoke('sessions:spaces', [])).rejects.toThrow('The connection to Mini was lost.')
    expect(probe.client.status().state).toBe('reconnecting')
  })

  it('parts for an unknown id are ignored', async () => {
    const path = await fakeHost((write, invoke) => {
      write({ t: 'result-part', id: 999, seq: 0, total: 2, data: '{"t":"result"' })
      write({ t: 'result', id: invoke.id, ok: true, value: 'fine' })
    })
    const probe = await attach(() => socketChild(path))
    expect(await probe.client.invoke('sessions:spaces', [])).toBe('fine')
    expect(probe.client.status().state).toBe('attached')
  })

  it('a failed remote call is logged with its channel and error, never its arguments', async () => {
    const path = tempSocket()
    await startHost(path, async () => {
      throw new Error('boom')
    })
    const probe = await attach(() => socketChild(path))
    await expect(probe.client.invoke('sessions:spaces', ['secret-argument'])).rejects.toThrow('boom')
    expect(probe.logs).toEqual([['warn', 'remote', 'remote call failed', { channel: 'sessions:spaces', error: 'boom' }]])
    expect(JSON.stringify(probe.logs)).not.toContain('secret-argument')
  })
})

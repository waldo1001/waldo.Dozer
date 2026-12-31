import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SshChild } from '../src/main/remote/client'
import { createRemoteHost, type RemoteHost, type RemoteHostDeps } from '../src/main/remote/host'
import { createLinkServer, createRemoteLinks } from '../src/main/remote/linkCalls'
import { createRemoteWatch, type RemoteWatch, type RemoteWatchDeps } from '../src/main/remote/watch'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import type { RemoteHostEntry } from '../src/shared/remote'
import { attached, fakeChild, flush, helloFrom, setup, type FakeChild } from './remoteFakeChild'

/** Slice 258a (B3): link calls on the connections of slices 122 and 127, in both directions. */
// The host socket needs POSIX modes 0700/0600 and a unix socket: Mac-only (slice 122 P23), skipped on Windows.
const macOnly = process.platform === 'win32'
const MINI: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }
const LINK = sessionLinkOf('aaaaaaaa-1111-2222-3333-444444444444')

const folders: string[] = []
const hosts: RemoteHost[] = []
const watches: RemoteWatch[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const w of watches.splice(0)) await w.stop()
  for (const h of hosts.splice(0)) await h.stop()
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

const timer = (fn: () => void, ms: number): (() => void) => {
  const t = setTimeout(fn, ms)
  return () => clearTimeout(t)
}

const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('timeout')
}

async function realPair(hostExtra: Partial<RemoteHostDeps> = {}, watchExtra: Partial<RemoteWatchDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dozer-lc-'))
  folders.push(dir)
  const socketPath = join(dir, 'host.sock')
  const hostServed: Array<[string, string, unknown]> = []
  const host = createRemoteHost({
    socketPath,
    appVersion: '0.1.0',
    name: 'Mini',
    testCopy: false,
    dispatch: async (channel) => (channel === 'sessions:listOpen' ? { sessions: [], more: 0 } : []),
    classOf,
    eventClassOf,
    onClients: () => undefined,
    now: () => Date.now(),
    links: async (clientKey, method, payload) => {
      hostServed.push([clientKey, method, payload])
      return { text: 'from host', isError: false }
    },
    ...hostExtra
  })
  hosts.push(host)
  await host.start()
  const watchServed: Array<[string, string, unknown]> = []
  const watch = createRemoteWatch({
    spawn: () => socketChild(socketPath),
    appVersion: '0.1.0',
    name: 'laptop',
    testCopy: false,
    setTimer: timer,
    now: () => Date.now(),
    onChange: () => undefined,
    onLinkCall: async (entry, method, payload) => {
      watchServed.push([entry.id, method, payload])
      return { text: 'from client', isError: false }
    },
    ...watchExtra
  })
  watches.push(watch)
  watch.sync([MINI], null)
  await until(() => watch.announced('h1') !== null)
  return { host, watch, hostServed, watchServed }
}

describe.skipIf(macOnly)('link calls over a real socket (B3.1 to B3.5)', () => {
  it('a watch client calls the host, the host calls that client, and neither drops the connection', async () => {
    const r = await realPair()
    expect(r.watch.announced('h1')).toBe('Mini')
    await expect(r.watch.link('h1', 'list', {})).resolves.toEqual({ text: 'from host', isError: false })
    const peers = r.host.peers()
    expect(peers).toHaveLength(1)
    expect(peers[0]!.name).toBe('laptop')
    expect(r.hostServed).toEqual([[peers[0]!.key, 'list', {}]])
    await expect(r.host.call(peers[0]!.key, 'list', { a: 1 })).resolves.toEqual({ text: 'from client', isError: false })
    expect(r.watchServed).toEqual([['h1', 'list', { a: 1 }]])
    expect(r.host.connected()).toBe(1)
    await expect(r.watch.link('h1', 'list', {})).resolves.toMatchObject({ text: 'from host' })
  })

  it('without a handler the host answers that links are not available', async () => {
    const r = await realPair({ links: undefined })
    await expect(r.watch.link('h1', 'list', {})).rejects.toThrow('Not available from another computer.')
  })

  it('a client that goes away rejects the calls the host made', async () => {
    const r = await realPair({}, { onLinkCall: () => new Promise(() => undefined) })
    const key = r.host.peers()[0]!.key
    const call = r.host.call(key, 'list', {})
    const rejected = expect(call).rejects.toThrow('The connection to laptop was lost.')
    await new Promise((res) => setTimeout(res, 20))
    await r.watch.stop()
    await rejected
    expect(r.host.peers()).toEqual([])
  })

  it('the host is told when a connection comes and goes', async () => {
    const onPeers = vi.fn()
    const r = await realPair({ onPeers })
    expect(onPeers).toHaveBeenCalledTimes(1)
    await r.watch.stop()
    await until(() => onPeers.mock.calls.length === 2)
  })

  it('an answer of the client over 1 MiB is replaced by an error', async () => {
    const r = await realPair({}, { onLinkCall: async () => ({ text: 'x'.repeat(1024 * 1024 + 1), isError: false }) })
    await expect(r.host.call(r.host.peers()[0]!.key, 'list', {})).rejects.toThrow('The answer is too large.')
    await expect(r.watch.link('h1', 'list', {})).resolves.toMatchObject({ text: 'from host' })
  })
})

const hostInvoke = (channel: string): { t: 'invoke'; id: number; channel: string; args: unknown[] } => ({ t: 'invoke', id: 7, channel, args: [{}] })
const resultOf = (c: FakeChild): unknown => c.written.find((f) => f.t === 'result' && f.id === 7)

describe('a host invoke at the client (B3.4)', () => {
  function watchRig(over: Partial<RemoteWatchDeps> = {}) {
    const children: FakeChild[] = []
    const onLinkCall = vi.fn(async () => ({ text: 'mine', isError: false }))
    const watch = createRemoteWatch({
      spawn: () => {
        const c = fakeChild()
        children.push(c)
        return c.child
      },
      appVersion: '0.1.0',
      name: 'laptop',
      testCopy: false,
      setTimer: timer,
      now: () => Date.now(),
      onChange: () => undefined,
      onLinkCall,
      ...over
    })
    watches.push(watch)
    watch.sync([MINI], null)
    return { watch, children, onLinkCall }
  }
  async function live(c: FakeChild): Promise<void> {
    await c.reply(helloFrom())
    const list = c.written.find((f) => f.t === 'invoke' && f.channel === 'sessions:listOpen') as { id: number }
    await c.reply({ t: 'result', id: list.id, ok: true, value: { sessions: [], more: 0 } })
  }

  it('a watch connection answers another channel with an error and stays', async () => {
    const r = watchRig()
    await flush()
    const c = r.children[0]!
    await live(c)
    await c.reply(hostInvoke('sessions:list'))
    expect(resultOf(c)).toEqual({ t: 'result', id: 7, ok: false, error: 'Not available from another computer.' })
    expect(r.onLinkCall).not.toHaveBeenCalled()
    expect(c.kills).toEqual([])
    expect(r.watch.announced('h1')).toBe('Mini')
  })

  it('a watch connection runs a links: call, also before its list arrived', async () => {
    const r = watchRig()
    await flush()
    const c = r.children[0]!
    await c.reply(helloFrom())
    expect(r.watch.announced('h1')).toBeNull()
    await c.reply(hostInvoke('links:list'))
    expect(resultOf(c)).toEqual({ t: 'result', id: 7, ok: true, value: { text: 'mine', isError: false } })
    expect(r.onLinkCall).toHaveBeenCalledWith(MINI, 'list', {})
    expect(c.kills).toEqual([])
  })

  it('a switch to the full connection tells onChange at once: the computer is away until the new one is live', async () => {
    const onChange = vi.fn()
    const r = watchRig({ onChange })
    await flush()
    await live(r.children[0]!)
    onChange.mockClear()
    r.watch.setFull('h1')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(r.watch.announced('h1')).toBeNull()
  })

  it('link rejects while there is no live connection', async () => {
    const r = watchRig()
    await flush()
    await expect(r.watch.link('h1', 'list', {})).rejects.toThrow('Not connected to Mini.')
    await expect(r.watch.link('nope', 'list', {})).rejects.toThrow('Not connected to the host.')
  })

  it('the attach client runs a links: call, refuses another channel and stays attached', async () => {
    const onLinkCall = vi.fn(async () => ({ text: 'mine', isError: false }))
    const s = setup({ onLinkCall })
    const c = await attached(s)
    expect(s.client.announced()).toBe('Mini')
    await c.reply(hostInvoke('links:list'))
    expect(resultOf(c)).toEqual({ t: 'result', id: 7, ok: true, value: { text: 'mine', isError: false } })
    await c.reply({ ...hostInvoke('sessions:list'), id: 8 })
    expect(c.written.find((f) => f.t === 'result' && f.id === 8)).toEqual({ t: 'result', id: 8, ok: false, error: 'Not available from another computer.' })
    expect(s.client.status().state).toBe('attached')
    expect(c.kills).toEqual([])
    await s.client.stop()
    expect(s.client.announced()).toBeNull()
  })
})

describe('timeout and wire texts (B3.5, B3.6)', () => {
  const source = { key: 'entry:h1', kind: 'entry' as const, name: 'Mini', announced: 'Mini', since: 0 }

  it('a call with no answer rejects after 30,000 ms', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const links = createRemoteLinks({ sources: () => [source], entries: () => [{ id: 'h1', name: 'Mini' }], send: () => new Promise(() => undefined), setTimer: timer })
    let settled: unknown = null
    void links.call('Mini', 'list', {}).catch((e: Error) => (settled = e.message))
    await vi.advanceTimersByTimeAsync(29_999)
    expect(settled).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe('Mini did not answer.')
  })

  it('texts cross through toWire and fromWire, outgoing and incoming', async () => {
    const send = vi.fn(async () => ({ text: `theirs ${LINK}@%00`, isError: false }))
    const links = createRemoteLinks({ sources: () => [source], entries: () => [{ id: 'h1', name: 'Mini' }], send, setTimer: timer })
    await expect(links.call('Mini', 'send', { message: `mine ${LINK} and yours ${LINK}@Mini`, id: LINK })).resolves.toEqual({ text: `theirs ${LINK}@Mini`, isError: false })
    expect(send).toHaveBeenCalledWith('entry:h1', 'send', { message: `mine ${LINK}@%00 and yours ${LINK}`, id: LINK })
  })

  it('the serving side reads and answers with the name of the caller, at any depth', async () => {
    const seen: unknown[] = []
    const serve = createLinkServer({
      nameOf: (key) => (key === 'entry:h1' ? 'Mini' : null),
      enabled: () => true,
      serve: async (from, method, payload) => {
        seen.push([from, method, payload])
        return { notices: [{ text: `${LINK} ${LINK}@Mini` }] }
      }
    })
    await expect(serve('entry:h1', 'notices', { notices: [{ text: `${LINK}@%00` }] })).resolves.toEqual({ notices: [{ text: `${LINK}@%00 ${LINK}` }] })
    expect(seen).toEqual([['Mini', 'notices', { notices: [{ text: `${LINK}@Mini` }] }]])
  })

  it('a call from a clash is answered with its text and never served (B3.8)', async () => {
    const run = vi.fn()
    const serve = createLinkServer({ nameOf: () => null, enabled: () => true, serve: run })
    await expect(serve('client:c1', 'list', {})).resolves.toEqual({ text: 'This computer cannot tell your computer apart from another one with the same name.', isError: true })
    expect(run).not.toHaveBeenCalled()
  })

  it('an unknown method is refused', async () => {
    const serve = createLinkServer({ nameOf: () => 'Mini', enabled: () => true, serve: vi.fn() })
    await expect(serve('entry:h1', 'quit', {})).rejects.toThrow('Not available from another computer.')
  })
})

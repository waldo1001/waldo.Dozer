import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRemoteClient, type RemoteClient, type RemoteClientDeps, type SshChild } from '../src/main/remote/client'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry, type RemoteStatus } from '../src/shared/remote'

const MINI: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }
const flush = (): Promise<void> => new Promise((r) => setImmediate(r))

interface FakeChild {
  child: SshChild
  written: RemoteFrame[]
  kills: string[]
  reply(frame: RemoteFrame): Promise<void>
  stderr(text: string): Promise<void>
  exit(code?: number | null): void
  error(code: string): void
}

function fakeChild(): FakeChild {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const written: RemoteFrame[] = []
  const decoder = createFrameDecoder((f) => written.push(f), () => undefined)
  stdin.on('data', (d: Buffer) => decoder.push(d))
  const listeners: { exit: Array<(a: unknown) => void>; error: Array<(a: unknown) => void> } = { exit: [], error: [] }
  const kills: string[] = []
  const child: SshChild = {
    stdin,
    stdout,
    stderr,
    kill: (signal) => void kills.push(signal),
    on: (event, listener) => void listeners[event].push(listener)
  }
  return {
    child,
    written,
    kills,
    reply: async (frame) => {
      stdout.write(encodeFrame(frame))
      await flush()
    },
    stderr: async (text) => {
      stderr.write(text)
      await flush()
    },
    exit: (code = 255) => listeners.exit.forEach((l) => l(code)),
    error: (code) => listeners.error.forEach((l) => l(Object.assign(new Error(code), { code })))
  }
}

const helloFrom = (name = 'Mini'): RemoteFrame => ({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.1.0', name, testCopy: false })

interface Setup {
  client: RemoteClient
  children: FakeChild[]
  statuses: RemoteStatus[]
  events: Array<[string, unknown]>
  saved: Array<string | null>
  onSwitch: ReturnType<typeof vi.fn>
  spawn: ReturnType<typeof vi.fn>
}

function setup(over: Partial<RemoteClientDeps> = {}): Setup {
  const children: FakeChild[] = []
  const statuses: RemoteStatus[] = []
  const events: Array<[string, unknown]> = []
  const saved: Array<string | null> = []
  const onSwitch = vi.fn()
  const spawn = vi.fn(() => {
    const c = fakeChild()
    children.push(c)
    return c.child
  })
  const client = createRemoteClient({
    spawn,
    appVersion: '0.1.0',
    name: 'laptop',
    testCopy: false,
    onEvent: (e, p) => void events.push([e, p]),
    onStatus: (s) => void statuses.push(s),
    onSwitch,
    saveAttached: (id) => void saved.push(id),
    localWaiting: () => 0,
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    now: () => Date.now(),
    ...over
  })
  return { client, children, statuses, events, saved, onSwitch, spawn }
}

async function attached(s: Setup): Promise<FakeChild> {
  const done = s.client.attach(MINI)
  await flush()
  const c = s.children[s.children.length - 1]!
  await c.reply(helloFrom())
  await done
  return c
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('remote client, attach (122d, B3.5)', () => {
  it('a child that never answers: failed, Could not reach Mini. after 15 s, and the child got SIGTERM', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    expect(s.client.status().state).toBe('connecting')
    expect(s.client.status().showsHost).toBe(false)
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.client.status().state).toBe('connecting')
    await vi.advanceTimersByTimeAsync(10_000)
    const status = await done
    expect(status).toMatchObject({ state: 'failed', error: 'Could not reach Mini.', showsHost: false, hostId: null })
    expect(s.children[0]!.kills).toContain('SIGTERM')
    expect(s.onSwitch).not.toHaveBeenCalled()
  })

  it('the first frame written is a hello with the protocol, this version and the test-copy flag', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    expect(s.children[0]!.written[0]).toEqual({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.1.0', name: 'laptop', testCopy: false })
    await s.children[0]!.reply(helloFrom())
    await done
  })

  it('refused, versions differ: the text names both versions', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    await s.children[0]!.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    const status = await done
    expect(status.state).toBe('failed')
    expect(status.error).toBe('This Mac runs Dozer 0.1.0, Mini runs 0.2.0. Update both to the same version.')
    expect(s.children[0]!.kills).toContain('SIGTERM')
  })

  it('refused, too many clients and test copy, in a normal and in a test copy', async () => {
    const a = setup()
    let done = a.client.attach(MINI)
    await flush()
    await a.children[0]!.reply({ t: 'refused', reason: 'too many clients', appVersion: '0.1.0' })
    expect((await done).error).toBe('Mini already has 4 computers attached.')

    done = a.client.attach(MINI)
    await flush()
    await a.children[1]!.reply({ t: 'refused', reason: 'test copy', appVersion: '0.1.0' })
    expect((await done).error).toBe('Mini is a test copy.')

    const b = setup({ testCopy: true })
    done = b.client.attach(MINI)
    await flush()
    await b.children[0]!.reply({ t: 'refused', reason: 'test copy', appVersion: '0.1.0' })
    expect((await done).error).toBe('Mini is not a test copy.')
  })

  it('a spawn that throws fails with its text, ENOENT as the child error says ssh is missing', async () => {
    const s = setup({
      spawn: () => {
        throw new Error('A test copy attaches only through a fake ssh.')
      }
    })
    expect((await s.client.attach(MINI)).error).toBe('A test copy attaches only through a fake ssh.')

    const t = setup()
    const done = t.client.attach(MINI)
    await flush()
    t.children[0]!.error('ENOENT')
    expect((await done).error).toBe('ssh was not found on this Mac.')
  })

  it('the child ends first with a missing socket or a refused connection: the host does not accept other Macs', async () => {
    for (const line of ['nc: /Users/x/.dozer/remote/host.sock: No such file or directory', 'nc: connect: Connection refused']) {
      const s = setup()
      const done = s.client.attach(MINI)
      await flush()
      await s.children[0]!.stderr(`Warning: something\n${line}\n`)
      s.children[0]!.exit(1)
      const status = await done
      expect(status.error).toBe('Mini does not accept other computers. Turn on Remote access in its Settings.')
      expect(status.detail).toBe(line)
    }
  })

  it('macOS nc is silent for a missing socket and exits 1 (ssh passes it on): the host does not accept other Macs; 255 is ssh itself failing', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    s.children[0]!.exit(1)
    const status = await done
    expect(status.error).toBe('Mini does not accept other computers. Turn on Remote access in its Settings.')
    expect(status.detail).toBeNull()
  })

  it('the child ends first for another reason: Could not reach, with the last stderr line cut to 300 characters', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    await s.children[0]!.stderr(`first\n${'x'.repeat(400)}\n`)
    s.children[0]!.exit(255)
    const status = await done
    expect(status.error).toBe('Could not reach Mini.')
    expect(status.detail).toBe('x'.repeat(300))
  })

  it('exit 255 is ssh itself failing: a warning about a missing file in stderr does not read as a host that does not accept', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    await s.children[0]!.stderr('Warning: Identity file /x/id not accessible: No such file or directory.\nssh: connect to host mini port 22: Connection refused\n')
    s.children[0]!.exit(255)
    const status = await done
    expect(status.error).toBe('Could not reach Mini.')
    expect(status.detail).toBe('ssh: connect to host mini port 22: Connection refused')
  })

  it('a second attach while connecting rejects Already connecting.', async () => {
    const s = setup()
    const first = s.client.attach(MINI)
    await expect(s.client.attach({ id: 'h2', name: 'Other', target: 'u@o' })).rejects.toThrow('Already connecting.')
    await flush()
    await s.children[0]!.reply(helloFrom())
    await first
  })

  it('hello: attached, showsHost, the id is saved and the window switches once', async () => {
    const s = setup()
    await attached(s)
    expect(s.client.status()).toMatchObject({ state: 'attached', showsHost: true, hostId: 'h1', name: 'Mini', error: null, detail: null })
    expect(s.saved).toEqual(['h1'])
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
    expect(s.statuses.map((x) => x.state)).toEqual(['connecting', 'attached'])
  })

  it('attach while attached to another host detaches first, without a switch of its own, and the new host is shown', async () => {
    const s = setup()
    const first = await attached(s)
    const other: RemoteHostEntry = { id: 'h2', name: 'Other', target: 'u@o' }
    const done = s.client.attach(other)
    await flush()
    expect(first.kills).toContain('SIGTERM')
    expect(s.client.status().state).toBe('connecting')
    await s.children[1]!.reply(helloFrom('Other'))
    await done
    expect(s.client.status()).toMatchObject({ state: 'attached', hostId: 'h2', name: 'Other' })
    expect(s.onSwitch).toHaveBeenCalledTimes(2)
  })

  it('a failed attach while the window showed another host switches back to this Mac', async () => {
    const s = setup()
    await attached(s)
    const done = s.client.attach({ id: 'h2', name: 'Other', target: 'u@o' })
    await flush()
    await s.children[1]!.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    expect((await done).state).toBe('failed')
    expect(s.onSwitch).toHaveBeenCalledTimes(2)
  })
})

describe('remote client, calls and events (122d, B3.8)', () => {
  it('invoke writes an invoke frame and resolves with the result value; ok false rejects with its text', async () => {
    const s = setup()
    const c = await attached(s)
    const call = s.client.invoke('sessions:list', [1, 'a'])
    await flush()
    const frame = c.written.find((f) => f.t === 'invoke')!
    expect(frame).toMatchObject({ t: 'invoke', channel: 'sessions:list', args: [1, 'a'] })
    await c.reply({ t: 'result', id: (frame as { id: number }).id, ok: true, value: [{ id: 's' }] })
    await expect(call).resolves.toEqual([{ id: 's' }])

    const bad = s.client.invoke('sessions:start', [])
    await flush()
    const second = c.written.filter((f) => f.t === 'invoke')[1] as { id: number }
    expect(second.id).not.toBe((frame as { id: number }).id)
    const rejected = expect(bad).rejects.toThrow('boom')
    await c.reply({ t: 'result', id: second.id, ok: false, error: 'boom' })
    await rejected
  })

  it('invoke while not attached rejects Not connected', async () => {
    const s = setup()
    await expect(s.client.invoke('sessions:list', [])).rejects.toThrow('Not connected to the host.')
    const done = s.client.attach(MINI)
    await expect(s.client.invoke('sessions:list', [])).rejects.toThrow('Not connected to Mini.')
    await flush()
    await s.children[0]!.reply(helloFrom())
    await done
  })

  it('an invoke whose arguments JSON cannot hold rejects instead of throwing', async () => {
    const s = setup()
    await attached(s)
    const cyclic: Record<string, unknown> = {}
    cyclic['me'] = cyclic
    await expect(s.client.invoke('sessions:start', [cyclic])).rejects.toThrow()
  })

  it('events of class forwarded reach onEvent; local and unknown events from the host are ignored', async () => {
    const s = setup()
    const c = await attached(s)
    await c.reply({ t: 'event', event: 'session:summary', payload: { id: 's1' } })
    await c.reply({ t: 'event', event: 'app:quit-requested', payload: {} })
    await c.reply({ t: 'event', event: 'settings:changed', payload: {} })
    await c.reply({ t: 'event', event: 'made:up', payload: {} })
    expect(s.events).toEqual([['session:summary', { id: 's1' }]])
  })

  // Slice 122f (B6.1) replaces rule 9 of 122d: a lost connection is `reconnecting`, not `failed` (retries: tests/remoteReconnect.test.ts).
  it('attached, the child exits: the pending invoke rejects, the status is reconnecting, the id stays and the window does not switch', async () => {
    const s = setup()
    const c = await attached(s)
    const call = s.client.invoke('sessions:list', [])
    await flush()
    c.exit(255)
    await expect(call).rejects.toThrow('The connection to Mini was lost.')
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true, hostId: 'h1', name: 'Mini' })
    expect(s.saved).toEqual(['h1'])
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
  })

  it('a bye of the host and a bad frame count as a lost connection', async () => {
    const s = setup()
    const c = await attached(s)
    await c.reply({ t: 'bye', reason: 'host quit' })
    expect(s.client.status().state).toBe('reconnecting')
    expect(c.kills).toContain('SIGTERM')

    const t = setup()
    const d = await attached(t)
    const out = d.child.stdout as PassThrough
    out.write('not json\n')
    await flush()
    expect(t.client.status().state).toBe('reconnecting')
  })
})

describe('remote client, alive (122d, B3.9)', () => {
  it('pings every 15 s; a host that answers keeps the connection', async () => {
    const s = setup()
    const c = await attached(s)
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(20_000)
      await c.reply({ t: 'ping' })
    }
    expect(c.written.filter((f) => f.t === 'ping').length).toBeGreaterThanOrEqual(6)
    expect(s.client.status().state).toBe('attached')
  })

  it('a host silent for well over 45 s is lost; no earlier than 40 s', async () => {
    const s = setup()
    const c = await attached(s)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(s.client.status().state).toBe('attached')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.client.status()).toMatchObject({ state: 'reconnecting', showsHost: true })
    expect(c.kills).toContain('SIGTERM')
  })
})

describe('remote client, detach and stop (122d, B3.6, B3.11)', () => {
  it('detach: SIGTERM, SIGKILL after 3 s, the id is cleared, state detached, the window switches back', async () => {
    const s = setup()
    const c = await attached(s)
    const call = s.client.invoke('sessions:list', [])
    await flush()
    const status = await s.client.detach()
    expect(status).toMatchObject({ state: 'detached', showsHost: false, hostId: null, name: null })
    expect(c.kills).toEqual(['SIGTERM'])
    await expect(call).rejects.toThrow('Not connected to Mini.')
    await vi.advanceTimersByTimeAsync(4_000)
    expect(c.kills).toEqual(['SIGTERM', 'SIGKILL'])
    expect(s.saved).toEqual(['h1', null])
    expect(s.onSwitch).toHaveBeenCalledTimes(2)
  })

  it('a child that exits after SIGTERM is not killed again', async () => {
    const s = setup()
    const c = await attached(s)
    await s.client.detach()
    c.exit(0)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(c.kills).toEqual(['SIGTERM'])
  })

  it('detach from failed only clears the error; detach while detached changes nothing', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    s.children[0]!.exit(255)
    await done
    expect(s.client.status().state).toBe('failed')
    const status = await s.client.detach()
    expect(status).toMatchObject({ state: 'detached', error: null, detail: null })
    expect(s.onSwitch).not.toHaveBeenCalled()
    expect((await s.client.detach()).state).toBe('detached')
  })

  it('detach while connecting ends the attempt', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    const status = await s.client.detach()
    expect(status.state).toBe('detached')
    expect((await done).state).toBe('detached')
    expect(s.children[0]!.kills).toContain('SIGTERM')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.client.status().state).toBe('detached')
  })

  it('stop ends the child but keeps the stored id', async () => {
    const s = setup()
    const c = await attached(s)
    const stopped = s.client.stop()
    expect(c.kills).toEqual(['SIGTERM'])
    c.exit(0)
    await stopped
    expect(s.saved).toEqual(['h1'])
  })

  it('stop with a child that never exits resolves after SIGKILL', async () => {
    const s = setup()
    const c = await attached(s)
    const stopped = s.client.stop()
    await vi.advanceTimersByTimeAsync(4_000)
    await stopped
    expect(c.kills).toEqual(['SIGTERM', 'SIGKILL'])
  })

  it('localWaiting is part of every status', async () => {
    const s = setup({ localWaiting: () => 2 })
    expect(s.client.status().localWaiting).toBe(2)
    expect(s.client.status().supported).toBe(true)
  })
})

describe('the name a host announces (258b, B4.9)', () => {
  it('is cleaned', async () => {
    const s = setup()
    const done = s.client.attach(MINI)
    await flush()
    await s.children[0]!.reply(helloFrom(' Mac\nmini\u0007 '))
    await done
    expect(s.client.announced()).toBe('Macmini')
  })
})

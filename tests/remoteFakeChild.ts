import { PassThrough } from 'node:stream'
import { vi } from 'vitest'
import { createRemoteClient, type RemoteClient, type RemoteClientDeps, type SshChild } from '../src/main/remote/client'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry, type RemoteStatus } from '../src/shared/remote'

/** Slice 122f test helper: a fake ssh child and a client wired to it, shared by the reconnect, catch-up and start tests. */
export const MINI: RemoteHostEntry = { id: 'h1', name: 'Mini', target: 'test@mini' }
export const flush = (): Promise<void> => new Promise((r) => setImmediate(r))

export interface FakeChild {
  child: SshChild
  written: RemoteFrame[]
  kills: string[]
  reply(frame: RemoteFrame): Promise<void>
  exit(code?: number | null): void
}

export function fakeChild(): FakeChild {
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
    exit: (code = 255) => listeners.exit.forEach((l) => l(code))
  }
}

export const helloFrom = (name = 'Mini'): RemoteFrame => ({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: '0.1.0', name, testCopy: false })

export interface Setup {
  client: RemoteClient
  children: FakeChild[]
  statuses: RemoteStatus[]
  /** Everything the client reported, in order: `event:<name>` for onEvent, `status:<state>` for onStatus. */
  log: string[]
  events: Array<[string, unknown]>
  saved: Array<string | null>
  onSwitch: ReturnType<typeof vi.fn>
  spawn: ReturnType<typeof vi.fn>
}

export function setup(over: Partial<RemoteClientDeps> = {}): Setup {
  const children: FakeChild[] = []
  const statuses: RemoteStatus[] = []
  const events: Array<[string, unknown]> = []
  const saved: Array<string | null> = []
  const log: string[] = []
  const onSwitch = vi.fn(() => void log.push('switch'))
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
    onEvent: (e, p) => {
      events.push([e, p])
      log.push(`event:${e}`)
    },
    onStatus: (s) => {
      statuses.push(s)
      log.push(`status:${s.state}`)
    },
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
  return { client, children, statuses, events, saved, onSwitch, spawn, log }
}

export async function attached(s: Setup, host: RemoteHostEntry = MINI): Promise<FakeChild> {
  const done = s.client.attach(host)
  await flush()
  const c = s.children[s.children.length - 1]!
  await c.reply(helloFrom(host.name))
  await done
  return c
}

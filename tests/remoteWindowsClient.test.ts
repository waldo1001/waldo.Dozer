import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRemoteClient, type SshChild } from '../src/main/remote/client'
import { remoteClientSupported } from '../src/main/remote/clientPlatform'
import { remoteSupported } from '../src/main/remote/hostInstance'
import { createInline } from '../src/main/remote/inline'
import { sshBinary, sshEnv, WINDOWS_SSH_ENV_NAMES } from '../src/main/remote/ssh'
import { createRemoteWatch } from '../src/main/remote/watch'
// @ts-expect-error the transport probe is plain JavaScript without typings
import { WINDOWS_SSH_ENV_NAMES as PROBE_NAMES } from '../scripts/probe-remote-transport.mjs'
import type { RemoteHostEntry } from '../src/shared/remote'
import { fakeChild, flush } from './remoteFakeChild'

/** Slice 149b: the Windows client, pure on every platform. */
const MINI: RemoteHostEntry = { id: 'a', name: 'Mini', target: 'test@mini' }
const NAMES = ['HOME', 'USER', 'SSH_AUTH_SOCK', 'LANG', 'PATH', ...WINDOWS_SSH_ENV_NAMES]
const env = (): NodeJS.ProcessEnv => {
  const e: NodeJS.ProcessEnv = {}
  for (const n of NAMES) e[n] = `v-${n}`
  e['ANTHROPIC_API_KEY'] = 'k'
  e['CLAUDE_CODE_OAUTH_TOKEN'] = 't'
  e['GH_TOKEN'] = 'g'
  e['TEMP'] = 'x'
  return e
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('client gate and ssh (149b B2-B4)', () => {
  it('remoteClientSupported: darwin and win32, not linux; the host gate stays darwin only', () => {
    expect(remoteClientSupported('darwin')).toBe(true)
    expect(remoteClientSupported('win32')).toBe(true)
    expect(remoteClientSupported('linux')).toBe(false)
    expect(remoteSupported('win32')).toBe(false)
  })

  it('sshBinary on win32 is the OpenSSH of System32, never PATH', () => {
    expect(sshBinary({ SystemRoot: 'D:\\Win' }, false, 'win32')).toBe('D:\\Win\\System32\\OpenSSH\\ssh.exe')
    expect(sshBinary({ PATH: 'C:\\Git\\usr\\bin' }, false, 'win32')).toBe('C:\\Windows\\System32\\OpenSSH\\ssh.exe')
    expect(sshBinary({}, false, 'darwin')).toBe('ssh')
  })

  it('a test copy keeps CLAUNES_REMOTE_SSH on win32', () => {
    expect(sshBinary({ CLAUNES_REMOTE_SSH: 'X:\\f.exe' }, true, 'win32')).toBe('X:\\f.exe')
    expect(sshBinary({}, true, 'win32')).toBeNull()
  })

  it("sshEnv(e, undefined, 'win32') holds the 12 names and no secret", () => {
    const e = env()
    const out = sshEnv(e, undefined, 'win32')
    expect(Object.keys(out).sort()).toEqual([...NAMES].sort())
    expect(out['ANTHROPIC_API_KEY']).toBeUndefined()
    expect(out['PATH']).toBe(e['PATH'])
  })

  it('sshEnv on darwin: the five names only', () => {
    const out = sshEnv(env(), '/login/path', 'darwin')
    expect(Object.keys(out).sort()).toEqual(['HOME', 'LANG', 'PATH', 'SSH_AUTH_SOCK', 'USER'])
    expect(out['PATH']).toBe('/login/path')
    expect(out['SystemRoot']).toBeUndefined()
  })

  it('the name list equals the probe script list', () => {
    expect([...WINDOWS_SSH_ENV_NAMES]).toEqual(PROBE_NAMES)
  })
})

describe('texts of the client (149b B6)', () => {
  function clientWith(device?: 'PC'): { client: ReturnType<typeof createRemoteClient>; children: ReturnType<typeof fakeChild>[]; errorOf(i: number, code: string): void } {
    const children: ReturnType<typeof fakeChild>[] = []
    const errors: Array<Array<(a: unknown) => void>> = []
    const client = createRemoteClient({
      spawn: () => {
        const c = fakeChild()
        children.push(c)
        const list: Array<(a: unknown) => void> = []
        errors.push(list)
        const child: SshChild = { ...c.child, on: (event, listener) => (event === 'error' ? void list.push(listener) : c.child.on(event, listener)) }
        return child
      },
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
      now: () => Date.now(),
      ...(device ? { device } : {})
    })
    return { client, children, errorOf: (i, code) => errors[i]!.forEach((l) => l(Object.assign(new Error(code), { code }))) }
  }

  it('a missing ssh reads PC on a PC, Mac otherwise', async () => {
    const pc = clientWith('PC')
    const a = pc.client.attach(MINI)
    await flush()
    pc.errorOf(0, 'ENOENT')
    expect((await a).error).toBe('ssh was not found on this PC. Turn on OpenSSH Client in Settings, System, Optional features.')
    const mac = clientWith()
    const b = mac.client.attach(MINI)
    await flush()
    mac.errorOf(0, 'ENOENT')
    expect((await b).error).toBe('ssh was not found on this Mac.')
  })

  it('versions differ names this PC', async () => {
    const pc = clientWith('PC')
    const a = pc.client.attach(MINI)
    await flush()
    await pc.children[0]!.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    expect((await a).error).toBe('This PC runs Claunes 0.1.0, Mini runs 0.2.0. Update both to the same version.')
  })

  it('the watch: group This PC, and the full refusal says This PC', async () => {
    const children: ReturnType<typeof fakeChild>[] = []
    const fulls: Array<[string, string | null]> = []
    const watch = createRemoteWatch({
      spawn: () => {
        const c = fakeChild()
        children.push(c)
        return c.child
      },
      appVersion: '0.1.0',
      name: 'laptop',
      testCopy: false,
      setTimer: (fn, ms) => {
        const t = setTimeout(fn, ms)
        return () => clearTimeout(t)
      },
      now: () => Date.now(),
      onChange: () => undefined,
      onFull: (_h, state, error) => void fulls.push([state, error]),
      device: 'PC'
    })
    watch.sync([MINI], null)
    await flush()
    expect(watch.groups([])[0]).toMatchObject({ hostId: null, name: 'This PC' })
    watch.setFull('a')
    await flush()
    const full = children[children.length - 1]!
    await full.reply({ t: 'refused', reason: 'versions differ', appVersion: '0.2.0' })
    expect(fulls.some(([, e]) => e !== null && e.startsWith('This PC runs Claunes'))).toBe(true)
  })

  it('inline names This PC', () => {
    const states: Array<{ name?: string }> = []
    const inline = createInline({
      watch: { setFull: vi.fn(), invoke: vi.fn(async () => undefined) },
      hostName: () => 'Mini',
      emit: (s) => void states.push(s as { name?: string }),
      send: () => undefined,
      shownHostId: () => 'a',
      device: 'PC'
    })
    inline.set({ hostId: null, sessionId: 's' })
    expect(states[states.length - 1]!.name).toBe('This PC')
  })
})

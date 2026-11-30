import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRemoteHost, type RemoteHost, type RemoteHostDeps } from '../src/main/remote/host'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

// Remote access is Mac-only (slice 122 P23): the host socket needs POSIX modes 0700/0600. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

const folders: string[] = []
const hosts: RemoteHost[] = []
afterEach(async () => {
  for (const h of hosts.splice(0)) await h.stop()
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const tmp = (): string => {
  const dir = mkdtempSync('/tmp/claunes-rs-')
  folders.push(dir)
  return dir
}
function make(socketPath: string): RemoteHost {
  const deps: RemoteHostDeps = { socketPath, appVersion: '0.2.0', name: 'mini', testCopy: false, dispatch: async () => undefined, classOf, eventClassOf, onClients: vi.fn(), now: () => Date.now() }
  const host = createRemoteHost(deps)
  hosts.push(host)
  return host
}
const mode = (path: string): number => statSync(path).mode & 0o777

describe.skipIf(macOnly)('remote host socket (122c, B2.3)', () => {
  it('start makes the folder 0700 and the socket 0600; stop removes the socket file', async () => {
    const dir = tmp()
    const socketPath = join(dir, 'remote', 'host.sock')
    const host = make(socketPath)
    await host.start()
    expect(mode(join(dir, 'remote'))).toBe(0o700)
    expect(mode(socketPath)).toBe(0o600)
    expect(statSync(socketPath).isSocket()).toBe(true)
    await host.stop()
    expect(existsSync(socketPath)).toBe(false)
  })

  it('a folder that exists with a wider mode is made 0700', async () => {
    const dir = tmp()
    mkdirSync(join(dir, 'remote'), { mode: 0o755 })
    chmodSync(join(dir, 'remote'), 0o755)
    const host = make(join(dir, 'remote', 'host.sock'))
    await host.start()
    expect(mode(join(dir, 'remote'))).toBe(0o700)
  })

  it('a second host on the path is refused and the first keeps serving', async () => {
    const dir = tmp()
    const socketPath = join(dir, 'remote', 'host.sock')
    await make(socketPath).start()
    await expect(make(socketPath).start()).rejects.toThrow('Another copy already serves on this folder.')
    await new Promise<void>((resolve, reject) => {
      const c = net.connect(socketPath, () => (c.destroy(), resolve()))
      c.on('error', reject)
    })
    expect(existsSync(socketPath)).toBe(true)
  })

  it('a leftover socket file of a dead server is replaced', async () => {
    const dir = tmp()
    const socketPath = join(dir, 'remote', 'host.sock')
    mkdirSync(join(dir, 'remote'), { mode: 0o700 })
    // a real stale socket: a server process that was killed, whose file stays behind
    spawnSync(process.execPath, ['-e', `const n=require('net');const s=n.createServer();s.listen(process.argv[1],()=>process.kill(process.pid,'SIGKILL'))`, socketPath], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
    expect(statSync(socketPath).isSocket()).toBe(true)
    const host = make(socketPath)
    await host.start()
    expect(mode(socketPath)).toBe(0o600)
  })

  it('a path of 104 bytes is too long, 103 is fine', async () => {
    const base = tmp()
    const make104 = (len: number): string => {
      const prefix = join(base, 'remote') + '/'
      return prefix + 'a'.repeat(len - Buffer.byteLength(prefix) - '.sock'.length) + '.sock'
    }
    const long = make104(104)
    expect(Buffer.byteLength(long)).toBe(104)
    await expect(make(long).start()).rejects.toThrow('The path of the socket is too long.')
    expect(existsSync(join(base, 'remote'))).toBe(false)
    const ok = make104(103)
    expect(Buffer.byteLength(ok)).toBe(103)
    await make(ok).start()
  })

  it('start twice on one host is a no-op, stop twice is fine', async () => {
    const dir = tmp()
    const host = make(join(dir, 'remote', 'host.sock'))
    await host.start()
    await host.start()
    await host.stop()
    await host.stop()
  })
})

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRemoteHost, type RemoteHost, type RemoteHostDeps } from '../src/main/remote/host'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'
import { spaceOriginKey } from '../src/main/spaces/origin'
import { REMOTE_PROTOCOL, type RemoteFrame } from '../src/shared/remote'
import type { SessionSummary } from '../src/shared/contracts'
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

const CLAUNES = summary({ id: 'c1', status: 'idle' })

async function startHost(extra: Partial<RemoteHostDeps> = {}): Promise<{ host: RemoteHost; path: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-ho-'))
  folders.push(dir)
  const path = join(dir, 'host.sock')
  const host = createRemoteHost({
    socketPath: path,
    appVersion: '0.1.0',
    name: 'Mini',
    testCopy: false,
    dispatch: async (channel) => {
      if (channel === 'sessions:listOpen') return { sessions: [CLAUNES], more: 0 }
      if (channel === 'sessions:list') return [CLAUNES]
      throw new Error(`no ${channel}`)
    },
    classOf,
    eventClassOf,
    onClients: () => undefined,
    now: () => Date.now(),
    ...extra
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
async function invoke(peer: Peer, channel: string): Promise<{ ok: boolean; value?: unknown }> {
  const id = nextId++
  peer.send({ t: 'invoke', id, channel, args: [] })
  return (await peer.next((f) => f.t === 'result' && f.id === id)) as { ok: boolean; value?: unknown }
}

const tag = (s: SessionSummary): SessionSummary => ({ ...s, originKey: 'k' })

describe.skipIf(macOnly)('the host decorates what a watch client sees (134a, P5)', () => {
  it('H1 sessions:listOpen carries originKey', async () => {
    const { path } = await startHost({ decorate: tag })
    const peer = await connect(path, 'watch')
    const result = await invoke(peer, 'sessions:listOpen')
    expect(result.ok).toBe(true)
    const value = result.value as { sessions: SessionSummary[]; more: number }
    expect(value.more).toBe(0)
    expect(value.sessions[0]?.originKey).toBe('k')
  })

  it('H2 session:summary of a Claunes session carries originKey; an imported one is left alone', async () => {
    const { host, path } = await startHost({ decorate: tag })
    const peer = await connect(path, 'watch')
    host.send('session:summary', CLAUNES)
    const event = (await peer.next((f) => f.t === 'event')) as { payload: SessionSummary }
    expect(event.payload.originKey).toBe('k')
    const attached = await connect(path)
    host.send('session:summary', summary({ id: 'i1', origin: 'import', status: 'done' }))
    const imported = (await attached.next((f) => f.t === 'event' && (f.payload as { id?: string }).id === 'i1')) as { payload: SessionSummary }
    expect(imported.payload.originKey).toBeUndefined()
  })

  it('H3 a decorate that throws leaves the answer and the event as they are', async () => {
    const { host, path } = await startHost({
      decorate: () => {
        throw new Error('boom')
      }
    })
    const peer = await connect(path, 'watch')
    const result = await invoke(peer, 'sessions:listOpen')
    expect(result.ok).toBe(true)
    const value = result.value as { sessions: SessionSummary[] }
    expect(value.sessions[0]?.id).toBe('c1')
    expect(value.sessions[0]?.originKey).toBeUndefined()
    host.send('session:summary', CLAUNES)
    const event = (await peer.next((f) => f.t === 'event')) as { payload: SessionSummary }
    expect(event.payload.id).toBe('c1')
    expect(event.payload.originKey).toBeUndefined()
  })

  it('H4 sessions:list over a full client is not decorated', async () => {
    const { path } = await startHost({ decorate: tag })
    const peer = await connect(path)
    const result = await invoke(peer, 'sessions:list')
    expect(result.ok).toBe(true)
    const list = result.value as SessionSummary[]
    expect(list).toHaveLength(1)
    expect(list[0]?.originKey).toBeUndefined()
  })

  it('H5 no frame holds the credentials of the repo origin, end to end with spaceOriginKey', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'claunes-hr-'))
    folders.push(repo)
    mkdirSync(join(repo, '.git'))
    writeFileSync(join(repo, '.git', 'config'), '[remote "origin"]\n\turl = https://u:secret@github.com/a/B.git\n')
    const { host, path } = await startHost({ decorate: (s) => ({ ...s, originKey: spaceOriginKey(s.projectPath) }) })
    // dispatch answers with the temp repo as the session's folder
    const peer = await connect(path, 'watch')
    host.send('session:summary', summary({ id: 'c9', projectPath: repo }))
    await peer.next((f) => f.t === 'event')
    const event = peer.frames.find((f) => f.t === 'event') as { payload: SessionSummary }
    expect(event.payload.originKey).toBe('github.com/a/b')
    expect(JSON.stringify(peer.frames)).not.toContain('secret')
  })
})

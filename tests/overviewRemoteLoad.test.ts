import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Slice 126b: the attached view's first load. The load logic is the extracted helper src/renderer/src/overview/overviewLoad.ts, driven
// through a fake api (the pattern of tests/remoteWatchEvents.test.ts); the JSX files get source checks (no browser in npm test).
const fake = vi.hoisted(() => {
  type Call = { resolve: (v: unknown) => void; reject: (e: Error) => void }
  const state = {
    listeners: {} as Record<string, Array<(payload: unknown) => void>>,
    list: [] as Call[],
    folder: [] as Call[],
    diag: [] as Call[]
  }
  const pending = (into: Call[]) => () =>
    new Promise<unknown>((resolve, reject) => {
      into.push({ resolve, reject })
    })
  const api = {
    on: (event: string, handler: (payload: unknown) => void) => {
      ;(state.listeners[event] ??= []).push(handler)
      return () => {
        state.listeners[event] = (state.listeners[event] ?? []).filter((h) => h !== handler)
      }
    },
    sessions: { list: pending(state.list), chatFolder: pending(state.folder) },
    diagnostics: { get: pending(state.diag) }
  }
  return { state, api }
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: fake.api }))

import type { SessionSummary } from '../src/shared/contracts'
import { isListedSession, startOverviewLoad } from '../src/renderer/src/overview/overviewLoad'
import { useTrashedAt } from '../src/renderer/src/spaces/useTrashedAt'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const summary = (id: string): SessionSummary => ({ id }) as SessionSummary
const status = (state: string): unknown => ({ supported: true, state, showsHost: true, hostId: 'h', name: 'Mini', error: null, detail: null, localWaiting: 0 })
const emit = (event: string, payload: unknown): void => (fake.state.listeners[event] ?? []).forEach((l) => l(payload))
const tick = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

function run() {
  const log = { starts: 0, lists: [] as SessionSummary[][], errors: [] as string[], folders: [] as string[], fakeSdk: [] as boolean[] }
  const loader = startOverviewLoad({
    onStart: () => void log.starts++,
    onList: (l) => void log.lists.push(l),
    onListError: (m) => void log.errors.push(m),
    onChatFolder: (f) => void log.folders.push(f),
    onFakeSdk: (b) => void log.fakeSdk.push(b)
  })
  return { log, loader }
}

beforeEach(() => {
  fake.state.listeners = {}
  fake.state.list.length = 0
  fake.state.folder.length = 0
  fake.state.diag.length = 0
})

describe('the overview load (126b, P6 P7)', () => {
  it('a rejected list sets loadError and is taken again on attached', async () => {
    const { log } = run()
    expect(fake.state.list).toHaveLength(1)
    fake.state.list[0]!.reject(new Error('The answer is too large.'))
    await tick()
    expect(log.errors).toEqual(['The answer is too large.'])
    expect(log.lists).toHaveLength(0)
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
    fake.state.list[1]!.resolve([summary('a'), summary('b')])
    await tick()
    expect(log.lists).toHaveLength(1)
    expect(log.lists[0]!.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('a list that is still on its way is taken again when attached returns, and only the newest answer counts', async () => {
    const { log } = run()
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
    fake.state.list[1]!.resolve([summary('new')])
    fake.state.list[0]!.resolve([summary('old')])
    await tick()
    expect(log.lists.map((l) => l.map((s) => s.id))).toEqual([['new']])
  })

  it('a second attached in a row does not reload, while loading', async () => {
    run()
    emit('remote:status', status('attached'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(1)
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
    emit('remote:status', status('attached'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
  })

  it('a second attached in a row does not reload, while failed', async () => {
    const { log } = run()
    fake.state.list[0]!.reject(new Error('The answer is too large.'))
    await tick()
    emit('remote:status', status('attached'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(1)
    expect(log.errors).toEqual(['The answer is too large.'])
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
    fake.state.list[1]!.reject(new Error('The answer is too large.'))
    await tick()
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
  })

  it('a loaded list is not taken again on attached', async () => {
    const { log } = run()
    fake.state.list[0]!.resolve([summary('a')])
    await tick()
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(1)
    expect(log.lists).toHaveLength(1)
  })

  it('reload takes the list, chat folder and diagnostics again; stop ends the subscription', async () => {
    const { loader } = run()
    loader.reload()
    expect(fake.state.list).toHaveLength(2)
    expect(fake.state.folder).toHaveLength(2)
    expect(fake.state.diag).toHaveLength(2)
    loader.stop()
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.list).toHaveLength(2)
  })

  it('a rejected chatFolder keeps a known folder', async () => {
    const { log, loader } = run()
    fake.state.folder[0]!.resolve('/chat-cwd')
    await tick()
    loader.reload()
    fake.state.folder[1]!.reject(new Error('Not connected to Mini.'))
    await tick()
    expect(log.folders).toEqual(['/chat-cwd'])
  })

  it('a rejected chatFolder that was never known sets the empty folder', async () => {
    const { log } = run()
    fake.state.folder[0]!.reject(new Error('boom'))
    await tick()
    expect(log.folders).toEqual([''])
  })

  it('a rejected diagnostics call changes nothing and throws nothing', async () => {
    const { log } = run()
    fake.state.diag[0]!.reject(new Error('boom'))
    await tick()
    expect(log.fakeSdk).toEqual([])
  })
})

describe('app:select-session (126b, P6)', () => {
  it('an unknown id is not opened', () => {
    expect(isListedSession([summary('a')], 'zzz')).toBe(false)
    expect(isListedSession([], 'a')).toBe(false)
  })
  it('a listed id is opened', () => {
    expect(isListedSession([summary('a'), summary('b')], 'b')).toBe(true)
  })
  it('the provider only selects through the check', () => {
    const provider = src('overview/OverviewProvider.tsx')
    const at = provider.indexOf("api.on('app:select-session'")
    const handler = provider.slice(at, provider.indexOf('const load = startOverviewLoad', at))
    expect(handler).toContain('isListedSession(')
    expect(handler).toContain('selectSession(sessionId)')
  })
})

describe('a rejected trashedAt (126b)', () => {
  it('stays undefined, so nothing is shown', () => {
    const hook = src('spaces/useTrashedAt.ts')
    expect(hook).not.toMatch(/\(\)\s*=>\s*live\s*&&\s*setAnswer\(\{[^}]*at:\s*null/)
    expect(typeof useTrashedAt).toBe('function')
    const rejection = /\(\)\s*=>[^\n]*/.exec(hook.slice(hook.indexOf('api.sessions.trashedAt')))?.[0] ?? ''
    expect(rejection).not.toContain('setAnswer')
  })
})

describe('the views (126b, P5 P7)', () => {
  it('WorkspaceRoute renders nothing while the list is not loaded', () => {
    const route = src('workspace/WorkspaceRoute.tsx')
    const body = route.slice(route.indexOf('export function WorkspaceRoute'))
    expect(body).toContain('listLoaded')
    expect(body.indexOf('listLoaded')).toBeLessThan(body.indexOf('routeTarget('))
    expect(body.indexOf('listLoaded')).toBeLessThan(body.indexOf('useTrashedAt('))
    expect(body).toMatch(/if \(waiting\) return <><\/>/)
  })

  it('HostSwitch shows the loading and the error line with Try again', () => {
    const sw = src('remote/HostSwitch.tsx')
    expect(sw).toContain('Loading sessions of ${')
    expect(sw).toContain('Could not load the sessions of ${')
    expect(sw).toContain('Try again')
    expect(sw).toContain('reloadOverview')
    expect(sw).toContain('status.showsHost')
    expect(src('remote/remote.css')).toContain('.host-switch-retry')
  })

  it('OverviewProvider exposes listLoaded, loadError and reloadOverview', () => {
    const provider = src('overview/OverviewProvider.tsx')
    expect(provider).toMatch(/listLoaded: boolean/)
    expect(provider).toMatch(/loadError: string \| null/)
    expect(provider).toMatch(/reloadOverview\(\): void/)
    expect(provider).toContain('startOverviewLoad(')
  })
})

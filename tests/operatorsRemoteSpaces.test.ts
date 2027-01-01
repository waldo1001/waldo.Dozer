import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reachAppend, sameSpace } from '../src/shared/operatorReach'
import { createOperatorService, forgetComputer } from '../src/main/operators/service'
import { registerRemote } from '../src/main/ipc/remote'
import { OperatorStore } from '../src/main/operators/store'
import { remoteSpaceRows, whenChanged } from '../src/shared/remoteLinks'
import type { LinkComputer } from '../src/shared/remoteLinks'
import { eventClassOf } from '../src/shared/remoteClasses'
import { makeWorld, type World } from './reachHelpers'

// Slice 258g (B10.1, B10.7): an operator's spaces may be on another computer; what the window is told about the computers.

// The window side of `remote.removeHost` is faked: no Electron, no hosts file, no connection.
const ipc = vi.hoisted(() => ({
  hosts: [] as Array<{ id: string; name: string; target: string }>,
  store: null as unknown,
  log: [] as string[],
  group: {} as Record<string, (...args: never[]) => Promise<unknown>>
}))
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/ipc/registry', () => ({
  emitEvent: (_windows: unknown, event: string) => ipc.log.push(event),
  registerGroup: (_name: string, group: typeof ipc.group) => (ipc.group = group)
}))
vi.mock('../src/main/operators/instance', () => ({ operatorStore: () => ipc.store }))
vi.mock('../src/main/remote/clientInstance', () => ({
  remoteHosts: () => ipc.hosts,
  removeRemoteHost: async (id: string) => {
    ipc.log.push('host removed')
    return (ipc.hosts = ipc.hosts.filter((h) => h.id !== id))
  }
}))
vi.mock('../src/main/remote/hostInstance', () => ({}))
vi.mock('../src/main/remote/peersInstance', () => ({ onComputersChanged: () => undefined, peersChanged: () => undefined, remoteLinks: () => ({}) }))
vi.mock('../src/main/remote/watchInstance', () => ({ syncRemoteWatch: () => undefined }))
vi.mock('../src/main/remote/operators', () => ({}))

let w: World
beforeEach(async () => {
  w = await makeWorld()
})
afterEach(() => w.close())

const spaces = () => w.current().spaces ?? []
const brief = () => spaces().map((s) => `${s.path === w.alpha ? 'alpha' : s.path}@${s.computer ?? '-'}:${s.alwaysAllow}`)
const errorOf = (r: { ok: boolean; error?: string }): string | undefined => (r.ok ? undefined : r.error)

describe('spaces of another computer (B10.1)', () => {
  it('the same path here and on Mini are two entries; the same pair twice is a duplicate', async () => {
    expect((await w.service.addSpace('op1', w.alpha)).ok).toBe(true)
    expect((await w.service.addSpace('op1', w.alpha, 'Mini')).ok).toBe(true)
    expect(brief()).toEqual(['alpha@-:false', 'alpha@Mini:false'])
    expect(errorOf(await w.service.addSpace('op1', `${w.alpha}/`, 'mini'))).toBe('Tank already has this space.')
    expect(errorOf(await w.service.addSpace('op1', w.alpha))).toBe('Tank already has this space.')
    expect((await w.service.addSpace('op1', w.alpha, 'Other')).ok).toBe(true)
  })

  it('a space of another computer needs no space here', async () => {
    expect((await w.service.addSpace('op1', '/nowhere/web', 'Mini')).ok).toBe(true)
    expect(spaces()[0]).toMatchObject({ path: '/nowhere/web', computer: 'Mini', alwaysAllow: false })
    expect(errorOf(await w.service.addSpace('op1', '/nowhere/web'))).toBe('That folder is not one of your spaces.')
  })

  it('a path here is not covered by the entry of another computer, nor the other way round', async () => {
    await w.service.addSpace('op1', w.alpha, 'Mini')
    expect(errorOf(await w.service.removeSpace('op1', w.alpha))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.alpha, true))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.alpha, true, 'Other'))).toBe('Tank does not have this space.')
    await w.service.addSpace('op1', w.beta)
    expect(errorOf(await w.service.removeSpace('op1', w.beta, 'Mini'))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.beta, true, 'Mini'))).toBe('Tank does not have this space.')
    expect(spaces().map((s) => s.alwaysAllow)).toEqual([false, false])
  })

  it('set always allow and remove act on the exact pair', async () => {
    await w.service.addSpace('op1', w.alpha)
    await w.service.addSpace('op1', w.alpha, 'Mini')
    await w.service.setAlwaysAllow('op1', w.alpha, true, 'mini')
    expect(brief()).toEqual(['alpha@-:false', 'alpha@Mini:true'])
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    await w.service.setAlwaysAllow('op1', w.alpha, false, 'Mini')
    expect(brief()).toEqual(['alpha@-:true', 'alpha@Mini:false'])
    await w.service.removeSpace('op1', w.alpha, 'Mini')
    expect(brief()).toEqual(['alpha@-:true'])
  })

  it('both kinds count in the limit of 20', async () => {
    await w.service.addSpace('op1', w.alpha)
    for (let i = 0; i < 19; i++) expect((await w.service.addSpace('op1', `/r/${i}`, 'Mini')).ok).toBe(true)
    expect(errorOf(await w.service.addSpace('op1', '/r/x', 'Mini'))).toBe('An operator can have 20 spaces at most.')
    expect(errorOf(await w.service.addSpace('op1', w.beta))).toBe('An operator can have 20 spaces at most.')
  })

  it('an entry saved before this part keeps meaning this computer, also after a save', async () => {
    await w.service.addSpace('op1', w.alpha)
    await w.service.addSpace('op1', w.beta, 'Mini')
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    const file = join(w.home, 'operators.json')
    const again = new OperatorStore(file).get('op1')!
    expect(again.spaces!.map((s) => s.computer)).toEqual([undefined, 'Mini'])
    expect(sameSpace(again.spaces![0]!, w.alpha)).toBe(true)
    expect(sameSpace(again.spaces![0]!, w.alpha, 'Mini')).toBe(false)
  })

  it('a computer or a path that cannot be shown is refused; computer null is this computer', async () => {
    for (const [path, computer] of [['/a\nb', 'Mini'], ['/a\u202eb', 'Mini'], [`/${'a'.repeat(1001)}`, 'Mini'], ['/ok', 'Mi\u0007ni'], ['/ok', 'x'.repeat(41)]] as const) {
      expect((await w.service.addSpace('op1', path, computer)).ok).toBe(false)
    }
    await expect(w.service.addSpace('op1', '/ok', 5 as never)).rejects.toThrow('Invalid computer')
    expect(spaces()).toEqual([])
    expect((await w.service.addSpace('op1', w.alpha, null as never)).ok).toBe(true)
    expect(spaces()[0]).not.toHaveProperty('computer')
  })

  it('the reach block of the prompt names the computer', () => {
    const text = reachAppend([
      { path: '/x/web', alwaysAllow: false, addedAt: '' },
      { path: '/x/web', alwaysAllow: true, addedAt: '', computer: 'Mini' }
    ])
    expect(text).toContain('- web (/x/web)\n- web (/x/web) on Mini, always allowed')
  })

  it('the service of the running app and of a test are the same code', () => {
    expect(typeof createOperatorService).toBe('function')
  })
})

describe('remote.linkSpaces and remote:link-computers (B10.7)', () => {
  it('reads the rows of links:spaces and drops what cannot be shown', () => {
    const answer = {
      text: 'x',
      isError: false,
      rows: [{ name: 'web', path: '/w', profile: 'p' }, { name: 'bad\u202e', path: '/b' }, { name: 'nl', path: '/a\nb' }, { name: 5, path: '/c' }, null, { name: 'long', path: `/${'a'.repeat(1001)}` }]
    }
    expect(remoteSpaceRows(answer)).toEqual([{ name: 'web', path: '/w' }])
    expect(remoteSpaceRows({ rows: Array.from({ length: 80 }, (_, i) => ({ name: 'n', path: `/${i}` })) })).toHaveLength(50)
    expect(() => remoteSpaceRows({ text: 'Linked sessions are not available.', isError: true })).toThrow('Linked sessions are not available.')
    expect(() => remoteSpaceRows(null)).toThrow('The answer could not be read.')
  })

  it('tells only a list that really changed', () => {
    let list: LinkComputer[] = [{ name: 'Mini', connected: false, note: null }]
    const listener = vi.fn()
    const check = whenChanged(() => list, listener)
    check()
    expect(listener).not.toHaveBeenCalled()
    list = [{ name: 'Mini', connected: true, note: null }]
    check()
    check()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(list)
  })

  it('the event stays on this computer', () => {
    expect(eventClassOf('remote:link-computers')).toBe('local')
  })
})

describe('how the spaces are stored (waldo: store them separately)', () => {
  const file = () => join(w.home, 'operators.json')
  type Stored = { spaces?: Array<{ path: string; computer?: string; alwaysAllow: boolean }>; remoteSpaces?: Array<{ computer?: string }> }
  const stored = (): Stored => (JSON.parse(readFileSync(file(), 'utf8')) as { operators: Stored[] }).operators[0]!
  const names = (list: Array<{ computer?: string; alwaysAllow: boolean }>) => list.map((s) => `${s.computer ?? '-'}:${s.alwaysAllow}`)

  it('no entry with a computer is under the old key, so the old shape reads only the spaces of this computer', async () => {
    await w.service.addSpace('op1', w.alpha, 'Mini')
    await w.service.addSpace('op1', w.alpha)
    await w.service.setAlwaysAllow('op1', w.alpha, true, 'Mini')
    expect(names(stored().spaces!)).toEqual(['-:false'])
    expect(stored().spaces!.some((s) => 'computer' in s)).toBe(false)
    expect(names(stored().remoteSpaces as never)).toEqual(['Mini:true'])
  })

  it('save and load keep both kinds, with alwaysAllow, in the order they were added', async () => {
    let t = 0
    const add = async (path: string, computer?: string) => {
      await w.service.addSpace('op1', path, computer)
      const spaces = w.current().spaces!
      w.store.patch('op1', { spaces: spaces.map((s, i) => (i === spaces.length - 1 ? { ...s, addedAt: `2026-01-01T00:00:0${t++}.000Z` } : s)) })
    }
    await add(w.alpha, 'Mini')
    await add(w.beta)
    await add('/r/web', 'Mini')
    await w.service.setAlwaysAllow('op1', w.alpha, true, 'Mini')
    await w.service.setAlwaysAllow('op1', w.beta, true)
    const again = new OperatorStore(file()).get('op1')!
    expect(again.spaces).toEqual(w.current().spaces)
    expect(names(again.spaces!)).toEqual(['Mini:true', '-:true', 'Mini:false'])
    expect(again).not.toHaveProperty('remoteSpaces')
  })

  it('a record saved before this part loads as it is, and the file is not written again', () => {
    const old = JSON.stringify({ version: 1, operators: [{ ...w.current(), spaces: [{ path: w.alpha, alwaysAllow: true, addedAt: 'x' }] }] })
    writeFileSync(file(), old)
    expect(new OperatorStore(file()).get('op1')!.spaces).toEqual([{ path: w.alpha, alwaysAllow: true, addedAt: 'x' }])
    expect(readFileSync(file(), 'utf8')).toBe(old)
  })

  it('an entry with a computer found under the old key (a test copy of this branch) is moved to the new one', () => {
    const spaces = [
      { path: w.alpha, alwaysAllow: false, addedAt: '1' },
      { path: '/r/web', computer: 'Mini', alwaysAllow: true, addedAt: '2' }
    ]
    writeFileSync(file(), JSON.stringify({ version: 1, operators: [{ ...w.current(), spaces }] }))
    expect(new OperatorStore(file()).get('op1')!.spaces).toEqual(spaces)
    expect(stored().spaces).toEqual([spaces[0]])
    expect(stored().remoteSpaces).toEqual([spaces[1]])
  })
})

describe('removing a computer from Remote hosts (waldo: clear it on removal)', () => {
  const seed = async () => {
    for (const [path, computer] of [[w.alpha, undefined], [w.alpha, 'Mini'], ['/r/web', 'MINI'], [w.alpha, 'Laptop']] as const) {
      await w.service.addSpace('op1', path, computer)
      await w.service.setAlwaysAllow('op1', path, true, computer)
    }
    const { spaces } = w.current()
    w.store.add({ ...w.current(), id: 'op2', spaces: [...spaces!] })
    w.store.add({ ...w.current(), id: 'gone', removedAt: 'x', spaces: [...spaces!] })
  }
  const switches = (id: string) => w.store.get(id)!.spaces!.map((s) => s.alwaysAllow)

  it('switches always allow off on every operator for that name, ignoring case, and leaves the rest', async () => {
    await seed()
    expect(forgetComputer(w.store, 'mini')).toBe(true)
    for (const id of ['op1', 'op2', 'gone']) expect(switches(id)).toEqual([true, false, false, true])
    expect(w.current().spaces).toHaveLength(4)
    expect(forgetComputer(w.store, 'mini')).toBe(false)
  })

  it('remote.removeHost does it before the removal is answered, and tells the operators', async () => {
    await seed()
    ipc.store = w.store
    ipc.hosts = [{ id: 'h1', name: 'Mini', target: 'test@mini' }]
    ipc.log = []
    registerRemote()
    await ipc.group['removeHost']!('h1' as never)
    expect(switches('op2')).toEqual([true, false, false, true])
    expect(ipc.log).toEqual(['operators:changed', 'host removed'])
  })

  it('remote.removeHost of an unknown id changes no switch', async () => {
    await seed()
    ipc.store = w.store
    ipc.hosts = []
    ipc.log = []
    registerRemote()
    await ipc.group['removeHost']!('nope' as never)
    expect(switches('op1')).toEqual([true, true, true, true])
    expect(ipc.log).toEqual(['host removed'])
  })
})

// Slice 258h (B11.6): a damaged `spaces` value blocks nothing and sets nothing aside.
describe('a damaged spaces value in operators.json (B11.6)', () => {
  const record = (id: string, spaces: unknown, remoteSpaces?: unknown): Record<string, unknown> => ({ id, name: id, profileId: 'p', homePath: `/h/${id}`, removedAt: null, spaces, ...(remoteSpaces !== undefined ? { remoteSpaces } : {}) })
  const there = { path: '/p', computer: 'Mini', alwaysAllow: true, addedAt: '2027-01-01T00:00:00.000Z' }
  const here = { path: '/q', alwaysAllow: false, addedAt: '2027-01-01T00:00:01.000Z' }

  it('not a list, or null and text entries: every operator loads, a save and forgetComputer work, no .broken file', () => {
    const file = join(w.root, 'damaged.json')
    writeFileSync(file, JSON.stringify({ version: 1, operators: [record('a', 'x', [there]), record('b', { p: 1 }), record('c', [null, 'text', 3, [], here], [null, there]), record('d', 'x')] }))
    const store = new OperatorStore(file)
    expect(store.list().map((o) => o.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(store.get('c')?.spaces).toEqual([there, here])
    expect(() => store.patch('b', { name: 'B' })).not.toThrow()
    expect(() => forgetComputer(store, 'mini')).not.toThrow()
    expect(store.get('c')?.spaces).toEqual([{ ...there, alwaysAllow: false }, here])
    expect(new OperatorStore(file).list()).toHaveLength(4)
    expect(existsSync(`${file}.broken`)).toBe(false)
  })

  it('drops an entry without a path, in spaces and in remoteSpaces', () => {
    const file = join(w.root, 'nopath.json')
    writeFileSync(file, JSON.stringify({ version: 1, operators: [record('a', [{}, { path: 3 }, here], [{ computer: 'Mini' }, there])] }))
    expect(new OperatorStore(file).get('a')?.spaces).toEqual([there, here])
  })

  it('forgetComputer reads a damaged list as empty', () => {
    const patched: unknown[] = []
    const store = { list: () => [record('a', 'x'), record('b', [null, there])] as never, patch: (_id: string, changes: unknown) => (patched.push(changes), {} as never) }
    expect(() => forgetComputer(store, 'Mini')).not.toThrow()
    expect(patched).toHaveLength(1)
  })
})

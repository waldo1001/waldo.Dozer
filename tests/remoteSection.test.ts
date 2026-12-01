import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup, RemoteStatus } from '../src/shared/remote'
import {
  OPEN_AFTER_SWITCH_KEY,
  REMOTE_HEADING,
  groupBody,
  moreLine,
  openPlan,
  remoteSectionVisible,
  requestOpen,
  resolvePendingOpen,
  startSwitchAndOpen,
  takePendingOpen
} from '../src/renderer/src/remote/remoteSectionModel'

// Slice 127c: the Remote section. The rules are the pure model src/renderer/src/remote/remoteSectionModel.ts; the JSX files get source checks
// (no browser in npm test), as tests/remoteSwitchLayer.test.ts does.
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const summary = (id: string): SessionSummary => ({ id }) as SessionSummary
const group = (over: Partial<RemoteOpenGroup> = {}): RemoteOpenGroup => ({ hostId: 'h1', name: 'Mini', state: 'open', sessions: [summary('s1')], more: 0, ...over })
const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0, ...over })
const onMini = status({ state: 'attached', showsHost: true, hostId: 'h1', name: 'Mini' })
const storage = (): { map: Map<string, string>; getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } => {
  const map = new Map<string, string>()
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
}

describe('Remote section wording (127c, decision 1496)', () => {
  it('the heading is Remote', () => {
    expect(REMOTE_HEADING).toBe('Remote')
  })

  it('an open group with sessions shows its rows and no line', () => {
    expect(groupBody(group())).toEqual({ kind: 'rows', line: null, retry: false })
  })

  it('a group without sessions says Nothing open on <name>.', () => {
    expect(groupBody(group({ sessions: [] }))).toEqual({ kind: 'line', line: 'Nothing open on Mini.', retry: false })
  })

  it('connecting says Connecting to <name>…', () => {
    expect(groupBody(group({ state: 'connecting', sessions: [] }))).toEqual({ kind: 'line', line: 'Connecting to Mini…', retry: false })
  })

  it('unreachable says <name> is not reachable. with Retry', () => {
    expect(groupBody(group({ state: 'unreachable', sessions: [] }))).toEqual({ kind: 'line', line: 'Mini is not reachable.', retry: true })
  })

  it('a group that is not open shows its line even when it still holds old sessions', () => {
    expect(groupBody(group({ state: 'unreachable' })).kind).toBe('line')
  })

  it('more reads and <n> more on <name>, and only when n > 0', () => {
    expect(moreLine(group({ more: 5 }))).toBe('and 5 more on Mini')
    expect(moreLine(group({ more: 0 }))).toBeNull()
  })

  it('the This Mac group reads the same way', () => {
    expect(moreLine(group({ hostId: null, name: 'This Mac', more: 2 }))).toBe('and 2 more on This Mac')
  })
})

describe('Remote section visibility and placement (127c)', () => {
  it('the section is absent with no groups', () => {
    expect(remoteSectionVisible([])).toBe(false)
    expect(remoteSectionVisible([group()])).toBe(true)
  })

  it('Slots.tsx renders it between Scheduled and Spaces', () => {
    const slots = src('overview/Slots.tsx')
    const scheduled = slots.indexOf('<ScheduledSection />')
    const remote = slots.indexOf('<RemoteSection />')
    const spaces = slots.indexOf('<SpacesSection />')
    expect(scheduled).toBeGreaterThan(-1)
    expect(remote).toBeGreaterThan(scheduled)
    expect(spaces).toBeGreaterThan(remote)
  })

  it('the component renders nothing without groups and Retry calls retryWatch', () => {
    const section = src('remote/RemoteSection.tsx')
    expect(section).toContain('remoteSectionVisible(')
    expect(section).toContain('Retry')
    expect(src('remote/useRemoteOpen.ts')).toContain('retryWatch(')
  })

  it('the hook follows remote:open and remote:open-session', () => {
    const hook = src('remote/useRemoteOpen.ts')
    expect(hook).toContain("'remote:open'")
    expect(hook).toContain("'remote:open-session'")
  })
})

describe('Switch and open (127c, decision 1492)', () => {
  it('the key is claunes.openAfterSwitch', () => {
    expect(OPEN_AFTER_SWITCH_KEY).toBe('claunes.openAfterSwitch')
  })

  it('the shown side selects at once: the shown host, or This Mac while detached', () => {
    expect(openPlan(onMini, { hostId: 'h1', sessionId: 's1' }, false)).toBe('select')
    expect(openPlan(status(), { hostId: null, sessionId: 's1' }, false)).toBe('select')
  })

  it('another side switches; with draft text it asks first', () => {
    expect(openPlan(status(), { hostId: 'h1', sessionId: 's1' }, false)).toBe('switch')
    expect(openPlan(onMini, { hostId: null, sessionId: 's1' }, false)).toBe('switch')
    expect(openPlan(status(), { hostId: 'h1', sessionId: 's1' }, true)).toBe('confirm')
    expect(openPlan(onMini, { hostId: 'h1', sessionId: 's1' }, true)).toBe('select')
  })

  it('a click on another host stores the key and calls the switch path with that host', async () => {
    const store = storage()
    const choose = vi.fn(async () => undefined)
    const select = vi.fn()
    const result = await requestOpen({ target: { hostId: 'h1', sessionId: 's1' }, status: status(), hasDraftText: false, storage: store, choose, select, now: 1000 })
    expect(result).toBe('switching')
    expect(choose).toHaveBeenCalledWith('h1')
    expect(select).not.toHaveBeenCalled()
    expect(JSON.parse(store.map.get('claunes.openAfterSwitch') ?? 'null')).toMatchObject({ hostId: 'h1', sessionId: 's1' })
  })

  it('This Mac (null) switches through the same path with null', async () => {
    const store = storage()
    const choose = vi.fn(async () => undefined)
    await requestOpen({ target: { hostId: null, sessionId: 's9' }, status: onMini, hasDraftText: false, storage: store, choose, select: vi.fn(), now: 1000 })
    expect(choose).toHaveBeenCalledWith(null)
    expect(JSON.parse(store.map.get(OPEN_AFTER_SWITCH_KEY) ?? 'null')).toMatchObject({ hostId: null, sessionId: 's9' })
  })

  it('a click on the shown side selects at once and stores nothing', async () => {
    const store = storage()
    const choose = vi.fn(async () => undefined)
    const select = vi.fn()
    const result = await requestOpen({ target: { hostId: 'h1', sessionId: 's1' }, status: onMini, hasDraftText: false, storage: store, choose, select, now: 1000 })
    expect(result).toBe('selected')
    expect(select).toHaveBeenCalledWith('s1')
    expect(choose).not.toHaveBeenCalled()
    expect(store.map.size).toBe(0)
  })

  it('with draft text the first request only asks: nothing stored, nothing switched', async () => {
    const store = storage()
    const choose = vi.fn(async () => undefined)
    const result = await requestOpen({ target: { hostId: 'h1', sessionId: 's1' }, status: status(), hasDraftText: true, storage: store, choose, select: vi.fn(), now: 1000 })
    expect(result).toBe('confirm')
    expect(choose).not.toHaveBeenCalled()
    expect(store.map.size).toBe(0)
  })

  it('a refused switch removes the key again', async () => {
    const store = storage()
    const choose = vi.fn(async () => {
      throw new Error('Could not reach Mini.')
    })
    await expect(startSwitchAndOpen({ hostId: 'h1', sessionId: 's1' }, store, choose, 1000)).rejects.toThrow('Could not reach Mini.')
    expect(store.map.size).toBe(0)
  })
})

describe('After the switch (127c)', () => {
  const put = (store: ReturnType<typeof storage>, at = 1000): void => store.setItem(OPEN_AFTER_SWITCH_KEY, JSON.stringify({ hostId: 'h1', sessionId: 's1', at }))

  it('after a reload with the key set, the target is read and the key cleared', () => {
    const store = storage()
    put(store)
    expect(takePendingOpen(store, 2000)).toEqual({ hostId: 'h1', sessionId: 's1' })
    expect(store.getItem(OPEN_AFTER_SWITCH_KEY)).toBeNull()
    expect(takePendingOpen(store, 2000)).toBeNull()
  })

  it('a key that is not ours to read (garbage, too old) is cleared and gives nothing', () => {
    const store = storage()
    store.setItem(OPEN_AFTER_SWITCH_KEY, '{nope')
    expect(takePendingOpen(store, 2000)).toBeNull()
    expect(store.getItem(OPEN_AFTER_SWITCH_KEY)).toBeNull()
    put(store, 1000)
    expect(takePendingOpen(store, 1000 + 10 * 60 * 1000 + 1)).toBeNull()
    expect(store.getItem(OPEN_AFTER_SWITCH_KEY)).toBeNull()
  })

  it('no key gives nothing', () => {
    expect(takePendingOpen(storage(), 2000)).toBeNull()
  })

  it('waits for the list, selects a listed id, drops an unlisted one', () => {
    const target = { hostId: 'h1', sessionId: 's1' }
    expect(resolvePendingOpen(target, false, [])).toEqual({ action: 'wait' })
    expect(resolvePendingOpen(target, true, [summary('s1')])).toEqual({ action: 'select', sessionId: 's1' })
    expect(resolvePendingOpen(target, true, [summary('other')])).toEqual({ action: 'drop' })
    expect(resolvePendingOpen(null, true, [summary('s1')])).toEqual({ action: 'drop' })
  })

  it('OverviewProvider reads the key once and selects through the resolution', () => {
    const provider = src('overview/OverviewProvider.tsx')
    expect(provider).toContain('takePendingOpen(')
    expect(provider).toContain('resolvePendingOpen(')
  })
})

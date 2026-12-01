import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup, RemoteStatus } from '../src/shared/remote'
import {
  OPEN_AFTER_SWITCH_KEY,
  REMOTE_HEADING,
  createOpenFlow,
  dropPendingOnStatus,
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
    expect(resolvePendingOpen(target, false, [], 'h1')).toEqual({ action: 'wait' })
    expect(resolvePendingOpen(target, true, [summary('s1')], 'h1')).toEqual({ action: 'select', sessionId: 's1' })
    expect(resolvePendingOpen(target, true, [summary('other')], 'h1')).toEqual({ action: 'drop' })
    expect(resolvePendingOpen(null, true, [summary('s1')], 'h1')).toEqual({ action: 'drop' })
  })

  it('a target whose host is not the side shown after the reload is dropped (fix 1)', () => {
    const target = { hostId: 'h1', sessionId: 's1' }
    expect(resolvePendingOpen(target, true, [summary('s1')], null)).toEqual({ action: 'drop' })
    expect(resolvePendingOpen(target, true, [summary('s1')], 'h2')).toEqual({ action: 'drop' })
    expect(resolvePendingOpen({ hostId: null, sessionId: 's1' }, true, [summary('s1')], null)).toEqual({ action: 'select', sessionId: 's1' })
    expect(resolvePendingOpen({ hostId: null, sessionId: 's1' }, true, [summary('s1')], 'h1')).toEqual({ action: 'drop' })
  })

  it('it waits while the shown side is not known yet (fix 1)', () => {
    expect(resolvePendingOpen({ hostId: 'h1', sessionId: 's1' }, true, [summary('s1')], undefined)).toEqual({ action: 'wait' })
  })

  it('OverviewProvider reads the key once and selects through the resolution', () => {
    const provider = src('overview/OverviewProvider.tsx')
    expect(provider).toContain('takePendingOpen(')
    expect(provider).toContain('resolvePendingOpen(')
  })

  it('OverviewProvider asks main which side the window shows (fix 1)', () => {
    const provider = src('overview/OverviewProvider.tsx')
    expect(provider).toContain('api.remote.status()')
    expect(provider).toContain('shownHostId(')
  })
})

describe('An abandoned or doubled switch (127c fix round 1)', () => {
  const put = (store: ReturnType<typeof storage>, sessionId = 's1'): void => store.setItem(OPEN_AFTER_SWITCH_KEY, JSON.stringify({ hostId: 'h1', sessionId, at: 1000 }))

  it('connecting then detached (This Mac picked while connecting, no reload) removes the key', () => {
    const store = storage()
    put(store)
    expect(dropPendingOnStatus(store, 'connecting', 'detached')).toBe(true)
    expect(store.map.size).toBe(0)
    expect(takePendingOpen(store, 2000)).toBeNull()
  })

  it('failed removes the key (the switch ended without a reload)', () => {
    const store = storage()
    put(store)
    expect(dropPendingOnStatus(store, 'connecting', 'failed')).toBe(true)
    expect(store.map.size).toBe(0)
  })

  it('the moves that reload keep the key: connecting to attached, attached to detached, detached to connecting', () => {
    for (const [prev, next] of [['connecting', 'attached'], ['attached', 'detached'], ['detached', 'connecting'], ['reconnecting', 'attached'], [null, 'detached']] as const) {
      const store = storage()
      put(store)
      expect(dropPendingOnStatus(store, prev, next)).toBe(false)
      expect(store.map.size).toBe(1)
    }
  })

  it('a second click while still connecting to the same host only replaces the key and does not call choose again', async () => {
    const store = storage()
    const choose = vi.fn(async () => undefined)
    const connecting = status({ state: 'connecting', hostId: 'h1', name: 'Mini' })
    const result = await requestOpen({ target: { hostId: 'h1', sessionId: 's2' }, status: connecting, hasDraftText: true, storage: store, choose, select: vi.fn(), now: 1000 })
    expect(result).toBe('switching')
    expect(choose).not.toHaveBeenCalled()
    expect(JSON.parse(store.map.get(OPEN_AFTER_SWITCH_KEY) ?? 'null')).toMatchObject({ hostId: 'h1', sessionId: 's2' })
    expect(openPlan(connecting, { hostId: 'h1', sessionId: 's2' }, true)).toBe('retarget')
  })

  it('a click on another host while connecting is refused and the first switch key stays', async () => {
    const store = storage()
    put(store, 's1')
    const choose = vi.fn(async () => {
      throw new Error('Already connecting.')
    })
    await expect(startSwitchAndOpen({ hostId: 'h2', sessionId: 'x' }, store, choose, 1000)).rejects.toThrow('Already connecting.')
    expect(JSON.parse(store.map.get(OPEN_AFTER_SWITCH_KEY) ?? 'null')).toMatchObject({ hostId: 'h1', sessionId: 's1' })
  })

  it('the whole abandoned switch: click, connecting, This Mac picked, later reload: nothing opens', async () => {
    const store = storage()
    await requestOpen({ target: { hostId: 'h1', sessionId: 's1' }, status: status(), hasDraftText: false, storage: store, choose: async () => undefined, select: vi.fn(), now: 1000 })
    expect(store.map.size).toBe(1)
    dropPendingOnStatus(store, 'connecting', 'detached')
    expect(takePendingOpen(store, 2000)).toBeNull()
  })
})

describe('The draft question flow (127c fix round 1)', () => {
  const flow = (over: { status?: RemoteStatus; hasDraftText?: boolean; choose?: (id: string | null) => Promise<void> } = {}) => {
    const store = storage()
    const asks: Array<{ target: unknown; name: string } | null> = []
    const errors: unknown[] = []
    const choose = vi.fn(over.choose ?? (async () => undefined))
    const select = vi.fn()
    const f = createOpenFlow({
      getStatus: () => over.status ?? status(),
      hasDraftText: () => over.hasDraftText ?? true,
      storage: store,
      choose,
      select,
      nameOf: (t) => (t.hostId === null ? 'This Mac' : 'Mini'),
      onAsk: (a) => void asks.push(a),
      onError: (e) => void errors.push(e),
      now: () => 1000
    })
    return { f, store, asks, errors, choose, select }
  }

  it('with draft text a request asks and changes nothing', async () => {
    const t = flow()
    await t.f.request({ hostId: 'h1', sessionId: 's1' })
    expect(t.asks).toEqual([null, { target: { hostId: 'h1', sessionId: 's1' }, name: 'Mini' }])
    expect(t.store.map.size).toBe(0)
    expect(t.choose).not.toHaveBeenCalled()
  })

  it('Switch stores the key, calls the switch path once and closes the question', async () => {
    const t = flow()
    await t.f.request({ hostId: 'h1', sessionId: 's1' })
    await t.f.confirm()
    expect(t.asks.at(-1)).toBeNull()
    expect(t.choose).toHaveBeenCalledTimes(1)
    expect(t.choose).toHaveBeenCalledWith('h1')
    expect(JSON.parse(t.store.map.get(OPEN_AFTER_SWITCH_KEY) ?? 'null')).toMatchObject({ hostId: 'h1', sessionId: 's1' })
  })

  it('Cancel closes the question and changes nothing', async () => {
    const t = flow()
    await t.f.request({ hostId: 'h1', sessionId: 's1' })
    t.f.cancel()
    expect(t.asks.at(-1)).toBeNull()
    await t.f.confirm()
    expect(t.store.map.size).toBe(0)
    expect(t.choose).not.toHaveBeenCalled()
  })

  it('the question for This Mac names the target by its null host, not by a name', async () => {
    const t = flow({ status: onMini })
    await t.f.request({ hostId: null, sessionId: 's9' })
    expect(t.asks.at(-1)).toEqual({ target: { hostId: null, sessionId: 's9' }, name: 'This Mac' })
  })

  it('without draft text a request switches at once; on the shown side it selects', async () => {
    const t = flow({ hasDraftText: false })
    await t.f.request({ hostId: 'h1', sessionId: 's1' })
    expect(t.choose).toHaveBeenCalledWith('h1')
    const shown = flow({ hasDraftText: false, status: onMini })
    await shown.f.request({ hostId: 'h1', sessionId: 's1' })
    expect(shown.select).toHaveBeenCalledWith('s1')
    expect(shown.choose).not.toHaveBeenCalled()
  })

  it('a refused switch reports the error and leaves no key', async () => {
    const t = flow({
      hasDraftText: false,
      choose: async () => {
        throw new Error('Could not reach Mini.')
      }
    })
    await t.f.request({ hostId: 'h1', sessionId: 's1' })
    expect(t.errors.at(-1)).toBeInstanceOf(Error)
    expect(t.store.map.size).toBe(0)
  })

  it('the hook and the component use the flow, the status rule, scrollIntoView and the null host', () => {
    const hook = src('remote/useRemoteOpen.ts')
    expect(hook).toContain('createOpenFlow(')
    expect(hook).toContain('dropPendingOnStatus(')
    const section = src('remote/RemoteSection.tsx')
    expect(section).toContain('scrollIntoView')
    expect(section).toContain('confirm.target.hostId === null')
    expect(section).not.toContain("=== 'This Mac'")
  })
})

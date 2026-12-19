import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The renderer's `api` is replaced for the hook of the log (rule 13); every other module here is pure.
const fake = vi.hoisted(() => {
  const state = {
    listeners: {} as Record<string, Array<(payload: unknown) => void>>,
    calls: [] as Array<{ resolve: (v: unknown[]) => void; reject: (e: Error) => void }>
  }
  const api = {
    on: (event: string, handler: (payload: unknown) => void) => {
      ;(state.listeners[event] ??= []).push(handler)
      return () => {
        state.listeners[event] = (state.listeners[event] ?? []).filter((h) => h !== handler)
      }
    },
    sessions: {
      events: () =>
        new Promise<unknown[]>((resolve, reject) => {
          state.calls.push({ resolve, reject })
        })
    }
  }
  return { state, api }
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: fake.api }))

import { createInline, sessionIdOf, windowGateFor, type InlineState } from '../src/main/remote/inline'
import { watchSessionEvents } from '../src/renderer/src/chat/useSessionEvents'
import {
  badgeOf,
  createInlineLink,
  inlineProvider,
  inlineSummaryOf,
  needsMeEntries,
  offlineReason,
  openRemoteRow,
  openRoute,
  routeFallback,
  shouldRetakeLog,
  switcherEntries
} from '../src/renderer/src/remote/inlineModel'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup, RemoteStatus } from '../src/shared/remote'
import { eventClassOf } from '../src/shared/remoteClasses'
import { summary as baseSummary } from './overviewHelpers'
import { codexHarness, until } from './fakes/codexHarness'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { withProvider } from '../src/shared/provider'

// Slice 128b (decisions 1502-1510): the inline view. The rules are the pure model src/renderer/src/remote/inlineModel.ts; the JSX files get
// source checks (no browser in npm test), as tests/remoteSection.test.ts does.
const raw = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8')
const src = (path: string): string => raw(join('src/renderer/src', path)).replace(/\/\*[\s\S]*?\*\//g, '')
const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0, ...over })
const onMini = status({ state: 'attached', showsHost: true, hostId: 'h1', name: 'Mini' })
const row = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => baseSummary({ id, title: `T-${id}`, ...over })
const group = (over: Partial<RemoteOpenGroup> = {}): RemoteOpenGroup => ({ hostId: 'h1', name: 'Mini', state: 'open', sessions: [row('s1')], more: 0, ...over })

describe('opening a session without switching (128b, rule 9, P4, P8)', () => {
  it('a Remote row of another host opens the route remote-session and no switch', () => {
    const select = vi.fn()
    openRemoteRow({ hostId: 'h1', sessionId: 's1' }, status(), select)
    expect(select).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledWith({ kind: 'remote-session', hostId: 'h1', sessionId: 's1' })
    // and the code behind a row click calls no remote.attach (M-b)
    expect(src('remote/useRemoteOpen.ts')).not.toMatch(/remote\.attach/)
    expect(src('remote/RemoteSection.tsx')).not.toMatch(/remote\.attach/)
  })

  it('the click code never attaches, detaches or stores a pending switch (M-b)', () => {
    const hook = src('remote/useRemoteOpen.ts')
    expect(hook).not.toMatch(/remote\.attach|remote\.detach|\bchoose\b|openAfterSwitch|OPEN_AFTER_SWITCH|draftStore|confirmSwitch/)
    expect(hook).toMatch(/openRemoteRow/)
    expect(src('remote/RemoteSection.tsx')).not.toMatch(/remote-confirm|confirmSwitch|switchConfirmText/)
  })

  it('the 127c switch-and-open path is gone from the model and the provider', () => {
    expect(src('remote/remoteSectionModel.ts')).not.toMatch(/OPEN_AFTER_SWITCH|startSwitchAndOpen|takePendingOpen|resolvePendingOpen|createOpenFlow/)
    expect(src('overview/OverviewProvider.tsx')).not.toMatch(/takePendingOpen|resolvePendingOpen|openAfterSwitch/)
  })

  it('a row of the side the window shows opens a normal session route', () => {
    expect(openRoute({ hostId: 'h1', sessionId: 's1' }, onMini)).toEqual({ kind: 'session', sessionId: 's1' })
    expect(openRoute({ hostId: null, sessionId: 'l1' }, status())).toEqual({ kind: 'session', sessionId: 'l1' })
    // a window still connecting to h1 shows This Mac: h1's session is another side
    expect(openRoute({ hostId: 'h1', sessionId: 's1' }, status({ state: 'connecting', hostId: 'h1' }))).toEqual({ kind: 'remote-session', hostId: 'h1', sessionId: 's1' })
  })

  it('symmetric: while attached, a This Mac session opens inline with hostId null (P7)', () => {
    const select = vi.fn()
    openRemoteRow({ hostId: null, sessionId: 'l1' }, onMini, select)
    expect(select).toHaveBeenCalledWith({ kind: 'remote-session', hostId: null, sessionId: 'l1' })
    // and another host's session while attached is inline as well
    expect(openRoute({ hostId: 'h2', sessionId: 's9' }, onMini)).toEqual({ kind: 'remote-session', hostId: 'h2', sessionId: 's9' })
  })

  it('a remote:open-session notification click opens inline (P8)', () => {
    const hook = src('remote/useRemoteOpen.ts')
    expect(hook).toMatch(/api\.on\('remote:open-session'/)
    expect(hook).toMatch(/openRemoteRow/)
    // the hook opens through the shell route and reads the status of the window; it keeps no stored target
    expect(hook).toMatch(/useShell/)
  })

  it('NEEDS ME, the switcher and the Remote section open through the same hook', () => {
    expect(src('remote/RemoteSection.tsx')).toMatch(/open\(\{ hostId: g\.hostId/)
    expect(src('overview/Slots.tsx')).toMatch(/onSelectRemote/)
    expect(src('overview/OverviewProvider.tsx')).toMatch(/openRemoteRow/)
  })
})

describe('the route (rule 7, 14)', () => {
  it('calls setInline(null) before a new target, and clears on unmount; in order even when the first call is slow', async () => {
    const calls: Array<{ hostId: string | null; sessionId: string } | null> = []
    const gates: Array<() => void> = []
    const link = createInlineLink(
      (target) =>
        new Promise<void>((resolve) => {
          calls.push(target)
          gates.push(resolve)
        })
    )
    const opened = link.open({ hostId: 'h1', sessionId: 's1' })
    const closed = link.close()
    await tick()
    // the first call has not answered yet: nothing else was sent
    expect(calls).toEqual([null])
    gates[0]!()
    await tick()
    expect(calls).toEqual([null, { hostId: 'h1', sessionId: 's1' }])
    gates[1]!()
    await opened
    // close() waits one macrotask (FIX 1), then sends its null
    await new Promise((resolve) => setTimeout(resolve, 5))
    gates[2]?.()
    await closed
    expect(calls).toEqual([null, { hostId: 'h1', sessionId: 's1' }, null])
  })

  it('a failed setInline does not break the chain', async () => {
    const calls: unknown[] = []
    let first = true
    const link = createInlineLink(async (target) => {
      calls.push(target)
      if (first) {
        first = false
        throw new Error('boom')
      }
    })
    await link.open({ hostId: 'h1', sessionId: 's1' }).catch(() => undefined)
    await link.close()
    expect(calls.length).toBeGreaterThanOrEqual(2)
    expect(calls.at(-1)).toBeNull()
  })

  it('the route component calls setInline on mount and clears on unmount, through the link', () => {
    const route = src('remote/RemoteSessionRoute.tsx')
    expect(route).toMatch(/createInlineLink\(/)
    expect(route).toMatch(/link\.open\(/)
    expect(route).toMatch(/link\.close\(\)/)
    expect(route).toMatch(/api\.remote\.setInline/)
    // the view opens only after the target is set: the first snapshot must already be routed
    expect(route).toMatch(/linked/)
  })

  it('the route is never judged missing: it does not look at the overview list or the workspace routing', () => {
    const route = src('remote/RemoteSessionRoute.tsx')
    expect(route).not.toMatch(/routeTarget|'missing'|useTrashedAt|\bsummaries\b|listLoaded/)
    const app = src('App.tsx')
    expect(app).toMatch(/route\.kind === 'remote-session'/)
    expect(app).toMatch(/<RemoteSessionRoute/)
    // never a space tab or a split pane (P2)
    expect(src('workspace/layout.ts')).not.toMatch(/remote-session/)
  })

  it('the route reads its summary from the group and from remote:inline-summary, and the status from remote:inline', () => {
    const route = src('remote/RemoteSessionRoute.tsx')
    expect(route).toMatch(/api\.on\('remote:inline-summary'/)
    expect(route).toMatch(/api\.on\('remote:inline'/)
    expect(route).toMatch(/inlineSummaryOf/)
    expect(route).toMatch(/routeFallback/)
  })

  it('the summary is the pushed one when there is one, else the group row, else nothing', () => {
    const fresh = row('s1', { status: 'working' })
    expect(inlineSummaryOf('s1', group(), fresh)).toBe(fresh)
    expect(inlineSummaryOf('s1', group({ sessions: [row('s1', { title: 'from group' })] }), null)?.title).toBe('from group')
    expect(inlineSummaryOf('s1', undefined, null)).toBeNull()
    // a pushed summary of another session is not this one
    expect(inlineSummaryOf('s1', group(), row('s2'))?.id).toBe('s1')
    expect(inlineSummaryOf('s9', undefined, row('s2'))).toBeNull()
  })

  it('falls back to a normal session route when its host became the shown side, else Home, and waits for the first answer', () => {
    const route = { hostId: 'h1', sessionId: 's1' }
    expect(routeFallback(route, null, null)).toEqual({ action: 'stay' })
    expect(routeFallback(route, [group()], null)).toEqual({ action: 'stay' })
    // h1 is attached: its group is gone, the window shows it now
    expect(routeFallback(route, [], 'h1')).toEqual({ action: 'session', sessionId: 's1' })
    // h1 was removed: Home
    expect(routeFallback(route, [], null)).toEqual({ action: 'home' })
    expect(routeFallback(route, [group({ hostId: 'h2', name: 'Studio' })], 'h2')).toEqual({ action: 'home' })
    // symmetric: the This Mac group goes when the window is back on This Mac
    expect(routeFallback({ hostId: null, sessionId: 'l1' }, [group()], null)).toEqual({ action: 'session', sessionId: 'l1' })
    expect(routeFallback({ hostId: null, sessionId: 'l1' }, [group({ hostId: null, name: 'This Mac' })], 'h1')).toEqual({ action: 'stay' })
  })
})

describe('the badge (rule 8, P5, P9)', () => {
  it('open reads ● <name>; This Mac reads ● This Mac', () => {
    expect(badgeOf({ state: 'open', name: 'Mini', error: null })).toEqual({ text: '● Mini', state: 'open', retry: false })
    expect(badgeOf({ state: 'open', name: 'This Mac', error: null }).text).toBe('● This Mac')
  })

  it('reconnecting reads ● <name> · Reconnecting…', () => {
    expect(badgeOf({ state: 'reconnecting', name: 'Mini', error: null })).toEqual({ text: '● Mini · Reconnecting…', state: 'reconnecting', retry: false })
  })

  it('failed reads <name> is not reachable. with Retry; a refusal shows its own text', () => {
    expect(badgeOf({ state: 'failed', name: 'Mini', error: 'Mini is not reachable.' })).toEqual({ text: 'Mini is not reachable.', state: 'failed', retry: true })
    expect(badgeOf({ state: 'failed', name: 'Mini', error: null }).text).toBe('Mini is not reachable.')
    expect(badgeOf({ state: 'failed', name: 'Mini', error: 'Mini already has 4 computers attached.' })).toEqual({ text: 'Mini already has 4 computers attached.', state: 'failed', retry: true })
  })

  it('actions are disabled with Not connected to <name>. unless the state is open', () => {
    expect(offlineReason('open', 'Mini')).toBeNull()
    expect(offlineReason('reconnecting', 'Mini')).toBe('Not connected to Mini.')
    expect(offlineReason('failed', 'Mini')).toBe('Not connected to Mini.')
  })

  it('the badge and the disabled actions are wired through SingleSession, SessionView, ChatPane and the cards', () => {
    expect(src('workspace/SingleSession.tsx')).toMatch(/RemoteBadge/)
    expect(src('workspace/SingleSession.tsx')).toMatch(/offlineReason/)
    expect(src('workspace/WorkspaceRoute.tsx')).toMatch(/SingleSession/)
    expect(src('overview/SessionView.tsx')).toMatch(/offlineReason|inline/)
    expect(src('chat/ChatPane.tsx')).toMatch(/offlineReason/)
    expect(src('chat/Composer.tsx')).toMatch(/useOffline/)
    expect(src('chat/PermissionCard.tsx')).toMatch(/useOffline/)
    expect(src('chat/QuestionCard.tsx')).toMatch(/useOffline/)
    const badge = src('remote/RemoteBadge.tsx')
    expect(badge).toMatch(/badgeOf/)
    expect(badge).toMatch(/retryWatch/)
  })
})

describe('NEEDS ME and the quick switcher (rule 10, P4, P5)', () => {
  const own = [row('a', { status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-12-01T10:00:00.000Z' }), row('b', { status: 'idle', unread: true, needsMeSince: '2026-12-01T08:00:00.000Z' }), row('c', { status: 'working' })]
  const mini = group({
    sessions: [
      row('m1', { status: 'waiting', waitingKind: 'question', needsMeSince: '2026-12-01T09:00:00.000Z' }),
      row('m2', { status: 'idle', unread: true, needsMeSince: '2026-12-01T07:00:00.000Z' }),
      row('m3', { status: 'working' })
    ]
  })

  it('merges the needs-you rows of every open group in the NEEDS ME order, labelled with their Mac', () => {
    const entries = needsMeEntries(own, [mini])
    expect(entries.map((e) => e.summary.id)).toEqual(['m1', 'a', 'm2', 'b'])
    expect(entries.map((e) => e.remote?.name ?? null)).toEqual(['Mini', null, 'Mini', null])
    expect(entries[0]!.remote).toEqual({ hostId: 'h1', name: 'Mini' })
  })

  it('a group that is not open adds nothing, even with old sessions', () => {
    expect(needsMeEntries(own, [group({ ...mini, state: 'unreachable' }), group({ ...mini, hostId: 'h2', name: 'Studio', state: 'connecting' })]).map((e) => e.summary.id)).toEqual(['a', 'b'])
  })

  it('the This Mac group (while attached) is labelled This Mac', () => {
    const entries = needsMeEntries(own, [group({ hostId: null, name: 'This Mac', sessions: [row('t1', { status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-12-01T06:00:00.000Z' })] })])
    expect(entries[0]).toMatchObject({ remote: { hostId: null, name: 'This Mac' } })
    expect(entries[0]!.summary.id).toBe('t1')
  })

  it('without groups the list is the window own list, unlabelled', () => {
    const entries = needsMeEntries(own, [])
    expect(entries.map((e) => e.summary.id)).toEqual(['a', 'b'])
    expect(entries.every((e) => e.remote === null)).toBe(true)
  })

  it('the switcher finds the sessions of every open group with the label, and not the done ones', () => {
    const entries = switcherEntries([...own, row('d', { status: 'done' })], [mini, group({ hostId: 'h2', name: 'Studio', state: 'connecting', sessions: [row('x1')] }), group({ hostId: 'h3', name: 'Old', sessions: [row('o1', { status: 'done' }), row('o2', { origin: 'external' })] })])
    expect(entries.map((e) => e.summary.id)).toEqual(['a', 'b', 'c', 'm1', 'm2', 'm3'])
    expect(entries.filter((e) => e.remote !== null).every((e) => e.remote!.name === 'Mini')).toBe(true)
    expect(entries.filter((e) => e.remote === null)).toHaveLength(3)
  })

  it('NeedsMe and QuickSwitcher show the label and open remote rows through onSelectRemote', () => {
    const needs = src('overview/NeedsMe.tsx')
    expect(needs).toMatch(/remoteOf/)
    expect(needs).toMatch(/onSelectRemote/)
    expect(needs).toMatch(/nm-host/)
    const switcher = src('overview/QuickSwitcher.tsx')
    expect(switcher).toMatch(/switcherEntries/)
    expect(switcher).toMatch(/onSelectRemote/)
    expect(switcher).toMatch(/sw-host/)
  })
})

describe('inline summaries never mix with the window own list (rule 12)', () => {
  const MINI = { id: 'h1', name: 'Mini', target: 'test@mini' }
  function rig(shown: string | null = null): { inline: ReturnType<typeof createInline>; sent: Array<[string, unknown]>; states: InlineState[] } {
    const sent: Array<[string, unknown]> = []
    const states: InlineState[] = []
    const inline = createInline({
      watch: { setFull: vi.fn(), invoke: vi.fn(async () => undefined) },
      hostName: () => 'Mini',
      emit: (s) => void states.push(s),
      send: (e, p) => void sent.push([e, p]),
      shownHostId: () => shown
    })
    return { inline, sent, states }
  }

  it('a summary of the inline session of another Mac reaches the windows only as remote:inline-summary', () => {
    const r = rig()
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.onFullEvent(MINI, 'session:summary', row('s1'))
    r.inline.onFullEvent(MINI, 'session:summary', row('s2'))
    r.inline.onFullEvent(MINI, 'session:event', { sessionId: 's1', event: { type: 'status' } })
    expect(r.sent.map(([e]) => e)).toEqual(['remote:inline-summary', 'session:event'])
    expect(r.sent.some(([e]) => e === 'session:summary')).toBe(false)
    expect((r.sent[0]![1] as SessionSummary).id).toBe('s1')
  })

  it('a summary of the This Mac inline session (attached) is sent as remote:inline-summary and the gate drops session:summary', () => {
    const r = rig('h2')
    r.inline.set({ hostId: null, sessionId: 'l1' })
    r.inline.onLocalSummary(row('l1'))
    r.inline.onLocalSummary(row('l2'))
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0]![0]).toBe('remote:inline-summary')
    expect(sessionIdOf('remote:inline-summary', r.sent[0]![1])).toBeNull()
    const gate = windowGateFor(() => true, () => r.inline)
    expect(gate('session:summary', { id: 'l1' })).toBe(false)
    // the other events of that session still pass
    expect(gate('session:event', { sessionId: 'l1', event: {} })).toBe(true)
    expect(gate('session:tasks', { sessionId: 'l1' })).toBe(true)
    expect(gate('remote:inline-summary', row('l1'))).toBe(true)
  })

  it('without a This Mac target or the right id, onLocalSummary sends nothing', () => {
    const r = rig('h2')
    r.inline.onLocalSummary(row('l1'))
    r.inline.set({ hostId: 'h1', sessionId: 's1' })
    r.inline.onLocalSummary(row('s1'))
    expect(r.sent).toEqual([])
  })

  it('remote:inline-summary is a local event of the contract, and the overview never listens to it', () => {
    expect(raw('src/shared/contracts.ts')).toMatch(/'remote:inline-summary': SessionSummary/)
    expect(eventClassOf('remote:inline-summary')).toBe('local')
    for (const file of ['overview/OverviewProvider.tsx', 'brain/doneStore.ts', 'spaces/useSpaces.ts', 'spaces/useSpaceChanges.ts', 'schedules/ScheduleScreen.tsx']) {
      expect(src(file), file).not.toMatch(/remote:inline-summary/)
    }
  })

  it('the main registry sends no inline summary under the name session:summary (source)', () => {
    const inline = raw('src/main/remote/inline.ts').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(inline).toMatch(/remote:inline-summary/)
    expect(inline).toMatch(/onLocalSummary/)
    expect(raw('src/main/remote/watchInstance.ts')).toMatch(/onLocalSummary/)
  })
})

const ev = (id: string): ChatEvent => ({ type: 'user_message', id, text: id, attachments: [], at: '2026-12-01T10:00:00.000Z' })
const ids = (events: ChatEvent[]): string[] => events.map((e) => (e as { id: string }).id)
const tick = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}
const emit = (event: string, payload: unknown): void => (fake.state.listeners[event] ?? []).forEach((l) => l(payload))
const inlineState = (state: string, hostId: string | null = 'h1'): unknown => ({ state, hostId, name: 'Mini', error: null })

function run(id: string, inline?: { hostId: string | null }): { out: { current: ChatEvent[] } } {
  const out = { current: [] as ChatEvent[] }
  watchSessionEvents(
    id,
    (update) => {
      out.current = typeof update === 'function' ? update(out.current) : update
    },
    inline
  )
  return { out }
}

describe('the log is taken again after an inline reconnect (rule 13, decision 1510)', () => {
  beforeEach(() => {
    fake.state.listeners = {}
    fake.state.calls = []
  })

  it('remote:inline reconnecting then open takes sessions.events again and replaces the log', async () => {
    const { out } = run('s1', { hostId: 'h1' })
    fake.state.calls[0]!.resolve([ev('a')])
    await tick()
    emit('remote:inline', inlineState('reconnecting'))
    emit('remote:inline', inlineState('open'))
    expect(fake.state.calls).toHaveLength(2)
    fake.state.calls[1]!.resolve([ev('a'), ev('b')])
    await tick()
    expect(ids(out.current)).toEqual(['a', 'b'])
    emit('session:event', { sessionId: 's1', event: ev('c') })
    expect(ids(out.current)).toEqual(['a', 'b', 'c'])
  })

  it('a first snapshot that was rejected (not connected yet) is taken again on open', async () => {
    const { out } = run('s1', { hostId: 'h1' })
    fake.state.calls[0]!.reject(new Error('Not connected to Mini.'))
    await tick()
    emit('remote:inline', inlineState('open'))
    expect(fake.state.calls).toHaveLength(2)
    fake.state.calls[1]!.resolve([ev('a')])
    await tick()
    expect(ids(out.current)).toEqual(['a'])
  })

  it('an open while the log is ready and nothing went down does nothing; a failed to open does take it again', async () => {
    run('s1', { hostId: 'h1' })
    fake.state.calls[0]!.resolve([ev('a')])
    await tick()
    emit('remote:inline', inlineState('open'))
    expect(fake.state.calls).toHaveLength(1)
    emit('remote:inline', inlineState('failed'))
    emit('remote:inline', inlineState('open'))
    expect(fake.state.calls).toHaveLength(2)
  })

  it('a session that is not inline, or the status of another host, does not take it again', async () => {
    run('s1')
    fake.state.calls[0]!.resolve([ev('a')])
    await tick()
    emit('remote:inline', inlineState('reconnecting'))
    emit('remote:inline', inlineState('open'))
    expect(fake.state.calls).toHaveLength(1)
    run('s2', { hostId: 'h1' })
    fake.state.calls[1]!.resolve([ev('a')])
    await tick()
    emit('remote:inline', inlineState('reconnecting', 'h2'))
    emit('remote:inline', inlineState('open', 'h2'))
    expect(fake.state.calls).toHaveLength(2)
  })

  it('the rule is pure: only a move into open from a state that is not open, or a log that is not ready', () => {
    expect(shouldRetakeLog('reconnecting', 'open', true)).toBe(true)
    expect(shouldRetakeLog('failed', 'open', true)).toBe(true)
    expect(shouldRetakeLog(null, 'open', false)).toBe(true)
    expect(shouldRetakeLog(null, 'open', true)).toBe(false)
    expect(shouldRetakeLog('open', 'open', true)).toBe(false)
    expect(shouldRetakeLog('open', 'reconnecting', true)).toBe(false)
    expect(shouldRetakeLog('reconnecting', 'reconnecting', false)).toBe(false)
  })
})

describe('a hop between two sessions of one Mac keeps its connection (FIX 1, rule 14)', () => {
  const T1 = { hostId: 'h1', sessionId: 's1' }
  const T2 = { hostId: 'h1', sessionId: 's2' }
  const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))
  const rigLink = (): { calls: Array<{ hostId: string | null; sessionId: string } | null>; link: ReturnType<typeof createInlineLink> } => {
    const calls: Array<{ hostId: string | null; sessionId: string } | null> = []
    return { calls, link: createInlineLink(async (target) => void calls.push(target)) }
  }

  it('h1:s1 to h1:s2 (unmount, then mount in the same turn) sends only the new target', async () => {
    const { calls, link } = rigLink()
    await link.open(T1)
    expect(calls).toEqual([null, T1])
    void link.close()
    await link.open(T2)
    await later()
    expect(calls).toEqual([null, T1, T2])
  })

  it('h1 to another host or to This Mac still sends null first', async () => {
    const a = rigLink()
    await a.link.open(T1)
    void a.link.close()
    await a.link.open({ hostId: 'h2', sessionId: 's9' })
    await later()
    expect(a.calls).toEqual([null, T1, null, { hostId: 'h2', sessionId: 's9' }])
    const b = rigLink()
    await b.link.open(T1)
    void b.link.close()
    await b.link.open({ hostId: null, sessionId: 'l1' })
    await later()
    expect(b.calls).toEqual([null, T1, null, { hostId: null, sessionId: 'l1' }])
  })

  it('an unmount without a mount after it still sends null', async () => {
    const { calls, link } = rigLink()
    await link.open(T1)
    void link.close()
    expect(calls).toEqual([null, T1])
    await later()
    expect(calls).toEqual([null, T1, null])
    // and a later open on the same host starts over with null
    await link.open(T2)
    expect(calls).toEqual([null, T1, null, null, T2])
  })

  it('the route sends calls in order through one chain and keys the view by host and session', () => {
    expect(src('remote/RemoteSessionRoute.tsx')).toMatch(/createInlineLink\(/)
  })
})

describe('an inline Codex or Copilot session gets its own pickers (FIX 2, decision 1504)', () => {
  it('the provider comes from the field the host sets, else from what the summary carries, else Claude', () => {
    expect(inlineProvider(row('a'))).toBe('claude')
    expect(inlineProvider(row('a', { provider: 'codex' }))).toBe('codex')
    expect(inlineProvider(row('a', { provider: 'copilot', codexMode: 'plan' }))).toBe('copilot')
    expect(inlineProvider(row('a', { codexMode: 'workspace' }))).toBe('codex')
    expect(inlineProvider(row('a', { codexThreadId: 't' }))).toBe('codex')
    expect(inlineProvider(row('a', { copilotMode: 'ask' }))).toBe('copilot')
    expect(inlineProvider(row('a', { copilotSessionId: 'c' }))).toBe('copilot')
  })

  it('SessionView takes the provider of an inline session from its summary, not from an account it does not have', () => {
    const view = src('overview/SessionView.tsx')
    expect(view).toMatch(/inlineProvider\(summary\)/)
    expect(view).toMatch(/const codex = inline \? /)
    expect(view).toMatch(/const copilot = inline \? /)
    // a chat on another Mac has no profile
    expect(view).toMatch(/summary\.profileId === ''/)
  })

  it('withProvider tags a Codex or Copilot account and leaves Claude as it is', () => {
    const base = row('a')
    expect(withProvider(base, { provider: 'codex' })).toEqual({ ...base, provider: 'codex' })
    expect(withProvider(base, { provider: 'copilot' })).toEqual({ ...base, provider: 'copilot' })
    expect(withProvider(base, { provider: 'claude' })).toBe(base)
    expect(withProvider(base, {})).toBe(base)
    expect(withProvider(base, undefined)).toBe(base)
  })

  it('the host tags every summary it lists and emits: a Codex session and chat, a Copilot session', async () => {
    const h = codexHarness()
    const session = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hi' })
    const chat = await h.manager.startChat({ accountId: 'x1' })
    await until(() => h.current(session.id).status === 'idle', 'the turn')
    expect(h.current(session.id).provider).toBe('codex')
    expect(h.current(chat.id).provider).toBe('codex') // a chat before its first turn carries no codexMode and no thread: only the field can tell
    expect(h.current(chat.id).codexMode).toBeUndefined()
    expect(h.summaries(session.id).length).toBeGreaterThan(0)
    expect(h.summaries(session.id).every((s) => s.provider === 'codex')).toBe(true)
    const claude = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    expect(h.current(claude.id).provider).toBeUndefined()
    expect(h.summaries(claude.id).every((s) => s.provider === undefined)).toBe(true)

    const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
    const fake = createFakeCopilotSessions({})
    const c = createHarness([makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })], [copilot], { openCopilot: fake.open })
    const cs = await c.manager.start({ profileId: 'pk', projectPath: '/tmp/project' })
    expect(c.manager.list().find((x) => x.id === cs.id)?.provider).toBe('copilot')
    expect(c.summaries(cs.id).every((x) => x.provider === 'copilot')).toBe(true)
  })

  it('the contract has the add-only field', () => {
    expect(raw('src/shared/contracts.ts')).toMatch(/provider\?: 'claude' \| 'codex' \| 'copilot'/)
  })
})

describe('an inline session asks the other Mac for nothing that is not routed (FIX 3)', () => {
  it('models and usage are not asked of the shown side for an inline session; the model picker says where the list is', () => {
    const view = src('overview/SessionView.tsx')
    expect(view).toMatch(/useModels\(.*inline !== undefined\)/)
    expect(view).toMatch(/useAccountUsage\(inline \? null :/)
    expect(view).toMatch(/Models are listed on/)
    expect(src('chat/pickers/useModels.ts')).toMatch(/skip/)
  })
})

describe('docs (rule 11)', () => {
  it('the development log says how an inline session looks', () => {
    const readme = raw('docs/DEVELOPMENT.md')
    expect(readme).toMatch(/Part 128b/)
    expect(readme).toMatch(/`● <name>`/)
  })
})

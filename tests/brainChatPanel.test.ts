import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  const state = {
    listeners: [] as Array<(payload: { sessionId: string; event: unknown }) => void>,
    resolveEvents: [] as Array<(events: unknown[]) => void>
  }
  const api = {
    on: (channel: string, fn: (payload: { sessionId: string; event: unknown }) => void) => {
      if (channel !== 'session:event') return () => undefined
      state.listeners.push(fn)
      return () => {
        state.listeners = state.listeners.filter((l) => l !== fn)
      }
    },
    sessions: {
      events: () => new Promise<unknown[]>((resolve) => state.resolveEvents.push(resolve)),
      send: async () => undefined,
      answer: async () => undefined,
      stop: async () => undefined,
      markRead: async () => undefined
    },
    settings: { get: async () => ({}), update: async () => ({}) },
    models: { list: async () => [] },
    slash: { list: async () => [] }
  }
  return { state, api }
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: fake.api }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))

import type { Account, BrainSnapshot, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { BrainChat, chatErrorText } from '../src/renderer/src/brain/BrainChat'
import { BrainPanel } from '../src/renderer/src/brain/BrainPanel'
import { BrainScreenView, escapeCloses, type BrainScreenHandlers } from '../src/renderer/src/brain/BrainScreen'
import { toBrainModel, type BrainInput } from '../src/renderer/src/brain/model'
import { brainUiReducer, initialBrainUi } from '../src/renderer/src/brain/uiState'
import { watchSessionEvents } from '../src/renderer/src/chat/useSessionEvents'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const acc = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null, ...over })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const SNAP: BrainSnapshot = {
  links: [],
  pending: { s1: { requestId: 'req-1', kind: 'permission', text: 'Bash: git push origin x' } },
  lastOutput: { s2: 'Edited the table' }
}
const input = (): BrainInput => ({
  summaries: [sess('s1', { status: 'waiting', waitingKind: 'permission' }), sess('s2', { status: 'working' })],
  accounts: [acc('a1', '2026-01-01T00:00:00.000Z')],
  authByAccount: {},
  usage: {},
  snapshot: SNAP,
  doneSeenAt: {},
  now: NOW
})
const noop = (): void => undefined
const handlers: BrainScreenHandlers = { onHover: noop, onLeave: noop, onOpen: noop, onClose: noop, onToggleNeeds: noop, onChooseView: noop, onOpenSession: noop, onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onZoomIn: noop, onZoomOut: noop, onZoomReset: noop }

describe('the side panel (slice 105b B4)', () => {
  const model = toBrainModel(input())
  const panel = (): string =>
    renderToStaticMarkup(createElement(BrainPanel, { neuron: model.neurons.find((n) => n.id === 's1')!, model, waiting: new Set<string>(), light: false, chat: createElement('span', null, 'CHAT'), handlers: { onClose: noop, onOpenSession: noop } }))
  it('shows the chat slot, Close agent and Open session, and no Allow, Deny or Could not answer', () => {
    const out = panel()
    expect(out).toContain('CHAT')
    expect(out).toContain('brain-panel-chat')
    expect(out).toContain('aria-label="Close agent"')
    expect(out).toContain('>Open session<')
    expect(out).not.toContain('>Allow<')
    expect(out).not.toContain('>Deny<')
    expect(out).not.toContain('Could not answer')
  })
  it('the panel is 480px wide', () => {
    const css = readFileSync(join(__dirname, '../src/renderer/src/brain/brain.css'), 'utf8')
    expect(css).toMatch(/\.brain-panel \{[^}]*width: 480px/)
  })
  it('BrainScreenView renders renderChat for the open neuron', () => {
    const out = renderToStaticMarkup(
      createElement(BrainScreenView, { model, ui: { ...initialBrainUi, openId: 's2' }, handlers, sizes: {}, waiting: new Set<string>(), zoomPercent: '100%', level: 0, renderChat: (n) => 'chat:' + n.id })
    )
    expect(out).toContain('chat:s2')
    expect(out).not.toContain('chat:s1')
  })
})

describe('BrainChat (B5.2)', () => {
  it('the composer placeholder is Message <title>', () => {
    const out = renderToStaticMarkup(createElement(BrainChat, { sessionId: 's2', title: 'Test-s2', codex: false, unread: false }))
    expect(out).toContain('Message Test-s2')
  })
  it('chatErrorText strips the remote-method prefix', () => {
    expect(chatErrorText(new Error("Error invoking remote method 'sessions:answer': Error: Request is gone"))).toBe('Request is gone')
    expect(chatErrorText('plain')).toBe('plain')
  })
})

describe('watchSessionEvents (B5.1)', () => {
  beforeEach(() => {
    fake.state.listeners = []
    fake.state.resolveEvents = []
  })
  const ev = (id: string): ChatEvent => ({ type: 'user_message', id, text: id, attachments: [], at: '2026-11-24T10:00:00.000Z' })
  const run = (id: string): { out: { current: ChatEvent[] }; stop: () => void } => {
    const out = { current: [] as ChatEvent[] }
    const stop = watchSessionEvents(id, (update) => {
      out.current = typeof update === 'function' ? update(out.current) : update
    })
    return { out, stop }
  }
  it('takes the snapshot, then folds events of the same session and ignores another session', async () => {
    const { out } = run('s1')
    fake.state.listeners.forEach((l) => l({ sessionId: 's1', event: ev('early') }))
    expect(out.current).toEqual([])
    fake.state.resolveEvents[0]!([ev('e1')])
    await Promise.resolve()
    await Promise.resolve()
    expect(out.current.map((e) => (e as { id: string }).id)).toEqual(['e1'])
    fake.state.listeners.forEach((l) => l({ sessionId: 's1', event: ev('e2') }))
    fake.state.listeners.forEach((l) => l({ sessionId: 's2', event: ev('other') }))
    expect(out.current.map((e) => (e as { id: string }).id)).toEqual(['e1', 'e2'])
  })
  it('a snapshot that answers after the stop is dropped', async () => {
    const seen: ChatEvent[][] = []
    const stop = watchSessionEvents('s1', (update) => {
      if (typeof update !== 'function') seen.push(update)
    })
    seen.length = 0
    stop()
    fake.state.resolveEvents[0]!([ev('late')])
    await Promise.resolve()
    await Promise.resolve()
    expect(seen).toEqual([])
    expect(fake.state.listeners).toHaveLength(0)
  })
})

describe('Escape (B5.6)', () => {
  const el = (tag: string, attrs: Record<string, string> = {}): Element => {
    const matches = (selector: string): boolean => (selector === '[contenteditable]' ? 'contenteditable' in attrs : false)
    return { tagName: tag.toUpperCase(), matches, closest: (selector: string) => (matches(selector) ? ({} as Element) : null) } as unknown as Element
  }
  it('closes with the body focused; not from a textarea, an input or a contenteditable; not when handled', () => {
    expect(escapeCloses({ defaultPrevented: false }, el('body'))).toBe(true)
    expect(escapeCloses({ defaultPrevented: false }, null)).toBe(true)
    expect(escapeCloses({ defaultPrevented: false }, el('textarea'))).toBe(false)
    expect(escapeCloses({ defaultPrevented: false }, el('input'))).toBe(false)
    expect(escapeCloses({ defaultPrevented: false }, el('div', { contenteditable: 'true' }))).toBe(false)
    expect(escapeCloses({ defaultPrevented: true }, el('body'))).toBe(false)
  })
})

describe('the ui state (B5.7)', () => {
  it('open s1 then open s2 switches the panel; there is no answerError', () => {
    let ui = brainUiReducer(initialBrainUi, { type: 'open', id: 's1' })
    ui = brainUiReducer(ui, { type: 'open', id: 's2' })
    expect(ui.openId).toBe('s2')
    expect('answerError' in initialBrainUi).toBe(false)
    expect('answerError' in ui).toBe(false)
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))

import type { Account, SessionSummary, Space } from '../src/shared/contracts'
import { BrainScreenView, type BrainScreenHandlers } from '../src/renderer/src/brain/BrainScreen'
import { ACCOUNT_COLOR } from '../src/renderer/src/brain/lenses/colors'
import { toSpacesModel } from '../src/renderer/src/brain/lenses/spaces'
import { LOBE_HUES, toBrainModel } from '../src/renderer/src/brain/model'
import { build, syncLayout } from '../src/renderer/src/brain/layout'
import { initialBrainUi } from '../src/renderer/src/brain/uiState'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const CHAT = '/scratch/chat-cwd'
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const sess = (id: string, projectPath: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath, status: 'idle', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const space = (path: string, over: Partial<Space> = {}): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over })
const spacesOf = (summaries: SessionSummary[], spaces: Space[]) => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending: {}, lastOutput: {} }, doneSeenAt: {}, now: NOW })
  return { model, out: toSpacesModel(model, { summaries, spaces, chatFolder: CHAT }) }
}
const idsOf = (out: ReturnType<typeof spacesOf>['out']): string[] => out.accounts.map((a) => a.id)

describe('toSpacesModel (slice 169b B4)', () => {
  it('groups: a space with its worktree session, then other, then chats', () => {
    const summaries = [sess('s1', '/r/a'), sess('s2', '/r/a'), sess('s3', '/r/a'), sess('s4', '/r/a/.claude/worktrees/w'), sess('s5', CHAT), sess('s6', '/r/x')]
    const { out } = spacesOf(summaries, [space('/r/a', { worktreePaths: ['/r/a/.claude/worktrees/w'] })])
    expect(idsOf(out)).toEqual(['space:/r/a', 'other', 'chats'])
    expect(out.neurons.filter((n) => n.accountId === 'space:/r/a').map((n) => n.id).sort()).toEqual(['s1', 's2', 's3', 's4'])
    expect(out.neurons.find((n) => n.id === 's5')!.accountId).toBe('chats')
    expect(out.neurons.find((n) => n.id === 's6')!.accountId).toBe('other')
  })
  it('ten spaces with one session each: eight lobes, then Other spaces with two neurons', () => {
    const spaces = Array.from({ length: 10 }, (_, i) => space(`/r/s${i}`))
    const summaries = spaces.map((s, i) => sess(`s${i}`, s.path))
    const { out } = spacesOf(summaries, spaces)
    expect(idsOf(out)).toEqual([...Array.from({ length: 8 }, (_, i) => `space:/r/s${i}`), 'other'])
    const other = out.accounts[8]!
    expect(other.line1).toBe('Other spaces')
    expect(out.neurons.filter((n) => n.accountId === 'other')).toHaveLength(2)
    expect(out.neurons).toHaveLength(10)
  })
  it('a favorite comes before a non-favorite listed first; a hidden space with a session comes after both', () => {
    const spaces = [space('/r/alpha'), space('/r/hid', { hidden: true }), space('/r/zeta', { favorite: true })]
    const summaries = [sess('s1', '/r/alpha'), sess('s2', '/r/hid'), sess('s3', '/r/zeta')]
    const { out } = spacesOf(summaries, spaces)
    expect(idsOf(out)).toEqual(['space:/r/zeta', 'space:/r/alpha', 'space:/r/hid'])
  })
  it('a space without a shown session has no lobe', () => {
    const { out } = spacesOf([sess('s1', '/r/a')], [space('/r/a'), space('/r/b')])
    expect(idsOf(out)).toEqual(['space:/r/a'])
  })
  it('line 2: 1 session; 3 sessions with working and needs you; two spaces named app carry the path hint', () => {
    const one = spacesOf([sess('s1', '/r/a')], [space('/r/a')])
    expect(one.out.accounts[0]!.line2).toBe('1 session · 0 working')
    const summaries = [sess('s1', '/r/a', { status: 'working' }), sess('s2', '/r/a', { status: 'working' }), sess('s3', '/r/a', { status: 'waiting', waitingKind: 'question' })]
    const three = spacesOf(summaries, [space('/r/a')])
    expect(three.out.accounts[0]!.line2).toBe('3 sessions · 2 working · 1 needs you')
    const dupes = spacesOf([sess('s1', '/r/one/app'), sess('s2', '/r/two/app')], [space('/r/one/app'), space('/r/two/app')])
    expect(dupes.out.accounts.map((a) => a.line1)).toEqual(['app · /r/one', 'app · /r/two'])
    expect(dupes.out.accounts[0]!.label).toBe('app · /r/one')
  })
  it('every neuron has the ring of its account and keeps it; every lobe is neutral without arcs', () => {
    const summaries = [sess('s1', '/r/a'), sess('s2', '/r/a', { accountId: 'a2' }), sess('s3', CHAT, { accountId: 'a2' })]
    const { model, out } = spacesOf(summaries, [space('/r/a')])
    for (const n of out.neurons) {
      const lobe = model.accounts.find((a) => a.id === n.ringAccountId)!
      expect(n.ring).toEqual(ACCOUNT_COLOR[LOBE_HUES.indexOf(lobe.hue as (typeof LOBE_HUES)[number])])
    }
    expect(out.neurons.map((n) => n.ringAccountId)).toEqual(['a1', 'a2', 'a2'])
    expect(out.neurons[1]!.ring).toEqual(ACCOUNT_COLOR[1])
    for (const a of out.accounts) {
      expect(a.hue).toBeNull()
      expect(a.arcs).toEqual([])
      expect(a.intensity).toBe(0)
    }
  })
  it('keeps the aria label with the account, and the other fields of the Accounts model', () => {
    const { model, out } = spacesOf([sess('s1', '/r/a', { status: 'working' })], [space('/r/a')])
    expect(out.neurons[0]!.aria).toBe(model.neurons[0]!.aria)
    expect(out.neurons[0]!.aria).toContain('Test-a1')
    expect(out.big).toBe(model.big)
    expect(out.needsCount).toBe(model.needsCount)
    expect(out.links).toEqual(model.links)
    expect(model.neurons[0]!.accountId).toBe('a1')
  })
  it('no sessions: no lobes', () => {
    expect(spacesOf([], [space('/r/a')]).out.accounts).toEqual([])
  })
})

describe('the Spaces legend (B4.6)', () => {
  const noop = (): void => undefined
  const handlers: BrainScreenHandlers = { onHover: noop, onLeave: noop, onOpen: noop, onClose: noop, onToggleNeeds: noop, onChooseView: noop, onOpenSession: noop, onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onZoomIn: noop, onZoomOut: noop, onZoomReset: noop }
  const render = (lens: 'accounts' | 'spaces'): string => {
    const { model, out } = spacesOf([sess('s1', '/r/a'), sess('s2', '/r/a', { accountId: 'a2' })], [space('/r/a')])
    return renderToStaticMarkup(createElement(BrainScreenView, { model: lens === 'spaces' ? out : model, ui: initialBrainUi, handlers, sizes: {}, waiting: new Set<string>(), zoomPercent: '100%', level: 0, lens, onChooseLens: noop, accountCount: 2 }))
  }
  it('Spaces shows a Ring line with one key per account that has a neuron; Accounts shows none', () => {
    const out = render('spaces')
    expect(out).toContain('>Ring<')
    expect(out).toContain('Test-a1')
    expect(out).toContain('Test-a2')
    expect(out).toContain(ACCOUNT_COLOR[0]!.dark)
    expect(out).toContain(ACCOUNT_COLOR[1]!.dark)
    expect(out).toContain('2 agents · 2 accounts')
    expect(render('accounts')).not.toContain('>Ring<')
  })
  it('the empty text of the Spaces lens', () => {
    const empty = renderToStaticMarkup(createElement(BrainScreenView, { model: spacesOf([], []).out, ui: initialBrainUi, handlers, sizes: {}, waiting: new Set<string>(), zoomPercent: '100%', level: 0, lens: 'spaces', onChooseLens: noop }))
    expect(empty).toContain('No open sessions. Start one with Cmd+N.')
    expect(empty).not.toContain('>Ring<')
  })
})

describe('the Spaces layout when a folder becomes a space (FIX 1)', () => {
  it('a lobe that lost its last neuron to a new space is dropped, and every lobe has a neuron', () => {
    const summaries = [sess('s1', '/r/a'), sess('s2', '/r/x')]
    const before = spacesOf(summaries, [space('/r/a')])
    expect(idsOf(before.out)).toEqual(['space:/r/a', 'other'])
    const M = build(before.out)
    const after = spacesOf(summaries, [space('/r/a'), space('/r/x')])
    syncLayout(M, after.out, M.anim.el)
    syncLayout(M, after.out, M.anim.el)
    expect(M.accs.map((a) => a.id).sort()).toEqual(['space:/r/a', 'space:/r/x'])
    expect(Object.keys(M.acc).sort()).toEqual(['space:/r/a', 'space:/r/x'])
    for (const a of M.accs) expect(M.nodes.some((n) => n.acc === a.id)).toBe(true)
  })
})

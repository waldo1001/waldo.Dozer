import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: { on: () => () => undefined, brain: { history: () => Promise.resolve([]) }, sessions: { answer: () => Promise.resolve(), handoverPreview: () => new Promise(() => undefined) } }
}))

import type { Account, SessionSummary } from '../src/shared/contracts'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { NeedsLens } from '../src/renderer/src/brain/lenses/needs/NeedsLens'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'
import { PALETTES } from '../src/shared/themes'

const NOW = Date.now()
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const sess = (id: string, title: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title, accountId: 'a1', projectPath: '/r/a', status: 'idle', startedAt: '2026-12-14T10:00:00.000Z', ...over })
const usageLimit = { at: ago(20), resetsAt: null, rateLimitType: null, overageDisabledReason: null }

type Pending = Record<string, { requestId: string; kind: 'permission' | 'question'; text: string }>
const render = (summaries: SessionSummary[], pending: Pending = {}): string => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending, lastOutput: {} }, doneSeenAt: {}, now: NOW })
  const props: LensProps = { model, summaries, accounts: ACCOUNTS, profiles: [], authByAccount: {}, spaces: [], chatFolder: '/scratch/chat', light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null, planetsGroup: 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(), now: NOW, onOpen: () => undefined, onOpenSession: () => undefined }
  return renderToStaticMarkup(createElement(NeedsLens, props))
}
const card = (html: string, title: string): string => {
  const cards = html.split('<article').slice(1)
  return cards.find((c) => c.includes(`>${title}<`)) ?? ''
}
const buttonsOf = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!)

const four = (): { summaries: SessionSummary[]; pending: Pending } => ({
  summaries: [
    sess('perm', 'Test-p', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(10) }),
    sess('q', 'Test-q', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(30) }),
    sess('err', 'Test-e', { status: 'error' }),
    sess('lim', 'Test-l', { status: 'idle', usageLimit }),
    sess('w', 'Test-w', { status: 'working' })
  ],
  pending: { perm: { requestId: 'r1', kind: 'permission', text: 'Bash ls' } }
})

describe('NeedsLens (slice 171)', () => {
  it('four items: the headline and the buttons of each card', () => {
    const { summaries, pending } = four()
    const html = render(summaries, pending)
    expect(html).toContain('4 sessions need you. Oldest: Test-q, waiting 30m.')
    expect(buttonsOf(card(html, 'Test-p'))).toEqual(['Allow', 'Deny', 'Open session'])
    expect(buttonsOf(card(html, 'Test-q'))).toEqual(['Answer', 'Open session'])
    expect(buttonsOf(card(html, 'Test-l'))).toEqual(['Hand over…', 'Open session'])
    expect(buttonsOf(card(html, 'Test-e'))).toEqual(['Open chat', 'Open session'])
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Radar of the sessions that need you"')
  })
  it('colours follow the theme (slice 176 B2): account labels are text colour, the waiting dot the needs fill, the error dot the failed colour', () => {
    const { summaries, pending } = four()
    const html = render(summaries, pending)
    expect(html).toMatch(/class="brain-needs-account"[^>]*fill="var\(--text\)"|fill="var\(--text\)"[^>]*class="brain-needs-account"/)
    expect(html).not.toMatch(/class="brain-needs-account"[^>]*fill="#/)
    expect(html).toContain(`fill="${PALETTES.dark.agents.needsFill}"`)
    expect(html).toContain(`fill="${PALETTES.dark.failed}"`)
    expect(html).toContain(`background:${PALETTES.dark.agents.accounts[0]}`)
  })
  it('one item: the singular headline', () => {
    const html = render([sess('q', 'Test-q', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(30) })])
    expect(html).toContain('1 session needs you: Test-q, waiting 30m.')
  })
  it('a permission without a request id: Allow and Deny are disabled', () => {
    const html = render([sess('perm', 'Test-p', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(5) })])
    const c = card(html, 'Test-p')
    expect(c).toMatch(/<button[^>]*disabled[^>]*>Allow<\/button>/)
    expect(c).toMatch(/<button[^>]*disabled[^>]*>Deny<\/button>/)
    expect(c).not.toMatch(/<button[^>]*disabled[^>]*>Open session<\/button>/)
  })
  it('a permission with a request id: Allow is enabled', () => {
    const html = render([sess('perm', 'Test-p', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(5) })], { perm: { requestId: 'r1', kind: 'permission', text: 'Bash ls' } })
    expect(card(html, 'Test-p')).not.toMatch(/<button[^>]*disabled[^>]*>Allow<\/button>/)
  })
  it('no items: Nothing needs you. and no svg', () => {
    const html = render([sess('w', 'Test-w', { status: 'working' })])
    expect(html).toContain('Nothing needs you.')
    expect(html).not.toContain('<svg')
  })
  it('an item 90 minutes old: its radar label ends in 60m+', () => {
    const html = render([sess('q', 'Test-q', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(90) })])
    expect(html).toContain('Test-q · 60m+')
  })
})

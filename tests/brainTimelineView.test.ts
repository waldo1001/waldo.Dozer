import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionStateChange, SessionStateKind, SessionSummary } from '../src/shared/contracts'

const history = vi.hoisted(() => ({ changes: [] as SessionStateChange[] }))
vi.mock('../src/renderer/src/lib/api', () => ({
  api: { on: () => () => undefined, settings: { get: () => new Promise(() => undefined), update: () => Promise.resolve({}) }, brain: { history: () => Promise.resolve([]) } }
}))
vi.mock('../src/renderer/src/brain/lenses/timeline/useHistory', () => ({ useHistory: () => history.changes }))

import { accountLabel, TimelineLens, TimelineView, tooltipLines } from '../src/renderer/src/brain/lenses/timeline/TimelineLens'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { summary } from './overviewHelpers'
import { PALETTES } from '../src/shared/themes'

const T = (h: number, m = 0): number => new Date(2026, 11, 14, h, m).getTime()
const iso = (h: number, m = 0): string => new Date(T(h, m)).toISOString()
const ch = (sessionId: string, state: SessionStateKind, h: number, m = 0): SessionStateChange => ({ sessionId, state, at: iso(h, m) })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath: '/r/a', status: 'idle', startedAt: iso(8), ...over })
const ACCOUNT = { id: 'a1', label: 'Test-acc', configDir: '/scratch/a1', lastAccountEmail: null, lastAuthState: 'logged_in' as const, lastAuthCheckedAt: null, createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null }
const props = (summaries: SessionSummary[]): LensProps => ({
  model: { neurons: [], accounts: [], links: [], big: false, maxTokens: 0, needsCount: 0 } as unknown as LensProps['model'],
  summaries,
  accounts: [ACCOUNT],
  profiles: [],
  authByAccount: {},
  spaces: [],
  chatFolder: '/scratch/chat-cwd',
  light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null, planetsGroup: 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(),
  now: T(18),
  onOpen: () => undefined,
  onOpenSession: () => undefined
})
const WAITS = [ch('s1', 'waiting', 10), ch('s1', 'idle', 10, 10), ch('s2', 'waiting', 11), ch('s2', 'idle', 11, 25)]
const view = (summaries: SessionSummary[], span: 2 | 8 | 24, changes: SessionStateChange[]): string =>
  renderToStaticMarkup(createElement(TimelineView, { ...props(summaries), span, changes, onSpan: () => undefined }))

describe('TimelineLens (slice 170)', () => {
  it('headline with waits, the span picker with 8h checked, a row per session', () => {
    history.changes = WAITS
    const html = renderToStaticMarkup(createElement(TimelineLens, props([sess('s1'), sess('s2')])))
    expect(html).toContain('Since 10:00 agents waited on you 35m in total; longest single wait 25m (Test-s2).')
    expect(html).toMatch(/role="radiogroup"[^>]*aria-label="Span"|aria-label="Span"[^>]*role="radiogroup"/)
    expect(html).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="true"[^>]*>8h</)
    expect(html).toMatch(/aria-checked="false"[^>]*>2h</)
    expect(html).toContain('Test-s1')
    expect(html).toContain('Test-s2')
  })
  it('no rows with span 2: the empty text, the picker and no headline', () => {
    const html = view([], 2, [])
    expect(html).toContain('Nothing happened in the last 2 hours.')
    expect(html).not.toContain('agents waited on you')
    expect(html).not.toContain('No agent waited')
    expect(html).toContain('aria-label="Span"')
  })
  it('no waits: the quiet headline', () => {
    expect(view([sess('s1')], 8, [ch('s1', 'working', 10)])).toContain('No agent waited on you since 10:00.')
  })
  it('colours follow the theme: working is ok, an out-of-usage bar is muted with stripes (P6), the account dot is its slot', () => {
    const html = view([sess('s1')], 8, [ch('s1', 'working', 10), ch('s1', 'limit', 12)])
    expect(html).toContain(`fill="${PALETTES.dark.ok}"`)
    expect(html).toContain(`fill="${PALETTES.dark.muted}"`)
    expect(html).toContain('url(#brain-timeline-hatch)')
    expect(html).toContain(`fill="${PALETTES.dark.agents.accounts[0]}"`)
    expect(html).not.toMatch(/fill="#C28418"/i)
  })
  it('legend: the states, done, no history recorded, and the accounts with a row', () => {
    const html = view([sess('s1')], 8, [ch('s1', 'working', 10)])
    for (const word of ['working', 'waiting for you', 'out of usage', 'idle', 'error', 'interrupted', 'done', 'no history recorded', 'Account', 'Test-acc']) expect(html).toContain(word)
  })
  it('legend: a row whose account is not in the overview shows "Unknown account", never the id', () => {
    const html = view([sess('s1', { accountId: 'gone-9f3c-uuid' })], 8, [ch('s1', 'working', 10)])
    expect(html).toContain('Unknown account')
    expect(html).not.toContain('gone-9f3c-uuid')
  })
  it('tooltip: the third line ends in the account label, "Unknown account" when there is none, nothing without an account', () => {
    const row = { title: 'Test-s1', accountId: 'gone-9f3c-uuid' } as Parameters<typeof tooltipLines>[0]
    const seg = { state: 'working', from: T(10), to: T(11) } as Parameters<typeof tooltipLines>[1]
    expect(tooltipLines(row, seg, accountLabel([ACCOUNT], 'a1'))[2]).toMatch(/ · Test-acc$/)
    expect(tooltipLines(row, seg, accountLabel([ACCOUNT], 'gone-9f3c-uuid'))[2]).toMatch(/ · Unknown account$/)
    expect(tooltipLines(row, seg, accountLabel([ACCOUNT], null))[2]).not.toContain(' · ')
  })
})

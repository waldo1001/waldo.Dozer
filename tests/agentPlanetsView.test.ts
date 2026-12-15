import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined, brain: { history: async () => [] }, usage: { samples: async () => [] }, sessions: { answer: async () => undefined } } }))

import type { Account, BrainSnapshot, SessionSummary } from '../src/shared/contracts'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { CARD_TEXT_W, PlanetsLens } from '../src/renderer/src/brain/lenses/planets/PlanetsLens'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { fitsLine } from '../src/renderer/src/brain/lenses/held/held'
import { PALETTES } from '../src/shared/themes'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-12-15T12:00:00.000Z')
const acc = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null, ...over })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath: '/r/alpha', startedAt: '2026-12-15T10:00:00.000Z', ...over })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z', { provider: 'codex' })]
const SPACES = [{ path: '/r/alpha', name: 'alpha', hidden: false }, { path: '/r/beta', name: 'beta', hidden: false }] as never

function props(over: { snapshot?: Partial<BrainSnapshot>; summaries?: SessionSummary[]; group?: 'account' | 'space'; whole?: string } = {}): LensProps & { width: number; height: number } {
  const summaries = over.summaries ?? [sess('s1', { status: 'waiting', waitingKind: 'permission', tokens: 18_400 }), sess('s2', { status: 'working', tokens: 2_000 }), sess('s3', { status: 'idle', accountId: 'a2', projectPath: '/r/beta' })]
  const snapshot: BrainSnapshot = {
    links: [{ readerId: 's2', targetId: 's1' }],
    pending: { s1: { requestId: 'req-1', kind: 'permission', text: 'Bash: npm test', whole: over.whole ?? 'npm test' } },
    lastOutput: {},
    ...over.snapshot
  }
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot, doneSeenAt: {}, now: NOW })
  return {
    model, summaries, accounts: ACCOUNTS, profiles: [], authByAccount: {}, spaces: SPACES, chatFolder: '/chat', light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null,
    planetsGroup: over.group ?? 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(), now: NOW, onOpen: () => undefined, onOpenSession: () => undefined, width: 1280, height: 700
  }
}
const render = (p: LensProps & { width: number; height: number }): string => renderToStaticMarkup(createElement(PlanetsLens, p))

describe('PlanetsLens (slice 178 B6, B7)', () => {
  it('grouped by space it shows Spaces pressed and one ring key per account; the text burn rate never occurs', () => {
    const out = render(props({ group: 'space' }))
    expect(out).toMatch(/aria-pressed="true"[^>]*>Spaces</)
    expect(out).toMatch(/aria-pressed="false"[^>]*>Accounts</)
    expect(out.match(/class="brain-ring"/g)).toHaveLength(2)
    expect(out).toContain('Test-a1')
    expect(out).toContain('Test-a2')
    expect(out).not.toContain('burn rate')
    const byAccount = render(props())
    expect(byAccount).toMatch(/aria-pressed="true"[^>]*>Accounts</)
    expect(byAccount).not.toContain('class="brain-ring"')
    expect(byAccount).not.toContain('burn rate')
  })
  it('the header tools: 2D and 3D, the zoom group with its percent, and the footer says what the orbits and moons mean', () => {
    const out = render(props())
    expect(out).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>2D</)
    expect(out).toMatch(/role="radio"[^>]*aria-checked="false"[^>]*>3D</)
    expect(out).toContain('aria-label="Zoom out"')
    expect(out).toMatch(/aria-label="Reset zoom"[^>]*>100%</)
    expect(out).toContain('Orbits, inner to outer: working, idle, done')
    expect(out).toContain('Moons: tasks')
    expect(out).toContain('unread')
  })
  it('a waiting session shows its card with Allow for a short command and Review for a long one', () => {
    const short = render(props())
    expect(short).toContain('data-card="s1"')
    expect(short).toContain('npm test')
    expect(short).toMatch(/<button[^>]*>Allow</)
    expect(short).toMatch(/<button[^>]*>Deny</)
    expect(short).not.toContain('>Review<')
    const long = render(props({ whole: 'git commit -m "' + 'a long message '.repeat(12) + '"' }))
    expect(long).toMatch(/<button[^>]*>Review</)
    expect(long).not.toContain('>Allow<')
    const multi = render(props({ whole: 'echo a\necho b' }))
    expect(multi).toMatch(/<button[^>]*>Review</)
  })
  it('the command line of a card is 190 - 2 x 10 padding - 2 x 2 border = 166 px; a command of 168 px does not fit it', () => {
    expect(CARD_TEXT_W).toBe(166)
    expect(fitsLine('x', CARD_TEXT_W, () => 168)).toBe(false)
    expect(fitsLine('x', CARD_TEXT_W, () => 166)).toBe(true)
    // 24 characters of the 7.2 px static measure are 172.8 px: Review.
    expect(render(props({ whole: 'a'.repeat(24) }))).toMatch(/<button[^>]*>Review</)
    expect(render(props({ whole: 'a'.repeat(23) }))).toMatch(/<button[^>]*>Allow</)
  })
  it('a held session whose cell is too narrow gets a line, no buttons', () => {
    const two = [sess('s1', { status: 'waiting', waitingKind: 'permission' }), sess('s4', { status: 'waiting', waitingKind: 'permission' })]
    const out = render({ ...props({ summaries: two }), width: 300 })
    expect(out).toContain('data-card="s1"')
    expect(out).toContain('data-card="s4"')
    expect(out).toContain('brain-planet-line')
    expect(out).not.toContain('>Allow<')
    expect(out).not.toContain('>Review<')
  })
  it('every session has a button with its aria text; the empty text without sessions', () => {
    const p = props()
    const out = render(p)
    for (const n of p.model.neurons) expect(out).toContain(`aria-label="${n.aria}"`)
    expect(out.match(/<button[^>]*data-session="/g)).toHaveLength(3)
    expect(out).not.toContain('No open sessions')
    const empty = render(props({ summaries: [] }))
    expect(empty).toContain('No open sessions. Start one with Cmd+N.')
  })
  it('Needs me only is a prop, not a button of the lens', () => {
    expect(render({ ...props(), needsOnly: true })).not.toContain('Needs me only')
  })
})

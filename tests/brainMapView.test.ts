import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Account, SessionSummary, Space } from '../src/shared/contracts'
import { MapLens } from '../src/renderer/src/brain/lenses/map/MapLens'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'
import { PALETTES } from '../src/shared/themes'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const CHAT = '/scratch/chat-cwd'
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const sess = (id: string, projectPath: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath, status: 'idle', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const space = (path: string): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false })
const noop = (): void => undefined
const render = (summaries: SessionSummary[], spaces: Space[] = [space('/r/a')]): string => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending: {}, lastOutput: {} }, doneSeenAt: {}, now: NOW })
  const props: LensProps = { model, summaries, accounts: ACCOUNTS, profiles: [], authByAccount: {}, spaces, chatFolder: CHAT, light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null, planetsGroup: 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(), now: NOW, onOpen: noop, onOpenSession: noop }
  return renderToStaticMarkup(createElement(MapLens, { ...props, width: 1000, height: 600 }))
}

describe('MapLens (slice 173)', () => {
  it('one frame per account, a clipPath per tile, a large tile shows its title and 412k · working', () => {
    const out = render([sess('s1', '/r/a', { status: 'working', tokens: 412_000 }), sess('s2', '/r/a', { accountId: 'a2', tokens: 20_000 })])
    expect(out.match(/class="map-frame"/g)).toHaveLength(2)
    expect(out.match(/<clipPath/g)).toHaveLength(2)
    expect(out).toContain('Test-s1')
    expect(out).toContain('412k · working')
  })
  it('the legend names the states and every shown account', () => {
    const out = render([sess('s1', '/r/a'), sess('s2', '/r/a', { accountId: 'a2' })])
    for (const t of ['working', 'needs you', 'error', 'idle / interrupted', 'done']) expect(out).toContain(t)
    expect(out).toContain('Test-a1')
    expect(out).toContain('Test-a2')
  })
  it('a needs-you tile pulses; a quiet one does not', () => {
    const out = render([sess('s1', '/r/a', { status: 'waiting', waitingKind: 'question' }), sess('s2', '/r/a')])
    expect(out.match(/map-pulse/g)).toHaveLength(1)
  })
  it('colours follow the theme (slice 176 B2): a working tile is ok, a waiting one the needs fill, a frame its account slot', () => {
    const out = render([sess('s1', '/r/a', { status: 'working', tokens: 400_000 }), sess('s2', '/r/a', { status: 'waiting', waitingKind: 'question', tokens: 300_000 })])
    expect(out).toContain(`fill="${PALETTES.dark.ok}"`)
    expect(out).toContain(`fill="${PALETTES.dark.agents.needsFill}"`)
    expect(out).toContain(`stroke="${PALETTES.dark.agents.accounts[0]}"`)
    expect(out).not.toMatch(/#C28418|#35A37B/i)
  })
  it('no sessions: only the empty text', () => {
    const out = render([])
    expect(out).toContain('No open sessions. Start one with Cmd+N.')
    expect(out).not.toContain('<svg')
    expect(out).not.toContain('idle / interrupted')
  })
})

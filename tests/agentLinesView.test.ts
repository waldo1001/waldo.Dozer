import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    on: () => () => undefined,
    brain: { history: () => Promise.resolve([]) },
    usage: { samples: () => Promise.resolve([]) },
    sessions: { answer: () => Promise.resolve(), handoverPreview: () => new Promise(() => undefined) }
  }
}))

import type { Account, BrainPending, SessionSummary, Space } from '../src/shared/contracts'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { LinesLens } from '../src/renderer/src/brain/lenses/lines/LinesLens'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'
import { PALETTES } from '../src/shared/themes'

const NOW = Date.now()
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
const CHAT = '/scratch/chat-cwd'
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const space = (path: string): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false })
const SPACES = [space('/r/alpha'), space('/r/beta'), space('/r/gamma')]
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath: '/r/alpha', status: 'idle', startedAt: '2026-12-14T10:00:00.000Z', ...over })
const usageLimit = { at: ago(20), resetsAt: null, rateLimitType: null, overageDisabledReason: null }

const props = (summaries: SessionSummary[], pending: Record<string, BrainPending> = {}, doneSeenAt: Record<string, number> = {}): LensProps => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending, lastOutput: {} }, doneSeenAt, now: NOW })
  return { model, summaries, accounts: ACCOUNTS, profiles: [], authByAccount: {}, spaces: SPACES, chatFolder: CHAT, light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null, planetsGroup: 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(), now: NOW, onOpen: () => undefined, onOpenSession: () => undefined }
}
const render = (summaries: SessionSummary[], pending: Record<string, BrainPending> = {}, doneSeenAt: Record<string, number> = {}, width = 1280): string =>
  renderToStaticMarkup(createElement(LinesLens, { ...props(summaries, pending, doneSeenAt), width, height: 700 }))
const buttonsOf = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!)
/** The markup of the train that holds `title`, from its container to the next train. */
const trainOf = (html: string, title: string): string => html.split('class="lines-train').slice(1).find((t) => t.includes(`>${title}<`)) ?? ''

describe('LinesLens held trains (slice 179 B4)', () => {
  it('a permission whose whole command shows offers Allow and Deny; a 300 character one offers Review and Deny', () => {
    const waiting = sess('perm', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(10) })
    const short = render([waiting], { perm: { requestId: 'r1', kind: 'permission', text: 'Bash: {"command":"npm test"}', whole: 'npm test' } })
    expect(buttonsOf(trainOf(short, 'Test-perm'))).toEqual(['Test-perm', 'Allow', 'Deny'])
    expect(trainOf(short, 'Test-perm')).toContain('npm test')
    const long = render([waiting], { perm: { requestId: 'r1', kind: 'permission', text: 'Bash: {"command":"x"}', whole: 'x'.repeat(300) } })
    expect(buttonsOf(trainOf(long, 'Test-perm'))).toEqual(['Test-perm', 'Review', 'Deny'])
    const none = render([waiting], { perm: { requestId: 'r1', kind: 'permission', text: 'Bash: {"command":"npm test"}' } })
    expect(buttonsOf(trainOf(none, 'Test-perm'))).toEqual(['Test-perm', 'Review', 'Deny'])
  })

  it('Allow shows only when the command fits the line the train really has (the train less padding and border)', () => {
    // 3 spaces at 1196 px: a platform is 252 wide, a train 200, its line 200 - 23 = 177 px; the server measure is 7.2 px a character.
    const at = (command: string): string =>
      render(
        [sess('perm', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(1) }), sess('b', { projectPath: '/r/beta' }), sess('c', { projectPath: '/r/gamma' })],
        { perm: { requestId: 'r1', kind: 'permission', text: 'Bash: {"command":"x"}', whole: command } },
        {},
        1196
      )
    expect(trainOf(at('a'.repeat(24)), 'Test-perm')).toContain('left:')
    expect(trainOf(at('a'.repeat(24)), 'Test-perm')).toContain('width:200px')
    expect(buttonsOf(trainOf(at('a'.repeat(24)), 'Test-perm'))).toEqual(['Test-perm', 'Allow', 'Deny'])
    // 25 characters measure 180 px: 3 px too wide for the line, though not for the 200 - 20 the train once assumed.
    expect(buttonsOf(trainOf(at('a'.repeat(25)), 'Test-perm'))).toEqual(['Test-perm', 'Review', 'Deny'])
  })

  it('an error offers Open chat, out of usage Hand over…, a question Answer', () => {
    const out = render([
      sess('err', { status: 'error' }),
      sess('lim', { status: 'idle', usageLimit }),
      sess('q', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(5) })
    ])
    expect(buttonsOf(trainOf(out, 'Test-err'))).toContain('Open chat')
    expect(buttonsOf(trainOf(out, 'Test-lim'))).toContain('Hand over…')
    expect(buttonsOf(trainOf(out, 'Test-q'))).toContain('Answer')
  })

  it('the wait is in minutes, from 60 minutes in hours', () => {
    const out = render([sess('q1', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(12) }), sess('q2', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(135) })])
    expect(trainOf(out, 'Test-q1')).toContain('<b>12m</b>')
    expect(trainOf(out, 'Test-q2')).toContain('<b>2h</b>')
  })
})

describe('LinesLens picture (slice 179 B2, B4)', () => {
  it('a stopped session says stopped, an idle one idle, a done one done, a working one its tokens', () => {
    const out = render([sess('st', { status: 'interrupted' }), sess('id'), sess('dn', { status: 'done' }), sess('wk', { status: 'working', tokens: 412_000 })], {}, { dn: NOW - 1000 })
    expect(trainOf(out, 'Test-st')).toContain('>stopped<')
    expect(trainOf(out, 'Test-id')).toContain('>idle<')
    expect(trainOf(out, 'Test-dn')).toContain('>done<')
    expect(trainOf(out, 'Test-wk')).toContain('>412k<')
  })

  it('the captions, the platforms and the accounts', () => {
    const out = render([sess('s1', { status: 'working' }), sess('s2', { status: 'working', accountId: 'a2', projectPath: '/r/beta' })])
    for (const t of ['Accounts', 'Spaces', 'Usage ahead', 'alpha', 'beta', 'Test-a1', 'Test-a2', 'usage unknown', 'now']) expect(out).toContain(t)
    expect(out).not.toContain('No open sessions.')
  })

  it('without sessions only the empty text and the accounts', () => {
    const out = render([])
    expect(out).toContain('No open sessions. Start one with Cmd+N.')
    expect(out).toContain('Usage ahead')
    expect(out).not.toContain('lines-train')
  })

  it('every train is a button, or holds one with the aria text of its session', () => {
    const summaries = [sess('a', { status: 'working' }), sess('b'), sess('c', { status: 'error' }), sess('d', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(3) }), sess('e', { status: 'interrupted' })]
    const out = render(summaries)
    const model = props(summaries).model
    for (const n of model.neurons) expect(out).toMatch(new RegExp(`<button[^>]*aria-label="${n.aria.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`))
    expect(out.match(/class="lines-train/g)).toHaveLength(model.neurons.length)
  })

  it('the canvas lies under the trains and is decoration', () => {
    const out = render([sess('s1', { status: 'working' })])
    expect(out).toMatch(/<canvas[^>]*aria-hidden="true"/)
  })
})

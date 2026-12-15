import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Account, BrainSnapshot, SessionSummary } from '../src/shared/contracts'
import { BrainTags, tagLines } from '../src/renderer/src/brain/BrainTags'
import { tokensLabel, toBrainModel, type BrainInput } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const acc = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null, ...over })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const SNAP: BrainSnapshot = {
  links: [{ readerId: 's2', targetId: 's1' }],
  pending: { s1: { requestId: 'req-1', kind: 'permission', text: 'Bash: git push origin x' }, s3: { requestId: 'req-3', kind: 'question', text: 'A or B?' } },
  lastOutput: { s2: 'Edited the table' }
}
const input = (): BrainInput => ({
  summaries: [sess('s1', { status: 'waiting', waitingKind: 'permission', tokens: 18_400 }), sess('s2', { status: 'working', tokens: 2_000 }), sess('s3', { status: 'waiting', waitingKind: 'question' }), sess('s4', { status: 'working', accountId: 'a2' })],
  accounts: [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z', { provider: 'codex' })],
  authByAccount: {},
  usage: {},
  snapshot: SNAP,
  doneSeenAt: {},
  now: NOW
})
const model = toBrainModel(input())
const n = (id: string) => model.neurons.find((x) => x.id === id)!

describe('tagLines (slice 105a B3)', () => {
  it('level 0 has no lines; level 1 is the title, with needs you for a waiting one', () => {
    expect(tagLines(n('s1'), 0)).toEqual([])
    expect(tagLines(n('s1'), 1)).toEqual(['Test-s1 · needs you'])
    expect(tagLines(n('s2'), 1)).toEqual(['Test-s2'])
  })
  it('level 2 adds the meta line with the tokens', () => {
    expect(tagLines(n('s1'), 2)[1]).toBe(`Claude · Test-a1 · waiting for you · ${tokensLabel(18_400)}`)
    expect(tagLines(n('s1'), 2)[1]).toBe('Claude · Test-a1 · waiting for you · 18k tokens')
  })
  it('level 3 ends with the kind and the text', () => {
    expect(tagLines(n('s1'), 3).slice(-2)).toEqual(['Pending permission', 'Bash: git push origin x'])
    expect(tagLines(n('s2'), 3).slice(-2)).toEqual(['Last output', 'Edited the table'])
  })
})

describe('BrainTags (slice 105a B3)', () => {
  it('renders nothing at level 0 and one aria-hidden tag per neuron at level 1', () => {
    expect(renderToStaticMarkup(createElement(BrainTags, { model, level: 0 }))).toBe('')
    const out = renderToStaticMarkup(createElement(BrainTags, { model, level: 1 }))
    expect(out.match(/data-tag="/g)).toHaveLength(4)
    expect(out.match(/aria-hidden="true"/g)).toHaveLength(4)
    expect(out).toContain('brain-tag-wait')
  })
})

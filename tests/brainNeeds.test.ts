import { describe, expect, it } from 'vitest'
import type { Account, SessionStateChange, SessionSummary } from '../src/shared/contracts'
import { RMAX, radius, toNeeds } from '../src/renderer/src/brain/lenses/needs/radar'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-12-14T12:00:00.000Z')
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const sess = (id: string, title: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title, accountId: 'a1', projectPath: '/r/a', status: 'idle', startedAt: '2026-12-14T10:00:00.000Z', ...over })
const run = (summaries: SessionSummary[], changes: SessionStateChange[] = [], pending: Record<string, { requestId: string; kind: 'permission' | 'question'; text: string }> = {}) => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending, lastOutput: {} }, doneSeenAt: {}, now: NOW })
  return toNeeds({ model, summaries, changes, now: NOW })
}
const usageLimit = { at: ago(20), resetsAt: null, rateLimitType: null, overageDisabledReason: null }

describe('toNeeds (slice 171)', () => {
  it('order: four items, oldest wait first; a working session is not an item', () => {
    const summaries = [
      sess('perm', 'Test-p', { status: 'waiting', waitingKind: 'permission', needsMeSince: ago(10) }),
      sess('q', 'Test-q', { status: 'waiting', waitingKind: 'question', needsMeSince: ago(30) }),
      sess('err', 'Test-e', { status: 'error' }),
      sess('lim', 'Test-l', { status: 'idle', usageLimit }),
      sess('w', 'Test-w', { status: 'working' })
    ]
    const changes: SessionStateChange[] = [
      { sessionId: 'err', state: 'error', at: ago(5) },
      { sessionId: 'lim', state: 'limit', at: ago(20) }
    ]
    const items = run(summaries, changes, { perm: { requestId: 'r1', kind: 'permission', text: 'Bash ls' } })
    expect(items.map((i) => i.id)).toEqual(['q', 'lim', 'perm', 'err'])
    expect(items.map((i) => i.kind)).toEqual(['Question', 'Out of usage', 'Permission', 'Error'])
    expect(items.map((i) => Math.round(i.ageMs / 60_000))).toEqual([30, 20, 10, 5])
    expect(items.find((i) => i.id === 'perm')!.requestId).toBe('r1')
    expect(items.find((i) => i.id === 'q')!.requestId).toBeNull()
    expect(items.find((i) => i.id === 'perm')!.text).toBe('Bash ls')
  })
  it('an error session with no history has age 0', () => {
    const items = run([sess('err', 'Test-e', { status: 'error' })])
    expect(items).toHaveLength(1)
    expect(items[0]!.ageMs).toBe(0)
  })
  it('radius: 18 at 0, the same cap at 60 and 240 minutes', () => {
    expect(RMAX).toBe(230)
    expect(radius(0)).toBe(18)
    expect(radius(60)).toBeCloseTo(18 + 230 * 0.92, 9)
    expect(radius(240)).toBeCloseTo(18 + 230 * 0.92, 9)
  })
  it('two items of the same age: title A-Z', () => {
    const items = run([sess('s1', 'Test-b', { status: 'error' }), sess('s2', 'Test-a', { status: 'error' })])
    expect(items.map((i) => i.title)).toEqual(['Test-a', 'Test-b'])
  })
})

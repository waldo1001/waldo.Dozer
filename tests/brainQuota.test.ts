import { describe, expect, it } from 'vitest'
import type { Account, UsageSample } from '../src/shared/contracts'
import type { BrainModelInput, BrainNeuron } from '../src/renderer/src/brain/model'
import { quotaHeadline, toQuota } from '../src/renderer/src/brain/lenses/quota/quota'

/** A local time on a fixed day, so `clock()` (local `HH:MM`) reads the same in every timezone. */
const at = (h: number, m = 0): number => new Date(2026, 11, 14, h, m).getTime()
const iso = (ms: number): string => new Date(ms).toISOString()
const acc = (id: string, createdAt: string, deletedAt: string | null = null): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const neuron = (id: string, accountId: string, tokens: number | null, over: Partial<BrainNeuron> = {}): BrainNeuron => ({ id, title: `Test-${id}`, accountId, tokens, look: 'idle', ...over }) as BrainNeuron
const modelOf = (neurons: BrainNeuron[] = []): BrainModelInput => ({
  neurons,
  accounts: [
    { id: 'a1', label: 'Test-a1', line1: 'Test-a1', line2: '', hue: 1, intensity: 0, arcs: [] },
    { id: 'a2', label: 'Test-a2', line1: 'Test-a2 · Max', line2: '', hue: 2, intensity: 0, arcs: [] }
  ],
  links: [],
  big: false,
  maxTokens: 0,
  needsCount: 0
})
/** One sample: `windows[0]` is the first window, `second` an optional `7d` window. */
const sample = (when: number, percent: number, over: { key?: string; label?: string; resetsAt?: number | null; second?: number } = {}): UsageSample => ({
  at: iso(when),
  windows: [
    { key: over.key ?? 'five_hour', label: over.label ?? '5h', percent, resetsAt: over.resetsAt === undefined ? iso(at(15, 30)) : over.resetsAt === null ? null : iso(over.resetsAt) },
    ...(over.second === undefined ? [] : [{ key: 'seven_day', label: '7d', percent: over.second, resetsAt: null }])
  ]
})
const cardsOf = (list: UsageSample[], now = at(14), neurons: BrainNeuron[] = []) => toQuota({ accounts: ACCOUNTS, model: modelOf(neurons), samples: { a1: list }, now })
const only = (list: UsageSample[], now = at(14)) => cardsOf(list, now)[0]!

describe('toQuota projection (slice 172)', () => {
  it('24% per hour reaching 100% exactly at the reset does not warn', () => {
    const card = only([sample(at(13), 40), sample(at(13, 30), 52), sample(at(14), 64)])
    expect(card.warn).toBe(false)
    expect(card.status).toBe('at this rate: ~100% at reset')
    expect(card.projection).toEqual({ from: { at: at(14), percent: 64 }, to: { at: at(15, 30), percent: 100 } })
  })

  it('hitting 100% before the reset warns, names the time, and heads the screen', () => {
    const cards = cardsOf([sample(at(13), 46), sample(at(13, 30), 58), sample(at(14), 70)])
    const card = cards[0]!
    expect(card.warn).toBe(true)
    expect(card.hitAt).toBe(at(15, 15))
    expect(card.status).toBe('⚠ at this rate: 100% at 15:15')
    expect(card.projection!.to).toEqual({ at: at(15, 15), percent: 100 })
    expect(quotaHeadline(cards)).toBe('Test-a1 hits 100% around 15:15, 15m before its reset.')
  })

  it('one sample in the last hour: not enough data and no projection', () => {
    const card = only([sample(at(10), 20), sample(at(14), 64)])
    expect(card.status).toBe('Not enough data yet')
    expect(card.projection).toBeNull()
    expect(card.hitAt).toBeNull()
    expect(card.warn).toBe(false)
  })

  it('two samples 5 minutes apart: not enough data', () => {
    const card = only([sample(at(13, 55), 60), sample(at(14), 64)])
    expect(card.status).toBe('Not enough data yet')
    expect(card.projection).toBeNull()
  })

  it('falling percent: only the last 60 minutes count', () => {
    const card = only([sample(at(10, 30), 0), sample(at(13, 10), 64), sample(at(14), 60)])
    expect(card.status).toBe('at this rate: ~60% at reset')
    expect(card.projection!.to).toEqual({ at: at(15, 30), percent: 60 })
    expect(card.points).toHaveLength(3)
  })

  it('no reset time: a per-hour figure, no reset line, never in the headline', () => {
    const cards = cardsOf([sample(at(13, 30), 10, { resetsAt: null }), sample(at(14), 16, { resetsAt: null })])
    const card = cards[0]!
    expect(card.resetsAt).toBeNull()
    expect(card.status).toBe('at this rate: +12% per hour')
    expect(card.projection!.to).toEqual({ at: at(15), percent: 28 })
    expect(card.end).toBe(at(15))
    expect(quotaHeadline(cards)).toBe('No account is on track to hit its limit before reset.')
  })

  it('no reset time and 100% within the hour: the time of the hit, still out of the headline', () => {
    const cards = cardsOf([sample(at(13, 30), 70, { resetsAt: null }), sample(at(14), 90, { resetsAt: null })])
    expect(cards[0]!.status).toBe('⚠ at this rate: 100% at 14:15')
    expect(cards[0]!.projection!.to).toEqual({ at: at(14, 15), percent: 100 })
    expect(quotaHeadline(cards)).toBe('No account is on track to hit its limit before reset.')
  })

  it('no reset time and a falling line: +0% per hour', () => {
    const card = only([sample(at(13, 30), 30, { resetsAt: null }), sample(at(14), 20, { resetsAt: null })])
    expect(card.status).toBe('at this rate: +0% per hour')
  })

  it('the headline has one line per warning account with a reset', () => {
    const two = toQuota({
      accounts: ACCOUNTS,
      model: modelOf(),
      samples: { a1: [sample(at(13), 46), sample(at(14), 70)], a2: [sample(at(13), 50), sample(at(14), 80)] },
      now: at(14)
    })
    expect(quotaHeadline(two).split('\n')).toEqual(['Test-a1 hits 100% around 15:15, 15m before its reset.', 'Test-a2 · Max hits 100% around 14:40, 50m before its reset.'])
  })
})

describe('toQuota shape (slice 172)', () => {
  it('a five_hour window with a reset starts 5 hours before it; a model window starts at its first sample', () => {
    const five = only([sample(at(13), 40), sample(at(14), 64)])
    expect(five.start).toBe(at(10, 30))
    expect(five.end).toBe(at(15, 30))
    const model = only([sample(at(13), 40, { key: 'model:Fable', label: 'Fable' }), sample(at(14), 64, { key: 'model:Fable', label: 'Fable' })])
    expect(model.start).toBe(at(13))
    expect(model.end).toBe(at(15, 30))
  })

  it('the start is never later than the first sample', () => {
    const card = only([sample(at(9), 5), sample(at(14), 64)])
    expect(card.start).toBe(at(9))
  })

  it('percent, window labels and the second window come from the newest sample', () => {
    const card = only([sample(at(13), 40, { second: 20 }), sample(at(14), 70, { second: 22 })])
    expect(card.percent).toBe(70)
    expect(card.windowLabel).toBe('5h')
    expect(card.second).toEqual({ label: '7d', percent: 22 })
    expect(card.points).toEqual([
      { at: at(13), percent: 40 },
      { at: at(14), percent: 70 }
    ])
    expect(only([sample(at(14), 5)]).second).toBeNull()
  })

  it('the sessions of the account: tokens descending, unknown last, at most 8, working flag', () => {
    const card = cardsOf([sample(at(14), 5)], at(14), [neuron('s1', 'a1', 5000), neuron('s2', 'a1', null), neuron('s3', 'a1', 412_000, { look: 'working' }), neuron('other', 'a2', 9_999_999)])[0]!
    expect(card.sessions.map((s) => [s.id, s.tokens, s.working])).toEqual([
      ['s3', 412_000, true],
      ['s1', 5000, false],
      ['s2', null, false]
    ])
    const nine = cardsOf([sample(at(14), 5)], at(14), Array.from({ length: 9 }, (_, i) => neuron(`n${i}`, 'a1', 1000 * (i + 1))))[0]!
    expect(nine.sessions).toHaveLength(8)
    expect(nine.sessions[0]!.id).toBe('n8')
  })

  it('equal tokens sort by title A to Z', () => {
    const card = cardsOf([sample(at(14), 5)], at(14), [neuron('b', 'a1', 1000, { title: 'Test-b' }), neuron('a', 'a1', 1000, { title: 'Test-a' })])[0]!
    expect(card.sessions.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('accounts: only live accounts with a sample, in account order; the title is the lobe line1', () => {
    const accounts = [...ACCOUNTS, acc('a3', '2026-01-03T00:00:00.000Z', '2026-02-01T00:00:00.000Z'), acc('a0', '2026-01-04T00:00:00.000Z')]
    const cards = toQuota({
      accounts,
      model: modelOf(),
      samples: { a2: [sample(at(14), 10)], a1: [sample(at(14), 20)], a3: [sample(at(14), 30)], a0: [] },
      now: at(14)
    })
    expect(cards.map((c) => c.accountId)).toEqual(['a1', 'a2'])
    expect(cards.map((c) => c.title)).toEqual(['Test-a1', 'Test-a2 · Max'])
  })

  it('an account without a lobe is titled by its label', () => {
    const cards = toQuota({ accounts: ACCOUNTS, model: { ...modelOf(), accounts: [] }, samples: { a1: [sample(at(14), 20)] }, now: at(14) })
    expect(cards[0]!.title).toBe('Test-a1')
  })

  it('no sample at all: no cards, and the headline says nothing is on track', () => {
    expect(toQuota({ accounts: ACCOUNTS, model: modelOf(), samples: {}, now: at(14) })).toEqual([])
    expect(quotaHeadline([])).toBe('No account is on track to hit its limit before reset.')
  })
})

import { describe, expect, it } from 'vitest'
import type { Account, AccountUsage, BrainSnapshot, SessionSummary } from '../src/shared/contracts'
import { limitLabel } from '../src/shared/usageLimit'
import { DONE_FADE_MS, doneFade, needsYouCount, toBrainModel, tokensLabel, type BrainInput } from '../src/renderer/src/brain/model'
import { createDoneTracker } from '../src/renderer/src/brain/doneTracker'
import { summary } from './overviewHelpers'

const T0 = Date.parse('2026-11-24T12:00:00.000Z')
const account = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({
  id,
  label: `Test-${id}`,
  configDir: `/scratch/${id}`,
  lastAccountEmail: null,
  lastAuthState: 'logged_in',
  lastAuthCheckedAt: null,
  createdAt,
  deletedAt: null,
  ...over
})
const A1 = account('a1', '2026-01-01T00:00:00.000Z')
const EMPTY: BrainSnapshot = { links: [], pending: {}, lastOutput: {} }
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', startedAt: `2026-11-24T10:00:0${id.length}.000Z`, ...over })
const input = (over: Partial<BrainInput> = {}): BrainInput => ({ summaries: [], accounts: [A1], authByAccount: {}, usage: {}, snapshot: EMPTY, doneSeenAt: {}, now: T0, ...over })
const ids = (m: ReturnType<typeof toBrainModel>): string[] => m.neurons.map((n) => n.id)
const usage = (accountId: string, windows: Array<[string, number]>): AccountUsage => ({
  accountId,
  fetchedAt: '2026-11-24T11:59:00.000Z',
  sessionIds: [],
  windows: windows.map(([label, percent], i) => ({ key: i === 0 ? 'five_hour' : 'seven_day', label, percent, resetsAt: null }))
})

describe('which sessions are neurons (B6.1, P5, P6, P14)', () => {
  it('a done session not seen changing and an imported one are left out; a working one is shown', () => {
    const m = toBrainModel(input({ summaries: [sess('s1', { status: 'done' }), sess('s2', { status: 'working' }), sess('s3', { status: 'working', origin: 'import' }), sess('s4', { status: 'working', origin: 'external' })] }))
    expect(ids(m)).toEqual(['s2'])
  })
  it('a session seen turning Done at t0 is shown at t0 + 599 s and gone at t0 + 600 s', () => {
    const list = [sess('s1', { status: 'done' })]
    const at = (offset: number) => toBrainModel(input({ summaries: list, doneSeenAt: { s1: T0 }, now: T0 + offset }))
    expect(ids(at(599_000))).toEqual(['s1'])
    expect(at(599_000).neurons[0]).toMatchObject({ look: 'done', doneAt: T0 })
    expect(ids(at(DONE_FADE_MS))).toEqual([])
    expect(DONE_FADE_MS).toBe(600_000)
  })
  it('the fade runs from 0.62 to 0', () => {
    expect(doneFade(T0, T0)).toBeCloseTo(0.62, 5)
    expect(doneFade(T0, T0 + 300_000)).toBeCloseTo(0.31, 5)
    expect(doneFade(T0, T0 + 600_000)).toBe(0)
    expect(doneFade(T0, T0 + 900_000)).toBe(0)
  })
})

describe('what draws as what (B6.4)', () => {
  const one = (over: Partial<SessionSummary>, snapshot: BrainSnapshot = EMPTY) => toBrainModel(input({ summaries: [sess('s1', over)], snapshot })).neurons[0]!
  it('idle with usageLimit looks waiting, counts for Needs me and says Out of usage', () => {
    const limit = { at: '2026-11-24T11:00:00.000Z', resetsAt: null, rateLimitType: 'five_hour', overageDisabledReason: null }
    const n = one({ status: 'idle', usageLimit: limit })
    expect(n).toMatchObject({ look: 'waiting', needsMe: true, kind: 'Out of usage', text: limitLabel(limit), stateWords: 'out of usage' })
    expect(n.aria).toBe('Test-s1, Claude, out of usage, Test-a1')
  })
  it('hotfix 105: an idle session with running tasks pulses as working, keeps idle in its words and needs nobody', () => {
    const n = one({ status: 'idle', runningTasks: 2 })
    expect(n).toMatchObject({ look: 'working', needsMe: false, tasks: 2, stateWords: 'idle · 2 tasks running' })
    expect(n.aria).toBe('Test-s1, Claude, idle · 2 tasks running, Test-a1')
  })
  it('hotfix 105: a working or waiting session counts its tasks too; one task is singular', () => {
    expect(one({ status: 'working', runningTasks: 1 })).toMatchObject({ look: 'working', tasks: 1, stateWords: 'working · 1 task running' })
    expect(one({ status: 'waiting', waitingKind: 'question', runningTasks: 3 })).toMatchObject({ look: 'waiting', needsMe: true, tasks: 3, stateWords: 'waiting for you · 3 tasks running' })
  })
  it('hotfix 105: no running tasks, zero, negative or a Done session give tasks 0 and the plain words', () => {
    expect(one({ status: 'idle' })).toMatchObject({ look: 'idle', tasks: 0, stateWords: 'idle' })
    expect(one({ status: 'idle', runningTasks: 0 })).toMatchObject({ look: 'idle', tasks: 0 })
    expect(one({ status: 'idle', runningTasks: -1 })).toMatchObject({ look: 'idle', tasks: 0 })
    const m = toBrainModel(input({ summaries: [sess('s1', { status: 'done', runningTasks: 2 })], doneSeenAt: { s1: T0 - 1000 } }))
    expect(m.neurons[0]).toMatchObject({ look: 'done', tasks: 0, stateWords: 'done' })
  })
  it('error counts; interrupted does not; idle does not', () => {
    expect(one({ status: 'error' })).toMatchObject({ look: 'error', needsMe: true })
    expect(one({ status: 'interrupted' })).toMatchObject({ look: 'interrupted', needsMe: false })
    expect(one({ status: 'idle', unread: true })).toMatchObject({ look: 'idle', needsMe: false, unread: true })
    expect(one({ status: 'working' })).toMatchObject({ look: 'working', needsMe: false })
  })
  it('waiting takes kind and text from the snapshot, else the last output, else No output yet', () => {
    const pending = { s1: { requestId: 'r1', kind: 'permission' as const, text: 'Bash: git push' } }
    expect(one({ status: 'waiting', waitingKind: 'permission' }, { ...EMPTY, pending })).toMatchObject({ look: 'waiting', needsMe: true, kind: 'Pending permission', text: 'Bash: git push', requestId: 'r1', stateWords: 'waiting for you' })
    const q = { s1: { requestId: 'r2', kind: 'question' as const, text: 'A or B?' } }
    expect(one({ status: 'waiting', waitingKind: 'question' }, { ...EMPTY, pending: q })).toMatchObject({ kind: 'Question', text: 'A or B?' })
    expect(one({ status: 'working' }, { ...EMPTY, lastOutput: { s1: 'Edited a file' } })).toMatchObject({ kind: 'Last output', text: 'Edited a file', requestId: null })
    expect(one({ status: 'working' })).toMatchObject({ kind: 'Last output', text: 'No output yet' })
  })
  it('the runtime comes from the account provider', () => {
    const accounts = [account('a1', '2026-01-01T00:00:00.000Z', { provider: 'codex' }), account('a2', '2026-01-02T00:00:00.000Z', { provider: 'copilot' })]
    const m = toBrainModel(input({ accounts, summaries: [sess('s1'), sess('s2', { accountId: 'a2' })] }))
    expect(m.neurons.map((n) => n.runtime)).toEqual(['codex', 'copilot'])
    expect(m.neurons[0]!.aria).toBe('Test-s1, Codex, idle, Test-a1')
  })
  it('a child points at its parent only when the parent is shown', () => {
    const m = toBrainModel(input({ summaries: [sess('s1'), sess('s2', { parentSessionId: 's1' }), sess('s3', { parentSessionId: 'gone' })] }))
    expect(m.neurons.map((n) => n.parentId)).toEqual([null, 's1', null])
  })
})

describe('links (B6.6)', () => {
  it('a grant is a link when both ends are shown, dotted across accounts', () => {
    const accounts = [A1, account('a2', '2026-01-02T00:00:00.000Z')]
    const snapshot: BrainSnapshot = { links: [{ readerId: 's1', targetId: 's2' }, { readerId: 's1', targetId: 's3' }, { readerId: 's1', targetId: 'zz' }], pending: {}, lastOutput: {} }
    const m = toBrainModel(input({ accounts, snapshot, summaries: [sess('s1'), sess('s2'), sess('s3', { accountId: 'a2' })] }))
    expect(m.links).toEqual([
      { readerId: 's1', targetId: 's2', cross: false },
      { readerId: 's1', targetId: 's3', cross: true }
    ])
  })
})

describe('lobes (B6.7)', () => {
  it('three accounts created in order get the colour slots 0, 1, 2, whatever the list order', () => {
    const accounts = [account('c', '2026-03-01T00:00:00.000Z'), account('a', '2026-01-01T00:00:00.000Z'), account('b', '2026-02-01T00:00:00.000Z')]
    const m = toBrainModel(input({ accounts, summaries: [sess('s1', { accountId: 'a' }), sess('s2', { accountId: 'b' }), sess('s3', { accountId: 'c' })] }))
    expect(m.accounts.map((a) => [a.id, a.hue])).toEqual([['a', 0], ['b', 1], ['c', 2]])
  })
  it('the colour slot wraps after eight accounts', () => {
    const accounts = Array.from({ length: 9 }, (_, i) => account(`x${i}`, `2026-01-0${i + 1}T00:00:00.000Z`))
    const m = toBrainModel(input({ accounts, summaries: [sess('s1', { accountId: 'x8' })] }))
    expect(m.accounts[0]!.hue).toBe(0)
  })
  it('an account without usage figures has intensity 0, no arcs and line 2 usage unknown; no neuron, no lobe', () => {
    const accounts = [A1, account('a2', '2026-01-02T00:00:00.000Z')]
    const m = toBrainModel(input({ accounts, summaries: [sess('s1')] }))
    expect(m.accounts).toHaveLength(1)
    expect(m.accounts[0]).toMatchObject({ id: 'a1', line1: 'Test-a1', line2: 'usage unknown', intensity: 0, arcs: [] })
    expect(toBrainModel(input({ summaries: [sess('s1')], usage: { a1: { ...usage('a1', []), windows: [] } } })).accounts[0]).toMatchObject({ intensity: 0, arcs: [] })
  })
  it('figures give both arcs, the higher percent as intensity, the plan after the label', () => {
    const m = toBrainModel(input({
      summaries: [sess('s1')],
      usage: { a1: usage('a1', [['5h', 72], ['7d', 41]]) },
      authByAccount: { a1: { state: 'logged_in', email: null, organization: null, subscriptionType: 'max', checkedAt: '2026-11-24T11:00:00.000Z', accountChanged: false, warnings: [] } }
    }))
    expect(m.accounts[0]).toMatchObject({ line1: 'Test-a1 · Max', line2: '5h 72%  ·  7d 41%', intensity: 0.72, arcs: [0.72, 0.41] })
  })
  it('one window gives one arc; percent over 100 clamps', () => {
    const m = toBrainModel(input({ summaries: [sess('s1')], usage: { a1: usage('a1', [['5h', 130]]) } }))
    expect(m.accounts[0]).toMatchObject({ intensity: 1, arcs: [1], line2: '5h 130%' })
  })
})

describe('size (B6.3)', () => {
  it('null tokens get the minimum radius, the largest tokens the maximum, relative to the largest', () => {
    const m = toBrainModel(input({ summaries: [sess('s1', { tokens: null }), sess('s2', { tokens: 4000 }), sess('s3', { tokens: 1000 })] }))
    const [none, big, quarter] = m.neurons
    expect(none!.r).toBe(9)
    expect(big!.r).toBe(26)
    expect(quarter!.r).toBeCloseTo(9 + 17 * 0.5, 5)
    expect(m.big).toBe(false)
  })
  it('all tokens null: every neuron has the minimum radius', () => {
    const m = toBrainModel(input({ summaries: [sess('s1'), sess('s2', { tokens: 0 })] }))
    expect(m.neurons.map((n) => n.r)).toEqual([9, 9])
  })
  it('more than 12 neurons use the dense sizes', () => {
    const list = Array.from({ length: 13 }, (_, i) => sess(`s${i}`, { tokens: i === 0 ? 100 : 1, startedAt: `2026-11-24T10:00:${String(i).padStart(2, '0')}.000Z` }))
    const m = toBrainModel(input({ summaries: list }))
    expect(m.big).toBe(true)
    expect(m.neurons[0]!.r).toBe(15.5)
  })
})

describe('texts (B7)', () => {
  it('tokensLabel rounds to whole thousands, < 1k below 1,000, not reported without a count', () => {
    expect(tokensLabel(18_400)).toBe('18k tokens')
    expect(tokensLabel(999)).toBe('<1k tokens')
    expect(tokensLabel(0)).toBe('<1k tokens')
    expect(tokensLabel(1_000)).toBe('1k tokens')
    expect(tokensLabel(null)).toBe('tokens: not reported')
    expect(tokensLabel(undefined)).toBe('tokens: not reported')
  })
  it('needsYouCount counts waiting, error and out of usage sessions of Claunes, not done ones', () => {
    const limit = { at: 'x', resetsAt: null, rateLimitType: null, overageDisabledReason: null }
    expect(needsYouCount([sess('s1', { status: 'waiting' }), sess('s2', { status: 'error' }), sess('s3', { status: 'idle', usageLimit: limit }), sess('s4', { status: 'working' }), sess('s5', { status: 'interrupted' }), sess('s6', { status: 'waiting', origin: 'external' }), sess('s7', { status: 'done', usageLimit: limit })])).toBe(3)
  })
  it('the model counts them too', () => {
    expect(toBrainModel(input({ summaries: [sess('s1', { status: 'waiting' }), sess('s2')] })).needsCount).toBe(1)
  })
})

describe('the done tracker (P14)', () => {
  it('records a session that turns Done while it runs, not one that was Done at the start', () => {
    let now = T0
    const t = createDoneTracker(() => now)
    t.seed([sess('s1', { status: 'done' }), sess('s2', { status: 'working' })])
    now = T0 + 5_000
    t.observe(sess('s2', { status: 'done' }))
    t.observe(sess('s1', { status: 'done' }))
    t.observe(sess('s3', { status: 'done' }))
    expect(t.seen()).toEqual({ s2: T0 + 5_000 })
  })
  it('a session reopened from Done is forgotten', () => {
    const t = createDoneTracker(() => T0)
    t.seed([sess('s2', { status: 'working' })])
    t.observe(sess('s2', { status: 'done' }))
    t.observe(sess('s2', { status: 'working' }))
    expect(t.seen()).toEqual({})
  })
})

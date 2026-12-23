import { describe, expect, it } from 'vitest'
import type { Operator } from '../src/shared/contracts'
import { OPERATOR_DONE_LIMIT, buildNewOperator, foldedKey, operatorEntries, operatorProfiles, openConversationCount, parseFolded, preselectedProfileId, problemWithName, serializeFolded } from '../src/renderer/src/operators/model'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 210b (B5.2, B6): the pure rules of the Operators section and its dialog.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const acc = makeAccount({ id: 'a1', label: 'Test-Acc' })
const prof = makeProfile({ id: 'p1', name: 'Test-Op', icon: 'T', color: '#112233', accountId: 'a1' })
const inTank = (id: string, over = {}) => summary({ id, projectPath: '/h/tank', startedAt: '2026-12-23T10:00:00.000Z', ...over })
const entries = (operators: Operator[], summaries = [] as ReturnType<typeof summary>[], profiles = [prof], accounts = [acc], auth = {}) => operatorEntries(operators, summaries, profiles, accounts, auth)

describe('operatorEntries (B5.2)', () => {
  it('orders by name ignoring case, then id', () => {
    const list = [op({ id: 'b', name: 'zed', homePath: '/h/b' }), op({ id: 'c', name: 'Alpha', homePath: '/h/c' }), op({ id: 'a', name: 'alpha', homePath: '/h/a' })]
    expect(entries(list).map((e) => e.operator.id)).toEqual(['a', 'c', 'b'])
  })

  it('a removed operator gives no entry', () => {
    expect(entries([op({ removedAt: '2026-12-23T09:00:00.000Z' })])).toEqual([])
  })

  it('live excludes Done sessions, scheduled runs and children of scheduled runs', () => {
    const run = inTank('run', { scheduleId: 'sch1', status: 'idle' })
    const kid = inTank('kid', { parentSessionId: 'run', status: 'idle' })
    const done = inTank('done', { status: 'done', endedAt: '2026-12-23T11:00:00.000Z' })
    const normal = inTank('normal', { status: 'idle' })
    const other = summary({ id: 'x', projectPath: '/h/other' })
    const [entry] = entries([op()], [run, kid, done, normal, other])
    expect(entry!.live.map((s) => s.id)).toEqual(['normal'])
    expect(entry!.done.map((s) => s.id)).toEqual(['done'])
    expect(entry!.doneCount).toBe(1)
  })

  it('a worktree session of the folder belongs to the operator', () => {
    const [entry] = entries([op()], [summary({ id: 'w', projectPath: '/h/tank/.claude/worktrees/w1' })])
    expect(entry!.live.map((s) => s.id)).toEqual(['w'])
  })

  it('a session of another origin is not live but listed as done history', () => {
    const [entry] = entries([op()], [inTank('imp', { origin: 'import' })])
    expect(entry!.live).toEqual([])
    expect(entry!.done.map((s) => s.id)).toEqual(['imp'])
  })

  it('live is newest activity first', () => {
    const a = inTank('a', { startedAt: '2026-12-23T08:00:00.000Z' })
    const b = inTank('b', { startedAt: '2026-12-23T09:00:00.000Z' })
    expect(entries([op()], [a, b])[0]!.live.map((s) => s.id)).toEqual(['b', 'a'])
  })

  it('done is cut to 50 with doneCount 51', () => {
    const many = Array.from({ length: 51 }, (_, i) => inTank(`d${i}`, { status: 'done', startedAt: `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z` }))
    const [entry] = entries([op()], many)
    expect(OPERATOR_DONE_LIMIT).toBe(50)
    expect(entry!.done).toHaveLength(50)
    expect(entry!.doneCount).toBe(51)
    expect(entry!.done[0]!.id).toBe('d50')
  })

  it('waiting counts the waiting live conversations; unread is true with one unread', () => {
    const list = [inTank('w1', { status: 'waiting' }), inTank('w2', { status: 'waiting' }), inTank('u', { status: 'idle', unread: true }), inTank('q', { status: 'idle' })]
    const [entry] = entries([op()], list)
    expect(entry!.waiting).toBe(2)
    expect(entry!.unread).toBe(true)
    expect(entries([op()], [inTank('q')])[0]!.unread).toBe(false)
    expect(entries([op()], [])[0]!.waiting).toBe(0)
  })

  it('warning: Profile deleted, Account needs login, else null', () => {
    expect(entries([op()], [], [])[0]!.warning).toBe('Profile deleted')
    expect(entries([op()], [], [{ ...prof, deletedAt: '2026-12-01T00:00:00.000Z' }])[0]!.warning).toBe('Profile deleted')
    expect(entries([op()], [], [prof], [acc], { a1: { state: 'needs_login' } })[0]!.warning).toBe('Account needs login')
    expect(entries([op()], [], [prof], [{ ...acc, lastAuthState: 'needs_login' }])[0]!.warning).toBe('Account needs login')
    expect(entries([op()])[0]!.warning).toBeNull()
  })

  it('icon and colour fall back to the profile, then null', () => {
    expect(entries([op()])[0]).toMatchObject({ icon: 'T', color: '#112233' })
    expect(entries([op({ icon: '🛡', color: '#abcdef' })])[0]).toMatchObject({ icon: '🛡', color: '#abcdef' })
    expect(entries([op()], [], [])[0]).toMatchObject({ icon: null, color: null })
  })
})

describe('the dialog rules (B6)', () => {
  it('operatorProfiles lists profiles on a live account of any provider, not deleted ones, nor ones without a live account (slice 214b)', () => {
    const profiles = [
      makeProfile({ id: 'c', name: 'Claude', accountId: 'a1' }),
      makeProfile({ id: 'l', name: 'Local', accountId: 'a2' }),
      makeProfile({ id: 'x', name: 'Codex', accountId: 'a3' }),
      makeProfile({ id: 'g', name: 'Copilot', accountId: 'a4' }),
      makeProfile({ id: 'd', name: 'Gone', accountId: 'a1', deletedAt: '2026-12-01T00:00:00.000Z' }),
      makeProfile({ id: 'n', name: 'NoAccount', accountId: null }),
      makeProfile({ id: 'k', name: 'DeadAccount', accountId: 'a5' })
    ]
    const accounts = [makeAccount({ id: 'a1' }), makeAccount({ id: 'a2', provider: 'local' }), makeAccount({ id: 'a3', provider: 'codex' }), makeAccount({ id: 'a4', provider: 'copilot' }), makeAccount({ id: 'a5', deletedAt: '2026-12-01T00:00:00.000Z' })]
    expect(operatorProfiles(profiles, accounts).map((p) => p.id)).toEqual(['c', 'x', 'g', 'l'])
  })

  it('operatorProfiles sorts by name', () => {
    const accounts = [makeAccount({ id: 'a1' })]
    const profiles = [makeProfile({ id: 'b', name: 'beta', accountId: 'a1' }), makeProfile({ id: 'a', name: 'Alpha', accountId: 'a1' })]
    expect(operatorProfiles(profiles, accounts).map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('the preselected profile is the default one when listed, else the first, else empty', () => {
    const a = makeProfile({ id: 'a', name: 'A' })
    const b = makeProfile({ id: 'b', name: 'B', isDefault: true })
    expect(preselectedProfileId([a, b])).toBe('b')
    expect(preselectedProfileId([a])).toBe('a')
    expect(preselectedProfileId([])).toBe('')
  })

  it('problemWithName counts code points like main: 40 emoji pass, 41 do not; empty is refused', () => {
    expect(problemWithName('')).toBe('Give it a name.')
    expect(problemWithName('   ')).toBe('Give it a name.')
    expect(problemWithName('😀'.repeat(40))).toBeNull()
    expect(problemWithName('😀'.repeat(41))).toBe('Names can be 40 characters at most.')
    expect(problemWithName('Tank')).toBeNull()
  })

  const values = { name: ' Tank ', profileId: 'p1', icon: '', color: null as string | null, instructions: '', useExisting: false, folder: '' }
  it('buildNewOperator sends icon null for no icon and leaves existingFolder out when the box is off', () => {
    const request = buildNewOperator(values)
    expect(request).toEqual({ name: 'Tank', profileId: 'p1', icon: null, color: null, instructions: '' })
    expect('existingFolder' in request).toBe(false)
    expect(buildNewOperator({ ...values, folder: '/some/where' })).not.toHaveProperty('existingFolder')
  })

  it('buildNewOperator sends the trimmed folder only when the box is on', () => {
    expect(buildNewOperator({ ...values, useExisting: true, folder: ' /some/where ' })).toMatchObject({ existingFolder: '/some/where' })
    expect(buildNewOperator({ ...values, useExisting: true, folder: '' })).not.toHaveProperty('existingFolder')
  })

  it('buildNewOperator keeps a chosen icon and colour and the instructions as typed', () => {
    expect(buildNewOperator({ ...values, icon: '🛡', color: '#abcdef', instructions: '  Dutch.\n' })).toMatchObject({ icon: '🛡', color: '#abcdef', instructions: '  Dutch.\n' })
  })
})

describe('openConversationCount (B7.4)', () => {
  it('counts the Dozer sessions of the folder that are not Done, as main does', () => {
    const list = [inTank('a'), inTank('b', { status: 'working' }), inTank('c', { status: 'done' }), inTank('d', { origin: 'import' }), summary({ id: 'e', projectPath: '/h/other' })]
    expect(openConversationCount(op(), list)).toBe(2)
  })
})

describe('the fold of an operator row (B5.4)', () => {
  it('round trips a sorted JSON array under its own key', () => {
    expect(foldedKey).toBe('dozer.sidebar.operatorsFolded')
    expect(serializeFolded(new Set(['b', 'a']))).toBe('["a","b"]')
    expect(parseFolded('["b","a"]')).toEqual(new Set(['a', 'b']))
  })

  it('bad JSON, null and a non-array are an empty set; non-strings are dropped', () => {
    expect(parseFolded(null).size).toBe(0)
    expect(parseFolded('{').size).toBe(0)
    expect(parseFolded('{"a":1}').size).toBe(0)
    expect(parseFolded('["a",3]')).toEqual(new Set(['a']))
  })
})

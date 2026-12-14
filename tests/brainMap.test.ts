import { describe, expect, it } from 'vitest'
import type { Account, SessionSummary, Space } from '../src/shared/contracts'
import { squarify, type Rect } from '../src/renderer/src/brain/lenses/map/squarify'
import { textColours, toMap } from '../src/renderer/src/brain/lenses/map/map'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const CHAT = '/scratch/chat-cwd'
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
const ACCOUNTS = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
const sess = (id: string, projectPath: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath, status: 'idle', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const space = (path: string, over: Partial<Space> = {}): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over })
const mapOf = (summaries: SessionSummary[], spaces: Space[] = []) => {
  const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending: {}, lastOutput: {} }, doneSeenAt: {}, now: NOW })
  return toMap({ model, summaries, spaces, chatFolder: CHAT })
}

const area = (r: Rect): number => r.w * r.h
const overlap = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

describe('squarify (slice 173)', () => {
  it('values 6, 6, 4, 3, 2, 2, 1 in a 6 x 4 rect: proportional areas, inside, no overlap', () => {
    const values = [6, 6, 4, 3, 2, 2, 1]
    const rect: Rect = { x: 0, y: 0, w: 6, h: 4 }
    const out = squarify(values.map((value, i) => ({ value, item: i })), rect)
    expect(out).toHaveLength(7)
    out.forEach((o, i) => expect(Math.abs(area(o.rect) - values[i]!)).toBeLessThan(1e-9))
    expect(out.map((o) => o.item)).toEqual([0, 1, 2, 3, 4, 5, 6])
    for (const { rect: r } of out) {
      expect(r.x).toBeGreaterThanOrEqual(-1e-9)
      expect(r.y).toBeGreaterThanOrEqual(-1e-9)
      expect(r.x + r.w).toBeLessThanOrEqual(6 + 1e-9)
      expect(r.y + r.h).toBeLessThanOrEqual(4 + 1e-9)
    }
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlap(out[i]!.rect, out[j]!.rect)).toBeLessThan(1e-9)
  })
  it('sorts by value descending, ties keep input order', () => {
    const out = squarify([{ value: 1, item: 'a' }, { value: 3, item: 'b' }, { value: 1, item: 'c' }], { x: 0, y: 0, w: 10, h: 10 })
    expect(out.map((o) => o.item)).toEqual(['b', 'a', 'c'])
  })
  it('an empty list is [], an item with value 0 is skipped', () => {
    expect(squarify([], { x: 0, y: 0, w: 10, h: 10 })).toEqual([])
    const out = squarify([{ value: 0, item: 'z' }, { value: 5, item: 'a' }], { x: 0, y: 0, w: 10, h: 10 })
    expect(out.map((o) => o.item)).toEqual(['a'])
    expect(area(out[0]!.rect)).toBeCloseTo(100, 9)
  })
})

describe('toMap (slice 173)', () => {
  it('value: tokens null and tokens 0 are 1000, tokens 412000 is 412000', () => {
    const out = mapOf([sess('s1', '/r/a', { tokens: null }), sess('s2', '/r/a', { tokens: 0 }), sess('s3', '/r/a', { tokens: 412_000 })], [space('/r/a')])
    const sessions = out[0]!.groups[0]!.sessions
    expect(sessions.find((s) => s.id === 's1')!.value).toBe(1000)
    expect(sessions.find((s) => s.id === 's2')!.value).toBe(1000)
    expect(sessions.find((s) => s.id === 's3')!.value).toBe(412_000)
    expect(out[0]!.value).toBe(414_000)
    expect(out[0]!.groups[0]!.value).toBe(414_000)
  })
  it('keeps the model.accounts order even when the second account has more tokens', () => {
    const summaries = [sess('s1', '/r/a', { tokens: 10_000 }), sess('s2', '/r/a', { tokens: 900_000, accountId: 'a2' })]
    const out = mapOf(summaries, [space('/r/a')])
    const model = toBrainModel({ summaries, accounts: ACCOUNTS, authByAccount: {}, usage: {}, snapshot: { links: [], pending: {}, lastOutput: {} }, doneSeenAt: {}, now: NOW })
    expect(out.map((a) => a.id)).toEqual(model.accounts.map((a) => a.id))
    expect(out.map((a) => a.id)).toEqual(['a1', 'a2'])
    expect(out[0]!.title).toBe(model.accounts[0]!.line1)
  })
  it('groups of an account: the space, then other, then chats', () => {
    const summaries = [sess('s1', CHAT), sess('s2', '/r/x'), sess('s3', '/r/a'), sess('s4', '/r/a')]
    const out = mapOf(summaries, [space('/r/a')])
    expect(out[0]!.groups.map((g) => g.id)).toEqual(['space:/r/a', 'other', 'chats'])
    expect(out[0]!.groups.map((g) => g.label)).toEqual(['a', 'Other spaces', 'Chats'])
    expect(out[0]!.groups[0]!.sessions.map((s) => s.id).sort()).toEqual(['s3', 's4'])
  })
  it('ten spaces in one account: eight groups, then Other spaces with the other two', () => {
    const spaces = Array.from({ length: 10 }, (_, i) => space(`/r/s${i}`))
    const out = mapOf(spaces.map((s, i) => sess(`s${i}`, s.path)), spaces)
    expect(out[0]!.groups).toHaveLength(9)
    expect(out[0]!.groups[8]!.id).toBe('other')
    expect(out[0]!.groups[8]!.sessions).toHaveLength(2)
  })
  it('no sessions: no accounts', () => {
    expect(mapOf([])).toEqual([])
  })
})

describe('textColours (slice 173)', () => {
  it('a dark fill gets white text, a light fill gets the dark ink', () => {
    expect(textColours('#35A37B')).toEqual({ title: '#FFFFFF', sub: 'rgba(255,255,255,0.8)' })
    expect(textColours('#C9CED8')).toEqual({ title: '#14171C', sub: 'rgba(20,23,28,0.75)' })
  })
})

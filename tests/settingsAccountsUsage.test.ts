import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AccountUsage, AccountUsageStatus } from '../src/shared/contracts'
import { mergeStatusAnswer, mergeStatusEvent, newFetchIds, refreshAllState, rowTitleSuffix, rowUsageBody } from '../src/renderer/src/usage/rowUsageRules'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const NOW = Date.parse('2026-11-25T15:00:00Z')
const usage: AccountUsage = { accountId: 'A', fetchedAt: '2026-11-25T14:32:00Z', sessionIds: [], windows: [{ key: 'five_hour', label: '5h', percent: 42, resetsAt: '2026-11-25T18:00:00Z' }] }
const figures = (over: Partial<{ refreshing: boolean; lastRefreshFailed: boolean }> = {}): AccountUsageStatus => ({ kind: 'figures', usage, refreshing: false, lastRefreshFailed: false, ...over })

describe('rowUsageBody (slice 108 B2)', () => {
  it('1. null and off give none, the rest map to themselves', () => {
    expect(rowUsageBody(null)).toBe('none')
    expect(rowUsageBody({ kind: 'off' })).toBe('none')
    expect(rowUsageBody({ kind: 'loading' })).toBe('loading')
    expect(rowUsageBody({ kind: 'unavailable' })).toBe('unavailable')
    expect(rowUsageBody({ kind: 'failed' })).toBe('failed')
    expect(rowUsageBody(figures())).toBe('figures')
  })
})

describe('rowTitleSuffix (slice 108 B3)', () => {
  it('2. figures gives Updated HH:MM', () => {
    expect(rowTitleSuffix(figures(), NOW, 'en-GB', 'UTC')).toBe('Updated 14:32')
  })
  it('3. a failed refresh adds a line', () => {
    expect(rowTitleSuffix(figures({ lastRefreshFailed: true }), NOW, 'en-GB', 'UTC')).toBe('Updated 14:32\nRefresh failed.')
  })
  it('4. any other status gives undefined', () => {
    expect(rowTitleSuffix({ kind: 'loading' }, NOW)).toBeUndefined()
    expect(rowTitleSuffix(null, NOW)).toBeUndefined()
  })
})

describe('refreshAllState (slice 108 B5)', () => {
  it('5. empty', () => {
    expect(refreshAllState([])).toEqual({ visible: false, busy: false, targets: [] })
  })
  it('6. a signed-out account and a meter-off account hide the icon', () => {
    const out = refreshAllState([
      { accountId: 'A', authState: 'needs_login', status: { kind: 'loading' } },
      { accountId: 'B', authState: 'logged_in', status: { kind: 'off' } }
    ])
    expect(out).toEqual({ visible: false, busy: false, targets: [] })
  })
  it('7. two logged-in accounts: visible, not busy, both targets', () => {
    const out = refreshAllState([
      { accountId: 'A', authState: 'logged_in', status: figures() },
      { accountId: 'B', authState: 'logged_in', status: { kind: 'failed' } }
    ])
    expect(out).toEqual({ visible: true, busy: false, targets: ['A', 'B'] })
  })
  it('8. loading or refreshing is busy', () => {
    expect(
      refreshAllState([
        { accountId: 'A', authState: 'logged_in', status: figures() },
        { accountId: 'B', authState: 'logged_in', status: { kind: 'loading' } }
      ]).busy
    ).toBe(true)
    expect(
      refreshAllState([
        { accountId: 'A', authState: 'logged_in', status: figures({ refreshing: true }) },
        { accountId: 'B', authState: 'logged_in', status: { kind: 'failed' } }
      ]).busy
    ).toBe(true)
  })
  it('9. a logged-in account with no status yet is no target and not busy', () => {
    expect(refreshAllState([{ accountId: 'A', authState: 'logged_in', status: null }])).toEqual({ visible: false, busy: false, targets: [] })
  })
})

describe('Accounts card source (slice 108 B1, B4, B5)', () => {
  const cards = src('shell/SettingsAccountsCards.tsx')
  const accounts = cards.slice(cards.indexOf('export function AccountsCard'))
  it('15. the Accounts card uses the row block, the hook, open and refresh; the Profiles card none of it', () => {
    expect(cards).toContain('<AccountRowUsage')
    expect(cards).toContain('useUsageStatuses(')
    expect(cards).toMatch(/api\.usage\.fetch\([^)]*'open'/)
    expect(cards).toMatch(/api\.usage\.fetch\([^)]*'refresh'/)
    expect(cards).toContain('Refresh usage')
    const profiles = cards.slice(cards.indexOf('export function ProfilesCard'), cards.indexOf('export function AccountsCard'))
    expect(profiles).not.toContain('AccountRowUsage')
    expect(profiles).not.toContain('useUsageStatuses')
  })
  it('16. the block sits between the row text and the badge; the refresh icon before + Add account', () => {
    const text = accounts.indexOf('className="row-text"')
    const block = accounts.indexOf('<AccountRowUsage')
    const badge = accounts.indexOf('<AuthBadge')
    expect(text).toBeGreaterThan(-1)
    expect(block).toBeGreaterThan(text)
    expect(badge).toBeGreaterThan(block)
    const icon = accounts.indexOf('<UiIcon name="refresh"')
    expect(icon).toBeGreaterThan(-1)
    expect(icon).toBeLessThan(accounts.indexOf('+ Add account'))
  })
})

describe('status merging (slice 108 B4)', () => {
  it('17. an event sets the id; an unknown id returns the same object', () => {
    expect(mergeStatusEvent({ A: null }, { accountId: 'A', status: { kind: 'loading' } }, ['A'])).toEqual({ A: { kind: 'loading' } })
    const held = { A: null }
    expect(mergeStatusEvent(held, { accountId: 'Z', status: { kind: 'loading' } }, ['A'])).toBe(held)
  })
  it('18. an answer after an event is ignored', () => {
    const held = { A: { kind: 'failed' } as AccountUsageStatus }
    expect(mergeStatusAnswer(held, 'A', { kind: 'loading' }, new Set(['A']))).toBe(held)
    expect(mergeStatusAnswer(held, 'A', { kind: 'loading' }, new Set())).toEqual({ A: { kind: 'loading' } })
  })
  it('19. only newly wanted ids are fetched', () => {
    expect(newFetchIds(new Set(['A']), ['A', 'B'])).toEqual(['B'])
    expect(newFetchIds(new Set(['A', 'B']), ['B'])).toEqual([])
  })
})

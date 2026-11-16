import { describe, expect, it } from 'vitest'
import { accountDeleteBlockers, accountMeta, accountOfSummary, accountOfProfile, loginAccountsOf, profileRowLabel, sessionSearchFields, validateAccountLabel } from '../src/renderer/src/accounts/labels'
import type { AccountStatus } from '../src/shared/contracts'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({ state: 'logged_in', email: 'a@example.com', organization: null, subscriptionType: 'max', checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...over })
const acc = makeAccount({ id: 'a1', label: 'Test-Acc' })
const prof = makeProfile({ id: 'p1', name: 'Test-Prof', accountId: 'a1' })

describe('profileRowLabel: "Profile · account label · plan" (decision 62)', () => {
  it('joins the three with a middle dot', () => {
    expect(profileRowLabel(prof, acc, status())).toBe('Test-Prof · Test-Acc · Max')
  })
  it('leaves the plan out when it is not known (no live status, or not logged in)', () => {
    expect(profileRowLabel(prof, acc, null)).toBe('Test-Prof · Test-Acc')
    expect(profileRowLabel(prof, acc, status({ state: 'needs_login', subscriptionType: null }))).toBe('Test-Prof · Test-Acc')
  })
  it('puts Codex after the account label for a Codex account only (decision 645)', () => {
    const codex = makeAccount({ id: 'c1', label: 'Test-Codex', provider: 'codex' })
    expect(profileRowLabel(makeProfile({ name: 'Name' }), codex, status({ subscriptionType: 'go' }))).toBe('Name · Test-Codex · Codex · Go')
    expect(profileRowLabel(makeProfile({ name: 'Name' }), codex, null)).toBe('Name · Test-Codex · Codex')
    const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', provider: 'copilot' })
    expect(profileRowLabel(makeProfile({ name: 'Name' }), copilot, null)).toBe('Name · Test-Copilot · Copilot')
    expect(profileRowLabel(makeProfile({ name: 'Name' }), makeAccount({ label: 'Test-Claude', provider: 'claude' }), status({ subscriptionType: 'go' }))).toBe('Name · Test-Claude · Go')
  })
  it('says so when the profile has no live account', () => {
    expect(profileRowLabel(makeProfile({ name: 'Test-Loose', accountId: null }), undefined, null)).toBe('Test-Loose · no account')
  })
})

describe('accountMeta (sidebar second line)', () => {
  it('shows the email and the plan, from the live status first', () => {
    expect(accountMeta(acc, status())).toBe('a@example.com · Max')
    expect(accountMeta(makeAccount({ lastAccountEmail: 'old@example.com', lastAuthState: 'logged_in' }), null)).toBe('old@example.com')
  })
  it('is empty when nothing is reported', () => {
    expect(accountMeta(acc, null)).toBe('')
    expect(accountMeta(acc, status({ email: null, subscriptionType: null }))).toBe('')
  })
})

describe('accountOfProfile and loginAccountsOf', () => {
  it('finds the live account of a profile only', () => {
    expect(accountOfProfile(prof, [acc])?.id).toBe('a1')
    expect(accountOfProfile(prof, [makeAccount({ id: 'a1', deletedAt: 'x' })])).toBeUndefined()
    expect(accountOfProfile(makeProfile({ accountId: null }), [acc])).toBeUndefined()
  })
  it('Needs me lists accounts whose login is dead, from the live status or else the stored state (decision 18)', () => {
    const stale = makeAccount({ id: 's', lastAuthState: 'needs_login' })
    const fine = makeAccount({ id: 'f', lastAuthState: 'logged_in' })
    expect(loginAccountsOf([stale, fine], {}).map((a) => a.id)).toEqual(['s'])
    expect(loginAccountsOf([stale, fine], { s: status(), f: status({ state: 'needs_login' }) }).map((a) => a.id)).toEqual(['f'])
    expect(loginAccountsOf([makeAccount({ id: 'd', lastAuthState: 'needs_login', deletedAt: 'x' })], {})).toEqual([])
  })
})

describe('accountDeleteBlockers (the refusal reasons, before main refuses)', () => {
  it('names the attached profiles', () => {
    const reasons = accountDeleteBlockers(acc, [prof, makeProfile({ id: 'p2', name: 'Test-Two', accountId: 'a1' }), makeProfile({ id: 'p3', name: 'Other', accountId: 'zz' })], [])
    expect(reasons).toHaveLength(1)
    expect(reasons[0]).toMatch(/"Test-Prof", "Test-Two" use this account/)
    expect(reasons[0]).toMatch(/Attach them to another account or delete them first/)
  })
  it('uses the singular for one profile', () => {
    expect(accountDeleteBlockers(acc, [prof], [])[0]).toMatch(/"Test-Prof" uses this account\. Attach it to another account or delete it first/)
  })
  it('counts sessions that work or wait on the account, by the summary account or else the profile account', () => {
    const reasons = accountDeleteBlockers(acc, [], [
      summary({ id: '1', accountId: 'a1', status: 'working' }),
      summary({ id: '2', accountId: 'a1', status: 'waiting' }),
      summary({ id: '3', accountId: 'a1', status: 'idle' }),
      summary({ id: '4', accountId: 'other', status: 'working' })
    ])
    expect(reasons).toEqual(['2 sessions of this account are running. Stop them first.'])
    expect(accountDeleteBlockers(acc, [prof], [summary({ id: '5', profileId: 'p1', status: 'working' })])[1]).toMatch(/1 session of this account is running/)
  })
  it('is empty when nothing blocks the delete', () => {
    expect(accountDeleteBlockers(acc, [], [])).toEqual([])
  })
})

describe('sessionSearchFields (Cmd+K)', () => {
  it('searches the title, project, profile and account label', () => {
    expect(sessionSearchFields(summary({ title: 'Fix it', projectPath: '/w/alpha' }), prof, acc)).toEqual(['Fix it', 'alpha', 'Test-Prof', 'Test-Acc'])
    expect(sessionSearchFields(summary({ title: 'Fix it', projectPath: '/w/alpha' }), undefined, undefined)).toEqual(['Fix it', 'alpha', '', ''])
  })
})

describe('validateAccountLabel', () => {
  const list = [makeAccount({ id: 'a1', label: 'Test-One' }), makeAccount({ id: 'a2', label: 'Test-Gone', deletedAt: 'x' })]
  it('needs 1 to 40 characters, trimmed', () => {
    expect(validateAccountLabel('  ', list, null)).toMatch(/1 to 40/)
    expect(validateAccountLabel('x'.repeat(41), list, null)).toMatch(/1 to 40/)
    expect(validateAccountLabel('x'.repeat(40), list, null)).toBeNull()
  })
  it('is unique among live accounts, ignoring case, but not against itself when renaming', () => {
    expect(validateAccountLabel('test-one', list, null)).toMatch(/already exists/)
    expect(validateAccountLabel('Test-One', list, 'a1')).toBeNull()
    expect(validateAccountLabel('Test-Gone', list, null)).toBeNull()
  })
})

describe('accountOfSummary (session header)', () => {
  const other = makeAccount({ id: 'a2', label: 'Test-Other' })
  it('prefers the account the session recorded, even if its profile moved on', () => {
    expect(accountOfSummary(summary({ accountId: 'a2', profileId: 'p1' }), [prof], [acc, other])?.label).toBe('Test-Other')
  })
  it('falls back to the account of the profile, and is undefined when neither is live', () => {
    expect(accountOfSummary(summary({ profileId: 'p1' }), [prof], [acc, other])?.label).toBe('Test-Acc')
    expect(accountOfSummary(summary({ accountId: 'gone', profileId: 'nobody' }), [prof], [acc])).toBeUndefined()
  })
})

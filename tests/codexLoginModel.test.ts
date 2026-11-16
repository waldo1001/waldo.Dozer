import { describe, expect, it } from 'vitest'
import { codexConfirmLine, codexLoginOutcome } from '../src/renderer/src/accounts/codexLogin'
import type { AccountStatus } from '../src/shared/contracts'

const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({ state: 'logged_in', email: 'test-codex@example.com', organization: null, subscriptionType: 'go', checkedAt: '2026-11-13T10:00:00.000Z', accountChanged: false, warnings: [], ...over })

describe('codexLoginOutcome (B10.2)', () => {
  it('a cancelled login goes back to the intro with the note', () => {
    expect(codexLoginOutcome({ ...status({ state: 'unknown' }), cancelled: true })).toEqual({ phase: 'intro', message: 'Login cancelled.' })
  })

  it('a logged in result goes to confirm', () => {
    expect(codexLoginOutcome(status())).toEqual({ phase: 'confirm', message: null })
  })

  it('an error shows its first warning as it is, or the default text', () => {
    expect(codexLoginOutcome(status({ state: 'error', warnings: ['Another Codex login is running (Test-A). Finish or cancel it first.', 'x'] }))).toEqual({
      phase: 'failed',
      message: 'Another Codex login is running (Test-A). Finish or cancel it first.'
    })
    expect(codexLoginOutcome(status({ state: 'error', warnings: [] }))).toEqual({ phase: 'failed', message: 'The login did not finish.' })
    expect(codexLoginOutcome(status({ state: 'needs_login' }))).toEqual({ phase: 'failed', message: 'The login did not finish.' })
  })
})

describe('codexConfirmLine (B10 confirm)', () => {
  it('email and "workspace · plan"', () => {
    expect(codexConfirmLine(status({ organization: 'W' }))).toEqual({ email: 'test-codex@example.com', detail: 'W · Go' })
  })

  it('no email reports so, and a plan alone is the detail', () => {
    expect(codexConfirmLine(status({ email: null }))).toEqual({ email: 'Email not reported', detail: 'Go' })
  })

  it('the detail is empty when neither workspace nor plan exists', () => {
    expect(codexConfirmLine(status({ subscriptionType: null }))).toEqual({ email: 'test-codex@example.com', detail: '' })
  })
})

import { describe, expect, it } from 'vitest'
import { copilotConfirmLine, copilotLoginOutcome, deviceCodeOf } from '../src/renderer/src/accounts/copilotLogin'
import type { AccountStatus } from '../src/shared/contracts'

const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({ state: 'logged_in', email: 'waldo', organization: null, subscriptionType: null, checkedAt: '2026-11-15T10:00:00.000Z', accountChanged: false, warnings: [], ...over })

describe('copilotLoginOutcome (slice 70b, B10.2)', () => {
  it('a cancelled login goes back to the intro with the note', () => {
    expect(copilotLoginOutcome({ ...status({ state: 'unknown' }), cancelled: true })).toEqual({ phase: 'intro', message: 'Login cancelled.' })
  })

  it('a logged in result goes to confirm', () => {
    expect(copilotLoginOutcome(status())).toEqual({ phase: 'confirm', message: null })
  })

  it('an error shows its first warning as it is, or the default text', () => {
    expect(copilotLoginOutcome(status({ state: 'error', warnings: ['Another Copilot login is running (Test-A). Finish or cancel it first.', 'x'] }))).toEqual({
      phase: 'failed',
      message: 'Another Copilot login is running (Test-A). Finish or cancel it first.'
    })
    expect(copilotLoginOutcome(status({ state: 'error', warnings: [] }))).toEqual({ phase: 'failed', message: 'The login did not finish.' })
    expect(copilotLoginOutcome(status({ state: 'needs_login' }))).toEqual({ phase: 'failed', message: 'The login did not finish.' })
  })
})

describe('deviceCodeOf (slice 70b, B10.1)', () => {
  it('takes the code after "Device code: " up to the line end', () => {
    expect(deviceCodeOf('Device code: ABCD-1234\nhttps://github.com/login/device\n')).toBe('ABCD-1234')
  })

  it('takes the last one when two arrived', () => {
    expect(deviceCodeOf('Device code: AAAA-1111\nhttps://github.com/login/device\nDevice code: BBBB-2222\nhttps://github.com/login/device\n')).toBe('BBBB-2222')
  })

  it('is null for a malformed code and for no code', () => {
    expect(deviceCodeOf('Device code: abc\n')).toBeNull()
    expect(deviceCodeOf('Device code: ABCD-12345\n')).toBeNull()
    expect(deviceCodeOf('https://github.com/login/oauth/authorize?fake=1\n')).toBeNull()
    expect(deviceCodeOf('')).toBeNull()
  })
})

describe('copilotConfirmLine (slice 70b, B10 confirm)', () => {
  it('the GitHub login with an @ and the host', () => {
    expect(copilotConfirmLine(status())).toEqual({ login: '@waldo', detail: 'github.com' })
  })

  it('says so when no login was reported', () => {
    expect(copilotConfirmLine(status({ email: null }))).toEqual({ login: 'Login not reported', detail: 'github.com' })
  })
})

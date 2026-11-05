import { describe, expect, it } from 'vitest'
import { bannerText, handoverButtonState, preselectTarget, sizeLine, successorOf, usageReason } from '../src/renderer/src/handover/model'
import type { HandoverTarget, UsageLimit } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

const ENABLED = 'Copy this conversation to another account and continue there'

describe('handoverButtonState (B18)', () => {
  it('is disabled while the session is working or waiting', () => {
    expect(handoverButtonState(summary({ status: 'working', started: true }))).toEqual({ enabled: false, title: 'Stop the session first' })
    expect(handoverButtonState(summary({ status: 'waiting', started: true }))).toEqual({ enabled: false, title: 'Stop the session first' })
  })

  it('is disabled for a session that never ran (started === false)', () => {
    expect(handoverButtonState(summary({ status: 'idle', started: false }))).toEqual({ enabled: false, title: 'Send a first message first' })
  })

  it('is enabled for a session that ran and is not working, also before any rejection (P2)', () => {
    expect(handoverButtonState(summary({ status: 'idle' }))).toEqual({ enabled: true, title: ENABLED })
    expect(handoverButtonState(summary({ status: 'error', started: true }))).toEqual({ enabled: true, title: ENABLED })
    expect(handoverButtonState(summary({ status: 'done' }))).toEqual({ enabled: true, title: ENABLED })
  })

  it('"working" outranks "never ran" in the title', () => {
    expect(handoverButtonState(summary({ status: 'working', started: false })).title).toBe('Stop the session first')
  })
})

describe('successorOf (B19)', () => {
  it('picks the newest continuation by startedAt', () => {
    const older = summary({ id: 'c1', continuedFromId: 's1', startedAt: '2026-11-05T11:00:00.000Z' })
    const newer = summary({ id: 'c2', continuedFromId: 's1', startedAt: '2026-11-05T12:00:00.000Z' })
    const other = summary({ id: 'c3', continuedFromId: 'x', startedAt: '2026-11-05T13:00:00.000Z' })
    expect(successorOf([older, newer, other, summary({ id: 's1' })], 's1')?.id).toBe('c2')
    expect(successorOf([newer, older], 's1')?.id).toBe('c2')
  })

  it('is undefined when nothing continues the session', () => {
    expect(successorOf([summary({ id: 's1' }), summary({ id: 's2', continuedFromId: null })], 's1')).toBeUndefined()
  })
})

describe('preselectTarget (P3)', () => {
  const targets: HandoverTarget[] = [
    { profileId: 'p-a', accountId: 'a' },
    { profileId: 'p-b', accountId: 'b' }
  ]

  it('takes the space pin when it is a target', () => {
    expect(preselectTarget(targets, 'p-b')).toBe('p-b')
  })

  it('takes the first target when the pin is not one or there is no pin', () => {
    expect(preselectTarget(targets, 'p-zzz')).toBe('p-a')
    expect(preselectTarget(targets, null)).toBe('p-a')
  })

  it('is null for an empty list', () => {
    expect(preselectTarget([], 'p-a')).toBeNull()
  })
})

describe('texts (B17, B20, B21; 22a review finding 5)', () => {
  const now = new Date(2026, 10, 5, 9, 0)
  const limit: UsageLimit = { at: '2026-11-05T08:00:00.000Z', resetsAt: new Date(2026, 10, 5, 14, 5).toISOString(), rateLimitType: 'five_hour', overageDisabledReason: null }
  const noReset: UsageLimit = { ...limit, resetsAt: null }

  it('banner text with and without a reset time', () => {
    expect(bannerText(limit, 'Test-A', now)).toBe('Out of usage on Test-A: 5-hour limit, resets at 14:05.')
    expect(bannerText(noReset, 'Test-A', now)).toBe('Out of usage on Test-A: 5-hour limit.')
  })

  it('Needs me reason with and without a reset time', () => {
    expect(usageReason(limit, now)).toBe('out of usage · resets at 14:05')
    expect(usageReason(noReset, now)).toBe('out of usage')
  })

  it('the dialog labels the size as size on disk, so it does not contradict the unzipped size in the notice', () => {
    expect(sizeLine(4404019, 'account')).toBe('The conversation (4.2 MB on disk) is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.')
    expect(sizeLine(null, 'account')).toBe('The conversation is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.')
    expect(sizeLine(2048, 'archive')).toContain('(2.0 KB on disk)')
  })
})

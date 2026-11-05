import { describe, expect, it } from 'vitest'
import { formatBytes, formatReset, limitLabel, usageLimitFrom, usageNoticeText } from '../src/shared/usageLimit'

describe('usageLimitFrom (B5)', () => {
  it('turns resetsAt (unix seconds) into an ISO date and stamps the time it was seen', () => {
    const now = new Date('2026-11-05T09:00:00.000Z')
    const limit = usageLimitFrom({ resetsAt: 1762333500, rateLimitType: 'five_hour' }, now)
    expect(limit.resetsAt).toBe(new Date(1762333500000).toISOString())
    expect(limit).toEqual({ at: now.toISOString(), resetsAt: new Date(1762333500000).toISOString(), rateLimitType: 'five_hour', overageDisabledReason: null })
  })

  it('keeps nulls for what the event did not carry', () => {
    expect(usageLimitFrom({}, new Date('2026-11-05T09:00:00.000Z'))).toMatchObject({ resetsAt: null, rateLimitType: null, overageDisabledReason: null })
  })
})

describe('limitLabel (B5)', () => {
  it('names each rate limit type', () => {
    const label = (rateLimitType: string | null) => limitLabel({ rateLimitType, overageDisabledReason: null })
    expect(label('five_hour')).toBe('5-hour limit')
    expect(label('seven_day')).toBe('weekly limit')
    expect(label('seven_day_overage_included')).toBe('weekly limit')
    expect(label('seven_day_opus')).toBe('weekly Opus limit')
    expect(label('seven_day_sonnet')).toBe('weekly Sonnet limit')
    expect(label('overage')).toBe('extra usage limit')
    expect(label('something_new')).toBe('usage limit')
    expect(label(null)).toBe('usage limit')
  })

  it('says when there are no extra usage credits left', () => {
    expect(limitLabel({ rateLimitType: 'five_hour', overageDisabledReason: 'out_of_credits' })).toBe('5-hour limit (no extra usage credits left)')
    expect(limitLabel({ rateLimitType: null, overageDisabledReason: 'out_of_credits' })).toBe('usage limit (no extra usage credits left)')
  })
})

describe('formatReset (B5)', () => {
  const now = new Date(2026, 10, 5, 9, 0)
  it('says "at HH:MM" on the same local day', () => {
    expect(formatReset(new Date(2026, 10, 5, 14, 5).toISOString(), now)).toBe('at 14:05')
  })
  // The spec's example says "Fri 7 Nov", but 7 Nov 2026 is a Saturday (5 Nov 2026 is a Thursday).
  it('adds the weekday and date on another day, zero-padded 24 h', () => {
    expect(formatReset(new Date(2026, 10, 7, 9, 5).toISOString(), now)).toBe('on Sat 7 Nov at 09:05')
  })
})

describe('usageNoticeText (B3)', () => {
  const now = new Date(2026, 10, 5, 9, 0)
  it('with a reset time', () => {
    const limit = usageLimitFrom({ resetsAt: new Date(2026, 10, 5, 14, 5).getTime() / 1000, rateLimitType: 'five_hour' }, now)
    expect(usageNoticeText(limit, now)).toBe('Out of usage: 5-hour limit, resets at 14:05. Continue on another account from the session header, or send again after the reset.')
  })
  it('without a reset time', () => {
    const limit = usageLimitFrom({ rateLimitType: 'seven_day' }, now)
    expect(usageNoticeText(limit, now)).toBe('Out of usage: weekly limit. Continue on another account from the session header, or send again later.')
  })
})

describe('formatBytes (B22)', () => {
  it('B, KB and MB with one decimal', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(4404019)).toBe('4.2 MB')
  })
})

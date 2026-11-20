import { describe, expect, it } from 'vitest'
import { formatSlot } from '../src/main/schedules/format'

describe('formatSlot', () => {
  it('pads the time, not the day', () => {
    expect(formatSlot(new Date(2026, 10, 8, 9, 5))).toBe('8 Nov 2026 09:05')
  })
  it('uses a 24-hour clock', () => {
    expect(formatSlot(new Date(2026, 10, 18, 10, 7))).toBe('18 Nov 2026 10:07')
    expect(formatSlot(new Date(2027, 0, 1, 0, 0))).toBe('1 Jan 2027 00:00')
    expect(formatSlot(new Date(2026, 11, 31, 23, 59))).toBe('31 Dec 2026 23:59')
  })
})

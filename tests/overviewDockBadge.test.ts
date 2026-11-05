import { describe, expect, it } from 'vitest'
import { dockBadgeText, waitingCount } from '../src/main/overview/dockBadge'
import { summary } from './overviewHelpers'

describe('dock badge (decision 24)', () => {
  it('counts waiting sessions only, not unread finished ones', () => {
    const list = [
      summary({ id: 'a', status: 'waiting' }),
      summary({ id: 'b', status: 'waiting' }),
      summary({ id: 'c', status: 'idle', unread: true }),
      summary({ id: 'd', status: 'working' }),
      summary({ id: 'e', status: 'waiting', origin: 'external' })
    ]
    expect(waitingCount(list)).toBe(2)
    expect(dockBadgeText(list)).toBe('2')
  })
  it('is empty when nothing waits', () => {
    expect(dockBadgeText([summary({ status: 'idle', unread: true })])).toBe('')
    expect(dockBadgeText([])).toBe('')
  })
})

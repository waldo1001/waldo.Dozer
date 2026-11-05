import { describe, expect, it } from 'vitest'
import { formatBytes, formatCost, formatDuration } from '../src/renderer/src/chat/format'

describe('chat formatting', () => {
  it('formats durations', () => {
    expect(formatDuration(400)).toBe('0.4s')
    expect(formatDuration(12_400)).toBe('12s')
    expect(formatDuration(125_000)).toBe('2m 05s')
  })

  it('formats costs and hides zero', () => {
    expect(formatCost(0)).toBe('')
    expect(formatCost(0.004)).toBe('<$0.01')
    expect(formatCost(0.042)).toBe('$0.04')
  })

  it('formats byte sizes', () => {
    expect(formatBytes(812)).toBe('812 B')
    expect(formatBytes(3482)).toBe('3.4 KB')
    expect(formatBytes(1_258_291)).toBe('1.2 MB')
  })
})

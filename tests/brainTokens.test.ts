import { describe, expect, it } from 'vitest'
import { claudeTokens, codexTokens, copilotCallTokens, TokenCounter } from '../src/main/brain/tokens'

// Slice 97a, B1.1: tokens of a session are input plus output; cache is not counted (P10).
describe('claudeTokens', () => {
  it('sums input and output over every model, cache excluded', () => {
    expect(claudeTokens({ a: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 900, cacheCreationInputTokens: 50 }, b: { inputTokens: 1, outputTokens: 2 } })).toBe(18)
  })
  it('is null without usage', () => {
    expect(claudeTokens(undefined)).toBeNull()
    expect(claudeTokens({})).toBeNull()
    expect(claudeTokens('x')).toBeNull()
  })
  it('counts a missing or non-finite field as 0', () => {
    expect(claudeTokens({ a: { inputTokens: 7, outputTokens: Number.NaN } })).toBe(7)
  })
})

describe('codexTokens', () => {
  it('is input minus cached plus output of the total', () => {
    expect(codexTokens({ tokenUsage: { total: { inputTokens: 14233, cachedInputTokens: 11264, outputTokens: 5, reasoningOutputTokens: 0 } } })).toBe(2974)
  })
  it('counts a missing cachedInputTokens as 0 and is null when a figure is missing', () => {
    expect(codexTokens({ tokenUsage: { total: { inputTokens: 10, outputTokens: 5 } } })).toBe(15)
    expect(codexTokens({ tokenUsage: { total: { inputTokens: 10 } } })).toBeNull()
    expect(codexTokens({ tokenUsage: {} })).toBeNull()
    expect(codexTokens(undefined)).toBeNull()
  })
})

describe('copilotCallTokens', () => {
  it('is input plus output of one call', () => {
    expect(copilotCallTokens({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 5000 })).toBe(120)
  })
  it('is null when a figure is missing', () => {
    expect(copilotCallTokens({ inputTokens: 100 })).toBeNull()
    expect(copilotCallTokens(null)).toBeNull()
  })
})

describe('TokenCounter', () => {
  it('returns the delta of a cumulative figure; a lower one is a reset', () => {
    const c = new TokenCounter()
    expect([c.cumulative(100), c.cumulative(150), c.cumulative(40)]).toEqual([100, 50, 40])
  })
  it('a zeroed report (a crash or startup error result) counts nothing and keeps the last figure', () => {
    const c = new TokenCounter()
    expect([c.cumulative(1000), c.cumulative(0), c.cumulative(1050)]).toEqual([1000, 0, 50])
  })
  it('add returns the delta unchanged', () => {
    expect(new TokenCounter().add(30)).toBe(30)
  })
  it('starts from an initial figure: the first report counts only what is above it', () => {
    const c = new TokenCounter(1000)
    expect([c.cumulative(1050), c.cumulative(1100)]).toEqual([50, 50])
  })
})

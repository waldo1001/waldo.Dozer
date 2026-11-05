import { describe, expect, it } from 'vitest'
import { attributionFor } from '../src/main/archive/copy/attribution'

describe('attributionFor', () => {
  const installed = '2026-11-05T10:00:00.000Z'
  it('mixed when the source predates the Claunes install (decision 30)', () =>
    expect(attributionFor('p1', '2026-11-01T00:00:00.000Z', installed)).toBe('mixed'))
  it('exact when the source was written after the install', () =>
    expect(attributionFor('p1', '2026-11-06T00:00:00.000Z', installed)).toBe('exact'))
  it('exact at the install instant', () => expect(attributionFor('p1', installed, installed)).toBe('exact'))
  it('mixed for an unparseable time: never claim exactness without evidence', () =>
    expect(attributionFor('p1', 'garbage', installed)).toBe('mixed'))

  it('exact for any age in an account config dir (decision 62), whatever the install time', () => {
    const accounts = new Set(['acc-1'])
    expect(attributionFor('acc-1', '2026-11-01T00:00:00.000Z', installed, accounts)).toBe('exact')
    expect(attributionFor('acc-1', 'garbage', installed, accounts)).toBe('exact')
    // a root that is not an account keeps the time rule
    expect(attributionFor('fixture', '2026-11-01T00:00:00.000Z', installed, accounts)).toBe('mixed')
  })

  it('~/.claude (claude-home) is always mixed: it is shared by the terminal claude and Claude Desktop', () => {
    expect(attributionFor('claude-home', '2026-11-06T00:00:00.000Z', installed)).toBe('mixed')
    expect(attributionFor('claude-home', '2026-11-06T00:00:00.000Z', installed, new Set(['claude-home']))).toBe('mixed')
  })
})

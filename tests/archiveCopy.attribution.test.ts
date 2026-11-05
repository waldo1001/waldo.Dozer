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
})

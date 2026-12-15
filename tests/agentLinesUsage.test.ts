import { describe, expect, it } from 'vitest'
import type { QuotaCard } from '../src/renderer/src/brain/lenses/quota/quota'
import { clock } from '../src/renderer/src/brain/lenses/format'
import { usageAhead } from '../src/renderer/src/brain/lenses/lines/usageAhead'

// Slice 179 B6: the track ahead, one case per row of the table. Minutes count from now.
const NOW = new Date(2026, 11, 15, 12, 0).getTime()
const min = (m: number): number => NOW + m * 60_000
const card = (over: Partial<QuotaCard> = {}): QuotaCard => ({
  accountId: 'a1',
  title: 'Test-a1',
  percent: 40,
  windowLabel: '5h',
  second: null,
  points: [],
  start: NOW - 3_600_000,
  end: min(120),
  resetsAt: min(120),
  projection: { from: { at: NOW, percent: 40 }, to: { at: min(120), percent: 70 } },
  hitAt: null,
  warn: false,
  status: '',
  sessions: [],
  ...over
})

describe('usageAhead', () => {
  it('no card and no arcs: usage unknown, a faint track to the edge', () => {
    const u = usageAhead(undefined, undefined, NOW)
    expect(u).toEqual({ percent: null, trackTo: 180, stopAt: null, resetAt: null, faint: true, above: 'usage unknown', strong: false, below: '' })
  })

  it('100% or more: no track, a buffer stop at now, sleepers to the reset', () => {
    const u = usageAhead(card({ percent: 100, projection: null }), undefined, NOW)
    expect(u.trackTo).toBeNull()
    expect(u.stopAt).toBe(0)
    expect(u.resetAt).toBe(120)
    expect(u.above).toBe('used up')
    expect(u.strong).toBe(false)
    expect(u.below).toBe(`reset ${clock(min(120))}`)
    expect(u.percent).toBe(100)
  })

  it('hitAt before the reset and within 180 minutes: the track ends at hitAt with a buffer stop', () => {
    const u = usageAhead(card({ percent: 80, hitAt: min(50), resetsAt: min(150), warn: true }), undefined, NOW)
    expect(u.trackTo).toBe(50)
    expect(u.stopAt).toBe(50)
    expect(u.resetAt).toBe(150)
    expect(u.above).toBe(`full ${clock(min(50))}`)
    expect(u.strong).toBe(true)
    expect(u.below).toBe(`reset ${clock(min(150))}`)
    expect(u.faint).toBe(false)
  })

  it('hitAt before the reset but later than 180 minutes: the track runs to the edge, no stop', () => {
    const u = usageAhead(card({ hitAt: min(240), resetsAt: min(300) }), undefined, NOW)
    expect(u.trackTo).toBe(180)
    expect(u.stopAt).toBeNull()
    expect(u.above).toBe(`full ${clock(min(240))}`)
    expect(u.strong).toBe(true)
    expect(u.below).toBe(`reset ${clock(min(300))}`)
  })

  it('no projection: Not enough data yet, the track to the reset', () => {
    const u = usageAhead(card({ projection: null }), undefined, NOW)
    expect(u.above).toBe('Not enough data yet')
    expect(u.strong).toBe(false)
    expect(u.trackTo).toBe(120)
    expect(u.stopAt).toBeNull()
    expect(u.below).toBe(`reset ${clock(min(120))}`)
  })

  it('otherwise: enough usage, the track to the reset', () => {
    const u = usageAhead(card(), undefined, NOW)
    expect(u.above).toBe('enough usage')
    expect(u.trackTo).toBe(120)
    expect(u.resetAt).toBe(120)
    expect(u.percent).toBe(40)
  })

  it('a reset 200 minutes ahead gives no ring, a track to the edge, and still says when', () => {
    const u = usageAhead(card({ resetsAt: min(200) }), undefined, NOW)
    expect(u.resetAt).toBeNull()
    expect(u.trackTo).toBe(180)
    expect(u.below).toBe(`reset ${clock(min(200))}`)
  })

  it('no reset: no text below, the track to the edge', () => {
    const u = usageAhead(card({ resetsAt: null }), undefined, NOW)
    expect(u.below).toBe('')
    expect(u.resetAt).toBeNull()
    expect(u.trackTo).toBe(180)
  })

  it('arcs without samples: the first arc is the percent, and there is no projection', () => {
    const u = usageAhead(undefined, 0.4, NOW)
    expect(u.percent).toBe(40)
    expect(u.above).toBe('Not enough data yet')
    expect(u.trackTo).toBe(180)
    expect(u.faint).toBe(false)
    expect(usageAhead(undefined, 1, NOW).above).toBe('used up')
  })
})

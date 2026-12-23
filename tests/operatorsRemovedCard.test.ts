import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), restore: vi.fn() }, on: () => () => undefined } }))

import { RemovedOperatorsCardView, removedOperators } from '../src/renderer/src/operators/RemovedOperatorsCard'

// Slice 210b (B9): the Settings card of removed operators.
const op = (over: Partial<Operator>): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const view = (removed: Operator[], errors: Record<string, string> = {}): string => renderToStaticMarkup(createElement(RemovedOperatorsCardView, { removed, errors, busy: new Set<string>(), onRestore: () => undefined }))

describe('RemovedOperatorsCard (B9)', () => {
  it('no removed operator gives empty markup', () => {
    expect(view([])).toBe('')
    expect(removedOperators([op({})])).toEqual([])
  })

  it('a removed operator shows the heading, its name, the date and Restore', () => {
    const removedAt = '2026-12-22T12:00:00.000Z'
    const out = view([op({ name: 'Tank', removedAt })])
    expect(out).toContain('Removed operators')
    expect(out).toContain('Tank')
    expect(out).toContain(`Removed ${new Date(removedAt).toLocaleDateString()}`)
    expect(out).toContain('Restore')
  })

  it('newest removal first; live operators are left out', () => {
    const list = removedOperators([op({ id: 'a', name: 'Old', removedAt: '2026-12-01T00:00:00.000Z' }), op({ id: 'b', name: 'New', removedAt: '2026-12-20T00:00:00.000Z' }), op({ id: 'c', name: 'Live' })])
    expect(list.map((o) => o.name)).toEqual(['New', 'Old'])
  })

  it('an error shows under its row', () => {
    const out = view([op({ removedAt: '2026-12-22T12:00:00.000Z' })], { o1: 'Another operator is already called Tank.' })
    expect(out).toContain('Another operator is already called Tank.')
    expect(out).toContain('form-error')
  })
})

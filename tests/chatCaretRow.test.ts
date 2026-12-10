import { describe, expect, it } from 'vitest'
import { rowFlags } from '../src/renderer/src/chat/caretRow'

describe('rowFlags', () => {
  it('a single row is first and last', () => {
    expect(rowFlags({ start: 4, caret: 4, end: 4 })).toEqual({ onFirstRow: true, onLastRow: true })
  })
  it('the first of several rows', () => {
    expect(rowFlags({ start: 4, caret: 4, end: 40 })).toEqual({ onFirstRow: true, onLastRow: false })
  })
  it('a middle row is neither', () => {
    expect(rowFlags({ start: 4, caret: 22, end: 40 })).toEqual({ onFirstRow: false, onLastRow: false })
  })
  it('the last of several rows', () => {
    expect(rowFlags({ start: 4, caret: 40, end: 40 })).toEqual({ onFirstRow: false, onLastRow: true })
  })
  it('tolerates a sub-pixel difference', () => {
    expect(rowFlags({ start: 4, caret: 4.5, end: 40 }).onFirstRow).toBe(true)
  })
})

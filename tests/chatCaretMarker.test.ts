import { describe, expect, it } from 'vitest'
import { markerParts } from '../src/renderer/src/chat/caretRow'

const ZW = '​'

describe('markerParts (slice 163)', () => {
  it('C1 marks the character at the caret and keeps the text after it', () => {
    expect(markerParts('abc def', 4)).toEqual({ before: 'abc ', marked: 'd', after: 'ef' })
  })
  it('C2 past the end the marker is a zero-width space', () => {
    expect(markerParts('abc', 3)).toEqual({ before: 'abc', marked: ZW, after: '' })
  })
  it('C3 an empty value gives a zero-width marker', () => {
    expect(markerParts('', 0)).toEqual({ before: '', marked: ZW, after: '' })
  })
  it('C4 a newline at the caret is one character', () => {
    expect(markerParts('a\nb', 1)).toEqual({ before: 'a', marked: '\n', after: 'b' })
  })
  it('C5 an emoji at the caret is marked whole (two UTF-16 units)', () => {
    expect(markerParts('x😀y', 1)).toEqual({ before: 'x', marked: '😀', after: 'y' })
  })
  it('C6 at position 0 the first character is marked', () => {
    expect(markerParts('abc', 0)).toEqual({ before: '', marked: 'a', after: 'bc' })
  })
  it('C7 the three parts always rebuild the value', () => {
    const value = 'word '.repeat(10)
    for (let pos = 0; pos <= value.length; pos++) {
      const { before, marked, after } = markerParts(value, pos)
      if (pos < value.length) expect(before + marked + after).toBe(value)
      else {
        expect(before).toBe(value)
        expect(marked).toBe(ZW)
        expect(after).toBe('')
      }
    }
  })
})

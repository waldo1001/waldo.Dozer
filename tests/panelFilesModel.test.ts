import { describe, expect, it } from 'vitest'
import { displayPath, hiddenCountText, isMarkdownPath, splitHighlightedLines } from '../src/renderer/src/panel/files/filesModel'

describe('displayPath', () => {
  it('shows a path inside the project relative to it', () => {
    expect(displayPath('/p/src/a.ts', '/p', false)).toEqual({ text: 'src/a.ts', outside: false })
  })
  it('shows the absolute path and flags an outside one', () => {
    expect(displayPath('/q/a.ts', '/p', true)).toEqual({ text: '/q/a.ts', outside: true })
  })
  it('does not treat a sibling with the same prefix as inside', () => {
    expect(displayPath('/pp/a.ts', '/p', false)).toEqual({ text: '/pp/a.ts', outside: false })
  })
})

describe('hiddenCountText', () => {
  it('says how many are not shown', () => {
    expect(hiddenCountText(5000, 7200)).toBe('2,200 more not shown')
    expect(hiddenCountText(5000, 5001)).toBe('1 more not shown')
  })
})

describe('isMarkdownPath', () => {
  it('md and markdown, any case', () => {
    expect(isMarkdownPath('/a/README.md')).toBe(true)
    expect(isMarkdownPath('/a/x.MARKDOWN')).toBe(true)
    expect(isMarkdownPath('/a/x.ts')).toBe(false)
  })
})

describe('splitHighlightedLines', () => {
  it('splits on newlines', () => {
    expect(splitHighlightedLines('a\nb\nc')).toEqual(['a', 'b', 'c'])
  })
  it('closes and reopens a span that crosses a line', () => {
    expect(splitHighlightedLines('<span class="hljs-comment">/* a\nb */</span>\nc')).toEqual([
      '<span class="hljs-comment">/* a</span>',
      '<span class="hljs-comment">b */</span>',
      'c'
    ])
  })
  it('keeps nested spans in order across a line', () => {
    expect(splitHighlightedLines('<span class="x"><span class="y">a\nb</span></span>')).toEqual([
      '<span class="x"><span class="y">a</span></span>',
      '<span class="x"><span class="y">b</span></span>'
    ])
  })
  it('a trailing newline gives no extra empty line', () => {
    expect(splitHighlightedLines('a\nb\n')).toEqual(['a', 'b'])
  })
  it('an empty text gives one empty line', () => {
    expect(splitHighlightedLines('')).toEqual([''])
  })
})

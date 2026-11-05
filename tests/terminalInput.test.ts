import { describe, expect, it } from 'vitest'
import { runBytes, validateRunText } from '../src/main/terminal/input'

const BLOCKED = 'This block contains control or invisible characters. Copy it by hand if you trust it.'

describe('runBytes (T12)', () => {
  it('wraps in bracketed paste when the shell asked for it, else types the lines', () => {
    expect(runBytes('a\nb', true)).toBe('\x1b[200~a\rb\x1b[201~\r')
    expect(runBytes('a\nb', false)).toBe('a\rb\r')
  })
})

describe('validateRunText (T13)', () => {
  it('trims trailing whitespace, maps CRLF and accepts tabs', () => {
    expect(validateRunText('ls\r\npwd  \n\n')).toBe('ls\npwd')
    expect(validateRunText('a\tb')).toBe('a\tb')
  })

  it.each(['\x1b[201~', '‮', '​', '\x07', 'a\u0000b', '﻿', '⁦', '\u007f', '\u0085'])('refuses control or invisible characters %j', (text) => {
    expect(() => validateRunText(`echo ${text}`)).toThrow(BLOCKED)
  })

  it('refuses empty, non-string and over-long text with Invalid text', () => {
    for (const bad of ['', '  \n ', 42, null, undefined, 'x'.repeat(100001)]) expect(() => validateRunText(bad)).toThrow('Invalid text')
    expect(validateRunText('x'.repeat(100000))).toHaveLength(100000)
  })
})

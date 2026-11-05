import { describe, expect, it } from 'vitest'
import { commandText, hasBlockedChars, isRunnableLang } from '../src/shared/runnable'

describe('isRunnableLang (T24)', () => {
  it.each(['bash', 'Bash', 'sh', 'zsh', 'shell', 'console'])('%s is runnable', (lang) => {
    expect(isRunnableLang(lang)).toBe(true)
  })
  it('an unlabelled block (null) is runnable', () => {
    expect(isRunnableLang(null)).toBe(true)
  })
  it.each(['ts', 'python', 'powershell', 'text'])('%s is not runnable', (lang) => {
    expect(isRunnableLang(lang)).toBe(false)
  })
})

describe('commandText (T25)', () => {
  it('console keeps only the prompt lines, prefix stripped', () => {
    expect(commandText('console', '$ ls\nfoo\n$ pwd\n')).toBe('ls\npwd')
    expect(commandText('console', '% ls\nfoo\n')).toBe('ls')
  })
  it('console without a prompt prefix is sent unchanged (minus one trailing newline)', () => {
    expect(commandText('console', 'ls\n')).toBe('ls')
  })
  it('other languages are sent as written', () => {
    expect(commandText('bash', '$ ls\n')).toBe('$ ls')
    expect(commandText(null, 'a\nb\n')).toBe('a\nb')
  })
  it('strips exactly one trailing newline', () => {
    expect(commandText('bash', 'a\n\n')).toBe('a\n')
  })
})

describe('hasBlockedChars', () => {
  it('flags control, bidi, zero-width and BOM characters', () => {
    for (const bad of ['\x07', '\x1b[201~', '‮', '​', '⁦', '﻿', '\x7f', '\u0085', '\x00']) {
      expect(hasBlockedChars(`echo ${bad}x`)).toBe(true)
    }
  })
  it('accepts tabs, newlines and ordinary text', () => {
    expect(hasBlockedChars('echo "héllo wörld"\n\tls | wc -l\r\n')).toBe(false)
  })
})

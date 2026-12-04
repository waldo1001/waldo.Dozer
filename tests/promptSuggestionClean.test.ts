import { describe, expect, it } from 'vitest'
import { PROMPT_SUGGESTION_MAX, cleanSuggestion } from '../src/shared/promptSuggestion'

/** Slice 150a, rule 2 (P12): what a prompt suggestion must look like to be kept. */

describe('cleanSuggestion', () => {
  it('C1 trims the text', () => {
    expect(cleanSuggestion('  run the tests \n')).toBe('run the tests')
  })

  it('C2 gives null for empty, blank and non-string values', () => {
    for (const raw of ['', '   ', undefined, 42, null]) expect(cleanSuggestion(raw)).toBeNull()
  })

  it('C3 keeps up to 500 characters after trimming and drops more', () => {
    expect(cleanSuggestion('a'.repeat(500))).toBe('a'.repeat(500))
    expect(cleanSuggestion('a'.repeat(501))).toBeNull()
    expect(cleanSuggestion(' ' + 'a'.repeat(500) + ' ')).toBe('a'.repeat(500))
  })

  it('C4 the limit is 500', () => {
    expect(PROMPT_SUGGESTION_MAX).toBe(500)
  })
})

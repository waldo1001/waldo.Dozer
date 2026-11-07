import { describe, expect, it } from 'vitest'
import { findSessionLinks, parseSessionLink, sessionLinkOf, SESSION_LINK_PREFIX } from '../src/shared/sessionLinks'

const A = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const B = '11111111-2222-4333-8444-555555555555'

describe('parseSessionLink (B1)', () => {
  it('has the one prefix and gives the id of a link it made', () => {
    expect(SESSION_LINK_PREFIX).toBe('claunes://session/')
    expect(sessionLinkOf(A)).toBe(`claunes://session/${A}`)
    expect(parseSessionLink(sessionLinkOf(A))).toBe(A)
  })

  it('is null for anything that is not exactly a link', () => {
    expect(parseSessionLink('claunes://session/x')).toBeNull()
    expect(parseSessionLink(`claunes://session/${A.toUpperCase()}`)).toBeNull()
    expect(parseSessionLink(`see claunes://session/${A}`)).toBeNull()
    expect(parseSessionLink(`claunes://session/${A} `)).toBeNull()
    expect(parseSessionLink(`https://example.com/session/${A}`)).toBeNull()
    expect(parseSessionLink('')).toBeNull()
  })
})

describe('findSessionLinks (B1)', () => {
  it('gives the unique ids in order of appearance', () => {
    const text = `first claunes://session/${A}, then (claunes://session/${B}) and again claunes://session/${A}.`
    expect(findSessionLinks(text)).toEqual([A, B])
  })

  it('finds nothing in text without a link, an uppercase id or a longer id', () => {
    expect(findSessionLinks('no link here')).toEqual([])
    expect(findSessionLinks(`claunes://session/${A.toUpperCase()}`)).toEqual([])
    expect(findSessionLinks(`claunes://session/${A}0`)).toEqual([])
  })

  it('can be called repeatedly (no regular expression state)', () => {
    const text = `claunes://session/${A}`
    expect(findSessionLinks(text)).toEqual([A])
    expect(findSessionLinks(text)).toEqual([A])
  })
})

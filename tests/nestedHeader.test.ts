import { describe, expect, it } from 'vitest'
import { NESTED_MAX_OPEN, NESTED_TITLE_MAX, nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'

const ID = '0a1b2c3d-1111-4222-8333-444455556666'

describe('nested header (slice 62, B1)', () => {
  it('has the limits of the spec', () => {
    expect(NESTED_MAX_OPEN).toBe(5)
    expect(NESTED_TITLE_MAX).toBe(80)
  })

  it('writes the fixed line for both directions', () => {
    expect(nestedHeader({ direction: 'parent', sessionId: ID, title: 'Main task' })).toBe(`[Claunes] From parent session "Main task" claunes://session/${ID}`)
    expect(nestedHeader({ direction: 'child', sessionId: ID, title: 'Fix tests' })).toBe(`[Claunes] From nested session "Fix tests" claunes://session/${ID}`)
  })

  it.each([
    ['parent', 'Main task'],
    ['child', 'Fix tests']
  ] as const)('parseNestedHeader(nestedHeader(from) + body) gives from and body (%s)', (direction, title) => {
    const from = { direction, sessionId: ID, title }
    expect(parseNestedHeader(nestedHeader(from) + '\nrun the tests\nand then more')).toEqual({ from, body: 'run the tests\nand then more' })
  })

  it('a header with no body gives an empty body', () => {
    const from = { direction: 'child' as const, sessionId: ID, title: 'T' }
    expect(parseNestedHeader(nestedHeader(from))).toEqual({ from, body: '' })
    expect(parseNestedHeader(nestedHeader(from) + '\n')).toEqual({ from, body: '' })
  })

  it('a title holding a double quote round-trips', () => {
    const from = { direction: 'parent' as const, sessionId: ID, title: 'Say "hi" to "them"' }
    expect(parseNestedHeader(nestedHeader(from) + '\nbody')).toEqual({ from, body: 'body' })
  })

  it('returns null for a header that is not the first line, an uppercase id, [claunes] and a header with no link', () => {
    const line = nestedHeader({ direction: 'parent', sessionId: ID, title: 'T' })
    expect(parseNestedHeader('hello\n' + line + '\nbody')).toBeNull()
    expect(parseNestedHeader(' ' + line)).toBeNull()
    expect(parseNestedHeader(line.replace(ID, ID.toUpperCase()) + '\nbody')).toBeNull()
    expect(parseNestedHeader(line.replace('[Claunes]', '[claunes]') + '\nbody')).toBeNull()
    expect(parseNestedHeader('[Claunes] From parent session "T"\nbody')).toBeNull()
    expect(parseNestedHeader('[Claunes] From sibling session "T" claunes://session/' + ID)).toBeNull()
    expect(parseNestedHeader('')).toBeNull()
  })
})

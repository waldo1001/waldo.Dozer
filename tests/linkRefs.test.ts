import { describe, expect, it } from 'vitest'
import { nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'
import { decodeComputer, encodeComputer, findSessionLinks, findSessionRefs, fromWire, parseSessionLink, parseSessionRef, sessionLinkOf, sessionRefOf, toWire, SENDER_TOKEN, SESSION_LINK_PREFIXES } from '../src/shared/sessionLinks'

/** Slice 258a (B1): a link with a computer, and how links cross between two computers. */
const A = 'aaaaaaaa-1111-2222-3333-444444444444'
const B = 'bbbbbbbb-1111-2222-3333-444444444444'
const C = 'cccccccc-1111-2222-3333-444444444444'
const linkA = sessionLinkOf(A)
const linkB = sessionLinkOf(B)
const linkC = sessionLinkOf(C)

describe('a computer in a link (B1.2, B1.3)', () => {
  it('encodeComputer encodes spaces and ! ~ * \' ( ) . and decodes back', () => {
    expect(encodeComputer('Mac mini (2)')).toBe('Mac%20mini%20%282%29')
    expect(decodeComputer('Mac%20mini%20%282%29')).toBe('Mac mini (2)')
    expect(encodeComputer("a.b!c~d*e'f@g")).toBe('a%2Eb%21c%7Ed%2Ae%27f%40g')
    expect(decodeComputer(encodeComputer('Mac-mini_é'))).toBe('Mac-mini_é')
    expect(decodeComputer('%C3')).toBeNull()
    expect(decodeComputer(SENDER_TOKEN)).toBeNull()
  })

  it('parseSessionRef reads a plain link and one with a computer; a bad token or the sender token is null', () => {
    expect(parseSessionRef(linkA)).toEqual({ id: A, computer: null })
    expect(parseSessionRef(`${linkA}@Mac%20mini`)).toEqual({ id: A, computer: 'Mac mini' })
    expect(parseSessionRef(`${SESSION_LINK_PREFIXES[1]}${A}@Mini`)).toEqual({ id: A, computer: 'Mini' })
    expect(parseSessionRef(`${linkA}@%00`)).toBeNull()
    expect(parseSessionRef(`${linkA}@%ZZ`)).toBeNull()
    expect(parseSessionRef(`${linkA}@`)).toBeNull()
    expect(parseSessionRef(`see ${linkA}@Mini`)).toBeNull()
    expect(parseSessionLink(`${linkA}@Mini`)).toBeNull()
  })

  it('sessionRefOf appends the encoded computer', () => {
    expect(sessionRefOf({ id: A, computer: null })).toBe(linkA)
    expect(sessionRefOf({ id: A, computer: 'Mac mini' })).toBe(`${linkA}@Mac%20mini`)
  })
})

describe('links in running text (B1.5)', () => {
  it('findSessionLinks leaves out a link with a computer; findSessionRefs returns it', () => {
    expect(findSessionLinks(`a ${linkA}@Mini b`)).toEqual([])
    expect(findSessionRefs(`a ${linkA}@Mini b`)).toEqual([{ id: A, computer: 'Mini' }])
    expect(findSessionLinks(`a ${linkA}@ b`)).toEqual([A])
    expect(findSessionLinks(`a ${linkA} b`)).toEqual([A])
  })

  it('a link followed by a dot ends before the dot; refs are unique by id and computer', () => {
    expect(findSessionRefs(`${linkA}@Mini. ${linkA}@mini, ${linkA}. ${linkB}@%ZZ`)).toEqual([
      { id: A, computer: 'Mini' },
      { id: A, computer: null },
      { id: B, computer: null }
    ])
    expect(findSessionLinks(`${linkA}.`)).toEqual([A])
  })
})

describe('crossing between computers (B1.7)', () => {
  const sent = `x ${linkA} y ${linkB}@Mini z ${linkC}@Other`
  it('toWire marks a plain link as the sender\'s, strips the reader\'s name and leaves the rest', () => {
    expect(toWire(sent, 'mini')).toBe(`x ${linkA}@%00 y ${linkB} z ${linkC}@Other`)
  })
  it('fromWire gives the sender\'s links the name of the sender here', () => {
    expect(fromWire(toWire(sent, 'mini'), 'Laptop')).toBe(`x ${linkA}@Laptop y ${linkB} z ${linkC}@Other`)
    expect(fromWire(`${linkA}@%00`, 'Mac mini')).toBe(`${linkA}@Mac%20mini`)
  })
})

describe('the header of a message (B1.6)', () => {
  it('a header with a computer round-trips', () => {
    const header = nestedHeader({ direction: 'peer', sessionId: A, title: 'T', computer: 'Mac mini' })
    expect(header).toBe(`[Dozer] From session "T" dozer://session/${A}@Mac%20mini`)
    expect(parseNestedHeader(`${header}\nhello`)).toEqual({ from: { direction: 'peer', sessionId: A, title: 'T', computer: 'Mac mini' }, body: 'hello' })
  })
  it('a header without a computer prints byte for byte as before', () => {
    const header = nestedHeader({ direction: 'parent', sessionId: A, title: 'T' })
    expect(header).toBe(`[Dozer] From parent session "T" dozer://session/${A}`)
    expect(parseNestedHeader(header)).toEqual({ from: { direction: 'parent', sessionId: A, title: 'T' }, body: '' })
  })
})

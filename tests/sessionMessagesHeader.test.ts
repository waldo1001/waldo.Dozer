import { describe, expect, it } from 'vitest'
import { LIST_MAX, MESSAGE_CARDLESS_MAX, MESSAGE_MAX, nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'

// Slice 121a (B1): the third direction `peer` and the new constants.

const ID = '016ffc91-c669-4945-bf57-c9bf355c1428'

describe('the shared header (B1)', () => {
  it('T1: peer gives From session, parses back as peer; the two old headers still parse', () => {
    const header = nestedHeader({ direction: 'peer', sessionId: ID, title: 'A' })
    expect(header).toBe(`[Claunes] From session "A" claunes://session/${ID}`)
    expect(parseNestedHeader(`${header}\nhello`)).toEqual({ from: { direction: 'peer', sessionId: ID, title: 'A' }, body: 'hello' })
    expect(parseNestedHeader(`[Claunes] From parent session "P" claunes://session/${ID}\nx`)?.from.direction).toBe('parent')
    expect(parseNestedHeader(`[Claunes] From nested session "C" claunes://session/${ID}\nx`)?.from.direction).toBe('child')
    expect(parseNestedHeader(`[Claunes] From other session "C" claunes://session/${ID}\nx`)).toBeNull()
  })

  it('the constants of B1.4', () => {
    expect(MESSAGE_MAX).toBe(20_000)
    expect(MESSAGE_CARDLESS_MAX).toBe(5)
    expect(LIST_MAX).toBe(50)
  })
})

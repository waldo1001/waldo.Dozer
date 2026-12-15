import { describe, expect, it } from 'vitest'
import { fitsLine, heldButtons, heldDisabled, performHeld, type HeldDeps } from '../src/renderer/src/brain/lenses/held/held'

// Slice 176 B6 (P1, P4): the buttons of a held session, and whether a command fits on a line.
describe('heldButtons', () => {
  it('a permission whose whole command is known and fits: Allow, Deny', () => {
    expect(heldButtons({ kind: 'Permission' }, 'npm test', true)).toEqual(['Allow', 'Deny'])
  })
  it('a permission without the whole command: Review, Deny', () => {
    expect(heldButtons({ kind: 'Permission' }, null, true)).toEqual(['Review', 'Deny'])
  })
  it('a permission whose command does not fit: Review, Deny', () => {
    expect(heldButtons({ kind: 'Permission' }, 'a very long command', false)).toEqual(['Review', 'Deny'])
  })
  it('a question: Answer', () => {
    expect(heldButtons({ kind: 'Question' }, null, true)).toEqual(['Answer'])
  })
  it('out of usage: Hand over…', () => {
    expect(heldButtons({ kind: 'Out of usage' }, null, false)).toEqual(['Hand over…'])
  })
  it('an error: Open chat', () => {
    expect(heldButtons({ kind: 'Error' }, null, false)).toEqual(['Open chat'])
  })
  it('the whole command or fits alone is not enough for Allow', () => {
    expect(heldButtons({ kind: 'Permission' }, null, true)).not.toContain('Allow')
    expect(heldButtons({ kind: 'Permission' }, 'ls', false)).not.toContain('Allow')
  })
})

describe('fitsLine', () => {
  const measure = (s: string): number => s.length * 7
  it('a line break never fits', () => {
    expect(fitsLine('a\nb', 999, measure)).toBe(false)
    expect(fitsLine('a\r\nb', 999, measure)).toBe(false)
  })
  it('fits up to and including the width, not beyond', () => {
    expect(fitsLine('abcd', 28, measure)).toBe(true)
    expect(fitsLine('abcde', 28, measure)).toBe(false)
  })
})

describe('performHeld and heldDisabled', () => {
  const item = { id: 's1', requestId: 'r1' }
  const deps = (over: Partial<HeldDeps> = {}) => {
    const calls: string[] = []
    const d: HeldDeps = {
      answer: (id, requestId, answer) => {
        calls.push(`answer ${id} ${requestId} ${answer.kind}`)
        return Promise.resolve()
      },
      onOpen: (id) => void calls.push(`open ${id}`),
      handOver: (id) => void calls.push(`handover ${id}`),
      ...over
    }
    return { d, calls }
  }
  it('Allow sends allow_once and Deny deny, for the item\'s own request', async () => {
    const { d, calls } = deps()
    expect(await performHeld(item, 'Allow', d)).toBeNull()
    expect(await performHeld(item, 'Deny', d)).toBeNull()
    expect(calls).toEqual(['answer s1 r1 allow_once', 'answer s1 r1 deny'])
  })
  it('Review, Answer and Open chat open the chat; Hand over opens the dialog', async () => {
    const { d, calls } = deps()
    for (const b of ['Review', 'Answer', 'Open chat'] as const) expect(await performHeld(item, b, d)).toBeNull()
    expect(await performHeld(item, 'Hand over…', d)).toBeNull()
    expect(calls).toEqual(['open s1', 'open s1', 'open s1', 'handover s1'])
  })
  it('a failure comes back as "Could not answer: <text>" without the IPC wrapper', async () => {
    const { d } = deps({ answer: () => Promise.reject(new Error("Error invoking remote method 'sessions:answer': Error: no such request")) })
    expect(await performHeld(item, 'Allow', d)).toBe('Could not answer: no such request')
  })
  it('without a request id nothing is sent', async () => {
    const { d, calls } = deps()
    expect(await performHeld({ id: 's1', requestId: null }, 'Allow', d)).toBeNull()
    expect(calls).toEqual([])
  })
  it('Allow and Deny are disabled while busy or without a request id; the other buttons are not', () => {
    expect(heldDisabled(item, 'Allow', new Set())).toBe(false)
    expect(heldDisabled(item, 'Deny', new Set(['s1']))).toBe(true)
    expect(heldDisabled({ id: 's1', requestId: null }, 'Allow', new Set())).toBe(true)
    expect(heldDisabled({ id: 's1', requestId: null }, 'Review', new Set(['s1']))).toBe(false)
  })
})

/** Slice 59 (T9-T12): the label of a resolved question card and the composer placeholder. */
import { describe, expect, it } from 'vitest'
import { SKIP_NOTE } from '../src/main/sessions/manager'
import { questionOutcome } from '../src/renderer/src/chat/answers'
import { composerPlaceholder } from '../src/renderer/src/chat/Composer'

describe('questionOutcome', () => {
  it('T9 a skipped deny reads Skipped', () => {
    expect(questionOutcome({ kind: 'deny', note: SKIP_NOTE, skipped: true }, 'Q')).toBe('Skipped')
  })
  it('T10 other denies read Dismissed, no answer reads Not answered', () => {
    expect(questionOutcome({ kind: 'deny', note: 'Interrupted by the user' }, 'Q')).toBe('Dismissed')
    expect(questionOutcome(null, 'Q')).toBe('Not answered')
  })
  it('T11 an answer reads as the picked label', () => {
    expect(questionOutcome({ kind: 'answer', updatedInput: { answers: { Q: 'Tea' } } }, 'Q')).toBe('Tea')
  })
})

describe('composerPlaceholder', () => {
  it('T12 covers question, permission, a given placeholder and the default', () => {
    expect(composerPlaceholder('question')).toBe('Answer above, or write to skip the question')
    expect(composerPlaceholder('permission')).toBe('Answer the permission card first')
    expect(composerPlaceholder(null, 'What should Claude do?')).toBe('What should Claude do?')
    expect(composerPlaceholder(null)).toBe('Reply to Claude, or drop files here')
  })
})

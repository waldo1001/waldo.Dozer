import { describe, expect, it } from 'vitest'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { createDismissStore, fieldHeight, FIELD_MAX, shownSuggestion, suggestionDescription, type Suggestion } from '../src/renderer/src/chat/suggestion'
import type { ChatEvent, SessionStatus, WaitingKind } from '../src/shared/contracts'

const at = '2026-12-04T10:00:00.000Z'
const userMessage = (id = 'm1'): ChatEvent => ({ type: 'user_message', id, text: 'hi', attachments: [], at })
const assistant: ChatEvent = { type: 'assistant_message', messageId: 'a1', blocks: [{ type: 'text', text: 'ok' }], model: 'm', at }
const turnResult: ChatEvent = { type: 'turn_result', success: true, numTurns: 1, costUsd: 0, durationMs: 1, errors: [], at }
const status = (s: SessionStatus, waitingKind: WaitingKind | null = null): ChatEvent => ({ type: 'status', status: s, waitingKind, at })
const ev: ChatEvent = { type: 'prompt_suggestion', id: 'u1', text: 'Run the tests', at }
const ev2: ChatEvent = { type: 'prompt_suggestion', id: 'u2', text: 'Commit it', at }
const base: ChatEvent[] = [userMessage(), assistant, turnResult, status('idle')]

describe('ChatView.suggestion (slice 150b, rule 13)', () => {
  it('M1 a suggestion after the turn is in the view', () => {
    expect(reduceEvents([...base, ev]).suggestion).toEqual({ id: 'u1', text: 'Run the tests' })
  })
  it('M2 no event, no suggestion', () => {
    expect(reduceEvents([]).suggestion).toBeNull()
  })
  it('M3 a user message clears it', () => {
    expect(reduceEvents([...base, ev, userMessage('m2')]).suggestion).toBeNull()
  })
  it('M4 working and waiting clear it', () => {
    expect(reduceEvents([...base, ev, status('working')]).suggestion).toBeNull()
    expect(reduceEvents([...base, ev, status('waiting', 'question')]).suggestion).toBeNull()
  })
  it('M5 idle and done keep it', () => {
    expect(reduceEvents([...base, ev, status('idle')]).suggestion?.id).toBe('u1')
    expect(reduceEvents([...base, ev, status('done')]).suggestion?.id).toBe('u1')
  })
  it('M6 a turn result clears it', () => {
    expect(reduceEvents([...base, ev, turnResult]).suggestion).toBeNull()
  })
  it('M7 the latest wins', () => {
    expect(reduceEvents([...base, ev, ev2]).suggestion).toEqual({ id: 'u2', text: 'Commit it' })
  })
})

describe('shownSuggestion (slice 150b, rule 16)', () => {
  const suggestion: Suggestion = { id: 'u1', text: 'Run the tests' }
  const open = { suggestion, text: '', waitingKind: null as WaitingKind | null, status: 'idle' as SessionStatus, droppedId: null as string | null }
  it('M8 shows for an empty idle box', () => {
    expect(shownSuggestion(open)).toEqual(suggestion)
  })
  it('M9 each single change hides it', () => {
    expect(shownSuggestion({ ...open, suggestion: null })).toBeNull()
    expect(shownSuggestion({ ...open, text: 'a' })).toBeNull()
    expect(shownSuggestion({ ...open, text: ' ' })).toBeNull()
    expect(shownSuggestion({ ...open, waitingKind: 'question' })).toBeNull()
    expect(shownSuggestion({ ...open, waitingKind: 'permission' })).toBeNull()
    expect(shownSuggestion({ ...open, status: 'working' })).toBeNull()
    expect(shownSuggestion({ ...open, droppedId: 'u1' })).toBeNull()
  })
  it('M10 an older dropped id and ended statuses still show it', () => {
    expect(shownSuggestion({ ...open, droppedId: 'u0' })).toEqual(suggestion)
    for (const s of ['done', 'error', 'interrupted'] as const) expect(shownSuggestion({ ...open, status: s })).toEqual(suggestion)
  })
})

describe('dismiss store, description, height (slice 150b)', () => {
  it('M11 drop replaces the entry and notifies the key only', () => {
    const store = createDismissStore()
    let a = 0
    let b = 0
    const offA = store.subscribe('a', () => a++)
    store.subscribe('b', () => b++)
    expect(store.dropped('a')).toBeNull()
    store.drop('a', 'u1')
    expect(store.dropped('a')).toBe('u1')
    expect(store.dropped('b')).toBeNull()
    expect(a).toBe(1)
    expect(b).toBe(0)
    store.drop('a', 'u2')
    expect(store.dropped('a')).toBe('u2')
    offA()
    store.drop('a', 'u3')
    expect(a).toBe(2)
  })
  it('M12 the description', () => {
    expect(suggestionDescription('Run the tests')).toBe('Suggestion: Run the tests. Press Tab to use it.')
  })
  it('M13 fieldHeight', () => {
    expect(fieldHeight(30, 0)).toBe(30)
    expect(fieldHeight(30, 80)).toBe(80)
    expect(fieldHeight(300, 80)).toBe(220)
    expect(fieldHeight(30, 400)).toBe(220)
    expect(FIELD_MAX).toBe(220)
  })
})

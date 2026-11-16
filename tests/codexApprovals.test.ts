import { describe, expect, it } from 'vitest'
import { codexDecision, questionAnswers, questionInput } from '../src/main/sessions/codex/approvals'

// Slice 68a, B5: the pure half of the server requests.
describe('codexDecision', () => {
  it('maps the four answers of the card to the four decisions, never an amendment', () => {
    expect(codexDecision({ kind: 'allow_once' })).toBe('accept')
    expect(codexDecision({ kind: 'allow_session' })).toBe('acceptForSession')
    expect(codexDecision({ kind: 'deny' })).toBe('decline')
    expect(codexDecision({ kind: 'stop' })).toBe('cancel')
  })

  it('an answer that is not for a card declines', () => {
    expect(codexDecision({ kind: 'answer', updatedInput: {} })).toBe('decline')
  })
})

const question = { id: 'q1', question: 'Which?', header: 'H', options: [{ label: 'A', description: '' }], isOther: false, isSecret: false }
const params = { threadId: 't', turnId: 'u', itemId: 'i', isBlocking: true, autoResolutionMs: null, questions: [question] }

describe('questionInput and questionAnswers', () => {
  it('shapes the questions for the question card and keeps the ids', () => {
    expect(questionInput(params)).toEqual({ questions: [{ question: 'Which?', header: 'H', multiSelect: false, options: [{ label: 'A', description: '' }] }], codexQuestionIds: ['q1'] })
    expect(questionInput({ ...params, questions: [{ ...question, options: null }] })).toMatchObject({ questions: [{ options: [] }] })
  })

  it('maps the answers back by the text of the question', () => {
    expect(questionAnswers(questionInput(params), { kind: 'answer', updatedInput: { answers: { 'Which?': 'A' } } })).toEqual({ answers: { q1: { answers: ['A'] } } })
  })

  it('a skipped or denied question answers nothing', () => {
    expect(questionAnswers(questionInput(params), { kind: 'deny', note: 'x', skipped: true })).toEqual({ answers: {} })
    expect(questionAnswers(questionInput(params), { kind: 'stop' })).toEqual({ answers: {} })
  })

  it('two questions are answered by their own ids, an unanswered one is left out', () => {
    const two = { ...params, questions: [question, { ...question, id: 'q2', question: 'Why?' }] }
    expect(questionAnswers(questionInput(two), { kind: 'answer', updatedInput: { answers: { 'Why?': 'Because' } } })).toEqual({ answers: { q2: { answers: ['Because'] } } })
  })
})

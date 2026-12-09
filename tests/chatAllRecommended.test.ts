/** Slice 104 (T1-T10): the All recommended button of the question card. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionRequest } from '../src/shared/contracts'
import { buildAnswerInput, isRecommended, parseQuestions, recommendedSelections } from '../src/renderer/src/chat/answers'
import type { QuestionDef } from '../src/renderer/src/chat/answers'
import { QuestionCard } from '../src/renderer/src/chat/QuestionCard'
import { CHAT_FIXTURE } from '../src/renderer/src/chat/fixtures'

const def = (question: string, labels: string[], multiSelect = false): QuestionDef => ({
  question,
  header: '',
  multiSelect,
  options: labels.map((label) => ({ label, description: '' }))
})

const FLAVOUR = 'Which flavour should the fake pick?'
const TOPPINGS = 'Which toppings should the fake add?'
const TWO_QUESTIONS: Record<string, unknown> = {
  questions: [
    {
      question: FLAVOUR,
      header: 'Flavour',
      multiSelect: false,
      options: [
        { label: 'Vanilla (Recommended)', description: 'Plain and safe' },
        { label: 'Chocolate', description: 'Richer, a little riskier' }
      ]
    },
    {
      question: TOPPINGS,
      header: 'Toppings',
      multiSelect: true,
      options: [
        { label: 'Nuts (Recommended)', description: 'Crunch' },
        { label: 'Sprinkles', description: 'Colour' },
        { label: 'Sauce (Recommended)', description: 'Sweet' }
      ]
    }
  ]
}

const request = (input: Record<string, unknown>): PermissionRequest => ({
  id: 'perm-x',
  sessionId: 'fixture',
  toolName: 'AskUserQuestion',
  input,
  hasSuggestions: false,
  blockedPath: null,
  decisionReason: null,
  createdAt: '2026-11-24T10:00:00.000Z'
})
const noop = (): void => {}
const render = (input: Record<string, unknown>, answer: Parameters<typeof QuestionCard>[0]['answer'] = null): string =>
  renderToStaticMarkup(createElement(QuestionCard, { request: request(input), answer, active: true, readOnly: false, onAnswer: noop }))
const buttonTag = (out: string): string => out.match(/<button[^>]*>All recommended<\/button>/)?.[0] ?? ''

describe('isRecommended', () => {
  it('T1 matches a (Recommended) suffix in any case, ignoring whitespace', () => {
    for (const label of ['A (Recommended)', 'A (recommended)', 'A(Recommended)  ']) expect(isRecommended(label)).toBe(true)
    for (const label of ['A', 'A (Aanbevolen)', 'Recommended A', 'A Recommended']) expect(isRecommended(label)).toBe(false)
  })
})

describe('recommendedSelections', () => {
  it('T2 no questions gives null', () => {
    expect(recommendedSelections([])).toBeNull()
  })
  it('T3 a single select picks its recommended option', () => {
    expect(recommendedSelections([def('Q', ['A (Recommended)', 'B'])])).toEqual({
      Q: { selected: ['A (Recommended)'], otherChosen: false, otherText: '' }
    })
  })
  it('T4 a multiSelect picks every recommended option in option order', () => {
    const rec = recommendedSelections([def('Q', ['X (Recommended)', 'Y', 'Z (Recommended)'], true)])
    expect(rec?.['Q']?.selected).toEqual(['X (Recommended)', 'Z (Recommended)'])
  })
  it('T5 a question without a recommended option gives null', () => {
    expect(recommendedSelections([def('Q1', ['A (Recommended)', 'B']), def('Q2', ['C', 'D'])])).toBeNull()
  })
  it('T6 a single select with two recommended options gives null', () => {
    expect(recommendedSelections([def('Q', ['A (Recommended)', 'B (Recommended)'])])).toBeNull()
  })
  it('T7 the answer input carries the recommended labels', () => {
    const rec = recommendedSelections(parseQuestions(TWO_QUESTIONS))!
    expect(buildAnswerInput(TWO_QUESTIONS, rec)['answers']).toEqual({
      [FLAVOUR]: 'Vanilla (Recommended)',
      [TOPPINGS]: 'Nuts (Recommended), Sauce (Recommended)'
    })
  })
})

describe('QuestionCard All recommended button', () => {
  it('T8 is enabled, plain and before Submit when the advice is complete', () => {
    const out = render(TWO_QUESTIONS)
    expect(out).toContain('<button type="button" class="btn">All recommended</button>')
    expect(buttonTag(out)).not.toContain('disabled')
    expect(buttonTag(out)).not.toContain('title')
    expect(out.indexOf('All recommended')).toBeLessThan(out.indexOf('Submit'))
  })
  it('T9 is disabled with a tooltip when a question has no recommended option', () => {
    const event = CHAT_FIXTURE.find((e) => e.type === 'permission_request' && e.request.toolName === 'AskUserQuestion')
    const input = event && event.type === 'permission_request' ? event.request.input : {}
    expect(parseQuestions(input).length).toBeGreaterThan(0)
    const tag = buttonTag(render(input))
    expect(tag).toContain('disabled=""')
    expect(tag).toContain('title="Not every question has one recommended option"')
  })
  it('T10 a resolved card has no button', () => {
    expect(render(TWO_QUESTIONS, { kind: 'answer', updatedInput: { answers: {} } })).not.toContain('All recommended')
  })
})

describe('QuestionCard links', () => {
  it('renders a markdown link in the question and in an option description as a clickable anchor', () => {
    const out = render({
      questions: [
        {
          question: 'Check [PR 1](https://dev.azure.com/o/p/_git/r/pullrequest/1) first?',
          header: 'Link',
          multiSelect: false,
          options: [
            { label: 'A', description: 'See [the PR](https://example.com/pr)' },
            { label: 'B', description: 'plain' }
          ]
        }
      ]
    })
    expect(out).toContain('<a href="https://dev.azure.com/o/p/_git/r/pullrequest/1" target="_blank"')
    expect(out).toContain('<a href="https://example.com/pr" target="_blank"')
  })
})

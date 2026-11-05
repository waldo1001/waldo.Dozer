import { describe, expect, it } from 'vitest'
import { buildAnswerInput, isQuestionAnswerable, parseQuestions } from '../src/renderer/src/chat/answers'
import type { QuestionSelection } from '../src/renderer/src/chat/answers'

const input = {
  questions: [
    {
      question: 'Which library?',
      header: 'Library',
      multiSelect: false,
      options: [
        { label: 'date-fns', description: 'small' },
        { label: 'dayjs', description: 'tiny' }
      ]
    },
    {
      question: 'Which features?',
      header: 'Features',
      multiSelect: true,
      options: [
        { label: 'Auth', description: 'login' },
        { label: 'Billing', description: 'money' },
        { label: 'Audit', description: 'log' }
      ]
    }
  ]
}

const none: QuestionSelection = { selected: [], otherChosen: false, otherText: '' }

describe('parseQuestions', () => {
  it('reads questions with options and the multiSelect flag', () => {
    const questions = parseQuestions(input)
    expect(questions.map((q) => [q.header, q.multiSelect, q.options.length])).toEqual([
      ['Library', false, 2],
      ['Features', true, 3]
    ])
  })

  it('returns an empty list for malformed input', () => {
    expect(parseQuestions({})).toEqual([])
    expect(parseQuestions({ questions: 'x' })).toEqual([])
  })

  it('defaults missing fields instead of throwing', () => {
    expect(parseQuestions({ questions: [{ question: 'Q?' }] })).toEqual([{ question: 'Q?', header: '', multiSelect: false, options: [] }])
  })
})

describe('buildAnswerInput', () => {
  it('maps a single select to its label, keyed by the question text', () => {
    const result = buildAnswerInput(input, {
      'Which library?': { ...none, selected: ['dayjs'] },
      'Which features?': { ...none, selected: ['Auth'] }
    })
    expect(result['answers']).toEqual({ 'Which library?': 'dayjs', 'Which features?': 'Auth' })
  })

  it('joins multiSelect labels with ", " in option order', () => {
    const result = buildAnswerInput(input, {
      'Which library?': { ...none, selected: ['date-fns'] },
      'Which features?': { ...none, selected: ['Audit', 'Auth'] }
    })
    expect((result['answers'] as Record<string, string>)['Which features?']).toBe('Auth, Audit')
  })

  it('uses the typed text for Other on a single select', () => {
    const result = buildAnswerInput(input, {
      'Which library?': { selected: ['dayjs'], otherChosen: true, otherText: '  luxon ' },
      'Which features?': { ...none, selected: ['Auth'] }
    })
    expect((result['answers'] as Record<string, string>)['Which library?']).toBe('luxon')
  })

  it('appends the Other text to the selected labels on a multiSelect', () => {
    const result = buildAnswerInput(input, {
      'Which library?': { ...none, selected: ['dayjs'] },
      'Which features?': { selected: ['Billing'], otherChosen: true, otherText: 'SSO' }
    })
    expect((result['answers'] as Record<string, string>)['Which features?']).toBe('Billing, SSO')
  })

  it('keeps the original input fields', () => {
    const result = buildAnswerInput({ ...input, extra: 1 }, {})
    expect(result['questions']).toBe(input.questions)
    expect(result['extra']).toBe(1)
  })
})

describe('isQuestionAnswerable', () => {
  const questions = parseQuestions(input)
  it('needs every question answered', () => {
    expect(isQuestionAnswerable(questions, {})).toBe(false)
    expect(isQuestionAnswerable(questions, { 'Which library?': { ...none, selected: ['dayjs'] } })).toBe(false)
    expect(
      isQuestionAnswerable(questions, {
        'Which library?': { ...none, selected: ['dayjs'] },
        'Which features?': { ...none, selected: ['Auth'] }
      })
    ).toBe(true)
  })

  it('does not accept Other with empty text', () => {
    expect(
      isQuestionAnswerable([questions[0]!], { 'Which library?': { selected: [], otherChosen: true, otherText: '  ' } })
    ).toBe(false)
    expect(
      isQuestionAnswerable([questions[0]!], { 'Which library?': { selected: [], otherChosen: true, otherText: 'luxon' } })
    ).toBe(true)
  })
})

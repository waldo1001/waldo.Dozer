import type { PermissionAnswer } from '../../../shared/contracts'

export interface QuestionOption {
  label: string
  description: string
}

export interface QuestionDef {
  question: string
  header: string
  multiSelect: boolean
  options: QuestionOption[]
}

/** What the user picked for one question. For a single select, `selected` holds at most one label. */
export interface QuestionSelection {
  selected: string[]
  otherChosen: boolean
  otherText: string
}

export type Selections = Record<string, QuestionSelection>

/** Reads `input.questions` of an AskUserQuestion call, tolerating missing fields. */
export function parseQuestions(input: Record<string, unknown>): QuestionDef[] {
  const raw = input['questions']
  if (!Array.isArray(raw)) return []
  const questions: QuestionDef[] = []
  for (const entry of raw) {
    const record = entry as Record<string, unknown> | null
    if (!record || typeof record['question'] !== 'string') continue
    const options: QuestionOption[] = []
    if (Array.isArray(record['options'])) {
      for (const option of record['options']) {
        const o = option as Record<string, unknown> | null
        if (o && typeof o['label'] === 'string') {
          options.push({ label: o['label'], description: typeof o['description'] === 'string' ? o['description'] : '' })
        }
      }
    }
    questions.push({
      question: record['question'],
      header: typeof record['header'] === 'string' ? record['header'] : '',
      multiSelect: record['multiSelect'] === true,
      options
    })
  }
  return questions
}

/** The answer text of one question, or null while it has none. Multi-select labels join with ", " (sdk-tools.d.ts, AskUserQuestionOutput.answers). */
function answerFor(question: QuestionDef, selection: QuestionSelection | undefined): string | null {
  if (!selection) return null
  const other = selection.otherChosen ? selection.otherText.trim() : ''
  if (!question.multiSelect) {
    if (selection.otherChosen) return other || null
    return selection.selected[0] ?? null
  }
  const inOrder = question.options.map((o) => o.label).filter((label) => selection.selected.includes(label))
  const all = other ? [...inOrder, other] : inOrder
  return all.length > 0 ? all.join(', ') : null
}

export function isQuestionAnswerable(questions: QuestionDef[], selections: Selections): boolean {
  return questions.length > 0 && questions.every((q) => answerFor(q, selections[q.question]) !== null)
}

/** The `updatedInput` for `{ kind: 'answer' }`: the original input plus `answers` keyed by question text. */
export function buildAnswerInput(input: Record<string, unknown>, selections: Selections): Record<string, unknown> {
  const answers: Record<string, string> = {}
  for (const question of parseQuestions(input)) {
    const answer = answerFor(question, selections[question.question])
    if (answer !== null) answers[question.question] = answer
  }
  return { ...input, answers }
}

/** Slice 59 (B7): the label of a resolved question card. A skipped question (a message was sent instead) reads Skipped. */
export function questionOutcome(answer: PermissionAnswer | null, question: string): string {
  if (answer === null) return 'Not answered'
  if (answer.kind === 'answer') {
    const answers = answer.updatedInput['answers'] as Record<string, unknown> | undefined
    const picked = answers?.[question]
    if (typeof picked === 'string') return picked
  }
  if (answer.kind === 'deny' && answer.skipped === true) return 'Skipped'
  return 'Dismissed'
}

export const NO_RECOMMENDED_TITLE = 'Not every question has one recommended option'

/** Slice 104: true when the label ends in "(Recommended)", any case, ignoring surrounding whitespace. */
export function isRecommended(label: string): boolean {
  return label.trim().toLowerCase().endsWith('(recommended)')
}

/** Slice 104: the selections of the All recommended button, or null when it must be disabled (no questions, a question without advice, a single select with two). */
export function recommendedSelections(questions: QuestionDef[]): Selections | null {
  if (questions.length === 0) return null
  const selections: Selections = {}
  for (const question of questions) {
    const selected = question.options.map((o) => o.label).filter(isRecommended)
    if (selected.length === 0) return null
    if (!question.multiSelect && selected.length > 1) return null
    selections[question.question] = { selected, otherChosen: false, otherText: '' }
  }
  return selections
}

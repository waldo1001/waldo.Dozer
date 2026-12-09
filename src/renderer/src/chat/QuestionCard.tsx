import { useMemo, useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../shared/contracts'
import { Markdown } from './Markdown'
import { useOffline } from './offline'
import { NO_RECOMMENDED_TITLE, buildAnswerInput, isQuestionAnswerable, parseQuestions, questionOutcome, recommendedSelections } from './answers'
import type { QuestionDef, QuestionSelection, Selections } from './answers'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

const EMPTY: QuestionSelection = { selected: [], otherChosen: false, otherText: '' }

function QuestionBlock({
  question,
  selection,
  onChange
}: {
  question: QuestionDef
  selection: QuestionSelection
  onChange: (next: QuestionSelection) => void
}): React.JSX.Element {
  const kind = question.multiSelect ? 'checkbox' : 'radio'
  function toggle(label: string): void {
    if (question.multiSelect) {
      const selected = selection.selected.includes(label) ? selection.selected.filter((l) => l !== label) : [...selection.selected, label]
      onChange({ ...selection, selected })
    } else {
      onChange({ ...selection, selected: [label], otherChosen: false })
    }
  }
  return (
    <fieldset className="question">
      <legend>
        {question.header && <span className="question-chip">{question.header}</span>}
        <span className="question-md">
          <Markdown text={question.question} />
        </span>
      </legend>
      {question.options.map((option) => (
        <label key={option.label} className="question-option">
          <input
            type={kind}
            name={question.question}
            checked={selection.selected.includes(option.label) && !(selection.otherChosen && !question.multiSelect)}
            onChange={() => toggle(option.label)}
          />
          <span>
            <span className="question-label">{option.label}</span>
            {option.description && (
              <span className="question-description question-md">
                <Markdown text={option.description} />
              </span>
            )}
          </span>
        </label>
      ))}
      <label className="question-option">
        <input
          type={kind}
          name={question.question}
          checked={selection.otherChosen}
          onChange={() =>
            onChange(
              question.multiSelect
                ? { ...selection, otherChosen: !selection.otherChosen }
                : { selected: [], otherChosen: true, otherText: selection.otherText }
            )
          }
        />
        <span className="question-label">Other</span>
        <input
          type="text"
          className="question-other"
          value={selection.otherText}
          aria-label={`Other answer for ${question.header || question.question}`}
          placeholder="Type your own answer"
          onFocus={() => {
            if (!selection.otherChosen) {
              onChange(question.multiSelect ? { ...selection, otherChosen: true } : { selected: [], otherChosen: true, otherText: selection.otherText })
            }
          }}
          onChange={(event) => onChange({ ...selection, otherChosen: true, otherText: event.target.value })}
        />
      </label>
    </fieldset>
  )
}

export function QuestionCard({ request, answer, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const questions = useMemo(() => parseQuestions(request.input), [request.input])
  const recommended = useMemo(() => recommendedSelections(questions), [questions])
  const [selections, setSelections] = useState<Selections>({})
  const offline = useOffline() // slice 128b (rule 8): an inline session that is not connected cannot be answered

  if (answer !== null || !active || readOnly) {
    return (
      <div className="question-card resolved">
        {questions.map((q) => (
          <div key={q.question} className="question-summary">
            <span className="question-chip">{q.header || 'Question'}</span>
            <span className="question-md">
              <Markdown text={q.question} />
            </span>
            <strong>{questionOutcome(answer, q.question)}</strong>
          </div>
        ))}
      </div>
    )
  }

  const ready = isQuestionAnswerable(questions, selections)
  return (
    <div className="question-card pending" role="group" aria-label="Question from Claude">
      {questions.map((q) => (
        <QuestionBlock
          key={q.question}
          question={q}
          selection={selections[q.question] ?? EMPTY}
          onChange={(next) => setSelections({ ...selections, [q.question]: next })}
        />
      ))}
      <div className="permission-actions" title={offline ?? undefined}>
        <button
          type="button"
          className="btn"
          disabled={recommended === null || offline !== null}
          title={offline ?? (recommended === null ? NO_RECOMMENDED_TITLE : undefined)}
          onClick={() => {
            if (recommended) onAnswer(request.id, { kind: 'answer', updatedInput: buildAnswerInput(request.input, recommended) })
          }}
        >
          All recommended
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!ready || offline !== null}
          onClick={() => onAnswer(request.id, { kind: 'answer', updatedInput: buildAnswerInput(request.input, selections) })}
        >
          Submit
        </button>
      </div>
    </div>
  )
}

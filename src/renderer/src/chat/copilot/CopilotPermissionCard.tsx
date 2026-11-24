import { useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import { copilotAnsweredLabel, copilotCardView, copilotDenyAnswer } from './copilotCardView'
import './copilot.css'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  /** False once the session stopped running: an unanswered card can no longer be answered. */
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

/** Slice 74c, B12.4: the card for a Copilot read, file change, command, web address or connector tool. Deny opens a note box that reaches Copilot (decision 713). Slice 83b: and the start of a nested session: two buttons, no note box. */
export function CopilotPermissionCard({ request, answer, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const [changes, setChanges] = useState(false)
  const [denying, setDenying] = useState(false)
  const [note, setNote] = useState('')
  const view = copilotCardView(request)

  if (answer !== null || !active || readOnly) {
    const tone = answer === null ? 'muted' : answer.kind === 'deny' || answer.kind === 'stop' ? 'denied' : 'allowed'
    return (
      <div className={`permission resolved copilot-card ${tone}`}>
        <span className="permission-state">{answer !== null ? copilotAnsweredLabel(answer, request) : 'Not answered'}</span>
        <span className="permission-tool">{view.title}</span>
        <span className="permission-summary">{Array.from((view.prompt ?? view.shown).replace(/\s+/g, ' ')).slice(0, 120).join('')}</span>
      </div>
    )
  }

  return (
    <div className="permission pending copilot-card" role="group" aria-label={view.title}>
      <div className="permission-title">{view.title}</div>
      {view.shown !== '' && <pre className="permission-command">{view.shown}</pre>}
      {view.prompt !== null && <pre className="permission-input copilot-params">{view.prompt}</pre>}
      {view.detail !== null && <pre className="permission-input copilot-params">{view.detail}</pre>}
      {view.diff !== null && view.diff !== '' && (
        <>
          <button type="button" className="disclosure small" aria-expanded={changes} onClick={() => setChanges(!changes)}>
            <span className="chevron" aria-hidden="true" />
            <span>Show changes</span>
          </button>
          {changes && <pre className="permission-input copilot-diff">{view.diff}</pre>}
        </>
      )}
      {view.reason && <div className="permission-note">{view.reason}</div>}
      <div className="permission-actions">
        {view.buttons.map((button) => (
          <button
            key={button.label}
            type="button"
            className={`btn${button.tone === 'plain' ? '' : ` ${button.tone}`}`}
            aria-expanded={button.opensNote === true ? denying : undefined}
            onClick={() => (button.opensNote === true ? setDenying(!denying) : onAnswer(request.id, button.answer))}
          >
            {button.label}
          </button>
        ))}
      </div>
      {denying && (
        <span className="permission-deny copilot-deny">
          <input
            type="text"
            value={note}
            placeholder="Tell Copilot why (optional)"
            aria-label="Note for Copilot when denying"
            autoFocus
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) onAnswer(request.id, copilotDenyAnswer(note))
              if (event.key === 'Escape') setDenying(false)
            }}
          />
          <button type="button" className="btn danger" onClick={() => onAnswer(request.id, copilotDenyAnswer(note))}>
            Send
          </button>
        </span>
      )}
    </div>
  )
}

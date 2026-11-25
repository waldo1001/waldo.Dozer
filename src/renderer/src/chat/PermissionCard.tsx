import { useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../shared/contracts'
import { toolSummary } from '../../../shared/toolSummary'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  /** False once the session stopped running: an unanswered card can no longer be answered. */
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

function answeredLabel(answer: PermissionAnswer, request: Pick<PermissionRequest, 'autoAllowed' | 'alwaysOn'>): string {
  // Slice 100 (B7): a start that skipped the card says why before the answer decides anything.
  if (request.autoAllowed === 'account') return 'Allowed by the account setting'
  if (request.autoAllowed === 'session') return 'Allowed for this session'
  switch (answer.kind) {
    case 'allow_once':
      return 'Allowed once'
    case 'allow_session':
      return 'Allowed for this session'
    case 'allow_always':
      return `Always allowed on ${request.alwaysOn || 'this account'}` // slice 111 (B6)
    case 'deny':
      return answer.note ? `Denied: ${answer.note}` : 'Denied'
    case 'answer':
      return 'Answered'
    case 'stop':
      return 'Stopped' // slice 68: a Codex card's Stop (68c gives those cards their own view)
  }
}

export function PermissionCard({ request, answer, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const [note, setNote] = useState('')
  const [details, setDetails] = useState(false)
  const summary = toolSummary(request.toolName, request.input)

  if (answer !== null || !active || readOnly) {
    const label = answer !== null ? answeredLabel(answer, request) : 'Not answered'
    const tone = answer === null ? 'muted' : answer.kind === 'deny' ? 'denied' : 'allowed'
    return (
      <div className={`permission resolved ${tone}`}>
        <span className="permission-state">{label}</span>
        <span className="permission-tool">{request.toolName}</span>
        <span className="permission-summary">{summary}</span>
      </div>
    )
  }

  return (
    <div className="permission pending" role="group" aria-label={`Permission for ${request.toolName}`}>
      <div className="permission-title">
        Claude wants to use <strong>{request.toolName}</strong>
      </div>
      {summary && <pre className="permission-command">{summary}</pre>}
      {request.decisionReason && <div className="permission-note">{request.decisionReason}</div>}
      {request.blockedPath && <div className="permission-note">Path: {request.blockedPath}</div>}
      <button type="button" className="disclosure small" aria-expanded={details} onClick={() => setDetails(!details)}>
        <span className="chevron" aria-hidden="true" />
        <span>Details</span>
      </button>
      {details && <pre className="permission-input">{JSON.stringify(request.input, null, 2)}</pre>}
      <div className="permission-actions">
        <button type="button" className="btn primary" onClick={() => onAnswer(request.id, { kind: 'allow_once' })}>
          Allow once
        </button>
        {request.offersSession === true && (
          <button type="button" className="btn" onClick={() => onAnswer(request.id, { kind: 'allow_session' })}>
            Allow for this session
          </button>
        )}
        {typeof request.alwaysOn === 'string' && request.alwaysOn !== '' && (
          <button type="button" className="btn" onClick={() => onAnswer(request.id, { kind: 'allow_always' })}>
            Always allow on {request.alwaysOn}
          </button>
        )}
        <span className="permission-deny">
          <input
            type="text"
            value={note}
            placeholder="Tell Claude why (optional)"
            aria-label="Note for Claude when denying"
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setNote('')
            }}
          />
          <button
            type="button"
            className="btn danger"
            onClick={() => onAnswer(request.id, note.trim() ? { kind: 'deny', note: note.trim() } : { kind: 'deny' })}
          >
            Deny
          </button>
        </span>
      </div>
    </div>
  )
}

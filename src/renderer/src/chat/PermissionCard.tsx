import { useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../shared/contracts'
import { toolSummary } from '../../../shared/toolSummary'
import { useAgentName } from './agentName'
import { dozerToolCard } from './dozerToolCard'
import { useOffline } from './offline'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  /** False once the session stopped running: an unanswered card can no longer be answered. */
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

export function answeredLabel(answer: PermissionAnswer, request: Pick<PermissionRequest, 'autoAllowed' | 'alwaysOn'>): string {
  // Slice 100 (B7): a start that skipped the card says why before the answer decides anything.
  if (request.autoAllowed === 'account') return 'Allowed by the account setting'
  if (request.autoAllowed === 'otherAccount') return "Allowed by the other account's setting" // slice 262c (B7)
  if (request.autoAllowed === 'session') return 'Allowed for this session'
  if (request.autoAllowed === 'space') return 'Allowed for this space' // slice 212b: a start in a space that is always allowed
  switch (answer.kind) {
    case 'allow_once':
      return 'Allowed once'
    case 'allow_session':
      return 'Allowed for this session'
    case 'allow_always':
      return `Always allowed on ${request.alwaysOn || 'this account'}` // slice 111 (B6)
    case 'allow_space':
      return 'Allowed for this space' // slice 212 (B4.1)
    case 'allow_everything':
      return 'Allowed everything for this session' // slice 201
    case 'deny':
      return answer.note ? `Denied: ${answer.note}` : 'Denied'
    case 'answer':
      return 'Answered'
    case 'stop':
      return 'Stopped' // slice 68: a Codex card's Stop (68c gives those cards their own view)
  }
}

/** Slice 121c (B13.2): the send card shows the message under its title. */
const SEND_TOOL = 'mcp__dozer-links__send_to_session'

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function PermissionCard({ request, answer, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const [note, setNote] = useState('')
  const [details, setDetails] = useState(false)
  const offline = useOffline() // slice 128b (rule 8): an inline session that is not connected cannot be answered
  const send = request.toolName === SEND_TOOL
  const agent = useAgentName()
  const card = dozerToolCard(request.toolName, request.input) // slice 221 (B1): Dozer's own tools in plain words
  const summary = card ? '' : toolSummary(request.toolName, request.input)

  if (answer !== null || !active || readOnly) {
    const label = answer !== null ? answeredLabel(answer, request) : 'Not answered'
    const tone = answer === null ? 'muted' : answer.kind === 'deny' ? 'denied' : 'allowed'
    return (
      <div className={`permission resolved ${tone}`}>
        <span className="permission-state">{label}</span>
        {card ? null : <span className="permission-tool">{request.toolName}</span>}
        <span className="permission-summary">{card ? card.answered : summary}</span>
      </div>
    )
  }

  return (
    <div className="permission pending" role="group" aria-label={`Permission for ${request.toolName}`}>
      <div className="permission-title">
        {card ? (
          `${agent} wants to ${card.action}`
        ) : (
          <>
            {agent} wants to use <strong>{request.toolName}</strong>
          </>
        )}
      </div>
      {send ? <pre className="permission-command">{text(request.input['message'])}</pre> : summary && <pre className="permission-command">{summary}</pre>}
      {request.decisionReason && <div className="permission-note">{request.decisionReason}</div>}
      {request.blockedPath && <div className="permission-note">Path: {request.blockedPath}</div>}
      <button type="button" className="disclosure small" aria-expanded={details} onClick={() => setDetails(!details)}>
        <span className="chevron" aria-hidden="true" />
        <span>Details</span>
      </button>
      {details && <pre className="permission-input">{JSON.stringify(request.input, null, 2)}</pre>}
      <div className="permission-actions" title={offline ?? undefined}>
        <button type="button" className="btn primary" disabled={offline !== null} onClick={() => onAnswer(request.id, { kind: 'allow_once' })}>
          Allow once
        </button>
        {request.offersSession === true && (
          <button type="button" className="btn" disabled={offline !== null} onClick={() => onAnswer(request.id, { kind: 'allow_session' })}>
            Allow for this session
          </button>
        )}
        {typeof request.alwaysSpace === 'string' && request.alwaysSpace !== '' && (
          <button type="button" className="btn" disabled={offline !== null} title={`Sessions this operator starts in ${request.alwaysSpace} will not ask again`} onClick={() => onAnswer(request.id, { kind: 'allow_space' })}>
            Always allow for this space
          </button>
        )}
        {typeof request.alwaysOn === 'string' && request.alwaysOn !== '' && (
          <button type="button" className="btn" disabled={offline !== null} onClick={() => onAnswer(request.id, { kind: 'allow_always' })}>
            Always allow on {request.alwaysOn}
          </button>
        )}
        {request.offersEverything === true && (
          <button type="button" className="btn" disabled={offline !== null} onClick={() => onAnswer(request.id, { kind: 'allow_everything' })}>
            Allow everything for this session
          </button>
        )}
        <span className="permission-deny">
          <input
            type="text"
            value={note}
            placeholder={`Tell ${agent} why (optional)`}
            aria-label={`Note for ${agent} when denying`}
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setNote('')
            }}
          />
          <button
            type="button"
            className="btn danger"
            disabled={offline !== null}
            onClick={() => onAnswer(request.id, note.trim() ? { kind: 'deny', note: note.trim() } : { kind: 'deny' })}
          >
            Deny
          </button>
        </span>
      </div>
    </div>
  )
}

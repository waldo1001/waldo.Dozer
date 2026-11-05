import { useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import { Markdown } from '../Markdown'
import type { ChatItem } from '../model'
import { buildKeepPlanning, buildPlanApproval, findPlanText } from './plan'
import './pickers.css'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  items: ChatItem[]
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

function resolvedLabel(answer: PermissionAnswer | null, active: boolean): { text: string; tone: string } {
  if (answer === null) return active ? { text: '', tone: '' } : { text: 'Not answered', tone: 'muted' }
  return answer.kind === 'deny' ? { text: 'Kept planning', tone: 'denied' } : { text: 'Plan approved', tone: 'allowed' }
}

/** `ExitPlanMode` as a card: the plan as markdown, "Approve" (allow) and "Keep planning" (deny with a note). */
export function PlanCard({ request, answer, items, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const [feedback, setFeedback] = useState('')
  const [open, setOpen] = useState(false)
  const plan = findPlanText(items, request)
  const body = plan !== null ? <Markdown text={plan} /> : <p className="plan-missing">Claude did not include the plan text in this request. Its plan is in the messages above.</p>

  if (answer !== null || !active || readOnly) {
    const { text, tone } = resolvedLabel(answer, active)
    return (
      <div className={`permission resolved plan-card ${tone}`}>
        <span className="permission-state">{text || 'Not answered'}</span>
        <span className="permission-tool">Plan</span>
        <button type="button" className="disclosure small" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="chevron" aria-hidden="true" />
          <span>{open ? 'Hide plan' : 'Show plan'}</span>
        </button>
        {open && <div className="plan-body resolved-body">{body}</div>}
      </div>
    )
  }

  return (
    <div className="permission pending plan-card" role="group" aria-label="Plan approval">
      <div className="permission-title">
        Claude has a plan and wants to <strong>leave plan mode</strong>
      </div>
      <div className="plan-body">{body}</div>
      <div className="permission-actions">
        <button type="button" className="btn primary" onClick={() => onAnswer(request.id, buildPlanApproval(request.input))}>
          Approve
        </button>
        <span className="permission-deny">
          <input
            type="text"
            value={feedback}
            placeholder="What should change? (optional)"
            aria-label="Feedback for Claude when it keeps planning"
            onChange={(event) => setFeedback(event.target.value)}
          />
          <button type="button" className="btn" onClick={() => onAnswer(request.id, buildKeepPlanning(feedback))}>
            Keep planning
          </button>
        </span>
      </div>
    </div>
  )
}

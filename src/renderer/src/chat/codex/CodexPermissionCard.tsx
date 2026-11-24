import { useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import { codexAnsweredLabel, codexCardView } from './codexCardView'
import './codex.css'

interface Props {
  request: PermissionRequest
  answer: PermissionAnswer | null
  /** False once the session stopped running: an unanswered card can no longer be answered. */
  active: boolean
  readOnly: boolean
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

/** Slice 68c, B12.4 (slice 73b: and an MCP call; 78b: and a nested-session start): the card for a Codex command, file-change, MCP-call or nested-session start approval. Four buttons (two for a start card), no note box (Codex receives no text with a decline, P18). */
export function CodexPermissionCard({ request, answer, active, readOnly, onAnswer }: Props): React.JSX.Element {
  const [changes, setChanges] = useState(false)
  const view = codexCardView(request)

  if (answer !== null || !active || readOnly) {
    const tone = answer === null ? 'muted' : answer.kind === 'deny' || answer.kind === 'stop' ? 'denied' : 'allowed'
    const summary = view.command ?? (view.prompt !== null ? view.prompt.replace(/\s+/g, ' ').slice(0, 120) : view.params !== null ? view.params.replace(/\s+/g, ' ').slice(0, 120) : view.files.map((f) => f.path).join(', '))
    return (
      <div className={`permission resolved codex-card ${tone}`}>
        <span className="permission-state">{answer !== null ? codexAnsweredLabel(answer, request) : 'Not answered'}</span>
        <span className="permission-tool">{view.title}</span>
        <span className="permission-summary">{summary}</span>
      </div>
    )
  }

  return (
    <div className="permission pending codex-card" role="group" aria-label={view.title}>
      <div className="permission-title">{view.title}</div>
      {view.description !== null && <div className="permission-note">{view.description}</div>}
      {view.command !== null && <pre className="permission-command">{view.command}</pre>}
      {view.prompt !== null && <pre className="permission-input codex-params">{view.prompt}</pre>}
      {view.params !== null && <pre className="permission-input codex-params">{view.params}</pre>}
      {view.files.length > 0 && (
        <ul className="codex-files">
          {view.files.map((file, index) => (
            <li key={`${file.path}:${index}`}>
              <code>{file.path}</code> <span className="muted small">{file.kind}</span>
            </li>
          ))}
        </ul>
      )}
      {view.files.some((f) => f.diff !== '') && (
        <>
          <button type="button" className="disclosure small" aria-expanded={changes} onClick={() => setChanges(!changes)}>
            <span className="chevron" aria-hidden="true" />
            <span>Show changes</span>
          </button>
          {changes && (
            <pre className="permission-input codex-diff">
              {view.files
                .filter((f) => f.diff !== '')
                .map((f) => `${f.path}\n${f.diff}`)
                .join('\n\n')}
            </pre>
          )}
        </>
      )}
      {view.reason && <div className="permission-note">{view.reason}</div>}
      <div className="permission-actions">
        {view.buttons.map((button) => (
          <button key={button.label} type="button" className={`btn${button.tone === 'plain' ? '' : ` ${button.tone}`}`} onClick={() => onAnswer(request.id, button.answer)}>
            {button.label}
          </button>
        ))}
      </div>
    </div>
  )
}

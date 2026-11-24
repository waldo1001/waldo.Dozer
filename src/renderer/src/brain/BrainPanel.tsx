import { footText, kindClass } from './BrainCard'
import { metaLine, RUNTIME_COLOR, type BrainModelInput, type BrainNeuron } from './model'

export interface BrainPanelHandlers {
  onClose(): void
  onAnswer(choice: 'allow' | 'deny'): void
  onOpenSession(id: string): void
}

/** B7.3: the side panel, 340 px, right. Allow and Deny only for a pending permission; a question has its text and Open session. */
export function BrainPanel({ neuron, model, waiting, light, answerError, handlers }: { neuron: BrainNeuron; model: BrainModelInput; waiting: ReadonlySet<string>; light: boolean; answerError: string | null; handlers: BrainPanelHandlers }): React.JSX.Element {
  const attention = neuron.kind !== 'Last output'
  return (
    <aside className="brain-panel" aria-label={`Agent ${neuron.title}`}>
      <div className="brain-panel-head">
        <span className="brain-dot brain-dot-lg" style={{ background: RUNTIME_COLOR[neuron.runtime][light ? 'light' : 'dark'] }} />
        <h2>{neuron.title}</h2>
        <button type="button" className="brain-round" aria-label="Close agent" onClick={handlers.onClose}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M3 3l8 8M11 3l-8 8" />
          </svg>
        </button>
      </div>
      <div className="brain-muted">{metaLine(neuron)}</div>
      <div className={attention ? 'brain-block brain-block-amber' : 'brain-block'}>
        <div className={kindClass(neuron)}>{neuron.kind}</div>
        <div className="brain-text">{neuron.text}</div>
        {neuron.requestId !== null ? (
          <div className="brain-actions">
            <button type="button" className="brain-allow" onClick={() => handlers.onAnswer('allow')}>
              Allow
            </button>
            <button type="button" className="brain-deny" onClick={() => handlers.onAnswer('deny')}>
              Deny
            </button>
          </div>
        ) : null}
        {answerError !== null ? (
          <div className="brain-error" role="alert">
            {`Could not answer: ${answerError}`}
          </div>
        ) : null}
      </div>
      <div className="brain-muted">{footText(neuron, model, waiting)}</div>
      <div className="brain-actions">
        <button type="button" className="brain-open" onClick={() => handlers.onOpenSession(neuron.id)}>
          Open session
        </button>
      </div>
    </aside>
  )
}

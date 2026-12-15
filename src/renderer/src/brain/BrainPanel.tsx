import { linkNotes, metaLine, tokensLabel, type BrainModelInput, type BrainNeuron } from './model'

export interface BrainPanelHandlers {
  onClose(): void
  onOpenSession(id: string): void
}

/** The text under the neuron: `<n>k tokens` or `tokens: not reported`, then the link list (B7.2). */
export function footText(n: BrainNeuron, model: BrainModelInput, waiting: ReadonlySet<string>): string {
  const links = linkNotes(model, n.id, waiting)
  return [tokensLabel(n.tokens), ...links].join(' · ')
}

export function kindClass(n: BrainNeuron): string {
  return n.kind === 'Last output' ? 'brain-kind' : 'brain-kind brain-kind-amber'
}

/** Slice 105b B4: the side panel, 480 px, right: head, meta, foot text with Open session, and the agent's live chat (`chat`). The dot is the runtime colour of the theme (slice 178). */
export function BrainPanel({ neuron, model, waiting, chat, handlers }: { neuron: BrainNeuron; model: BrainModelInput; waiting: ReadonlySet<string>; chat?: React.ReactNode; handlers: BrainPanelHandlers }): React.JSX.Element {
  return (
    <aside className="brain-panel" aria-label={`Agent ${neuron.title}`}>
      <div className="brain-panel-head">
        <span className="brain-dot brain-dot-lg" style={{ background: `var(--rt-${neuron.runtime})` }} />
        <h2>{neuron.title}</h2>
        <button type="button" className="brain-round" aria-label="Close agent" onClick={handlers.onClose}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M3 3l8 8M11 3l-8 8" />
          </svg>
        </button>
      </div>
      <div className="brain-muted">{metaLine(neuron)}</div>
      <div className="brain-panel-foot">
        <div className="brain-muted">{footText(neuron, model, waiting)}</div>
        <button type="button" className="brain-open" onClick={() => handlers.onOpenSession(neuron.id)}>
          Open session
        </button>
      </div>
      <div className="brain-panel-chat">{chat}</div>
    </aside>
  )
}

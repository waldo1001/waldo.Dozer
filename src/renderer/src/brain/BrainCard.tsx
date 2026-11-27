import { linkNotes, metaLine, RUNTIME_COLOR, tokensLabel, type BrainModelInput, type BrainNeuron } from './model'

/** The text under the neuron: `<n>k tokens` or `tokens: not reported`, then the link list (B7.2). */
export function footText(n: BrainNeuron, model: BrainModelInput, waiting: ReadonlySet<string>): string {
  const links = linkNotes(model, n.id, waiting)
  return [tokensLabel(n.tokens), ...links].join(' · ')
}

export function kindClass(n: BrainNeuron): string {
  return n.kind === 'Last output' ? 'brain-kind' : 'brain-kind brain-kind-amber'
}

/** B7.2: the hover card, 300 px, never takes the pointer. */
export function BrainCard({ neuron, model, waiting, light, x, y }: { neuron: BrainNeuron; model: BrainModelInput; waiting: ReadonlySet<string>; light: boolean; x: number; y: number }): React.JSX.Element {
  return (
    <div className="brain-card" style={{ left: x, top: y }} role="tooltip">
      <div className="brain-card-head">
        <span className="brain-dot" style={{ background: RUNTIME_COLOR[neuron.runtime][light ? 'light' : 'dark'] }} />
        <span className="brain-card-title">{neuron.title}</span>
      </div>
      <div className="brain-muted">{metaLine(neuron)}</div>
      <div className={kindClass(neuron)}>{neuron.kind}</div>
      <div className="brain-text">{neuron.text}</div>
      <div className="brain-muted">{`${footText(neuron, model, waiting)} · click to open`}</div>
    </div>
  )
}

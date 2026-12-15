import { kindClass } from './BrainCard'
import { metaLine, tokensLabel, type BrainModelInput, type BrainNeuron } from './model'

export type DetailLevel = 0 | 1 | 2 | 3

/** B3.6: the text lines of a tag per level. Level 0: none; 1: title; 2: plus meta and tokens; 3: plus kind and text. */
export function tagLines(n: BrainNeuron, level: DetailLevel): string[] {
  if (level === 0) return []
  const lines = [n.look === 'waiting' ? `${n.title} · needs you` : n.title]
  if (level >= 2) lines.push(`${metaLine(n)} · ${tokensLabel(n.tokens)}`)
  if (level >= 3) lines.push(n.kind, n.text)
  return lines
}

/**
 * B3: one text tag under each neuron from 1.5x zoom. Text, not canvas, so it stays sharp at any zoom; the screen's frame loop
 * positions every `[data-tag]` from the neuron's screen point.
 */
export function BrainTags({ model, level }: { model: BrainModelInput; level: DetailLevel }): React.JSX.Element | null {
  if (level === 0) return null
  return (
    <>
      {model.neurons.map((n) => (
        <div key={n.id} className="brain-tag" data-tag={n.id} aria-hidden="true">
          <div className={n.look === 'waiting' ? 'brain-tag-title brain-tag-wait' : 'brain-tag-title'}>{tagLines(n, 1)[0]}</div>
          {level >= 2 ? <div className="brain-tag-meta">{`${metaLine(n)} · ${tokensLabel(n.tokens)}`}</div> : null}
          {level >= 3 ? <div className={`${kindClass(n)} brain-tag-kind`}>{n.kind}</div> : null}
          {level >= 3 ? <div className="brain-tag-text">{n.text}</div> : null}
        </div>
      ))}
    </>
  )
}

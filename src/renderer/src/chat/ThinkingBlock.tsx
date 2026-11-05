import { useState } from 'react'

/** Reasoning text, collapsed by default. Plain text, not markdown: it is scratch work, not the answer. */
export function ThinkingBlock({ text, streaming }: { text: string; streaming: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="thinking">
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="chevron" aria-hidden="true" />
        <span>{streaming ? 'Thinking…' : 'Thought'}</span>
      </button>
      {open && <div className="thinking-text">{text}</div>}
    </div>
  )
}

import { forwardRef } from 'react'

/** Slice 150b (P5): the grey suggestion in the empty message field, followed by a small Tab keycap. Decoration only: the textarea carries the description. */
export const ComposerGhost = forwardRef<HTMLDivElement, { text: string }>(function ComposerGhost({ text }, ref) {
  return (
    <div className="composer-ghost" aria-hidden="true" ref={ref}>
      <span className="cg-text">{text}</span>
      <kbd className="cg-key">Tab</kbd>
    </div>
  )
})

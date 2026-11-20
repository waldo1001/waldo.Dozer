import { UiIcon } from '../../icons/UiIcon'

export interface PreviewHeadProps {
  pathText: string
  pathTitle: string
  outside: boolean
  actions: boolean
  openable: boolean
  openRefusedReason: string | null
  markdown: boolean
  showSource: boolean
  onBack(): void
  onOpen(): void
  onReveal(): void
  onToggleSource(): void
}

/** Slice 93b B5: the single head line of a file preview: back, path, then Open / Show in Finder / Source as icon buttons. */
export function PreviewHead(p: PreviewHeadProps): React.JSX.Element {
  const sourceLabel = p.showSource ? 'Show preview' : 'Show source'
  const openTitle = p.openRefusedReason ?? 'Open in the default app'
  return (
    <div className="fp-head">
      <button className="po-button icon" aria-label="Back" title="Back" onClick={p.onBack}>
        <UiIcon name="back" />
      </button>
      <span className="fp-path" title={p.pathTitle}>
        {p.pathText}
      </span>
      {p.outside && <span className="fp-tag">outside project</span>}
      {p.actions && (
        <>
          <button className="po-button icon" disabled={!p.openable} aria-label="Open" title={openTitle} onClick={p.onOpen}>
            <UiIcon name="open" />
          </button>
          <button className="po-button icon" aria-label="Show in Finder" title="Show in Finder" onClick={p.onReveal}>
            <UiIcon name="reveal" />
          </button>
          {p.markdown && (
            <button className="po-button icon" aria-pressed={p.showSource} aria-label={sourceLabel} title={sourceLabel} onClick={p.onToggleSource}>
              <UiIcon name="source" />
            </button>
          )}
        </>
      )}
    </div>
  )
}

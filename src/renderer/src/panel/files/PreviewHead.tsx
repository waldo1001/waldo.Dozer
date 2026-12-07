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
  /** Slice 122e (P22): the text of `offTitle()` while the window shows a host; Open and Show in Finder are then disabled with it as their title. */
  offTitle?: string | null
  /** Slice 153b: the editor is open; the head then shows Save and Cancel instead of the icon buttons. */
  editing: boolean
  /** The pencil's title when it is disabled; `null` = the file can be edited. */
  editReason: string | null
  dirty: boolean
  canSave: boolean
  onEdit(): void
  onSave(): void
  onCancel(): void
}

/** Slice 93b B5: the single head line of a file preview: back, path, then Open / Show in Finder / Edit / Source as icon buttons; while editing (slice 153b) Save and Cancel. */
export function PreviewHead(p: PreviewHeadProps): React.JSX.Element {
  const sourceLabel = p.showSource ? 'Show preview' : 'Show source'
  const off = p.offTitle ?? null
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
      {p.editing && p.dirty && <span className="fp-tag">unsaved</span>}
      {p.editing && (
        <>
          <button className="po-button" disabled={!p.canSave} onClick={p.onSave}>
            Save
          </button>
          <button className="po-button" onClick={p.onCancel}>
            Cancel
          </button>
        </>
      )}
      {!p.editing && p.actions && (
        <>
          <button className="po-button icon" disabled={!p.openable || off !== null} aria-label="Open" title={off ?? openTitle} onClick={p.onOpen}>
            <UiIcon name="open" />
          </button>
          <button className="po-button icon" disabled={off !== null} aria-label="Show in Finder" title={off ?? 'Show in Finder'} onClick={p.onReveal}>
            <UiIcon name="reveal" />
          </button>
          <button className="po-button icon" disabled={off !== null || p.editReason !== null} aria-label="Edit" title={off ?? p.editReason ?? 'Edit this file'} onClick={p.onEdit}>
            <UiIcon name="edit" />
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

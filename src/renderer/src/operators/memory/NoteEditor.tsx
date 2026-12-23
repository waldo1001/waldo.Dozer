import { FileEditor } from '../../panel/files/FileEditor'

export interface NoteEditorViewProps {
  draft: string
  saving: boolean
  /** The note changed on disk since the editor opened (B7.5, P15). */
  conflict: boolean
  error: string | null
  onChange(text: string): void
  onSave(): void
  onCancel(): void
  onReload(): void
  onOverwrite(): void
}

/** Slice 211b (B7.5): the editor of a note: `FileEditor`, `Save` and `Cancel`, and the bar of a note that changed meanwhile. */
export function NoteEditorView(p: NoteEditorViewProps): React.JSX.Element {
  return (
    <div className="mem-editor">
      {p.conflict && (
        <div className="mem-bar">
          <span>This note changed on disk.</span>
          <button type="button" className="button" disabled={p.saving} onClick={p.onReload}>
            Reload
          </button>
          <button type="button" className="button" disabled={p.saving} onClick={p.onOverwrite}>
            Overwrite
          </button>
        </div>
      )}
      {p.error !== null && <p className="form-error">{p.error}</p>}
      <div className="mem-editor-box">
        <FileEditor value={p.draft} scrollTop={0} disabled={p.saving} onChange={p.onChange} onScroll={() => undefined} onSave={p.onSave} onCancel={p.onCancel} />
      </div>
      <div className="form-actions left">
        <button type="button" className="button primary" disabled={p.saving} onClick={p.onSave}>
          Save
        </button>
        <button type="button" className="button" disabled={p.saving} onClick={p.onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

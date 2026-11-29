import { useEffect, useState } from 'react'
import type { RemoteFolderList } from '../../../shared/contracts'
import { api } from '../lib/api'
import { pickerRows } from './folderPickerModel'
import { errorText } from './useRemote'
import './folderPicker.css'

/**
 * Slice 122e, B5.1: the folders of the host's disk, inside the New session dialog while the window shows a host. `start` is the typed path
 * (or null: the host's home). All buttons are `type="button"`: the picker lives inside the dialog's form.
 */
export function RemoteFolderPicker({ start, onChoose, onCancel }: { start: string | null; onChoose(path: string): void; onCancel(): void }): React.JSX.Element {
  const [list, setList] = useState<RemoteFolderList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(start)

  useEffect(() => {
    let current = true
    setError(null)
    api.sessions.listFolders(target).then(
      (next) => {
        if (current) setList(next)
      },
      (caught: unknown) => {
        if (!current) return
        // A typed path that is not there falls back to the home once; any other failure stays on the list that is shown.
        if (target !== null && list === null) setTarget(null)
        else setError(errorText(caught))
      }
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  const view = list ? pickerRows(list) : null
  return (
    <div className="rfp" aria-label="Folders on the host">
      <div className="rfp-path" title={list?.path ?? ''}>
        {list?.path ?? 'Loading…'}
      </div>
      {error && <p className="ns-error">{error}</p>}
      <ul className="rfp-list">
        {view?.rows.map((row) => (
          <li key={row.key}>
            <button type="button" className="rfp-row" onClick={() => setTarget(row.path)}>
              <span>{row.label}</span>
              {row.repo && <span className="rfp-repo">repo</span>}
            </button>
          </li>
        ))}
      </ul>
      {view?.note && <p className="rfp-note">{view.note}</p>}
      <div className="ov-actions">
        <button type="button" className="ov-button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="ov-button primary" disabled={list === null} onClick={() => list && onChoose(list.path)}>
          Choose this folder
        </button>
      </div>
    </div>
  )
}

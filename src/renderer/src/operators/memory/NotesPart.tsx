import { useEffect, useMemo, useState } from 'react'
import type { OperatorId, OperatorMemory } from '../../../../shared/contracts'
import type { PathRef } from '../../../../shared/chatPaths'
import { DocLinkContext } from '../../chat/docLink'
import { Markdown } from '../../chat/Markdown'
import { UiIcon } from '../../icons/UiIcon'
import { api } from '../../lib/api'
import { friendlyError } from '../../shell/errors'
import { NoteEditorView } from './NoteEditor'
import { NOTES_VIRTUAL_DIR, afterRenameResult, counterText, isNotLoaded, newNoteRequest, noteFileOfRef, notesNewestFirst, problemWithNewTitle, problemWithNoteText, resultError, whenText } from './model'

interface Detail {
  file: string
  title: string
  text: string
  version: string
}

type EditState = {
  file: string | null
  title: string
  draft: string
  version: string | null
  conflict: boolean
  saving: boolean
  error: string | null
}
type TitleState = {
  purpose: 'new' | 'rename'
  value: string
  error: string | null
  saving: boolean
}

/** Slice 211b (B7.5): the Notes part: the counter, the list, the selected note rendered, and the editor, the title form and the removed notes. */
export function NotesPart({ operatorId, memory, initialFile = null }: { operatorId: OperatorId; memory: OperatorMemory; /** Slice 211c: the note a click on the Brainmap opened. */ initialFile?: string | null }): React.JSX.Element {
  const notes = useMemo(() => notesNewestFirst(memory.notes), [memory.notes])
  const [chosen, setChosen] = useState<string | null>(initialFile)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [edit, setEdit] = useState<EditState | null>(null)
  const [titleForm, setTitleForm] = useState<TitleState | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const selectedNote = notes.find((n) => n.file === chosen) ?? notes[0] ?? null
  const selected = selectedNote?.file ?? null
  const selectedChangedAt = selectedNote?.changedAt ?? null
  const reading = edit === null

  // The selected note is read again when its file changes on disk; not while the editor holds a version.
  useEffect(() => {
    if (selected === null || !reading) return undefined
    let live = true
    api.operators.noteRead(operatorId, selected).then(
      (result) => {
        if (!live) return
        if (result.ok) {
          setDetail({
            file: selected,
            title: result.title,
            text: result.text,
            version: result.version
          })
          setDetailError(null)
        } else {
          setDetailError(resultError(result))
        }
      },
      (e: unknown) => {
        if (live) setDetailError(friendlyError(e))
      }
    )
    return () => {
      live = false
    }
  }, [operatorId, selected, selectedChangedAt, reading])

  const shown = detail !== null && detail.file === selected ? detail : null
  const docLink = useMemo(
    () => ({
      fileDir: NOTES_VIRTUAL_DIR,
      open: (ref: PathRef): void => {
        const file = noteFileOfRef(ref)
        if (file !== null && notes.some((n) => n.file === file)) setChosen(file)
      }
    }),
    [notes]
  )

  const choose = (file: string): void => {
    if (edit !== null || titleForm !== null) return
    setActionError(null)
    setChosen(file)
  }

  const startEdit = (): void => {
    if (shown === null) return
    setActionError(null)
    setEdit({
      file: shown.file,
      title: shown.title,
      draft: shown.text,
      version: shown.version,
      conflict: false,
      saving: false,
      error: null
    })
  }

  const save = (overwrite: boolean): void => {
    if (edit === null) return
    const tooLong = problemWithNoteText(edit.draft)
    if (tooLong !== null) {
      setEdit({ ...edit, error: tooLong })
      return
    }
    const sent = edit
    setEdit({ ...sent, saving: true, error: null })
    const request =
      sent.file === null || sent.version === null
        ? newNoteRequest(sent.title, sent.draft)
        : {
            file: sent.file,
            title: sent.title,
            text: sent.draft,
            base: { version: sent.version, overwrite }
          }
    api.operators.noteSave(operatorId, request).then(
      (result) => {
        if (result.ok) {
          setEdit(null)
          setDetail(null)
          setChosen(result.file)
        } else if ('reason' in result) {
          setEdit({ ...sent, saving: false, conflict: true, error: null })
        } else {
          setEdit({ ...sent, saving: false, error: result.error })
        }
      },
      (e: unknown) => setEdit({ ...sent, saving: false, error: friendlyError(e) })
    )
  }

  const reload = (): void => {
    if (edit === null || edit.file === null) return
    const sent = edit
    setEdit({ ...sent, saving: true })
    api.operators.noteRead(operatorId, sent.file as string).then(
      (result) => {
        if (result.ok)
          setEdit({
            ...sent,
            draft: result.text,
            version: result.version,
            conflict: false,
            saving: false,
            error: null
          })
        else setEdit({ ...sent, saving: false, error: resultError(result) })
      },
      (e: unknown) => setEdit({ ...sent, saving: false, error: friendlyError(e) })
    )
  }

  const submitTitle = (): void => {
    if (titleForm === null) return
    const form = titleForm
    const title = form.value.trim()
    if (form.purpose === 'new') {
      const problem = problemWithNewTitle(title, notes)
      if (problem !== null) {
        setTitleForm({ ...form, error: problem })
        return
      }
      setTitleForm(null)
      setEdit({
        file: null,
        title,
        draft: '',
        version: null,
        conflict: false,
        saving: false,
        error: null
      })
      return
    }
    if (shown === null) return
    if (title === shown.title) {
      setTitleForm(null)
      return
    }
    const problem = problemWithNewTitle(title, notes, shown.file)
    if (problem !== null) {
      setTitleForm({ ...form, error: problem })
      return
    }
    setTitleForm({ ...form, saving: true, error: null })
    api.operators
      .noteSave(operatorId, {
        file: shown.file,
        title,
        text: shown.text,
        base: { version: shown.version }
      })
      .then(
        (result) => {
          if (result.ok) {
            setTitleForm(null)
            setDetail(null)
            setChosen(result.file)
          } else {
            setTitleForm({
              ...form,
              saving: false,
              error: resultError(result)
            })
            if (afterRenameResult(result) === 'reread') reread(shown.file)
          }
        },
        (e: unknown) => setTitleForm({ ...form, saving: false, error: friendlyError(e) })
      )
  }

  // Slice 219b (B5): after a Rename met a changed note, show the new text at once, with the version the next Rename needs.
  const reread = (file: string): void => {
    api.operators.noteRead(operatorId, file).then(
      (result) => {
        if (result.ok) {
          setDetail({ file, title: result.title, text: result.text, version: result.version })
          setDetailError(null)
        } else setDetailError(resultError(result))
      },
      (e: unknown) => setDetailError(friendlyError(e))
    )
  }

  const remove = (): void => {
    if (shown === null) return
    setActionError(null)
    api.operators.noteRemove(operatorId, shown.file).then(
      (result) => {
        if (result.ok) {
          setChosen(null)
          setDetail(null)
        } else setActionError(resultError(result))
      },
      (e: unknown) => setActionError(friendlyError(e))
    )
  }

  const restore = (removedFile: string): void => {
    setActionError(null)
    api.operators.noteRestore(operatorId, removedFile).then(
      (result) => {
        if (result.ok) {
          setDetail(null)
          setChosen(result.file)
        } else setActionError(resultError(result))
      },
      (e: unknown) => setActionError(friendlyError(e))
    )
  }

  const busy = edit !== null || titleForm !== null

  return (
    <div className="mem-notes">
      <div className="mem-notes-top">
        <span className="muted">{counterText(memory)}</span>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() =>
            setTitleForm({
              purpose: 'new',
              value: '',
              error: null,
              saving: false
            })
          }
        >
          New note
        </button>
      </div>
      <div className="mem-notes-body">
        <div className="mem-list">
          {notes.length === 0 ? (
            <p className="muted">No notes yet. Your operator writes them as it learns, or add one yourself.</p>
          ) : (
            <ul className="mem-note-list">
              {notes.map((n) => (
                <li key={n.file}>
                  <button
                    type="button"
                    className={n.file === selected ? 'mem-note on' : 'mem-note'}
                    aria-current={n.file === selected}
                    disabled={busy && n.file !== selected}
                    onClick={() => choose(n.file)}
                  >
                    <span className="mem-note-title">{n.title}</span>
                    {isNotLoaded(n) && <span className="mem-pill">not loaded</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {memory.removed.length > 0 && (
            <details className="mem-fold">
              <summary>{`Removed notes (${memory.removed.length})`}</summary>
              <ul className="mem-items">
                {memory.removed.map((r) => (
                  <li key={r.file} className="mem-item">
                    <span className="mem-item-name">{r.title}</span>
                    <span className="muted small">{whenText(r.removedAt)}</span>
                    <button type="button" className="button" disabled={busy} onClick={() => restore(r.file)}>
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="mem-detail">
          {actionError !== null && <p className="form-error">{actionError}</p>}
          {titleForm !== null ? (
            <form
              className="mem-title-form"
              onSubmit={(e) => {
                e.preventDefault()
                submitTitle()
              }}
            >
              <label className="field">
                <span className="label">{titleForm.purpose === 'new' ? 'Title of the new note' : 'New title'}</span>
                <input
                  autoFocus
                  value={titleForm.value}
                  disabled={titleForm.saving}
                  onChange={(e) =>
                    setTitleForm({
                      ...titleForm,
                      value: e.target.value,
                      error: null
                    })
                  }
                />
              </label>
              {titleForm.error !== null && <p className="form-error">{titleForm.error}</p>}
              <div className="form-actions left">
                <button type="submit" className="button primary" disabled={titleForm.saving}>
                  Save
                </button>
                <button type="button" className="button" disabled={titleForm.saving} onClick={() => setTitleForm(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : edit !== null ? (
            <>
              <h2 className="mem-title">{edit.title}</h2>
              <NoteEditorView
                draft={edit.draft}
                saving={edit.saving}
                conflict={edit.conflict}
                error={edit.error}
                onChange={(draft) => setEdit({ ...edit, draft, error: null })}
                onSave={() => save(false)}
                onCancel={() => setEdit(null)}
                onReload={reload}
                onOverwrite={() => save(true)}
              />
            </>
          ) : shown !== null ? (
            <>
              <div className="mem-detail-head">
                <h2 className="mem-title">{shown.title}</h2>
                <div className="mem-actions">
                  <button type="button" className="po-button icon" aria-label="Edit note" title="Edit note" onClick={startEdit}>
                    <UiIcon name="edit" />
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setActionError(null)
                      setTitleForm({
                        purpose: 'rename',
                        value: shown.title,
                        error: null,
                        saving: false
                      })
                    }}
                  >
                    Rename
                  </button>
                  <button type="button" className="button" onClick={remove}>
                    Remove
                  </button>
                </div>
              </div>
              <div className="mem-text">
                <DocLinkContext.Provider value={docLink}>
                  <Markdown text={shown.text} />
                </DocLinkContext.Provider>
              </div>
            </>
          ) : detailError !== null ? (
            <p className="form-error">{detailError}</p>
          ) : selected !== null ? (
            <p className="muted">Loading...</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

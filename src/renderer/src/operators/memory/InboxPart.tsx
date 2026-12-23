import { useState } from 'react'
import type { InboxItem, OperatorId } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { useRemote } from '../../remote/useRemote'
import { friendlyError } from '../../shell/errors'
import { fileDropReason } from '../remote/model'
import { inboxLabel, resultError, sendDroppedFile } from './model'

export interface InboxPartProps {
  operatorId: OperatorId
  operatorName: string
  inbox: readonly InboxItem[]
  filed: readonly InboxItem[]
  filedCount: number
}

type Preview =
  | { name: string; done: boolean; state: 'loading' }
  | { name: string; done: boolean; state: 'text'; text: string }
  | { name: string; done: boolean; state: 'other' }
  | { name: string; done: boolean; state: 'error'; error: string }

function ItemRow({ item, open, onOpen, children }: { item: InboxItem; open: boolean; onOpen(): void; children?: React.ReactNode }): React.JSX.Element {
  return (
    <li className="mem-item col">
      <button type="button" className="mem-item-btn" aria-expanded={open} onClick={onOpen}>
        <span className="mem-item-name">{item.name}</span>
        <span className="muted small">{inboxLabel(item)}</span>
      </button>
      {children}
    </li>
  )
}

/** Slice 211b (B7.7): the inbox: a box that takes typed text and dropped files, the waiting items with a preview, and the filed ones. */
export function InboxPart({ operatorId, operatorName, inbox, filed, filedCount }: InboxPartProps): React.JSX.Element {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  // Slice 215b (B2.3): a file cannot cross to another Mac; typed text can.
  const { status } = useRemote()
  const dropOff = fileDropReason(status.showsHost, status.name)

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setError(await work())
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const add = (): void => {
    if (text.trim() === '') {
      setError('Type something first.')
      return
    }
    void run(async () => {
      const result = await api.operators.inboxAddText(operatorId, text)
      if (result.ok) setText('')
      return resultError(result)
    })
  }

  const drop = (files: FileList | null): void => {
    if (dropOff !== null || files === null || files.length === 0) return
    const list = Array.from(files)
    void run(async () => {
      for (const file of list) {
        const problem = await sendDroppedFile(file, (f) => api.operators.inboxAddFile(operatorId, f))
        if (problem !== null) return problem
      }
      return null
    })
  }

  const toggle = (item: InboxItem, done: boolean): void => {
    if (preview !== null && preview.name === item.name && preview.done === done) {
      setPreview(null)
      return
    }
    setPreview({ name: item.name, done, state: 'loading' })
    api.operators.inboxRead(operatorId, item.name, done).then(
      (result) => {
        const next: Preview = !result.ok
          ? {
              name: item.name,
              done,
              state: 'error',
              error: resultError(result) ?? ''
            }
          : result.kind === 'text'
            ? { name: item.name, done, state: 'text', text: result.text }
            : { name: item.name, done, state: 'other' }
        setPreview((current) => (current !== null && current.name === item.name && current.done === done ? next : current))
      },
      (e: unknown) =>
        setPreview({
          name: item.name,
          done,
          state: 'error',
          error: friendlyError(e)
        })
    )
  }

  const previewOf = (item: InboxItem, done: boolean): React.JSX.Element | null => {
    if (preview === null || preview.name !== item.name || preview.done !== done) return null
    if (preview.state === 'loading') return <p className="muted small">Loading...</p>
    if (preview.state === 'error') return <p className="form-error">{preview.error}</p>
    if (preview.state === 'other') return <p className="muted">This file has no preview.</p>
    return <pre className="mem-preview">{preview.text}</pre>
  }

  return (
    <div className="mem-inbox">
      <div
        className={dropOff === null ? 'mem-drop' : 'mem-drop off'}
        title={dropOff ?? undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          drop(e.dataTransfer.files)
        }}
      >
        <textarea
          rows={4}
          value={text}
          disabled={busy}
          aria-label={`Add to the inbox of ${operatorName}`}
          placeholder={dropOff === null ? `Drop a file here or type something for ${operatorName}` : `Type something for ${operatorName}`}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
        />
        <div className="form-actions left">
          <button type="button" className="button primary" disabled={busy} onClick={add}>
            Add
          </button>
        </div>
      </div>
      {error !== null && <p className="form-error">{error}</p>}
      {inbox.length === 0 ? (
        <p className="muted">Nothing waiting.</p>
      ) : (
        <ul className="mem-items">
          {inbox.map((item) => (
            <ItemRow key={item.name} item={item} open={preview?.name === item.name && !preview.done} onOpen={() => toggle(item, false)}>
              {previewOf(item, false)}
            </ItemRow>
          ))}
        </ul>
      )}
      {filedCount > 0 && (
        <details className="mem-fold">
          <summary>{`Filed (${filedCount})`}</summary>
          <ul className="mem-items">
            {filed.map((item) => (
              <ItemRow key={item.name} item={item} open={preview?.name === item.name && preview.done} onOpen={() => toggle(item, true)}>
                {previewOf(item, true)}
              </ItemRow>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef } from 'react'
import type { SessionStatus, WaitingKind } from '../../../shared/contracts'
import { draftStore, submitDraft, type SendFn } from './drafts'
import { formatBytes } from './format'
import { KindIcon, PaperclipIcon } from './KindIcon'
import { StopButton } from './StopButton'
import { useDraft } from './useDraft'
import type { AttachmentsApi } from './useAttachments'

interface Props {
  /** Slice 32: the key of this chat's draft (its session id). Every read and write of the draft goes through it. */
  draftKey: string
  status: SessionStatus
  waitingKind: WaitingKind | null
  attachments: AttachmentsApi
  onSend: SendFn
  onStop: () => void
  /** Decision 76: the placeholder while the session is empty ("What should Claude do?"); default text otherwise. */
  placeholder?: string
  /** Focus the field when it appears (a session just created empty). */
  autoFocus?: boolean
  /** Slice 21b (B10): false in the unfocused pane of a split: no Cmd+Shift+A listener (default true). */
  shortcutsActive?: boolean
}

/**
 * Enter sends, Shift+Enter inserts a newline, Cmd+Enter also sends. Disabled, with the reason as placeholder,
 * while a permission card waits. Files are added with the paperclip or Cmd+Shift+A (native picker), by dropping them
 * on the pane, or by pasting (decision 79, see `useAttachments`).
 */
export function Composer({ draftKey, status, waitingKind, attachments, onSend, onStop, placeholder, autoFocus = false, shortcutsActive = true }: Props): React.JSX.Element {
  const draft = useDraft(draftKey)
  const text = draft.text
  const area = useRef<HTMLTextAreaElement>(null)
  const blocked = waitingKind === 'permission'
  const canSend = !blocked && (text.trim().length > 0 || attachments.items.length > 0)

  useEffect(() => {
    if (autoFocus && shortcutsActive) area.current?.focus()
  }, [autoFocus, shortcutsActive])

  // B8: coming back to a chat with a draft puts the caret where it was and the focus in the field. Mount only.
  useEffect(() => {
    const el = area.current
    const kept = draftStore.get(draftKey)
    if (!el || !shortcutsActive || (kept.text === '' && kept.attachments.length === 0)) return
    if (kept.selection) el.setSelectionRange(kept.selection.start, kept.selection.end)
    el.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text])

  const { pick } = attachments
  useEffect(() => {
    if (blocked || !shortcutsActive) return
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.code === 'KeyA') {
        event.preventDefault()
        void pick()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [blocked, shortcutsActive, pick])

  function send(): void {
    if (!canSend) return
    void submitDraft(draftStore, draftKey, onSend)
    attachments.clear()
  }

  return (
    <div className={`composer${blocked ? ' blocked' : ''}`}>
      {attachments.items.length > 0 && (
        <ul className="attachment-chips" aria-label="Attachments">
          {attachments.items.map((item, index) => (
            <li key={item.id} className="chip" title={attachments.delivery[index] === 'path' ? 'Sent as a path Claude can read' : item.name}>
              <KindIcon kind={item.kind} />
              <span className="chip-name">{item.name}</span>
              <span className="chip-size">{formatBytes(item.size)}</span>
              <button type="button" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {attachments.notes.length > 0 && (
        <div className="composer-notes" role="status">
          {attachments.notes.map((note) => (
            <div key={note}>{note}</div>
          ))}
        </div>
      )}
      {draft.sendError && (
        <div className="composer-error" role="alert">
          {draft.sendError}
        </div>
      )}
      {attachments.error && (
        <div className="composer-error" role="alert">
          {attachments.error}
        </div>
      )}
      <textarea
        ref={area}
        rows={1}
        value={text}
        disabled={blocked}
        placeholder={blocked ? 'Answer the permission card first' : (placeholder ?? 'Reply to Claude, or drop files here')}
        aria-label="Message"
        onChange={(event) => {
          draftStore.setText(draftKey, event.target.value)
          draftStore.setSelection(draftKey, event.target.selectionStart, event.target.selectionEnd)
        }}
        onSelect={(event) => draftStore.setSelection(draftKey, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          if (event.shiftKey) return
          event.preventDefault()
          send()
        }}
        onPaste={(event) => {
          if (event.clipboardData.files.length > 0) {
            event.preventDefault()
            void attachments.addFiles(event.clipboardData.files)
          }
        }}
      />
      <div className="composer-actions">
        <button type="button" className="attach-button" disabled={blocked} onClick={() => void pick()} aria-label="Attach files" title="Attach files (⌘⇧A)">
          <PaperclipIcon />
        </button>
        <span className="composer-spacer" />
        <StopButton status={status} onStop={onStop} />
        <button type="button" className="send-button" disabled={!canSend} onClick={send} aria-label="Send" title="Send (Enter)">
          <span aria-hidden="true">↑</span>
        </button>
      </div>
    </div>
  )
}

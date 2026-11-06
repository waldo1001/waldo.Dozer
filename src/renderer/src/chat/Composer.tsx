import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SendAttachment, SessionStatus, WaitingKind } from '../../../shared/contracts'
import { toSendAttachments } from './attachmentState'
import { formatBytes } from './format'
import { KindIcon, PaperclipIcon } from './KindIcon'
import { StopButton } from './StopButton'
import type { AttachmentsApi } from './useAttachments'

interface Props {
  status: SessionStatus
  waitingKind: WaitingKind | null
  attachments: AttachmentsApi
  onSend: (text: string, attachments: SendAttachment[]) => void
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
export function Composer({ status, waitingKind, attachments, onSend, onStop, placeholder, autoFocus = false, shortcutsActive = true }: Props): React.JSX.Element {
  const [text, setText] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const blocked = waitingKind === 'permission'
  const canSend = !blocked && (text.trim().length > 0 || attachments.items.length > 0)

  useEffect(() => {
    if (autoFocus && shortcutsActive) area.current?.focus()
  }, [autoFocus, shortcutsActive])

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
    onSend(text.trim(), toSendAttachments(attachments.items))
    setText('')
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
        onChange={(event) => setText(event.target.value)}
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

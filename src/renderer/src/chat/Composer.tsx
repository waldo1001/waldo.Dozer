import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SessionStatus, WaitingKind } from '../../../shared/contracts'
import { formatBytes } from './format'
import { StopButton } from './StopButton'
import type { useAttachments } from './useAttachments'

interface Props {
  status: SessionStatus
  waitingKind: WaitingKind | null
  attachments: ReturnType<typeof useAttachments>
  onSend: (text: string, attachments: string[]) => void
  onStop: () => void
  /** Decision 76: the placeholder while the session is empty ("What should Claude do?"); default text otherwise. */
  placeholder?: string
  /** Focus the field when it appears (a session just created empty). */
  autoFocus?: boolean
}

/**
 * Enter sends, Shift+Enter inserts a newline, Cmd+Enter also sends. Disabled, with the reason as placeholder,
 * while a permission card waits. Files are added by dropping them on the pane (or pasting), see `useAttachments`.
 */
export function Composer({ status, waitingKind, attachments, onSend, onStop, placeholder, autoFocus = false }: Props): React.JSX.Element {
  const [text, setText] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const blocked = waitingKind === 'permission'
  const canSend = !blocked && (text.trim().length > 0 || attachments.items.length > 0)

  useEffect(() => {
    if (autoFocus) area.current?.focus()
  }, [autoFocus])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text])

  function send(): void {
    if (!canSend) return
    onSend(
      text.trim(),
      attachments.items.map((item) => item.dataUrl)
    )
    setText('')
    attachments.clear()
  }

  return (
    <div className={`composer${blocked ? ' blocked' : ''}`}>
      {attachments.items.length > 0 && (
        <ul className="attachment-chips" aria-label="Attachments">
          {attachments.items.map((item) => (
            <li key={item.id} className="chip">
              <span className="chip-name">{item.name}</span>
              <span className="chip-size">{formatBytes(item.size)}</span>
              <button type="button" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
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
        <StopButton status={status} onStop={onStop} />
        <button type="button" className="send-button" disabled={!canSend} onClick={send} aria-label="Send" title="Send (Enter)">
          <span aria-hidden="true">↑</span>
        </button>
      </div>
    </div>
  )
}

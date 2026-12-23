import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CommandRow, SessionStatus, WaitingKind } from '../../../shared/contracts'
import { matchCommands, slashQuery } from '../../../shared/slashCommands'
import { pickText, SKILL_SIGIL } from './codex/codexSkillsMenu'
import { menuGroups } from './copilot/copilotSkillsMenu'
import { caretInCodeBlock, codeBlockHint, enterAction } from './backticks'
import { isWindowsRenderer, primaryKey, shortcutLabel } from '../lib/platformKeys'
import { ComposerGhost } from './ComposerGhost'
import { ComposerMirror } from './ComposerMirror'
import { draftStore, submitDraft, type SendFn } from './drafts'
import { formatBytes } from './format'
import { KindIcon, PaperclipIcon } from './KindIcon'
import { pasteWithLinks } from './pasteLinks'
import { insertAtCaret, linksFromHtml } from './pasteLinksDom'
import { SlashMenu } from './SlashMenu'
import { caretRows } from './caretRow'
import { historyKey, stepHistory, type HistoryBrowse } from './promptHistory'
import { argHintLine, isMenuOpen, stillDismissed, wrapHighlight } from './slashMenuLogic'
import { useOffline } from './offline'
import { StopButton } from './StopButton'
import { fieldHeight, shownSuggestion, suggestionDescription, suggestionDismissals, type Suggestion } from './suggestion'
import { useCommands } from './useCommands'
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
  /** Slice 209 (B6): a change of this number (not the first render) focuses the field with the caret at the end. */
  focusSignal?: number
  /** Slice 21b (B10): false in the unfocused pane of a split: no Cmd+Shift+A listener (default true). */
  shortcutsActive?: boolean
  /** Slice 45b (B17, P12): false in a plain chat: no `/` menu and no argument hint; the text goes as typed (default true). */
  slashMenu?: boolean
  /** Slice 73b (B6.2): a Codex session: the menu groups skills by `group` and a pick inserts `$<name> ` (default false). */
  codex?: boolean
  /** Slice 150: the suggestion to show in the empty field; null or absent shows none. */
  suggestion?: Suggestion | null
  /** Slice 159: the messages sent in this chat, newest first (`historyEntries`); Arrow Up and Down step through them. Default none. */
  history?: readonly string[]
}

const NO_HISTORY: readonly string[] = []

/** Slice 59 (B6): the placeholder of the message field. A waiting question says that writing skips it. */
export function composerPlaceholder(waitingKind: WaitingKind | null, placeholder?: string): string {
  if (waitingKind === 'permission') return 'Answer the permission card first'
  if (waitingKind === 'question') return 'Answer above, or write to skip the question'
  return placeholder ?? 'Reply to Claude, or drop files here'
}

/**
 * Enter sends, Shift+Enter inserts a newline, Cmd+Enter also sends. In a fenced code block (slice 43b) Enter adds a line and Cmd+Enter sends. Disabled, with the reason as placeholder,
 * while a permission card waits. Files are added with the paperclip or Cmd+Shift+A (native picker), by dropping them
 * on the pane, or by pasting (decision 79, see `useAttachments`).
 */
export function Composer({ draftKey, status, waitingKind, attachments, onSend, onStop, placeholder, autoFocus = false, focusSignal, shortcutsActive = true, slashMenu = true, codex = false, suggestion, history = NO_HISTORY }: Props): React.JSX.Element {
  const draft = useDraft(draftKey)
  const text = draft.text
  const area = useRef<HTMLTextAreaElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  // Slice 150 (rule 16): the grey suggestion shows in an empty, idle field until Esc drops it. The third argument is for the server render of the view tests.
  const subscribeDropped = useCallback((listener: () => void) => suggestionDismissals.subscribe(draftKey, listener), [draftKey])
  const snapshotDropped = useCallback(() => suggestionDismissals.dropped(draftKey), [draftKey])
  const droppedId = useSyncExternalStore(subscribeDropped, snapshotDropped, snapshotDropped)
  const ghost = shownSuggestion({ suggestion: suggestion ?? null, text, waitingKind, status, droppedId })
  const blocked = waitingKind === 'permission'
  // Slice 128b (rule 8): an inline session that is not connected cannot send or stop; the draft stays and is still editable.
  const offline = useOffline()
  const canSend = !blocked && offline === null && (text.trim().length > 0 || attachments.items.length > 0)

  // Slice 42 (B10): the slash menu. `armed` waits for the first edit, so a restored draft never opens it (decision 282).
  const [armed, setArmed] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const caretAtEnd = useRef(false)
  // Slice 159: browsing the messages sent earlier in this chat; the caret goes to the start after an older step.
  const [browse, setBrowse] = useState<HistoryBrowse>(null)
  const caretAtStart = useRef(false)
  const menuOpen = slashMenu && isMenuOpen({ armed, dismissed, blocked, focused, text })
  const commands = useCommands(draftKey, menuOpen)
  const groups = useMemo(() => {
    const matched = matchCommands(commands.commands, slashQuery(text) ?? '')
    return menuGroups(matched, codex)
  }, [commands.commands, text, codex])
  const menuRows = useMemo(() => groups.flatMap((group) => group.rows), [groups])
  // Slice 43b (B16, B17): the caret is local state, because `draftStore.setSelection` does not notify.
  const [caret, setCaret] = useState(0)
  const hint = menuOpen ? null : ((slashMenu ? argHintLine(text, commands.commands) : null) ?? (focused && caretInCodeBlock(text, caret) ? codeBlockHint(isWindowsRenderer()) : null))

  useEffect(() => {
    if (autoFocus && shortcutsActive) area.current?.focus()
  }, [autoFocus, shortcutsActive])

  // Slice 209 (B6): a signal from outside (the New schedule button) focuses the field, caret at the end. The first render is skipped.
  const lastSignal = useRef(focusSignal)
  useEffect(() => {
    if (focusSignal === undefined || focusSignal === lastSignal.current) return
    lastSignal.current = focusSignal
    const el = area.current
    if (!el) return
    el.focus()
    const end = draftStore.get(draftKey).text.length
    el.setSelectionRange(end, end)
    setCaret(end)
    draftStore.setSelection(draftKey, end, end)
  }, [focusSignal, draftKey])

  // B8: coming back to a chat with a draft puts the caret where it was and the focus in the field. Mount only.
  useEffect(() => {
    const el = area.current
    const kept = draftStore.get(draftKey)
    if (!el || !shortcutsActive || (kept.text === '' && kept.attachments.length === 0)) return
    if (kept.selection) {
      el.setSelectionRange(kept.selection.start, kept.selection.end)
      setCaret(kept.selection.start)
    }
    el.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${fieldHeight(el.scrollHeight, ghostRef.current?.offsetHeight ?? 0)}px`
  }, [text, ghost?.id])

  // B13: after a pick the caret goes behind the inserted `/name `, with the focus in the field.
  useLayoutEffect(() => {
    const el = area.current
    if (!el || !caretAtEnd.current) return
    caretAtEnd.current = false
    el.focus()
    el.setSelectionRange(text.length, text.length)
    draftStore.setSelection(draftKey, text.length, text.length)
  }, [text, draftKey])

  // Slice 159 (rule 7): after an older step the caret goes to the start, with the focus in the field.
  useLayoutEffect(() => {
    const el = area.current
    if (!el || !caretAtStart.current) return
    caretAtStart.current = false
    el.focus()
    el.setSelectionRange(0, 0)
    draftStore.setSelection(draftKey, 0, 0)
    setCaret(0)
  }, [text, draftKey])

  // Slice 159 (rule 8, P11): browsing ends, the text stays, when the chat changes.
  useEffect(() => {
    setBrowse(null)
  }, [draftKey])

  // Slice 159 (rule 8, P16): and when the history grows or changes under it.
  const newest = history[0]
  const count = history.length
  useEffect(() => {
    setBrowse(null)
  }, [newest, count])

  // B10: Esc closes once; the mark ends when the text stops starting with `/`, also when a send or a restored draft changed it (no onChange fires then).
  useEffect(() => {
    setDismissed((before) => stillDismissed(before, text))
  }, [text])

  // B12: the highlight goes to the first row whenever the rows change.
  useEffect(() => {
    setHighlight(0)
  }, [menuRows])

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

  function pickRow(row: CommandRow): void {
    caretAtEnd.current = true
    draftStore.setText(draftKey, pickText(row.name, codex))
  }

  /** Slice 95 (B5): the no-native-undo branch of `insertAtCaret`, through the draft store. */
  function insertThroughDraft(next: string, caretAt: number): void {
    draftStore.setText(draftKey, next)
    draftStore.setSelection(draftKey, caretAt, caretAt)
    setArmed(true)
    setCaret(caretAt)
    requestAnimationFrame(() => area.current?.setSelectionRange(caretAt, caretAt))
  }

  function send(): void {
    if (!canSend) return
    void submitDraft(draftStore, draftKey, onSend)
    attachments.clear()
    // Slice 159 (rule 9, P12): sending a recalled message puts the parked draft back in the box.
    if (browse !== null) {
      setBrowse(null)
      if (browse.parked !== '') {
        caretAtEnd.current = true
        draftStore.setText(draftKey, browse.parked)
      }
    }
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
      {menuOpen && <SlashMenu list={commands} groups={groups} highlight={highlight} onHighlight={setHighlight} onPick={pickRow} sigil={codex ? SKILL_SIGIL : '/'} />}
      {hint !== null && <div className="composer-arg-hint">{hint}</div>}
      <div className="composer-field">
        <ComposerMirror text={text} areaRef={area} />
        {ghost !== null && <ComposerGhost text={ghost.text} ref={ghostRef} />}
        <textarea
          ref={area}
          rows={1}
          value={text}
          disabled={blocked}
          placeholder={ghost !== null ? '' : composerPlaceholder(waitingKind, placeholder)}
          aria-label="Message"
          {...(ghost !== null ? { 'aria-description': suggestionDescription(ghost.text) } : {})}
          onChange={(event) => {
            draftStore.setText(draftKey, event.target.value)
            setArmed(true)
            draftStore.setSelection(draftKey, event.target.selectionStart, event.target.selectionEnd)
            setCaret(event.target.selectionStart)
          }}
          onSelect={(event) => {
            draftStore.setSelection(draftKey, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
            setCaret(event.currentTarget.selectionStart)
          }}
          onFocus={(event) => {
            setFocused(true)
            setCaret(event.currentTarget.selectionStart)
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            // Slice 95 (B8, P4, P12): Cmd+Shift+V pastes the clipboard's plain text, no links, no files; nothing when it has none.
            if (primaryKey(event) && event.shiftKey && !event.altKey && event.code === 'KeyV') {
              event.preventDefault()
              const el = event.currentTarget
              void navigator.clipboard.readText().then(
                (plain) => {
                  if (plain !== '') insertAtCaret(el, plain, insertThroughDraft)
                },
                () => {}
              )
              return
            }
            if (menuOpen && !event.nativeEvent.isComposing) {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setDismissed(true)
                return
              }
              if (menuRows.length > 0) {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  setHighlight((current) => wrapHighlight(current, event.key === 'ArrowDown' ? 1 : -1, menuRows.length))
                  return
                }
                if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
                  event.preventDefault()
                  pickRow(menuRows[Math.min(highlight, menuRows.length - 1)]!)
                  return
                }
              }
            }
            // Slice 150 (decision 1655): Tab puts the grey suggestion in the box (nothing is sent); Esc drops it until the next one. Without a suggestion Tab moves the focus as before.
            if (ghost !== null && !event.nativeEvent.isComposing) {
              if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
                event.preventDefault()
                caretAtEnd.current = true
                draftStore.setText(draftKey, ghost.text)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                suggestionDismissals.drop(draftKey, ghost.id)
                return
              }
            }
            // Slice 159 (rules 2, 5, 7): Arrow Up on the first row and Arrow Down on the last step through the messages sent in this chat.
            if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
              const el = event.currentTarget
              const rows = caretRows(el, el.selectionStart)
              const key = historyKey({
                key: event.key,
                shift: event.shiftKey,
                alt: event.altKey,
                meta: event.metaKey,
                ctrl: event.ctrlKey,
                composing: event.nativeEvent.isComposing,
                collapsed: el.selectionStart === el.selectionEnd,
                menuWithRows: menuOpen && menuRows.length > 0,
                ...rows
              })
              const step = key === null ? null : stepHistory(browse, key, history, text)
              if (step !== null) {
                event.preventDefault()
                setArmed(false)
                setBrowse(step.browse)
                if (step.text === text) {
                  // The text does not change, so the layout effects do not run: move the caret here.
                  const at = step.caret === 'start' ? 0 : text.length
                  el.setSelectionRange(at, at)
                  draftStore.setSelection(draftKey, at, at)
                  setCaret(at)
                  return
                }
                if (step.caret === 'start') caretAtStart.current = true
                else caretAtEnd.current = true
                draftStore.setText(draftKey, step.text)
              }
              return
            }
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            if (event.shiftKey) return
            // Slice 43b (B13): inside a code block Enter adds a line; Cmd or Ctrl+Enter sends.
            if (enterAction(text, event.currentTarget.selectionStart, { meta: event.metaKey, ctrl: event.ctrlKey }) === 'newline') return
            event.preventDefault()
            send()
          }}
          onPaste={(event) => {
            if (event.clipboardData.files.length > 0) {
              event.preventDefault()
              void attachments.addFiles(event.clipboardData.files)
              return
            }
            // Slice 95 (B1, P7): not in a code block; a mail's links come as `[text](url)`, anything else is the browser's paste.
            if (caretInCodeBlock(text, event.currentTarget.selectionStart)) return
            const out = pasteWithLinks(event.clipboardData.getData('text/plain'), event.clipboardData.getData('text/html'), linksFromHtml)
            if (out === null) return
            event.preventDefault()
            insertAtCaret(event.currentTarget, out, insertThroughDraft)
          }}
        />
      </div>
      <div className="composer-actions">
        <button type="button" className="attach-button" disabled={blocked} onClick={() => void pick()} aria-label="Attach files" title={`Attach files (${shortcutLabel(['primary', 'shift', 'A'])})`}>
          <PaperclipIcon />
        </button>
        <span className="composer-spacer" />
        <StopButton status={status} onStop={onStop} offline={offline} />
        <button type="button" className="send-button" disabled={!canSend} onClick={send} aria-label="Send" title={offline ?? 'Send (Enter)'}>
          <span aria-hidden="true">↑</span>
        </button>
      </div>
    </div>
  )
}

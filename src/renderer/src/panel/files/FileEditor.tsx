import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { insertTab, lineCount } from './editModel'

export interface FileEditorProps {
  value: string
  /** Where it starts scrolled; read when the editor opens. */
  scrollTop: number
  disabled: boolean
  onChange(value: string): void
  onScroll(top: number): void
  onSave(): void
  onCancel(): void
}

/** Slice 153b: a line-number gutter and a plain textarea, same font, line height and tab size as the preview's code block (decision 1742). */
export function FileEditor(p: FileEditorProps): React.JSX.Element {
  const area = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const count = lineCount(p.value)
  const numbers = useMemo(() => Array.from({ length: count }, (_, i) => String(i + 1)).join('\n'), [count])

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.focus()
    el.setSelectionRange(0, 0)
  }, [])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.scrollTop = p.scrollTop
    if (gutter.current) gutter.current.scrollTop = p.scrollTop
    // Only when the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      p.onSave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      p.onCancel()
    } else if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      const el = e.currentTarget
      // execCommand keeps the textarea's own undo stack; the fallback edits the value directly.
      if (document.execCommand('insertText', false, '\t')) return
      const next = insertTab(el.value, el.selectionStart, el.selectionEnd)
      p.onChange(next.value)
      requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret))
    }
  }

  return (
    <div className="fp-editor">
      <div className="fe-gutter" ref={gutter} aria-hidden="true">
        {numbers}
      </div>
      <textarea
        className="fe-text"
        ref={area}
        value={p.value}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="File text"
        disabled={p.disabled}
        onChange={(e) => p.onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
          p.onScroll(e.currentTarget.scrollTop)
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}

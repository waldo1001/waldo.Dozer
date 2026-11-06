import { useLayoutEffect, useMemo, useRef } from 'react'
import { COMPOSER_PLAIN_ABOVE, parseLines, type BacktickLine } from './backticks'

/** An empty line still needs a height in `pre-wrap`; so does the empty last line after a trailing newline. */
const ZWSP = '​'

interface Props {
  text: string
  areaRef: React.RefObject<HTMLTextAreaElement | null>
}

function lineClass(line: BacktickLine): string {
  if (line.role === null) return 'cm-line'
  return `cm-line cm-${line.role}${line.lastOfBlock ? ' cm-last' : ''}`
}

function lineContent(line: BacktickLine): React.ReactNode {
  if (line.text === '') return ZWSP
  // Inside a block the whole line is the raw text; a fence line is dimmed (B20).
  if (line.role === 'open' || line.role === 'close') return <span className="cm-mark">{line.text}</span>
  if (line.role === 'body') return line.text
  return line.spans.map((span, index) =>
    span.kind === 'text' ? (
      span.text
    ) : (
      <span key={index} className="cm-code">
        <span className="cm-mark">{span.marker}</span>
        {span.raw}
        <span className="cm-mark">{span.marker}</span>
      </span>
    )
  )
}

/**
 * Slice 43b (decisions 295-312): the layer behind the composer's textarea. It holds exactly the textarea's characters in the
 * same font and line height (B21), so inline code and fenced blocks can be drawn behind them while the textarea stays the only
 * input (its text is transparent). Above COMPOSER_PLAIN_ABOVE characters it shows plain text (B22, P16).
 */
export function ComposerMirror({ text, areaRef }: Props): React.JSX.Element {
  const mirrorRef = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => (text.length > COMPOSER_PLAIN_ABOVE ? null : parseLines(text)), [text])

  // B23: width and scroll follow the textarea.
  useLayoutEffect(() => {
    const mirror = mirrorRef.current
    const area = areaRef.current
    if (!mirror || !area) return
    const sync = (): void => {
      mirror.style.width = `${area.clientWidth}px`
      mirror.scrollTop = area.scrollTop
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(area)
    area.addEventListener('scroll', sync)
    return () => {
      observer.disconnect()
      area.removeEventListener('scroll', sync)
    }
  }, [text, areaRef])

  return (
    <div className="composer-mirror" aria-hidden="true" ref={mirrorRef}>
      {lines === null ? (
        <div className="cm-line">{text + ZWSP}</div>
      ) : (
        lines.map((line, index) => (
          <div key={index} className={lineClass(line)}>
            {lineContent(line)}
          </div>
        ))
      )}
    </div>
  )
}

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { hasBlockedChars } from '../../../shared/runnable'
import { copyTitle, createCopyController } from './copyBlock'
import type { CopyController, CopyState } from './copyBlock'
import { StreamingContext } from './runScript'

/** True by default. A surface where the Copy styles do not apply (the Files tab preview) provides `false`: its code blocks stay bare `<pre>`. */
export const CodeCopyContext = createContext<boolean>(true)

const SVG = {
  width: 14,
  height: 14,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true
} as const

function CopyIcon({ state }: { state: CopyState }): React.JSX.Element {
  if (state === 'copied') {
    return (
      <svg {...SVG}>
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    )
  }
  if (state === 'failed') {
    return (
      <svg {...SVG}>
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    )
  }
  return (
    <svg {...SVG}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </svg>
  )
}

/** Slice 36: copies `text` to the clipboard on a click, never on render. Needs no Run provider. */
export function CodeCopyButton({ text }: { text: string }): React.JSX.Element {
  const streaming = useContext(StreamingContext)
  const [state, setState] = useState<CopyState>('idle')
  const controller = useRef<CopyController | null>(null)
  if (controller.current === null) controller.current = createCopyController((t) => navigator.clipboard.writeText(t), setState)
  useEffect(() => {
    const current = controller.current
    return () => current?.dispose()
  }, [])
  const title = copyTitle(state, streaming, hasBlockedChars(text))
  return (
    <button
      type="button"
      className="md-copy"
      title={title}
      aria-label={title}
      disabled={streaming}
      onClick={() => void controller.current?.copy(text)}
    >
      <CopyIcon state={state} />
    </button>
  )
}

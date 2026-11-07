import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { CopyLinkItem } from './CopyLinkItem'
import { isMenuCloseKey } from './rowMenu'
import './sessionLinks.css'

/** The menu itself, without the portal. */
export function SessionRowMenuView({ sessionId, x, y, onClose }: { sessionId: string; x: number; y: number; onClose(): void }): React.JSX.Element {
  return (
    <div className="sl-menu" role="menu" style={{ left: `${x}px`, top: `${y}px` }} onMouseDown={(e) => e.stopPropagation()}>
      <CopyLinkItem sessionId={sessionId} onDone={onClose} />
    </div>
  )
}

/** Slice 48b (B20): a small menu at the cursor, rendered into `document.body` (never inside the row's button). Closes on a mousedown outside and on Escape. */
export function SessionRowMenu(props: { sessionId: string; x: number; y: number; onClose(): void }): React.JSX.Element {
  const { onClose } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isMenuCloseKey(e.key)) onClose()
    }
    window.addEventListener('mousedown', onClose)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onClose)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  return createPortal(<SessionRowMenuView {...props} />, document.body)
}

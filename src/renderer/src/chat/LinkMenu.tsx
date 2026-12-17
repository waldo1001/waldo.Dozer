import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { isExternalHref } from '../../../shared/externalUrl'
import { parseSessionLink } from '../../../shared/sessionLinks'
import { createCopyLinkController, type CopyLinkController, type CopyLinkState } from '../sessionLinks/CopyLinkItem'
import { isMenuCloseKey } from '../sessionLinks/rowMenu'
import '../sessionLinks/sessionLinks.css'

/** Slice 192: `.sl-menu` is 180px wide (min-width) and less than 40px high with its one item. */
export const LINK_MENU_WIDTH = 180
export const LINK_MENU_HEIGHT = 40
export const LINK_MENU_MARGIN = 4
export interface LinkMenuState {
  x: number
  y: number
}

/** Rule 1 (P1): a web link and a whole session link get a menu, its result is the `href` itself; anything else gets none. */
export function linkToCopy(href: string | undefined): string | null {
  if (!href) return null
  if (parseSessionLink(href) !== null) return href
  return isExternalHref(href) ? href : null
}

/** Rule 5: the menu opens at the cursor and stays inside the window. Calls preventDefault(). */
export function linkMenuAt(event: { preventDefault(): void; clientX: number; clientY: number }, viewport: { width: number; height: number }): LinkMenuState {
  event.preventDefault()
  return {
    x: Math.max(0, Math.min(event.clientX, viewport.width - LINK_MENU_WIDTH - LINK_MENU_MARGIN)),
    y: Math.max(0, Math.min(event.clientY, viewport.height - LINK_MENU_HEIGHT - LINK_MENU_MARGIN))
  }
}

export function copyUrlLabel(state: CopyLinkState): string {
  return state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy link'
}

/** The one menu item. Writes the link's address on a click, never on render. */
export function CopyUrlItem({ url, onDone, write }: { url: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element {
  const [state, setState] = useState<CopyLinkState>('idle')
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const writeRef = useRef(write)
  writeRef.current = write
  const controller = useRef<CopyLinkController | null>(null)
  if (controller.current === null) {
    controller.current = createCopyLinkController({
      link: url,
      write: (text) => (writeRef.current ?? ((t: string) => navigator.clipboard.writeText(t)))(text),
      onState: setState,
      onDone: () => onDoneRef.current()
    })
  }
  useEffect(() => {
    const current = controller.current
    return () => current?.dispose()
  }, [])
  return (
    <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); void controller.current?.copy() }}>
      {copyUrlLabel(state)}
    </button>
  )
}

/** The menu without the portal. Clicks and mousedowns inside it do not reach the React parents of the link. */
export function LinkMenuView({ url, x, y, onClose }: { url: string; x: number; y: number; onClose(): void }): React.JSX.Element {
  return (
    <div className="sl-menu" role="menu" style={{ left: `${x}px`, top: `${y}px` }} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {/* The copy controller keeps the url it was made with, so a url that grows during streaming needs a new one. */}
      <CopyUrlItem key={url} url={url} onDone={onClose} />
    </div>
  )
}

/** Portal into `document.body` (never inside the `<a>`); closes on a mousedown outside and on Escape, as SessionRowMenu. */
function LinkMenu(props: { url: string; x: number; y: number; onClose(): void }): React.JSX.Element {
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
  return createPortal(<LinkMenuView {...props} />, document.body)
}

/** `onContextMenu` is undefined and `menu` null when `url` is null: the right-click does what it did before. */
export function useLinkMenu(url: string | null): { onContextMenu: ((event: React.MouseEvent) => void) | undefined; menu: React.JSX.Element | null } {
  const [at, setAt] = useState<LinkMenuState | null>(null)
  const close = useCallback(() => setAt(null), [])
  if (url === null) return { onContextMenu: undefined, menu: null }
  return {
    onContextMenu: (event) => setAt(linkMenuAt(event, { width: window.innerWidth, height: window.innerHeight })),
    menu: at ? <LinkMenu url={url} x={at.x} y={at.y} onClose={close} /> : null
  }
}

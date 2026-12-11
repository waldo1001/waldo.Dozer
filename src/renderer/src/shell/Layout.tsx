import { useCallback, useRef, useState } from 'react'
import { TEST_COPY_BANNER, testCopyFromSearch } from '../../../shared/testCopy'
import { WhatsNewBanner } from '../assistant/WhatsNewBanner'
import { HostSwitch } from '../remote/HostSwitch'
import { SeasonEdge } from '../seasonal/SeasonEdge'
import { SeasonMark } from '../seasonal/SeasonMark'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import { IfactoLogo } from '../theme/ifacto/IfactoLogo'
import { Sidebar } from './Sidebar'
import { SIDEBAR_STORAGE_KEY, clampSidebarWidth, parseSidebarWidth } from './sidebarWidth'

function storedWidth(): number {
  try {
    return parseSidebarWidth(window.localStorage.getItem(SIDEBAR_STORAGE_KEY))
  } catch {
    return parseSidebarWidth(null)
  }
}

export interface LayoutProps {
  /** Slice 08: the Needs me section, above the session tree. */
  top?: React.ReactNode
  /** Slice 08: the session tree, below it. */
  tree?: React.ReactNode
  /** Slice 158a: Back and Forward, in the detail column's strip. */
  nav?: React.ReactNode
  children: React.ReactNode
}

/**
 * Sidebar (260 px, 200..400, remembered), a draggable edge, and the detail area. `titleBarStyle: 'hiddenInset'` puts the
 * traffic lights over the top-left, so both columns start with a 38 px drag strip.
 */
export function Layout({ top, tree, nav, children }: LayoutProps): React.JSX.Element {
  const [width, setWidth] = useState(storedWidth)
  const latest = useRef(width)
  latest.current = width

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = latest.current
    const move = (e: PointerEvent): void => setWidth(clampSidebarWidth(startWidth + e.clientX - startX))
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(latest.current))
      } catch {
        // storage unavailable: the width just is not remembered
      }
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }, [])

  return (
    <div className="shell" style={{ ['--sidebar-width' as string]: `${width}px` }}>
      <aside className="sidebar">
        <ThemeBackdrop place="sidebar" />
        <SeasonEdge />
        <div className="drag-strip">
          <IfactoLogo className="sidebar-logo" alt="" />
          <SeasonMark />
        </div>
        {testCopyFromSearch(window.location.search) ? (
          <div className="test-copy-banner" role="status">
            {TEST_COPY_BANNER}
          </div>
        ) : null}
        <HostSwitch />
        <Sidebar top={top} tree={tree} />
      </aside>
      <div className="resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={startResize} />
      <section className="detail">
        <div className="drag-strip">{nav}</div>
        <WhatsNewBanner />
        <div className="detail-body">{children}</div>
      </section>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { TEST_COPY_BANNER, testCopyFromSearch } from '../../../shared/testCopy'
import { WhatsNewBanner } from '../assistant/WhatsNewBanner'
import { MoveNotice } from './MoveNotice'
import { HostSwitch } from '../remote/HostSwitch'
import { SeasonEdge } from '../seasonal/SeasonEdge'
import { SeasonMark } from '../seasonal/SeasonMark'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import { IfactoLogo } from '../theme/ifacto/IfactoLogo'
import { UiIcon } from '../icons/UiIcon'
import { isWindowsRenderer } from '../lib/platformKeys'
import { Sidebar } from './Sidebar'
import { SIDEBAR_HIDDEN_KEY, SIDEBAR_STORAGE_KEY, clampSidebarWidth, parseSidebarHidden, parseSidebarWidth } from './sidebarWidth'

function storedWidth(): number {
  try {
    return parseSidebarWidth(window.localStorage.getItem(SIDEBAR_STORAGE_KEY))
  } catch {
    return parseSidebarWidth(null)
  }
}

function storedHidden(): boolean {
  try {
    return parseSidebarHidden(window.localStorage.getItem(SIDEBAR_HIDDEN_KEY))
  } catch {
    return false
  }
}

function remember(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // storage unavailable: the choice just is not remembered
  }
}

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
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
 * Sidebar (260 px by default, at least 200, at most the window minus 320 for the detail column, remembered; can be hidden, also
 * remembered), a draggable edge, and the detail area. `titleBarStyle: 'hiddenInset'` puts the
 * traffic lights over the top-left, so both columns start with a 38 px drag strip.
 */
export function Layout({ top, tree, nav, children }: LayoutProps): React.JSX.Element {
  const [width, setWidth] = useState(storedWidth)
  const [hidden, setHidden] = useState(storedHidden)
  const windowWidth = useWindowWidth()
  // The stored width stays as chosen; a narrower window only shows less of it.
  const shownWidth = clampSidebarWidth(width, windowWidth)
  const latest = useRef(shownWidth)
  latest.current = shownWidth

  const toggleSidebar = useCallback((): void => {
    setHidden((was) => {
      remember(SIDEBAR_HIDDEN_KEY, was ? '0' : '1')
      return !was
    })
  }, [])

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = latest.current
    const move = (e: PointerEvent): void => setWidth(clampSidebarWidth(startWidth + e.clientX - startX, window.innerWidth))
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
      remember(SIDEBAR_STORAGE_KEY, String(latest.current))
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }, [])

  return (
    <div className={hidden ? `shell sidebar-hidden${isWindowsRenderer() ? '' : ' inset-lights'}` : 'shell'} style={{ ['--sidebar-width' as string]: `${shownWidth}px` }}>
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
      {!hidden && <div className="resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={startResize} />}
      <section className="detail">
        <div className="drag-strip detail-strip">
          <button
            type="button"
            className="nav-btn sidebar-toggle"
            aria-pressed={!hidden}
            aria-label={hidden ? 'Show sidebar' : 'Hide sidebar'}
            title={hidden ? 'Show sidebar' : 'Hide sidebar'}
            onClick={toggleSidebar}
          >
            <UiIcon name="sidebar" />
          </button>
          {nav}
        </div>
        <MoveNotice />
        <WhatsNewBanner />
        <div className="detail-body">{children}</div>
      </section>
    </div>
  )
}

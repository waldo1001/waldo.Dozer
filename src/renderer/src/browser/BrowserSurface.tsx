import { useLayoutEffect, useRef } from 'react'
import type { BrowserBoundsResult, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { createSurfaceSync, surfaceHidden } from './browserModel'

const FRAME_FALLBACK_MS = 50

interface BrowserSurfaceProps {
  sessionId: SessionId
  host: 'panel' | 'window'
  /** False while the tab is not the shown tab of a visible panel: the page then goes back to the parking window. */
  visible: boolean
  /** B7.2: the answer of the last `setBounds`. */
  onResult: (result: BrowserBoundsResult) => void
  children?: React.ReactNode
}

/**
 * B7.4: a box that fills the rest of the pane and tells main where it is, so main can lay the native page over it. Nothing is drawn inside it (the native
 * view covers it); `children` is for a note that shows when nothing covers it.
 */
export function BrowserSurface({ sessionId, host, visible, onResult, children }: BrowserSurfaceProps): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const shown = useRef(visible)
  shown.current = visible
  const result = useRef(onResult)
  result.current = onResult
  const sync = useRef<ReturnType<typeof createSurfaceSync> | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const surface = createSurfaceSync({
      measure: () => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      },
      visible: () => shown.current,
      hidden: () => surfaceHidden(document),
      send: (rect) => {
        void api.browser
          .setBounds(sessionId, host, rect)
          .then((answer) => result.current(answer))
          .catch(() => undefined)
      },
      // An animation frame, or 50 ms: a window that is hidden or covered gets no frames, and the page must still be put where the surface is.
      frame: (callback) => {
        let done = false
        const run = (): void => {
          if (done) return
          done = true
          cancelAnimationFrame(frame)
          clearTimeout(timer)
          callback()
        }
        const frame = requestAnimationFrame(run)
        const timer = setTimeout(run, FRAME_FALLBACK_MS)
        return () => {
          done = true
          cancelAnimationFrame(frame)
          clearTimeout(timer)
        }
      }
    })
    sync.current = surface
    const request = (): void => surface.request()
    const resize = new ResizeObserver(request)
    resize.observe(el)
    const mutations = new MutationObserver(request)
    mutations.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', request)
    request()
    return () => {
      resize.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', request)
      sync.current = null
      surface.dispose()
    }
  }, [sessionId, host])

  // A change of `visible` is a new measurement.
  useLayoutEffect(() => {
    sync.current?.request()
  }, [visible])

  return (
    <div className="browser-surface" ref={box}>
      {children}
    </div>
  )
}

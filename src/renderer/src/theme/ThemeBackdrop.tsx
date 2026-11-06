import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { ThemeId } from '../../../shared/themes'
import { startRain } from './matrixRain'
import { currentTheme, onThemeChange } from './runtime'

export type BackdropPlace = 'sidebar' | 'empty'

function RainCanvas(): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const host = canvas?.parentElement
    if (!canvas || !host) return undefined
    return startRain(canvas, host)
  }, [])
  return <canvas ref={ref} />
}

/** B17: what a theme puts behind an empty place. The Matrix draws rain, Terminal from tomorrow a drifting grid, the rest nothing. */
export function ThemeBackdropFor({ theme, place }: { theme: ThemeId; place: BackdropPlace }): React.JSX.Element | null {
  if (theme !== 'matrix' && theme !== 'terminal-tomorrow') return null
  return (
    <div className="theme-backdrop" data-place={place} aria-hidden="true">
      {theme === 'matrix' ? <RainCanvas /> : <div className="theme-grid" />}
    </div>
  )
}

/** First child of the sidebar, Home, the no-session body and an empty chat. Never under chat text. */
export function ThemeBackdrop({ place }: { place: BackdropPlace }): React.JSX.Element | null {
  const theme = useSyncExternalStore(onThemeChange, currentTheme, currentTheme)
  return <ThemeBackdropFor theme={theme} place={place} />
}

import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { BackdropId } from '../../../shared/themeRecipe'
import { startRain } from './matrixRain'
import { currentRecipe, onThemeChange } from './runtime'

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

/** B17 (58a): what a recipe puts behind an empty place. `rain` draws the rain canvas, `grid` a drifting grid, anything else nothing. */
export function ThemeBackdropFor({ backdrop, place }: { backdrop: BackdropId; place: BackdropPlace }): React.JSX.Element | null {
  if (backdrop !== 'rain' && backdrop !== 'grid') return null
  return (
    <div className="theme-backdrop" data-place={place} aria-hidden="true">
      {backdrop === 'rain' ? <RainCanvas /> : <div className="theme-grid" />}
    </div>
  )
}

/** First child of the sidebar, Home, the no-session body and an empty chat. Never under chat text. */
export function ThemeBackdrop({ place }: { place: BackdropPlace }): React.JSX.Element | null {
  const recipe = useSyncExternalStore(onThemeChange, currentRecipe, currentRecipe)
  return <ThemeBackdropFor backdrop={recipe.backdrop} place={place} />
}

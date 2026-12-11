import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { BackdropId } from '../../../shared/themeRecipe'
import './backdrops/aurora.css'
import { startCanvasBackdrop, type CanvasBackdropSpec } from './backdrops/canvasLoop'
import { constellationSpec } from './backdrops/constellation'
import { lifeSpec } from './backdrops/life'
import { starfieldSpec } from './backdrops/starfield'
import { startRain } from './matrixRain'
import { SEASON_ART } from '../seasonal/packs'
import { currentSeason, onSeasonChange } from '../seasonal/runtime'
import { currentRecipe, onThemeChange } from './runtime'

/** `chat`: behind a running chat's messages; `panel`: behind the right panel. 30 %, as empty places; the sidebar 25 % (decision 580). */
export type BackdropPlace = 'sidebar' | 'empty' | 'chat' | 'panel'

type CanvasBackdrop = Exclude<BackdropId, 'none' | 'grid' | 'aurora'>

function BackdropCanvas({ backdrop }: { backdrop: CanvasBackdrop }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const host = canvas?.parentElement
    if (!canvas || !host) return undefined
    if (backdrop === 'rain') return startRain(canvas, host)
    if (backdrop === 'starfield') return startCanvasBackdrop(canvas, host, starfieldSpec)
    if (backdrop === 'constellation') return startCanvasBackdrop(canvas, host, constellationSpec)
    return startCanvasBackdrop(canvas, host, lifeSpec)
  }, [backdrop])
  return <canvas ref={ref} />
}

/** B17 (58a, 58d): what a recipe puts behind an empty place: a canvas (rain, starfield, constellation, life), the drifting grid, the aurora, or nothing. */
export function ThemeBackdropFor({ backdrop, place }: { backdrop: BackdropId; place: BackdropPlace }): React.JSX.Element | null {
  if (backdrop === 'none') return null
  return (
    <div className="theme-backdrop" data-place={place} aria-hidden="true">
      {backdrop === 'grid' ? <div className="theme-grid" /> : backdrop === 'aurora' ? <div className="theme-aurora" /> : <BackdropCanvas backdrop={backdrop} />}
    </div>
  )
}

/** Slice 165a B7: a holiday pack's canvas, in the same wrapper and strength as a theme backdrop (P4, P5). */
function SeasonCanvas({ spec }: { spec: CanvasBackdropSpec<unknown> }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const host = canvas?.parentElement
    if (!canvas || !host) return undefined
    return startCanvasBackdrop(canvas, host, spec)
  }, [spec])
  return <canvas ref={ref} />
}

/** First child of the sidebar, Home, the no-session body and the chat (behind the scroller, so it stays put while messages scroll). */
export function ThemeBackdrop({ place }: { place: BackdropPlace }): React.JSX.Element | null {
  const recipe = useSyncExternalStore(onThemeChange, currentRecipe, currentRecipe)
  const season = useSyncExternalStore(onSeasonChange, currentSeason, () => null)
  // While a pack with a backdrop is active it replaces the recipe's (P4); one without (Halloween) leaves the theme's.
  const spec = season ? SEASON_ART[season]?.backdrop : null
  if (spec) {
    return (
      <div className="theme-backdrop" data-place={place} aria-hidden="true">
        <SeasonCanvas spec={spec} />
      </div>
    )
  }
  return <ThemeBackdropFor backdrop={recipe.backdrop} place={place} />
}

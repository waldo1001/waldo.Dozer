import type { AppSettings } from '../../shared/contracts'
import { BUILTIN_RECIPES, applyRecipe } from '../../shared/themeRecipe'
import { DEFAULT_THEME, isThemeId, resolvePalette } from '../../shared/themes'

/**
 * Slice 120b (B5): the pointer waldo sees when the model clicks. One expression run in the page through CDP; it draws a mouse arrow in a closed shadow root,
 * glides it to the point, and pulses a ring. Styles are set through `el.style.cssText` from script (the strict CSP of docs/SDK-FACTS.md blocks inline style attributes).
 */

export const POINTER_GLIDE_MS = 300
export const POINTER_PULSE_MS = 400
export const POINTER_LINGER_MS = 2000
export const POINTER_FADE_MS = 300

export interface PointerColors {
  fill: string
  outline: string
}

/** B5.4: run before a screenshot, so the model never sees the pointer. */
export const REMOVE_POINTER = "window[Symbol.for('claunes.pointer')]?.remove(); delete window[Symbol.for('claunes.pointer')]"

/** B5.3: `x` and `y` are numbers `click` checked; the colours go in through `JSON.stringify`. */
export function pointerScript(x: number, y: number, colors: PointerColors): string {
  return `(() => {
  const fill = ${JSON.stringify(colors.fill)}
  const outline = ${JSON.stringify(colors.outline)}
  const x = ${Number(x)}
  const y = ${Number(y)}
  const key = Symbol.for('claunes.pointer')
  const svgNs = 'http://www.w3.org/2000/svg'
  let p = window[key]
  if (p && p.host.isConnected === false) p = undefined
  if (p) {
    clearTimeout(p.fadeTimer)
    clearTimeout(p.removeTimer)
  } else {
    const host = document.createElement('div')
    host.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none'
    const root = host.attachShadow({ mode: 'closed' })
    const arrow = document.createElement('div')
    const svg = document.createElementNS(svgNs, 'svg')
    svg.setAttribute('width', '20')
    svg.setAttribute('height', '20')
    svg.setAttribute('viewBox', '0 0 20 20')
    const path = document.createElementNS(svgNs, 'path')
    path.setAttribute('d', 'M1 1 L1 15 L4.5 11.5 L7.5 18 L10.5 16.7 L7.5 10.3 L12.5 10.3 Z')
    path.setAttribute('stroke-width', '1.5')
    path.setAttribute('stroke-linejoin', 'round')
    svg.appendChild(path)
    arrow.appendChild(svg)
    const ring = document.createElement('div')
    root.appendChild(arrow)
    root.appendChild(ring)
    p = { host, arrow, ring, path, shown: false, fadeTimer: 0, removeTimer: 0 }
    p.remove = () => {
      clearTimeout(p.fadeTimer)
      clearTimeout(p.removeTimer)
      p.host.remove()
      if (window[key] === p) delete window[key]
    }
    window[key] = p
    document.documentElement.appendChild(host)
  }
  p.path.setAttribute('fill', fill)
  p.path.setAttribute('stroke', outline)
  const base = 'position: absolute; left: 0; top: 0; width: 20px; height: 20px; pointer-events: none; '
  const at = 'transform: translate(' + x + 'px, ' + y + 'px); opacity: 1'
  p.arrow.style.cssText = p.shown ? base + 'transition: transform ${POINTER_GLIDE_MS}ms ease-out, opacity 0ms; ' + at : base + 'transition: none; ' + at
  p.shown = true
  return new Promise((resolve) => {
    setTimeout(() => {
      p.ring.style.cssText = 'position: absolute; left: 0; top: 0; width: 12px; height: 12px; box-sizing: border-box; border: 2px solid ' + fill + '; border-radius: 50%; pointer-events: none; transition: none; opacity: 1; transform: translate(' + (x - 6) + 'px, ' + (y - 6) + 'px)'
      setTimeout(() => {
        p.ring.style.cssText = 'position: absolute; left: 0; top: 0; width: 36px; height: 36px; box-sizing: border-box; border: 2px solid ' + fill + '; border-radius: 50%; pointer-events: none; transition: all ${POINTER_PULSE_MS}ms ease-out; opacity: 0; transform: translate(' + (x - 18) + 'px, ' + (y - 18) + 'px)'
      }, 20)
      p.fadeTimer = setTimeout(() => {
        p.arrow.style.cssText = base + 'transition: opacity ${POINTER_FADE_MS}ms; ' + at.replace('opacity: 1', 'opacity: 0')
        p.shown = false
        p.removeTimer = setTimeout(() => p.remove(), ${POINTER_FADE_MS})
      }, ${POINTER_LINGER_MS})
      resolve(true)
    }, ${POINTER_GLIDE_MS})
  })
})()`
}

/** B5.5: the colours of the selected theme, as the renderer computes its palette (`runtime.ts`): the custom theme's recipe, else the built-in one. */
export function pointerColors(settings: Pick<AppSettings, 'theme' | 'customThemes' | 'customTheme'>, dark: boolean): PointerColors {
  const custom = settings.customTheme === null ? undefined : settings.customThemes.find((t) => t.id === settings.customTheme)
  const recipe = custom ? custom.recipe : BUILTIN_RECIPES[isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME]
  const palette = applyRecipe(resolvePalette(recipe.base, dark), recipe)
  return { fill: palette.accent, outline: palette.text }
}

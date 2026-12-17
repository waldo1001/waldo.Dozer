import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 125: the open host switch menu must not be overdrawn by the sidebar sections (CSS and JSX source checks, no browser in npm test).
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The z-index of the rule whose selector is exactly `selector`, or null when there is no such rule. */
const zIndexOf = (css: string, selector: string): number | null => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((m[1] ?? '').trim().replace(/\s+/g, ' ') !== selector) continue
    const z = /z-index:\s*(-?\d+)/.exec(m[2] ?? '')
    if (z) return Number(z[1])
  }
  return null
}

describe('host switch layer (125)', () => {
  it('the host switch sits one layer above the other sidebar children', () => {
    expect(zIndexOf(src('remote/remote.css'), '.sidebar > .host-switch:not(.theme-backdrop)')).toBe(2)
  })

  it('the sidebar children rule it outranks is still z-index 1', () => {
    const children = zIndexOf(src('theme/motion.css'), '.sidebar > :not(.theme-backdrop):not(.season-edge)')
    const sw = zIndexOf(src('remote/remote.css'), '.sidebar > .host-switch:not(.theme-backdrop)')
    expect(children).toBe(1)
    expect(sw).not.toBeNull()
    expect(sw as number).toBeGreaterThan(children as number)
  })

  it('the switch is still the sidebar direct child, before the sections', () => {
    const layout = src('shell/Layout.tsx')
    const aside = layout.indexOf('<aside className="sidebar">')
    const host = layout.indexOf('<HostSwitch />')
    const sidebar = layout.indexOf('<Sidebar ')
    expect(aside).toBeGreaterThan(-1)
    expect(host).toBeGreaterThan(aside)
    expect(sidebar).toBeGreaterThan(host)
  })
})

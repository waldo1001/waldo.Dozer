import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Slice 109: the open count after a section label is the amber pill of the Agents row (renderer CSS only). */

const css = readFileSync(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf8')
const rules = css.match(/\.section-count\s*\{[^}]*\}/g) ?? []
const block = rules[0] ?? ''

describe('slice 109: amber open count pill', () => {
  it('T1: the .section-count block uses the --warn color', () => {
    expect(block).toContain('color: var(--warn)')
  })

  it('T2: it has the 16% --warn background', () => {
    expect(block).toContain('background: color-mix(in srgb, var(--warn) 16%, transparent)')
  })

  it('T3: it has the pill shape and size of the Agents row', () => {
    for (const declaration of ['border-radius: 999px', 'padding: 1px 7px', 'font-size: 11px', 'font-weight: 600']) {
      expect(block).toContain(declaration)
    }
  })

  it('T4: it stays after the label: no auto margin, no inherited color', () => {
    expect(block).not.toBe('')
    expect(block).not.toContain('margin-left: auto')
    expect(block).not.toContain('color: inherit')
  })

  it('T5: exactly one .section-count rule exists', () => {
    expect(css.match(/\.section-count\s*\{/g)?.length).toBe(1)
  })
})

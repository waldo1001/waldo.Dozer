import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Space, SpaceDeleteState } from '../src/shared/contracts'
// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions: {}, on: () => () => undefined } }))

import { HiddenSpaceRow } from '../src/renderer/src/spaces/HiddenSpaceRow'
import { summary } from './overviewHelpers'

const BLOCK = 'Mark its open sessions Done first'
const space = (active = 0): Space => ({
  path: '/tmp/Test-IconSpike',
  name: 'Test-IconSpike',
  lastActivityAt: '2026-11-20T10:00:00.000Z',
  lastProfileId: null,
  defaultProfileId: null,
  active: Array.from({ length: active }, (_, i) => summary({ id: `s${i}`, projectPath: '/tmp/Test-IconSpike' })),
  done: [],
  historyCount: 0,
  hidden: true
})
const OK: SpaceDeleteState = { sessions: 1, folderExists: true, removeBlock: null, trashBlock: null }
const render = (state: SpaceDeleteState | null, active = 0): string =>
  renderToStaticMarkup(
    createElement(HiddenSpaceRow, { space: space(active), hint: null, state, openPath: null, onOpen: () => undefined, onUnhide: () => undefined, onRemove: async () => undefined, onTrash: async () => ({ failedHistoryFiles: 0 }), onTrashed: () => undefined })
  )
/** The opening tag of the button with this aria-label. */
const button = (html: string, label: string): string => {
  const m = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html)
  if (m === null) throw new Error(`no button ${label} in ${html}`)
  return m[0]
}

describe('HiddenSpaceRow icon buttons (slice 93a, B2)', () => {
  it('shows Unhide, Remove and Move to Trash as icons without words', () => {
    const html = render(OK)
    for (const label of ['Unhide', 'Remove', 'Move to Trash']) {
      const re = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>(.*?)</button>`)
      expect(re.exec(html)?.[1]).toContain('<svg')
    }
    expect(html).not.toContain('>Unhide<')
    expect(html).not.toContain('>Remove<')
    expect(html).not.toContain('>Trash<')
  })
  it('gives the idle tooltips and no disabled', () => {
    const html = render(OK)
    expect(button(html, 'Remove')).toContain('title="Remove from Claunes (folder stays)"')
    expect(button(html, 'Remove')).not.toContain('disabled')
    expect(button(html, 'Move to Trash')).toContain('title="Move to Trash"')
    expect(button(html, 'Move to Trash')).not.toContain('disabled')
  })
  it('shows the block reason as the title and disables when removeBlock and trashBlock are set', () => {
    const html = render({ ...OK, removeBlock: BLOCK, trashBlock: BLOCK })
    for (const label of ['Remove', 'Move to Trash']) {
      expect(button(html, label)).toContain(`title="${BLOCK}"`)
      expect(button(html, label)).toContain('disabled=""')
    }
  })
  it('disables Remove and Trash with the label as title while the state is not loaded', () => {
    const html = render(null)
    expect(button(html, 'Remove')).toContain('disabled=""')
    expect(button(html, 'Remove')).toContain('title="Remove from Claunes (folder stays)"')
    expect(button(html, 'Move to Trash')).toContain('disabled=""')
    expect(button(html, 'Move to Trash')).toContain('title="Move to Trash"')
  })
})

describe('HiddenSpaceRow open sessions hint (slice 93a, B3)', () => {
  it('shows the count in a sp-open span', () => {
    expect(render(OK, 2)).toMatch(/<span class="sp-hint sp-open">2 open sessions<\/span>/)
  })
  it('shows nothing without open sessions', () => {
    expect(render(OK, 0)).not.toContain('sp-open')
  })
})

describe('SpacesSection states error (slice 93a, B4)', () => {
  it('no longer swallows the failed load and shows the note', () => {
    const src = readFileSync(new URL('../src/renderer/src/spaces/SpacesSection.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(/spaceDeleteStates\(\)\.then\([^;]*?\(\) => undefined/)
    expect(src).toContain('statesErrorNote(')
  })
})

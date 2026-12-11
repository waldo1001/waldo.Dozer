import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SeasonEdgeView, edgeLayout } from '../src/renderer/src/seasonal/SeasonEdge'
import { SeasonGreeting } from '../src/renderer/src/seasonal/SeasonGreeting'
import { SeasonMarkView } from '../src/renderer/src/seasonal/SeasonMark'
import { SeasonalCardView } from '../src/renderer/src/seasonal/SeasonalCard'

// Slice 165a B5, B6, B10, B11: the views, rendered to static markup.
const markup = (el: React.JSX.Element): string => renderToStaticMarkup(el)
const card = (over: Partial<Parameters<typeof SeasonalCardView>[0]> = {}): string =>
  markup(
    createElement(SeasonalCardView, {
      settings: { seasonalDecorations: true, seasonalPacksOff: [] },
      available: ['christmas'],
      today: new Date(2026, 11, 11),
      error: null,
      onChange: () => undefined,
      ...over
    })
  )

describe('Seasonal decorations card (slice 165a B11)', () => {
  it('shows the literal strings and only the available packs with their dates', () => {
    const html = card()
    expect(html).toContain('aria-label="Seasonal decorations"')
    expect(html).toContain('Seasonal decorations')
    expect(html).toContain('Show seasonal decorations')
    expect(html).toContain('Small touches for the holidays: a hat on the logo, snow or sparkles behind the chat, a greeting on Home. Moving parts follow Theme animations.')
    expect(html).toContain('Christmas')
    expect(html).toContain('1 Dec - 6 Jan')
    expect(html).not.toContain('Easter')
  })

  it('the main switch off disables the holiday boxes and keeps them checked', () => {
    const html = card({ settings: { seasonalDecorations: false, seasonalPacksOff: [] } })
    const box = /<input[^>]*data-pack="christmas"[^>]*>/.exec(html)?.[0] ?? ''
    expect(box).toContain('disabled')
    expect(box).toContain('checked')
    const main = /<input[^>]*data-pack="main"[^>]*>/.exec(html)?.[0] ?? ''
    expect(main).not.toContain('disabled')
    expect(main).not.toContain('checked')
  })

  it('a pack in seasonalPacksOff is unchecked, and a failure shows under the card', () => {
    const html = card({ settings: { seasonalDecorations: true, seasonalPacksOff: ['christmas'] }, error: 'disk full' })
    const box = /<input[^>]*data-pack="christmas"[^>]*>/.exec(html)?.[0] ?? ''
    expect(box).not.toContain('checked')
    expect(html).toContain('Could not save: disk full')
  })
})

describe('Season greeting (slice 165a B10)', () => {
  it('renders the line on a greeting day and nothing on another', () => {
    expect(markup(createElement(SeasonGreeting, { pack: 'christmas', date: new Date(2026, 11, 25) }))).toContain('<p class="season-greeting">Merry Christmas</p>')
    expect(markup(createElement(SeasonGreeting, { pack: 'christmas', date: new Date(2026, 11, 20) }))).toBe('')
    expect(markup(createElement(SeasonGreeting, { pack: null, date: new Date(2026, 11, 25) }))).toBe('')
  })
})

describe('Season mark and edge (slice 165a B5, B6)', () => {
  it('the mark is aria-hidden and holds the pack object', () => {
    const html = markup(createElement(SeasonMarkView, { pack: 'christmas' }))
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('season-mark')
    expect(html).toContain('#b8323a')
    expect(markup(createElement(SeasonMarkView, { pack: null }))).toBe('')
  })

  it('edgeLayout puts floor(height / 28) bulbs cycling the colours with a staggered delay', () => {
    const layout = edgeLayout(300, ['a', 'b', 'c'])
    expect(layout.bulbs).toHaveLength(10)
    expect(layout.bulbs.map((b) => b.color).slice(0, 4)).toEqual(['a', 'b', 'c', 'a'])
    expect(layout.bulbs[1]?.delay).toBeCloseTo(0.37)
    expect(layout.bulbs[0]?.y).toBe(14)
    expect(edgeLayout(20, ['a']).bulbs).toHaveLength(0)
  })

  it('the edge renders as an aria-hidden season-edge', () => {
    const html = markup(createElement(SeasonEdgeView, { pack: 'christmas', height: 280 }))
    expect(html).toContain('class="season-edge"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('#f3e6c4')
  })
})
